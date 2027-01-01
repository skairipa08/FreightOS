import Decimal from 'decimal.js';
import {
  normalizeFuelTaxBasis,
  type FuelPlanRequest,
  type FuelPlanResponse,
  type FuelPriceObservationInput,
  type FuelPriceSourceKind,
  type FuelReconcileRequest,
  type FuelReconcileResponse,
  type FuelStopPlanItem,
  type FuelTaxBasisKdv,
  type FuelTypeCode,
  type SmartRestFacilityDetour,
  type TrFuelStationRecord,
} from '@freightos/contracts';
import { curveConsumption } from '@freightos/cpie';
import {
  evaluateEnvironmentalFuelImpact,
  type EnvironmentFuelLegInput,
} from './environment-fuel';
import {
  assertLegsInsideTurkey,
  type SmartRestRoadDetourMeasurer,
} from './smart-rest-planner';
import {
  getAllTrFuelStations,
  TR_FUEL_STATIONS_META,
} from './tr-fuel-stations';

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function parseDec(v: string | null | undefined): Decimal | null {
  if (v === null || v === undefined || v.trim() === '') return null;
  try {
    const d = new Decimal(v);
    return d.isFinite() ? d : null;
  } catch {
    return null;
  }
}

interface CorridorPoint {
  legId: string;
  lng: number;
  lat: number;
  routeKm: number;
  legStartCoord: [number, number];
  legEndCoord: [number, number];
}

/**
 * Flatten ordered road geometry into cumulative route-km samples using planar arc-length
 * parameterization proportional to each leg's road `distanceKm`.
 * Never uses or surfaces Haversine / straight-line distance as route or detour km.
 */
function buildCorridorSamples(legs: FuelPlanRequest['legs']): {
  points: CorridorPoint[];
  totalRouteKm: number;
  totalDrivingMinutes: number;
} {
  const points: CorridorPoint[] = [];
  let cumKm = 0;
  let cumDrive = 0;

  for (const leg of legs) {
    const geom = leg.geometry;
    const legKm = Math.max(0, leg.distanceKm);
    const legStart: [number, number] = [geom[0][0], geom[0][1]];
    const legEnd: [number, number] = [geom[geom.length - 1][0], geom[geom.length - 1][1]];
    cumDrive += Math.max(0, leg.drivingMinutes);

    const cumArc: number[] = new Array(geom.length).fill(0);
    for (let i = 1; i < geom.length; i++) {
      cumArc[i] = cumArc[i - 1] + Math.hypot(geom[i][0] - geom[i - 1][0], geom[i][1] - geom[i - 1][1]);
    }
    const totalArc = cumArc[cumArc.length - 1];

    // Sample vertices conservatively (keep stride bounded on ultra-dense polylines)
    const stride = geom.length > 600 ? Math.ceil(geom.length / 600) : 1;
    for (let i = 0; i < geom.length; i += stride) {
      const ratio = totalArc > 0 ? cumArc[i] / totalArc : geom.length > 1 ? i / (geom.length - 1) : 0;
      points.push({
        legId: leg.legId,
        lng: geom[i][0],
        lat: geom[i][1],
        routeKm: cumKm + legKm * ratio,
        legStartCoord: legStart,
        legEndCoord: legEnd,
      });
    }
    const lastIdx = geom.length - 1;
    if (lastIdx % stride !== 0) {
      points.push({
        legId: leg.legId,
        lng: geom[lastIdx][0],
        lat: geom[lastIdx][1],
        routeKm: cumKm + legKm,
        legStartCoord: legStart,
        legEndCoord: legEnd,
      });
    }
    cumKm += legKm;
  }

  return {
    points,
    totalRouteKm: round1(cumKm),
    totalDrivingMinutes: round1(cumDrive),
  };
}

interface IndexedStation {
  station: TrFuelStationRecord;
  routeKm: number;
  anchorCoord: [number, number];
  legStartCoord: [number, number];
  legEndCoord: [number, number];
  rawDegSq: number;
}

function indexStationsAlongCorridor(
  stations: readonly TrFuelStationRecord[],
  corridor: readonly CorridorPoint[],
  halfWindowDeg: number,
  onlyVerifiedHgvAccess: boolean,
): IndexedStation[] {
  if (corridor.length === 0) return [];
  const winSq = halfWindowDeg * halfWindowDeg;
  const indexed: IndexedStation[] = [];

  for (const st of stations) {
    if (onlyVerifiedHgvAccess && st.hgvAccess === 'UNKNOWN') continue;
    let bestSq = winSq;
    let bestPt: CorridorPoint | null = null;
    for (let i = 0; i < corridor.length; i++) {
      const p = corridor[i];
      const dlng = st.lng - p.lng;
      if (Math.abs(dlng) > halfWindowDeg) continue;
      const dlat = st.lat - p.lat;
      if (Math.abs(dlat) > halfWindowDeg) continue;
      const sq = dlng * dlng + dlat * dlat;
      if (sq < bestSq) {
        bestSq = sq;
        bestPt = p;
      }
    }
    if (!bestPt) continue;
    indexed.push({
      station: st,
      routeKm: round1(bestPt.routeKm),
      anchorCoord: [bestPt.lng, bestPt.lat],
      legStartCoord: bestPt.legStartCoord,
      legEndCoord: bestPt.legEndCoord,
      rawDegSq: bestSq,
    });
  }

  indexed.sort((a, b) => a.routeKm - b.routeKm || a.rawDegSq - b.rawDegSq);
  return indexed;
}

const NON_LIQUID_ENERGIES = new Set(['ELECTRIC', 'LNG', 'CNG', 'HYDROGEN']);
const LIQUID_FUEL_ENERGIES = new Set(['DIESEL', 'HVO', 'B100', 'GASOLINE', 'LPG']);
const MAX_DETOUR_CALLS_PER_PLAN = 16;

interface ResolvedStationPrice {
  priceStr: string | null;
  sourceKind: FuelPriceSourceKind;
  sourceLabel: string | null;
  observedAtIso: string | null;
  freshness: 'FRESH' | 'STALE' | 'FUTURE_REJECTED' | 'UNAVAILABLE';
  taxBasis: FuelTaxBasisKdv;
  excludedExclusive?: boolean;
}

