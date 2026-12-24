import { decimal, money } from '@freightos/cpie';

export interface FrozenDispatchAssumptions {
  snapshotId: string;
  frozenDateIso: string;
  currency: 'TRY' | 'EUR' | 'USD' | 'GBP';
  fuelPricePerLitre: string;
  driverCostPerHour: string;
  fxDigest: string;
  tollTariffVersion: string;
}

export interface DispatchVehicleInput {
  vehicleId: string;
  plate: string;
  maxPayloadKg: number;
  maxPallets: number;
  equipmentTypes: readonly string[];
  supportsColdChain: boolean;
  availableShiftMinutes: number;
}

export interface DispatchOrderInput {
  orderId: string;
  customerId: string;
  weightKg: number;
  pallets: number;
  requiredEquipment: string;
  requiresColdChain: boolean;
  pickupWindowStartIso: string;
  pickupWindowEndIso: string;
  deliveryWindowEndIso: string;
  revenue: string;
}

export interface DispatchLegEstimate {
  orderId: string;
  vehicleId: string;
  emptyApproachKm: number | null;
  loadedKm: number | null;
  estimatedMinutes: number | null;
  fuelLitres: string | null;
  tollAmount: string | null;
  tollComplete: boolean;
  routeVerified: boolean;
  arrivalAtIso: string | null;
}

export type DispatchRejectReason =
  | 'DUPLICATE_ORDER_ID'
  | 'UNKNOWN_VEHICLE'
  | 'OVERCAPACITY_WEIGHT'
  | 'OVERCAPACITY_PALLETS'
  | 'EQUIPMENT_INCOMPATIBLE'
  | 'COLD_CHAIN_REQUIRED'
  | 'TIME_WINDOW_INFEASIBLE'
  | 'SHIFT_REST_CONFLICT'
  | 'UNKNOWN_ROAD_OR_TOLL_EVIDENCE';

export interface RepricedPlanResult {
  assumptionsSnapshotId: string;
  assigned: Array<{
    orderId: string;
    vehicleId: string;
    customerId: string;
    revenue: string;
    fuelCost: string;
    tollCost: string;
    driverCost: string;
    totalCost: string;
    margin: string;
    emptyKm: number;
    loadedKm: number;
    minutes: number;
  }>;
  unassigned: Array<{ orderId: string; reason: DispatchRejectReason; detail: string }>;
  totals: {
    revenue: string;
    cost: string;
    margin: string;
    emptyKm: number;
    loadedKm: number;
    minutes: number;
  };
  comparable: boolean;
  optimalityDisclaimer: 'BEST_AMONG_EVALUATED_CANDIDATES_NOT_GLOBAL_OPTIMUM';
}

