import { convert, decimal, money } from '@freightos/cpie';
import type {
  AlternativeStatusMatrix,
  DataSourceKind,
  DriverComplianceSummary,
  EnvironmentalFuelImpact,
  GeocodeRequest,
  GeocodeResponse,
  ProviderCapability,
  ProviderHealth,
  RecalculationLoopReport,
  ResolvedLocation,
  RouteAlternative,
  RouteCalculateRequest,
  RouteCalculateResponse,
  RouteLeg,
  RouteRestrictions,
  RouteReturnCompareRequest,
  RouteReturnCompareResponse,
  RouteSegment,
  RoutingBillingBreakdown,
  RoutingBillingOperation,
  RoutingLocationInput,
  RoutingProviderId,
  SegmentRiskFlag,
  SegmentWeatherSample,
  TollChargeEvent,
  TollSummary,
  TrafficSummary,
  TruckRouteProfile,
  WeatherSummary,
} from '@freightos/contracts';
import type {
  AdapterGeocodeResult,
  AdapterRawRouteAlternative,
  AdapterRouteLegResult,
  RoutingProviderAdapter,
} from './adapters/types';
import {
  COUNTRY_TOLL_COVERAGE_MATRIX,
  DEFAULT_PROVIDER_CAPABILITIES,
} from './capabilities';
import {
  buildEconomicScenarios,
  compareReturnLoadRoutes,
  canRecommendRoute,
  deduplicateAndTagAlternatives,
  evaluateAlternativeEconomics,
  type RoutingFinanceContext,
} from './cpie-bridge';
import { simulateDriverHours } from './driver-hours';
import { evaluateEnvironmentalFuelImpact } from './environment-fuel';
import {
  computeIstanbulRouteShare,
  convertCurrencyStrict,
  evaluateTurkishTrafficDelay,
  evaluateWeatherRoadRisk,
  extractRouteTurkeyProvincePlates,
  sampleWeatherAlongRouteAtEtas,
  evaluateRoadClosuresAndRestrictions,
  type RoadClosureEventInput,
} from './ld05-dynamic-intelligence';
import {
  unverifiedOsmWarning,
  areSameCityDifferentAddresses,
  buildRouteCacheKey,
  computeEffectiveCacheTtlSeconds,
  computeGeometryFingerprint,
  computeNextTariffAndBanBoundaryMs,
  computeTariffAndBanWindowKey,
  deterministicDigest,
} from './policy';
import {
  emptyBillingBreakdown,
  addOperationToBreakdown,
  ProviderExecutor,
  QuotaTracker,
  RoutingProviderError,
  type BillingAttemptRecord,
} from './resilience';
import {
  buildAdaptiveWeatherSamplePoints,
  computeForwardBearingDeg,
  countryToDefaultTimeZone,
  formatLocalIsoInTimeZone,
  getLocalHourAndDayOfWeek,
  interpolateGeometryCoordAtRatio,
  sumSegmentBreakdowns,
} from './timeline';
import { evaluateTimeDependentTolls, evaluateTolls } from './toll-engine';
import { evaluateRouteTrafficSummary, UnconfiguredTrafficProvider, type TrafficProvider } from './traffic';
import {
  buildTruckRouteProfile,
  evaluateRouteRestrictions,
  type VehicleProfileAssetInput,
} from './vehicle-profile';
import { evaluateOperationalWaitEvents } from './wait-events';
import {
  buildWeatherSummary,
  computeHeadwindAndCrosswind,
  OpenMeteoWeatherAdapter,
  type WeatherProvider,
} from './weather';

export interface RouteCacheStore {
  get(cacheKey: string, nowMs: number): Promise<RouteCalculateResponse | null>;
  set(cacheKey: string, value: RouteCalculateResponse, ttlSeconds: number, nowMs: number): Promise<void>;
}

export class InMemoryRouteCache implements RouteCacheStore {
  private readonly entries = new Map<string, { value: RouteCalculateResponse; expiresAtMs: number }>();
  private readonly maxEntries: number;

  constructor(maxEntries = 500) {
    this.maxEntries = Math.max(1, maxEntries);
  }

  async get(cacheKey: string, nowMs: number): Promise<RouteCalculateResponse | null> {
    const entry = this.entries.get(cacheKey);
    if (!entry) return null;
    if (nowMs >= entry.expiresAtMs) {
      this.entries.delete(cacheKey);
      return null;
    }
    this.entries.delete(cacheKey);
    this.entries.set(cacheKey, entry);
    return structuredClone(entry.value);
  }

  async set(cacheKey: string, value: RouteCalculateResponse, ttlSeconds: number, nowMs: number): Promise<void> {
    if (ttlSeconds <= 0) return;
    this.entries.delete(cacheKey);
    while (this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
    this.entries.set(cacheKey, {
      value: structuredClone(value),
      expiresAtMs: nowMs + ttlSeconds * 1000,
    });
  }

  clear(): void {
    this.entries.clear();
  }
}

export interface LiveDynamicWeatherPoint {
  provider: string;
  gridLat: string | number;
  gridLon: string | number;
  validAt: string;
  fetchedAt?: string;
  temperatureC: string | null;
  precipitationMm: string | null;
  snowCmPerHr: string | null;
  visibilityM: number | null;
  windSpeedKmh: string | null;
}

export interface LiveDynamicContext {
  ibbLiveTrafficIndex?: number | null;
  ibbObservedAtIso?: string | null;
  weatherSnapshots?: readonly LiveDynamicWeatherPoint[];
  roadClosures?: readonly RoadClosureEventInput[];
}

export interface EngineCalculateOptions {
  tenantId: string;
  nowIso?: string;
  vehicleAsset?: VehicleProfileAssetInput;
  finance?: RoutingFinanceContext | null;
  dailyBudget?: number;
  isReeferEquipment?: boolean;
  liveDynamicContext?: LiveDynamicContext | null;
  onBillableCall?: (record: BillingAttemptRecord) => void | Promise<void>;
}

export interface EngineStatus {
  primaryProvider: RoutingProviderId | null;
  fallbackProvider: RoutingProviderId | null;
  singleflightScope: 'PROCESS_LOCAL_SINGLEFLIGHT';
  trafficProviderConfigured: boolean;
  weatherProviderConfigured: boolean;
  providers: Array<{ capability: ProviderCapability; health: ProviderHealth }>;
  countryTollMatrix: typeof COUNTRY_TOLL_COVERAGE_MATRIX;
}

function addMinutesIso(startIso: string, minutes: number): string {
  const baseMs = Date.parse(startIso);
  const safeBase = Number.isFinite(baseMs) ? baseMs : Date.now();
  return new Date(safeBase + minutes * 60_000).toISOString();
}

function emptyRestrictions(disclaimer = 'NOT_FULL_LEGAL_COMPLIANCE' as const): RouteRestrictions {
  return {
    height: 'NOT_CHECKED_PROVIDER_UNSUPPORTED',
    width: 'NOT_CHECKED_PROVIDER_UNSUPPORTED',
    length: 'NOT_CHECKED_PROVIDER_UNSUPPORTED',
    totalWeight: 'NOT_CHECKED_PROVIDER_UNSUPPORTED',
    axleLoad: 'NOT_CHECKED_PROVIDER_UNSUPPORTED',
    truckBan: 'NOT_CHECKED_PROVIDER_UNSUPPORTED',
    adrTunnel: 'NOT_CHECKED_PROVIDER_UNSUPPORTED',
    lowEmissionZone: 'NOT_CHECKED_PROVIDER_UNSUPPORTED',
    timeDependentBan: 'NOT_CHECKED_PROVIDER_UNSUPPORTED',
    temporaryClosure: 'NOT_CHECKED_PROVIDER_UNSUPPORTED',
    seasonalRestriction: 'NOT_CHECKED_PROVIDER_UNSUPPORTED',
    vehicleRestrictionsChecked: false,
    legalClearanceConfirmed: false,
    checkedDimensions: [],
    unknownDimensions: [
      'HEIGHT',
      'WIDTH',
      'LENGTH',
      'WEIGHT',
      'AXLE_LOAD',
      'TRUCK_BAN',
      'ADR_TUNNEL',
      'LOW_EMISSION_ZONE',
      'TIME_BAN',
      'TEMPORARY_CLOSURE',
      'SEASONAL',
    ],
    violations: [],
    warnings: [],
    legalComplianceDisclaimer: disclaimer,
  };
}

function mergeRestrictions(list: readonly RouteRestrictions[]): RouteRestrictions {
  if (list.length === 0) return emptyRestrictions();
  const rank = {
    VIOLATION: 4,
    WARNING: 3,
    NOT_CHECKED_MISSING_PROFILE: 2,
    NOT_CHECKED_PROVIDER_UNSUPPORTED: 1,
    CHECKED_CLEAR: 0,
  } as const;
  const pick = <K extends 'height' | 'width' | 'length' | 'totalWeight' | 'axleLoad' | 'truckBan' | 'adrTunnel' | 'lowEmissionZone' | 'timeDependentBan' | 'temporaryClosure' | 'seasonalRestriction'>(
    key: K,
  ) =>
    list.reduce((worst, r) => (rank[r[key]] > rank[worst] ? r[key] : worst), list[0][key]);

  return {
    height: pick('height'),
    width: pick('width'),
    length: pick('length'),
    totalWeight: pick('totalWeight'),
    axleLoad: pick('axleLoad'),
    truckBan: pick('truckBan'),
    adrTunnel: pick('adrTunnel'),
    lowEmissionZone: pick('lowEmissionZone'),
    timeDependentBan: pick('timeDependentBan'),
    temporaryClosure: pick('temporaryClosure'),
    seasonalRestriction: pick('seasonalRestriction'),
    vehicleRestrictionsChecked: list.every(r => r.vehicleRestrictionsChecked),
    legalClearanceConfirmed: list.every(r => r.legalClearanceConfirmed),
    checkedDimensions: Array.from(new Set(list.flatMap(r => r.checkedDimensions))),
    unknownDimensions: Array.from(new Set(list.flatMap(r => r.unknownDimensions))),
    violations: list.flatMap(r => r.violations),
    warnings: list.flatMap(r => r.warnings),
    legalComplianceDisclaimer: 'NOT_FULL_LEGAL_COMPLIANCE',
  };
}

function combineLegTolls(params: {
  legs: readonly RouteLeg[];
  targetCurrency: RouteCalculateRequest['currency'];
  day: string;
  finance: RoutingFinanceContext | null;
  existingVignettes: RouteCalculateRequest['existingVignettes'];
  providerCapability: ProviderCapability | null;
}): TollSummary {
  const allEvents = params.legs.flatMap(l => l.tollSummary.events);
  const statsMap = new Map<
    string,
    { countryCode: string; distanceKm: number; tollRoadKm: number; freeRoadKm: number; unknownTollKm: number; explicitlyVerifiedFree: boolean }
  >();
  for (const leg of params.legs) {
    for (const ct of leg.tollSummary.countryTotals) {
      const prev = statsMap.get(ct.countryCode) ?? {
        countryCode: ct.countryCode,
        distanceKm: 0,
        tollRoadKm: 0,
        freeRoadKm: 0,
        unknownTollKm: 0,
        explicitlyVerifiedFree: ct.coverageStatus === 'VERIFIED_FREE_ROAD',
      };
      prev.distanceKm += ct.distanceKm;
      prev.tollRoadKm += ct.tollRoadKm;
      prev.freeRoadKm += ct.freeRoadKm;
      prev.unknownTollKm += ct.unknownTollKm;
      prev.explicitlyVerifiedFree = prev.explicitlyVerifiedFree && ct.coverageStatus === 'VERIFIED_FREE_ROAD';
      statsMap.set(ct.countryCode, prev);
    }
  }
  const hasPartialLeg = params.legs.some(
    l => l.tollSummary.coverageStatus === 'PARTIAL' || l.tollSummary.coverageStatus === 'UNAVAILABLE',
  );
  return evaluateTolls({
    rawEvents: allEvents,
    countryStats: Array.from(statsMap.values()),
    targetCurrency: params.targetCurrency,
    day: params.day,
    exchange: params.finance?.exchange ?? [],
    existingVignettes: params.existingVignettes,
    providerCapability: params.providerCapability,
    unresolvedWarnings: hasPartialLeg ? ['TOLL_COVERAGE_PARTIAL'] : undefined,
  });
}

function unverifiedLocationFromInput(loc: RoutingLocationInput, nowIso: string): ResolvedLocation {
  return {
    id: loc.id ?? null,
    kind: loc.kind,
    source: loc.source ?? 'UNRESOLVED_INPUT',
    precision: 'UNVERIFIED',
    geocodingProvider: null,
    verificationStatus: 'UNVERIFIED',
    updatedAt: loc.updatedAt ?? nowIso,
    countryCode: loc.country ?? null,
    city: loc.city ?? null,
    postalCode: loc.postalCode ?? null,
    timeZone: loc.timeZone ?? null,
    confidence: null,
    originalAddress: [loc.addressLine, loc.postalCode, loc.city, loc.country].filter(Boolean).join(', ') || null,
    normalizedAddress: null,
    lat: loc.lat ?? null,
    lng: loc.lng ?? null,
    gateLat: loc.gateLat ?? null,
    gateLng: loc.gateLng ?? null,
    gateOperationalOffsetM: null,
    doorToDoorVerified: false,
    approximateWarning: true,
    alternatives: [],
  };
}

export class TruckRoutingEngine {
  private readonly adapters = new Map<RoutingProviderId, RoutingProviderAdapter>();
  readonly executor: ProviderExecutor;
  readonly quota: QuotaTracker;
  readonly cache: RouteCacheStore;
  readonly trafficProvider: TrafficProvider;
  readonly weatherProvider: WeatherProvider;
  private primaryProvider: RoutingProviderId | null;
  private fallbackProvider: RoutingProviderId | null;

  constructor(options: {
    adapters?: RoutingProviderAdapter[];
    primaryProvider?: RoutingProviderId | null;
    fallbackProvider?: RoutingProviderId | null;
    executor?: ProviderExecutor;
    quota?: QuotaTracker;
    cache?: RouteCacheStore;
    trafficProvider?: TrafficProvider;
    weatherProvider?: WeatherProvider;
  } = {}) {
    for (const adapter of options.adapters ?? []) {
      this.adapters.set(adapter.providerId, adapter);
    }
    this.primaryProvider = options.primaryProvider ?? null;
    this.fallbackProvider = options.fallbackProvider ?? null;
    this.executor = options.executor ?? new ProviderExecutor();
    this.quota = options.quota ?? new QuotaTracker(500);
    this.cache = options.cache ?? new InMemoryRouteCache();
    this.trafficProvider = options.trafficProvider ?? new UnconfiguredTrafficProvider();
    this.weatherProvider = options.weatherProvider ?? new OpenMeteoWeatherAdapter();
  }

  registerAdapter(adapter: RoutingProviderAdapter): void {
    this.adapters.set(adapter.providerId, adapter);
  }

  getAdapter(id: RoutingProviderId): RoutingProviderAdapter | undefined {
    return this.adapters.get(id);
  }

  getStatus(): EngineStatus {
    const allIds: RoutingProviderId[] = ['HERE', 'PTV_LOGISTICS', 'CUSTOM', 'FIXTURE'];
    const providers = allIds.map(id => {
      const adapter = this.adapters.get(id);
      const capability: ProviderCapability = adapter
        ? adapter.getCapability()
        : { ...DEFAULT_PROVIDER_CAPABILITIES[id], configured: false };
      const health = this.executor.getHealth(id, capability.configured, capability.isSyntheticTestOnly);
      return { capability, health };
    });
    return {
      primaryProvider: this.primaryProvider,
      fallbackProvider: this.fallbackProvider,
      singleflightScope: this.executor.singleflightScope,
      trafficProviderConfigured: this.trafficProvider.providerId !== 'NONE',
      weatherProviderConfigured: this.weatherProvider.configured,
      providers,
      countryTollMatrix: COUNTRY_TOLL_COVERAGE_MATRIX,
    };
  }

