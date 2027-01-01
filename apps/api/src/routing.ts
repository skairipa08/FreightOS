import { observe } from './security-monitor';
import { localGatewayEndpoint, providerJson } from '@freightos/routing';
import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  Optional,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  catalogVariant,
  financeCurrency,
  geocodeRequestSchema,
  geocodeResponseSchema,
  idSchema,
  pageQuerySchema,
  profileInput,
  providerStatusResponseSchema,
  registeredTechnical,
  routeCalculateRequestSchema,
  routeCalculateResponseSchema,
  tomtomComparisonInput, tomtomPairInput, tomtomPairResult, type TomtomPairInput,
  tomtomComparisonResult,
  type TomtomComparisonInput,
  type TomtomComparisonResult,
  routeManualTollOverrideRequestSchema,
  routeReturnCompareRequestSchema,
  routeReturnCompareResponseSchema,
  routeSnapshotSummarySchema,
  tollChargeEventSchema,
  restFacilityQuerySchema,
  smartRestPlanRequestSchema,
  smartRestPlanResponseSchema,
  trRestFacilityRecordSchema,
  restAmenityCodeSchema,
  routeEconomicsCompareRequestSchema,
  routeEconomicsCompareResponseSchema,
  turkishAuthorizedTariffSourceSchema,
  turkishTariffValidityStatusSchema,
  fuelStationQuerySchema,
  fuelTypeCodeSchema,
  trFuelStationRecordSchema,
  fuelPlanRequestSchema,
  fuelPlanResponseSchema,
  fuelReconcileRequestSchema,
  fuelReconcileResponseSchema,
  type AppliedCalibration,
  type CostInput,
  type FuelPlanRequest,
  type FuelPlanResponse,
  type FuelReconcileRequest,
  type FuelReconcileResponse,
  type FuelStationQuery,
  type RestFacilityQuery,
  type RouteEconomicsCompareRequest,
  type RouteEconomicsCompareResponse,
  type SmartRestPlanRequest,
  type SmartRestPlanResponse,
  type Curve,
  type FinanceProfileInput,
  type GeocodeRequest,
  type RouteCalculateRequest,
  type RouteCalculateResponse,
  type RouteManualTollOverrideRequest,
  type RouteReturnCompareRequest,
  type RoutingBillingBreakdown,
  type RoutingProviderId,
  type Source,
} from '@freightos/contracts';
import type { Prisma } from '@prisma/client';
import {
  CustomRoutingAdapter,
  EmbeddedRouteTrafficProvider,
  FixtureRoutingAdapter,
  FixtureTrafficProvider,
  FixtureWeatherAdapter,
  HereRoutingAdapter,
  MetNorwayAdapter,
  OpenMeteoWeatherAdapter,
  ProviderExecutor,
  OutsideTurkeyCoverageError,
  createValhallaDetourMeasurer,
  planSmartRestStops,
  queryTrRestFacilities,
  compareRouteEconomics,
  deriveRouteEconomicsInputFromAlternative,
  evaluateTurkishTariffValidity,
  getTurkishTariffPublishingSummary,
  resolveTurkishTariffDateIstanbul,
  RouteEconomicsValidationError,
  planFuelStops,
  queryTrFuelStations,
  reconcileFuelExpenses,
  TURKISH_AUTHORIZED_TARIFF_SOURCES_2026,
  TURKISH_AUTHORIZED_TARIFF_SOURCES_2027,
  TURKISH_TARIFF_2027_CHECKED_UNTIL,
  TURKISH_TARIFF_2027_VERIFIED_EFFECTIVE_FROM,
  TURKISH_TARIFF_VERIFIED_UNTIL,
  TURKISH_TOLL_DEFAULT_VAT_RATE,
  PtvRoutingAdapter,
  QuotaTracker,
  TruckRoutingEngine,
  UnconfiguredTrafficProvider,
  addOperationToBreakdown,
  applyManualTollOverride,
  buildRouteCacheKey,
  buildTruckRouteProfile,
  computeEffectiveCacheTtlSeconds,
  computeNextTariffAndBanBoundaryMs,
  computeTariffAndBanWindowKey,
  countryToDefaultTimeZone,
  deterministicDigest,
  emptyBillingBreakdown,
  evaluateAlternativeEconomics,
  formatLocalIsoInTimeZone,
  inferTurkishProvincePlates,
  type LiveDynamicContext,
  type RoutingFinanceContext,
  type RoutingProviderAdapter,
  type VehicleProfileAssetInput,
  canRecommendRoute,
  deduplicateAndTagAlternatives,
} from '@freightos/routing';
import { TomtomEconomics } from './tomtom-economics';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AuditLogs } from './audit-logs';
import { AuthorizationModule, OrganizationAccess, permits } from './authorization';
import {
  applyConsumptionCalibrationToCurve,
  resolveActiveCalibrations,
  type ResolvedVehicleCalibrations,
} from './calibration-resolver';
import { CONFIG, ConfigModule, type Config } from './config';
import { decimal, money, validSource } from './cpie';
import { Database, DatabaseModule } from './database';
import { json } from './finance-estimates';
import { SchemaPipe, type ApiRequest } from './http';
import { Contract } from './openapi';
import { OperationsStore, OperationsStoreModule } from './operations-store';
import { LiveDataModule } from './live-data/controller';
import { LiveDataService } from './live-data/service';
import { TenantRouteCache } from './routing-cache';
import { istanbulPeriod } from './istanbul-time';
import { resolveConfiguredUnitCost } from './unit-economics';

function parseCanonicalDecimal(v: string | null | undefined) {
  if (v === null || v === undefined || v.trim() === '') return null;
  try {
    const d = decimal(v.trim());
    return d.isFinite() && !d.isNegative() ? d : null;
  } catch {
    return null;
  }
}

function decimalsCanonicallyEqual(a: string | null | undefined, b: string | null | undefined): boolean {
  const da = parseCanonicalDecimal(a);
  const db = parseCanonicalDecimal(b);
  if (da === null && db === null) return (a ?? null) === (b ?? null);
  if (da === null || db === null) return false;
  return da.eq(db);
}

function numbersClose(a: number, b: number): boolean {
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 1e-6;
}

function crossingTimesEqual(
  clientTimes: readonly string[] | undefined,
  serverTimes: readonly string[] | undefined,
): boolean {
  if (clientTimes === undefined) return true;
  const serverList = serverTimes ?? [];
  if (clientTimes.length !== serverList.length) return false;
  const clientMs = clientTimes.map(t => Date.parse(t)).sort((x, y) => x - y);
  const serverMs = serverList.map(t => Date.parse(t)).sort((x, y) => x - y);
  return clientMs.every((t, idx) => Number.isFinite(t) && t === serverMs[idx]);
}

function crossingEventsEqual(
  clientEvents: RouteEconomicsCompareRequest['alternatives'][number]['tollCrossingEvents'],
  serverEvents: RouteEconomicsCompareRequest['alternatives'][number]['tollCrossingEvents'],
): boolean {
  if (clientEvents === undefined) return true;
  const serverList = serverEvents ?? [];
  if (clientEvents.length !== serverList.length) return false;
  const canonicalize = (
    events: NonNullable<RouteEconomicsCompareRequest['alternatives'][number]['tollCrossingEvents']>,
  ) =>
    events
      .map((ev) => {
        const ms = Date.parse(ev.crossingAtIso);
        if (!Number.isFinite(ms)) return null;
        const ver = ev.tariffVersion ? ev.tariffVersion.trim() : '';
        const doc = ev.sourceDocument ? ev.sourceDocument.trim() : '';
        return `${ms}|${ver}|${doc}`;
      })
      .sort((a, b) => (a ?? '').localeCompare(b ?? ''));
  const clientNorm = canonicalize(clientEvents);
  const serverNorm = canonicalize(serverList);
  return clientNorm.every((val, idx) => val !== null && val === serverNorm[idx]);
}

const snapshotListSchema = z.object({
  page: z.number().int(),
  limit: z.number().int(),
  total: z.number().int(),
  items: z.array(routeSnapshotSummarySchema),
});

function parseProfile(row: {
  name: string;
  effectiveOn: Date;
  kind: string;
  vehicleId: string | null;
  driverId: string | null;
  configuration: unknown;
}): FinanceProfileInput | null {
  const parsed = profileInput.safeParse({
    name: row.name,
    effectiveOn: row.effectiveOn.toISOString().slice(0, 10),
    kind: row.kind,
    ...(row.vehicleId ? { vehicleId: row.vehicleId } : {}),
    ...(row.driverId ? { driverId: row.driverId } : {}),
    configuration: row.configuration,
  });
  return parsed.success ? parsed.data : null;
}

@Injectable()
export class RoutingService {
  private readonly engine: TruckRoutingEngine;
  private readonly cache: TenantRouteCache;
  private readonly quota: QuotaTracker;
  private readonly fixtureAdapter: FixtureRoutingAdapter | null;

  constructor(
    @Inject(CONFIG) private readonly config: Config,
    private readonly db: Database,
    private readonly store: OperationsStore,
    private readonly audit: AuditLogs,
    @Optional() private readonly liveData?: LiveDataService,
  ) {
    this.cache = new TenantRouteCache(db);
    this.quota = new QuotaTracker(config.routing.tenantDailyBudget);
    const executor = new ProviderExecutor({
      timeoutMs: config.routing.timeoutMs,
      maxRetries: config.routing.maxRetries,
    });

    const adapters: RoutingProviderAdapter[] = [
      new HereRoutingAdapter({ apiKey: config.routing.hereApiKey }),
      new PtvRoutingAdapter({ apiKey: config.routing.ptvApiKey }),
      new CustomRoutingAdapter({
        baseUrl: config.routing.customBaseUrl,
        apiKey: config.routing.customApiKey,
        expectedGatewayIdentity: config.routing.customExpectedGatewayIdentity,
        expectedDatasetId: config.routing.customExpectedDatasetId,
        expectedDatasetChecksum: config.routing.customExpectedDatasetChecksum,
        allowedLicenses: config.routing.customAllowedLicenses,
        allowInsecureLoopback: config.nodeEnv !== 'production',
      }),
    ];

    this.fixtureAdapter = config.routing.allowFixture ? new FixtureRoutingAdapter() : null;
    if (this.fixtureAdapter) {
      adapters.push(this.fixtureAdapter);
    }

    const hasRealRoutingProvider = Boolean(
      config.routing.hereApiKey || config.routing.ptvApiKey || config.routing.customBaseUrl,
    );
    const trafficProvider = config.routing.allowFixture
      ? new FixtureTrafficProvider()
      : hasRealRoutingProvider
        ? new EmbeddedRouteTrafficProvider()
        : new UnconfiguredTrafficProvider();

    const weatherProvider = config.routing.metNorwayContact && !config.routing.allowFixture
      ? new MetNorwayAdapter(config.routing.metNorwayContact)
      : config.routing.weatherOpenMeteoCommercialConfirmed
      ? new OpenMeteoWeatherAdapter({
          commercialLicenseConfirmed: true,
          baseUrl: config.routing.weatherOpenMeteoBaseUrl,
          apiKey: config.routing.weatherOpenMeteoApiKey,
        })
      : config.routing.weatherAllowFixture
        ? new FixtureWeatherAdapter()
        : new OpenMeteoWeatherAdapter();

    this.engine = new TruckRoutingEngine({
      adapters,
      primaryProvider: config.routing.primaryProvider,
      fallbackProvider: config.routing.fallbackProvider,
      executor,
      quota: this.quota,
      cache: this.cache,
      trafficProvider,
      weatherProvider,
    });
  }

  /** Allows integration tests to toggle or reset fixture/engine state safely in test mode only. */
  getEngineForTesting(): TruckRoutingEngine {
    return this.engine;
  }

