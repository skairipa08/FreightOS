import type {
  ProviderCapability,
  RouteRestrictions,
  TruckRouteProfile,
} from '@freightos/contracts';
import { deterministicDigest } from './policy';

export interface VehicleProfileAssetInput {
  vehicleId?: string | null;
  vehicleType?: 'TRACTOR' | 'RIGID' | 'VAN' | 'TRAILER';
  trailerId?: string | null;
  tractorCurbKg?: number | null;
  trailerCurbKg?: number | null;
  tractorMaxGrossKg?: number | null;
  technicalMaxCombinationKg?: number | null;
  totalLengthMm?: number | null;
  totalWidthMm?: number | null;
  totalHeightMm?: number | null;
  wheelbaseMm?: number | null;
  axleCount?: number | null;
  axleLoadsKg?: number[] | null;
  euroClass?: string | null;
  co2Class?: string | null;
  fuelEnergyType?: 'DIESEL' | 'HVO' | 'B100' | 'LNG' | 'CNG' | 'ELECTRIC' | 'HYDROGEN' | null;
  payloadKg: number;
  adrClass?: string | null;
  adrTunnelCode?: 'NONE' | 'B' | 'C' | 'D' | 'E';
  specialPermits?: string[];
}

function normalizeEuroClass(raw: string | null | undefined): TruckRouteProfile['euroClass'] {
  if (!raw) return 'UNKNOWN';
  const norm = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (norm.includes('EURO6') || norm === 'VI' || norm === '6') return 'EURO_6';
  if (norm.includes('EURO5') || norm === 'V' || norm === '5') return 'EURO_5';
  if (norm.includes('EURO4') || norm === 'IV' || norm === '4') return 'EURO_4';
  if (norm.includes('EURO3') || norm === 'III' || norm === '3') return 'EURO_3';
  if (norm.includes('EURO2') || norm === 'II' || norm === '2') return 'EURO_2';
  if (norm.includes('EURO1') || norm === 'I' || norm === '1') return 'EURO_1';
  if (norm.includes('ZERO') || norm.includes('ELECTRIC') || norm.includes('BEV')) return 'ZERO_EMISSION';
  return 'UNKNOWN';
}

function normalizeCo2Class(raw: string | null | undefined): TruckRouteProfile['co2Class'] {
  if (!raw) return 'UNKNOWN';
  const norm = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (norm.includes('5')) return 'CLASS_5';
  if (norm.includes('4')) return 'CLASS_4';
  if (norm.includes('3')) return 'CLASS_3';
  if (norm.includes('2')) return 'CLASS_2';
  if (norm.includes('1')) return 'CLASS_1';
  return 'UNKNOWN';
}

