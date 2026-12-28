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

export interface BusyInterval {
  startIso: string;
  endIso: string;
}

export interface DispatchVehicleInput {
  vehicleId: string;
  plate: string;
  maxPayloadKg: number;
  maxPallets: number;
  equipmentTypes: readonly string[];
  supportsColdChain: boolean;
  availableShiftMinutes: number;
  availableFromIso?: string;
  existingBusyIntervals?: readonly BusyInterval[];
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
  serviceMinutes?: number;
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
  pickupAtIso?: string | null;
  arrivalAtIso: string | null;
  // RE-AUD-24: Optional canonical CPIE full cost breakdown items
  adBlueCost?: string;
  maintenanceCost?: string;
  fixedAllocatedCost?: string;
}

export type DispatchRejectReason =
  | 'DUPLICATE_ORDER_ID'
  | 'UNKNOWN_VEHICLE'
  | 'OVERCAPACITY_WEIGHT'
  | 'OVERCAPACITY_PALLETS'
  | 'EQUIPMENT_INCOMPATIBLE'
  | 'COLD_CHAIN_REQUIRED'
  | 'PICKUP_WINDOW_INFEASIBLE'
  | 'TIME_WINDOW_INFEASIBLE'
  | 'VEHICLE_COMMITMENT_CONFLICT'
  | 'SHIFT_REST_CONFLICT'
  | 'UNKNOWN_ROAD_OR_TOLL_EVIDENCE';

