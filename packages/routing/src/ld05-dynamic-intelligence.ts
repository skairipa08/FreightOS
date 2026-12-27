import { convert, decimal, money } from '@freightos/cpie';
import type { Exchange, financeCurrency } from '@freightos/contracts';
import type { z } from 'zod';
import { TURKEY_PROVINCES_81, type TurkeyProvincePolygon } from './data/turkey-provinces-81';

type DynCurrency = z.infer<typeof financeCurrency>;

function pointInRing(lon: number, lat: number, ring: readonly number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i]![0]!;
    const yi = ring[i]![1]!;
    const xj = ring[j]![0]!;
    const yj = ring[j]![1]!;
    const intersect = ((yi > lat) !== (yj > lat))
      && (lon < ((xj - xi) * (lat - yi)) / ((yj - yi) || 1e-12) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInMultiPolygon(lon: number, lat: number, poly: TurkeyProvincePolygon): boolean {
  const [minLon, minLat, maxLon, maxLat] = poly.bbox;
  if (lon < minLon || lon > maxLon || lat < minLat || lat > maxLat) return false;
  for (const polygon of poly.polys) {
    const outer = polygon[0];
    if (!outer || !pointInRing(lon, lat, outer)) continue;
    let inHole = false;
    for (let h = 1; h < polygon.length; h++) {
      if (pointInRing(lon, lat, polygon[h]!)) {
        inHole = true;
        break;
      }
    }
    if (!inHole) return true;
  }
  return false;
}

/**
 * AUD-05-R: Authoritative 81-province boundary lookup using Geofabrik OSM admin_level=4
 * MultiPolygons (ODbL-1.0). Returns null outside Turkey or when coordinates are unavailable.
 * NEVER guesses nearest city centroids.
 */
export function findTurkeyProvinceByPoint(
  lat: number | null | undefined,
  lng: number | null | undefined,
): { plate: number; iso: string; name: string } | null {
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return null;
  }
  for (const prov of TURKEY_PROVINCES_81) {
    if (pointInMultiPolygon(lng, lat, prov)) {
      return { plate: prov.plate, iso: prov.iso, name: prov.name };
    }
  }
  return null;
}

/**
 * AUD-05-R: Extracts ordered unique Turkish province plates traversed along an actual road geometry.
 * Geometry tuples are [lat, lng] or { lat, lng }.
 */
export function extractRouteTurkeyProvincePlates(
  geometry: ReadonlyArray<{ lat: number; lng: number } | readonly [number, number]>,
  maxSamples = 80,
): number[] {
  if (geometry.length === 0) return [];
  const step = Math.max(1, Math.floor(geometry.length / maxSamples));
  const plates: number[] = [];
  const pushPt = (pt: { lat: number; lng: number } | readonly [number, number]) => {
    const lat = Array.isArray(pt) ? pt[0] : (pt as { lat: number; lng: number }).lat;
    const lng = Array.isArray(pt) ? pt[1] : (pt as { lat: number; lng: number }).lng;
    const hit = findTurkeyProvinceByPoint(lat, lng);
    if (hit && !plates.includes(hit.plate)) {
      plates.push(hit.plate);
    }
  };
  for (let i = 0; i < geometry.length; i += step) {
    pushPt(geometry[i]!);
  }
  pushPt(geometry[geometry.length - 1]!);
  return plates;
}

/**
 * AUD-28: Computes the fraction of a route's geometry lying inside Istanbul (province 34)
 * boundary polygon so the citywide İBB Traffic Index proxy is scoped strictly to the
 * Istanbul portion — NEVER applied to an entire national journey.
 */
export function computeIstanbulRouteShare(
  geometry: ReadonlyArray<{ lat: number; lng: number } | readonly [number, number]>,
  totalDistanceKm: number,
  totalDrivingMinutes: number,
): {
  touchesIstanbul: boolean;
  istanbulSampleRatio: number;
  istanbulEstimatedKm: number;
  istanbulEstimatedMinutes: number;
} {
  if (geometry.length === 0 || totalDistanceKm <= 0 || totalDrivingMinutes <= 0) {
    return {
      touchesIstanbul: false,
      istanbulSampleRatio: 0,
      istanbulEstimatedKm: 0,
      istanbulEstimatedMinutes: 0,
    };
  }
  const istPoly = TURKEY_PROVINCES_81.find(p => p.plate === 34);
  if (!istPoly) {
    return {
      touchesIstanbul: false,
      istanbulSampleRatio: 0,
      istanbulEstimatedKm: 0,
      istanbulEstimatedMinutes: 0,
    };
  }
  const maxSamples = 120;
  const step = Math.max(1, Math.floor(geometry.length / maxSamples));
  let totalChecked = 0;
  let inIst = 0;
  const checkIdx = (idx: number) => {
    const pt = geometry[idx]!;
    const lat = Array.isArray(pt) ? pt[0] : (pt as { lat: number; lng: number }).lat;
    const lng = Array.isArray(pt) ? pt[1] : (pt as { lat: number; lng: number }).lng;
    totalChecked++;
    if (pointInMultiPolygon(lng, lat, istPoly)) inIst++;
  };
  for (let i = 0; i < geometry.length; i += step) {
    checkIdx(i);
  }
  if ((geometry.length - 1) % step !== 0) {
    checkIdx(geometry.length - 1);
  }
  const ratio = totalChecked > 0 ? inIst / totalChecked : 0;
  return {
    touchesIstanbul: inIst > 0,
    istanbulSampleRatio: Number(ratio.toFixed(4)),
    istanbulEstimatedKm: Number((totalDistanceKm * ratio).toFixed(2)),
    istanbulEstimatedMinutes: Number((totalDrivingMinutes * ratio).toFixed(1)),
  };
}

