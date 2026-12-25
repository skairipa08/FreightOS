import { createHash } from 'node:crypto';
import { BadRequestException, Body, Controller, Get, Module, NotFoundException, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  decimal,
  evaluateSavingsRadar,
  money,
  projectTwelveMonthFleet,
  rankDeterministicActions,
  reconcileCustomerProfitability,
} from '@freightos/cpie';
import {
  compareRepricedDispatchPlans,
  generateBoundedFeasibleCandidates,
} from '@freightos/matching';
import { calibrateFullToFullFuelConsumption } from '@freightos/routing';
import { AuthorizationModule, OrganizationAccess } from './authorization';
import { Database, DatabaseModule } from './database';
import { SchemaPipe, type ApiRequest } from './http';

const fuelGradeSchema = z.enum(['DIESEL', 'GASOLINE_95', 'LPG_AUTOGAS', 'ADBLUE', 'ELECTRIC']);
const currencySchema = z.enum(['TRY', 'EUR', 'USD', 'GBP']);

const calibrateRequestSchema = z.object({
  vehicleId: z.string().uuid(),
  fills: z.array(z.object({
    id: z.string().min(1).max(120),
    vehicleId: z.string().uuid().optional(),
    odometerKm: z.number().finite().nonnegative(),
    litres: z.number().finite().positive(),
    isFullTank: z.boolean(),
    fuelGrade: fuelGradeSchema,
    filledAtIso: z.string().min(10).max(40),
  })).min(1).max(500),
}).strict();

const assumptionsSchema = z.object({
  snapshotId: z.string().min(1).max(120),
  frozenDateIso: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  currency: currencySchema,
  fuelPricePerLitre: z.string().min(1).max(32),
  driverCostPerHour: z.string().min(1).max(32),
  fxDigest: z.string().min(8).max(128),
  tollTariffVersion: z.string().min(1).max(64),
}).strict();

const vehicleSchema = z.object({
  vehicleId: z.string().min(1).max(120),
  plate: z.string().min(1).max(32),
  maxPayloadKg: z.number().finite().positive(),
  maxPallets: z.number().int().positive(),
  equipmentTypes: z.array(z.string().min(1).max(64)).min(1),
  supportsColdChain: z.boolean(),
  availableShiftMinutes: z.number().int().positive(),
  availableFromIso: z.string().optional(),
  existingBusyIntervals: z.array(z.object({
    startIso: z.string(),
    endIso: z.string(),
  })).optional(),
}).strict();

const orderSchema = z.object({
  orderId: z.string().min(1).max(120),
  customerId: z.string().min(1).max(120),
  weightKg: z.number().finite().positive(),
  pallets: z.number().int().nonnegative(),
  requiredEquipment: z.string().min(1).max(64),
  requiresColdChain: z.boolean(),
  pickupWindowStartIso: z.string(),
  pickupWindowEndIso: z.string(),
  deliveryWindowEndIso: z.string(),
  serviceMinutes: z.number().int().nonnegative().optional(),
  revenue: z.string().min(1).max(32),
}).strict();

const legEstimateSchema = z.object({
  orderId: z.string().min(1).max(120),
  vehicleId: z.string().min(1).max(120),
  emptyApproachKm: z.number().finite().nonnegative().nullable(),
  loadedKm: z.number().finite().nonnegative().nullable(),
  estimatedMinutes: z.number().int().nonnegative().nullable(),
  fuelLitres: z.string().nullable(),
  tollAmount: z.string().nullable(),
  tollComplete: z.boolean(),
  routeVerified: z.boolean(),
  pickupAtIso: z.string().nullable().optional(),
  arrivalAtIso: z.string().nullable(),
  adBlueCost: z.string().optional(),
  maintenanceCost: z.string().optional(),
  fixedAllocatedCost: z.string().optional(),
}).strict();

const dispatchCompareSchema = z.object({
  assumptions: assumptionsSchema,
  vehicles: z.array(vehicleSchema).min(1).max(100),
  orders: z.array(orderSchema).min(1).max(200),
  originalAssignments: z.array(legEstimateSchema).max(400),
  proposedAssignments: z.array(legEstimateSchema).max(400),
}).strict();

const dispatchCandidatesSchema = z.object({
  assumptions: assumptionsSchema,
  vehicles: z.array(vehicleSchema).min(1).max(100),
  orders: z.array(orderSchema).min(1).max(200),
  candidateLegs: z.array(legEstimateSchema).max(500),
  maxCandidates: z.number().int().min(1).max(50).optional(),
}).strict();

const savingsRadarSchema = z.object({
  entries: z.array(z.object({
    savingsEventKey: z.string().min(1).max(160),
    kind: z.enum(['REALIZED', 'VERIFIED_POTENTIAL', 'HYPOTHETICAL']),
    amount: z.string().min(1).max(32),
  })).max(500),
}).strict();

const forecastSchema = z.object({
  currency: currencySchema,
  activeVehicles: z.number().int().positive().max(10000),
  monthlyRevenuePerVehicle: z.string().min(1).max(32),
  monthlyFuelPerVehicle: z.string().min(1).max(32),
  monthlyTollsPerVehicle: z.string().min(1).max(32),
  monthlyDriverPerVehicle: z.string().min(1).max(32),
  monthlyMaintenanceTyrePerVehicle: z.string().min(1).max(32),
  monthlyFixedPerVehicle: z.string().min(1).max(32),
  baseUtilizationPct: z.number().finite().positive().max(100),
  seasonalityFactors: z.array(z.number().finite().positive()).length(12).optional(),
  hasVerifiedHistoricalBaseline: z.boolean(),
}).strict();

