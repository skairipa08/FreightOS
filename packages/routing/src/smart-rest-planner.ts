import type {
  DriverInitialStateInput,
  DriverRuleRegime,
  RestAmenityCode,
  SmartRestEconomics,
  SmartRestFacilityDetour,
  SmartRestLegInput,
  SmartRestPlanRequest,
  SmartRestPlanResponse,
  SmartRestScheduledStop,
  SmartRestStopCandidate,
  TrRestFacilityRecord,
} from '@freightos/contracts';
import { getDriverRuleset, simulateDriverHours } from './driver-hours';
import { addMinutesToIso } from './timeline';
import {
  deriveUnknownAmenities,
  getAllTrRestFacilities,
  isCoordInsideTurkey,
  TR_REST_FACILITIES_META,
} from './tr-rest-facilities';

export class OutsideTurkeyCoverageError extends Error {
  readonly code = 'OUTSIDE_COVERAGE' as const;
  constructor(message = 'Rest planning is restricted to Türkiye (TR-ONLY-01).') {
    super(message);
    this.name = 'OutsideTurkeyCoverageError';
  }
}

/**
 * Validates EVERY vertex of every leg against the 81-province Türkiye polygon (`TR-ONLY-01`).
 * Zero sampling gaps — any single point outside Türkiye fails closed with `OUTSIDE_COVERAGE`.
 */
export function assertLegsInsideTurkey(legs: readonly SmartRestLegInput[]): void {
  for (const leg of legs) {
    if (leg.countryCode !== 'TR') {
      throw new OutsideTurkeyCoverageError(
        `Leg ${leg.legId} has unsupported countryCode '${leg.countryCode}'. Only TR is supported.`,
      );
    }
    const geom = leg.geometry;
    for (let i = 0; i < geom.length; i++) {
      const [lng, lat] = geom[i];
      if (!isCoordInsideTurkey(lng, lat)) {
        throw new OutsideTurkeyCoverageError(
          `Leg ${leg.legId} coordinate #${i} [${lng}, ${lat}] is outside Türkiye coverage.`,
        );
      }
    }
  }
}

export type DetourLookupResult = Record<string, SmartRestFacilityDetour>;

export interface DetourProvenanceSummary {
  datasetId: string | null;
  datasetVersion: string | null;
  artifactSha256: string | null;
  cacheHits: number;
  quotaBlocked: boolean;
  verified: boolean;
}

export interface SmartRestRoadDetourMeasurer {
  (params: {
    anchorCoord: [number, number];
    legStartCoord: [number, number];
    legEndCoord: [number, number];
    candidates: readonly Pick<TrRestFacilityRecord, 'facilityId' | 'lat' | 'lng'>[];
  }): Promise<{
    detours: DetourLookupResult;
    gatewayStatus: 'USED' | 'UNAVAILABLE';
    provenance?: DetourProvenanceSummary;
  }>;
}

/**
 * Locate a stop anchor along actual road polyline geometry using cumulative
 * planar arc-length parameterization (NOT vertex count, NOT Haversine).
 * Never outputs straight-line or spherical distance as road km or detour km.
 */
export function locatePointOnRoute(
  legs: readonly SmartRestLegInput[],
  targetDriveMinutesFromStart: number,
): {
  legId: string | null;
  routeKmAtStop: number;
  anchorCoord: [number, number];
  legStartCoord: [number, number];
  legEndCoord: [number, number];
} {
  let cumulativeDrive = 0;
  let cumulativeKm = 0;

  for (const leg of legs) {
    const legDrive = Math.max(0, leg.drivingMinutes);
    const legKm = Math.max(0, leg.distanceKm);
    const geom = leg.geometry;
    const first = geom[0];
    const last = geom[geom.length - 1];

    if (targetDriveMinutesFromStart <= cumulativeDrive + legDrive || leg === legs[legs.length - 1]) {
      const ratio = legDrive > 0
        ? Math.max(0, Math.min(1, (targetDriveMinutesFromStart - cumulativeDrive) / legDrive))
        : 0;

      const cumArc: number[] = new Array(geom.length).fill(0);
      for (let i = 1; i < geom.length; i++) {
        const dx = geom[i][0] - geom[i - 1][0];
        const dy = geom[i][1] - geom[i - 1][1];
        cumArc[i] = cumArc[i - 1] + Math.hypot(dx, dy);
      }
      const totalArc = cumArc[cumArc.length - 1];

      let lng = first[0];
      let lat = first[1];
      if (totalArc > 0 && ratio > 0) {
        const targetArc = totalArc * ratio;
        let lo = 0;
        let hi = cumArc.length - 1;
        while (lo + 1 < hi) {
          const mid = (lo + hi) >> 1;
          if (cumArc[mid] < targetArc) lo = mid;
          else hi = mid;
        }
        const segLen = cumArc[hi] - cumArc[lo];
        const frac = segLen > 0 ? (targetArc - cumArc[lo]) / segLen : 0;
        lng = geom[lo][0] + (geom[hi][0] - geom[lo][0]) * frac;
        lat = geom[lo][1] + (geom[hi][1] - geom[lo][1]) * frac;
      } else if (ratio >= 1) {
        lng = last[0];
        lat = last[1];
      }

      return {
        legId: leg.legId,
        routeKmAtStop: Math.round((cumulativeKm + legKm * ratio) * 10) / 10,
        anchorCoord: [Math.round(lng * 1e6) / 1e6, Math.round(lat * 1e6) / 1e6],
        legStartCoord: [first[0], first[1]],
        legEndCoord: [last[0], last[1]],
      };
    }

    cumulativeDrive += legDrive;
    cumulativeKm += legKm;
  }

  const lastLeg = legs[legs.length - 1];
  const fallbackPt = lastLeg.geometry[lastLeg.geometry.length - 1];
  return {
    legId: lastLeg.legId,
    routeKmAtStop: Math.round(cumulativeKm * 10) / 10,
    anchorCoord: [fallbackPt[0], fallbackPt[1]],
    legStartCoord: [lastLeg.geometry[0][0], lastLeg.geometry[0][1]],
    legEndCoord: [fallbackPt[0], fallbackPt[1]],
  };
}