/**
 * AUD-05-R: Resolves ordered Turkish province plate codes from actual route coordinates
 * using authoritative 81-province admin_level=4 polygons first, falling back to exact
 * normalized Turkish province name equality only when coordinates are absent.
 */
export function inferTurkishProvincePlates(
  locations: ReadonlyArray<{ country?: string | null; city?: string | null; label?: string | null; lat?: number | null; lng?: number | null }>,
): number[] {
  const plates: number[] = [];
  for (const loc of locations) {
    if (loc.country && loc.country.toUpperCase() !== 'TR') continue;
    let matchedPlate: number | null = null;
    if (typeof loc.lat === 'number' && typeof loc.lng === 'number' && Number.isFinite(loc.lat) && Number.isFinite(loc.lng)) {
      matchedPlate = findTurkeyProvinceByPoint(loc.lat, loc.lng)?.plate ?? null;
    }
    if (matchedPlate === null) {
      const cityNorm = (loc.city ?? '').trim().toLocaleLowerCase('tr-TR');
      if (cityNorm) {
        const hit = TURKEY_PROVINCES_81.find(
          p => p.name.toLocaleLowerCase('tr-TR') === cityNorm
            || p.name.toLocaleLowerCase('tr-TR').replace(/i̇/g, 'i') === cityNorm.replace(/i̇/g, 'i'),
        );
        if (hit) matchedPlate = hit.plate;
      }
    }
    if (matchedPlate !== null && !plates.includes(matchedPlate)) {
      plates.push(matchedPlate);
    }
  }
  return plates;
}

export interface RouteWeatherSampleResult<T> {
  sampleIndex: number;
  lat: number;
  lng: number;
  etaIso: string;
  snapshot: T | null;
  distanceDegApprox: number | null;
  timeDiffHours: number | null;
  status: 'MATCHED' | 'OUT_OF_RANGE' | 'STALE_FORECAST' | 'UNAVAILABLE';
}

/**
 * AUD-27: Samples actual route coordinates at their corresponding ETA timestamps
 * with strict freshness and spatial distance limits (never just a single midpoint).
 */
export function sampleWeatherAlongRouteAtEtas<T extends {
  gridLat: string | number;
  gridLon: string | number;
  validAt: string;
  fetchedAt?: string;
}>(params: {
  geometry: ReadonlyArray<{ lat: number; lng: number } | readonly [number, number]>;
  totalDrivingMinutes: number;
  departureAtIso: string;
  snapshots: readonly T[];
  nowIso?: string;
  sampleCount?: number;
  maxTimeDiffHours?: number;
  maxForecastAgeHours?: number;
  maxSpatialDegSum?: number;
}): RouteWeatherSampleResult<T>[] {
  const {
    geometry,
    totalDrivingMinutes,
    departureAtIso,
    snapshots,
    nowIso = new Date().toISOString(),
    sampleCount = 4,
    maxTimeDiffHours = 6,
    maxForecastAgeHours = 24,
    maxSpatialDegSum = 2.0,
  } = params;
  const depMs = Date.parse(departureAtIso);
  const nowMs = Date.parse(nowIso);
  if (geometry.length === 0 || !Number.isFinite(depMs)) return [];
  const count = Math.max(1, Math.min(sampleCount, geometry.length));
  const results: RouteWeatherSampleResult<T>[] = [];

  for (let i = 0; i < count; i++) {
    const frac = count === 1 ? 0.5 : i / (count - 1);
    const gi = Math.min(geometry.length - 1, Math.round(frac * (geometry.length - 1)));
    const pt = geometry[gi]!;
    const lat = Array.isArray(pt) ? pt[0] : (pt as { lat: number; lng: number }).lat;
    const lng = Array.isArray(pt) ? pt[1] : (pt as { lat: number; lng: number }).lng;
    const etaMs = depMs + frac * Math.max(0, totalDrivingMinutes) * 60_000;
    const etaIso = new Date(etaMs).toISOString();

    let best: T | null = null;
    let bestScore = Infinity;
    let bestDist: number | null = null;
    let bestDt: number | null = null;
    let sawStale = false;
    let sawOutOfRange = false;

    for (const s of snapshots) {
      const validMs = Date.parse(s.validAt);
      if (!Number.isFinite(validMs)) continue;
      if (s.fetchedAt) {
        const fetchedMs = Date.parse(s.fetchedAt);
        if (Number.isFinite(fetchedMs) && Number.isFinite(nowMs) && (nowMs - fetchedMs) / 3_600_000 > maxForecastAgeHours) {
          sawStale = true;
          continue;
        }
      }
      const dtHours = Math.abs(validMs - etaMs) / 3_600_000;
      const distDeg = Math.abs(lat - Number(s.gridLat)) + Math.abs(lng - Number(s.gridLon));
      if (dtHours > maxTimeDiffHours || distDeg > maxSpatialDegSum) {
        sawOutOfRange = true;
        continue;
      }
      const score = distDeg * 10 + dtHours;
      if (score < bestScore) {
        bestScore = score;
        best = s;
        bestDist = Number(distDeg.toFixed(3));
        bestDt = Number(dtHours.toFixed(2));
      }
    }

    results.push({
      sampleIndex: i,
      lat,
      lng,
      etaIso,
      snapshot: best,
      distanceDegApprox: bestDist,
      timeDiffHours: bestDt,
      status: best ? 'MATCHED' : sawStale ? 'STALE_FORECAST' : sawOutOfRange ? 'OUT_OF_RANGE' : 'UNAVAILABLE',
    });
  }
  return results;
}

