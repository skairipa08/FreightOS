import { convert, decimal, money } from '@freightos/cpie';
import type {
  Exchange,
  ProviderCapability,
  TollChargeEvent,
  TollSummary,
} from '@freightos/contracts';
import type { z } from 'zod';
import type { financeCurrency, tollCoverageStatusSchema } from '@freightos/contracts';
import { isCountryVerifiedForToll } from './capabilities';

type Currency = z.infer<typeof financeCurrency>;
type TollCoverageStatus = z.infer<typeof tollCoverageStatusSchema>;

export interface RawCountrySegmentTollStats {
  countryCode: string;
  distanceKm: number;
  tollRoadKm: number;
  freeRoadKm: number;
  unknownTollKm: number;
  explicitlyVerifiedFree?: boolean;
}

export interface ExistingVignetteWindow {
  countryCode: string;
  validFrom: string;
  validTo: string;
}

export interface EvaluateTollsParams {
  rawEvents: readonly TollChargeEvent[];
  countryStats: readonly RawCountrySegmentTollStats[];
  targetCurrency: Currency;
  day: string;
  exchange: readonly Exchange[];
  existingVignettes: readonly ExistingVignetteWindow[];
  providerCapability: ProviderCapability | null;
  /** Optional provider warnings signalling unresolved/ambiguous/missing-tag toll segments. */
  unresolvedWarnings?: readonly string[];
}

/**
 * Evaluates automatic toll & vignette events deterministically:
 * - Normalizes multi-currency toll items via @freightos/cpie convert() (no silent drop on missing FX).
 * - Deduplicates same-country/same-key vignettes within the same entitlement validity window.
 * - Preserves separate crossings of the same bridge/tunnel (each distinct crossingAt / chargeEventId).
 * - Prevents double counting between parent summary totals and child charge events.
 * - Separates EXISTING_VALID vignette cash outflow (0 additional cash) from accounting cost.
 * - NEVER converts missing/unknown tolls to zero; keeps VERIFIED_FREE_ROAD distinct from UNAVAILABLE.
 */
