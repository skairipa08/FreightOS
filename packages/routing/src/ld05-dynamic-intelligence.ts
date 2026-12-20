import { decimal, money } from '@freightos/cpie';

export const TURKEY_PROVINCE_CENTROIDS: ReadonlyArray<{ plate: number; names: readonly string[]; lat: number; lon: number }> = [
  { plate: 1, names: ['adana'], lat: 37.0, lon: 35.32 },
  { plate: 6, names: ['ankara'], lat: 39.93, lon: 32.86 },
  { plate: 7, names: ['antalya'], lat: 36.89, lon: 30.71 },
  { plate: 9, names: ['aydin', 'aydın'], lat: 37.85, lon: 27.84 },
  { plate: 10, names: ['balikesir', 'balıkesir'], lat: 39.65, lon: 27.88 },
  { plate: 14, names: ['bolu'], lat: 40.73, lon: 31.61 },
  { plate: 16, names: ['bursa'], lat: 40.19, lon: 29.06 },
  { plate: 17, names: ['canakkale', 'çanakkale'], lat: 40.15, lon: 26.41 },
  { plate: 20, names: ['denizli'], lat: 37.78, lon: 29.09 },
  { plate: 21, names: ['diyarbakir', 'diyarbakır'], lat: 37.91, lon: 40.23 },
  { plate: 22, names: ['edirne'], lat: 41.67, lon: 26.56 },
  { plate: 25, names: ['erzurum'], lat: 39.9, lon: 41.27 },
  { plate: 26, names: ['eskisehir', 'eskişehir'], lat: 39.77, lon: 30.52 },
  { plate: 27, names: ['gaziantep'], lat: 37.07, lon: 37.38 },
  { plate: 31, names: ['hatay', 'iskenderun'], lat: 36.2, lon: 36.16 },
  { plate: 33, names: ['mersin', 'icel', 'içel'], lat: 36.81, lon: 34.64 },
  { plate: 34, names: ['istanbul', 'i̇stanbul', 'tuzla', 'pendik', 'hadimkoy', 'hadımköy', 'ikitelli'], lat: 41.01, lon: 28.98 },
  { plate: 35, names: ['izmir', 'i̇zmir', 'aliaga', 'aliağa'], lat: 38.42, lon: 27.14 },
  { plate: 38, names: ['kayseri'], lat: 38.73, lon: 35.48 },
  { plate: 41, names: ['kocaeli', 'izmit', 'i̇zmit', 'gebze', 'dilovasi', 'dilovası'], lat: 40.76, lon: 29.92 },
  { plate: 42, names: ['konya'], lat: 37.87, lon: 32.48 },
  { plate: 44, names: ['malatya'], lat: 38.35, lon: 38.31 },
  { plate: 45, names: ['manisa'], lat: 38.61, lon: 27.43 },
  { plate: 54, names: ['sakarya', 'adapazari', 'adapazarı'], lat: 40.77, lon: 30.4 },
  { plate: 55, names: ['samsun'], lat: 41.29, lon: 36.33 },
  { plate: 59, names: ['tekirdag', 'tekirdağ', 'corlu', 'çorlu'], lat: 40.98, lon: 27.51 },
  { plate: 61, names: ['trabzon'], lat: 41.0, lon: 39.72 },
  { plate: 63, names: ['sanliurfa', 'şanlıurfa'], lat: 37.16, lon: 38.79 },
];

/**
 * AUD-05: Infers ordered Turkish province plate codes from actual route locations
 * (name/city matching first, coarse coordinate proximity strictly for fuel province lookup —
 * NEVER used for road distance or toll calculations).
 */