/**
 * AUD-26: Converts a monetary amount between currencies strictly using dated official FX rates.
 * Returns null if the pair or date is missing — NEVER mixes currencies silently.
 */
export function convertCurrencyStrict(
  amount: string | null,
  from: DynCurrency,
  to: DynCurrency,
  day: string,
  exchange: readonly Exchange[],
): string | null {
  if (amount === null) return null;
  if (from === to) return money(decimal(amount));
  const conv = convert(decimal(amount), from, to, day, exchange);
  return conv ? money(conv.value) : null;
}

export function selectWeatherSnapshotForArrival<T extends {
  gridLat: string | number;
  gridLon: string | number;
  validAt: string;
}>(
  snapshots: readonly T[],
  targetLat: number | null,
  targetLng: number | null,
  targetEtaIso: string,
  maxTimeDiffHours = 6,
  maxSpatialDegSum = 2.0,
): T | null {
  if (targetLat === null || targetLng === null) return null;
  const res = sampleWeatherAlongRouteAtEtas({
    geometry: [{ lat: targetLat, lng: targetLng }],
    totalDrivingMinutes: 0,
    departureAtIso: targetEtaIso,
    snapshots,
    sampleCount: 1,
    maxTimeDiffHours,
    maxSpatialDegSum,
  });
  return res[0]?.snapshot ?? null;
}

export const TURKEY_ALL_PROVINCE_PLATES: readonly number[] = Array.from({ length: 81 }, (_, i) => i + 1);

/**
 * Deterministic rotating daily batch selector for EPDK 81-province ingestion.
 * Honors rate limits by querying a small permitted slice per run (e.g., 5–9 provinces/run).
 */
export function selectEpdkProvinceBatch(params: {
  allPlates?: readonly number[];
  priorityPlates?: readonly number[];
  batchSize: number;
  dayOfYear: number;
  slotIndex?: number;
}): number[] {
  const all = params.allPlates ?? TURKEY_ALL_PROVINCE_PLATES;
  const size = Math.max(1, Math.min(params.batchSize, all.length));
  const priorities = (params.priorityPlates ?? [34, 6, 35, 16, 41, 1, 33, 27, 42, 7]).filter(p => all.includes(p));
  const ordered = [
    ...priorities,
    ...all.filter(p => !priorities.includes(p)),
  ];
  const offset = ((Math.max(0, params.dayOfYear) + Math.max(0, params.slotIndex ?? 0)) * size) % ordered.length;
  const batch: number[] = [];
  for (let i = 0; i < size; i++) {
    batch.push(ordered[(offset + i) % ordered.length]!);
  }
  return Array.from(new Set(batch));
}

export interface FuelValidationResult {
  valid: boolean;
  isOutlier: boolean;
  flags: string[];
  normalizedCategory: 'DIESEL' | 'GASOLINE_95' | 'LPG_AUTOGAS' | 'LPG_BULK' | 'LPG_CYLINDER' | 'OTHER';
}

/**
 * Validates Turkish fuel price observations for category sanity, tax/unit assumptions,
 * geographic plate range (0=national, 1..81=province), and statistical outlier bounds.
 * Never alters raw prices silently.
 */
export function validateFuelPriceRecord(params: {
  fuelCategory: 'DIESEL' | 'GASOLINE_95' | 'LPG_AUTOGAS' | 'LPG_BULK' | 'LPG_CYLINDER' | 'OTHER';
  priceTry: number;
  effectiveDate: string;
  provincePlateCode: number;
  unit: string;
  nowMs?: number;
}): FuelValidationResult {
  const flags: string[] = [];
  let isOutlier = false;

  if (!Number.isFinite(params.priceTry) || params.priceTry <= 0) {
    flags.push('NON_POSITIVE_PRICE');
    return { valid: false, isOutlier: true, flags, normalizedCategory: params.fuelCategory };
  }
  if (!Number.isInteger(params.provincePlateCode) || params.provincePlateCode < 0 || params.provincePlateCode > 81) {
    flags.push('INVALID_PROVINCE_PLATE');
  }
  const effMs = Date.parse(`${params.effectiveDate.slice(0, 10)}T00:00:00Z`);
  const nowMs = params.nowMs ?? Date.now();
  const todayIso = new Date(nowMs).toISOString().slice(0, 10);
  if (!Number.isFinite(effMs)) {
    flags.push('INVALID_EFFECTIVE_DATE');
  } else if (params.effectiveDate.slice(0, 10) > todayIso) {
    flags.push('FUTURE_EFFECTIVE_DATE');
  } else if ((nowMs - effMs) / 86_400_000 > 365) {
    flags.push('ARCHAIC_ARCHIVE_OVER_365D');
  }

  // AUD-18: Enforce unit / category compatibility
  const unitLow = params.unit.trim().toLocaleLowerCase('tr-TR');
  const isLitre = unitLow === 'litre' || unitLow === 'lt' || unitLow === 'l' || unitLow.includes('litre');
  const isKg = unitLow === 'kilogram' || unitLow === 'kg';
  if ((params.fuelCategory === 'DIESEL' || params.fuelCategory === 'GASOLINE_95' || params.fuelCategory === 'LPG_AUTOGAS') && !isLitre) {
    flags.push('INVALID_UNIT_FOR_ROAD_FUEL');
  }
  if ((params.fuelCategory === 'LPG_BULK' || params.fuelCategory === 'LPG_CYLINDER') && !isKg) {
    flags.push('INVALID_UNIT_FOR_BULK_LPG');
  }

  // Conservative 2026 Turkey retail pump price sanity bounds (TRY/L, KDV+ÖTV included)
  if (isLitre) {
    if (params.fuelCategory === 'DIESEL' && (params.priceTry < 30 || params.priceTry > 160)) {
      isOutlier = true;
      flags.push('DIESEL_PRICE_OUTLIER');
    } else if (params.fuelCategory === 'GASOLINE_95' && (params.priceTry < 30 || params.priceTry > 150)) {
      isOutlier = true;
      flags.push('GASOLINE_PRICE_OUTLIER');
    } else if (params.fuelCategory === 'LPG_AUTOGAS' && (params.priceTry < 15 || params.priceTry > 95)) {
      isOutlier = true;
      flags.push('LPG_AUTOGAS_PRICE_OUTLIER');
    }
  }

  const valid = !flags.includes('INVALID_PROVINCE_PLATE')
    && !flags.includes('INVALID_EFFECTIVE_DATE')
    && !flags.includes('FUTURE_EFFECTIVE_DATE')
    && !flags.includes('ARCHAIC_ARCHIVE_OVER_365D')
    && !flags.includes('INVALID_UNIT_FOR_ROAD_FUEL')
    && !flags.includes('INVALID_UNIT_FOR_BULK_LPG');

  return { valid, isOutlier, flags, normalizedCategory: params.fuelCategory };
}

