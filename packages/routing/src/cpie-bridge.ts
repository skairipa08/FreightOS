import {
  calculateTrip,
  classifyCostBehavior,
  computeBreakEvenThresholds,
  convert,
  decimal,
  decisionIntelligenceVersion,
  isFixed,
  money,
  validSource,
  type EngineInput,
} from '@freightos/cpie';
import type {
  AppliedCalibration,
  CalculationResult,
  CostInput,
  Curve,
  DriverComplianceSummary,
  EconomicScenario,
  EnvironmentalFuelImpact,
  Exchange,
  OperationalWaitEvent,
  RouteAlternative,
  RouteEconomicSummary,
  RouteLeg,
  RouteObjective,
  Source,
  TollSummary,
  TrafficSummary,
} from '@freightos/contracts';
import type { z } from 'zod';
import type { financeCurrency } from '@freightos/contracts';

type Currency = z.infer<typeof financeCurrency>;

export interface RoutingFinanceContext {
  currency: Currency;
  date: string;
  curve?: Curve;
  emptyCurve?: Curve;
  emptyConfiguration?: 'MATCH_LOADED' | 'TRACTOR_SOLO';
  configuration: Curve['configuration'];
  fuelPrice?: string;
  fuelPriceCurrency?: Currency;
  fuelSource?: Source;
  adBlue?: { ratio: string; price: string; currency: Currency; source: Source };
  commission?: string;
  commissionSource?: Source;
  targetMargin?: string;
  lines: readonly CostInput[];
  exchange: readonly Exchange[];
  variableOnly?: boolean;
  restrictedByRole?: boolean;
  appliedCalibrations?: readonly AppliedCalibration[];
}

function buildTollCostInputs(params: {
  tollSummary: TollSummary;
  currency: Currency;
  providerLabel: string;
  calculatedAt: string;
  isFixture: boolean;
}): CostInput[] {
  const { tollSummary, currency, providerLabel, isFixture } = params;
  const evidence = isFixture ? ('C' as const) : ('A' as const);
  const source: Source = { label: `ROUTING_${providerLabel}`, evidence };

  if (tollSummary.coverageStatus === 'PARTIAL' || tollSummary.coverageStatus === 'UNAVAILABLE' || tollSummary.completeTotalAmount === null) {
    return [{
      category: 'TOLL',
      status: 'MISSING',
      reason: tollSummary.coverageStatus === 'PARTIAL' ? 'TOLL_COVERAGE_PARTIAL' : 'TOLL_DATA_UNAVAILABLE',
    }];
  }

  if (tollSummary.coverageStatus === 'VERIFIED_FREE_ROAD') {
    return [{
      category: 'TOLL',
      status: 'ESTIMATED',
      quantity: '1',
      unit: 'trip',
      unitPrice: '0.00',
      currency,
      source,
      reason: 'VERIFIED_FREE_ROAD',
    }];
  }

  let roadAndVignette = decimal(0);
  let bridgeTunnel = decimal(0);
  let ferryRail = decimal(0);

  for (const ev of tollSummary.events) {
    if (ev.normalizedAmount === null) continue;
    if (ev.chargeType === 'BRIDGE' || ev.chargeType === 'TUNNEL') {
      bridgeTunnel = bridgeTunnel.add(ev.normalizedAmount);
    } else if (ev.chargeType === 'FERRY' || ev.chargeType === 'RAIL') {
      ferryRail = ferryRail.add(ev.normalizedAmount);
    } else {
      roadAndVignette = roadAndVignette.add(ev.normalizedAmount);
    }
  }

  const out: CostInput[] = [
    {
      category: 'TOLL',
      status: 'ESTIMATED',
      quantity: '1',
      unit: 'trip',
      unitPrice: money(roadAndVignette),
      currency,
      source,
    },
  ];
  if (bridgeTunnel.gt(0)) {
    out.push({
      category: 'BRIDGE_TUNNEL',
      status: 'ESTIMATED',
      quantity: '1',
      unit: 'trip',
      unitPrice: money(bridgeTunnel),
      currency,
      source,
    });
  }
  if (ferryRail.gt(0)) {
    out.push({
      category: 'FERRY_RAIL',
      status: 'ESTIMATED',
      quantity: '1',
      unit: 'trip',
      unitPrice: money(ferryRail),
      currency,
      source,
    });
  }
  return out;
}

function mergeTemplateLines(params: {
  templateLines: readonly CostInput[];
  tollLines: readonly CostInput[];
  totalKm: number;
  driveHours: number;
  waitHours: number;
  vehicleDays: number;
  includeTripFixed: boolean;
}): CostInput[] {
  const { templateLines, tollLines, totalKm, driveHours, waitHours, vehicleDays, includeTripFixed } = params;
  const out: CostInput[] = [];
  const replacedCategories = new Set(tollLines.map(l => l.category));
  let hasFixed = false;

  for (const line of templateLines) {
    if (replacedCategories.has(line.category)) continue;
    if (isFixed(line.category)) hasFixed = true;

    if (line.status === 'NOT_APPLICABLE' || line.status === 'MISSING') {
      out.push(line);
      continue;
    }

    if (isFixed(line.category) && line.unit === 'trip') {
      if (includeTripFixed) out.push(line);
      else out.push({ category: line.category, status: 'NOT_APPLICABLE', reason: 'INCLUDED_IN_PRIMARY_LEG' });
      continue;
    }

    if (line.unit === 'km') {
      out.push({ ...line, quantity: totalKm.toFixed(2) });
    } else if (line.unit === 'day') {
      out.push({ ...line, quantity: vehicleDays.toFixed(2) });
    } else if (line.unit === 'h') {
      out.push({ ...line, quantity: (driveHours + waitHours).toFixed(2) });
    } else {
      out.push(line);
    }
  }

  for (const tl of tollLines) {
    out.push(tl);
  }

  if (!hasFixed && !includeTripFixed) {
    out.push({ category: 'OFFICE', status: 'NOT_APPLICABLE', reason: 'INCLUDED_IN_PRIMARY_LEG' });
  }

  return out;
}

