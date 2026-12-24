import { convert, decimal, money } from '@freightos/cpie';
import type { Exchange, financeCurrency } from '@freightos/contracts';
import type { z } from 'zod';

type Currency = z.infer<typeof financeCurrency>;

export type FuelObservationScope = 'STATION' | 'DISTRICT' | 'PROVINCE' | 'CORRIDOR' | 'COUNTRY';
export type FuelUnit = 'L' | 'KG' | 'KWH';
export type FuelGrade = 'DIESEL' | 'GASOLINE_95' | 'LPG_AUTOGAS' | 'ADBLUE' | 'ELECTRIC';

const SCOPE_ORDER: Record<FuelObservationScope, number> = {
  STATION: 0,
  DISTRICT: 1,
  PROVINCE: 2,
  CORRIDOR: 3,
  COUNTRY: 4,
};

export interface ScopedFuelObservation {
  id: string;
  provider: 'EPDK' | 'PETROL_OFISI' | 'TPPD' | 'AYTEMIZ' | 'OPENVAN' | 'OPERATOR_VERIFIED';
  fuelGrade: FuelGrade;
  scope: FuelObservationScope;
  countryCode: string;
  provinceCode?: string | null;
  districtName?: string | null;
  corridorCode?: string | null;
  stationId?: string | null;
  price: string;
  currency: Currency;
  unit: FuelUnit;
  taxBasis: 'INCLUSIVE' | 'EXCLUSIVE' | 'UNKNOWN';
  effectiveAtIso: string;
  retrievedAtIso: string;
  sourceUrl: string;
  sourceSha256: string;
  license: string;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  isAuthorizedCommercial: boolean;
}

export interface RejectedFuelObservation {
  id: string;
  reason:
    | 'UNAUTHORIZED_SOURCE'
    | 'INVALID_UNIT'
    | 'INVALID_PRICE'
    | 'INVALID_DIGEST'
    | 'STALE_OBSERVATION'
    | 'MISSING_FX_RATE'
    | 'OUTLIER_PRICE';
  detail: string;
}

function validUnitForGrade(grade: FuelGrade, unit: FuelUnit): boolean {
  if (grade === 'ELECTRIC') return unit === 'KWH';
  if (grade === 'LPG_AUTOGAS') return unit === 'L' || unit === 'KG';
  return unit === 'L';
}

/**
 * Deterministic RE-04 scoped fuel selector:
 * - Preserves strict scope boundaries (COUNTRY average never masquerades as STATION/PROVINCE).
 * - Rejects unauthorized, stale, malformed, missing-digest, missing-FX, and outlier prices.
 * - Flags multi-provider conflicts (> 8% spread) explicitly.
 */
