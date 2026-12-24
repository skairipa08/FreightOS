import DecimalJs from 'decimal.js';

const Decimal = DecimalJs.clone({ precision: 38, rounding: DecimalJs.ROUND_HALF_UP });
const dec = (v: string | number | DecimalJs = 0) => new Decimal(v);
const fmt = (v: DecimalJs) => v.toFixed(2);

export type SavingsKind = 'REALIZED' | 'VERIFIED_POTENTIAL' | 'HYPOTHETICAL';

export interface SavingsCandidateEntry {
  savingsEventKey: string;
  kind: SavingsKind;
  amount: string;
  hasFrozenBaseline: boolean;
  hasActualCompletedTripEvidence: boolean;
}

/**
 * RE-07 Savings Radar: strictly separates REALIZED, VERIFIED_POTENTIAL, and HYPOTHETICAL savings.
 * - Realized claims REQUIRE completed-trip actual evidence and a frozen baseline (otherwise downgraded).
 * - Deduplicates by savingsEventKey to prevent double counting across trips/customers/vehicles.
 */
export function evaluateSavingsRadar(entries: readonly SavingsCandidateEntry[]) {
  const seen = new Set<string>();
  let realized = dec(0);
  let verifiedPotential = dec(0);
  let hypothetical = dec(0);
  let duplicatesSkipped = 0;
  let downgradedToHypothetical = 0;

  for (const e of entries) {
    if (seen.has(e.savingsEventKey)) {
      duplicatesSkipped++;
      continue;
    }
    seen.add(e.savingsEventKey);
    const amt = dec(e.amount);
    if (!amt.isFinite() || amt.lte(0)) continue;

    if (e.kind === 'REALIZED') {
      if (e.hasFrozenBaseline && e.hasActualCompletedTripEvidence) {
        realized = realized.add(amt);
      } else {
        hypothetical = hypothetical.add(amt);
        downgradedToHypothetical++;
      }
    } else if (e.kind === 'VERIFIED_POTENTIAL') {
      if (e.hasFrozenBaseline) {
        verifiedPotential = verifiedPotential.add(amt);
      } else {
        hypothetical = hypothetical.add(amt);
        downgradedToHypothetical++;
      }
    } else {
      hypothetical = hypothetical.add(amt);
    }
  }

  return {
    realized: fmt(realized),
    verifiedPotential: fmt(verifiedPotential),
    hypothetical: fmt(hypothetical),
    duplicatesSkipped,
    downgradedToHypothetical,
  };
}

export interface CustomerProfitabilityRow {
  customerId: string;
  revenue: string;
  unpaidReceivables: string;
  fuelCost: string;
  tollCost: string;
  driverCost: string;
  maintenanceCost: string;
  waitingCost: string;
  fixedAllocatedCost: string;
  emptyKm: number;
  incidentExposure: string;
  incidentDenominatorTrips: number;
}

/**
 * RE-07 Customer profitability reconciliation: separates unpaid receivables (cash timing)
 * from operating profit and reconciles attributable totals against the canonical ledger.
 */
export function reconcileCustomerProfitability(params: {
  rows: readonly CustomerProfitabilityRow[];
  canonicalLedgerTotalCost: string;
  canonicalLedgerTotalRevenue: string;
}) {
  let totalRev = dec(0);
  let totalCost = dec(0);
  let totalReceivables = dec(0);

  const customers = params.rows.map(r => {
    const rev = dec(r.revenue);
    const cost = dec(r.fuelCost)
      .add(r.tollCost)
      .add(r.driverCost)
      .add(r.maintenanceCost)
      .add(r.waitingCost)
      .add(r.fixedAllocatedCost);
    const profit = rev.sub(cost);
    totalRev = totalRev.add(rev);
    totalCost = totalCost.add(cost);
    totalReceivables = totalReceivables.add(r.unpaidReceivables);

    return {
      customerId: r.customerId,
      revenue: fmt(rev),
      operatingCost: fmt(cost),
      operatingProfit: fmt(profit),
      operatingMarginPct: rev.gt(0) ? profit.div(rev).mul(100).toFixed(2) : null,
      unpaidReceivables: fmt(dec(r.unpaidReceivables)),
      emptyKm: r.emptyKm,
      incidentExposure: fmt(dec(r.incidentExposure)),
      incidentDenominatorTrips: r.incidentDenominatorTrips,
    };
  });

  const revDelta = totalRev.sub(dec(params.canonicalLedgerTotalRevenue));
  const costDelta = totalCost.sub(dec(params.canonicalLedgerTotalCost));

  return {
    customers,
    totals: {
      revenue: fmt(totalRev),
      operatingCost: fmt(totalCost),
      operatingProfit: fmt(totalRev.sub(totalCost)),
      unpaidReceivables: fmt(totalReceivables),
    },
    reconciliation: {
      revenueDeltaVsLedger: fmt(revDelta),
      costDeltaVsLedger: fmt(costDelta),
      reconciled: revDelta.isZero() && costDelta.isZero(),
    },
  };
}