export function inferTurkishProvincePlates(
  locations: ReadonlyArray<{ country?: string | null; city?: string | null; label?: string | null; lat?: number | null; lng?: number | null }>,
): number[] {
  const plates: number[] = [];
  for (const loc of locations) {
    if (loc.country && loc.country.toUpperCase() !== 'TR') continue;
    const text = `${loc.city ?? ''} ${loc.label ?? ''}`.toLocaleLowerCase('tr-TR');
    let matchedPlate: number | null = null;
    for (const p of TURKEY_PROVINCE_CENTROIDS) {
      if (p.names.some((n) => text.includes(n))) {
        matchedPlate = p.plate;
        break;
      }
    }
    if (matchedPlate === null && typeof loc.lat === 'number' && typeof loc.lng === 'number' && Number.isFinite(loc.lat) && Number.isFinite(loc.lng)) {
      let bestDist2 = Infinity;
      let bestPlate: number | null = null;
      for (const p of TURKEY_PROVINCE_CENTROIDS) {
        const dLat = loc.lat - p.lat;
        const dLon = loc.lng - p.lon;
        const d2 = dLat * dLat + dLon * dLon;
        if (d2 < bestDist2) {
          bestDist2 = d2;
          bestPlate = p.plate;
        }
      }
      // Only accept within ~1.0 deg coarse region envelope inside Turkey
      if (bestPlate !== null && bestDist2 <= 1.0) {
        matchedPlate = bestPlate;
      }
    }
    if (matchedPlate !== null && !plates.includes(matchedPlate)) {
      plates.push(matchedPlate);
    }
  }
  return plates;
}

/**
 * AUD-23: Picks the weather forecast snapshot closest in arrival time (and space) to a route ETA.
 */
export function selectWeatherSnapshotForArrival<T extends {
  gridLat: string | number;
  gridLon: string | number;
  validAt: string;
}>(
  snapshots: readonly T[],
  targetLat: number | null,
  targetLng: number | null,
  targetEtaIso: string,
  maxTimeDiffHours = 12,
): T | null {
  const targetMs = Date.parse(targetEtaIso);
  if (!Number.isFinite(targetMs) || snapshots.length === 0) return null;
  let best: T | null = null;
  let bestScore = Infinity;
  for (const s of snapshots) {
    const validMs = Date.parse(s.validAt);
    if (!Number.isFinite(validMs)) continue;
    const dtHours = Math.abs(validMs - targetMs) / 3_600_000;
    if (dtHours > maxTimeDiffHours) continue;
    const sLat = Number(s.gridLat);
    const sLon = Number(s.gridLon);
    let spatialPenalty = 0;
    if (targetLat !== null && targetLng !== null && Number.isFinite(sLat) && Number.isFinite(sLon)) {
      spatialPenalty = Math.abs(targetLat - sLat) + Math.abs(targetLng - sLon);
      if (spatialPenalty > 3.5) continue;
    }
    const score = spatialPenalty * 10 + dtHours;
    if (score < bestScore) {
      bestScore = score;
      best = s;
    }
  }
  return best;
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

  if (isNearTerm && isFresh && params.liveTrafficIndex !== null && Number.isFinite(params.liveTrafficIndex)) {
    const ti = Math.max(0, Math.min(100, params.liveTrafficIndex));
    // Uncalibrated conservative engineering envelope mapping citywide İBB TI (0..100) -> delay multiplier (1.00..1.65)
    const mult = ti <= 20 ? 1.0 : ti <= 45 ? 1.0 + (ti - 20) * 0.008 : 1.2 + (ti - 45) * 0.0082;
    const roundedMult = Number(mult.toFixed(3));
    const extra = Math.max(0, Math.round(params.baseDrivingMinutes * (roundedMult - 1)));
    return {
      mode: 'LIVE_OBSERVATION',
      speedBasis: 'CITYWIDE_INDEX_PROXY',
      calibrationStatus: 'UNCALIBRATED_ENGINEERING_ESTIMATE',
      multiplier: roundedMult,
      additionalDelayMinutes: extra,
      confidence: params.hasActiveClosureOnSegment ? 'MEDIUM' : 'LOW',
      doubleCountPrevented: false,
      note: params.hasActiveClosureOnSegment
        ? 'IBB_CITYWIDE_TI_PROXY_WITH_ACTIVE_CLOSURE_ALERT_NOT_SEGMENT_SPEED'
        : 'IBB_CITYWIDE_TI_PROXY_APPLIED_NOT_MEASURED_SEGMENT_SPEED',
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
  driverHourlyCostTry: string;
  fixedAllocatedTry: string;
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
  driverWaitCostTry: string;
  fixedCostTry: string;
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
    const driverCostDec = activeWorkHours.mul(inp.driverHourlyCostTry);
    const fixedCostDec = decimal(inp.fixedAllocatedTry);

    const totalCostDec =
      fuelCostDec !== null && tollCostDec !== null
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
      driverWaitCostTry: money(driverCostDec),
      fixedCostTry: money(fixedCostDec),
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
