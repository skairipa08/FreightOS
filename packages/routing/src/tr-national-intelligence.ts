import { convert, decimal, money } from '@freightos/cpie';
import type { Exchange, financeCurrency, TollChargeEvent } from '@freightos/contracts';
import type { z } from 'zod';

type Currency = z.infer<typeof financeCurrency>;

export type KgmVehicleClass = 1 | 2 | 3 | 4 | 5 | 6;

export interface KgmTariffMatrixRow {
  corridorCode: string;
  corridorName: string;
  operatorCode: string;
  tariffVersion: string;
  entryPlaza: string;
  exitPlaza: string;
  direction: string;
  vehicleClass: KgmVehicleClass;
  amountTry: number;
  taxBasis: string;
  effectiveFrom: string | null;
  effectiveTo?: string | null;
  isBotConcession: boolean;
  bridgeIncludedMode: 'STANDALONE' | 'INCLUDED' | 'EXTRA';
  includedBridgeCode?: string | null;
  isUTurnPenalty?: boolean;
  sourceDocument: string;
  sourceSha256: string;
}

export interface KgmCorridorPassage {
  passageId?: string;
  corridorCode: string;
  entryPlaza: string;
  exitPlaza: string;
  direction?: string;
  crossingAtIso: string;
  isBridgeOnly?: boolean;
  /** Optional physical time window (ms) for matching an INCLUDED bridge crossing. */
  includedBridgeWindowMs?: number;
}

/** Formats an ISO instant into YYYY-MM-DD in Europe/Istanbul (UTC+3) local tariff date (AUD-10). */
export function toTurkeyLocalDate(isoInstant: string): string {
  const ms = Date.parse(isoInstant);
  if (!Number.isFinite(ms)) return isoInstant.slice(0, 10);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(ms));
}

/**
 * Maps official KGM vehicle classes (1..6) from physical axle count and wheelbase (mm).
 * Returns `null` when required geometry is missing — NEVER silently guesses Class 1.
 */
export function mapTruckProfileToKgmClass(params: {
  totalAxleCount: number | null | undefined;
  wheelbaseMm?: number | null | undefined;
  isMotorcycle?: boolean;
}): KgmVehicleClass | null {
  const axles = params.totalAxleCount;
  if (axles === null || axles === undefined || !Number.isInteger(axles) || axles < 2 || axles > 20) {
    return null;
  }
  if (params.isMotorcycle) return axles === 2 ? 6 : null;
  if (axles === 2) {
    const wb = params.wheelbaseMm;
    if (wb === null || wb === undefined || !Number.isSafeInteger(wb) || wb <= 0) return null;
    return wb < 3200 ? 1 : 2;
  }
  if (axles === 3) return 3;
  if (axles === 4 || axles === 5) return 4;
  return 5;
}

const TURKISH_PLAZA_ALIASES: Readonly<Record<string, string>> = {
  'MERMECİLER': 'MERMERCİLER',
  'MERMECILER': 'MERMERCİLER',
};

export function normalizeTurkishPlazaName(value: string): string {
  const collapsed = value
    .trim()
    .replace(/\s*-\s*/g, '-')
    .replace(/\s+/g, ' ')
    .toLocaleUpperCase('tr-TR');
  return TURKISH_PLAZA_ALIASES[collapsed]
    ?? collapsed.replace(/(^|[\s-])MERMEC[İI]LER(?=$|[\s-])/g, '$1MERMERCİLER');
}

function normPlaza(value: string): string {
  return normalizeTurkishPlazaName(value);
}

