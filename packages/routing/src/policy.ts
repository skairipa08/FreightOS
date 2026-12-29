import type {
  RouteObjective,
  RoutingLocationInput,
  RoutingProviderId,
} from '@freightos/contracts';
import { formatLocalIsoInTimeZone, getLocalHourAndDayOfWeek } from './timeline';

/**
 * Binding Route & Distance Policy (Sprint 08.5 + Sprint 09):
 * - Great-circle / Haversine / crow-flies / straight-line distances MUST NEVER
 *   be computed or returned for operational matching, empty km, ETA, tolls, or CPIE.
 * - Unknown road distances stay UNAVAILABLE (never zero).
 * - Two different addresses in the same city NEVER assume 0 km automatically.
 */
export const BINDING_ROUTING_POLICY = {
  forbidHaversine: true,
  forbidStraightLineMultiplier: true,
  forbidCarRoutingForTrucks: true,
  forbidSameCityZeroAssumption: true,
  unknownDistanceStatus: 'UNAVAILABLE' as const,
} as const;

export function normalizeText(value: string | null | undefined): string {
  return (value ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-US');
}

export function normalizeLocationKey(loc: RoutingLocationInput): string {
  if (loc.gateLat != null && loc.gateLng != null) {
    return `${loc.kind}:gate:${loc.gateLat.toFixed(5)},${loc.gateLng.toFixed(5)}:${normalizeText(loc.country)}`;
  }
  if (loc.lat != null && loc.lng != null) {
    return `${loc.kind}:coord:${loc.lat.toFixed(5)},${loc.lng.toFixed(5)}:${normalizeText(loc.country)}`;
  }
  return [
    loc.kind,
    normalizeText(loc.addressLine),
    normalizeText(loc.postalCode),
    normalizeText(loc.city),
    normalizeText(loc.country),
    loc.selectedAlternativeId ?? '',
  ].join('|');
}

/**
 * Pure synchronous deterministic 64-hex digest (FNV-1a multi-lane) safe in both Node.js and browsers.
 * Never uses Math.random() or Date.now().
 */
export function deterministicDigest(input: string): string {
  const seeds = [0x811c9dc5, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35, 0x27d4eb2f, 0x165667b1, 0xd3a2646c, 0xfd7046c5];
  const lanes = [...seeds];
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    for (let l = 0; l < lanes.length; l += 1) {
      let h = lanes[l] ^ ((code + l * 31) & 0xffff);
      h = Math.imul(h, 0x01000193);
      h ^= h >>> 13;
      lanes[l] = h >>> 0;
    }
  }
  return lanes.map(n => n.toString(16).padStart(8, '0')).join('');
}

export function computeGeometryFingerprint(points: ReadonlyArray<readonly [number, number]>): string {
  if (points.length === 0) return 'EMPTY_GEOMETRY';
  const serialized = points.map(([lng, lat]) => `${lng.toFixed(4)},${lat.toFixed(4)}`).join(';');
  return deterministicDigest(serialized);
}

export function computeTariffAndBanWindowKey(
  utcIso: string,
  timeZone: string,
  grossWeightKg?: number | null,
): string {
  const { localDate, localHour, dayOfWeek } = getLocalHourAndDayOfWeek(utcIso, timeZone);
  const nightWindow = localHour >= 22 || localHour < 5 ? 'NIGHT_22_05' : 'DAY_05_22';
  const weekendWindow =
    dayOfWeek === 0 && localHour < 22
      ? 'SUN_BAN'
      : dayOfWeek === 6 && localHour >= 15
        ? 'SAT_PM'
        : 'WEEKDAY';
  const weightClass = (grossWeightKg ?? 40000) > 3500 ? 'HGV' : 'LIGHT';
  return `${localDate}:${nightWindow}:${weekendWindow}:${weightClass}`;
}

/**
 * Finds the earliest UTC millisecond after `nowMs` corresponding to:
 * - UTC midnight (`00:00Z`), OR
 * - Local tariff / truck-ban window transitions (`00:00`, `05:00`, `22:00` in `timeZone`).
 */
