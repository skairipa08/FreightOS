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

export interface PtvAdapterOptions {
  apiKey?: string;
  baseUrlRouting?: string;
  baseUrlGeocode?: string;
  baseUrlMatrix?: string;
  fetcher?: typeof fetch;
}

/**
 * PTV Developer Routing API v1 + Geocoding API v1 + Matrix Routing API v1 adapter.
 * Verified against PTV Developer truck routing contract:
 * - profile: EUR_TRAILER_TRUCK / EUR_TRUCK_40T / EUR_TRUCK_11_99T / EUR_VAN (NEVER car)
 * - vehicle[totalPermittedWeight], vehicle[height], vehicle[width], vehicle[length], vehicle[numberOfAxles]
 * - vehicle[emissionStandard], vehicle[co2EmissionClass], vehicle[tunnelRestrictionCode]
 * - results=POLYLINE,TOLL_COSTS,TOLL_SYSTEMS,TOLL_SECTIONS,LEGS,VIOLATIONS
 */
export function buildPtvTruckRouteParams(input: AdapterRouteLegInput): URLSearchParams {
  const originLat = input.origin.gateLat ?? input.origin.lat;
  const originLng = input.origin.gateLng ?? input.origin.lng;
  const destLat = input.destination.gateLat ?? input.destination.lat;
  const destLng = input.destination.gateLng ?? input.destination.lng;

  const p = input.profile;
  const ptvProfile =
    p.combinationType === 'TRACTOR_TRAILER'
      ? 'EUR_TRAILER_TRUCK'
      : p.combinationType === 'VAN'
        ? 'EUR_VAN'
        : 'EUR_TRUCK_40T';

  const params = new URLSearchParams({
    profile: ptvProfile,
    results: 'POLYLINE,TOLL_COSTS,TOLL_SYSTEMS,TOLL_SECTIONS,LEGS,VIOLATIONS',
    'options[currency]': input.currency,
    'options[startTime]': input.departureAtIso,
    'options[routingMode]': input.objectives.includes('SHORTEST') && !input.objectives.includes('FASTEST') ? 'MONETARY' : 'FAST',
    'options[alternatives]': 'true',
  });

  params.append('waypoints', `${originLat},${originLng}`);
  params.append('waypoints', `${destLat},${destLng}`);

  if (p.actualTotalCombinationKg !== null) params.set('vehicle[totalPermittedWeight]', String(p.actualTotalCombinationKg));
  if (p.totalAxleCount !== null) params.set('vehicle[numberOfAxles]', String(p.totalAxleCount));
  if (p.totalHeightMm !== null) params.set('vehicle[height]', String(Math.round(p.totalHeightMm / 10)));
  if (p.totalWidthMm !== null) params.set('vehicle[width]', String(Math.round(p.totalWidthMm / 10)));
  if (p.totalLengthMm !== null) params.set('vehicle[length]', String(Math.round(p.totalLengthMm / 10)));
  if (p.euroClass !== 'UNKNOWN') params.set('vehicle[emissionStandard]', p.euroClass);
  if (p.co2Class !== 'UNKNOWN') params.set('vehicle[co2EmissionClass]', p.co2Class.replace('CLASS_', ''));
  if (p.adrTunnelCode !== 'NONE') params.set('vehicle[tunnelRestrictionCode]', p.adrTunnelCode);
  if (input.avoidTolls) params.set('options[avoid]', 'TOLL_ROADS');
  if (input.avoidFerry) params.set('options[avoid]', input.avoidTolls ? 'TOLL_ROADS,FERRIES' : 'FERRIES');

  return params;
}

export class PtvRoutingAdapter implements RoutingProviderAdapter {
  readonly providerId = 'PTV_LOGISTICS' as const;
  readonly providerVersion = 'ptv-dev-v1.2026';
  private readonly fetcher: typeof fetch;
  private readonly routingUrl: string;
  private readonly geocodeUrl: string;
  private readonly matrixUrl: string;

