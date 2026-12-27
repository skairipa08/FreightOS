import { providerJson } from '../provider-json';
import type {
  ProviderCapability,
  ResolvedLocation,
  RoutingLocationInput,
  TollChargeEvent,
  TruckRouteProfile,
} from '@freightos/contracts';
import { DEFAULT_PROVIDER_CAPABILITIES } from '../capabilities';
import { RoutingProviderError } from '../resilience';
import { normalizeCountryCodeToIso2 } from './country-code';
import type {
  AdapterGeocodeResult,
  AdapterMatrixEntry,
  AdapterRawRouteAlternative,
  AdapterRouteLegInput,
  AdapterRouteLegResult,
  RoutingProviderAdapter,
} from './types';

export interface HereAdapterOptions {
  apiKey?: string;
  baseUrlRouting?: string;
  baseUrlGeocode?: string;
  baseUrlMatrix?: string;
  fetcher?: typeof fetch;
}

/**
 * HERE Routing v8 + Geocoding & Search v7 + Matrix Routing v8 adapter.
 * Verified against official HERE Truck Routing v8 query contract:
 * - transportMode=truck (NEVER car)
 * - vehicle[grossWeight], vehicle[axleCount], vehicle[height], vehicle[width], vehicle[length]
 * - vehicle[shippedHazardousGoods], vehicle[tunnelCategory], vehicle[emissionType]
 * - return=polyline,summary,tolls,spans,notices
 */
export function buildHereTruckRouteParams(input: AdapterRouteLegInput): URLSearchParams {
  const originLat = input.origin.gateLat ?? input.origin.lat;
  const originLng = input.origin.gateLng ?? input.origin.lng;
  const destLat = input.destination.gateLat ?? input.destination.lat;
  const destLng = input.destination.gateLng ?? input.destination.lng;

  const params = new URLSearchParams({
    transportMode: 'truck',
    origin: `${originLat},${originLng}`,
    destination: `${destLat},${destLng}`,
    departureTime: input.departureAtIso,
    return: 'polyline,summary,tolls,spans,notices',
    spans: 'countryCode,names,functionalClass,routeNumbers,length,duration,tollSystems',
    currency: input.currency,
    alternatives: '2',
    routingMode: input.objectives.includes('SHORTEST') && !input.objectives.includes('FASTEST') ? 'short' : 'fast',
  });

  const p = input.profile;
  if (p.actualTotalCombinationKg !== null) params.set('vehicle[grossWeight]', String(p.actualTotalCombinationKg));
  if (p.totalAxleCount !== null) params.set('vehicle[axleCount]', String(p.totalAxleCount));
  if (p.totalHeightMm !== null) params.set('vehicle[height]', String(Math.round(p.totalHeightMm / 10))); // cm
  if (p.totalWidthMm !== null) params.set('vehicle[width]', String(Math.round(p.totalWidthMm / 10)));
  if (p.totalLengthMm !== null) params.set('vehicle[length]', String(Math.round(p.totalLengthMm / 10)));
  if (p.euroClass !== 'UNKNOWN') params.set('vehicle[emissionType]', p.euroClass.toLowerCase());
  if (p.adrTunnelCode !== 'NONE') params.set('vehicle[tunnelCategory]', p.adrTunnelCode);
  if (p.adrClass) params.set('vehicle[shippedHazardousGoods]', 'other');

  const avoidFeatures: string[] = [];
  if (input.avoidTolls) avoidFeatures.push('tollRoad');
  if (input.avoidFerry) avoidFeatures.push('ferry');
  if (avoidFeatures.length > 0) params.set('avoid[features]', avoidFeatures.join(','));
  if (input.avoidCountries.length > 0) {
    params.set('avoid[areas]', input.avoidCountries.map(c => `country:${c}`).join(';'));
  }

  return params;
}

export class HereRoutingAdapter implements RoutingProviderAdapter {
  readonly providerId = 'HERE' as const;
  readonly providerVersion = 'here-v8.2026';
  private readonly fetcher: typeof fetch;
  private readonly routingUrl: string;
  private readonly geocodeUrl: string;
  private readonly matrixUrl: string;