export interface TurkishTrafficEvaluation {
  mode: 'LIVE_OBSERVATION' | 'HISTORICAL_ESTIMATE' | 'EMBEDDED_NO_ADD' | 'UNAVAILABLE';
  /** AUD-20: Explicitly separates citywide index proxies (e.g. İBB TI) from measured segment speeds. */
  speedBasis: 'CITYWIDE_INDEX_PROXY' | 'MEASURED_SEGMENT_SPEED' | 'HISTORICAL_BASELINE' | 'EMBEDDED_PROVIDER_ETA' | 'UNAVAILABLE';
  calibrationStatus: 'UNCALIBRATED_ENGINEERING_ESTIMATE' | 'PROVIDER_EMBEDDED' | 'NOT_APPLICABLE';
  multiplier: number;
  additionalDelayMinutes: number;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW' | 'UNAVAILABLE';
  doubleCountPrevented: boolean;
  note: string;
}

/**
 * Evaluates Turkish road-segment traffic delay multiplier using İBB live traffic index
 * (`TI`, 0–100 — citywide proxy, NEVER labeled as measured segment speed!) or historical
 * hour/day baseline, while preventing double-counting when the routing engine already
 * embedded traffic delays into ETA.
 */
export function evaluateTurkishTrafficDelay(params: {
  baseDrivingMinutes: number;
  /** AUD-28: Actual portion of the route (minutes) eligible for the citywide proxy (default = all). */
  scopedDrivingMinutes?: number;
  alreadyEmbeddedInEta: boolean;
  liveTrafficIndex: number | null;
  liveIndexAgeMinutes?: number | null;
  localHour: number;
  isWeekend: boolean;
  departureHoursAhead: number;
  hasActiveClosureOnSegment?: boolean;
}): TurkishTrafficEvaluation {
  if (params.alreadyEmbeddedInEta) {
    return {
      mode: 'EMBEDDED_NO_ADD',
      speedBasis: 'EMBEDDED_PROVIDER_ETA',
      calibrationStatus: 'PROVIDER_EMBEDDED',
      multiplier: 1.0,
      additionalDelayMinutes: 0,
      confidence: 'MEDIUM',
      doubleCountPrevented: true,
      note: 'TRAFFIC_ALREADY_EMBEDDED_IN_ROUTING_ETA_NO_DOUBLE_COUNT',
    };
  }

  if (params.baseDrivingMinutes <= 0) {
    return {
      mode: 'UNAVAILABLE',
      speedBasis: 'UNAVAILABLE',
      calibrationStatus: 'NOT_APPLICABLE',
      multiplier: 1.0,
      additionalDelayMinutes: 0,
      confidence: 'UNAVAILABLE',
      doubleCountPrevented: false,
      note: 'BASE_DRIVING_MINUTES_INVALID',
    };
  }

  // Only apply live İBB index for near-term departures (<= 4h ahead) and fresh observations (<= 45 min old)
  const isNearTerm = params.departureHoursAhead <= 4;
  const isFresh = params.liveIndexAgeMinutes === null || params.liveIndexAgeMinutes === undefined || params.liveIndexAgeMinutes <= 45;
  const scopedMinutes = params.scopedDrivingMinutes !== undefined
    ? Math.max(0, Math.min(params.baseDrivingMinutes, params.scopedDrivingMinutes))
    : params.baseDrivingMinutes;

  if (isNearTerm && isFresh && params.liveTrafficIndex !== null && Number.isFinite(params.liveTrafficIndex)) {
    if (scopedMinutes <= 0) {
      return {
        mode: 'UNAVAILABLE',
        speedBasis: 'UNAVAILABLE',
        calibrationStatus: 'NOT_APPLICABLE',
        multiplier: 1.0,
        additionalDelayMinutes: 0,
        confidence: 'UNAVAILABLE',
        doubleCountPrevented: false,
        note: 'ROUTE_OUTSIDE_ISTANBUL_IBB_PROXY_NOT_APPLIED',
      };
    }
    const ti = Math.max(0, Math.min(100, params.liveTrafficIndex));
    // Uncalibrated conservative engineering envelope mapping citywide İBB TI (0..100) -> delay multiplier (1.00..1.65)
    const mult = ti <= 20 ? 1.0 : ti <= 45 ? 1.0 + (ti - 20) * 0.008 : 1.2 + (ti - 45) * 0.0082;
    const roundedMult = Number(mult.toFixed(3));
    // AUD-28: Multiply ONLY the scoped Istanbul route minutes, NEVER the whole national journey!
    const extra = Math.max(0, Math.round(scopedMinutes * (roundedMult - 1)));
    const effectiveMult = Number(((params.baseDrivingMinutes + extra) / params.baseDrivingMinutes).toFixed(4));
    return {
      mode: 'LIVE_OBSERVATION',
      speedBasis: 'CITYWIDE_INDEX_PROXY',
      calibrationStatus: 'UNCALIBRATED_ENGINEERING_ESTIMATE',
      multiplier: effectiveMult,
      additionalDelayMinutes: extra,
      confidence: params.hasActiveClosureOnSegment ? 'MEDIUM' : 'LOW',
      doubleCountPrevented: false,
      note: params.hasActiveClosureOnSegment
        ? 'IBB_CITYWIDE_TI_PROXY_SCOPED_TO_ISTANBUL_WITH_ACTIVE_CLOSURE'
        : 'IBB_CITYWIDE_TI_PROXY_SCOPED_TO_ISTANBUL_PORTION_ONLY',
    };
  }

  // Historical Turkey arterial baseline for future departures (>4h) or missing live index
  const isPeak = !params.isWeekend && ((params.localHour >= 7 && params.localHour <= 9) || (params.localHour >= 17 && params.localHour <= 19));
  const histMult = isPeak ? 1.14 : params.isWeekend ? 1.02 : 1.05;
  const extra = Math.max(0, Math.round(params.baseDrivingMinutes * (histMult - 1)));
  return {
    mode: 'HISTORICAL_ESTIMATE',
    speedBasis: 'HISTORICAL_BASELINE',
    calibrationStatus: 'UNCALIBRATED_ENGINEERING_ESTIMATE',
    multiplier: histMult,
    additionalDelayMinutes: extra,
    confidence: 'LOW',
    doubleCountPrevented: false,
    note: isNearTerm
      ? 'HISTORICAL_FALLBACK_NO_FRESH_LIVE_INDEX'
      : 'FUTURE_DEPARTURE_LIVE_INDEX_EXCLUDED_HISTORICAL_USED',
  };
}

