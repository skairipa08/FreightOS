import { finalizeInput } from '@freightos/contracts';
import { entrySignature, ledgerTotals } from './finance-ledger';
import { createHash } from 'node:crypto';
import { BadRequestException, Body, ConflictException, Controller, Get, Module, NotFoundException, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { parseSpreadsheetBuffer } from './data-portability-helpers';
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

const calibrateApproveSchema = z.object({
  vehicleId: z.string().uuid(),
  calibratedLPer100Km: z.number().finite().positive().max(120),
  maxPayloadKg: z.number().finite().positive().max(100_000).optional(),
  configuration: z.enum(['TRACTOR_TRAILER', 'RIGID', 'VAN']).default('TRACTOR_TRAILER'),
  name: z.string().trim().min(1).max(100).optional(),
  effectiveOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
}).strict();

const calibrateRollbackSchema = z.object({
  vehicleId: z.string().uuid(),
  targetProfileId: z.string().uuid(),
  effectiveOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
}).strict();

function istanbulTodayDateStr(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date());
}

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

const dispatchImportOptimizeSchema = z.object({
  fileName: z.string().min(1).max(160),
  base64Content: z.string().min(1).max(1_500_000),
  snapshotId: z.string().min(1).max(120).optional(),
  fuelPricePerLitre: z.string().min(1).max(32).optional(),
  driverCostPerHour: z.string().min(1).max(32).optional(),
  persist: z.boolean().default(false),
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

function safePositiveDecimal(raw: string): ReturnType<typeof decimal> | null {
  if (!raw) return null;
  try {
    const val = decimal(raw);
    return val.isFinite() && val.gt(0) ? val : null;
  } catch {
    return null;
  }
}

function pickSelectedAlternative(responseSnapshot: unknown): Record<string, unknown> | null {
  if (!responseSnapshot || typeof responseSnapshot !== 'object') return null;
  const resp = responseSnapshot as Record<string, unknown>;
  const alts = Array.isArray(resp.alternatives) ? resp.alternatives as Array<Record<string, unknown>> : [];
  const selectedId = typeof resp.selectedAlternativeId === 'string' ? resp.selectedAlternativeId : null;
  if (!selectedId) return null;
  return alts.find(a => a.alternativeId === selectedId) ?? null;
}

const latestApproval = {
  orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }],
  take: 1,
  select: { details: true, estimateId: true, estimate: { select: { currency: true } } },
};
const approvalDetails = z.object({
  stale: z.literal(false).optional(), superseded: z.literal(false).optional(),
  executedAlternativeSnapshotId: z.string().optional(), executedAlternativeId: z.string().optional(),
  input: finalizeInput, signature: z.string(), basis: z.enum(['NET', 'GROSS']),
  cost: z.string().regex(/^\d+(?:\.\d+)?$/), revenue: z.string().regex(/^\d+(?:\.\d+)?$/),
});
type ApprovalTrip = {
  financeEntries: Parameters<typeof entrySignature>[0];
  financeReconciliations: { details: unknown; estimateId: string; estimate: { currency: string } }[];
};

function currentApproval(trip: ApprovalTrip) {
  const latest = trip.financeReconciliations[0];
  if (!latest) return null;
  const parsed = approvalDetails.safeParse(latest.details);
  if (!parsed.success || parsed.data.input.estimateId !== latest.estimateId
      || parsed.data.input.currency !== latest.estimate.currency
      || parsed.data.signature !== entrySignature(trip.financeEntries)) return null;
  return parsed.data;
}

@ApiTags('re-intelligence')
@Controller('re-intelligence')
export class ReIntelligenceController {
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