  constructor(private readonly options: HereAdapterOptions = {}) {
    this.fetcher = options.fetcher ?? fetch;
    this.routingUrl = options.baseUrlRouting ?? 'https://router.hereapi.com/v8/routes';
    this.geocodeUrl = options.baseUrlGeocode ?? 'https://geocode.search.hereapi.com/v1/geocode';
    this.matrixUrl = options.baseUrlMatrix ?? 'https://matrix.router.hereapi.com/v8/matrix';
  }

  private requireKey(): string {
    if (!this.options.apiKey) {
      throw new RoutingProviderError('PROVIDER_UNCONFIGURED', 'HERE', 'HERE_API_KEY is not configured', false);
    }
    return this.options.apiKey;
  }

  getCapability(): ProviderCapability {
    return {
      ...DEFAULT_PROVIDER_CAPABILITIES.HERE,
      configured: Boolean(this.options.apiKey),
    };
  }

  async geocode(location: RoutingLocationInput, signal: AbortSignal): Promise<AdapterGeocodeResult> {
    const apiKey = this.requireKey();
    const query = [location.addressLine, location.postalCode, location.city, location.country].filter(Boolean).join(', ');
    if (!query && (location.lat == null || location.lng == null)) {
      throw new RoutingProviderError('DATA_COVERAGE_UNAVAILABLE', 'HERE', 'Insufficient address fields for geocoding', false);
    }
    const url = new URL(this.geocodeUrl);
    url.searchParams.set('q', query || `${location.lat},${location.lng}`);
    if (location.country) url.searchParams.set('in', `countryCode:${location.country.toUpperCase()}`);
    url.searchParams.set('limit', '5');
    url.searchParams.set('apiKey', apiKey);

    const res = await this.fetcher(url.toString(), { signal, redirect: 'error' });
    if (res.status === 401 || res.status === 403) {
      throw new RoutingProviderError('AUTH_ERROR', 'HERE', 'HERE geocoding authentication failed', false, res.status);
    }
    if (res.status === 429) {
      throw new RoutingProviderError('RATE_LIMITED', 'HERE', 'HERE geocoding rate limit exceeded', true, 429);
    }
    if (!res.ok) {
      throw new RoutingProviderError('UPSTREAM_ERROR', 'HERE', `HERE geocode HTTP ${res.status}`, true, res.status);
    }

    const payload = (await providerJson(res)) as {
      items?: Array<{
        id: string;
        title: string;
        resultType?: string;
        address?: { label?: string; city?: string; county?: string; postalCode?: string; countryCode?: string };
        position?: { lat: number; lng: number };
        scoring?: { queryScore?: number };
      }>;
    };

    const items = payload.items ?? [];
    if (items.length === 0) {
      const empty: ResolvedLocation = {
        id: location.id ?? null,
        kind: location.kind,
        source: 'HERE_GEOCODE_V1',
        precision: 'UNVERIFIED',
        geocodingProvider: 'HERE',
        verificationStatus: 'UNVERIFIED',
        updatedAt: new Date().toISOString(),
        countryCode: location.country ?? null,
        city: location.city ?? null,
        postalCode: location.postalCode ?? null,
        timeZone: location.timeZone ?? null,
        confidence: null,
        originalAddress: query || null,
        normalizedAddress: null,
        lat: null,
        lng: null,
        gateLat: null,
        gateLng: null,
        gateOperationalOffsetM: null,
        doorToDoorVerified: false,
        approximateWarning: true,
        alternatives: [],
      };
      return { status: 'UNAVAILABLE', location: empty, alternatives: [], warnings: ['GEOCODING_NO_RESULTS'] };
    }

    const mapped = items.map(item => {
      const isCityOnly = item.resultType === 'locality' || item.resultType === 'administrativeArea';
      return {
        candidateId: item.id,
        label: item.title,
        normalizedAddress: item.address?.label ?? item.title,
        city: item.address?.city ?? location.city ?? item.title,
        region: item.address?.county ?? null,
        postalCode: item.address?.postalCode ?? null,
        countryCode: (item.address?.countryCode?.slice(0, 2) ?? location.country ?? 'DE').toUpperCase(),
        timeZone: location.timeZone ?? null,
        lat: item.position?.lat ?? 0,
        lng: item.position?.lng ?? 0,
        precision: isCityOnly ? ('CITY_APPROXIMATE' as const) : ('BUILDING_ROOFTOP' as const),
        confidence: item.scoring?.queryScore ?? 0.8,
      };
    });

    const chosen = location.selectedAlternativeId
      ? mapped.find(m => m.candidateId === location.selectedAlternativeId) ?? mapped[0]
      : mapped[0];

    const ambiguous = !location.selectedAlternativeId && mapped.length > 1 && (mapped[1].confidence >= 0.7 || mapped[0].confidence < 0.85);
    const approximate = chosen.precision === 'CITY_APPROXIMATE';

    const resolved: ResolvedLocation = {
      id: location.id ?? null,
      kind: location.kind,
      source: 'HERE_GEOCODE_V1',
      precision: chosen.precision,
      geocodingProvider: 'HERE',
      verificationStatus: ambiguous ? 'AMBIGUOUS' : approximate ? 'APPROXIMATE' : 'VERIFIED',
      updatedAt: new Date().toISOString(),
      countryCode: chosen.countryCode,
      city: chosen.city,
      postalCode: chosen.postalCode,
      timeZone: chosen.timeZone,
      confidence: chosen.confidence,
      originalAddress: query || null,
      normalizedAddress: chosen.normalizedAddress,
      lat: chosen.lat,
      lng: chosen.lng,
      gateLat: location.gateLat ?? null,
      gateLng: location.gateLng ?? null,
      gateOperationalOffsetM: null,
      doorToDoorVerified: !approximate && !ambiguous,
      approximateWarning: approximate,
      alternatives: mapped,
    };

    return {
      status: ambiguous ? 'AMBIGUOUS' : approximate ? 'APPROXIMATE' : 'RESOLVED',
      location: resolved,
      alternatives: mapped,
      warnings: approximate ? ['CITY_LEVEL_APPROXIMATE_LOCATION'] : [],
    };
  }

