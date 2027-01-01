import { calculateTrip, convert, decimal, isFixed, money, validSource } from '@freightos/cpie';
import type { CalculationResult, CostInput } from '@freightos/contracts';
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
  economicScope: 'FULL' | 'VARIABLE' | 'UNAVAILABLE';
  currency: FinanceCurrency;
  revenueWithoutReturn: string | null;
  revenueWithReturn: string | null;
  costWithoutReturn: string | null;
  costWithReturn: string | null;
  outboundLegCost: string | null;
  emptyReturnLegCost: string | null;
  returnLoadedLegCost: string | null;
  incrementalRevenue: string | null;
  incrementalCost: string | null;
  incrementalProfit: string | null;
  incrementalFuelLitres: string | null;
  incrementalKm: string | null;
  savedEmptyKm: string | null;
  incrementalCommission: string | null;
  incrementalVehicleDays: string | null;
  fullTripProfit: string | null;
  missingReasons: string[];
  doubleCountingChecked: boolean;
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

function unavailableEconomic(params: {
  currency: FinanceCurrency;
  listingCurrency: FinanceCurrency;
  revenue: string | null;
  vehicleDays: string;
  missingCategories: string[];
  explanations: string[];
  syntheticDistanceUsed?: boolean;
}): MatchingEconomic {
  return {
    comparable: false,
    economicScope: 'UNAVAILABLE',
    syntheticDistanceUsed: params.syntheticDistanceUsed ?? false,
    routeConfidence: 'UNAVAILABLE',
    currency: params.currency,
    listingCurrency: params.listingCurrency,
    revenue: params.revenue,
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
    vehicleDays: params.vehicleDays,
    coverage: 'UNAVAILABLE',
    evidence: 'U',
    missingCategories: params.missingCategories,
    estimateId: null,
    estimateFresh: false,
    explanations: params.explanations,
  };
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

  if (finance?.restrictedByRole) {
    return unavailableEconomic({
      currency: targetCurrency,
      listingCurrency,
      revenue: null,
      vehicleDays,
      missingCategories: ['FINANCE_ACCESS_RESTRICTED'],
      explanations: ['FINANCE_ACCESS_RESTRICTED'],
    });
  }

  if (trailer&&vehicle.type!=='TRACTOR')return unavailableEconomic({
    currency:targetCurrency,listingCurrency,revenue:null,vehicleDays,
    missingCategories:['TOW_PROFILE'],explanations:['TOW_PROFILE']
  });
  // Verify existing MarketEstimate reuse only if completely fresh, matching scope, and not using synthetic shared distance
  const requestedScope = finance?.variableOnly ? 'VARIABLE' : 'FULL';
  const routeConfidence: MatchingEconomic['routeConfidence'] =
    location.distanceKind === 'PROVIDER_TRUCK_ROUTE'
      ? 'VERIFIED_TRUCK_ROUTE'
      : location.distanceKind === 'USER_PROVIDED'
        ? 'USER_ROAD_DISTANCE'
        : 'UNAVAILABLE';

  const existing = finance?.existingEstimate;
  if (
    existing
    && existing.fresh
    && !options.syntheticDistanceUsed
    && existing.listingVersion === listing.version
    && existing.vehicleId === vehicle.id
    && (existing.trailerId ?? null) === (trailer?.id ?? null)
    && (!existing.currency || existing.currency === targetCurrency)
    && existing.coverage === requestedScope
  ) {
    const estRevenueConv = listing.terms.price !== null
      ? convert(decimal(listing.terms.price), listingCurrency, targetCurrency, day, finance?.exchange ?? [])
      : null;
    if (listing.terms.price === null || estRevenueConv) {
      const comparable = existing.coverage === 'FULL' && existing.profit !== null && existing.evidence !== 'U';
      return {
        comparable,
        economicScope: existing.coverage === 'FULL' ? 'FULL' : existing.coverage === 'VARIABLE' ? 'VARIABLE' : 'UNAVAILABLE',
        syntheticDistanceUsed: false,
        routeConfidence,
        currency: targetCurrency,
        listingCurrency,
        revenue: estRevenueConv ? money(estRevenueConv.value) : null,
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
        coverage: existing.coverage,
        evidence: existing.evidence,
        missingCategories: existing.profit === null ? ['EXISTING_ESTIMATE_INCOMPLETE'] : [],
        estimateId: existing.id,
        estimateFresh: true,
        explanations: comparable ? ['FRESH_EXISTING_ESTIMATE'] : ['EXISTING_ESTIMATE_INCOMPLETE'],
      };
    }
  }

  if (listing.terms.price === null) {
    return unavailableEconomic({
      currency: targetCurrency,
      listingCurrency,
      revenue: null,
      vehicleDays,
      missingCategories: ['PRICE_MISSING'],
      explanations: ['LISTING_PRICE_MISSING'],
      syntheticDistanceUsed: options.syntheticDistanceUsed,
    });
  }

  const convertedRevenue = convert(
    decimal(listing.terms.price),
    listingCurrency,
    targetCurrency,
    day,
    finance?.exchange ?? [],
  );
  if (!convertedRevenue) {
    return unavailableEconomic({
      currency: targetCurrency,
      listingCurrency,
      revenue: null,
      vehicleDays,
      missingCategories: ['FX_MISSING'],
      explanations: ['FX_RATE_MISSING'],
      syntheticDistanceUsed: options.syntheticDistanceUsed,
    });
  }

  const revenueStr = money(convertedRevenue.value);

  // Binding Rule: Unknown empty road km MUST NEVER fall back to '0'.
  // Both candidate-scoped loaded road km and explicit empty road km are required for CPIE comparability.
  const hasLoadedRoadKm = options.manualLoadedKm !== undefined && Number.isFinite(Number(options.manualLoadedKm)) && Number(options.manualLoadedKm) >= 0;
  const hasExplicitEmptyRoadKm = location.distanceKind !== 'UNAVAILABLE' && location.emptyKm !== null;

  if (!finance || vehicle.type === 'TRAILER') {
    return unavailableEconomic({
      currency: targetCurrency,
      listingCurrency,
      revenue: revenueStr,
      vehicleDays,
      missingCategories: ['FINANCE_CONTEXT_MISSING'],
      explanations: ['FINANCE_CONTEXT_MISSING'],
      syntheticDistanceUsed: options.syntheticDistanceUsed,
    });
  }

  if (!hasLoadedRoadKm || !hasExplicitEmptyRoadKm) {
    const missingCategories: string[] = [];
    const explanations: string[] = [];
    if (!hasLoadedRoadKm) {
      missingCategories.push('ROAD_DISTANCE_MISSING');
      explanations.push('ROAD_DISTANCE_REQUIRED_FOR_CPIE');
    }
    if (!hasExplicitEmptyRoadKm) {
      missingCategories.push('EMPTY_ROAD_DISTANCE_MISSING');
      explanations.push('EMPTY_ROAD_DISTANCE_REQUIRED_FOR_CPIE');
    }
    return unavailableEconomic({
      currency: targetCurrency,
      listingCurrency,
      revenue: revenueStr,
      vehicleDays,
      missingCategories,
      explanations,
      syntheticDistanceUsed: options.syntheticDistanceUsed,
    });
  }

  const loadedKmStr = String(options.manualLoadedKm!);
  const emptyKmStr = String(options.manualEmptyKm ?? location.emptyKm!);
  const totalKmNum = Number(loadedKmStr) + Number(emptyKmStr);
  const driveHours = options.driveHours ?? Math.max(1, totalKmNum / 72).toFixed(2);
  const waitHours = options.waitHours ?? '2';
  const configuration = mapConfiguration(vehicle, trailer);

  // Reject U-class curves explicitly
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
    return unavailableEconomic({
      currency: targetCurrency,
      listingCurrency,
      revenue: revenueStr,
      vehicleDays,
      missingCategories: ['CPIE_INPUT_ERROR'],
      explanations: ['CPIE_INPUT_ERROR'],
      syntheticDistanceUsed: options.syntheticDistanceUsed,
    });
  }

  const missingCategories = result.lines
    .filter(line => line.status === 'MISSING')
    .map(line => line.category);

  const curveClassU = finance.curve?.source.evidence === 'U';
  if (curveClassU && !missingCategories.includes('FUEL')) {
    missingCategories.unshift('FUEL');
  }

  const coverage = result.coverage ?? 'PARTIAL';
  const economicScope: MatchingEconomic['economicScope'] =
    coverage === 'VARIABLE' ? 'VARIABLE' : coverage === 'FULL' ? 'FULL' : 'UNAVAILABLE';

  const syntheticUsed = Boolean(options.syntheticDistanceUsed);
  // Variable-only costs and shared synthetic distance candidates MUST NEVER enter real FULL profit comparison
  const comparable =
    !syntheticUsed
    && economicScope === 'FULL'
    && result.profit !== null
    && result.totalCost !== null
    && result.evidence !== 'U'
    && !curveClassU;

  return {
    comparable,
    economicScope,
    syntheticDistanceUsed: syntheticUsed,
    routeConfidence: syntheticUsed ? 'UNAVAILABLE' : routeConfidence,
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
    coverage,
    evidence: curveClassU ? 'U' : result.evidence,
    missingCategories,
    estimateId: existing?.id ?? null,
    estimateFresh: false,
    explanations: [
      ...result.explanations,
      ...(curveClassU ? ['U_CLASS_CURVE_EXCLUDED'] : []),
      ...(syntheticUsed ? ['SHARED_SYNTHETIC_DISTANCE_NOT_COMPARABLE'] : []),
    ],
  };
}

