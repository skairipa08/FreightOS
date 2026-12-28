import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import type { Database } from '../src/database';
import type { ApiRequest } from '../src/http';
import { entrySignature } from '../src/finance-ledger';
import { ReIntelligenceController } from '../src/re-intelligence';
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluateSavingsRadar,
  projectTwelveMonthFleet,
  rankDeterministicActions,
  reconcileCustomerProfitability,
} from '@freightos/cpie';

test('RE-07 savings radar requires server-verified evidence and detects duplicate conflicts', () => {
  const r = evaluateSavingsRadar([
    { savingsEventKey: 'e1', kind: 'REALIZED', amount: '1000.00', serverBaselineSnapshotId: 'snap-1', completedTripActualId: 'trip-1', ledgerReconciled: true },
    { savingsEventKey: 'e1', kind: 'REALIZED', amount: '1000.00', serverBaselineSnapshotId: 'snap-1', completedTripActualId: 'trip-1', ledgerReconciled: true },
    { savingsEventKey: 'e1', kind: 'REALIZED', amount: '1200.00', serverBaselineSnapshotId: 'snap-1', completedTripActualId: 'trip-1', ledgerReconciled: true },
    // Client-only boolean flag without server IDs MUST be downgraded
    { savingsEventKey: 'e2', kind: 'REALIZED', amount: '500.00', hasFrozenBaseline: true, hasActualCompletedTripEvidence: true },
    { savingsEventKey: 'e3', kind: 'VERIFIED_POTENTIAL', amount: '800.00', serverBaselineSnapshotId: 'snap-2' },
    { savingsEventKey: 'e4', kind: 'HYPOTHETICAL', amount: '300.00' },
  ]);
  assert.equal(r.realized, '1000.00');
  assert.equal(r.verifiedPotential, '800.00');
  assert.equal(r.hypothetical, '800.00');
  assert.equal(r.duplicatesSkipped, 1);
  assert.equal(r.downgradedToHypothetical, 1);
  assert.equal(r.conflicts.length, 1);
});

test('RE-07 customer profitability reconciles to canonical ledger and separates receivables', () => {
  const rec = reconcileCustomerProfitability({
    rows: [
      {
        customerId: 'c1', revenue: '10000.00', unpaidReceivables: '4000.00',
        fuelCost: '3000.00', tollCost: '1000.00', driverCost: '1500.00',
        maintenanceCost: '500.00', waitingCost: '200.00', fixedAllocatedCost: '800.00',
        emptyKm: 40, incidentExposure: '0.00', incidentDenominatorTrips: 10,
      },
      {
        customerId: 'c2', revenue: '5000.00', unpaidReceivables: '0.00',
        fuelCost: '2000.00', tollCost: '500.00', driverCost: '1000.00',
        maintenanceCost: '300.00', waitingCost: '0.00', fixedAllocatedCost: '700.00',
        emptyKm: 80, incidentExposure: '250.00', incidentDenominatorTrips: 5,
      },
    ],
    canonicalLedgerTotalRevenue: '15000.00',
    canonicalLedgerTotalCost: '11500.00',
  });
  assert.equal(rec.reconciliation.reconciled, true);
  assert.equal(rec.totals.operatingProfit, '3500.00');
  assert.equal(rec.totals.unpaidReceivables, '4000.00');
});

test('RE-07 12-month forecast validates inputs and scales variable/revenue by utilization', () => {
  assert.throws(() => projectTwelveMonthFleet({
    currency: 'TRY', activeVehicles: 0, monthlyRevenuePerVehicle: '100000.00',
    monthlyFuelPerVehicle: '35000.00', monthlyTollsPerVehicle: '5000.00',
    monthlyDriverPerVehicle: '25000.00', monthlyMaintenanceTyrePerVehicle: '7000.00',
    monthlyFixedPerVehicle: '10000.00', baseUtilizationPct: 80,
    hasVerifiedHistoricalBaseline: true,
  }), /INVALID_ACTIVE_VEHICLES/);

  assert.throws(() => projectTwelveMonthFleet({
    currency: 'TRY', activeVehicles: 2, monthlyRevenuePerVehicle: '100000.00',
    monthlyFuelPerVehicle: '35000.00', monthlyTollsPerVehicle: '5000.00',
    monthlyDriverPerVehicle: '25000.00', monthlyMaintenanceTyrePerVehicle: '7000.00',
    monthlyFixedPerVehicle: '10000.00', baseUtilizationPct: 120,
    hasVerifiedHistoricalBaseline: true,
  }), /INVALID_UTILIZATION_PCT/);

  const f = projectTwelveMonthFleet({
    currency: 'TRY', activeVehicles: 2, monthlyRevenuePerVehicle: '100000.00',
    monthlyFuelPerVehicle: '35000.00', monthlyTollsPerVehicle: '5000.00',
    monthlyDriverPerVehicle: '25000.00', monthlyMaintenanceTyrePerVehicle: '7000.00',
    monthlyFixedPerVehicle: '10000.00', baseUtilizationPct: 80,
    hasVerifiedHistoricalBaseline: false,
  });
  assert.equal(f.label, 'FORECAST_ESTIMATE_NOT_ACTUAL');
  assert.ok(f.warnings.includes('MISSING_VERIFIED_HISTORICAL_BASELINE'));
  assert.equal(f.scenarios.low.annualFixedCost, f.scenarios.base.annualFixedCost);
  assert.ok(Number(f.scenarios.high.annualVariableCost) > Number(f.scenarios.low.annualVariableCost));
});