function prefilterNearbyCandidates(
  facilities: readonly TrRestFacilityRecord[],
  anchor: [number, number],
  halfWindowDeg: number,
  onlyVerifiedHgv: boolean,
  requiredAmenities: readonly RestAmenityCode[],
  isLongRest: boolean,
): TrRestFacilityRecord[] {
  const [anchorLng, anchorLat] = anchor;
  const minLng = anchorLng - halfWindowDeg;
  const maxLng = anchorLng + halfWindowDeg;
  const minLat = anchorLat - halfWindowDeg;
  const maxLat = anchorLat + halfWindowDeg;

  const hits: Array<{ fac: TrRestFacilityRecord; rankScore: number; rawDegSq: number }> = [];

  for (const fac of facilities) {
    if (fac.lng < minLng || fac.lng > maxLng || fac.lat < minLat || fac.lat > maxLat) {
      continue;
    }
    if (onlyVerifiedHgv && !fac.hgvSuitable) continue;
    if (requiredAmenities.length > 0) {
      const hasAll = requiredAmenities.every(req => fac.amenities.includes(req));
      if (!hasAll) continue;
    }

    const dLng = fac.lng - anchorLng;
    const dLat = fac.lat - anchorLat;
    const rawDegSq = dLng * dLng + dLat * dLat;

    let rankScore = 0;
    if (fac.hgvSuitable) rankScore += 50;
    if (fac.facilityKind === 'TRUCK_STOP') rankScore += 20;
    else if (fac.facilityKind === 'TRUCK_PARKING') rankScore += 18;
    else if (fac.facilityKind === 'HIGHWAY_SERVICES') rankScore += isLongRest ? 14 : 12;
    else rankScore += isLongRest ? 2 : 8;

    if (fac.totalSpaces !== null) rankScore += 8;
    if (fac.capacityScope === 'HGV') rankScore += 4;
    if (isLongRest) {
      if (fac.amenities.includes('LIGHTING')) rankScore += 6;
      if (fac.amenities.includes('CCTV') || fac.amenities.includes('SECURITY_FENCE')) rankScore += 8;
      if (fac.amenities.includes('SHOWER')) rankScore += 6;
      if (fac.amenities.includes('TOILET')) rankScore += 5;
      if (fac.amenities.includes('FOOD')) rankScore += 3;
    } else {
      if (fac.amenities.includes('TOILET')) rankScore += 4;
      if (fac.amenities.includes('FOOD')) rankScore += 4;
      if (fac.amenities.includes('FUEL')) rankScore += 3;
    }

    hits.push({ fac, rankScore, rawDegSq });
  }

  hits.sort((a, b) => {
    if (b.rankScore !== a.rankScore) return b.rankScore - a.rankScore;
    return a.rawDegSq - b.rawDegSq;
  });

  return hits.map(h => h.fac);
}

function buildStopCandidate(params: {
  fac: TrRestFacilityRecord;
  routeLegId: string | null;
  routeKmAtStop: number;
  detour: SmartRestFacilityDetour;
  isLongRest: boolean;
  vehicle?: SmartRestPlanRequest['vehicle'];
}): SmartRestStopCandidate {
  const { fac, detour, isLongRest, vehicle } = params;
  const warnings: string[] = ['LIVE_AVAILABILITY_UNAVAILABLE_STATIC_OSM'];

  if (!fac.hgvSuitable) warnings.push('HGV_SUITABILITY_UNVERIFIED_IN_OSM');
  if (fac.totalSpaces === null) warnings.push('CAPACITY_UNKNOWN');
  if (fac.fee === 'UNKNOWN') warnings.push('PARKING_FEE_UNKNOWN');
  if (fac.amenities.length === 0) warnings.push('AMENITIES_UNVERIFIED_IN_OSM');
  if (fac.accessType === 'CUSTOMERS') warnings.push('ACCESS_CUSTOMERS_ONLY');
  if (isLongRest && !fac.amenities.includes('LIGHTING') && !fac.amenities.includes('CCTV')) {
    warnings.push('SECURITY_LIGHTING_UNVERIFIED_FOR_LONG_REST');
  }
  if (vehicle?.adrClass) warnings.push('ADR_PARKING_RESTRICTION_UNVERIFIED');
  if (vehicle?.lengthMm && vehicle.lengthMm > 16500) warnings.push('OVERSIZE_VEHICLE_ACCESS_UNVERIFIED');
  if (vehicle?.heightMm && vehicle.heightMm > 4000) warnings.push('OVERHEIGHT_VEHICLE_CLEARANCE_UNVERIFIED');
  if (detour.source === 'UNAVAILABLE') warnings.push('ROAD_DETOUR_DISTANCE_UNAVAILABLE');

  let score = 40;
  if (fac.hgvSuitable) score += 30;
  if (fac.totalSpaces !== null) score += 10;
  if (fac.facilityKind === 'TRUCK_PARKING' || fac.facilityKind === 'TRUCK_STOP') score += 8;
  if (fac.amenities.includes('TOILET')) score += 4;
  if (fac.amenities.includes('FOOD')) score += 3;
  if (isLongRest && (fac.amenities.includes('CCTV') || fac.amenities.includes('SECURITY_FENCE'))) score += 5;
  if (detour.source === 'VALHALLA_ROAD' && detour.detourKm !== null) {
    score -= Math.min(35, Math.round(detour.detourKm));
  }
  score = Math.max(0, Math.min(100, score));

  return {
    facilityId: fac.facilityId,
    osmId: fac.osmId,
    name: fac.name,
    provincePlateCode: fac.provincePlateCode,
    provinceName: fac.provinceName,
    lat: fac.lat,
    lng: fac.lng,
    facilityKind: fac.facilityKind,
    hgvSuitable: fac.hgvSuitable,
    hgvSuitability: fac.hgvSuitability,
    accessType: fac.accessType,
    fee: fac.fee,
    feeAmountTry: null,
    operator: fac.operator,
    totalSpaces: fac.totalSpaces,
    capacityScope: fac.capacityScope,
    availableSpaces: null,
    availabilityStatus: 'UNAVAILABLE',
    reservationSupported: false,
    verifiedAmenities: [...fac.amenities],
    unknownAmenities: deriveUnknownAmenities(fac.amenities),
    detour,
    routeLegId: params.routeLegId,
    routeKmAtStop: params.routeKmAtStop,
    suitabilityScore: score,
    warnings,
    sourceKind: 'STATIC_OSM',
    sourceLabel: 'OSM_TURKEY_LATEST_ODBL',
    observedAtIso: fac.observedAtIso,
  };
}