function buildLegLines(params: {
  templateLines: readonly CostInput[];
  legTotalKm: number;
  legTotalHours: number;
  legVehicleDays: number;
  baselineTotalKm?: number;
  includeTripFixed: boolean;
  isEmptyReturnOnly: boolean;
  overrideTollAmount?: string;
  currency: FinanceCurrency;
}): CostInput[] {
  const {
    templateLines,
    legTotalKm,
    legTotalHours,
    legVehicleDays,
    baselineTotalKm,
    includeTripFixed,
    isEmptyReturnOnly,
    overrideTollAmount,
    currency,
  } = params;

  const built: CostInput[] = [];
  let hasFixedAnchor = false;
  let hasTollLine = false;

  for (const entry of templateLines) {
    if (isFixed(entry.category)) {
      hasFixedAnchor = true;
    }

    if (entry.category === 'TOLL') {
      hasTollLine = true;
      if (overrideTollAmount !== undefined) {
        built.push({
          category: 'TOLL',
          status: 'ESTIMATED',
          quantity: '1',
          unit: 'trip',
          unitPrice: overrideTollAmount,
          currency: entry.currency ?? currency,
          source: entry.source ?? { label: 'MANUAL_LEG_TOLL', evidence: 'C' },
        });
        continue;
      }
      if (entry.status !== 'ESTIMATED') {
        built.push(entry);
        continue;
      }
      if (entry.unit === 'km') {
        built.push({
          ...entry,
          quantity: String(legTotalKm),
        });
        continue;
      }
      // A single flat per-trip toll from outbound cannot be assumed valid for a return leg unless overridden
      if (!includeTripFixed) {
        built.push({
          category: 'TOLL',
          status: 'MISSING',
          reason: 'LEG_TOLL_MISSING',
        });
        continue;
      }
      built.push(entry);
      continue;
    }

    if (entry.status === 'NOT_APPLICABLE' || entry.status === 'MISSING') {
      built.push(entry);
      continue;
    }

    if (isFixed(entry.category) && entry.unit === 'trip') {
      if (includeTripFixed) {
        built.push(entry);
      } else {
        built.push({
          category: entry.category,
          status: 'NOT_APPLICABLE',
          reason: 'INCLUDED_IN_OUTBOUND_BASELINE',
        });
      }
      continue;
    }

    if (entry.unit === 'km') {
      built.push({
        ...entry,
        quantity: String(legTotalKm),
      });
    } else if (entry.unit === 'day') {
      built.push({
        ...entry,
        quantity: legVehicleDays.toFixed(2),
      });
    } else if (entry.unit === 'h') {
      built.push({
        ...entry,
        quantity: legTotalHours.toFixed(2),
      });
    } else if (entry.category === 'ADBLUE' && entry.unit === 'L') {
      if (isEmptyReturnOnly && legTotalKm === 0) {
        built.push({ ...entry, quantity: '0' });
      } else if (includeTripFixed) {
        // Outbound baseline keeps the caller's exact declared AdBlue quantity.
        built.push(entry);
      } else if (baselineTotalKm !== undefined && baselineTotalKm > 0 && entry.quantity !== undefined) {
        // Scale strictly from the caller's declared baseline AdBlue intensity (never a magic constant).
        const estAdBlue = decimal(entry.quantity).mul(legTotalKm).div(baselineTotalKm).toDecimalPlaces(2).toFixed(2);
        built.push({
          ...entry,
          quantity: estAdBlue,
        });
      } else {
        built.push({
          category: 'ADBLUE',
          status: 'MISSING',
          reason: 'ADBLUE_FUEL_RATIO_MISSING',
        });
      }
    } else {
      built.push(entry);
    }
  }

  if (!hasTollLine && overrideTollAmount !== undefined) {
    built.push({
      category: 'TOLL',
      status: 'ESTIMATED',
      quantity: '1',
      unit: 'trip',
      unitPrice: overrideTollAmount,
      currency,
      source: { label: 'MANUAL_LEG_TOLL', evidence: 'C' },
    });
  }

  if (!hasFixedAnchor && !includeTripFixed) {
    built.push({
      category: 'OFFICE',
      status: 'NOT_APPLICABLE',
      reason: 'INCLUDED_IN_OUTBOUND_BASELINE',
    });
  }

  return built;
}

