import { BadRequestException, Body, Controller, Get, Module, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  evaluateSavingsRadar,
  projectTwelveMonthFleet,
  rankDeterministicActions,
} from '@freightos/cpie';
import {
  compareRepricedDispatchPlans,
  generateBoundedFeasibleCandidates,
} from '@freightos/matching';
import { calibrateFullToFullFuelConsumption } from '@freightos/routing';
import { AuthorizationModule, OrganizationAccess } from './authorization';
import { SchemaPipe, type ApiRequest } from './http';

const fuelGradeSchema = z.enum(['DIESEL', 'GASOLINE_95', 'LPG_AUTOGAS', 'ADBLUE', 'ELECTRIC']);
const currencySchema = z.enum(['TRY', 'EUR', 'USD', 'GBP']);

const calibrateRequestSchema = z.object({
  fills: z.array(z.object({
    id: z.string().min(1).max(120),
    vehicleId: z.string().min(1).max(120).optional(),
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
    serverBaselineSnapshotId: z.string().min(1).max(120).nullable().optional(),
    completedTripActualId: z.string().min(1).max(120).nullable().optional(),
    ledgerReconciled: z.boolean().optional(),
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
  @Get('status')
  @OrganizationAccess('read')
  async status(@Req() req: ApiRequest) {
    return {
      organizationId: req.get('x-organization-id') ?? null,
      capabilities: {
        fuelCalibration: 'AVAILABLE_LOCAL',
        dispatchRepricing: 'AVAILABLE_LOCAL',
        savingsRadar: 'AVAILABLE_LOCAL',
        fleetForecast: 'AVAILABLE_LOCAL',
        deterministicActions: 'AVAILABLE_LOCAL',
        liveCommercialProviders: 'BLOCKED_EXTERNAL_PROVIDER',
      },
      productionGate: false,
      noteTr: 'Ticari canlı sağlayıcı kapıları kapalıdır; yerel deterministik hesaplama ve denetim modülleri aktiftir.',
    };
  }

  @Post('fuel/calibrate')
  @OrganizationAccess('read')
  async calibrateFuel(@Body(new SchemaPipe(calibrateRequestSchema)) body: z.infer<typeof calibrateRequestSchema>) {
    return calibrateFullToFullFuelConsumption(body.fills);
  }

  @Post('dispatch/compare')
  @OrganizationAccess('dispatch')
  async compareDispatch(@Body(new SchemaPipe(dispatchCompareSchema)) body: z.infer<typeof dispatchCompareSchema>) {
    return compareRepricedDispatchPlans(body);
  }

  @Post('dispatch/candidates')
  @OrganizationAccess('dispatch')
  async generateCandidates(@Body(new SchemaPipe(dispatchCandidatesSchema)) body: z.infer<typeof dispatchCandidatesSchema>) {
    return {
      candidates: generateBoundedFeasibleCandidates(body),
      requiresOperatorApproval: true,
      autoDispatchPerformed: false,
    };
  }

  @Post('finance/savings-radar')
  @OrganizationAccess('finance-read')
  async savingsRadar(@Body(new SchemaPipe(savingsRadarSchema)) body: z.infer<typeof savingsRadarSchema>) {
    // Server-side guard: client-asserted boolean flags are never accepted in schema or passed downstream
    return evaluateSavingsRadar(body.entries);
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
    return rankDeterministicActions(body.facts, {
      targetCurrency: body.targetCurrency,
      day: body.day,
      exchange: body.exchange,
    });
  }
}

@Module({
  imports: [AuthorizationModule],
  controllers: [ReIntelligenceController],
})
export class ReIntelligenceModule {}