const actionRankSchema = z.object({
  targetCurrency: currencySchema,
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  simulationMode: z.boolean().default(false),
  facts: z.array(z.object({
    id: z.string().min(1).max(120),
    category: z.enum([
      'RETURN_LOAD_OPPORTUNITY',
      'EXCESSIVE_EMPTY_KM',
      'EXPENSIVE_ROUTE',
      'INEFFICIENT_REFUELLING',
      'UNPROFITABLE_CUSTOMER',
      'UNDERUTILIZED_VEHICLE',
      'MAINTENANCE_CASHFLOW_RISK',
    ]),
    reasonCode: z.string().min(1).max(80),
    evidenceSummary: z.string().min(1).max(300),
    estimatedMonthlyImpact: z.string().min(1).max(32),
    currency: currencySchema,
    confidence: z.enum(['HIGH', 'MEDIUM', 'LOW']),
  })).max(200),
  exchange: z.array(z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    from: currencySchema,
    to: currencySchema,
    rate: z.string().min(1).max(32),
    kind: z.enum(['MANUAL', 'TEST']).default('MANUAL'),
    source: z.object({
      label: z.string().min(1).max(120),
      evidence: z.enum(['A', 'B', 'C', 'U']),
      validOn: z.string().optional(),
    }),
  })).max(50).default([]),
}).strict();

type FxRow = {
  currencyCode: string;
  rateDate: Date;
  unit: number;
  forexSelling: { toString(): string } | null;
  forexBuying: { toString(): string } | null;
  provider: string;
  bulletinNo: string | null;
};

function rateToTry(rows: readonly FxRow[], code: string, dayIso: string): { rate: ReturnType<typeof decimal>; rateDate: string; source: string } | null {
  if (code === 'TRY') return { rate: decimal(1), rateDate: dayIso, source: 'IDENTITY' };
  const match = rows
    .filter(r => r.currencyCode.toUpperCase() === code && r.rateDate.toISOString().slice(0, 10) <= dayIso)
    .sort((a, b) => b.rateDate.getTime() - a.rateDate.getTime())[0];
  if (!match) return null;
  const raw = match.forexSelling ?? match.forexBuying;
  if (!raw) return null;
  const val = decimal(raw.toString()).div(Math.max(1, match.unit));
  if (!val.isFinite() || val.lte(0)) return null;
  return {
    rate: val,
    rateDate: match.rateDate.toISOString().slice(0, 10),
    source: `${match.provider}:${match.bulletinNo ?? match.rateDate.toISOString().slice(0, 10)}`,
  };
}

function convertViaCanonicalFx(
  amount: ReturnType<typeof decimal>,
  from: string,
  to: string,
  dayIso: string,
  fxRows: readonly FxRow[],
): { converted: ReturnType<typeof decimal>; rate: string; rateDate: string; source: string } | null {
  const f = from.trim().toUpperCase();
  const t = to.trim().toUpperCase();
  if (f === t) return { converted: amount, rate: '1.000000', rateDate: dayIso, source: 'IDENTITY' };
  const fToTry = rateToTry(fxRows, f, dayIso);
  const tToTry = rateToTry(fxRows, t, dayIso);
  if (!fToTry || !tToTry) return null;
  const effRate = fToTry.rate.div(tToTry.rate);
  return {
    converted: amount.mul(effRate),
    rate: effRate.toFixed(6),
    rateDate: fToTry.rateDate >= tToTry.rateDate ? tToTry.rateDate : fToTry.rateDate,
    source: f === 'TRY' ? tToTry.source : t === 'TRY' ? fToTry.source : `${fToTry.source}|${tToTry.source}`,
  };
}

function pickSelectedAlternative(responseSnapshot: unknown): Record<string, unknown> | null {
  if (!responseSnapshot || typeof responseSnapshot !== 'object') return null;
  const resp = responseSnapshot as Record<string, unknown>;
  const alts = Array.isArray(resp.alternatives) ? resp.alternatives as Array<Record<string, unknown>> : [];
  const selectedId = typeof resp.selectedAlternativeId === 'string' ? resp.selectedAlternativeId : null;
  if (!selectedId) return null;
  return alts.find(a => a.alternativeId === selectedId) ?? null;
}

@ApiTags('re-intelligence')
@Controller('re-intelligence')
class ReIntelligenceController {
  constructor(private readonly db: Database) {}

