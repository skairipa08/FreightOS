import type { BorderWaitObservation, TruckParkingFacility } from '@freightos/contracts';

export interface ParkingStopEvaluationItem {
  facilityId: string;
  name: string;
  sourceKind: 'STATIC_OSM' | 'LIVE_NAP';
  availabilityStatus: 'AVAILABLE' | 'FULL' | 'UNAVAILABLE';
  reservationSupported: false;
  detourKm: number | null;
  eligible: boolean;
  reasons: string[];
}

export interface RouteParkingEvaluationResult {
  recommendedStops: ParkingStopEvaluationItem[];
  rejectedStops: ParkingStopEvaluationItem[];
  parkingGuaranteed: false;
  driverComplianceGuaranteed: false;
  warnings: string[];
}

export function evaluateRouteRestAndParkingStops(params: {
  facilities: readonly TruckParkingFacility[];
  maxDetourKm: number;
  nowIso: string;
  maxLiveAvailabilityAgeMinutes?: number;
  hasVerifiedDriverHistory?: boolean;
}): RouteParkingEvaluationResult {
  const nowMs = Date.parse(params.nowIso);
  const maxLiveAgeMin = params.maxLiveAvailabilityAgeMinutes ?? 30;
  const recommendedStops: ParkingStopEvaluationItem[] = [];
  const rejectedStops: ParkingStopEvaluationItem[] = [];
  const warnings: string[] = [];

  if (!params.hasVerifiedDriverHistory) {
    warnings.push('DRIVER_HOURS_HISTORY_UNVERIFIED_COMPLIANCE_NOT_GUARANTEED');
  }

  for (const fac of params.facilities) {
    const reasons: string[] = [];
    // Static OSM facilities NEVER expose live occupancy or guarantee available spaces.
    let effectiveAvailability: TruckParkingFacility['availabilityStatus'] = fac.availabilityStatus;
    if (fac.sourceKind === 'STATIC_OSM') {
      effectiveAvailability = 'UNAVAILABLE';
      reasons.push('STATIC_FACILITY_NO_LIVE_AVAILABILITY');
    } else if (fac.sourceKind === 'LIVE_NAP') {
      const obsMs = Date.parse(fac.observedAtIso);
      if (!Number.isFinite(obsMs) || (Number.isFinite(nowMs) && (nowMs - obsMs) / 60_000 > maxLiveAgeMin)) {
        effectiveAvailability = 'UNAVAILABLE';
        reasons.push('STALE_LIVE_AVAILABILITY');
      } else if (Number.isFinite(nowMs) && obsMs > nowMs + 5 * 60_000) {
        effectiveAvailability = 'UNAVAILABLE';
        reasons.push('FUTURE_LIVE_AVAILABILITY');
      }
    }

    let eligible = true;
    if (!fac.hgvSuitable) {
      eligible = false;
      reasons.push('NOT_SUITABLE_FOR_HGV');
    }
    if (fac.detourKm === null) {
      eligible = false;
      reasons.push('DETOUR_DISTANCE_UNKNOWN');
    } else if (!Number.isFinite(fac.detourKm) || fac.detourKm < 0) {
      eligible = false;
      reasons.push('INVALID_NEGATIVE_OR_NONFINITE_DETOUR');
    } else if (fac.detourKm > params.maxDetourKm) {
      eligible = false;
      reasons.push('DETOUR_EXCEEDS_LIMIT');
    }
    if (effectiveAvailability === 'FULL') {
      eligible = false;
      reasons.push('FACILITY_FULL');
    }

    const item: ParkingStopEvaluationItem = {
      facilityId: fac.facilityId,
      name: fac.name,
      sourceKind: fac.sourceKind,
      availabilityStatus: effectiveAvailability,
      reservationSupported: false,
      detourKm: fac.detourKm,
      eligible,
      reasons,
    };

    if (eligible) recommendedStops.push(item);
    else rejectedStops.push(item);
  }

  recommendedStops.sort((a, b) => {
    const liveRank = (k: ParkingStopEvaluationItem) => (k.availabilityStatus === 'AVAILABLE' ? 0 : 1);
    const lr = liveRank(a) - liveRank(b);
    if (lr !== 0) return lr;
    return (a.detourKm ?? 9999) - (b.detourKm ?? 9999);
  });

  if (recommendedStops.length > 0 && recommendedStops.every(s => s.availabilityStatus === 'UNAVAILABLE')) {
    warnings.push('PARKING_AVAILABILITY_UNVERIFIED_STATIC_ONLY');
  }

  return {
    recommendedStops,
    rejectedStops,
    parkingGuaranteed: false,
    driverComplianceGuaranteed: false,
    warnings,
  };
}