  private resolveAdapterOrder(preferred?: RoutingProviderId, allowFallback = true): RoutingProviderAdapter[] {
    const order: RoutingProviderId[] = [];
    if (preferred) order.push(preferred);
    if (this.primaryProvider && !order.includes(this.primaryProvider)) order.push(this.primaryProvider);
    if (allowFallback && this.fallbackProvider && !order.includes(this.fallbackProvider)) order.push(this.fallbackProvider);
    return order
      .map(id => this.adapters.get(id))
      .filter((a): a is RoutingProviderAdapter => Boolean(a && a.getCapability().configured));
  }

  async geocodeLocation(
    request: GeocodeRequest,
    options: { tenantId: string; dailyBudget?: number; nowIso?: string; onBillableCall?: (r: BillingAttemptRecord) => void | Promise<void> },
  ): Promise<GeocodeResponse> {
    const nowIso = options.nowIso ?? new Date().toISOString();
    const dayUtc = nowIso.slice(0, 10);
    const adapters = this.resolveAdapterOrder(request.preferredProvider, true);

    if (adapters.length === 0) {
      return {
        status: 'PROVIDER_UNCONFIGURED',
        providerId: null,
        dataSourceKind: 'UNAVAILABLE',
        location: unverifiedLocationFromInput(request.location, nowIso),
        referenceId: null,
        warnings: ['NO_CONFIGURED_GEOCODING_PROVIDER'],
      };
    }

    const adapter = adapters[0];
    if (this.quota.getRemaining(options.tenantId, dayUtc, options.dailyBudget) < 1) {
      return {
        status: 'UNAVAILABLE',
        providerId: adapter.providerId,
        dataSourceKind: 'UNAVAILABLE',
        location: unverifiedLocationFromInput(request.location, nowIso),
        referenceId: null,
        warnings: ['QUOTA_EXCEEDED'],
      };
    }

    const sfKey = `geo:${adapter.providerId}:${JSON.stringify(request.location)}`;
    let res: AdapterGeocodeResult;
    try {
      res = await this.executor.coalesce(sfKey, () =>
        this.executor.executeWithResilience(
          adapter.providerId,
          signal => adapter.geocode(request.location, signal),
          {
            operation: 'GEOCODE',
            units: 1,
            beforeAttempt: rec =>
              this.quota.consume(options.tenantId, dayUtc, rec.units, options.dailyBudget, rec.operation, {
                isRetry: rec.isRetry,
                isFallback: rec.isFallback,
              }),
            onAttempt: async rec => {
              await options.onBillableCall?.(rec);
            },
          },
        ),
      );
    } catch (err) {
      if (err instanceof RoutingProviderError && err.code === 'QUOTA_EXCEEDED') {
        return {
          status: 'UNAVAILABLE',
          providerId: adapter.providerId,
          dataSourceKind: 'UNAVAILABLE',
          location: unverifiedLocationFromInput(request.location, nowIso),
          referenceId: null,
          warnings: ['QUOTA_EXCEEDED'],
        };
      }
      throw err;
    }

    const cap = adapter.getCapability();
    const dataSourceKind: DataSourceKind = cap.isSyntheticTestOnly ? 'FIXTURE_SYNTHETIC' : 'LIVE_PROVIDER';

    return {
      status: res.status,
      providerId: adapter.providerId,
      dataSourceKind,
      location: res.location,
      referenceId: null,
      warnings: res.warnings,
    };
  }

  private async resolveEndpoint(
    loc: RoutingLocationInput,
    adapter: RoutingProviderAdapter,
    nowIso: string,
    billingHook?: (rec: BillingAttemptRecord) => void | Promise<void>,
    isFallback = false,
    beforeAttemptHook?: (meta: {
      providerId: RoutingProviderId;
      operation: RoutingBillingOperation;
      units: number;
      isRetry: boolean;
      isFallback: boolean;
    }) => boolean | void | Promise<boolean | void>,
  ): Promise<{ resolved: ResolvedLocation; status: 'RESOLVED' | 'AMBIGUOUS' | 'APPROXIMATE' | 'UNAVAILABLE' }> {
    const r = await this.executor.executeWithResilience(
      adapter.providerId,
      signal => adapter.geocode(loc, signal),
      { operation: 'GEOCODE', units: 1, isFallback, beforeAttempt: beforeAttemptHook, onAttempt: billingHook },
    );
    return {
      resolved: {
        ...r.location,
        updatedAt: r.location.updatedAt ?? nowIso,
      },
      status: r.status,
    };
  }

  private buildLegFromRaw(params: {
    legId: string;
    legKind: RouteLeg['legKind'];
    sequence: number;
    origin: ResolvedLocation;
    destination: ResolvedLocation;
    payloadKg: number;
    profile: TruckRouteProfile;
    departureAtIso: string;
    dwellMinutes: number;
    raw: AdapterRawRouteAlternative;
    providerId: RoutingProviderId;
    providerVersion: string;
    dataSourceKind: DataSourceKind;
    provenanceEvidence?: RouteLeg['provenanceEvidence'];
    capability: ProviderCapability;
    targetCurrency: RouteCalculateRequest['currency'];
    day: string;
    finance: RoutingFinanceContext | null;
    existingVignettes: RouteCalculateRequest['existingVignettes'];
  }): RouteLeg {
    const {
      legId,
      legKind,
      sequence,
      origin,
      destination,
      payloadKg,
      profile,
      departureAtIso,
      dwellMinutes,
      raw,
      providerId,
      providerVersion,
      dataSourceKind,
      capability,
      targetCurrency,
      day,
      finance,
      existingVignettes,
    } = params;

    const totalRawDist = Math.max(1, raw.segments.reduce((s, r) => s + r.distanceKm, 0));
    let runningKm = 0;
    let runningMins = 0;

    const segments: RouteSegment[] = raw.segments.map((seg, idx) => {
      const ratioStart = runningKm / totalRawDist;
      runningKm += seg.distanceKm;
      const ratioEnd = runningKm / totalRawDist;
      const startCoord = interpolateGeometryCoordAtRatio(raw.geometry, ratioStart);
      const endCoord = interpolateGeometryCoordAtRatio(raw.geometry, ratioEnd);
      const bearingDeg = computeForwardBearingDeg(startCoord, endCoord);
      const localTimeZone = countryToDefaultTimeZone(seg.countryCode);

      const entryAtUtc = addMinutesIso(departureAtIso, runningMins);
      const segWait = seg.borderWaitMinutes ?? 0;
      const segDuration = seg.drivingMinutes + segWait;
      runningMins += segDuration;
      const exitAtUtc = addMinutesIso(departureAtIso, runningMins);
      const trafficIncluded = seg.trafficDelayIncludedInEta ? seg.trafficDelayMinutesIncluded : 0;
      const isFerry = seg.roadClass === 'FERRY' || seg.roadClass === 'RAIL';

      return {
        segmentId: seg.segmentId || `${legId}-seg-${idx}`,
        sequence: seg.sequence ?? idx,
        countryCode: seg.countryCode.toUpperCase(),
        roadName: seg.roadName,
        roadClass: seg.roadClass,
        isTollRoad: seg.isTollRoad,
        distanceKm: seg.distanceKm,
        drivingMinutes: seg.drivingMinutes,
        estimatedArrivalAt: exitAtUtc,
        entryAtUtc,
        exitAtUtc,
        localTimeZone,
        localEntryIso: formatLocalIsoInTimeZone(entryAtUtc, localTimeZone),
        localExitIso: formatLocalIsoInTimeZone(exitAtUtc, localTimeZone),
        bearingDeg,
        startCoord,
        endCoord,
        payloadKg,
        grossWeightKg: profile.actualTotalCombinationKg,
        durationBreakdown: {
          drivingMinutes: seg.drivingMinutes,
          trafficDelayMinutes: trafficIncluded,
          waitMinutes: segWait,
          loadingMinutes: 0,
          unloadingMinutes: 0,
          workingMinutes: seg.drivingMinutes + segWait,
          breakMinutes: 0,
          restMinutes: 0,
          ferryMinutes: isFerry ? seg.drivingMinutes : 0,
          calendarDurationMinutes: segDuration,
        },
        trafficDelayIncludedInEta: seg.trafficDelayIncludedInEta,
        trafficDelayMinutesIncluded: seg.trafficDelayMinutesIncluded,
        trafficDelaySource: raw.warnings.includes('IBB_HISTORICAL_CELL_ESTIMATE')
          ? 'HISTORICAL_PROFILE' : seg.trafficDelayIncludedInEta ? 'PROVIDER_ETA_INCLUDED' : 'NONE',
        elevationGainM: seg.elevationGainM,
        averageGradePct: seg.averageGradePct,
        weatherSampleAtIso: entryAtUtc,
        weatherCondition: null,
        windSpeedKmh: null,
        windDirectionDeg: null,
        weatherSample: null,
        borderWaitMinutes: seg.borderWaitMinutes,
        tollCalculatedAtUtc: entryAtUtc,
        riskFlags: [],
      };
    });

    const borderMins = segments.reduce((s, seg) => s + (seg.borderWaitMinutes ?? 0), 0);
    const calendarDurationMinutes = raw.drivingMinutes + dwellMinutes + borderMins;
    const arrivalAt = addMinutesIso(departureAtIso, calendarDurationMinutes);
    const depTz = countryToDefaultTimeZone(origin.countryCode ?? segments[0]?.countryCode);
    const arrTz = countryToDefaultTimeZone(destination.countryCode ?? segments[segments.length - 1]?.countryCode);

    const tollSummary = evaluateTolls({
      rawEvents: raw.tollEvents,
      countryStats: raw.countryStats,
      targetCurrency,
      day,
      exchange: finance?.exchange ?? [],
      existingVignettes,
      providerCapability: capability,
      unresolvedWarnings: raw.warnings,
    });

    const restrictions = evaluateRouteRestrictions({
      profile,
      providerCapability: capability,
      providerSignals: raw.restrictionSignals,
      providerCheckedDimensions: raw.checkedDimensions,
    });

    const countryBreakdown = tollSummary.countryTotals.map(ct => {
      const segMins = segments
        .filter(s => s.countryCode === ct.countryCode)
        .reduce((sum, s) => sum + s.drivingMinutes, 0);
      return {
        countryCode: ct.countryCode,
        distanceKm: ct.distanceKm,
        drivingMinutes: segMins > 0 ? segMins : Math.round((ct.distanceKm / Math.max(1, raw.distanceKm)) * raw.drivingMinutes),
        tollAmount: ct.coverageStatus === 'VERIFIED_PRICED' || ct.coverageStatus === 'VERIFIED_FREE_ROAD' ? ct.knownAmount : null,
        currency: ct.currency,
        coverageStatus: ct.coverageStatus,
      };
    });

    return {
      legId,
      legKind,
      sequence,
      origin,
      destination,
      payloadKg,
      isLoaded: payloadKg > 0,
      vehicleProfileHash: profile.profileVersionHash,
      distanceKm: raw.distanceKm,
      drivingMinutes: raw.drivingMinutes,
      calendarDurationMinutes,
      departureAt: departureAtIso,
      arrivalAt,
      localDepartureIso: formatLocalIsoInTimeZone(departureAtIso, depTz),
      localArrivalIso: formatLocalIsoInTimeZone(arrivalAt, arrTz),
      departureTimeZone: depTz,
      arrivalTimeZone: arrTz,
      durationBreakdown: sumSegmentBreakdowns(segments),
      driverRestIncluded: false,
      deliveryFeasibilityStatus: 'UNVERIFIED_DRIVER_REST_NOT_CALCULATED',
      geometry: raw.geometry,
      geometryFingerprint: computeGeometryFingerprint(raw.geometry),
      countryBreakdown,
      segments,
      tollSummary,
      restrictions,
      providerId,
      providerVersion,
      dataSourceKind,
      ...(params.provenanceEvidence ? { provenanceEvidence: params.provenanceEvidence } : {}),
    };
  }

