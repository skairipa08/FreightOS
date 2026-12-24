import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluateSavingsRadar,
  projectTwelveMonthFleet,
  rankDeterministicActions,
  reconcileCustomerProfitability,
} from '@freightos/cpie';

test('RE-07 savings radar separates realized/potential/hypothetical and deduplicates', () => {
  const r = evaluateSavingsRadar([
    { savingsEventKey: 'e1', kind: 'REALIZED', amount: '1000.00', hasFrozenBaseline: true, hasActualCompletedTripEvidence: true },
    { savingsEventKey: 'e1', kind: 'REALIZED', amount: '1000.00', hasFrozenBaseline: true, hasActualCompletedTripEvidence: true },
    { savingsEventKey: 'e2', kind: 'REALIZED', amount: '500.00', hasFrozenBaseline: true, hasActualCompletedTripEvidence: false },
    { savingsEventKey: 'e3', kind: 'VERIFIED_POTENTIAL', amount: '800.00', hasFrozenBaseline: true, hasActualCompletedTripEvidence: false },
    { savingsEventKey: 'e4', kind: 'HYPOTHETICAL', amount: '300.00', hasFrozenBaseline: false, hasActualCompletedTripEvidence: false },
  ]);
  assert.equal(r.realized, '1000.00');
  assert.equal(r.verifiedPotential, '800.00');
  assert.equal(r.hypothetical, '800.00'); // e2 downgraded + e4
  assert.equal(r.duplicatesSkipped, 1);
  assert.equal(r.downgradedToHypothetical, 1);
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

test('RE-07 12-month forecast produces LOW/BASE/HIGH with missing-baseline warning', () => {
  const f = projectTwelveMonthFleet({
    currency: 'TRY', activeVehicles: 2, monthlyRevenuePerVehicle: '100000.00',
    monthlyFuelPerVehicle: '35000.00', monthlyTollsPerVehicle: '5000.00',
    monthlyDriverPerVehicle: '25000.00', monthlyMaintenanceTyrePerVehicle: '7000.00',
    monthlyFixedPerVehicle: '10000.00', baseUtilizationPct: 80,
    hasVerifiedHistoricalBaseline: false,
  });
  assert.equal(f.label, 'FORECAST_ESTIMATE_NOT_ACTUAL');
  assert.ok(f.warnings.includes('MISSING_VERIFIED_HISTORICAL_BASELINE'));
  assert.equal(f.scenarios.base.months.length, 12);
  assert.ok(Number(f.scenarios.high.annualOperatingProfit) > Number(f.scenarios.base.annualOperatingProfit));
  assert.ok(Number(f.scenarios.base.annualOperatingProfit) > Number(f.scenarios.low.annualOperatingProfit));
});

test('RE-08 deterministic action assistant ranks by impact and enforces human approval', () => {
  const actions = rankDeterministicActions([
    { id: 'a1', category: 'EXCESSIVE_EMPTY_KM', reasonCode: 'EMPTY_GT_25PCT', evidenceSummary: '32% empty', estimatedMonthlyImpact: '12000.00', currency: 'TRY', confidence: 'HIGH' },
    { id: 'a2', category: 'RETURN_LOAD_OPPORTUNITY', reasonCode: 'MATCH_FOUND', evidenceSummary: 'Gebze return', estimatedMonthlyImpact: '25000.00', currency: 'TRY', confidence: 'MEDIUM' },
  ]);
  assert.equal(actions[0]!.id, 'a2');
  assert.equal(actions[0]!.rank, 1);
  assert.equal(actions[0]!.requiresHumanApproval, true);
  assert.equal(actions[0]!.autonomousExecutionAllowed, false);
});