export interface BorderWaitImpactResult {
  gateCode: string;
  direction: BorderWaitObservation['direction'];
  effectiveWaitKind: 'MEASURED' | 'FORECAST' | 'UNAVAILABLE';
  additionalWaitMinutes: number | null;
  doubleCountPrevented: boolean;
  warnings: string[];
}

export function evaluateBorderWaitImpact(params: {
  observation: BorderWaitObservation | null;
  alreadyIncludedInRouteMinutes: boolean;
  nowIso: string;
  maxMeasuredAgeHours?: number;
  maxForecastAgeHours?: number;
}): BorderWaitImpactResult {
  if (!params.observation) {
    return {
      gateCode: 'UNKNOWN',
      direction: 'BOTH',
      effectiveWaitKind: 'UNAVAILABLE',
      additionalWaitMinutes: null,
      doubleCountPrevented: false,
      warnings: ['BORDER_WAIT_UNAVAILABLE_NOT_ASSUMED_ZERO'],
    };
  }

  const obs = params.observation;
  if (params.alreadyIncludedInRouteMinutes) {
    return {
      gateCode: obs.gateCode,
      direction: obs.direction,
      effectiveWaitKind: obs.waitKind,
      additionalWaitMinutes: 0,
      doubleCountPrevented: true,
      warnings: ['BORDER_WAIT_DOUBLE_COUNT_PREVENTED'],
    };
  }

  if (obs.waitKind === 'UNAVAILABLE' || obs.waitMinutes === null) {
    return {
      gateCode: obs.gateCode,
      direction: obs.direction,
      effectiveWaitKind: 'UNAVAILABLE',
      additionalWaitMinutes: null,
      doubleCountPrevented: false,
      warnings: [`BORDER_WAIT_UNAVAILABLE:${obs.gateCode}`],
    };
  }

  const nowMs = Date.parse(params.nowIso);
  const obsMs = Date.parse(obs.observedAtIso);
  const maxAgeHours = obs.waitKind === 'MEASURED'
    ? (params.maxMeasuredAgeHours ?? 3)
    : (params.maxForecastAgeHours ?? 12);

  if (!Number.isFinite(obs.waitMinutes) || obs.waitMinutes < 0) {
    return {
      gateCode: obs.gateCode,
      direction: obs.direction,
      effectiveWaitKind: 'UNAVAILABLE',
      additionalWaitMinutes: null,
      doubleCountPrevented: false,
      warnings: [`BORDER_WAIT_INVALID_VALUE:${obs.gateCode}`],
    };
  }

  if (!Number.isFinite(obsMs) || (Number.isFinite(nowMs) && (nowMs - obsMs) / 3_600_000 > maxAgeHours)) {
    return {
      gateCode: obs.gateCode,
      direction: obs.direction,
      effectiveWaitKind: 'UNAVAILABLE',
      additionalWaitMinutes: null,
      doubleCountPrevented: false,
      warnings: [`BORDER_WAIT_STALE:${obs.gateCode}`],
    };
  }
  if (Number.isFinite(nowMs) && obsMs > nowMs + 5 * 60_000) {
    return {
      gateCode: obs.gateCode,
      direction: obs.direction,
      effectiveWaitKind: 'UNAVAILABLE',
      additionalWaitMinutes: null,
      doubleCountPrevented: false,
      warnings: [`BORDER_WAIT_FUTURE:${obs.gateCode}`],
    };
  }

  return {
    gateCode: obs.gateCode,
    direction: obs.direction,
    effectiveWaitKind: obs.waitKind,
    additionalWaitMinutes: obs.waitMinutes,
    doubleCountPrevented: false,
    warnings: obs.waitKind === 'FORECAST' ? [`BORDER_WAIT_FORECAST_ONLY:${obs.gateCode}`] : [],
  };
}
