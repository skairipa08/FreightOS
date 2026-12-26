import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeSaasMetrics, METRIC_DEFINITIONS } from '../src/admin-saas-metrics';
import {
  HANDLING_CONSTRAINTS,
  validateMixedCargoComponents,
  VEHICLE_TRAILER_TAXONOMY,
} from '../src/admin-vehicle-taxonomy';

test('SaaS metrics use exact decimals, amortize annual prepayments, exclude demo/test/admin and cap GRR', () => {
  const report = computeSaasMetrics({
    currency: 'EUR',
    subscriptions: [
      { organizationId: 'o1', status: 'ACTIVE', billingInterval: 'MONTHLY', contractedAmountNet: '100.00', currency: 'EUR' },
      { organizationId: 'o2', status: 'ACTIVE', billingInterval: 'ANNUAL', contractedAmountNet: '1200.00', currency: 'EUR' }, // 100/mo amortized
      { organizationId: 'o3', status: 'ACTIVE', billingInterval: 'MONTHLY', contractedAmountNet: '999.00', currency: 'EUR', isDemo: true },
      { organizationId: 'o4', status: 'ACTIVE', billingInterval: 'MONTHLY', contractedAmountNet: '500.00', currency: 'EUR', isTest: true },
      { organizationId: 'o5', status: 'ACTIVE', billingInterval: 'MONTHLY', contractedAmountNet: '500.00', currency: 'EUR', isAdmin: true },
      { organizationId: 'o6', status: 'CANCELLED', billingInterval: 'MONTHLY', contractedAmountNet: '200.00', currency: 'EUR' },
    ],
    priorPeriodMrr: '200.00',
    priorPeriodCustomerCount: 2,
    expansionMrr: '50.00',
    contractionMrr: '0.00',
    churnedMrr: '20.00',
    churnedCustomers: 0,
    newPayingCustomers: 1,
    salesAndMarketingSpend: '300.00',
    directCogs: '40.00',
    operatingExpenses: '120.00',
    fixedMonthlyCosts: '400.00',
    cashBalance: '1000.00',
    netCashFlow: '-250.00',
  });

  assert.equal(report.eligibleUniqueOrganizations, 2);
  assert.equal(report.excludedCount, 3);
  assert.equal(report.mrr.value, '200.00');
  assert.equal(report.arr.value, '2400.00');
  assert.equal(report.arpa.value, '100.00');
  assert.equal(report.grrPct.value, '90.00');
  assert.equal(report.nrrPct.value, '115.00');
  assert.equal(report.grossMarginPct.value, '80.00');
  assert.equal(report.operatingMarginPct.value, '20.00');
  assert.equal(report.cac.value, '300.00');
  assert.equal(report.ltv.value, '800.00'); // (100 * 0.8) / 0.10 = 800
  assert.equal(report.ltvToCac.value, '2.67');
  assert.equal(report.netBurnRate.value, '250.00');
  assert.equal(report.runwayMonths.value, '4.0');
  assert.equal(report.breakEvenCustomers.value, '5'); // ceil(400 / 80) = 5

  // Zero churn / zero denominator -> UNAVAILABLE (never Infinity or 0)
  const zeroDenom = computeSaasMetrics({
    currency: 'TRY',
    subscriptions: [],
    priorPeriodMrr: '0',
    churnedMrr: '0',
    netCashFlow: '100.00',
    cashBalance: '1000.00',
  });
  assert.equal(zeroDenom.mrr.status, 'UNAVAILABLE');
  assert.equal(zeroDenom.arpa.status, 'UNAVAILABLE');
  assert.equal(zeroDenom.ltv.status, 'UNAVAILABLE');
  assert.equal(zeroDenom.runwayMonths.status, 'UNAVAILABLE');
  assert.ok(METRIC_DEFINITIONS.length >= 10);
});

test('vehicle/trailer taxonomy, handling constraints and mixed cargo conservation checks', () => {
  assert.ok(VEHICLE_TRAILER_TAXONOMY.length >= 12);
  assert.ok(HANDLING_CONSTRAINTS.length >= 10);

  const okMixed = validateMixedCargoComponents(10000, [
    { productCode: 'ZEYTINYAGI.SIZMA', handlingCodes: ['FOOD_TANK'], weightKg: 4000, weightBasis: 'DECLARED_LISTING' },
    { productCode: 'ZEYTIN.SIYAH', handlingCodes: ['COLD_CHAIN'], weightKg: null, weightBasis: 'UNKNOWN' },
  ]);
  assert.equal(okMixed.valid, true);
  assert.equal(okMixed.knownSumKg, 4000);
  assert.equal(okMixed.hasUnknownWeight, true);

  const badMixed = validateMixedCargoComponents(10000, [
    { productCode: 'METAL.CELIK_SAC', handlingCodes: [], weightKg: 7000, weightBasis: 'DECLARED_LISTING' },
    { productCode: 'OTOMOTIV.FREN', handlingCodes: [], weightKg: 5000, weightBasis: 'DECLARED_LISTING' },
  ]);
  assert.equal(badMixed.valid, false);
  assert.equal(badMixed.exceedsDeclared, true);
});

test('ADMIN-08-FIX2: SaaS margins, net burn rate, and runway normalize consistently across MTD, QTD, and last_12m', () => {
  const subs = [
    { organizationId: 'o1', status: 'ACTIVE' as const, billingInterval: 'MONTHLY' as const, contractedAmountNet: '100.00', currency: 'EUR' },
    { organizationId: 'o2', status: 'ACTIVE' as const, billingInterval: 'ANNUAL' as const, contractedAmountNet: '1200.00', currency: 'EUR' },
  ];
  for (const [label, periodMonths, cogs, opex, netCash] of [
    ['MTD (0.5m)', 0.5, '20.00', '60.00', '-125.00'],
    ['QTD (3m)', 3, '120.00', '360.00', '-750.00'],
    ['last_12m (12m)', 12, '480.00', '1440.00', '-3000.00'],
  ] as const) {
    const r = computeSaasMetrics({
      currency: 'EUR',
      periodMonths,
      calculationScope: 'COMPANY_WIDE',
      subscriptions: subs,
      directCogs: cogs,
      operatingExpenses: opex,
      cashBalance: '1000.00',
      netCashFlow: netCash,
    });
    assert.equal(r.calculationScope, 'COMPANY_WIDE', label);
    assert.equal(r.timeBasis, 'MONTHLY_NORMALIZED', label);
    assert.equal(r.grossMarginPct.value, '80.00', `${label} grossMarginPct`);
    assert.equal(r.operatingMarginPct.value, '20.00', `${label} operatingMarginPct`);
    assert.equal(r.netBurnRate.value, '250.00', `${label} netBurnRate`);
    assert.equal(r.runwayMonths.value, '4.0', `${label} runwayMonths`);
    assert.equal(r.netBurnRate.timeBasis, 'MONTHLY_NORMALIZED', label);
    assert.equal(r.runwayMonths.timeBasis, 'MONTHLY_NORMALIZED', label);
    assert.equal(r.operatingMarginPct.calculationScope, 'COMPANY_WIDE', label);
  }
});
