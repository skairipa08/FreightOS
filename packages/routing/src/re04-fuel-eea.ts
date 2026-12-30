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
    | 'TAX_BASIS_MISMATCH'
    | 'INVALID_PRICE'
    | 'INVALID_DIGEST'
    | 'STALE_OBSERVATION'
    | 'MISSING_FX_RATE'
    | 'LOCATION_MISMATCH'
    | 'OUTLIER_PRICE';
  detail: string;
}

function validUnitForGrade(grade: FuelGrade, unit: FuelUnit): boolean {
  if (grade === 'ELECTRIC') return unit === 'KWH';
  if (grade === 'LPG_AUTOGAS') return unit === 'L' || unit === 'KG';
  return unit === 'L';
}

function norm(s: string | null | undefined): string {
  return (s ?? '').trim().toUpperCase();
}

function locationMatches(
  obs: ScopedFuelObservation,
  target: {
    countryCode?: string | null;
    provinceCode?: string | null;
    districtName?: string | null;
    corridorCode?: string | null;
    stationId?: string | null;
  },
): boolean {
  if (target.countryCode && norm(obs.countryCode) !== norm(target.countryCode)) return false;
  if (obs.scope === 'STATION') {
    return !target.stationId || norm(obs.stationId) === norm(target.stationId);
  }
  if (obs.scope === 'DISTRICT') {
    return (!target.provinceCode || norm(obs.provinceCode) === norm(target.provinceCode))
      && (!target.districtName || norm(obs.districtName) === norm(target.districtName));
  }
  if (obs.scope === 'PROVINCE') {
    return !target.provinceCode || norm(obs.provinceCode) === norm(target.provinceCode);
  }
  if (obs.scope === 'CORRIDOR') {
    return !target.corridorCode || norm(obs.corridorCode) === norm(target.corridorCode);
  }
  return true;
}

function parseSafeDecimal(raw: string) {
  try {
    const d = decimal(raw);
    return d.isFinite() ? d : null;
  } catch {
    return null;
  }
}

/**
 * RE-04 deterministic scoped fuel selector (RE-AUD-20 / RE-AUD-22 hardened):
 * - Matches actual country/province/district/corridor/station identity (never scope type alone).
 * - Rejects incompatible fuel units and tax bases without verified normalization.
 * - Preserves strict scope boundaries (COUNTRY average never masquerades as STATION/PROVINCE).
 * - Rejects unauthorized, stale, malformed, missing-digest, missing-FX, and outlier prices.
 */
