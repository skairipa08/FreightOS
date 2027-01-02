import type { AgingCurrencySummary, CustomerProfitabilityRow } from '@freightos/contracts';
import { decimal, money } from './cpie';
import { economics } from './finance-actuals';
import { computeDaysBetweenCalendarDates, istanbulDate } from './istanbul-time';

export type AgingBucket = 'CURRENT' | 'D1_30' | 'D31_60' | 'D61_90' | 'D90_PLUS';

export function computeDaysBetweenUtc(earlier: Date, later: Date): number {
  const utcA = Date.UTC(earlier.getUTCFullYear(), earlier.getUTCMonth(), earlier.getUTCDate());
  const utcB = Date.UTC(later.getUTCFullYear(), later.getUTCMonth(), later.getUTCDate());
  return Math.round((utcB - utcA) / 86_400_000);
}

/**
 * Compares a Prisma `@db.Date` column (stored at UTC midnight) against an instant `today`
 * using the `Europe/Istanbul` local calendar day so `2026-12-31T21:30Z` counts as `2027-01-01`.
 */
export function computeDaysFromDbDateToInstant(dbDate: Date, instant: Date): number {
  return computeDaysBetweenCalendarDates(dbDate.toISOString().slice(0, 10), istanbulDate(instant));
}

export function classifyAgingBucket(daysOverdue: number): AgingBucket {
  if (daysOverdue <= 0) return 'CURRENT';
  if (daysOverdue <= 30) return 'D1_30';
  if (daysOverdue <= 60) return 'D31_60';
  if (daysOverdue <= 90) return 'D61_90';
  return 'D90_PLUS';
}

export function classifyExpirySeverity(daysRemaining: number): 'EXPIRED' | 'CRITICAL' | 'WARNING' | 'INFO' {
  if (daysRemaining < 0) return 'EXPIRED';
  if (daysRemaining <= 7) return 'CRITICAL';
  if (daysRemaining <= 30) return 'WARNING';
  return 'INFO';
}

export function computeReceivableStatus(
  amountStr: string,
  paidTotalStr: string,
  dueOn: Date,
  cancelledAt: Date | null,
  today = new Date(),
): { status: 'OPEN' | 'PARTIAL' | 'PAID' | 'OVERDUE' | 'CANCELLED'; outstanding: string; daysOverdue: number; agingBucket: AgingBucket } {
  const amount = decimal(amountStr);
  const paid = decimal(paidTotalStr);
  const outstanding = amount.sub(paid);
  if (cancelledAt) {
    return { status: 'CANCELLED', outstanding: '0.00', daysOverdue: 0, agingBucket: 'CURRENT' };
  }
  if (outstanding.lte(0)) {
    return { status: 'PAID', outstanding: '0.00', daysOverdue: 0, agingBucket: 'CURRENT' };
  }
  const daysOverdue = Math.max(0, computeDaysFromDbDateToInstant(dueOn, today));
  const agingBucket = classifyAgingBucket(daysOverdue);
  if (daysOverdue > 0) {
    return { status: 'OVERDUE', outstanding: money(outstanding), daysOverdue, agingBucket };
  }
  if (paid.gt(0)) {
    return { status: 'PARTIAL', outstanding: money(outstanding), daysOverdue: 0, agingBucket: 'CURRENT' };
  }
  return { status: 'OPEN', outstanding: money(outstanding), daysOverdue: 0, agingBucket: 'CURRENT' };
}

/**
 * Aggregates receivables aging strictly grouped by currency.
 * Never sums different currencies together without explicit approved FX rates.
 */
export function buildAgingByCurrency(
  rows: ReadonlyArray<{
    currency: string;
    status: string;
    outstanding: string;
    dueOn: Date;
    daysOverdue: number;
    agingBucket: AgingBucket;
    realizedFxDifference: string | null;
  }>,
  today = new Date(),
): AgingCurrencySummary[] {
  const groups = new Map<string, {
    current: ReturnType<typeof decimal>;
    d1_30: ReturnType<typeof decimal>;
    d31_60: ReturnType<typeof decimal>;
    d61_90: ReturnType<typeof decimal>;
    d90Plus: ReturnType<typeof decimal>;
    totalOutstanding: ReturnType<typeof decimal>;
    totalOverdue: ReturnType<typeof decimal>;
    expectedNext30Days: ReturnType<typeof decimal>;
    realizedFxDifference: ReturnType<typeof decimal> | null;
  }>();

  for (const row of rows) {
    const g = groups.get(row.currency) ?? {
      current: decimal(0),
      d1_30: decimal(0),
      d31_60: decimal(0),
      d61_90: decimal(0),
      d90Plus: decimal(0),
      totalOutstanding: decimal(0),
      totalOverdue: decimal(0),
      expectedNext30Days: decimal(0),
      realizedFxDifference: null,
    };
    if (row.realizedFxDifference) {
      g.realizedFxDifference = (g.realizedFxDifference ?? decimal(0)).add(row.realizedFxDifference);
    }
    if (row.status !== 'CANCELLED' && row.status !== 'PAID') {
      const out = decimal(row.outstanding);
      g.totalOutstanding = g.totalOutstanding.add(out);
      if (row.agingBucket === 'CURRENT') {
        g.current = g.current.add(out);
        const daysUntilDue = -computeDaysFromDbDateToInstant(row.dueOn, today);
        if (daysUntilDue >= 0 && daysUntilDue <= 30) {
          g.expectedNext30Days = g.expectedNext30Days.add(out);
        }
      } else {
        g.totalOverdue = g.totalOverdue.add(out);
        if (row.agingBucket === 'D1_30') g.d1_30 = g.d1_30.add(out);
        else if (row.agingBucket === 'D31_60') g.d31_60 = g.d31_60.add(out);
        else if (row.agingBucket === 'D61_90') g.d61_90 = g.d61_90.add(out);
        else g.d90Plus = g.d90Plus.add(out);
      }
    }
    groups.set(row.currency, g);
  }

  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, g]) => ({
      currency,
      current: money(g.current),
      d1_30: money(g.d1_30),
      d31_60: money(g.d31_60),
      d61_90: money(g.d61_90),
      d90Plus: money(g.d90Plus),
      totalOutstanding: money(g.totalOutstanding),
      totalOverdue: money(g.totalOverdue),
      expectedNext30Days: money(g.expectedNext30Days),
      realizedFxDifference: g.realizedFxDifference === null ? null : money(g.realizedFxDifference),
    }));
}

