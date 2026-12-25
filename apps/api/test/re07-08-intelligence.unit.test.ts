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
