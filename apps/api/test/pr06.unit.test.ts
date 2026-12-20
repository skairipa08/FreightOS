import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { permits } from '../src/authorization';
import {
  buildAgingByCurrency,
  buildCustomerProfitabilityRows,
  classifyAgingBucket,
  classifyExpirySeverity,
  computeReceivableStatus,
} from '../src/receivables-helpers';

describe('PR-06 Receivables, Profitability, FX & Accountant RBAC', () => {
  it('computes open, partial, paid, overdue, and cancelled statuses accurately', () => {
    const today = new Date('2026-12-20T00:00:00Z');
    assert.equal(computeReceivableStatus('1000.00', '0.00', new Date('2026-12-30T00:00:00Z'), null, today).status, 'OPEN');
    assert.equal(computeReceivableStatus('1000.00', '400.00', new Date('2026-12-30T00:00:00Z'), null, today).status, 'PARTIAL');
    assert.equal(computeReceivableStatus('1000.00', '1000.00', new Date('2026-12-10T00:00:00Z'), null, today).status, 'PAID');
    const overdue = computeReceivableStatus('1000.00', '200.00', new Date('2026-12-05T00:00:00Z'), null, today);
    assert.equal(overdue.status, 'OVERDUE');
    assert.equal(overdue.daysOverdue, 15);
    assert.equal(overdue.agingBucket, 'D1_30');
    assert.equal(overdue.outstanding, '800.00');
    assert.equal(computeReceivableStatus('1000.00', '0.00', new Date('2026-12-01T00:00:00Z'), new Date(), today).status, 'CANCELLED');
  });

  it('classifies aging buckets and expiry severities cleanly', () => {
    assert.equal(classifyAgingBucket(0), 'CURRENT');
    assert.equal(classifyAgingBucket(15), 'D1_30');
    assert.equal(classifyAgingBucket(45), 'D31_60');
    assert.equal(classifyAgingBucket(75), 'D61_90');
    assert.equal(classifyAgingBucket(120), 'D90_PLUS');

    assert.equal(classifyExpirySeverity(-2), 'EXPIRED');
    assert.equal(classifyExpirySeverity(5), 'CRITICAL');
    assert.equal(classifyExpirySeverity(20), 'WARNING');
    assert.equal(classifyExpirySeverity(60), 'INFO');
  });

  it('keeps cross-currency aging strictly separated without guessed conversion', () => {
    const today = new Date('2026-12-20T00:00:00Z');
    const summary = buildAgingByCurrency([
      { currency: 'TRY', status: 'OVERDUE', outstanding: '5000.00', dueOn: new Date('2026-12-01T00:00:00Z'), daysOverdue: 19, agingBucket: 'D1_30', realizedFxDifference: null },
      { currency: 'EUR', status: 'OPEN', outstanding: '1200.00', dueOn: new Date('2027-01-05T00:00:00Z'), daysOverdue: 0, agingBucket: 'CURRENT', realizedFxDifference: '42.50' },
    ], today);
    assert.equal(summary.length, 2);
    const eur = summary.find(g => g.currency === 'EUR')!;
    const tryRow = summary.find(g => g.currency === 'TRY')!;
    assert.equal(eur.totalOutstanding, '1200.00');
    assert.equal(eur.expectedNext30Days, '1200.00');
    assert.equal(eur.realizedFxDifference, '42.50');
    assert.equal(tryRow.totalOverdue, '5000.00');
    assert.equal(tryRow.d1_30, '5000.00');
  });

  it('distinguishes costly customers from low-margin and missing-data customers', () => {
    const rows = buildCustomerProfitabilityRows([
      { customerKey: 'a', customerName: 'Kucuk Karli', currency: 'TRY', tripCount: 2, coveredTripCount: 2, revenue: '20000.00', actualCost: '10000.00', waitingMinutes: 10, overdueAmount: '0.00', avgCollectionDays: 12 },
      { customerKey: 'b', customerName: 'Buyuk Maliyetli', currency: 'TRY', tripCount: 1, coveredTripCount: 1, revenue: '50000.00', actualCost: '30000.00', waitingMinutes: 90, overdueAmount: '0.00', avgCollectionDays: 30 },
      { customerKey: 'c', customerName: 'Dusuk Marjli', currency: 'TRY', tripCount: 2, coveredTripCount: 2, revenue: '20000.00', actualCost: '19000.00', waitingMinutes: 15, overdueAmount: '5000.00', avgCollectionDays: 45 },
      { customerKey: 'd', customerName: 'Eksik Verili', currency: 'TRY', tripCount: 2, coveredTripCount: 0, revenue: '10000.00', actualCost: '0.00', waitingMinutes: 0, overdueAmount: '0.00', avgCollectionDays: null },
    ]);
    assert.equal(rows.find(r => r.customerKey === 'a')?.segment, 'PROFITABLE');
    assert.equal(rows.find(r => r.customerKey === 'b')?.segment, 'COSTLY');
    assert.equal(rows.find(r => r.customerKey === 'c')?.segment, 'LOW_MARGIN');
    assert.equal(rows.find(r => r.customerKey === 'd')?.segment, 'MISSING_DATA');
  });

  it('grants ACCOUNTANT strictly read/export finance permissions with zero admin or write access', () => {
    assert.equal(permits('ACCOUNTANT', 'finance-read'), true);
    assert.equal(permits('ACCOUNTANT', 'finance-export'), true);
    assert.equal(permits('ACCOUNTANT', 'read'), true);
    assert.equal(permits('ACCOUNTANT', 'finance-revenue'), false);
    assert.equal(permits('ACCOUNTANT', 'finance-cost'), false);
    assert.equal(permits('ACCOUNTANT', 'finance-correct'), false);
    assert.equal(permits('ACCOUNTANT', 'team'), false);
    assert.equal(permits('ACCOUNTANT', 'settings'), false);
    assert.equal(permits('ACCOUNTANT', 'write'), false);
    assert.equal(permits('ACCOUNTANT', 'archive'), false);
  });
});