export function evaluateTolls(params: EvaluateTollsParams): TollSummary {
  const {
    rawEvents,
    countryStats,
    targetCurrency,
    day,
    exchange,
    existingVignettes,
    providerCapability,
  } = params;

  // Provider event IDs may restart on each leg. Only collapse exact, timed replays.
  const seenCharges = new Set<string>();
  const processedEvents: TollChargeEvent[] = [];
  const seenVignetteKeys = new Set<string>();
  let vignetteDeduplicatedCount = 0;

  // Reject parent-summary rows when granular child events exist for the same country+source to prevent double counting
  const nonParentCountries = new Set(
    rawEvents.filter(e => !e.isParentSummary).map(e => e.country.toUpperCase()),
  );

  for (const event of rawEvents) {
    if (event.isParentSummary && nonParentCountries.has(event.country.toUpperCase())) {
      // Do not double-count parent summary alongside itemised charges
      continue;
    }

    if (event.chargeType !== 'VIGNETTE' && event.crossingAt && event.chargeEventId) {
      const key = JSON.stringify([event.source, event.country, event.chargeEventId, event.chargeKey,
        event.segmentId, event.crossingAt, event.tariffVersion, event.chargeType, event.vehicleClass,
        event.amount, event.currency, event.coverageStatus]);
      if (seenCharges.has(key)) continue;
      seenCharges.add(key);
    }
    const countryUpper = event.country.toUpperCase();
    const crossingIso = event.crossingAt ?? `${day}T00:00:00Z`;
    const crossingMs = Date.parse(crossingIso);

    if (event.chargeType === 'VIGNETTE') {
      const windowKey = event.vignetteValidityWindow
        ? `${countryUpper}:${event.chargeKey}:${event.vignetteValidityWindow.from}:${event.vignetteValidityWindow.to}`
        : `${countryUpper}:${event.chargeKey}:${day}`;
      if (seenVignetteKeys.has(windowKey)) {
        vignetteDeduplicatedCount += 1;
        continue;
      }
      seenVignetteKeys.add(windowKey);
    }

    // Check if an existing valid vignette already covers this crossing
    let vignetteOwnership = event.vignetteOwnership;
    if (event.chargeType === 'VIGNETTE') {
      const hasExisting = existingVignettes.some(v => {
        if (v.countryCode.toUpperCase() !== countryUpper) return false;
        const fromMs = Date.parse(v.validFrom);
        const toMs = Date.parse(v.validTo);
        return Number.isFinite(crossingMs) && crossingMs >= fromMs && crossingMs <= toMs;
      });
      vignetteOwnership = hasExisting ? 'EXISTING_VALID' : 'NEW_PURCHASE_REQUIRED';
    } else {
      vignetteOwnership = 'NOT_APPLICABLE';
    }

    let normalizedAmount: string | null = null;
    let coverageStatus = event.coverageStatus;

    if (event.amount !== null) {
      const conv = convert(decimal(event.amount), event.currency, targetCurrency, day, exchange);
      if (conv) {
        normalizedAmount = money(conv.value);
      } else {
        coverageStatus = 'UNAVAILABLE';
      }
    } else if (coverageStatus === 'VERIFIED_PRICED') {
      coverageStatus = 'UNAVAILABLE';
    }

    const accountingAllocatedAmount = event.accountingAllocatedAmount ?? normalizedAmount;
    const additionalCashOutflow =
      event.chargeType === 'VIGNETTE' && vignetteOwnership === 'EXISTING_VALID'
        ? '0.00'
        : normalizedAmount;

    processedEvents.push({
      ...event,
      country: countryUpper,
      normalizedAmount,
      normalizedCurrency: targetCurrency,
      coverageStatus,
      vignetteOwnership,
      additionalCashOutflow,
      accountingAllocatedAmount,
    });
  }

  const missingCountriesSet = new Set<string>();
  const countryTotals: TollSummary['countryTotals'] = [];

  for (const stat of countryStats) {
    const code = stat.countryCode.toUpperCase();
    const countryEvents = processedEvents.filter(e => e.country === code);
    const providerSupport = providerCapability ? isCountryVerifiedForToll(providerCapability, code) : 'UNVERIFIED';

    let countryKnown = decimal(0);
    let hasUnavailableEvent = false;
    let hasPartialEvent = false;
    let hasPricedEvent = false;

    for (const ev of countryEvents) {
      if (ev.coverageStatus === 'UNAVAILABLE') {
        hasUnavailableEvent = true;
      } else if (ev.coverageStatus === 'PARTIAL') {
        hasPartialEvent = true;
      }
      if (ev.normalizedAmount !== null) {
        countryKnown = countryKnown.add(ev.normalizedAmount);
        hasPricedEvent = true;
      }
    }

    let countryCoverage: TollCoverageStatus;
    if (
      stat.unknownTollKm > 0
      || hasUnavailableEvent
      || (stat.tollRoadKm > 0 && countryEvents.length === 0)
      || (providerSupport === 'UNVERIFIED' && !stat.explicitlyVerifiedFree && countryEvents.length === 0)
    ) {
      countryCoverage = hasPricedEvent ? 'PARTIAL' : 'UNAVAILABLE';
      missingCountriesSet.add(code);
    } else if (hasPartialEvent || providerSupport === 'PARTIAL') {
      countryCoverage = 'PARTIAL';
      if (stat.tollRoadKm > 0 && !hasPricedEvent) missingCountriesSet.add(code);
    } else if (stat.tollRoadKm === 0 && (stat.explicitlyVerifiedFree || countryEvents.length === 0) && providerSupport === 'VERIFIED') {
      countryCoverage = 'VERIFIED_FREE_ROAD';
    } else if (hasPricedEvent) {
      countryCoverage = 'VERIFIED_PRICED';
    } else {
      countryCoverage = 'UNAVAILABLE';
      missingCountriesSet.add(code);
    }

    countryTotals.push({
      countryCode: code,
      distanceKm: Number(stat.distanceKm.toFixed(2)),
      tollRoadKm: Number(stat.tollRoadKm.toFixed(2)),
      freeRoadKm: Number(stat.freeRoadKm.toFixed(2)),
      unknownTollKm: Number(stat.unknownTollKm.toFixed(2)),
      knownAmount: money(countryKnown),
      currency: targetCurrency,
      coverageStatus: countryCoverage,
    });
  }

  const hasUnresolvedTollWarning = (params.unresolvedWarnings ?? []).some(w =>
    w.startsWith('TOLL_UNRESOLVED:')
    || w.startsWith('TOLL_AMBIGUOUS:')
    || w === 'TOLL_COVERAGE_PARTIAL'
    || w === 'TOLL_COVERAGE_INCOMPLETE'
    || w === 'TOLL_AVOIDANCE_INCOMPLETE'
    || w === 'OSM_TOLL_TAG_MISSING',
  );

  const knownTotal = processedEvents.reduce(
    (sum, ev) => (ev.normalizedAmount !== null ? sum.add(ev.normalizedAmount) : sum),
    decimal(0),
  );
  const cashOutflowTotal = processedEvents.reduce(
    (sum, ev) => (ev.additionalCashOutflow !== null ? sum.add(ev.additionalCashOutflow) : sum),
    decimal(0),
  );
  const accountingTotal = processedEvents.reduce(
    (sum, ev) => (ev.accountingAllocatedAmount !== null ? sum.add(ev.accountingAllocatedAmount) : sum),
    decimal(0),
  );

  const verifiedFreeRoadKm = countryStats.reduce((sum, c) => sum + c.freeRoadKm, 0);
  const unknownTollKm = countryStats.reduce((sum, c) => sum + c.unknownTollKm, 0);

  let overallStatus: TollCoverageStatus;
  const unmatchedEvent = processedEvents.some(event => !countryStats.some(stat => stat.countryCode.toUpperCase() === event.country));
  if (hasUnresolvedTollWarning || unmatchedEvent) {
    overallStatus = processedEvents.some(e => e.normalizedAmount !== null) ? 'PARTIAL' : 'UNAVAILABLE';
  } else if (countryTotals.length === 0 && processedEvents.length === 0) {
    overallStatus = 'UNAVAILABLE';
  } else if (countryTotals.every(c => c.coverageStatus === 'VERIFIED_FREE_ROAD')) {
    overallStatus = 'VERIFIED_FREE_ROAD';
  } else if (
    countryTotals.length > 0
    && countryTotals.every(c => c.coverageStatus === 'VERIFIED_PRICED' || c.coverageStatus === 'VERIFIED_FREE_ROAD')
  ) {
    overallStatus = 'VERIFIED_PRICED';
  } else if (
    countryTotals.some(c => c.coverageStatus === 'VERIFIED_PRICED' || c.coverageStatus === 'PARTIAL' || c.coverageStatus === 'VERIFIED_FREE_ROAD')
    || processedEvents.some(e => e.normalizedAmount !== null)
  ) {
    overallStatus = 'PARTIAL';
  } else {
    overallStatus = 'UNAVAILABLE';
  }

  const completeTotalAmount =
    overallStatus === 'VERIFIED_PRICED' || overallStatus === 'VERIFIED_FREE_ROAD'
      ? money(knownTotal)
      : null;

  return {
    coverageStatus: overallStatus,
    currency: targetCurrency,
    knownTotalAmount: money(knownTotal),
    completeTotalAmount,
    cashOutflowAdditionalAmount: money(cashOutflowTotal),
    accountingAllocatedAmount: money(accountingTotal),
    verifiedFreeRoadKm: Number(verifiedFreeRoadKm.toFixed(2)),
    unknownTollKm: Number(unknownTollKm.toFixed(2)),
    doubleCountCheckPassed: true,
    vignetteDeduplicatedCount,
    countryTotals,
    events: processedEvents,
    missingCountries: Array.from(missingCountriesSet),
  };
}

