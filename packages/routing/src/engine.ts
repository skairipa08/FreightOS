import type {
  DataSourceKind,
  GeocodeRequest,
  GeocodeResponse,
  ProviderCapability,
  ProviderHealth,
  ResolvedLocation,
  RouteAlternative,
  RouteCalculateRequest,
  RouteCalculateResponse,
  RouteLeg,
  RouteRestrictions,
  RouteReturnCompareRequest,
  RouteReturnCompareResponse,
  RouteSegment,
  RoutingLocationInput,
  RoutingProviderId,
  TollChargeEvent,
  TollSummary,
  TruckRouteProfile,
} from '@freightos/contracts';
import type {
  AdapterRawRouteAlternative,
  AdapterRouteLegResult,
  RoutingProviderAdapter,
} from './adapters/types';
import {
  COUNTRY_TOLL_COVERAGE_MATRIX,
  DEFAULT_PROVIDER_CAPABILITIES,
} from './capabilities';
import {
  compareReturnLoadRoutes,
  deduplicateAndTagAlternatives,
  evaluateAlternativeEconomics,
  type RoutingFinanceContext,
} from './cpie-bridge';
import {
  areSameCityDifferentAddresses,
  buildRouteCacheKey,
  computeGeometryFingerprint,
} from './policy';
import {
  ProviderExecutor,
  QuotaTracker,
  RoutingProviderError,
} from './resilience';
import { evaluateTolls } from './toll-engine';
import {
  buildTruckRouteProfile,
  evaluateRouteRestrictions,
  type VehicleProfileAssetInput,
} from './vehicle-profile';

export interface RouteCacheStore {
  get(cacheKey: string, nowMs: number): Promise<RouteCalculateResponse | null>;
  set(cacheKey: string, value: RouteCalculateResponse, ttlSeconds: number, nowMs: number): Promise<void>;
}

export class InMemoryRouteCache implements RouteCacheStore {
  private readonly entries = new Map<string, { value: RouteCalculateResponse; expiresAtMs: number }>();

  async get(cacheKey: string, nowMs: number): Promise<RouteCalculateResponse | null> {
    const entry = this.entries.get(cacheKey);
    if (!entry) return null;
    if (nowMs >= entry.expiresAtMs) {
      this.entries.delete(cacheKey);
      return null;
    }
    return entry.value;
  }

  async set(cacheKey: string, value: RouteCalculateResponse, ttlSeconds: number, nowMs: number): Promise<void> {
    if (ttlSeconds <= 0) return;
    this.entries.set(cacheKey, {
      value,
      expiresAtMs: nowMs + ttlSeconds * 1000,
    });
  }

  clear(): void {
    this.entries.clear();
  }
}

export interface EngineCalculateOptions {
  tenantId: string;
  nowIso?: string;
  vehicleAsset?: VehicleProfileAssetInput;
  finance?: RoutingFinanceContext | null;
  dailyBudget?: number;
}

