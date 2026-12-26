import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  categoryQueryVariants,
  normalizeFinanceCategory,
} from '@freightos/contracts';
import { decimal } from '../src/cpie';
import {
  computeRealizedFxDifference,
  FinanceFxResolver,
} from '../src/finance-fx';
import {
  aggregateAgingBuckets,
  allocatePeriodFixedCostsToTrips,
  buildFleetInsights,
  buildShipperInsights,
  computeMonthlyRoi,
  decodeIndexCursor,
  encodeIndexCursor,
} from '../src/finance-intelligence-rules';

describe('Finance Intelligence Center · Pure Rules & Regression Suite', () => {
  it('normalizes MAINT/MAINTENANCE and TYRE/TIRE canonically', () => {
    assert.equal(normalizeFinanceCategory('MAINTENANCE'), 'MAINT');
    assert.equal(normalizeFinanceCategory('maint'), 'MAINT');
    assert.equal(normalizeFinanceCategory('TIRE'), 'TYRE');
    assert.equal(normalizeFinanceCategory('tyre'), 'TYRE');
    assert.equal(normalizeFinanceCategory('PARKING'), 'PARK');
    assert.equal(normalizeFinanceCategory('FERRY'), 'FERRY_RAIL');
    assert.equal(normalizeFinanceCategory('FREIGHT_REVENUE'), 'FREIGHT');
    assert.deepEqual(categoryQueryVariants('MAINT'), ['MAINT', 'MAINTENANCE']);
    assert.deepEqual(categoryQueryVariants('TYRE'), ['TYRE', 'TIRE']);
  });

  it('resolves direct, inverse, and cross dated FX rates without inventing missing rates', () => {
    const resolver = new FinanceFxResolver([
      {
        rateDate: new Date('2026-12-20T00:00:00Z'),
        currencyCode: 'EUR',
        quoteCurrency: 'TRY',
        unit: 1,
        forexBuying: decimal('36.00'),
        forexSelling: decimal('36.50'),
        banknoteBuying: null,
        banknoteSelling: null,
        provider: 'TCMB_FX',
      },
      {
        rateDate: new Date('2026-12-20T00:00:00Z'),
        currencyCode: 'USD',
        quoteCurrency: 'TRY',
        unit: 1,
        forexBuying: decimal('34.00'),
        forexSelling: decimal('34.50'),
        banknoteBuying: null,
        banknoteSelling: null,
        provider: 'TCMB_FX',
      },
    ]);

    const direct = resolver.resolve('EUR', 'TRY', '2026-12-20');
    assert.ok(direct);
    assert.equal(direct.isExactDate, true);
    assert.equal(direct.rate, '36.50000000');

    const inverse = resolver.resolve('TRY', 'EUR', '2026-12-20');
    assert.ok(inverse);
    assert.ok(Number(inverse.rate) > 0.027 && Number(inverse.rate) < 0.028);

    const cross = resolver.resolve('EUR', 'USD', '2026-12-20');
    assert.ok(cross);
    assert.ok(Number(cross.rate) > 1.05 && Number(cross.rate) < 1.06);

    // Weekend lookback works within 7 days, marks isExactDate=false
    const weekend = resolver.resolve('EUR', 'TRY', '2026-12-22');
    assert.ok(weekend);
    assert.equal(weekend.isExactDate, false);

    // Missing far date or unknown currency returns null (NEVER guessed!)
    assert.equal(resolver.resolve('EUR', 'TRY', '2026-10-01'), null);
    assert.equal(resolver.resolve('GBP', 'TRY', '2026-12-20'), null);
  });

  it('computes realized FX difference strictly only when both booked and payment rates exist', () => {
    assert.equal(computeRealizedFxDifference({
      invoiceCurrency: 'TRY',
      bookedCurrency: 'EUR',
      bookedFxRate: null,
      paymentCurrency: 'EUR',
      paymentAmount: '100.00',
      paymentFxRate: '36.50',
    }), null);

    const diff = computeRealizedFxDifference({
      invoiceCurrency: 'TRY',
      bookedCurrency: 'EUR',
      bookedFxRate: '35.00',
      paymentCurrency: 'EUR',
      paymentAmount: '100.00',
      paymentFxRate: '36.50',
    });
    assert.equal(diff, '150.00');
  });

  it('allocates period fixed costs without double-counting direct trip entries', () => {
    const res = allocatePeriodFixedCostsToTrips(
      [
        {
          id: 'p1',
          vehicleId: null,
          category: 'INSURANCE',
          period: '2026-12',
          amount: decimal('1000.00'),
          allocationBasis: 'FLEET_KM',
        },
      ],
      [
        // Trip 1 already has INSURANCE directly -> MUST NOT receive pool share!
        { tripId: 't1', vehicleId: 'v1', period: '2026-12', km: decimal('500'), days: decimal('1'), directFixedCategories: new Set(['INSURANCE']) },
        // Trip 2 & 3 share the 1000 TRY pool proportionally to km (200 / 800)
        { tripId: 't2', vehicleId: 'v2', period: '2026-12', km: decimal('200'), days: decimal('1'), directFixedCategories: new Set() },
        { tripId: 't3', vehicleId: 'v3', period: '2026-12', km: decimal('800'), days: decimal('1'), directFixedCategories: new Set() },
      ],
    );

    assert.equal(res.byTrip.has('t1'), false);
    assert.equal(res.byTrip.get('t2')?.toFixed(2), '200.00');
    assert.equal(res.byTrip.get('t3')?.toFixed(2), '800.00');
    assert.equal(res.allocatedTotal.toFixed(2), '1000.00');
    assert.equal(res.unallocatedPool.toFixed(2), '0.00');
    assert.equal(res.skippedDuplicatePool.toFixed(2), '0.00');
    assert.equal(
      res.allocatedTotal.add(res.unallocatedPool).add(res.skippedDuplicatePool).toFixed(2),
      res.totalInputPool.toFixed(2),
    );
    assert.ok(res.avoidedDoubleCountCategories.includes('2026-12:INSURANCE'));
  });

  it('excludes skipped duplicate period fixed-cost pool when ALL eligible trips already have the direct category', () => {
    const res = allocatePeriodFixedCostsToTrips(
      [
        {
          id: 'p-dup',
          vehicleId: null,
          category: 'INSURANCE',
          period: '2026-12',
          amount: decimal('2500.00'),
          allocationBasis: 'FLEET_KM',
        },
        {
          id: 'p-unalloc',
          vehicleId: 'v-idle',
          category: 'LEASE',
          period: '2026-12',
          amount: decimal('4000.00'),
          allocationBasis: 'VEHICLE_DIRECT',
        },
      ],
      [
        { tripId: 't1', vehicleId: 'v1', period: '2026-12', km: decimal('500'), days: decimal('1'), directFixedCategories: new Set(['INSURANCE']) },
      ],
    );

    assert.equal(res.byTrip.size, 0);
    assert.equal(res.allocatedTotal.toFixed(2), '0.00');
    assert.equal(res.skippedDuplicatePool.toFixed(2), '2500.00');
    assert.equal(res.unallocatedPool.toFixed(2), '4000.00');
    // Effective pool entering fleet totals = allocatedTotal + unallocatedPool (NEVER includes skippedDuplicatePool!)
    assert.equal(res.allocatedTotal.add(res.unallocatedPool).toFixed(2), '4000.00');
    assert.equal(
      res.allocatedTotal.add(res.unallocatedPool).add(res.skippedDuplicatePool).toFixed(2),
      res.totalInputPool.toFixed(2),
    );
  });

  it('computes monthly Value Ledger ROI safely with zero-fee null guard and estimated exclusion', () => {
    const zeroFee = computeMonthlyRoi({
      currency: 'EUR',
      period: '2026-12',
      billingFeeAmount: decimal('0'),
      recentPeriods: ['2026-12'],
      events: [
        { eventKind: 'VERIFIED_SAVING', category: 'WAIT_RECOVERY', confidence: 'VERIFIED', impactAmount: decimal('500'), period: '2026-12', reversedAt: null },
        { eventKind: 'ESTIMATED_IMPACT', category: 'ROUTE_TOLL', confidence: 'ESTIMATED', impactAmount: decimal('300'), period: '2026-12', reversedAt: null },
      ],
    });
    assert.equal(zeroFee.roiStatus, 'NO_PLATFORM_FEE');
    assert.equal(zeroFee.verifiedRoiRatio, null);
    assert.equal(zeroFee.verifiedRoiPct, null);
    assert.equal(zeroFee.verifiedSavings, '500.00');
    assert.equal(zeroFee.estimatedImpact, '300.00');

    const withFee = computeMonthlyRoi({
      currency: 'EUR',
      period: '2026-12',
      billingFeeAmount: decimal('200'),
      recentPeriods: ['2026-12'],
      events: [
        { eventKind: 'VERIFIED_SAVING', category: 'WAIT_RECOVERY', confidence: 'VERIFIED', impactAmount: decimal('500'), period: '2026-12', reversedAt: null },
        { eventKind: 'AVOIDED_COST', category: 'INVOICE_ERROR_CAUGHT', confidence: 'VERIFIED', impactAmount: decimal('100'), period: '2026-12', reversedAt: null },
        // ESTIMATED must NOT inflate verified net benefit or ROI
        { eventKind: 'ESTIMATED_IMPACT', category: 'ROUTE_TOLL', confidence: 'ESTIMATED', impactAmount: decimal('1000'), period: '2026-12', reversedAt: null },
        // REVERSED must be ignored
        { eventKind: 'VERIFIED_SAVING', category: 'BID_NEGOTIATION', confidence: 'VERIFIED', impactAmount: decimal('999'), period: '2026-12', reversedAt: new Date() },
      ],
    });
    assert.equal(withFee.roiStatus, 'CALCULATED');
    assert.equal(withFee.verifiedNetBenefit, '400.00'); // (500 + 100) - 200
    assert.equal(withFee.verifiedRoiRatio, '2.0000'); // 400 / 200
    assert.equal(withFee.verifiedRoiPct, '200.00');
    assert.equal(withFee.estimatedImpact, '1000.00');

    const withHistory = computeMonthlyRoi({
      currency: 'EUR',
      period: '2026-12',
      billingFeeAmount: decimal('100'),
      billingFeeByPeriod: new Map([
        ['2026-11', decimal('150')],
        ['2026-12', decimal('100')],
      ]),
      unconvertedCurrencies: ['GBP'],
      recentPeriods: ['2026-11', '2026-12'],
      events: [
        { eventKind: 'VERIFIED_SAVING', category: 'WAIT_RECOVERY', confidence: 'VERIFIED', impactAmount: decimal('400'), period: '2026-11', reversedAt: null },
        { eventKind: 'VERIFIED_SAVING', category: 'WAIT_RECOVERY', confidence: 'VERIFIED', impactAmount: decimal('300'), period: '2026-12', reversedAt: null },
      ],
    });
    assert.equal(withHistory.monthlySeries.length, 2);
    assert.equal(withHistory.monthlySeries[0].platformFees, '150.00');
    assert.equal(withHistory.monthlySeries[0].verifiedNetBenefit, '250.00');
    assert.equal(withHistory.monthlySeries[1].platformFees, '100.00');
    assert.equal(withHistory.monthlySeries[1].verifiedNetBenefit, '200.00');
    assert.deepEqual(withHistory.unconvertedCurrencies, ['GBP']);

    // Per-period missing FX: only the affected month returns null ROI & FX_UNAVAILABLE!
    const perPeriodFx = computeMonthlyRoi({
      currency: 'EUR',
      period: '2026-12',
      billingFeeAmount: decimal('100'),
      billingFeeByPeriod: new Map([
        ['2026-11', decimal('100')],
        ['2026-12', decimal('100')],
      ]),
      unconvertedCurrencies: ['GBP'],
      missingFxByPeriod: new Map([['2026-11', new Set(['GBP'])]]),
      recentPeriods: ['2026-11', '2026-12'],
      events: [
        { eventKind: 'VERIFIED_SAVING', category: 'WAIT_RECOVERY', confidence: 'VERIFIED', impactAmount: decimal('400'), period: '2026-11', reversedAt: null },
        { eventKind: 'VERIFIED_SAVING', category: 'WAIT_RECOVERY', confidence: 'VERIFIED', impactAmount: decimal('300'), period: '2026-12', reversedAt: null },
      ],
    });
    assert.equal(perPeriodFx.roiStatus, 'CALCULATED');
    assert.equal(perPeriodFx.verifiedRoiPct, '200.00');
    assert.equal(perPeriodFx.monthlySeries[0].roiStatus, 'FX_UNAVAILABLE');
    assert.equal(perPeriodFx.monthlySeries[0].roiPct, null);
    assert.deepEqual(perPeriodFx.monthlySeries[0].unconvertedCurrencies, ['GBP']);
    assert.equal(perPeriodFx.monthlySeries[1].roiStatus, 'CALCULATED');
    assert.equal(perPeriodFx.monthlySeries[1].roiPct, '200.00');
  });

  it('aggregates aging buckets accurately and round-trips cursor pagination tokens', () => {
    const today = new Date('2026-12-26T00:00:00Z');
    const aging = aggregateAgingBuckets([
      { outstanding: decimal('100'), dueOn: new Date('2027-01-10T00:00:00Z') }, // current + next30
      { outstanding: decimal('200'), dueOn: new Date('2026-12-10T00:00:00Z') }, // 1-30 overdue
      { outstanding: decimal('300'), dueOn: new Date('2026-11-01T00:00:00Z') }, // 31-60 overdue
      { outstanding: decimal('400'), dueOn: new Date('2026-09-01T00:00:00Z') }, // 90+ overdue
    ], today);
    assert.equal(aging.current, '100.00');
    assert.equal(aging.next30Days, '100.00');
    assert.equal(aging.d1_30, '200.00');
    assert.equal(aging.d31_60, '300.00');
    assert.equal(aging.d90Plus, '400.00');
    assert.equal(aging.totalOverdue, '900.00');
    assert.equal(aging.totalOutstanding, '1000.00');

    const cur = encodeIndexCursor(150);
    assert.equal(decodeIndexCursor(cur), 150);
    assert.equal(decodeIndexCursor('invalid'), 0);
  });

  it('emits deterministic fleet and shipper insights with evidence and recommendations', () => {
    const fleet = buildFleetInsights({
      currency: 'EUR',
      lossVehicles: [{ vehicleId: 'v1', plate: '34 ABC 01', profit: decimal('-1200'), coverageRatio: '1.0000' }],
      lowUtilVehicles: [{ vehicleId: 'v2', plate: '34 XYZ 02', utilPct: decimal('25.5') }],
      overdueReceivableTotal: decimal('5000'),
      overdueInvoiceIds: ['inv1'],
      projected30DayNet: decimal('-300'),
      coveragePct: 60,
      lossCorridors: [{ corridor: 'Istanbul → Berlin', profit: decimal('-400') }],
    });
    assert.ok(fleet.some(i => i.code === 'VEHICLE_OPERATING_LOSS'));
    assert.ok(fleet.some(i => i.code === 'LOW_FLEET_UTILIZATION'));
    assert.ok(fleet.some(i => i.code === 'CUSTOMER_PAYMENT_DELAY'));
    assert.ok(fleet.some(i => i.code === 'NEGATIVE_CASH_FLOW_PROJECTION'));
    assert.ok(fleet.some(i => i.code === 'UNPROFITABLE_CORRIDOR'));

    const shipper = buildShipperInsights({
      currency: 'EUR',
      overspentBudgets: [{ id: 'b1', label: '2026-12', variance: decimal('2500'), pct: '112.50' }],
      discrepancyShipments: [{ id: 's1', label: 'IST → DE', discrepancy: decimal('180') }],
      missingRevenueCount: 2,
    });
    assert.equal(shipper.length, 3);
    assert.ok(shipper.some(i => i.code === 'BUDGET_OVERSPENDING'));
    assert.ok(shipper.some(i => i.code === 'INVOICE_DISCREPANCY'));
    assert.ok(shipper.some(i => i.code === 'SHIPMENT_REVENUE_UNAVAILABLE'));
  });
});
