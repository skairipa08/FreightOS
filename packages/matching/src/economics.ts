import { calculateTrip, convert, decimal, money, validSource } from '@freightos/cpie';
import type { CalculationResult } from '@freightos/contracts';
import type {
  FinanceCurrency,
  LocationEvaluationResult,
  MatchingEconomic,
  MatchingEvaluationOptions,
  MatchingListingInput,
  MatchingVehicleInput,
  ReturnLoadEvaluationOptions,
} from './types';

export type MatchingEconomicResult = MatchingEconomic;

export type ReturnEconomicsResult = {
  comparable: boolean;
  currency: FinanceCurrency;
  revenueWithoutReturn: string | null;
  revenueWithReturn: string | null;
  costWithoutReturn: string | null;
  costWithReturn: string | null;
  incrementalRevenue: string | null;
  incrementalCost: string | null;
  incrementalProfit: string | null;
  incrementalFuelLitres: string | null;
  incrementalKm: string | null;
  incrementalCommission: string | null;
  incrementalVehicleDays: string | null;
  fullTripProfit: string | null;
  missingReasons: string[];
  doubleCountingPrevented: true;
};

export function computeCommittedVehicleDays(pickupStartIso: string, deliveryEndIso: string, overrideDays?: string): string {
  if (overrideDays !== undefined) return overrideDays;
  const startMs = Date.parse(pickupStartIso);
  const endMs = Date.parse(deliveryEndIso);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return '1.00';
  const days = Math.max(0.5, (endMs - startMs) / 86_400_000);
  return days.toFixed(2);
}

function mapConfiguration(vehicle: MatchingVehicleInput, trailer: MatchingVehicleInput | null) {
  if (vehicle.type === 'TRACTOR') return trailer ? ('TRACTOR_TRAILER' as const) : ('TRACTOR_SOLO' as const);
  if (vehicle.type === 'RIGID') return 'RIGID' as const;
  return 'VAN' as const;
}