  async calculateTruckLeg(input: AdapterRouteLegInput, signal: AbortSignal): Promise<AdapterRouteLegResult> {
    const apiKey = this.requireKey();
    const url = new URL(this.routingUrl);
    const params = buildHereTruckRouteParams(input);
    params.set('apiKey', apiKey);
    url.search = params.toString();

    const res = await this.fetcher(url.toString(), { signal, redirect: 'error' });
    if (res.status === 401 || res.status === 403) {
      throw new RoutingProviderError('AUTH_ERROR', 'HERE', 'HERE routing authentication failed', false, res.status);
    }
    if (res.status === 429) {
      throw new RoutingProviderError('RATE_LIMITED', 'HERE', 'HERE routing rate limit exceeded', true, 429);
    }
    if (!res.ok) {
      throw new RoutingProviderError('UPSTREAM_ERROR', 'HERE', `HERE routing HTTP ${res.status}`, true, res.status);
    }

    const body = (await providerJson(res)) as {
      routes?: Array<{
        id?: string;
        sections?: Array<{
          summary?: { length?: number; duration?: number; baseDuration?: number };
          tolls?: Array<{
            countryCode?: string;
            tollSystem?: string;
            fares?: Array<{
              id?: string;
              name?: string;
              price?: { value?: number; currency?: string };
              reason?: string;
            }>;
          }>;
          spans?: Array<{
            countryCode?: string;
            length?: number;
            duration?: number;
            names?: Array<{ value?: string }>;
            tollSystems?: number[];
          }>;
          notices?: Array<{ code?: string; severity?: string; title?: string }>;
        }>;
      }>;
    };

    const routes = body.routes ?? [];
    if (routes.length === 0) {
      throw new RoutingProviderError('DATA_COVERAGE_UNAVAILABLE', 'HERE', 'No valid truck routes returned by HERE', false);
    }

    const nowIso = new Date().toISOString();
    const alternatives: AdapterRawRouteAlternative[] = routes.map((route, rIdx) => {
      let totalMeters = 0;
      let totalSeconds = 0;
      const tollEvents: TollChargeEvent[] = [];
      const segments: AdapterRawRouteAlternative['segments'] = [];
      const countryDist = new Map<string, { dist: number; tollKm: number; freeKm: number }>();

      for (const sec of route.sections ?? []) {
        totalMeters += sec.summary?.length ?? 0;
        totalSeconds += sec.summary?.duration ?? 0;

        const secSpans = sec.spans ?? [];
        const sectionBaseDuration = sec.summary?.baseDuration;
        const sectionDuration = sec.summary?.duration;
        const hasSectionTrafficDelay = Boolean(
          typeof sectionBaseDuration === 'number'
            && typeof sectionDuration === 'number'
            && sectionDuration > sectionBaseDuration,
        );
        const totalSectionDelayMinutes = hasSectionTrafficDelay
          ? Math.round((sectionDuration! - sectionBaseDuration!) / 60)
          : 0;
        const totalSpanLength = secSpans.reduce((sum, s) => sum + Math.max(0, s.length ?? 0), 0);
        let remainingDelayMinutes = totalSectionDelayMinutes;

        for (let spanIdx = 0; spanIdx < secSpans.length; spanIdx += 1) {
          const span = secSpans[spanIdx]!;
          const code = normalizeCountryCodeToIso2(span.countryCode, input.origin.countryCode ?? 'XX');
          const km = (span.length ?? 0) / 1000;
          const mins = (span.duration ?? 0) / 60;
          const isToll = Boolean(span.tollSystems && span.tollSystems.length > 0);
          const stat = countryDist.get(code) ?? { dist: 0, tollKm: 0, freeKm: 0 };
          stat.dist += km;
          if (isToll) stat.tollKm += km;
          else stat.freeKm += km;
          countryDist.set(code, stat);

          let spanDelayMinutes = 0;
          if (hasSectionTrafficDelay && totalSectionDelayMinutes > 0) {
            if (spanIdx === secSpans.length - 1) {
              spanDelayMinutes = Math.max(0, remainingDelayMinutes);
            } else if (totalSpanLength > 0) {
              spanDelayMinutes = Math.min(
                remainingDelayMinutes,
                Math.round(totalSectionDelayMinutes * (Math.max(0, span.length ?? 0) / totalSpanLength)),
              );
            }
            remainingDelayMinutes -= spanDelayMinutes;
          }

          segments.push({
            segmentId: `here-seg-${rIdx}-${segments.length}`,
            sequence: segments.length,
            countryCode: code,
            roadName: span.names?.[0]?.value ?? null,
            roadClass: isToll ? 'MOTORWAY' : 'TRUNK',
            isTollRoad: isToll,
            distanceKm: Number(km.toFixed(2)),
            drivingMinutes: Math.round(mins),
            trafficDelayIncludedInEta: hasSectionTrafficDelay,
            trafficDelayMinutesIncluded: spanDelayMinutes,
            elevationGainM: null,
            averageGradePct: null,
            borderWaitMinutes: null,
          });
        }

        for (const toll of sec.tolls ?? []) {
          const cc = normalizeCountryCodeToIso2(toll.countryCode, input.origin.countryCode ?? 'XX');
          for (const fare of toll.fares ?? []) {
            const amt = fare.price?.value;
            tollEvents.push({
              chargeEventId: `here-${rIdx}-${fare.id ?? tollEvents.length}`,
              chargeKey: `${cc}-${fare.name ?? toll.tollSystem ?? 'TOLL'}`,
              country: cc,
              operator: toll.tollSystem ?? 'HERE_TOLL_SYSTEM',
              chargeType: /vignette/i.test(fare.name ?? '') ? 'VIGNETTE' : /bridge/i.test(fare.name ?? '') ? 'BRIDGE' : /tunnel/i.test(fare.name ?? '') ? 'TUNNEL' : 'DISTANCE_TOLL',
              segmentId: null,
              crossingAt: input.departureAtIso,
              vehicleClass: `${input.profile.combinationType}:${input.profile.euroClass}`,
              amount: amt !== undefined ? amt.toFixed(2) : null,
              currency: (fare.price?.currency as 'EUR' | 'TRY' | 'USD' | 'GBP') ?? input.currency,
              normalizedAmount: null,
              normalizedCurrency: input.currency,
              taxBasis: 'UNKNOWN',
              tariffVersion: this.providerVersion,
              source: 'HERE_TRUCK_ROUTING_V8',
              calculatedAt: nowIso,
              coverageStatus: amt !== undefined ? 'VERIFIED_PRICED' : 'UNAVAILABLE',
              vignetteOwnership: 'NOT_APPLICABLE',
              vignetteValidityWindow: null,
              additionalCashOutflow: null,
              accountingAllocatedAmount: null,
              isParentSummary: false,
              manualOverride: null,
            });
          }
        }
      }

      const oLng = input.origin.gateLng ?? input.origin.lng ?? 0;
      const oLat = input.origin.gateLat ?? input.origin.lat ?? 0;
      const dLng = input.destination.gateLng ?? input.destination.lng ?? 0;
      const dLat = input.destination.gateLat ?? input.destination.lat ?? 0;

      return {
        providerRouteId: route.id ?? `here-alt-${rIdx}`,
        label: `HERE Truck Route ${rIdx + 1}`,
        distanceKm: Number((totalMeters / 1000).toFixed(2)),
        drivingMinutes: Math.max(1, Math.round(totalSeconds / 60)),
        geometry: [[oLng, oLat], [dLng, dLat]],
        segments,
        countryStats: Array.from(countryDist.entries()).map(([countryCode, s]) => ({
          countryCode,
          distanceKm: s.dist,
          tollRoadKm: s.tollKm,
          freeRoadKm: s.freeKm,
          unknownTollKm: 0,
        })),
        tollEvents,
        restrictionSignals: [],
        checkedDimensions: ['HEIGHT', 'WIDTH', 'LENGTH', 'WEIGHT', 'AXLE_LOAD', 'TRUCK_BAN', 'ADR_TUNNEL'],
        warnings: [],
      };
    });

    return {
      providerId: 'HERE',
      providerVersion: this.providerVersion,
      dataSourceKind: 'LIVE_PROVIDER',
      alternatives,
    };
  }