export interface WeatherRoadRiskEvaluation {
  icingRisk: 'LOW' | 'MODERATE' | 'HIGH' | 'UNKNOWN';
  overallRiskLevel: 'LOW' | 'MODERATE' | 'HIGH' | 'SEVERE' | 'UNAVAILABLE';
  calibrationStatus: 'UNCALIBRATED_ENGINEERING_ESTIMATE';
  consumptionMultiplier: number;
  travelTimeMultiplier: number;
  factors: string[];
  unsupportedEffects: string[];
}

/**
 * Evaluates defensible road-risk, fuel consumption, and travel-time multipliers
 * from route-ETA weather observations (MET Norway / Open-Meteo).
 * Keeps unsupported sensor fields explicitly documented instead of fabricating values.
 */
export function evaluateWeatherRoadRisk(params: {
  temperatureC: number | null;
  rainMmPerHr: number | null;
  snowCmPerHr?: number | null;
  windSpeedKmh: number | null;
  visibilityM?: number | null;
}): WeatherRoadRiskEvaluation {
  const factors: string[] = [];
  const unsupportedEffects: string[] = [];

  if (
    params.temperatureC === null
    && params.rainMmPerHr === null
    && (params.snowCmPerHr ?? null) === null
    && params.windSpeedKmh === null
  ) {
    return {
      icingRisk: 'UNKNOWN',
      overallRiskLevel: 'UNAVAILABLE',
      calibrationStatus: 'UNCALIBRATED_ENGINEERING_ESTIMATE',
      consumptionMultiplier: 1.0,
      travelTimeMultiplier: 1.0,
      factors: ['WEATHER_DATA_MISSING'],
      unsupportedEffects: ['VISIBILITY_UNAVAILABLE', 'SNOW_DEPTH_UNAVAILABLE'],
    };
  }

  let consMult = 1.0;
  let timeMult = 1.0;
  let riskScore = 0;

  // Icing risk assessment
  let icingRisk: WeatherRoadRiskEvaluation['icingRisk'] = 'LOW';
  const prec = (params.rainMmPerHr ?? 0) + (params.snowCmPerHr ?? 0) * 5;
  if (params.temperatureC === null) {
    icingRisk = 'UNKNOWN';
  } else if (params.temperatureC <= 0 && prec > 0.2) {
    icingRisk = 'HIGH';
    riskScore += 3;
    consMult += 0.05;
    timeMult += 0.14;
    factors.push('FREEZING_PRECIPITATION_ICING_RISK');
  } else if (params.temperatureC <= 2) {
    icingRisk = 'MODERATE';
    riskScore += 1;
    consMult += 0.025;
    timeMult += 0.04;
    factors.push('NEAR_FREEZING_COLD_AIR_DENSITY');
  } else if (params.temperatureC > 32) {
    consMult += 0.015;
    factors.push('HIGH_AMBIENT_HVAC_LOAD');
  }

  // Rain/Snow drag & caution
  if ((params.snowCmPerHr ?? 0) >= 1) {
    riskScore += 3;
    consMult += 0.06;
    timeMult += 0.18;
    factors.push('HEAVY_SNOW_DRAG_AND_SLOWDOWN');
  } else if ((params.rainMmPerHr ?? 0) >= 5) {
    riskScore += 2;
    consMult += 0.03;
    timeMult += 0.08;
    factors.push('HEAVY_RAIN_SLOWDOWN');
  } else if ((params.rainMmPerHr ?? 0) >= 0.5) {
    riskScore += 1;
    consMult += 0.01;
    timeMult += 0.03;
    factors.push('LIGHT_RAIN');
  }

  // Strong crosswind / headwind sensitivity (heavy curtain-sider trailers)
  if (params.windSpeedKmh !== null) {
    if (params.windSpeedKmh >= 55) {
      riskScore += 3;
      consMult += 0.055;
      timeMult += 0.08;
      factors.push('SEVERE_WIND_HIGH_PROFILE_TRUCK_WARNING');
    } else if (params.windSpeedKmh >= 35) {
      riskScore += 1;
      consMult += 0.03;
      timeMult += 0.03;
      factors.push('STRONG_WIND_AERO_DRAG');
    }
  } else {
    unsupportedEffects.push('WIND_SPEED_MISSING');
  }

  if (params.visibilityM === null || params.visibilityM === undefined) {
    unsupportedEffects.push('VISIBILITY_UNAVAILABLE');
  } else if (params.visibilityM < 200) {
    riskScore += 3;
    timeMult += 0.18;
    factors.push('DENSE_FOG_LOW_VISIBILITY');
  } else if (params.visibilityM < 1000) {
    riskScore += 1;
    timeMult += 0.06;
    factors.push('REDUCED_VISIBILITY');
  }

  if (params.snowCmPerHr === null || params.snowCmPerHr === undefined) {
    unsupportedEffects.push('SNOW_DEPTH_UNAVAILABLE');
  }

  const overallRiskLevel: WeatherRoadRiskEvaluation['overallRiskLevel'] =
    riskScore >= 6 ? 'SEVERE' : riskScore >= 3 ? 'HIGH' : riskScore >= 1 ? 'MODERATE' : 'LOW';

  return {
    icingRisk,
    overallRiskLevel,
    calibrationStatus: 'UNCALIBRATED_ENGINEERING_ESTIMATE',
    consumptionMultiplier: Number(consMult.toFixed(4)),
    travelTimeMultiplier: Number(timeMult.toFixed(4)),
    factors,
    unsupportedEffects,
  };
}

