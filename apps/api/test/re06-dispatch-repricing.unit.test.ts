import assert from 'node:assert/strict';
import test from 'node:test';
import { compareRepricedDispatchPlans, generateBoundedFeasibleCandidates } from '@freightos/matching';

const ASSUMPTIONS = {
  snapshotId: 'snap-re06-1',
  frozenDateIso: '2026-12-24',
  currency: 'TRY' as const,
  fuelPricePerLitre: '48.00',
  driverCostPerHour: '300.00',
  fxDigest: 'a'.repeat(64),
  tollTariffVersion: 'KGM_2026_07',
};

const VEHICLES = [
  { vehicleId: 'v1', plate: '34FOS01', maxPayloadKg: 24000, maxPallets: 33, equipmentTypes: ['CURTAINSIDER'], supportsColdChain: false, availableShiftMinutes: 540 },
  { vehicleId: 'v2', plate: '34FOS02', maxPayloadKg: 22000, maxPallets: 33, equipmentTypes: ['CURTAINSIDER', 'REEFER'], supportsColdChain: true, availableShiftMinutes: 540, existingBusyIntervals: [{ startIso: '2026-12-24T15:00:00Z', endIso: '2026-12-24T17:00:00Z' }] },
];

const ORDERS = [
  {
    orderId: 'o1', customerId: 'c1', weightKg: 18000, pallets: 26, requiredEquipment: 'CURTAINSIDER',
    requiresColdChain: false, pickupWindowStartIso: '2026-12-24T06:00:00Z',
    pickupWindowEndIso: '2026-12-24T08:00:00Z', deliveryWindowEndIso: '2026-12-24T18:00:00Z',
    serviceMinutes: 30, revenue: '25000.00',
  },
];

import { laneEstimate } from '../src/lane-estimate';

test('booked lane estimates suppress thin samples and require sufficient capacity for pricing', () => {
  assert.deepEqual(laneEstimate(3, 8000, 8000, 1500), { nextWeek: null, suggestedRate: null });
  assert.deepEqual(laneEstimate(5, 8000, 8000, 1500), { nextWeek: 1.25, suggestedRate: '1500.00' });
  for (const available of [null, 7999]) {
    assert.deepEqual(laneEstimate(4, 8000, available, 1500), { nextWeek: 1, suggestedRate: null });
  }
});

test('RE-06 compares original vs proposed dispatch with EU 561 rest & full CPIE cost scope', () => {
  const res = compareRepricedDispatchPlans({
    assumptions: ASSUMPTIONS,
    vehicles: VEHICLES,
    orders: ORDERS,
    originalAssignments: [{
      orderId: 'o1', vehicleId: 'v1', emptyApproachKm: 80, loadedKm: 400, estimatedMinutes: 300,
      fuelLitres: '140.00', tollAmount: '1200.00', tollComplete: true, routeVerified: true,
      pickupAtIso: '2026-12-24T07:00:00Z', arrivalAtIso: '2026-12-24T14:00:00Z',
      adBlueCost: '150.00', maintenanceCost: '400.00', fixedAllocatedCost: '600.00',
    }],
    proposedAssignments: [{
      orderId: 'o1', vehicleId: 'v1', emptyApproachKm: 20, loadedKm: 400, estimatedMinutes: 240,
      fuelLitres: '120.00', tollAmount: '1200.00', tollComplete: true, routeVerified: true,
      pickupAtIso: '2026-12-24T07:00:00Z', arrivalAtIso: '2026-12-24T12:00:00Z',
      adBlueCost: '130.00', maintenanceCost: '350.00', fixedAllocatedCost: '600.00',
    }],
  });
  assert.equal(res.comparable, true);
  assert.equal(res.original.costScope, 'FULL');
  assert.equal(res.original.assigned[0]!.mandatoryRestMinutes, 45);
  assert.equal(res.proposed.assigned[0]!.mandatoryRestMinutes, 0);
  assert.equal(res.requiresOperatorApproval, true);
  assert.equal(res.autoDispatchPerformed, false);
  assert.equal(res.deltas.emptyKmDelta, -60);
});

