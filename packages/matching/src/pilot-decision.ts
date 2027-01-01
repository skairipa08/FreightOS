import {
  analyzeTripSensitivity,
  buildExplainableRecommendations,
  calculateTrip,
  classifyCostBehavior,
  computeBreakEvenThresholds,
  computeNegotiationThresholds,
  convert,
  decimal,
  decisionIntelligenceVersion,
  evaluateRiskAdjustedProfitability,
  money,
  validSource,
  type CostBehaviorLineInput,
  type EngineInput,
} from '@freightos/cpie';
import type {
  AppliedCalibration,
  BreakEvenThresholds,
  CostBehaviorSummary,
  CostInput,
  Curve,
  Exchange,
  ExplainableRecommendation,
  MissingInputResolution,
  NegotiationThresholds,
  NextJobOpportunityCost,
  PilotDecisionEvaluateInput,
  PilotDecisionEvaluateResponse,
  RiskAdjustedProfitability,
  Source,
} from '@freightos/contracts';
import { evaluateConditionalWaitScenario } from './economics';
import type { MatchingVehicleInput } from './types';

export interface PilotDecisionDomainContext {
  vehicle: MatchingVehicleInput;
  trailer: MatchingVehicleInput | null;
  vehiclePlate: string;
  trailerPlate: string | null;
  curve?: Curve;
  emptyCurve?: Curve;
  fuelPrice?: string;
  fuelPriceCurrency?: 'EUR' | 'TRY' | 'USD' | 'GBP';
  fuelSource?: Source;
  driverHourlyCost?: string;
  driverCurrency?: 'EUR' | 'TRY' | 'USD' | 'GBP';
  driverSource?: Source;
  adBlue?: { ratio: string; price: string; currency: 'EUR' | 'TRY' | 'USD' | 'GBP'; source: Source };
  maintenancePerKm?: string;
  tyresPerKm?: string;
  commission?: string;
  commissionSource?: Source;
  companyFixedLines?: readonly CostInput[];
  exchange?: readonly Exchange[];
  appliedCalibrations?: readonly AppliedCalibration[];
  restrictedByRole?: boolean;
  evaluatedAtIso: string;
  decisionId?: string | null;
}

type OfferInput = PilotDecisionEvaluateInput['outboundTrip'];
type ScenarioResult = PilotDecisionEvaluateResponse['scenarios'][number];

function mapConfig(vehicle: MatchingVehicleInput, trailer: MatchingVehicleInput | null) {
  if (vehicle.type === 'TRACTOR') return trailer ? ('TRACTOR_TRAILER' as const) : ('TRACTOR_SOLO' as const);
  if (vehicle.type === 'RIGID') return 'RIGID' as const;
  return 'VAN' as const;
}

function buildLegCosts(params: {
  tollAmount?: string;
  tollSource?: Source;
  driveHours: string;
  driverHourlyCost?: string;
  driverCurrency?: 'EUR' | 'TRY' | 'USD' | 'GBP';
  driverSource?: Source;
  currency: 'EUR' | 'TRY' | 'USD' | 'GBP';
  day: string;
}): { lines: CostInput[]; missing: string[] } {
  const lines: CostInput[] = [];
  const missing: string[] = [];

  if (params.tollAmount !== undefined) {
    lines.push({
      category: 'TOLL',
      status: 'ESTIMATED',
      quantity: '1',
      unit: 'trip',
      unitPrice: params.tollAmount,
      currency: params.currency,
      source: params.tollSource ?? { label: 'USER_PROVIDED_TOLL', evidence: 'C', validOn: params.day },
    });
  } else {
    missing.push('TOLL');
    lines.push({
      category: 'TOLL',
      status: 'MISSING',
      reason: 'TOLL_NOT_PROVIDED',
    });
  }

  if (params.driverHourlyCost !== undefined) {
    lines.push({
      category: 'DRIVER',
      status: 'ESTIMATED',
      quantity: params.driveHours,
      unit: 'hour',
      unitPrice: params.driverHourlyCost,
      currency: params.driverCurrency ?? params.currency,
      source: params.driverSource ?? { label: 'USER_DRIVER_RATE', evidence: 'C', validOn: params.day },
    });
  } else {
    missing.push('DRIVER');
    lines.push({
      category: 'DRIVER',
      status: 'MISSING',
      reason: 'DRIVER_COST_MISSING',
    });
  }

  return { lines, missing };
}

