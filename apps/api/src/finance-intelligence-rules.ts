import {
  normalizeFinanceCategory,
  type FinanceInsight,
  type MonthlyRoiResponse,
} from '@freightos/contracts';
import { decimal, isFixed, money } from './cpie';
import { classifyAgingBucket, computeDaysBetweenUtc } from './receivables-helpers';
import { istanbulDate, istanbulParts } from './istanbul-time';

export type Dec = ReturnType<typeof decimal>;

export const D_ZERO = decimal(0);
export const D_100 = decimal(100);

export function safeDiv(numerator: Dec, denominator: Dec, scale = 4): string | null {
  if (denominator.isZero() || !denominator.isFinite() || !numerator.isFinite()) return null;
  return numerator.div(denominator).toFixed(scale);
}

export function safePct(part: Dec, whole: Dec): string | null {
  if (whole.lte(0)) return null;
  return part.mul(100).div(whole).toFixed(2);
}

export function encodeIndexCursor(offset: number): string {
  return Buffer.from(JSON.stringify({ o: Math.max(0, Math.floor(offset)) }), 'utf8').toString('base64url');
}

export function decodeIndexCursor(cursor?: string): number {
  if (!cursor) return 0;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as { o?: unknown };
    return typeof parsed.o === 'number' && Number.isInteger(parsed.o) && parsed.o >= 0 ? parsed.o : 0;
  } catch {
    return 0;
  }
}

export function defaultDateRange(now = new Date()): { from: string; to: string } {
  const to = istanbulDate(now);
  const tr = istanbulParts(now);
  const start = new Date(Date.UTC(tr.year, tr.month - 6, 1));
  return { from: start.toISOString().slice(0, 10), to };
}

