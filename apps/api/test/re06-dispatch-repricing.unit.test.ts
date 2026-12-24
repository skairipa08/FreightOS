import assert from 'node:assert/strict';
import test from 'node:test';
import { compareRepricedDispatchPlans } from '@freightos/matching';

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
  { vehicleId: 'v2', plate: '34FOS02', maxPayloadKg: 22000, maxPallets: 33, equipmentTypes: ['REEFER'], supportsColdChain: true, availableShiftMinutes: 540 },
];

const ORDERS = [
  {
    orderId: 'o1', customerId: 'c1', weightKg: 18000, pallets: 26, requiredEquipment: 'CURTAINSIDER',
    requiresColdChain: false, pickupWindowStartIso: '2026-12-24T06:00:00Z',
    pickupWindowEndIso: '2026-12-24T08:00:00Z', deliveryWindowEndIso: '2026-12-24T18:00:00Z', revenue: '25000.00',
  },
];

test('RE-06 compares original vs proposed dispatch under identical frozen assumptions', () => {
  const res = compareRepricedDispatchPlans({
    assumptions: ASSUMPTIONS,
    vehicles: VEHICLES,
    orders: ORDERS,
    originalAssignments: [{
      orderId: 'o1', vehicleId: 'v1', emptyApproachKm: 80, loadedKm: 400, estimatedMinutes: 360,
      fuelLitres: '140.00', tollAmount: '1200.00', tollComplete: true, routeVerified: true, arrivalAtIso: '2026-12-24T14:00:00Z',
    }],
    proposedAssignments: [{
      orderId: 'o1', vehicleId: 'v1', emptyApproachKm: 20, loadedKm: 400, estimatedMinutes: 300,
      fuelLitres: '120.00', tollAmount: '1200.00', tollComplete: true, routeVerified: true, arrivalAtIso: '2026-12-24T13:00:00Z',
    }],
  });
  assert.equal(res.comparable, true);
  assert.equal(res.requiresOperatorApproval, true);
  assert.equal(res.autoDispatchPerformed, false);
  assert.equal(res.deltas.emptyKmDelta, -60);
  // Fuel diff: -20L * 48 = -960; driver diff: -1h * 300 = -300 => -1260.00
  assert.equal(res.deltas.costDelta, '-1260.00');
  assert.equal(res.deltas.marginDelta, '1260.00');
});

test('RE-06 enforces capacity, cold-chain, shift, time-window, duplicate, and unknown-toll guards', () => {
  const complexOrders = [
    ...ORDERS,
    { ...ORDERS[0]!, orderId: 'cold', requiresColdChain: true, requiredEquipment: 'REEFER' },
    { ...ORDERS[0]!, orderId: 'heavy', weightKg: 30000 },
    { ...ORDERS[0]!, orderId: 'late', deliveryWindowEndIso: '2026-12-24T10:00:00Z' },
    { ...ORDERS[0]!, orderId: 'shift', weightKg: 5000, pallets: 5 },
    { ...ORDERS[0]!, orderId: 'unk', weightKg: 2000, pallets: 2 },
  ];
  const cmp = compareRepricedDispatchPlans({
    assumptions: ASSUMPTIONS,
    vehicles: VEHICLES,
    orders: complexOrders,
    originalAssignments: [
      { orderId: 'cold', vehicleId: 'v1', emptyApproachKm: 10, loadedKm: 100, estimatedMinutes: 120, fuelLitres: '40', tollAmount: '0', tollComplete: true, routeVerified: true, arrivalAtIso: '2026-12-24T09:00:00Z' },
      { orderId: 'heavy', vehicleId: 'v1', emptyApproachKm: 10, loadedKm: 100, estimatedMinutes: 120, fuelLitres: '40', tollAmount: '0', tollComplete: true, routeVerified: true, arrivalAtIso: '2026-12-24T09:00:00Z' },
      { orderId: 'late', vehicleId: 'v1', emptyApproachKm: 10, loadedKm: 100, estimatedMinutes: 120, fuelLitres: '40', tollAmount: '0', tollComplete: true, routeVerified: true, arrivalAtIso: '2026-12-24T12:00:00Z' },
      { orderId: 'o1', vehicleId: 'v1', emptyApproachKm: 10, loadedKm: 100, estimatedMinutes: 300, fuelLitres: '40', tollAmount: '0', tollComplete: true, routeVerified: true, arrivalAtIso: '2026-12-24T12:00:00Z' },
      { orderId: 'o1', vehicleId: 'v1', emptyApproachKm: 10, loadedKm: 100, estimatedMinutes: 60, fuelLitres: '10', tollAmount: '0', tollComplete: true, routeVerified: true, arrivalAtIso: '2026-12-24T12:00:00Z' },
      { orderId: 'shift', vehicleId: 'v1', emptyApproachKm: 10, loadedKm: 100, estimatedMinutes: 300, fuelLitres: '40', tollAmount: '0', tollComplete: true, routeVerified: true, arrivalAtIso: '2026-12-24T16:00:00Z' },
      { orderId: 'unk', vehicleId: 'v1', emptyApproachKm: 10, loadedKm: 100, estimatedMinutes: 60, fuelLitres: '10', tollAmount: null, tollComplete: false, routeVerified: true, arrivalAtIso: '2026-12-24T11:00:00Z' },
    ],
    proposedAssignments: [],
  });
  assert.equal(cmp.comparable, false);
  assert.equal(cmp.deltas.costDelta, null);
  const reasons = new Set(cmp.original.unassigned.map(u => u.reason));
  assert.ok(reasons.has('COLD_CHAIN_REQUIRED'));
  assert.ok(reasons.has('OVERCAPACITY_WEIGHT'));
  assert.ok(reasons.has('TIME_WINDOW_INFEASIBLE'));
  assert.ok(reasons.has('DUPLICATE_ORDER_ID'));
  assert.ok(reasons.has('SHIFT_REST_CONFLICT'));
  assert.ok(reasons.has('UNKNOWN_ROAD_OR_TOLL_EVIDENCE'));
});
