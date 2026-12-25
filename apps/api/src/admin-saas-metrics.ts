import { Prisma } from '@prisma/client';

const D = (v: string | number | Prisma.Decimal) => new Prisma.Decimal(v);

export interface SubscriptionInput {
  organizationId: string;
  status: 'ACTIVE' | 'PAST_DUE' | 'CANCELLED' | 'TRIAL';
  billingInterval: 'MONTHLY' | 'ANNUAL';
  contractedAmountNet: string; // Decimal string in normalized reporting currency
  currency: string;
  isDemo?: boolean;
  isTest?: boolean;
  isAdmin?: boolean;
}

export interface SaasInputs {
  currency: string;
  subscriptions: SubscriptionInput[];
  priorPeriodMrr?: string | null;
  priorPeriodCustomerCount?: number | null;
  expansionMrr?: string | null;
  contractionMrr?: string | null;
  churnedMrr?: string | null;
  churnedCustomers?: number | null;
  newPayingCustomers?: number | null;
  salesAndMarketingSpend?: string | null;
  directCogs?: string | null;
  operatingExpenses?: string | null;
  fixedMonthlyCosts?: string | null;
  cashBalance?: string | null;
  netCashFlow?: string | null;
}

export interface MetricResult {
  value: string | null;
  status: 'COMPUTED' | 'UNAVAILABLE';
  currency?: string;
  unit: string;
  numerator?: string | null;
  denominator?: string | null;
  reason?: string;
}

export interface SaasMetricsReport {
  currency: string;
  eligibleActiveCustomers: number;
  excludedCount: number;
  mrr: MetricResult;
  arr: MetricResult;
  arpu: MetricResult;
  arpa: MetricResult;
  logoChurnPct: MetricResult;
  revenueChurnPct: MetricResult;
  grrPct: MetricResult;
  nrrPct: MetricResult;
  grossMarginPct: MetricResult;
  operatingMarginPct: MetricResult;
  cac: MetricResult;
  ltv: MetricResult;
  ltvToCac: MetricResult;
  netBurnRate: MetricResult;
  runwayMonths: MetricResult;
  breakEvenCustomers: MetricResult;
}

const unavail = (unit: string, reason: string, currency?: string): MetricResult => ({
  value: null,
  status: 'UNAVAILABLE',
  unit,
  currency,
  reason,
});

