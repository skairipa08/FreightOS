import { Prisma } from '@prisma/client';

const D = (v: string | number | Prisma.Decimal) => new Prisma.Decimal(v);

export interface SubscriptionInput {
  subscriptionId?: string;
  organizationId: string;
  payingUserId?: string | null;
  status: 'ACTIVE' | 'PAST_DUE' | 'CANCELLED' | 'TRIAL';
  billingInterval: 'MONTHLY' | 'ANNUAL';
  contractedAmountNet: string;
  refundedAmountNet?: string;
  currency: string;
  isFreeSoloPilot?: boolean;
  isDemo?: boolean;
  isTest?: boolean;
  isAdmin?: boolean;
}

export interface SaasInputs {
  currency: string;
  asOfDate?: string;
  /** Exact number of calendar months covered by period flow metrics (COGS, OPEX, S&M, netCashFlow). Defaults to 1. */
  periodMonths?: number;
  /** Explicit calculation scope to prevent mixing segment-filtered inputs with company-wide costs. */
  calculationScope?: 'COMPANY_WIDE' | 'SEGMENT_SCOPED';
  subscriptions: SubscriptionInput[];
  distinctPayingUsers?: number | null;
  recognizedRevenuePeriod?: string | null;
  cashCollectedPeriod?: string | null;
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
  modeled?: boolean;
  currency?: string;
  unit: string;
  numerator?: string | null;
  denominator?: string | null;
  timeBasis?: 'MONTHLY' | 'MONTHLY_NORMALIZED' | 'PERIOD' | 'POINT_IN_TIME';
  periodMonths?: string;
  calculationScope?: 'COMPANY_WIDE' | 'SEGMENT_SCOPED';
  reason?: string;
}