function validTariffDay(day: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const ms = Date.parse(`${day}T00:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === day;
}

function isEffectiveOn(row: KgmTariffMatrixRow, dateIso: string): boolean {
  if (!validTariffDay(dateIso)
    || (row.effectiveFrom != null && !validTariffDay(row.effectiveFrom))
    || (row.effectiveTo != null && !validTariffDay(row.effectiveTo))) return false;
  if (row.effectiveFrom && row.effectiveTo && row.effectiveFrom > row.effectiveTo) return false;
  if (row.effectiveFrom && row.effectiveFrom > dateIso) return false;
  if (row.effectiveTo && row.effectiveTo < dateIso) return false;
  return true;
}

/**
 * Evaluates Turkish KGM & BOT/YID 2026 passages against versioned matrix rows:
 * - Filters strictly by effective date (`effectiveFrom <= crossingDate <= effectiveTo`).
 * - Excludes U-turn / missing-entry max-distance diagonal penalties (`isUTurnPenalty === true`).
 * - Supports direction-specific fares (e.g., O-5 Osmangazi Istanbul->Izmir vs Izmir->Istanbul).
 * - Prevents duplicate bridge + motorway charging (`INCLUDED` suppresses standalone bridge charge).
 * - Never substitutes zero for missing/unmatched passages; marks `unresolvedPassages` explicitly.
 */
export function evaluateTurkishKgmTariffEvents(params: {
  passages: readonly KgmCorridorPassage[];
  matrix: readonly KgmTariffMatrixRow[];
  vehicleClass: KgmVehicleClass | null;
  targetCurrency: Currency;
  day: string;
  exchange: readonly Exchange[];
  calculatedAtIso?: string;
}): {
  events: TollChargeEvent[];
  deduplicatedBridgeCodes: string[];
  unresolvedPassages: string[];
  totalKnownTry: string;
  coverageStatus: 'VERIFIED_PRICED' | 'PARTIAL' | 'UNAVAILABLE';
} {
  const {
    passages,
    matrix,
    vehicleClass,
    targetCurrency,
    day,
    exchange,
    calculatedAtIso = new Date().toISOString(),
  } = params;

  if (vehicleClass === null) {
    return {
      events: [],
      deduplicatedBridgeCodes: [],
      unresolvedPassages: passages.map(p => `${p.corridorCode}:${p.entryPlaza}->${p.exitPlaza}:VEHICLE_CLASS_MISSING`),
      totalKnownTry: '0.00',
      coverageStatus: 'UNAVAILABLE',
    };
  }

  const resolvedMotorways: Array<{ passage: KgmCorridorPassage; row: KgmTariffMatrixRow }> = [];
  const resolvedBridges: Array<{ passage: KgmCorridorPassage; row: KgmTariffMatrixRow }> = [];
  const unresolvedPassages: string[] = [];

  const ISO_INSTANT_T_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;
  const seenCrossings = new Set<string>();
  for (let idx = 0; idx < passages.length; idx++) {
    const passage = passages[idx]!;
    const trimmedCrossing = passage.crossingAtIso.trim();
    const instant = Date.parse(trimmedCrossing);
    if (!Number.isFinite(instant) || !validTariffDay(trimmedCrossing.slice(0, 10))
      || !ISO_INSTANT_T_RE.test(trimmedCrossing)) {
      unresolvedPassages.push(passage.corridorCode + ':INVALID_CROSSING_TIME');
      continue;
    }
    const identity = JSON.stringify([passage.passageId, passage.corridorCode, normPlaza(passage.entryPlaza),
      normPlaza(passage.exitPlaza), passage.direction, !!passage.isBridgeOnly, instant]);
    if (seenCrossings.has(identity)) continue;
    seenCrossings.add(identity);
    // AUD-10: Use Turkish local tariff date (Europe/Istanbul) at actual crossing instant!
    const crossingDate = toTurkeyLocalDate(passage.crossingAtIso);
    const en = normPlaza(passage.entryPlaza);
    const ex = normPlaza(passage.exitPlaza);
    const requestedDir = passage.direction ?? 'BIDIRECTIONAL';

    const eligible = matrix.filter(
      row =>
        row.corridorCode === passage.corridorCode
        && row.vehicleClass === vehicleClass
        && !row.isUTurnPenalty
        && row.amountTry > 0
        && isEffectiveOn(row, crossingDate),
    );

    const pickLatest = (candidates: KgmTariffMatrixRow[]): KgmTariffMatrixRow | undefined =>
      candidates.sort((a, b) => (b.effectiveFrom ?? '').localeCompare(a.effectiveFrom ?? ''))[0];

    let matched: KgmTariffMatrixRow | undefined;
    if (passage.isBridgeOnly) {
      matched = pickLatest(
        eligible.filter(r => r.direction === requestedDir || r.direction === 'BIDIRECTIONAL'),
      );
    } else {
      // Exact direction + entry->exit first
      matched = pickLatest(
        eligible.filter(
          r =>
            normPlaza(r.entryPlaza) === en
            && normPlaza(r.exitPlaza) === ex
            && (r.direction === requestedDir || r.direction === 'BIDIRECTIONAL'),
        ),
      );
      // AUD-09: Reverse lookup STRICTLY restricted to explicitly BIDIRECTIONAL rows!
      if (!matched) {
        matched = pickLatest(
          eligible.filter(
            r =>
              r.direction === 'BIDIRECTIONAL'
              && normPlaza(r.entryPlaza) === ex
              && normPlaza(r.exitPlaza) === en,
          ),
        );
      }
    }

    if (!matched) {
      unresolvedPassages.push(`${passage.corridorCode}:${passage.entryPlaza}->${passage.exitPlaza}@${crossingDate}`);
      continue;
    }

    if (passage.isBridgeOnly) {
      resolvedBridges.push({ passage, row: matched });
    } else {
      resolvedMotorways.push({ passage, row: matched });
    }
  }

  // AUD-01: Deduplicate ONLY the physical bridge crossing matched within the INCLUDED motorway session window!
  // Repeated crossings (e.g., outbound AND return across the same bridge) remain SEPARATE billable events!
  const includedWindows: Array<{ bridgeCode: string; crossingMs: number; maxDeltaMs: number; consumed: boolean }> = [];
  for (const { passage, row } of resolvedMotorways) {
    if (row.bridgeIncludedMode === 'INCLUDED' && row.includedBridgeCode) {
      includedWindows.push({
        bridgeCode: row.includedBridgeCode,
        crossingMs: Date.parse(passage.crossingAtIso),
        maxDeltaMs: passage.includedBridgeWindowMs ?? 5_400_000, // 90 min default
        consumed: false,
      });
    }
  }

  const deduplicatedBridgeCodes: string[] = [];
  const activeItems: Array<{ passage: KgmCorridorPassage; row: KgmTariffMatrixRow; isBridge: boolean; seqIdx: number }> = [];

  resolvedMotorways.forEach((item, i) => {
    activeItems.push({ ...item, isBridge: false, seqIdx: i });
  });
  resolvedBridges.forEach((item, i) => {
    const bMs = Date.parse(item.passage.crossingAtIso);
    const matchingWin = includedWindows.find(
      w => !w.consumed && w.bridgeCode === item.passage.corridorCode && Number.isFinite(bMs) && Number.isFinite(w.crossingMs) && Math.abs(bMs - w.crossingMs) <= w.maxDeltaMs,
    );
    if (matchingWin) {
      matchingWin.consumed = true;
      deduplicatedBridgeCodes.push(item.passage.corridorCode);
      return;
    }
    activeItems.push({ ...item, isBridge: true, seqIdx: i });
  });

  const events: TollChargeEvent[] = [];
  let knownTry = decimal(0);

  for (const { passage, row, isBridge, seqIdx } of activeItems) {
    const amountStr = row.amountTry.toFixed(2);
    knownTry = knownTry.add(amountStr);
    const conv = convert(decimal(amountStr), 'TRY', targetCurrency, day, exchange);
    const normalizedAmount = conv ? money(conv.value) : null;
    const pid = passage.passageId ?? (isBridge ? `b${seqIdx}` : `m${seqIdx}`);
    const key = `${row.corridorCode}:${pid}:${row.entryPlaza}:${row.exitPlaza}:${row.vehicleClass}:${row.tariffVersion}:${passage.crossingAtIso}`;
    events.push({
      chargeEventId: key,
      chargeKey: `${row.corridorCode}:${pid}:${row.entryPlaza}:${row.exitPlaza}:${row.vehicleClass}:${row.tariffVersion}`,
      country: 'TR',
      operator: row.operatorCode,
      chargeType: isBridge ? 'BRIDGE' : 'DISTANCE_TOLL',
      segmentId: isBridge ? row.corridorCode : `${row.corridorCode}:${row.entryPlaza}->${row.exitPlaza}`,
      crossingAt: passage.crossingAtIso,
      vehicleClass: String(row.vehicleClass),
      amount: amountStr,
      currency: 'TRY',
      normalizedAmount,
      normalizedCurrency: targetCurrency,
      taxBasis: row.taxBasis === 'INCLUSIVE' ? 'GROSS' : row.taxBasis === 'EXCLUSIVE' ? 'NET' : 'UNKNOWN',
      tariffVersion: row.tariffVersion,
      source: `${row.tariffVersion}_PDF:${row.sourceDocument}#${row.sourceSha256.slice(0, 12)}`,
      calculatedAt: calculatedAtIso,
      coverageStatus: normalizedAmount !== null ? 'VERIFIED_PRICED' : 'UNAVAILABLE',
      vignetteOwnership: 'NOT_APPLICABLE',
      vignetteValidityWindow: null,
      additionalCashOutflow: normalizedAmount,
      accountingAllocatedAmount: normalizedAmount,
      isParentSummary: false,
      manualOverride: null,
    });
  }

  let coverageStatus: 'VERIFIED_PRICED' | 'PARTIAL' | 'UNAVAILABLE';
  if (events.length === 0) {
    coverageStatus = 'UNAVAILABLE';
  } else if (unresolvedPassages.length > 0 || events.some(e => e.coverageStatus !== 'VERIFIED_PRICED')) {
    coverageStatus = 'PARTIAL';
  } else {
    coverageStatus = 'VERIFIED_PRICED';
  }

  return {
    events,
    deduplicatedBridgeCodes,
    unresolvedPassages,
    totalKnownTry: money(knownTry),
    coverageStatus,
  };
}

export interface RouteFuelPriceInput {
  provider: string;
  fuelCategory: 'DIESEL' | 'GASOLINE_95' | 'LPG_AUTOGAS';
  granularity: 'NATIONAL' | 'PROVINCE' | 'DISTRICT' | 'STATION';
  provincePlateCode: number | null;
  provinceName: string | null;
  districtName?: string | null;
  brand?: string | null;
  unit?: string | null;
  taxBasis?: 'INCLUSIVE' | 'EXCLUSIVE' | 'UNKNOWN';
  priceTry: string;
  effectiveDate: string;
  freshness: 'LIVE' | 'FRESH' | 'STALE' | 'PARTIAL' | 'DEGRADED' | 'UNAVAILABLE' | 'BLOCKED_LICENSE' | 'BLOCKED_CREDENTIALS' | 'DEMO_ONLY';
  isAuthorizedCommercial: boolean;
}

export function computeFreshnessAtReadTime(
  effectiveDate: string,
  referenceDay: string,
  options: { liveMaxDays?: number; freshMaxDays?: number } = {},
): 'LIVE' | 'FRESH' | 'STALE' | 'UNAVAILABLE' {
  const effIso = effectiveDate.slice(0, 10);
  const refIso = referenceDay.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(effIso) || !/^\d{4}-\d{2}-\d{2}$/.test(refIso)) {
    return 'UNAVAILABLE';
  }
  // AUD-06: Future-dated fuel prices are rejected explicitly.
  if (effIso > refIso) return 'UNAVAILABLE';
  const ageDays = (Date.parse(`${refIso}T00:00:00Z`) - Date.parse(`${effIso}T00:00:00Z`)) / 86_400_000;
  if (!Number.isFinite(ageDays) || ageDays < 0) return 'UNAVAILABLE';
  const liveMax = options.liveMaxDays ?? 5;
  const freshMax = options.freshMaxDays ?? 14;
  if (ageDays <= liveMax) return 'LIVE';
  if (ageDays <= freshMax) return 'FRESH';
  return 'STALE';
}

export function deterministicMedianPrice(values: readonly string[]): string {
  const sorted = values
    .map((v) => decimal(v))
    .sort((a, b) => (a.lt(b) ? -1 : a.gt(b) ? 1 : 0));
  if (sorted.length === 0) return '0.000000';
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid]!.toFixed(6);
  }
  return sorted[mid - 1]!.add(sorted[mid]!).div(2).toFixed(6);
}