function resolvePriceForStation(
  station: TrFuelStationRecord,
  observations: readonly FuelPriceObservationInput[],
  referenceIso: string,
  maxAgeDays: number,
): ResolvedStationPrice {
  const refMs = Date.parse(referenceIso);
  const maxAgeMs = maxAgeDays * 86_400_000;

  // Prefer exact station match over province-level reference price
  const rawStationMatches = observations.filter(o => o.stationId === station.stationId);
  const rawProvinceMatches = observations.filter(
    o => !o.stationId && o.provincePlateCode === station.provincePlateCode,
  );
  const hasExclusive = [...rawStationMatches, ...rawProvinceMatches].some(
    o => normalizeFuelTaxBasis(o.taxBasis) === 'KDV_EXCLUSIVE',
  );
  const stationMatches = rawStationMatches.filter(o => normalizeFuelTaxBasis(o.taxBasis) !== 'KDV_EXCLUSIVE');
  const provinceMatches = rawProvinceMatches.filter(o => normalizeFuelTaxBasis(o.taxBasis) !== 'KDV_EXCLUSIVE');
  const ordered = [...stationMatches, ...provinceMatches];
  if (ordered.length === 0) {
    return {
      priceStr: null,
      sourceKind: 'UNAVAILABLE',
      sourceLabel: null,
      observedAtIso: null,
      freshness: 'UNAVAILABLE',
      taxBasis: 'UNKNOWN',
      excludedExclusive: hasExclusive,
    };
  }

  const evalFreshness = (obs: FuelPriceObservationInput): 'FRESH' | 'STALE' | 'FUTURE_REJECTED' => {
    const obsMs = Date.parse(obs.observedAtIso);
    if (!Number.isFinite(obsMs) || !Number.isFinite(refMs)) return 'STALE';
    if (obsMs > refMs + 60_000) return 'FUTURE_REJECTED';
    if (refMs - obsMs > maxAgeMs) return 'STALE';
    return 'FRESH';
  };

  // Pick freshest valid observation; prefer station-specific over province median
  const pickFrom = (list: FuelPriceObservationInput[]): ResolvedStationPrice | null => {
    if (list.length === 0) return null;
    const scored = list.map(obs => ({ obs, freshness: evalFreshness(obs), ms: Date.parse(obs.observedAtIso) }));
    const fresh = scored.filter(x => x.freshness === 'FRESH').sort((a, b) => b.ms - a.ms);
    if (fresh.length > 0) {
      const top = fresh[0];
      return {
        priceStr: new Decimal(top.obs.priceTryPerLitre).toFixed(2),
        sourceKind: top.obs.sourceKind,
        sourceLabel: top.obs.sourceLabel,
        observedAtIso: top.obs.observedAtIso,
        freshness: 'FRESH',
        taxBasis: normalizeFuelTaxBasis(top.obs.taxBasis),
        excludedExclusive: hasExclusive,
      };
    }
    const stale = scored.filter(x => x.freshness === 'STALE').sort((a, b) => b.ms - a.ms);
    if (stale.length > 0) {
      const top = stale[0];
      return {
        priceStr: new Decimal(top.obs.priceTryPerLitre).toFixed(2),
        sourceKind: top.obs.sourceKind,
        sourceLabel: top.obs.sourceLabel,
        observedAtIso: top.obs.observedAtIso,
        freshness: 'STALE',
        taxBasis: normalizeFuelTaxBasis(top.obs.taxBasis),
        excludedExclusive: hasExclusive,
      };
    }
    const future = scored[0];
    return {
      priceStr: null,
      sourceKind: future.obs.sourceKind,
      sourceLabel: future.obs.sourceLabel,
      observedAtIso: future.obs.observedAtIso,
      freshness: 'FUTURE_REJECTED',
      taxBasis: normalizeFuelTaxBasis(future.obs.taxBasis),
      excludedExclusive: hasExclusive,
    };
  };

  const stPick = pickFrom(stationMatches);
  if (stPick && stPick.freshness === 'FRESH') return stPick;
  const provPick = pickFrom(provinceMatches);
  if (provPick && provPick.freshness === 'FRESH') return provPick;
  return stPick ?? provPick!;
}

/**
 * Compute consumption adjustments by REUSING `@freightos/routing`'s `evaluateEnvironmentalFuelImpact`
 * alongside explicit payload & speed adjustments.
 * Always reports `accuracyGuaranteed: false` — never fabricates precision.
 */