export interface FleetForecastInputs {
  currency: 'TRY' | 'EUR' | 'USD' | 'GBP';
  activeVehicles: number;
  monthlyRevenuePerVehicle: string;
  monthlyFuelPerVehicle: string;
  monthlyTollsPerVehicle: string;
  monthlyDriverPerVehicle: string;
  monthlyMaintenanceTyrePerVehicle: string;
  monthlyFixedPerVehicle: string;
  baseUtilizationPct: number;
  seasonalityFactors?: readonly number[]; // length 12 optional
  hasVerifiedHistoricalBaseline: boolean;
}

/**
 * RE-07 12-month fleet forecast with LOW / BASE / HIGH scenarios.
 * Clearly labeled as ESTIMATE; never presents forecasts as guaranteed savings or actuals.
 */
export function projectTwelveMonthFleet(input: FleetForecastInputs) {
  const warnings: string[] = [];
  if (!input.hasVerifiedHistoricalBaseline) warnings.push('MISSING_VERIFIED_HISTORICAL_BASELINE');
  const seasons = input.seasonalityFactors && input.seasonalityFactors.length === 12
    ? input.seasonalityFactors
    : Array.from({ length: 12 }, () => 1.0);

  const buildScenario = (label: 'LOW' | 'BASE' | 'HIGH', revMult: string, varCostMult: string) => {
    const months = seasons.map((s, idx) => {
      const n = dec(input.activeVehicles);
      const rev = n.mul(input.monthlyRevenuePerVehicle).mul(s).mul(revMult);
      const varCost = n.mul(
        dec(input.monthlyFuelPerVehicle)
          .add(input.monthlyTollsPerVehicle)
          .add(input.monthlyMaintenanceTyrePerVehicle),
      ).mul(s).mul(varCostMult);
      const fixedCost = n.mul(dec(input.monthlyDriverPerVehicle).add(input.monthlyFixedPerVehicle));
      const cost = varCost.add(fixedCost);
      const profit = rev.sub(cost);
      return { month: idx + 1, revenue: fmt(rev), cost: fmt(cost), operatingProfit: fmt(profit) };
    });
    const annualRev = months.reduce((acc, m) => acc.add(m.revenue), dec(0));
    const annualCost = months.reduce((acc, m) => acc.add(m.cost), dec(0));
    return {
      scenario: label,
      months,
      annualRevenue: fmt(annualRev),
      annualCost: fmt(annualCost),
      annualOperatingProfit: fmt(annualRev.sub(annualCost)),
    };
  };

  return {
    currency: input.currency,
    label: 'FORECAST_ESTIMATE_NOT_ACTUAL' as const,
    warnings,
    scenarios: {
      low: buildScenario('LOW', '0.90', '1.08'),
      base: buildScenario('BASE', '1.00', '1.00'),
      high: buildScenario('HIGH', '1.08', '0.95'),
    },
  };
}

export interface DeterministicActionFact {
  id: string;
  category:
    | 'RETURN_LOAD_OPPORTUNITY'
    | 'EXCESSIVE_EMPTY_KM'
    | 'EXPENSIVE_ROUTE'
    | 'INEFFICIENT_REFUELLING'
    | 'UNPROFITABLE_CUSTOMER'
    | 'UNDERUTILIZED_VEHICLE'
    | 'MAINTENANCE_CASHFLOW_RISK';
  reasonCode: string;
  evidenceSummary: string;
  estimatedMonthlyImpact: string;
  currency: 'TRY' | 'EUR' | 'USD' | 'GBP';
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
}

/**
 * RE-08 Deterministic rule-based action assistant (no LLM APIs, no autonomous execution).
 */
export function rankDeterministicActions(facts: readonly DeterministicActionFact[]) {
  const confRank: Record<DeterministicActionFact['confidence'], number> = {
    HIGH: 0,
    MEDIUM: 1,
    LOW: 2,
  };
  return [...facts]
    .filter(f => dec(f.estimatedMonthlyImpact).isFinite())
    .sort((a, b) =>
      dec(b.estimatedMonthlyImpact).cmp(dec(a.estimatedMonthlyImpact))
      || confRank[a.confidence] - confRank[b.confidence]
      || a.id.localeCompare(b.id),
    )
    .map((f, idx) => ({
      rank: idx + 1,
      ...f,
      requiresHumanApproval: true as const,
      autonomousExecutionAllowed: false as const,
    }));
}