export function computeNextTariffAndBanBoundaryMs(params: {
  nowMs: number;
  timeZone: string;
}): number {
  const nowDate = new Date(params.nowMs);
  const nextMidnightUtc = Date.UTC(
    nowDate.getUTCFullYear(),
    nowDate.getUTCMonth(),
    nowDate.getUTCDate() + 1,
    0,
    0,
    0,
  );

  let earliest = nextMidnightUtc;
  const tz = params.timeZone || 'UTC';
  const localNowIso = formatLocalIsoInTimeZone(nowDate.toISOString(), tz);
  const localDateStr = localNowIso.slice(0, 10);
  const offsetMatch = /([+-]\d{2}):(\d{2})$/.exec(localNowIso);
  const offsetMin = offsetMatch
    ? (offsetMatch[1].startsWith('-') ? -1 : 1) * (Number(offsetMatch[1].slice(1)) * 60 + Number(offsetMatch[2]))
    : 0;

  const baseDayMs = Date.parse(`${localDateStr}T00:00:00Z`);
  if (Number.isFinite(baseDayMs)) {
    for (const dayOffset of [0, 1]) {
      for (const targetHour of [0, 5, 22]) {
        // Approximate UTC timestamp using current local offset, then refine once for DST boundary accuracy
        let candidateMs = baseDayMs + dayOffset * 86_400_000 + targetHour * 3_600_000 - offsetMin * 60_000;
        const candLocal = formatLocalIsoInTimeZone(new Date(candidateMs).toISOString(), tz);
        const candOffsetMatch = /([+-]\d{2}):(\d{2})$/.exec(candLocal);
        if (candOffsetMatch) {
          const candOffsetMin =
            (candOffsetMatch[1].startsWith('-') ? -1 : 1)
            * (Number(candOffsetMatch[1].slice(1)) * 60 + Number(candOffsetMatch[2]));
          if (candOffsetMin !== offsetMin) {
            candidateMs = baseDayMs + dayOffset * 86_400_000 + targetHour * 3_600_000 - candOffsetMin * 60_000;
          }
        }
        if (candidateMs > params.nowMs && candidateMs < earliest) {
          earliest = candidateMs;
        }
      }
    }
  }
  return earliest;
}

export function buildRouteCacheKey(params: {
  origin: RoutingLocationInput;
  pickup: RoutingLocationInput;
  delivery: RoutingLocationInput;
  waypoints: ReadonlyArray<{ location: RoutingLocationInput; payloadDeltaKg: number; stopKind: string }>;
  vehicleProfileHash: string;
  payloadKg: number;
  departureBucketIso: string;
  isExplicitDeparture?: boolean;
  departureLocalDate?: string;
  departureLocalTime?: string;
  departureTimeZone?: string;
  tariffRegimeKey?: string;
  driverContextHash?: string;
  environmentalContextHash?: string;
  includeTraffic?: boolean;
  includeWeather?: boolean;
  quoteAsOfUtc?: string | null;
  objectives: readonly RouteObjective[];
  avoidTolls: boolean;
  avoidFerry: boolean;
  avoidCountries: readonly string[];
  providerId: RoutingProviderId;
  providerVersion: string;
}): string {
  const parsedDep = Date.parse(params.departureBucketIso);
  const isExplicit = Boolean(params.isExplicitDeparture);
  let departurePrecisionKey = params.departureBucketIso.slice(0, 16);
  if (Number.isFinite(parsedDep)) {
    const d = new Date(parsedDep);
    if (isExplicit) {
      departurePrecisionKey = d.toISOString().slice(0, 16);
    } else {
      const q = Math.floor(d.getUTCMinutes() / 15) * 15;
      departurePrecisionKey = `${d.toISOString().slice(0, 14)}${String(q).padStart(2, '0')}`;
    }
  }
  const tz = params.departureTimeZone ?? 'UTC';
  const localIso = params.departureLocalTime
    ? null
    : formatLocalIsoInTimeZone(params.departureBucketIso, tz);
  const localTimeHm = params.departureLocalTime ?? (localIso ? localIso.slice(11, 16) : params.departureBucketIso.slice(11, 16));
  const localDate = params.departureLocalDate ?? (localIso ? localIso.slice(0, 10) : params.departureBucketIso.slice(0, 10));
  const tariffWindowKey = params.tariffRegimeKey ?? computeTariffAndBanWindowKey(params.departureBucketIso, tz);

  const canonical = JSON.stringify({
    routeEvidenceVersion: 2,
    origin: normalizeLocationKey(params.origin),
    pickup: normalizeLocationKey(params.pickup),
    delivery: normalizeLocationKey(params.delivery),
    waypoints: params.waypoints.map(w => ({
      loc: normalizeLocationKey(w.location),
      delta: w.payloadDeltaKg,
      kind: w.stopKind,
    })),
    profile: params.vehicleProfileHash,
    payloadKg: params.payloadKg,
    isLoaded: params.payloadKg > 0,
    isExplicitDeparture: isExplicit,
    departureQuarterHour: departurePrecisionKey,
    departureLocalDate: localDate,
    departureLocalTime: isExplicit ? localTimeHm : undefined,
    tariffRegimeKey: tariffWindowKey,
    driverContextHash: params.driverContextHash ?? 'NO_DRIVER_STATE',
    environmentalContextHash: params.environmentalContextHash ?? 'NO_ENV_OVERRIDES',
    includeTraffic: params.includeTraffic ?? true,
    includeWeather: params.includeWeather ?? true,
    quoteAsOfUtc: params.quoteAsOfUtc ? params.quoteAsOfUtc.slice(0, 13) : 'LIVE',
    objectives: [...params.objectives].sort(),
    avoidTolls: params.avoidTolls,
    avoidFerry: params.avoidFerry,
    avoidCountries: [...params.avoidCountries].map(c => c.toUpperCase()).sort(),
    providerId: params.providerId,
    providerVersion: params.providerVersion,
  });
  return `rt_${deterministicDigest(canonical)}`;
}