export function listPeriodsBetween(fromDate: string, toDate: string): string[] {
  const [sy, sm] = fromDate.slice(0, 7).split('-').map(Number);
  const [ey, em] = toDate.slice(0, 7).split('-').map(Number);
  const periods: string[] = [];
  let y = sy;
  let m = sm;
  for (let i = 0; i < 60; i++) {
    if (y > ey || (y === ey && m > em)) break;
    periods.push(`${y}-${String(m).padStart(2, '0')}`);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return periods;
}

export function classifyCostBucket(rawCategory: string): 'VARIABLE' | 'FIXED' | 'REVENUE' {
  const norm = normalizeFinanceCategory(rawCategory);
  if (norm === 'FREIGHT' || norm === 'EXTRA_REVENUE') return 'REVENUE';
  if (isFixed(norm as Parameters<typeof isFixed>[0])) return 'FIXED';
  return 'VARIABLE';
}

export interface PeriodPoolInput {
  id: string;
  vehicleId: string | null;
  category: string;
  period: string;
  amount: Dec;
  allocationBasis: 'VEHICLE_DIRECT' | 'FLEET_KM' | 'FLEET_DAY';
}

export interface TripAllocationTarget {
  tripId: string;
  vehicleId: string;
  period: string;
  km: Dec;
  days: Dec;
  directFixedCategories: ReadonlySet<string>;
}

/**
 * Allocates PeriodFixedCost pools to trips without double-counting any category
 * already recorded directly in trip-level FinanceEntry.
 * Returns allocated amount per tripId and unallocated remainder (e.g. idle fleet).
 */
export function allocatePeriodFixedCostsToTrips(
  pools: readonly PeriodPoolInput[],
  trips: readonly TripAllocationTarget[],
): {
  byTrip: Map<string, Dec>;
  allocatedTotal: Dec;
  unallocatedPool: Dec;
  skippedDuplicatePool: Dec;
  totalInputPool: Dec;
  avoidedDoubleCountCategories: string[];
} {
  const byTrip = new Map<string, Dec>();
  let allocatedTotal = D_ZERO;
  let unallocatedPool = D_ZERO;
  let skippedDuplicatePool = D_ZERO;
  let totalInputPool = D_ZERO;
  const avoided = new Set<string>();

  for (const pool of pools) {
    totalInputPool = totalInputPool.add(pool.amount);
    const normCat = normalizeFinanceCategory(pool.category);
    const samePeriod = trips.filter(t => t.period === pool.period);
    const eligible = pool.allocationBasis === 'VEHICLE_DIRECT'
      ? samePeriod.filter(t => t.vehicleId === pool.vehicleId)
      : samePeriod;

    const nonDoubleCounted = eligible.filter(t => {
      if (t.directFixedCategories.has(normCat)) {
        avoided.add(`${pool.period}:${normCat}`);
        return false;
      }
      return true;
    });

    if (nonDoubleCounted.length === 0) {
      if (eligible.length > 0) {
        // Every eligible trip already carries this direct fixed category; exclude from fleet totals to prevent double-counting.
        skippedDuplicatePool = skippedDuplicatePool.add(pool.amount);
      } else {
        unallocatedPool = unallocatedPool.add(pool.amount);
      }
      continue;
    }

    const useDays = pool.allocationBasis === 'FLEET_DAY' ||
      (pool.allocationBasis === 'VEHICLE_DIRECT' && nonDoubleCounted.every(t => t.km.lte(0)));
    const weightOf = (t: TripAllocationTarget) => (useDays ? (t.days.gt(0) ? t.days : decimal(1)) : (t.km.gt(0) ? t.km : D_ZERO));
    const totalWeight = nonDoubleCounted.reduce((sum, t) => sum.add(weightOf(t)), D_ZERO);

    if (totalWeight.lte(0)) {
      const share = pool.amount.div(nonDoubleCounted.length).toDecimalPlaces(4);
      let distributed = D_ZERO;
      nonDoubleCounted.forEach((t, idx) => {
        const applied = idx === nonDoubleCounted.length - 1 ? pool.amount.sub(distributed) : share;
        distributed = distributed.add(applied);
        byTrip.set(t.tripId, (byTrip.get(t.tripId) ?? D_ZERO).add(applied));
      });
      allocatedTotal = allocatedTotal.add(distributed);
      continue;
    }

    let distributed = D_ZERO;
    nonDoubleCounted.forEach((t, idx) => {
      const w = weightOf(t);
      const applied = idx === nonDoubleCounted.length - 1
        ? pool.amount.sub(distributed)
        : pool.amount.mul(w).div(totalWeight).toDecimalPlaces(4);
      distributed = distributed.add(applied);
      byTrip.set(t.tripId, (byTrip.get(t.tripId) ?? D_ZERO).add(applied));
    });
    allocatedTotal = allocatedTotal.add(distributed);
  }

  return {
    byTrip,
    allocatedTotal,
    unallocatedPool,
    skippedDuplicatePool,
    totalInputPool,
    avoidedDoubleCountCategories: [...avoided].sort(),
  };
}

export interface AgingEntry {
  outstanding: Dec;
  dueOn: Date;
}

export function aggregateAgingBuckets(entries: readonly AgingEntry[], today = new Date()) {
  let current = D_ZERO;
  let d1_30 = D_ZERO;
  let d31_60 = D_ZERO;
  let d61_90 = D_ZERO;
  let d90Plus = D_ZERO;
  let totalOutstanding = D_ZERO;
  let totalOverdue = D_ZERO;
  let next30Days = D_ZERO;

  for (const e of entries) {
    if (e.outstanding.lte(0)) continue;
    totalOutstanding = totalOutstanding.add(e.outstanding);
    const daysOverdue = Math.max(0, computeDaysBetweenUtc(e.dueOn, today));
    const bucket = classifyAgingBucket(daysOverdue);
    if (bucket === 'CURRENT') {
      current = current.add(e.outstanding);
      const daysUntil = computeDaysBetweenUtc(today, e.dueOn);
      if (daysUntil >= 0 && daysUntil <= 30) next30Days = next30Days.add(e.outstanding);
    } else {
      totalOverdue = totalOverdue.add(e.outstanding);
      if (bucket === 'D1_30') d1_30 = d1_30.add(e.outstanding);
      else if (bucket === 'D31_60') d31_60 = d31_60.add(e.outstanding);
      else if (bucket === 'D61_90') d61_90 = d61_90.add(e.outstanding);
      else d90Plus = d90Plus.add(e.outstanding);
    }
  }

  return {
    current: money(current),
    d1_30: money(d1_30),
    d31_60: money(d31_60),
    d61_90: money(d61_90),
    d90Plus: money(d90Plus),
    totalOutstanding: money(totalOutstanding),
    totalOverdue: money(totalOverdue),
    next30Days: money(next30Days),
    raw: { current, totalOutstanding, totalOverdue, next30Days },
  };
}

export interface ValueLedgerRoiEvent {
  eventKind: 'VERIFIED_SAVING' | 'ESTIMATED_IMPACT' | 'AVOIDED_COST' | 'PLATFORM_FEE_COST';
  category: string;
  confidence: 'VERIFIED' | 'ESTIMATED' | 'UNAVAILABLE';
  impactAmount: Dec | null;
  period: string;
  reversedAt: Date | null;
}

/**
 * Pure Value Ledger monthly ROI calculator.
 * - Strictly separates VERIFIED savings from ESTIMATED impact.
 * - Never divides by zero: returns null ROI when platformFees == 0.
 */
export function computeMonthlyRoi(params: {
  currency: MonthlyRoiResponse['currency'];
  period: string;
  events: readonly ValueLedgerRoiEvent[];
  billingFeeAmount: Dec;
  billingFeeByPeriod?: ReadonlyMap<string, Dec>;
  unconvertedCurrencies?: readonly string[];
  missingFxByPeriod?: ReadonlyMap<string, ReadonlySet<string>>;
  recentPeriods: readonly string[];
}): MonthlyRoiResponse {
  const active = params.events.filter(e => !e.reversedAt && e.impactAmount !== null);
  const periodEvents = active.filter(e => e.period === params.period);

  let verifiedSavings = D_ZERO;
  let avoidedCosts = D_ZERO;
  let estimatedImpact = D_ZERO;
  let ledgerFees = D_ZERO;

  const byCat = new Map<string, { verified: Dec; estimated: Dec; avoided: Dec; count: number }>();

  for (const e of periodEvents) {
    const amt = e.impactAmount!;
    if (e.eventKind === 'PLATFORM_FEE_COST' && e.confidence === 'VERIFIED') {
      ledgerFees = ledgerFees.add(amt.abs());
      continue;
    }
    const bucket = byCat.get(e.category) ?? { verified: D_ZERO, estimated: D_ZERO, avoided: D_ZERO, count: 0 };
    bucket.count += 1;

    if (e.eventKind === 'VERIFIED_SAVING' && e.confidence === 'VERIFIED') {
      verifiedSavings = verifiedSavings.add(amt);
      bucket.verified = bucket.verified.add(amt);
    } else if (e.eventKind === 'AVOIDED_COST') {
      if (e.confidence === 'VERIFIED') {
        avoidedCosts = avoidedCosts.add(amt);
        bucket.avoided = bucket.avoided.add(amt);
      } else if (e.confidence === 'ESTIMATED') {
        estimatedImpact = estimatedImpact.add(amt);
        bucket.estimated = bucket.estimated.add(amt);
      }
    } else if (e.confidence === 'ESTIMATED') {
      estimatedImpact = estimatedImpact.add(amt);
      bucket.estimated = bucket.estimated.add(amt);
    }
    byCat.set(e.category, bucket);
  }

  const totalFees = ledgerFees.add(params.billingFeeAmount);
  const platformFeeSource: MonthlyRoiResponse['platformFeeSource'] =
    ledgerFees.gt(0) && params.billingFeeAmount.gt(0) ? 'VALUE_LEDGER_AND_BILLING'
    : ledgerFees.gt(0) ? 'VALUE_LEDGER'
    : params.billingFeeAmount.gt(0) ? 'BILLING'
    : 'NONE';

  const verifiedNetBenefit = verifiedSavings.add(avoidedCosts).sub(totalFees);
  const hasFee = totalFees.gt(0);
  const periodMissingFx = params.missingFxByPeriod
    ? [...(params.missingFxByPeriod.get(params.period) ?? [])].sort()
    : (params.unconvertedCurrencies ? [...params.unconvertedCurrencies].sort() : []);
  const hasPeriodMissingFx = periodMissingFx.length > 0;
  const anyMissingFx = Boolean(
    (params.unconvertedCurrencies && params.unconvertedCurrencies.length > 0) ||
    (params.missingFxByPeriod && [...params.missingFxByPeriod.values()].some(s => s.size > 0)),
  );
  const roiStatus: MonthlyRoiResponse['roiStatus'] = hasPeriodMissingFx
    ? 'FX_UNAVAILABLE'
    : !hasFee
      ? 'NO_PLATFORM_FEE'
      : 'CALCULATED';
  const verifiedRoiRatio = !hasPeriodMissingFx && hasFee ? verifiedNetBenefit.div(totalFees).toFixed(4) : null;
  const verifiedRoiPct = !hasPeriodMissingFx && hasFee ? verifiedNetBenefit.mul(100).div(totalFees).toFixed(2) : null;
  const estimatedPotentialRatio = !hasPeriodMissingFx && hasFee ? estimatedImpact.div(totalFees).toFixed(4) : null;

  const warnings: string[] = [];
  if (anyMissingFx) warnings.push('FX_MISSING_EXCLUDED_ITEMS');
  if (!hasFee) warnings.push('PLATFORM_FEE_ZERO_ROI_UNAVAILABLE');
  if (estimatedImpact.gt(0)) warnings.push('ESTIMATED_IMPACT_EXCLUDED_FROM_VERIFIED_ROI');

  const monthlySeries = params.recentPeriods.map(p => {
    const pe = active.filter(e => e.period === p);
    let vs = D_ZERO;
    let est = D_ZERO;
    let pf = D_ZERO;
    for (const e of pe) {
      const amt = e.impactAmount!;
      if (e.eventKind === 'PLATFORM_FEE_COST' && e.confidence === 'VERIFIED') pf = pf.add(amt.abs());
      else if (e.confidence === 'VERIFIED' && (e.eventKind === 'VERIFIED_SAVING' || e.eventKind === 'AVOIDED_COST')) vs = vs.add(amt);
      else if (e.confidence === 'ESTIMATED') est = est.add(amt);
    }
    const extraFee = params.billingFeeByPeriod
      ? (params.billingFeeByPeriod.get(p) ?? D_ZERO)
      : (p === params.period ? params.billingFeeAmount : D_ZERO);
    if (extraFee.gt(0)) pf = pf.add(extraFee);
    const net = vs.sub(pf);
    const pMissing = params.missingFxByPeriod
      ? [...(params.missingFxByPeriod.get(p) ?? [])].sort()
      : (params.unconvertedCurrencies ? [...params.unconvertedCurrencies].sort() : []);
    const pHasMissingFx = pMissing.length > 0;
    const pRoiStatus: MonthlyRoiResponse['roiStatus'] = pHasMissingFx
      ? 'FX_UNAVAILABLE'
      : pf.gt(0)
        ? 'CALCULATED'
        : 'NO_PLATFORM_FEE';
    return {
      period: p,
      verifiedSavings: money(vs),
      estimatedImpact: money(est),
      platformFees: money(pf),
      verifiedNetBenefit: money(net),
      roiPct: !pHasMissingFx && pf.gt(0) ? net.mul(100).div(pf).toFixed(2) : null,
      roiStatus: pRoiStatus,
      ...(pHasMissingFx ? { unconvertedCurrencies: pMissing } : {}),
    };
  });

  return {
    currency: params.currency,
    period: params.period,
    verifiedSavings: money(verifiedSavings),
    avoidedCosts: money(avoidedCosts),
    estimatedImpact: money(estimatedImpact),
    platformFees: money(totalFees),
    platformFeeSource,
    verifiedNetBenefit: money(verifiedNetBenefit),
    verifiedRoiRatio,
    verifiedRoiPct,
    estimatedPotentialRatio,
    roiStatus,
    byCategory: [...byCat.entries()].map(([category, v]) => ({
      category: category as MonthlyRoiResponse['byCategory'][number]['category'],
      verified: money(v.verified),
      estimated: money(v.estimated),
      avoided: money(v.avoided),
      eventCount: v.count,
    })),
    monthlySeries,
    ...(params.unconvertedCurrencies ? { unconvertedCurrencies: [...params.unconvertedCurrencies] } : {}),
    warnings,
  };
}

export function buildFleetInsights(params: {
  currency: FinanceInsight['currency'];
  lossVehicles: readonly { vehicleId: string; plate: string; profit: Dec; coverageRatio: string | null }[];
  lowUtilVehicles: readonly { vehicleId: string; plate: string; utilPct: Dec }[];
  overdueReceivableTotal: Dec;
  overdueInvoiceIds: readonly string[];
  projected30DayNet: Dec;
  coveragePct: number | null;
  lossCorridors: readonly { corridor: string; profit: Dec }[];
}): FinanceInsight[] {
  const insights: FinanceInsight[] = [];

  for (const v of params.lossVehicles.slice(0, 3)) {
    insights.push({
      id: `vehicle-loss:${v.vehicleId}`,
      domain: 'FLEET',
      severity: 'CRITICAL',
      code: 'VEHICLE_OPERATING_LOSS',
      title: `Zararda çalışan araç: ${v.plate}`,
      reason: `${v.plate} aracı seçili dönemde negatif faaliyet kârı üretti.`,
      evidenceIds: [v.vehicleId],
      financialImpact: money(v.profit),
      currency: params.currency,
      confidence: v.coverageRatio === '1.0000' ? 'FULL' : 'PARTIAL',
      coverageRatio: v.coverageRatio,
      recommendedAction: 'Aracın boş kilometre oranını, bakım giderlerini ve atandığı koridor navlun fiyatlarını inceleyin.',
    });
  }

  for (const v of params.lowUtilVehicles.slice(0, 2)) {
    insights.push({
      id: `vehicle-low-util:${v.vehicleId}`,
      domain: 'FLEET',
      severity: 'WARNING',
      code: 'LOW_FLEET_UTILIZATION',
      title: `Düşük araç kullanımı: ${v.plate}`,
      reason: `Zaman kullanım oranı %${v.utilPct.toFixed(1)} seviyesinde (%40 eşiğinin altında).`,
      evidenceIds: [v.vehicleId],
      financialImpact: null,
      currency: params.currency,
      confidence: 'PARTIAL',
      coverageRatio: null,
      recommendedAction: 'Dönüş yükü planlamasını ve boş gün atamalarını kontrol edin.',
    });
  }

  for (const c of params.lossCorridors.slice(0, 2)) {
    insights.push({
      id: `corridor-loss:${c.corridor}`,
      domain: 'FLEET',
      severity: 'WARNING',
      code: 'UNPROFITABLE_CORRIDOR',
      title: `Zararlı koridor: ${c.corridor}`,
      reason: `Bu koridordaki tamamlanmış ve mutabık seferlerde toplam kâr negatif.`,
      evidenceIds: [c.corridor],
      financialImpact: money(c.profit),
      currency: params.currency,
      confidence: 'PARTIAL',
      coverageRatio: null,
      recommendedAction: 'CPIE teklif tabanını ve dönüş yükü eşleştirmesini güncelleyin.',
    });
  }

  if (params.overdueReceivableTotal.gt(0)) {
    insights.push({
      id: `cash-overdue:${params.currency}`,
      domain: 'CASH_FLOW',
      severity: 'CRITICAL',
      code: 'CUSTOMER_PAYMENT_DELAY',
      title: 'Vadesi geçmiş müşteri alacakları',
      reason: `${params.overdueInvoiceIds.length} adet açık faturanın vadesi geçti.`,
      evidenceIds: params.overdueInvoiceIds.slice(0, 10),
      financialImpact: money(params.overdueReceivableTotal),
      currency: params.currency,
      confidence: 'FULL',
      coverageRatio: '1.0000',
      recommendedAction: 'Tahsilat takibi başlatın ve riskli müşterilerde vade şartlarını gözden geçirin.',
    });
  }

  if (params.projected30DayNet.lt(0)) {
    insights.push({
      id: `cash-negative:${params.currency}`,
      domain: 'CASH_FLOW',
      severity: 'CRITICAL',
      code: 'NEGATIVE_CASH_FLOW_PROJECTION',
      title: 'Önümüzdeki 30 günde negatif nakit akışı öngörüsü',
      reason: 'Planlanan borç ödemeleri beklenen 30 günlük tahsilatların üzerinde.',
      evidenceIds: [],
      financialImpact: money(params.projected30DayNet),
      currency: params.currency,
      confidence: 'PARTIAL',
      coverageRatio: null,
      recommendedAction: 'Ödeme vadelerini hizalayın ve gecikmiş alacakların tahsilatını hızlandırın.',
    });
  }

  if (params.coveragePct !== null && params.coveragePct < 80) {
    insights.push({
      id: `coverage-low:${params.currency}`,
      domain: 'FLEET',
      severity: 'INFO',
      code: 'LOW_FINANCIAL_COVERAGE',
      title: 'Finansal mutabakat kapsamı düşük',
      reason: `Seferlerin yalnızca %${params.coveragePct.toFixed(1)} kadarı tam mutabık ve eksiksiz maliyetli.`,
      evidenceIds: [],
      financialImpact: null,
      currency: params.currency,
      confidence: 'PARTIAL',
      coverageRatio: decimal(params.coveragePct).div(100).toFixed(4),
      recommendedAction: 'Eksik yakıt, geçiş ve sabit gider kalemlerini girip sefer mutabakatını tamamlayın.',
    });
  }

  return insights;
}

export function buildShipperInsights(params: {
  currency: FinanceInsight['currency'];
  overspentBudgets: readonly { id: string; label: string; variance: Dec; pct: string | null }[];
  discrepancyShipments: readonly { id: string; label: string; discrepancy: Dec }[];
  missingRevenueCount: number;
}): FinanceInsight[] {
  const insights: FinanceInsight[] = [];

  for (const b of params.overspentBudgets.slice(0, 3)) {
    insights.push({
      id: `budget-over:${b.id}`,
      domain: 'SHIPPER',
      severity: 'CRITICAL',
      code: 'BUDGET_OVERSPENDING',
      title: `Bütçe aşımı: ${b.label}`,
      reason: `Fiili harcama planlanan bütçeyi${b.pct ? ` (%${b.pct})` : ''} aştı.`,
      evidenceIds: [b.id],
      financialImpact: money(b.variance),
      currency: params.currency,
      confidence: 'FULL',
      coverageRatio: '1.0000',
      recommendedAction: 'Koridor/taşıyıcı anlaşmalarını gözden geçirin veya revize bütçe onaylayın.',
    });
  }

  for (const d of params.discrepancyShipments.slice(0, 3)) {
    insights.push({
      id: `invoice-disc:${d.id}`,
      domain: 'SHIPPER',
      severity: 'WARNING',
      code: 'INVOICE_DISCREPANCY',
      title: `Fatura mutabakat farkı: ${d.label}`,
      reason: 'Fatura tutarı anlaşılan rezervasyon navlunundan farklı.',
      evidenceIds: [d.id],
      financialImpact: money(d.discrepancy),
      currency: params.currency,
      confidence: 'FULL',
      coverageRatio: '1.0000',
      recommendedAction: 'Ek masraf belgelerini ve CMR/bekleme kayıtlarını inceleyin; gerekirse uyuşmazlık açın.',
    });
  }

  if (params.missingRevenueCount > 0) {
    insights.push({
      id: `shipper-no-revenue:${params.currency}`,
      domain: 'SHIPPER',
      severity: 'INFO',
      code: 'SHIPMENT_REVENUE_UNAVAILABLE',
      title: 'Gönderi marjı için satış geliri eksik',
      reason: `${params.missingRevenueCount} gönderide yetkili gelir kaydı yok (goodsValue gelir sayılmaz).`,
      evidenceIds: [],
      financialImpact: null,
      currency: params.currency,
      confidence: 'UNAVAILABLE',
      coverageRatio: null,
      recommendedAction: 'Gönderi marjı görmek istiyorsanız yetkili satış geliri veya fatura bağlayın.',
    });
  }

  return insights;
}