export interface RouteFuelEstimateResult {
  coverageStatus: 'VERIFIED_PROVINCE' | 'NATIONAL_FALLBACK' | 'PARTIAL' | 'UNAVAILABLE';
  fuelCategory: 'DIESEL' | 'GASOLINE_95' | 'LPG_AUTOGAS';
  /** AUD-32: Explicit provincial coverage breakdown (origin-only on multi-province routes is PARTIAL!). */
  coveredProvincePlates: number[];
  missingProvincePlates: number[];
  coverageRatio: number;
  totalLitres: string | null;
  totalLitresExact: string | null;
  roundingNote: string | null;
  selectedPriceTryPerLitre: string | null;
  aggregationMethod: 'PROVINCE_MEDIAN_LATEST_DATE' | 'NATIONAL_LATEST_DATE' | 'SINGLE_OBSERVATION' | null;
  estimatedCostTry: string | null;
  normalizedCost: string | null;
  normalizedCurrency: Currency;
  selectedSource: {
    provider: string;
    effectiveDate: string;
    granularity: RouteFuelPriceInput['granularity'];
    provincePlateCode: number | null;
    provinceName: string | null;
    freshness: RouteFuelPriceInput['freshness'];
    sampleCount?: number;
  } | null;
  recommendedRefuelStop: {
    provincePlateCode: number | null;
    provinceName: string | null;
    districtName: string | null;
    priceTryPerLitre: string;
    savingsVsStartTryPerLitre: string;
    estimatedTankSavingsTry: string | null;
    detourFuelCostTry: string | null;
    detourTollCostTry: string | null;
    detourTimeCostTry: string | null;
    netSavingsTry: string | null;
    freeTankCapacityLitres: string | null;
    recommendationKind: 'NET_SAVINGS_VERIFIED' | 'NOT_WORTH_DETOUR' | 'RANGE_EXCEEDED' | 'TANK_CAPACITY_EXCEEDED' | 'INFORMATIONAL_ONLY';
    provider: string;
    effectiveDate: string;
    granularity: RouteFuelPriceInput['granularity'];
    note: string;
  } | null;
  missingComponents: string[];
}

/**
 * Estimates route fuel cost and recommends the cheapest verified refueling corridor province
 * strictly from authorized, non-stale price observations.
 * - AUD-06: Recalculates freshness dynamically at read time and rejects future/stale records.
 * - AUD-07: Uses deterministic median aggregation across brands per province/date.
 * - AUD-11: Computes net savings factoring detour fuel, range, and tank capacity; else marks INFORMATIONAL_ONLY.
 * - AUD-18: Rejects non-litre units (e.g., kg bulk LPG) for road fuel calculations.
 */
