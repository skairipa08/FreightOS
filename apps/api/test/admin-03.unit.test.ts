import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeSaasMetrics } from '../src/admin-saas-metrics';

test('A03-01/08: unique paying orgs/users, refunds, free Solo/pilot exclusion, modeled labels, no ARPA->ARPU substitution', () => {
  const report = computeSaasMetrics({
    currency: 'TRY',
    asOfDate: '2026-12-01',
    subscriptions: [
      { organizationId: 'org-1', status: 'ACTIVE', billingInterval: 'MONTHLY', contractedAmountNet: '1000.00', currency: 'TRY' },
      { organizationId: 'org-1', status: 'ACTIVE', billingInterval: 'MONTHLY', contractedAmountNet: '500.00', refundedAmountNet: '100.00', currency: 'TRY' }, // same org!
      { organizationId: 'org-2', status: 'ACTIVE', billingInterval: 'ANNUAL', contractedAmountNet: '2400.00', currency: 'TRY' }, // 200/mo amortized
      { organizationId: 'org-3', status: 'ACTIVE', billingInterval: 'MONTHLY', contractedAmountNet: '1000.00', currency: 'TRY', isFreeSoloPilot: true }, // excluded
      { organizationId: 'org-4', status: 'ACTIVE', billingInterval: 'MONTHLY', contractedAmountNet: '1000.00', currency: 'TRY', isDemo: true }, // excluded
    ],
    recognizedRevenuePeriod: '1400.00',
    cashCollectedPeriod: '3800.00',
    priorPeriodMrr: '1000.00',
    churnedMrr: '100.00',
    directCogs: '320.00',
    netCashFlow: '-500.00',
    cashBalance: '5000.00',
  });

  // 2 unique paying orgs (org-1 has 2 subs, NOT counted twice!)
  assert.equal(report.eligibleUniqueOrganizations, 2);
  assert.equal(report.excludedCount, 2);
  assert.equal(report.mrr.value, '1600.00'); // 1000 + (500-100) + 200
  assert.equal(report.arpa.value, '800.00');
  assert.equal(report.arpu.status, 'UNAVAILABLE', 'ARPU must never fall back to ARPA when paying user IDs are unknown');
  assert.equal(report.recognizedRevenue.value, '1400.00');
  assert.equal(report.cashCollected.value, '3800.00');
  assert.equal(report.ltv.modeled, true);
  assert.equal(report.runwayMonths.modeled, true);
  assert.equal(report.runwayMonths.value, '10.0');
});