export function selectDeterministicFuelObservation(params: {
  observations: readonly ScopedFuelObservation[];
  fuelGrade: FuelGrade;
  targetScope: FuelObservationScope;
  targetCountryCode?: string | null;
  targetProvinceCode?: string | null;
  targetDistrictName?: string | null;
  targetCorridorCode?: string | null;
  targetStationId?: string | null;
  targetUnit?: FuelUnit;
  targetTaxBasis?: 'INCLUSIVE' | 'EXCLUSIVE';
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
  conflicts: Array<{ scope: FuelObservationScope; unit: FuelUnit; taxBasis: string; minPrice: string; maxPrice: string; spreadPct: string; providers: string[] }>;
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
    if (!validUnitForGrade(obs.fuelGrade, obs.unit) || (params.targetUnit && obs.unit !== params.targetUnit)) {
      rejected.push({ id: obs.id, reason: 'INVALID_UNIT', detail: `${obs.fuelGrade}/${obs.unit}` });
      continue;
    }
    if (params.targetTaxBasis && obs.taxBasis !== params.targetTaxBasis) {
      rejected.push({ id: obs.id, reason: 'TAX_BASIS_MISMATCH', detail: `${obs.taxBasis}!=${params.targetTaxBasis}` });
      continue;
    }
    if (!locationMatches(obs, {
      countryCode: params.targetCountryCode,
      provinceCode: params.targetProvinceCode,
      districtName: params.targetDistrictName,
      corridorCode: params.targetCorridorCode,
      stationId: params.targetStationId,
    })) {
      rejected.push({ id: obs.id, reason: 'LOCATION_MISMATCH', detail: `${obs.countryCode}/${obs.provinceCode ?? ''}/${obs.stationId ?? ''}` });
      continue;
    }
    if (!/^[a-fA-F0-9]{64}$/.test(obs.sourceSha256)) {
      rejected.push({ id: obs.id, reason: 'INVALID_DIGEST', detail: 'Expected 64-hex SHA-256' });
      continue;
    }
    const priceDec = parseSafeDecimal(obs.price);
    if (!priceDec || priceDec.lte(0)) {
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

  // Outlier filter per comparable (unit, taxBasis) group when >= 3 valid observations exist
  const rejectedOutliers = new Set<string>();
  const byUnitTax = new Map<string, typeof valid>();
  for (const v of valid) {
    const k = `${v.unit}|${v.taxBasis}`;
    const list = byUnitTax.get(k) ?? [];
    list.push(v);
    byUnitTax.set(k, list);
  }
  for (const [, grp] of byUnitTax) {
    if (grp.length < 3) continue;
    const sorted = [...grp].sort((a, b) => decimal(a.normalizedPrice).cmp(decimal(b.normalizedPrice)));
    const median = decimal(sorted[Math.floor(sorted.length / 2)]!.normalizedPrice);
    const low = median.mul('0.4');
    const high = median.mul('2.5');
    for (const v of grp) {
      const p = decimal(v.normalizedPrice);
      if (p.lt(low) || p.gt(high)) {
        rejectedOutliers.add(v.id);
        rejected.push({ id: v.id, reason: 'OUTLIER_PRICE', detail: `${v.normalizedPrice} vs median ${money(median)}` });
      }
    }
  }
  const filtered = valid.filter(v => !rejectedOutliers.has(v.id));

  // Conflict detection per comparable (scope, unit, taxBasis) group (> 8% spread)
  const conflicts: Array<{ scope: FuelObservationScope; unit: FuelUnit; taxBasis: string; minPrice: string; maxPrice: string; spreadPct: string; providers: string[] }> = [];
  const byScopeUnitTax = new Map<string, typeof filtered>();
  for (const item of filtered) {
    const k = `${item.scope}|${item.unit}|${item.taxBasis}`;
    const list = byScopeUnitTax.get(k) ?? [];
    list.push(item);
    byScopeUnitTax.set(k, list);
  }
  for (const [, items] of byScopeUnitTax) {
    if (items.length < 2) continue;
    const sorted = [...items].sort((a, b) => decimal(a.normalizedPrice).cmp(decimal(b.normalizedPrice)));
    const min = decimal(sorted[0]!.normalizedPrice);
    const max = decimal(sorted[sorted.length - 1]!.normalizedPrice);
    const spread = max.sub(min).div(min).mul(100);
    if (spread.gt(8)) {
      conflicts.push({
        scope: items[0]!.scope,
        unit: items[0]!.unit,
        taxBasis: items[0]!.taxBasis,
        minPrice: money(min),
        maxPrice: money(max),
        spreadPct: spread.toFixed(2),
        providers: Array.from(new Set(items.map(i => i.provider))).sort(),
      });
    }
  }

  const exactCandidates = filtered
    .filter(o => o.scope === params.targetScope)
    .sort((a, b) => Date.parse(b.effectiveAtIso) - Date.parse(a.effectiveAtIso) || a.id.localeCompare(b.id));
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
  vehicleId?: string;
  odometerKm: number;
  litres: number;
  isFullTank: boolean;
  fuelGrade: FuelGrade;
  filledAtIso: string;
}

/**
 * RE-AUD-21 fixed full-to-full refueling calibration:
 * - INCLUDES ALL intermediate partial fills between consecutive full-tank anchor fills!
 *   Example: f1(10000km, FULL) -> f2(10400km, 100L, PARTIAL) -> f3(11000km, 300L, FULL) => 400L / 1000km = 40.00 L/100km.
 * - Validates vehicleId consistency, timestamps, fuel grade, duplicate IDs/conflicts, and odometer continuity.
 */
export function calibrateFullToFullFuelConsumption(fills: readonly FuelFillRecord[]): {
  status: 'CALIBRATED' | 'INSUFFICIENT_DATA';
  litresPer100Km: string | null;
  acceptedLitres: string | null;
  acceptedKm: string | null;
  intervalsAccepted: number;
  rejected: Array<{ id: string; reason: string }>;
} {
  const rejected: Array<{ id: string; reason: string }> = [];
  const seenById = new Map<string, FuelFillRecord>();
  let expectedVehicleId: string | null = null;

  const valid: FuelFillRecord[] = [];
  for (const f of fills) {
    const prev = seenById.get(f.id);
    if (prev) {
      const same = prev.odometerKm === f.odometerKm && prev.litres === f.litres && prev.isFullTank === f.isFullTank && prev.fuelGrade === f.fuelGrade;
      rejected.push({ id: f.id, reason: same ? 'DUPLICATE_FILL' : 'DUPLICATE_FILL_CONFLICT' });
      continue;
    }
    seenById.set(f.id, f);

    const ts = Date.parse(f.filledAtIso);
    if (!Number.isFinite(ts)) {
      rejected.push({ id: f.id, reason: 'INVALID_TIMESTAMP' });
      continue;
    }
    if (!Number.isFinite(f.odometerKm) || f.odometerKm < 0 || !Number.isFinite(f.litres) || f.litres <= 0) {
      rejected.push({ id: f.id, reason: 'INVALID_FILL_MEASUREMENT' });
      continue;
    }
    if (f.vehicleId) {
      if (expectedVehicleId === null) expectedVehicleId = f.vehicleId;
      else if (expectedVehicleId !== f.vehicleId) {
        rejected.push({ id: f.id, reason: 'VEHICLE_ID_MISMATCH' });
        continue;
      }
    }
    valid.push(f);
  }

  const ordered = valid.sort((a, b) => Date.parse(a.filledAtIso) - Date.parse(b.filledAtIso) || a.id.localeCompare(b.id));

  let anchor: FuelFillRecord | null = null;
  let lastOdo = -1;
  let pendingLitres = decimal(0);
  let totalLitres = decimal(0);
  let totalKm = decimal(0);
  let intervalsAccepted = 0;

  for (const curr of ordered) {
    if (anchor === null) {
      if (curr.isFullTank) {
        anchor = curr;
        lastOdo = curr.odometerKm;
        pendingLitres = decimal(0);
      } else {
        rejected.push({ id: curr.id, reason: 'PARTIAL_BEFORE_FIRST_FULL_ANCHOR' });
      }
      continue;
    }

    if (curr.fuelGrade !== anchor.fuelGrade) {
      rejected.push({ id: curr.id, reason: 'FUEL_GRADE_MISMATCH' });
      anchor = curr.isFullTank ? curr : null;
      lastOdo = curr.odometerKm;
      pendingLitres = decimal(0);
      continue;
    }

    if (curr.odometerKm <= lastOdo) {
      rejected.push({ id: curr.id, reason: 'ODOMETER_RESET_OR_NON_POSITIVE' });
      anchor = curr.isFullTank ? curr : null;
      lastOdo = curr.odometerKm;
      pendingLitres = decimal(0);
      continue;
    }

    lastOdo = curr.odometerKm;
    pendingLitres = pendingLitres.add(decimal(curr.litres));

    if (curr.isFullTank) {
      const deltaKm = decimal(curr.odometerKm).sub(decimal(anchor.odometerKm));
      totalKm = totalKm.add(deltaKm);
      totalLitres = totalLitres.add(pendingLitres);
      intervalsAccepted++;
      anchor = curr;
      pendingLitres = decimal(0);
    }
  }

  if (intervalsAccepted === 0 || totalKm.lte(0)) {
    return { status: 'INSUFFICIENT_DATA', litresPer100Km: null, acceptedLitres: null, acceptedKm: null, intervalsAccepted: 0, rejected };
  }

  return {
    status: 'CALIBRATED',
    litresPer100Km: totalLitres.mul(100).div(totalKm).toFixed(2),
    acceptedLitres: totalLitres.toString(),
    acceptedKm: totalKm.toString(),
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