  @Get('status')
  @OrganizationAccess('read')
  async status(@Req() req: ApiRequest) {
    const organizationId = req.get('x-organization-id') ?? '';
    const [org, reconciledTripsWithProof, vehicleCount, invoiceCount] = await Promise.all([
      this.db.organization.findUnique({ where: { id: organizationId }, select: { currency: true } }),
      this.db.trip.count({
        where: {
          organizationId,
          status: 'COMPLETED',
          routeSnapshots: { some: {} },
          financeEntries: { some: { reversedAt: null } },
          financeReconciliations: { some: {} },
        },
      }),
      this.db.vehicle.count({ where: { organizationId } }),
      this.db.receivableInvoice.count({ where: { organizationId, status: { not: 'CANCELLED' } } }),
    ]);
    return {
      organizationId,
      baseCurrency: (org?.currency ?? 'TRY').trim().toUpperCase(),
      tenantCounts: { reconciledTripsWithProof, vehicleCount, invoiceCount },
      // Requires REAL completed trips with snapshot, active ledger, AND canonical FinanceReconciliation!
      hasVerifiedHistoricalBaseline: reconciledTripsWithProof >= 1,
      capabilities: {
        fuelCalibration: 'AVAILABLE_MANUAL_HYPOTHETICAL',
        dispatchRepricing: 'HYPOTHETICAL_SCENARIO_ONLY',
        savingsRadar: 'AVAILABLE_DB_BACKED',
        customerProfitability: 'AVAILABLE_DB_BACKED_FX',
        fleetForecast: 'AVAILABLE_LOCAL_ESTIMATE',
        deterministicActions: 'AVAILABLE_SERVER_FX',
        liveCommercialProviders: 'BLOCKED_EXTERNAL_PROVIDER',
      },
      productionGate: false,
      noteTr: 'Ticari canlı sağlayıcı kapıları kapalıdır. Finans ve döviz dönüşümleri kiracıya özel PostgreSQL kayıtlarından ve tarihli sunucu FX tablosundan türetilir.',
    };
  }

  @Post('fuel/calibrate')
  @OrganizationAccess('read')
  async calibrateFuel(@Req() req: ApiRequest, @Body(new SchemaPipe(calibrateRequestSchema)) body: z.infer<typeof calibrateRequestSchema>) {
    const organizationId = req.get('x-organization-id') ?? '';
    const vehicle = await this.db.vehicle.findFirst({
      where: { id: body.vehicleId, organizationId },
      select: { id: true, plate: true },
    });
    if (!vehicle) {
      throw new NotFoundException('VEHICLE_NOT_FOUND_IN_ORGANIZATION');
    }
    const fills = body.fills.map(f => ({ ...f, vehicleId: f.vehicleId ?? vehicle.id }));
    return {
      evidenceMode: 'MANUAL_USER_INPUT_HYPOTHETICAL' as const,
      vehicleId: vehicle.id,
      plate: vehicle.plate,
      ...calibrateFullToFullFuelConsumption(fills),
    };
  }

  @Post('dispatch/compare')
  @OrganizationAccess('dispatch')
  async compareDispatch(@Req() req: ApiRequest, @Body(new SchemaPipe(dispatchCompareSchema)) body: z.infer<typeof dispatchCompareSchema>) {
    const organizationId = req.get('x-organization-id') ?? '';
    const resolvedVehicles = await this.resolveTenantVehicles(organizationId, body.vehicles);
    return {
      evidenceMode: 'HYPOTHETICAL_USER_SCENARIO' as const,
      ...compareRepricedDispatchPlans({ ...body, vehicles: resolvedVehicles }),
    };
  }

  @Post('dispatch/comparisons')
  @OrganizationAccess('dispatch')
  async saveDispatchComparison(@Req() req: ApiRequest, @Body(new SchemaPipe(dispatchCompareSchema)) body: z.infer<typeof dispatchCompareSchema>) {
    const organizationId = req.get('x-organization-id') ?? '';
    const actorId = req.session!.userId;
    const resolvedVehicles = await this.resolveTenantVehicles(organizationId, body.vehicles);
    const comparison = compareRepricedDispatchPlans({ ...body, vehicles: resolvedVehicles });
    const payloadHash = createHash('sha256').update(JSON.stringify({ assumptions: body.assumptions, comparison })).digest('hex');
    const idemKey = `re-dispatch-cmp:${body.assumptions.snapshotId}`;

    const saved = await this.db.dataImportJob.upsert({
      where: { organizationId_idempotencyKey: { organizationId, idempotencyKey: idemKey } },
      create: {
        organizationId,
        createdById: actorId,
        dataset: 'TRIPS',
        status: 'COMMITTED',
        fileName: `dispatch-${body.assumptions.snapshotId.slice(0, 64)}.json`,
        fileHash: payloadHash,
        idempotencyKey: idemKey,
        mapping: body.assumptions as object,
        totalRows: body.orders.length,
        validRows: comparison.proposed.assigned.length,
        errorRows: comparison.proposed.unassigned.length,
        committedRows: comparison.proposed.assigned.length,
        previewRows: comparison as unknown as object,
        committedAt: new Date(),
      },
      update: {},
      select: { id: true, fileName: true, fileHash: true, totalRows: true, validRows: true, errorRows: true, createdAt: true },
    });
    return {
      id: saved.id,
      snapshotId: body.assumptions.snapshotId,
      fileHash: saved.fileHash,
      createdAt: saved.createdAt.toISOString(),
      evidenceMode: 'HYPOTHETICAL_USER_SCENARIO' as const,
      comparison,
    };
  }