function checkNextConfirmedJob(params: {
  legStartIso: string;
  outboundDriveHours: string;
  outboundWaitHours: string;
  scenarioDriveHours: string;
  scenarioWaitHours: string;
  nextJob: PilotDecisionEvaluateInput['nextConfirmedJob'];
  driverHistoryKnown: boolean;
  driverDailyUsedMinutes: number;
  qualifiesAsDailyRest?: boolean;
  isConditionalWait?: boolean;
}): ScenarioResult['nextJobFeasibility'] {
  if (!params.nextJob) {
    return {
      checked: false,
      status: 'UNVERIFIED_INPUTS',
      estimatedArrivalAt: null,
      slackMinutes: null,
      reasons: ['NO_NEXT_CONFIRMED_JOB_SPECIFIED'],
    };
  }

  const startMs = Date.parse(params.legStartIso);
  const latestMs = Date.parse(params.nextJob.pickupLatestAt);
  const approachDriveH =
    params.nextJob.approachDriveHours !== undefined ? decimal(params.nextJob.approachDriveHours) : null;
  const totalDriveMin = decimal(params.outboundDriveHours)
    .add(params.scenarioDriveHours)
    .add(approachDriveH ?? decimal(0))
    .mul(60)
    .toDecimalPlaces(0)
    .toNumber();
  const waitHoursDec = decimal(params.scenarioWaitHours);
  const totalWaitMin = decimal(params.outboundWaitHours)
    .add(waitHoursDec)
    .mul(60)
    .toDecimalPlaces(0)
    .toNumber();

  // Conservative EU 561 / AETR rest allowance: 45m break per 270m drive + 11h daily rest per 540m daily block.
  // If conditional wait qualifies as daily rest AND is >= 9h, it satisfies 1 daily rest block without double-deduction.
  const effectiveDailyOffset = params.driverHistoryKnown ? params.driverDailyUsedMinutes : 0;
  const cumulativeDriveForBreaks = totalDriveMin + effectiveDailyOffset;
  const mandatoryBreaks = Math.floor(Math.max(0, cumulativeDriveForBreaks - 1) / 270) * 45;
  const rawDailyRests = Math.floor(Math.max(0, cumulativeDriveForBreaks - 1) / 540) * 660;
  const dailyRestQualified = Boolean(params.qualifiesAsDailyRest) && waitHoursDec.gte(9);
  const mandatoryDailyRests = dailyRestQualified ? Math.max(0, rawDailyRests - 660) : rawDailyRests;

  const totalElapsedMin = totalDriveMin + totalWaitMin + mandatoryBreaks + mandatoryDailyRests;
  const etaMs = startMs + totalElapsedMin * 60_000;
  const slackMin = Math.round((latestMs - etaMs) / 60_000);
  const etaIso = new Date(etaMs).toISOString();

  const reasons: string[] = [];
  if (params.isConditionalWait) {
    reasons.push(dailyRestQualified ? 'CONDITIONAL_WAIT_COUNTED_AS_DAILY_REST' : 'CONDITIONAL_WAIT_NOT_DAILY_REST');
  }
  if (slackMin < 0) {
    reasons.push(`ESTIMATED_ARRIVAL_LATE_BY_${Math.abs(slackMin)}_MIN`);
    if (!params.driverHistoryKnown) reasons.push('DRIVER_TACHOGRAPH_HISTORY_UNVERIFIED');
    return {
      checked: true,
      status: 'INFEASIBLE',
      estimatedArrivalAt: etaIso,
      slackMinutes: slackMin,
      reasons,
    };
  }

  if (approachDriveH === null) {
    reasons.push('NEXT_JOB_APPROACH_DRIVE_HOURS_MISSING');
  }
  if (!params.driverHistoryKnown) {
    reasons.push('DRIVER_TACHOGRAPH_HISTORY_UNVERIFIED');
  }
  if (
    reasons.some(
      r => r === 'NEXT_JOB_APPROACH_DRIVE_HOURS_MISSING' || r === 'DRIVER_TACHOGRAPH_HISTORY_UNVERIFIED',
    )
  ) {
    return {
      checked: true,
      status: 'UNVERIFIED_INPUTS',
      estimatedArrivalAt: etaIso,
      slackMinutes: slackMin,
      reasons,
    };
  }

  if (slackMin <= 60) {
    reasons.push('TIGHT_BUFFER_UNDER_60_MIN');
    return {
      checked: true,
      status: 'AT_RISK',
      estimatedArrivalAt: etaIso,
      slackMinutes: slackMin,
      reasons,
    };
  }

  reasons.push('ARRIVAL_WITHIN_CONFIRMED_PICKUP_WINDOW');
  return {
    checked: true,
    status: 'FEASIBLE_VERIFIED',
    estimatedArrivalAt: etaIso,
    slackMinutes: slackMin,
    reasons,
  };
}

function evaluateLegWithCpie(params: {
  currency: 'EUR' | 'TRY' | 'USD' | 'GBP';
  day: string;
  revenue: string;
  offerCurrency: 'EUR' | 'TRY' | 'USD' | 'GBP';
  loadedKm: string;
  emptyKm: string;
  payloadKg: number;
  driveHours: string;
  waitHours: string;
  vehicleDays: string;
  tollAmount?: string;
  tollSource?: Source;
  context: PilotDecisionDomainContext;
}) {
  const { context, currency, day } = params;
  const config = mapConfig(context.vehicle, context.trailer);
  const legCosts = buildLegCosts({
    tollAmount: params.tollAmount,
    tollSource: params.tollSource,
    driveHours: params.driveHours,
    driverHourlyCost: params.context.driverHourlyCost ?? undefined,
    driverCurrency: params.context.driverCurrency,
    driverSource: params.context.driverSource,
    currency,
    day,
  });

  const missing = [...legCosts.missing];
  if (!context.curve) missing.push('FUEL_CURVE');
  if (!context.fuelPrice) missing.push('FUEL_PRICE');
  const convertedRev = convert(
    decimal(params.revenue),
    params.offerCurrency,
    currency,
    day,
    context.exchange ?? [],
  );
  if (params.offerCurrency !== currency && !convertedRev) {
    missing.push('FX_MISSING');
  }

  const fixedLines = (context.companyFixedLines ?? []).filter(
    l => l.category !== 'TOLL' && l.category !== 'DRIVER' && l.category !== 'FUEL',
  );
  const totalKm = decimal(params.loadedKm).add(params.emptyKm);
  const varLines: CostInput[] = [];
  const varSource: Source = context.fuelSource ?? { label: 'COMPANY_POLICY', evidence: 'C', validOn: day };
  if (context.maintenancePerKm !== undefined) {
    varLines.push({
      category: 'MAINT',
      status: 'ESTIMATED',
      quantity: totalKm.toFixed(2),
      unit: 'km',
      unitPrice: context.maintenancePerKm,
      currency,
      source: varSource,
    });
  }
  if (context.tyresPerKm !== undefined) {
    varLines.push({
      category: 'TYRE',
      status: 'ESTIMATED',
      quantity: totalKm.toFixed(2),
      unit: 'km',
      unitPrice: context.tyresPerKm,
      currency,
      source: varSource,
    });
  }
  const allLines = [...legCosts.lines, ...varLines, ...fixedLines];
  const hasFixed = fixedLines.some(l => l.status !== 'MISSING' && l.status !== 'NOT_APPLICABLE');

  const engineInput: EngineInput = {
    currency,
    date: day,
    revenue: convertedRev ? money(convertedRev.value) : '0',
    loadedKm: params.loadedKm,
    emptyKm: params.emptyKm,
    payloadKg: String(params.payloadKg),
    driveHours: params.driveHours,
    waitHours: params.waitHours,
    vehicleDays: params.vehicleDays,
    configuration: config,
    curve: context.curve,
    emptyCurve: context.emptyCurve ?? context.curve,
    fuelPrice: context.fuelPrice,
    fuelPriceCurrency: context.fuelPriceCurrency ?? currency,
    fuelSource: context.fuelSource ?? (context.fuelPrice ? { label: 'USER_FUEL_PRICE', evidence: 'C', validOn: day } : undefined),
    adBlue: context.adBlue,
    commission: context.commission,
    commissionSource: context.commissionSource,
    lines: allLines,
    exchange: context.exchange ?? [],
    tollIncludesCrossings: false,
    variableOnly: !hasFixed,
  };

  const calc = calculateTrip(engineInput);

  const cpieMissing = calc.lines.filter(l => l.status === 'MISSING').map(l => l.category);
  const uniqueMissing = [...new Set([...missing, ...cpieMissing])];
  const comparable = uniqueMissing.length === 0 && calc.totalCost !== null && calc.profit !== null;
  const economicScope: ScenarioResult['economicScope'] = comparable
    ? (hasFixed ? 'FULL' : 'VARIABLE')
    : 'UNAVAILABLE';

  return { calc, engineInput, missing: uniqueMissing, comparable, economicScope };
}