export function classifyCustomerSegment(input: {
  missingCostTripCount: number;
  tripCount: number;
  marginRatio: number | null;
  costPerTrip: number | null;
  medianCostPerTrip: number | null;
}): { segment: CustomerProfitabilityRow['segment']; segmentLabelTr: string } {
  if (input.tripCount === 0 || input.missingCostTripCount > 0 || input.marginRatio === null) {
    return { segment: 'MISSING_DATA', segmentLabelTr: 'Eksik veri' };
  }
  const isLowMargin = input.marginRatio < 0.1;
  const isHighCost = input.costPerTrip !== null && input.medianCostPerTrip !== null && input.costPerTrip > input.medianCostPerTrip * 1.25;
  if (isLowMargin) {
    return { segment: 'LOW_MARGIN', segmentLabelTr: 'Düşük marjlı' };
  }
  if (isHighCost) {
    return { segment: 'COSTLY', segmentLabelTr: 'Maliyetli (yüksek gider/sefer)' };
  }
  return { segment: 'PROFITABLE', segmentLabelTr: 'Kârlı' };
}

export function buildCustomerProfitabilityRows(
  buckets: ReadonlyArray<{
    customerKey: string;
    customerName: string;
    currency: string;
    tripCount: number;
    coveredTripCount: number;
    revenue: string;
    actualCost: string;
    waitingMinutes: number;
    overdueAmount: string;
    avgCollectionDays: number | null;
  }>,
): CustomerProfitabilityRow[] {
  const costsByCurrency = new Map<string, number[]>();
  for (const bucket of buckets) {
    if (!bucket.tripCount || bucket.coveredTripCount !== bucket.tripCount) continue;
    const costs = costsByCurrency.get(bucket.currency) ?? [];
    costs.push(decimal(bucket.actualCost).div(bucket.tripCount).toNumber());
    costsByCurrency.set(bucket.currency, costs);
  }
  for (const costs of costsByCurrency.values()) costs.sort((a, b) => a - b);

  return buckets.map(b => {
    const missingCostTripCount = Math.max(0, b.tripCount - b.coveredTripCount);
    const hasCost = b.tripCount > 0 && missingCostTripCount === 0;
    const comparableCosts = costsByCurrency.get(b.currency);
    const medianCostPerTrip = comparableCosts?.[Math.floor(comparableCosts.length / 2)] ?? null;
    const econ = economics(b.revenue, hasCost ? b.actualCost : null, null, null);
    const operatingProfit = hasCost ? money(decimal(b.revenue).sub(b.actualCost)) : null;
    const costPerTrip = hasCost ? money(decimal(b.actualCost).div(b.coveredTripCount)) : null;
    const marginNum = econ.margin !== null ? Number(econ.margin) : null;
    const seg = classifyCustomerSegment({
      missingCostTripCount,
      tripCount: b.tripCount,
      marginRatio: marginNum,
      costPerTrip: costPerTrip !== null ? Number(costPerTrip) : null,
      medianCostPerTrip,
    });
    return {
      customerKey: b.customerKey,
      customerName: b.customerName,
      currency: b.currency,
      tripCount: b.tripCount,
      coveredTripCount: b.coveredTripCount,
      missingCostTripCount,
      costCoverageRatio: b.tripCount > 0 ? (b.coveredTripCount / b.tripCount).toFixed(4) : null,
      revenue: money(decimal(b.revenue)),
      actualCost: money(decimal(b.actualCost)),
      operatingProfit,
      marginRatio: econ.margin,
      costPerTrip,
      waitingMinutes: b.waitingMinutes,
      overdueAmount: money(decimal(b.overdueAmount)),
      avgCollectionDays: b.avgCollectionDays,
      segment: seg.segment,
      segmentLabelTr: seg.segmentLabelTr,
    };
  });
}