export function selectDeterministicFuelObservation(params: {
  observations: readonly ScopedFuelObservation[];
  fuelGrade: FuelGrade;
  targetScope: FuelObservationScope;
  targetCurrency: Currency;
  day: string;
  exchange: readonly Exchange[];
  nowMs: number;
  maxAgeMs: number;
  allowFallbackScope?: boolean;
}): {
  status: 'VERIFIED' | 'PARTIAL_FALLBACK' | 'UNAVAILABLE';
  selected: (ScopedFuelObservation & { normalizedPrice: string; normalizedCurrency: Currency }) | null;
  exactScopeMatched: boolean;
  scopeFallbackApplied: boolean;
  conflicts: Array<{ scope: FuelObservationScope; minPrice: string; maxPrice: string; spreadPct: string; providers: string[] }>;
  rejected: RejectedFuelObservation[];
} {
  const rejected: RejectedFuelObservation[] = [];
  const valid: Array<ScopedFuelObservation & { normalizedPrice: string; normalizedCurrency: Currency }> = [];

  for (const obs of params.observations) {
    if (obs.fuelGrade !== params.fuelGrade) continue;
    if (!obs.isAuthorizedCommercial || !obs.license.trim()) {
      rejected.push({ id: obs.id, reason: 'UNAUTHORIZED_SOURCE', detail: obs.provider });
      continue;
    }
    if (!validUnitForGrade(obs.fuelGrade, obs.unit)) {
      rejected.push({ id: obs.id, reason: 'INVALID_UNIT', detail: `${obs.fuelGrade}/${obs.unit}` });
      continue;
    }
    if (!/^[a-fA-F0-9]{64}$/.test(obs.sourceSha256)) {
      rejected.push({ id: obs.id, reason: 'INVALID_DIGEST', detail: 'Expected 64-hex SHA-256' });
      continue;
    }
    const priceDec = decimal(obs.price);
    if (!priceDec.isFinite() || priceDec.lte(0)) {
      rejected.push({ id: obs.id, reason: 'INVALID_PRICE', detail: obs.price });
      continue;
    }
    const effMs = Date.parse(obs.effectiveAtIso);
    if (!Number.isFinite(effMs) || effMs > params.nowMs || params.nowMs - effMs > params.maxAgeMs) {
      rejected.push({ id: obs.id, reason: 'STALE_OBSERVATION', detail: obs.effectiveAtIso });
      continue;
    }
    let normalized = priceDec;
    if (obs.currency !== params.targetCurrency) {
      const conv = convert(priceDec, obs.currency, params.targetCurrency, params.day, params.exchange);
      if (!conv) {
        rejected.push({ id: obs.id, reason: 'MISSING_FX_RATE', detail: `${obs.currency}->${params.targetCurrency}@${params.day}` });
        continue;
      }
      normalized = conv.value;
    }
    valid.push({
      ...obs,
      normalizedPrice: money(normalized),
      normalizedCurrency: params.targetCurrency,
    });
  }

  // Outlier filter when >= 3 valid observations exist
  let filtered = valid;
  if (valid.length >= 3) {
    const sorted = [...valid].sort((a, b) => decimal(a.normalizedPrice).cmp(decimal(b.normalizedPrice)));
    const mid = sorted[Math.floor(sorted.length / 2)]!;
    const median = decimal(mid.normalizedPrice);
    const low = median.mul('0.4');
    const high = median.mul('2.5');
    filtered = valid.filter(v => {
      const p = decimal(v.normalizedPrice);
      if (p.lt(low) || p.gt(high)) {
        rejected.push({ id: v.id, reason: 'OUTLIER_PRICE', detail: `${v.normalizedPrice} vs median ${money(median)}` });
        return false;
      }
      return true;
    });
  }

  // Conflict detection per scope (> 8% spread)
  const conflicts: Array<{ scope: FuelObservationScope; minPrice: string; maxPrice: string; spreadPct: string; providers: string[] }> = [];
  const byScope = new Map<FuelObservationScope, typeof filtered>();
  for (const item of filtered) {
    const list = byScope.get(item.scope) ?? [];
    list.push(item);
    byScope.set(item.scope, list);
  }
  for (const [scope, items] of byScope) {
    if (items.length < 2) continue;
    const sorted = [...items].sort((a, b) => decimal(a.normalizedPrice).cmp(decimal(b.normalizedPrice)));
    const min = decimal(sorted[0]!.normalizedPrice);
    const max = decimal(sorted[sorted.length - 1]!.normalizedPrice);
    const spread = max.sub(min).div(min).mul(100);
    if (spread.gt(8)) {
      conflicts.push({
        scope,
        minPrice: money(min),
        maxPrice: money(max),
        spreadPct: spread.toFixed(2),
        providers: Array.from(new Set(items.map(i => i.provider))).sort(),
      });
    }
  }

  const exactCandidates = (byScope.get(params.targetScope) ?? []).sort((a, b) =>
    Date.parse(b.effectiveAtIso) - Date.parse(a.effectiveAtIso)
    || a.id.localeCompare(b.id),
  );
  if (exactCandidates.length > 0) {
    return {
      status: conflicts.some(c => c.scope === params.targetScope) ? 'PARTIAL_FALLBACK' : 'VERIFIED',
      selected: exactCandidates[0]!,
      exactScopeMatched: true,
      scopeFallbackApplied: false,
      conflicts,
      rejected,
    };
  }

  if (params.allowFallbackScope !== false) {
    const broader = filtered
      .filter(o => SCOPE_ORDER[o.scope] > SCOPE_ORDER[params.targetScope])
      .sort((a, b) =>
        SCOPE_ORDER[a.scope] - SCOPE_ORDER[b.scope]
        || Date.parse(b.effectiveAtIso) - Date.parse(a.effectiveAtIso)
        || a.id.localeCompare(b.id),
      );
    if (broader.length > 0) {
      return {
        status: 'PARTIAL_FALLBACK',
        selected: broader[0]!,
        exactScopeMatched: false,
        scopeFallbackApplied: true,
        conflicts,
        rejected,
      };
    }
  }

  return {
    status: 'UNAVAILABLE',
    selected: null,
    exactScopeMatched: false,
    scopeFallbackApplied: false,
    conflicts,
    rejected,
  };
}