/**
 * Clamps provider cache TTL so cached routes/estimates never survive across a tariff transition,
 * truck ban window boundary, or expired meteorological forecast horizon.
 */
export function computeEffectiveCacheTtlSeconds(params: {
  providerTtlSeconds: number;
  nowMs: number;
  nextTariffBoundaryMs?: number | null;
  forecastValidUntilMs?: number | null;
}): number {
  let effectiveSec = Math.max(0, Math.trunc(params.providerTtlSeconds));
  if (params.nextTariffBoundaryMs != null && Number.isFinite(params.nextTariffBoundaryMs)) {
    const deltaSec = Math.max(0, Math.floor((params.nextTariffBoundaryMs - params.nowMs) / 1000));
    effectiveSec = Math.min(effectiveSec, deltaSec);
  }
  if (params.forecastValidUntilMs != null && Number.isFinite(params.forecastValidUntilMs)) {
    const deltaSec = Math.max(0, Math.floor((params.forecastValidUntilMs - params.nowMs) / 1000));
    effectiveSec = Math.min(effectiveSec, deltaSec);
  }
  return effectiveSec;
}

export function areSameCityDifferentAddresses(a: RoutingLocationInput, b: RoutingLocationInput): boolean {
  if (!a.city || !b.city) return false;
  if (normalizeText(a.city) !== normalizeText(b.city)) return false;
  if ((a.country ?? '').toUpperCase() !== (b.country ?? '').toUpperCase()) return false;
  const addrA = normalizeText(a.addressLine ?? a.postalCode ?? '');
  const addrB = normalizeText(b.addressLine ?? b.postalCode ?? '');
  if (addrA && addrB && addrA !== addrB) return true;
  if (a.lat != null && b.lat != null && a.lng != null && b.lng != null) {
    return Math.abs(a.lat - b.lat) > 0.0005 || Math.abs(a.lng - b.lng) > 0.0005;
  }
  return true;
}

export function unverifiedOsmWarning(warnings: readonly string[]) {
  return warnings.find(code => code === 'MARMARA_OSM_UNVERIFIED'
    || (code.startsWith('VALHALLA_OSM_') && code.endsWith('_UNVERIFIED')));
}

/** Only the legacy local comparison gateway supports TomTom. */
export function localGatewayEndpoint(base: string | undefined, path: '/progress' | '/tomtom', production: boolean) {
  if (production) return null;
  if (base !== 'http://127.0.0.1:8077' && !(path === '/progress' && base === 'http://127.0.0.1:18077')) return null;
  return new URL(path, base);
}