export interface EngineStatus {
  primaryProvider: RoutingProviderId | null;
  fallbackProvider: RoutingProviderId | null;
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
  return evaluateTolls({
    rawEvents: allEvents,
    countryStats: Array.from(statsMap.values()),
    targetCurrency: params.targetCurrency,
    day: params.day,
    exchange: params.finance?.exchange ?? [],
    existingVignettes: params.existingVignettes,
    providerCapability: params.providerCapability,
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
  private primaryProvider: RoutingProviderId | null;
  private fallbackProvider: RoutingProviderId | null;

  constructor(options: {
    adapters?: RoutingProviderAdapter[];
    primaryProvider?: RoutingProviderId | null;
    fallbackProvider?: RoutingProviderId | null;
    executor?: ProviderExecutor;
    quota?: QuotaTracker;
    cache?: RouteCacheStore;
  } = {}) {
    for (const adapter of options.adapters ?? []) {
      this.adapters.set(adapter.providerId, adapter);
    }
    this.primaryProvider = options.primaryProvider ?? null;
    this.fallbackProvider = options.fallbackProvider ?? null;
    this.executor = options.executor ?? new ProviderExecutor();
    this.quota = options.quota ?? new QuotaTracker(500);
    this.cache = options.cache ?? new InMemoryRouteCache();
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
    options: { tenantId: string; dailyBudget?: number; nowIso?: string },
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
    if (!this.quota.consume(options.tenantId, dayUtc, 1, options.dailyBudget)) {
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
    const res = await this.executor.coalesce(sfKey, () =>
      this.executor.executeWithResilience(adapter.providerId, signal => adapter.geocode(request.location, signal)),
    );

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
  ): Promise<{ resolved: ResolvedLocation; status: 'RESOLVED' | 'AMBIGUOUS' | 'APPROXIMATE' | 'UNAVAILABLE' }> {
    const r = await this.executor.executeWithResilience(adapter.providerId, signal => adapter.geocode(loc, signal));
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

    let runningMins = 0;
    const segments: RouteSegment[] = raw.segments.map((seg, idx) => {
      runningMins += seg.drivingMinutes + (seg.borderWaitMinutes ?? 0);
      const eta = addMinutesIso(departureAtIso, runningMins);
      return {
        segmentId: seg.segmentId || `${legId}-seg-${idx}`,
        sequence: seg.sequence ?? idx,
        countryCode: seg.countryCode.toUpperCase(),
        roadName: seg.roadName,
        roadClass: seg.roadClass,
        isTollRoad: seg.isTollRoad,
        distanceKm: seg.distanceKm,
        drivingMinutes: seg.drivingMinutes,
        estimatedArrivalAt: eta,
        trafficDelayIncludedInEta: seg.trafficDelayIncludedInEta,
        trafficDelayMinutesIncluded: seg.trafficDelayMinutesIncluded,
        elevationGainM: seg.elevationGainM,
        averageGradePct: seg.averageGradePct,
        // Sprint 09.5 principle: weather sampled at segment ETA, never departure time
        weatherSampleAtIso: eta,
        weatherCondition: null,
        windSpeedKmh: null,
        windDirectionDeg: null,
        borderWaitMinutes: seg.borderWaitMinutes,
      };
    });

    const borderMins = segments.reduce((s, seg) => s + (seg.borderWaitMinutes ?? 0), 0);
    const calendarDurationMinutes = raw.drivingMinutes + dwellMinutes + borderMins;
    const arrivalAt = addMinutesIso(departureAtIso, calendarDurationMinutes);

    const tollSummary = evaluateTolls({
      rawEvents: raw.tollEvents,
      countryStats: raw.countryStats,
      targetCurrency,
      day,
      exchange: finance?.exchange ?? [],
      existingVignettes,
      providerCapability: capability,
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
          isRecommended: true,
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
          selectedAlternativeId: alt.alternativeId,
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
    const cacheKey = buildRouteCacheKey({
      origin: originLocInput,
      pickup: request.pickupLocation,
      delivery: request.deliveryLocation,
      waypoints: request.waypoints,
      vehicleProfileHash: vehicleProfile.profileVersionHash,
      payloadKg: request.payloadKg,
      departureBucketIso: departureIso,
      objectives: request.objectives,
      avoidTolls: request.avoidTolls,
      avoidFerry: request.avoidFerry,
      avoidCountries: request.avoidCountries,
      providerId: primaryAdapter.providerId,
      providerVersion: primaryAdapter.providerVersion,
    });

    const cached = await this.cache.get(cacheKey, nowMs);
    if (cached && !options.finance?.restrictedByRole) {
      return {
        ...cached,
        cacheHit: true,
        quotaRemaining: this.quota.getRemaining(options.tenantId, dayUtc, options.dailyBudget),
      };
    }

    return this.executor.coalesce(`calc:${options.tenantId}:${cacheKey}:${redact ? 'R' : 'F'}`, async () => {
      let lastError: RoutingProviderError | null = null;

      for (let aIdx = 0; aIdx < adapters.length; aIdx += 1) {
        const adapter = adapters[aIdx];
        const cap = adapter.getCapability();
        const fallbackUsed = aIdx > 0;

        if (!this.quota.consume(options.tenantId, dayUtc, 1, options.dailyBudget)) {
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
            warnings: ['TENANT_DAILY_ROUTING_BUDGET_EXHAUSTED'],
            errorCode: 'QUOTA_EXCEEDED',
          };
        }

        try {
          const ambiguousLocations: RouteCalculateResponse['ambiguousLocations'] = [];
          const hasStart = Boolean(request.vehicleStartLocation);
          const [startRes, pickupRes, deliveryRes, ...waypointRes] = await Promise.all([
            hasStart ? this.resolveEndpoint(request.vehicleStartLocation!, adapter, nowIso) : Promise.resolve(null),
            this.resolveEndpoint(request.pickupLocation, adapter, nowIso),
            this.resolveEndpoint(request.deliveryLocation, adapter, nowIso),
            ...request.waypoints.map(wp => this.resolveEndpoint(wp.location, adapter, nowIso)),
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
            const legProfile = buildTruckRouteProfile({
              ...baseAsset,
              payloadKg: spec.payloadKg,
              adrClass: request.adrClass ?? baseAsset.adrClass,
              adrTunnelCode: request.adrTunnelCode ?? baseAsset.adrTunnelCode,
            });
            const r = await this.executor.executeWithResilience(adapter.providerId, signal =>
              adapter.calculateTruckLeg(
                {
                  origin: spec.origin,
                  destination: spec.destination,
                  profile: legProfile,
                  departureAtIso: departureIso,
                  objectives: request.objectives,
                  avoidTolls: request.avoidTolls,
                  avoidFerry: request.avoidFerry,
                  avoidCountries: request.avoidCountries,
                  currency: request.currency,
                },
                signal,
              ),
            );
            legProviderResults.push(r);
          }

          // Combine alternative i across legs (using primary leg's alternative count, never fabricating more alternatives than provider returned)
          const loadedLegIdx = legSpecs.findIndex(l => l.payloadKg > 0 || l.legKind === 'LOADED_HAUL');
          const primaryRawAlts = legProviderResults[loadedLegIdx >= 0 ? loadedLegIdx : 0].alternatives;
          const rawBuiltAlternatives: RouteAlternative[] = [];
          const dataSourceKind: DataSourceKind = cap.isSyntheticTestOnly ? 'FIXTURE_SYNTHETIC' : 'LIVE_PROVIDER';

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
                capability: cap,
                targetCurrency: request.currency,
                day: dayUtc,
                finance: options.finance ?? null,
                existingVignettes: request.existingVignettes,
              });
              builtLegs.push(leg);
              cursorIso = leg.arrivalAt;
            }

            const combinedToll = combineLegTolls({
              legs: builtLegs,
              targetCurrency: request.currency,
              day: dayUtc,
              finance: options.finance ?? null,
              existingVignettes: request.existingVignettes,
              providerCapability: cap,
            });

            const combinedRestrictions = mergeRestrictions(builtLegs.map(l => l.restrictions));
            const totalDistanceKm = Number(builtLegs.reduce((s, l) => s + l.distanceKm, 0).toFixed(2));
            const emptyDistanceKm = Number(builtLegs.filter(l => !l.isLoaded).reduce((s, l) => s + l.distanceKm, 0).toFixed(2));
            const loadedDistanceKm = Number(builtLegs.filter(l => l.isLoaded).reduce((s, l) => s + l.distanceKm, 0).toFixed(2));
            const totalDrivingMinutes = builtLegs.reduce((s, l) => s + l.drivingMinutes, 0);
            const totalCalendarMinutes = builtLegs.reduce((s, l) => s + l.calendarDurationMinutes, 0);
            const combinedGeom = builtLegs.flatMap(l => l.geometry);
            const countrySeq: string[] = [];
            for (const l of builtLegs) {
              for (const cb of l.countryBreakdown) {
                if (countrySeq[countrySeq.length - 1] !== cb.countryCode) {
                  countrySeq.push(cb.countryCode);
                }
              }
            }

            const anyApprox = builtLegs.some(l => l.origin.approximateWarning || l.destination.approximateWarning);
            const doorToDoorVerified = builtLegs.every(l => l.origin.doorToDoorVerified && l.destination.doorToDoorVerified);

            const econ = evaluateAlternativeEconomics({
              legs: builtLegs,
              tollSummary: combinedToll,
              revenue: request.revenue ?? null,
              revenueCurrency: request.revenueCurrency ?? request.currency,
              finance: options.finance ?? null,
              evaluatedAt: nowIso,
              providerLabel: adapter.providerId,
              isFixture: cap.isSyntheticTestOnly,
            });

            const primaryRaw = primaryRawAlts[altIdx];
            const altWarnings = Array.from(new Set([
              ...primaryRaw.warnings,
              ...(anyApprox ? ['CITY_LEVEL_APPROXIMATE_ENDPOINT_NOT_DOOR_TO_DOOR'] : []),
              ...(!combinedRestrictions.vehicleRestrictionsChecked ? ['VEHICLE_RESTRICTIONS_INCOMPLETE'] : []),
              ...(combinedToll.coverageStatus === 'PARTIAL' ? ['TOLL_COVERAGE_PARTIAL'] : []),
              ...(combinedToll.coverageStatus === 'UNAVAILABLE' ? ['TOLL_DATA_UNAVAILABLE'] : []),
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
              legs: builtLegs,
              tollSummary: combinedToll,
              restrictions: combinedRestrictions,
              economicSummary: redact ? null : econ,
              routeConfidence: anyApprox ? 'APPROXIMATE_CITY_LEVEL_ROUTE' : 'VERIFIED_TRUCK_ROUTE',
              doorToDoorVerified,
              dataSourceKind,
              providerId: adapter.providerId,
              providerVersion: adapter.providerVersion,
              freshnessUpdatedAt: nowIso,
              warnings: altWarnings,
            });
          }

          const alternatives = deduplicateAndTagAlternatives(rawBuiltAlternatives, request.objectives, redact);
          const selected = alternatives.find(a => a.isRecommended) ?? alternatives[0] ?? null;

          const hasPartial =
            alternatives.some(
              a =>
                a.tollSummary.coverageStatus === 'PARTIAL'
                || a.tollSummary.coverageStatus === 'UNAVAILABLE'
                || !a.restrictions.vehicleRestrictionsChecked
                || a.routeConfidence === 'APPROXIMATE_CITY_LEVEL_ROUTE',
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
            cacheHit: false,
            vehicleProfile,
            alternatives,
            selectedAlternativeId: selected?.alternativeId ?? null,
            ambiguousLocations: [],
            quotaRemaining: this.quota.getRemaining(options.tenantId, dayUtc, options.dailyBudget),
            warnings: Array.from(new Set(alternatives.flatMap(a => a.warnings))),
            errorCode: null,
          };

          if (!redact) {
            await this.cache.set(cacheKey, response, cap.cacheTtlSeconds, nowMs);
          }

          return response;
        } catch (err) {
          lastError =
            err instanceof RoutingProviderError
              ? err
              : new RoutingProviderError('UPSTREAM_ERROR', adapter.providerId, String(err), false);
          if (!request.allowFallbackProvider || aIdx === adapters.length - 1) {
            break;
          }
        }
      }

      return {
        status: 'UNAVAILABLE',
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
      const [
        outboundStart,
        outboundPickup,
        outboundDelivery,
        returnPickup,
        returnDelivery,
        finalTarget,
      ] = await Promise.all([
        this.resolveEndpoint(request.outboundStartLocation, adapter, nowIso),
        this.resolveEndpoint(request.outboundPickupLocation, adapter, nowIso),
        this.resolveEndpoint(request.outboundDeliveryLocation, adapter, nowIso),
        this.resolveEndpoint(request.returnPickupLocation, adapter, nowIso),
        this.resolveEndpoint(request.returnDeliveryLocation, adapter, nowIso),
        this.resolveEndpoint(request.finalTargetLocation, adapter, nowIso),
      ]);

      const outboundDepart = request.outboundDepartureAt ?? nowIso;
      const returnDepart = request.returnDepartureAt ?? addMinutesIso(outboundDepart, 24 * 60);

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

        if (!this.quota.consume(options.tenantId, dayUtc, 1, options.dailyBudget)) {
          throw new RoutingProviderError('QUOTA_EXCEEDED', adapter.providerId, 'Daily routing quota exceeded', false);
        }

        const res = await this.executor.executeWithResilience(adapter.providerId, signal =>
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
        );
        return this.buildLegFromRaw({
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
          dataSourceKind,
          capability: cap,
          targetCurrency: request.currency,
          day: dayUtc,
          finance: options.finance ?? null,
          existingVignettes: request.existingVignettes,
        });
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

      return {
        status: cmp.comparable ? 'OK' : 'PARTIAL',
        comparable: cmp.comparable,
        economicScope: cmp.economicScope,
        currency: cmp.currency,
        providerUsed: adapter.providerId,
        dataSourceKind,
        scenarioA: cmp.scenarioA,
        scenarioB: cmp.scenarioB,
        comparison: cmp.comparison,
        warnings: [],
      };
    } catch (err) {
      return failResponse('UNAVAILABLE', err instanceof Error ? err.message : 'RETURN_ROUTING_FAILED');
    }
  }
}