export function estimateRouteFuelAndRefueling(params: {
  fuelCategory: 'DIESEL' | 'GASOLINE_95' | 'LPG_AUTOGAS';
  corridorProvincePlates: readonly number[];
  distanceKm: number;
  litresPer100Km: number | null;
  tankRefuelLitres?: number | null;
  tankCapacityLitres?: number | null;
  remainingFuelLitres?: number | null;
  remainingRangeKm?: number | null;
  distanceToStopKmByProvince?: Readonly<Record<number, number>>;
  detourKmByProvince?: Readonly<Record<number, number>>;
  detourTollTryByProvince?: Readonly<Record<number, number>>;
  detourMinutesByProvince?: Readonly<Record<number, number>>;
  driverHourlyCostTry?: number | null;
  prices: readonly RouteFuelPriceInput[];
  targetCurrency: Currency;
  day: string;
  exchange: readonly Exchange[];
  allowNonCommercial?: boolean;
}): RouteFuelEstimateResult {
  const {
    fuelCategory,
    corridorProvincePlates,
    distanceKm,
    litresPer100Km,
    tankRefuelLitres = null,
    tankCapacityLitres = null,
    remainingFuelLitres = null,
    remainingRangeKm = null,
    distanceToStopKmByProvince,
    detourKmByProvince,
    detourTollTryByProvince,
    detourMinutesByProvince,
    driverHourlyCostTry = null,
    prices,
    targetCurrency,
    day,
    exchange,
    allowNonCommercial = false,
  } = params;

  const missing: string[] = [];
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) {
    missing.push('ROUTE_DISTANCE_MISSING');
  }
  if (litresPer100Km === null || !Number.isFinite(litresPer100Km) || litresPer100Km <= 0) {
    missing.push('CONSUMPTION_CURVE_MISSING');
  }

  // AUD-06 & AUD-18: Recompute freshness at read time, reject future/stale, reject non-litre units.
  const usable: Array<RouteFuelPriceInput & { computedFreshness: 'LIVE' | 'FRESH' }> = [];
  for (const p of prices) {
    if (p.fuelCategory !== fuelCategory) continue;
    if (!allowNonCommercial && !p.isAuthorizedCommercial) continue;
    if (!(Number(p.priceTry) > 0)) continue;
    if (p.taxBasis === 'EXCLUSIVE') continue; // Do not silently mix ex-tax wholesale with retail pump prices
    if (p.unit) {
      const u = p.unit.trim().toLocaleLowerCase('tr-TR');
      if (u !== 'litre' && u !== 'lt' && u !== 'l') continue;
    }
    const readFreshness = computeFreshnessAtReadTime(p.effectiveDate, day);
    if (readFreshness !== 'LIVE' && readFreshness !== 'FRESH') continue;
    if (p.freshness === 'BLOCKED_LICENSE' || p.freshness === 'BLOCKED_CREDENTIALS' || p.freshness === 'DEMO_ONLY') continue;
    usable.push({ ...p, computedFreshness: readFreshness });
  }

  // AUD-07: Deterministically aggregate brands per province using median of latest effectiveDate.
  type AggregatedPrice = RouteFuelPriceInput & {
    computedFreshness: 'LIVE' | 'FRESH';
    sampleCount: number;
    aggregationMethod: 'PROVINCE_MEDIAN_LATEST_DATE' | 'NATIONAL_LATEST_DATE' | 'SINGLE_OBSERVATION';
  };
  const aggregateGroup = (
    rows: typeof usable,
    mode: 'PROVINCE_MEDIAN_LATEST_DATE' | 'NATIONAL_LATEST_DATE',
  ): AggregatedPrice | null => {
    if (rows.length === 0) return null;
    const latestDate = rows.reduce((m, r) => (r.effectiveDate > m ? r.effectiveDate : m), rows[0]!.effectiveDate);
    const sameDate = rows
      .filter((r) => r.effectiveDate === latestDate)
      .sort((a, b) => (a.brand ?? '').localeCompare(b.brand ?? '') || Number(a.priceTry) - Number(b.priceTry));
    const rep = sameDate[0]!;
    const aggPrice = sameDate.length === 1 ? decimal(rep.priceTry).toFixed(6) : deterministicMedianPrice(sameDate.map((r) => r.priceTry));
    return {
      ...rep,
      priceTry: aggPrice,
      sampleCount: sameDate.length,
      aggregationMethod: sameDate.length === 1 ? 'SINGLE_OBSERVATION' : mode,
    };
  };

  const uniqueCorridorPlates = Array.from(new Set(corridorProvincePlates));
  const provinceAggregated: AggregatedPrice[] = [];
  const coveredProvincePlates: number[] = [];
  const missingProvincePlates: number[] = [];
  for (const plate of uniqueCorridorPlates) {
    const agg = aggregateGroup(
      usable.filter((p) => p.provincePlateCode === plate && p.granularity !== 'NATIONAL'),
      'PROVINCE_MEDIAN_LATEST_DATE',
    );
    if (agg) {
      provinceAggregated.push(agg);
      coveredProvincePlates.push(plate);
    } else {
      missingProvincePlates.push(plate);
    }
  }
  provinceAggregated.sort((a, b) => Number(a.priceTry) - Number(b.priceTry) || (a.provincePlateCode ?? 0) - (b.provincePlateCode ?? 0));
  const coverageRatio = uniqueCorridorPlates.length > 0
    ? Number((coveredProvincePlates.length / uniqueCorridorPlates.length).toFixed(4))
    : 0;

  const nationalAgg = aggregateGroup(
    usable.filter((p) => p.granularity === 'NATIONAL' || p.provincePlateCode === 0 || p.provincePlateCode === null),
    'NATIONAL_LATEST_DATE',
  );

  if (provinceAggregated.length === 0 && !nationalAgg) {
    missing.push(`FUEL_PRICE_${fuelCategory}_UNAVAILABLE`);
    return {
      coverageStatus: 'UNAVAILABLE',
      fuelCategory,
      coveredProvincePlates: [],
      missingProvincePlates: uniqueCorridorPlates,
      coverageRatio: 0,
      totalLitres: litresPer100Km && distanceKm > 0 ? decimal(distanceKm).mul(litresPer100Km).div(100).toFixed(2) : null,
      totalLitresExact: litresPer100Km && distanceKm > 0 ? decimal(distanceKm).mul(litresPer100Km).div(100).toFixed(6) : null,
      roundingNote: 'UNROUNDED_DECIMAL_USED_FOR_MONETARY_CALCULATION',
      selectedPriceTryPerLitre: null,
      aggregationMethod: null,
      estimatedCostTry: null,
      normalizedCost: null,
      normalizedCurrency: targetCurrency,
      selectedSource: null,
      recommendedRefuelStop: null,
      missingComponents: missing,
    };
  }

  const startPlate = uniqueCorridorPlates[0];
  const startPrice = startPlate !== undefined
    ? provinceAggregated.find((p) => p.provincePlateCode === startPlate)
    : undefined;

  const chosen = startPrice ?? provinceAggregated[0] ?? nationalAgg!;
  // AUD-32: NEVER label an origin-only or subset route price as full VERIFIED_PROVINCE!
  const coverageStatus: RouteFuelEstimateResult['coverageStatus'] =
    provinceAggregated.length > 0
      ? (missingProvincePlates.length === 0 && uniqueCorridorPlates.length > 0
          ? 'VERIFIED_PROVINCE'
          : 'PARTIAL')
      : 'NATIONAL_FALLBACK';

  if (coverageStatus === 'PARTIAL') {
    missing.push('PARTIAL_PROVINCE_FUEL_COVERAGE');
  } else if (coverageStatus === 'NATIONAL_FALLBACK') {
    missing.push('PROVINCE_GRANULARITY_UNAVAILABLE_USING_NATIONAL');
  }

  const totalLitresDec =
    litresPer100Km !== null && litresPer100Km > 0 && distanceKm > 0
      ? decimal(distanceKm).mul(litresPer100Km).div(100)
      : null;

  const estimatedCostTryDec = totalLitresDec ? totalLitresDec.mul(chosen.priceTry) : null;
  let normalizedCost: string | null = null;
  if (estimatedCostTryDec) {
    const conv = convert(estimatedCostTryDec, 'TRY', targetCurrency, day, exchange);
    if (conv) normalizedCost = money(conv.value);
    else missing.push('FX_RATE_MISSING_FOR_FUEL_NORMALIZATION');
  }

  let recommendedRefuelStop: RouteFuelEstimateResult['recommendedRefuelStop'] = null;
  if (provinceAggregated.length > 0) {
    const cheapest = provinceAggregated[0]!;
    const baseline = startPrice ?? chosen;
    const diffDec = decimal(baseline.priceTry).sub(cheapest.priceTry);
    const plate = cheapest.provincePlateCode ?? -1;

    // AUD-11-R: Compute actual free tank capacity when tank capacity & remaining fuel are both known
    const freeTankLitres =
      tankCapacityLitres !== null && remainingFuelLitres !== null
        ? Math.max(0, tankCapacityLitres - remainingFuelLitres)
        : null;
    const maxAllowedRefuel =
      freeTankLitres !== null ? freeTankLitres : tankCapacityLitres;
    const effectiveTankLitres =
      tankRefuelLitres !== null && tankRefuelLitres > 0
        ? (maxAllowedRefuel !== null && maxAllowedRefuel > 0 ? Math.min(tankRefuelLitres, maxAllowedRefuel) : tankRefuelLitres)
        : null;

    const grossSavingsDec =
      effectiveTankLitres !== null && diffDec.gt(0)
        ? diffDec.mul(effectiveTankLitres)
        : null;

    const distToStopKm = distanceToStopKmByProvince && plate in distanceToStopKmByProvince ? distanceToStopKmByProvince[plate]! : null;
    const detourKm = detourKmByProvince && plate in detourKmByProvince ? detourKmByProvince[plate]! : null;
    const detourTollVal = detourTollTryByProvince && plate in detourTollTryByProvince ? detourTollTryByProvince[plate]! : null;
    const detourMins = detourMinutesByProvince && plate in detourMinutesByProvince ? detourMinutesByProvince[plate]! : null;

    const detourFuelCostDec =
      detourKm !== null && detourKm >= 0 && litresPer100Km !== null && litresPer100Km > 0
        ? decimal(detourKm).mul(litresPer100Km).div(100).mul(cheapest.priceTry)
        : null;
    const detourTollDec = detourTollVal !== null && detourTollVal >= 0 ? decimal(detourTollVal) : null;
    const detourTimeDec =
      detourMins !== null && detourMins >= 0 && driverHourlyCostTry !== null && driverHourlyCostTry >= 0
        ? decimal(detourMins).div(60).mul(driverHourlyCostTry)
        : null;

    const allDetourCostsKnown =
      grossSavingsDec !== null
      && detourFuelCostDec !== null
      && detourTollDec !== null
      && detourTimeDec !== null;
    const netSavingsDec = allDetourCostsKnown
      ? grossSavingsDec.sub(detourFuelCostDec).sub(detourTollDec).sub(detourTimeDec)
      : (grossSavingsDec !== null && detourFuelCostDec !== null ? grossSavingsDec.sub(detourFuelCostDec) : null);

    // Derive reachable range strictly from remainingFuelLitres or explicit remainingRangeKm
    const derivedRangeKm =
      remainingRangeKm !== null
        ? remainingRangeKm
        : (remainingFuelLitres !== null && litresPer100Km !== null && litresPer100Km > 0
            ? (remainingFuelLitres / litresPer100Km) * 100
            : null);

    const requiredReachKm = (distToStopKm ?? 0) + (detourKm ?? 0);

    let recommendationKind: NonNullable<RouteFuelEstimateResult['recommendedRefuelStop']>['recommendationKind'] = 'INFORMATIONAL_ONLY';
    if (derivedRangeKm !== null && (distToStopKm !== null || detourKm !== null) && requiredReachKm > derivedRangeKm) {
      recommendationKind = 'RANGE_EXCEEDED';
    } else if (freeTankLitres !== null && tankRefuelLitres !== null && tankRefuelLitres > freeTankLitres && freeTankLitres === 0) {
      recommendationKind = 'TANK_CAPACITY_EXCEEDED';
    } else if (
      allDetourCostsKnown
      && distToStopKm !== null
      && derivedRangeKm !== null
      && tankCapacityLitres !== null
      && remainingFuelLitres !== null
    ) {
      recommendationKind = netSavingsDec !== null && netSavingsDec.gt(0) ? 'NET_SAVINGS_VERIFIED' : 'NOT_WORTH_DETOUR';
    }

    recommendedRefuelStop = {
      provincePlateCode: cheapest.provincePlateCode,
      provinceName: cheapest.provinceName,
      districtName: cheapest.districtName ?? null,
      priceTryPerLitre: decimal(cheapest.priceTry).toFixed(2),
      savingsVsStartTryPerLitre: diffDec.gt(0) ? diffDec.toFixed(2) : '0.00',
      estimatedTankSavingsTry: grossSavingsDec ? money(grossSavingsDec) : null,
      detourFuelCostTry: detourFuelCostDec ? money(detourFuelCostDec) : null,
      detourTollCostTry: detourTollDec ? money(detourTollDec) : null,
      detourTimeCostTry: detourTimeDec ? money(detourTimeDec) : null,
      netSavingsTry: netSavingsDec ? money(netSavingsDec) : null,
      freeTankCapacityLitres: freeTankLitres !== null ? freeTankLitres.toFixed(2) : null,
      recommendationKind,
      provider: cheapest.provider,
      effectiveDate: cheapest.effectiveDate,
      granularity: cheapest.granularity,
      note:
        cheapest.granularity === 'STATION'
          ? 'STATION_VERIFIED_PRICE'
          : 'PROVINCE_DISTRICT_REFERENCE_ONLY_NO_STATION_FABRICATION',
    };
  }

  return {
    coverageStatus,
    fuelCategory,
    coveredProvincePlates,
    missingProvincePlates,
    coverageRatio,
    totalLitres: totalLitresDec ? totalLitresDec.toFixed(2) : null,
    totalLitresExact: totalLitresDec ? totalLitresDec.toFixed(6) : null,
    roundingNote: 'COST_COMPUTED_FROM_EXACT_UNROUNDED_LITRES_DISPLAY_ROUNDED_2DP',
    selectedPriceTryPerLitre: decimal(chosen.priceTry).toFixed(2),
    aggregationMethod: chosen.aggregationMethod,
    estimatedCostTry: estimatedCostTryDec ? money(estimatedCostTryDec) : null,
    normalizedCost,
    normalizedCurrency: targetCurrency,
    selectedSource: {
      provider: chosen.provider,
      effectiveDate: chosen.effectiveDate,
      granularity: chosen.granularity,
      provincePlateCode: chosen.provincePlateCode,
      provinceName: chosen.provinceName,
      freshness: chosen.computedFreshness,
      sampleCount: chosen.sampleCount,
    },
    recommendedRefuelStop,
    missingComponents: missing,
  };
}