function computeCountryAllocation(params: {
  legs: readonly RouteLeg[];
  tollSummary: TollSummary;
  fuelCost: string | null;
  totalCost: string | null;
  tollCost: string | null;
  currency: Currency;
}): RouteEconomicSummary['countryAllocation'] {
  const { legs, tollSummary, fuelCost, totalCost, tollCost, currency } = params;
  const byCountryKm = new Map<string, number>();
  for (const leg of legs) {
    for (const cb of leg.countryBreakdown) {
      byCountryKm.set(cb.countryCode, (byCountryKm.get(cb.countryCode) ?? 0) + cb.distanceKm);
    }
  }
  const totalKm = Array.from(byCountryKm.values()).reduce((a, b) => a + b, 0);
  if (totalKm <= 0) return [];

  const nonFuelNonToll =
    totalCost !== null && fuelCost !== null && tollCost !== null
      ? decimal(totalCost).sub(fuelCost).sub(tollCost)
      : null;

  return Array.from(byCountryKm.entries()).map(([countryCode, distanceKm]) => {
    const share = decimal(distanceKm).div(totalKm);
    const countryTollRow = tollSummary.countryTotals.find(c => c.countryCode === countryCode);
    const directTollAmount = countryTollRow ? countryTollRow.knownAmount : null;
    const allocatedFuelAmount = fuelCost !== null ? money(decimal(fuelCost).mul(share)) : null;
    const allocatedFixedAndTimeAmount =
      nonFuelNonToll !== null ? money(nonFuelNonToll.mul(share)) : null;

    const totalAllocatedAmount =
      directTollAmount !== null && allocatedFuelAmount !== null && allocatedFixedAndTimeAmount !== null
        ? money(decimal(directTollAmount).add(allocatedFuelAmount).add(allocatedFixedAndTimeAmount))
        : null;

    return {
      countryCode,
      distanceKm: Number(distanceKm.toFixed(2)),
      distanceShareRatio: share.toFixed(4),
      directTollAmount,
      allocatedFuelAmount,
      allocatedFixedAndTimeAmount,
      totalAllocatedAmount,
      currency,
      allocationMethod: 'PROPORTIONAL_BY_ROAD_KM_AND_DIRECT_COUNTRY_TOLL' as const,
      allocatedOnlyNotAddedToTotal: true as const,
    };
  });
}

function buildEconomicLines(res: CalculationResult, calculatedAt: string): RouteEconomicSummary['lines'] {
  return res.lines.map(l => ({
    category: l.category,
    status: l.status,
    quantity: l.quantity,
    unit: l.unit,
    unitPrice: l.unitPrice,
    amount: l.amount,
    currency: l.currency,
    source: l.source,
    calculatedAt,
    confidence: l.source?.evidence ?? 'U',
    assumption: l.method ?? null,
    reason: l.reason,
  }));
}