export interface DynamicCpieAlternativeInput {
  alternativeId: string;
  label: string;
  emptyApproachKm: number;
  loadedKm: number;
  returnLoadedKm?: number;
  refuelDetourKm?: number;
  baseDrivingMinutes: number;
  waitingMinutes: number;
  driverRestMinutes: number;
  litresPer100KmLoaded: number;
  litresPer100KmEmpty: number;
  fuelPriceTryPerLitre: string | null;
  verifiedTollTry: string | null;
  tollComplete: boolean;
  driverHourlyCostTry: string | null;
  fixedAllocatedTry: string | null;
  revenueTry: string | null;
  trafficEval: TurkishTrafficEvaluation;
  weatherEval: WeatherRoadRiskEvaluation;
  manualOverrideApplied?: boolean;
  sources: string[];
}

export interface DynamicCpieAlternativeResult {
  alternativeId: string;
  label: string;
  totalKm: string;
  totalCalendarMinutes: number;
  totalDrivingMinutes: number;
  exactLitres: string;
  displayLitres: string;
  fuelCostTry: string | null;
  tollCostTry: string | null;
  driverWaitCostTry: string | null;
  fixedCostTry: string | null;
  totalCostTry: string | null;
  profitTry: string | null;
  costPerKmTry: string | null;
  comparable: boolean;
  tags: Array<'FASTEST' | 'CHEAPEST' | 'MOST_PROFITABLE'>;
  missingComponents: string[];
  trafficSpeedBasis: TurkishTrafficEvaluation['speedBasis'];
  calibrationStatus: 'UNCALIBRATED_ENGINEERING_ESTIMATE' | 'PROVIDER_EMBEDDED' | 'VERIFIED_BASE';
  uncertaintyNote: string;
  roundingAudit: string;
  manualOverrideApplied: boolean;
  sources: string[];
}

/**
 * Dynamic CPIE alternative evaluator using strict Decimal.js arithmetic throughout.
 * Computes fuel cost from unrounded exact litres (eliminating display-rounding drift
 * such as `161.596800 × 87.10 = 14,075.08` vs `161.60 × 87.10 = 14,075.36`).
 * Incomplete alternatives NEVER win `CHEAPEST` or `MOST_PROFITABLE`.
 */