test('RE-08 deterministic action assistant normalizes mixed currencies via dated FX before ranking', () => {
  const res = rankDeterministicActions(
    [
      { id: 'try-act', category: 'EXCESSIVE_EMPTY_KM', reasonCode: 'EMPTY_GT_25PCT', evidenceSummary: '32% empty', estimatedMonthlyImpact: '20000.00', currency: 'TRY', confidence: 'HIGH' },
      { id: 'eur-act', category: 'RETURN_LOAD_OPPORTUNITY', reasonCode: 'MATCH_FOUND', evidenceSummary: 'Gebze return', estimatedMonthlyImpact: '1000.00', currency: 'EUR', confidence: 'MEDIUM' },
      { id: 'usd-no-fx', category: 'EXPENSIVE_ROUTE', reasonCode: 'TOLL_ALT', evidenceSummary: 'Toll diff', estimatedMonthlyImpact: '500.00', currency: 'USD', confidence: 'LOW' },
    ],
    {
      targetCurrency: 'TRY',
      day: '2026-12-24',
      exchange: [{
        date: '2026-12-24', from: 'EUR', to: 'TRY', rate: '55.00', kind: 'MANUAL',
        source: { label: 'TCMB_TEST', evidence: 'A', validOn: '2026-12-24' },
      }],
    },
  );
  assert.ok(!Array.isArray(res));
  assert.equal(res.ranked.length, 2);
  assert.equal(res.ranked[0]!.id, 'eur-act');
  assert.equal(res.ranked[0]!.normalizedImpact, '55000.00');
  assert.equal(res.unrankedMissingFx.length, 1);
  assert.equal(res.unrankedMissingFx[0]!.id, 'usd-no-fx');
});

function ledgerFixture() {
  const day = '2026-12-24';
  const date = new Date(day);
  const estimateId = randomUUID();
  const financeEntries = ['FUEL', 'FREIGHT'].map((category, i) => {
    const id = randomUUID();
    const amount = i ? '200' : '80';
    return { id, category, kind: i ? 'REVENUE' : 'COST', reversedAt: null, currency: 'TRY',
      transactionOn: date, amount: new Prisma.Decimal(amount),
      details: { id, category, currency: 'TRY', quantity: '1', unitPrice: amount, unit: 'item',
        description: category, transactionOn: day, tax: i ? '0' : '8', source: { label: 'Invoice', evidence: 'A' } } };
  });
  const details = { input: { currency: 'TRY', customer: 'Ledger', estimateId, exchange: [], reason: 'Approved' },
    signature: entrySignature(financeEntries), approvedEntries: financeEntries.map(e => e.id),
    basis: 'GROSS', revenue: '200.00', cost: '88.00' };
  const approval = { estimateId, estimate: { currency: 'TRY' }, details };
  const trip = { id: randomUUID(), customer: null as { id: string; name: string } | null, deliveredAt: date,
    financeEntries, financeReconciliations: [approval],
    routeSnapshots: ['120', '100'].map((totalCost, i) => ({
      id: String(i), parentSnapshotId: i ? '0' : null, currency: 'TRY', createdAt: date,
      responseSnapshot: { selectedAlternativeId: 'selected', alternatives: [
        { alternativeId: 'selected', economicSummary: { economicScope: 'FULL', totalCost } }] },
    })) };
  const db = {
    organization: { findUnique: async () => ({ currency: 'TRY' }) },
    fxRateRecord: { findMany: async () => [] },
    trip: { findMany: async () => [trip] },
    financeEntry: { findMany: async () => financeEntries.map(e => ({ ...e, trip })),
      groupBy: async () => financeEntries.map(e => ({ kind: e.kind, currency: e.currency, _sum: { amount: e.amount } })) },
    receivableInvoice: { findMany: async () => [{ customer: trip.customer, customerName: 'Ledger',
      amount: '50', currency: 'TRY', issuedOn: date, payments: [] }] },
  };
  return { controller: new ReIntelligenceController(db as unknown as Database),
    req: { get: () => 'tenant' } as unknown as ApiRequest, trip, approval };
}

test('RE savings use actual gross ledger costs and only the latest active signature', async () => {
  const { controller, req, trip, approval } = ledgerFixture();
  const radar = () => controller.getSavingsRadar(req);
  assert.equal((await radar()).realized, '32.00');
  trip.financeReconciliations.unshift({ ...approval, details: { ...approval.details, signature: 'stale' } });
  assert.equal((await radar()).verifiedPotential, '20.00');
  trip.financeReconciliations.shift();
  approval.details.cost = '80.00';
  assert.equal((await radar()).realized, '0.00');
  approval.details.cost = '88.00';
  trip.financeEntries[1]!.id = randomUUID();
  assert.equal((await radar()).realized, '0.00');
});

test('RE profitability joins invoice and trip by canonical customer with current approval fallback', async () => {
  const { controller, req, trip, approval } = ledgerFixture();
  const report = () => controller.getCustomerProfitability(req);
  for (const name of ['Ledger', 'Canonical']) {
    trip.customer = name === 'Ledger' ? null : { id: randomUUID(), name };
    const { customers } = await report();
    assert.equal(customers.length, 1);
    assert.equal(customers[0]!.customerId, name);
    assert.equal(customers[0]!.operatingProfit, '120.00');
    assert.equal(customers[0]!.unpaidReceivables, '50.00');
  }
  trip.customer = null;
  approval.details.signature = 'stale';
  assert.equal((await report()).customers.find(c => c.customerId === 'UNASSIGNED_CUSTOMER')?.revenue, '200.00');
});