export function evaluateAlternativeEconomics(params: {
  legs: readonly RouteLeg[];
  tollSummary: TollSummary;
  revenue: string | null;
  revenueCurrency: Currency;
  finance: RoutingFinanceContext | null;
  evaluatedAt: string;
  providerLabel: string;
  isFixture: boolean;
  environmentalFuelImpact?: EnvironmentalFuelImpact | null;
  trafficSummary?: TrafficSummary | null;
  driverCompliance?: DriverComplianceSummary | null;
  waitEvents?: readonly OperationalWaitEvent[];
}): RouteEconomicSummary {
  const {
    legs,
    tollSummary,
    revenue,
    revenueCurrency,
    finance,
    evaluatedAt,
    providerLabel,
    isFixture,
    environmentalFuelImpact = null,
    trafficSummary = null,
    driverCompliance = null,
    waitEvents = [],
  } = params;
  const targetCurrency: Currency = finance?.currency ?? revenueCurrency;

  const unavailableSummary = (missingCategories: string[], explanations: string[], redacted = false): RouteEconomicSummary => ({
    comparable: false,
    economicScope: 'UNAVAILABLE',
    currency: targetCurrency,
    revenue: redacted ? null : revenue,
    fuelLitres: null,
    fuelCost: null,
    tollCost: null,
    knownCost: null,
    totalCost: null,
    profit: null,
    margin: null,
    breakEven: null,
    targetRevenue: null,
    costPerKm: null,
    profitPerKm: null,
    profitPerDay: null,
    vehicleDays: null,
    coverage: 'UNAVAILABLE',
    evidence: 'U',
    missingCategories,
    explanations,
    lines: [],
    countryAllocation: [],
    redactedByRole: redacted,
    costBehavior: null,
    breakEvenSummary: null,
  });

  if (finance?.restrictedByRole) {
    return unavailableSummary(['FINANCE_ACCESS_RESTRICTED'], ['FINANCE_ACCESS_RESTRICTED'], true);
  }
  if (!finance) {
    return unavailableSummary(['FINANCE_CONTEXT_MISSING'], ['FINANCE_CONTEXT_MISSING']);
  }

  const day = finance.date || evaluatedAt.slice(0, 10);
  let revenueStr = '0.00';
  let hasRevenue = false;
  if (revenue !== null) {
    const conv = convert(decimal(revenue), revenueCurrency, targetCurrency, day, finance.exchange);
    if (!conv) {
      return unavailableSummary(['FX_MISSING'], ['FX_RATE_MISSING']);
    }
    revenueStr = money(conv.value);
    hasRevenue = true;
  }

  const emptyKmNum = legs.filter(l => !l.isLoaded).reduce((s, l) => s + l.distanceKm, 0);
  const loadedLegs = legs.filter(l => l.isLoaded);
  const loadedKmNum = loadedLegs.reduce((s, l) => s + l.distanceKm, 0);
  const totalKmNum = emptyKmNum + loadedKmNum;
  const totalDriveMinutes = legs.reduce((s, l) => s + l.drivingMinutes, 0);
  // Active working wait time excludes legally mandated EU 561 / AETR rest & breaks so rests are NEVER double-counted as paid hourly wait!
  const totalWaitMinutes = driverCompliance
    ? (trafficSummary?.totalDelayMinutes ?? 0) + driverCompliance.totalWaitMinutes
    : legs.reduce((s, l) => {
        if (l.durationBreakdown) {
          return s + l.durationBreakdown.trafficDelayMinutes + l.durationBreakdown.waitMinutes + l.durationBreakdown.loadingMinutes + l.durationBreakdown.unloadingMinutes;
        }
        return s + Math.max(0, l.calendarDurationMinutes - l.drivingMinutes);
      }, 0);
  const totalCalendarMinutes = driverCompliance
    ? driverCompliance.totalCalendarMinutes
    : legs.reduce((s, l) => s + l.calendarDurationMinutes, 0);

  const driveHoursNum = totalDriveMinutes / 60;
  const waitHoursNum = Math.max(0, totalWaitMinutes / 60);
  const vehicleDaysNum = Math.max(0.5, totalCalendarMinutes / 1440);

  // Reject unverified U-class fuel curves explicitly
  const curve = finance.curve && validSource(finance.curve.source, day) ? finance.curve : undefined;
  const emptyCurve = finance.emptyCurve && validSource(finance.emptyCurve.source, day) ? finance.emptyCurve : undefined;

  const tollLines = buildTollCostInputs({
    tollSummary,
    currency: targetCurrency,
    providerLabel,
    calculatedAt: evaluatedAt,
    isFixture,
  });

  const uniqueLoadedPayloads = new Set(loadedLegs.map(l => l.payloadKg));

  let cpieResult: CalculationResult;
  let singleEngineInput: EngineInput | null = null;
  try {
    if (uniqueLoadedPayloads.size <= 1) {
      const payloadKg = loadedLegs[0]?.payloadKg ?? 0;
      const lines = mergeTemplateLines({
        templateLines: finance.lines,
        tollLines,
        totalKm: totalKmNum,
        driveHours: driveHoursNum,
        waitHours: waitHoursNum,
        vehicleDays: vehicleDaysNum,
        includeTripFixed: true,
      });

      singleEngineInput = {
        currency: targetCurrency,
        date: day,
        revenue: revenueStr,
        loadedKm: loadedKmNum.toFixed(2),
        emptyKm: emptyKmNum.toFixed(2),
        payloadKg: String(payloadKg),
        driveHours: driveHoursNum.toFixed(2),
        waitHours: waitHoursNum.toFixed(2),
        vehicleDays: vehicleDaysNum.toFixed(2),
        configuration: finance.configuration,
        emptyConfiguration: finance.emptyConfiguration === 'TRACTOR_SOLO' ? 'TRACTOR_SOLO' : finance.configuration,
        curve,
        emptyCurve,
        fuelPrice: finance.fuelPrice,
        fuelPriceCurrency: finance.fuelPriceCurrency,
        fuelSource: finance.fuelSource,
        adBlue: finance.adBlue,
        commission: finance.commission,
        commissionSource: finance.commissionSource,
        targetMargin: finance.targetMargin,
        lines,
        exchange: finance.exchange,
        tollIncludesCrossings: false,
        variableOnly: finance.variableOnly,
      };
      cpieResult = calculateTrip(singleEngineInput);
    } else {
      // Multi-stop varying payload: evaluate each leg independently via @freightos/cpie so each segment uses exact payload
      const legResults: CalculationResult[] = [];
      for (let i = 0; i < legs.length; i += 1) {
        const leg = legs[i];
        const isFirst = i === 0;
        const legDriveHours = leg.drivingMinutes / 60;
        const legWaitHours = Math.max(0, (leg.calendarDurationMinutes - leg.drivingMinutes) / 60);
        const legDays = Math.max(0.1, leg.calendarDurationMinutes / 1440);
        const legTollLines = buildTollCostInputs({
          tollSummary: leg.tollSummary,
          currency: targetCurrency,
          providerLabel,
          calculatedAt: evaluatedAt,
          isFixture,
        });
        const legLines = mergeTemplateLines({
          templateLines: finance.lines,
          tollLines: legTollLines,
          totalKm: leg.distanceKm,
          driveHours: legDriveHours,
          waitHours: legWaitHours,
          vehicleDays: legDays,
          includeTripFixed: isFirst,
        });
        const res = calculateTrip({
          currency: targetCurrency,
          date: day,
          revenue: isFirst ? revenueStr : '0.00',
          loadedKm: leg.isLoaded ? leg.distanceKm.toFixed(2) : '0',
          emptyKm: leg.isLoaded ? '0' : leg.distanceKm.toFixed(2),
          payloadKg: leg.isLoaded ? String(leg.payloadKg) : '0',
          driveHours: legDriveHours.toFixed(2),
          waitHours: legWaitHours.toFixed(2),
          vehicleDays: legDays.toFixed(2),
          configuration: finance.configuration,
          emptyConfiguration: finance.emptyConfiguration === 'TRACTOR_SOLO' ? 'TRACTOR_SOLO' : finance.configuration,
          curve,
          emptyCurve,
          fuelPrice: finance.fuelPrice,
          fuelPriceCurrency: finance.fuelPriceCurrency,
          fuelSource: finance.fuelSource,
          adBlue: finance.adBlue,
          commission: isFirst ? finance.commission : undefined,
          commissionSource: isFirst ? finance.commissionSource : undefined,
          targetMargin: isFirst ? finance.targetMargin : undefined,
          lines: legLines,
          exchange: finance.exchange,
          tollIncludesCrossings: false,
          variableOnly: finance.variableOnly,
        });
        legResults.push(res);
      }

      const first = legResults[0];
      const allComplete = !finance.variableOnly && legResults.every(r => r.totalCost !== null && r.coverage === 'FULL');
      const totalKnownCost = legResults.reduce((s, r) => s.add(r.knownCost), decimal(0));
      const totalFuelLitres = legResults.every(r => r.fuelLitres !== null)
        ? legResults.reduce((s, r) => s.add(r.fuelLitres!), decimal(0))
        : null;
      const totalCost = allComplete ? totalKnownCost : null;
      const profit = totalCost !== null && hasRevenue ? decimal(revenueStr).sub(totalCost) : null;
      const totalKmDec = decimal(totalKmNum.toFixed(2));
      const daysDec = decimal(vehicleDaysNum.toFixed(2));
      const worstEvOrder = ['A', 'B', 'C', 'U'] as const;
      const worstEvidence = legResults.reduce<(typeof worstEvOrder)[number]>(
        (w, r) => (worstEvOrder.indexOf(r.evidence) > worstEvOrder.indexOf(w) ? r.evidence : w),
        'A',
      );
      cpieResult = {
        ...first,
        distanceKm: totalKmDec.toString(),
        emptyRatio: totalKmDec.isZero() ? null : decimal(emptyKmNum.toFixed(2)).div(totalKmDec).toFixed(6),
        fuelLitres: totalFuelLitres?.toFixed(6) ?? null,
        revenue: revenueStr,
        knownCost: money(totalKnownCost),
        totalCost: totalCost ? money(totalCost) : null,
        profit: profit ? money(profit) : null,
        margin: profit && hasRevenue && decimal(revenueStr).gt(0) ? profit.div(revenueStr).toFixed(6) : null,
        costPerKm: totalCost && totalKmDec.gt(0) ? money(totalCost.div(totalKmDec)) : null,
        profitPerKm: profit && totalKmDec.gt(0) ? money(profit.div(totalKmDec)) : null,
        profitPerDay: profit && daysDec.gt(0) ? money(profit.div(daysDec)) : null,
        evidence: worstEvidence,
        coverage: finance.variableOnly ? 'VARIABLE' : allComplete ? 'FULL' : 'PARTIAL',
        explanations: Array.from(new Set(legResults.flatMap(r => r.explanations))),
        lines: first.lines.map(fl => {
          const allSameCat = legResults.flatMap(r => r.lines.filter(l => l.category === fl.category));
          const anyMissing = allSameCat.some(l => l.status === 'MISSING');
          if (anyMissing) return { ...fl, status: 'MISSING' as const, amount: null };
          const sumAmt = allSameCat.reduce((s, l) => (l.amount !== null ? s.add(l.amount) : s), decimal(0));
          const sumQty = allSameCat.every(l => l.quantity !== null)
            ? allSameCat.reduce((s, l) => s.add(l.quantity!), decimal(0)).toFixed(4)
            : fl.quantity;
          return {
            ...fl,
            quantity: sumQty,
            amount: allSameCat.some(l => l.amount !== null) ? money(sumAmt) : null,
          };
        }),
      };
    }
  } catch {
    return unavailableSummary(['CPIE_CALCULATION_ERROR'], ['CPIE_CALCULATION_ERROR']);
  }

  const missingCategories = cpieResult.lines.filter(l => l.status === 'MISSING').map(l => l.category);
  const curveClassU = finance.curve?.source.evidence === 'U';
  if (curveClassU && !missingCategories.includes('FUEL')) {
    missingCategories.unshift('FUEL');
  }

  const fuelLine = cpieResult.lines.find(l => l.category === 'FUEL');
  const fuelCost = fuelLine?.amount ?? null;
  const tollAmountSum = ['TOLL', 'BRIDGE_TUNNEL', 'FERRY_RAIL'].reduce<ReturnType<typeof decimal> | null>((acc, cat) => {
    const row = cpieResult.lines.find(l => l.category === cat);
    if (!row || row.amount === null) return acc;
    return (acc ?? decimal(0)).add(row.amount);
  }, null);
  const tollCost = tollAmountSum !== null ? money(tollAmountSum) : null;

  const coverage = cpieResult.coverage ?? 'PARTIAL';
  const economicScope: RouteEconomicSummary['economicScope'] =
    coverage === 'VARIABLE' ? 'VARIABLE' : coverage === 'FULL' ? 'FULL' : 'UNAVAILABLE';

  const comparable =
    hasRevenue
    && economicScope === 'FULL'
    && cpieResult.totalCost !== null
    && cpieResult.profit !== null
    && cpieResult.evidence !== 'U'
    && !curveClassU
    && (tollSummary.coverageStatus === 'VERIFIED_PRICED' || tollSummary.coverageStatus === 'VERIFIED_FREE_ROAD');

  const driverLine = cpieResult.lines.find(l => l.category === 'DRIVER');
  const hourlyDriverRateDec =
    driverLine && driverLine.unit === 'h' && driverLine.unitPrice !== null
      ? decimal(driverLine.unitPrice)
      : null;
  const totalTrafficMins = trafficSummary?.totalDelayMinutes ?? 0;
  const totalBorderMins = waitEvents
    .filter(w => w.kind === 'BORDER_CROSSING' || w.kind === 'CUSTOMS')
    .reduce((acc, w) => acc + (w.actualMinutes ?? w.estimatedMinutes ?? 0), 0);

  const trafficDelayCost =
    trafficSummary && trafficSummary.coverageStatus !== 'UNAVAILABLE' && hourlyDriverRateDec && hourlyDriverRateDec.gt(0)
      ? money(decimal(totalTrafficMins).div(60).mul(hourlyDriverRateDec))
      : null;
  const borderWaitCost =
    totalBorderMins > 0 && hourlyDriverRateDec && hourlyDriverRateDec.gt(0)
      ? money(decimal(totalBorderMins).div(60).mul(hourlyDriverRateDec))
      : null;

  const costBehavior = classifyCostBehavior(cpieResult.lines, {
    variableOnly: finance.variableOnly,
    driverUnitHint: driverLine?.unit ?? null,
  });
  const breakEvenInput: EngineInput = singleEngineInput ?? {
    currency: targetCurrency,
    date: day,
    revenue: revenueStr,
    loadedKm: loadedKmNum.toFixed(2),
    emptyKm: emptyKmNum.toFixed(2),
    payloadKg: String(loadedLegs[0]?.payloadKg ?? 0),
    driveHours: driveHoursNum.toFixed(2),
    waitHours: waitHoursNum.toFixed(2),
    vehicleDays: vehicleDaysNum.toFixed(2),
    configuration: finance.configuration,
    emptyConfiguration: finance.emptyConfiguration === 'TRACTOR_SOLO' ? 'TRACTOR_SOLO' : finance.configuration,
    curve,
    emptyCurve,
    fuelPrice: finance.fuelPrice,
    fuelPriceCurrency: finance.fuelPriceCurrency,
    fuelSource: finance.fuelSource,
    adBlue: finance.adBlue,
    commission: finance.commission,
    commissionSource: finance.commissionSource,
    targetMargin: finance.targetMargin,
    lines: mergeTemplateLines({
      templateLines: finance.lines,
      tollLines,
      totalKm: totalKmNum,
      driveHours: driveHoursNum,
      waitHours: waitHoursNum,
      vehicleDays: vehicleDaysNum,
      includeTripFixed: true,
    }),
    exchange: finance.exchange,
    tollIncludesCrossings: false,
    variableOnly: finance.variableOnly,
  };
  const breakEvenSummary = computeBreakEvenThresholds({
    input: breakEvenInput,
    result: hasRevenue ? cpieResult : { ...cpieResult, revenue: '0.00', profit: null },
  });

  return {
    comparable,
    economicScope,
    currency: cpieResult.currency,
    revenue: hasRevenue ? cpieResult.revenue : null,
    fuelLitres: cpieResult.fuelLitres,
    fuelCost,
    tollCost,
    knownCost: cpieResult.knownCost,
    totalCost: cpieResult.totalCost,
    profit: hasRevenue ? cpieResult.profit : null,
    margin: hasRevenue ? cpieResult.margin : null,
    breakEven: cpieResult.breakEven,
    targetRevenue: cpieResult.targetRevenue,
    costPerKm: cpieResult.costPerKm,
    profitPerKm: hasRevenue ? cpieResult.profitPerKm : null,
    profitPerDay: hasRevenue ? cpieResult.profitPerDay : null,
    vehicleDays: vehicleDaysNum.toFixed(2),
    coverage,
    evidence: curveClassU ? 'U' : cpieResult.evidence,
    missingCategories,
    explanations: [
      ...cpieResult.explanations,
      ...(!hasRevenue ? ['REVENUE_NOT_PROVIDED'] : []),
      ...(curveClassU ? ['U_CLASS_CURVE_EXCLUDED'] : []),
    ],
    lines: buildEconomicLines(cpieResult, evaluatedAt),
    countryAllocation: computeCountryAllocation({
      legs,
      tollSummary,
      fuelCost,
      totalCost: cpieResult.totalCost,
      tollCost,
      currency: targetCurrency,
    }),
    redactedByRole: false,
    trafficDelayCost,
    weatherFuelDeltaLitres: environmentalFuelImpact?.totalDeltaLitres ?? null,
    weatherFuelDeltaCost: environmentalFuelImpact?.costDelta ?? null,
    borderWaitCost,
    decisionIntelligenceVersion,
    costBehavior,
    breakEvenSummary,
    ...(finance.appliedCalibrations ? { appliedCalibrations: [...finance.appliedCalibrations] } : {}),
  };
}

