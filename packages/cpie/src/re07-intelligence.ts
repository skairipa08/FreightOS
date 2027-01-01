import DecimalJs from 'decimal.js';
import type { Exchange } from '@freightos/contracts';
import { validSource } from './index';

type Currency = Exchange['from'];

const Decimal = DecimalJs.clone({ precision: 38, rounding: DecimalJs.ROUND_HALF_UP });
const dec = (v: string | number | DecimalJs = 0) => new Decimal(v);
const fmt = (v: DecimalJs) => v.toFixed(2);

export type SavingsKind = 'REALIZED' | 'VERIFIED_POTENTIAL' | 'HYPOTHETICAL';

export interface SavingsCandidateEntry {
  savingsEventKey: string;
  kind: SavingsKind;
  amount: string;
  serverBaselineSnapshotId?: string | null;
  completedTripActualId?: string | null;
  ledgerReconciled?: boolean;
  // Kept optional so legacy callers cannot fake REALIZED without server evidence
  hasFrozenBaseline?: boolean;
  hasActualCompletedTripEvidence?: boolean;
}

/**
 * RE-07 Savings Radar (RE-AUD-28 hardened):
 * - REALIZED requires immutable server-side baseline snapshot ID + completed trip actual ID + ledgerReconciled=true.
 * - Rejects duplicate conflicting savingsEventKeys explicitly.
 */
