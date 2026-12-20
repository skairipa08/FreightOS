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
  corridorCode: string;
  entryPlaza: string;
  exitPlaza: string;
  direction?: string;
  crossingAtIso: string;
  isBridgeOnly?: boolean;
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
  if (params.isMotorcycle) return 6;
  const axles = params.totalAxleCount;
  if (axles === null || axles === undefined || !Number.isInteger(axles) || axles <= 0) {
    return null;
  }
  if (axles === 1) return 6;
  if (axles === 2) {
    const wb = params.wheelbaseMm;
    if (wb === null || wb === undefined || wb <= 0) return null;
    return wb < 3200 ? 1 : 2;
  }
  if (axles === 3) return 3;
  if (axles === 4 || axles === 5) return 4;
  return 5;
}

function normPlaza(value: string): string {
  return value.trim().replace(/\s*-\s*/g, '-').replace(/\s+/g, ' ').toUpperCase();
}

function isEffectiveOn(row: KgmTariffMatrixRow, dateIso: string): boolean {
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

  for (const passage of passages) {
    const crossingDate = passage.crossingAtIso.slice(0, 10);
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
      // Reverse lookup only for symmetric BIDIRECTIONAL public KGM triangular matrices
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
      unresolvedPassages.push(`${passage.corridorCode}:${passage.entryPlaza}->${passage.exitPlaza}`);
      continue;
    }

    if (passage.isBridgeOnly) {
      resolvedBridges.push({ passage, row: matched });
    } else {
      resolvedMotorways.push({ passage, row: matched });
    }
  }

  // Deduplicate bridges already INCLUDED inside a resolved motorway entry/exit row
  // (e.g., 1915 Canakkale inside Malkara-Canakkale, YSS inside Kuzey Cevre, Osmangazi inside Izmir->Istanbul O-5).
  const includedBridgeCodes = new Set<string>();
  for (const { row } of resolvedMotorways) {
    if (row.bridgeIncludedMode === 'INCLUDED' && row.includedBridgeCode) {
      includedBridgeCodes.add(row.includedBridgeCode);
    }
  }

  const deduplicatedBridgeCodes: string[] = [];
  const activeItems: Array<{ passage: KgmCorridorPassage; row: KgmTariffMatrixRow; isBridge: boolean }> = [];

  for (const item of resolvedMotorways) {
    activeItems.push({ ...item, isBridge: false });
  }
  for (const item of resolvedBridges) {
    if (includedBridgeCodes.has(item.passage.corridorCode)) {
      deduplicatedBridgeCodes.push(item.passage.corridorCode);
      continue;
    }
    activeItems.push({ ...item, isBridge: true });
  }

  const events: TollChargeEvent[] = [];
  let knownTry = decimal(0);

  for (const { passage, row, isBridge } of activeItems) {
    const amountStr = row.amountTry.toFixed(2);
    knownTry = knownTry.add(amountStr);
    const conv = convert(decimal(amountStr), 'TRY', targetCurrency, day, exchange);
    const normalizedAmount = conv ? money(conv.value) : null;
    const key = `${row.corridorCode}:${row.entryPlaza}:${row.exitPlaza}:${row.vehicleClass}:${row.tariffVersion}:${passage.crossingAtIso}`;
    events.push({
      chargeEventId: key,
      chargeKey: `${row.corridorCode}:${row.entryPlaza}:${row.exitPlaza}:${row.vehicleClass}:${row.tariffVersion}`,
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
      source: `KGM_2026_PDF:${row.sourceDocument}#${row.sourceSha256.slice(0, 12)}`,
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
  priceTry: string;
  effectiveDate: string;
  freshness: 'LIVE' | 'FRESH' | 'STALE' | 'PARTIAL' | 'DEGRADED' | 'UNAVAILABLE' | 'BLOCKED_LICENSE' | 'BLOCKED_CREDENTIALS' | 'DEMO_ONLY';
  isAuthorizedCommercial: boolean;
}

export interface RouteFuelEstimateResult {
  coverageStatus: 'VERIFIED_PROVINCE' | 'NATIONAL_FALLBACK' | 'PARTIAL' | 'UNAVAILABLE';
  fuelCategory: 'DIESEL' | 'GASOLINE_95' | 'LPG_AUTOGAS';
  totalLitres: string | null;
  totalLitresExact: string | null;
  roundingNote: string | null;
  selectedPriceTryPerLitre: string | null;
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
  } | null;
  recommendedRefuelStop: {
    provincePlateCode: number | null;
    provinceName: string | null;
    districtName: string | null;
    priceTryPerLitre: string;
    savingsVsStartTryPerLitre: string;
    estimatedTankSavingsTry: string | null;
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
 * NEVER fabricates station-level prices and NEVER substitutes zero for missing diesel data.
 */
export function estimateRouteFuelAndRefueling(params: {
  fuelCategory: 'DIESEL' | 'GASOLINE_95' | 'LPG_AUTOGAS';
  corridorProvincePlates: readonly number[];
  distanceKm: number;
  litresPer100Km: number | null;
  tankRefuelLitres?: number | null;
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

  // Strictly filter out stale, degraded, demo-only, or unauthorized prices
  const usable = prices.filter(
    p =>
      p.fuelCategory === fuelCategory
      && (p.freshness === 'LIVE' || p.freshness === 'FRESH')
      && (allowNonCommercial || p.isAuthorizedCommercial)
      && Number(p.priceTry) > 0,
  );

  const provinceMatches = corridorProvincePlates
    .flatMap(plate => usable.filter(p => p.provincePlateCode === plate && p.granularity !== 'NATIONAL'))
    .sort((a, b) => Number(a.priceTry) - Number(b.priceTry));

  const nationalMatches = usable
    .filter(p => p.granularity === 'NATIONAL' || p.provincePlateCode === 0 || p.provincePlateCode === null)
    .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate));

  if (provinceMatches.length === 0 && nationalMatches.length === 0) {
    missing.push(`FUEL_PRICE_${fuelCategory}_UNAVAILABLE`);
    return {
      coverageStatus: 'UNAVAILABLE',
      fuelCategory,
      totalLitres: litresPer100Km && distanceKm > 0 ? decimal(distanceKm).mul(litresPer100Km).div(100).toFixed(2) : null,
      totalLitresExact: litresPer100Km && distanceKm > 0 ? decimal(distanceKm).mul(litresPer100Km).div(100).toFixed(6) : null,
      roundingNote: 'UNROUNDED_DECIMAL_USED_FOR_MONETARY_CALCULATION',
      selectedPriceTryPerLitre: null,
      estimatedCostTry: null,
      normalizedCost: null,
      normalizedCurrency: targetCurrency,
      selectedSource: null,
      recommendedRefuelStop: null,
      missingComponents: missing,
    };
  }

  const startPlate = corridorProvincePlates[0];
  const startPrice = startPlate !== undefined
    ? provinceMatches.find(p => p.provincePlateCode === startPlate)
    : undefined;

  const chosen = startPrice ?? provinceMatches[0] ?? nationalMatches[0]!;
  const coverageStatus: RouteFuelEstimateResult['coverageStatus'] =
    provinceMatches.length > 0
      ? (provinceMatches.some(p => p.provincePlateCode === startPlate) || corridorProvincePlates.length <= 1
          ? 'VERIFIED_PROVINCE'
          : 'PARTIAL')
      : 'NATIONAL_FALLBACK';

  if (coverageStatus === 'NATIONAL_FALLBACK') {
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
  if (provinceMatches.length > 0) {
    const cheapest = provinceMatches[0]!;
    const baseline = startPrice ?? chosen;
    const diffDec = decimal(baseline.priceTry).sub(cheapest.priceTry);
    const estTankSavings =
      tankRefuelLitres !== null && tankRefuelLitres > 0 && diffDec.gt(0)
        ? money(diffDec.mul(tankRefuelLitres))
        : null;
    recommendedRefuelStop = {
      provincePlateCode: cheapest.provincePlateCode,
      provinceName: cheapest.provinceName,
      districtName: cheapest.districtName ?? null,
      priceTryPerLitre: decimal(cheapest.priceTry).toFixed(2),
      savingsVsStartTryPerLitre: diffDec.gt(0) ? diffDec.toFixed(2) : '0.00',
      estimatedTankSavingsTry: estTankSavings,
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
    totalLitres: totalLitresDec ? totalLitresDec.toFixed(2) : null,
    totalLitresExact: totalLitresDec ? totalLitresDec.toFixed(6) : null,
    roundingNote: 'COST_COMPUTED_FROM_EXACT_UNROUNDED_LITRES_DISPLAY_ROUNDED_2DP',
    selectedPriceTryPerLitre: decimal(chosen.priceTry).toFixed(2),
    estimatedCostTry: estimatedCostTryDec ? money(estimatedCostTryDec) : null,
    normalizedCost,
    normalizedCurrency: targetCurrency,
    selectedSource: {
      provider: chosen.provider,
      effectiveDate: chosen.effectiveDate,
      granularity: chosen.granularity,
      provincePlateCode: chosen.provincePlateCode,
      provinceName: chosen.provinceName,
      freshness: chosen.freshness,
    },
    recommendedRefuelStop,
    missingComponents: missing,
  };
}