export interface RepricedPlanResult {
  assumptionsSnapshotId: string;
  costScope: 'FULL' | 'VARIABLE' | 'INCOMPLETE';
  assigned: Array<{
    orderId: string;
    vehicleId: string;
    customerId: string;
    revenue: string;
    fuelCost: string;
    tollCost: string;
    driverCost: string;
    adBlueCost: string;
    maintenanceCost: string;
    fixedAllocatedCost: string;
    totalCost: string;
    margin: string;
    emptyKm: number;
    loadedKm: number;
    minutes: number;
    mandatoryRestMinutes: number;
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

function overlapsBusy(startMs: number, endMs: number, intervals?: readonly BusyInterval[]): boolean {
  if (!intervals || intervals.length === 0) return false;
  return intervals.some(iv => {
    const s = Date.parse(iv.startIso);
    const e = Date.parse(iv.endIso);
    return Number.isFinite(s) && Number.isFinite(e) && startMs < e && endMs > s;
  });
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
  const usedMinutes = new Map<string, number>();
  const usedDrivingSinceBreak = new Map<string, number>();
  const vehicleCursorMs = new Map<string, number>();

  const assigned: RepricedPlanResult['assigned'] = [];
  const unassigned: RepricedPlanResult['unassigned'] = [];

  let totalRevenue = decimal(0);
  let totalCost = decimal(0);
  let totalEmptyKm = 0;
  let totalLoadedKm = 0;
  let totalMinutes = 0;
  let comparable = true;
  let allHaveFullCpieLines = true;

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
    const nextW = order.weightKg;
    if (nextW > vehicle.maxPayloadKg) {
      unassigned.push({ orderId: order.orderId, reason: 'OVERCAPACITY_WEIGHT', detail: `${nextW}>${vehicle.maxPayloadKg}` });
      continue;
    }
    const nextP = order.pallets;
    if (nextP > vehicle.maxPallets) {
      unassigned.push({ orderId: order.orderId, reason: 'OVERCAPACITY_PALLETS', detail: `${nextP}>${vehicle.maxPallets}` });
      continue;
    }

    // RE-AUD-23: Pickup window, sequential timing, service minutes, existing commitments, and EU 561 45m break
    const pStart = Date.parse(order.pickupWindowStartIso);
    const pEnd = Date.parse(order.pickupWindowEndIso);
    const dEnd = Date.parse(order.deliveryWindowEndIso);
    const serviceMin = order.serviceMinutes ?? 0;
    const prevDrive = usedDrivingSinceBreak.get(vehicle.vehicleId) ?? 0;
    const needsBreak = prevDrive + leg.estimatedMinutes > 270;
    const mandatoryRestMinutes = needsBreak ? 45 : 0;
    const totalLegMin = leg.estimatedMinutes + serviceMin + mandatoryRestMinutes;

    const nextMin = (usedMinutes.get(vehicle.vehicleId) ?? 0) + totalLegMin;
    if (nextMin > vehicle.availableShiftMinutes) {
      unassigned.push({ orderId: order.orderId, reason: 'SHIFT_REST_CONFLICT', detail: `${nextMin}>${vehicle.availableShiftMinutes}` });
      continue;
    }

    const cursor = vehicleCursorMs.get(vehicle.vehicleId);
    const pickupMs = leg.pickupAtIso == null ? Math.max(cursor ?? pStart, pStart) : Date.parse(leg.pickupAtIso);
    if (cursor !== undefined && pickupMs < cursor) {
      unassigned.push({ orderId: order.orderId, reason: 'VEHICLE_COMMITMENT_CONFLICT', detail: vehicle.plate });
      comparable = false;
      continue;
    }
    if (![pStart, pEnd, pickupMs].every(Number.isFinite) || pickupMs < pStart || pickupMs > pEnd) {
      unassigned.push({ orderId: order.orderId, reason: 'PICKUP_WINDOW_INFEASIBLE', detail: `${leg.pickupAtIso ?? 'auto'} outside [${order.pickupWindowStartIso},${order.pickupWindowEndIso}]` });
      comparable = false;
      continue;
    }
    const earliestArrival = pickupMs + totalLegMin * 60_000;
    const arrivalMs = leg.arrivalAtIso == null ? earliestArrival : Date.parse(leg.arrivalAtIso);
    if (![arrivalMs, earliestArrival, dEnd].every(Number.isFinite) || arrivalMs <= pickupMs || arrivalMs < earliestArrival || arrivalMs > dEnd) {
      unassigned.push({ orderId: order.orderId, reason: 'TIME_WINDOW_INFEASIBLE', detail: 'Arrival violates travel, service, rest or delivery window' });
      comparable = false;
      continue;
    }
    if (overlapsBusy(pickupMs, arrivalMs, vehicle.existingBusyIntervals)) {
      unassigned.push({ orderId: order.orderId, reason: 'VEHICLE_COMMITMENT_CONFLICT', detail: vehicle.plate });
      continue;
    }

    usedMinutes.set(vehicle.vehicleId, nextMin);
    usedDrivingSinceBreak.set(vehicle.vehicleId, needsBreak ? leg.estimatedMinutes : prevDrive + leg.estimatedMinutes);
    vehicleCursorMs.set(vehicle.vehicleId, arrivalMs);

    const fuelCost = decimal(leg.fuelLitres).mul(decimal(assumptions.fuelPricePerLitre));
    const tollCost = decimal(leg.tollAmount);
    const driverCost = decimal(leg.estimatedMinutes + mandatoryRestMinutes).div(60).mul(decimal(assumptions.driverCostPerHour));
    const hasFullLines = leg.adBlueCost !== undefined && leg.maintenanceCost !== undefined && leg.fixedAllocatedCost !== undefined;
    if (!hasFullLines) allHaveFullCpieLines = false;
    const adBlueCost = decimal(leg.adBlueCost ?? '0');
    const maintenanceCost = decimal(leg.maintenanceCost ?? '0');
    const fixedAllocatedCost = decimal(leg.fixedAllocatedCost ?? '0');

    const rowCost = fuelCost.add(tollCost).add(driverCost).add(adBlueCost).add(maintenanceCost).add(fixedAllocatedCost);
    const rev = decimal(order.revenue);
    const margin = rev.sub(rowCost);

    totalRevenue = totalRevenue.add(rev);
    totalCost = totalCost.add(rowCost);
    totalEmptyKm += leg.emptyApproachKm;
    totalLoadedKm += leg.loadedKm;
    totalMinutes += totalLegMin;

    assigned.push({
      orderId: order.orderId,
      vehicleId: vehicle.vehicleId,
      customerId: order.customerId,
      revenue: money(rev),
      fuelCost: money(fuelCost),
      tollCost: money(tollCost),
      driverCost: money(driverCost),
      adBlueCost: money(adBlueCost),
      maintenanceCost: money(maintenanceCost),
      fixedAllocatedCost: money(fixedAllocatedCost),
      totalCost: money(rowCost),
      margin: money(margin),
      emptyKm: Number(leg.emptyApproachKm.toFixed(2)),
      loadedKm: Number(leg.loadedKm.toFixed(2)),
      minutes: totalLegMin,
      mandatoryRestMinutes,
    });
  }

  for (const order of orders) {
    if (!seenOrders.has(order.orderId)) {
      unassigned.push({ orderId: order.orderId, reason: 'UNKNOWN_ROAD_OR_TOLL_EVIDENCE', detail: 'Order not assigned in plan' });
    }
  }

  return {
    assumptionsSnapshotId: assumptions.snapshotId,
    costScope: !comparable ? 'INCOMPLETE' : allHaveFullCpieLines ? 'FULL' : 'VARIABLE',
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
    deltas: { costDelta, marginDelta, emptyKmDelta },
    requiresOperatorApproval: true as const,
    autoDispatchPerformed: false as const,
    note: plansComparable ? null : 'PLANS_NOT_COMPARABLE_MISSING_EVIDENCE_OR_DIFFERENT_ORDER_SET',
  };
}

/**
 * RE-AUD-25: Bounded deterministic feasible alternative candidate generator.
 * Evaluates candidate vehicle-to-order options (capped at `maxCandidates`), returning
 * ranked feasible plans with zero heavyweight solver dependencies.
 */
export function generateBoundedFeasibleCandidates(params: {
  assumptions: FrozenDispatchAssumptions;
  vehicles: readonly DispatchVehicleInput[];
  orders: readonly DispatchOrderInput[];
  candidateLegs: readonly DispatchLegEstimate[];
  maxCandidates?: number;
}) {
  const cap = Math.max(1, Math.min(params.maxCandidates ?? 10, 50));
  const byOrder = new Map<string, DispatchLegEstimate[]>();
  for (const leg of params.candidateLegs) {
    const list = byOrder.get(leg.orderId) ?? [];
    list.push(leg);
    byOrder.set(leg.orderId, list);
  }
  const orderIds = Array.from(byOrder.keys()).sort();
  if (orderIds.length === 0) return [];

  const plans: DispatchLegEstimate[][] = [];
  const walk = (idx: number, acc: DispatchLegEstimate[]) => {
    if (plans.length >= cap) return;
    if (idx === orderIds.length) {
      plans.push([...acc]);
      return;
    }
    const legs = byOrder.get(orderIds[idx]!) ?? [];
    for (const l of legs) {
      if (plans.length >= cap) break;
      acc.push(l);
      walk(idx + 1, acc);
      acc.pop();
    }
  };
  walk(0, []);

  return plans
    .map(assignments => evaluatePlan(params.assumptions, params.vehicles, params.orders, assignments))
    .filter(p => p.comparable && p.unassigned.length === 0)
    .sort((a, b) => decimal(a.totals.cost).cmp(decimal(b.totals.cost)));
}
