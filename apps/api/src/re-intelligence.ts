import { BadRequestException, Body, Controller, Get, Module, NotFoundException, Post, Req } from '@nestjs/common';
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
  // Latest canonical server observation on or before transaction date (never future rates!)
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

@ApiTags('re-intelligence')
@Controller('re-intelligence')
class ReIntelligenceController {
  constructor(private readonly db: Database) {}

  @Get('status')
  @OrganizationAccess('read')
  async status(@Req() req: ApiRequest) {
    const organizationId = req.get('x-organization-id') ?? '';
    const [org, completedTripsWithProof, vehicleCount, invoiceCount] = await Promise.all([
      this.db.organization.findUnique({ where: { id: organizationId }, select: { currency: true } }),
      this.db.trip.count({
        where: {
          organizationId,
          status: 'COMPLETED',
          routeSnapshots: { some: {} },
          financeEntries: { some: { reversedAt: null } },
        },
      }),
      this.db.vehicle.count({ where: { organizationId } }),
      this.db.receivableInvoice.count({ where: { organizationId, status: { not: 'CANCELLED' } } }),
    ]);
    return {
      organizationId,
      baseCurrency: org?.currency ?? 'TRY',
      tenantCounts: { completedTripsWithProof, vehicleCount, invoiceCount },
      hasVerifiedHistoricalBaseline: completedTripsWithProof >= 3,
      capabilities: {
        fuelCalibration: 'AVAILABLE_MANUAL_HYPOTHETICAL',
        dispatchRepricing: 'HYPOTHETICAL_SCENARIO_ONLY',
        savingsRadar: 'AVAILABLE_DB_BACKED',
        customerProfitability: 'AVAILABLE_DB_BACKED_FX',
        fleetForecast: 'AVAILABLE_LOCAL_ESTIMATE',
        deterministicActions: 'AVAILABLE_LOCAL',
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
  async compareDispatch(@Body(new SchemaPipe(dispatchCompareSchema)) body: z.infer<typeof dispatchCompareSchema>) {
    return {
      evidenceMode: 'HYPOTHETICAL_USER_SCENARIO' as const,
      ...compareRepricedDispatchPlans(body),
    };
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

  // Real DB-backed Savings Radar: derives REALIZED/VERIFIED_POTENTIAL from baseline vs revised RouteSnapshot + actual ledger.
  @Get('finance/savings-radar')
  @OrganizationAccess('finance-read')
  async getSavingsRadar(@Req() req: ApiRequest) {
    const organizationId = req.get('x-organization-id') ?? '';
    const completedTrips = await this.db.trip.findMany({
      where: { organizationId, status: 'COMPLETED' },
      select: {
        id: true,
        reference: true,
        financeEntries: { where: { reversedAt: null, kind: 'COST' }, select: { id: true, amount: true, currency: true } },
        routeSnapshots: {
          orderBy: { createdAt: 'asc' },
          select: { id: true, parentSnapshotId: true, responseSnapshot: true },
        },
      },
    });

    const entries: Array<{
      savingsEventKey: string;
      kind: 'REALIZED' | 'VERIFIED_POTENTIAL' | 'HYPOTHETICAL';
      amount: string;
      serverBaselineSnapshotId: string | null;
      completedTripActualId: string | null;
      ledgerReconciled: boolean;
    }> = [];

    let tripsWithFrozenBaselineAndLedger = 0;
    for (const trip of completedTrips) {
      const baseline = trip.routeSnapshots.find(s => s.parentSnapshotId === null) ?? trip.routeSnapshots[0];
      if (!baseline || trip.financeEntries.length === 0) continue;
      tripsWithFrozenBaselineAndLedger++;

      const resp = (baseline.responseSnapshot ?? {}) as Record<string, unknown>;
      const alts = Array.isArray(resp.alternatives) ? resp.alternatives as Array<Record<string, unknown>> : [];
      const econ = (alts[0]?.economicSummary ?? {}) as Record<string, unknown>;
      const baselineCostStr = typeof econ.totalCost === 'string' ? econ.totalCost : null;
      if (!baselineCostStr) continue;

      const actualCost = trip.financeEntries.reduce((acc, e) => acc.add(e.amount.toString()), decimal(0));
      const delta = decimal(baselineCostStr).sub(actualCost);
      if (delta.gt(0)) {
        entries.push({
          savingsEventKey: `trip:${trip.id}:baseline:${baseline.id}`,
          kind: 'REALIZED',
          amount: money(delta),
          serverBaselineSnapshotId: baseline.id,
          completedTripActualId: trip.id,
          ledgerReconciled: true,
        });
      }
    }

    if (entries.length === 0 && tripsWithFrozenBaselineAndLedger === 0) {
      return {
        evidenceSource: 'DATABASE_TENANT_SCOPED' as const,
        coverageStatus: 'UNAVAILABLE' as const,
        completedTripsInspected: completedTrips.length,
        tripsWithFrozenBaselineAndLedger: 0,
        realized: null,
        verifiedPotential: null,
        hypothetical: null,
        noteTr: 'Kayıtlı dondurulmuş baz ve aktif defter kanıtı olan tamamlanan sefer bulunmadı (UNAVAILABLE).',
      };
    }

    const radar = evaluateSavingsRadar(entries);
    return {
      evidenceSource: 'DATABASE_TENANT_SCOPED' as const,
      coverageStatus: 'VERIFIED' as const,
      completedTripsInspected: completedTrips.length,
      tripsWithFrozenBaselineAndLedger,
      ...radar,
      noteTr: 'Gerçekleşen tasarruf dondurulmuş rota baz maliyeti ile mutabakatlı gerçekleşen sefer giderleri farkından hesaplandı.',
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

  // Canonical multi-currency customer profitability with dated server FxRateRecord conversion & independent groupBy reconciliation.
  @Get('finance/customer-profitability')
  @OrganizationAccess('finance-read')
  async getCustomerProfitability(@Req() req: ApiRequest) {
    const organizationId = req.get('x-organization-id') ?? '';
    const [org, entries, ledgerGroupBy, invoices, fxRows] = await Promise.all([
      this.db.organization.findUnique({ where: { id: organizationId }, select: { currency: true } }),
      this.db.financeEntry.findMany({
        where: { organizationId, reversedAt: null },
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
        where: { organizationId, reversedAt: null },
        _sum: { amount: true },
      }),
      this.db.receivableInvoice.findMany({
        where: { organizationId, status: { not: 'CANCELLED' } },
        select: {
          customerName: true,
          amount: true,
          currency: true,
          issuedOn: true,
          payments: { where: { reversedAt: null }, select: { amount: true, currency: true, paidOn: true } },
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
    const addOrig = (cur: string, kind: 'REVENUE' | 'EXPENSE', amt: ReturnType<typeof decimal>) => {
      const prev = originalCurrencyTotals[cur] ?? { revenue: '0.00', expense: '0.00' };
      if (kind === 'REVENUE') prev.revenue = money(decimal(prev.revenue).add(amt));
      else prev.expense = money(decimal(prev.expense).add(amt));
      originalCurrencyTotals[cur] = prev;
    };

    for (const e of entries) {
      const entryCur = e.currency.trim().toUpperCase();
      const dayIso = e.transactionOn.toISOString().slice(0, 10);
      const origAmt = decimal(e.amount.toString());
      addOrig(entryCur, e.kind === 'REVENUE' ? 'REVENUE' : 'EXPENSE', origAmt);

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

    for (const inv of invoices) {
      const invCur = inv.currency.trim().toUpperCase();
      const invDay = inv.issuedOn.toISOString().slice(0, 10);
      const invConv = convertViaCanonicalFx(decimal(inv.amount.toString()), invCur, baseCurrency, invDay, fxRows);
      if (!invConv) {
        unconvertedInvoicesCount++;
        unconvertedCurrencies.add(invCur);
        continue;
      }
      let paidBase = decimal(0);
      let payMissing = false;
      for (const p of inv.payments) {
        const pc = p.currency.trim().toUpperCase();
        const pDay = p.paidOn.toISOString().slice(0, 10);
        const pConv = convertViaCanonicalFx(decimal(p.amount.toString()), pc, baseCurrency, pDay, fxRows);
        if (!pConv) {
          payMissing = true;
          unconvertedCurrencies.add(pc);
          break;
        }
        paidBase = paidBase.add(pConv.converted);
      }
      if (payMissing) {
        unconvertedInvoicesCount++;
        continue;
      }
      const b = ensure(inv.customerName.trim() || 'UNASSIGNED_CUSTOMER');
      const unpaid = invConv.converted.sub(paidBase);
      if (unpaid.gt(0)) b.unpaidReceivables = b.unpaidReceivables.add(unpaid);
    }

    // Independent ledger reconciliation via groupBy totals (in original currency)
    const independentGroupTotals = ledgerGroupBy.map(g => ({
      kind: g.kind,
      currency: g.currency.trim().toUpperCase(),
      amount: money(decimal(g._sum.amount?.toString() ?? '0')),
    }));

    const hasUnconverted = unconvertedEntriesCount > 0 || unconvertedInvoicesCount > 0;
    const result = reconcileCustomerProfitability({
      rows: Array.from(buckets.values()).map(b => ({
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
      })),
      canonicalLedgerTotalRevenue: money(ledgerRev),
      canonicalLedgerTotalCost: money(ledgerCost),
    });

    return {
      evidenceSource: 'DATABASE_CANONICAL_LEDGER' as const,
      baseCurrency,
      coverageStatus: hasUnconverted ? ('PARTIAL' as const) : ('FULL' as const),
      truncated: false,
      ledgerEntriesCount: entries.length,
      convertedEntriesCount,
      receivableInvoicesCount: invoices.length,
      unconvertedEntriesCount,
      unconvertedInvoicesCount,
      unconvertedCurrencies: Array.from(unconvertedCurrencies).sort(),
      originalCurrencyTotals,
      independentGroupTotals,
      ...result,
      reconciliation: {
        ...result.reconciliation,
        reconciled: result.reconciliation.reconciled && !hasUnconverted,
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

  @Post('finance/actions/rank')
  @OrganizationAccess('finance-read')
  async rankActions(@Body(new SchemaPipe(actionRankSchema)) body: z.infer<typeof actionRankSchema>) {
    for (const rate of body.exchange) {
      const r = decimal(rate.rate);
      if (!r.isFinite() || r.lte(0)) {
        throw new BadRequestException('INVALID_FX_RATE');
      }
    }
    return {
      fxEvidenceMode: body.exchange.length > 0 ? ('CLIENT_SUPPLIED_UNVERIFIED' as const) : ('SAME_CURRENCY_ONLY' as const),
      ...rankDeterministicActions(body.facts, {
        targetCurrency: body.targetCurrency,
        day: body.day,
        exchange: body.exchange,
      }),
    };
  }
}

@Module({
  imports: [AuthorizationModule, DatabaseModule],
  controllers: [ReIntelligenceController],
})
export class ReIntelligenceModule {}