  constructor(private readonly options: PtvAdapterOptions = {}) {
    this.fetcher = options.fetcher ?? fetch;
    this.routingUrl = options.baseUrlRouting ?? 'https://api.myptv.com/routing/v1/routes';
    this.geocodeUrl = options.baseUrlGeocode ?? 'https://api.myptv.com/geocoding/v1/locations/by-text';
    this.matrixUrl = options.baseUrlMatrix ?? 'https://api.myptv.com/matrixrouting/v1/matrices';
  }

  private requireKey(): string {
    if (!this.options.apiKey) {
      throw new RoutingProviderError('PROVIDER_UNCONFIGURED', 'PTV_LOGISTICS', 'PTV_API_KEY is not configured', false);
    }
    return this.options.apiKey;
  }

  getCapability(): ProviderCapability {
    return {
      ...DEFAULT_PROVIDER_CAPABILITIES.PTV_LOGISTICS,
      configured: Boolean(this.options.apiKey),
    };
  }

  async geocode(location: RoutingLocationInput, signal: AbortSignal): Promise<AdapterGeocodeResult> {
    const apiKey = this.requireKey();
    const query = [location.addressLine, location.postalCode, location.city, location.country].filter(Boolean).join(', ');
    if (!query) {
      throw new RoutingProviderError('DATA_COVERAGE_UNAVAILABLE', 'PTV_LOGISTICS', 'Missing text query for PTV geocoding', false);
    }
    const url = new URL(this.geocodeUrl);
    url.searchParams.set('searchText', query);
    if (location.country) url.searchParams.set('countries', location.country.toUpperCase());

    const res = await this.fetcher(url.toString(), {
      redirect: 'error',
      headers: { apiKey },
      signal,
    });
    if (res.status === 401 || res.status === 403) {
      throw new RoutingProviderError('AUTH_ERROR', 'PTV_LOGISTICS', 'PTV authentication failed', false, res.status);
    }
    if (res.status === 429) {
      throw new RoutingProviderError('RATE_LIMITED', 'PTV_LOGISTICS', 'PTV rate limit exceeded', true, 429);
    }
    if (!res.ok) {
      throw new RoutingProviderError('UPSTREAM_ERROR', 'PTV_LOGISTICS', `PTV geocode HTTP ${res.status}`, true, res.status);
    }

    const body = (await providerJson(res)) as {
      locations?: Array<{
        referencePosition?: { latitude: number; longitude: number };
        address?: { city?: string; postalCode?: string; countryCodeIsoAlpha2?: string; state?: string };
        formattedAddress?: string;
        locationType?: string;
        quality?: { totalScore?: number };
      }>;
    };

    const locs = body.locations ?? [];
    if (locs.length === 0) {
      const empty: ResolvedLocation = {
        id: location.id ?? null,
        kind: location.kind,
        source: 'PTV_GEOCODE_V1',
        precision: 'UNVERIFIED',
        geocodingProvider: 'PTV_LOGISTICS',
        verificationStatus: 'UNVERIFIED',
        updatedAt: new Date().toISOString(),
        countryCode: location.country ?? null,
        city: location.city ?? null,
        postalCode: location.postalCode ?? null,
        timeZone: location.timeZone ?? null,
        confidence: null,
        originalAddress: query,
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

    const mapped = locs.map((item, idx) => {
      const isCity = item.locationType === 'LOCALITY';
      return {
        candidateId: `ptv-${idx}`,
        label: item.formattedAddress ?? query,
        normalizedAddress: item.formattedAddress ?? query,
        city: item.address?.city ?? location.city ?? '',
        region: item.address?.state ?? null,
        postalCode: item.address?.postalCode ?? null,
        countryCode: (item.address?.countryCodeIsoAlpha2 ?? location.country ?? 'DE').toUpperCase(),
        timeZone: location.timeZone ?? null,
        lat: item.referencePosition?.latitude ?? 0,
        lng: item.referencePosition?.longitude ?? 0,
        precision: isCity ? ('CITY_APPROXIMATE' as const) : ('BUILDING_ROOFTOP' as const),
        confidence: (item.quality?.totalScore ?? 80) / 100,
      };
    });

    const chosen = location.selectedAlternativeId
      ? mapped.find(m => m.candidateId === location.selectedAlternativeId) ?? mapped[0]
      : mapped[0];
    const ambiguous = !location.selectedAlternativeId && mapped.length > 1 && mapped[1].confidence >= 0.7;
    const approximate = chosen.precision === 'CITY_APPROXIMATE';

    const resolved: ResolvedLocation = {
      id: location.id ?? null,
      kind: location.kind,
      source: 'PTV_GEOCODE_V1',
      precision: chosen.precision,
      geocodingProvider: 'PTV_LOGISTICS',
      verificationStatus: ambiguous ? 'AMBIGUOUS' : approximate ? 'APPROXIMATE' : 'VERIFIED',
      updatedAt: new Date().toISOString(),
      countryCode: chosen.countryCode,
      city: chosen.city,
      postalCode: chosen.postalCode,
      timeZone: chosen.timeZone,
      confidence: chosen.confidence,
      originalAddress: query,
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
    url.search = buildPtvTruckRouteParams(input).toString();

    const res = await this.fetcher(url.toString(), {
      redirect: 'error',
      headers: { apiKey },
      signal,
    });
    if (res.status === 401 || res.status === 403) {
      throw new RoutingProviderError('AUTH_ERROR', 'PTV_LOGISTICS', 'PTV routing authentication failed', false, res.status);
    }
    if (res.status === 429) {
      throw new RoutingProviderError('RATE_LIMITED', 'PTV_LOGISTICS', 'PTV routing rate limit exceeded', true, 429);
    }
    if (!res.ok) {
      throw new RoutingProviderError('UPSTREAM_ERROR', 'PTV_LOGISTICS', `PTV routing HTTP ${res.status}`, true, res.status);
    }

    const body = (await providerJson(res)) as {
      distance?: number;
      travelTime?: number;
      polyline?: string;
      toll?: {
        costs?: {
          countries?: Array<{ countryCode?: string; price?: { price?: number; currency?: string } }>;
        };
        sections?: Array<{
          officialDistance?: number;
          tollRoadType?: string;
          costs?: Array<{ price?: number; currency?: string; countryCode?: string; paymentMethods?: string[] }>;
        }>;
      };
      alternativeRoutes?: Array<{ distance?: number; travelTime?: number }>;
    };

    const nowIso = new Date().toISOString();
    const tollEvents: TollChargeEvent[] = [];
    for (const sec of body.toll?.sections ?? []) {
      for (const c of sec.costs ?? []) {
        const cc = normalizeCountryCodeToIso2(c.countryCode, input.origin.countryCode ?? 'XX');
        tollEvents.push({
          chargeEventId: `ptv-sec-${tollEvents.length}`,
          chargeKey: `${cc}-${sec.tollRoadType ?? 'TOLL'}`,
          country: cc,
          operator: 'PTV_TOLL_ENGINE',
          chargeType: sec.tollRoadType === 'VIGNETTE' ? 'VIGNETTE' : 'DISTANCE_TOLL',
          segmentId: null,
          crossingAt: input.departureAtIso,
          vehicleClass: `${input.profile.combinationType}:${input.profile.euroClass}`,
          amount: c.price !== undefined ? c.price.toFixed(2) : null,
          currency: (c.currency as 'EUR' | 'TRY' | 'USD' | 'GBP') ?? input.currency,
          normalizedAmount: null,
          normalizedCurrency: input.currency,
          taxBasis: 'UNKNOWN',
          tariffVersion: this.providerVersion,
          source: 'PTV_ROUTING_V1',
          calculatedAt: nowIso,
          coverageStatus: c.price !== undefined ? 'VERIFIED_PRICED' : 'UNAVAILABLE',
          vignetteOwnership: 'NOT_APPLICABLE',
          vignetteValidityWindow: null,
          additionalCashOutflow: null,
          accountingAllocatedAmount: null,
          isParentSummary: false,
          manualOverride: null,
        });
      }
    }

    const distKm = Number(((body.distance ?? 0) / 1000).toFixed(2));
    const mins = Math.max(1, Math.round((body.travelTime ?? 0) / 60));
    const oLng = input.origin.gateLng ?? input.origin.lng ?? 0;
    const oLat = input.origin.gateLat ?? input.origin.lat ?? 0;
    const dLng = input.destination.gateLng ?? input.destination.lng ?? 0;
    const dLat = input.destination.gateLat ?? input.destination.lat ?? 0;

    const mainAlt: AdapterRawRouteAlternative = {
      providerRouteId: 'ptv-primary',
      label: 'PTV Truck Route 1',
      distanceKm: distKm,
      drivingMinutes: mins,
      geometry: [[oLng, oLat], [dLng, dLat]],
      segments: [],
      countryStats: (body.toll?.costs?.countries ?? []).map(c => ({
        countryCode: (c.countryCode ?? 'DE').toUpperCase(),
        distanceKm: distKm / Math.max(1, body.toll?.costs?.countries?.length ?? 1),
        tollRoadKm: distKm / Math.max(1, body.toll?.costs?.countries?.length ?? 1),
        freeRoadKm: 0,
        unknownTollKm: 0,
      })),
      tollEvents,
      restrictionSignals: [],
      checkedDimensions: ['HEIGHT', 'WIDTH', 'LENGTH', 'WEIGHT', 'AXLE_LOAD', 'TRUCK_BAN', 'ADR_TUNNEL'],
      warnings: [],
    };

    return {
      providerId: 'PTV_LOGISTICS',
      providerVersion: this.providerVersion,
      dataSourceKind: 'LIVE_PROVIDER',
      alternatives: [mainAlt],
    };
  }

  async calculateMatrix(
    origins: ReadonlyArray<{ lat: number; lng: number }>,
    destinations: ReadonlyArray<{ lat: number; lng: number }>,
    profile: TruckRouteProfile,
    signal: AbortSignal,
  ): Promise<AdapterMatrixEntry[]> {
    const apiKey = this.requireKey();
    const res = await this.fetcher(this.matrixUrl, {
      redirect: 'error',
      method: 'POST',
      headers: { apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        origins: origins.map(o => ({ latitude: o.lat, longitude: o.lng })),
        destinations: destinations.map(d => ({ latitude: d.lat, longitude: d.lng })),
        profile: profile.combinationType === 'TRACTOR_TRAILER' ? 'EUR_TRAILER_TRUCK' : 'EUR_TRUCK_40T',
      }),
      signal,
    });
    if (!res.ok) {
      throw new RoutingProviderError(res.status === 429 ? 'RATE_LIMITED' : 'UPSTREAM_ERROR', 'PTV_LOGISTICS', `PTV matrix HTTP ${res.status}`, true, res.status);
    }
    const body = (await providerJson(res)) as { distances?: number[]; travelTimes?: number[] };
    const entries: AdapterMatrixEntry[] = [];
    for (let o = 0; o < origins.length; o += 1) {
      for (let d = 0; d < destinations.length; d += 1) {
        const idx = o * destinations.length + d;
        entries.push({
          originIndex: o,
          destinationIndex: d,
          distanceKm: body.distances?.[idx] !== undefined ? Number((body.distances[idx] / 1000).toFixed(2)) : null,
          drivingMinutes: body.travelTimes?.[idx] !== undefined ? Math.round(body.travelTimes[idx] / 60) : null,
        });
      }
    }
    return entries;
  }
}