test('RE-06 enforces pickup window, vehicle commitments, capacity, cold-chain, shift, duplicate & unknown toll', () => {
  const complexOrders = [
    ...ORDERS,
    { ...ORDERS[0]!, orderId: 'cold', requiresColdChain: true, requiredEquipment: 'REEFER' },
    { ...ORDERS[0]!, orderId: 'heavy', weightKg: 30000 },
    { ...ORDERS[0]!, orderId: 'early', pickupWindowStartIso: '2026-12-24T09:00:00Z' },
    { ...ORDERS[0]!, orderId: 'busy', weightKg: 5000, pallets: 5 },
    { ...ORDERS[0]!, orderId: 'late', deliveryWindowEndIso: '2026-12-24T10:00:00Z' },
    { ...ORDERS[0]!, orderId: 'unk', weightKg: 2000, pallets: 2 },
  ];
  const cmp = compareRepricedDispatchPlans({
    assumptions: ASSUMPTIONS,
    vehicles: VEHICLES,
    orders: complexOrders,
    originalAssignments: [
      { orderId: 'cold', vehicleId: 'v1', emptyApproachKm: 10, loadedKm: 100, estimatedMinutes: 60, fuelLitres: '40', tollAmount: '0', tollComplete: true, routeVerified: true, arrivalAtIso: '2026-12-24T09:00:00Z' },
      { orderId: 'heavy', vehicleId: 'v1', emptyApproachKm: 10, loadedKm: 100, estimatedMinutes: 60, fuelLitres: '40', tollAmount: '0', tollComplete: true, routeVerified: true, arrivalAtIso: '2026-12-24T09:00:00Z' },
      { orderId: 'early', vehicleId: 'v1', emptyApproachKm: 10, loadedKm: 100, estimatedMinutes: 60, fuelLitres: '40', tollAmount: '0', tollComplete: true, routeVerified: true, pickupAtIso: '2026-12-24T07:00:00Z', arrivalAtIso: '2026-12-24T09:00:00Z' },
      { orderId: 'busy', vehicleId: 'v2', emptyApproachKm: 10, loadedKm: 100, estimatedMinutes: 60, fuelLitres: '40', tollAmount: '0', tollComplete: true, routeVerified: true, pickupAtIso: '2026-12-24T07:00:00Z', arrivalAtIso: '2026-12-24T16:00:00Z' },
      { orderId: 'late', vehicleId: 'v1', emptyApproachKm: 10, loadedKm: 100, estimatedMinutes: 60, fuelLitres: '40', tollAmount: '0', tollComplete: true, routeVerified: true, arrivalAtIso: '2026-12-24T12:00:00Z' },
      { orderId: 'o1', vehicleId: 'v1', emptyApproachKm: 10, loadedKm: 100, estimatedMinutes: 60, fuelLitres: '40', tollAmount: '0', tollComplete: true, routeVerified: true, arrivalAtIso: '2026-12-24T12:00:00Z' },
      { orderId: 'o1', vehicleId: 'v1', emptyApproachKm: 10, loadedKm: 100, estimatedMinutes: 60, fuelLitres: '10', tollAmount: '0', tollComplete: true, routeVerified: true, arrivalAtIso: '2026-12-24T12:00:00Z' },
      { orderId: 'unk', vehicleId: 'v1', emptyApproachKm: 10, loadedKm: 100, estimatedMinutes: 60, fuelLitres: '10', tollAmount: null, tollComplete: false, routeVerified: true, arrivalAtIso: '2026-12-24T11:00:00Z' },
    ],
    proposedAssignments: [],
  });
  const reasons = new Set(cmp.original.unassigned.map(u => u.reason));
  assert.ok(reasons.has('COLD_CHAIN_REQUIRED'));
  assert.ok(reasons.has('OVERCAPACITY_WEIGHT'));
  assert.ok(reasons.has('PICKUP_WINDOW_INFEASIBLE'));
  assert.ok(reasons.has('VEHICLE_COMMITMENT_CONFLICT'));
  assert.ok(reasons.has('TIME_WINDOW_INFEASIBLE'));
  assert.ok(reasons.has('DUPLICATE_ORDER_ID'));
  assert.ok(reasons.has('UNKNOWN_ROAD_OR_TOLL_EVIDENCE'));
});

test('RE-06 bounded feasible candidate generator ranks lowest cost first', () => {
  const candidates = generateBoundedFeasibleCandidates({
    assumptions: ASSUMPTIONS,
    vehicles: VEHICLES,
    orders: ORDERS,
    candidateLegs: [
      { orderId: 'o1', vehicleId: 'v1', emptyApproachKm: 50, loadedKm: 200, estimatedMinutes: 180, fuelLitres: '90', tollAmount: '500', tollComplete: true, routeVerified: true, pickupAtIso: '2026-12-24T07:00:00Z', arrivalAtIso: '2026-12-24T11:00:00Z' },
      { orderId: 'o1', vehicleId: 'v2', emptyApproachKm: 15, loadedKm: 200, estimatedMinutes: 150, fuelLitres: '70', tollAmount: '500', tollComplete: true, routeVerified: true, pickupAtIso: '2026-12-24T07:00:00Z', arrivalAtIso: '2026-12-24T10:30:00Z' },
    ],
  });
  assert.equal(candidates.length, 2);
  assert.equal(candidates[0]!.assigned[0]!.vehicleId, 'v2');
});

test('RE-06 sequential loads release both capacities and reject overlaps and impossible arrivals', () => {
  const at = (time: string) => `2026-12-24T${time}:00Z`;
  const orders = ['a', 'b'].map(orderId => ({ ...ORDERS[0]!, orderId, pickupWindowEndIso: at('13:00') }));
  const first = { orderId: 'a', vehicleId: 'v1', emptyApproachKm: 0, loadedKm: 80, estimatedMinutes: 90,
    fuelLitres: '30', tollAmount: '100', tollComplete: true, routeVerified: true,
    pickupAtIso: at('07:00'), arrivalAtIso: at('09:00') };
  const second = { ...first, orderId: 'b', pickupAtIso: at('10:00'), arrivalAtIso: at('12:00') };
  const input = { assumptions: ASSUMPTIONS, vehicles: VEHICLES, orders };
  const plans = generateBoundedFeasibleCandidates({ ...input, candidateLegs: [first, second,
    { ...second, pickupAtIso: at('08:00') }, { ...second, arrivalAtIso: at('11:59') },
    { ...second, arrivalAtIso: at('09:59') }, { ...second, arrivalAtIso: 'invalid' }] });
  assert.equal(plans.length, 1);
  assert.equal(plans[0]!.assigned.length, 2);
  const comparison = compareRepricedDispatchPlans({ ...input, originalAssignments: [first, second],
    proposedAssignments: [first, { ...second, pickupAtIso: at('08:00') }] });
  assert.equal(comparison.proposed.comparable, false);
  assert.equal(comparison.proposed.unassigned[0]?.reason, 'VEHICLE_COMMITMENT_CONFLICT');
  assert.equal(generateBoundedFeasibleCandidates({ ...input, candidateLegs: [first,
    { ...second, pickupAtIso: at('09:00'), arrivalAtIso: at('11:00') }] }).length, 1);
});