export function computeSaasMetrics(input: SaasInputs): SaasMetricsReport {
  let excludedCount = 0;
  const eligibleActive = input.subscriptions.filter((s) => {
    if (s.isDemo || s.isTest || s.isAdmin) {
      excludedCount += 1;
      return false;
    }
    return s.status === 'ACTIVE' && s.currency === input.currency;
  });

  const activeCount = eligibleActive.length;
  let mrrDec = D(0);
  for (const s of eligibleActive) {
    const amt = D(s.contractedAmountNet);
    if (amt.lt(0)) continue;
    // Annual prepayments are strictly amortized over 12 months (accrual MRR)
    mrrDec = mrrDec.plus(s.billingInterval === 'ANNUAL' ? amt.div(12) : amt);
  }

  const mrrStr = mrrDec.toFixed(2);
  const arrDec = mrrDec.mul(12);
  const ccy = input.currency;

  const mrr: MetricResult =
    activeCount > 0
      ? { value: mrrStr, status: 'COMPUTED', currency: ccy, unit: ccy, numerator: mrrStr, denominator: '1' }
      : unavail(ccy, 'NO_ACTIVE_PAYING_SUBSCRIPTIONS', ccy);

  const arr: MetricResult =
    activeCount > 0
      ? { value: arrDec.toFixed(2), status: 'COMPUTED', currency: ccy, unit: ccy, numerator: mrrStr, denominator: '1/12' }
      : unavail(ccy, 'NO_ACTIVE_PAYING_SUBSCRIPTIONS', ccy);

  const arpa: MetricResult =
    activeCount > 0
      ? {
          value: mrrDec.div(activeCount).toFixed(2),
          status: 'COMPUTED',
          currency: ccy,
          unit: `${ccy}/org`,
          numerator: mrrStr,
          denominator: String(activeCount),
        }
      : unavail(`${ccy}/org`, 'DENOMINATOR_ZERO', ccy);

  // ARPU equals ARPA until distinct paying seats are supplied
  const arpu: MetricResult =
    activeCount > 0
      ? {
          value: mrrDec.div(activeCount).toFixed(2),
          status: 'COMPUTED',
          currency: ccy,
          unit: `${ccy}/account`,
          numerator: mrrStr,
          denominator: String(activeCount),
        }
      : unavail(`${ccy}/account`, 'DENOMINATOR_ZERO', ccy);

  const priorCustomers = input.priorPeriodCustomerCount ?? 0;
  const churnedCustomers = input.churnedCustomers ?? null;
  const logoChurnPct: MetricResult =
    priorCustomers > 0 && churnedCustomers !== null
      ? {
          value: D(churnedCustomers).div(priorCustomers).mul(100).toFixed(2),
          status: 'COMPUTED',
          unit: '%',
          numerator: String(churnedCustomers),
          denominator: String(priorCustomers),
        }
      : unavail('%', 'PRIOR_CUSTOMER_COHORT_MISSING');

  const priorMrr = input.priorPeriodMrr ? D(input.priorPeriodMrr) : null;
  const churnedMrr = input.churnedMrr ? D(input.churnedMrr) : null;
  const contractionMrr = input.contractionMrr ? D(input.contractionMrr) : D(0);
  const expansionMrr = input.expansionMrr ? D(input.expansionMrr) : D(0);

  const revenueChurnPct: MetricResult =
    priorMrr && priorMrr.gt(0) && churnedMrr !== null
      ? {
          value: churnedMrr.div(priorMrr).mul(100).toFixed(2),
          status: 'COMPUTED',
          unit: '%',
          numerator: churnedMrr.toFixed(2),
          denominator: priorMrr.toFixed(2),
        }
      : unavail('%', 'PRIOR_MRR_OR_CHURN_MISSING');

  const grrPct: MetricResult =
    priorMrr && priorMrr.gt(0) && churnedMrr !== null
      ? {
          value: Prisma.Decimal.min(
            D(100),
            Prisma.Decimal.max(D(0), priorMrr.minus(churnedMrr).minus(contractionMrr).div(priorMrr).mul(100)),
          ).toFixed(2),
          status: 'COMPUTED',
          unit: '%',
          numerator: priorMrr.minus(churnedMrr).minus(contractionMrr).toFixed(2),
          denominator: priorMrr.toFixed(2),
        }
      : unavail('%', 'PRIOR_MRR_OR_CHURN_MISSING');

  const nrrPct: MetricResult =
    priorMrr && priorMrr.gt(0) && churnedMrr !== null
      ? {
          value: Prisma.Decimal.max(
            D(0),
            priorMrr.plus(expansionMrr).minus(churnedMrr).minus(contractionMrr).div(priorMrr).mul(100),
          ).toFixed(2),
          status: 'COMPUTED',
          unit: '%',
          numerator: priorMrr.plus(expansionMrr).minus(churnedMrr).minus(contractionMrr).toFixed(2),
          denominator: priorMrr.toFixed(2),
        }
      : unavail('%', 'PRIOR_MRR_OR_CHURN_MISSING');

  const cogs = input.directCogs !== undefined && input.directCogs !== null ? D(input.directCogs) : null;
  const grossMarginPct: MetricResult =
    mrrDec.gt(0) && cogs !== null
      ? {
          value: mrrDec.minus(cogs).div(mrrDec).mul(100).toFixed(2),
          status: 'COMPUTED',
          unit: '%',
          numerator: mrrDec.minus(cogs).toFixed(2),
          denominator: mrrStr,
        }
      : unavail('%', 'COGS_OR_REVENUE_MISSING');

  const opex =
    input.operatingExpenses !== undefined && input.operatingExpenses !== null
      ? D(input.operatingExpenses)
      : null;
  const operatingMarginPct: MetricResult =
    mrrDec.gt(0) && cogs !== null && opex !== null
      ? {
          value: mrrDec.minus(cogs).minus(opex).div(mrrDec).mul(100).toFixed(2),
          status: 'COMPUTED',
          unit: '%',
          numerator: mrrDec.minus(cogs).minus(opex).toFixed(2),
          denominator: mrrStr,
        }
      : unavail('%', 'OPEX_OR_COGS_MISSING');

  const smSpend = input.salesAndMarketingSpend ? D(input.salesAndMarketingSpend) : null;
  const newCust = input.newPayingCustomers ?? 0;
  const cac: MetricResult =
    smSpend !== null && newCust > 0
      ? {
          value: smSpend.div(newCust).toFixed(2),
          status: 'COMPUTED',
          currency: ccy,
          unit: `${ccy}/customer`,
          numerator: smSpend.toFixed(2),
          denominator: String(newCust),
        }
      : unavail(`${ccy}/customer`, 'SM_SPEND_OR_NEW_CUSTOMERS_MISSING', ccy);

  const churnRateDec =
    priorMrr && priorMrr.gt(0) && churnedMrr && churnedMrr.gt(0) ? churnedMrr.div(priorMrr) : null;
  const gmDec = mrrDec.gt(0) && cogs !== null ? mrrDec.minus(cogs).div(mrrDec) : null;
  const ltv: MetricResult =
    activeCount > 0 && gmDec && gmDec.gt(0) && churnRateDec && churnRateDec.gt(0)
      ? {
          value: mrrDec.div(activeCount).mul(gmDec).div(churnRateDec).toFixed(2),
          status: 'COMPUTED',
          currency: ccy,
          unit: ccy,
          numerator: mrrDec.div(activeCount).mul(gmDec).toFixed(2),
          denominator: churnRateDec.toFixed(4),
        }
      : unavail(ccy, 'REQUIRES_POSITIVE_CHURN_AND_GROSS_MARGIN', ccy);

  const ltvToCac: MetricResult =
    ltv.value !== null && cac.value !== null && D(cac.value).gt(0)
      ? {
          value: D(ltv.value).div(D(cac.value)).toFixed(2),
          status: 'COMPUTED',
          unit: 'x',
          numerator: ltv.value,
          denominator: cac.value,
        }
      : unavail('x', 'LTV_OR_CAC_UNAVAILABLE');

  const netCash =
    input.netCashFlow !== undefined && input.netCashFlow !== null ? D(input.netCashFlow) : null;
  const netBurnRate: MetricResult =
    netCash !== null
      ? {
          value: netCash.lt(0) ? netCash.abs().toFixed(2) : '0.00',
          status: 'COMPUTED',
          currency: ccy,
          unit: `${ccy}/month`,
          numerator: netCash.toFixed(2),
          denominator: '1 month',
        }
      : unavail(`${ccy}/month`, 'CASH_FLOW_MISSING', ccy);

  const cashBal = input.cashBalance ? D(input.cashBalance) : null;
  const runwayMonths: MetricResult =
    cashBal !== null && netBurnRate.value !== null && D(netBurnRate.value).gt(0)
      ? {
          value: cashBal.div(D(netBurnRate.value)).toFixed(1),
          status: 'COMPUTED',
          unit: 'months',
          numerator: cashBal.toFixed(2),
          denominator: netBurnRate.value,
        }
      : unavail('months', 'NO_POSITIVE_BURN_OR_CASH_MISSING');

  const fixedCosts = input.fixedMonthlyCosts ? D(input.fixedMonthlyCosts) : null;
  const contribPerCustomer =
    activeCount > 0 && gmDec && gmDec.gt(0) ? mrrDec.div(activeCount).mul(gmDec) : null;
  const breakEvenCustomers: MetricResult =
    fixedCosts !== null && contribPerCustomer !== null && contribPerCustomer.gt(0)
      ? {
          value: String(fixedCosts.div(contribPerCustomer).ceil().toNumber()),
          status: 'COMPUTED',
          unit: 'customers',
          numerator: fixedCosts.toFixed(2),
          denominator: contribPerCustomer.toFixed(2),
        }
      : unavail('customers', 'FIXED_COSTS_OR_CONTRIBUTION_MISSING');

  return {
    currency: ccy,
    eligibleActiveCustomers: activeCount,
    excludedCount,
    mrr,
    arr,
    arpu,
    arpa,
    logoChurnPct,
    revenueChurnPct,
    grrPct,
    nrrPct,
    grossMarginPct,
    operatingMarginPct,
    cac,
    ltv,
    ltvToCac,
    netBurnRate,
    runwayMonths,
    breakEvenCustomers,
  };
}