  @Get('dispatch/comparisons')
  @OrganizationAccess('read')
  async listDispatchComparisons(@Req() req: ApiRequest) {
    const organizationId = req.get('x-organization-id') ?? '';
    const rows = await this.db.dataImportJob.findMany({
      where: { organizationId, dataset: 'TRIPS', idempotencyKey: { startsWith: 're-dispatch-cmp:' } },
      orderBy: { createdAt: 'desc' },
      take: 25,
      select: { id: true, idempotencyKey: true, fileHash: true, totalRows: true, validRows: true, errorRows: true, previewRows: true, createdAt: true },
    });
    return {
      items: rows.map(r => {
        const cmp = (r.previewRows ?? {}) as Record<string, unknown>;
        const deltas = (cmp.deltas ?? {}) as Record<string, unknown>;
        return {
          id: r.id,
          snapshotId: r.idempotencyKey.replace(/^re-dispatch-cmp:/, ''),
          fileHash: r.fileHash,
          totalOrders: r.totalRows,
          assignedOrders: r.validRows,
          unassignedOrders: r.errorRows,
          costDelta: typeof deltas.costDelta === 'string' ? deltas.costDelta : null,
          emptyKmDelta: typeof deltas.emptyKmDelta === 'number' ? deltas.emptyKmDelta : null,
          createdAt: r.createdAt.toISOString(),
        };
      }),
    };
  }

  private async resolveTenantVehicles(
    organizationId: string,
    vehicles: z.infer<typeof vehicleSchema>[],
  ): Promise<z.infer<typeof vehicleSchema>[]> {
    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const uuids = vehicles.map(v => v.vehicleId).filter(id => uuidRe.test(id));
    if (uuids.length === 0) return vehicles;
    const dbVehicles = await this.db.vehicle.findMany({
      where: { organizationId, id: { in: uuids } },
      select: { id: true, plate: true, payloadKg: true, pallets: true, equipment: true },
    });
    const byId = new Map(dbVehicles.map(v => [v.id, v]));
    for (const id of uuids) {
      if (!byId.has(id)) throw new NotFoundException('VEHICLE_NOT_FOUND_IN_ORGANIZATION');
    }
    return vehicles.map(v => {
      const dbv = byId.get(v.vehicleId);
      if (!dbv) return v;
      return {
        ...v,
        plate: dbv.plate,
        maxPayloadKg: dbv.payloadKg ?? v.maxPayloadKg,
        maxPallets: dbv.pallets ?? v.maxPallets,
      };
    });
  }

  @Post('dispatch/candidates')
  @OrganizationAccess('dispatch')
  async generateCandidates(@Body(new SchemaPipe(dispatchCandidatesSchema)) body: z.infer<typeof dispatchCandidatesSchema>) {
    return {
      evidenceMode: 'HYPOTHETICAL_USER_SCENARIO' as const,
      candidates: generateBoundedFeasibleCandidates(body),
      requiresOperatorApproval: true,
      autoDispatchPerformed: false,
    };
  }

  // Real evidence-backed actions derived from tenant operational records (RE-AUD-54 / Gate 3C)
  @Get('finance/actions')
  @OrganizationAccess('finance-read')
  async getOperationalActions(@Req() req: ApiRequest) {
    const organizationId = req.get('x-organization-id') ?? '';
    const [org, overdueInvoices, openTripsWithoutDocs] = await Promise.all([
      this.db.organization.findUnique({ where: { id: organizationId }, select: { currency: true } }),
      this.db.receivableInvoice.findMany({
        where: { organizationId, status: { in: ['OPEN', 'PARTIAL', 'OVERDUE'] }, dueOn: { lt: new Date() } },
        select: { id: true, invoiceRef: true, customerName: true, amount: true, currency: true, dueOn: true },
        take: 25,
      }),
      this.db.trip.findMany({
        where: { organizationId, status: 'COMPLETED', financeReconciliations: { none: {} } },
        select: { id: true, reference: true },
        take: 25,
      }),
    ]);

    const baseCurrency = (org?.currency ?? 'TRY').trim().toUpperCase() as 'TRY' | 'EUR' | 'USD' | 'GBP';
    const facts: Array<{
      id: string;
      category: 'MAINTENANCE_CASHFLOW_RISK' | 'UNPROFITABLE_CUSTOMER';
      reasonCode: string;
      evidenceSummary: string;
      estimatedMonthlyImpact: string;
      currency: 'TRY' | 'EUR' | 'USD' | 'GBP';
      confidence: 'HIGH' | 'MEDIUM' | 'LOW';
    }> = [];

    for (const inv of overdueInvoices) {
      facts.push({
        id: `overdue-inv:${inv.id}`,
        category: 'MAINTENANCE_CASHFLOW_RISK',
        reasonCode: 'OVERDUE_RECEIVABLE',
        evidenceSummary: `Vadesi geçmiş fatura ${inv.invoiceRef} (${inv.customerName}) — ${inv.dueOn.toISOString().slice(0, 10)}`,
        estimatedMonthlyImpact: money(decimal(inv.amount.toString())),
        currency: inv.currency.trim().toUpperCase() as 'TRY' | 'EUR' | 'USD' | 'GBP',
        confidence: 'HIGH',
      });
    }
    for (const trip of openTripsWithoutDocs) {
      facts.push({
        id: `unreconciled-trip:${trip.id}`,
        category: 'MAINTENANCE_CASHFLOW_RISK',
        reasonCode: 'COMPLETED_TRIP_UNRECONCILED',
        evidenceSummary: `Tamamlanan sefer ${trip.reference} için finans mutabakatı eksik`,
        estimatedMonthlyImpact: '0.00',
        currency: baseCurrency,
        confidence: 'MEDIUM',
      });
    }

    const result = rankDeterministicActions(facts);
    return {
      evidenceSource: 'DATABASE_TENANT_SCOPED' as const,
      baseCurrency,
      actions: result,
      requiresHumanApproval: true,
      autonomousExecutionAllowed: false,
    };
  }