export function buildTruckRouteProfile(input: VehicleProfileAssetInput): TruckRouteProfile {
  if (input.axleCount != null && (!Number.isSafeInteger(input.axleCount) || input.axleCount < 2 || input.axleCount > 20)) {
    throw new RangeError('INVALID_TRUCK_AXLE_COUNT');
  }
  const vehicleCategory = input.vehicleType ?? 'TRACTOR';
  const combinationType: TruckRouteProfile['combinationType'] =
    vehicleCategory === 'TRACTOR'
      ? (input.trailerId ? 'TRACTOR_TRAILER' : 'TRACTOR_SOLO')
      : vehicleCategory === 'RIGID'
        ? 'RIGID'
        : 'VAN';

  const tractorCurbKg = input.tractorCurbKg ?? null;
  const trailerCurbKg = combinationType === 'TRACTOR_TRAILER' ? (input.trailerCurbKg ?? null) : null;
  const actualTotalCombinationKg =
    combinationType === 'TRACTOR_TRAILER'
      ? (tractorCurbKg !== null && trailerCurbKg !== null ? tractorCurbKg + trailerCurbKg + input.payloadKg : null)
      : (tractorCurbKg !== null ? tractorCurbKg + input.payloadKg : null);

  const technicalMaxCombinationKg =
    combinationType === 'TRACTOR_TRAILER'
      ? (input.technicalMaxCombinationKg ?? null)
      : (input.tractorMaxGrossKg ?? input.technicalMaxCombinationKg ?? null);

  const euroClass = normalizeEuroClass(input.euroClass);
  const co2Class = normalizeCo2Class(input.co2Class);
  const adrTunnelCode = input.adrTunnelCode ?? (input.adrClass ? 'E' : 'NONE');
  const specialPermits = [...(input.specialPermits ?? [])].sort();

  const missingFields: string[] = [];
  if (input.totalHeightMm == null) missingFields.push('totalHeightMm');
  if (input.totalWidthMm == null) missingFields.push('totalWidthMm');
  if (input.totalLengthMm == null) missingFields.push('totalLengthMm');
  if (actualTotalCombinationKg == null) missingFields.push('actualTotalCombinationKg');
  if (technicalMaxCombinationKg == null) missingFields.push('technicalMaxCombinationKg');
  if (input.axleCount == null) missingFields.push('totalAxleCount');
  if (euroClass === 'UNKNOWN') missingFields.push('euroClass');
  if (co2Class === 'UNKNOWN') missingFields.push('co2Class');

  const profileVersionHash = deterministicDigest(JSON.stringify({
    vehicleId: input.vehicleId ?? null,
    trailerId: input.trailerId ?? null,
    combinationType,
    totalLengthMm: input.totalLengthMm ?? null,
    totalWidthMm: input.totalWidthMm ?? null,
    totalHeightMm: input.totalHeightMm ?? null,
    tractorCurbKg,
    trailerCurbKg,
    payloadKg: input.payloadKg,
    actualTotalCombinationKg,
    technicalMaxCombinationKg,
    wheelbaseMm: input.wheelbaseMm ?? null,
    totalAxleCount: input.axleCount ?? null,
    axleLoadsKg: input.axleLoadsKg ?? null,
    euroClass,
    co2Class,
    adrClass: input.adrClass ?? null,
    adrTunnelCode,
    fuelEnergyType: input.fuelEnergyType ?? null,
    specialPermits,
  }));

  return {
    vehicleId: input.vehicleId ?? null,
    trailerId: input.trailerId ?? null,
    vehicleCategory,
    combinationType,
    totalLengthMm: input.totalLengthMm ?? null,
    totalWidthMm: input.totalWidthMm ?? null,
    totalHeightMm: input.totalHeightMm ?? null,
    tractorCurbKg,
    trailerCurbKg,
    payloadKg: input.payloadKg,
    actualTotalCombinationKg,
    technicalMaxCombinationKg,
    wheelbaseMm: input.wheelbaseMm ?? null,
    totalAxleCount: input.axleCount ?? null,
    axleLoadsKg: input.axleLoadsKg ?? null,
    euroClass,
    co2Class,
    adrClass: input.adrClass ?? null,
    adrTunnelCode,
    fuelEnergyType: input.fuelEnergyType ?? null,
    specialPermits,
    profileVersionHash,
    missingFields,
  };
}

export interface ProviderRestrictionSignal {
  dimension: RouteRestrictions['violations'][number]['dimension'];
  severity: 'VIOLATION' | 'WARNING';
  code: string;
  countryCode: string | null;
  segmentId: string | null;
  limitValue: string | null;
  vehicleValue: string | null;
  message: string;
}