  /**
   * Bounded deterministic recalculation loop (default max 3 iterations):
   * 1. Traffic evaluation (respecting provider ETA inclusion + future-departure guard)
   * 2. Border/terminal/loading/unloading wait evaluation
   * 3. EU 561/2006 / AETR driver hours & mandatory break/rest placement
   * 4. ETA timeline propagation -> adaptive batch weather/wind lookup at segment ETAs
   * 5. Time-dependent toll re-evaluation when crossing ETAs cross transition/night/vignette windows
   * Stops as soon as max segment ETA shift < 10 minutes AND neither weather hour nor toll regime changed.
   */
  private async evaluateAlternativeDynamicTimeline(params: {
    builtLegs: RouteLeg[];
    liveCtx?: LiveDynamicContext | null;
    request: RouteCalculateRequest;
    capability: ProviderCapability;
    departureIso: string;
    nowIso: string;
    dayUtc: string;
    finance: RoutingFinanceContext | null;
    vehicleProfile: TruckRouteProfile;
    tenantId: string;
    dailyBudget?: number;
    billingBreakdown: RoutingBillingBreakdown;
    onBillableCall?: (rec: BillingAttemptRecord) => void | Promise<void>;
  }): Promise<{
    legs: RouteLeg[];
    liveTraffic?: { istShare: ReturnType<typeof computeIstanbulRouteShare>; trafficEval: ReturnType<typeof evaluateTurkishTrafficDelay> };
    combinedToll: TollSummary;
    trafficSummary: TrafficSummary;
    weatherSummary: WeatherSummary;
    driverCompliance: DriverComplianceSummary;
    waitEventsSummary: ReturnType<typeof evaluateOperationalWaitEvents>;
    recalculationReport: RecalculationLoopReport;
    timeDependentTollReevaluated: boolean;
  }> {
    const {
      builtLegs,
      request,
      capability,
      departureIso,
      nowIso,
      dayUtc,
      finance,
      vehicleProfile,
      tenantId,
      dailyBudget,
      billingBreakdown,
      onBillableCall,
    } = params;

    const maxIterations = Math.min(5, Math.max(1, request.maxRecalculationIterations ?? 3));
    let workingLegs: RouteLeg[] = builtLegs.map(l => ({
      ...l,
      segments: l.segments.map(s => ({ ...s })),
    }));

    let combinedToll = combineLegTolls({
      legs: workingLegs,
      targetCurrency: request.currency,
      day: dayUtc,
      finance,
      existingVignettes: request.existingVignettes,
      providerCapability: capability,
    });

    const fallbackTraffic = await new UnconfiguredTrafficProvider().getTrafficForSegments({
      segments: [],
      nowUtc: nowIso,
      quoteAsOfUtc: request.quoteAsOfUtc,
    });
    const initialTraffic: TrafficSummary = {
      coverageStatus: 'UNAVAILABLE',
      mode: 'UNAVAILABLE',
      totalDelayMinutes: null,
      includedInProviderEta: false,
      additionalDelayMinutes: null,
      incidents: [],
      provenance: fallbackTraffic.provenance,
    };

    let trafficSummary = initialTraffic;
    let liveTraffic;
    const unconfiguredWxProvider = new OpenMeteoWeatherAdapter();
    let weatherSummary: WeatherSummary = {
      coverageStatus: 'UNAVAILABLE',
      providerId: this.weatherProvider.configured ? this.weatherProvider.providerId : unconfiguredWxProvider.providerId,
      sampleCount: 0,
      batchQueryCount: 0,
      horizonLimitHours: this.weatherProvider.horizonLimitHours,
      maxHeadwindKmh: null,
      minTemperatureC: null,
      maxPrecipitationMmPerHr: null,
      icingRiskDetected: false,
      samples: [],
      provenance: {
        source: this.weatherProvider.configured ? this.weatherProvider.providerId : 'OPEN_METEO',
        sourceVersion: null,
        retrievedAt: nowIso,
        validFrom: null,
        validTo: null,
        forecastIssuedAt: null,
        forecastValidAt: null,
        confidence: 'UNAVAILABLE',
        coverage: 'UNAVAILABLE',
        valueKind: 'MISSING',
        assumption: 'Weather disabled or provider unconfigured.',
        modelVersion: null,
      },
    };

    let waitEventsSummary = evaluateOperationalWaitEvents({
      segments: workingLegs.flatMap(l => l.segments),
      userWaitInputs: request.waitEvents ?? [],
      nowUtc: nowIso,
    });

    let driverSim = simulateDriverHours({
      departureAtUtc: departureIso,
      promisedDeliveryAtUtc: request.promisedDeliveryAt,
      driverState: request.driverState,
      segments: workingLegs.flatMap(l =>
        l.segments.map(s => ({
          segmentId: s.segmentId,
          countryCode: s.countryCode,
          drivingMinutes: s.drivingMinutes,
          trafficDelayMinutes: s.trafficDelayIncludedInEta ? s.trafficDelayMinutesIncluded : 0,
          waitMinutes: s.borderWaitMinutes ?? 0,
        })),
      ),
      waitEvents: waitEventsSummary.events,
    });

    let prevSegmentEtas = new Map<string, string>();
    let prevWeatherHoursKey = '';
    const buildDriverScheduleKey = (sim: typeof driverSim) =>
      `${sim.summary.complianceStatus}|${sim.summary.totalBreakMinutes}|${sim.summary.totalDailyRestMinutes}|${sim.summary.totalWeeklyRestMinutes}|${sim.summary.scheduledEvents.map(e => `${e.kind}@${e.atSegmentId ?? ''}:${e.durationMinutes}`).join(',')}`;
    const buildForecastBoundaryKey = (wx: WeatherSummary) =>
      `${wx.coverageStatus}|${wx.samples.map(s => `${s.segmentId}:${s.horizonExceeded ? 1 : 0}:${s.forecastValidAt ? s.forecastValidAt.slice(0, 13) : 'NULL'}`).join(',')}`;
    const SUNDAY_BAN_COUNTRIES = new Set(['DE', 'AT', 'FR', 'IT', 'PL', 'HU', 'CZ', 'SK', 'SI', 'HR', 'CH']);
    const DYNAMIC_ISSUE_CODES = new Set([
      'AT_NIGHT_HGV_RESTRICTION_WINDOW',
      'EU_SUNDAY_HGV_BAN_WINDOW',
      'TRAFFIC_INCIDENT_CLOSURE',
    ]);
    const evaluateDynamicRestrictions = (legsToCheck: RouteLeg[], traffic: TrafficSummary): { legs: RouteLeg[]; key: string } => {
      const hgvKg = vehicleProfile.actualTotalCombinationKg ?? 40000;
      const segKeys: string[] = [];
      const updatedLegs = legsToCheck.map(leg => {
        const baseViolations = leg.restrictions.violations.filter(v => !DYNAMIC_ISSUE_CODES.has(v.code));
        const baseWarnings = leg.restrictions.warnings.filter(w => !DYNAMIC_ISSUE_CODES.has(w.code));
        const dynWarnings: RouteRestrictions['warnings'] = [...baseWarnings];
        const dynViolations: RouteRestrictions['violations'] = [...baseViolations];

        for (const seg of leg.segments) {
          const entryIso = seg.entryAtUtc ?? seg.estimatedArrivalAt;
          const tz = seg.localTimeZone ?? countryToDefaultTimeZone(seg.countryCode);
          const { localHour, dayOfWeek } = getLocalHourAndDayOfWeek(entryIso, tz);
          const isAtNight = seg.countryCode === 'AT' && hgvKg > 7500 && (localHour >= 22 || localHour < 5);
          const isSunBan = SUNDAY_BAN_COUNTRIES.has(seg.countryCode) && hgvKg > 7500 && dayOfWeek === 0 && localHour < 22;

          if (isAtNight) {
            dynWarnings.push({
              code: 'AT_NIGHT_HGV_RESTRICTION_WINDOW',
              dimension: 'TIME_BAN',
              severity: 'WARNING',
              countryCode: 'AT',
              segmentId: seg.segmentId,
              limitValue: '22:00-05:00 local',
              vehicleValue: `${hgvKg} kg`,
              message: 'Austria night HGV restriction window (22:00-05:00 local).',
            });
          }
          if (isSunBan) {
            dynWarnings.push({
              code: 'EU_SUNDAY_HGV_BAN_WINDOW',
              dimension: 'TIME_BAN',
              severity: 'WARNING',
              countryCode: seg.countryCode,
              segmentId: seg.segmentId,
              limitValue: 'Sun 00:00-22:00 local',
              vehicleValue: `${hgvKg} kg`,
              message: `Sunday/holiday HGV driving ban window active in ${seg.countryCode}.`,
            });
          }

          const entryMs = Date.parse(entryIso);
          const exitMs = Date.parse(seg.exitAtUtc ?? seg.estimatedArrivalAt);
          const activeClosures = traffic.incidents.filter(inc => {
            if (inc.kind !== 'CLOSURE' && inc.kind !== 'SEASONAL_RESTRICTION') return false;
            if (inc.segmentId && inc.segmentId !== seg.segmentId) return false;
            const fromMs = inc.validFrom ? Date.parse(inc.validFrom) : -Infinity;
            const toMs = inc.validTo ? Date.parse(inc.validTo) : Infinity;
            return Number.isFinite(entryMs) && Number.isFinite(exitMs) && exitMs >= fromMs && entryMs <= toMs;
          });
          for (const inc of activeClosures) {
            dynWarnings.push({
              code: 'TRAFFIC_INCIDENT_CLOSURE',
              dimension: inc.kind === 'SEASONAL_RESTRICTION' ? 'SEASONAL' : 'TEMPORARY_CLOSURE',
              severity: 'WARNING',
              countryCode: seg.countryCode,
              segmentId: seg.segmentId,
              limitValue: inc.validTo ?? null,
              vehicleValue: null,
              message: inc.description,
            });
          }
          segKeys.push(`${seg.segmentId}:${isAtNight ? 1 : 0}:${isSunBan ? 1 : 0}:${activeClosures.map(c => c.incidentId).sort().join(',')}`);
        }

        const hasTimeBanWarn = dynWarnings.some(w => w.dimension === 'TIME_BAN');
        const hasTimeBanViol = dynViolations.some(v => v.dimension === 'TIME_BAN');
        const hasTempClosureWarn = dynWarnings.some(w => w.dimension === 'TEMPORARY_CLOSURE');
        const hasSeasonalWarn = dynWarnings.some(w => w.dimension === 'SEASONAL');
        const timeDependentBan: RouteRestrictions['timeDependentBan'] = hasTimeBanViol
          ? 'VIOLATION'
          : hasTimeBanWarn
            ? 'WARNING'
            : leg.restrictions.timeDependentBan === 'WARNING' && !hasTimeBanWarn
              ? (capability.vehicleRestrictions ? 'CHECKED_CLEAR' : 'NOT_CHECKED_PROVIDER_UNSUPPORTED')
              : leg.restrictions.timeDependentBan;
        const temporaryClosure: RouteRestrictions['temporaryClosure'] = hasTempClosureWarn
          ? 'WARNING'
          : leg.restrictions.temporaryClosure;
        const seasonalRestriction: RouteRestrictions['seasonalRestriction'] = hasSeasonalWarn
          ? 'WARNING'
          : leg.restrictions.seasonalRestriction;

        const nextRestrictions: RouteRestrictions = {
          ...leg.restrictions,
          timeDependentBan,
          temporaryClosure,
          seasonalRestriction,
          violations: dynViolations,
          warnings: dynWarnings,
          legalClearanceConfirmed:
            leg.restrictions.vehicleRestrictionsChecked
            && leg.restrictions.unknownDimensions.length === 0
            && dynViolations.length === 0
            && dynWarnings.length === 0,
        };
        return { ...leg, restrictions: nextRestrictions };
      });

      const legKey = updatedLegs
        .map(l => `${l.legId}:${l.restrictions.timeDependentBan}:${l.restrictions.temporaryClosure}:${l.restrictions.seasonalRestriction}:${l.restrictions.warnings.map(w => w.code).sort().join(',')}`)
        .join('|');
      return { legs: updatedLegs, key: `${legKey}##${segKeys.join('|')}` };
    };

    let prevDriverScheduleKey = buildDriverScheduleKey(driverSim);
    let prevForecastBoundaryKey = buildForecastBoundaryKey(weatherSummary);
    let prevRestrictionBoundaryKey = evaluateDynamicRestrictions(workingLegs, trafficSummary).key;
    let iterationsRun = 0;
    let converged = false;
    let convergenceReason = 'SINGLE_PASS_SUFFICIENT';
    let lastShiftMinutes = 0;
    let triggeredWeatherRefresh = false;
    let triggeredTollReevaluation = false;
    const uncertaintyNotes: string[] = [];

    for (let iter = 1; iter <= maxIterations; iter += 1) {
      iterationsRun = iter;
      trafficSummary = initialTraffic;
      const flatSegs = workingLegs.flatMap(l => l.segments);

      // 1) Traffic assessment (only on iter === 1 unless ETA hour shifts significantly)
      const segTrafficDelayMap = new Map<string, { addl: number; incDelay: number; source: RouteSegment['trafficDelaySource']; cov: 'FULL' | 'PARTIAL' | 'UNAVAILABLE' }>();
      if (request.includeTraffic !== false && this.trafficProvider.providerId !== 'NONE') {
        const trafficRes = await this.trafficProvider.getTrafficForSegments({
          segments: flatSegs.map(s => ({
            segmentId: s.segmentId,
            countryCode: s.countryCode,
            roadClass: s.roadClass,
            distanceKm: s.distanceKm,
            drivingMinutes: s.drivingMinutes,
            entryAtUtc: s.entryAtUtc ?? s.estimatedArrivalAt,
            localTimeZone: s.localTimeZone ?? countryToDefaultTimeZone(s.countryCode),
            trafficDelayIncludedInEta: s.trafficDelayIncludedInEta,
            trafficDelayMinutesIncluded: s.trafficDelayMinutesIncluded,
          })),
          nowUtc: nowIso,
          quoteAsOfUtc: request.quoteAsOfUtc,
        });
        if (iter === 1) {
          addOperationToBreakdown(billingBreakdown, 'TRAFFIC', 1);
        }
        const resById = new Map(trafficRes.segmentResults.map(r => [r.segmentId, r]));
        for (const s of flatSegs) {
          const r = resById.get(s.segmentId);
          segTrafficDelayMap.set(s.segmentId, {
            addl: s.trafficDelayIncludedInEta ? 0 : (r?.additionalDelayMinutes ?? 0),
            incDelay: s.trafficDelayIncludedInEta ? s.trafficDelayMinutesIncluded : 0,
            source: s.trafficDelayIncludedInEta
              ? 'PROVIDER_ETA_INCLUDED'
              : trafficRes.mode === 'LIVE_AND_HISTORICAL'
                ? 'EXTERNAL_TRAFFIC_OVERLAY'
                : trafficRes.mode === 'HISTORICAL_ONLY' || trafficRes.mode === 'LIVE_IGNORED_FUTURE_DEPARTURE'
                  ? 'HISTORICAL_PROFILE'
                  : 'NONE',
            cov: r?.coverageStatus ?? 'UNAVAILABLE',
          });
        }
        trafficSummary = evaluateRouteTrafficSummary({ segments: flatSegs, providerResult: trafficRes });
      }

      if (flatSegs.some(s => s.trafficDelaySource === 'HISTORICAL_PROFILE' && s.trafficDelayIncludedInEta)
        && this.trafficProvider.providerId === 'NONE') {
        trafficSummary = { ...trafficSummary, coverageStatus: 'PARTIAL', mode: 'HISTORICAL_ONLY',
          includedInProviderEta: true, totalDelayMinutes: flatSegs.reduce((sum, s) => sum + s.trafficDelayMinutesIncluded, 0),
          provenance: { ...fallbackTraffic.provenance, source: 'IBB', coverage: 'PARTIAL', confidence: 'LOW',
            valueKind: 'ESTIMATED', assumption: 'Historical road cell estimates, no direction or vehicle classification' } };
      }

      // Apply the scoped delay once per iteration, before computing waits, rest and time-dependent costs.
      const liveCtx = params.liveCtx;
      if (liveCtx) {
        const combinedGeom = builtLegs.flatMap(l => l.geometry);
        const totalDistanceKm = Number(builtLegs.reduce((sum, leg) => sum + leg.distanceKm, 0).toFixed(2));
        const totalDrivingMinutes = flatSegs.reduce((sum, seg) => sum + seg.drivingMinutes, 0);
        const nowMs = Date.parse(nowIso);
        const istShare = computeIstanbulRouteShare(combinedGeom, totalDistanceKm, totalDrivingMinutes);
        const depMs = Date.parse(departureIso);
        const departureHoursAhead = Number.isFinite(depMs) ? Math.max(0, (depMs - nowMs) / 3_600_000) : 0;
        const localIso = formatLocalIsoInTimeZone(departureIso, 'Europe/Istanbul');
        const localHour = Number(localIso.slice(11, 13));
        const depDay = new Date(Number.isFinite(depMs) ? depMs : nowMs).getUTCDay();
        const isWeekend = depDay === 0 || depDay === 6;
        const ibbObsMs = liveCtx.ibbObservedAtIso ? Date.parse(liveCtx.ibbObservedAtIso) : NaN;
        const liveIndexAgeMinutes = Number.isFinite(ibbObsMs) && ibbObsMs <= nowMs ? (nowMs - ibbObsMs) / 60_000 : null;

        const embedded = flatSegs.some(s => s.trafficDelayIncludedInEta);
        const alreadyEmbeddedInEta = trafficSummary.includedInProviderEta || embedded;
        if (embedded && !trafficSummary.includedInProviderEta) {
          const minutes = flatSegs.reduce((sum, s) => sum + (s.trafficDelayIncludedInEta ? s.trafficDelayMinutesIncluded : 0), 0);
          trafficSummary = { ...trafficSummary, includedInProviderEta: true,
            totalDelayMinutes: Math.max(trafficSummary.totalDelayMinutes ?? 0, minutes), additionalDelayMinutes: 0 };
        }
        // Segment endpoints can both lie outside Istanbul on a through route.
        // In that case use the first Turkish segment of the affected leg.
        const affected = istShare.touchesIstanbul ? workingLegs.find(leg =>
          computeIstanbulRouteShare(leg.geometry, leg.distanceKm, leg.drivingMinutes).touchesIstanbul) : undefined;
        const localSegments = affected?.segments.filter(s => s.countryCode === 'TR' && s.drivingMinutes > 0);
        const first = localSegments?.find(s => s.startCoord && s.endCoord &&
          computeIstanbulRouteShare([s.startCoord, s.endCoord], s.distanceKm, s.drivingMinutes).touchesIstanbul)
          ?? localSegments?.[0];
        const trafficEval = evaluateTurkishTrafficDelay({
          baseDrivingMinutes: request.includeTraffic === false ? 0 : totalDrivingMinutes,
          scopedDrivingMinutes: istShare.istanbulEstimatedMinutes,
          alreadyEmbeddedInEta,
          liveTrafficIndex: first && liveIndexAgeMinutes !== null ? (liveCtx.ibbLiveTrafficIndex ?? null) : null,
          liveIndexAgeMinutes,
          localHour,
          isWeekend,
          departureHoursAhead,
        });

        liveTraffic = { istShare, trafficEval };
        if (first && !trafficEval.doubleCountPrevented && trafficEval.speedBasis === 'CITYWIDE_INDEX_PROXY' && trafficEval.additionalDelayMinutes > 0) {
          const extra = trafficEval.additionalDelayMinutes;
          const prior = segTrafficDelayMap.get(first.segmentId);
          segTrafficDelayMap.set(first.segmentId, { addl: (prior?.addl ?? 0) + extra,
            incDelay: 0, source: 'EXTERNAL_TRAFFIC_OVERLAY', cov: 'PARTIAL' });
          trafficSummary = {
            ...trafficSummary, coverageStatus: trafficSummary.coverageStatus === 'UNAVAILABLE' ? 'PARTIAL' : trafficSummary.coverageStatus,
            mode: 'LIVE_AND_HISTORICAL', totalDelayMinutes: (trafficSummary.totalDelayMinutes ?? 0) + extra,
            additionalDelayMinutes: (trafficSummary.additionalDelayMinutes ?? 0) + extra,
          };
        }
      }

      // 2) Wait events (borders, customs, terminal, loading/unloading)
      waitEventsSummary = evaluateOperationalWaitEvents({
        segments: flatSegs,
        userWaitInputs: request.waitEvents ?? [],
        nowUtc: nowIso,
      });

      // 3) Driver driving & rest simulation
      const applyRestsToCalendar = Boolean(request.driverState) || Boolean(request.promisedDeliveryAt);
      driverSim = simulateDriverHours({
        departureAtUtc: departureIso,
        promisedDeliveryAtUtc: request.promisedDeliveryAt,
        driverState: request.driverState,
        segments: flatSegs.map(s => {
          const td = segTrafficDelayMap.get(s.segmentId);
          const waitM =
            (waitEventsSummary.perSegmentWaitMinutes.get(s.segmentId) ?? s.borderWaitMinutes ?? 0)
            + (waitEventsSummary.perSegmentLoadingMinutes.get(s.segmentId) ?? 0)
            + (waitEventsSummary.perSegmentUnloadingMinutes.get(s.segmentId) ?? 0);
          return {
            segmentId: s.segmentId,
            countryCode: s.countryCode,
            drivingMinutes: s.drivingMinutes,
            // Provider-embedded delay is already included in the segment driving time.
            trafficDelayMinutes: td?.addl ?? 0,
            waitMinutes: waitM,
          };
        }),
        waitEvents: waitEventsSummary.events,
      });

      const restMap = new Map(driverSim.perSegment.map(p => [p.segmentId, p]));

      // 4) Re-propagate timeline across legs & segments
      let cursorIso = departureIso;
      const nextSegmentEtas = new Map<string, string>();
      let maxShiftMin = 0;

      workingLegs = workingLegs.map(leg => {
        const legStartIso = cursorIso;
        const nextSegs: RouteSegment[] = leg.segments.map(seg => {
          const td = segTrafficDelayMap.get(seg.segmentId);
          const addlTraffic = td?.addl ?? 0;
          const incTraffic = td?.incDelay ?? (seg.trafficDelayIncludedInEta ? seg.trafficDelayMinutesIncluded : 0);
          const waitMin = waitEventsSummary.perSegmentWaitMinutes.get(seg.segmentId) ?? seg.borderWaitMinutes ?? 0;
          const loadMin = waitEventsSummary.perSegmentLoadingMinutes.get(seg.segmentId) ?? 0;
          const unloadMin = waitEventsSummary.perSegmentUnloadingMinutes.get(seg.segmentId) ?? 0;
          const restAlloc = applyRestsToCalendar ? restMap.get(seg.segmentId) : undefined;
          const brkMin = restAlloc?.breakMinutes ?? 0;
          const rstMin = restAlloc?.restMinutes ?? 0;
          const isFerry = seg.roadClass === 'FERRY' || seg.roadClass === 'RAIL';

          const segEntryUtc = cursorIso;
          const totalSegCal = seg.drivingMinutes + addlTraffic + waitMin + loadMin + unloadMin + brkMin + rstMin;
          const segExitUtc = addMinutesIso(segEntryUtc, totalSegCal);
          cursorIso = segExitUtc;

          const prevEta = prevSegmentEtas.get(seg.segmentId);
          if (prevEta) {
            const diffMin = Math.abs((Date.parse(segEntryUtc) - Date.parse(prevEta)) / 60_000);
            if (diffMin > maxShiftMin) maxShiftMin = diffMin;
          }
          nextSegmentEtas.set(seg.segmentId, segEntryUtc);

          const tz = seg.localTimeZone ?? countryToDefaultTimeZone(seg.countryCode);
          const riskFlags = new Set<SegmentRiskFlag>();
          if (seg.averageGradePct !== null && Math.abs(seg.averageGradePct) >= 3.5) riskFlags.add('STEEP_GRADE');
          if (addlTraffic + incTraffic >= 25) riskFlags.add('SEVERE_TRAFFIC');
          if (waitMin >= 45) riskFlags.add('BORDER_WAIT');
          if (rstMin > 0) riskFlags.add('DRIVER_REST_REQUIRED');

          return {
            ...seg,
            entryAtUtc: segEntryUtc,
            exitAtUtc: segExitUtc,
            estimatedArrivalAt: segExitUtc,
            localTimeZone: tz,
            localEntryIso: formatLocalIsoInTimeZone(segEntryUtc, tz),
            localExitIso: formatLocalIsoInTimeZone(segExitUtc, tz),
            trafficDelaySource: td?.source ?? seg.trafficDelaySource,
            trafficCoverageStatus: td?.cov ?? 'UNAVAILABLE',
            weatherSampleAtIso: segEntryUtc,
            tollCalculatedAtUtc: segEntryUtc,
            durationBreakdown: {
              drivingMinutes: seg.drivingMinutes,
              trafficDelayMinutes: addlTraffic + incTraffic,
              waitMinutes: waitMin,
              loadingMinutes: loadMin,
              unloadingMinutes: unloadMin,
              workingMinutes: seg.drivingMinutes + addlTraffic + waitMin + loadMin + unloadMin,
              breakMinutes: brkMin,
              restMinutes: rstMin,
              ferryMinutes: isFerry ? seg.drivingMinutes : 0,
              calendarDurationMinutes: totalSegCal,
            },
            riskFlags: Array.from(riskFlags),
          };
        });

        const legBreakdown = sumSegmentBreakdowns(nextSegs);
        const depTz = countryToDefaultTimeZone(leg.origin.countryCode ?? nextSegs[0]?.countryCode);
        const arrTz = countryToDefaultTimeZone(leg.destination.countryCode ?? nextSegs[nextSegs.length - 1]?.countryCode);
        const legArrivalAt = nextSegs.length > 0 ? cursorIso : leg.arrivalAt;

        const legDriverRestIncluded = driverSim.summary.historyKnown;
        const legFeasibility: RouteLeg['deliveryFeasibilityStatus'] = !request.driverState
          ? 'UNVERIFIED_DRIVER_REST_NOT_CALCULATED'
          : !driverSim.summary.historyKnown
            ? 'UNVERIFIED_MISSING_DRIVER_HISTORY'
            : driverSim.summary.deliveryWindow.status === 'MEETS_WINDOW'
              ? 'MEETS_WINDOW_VERIFIED'
              : driverSim.summary.deliveryWindow.status === 'MISSES_WINDOW'
                ? 'MISSES_WINDOW_VERIFIED'
                : 'NO_WINDOW_SPECIFIED_VERIFIED';

        return {
          ...leg,
          departureAt: legStartIso,
          arrivalAt: legArrivalAt,
          calendarDurationMinutes: nextSegs.length > 0 ? legBreakdown.calendarDurationMinutes : leg.calendarDurationMinutes,
          localDepartureIso: formatLocalIsoInTimeZone(legStartIso, depTz),
          localArrivalIso: formatLocalIsoInTimeZone(legArrivalAt, arrTz),
          durationBreakdown: nextSegs.length > 0 ? legBreakdown : leg.durationBreakdown,
          driverRestIncluded: legDriverRestIncluded,
          deliveryFeasibilityStatus: legFeasibility,
          segments: nextSegs,
        };
      });

      // 5) Weather sampling & matching at CURRENT segment ETAs (re-fetch when hour bucket OR forecast horizon validity shifts!)
      const sampleSpecs = buildAdaptiveWeatherSamplePoints(workingLegs);
      const nextWeatherHoursKey = sampleSpecs.map(sp => `${sp.segmentId}@${sp.etaUtc.slice(0, 13)}`).join('|');
      const wxHorizonLimitMs = this.weatherProvider.horizonLimitHours * 3600_000;
      const wxIssuedMs = Date.parse(request.quoteAsOfUtc ?? nowIso);
      const forecastHorizonCrossed =
        iter > 1
        && sampleSpecs.some(sp => {
          const prevSample = weatherSummary.samples.find(s => s.segmentId === sp.segmentId);
          if (!prevSample) return false;
          const nowExceeded = Date.parse(sp.etaUtc) - wxIssuedMs > wxHorizonLimitMs;
          return nowExceeded !== prevSample.horizonExceeded;
        });
      let weatherChanged = false;

      if (request.includeWeather !== false && this.weatherProvider.configured && sampleSpecs.length > 0) {
        if (iter === 1 || nextWeatherHoursKey !== prevWeatherHoursKey || forecastHorizonCrossed) {
          if (iter > 1) triggeredWeatherRefresh = true;
          if (this.quota.getRemaining(tenantId, dayUtc, dailyBudget) < 1) {
            throw new RoutingProviderError('QUOTA_EXCEEDED', 'CUSTOM', 'Daily routing quota exhausted before WEATHER_BATCH attempt', false, 429);
          }
          const batch = await this.weatherProvider.getBatchForecast(sampleSpecs, {
            nowUtc: nowIso,
            quoteAsOfUtc: request.quoteAsOfUtc,
          });
          if (batch.batchQueryCount > 0) {
            addOperationToBreakdown(billingBreakdown, 'WEATHER_BATCH', batch.batchQueryCount);
            this.quota.consume(tenantId, dayUtc, batch.batchQueryCount, dailyBudget, 'WEATHER_BATCH');
            await onBillableCall?.({
              providerId: 'CUSTOM',
              operation: 'WEATHER_BATCH',
              units: batch.batchQueryCount,
              isRetry: false,
              isFallback: false,
              status: 'OK',
              latencyMs: 1,
            });
          }

          const rawSampleBySeg = new Map<string, SegmentWeatherSample>();
          for (const smp of batch.samples) {
            rawSampleBySeg.set(smp.segmentId, smp);
          }

          // Map nearest preceding sample onto every segment of each leg and align wind vector to THAT segment's bearing!
          const enrichedSamples: SegmentWeatherSample[] = [];
          workingLegs = workingLegs.map(leg => {
            let lastValidSample: SegmentWeatherSample | null = null;
            const segsWithWx = leg.segments.map(seg => {
              const direct = rawSampleBySeg.get(seg.segmentId);
              if (direct) lastValidSample = direct;
              const baseSmp = direct ?? lastValidSample;
              if (!baseSmp) return seg;

              const { headwindKmh, crosswindKmh } = computeHeadwindAndCrosswind({
                windSpeedKmh: baseSmp.windSpeedKmh,
                windFromDeg: baseSmp.windFromDeg,
                segmentBearingDeg: seg.bearingDeg ?? null,
              });
              const segWx: SegmentWeatherSample = {
                ...baseSmp,
                segmentId: seg.segmentId,
                etaUtc: seg.entryAtUtc ?? seg.estimatedArrivalAt,
                headwindKmh,
                crosswindKmh,
              };
              if (direct) enrichedSamples.push(segWx);

              const flags = new Set<SegmentRiskFlag>(seg.riskFlags ?? []);
              if (segWx.horizonExceeded) flags.add('HORIZON_EXCEEDED');
              if ((segWx.windGustKmh ?? segWx.windSpeedKmh ?? 0) >= 45 || (headwindKmh ?? 0) >= 30) flags.add('HIGH_WIND');
              if ((segWx.rainMmPerHr ?? 0) >= 4 || (segWx.snowCmPerHr ?? 0) >= 1) flags.add('HEAVY_PRECIP');
              if (segWx.icingRisk === 'MODERATE' || segWx.icingRisk === 'HIGH') flags.add('FREEZING_RISK');

              const condLabel = segWx.horizonExceeded
                ? 'HORIZON_EXCEEDED'
                : (segWx.snowCmPerHr ?? 0) > 0
                  ? 'SNOW'
                  : segWx.rainMmPerHr === null ? 'UNKNOWN' : segWx.rainMmPerHr > 0
                    ? 'RAIN'
                    : 'CLEAR';

              return {
                ...seg,
                weatherSample: segWx,
                weatherCondition: condLabel,
                windSpeedKmh: segWx.windSpeedKmh,
                windDirectionDeg: segWx.windFromDeg,
                riskFlags: Array.from(flags),
              };
            });
            return { ...leg, segments: segsWithWx };
          });

          weatherSummary = buildWeatherSummary({ batchResult: batch, enrichedSamples });
          weatherChanged = iter > 1 && nextWeatherHoursKey !== prevWeatherHoursKey;
        }
      }

      // 6) Time-dependent toll re-evaluation against current crossing ETAs
      const segmentEntryById = new Map<string, { entryAtUtc: string; localTimeZone: string; distanceKm: number }>();
      const segmentEntryByCountry = new Map<string, { entryAtUtc: string; localTimeZone: string; distanceKm: number }>();
      for (const leg of workingLegs) {
        for (const seg of leg.segments) {
          const entry = {
            entryAtUtc: seg.entryAtUtc ?? seg.estimatedArrivalAt,
            localTimeZone: seg.localTimeZone ?? countryToDefaultTimeZone(seg.countryCode),
            distanceKm: seg.distanceKm,
          };
          segmentEntryById.set(seg.segmentId, entry);
          if (!segmentEntryByCountry.has(seg.countryCode)) {
            segmentEntryByCountry.set(seg.countryCode, entry);
          }
        }
      }

      const rawCombinedStats = combinedToll.countryTotals.map(ct => ({
        countryCode: ct.countryCode,
        distanceKm: ct.distanceKm,
        tollRoadKm: ct.tollRoadKm,
        freeRoadKm: ct.freeRoadKm,
        unknownTollKm: ct.unknownTollKm,
        explicitlyVerifiedFree: ct.coverageStatus === 'VERIFIED_FREE_ROAD',
      }));

      const tdTollRes = evaluateTimeDependentTolls({
        rawEvents: combinedToll.events,
        countryStats: rawCombinedStats,
        targetCurrency: request.currency,
        day: dayUtc,
        exchange: finance?.exchange ?? [],
        existingVignettes: request.existingVignettes,
        providerCapability: capability,
        unresolvedWarnings:
          combinedToll.coverageStatus === 'PARTIAL' || combinedToll.coverageStatus === 'UNAVAILABLE'
            ? ['TOLL_COVERAGE_PARTIAL']
            : undefined,
        segmentEntryById,
        segmentEntryByCountry,
        grossWeightKg: vehicleProfile.actualTotalCombinationKg,
      });

      if (tdTollRes.tariffChanged) {
        triggeredTollReevaluation = true;
        combinedToll = tdTollRes.tollSummary;
        if (tdTollRes.nightTariffAppliedCountries.length > 0) {
          workingLegs = workingLegs.map(leg => ({
            ...leg,
            segments: leg.segments.map(s => {
              if (!tdTollRes.nightTariffAppliedCountries.includes(s.countryCode)) return s;
              const flags = new Set<SegmentRiskFlag>(s.riskFlags ?? []);
              flags.add('NIGHT_TARIFF_TRANSITION');
              return { ...s, riskFlags: Array.from(flags) };
            }),
          }));
        }
      }

      // 6b) Re-evaluate time-dependent restrictions against shifted segment ETAs
      const dynRestrictRes = evaluateDynamicRestrictions(workingLegs, trafficSummary);
      workingLegs = dynRestrictRes.legs;
      const nextDriverScheduleKey = buildDriverScheduleKey(driverSim);
      const nextForecastBoundaryKey = buildForecastBoundaryKey(weatherSummary);
      const nextRestrictionBoundaryKey = dynRestrictRes.key;
      const driverScheduleChanged = nextDriverScheduleKey !== prevDriverScheduleKey;
      const forecastBoundaryChanged = nextForecastBoundaryKey !== prevForecastBoundaryKey;
      const restrictionBoundaryChanged = nextRestrictionBoundaryKey !== prevRestrictionBoundaryKey;

      lastShiftMinutes = Number(maxShiftMin.toFixed(1));
      prevSegmentEtas = nextSegmentEtas;
      prevWeatherHoursKey = nextWeatherHoursKey;
      prevDriverScheduleKey = nextDriverScheduleKey;
      prevForecastBoundaryKey = nextForecastBoundaryKey;
      prevRestrictionBoundaryKey = nextRestrictionBoundaryKey;

      if (
        iter > 1
        && maxShiftMin < 10
        && !weatherChanged
        && !tdTollRes.tariffChanged
        && !driverScheduleChanged
        && !forecastBoundaryChanged
        && !restrictionBoundaryChanged
      ) {
        converged = true;
        convergenceReason = 'CONVERGED_BELOW_10M_THRESHOLD';
        break;
      }
      if (
        iter === 1
        && !tdTollRes.tariffChanged
        && !driverScheduleChanged
        && !restrictionBoundaryChanged
        && workingLegs.flatMap(l => l.segments).every(s => (s.durationBreakdown?.restMinutes ?? 0) === 0 && (s.durationBreakdown?.trafficDelayMinutes ?? 0) === 0)
      ) {
        converged = true;
        convergenceReason = 'STABLE_FIRST_PASS';
        break;
      }
    }

    if (!converged) {
      uncertaintyNotes.push(`MAX_ITERATIONS_${maxIterations}_REACHED_WITHOUT_FULL_CONVERGENCE`);
    }

    const driverSummary: DriverComplianceSummary = !request.driverState && !request.promisedDeliveryAt
      ? { ...driverSim.summary, complianceStatus: 'UNVERIFIED_NOT_CALCULATED' }
      : driverSim.summary;

    return {
      legs: workingLegs,
      liveTraffic,
      combinedToll,
      trafficSummary,
      weatherSummary,
      driverCompliance: driverSummary,
      waitEventsSummary,
      recalculationReport: {
        iterationsRun,
        maxIterations,
        converged,
        convergenceReason,
        etaShiftMinutesLastIteration: lastShiftMinutes,
        triggeredWeatherRefresh,
        triggeredTollReevaluation,
        uncertaintyNotes,
      },
      timeDependentTollReevaluated: triggeredTollReevaluation,
    };
  }