  // GATE 2 Savings Radar (RE-AUD-68..75 hardened):
  // - Validates actual FinanceReconciliation status (not mere row existence).
  // - Normalizes mixed currencies using canonical dated server FxRateRecord before summing.
  @Get('finance/savings-radar')
  @OrganizationAccess('finance-read')
  async getSavingsRadar(@Req() req: ApiRequest) {
    const organizationId = req.get('x-organization-id') ?? '';
    const [org, completedTrips, fxRows] = await Promise.all([
      this.db.organization.findUnique({ where: { id: organizationId }, select: { currency: true } }),
      this.db.trip.findMany({
        where: { organizationId, status: 'COMPLETED' },
        select: {
          id: true,
          reference: true,
          deliveredAt: true,
          financeReconciliations: { select: { id: true, details: true, createdAt: true } },
          financeEntries: { where: { reversedAt: null, kind: 'COST' }, select: { id: true, amount: true, currency: true, transactionOn: true } },
          routeSnapshots: {
            orderBy: { createdAt: 'asc' },
            select: { id: true, parentSnapshotId: true, currency: true, responseSnapshot: true, createdAt: true },
          },
        },
      }),
      this.db.fxRateRecord.findMany({
        orderBy: { rateDate: 'desc' },
        select: { currencyCode: true, rateDate: true, unit: true, forexSelling: true, forexBuying: true, provider: true, bulletinNo: true },
      }),
    ]);

    const baseCurrency = (org?.currency ?? 'TRY').trim().toUpperCase();
    const entries: Array<{
      savingsEventKey: string;
      kind: 'REALIZED' | 'VERIFIED_POTENTIAL' | 'HYPOTHETICAL';
      amount: string;
      serverBaselineSnapshotId: string | null;
      completedTripActualId: string | null;
      ledgerReconciled: boolean;
    }> = [];

    let qualifiedBaselinePairs = 0;
    let missingFxSkipped = 0;
    for (const trip of completedTrips) {
      const baselineSnap = trip.routeSnapshots.find(s => s.parentSnapshotId === null);
      if (!baselineSnap) continue;
      const altSnap = trip.routeSnapshots.find(s => s.parentSnapshotId === baselineSnap.id);
      if (!altSnap) continue;
      if (baselineSnap.currency !== altSnap.currency) continue;

      const baseAlt = pickSelectedAlternative(baselineSnap.responseSnapshot);
      const revAlt = pickSelectedAlternative(altSnap.responseSnapshot);
      if (!baseAlt || !revAlt) continue;

      const baseEcon = (baseAlt.economicSummary ?? {}) as Record<string, unknown>;
      const revEcon = (revAlt.economicSummary ?? {}) as Record<string, unknown>;
      if (baseEcon.economicScope !== 'FULL' || revEcon.economicScope !== 'FULL') continue;
      if (typeof baseEcon.totalCost !== 'string' || typeof revEcon.totalCost !== 'string') continue;

      qualifiedBaselinePairs++;
      const plannedSavingOrig = decimal(baseEcon.totalCost).sub(decimal(revEcon.totalCost));
      if (plannedSavingOrig.lte(0)) continue;

      const snapDay = (trip.deliveredAt ?? altSnap.createdAt).toISOString().slice(0, 10);
      const validReconciliation = trip.financeReconciliations.some(rec => {
        const d = (rec.details ?? {}) as Record<string, unknown>;
        return d.status === 'RECONCILED' && d.complete === true;
      });
      const hasRealReconciliation = validReconciliation && trip.financeEntries.length > 0;
      const sameCurrencyCosts = trip.financeEntries.every(e => e.currency.trim().toUpperCase() === baselineSnap.currency.trim().toUpperCase());

      if (hasRealReconciliation && sameCurrencyCosts) {
        const actualCost = trip.financeEntries.reduce((acc, e) => acc.add(e.amount.toString()), decimal(0));
        const realizedOrig = decimal(baseEcon.totalCost).sub(actualCost);
        if (realizedOrig.gt(0)) {
          const conv = convertViaCanonicalFx(realizedOrig, baselineSnap.currency, baseCurrency, snapDay, fxRows);
          if (!conv) { missingFxSkipped++; continue; }
          entries.push({
            savingsEventKey: `trip:${trip.id}:pair:${baselineSnap.id}->${altSnap.id}`,
            kind: 'REALIZED',
            amount: money(conv.converted),
            serverBaselineSnapshotId: baselineSnap.id,
            completedTripActualId: trip.id,
            ledgerReconciled: true,
          });
        }
      } else {
        const conv = convertViaCanonicalFx(plannedSavingOrig, baselineSnap.currency, baseCurrency, snapDay, fxRows);
        if (!conv) { missingFxSkipped++; continue; }
        entries.push({
          savingsEventKey: `trip:${trip.id}:pair:${baselineSnap.id}->${altSnap.id}`,
          kind: 'VERIFIED_POTENTIAL',
          amount: money(conv.converted),
          serverBaselineSnapshotId: baselineSnap.id,
          completedTripActualId: null,
          ledgerReconciled: false,
        });
      }
    }

    if (qualifiedBaselinePairs === 0) {
      return {
        evidenceSource: 'DATABASE_TENANT_SCOPED' as const,
        baseCurrency,
        coverageStatus: 'UNAVAILABLE' as const,
        completedTripsInspected: completedTrips.length,
        qualifiedBaselinePairs: 0,
        missingFxSkipped: 0,
        realized: null,
        verifiedPotential: null,
        hypothetical: null,
        noteTr: 'Eşdeğer kapsamlı baz ve seçilmiş alternatif snapshot çifti olan tamamlanan sefer bulunmadı (UNAVAILABLE).',
      };
    }

    const radar = evaluateSavingsRadar(entries);
    return {
      evidenceSource: 'DATABASE_TENANT_SCOPED' as const,
      baseCurrency,
      coverageStatus: missingFxSkipped > 0 ? ('PARTIAL' as const) : ('VERIFIED' as const),
      completedTripsInspected: completedTrips.length,
      qualifiedBaselinePairs,
      missingFxSkipped,
      ...radar,
      noteTr: 'Gerçekleşen tasarruf yalnızca doğrulanmış baz→alternatif çifti, tarihli FX ve başarılı finans mutabakatı olan seferlerden üretildi.',
    };
  }