/**
 * Generates deterministic Base / Optimistic / Pessimistic sensitivity scenarios on top of
 * the base CPIE output without fabricating P10/P50/P90 probabilities when calibration is absent.
 */
export function buildEconomicScenarios(params: {
  baseSummary: RouteEconomicSummary;
  departureAtIso: string;
  baseCalendarMinutes: number;
  environmentalFuelImpact: EnvironmentalFuelImpact | null;
  trafficDelayMinutes: number;
  borderWaitMinutes: number;
  driverHourlyCost?: string | null;
  waitHourlyCost?: string | null;
}): EconomicScenario[] | null {
  const {
    baseSummary,
    departureAtIso,
    baseCalendarMinutes,
    environmentalFuelImpact,
    trafficDelayMinutes,
    borderWaitMinutes,
    driverHourlyCost,
    waitHourlyCost,
  } = params;
  if (baseSummary.redactedByRole || baseSummary.economicScope === 'UNAVAILABLE') {
    return null;
  }

  const baseFuelL = baseSummary.fuelLitres !== null ? decimal(baseSummary.fuelLitres) : null;
  const envDeltaL = environmentalFuelImpact?.totalDeltaLitres
    ? decimal(environmentalFuelImpact.totalDeltaLitres)
    : decimal(0);
  const envDeltaCost = environmentalFuelImpact?.costDelta
    ? decimal(environmentalFuelImpact.costDelta)
    : decimal(0);
  const rawKm = baseSummary.countryAllocation.reduce((s, c) => s.add(c.distanceKm), decimal(0));
  const totalKm = rawKm.gt(1) ? rawKm : decimal(1);

  const driverRateDec = driverHourlyCost ? decimal(driverHourlyCost) : decimal(0);
  const waitRateDec = waitHourlyCost ? decimal(waitHourlyCost) : decimal(0);
  const combinedHourlyDelayRate = driverRateDec.add(waitRateDec);
  const hasHourlyDelayRate = combinedHourlyDelayRate.gt(0);

  const mkScenario = (
    kind: EconomicScenario['scenarioKind'],
    label: string,
    assumptions: string[],
    calendarMinutes: number,
    extraFuelL: ReturnType<typeof decimal>,
    extraCost: ReturnType<typeof decimal>,
  ): EconomicScenario => {
    const depMs = Date.parse(departureAtIso);
    const roundedMins = Math.round(calendarMinutes);
    const estArr = Number.isFinite(depMs)
      ? new Date(depMs + roundedMins * 60_000).toISOString()
      : departureAtIso;
    const totCostDec = baseSummary.totalCost !== null ? decimal(baseSummary.totalCost).add(extraCost) : null;
    const revDec = baseSummary.revenue !== null ? decimal(baseSummary.revenue) : null;
    const profitDec = revDec !== null && totCostDec !== null ? revDec.sub(totCostDec) : null;
    const daysRaw = decimal(calendarMinutes).div(1440);
    const daysDec = daysRaw.gte('0.5') ? daysRaw : decimal('0.5');
    const fuelSum = baseFuelL !== null ? baseFuelL.add(extraFuelL) : null;

    return {
      scenarioKind: kind,
      label,
      assumptions,
      totalCalendarMinutes: roundedMins,
      estimatedArrivalUtc: estArr,
      fuelLitres: fuelSum !== null ? (fuelSum.gt(0) ? fuelSum : decimal(0)).toFixed(2) : null,
      tollCost: baseSummary.tollCost,
      totalCost: totCostDec !== null ? money(totCostDec) : null,
      profit: profitDec !== null ? money(profitDec) : null,
      margin: profitDec !== null && revDec !== null && revDec.gt(0) ? profitDec.div(revDec).toFixed(4) : null,
      breakEvenRevenue: totCostDec !== null ? money(totCostDec) : null,
      targetRevenue: baseSummary.targetRevenue,
      profitPerKm: profitDec !== null ? money(profitDec.div(totalKm)) : null,
      profitPerVehicleDay: profitDec !== null ? money(profitDec.div(daysDec)) : null,
      comparable: baseSummary.comparable,
      economicScope: baseSummary.economicScope,
      disclaimer: 'SENSITIVITY_SCENARIO_NO_CALIBRATED_PROBABILITY',
    };
  };

  const pessimisticAssumptions = [
    '+60 min border/traffic delay contingency',
    '+50% adverse weather/grade sensitivity buffer',
    ...(hasHourlyDelayRate ? [`DRIVER_WAIT_DELAY_1H_${money(combinedHourlyDelayRate)}`] : ['UNAVAILABLE_DRIVER_RATE']),
  ];

  return [
    mkScenario(
      'BASE',
      'Base (ETA-matched Traffic + Weather)',
      ['CPIE curve baseline + ETA-matched environmental & wait deltas; uncalibrated estimates clearly marked'],
      baseCalendarMinutes,
      envDeltaL,
      envDeltaCost,
    ),
    mkScenario(
      'OPTIMISTIC',
      'Optimistic (Clear flow / minimal waits)',
      ['50% reduction in traffic & border delays', 'Favorable 50% wind/weather impact'],
      Math.max(0, baseCalendarMinutes - Math.round((trafficDelayMinutes + borderWaitMinutes) * 0.5)),
      envDeltaL.mul('0.5'),
      envDeltaCost.mul('0.5'),
    ),
    mkScenario(
      'PESSIMISTIC',
      'Pessimistic (Congestion & adverse weather buffer)',
      pessimisticAssumptions,
      baseCalendarMinutes + 60 + Math.round((trafficDelayMinutes + borderWaitMinutes) * 0.3),
      envDeltaL.mul('1.5'),
      hasHourlyDelayRate ? envDeltaCost.mul('1.5').add(combinedHourlyDelayRate) : envDeltaCost.mul('1.5'),
    ),
  ];
}