  async calculateRoutes(
    request: RouteCalculateRequest,
    options: EngineCalculateOptions,
  ): Promise<RouteCalculateResponse> {
    const nowIso = options.nowIso ?? new Date().toISOString();
    const nowMs = Date.parse(nowIso);
    const dayUtc = nowIso.slice(0, 10);
    const departureIso = request.departureAt ?? nowIso;

    const baseAsset: VehicleProfileAssetInput = options.vehicleAsset ?? {
      vehicleId: request.vehicleId ?? null,
      trailerId: request.trailerId ?? null,
      payloadKg: request.payloadKg,
      adrClass: request.adrClass ?? null,
      adrTunnelCode: request.adrTunnelCode,
    };
    const vehicleProfile = buildTruckRouteProfile({
      ...baseAsset,
      payloadKg: request.payloadKg,
      adrClass: request.adrClass ?? baseAsset.adrClass,
      adrTunnelCode: request.adrTunnelCode ?? baseAsset.adrTunnelCode,
    });

    const adapters = this.resolveAdapterOrder(request.preferredProvider, request.allowFallbackProvider);
    const redact = Boolean(options.finance?.restrictedByRole);

    if (adapters.length === 0) {
      // Check if explicit USER_PROVIDED road distances were provided (never fabricated from coordinates!)
      if (request.userProvidedDistance) {
        const loadedKm = Number(request.userProvidedDistance.loadedKm);
        const emptyKm = Number(request.userProvidedDistance.emptyKm);
        const originResolved = unverifiedLocationFromInput(request.vehicleStartLocation ?? request.pickupLocation, nowIso);
        const pickupResolved = unverifiedLocationFromInput(request.pickupLocation, nowIso);
        const deliveryResolved = unverifiedLocationFromInput(request.deliveryLocation, nowIso);
        const emptyMins = Math.round((emptyKm / 70) * 60);
        const loadedMins = Math.round((loadedKm / 70) * 60);
        const emptyProfile = buildTruckRouteProfile({ ...baseAsset, payloadKg: 0 });
        const legs: RouteLeg[] = [];
        if (emptyKm > 0 || request.vehicleStartLocation) {
          legs.push({
            legId: 'user-leg-empty',
            legKind: 'EMPTY_APPROACH',
            sequence: 0,
            origin: originResolved,
            destination: pickupResolved,
            payloadKg: 0,
            isLoaded: false,
            vehicleProfileHash: emptyProfile.profileVersionHash,
            distanceKm: emptyKm,
            drivingMinutes: emptyMins,
            calendarDurationMinutes: emptyMins,
            departureAt: departureIso,
            arrivalAt: addMinutesIso(departureIso, emptyMins),
            driverRestIncluded: false,
            deliveryFeasibilityStatus: 'UNVERIFIED_DRIVER_REST_NOT_CALCULATED',
            geometry: [],
            geometryFingerprint: 'USER_PROVIDED_NO_GEOMETRY',
            countryBreakdown: [],
            segments: [],
            tollSummary: evaluateTolls({
              rawEvents: [],
              countryStats: [],
              targetCurrency: request.currency,
              day: dayUtc,
              exchange: options.finance?.exchange ?? [],
              existingVignettes: request.existingVignettes,
              providerCapability: null,
            }),
            restrictions: emptyRestrictions(),
            providerId: null,
            providerVersion: null,
            dataSourceKind: 'USER_PROVIDED',
          });
        }
        const loadedDepart = addMinutesIso(departureIso, emptyMins);
        legs.push({
          legId: 'user-leg-loaded',
          legKind: 'LOADED_HAUL',
          sequence: legs.length,
          origin: pickupResolved,
          destination: deliveryResolved,
          payloadKg: request.payloadKg,
          isLoaded: request.payloadKg > 0,
          vehicleProfileHash: vehicleProfile.profileVersionHash,
          distanceKm: loadedKm,
          drivingMinutes: loadedMins,
          calendarDurationMinutes: loadedMins,
          departureAt: loadedDepart,
          arrivalAt: addMinutesIso(loadedDepart, loadedMins),
          driverRestIncluded: false,
          deliveryFeasibilityStatus: 'UNVERIFIED_DRIVER_REST_NOT_CALCULATED',
          geometry: [],
          geometryFingerprint: 'USER_PROVIDED_NO_GEOMETRY',
          countryBreakdown: [],
          segments: [],
          tollSummary: evaluateTolls({
            rawEvents: [],
            countryStats: [],
            targetCurrency: request.currency,
            day: dayUtc,
            exchange: options.finance?.exchange ?? [],
            existingVignettes: request.existingVignettes,
            providerCapability: null,
          }),
          restrictions: emptyRestrictions(),
          providerId: null,
          providerVersion: null,
          dataSourceKind: 'USER_PROVIDED',
        });

        const totalToll = legs[legs.length - 1].tollSummary;
        const econ = evaluateAlternativeEconomics({
          legs,
          tollSummary: totalToll,
          revenue: request.revenue ?? null,
          revenueCurrency: request.revenueCurrency ?? request.currency,
          finance: options.finance ?? null,
          evaluatedAt: nowIso,
          providerLabel: 'USER_PROVIDED',
          isFixture: false,
        });

        const alt: RouteAlternative = {
          alternativeId: 'user-provided-distance',
          label: 'User-Provided Road Distance (No Provider Geometry)',
          objectivesMatched: [],
          isRecommended: false,
          optimalityDisclaimer: 'BEST_AMONG_RETURNED_PROVIDER_ALTERNATIVES_NOT_GLOBAL_OPTIMUM',
          totalDistanceKm: Number((emptyKm + loadedKm).toFixed(2)),
          emptyDistanceKm: emptyKm,
          loadedDistanceKm: loadedKm,
          totalDrivingMinutes: emptyMins + loadedMins,
          totalCalendarMinutes: emptyMins + loadedMins,
          geometryFingerprint: 'USER_PROVIDED_NO_GEOMETRY',
          countrySequence: [],
          legs,
          tollSummary: totalToll,
          restrictions: emptyRestrictions(),
          economicSummary: redact ? null : econ,
          routeConfidence: 'USER_ROAD_DISTANCE',
          doorToDoorVerified: false,
          dataSourceKind: 'USER_PROVIDED',
          providerId: null,
          providerVersion: null,
          freshnessUpdatedAt: nowIso,
          warnings: ['USER_PROVIDED_DISTANCE_NO_TRUCK_GEOMETRY'],
        };

        return {
          status: 'PARTIAL',
          snapshotId: null,
          requestId: null,
          evaluatedAt: nowIso,
          cpieEngineVersion: '0.1.0',
          providerUsed: null,
          fallbackUsed: false,
          dataSourceKind: 'USER_PROVIDED',
          cacheHit: false,
          vehicleProfile,
          alternatives: [alt],
          selectedAlternativeId: null,
          ambiguousLocations: [],
          quotaRemaining: this.quota.getRemaining(options.tenantId, dayUtc, options.dailyBudget),
          warnings: ['PROVIDER_UNCONFIGURED_USING_USER_ROAD_DISTANCE'],
          errorCode: 'PROVIDER_UNCONFIGURED',
        };
      }

      return {
        status: 'PROVIDER_UNCONFIGURED',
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
        quotaRemaining: this.quota.getRemaining(options.tenantId, dayUtc, options.dailyBudget),
        warnings: ['NO_CONFIGURED_ROUTING_PROVIDER'],
        errorCode: 'PROVIDER_UNCONFIGURED',
      };
    }

    const originLocInput = request.vehicleStartLocation ?? request.pickupLocation;
    const primaryAdapter = adapters[0];
    const isExplicitDeparture = Boolean(request.departureAt);
    const depTz = countryToDefaultTimeZone(request.pickupLocation.country ?? request.vehicleStartLocation?.country);
    const localDepIso = formatLocalIsoInTimeZone(departureIso, depTz);
    const localDepDate = localDepIso.slice(0, 10);
    const localDepTime = localDepIso.slice(11, 16);
    const driverContextHash = request.driverState
      ? deterministicDigest(JSON.stringify(request.driverState)).slice(0, 16)
      : 'NO_DRIVER_STATE';
    const envContextHash = deterministicDigest(
      JSON.stringify({
        waits: request.waitEvents ?? [],
        promised: request.promisedDeliveryAt ?? null,
        exactDeparture: request.promisedDeliveryAt ? departureIso : null,
        sens: request.enableEnvironmentalSensitivity ?? true,
        maxIter: request.maxRecalculationIterations ?? 3,
      }),
    ).slice(0, 16);
    const tariffRegimeKey = computeTariffAndBanWindowKey(
      departureIso,
      depTz,
      vehicleProfile.actualTotalCombinationKg,
    );

    const baseCacheKey = buildRouteCacheKey({
      origin: originLocInput,
      pickup: request.pickupLocation,
      delivery: request.deliveryLocation,
      waypoints: request.waypoints,
      vehicleProfileHash: vehicleProfile.profileVersionHash,
      payloadKg: request.payloadKg,
      departureBucketIso: departureIso,
      isExplicitDeparture,
      departureLocalDate: localDepDate,
      departureLocalTime: localDepTime,
      departureTimeZone: depTz,
      tariffRegimeKey,
      driverContextHash,
      environmentalContextHash: envContextHash,
      includeTraffic: request.includeTraffic ?? true,
      includeWeather: request.includeWeather ?? true,
      quoteAsOfUtc: request.quoteAsOfUtc ?? null,
      objectives: request.objectives,
      avoidTolls: request.avoidTolls,
      avoidFerry: request.avoidFerry,
      avoidCountries: request.avoidCountries,
      providerId: primaryAdapter.providerId,
      providerVersion: primaryAdapter.providerVersion,
    });
    // AUD-29 / SPRINT-FIX-04: Bind FULL live dynamic context (İBB observation timestamp + weather snapshots incl. visibility + roadClosures) into L1 engine cache key.
    const liveCtxForKey = options.liveDynamicContext;
    let liveDynamicKey = 'none';
    if (liveCtxForKey) {
      const obsMs = liveCtxForKey.ibbObservedAtIso ? Date.parse(liveCtxForKey.ibbObservedAtIso) : NaN;
      const ibbObservedMs = Number.isFinite(obsMs) ? obsMs : 'na';
      const wxDigest = (liveCtxForKey.weatherSnapshots ?? [])
        .map(w => `${w.provider}:${w.gridLat},${w.gridLon}:${w.validAt}:${w.fetchedAt ?? ''}:${w.temperatureC ?? ''}:${w.precipitationMm ?? ''}:${w.snowCmPerHr ?? ''}:${w.visibilityM ?? ''}:${w.windSpeedKmh ?? ''}`)
        .sort()
        .join('|');
      const closureDigest = (liveCtxForKey.roadClosures ?? [])
        .map(c => `${c.sourceProvider}:${c.roadCode ?? ''}:${c.corridorLabel ?? ''}:${c.provincePlateCode ?? ''}:${c.severity}:${c.observedAtIso}:${c.expiresAtIso ?? ''}:${c.reason ?? ''}`)
        .sort()
        .join('|');
      liveDynamicKey = deterministicDigest(`ti=${liveCtxForKey.ibbLiveTrafficIndex ?? 'na'}|b=${ibbObservedMs}|wx=${wxDigest}|cl=${closureDigest}`).slice(0, 16);
    }
    const finCtx = options.finance;
    const rawFin = JSON.stringify({
      t: options.tenantId,
      d: finCtx?.date ?? dayUtc,
      c: request.currency,
      cfg: finCtx?.configuration ?? null,
      ecfg: finCtx?.emptyConfiguration ?? null,
      rev: request.revenue ?? null,
      revc: request.revenueCurrency ?? null,
      vo: request.variableOnly ?? finCtx?.variableOnly ?? false,
      fp: finCtx?.fuelPrice ?? null,
      fpc: finCtx?.fuelPriceCurrency ?? null,
      fps: finCtx?.fuelSource ? `${finCtx.fuelSource.label}:${finCtx.fuelSource.evidence}:${finCtx.fuelSource.validOn ?? ''}` : null,
      ab: finCtx?.adBlue ? `${finCtx.adBlue.ratio}:${finCtx.adBlue.price}:${finCtx.adBlue.currency}:${finCtx.adBlue.source.label}` : null,
      cm: finCtx?.commission ?? null,
      cms: finCtx?.commissionSource?.label ?? null,
      tm: finCtx?.targetMargin ?? null,
      cv: finCtx?.curve ? `${finCtx.curve.energy}:${finCtx.curve.configuration}:${finCtx.curve.source.label}:${finCtx.curve.points.map(p => `${p.kg}=${p.consumption}`).join(',')}` : null,
      ecv: finCtx?.emptyCurve ? `${finCtx.emptyCurve.energy}:${finCtx.emptyCurve.configuration}:${finCtx.emptyCurve.source.label}:${finCtx.emptyCurve.points.map(p => `${p.kg}=${p.consumption}`).join(',')}` : null,
      ex: (finCtx?.exchange ?? []).map(e => `${e.date}:${e.from}>${e.to}:${e.rate}`).sort(),
      ln: (finCtx?.lines ?? []).map(l => `${l.category}:${l.status}:${'unit' in l ? l.unit : ''}:${'currency' in l ? l.currency : ''}:${'unitPrice' in l ? l.unitPrice : ''}:${'quantity' in l ? l.quantity : ''}:${'source' in l && l.source ? l.source.label : ''}`).sort(),
    });
    const finDigest = deterministicDigest(rawFin).slice(0, 16);
    const cacheKey = JSON.stringify([options.tenantId, baseCacheKey, liveDynamicKey, finDigest]);

    const cached = redact ? null : await this.cache.get(cacheKey, nowMs);
    if (cached) {
      return {
        ...cached,
        cacheHit: true,
        quotaRemaining: this.quota.getRemaining(options.tenantId, dayUtc, options.dailyBudget),
        billingBreakdown: emptyBillingBreakdown(),
      };
    }

    return this.executor.coalesce(`calc:${options.tenantId}:${cacheKey}:${redact ? 'R' : 'F'}`, async () => {
      let lastError: RoutingProviderError | null = null;
      const billingBreakdown = emptyBillingBreakdown();

      for (let aIdx = 0; aIdx < adapters.length; aIdx += 1) {
        const adapter = adapters[aIdx];
        const cap = adapter.getCapability();
        const fallbackUsed = aIdx > 0;

        if (this.quota.getRemaining(options.tenantId, dayUtc, options.dailyBudget) < 1) {
          return {
            status: 'BUDGET_EXHAUSTED',
            snapshotId: null,
            requestId: null,
            evaluatedAt: nowIso,
            cpieEngineVersion: '0.1.0',
            providerUsed: null,
            fallbackUsed,
            dataSourceKind: 'UNAVAILABLE',
            cacheHit: false,
            vehicleProfile,
            alternatives: [],
            selectedAlternativeId: null,
            ambiguousLocations: [],
            quotaRemaining: 0,
            billingBreakdown,
            warnings: ['TENANT_DAILY_ROUTING_BUDGET_EXHAUSTED'],
            errorCode: 'QUOTA_EXCEEDED',
          };
        }

        const beforeAttemptHook = (rec: {
          providerId: RoutingProviderId;
          operation: RoutingBillingOperation;
          units: number;
          isRetry: boolean;
          isFallback: boolean;
        }) =>
          this.quota.consume(options.tenantId, dayUtc, rec.units, options.dailyBudget, rec.operation, {
            isRetry: rec.isRetry,
            isFallback: rec.isFallback,
          });

        const attemptHook = async (rec: BillingAttemptRecord) => {
          addOperationToBreakdown(billingBreakdown, rec.operation, rec.units, {
            isRetry: rec.isRetry,
            isFallback: rec.isFallback,
          });
          await options.onBillableCall?.(rec);
        };

        try {
          const ambiguousLocations: RouteCalculateResponse['ambiguousLocations'] = [];
          const hasStart = Boolean(request.vehicleStartLocation);
          const [startRes, pickupRes, deliveryRes, ...waypointRes] = await Promise.all([
            hasStart ? this.resolveEndpoint(request.vehicleStartLocation!, adapter, nowIso, attemptHook, fallbackUsed, beforeAttemptHook) : Promise.resolve(null),
            this.resolveEndpoint(request.pickupLocation, adapter, nowIso, attemptHook, fallbackUsed, beforeAttemptHook),
            this.resolveEndpoint(request.deliveryLocation, adapter, nowIso, attemptHook, fallbackUsed, beforeAttemptHook),
            ...request.waypoints.map(wp => this.resolveEndpoint(wp.location, adapter, nowIso, attemptHook, fallbackUsed, beforeAttemptHook)),
          ]);

          if (startRes?.status === 'AMBIGUOUS') ambiguousLocations.push({ role: 'VEHICLE_START', location: startRes.resolved });
          if (pickupRes.status === 'AMBIGUOUS') ambiguousLocations.push({ role: 'PICKUP', location: pickupRes.resolved });
          if (deliveryRes.status === 'AMBIGUOUS') ambiguousLocations.push({ role: 'DELIVERY', location: deliveryRes.resolved });
          for (const wr of waypointRes) {
            if (wr.status === 'AMBIGUOUS') ambiguousLocations.push({ role: 'WAYPOINT', location: wr.resolved });
          }

          if (ambiguousLocations.length > 0) {
            return {
              status: 'AMBIGUOUS_LOCATION',
              snapshotId: null,
              requestId: null,
              evaluatedAt: nowIso,
              cpieEngineVersion: '0.1.0',
              providerUsed: adapter.providerId,
              fallbackUsed,
              dataSourceKind: cap.isSyntheticTestOnly ? 'FIXTURE_SYNTHETIC' : 'LIVE_PROVIDER',
              cacheHit: false,
              vehicleProfile,
              alternatives: [],
              selectedAlternativeId: null,
              ambiguousLocations,
              quotaRemaining: this.quota.getRemaining(options.tenantId, dayUtc, options.dailyBudget),
              warnings: ['AMBIGUOUS_LOCATION_SELECTION_REQUIRED'],
              errorCode: 'AMBIGUOUS_LOCATION',
            };
          }

          const allEndpoints = [
            ...(startRes ? [startRes] : []),
            pickupRes,
            ...waypointRes,
            deliveryRes,
          ];
          if (allEndpoints.some(e => e.status === 'UNAVAILABLE' || e.resolved.lat === null || e.resolved.lng === null)) {
            throw new RoutingProviderError(
              'DATA_COVERAGE_UNAVAILABLE',
              adapter.providerId,
              'One or more endpoints could not be geocoded',
              false,
            );
          }

          // Build ordered leg descriptors (empty approach if vehicleStart differs from pickup, then pickup -> waypoints -> delivery)
          interface LegSpec {
            legKind: RouteLeg['legKind'];
            origin: ResolvedLocation;
            destination: ResolvedLocation;
            originInput: RoutingLocationInput;
            destinationInput: RoutingLocationInput;
            payloadKg: number;
            dwellMinutes: number;
          }
          const legSpecs: LegSpec[] = [];
          if (startRes) {
            const samePoint =
              startRes.resolved.lat === pickupRes.resolved.lat
              && startRes.resolved.lng === pickupRes.resolved.lng
              && !areSameCityDifferentAddresses(request.vehicleStartLocation!, request.pickupLocation);
            if (!samePoint) {
              legSpecs.push({
                legKind: 'EMPTY_APPROACH',
                origin: startRes.resolved,
                destination: pickupRes.resolved,
                originInput: request.vehicleStartLocation!,
                destinationInput: request.pickupLocation,
                payloadKg: 0,
                dwellMinutes: 0,
              });
            }
          }

          let currentLoc = pickupRes.resolved;
          let currentInput = request.pickupLocation;
          let currentPayload = request.payloadKg;
          for (let wIdx = 0; wIdx < request.waypoints.length; wIdx += 1) {
            const wp = request.waypoints[wIdx];
            const wpResolved = waypointRes[wIdx].resolved;
            legSpecs.push({
              legKind: request.waypoints.length > 0 ? 'WAYPOINT_SEGMENT' : 'LOADED_HAUL',
              origin: currentLoc,
              destination: wpResolved,
              originInput: currentInput,
              destinationInput: wp.location,
              payloadKg: currentPayload,
              dwellMinutes: wp.dwellMinutes,
            });
            currentLoc = wpResolved;
            currentInput = wp.location;
            currentPayload = Math.max(0, currentPayload + wp.payloadDeltaKg);
          }
          legSpecs.push({
            legKind: 'LOADED_HAUL',
            origin: currentLoc,
            destination: deliveryRes.resolved,
            originInput: currentInput,
            destinationInput: request.deliveryLocation,
            payloadKg: currentPayload,
            dwellMinutes: 0,
          });

          // Call provider independently for each leg with its own payload/loaded profile!
          const legProviderResults: AdapterRouteLegResult[] = [];
          for (const spec of legSpecs) {
            if (this.quota.getRemaining(options.tenantId, dayUtc, options.dailyBudget) < 1) {
              throw new RoutingProviderError('QUOTA_EXCEEDED', adapter.providerId, 'Daily routing budget exhausted mid-route', false);
            }
            const legProfile = buildTruckRouteProfile({
              ...baseAsset,
              payloadKg: spec.payloadKg,
              adrClass: request.adrClass ?? baseAsset.adrClass,
              adrTunnelCode: request.adrTunnelCode ?? baseAsset.adrTunnelCode,
            });
            const r = await this.executor.executeWithResilience(
              adapter.providerId,
              signal =>
                adapter.calculateTruckLeg(
                  {
                    origin: spec.origin,
                    destination: spec.destination,
                    profile: legProfile,
                    departureAtIso: departureIso,
                    objectives: request.objectives,
                    includeTraffic: request.includeTraffic,
                    avoidTolls: request.avoidTolls,
                    avoidFerry: request.avoidFerry,
                    avoidCountries: request.avoidCountries,
                    currency: request.currency,
                  },
                  signal,
                ),
              { operation: 'ROUTE_LEG', units: 1, isFallback: fallbackUsed, beforeAttempt: beforeAttemptHook, onAttempt: attemptHook },
            );
            legProviderResults.push(r);
          }

          // Combine alternative i across legs (using primary leg's alternative count, never fabricating more alternatives than provider returned)
          const loadedLegIdx = legSpecs.findIndex(l => l.payloadKg > 0 || l.legKind === 'LOADED_HAUL');
          const primaryRawAlts = legProviderResults[loadedLegIdx >= 0 ? loadedLegIdx : 0].alternatives;
          const rawBuiltAlternatives: RouteAlternative[] = [];
          // F16/F17/F20/F21: Never derive LIVE_PROVIDER solely from isSyntheticTestOnly=false!
          // Require ALL legs to carry verified, trust-anchor-bound, IDENTICAL provenance evidence.
          const firstProvEvidence = legProviderResults[0]?.provenanceEvidence;
          const allLegsHaveVerifiedCustom =
            adapter.providerId !== 'CUSTOM' ||
            legProviderResults.every(
              (lr) =>
                lr.dataSourceKind === 'LIVE_PROVIDER' &&
                lr.provenanceEvidence?.verified === true &&
                lr.provenanceEvidence?.trustAnchorVerified === true &&
                lr.provenanceEvidence?.checksumVerifiedByComparison === true &&
                lr.provenanceEvidence?.checksumAlgorithm === 'SHA256' &&
                typeof lr.provenanceEvidence?.datasetChecksum === 'string' &&
                /^[a-f0-9]{64}$/i.test(lr.provenanceEvidence.datasetChecksum.trim()),
            );
          const allLegsConsistentCustom =
            adapter.providerId !== 'CUSTOM' ||
            (Boolean(firstProvEvidence) &&
              legProviderResults.every((lr) => {
                const ev = lr.provenanceEvidence;
                return (
                  Boolean(ev) &&
                  ev!.gatewayIdentity === firstProvEvidence!.gatewayIdentity &&
                  ev!.datasetId === firstProvEvidence!.datasetId &&
                  (ev!.datasetVersion ?? null) === (firstProvEvidence!.datasetVersion ?? null) &&
                  ev!.datasetChecksum === firstProvEvidence!.datasetChecksum &&
                  ev!.checksumAlgorithm === firstProvEvidence!.checksumAlgorithm &&
                  ev!.license === firstProvEvidence!.license
                );
              }));
          const multiLegMismatch = adapter.providerId === 'CUSTOM' && !allLegsConsistentCustom;
          const effectiveProvEvidence =
            adapter.providerId === 'CUSTOM' && firstProvEvidence
              ? multiLegMismatch
                ? {
                    ...firstProvEvidence,
                    verified: false,
                    reasons: Array.from(new Set([...firstProvEvidence.reasons, 'MULTI_LEG_PROVENANCE_MISMATCH'])),
                  }
                : firstProvEvidence
              : firstProvEvidence;
          const allLegsLive = legProviderResults.every((lr) => lr.dataSourceKind === 'LIVE_PROVIDER');
          const dataSourceKind: DataSourceKind = cap.isSyntheticTestOnly
            ? 'FIXTURE_SYNTHETIC'
            : allLegsLive && allLegsHaveVerifiedCustom && allLegsConsistentCustom
              ? 'LIVE_PROVIDER'
              : 'UNAVAILABLE';

          for (let altIdx = 0; altIdx < primaryRawAlts.length; altIdx += 1) {
            const builtLegs: RouteLeg[] = [];
            let cursorIso = departureIso;
            for (let lIdx = 0; lIdx < legSpecs.length; lIdx += 1) {
              const spec = legSpecs[lIdx];
              const lRes = legProviderResults[lIdx];
              const rawAlt = lRes.alternatives[Math.min(altIdx, lRes.alternatives.length - 1)];
              const legProfile = buildTruckRouteProfile({
                ...baseAsset,
                payloadKg: spec.payloadKg,
                adrClass: request.adrClass ?? baseAsset.adrClass,
                adrTunnelCode: request.adrTunnelCode ?? baseAsset.adrTunnelCode,
              });
              const leg = this.buildLegFromRaw({
                legId: `leg-${altIdx}-${lIdx}`,
                legKind: spec.legKind,
                sequence: lIdx,
                origin: spec.origin,
                destination: spec.destination,
                payloadKg: spec.payloadKg,
                profile: legProfile,
                departureAtIso: cursorIso,
                dwellMinutes: spec.dwellMinutes,
                raw: rawAlt,
                providerId: adapter.providerId,
                providerVersion: lRes.providerVersion,
                dataSourceKind,
                provenanceEvidence: lRes.provenanceEvidence,
                capability: cap,
                targetCurrency: request.currency,
                day: dayUtc,
                finance: options.finance ?? null,
                existingVignettes: request.existingVignettes,
              });
              builtLegs.push(leg);
              cursorIso = leg.arrivalAt;
            }

            // Sprint 09.5 unified bounded recalculation loop (traffic, waits, EU 561/AETR, ETA-matched weather, time-dependent tolls)
            const dyn = await this.evaluateAlternativeDynamicTimeline({
              liveCtx: options.liveDynamicContext,
              builtLegs,
              request,
              capability: cap,
              departureIso,
              nowIso,
              dayUtc,
              finance: options.finance ?? null,
              vehicleProfile,
              tenantId: options.tenantId,
              dailyBudget: options.dailyBudget,
              billingBreakdown,
              onBillableCall: options.onBillableCall,
            });

            const finalLegs = dyn.legs;
            const combinedToll = dyn.combinedToll;
            const combinedRestrictions = mergeRestrictions(finalLegs.map(l => l.restrictions));
            const totalDistanceKm = Number(finalLegs.reduce((s, l) => s + l.distanceKm, 0).toFixed(2));
            const emptyDistanceKm = Number(finalLegs.filter(l => !l.isLoaded).reduce((s, l) => s + l.distanceKm, 0).toFixed(2));
            const loadedDistanceKm = Number(finalLegs.filter(l => l.isLoaded).reduce((s, l) => s + l.distanceKm, 0).toFixed(2));
            const flatBreakdown = sumSegmentBreakdowns(finalLegs.flatMap(l => l.segments));
            const totalDrivingMinutes = flatBreakdown.drivingMinutes || finalLegs.reduce((s, l) => s + l.drivingMinutes, 0);
            const combinedGeom = finalLegs.flatMap(l => l.geometry);

            // AUD-19-R / AUD-30 / AUD-31 / AUD-33: Apply validated live traffic/weather effects
            // BEFORE canonical driver-rest simulation, environmental fuel impact, CPIE evaluation, and ranking!
            const effectiveTrafficSummary = dyn.trafficSummary;
            const effectiveDriverCompliance = dyn.driverCompliance;
            const dynamicWarnings: string[] = [];
            let dynamicContext: RouteAlternative['dynamicContext'] | undefined;
            const liveCtx = options.liveDynamicContext;

            if (liveCtx && dyn.liveTraffic) {
              const geomPlates = extractRouteTurkeyProvincePlates(combinedGeom);
              const { istShare, trafficEval } = dyn.liveTraffic;
              if (trafficEval.doubleCountPrevented) {
                dynamicWarnings.push('DYNAMIC_TRAFFIC_DOUBLE_COUNT_PREVENTED');
              } else if (trafficEval.speedBasis === 'CITYWIDE_INDEX_PROXY' && trafficEval.additionalDelayMinutes > 0) {
                dynamicWarnings.push(`DYNAMIC_TRAFFIC_PROXY:IBB_SCOPED_IST_${istShare.istanbulEstimatedKm}KM_+${trafficEval.additionalDelayMinutes}M`);
              }

              const weatherAlreadyApplied = dyn.weatherSummary.coverageStatus === 'FULL';
              const etaSamples = !weatherAlreadyApplied && (liveCtx.weatherSnapshots?.length ?? 0) > 0
                ? sampleWeatherAlongRouteAtEtas({
                    geometry: combinedGeom,
                    totalDrivingMinutes: totalDrivingMinutes + (effectiveTrafficSummary.additionalDelayMinutes ?? 0),
                    departureAtIso: departureIso,
                    snapshots: liveCtx.weatherSnapshots ?? [],
                    nowIso,
                    sampleCount: 4,
                    maxTimeDiffHours: 6,
                    maxForecastAgeHours: 24,
                    maxSpatialDegSum: 2.0,
                  })
                : [];
              const riskRank = { UNAVAILABLE: 0, LOW: 1, MODERATE: 2, HIGH: 3, SEVERE: 4 } as const;
              let worstRisk: 'LOW' | 'MODERATE' | 'HIGH' | 'SEVERE' | 'UNAVAILABLE' = 'UNAVAILABLE';
              let matchedCount = 0;
              for (const sample of etaSamples) {
                if (!sample.snapshot) continue;
                matchedCount++;
                const r = evaluateWeatherRoadRisk({
                  temperatureC: sample.snapshot.temperatureC !== null ? Number(sample.snapshot.temperatureC) : null,
                  rainMmPerHr: sample.snapshot.precipitationMm !== null ? Number(sample.snapshot.precipitationMm) : null,
                  snowCmPerHr: sample.snapshot.snowCmPerHr !== null ? Number(sample.snapshot.snowCmPerHr) : null,
                  windSpeedKmh: sample.snapshot.windSpeedKmh !== null ? Number(sample.snapshot.windSpeedKmh) : null,
                  visibilityM: sample.snapshot.visibilityM,
                });
                if (riskRank[r.overallRiskLevel] > riskRank[worstRisk]) {
                  worstRisk = r.overallRiskLevel;
                }
              }
              if (!weatherAlreadyApplied && worstRisk !== 'UNAVAILABLE') {
                dynamicWarnings.push(`WEATHER_RISK_ETA:${worstRisk}:UNCALIBRATED_ENGINEERING_ESTIMATE`);
              } else if (weatherAlreadyApplied) {
                dynamicWarnings.push('WEATHER_DOUBLE_COUNT_PREVENTED');
              }

              // SPRINT-FIX-04: Evaluate closures and truck restrictions PER LEG — NEVER infer full coverage from a union across legs!
              let anyLegBlockedByClosure = false;
              let anyLegUnverifiedRestriction = false;
              for (const leg of finalLegs) {
                const legRoadNames = Array.from(
                  new Set(leg.segments.map(s => s.roadName).filter((n): n is string => Boolean(n))),
                );
                const legPlates = extractRouteTurkeyProvincePlates(leg.geometry);
                const legClosureEval = evaluateRoadClosuresAndRestrictions({
                  routeProvincePlates: legPlates.length > 0 ? legPlates : geomPlates,
                  roadNames: legRoadNames,
                  closures: liveCtx.roadClosures ?? [],
                  nowIso,
                  checkedDimensions: leg.restrictions.checkedDimensions,
                  hasIstanbulLiveProxy:
                    istShare.touchesIstanbul
                    && liveCtx.ibbLiveTrafficIndex !== null
                    && liveCtx.ibbLiveTrafficIndex !== undefined
                    && !trafficEval.doubleCountPrevented,
                });
                for (const cw of legClosureEval.warnings) {
                  dynamicWarnings.push(cw);
                }
                if (!legClosureEval.routeEligible) {
                  anyLegBlockedByClosure = true;
                  dynamicWarnings.push(`LEG_BLOCKED_BY_CLOSURE:${leg.legId}`);
                }
                if (legClosureEval.restrictionGuaranteeStatus !== 'VERIFIED') {
                  anyLegUnverifiedRestriction = true;
                }
              }
              if (anyLegBlockedByClosure) {
                dynamicWarnings.push('ROUTE_INELIGIBLE_BLOCKING_CLOSURE');
              }
              if (anyLegUnverifiedRestriction) {
                dynamicWarnings.push('PER_LEG_RESTRICTION_COVERAGE_INCOMPLETE');
              }

              const FIXED_CATS = new Set([
                'TRACTOR_DEPRECIATION', 'TRAILER_DEPRECIATION', 'TRACTOR_LEASE', 'TRAILER_LEASE',
                'INTEREST', 'INSURANCE', 'CASCO', 'TAX', 'INSPECTION', 'PERMITS', 'SOFTWARE', 'OFFICE', 'IDLE_CAPACITY',
              ]);
              const driverCostKnown = Boolean(options.finance?.lines.some(l => l.category === 'DRIVER'));
              const fixedCostKnown = Boolean(options.finance?.lines.some(l => FIXED_CATS.has(l.category)));
              const consumptionCurveKnown = Boolean(options.finance?.curve && options.finance.curve.points.length > 0);
              const revCur = request.revenueCurrency ?? request.currency;
              const fxCurrencyValidated =
                !request.revenue
                || revCur === request.currency
                || convertCurrencyStrict(request.revenue, revCur, request.currency, dayUtc, options.finance?.exchange ?? []) !== null;
              if (!fxCurrencyValidated) dynamicWarnings.push('FX_CONVERSION_MISSING_FOR_REVENUE_CURRENCY');
              if (!driverCostKnown) dynamicWarnings.push('DYNAMIC_CPIE_DRIVER_COST_UNKNOWN');
              if (!fixedCostKnown) dynamicWarnings.push('DYNAMIC_CPIE_FIXED_COST_UNKNOWN');
              if (!consumptionCurveKnown) dynamicWarnings.push('DYNAMIC_CPIE_CONSUMPTION_CURVE_UNKNOWN');

              dynamicContext = {
                traversedProvincePlates: geomPlates,
                istanbulScope: istShare,
                trafficSpeedBasis: trafficEval.speedBasis,
                trafficAdditionalDelayMinutes: trafficEval.doubleCountPrevented ? 0 : trafficEval.additionalDelayMinutes,
                weatherMatchedSamples: matchedCount,
                weatherTotalSamples: etaSamples.length,
                weatherRiskLevel: worstRisk,
                calibrationStatus:
                  trafficEval.calibrationStatus === 'UNCALIBRATED_ENGINEERING_ESTIMATE' || worstRisk !== 'UNAVAILABLE'
                    ? 'UNCALIBRATED_ENGINEERING_ESTIMATE'
                    : trafficEval.calibrationStatus,
                fxCurrencyValidated,
                driverCostKnown,
                fixedCostKnown,
                consumptionCurveKnown,
              };
            }

            const totalCalendarMinutes =
              effectiveDriverCompliance.totalCalendarMinutes > 0
                ? effectiveDriverCompliance.totalCalendarMinutes
                : finalLegs.reduce((s, l) => s + l.calendarDurationMinutes, 0);
            const countrySeq: string[] = [];
            for (const l of finalLegs) {
              for (const cb of l.countryBreakdown) {
                if (countrySeq[countrySeq.length - 1] !== cb.countryCode) {
                  countrySeq.push(cb.countryCode);
                }
              }
            }

            const anyApprox = finalLegs.some(l => l.origin.approximateWarning || l.destination.approximateWarning);
            const doorToDoorVerified = finalLegs.every(l => l.origin.doorToDoorVerified && l.destination.doorToDoorVerified);

            const fuelPriceNum = options.finance?.fuelPrice ? Number(options.finance.fuelPrice) : null;
            const environmentalFuelImpact: EnvironmentalFuelImpact = evaluateEnvironmentalFuelImpact({
              legs: finalLegs,
              curve: options.finance?.curve,
              emptyCurve: options.finance?.emptyCurve,
              isReeferEquipment: options.isReeferEquipment ?? false,
              fuelPricePerLitre: fuelPriceNum,
              currency: options.finance?.currency ?? request.currency,
              nowUtc: nowIso,
              trafficDelayHoursTotal: (effectiveTrafficSummary.totalDelayMinutes ?? 0) / 60,
              idleWaitHoursTotal: dyn.waitEventsSummary.idleFuelWaitHours,
            });

            const econ = evaluateAlternativeEconomics({
              legs: finalLegs,
              tollSummary: combinedToll,
              revenue: request.revenue ?? null,
              revenueCurrency: request.revenueCurrency ?? request.currency,
              finance: options.finance ?? null,
              evaluatedAt: nowIso,
              providerLabel: adapter.providerId,
              isFixture: cap.isSyntheticTestOnly,
              environmentalFuelImpact,
              trafficSummary: effectiveTrafficSummary,
              driverCompliance: effectiveDriverCompliance,
              waitEvents: dyn.waitEventsSummary.events,
            });

            const isHourUnit = (u: string | null | undefined) => {
              const norm = (u ?? '').trim().toLowerCase();
              return norm === 'h' || norm === 'hr' || norm === 'hrs' || norm === 'hour' || norm === 'hours';
            };
            const resolveHourlyRate = (cat: 'DRIVER' | 'WAIT'): string | null => {
              const line = econ.lines.find(
                l => l.category === cat && l.status !== 'MISSING' && l.status !== 'NOT_APPLICABLE' && isHourUnit(l.unit) && l.unitPrice !== null,
              );
              if (!line || line.unitPrice === null) return null;
              if (line.currency === econ.currency) return line.unitPrice;
              const conv = convert(
                decimal(line.unitPrice),
                line.currency,
                econ.currency,
                options.finance?.date ?? dayUtc,
                options.finance?.exchange ?? [],
              );
              return conv ? money(conv.value) : null;
            };

            const scenarios =
              request.enableEnvironmentalSensitivity !== false && !redact
                ? buildEconomicScenarios({
                    baseSummary: econ,
                    departureAtIso: departureIso,
                    baseCalendarMinutes: totalCalendarMinutes,
                    environmentalFuelImpact,
                    trafficDelayMinutes: effectiveTrafficSummary.totalDelayMinutes ?? 0,
                    borderWaitMinutes: dyn.waitEventsSummary.totalKnownWaitMinutes,
                    driverHourlyCost: resolveHourlyRate('DRIVER'),
                    waitHourlyCost: resolveHourlyRate('WAIT'),
                  })
                : null;

            const primaryRaw = primaryRawAlts[altIdx];
            const unverified =
              primaryRaw.warnings.includes('MARMARA_OSM_UNVERIFIED') ||
              (!anyApprox && !!unverifiedOsmWarning(primaryRaw.warnings)) ||
              primaryRaw.warnings.includes('CUSTOM_PROVENANCE_UNVERIFIED') ||
              (adapter.providerId === 'CUSTOM' && dataSourceKind !== 'LIVE_PROVIDER');
            const accuracy = unverified ? 'UNAVAILABLE' : anyApprox ? 'APPROXIMATE_CITY_LEVEL_ROUTE' : 'VERIFIED_TRUCK_ROUTE';
            const statusMatrix: AlternativeStatusMatrix = {
              routeAccuracy: accuracy,
              economicScope: econ.economicScope,
              tollCoverage: combinedToll.coverageStatus,
              trafficCoverage: effectiveTrafficSummary.coverageStatus,
              weatherCoverage: dyn.weatherSummary.coverageStatus,
              legalCompliance: effectiveDriverCompliance.complianceStatus,
            };

            const altWarnings = Array.from(new Set([
              ...primaryRaw.warnings,
              ...(multiLegMismatch ? ['CUSTOM_PROVENANCE_UNVERIFIED', 'CUSTOM_PROVENANCE:MULTI_LEG_PROVENANCE_MISMATCH'] : []),
              ...(anyApprox ? ['CITY_LEVEL_APPROXIMATE_ENDPOINT_NOT_DOOR_TO_DOOR'] : []),
              ...(!combinedRestrictions.vehicleRestrictionsChecked ? ['VEHICLE_RESTRICTIONS_INCOMPLETE'] : []),
              ...(combinedToll.coverageStatus === 'PARTIAL' ? ['TOLL_COVERAGE_PARTIAL'] : []),
              ...(combinedToll.coverageStatus === 'UNAVAILABLE' ? ['TOLL_DATA_UNAVAILABLE'] : []),
              ...effectiveDriverCompliance.warnings,
              ...(dyn.weatherSummary.coverageStatus === 'HORIZON_EXCEEDED' ? ['WEATHER_FORECAST_HORIZON_EXCEEDED'] : []),
              ...(!dyn.recalculationReport.converged ? ['RECALCULATION_LOOP_MAX_ITERATIONS_UNCONVERGED'] : []),
              ...dynamicWarnings,
            ]));

            rawBuiltAlternatives.push({
              alternativeId: primaryRaw.providerRouteId,
              label: primaryRaw.label,
              objectivesMatched: primaryRaw.objectiveHint ? [primaryRaw.objectiveHint] : [],
              isRecommended: false,
              optimalityDisclaimer: 'BEST_AMONG_RETURNED_PROVIDER_ALTERNATIVES_NOT_GLOBAL_OPTIMUM',
              totalDistanceKm,
              emptyDistanceKm,
              loadedDistanceKm,
              totalDrivingMinutes,
              totalCalendarMinutes,
              geometryFingerprint: computeGeometryFingerprint(combinedGeom),
              countrySequence: countrySeq,
              legs: finalLegs,
              tollSummary: combinedToll,
              restrictions: combinedRestrictions,
              economicSummary: redact ? null : econ,
              routeConfidence: accuracy,
              doorToDoorVerified: !unverified && !anyApprox && doorToDoorVerified,
              dataSourceKind,
              providerId: adapter.providerId,
              providerVersion: adapter.providerVersion,
              freshnessUpdatedAt: nowIso,
              warnings: altWarnings,
              durationBreakdown: {
                ...flatBreakdown,
                trafficDelayMinutes: effectiveTrafficSummary.totalDelayMinutes ?? flatBreakdown.trafficDelayMinutes,
                calendarDurationMinutes: totalCalendarMinutes,
              },
              trafficSummary: effectiveTrafficSummary,
              weatherSummary: dyn.weatherSummary,
              environmentalFuelImpact: redact ? { ...environmentalFuelImpact, costDelta: null } : environmentalFuelImpact,
              driverCompliance: effectiveDriverCompliance,
              waitEvents: dyn.waitEventsSummary.events,
              timeDependentTollReevaluated: dyn.timeDependentTollReevaluated,
              recalculationReport: dyn.recalculationReport,
              scenarios: redact ? null : scenarios,
              statusMatrix,
              ...(dynamicContext ? { dynamicContext } : {}),
            });
          }

          const alternatives = deduplicateAndTagAlternatives(rawBuiltAlternatives, request.objectives, redact);
          const selected = alternatives.find(a => a.isRecommended) ?? null;

          const hasPartial =
            alternatives.some(
              a =>
                !canRecommendRoute(a)
                || a.tollSummary.coverageStatus === 'PARTIAL'
                || a.tollSummary.coverageStatus === 'UNAVAILABLE'
                || !a.restrictions.vehicleRestrictionsChecked
                || a.routeConfidence === 'APPROXIMATE_CITY_LEVEL_ROUTE'
                || a.routeConfidence === 'UNAVAILABLE',
            );

          const response: RouteCalculateResponse = {
            status: alternatives.length === 0 ? 'UNAVAILABLE' : hasPartial ? 'PARTIAL' : 'OK',
            snapshotId: null,
            requestId: null,
            evaluatedAt: nowIso,
            cpieEngineVersion: '0.1.0',
            providerUsed: adapter.providerId,
            fallbackUsed,
            dataSourceKind,
            ...(effectiveProvEvidence ? { provenanceEvidence: effectiveProvEvidence } : {}),
            cacheHit: false,
            vehicleProfile,
            alternatives,
            selectedAlternativeId: selected?.alternativeId ?? null,
            ambiguousLocations: [],
            quotaRemaining: this.quota.getRemaining(options.tenantId, dayUtc, options.dailyBudget),
            billingBreakdown,
            warnings: Array.from(new Set(alternatives.flatMap(a => a.warnings))),
            errorCode: null,
          };

          if (!redact) {
            const nextBoundaryMs = computeNextTariffAndBanBoundaryMs({
              nowMs,
              timeZone: depTz,
            });
            const wxValidDates = alternatives
              .flatMap(a => [
                a.weatherSummary?.provenance?.validTo ?? null,
                ...(a.weatherSummary?.samples.map(s => s.provenance?.validTo ?? null) ?? []),
              ])
              .map(v => (v ? Date.parse(v) : NaN))
              .filter(ms => Number.isFinite(ms) && ms >= nowMs);
            const forecastValidUntilMs = wxValidDates.length > 0 ? Math.min(...wxValidDates) : null;
            const baseEffectiveTtl = computeEffectiveCacheTtlSeconds({
              providerTtlSeconds: cap.cacheTtlSeconds,
              nowMs,
              nextTariffBoundaryMs: nextBoundaryMs,
              forecastValidUntilMs,
            });
          const observed = Date.parse(options.liveDynamicContext?.ibbObservedAtIso ?? '');
          const remaining = Math.floor((observed + 45 * 60_000 - nowMs) / 1000);
          const effectiveTtl = options.liveDynamicContext?.ibbLiveTrafficIndex != null && request.includeTraffic !== false
            ? Math.min(baseEffectiveTtl, 300, remaining)
            : baseEffectiveTtl;
          if (effectiveTtl > 0 && !(observed > nowMs)) await this.cache.set(cacheKey, response, effectiveTtl, nowMs);
          }

          return response;
        } catch (err) {
          lastError =
            err instanceof RoutingProviderError
              ? err
              : new RoutingProviderError('UPSTREAM_ERROR', adapter.providerId, String(err), false);
          if (lastError.code === 'QUOTA_EXCEEDED' || !request.allowFallbackProvider || aIdx === adapters.length - 1) {
            break;
          }
        }
      }

      return {
        status: lastError?.code === 'QUOTA_EXCEEDED' ? 'BUDGET_EXHAUSTED' : 'UNAVAILABLE',
        snapshotId: null,
        requestId: null,
        evaluatedAt: nowIso,
        cpieEngineVersion: '0.1.0',
        providerUsed: lastError?.providerId ?? null,
        fallbackUsed: adapters.length > 1,
        dataSourceKind: 'UNAVAILABLE',
        cacheHit: false,
        vehicleProfile,
        alternatives: [],
        selectedAlternativeId: null,
        ambiguousLocations: [],
        quotaRemaining: this.quota.getRemaining(options.tenantId, dayUtc, options.dailyBudget),
        warnings: [lastError?.message ?? 'ROUTING_UNAVAILABLE'],
        errorCode: lastError?.code ?? 'UPSTREAM_ERROR',
      };
    });
  }