export function evaluateSavingsRadar(entries: readonly SavingsCandidateEntry[]) {
  const seen = new Map<string, string>();
  const conflicts: Array<{ savingsEventKey: string; existingAmount: string; incomingAmount: string }> = [];
  let realized = dec(0);
  let verifiedPotential = dec(0);
  let hypothetical = dec(0);
  let duplicatesSkipped = 0;
  let downgradedToHypothetical = 0;

  for (const e of entries) {
    const amt = dec(e.amount);
    if (!amt.isFinite() || amt.lte(0)) continue;
    const prev = seen.get(e.savingsEventKey);
    if (prev !== undefined) {
      if (prev === fmt(amt)) {
        duplicatesSkipped++;
      } else {
        conflicts.push({ savingsEventKey: e.savingsEventKey, existingAmount: prev, incomingAmount: fmt(amt) });
      }
      continue;
    }
    seen.set(e.savingsEventKey, fmt(amt));

    const serverVerifiedBaseline = Boolean(e.serverBaselineSnapshotId && e.serverBaselineSnapshotId.trim());
    const serverVerifiedActual = Boolean(e.completedTripActualId && e.completedTripActualId.trim()) && e.ledgerReconciled === true;

    if (e.kind === 'REALIZED') {
      if (serverVerifiedBaseline && serverVerifiedActual) {
        realized = realized.add(amt);
      } else {
        hypothetical = hypothetical.add(amt);
        downgradedToHypothetical++;
      }
    } else if (e.kind === 'VERIFIED_POTENTIAL') {
      if (serverVerifiedBaseline) {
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
    conflicts,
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
  currency: Currency;
  activeVehicles: number;
  monthlyRevenuePerVehicle: string;
  monthlyFuelPerVehicle: string;
  monthlyTollsPerVehicle: string;
  monthlyDriverPerVehicle: string;
  monthlyMaintenanceTyrePerVehicle: string;
  monthlyFixedPerVehicle: string;
  baseUtilizationPct: number;
  seasonalityFactors?: readonly number[];
  hasVerifiedHistoricalBaseline: boolean;
}

/**
 * RE-07 12-month fleet forecast (RE-AUD-26 hardened):
 * - Validates vehicle count, utilization (0..100], non-negative inputs, and seasonality factors.
 * - Applies utilization ratio cleanly to revenue & variable costs while keeping fixed costs distinct.
 */
export function projectTwelveMonthFleet(input: FleetForecastInputs) {
  if (!Number.isInteger(input.activeVehicles) || input.activeVehicles <= 0) {
    throw new Error('INVALID_ACTIVE_VEHICLES');
  }
  if (!Number.isFinite(input.baseUtilizationPct) || input.baseUtilizationPct <= 0 || input.baseUtilizationPct > 100) {
    throw new Error('INVALID_UTILIZATION_PCT');
  }
  const moneyInputs = [
    input.monthlyRevenuePerVehicle,
    input.monthlyFuelPerVehicle,
    input.monthlyTollsPerVehicle,
    input.monthlyDriverPerVehicle,
    input.monthlyMaintenanceTyrePerVehicle,
    input.monthlyFixedPerVehicle,
  ];
  if (moneyInputs.some(v => {
    const d = dec(v);
    return !d.isFinite() || d.isNegative();
  })) {
    throw new Error('INVALID_FORECAST_AMOUNT');
  }
  const seasons = input.seasonalityFactors && input.seasonalityFactors.length === 12
    ? input.seasonalityFactors
    : Array.from({ length: 12 }, () => 1.0);
  if (seasons.some(s => !Number.isFinite(s) || s <= 0)) {
    throw new Error('INVALID_SEASONALITY_FACTOR');
  }

  const warnings: string[] = [];
  if (!input.hasVerifiedHistoricalBaseline) warnings.push('MISSING_VERIFIED_HISTORICAL_BASELINE');

  const buildScenario = (label: 'LOW' | 'BASE' | 'HIGH', utilMult: number, varCostMult: string) => {
    const effectiveUtilPct = Math.min(100, input.baseUtilizationPct * utilMult);
    const utilRatio = dec(effectiveUtilPct).div(dec(input.baseUtilizationPct));
    const months = seasons.map((s, idx) => {
      const n = dec(input.activeVehicles);
      const rev = n.mul(input.monthlyRevenuePerVehicle).mul(s).mul(utilRatio);
      const varCost = n.mul(
        dec(input.monthlyFuelPerVehicle)
          .add(input.monthlyTollsPerVehicle)
          .add(input.monthlyMaintenanceTyrePerVehicle),
      ).mul(s).mul(utilRatio).mul(varCostMult);
      const fixedCost = n.mul(dec(input.monthlyDriverPerVehicle).add(input.monthlyFixedPerVehicle));
      const cost = varCost.add(fixedCost);
      const profit = rev.sub(cost);
      return {
        month: idx + 1,
        utilizationPct: Number(effectiveUtilPct.toFixed(1)),
        revenue: fmt(rev),
        variableCost: fmt(varCost),
        fixedCost: fmt(fixedCost),
        cost: fmt(cost),
        operatingProfit: fmt(profit),
      };
    });
    const annualRev = months.reduce((acc, m) => acc.add(m.revenue), dec(0));
    const annualCost = months.reduce((acc, m) => acc.add(m.cost), dec(0));
    const annualVar = months.reduce((acc, m) => acc.add(m.variableCost), dec(0));
    const annualFixed = months.reduce((acc, m) => acc.add(m.fixedCost), dec(0));
    return {
      scenario: label,
      utilizationPct: Number(effectiveUtilPct.toFixed(1)),
      months,
      annualRevenue: fmt(annualRev),
      annualVariableCost: fmt(annualVar),
      annualFixedCost: fmt(annualFixed),
      annualCost: fmt(annualCost),
      annualOperatingProfit: fmt(annualRev.sub(annualCost)),
    };
  };

  return {
    currency: input.currency,
    label: 'FORECAST_ESTIMATE_NOT_ACTUAL' as const,
    warnings,
    scenarios: {
      low: buildScenario('LOW', 0.9, '1.08'),
      base: buildScenario('BASE', 1.0, '1.00'),
      high: buildScenario('HIGH', 1.08, '0.95'),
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
  currency: Currency;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
}

/**
 * RE-08 Deterministic rule-based action assistant (RE-AUD-27 hardened):
 * - Normalizes impacts into `targetCurrency` using verified dated FX BEFORE ranking.
 * - Never compares raw mixed-currency amounts; missing-FX actions are returned separately.
 */
export function rankDeterministicActions(
  facts: readonly DeterministicActionFact[],
  fx?: { targetCurrency: Currency; day: string; exchange: readonly Exchange[] },
) {
  const confRank: Record<DeterministicActionFact['confidence'], number> = {
    HIGH: 0,
    MEDIUM: 1,
    LOW: 2,
  };
  const rankedInput: Array<DeterministicActionFact & { normalizedImpact: string; normalizedCurrency: Currency }> = [];
  const unrankedMissingFx: DeterministicActionFact[] = [];

  for (const f of facts) {
    const raw = dec(f.estimatedMonthlyImpact);
    if (!raw.isFinite()) continue;
    if (!fx || f.currency === fx.targetCurrency) {
      rankedInput.push({
        ...f,
        normalizedImpact: fmt(raw),
        normalizedCurrency: fx?.targetCurrency ?? f.currency,
      });
      continue;
    }
    const rate = fx.exchange.find(
      r => r.from === f.currency && r.to === fx.targetCurrency && r.date === fx.day && validSource(r.source, fx.day) && dec(r.rate).gt(0),
    );
    if (!rate) {
      unrankedMissingFx.push(f);
      continue;
    }
    rankedInput.push({
      ...f,
      normalizedImpact: fmt(raw.mul(rate.rate)),
      normalizedCurrency: fx.targetCurrency,
    });
  }

  const ranked = rankedInput
    .sort((a, b) =>
      dec(b.normalizedImpact).cmp(dec(a.normalizedImpact))
      || confRank[a.confidence] - confRank[b.confidence]
      || a.id.localeCompare(b.id),
    )
    .map((f, idx) => ({
      rank: idx + 1,
      ...f,
      requiresHumanApproval: true as const,
      autonomousExecutionAllowed: false as const,
    }));

  // Preserve backward-compatible array return when fx options are omitted
  if (!fx) return ranked;
  return { ranked, unrankedMissingFx };
}
