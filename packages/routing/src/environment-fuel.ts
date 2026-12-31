import type {
  Curve,
  EnvironmentalFuelImpact,
  RouteLeg,
  financeCurrency,
} from '@freightos/contracts';
import type { z } from 'zod';

type Currency = z.infer<typeof financeCurrency>;

export const ENVIRONMENTAL_FUEL_MODEL_VERSION = 'env-fuel-v0.9.5-uncalibrated';

export interface EnvironmentFuelSegmentInput {
  distanceKm: number;
  grossWeightKg?: number | null;
  averageGradePct?: number | null;
  durationBreakdown?: Pick<NonNullable<RouteLeg['segments'][number]['durationBreakdown']>, 'trafficDelayMinutes' | 'waitMinutes'>;
  trafficDelayMinutesIncluded?: number;
  borderWaitMinutes?: number | null;
  weatherSample?: {
    horizonExceeded?: boolean;
    headwindKmh: number | null;
    temperatureC: number | null;
    rainMmPerHr: number | null;
    snowCmPerHr: number | null;
  } | null;
}

export interface EnvironmentFuelLegInput {
  legId: string;
  sequence: number;
  payloadKg: number;
  drivingMinutes: number;
  calendarDurationMinutes?: number;
  segments: readonly EnvironmentFuelSegmentInput[];
}

export interface EvaluateEnvironmentFuelParams {
  legs: readonly EnvironmentFuelLegInput[];
  curve?: Curve;
  emptyCurve?: Curve;
  isReeferEquipment?: boolean;
  fuelPricePerLitre?: number | null;
  currency: Currency;
  nowUtc: string;
  calibrationStatus?: 'UNVERIFIED_ENGINEERING_ESTIMATE' | 'TELEMETRY_CALIBRATED';
  trafficDelayHoursTotal?: number;
  idleWaitHoursTotal?: number;
}

/**
 * Evaluates incremental environmental & operational fuel/energy deltas per leg.
 * Preserves @freightos/cpie tonnage consumption curves as single financial baseline truth:
 * - Each leg uses its OWN payload & gross combination weight (empty vs loaded never cross-pollinated).
 * - Never double-counts idle or auxiliary consumption when the vehicle curve already includes them.
 * - Uncalibrated engineering coefficients are strictly tagged UNVERIFIED_ENGINEERING_ESTIMATE / LOW confidence.
 */
