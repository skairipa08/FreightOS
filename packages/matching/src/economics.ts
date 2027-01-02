import {
  calculateTrip,
  classifyCostBehavior,
  computeBreakEvenThresholds,
  computeNegotiationThresholds,
  convert,
  decimal,
  decisionIntelligenceVersion,
  evaluateDecisionIntelligence,
  isFixed,
  money,
  validSource,
  type EngineInput,
} from '@freightos/cpie';
import type {
  AppliedCalibration,
  BreakEvenThresholds,
  CalculationResult,
  ConditionalWaitScenarioResult,
  CostBehaviorSummary,
  CostInput,
  Exchange,
  NegotiationThresholds,
  Source,
} from '@freightos/contracts';
import type {
  FinanceCurrency,
  LocationEvaluationResult,
  MatchingEconomic,
  MatchingEvaluationOptions,
  MatchingListingInput,
  MatchingVehicleInput,
  ReturnLoadEvaluationOptions,
} from './types';

export function parseNonNegativeFiniteDecimal(value: unknown): ReturnType<typeof decimal> | null {
  if (value === null || value === undefined || typeof value === 'boolean') return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) return null;
    try {
      const d = decimal(value);
      if (!d.isFinite() || d.lt(0)) return null;
      return d.isZero() ? decimal(0) : d;
    } catch {
      return null;
    }
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.length === 0) return null;
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(trimmed)) return null;
    try {
      const d = decimal(trimmed);
      if (!d.isFinite() || d.lt(0)) return null;
      return d.isZero() ? decimal(0) : d;
    } catch {
      return null;
    }
  }
  return null;
}

function canonicalExchangeKey(rate: Exchange): string | null {
  const parsedRate = parseNonNegativeFiniteDecimal(rate.rate);
  if (!parsedRate || !parsedRate.gt(0)) return null;
  return JSON.stringify([
    rate.from,
    rate.to,
    rate.date,
    parsedRate.toString(),
    rate.kind,
    rate.source.label,
    rate.source.evidence,
    rate.source.validOn ?? null,
    rate.source.expiresOn ?? null,
  ]);
}

function exchangeSnapshotsMatch(
  snapshot: readonly Exchange[],
  current: readonly Exchange[],
): boolean {
  if (snapshot.length !== current.length) return false;
  const normA: string[] = [];
  const normB: string[] = [];
  for (const entry of snapshot) {
    const key = canonicalExchangeKey(entry);
    if (key === null) return false;
    normA.push(key);
  }
  for (const entry of current) {
    const key = canonicalExchangeKey(entry);
    if (key === null) return false;
    normB.push(key);
  }
  normA.sort();
  normB.sort();
  return normA.every((item, idx) => item === normB[idx]);
}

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
  breakEvenDetourKm?: string | null;
  breakEvenFuelPrice?: string | null;
  incrementalFloorRate?: string | null;
  costBehavior?: CostBehaviorSummary | null;
  negotiationThresholds?: NegotiationThresholds | null;
  breakEvenThresholds?: BreakEvenThresholds | null;
  isHypothetical?: true;
  realizedSavingsAllowed?: false;
};

function appliedCalibrationsMatch(
  existing: readonly AppliedCalibration[] | undefined,
  current: readonly AppliedCalibration[] | undefined,
): boolean {
  if (current === undefined) return true;
  const a = (existing ?? []).map(c => `${c.proposalId}:${c.versionNumber}:${c.targetScope}:${c.value}:${c.vehicleId ?? ''}`).sort();
  const b = current.map(c => `${c.proposalId}:${c.versionNumber}:${c.targetScope}:${c.value}:${c.vehicleId ?? ''}`).sort();
  return a.length === b.length && a.every((v, idx) => v === b[idx]);
}

export interface ConditionalWaitScenarioInput {
  waitHours: string;
  qualifiesAsDailyRest: boolean;
  emptyReturnBaselineProfit: string | null;
  grossReturnFoundProfit: string | null;
  waitParkingFee?: string;
  waitHourlyDriverCost?: string;
  waitIdleLitresPerHour?: string;
  fuelPrice?: string;
  fuelPriceCurrency?: FinanceCurrency;
  fuelSource?: Source;
  dailyFixedRate?: string;
  currency: FinanceCurrency;
  day: string;
  exchange?: readonly Exchange[];
  successProbability?: string;
  restrictedByRole?: boolean;
}