function completeTolls(toll: TollSummary): boolean {
  return (toll.coverageStatus === 'VERIFIED_PRICED' || toll.coverageStatus === 'VERIFIED_FREE_ROAD')
    && (toll.completeTotalAmount !== null || toll.redactedByRole === true)
    && toll.unknownTollKm === 0 && toll.doubleCountCheckPassed
    && toll.events.every(e => e.coverageStatus === 'VERIFIED_PRICED' || e.coverageStatus === 'VERIFIED_FREE_ROAD');
}

function isVerifiedExactPoint(loc: RouteLeg['origin']): boolean {
  return !loc.approximateWarning
    && loc.precision !== 'CITY_APPROXIMATE'
    && loc.precision !== 'UNVERIFIED';
}

function isGenuineCoincidentZeroLeg(leg: RouteLeg): boolean {
  if (leg.distanceKm !== 0) return false;
  if (leg.restrictions.violations.length > 0) return false;
  if (!isVerifiedExactPoint(leg.origin) || !isVerifiedExactPoint(leg.destination)) return false;
  const oLat = leg.origin.lat;
  const oLng = leg.origin.lng;
  const dLat = leg.destination.lat;
  const dLng = leg.destination.lng;
  if (
    typeof oLat !== 'number' || !Number.isFinite(oLat)
    || typeof oLng !== 'number' || !Number.isFinite(oLng)
    || typeof dLat !== 'number' || !Number.isFinite(dLat)
    || typeof dLng !== 'number' || !Number.isFinite(dLng)
  ) {
    return false;
  }
  return Math.abs(oLat - dLat) <= 1e-6 && Math.abs(oLng - dLng) <= 1e-6;
}