export const METRIC_DEFINITIONS = [
  { key: 'MRR', version: '1.0.0', formula: 'SUM(active monthly net) + SUM(active annual net / 12)', denominator: '1', excludes: 'demo, test, admin, cancelled, unpaid', source: 'corp_journal_entries_v1 / Subscription' },
  { key: 'ARR', version: '1.0.0', formula: 'MRR * 12', denominator: '1/12', excludes: 'demo, test, admin', source: 'derived' },
  { key: 'ARPA', version: '1.0.0', formula: 'MRR / eligible active organizations', denominator: 'active_orgs', excludes: 'demo, test, admin', source: 'derived' },
  { key: 'CAC', version: '1.0.0', formula: 'Attributable S&M spend / new paying customers', denominator: 'new_paying_customers', excludes: 'unpaid trials', source: 'corp_journal_entries_v1' },
  { key: 'GRR', version: '1.0.0', formula: 'clamp(0, 100, (priorMRR - churnedMRR - contractionMRR) / priorMRR * 100)', denominator: 'prior_mrr', excludes: 'expansion', source: 'derived' },
  { key: 'NRR', version: '1.0.0', formula: '(priorMRR + expansionMRR - churnedMRR - contractionMRR) / priorMRR * 100', denominator: 'prior_mrr', excludes: 'demo, test, admin', source: 'derived' },
  { key: 'LTV', version: '1.0.0', formula: '(ARPA * grossMargin) / revenueChurnRate', denominator: 'revenue_churn_rate', excludes: 'zero churn (returns UNAVAILABLE)', source: 'derived' },
  { key: 'NET_BURN', version: '1.0.0', formula: 'max(0, -netCashFlow)', denominator: '1 month', excludes: 'non-cash accruals', source: 'corp_journal_entries_v1 (cash_date)' },
  { key: 'RUNWAY', version: '1.0.0', formula: 'cashBalance / netBurnRate', denominator: 'net_burn_rate', excludes: 'zero burn', source: 'corp_journal_entries_v1' },
  { key: 'BREAK_EVEN', version: '1.0.0', formula: 'ceil(fixedMonthlyCosts / (ARPA * grossMargin))', denominator: 'contribution_per_customer', excludes: 'negative margin', source: 'corp_journal_entries_v1' },
];