  @Post('finance/savings-radar')
  @OrganizationAccess('finance-read')
  async simulateSavingsRadar(@Body(new SchemaPipe(savingsRadarSchema)) body: z.infer<typeof savingsRadarSchema>) {
    const radar = evaluateSavingsRadar(
      body.entries.map(e => ({
        savingsEventKey: e.savingsEventKey,
        kind: 'HYPOTHETICAL' as const,
        amount: e.amount,
      })),
    );
    return {
      evidenceSource: 'HYPOTHETICAL_CLIENT_SCENARIO' as const,
      ...radar,
    };
  }

  // GATE 2 Customer Profitability:
  // - Principal settlement in invoice original currency FIRST (fully paid foreign invoice = 0.00 outstanding!).
  // - Separate FX settlement difference.
  // - Independent groupBy ledger reconciliation actually verified against originalCurrencyTotals!
  @Get('finance/customer-profitability')
  @OrganizationAccess('finance-read')
  async getCustomerProfitability(
    @Req() req: ApiRequest,
    @Query('page') pageRaw?: string,
    @Query('limit') limitRaw?: string,
    @Query('from') fromRaw?: string,
    @Query('to') toRaw?: string,
  ) {
    const organizationId = req.get('x-organization-id') ?? '';
    const page = Math.max(1, Number.parseInt(pageRaw ?? '1', 10) || 1);
    const limit = Math.min(200, Math.max(1, Number.parseInt(limitRaw ?? '100', 10) || 100));
    const dateRe = /^\d{4}-\d{2}-\d{2}$/;
    if ((fromRaw && !dateRe.test(fromRaw)) || (toRaw && !dateRe.test(toRaw))) {
      throw new BadRequestException('INVALID_REPORTING_PERIOD');
    }
    const fromDate = fromRaw ? new Date(`${fromRaw}T00:00:00Z`) : null;
    const toDate = toRaw ? new Date(`${toRaw}T00:00:00Z`) : null;
    if (fromDate && toDate && fromDate > toDate) {
      throw new BadRequestException('INVALID_REPORTING_PERIOD_RANGE');
    }
    const txDateFilter = (fromDate || toDate)
      ? { ...(fromDate ? { gte: fromDate } : {}), ...(toDate ? { lte: toDate } : {}) }
      : undefined;

    const [org, entries, ledgerGroupBy, invoices, fxRows] = await Promise.all([
      this.db.organization.findUnique({ where: { id: organizationId }, select: { currency: true } }),
      this.db.financeEntry.findMany({
        where: { organizationId, reversedAt: null, ...(txDateFilter ? { transactionOn: txDateFilter } : {}) },
        select: {
          kind: true,
          category: true,
          amount: true,
          currency: true,
          transactionOn: true,
          trip: { select: { id: true, snapshot: true } },
        },
      }),
      this.db.financeEntry.groupBy({
        by: ['kind', 'currency'],
        where: { organizationId, reversedAt: null, ...(txDateFilter ? { transactionOn: txDateFilter } : {}) },
        _sum: { amount: true },
      }),
      this.db.receivableInvoice.findMany({
        where: { organizationId, status: { not: 'CANCELLED' }, ...(txDateFilter ? { issuedOn: txDateFilter } : {}) },
        select: {
          customerName: true,
          amount: true,
          currency: true,
          issuedOn: true,
          payments: {
            where: { reversedAt: null, ...(toDate ? { paidOn: { lte: toDate } } : {}) },
            select: { amount: true, currency: true, paidOn: true },
          },
        },
      }),
      this.db.fxRateRecord.findMany({
        orderBy: { rateDate: 'desc' },
        select: {
          currencyCode: true,
          rateDate: true,
          unit: true,
          forexSelling: true,
          forexBuying: true,
          provider: true,
          bulletinNo: true,
        },
      }),
    ]);

    const baseCurrency = (org?.currency ?? 'TRY').trim().toUpperCase();
    type Bucket = {
      customerId: string;
      revenue: ReturnType<typeof decimal>;
      unpaidReceivables: ReturnType<typeof decimal>;
      fuelCost: ReturnType<typeof decimal>;
      tollCost: ReturnType<typeof decimal>;
      driverCost: ReturnType<typeof decimal>;
      maintenanceCost: ReturnType<typeof decimal>;
      waitingCost: ReturnType<typeof decimal>;
      fixedAllocatedCost: ReturnType<typeof decimal>;
      trips: Set<string>;
    };
    const buckets = new Map<string, Bucket>();
    const ensure = (name: string): Bucket => {
      let b = buckets.get(name);
      if (!b) {
        b = {
          customerId: name,
          revenue: decimal(0),
          unpaidReceivables: decimal(0),
          fuelCost: decimal(0),
          tollCost: decimal(0),
          driverCost: decimal(0),
          maintenanceCost: decimal(0),
          waitingCost: decimal(0),
          fixedAllocatedCost: decimal(0),
          trips: new Set(),
        };
        buckets.set(name, b);
      }
      return b;
    };

    let ledgerRev = decimal(0);
    let ledgerCost = decimal(0);
    let convertedEntriesCount = 0;
    let unconvertedEntriesCount = 0;
    let unconvertedInvoicesCount = 0;
    const unconvertedCurrencies = new Set<string>();
    const originalCurrencyTotals: Record<string, { revenue: string; expense: string }> = {};
    const addOrig = (cur: string, kind: 'REVENUE' | 'COST', amt: ReturnType<typeof decimal>) => {
      const prev = originalCurrencyTotals[cur] ?? { revenue: '0.00', expense: '0.00' };
      if (kind === 'REVENUE') prev.revenue = money(decimal(prev.revenue).add(amt));
      else prev.expense = money(decimal(prev.expense).add(amt));
      originalCurrencyTotals[cur] = prev;
    };

    for (const e of entries) {
      const entryCur = e.currency.trim().toUpperCase();
      const dayIso = e.transactionOn.toISOString().slice(0, 10);
      const origAmt = decimal(e.amount.toString());
      addOrig(entryCur, e.kind === 'REVENUE' ? 'REVENUE' : 'COST', origAmt);

      const conv = convertViaCanonicalFx(origAmt, entryCur, baseCurrency, dayIso, fxRows);
      if (!conv) {
        unconvertedEntriesCount++;
        unconvertedCurrencies.add(entryCur);
        continue;
      }
      if (entryCur !== baseCurrency) convertedEntriesCount++;

      const snap = (e.trip?.snapshot ?? {}) as Record<string, unknown>;
      const customer = typeof snap.customer === 'string' && snap.customer.trim()
        ? snap.customer.trim()
        : 'UNASSIGNED_CUSTOMER';
      const b = ensure(customer);
      if (e.trip?.id) b.trips.add(e.trip.id);

      const amt = conv.converted;
      if (e.kind === 'REVENUE') {
        b.revenue = b.revenue.add(amt);
        ledgerRev = ledgerRev.add(amt);
      } else {
        ledgerCost = ledgerCost.add(amt);
        const cat = e.category.toUpperCase();
        if (cat === 'FUEL' || cat === 'ADBLUE') b.fuelCost = b.fuelCost.add(amt);
        else if (cat === 'TOLL' || cat === 'BRIDGE_TUNNEL' || cat === 'FERRY_RAIL') b.tollCost = b.tollCost.add(amt);
        else if (cat === 'DRIVER') b.driverCost = b.driverCost.add(amt);
        else if (cat === 'MAINT' || cat === 'TYRE') b.maintenanceCost = b.maintenanceCost.add(amt);
        else if (cat === 'WAITING') b.waitingCost = b.waitingCost.add(amt);
        else b.fixedAllocatedCost = b.fixedAllocatedCost.add(amt);
      }
    }

    // Settle principal in INVOICE currency FIRST so fully paid foreign invoices stay 0.00!
    let fxSettlementVariance = decimal(0);
    for (const inv of invoices) {
      const invCur = inv.currency.trim().toUpperCase();
      const invDay = inv.issuedOn.toISOString().slice(0, 10);
      const invAmt = decimal(inv.amount.toString());
      let settledInInvCur = decimal(0);
      let payMissing = false;

      for (const p of inv.payments) {
        const pc = p.currency.trim().toUpperCase();
        const pDay = p.paidOn.toISOString().slice(0, 10);
        const pAmt = decimal(p.amount.toString());
        if (pc === invCur) {
          settledInInvCur = settledInInvCur.add(pAmt);
          const invConv = convertViaCanonicalFx(pAmt, invCur, baseCurrency, invDay, fxRows);
          const payConv = convertViaCanonicalFx(pAmt, pc, baseCurrency, pDay, fxRows);
          if (invConv && payConv) {
            fxSettlementVariance = fxSettlementVariance.add(payConv.converted.sub(invConv.converted));
          }
        } else {
          const pToInv = convertViaCanonicalFx(pAmt, pc, invCur, pDay, fxRows);
          if (!pToInv) {
            payMissing = true;
            unconvertedCurrencies.add(pc);
            break;
          }
          settledInInvCur = settledInInvCur.add(pToInv.converted);
        }
      }
      if (payMissing) {
        unconvertedInvoicesCount++;
        continue;
      }

      const unpaidInInvCur = invAmt.sub(settledInInvCur);
      const b = ensure(inv.customerName.trim() || 'UNASSIGNED_CUSTOMER');
      if (unpaidInInvCur.gt('0.0001')) {
        const unpaidConv = convertViaCanonicalFx(unpaidInInvCur, invCur, baseCurrency, invDay, fxRows);
        if (!unpaidConv) {
          unconvertedInvoicesCount++;
          unconvertedCurrencies.add(invCur);
          continue;
        }
        b.unpaidReceivables = b.unpaidReceivables.add(unpaidConv.converted);
      }
    }

    // ACTUALLY verify independent groupBy totals against originalCurrencyTotals!
    const independentGroupTotals = ledgerGroupBy.map(g => ({
      kind: g.kind,
      currency: g.currency.trim().toUpperCase(),
      amount: money(decimal(g._sum.amount?.toString() ?? '0')),
    }));
    const groupByMatched = independentGroupTotals.every(g => {
      const bucket = originalCurrencyTotals[g.currency];
      if (!bucket) return decimal(g.amount).isZero();
      const target = g.kind === 'REVENUE' ? bucket.revenue : bucket.expense;
      return decimal(g.amount).sub(decimal(target)).abs().lte('0.01');
    });

    const allRows = Array.from(buckets.values()).map(b => ({
      customerId: b.customerId,
      revenue: money(b.revenue),
      unpaidReceivables: money(b.unpaidReceivables),
      fuelCost: money(b.fuelCost),
      tollCost: money(b.tollCost),
      driverCost: money(b.driverCost),
      maintenanceCost: money(b.maintenanceCost),
      waitingCost: money(b.waitingCost),
      fixedAllocatedCost: money(b.fixedAllocatedCost),
      emptyKm: 0,
      incidentExposure: '0.00',
      incidentDenominatorTrips: b.trips.size,
    }));

    const hasUnconverted = unconvertedEntriesCount > 0 || unconvertedInvoicesCount > 0;
    const result = reconcileCustomerProfitability({
      rows: allRows,
      canonicalLedgerTotalRevenue: money(ledgerRev),
      canonicalLedgerTotalCost: money(ledgerCost),
    });

    const start = (page - 1) * limit;
    const pagedCustomers = result.customers.slice(start, start + limit);

    return {
      evidenceSource: 'DATABASE_CANONICAL_LEDGER' as const,
      baseCurrency,
      reportingPeriod: { from: fromRaw && dateRe.test(fromRaw) ? fromRaw : null, to: toRaw && dateRe.test(toRaw) ? toRaw : null },
      coverageStatus: hasUnconverted ? ('PARTIAL' as const) : ('FULL' as const),
      pagination: { page, limit, total: result.customers.length },
      truncated: result.customers.length > start + limit,
      ledgerEntriesCount: entries.length,
      convertedEntriesCount,
      receivableInvoicesCount: invoices.length,
      unconvertedEntriesCount,
      unconvertedInvoicesCount,
      unconvertedCurrencies: Array.from(unconvertedCurrencies).sort(),
      fxSettlementVariance: money(fxSettlementVariance),
      originalCurrencyTotals,
      independentGroupTotals,
      ...result,
      customers: pagedCustomers,
      reconciliation: {
        ...result.reconciliation,
        groupByMatched,
        reconciled: result.reconciliation.reconciled && !hasUnconverted && groupByMatched,
      },
    };
  }

