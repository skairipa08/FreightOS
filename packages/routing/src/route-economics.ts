import Decimal from 'decimal.js';
import type {
  RouteEconomicsCompareRequest,
  RouteEconomicsCompareResponse,
  RouteEconomicsComparisonRow,
  RouteEconomicsScope,
} from '@freightos/contracts';
import {
  evaluateTurkishTariffValidity,
  evaluateTurkishTariffValidityForDates,
  isValidTurkishCalendarDay,
  resolveTurkishTariffDateIstanbul,
  splitTurkishTollVat,
  TURKISH_TARIFF_2027_VERIFIED_EFFECTIVE_FROM,
  TURKISH_TARIFF_VERIFIED_UNTIL,
} from './tr-toll-tariffs';

export type RouteEconomicsValidationErrorCode =
  | 'CONFLICTING_TARIFF_VALIDITY_CLAIM'
  | 'INVALID_EFFECTIVE_DATE'
  | 'INVALID_CROSSING_TIME';

export class RouteEconomicsValidationError extends Error {
  readonly code: RouteEconomicsValidationErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(code: RouteEconomicsValidationErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'RouteEconomicsValidationError';
    this.code = code;
    this.details = details;
  }
}

export interface CompareRouteEconomicsOptions {
  /**
   * Server-verified provenance allowlist for alternative IDs.
   * Client assertions of `dataSourceKind: 'LIVE_PROVIDER'` are NEVER trusted unless
   * explicitly attested here by server-side snapshot/engine provenance.
   */
  trustedProvenanceByAltId?: ReadonlySet<string> | ReadonlyMap<string, boolean> | ((alternativeId: string) => boolean);
  /**
   * When true (all HTTP server endpoints), throw `RouteEconomicsValidationError` if a client
   * asserts a `tollTariffValidity` that conflicts with the server-derived status.
   */
  rejectConflictingTariffClaims?: boolean;
  /** Optional deterministic UTC clock for tests; converted strictly to `Europe/Istanbul`. */
  nowUtcIso?: string;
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

function isAltProvenanceTrusted(
  alternativeId: string,
  source: CompareRouteEconomicsOptions['trustedProvenanceByAltId'],
): boolean {
  if (!source) return false;
  if (typeof source === 'function') return Boolean(source(alternativeId));
  if (source instanceof Set) return source.has(alternativeId);
  if (source instanceof Map) return source.get(alternativeId) === true;
  if (typeof (source as ReadonlySet<string>).has === 'function') return (source as ReadonlySet<string>).has(alternativeId);
  if (typeof (source as ReadonlyMap<string, boolean>).get === 'function') return (source as ReadonlyMap<string, boolean>).get(alternativeId) === true;
  return false;
}

/**
 * Deterministic Decimal-safe Turkish route economics comparison & ranking engine.
 *
 * Strict invariants:
 * - Never equates toll avoidance (`isTollFree`) with cheapest (`LOWEST_ECONOMIC_COST`).
 * - Never promotes partial/incomplete costs to `verifiedTotalCostTry` or `netProfitTry`.
 * - Prevents duplicate rest-time and fuel-detour charging when base already includes them.
 * - Preserves explicit KDV tax basis (gross vs net ex-VAT) and server-derived tariff validity.
 * - Evaluates tariffs strictly in `Europe/Istanbul` local dates at actual toll-crossing instants.
 * - Rejects or overrides conflicting client `tollTariffValidity` claims.
 * - Requires trusted server-side provenance for `LIVE_PROVIDER` verified recommendations.
 * - Never promotes un-ingested 2027 tariff sources to `FULL` verified totals.
 * - Computes `costPerHourSavedTry` ONLY when both costs are FULL and the route actually saves time.
 * - Redacts all financial fields when `redactFinancials` is true (`VIEWER` role protection).
 */
export function compareRouteEconomics(
  input: RouteEconomicsCompareRequest,
  options?: CompareRouteEconomicsOptions,
): RouteEconomicsCompareResponse {
  let effectiveDateIso: string;
  let effectiveDateSource: 'DEPARTURE_INSTANT' | 'EXPLICIT_DATE' | 'SERVER_CLOCK_TR';

  if (input.departureAtIso) {
    const resolved = resolveTurkishTariffDateIstanbul(input.departureAtIso);
    if (!resolved) {
      throw new RouteEconomicsValidationError(
        'INVALID_EFFECTIVE_DATE',
        'Geçersiz departureAtIso zaman damgası (açık saat dilimi ofseti zorunludur).',
        { departureAtIso: input.departureAtIso },
      );
    }
    effectiveDateIso = resolved;
    effectiveDateSource = 'DEPARTURE_INSTANT';
  } else if (input.effectiveDateIso) {
    if (!isValidTurkishCalendarDay(input.effectiveDateIso)) {
      throw new RouteEconomicsValidationError(
        'INVALID_EFFECTIVE_DATE',
        'Geçersiz effectiveDateIso takvim tarihi.',
        { effectiveDateIso: input.effectiveDateIso },
      );
    }
    effectiveDateIso = input.effectiveDateIso;
    effectiveDateSource = 'EXPLICIT_DATE';
  } else {
    const fallbackInstant = options?.nowUtcIso ?? new Date().toISOString();
    const resolved = resolveTurkishTariffDateIstanbul(fallbackInstant);
    if (!resolved) {
      throw new RouteEconomicsValidationError(
        'INVALID_EFFECTIVE_DATE',
        'Sunucu zamanı Europe/Istanbul tarihine çevrilemedi.',
      );
    }
    effectiveDateIso = resolved;
    effectiveDateSource = 'SERVER_CLOCK_TR';
  }
  const warnings = new Set<string>();
  const redact = input.redactFinancials;

  let excludedUnverifiedCount = 0;

  const evaluated = input.alternatives.map(alt => {
    const fuelDetourMinutes = Math.max(0, alt.fuelDetourMinutes ?? 0);
    const totalJourneyMinutes = Math.round(
      Math.max(0, alt.drivingMinutes)
      + Math.max(0, alt.trafficDelayMinutes)
      + Math.max(0, alt.waitMinutes)
      + Math.max(0, alt.restAndBreakMinutes)
      + Math.max(0, alt.detourMinutes)
      + fuelDetourMinutes,
    );

    const rowWarnings: string[] = [];
    const unknownComponents: string[] = [];

    // Validate actual toll-crossing timestamps (if provided) strictly in Europe/Istanbul.
    const rawCrossingTimes = alt.tollCrossingTimesIso ?? [];
    for (const ts of rawCrossingTimes) {
      if (!resolveTurkishTariffDateIstanbul(ts)) {
        throw new RouteEconomicsValidationError(
          'INVALID_CROSSING_TIME',
          'Geçersiz gişe geçiş zamanı (açık saat dilimi ofseti zorunludur).',
          { alternativeId: alt.alternativeId, crossingTimeIso: ts },
        );
      }
    }
    const datesToCheck = rawCrossingTimes.length > 0 ? rawCrossingTimes : [effectiveDateIso];

    // Require POSITIVE evidence for toll-free classification; missing data is NEVER zero.
    const verifiedTollFree = alt.isTollFree && alt.tollFreeEvidence === 'VERIFIED_ZERO_TOLL';

    // Derive tariff validity STRICTLY server-side (never blindly trust client tollTariffValidity).
    const derivedTariff = verifiedTollFree
      ? {
          status: 'VALID' as const,
          checkedDates: datesToCheck.map(d => resolveTurkishTariffDateIstanbul(d)!).filter((v, i, a) => a.indexOf(v) === i).sort(),
          transitionDetected: false,
          checkedUntil: null,
          matrixIngested: true,
        }
      : evaluateTurkishTariffValidityForDates(datesToCheck, alt.tariffVersion);

    const tariffValidity = derivedTariff.status;
    const tariffMatrixPending = !verifiedTollFree && tariffValidity === 'VALID' && !derivedTariff.matrixIngested;

    if (alt.tollTariffValidity !== 'UNKNOWN' && alt.tollTariffValidity !== tariffValidity) {
      if (options?.rejectConflictingTariffClaims) {
        throw new RouteEconomicsValidationError(
          'CONFLICTING_TARIFF_VALIDITY_CLAIM',
          `İstemcinin bildirdiği tarife geçerlilik durumu (${alt.tollTariffValidity}) sunucu türetimiyle (${tariffValidity}) çelişiyor.`,
          {
            alternativeId: alt.alternativeId,
            claimed: alt.tollTariffValidity,
            derived: tariffValidity,
            tariffVersion: alt.tariffVersion,
            checkedDates: derivedTariff.checkedDates,
          },
        );
      }
      rowWarnings.push('CLIENT_TARIFF_VALIDITY_CLAIM_REJECTED');
      warnings.add('CLIENT_TARIFF_VALIDITY_CLAIM_REJECTED');
    }

    // Trusted server-side provenance check: client assertion alone NEVER yields LIVE_PROVIDER.
    const trustedServerProvenance = isAltProvenanceTrusted(alt.alternativeId, options?.trustedProvenanceByAltId);
    const claimedLive = alt.dataSourceKind === 'LIVE_PROVIDER';
    const isVerifiedSource = claimedLive && trustedServerProvenance;
    const effectiveDataSourceKind: 'LIVE_PROVIDER' | 'FIXTURE_SYNTHETIC' | 'UNAVAILABLE' = isVerifiedSource
      ? 'LIVE_PROVIDER'
      : alt.dataSourceKind === 'FIXTURE_SYNTHETIC'
        ? 'FIXTURE_SYNTHETIC'
        : 'UNAVAILABLE';

    if (claimedLive && !trustedServerProvenance) {
      rowWarnings.push('UNVERIFIED_CLIENT_PROVENANCE_REJECTED');
      warnings.add('UNVERIFIED_CLIENT_PROVENANCE_REJECTED');
    }
    if (!isVerifiedSource) {
      excludedUnverifiedCount += 1;
      rowWarnings.push('SYNTHETIC_OR_UNVERIFIED_EXCLUDED_FROM_VERIFIED_RECOMMENDATION');
    }
    if (alt.isTollFree && !verifiedTollFree) {
      rowWarnings.push('TOLL_FREE_UNVERIFIED_MISSING_DATA');
    }
    if (!verifiedTollFree && derivedTariff.transitionDetected) {
      rowWarnings.push('TOLL_CROSSING_DATE_TRANSITION');
      warnings.add('TOLL_CROSSING_DATE_TRANSITION');
    }
    if (!verifiedTollFree && tariffValidity === 'EXPIRED_AFTER_CHECKED_UNTIL') {
      if (derivedTariff.checkedUntil === '2026-12-31' || derivedTariff.checkedUntil === null) {
        rowWarnings.push('TARIFF_EXPIRED_AFTER_2026_12_31');
      } else {
        rowWarnings.push(`TARIFF_EXPIRED_AFTER_${derivedTariff.checkedUntil.replace(/-/g, '_')}`);
      }
      unknownComponents.push('TOLL_TARIFF_EXPIRED');
    }
    if (!verifiedTollFree && tariffValidity === 'NOT_YET_EFFECTIVE') {
      rowWarnings.push('TARIFF_NOT_YET_EFFECTIVE');
      unknownComponents.push('TOLL_TARIFF_NOT_YET_EFFECTIVE');
    }
    if (!verifiedTollFree && tariffValidity === 'UNKNOWN') {
      rowWarnings.push('TARIFF_VERSION_OR_DATE_UNVERIFIED');
      unknownComponents.push('TOLL_TARIFF_UNVERIFIED');
    }
    if (tariffMatrixPending) {
      rowWarnings.push('TARIFF_MATRIX_NOT_INGESTED');
      unknownComponents.push('TOLL_TARIFF_MATRIX_PENDING');
      warnings.add('TARIFF_2027_SOURCE_VERIFIED_MATRIX_PENDING');
    }
    if (alt.tollOsmGapCount > 0) {
      rowWarnings.push(`TOLL_OSM_COVERAGE_GAP_${alt.tollOsmGapCount}`);
      unknownComponents.push('TOLL_OSM_GAP');
    }

    const fuel = parseDec(alt.fuelCostTry);
    const tollSplit = verifiedTollFree
      ? { grossTry: '0.00', netExVatTry: '0.00', vatTry: '0.00' }
      : splitTurkishTollVat(alt.tollCostTry, alt.tollTaxBasis, alt.vatRate);
    const tollGross = parseDec(tollSplit.grossTry);
    const ferry = alt.hasFerry ? parseDec(alt.ferryCostTry) : new Decimal(0);
    const driver = parseDec(alt.driverCostTry);
    const vehicleOp = parseDec(alt.vehicleOperatingCostTry);
    const rawRestInc = parseDec(alt.restIncrementalCostTry);
    const duplicateRestTimePrevented = alt.baseIncludesRestTime && rawRestInc !== null && rawRestInc.gt(0);
    const restInc = alt.baseIncludesRestTime
      ? new Decimal(0)
      : rawRestInc;

    if (duplicateRestTimePrevented) {
      rowWarnings.push('DUPLICATE_REST_TIME_COST_PREVENTED');
    }

    const rawFuelDetour = parseDec(alt.fuelDetourCostTry);
    const duplicateFuelDetourPrevented = alt.baseIncludesFuelDetour && rawFuelDetour !== null && rawFuelDetour.gt(0);
    const fuelDetour = alt.baseIncludesFuelDetour
      ? new Decimal(0)
      : rawFuelDetour;

    if (duplicateFuelDetourPrevented) {
      rowWarnings.push('DUPLICATE_FUEL_DETOUR_COST_PREVENTED');
    }

    const missingParkingFee = alt.restAndBreakMinutes > 0 && alt.parkingFeeStatus === 'UNKNOWN_NOT_ASSUMED_ZERO';
    const missingRestCost = alt.restAndBreakMinutes > 0 && !alt.baseIncludesRestTime && restInc === null;
    const missingFuelDetourCost = fuelDetourMinutes > 0 && !alt.baseIncludesFuelDetour && fuelDetour === null;

    if (fuel === null) unknownComponents.push('FUEL_COST_UNKNOWN');
    if (!verifiedTollFree && tollGross === null) unknownComponents.push('TOLL_COST_UNKNOWN');
    if (alt.hasFerry && ferry === null) unknownComponents.push('FERRY_TARIFF_UNKNOWN');
    if (driver === null) unknownComponents.push('DRIVER_COST_UNKNOWN');
    if (vehicleOp === null) unknownComponents.push('VEHICLE_OPERATING_COST_UNKNOWN');
    if (missingParkingFee) {
      rowWarnings.push('PARKING_FEE_UNKNOWN_NOT_ASSUMED_ZERO');
      unknownComponents.push('PARKING_FEE_UNKNOWN');
    }
    if (missingRestCost) {
      rowWarnings.push('REST_COST_UNKNOWN');
      unknownComponents.push('REST_COST_UNKNOWN');
    }
    if (missingFuelDetourCost) {
      rowWarnings.push('FUEL_DETOUR_COST_UNKNOWN');
      unknownComponents.push('FUEL_DETOUR_COST_UNKNOWN');
    }

    const tollTaxBasisUnknown = !verifiedTollFree && tollGross !== null && alt.tollTaxBasis === 'UNKNOWN';
    if (tollTaxBasisUnknown) {
      rowWarnings.push('TOLL_TAX_BASIS_UNKNOWN_NOT_PROMOTED_TO_FULL');
      unknownComponents.push('TOLL_TAX_BASIS_UNKNOWN');
    }

    const tollForEconomicTotal = verifiedTollFree
      ? new Decimal(0)
      : tollTaxBasisUnknown
        ? null
        : parseDec(tollSplit.netExVatTry);

    const knownParts = [fuel, tollForEconomicTotal, ferry, driver, vehicleOp, restInc, fuelDetour].filter(
      (x): x is Decimal => x !== null,
    );
    const knownSubtotal = knownParts.length > 0
      ? knownParts.reduce((a, b) => a.plus(b), new Decimal(0)).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      : null;

    // Unknown parking, rest, fuel detour, toll, un-ingested matrix, ferry, fuel, driver, vehicle, OR non-verified source prevents FULL totals & profit!
    const hasAllCore =
      isVerifiedSource
      && fuel !== null
      && (verifiedTollFree || (tollGross !== null && !tollTaxBasisUnknown && tariffValidity === 'VALID' && !tariffMatrixPending && alt.tollOsmGapCount === 0))
      && (!alt.hasFerry || ferry !== null)
      && driver !== null
      && vehicleOp !== null
      && !missingParkingFee
      && !missingRestCost
      && !missingFuelDetourCost;

    const economicScope: RouteEconomicsScope = redact
      ? 'UNAVAILABLE'
      : hasAllCore
        ? 'FULL'
        : knownSubtotal !== null
          ? 'PARTIAL'
          : 'UNAVAILABLE';

    const verifiedTotalCost = economicScope === 'FULL' && knownSubtotal !== null ? knownSubtotal : null;
    const revenue = redact ? null : parseDec(alt.revenueTry);
    const netProfit =
      !redact && verifiedTotalCost !== null && revenue !== null
        ? revenue.minus(verifiedTotalCost).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
        : null;
    const marginPct =
      !redact && netProfit !== null && revenue !== null && revenue.gt(0)
        ? netProfit.div(revenue).mul(100).toDecimalPlaces(1, Decimal.ROUND_HALF_UP)
        : null;

    if (!redact && economicScope === 'PARTIAL') {
      rowWarnings.push('PARTIAL_COST_NOT_PROMOTED_TO_TOTAL');
    }

    return {
      alt,
      effectiveDataSourceKind,
      verifiedTollFree,
      isVerifiedSource,
      totalJourneyMinutes,
      fuelDetourMinutes,
      tariffValidity,
      checkedTariffDatesIso: derivedTariff.checkedDates,
      tariffMatrixPending,
      fuel,
      tollSplit,
      ferry,
      driver,
      vehicleOp,
      restInc,
      fuelDetour,
      duplicateRestTimePrevented,
      duplicateFuelDetourPrevented,
      knownSubtotal,
      verifiedTotalCost,
      revenue,
      netProfit,
      marginPct,
      economicScope,
      unknownComponents,
      rowWarnings,
    };
  });

  // Identify objective leaders strictly from verified pools.
  const minMinutes = Math.min(...evaluated.map(e => e.totalJourneyMinutes));
  const minDistance = Math.min(...evaluated.map(e => e.alt.actualDistanceKm));
  const fullPool = redact ? [] : evaluated.filter(e => e.isVerifiedSource && e.economicScope === 'FULL' && e.verifiedTotalCost !== null);
  const minFullCost = fullPool.reduce<Decimal | null>(
    (min, e) => (min === null || e.verifiedTotalCost!.lt(min) ? e.verifiedTotalCost! : min),
    null,
  );
  const profitPool = fullPool.filter(e => e.netProfit !== null);
  const maxProfit = profitPool.reduce<Decimal | null>(
    (max, e) => (max === null || e.netProfit!.gt(max) ? e.netProfit! : max),
    null,
  );

  const baseline =
    evaluated.find(e => e.alt.alternativeId === input.baselineAlternativeId)
    ?? evaluated.find(e => e.totalJourneyMinutes === minMinutes)
    ?? evaluated[0];

  const tollFreeVerified = fullPool.filter(e => e.verifiedTollFree);
  const tollFreeMatchesCheapest =
    minFullCost === null || tollFreeVerified.length === 0
      ? null
      : tollFreeVerified.some(e => e.verifiedTotalCost!.eq(minFullCost));
  if (tollFreeMatchesCheapest === false) {
    warnings.add('TOLL_AVOIDANCE_IS_NOT_CHEAPEST_VERIFIED_ROUTE');
  }
  if (excludedUnverifiedCount > 0) {
    warnings.add('SYNTHETIC_OR_UNVERIFIED_EXCLUDED_FROM_VERIFIED_RECOMMENDATION');
  }

  // Normalized balanced score (only for FULL rows; never redistributes missing cost weight!).
  const maxMinutes = Math.max(...evaluated.map(e => e.totalJourneyMinutes));
  const minTimeSpan = Math.max(1, maxMinutes - minMinutes);
  const maxFullCost = fullPool.reduce<Decimal | null>(
    (max, e) => (max === null || e.verifiedTotalCost!.gt(max) ? e.verifiedTotalCost! : max),
    null,
  );
  const costSpan = minFullCost && maxFullCost ? maxFullCost.minus(minFullCost) : new Decimal(0);

  const preliminaryRows = evaluated.map(e => {
    const tags = new Set<RouteEconomicsComparisonRow['tags'][number]>();
    if (e.totalJourneyMinutes === minMinutes) tags.add('FASTEST');
    if (e.alt.actualDistanceKm === minDistance) tags.add('SHORTEST');
    if (e.verifiedTollFree) tags.add('NO_TOLL');
    if (!redact && e.isVerifiedSource && minFullCost !== null && e.verifiedTotalCost !== null && e.verifiedTotalCost.eq(minFullCost)) {
      tags.add('LOWEST_ECONOMIC_COST');
    }
    if (!redact && e.isVerifiedSource && maxProfit !== null && e.netProfit !== null && e.netProfit.eq(maxProfit)) {
      tags.add('HIGHEST_PROFIT');
    }

    const deltaKm = Math.round((e.alt.actualDistanceKm - baseline.alt.actualDistanceKm) * 10) / 10;
    const deltaMinutes = e.totalJourneyMinutes - baseline.totalJourneyMinutes;
    let deltaTry: string | null = null;
    let costPerHourSavedTry: string | null = null;
    let costPerHourSavedReason: RouteEconomicsComparisonRow['deltasVsBaseline']['costPerHourSavedReason'] = 'INCOMPLETE_COST';

    if (e.alt.alternativeId === baseline.alt.alternativeId) {
      costPerHourSavedReason = 'IS_BASELINE';
      deltaTry = redact || e.verifiedTotalCost === null ? null : '0.00';
    } else if (!redact && e.verifiedTotalCost !== null && baseline.verifiedTotalCost !== null) {
      const dCost = e.verifiedTotalCost.minus(baseline.verifiedTotalCost).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
      deltaTry = dCost.toFixed(2);
      if (deltaMinutes < 0) {
        const hoursSaved = new Decimal(Math.abs(deltaMinutes)).div(60);
        costPerHourSavedTry = dCost.div(hoursSaved).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
        costPerHourSavedReason = 'COMPUTED';
      } else if (deltaMinutes > 0 && dCost.gte(0)) {
        costPerHourSavedReason = 'TIME_AND_COST_DOMINATED';
      } else {
        costPerHourSavedReason = 'NO_TIME_SAVED';
      }
    } else {
      costPerHourSavedReason = 'INCOMPLETE_COST';
    }

    let score: number | null = null;
    if (e.economicScope === 'FULL' && e.verifiedTotalCost !== null && minFullCost !== null) {
      const timeScore = maxMinutes === minMinutes ? 1 : 1 - (e.totalJourneyMinutes - minMinutes) / minTimeSpan;
      const costScore = costSpan.gt(0) ? 1 - e.verifiedTotalCost.minus(minFullCost).div(costSpan).toNumber() : 1;
      score = Math.round((timeScore * 0.45 + costScore * 0.55) * 100);
    } else if (redact) {
      const timeScore = maxMinutes === minMinutes ? 1 : 1 - (e.totalJourneyMinutes - minMinutes) / minTimeSpan;
      score = Math.round(timeScore * 100);
    }

    const tollAvoidanceIsCheaper =
      !e.verifiedTollFree || minFullCost === null || e.verifiedTotalCost === null
        ? null
        : e.verifiedTotalCost.eq(minFullCost);

    return {
      alternativeId: e.alt.alternativeId,
      label: e.alt.label,
      tags: Array.from(tags),
      rank: 1,
      isTollFree: e.verifiedTollFree,
      tollFreeEvidence: e.alt.tollFreeEvidence,
      hasFerry: e.alt.hasFerry,
      tollAvoidanceIsCheaper,
      actualDistanceKm: e.alt.actualDistanceKm,
      emptyKm: e.alt.emptyKm,
      loadedKm: e.alt.loadedKm,
      drivingMinutes: e.alt.drivingMinutes,
      trafficDelayMinutes: e.alt.trafficDelayMinutes,
      waitMinutes: e.alt.waitMinutes,
      restAndBreakMinutes: e.alt.restAndBreakMinutes,
      detourMinutes: e.alt.detourMinutes,
      fuelDetourMinutes: e.fuelDetourMinutes,
      totalJourneyMinutes: e.totalJourneyMinutes,
      costs: {
        currency: 'TRY' as const,
        fuelCostTry: redact || e.fuel === null ? null : e.fuel.toFixed(2),
        tollCostGrossTry: redact ? null : e.tollSplit.grossTry,
        tollCostNetExVatTry: redact ? null : e.tollSplit.netExVatTry,
        tollVatTry: redact ? null : e.tollSplit.vatTry,
        tollTaxBasis: e.alt.tollTaxBasis,
        tollTariffValidity: e.tariffValidity,
        checkedTariffDatesIso: e.checkedTariffDatesIso,
        tariffMatrixPending: e.tariffMatrixPending,
        ferryCostTry: redact || !e.alt.hasFerry || e.ferry === null ? (redact ? null : (e.alt.hasFerry ? null : '0.00')) : e.ferry.toFixed(2),
        driverCostTry: redact || e.driver === null ? null : e.driver.toFixed(2),
        vehicleOperatingCostTry: redact || e.vehicleOp === null ? null : e.vehicleOp.toFixed(2),
        restIncrementalCostTry: redact || e.restInc === null ? null : e.restInc.toFixed(2),
        fuelDetourCostTry: redact || e.fuelDetour === null ? null : e.fuelDetour.toFixed(2),
        duplicateRestTimePrevented: e.duplicateRestTimePrevented,
        duplicateFuelDetourPrevented: e.duplicateFuelDetourPrevented,
        knownSubtotalTry: redact || e.knownSubtotal === null ? null : e.knownSubtotal.toFixed(2),
        verifiedTotalCostTry: redact || e.verifiedTotalCost === null ? null : e.verifiedTotalCost.toFixed(2),
        revenueTry: redact || e.revenue === null ? null : e.revenue.toFixed(2),
        netProfitTry: redact || e.netProfit === null ? null : e.netProfit.toFixed(2),
        marginPct: redact || e.marginPct === null ? null : e.marginPct.toFixed(1),
        economicScope: e.economicScope,
        unknownComponents: redact ? ['REDACTED_BY_ROLE'] : e.unknownComponents,
      },
      deltasVsBaseline: {
        baselineAlternativeId: baseline.alt.alternativeId,
        deltaTry,
        deltaKm,
        deltaMinutes,
        costPerHourSavedTry,
        costPerHourSavedReason,
      },
      warnings: e.rowWarnings,
      score,
      tariffVersion: e.alt.tariffVersion,
      dataSourceKind: e.effectiveDataSourceKind,
      multiStop: e.alt.multiStop,
      legCount: e.alt.legCount,
    };
  });

  // Rank strictly according to selected mode; FULL costs always outrank PARTIAL/UNAVAILABLE on COST/PROFIT/BALANCED.
  preliminaryRows.sort((a, b) => {
    if (input.rankingMode === 'TIME') {
      return a.totalJourneyMinutes - b.totalJourneyMinutes || a.actualDistanceKm - b.actualDistanceKm;
    }
    if (input.rankingMode === 'COST' && !redact) {
      const aFull = a.costs.economicScope === 'FULL' && a.costs.verifiedTotalCostTry !== null;
      const bFull = b.costs.economicScope === 'FULL' && b.costs.verifiedTotalCostTry !== null;
      if (aFull !== bFull) return aFull ? -1 : 1;
      if (aFull && bFull) {
        const diff = new Decimal(a.costs.verifiedTotalCostTry!).cmp(b.costs.verifiedTotalCostTry!);
        if (diff !== 0) return diff;
      }
      return a.totalJourneyMinutes - b.totalJourneyMinutes;
    }
    if (input.rankingMode === 'PROFIT' && !redact) {
      const aProf = a.costs.netProfitTry !== null;
      const bProf = b.costs.netProfitTry !== null;
      if (aProf !== bProf) return aProf ? -1 : 1;
      if (aProf && bProf) {
        const diff = new Decimal(b.costs.netProfitTry!).cmp(a.costs.netProfitTry!);
        if (diff !== 0) return diff;
      }
      return a.totalJourneyMinutes - b.totalJourneyMinutes;
    }
    // BALANCED
    const aScore = a.score ?? -1;
    const bScore = b.score ?? -1;
    if (bScore !== aScore) return bScore - aScore;
    return a.totalJourneyMinutes - b.totalJourneyMinutes;
  });

  if (preliminaryRows.length > 0 && preliminaryRows[0].score !== null && input.rankingMode === 'BALANCED') {
    preliminaryRows[0].tags.push('BALANCED_TOP');
  }
  preliminaryRows.forEach((row, idx) => {
    row.rank = idx + 1;
  });

  if (evaluateTurkishTariffValidity(effectiveDateIso) === 'EXPIRED_AFTER_CHECKED_UNTIL') {
    warnings.add('TURKISH_TARIFF_SOURCES_EXPIRED_AFTER_2026_12_31');
  }

  return {
    schemaVersion: '1.0.0',
    countryScope: 'TR',
    currency: 'TRY',
    rankingMode: input.rankingMode,
    baselineAlternativeId: baseline.alt.alternativeId,
    effectiveDateIso,
    effectiveDateSource,
    tariffSourcesVerifiedUntil: TURKISH_TARIFF_VERIFIED_UNTIL,
    tariff2027VerifiedEffectiveFrom: TURKISH_TARIFF_2027_VERIFIED_EFFECTIVE_FROM,
    published2027Status: 'SOURCES_VERIFIED_MATRIX_PENDING',
    financialsRedacted: redact,
    tollFreeMatchesCheapest,
    rows: preliminaryRows,
    excludedUnverifiedCount,
    warnings: Array.from(warnings),
  };
}