function roundMoney(v: number): number {
  return Math.round(v * 100) / 100;
}

function buildCumulativeWaitBeforeSegment(legs: readonly SmartRestLegInput[]): Map<string, number> {
  const map = new Map<string, number>();
  let running = 0;
  for (const leg of legs) {
    running += Math.max(0, leg.trafficDelayMinutes) + Math.max(0, leg.waitMinutes);
    map.set(leg.legId, running);
  }
  return map;
}

/**
 * Determine whether a stop's actual ordered road approach (`anchor -> facility`) fits inside
 * ALL remaining applicable driving allowances (continuous, daily, weekly, fortnightly).
 * Never assumes a 50% round-trip detour split — returns `UNVERIFIED_DETOUR_UNKNOWN` whenever
 * ordered road `approachMinutes` is unavailable.
 */
function checkReachabilityBeforeLimit(params: {
  kind: SmartRestScheduledStop['event']['kind'];
  detour: SmartRestFacilityDetour;
  continuousLimitMin: number;
  dailyLimitMin: number;
  weeklyLimitMin: number;
  fortnightlyLimitMin: number;
  effectiveDriveBeforeStopMin: number;
  effectiveWeeklyDriveBeforeStopMin: number;
  effectiveFortnightlyDriveBeforeStopMin: number;
  remainingAtAnchorBeforeBreakMin: number;
}): 'REACHABLE_BEFORE_LIMIT' | 'EXCEEDS_DRIVING_LIMIT' | 'UNVERIFIED_DETOUR_UNKNOWN' {
  if (
    params.detour.source !== 'VALHALLA_ROAD'
    || params.detour.approachMinutes === null
    || params.detour.approachMinutes === undefined
  ) {
    return 'UNVERIFIED_DETOUR_UNKNOWN';
  }
  const approachMin = params.detour.approachMinutes;
  const remContinuous = params.remainingAtAnchorBeforeBreakMin;
  const remDaily = Math.max(0, params.dailyLimitMin - params.effectiveDriveBeforeStopMin);
  const remWeekly = Math.max(0, params.weeklyLimitMin - params.effectiveWeeklyDriveBeforeStopMin);
  const remFortnight = Math.max(0, params.fortnightlyLimitMin - params.effectiveFortnightlyDriveBeforeStopMin);

  const limitingRemaining =
    params.kind === 'MANDATORY_BREAK_45M'
    || params.kind === 'SPLIT_BREAK_15M'
    || params.kind === 'SPLIT_BREAK_30M'
      ? Math.min(remContinuous, remDaily, remWeekly, remFortnight)
      : params.kind === 'DAILY_REST_11H' || params.kind === 'DAILY_REST_REDUCED_9H'
        ? Math.min(remDaily, remWeekly, remFortnight)
        : Math.min(remWeekly, remFortnight);

  return approachMin <= limitingRemaining + 0.001
    ? 'REACHABLE_BEFORE_LIMIT'
    : 'EXCEEDS_DRIVING_LIMIT';
}

const MAX_REPLAN_ITERATIONS = 3;

/**
 * Nationwide Türkiye intelligent rest planner (`SMART-REST-01` + `ROUTE-ECONOMICS-01` hardening):
 * - Full-geometry `TR-ONLY-01` validation (every vertex checked, zero sampling).
 * - Applicable Turkish KTY Md. 98 ruleset check including rolling 24h ceiling.
 * - Reachability verification before driving limits expire.
 * - Bounded iterative replanning of additional mandatory stops triggered by road detours.
 * - Strict anti-double-counting & never promotes partial CPIE costs to complete totals.
 */