function legCovered(leg: RouteLeg): boolean {
  return isVerifiedExactPoint(leg.origin) && isVerifiedExactPoint(leg.destination)
    && leg.restrictions.vehicleRestrictionsChecked && !leg.restrictions.violations.length
    && completeTolls(leg.tollSummary);
}

// Feasibility, routing evidence and CPIE scope are independent. Viewer checks must never read prices.
export function routeEvidence(alt: RouteAlternative) {
  const delivery = alt.driverCompliance?.deliveryWindow;
  const feasible = alt.restrictions.violations.length === 0
    && delivery?.status !== 'MISSES_WINDOW'
    && !(delivery?.slackMinutes != null && delivery.slackMinutes < 0)
    && !alt.warnings.includes('ROUTE_INELIGIBLE_BLOCKING_CLOSURE');
  const covered = alt.routeConfidence === 'VERIFIED_TRUCK_ROUTE'
    && alt.restrictions.vehicleRestrictionsChecked && completeTolls(alt.tollSummary)
    && alt.legs.every(leg => isGenuineCoincidentZeroLeg(leg) || (leg.distanceKm > 0 && legCovered(leg)));
  return { feasible, covered };
}

export function canRecommendRoute(alt: RouteAlternative): boolean {
  const { feasible, covered } = routeEvidence(alt);
  return feasible && covered;
}

/**
 * Deduplicates alternatives with identical geometry fingerprints,
 * preserves genuine single-alternative outputs (never invents 3 from 1),
 * tags FASTEST / SHORTEST / LOWEST_ECONOMIC_COST,
 * and NEVER lets an incomplete-cost route win LOWEST_ECONOMIC_COST over full-scope alternatives.
 */
export function deduplicateAndTagAlternatives(
  rawAlternatives: readonly RouteAlternative[],
  requestedObjectives: readonly RouteObjective[],
  redactEconomics = false,
): RouteAlternative[] {
  const deduped: RouteAlternative[] = [];
  const seenFingerprints = new Set<string>();

  for (const alt of rawAlternatives) {
    if (seenFingerprints.has(alt.geometryFingerprint)) continue;
    seenFingerprints.add(alt.geometryFingerprint);
    deduped.push({
      ...alt,
      objectivesMatched: alt.objectivesMatched.filter(o =>
        !['FASTEST', 'SHORTEST', 'LOWEST_ECONOMIC_COST'].includes(o),
      ),
      isRecommended: false,
    });
  }

  if (deduped.length === 0) return [];

  const minMinutes = Math.min(...deduped.map(a => a.totalDrivingMinutes));
  const minDistance = Math.min(...deduped.map(a => a.totalDistanceKm));

  const fullComparablePool = redactEconomics
    ? []
    : deduped.filter(
        a =>
          a.economicSummary !== null
          && a.economicSummary.economicScope === 'FULL'
          && a.economicSummary.totalCost !== null
          && a.economicSummary.evidence !== 'U'
          && canRecommendRoute(a),
      );

  const minFullCost = fullComparablePool.reduce<ReturnType<typeof decimal> | null>((min, alt) => {
    const cost = decimal(alt.economicSummary!.totalCost!);
    return min === null || cost.lt(min) ? cost : min;
  }, null);

  for (const alt of deduped) {
    const tags = new Set<RouteObjective>(alt.objectivesMatched);
    if (alt.totalDrivingMinutes === minMinutes) tags.add('FASTEST');
    if (alt.totalDistanceKm === minDistance) tags.add('SHORTEST');
    if (
      !redactEconomics
      && minFullCost !== null
      && fullComparablePool.includes(alt)
      && minFullCost.eq(alt.economicSummary!.totalCost!)
    ) {
      tags.add('LOWEST_ECONOMIC_COST');
    }
    alt.objectivesMatched = Array.from(tags);
  }

  if (!redactEconomics && requestedObjectives.includes('LOWEST_ECONOMIC_COST') && minFullCost === null) {
    for (const alt of deduped) {
      if (!alt.warnings.includes('ECONOMIC_RANKING_UNAVAILABLE_INCOMPLETE_COST')) {
        alt.warnings = [...alt.warnings, 'ECONOMIC_RANKING_UNAVAILABLE_INCOMPLETE_COST'];
      }
    }
  }

  // Pick single recommended route deterministically:
  // If VIEWER/redacted, NEVER sort or recommend by economic profit/cost (prevent indirect financial leak).
  // SPRINT-FIX-04: NEVER recommend a closure-blocked route even if all alternatives are blocked!
  const eligiblePool = deduped.filter(canRecommendRoute);
  if (eligiblePool.length > 0) {
    let recommended: RouteAlternative | undefined;
    if (!redactEconomics && requestedObjectives.includes('LOWEST_ECONOMIC_COST') && minFullCost !== null) {
      recommended = eligiblePool.find(a => a.objectivesMatched.includes('LOWEST_ECONOMIC_COST'));
    }
    if (!redactEconomics && requestedObjectives.length === 1 && requestedObjectives[0] === 'LOWEST_ECONOMIC_COST'
      && !recommended) return deduped;
    if (!recommended && requestedObjectives.includes('SHORTEST')) {
      const eligibleMinDist = Math.min(...eligiblePool.map(a => a.totalDistanceKm));
      recommended = eligiblePool.find(a => a.totalDistanceKm === eligibleMinDist);
    }
    if (!recommended) {
      const eligibleMinMins = Math.min(...eligiblePool.map(a => a.totalDrivingMinutes));
      recommended = eligiblePool.find(a => a.totalDrivingMinutes === eligibleMinMins) ?? eligiblePool[0];
    }
    if (recommended) {
      recommended.isRecommended = true;
    }
  } else if (deduped.every(alt => alt.warnings.includes('ROUTE_INELIGIBLE_BLOCKING_CLOSURE'))) {
    for (const blocked of deduped) {
      if (!blocked.warnings.includes('ALL_ALTERNATIVES_BLOCKED_BY_CLOSURE')) {
        blocked.warnings = [...blocked.warnings, 'ALL_ALTERNATIVES_BLOCKED_BY_CLOSURE'];
      }
    }
  }

  return deduped;
}