export function evaluateEconomics(params: {
  listing: MatchingListingInput;
  vehicle: MatchingVehicleInput;
  trailer: MatchingVehicleInput | null;
  location: LocationEvaluationResult;
  options: MatchingEvaluationOptions;
}): MatchingEconomic {
  const { listing, vehicle, trailer, location, options } = params;
  const finance = options.finance;
  const targetCurrency: FinanceCurrency = finance?.currency ?? listing.terms.currency;
  const listingCurrency: FinanceCurrency = listing.terms.currency;
  const day = finance?.date ?? options.nowIso.slice(0, 10);
  const vehicleDays = computeCommittedVehicleDays(listing.terms.pickup.start, listing.terms.delivery.end, options.vehicleDays);

  // Check if a fresh existing MarketEstimate matches this listing version + vehicle + trailer
  const existing = finance?.existingEstimate;
  if (existing && existing.fresh && existing.listingVersion === listing.version
    && existing.vehicleId === vehicle.id && (existing.trailerId ?? null) === (trailer?.id ?? null)) {
    const comparable = existing.profit !== null && existing.evidence !== 'U';
    return {
      comparable,
      currency: targetCurrency,
      listingCurrency,
      revenue: listing.terms.price,
      fuelLitres: null,
      knownCost: existing.totalCost,
      totalCost: existing.totalCost,
      profit: existing.profit,
      margin: existing.margin,
      breakEven: null,
      targetRevenue: null,
      costPerKm: null,
      profitPerKm: null,
      profitPerDay: existing.profitPerDay,
      vehicleDays,
      coverage: existing.profit !== null ? 'FULL' : 'PARTIAL',
      evidence: existing.evidence,
      missingCategories: existing.profit === null ? ['EXISTING_ESTIMATE_INCOMPLETE'] : [],
      estimateId: existing.id,
      estimateFresh: true,
      explanations: comparable ? ['FRESH_EXISTING_ESTIMATE'] : ['EXISTING_ESTIMATE_INCOMPLETE'],
    };
  }

  // Price check & currency conversion check (never compare different currencies without valid Exchange)
  if (listing.terms.price === null) {
    return {
      comparable: false,
      currency: targetCurrency,
      listingCurrency,
      revenue: null,
      fuelLitres: null,
      knownCost: null,
      totalCost: null,
      profit: null,
      margin: null,
      breakEven: null,
      targetRevenue: null,
      costPerKm: null,
      profitPerKm: null,
      profitPerDay: null,
      vehicleDays,
      coverage: 'UNAVAILABLE',
      evidence: 'U',
      missingCategories: ['PRICE_MISSING'],
      estimateId: null,
      estimateFresh: false,
      explanations: ['LISTING_PRICE_MISSING'],
    };
  }

  const convertedRevenue = convert(
    decimal(listing.terms.price),
    listingCurrency,
    targetCurrency,
    day,
    finance?.exchange ?? [],
  );
  if (!convertedRevenue) {
    return {
      comparable: false,
      currency: targetCurrency,
      listingCurrency,
      revenue: null,
      fuelLitres: null,
      knownCost: null,
      totalCost: null,
      profit: null,
      margin: null,
      breakEven: null,
      targetRevenue: null,
      costPerKm: null,
      profitPerKm: null,
      profitPerDay: null,
      vehicleDays,
      coverage: 'UNAVAILABLE',
      evidence: 'U',
      missingCategories: ['FX_MISSING'],
      estimateId: null,
      estimateFresh: false,
      explanations: ['FX_RATE_MISSING'],
    };
  }

  const revenueStr = money(convertedRevenue.value);

  // Straight-line approximate distance MUST NOT be used as exact driving km for CPIE.
  // CPIE distance requires user-provided road distance (`manualLoadedKm`).
  const hasUserRoadKm = options.manualLoadedKm !== undefined && Number(options.manualLoadedKm) >= 0;
  if (!finance || !hasUserRoadKm || vehicle.type === 'TRAILER') {
    return {
      comparable: false,
      currency: targetCurrency,
      listingCurrency,
      revenue: revenueStr,
      fuelLitres: null,
      knownCost: null,
      totalCost: null,
      profit: null,
      margin: null,
      breakEven: null,
      targetRevenue: null,
      costPerKm: null,
      profitPerKm: null,
      profitPerDay: null,
      vehicleDays,
      coverage: 'UNAVAILABLE',
      evidence: 'U',
      missingCategories: !hasUserRoadKm ? ['ROAD_DISTANCE_MISSING'] : ['FINANCE_CONTEXT_MISSING'],
      estimateId: null,
      estimateFresh: false,
      explanations: [!hasUserRoadKm ? 'ROAD_DISTANCE_REQUIRED_FOR_CPIE' : 'FINANCE_CONTEXT_MISSING'],
    };
  }

  const loadedKmStr = options.manualLoadedKm!;
  const emptyKmStr = location.distanceKind === 'USER_PROVIDED' && location.emptyKm !== null
    ? String(location.emptyKm)
    : options.manualEmptyKm ?? '0';

  const totalKmNum = Number(loadedKmStr) + Number(emptyKmStr);
  const driveHours = options.driveHours ?? Math.max(1, totalKmNum / 72).toFixed(2);
  const waitHours = options.waitHours ?? '2';
  const configuration = mapConfiguration(vehicle, trailer);

  // Reject U-class curves explicitly before or via CPIE
  const curve = finance.curve && validSource(finance.curve.source, day) ? finance.curve : undefined;
  const emptyCurve = finance.emptyCurve && validSource(finance.emptyCurve.source, day) ? finance.emptyCurve : undefined;

  let result: CalculationResult;
  try {
    result = calculateTrip({
      currency: targetCurrency,
      date: day,
      revenue: revenueStr,
      loadedKm: loadedKmStr,
      emptyKm: emptyKmStr,
      payloadKg: String(listing.terms.weightKg),
      driveHours,
      waitHours,
      vehicleDays,
      configuration,
      curve,
      emptyCurve,
      fuelPrice: finance.fuelPrice,
      fuelPriceCurrency: finance.fuelPriceCurrency,
      fuelSource: finance.fuelSource,
      commission: finance.commission,
      commissionSource: finance.commissionSource,
      targetMargin: finance.targetMargin,
      lines: finance.lines ?? [],
      exchange: finance.exchange ?? [],
      tollIncludesCrossings: finance.tollIncludesCrossings ?? false,
      variableOnly: finance.variableOnly,
    });
  } catch {
    return {
      comparable: false,
      currency: targetCurrency,
      listingCurrency,
      revenue: revenueStr,
      fuelLitres: null,
      knownCost: null,
      totalCost: null,
      profit: null,
      margin: null,
      breakEven: null,
      targetRevenue: null,
      costPerKm: null,
      profitPerKm: null,
      profitPerDay: null,
      vehicleDays,
      coverage: 'UNAVAILABLE',
      evidence: 'U',
      missingCategories: ['CPIE_INPUT_ERROR'],
      estimateId: null,
      estimateFresh: false,
      explanations: ['CPIE_INPUT_ERROR'],
    };
  }

  const missingCategories = result.lines
    .filter(line => line.status === 'MISSING')
    .map(line => line.category);

  const curveClassU = finance.curve?.source.evidence === 'U';
  if (curveClassU && !missingCategories.includes('FUEL')) {
    missingCategories.unshift('FUEL');
  }

  const comparable = result.profit !== null && result.totalCost !== null && result.evidence !== 'U' && !curveClassU;

  return {
    comparable,
    currency: result.currency,
    listingCurrency,
    revenue: result.revenue,
    fuelLitres: result.fuelLitres,
    knownCost: result.knownCost,
    totalCost: result.totalCost,
    profit: result.profit,
    margin: result.margin,
    breakEven: result.breakEven,
    targetRevenue: result.targetRevenue,
    costPerKm: result.costPerKm,
    profitPerKm: result.profitPerKm,
    profitPerDay: result.profitPerDay,
    vehicleDays,
    coverage: result.coverage ?? 'PARTIAL',
    evidence: curveClassU ? 'U' : result.evidence,
    missingCategories,
    estimateId: existing?.id ?? null,
    estimateFresh: false,
    explanations: [
      ...result.explanations,
      ...(curveClassU ? ['U_CLASS_CURVE_EXCLUDED'] : []),
    ],
  };
}