function computeEffectiveConsumption(
  request: FuelPlanRequest,
  totalRouteKm: number,
  totalDrivingMinutes: number,
): FuelPlanResponse['consumption'] {
  const base = request.consumption.baseLPer100Km;
  if (base === null || totalRouteKm <= 0) {
    return {
      effectiveLPer100Km: null,
      baseLPer100Km: base,
      loadAdjustmentPct: 0,
      elevationAdjustmentPct: 0,
      environmentAdjustmentPct: 0,
      source: base === null ? 'UNAVAILABLE' : request.consumption.consumptionSource,
      accuracyGuaranteed: false,
    };
  }

  // When an explicit consumptionCurve is provided, interpolate via canonical @freightos/cpie curveConsumption
  let baseWithLoad: number;
  let loadAdjustmentPct: number;
  let effectiveBase = base;
  if (request.consumption.consumptionCurve) {
    try {
      const curve = request.consumption.consumptionCurve;
      const payloadStr = String(Math.max(0, request.consumption.payloadKg));
      const grossStr = String(14_500 + Math.max(0, request.consumption.payloadKg));
      const weightStr = curve.basis === 'GROSS_KG' ? grossStr : payloadStr;
      const zeroStr = curve.basis === 'GROSS_KG' ? '14500' : '0';
      const interp = curveConsumption(curve, weightStr);
      const zeroInterp = curveConsumption(curve, zeroStr);
      if (interp !== null && zeroInterp !== null) {
        baseWithLoad = interp.toNumber();
        effectiveBase = zeroInterp.toNumber();
        loadAdjustmentPct = effectiveBase > 0 ? round1(((baseWithLoad - effectiveBase) / effectiveBase) * 100) : 0;
      } else {
        const payloadTon = Math.min(40, Math.max(0, request.consumption.payloadKg / 1000));
        loadAdjustmentPct = round1(payloadTon * 0.55);
        baseWithLoad = base * (1 + loadAdjustmentPct / 100);
      }
    } catch {
      const payloadTon = Math.min(40, Math.max(0, request.consumption.payloadKg / 1000));
      loadAdjustmentPct = round1(payloadTon * 0.55);
      baseWithLoad = base * (1 + loadAdjustmentPct / 100);
    }
  } else {
    // Payload scaling relative to typical tractor+trailer payload (0..26t)
    const payloadTon = Math.min(40, Math.max(0, request.consumption.payloadKg / 1000));
    loadAdjustmentPct = round1(payloadTon * 0.55); // ~+13.2% at 24t payload
    baseWithLoad = base * (1 + loadAdjustmentPct / 100);
  }

  // Average grade from optional route elevation gain
  const avgGradePct =
    request.consumption.elevationGainM !== null
    && request.consumption.elevationGainM !== undefined
    && totalRouteKm > 0
      ? Math.min(6, (request.consumption.elevationGainM / (totalRouteKm * 1000)) * 100)
      : null;

  // Reuse canonical `evaluateEnvironmentalFuelImpact` for grade, ambient temperature & headwind deltas
  const envLeg: EnvironmentFuelLegInput = {
    legId: 'fuel-env-leg-0',
    sequence: 0,
    payloadKg: Math.round(request.consumption.payloadKg),
    drivingMinutes: totalDrivingMinutes,
    segments: [
      {
        distanceKm: totalRouteKm,
        grossWeightKg: Math.round(14_500 + request.consumption.payloadKg),
        averageGradePct: avgGradePct,
        weatherSample:
          (request.consumption.ambientTempC !== null && request.consumption.ambientTempC !== undefined)
          || (request.consumption.headwindKmh !== null && request.consumption.headwindKmh !== undefined)
            ? {
                horizonExceeded: false,
                temperatureC: request.consumption.ambientTempC ?? null,
                headwindKmh: request.consumption.headwindKmh ?? null,
                rainMmPerHr: null,
                snowCmPerHr: null,
              }
            : null,
      },
    ],
  };

  const envImpact = evaluateEnvironmentalFuelImpact({
    legs: [envLeg],
    fuelPricePerLitre: null,
    currency: 'TRY',
    nowUtc: request.departureAtUtc,
    calibrationStatus:
      request.consumption.consumptionSource === 'CALIBRATED_FULL_TO_FULL'
        ? 'TELEMETRY_CALIBRATED'
        : 'UNVERIFIED_ENGINEERING_ESTIMATE',
  });

  const gradeDeltaL = Number(envImpact.gradeLitres ?? 0);
  const tempDeltaL = Number(envImpact.temperatureLitres ?? 0);
  const windDeltaL = Number(envImpact.windLitres ?? 0);
  const baseTripL = (totalRouteKm / 100) * baseWithLoad;

  let speedDeltaPct = 0;
  const spd = request.consumption.avgSpeedKmh;
  if (spd !== null && spd !== undefined && Number.isFinite(spd)) {
    if (spd > 85) speedDeltaPct = Math.min(18, (spd - 85) * 0.45);
    else if (spd < 55) speedDeltaPct = Math.min(8, (55 - spd) * 0.25);
  }

  const elevationAdjustmentPct = baseTripL > 0 ? round1((gradeDeltaL / baseTripL) * 100) : 0;
  const envDeltaL = tempDeltaL + windDeltaL;
  const environmentAdjustmentPct = baseTripL > 0
    ? round1((envDeltaL / baseTripL) * 100 + speedDeltaPct)
    : round1(speedDeltaPct);

  const effective = Math.max(
    1,
    Math.round(baseWithLoad * (1 + (elevationAdjustmentPct + environmentAdjustmentPct) / 100) * 100) / 100,
  );

  return {
    effectiveLPer100Km: effective,
    baseLPer100Km: round2(effectiveBase),
    loadAdjustmentPct,
    elevationAdjustmentPct,
    environmentAdjustmentPct,
    source: request.consumption.consumptionSource,
    accuracyGuaranteed: false,
  };
}

/**
 * Nationwide Türkiye fuel intelligence planner (`FUEL-INTELLIGENCE-01`).
 *
 * Strict invariants:
 * - Full-geometry `TR-ONLY-01` validation via `assertLegsInsideTurkey`.
 * - Zero fabricated pump prices, station truck access, consumption accuracy, or savings.
 * - Real OSM stations from `turkey-latest.osm.pbf` (`ODbL-1.0`).
 * - Actual road detours via shared `SmartRestRoadDetourMeasurer` (quota, provenance, dataset-scoped cache).
 * - Unknown detour tolls prevent verified `netSavingTry` when detour > 0 km.
 * - Combines feasible fuel stops with scheduled rest anchors to prevent duplicate detour counting.
 */