function mergeLinesByCategory(lines: readonly CostInput[]): CostInput[] {
  const grouped = new Map<CostInput['category'], CostInput[]>();
  for (const l of lines) {
    const arr = grouped.get(l.category);
    if (arr) arr.push(l);
    else grouped.set(l.category, [l]);
  }
  const merged: CostInput[] = [];
  for (const [category, rows] of grouped.entries()) {
    if (rows.length === 1) {
      merged.push(rows[0]);
      continue;
    }
    const missing = rows.find(r => r.status === 'MISSING');
    if (missing) {
      merged.push(missing);
      continue;
    }
    const active = rows.filter(r => r.status !== 'NOT_APPLICABLE');
    if (active.length === 0) {
      merged.push(rows[0]);
      continue;
    }
    const first = active[0];
    if (active.every(r => r.unit === first.unit && r.unitPrice === first.unitPrice && r.currency === first.currency)) {
      const totalQty = active.reduce((s, r) => s.add(r.quantity ?? '0'), decimal(0));
      merged.push({
        ...first,
        quantity: totalQty.toFixed(4).replace(/\.?0+$/, '') || '0',
      });
    } else {
      const totalAmt = active.reduce(
        (s, r) => s.add(decimal(r.quantity ?? '0').mul(r.unitPrice ?? '0')),
        decimal(0),
      );
      merged.push({
        category,
        status: first.status,
        quantity: '1',
        unit: 'trip',
        unitPrice: money(totalAmt),
        currency: first.currency,
        source: first.source,
      });
    }
  }
  return merged;
}

function computeNextJobOpportunityCost(params: {
  nextJob: PilotDecisionEvaluateInput['nextConfirmedJob'];
  nextJobFeasibility: ScenarioResult['nextJobFeasibility'];
  tripCurrency: 'EUR' | 'TRY' | 'USD' | 'GBP';
  tripTaxBasis: 'NET' | 'GROSS';
  day: string;
  exchange: readonly Exchange[];
  totalTripProfit: string | null;
  incrementalContributionProfit: string | null;
  isViewer: boolean;
}): NextJobOpportunityCost | null {
  if (params.isViewer) return null;

  if (!params.nextJob || params.nextJobFeasibility.status === 'FEASIBLE_VERIFIED') {
    return {
      status: 'NONE',
      reason: null,
      estimatedLostContribution: '0.00',
      penaltyOrReplacementCost: '0.00',
      totalOpportunityCost: '0.00',
      opportunityAdjustedIncrementalProfit: params.incrementalContributionProfit,
      opportunityAdjustedProfit: params.totalTripProfit,
      isHypothetical: true,
      realizedSavingsAllowed: false,
    };
  }

  if (params.nextJobFeasibility.status === 'UNVERIFIED_INPUTS') {
    return {
      status: 'UNAVAILABLE_ECONOMICS',
      reason: 'NEXT_JOB_TIMING_UNVERIFIED',
      estimatedLostContribution: null,
      penaltyOrReplacementCost: null,
      totalOpportunityCost: null,
      opportunityAdjustedIncrementalProfit: null,
      opportunityAdjustedProfit: null,
      isHypothetical: true,
      realizedSavingsAllowed: false,
    };
  }

  const jobTaxBasis = params.nextJob.taxBasis ?? params.tripTaxBasis;
  if (jobTaxBasis !== params.tripTaxBasis) {
    return {
      status: 'UNAVAILABLE_ECONOMICS',
      reason: 'TAX_BASIS_MISMATCH',
      estimatedLostContribution: null,
      penaltyOrReplacementCost: null,
      totalOpportunityCost: null,
      opportunityAdjustedIncrementalProfit: null,
      opportunityAdjustedProfit: null,
      isHypothetical: true,
      realizedSavingsAllowed: false,
    };
  }

  if (params.nextJob.confirmedRevenue === undefined || params.nextJob.estimatedVariableCost === undefined) {
    return {
      status: 'UNAVAILABLE_ECONOMICS',
      reason: 'NEXT_JOB_ECONOMICS_MISSING',
      estimatedLostContribution: null,
      penaltyOrReplacementCost: null,
      totalOpportunityCost: null,
      opportunityAdjustedIncrementalProfit: null,
      opportunityAdjustedProfit: null,
      isHypothetical: true,
      realizedSavingsAllowed: false,
    };
  }

  const jobCurrency = params.nextJob.currency ?? params.tripCurrency;
  const convRev = convert(
    decimal(params.nextJob.confirmedRevenue),
    jobCurrency,
    params.tripCurrency,
    params.day,
    params.exchange,
  );
  const convVar = convert(
    decimal(params.nextJob.estimatedVariableCost),
    jobCurrency,
    params.tripCurrency,
    params.day,
    params.exchange,
  );
  const convLate = convert(
    decimal(params.nextJob.latePenaltyAmount ?? '0'),
    jobCurrency,
    params.tripCurrency,
    params.day,
    params.exchange,
  );
  const convRepl = convert(
    decimal(params.nextJob.replacementCarrierCostDelta ?? '0'),
    jobCurrency,
    params.tripCurrency,
    params.day,
    params.exchange,
  );

  if (!convRev || !convVar || !convLate || !convRepl) {
    return {
      status: 'UNAVAILABLE_ECONOMICS',
      reason: 'FX_MISSING',
      estimatedLostContribution: null,
      penaltyOrReplacementCost: null,
      totalOpportunityCost: null,
      opportunityAdjustedIncrementalProfit: null,
      opportunityAdjustedProfit: null,
      isHypothetical: true,
      realizedSavingsAllowed: false,
    };
  }

  const rawLost = convRev.value.sub(convVar.value);
  const lostContribution = rawLost.gt(0) ? rawLost : decimal(0);
  const penaltyOrReplacement = convLate.value.add(convRepl.value);
  const totalOppCost = lostContribution.add(penaltyOrReplacement);

  const oppAdjInc =
    params.incrementalContributionProfit !== null
      ? money(decimal(params.incrementalContributionProfit).sub(totalOppCost))
      : null;
  const oppAdjTotal =
    params.totalTripProfit !== null
      ? money(decimal(params.totalTripProfit).sub(totalOppCost))
      : null;

  return {
    status: params.nextJobFeasibility.status === 'INFEASIBLE' ? 'MISSED_CONFIRMED_TRIP' : 'AT_RISK_EXPOSURE',
    reason: null,
    estimatedLostContribution: money(lostContribution),
    penaltyOrReplacementCost: money(penaltyOrReplacement),
    totalOpportunityCost: money(totalOppCost),
    opportunityAdjustedIncrementalProfit: oppAdjInc,
    opportunityAdjustedProfit: oppAdjTotal,
    isHypothetical: true,
    realizedSavingsAllowed: false,
  };
}