/**
 * Evaluates incremental economic contribution of adding a return load using @freightos/cpie:
 * IncrementalProfit = RevenueWithReturn - RevenueWithoutReturn - (CostWithReturn - CostWithoutReturn)
 * Never double-counts outbound fixed costs or outbound distance.
 */
export function evaluateReturnLoadEconomics(params: {
  listing: MatchingListingInput;
  vehicle: MatchingVehicleInput;
  trailer: MatchingVehicleInput | null;
  location: LocationEvaluationResult;
  options: ReturnLoadEvaluationOptions;
}): ReturnEconomicsResult {
  const { listing, vehicle, trailer, location, options } = params;
  const finance = options.finance;
  const targetCurrency: FinanceCurrency = finance?.currency ?? listing.terms.currency;
  const day = finance?.date ?? options.nowIso.slice(0, 10);
  const missingReasons: string[] = [];

  if (!finance || vehicle.type === 'TRAILER') {
    return {
      comparable: false,
      currency: targetCurrency,
      revenueWithoutReturn: null,
      revenueWithReturn: null,
      costWithoutReturn: null,
      costWithReturn: null,
      incrementalRevenue: null,
      incrementalCost: null,
      incrementalProfit: null,
      incrementalFuelLitres: null,
      incrementalKm: null,
      incrementalCommission: null,
      incrementalVehicleDays: null,
      fullTripProfit: null,
      missingReasons: ['FINANCE_CONTEXT_MISSING'],
      doubleCountingPrevented: true,
    };
  }

  if (listing.terms.price === null) {
    missingReasons.push('RETURN_PRICE_MISSING');
  }

  const returnRevConv = listing.terms.price !== null
    ? convert(decimal(listing.terms.price), listing.terms.currency, targetCurrency, day, finance.exchange ?? [])
    : null;
  if (listing.terms.price !== null && !returnRevConv) {
    missingReasons.push('FX_MISSING');
  }

  const hasReturnLoadedKm = options.manualLoadedKm !== undefined && Number(options.manualLoadedKm) >= 0;
  if (!hasReturnLoadedKm) {
    missingReasons.push('RETURN_ROAD_DISTANCE_MISSING');
  }

  const baseline = options.baselineTrip;
  const baselineRevConv = baseline
    ? convert(decimal(baseline.revenue), baseline.currency, targetCurrency, day, finance.exchange ?? [])
    : { value: decimal(0), exchange: null };
  if (baseline && !baselineRevConv) {
    missingReasons.push('BASELINE_FX_MISSING');
  }

  const returnEmptyKm = location.distanceKind === 'USER_PROVIDED' && location.emptyKm !== null
    ? decimal(location.emptyKm)
    : options.manualEmptyKm !== undefined
      ? decimal(options.manualEmptyKm)
      : null;
  if (returnEmptyKm === null) {
    missingReasons.push('RETURN_APPROACH_DISTANCE_MISSING');
  }

  const baselineEmptyKm = decimal(options.baselineEmptyKm ?? baseline?.emptyKm ?? '0');
  const baselineLoadedKm = decimal(options.baselineLoadedKm ?? baseline?.loadedKm ?? '0');
  const baselineDriveHours = decimal(baseline?.driveHours ?? '0');
  const baselineWaitHours = decimal(baseline?.waitHours ?? '0');
  const baselineDays = decimal(baseline?.vehicleDays ?? '0');

  if (missingReasons.length > 0 || !returnRevConv || !baselineRevConv || returnEmptyKm === null) {
    return {
      comparable: false,
      currency: targetCurrency,
      revenueWithoutReturn: baseline && baselineRevConv ? money(baselineRevConv.value) : '0.00',
      revenueWithReturn: null,
      costWithoutReturn: null,
      costWithReturn: null,
      incrementalRevenue: returnRevConv ? money(returnRevConv.value) : null,
      incrementalCost: null,
      incrementalProfit: null,
      incrementalFuelLitres: null,
      incrementalKm: null,
      incrementalCommission: null,
      incrementalVehicleDays: null,
      fullTripProfit: null,
      missingReasons,
      doubleCountingPrevented: true,
    };
  }

  const returnLoadedKm = decimal(options.manualLoadedKm!);
  const incrementalKm = returnEmptyKm.add(returnLoadedKm);
  const incrementalDaysStr = computeCommittedVehicleDays(
    listing.terms.pickup.start,
    listing.terms.delivery.end,
    options.vehicleDays,
  );
  const incrementalDays = decimal(incrementalDaysStr);
  const incrementalDriveHours = options.driveHours !== undefined
    ? decimal(options.driveHours)
    : decimal(Math.max(1, incrementalKm.toNumber() / 72).toFixed(2));
  const incrementalWaitHours = decimal(options.waitHours ?? '2');

  const configuration = mapConfiguration(vehicle, trailer);
  const curve = finance.curve && validSource(finance.curve.source, day) ? finance.curve : undefined;
  const emptyCurve = finance.emptyCurve && validSource(finance.emptyCurve.source, day) ? finance.emptyCurve : undefined;

  // Scenario 1: Without return load (same time/scope baseline)
  const withoutReturn = calculateTrip({
    currency: targetCurrency,
    date: day,
    revenue: money(baselineRevConv.value),
    loadedKm: baselineLoadedKm.toString(),
    emptyKm: baselineEmptyKm.toString(),
    payloadKg: baseline ? '15000' : '0',
    driveHours: baselineDriveHours.toString(),
    waitHours: baselineWaitHours.toString(),
    vehicleDays: baselineDays.toString(),
    configuration,
    curve,
    emptyCurve,
    fuelPrice: finance.fuelPrice,
    fuelPriceCurrency: finance.fuelPriceCurrency,
    fuelSource: finance.fuelSource,
    commission: finance.commission,
    commissionSource: finance.commissionSource,
    targetMargin: finance.targetMargin,
    lines: finance.lines ?? [],
    exchange: finance.exchange ?? [],
    tollIncludesCrossings: finance.tollIncludesCrossings ?? false,
    variableOnly: finance.variableOnly,
  });

  // Scenario 2: With return load — outbound distances/days included ONCE; return adds incremental load & approach
  const combinedRevenue = baselineRevConv.value.add(returnRevConv.value);
  const combinedLoadedKm = baselineLoadedKm.add(returnLoadedKm);
  const combinedEmptyKm = baselineEmptyKm.add(returnEmptyKm);
  const combinedDays = baselineDays.add(incrementalDays);
  const combinedDriveHours = baselineDriveHours.add(incrementalDriveHours);
  const combinedWaitHours = baselineWaitHours.add(incrementalWaitHours);

  const withReturn = calculateTrip({
    currency: targetCurrency,
    date: day,
    revenue: money(combinedRevenue),
    loadedKm: combinedLoadedKm.toString(),
    emptyKm: combinedEmptyKm.toString(),
    payloadKg: String(listing.terms.weightKg),
    driveHours: combinedDriveHours.toString(),
    waitHours: combinedWaitHours.toString(),
    vehicleDays: combinedDays.toString(),
    configuration,
    curve,
    emptyCurve,
    fuelPrice: finance.fuelPrice,
    fuelPriceCurrency: finance.fuelPriceCurrency,
    fuelSource: finance.fuelSource,
    commission: finance.commission,
    commissionSource: finance.commissionSource,
    targetMargin: finance.targetMargin,
    lines: finance.lines ?? [],
    exchange: finance.exchange ?? [],
    tollIncludesCrossings: finance.tollIncludesCrossings ?? false,
    variableOnly: finance.variableOnly,
  });

  const withoutMissing = withoutReturn.lines.filter(l => l.status === 'MISSING').map(l => `WITHOUT:${l.category}`);
  const withMissing = withReturn.lines.filter(l => l.status === 'MISSING').map(l => `WITH:${l.category}`);
  const allMissing = Array.from(new Set([...withoutMissing, ...withMissing]));

  if (withoutReturn.totalCost === null || withReturn.totalCost === null
    || withoutReturn.evidence === 'U' || withReturn.evidence === 'U') {
    return {
      comparable: false,
      currency: targetCurrency,
      revenueWithoutReturn: withoutReturn.revenue,
      revenueWithReturn: withReturn.revenue,
      costWithoutReturn: withoutReturn.totalCost,
      costWithReturn: withReturn.totalCost,
      incrementalRevenue: money(returnRevConv.value),
      incrementalCost: null,
      incrementalProfit: null,
      incrementalFuelLitres: withReturn.fuelLitres && withoutReturn.fuelLitres
        ? decimal(withReturn.fuelLitres).sub(withoutReturn.fuelLitres).toFixed(6)
        : null,
      incrementalKm: incrementalKm.toString(),
      incrementalCommission: withReturn.commission && withoutReturn.commission
        ? money(decimal(withReturn.commission).sub(withoutReturn.commission))
        : null,
      incrementalVehicleDays: incrementalDays.toFixed(2),
      fullTripProfit: withReturn.profit,
      missingReasons: allMissing.length ? allMissing : ['INCOMPLETE_CPIE_COSTS'],
      doubleCountingPrevented: true,
    };
  }

  const revWithout = decimal(withoutReturn.revenue);
  const revWith = decimal(withReturn.revenue);
  const costWithout = decimal(withoutReturn.totalCost);
  const costWith = decimal(withReturn.totalCost);

  // Exact formula from specification:
  // IncrementalProfit = RevenueWithReturn - RevenueWithoutReturn - (CostWithReturn - CostWithoutReturn)
  const incrementalRevenue = revWith.sub(revWithout);
  const incrementalCost = costWith.sub(costWithout);
  const incrementalProfit = incrementalRevenue.sub(incrementalCost);

  return {
    comparable: true,
    currency: targetCurrency,
    revenueWithoutReturn: money(revWithout),
    revenueWithReturn: money(revWith),
    costWithoutReturn: money(costWithout),
    costWithReturn: money(costWith),
    incrementalRevenue: money(incrementalRevenue),
    incrementalCost: money(incrementalCost),
    incrementalProfit: money(incrementalProfit),
    incrementalFuelLitres: withReturn.fuelLitres && withoutReturn.fuelLitres
      ? decimal(withReturn.fuelLitres).sub(withoutReturn.fuelLitres).toFixed(6)
      : null,
    incrementalKm: incrementalKm.toString(),
    incrementalCommission: withReturn.commission && withoutReturn.commission
      ? money(decimal(withReturn.commission).sub(withoutReturn.commission))
      : null,
    incrementalVehicleDays: incrementalDays.toFixed(2),
    fullTripProfit: withReturn.profit,
    missingReasons: [],
    doubleCountingPrevented: true,
  };
}