  /**
   * Atomically checks and reserves tenant daily routing quota in PostgreSQL using a per-tenant+day advisory lock.
   * Prevents concurrent requests or multi-instance pods from exceeding dailyBudget.
   */
  private async reserveTenantQuotaAtomic(
    organizationId: string,
    dayUtc: string,
    providerId: RoutingProviderId,
    units: number,
    dailyBudget: number,
  ): Promise<boolean> {
    if (units <= 0) return true;
    const lockKey = `${organizationId}:${dayUtc}`;
    return this.db.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
      const sumRows = await tx.$queryRaw<Array<{ total: number }>>`
        SELECT COALESCE(SUM("requestCount"), 0)::int AS total
        FROM "RoutingProviderUsage"
        WHERE "organizationId" = ${organizationId}::uuid AND "dayUtc" = ${dayUtc}
      `;
      const used = Number(sumRows[0]?.total ?? 0);
      if (used + units > dailyBudget) {
        return false;
      }
      await tx.$executeRaw`
        INSERT INTO "RoutingProviderUsage" ("organizationId", "dayUtc", "providerId", "requestCount", "cacheHits", "errors", "operationBreakdown", "updatedAt")
        VALUES (${organizationId}::uuid, ${dayUtc}, ${providerId}, ${units}, 0, 0, '{}'::jsonb, NOW())
        ON CONFLICT ("organizationId", "dayUtc", "providerId")
        DO UPDATE SET
          "requestCount" = "RoutingProviderUsage"."requestCount" + ${units},
          "updatedAt" = NOW()
      `;
      const period = istanbulPeriod(new Date());
      const idempotencyKey = `routing:${organizationId}:${dayUtc}:${providerId}:${used + units}`;
      const routingCost = resolveConfiguredUnitCost(this.config.providerUnitCosts, 'routing');
      const routingCostMinor = routingCost.rateMinor !== null ? BigInt(Math.round(units * routingCost.rateMinor)) : null;
      await tx.$executeRaw`
        INSERT INTO "ServiceMeterEvent" (
          "id", "organizationId", "idempotencyKey", "category", "units", "unitLabel",
          "rateMinor", "costMinor", "currency", "basis", "source", "sourceDate", "period", "isSharedOverhead"
        )
        VALUES (
          ${randomUUID()}::uuid, ${organizationId}::uuid, ${idempotencyKey}, 'routing', ${units}, 'request',
          ${routingCost.rateMinor}, ${routingCostMinor}, ${routingCost.currency}, 'measured', ${'routing-engine:' + providerId}, NOW(), ${period}, false
        )
        ON CONFLICT ("idempotencyKey") DO NOTHING
      `;
      return true;
    });
  }

  private buildFullRouteCacheKey(
    input: RouteCalculateRequest,
    vehicleProfile: ReturnType<typeof buildTruckRouteProfile>,
    effectiveAdapter: RoutingProviderAdapter,
    nowIso: string,
    liveDynamicKey = 'NO_LIVE_DYN',
    financeContextHash = 'NO_FIN',
  ): string {
    const departureIso = input.departureAt ?? nowIso;
    const isExplicitDeparture = Boolean(input.departureAt);
    const depTz = countryToDefaultTimeZone(input.pickupLocation.country ?? input.vehicleStartLocation?.country);
    const localDepIso = formatLocalIsoInTimeZone(departureIso, depTz);
    const localDepDate = localDepIso.slice(0, 10);
    const localDepTime = localDepIso.slice(11, 16);
    const driverContextHash = input.driverState
      ? deterministicDigest(JSON.stringify(input.driverState)).slice(0, 16)
      : 'NO_DRIVER_STATE';
    const envContextHash = deterministicDigest(
      JSON.stringify({
        waits: input.waitEvents ?? [],
        promised: input.promisedDeliveryAt ?? null,
        sens: input.enableEnvironmentalSensitivity ?? true,
        maxIter: input.maxRecalculationIterations ?? 3,
        liveDynamicKey,
        currency: input.currency,
        revenue: input.revenue ?? null,
        revenueCurrency: input.revenueCurrency ?? null,
        fuelPrice: input.fuelPrice ?? null,
        fuelPriceCurrency: input.fuelPriceCurrency ?? null,
        variableOnly: input.variableOnly ?? false,
        exchange: (input.exchange ?? []).map(e => `${e.date}:${e.from}>${e.to}:${e.rate}`).sort(),
        financeDate: nowIso.slice(0, 10),
        financeDigest: financeContextHash,
      }),
    ).slice(0, 16);
    const tariffRegimeKey = computeTariffAndBanWindowKey(
      departureIso,
      depTz,
      vehicleProfile.actualTotalCombinationKg,
    );
    return buildRouteCacheKey({
      origin: input.vehicleStartLocation ?? input.pickupLocation,
      pickup: input.pickupLocation,
      delivery: input.deliveryLocation,
      waypoints: input.waypoints,
      vehicleProfileHash: vehicleProfile.profileVersionHash,
      payloadKg: input.payloadKg,
      departureBucketIso: departureIso,
      isExplicitDeparture,
      departureLocalDate: localDepDate,
      departureLocalTime: localDepTime,
      departureTimeZone: depTz,
      tariffRegimeKey,
      driverContextHash,
      environmentalContextHash: envContextHash,
      includeTraffic: input.includeTraffic ?? true,
      includeWeather: input.includeWeather ?? true,
      quoteAsOfUtc: input.quoteAsOfUtc ?? null,
      objectives: input.objectives,
      avoidTolls: input.avoidTolls,
      avoidFerry: input.avoidFerry,
      avoidCountries: input.avoidCountries,
      providerId: effectiveAdapter.providerId,
      providerVersion: effectiveAdapter.providerVersion,
    });
  }

  /**
   * Strips ALL financial fields and re-derives selection/ordering strictly operationally
   * so VIEWER role can NEVER infer lowest-cost route, profit margins, or toll prices indirectly.
   */
  private redactResponseForViewer(resp: RouteCalculateResponse): RouteCalculateResponse {
    const opsSorted = [...resp.alternatives].sort((a, b) => {
      if (a.totalDrivingMinutes !== b.totalDrivingMinutes) {
        return a.totalDrivingMinutes - b.totalDrivingMinutes;
      }
      if (a.totalDistanceKm !== b.totalDistanceKm) {
        return a.totalDistanceKm - b.totalDistanceKm;
      }
      return a.alternativeId.localeCompare(b.alternativeId);
    });
    const opsSelectedId = opsSorted.find(canRecommendRoute)?.alternativeId ?? null;

    const redactToll = (ts: RouteCalculateResponse['alternatives'][number]['tollSummary']) => ({
      ...ts,
      knownTotalAmount: '0.00',
      completeTotalAmount: null,
      cashOutflowAdditionalAmount: '0.00',
      accountingAllocatedAmount: '0.00',
      redactedByRole: true,
      countryTotals: ts.countryTotals.map(ct => ({ ...ct, knownAmount: '0.00' })),
      events: ts.events.map(ev => ({
        ...ev,
        amount: null,
        normalizedAmount: null,
        additionalCashOutflow: null,
        accountingAllocatedAmount: null,
      })),
    });

    const redactedAlts = opsSorted.map(alt => ({
      ...alt,
      isRecommended: alt.alternativeId === opsSelectedId,
      objectivesMatched: alt.objectivesMatched.filter(o => o !== 'LOWEST_ECONOMIC_COST'),
      economicSummary: null,
      scenarios: null,
      environmentalFuelImpact: alt.environmentalFuelImpact
        ? { ...alt.environmentalFuelImpact, costDelta: null }
        : undefined,
      tollSummary: redactToll(alt.tollSummary),
      legs: alt.legs.map(leg => ({
        ...leg,
        tollSummary: redactToll(leg.tollSummary),
        countryBreakdown: leg.countryBreakdown.map(cb => ({ ...cb, tollAmount: null })),
      })),
    }));

    return {
      ...resp,
      alternatives: redactedAlts,
      selectedAlternativeId: opsSelectedId,
    };
  }

  private assertProviderPermission(providerId: RoutingProviderId | undefined) {
    if (providerId === 'FIXTURE' && !this.config.routing.allowFixture) {
      throw new ForbiddenException({ code: 'FIXTURE_PROVIDER_DISABLED', message: 'Fixture provider is disabled in this environment.' });
    }
  }

  async getProviders(request: ApiRequest) {
    const organizationId = request.scope!.organizationId;
    const dayUtc = new Date().toISOString().slice(0, 10);
    const status = this.engine.getStatus();
    const [dbUsage, usageRows] = await Promise.all([
      this.db.routingProviderUsage.aggregate({
        where: { organizationId, dayUtc },
        _sum: { requestCount: true },
      }),
      this.db.routingProviderUsage.findMany({
        where: { organizationId, dayUtc },
        select: { operationBreakdown: true },
      }),
    ]);
    const usedToday = Math.max(
      this.quota.getUsed(organizationId, dayUtc),
      dbUsage._sum.requestCount ?? 0,
    );
    const billingBreakdown: RoutingBillingBreakdown = emptyBillingBreakdown();
    for (const row of usageRows) {
      const ob = (row.operationBreakdown ?? {}) as Partial<RoutingBillingBreakdown>;
      billingBreakdown.geocodeUnits += Number(ob.geocodeUnits ?? 0);
      billingBreakdown.reverseGeocodeUnits += Number(ob.reverseGeocodeUnits ?? 0);
      billingBreakdown.routeLegUnits += Number(ob.routeLegUnits ?? 0);
      billingBreakdown.tollUnits += Number(ob.tollUnits ?? 0);
      billingBreakdown.matrixUnits += Number(ob.matrixUnits ?? 0);
      billingBreakdown.weatherBatchUnits += Number(ob.weatherBatchUnits ?? 0);
      billingBreakdown.trafficUnits += Number(ob.trafficUnits ?? 0);
      billingBreakdown.retryUnits += Number(ob.retryUnits ?? 0);
      billingBreakdown.fallbackUnits += Number(ob.fallbackUnits ?? 0);
      billingBreakdown.totalUnits += Number(ob.totalUnits ?? 0);
    }
    const dailyBudget = this.config.routing.tenantDailyBudget;
    return {
      primaryProvider: status.primaryProvider,
      fallbackProvider: status.fallbackProvider,
      allowFixtureInEnv: this.config.routing.allowFixture,
      singleflightScope: status.singleflightScope,
      trafficProviderConfigured: status.trafficProviderConfigured,
      weatherProviderConfigured: status.weatherProviderConfigured,
      providers: status.providers,
      countryTollMatrix: status.countryTollMatrix,
      tenantQuota: {
        dailyBudget,
        usedToday,
        remainingToday: Math.max(0, dailyBudget - usedToday),
        dayUtc,
        billingBreakdown,
      },
    };
  }

  private async loadVehicleAndFinanceContext(params: {
    organizationId: string;
    vehicleId?: string;
    trailerId?: string | null;
    driverId?: string;
    listingId?: string;
    tripId?: string;
    freightId?: string;
    payloadKg: number;
    adrClass?: string;
    adrTunnelCode?: 'NONE' | 'B' | 'C' | 'D' | 'E';
    currency: 'EUR' | 'TRY' | 'USD' | 'GBP';
    day: string;
    canViewFinance: boolean;
    fuelPrice?: string;
    fuelPriceCurrency?: 'EUR' | 'TRY' | 'USD' | 'GBP';
    exchange?: RouteCalculateRequest['exchange'];
    variableOnly?: boolean;
    provincePlateCodes?: number[];
    applyCalibration?: boolean;
  }): Promise<{
    vehicleAsset: VehicleProfileAssetInput;
    payloadLimit?: number;
    finance: RoutingFinanceContext;
    activeCalibrations: ResolvedVehicleCalibrations;
    listingMeta: { version: number; price: string | null; currency: 'EUR' | 'TRY' | 'USD' | 'GBP' } | null;
    freightMeta: { id: string; version: number } | null;
  }> {
    const { organizationId, vehicleId, trailerId, driverId, listingId, tripId, freightId } = params;
    const applyCalibration = params.applyCalibration ?? true;

    const [vehicle, trailer, driver, listing, trip, freight, profiles, activeCalibrations] = await Promise.all([
      vehicleId
        ? this.db.vehicle.findFirst({
            where: { id: vehicleId, organizationId, archivedAt: null },
            include: { catalogVariant: { select: { payload: true } } },
          })
        : Promise.resolve(null),
      trailerId
        ? this.db.vehicle.findFirst({
            where: { id: trailerId, organizationId, archivedAt: null },
            include: { catalogVariant: { select: { payload: true } } },
          })
        : Promise.resolve(null),
      driverId
        ? this.db.driver.findFirst({ where: { id: driverId, organizationId, archivedAt: null } })
        : Promise.resolve(null),
      listingId
        ? this.db.marketplaceListing.findFirst({
            where: {
              id: listingId,
              OR: [
                { organizationId },
                { status: 'PUBLISHED', recipientId: null },
                { status: 'PUBLISHED', recipientId: organizationId },
              ],
            },
          })
        : Promise.resolve(null),
      tripId ? this.db.trip.findFirst({ where: { id: tripId, organizationId } }) : Promise.resolve(null),
      freightId ? this.db.freightListing.findFirst({ where: { id: freightId, organizationId } }) : Promise.resolve(null),
      params.canViewFinance
        ? this.db.financeProfile.findMany({
            where: { organizationId, effectiveOn: { lte: new Date(params.day) } },
            orderBy: [{ effectiveOn: 'desc' }, { version: 'desc' }],
          })
        : Promise.resolve([]),
      params.canViewFinance && applyCalibration
        ? resolveActiveCalibrations(this.db, organizationId, vehicleId ?? null)
        : Promise.resolve({ applied: [], byScope: {} } as ResolvedVehicleCalibrations),
    ]);

    if (vehicleId && !vehicle) throw new NotFoundException();
    if (trailerId && (!trailer || trailer.type !== 'TRAILER')) throw new NotFoundException();
    if(trailer && vehicle?.type!=='TRACTOR')throw new BadRequestException('UNSUPPORTED_COMBINATION');
    if (driverId && !driver) throw new NotFoundException();
    if (listingId && !listing) throw new NotFoundException();
    if (tripId && !trip) throw new NotFoundException();
    if (freightId && !freight) throw new NotFoundException();

    const motorTech = vehicle ? registeredTechnical.safeParse(vehicle.registeredTechnical).data : undefined;
    const motorCat = vehicle ? catalogVariant.safeParse(vehicle.catalogVariant?.payload).data : undefined;
    const trailerTech = trailer ? registeredTechnical.safeParse(trailer.registeredTechnical).data : undefined;
    const trailerCat = trailer ? catalogVariant.safeParse(trailer.catalogVariant?.payload).data : undefined;

    const space = motorTech?.space;
    const combination = trailer && this.config.routing.pilotCombinationMm?.find(([org, motor, tow]) =>
      org === organizationId && motor === vehicleId && tow === trailerId);
    const external = combination ? [combination[3], combination[4], combination[5]] : !trailer ? space?.externalMm : undefined;
    const axleCount = trailer ? (space?.axleLimitsKg && trailerTech?.space?.axleLimitsKg
      ? space.axleLimitsKg.length + trailerTech.space.axleLimitsKg.length : null)
      : space?.axleLimitsKg?.length ?? motorCat?.technical?.axleCount ?? null;
    if (axleCount != null && (axleCount < 2 || axleCount > 20)) throw new BadRequestException('INVALID_TRUCK_AXLE_COUNT');
    const vehicleAsset: VehicleProfileAssetInput = {
      vehicleId: vehicle?.id ?? null,
      vehicleType: vehicle?.type ?? 'TRACTOR',
      trailerId: trailer?.id ?? null,
      tractorCurbKg: space?.operatingTareKg ?? motorTech?.curbKg ?? null,
      trailerCurbKg: trailer ? (trailerTech?.space?.operatingTareKg ?? trailerTech?.curbKg ?? null) : null,
      tractorMaxGrossKg: motorTech?.maxGrossKg ?? motorCat?.technical?.maxGrossKg ?? null,
      technicalMaxCombinationKg:
        motorTech?.maxCombinationKg ?? motorCat?.technical?.maxCombinationKg ?? null,
      totalLengthMm: external?.[0] ?? (trailer ? null : motorCat?.technical?.lengthMm ?? null),
      totalWidthMm: external?.[1] ?? trailerCat?.technical?.widthMm ?? motorCat?.technical?.widthMm ?? null,
      totalHeightMm: external?.[2] ?? trailerTech?.heightMm ?? trailerCat?.technical?.heightMm ?? motorTech?.heightMm ?? motorCat?.technical?.heightMm ?? null,
      wheelbaseMm: trailer ? null : space?.wheelbaseMm ?? motorCat?.technical?.wheelbaseMm ?? null,
      axleCount,
      axleLoadsKg: null,
      euroClass: space?.euroClass ?? motorCat?.technical?.euroClass ?? null,
      co2Class: space?.co2Class ?? motorCat?.technical?.co2Class ?? null,
      fuelEnergyType: space?.powertrain ? null : motorTech?.energy ?? motorCat?.engine?.energy ?? null,
      payloadKg: params.payloadKg,
      adrClass: params.adrClass ?? null,
      adrTunnelCode: params.adrTunnelCode,
    };

    if (!params.canViewFinance) {
      return {
        vehicleAsset,
        activeCalibrations: { applied: [], byScope: {} },
        payloadLimit: (trailer ?? vehicle)?.payloadKg ?? undefined,
        finance: {
          currency: params.currency,
          date: params.day,
          configuration: vehicle?.type === 'TRACTOR' ? (trailer ? 'TRACTOR_TRAILER' : 'TRACTOR_SOLO') : vehicle?.type === 'RIGID' ? 'RIGID' : 'VAN',
          lines: [],
          exchange: [],
          restrictedByRole: true,
        },
        listingMeta: listing
          ? {
              version: listing.version,
              price: listing.price ? listing.price.toFixed(2) : null,
              currency: listing.currency as 'EUR' | 'TRY' | 'USD' | 'GBP',
            }
          : null,
        freightMeta: freight
          ? {
              id: freight.id,
              version: freight.version,
            }
          : null,
      };
    }

    let companyCfg: Extract<FinanceProfileInput, { kind: 'COMPANY' }>['configuration'] | undefined;
    let vehicleCfg: Extract<FinanceProfileInput, { kind: 'VEHICLE' }>['configuration'] | undefined;
    let driverCfg: Extract<FinanceProfileInput, { kind: 'DRIVER' }>['configuration'] | undefined;
    let curve: Curve | undefined;

    for (const row of profiles) {
      const parsed = parseProfile(row);
      if (!parsed) continue;
      if (parsed.kind === 'COMPANY' && !companyCfg) companyCfg = parsed.configuration;
      else if (parsed.kind === 'VEHICLE' && row.vehicleId === vehicleId && !vehicleCfg) vehicleCfg = parsed.configuration;
      else if (parsed.kind === 'DRIVER' && row.driverId === driverId && !driverCfg) driverCfg = parsed.configuration;
      else if (parsed.kind === 'CONSUMPTION' && (!row.vehicleId || row.vehicleId === vehicleId) && !curve) {
        if (vehicleAsset.fuelEnergyType === parsed.configuration.energy && validSource(parsed.configuration.source, params.day)) curve = parsed.configuration;
      }
    }

    const lines: CostInput[] = [];
    const maint = vehicleCfg?.maintenancePerKm ?? companyCfg?.maintenancePerKm;
    if (maint !== undefined) {
      const pol = vehicleCfg?.maintenancePerKm !== undefined ? vehicleCfg : companyCfg!;
      lines.push({ category: 'MAINT', status: 'ESTIMATED', quantity: '1', unit: 'km', unitPrice: maint, currency: pol.currency, source: pol.source });
    }
    const tyres = vehicleCfg?.tyresPerKm ?? companyCfg?.tyresPerKm;
    if (tyres !== undefined) {
      const pol = vehicleCfg?.tyresPerKm !== undefined ? vehicleCfg : companyCfg!;
      lines.push({ category: 'TYRE', status: 'ESTIMATED', quantity: '1', unit: 'km', unitPrice: tyres, currency: pol.currency, source: pol.source });
    }
    if (driverCfg?.perDay !== undefined) {
      lines.push({ category: 'DRIVER', status: 'ESTIMATED', quantity: '1', unit: 'day', unitPrice: driverCfg.perDay, currency: driverCfg.currency, source: driverCfg.source });
    } else if (driverCfg?.perHour !== undefined || companyCfg?.driverPerHour !== undefined) {
      const pol = driverCfg?.perHour !== undefined ? driverCfg : companyCfg!;
      lines.push({
        category: 'DRIVER',
        status: 'ESTIMATED',
        quantity: '1',
        unit: 'h',
        unitPrice: (driverCfg?.perHour ?? companyCfg!.driverPerHour)!,
        currency: pol.currency,
        source: pol.source,
      });
    }
    const allowance = driverCfg?.allowancePerDay ?? companyCfg?.allowancePerDay;
    if (allowance !== undefined) {
      const pol = driverCfg?.allowancePerDay !== undefined ? driverCfg : companyCfg!;
      lines.push({ category: 'ALLOWANCE', status: 'ESTIMATED', quantity: '1', unit: 'day', unitPrice: allowance, currency: pol.currency, source: pol.source });
    }

    const pushAllocatedFixed = (
      category: CostInput['category'],
      annualAmount: Prisma.Decimal,
      policy: { currency: 'EUR' | 'TRY' | 'USD' | 'GBP'; source: Source },
      alloc: { basis: string; annualUnits: string; annualAssetKm?: string } | undefined,
    ) => {
      if (lines.some(l => l.category === category)) return;
      const units = alloc ? decimal(alloc.annualUnits) : decimal(0);
      if (!alloc || units.lte(0)) {
        lines.push({ category, status: 'MISSING', reason: 'ALLOCATION_MISSING' });
        return;
      }
      if (alloc.basis === 'ASSET_DAY') {
        lines.push({ category, status: 'ESTIMATED', quantity: '1', unit: 'day', unitPrice: annualAmount.div(units).toFixed(6), currency: policy.currency, source: policy.source });
      } else if (alloc.basis === 'PER_VEHICLE') {
        const assetKm = decimal(alloc.annualAssetKm ?? '0');
        if (assetKm.lte(0)) {
          lines.push({ category, status: 'MISSING', reason: 'ALLOCATION_MISSING' });
          return;
        }
        lines.push({ category, status: 'ESTIMATED', quantity: '1', unit: 'km', unitPrice: annualAmount.div(units).div(assetKm).toFixed(6), currency: policy.currency, source: policy.source });
      } else {
        const unitRate = alloc.basis === 'MANUAL_KM' ? units : annualAmount.div(units);
        lines.push({ category, status: 'ESTIMATED', quantity: '1', unit: 'km', unitPrice: unitRate.toFixed(6), currency: policy.currency, source: policy.source });
      }
    };

    const companyDefaultAlloc = companyCfg
      ? companyCfg.fixedAllocation === 'DAY'
        ? { basis: 'ASSET_DAY', annualUnits: companyCfg.annualDays ?? '0' }
        : { basis: 'COMPANY_KM', annualUnits: companyCfg.annualKm ?? '0' }
      : undefined;
    for (const fixed of companyCfg?.fixed ?? []) {
      const annual = decimal(fixed.amount).mul(fixed.period === 'MONTH' ? 12 : 1);
      pushAllocatedFixed(fixed.category, annual, companyCfg!, fixed.allocation ?? companyDefaultAlloc);
    }
    if (vehicleCfg) {
      if (vehicleCfg.leasePerMonth !== undefined) {
        pushAllocatedFixed('TRACTOR_LEASE', decimal(vehicleCfg.leasePerMonth).mul(12), vehicleCfg, vehicleCfg.allocation);
      }
      if (vehicleCfg.purchase !== undefined && vehicleCfg.lifeYears !== undefined && decimal(vehicleCfg.lifeYears).gt(0)) {
        const dep = decimal(vehicleCfg.purchase).sub(vehicleCfg.residual ?? '0').div(vehicleCfg.lifeYears);
        pushAllocatedFixed('TRACTOR_DEPRECIATION', dep, vehicleCfg, vehicleCfg.allocation);
      }
      if (vehicleCfg.insurancePerYear !== undefined) {
        pushAllocatedFixed('INSURANCE', decimal(vehicleCfg.insurancePerYear), vehicleCfg, vehicleCfg.allocation);
      }
    }

    const adBlueRatio = vehicleCfg?.adBlueRatio ?? companyCfg?.adBlueRatio;
    const adBlue = adBlueRatio !== undefined && companyCfg?.adBluePrice !== undefined
      ? { ratio: adBlueRatio, price: companyCfg.adBluePrice, currency: companyCfg.currency, source: companyCfg.source }
      : undefined;

    const configuration: Curve['configuration'] =
      vehicle?.type === 'TRACTOR'
        ? (trailer ? 'TRACTOR_TRAILER' : 'TRACTOR_SOLO')
        : vehicle?.type === 'RIGID'
          ? 'RIGID'
          : vehicle?.type === 'VAN'
            ? 'VAN'
            : 'TRACTOR_TRAILER';

    const validCurrency = financeCurrency.safeParse(companyCfg?.currency).data ?? params.currency;
    let effectiveFuelPrice = params.fuelPrice ?? companyCfg?.fuelPrice;
    let effectiveFuelCurrency: 'EUR' | 'TRY' | 'USD' | 'GBP' =
      params.fuelPrice !== undefined ? (params.fuelPriceCurrency ?? params.currency) : validCurrency;
    let effectiveFuelSource: Source | undefined =
      params.fuelPrice !== undefined ? { label: 'MANUAL_ROUTING_INPUT', evidence: 'C' } : companyCfg?.source;
    let effectiveExchange: RouteCalculateRequest['exchange'] = params.exchange ?? [];

    // LD-03/04: Enrich missing FX/fuel strictly from verified, fresh, commercially authorized live records.
    // Manual caller inputs & company overrides ALWAYS take precedence.
    if (this.liveData && (effectiveExchange.length === 0 || effectiveFuelPrice === undefined)) {
      try {
        const bundle = await this.liveData.getReferenceBundle({
          date: params.day,
          targetCurrency: params.currency,
          provincePlateCodes: params.provincePlateCodes,
        });
        if (effectiveExchange.length === 0 && bundle.fx.freshness === 'LIVE' && bundle.fx.exchange.length > 0) {
          effectiveExchange = bundle.fx.exchange.map((fx) => ({
            date: fx.date,
            from: fx.from as 'EUR' | 'TRY' | 'USD' | 'GBP',
            to: fx.to as 'EUR' | 'TRY' | 'USD' | 'GBP',
            rate: fx.rate,
            kind: 'MANUAL' as const,
            source: {
              ...fx.source,
              validOn: fx.date,
            },
          }));
        }
        if (effectiveFuelPrice === undefined) {
          const energy = vehicleAsset.fuelEnergyType ?? curve?.energy;
          // Auto-enrich diesel only when vehicle energy is DIESEL or unset (never map HVO/LNG/ELECTRIC to diesel price).
          const candidate = !energy || energy === 'DIESEL' ? bundle.fuel.diesel : null;
          if (
            candidate
            && candidate.isAuthorizedCommercial
            && (candidate.freshness === 'LIVE' || candidate.freshness === 'FRESH')
          ) {
            effectiveFuelPrice = candidate.priceTry;
            effectiveFuelCurrency = 'TRY';
            effectiveFuelSource = {
              label: `${candidate.provider}:${candidate.effectiveDate}:${candidate.granularity}`,
              evidence: candidate.provider.startsWith('EPDK') ? 'A' : 'B',
            };
          }
        }
      } catch {
        // Keep missing FX/fuel explicitly unset — NEVER substitute zero or synthetic values.
      }
    }

    const rawCurve =
      space?.powertrain || (vehicleAsset.fuelEnergyType && curve?.energy !== vehicleAsset.fuelEnergyType)
        ? undefined
        : curve;
    const baseAppliedCalibrations: AppliedCalibration[] = [];
    const activeConsumption = activeCalibrations.byScope.CONSUMPTION_MULTIPLIER;
    const isProfileCalibrated = Boolean(rawCurve?.source?.label?.startsWith('CALIBRATED_FULL_TO_FULL'));
    const effectiveCurve =
      rawCurve && activeConsumption && !isProfileCalibrated
        ? applyConsumptionCalibrationToCurve(rawCurve, activeConsumption.value)
        : rawCurve;
    if (rawCurve && activeConsumption && !isProfileCalibrated) {
      baseAppliedCalibrations.push(activeConsumption);
    }

    return {
      vehicleAsset,
      activeCalibrations,
      finance: {
        currency: params.currency,
        date: params.day,
        configuration,
        curve: effectiveCurve,
        fuelPrice: effectiveFuelPrice,
        fuelPriceCurrency: effectiveFuelCurrency,
        fuelSource: effectiveFuelSource,
        adBlue,
        commission: companyCfg?.commission,
        commissionSource: companyCfg?.source,
        targetMargin: companyCfg?.targetMargin,
        lines,
        exchange: effectiveExchange,
        variableOnly: params.variableOnly,
        restrictedByRole: false,
        ...(baseAppliedCalibrations.length > 0 ? { appliedCalibrations: baseAppliedCalibrations } : {}),
      },
      listingMeta: listing
        ? {
            version: listing.version,
            price: listing.price ? listing.price.toFixed(2) : null,
            currency: listing.currency as 'EUR' | 'TRY' | 'USD' | 'GBP',
          }
        : null,
      freightMeta: freight
        ? {
            id: freight.id,
            version: freight.version,
          }
        : null,
    };
  }

  async geocode(request: ApiRequest, input: GeocodeRequest) {
    this.assertProviderPermission(input.preferredProvider);
    const organizationId = request.scope!.organizationId;
    const nowIso = new Date().toISOString();
    const dayUtc = nowIso.slice(0, 10);
    const effectiveAdapter =
      (input.preferredProvider ? this.engine.getAdapter(input.preferredProvider) : undefined)
      ?? (this.config.routing.primaryProvider ? this.engine.getAdapter(this.config.routing.primaryProvider) : undefined);

    if (effectiveAdapter && effectiveAdapter.getCapability().configured) {
      const reserved = await this.reserveTenantQuotaAtomic(
        organizationId,
        dayUtc,
        effectiveAdapter.providerId,
        1,
        this.config.routing.tenantDailyBudget,
      );
      if (!reserved) {
        return {
          status: 'UNAVAILABLE' as const,
          providerId: effectiveAdapter.providerId,
          dataSourceKind: 'UNAVAILABLE' as const,
          location: {
            id: input.location.id ?? null,
            kind: input.location.kind,
            source: 'QUOTA_EXCEEDED',
            precision: 'UNVERIFIED' as const,
            geocodingProvider: null,
            verificationStatus: 'UNVERIFIED' as const,
            updatedAt: nowIso,
            countryCode: input.location.country ?? null,
            city: input.location.city ?? null,
            postalCode: input.location.postalCode ?? null,
            timeZone: input.location.timeZone ?? null,
            confidence: null,
            originalAddress: null,
            normalizedAddress: null,
            lat: input.location.lat ?? null,
            lng: input.location.lng ?? null,
            gateLat: input.location.gateLat ?? null,
            gateLng: input.location.gateLng ?? null,
            gateOperationalOffsetM: null,
            doorToDoorVerified: false,
            approximateWarning: true,
            alternatives: [],
          },
          referenceId: null,
          warnings: ['QUOTA_EXCEEDED'],
        };
      }
    }

    const t0 = performance.now();
    // Execute provider HTTP call strictly OUTSIDE database transactions
    const res = await this.engine.geocodeLocation(input, {
      tenantId: organizationId,
      nowIso,
      dailyBudget: this.config.routing.tenantDailyBudget,
    });
    const latencyMs = Math.round(performance.now() - t0);

    let referenceId: string | null = null;
    if (input.persistReference && res.location.lat !== null && res.location.lng !== null) {
      const ref = await this.db.locationReference.create({
        data: {
          id: randomUUID(),
          organizationId,
          kind: res.location.kind,
          source: res.location.source,
          precision: res.location.precision,
          geocodingProvider: res.providerId,
          verificationStatus: res.location.verificationStatus,
          countryCode: res.location.countryCode,
          city: res.location.city,
          postalCode: res.location.postalCode,
          timeZone: res.location.timeZone,
          confidence: res.location.confidence !== null ? res.location.confidence.toFixed(4) : null,
          originalAddress: res.location.originalAddress,
          normalizedAddress: res.location.normalizedAddress,
          lat: res.location.lat,
          lng: res.location.lng,
          gateLat: res.location.gateLat,
          gateLng: res.location.gateLng,
          doorToDoorVerified: res.location.doorToDoorVerified,
          metadata: json({ alternatives: res.location.alternatives }),
          recordedAt: new Date(res.location.updatedAt ?? nowIso),
        },
      });
      referenceId = ref.id;
    }

    if (res.providerId) {
      const bb = emptyBillingBreakdown();
      addOperationToBreakdown(bb, 'GEOCODE', 1);
      await this.recordProviderLog(organizationId, res.providerId, 'GEOCODE', res.status, latencyMs, false, null, false, bb, 1);
    }

    return { ...res, referenceId };
  }

  private supplementVehicle(asset: VehicleProfileAssetInput, measurements: RouteCalculateRequest['measuredTruck']) {
    if (!measurements || !asset.vehicleId) return;
    for (const key of ['totalLengthMm', 'totalWidthMm', 'totalHeightMm', 'axleCount', 'wheelbaseMm'] as const) {
      const value = measurements[key];
      if (value !== undefined) asset[key] ??= value;
    }
  }

  readonly tomtomEconomics = new TomtomEconomics();

  selectTomtom(request: ApiRequest, body: TomtomPairInput) {
    if (this.config.nodeEnv === 'production' || request.scope!.role === 'VIEWER') throw new ForbiddenException();
    const result = this.tomtomEconomics.select(request.scope!.organizationId + '/' + request.scope!.userId,
      body.emptyId, body.loadedId, body.matching);
    if (!result) throw new BadRequestException('TOMTOM_EVIDENCE_INVALID');
    return result;
  }

  async compareTomtom(request: ApiRequest, input: TomtomComparisonInput): Promise<TomtomComparisonResult> {
    if (request.scope!.role === 'VIEWER') throw new ForbiddenException();
    const { primaryProvider, customBaseUrl } = this.config.routing;
    const endpoint = localGatewayEndpoint(customBaseUrl, '/tomtom', this.config.nodeEnv === 'production');
    if (!endpoint || primaryProvider !== 'CUSTOM') return { error: 'DISABLED' };

    const { vehicleAsset, payloadLimit } = await this.loadVehicleAndFinanceContext({
      organizationId: request.scope!.organizationId, vehicleId: input.vehicleId, trailerId: input.trailerId,
      payloadKg: input.payloadKg, day: new Date().toISOString().slice(0, 10), currency: 'TRY', canViewFinance: false,
    });
    if (vehicleAsset.vehicleType === 'TRAILER' || (payloadLimit !== undefined && input.payloadKg > payloadLimit)) {
      return { error: 'PROFILE' };
    }
    this.supplementVehicle(vehicleAsset, input.measuredTruck);
    const profile = buildTruckRouteProfile(vehicleAsset);
    try {
      const response = await fetch(endpoint, {
        method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(8500),
        body: JSON.stringify({
          origin: input.origin, destination: input.destination, departureAt: input.departureAt,
          originPin: input.originPin, destinationPin: input.destinationPin,
          avoidTolls: input.avoidTolls, shortest: input.shortest, maxAxleKg: input.maxAxleKg, profile,
        }),
      });
      if (response.ok) {
        const result = tomtomComparisonResult.parse(await providerJson(response));
        if ('routes' in result) {
          const shape = buildTruckRouteProfile({ ...vehicleAsset, payloadKg: 0 }).profileVersionHash;
          for (const route of result.routes) {
            route.evidenceId = this.tomtomEconomics.record(request.scope!.organizationId + '/' + request.scope!.userId,
              input, shape, route, result.axleChecked);
          }
        }
        return result;
      }
    } catch {
      // Keep provider responses, credentials and route data out of exception logs.
    }
    return { error: 'UNAVAILABLE' };
  }

  private async loadLiveDynamicContext(
    provincePlates: number[],
    options: { includeTraffic: boolean; includeWeather: boolean },
  ): Promise<{ liveDynamicContext: LiveDynamicContext | null; liveDynamicKey: string }> {
    let liveDynamicContext: LiveDynamicContext | null = null;
    let liveDynamicKey = 'NO_LIVE_DYN';
    if (this.liveData && provincePlates.length > 0 && (options.includeTraffic || options.includeWeather)) {
      try {
        const [trafficSum, weatherRows] = await Promise.all([
          options.includeTraffic ? this.liveData.getTrafficSummary() : Promise.resolve({ ibbLive: null, closures: [] }),
          options.includeWeather ? this.liveData.getWeatherSummary() : Promise.resolve([]),
        ]);
        liveDynamicContext = {
          ibbLiveTrafficIndex: trafficSum.ibbLive?.trafficIndex ?? null,
          ibbObservedAtIso: trafficSum.ibbLive?.observedAt ?? null,
          weatherSnapshots: weatherRows,
          roadClosures: (trafficSum.closures ?? []).map(c => ({
            roadCode: c.roadName ?? null,
            corridorLabel: c.corridorRef ?? null,
            provincePlateCode: null,
            severity: c.severity,
            reason: c.reason ?? null,
            observedAtIso: c.observedAt,
            expiresAtIso: null,
            sourceProvider: 'KGM_ROAD_CLOSURES',
          })),
        };
        const obsMs = trafficSum.ibbLive?.observedAt ? Date.parse(trafficSum.ibbLive.observedAt) : NaN;
        const ibbBucket = trafficSum.ibbLive
          ? `${trafficSum.ibbLive.trafficIndex}:${Number.isFinite(obsMs) ? Math.floor(obsMs / 300_000) : 'na'}`
          : 'NO_IBB';
        const wxHash = weatherRows.length > 0
          ? deterministicDigest(
              weatherRows
                .map(w => `${w.provider}:${w.gridLat},${w.gridLon}:${w.validAt}:${w.temperatureC ?? ''}:${w.precipitationMm ?? ''}:${w.snowCmPerHr ?? ''}:${w.visibilityM ?? ''}:${w.windSpeedKmh ?? ''}`)
                .sort()
                .join('|'),
            ).slice(0, 16)
          : 'NO_WX';
        const closureHash = (trafficSum.closures?.length ?? 0) > 0
          ? deterministicDigest(
              trafficSum.closures
                .map(c => `${c.observationKey}:${c.severity}:${c.observedAt}:${c.roadName ?? ''}:${c.corridorRef ?? ''}:${c.reason ?? ''}`)
                .sort()
                .join('|'),
            ).slice(0, 16)
          : 'NO_CL';
        liveDynamicKey = `${ibbBucket}|${wxHash}|${closureHash}`;
      } catch {
        liveDynamicContext = null;
      }
    }
    return { liveDynamicContext, liveDynamicKey };
  }

  async calculate(request: ApiRequest, input: RouteCalculateRequest): Promise<RouteCalculateResponse> {
    this.assertProviderPermission(input.preferredProvider);
    const organizationId = request.scope!.organizationId;
    const userId = request.scope!.userId;
    const canViewFinance = permits(request.scope!.role, 'finance-estimate') || permits(request.scope!.role, 'finance-read');
    if (input.persistSnapshot && !permits(request.scope!.role, 'finance-estimate')) {
      // Only roles with finance-estimate permission may persist financial snapshots
      throw new ForbiddenException();
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const day = nowIso.slice(0, 10);

    const routeProvincePlates = inferTurkishProvincePlates([
      ...(input.vehicleStartLocation ? [input.vehicleStartLocation] : []),
      input.pickupLocation,
      input.deliveryLocation,
    ]);

    const { vehicleAsset, finance, activeCalibrations, listingMeta, freightMeta } = await this.loadVehicleAndFinanceContext({
      organizationId,
      vehicleId: input.vehicleId,
      trailerId: input.trailerId,
      driverId: input.driverId,
      listingId: input.listingId,
      tripId: input.tripId,
      freightId: input.freightId,
      payloadKg: input.payloadKg,
      adrClass: input.adrClass,
      adrTunnelCode: input.adrTunnelCode,
      currency: input.currency,
      day,
      canViewFinance,
      fuelPrice: input.fuelPrice,
      fuelPriceCurrency: input.fuelPriceCurrency,
      exchange: input.exchange,
      variableOnly: input.variableOnly,
      provincePlateCodes: routeProvincePlates,
    });

    if (input.measuredTruck && vehicleAsset.vehicleId && input.pickupLocation.country === 'TR'
      && (input.preferredProvider ?? this.config.routing.primaryProvider) === 'CUSTOM') {
      this.supplementVehicle(vehicleAsset, input.measuredTruck);
    }
    const vehicleProfile = buildTruckRouteProfile(vehicleAsset);
    const effectiveAdapter =
      (input.preferredProvider ? this.engine.getAdapter(input.preferredProvider) : undefined)
      ?? (this.config.routing.primaryProvider ? this.engine.getAdapter(this.config.routing.primaryProvider) : undefined);

    // AUD-29: Fetch immutable live dynamic inputs BEFORE cache lookup so the cache key binds
    // directly to the exact live-data snapshot, preventing stale/compounded adjustments on cache hits.
    const { liveDynamicContext, liveDynamicKey } = await this.loadLiveDynamicContext(routeProvincePlates, {
      includeTraffic: input.includeTraffic !== false,
      includeWeather: input.includeWeather !== false,
    });

    const financeContextHash = deterministicDigest(
      JSON.stringify({
        d: finance.date,
        c: finance.currency,
        cfg: finance.configuration,
        ecfg: finance.emptyConfiguration ?? null,
        fp: finance.fuelPrice ?? null,
        fpc: finance.fuelPriceCurrency ?? null,
        fps: finance.fuelSource ? `${finance.fuelSource.label}:${finance.fuelSource.evidence}` : null,
        ab: finance.adBlue ? `${finance.adBlue.ratio}:${finance.adBlue.price}:${finance.adBlue.currency}` : null,
        cm: finance.commission ?? null,
        tm: finance.targetMargin ?? null,
        cv: finance.curve ? `${finance.curve.energy}:${finance.curve.source.label}:${finance.curve.points.map(p => `${p.kg}=${p.consumption}`).join(',')}` : null,
        ex: finance.exchange.map(e => `${e.date}:${e.from}>${e.to}:${e.rate}`).sort(),
        ln: finance.lines.map(l => `${l.category}:${l.status}:${'unit' in l ? l.unit : ''}:${'currency' in l ? l.currency : ''}:${'unitPrice' in l ? l.unitPrice : ''}:${'quantity' in l ? l.quantity : ''}`).sort(),
        ...(activeCalibrations.applied.length > 0
          ? {
              cal: activeCalibrations.applied
                .map(c => `${c.proposalId}:${c.versionNumber}:${c.targetScope}:${c.value}:${c.vehicleId ?? ''}`)
                .sort(),
            }
          : {}),
      }),
    ).slice(0, 16);

    const cacheKey = effectiveAdapter && effectiveAdapter.getCapability().configured && !finance.restrictedByRole
      ? this.buildFullRouteCacheKey(input, vehicleProfile, effectiveAdapter, nowIso, liveDynamicKey, financeContextHash)
      : null;

    if (cacheKey) {
      const dbHit = await this.cache.getForTenant(organizationId, cacheKey, now.getTime());
      if (dbHit && !input.persistSnapshot) {
        // AUD-29: Return a deep immutable copy — NEVER re-apply dynamic adjustments to a cached result!
        return { ...structuredClone(dbHit), cacheHit: true };
      }
    }

    let preReservedUnits = 0;
    if (effectiveAdapter && effectiveAdapter.getCapability().configured && !input.userProvidedDistance) {
      const reserved = await this.reserveTenantQuotaAtomic(
        organizationId,
        day,
        effectiveAdapter.providerId,
        1,
        this.config.routing.tenantDailyBudget,
      );
      if (!reserved) {
        return {
          status: 'BUDGET_EXHAUSTED',
          snapshotId: null,
          requestId: null,
          evaluatedAt: nowIso,
          cpieEngineVersion: '0.1.0',
          providerUsed: null,
          fallbackUsed: false,
          dataSourceKind: 'UNAVAILABLE',
          cacheHit: false,
          vehicleProfile,
          alternatives: [],
          selectedAlternativeId: null,
          ambiguousLocations: [],
          quotaRemaining: 0,
          billingBreakdown: emptyBillingBreakdown(),
          warnings: ['TENANT_DAILY_ROUTING_BUDGET_EXHAUSTED'],
          errorCode: 'QUOTA_EXCEEDED',
        };
      }
      preReservedUnits = 1;
    }

    const t0 = performance.now();
    // Provider calls stay OUTSIDE database transactions.
    // Dynamic traffic/weather effects run INSIDE calculateRoutes BEFORE canonical CPIE & driver-rest simulation!
    const rawResponse = await this.engine.calculateRoutes(
      {
        ...input,
        revenue: input.revenue ?? listingMeta?.price ?? undefined,
        revenueCurrency: input.revenueCurrency ?? listingMeta?.currency ?? input.currency,
      },
      {
        tenantId: organizationId,
        nowIso,
        vehicleAsset,
        finance,
        dailyBudget: this.config.routing.tenantDailyBudget,
        liveDynamicContext,
      },
    );
    const latencyMs = Math.round(performance.now() - t0);
    if (canViewFinance && !finance.restrictedByRole && (activeCalibrations.byScope.TOLL_FACTOR || activeCalibrations.byScope.WAIT_BASELINE)) {
      const tollCal = activeCalibrations.byScope.TOLL_FACTOR;
      const waitCal = activeCalibrations.byScope.WAIT_BASELINE;
      const revVal = input.revenue ?? listingMeta?.price ?? null;
      const revCur = input.revenueCurrency ?? listingMeta?.currency ?? input.currency;
      let anyCalibratedAlt = false;
      rawResponse.alternatives = rawResponse.alternatives.map(alt => {
        const appliedForAlt: AppliedCalibration[] = [...(finance.appliedCalibrations ?? [])];
        let nextTollSummary = alt.tollSummary;
        let recalcNeeded = false;

        // TOLL_FACTOR applies ONLY to non-official (evidence !== 'A', i.e. FIXTURE_SYNTHETIC) and non-manual tolls;
        // official TR-ONLY-01 KGM/YID evidence === 'A' tariffs are NEVER multiplied.
        if (
          tollCal
          && alt.dataSourceKind === 'FIXTURE_SYNTHETIC'
          && alt.tollSummary.coverageStatus === 'VERIFIED_PRICED'
          && alt.tollSummary.events.every(e => !e.manualOverride)
        ) {
          const factor = decimal(tollCal.value);
          const nextEvents = alt.tollSummary.events.map(ev => ({
            ...ev,
            amount: ev.amount !== null ? money(decimal(ev.amount).mul(factor)) : null,
            normalizedAmount: ev.normalizedAmount !== null ? money(decimal(ev.normalizedAmount).mul(factor)) : null,
            additionalCashOutflow: ev.additionalCashOutflow !== null ? money(decimal(ev.additionalCashOutflow).mul(factor)) : null,
            accountingAllocatedAmount: ev.accountingAllocatedAmount !== null ? money(decimal(ev.accountingAllocatedAmount).mul(factor)) : null,
          }));
          const knownTotal = nextEvents.reduce(
            (acc, ev) => (ev.normalizedAmount !== null ? acc.add(ev.normalizedAmount) : acc),
            decimal(0),
          );
          nextTollSummary = {
            ...alt.tollSummary,
            knownTotalAmount: money(knownTotal),
            completeTotalAmount: alt.tollSummary.completeTotalAmount !== null ? money(knownTotal) : null,
            cashOutflowAdditionalAmount: money(
              nextEvents.reduce((acc, ev) => (ev.additionalCashOutflow !== null ? acc.add(ev.additionalCashOutflow) : acc), decimal(0)),
            ),
            accountingAllocatedAmount: money(
              nextEvents.reduce((acc, ev) => (ev.accountingAllocatedAmount !== null ? acc.add(ev.accountingAllocatedAmount) : acc), decimal(0)),
            ),
            countryTotals: alt.tollSummary.countryTotals.map(ct => ({
              ...ct,
              knownAmount: money(decimal(ct.knownAmount).mul(factor)),
            })),
            events: nextEvents,
          };
          appliedForAlt.push(tollCal);
          recalcNeeded = true;
        }

        let effectiveDriverCompliance = alt.driverCompliance ?? null;
        if (
          waitCal
          && (alt.waitEvents?.length ?? 0) === 0
          && (alt.driverCompliance?.totalWaitMinutes ?? 0) === 0
          && alt.legs.every(l => (l.durationBreakdown?.waitMinutes ?? 0) === 0)
        ) {
          const waitMin = Math.round(Number(waitCal.value) * 60);
          if (waitMin > 0 && effectiveDriverCompliance) {
            effectiveDriverCompliance = {
              ...effectiveDriverCompliance,
              totalWaitMinutes: waitMin,
            };
            appliedForAlt.push(waitCal);
            recalcNeeded = true;
          }
        }

        if (!recalcNeeded) return alt;
        anyCalibratedAlt = true;
        const nextEcon = evaluateAlternativeEconomics({
          legs: alt.legs,
          tollSummary: nextTollSummary,
          revenue: revVal,
          revenueCurrency: revCur,
          finance: { ...finance, appliedCalibrations: appliedForAlt },
          evaluatedAt: nowIso,
          providerLabel: alt.providerId ?? 'ROUTING',
          isFixture: alt.dataSourceKind === 'FIXTURE_SYNTHETIC',
          environmentalFuelImpact: alt.environmentalFuelImpact ?? null,
          trafficSummary: alt.trafficSummary ?? null,
          driverCompliance: effectiveDriverCompliance,
          waitEvents: alt.waitEvents ?? [],
        });
        return {
          ...alt,
          tollSummary: nextTollSummary,
          economicSummary: nextEcon,
        };
      });
      if (anyCalibratedAlt) {
        rawResponse.alternatives = deduplicateAndTagAlternatives(rawResponse.alternatives, input.objectives);
        rawResponse.selectedAlternativeId =
          rawResponse.alternatives.find(a => a.isRecommended)?.alternativeId ?? rawResponse.selectedAlternativeId;
      }
    }
    const response = canViewFinance ? structuredClone(rawResponse) : this.redactResponseForViewer(structuredClone(rawResponse));

    if (!response.cacheHit && cacheKey && effectiveAdapter && !finance.restrictedByRole && response.status !== 'UNAVAILABLE' && response.status !== 'PROVIDER_UNCONFIGURED') {
      const depTz = countryToDefaultTimeZone(input.pickupLocation.country ?? input.vehicleStartLocation?.country);
      const nowMs = now.getTime();
      const nextBoundaryMs = computeNextTariffAndBanBoundaryMs({
        nowMs,
        timeZone: depTz,
      });
      const wxValidDates = rawResponse.alternatives
        .flatMap(a => [
          a.weatherSummary?.provenance?.validTo ?? null,
          ...(a.weatherSummary?.samples.map(s => s.provenance?.validTo ?? null) ?? []),
        ])
        .map(v => (v ? Date.parse(v) : NaN))
        .filter(ms => Number.isFinite(ms) && ms >= nowMs);
      const forecastValidUntilMs = wxValidDates.length > 0 ? Math.min(...wxValidDates) : null;
      const baseTtl = computeEffectiveCacheTtlSeconds({
        providerTtlSeconds: effectiveAdapter.getCapability().cacheTtlSeconds,
        nowMs,
        nextTariffBoundaryMs: nextBoundaryMs,
        forecastValidUntilMs,
      });
      // Clamp TTL to 5 minutes whenever live İBB traffic proxy is active so cached routes stay fresh.
      const effectiveTtl = liveDynamicContext?.ibbLiveTrafficIndex != null ? Math.min(baseTtl, 300) : baseTtl;
      await this.cache.setForTenant(organizationId, cacheKey, structuredClone(rawResponse), effectiveTtl, nowMs);
    }

    if (response.status === 'UNAVAILABLE') observe('ROUTING_UNAVAILABLE', request.requestId);
    if (response.providerUsed) {
      await this.recordProviderLog(
        organizationId,
        response.providerUsed,
        'CALCULATE',
        response.status,
        latencyMs,
        response.fallbackUsed,
        response.errorCode,
        response.cacheHit,
        response.billingBreakdown,
        preReservedUnits,
      );
    }

    if (!input.persistSnapshot || response.alternatives.length === 0) {
      return response;
    }

    const persisted = await this.store.write(request, 'read', async tx => {
      const reqId = randomUUID();
      await tx.routeRequest.create({
        data: {
          id: reqId,
          organizationId,
          actorId: userId,
          requestKind: 'CALCULATE',
          providerUsed: response.providerUsed,
          dataSourceKind: response.dataSourceKind,
          cacheHit: response.cacheHit,
          status: response.status,
          criteria: json({
            vehicleId: input.vehicleId ?? null,
            trailerId: input.trailerId ?? null,
            listingId: input.listingId ?? null,
            freightId: freightMeta?.id ?? input.freightId ?? null,
            freightVersion: freightMeta?.version ?? null,
            tripId: input.tripId ?? null,
            payloadKg: input.payloadKg,
            objectives: input.objectives,
            promisedDeliveryAt: input.promisedDeliveryAt ?? null,
            driverRegime: input.driverState?.regime ?? null,
          }),
        },
      });

      const selectedAlt = response.alternatives.find(a => a.alternativeId === response.selectedAlternativeId);
      const snapshotId = randomUUID();
      await tx.routeSnapshot.create({
        data: {
          id: snapshotId,
          requestId: reqId,
          organizationId,
          vehicleId: input.vehicleId ?? null,
          trailerId: input.trailerId ?? null,
          driverId: input.driverId ?? null,
          listingId: input.listingId ?? null,
          listingVersion: listingMeta?.version ?? null,
          freightId: input.freightId ?? null,
          tripId: input.tripId ?? null,
          providerId: response.providerUsed,
          providerVersion: selectedAlt?.providerVersion ?? null,
          dataSourceKind: response.dataSourceKind,
          routeStatus: response.status,
          vehicleProfileHash: response.vehicleProfile.profileVersionHash,
          vehicleProfile: json(response.vehicleProfile),
          cpieEngineVersion: response.cpieEngineVersion,
          currency: input.currency,
          totalDistanceKm: selectedAlt ? selectedAlt.totalDistanceKm.toFixed(3) : null,
          tollAmount: selectedAlt?.tollSummary.completeTotalAmount ?? null,
          selectedAlternativeId: response.selectedAlternativeId,
          revisionNumber: 1,
          recalculationIterations: selectedAlt?.recalculationReport?.iterationsRun ?? 1,
          recalculationConverged: selectedAlt?.recalculationReport?.converged ?? true,
          trafficCoverageStatus: selectedAlt?.trafficSummary?.coverageStatus ?? 'UNAVAILABLE',
          weatherCoverageStatus: selectedAlt?.weatherSummary?.coverageStatus ?? 'UNAVAILABLE',
          driverComplianceStatus: selectedAlt?.driverCompliance?.complianceStatus ?? 'UNVERIFIED_NOT_CALCULATED',
          responseSnapshot: json(rawResponse),
        },
      });
      if (selectedAlt?.trafficSummary && selectedAlt.trafficSummary.coverageStatus !== 'UNAVAILABLE') {
        const trafficPeriod = istanbulPeriod(now);
        const trafficKey = `traffic:${organizationId}:${snapshotId}`;
        const trafficCost = resolveConfiguredUnitCost(this.config.providerUnitCosts, 'traffic');
        const trafficCostMinor = trafficCost.rateMinor !== null ? BigInt(trafficCost.rateMinor) : null;
        await tx.$executeRaw`
          INSERT INTO "ServiceMeterEvent" (
            "id", "organizationId", "idempotencyKey", "category", "units", "unitLabel",
            "rateMinor", "costMinor", "currency", "basis", "source", "sourceDate", "period", "isSharedOverhead"
          )
          VALUES (
            ${randomUUID()}::uuid, ${organizationId}::uuid, ${trafficKey}, 'traffic', 1, 'snapshot',
            ${trafficCost.rateMinor}, ${trafficCostMinor}, ${trafficCost.currency}, 'measured', ${'traffic:' + selectedAlt.trafficSummary.mode}, NOW(), ${trafficPeriod}, false
          )
          ON CONFLICT ("idempotencyKey") DO NOTHING
        `;
      }

      for (const alt of rawResponse.alternatives) {
        const altDbId = randomUUID();
        await tx.routeAlternative.create({
          data: {
            id: altDbId,
            snapshotId,
            alternativeKey: alt.alternativeId,
            label: alt.label,
            isRecommended: alt.isRecommended,
            objectivesMatched: alt.objectivesMatched,
            totalDistanceKm: alt.totalDistanceKm.toFixed(3),
            emptyDistanceKm: alt.emptyDistanceKm.toFixed(3),
            loadedDistanceKm: alt.loadedDistanceKm.toFixed(3),
            totalDrivingMinutes: alt.totalDrivingMinutes,
            totalCalendarMinutes: alt.totalCalendarMinutes,
            geometryFingerprint: alt.geometryFingerprint,
            countrySequence: alt.countrySequence,
            routeConfidence: alt.routeConfidence,
            tollCoverageStatus: alt.tollSummary.coverageStatus,
            restrictionsChecked: alt.restrictions.vehicleRestrictionsChecked,
            restrictions: json(alt.restrictions),
          },
        });

        for (const leg of alt.legs) {
          const legDbId = randomUUID();
          await tx.routeLeg.create({
            data: {
              id: legDbId,
              alternativeId: altDbId,
              sequence: leg.sequence,
              legKind: leg.legKind,
              payloadKg: leg.payloadKg,
              isLoaded: leg.isLoaded,
              distanceKm: leg.distanceKm.toFixed(3),
              drivingMinutes: leg.drivingMinutes,
              calendarDurationMinutes: leg.calendarDurationMinutes,
              departureAt: new Date(leg.departureAt),
              arrivalAt: new Date(leg.arrivalAt),
              geometryFingerprint: leg.geometryFingerprint,
              geometry: json(leg.geometry),
              countryBreakdown: json(leg.countryBreakdown),
            },
          });

          if (leg.segments.length > 0) {
            await tx.routeSegment.createMany({
              data: leg.segments.map(seg => ({
                id: randomUUID(),
                legId: legDbId,
                sequence: seg.sequence,
                countryCode: seg.countryCode,
                roadName: seg.roadName,
                roadClass: seg.roadClass,
                isTollRoad: seg.isTollRoad,
                distanceKm: seg.distanceKm.toFixed(3),
                drivingMinutes: seg.drivingMinutes,
                estimatedArrivalAt: new Date(seg.estimatedArrivalAt),
                trafficDelayIncluded: seg.trafficDelayIncludedInEta,
                elevationGainM: seg.elevationGainM,
                averageGradePct: seg.averageGradePct,
                weatherSampleAtIso: new Date(seg.weatherSampleAtIso),
                borderWaitMinutes: seg.borderWaitMinutes,
                entryAtUtc: seg.entryAtUtc ? new Date(seg.entryAtUtc) : null,
                exitAtUtc: seg.exitAtUtc ? new Date(seg.exitAtUtc) : null,
                localTimeZone: seg.localTimeZone ?? null,
                bearingDeg: seg.bearingDeg ?? null,
                payloadKg: seg.payloadKg ?? null,
                grossWeightKg: seg.grossWeightKg ?? null,
                trafficDelayMinutes: seg.durationBreakdown?.trafficDelayMinutes ?? null,
                waitMinutes: seg.durationBreakdown?.waitMinutes ?? null,
                breakMinutes: seg.durationBreakdown?.breakMinutes ?? null,
                restMinutes: seg.durationBreakdown?.restMinutes ?? null,
                ferryMinutes: seg.durationBreakdown?.ferryMinutes ?? null,
                weatherSnapshot: seg.weatherSample ? json(seg.weatherSample) : undefined,
                riskFlags: seg.riskFlags ?? [],
              })),
            });
          }
        }

        if (alt.tollSummary.events.length > 0) {
          await tx.tollChargeEvent.createMany({
            data: alt.tollSummary.events.map(ev => ({
              id: randomUUID(),
              alternativeId: altDbId,
              chargeEventId: ev.chargeEventId,
              chargeKey: ev.chargeKey,
              country: ev.country,
              operator: ev.operator,
              chargeType: ev.chargeType,
              segmentId: ev.segmentId,
              crossingAt: ev.crossingAt ? new Date(ev.crossingAt) : null,
              vehicleClass: ev.vehicleClass,
              amount: ev.amount,
              currency: ev.currency,
              normalizedAmount: ev.normalizedAmount,
              normalizedCurrency: ev.normalizedCurrency,
              taxBasis: ev.taxBasis,
              tariffVersion: ev.tariffVersion,
              source: ev.source,
              calculatedAt: new Date(ev.calculatedAt),
              coverageStatus: ev.coverageStatus,
              vignetteOwnership: ev.vignetteOwnership,
              manualOverride: json(ev.manualOverride),
              originalAutoSnapshot: json(ev),
            })),
          });
        }

        if (alt.economicSummary && !alt.economicSummary.redactedByRole) {
          await tx.routeEconomicEstimate.create({
            data: {
              id: randomUUID(),
              snapshotId,
              alternativeId: altDbId,
              comparable: alt.economicSummary.comparable,
              economicScope: alt.economicSummary.economicScope,
              currency: alt.economicSummary.currency,
              revenue: alt.economicSummary.revenue,
              fuelLitres: alt.economicSummary.fuelLitres,
              fuelCost: alt.economicSummary.fuelCost,
              tollCost: alt.economicSummary.tollCost,
              knownCost: alt.economicSummary.knownCost,
              totalCost: alt.economicSummary.totalCost,
              profit: alt.economicSummary.profit,
              evidence: alt.economicSummary.evidence,
              coverage: alt.economicSummary.coverage,
              cpieEngineVersion: response.cpieEngineVersion,
              lines: json(alt.economicSummary.lines),
              countryAllocation: json(alt.economicSummary.countryAllocation),
            },
          });
        }
      }

      await this.audit.record(request, 'ROUTE_CALCULATED', { resourceId: snapshotId }, tx);
      return { snapshotId, requestId: reqId };
    });

    return {
      ...response,
      snapshotId: persisted.snapshotId,
      parentSnapshotId: null,
      revisionNumber: 1,
      requestId: persisted.requestId,
    };
  }

  async returnCompare(request: ApiRequest, input: RouteReturnCompareRequest) {
    this.assertProviderPermission(input.preferredProvider);
    const organizationId = request.scope!.organizationId;
    const canViewFinance = permits(request.scope!.role, 'finance-estimate') || permits(request.scope!.role, 'finance-read');
    const nowIso = new Date().toISOString();
    const day = nowIso.slice(0, 10);

    const effectiveAdapter =
      (input.preferredProvider ? this.engine.getAdapter(input.preferredProvider) : undefined)
      ?? (this.config.routing.primaryProvider ? this.engine.getAdapter(this.config.routing.primaryProvider) : undefined);

    if (effectiveAdapter && effectiveAdapter.getCapability().configured) {
      const reserved = await this.reserveTenantQuotaAtomic(
        organizationId,
        day,
        effectiveAdapter.providerId,
        1,
        this.config.routing.tenantDailyBudget,
      );
      if (!reserved) {
        return {
          status: 'UNAVAILABLE' as const,
          comparable: false,
          economicScope: 'UNAVAILABLE' as const,
          currency: input.currency,
          providerUsed: effectiveAdapter.providerId,
          dataSourceKind: 'UNAVAILABLE' as const,
          scenarioA: { label: 'OUTBOUND_PLUS_EMPTY_RETURN' as const, totalKm: null, emptyKm: null, loadedKm: null, drivingMinutes: null, tollAmount: null, totalCost: null, profit: null, outboundLegCost: null, emptyReturnLegCost: null, legs: [] },
          scenarioB: { label: 'OUTBOUND_PLUS_RETURN_LOAD' as const, totalKm: null, emptyKm: null, loadedKm: null, drivingMinutes: null, tollAmount: null, totalCost: null, profit: null, outboundLegCost: null, returnApproachLegCost: null, returnLoadedLegCost: null, returnPostEmptyLegCost: null, legs: [] },
          comparison: {
            incrementalReturnRevenue: null, fuelDeltaCost: null, tollDeltaCost: null, driverDeltaCost: null,
            totalKmDelta: null, avoidedEmptyKm: null, extraDrivingMinutes: null, totalTripProfitWithReturn: null,
            returnContributionProfit: null, profitPerKm: null, profitPerVehicleDay: null, sharedVignetteSavings: null,
            redactedByRole: !canViewFinance,
          },
          warnings: ['QUOTA_EXCEEDED'],
        };
      }
    }

    const returnProvincePlates = inferTurkishProvincePlates([
      input.outboundStartLocation,
      input.outboundPickupLocation,
      input.outboundDeliveryLocation,
      input.returnPickupLocation,
      input.returnDeliveryLocation,
      input.finalTargetLocation,
    ]);

    const { vehicleAsset, finance } = await this.loadVehicleAndFinanceContext({
      organizationId,
      vehicleId: input.vehicleId,
      trailerId: input.trailerId,
      driverId: input.driverId,
      listingId: input.listingId,
      tripId: input.tripId,
      payloadKg: input.outboundPayloadKg,
      currency: input.currency,
      day,
      canViewFinance,
      fuelPrice: input.fuelPrice,
      fuelPriceCurrency: input.fuelPriceCurrency,
      exchange: input.exchange,
      provincePlateCodes: returnProvincePlates,
    });

    const { liveDynamicContext } = await this.loadLiveDynamicContext(returnProvincePlates, {
      includeTraffic: true,
      includeWeather: false,
    });

    return this.engine.compareReturnLoads(input, {
      tenantId: organizationId,
      nowIso,
      vehicleAsset,
      finance,
      dailyBudget: this.config.routing.tenantDailyBudget,
      liveDynamicContext,
    });
  }

  async listSnapshots(request: ApiRequest, query: { page: number; limit: number }) {
    const organizationId = request.scope!.organizationId;
    const canViewFinance = permits(request.scope!.role, 'finance-estimate') || permits(request.scope!.role, 'finance-read');
    const [total, rows] = await Promise.all([
      this.db.routeSnapshot.count({ where: { organizationId } }),
      this.db.routeSnapshot.findMany({
        where: { organizationId },
        orderBy: [{ createdAt: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);
    return {
      page: query.page,
      limit: query.limit,
      total,
      items: rows.map(r => ({
        id: r.id,
        parentSnapshotId: r.parentSnapshotId,
        revisionNumber: r.revisionNumber,
        revisionReason: r.revisionReason,
        requestId: r.requestId,
        vehicleId: r.vehicleId,
        trailerId: r.trailerId,
        listingId: r.listingId,
        tripId: r.tripId,
        providerId: (r.providerId as RoutingProviderId | null) ?? null,
        dataSourceKind: r.dataSourceKind as RouteCalculateResponse['dataSourceKind'],
        routeStatus: r.routeStatus,
        totalDistanceKm: r.totalDistanceKm ? r.totalDistanceKm.toFixed(2) : null,
        tollAmount: canViewFinance && r.tollAmount ? r.tollAmount.toFixed(2) : null,
        currency: r.currency as 'EUR' | 'TRY' | 'USD' | 'GBP',
        cpieEngineVersion: r.cpieEngineVersion,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  }

  async getSnapshot(request: ApiRequest, snapshotId: string) {
    const parsedId = idSchema.safeParse(snapshotId);
    if (!parsedId.success) throw new BadRequestException({ fields: ['id'] });
    const organizationId = request.scope!.organizationId;
    const canViewFinance = permits(request.scope!.role, 'finance-estimate') || permits(request.scope!.role, 'finance-read');

    const snap = await this.db.routeSnapshot.findFirst({
      where: { id: parsedId.data, organizationId },
    });
    if (!snap) throw new NotFoundException();

    const parsed = routeCalculateResponseSchema.parse(snap.responseSnapshot);
    const enriched: RouteCalculateResponse = {
      ...parsed,
      snapshotId: snap.id,
      parentSnapshotId: snap.parentSnapshotId,
      revisionNumber: snap.revisionNumber,
    };
    if (!canViewFinance) {
      return this.redactResponseForViewer(enriched);
    }
    return enriched;
  }

  async overrideTollEvent(
    request: ApiRequest,
    snapshotId: string,
    chargeEventId: string,
    input: RouteManualTollOverrideRequest,
  ) {
    const parsedSnap = idSchema.safeParse(snapshotId);
    if (!parsedSnap.success) throw new BadRequestException({ fields: ['snapshotId'] });
    const organizationId = request.scope!.organizationId;
    const actorId = request.scope!.userId;
    const nowIso = new Date().toISOString();
    const day = nowIso.slice(0, 10);

    // Load financial context cleanly outside write transaction using parent snapshot metadata
    const preSnap = await this.db.routeSnapshot.findFirst({
      where: { id: parsedSnap.data, organizationId },
      select: {
        id: true,
        vehicleId: true,
        trailerId: true,
        driverId: true,
        listingId: true,
        tripId: true,
        freightId: true,
        currency: true,
        createdAt: true,
      },
    });
    if (!preSnap) throw new NotFoundException();

    const { finance } = await this.loadVehicleAndFinanceContext({
      organizationId,
      vehicleId: preSnap.vehicleId ?? undefined,
      trailerId: preSnap.trailerId,
      driverId: preSnap.driverId ?? undefined,
      listingId: preSnap.listingId ?? undefined,
      tripId: preSnap.tripId ?? undefined,
      freightId: preSnap.freightId ?? undefined,
      payloadKg: 0,
      currency: preSnap.currency as 'EUR' | 'TRY' | 'USD' | 'GBP',
      day: preSnap.createdAt.toISOString().slice(0, 10),
      canViewFinance: true,
    });

    return this.store.write(request, 'finance-cost', async (tx, orgId) => {
      const snap = await tx.routeSnapshot.findFirst({
        where: { id: parsedSnap.data, organizationId: orgId },
        include: {
          request: { select: { criteria: true } },
          alternatives: {
            include: {
              legs: { include: { segments: true } },
              tollEvents: true,
            },
          },
        },
      });
      if (!snap) throw new NotFoundException();

      const targetEventRow = snap.alternatives
        .flatMap(a => a.tollEvents)
        .find(e => e.chargeEventId === chargeEventId || e.id === chargeEventId);
      if (!targetEventRow) throw new NotFoundException();

      const currentParsed = tollChargeEventSchema.parse(targetEventRow.originalAutoSnapshot ?? {
        chargeEventId: targetEventRow.chargeEventId,
        chargeKey: targetEventRow.chargeKey,
        country: targetEventRow.country,
        operator: targetEventRow.operator,
        chargeType: targetEventRow.chargeType,
        segmentId: targetEventRow.segmentId,
        crossingAt: targetEventRow.crossingAt?.toISOString() ?? null,
        vehicleClass: targetEventRow.vehicleClass,
        amount: targetEventRow.amount?.toFixed(2) ?? null,
        currency: targetEventRow.currency,
        normalizedAmount: targetEventRow.normalizedAmount?.toFixed(2) ?? null,
        normalizedCurrency: targetEventRow.normalizedCurrency,
        taxBasis: targetEventRow.taxBasis,
        tariffVersion: targetEventRow.tariffVersion,
        source: targetEventRow.source,
        calculatedAt: targetEventRow.calculatedAt.toISOString(),
        coverageStatus: targetEventRow.coverageStatus,
        vignetteOwnership: targetEventRow.vignetteOwnership,
      });

      const updated = applyManualTollOverride({
        event: currentParsed,
        amount: input.amount,
        currency: input.currency,
        targetCurrency: snap.currency as 'EUR' | 'TRY' | 'USD' | 'GBP',
        day,
        exchange: finance.exchange,
        actorId,
        nowIso,
        reason: input.reason,
        sourceLabel: input.sourceLabel,
      });
      if (!updated) {
        throw new BadRequestException({ code: 'FX_MISSING', message: 'Exchange rate missing for toll override currency.' });
      }

      // CRITICAL IMMUTABILITY FIX: Never mutate the original RouteSnapshot, its TollChargeEvent rows,
      // or its RouteEconomicEstimate! Create a versioned child snapshot revision with recomputed CPIE economics.
      const resp = routeCalculateResponseSchema.parse(snap.responseSnapshot);
      const targetKey = snap.alternatives.find(a => a.id === targetEventRow.alternativeId)?.alternativeKey;
      const revised = resp.alternatives.map(alt => {
        if (alt.alternativeId !== targetKey) return alt;
        if (!alt.tollSummary.events.some(e => e.chargeEventId === targetEventRow.chargeEventId)) return alt;
        const nextEvents = alt.tollSummary.events.map(e =>
          e.chargeEventId === targetEventRow.chargeEventId ? updated : e,
        );
        const allPriced = alt.tollSummary.coverageStatus === 'VERIFIED_PRICED'
          && alt.tollSummary.unknownTollKm === 0
          && nextEvents.every(e => e.normalizedAmount !== null && e.coverageStatus === 'VERIFIED_PRICED');
        const sumKnown = nextEvents.reduce(
          (acc, e) => (e.normalizedAmount !== null ? acc.add(e.normalizedAmount) : acc),
          decimal(0),
        );
        const nextTollSummary = {
          ...alt.tollSummary,
          coverageStatus: allPriced ? ('VERIFIED_PRICED' as const) : ('PARTIAL' as const),
          knownTotalAmount: sumKnown.toFixed(2),
          completeTotalAmount: allPriced ? sumKnown.toFixed(2) : null,
          cashOutflowAdditionalAmount: nextEvents
            .reduce((acc, e) => (e.additionalCashOutflow !== null ? acc.add(e.additionalCashOutflow) : acc), decimal(0))
            .toFixed(2),
          accountingAllocatedAmount: nextEvents
            .reduce((acc, e) => (e.accountingAllocatedAmount !== null ? acc.add(e.accountingAllocatedAmount) : acc), decimal(0))
            .toFixed(2),
          events: nextEvents,
        };
        const prevRevenue = alt.economicSummary?.revenue ?? null;
        const recalculatedEcon = evaluateAlternativeEconomics({
          legs: alt.legs,
          tollSummary: nextTollSummary,
          revenue: prevRevenue,
          revenueCurrency: snap.currency as 'EUR' | 'TRY' | 'USD' | 'GBP',
          finance,
          evaluatedAt: nowIso,
          providerLabel: alt.providerId ?? 'MANUAL_OVERRIDE',
          isFixture: alt.dataSourceKind === 'FIXTURE_SYNTHETIC',
          environmentalFuelImpact: alt.environmentalFuelImpact ?? null,
          trafficSummary: alt.trafficSummary ?? null,
          driverCompliance: alt.driverCompliance ?? null,
          waitEvents: alt.waitEvents ?? [],
        });
        return {
          ...alt,
          tollSummary: nextTollSummary,
          economicSummary: recalculatedEcon,
          statusMatrix: alt.statusMatrix ? {
            ...alt.statusMatrix, tollCoverage: nextTollSummary.coverageStatus, economicScope: recalculatedEcon.economicScope,
          } : alt.statusMatrix,
        };
      });

      const criteria = snap.request?.criteria;
      const objectives = routeCalculateRequestSchema.shape.objectives.parse(
        criteria && typeof criteria === 'object' && !Array.isArray(criteria) ? criteria.objectives : undefined,
      );
      const updatedAlts = deduplicateAndTagAlternatives(revised, objectives);
      const rootParentId = snap.parentSnapshotId ?? snap.id;
      const revAgg = await tx.routeSnapshot.aggregate({
        where: { OR: [{ id: rootParentId }, { parentSnapshotId: rootParentId }] },
        _max: { revisionNumber: true },
      });
      const nextRev = (revAgg._max.revisionNumber ?? snap.revisionNumber ?? 1) + 1;
      const newSnapshotId = randomUUID();
      const selectedAlt = updatedAlts.find(a => a.isRecommended);
      const updatedResp: RouteCalculateResponse = {
        ...resp,
        snapshotId: newSnapshotId,
        parentSnapshotId: snap.id,
        revisionNumber: nextRev,
        evaluatedAt: nowIso,
        status: updatedAlts.some(a => !canRecommendRoute(a)) ? 'PARTIAL' : resp.status,
        alternatives: updatedAlts,
        selectedAlternativeId: selectedAlt?.alternativeId ?? null,
      };

      await tx.routeSnapshot.create({
        data: {
          id: newSnapshotId,
          parentSnapshotId: snap.id,
          revisionNumber: nextRev,
          revisionReason: 'MANUAL_TOLL_OVERRIDE',
          requestId: snap.requestId,
          organizationId: orgId,
          vehicleId: snap.vehicleId,
          trailerId: snap.trailerId,
          driverId: snap.driverId,
          listingId: snap.listingId,
          listingVersion: snap.listingVersion,
          freightId: snap.freightId,
          tripId: snap.tripId,
          providerId: snap.providerId,
          providerVersion: snap.providerVersion,
          dataSourceKind: snap.dataSourceKind,
          routeStatus: updatedResp.status,
          vehicleProfileHash: snap.vehicleProfileHash,
          vehicleProfile: json(snap.vehicleProfile),
          cpieEngineVersion: snap.cpieEngineVersion,
          currency: snap.currency,
          totalDistanceKm: selectedAlt?.totalDistanceKm.toFixed(3) ?? null,
          tollAmount: selectedAlt?.tollSummary.completeTotalAmount ?? null,
          selectedAlternativeId: updatedResp.selectedAlternativeId,
          recalculationIterations: snap.recalculationIterations,
          recalculationConverged: snap.recalculationConverged,
          trafficCoverageStatus: selectedAlt?.trafficSummary?.coverageStatus ?? 'UNAVAILABLE',
          weatherCoverageStatus: selectedAlt?.weatherSummary?.coverageStatus ?? 'UNAVAILABLE',
          driverComplianceStatus: selectedAlt?.driverCompliance?.complianceStatus ?? 'UNVERIFIED_NOT_CALCULATED',
          responseSnapshot: json(updatedResp),
        },
      });

      for (const alt of updatedAlts) {
        const altDbId = randomUUID();
        await tx.routeAlternative.create({
          data: {
            id: altDbId,
            snapshotId: newSnapshotId,
            alternativeKey: alt.alternativeId,
            label: alt.label,
            isRecommended: alt.isRecommended,
            objectivesMatched: alt.objectivesMatched,
            totalDistanceKm: alt.totalDistanceKm.toFixed(3),
            emptyDistanceKm: alt.emptyDistanceKm.toFixed(3),
            loadedDistanceKm: alt.loadedDistanceKm.toFixed(3),
            totalDrivingMinutes: alt.totalDrivingMinutes,
            totalCalendarMinutes: alt.totalCalendarMinutes,
            geometryFingerprint: alt.geometryFingerprint,
            countrySequence: alt.countrySequence,
            routeConfidence: alt.routeConfidence,
            tollCoverageStatus: alt.tollSummary.coverageStatus,
            restrictionsChecked: alt.restrictions.vehicleRestrictionsChecked,
            restrictions: json(alt.restrictions),
          },
        });

        for (const leg of alt.legs) {
          const legDbId = randomUUID();
          await tx.routeLeg.create({
            data: {
              id: legDbId,
              alternativeId: altDbId,
              sequence: leg.sequence,
              legKind: leg.legKind,
              payloadKg: leg.payloadKg,
              isLoaded: leg.isLoaded,
              distanceKm: leg.distanceKm.toFixed(3),
              drivingMinutes: leg.drivingMinutes,
              calendarDurationMinutes: leg.calendarDurationMinutes,
              departureAt: new Date(leg.departureAt),
              arrivalAt: new Date(leg.arrivalAt),
              geometryFingerprint: leg.geometryFingerprint,
              geometry: json(leg.geometry),
              countryBreakdown: json(leg.countryBreakdown),
            },
          });
        }

        if (alt.tollSummary.events.length > 0) {
          const origAlt = snap.alternatives.find(a => a.alternativeKey === alt.alternativeId);
          await tx.tollChargeEvent.createMany({
            data: alt.tollSummary.events.map(ev => {
              const origEv = origAlt?.tollEvents.find(o => o.chargeEventId === ev.chargeEventId);
              return {
                id: randomUUID(),
                alternativeId: altDbId,
                chargeEventId: ev.chargeEventId,
                chargeKey: ev.chargeKey,
                country: ev.country,
                operator: ev.operator,
                chargeType: ev.chargeType,
                segmentId: ev.segmentId,
                crossingAt: ev.crossingAt ? new Date(ev.crossingAt) : null,
                vehicleClass: ev.vehicleClass,
                amount: ev.amount,
                currency: ev.currency,
                normalizedAmount: ev.normalizedAmount,
                normalizedCurrency: ev.normalizedCurrency,
                taxBasis: ev.taxBasis,
                tariffVersion: ev.tariffVersion,
                source: ev.source,
                calculatedAt: new Date(ev.calculatedAt),
                coverageStatus: ev.coverageStatus,
                vignetteOwnership: ev.vignetteOwnership,
                manualOverride: json(ev.manualOverride),
                originalAutoSnapshot: origEv?.originalAutoSnapshot
                  ? json(origEv.originalAutoSnapshot)
                  : json(ev),
              };
            }),
          });
        }

        if (alt.economicSummary && !alt.economicSummary.redactedByRole) {
          await tx.routeEconomicEstimate.create({
            data: {
              id: randomUUID(),
              snapshotId: newSnapshotId,
              alternativeId: altDbId,
              comparable: alt.economicSummary.comparable,
              economicScope: alt.economicSummary.economicScope,
              currency: alt.economicSummary.currency,
              revenue: alt.economicSummary.revenue,
              fuelLitres: alt.economicSummary.fuelLitres,
              fuelCost: alt.economicSummary.fuelCost,
              tollCost: alt.economicSummary.tollCost,
              knownCost: alt.economicSummary.knownCost,
              totalCost: alt.economicSummary.totalCost,
              profit: alt.economicSummary.profit,
              evidence: alt.economicSummary.evidence,
              coverage: alt.economicSummary.coverage,
              cpieEngineVersion: snap.cpieEngineVersion,
              lines: json(alt.economicSummary.lines),
              countryAllocation: json(alt.economicSummary.countryAllocation),
            },
          });
        }
      }

      await this.audit.record(request, 'ROUTE_TOLL_OVERRIDDEN', { resourceId: newSnapshotId }, tx);
      return {
        ...updated,
        revisionSnapshotId: newSnapshotId,
        parentSnapshotId: snap.id,
        revisionNumber: nextRev,
        recalculatedEconomicSummary: selectedAlt?.economicSummary ?? null,
      };
    });
  }

  async listRestFacilities(request: ApiRequest, query: RestFacilityQuery) {
    // Catalog is Türkiye-wide read-only ODbL static OSM data (no private tenant records exposed).
    void request;
    return queryTrRestFacilities(query);
  }

  async calculateRestPlan(request: ApiRequest, input: SmartRestPlanRequest): Promise<SmartRestPlanResponse> {
    const isViewer = request.scope!.role === 'VIEWER';
    // Prevent VIEWER role from submitting or inferring private carrier cost inputs.
    const sanitizedInput: SmartRestPlanRequest = isViewer
      ? {
          ...input,
          fuelPriceTryPerLitre: null,
          driverCostPerHourTry: null,
          baseDrivingCpieTry: null,
        }
      : input;

    let measureDetours = undefined;
    if (sanitizedInput.measureRoadDetours) {
      const configuredBase = this.config.routing.customBaseUrl?.trim();
      const gwUrl =
        configuredBase
        || (this.config.nodeEnv !== 'production' ? (process.env.VALHALLA_GATEWAY_URL?.trim() || 'http://127.0.0.1:8077') : '');
      if (gwUrl) {
        let datasetId: string | null = null;
        let datasetVersion: string | null = null;
        let artifactSha256: string | null = null;
        try {
          const healthRes = await fetch(`${gwUrl.replace(/\/+$/, '')}/health`, {
            method: 'GET',
            redirect: 'error',
            signal: AbortSignal.timeout(1500),
          });
          if (healthRes.ok) {
            const h = (await healthRes.json()) as Record<string, unknown>;
            datasetId = typeof h.datasetId === 'string' ? h.datasetId : null;
            datasetVersion = typeof h.datasetVersion === 'string' ? h.datasetVersion : null;
            artifactSha256 = typeof h.artifactSha256 === 'string' ? h.artifactSha256.toLowerCase() : null;
          }
        } catch {
          // Keep null provenance -> fail closed on mismatch checks
        }
        measureDetours = createValhallaDetourMeasurer({
          gatewayBaseUrl: gwUrl,
          apiKey: process.env.CUSTOM_ROUTING_API_KEY,
          vehicle: sanitizedInput.vehicle,
          objectives: sanitizedInput.routeObjectives,
          avoidTolls: sanitizedInput.avoidTolls,
          avoidFerry: sanitizedInput.avoidFerry,
          departureAtIso: sanitizedInput.departureAtUtc,
          datasetId,
          datasetVersion,
          artifactSha256,
          maxCandidatesPerStop: 4,
          timeoutMs: 3500,
        });
      }
    }

    try {
      return await planSmartRestStops(sanitizedInput, { measureDetours });
    } catch (err) {
      if (err instanceof OutsideTurkeyCoverageError) {
        throw new UnprocessableEntityException({ code: 'OUTSIDE_COVERAGE', message: err.message });
      }
      throw err;
    }
  }

  async compareEconomics(request: ApiRequest, input: RouteEconomicsCompareRequest): Promise<RouteEconomicsCompareResponse> {
    const isViewer = request.scope!.role === 'VIEWER';
    const organizationId = request.scope!.organizationId;
    const trustedProvenanceByAltId = new Set<string>();
    const unverifiedOverrideAltIds = new Set<string>();
    let sanitizedAlternatives = input.alternatives;
    let forceRedactFromSnapshot = false;

    try {
      if (input.snapshotId) {
        const snap = await this.db.routeSnapshot.findFirst({
          where: { id: input.snapshotId, organizationId },
        });
        if (!snap) throw new NotFoundException();
        const parsed = routeCalculateResponseSchema.safeParse(snap.responseSnapshot);
        const prov = parsed.success ? parsed.data.provenanceEvidence : undefined;
        const customVerified =
          !parsed.success
          || parsed.data.providerUsed !== 'CUSTOM'
          || (
            prov?.verified === true
            && prov.trustAnchorVerified === true
            && prov.checksumVerifiedByComparison === true
            && prov.checksumAlgorithm === 'SHA256'
          );
        const isLiveSnapshot =
          snap.dataSourceKind === 'LIVE_PROVIDER'
          && parsed.success
          && parsed.data.dataSourceKind === 'LIVE_PROVIDER'
          && customVerified;

        if (parsed.success) {
          const snapAltsById = new Map(parsed.data.alternatives.map(a => [a.alternativeId, a]));
          sanitizedAlternatives = input.alternatives.map(alt => {
            const snapAlt = snapAltsById.get(alt.alternativeId);
            if (!snapAlt) {
              // Unknown alternativeId not in snapshot: never trust provenance (stays UNAVAILABLE / unverified).
              return alt;
            }

            const snapRedacted = snapAlt.economicSummary?.redactedByRole === true;
            if (snapRedacted) {
              forceRedactFromSnapshot = true;
            }

            if (isLiveSnapshot && snapAlt.dataSourceKind === 'LIVE_PROVIDER') {
              trustedProvenanceByAltId.add(alt.alternativeId);
            }

            const serverDerived = deriveRouteEconomicsInputFromAlternative(snapAlt, {
              parentDataSourceKind: parsed.data.dataSourceKind,
              provenanceVerified: isLiveSnapshot,
            });

            const mismatches: string[] = [];
            if (alt.dataSourceKind !== serverDerived.dataSourceKind) mismatches.push('dataSourceKind');
            if (alt.isTollFree !== serverDerived.isTollFree) mismatches.push('isTollFree');
            if (alt.tollFreeEvidence !== serverDerived.tollFreeEvidence) mismatches.push('tollFreeEvidence');
            if (alt.hasFerry !== serverDerived.hasFerry) mismatches.push('hasFerry');
            if (!numbersClose(alt.actualDistanceKm, serverDerived.actualDistanceKm)) mismatches.push('actualDistanceKm');
            if (!numbersClose(alt.emptyKm, serverDerived.emptyKm)) mismatches.push('emptyKm');
            if (!numbersClose(alt.loadedKm, serverDerived.loadedKm)) mismatches.push('loadedKm');
            if (!numbersClose(alt.drivingMinutes, serverDerived.drivingMinutes)) mismatches.push('drivingMinutes');
            if (!numbersClose(alt.trafficDelayMinutes, serverDerived.trafficDelayMinutes)) mismatches.push('trafficDelayMinutes');
            if (!numbersClose(alt.waitMinutes, serverDerived.waitMinutes)) mismatches.push('waitMinutes');
            if (!numbersClose(alt.restAndBreakMinutes, serverDerived.restAndBreakMinutes)) mismatches.push('restAndBreakMinutes');
            if (alt.tollTaxBasis !== serverDerived.tollTaxBasis) mismatches.push('tollTaxBasis');
            if (alt.tollOsmGapCount !== serverDerived.tollOsmGapCount) mismatches.push('tollOsmGapCount');
            if (alt.baseIncludesRestTime !== serverDerived.baseIncludesRestTime) mismatches.push('baseIncludesRestTime');
            if (alt.baseIncludesFuelDetour !== serverDerived.baseIncludesFuelDetour) mismatches.push('baseIncludesFuelDetour');
            if (alt.parkingFeeStatus !== serverDerived.parkingFeeStatus) mismatches.push('parkingFeeStatus');
            if (alt.legCount !== serverDerived.legCount) mismatches.push('legCount');
            if (alt.multiStop !== serverDerived.multiStop) mismatches.push('multiStop');
            if (!decimalsCanonicallyEqual(alt.vatRate, serverDerived.vatRate)) mismatches.push('vatRate');
            if (alt.tariffVersion !== serverDerived.tariffVersion) mismatches.push('tariffVersion');
            if (!crossingTimesEqual(alt.tollCrossingTimesIso, serverDerived.tollCrossingTimesIso)) {
              mismatches.push('tollCrossingTimesIso');
            }
            if (!crossingEventsEqual(alt.tollCrossingEvents, serverDerived.tollCrossingEvents)) {
              mismatches.push('tollCrossingEvents');
            }

            const costKeys = [
              'fuelCostTry',
              'tollCostTry',
              'ferryCostTry',
              'driverCostTry',
              'vehicleOperatingCostTry',
            ] as const;

            let hasUnverifiedClientFinancialInput = false;
            for (const key of costKeys) {
              const serverVal = serverDerived[key];
              const clientVal = alt[key];
              if (serverVal !== null) {
                if (clientVal === null || !decimalsCanonicallyEqual(clientVal, serverVal)) {
                  mismatches.push(key);
                }
              } else if (clientVal !== null) {
                hasUnverifiedClientFinancialInput = true;
              }
            }

            const econCurr = snapAlt.economicSummary?.currency;
            const hasNonTryEcon = Boolean(econCurr && econCurr !== 'TRY');
            const snapRevenueTry =
              !snapRedacted
              && !hasNonTryEcon
              && snapAlt.economicSummary?.revenue !== null
              && snapAlt.economicSummary?.revenue !== undefined
                ? snapAlt.economicSummary.revenue
                : null;

            if (snapRevenueTry !== null) {
              if (alt.revenueTry !== null && !decimalsCanonicallyEqual(alt.revenueTry, snapRevenueTry)) {
                mismatches.push('revenueTry');
              }
            } else if (alt.revenueTry !== null) {
              hasUnverifiedClientFinancialInput = true;
            }

            if (
              alt.detourMinutes > 0
              || (alt.fuelDetourMinutes ?? 0) > 0
              || alt.restIncrementalCostTry !== null
              || alt.fuelDetourCostTry !== null
            ) {
              hasUnverifiedClientFinancialInput = true;
            }

            if (mismatches.length > 0) {
              throw new RouteEconomicsValidationError(
                'SNAPSHOT_INPUT_MISMATCH',
                `İstemci rota ekonomisi girdisi yetkili sunucu anlık görüntüsüyle (${input.snapshotId}) çelişiyor.`,
                {
                  snapshotId: input.snapshotId,
                  alternativeId: alt.alternativeId,
                  mismatchedFields: mismatches,
                },
              );
            }

            if (hasUnverifiedClientFinancialInput) {
              unverifiedOverrideAltIds.add(alt.alternativeId);
            }

            const effectiveRedact = isViewer || input.redactFinancials || snapRedacted;
            const resolvedRevenueTry =
              effectiveRedact || hasNonTryEcon
                ? null
                : snapRevenueTry !== null
                  ? snapRevenueTry
                  : alt.revenueTry;

            return {
              ...serverDerived,
              tollTariffValidity: alt.tollTariffValidity,
              detourMinutes: alt.detourMinutes,
              fuelDetourMinutes: alt.fuelDetourMinutes ?? 0,
              restIncrementalCostTry: effectiveRedact ? null : alt.restIncrementalCostTry,
              fuelDetourCostTry: effectiveRedact ? null : alt.fuelDetourCostTry,
              revenueTry: resolvedRevenueTry,
            };
          });
        }
      }

      return compareRouteEconomics(
        {
          ...input,
          alternatives: sanitizedAlternatives,
          redactFinancials: isViewer || input.redactFinancials || forceRedactFromSnapshot,
        },
        {
          trustedProvenanceByAltId,
          unverifiedOverrideAltIds,
          rejectConflictingTariffClaims: true,
        },
      );
    } catch (err) {
      if (err instanceof RouteEconomicsValidationError) {
        throw new BadRequestException({ code: err.code, message: err.message, details: err.details });
      }
      throw err;
    }
  }

  getTurkishTariffs(request: ApiRequest, dateIso?: string) {
    void request;
    const effectiveDateIso = dateIso
      ? resolveTurkishTariffDateIstanbul(dateIso)
      : resolveTurkishTariffDateIstanbul(new Date().toISOString());
    if (!effectiveDateIso) {
      throw new BadRequestException({
        code: 'INVALID_DATE',
        message: 'Geçersiz tarih parametresi (YYYY-MM-DD veya açık saat dilimli ISO zamanı bekleniyor).',
      });
    }
    return {
      countryScope: 'TR' as const,
      verifiedUntil: TURKISH_TARIFF_VERIFIED_UNTIL,
      tariff2027VerifiedEffectiveFrom: TURKISH_TARIFF_2027_VERIFIED_EFFECTIVE_FROM,
      tariff2027CheckedUntil: TURKISH_TARIFF_2027_CHECKED_UNTIL,
      published2027Status: getTurkishTariffPublishingSummary().published2027Status,
      defaultVatRate: TURKISH_TOLL_DEFAULT_VAT_RATE,
      taxBasis: 'KDV_INCLUSIVE' as const,
      effectiveDateIso,
      validityOnDate: evaluateTurkishTariffValidity(effectiveDateIso),
      validity2027OnDate: evaluateTurkishTariffValidity(effectiveDateIso, 'KGM_2027_01'),
      sources: TURKISH_AUTHORIZED_TARIFF_SOURCES_2026,
      sources2027: TURKISH_AUTHORIZED_TARIFF_SOURCES_2027,
    };
  }

  listFuelStations(request: ApiRequest, query: FuelStationQuery) {
    void request;
    return queryTrFuelStations(query);
  }

  async calculateFuelPlan(request: ApiRequest, input: FuelPlanRequest): Promise<FuelPlanResponse> {
    const isViewer = request.scope!.role === 'VIEWER';
    const sanitizedInput: FuelPlanRequest = isViewer
      ? {
          ...input,
          priceObservations: [],
          baselinePriceTryPerLitre: null,
          driverCostPerHourTry: null,
          vehicleOperatingCostPerKmTry: null,
          redactFinancials: true,
        }
      : input;

    let measureDetours = undefined;
    if (sanitizedInput.measureRoadDetours) {
      const configuredBase = this.config.routing.customBaseUrl?.trim();
      const gwUrl =
        configuredBase
        || (this.config.nodeEnv !== 'production' ? (process.env.VALHALLA_GATEWAY_URL?.trim() || 'http://127.0.0.1:8077') : '');
      if (gwUrl) {
        let datasetId: string | null = null;
        let datasetVersion: string | null = null;
        let artifactSha256: string | null = null;
        try {
          const healthRes = await fetch(`${gwUrl.replace(/\/+$/, '')}/health`, {
            method: 'GET',
            redirect: 'error',
            signal: AbortSignal.timeout(1500),
          });
          if (healthRes.ok) {
            const h = (await healthRes.json()) as Record<string, unknown>;
            datasetId = typeof h.datasetId === 'string' ? h.datasetId : null;
            datasetVersion = typeof h.datasetVersion === 'string' ? h.datasetVersion : null;
            artifactSha256 = typeof h.artifactSha256 === 'string' ? h.artifactSha256.toLowerCase() : null;
          }
        } catch {
          // Keep null provenance -> fail closed on mismatch checks
        }
        measureDetours = createValhallaDetourMeasurer({
          gatewayBaseUrl: gwUrl,
          apiKey: process.env.CUSTOM_ROUTING_API_KEY,
          vehicle: sanitizedInput.vehicle,
          objectives: sanitizedInput.routeObjectives,
          avoidTolls: sanitizedInput.avoidTolls,
          avoidFerry: sanitizedInput.avoidFerry,
          departureAtIso: sanitizedInput.departureAtUtc,
          datasetId,
          datasetVersion,
          artifactSha256,
          maxCandidatesPerStop: 4,
          timeoutMs: 3500,
        });
      }
    }

    try {
      return await planFuelStops(sanitizedInput, { measureDetours });
    } catch (err) {
      if (err instanceof OutsideTurkeyCoverageError) {
        throw new UnprocessableEntityException({ code: 'OUTSIDE_COVERAGE', message: err.message });
      }
      throw err;
    }
  }

  reconcileFuel(request: ApiRequest, input: FuelReconcileRequest): FuelReconcileResponse {
    void request;
    return reconcileFuelExpenses(input);
  }

  private async recordProviderLog(
    organizationId: string,
    providerId: RoutingProviderId,
    operation: string,
    status: string,
    latencyMs: number,
    fallbackUsed: boolean,
    errorCode: string | null,
    cacheHit = false,
    billingBreakdown?: RoutingBillingBreakdown,
    preReservedUnits = 0,
  ) {
    const dayUtc = new Date().toISOString().slice(0, 10);
    const totalBilled = billingBreakdown?.totalUnits ?? (cacheHit ? 0 : 1);
    const deltaRequestCount = cacheHit ? 0 : Math.max(0, totalBilled - preReservedUnits);
    if (cacheHit && preReservedUnits > 0) {
      await this.db.$executeRaw`
        UPDATE "RoutingProviderUsage"
        SET "requestCount" = GREATEST(0, "requestCount" - ${preReservedUnits}), "updatedAt" = NOW()
        WHERE "organizationId" = ${organizationId}::uuid AND "dayUtc" = ${dayUtc} AND "providerId" = ${providerId}
      `;
    }

    const existing = await this.db.routingProviderUsage.findUnique({
      where: { organizationId_dayUtc_providerId: { organizationId, dayUtc, providerId } },
      select: { operationBreakdown: true },
    });
    const mergedBreakdown: RoutingBillingBreakdown = {
      ...emptyBillingBreakdown(),
      ...((existing?.operationBreakdown ?? {}) as Partial<RoutingBillingBreakdown>),
    };
    if (!cacheHit && billingBreakdown) {
      mergedBreakdown.geocodeUnits += billingBreakdown.geocodeUnits;
      mergedBreakdown.reverseGeocodeUnits += billingBreakdown.reverseGeocodeUnits;
      mergedBreakdown.routeLegUnits += billingBreakdown.routeLegUnits;
      mergedBreakdown.tollUnits += billingBreakdown.tollUnits;
      mergedBreakdown.matrixUnits += billingBreakdown.matrixUnits;
      mergedBreakdown.weatherBatchUnits += billingBreakdown.weatherBatchUnits;
      mergedBreakdown.trafficUnits += billingBreakdown.trafficUnits;
      mergedBreakdown.retryUnits += billingBreakdown.retryUnits;
      mergedBreakdown.fallbackUnits += billingBreakdown.fallbackUnits;
      mergedBreakdown.totalUnits += billingBreakdown.totalUnits;
    }

    await Promise.all([
      this.db.routingProviderLog.create({
        data: {
          id: randomUUID(),
          organizationId,
          providerId,
          operation,
          status,
          latencyMs,
          fallbackUsed,
          errorCode,
        },
      }),
      this.db.routingProviderUsage.upsert({
        where: { organizationId_dayUtc_providerId: { organizationId, dayUtc, providerId } },
        create: {
          organizationId,
          dayUtc,
          providerId,
          requestCount: deltaRequestCount,
          cacheHits: cacheHit ? 1 : 0,
          errors: errorCode ? 1 : 0,
          operationBreakdown: json(mergedBreakdown),
        },
        update: {
          requestCount: { increment: deltaRequestCount },
          cacheHits: { increment: cacheHit ? 1 : 0 },
          errors: { increment: errorCode ? 1 : 0 },
          operationBreakdown: json(mergedBreakdown),
        },
      }),
    ]);
  }
}

@ApiTags('Rota ve Geçiş Ücretleri')
@Controller('routing')
class RoutingController {
  constructor(private readonly service: RoutingService) {}

  @Get('providers')
  @OrganizationAccess('read')
  @Contract({ result: providerStatusResponseSchema, errors: [401, 403] })
  providers(@Req() request: ApiRequest) {
    return this.service.getProviders(request);
  }

  @Post('geocode')
  @HttpCode(200)
  @OrganizationAccess('read')
  @Contract({ body: geocodeRequestSchema, result: geocodeResponseSchema, errors: [400, 401, 403] })
  geocode(@Req() request: ApiRequest, @Body(new SchemaPipe(geocodeRequestSchema)) body: GeocodeRequest) {
    return this.service.geocode(request, body);
  }

  @Post('calculate')
  @HttpCode(200)
  @OrganizationAccess('read')
  @Contract({ body: routeCalculateRequestSchema, result: routeCalculateResponseSchema, errors: [400, 401, 403, 404] })
  calculate(@Req() request: ApiRequest, @Body(new SchemaPipe(routeCalculateRequestSchema)) body: RouteCalculateRequest) {
    return this.service.calculate(request, body);
  }

  @Post('tomtom-pair')
  @HttpCode(200)
  @OrganizationAccess('read')
  @Contract({ body: tomtomPairInput, result: tomtomPairResult, errors: [400, 401, 403] })
  tomtomPair(@Req() request: ApiRequest, @Body(new SchemaPipe(tomtomPairInput)) body: TomtomPairInput) {
    return this.service.selectTomtom(request, body);
  }

  @Post('tomtom-compare')
  @HttpCode(200)
  @OrganizationAccess('read')
  @Contract({ body: tomtomComparisonInput, result: tomtomComparisonResult, errors: [400, 401, 403, 404] })
  tomtomCompare(@Req() request: ApiRequest, @Body(new SchemaPipe(tomtomComparisonInput)) body: TomtomComparisonInput) {
    return this.service.compareTomtom(request, body);
  }

  @Post('return-compare')
  @HttpCode(200)
  @OrganizationAccess('read')
  @Contract({ body: routeReturnCompareRequestSchema, result: routeReturnCompareResponseSchema, errors: [400, 401, 403, 404] })
  returnCompare(@Req() request: ApiRequest, @Body(new SchemaPipe(routeReturnCompareRequestSchema)) body: RouteReturnCompareRequest) {
    return this.service.returnCompare(request, body);
  }

  @Get('rest-facilities')
  @OrganizationAccess('read')
  @Contract({
    query: restFacilityQuerySchema,
    result: z.object({
      items: z.array(trRestFacilityRecordSchema.extend({ unknownAmenities: z.array(restAmenityCodeSchema) })),
      totalMatched: z.number().int().nonnegative(),
      meta: z.record(z.string(), z.unknown()),
    }),
    errors: [400, 401, 403],
  })
  restFacilities(@Req() request: ApiRequest, @Query(new SchemaPipe(restFacilityQuerySchema)) query: RestFacilityQuery) {
    return this.service.listRestFacilities(request, query);
  }

  @Post('rest-plan')
  @HttpCode(200)
  @OrganizationAccess('read')
  @Contract({ body: smartRestPlanRequestSchema, result: smartRestPlanResponseSchema, errors: [400, 401, 403] })
  restPlan(@Req() request: ApiRequest, @Body(new SchemaPipe(smartRestPlanRequestSchema)) body: SmartRestPlanRequest) {
    return this.service.calculateRestPlan(request, body);
  }

  @Post('economics/compare')
  @HttpCode(200)
  @OrganizationAccess('read')
  @Contract({ body: routeEconomicsCompareRequestSchema, result: routeEconomicsCompareResponseSchema, errors: [400, 401, 403] })
  compareEconomics(@Req() request: ApiRequest, @Body(new SchemaPipe(routeEconomicsCompareRequestSchema)) body: RouteEconomicsCompareRequest) {
    return this.service.compareEconomics(request, body);
  }

  @Get('tariffs/tr')
  @OrganizationAccess('read')
  @Contract({
    query: z.strictObject({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2}))?$/).optional() }),
    result: z.object({
      countryScope: z.literal('TR'),
      verifiedUntil: z.string(),
      tariff2027VerifiedEffectiveFrom: z.string(),
      tariff2027CheckedUntil: z.string(),
      published2027Status: z.enum(['SOURCES_VERIFIED_MATRIX_PENDING', 'INGESTED', 'UNAVAILABLE']),
      defaultVatRate: z.string(),
      taxBasis: z.literal('KDV_INCLUSIVE'),
      effectiveDateIso: z.string(),
      validityOnDate: turkishTariffValidityStatusSchema,
      validity2027OnDate: turkishTariffValidityStatusSchema,
      sources: z.array(turkishAuthorizedTariffSourceSchema),
      sources2027: z.array(turkishAuthorizedTariffSourceSchema),
    }),
    errors: [400, 401, 403],
  })
  turkishTariffs(@Req() request: ApiRequest, @Query('date') date?: string) {
    return this.service.getTurkishTariffs(request, date);
  }

  @Get('fuel-stations')
  @OrganizationAccess('read')
  @Contract({
    query: fuelStationQuerySchema,
    result: z.object({
      items: z.array(trFuelStationRecordSchema.extend({ unknownFuelTypes: z.array(fuelTypeCodeSchema) })),
      totalMatched: z.number().int().nonnegative(),
      meta: z.record(z.string(), z.unknown()),
    }),
    errors: [400, 401, 403],
  })
  fuelStations(@Req() request: ApiRequest, @Query(new SchemaPipe(fuelStationQuerySchema)) query: FuelStationQuery) {
    return this.service.listFuelStations(request, query);
  }

  @Post('fuel-plan')
  @HttpCode(200)
  @OrganizationAccess('read')
  @Contract({ body: fuelPlanRequestSchema, result: fuelPlanResponseSchema, errors: [400, 401, 403, 422] })
  fuelPlan(@Req() request: ApiRequest, @Body(new SchemaPipe(fuelPlanRequestSchema)) body: FuelPlanRequest) {
    return this.service.calculateFuelPlan(request, body);
  }

  @Post('fuel-reconcile')
  @HttpCode(200)
  @OrganizationAccess('finance-read')
  @Contract({ body: fuelReconcileRequestSchema, result: fuelReconcileResponseSchema, errors: [400, 401, 403] })
  fuelReconcile(@Req() request: ApiRequest, @Body(new SchemaPipe(fuelReconcileRequestSchema)) body: FuelReconcileRequest) {
    return this.service.reconcileFuel(request, body);
  }

  @Get('snapshots')
  @OrganizationAccess('read')
  @Contract({ query: pageQuerySchema, result: snapshotListSchema, errors: [400, 401, 403] })
  snapshots(@Req() request: ApiRequest, @Query(new SchemaPipe(pageQuerySchema)) query: { page: number; limit: number }) {
    return this.service.listSnapshots(request, query);
  }

  @Get('snapshots/:id')
  @OrganizationAccess('read')
  @Contract({ result: routeCalculateResponseSchema, errors: [400, 401, 403, 404] })
  snapshot(@Req() request: ApiRequest, @Param('id') id: string) {
    return this.service.getSnapshot(request, id);
  }

  @Patch('snapshots/:snapshotId/tolls/:chargeEventId')
  @OrganizationAccess('finance-cost')
  @Contract({ body: routeManualTollOverrideRequestSchema, result: tollChargeEventSchema, errors: [400, 401, 403, 404] })
  overrideToll(
    @Req() request: ApiRequest,
    @Param('snapshotId') snapshotId: string,
    @Param('chargeEventId') chargeEventId: string,
    @Body(new SchemaPipe(routeManualTollOverrideRequestSchema)) body: RouteManualTollOverrideRequest,
  ) {
    return this.service.overrideTollEvent(request, snapshotId, chargeEventId, body);
  }
}

// Keep evaluateAlternativeEconomics reachable for direct matching/routing tests if needed
export { evaluateAlternativeEconomics };

@Module({
  imports: [ConfigModule, DatabaseModule, AuthorizationModule, OperationsStoreModule, LiveDataModule],
  controllers: [RoutingController],
  providers: [RoutingService],
  exports: [RoutingService],
})
export class RoutingModule {}