export function evaluatePilotDecision(
  input: PilotDecisionEvaluateInput,
  context: PilotDecisionDomainContext,
): PilotDecisionEvaluateResponse {
  const day = input.horizonStartAt.slice(0, 10);
  const horizonMs = Math.max(86_400_000 * 0.5, Date.parse(input.horizonEndAt) - Date.parse(input.horizonStartAt));
  const vehicleDays = decimal(horizonMs).div(86_400_000).toFixed(2);
  const isViewer = Boolean(context.restrictedByRole);

  const equipmentWarnings: string[] = [];
  if (input.outboundTrip.adr || input.returnOffer?.adr || input.alternativeOffer?.adr) {
    equipmentWarnings.push('ADR_OUTSIDE_INITIAL_PILOT_SCOPE');
  }
  if (context.vehicle.type !== 'TRACTOR' || !context.trailer) {
    equipmentWarnings.push('EQUIPMENT_OUTSIDE_STANDARD_TRACTOR_TRAILER_SCOPE');
  }

  const effectiveExchange = input.exchange.length > 0 ? input.exchange : (context.exchange ?? []);
  const effectiveContext: PilotDecisionDomainContext = {
    ...context,
    fuelPrice: input.fuelPrice ?? context.fuelPrice,
    fuelPriceCurrency: input.currency,
    fuelSource: input.fuelPriceSource ?? context.fuelSource,
    driverHourlyCost: input.driverHourlyCost ?? context.driverHourlyCost,
    driverCurrency: input.currency,
    exchange: effectiveExchange,
  };

  // Outbound leg evaluated once — never double-counted and never mutated across return scenarios
  const outboundLoaded = decimal(input.outboundTrip.loadedRoadKm);
  const outboundApproach = decimal(input.outboundTrip.approachRoadKm);
  const outboundEval = evaluateLegWithCpie({
    currency: input.currency,
    day,
    revenue: input.outboundTrip.revenue,
    offerCurrency: input.outboundTrip.currency,
    loadedKm: outboundLoaded.toFixed(2),
    emptyKm: outboundApproach.toFixed(2),
    payloadKg: input.outboundTrip.payloadKg,
    driveHours: input.outboundTrip.driveHours,
    waitHours: input.outboundTrip.waitHours,
    vehicleDays: '1.00',
    tollAmount: input.outboundTrip.tollAmount,
    tollSource: input.outboundTrip.tollSource,
    context: effectiveContext,
  });

  type BuiltScenarioMeta = {
    result: ScenarioResult;
    categoryAmounts: Map<string, string>;
    combinedEngineInput: EngineInput;
    combinedResultCalc: ReturnType<typeof calculateTrip>;
    rawProfit: string | null;
    costBehavior: CostBehaviorSummary;
    negotiationThresholds: NegotiationThresholds;
    breakEvenThresholds: BreakEvenThresholds;
  };

  const buildCombinedDecisionArtifacts = (params: {
    legEval: ReturnType<typeof evaluateLegWithCpie>;
    totalLoaded: ReturnType<typeof decimal>;
    totalEmpty: ReturnType<typeof decimal>;
    combinedRevenue: ReturnType<typeof decimal>;
    combinedTotalCost: ReturnType<typeof decimal> | null;
    totalTripProfit: ReturnType<typeof decimal> | null;
    legDriveHours: string;
    legWaitHours: string;
    extraLines?: readonly CostInput[];
    extraBehaviorLines?: readonly CostBehaviorLineInput[];
    payloadKg: number;
  }) => {
    const combinedLines: CostBehaviorLineInput[] = [
      ...outboundEval.calc.lines,
      ...params.legEval.calc.lines,
      ...(params.extraBehaviorLines ?? []),
    ];
    const costBehavior = classifyCostBehavior(combinedLines, {
      variableOnly: outboundEval.engineInput.variableOnly && params.legEval.engineInput.variableOnly,
      driverUnitHint: effectiveContext.driverHourlyCost !== undefined ? 'hour' : null,
    });
    const negotiationThresholds = computeNegotiationThresholds({
      costBehavior,
      commission: effectiveContext.commission,
      targetMargin: input.targetMargin ?? '0.15',
      offeredRevenue: money(params.combinedRevenue),
    });

    const mergedInputLines = mergeLinesByCategory([
      ...outboundEval.engineInput.lines,
      ...params.legEval.engineInput.lines,
      ...(params.extraLines ?? []),
    ]);
    const totalDrive = decimal(input.outboundTrip.driveHours).add(params.legDriveHours);
    const totalWait = decimal(input.outboundTrip.waitHours).add(params.legWaitHours);
    const combinedEngineInput: EngineInput = {
      ...outboundEval.engineInput,
      revenue: money(params.combinedRevenue),
      loadedKm: params.totalLoaded.toFixed(2),
      emptyKm: params.totalEmpty.toFixed(2),
      payloadKg: String(params.payloadKg),
      driveHours: totalDrive.toFixed(2),
      waitHours: totalWait.toFixed(2),
      vehicleDays,
      targetMargin: input.targetMargin,
      lines: mergedInputLines,
      variableOnly: outboundEval.engineInput.variableOnly && params.legEval.engineInput.variableOnly,
    };

    const combinedFuelLitres =
      outboundEval.calc.fuelLitres !== null && params.legEval.calc.fuelLitres !== null
        ? decimal(outboundEval.calc.fuelLitres).add(params.legEval.calc.fuelLitres).toFixed(6)
        : null;
    const combinedResultCalc: ReturnType<typeof calculateTrip> = {
      ...outboundEval.calc,
      distanceKm: params.totalLoaded.add(params.totalEmpty).toString(),
      fuelLitres: combinedFuelLitres,
      revenue: money(params.combinedRevenue),
      totalCost: params.combinedTotalCost ? money(params.combinedTotalCost) : null,
      profit: params.totalTripProfit ? money(params.totalTripProfit) : null,
      breakEven: negotiationThresholds.fullCostBreakEvenRate,
      targetRevenue: negotiationThresholds.targetMarginRate,
      lines: outboundEval.calc.lines,
    };
    const breakEvenThresholds = computeBreakEvenThresholds({
      input: combinedEngineInput,
      result: combinedResultCalc,
    });

    return { costBehavior, negotiationThresholds, breakEvenThresholds, combinedEngineInput, combinedResultCalc };
  };

  const buildScenario = (params: {
    scenarioKey: ScenarioResult['scenarioKey'];
    label: string;
    legOffer?: OfferInput;
    emptyLegKm?: string;
    emptyLegDriveH?: string;
    emptyLegToll?: string;
    emptyLegTollSource?: Source;
    roadSource?: Source;
  }): BuiltScenarioMeta => {
    const legRevenue = params.legOffer ? params.legOffer.revenue : '0.00';
    const legOfferCurrency = params.legOffer ? params.legOffer.currency : input.currency;
    const legLoadedKm = params.legOffer ? decimal(params.legOffer.loadedRoadKm) : decimal(0);
    const legEmptyKm = params.legOffer
      ? decimal(params.legOffer.approachRoadKm).add(params.legOffer.postDeliveryEmptyRoadKm)
      : decimal(params.emptyLegKm ?? '0');
    const legDriveHours = params.legOffer ? params.legOffer.driveHours : (params.emptyLegDriveH ?? '0');
    const legWaitHours = params.legOffer ? params.legOffer.waitHours : '0';

    const legEval = evaluateLegWithCpie({
      currency: input.currency,
      day,
      revenue: legRevenue,
      offerCurrency: legOfferCurrency,
      loadedKm: legLoadedKm.toFixed(2),
      emptyKm: legEmptyKm.toFixed(2),
      payloadKg: params.legOffer?.payloadKg ?? 0,
      driveHours: legDriveHours,
      waitHours: legWaitHours,
      vehicleDays,
      tollAmount: params.legOffer ? params.legOffer.tollAmount : params.emptyLegToll,
      tollSource: params.legOffer ? params.legOffer.tollSource : params.emptyLegTollSource,
      context: effectiveContext,
    });

    const totalLoaded = outboundLoaded.add(legLoadedKm);
    const totalEmpty = outboundApproach.add(legEmptyKm);
    const totalDist = totalLoaded.add(totalEmpty);

    const combinedKnownCost = decimal(outboundEval.calc.knownCost).add(legEval.calc.knownCost);
    const combinedRevenue = decimal(outboundEval.calc.revenue).add(legEval.calc.revenue);
    const allMissing = [...new Set([...outboundEval.missing, ...legEval.missing])];
    const comparable = outboundEval.comparable && legEval.comparable && allMissing.length === 0;
    const economicScope: ScenarioResult['economicScope'] = comparable
      ? (outboundEval.economicScope === 'FULL' && legEval.economicScope === 'FULL' ? 'FULL' : 'VARIABLE')
      : 'UNAVAILABLE';

    const combinedTotalCost = comparable && outboundEval.calc.totalCost !== null && legEval.calc.totalCost !== null
      ? decimal(outboundEval.calc.totalCost).add(legEval.calc.totalCost)
      : null;
    const totalTripProfit = combinedTotalCost !== null ? combinedRevenue.sub(combinedTotalCost) : null;

    const categoryAmounts = new Map<string, string>();
    for (const line of [...outboundEval.calc.lines, ...legEval.calc.lines]) {
      if (line.amount !== null) {
        const prev = decimal(categoryAmounts.get(line.category) ?? '0');
        categoryAmounts.set(line.category, money(prev.add(line.amount)));
      }
    }

    const totalForShare = combinedTotalCost && combinedTotalCost.gt(0) ? combinedTotalCost : combinedKnownCost;
    const topCostDrivers = [...categoryAmounts.entries()]
      .map(([category, amount]) => ({
        category,
        amount,
        sharePct: totalForShare.gt(0) ? decimal(amount).div(totalForShare).mul(100).toFixed(1) : '0.0',
      }))
      .sort((a, b) => decimal(b.amount).cmp(a.amount))
      .slice(0, 4);

    const nextJobFeasibility = checkNextConfirmedJob({
      legStartIso: input.horizonStartAt,
      outboundDriveHours: input.outboundTrip.driveHours,
      outboundWaitHours: input.outboundTrip.waitHours,
      scenarioDriveHours: legDriveHours,
      scenarioWaitHours: legWaitHours,
      nextJob: input.nextConfirmedJob,
      driverHistoryKnown: input.driverHistoryKnown,
      driverDailyUsedMinutes: input.driverDailyUsedMinutes,
    });

    const warnings = [...equipmentWarnings];
    if (params.legOffer && !params.legOffer.isConfirmedContract) {
      warnings.push('OFFER_UNCONFIRMED_NOT_GUARANTEED_REVENUE');
    }
    if (input.taxBasis === 'GROSS') {
      warnings.push('TAX_BASIS_GROSS_REQUIRES_VAT_CONSISTENCY');
    }
    if (params.roadSource && !validSource(params.roadSource, day)) {
      warnings.push('ROAD_SOURCE_EXPIRED_OR_UNVERIFIED');
    }

    const artifacts = buildCombinedDecisionArtifacts({
      legEval,
      totalLoaded,
      totalEmpty,
      combinedRevenue,
      combinedTotalCost,
      totalTripProfit,
      legDriveHours,
      legWaitHours,
      payloadKg: params.legOffer?.payloadKg ?? input.outboundTrip.payloadKg,
    });

    const rawProfit = totalTripProfit ? money(totalTripProfit) : null;

    return {
      categoryAmounts,
      rawProfit,
      ...artifacts,
      result: {
        scenarioKey: params.scenarioKey,
        label: params.label,
        comparable,
        economicScope,
        dataSourceKind: 'USER_PROVIDED',
        totalDistanceKm: totalDist.toFixed(1),
        driveAndWaitMinutes: decimal(input.outboundTrip.driveHours)
          .add(input.outboundTrip.waitHours)
          .add(legDriveHours)
          .add(legWaitHours)
          .mul(60)
          .toDecimalPlaces(0)
          .toNumber(),
        emptyDistanceKm: totalEmpty.toFixed(1),
        loadedDistanceKm: totalLoaded.toFixed(1),
        totalCost: isViewer ? null : (combinedTotalCost ? money(combinedTotalCost) : null),
        knownCost: isViewer ? '0.00' : money(combinedKnownCost),
        revenue: isViewer ? '0.00' : money(combinedRevenue),
        totalTripProfit: isViewer ? null : rawProfit,
        incrementalContributionProfit: null,
        profitPerVehicleDay: isViewer
          ? null
          : (totalTripProfit ? money(totalTripProfit.div(decimal(vehicleDays))) : null),
        missingCosts: allMissing,
        topCostDrivers: isViewer ? [] : topCostDrivers,
        nextJobFeasibility,
        warnings,
        costBehavior: isViewer ? null : artifacts.costBehavior,
        negotiationThresholds: isViewer ? null : artifacts.negotiationThresholds,
        breakEvenThresholds: isViewer ? null : artifacts.breakEvenThresholds,
        conditionalWaitDetails: null,
        nextJobOpportunityCost: null,
      },
    };
  };

  const emptyBuilt = buildScenario({
    scenarioKey: 'RETURN_EMPTY',
    label: 'Boş Dönüş (Baz Senaryo)',
    emptyLegKm: input.emptyReturnRoadKm,
    emptyLegDriveH: input.emptyReturnDriveHours,
    emptyLegToll: input.emptyReturnTollAmount,
    emptyLegTollSource: input.emptyReturnTollSource,
    roadSource: input.emptyReturnRoadSource,
  });

  const builtList: BuiltScenarioMeta[] = [emptyBuilt];
  if (input.returnOffer) {
    builtList.push(
      buildScenario({
        scenarioKey: 'ACCEPT_RETURN_OFFER',
        label: input.returnOffer.label,
        legOffer: input.returnOffer,
        roadSource: input.returnOffer.roadSource,
      }),
    );
  }
  if (input.alternativeOffer) {
    builtList.push(
      buildScenario({
        scenarioKey: 'ALTERNATIVE_OFFER',
        label: input.alternativeOffer.label,
        legOffer: input.alternativeOffer,
        roadSource: input.alternativeOffer.roadSource,
      }),
    );
  }

  if (input.conditionalWait) {
    const cw = input.conditionalWait;
    const cwLoadedKm = decimal(cw.expectedLoadedKm);
    const cwEmptyKm = decimal(cw.expectedApproachKm).add(cw.expectedPostEmptyKm);
    const cwEval = evaluateLegWithCpie({
      currency: input.currency,
      day,
      revenue: cw.expectedReturnRevenue,
      offerCurrency: cw.expectedReturnCurrency ?? input.currency,
      loadedKm: cwLoadedKm.toFixed(2),
      emptyKm: cwEmptyKm.toFixed(2),
      payloadKg: cw.expectedPayloadKg ?? input.outboundTrip.payloadKg,
      driveHours: cw.expectedDriveHours,
      waitHours: '0',
      vehicleDays,
      tollAmount: cw.expectedTollAmount,
      tollSource: cw.expectedTollSource,
      context: effectiveContext,
    });

    const dailyFixedLines = (effectiveContext.companyFixedLines ?? []).filter(
      l => l.unit === 'day' && l.status !== 'MISSING' && l.status !== 'NOT_APPLICABLE' && l.unitPrice !== undefined,
    );
    let dailyFixedRateDec = decimal(0);
    for (const fl of dailyFixedLines) {
      const conv = convert(decimal(fl.unitPrice!), fl.currency ?? input.currency, input.currency, day, effectiveExchange);
      if (conv) dailyFixedRateDec = dailyFixedRateDec.add(conv.value);
    }

    const grossReturnProfit =
      outboundEval.comparable && cwEval.comparable && outboundEval.calc.totalCost !== null && cwEval.calc.totalCost !== null
        ? money(
            decimal(outboundEval.calc.revenue)
              .add(cwEval.calc.revenue)
              .sub(outboundEval.calc.totalCost)
              .sub(cwEval.calc.totalCost),
          )
        : null;

    const waitDetails = evaluateConditionalWaitScenario({
      waitHours: cw.waitHours,
      qualifiesAsDailyRest: cw.qualifiesAsDailyRest,
      emptyReturnBaselineProfit: emptyBuilt.rawProfit,
      grossReturnFoundProfit: grossReturnProfit,
      waitParkingFee: cw.waitParkingFee,
      waitHourlyDriverCost: cw.waitHourlyDriverCost ?? effectiveContext.driverHourlyCost,
      waitIdleLitresPerHour: cw.waitIdleLitresPerHour,
      fuelPrice: effectiveContext.fuelPrice,
      fuelPriceCurrency: effectiveContext.fuelPriceCurrency ?? input.currency,
      fuelSource: effectiveContext.fuelSource,
      dailyFixedRate: dailyFixedRateDec.gt(0) ? money(dailyFixedRateDec) : undefined,
      currency: input.currency,
      day,
      exchange: effectiveExchange,
      successProbability: cw.successProbability,
      restrictedByRole: isViewer,
    });

    const totalLoaded = outboundLoaded.add(cwLoadedKm);
    const totalEmpty = outboundApproach.add(cwEmptyKm);
    const totalDist = totalLoaded.add(totalEmpty);
    const combinedRevenue = decimal(outboundEval.calc.revenue).add(cwEval.calc.revenue);
    const waitCostDec = waitDetails.waitCost !== null ? decimal(waitDetails.waitCost) : null;
    const combinedKnownCost = decimal(outboundEval.calc.knownCost)
      .add(cwEval.calc.knownCost)
      .add(waitCostDec ?? decimal(0));
    const allMissing = [...new Set([...outboundEval.missing, ...cwEval.missing, ...waitDetails.missingWaitInputs])];
    const comparable =
      outboundEval.comparable
      && cwEval.comparable
      && emptyBuilt.result.comparable
      && waitDetails.missingWaitInputs.length === 0
      && waitCostDec !== null
      && waitDetails.expectedRiskAdjustedProfit !== null;
    const economicScope: ScenarioResult['economicScope'] = comparable
      ? (outboundEval.economicScope === 'FULL' && cwEval.economicScope === 'FULL' ? 'FULL' : 'VARIABLE')
      : 'UNAVAILABLE';
    const combinedTotalCost =
      comparable && outboundEval.calc.totalCost !== null && cwEval.calc.totalCost !== null && waitCostDec !== null
        ? decimal(outboundEval.calc.totalCost).add(cwEval.calc.totalCost).add(waitCostDec)
        : null;
    const expectedProfitDec =
      comparable && waitDetails.expectedRiskAdjustedProfit !== null
        ? decimal(waitDetails.expectedRiskAdjustedProfit)
        : null;

    const categoryAmounts = new Map<string, string>();
    for (const line of [...outboundEval.calc.lines, ...cwEval.calc.lines]) {
      if (line.amount !== null) {
        const prev = decimal(categoryAmounts.get(line.category) ?? '0');
        categoryAmounts.set(line.category, money(prev.add(line.amount)));
      }
    }
    if (waitCostDec !== null && waitCostDec.gt(0)) {
      categoryAmounts.set('WAIT', money(decimal(categoryAmounts.get('WAIT') ?? '0').add(waitCostDec)));
    }
    const totalForShare = combinedTotalCost && combinedTotalCost.gt(0) ? combinedTotalCost : combinedKnownCost;
    const topCostDrivers = [...categoryAmounts.entries()]
      .map(([category, amount]) => ({
        category,
        amount,
        sharePct: totalForShare.gt(0) ? decimal(amount).div(totalForShare).mul(100).toFixed(1) : '0.0',
      }))
      .sort((a, b) => decimal(b.amount).cmp(a.amount))
      .slice(0, 4);

    const nextJobFeasibility = checkNextConfirmedJob({
      legStartIso: input.horizonStartAt,
      outboundDriveHours: input.outboundTrip.driveHours,
      outboundWaitHours: input.outboundTrip.waitHours,
      scenarioDriveHours: cw.expectedDriveHours,
      scenarioWaitHours: cw.waitHours,
      nextJob: input.nextConfirmedJob,
      driverHistoryKnown: input.driverHistoryKnown,
      driverDailyUsedMinutes: input.driverDailyUsedMinutes,
      qualifiesAsDailyRest: cw.qualifiesAsDailyRest,
      isConditionalWait: true,
    });

    const waitExtraLines: CostInput[] = [];
    const waitExtraBehaviorLines: CostBehaviorLineInput[] = [];
    if (waitCostDec !== null && waitCostDec.gt(0)) {
      waitExtraLines.push({
        category: 'WAIT',
        status: 'ESTIMATED',
        quantity: '1',
        unit: 'trip',
        unitPrice: money(waitCostDec),
        currency: input.currency,
        source: { label: 'CONDITIONAL_WAIT_SCENARIO', evidence: 'C', validOn: day },
      });
      waitExtraBehaviorLines.push({
        category: 'WAIT',
        status: 'ESTIMATED',
        unit: 'trip',
        amount: money(waitCostDec),
      });
    } else if (waitDetails.missingWaitInputs.length > 0) {
      waitExtraLines.push({
        category: 'WAIT',
        status: 'MISSING',
        reason: waitDetails.missingWaitInputs[0],
      });
      waitExtraBehaviorLines.push({
        category: 'WAIT',
        status: 'MISSING',
        unit: null,
        amount: null,
      });
    }

    const artifacts = buildCombinedDecisionArtifacts({
      legEval: cwEval,
      totalLoaded,
      totalEmpty,
      combinedRevenue,
      combinedTotalCost,
      totalTripProfit: expectedProfitDec,
      legDriveHours: cw.expectedDriveHours,
      legWaitHours: cw.waitHours,
      extraLines: waitExtraLines,
      extraBehaviorLines: waitExtraBehaviorLines,
      payloadKg: cw.expectedPayloadKg ?? input.outboundTrip.payloadKg,
    });

    const warnings = [...equipmentWarnings, 'OFFER_UNCONFIRMED_NOT_GUARANTEED_REVENUE'];
    if (comparable) warnings.push('CONDITIONAL_WAIT_EXPECTED_VALUE_IS_RISK_ADJUSTED');
    if (input.taxBasis === 'GROSS') warnings.push('TAX_BASIS_GROSS_REQUIRES_VAT_CONSISTENCY');

    const rawProfit = expectedProfitDec ? money(expectedProfitDec) : null;
    builtList.push({
      categoryAmounts,
      rawProfit,
      ...artifacts,
      result: {
        scenarioKey: 'CONDITIONAL_WAIT_FOR_RETURN',
        label: `Koşullu Bekleme (${cw.waitHours}s) + Dönüş`,
        comparable,
        economicScope,
        dataSourceKind: 'USER_PROVIDED',
        totalDistanceKm: totalDist.toFixed(1),
        driveAndWaitMinutes: decimal(input.outboundTrip.driveHours)
          .add(input.outboundTrip.waitHours)
          .add(cw.expectedDriveHours)
          .add(cw.waitHours)
          .mul(60)
          .toDecimalPlaces(0)
          .toNumber(),
        emptyDistanceKm: totalEmpty.toFixed(1),
        loadedDistanceKm: totalLoaded.toFixed(1),
        totalCost: isViewer ? null : (combinedTotalCost ? money(combinedTotalCost) : null),
        knownCost: isViewer ? '0.00' : money(combinedKnownCost),
        revenue: isViewer ? '0.00' : money(combinedRevenue),
        totalTripProfit: isViewer ? null : rawProfit,
        incrementalContributionProfit: null,
        profitPerVehicleDay: isViewer
          ? null
          : (expectedProfitDec ? money(expectedProfitDec.div(decimal(vehicleDays))) : null),
        missingCosts: allMissing,
        topCostDrivers: isViewer ? [] : topCostDrivers,
        nextJobFeasibility,
        warnings,
        costBehavior: isViewer ? null : artifacts.costBehavior,
        negotiationThresholds: isViewer ? null : artifacts.negotiationThresholds,
        breakEvenThresholds: isViewer ? null : artifacts.breakEvenThresholds,
        conditionalWaitDetails: isViewer ? null : waitDetails,
        nextJobOpportunityCost: null,
      },
    });
  }

  // Compute incremental contribution profit relative to RETURN_EMPTY baseline
  const baselineProfit = emptyBuilt.rawProfit;
  for (const item of builtList) {
    if (isViewer) {
      item.result.incrementalContributionProfit = null;
      continue;
    }
    if (item.result.scenarioKey === 'RETURN_EMPTY') {
      item.result.incrementalContributionProfit = item.result.comparable ? '0.00' : null;
    } else if (item.result.comparable && emptyBuilt.result.comparable && item.rawProfit !== null && baselineProfit !== null) {
      item.result.incrementalContributionProfit = money(decimal(item.rawProfit).sub(baselineProfit));
    } else {
      item.result.incrementalContributionProfit = null;
    }
  }

  // Compute nextConfirmedJob monetary opportunity cost per scenario
  for (const item of builtList) {
    item.result.nextJobOpportunityCost = computeNextJobOpportunityCost({
      nextJob: input.nextConfirmedJob,
      nextJobFeasibility: item.result.nextJobFeasibility,
      tripCurrency: input.currency,
      tripTaxBasis: input.taxBasis,
      day,
      exchange: effectiveExchange,
      totalTripProfit: item.result.totalTripProfit,
      incrementalContributionProfit: item.result.incrementalContributionProfit,
      isViewer,
    });
  }

  const scenarios = builtList.map(b => b.result);
  const missingInformation = [...new Set(scenarios.flatMap(s => s.missingCosts))];
  if (!input.driverHistoryKnown && input.nextConfirmedJob) {
    missingInformation.push('DRIVER_TACHOGRAPH_HISTORY');
  }

  // Identify decision-changing costs between baseline and offers
  const decisionChangingCosts: PilotDecisionEvaluateResponse['decisionChangingCosts'] = [];
  if (!isViewer && builtList.length > 1) {
    const baseCats = emptyBuilt.categoryAmounts;
    for (const other of builtList.slice(1)) {
      const cats = new Set([...baseCats.keys(), ...other.categoryAmounts.keys()]);
      for (const cat of cats) {
        const delta = decimal(other.categoryAmounts.get(cat) ?? '0').sub(baseCats.get(cat) ?? '0');
        if (delta.abs().gt(0)) {
          decisionChangingCosts.push({
            category: cat,
            deltaAmount: money(delta),
            betweenScenarios: `${emptyBuilt.result.scenarioKey} -> ${other.result.scenarioKey}`,
            note: delta.gt(0) ? 'Ek maliyet sürücüsü' : 'Maliyet tasarrufu',
          });
        }
      }
    }
    decisionChangingCosts.sort((a, b) =>
      decimal(b.deltaAmount).abs().cmp(decimal(a.deltaAmount).abs()),
    );
  }

  const comparableScenarios = scenarios.filter(
    s => s.comparable && s.totalTripProfit !== null && s.nextJobFeasibility.status !== 'INFEASIBLE',
  );
  let recommendationStatus: PilotDecisionEvaluateResponse['recommendationStatus'] = 'INCOMPLETE_DATA_WITHHELD';
  let recommendedScenarioKey: PilotDecisionEvaluateResponse['recommendedScenarioKey'] = null;

  const effectiveScenarioProfit = (s: ScenarioResult): string =>
    s.nextJobOpportunityCost?.opportunityAdjustedProfit ?? s.totalTripProfit!;

  if (!isViewer && comparableScenarios.length > 0 && missingInformation.length === 0) {
    const sorted = [...comparableScenarios].sort((a, b) =>
      decimal(effectiveScenarioProfit(b)).cmp(effectiveScenarioProfit(a)),
    );
    const leader = sorted[0];
    const hasUnverifiedNextJob =
      Boolean(input.nextConfirmedJob) && (
        leader.nextJobFeasibility.status !== 'FEASIBLE_VERIFIED'
        || leader.nextJobOpportunityCost?.status === 'UNAVAILABLE_ECONOMICS'
      );
    const hasUnverifiedWaitProb =
      leader.scenarioKey === 'CONDITIONAL_WAIT_FOR_RETURN'
      && leader.conditionalWaitDetails?.assumptionsSource === 'UNVERIFIED_DEFAULT_PROBABILITY';

    if (leader.economicScope === 'FULL' && !hasUnverifiedNextJob && !hasUnverifiedWaitProb) {
      recommendationStatus = 'CLEAR_ECONOMIC_LEADER';
      recommendedScenarioKey = leader.scenarioKey;
    } else {
      recommendationStatus = 'VERIFICATION_REQUIRED';
      recommendedScenarioKey = leader.scenarioKey;
    }
  } else if (comparableScenarios.length > 0) {
    recommendationStatus = 'VERIFICATION_REQUIRED';
  }

  const leaderMeta =
    builtList.find(b => b.result.scenarioKey === recommendedScenarioKey) ?? emptyBuilt;

  let riskAdjusted: RiskAdjustedProfitability | null = null;
  let recommendations: ExplainableRecommendation | null = null;
  if (!isViewer) {
    try {
      const sens = analyzeTripSensitivity(leaderMeta.combinedEngineInput);
      riskAdjusted = evaluateRiskAdjustedProfitability({
        bestCase: sens.bestCase,
        baseCase: sens.baseCase,
        worstCase: sens.worstCase,
        weights: input.riskWeights,
        evidence: leaderMeta.combinedResultCalc.evidence,
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'INVALID_RISK_WEIGHTS') {
        throw err;
      }
      riskAdjusted = null;
    }

    const extraResolutions: MissingInputResolution[] = [];
    for (const s of scenarios) {
      if (s.nextJobOpportunityCost?.status === 'UNAVAILABLE_ECONOMICS' && s.nextJobOpportunityCost.reason) {
        extraResolutions.push({
          field: 'nextConfirmedJob',
          category: 'NEXT_CONFIRMED_JOB',
          blocking: false,
          impact: 'OPPORTUNITY_COST_UNAVAILABLE',
          resolutionPath: s.nextJobOpportunityCost.reason,
          ownerRole: 'DISPATCHER',
        });
      }
      if (s.conditionalWaitDetails?.missingWaitInputs.includes('WAIT_PARKING_FEE')) {
        extraResolutions.push({
          field: 'waitParkingFee',
          category: 'PARK',
          blocking: true,
          impact: 'CONDITIONAL_WAIT_COST_BLOCKED',
          resolutionPath: 'PROVIDE_WAIT_PARKING_FEE_OR_EXPLICIT_ZERO',
          ownerRole: 'DISPATCHER',
        });
      }
    }

    recommendations = buildExplainableRecommendations({
      result: leaderMeta.combinedResultCalc,
      costBehavior: leaderMeta.costBehavior,
      negotiationThresholds: leaderMeta.negotiationThresholds,
      breakEvenThresholds: leaderMeta.breakEvenThresholds,
      extraMissingResolutions: extraResolutions,
      preferConditionalWait: recommendedScenarioKey === 'CONDITIONAL_WAIT_FOR_RETURN',
    });

    const hasOfferMissedOrNegativeOpp = scenarios.some(
      s =>
        s.scenarioKey !== 'RETURN_EMPTY'
        && (s.nextJobOpportunityCost?.status === 'MISSED_CONFIRMED_TRIP'
          || (s.nextJobOpportunityCost?.opportunityAdjustedIncrementalProfit !== null
            && s.nextJobOpportunityCost?.opportunityAdjustedIncrementalProfit !== undefined
            && decimal(s.nextJobOpportunityCost.opportunityAdjustedIncrementalProfit).lt(0))),
    );
    if (
      recommendations.action !== 'HOLD_MISSING_DATA'
      && recommendedScenarioKey === 'RETURN_EMPTY'
      && scenarios.length > 1
    ) {
      recommendations = {
        ...recommendations,
        action: 'REJECT_OR_RETURN_EMPTY',
        headlineCode: hasOfferMissedOrNegativeOpp
          ? 'REJECT_OFFER_NEXT_JOB_OPPORTUNITY_LOSS'
          : 'REJECT_BELOW_RETURN_EMPTY_BASELINE',
      };
    }
  }

  return {
    decisionId: context.decisionId ?? null,
    evaluatedAt: context.evaluatedAtIso,
    corridorPreset: input.corridorPreset,
    equipmentScope: 'NON_ADR_CURTAINSIDER_FTL',
    equipmentScopeNotice:
      'İlk pilot kapsamı: ADR dışı standart tenteli çekici-dorse FTL. Otomatik canlı rota yoksa kullanıcı kaynaklı karayolu verisi etiketlenir.',
    currency: input.currency,
    taxBasis: input.taxBasis,
    sharedContext: {
      vehiclePlate: context.vehiclePlate,
      trailerPlate: context.trailerPlate,
      startingCity: `${input.startingCity}, ${input.startingCountry}`,
      finalDestinationCity: `${input.finalDestinationCity}, ${input.finalDestinationCountry}`,
      horizonStartAt: input.horizonStartAt,
      horizonEndAt: input.horizonEndAt,
    },
    scenarios,
    decisionChangingCosts: decisionChangingCosts.slice(0, 6),
    missingInformation: [...new Set(missingInformation)],
    recommendationStatus,
    recommendedScenarioKey,
    unbookedFutureRevenueExcluded: true,
    redactedByRole: isViewer,
    decisionIntelligenceVersion,
    riskAdjusted,
    recommendations,
    ...(context.appliedCalibrations ? { appliedCalibrations: [...context.appliedCalibrations] } : {}),
  };
}