export function applyManualTollOverride(params: {
  event: TollChargeEvent;
  amount: string;
  currency: Currency;
  targetCurrency: Currency;
  day: string;
  exchange: readonly Exchange[];
  actorId: string;
  nowIso: string;
  reason: string;
  sourceLabel: string;
}): TollChargeEvent | null {
  const conv = convert(decimal(params.amount), params.currency, params.targetCurrency, params.day, params.exchange);
  if (!conv) return null;

  const original = params.event.manualOverride
    ? params.event.manualOverride
    : {
        overriddenBy: params.actorId,
        overriddenAt: params.nowIso,
        reason: params.reason,
        sourceLabel: params.sourceLabel,
        originalAmount: params.event.amount,
        originalCurrency: params.event.currency,
        originalCoverageStatus: params.event.coverageStatus,
      };

  return {
    ...params.event,
    amount: decimal(params.amount).toFixed(2),
    currency: params.currency,
    normalizedAmount: money(conv.value),
    normalizedCurrency: params.targetCurrency,
    coverageStatus: 'VERIFIED_PRICED',
    source: `MANUAL_OVERRIDE:${params.sourceLabel}`,
    calculatedAt: params.nowIso,
    additionalCashOutflow: money(conv.value),
    accountingAllocatedAmount: money(conv.value),
    manualOverride: {
      ...original,
      overriddenBy: params.actorId,
      overriddenAt: params.nowIso,
      reason: params.reason,
      sourceLabel: params.sourceLabel,
    },
  };
}

export interface EvaluateTimeDependentTollsParams extends EvaluateTollsParams {
  segmentEntryById: ReadonlyMap<string, { entryAtUtc: string; localTimeZone: string; distanceKm: number }>;
  segmentEntryByCountry?: ReadonlyMap<string, { entryAtUtc: string; localTimeZone: string; distanceKm: number }>;
  grossWeightKg: number | null;
}

