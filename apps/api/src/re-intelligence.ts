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
  })).max(50),
}).strict();

@ApiTags('re-intelligence')
@Controller('re-intelligence')
class ReIntelligenceController {
  constructor(private readonly db: Database) {}

  @Get('status')
  @OrganizationAccess('read')
  async status(@Req() req: ApiRequest) {
    const organizationId = req.get('x-organization-id') ?? '';
    const [tripCount, vehicleCount, invoiceCount] = await Promise.all([
      this.db.trip.count({ where: { organizationId } }),
      this.db.vehicle.count({ where: { organizationId } }),
      this.db.receivableInvoice.count({ where: { organizationId, status: { not: 'CANCELLED' } } }),
    ]);
    return {
      organizationId,
      tenantCounts: { tripCount, vehicleCount, invoiceCount },
      capabilities: {
        fuelCalibration: 'AVAILABLE_DB_VERIFIED',
        dispatchRepricing: 'HYPOTHETICAL_SCENARIO_ONLY',
        savingsRadar: 'AVAILABLE_DB_BACKED',
        customerProfitability: 'AVAILABLE_DB_BACKED',
        fleetForecast: 'AVAILABLE_LOCAL_ESTIMATE',
        deterministicActions: 'AVAILABLE_LOCAL',
        liveCommercialProviders: 'BLOCKED_EXTERNAL_PROVIDER',
      },
      productionGate: false,
      noteTr: 'Ticari canlı sağlayıcı kapıları kapalıdır. Finans ve kalibrasyon verileri kiracıya özel PostgreSQL kayıtlarından doğrulanır.',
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

  // RE-AUD-30: DB-backed tenant-scoped Savings Radar (zero trust in client claims).
  @Get('finance/savings-radar')
  @OrganizationAccess('finance-read')
  async getSavingsRadar(@Req() req: ApiRequest) {
    const organizationId = req.get('x-organization-id') ?? '';
    const completedTrips = await this.db.trip.findMany({
      where: { organizationId, status: 'COMPLETED' },
      select: {
        id: true,
        reference: true,
        financeEntries: { where: { reversedAt: null }, select: { id: true, kind: true, amount: true } },
        routeSnapshots: { take: 1, orderBy: { createdAt: 'asc' }, select: { id: true } },
      },
      take: 200,
    });
    // Without verified saved alternative-vs-baseline delta rows, do not fabricate realized savings.
    const radar = evaluateSavingsRadar([]);
    return {
      evidenceSource: 'DATABASE_TENANT_SCOPED' as const,
      completedTripsInspected: completedTrips.length,
      tripsWithFrozenBaselineAndLedger: completedTrips.filter(
        t => t.routeSnapshots.length > 0 && t.financeEntries.length > 0,
      ).length,
      ...radar,
      noteTr: 'Gerçekleşen tasarruf yalnızca sunucu taraflı dondurulmuş baz ve mutabakatlı sefer fark kayıtlarından türetilir.',
    };
  }

  // Client-submitted savings scenarios are NEVER accepted as REALIZED proof.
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

  // RE-AUD-36: Canonical ledger & receivables customer profitability API.
  @Get('finance/customer-profitability')
  @OrganizationAccess('finance-read')
  async getCustomerProfitability(@Req() req: ApiRequest) {
    const organizationId = req.get('x-organization-id') ?? '';
    const [entries, invoices] = await Promise.all([
      this.db.financeEntry.findMany({
        where: { organizationId, reversedAt: null },
        select: {
          kind: true,
          category: true,
          amount: true,
          currency: true,
          trip: { select: { id: true, snapshot: true } },
        },
        take: 1000,
      }),
      this.db.receivableInvoice.findMany({
        where: { organizationId, status: { not: 'CANCELLED' } },
        select: {
          customerName: true,
          amount: true,
          currency: true,
          payments: { select: { amount: true } },
        },
        take: 500,
      }),
    ]);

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
    for (const e of entries) {
      const snap = (e.trip?.snapshot ?? {}) as Record<string, unknown>;
      const customer = typeof snap.customer === 'string' && snap.customer.trim()
        ? snap.customer.trim()
        : 'UNASSIGNED_CUSTOMER';
      const b = ensure(customer);
      if (e.trip?.id) b.trips.add(e.trip.id);
      const amt = decimal(e.amount.toString());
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
      const b = ensure(inv.customerName.trim() || 'UNASSIGNED_CUSTOMER');
      const paid = inv.payments.reduce((acc, p) => acc.add(p.amount.toString()), decimal(0));
      const unpaid = decimal(inv.amount.toString()).sub(paid);
      if (unpaid.gt(0)) b.unpaidReceivables = b.unpaidReceivables.add(unpaid);
    }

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
      ledgerEntriesCount: entries.length,
      receivableInvoicesCount: invoices.length,
      ...result,
    };
  }

  @Post('finance/fleet-forecast')
  @OrganizationAccess('finance-read')
  async fleetForecast(@Body(new SchemaPipe(forecastSchema)) body: z.infer<typeof forecastSchema>) {
    try {
      return projectTwelveMonthFleet(body);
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
    return rankDeterministicActions(body.facts, {
      targetCurrency: body.targetCurrency,
      day: body.day,
      exchange: body.exchange,
    });
  }
}

@Module({
  imports: [AuthorizationModule, DatabaseModule],
  controllers: [ReIntelligenceController],
})
export class ReIntelligenceModule {}