export interface FuelStationPriceObservation {
  stationId: string;
  brand: string;
  stationName?: string | null;
  provincePlateCode: number;
  lat: number | null;
  lng: number | null;
  fuelCategory: 'DIESEL' | 'GASOLINE_95' | 'LPG_AUTOGAS' | 'LPG_BULK' | 'LPG_CYLINDER' | 'OTHER';
  unit: 'LITRE' | 'KG' | string;
  currency: 'TRY' | string;
  pricePerUnit: string;
  effectiveDate: string; // YYYY-MM-DD
  granularity: 'STATION' | 'DISTRICT' | 'PROVINCE' | 'NATIONAL';
  isAuthorizedCommercial: boolean;
  provenanceNote?: string | null;
}

export interface StationFuelValidationResult {
  valid: boolean;
  reasons: string[];
}

export function validateStationFuelObservation(
  obs: FuelStationPriceObservation,
  nowDateIso: string,
  maxAgeDays = 7,
): StationFuelValidationResult {
  const reasons: string[] = [];

  if (obs.granularity !== 'STATION') {
    reasons.push('NOT_STATION_GRANULARITY_PROVINCE_OR_NATIONAL_REJECTED');
  }
  if (!obs.isAuthorizedCommercial) {
    reasons.push('UNAUTHORIZED_COMMERCIAL_SOURCE');
  }
  if (!obs.brand || !obs.brand.trim()) {
    reasons.push('MISSING_STATION_BRAND');
  }
  if (!Number.isInteger(obs.provincePlateCode) || obs.provincePlateCode < 1 || obs.provincePlateCode > 81) {
    reasons.push('INVALID_PROVINCE_PLATE_CODE');
  }
  if (obs.lat === null || obs.lng === null || !Number.isFinite(obs.lat) || !Number.isFinite(obs.lng)) {
    reasons.push('MISSING_STATION_COORDINATES');
  } else if (obs.lat < 35.8 || obs.lat > 42.2 || obs.lng < 25.6 || obs.lng > 44.9) {
    reasons.push('COORDINATES_OUTSIDE_TURKEY_BOUNDS');
  }
  if (obs.fuelCategory !== 'DIESEL' && obs.fuelCategory !== 'GASOLINE_95' && obs.fuelCategory !== 'LPG_AUTOGAS') {
    reasons.push('UNSUPPORTED_ROAD_FUEL_CATEGORY');
  }
  if (obs.unit !== 'LITRE') {
    reasons.push('INVALID_UNIT_EXPECTED_LITRE');
  }
  if (obs.currency !== 'TRY') {
    reasons.push('INVALID_CURRENCY_EXPECTED_TRY');
  }
  const priceNum = Number(obs.pricePerUnit);
  if (!Number.isFinite(priceNum) || priceNum <= 0) {
    reasons.push('INVALID_NON_POSITIVE_PRICE');
  } else if (obs.fuelCategory === 'DIESEL' && (priceNum < 25 || priceNum > 180)) {
    reasons.push('OUTLIER_DIESEL_PRICE');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(obs.effectiveDate)) {
    reasons.push('INVALID_EFFECTIVE_DATE');
  } else {
    const [yy, mm, dd] = obs.effectiveDate.split('-').map(Number);
    const calCheck = new Date(Date.UTC(yy!, mm! - 1, dd!));
    if (calCheck.getUTCFullYear() !== yy || calCheck.getUTCMonth() + 1 !== mm || calCheck.getUTCDate() !== dd) {
      reasons.push('INVALID_CALENDAR_DATE');
    } else {
      const obsMs = calCheck.getTime();
      const nowMs = Date.parse(`${nowDateIso.slice(0, 10)}T00:00:00Z`);
      if (Number.isFinite(obsMs) && Number.isFinite(nowMs)) {
        const ageDays = (nowMs - obsMs) / 86_400_000;
        if (ageDays < 0) reasons.push('FUTURE_DATED_OBSERVATION');
        else if (ageDays > maxAgeDays) reasons.push('STALE_STATION_PRICE');
      }
    }
  }

  return { valid: reasons.length === 0, reasons };
}

export interface RefuelStopCandidateInput {
  station: FuelStationPriceObservation;
  distanceToStopKm: number | null;
  detourKm: number | null;
  detourTollCostTry: string | null;
  detourTimeMinutes: number | null;
}

export interface RankedRefuelStop {
  stationId: string;
  brand: string;
  priceTryPerLitre: string;
  status: 'NET_SAVINGS_VERIFIED' | 'RANGE_EXCEEDED' | 'NOT_WORTH_DETOUR' | 'INFORMATIONAL_ONLY' | 'REJECTED_INVALID';
  netSavingsTry: string | null;
  detourFuelCostTry: string | null;
  detourTollCostTry: string | null;
  detourTimeCostTry: string | null;
  reasons: string[];
}