export async function planFuelStops(
  request: FuelPlanRequest,
  options?: {
    stations?: readonly TrFuelStationRecord[];
    measureDetours?: SmartRestRoadDetourMeasurer;
  },
): Promise<FuelPlanResponse> {
  assertLegsInsideTurkey(request.legs);

  const catalog = options?.stations ?? getAllTrFuelStations();
  const warnings = new Set<string>();
  warnings.add('FUEL_PUMP_PRICES_UNAVAILABLE_WITHOUT_AUTHORIZED_FEED');
  warnings.add('CONSUMPTION_ESTIMATE_NOT_GUARANTEED_ACCURATE');

  if (catalog.every(s => s.hgvAccess === 'UNKNOWN')) {
    warnings.add('OSM_STATION_HGV_ACCESS_UNVERIFIED_IN_CATALOG');
  }

  const requestedEnergy = request.consumption.fuelEnergyType ?? 'DIESEL';
  if (NON_LIQUID_ENERGIES.has(requestedEnergy) || !LIQUID_FUEL_ENERGIES.has(requestedEnergy)) {
    const tankCap = request.tank.tankCapacityLitres;
    const initialFuel = Math.min(tankCap, request.tank.currentFuelLitres);
    const reserveFuel = Math.min(tankCap * 0.5, request.tank.reserveFuelLitres);
    return {
      schemaVersion: '1.0.0',
      countryScope: 'TR',
      currency: 'TRY',
      datasetAttribution: {
        sourceDataset: TR_FUEL_STATIONS_META.sourceDataset,
        sourceDatasetMd5: TR_FUEL_STATIONS_META.sourceDatasetMd5,
        snapshotAtIso: TR_FUEL_STATIONS_META.snapshotAtIso,
        license: 'ODbL-1.0',
        attribution: TR_FUEL_STATIONS_META.attribution,
        totalCatalogStations: catalog.length,
      },
      consumption: {
        effectiveLPer100Km: null,
        baseLPer100Km: null,
        loadAdjustmentPct: 0,
        elevationAdjustmentPct: 0,
        environmentAdjustmentPct: 0,
        source: 'UNAVAILABLE',
        accuracyGuaranteed: false,
      },
      tankSummary: {
        tankCapacityLitres: tankCap,
        initialFuelLitres: initialFuel,
        reserveFuelLitres: reserveFuel,
        estimatedTripConsumptionLitres: null,
        finalFuelLitres: null,
        reachesDestinationWithReserve: null,
        initialRangeKm: null,
      },
      stops: [],
      totalPlannedFillLitres: 0,
      totalPlannedFuelSpendTry: null,
      totalVerifiedNetSavingsTry: null,
      savingsStatus: 'UNAVAILABLE',
      spendCoverageStatus: 'UNAVAILABLE',
      totalVerifiedDetourKm: null,
      totalVerifiedDetourMinutes: null,
      totalVerifiedDetourCostTry: null,
      totalJourneyFuelAndDetourCostTry: null,
      fuelDeficitWarning: false,
      detourGatewayStatus: 'SKIPPED',
      financialsRedacted: request.redactFinancials,
      warnings: [
        'UNSUPPORTED_NON_LIQUID_ENERGY_IN_FUEL_PLANNER',
        'FUEL_PUMP_PRICES_UNAVAILABLE_WITHOUT_AUTHORIZED_FEED',
        'CONSUMPTION_ESTIMATE_NOT_GUARANTEED_ACCURATE',
      ],
    };
  }
  const desiredFuelType = requestedEnergy as FuelTypeCode;

  const { points: corridor, totalRouteKm, totalDrivingMinutes } = buildCorridorSamples(request.legs);
  const consumption = computeEffectiveConsumption(request, totalRouteKm, totalDrivingMinutes);
  const effRate = consumption.effectiveLPer100Km;
  const effLPerKm = effRate !== null ? effRate / 100 : null;

  const tankCap = request.tank.tankCapacityLitres;
  const initialFuel = Math.min(tankCap, request.tank.currentFuelLitres);
  const reserveFuel = Math.min(tankCap * 0.5, request.tank.reserveFuelLitres);
  if (request.tank.currentFuelLitres > tankCap) {
    warnings.add('CURRENT_FUEL_CLAMPED_TO_TANK_CAPACITY');
  }
  if (initialFuel < reserveFuel) {
    warnings.add('STARTS_BELOW_RESERVE');
  }

  const estimatedTripConsumptionLitres = effLPerKm !== null ? round1(totalRouteKm * effLPerKm) : null;
  const initialRangeKm = effLPerKm !== null && effLPerKm > 0
    ? round1(Math.max(0, initialFuel - reserveFuel) / effLPerKm)
    : null;

  if (effRate === null) {
    warnings.add('CONSUMPTION_RATE_UNAVAILABLE_CANNOT_OPTIMIZE_RANGE');
  }

  const halfWindowDeg = Math.max(0.08, Math.min(0.4, request.maxDetourKm / 75));
  const indexed = indexStationsAlongCorridor(catalog, corridor, halfWindowDeg, request.onlyVerifiedHgvAccess);

  let detourGatewayStatus: FuelPlanResponse['detourGatewayStatus'] = 'SKIPPED';
  const baselineDec = parseDec(request.baselinePriceTryPerLitre);
  const redact = request.redactFinancials;

  const stops: FuelStopPlanItem[] = [];
  let currentKm = 0;
  let fuelAtCurrentKm = initialFuel;
  let totalFillLitres = 0;
  let totalSpendDec = new Decimal(0);
  let hasSpendForAll = true;
  let totalVerifiedNetDec = new Decimal(0);
  let totalVerifiedDetourKmSum = 0;
  let totalVerifiedDetourMinSum = 0;
  let hasVerifiedDetourForAll = true;
  let totalVerifiedDetourCostDec = new Decimal(0);
  let hasDetourCostForAll = true;
  let anyFuelDeficit = initialFuel < reserveFuel;
  let detourCallsUsed = 0;
  let verifiedNetCount = 0;
  let incompleteNetCount = 0;
  let spendKnownCount = 0;

  if (effLPerKm !== null && effLPerKm > 0) {
    const tripNeededFuel = totalRouteKm * effLPerKm;
    const needsRefuel = initialFuel - tripNeededFuel < reserveFuel;

    // Also allow opportunistic refueling stop when caller supplied at least one FRESH station/province price cheaper than baseline
    const hasFreshPriceObs = request.priceObservations.some(o => {
      const obsMs = Date.parse(o.observedAtIso);
      const refMs = Date.parse(request.departureAtUtc);
      return Number.isFinite(obsMs) && obsMs <= refMs + 60_000 && refMs - obsMs <= request.maxPriceAgeDays * 86_400_000;
    });

    const maxStops = request.maxStops;
    let stopLoopCount = 0;

    while (stopLoopCount < maxStops && (needsRefuel || (stopLoopCount === 0 && hasFreshPriceObs && baselineDec !== null))) {
      const remainingKm = totalRouteKm - currentKm;
      const fuelToFinish = remainingKm * effLPerKm;
      if (fuelAtCurrentKm - fuelToFinish >= reserveFuel && (!hasFreshPriceObs || stopLoopCount > 0 || baselineDec === null)) {
        break;
      }

      const reachableKm = currentKm + Math.max(0, (fuelAtCurrentKm - reserveFuel) / effLPerKm);
      const mustStopBeforeDest = reachableKm < totalRouteKm;

      if (!mustStopBeforeDest && stopLoopCount > 0) break;

      const remainingRangeKm = Math.max(0, (fuelAtCurrentKm - reserveFuel) / effLPerKm);
      const windowMinKm = remainingRangeKm < 30 || totalRouteKm < 60
        ? Math.min(totalRouteKm, currentKm + 0.5)
        : Math.min(totalRouteKm, currentKm + 15);
      const windowMaxKm = mustStopBeforeDest ? reachableKm : Math.min(totalRouteKm - 15, currentKm + Math.max(150, totalRouteKm * 0.8));
      const minDeltaKm = remainingRangeKm < 30 || totalRouteKm < 60 ? 0.5 : 5;
      const windowCandidates = indexed.filter(
        x => x.routeKm >= windowMinKm && x.routeKm <= windowMaxKm && x.routeKm > currentKm + minDeltaKm,
      );

      if (windowCandidates.length === 0) {
        if (mustStopBeforeDest) {
          warnings.add('NO_FEASIBLE_FUEL_STATION_BEFORE_RESERVE_EXHAUSTED');
        }
        break;
      }

      // Score candidates before detour measurement: prefer co-located rest stops (<=220m), requested fuelType explicit, fresh cheaper price
      const scoredPre = windowCandidates.map(cand => {
        const priceInfo = resolvePriceForStation(
          cand.station,
          request.priceObservations,
          request.departureAtUtc,
          request.maxPriceAgeDays,
        );
        // Verified co-location: exact facilityId match OR same parcel/highway service area <= ~220m (0.002°)
        const exactRest = request.restStops.find(r => r.facilityId && r.facilityId === cand.station.stationId) ?? null;
        const approxRest = !exactRest
          ? request.restStops.find(r => Math.abs(r.lat - cand.station.lat) <= 0.002 && Math.abs(r.lng - cand.station.lng) <= 0.002) ?? null
          : null;
        const matchedRest = exactRest ?? approxRest;
        const colocationEvidence: NonNullable<FuelStopPlanItem['colocationEvidence']> = exactRest
          ? 'EXACT_FACILITY_ID'
          : approxRest
            ? 'PROXIMITY_220M'
            : 'NONE';

        let rank = 0;
        if (matchedRest) rank += 40;
        if (cand.station.hgvAccess !== 'UNKNOWN') rank += 25;
        if (cand.station.fuelTypes.includes(desiredFuelType)) rank += 12;
        if (priceInfo.freshness === 'FRESH' && priceInfo.priceStr) {
          const pNum = Number(priceInfo.priceStr);
          if (baselineDec && pNum < baselineDec.toNumber()) {
            rank += Math.min(35, (baselineDec.toNumber() - pNum) * 15);
          } else {
            rank += 5;
          }
        }
        // Prefer going further along reachable range when refuel is mandatory (fewer stops)
        if (mustStopBeforeDest) {
          rank += Math.min(20, (cand.routeKm - currentKm) / Math.max(1, reachableKm - currentKm) * 20);
        }
        return { cand, priceInfo, matchedRest, colocationEvidence, rank };
      });

      scoredPre.sort((a, b) => b.rank - a.rank || a.cand.rawDegSq - b.cand.rawDegSq);

      const detourMap: Record<string, SmartRestFacilityDetour> = {};
      const measureBatch = async (batch: typeof scoredPre) => {
        if (!request.measureRoadDetours || !options?.measureDetours || batch.length === 0) return;
        // Group candidates by (legStart, legEnd, bucketed anchorCoord) so far-apart candidates measure from their own anchor!
        const groups = new Map<string, typeof scoredPre>();
        for (const item of batch) {
          const c = item.cand;
          const bucketKey = [
            c.legStartCoord[0].toFixed(3), c.legStartCoord[1].toFixed(3),
            c.legEndCoord[0].toFixed(3), c.legEndCoord[1].toFixed(3),
            c.anchorCoord[0].toFixed(2), c.anchorCoord[1].toFixed(2),
          ].join('|');
          const arr = groups.get(bucketKey) ?? [];
          arr.push(item);
          groups.set(bucketKey, arr);
        }
        for (const grp of groups.values()) {
          if (detourCallsUsed >= MAX_DETOUR_CALLS_PER_PLAN) {
            warnings.add('DETOUR_QUOTA_EXCEEDED_SOME_STOPS_UNAVAILABLE');
            break;
          }
          detourCallsUsed += 1;
          const primary = grp[0].cand;
          const detRes = await options.measureDetours({
            anchorCoord: primary.anchorCoord,
            legStartCoord: primary.legStartCoord,
            legEndCoord: primary.legEndCoord,
            candidates: grp.map(s => ({
              facilityId: s.cand.station.stationId,
              lat: s.cand.station.lat,
              lng: s.cand.station.lng,
            })),
          });
          Object.assign(detourMap, detRes.detours);
          if (detRes.gatewayStatus === 'USED') detourGatewayStatus = 'USED';
          else if (detourGatewayStatus !== 'USED') detourGatewayStatus = 'UNAVAILABLE';
        }
      };

      const isWithinMaxDetour = (s: (typeof scoredPre)[number]) => {
        const d = detourMap[s.cand.station.stationId];
        return !d || d.source !== 'VALHALLA_ROAD' || d.detourKm === null || d.detourKm <= request.maxDetourKm;
      };

      const wave1 = scoredPre.slice(0, 4);
      await measureBatch(wave1);
      let feasibleShortlist = wave1.filter(isWithinMaxDetour);

      // Wave 2 fallback (up to +4 more candidates) if wave 1 all exceeded maxDetourKm and quota permits
      if (feasibleShortlist.length === 0 && scoredPre.length > 4 && detourCallsUsed < MAX_DETOUR_CALLS_PER_PLAN) {
        const wave2 = scoredPre.slice(4, 8);
        await measureBatch(wave2);
        feasibleShortlist = wave2.filter(isWithinMaxDetour);
      }

      if (feasibleShortlist.length === 0) {
        warnings.add('NO_STATION_WITHIN_MAX_DETOUR_KM');
        break;
      }
      const chosen = feasibleShortlist[0];

      const stopDetour: SmartRestFacilityDetour = detourMap[chosen.cand.station.stationId] ?? {
        detourKm: null,
        detourMinutes: null,
        approachKm: null,
        approachMinutes: null,
        source: 'UNAVAILABLE',
        reason: request.measureRoadDetours ? 'DETOUR_GATEWAY_UNAVAILABLE' : 'DETOUR_MEASUREMENT_SKIPPED',
      };

      const hasVerifiedApproach =
        stopDetour.source === 'VALHALLA_ROAD'
        && stopDetour.approachKm !== null
        && stopDetour.approachKm !== undefined;
      const inboundApproachKm = hasVerifiedApproach ? stopDetour.approachKm! : 0;
      const outboundDetourKm =
        stopDetour.source === 'VALHALLA_ROAD' && stopDetour.detourKm !== null
          ? Math.max(0, stopDetour.detourKm - inboundApproachKm)
          : 0;

      const distToStopKm = Math.max(0, chosen.cand.routeKm - currentKm);
      const fuelUsedToStop = (distToStopKm + inboundApproachKm) * effLPerKm;
      const fuelBeforeArrival = round1(fuelAtCurrentKm - fuelUsedToStop);
      const fuelDeficitLitres = fuelBeforeArrival < 0 ? round1(Math.abs(fuelBeforeArrival)) : 0;
      if (fuelDeficitLitres > 0) {
        anyFuelDeficit = true;
      }
      // Reachability is ONLY verified when actual road approach distance is known and keeps fuel >= reserve!
      const reachableWithReserve = hasVerifiedApproach && fuelBeforeArrival >= reserveFuel - 0.05;

      // Determine fill quantity: top up enough to finish trip (+ known outbound detour) with reserve (bounded by tank capacity)
      const remainingAfterStopKm = Math.max(0, totalRouteKm - chosen.cand.routeKm) + outboundDetourKm;
      const minRequiredAtStop = Math.min(tankCap, remainingAfterStopKm * effLPerKm + reserveFuel);
      const desiredFill = mustStopBeforeDest
        ? Math.max(0, Math.min(tankCap - Math.max(0, fuelBeforeArrival), Math.max(tankCap * 0.85 - Math.max(0, fuelBeforeArrival), minRequiredAtStop - Math.max(0, fuelBeforeArrival))))
        : Math.max(0, tankCap - Math.max(0, fuelBeforeArrival));
      const fillLitres = round1(Math.max(0, desiredFill));
      const fuelAfterDeparture = round1(Math.min(tankCap, Math.max(0, fuelBeforeArrival) + fillLitres));

      const stopWarnings: string[] = [];
      if (chosen.cand.station.hgvAccess === 'UNKNOWN') {
        stopWarnings.push('HGV_ACCESS_UNVERIFIED_IN_OSM');
      }
      if (!chosen.cand.station.fuelTypes.includes(desiredFuelType)) {
        stopWarnings.push(
          desiredFuelType === 'DIESEL'
            ? 'DIESEL_TAG_UNVERIFIED_IN_OSM'
            : 'FUEL_TYPE_TAG_UNVERIFIED_IN_OSM',
        );
      }
      if (request.tank.adBlueTankCapacityLitres && !chosen.cand.station.fuelTypes.includes('ADBLUE')) {
        stopWarnings.push('ADBLUE_TAG_UNVERIFIED_IN_OSM');
      }
      if (chosen.priceInfo.excludedExclusive) {
        stopWarnings.push('TAX_BASIS_EXCLUDED_NOT_RETAIL_PUMP');
      }
      if (chosen.priceInfo.taxBasis === 'UNKNOWN' && chosen.priceInfo.freshness !== 'UNAVAILABLE') {
        stopWarnings.push('FUEL_PRICE_TAX_BASIS_UNKNOWN');
      }
      if (chosen.priceInfo.freshness === 'UNAVAILABLE') {
        stopWarnings.push('STATION_PRICE_UNAVAILABLE');
      } else if (chosen.priceInfo.freshness === 'STALE') {
        stopWarnings.push('FUEL_PRICE_STALE');
      } else if (chosen.priceInfo.freshness === 'FUTURE_REJECTED') {
        stopWarnings.push('FUEL_PRICE_FUTURE_TIMESTAMP_REJECTED');
      }
      if (chosen.priceInfo.sourceKind === 'EPDK_PROVINCE_MEDIAN') {
        stopWarnings.push('PROVINCE_MEDIAN_NOT_STATION_PUMP_PRICE');
      }
      if (stopDetour.source !== 'VALHALLA_ROAD') {
        stopWarnings.push('ROAD_DETOUR_DISTANCE_UNAVAILABLE');
      }
      if (fuelDeficitLitres > 0) {
        stopWarnings.push('ARRIVES_EMPTY_UNREACHABLE');
      }
      if (!hasVerifiedApproach) {
        stopWarnings.push('APPROACH_DISTANCE_UNAVAILABLE_REACHABILITY_UNVERIFIED');
      } else if (!reachableWithReserve) {
        stopWarnings.push('ARRIVES_BELOW_RESERVE_FUEL');
      }

      const combinedRestId = chosen.matchedRest?.eventId ?? null;
      const restDetourDeduplicated = Boolean(combinedRestId && chosen.matchedRest?.restDetourAlreadyCounted === true);
      const verifiedZeroCombinedDetour =
        combinedRestId !== null
        && stopDetour.source === 'VALHALLA_ROAD'
        && stopDetour.detourKm === 0
        && stopDetour.detourMinutes === 0;
      if (combinedRestId) {
        stopWarnings.push(
          verifiedZeroCombinedDetour
            ? 'COMBINED_WITH_VERIFIED_COLOCATED_REST_STOP'
            : 'COLOCATED_REST_STOP_DETOUR_NOT_ZEROED_WITHOUT_VERIFICATION',
        );
      }

      // Never zero unmeasured or non-zero detour distance/time/toll based only on proximity!
      const effectiveDetourKm =
        stopDetour.source === 'VALHALLA_ROAD'
          ? stopDetour.detourKm
          : null;
      const effectiveDetourMin =
        stopDetour.source === 'VALHALLA_ROAD'
          ? stopDetour.detourMinutes
          : null;

      const stationPriceDec = chosen.priceInfo.freshness === 'FRESH' ? parseDec(chosen.priceInfo.priceStr) : null;
      const fillDec = new Decimal(fillLitres);
      const estimatedFuelCostDec = stationPriceDec !== null ? stationPriceDec.mul(fillDec).toDecimalPlaces(2, Decimal.ROUND_HALF_UP) : null;

      if (estimatedFuelCostDec !== null) {
        totalSpendDec = totalSpendDec.plus(estimatedFuelCostDec);
        spendKnownCount += 1;
      } else {
        hasSpendForAll = false;
      }

      // Accumulate verified road detour totals (skipping already-counted rest detours to prevent double counting)
      if (effectiveDetourKm !== null && effectiveDetourMin !== null) {
        if (!restDetourDeduplicated) {
          totalVerifiedDetourKmSum += effectiveDetourKm;
          totalVerifiedDetourMinSum += effectiveDetourMin;
        }
      } else {
        hasVerifiedDetourForAll = false;
      }

      let grossSavingStr: string | null = null;
      let detourFuelStr: string | null = null;
      let detourTimeStr: string | null = null;
      let detourTollStr: string | null = null;
      let detourVehOpStr: string | null = null;
      let netSavingStr: string | null = null;
      let netSavingStatus: FuelStopPlanItem['netSavingStatus'] = 'NO_PRICE_DATA';

      if (stationPriceDec !== null && baselineDec !== null) {
        const gross = baselineDec.minus(stationPriceDec).mul(fillDec).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
        grossSavingStr = gross.toFixed(2);

        const dFuel = effectiveDetourKm !== null
          ? new Decimal(effectiveDetourKm).mul(effLPerKm).mul(stationPriceDec).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
          : null;
        const dTime = effectiveDetourMin !== null && request.driverCostPerHourTry !== null && request.driverCostPerHourTry !== undefined
          ? new Decimal(effectiveDetourMin).div(60).mul(request.driverCostPerHourTry).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
          : null;
        const dVeh = effectiveDetourKm !== null && request.vehicleOperatingCostPerKmTry !== null && request.vehicleOperatingCostPerKmTry !== undefined
          ? new Decimal(effectiveDetourKm).mul(request.vehicleOperatingCostPerKmTry).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
          : null;
        // Missing detour toll is NEVER assumed zero unless the route genuinely did not diverge (0 km AND 0 min)!
        const noRoadDivergence = effectiveDetourKm === 0 && effectiveDetourMin === 0;
        const dToll = noRoadDivergence ? new Decimal(0) : null;
        if (effectiveDetourKm !== null && !noRoadDivergence) {
          stopWarnings.push('DETOUR_TOLL_UNVERIFIED_NOT_ASSUMED_ZERO');
        }

        detourFuelStr = dFuel ? dFuel.toFixed(2) : null;
        detourTimeStr = dTime ? dTime.toFixed(2) : null;
        detourTollStr = dToll ? dToll.toFixed(2) : null;
        detourVehOpStr = dVeh ? dVeh.toFixed(2) : null;

        if (dFuel !== null && dTime !== null && dVeh !== null && dToll !== null) {
          const stopDetourTotal = restDetourDeduplicated
            ? new Decimal(0)
            : dFuel.plus(dTime).plus(dVeh).plus(dToll);
          totalVerifiedDetourCostDec = totalVerifiedDetourCostDec.plus(stopDetourTotal);
          const net = gross.minus(stopDetourTotal).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
          netSavingStr = net.toFixed(2);
          netSavingStatus = net.gt(0) ? 'VERIFIED_SAVING' : 'NET_LOSS';
          totalVerifiedNetDec = totalVerifiedNetDec.plus(net);
          verifiedNetCount += 1;
        } else {
          hasDetourCostForAll = false;
          netSavingStatus = 'INCOMPLETE_COSTS';
          incompleteNetCount += 1;
        }
      } else {
        hasDetourCostForAll = false;
        netSavingStatus = 'NO_PRICE_DATA';
      }

      stops.push({
        sequence: stops.length + 1,
        stationId: chosen.cand.station.stationId,
        osmId: chosen.cand.station.osmId,
        name: chosen.cand.station.name,
        brand: chosen.cand.station.brand,
        provincePlateCode: chosen.cand.station.provincePlateCode,
        provinceName: chosen.cand.station.provinceName,
        lat: chosen.cand.station.lat,
        lng: chosen.cand.station.lng,
        hgvAccess: chosen.cand.station.hgvAccess,
        verifiedFuelTypes: [...chosen.cand.station.fuelTypes],
        routeKmAtStop: chosen.cand.routeKm,
        fuelBeforeArrivalLitres: fuelBeforeArrival,
        fuelDeficitLitres,
        fillLitres,
        fuelAfterDepartureLitres: fuelAfterDeparture,
        reachableWithReserve,
        combinedWithRestEventId: combinedRestId,
        colocationEvidence: chosen.colocationEvidence,
        restDetourDeduplicated,
        priceTryPerLitre: redact ? null : chosen.priceInfo.priceStr,
        priceSourceKind: chosen.priceInfo.sourceKind,
        priceSourceLabel: chosen.priceInfo.sourceLabel,
        priceObservedAtIso: chosen.priceInfo.observedAtIso,
        priceFreshness: chosen.priceInfo.freshness,
        taxBasis: chosen.priceInfo.taxBasis,
        detour: {
          detourKm: stopDetour.detourKm,
          detourMinutes: stopDetour.detourMinutes,
          approachMinutes: stopDetour.approachMinutes ?? null,
          source: stopDetour.source,
          reason: stopDetour.reason,
        },
        grossFuelSavingTry: redact ? null : grossSavingStr,
        detourFuelCostTry: redact ? null : detourFuelStr,
        detourTimeCostTry: redact ? null : detourTimeStr,
        detourTollCostTry: redact ? null : detourTollStr,
        detourVehicleOpCostTry: redact ? null : detourVehOpStr,
        netSavingTry: redact ? null : netSavingStr,
        netSavingStatus: redact ? 'NO_PRICE_DATA' : netSavingStatus,
        estimatedFuelCostTry: redact ? null : estimatedFuelCostDec?.toFixed(2) ?? null,
        warnings: stopWarnings,
      });

      totalFillLitres = round1(totalFillLitres + fillLitres);
      currentKm = chosen.cand.routeKm;
      // Deduct known outbound detour fuel on departure so subsequent stops/final arrival reflect true road distance
      fuelAtCurrentKm = fuelAfterDeparture - outboundDetourKm * effLPerKm;
      stopLoopCount += 1;

      if (!mustStopBeforeDest) break;
    }
  }

  const finalFuelLitres = effLPerKm !== null
    ? round2(fuelAtCurrentKm - Math.max(0, totalRouteKm - currentKm) * effLPerKm)
    : null;
  const reachesDestinationWithReserve = finalFuelLitres !== null
    ? finalFuelLitres >= reserveFuel - 0.05
    : null;
  if (reachesDestinationWithReserve === false) {
    warnings.add('FINAL_FUEL_BELOW_RESERVE_THRESHOLD');
  }

  const savingsStatus: FuelPlanResponse['savingsStatus'] = redact
    ? 'UNAVAILABLE'
    : stops.length === 0
      ? 'UNAVAILABLE'
      : verifiedNetCount === stops.length
        ? 'COMPLETE'
        : verifiedNetCount > 0 || incompleteNetCount > 0
          ? 'PARTIAL'
          : 'UNAVAILABLE';

  const spendCoverageStatus: NonNullable<FuelPlanResponse['spendCoverageStatus']> = redact
    ? 'UNAVAILABLE'
    : stops.length === 0
      ? 'UNAVAILABLE'
      : hasSpendForAll
        ? 'COMPLETE'
        : spendKnownCount > 0
          ? 'PARTIAL'
          : 'UNAVAILABLE';

  const totalVerifiedDetourKm = stops.length > 0 && hasVerifiedDetourForAll
    ? round1(totalVerifiedDetourKmSum)
    : null;
  const totalVerifiedDetourMinutes = stops.length > 0 && hasVerifiedDetourForAll
    ? round1(totalVerifiedDetourMinSum)
    : null;
  const totalVerifiedDetourCostTry = !redact && stops.length > 0 && hasDetourCostForAll
    ? totalVerifiedDetourCostDec.toFixed(2)
    : null;
  const totalJourneyFuelAndDetourCostTry = !redact && stops.length > 0 && hasSpendForAll && hasDetourCostForAll
    ? totalSpendDec.plus(totalVerifiedDetourCostDec).toFixed(2)
    : null;

  return {
    schemaVersion: '1.0.0',
    countryScope: 'TR',
    currency: 'TRY',
    datasetAttribution: {
      sourceDataset: TR_FUEL_STATIONS_META.sourceDataset,
      sourceDatasetMd5: TR_FUEL_STATIONS_META.sourceDatasetMd5,
      snapshotAtIso: TR_FUEL_STATIONS_META.snapshotAtIso,
      license: 'ODbL-1.0',
      attribution: TR_FUEL_STATIONS_META.attribution,
      totalCatalogStations: catalog.length,
    },
    consumption,
    tankSummary: {
      tankCapacityLitres: tankCap,
      initialFuelLitres: initialFuel,
      reserveFuelLitres: reserveFuel,
      estimatedTripConsumptionLitres,
      finalFuelLitres,
      reachesDestinationWithReserve,
      initialRangeKm,
    },
    stops,
    totalPlannedFillLitres: totalFillLitres,
    totalPlannedFuelSpendTry: redact || !hasSpendForAll || stops.length === 0
      ? null
      : totalSpendDec.toFixed(2),
    totalVerifiedNetSavingsTry: redact || savingsStatus !== 'COMPLETE'
      ? null
      : totalVerifiedNetDec.toFixed(2),
    savingsStatus,
    spendCoverageStatus,
    totalVerifiedDetourKm,
    totalVerifiedDetourMinutes,
    totalVerifiedDetourCostTry,
    totalJourneyFuelAndDetourCostTry,
    fuelDeficitWarning: anyFuelDeficit,
    detourGatewayStatus,
    financialsRedacted: redact,
    warnings: Array.from(warnings),
  };
}