export interface SaasMetricsReport {
  currency: string;
  asOfDate: string | null;
  calculationScope: 'COMPANY_WIDE' | 'SEGMENT_SCOPED';
  timeBasis: 'MONTHLY_NORMALIZED';
  periodMonths: string;
  eligibleUniqueOrganizations: number;
  eligibleUniquePayingUsers: number | null;
  excludedCount: number;
  contractedMrr: MetricResult;
  recognizedRevenue: MetricResult;
  cashCollected: MetricResult;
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

const unavail = (unit: string, reason: string, currency?: string, modeled = false): MetricResult => ({
  value: null,
  status: 'UNAVAILABLE',
  modeled,
  unit,
  currency,
  reason,
});

export function computeSaasMetrics(input: SaasInputs): SaasMetricsReport {
  let excludedCount = 0;
  const uniqueOrgs = new Set<string>();
  const uniqueUsers = new Set<string>();
  let mrrDec = D(0);

  for (const s of input.subscriptions) {
    if (s.isDemo || s.isTest || s.isAdmin || s.isFreeSoloPilot) {
      excludedCount += 1;
      continue;
    }
    if (s.status !== 'ACTIVE' || s.currency !== input.currency) continue;
    const gross = D(s.contractedAmountNet);
    const refund = D(s.refundedAmountNet ?? '0');
    const net = Prisma.Decimal.max(D(0), gross.minus(refund));
    if (net.lte(0)) {
      excludedCount += 1;
      continue;
    }
    uniqueOrgs.add(s.organizationId);
    if (s.payingUserId) uniqueUsers.add(s.payingUserId);
    mrrDec = mrrDec.plus(s.billingInterval === 'ANNUAL' ? net.div(12) : net);
  }

  const orgCount = uniqueOrgs.size;
  const userCount =
    input.distinctPayingUsers !== undefined && input.distinctPayingUsers !== null
      ? input.distinctPayingUsers
      : uniqueUsers.size > 0
        ? uniqueUsers.size
        : null;
  const mrrStr = mrrDec.toFixed(2);
  const ccy = input.currency;
  const calculationScope: 'COMPANY_WIDE' | 'SEGMENT_SCOPED' = input.calculationScope ?? 'COMPANY_WIDE';
  const periodFactor =
    input.periodMonths !== undefined && Number.isFinite(input.periodMonths) && input.periodMonths > 0
      ? D(input.periodMonths)
      : D(1);
  const periodMonthsStr = periodFactor.toFixed(4);

  const mrr: MetricResult =
    orgCount > 0
      ? { value: mrrStr, status: 'COMPUTED', currency: ccy, unit: ccy, numerator: mrrStr, denominator: '1' }
      : unavail(ccy, 'NO_ACTIVE_PAYING_ORGANIZATIONS', ccy);

  const recognizedRevenue: MetricResult =
    input.recognizedRevenuePeriod !== undefined && input.recognizedRevenuePeriod !== null
      ? { value: D(input.recognizedRevenuePeriod).toFixed(2), status: 'COMPUTED', currency: ccy, unit: ccy }
      : unavail(ccy, 'RECOGNIZED_REVENUE_NOT_PROVIDED', ccy);

  const cashCollected: MetricResult =
    input.cashCollectedPeriod !== undefined && input.cashCollectedPeriod !== null
      ? { value: D(input.cashCollectedPeriod).toFixed(2), status: 'COMPUTED', currency: ccy, unit: ccy }
      : unavail(ccy, 'CASH_COLLECTIONS_NOT_PROVIDED', ccy);

  const arr: MetricResult =
    orgCount > 0
      ? { value: mrrDec.mul(12).toFixed(2), status: 'COMPUTED', currency: ccy, unit: ccy, numerator: mrrStr, denominator: '1/12' }
      : unavail(ccy, 'NO_ACTIVE_PAYING_ORGANIZATIONS', ccy);

  // A03-01: ARPA uses UNIQUE paying organizations; ARPU NEVER falls back to ARPA!
  const arpa: MetricResult =
    orgCount > 0
      ? {
          value: mrrDec.div(orgCount).toFixed(2),
          status: 'COMPUTED',
          currency: ccy,
          unit: `${ccy}/org`,
          numerator: mrrStr,
          denominator: String(orgCount),
        }
      : unavail(`${ccy}/org`, 'DENOMINATOR_ZERO', ccy);

  const arpu: MetricResult =
    userCount !== null && userCount > 0
      ? {
          value: mrrDec.div(userCount).toFixed(2),
          status: 'COMPUTED',
          currency: ccy,
          unit: `${ccy}/user`,
          numerator: mrrStr,
          denominator: String(userCount),
        }
      : unavail(`${ccy}/user`, 'DISTINCT_PAYING_USERS_UNKNOWN', ccy);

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
  const monthlyCogs = cogs !== null ? cogs.div(periodFactor) : null;
  const grossMarginPct: MetricResult =
    mrrDec.gt(0) && monthlyCogs !== null
      ? {
          value: mrrDec.minus(monthlyCogs).div(mrrDec).mul(100).toFixed(2),
          status: 'COMPUTED',
          unit: '%',
          numerator: mrrDec.minus(monthlyCogs).toFixed(2),
          denominator: mrrStr,
          timeBasis: 'MONTHLY_NORMALIZED',
          periodMonths: periodMonthsStr,
          calculationScope,
        }
      : unavail('%', 'COGS_OR_REVENUE_MISSING');

  const opex = input.operatingExpenses !== undefined && input.operatingExpenses !== null ? D(input.operatingExpenses) : null;
  const monthlyOpex = opex !== null ? opex.div(periodFactor) : null;
  const operatingMarginPct: MetricResult =
    mrrDec.gt(0) && monthlyCogs !== null && monthlyOpex !== null
      ? {
          value: mrrDec.minus(monthlyCogs).minus(monthlyOpex).div(mrrDec).mul(100).toFixed(2),
          status: 'COMPUTED',
          unit: '%',
          numerator: mrrDec.minus(monthlyCogs).minus(monthlyOpex).toFixed(2),
          denominator: mrrStr,
          timeBasis: 'MONTHLY_NORMALIZED',
          periodMonths: periodMonthsStr,
          calculationScope,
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
          unit: `${ccy}/org`,
          numerator: smSpend.toFixed(2),
          denominator: String(newCust),
          timeBasis: 'PERIOD',
          periodMonths: periodMonthsStr,
          calculationScope,
        }
      : unavail(`${ccy}/org`, 'SM_SPEND_OR_NEW_CUSTOMERS_MISSING', ccy);

  const churnRateDec =
    priorMrr && priorMrr.gt(0) && churnedMrr && churnedMrr.gt(0) ? churnedMrr.div(priorMrr) : null;
  const gmDec = mrrDec.gt(0) && monthlyCogs !== null ? mrrDec.minus(monthlyCogs).div(mrrDec) : null;
  const ltv: MetricResult =
    orgCount > 0 && gmDec && gmDec.gt(0) && churnRateDec && churnRateDec.gt(0)
      ? {
          value: mrrDec.div(orgCount).mul(gmDec).div(churnRateDec).toFixed(2),
          status: 'COMPUTED',
          modeled: true,
          currency: ccy,
          unit: ccy,
          numerator: mrrDec.div(orgCount).mul(gmDec).toFixed(2),
          denominator: churnRateDec.toFixed(4),
        }
      : unavail(ccy, 'REQUIRES_POSITIVE_CHURN_AND_GROSS_MARGIN', ccy, true);

  const ltvToCac: MetricResult =
    ltv.value !== null && cac.value !== null && D(cac.value).gt(0)
      ? {
          value: D(ltv.value).div(D(cac.value)).toFixed(2),
          status: 'COMPUTED',
          modeled: true,
          unit: 'x',
          numerator: ltv.value,
          denominator: cac.value,
        }
      : unavail('x', 'LTV_OR_CAC_UNAVAILABLE', undefined, true);

  const netCash = input.netCashFlow !== undefined && input.netCashFlow !== null ? D(input.netCashFlow) : null;
  const monthlyNetCash = netCash !== null ? netCash.div(periodFactor) : null;
  const netBurnRate: MetricResult =
    netCash !== null && monthlyNetCash !== null
      ? {
          value: monthlyNetCash.lt(0) ? monthlyNetCash.abs().toFixed(2) : '0.00',
          status: 'COMPUTED',
          currency: ccy,
          unit: `${ccy}/month`,
          numerator: netCash.toFixed(2),
          denominator: `${periodFactor.toFixed(2)} months`,
          timeBasis: 'MONTHLY_NORMALIZED',
          periodMonths: periodMonthsStr,
          calculationScope,
        }
      : unavail(`${ccy}/month`, 'CASH_FLOW_MISSING', ccy);

  const cashBal = input.cashBalance ? D(input.cashBalance) : null;
  const runwayMonths: MetricResult =
    cashBal !== null && netBurnRate.value !== null && D(netBurnRate.value).gt(0)
      ? {
          value: cashBal.div(D(netBurnRate.value)).toFixed(1),
          status: 'COMPUTED',
          modeled: true,
          unit: 'months',
          numerator: cashBal.toFixed(2),
          denominator: netBurnRate.value,
          timeBasis: 'MONTHLY_NORMALIZED',
          periodMonths: periodMonthsStr,
          calculationScope,
        }
      : unavail('months', 'NO_POSITIVE_BURN_OR_CASH_MISSING', undefined, true);

  const fixedCosts = input.fixedMonthlyCosts ? D(input.fixedMonthlyCosts) : null;
  const contribPerOrg = orgCount > 0 && gmDec && gmDec.gt(0) ? mrrDec.div(orgCount).mul(gmDec) : null;
  const breakEvenCustomers: MetricResult =
    fixedCosts !== null && contribPerOrg !== null && contribPerOrg.gt(0)
      ? {
          value: String(fixedCosts.div(contribPerOrg).ceil().toNumber()),
          status: 'COMPUTED',
          modeled: true,
          unit: 'orgs',
          numerator: fixedCosts.toFixed(2),
          denominator: contribPerOrg.toFixed(2),
        }
      : unavail('orgs', 'FIXED_COSTS_OR_CONTRIBUTION_MISSING', undefined, true);

  return {
    currency: ccy,
    asOfDate: input.asOfDate ?? null,
    calculationScope,
    timeBasis: 'MONTHLY_NORMALIZED',
    periodMonths: periodMonthsStr,
    eligibleUniqueOrganizations: orgCount,
    eligibleUniquePayingUsers: userCount,
    excludedCount,
    contractedMrr: mrr,
    recognizedRevenue,
    cashCollected,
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
  { key: 'CONTRACTED_MRR', version: '2.0.0', formula: 'SUM(active net monthly) + SUM(active net annual / 12) by unique paying org', denominator: '1', excludes: 'demo, test, admin, free Solo/pilot, cancelled, refunds', source: 'Subscription' },
  { key: 'RECOGNIZED_REVENUE', version: '2.0.0', formula: 'SUM(corp_deferred_schedules_v1 + non-deferred revenue earned in period)', denominator: 'period', excludes: 'unearned prepayments', source: 'corp_journal_entries_v1' },
  { key: 'CASH_COLLECTED', version: '2.0.0', formula: 'SUM(bank debit cash_date in period)', denominator: 'period', excludes: 'non-cash accruals', source: 'corp_journal_entries_v1 (cash_date)' },
  { key: 'ARPA', version: '2.0.0', formula: 'contractedMRR / COUNT(DISTINCT paying organizationId)', denominator: 'unique_paying_orgs', excludes: 'duplicate subscriptions', source: 'derived' },
  { key: 'ARPU', version: '2.0.0', formula: 'contractedMRR / COUNT(DISTINCT paying userId) — never substituted with ARPA', denominator: 'unique_paying_users', excludes: 'unknown user counts -> UNAVAILABLE', source: 'derived' },
  { key: 'GRR', version: '2.0.0', formula: 'clamp(0, 100, (priorMRR - churnedMRR - contractionMRR) / priorMRR * 100)', denominator: 'prior_mrr', excludes: 'expansion', source: 'derived' },
  { key: 'NRR', version: '2.0.0', formula: '(priorMRR + expansionMRR - churnedMRR - contractionMRR) / priorMRR * 100', denominator: 'prior_mrr', excludes: 'demo, test, admin', source: 'derived' },
  { key: 'LTV', version: '2.0.0', formula: 'MODELED: (ARPA * grossMargin) / revenueChurnRate', denominator: 'revenue_churn_rate', excludes: 'zero churn -> UNAVAILABLE', source: 'modeled' },
  { key: 'GROSS_MARGIN', version: '2.1.0', formula: '(contractedMRR - directCogs / periodMonths) / contractedMRR * 100', denominator: 'contracted_mrr', excludes: 'non-monthly unnormalized costs', source: 'derived' },
  { key: 'OPERATING_MARGIN', version: '2.1.0', formula: '(contractedMRR - (directCogs + opex) / periodMonths) / contractedMRR * 100', denominator: 'contracted_mrr', excludes: 'segment-mixed scopes', source: 'derived' },
  { key: 'NET_BURN_RATE', version: '2.2.0', formula: 'max(0, -(operatingNetCashFlow / periodMonths))', denominator: 'period_months', excludes: '2800/3000 financing inflows & repayments; positive operating cash flow -> 0.00', source: 'corp_journal_entries_v1 (cash_date, operating only)' },
  { key: 'RUNWAY', version: '2.1.0', formula: 'MODELED: closingCashBalance / normalizedMonthlyNetBurnRate', denominator: 'monthly_net_burn_rate', excludes: 'zero/negative burn -> UNAVAILABLE', source: 'modeled' },
  { key: 'BREAK_EVEN', version: '2.0.0', formula: 'MODELED: ceil(fixedMonthlyCosts / (ARPA * grossMargin))', denominator: 'contribution_per_org', excludes: 'negative margin -> UNAVAILABLE', source: 'modeled' },
];