export function evaluateConditionalWaitScenario(
  input: ConditionalWaitScenarioInput,
): ConditionalWaitScenarioResult {
  const waitHoursDec = decimal(input.waitHours);
  const probDec = input.successProbability !== undefined ? decimal(input.successProbability) : decimal('0.50');
  const assumptionsSource: ConditionalWaitScenarioResult['assumptionsSource'] =
    input.successProbability !== undefined ? 'EXPLICIT_USER_PROBABILITY' : 'UNVERIFIED_DEFAULT_PROBABILITY';

  if (input.restrictedByRole) {
    return {
      waitHours: waitHoursDec.toFixed(2),
      qualifiesAsDailyRest: input.qualifiesAsDailyRest,
      waitCost: null,
      missingWaitInputs: [],
      unconditionalReturnFoundProfit: null,
      waitFailureFallbackProfit: null,
      expectedRiskAdjustedProfit: null,
      successProbability: probDec.toFixed(2),
      assumptionsSource,
      calibrated: false,
      isHypothetical: true,
      realizedSavingsAllowed: false,
    };
  }

  const missingWaitInputs: string[] = [];
  let parkingCost = decimal(0);
  if (input.waitParkingFee === undefined) {
    missingWaitInputs.push('WAIT_PARKING_FEE');
  } else {
    parkingCost = decimal(input.waitParkingFee);
  }

  const isDailyRestQualified = input.qualifiesAsDailyRest && waitHoursDec.gte(9);
  let driverWaitCost = decimal(0);
  if (input.waitHourlyDriverCost !== undefined) {
    driverWaitCost = decimal(input.waitHourlyDriverCost).mul(waitHoursDec);
  } else if (!isDailyRestQualified) {
    missingWaitInputs.push('WAIT_DRIVER_HOURLY_COST');
  }

  let idleFuelCost = decimal(0);
  if (input.waitIdleLitresPerHour !== undefined && decimal(input.waitIdleLitresPerHour).gt(0)) {
    if (input.fuelPrice === undefined || !input.fuelSource || !validSource(input.fuelSource, input.day)) {
      missingWaitInputs.push('FUEL_PRICE');
    } else {
      const idleCostRaw = waitHoursDec.mul(input.waitIdleLitresPerHour).mul(input.fuelPrice);
      const conv = convert(
        idleCostRaw,
        input.fuelPriceCurrency ?? input.currency,
        input.currency,
        input.day,
        input.exchange ?? [],
      );
      if (!conv) {
        missingWaitInputs.push('FX_MISSING');
      } else {
        idleFuelCost = conv.value;
      }
    }
  }

  const fixedWaitCost =
    input.dailyFixedRate !== undefined && decimal(input.dailyFixedRate).gt(0)
      ? decimal(input.dailyFixedRate).mul(waitHoursDec).div(24)
      : decimal(0);

  if (missingWaitInputs.length > 0) {
    return {
      waitHours: waitHoursDec.toFixed(2),
      qualifiesAsDailyRest: input.qualifiesAsDailyRest,
      waitCost: null,
      missingWaitInputs,
      unconditionalReturnFoundProfit: null,
      waitFailureFallbackProfit: null,
      expectedRiskAdjustedProfit: null,
      successProbability: probDec.toFixed(2),
      assumptionsSource,
      calibrated: false,
      isHypothetical: true,
      realizedSavingsAllowed: false,
    };
  }

  const waitCostDec = driverWaitCost.add(parkingCost).add(idleFuelCost).add(fixedWaitCost);
  const foundProfitDec =
    input.grossReturnFoundProfit !== null ? decimal(input.grossReturnFoundProfit).sub(waitCostDec) : null;
  const fallbackProfitDec =
    input.emptyReturnBaselineProfit !== null ? decimal(input.emptyReturnBaselineProfit).sub(waitCostDec) : null;
  const expectedProfitDec =
    foundProfitDec !== null && fallbackProfitDec !== null
      ? probDec.mul(foundProfitDec).add(decimal(1).sub(probDec).mul(fallbackProfitDec))
      : null;

  return {
    waitHours: waitHoursDec.toFixed(2),
    qualifiesAsDailyRest: input.qualifiesAsDailyRest,
    waitCost: money(waitCostDec),
    missingWaitInputs: [],
    unconditionalReturnFoundProfit: foundProfitDec !== null ? money(foundProfitDec) : null,
    waitFailureFallbackProfit: fallbackProfitDec !== null ? money(fallbackProfitDec) : null,
    expectedRiskAdjustedProfit: expectedProfitDec !== null ? money(expectedProfitDec) : null,
    successProbability: probDec.toFixed(2),
    assumptionsSource,
    calibrated: false,
    isHypothetical: true,
    realizedSavingsAllowed: false,
  };
}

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
    costBehavior: null,
    negotiationThresholds: null,
    breakEvenThresholds: null,
    recommendations: null,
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
  const fxNeededForEstimate =
    listingCurrency !== targetCurrency
    || (Boolean(finance?.fuelPriceCurrency) && finance?.fuelPriceCurrency !== targetCurrency);
  const fxSnapshotCompatible =
    existing?.fxSnapshot === undefined
    || (!fxNeededForEstimate && existing.fxSnapshot.length === 0)
    || exchangeSnapshotsMatch(existing.fxSnapshot, finance?.exchange ?? []);
  const calibrationsCompatible = appliedCalibrationsMatch(
    existing?.appliedCalibrations,
    finance?.appliedCalibrations,
  );
  if (
    existing
    && existing.fresh
    && !options.syntheticDistanceUsed
    && existing.listingVersion === listing.version
    && existing.vehicleId === vehicle.id
    && (existing.trailerId ?? null) === (trailer?.id ?? null)
    && Boolean(existing.currency)
    && existing.currency === targetCurrency
    && fxSnapshotCompatible
    && calibrationsCompatible
    && existing.coverage === requestedScope
  ) {
    let estRevenueConv: ReturnType<typeof convert> | null = null;
    let priceInvalid = false;
    if (listing.terms.price !== null) {
      const parsedPrice = parseNonNegativeFiniteDecimal(listing.terms.price);
      if (!parsedPrice) {
        priceInvalid = true;
      } else {
        estRevenueConv = convert(parsedPrice, listingCurrency, targetCurrency, day, finance?.exchange ?? []);
      }
    }
    if (!priceInvalid && (listing.terms.price === null || estRevenueConv)) {
      const comparable = existing.coverage === 'FULL' && existing.profit !== null && existing.evidence !== 'U';
      const cachedDi = existing.decisionIntelligence ?? null;
      const cachedCalibrations = existing.appliedCalibrations ?? finance?.appliedCalibrations;
      return {
        comparable,
        economicScope: existing.coverage === 'FULL' ? 'FULL' : existing.coverage === 'VARIABLE' ? 'VARIABLE' : 'UNAVAILABLE',
        syntheticDistanceUsed: false,
        routeConfidence,
        currency: targetCurrency,
        listingCurrency,
        revenue: estRevenueConv ? money(estRevenueConv.value) : null,
        fuelLitres: existing.fuelLitres ?? null,
        knownCost: existing.totalCost,
        totalCost: existing.totalCost,
        profit: existing.profit,
        margin: existing.margin,
        breakEven: existing.breakEven ?? null,
        targetRevenue: existing.targetRevenue ?? null,
        costPerKm: existing.costPerKm ?? null,
        profitPerKm: existing.profitPerKm ?? null,
        profitPerDay: existing.profitPerDay,
        vehicleDays,
        coverage: existing.coverage,
        evidence: existing.evidence,
        missingCategories: existing.profit === null ? ['EXISTING_ESTIMATE_INCOMPLETE'] : [],
        estimateId: existing.id,
        estimateFresh: true,
        explanations: comparable ? ['FRESH_EXISTING_ESTIMATE'] : ['EXISTING_ESTIMATE_INCOMPLETE'],
        ...(cachedDi
          ? {
              decisionIntelligenceVersion: cachedDi.decisionIntelligenceVersion,
              costBehavior: cachedDi.costBehavior,
              negotiationThresholds: cachedDi.negotiationThresholds,
              breakEvenThresholds: cachedDi.breakEvenThresholds,
              recommendations: cachedDi.recommendations,
            }
          : {}),
        ...(cachedCalibrations ? { appliedCalibrations: [...cachedCalibrations] } : {}),
      };
    }
  }

  const parsedListingPrice = listing.terms.price !== null ? parseNonNegativeFiniteDecimal(listing.terms.price) : null;
  if (listing.terms.price === null || parsedListingPrice === null) {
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
    parsedListingPrice,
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
  const locationLoadedInvalid =
    location.loadedKm !== null
    && location.loadedKm !== undefined
    && parseNonNegativeFiniteDecimal(location.loadedKm) === null;
  const parsedLoadedKm = options.manualLoadedKm !== undefined
    ? parseNonNegativeFiniteDecimal(options.manualLoadedKm)
    : (location.loadedKm !== null && location.loadedKm !== undefined
      ? parseNonNegativeFiniteDecimal(location.loadedKm)
      : null);
  const hasLoadedRoadKm = parsedLoadedKm !== null && !locationLoadedInvalid;

  const parsedLocationEmptyKm = location.distanceKind !== 'UNAVAILABLE'
    ? parseNonNegativeFiniteDecimal(location.emptyKm)
    : null;
  const parsedManualEmptyKm = options.manualEmptyKm !== undefined
    ? parseNonNegativeFiniteDecimal(options.manualEmptyKm)
    : null;
  const effectiveEmptyKmDecimal = options.manualEmptyKm !== undefined
    ? parsedManualEmptyKm
    : parsedLocationEmptyKm;
  const hasExplicitEmptyRoadKm =
    location.distanceKind !== 'UNAVAILABLE'
    && parsedLocationEmptyKm !== null
    && effectiveEmptyKmDecimal !== null
    && (options.manualEmptyKm === undefined || parsedManualEmptyKm !== null);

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

  if (!hasLoadedRoadKm || !hasExplicitEmptyRoadKm || parsedLoadedKm === null || effectiveEmptyKmDecimal === null) {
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

  const loadedKmStr = parsedLoadedKm.toString();
  const emptyKmStr = effectiveEmptyKmDecimal.toString();
  const totalKmDec = parsedLoadedKm.add(effectiveEmptyKmDecimal);
  const autoDriveHoursDec = totalKmDec.div(72);
  const driveHours = options.driveHours ?? (autoDriveHoursDec.gte(1) ? autoDriveHoursDec.toFixed(2) : '1.00');
  const waitHours = options.waitHours ?? '2';
  const configuration = mapConfiguration(vehicle, trailer);

  // Reject U-class curves explicitly
  const curve = finance.curve && validSource(finance.curve.source, day) ? finance.curve : undefined;
  const emptyCurve = finance.emptyCurve && validSource(finance.emptyCurve.source, day) ? finance.emptyCurve : undefined;

  const engineInput: EngineInput = {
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
  };

  let result: CalculationResult;
  try {
    result = calculateTrip(engineInput);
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

  const di = evaluateDecisionIntelligence({ input: engineInput, result });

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
    estimateId: null,
    estimateFresh: false,
    explanations: [
      ...result.explanations,
      ...(curveClassU ? ['U_CLASS_CURVE_EXCLUDED'] : []),
      ...(syntheticUsed ? ['SHARED_SYNTHETIC_DISTANCE_NOT_COMPARABLE'] : []),
    ],
    decisionIntelligenceVersion: di.decisionIntelligenceVersion,
    costBehavior: di.costBehavior,
    negotiationThresholds: di.negotiationThresholds,
    breakEvenThresholds: di.breakEvenThresholds,
    recommendations: di.recommendations,
    ...(finance.appliedCalibrations ? { appliedCalibrations: [...finance.appliedCalibrations] } : {}),
  };
}

function buildLegLines(params: {
  templateLines: readonly CostInput[];
  legTotalKm: ReturnType<typeof decimal>;
  legTotalHours: ReturnType<typeof decimal>;
  legVehicleDays: ReturnType<typeof decimal>;
  baselineTotalKm?: ReturnType<typeof decimal>;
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
  const legTotalKmStr = legTotalKm.toDecimalPlaces(4).toString();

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
          quantity: legTotalKmStr,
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
        quantity: legTotalKmStr,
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
      if (isEmptyReturnOnly && legTotalKm.isZero()) {
        built.push({ ...entry, quantity: '0' });
      } else if (includeTripFixed) {
        // Outbound baseline keeps the caller's exact declared AdBlue quantity.
        built.push(entry);
      } else if (baselineTotalKm !== undefined && baselineTotalKm.gt(0) && entry.quantity !== undefined) {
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
    breakEvenDetourKm: null,
    breakEvenFuelPrice: null,
    incrementalFloorRate: null,
    costBehavior: null,
    negotiationThresholds: null,
    breakEvenThresholds: null,
    isHypothetical: true,
    realizedSavingsAllowed: false,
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

  const parsedReturnPrice = listing.terms.price !== null
    ? parseNonNegativeFiniteDecimal(listing.terms.price)
    : null;
  if (listing.terms.price === null || parsedReturnPrice === null) {
    missingReasons.push('RETURN_PRICE_MISSING');
  }

  const returnRevConv = parsedReturnPrice !== null
    ? convert(parsedReturnPrice, listing.terms.currency, targetCurrency, day, finance.exchange ?? [])
    : null;
  if (parsedReturnPrice !== null && !returnRevConv) {
    missingReasons.push('FX_MISSING');
  }

  if (options.syntheticDistanceUsed) {
    missingReasons.push('SHARED_SYNTHETIC_DISTANCE_NOT_COMPARABLE');
  }

  const locationLoadedInvalid =
    location.loadedKm !== null
    && location.loadedKm !== undefined
    && parseNonNegativeFiniteDecimal(location.loadedKm) === null;
  const parsedReturnLoadedKm = options.manualLoadedKm !== undefined
    ? parseNonNegativeFiniteDecimal(options.manualLoadedKm)
    : (location.loadedKm !== null && location.loadedKm !== undefined
      ? parseNonNegativeFiniteDecimal(location.loadedKm)
      : null);
  const returnLoadedKm = !locationLoadedInvalid ? parsedReturnLoadedKm : null;
  if (returnLoadedKm === null) {
    missingReasons.push('RETURN_ROAD_DISTANCE_MISSING');
  }

  const locationEmptyKm = location.distanceKind !== 'UNAVAILABLE'
    ? parseNonNegativeFiniteDecimal(location.emptyKm)
    : null;
  const manualEmptyKm = parseNonNegativeFiniteDecimal(options.manualEmptyKm);
  const returnApproachEmptyKm =
    options.manualEmptyKm !== undefined && manualEmptyKm === null
      ? null
      : (locationEmptyKm ?? manualEmptyKm);
  if (returnApproachEmptyKm === null) {
    missingReasons.push('RETURN_APPROACH_DISTANCE_MISSING');
  }

  const returnPostEmptyKm = parseNonNegativeFiniteDecimal(options.returnPostEmptyKm);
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

  const parsedBaselineRev = parseNonNegativeFiniteDecimal(baseline.revenue);
  const baselineRevConv = parsedBaselineRev !== null
    ? convert(parsedBaselineRev, baseline.currency, targetCurrency, day, finance.exchange ?? [])
    : null;
  if (!baselineRevConv) {
    missingReasons.push('BASELINE_FX_MISSING');
  }

  const baselinePayloadKg = options.baselinePayloadKg ?? baseline.payloadKg ?? null;
  if (baselinePayloadKg === null || !Number.isFinite(baselinePayloadKg) || baselinePayloadKg <= 0) {
    missingReasons.push('BASELINE_PAYLOAD_MISSING');
  }

  const outboundLoadedKm = parseNonNegativeFiniteDecimal(options.baselineLoadedKm ?? baseline.loadedKm);
  if (outboundLoadedKm === null) {
    missingReasons.push('BASELINE_LOADED_DISTANCE_MISSING');
  }

  const outboundEmptyKm = parseNonNegativeFiniteDecimal(options.baselineEmptyKm ?? baseline.emptyKm);
  if (outboundEmptyKm === null) {
    missingReasons.push('BASELINE_EMPTY_DISTANCE_MISSING');
  }

  const emptyReturnKm = parseNonNegativeFiniteDecimal(options.baselineEmptyReturnKm ?? baseline.emptyReturnKm ?? null);
  if (emptyReturnKm === null) {
    missingReasons.push('BASELINE_EMPTY_RETURN_DISTANCE_MISSING');
  }

  const outboundDriveHours = parseNonNegativeFiniteDecimal(baseline.driveHours);
  const outboundWaitHours = parseNonNegativeFiniteDecimal(baseline.waitHours);
  const outboundDays = parseNonNegativeFiniteDecimal(baseline.vehicleDays);
  const returnDaysStr = computeCommittedVehicleDays(
    listing.terms.pickup.start,
    listing.terms.delivery.end,
    options.vehicleDays,
  );
  const returnDays = parseNonNegativeFiniteDecimal(returnDaysStr);
  const parsedOptionDriveHours = options.driveHours !== undefined
    ? parseNonNegativeFiniteDecimal(options.driveHours)
    : undefined;
  const parsedOptionWaitHours = options.waitHours !== undefined
    ? parseNonNegativeFiniteDecimal(options.waitHours)
    : parseNonNegativeFiniteDecimal('2');

  if (
    outboundDriveHours === null
    || outboundWaitHours === null
    || outboundDays === null
    || returnDays === null
    || (options.driveHours !== undefined && parsedOptionDriveHours === null)
    || parsedOptionWaitHours === null
  ) {
    missingReasons.push('CPIE_INPUT_ERROR');
  }

  if (
    missingReasons.length > 0
    || !returnRevConv
    || !baselineRevConv
    || returnLoadedKm === null
    || returnApproachEmptyKm === null
    || returnPostEmptyKm === null
    || baselinePayloadKg === null
    || outboundLoadedKm === null
    || outboundEmptyKm === null
    || emptyReturnKm === null
    || outboundDriveHours === null
    || outboundWaitHours === null
    || outboundDays === null
    || returnDays === null
    || (options.driveHours !== undefined && parsedOptionDriveHours === null)
    || parsedOptionWaitHours === null
  ) {
    return failReturn(missingReasons, {
      revenueWithoutReturn: baselineRevConv ? money(baselineRevConv.value) : null,
      incrementalRevenue: returnRevConv ? money(returnRevConv.value) : null,
    });
  }

  const outboundTotalKm = outboundLoadedKm.add(outboundEmptyKm);

  const emptyReturnDriveHoursRaw = emptyReturnKm.div(72);
  const emptyReturnDriveHours = emptyReturnDriveHoursRaw.gte('0.5') ? emptyReturnDriveHoursRaw : decimal('0.5');
  const emptyReturnDaysRaw = emptyReturnKm.div(650);
  const emptyReturnDays = emptyReturnDaysRaw.gte('0.5') ? emptyReturnDaysRaw : decimal('0.5');

  const returnEmptyTotalKm = returnApproachEmptyKm.add(returnPostEmptyKm);
  const returnLegTotalKm = returnLoadedKm.add(returnEmptyTotalKm);
  const returnDriveHoursAuto = returnLegTotalKm.div(72);
  const returnDriveHours = parsedOptionDriveHours !== undefined && parsedOptionDriveHours !== null
    ? parsedOptionDriveHours
    : (returnDriveHoursAuto.gte(1) ? returnDriveHoursAuto : decimal(1));
  const returnWaitHours = parsedOptionWaitHours;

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

  const returnLoadedLines = buildLegLines({
    templateLines,
    legTotalKm: returnLegTotalKm,
    legTotalHours: returnDriveHours.add(returnWaitHours),
    legVehicleDays: returnDays,
    baselineTotalKm: outboundTotalKm,
    includeTripFixed: false,
    isEmptyReturnOnly: false,
    overrideTollAmount: options.returnTollAmount,
    currency: targetCurrency,
  });

  const returnLoadedEngineInput: EngineInput = {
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
    lines: returnLoadedLines,
    exchange: finance.exchange ?? [],
    tollIncludesCrossings: finance.tollIncludesCrossings ?? false,
    variableOnly: false,
  };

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
        legTotalHours: outboundDriveHours.add(outboundWaitHours),
        legVehicleDays: outboundDays,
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
        legTotalKm: emptyReturnKm,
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
    returnLoadedRes = calculateTrip(returnLoadedEngineInput);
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
  const driverLineTemplate = templateLines.find(l => l.category === 'DRIVER');
  const returnCostBehavior = classifyCostBehavior(returnLoadedRes.lines, {
    variableOnly: false,
    driverUnitHint: driverLineTemplate?.unit ?? null,
  });
  const returnNegotiationThresholds = computeNegotiationThresholds({
    costBehavior: returnCostBehavior,
    commission: finance.commission,
    targetMargin: finance.targetMargin,
    offeredRevenue: returnLoadedRes.revenue,
  });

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
      breakEvenDetourKm: null,
      breakEvenFuelPrice: null,
      incrementalFloorRate: returnNegotiationThresholds.incrementalFloorRate,
      costBehavior: returnCostBehavior,
      negotiationThresholds: returnNegotiationThresholds,
      breakEvenThresholds: null,
      isHypothetical: true,
      realizedSavingsAllowed: false,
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
  const incrementalFuelLitresDec =
    returnLoadedRes.fuelLitres && emptyReturnRes.fuelLitres
      ? decimal(returnLoadedRes.fuelLitres).sub(emptyReturnRes.fuelLitres)
      : null;
  const incrementalCommissionDec =
    returnLoadedRes.commission && emptyReturnRes.commission
      ? decimal(returnLoadedRes.commission).sub(emptyReturnRes.commission)
      : decimal(0);
  const incrementalNonCommCost = incrementalCost.sub(incrementalCommissionDec);
  const commRateDec = finance.commission !== undefined ? decimal(finance.commission) : null;
  const incrementalFloorRate =
    commRateDec !== null && commRateDec.gte(0) && commRateDec.lt(1)
      ? money((incrementalNonCommCost.gt(0) ? incrementalNonCommCost : decimal(0)).div(decimal(1).sub(commRateDec)))
      : null;

  const returnBreakEven = computeBreakEvenThresholds({
    input: returnLoadedEngineInput,
    result: {
      ...returnLoadedRes,
      profit: money(incrementalProfit),
      breakEven: incrementalFloorRate,
      fuelLitres:
        incrementalFuelLitresDec && incrementalFuelLitresDec.gt(0)
          ? incrementalFuelLitresDec.toFixed(6)
          : '0',
    },
  });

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
    incrementalFuelLitres: incrementalFuelLitresDec ? incrementalFuelLitresDec.toFixed(6) : null,
    incrementalKm: incrementalKm.toString(),
    savedEmptyKm: savedEmptyKm.toString(),
    incrementalCommission:
      returnLoadedRes.commission && emptyReturnRes.commission ? money(incrementalCommissionDec) : null,
    incrementalVehicleDays: incrementalVehicleDays.toFixed(2),
    fullTripProfit: money(profitB),
    missingReasons: [],
    doubleCountingChecked: true,
    breakEvenDetourKm: returnBreakEven.detourKm.maxAdditionalKm,
    breakEvenFuelPrice: returnBreakEven.fuelPrice.maxUnitPrice,
    incrementalFloorRate,
    costBehavior: returnCostBehavior,
    negotiationThresholds: returnNegotiationThresholds,
    breakEvenThresholds: returnBreakEven,
    isHypothetical: true,
    realizedSavingsAllowed: false,
  };
}