export function rankVerifiedRefuelStops(params: {
  candidates: readonly RefuelStopCandidateInput[];
  baselinePriceTryPerLitre: string;
  litresPer100Km: number;
  tankCapacityLitres: number;
  remainingFuelLitres: number | null;
  driverCostPerHourTry: string | null;
  nowDateIso: string;
  maxAgeDays?: number;
}): RankedRefuelStop[] {
  const basePriceNum = Number(params.baselinePriceTryPerLitre);
  if (
    !Number.isFinite(basePriceNum) || basePriceNum <= 0
    || !Number.isFinite(params.litresPer100Km) || params.litresPer100Km <= 0
    || !Number.isFinite(params.tankCapacityLitres) || params.tankCapacityLitres <= 0
    || (params.remainingFuelLitres !== null && (!Number.isFinite(params.remainingFuelLitres) || params.remainingFuelLitres < 0 || params.remainingFuelLitres > params.tankCapacityLitres))
    || (params.driverCostPerHourTry !== null && (!Number.isFinite(Number(params.driverCostPerHourTry)) || Number(params.driverCostPerHourTry) < 0))
  ) {
    return params.candidates.map(cand => ({
      stationId: cand.station.stationId,
      brand: cand.station.brand,
      priceTryPerLitre: cand.station.pricePerUnit,
      status: 'REJECTED_INVALID' as const,
      netSavingsTry: null,
      detourFuelCostTry: null,
      detourTollCostTry: null,
      detourTimeCostTry: null,
      reasons: ['INVALID_VEHICLE_OR_BASELINE_FUEL_INPUT'],
    }));
  }
  const basePrice = decimal(params.baselinePriceTryPerLitre);
  const freeTank = params.remainingFuelLitres !== null
    ? Math.max(0, params.tankCapacityLitres - params.remainingFuelLitres)
    : null;
  const maxReachKm = params.remainingFuelLitres !== null && params.litresPer100Km > 0
    ? (params.remainingFuelLitres / params.litresPer100Km) * 100
    : null;

  const ranked = params.candidates.map((cand): RankedRefuelStop => {
    const val = validateStationFuelObservation(cand.station, params.nowDateIso, params.maxAgeDays);
    if (!val.valid) {
      return {
        stationId: cand.station.stationId,
        brand: cand.station.brand,
        priceTryPerLitre: cand.station.pricePerUnit,
        status: 'REJECTED_INVALID',
        netSavingsTry: null,
        detourFuelCostTry: null,
        detourTollCostTry: null,
        detourTimeCostTry: null,
        reasons: val.reasons,
      };
    }

    const stationPrice = decimal(cand.station.pricePerUnit);
    if (
      cand.distanceToStopKm === null
      || cand.detourKm === null
      || cand.detourTollCostTry === null
      || cand.detourTimeMinutes === null
      || params.driverCostPerHourTry === null
      || freeTank === null
      || maxReachKm === null
    ) {
      return {
        stationId: cand.station.stationId,
        brand: cand.station.brand,
        priceTryPerLitre: stationPrice.toFixed(2),
        status: 'INFORMATIONAL_ONLY',
        netSavingsTry: null,
        detourFuelCostTry: null,
        detourTollCostTry: cand.detourTollCostTry,
        detourTimeCostTry: null,
        reasons: ['INCOMPLETE_DETOUR_OR_TANK_INPUTS'],
      };
    }

    // SPRINT-FIX-04: Reject negative or non-finite detour distance, toll, or time costs explicitly!
    const invalidDetourReasons: string[] = [];
    if (cand.distanceToStopKm !== null && (!Number.isFinite(cand.distanceToStopKm) || cand.distanceToStopKm < 0)) {
      invalidDetourReasons.push('INVALID_NEGATIVE_OR_NONFINITE_DISTANCE_TO_STOP');
    }
    if (cand.detourKm !== null && (!Number.isFinite(cand.detourKm) || cand.detourKm < 0)) {
      invalidDetourReasons.push('INVALID_NEGATIVE_OR_NONFINITE_DETOUR_KM');
    }
    if (cand.detourTollCostTry !== null && (!Number.isFinite(Number(cand.detourTollCostTry)) || Number(cand.detourTollCostTry) < 0)) {
      invalidDetourReasons.push('INVALID_NEGATIVE_OR_NONFINITE_DETOUR_TOLL');
    }
    if (cand.detourTimeMinutes !== null && (!Number.isFinite(cand.detourTimeMinutes) || cand.detourTimeMinutes < 0)) {
      invalidDetourReasons.push('INVALID_NEGATIVE_OR_NONFINITE_DETOUR_MINUTES');
    }
    if (invalidDetourReasons.length > 0) {
      return {
        stationId: cand.station.stationId,
        brand: cand.station.brand,
        priceTryPerLitre: stationPrice.toFixed(2),
        status: 'REJECTED_INVALID',
        netSavingsTry: null,
        detourFuelCostTry: null,
        detourTollCostTry: null,
        detourTimeCostTry: null,
        reasons: invalidDetourReasons,
      };
    }

    const requiredKm = cand.distanceToStopKm + cand.detourKm;
    if (requiredKm > maxReachKm) {
      return {
        stationId: cand.station.stationId,
        brand: cand.station.brand,
        priceTryPerLitre: stationPrice.toFixed(2),
        status: 'RANGE_EXCEEDED',
        netSavingsTry: null,
        detourFuelCostTry: null,
        detourTollCostTry: cand.detourTollCostTry,
        detourTimeCostTry: null,
        reasons: ['STOP_BEYOND_REMAINING_RANGE'],
      };
    }

    if (freeTank <= 0) {
      return {
        stationId: cand.station.stationId,
        brand: cand.station.brand,
        priceTryPerLitre: stationPrice.toFixed(2),
        status: 'INFORMATIONAL_ONLY',
        netSavingsTry: null,
        detourFuelCostTry: null,
        detourTollCostTry: cand.detourTollCostTry,
        detourTimeCostTry: null,
        reasons: ['TANK_FULL_NO_FREE_CAPACITY'],
      };
    }

    const grossSavings = basePrice.sub(stationPrice).mul(freeTank);
    const detourLitres = decimal(cand.detourKm).mul(params.litresPer100Km).div(100);
    const detourFuelCost = detourLitres.mul(stationPrice);
    const detourTollCost = decimal(cand.detourTollCostTry);
    const detourTimeCost = decimal(cand.detourTimeMinutes).div(60).mul(params.driverCostPerHourTry);
    const netSavings = grossSavings.sub(detourFuelCost).sub(detourTollCost).sub(detourTimeCost);

    return {
      stationId: cand.station.stationId,
      brand: cand.station.brand,
      priceTryPerLitre: stationPrice.toFixed(2),
      status: netSavings.gt(0) ? 'NET_SAVINGS_VERIFIED' : 'NOT_WORTH_DETOUR',
      netSavingsTry: money(netSavings),
      detourFuelCostTry: money(detourFuelCost),
      detourTollCostTry: money(detourTollCost),
      detourTimeCostTry: money(detourTimeCost),
      reasons: netSavings.gt(0) ? [] : ['DETOUR_COSTS_EXCEED_PRICE_SAVINGS'],
    };
  });

  const rankOrder = {
    NET_SAVINGS_VERIFIED: 0,
    NOT_WORTH_DETOUR: 1,
    INFORMATIONAL_ONLY: 2,
    RANGE_EXCEEDED: 3,
    REJECTED_INVALID: 4,
  } as const;

  return ranked.sort((a, b) => {
    const o = rankOrder[a.status] - rankOrder[b.status];
    if (o !== 0) return o;
    if (a.netSavingsTry !== null && b.netSavingsTry !== null) {
      return decimal(b.netSavingsTry).cmp(decimal(a.netSavingsTry));
    }
    return 0;
  });
}

const VALID_TARIFF_DIRECTIONS = new Set([
  'BIDIRECTIONAL',
  'FORWARD',
  'REVERSE',
  'NORTHBOUND',
  'SOUTHBOUND',
  'EASTBOUND',
  'WESTBOUND',
]);

export interface TariffImportCandidate {
  corridorCode: string;
  corridorName: string;
  operatorCode: string;
  tariffVersion: string;
  entryPlaza: string;
  exitPlaza: string;
  direction: string;
  vehicleClass: number;
  amountTry: number;
  taxBasis: string;
  effectiveFrom: string | null;
  effectiveTo?: string | null;
  bridgeIncludedMode?: string;
  includedBridgeCode?: string | null;
  isUTurnPenalty?: boolean;
  isFullCorridor?: boolean;
  sourceDocument: string;
  sourceSha256: string;
}

export interface TariffExistingRecord extends TariffImportCandidate {
  id: string;
}

export interface TariffQuarantinedEntry<T extends TariffImportCandidate = TariffImportCandidate> {
  row: T;
  reason:
    | 'INVALID_AMOUNT'
    | 'INVALID_VEHICLE_CLASS'
    | 'INVALID_DIRECTION'
    | 'INVALID_EFFECTIVE_INTERVAL'
    | 'INVALID_SOURCE_DIGEST'
    | 'MISSING_TARIFF_VERSION'
    | 'INTRA_BATCH_CONFLICT'
    | 'SAME_VERSION_CONFLICT'
    | 'UNRESOLVED_SOURCE_PRICE_DELTA';
  detail: string;
}

export interface TariffSupersession {
  existingId: string;
  existingTariffVersion: string;
  newTariffVersion: string;
  newEffectiveTo: string;
  corridorCode: string;
  entryPlaza: string;
  exitPlaza: string;
  direction: string;
  vehicleClass: number;
}

export interface TariffReconciliationConflict {
  corridorCode: string;
  entryPlaza: string;
  exitPlaza: string;
  direction: string;
  vehicleClass: number;
  existingSource: string;
  existingTariffVersion: string;
  existingAmountTry: string;
  incomingSource: string;
  incomingTariffVersion: string;
  incomingAmountTry: string;
  deltaTry: string;
  effectiveDate: string | null;
}