/**
 * Evaluates incremental economic contribution of adding a return load using separate @freightos/cpie legs:
 * Scenario A: Outbound Loaded Leg (Leg 1) + Empty Return to Target (Leg 2A)
 * Scenario B: Outbound Loaded Leg (Leg 1) + Approach Empty + Loaded Return + Post-Return Empty (Leg 2B)
 * Outbound leg fuel/cost is calculated strictly with outbound payload & km; never mixed with return weight.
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

  const failReturn = (missingReasons: string[], opts?: {
    revenueWithoutReturn?: string | null;
    incrementalRevenue?: string | null;
    incrementalKm?: string | null;
    savedEmptyKm?: string | null;
    economicScope?: 'FULL' | 'VARIABLE' | 'UNAVAILABLE';
  }): ReturnEconomicsResult => ({
    comparable: false,
    economicScope: opts?.economicScope ?? 'UNAVAILABLE',
    currency: targetCurrency,
    revenueWithoutReturn: opts?.revenueWithoutReturn ?? null,
    revenueWithReturn: null,
    costWithoutReturn: null,
    costWithReturn: null,
    outboundLegCost: null,
    emptyReturnLegCost: null,
    returnLoadedLegCost: null,
    incrementalRevenue: opts?.incrementalRevenue ?? null,
    incrementalCost: null,
    incrementalProfit: null,
    incrementalFuelLitres: null,
    incrementalKm: opts?.incrementalKm ?? null,
    savedEmptyKm: opts?.savedEmptyKm ?? null,
    incrementalCommission: null,
    incrementalVehicleDays: null,
    fullTripProfit: null,
    missingReasons,
    doubleCountingChecked: false,
  });

  if (finance?.restrictedByRole) {
    return failReturn(['FINANCE_ACCESS_RESTRICTED']);
  }
  if(trailer&&vehicle.type!=='TRACTOR')return failReturn(['TOW_PROFILE']);

  if (!finance || vehicle.type === 'TRAILER') {
    return failReturn(['FINANCE_CONTEXT_MISSING']);
  }

  if (finance.variableOnly) {
    return failReturn(['VARIABLE_SCOPE_NOT_COMPARABLE_FOR_RETURN_CONTRIBUTION'], { economicScope: 'VARIABLE' });
  }

  const missingReasons: string[] = [];

  if (listing.terms.price === null) {
    missingReasons.push('RETURN_PRICE_MISSING');
  }

  const returnRevConv = listing.terms.price !== null
    ? convert(decimal(listing.terms.price), listing.terms.currency, targetCurrency, day, finance.exchange ?? [])
    : null;
  if (listing.terms.price !== null && !returnRevConv) {
    missingReasons.push('FX_MISSING');
  }

  if (options.syntheticDistanceUsed) {
    missingReasons.push('SHARED_SYNTHETIC_DISTANCE_NOT_COMPARABLE');
  }

  const hasReturnLoadedKm = options.manualLoadedKm !== undefined && Number.isFinite(Number(options.manualLoadedKm)) && Number(options.manualLoadedKm) >= 0;
  if (!hasReturnLoadedKm) {
    missingReasons.push('RETURN_ROAD_DISTANCE_MISSING');
  }

  const returnApproachEmptyKm = location.distanceKind !== 'UNAVAILABLE' && location.emptyKm !== null
    ? decimal(location.emptyKm)
    : options.manualEmptyKm !== undefined && Number.isFinite(Number(options.manualEmptyKm)) && Number(options.manualEmptyKm) >= 0
      ? decimal(options.manualEmptyKm)
      : null;
  if (returnApproachEmptyKm === null) {
    missingReasons.push('RETURN_APPROACH_DISTANCE_MISSING');
  }

  const returnPostEmptyKm = options.returnPostEmptyKm !== undefined
    && Number.isFinite(Number(options.returnPostEmptyKm))
    && Number(options.returnPostEmptyKm) >= 0
    ? decimal(options.returnPostEmptyKm)
    : null;
  if (returnPostEmptyKm === null) {
    missingReasons.push('RETURN_POST_EMPTY_DISTANCE_MISSING');
  }

  const baseline = options.baselineTrip ?? null;
  if (!baseline) {
    missingReasons.push('BASELINE_TRIP_MISSING');
    return failReturn(missingReasons, {
      incrementalRevenue: returnRevConv ? money(returnRevConv.value) : null,
    });
  }

  const baselineRevConv = convert(decimal(baseline.revenue), baseline.currency, targetCurrency, day, finance.exchange ?? []);
  if (!baselineRevConv) {
    missingReasons.push('BASELINE_FX_MISSING');
  }

  const baselinePayloadKg = options.baselinePayloadKg ?? baseline.payloadKg ?? null;
  if (baselinePayloadKg === null || baselinePayloadKg <= 0) {
    missingReasons.push('BASELINE_PAYLOAD_MISSING');
  }

  const baselineLoadedKmRaw = options.baselineLoadedKm ?? baseline.loadedKm;
  if (baselineLoadedKmRaw === undefined || !Number.isFinite(Number(baselineLoadedKmRaw)) || Number(baselineLoadedKmRaw) < 0) {
    missingReasons.push('BASELINE_LOADED_DISTANCE_MISSING');
  }

  const baselineEmptyKmRaw = options.baselineEmptyKm ?? baseline.emptyKm;
  if (baselineEmptyKmRaw === undefined || !Number.isFinite(Number(baselineEmptyKmRaw)) || Number(baselineEmptyKmRaw) < 0) {
    missingReasons.push('BASELINE_EMPTY_DISTANCE_MISSING');
  }

  const baselineEmptyReturnKmRaw = options.baselineEmptyReturnKm ?? baseline.emptyReturnKm ?? null;
  if (baselineEmptyReturnKmRaw === null || !Number.isFinite(Number(baselineEmptyReturnKmRaw)) || Number(baselineEmptyReturnKmRaw) < 0) {
    missingReasons.push('BASELINE_EMPTY_RETURN_DISTANCE_MISSING');
  }

  if (
    missingReasons.length > 0
    || !returnRevConv
    || !baselineRevConv
    || returnApproachEmptyKm === null
    || returnPostEmptyKm === null
    || baselinePayloadKg === null
    || baselineEmptyKmRaw === undefined
    || baselineEmptyReturnKmRaw === null
  ) {
    return failReturn(missingReasons, {
      revenueWithoutReturn: baselineRevConv ? money(baselineRevConv.value) : null,
      incrementalRevenue: returnRevConv ? money(returnRevConv.value) : null,
    });
  }

  const outboundLoadedKm = decimal(baselineLoadedKmRaw);
  const outboundEmptyKm = decimal(baselineEmptyKmRaw);
  const outboundTotalKm = outboundLoadedKm.add(outboundEmptyKm).toNumber();
  const outboundDriveHours = decimal(baseline.driveHours);
  const outboundWaitHours = decimal(baseline.waitHours);
  const outboundDays = decimal(baseline.vehicleDays);

  const emptyReturnKm = decimal(baselineEmptyReturnKmRaw);
  const emptyReturnDriveHours = Math.max(0.5, emptyReturnKm.toNumber() / 72);
  const emptyReturnDays = Math.max(0.5, emptyReturnKm.toNumber() / 650);

  const returnLoadedKm = decimal(options.manualLoadedKm!);
  const returnEmptyTotalKm = returnApproachEmptyKm.add(returnPostEmptyKm);
  const returnLegTotalKm = returnLoadedKm.add(returnEmptyTotalKm).toNumber();
  const returnDaysStr = computeCommittedVehicleDays(
    listing.terms.pickup.start,
    listing.terms.delivery.end,
    options.vehicleDays,
  );
  const returnDays = decimal(returnDaysStr);
  const returnDriveHours = options.driveHours !== undefined
    ? Number(options.driveHours)
    : Math.max(1, returnLegTotalKm / 72);
  const returnWaitHours = Number(options.waitHours ?? '2');

  const configuration = mapConfiguration(vehicle, trailer);
  const curve = finance.curve && validSource(finance.curve.source, day) ? finance.curve : undefined;
  const emptyCurve = finance.emptyCurve && validSource(finance.emptyCurve.source, day) ? finance.emptyCurve : undefined;

  if (finance.curve?.source.evidence === 'U') {
    return failReturn(['U_CLASS_CURVE_EXCLUDED'], {
      revenueWithoutReturn: money(baselineRevConv.value),
      incrementalRevenue: money(returnRevConv.value),
    });
  }

  const templateLines = finance.lines ?? [];

  // Leg 1: Outbound loaded + outbound empty (shared identical baseline anchor for A and B)
  let outboundRes: CalculationResult;
  let emptyReturnRes: CalculationResult;
  let returnLoadedRes: CalculationResult;
  try {
    outboundRes = calculateTrip({
      currency: targetCurrency,
      date: day,
      revenue: money(baselineRevConv.value),
      loadedKm: outboundLoadedKm.toString(),
      emptyKm: outboundEmptyKm.toString(),
      payloadKg: String(baselinePayloadKg),
      driveHours: outboundDriveHours.toString(),
      waitHours: outboundWaitHours.toString(),
      vehicleDays: outboundDays.toFixed(2),
      configuration,
      curve,
      emptyCurve,
      fuelPrice: finance.fuelPrice,
      fuelPriceCurrency: finance.fuelPriceCurrency,
      fuelSource: finance.fuelSource,
      commission: finance.commission,
      commissionSource: finance.commissionSource,
      targetMargin: finance.targetMargin,
      lines: buildLegLines({
        templateLines,
        legTotalKm: outboundTotalKm,
        legTotalHours: outboundDriveHours.add(outboundWaitHours).toNumber(),
        legVehicleDays: outboundDays.toNumber(),
        baselineTotalKm: outboundTotalKm,
        includeTripFixed: true,
        isEmptyReturnOnly: false,
        currency: targetCurrency,
      }),
      exchange: finance.exchange ?? [],
      tollIncludesCrossings: finance.tollIncludesCrossings ?? false,
      variableOnly: false,
    });

    // Leg 2A: Scenario A empty return to target (no outbound fixed trip costs double-counted)
    emptyReturnRes = calculateTrip({
      currency: targetCurrency,
      date: day,
      revenue: '0.00',
      loadedKm: '0',
      emptyKm: emptyReturnKm.toString(),
      payloadKg: '0',
      driveHours: emptyReturnDriveHours.toFixed(2),
      waitHours: '0',
      vehicleDays: emptyReturnDays.toFixed(2),
      configuration,
      curve,
      emptyCurve,
      fuelPrice: finance.fuelPrice,
      fuelPriceCurrency: finance.fuelPriceCurrency,
      fuelSource: finance.fuelSource,
      commission: finance.commission,
      commissionSource: finance.commissionSource,
      targetMargin: finance.targetMargin,
      lines: buildLegLines({
        templateLines,
        legTotalKm: emptyReturnKm.toNumber(),
        legTotalHours: emptyReturnDriveHours,
        legVehicleDays: emptyReturnDays,
        baselineTotalKm: outboundTotalKm,
        includeTripFixed: false,
        isEmptyReturnOnly: true,
        overrideTollAmount: options.baselineTollAmount,
        currency: targetCurrency,
      }),
      exchange: finance.exchange ?? [],
      tollIncludesCrossings: finance.tollIncludesCrossings ?? false,
      variableOnly: false,
    });

    // Leg 2B: Scenario B return load (approach empty + return loaded + post-return empty, return payloadKg)
    returnLoadedRes = calculateTrip({
      currency: targetCurrency,
      date: day,
      revenue: money(returnRevConv.value),
      loadedKm: returnLoadedKm.toString(),
      emptyKm: returnEmptyTotalKm.toString(),
      payloadKg: String(listing.terms.weightKg),
      driveHours: returnDriveHours.toFixed(2),
      waitHours: returnWaitHours.toFixed(2),
      vehicleDays: returnDays.toFixed(2),
      configuration,
      curve,
      emptyCurve,
      fuelPrice: finance.fuelPrice,
      fuelPriceCurrency: finance.fuelPriceCurrency,
      fuelSource: finance.fuelSource,
      commission: finance.commission,
      commissionSource: finance.commissionSource,
      targetMargin: finance.targetMargin,
      lines: buildLegLines({
        templateLines,
        legTotalKm: returnLegTotalKm,
        legTotalHours: returnDriveHours + returnWaitHours,
        legVehicleDays: returnDays.toNumber(),
        baselineTotalKm: outboundTotalKm,
        includeTripFixed: false,
        isEmptyReturnOnly: false,
        overrideTollAmount: options.returnTollAmount,
        currency: targetCurrency,
      }),
      exchange: finance.exchange ?? [],
      tollIncludesCrossings: finance.tollIncludesCrossings ?? false,
      variableOnly: false,
    });
  } catch {
    return failReturn(['CPIE_RETURN_CALCULATION_ERROR'], {
      revenueWithoutReturn: money(baselineRevConv.value),
      incrementalRevenue: money(returnRevConv.value),
    });
  }

  const allMissing = Array.from(new Set([
    ...outboundRes.lines.filter(l => l.status === 'MISSING').map(l => `OUTBOUND:${l.category}`),
    ...emptyReturnRes.lines.filter(l => l.status === 'MISSING').map(l => `EMPTY_RETURN:${l.category}`),
    ...returnLoadedRes.lines.filter(l => l.status === 'MISSING').map(l => `RETURN:${l.category}`),
  ]));

  const incrementalKm = returnEmptyTotalKm.add(returnLoadedKm).sub(emptyReturnKm);
  const savedEmptyKm = emptyReturnKm.sub(returnEmptyTotalKm);
  const incrementalVehicleDays = returnDays.sub(emptyReturnDays);

  if (
    outboundRes.totalCost === null
    || emptyReturnRes.totalCost === null
    || returnLoadedRes.totalCost === null
    || outboundRes.evidence === 'U'
    || emptyReturnRes.evidence === 'U'
    || returnLoadedRes.evidence === 'U'
  ) {
    return {
      comparable: false,
      economicScope: 'FULL',
      currency: targetCurrency,
      revenueWithoutReturn: outboundRes.revenue,
      revenueWithReturn: money(decimal(outboundRes.revenue).add(returnLoadedRes.revenue)),
      costWithoutReturn: outboundRes.totalCost && emptyReturnRes.totalCost
        ? money(decimal(outboundRes.totalCost).add(emptyReturnRes.totalCost))
        : null,
      costWithReturn: outboundRes.totalCost && returnLoadedRes.totalCost
        ? money(decimal(outboundRes.totalCost).add(returnLoadedRes.totalCost))
        : null,
      outboundLegCost: outboundRes.totalCost,
      emptyReturnLegCost: emptyReturnRes.totalCost,
      returnLoadedLegCost: returnLoadedRes.totalCost,
      incrementalRevenue: money(returnRevConv.value),
      incrementalCost: null,
      incrementalProfit: null,
      incrementalFuelLitres: returnLoadedRes.fuelLitres && emptyReturnRes.fuelLitres
        ? decimal(returnLoadedRes.fuelLitres).sub(emptyReturnRes.fuelLitres).toFixed(6)
        : null,
      incrementalKm: incrementalKm.toString(),
      savedEmptyKm: savedEmptyKm.toString(),
      incrementalCommission: returnLoadedRes.commission && emptyReturnRes.commission
        ? money(decimal(returnLoadedRes.commission).sub(emptyReturnRes.commission))
        : null,
      incrementalVehicleDays: incrementalVehicleDays.toFixed(2),
      fullTripProfit: null,
      missingReasons: allMissing.length ? allMissing : ['INCOMPLETE_CPIE_COSTS'],
      doubleCountingChecked: false,
    };
  }

  const revA = decimal(outboundRes.revenue);
  const revB = revA.add(returnLoadedRes.revenue);
  const costA = decimal(outboundRes.totalCost).add(emptyReturnRes.totalCost);
  const costB = decimal(outboundRes.totalCost).add(returnLoadedRes.totalCost);
  const profitA = revA.sub(costA);
  const profitB = revB.sub(costB);
  const incrementalRevenue = revB.sub(revA);
  const incrementalCost = costB.sub(costA);
  const incrementalProfit = profitB.sub(profitA);

  return {
    comparable: true,
    economicScope: 'FULL',
    currency: targetCurrency,
    revenueWithoutReturn: money(revA),
    revenueWithReturn: money(revB),
    costWithoutReturn: money(costA),
    costWithReturn: money(costB),
    outboundLegCost: outboundRes.totalCost,
    emptyReturnLegCost: emptyReturnRes.totalCost,
    returnLoadedLegCost: returnLoadedRes.totalCost,
    incrementalRevenue: money(incrementalRevenue),
    incrementalCost: money(incrementalCost),
    incrementalProfit: money(incrementalProfit),
    incrementalFuelLitres: returnLoadedRes.fuelLitres && emptyReturnRes.fuelLitres
      ? decimal(returnLoadedRes.fuelLitres).sub(emptyReturnRes.fuelLitres).toFixed(6)
      : null,
    incrementalKm: incrementalKm.toString(),
    savedEmptyKm: savedEmptyKm.toString(),
    incrementalCommission: returnLoadedRes.commission && emptyReturnRes.commission
      ? money(decimal(returnLoadedRes.commission).sub(emptyReturnRes.commission))
      : null,
    incrementalVehicleDays: incrementalVehicleDays.toFixed(2),
    fullTripProfit: money(profitB),
    missingReasons: [],
    doubleCountingChecked: true,
  };
}