  @Post('fuel/calibrate/approve')
  @OrganizationAccess('finance-profile')
  async approveFuelCalibration(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(calibrateApproveSchema)) body: z.infer<typeof calibrateApproveSchema>,
  ) {
    const organizationId = req.get('x-organization-id') ?? '';
    const actorId = req.session!.userId;
    return this.db.$transaction(async (tx) => {
      const vehicle = await tx.vehicle.findFirst({
        where: { id: body.vehicleId, organizationId },
        select: { id: true, plate: true, payloadKg: true },
      });
      if (!vehicle) throw new NotFoundException('VEHICLE_NOT_FOUND_IN_ORGANIZATION');

      const scopeKey = `VEHICLE:${vehicle.id}`;
      const latest = await tx.financeProfile.findFirst({
        where: { organizationId, kind: 'CONSUMPTION', scopeKey },
        orderBy: [{ version: 'desc' }],
      });
      const nextVersion = (latest?.version ?? 0) + 1;
      const effectiveOnStr = body.effectiveOn ?? istanbulTodayDateStr();
      const targetRate = body.calibratedLPer100Km;
      const prevCfg = (latest?.configuration ?? null) as {
        configuration?: string;
        basis?: string;
        energy?: string;
        unit?: string;
        points?: Array<{ kg: string; consumption: string }>;
      } | null;

      let points: Array<{ kg: string; consumption: string }>;
      let basisNote: string;
      if (prevCfg && Array.isArray(prevCfg.points) && prevCfg.points.length >= 2) {
        const lastPt = prevCfg.points[prevCfg.points.length - 1];
        const baseRef = Number(lastPt.consumption);
        const factor = baseRef > 0 && Number.isFinite(baseRef) ? targetRate / baseRef : 1;
        points = prevCfg.points.map(pt => ({
          kg: String(pt.kg),
          consumption: Math.max(0.1, Number(pt.consumption) * factor).toFixed(4),
        }));
        basisNote = 'SCALED_FROM_PREVIOUS_CURVE';
      } else {
        const maxKg = Math.max(1000, Math.round(body.maxPayloadKg ?? Number(vehicle.payloadKg ?? 24_000)));
        points = [
          { kg: '0', consumption: targetRate.toFixed(4) },
          { kg: String(maxKg), consumption: targetRate.toFixed(4) },
        ];
        basisNote = 'CALIBRATED_FLAT_BAND_NO_BASE_CURVE';
      }

      const curveConfig = {
        configuration: prevCfg?.configuration ?? body.configuration,
        basis: prevCfg?.basis ?? 'PAYLOAD_KG',
        energy: prevCfg?.energy ?? 'DIESEL',
        unit: prevCfg?.unit ?? 'L_100KM',
        points,
        source: {
          label: `CALIBRATED_FULL_TO_FULL:v${nextVersion}`,
          evidence: 'B',
          validOn: effectiveOnStr,
        },
      };

      const created = await tx.financeProfile.create({
        data: {
          organizationId,
          kind: 'CONSUMPTION',
          name: body.name ?? `Full-to-full kalibrasyon (${vehicle.plate}) v${nextVersion}`,
          version: nextVersion,
          scopeKey,
          vehicleId: vehicle.id,
          effectiveOn: new Date(`${effectiveOnStr}T00:00:00Z`),
          configuration: curveConfig,
          actorId,
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId,
          actorId,
          action: 'FINANCE_PROFILE_CREATED',
          resourceId: created.id,
          requestId: req.requestId ?? 're-intelligence-calibrate-approve',
        },
      });
      return {
        id: created.id,
        vehicleId: vehicle.id,
        version: created.version,
        effectiveOn: effectiveOnStr,
        basisNote,
        sourceLabel: curveConfig.source.label,
        evidence: 'B' as const,
        previousProfileId: latest?.id ?? null,
        points,
      };
    });
  }

  @Post('fuel/calibrate/rollback')
  @OrganizationAccess('finance-profile')
  async rollbackFuelCalibration(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(calibrateRollbackSchema)) body: z.infer<typeof calibrateRollbackSchema>,
  ) {
    const organizationId = req.get('x-organization-id') ?? '';
    const actorId = req.session!.userId;
    return this.db.$transaction(async (tx) => {
      const scopeKey = `VEHICLE:${body.vehicleId}`;
      const [target, latest] = await Promise.all([
        tx.financeProfile.findFirst({
          where: { id: body.targetProfileId, organizationId, kind: 'CONSUMPTION', scopeKey },
        }),
        tx.financeProfile.findFirst({
          where: { organizationId, kind: 'CONSUMPTION', scopeKey },
          orderBy: [{ version: 'desc' }],
        }),
      ]);
      if (!target) throw new NotFoundException('CALIBRATION_PROFILE_NOT_FOUND');
      const nextVersion = (latest?.version ?? 0) + 1;
      const todayStr = istanbulTodayDateStr();
      const latestEffStr = latest ? latest.effectiveOn.toISOString().slice(0, 10) : todayStr;
      // Ensure restored version wins resolveProfile() ordering by taking max(today, latest.effectiveOn)
      const effectiveOnStr = body.effectiveOn ?? (latestEffStr > todayStr ? latestEffStr : todayStr);

      const created = await tx.financeProfile.create({
        data: {
          organizationId,
          kind: 'CONSUMPTION',
          name: `${target.name} (rollback v${nextVersion})`.slice(0, 120),
          version: nextVersion,
          scopeKey,
          vehicleId: body.vehicleId,
          effectiveOn: new Date(`${effectiveOnStr}T00:00:00Z`),
          configuration: target.configuration as object,
          actorId,
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId,
          actorId,
          action: 'FINANCE_PROFILE_CREATED',
          resourceId: created.id,
          requestId: req.requestId ?? 're-intelligence-calibrate-rollback',
        },
      });
      return {
        id: created.id,
        restoredFromId: target.id,
        restoredFromVersion: target.version,
        version: created.version,
        effectiveOn: effectiveOnStr,
      };
    });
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
    return this.persistDispatchComparison(req, body, 'TENANT_VEHICLES_RESOLVED');
  }

  private async persistDispatchComparison(
    req: ApiRequest,
    body: z.infer<typeof dispatchCompareSchema>,
    evidenceMode: 'TENANT_VEHICLES_RESOLVED' | 'HYPOTHETICAL_UNVERIFIED_IMPORT',
  ) {
    const organizationId = req.get('x-organization-id') ?? '';
    const actorId = req.session!.userId;
    const resolvedVehicles = await this.resolveTenantVehicles(organizationId, body.vehicles);
    const canonicalInput = {
      assumptions: body.assumptions,
      vehicles: body.vehicles.map(v => v.vehicleId),
      orders: body.orders,
      originalAssignments: body.originalAssignments,
      proposedAssignments: body.proposedAssignments,
    };
    const persistedInputs = {
      ...canonicalInput,
      resolvedVehicles,
      evidenceMode,
    };
    const inputHash = createHash('sha256').update(JSON.stringify(canonicalInput)).digest('hex');
    const idemKey = `re-dispatch-cmp:${body.assumptions.snapshotId}`;

    const existing = await this.db.dataImportJob.findUnique({
      where: { organizationId_idempotencyKey: { organizationId, idempotencyKey: idemKey } },
      select: { id: true, fileHash: true, previewRows: true, mapping: true, createdAt: true },
    });
    if (existing) {
      if (existing.fileHash !== inputHash) {
        throw new ConflictException('CONFLICTING_COMPARISON_SNAPSHOT_PAYLOAD');
      }
      return {
        id: existing.id,
        snapshotId: body.assumptions.snapshotId,
        fileHash: existing.fileHash,
        createdAt: existing.createdAt.toISOString(),
        idempotentReplay: true,
        evidenceMode,
        inputs: existing.mapping,
        comparison: existing.previewRows,
      };
    }

    const comparison = compareRepricedDispatchPlans({ ...body, vehicles: resolvedVehicles });
    try {
      const saved = await this.db.dataImportJob.create({
        data: {
          organizationId,
          createdById: actorId,
          dataset: 'TRIPS',
          status: 'COMMITTED',
          fileName: `dispatch-${body.assumptions.snapshotId.slice(0, 64)}.json`,
          fileHash: inputHash,
          idempotencyKey: idemKey,
          mapping: persistedInputs as unknown as object,
          totalRows: body.orders.length,
          validRows: comparison.proposed.assigned.length,
          errorRows: comparison.proposed.unassigned.length,
          committedRows: comparison.proposed.assigned.length,
          previewRows: comparison as unknown as object,
          committedAt: new Date(),
        },
        select: { id: true, fileHash: true, createdAt: true },
      });
      return {
        id: saved.id,
        snapshotId: body.assumptions.snapshotId,
        fileHash: saved.fileHash,
        createdAt: saved.createdAt.toISOString(),
        idempotentReplay: false,
        evidenceMode,
        inputs: persistedInputs,
        comparison,
      };
    } catch (err: unknown) {
      // Concurrency-safe unique key race handling (RE-AUD-101): re-read winning row.
      if (err && typeof err === 'object' && 'code' in err && (err as { code?: string }).code === 'P2002') {
        const winner = await this.db.dataImportJob.findUniqueOrThrow({
          where: { organizationId_idempotencyKey: { organizationId, idempotencyKey: idemKey } },
          select: { id: true, fileHash: true, previewRows: true, mapping: true, createdAt: true },
        });
        if (winner.fileHash !== inputHash) {
          throw new ConflictException('CONFLICTING_COMPARISON_SNAPSHOT_PAYLOAD');
        }
        return {
          id: winner.id,
          snapshotId: body.assumptions.snapshotId,
          fileHash: winner.fileHash,
          createdAt: winner.createdAt.toISOString(),
          idempotentReplay: true,
          evidenceMode,
          inputs: winner.mapping,
          comparison: winner.previewRows,
        };
      }
      throw err;
    }
  }

  @Post('dispatch/import-optimize')
  @OrganizationAccess('dispatch')
  async importAndOptimizeDispatch(@Req() req: ApiRequest, @Body(new SchemaPipe(dispatchImportOptimizeSchema)) body: z.infer<typeof dispatchImportOptimizeSchema>) {
    const organizationId = req.get('x-organization-id') ?? '';
    const bytes = Buffer.from(body.base64Content, 'base64');
    let parsed;
    try {
      parsed = await parseSpreadsheetBuffer(body.fileName, bytes);
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : 'INVALID_SPREADSHEET');
    }

    const requiredCols = ['orderId', 'customerId', 'vehiclePlate', 'weightKg', 'pallets', 'equipment', 'coldChain', 'revenue', 'origEmptyKm', 'loadedKm', 'minutes', 'fuelLitres', 'tollAmount'];
    const missingCols = requiredCols.filter(c => !parsed.headers.includes(c));
    const rowErrors: string[] = [
      ...missingCols.map(c => `Eksik zorunlu sütun: ${c}`),
      ...parsed.formulaErrors.map(fe => `Satır ${fe.row} (${fe.column}): ${fe.message}`),
    ];

    const [org, dbVehicles, activeTrips] = await Promise.all([
      this.db.organization.findUnique({ where: { id: organizationId }, select: { currency: true } }),
      this.db.vehicle.findMany({
        where: { organizationId, status: 'AVAILABLE' },
        select: { id: true, plate: true, payloadKg: true, pallets: true, equipment: true },
      }),
      this.db.trip.findMany({
        where: { organizationId, status: { notIn: ['COMPLETED', 'CANCELLED'] } },
        select: { vehicleId: true, plannedPickup: true, plannedDelivery: true },
      }),
    ]);

    if (dbVehicles.length === 0) {
      rowErrors.push('Organizasyonda uygun (AVAILABLE) araç bulunamadı.');
    }

    const busyByVeh = new Map<string, Array<{ startIso: string; endIso: string }>>();
    for (const t of activeTrips) {
      const list = busyByVeh.get(t.vehicleId) ?? [];
      list.push({ startIso: t.plannedPickup.toISOString(), endIso: t.plannedDelivery.toISOString() });
      busyByVeh.set(t.vehicleId, list);
    }

    const vehByPlate = new Map(dbVehicles.map(v => [v.plate.trim().toUpperCase(), v]));
    const canonicalVehicles = dbVehicles
      .filter(v => (v.payloadKg ?? 0) > 0)
      .map(v => {
        const eq = (v.equipment ?? 'STANDARD').trim().toUpperCase();
        return {
          vehicleId: v.id,
          plate: v.plate,
          maxPayloadKg: v.payloadKg!,
          maxPallets: v.pallets ?? 33,
          equipmentTypes: [eq],
          supportsColdChain: eq.includes('REEFER') || eq.includes('FRIGO'),
          availableShiftMinutes: 540,
          existingBusyIntervals: busyByVeh.get(v.id) ?? [],
        };
      });

    const orders: z.infer<typeof orderSchema>[] = [];
    const originalAssignments: z.infer<typeof legEstimateSchema>[] = [];
    const candidateLegs: z.infer<typeof legEstimateSchema>[] = [];
    const seenOrders = new Set<string>();
    const day = new Date().toISOString().slice(0, 10);

    if (missingCols.length === 0) {
      for (const row of parsed.rows) {
        const v = row.values;
        const orderId = String(v.orderId ?? '').trim();
        const customerId = String(v.customerId ?? '').trim() || 'UNKNOWN';
        const plate = String(v.vehiclePlate ?? '').trim().toUpperCase();
        if (!orderId || seenOrders.has(orderId)) {
          rowErrors.push(`Satır ${row.rowNumber}: geçersiz veya mükerrer orderId (${orderId || 'boş'}).`);
          continue;
        }
        seenOrders.add(orderId);
        const origVeh = vehByPlate.get(plate);
        if (!origVeh) {
          rowErrors.push(`Satır ${row.rowNumber}: plaka organizasyonda bulunamadı (${plate || 'boş'}).`);
          continue;
        }
        const weightKg = Number(v.weightKg);
        const pallets = Number(v.pallets);
        const origEmptyKm = Number(v.origEmptyKm);
        const loadedKm = Number(v.loadedKm);
        const minutes = Number(v.minutes);
        const fuelNum = Number(v.fuelLitres);
        const tollNum = Number(v.tollAmount);
        const revNum = Number(v.revenue);
        if (
          !Number.isFinite(weightKg) || weightKg <= 0
          || !Number.isFinite(pallets) || pallets < 0
          || !Number.isFinite(origEmptyKm) || origEmptyKm < 0
          || !Number.isFinite(loadedKm) || loadedKm <= 0
          || !Number.isFinite(minutes) || minutes <= 0
          || !Number.isFinite(fuelNum) || fuelNum < 0
          || !Number.isFinite(tollNum) || tollNum < 0
          || !Number.isFinite(revNum) || revNum < 0
        ) {
          rowErrors.push(`Satır ${row.rowNumber}: geçersiz sayısal değer.`);
          continue;
        }
        const equip = String(v.equipment ?? 'CURTAINSIDER').trim().toUpperCase();
        const cold = String(v.coldChain ?? '').trim().toLowerCase() === 'true';

        orders.push({
          orderId,
          customerId,
          weightKg,
          pallets: Math.round(pallets),
          requiredEquipment: equip,
          requiresColdChain: cold,
          pickupWindowStartIso: `${day}T06:00:00Z`,
          pickupWindowEndIso: `${day}T10:00:00Z`,
          deliveryWindowEndIso: `${day}T20:00:00Z`,
          revenue: revNum.toFixed(2),
        });
        const baseLeg: z.infer<typeof legEstimateSchema> = {
          orderId,
          vehicleId: origVeh.id,
          emptyApproachKm: origEmptyKm,
          loadedKm,
          estimatedMinutes: Math.round(minutes),
          fuelLitres: fuelNum.toFixed(2),
          tollAmount: tollNum.toFixed(2),
          // Never mark spreadsheet-imported routes/tolls verified without server routing evidence (RE-AUD-98)
          tollComplete: false,
          routeVerified: false,
          pickupAtIso: `${day}T07:00:00Z`,
          arrivalAtIso: `${day}T14:00:00Z`,
        };
        originalAssignments.push(baseLeg);

        // No fabricated 50% empty-km reductions or arbitrary fuel/time coefficients (RE-AUD-95):
        // Alternative vehicles keep identical unverified user estimates until real Valhalla routing runs.
        for (const cv of canonicalVehicles) {
          candidateLegs.push({
            ...baseLeg,
            vehicleId: cv.vehicleId,
          });
        }
      }
    }

    const fileHash = createHash('sha256').update(bytes).digest('hex');
    const baseCur = ((org?.currency ?? 'TRY').trim().toUpperCase()) as 'TRY' | 'EUR' | 'USD' | 'GBP';

    // Require explicit cost inputs or canonical FinanceProfile (never hardcode 48.00/300.00 TRY on EUR orgs!)
    const fuelRateDec = safePositiveDecimal(body.fuelPricePerLitre?.trim() ?? '');
    const driverRateDec = safePositiveDecimal(body.driverCostPerHour?.trim() ?? '');
    if (!fuelRateDec) {
      rowErrors.push(`Eksik veya geçersiz yakıt birim fiyatı (${baseCur}/L). Sabit varsayım kullanılmaz.`);
    }
    if (!driverRateDec) {
      rowErrors.push(`Eksik veya geçersiz sürücü saat maliyeti (${baseCur}/saat). Sabit varsayım kullanılmaz.`);
    }

    if (rowErrors.length > 0 || orders.length === 0 || canonicalVehicles.length === 0) {
      return {
        fileName: body.fileName,
        fileHash,
        evidenceMode: 'HYPOTHETICAL_UNVERIFIED_IMPORT' as const,
        warnings: ['NO_VERIFIED_SERVER_ROUTE_EVIDENCE', 'NO_VERIFIED_VEHICLE_POSITION'],
        totalRows: parsed.rows.length,
        validRows: orders.length,
        errors: rowErrors,
        canOptimize: false,
        comparison: null,
        savedId: null,
      };
    }

    const snapshotId = body.snapshotId ?? `imp-${fileHash.slice(0, 16)}`;
    const assumptions: z.infer<typeof assumptionsSchema> = {
      snapshotId,
      frozenDateIso: day,
      currency: baseCur,
      fuelPricePerLitre: money(fuelRateDec!),
      driverCostPerHour: money(driverRateDec!),
      fxDigest: fileHash,
      tollTariffVersion: 'UNVERIFIED_SPREADSHEET_IMPORT',
    };

    const candidates = generateBoundedFeasibleCandidates({
      assumptions,
      vehicles: canonicalVehicles,
      orders,
      candidateLegs,
      maxCandidates: 20,
    });
    const bestProposed = candidates[0];
    const proposedAssignments: z.infer<typeof legEstimateSchema>[] = bestProposed
      ? bestProposed.assigned.map(a => candidateLegs.find(cl => cl.orderId === a.orderId && cl.vehicleId === a.vehicleId)!)
      : originalAssignments;

    const comparison = compareRepricedDispatchPlans({
      assumptions,
      vehicles: canonicalVehicles,
      orders,
      originalAssignments,
      proposedAssignments,
    });

    let savedId: string | null = null;
    if (body.persist) {
      const saved = await this.persistDispatchComparison(req, {
        assumptions,
        vehicles: canonicalVehicles,
        orders,
        originalAssignments,
        proposedAssignments,
      }, 'HYPOTHETICAL_UNVERIFIED_IMPORT');
      savedId = saved.id;
    }

    return {
      fileName: body.fileName,
      fileHash,
      snapshotId,
      evidenceMode: 'HYPOTHETICAL_UNVERIFIED_IMPORT' as const,
      warnings: ['NO_VERIFIED_SERVER_ROUTE_EVIDENCE', 'NO_VERIFIED_VEHICLE_POSITION'],
      totalRows: parsed.rows.length,
      validRows: orders.length,
      errors: [],
      canOptimize: false,
      savedId,
      comparison,
    };
  }

  @Get('dispatch/comparisons')
  @OrganizationAccess('dispatch')
  async listDispatchComparisons(@Req() req: ApiRequest) {
    const organizationId = req.get('x-organization-id') ?? '';
    const rows = await this.db.dataImportJob.findMany({
      where: { organizationId, dataset: 'TRIPS', idempotencyKey: { startsWith: 're-dispatch-cmp:' } },
      orderBy: { createdAt: 'desc' },
      take: 25,
      select: { id: true, idempotencyKey: true, fileHash: true, totalRows: true, validRows: true, errorRows: true, mapping: true, previewRows: true, createdAt: true },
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
          inputs: r.mapping,
          comparison: r.previewRows,
          createdAt: r.createdAt.toISOString(),
        };
      }),
    };
  }

  // RE-AUD-86/87: Strictly require tenant-owned UUID vehicles; resolve equipment, capacity & busy commitments from canonical DB!
  private async resolveTenantVehicles(
    organizationId: string,
    vehicles: z.infer<typeof vehicleSchema>[],
  ): Promise<z.infer<typeof vehicleSchema>[]> {
    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    for (const v of vehicles) {
      if (!uuidRe.test(v.vehicleId)) {
        throw new BadRequestException('TENANT_VEHICLE_UUID_REQUIRED');
      }
    }
    const uuids = vehicles.map(v => v.vehicleId);
    const [dbVehicles, activeTrips] = await Promise.all([
      this.db.vehicle.findMany({
        where: { organizationId, id: { in: uuids } },
        select: { id: true, plate: true, payloadKg: true, pallets: true, equipment: true, status: true },
      }),
      this.db.trip.findMany({
        where: { organizationId, vehicleId: { in: uuids }, status: { notIn: ['COMPLETED', 'CANCELLED'] } },
        select: { vehicleId: true, plannedPickup: true, plannedDelivery: true },
      }),
    ]);
    const byId = new Map(dbVehicles.map(v => [v.id, v]));
    for (const id of uuids) {
      if (!byId.has(id)) throw new NotFoundException('VEHICLE_NOT_FOUND_IN_ORGANIZATION');
    }
    const busyByVeh = new Map<string, Array<{ startIso: string; endIso: string }>>();
    for (const t of activeTrips) {
      const list = busyByVeh.get(t.vehicleId) ?? [];
      list.push({ startIso: t.plannedPickup.toISOString(), endIso: t.plannedDelivery.toISOString() });
      busyByVeh.set(t.vehicleId, list);
    }
    return vehicles.map(v => {
      const dbv = byId.get(v.vehicleId)!;
      if (!dbv.payloadKg || dbv.payloadKg <= 0) {
        throw new BadRequestException(`VEHICLE_PAYLOAD_UNVERIFIED:${dbv.plate}`);
      }
      const eq = (dbv.equipment ?? '').trim().toUpperCase();
      if (!eq) {
        throw new BadRequestException(`VEHICLE_EQUIPMENT_UNVERIFIED:${dbv.plate}`);
      }
      return {
        ...v,
        plate: dbv.plate,
        maxPayloadKg: dbv.payloadKg,
        maxPallets: dbv.pallets ?? 0,
        equipmentTypes: [eq],
        supportsColdChain: eq.includes('REEFER') || eq.includes('FRIGO'),
        existingBusyIntervals: busyByVeh.get(dbv.id) ?? [],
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

  // RE-AUD-89/90: Calculate actual unpaid principal after valid payments/reversals + normalize via trusted server FX!
  @Get('finance/actions')
  @OrganizationAccess('finance-read')
  async getOperationalActions(@Req() req: ApiRequest) {
    const organizationId = req.get('x-organization-id') ?? '';
    const [org, overdueInvoices, openTripsWithoutDocs, fxRows] = await Promise.all([
      this.db.organization.findUnique({ where: { id: organizationId }, select: { currency: true } }),
      this.db.receivableInvoice.findMany({
        where: { organizationId, status: { in: ['OPEN', 'PARTIAL', 'OVERDUE'] }, dueOn: { lt: new Date() } },
        select: {
          id: true,
          invoiceRef: true,
          customerName: true,
          amount: true,
          currency: true,
          issuedOn: true,
          dueOn: true,
          payments: { where: { reversedAt: null }, select: { amount: true, currency: true, paidOn: true } },
        },
        take: 50,
      }),
      this.db.trip.findMany({
        where: { organizationId, status: 'COMPLETED', financeReconciliations: { none: {} } },
        select: { id: true, reference: true },
        take: 50,
      }),
      this.db.fxRateRecord.findMany({
        orderBy: { rateDate: 'desc' },
        select: { currencyCode: true, rateDate: true, unit: true, forexSelling: true, forexBuying: true, provider: true, bulletinNo: true },
      }),
    ]);

    const baseCurrency = (org?.currency ?? 'TRY').trim().toUpperCase() as 'TRY' | 'EUR' | 'USD' | 'GBP';
    const facts: Array<{
      id: string;
      category: 'MAINTENANCE_CASHFLOW_RISK';
      reasonCode: string;
      evidenceSummary: string;
      estimatedMonthlyImpact: string;
      currency: 'TRY' | 'EUR' | 'USD' | 'GBP';
      confidence: 'HIGH' | 'MEDIUM' | 'LOW';
    }> = [];
    const unrankedMissingFx: Array<{ id: string; invoiceRef: string; currency: string; unpaidAmount: string }> = [];

    for (const inv of overdueInvoices) {
      const invCur = inv.currency.trim().toUpperCase();
      let settledInInv = decimal(0);
      let payMissing = false;
      for (const p of inv.payments) {
        const pc = p.currency.trim().toUpperCase();
        const pAmt = decimal(p.amount.toString());
        if (pc === invCur) settledInInv = settledInInv.add(pAmt);
        else {
          const conv = convertViaCanonicalFx(pAmt, pc, invCur, p.paidOn.toISOString().slice(0, 10), fxRows);
          if (!conv) { payMissing = true; break; }
          settledInInv = settledInInv.add(conv.converted);
        }
      }
      if (payMissing) continue;
      const unpaid = decimal(inv.amount.toString()).sub(settledInInv);
      if (unpaid.lte('0.0001')) continue;

      const toBase = convertViaCanonicalFx(unpaid, invCur, baseCurrency, inv.issuedOn.toISOString().slice(0, 10), fxRows);
      if (!toBase) {
        unrankedMissingFx.push({ id: inv.id, invoiceRef: inv.invoiceRef, currency: invCur, unpaidAmount: money(unpaid) });
        continue;
      }
      facts.push({
        id: `overdue-inv:${inv.id}`,
        category: 'MAINTENANCE_CASHFLOW_RISK',
        reasonCode: 'OVERDUE_RECEIVABLE_PRINCIPAL_EXPOSURE',
        evidenceSummary: `Vadesi geçmiş bakiye (tasarruf değildir): ${inv.invoiceRef} (${inv.customerName}) — kalan ${money(unpaid)} ${invCur}`,
        estimatedMonthlyImpact: money(toBase.converted),
        currency: baseCurrency,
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
      impactSemantics: 'RISK_EXPOSURE_NOT_SAVINGS' as const,
      baseCurrency,
      actions: result,
      unrankedMissingFx,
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
          financeReconciliations: latestApproval,
          financeEntries: { where: { reversedAt: null } },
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
      const latestSnap = trip.routeSnapshots[trip.routeSnapshots.length - 1];
      const isLatestExecutedAlt = latestSnap?.id === altSnap.id;
      const approval = currentApproval(trip);
      const actual = isLatestExecutedAlt && approval && approval.input.currency === baselineSnap.currency
        && (approval.executedAlternativeSnapshotId === undefined || approval.executedAlternativeSnapshotId === altSnap.id)
        && (approval.executedAlternativeId === undefined || approval.executedAlternativeId === revAlt.alternativeId)
        ? ledgerTotals(trip.financeEntries, approval.input.currency, approval.input.exchange, approval.basis)
        : null;
      if (actual && approval && actual.costs.size > 0 && actual.warnings.size === 0
          && actual.knownRevenue.eq(approval.revenue) && actual.knownCosts.eq(approval.cost)) {
        const actualCost = actual.knownCosts;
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
          trip: { select: {
            id: true, customer: { select: { id: true, name: true } },
            financeReconciliations: latestApproval,
            financeEntries: { where: { reversedAt: null }, select: { id: true, reversedAt: true } },
          } },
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
          customer: { select: { id: true, name: true } },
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
    // Names are not unique. Only join a name-only invoice or approval to an unambiguous record.
    const customerIds = new Map<string, Set<string>>();
    const register = (customer: { id: string; name: string } | null | undefined) => {
      if (!customer) return;
      const name = customer.name.trim();
      const ids = customerIds.get(name) ?? new Set<string>();
      ids.add(customer.id);
      customerIds.set(name, ids);
    };
    for (const entry of entries) register(entry.trip?.customer);
    for (const invoice of invoices) register(invoice.customer);
    const customerLabel = (record: { id: string; name: string } | null | undefined, fallback?: string) => {
      const name = record?.name.trim() || fallback?.trim() || 'UNASSIGNED_CUSTOMER';
      return record && (customerIds.get(name)?.size ?? 0) > 1 ? record.id : name;
    };
    const tripLabels = new Map<string, string>();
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

      const trip = e.trip;
      if (trip && !tripLabels.has(trip.id)) {
        tripLabels.set(trip.id, customerLabel(trip.customer, trip.customer ? undefined : currentApproval(trip)?.input.customer));
      }
      const b = ensure((trip && tripLabels.get(trip.id)) || 'UNASSIGNED_CUSTOMER');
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
      const b = ensure(customerLabel(inv.customer, inv.customerName));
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