function previousIsoDay(day: string): string {
  const dt = new Date(`${day}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}

function intervalsOverlap(
  aFrom: string | null,
  aTo: string | null | undefined,
  bFrom: string | null,
  bTo: string | null | undefined,
): boolean {
  const af = aFrom ?? '0001-01-01';
  const at = aTo ?? '9999-12-31';
  const bf = bFrom ?? '0001-01-01';
  const bt = bTo ?? '9999-12-31';
  return af <= bt && bf <= at;
}

function normCorridor(value: string): string {
  return value.trim().replace(/[\s\-_]+/g, '_').toUpperCase();
}

function directionsOverlap(a: string, b: string): boolean {
  const da = (a || 'BIDIRECTIONAL').trim().toUpperCase();
  const db = (b || 'BIDIRECTIONAL').trim().toUpperCase();
  return da === 'BIDIRECTIONAL' || db === 'BIDIRECTIONAL' || da === db;
}

function segmentSignature(r: Pick<TariffImportCandidate, 'corridorCode' | 'corridorName' | 'entryPlaza' | 'exitPlaza' | 'direction' | 'vehicleClass'>): string {
  return JSON.stringify([
    normCorridor(r.corridorCode || r.corridorName),
    normPlaza(r.entryPlaza),
    normPlaza(r.exitPlaza),
    (r.direction || 'BIDIRECTIONAL').trim().toUpperCase(),
    r.vehicleClass,
  ]);
}

function corridorPlazaClassKey(r: Pick<TariffImportCandidate, 'corridorCode' | 'corridorName' | 'entryPlaza' | 'exitPlaza' | 'vehicleClass'>): string {
  return JSON.stringify([
    normCorridor(r.corridorCode || r.corridorName),
    normPlaza(r.entryPlaza),
    normPlaza(r.exitPlaza),
    r.vehicleClass,
  ]);
}

/**
 * Pure RE-02 tariff import validator, conflict/supersession detector, and reconciliation guard.
 * - Never deletes prior versions: newer versions supersede open prior `effectiveTo` cleanly.
 * - Quarantines invalid rows, intra-batch conflicts, same-version drift, and unresolved cross-source deltas
 *   (e.g. Osmangazi TRY 995 vs TRY 1,170 on overlapping effective dates).
 */
export function reconcileAndValidateTariffImportBatch<T extends TariffImportCandidate>(params: {
  existing: readonly TariffExistingRecord[];
  incoming: readonly T[];
}): {
  toPublish: T[];
  toSupersede: TariffSupersession[];
  quarantined: TariffQuarantinedEntry<T>[];
  duplicatesSkipped: number;
  reconciliationConflicts: TariffReconciliationConflict[];
  canPublishAtomically: boolean;
} {
  const quarantined: TariffQuarantinedEntry<T>[] = [];
  const validRows: T[] = [];

  for (const row of params.incoming) {
    if (!Number.isFinite(row.amountTry) || row.amountTry <= 0) {
      quarantined.push({ row, reason: 'INVALID_AMOUNT', detail: `amountTry=${String(row.amountTry)}` });
      continue;
    }
    if (!Number.isInteger(row.vehicleClass) || row.vehicleClass < 1 || row.vehicleClass > 6) {
      quarantined.push({ row, reason: 'INVALID_VEHICLE_CLASS', detail: `vehicleClass=${String(row.vehicleClass)}` });
      continue;
    }
    const dir = (row.direction || 'BIDIRECTIONAL').trim().toUpperCase();
    if (!VALID_TARIFF_DIRECTIONS.has(dir)) {
      quarantined.push({ row, reason: 'INVALID_DIRECTION', detail: `direction=${dir}` });
      continue;
    }
    if (!row.tariffVersion || !row.tariffVersion.trim()) {
      quarantined.push({ row, reason: 'MISSING_TARIFF_VERSION', detail: 'Empty tariffVersion' });
      continue;
    }
    if (!/^[a-fA-F0-9]{64}$/.test(row.sourceSha256 || '')) {
      quarantined.push({ row, reason: 'INVALID_SOURCE_DIGEST', detail: 'Expected 64-hex SHA-256' });
      continue;
    }
    const effFromValid = row.effectiveFrom === null || validTariffDay(row.effectiveFrom);
    const effToValid = row.effectiveTo === null || row.effectiveTo === undefined || validTariffDay(row.effectiveTo);
    const rangeValid = !row.effectiveFrom || !row.effectiveTo || row.effectiveFrom <= row.effectiveTo;
    if (!effFromValid || !effToValid || !rangeValid) {
      quarantined.push({
        row,
        reason: 'INVALID_EFFECTIVE_INTERVAL',
        detail: `${row.effectiveFrom ?? 'null'}..${row.effectiveTo ?? 'null'}`,
      });
      continue;
    }
    validRows.push(row);
  }

  // Deterministic canonical sort guarantees order-independent results regardless of input permutation.
  validRows.sort((a, b) => {
    const keysA = [
      segmentSignature(a),
      a.effectiveFrom ?? '',
      a.effectiveTo ?? '9999-12-31',
      a.tariffVersion.trim(),
      a.operatorCode.trim().toUpperCase(),
      a.sourceDocument.trim(),
      a.sourceSha256.toLowerCase(),
      a.amountTry.toFixed(2),
    ];
    const keysB = [
      segmentSignature(b),
      b.effectiveFrom ?? '',
      b.effectiveTo ?? '9999-12-31',
      b.tariffVersion.trim(),
      b.operatorCode.trim().toUpperCase(),
      b.sourceDocument.trim(),
      b.sourceSha256.toLowerCase(),
      b.amountTry.toFixed(2),
    ];
    for (let i = 0; i < keysA.length; i++) {
      const cmp = keysA[i]!.localeCompare(keysB[i]!);
      if (cmp !== 0) return cmp;
    }
    return 0;
  });

  const semanticIdentity = (r: TariffImportCandidate): string =>
    JSON.stringify([
      r.amountTry.toFixed(2),
      (r.taxBasis || 'INCLUSIVE').trim().toUpperCase(),
      (r.direction || 'BIDIRECTIONAL').trim().toUpperCase(),
      r.effectiveFrom ?? '',
      r.effectiveTo ?? '',
      (r.bridgeIncludedMode || 'STANDALONE').trim().toUpperCase(),
      r.includedBridgeCode ?? null,
      Boolean(r.isUTurnPenalty),
      Boolean(r.isFullCorridor),
      r.operatorCode.trim().toUpperCase(),
      r.sourceDocument.trim(),
      r.sourceSha256.toLowerCase(),
    ]);

  // Group valid rows by segment + tariffVersion to catch intra-batch same-version conflicts & exact duplicates
  const batchByVersionKey = new Map<string, T[]>();
  for (const row of validRows) {
    const vKey = `${segmentSignature(row)}|${row.tariffVersion.trim()}`;
    const list = batchByVersionKey.get(vKey) ?? [];
    list.push(row);
    batchByVersionKey.set(vKey, list);
  }

  const dedupedBatch: T[] = [];
  let duplicatesSkipped = 0;

  for (const [, group] of batchByVersionKey) {
    const identities = new Set(group.map(semanticIdentity));
    if (identities.size > 1) {
      for (const row of group) {
        quarantined.push({
          row,
          reason: 'INTRA_BATCH_CONFLICT',
          detail: `Conflicting semantic fields in batch for version ${row.tariffVersion}`,
        });
      }
      continue;
    }
    const seenExact = new Set<string>();
    for (const row of group) {
      const exactKey = semanticIdentity(row);
      if (seenExact.has(exactKey)) {
        duplicatesSkipped++;
        continue;
      }
      seenExact.add(exactKey);
      dedupedBatch.push({ ...row });
    }
  }

  // Reconcile overlapping DIFFERENT versions WITHIN the incoming batch (RE-AUD-01/12/16).
  // Phase 1: detect ALL conflicts across ALL pairs (including directional overlap & corridor aliases) BEFORE any supersession.
  const reconciliationConflicts: TariffReconciliationConflict[] = [];
  const intraBatchBySeg = new Map<string, T[]>();
  for (const row of dedupedBatch) {
    const key = corridorPlazaClassKey(row);
    const list = intraBatchBySeg.get(key) ?? [];
    list.push(row);
    intraBatchBySeg.set(key, list);
  }
  const intraQuarantined = new Set<T>();
  const conflictKeys = new Set<string>();
  const quarantinedReasonMap = new Map<T, string>();

  for (const [, segRows] of intraBatchBySeg) {
    const pendingSupersedePairs: Array<{ older: T; newer: T }> = [];
    for (let i = 0; i < segRows.length; i++) {
      for (let j = i + 1; j < segRows.length; j++) {
        const a = segRows[i]!;
        const b = segRows[j]!;
        if (!directionsOverlap(a.direction, b.direction)) continue;
        if (!intervalsOverlap(a.effectiveFrom, a.effectiveTo, b.effectiveFrom, b.effectiveTo)) continue;
        const sameOperatorAndDoc =
          a.operatorCode.trim().toUpperCase() === b.operatorCode.trim().toUpperCase()
          && a.sourceDocument.trim() === b.sourceDocument.trim()
          && (a.direction || 'BIDIRECTIONAL').trim().toUpperCase() === (b.direction || 'BIDIRECTIONAL').trim().toUpperCase();
        const aStrictBeforeB = Boolean(a.effectiveFrom && b.effectiveFrom && b.effectiveFrom > a.effectiveFrom);
        const bStrictBeforeA = Boolean(a.effectiveFrom && b.effectiveFrom && a.effectiveFrom > b.effectiveFrom);
        if (sameOperatorAndDoc && aStrictBeforeB && (a.effectiveTo === null || a.effectiveTo === undefined)) {
          pendingSupersedePairs.push({ older: a, newer: b });
          continue;
        }
        if (sameOperatorAndDoc && bStrictBeforeA && (b.effectiveTo === null || b.effectiveTo === undefined)) {
          pendingSupersedePairs.push({ older: b, newer: a });
          continue;
        }
        if (semanticIdentity(a) !== semanticIdentity(b)) {
          intraQuarantined.add(a);
          intraQuarantined.add(b);
          const pairDetail = `Overlapping incoming versions ${a.tariffVersion}(${a.amountTry.toFixed(2)}) vs ${b.tariffVersion}(${b.amountTry.toFixed(2)})`;
          if (!quarantinedReasonMap.has(a)) quarantinedReasonMap.set(a, pairDetail);
          if (!quarantinedReasonMap.has(b)) quarantinedReasonMap.set(b, pairDetail);
          const ck = JSON.stringify([segmentSignature(a), a.tariffVersion, b.tariffVersion, a.amountTry.toFixed(2), b.amountTry.toFixed(2)]);
          if (!conflictKeys.has(ck)) {
            conflictKeys.add(ck);
            const delta = decimal(b.amountTry.toFixed(2)).sub(decimal(a.amountTry.toFixed(2)));
            reconciliationConflicts.push({
              corridorCode: a.corridorCode,
              entryPlaza: a.entryPlaza,
              exitPlaza: a.exitPlaza,
              direction: a.direction,
              vehicleClass: a.vehicleClass,
              existingSource: a.sourceDocument,
              existingTariffVersion: a.tariffVersion,
              existingAmountTry: a.amountTry.toFixed(2),
              incomingSource: b.sourceDocument,
              incomingTariffVersion: b.tariffVersion,
              incomingAmountTry: b.amountTry.toFixed(2),
              deltaTry: money(delta),
              effectiveDate: b.effectiveFrom ?? a.effectiveFrom ?? null,
            });
          }
        }
      }
    }

    // Phase 2: apply supersession ONLY to rows NOT involved in any conflict, keeping tightest valid closing date.
    for (const { older, newer } of pendingSupersedePairs) {
      if (intraQuarantined.has(older) || intraQuarantined.has(newer)) continue;
      const closedTo = previousIsoDay(newer.effectiveFrom!);
      if (older.effectiveFrom && closedTo < older.effectiveFrom) continue;
      if (!older.effectiveTo || closedTo < older.effectiveTo) {
        older.effectiveTo = closedTo;
      }
    }
  }

  for (const row of intraQuarantined) {
    quarantined.push({
      row,
      reason: 'INTRA_BATCH_CONFLICT',
      detail: quarantinedReasonMap.get(row) ?? `Overlapping version conflict for ${row.tariffVersion}`,
    });
  }
  const cleanBatch = dedupedBatch.filter(r => !intraQuarantined.has(r));

  // Index existing rows deterministically by corridor/plaza/class (so BIDIRECTIONAL vs directional overlaps match)
  const existingBySeg = new Map<string, TariffExistingRecord[]>();
  for (const ex of params.existing) {
    const key = corridorPlazaClassKey(ex);
    const list = existingBySeg.get(key) ?? [];
    list.push(ex);
    existingBySeg.set(key, list);
  }
  for (const [, list] of existingBySeg) {
    list.sort((a, b) =>
      (a.effectiveFrom ?? '').localeCompare(b.effectiveFrom ?? '')
      || a.tariffVersion.localeCompare(b.tariffVersion)
      || a.id.localeCompare(b.id),
    );
  }

  const toPublish: T[] = [];
  const toSupersede: TariffSupersession[] = [];
  const supersededIds = new Set<string>();

  for (const row of cleanBatch) {
    const key = corridorPlazaClassKey(row);
    const matches = (existingBySeg.get(key) ?? []).filter(m => directionsOverlap(m.direction, row.direction));

    const sameVersion = matches.filter(m => m.tariffVersion.trim() === row.tariffVersion.trim());
    if (sameVersion.length > 0) {
      const existingIdent = semanticIdentity(sameVersion[0]!);
      const incomingIdent = semanticIdentity(row);
      if (existingIdent === incomingIdent) {
        duplicatesSkipped++;
      } else {
        quarantined.push({
          row,
          reason: 'SAME_VERSION_CONFLICT',
          detail: `Existing ${row.tariffVersion} semantic metadata/rate differs from incoming row`,
        });
      }
      continue;
    }

    // Check cross-version overlap / supersession / semantic conflict (incl. equal price, tax, inclusion, direction)
    let blocked = false;
    const rowPendingSupersessions: TariffSupersession[] = [];
    for (const ex of matches) {
      if (!intervalsOverlap(ex.effectiveFrom, ex.effectiveTo, row.effectiveFrom, row.effectiveTo)) {
        continue;
      }
      const semanticChanged = semanticIdentity(ex) !== semanticIdentity(row);
      const isStrictNewerVersion =
        Boolean(ex.effectiveFrom && row.effectiveFrom && row.effectiveFrom > ex.effectiveFrom)
        && ex.operatorCode.trim().toUpperCase() === row.operatorCode.trim().toUpperCase()
        && ex.sourceDocument.trim() === row.sourceDocument.trim()
        && (ex.direction || 'BIDIRECTIONAL').trim().toUpperCase() === (row.direction || 'BIDIRECTIONAL').trim().toUpperCase();

      if (isStrictNewerVersion && (ex.effectiveTo === null || ex.effectiveTo === undefined)) {
        const closedTo = previousIsoDay(row.effectiveFrom!);
        if (ex.effectiveFrom && closedTo >= ex.effectiveFrom && !supersededIds.has(ex.id)) {
          rowPendingSupersessions.push({
            existingId: ex.id,
            existingTariffVersion: ex.tariffVersion,
            newTariffVersion: row.tariffVersion,
            newEffectiveTo: closedTo,
            corridorCode: row.corridorCode,
            entryPlaza: row.entryPlaza,
            exitPlaza: row.exitPlaza,
            direction: row.direction,
            vehicleClass: row.vehicleClass,
          });
        }
      } else if (semanticChanged) {
        const delta = decimal(row.amountTry.toFixed(2)).sub(decimal(ex.amountTry.toFixed(2)));
        reconciliationConflicts.push({
          corridorCode: row.corridorCode,
          entryPlaza: row.entryPlaza,
          exitPlaza: row.exitPlaza,
          direction: row.direction,
          vehicleClass: row.vehicleClass,
          existingSource: ex.sourceDocument,
          existingTariffVersion: ex.tariffVersion,
          existingAmountTry: ex.amountTry.toFixed(2),
          incomingSource: row.sourceDocument,
          incomingTariffVersion: row.tariffVersion,
          incomingAmountTry: row.amountTry.toFixed(2),
          deltaTry: money(delta),
          effectiveDate: row.effectiveFrom ?? ex.effectiveFrom ?? null,
        });
        quarantined.push({
          row,
          reason: 'UNRESOLVED_SOURCE_PRICE_DELTA',
          detail: `${ex.sourceDocument}(${ex.amountTry.toFixed(2)}) vs ${row.sourceDocument}(${row.amountTry.toFixed(2)})`,
        });
        blocked = true;
        break;
      }
    }

    if (blocked) continue;

    for (const sup of rowPendingSupersessions) {
      supersededIds.add(sup.existingId);
      toSupersede.push(sup);
    }
    toPublish.push(row);
  }

  return {
    toPublish,
    toSupersede,
    quarantined,
    duplicatesSkipped,
    reconciliationConflicts,
    canPublishAtomically: true,
  };
}