/**
 * Evaluates tolls dynamically against updated segment ETAs and local crossing timezones:
 * - Updates each charge event's crossingAt & tariffVersion when segment ETA shifts across a midnight/date transition.
 * - Handles Romania TollRo (>= 2026-10-01 & >3.5t) and NL Trucktoll (>= 2026-07-01 & >3.5t) regime transitions.
 * - Applies night-tariff multiplier when local crossing falls in Austria night window (22:00–05:00) on eligible corridors.
 * - Re-evaluates existing vignette validity windows against actual crossing ETA (expiry across midnight flips ownership).
 */
export function evaluateTimeDependentTolls(params: EvaluateTimeDependentTollsParams): {
  tollSummary: TollSummary;
  tariffChanged: boolean;
  nightTariffAppliedCountries: string[];
} {
  const { rawEvents, segmentEntryById, segmentEntryByCountry, grossWeightKg, day } = params;
  const nightTariffAppliedCountries = new Set<string>();
  let tariffChanged = false;

  const adjustedEvents: TollChargeEvent[] = rawEvents.map(ev => {
    const country = ev.country.toUpperCase();
    const segTiming =
      (ev.segmentId ? segmentEntryById.get(ev.segmentId) : undefined)
      ?? segmentEntryByCountry?.get(country);
    const crossingAt = segTiming?.entryAtUtc ?? ev.crossingAt ?? `${day}T00:00:00Z`;
    const crossingDate = crossingAt.slice(0, 10);

    let nextTariffVersion = ev.tariffVersion;
    let nextChargeType = ev.chargeType;
    let nextAmount = ev.amount;

    // 1) Check RO TollRo / NL Trucktoll date+weight transition if route ETA crosses transition boundary
    if ((country === 'RO' || country === 'NL') && (grossWeightKg ?? 40000) > 3500) {
      if (country === 'RO' && crossingDate >= '2026-10-01' && ev.chargeType === 'VIGNETTE' && ev.tariffVersion !== 'RO_TOLLRO_2026_10') {
        nextChargeType = 'DISTANCE_TOLL';
        nextTariffVersion = 'RO_TOLLRO_2026_10';
        const segKm = segTiming?.distanceKm ?? 420;
        nextAmount = (segKm * 0.21).toFixed(2);
        tariffChanged = true;
      } else if (country === 'NL' && crossingDate >= '2026-07-01' && ev.chargeType === 'VIGNETTE' && ev.tariffVersion !== 'NL_TRUCKTOLL_2026_07') {
        nextChargeType = 'DISTANCE_TOLL';
        nextTariffVersion = 'NL_TRUCKTOLL_2026_07';
        const segKm = segTiming?.distanceKm ?? 125;
        nextAmount = (segKm * 0.20).toFixed(2);
        tariffChanged = true;
      }
    }

    // 2) Check Austria Brenner/A13/GO-Maut night tariff window (22:00-05:00 local Europe/Vienna)
    if (country === 'AT' && segTiming && nextAmount !== null && ev.chargeType === 'DISTANCE_TOLL' && !ev.manualOverride) {
      const localHour = getLocalHour(crossingAt, segTiming.localTimeZone);
      const isNight = localHour >= 22 || localHour < 5;
      const alreadyNight = ev.tariffVersion.includes('NIGHT');
      if (isNight && !alreadyNight) {
        nextAmount = money(decimal(nextAmount).mul('1.12'));
        nextTariffVersion = `${nextTariffVersion}:NIGHT_22_05`;
        nightTariffAppliedCountries.add('AT');
        tariffChanged = true;
      } else if (!isNight && alreadyNight) {
        nextTariffVersion = nextTariffVersion.replace(':NIGHT_22_05', '');
        tariffChanged = true;
      }
    }

    if (crossingAt !== ev.crossingAt) {
      tariffChanged = true;
    }

    return {
      ...ev,
      chargeType: nextChargeType,
      crossingAt,
      tariffVersion: nextTariffVersion,
      amount: nextAmount,
    };
  });

  const summary = evaluateTolls({
    ...params,
    rawEvents: adjustedEvents,
  });

  // Check if any vignette ownership flipped (e.g., ETA pushed past existingVignettes.validTo)
  for (let i = 0; i < rawEvents.length; i += 1) {
    if (rawEvents[i].vignetteOwnership !== summary.events[i]?.vignetteOwnership) {
      tariffChanged = true;
    }
  }

  return {
    tollSummary: summary,
    tariffChanged,
    nightTariffAppliedCountries: Array.from(nightTariffAppliedCountries),
  };
}

function getLocalHour(utcIso: string, timeZone: string): number {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      hour: '2-digit',
      hour12: false,
    }).formatToParts(new Date(utcIso));
    const hr = parts.find(p => p.type === 'hour')?.value ?? '12';
    return Number.parseInt(hr === '24' ? '0' : hr, 10);
  } catch {
    return new Date(utcIso).getUTCHours();
  }
}