/**
 * Pure Decimal-safe planned vs actual fuel expense reconciliation.
 */
export function reconcileFuelExpenses(request: FuelReconcileRequest): FuelReconcileResponse {
  const actualLitres = request.actualEntries.reduce(
    (sum, e) => sum.plus(new Decimal(e.litres)),
    new Decimal(0),
  );
  const actualTotal = request.actualEntries.reduce(
    (sum, e) => sum.plus(new Decimal(e.totalAmountTry)),
    new Decimal(0),
  );
  const effectivePrice = actualLitres.gt(0)
    ? actualTotal.div(actualLitres).toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed(4)
    : null;

  const plannedLitres = parseDec(request.plannedLitres);
  const plannedTotal = parseDec(request.plannedTotalTry);

  const varianceLitres =
    request.actualEntries.length > 0 && plannedLitres !== null
      ? actualLitres.minus(plannedLitres).toDecimalPlaces(3, Decimal.ROUND_HALF_UP).toFixed(3)
      : null;
  const varianceTry =
    request.actualEntries.length > 0 && plannedTotal !== null
      ? actualTotal.minus(plannedTotal).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2)
      : null;
  const variancePct =
    request.actualEntries.length > 0 && plannedTotal !== null && plannedTotal.gt(0)
      ? actualTotal.minus(plannedTotal).div(plannedTotal).mul(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2)
      : null;

  let reconciliationStatus: FuelReconcileResponse['reconciliationStatus'];
  if (request.actualEntries.length === 0) {
    reconciliationStatus = 'MISSING_ACTUALS';
  } else if (plannedTotal === null) {
    reconciliationStatus = 'MISSING_PLAN';
  } else {
    const diff = actualTotal.minus(plannedTotal);
    if (diff.abs().lte(new Decimal('1.00'))) reconciliationStatus = 'MATCHED';
    else if (diff.gt(0)) reconciliationStatus = 'OVER_BUDGET';
    else reconciliationStatus = 'UNDER_BUDGET';
  }

  return {
    currency: 'TRY',
    plannedLitres: plannedLitres ? plannedLitres.toFixed(3) : null,
    plannedTotalTry: plannedTotal ? plannedTotal.toFixed(2) : null,
    actualLitres: actualLitres.toFixed(3),
    actualTotalTry: actualTotal.toFixed(2),
    effectivePriceTryPerLitre: effectivePrice,
    varianceLitres,
    varianceTry,
    variancePct,
    reconciliationStatus,
    entryCount: request.actualEntries.length,
  };
}