export function buildDynamicCpieComparison(
  inputs: readonly DynamicCpieAlternativeInput[],
): DynamicCpieAlternativeResult[] {
  const results: DynamicCpieAlternativeResult[] = inputs.map(inp => {
    const missing: string[] = [];
    const totalKmDec = decimal(inp.emptyApproachKm)
      .add(inp.loadedKm)
      .add(inp.returnLoadedKm ?? 0)
      .add(inp.refuelDetourKm ?? 0);

    const loadedKmDec = decimal(inp.loadedKm).add(inp.returnLoadedKm ?? 0);
    const emptyKmDec = decimal(inp.emptyApproachKm).add(inp.refuelDetourKm ?? 0);

    // Base exact litres multiplied by weather consumption multiplier (never rounded mid-calculation!)
    const baseLitresExact = loadedKmDec
      .mul(inp.litresPer100KmLoaded)
      .div(100)
      .add(emptyKmDec.mul(inp.litresPer100KmEmpty).div(100));
    const exactLitresDec = baseLitresExact.mul(inp.weatherEval.consumptionMultiplier);

    const fuelCostDec =
      inp.fuelPriceTryPerLitre !== null && Number(inp.fuelPriceTryPerLitre) > 0
        ? exactLitresDec.mul(inp.fuelPriceTryPerLitre)
        : null;
    if (!fuelCostDec) missing.push('FUEL_PRICE_MISSING');

    const tollCostDec = inp.tollComplete && inp.verifiedTollTry !== null ? decimal(inp.verifiedTollTry) : null;
    if (!inp.tollComplete || tollCostDec === null) missing.push('TOLL_COVERAGE_INCOMPLETE');

    const weatherExtraMin = Math.max(
      0,
      Math.round(inp.baseDrivingMinutes * (inp.weatherEval.travelTimeMultiplier - 1)),
    );
    const totalDrivingMin = inp.baseDrivingMinutes + inp.trafficEval.additionalDelayMinutes + weatherExtraMin;
    const totalCalendarMin = totalDrivingMin + inp.waitingMinutes + inp.driverRestMinutes;

    const activeWorkHours = decimal(totalDrivingMin + inp.waitingMinutes).div(60);
    // AUD-24/25: NEVER substitute zero for unknown driver or fixed costs!
    const driverCostDec = inp.driverHourlyCostTry !== null ? activeWorkHours.mul(inp.driverHourlyCostTry) : null;
    if (driverCostDec === null) missing.push('DRIVER_COST_MISSING');
    const fixedCostDec = inp.fixedAllocatedTry !== null ? decimal(inp.fixedAllocatedTry) : null;
    if (fixedCostDec === null) missing.push('FIXED_COST_MISSING');

    const totalCostDec =
      fuelCostDec !== null && tollCostDec !== null && driverCostDec !== null && fixedCostDec !== null
        ? fuelCostDec.add(tollCostDec).add(driverCostDec).add(fixedCostDec)
        : null;

    const profitDec =
      totalCostDec !== null && inp.revenueTry !== null
        ? decimal(inp.revenueTry).sub(totalCostDec)
        : null;

    const comparable = totalCostDec !== null && missing.length === 0;
    const costPerKm = totalCostDec !== null && totalKmDec.gt(0) ? money(totalCostDec.div(totalKmDec)) : null;

    const uncertaintyParts: string[] = [];
    if (inp.trafficEval.mode === 'HISTORICAL_ESTIMATE') uncertaintyParts.push('TRAFFIC_HISTORICAL');
    if (inp.trafficEval.speedBasis === 'CITYWIDE_INDEX_PROXY') uncertaintyParts.push('TRAFFIC_CITYWIDE_PROXY');
    if (inp.weatherEval.overallRiskLevel === 'UNAVAILABLE') uncertaintyParts.push('WEATHER_MISSING');
    if (inp.weatherEval.unsupportedEffects.length > 0) uncertaintyParts.push('WEATHER_PARTIAL_SENSORS');
    const usesUncalibrated =
      inp.trafficEval.calibrationStatus === 'UNCALIBRATED_ENGINEERING_ESTIMATE'
      || inp.weatherEval.overallRiskLevel !== 'UNAVAILABLE';
    if (usesUncalibrated) uncertaintyParts.push('UNCALIBRATED_ENGINEERING_ESTIMATE');

    return {
      alternativeId: inp.alternativeId,
      label: inp.label,
      totalKm: totalKmDec.toFixed(2),
      totalCalendarMinutes: totalCalendarMin,
      totalDrivingMinutes: totalDrivingMin,
      exactLitres: exactLitresDec.toFixed(6),
      displayLitres: exactLitresDec.toFixed(2),
      fuelCostTry: fuelCostDec ? money(fuelCostDec) : null,
      tollCostTry: tollCostDec ? money(tollCostDec) : null,
      driverWaitCostTry: driverCostDec ? money(driverCostDec) : null,
      fixedCostTry: fixedCostDec ? money(fixedCostDec) : null,
      totalCostTry: totalCostDec ? money(totalCostDec) : null,
      profitTry: profitDec ? money(profitDec) : null,
      costPerKmTry: costPerKm,
      comparable,
      tags: [],
      missingComponents: missing,
      trafficSpeedBasis: inp.trafficEval.speedBasis,
      calibrationStatus: usesUncalibrated
        ? 'UNCALIBRATED_ENGINEERING_ESTIMATE'
        : inp.trafficEval.calibrationStatus === 'PROVIDER_EMBEDDED'
          ? 'PROVIDER_EMBEDDED'
          : 'VERIFIED_BASE',
      uncertaintyNote: uncertaintyParts.length > 0 ? uncertaintyParts.join(',') : 'LOW_UNCERTAINTY_VERIFIED_INPUTS',
      roundingAudit: 'DECIMAL_JS_FULL_PRECISION_BEFORE_FINAL_2DP_MONEY_ROUNDING',
      manualOverrideApplied: Boolean(inp.manualOverrideApplied),
      sources: inp.sources,
    };
  });

  if (results.length === 0) return results;

  const minMin = Math.min(...results.map(r => r.totalCalendarMinutes));
  for (const r of results) {
    if (r.totalCalendarMinutes === minMin) r.tags.push('FASTEST');
  }

  const comparablePool = results.filter(r => r.comparable && r.totalCostTry !== null);
  if (comparablePool.length > 0) {
    const minCost = comparablePool.reduce((m, r) => (decimal(r.totalCostTry!).lt(m) ? decimal(r.totalCostTry!) : m), decimal(comparablePool[0]!.totalCostTry!));
    for (const r of comparablePool) {
      if (decimal(r.totalCostTry!).eq(minCost)) r.tags.push('CHEAPEST');
    }
    const withProfit = comparablePool.filter(r => r.profitTry !== null);
    if (withProfit.length > 0) {
      const maxProfit = withProfit.reduce((m, r) => (decimal(r.profitTry!).gt(m) ? decimal(r.profitTry!) : m), decimal(withProfit[0]!.profitTry!));
      for (const r of withProfit) {
        if (decimal(r.profitTry!).eq(maxProfit)) r.tags.push('MOST_PROFITABLE');
      }
    }
  }

  return results;
}