export interface ReturnCompareLegBundle {
  outboundLeg: RouteLeg;
  emptyReturnLeg: RouteLeg;
  returnApproachLeg: RouteLeg;
  returnLoadedLeg: RouteLeg;
  returnPostEmptyLeg: RouteLeg;
  outboundRevenue: string;
  outboundCurrency: Currency;
  returnRevenue: string;
  returnCurrency: Currency;
  outboundPayloadKg: number;
  returnPayloadKg: number;
  finance: RoutingFinanceContext | null;
  evaluatedAt: string;
  providerLabel: string;
  isFixture: boolean;
}

export function compareReturnLoadRoutes(bundle: ReturnCompareLegBundle) {
  const {
    outboundLeg,
    emptyReturnLeg,
    returnApproachLeg,
    returnLoadedLeg,
    returnPostEmptyLeg,
    outboundRevenue,
    outboundCurrency,
    returnRevenue,
    returnCurrency,
    finance,
    evaluatedAt,
    providerLabel,
    isFixture,
  } = bundle;

  const targetCurrency: Currency = finance?.currency ?? outboundCurrency;
  const redact = Boolean(finance?.restrictedByRole);

  // Outbound leg is ALWAYS evaluated with its OWN outbound payload & distance — identical in Scenario A and B
  const outboundEcon = evaluateAlternativeEconomics({
    legs: [outboundLeg],
    tollSummary: outboundLeg.tollSummary,
    revenue: outboundRevenue,
    revenueCurrency: outboundCurrency,
    finance,
    evaluatedAt,
    providerLabel,
    isFixture,
  });

  // Auxiliary return legs exclude trip-level fixed costs to avoid double-counting outbound fixed costs
  const auxFinance: RoutingFinanceContext | null = finance
    ? {
        ...finance,
        lines: finance.lines.map(l =>
          isFixed(l.category) && l.unit === 'trip'
            ? { category: l.category, status: 'NOT_APPLICABLE' as const, reason: 'INCLUDED_IN_OUTBOUND_BASELINE' }
            : l,
        ),
      }
    : null;

  const emptyReturnEcon = evaluateAlternativeEconomics({
    legs: [emptyReturnLeg],
    tollSummary: emptyReturnLeg.tollSummary,
    revenue: '0.00',
    revenueCurrency: targetCurrency,
    finance: auxFinance,
    evaluatedAt,
    providerLabel,
    isFixture,
  });

  // Scenario B legs share outbound vignettes without charging additional cash outflow twice
  const outboundVignetteKeys = new Set(
    outboundLeg.tollSummary.events
      .filter(e => e.chargeType === 'VIGNETTE')
      .map(e => `${e.country}:${e.chargeKey}`),
  );
  let sharedVignetteSavings = decimal(0);

  const adjustReturnLegToll = (leg: RouteLeg): TollSummary => {
    const events = leg.tollSummary.events.map(ev => {
      if (ev.chargeType === 'VIGNETTE' && outboundVignetteKeys.has(`${ev.country}:${ev.chargeKey}`)) {
        if (ev.normalizedAmount !== null) {
          sharedVignetteSavings = sharedVignetteSavings.add(ev.normalizedAmount);
        }
        return {
          ...ev,
          vignetteOwnership: 'EXISTING_VALID' as const,
          additionalCashOutflow: '0.00',
          normalizedAmount: '0.00',
        };
      }
      return ev;
    });
    const known = events.reduce((s, e) => (e.normalizedAmount !== null ? s.add(e.normalizedAmount) : s), decimal(0));
    return {
      ...leg.tollSummary,
      events,
      knownTotalAmount: money(known),
      completeTotalAmount:
        leg.tollSummary.coverageStatus === 'VERIFIED_PRICED' || leg.tollSummary.coverageStatus === 'VERIFIED_FREE_ROAD'
          ? money(known)
          : null,
      cashOutflowAdditionalAmount: money(known),
    };
  };

  const approachAdjToll = adjustReturnLegToll(returnApproachLeg);
  const loadedAdjToll = adjustReturnLegToll(returnLoadedLeg);
  const postAdjToll = adjustReturnLegToll(returnPostEmptyLeg);

  const approachEcon = evaluateAlternativeEconomics({
    legs: [returnApproachLeg],
    tollSummary: approachAdjToll,
    revenue: '0.00',
    revenueCurrency: targetCurrency,
    finance: auxFinance,
    evaluatedAt,
    providerLabel,
    isFixture,
  });

  const returnLoadedEcon = evaluateAlternativeEconomics({
    legs: [returnLoadedLeg],
    tollSummary: loadedAdjToll,
    revenue: returnRevenue,
    revenueCurrency: returnCurrency,
    finance: auxFinance,
    evaluatedAt,
    providerLabel,
    isFixture,
  });

  const postEmptyEcon = evaluateAlternativeEconomics({
    legs: [returnPostEmptyLeg],
    tollSummary: postAdjToll,
    revenue: '0.00',
    revenueCurrency: targetCurrency,
    finance: auxFinance,
    evaluatedAt,
    providerLabel,
    isFixture,
  });

  const sumNullable = (vals: Array<string | null>): string | null => {
    if (vals.some(v => v === null)) return null;
    return money(vals.reduce((s, v) => s.add(v!), decimal(0)));
  };

  const scenarioACost = sumNullable([outboundEcon.totalCost, emptyReturnEcon.totalCost]);
  const scenarioBCost = sumNullable([
    outboundEcon.totalCost,
    approachEcon.totalCost,
    returnLoadedEcon.totalCost,
    postEmptyEcon.totalCost,
  ]);
  const scenarioAToll = sumNullable([outboundEcon.tollCost, emptyReturnEcon.tollCost]);
  const scenarioBToll = sumNullable([
    outboundEcon.tollCost,
    approachEcon.tollCost,
    returnLoadedEcon.tollCost,
    postEmptyEcon.tollCost,
  ]);
  const scenarioAFuelCost = sumNullable([outboundEcon.fuelCost, emptyReturnEcon.fuelCost]);
  const scenarioBFuelCost = sumNullable([
    outboundEcon.fuelCost,
    approachEcon.fuelCost,
    returnLoadedEcon.fuelCost,
    postEmptyEcon.fuelCost,
  ]);

  const driverAmount = (econ: RouteEconomicSummary): string | null => {
    const row = econ.lines.find(l => l.category === 'DRIVER');
    if (!row) return '0.00';
    return row.status === 'MISSING' ? null : (row.amount ?? '0.00');
  };
  const scenarioADriver = sumNullable([driverAmount(outboundEcon), driverAmount(emptyReturnEcon)]);
  const scenarioBDriver = sumNullable([
    driverAmount(outboundEcon),
    driverAmount(approachEcon),
    driverAmount(returnLoadedEcon),
    driverAmount(postEmptyEcon),
  ]);

  const scenarioAKm = Number((outboundLeg.distanceKm + emptyReturnLeg.distanceKm).toFixed(2));
  const scenarioBKm = Number(
    (outboundLeg.distanceKm + returnApproachLeg.distanceKm + returnLoadedLeg.distanceKm + returnPostEmptyLeg.distanceKm).toFixed(2),
  );
  const scenarioAEmptyKm = Number(emptyReturnLeg.distanceKm.toFixed(2));
  const scenarioBEmptyKm = Number((returnApproachLeg.distanceKm + returnPostEmptyLeg.distanceKm).toFixed(2));
  const scenarioAMinutes = outboundLeg.drivingMinutes + emptyReturnLeg.drivingMinutes;
  const scenarioBMinutes =
    outboundLeg.drivingMinutes + returnApproachLeg.drivingMinutes + returnLoadedLeg.drivingMinutes + returnPostEmptyLeg.drivingMinutes;

  const covered = [outboundLeg, emptyReturnLeg, returnApproachLeg, returnLoadedLeg, returnPostEmptyLeg]
    .every(leg => leg.distanceKm === 0 || legCovered(leg));
  const comparable =
    covered && !redact
    && outboundEcon.comparable
    && emptyReturnEcon.comparable
    && approachEcon.comparable
    && returnLoadedEcon.comparable
    && postEmptyEcon.comparable
    && scenarioACost !== null
    && scenarioBCost !== null;

  const scenarioAProfit =
    comparable && outboundEcon.revenue !== null
      ? money(decimal(outboundEcon.revenue).sub(scenarioACost!))
      : null;
  const totalRevB =
    outboundEcon.revenue !== null && returnLoadedEcon.revenue !== null
      ? money(decimal(outboundEcon.revenue).add(returnLoadedEcon.revenue))
      : null;
  const scenarioBProfit =
    comparable && totalRevB !== null
      ? money(decimal(totalRevB).sub(scenarioBCost!))
      : null;

  const returnContributionProfit =
    scenarioBProfit !== null && scenarioAProfit !== null
      ? money(decimal(scenarioBProfit).sub(scenarioAProfit))
      : null;

  const totalDaysB = [outboundEcon, approachEcon, returnLoadedEcon, postEmptyEcon].reduce(
    (s, e) => s + Number(e.vehicleDays ?? 0),
    0,
  );

  return {
    comparable,
    economicScope: redact
      ? ('UNAVAILABLE' as const)
      : comparable
        ? ('FULL' as const)
        : finance?.variableOnly
          ? ('VARIABLE' as const)
          : ('UNAVAILABLE' as const),
    currency: targetCurrency,
    scenarioA: {
      label: 'OUTBOUND_PLUS_EMPTY_RETURN' as const,
      totalKm: scenarioAKm,
      emptyKm: scenarioAEmptyKm,
      loadedKm: Number(outboundLeg.distanceKm.toFixed(2)),
      drivingMinutes: scenarioAMinutes,
      tollAmount: redact ? null : scenarioAToll,
      totalCost: redact ? null : scenarioACost,
      profit: redact ? null : scenarioAProfit,
      outboundLegCost: redact ? null : outboundEcon.totalCost,
      emptyReturnLegCost: redact ? null : emptyReturnEcon.totalCost,
      legs: [outboundLeg, emptyReturnLeg],
    },
    scenarioB: {
      label: 'OUTBOUND_PLUS_RETURN_LOAD' as const,
      totalKm: scenarioBKm,
      emptyKm: scenarioBEmptyKm,
      loadedKm: Number((outboundLeg.distanceKm + returnLoadedLeg.distanceKm).toFixed(2)),
      drivingMinutes: scenarioBMinutes,
      tollAmount: redact ? null : scenarioBToll,
      totalCost: redact ? null : scenarioBCost,
      profit: redact ? null : scenarioBProfit,
      outboundLegCost: redact ? null : outboundEcon.totalCost,
      returnApproachLegCost: redact ? null : approachEcon.totalCost,
      returnLoadedLegCost: redact ? null : returnLoadedEcon.totalCost,
      returnPostEmptyLegCost: redact ? null : postEmptyEcon.totalCost,
      legs: [outboundLeg, returnApproachLeg, returnLoadedLeg, returnPostEmptyLeg],
    },
    comparison: {
      incrementalReturnRevenue: redact ? null : returnLoadedEcon.revenue,
      fuelDeltaCost:
        !redact && scenarioBFuelCost !== null && scenarioAFuelCost !== null
          ? money(decimal(scenarioBFuelCost).sub(scenarioAFuelCost))
          : null,
      tollDeltaCost:
        !redact && scenarioBToll !== null && scenarioAToll !== null
          ? money(decimal(scenarioBToll).sub(scenarioAToll))
          : null,
      driverDeltaCost:
        !redact && scenarioBDriver !== null && scenarioADriver !== null
          ? money(decimal(scenarioBDriver).sub(scenarioADriver))
          : null,
      totalKmDelta: decimal(scenarioBKm).sub(scenarioAKm).toFixed(2),
      avoidedEmptyKm: decimal(scenarioAEmptyKm).sub(scenarioBEmptyKm).toFixed(2),
      extraDrivingMinutes: scenarioBMinutes - scenarioAMinutes,
      totalTripProfitWithReturn: redact ? null : scenarioBProfit,
      returnContributionProfit: redact ? null : returnContributionProfit,
      profitPerKm:
        !redact && scenarioBProfit !== null && scenarioBKm > 0
          ? money(decimal(scenarioBProfit).div(scenarioBKm))
          : null,
      profitPerVehicleDay:
        !redact && scenarioBProfit !== null && totalDaysB > 0
          ? money(decimal(scenarioBProfit).div(totalDaysB))
          : null,
      sharedVignetteSavings: redact ? null : money(sharedVignetteSavings),
      redactedByRole: redact,
    },
  };
}