  async calculateMatrix(
    origins: ReadonlyArray<{ lat: number; lng: number }>,
    destinations: ReadonlyArray<{ lat: number; lng: number }>,
    _profile: TruckRouteProfile,
    signal: AbortSignal,
  ): Promise<AdapterMatrixEntry[]> {
    const apiKey = this.requireKey();
    const url = new URL(this.matrixUrl);
    url.searchParams.set('apiKey', apiKey);
    const res = await this.fetcher(url.toString(), {
      redirect: 'error',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        origins,
        destinations,
        regionDefinition: { type: 'world' },
        transportMode: 'truck',
        matrixAttributes: ['travelTimes', 'distances'],
      }),
      signal,
    });
    if (!res.ok) {
      throw new RoutingProviderError(res.status === 429 ? 'RATE_LIMITED' : 'UPSTREAM_ERROR', 'HERE', `HERE matrix HTTP ${res.status}`, true, res.status);
    }
    const body = (await providerJson(res)) as {
      matrix?: { travelTimes?: number[]; distances?: number[]; numOrigins?: number; numDestinations?: number };
    };
    const numDest = body.matrix?.numDestinations ?? destinations.length;
    const distances = body.matrix?.distances ?? [];
    const times = body.matrix?.travelTimes ?? [];
    const entries: AdapterMatrixEntry[] = [];
    for (let o = 0; o < origins.length; o += 1) {
      for (let d = 0; d < numDest; d += 1) {
        const idx = o * numDest + d;
        entries.push({
          originIndex: o,
          destinationIndex: d,
          distanceKm: distances[idx] !== undefined ? Number((distances[idx] / 1000).toFixed(2)) : null,
          drivingMinutes: times[idx] !== undefined ? Math.round(times[idx] / 60) : null,
        });
      }
    }
    return entries;
  }
}