export interface EeaVehicleObservationInput {
  recordId: string;
  releaseVersion: string;
  license: string;
  vehicleCategory: 'HDV' | 'LDV';
  vehicleGroup: string;
  make: string;
  model: string;
  variant: string;
  cycle: string;
  loadCondition: 'EMPTY' | 'PARTIAL' | 'FULL' | 'REFERENCE';
  energyValue: number;
  energyUnit: 'L/100KM' | 'G_CO2/KM' | 'KWH/100KM';
  evidenceGrade: 'MEASURED_MODEL' | 'GROUP_AVERAGE';
  sourceSha256: string;
}

/**
 * RE-05 EEA HDV/LDV validator: preserves release/record identity, never promotes GROUP_AVERAGE
 * to MEASURED_MODEL, deduplicates records, and quarantines missing license/invalid values.
 */
export function validateAndDeduplicateEeaBatch(records: readonly EeaVehicleObservationInput[]) {
  const accepted: EeaVehicleObservationInput[] = [];
  const quarantined: Array<{ recordId: string; reason: string }> = [];
  const seen = new Set<string>();
  let duplicatesSkipped = 0;

  for (const r of records) {
    if (!r.releaseVersion.trim() || !r.recordId.trim()) {
      quarantined.push({ recordId: r.recordId || 'UNKNOWN', reason: 'MISSING_RELEASE_OR_ID' });
      continue;
    }
    if (!r.license.trim()) {
      quarantined.push({ recordId: r.recordId, reason: 'MISSING_LICENSE' });
      continue;
    }
    if (!/^[a-fA-F0-9]{64}$/.test(r.sourceSha256)) {
      quarantined.push({ recordId: r.recordId, reason: 'INVALID_SOURCE_DIGEST' });
      continue;
    }
    if (!Number.isFinite(r.energyValue) || r.energyValue <= 0) {
      quarantined.push({ recordId: r.recordId, reason: 'INVALID_ENERGY_VALUE' });
      continue;
    }
    if (r.evidenceGrade === 'MEASURED_MODEL' && (!r.make.trim() || !r.model.trim())) {
      quarantined.push({ recordId: r.recordId, reason: 'GROUP_AVERAGE_CANNOT_BE_MEASURED_MODEL' });
      continue;
    }
    const key = JSON.stringify([r.releaseVersion.trim(), r.recordId.trim(), r.cycle.trim().toUpperCase(), r.loadCondition]);
    if (seen.has(key)) {
      duplicatesSkipped++;
      continue;
    }
    seen.add(key);
    accepted.push(r);
  }

  return { accepted, quarantined, duplicatesSkipped };
}

export interface FuelFillRecord {
  id: string;
  odometerKm: number;
  litres: number;
  isFullTank: boolean;
  fuelGrade: FuelGrade;
  filledAtIso: string;
}

/**
 * Validated full-to-full refueling calibration: rejects partial fills, odometer resets,
 * zero/negative distances, mismatched grades, and duplicate fill IDs.
 */