export async function planSmartRestStops(
  request: SmartRestPlanRequest,
  options?: {
    facilities?: readonly TrRestFacilityRecord[];
    measureDetours?: SmartRestRoadDetourMeasurer;
  },
): Promise<SmartRestPlanResponse> {
  assertLegsInsideTurkey(request.legs);

  const catalog = options?.facilities ?? getAllTrRestFacilities();
  const regime: DriverRuleRegime = request.driverState?.regime ?? 'TR_KTY_M98';
  const normalizedDriverState: DriverInitialStateInput = {
    regime,
    regimeSelected: request.driverState?.regimeSelected ?? true,
    regimeEffectiveDate: request.driverState?.regimeEffectiveDate,
    multiManning: request.driverState?.multiManning ?? false,
    multiManningKnown: request.driverState?.multiManningKnown ?? (request.driverState?.multiManning !== undefined),
    historyKnown: request.driverState?.historyKnown ?? false,
    drivingSinceLastBreakMinutes: request.driverState?.drivingSinceLastBreakMinutes ?? 0,
    dailyDrivingUsedMinutes: request.driverState?.dailyDrivingUsedMinutes ?? 0,
    weeklyDrivingUsedMinutes: request.driverState?.weeklyDrivingUsedMinutes ?? 0,
    fortnightlyDrivingUsedMinutes: request.driverState?.fortnightlyDrivingUsedMinutes,
    fortnightlyDrivingKnown: request.driverState?.fortnightlyDrivingKnown,
    extendedDailyDrivingUsedThisWeek: request.driverState?.extendedDailyDrivingUsedThisWeek ?? 0,
    reducedDailyRestsUsedSinceWeeklyRest: request.driverState?.reducedDailyRestsUsedSinceWeeklyRest ?? 0,
    hoursSinceLastWeeklyRest: request.driverState?.hoursSinceLastWeeklyRest ?? 0,
    lastWeeklyRestWasReduced: request.driverState?.lastWeeklyRestWasReduced,
    weeklyRestCompensationKnown: request.driverState?.weeklyRestCompensationKnown,
    weeklyRestCompensationOwedMinutes: request.driverState?.weeklyRestCompensationOwedMinutes,
    allowSplitBreak15Plus30: request.driverState?.allowSplitBreak15Plus30 ?? false,
  };

  const rules = getDriverRuleset(regime, request.driverState?.regimeEffectiveDate ?? request.departureAtUtc.slice(0, 10));
  const usedSinceBreak = normalizedDriverState.drivingSinceLastBreakMinutes ?? 0;
  const usedDaily = normalizedDriverState.dailyDrivingUsedMinutes ?? 0;
  const usedWeekly = normalizedDriverState.weeklyDrivingUsedMinutes ?? 0;
  const usedFortnight = normalizedDriverState.fortnightlyDrivingUsedMinutes ?? 0;

  const remainingDriving = {
    beforeNextBreakMinutes: Math.max(0, Math.round(rules.continuousDriveLimitMin - usedSinceBreak)),
    dailyMinutes: Math.max(0, Math.round(rules.dailyDriveRegularMin - usedDaily)),
    weeklyMinutes: Math.max(0, Math.round(rules.weeklyDriveLimitMin - usedWeekly)),
    fortnightlyMinutes: Math.max(0, Math.round(rules.fortnightlyDriveLimitMin - usedFortnight)),
  };

  const warnings = new Set<string>();
  warnings.add('PARKING_LIVE_AVAILABILITY_UNAVAILABLE_TURKEY');
  warnings.add('REST_PLAN_RECOMMENDATION_NOT_LEGAL_ADVICE');
  if (regime === 'EU_561_2006') {
    warnings.add('REGIME_EU_561_NOT_APPLICABLE_TO_DOMESTIC_TR_USE_KTY_M98');
  }
  if (regime === 'TR_KTY_M98' && request.vehicle?.grossKg !== undefined && request.vehicle.grossKg !== null && request.vehicle.grossKg <= 3500) {
    warnings.add('TR_KTY_M98_UNDER_3_5T_EXEMPTION_CHECK_REQUIRED');
  }

  const overrideByEventId = new Map(request.manualOverrides.map(o => [o.eventId, o]));
  const catalogById = new Map(catalog.map(f => [f.facilityId, f]));
  const waitBeforeSeg = buildCumulativeWaitBeforeSegment(request.legs);
  const depMs = Date.parse(request.departureAtUtc);

  let baseSim = simulateDriverHours({
    departureAtUtc: request.departureAtUtc,
    promisedDeliveryAtUtc: request.promisedDeliveryAtUtc ?? undefined,
    driverState: normalizedDriverState,
    segments: request.legs.map(leg => ({
      segmentId: leg.legId,
      countryCode: leg.countryCode,
      drivingMinutes: leg.drivingMinutes,
      trafficDelayMinutes: leg.trafficDelayMinutes,
      waitMinutes: leg.waitMinutes,
    })),
  });
  const baseEventCount = baseSim.summary.scheduledEvents.length;
  for (const w of baseSim.summary.warnings) warnings.add(w);

  const extraDriveByLegId = new Map<string, number>();
  let scheduledStops: SmartRestScheduledStop[] = [];
  let gatewayStatus: 'USED' | 'UNAVAILABLE' | 'SKIPPED' = 'SKIPPED';
  let aggProvenance: DetourProvenanceSummary = {
    datasetId: null,
    datasetVersion: null,
    artifactSha256: null,
    cacheHits: 0,
    quotaBlocked: false,
    verified: false,
  };
  let replanIterations = 0;
  let hasManualViolation = false;
  let hasAnyUnverifiedFacility = false;
  let hasAnyUnreachableFacility = false;
  let totalVerifiedDetourKm = 0;
  let totalVerifiedDetourMinutes = 0;
  let verifiedDetourStopsCount = 0;
  let missingDetourStopsCount = 0;
  let effectiveSim = baseSim;

  for (let iter = 1; iter <= MAX_REPLAN_ITERATIONS; iter++) {
    replanIterations = iter;
    const prevExtraSnapshot = Array.from(extraDriveByLegId.entries())
      .map(([k, v]) => `${k}:${v.toFixed(2)}`)
      .sort()
      .join('|');
    const prevEventCount = effectiveSim.summary.scheduledEvents.length;

    const currentStops: SmartRestScheduledStop[] = [];
    const nextExtraByLegId = new Map<string, number>();
    let iterManualViolation = false;
    let iterUnverifiedFacility = false;
    let iterUnreachableFacility = false;
    let iterDetourKm = 0;
    let iterDetourMin = 0;
    let iterVerifiedDetourCount = 0;
    let iterMissingDetourCount = 0;
    let elapsedBeforeEventRestMin = 0;
    let prevStopDriveElapsedMin = 0;
    let usedDriveCycle = usedSinceBreak;
    let usedDailyCycle = usedDaily;
    let usedWeeklyCycle = usedWeekly;
    let usedFortnightCycle = usedFortnight;

    for (let evIdx = 0; evIdx < effectiveSim.summary.scheduledEvents.length; evIdx++) {
      const ev = effectiveSim.summary.scheduledEvents[evIdx];
      const triggeredByDetour = evIdx >= baseEventCount;
      const manual = overrideByEventId.get(ev.eventId);
      const startOffsetMin = manual?.overrideStartOffsetMin ?? 0;
      const effectiveStartUtc = startOffsetMin !== 0 ? addMinutesToIso(ev.startAtUtc, startOffsetMin) : ev.startAtUtc;
      const effectiveDurationMin = manual?.overrideDurationMin ?? ev.durationMinutes;
      const effectiveEndUtc = addMinutesToIso(effectiveStartUtc, effectiveDurationMin);

      const stopComplianceWarnings: string[] = [];
      if (triggeredByDetour) {
        stopComplianceWarnings.push('STOP_TRIGGERED_BY_DETOUR_REPLAN');
      }
      if (manual) {
        if (startOffsetMin > 0) {
          stopComplianceWarnings.push(`MANUAL_OVERRIDE_DELAYED_START_+${startOffsetMin}M`);
          if (ev.kind === 'MANDATORY_BREAK_45M' || ev.kind === 'SPLIT_BREAK_15M' || ev.kind === 'SPLIT_BREAK_30M') {
            stopComplianceWarnings.push('MANUAL_OVERRIDE_EXCEEDS_4H30_CONTINUOUS');
            iterManualViolation = true;
          } else if (ev.kind === 'DAILY_REST_11H' || ev.kind === 'DAILY_REST_REDUCED_9H') {
            stopComplianceWarnings.push('MANUAL_OVERRIDE_EXCEEDS_DAILY_DRIVING_LIMIT');
            iterManualViolation = true;
          } else {
            stopComplianceWarnings.push('MANUAL_OVERRIDE_EXCEEDS_WEEKLY_CYCLE_LIMIT');
            iterManualViolation = true;
          }
        }
        if (manual.overrideDurationMin !== undefined && manual.overrideDurationMin < ev.durationMinutes) {
          stopComplianceWarnings.push(
            `MANUAL_OVERRIDE_DURATION_TOO_SHORT_${manual.overrideDurationMin}M_LT_${ev.durationMinutes}M`,
          );
          iterManualViolation = true;
        }
      }

      const calendarElapsedToStart = Math.max(0, (Date.parse(effectiveStartUtc) - depMs) / 60_000);
      const elapsedWaitAtEvent = ev.atSegmentId ? (waitBeforeSeg.get(ev.atSegmentId) ?? 0) : 0;
      const driveElapsedAtStart = Math.max(0, calendarElapsedToStart - elapsedBeforeEventRestMin - elapsedWaitAtEvent);
      elapsedBeforeEventRestMin += effectiveDurationMin;

      const anchor = locatePointOnRoute(request.legs, driveElapsedAtStart);
      const isLongRest =
        ev.kind === 'DAILY_REST_11H'
        || ev.kind === 'DAILY_REST_REDUCED_9H'
        || ev.kind === 'WEEKLY_REST_45H'
        || ev.kind === 'WEEKLY_REST_REDUCED_24H'
        || ev.kind === 'MULTI_MANNING_REST_9H';

      const rawCandidates = prefilterNearbyCandidates(
        catalog,
        anchor.anchorCoord,
        request.maxCorridorSearchDeg,
        request.onlyVerifiedHgv,
        request.requiredAmenities,
        isLongRest,
      );

      const pool = rawCandidates.slice(0, Math.max(request.facilityLimitPerStop + 2, 6));
      let detourMap: DetourLookupResult = {};

      if (request.measureRoadDetours && options?.measureDetours && pool.length > 0) {
        try {
          const res = await options.measureDetours({
            anchorCoord: anchor.anchorCoord,
            legStartCoord: anchor.legStartCoord,
            legEndCoord: anchor.legEndCoord,
            candidates: pool,
          });
          detourMap = res.detours;
          if (res.provenance) {
            aggProvenance = {
              datasetId: res.provenance.datasetId ?? aggProvenance.datasetId,
              datasetVersion: res.provenance.datasetVersion ?? aggProvenance.datasetVersion,
              artifactSha256: res.provenance.artifactSha256 ?? aggProvenance.artifactSha256,
              cacheHits: aggProvenance.cacheHits + res.provenance.cacheHits,
              quotaBlocked: aggProvenance.quotaBlocked || res.provenance.quotaBlocked,
              verified: res.provenance.verified || aggProvenance.verified,
            };
            if (res.provenance.quotaBlocked) {
              warnings.add('DETOUR_QUOTA_EXCEEDED_SOME_STOPS_UNAVAILABLE');
            }
          }
          if (res.gatewayStatus === 'USED') {
            gatewayStatus = 'USED';
          } else if (gatewayStatus !== 'USED') {
            gatewayStatus = 'UNAVAILABLE';
          }
        } catch {
          if (gatewayStatus !== 'USED') gatewayStatus = 'UNAVAILABLE';
          warnings.add('DETOUR_GATEWAY_ERROR_FALLBACK_UNAVAILABLE');
        }
      }

      // Exact cycle-based remaining allowance preserving prior history & previous breaks (NO modulo fallback).
      const driveDeltaThisCycle = Math.max(0, driveElapsedAtStart - prevStopDriveElapsedMin);
      const remainingBeforeBreakHere = Math.max(0, rules.continuousDriveLimitMin - (usedDriveCycle + driveDeltaThisCycle));
      const driveBeforeHereDaily = usedDailyCycle + driveDeltaThisCycle;
      const driveBeforeHereWeekly = usedWeeklyCycle + driveDeltaThisCycle;
      const driveBeforeHereFortnight = usedFortnightCycle + driveDeltaThisCycle;

      const builtCandidates: SmartRestStopCandidate[] = [];
      const reachabilityById = new Map<string, SmartRestScheduledStop['reachabilityStatus']>();

      for (const fac of pool) {
        const detour = detourMap[fac.facilityId] ?? {
          detourKm: null,
          detourMinutes: null,
          source: 'UNAVAILABLE' as const,
          reason: options?.measureDetours && request.measureRoadDetours ? 'NOT_MEASURED' : 'DETOUR_MEASUREMENT_SKIPPED',
        };
        if (detour.source === 'VALHALLA_ROAD' && detour.detourKm !== null && detour.detourKm > request.maxDetourKm) {
          continue;
        }
        const cand = buildStopCandidate({
          fac,
          routeLegId: anchor.legId,
          routeKmAtStop: anchor.routeKmAtStop,
          detour,
          isLongRest,
          vehicle: request.vehicle,
        });
        const reach = checkReachabilityBeforeLimit({
          kind: ev.kind,
          detour,
          continuousLimitMin: rules.continuousDriveLimitMin,
          dailyLimitMin: rules.dailyDriveRegularMin,
          weeklyLimitMin: rules.weeklyDriveLimitMin,
          fortnightlyLimitMin: rules.fortnightlyDriveLimitMin,
          effectiveDriveBeforeStopMin: driveBeforeHereDaily,
          effectiveWeeklyDriveBeforeStopMin: driveBeforeHereWeekly,
          effectiveFortnightlyDriveBeforeStopMin: driveBeforeHereFortnight,
          remainingAtAnchorBeforeBreakMin: remainingBeforeBreakHere,
        });
        // If user delayed stop start beyond limit, inbound detour cannot restore legality.
        const effectiveReach = startOffsetMin > 0 ? 'EXCEEDS_DRIVING_LIMIT' : reach;
        reachabilityById.set(fac.facilityId, effectiveReach);
        if (effectiveReach === 'EXCEEDS_DRIVING_LIMIT') {
          cand.warnings.push('FACILITY_UNREACHABLE_BEFORE_DRIVING_LIMIT');
        }
        builtCandidates.push(cand);
      }

      builtCandidates.sort((a, b) => {
        const rRank = (id: string) => {
          const r = reachabilityById.get(id);
          return r === 'REACHABLE_BEFORE_LIMIT' ? 0 : r === 'UNVERIFIED_DETOUR_UNKNOWN' ? 1 : 2;
        };
        const rd = rRank(a.facilityId) - rRank(b.facilityId);
        if (rd !== 0) return rd;
        if (a.hgvSuitable !== b.hgvSuitable) return a.hgvSuitable ? -1 : 1;
        const aDet = a.detour.source === 'VALHALLA_ROAD' ? (a.detour.detourKm ?? 9999) : 9999;
        const bDet = b.detour.source === 'VALHALLA_ROAD' ? (b.detour.detourKm ?? 9999) : 9999;
        if (aDet !== bDet) return aDet - bDet;
        return b.suitabilityScore - a.suitabilityScore;
      });

      let recommendedStop: SmartRestStopCandidate | null = builtCandidates[0] ?? null;
      let reachabilityStatus: SmartRestScheduledStop['reachabilityStatus'] = recommendedStop
        ? (reachabilityById.get(recommendedStop.facilityId) ?? 'UNVERIFIED_DETOUR_UNKNOWN')
        : 'UNVERIFIED_DETOUR_UNKNOWN';
      let selectionStatus: SmartRestScheduledStop['facilitySelectionStatus'] = recommendedStop
        ? (recommendedStop.hgvSuitable ? 'VERIFIED_HGV_SUGGESTED' : 'UNVERIFIED_FACILITY_SUGGESTED')
        : 'NO_SUITABLE_FACILITY_FOUND';

      if (manual?.facilityId) {
        const forcedInPool = builtCandidates.find(c => c.facilityId === manual.facilityId);
        const forcedInCatalog = catalogById.get(manual.facilityId);
        if (forcedInPool) {
          recommendedStop = forcedInPool;
          reachabilityStatus = reachabilityById.get(forcedInPool.facilityId) ?? 'UNVERIFIED_DETOUR_UNKNOWN';
          selectionStatus = 'MANUAL_OVERRIDE_SELECTED';
        } else if (forcedInCatalog) {
          const detour = detourMap[forcedInCatalog.facilityId] ?? {
            detourKm: null,
            detourMinutes: null,
            source: 'UNAVAILABLE' as const,
            reason: 'MANUAL_OVERRIDE_NOT_IN_CORRIDOR_POOL',
          };
          recommendedStop = buildStopCandidate({
            fac: forcedInCatalog,
            routeLegId: anchor.legId,
            routeKmAtStop: anchor.routeKmAtStop,
            detour,
            isLongRest,
            vehicle: request.vehicle,
          });
          reachabilityStatus = 'UNVERIFIED_DETOUR_UNKNOWN';
          selectionStatus = 'MANUAL_OVERRIDE_SELECTED';
          stopComplianceWarnings.push('MANUAL_OVERRIDE_OUTSIDE_CORRIDOR_FILTER');
        } else {
          stopComplianceWarnings.push('MANUAL_OVERRIDE_FACILITY_NOT_FOUND');
        }
        if (recommendedStop && !recommendedStop.hgvSuitable) {
          stopComplianceWarnings.push('MANUAL_OVERRIDE_UNVERIFIED_HGV_FACILITY');
        }
        if (recommendedStop) {
          stopComplianceWarnings.push('MANUAL_OVERRIDE_NO_LIVE_AVAILABILITY');
        }
      }

      if (reachabilityStatus === 'EXCEEDS_DRIVING_LIMIT') {
        iterUnreachableFacility = true;
        stopComplianceWarnings.push('FACILITY_UNREACHABLE_BEFORE_LIMIT');
      }

      if (recommendedStop) {
        if (!recommendedStop.hgvSuitable) iterUnverifiedFacility = true;
        if (
          recommendedStop.detour.source === 'VALHALLA_ROAD'
          && recommendedStop.detour.detourKm !== null
          && recommendedStop.detour.detourMinutes !== null
        ) {
          iterDetourKm += recommendedStop.detour.detourKm;
          iterDetourMin += recommendedStop.detour.detourMinutes;
          iterVerifiedDetourCount += 1;
          const targetLeg = anchor.legId ?? request.legs[0].legId;
          nextExtraByLegId.set(targetLeg, (nextExtraByLegId.get(targetLeg) ?? 0) + recommendedStop.detour.detourMinutes);
        } else {
          iterMissingDetourCount += 1;
        }
      } else {
        stopComplianceWarnings.push('NO_MATCHING_OSM_FACILITY_IN_CORRIDOR');
        iterMissingDetourCount += 1;
      }

      const alternatives = builtCandidates
        .filter(c => c.facilityId !== recommendedStop?.facilityId)
        .slice(0, request.facilityLimitPerStop);

      currentStops.push({
        event: {
          ...ev,
          startAtUtc: effectiveStartUtc,
          endAtUtc: effectiveEndUtc,
          durationMinutes: effectiveDurationMin,
        },
        routeLegId: anchor.legId,
        routeKmAtStop: anchor.routeKmAtStop,
        anchorCoord: anchor.anchorCoord,
        recommendedStop,
        alternativeStops: alternatives,
        manualOverrideApplied: Boolean(manual),
        manualOverrideNote: manual?.note ?? null,
        reachabilityStatus,
        triggeredByDetourReplan: triggeredByDetour,
        complianceWarnings: stopComplianceWarnings,
        facilitySelectionStatus: selectionStatus,
      });

      prevStopDriveElapsedMin = driveElapsedAtStart;
      usedDriveCycle = 0;
      const isWeeklyRest = ev.kind === 'WEEKLY_REST_45H' || ev.kind === 'WEEKLY_REST_REDUCED_24H';
      if (isWeeklyRest) {
        usedDailyCycle = 0;
        usedWeeklyCycle = 0;
      } else if (isLongRest) {
        usedDailyCycle = 0;
        usedWeeklyCycle = driveBeforeHereWeekly;
      } else {
        usedDailyCycle = driveBeforeHereDaily;
        usedWeeklyCycle = driveBeforeHereWeekly;
      }
      usedFortnightCycle = driveBeforeHereFortnight;
    }

    scheduledStops = currentStops;
    hasManualViolation = iterManualViolation;
    hasAnyUnverifiedFacility = iterUnverifiedFacility;
    hasAnyUnreachableFacility = iterUnreachableFacility;
    totalVerifiedDetourKm = iterDetourKm;
    totalVerifiedDetourMinutes = iterDetourMin;
    verifiedDetourStopsCount = iterVerifiedDetourCount;
    missingDetourStopsCount = iterMissingDetourCount;

    const nextExtraSnapshot = Array.from(nextExtraByLegId.entries())
      .map(([k, v]) => `${k}:${v.toFixed(2)}`)
      .sort()
      .join('|');

    if (iterDetourMin <= 0 || nextExtraSnapshot === prevExtraSnapshot) {
      break;
    }

    extraDriveByLegId.clear();
    for (const [k, v] of nextExtraByLegId.entries()) extraDriveByLegId.set(k, v);

    effectiveSim = simulateDriverHours({
      departureAtUtc: request.departureAtUtc,
      promisedDeliveryAtUtc: request.promisedDeliveryAtUtc ?? undefined,
      driverState: normalizedDriverState,
      segments: request.legs.map(leg => ({
        segmentId: leg.legId,
        countryCode: leg.countryCode,
        drivingMinutes: leg.drivingMinutes + (extraDriveByLegId.get(leg.legId) ?? 0),
        trafficDelayMinutes: leg.trafficDelayMinutes,
        waitMinutes: leg.waitMinutes,
      })),
    });

    if (effectiveSim.summary.scheduledEvents.length === prevEventCount) {
      break;
    }
  }

  const additionalStopsTriggeredByDetour = Math.max(0, effectiveSim.summary.scheduledEvents.length - baseEventCount);
  if (additionalStopsTriggeredByDetour > 0) {
    warnings.add('DETOUR_EXCEEDS_DRIVING_LIMIT_ADDITIONAL_REST_REQUIRED');
  }

  const baseRestTotalMin = baseSim.summary.totalBreakMinutes + baseSim.summary.totalDailyRestMinutes + baseSim.summary.totalWeeklyRestMinutes;
  const effectiveScheduledRestMin = scheduledStops.reduce((s, st) => s + st.event.durationMinutes, 0);
  const manualDeltaMin = effectiveScheduledRestMin - baseRestTotalMin;
  const totalJourneyMinutes = Math.max(
    0,
    Math.round(effectiveSim.summary.totalCalendarMinutes + Math.max(0, manualDeltaMin - (effectiveSim.summary.totalBreakMinutes + effectiveSim.summary.totalDailyRestMinutes + effectiveSim.summary.totalWeeklyRestMinutes - baseRestTotalMin))),
  );
  const estimatedArrivalUtc = addMinutesToIso(request.departureAtUtc, totalJourneyMinutes);

  let deliveryStatus = effectiveSim.summary.deliveryWindow.status;
  let slackMinutes = effectiveSim.summary.deliveryWindow.slackMinutes;
  if (request.promisedDeliveryAtUtc) {
    const promisedMs = Date.parse(request.promisedDeliveryAtUtc);
    const estMs = Date.parse(estimatedArrivalUtc);
    if (Number.isFinite(promisedMs) && Number.isFinite(estMs)) {
      slackMinutes = Math.floor((promisedMs - estMs) / 60_000);
      deliveryStatus = !effectiveSim.summary.historyKnown
        ? 'UNVERIFIED_MISSING_HISTORY'
        : slackMinutes >= 0
          ? 'MEETS_WINDOW'
          : 'MISSES_WINDOW';
    }
  }

  const parkingFeeKnown =
    scheduledStops.length === 0
      ? 0
      : request.parkingFeeKnownTry !== undefined && request.parkingFeeKnownTry !== null
        ? roundMoney(request.parkingFeeKnownTry)
        : null;
  const parkingFeeStatus: SmartRestEconomics['parkingFeeStatus'] =
    parkingFeeKnown !== null ? 'KNOWN' : 'UNKNOWN_NOT_ASSUMED_ZERO';
  const econWarnings: string[] =
    parkingFeeStatus === 'UNKNOWN_NOT_ASSUMED_ZERO'
      ? ['PARKING_FEE_UNKNOWN_NOT_ASSUMED_ZERO']
      : [];
  const detourMeasurementStatus: SmartRestEconomics['detourMeasurementStatus'] =
    scheduledStops.length === 0
      ? 'NOT_APPLICABLE'
      : missingDetourStopsCount === 0 && verifiedDetourStopsCount > 0
        ? 'COMPLETE'
        : verifiedDetourStopsCount > 0
          ? 'PARTIAL'
          : 'UNAVAILABLE';

  const hasVerifiedDetourTotals = detourMeasurementStatus === 'COMPLETE' || detourMeasurementStatus === 'PARTIAL';
  if (detourMeasurementStatus === 'PARTIAL') {
    econWarnings.push('DETOUR_TOTALS_PARTIAL_SOME_STOPS_UNAVAILABLE');
  } else if (detourMeasurementStatus === 'UNAVAILABLE') {
    econWarnings.push('DETOUR_FUEL_AND_TIME_UNAVAILABLE_NO_ROAD_DETOUR');
  }

  const fuelLPer100 = request.vehicle?.fuelLPer100Km ?? null;
  const fuelPrice = request.fuelPriceTryPerLitre ?? null;
  const driverRate = request.driverCostPerHourTry ?? null;
  const duplicateRestTimePrevented = Boolean(request.baseCpieIncludesRestTime || request.baseCpieIncludesDriverCost);

  const incrementalDetourFuelTry =
    hasVerifiedDetourTotals && fuelLPer100 !== null && fuelPrice !== null
      ? roundMoney(((totalVerifiedDetourKm * fuelLPer100) / 100) * fuelPrice)
      : null;
  if (incrementalDetourFuelTry === null && scheduledStops.length > 0) {
    econWarnings.push('DETOUR_FUEL_COST_UNAVAILABLE_MISSING_RATE_OR_DETOUR');
  }

  let incrementalBreakRestTimeCostTry: number | null = null;
  if (duplicateRestTimePrevented) {
    incrementalBreakRestTimeCostTry = 0;
    econWarnings.push('BASE_CPIE_ALREADY_INCLUDES_REST_TIME');
  } else if (driverRate !== null) {
    incrementalBreakRestTimeCostTry = roundMoney((effectiveScheduledRestMin / 60) * driverRate);
  }

  const incrementalDetourTimeCostTry =
    hasVerifiedDetourTotals && driverRate !== null
      ? roundMoney((totalVerifiedDetourMinutes / 60) * driverRate)
      : null;

  const knownParts = [
    incrementalDetourFuelTry,
    incrementalBreakRestTimeCostTry,
    incrementalDetourTimeCostTry,
    scheduledStops.length > 0 ? parkingFeeKnown : null,
  ].filter((x): x is number => x !== null);
  const totalKnownIncrementalTry = knownParts.length > 0 ? roundMoney(knownParts.reduce((a, b) => a + b, 0)) : null;

  // NEVER promote partial CPIE, partial/unavailable detours, OR unknown parking fees into a complete total!
  const hasBaseFull =
    request.baseCpieScope === 'FULL'
    && request.baseDrivingCpieTry !== null
    && request.baseDrivingCpieTry !== undefined;
  const detourCostsComplete =
    detourMeasurementStatus === 'NOT_APPLICABLE'
    || (detourMeasurementStatus === 'COMPLETE'
      && incrementalDetourFuelTry !== null
      && incrementalBreakRestTimeCostTry !== null
      && incrementalDetourTimeCostTry !== null
      && parkingFeeStatus === 'KNOWN');

  let adjustedCpieScope: SmartRestEconomics['adjustedCpieScope'] = 'UNAVAILABLE';
  let adjustedCpieTotalTry: number | null = null;
  let knownSubtotalTry: number | null = null;

  if (request.baseDrivingCpieTry !== null && request.baseDrivingCpieTry !== undefined) {
    knownSubtotalTry = roundMoney(request.baseDrivingCpieTry + (totalKnownIncrementalTry ?? 0));
  } else if (totalKnownIncrementalTry !== null) {
    knownSubtotalTry = totalKnownIncrementalTry;
  }

  if (hasBaseFull && detourCostsComplete) {
    adjustedCpieScope = 'FULL';
    adjustedCpieTotalTry = roundMoney(request.baseDrivingCpieTry! + (totalKnownIncrementalTry ?? 0));
  } else if (knownSubtotalTry !== null) {
    adjustedCpieScope = 'PARTIAL';
    adjustedCpieTotalTry = null;
    econWarnings.push('PARTIAL_CPIE_NOT_PROMOTED_TO_COMPLETE_TOTAL');
  }

  let planStatus: SmartRestPlanResponse['planStatus'];
  if (hasManualViolation) {
    planStatus = 'NON_COMPLIANT_MANUAL_OVERRIDE';
  } else if (!effectiveSim.summary.historyKnown) {
    planStatus = 'UNVERIFIED_MISSING_DRIVER_HISTORY';
  } else if (deliveryStatus === 'MISSES_WINDOW') {
    planStatus = 'NON_COMPLIANT_WINDOW';
  } else if (scheduledStops.length === 0) {
    planStatus = 'NO_REST_REQUIRED';
  } else if (
    hasAnyUnverifiedFacility
    || hasAnyUnreachableFacility
    || detourMeasurementStatus !== 'COMPLETE'
    || additionalStopsTriggeredByDetour > 0
  ) {
    planStatus = 'COMPLIANT_WITH_WARNINGS';
  } else {
    planStatus = 'COMPLIANT_PLAN_NO_PARKING_GUARANTEE';
  }

  return {
    schemaVersion: '1.0.0',
    countryScope: 'TR',
    regime,
    ruleVersion: effectiveSim.summary.ruleVersion,
    legalAdvice: false,
    parkingGuaranteed: false,
    driverComplianceGuaranteed: false,
    liveParkingFeedAvailable: false,
    datasetAttribution: {
      sourceDataset: TR_REST_FACILITIES_META.sourceDataset,
      sourceDatasetMd5: TR_REST_FACILITIES_META.sourceDatasetMd5,
      snapshotAtIso: TR_REST_FACILITIES_META.snapshotAtIso,
      license: 'ODbL-1.0',
      attribution: TR_REST_FACILITIES_META.attribution,
      totalCatalogFacilities: catalog.length,
    },
    planStatus,
    historyKnown: effectiveSim.summary.historyKnown,
    departureAtUtc: request.departureAtUtc,
    estimatedArrivalUtc,
    deliveryWindow: {
      promisedByUtc: request.promisedDeliveryAtUtc ?? null,
      estimatedArrivalUtc,
      status: deliveryStatus,
      slackMinutes,
    },
    remainingDriving,
    scheduledStops,
    replanIterations,
    additionalStopsTriggeredByDetour,
    economics: {
      currency: 'TRY',
      totalDrivingMinutes: effectiveSim.summary.totalDrivingMinutes,
      totalBreakMinutes: effectiveSim.summary.totalBreakMinutes,
      totalDailyRestMinutes: effectiveSim.summary.totalDailyRestMinutes,
      totalWeeklyRestMinutes: effectiveSim.summary.totalWeeklyRestMinutes,
      totalWaitMinutes: effectiveSim.summary.totalWaitMinutes,
      totalVerifiedDetourKm: hasVerifiedDetourTotals ? Math.round(totalVerifiedDetourKm * 10) / 10 : null,
      totalVerifiedDetourMinutes: hasVerifiedDetourTotals ? Math.round(totalVerifiedDetourMinutes * 10) / 10 : null,
      detourMeasurementStatus,
      totalJourneyMinutes,
      estimatedArrivalUtc,
      incrementalDetourFuelTry,
      incrementalBreakRestTimeCostTry,
      incrementalDetourTimeCostTry,
      parkingFeeStatus,
      parkingFeeKnownTry: parkingFeeKnown,
      knownSubtotalTry,
      totalKnownIncrementalTry,
      adjustedCpieScope,
      adjustedCpieTotalTry,
      duplicateRestTimePrevented,
      doubleCountPrevented: true,
      warnings: econWarnings,
    },
    warnings: Array.from(warnings),
    detourGatewayStatus: gatewayStatus,
    detourProvenance: request.measureRoadDetours ? aggProvenance : undefined,
  };
}