  @Post('finance/fleet-forecast')
  @OrganizationAccess('finance-read')
  async fleetForecast(@Body(new SchemaPipe(forecastSchema)) body: z.infer<typeof forecastSchema>) {
    try {
      return {
        evidenceMode: 'EDITABLE_USER_ASSUMPTIONS' as const,
        ...projectTwelveMonthFleet(body),
      };
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : 'INVALID_FORECAST_INPUT');
    }
  }

  // Trusted server-side dated FX by default; client FX allowed ONLY in explicit simulationMode=true.
  @Post('finance/actions/rank')
  @OrganizationAccess('finance-read')
  async rankActions(@Body(new SchemaPipe(actionRankSchema)) body: z.infer<typeof actionRankSchema>) {
    for (const rate of body.exchange) {
      const r = decimal(rate.rate);
      if (!r.isFinite() || r.lte(0)) {
        throw new BadRequestException('INVALID_FX_RATE');
      }
    }
    if (body.simulationMode) {
      return {
        fxEvidenceMode: 'CLIENT_SUPPLIED_UNVERIFIED' as const,
        ...rankDeterministicActions(body.facts, {
          targetCurrency: body.targetCurrency,
          day: body.day,
          exchange: body.exchange,
        }),
      };
    }
    const fxRows = await this.db.fxRateRecord.findMany({ orderBy: { rateDate: 'desc' } });
    const serverExchange: Array<{ date: string; from: 'TRY' | 'EUR' | 'USD' | 'GBP'; to: 'TRY' | 'EUR' | 'USD' | 'GBP'; rate: string; kind: 'MANUAL'; source: { label: string; evidence: 'A' } }> = [];
    for (const from of ['TRY', 'EUR', 'USD', 'GBP'] as const) {
      if (from === body.targetCurrency) continue;
      const conv = convertViaCanonicalFx(decimal(1), from, body.targetCurrency, body.day, fxRows);
      if (conv) {
        serverExchange.push({
          date: body.day,
          from,
          to: body.targetCurrency,
          rate: conv.rate,
          kind: 'MANUAL',
          source: { label: conv.source, evidence: 'A' },
        });
      }
    }
    return {
      fxEvidenceMode: 'SERVER_CANONICAL_FX' as const,
      ...rankDeterministicActions(body.facts, {
        targetCurrency: body.targetCurrency,
        day: body.day,
        exchange: serverExchange,
      }),
    };
  }
}

@Module({
  imports: [AuthorizationModule, DatabaseModule],
  controllers: [ReIntelligenceController],
})
export class ReIntelligenceModule {}