export function calibrateFullToFullFuelConsumption(fills: readonly FuelFillRecord[]): {
  status: 'CALIBRATED' | 'INSUFFICIENT_DATA';
  litresPer100Km: string | null;
  intervalsAccepted: number;
  rejected: Array<{ id: string; reason: string }>;
} {
  const rejected: Array<{ id: string; reason: string }> = [];
  const seen = new Set<string>();
  const ordered = [...fills]
    .filter(f => {
      if (seen.has(f.id)) {
        rejected.push({ id: f.id, reason: 'DUPLICATE_FILL' });
        return false;
      }
      seen.add(f.id);
      if (!f.isFullTank) {
        rejected.push({ id: f.id, reason: 'PARTIAL_FILL_EXCLUDED' });
        return false;
      }
      if (!Number.isFinite(f.odometerKm) || f.odometerKm < 0 || !Number.isFinite(f.litres) || f.litres <= 0) {
        rejected.push({ id: f.id, reason: 'INVALID_FILL_MEASUREMENT' });
        return false;
      }
      return true;
    })
    .sort((a, b) => Date.parse(a.filledAtIso) - Date.parse(b.filledAtIso) || a.id.localeCompare(b.id));

  let totalLitres = decimal(0);
  let totalKm = decimal(0);
  let intervalsAccepted = 0;

  for (let i = 1; i < ordered.length; i++) {
    const prev = ordered[i - 1]!;
    const curr = ordered[i]!;
    if (curr.fuelGrade !== prev.fuelGrade) {
      rejected.push({ id: curr.id, reason: 'FUEL_GRADE_MISMATCH' });
      continue;
    }
    const deltaKm = decimal(curr.odometerKm).sub(decimal(prev.odometerKm));
    if (deltaKm.lte(0)) {
      rejected.push({ id: curr.id, reason: 'ODOMETER_RESET_OR_NON_POSITIVE' });
      continue;
    }
    totalKm = totalKm.add(deltaKm);
    totalLitres = totalLitres.add(decimal(curr.litres));
    intervalsAccepted++;
  }

  if (intervalsAccepted === 0 || totalKm.lte(0)) {
    return { status: 'INSUFFICIENT_DATA', litresPer100Km: null, intervalsAccepted: 0, rejected };
  }

  return {
    status: 'CALIBRATED',
    litresPer100Km: totalLitres.mul(100).div(totalKm).toFixed(2),
    intervalsAccepted,
    rejected,
  };
}

export interface FuelNewsItem {
  publisher: string;
  headline: string;
  contentFingerprint: string;
  publishedAtIso: string;
}

/**
 * Optional 3-publisher fuel-change notice (unconfirmed until observed tariff change).
 * Deduplicates syndicated articles sharing the same content fingerprint.
 */
export function evaluateFuelPriceChangeNotice(items: readonly FuelNewsItem[]): {
  status: 'UNCONFIRMED_NOTICE' | 'INSUFFICIENT_CORROBORATION';
  independentPublisherCount: number;
  publishers: string[];
  disclaimer: 'UNCONFIRMED_UNTIL_OBSERVED_TARIFF_CHANGE';
} {
  const seenFingerprints = new Set<string>();
  const publishers = new Set<string>();
  for (const item of items) {
    const pub = item.publisher.trim().toUpperCase();
    const fp = item.contentFingerprint.trim().toLowerCase();
    if (!pub || !fp || seenFingerprints.has(fp)) continue;
    seenFingerprints.add(fp);
    publishers.add(pub);
  }
  const list = Array.from(publishers).sort();
  return {
    status: list.length >= 3 ? 'UNCONFIRMED_NOTICE' : 'INSUFFICIENT_CORROBORATION',
    independentPublisherCount: list.length,
    publishers: list,
    disclaimer: 'UNCONFIRMED_UNTIL_OBSERVED_TARIFF_CHANGE',
  };
}