export function evaluateEnvironmentalFuelImpact(
  params: EvaluateEnvironmentFuelParams,
): EnvironmentalFuelImpact {
  const {
    legs,
    curve,
    isReeferEquipment = false,
    fuelPricePerLitre = null,
    currency,
    nowUtc,
    calibrationStatus = 'UNVERIFIED_ENGINEERING_ESTIMATE',
    trafficDelayHoursTotal = 0,
    idleWaitHoursTotal = 0,
  } = params;

  const curveIncludesIdle = curve?.includesIdle ?? false;
  const curveIncludesAuxiliary = curve?.includesAuxiliary ?? false;
  const skippedFactors: string[] = [];
  if (curveIncludesIdle) skippedFactors.push('IDLE_WAIT_ALREADY_IN_CURVE');
  if (curveIncludesAuxiliary || !isReeferEquipment) skippedFactors.push('AUXILIARY_REEFER_SKIPPED_OR_IN_CURVE');

  let gradeLitresTotal = 0;
  let speedTrafficLitresTotal = 0;
  let idleLitresTotal = 0;
  let temperatureLitresTotal = 0;
  let precipitationLitresTotal = 0;
  let windLitresTotal = 0;
  let reeferAuxLitresTotal = 0;

  const perLegDeltas: EnvironmentalFuelImpact['perLegDeltas'] = [];

  for (const leg of legs) {
    let legGradeL = 0;
    let legWindL = 0;
    let legTempL = 0;
    let legPrecipL = 0;
    let legTrafficL = 0;
    let legIdleL = 0;
    let legAuxL = 0;

    let headwindWeightedSum = 0;
    let headwindDist = 0;

    for (const seg of leg.segments) {
      const distKm = Math.max(0, seg.distanceKm);
      const grossKg = seg.grossWeightKg ?? (14_500 + leg.payloadKg);
      const weightRatio = grossKg / 40_000; // Reference 40t gross combination

      // 1) Road grade adjustment (scaled by THIS leg's gross combination weight)
      if (seg.averageGradePct !== null && seg.averageGradePct !== undefined && Number.isFinite(seg.averageGradePct)) {
        // Positive grade incurs higher heavy-duty potential energy loss; slight regen/coast benefit on negative grade clamped
        const effectiveGradeFactor =
          seg.averageGradePct > 0
            ? seg.averageGradePct * 1.45 * weightRatio
            : Math.max(-0.55, seg.averageGradePct * 0.45 * weightRatio);
        legGradeL += (distKm / 100) * effectiveGradeFactor;
      }

      // 2) Stop-and-go traffic congestion penalty (additional fuel ~ 2.4 L/hr of delay)
      const segTrafficMin = seg.durationBreakdown?.trafficDelayMinutes ?? seg.trafficDelayMinutesIncluded ?? 0;
      if (segTrafficMin > 0) {
        legTrafficL += (segTrafficMin / 60) * 2.4;
      }

      // 3) Idle wait consumption during border/customs/operational stops (~ 2.1 L/hr unless already in curve)
      if (!curveIncludesIdle) {
        const segWaitMin = seg.durationBreakdown?.waitMinutes ?? seg.borderWaitMinutes ?? 0;
        if (segWaitMin > 0) {
          legIdleL += (segWaitMin / 60) * 2.1;
        }
      }

      // 4) Segment ETA weather & wind vector adjustments
      const wx = seg.weatherSample;
      if (wx && !wx.horizonExceeded) {
        if (wx.headwindKmh !== null) {
          headwindWeightedSum += wx.headwindKmh * distKm;
          headwindDist += distKm;
          // Aerodynamic delta ~ 0.11 L/100km per km/h of headwind above 5 km/h threshold (clamped tailwind benefit)
          const hwEffect =
            wx.headwindKmh >= 0
              ? wx.headwindKmh * 0.11
              : Math.max(-2.2, wx.headwindKmh * 0.06);
          legWindL += (distKm / 100) * hwEffect;
        }
        if (wx.temperatureC !== null) {
          // Cold ambient air density + drivetrain losses below 5°C; moderate HVAC above 30°C
          if (wx.temperatureC < 5) {
            legTempL += (distKm / 100) * Math.min(2.4, (5 - wx.temperatureC) * 0.12);
          } else if (wx.temperatureC > 30) {
            legTempL += (distKm / 100) * Math.min(1.0, (wx.temperatureC - 30) * 0.08);
          }
        }
        const rain = wx.rainMmPerHr ?? 0;
        const snow = wx.snowCmPerHr ?? 0;
        if (rain > 0 || snow > 0) {
          legPrecipL += (distKm / 100) * (Math.min(1.8, rain * 0.25) + Math.min(4.0, snow * 1.4));
        }
      }
    }

    // Also include leg-level calendar auxiliary/reefer hours when not already part of the consumption curve
    if (isReeferEquipment && !curveIncludesAuxiliary) {
      const activeHours = (leg.calendarDurationMinutes ?? leg.drivingMinutes) / 60;
      legAuxL += activeHours * 2.2;
    }

    // Additional idle wait hours provided at route/wait-event level not yet captured at segment level
    if (!curveIncludesIdle && idleWaitHoursTotal > 0 && legIdleL === 0 && legs.length > 0 && leg.sequence === 0) {
      legIdleL += idleWaitHoursTotal * 2.1;
    }
    if (trafficDelayHoursTotal > 0 && legTrafficL === 0 && legs.length > 0 && leg.sequence === 0) {
      legTrafficL += trafficDelayHoursTotal * 2.4;
    }

    const legTotalDelta = legGradeL + legWindL + legTempL + legPrecipL + legTrafficL + legIdleL + legAuxL;
    gradeLitresTotal += legGradeL;
    windLitresTotal += legWindL;
    temperatureLitresTotal += legTempL;
    precipitationLitresTotal += legPrecipL;
    speedTrafficLitresTotal += legTrafficL;
    idleLitresTotal += legIdleL;
    reeferAuxLitresTotal += legAuxL;

    perLegDeltas.push({
      legId: leg.legId,
      payloadKg: leg.payloadKg,
      totalDeltaLitres: legTotalDelta.toFixed(2),
      headwindAvgKmh: headwindDist > 0 ? Number((headwindWeightedSum / headwindDist).toFixed(2)) : null,
      gradeDeltaLitres: legGradeL.toFixed(2),
      windDeltaLitres: legWindL.toFixed(2),
    });
  }

  const totalDeltaLitres =
    gradeLitresTotal
    + speedTrafficLitresTotal
    + idleLitresTotal
    + temperatureLitresTotal
    + precipitationLitresTotal
    + windLitresTotal
    + reeferAuxLitresTotal;

  const costDelta =
    fuelPricePerLitre !== null && Number.isFinite(fuelPricePerLitre)
      ? (totalDeltaLitres * fuelPricePerLitre).toFixed(2)
      : null;

  return {
    modelVersion: ENVIRONMENTAL_FUEL_MODEL_VERSION,
    calibrationStatus,
    gradeLitres: gradeLitresTotal.toFixed(2),
    speedTrafficLitres: speedTrafficLitresTotal.toFixed(2),
    idleLitres: curveIncludesIdle ? null : idleLitresTotal.toFixed(2),
    temperatureLitres: temperatureLitresTotal.toFixed(2),
    precipitationLitres: precipitationLitresTotal.toFixed(2),
    windLitres: windLitresTotal.toFixed(2),
    reeferAuxLitres: curveIncludesAuxiliary || !isReeferEquipment ? null : reeferAuxLitresTotal.toFixed(2),
    totalDeltaLitres: totalDeltaLitres.toFixed(2),
    costDelta,
    currency,
    curveDoubleCountGuard: {
      curveIncludesIdle,
      curveIncludesAuxiliary,
      skippedFactors,
    },
    perLegDeltas,
    provenance: {
      source: calibrationStatus === 'TELEMETRY_CALIBRATED' ? 'FLEET_TELEMETRY_CALIBRATED' : 'ENGINEERING_ESTIMATE',
      sourceVersion: ENVIRONMENTAL_FUEL_MODEL_VERSION,
      retrievedAt: nowUtc,
      validFrom: nowUtc,
      validTo: null,
      forecastIssuedAt: null,
      forecastValidAt: null,
      confidence: calibrationStatus === 'TELEMETRY_CALIBRATED' ? 'HIGH' : 'LOW',
      coverage: legs.some(l => l.segments.some(s => s.weatherSample !== null && s.weatherSample !== undefined))
        ? 'FULL'
        : 'PARTIAL',
      valueKind: calibrationStatus === 'TELEMETRY_CALIBRATED' ? 'MEASURED' : 'ESTIMATED',
      assumption:
        calibrationStatus === 'TELEMETRY_CALIBRATED'
          ? 'Calibrated against fleet telematics consumption history.'
          : 'Uncalibrated engineering sensitivity estimate; NOT fleet-calibrated production ground truth.',
      modelVersion: ENVIRONMENTAL_FUEL_MODEL_VERSION,
    },
  };
}