function evaluatePlan(
  assumptions: FrozenDispatchAssumptions,
  vehicles: readonly DispatchVehicleInput[],
  orders: readonly DispatchOrderInput[],
  assignments: readonly DispatchLegEstimate[],
): RepricedPlanResult {
  const vehicleById = new Map(vehicles.map(v => [v.vehicleId, v]));
  const orderById = new Map(orders.map(o => [o.orderId, o]));
  const seenOrders = new Set<string>();
  const usedWeight = new Map<string, number>();
  const usedPallets = new Map<string, number>();
  const usedMinutes = new Map<string, number>();

  const assigned: RepricedPlanResult['assigned'] = [];
  const unassigned: RepricedPlanResult['unassigned'] = [];

  let totalRevenue = decimal(0);
  let totalCost = decimal(0);
  let totalEmptyKm = 0;
  let totalLoadedKm = 0;
  let totalMinutes = 0;
  let comparable = true;

  for (const leg of assignments) {
    if (seenOrders.has(leg.orderId)) {
      unassigned.push({ orderId: leg.orderId, reason: 'DUPLICATE_ORDER_ID', detail: 'Order assigned more than once' });
      comparable = false;
      continue;
    }
    seenOrders.add(leg.orderId);

    const order = orderById.get(leg.orderId);
    const vehicle = vehicleById.get(leg.vehicleId);
    if (!order) continue;
    if (!vehicle) {
      unassigned.push({ orderId: order.orderId, reason: 'UNKNOWN_VEHICLE', detail: leg.vehicleId });
      continue;
    }
    if (!leg.routeVerified || !leg.tollComplete || leg.emptyApproachKm === null || leg.loadedKm === null || leg.estimatedMinutes === null || leg.fuelLitres === null || leg.tollAmount === null) {
      unassigned.push({ orderId: order.orderId, reason: 'UNKNOWN_ROAD_OR_TOLL_EVIDENCE', detail: 'Missing verified road/toll/cost evidence' });
      comparable = false;
      continue;
    }
    if (order.requiresColdChain && !vehicle.supportsColdChain) {
      unassigned.push({ orderId: order.orderId, reason: 'COLD_CHAIN_REQUIRED', detail: vehicle.plate });
      continue;
    }
    if (!vehicle.equipmentTypes.includes(order.requiredEquipment)) {
      unassigned.push({ orderId: order.orderId, reason: 'EQUIPMENT_INCOMPATIBLE', detail: order.requiredEquipment });
      continue;
    }
    const nextW = (usedWeight.get(vehicle.vehicleId) ?? 0) + order.weightKg;
    if (nextW > vehicle.maxPayloadKg) {
      unassigned.push({ orderId: order.orderId, reason: 'OVERCAPACITY_WEIGHT', detail: `${nextW}>${vehicle.maxPayloadKg}` });
      continue;
    }
    const nextP = (usedPallets.get(vehicle.vehicleId) ?? 0) + order.pallets;
    if (nextP > vehicle.maxPallets) {
      unassigned.push({ orderId: order.orderId, reason: 'OVERCAPACITY_PALLETS', detail: `${nextP}>${vehicle.maxPallets}` });
      continue;
    }
    const nextMin = (usedMinutes.get(vehicle.vehicleId) ?? 0) + leg.estimatedMinutes;
    if (nextMin > vehicle.availableShiftMinutes) {
      unassigned.push({ orderId: order.orderId, reason: 'SHIFT_REST_CONFLICT', detail: `${nextMin}>${vehicle.availableShiftMinutes}` });
      continue;
    }
    if (leg.arrivalAtIso && Date.parse(leg.arrivalAtIso) > Date.parse(order.deliveryWindowEndIso)) {
      unassigned.push({ orderId: order.orderId, reason: 'TIME_WINDOW_INFEASIBLE', detail: `${leg.arrivalAtIso}>${order.deliveryWindowEndIso}` });
      continue;
    }

    usedWeight.set(vehicle.vehicleId, nextW);
    usedPallets.set(vehicle.vehicleId, nextP);
    usedMinutes.set(vehicle.vehicleId, nextMin);

    const fuelCost = decimal(leg.fuelLitres).mul(decimal(assumptions.fuelPricePerLitre));
    const tollCost = decimal(leg.tollAmount);
    const driverCost = decimal(leg.estimatedMinutes).div(60).mul(decimal(assumptions.driverCostPerHour));
    const rowCost = fuelCost.add(tollCost).add(driverCost);
    const rev = decimal(order.revenue);
    const margin = rev.sub(rowCost);

    totalRevenue = totalRevenue.add(rev);
    totalCost = totalCost.add(rowCost);
    totalEmptyKm += leg.emptyApproachKm;
    totalLoadedKm += leg.loadedKm;
    totalMinutes += leg.estimatedMinutes;

    assigned.push({
      orderId: order.orderId,
      vehicleId: vehicle.vehicleId,
      customerId: order.customerId,
      revenue: money(rev),
      fuelCost: money(fuelCost),
      tollCost: money(tollCost),
      driverCost: money(driverCost),
      totalCost: money(rowCost),
      margin: money(margin),
      emptyKm: Number(leg.emptyApproachKm.toFixed(2)),
      loadedKm: Number(leg.loadedKm.toFixed(2)),
      minutes: leg.estimatedMinutes,
    });
  }

  // Track any completely omitted orders explicitly
  for (const order of orders) {
    if (!seenOrders.has(order.orderId)) {
      unassigned.push({ orderId: order.orderId, reason: 'UNKNOWN_ROAD_OR_TOLL_EVIDENCE', detail: 'Order not assigned in plan' });
    }
  }

  return {
    assumptionsSnapshotId: assumptions.snapshotId,
    assigned,
    unassigned,
    totals: {
      revenue: money(totalRevenue),
      cost: money(totalCost),
      margin: money(totalRevenue.sub(totalCost)),
      emptyKm: Number(totalEmptyKm.toFixed(2)),
      loadedKm: Number(totalLoadedKm.toFixed(2)),
      minutes: totalMinutes,
    },
    comparable,
    optimalityDisclaimer: 'BEST_AMONG_EVALUATED_CANDIDATES_NOT_GLOBAL_OPTIMUM',
  };
}

/**
 * RE-06 deterministic original-vs-proposed dispatch repricing under identical frozen assumptions.
 * Original plan remains immutable; operator approval is always required.
 */
export function compareRepricedDispatchPlans(params: {
  assumptions: FrozenDispatchAssumptions;
  vehicles: readonly DispatchVehicleInput[];
  orders: readonly DispatchOrderInput[];
  originalAssignments: readonly DispatchLegEstimate[];
  proposedAssignments: readonly DispatchLegEstimate[];
}) {
  const original = evaluatePlan(params.assumptions, params.vehicles, params.orders, params.originalAssignments);
  const proposed = evaluatePlan(params.assumptions, params.vehicles, params.orders, params.proposedAssignments);

  const sameAssignedOrders =
    original.assigned.length === proposed.assigned.length
    && original.assigned.every(a => proposed.assigned.some(p => p.orderId === a.orderId));
  const plansComparable = original.comparable && proposed.comparable && sameAssignedOrders;

  const costDelta = plansComparable ? money(decimal(proposed.totals.cost).sub(decimal(original.totals.cost))) : null;
  const marginDelta = plansComparable ? money(decimal(proposed.totals.margin).sub(decimal(original.totals.margin))) : null;
  const emptyKmDelta = plansComparable ? Number((proposed.totals.emptyKm - original.totals.emptyKm).toFixed(2)) : null;

  return {
    assumptionsSnapshotId: params.assumptions.snapshotId,
    original,
    proposed,
    comparable: plansComparable,
    deltas: {
      costDelta,
      marginDelta,
      emptyKmDelta,
    },
    requiresOperatorApproval: true as const,
    autoDispatchPerformed: false as const,
    note: plansComparable ? null : 'PLANS_NOT_COMPARABLE_MISSING_EVIDENCE_OR_DIFFERENT_ORDER_SET',
  };
}