  async compareReturnLoads(
    request: RouteReturnCompareRequest,
    options: EngineCalculateOptions,
  ): Promise<RouteReturnCompareResponse> {
    const nowIso = options.nowIso ?? new Date().toISOString();
    const dayUtc = nowIso.slice(0, 10);
    const adapters = this.resolveAdapterOrder(request.preferredProvider, true);
    const redact = Boolean(options.finance?.restrictedByRole);

    const failResponse = (status: RouteReturnCompareResponse['status'], warning: string): RouteReturnCompareResponse => ({
      status,
      comparable: false,
      economicScope: 'UNAVAILABLE',
      currency: request.currency,
      providerUsed: null,
      dataSourceKind: 'UNAVAILABLE',
      scenarioA: {
        label: 'OUTBOUND_PLUS_EMPTY_RETURN',
        totalKm: null,
        emptyKm: null,
        loadedKm: null,
        drivingMinutes: null,
        tollAmount: null,
        totalCost: null,
        profit: null,
        outboundLegCost: null,
        emptyReturnLegCost: null,
        legs: [],
      },
      scenarioB: {
        label: 'OUTBOUND_PLUS_RETURN_LOAD',
        totalKm: null,
        emptyKm: null,
        loadedKm: null,
        drivingMinutes: null,
        tollAmount: null,
        totalCost: null,
        profit: null,
        outboundLegCost: null,
        returnApproachLegCost: null,
        returnLoadedLegCost: null,
        returnPostEmptyLegCost: null,
        legs: [],
      },
      comparison: {
        incrementalReturnRevenue: null,
        fuelDeltaCost: null,
        tollDeltaCost: null,
        driverDeltaCost: null,
        totalKmDelta: null,
        avoidedEmptyKm: null,
        extraDrivingMinutes: null,
        totalTripProfitWithReturn: null,
        returnContributionProfit: null,
        profitPerKm: null,
        profitPerVehicleDay: null,
        sharedVignetteSavings: null,
        redactedByRole: redact,
      },
      warnings: [warning],
    });

    if (adapters.length === 0) {
      return failResponse('PROVIDER_UNCONFIGURED', 'NO_CONFIGURED_ROUTING_PROVIDER');
    }

    const adapter = adapters[0];
    const cap = adapter.getCapability();
    const dataSourceKind: DataSourceKind = cap.isSyntheticTestOnly ? 'FIXTURE_SYNTHETIC' : 'LIVE_PROVIDER';
    const baseAsset: VehicleProfileAssetInput = options.vehicleAsset ?? {
      vehicleId: request.vehicleId ?? null,
      trailerId: request.trailerId ?? null,
      payloadKg: request.outboundPayloadKg,
    };

    try {
      if (this.quota.getRemaining(options.tenantId, dayUtc, options.dailyBudget) < 6) {
        return failResponse('UNAVAILABLE', 'QUOTA_EXCEEDED');
      }
      const retBeforeAttemptHook = (rec: {
        providerId: RoutingProviderId;
        operation: RoutingBillingOperation;
        units: number;
        isRetry: boolean;
        isFallback: boolean;
      }) =>
        this.quota.consume(options.tenantId, dayUtc, rec.units, options.dailyBudget, rec.operation, {
          isRetry: rec.isRetry,
          isFallback: rec.isFallback,
        });
      const retBillingHook = async (rec: BillingAttemptRecord) => {
        await options.onBillableCall?.(rec);
      };
      const [
        outboundStart,
        outboundPickup,
        outboundDelivery,
        returnPickup,
        returnDelivery,
        finalTarget,
      ] = await Promise.all([
        this.resolveEndpoint(request.outboundStartLocation, adapter, nowIso, retBillingHook, false, retBeforeAttemptHook),
        this.resolveEndpoint(request.outboundPickupLocation, adapter, nowIso, retBillingHook, false, retBeforeAttemptHook),
        this.resolveEndpoint(request.outboundDeliveryLocation, adapter, nowIso, retBillingHook, false, retBeforeAttemptHook),
        this.resolveEndpoint(request.returnPickupLocation, adapter, nowIso, retBillingHook, false, retBeforeAttemptHook),
        this.resolveEndpoint(request.returnDeliveryLocation, adapter, nowIso, retBillingHook, false, retBeforeAttemptHook),
        this.resolveEndpoint(request.finalTargetLocation, adapter, nowIso, retBillingHook, false, retBeforeAttemptHook),
      ]);

      const outboundDepart = request.outboundDepartureAt ?? nowIso;

      const dynamicWarnings: string[] = [];
      const liveCtx = options.liveDynamicContext;
      const nowMs = Date.parse(nowIso);

      const routeSingleLeg = async (
        legId: string,
        legKind: RouteLeg['legKind'],
        sequence: number,
        origin: ResolvedLocation,
        destination: ResolvedLocation,
        payloadKg: number,
        departIso: string,
      ): Promise<RouteLeg> => {
        const profile = buildTruckRouteProfile({ ...baseAsset, payloadKg });
        // Same coordinates + not different addresses -> zero-distance leg (e.g., return delivery IS final target)
        const sameCitySamePoint =
          origin.city && destination.city
          && origin.city === destination.city
          && origin.lat === destination.lat
          && origin.lng === destination.lng
          && origin.normalizedAddress === destination.normalizedAddress;

        if (sameCitySamePoint) {
          return {
            legId,
            legKind,
            sequence,
            origin,
            destination,
            payloadKg,
            isLoaded: payloadKg > 0,
            vehicleProfileHash: profile.profileVersionHash,
            distanceKm: 0,
            drivingMinutes: 0,
            calendarDurationMinutes: 0,
            departureAt: departIso,
            arrivalAt: departIso,
            driverRestIncluded: false,
            deliveryFeasibilityStatus: 'UNVERIFIED_DRIVER_REST_NOT_CALCULATED',
            geometry: [],
            geometryFingerprint: 'ZERO_SAME_TERMINAL',
            countryBreakdown: [],
            segments: [],
            tollSummary: evaluateTolls({
              rawEvents: [],
              countryStats: origin.countryCode
                ? [{ countryCode: origin.countryCode, distanceKm: 0, tollRoadKm: 0, freeRoadKm: 0, unknownTollKm: 0, explicitlyVerifiedFree: true }]
                : [],
              targetCurrency: request.currency,
              day: dayUtc,
              exchange: options.finance?.exchange ?? [],
              existingVignettes: request.existingVignettes,
              providerCapability: cap,
            }),
            restrictions: evaluateRouteRestrictions({ profile, providerCapability: cap, providerSignals: [] }),
            providerId: adapter.providerId,
            providerVersion: adapter.providerVersion,
            dataSourceKind,
          };
        }

        if (this.quota.getRemaining(options.tenantId, dayUtc, options.dailyBudget) < 1) {
          throw new RoutingProviderError('QUOTA_EXCEEDED', adapter.providerId, 'Daily routing quota exceeded', false);
        }

        const res = await this.executor.executeWithResilience(
          adapter.providerId,
          signal =>
            adapter.calculateTruckLeg(
              {
                origin,
                destination,
                profile,
                departureAtIso: departIso,
                objectives: ['FASTEST'],
                avoidTolls: false,
                avoidFerry: false,
                avoidCountries: [],
                currency: request.currency,
              },
              signal,
            ),
          { operation: 'ROUTE_LEG', units: 1, beforeAttempt: retBeforeAttemptHook, onAttempt: retBillingHook },
        );
        const builtLeg = this.buildLegFromRaw({
          legId,
          legKind,
          sequence,
          origin,
          destination,
          payloadKg,
          profile,
          departureAtIso: departIso,
          dwellMinutes: 0,
          raw: res.alternatives[0],
          providerId: adapter.providerId,
          providerVersion: res.providerVersion,
          dataSourceKind: res.dataSourceKind,
          provenanceEvidence: res.provenanceEvidence,
          capability: cap,
          targetCurrency: request.currency,
          day: dayUtc,
          finance: options.finance ?? null,
          existingVignettes: request.existingVignettes,
        });

        if (!liveCtx || builtLeg.geometry.length === 0) {
          return builtLeg;
        }
        const istShare = computeIstanbulRouteShare(builtLeg.geometry, builtLeg.distanceKm, builtLeg.drivingMinutes);
        const depMs = Date.parse(departIso);
        const departureHoursAhead = Number.isFinite(depMs) && Number.isFinite(nowMs) ? Math.max(0, (depMs - nowMs) / 3_600_000) : 0;
        const localIso = formatLocalIsoInTimeZone(departIso, 'Europe/Istanbul');
        const localHour = Number(localIso.slice(11, 13)) || 12;
        const depDay = new Date(Number.isFinite(depMs) ? depMs : nowMs).getUTCDay();
        const isWeekend = depDay === 0 || depDay === 6;
        const ibbObsMs = liveCtx.ibbObservedAtIso ? Date.parse(liveCtx.ibbObservedAtIso) : NaN;
        const liveIndexAgeMinutes = Number.isFinite(ibbObsMs) && Number.isFinite(nowMs) ? Math.max(0, (nowMs - ibbObsMs) / 60_000) : null;
        const segsAlreadyEmbedTraffic = builtLeg.segments.some(s => s.trafficDelayIncludedInEta);

        const trafficEval = evaluateTurkishTrafficDelay({
          baseDrivingMinutes: builtLeg.drivingMinutes,
          scopedDrivingMinutes: istShare.istanbulEstimatedMinutes,
          alreadyEmbeddedInEta: segsAlreadyEmbedTraffic,
          liveTrafficIndex: istShare.touchesIstanbul ? (liveCtx.ibbLiveTrafficIndex ?? null) : null,
          liveIndexAgeMinutes,
          localHour,
          isWeekend,
          departureHoursAhead,
        });

        if (!trafficEval.doubleCountPrevented && trafficEval.speedBasis === 'CITYWIDE_INDEX_PROXY' && trafficEval.additionalDelayMinutes > 0) {
          const extraMin = trafficEval.additionalDelayMinutes;
          const nextCal = builtLeg.calendarDurationMinutes + extraMin;
          dynamicWarnings.push(`DYNAMIC_TRAFFIC_PROXY:IBB_SCOPED_IST_${istShare.istanbulEstimatedKm}KM_+${extraMin}M`);
          return {
            ...builtLeg,
            calendarDurationMinutes: nextCal,
            arrivalAt: addMinutesIso(builtLeg.arrivalAt, extraMin),
            durationBreakdown: builtLeg.durationBreakdown
              ? {
                  ...builtLeg.durationBreakdown,
                  trafficDelayMinutes: (builtLeg.durationBreakdown.trafficDelayMinutes ?? 0) + extraMin,
                  calendarDurationMinutes: nextCal,
                }
              : undefined,
          };
        }
        if (trafficEval.doubleCountPrevented) {
          dynamicWarnings.push('DYNAMIC_TRAFFIC_DOUBLE_COUNT_PREVENTED');
        }
        return builtLeg;
      };

      const outboundLeg = await routeSingleLeg(
        'ret-outbound',
        'LOADED_HAUL',
        0,
        outboundPickup.resolved,
        outboundDelivery.resolved,
        request.outboundPayloadKg,
        outboundDepart,
      );
      const returnDepart = request.returnDepartureAt ?? outboundLeg.arrivalAt;
      const emptyReturnLeg = await routeSingleLeg(
        'ret-empty-a',
        'BASELINE_EMPTY_RETURN',
        1,
        outboundDelivery.resolved,
        finalTarget.resolved,
        0,
        returnDepart,
      );
      const returnApproachLeg = await routeSingleLeg(
        'ret-approach-b',
        'RETURN_EMPTY_APPROACH',
        1,
        outboundDelivery.resolved,
        returnPickup.resolved,
        0,
        returnDepart,
      );
      const returnLoadedLeg = await routeSingleLeg(
        'ret-loaded-b',
        'RETURN_LOADED_HAUL',
        2,
        returnPickup.resolved,
        returnDelivery.resolved,
        request.returnPayloadKg,
        returnApproachLeg.arrivalAt,
      );
      const returnPostEmptyLeg = await routeSingleLeg(
        'ret-post-b',
        'RETURN_POST_EMPTY',
        3,
        returnDelivery.resolved,
        finalTarget.resolved,
        0,
        returnLoadedLeg.arrivalAt,
      );

      // Keep outboundStart referenced cleanly if separate approach was given
      void outboundStart;

      const cmp = compareReturnLoadRoutes({
        outboundLeg,
        emptyReturnLeg,
        returnApproachLeg,
        returnLoadedLeg,
        returnPostEmptyLeg,
        outboundRevenue: request.outboundRevenue,
        outboundCurrency: request.outboundCurrency,
        returnRevenue: request.returnRevenue,
        returnCurrency: request.returnCurrency,
        outboundPayloadKg: request.outboundPayloadKg,
        returnPayloadKg: request.returnPayloadKg,
        finance: options.finance ?? null,
        evaluatedAt: nowIso,
        providerLabel: adapter.providerId,
        isFixture: cap.isSyntheticTestOnly,
      });

      // SPRINT-FIX-04: Evaluate active road closures per leg in compareReturnLoads for parity with calculateRoutes!
      let returnRouteBlockedByClosure = false;
      if (liveCtx && (liveCtx.roadClosures?.length ?? 0) > 0) {
        const allRetLegs = [outboundLeg, emptyReturnLeg, returnApproachLeg, returnLoadedLeg, returnPostEmptyLeg];
        for (const rLeg of allRetLegs) {
          if (rLeg.distanceKm <= 0) continue;
          const legRoads = Array.from(new Set(rLeg.segments.map(s => s.roadName).filter((n): n is string => Boolean(n))));
          const legPlates = extractRouteTurkeyProvincePlates(rLeg.geometry);
          const legCl = evaluateRoadClosuresAndRestrictions({
            routeProvincePlates: legPlates,
            roadNames: legRoads,
            closures: liveCtx.roadClosures ?? [],
            nowIso,
            checkedDimensions: rLeg.restrictions.checkedDimensions,
          });
          for (const cw of legCl.warnings) dynamicWarnings.push(cw);
          if (!legCl.routeEligible) {
            returnRouteBlockedByClosure = true;
            dynamicWarnings.push(`LEG_BLOCKED_BY_CLOSURE:${rLeg.legId}`);
          }
        }
        if (returnRouteBlockedByClosure) {
          dynamicWarnings.push('ROUTE_INELIGIBLE_BLOCKING_CLOSURE');
        }
      }

      return {
        status: returnRouteBlockedByClosure ? 'PARTIAL' : (cmp.comparable ? 'OK' : 'PARTIAL'),
        comparable: returnRouteBlockedByClosure ? false : cmp.comparable,
        economicScope: cmp.economicScope,
        currency: cmp.currency,
        providerUsed: adapter.providerId,
        dataSourceKind,
        scenarioA: cmp.scenarioA,
        scenarioB: cmp.scenarioB,
        comparison: cmp.comparison,
        warnings: [...new Set(dynamicWarnings)],
      };
    } catch (err) {
      return failResponse('UNAVAILABLE', err instanceof Error ? err.message : 'RETURN_ROUTING_FAILED');
    }
  }
}