export function evaluateRouteRestrictions(params: {
  profile: TruckRouteProfile;
  providerCapability: ProviderCapability | null;
  providerSignals: readonly ProviderRestrictionSignal[];
  providerCheckedDimensions?: readonly string[];
}): RouteRestrictions {
  const { profile, providerCapability, providerSignals, providerCheckedDimensions = [] } = params;

  const violations: RouteRestrictions['violations'] = [];
  const warnings: RouteRestrictions['warnings'] = [];

  for (const sig of providerSignals) {
    const entry = {
      code: sig.code,
      dimension: sig.dimension,
      severity: sig.severity,
      countryCode: sig.countryCode,
      segmentId: sig.segmentId,
      limitValue: sig.limitValue,
      vehicleValue: sig.vehicleValue,
      message: sig.message,
    };
    if (sig.severity === 'VIOLATION') violations.push(entry);
    else warnings.push(entry);
  }

  // Enforce intrinsic tractor+trailer physical overload check even if provider omitted it
  if (
    profile.actualTotalCombinationKg !== null
    && profile.technicalMaxCombinationKg !== null
    && profile.actualTotalCombinationKg > profile.technicalMaxCombinationKg
  ) {
    const alreadyPresent = violations.some(v => v.dimension === 'WEIGHT');
    if (!alreadyPresent) {
      violations.push({
        code: 'ACTUAL_WEIGHT_EXCEEDS_MAX_COMBINATION',
        dimension: 'WEIGHT',
        severity: 'VIOLATION',
        countryCode: null,
        segmentId: null,
        limitValue: `${profile.technicalMaxCombinationKg} kg`,
        vehicleValue: `${profile.actualTotalCombinationKg} kg`,
        message: 'Actual combination weight exceeds technical maximum combination weight.',
      });
    }
  }

  const providerSupportsRestrictions = Boolean(providerCapability?.vehicleRestrictions);
  const hasViolation = (dim: ProviderRestrictionSignal['dimension']) => violations.some(v => v.dimension === dim);
  const hasWarning = (dim: ProviderRestrictionSignal['dimension']) => warnings.some(w => w.dimension === dim);

  const resolveStatus = (
    dim: ProviderRestrictionSignal['dimension'],
    hasProfileData: boolean,
  ): RouteRestrictions['height'] => {
    if (hasViolation(dim)) return 'VIOLATION';
    if (!providerSupportsRestrictions) return 'NOT_CHECKED_PROVIDER_UNSUPPORTED';
    if (!hasProfileData) return 'NOT_CHECKED_MISSING_PROFILE';
    if (hasWarning(dim)) return 'WARNING';
    if (providerCheckedDimensions.length > 0 && !providerCheckedDimensions.includes(dim)) {
      return 'NOT_CHECKED_PROVIDER_UNSUPPORTED';
    }
    return 'CHECKED_CLEAR';
  };

  const height = resolveStatus('HEIGHT', profile.totalHeightMm !== null);
  const width = resolveStatus('WIDTH', profile.totalWidthMm !== null);
  const length = resolveStatus('LENGTH', profile.totalLengthMm !== null);
  const totalWeight = resolveStatus('WEIGHT', profile.actualTotalCombinationKg !== null || profile.technicalMaxCombinationKg !== null);
  const axleLoad = resolveStatus('AXLE_LOAD', profile.axleLoadsKg !== null && profile.axleLoadsKg.length > 0);
  const truckBan = resolveStatus('TRUCK_BAN', true);
  const adrTunnel = resolveStatus('ADR_TUNNEL', profile.adrClass === null || profile.adrTunnelCode !== 'NONE');
  const lowEmissionZone = resolveStatus('LOW_EMISSION_ZONE', profile.euroClass !== 'UNKNOWN');
  const timeDependentBan = resolveStatus('TIME_BAN', true);
  const temporaryClosure = resolveStatus('TEMPORARY_CLOSURE', true);
  const seasonalRestriction = resolveStatus('SEASONAL', true);

  const dimensionMap = {
    HEIGHT: height,
    WIDTH: width,
    LENGTH: length,
    WEIGHT: totalWeight,
    AXLE_LOAD: axleLoad,
    TRUCK_BAN: truckBan,
    ADR_TUNNEL: adrTunnel,
    LOW_EMISSION_ZONE: lowEmissionZone,
    TIME_BAN: timeDependentBan,
    TEMPORARY_CLOSURE: temporaryClosure,
    SEASONAL: seasonalRestriction,
  };

  const checkedDimensions = Object.entries(dimensionMap)
    .filter(([, s]) => s === 'CHECKED_CLEAR' || s === 'WARNING' || s === 'VIOLATION')
    .map(([k]) => k);
  const unknownDimensions = Object.entries(dimensionMap)
    .filter(([, s]) => s === 'NOT_CHECKED_MISSING_PROFILE' || s === 'NOT_CHECKED_PROVIDER_UNSUPPORTED')
    .map(([k]) => k);

  // Never unconditionally true: core physical truck dimensions MUST be known & checked
  const coreChecked =
    height === 'CHECKED_CLEAR'
    && width === 'CHECKED_CLEAR'
    && length === 'CHECKED_CLEAR'
    && totalWeight === 'CHECKED_CLEAR';

  const vehicleRestrictionsChecked =
    providerSupportsRestrictions
    && coreChecked
    && violations.length === 0;

  const legalClearanceConfirmed =
    vehicleRestrictionsChecked
    && unknownDimensions.length === 0
    && violations.length === 0
    && warnings.length === 0;

  return {
    height,
    width,
    length,
    totalWeight,
    axleLoad,
    truckBan,
    adrTunnel,
    lowEmissionZone,
    timeDependentBan,
    temporaryClosure,
    seasonalRestriction,
    vehicleRestrictionsChecked,
    legalClearanceConfirmed,
    checkedDimensions,
    unknownDimensions,
    violations,
    warnings,
    legalComplianceDisclaimer: 'NOT_FULL_LEGAL_COMPLIANCE',
  };
}