export interface RoadClosureEventInput {
  roadCode?: string | null;
  corridorLabel?: string | null;
  provincePlateCode?: number | null;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'SEVERE' | string;
  reason?: string | null;
  observedAtIso: string;
  expiresAtIso?: string | null;
  sourceProvider: string;
}

export interface RoadClosureEvaluationResult {
  activeClosures: RoadClosureEventInput[];
  staleClosuresIgnored: number;
  uncoveredProvinces: number[];
  restrictionGuaranteeStatus: 'VERIFIED' | 'PARTIAL_UNVERIFIED' | 'UNAVAILABLE';
  routeEligible: boolean;
  warnings: string[];
}

const REQUIRED_TRUCK_DIMENSIONS = ['height', 'width', 'length', 'weight'] as const;

export function evaluateRoadClosuresAndRestrictions(params: {
  routeProvincePlates: readonly number[];
  roadNames: readonly string[];
  closures: readonly RoadClosureEventInput[];
  nowIso: string;
  maxClosureAgeHours?: number;
  checkedDimensions?: readonly string[];
  hasIstanbulLiveProxy?: boolean;
}): RoadClosureEvaluationResult {
  const maxAgeHours = params.maxClosureAgeHours ?? 24;
  const nowMs = Date.parse(params.nowIso);
  const platesSet = new Set(params.routeProvincePlates);
  const normalizedRoads = params.roadNames
    .map(r => r.trim().toUpperCase())
    .filter(r => r.length >= 2);

  const activeClosures: RoadClosureEventInput[] = [];
  let staleClosuresIgnored = 0;

  for (const closure of params.closures) {
    const obsMs = Date.parse(closure.observedAtIso);
    if (!Number.isFinite(obsMs) || (Number.isFinite(nowMs) && (obsMs > nowMs + 5 * 60_000 || (nowMs - obsMs) / 3_600_000 > maxAgeHours))) {
      staleClosuresIgnored += 1;
      continue;
    }
    if (closure.expiresAtIso) {
      const expMs = Date.parse(closure.expiresAtIso);
      if (Number.isFinite(expMs) && Number.isFinite(nowMs) && expMs < nowMs) {
        staleClosuresIgnored += 1;
        continue;
      }
    }

    const plateMatches =
      closure.provincePlateCode !== null
      && closure.provincePlateCode !== undefined
      && platesSet.has(closure.provincePlateCode);
    const code = (closure.roadCode ?? '').trim().toUpperCase();
    const corridor = (closure.corridorLabel ?? '').trim().toUpperCase();
    const roadMatches =
      (code.length >= 2 && normalizedRoads.some(r => r.includes(code) || code.includes(r)))
      || (corridor.length >= 2 && normalizedRoads.some(r => r.includes(corridor) || corridor.includes(r)));

    if (plateMatches || roadMatches) {
      activeClosures.push(closure);
    }
  }

  // Istanbul (34) is the only province with a citywide live index proxy (IBB).
  const uncoveredProvinces = Array.from(platesSet).filter(
    plate => plate !== 34 || !params.hasIstanbulLiveProxy,
  );

  const warnings: string[] = [];
  for (const c of activeClosures) {
    const label = (c.roadCode || c.corridorLabel || (c.provincePlateCode ? `TR-${c.provincePlateCode}` : 'UNKNOWN')).toUpperCase();
    warnings.push(`KGM_CLOSURE_ON_CORRIDOR:${label}:${c.severity.toUpperCase()}`);
  }
  if (uncoveredProvinces.some(p => p !== 34)) {
    warnings.push(`NATIONAL_TRAFFIC_FLOW_UNAVAILABLE:${uncoveredProvinces.filter(p => p !== 34).sort((a, b) => a - b).join(',')}`);
  }
  if (staleClosuresIgnored > 0) {
    warnings.push(`STALE_ROAD_CLOSURES_IGNORED:${staleClosuresIgnored}`);
  }

  const checkedSet = new Set((params.checkedDimensions ?? []).map(d => d.toLowerCase()));
  const allDimsChecked = REQUIRED_TRUCK_DIMENSIONS.every(d => checkedSet.has(d));
  let restrictionGuaranteeStatus: RoadClosureEvaluationResult['restrictionGuaranteeStatus'];
  if (!allDimsChecked) {
    restrictionGuaranteeStatus = checkedSet.size > 0 ? 'PARTIAL_UNVERIFIED' : 'UNAVAILABLE';
    warnings.push('TRUCK_RESTRICTIONS_UNVERIFIED_DIMENSIONS');
  } else if (activeClosures.length > 0) {
    restrictionGuaranteeStatus = 'PARTIAL_UNVERIFIED';
  } else {
    restrictionGuaranteeStatus = 'VERIFIED';
  }

  const hasBlockingClosure = activeClosures.some(c => {
    const sev = c.severity.toUpperCase();
    return sev === 'HIGH' || sev === 'SEVERE';
  });
  return {
    activeClosures,
    staleClosuresIgnored,
    uncoveredProvinces,
    restrictionGuaranteeStatus,
    routeEligible: !hasBlockingClosure,
    warnings,
  };
}
