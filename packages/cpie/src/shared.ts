import type {
  Curve,
  MarketTerms,
  PartialLoadProfitability,
  RoadReview,
  SharedRates,
} from '@freightos/contracts';
import { curveConsumption, decimal, money, validSource } from './index';

export type ConsolidationAllocationBasis =
  | 'WEIGHT'
  | 'VOLUME_M3'
  | 'PALLETS'
  | 'LDM'
  | 'PLANNED_TONNE_KM'
  | 'PLANNED_LDM_KM';

export type AllocationJobInput = {
  id: string;
  weightKg: number;
  volumeM3?: number | null;
  pallets?: number | null;
  loadingMetres?: number | null;
  shipment?: { loadingMetres?: number | null } | null;
};

export function shipmentPrice(terms: MarketTerms) {
  const quote = terms.shipment?.quote;
  if (!quote) return terms.price;
  const quantity = {
    SHIPMENT: 1,
    KG: terms.weightKg,
    PALLET: terms.pallets,
    M3: terms.volumeM3,
    LDM: terms.shipment?.loadingMetres,
  }[quote.basis];
  if (!quantity) return null;
  const value = decimal(quote.rate).mul(quantity);
  return money(value.lt(quote.minimum ?? 0) ? decimal(quote.minimum) : value);
}

// Largest remainders in minor units. Never discard orphaned common charges.
export function allocateCommon(amount: string, weights: Record<string, number | string>) {
  const cents = decimal(amount).mul(100).round();
  const ids = Object.keys(weights).sort();
  const parsed = ids.map((id) => ({ id, weight: decimal(weights[id]) }));
  const total = parsed.reduce((sum, item) => sum.add(item.weight), decimal());
  if (cents.isNegative() || parsed.some((item) => item.weight.isNegative())) {
    throw new RangeError('allocation');
  }
  if (total.isZero()) return { shares: {} as Record<string, string>, unallocated: money(cents.div(100)) };
  const parts = parsed
    .map(({ id, weight }) => {
      const exact = cents.mul(weight).div(total);
      return { id, base: exact.floor(), remainder: exact.mod(1) };
    })
    .sort((a, b) => b.remainder.cmp(a.remainder));
  const extra = parts.reduce((sum, p) => sum.sub(p.base), cents).toNumber();
  const shares: Record<string, string> = {};
  parts.forEach((p, i) => {
    shares[p.id] = money(p.base.add(i < extra ? 1 : 0).div(100));
  });
  return { shares, unallocated: '0.00' };
}

function resolveStaticDimension(
  job: AllocationJobInput,
  basis: 'WEIGHT' | 'VOLUME_M3' | 'PALLETS' | 'LDM',
): number | null {
  const raw =
    basis === 'WEIGHT'
      ? job.weightKg
      : basis === 'VOLUME_M3'
        ? job.volumeM3
        : basis === 'PALLETS'
          ? job.pallets
          : (job.loadingMetres ?? job.shipment?.loadingMetres);
  if (raw === null || raw === undefined || !Number.isFinite(raw) || raw <= 0) return null;
  return raw;
}

// Allocate against the approved plan only. Empty approach and other common
// costs are shared over laden work. Missing geometry never means zero km.
export function allocatePlanCost(
  amount: string,
  jobs: AllocationJobInput[],
  basis: ConsolidationAllocationBasis = 'WEIGHT',
  order: readonly string[] = [],
  roads?: Pick<RoadReview, 'source' | 'legs' | 'blocked'>,
): { shares: Record<string, string>; unallocated: string; reason?: 'BASIS_DIMENSION_MISSING' | 'ROADS_UNAVAILABLE' } {
  const unknown = (reason: 'BASIS_DIMENSION_MISSING' | 'ROADS_UNAVAILABLE') => ({
    ...allocateCommon(amount, {}),
    reason,
  });

  if (new Set(jobs.map((j) => j.id)).size !== jobs.length) {
    return unknown('BASIS_DIMENSION_MISSING');
  }

  if (basis === 'WEIGHT' || basis === 'VOLUME_M3' || basis === 'PALLETS' || basis === 'LDM') {
    const dimMap = new Map<string, number>();
    for (const j of jobs) {
      const value = resolveStaticDimension(j, basis);
      if (value === null) return unknown('BASIS_DIMENSION_MISSING');
      dimMap.set(j.id, value);
    }
    return allocateCommon(amount, Object.fromEntries(dimMap));
  }

  const weights = new Map<string, number>();
  const metricById = new Map<string, number>();
  for (const j of jobs) {
    if (!Number.isFinite(j.weightKg) || j.weightKg <= 0) return unknown('BASIS_DIMENSION_MISSING');
    weights.set(j.id, j.weightKg);
    if (basis === 'PLANNED_LDM_KM') {
      const ldm = resolveStaticDimension(j, 'LDM');
      if (ldm === null) return unknown('BASIS_DIMENSION_MISSING');
      metricById.set(j.id, ldm);
    } else {
      metricById.set(j.id, j.weightKg);
    }
  }

  if (
    !roads ||
    roads.blocked ||
    roads.source !== 'LIVE_PROVIDER' ||
    order.length !== jobs.length * 2 ||
    roads.legs.length !== order.length
  ) {
    return unknown('ROADS_UNAVAILABLE');
  }

  const onboard = new Set<string>();
  const work = new Map<string, ReturnType<typeof decimal>>();
  for (const [i, l] of roads.legs.entries()) {
    if (
      l.stop !== order[i] ||
      l.status !== 'VERIFIED_TRUCK_ROUTE' ||
      !l.provider ||
      l.km === null ||
      !Number.isFinite(l.km) ||
      l.km < 0
    ) {
      return unknown('ROADS_UNAVAILABLE');
    }
    let payload = 0;
    for (const id of onboard) {
      payload += weights.get(id)!;
      const metric = metricById.get(id)!;
      work.set(id, work.get(id)!.add(decimal(metric).mul(l.km)));
    }
    if (!Number.isFinite(l.payloadKg) || Math.abs(payload - l.payloadKg) > 1e-6) {
      return unknown('ROADS_UNAVAILABLE');
    }
    const id = l.stop.slice(1);
    if (!metricById.has(id)) return unknown('ROADS_UNAVAILABLE');
    if (l.stop[0] === 'P' && !work.has(id)) {
      onboard.add(id);
      work.set(id, decimal());
    } else if (l.stop[0] !== 'D' || !onboard.delete(id)) {
      return unknown('ROADS_UNAVAILABLE');
    }
  }
  if (onboard.size || work.size !== jobs.length) return unknown('ROADS_UNAVAILABLE');
  return allocateCommon(
    amount,
    Object.fromEntries([...work].map(([id, value]) => [id, value.toString()])),
  );
}

// Assign a posted cost once, then share only the remaining balance.
export function allocatePostedCosts(
  total: string,
  costs: { id: string; amount: string; bookingId?: string }[],
  ...scope: Parameters<typeof allocatePlanCost> extends [string, ...infer T] ? T : never
) {
  const direct = new Map<string, ReturnType<typeof decimal>>();
  const seen = new Set<string>();
  let common = decimal();
  for (const cost of costs) {
    const value = decimal(cost.amount);
    if (seen.has(cost.id) || value.lt(0) || !value.eq(value.toDecimalPlaces(2)))
      throw new RangeError('allocation');
    seen.add(cost.id);
    if (!cost.bookingId) {
      common = common.add(value);
      continue;
    }
    if (!scope[0].some((j) => j.id === cost.bookingId)) throw new RangeError('booking');
    direct.set(cost.bookingId, (direct.get(cost.bookingId) ?? decimal()).add(value));
  }
  if (![...direct.values()].reduce((a, b) => a.add(b), common).eq(total)) throw new RangeError('balance');
  const allocation = allocatePlanCost(money(common), ...scope);
  for (const [id, value] of direct) allocation.shares[id] = money(value.add(allocation.shares[id] ?? '0'));
  return { common: money(common), ...allocation };
}

export interface EnergyTerms {
  curve: Curve;
  day: string;
  unitPrice: string;
  priceUnit: 'L' | 'KWH';
  efficiency?: number;
  auxiliary: string;
  configuration: Curve['configuration'];
}
export function energyForLeg(profile: EnergyTerms, kg: number, distanceKm: number | null) {
  const { curve, efficiency, priceUnit } = profile;
  if (
    distanceKm === null ||
    !Number.isFinite(distanceKm) ||
    distanceKm < 0 ||
    kg < 0 ||
    !validSource(curve.source, profile.day) ||
    curve.basis !== 'PAYLOAD_KG' ||
    curve.configuration !== profile.configuration ||
    decimal(profile.unitPrice).lte(0) ||
    decimal(profile.auxiliary).lt(0)
  )
    return null;
  const electric = curve.energy === 'ELECTRIC' && curve.unit === 'KWH_100KM' && priceUnit === 'KWH';
  if (
    electric
      ? !efficiency || efficiency > 1 || efficiency <= 0
      : !(curve.energy === 'DIESEL' && curve.unit === 'L_100KM' && priceUnit === 'L')
  )
    return null;
  const rate = curveConsumption(curve, String(kg));
  if (!rate) return null;
  const traction = rate.mul(distanceKm).div(100);
  const purchased = traction.add(curve.includesAuxiliary ? 0 : profile.auxiliary).div(electric ? efficiency! : 1);
  return {
    traction: traction.toString(),
    purchased: purchased.toString(),
    unit: priceUnit,
    cost: purchased.mul(profile.unitPrice).toString(),
    evidence: curve.source.evidence,
  };
}

export type Revenue = AllocationJobInput & {
  price: string;
  currency: string;
  taxBasis: string;
};

export function sharedEconomics(
  jobs: Revenue[],
  costs: (string | null)[],
  allocationBasis: 'WEIGHT' | 'VOLUME_M3' | 'PALLETS' | 'LDM' = 'WEIGHT',
) {
  const comparable =
    jobs.length > 0 &&
    jobs.every((j) => j.currency === jobs[0].currency && j.taxBasis === jobs[0].taxBasis) &&
    new Set(jobs.map((j) => j.id)).size === jobs.length;
  const revenue = comparable ? jobs.reduce((n, j) => n.add(j.price), decimal()) : null;
  const cost =
    comparable && costs.length && costs.every((v) => v !== null)
      ? costs.reduce((n, v) => n.add(v!), decimal())
      : null;
  return {
    currency: comparable ? jobs[0].currency : null,
    revenue: revenue ? money(revenue) : null,
    cost: cost ? money(cost) : null,
    profit: cost && revenue ? money(revenue.sub(cost)) : null,
    allocation: cost ? allocatePlanCost(money(cost), jobs, allocationBasis) : null,
  };
}

export type MultiStopPartialLoadInput = AllocationJobInput & {
  revenue: string;
  currency: string;
  taxBasis: string;
  directCost?: string | null;
};

export function allocateMultiStopPartialLoads(params: {
  jobs: MultiStopPartialLoadInput[];
  commonCost: string;
  basis?: ConsolidationAllocationBasis;
  order?: readonly string[];
  roads?: Pick<RoadReview, 'source' | 'legs' | 'blocked'>;
  commissionRate?: string;
}) {
  const { jobs, commonCost, basis = 'WEIGHT', order = [], roads, commissionRate } = params;
  const comparable =
    jobs.length > 0 &&
    jobs.every((j) => j.currency === jobs[0].currency && j.taxBasis === jobs[0].taxBasis) &&
    new Set(jobs.map((j) => j.id)).size === jobs.length;

  const commonDec = decimal(commonCost);
  if (commonDec.isNegative()) throw new RangeError('allocation');

  if (!comparable) {
    return {
      comparable: false as const,
      currency: null,
      basis,
      totalRevenue: null,
      totalDirectCost: null,
      totalCommonCost: money(commonDec),
      totalCost: null,
      unallocated: money(commonDec),
      allocationReason: 'INCOMPARABLE_JOBS' as const,
      loads: [] as PartialLoadProfitability[],
      isHypothetical: true as const,
      realizedSavingsAllowed: false as const,
    };
  }

  const commRate = commissionRate !== undefined ? decimal(commissionRate) : decimal(0);
  if (commRate.isNegative() || commRate.gte(1)) throw new RangeError('commission');
  const denom = decimal(1).sub(commRate);

  const hasMissingDirect = jobs.some((j) => j.directCost === null);
  const directMap = new Map<string, ReturnType<typeof decimal>>();
  let totalDirect = decimal(0);
  for (const job of jobs) {
    const d = decimal(job.directCost ?? '0');
    if (d.isNegative()) throw new RangeError('allocation');
    directMap.set(job.id, d);
    totalDirect = totalDirect.add(d);
  }

  const allocation = allocatePlanCost(money(commonDec), jobs, basis, order, roads);
  const allocationComplete = !allocation.reason;

  const totalRevenueDec = jobs.reduce((sum, j) => sum.add(j.revenue), decimal(0));
  const totalCostDec = commonDec.add(totalDirect);

  const loads: PartialLoadProfitability[] = jobs.map((job) => {
    const revDec = decimal(job.revenue);
    const directDec = directMap.get(job.id)!;
    const commonShare = allocationComplete ? (allocation.shares[job.id] ?? null) : null;
    const totalAllocated =
      !hasMissingDirect && commonShare !== null ? directDec.add(commonShare) : null;
    const allocatedProfit = totalAllocated !== null ? revDec.sub(totalAllocated) : null;
    const allocatedMargin =
      allocatedProfit !== null && revDec.gt(0) ? allocatedProfit.div(revDec).toFixed(6) : null;

    return {
      jobId: job.id,
      revenue: money(revDec),
      directCost: job.directCost === null ? '0.00' : money(directDec),
      allocatedCommonCost: commonShare,
      totalAllocatedCost: totalAllocated ? money(totalAllocated) : null,
      allocatedProfit: allocatedProfit ? money(allocatedProfit) : null,
      allocatedMargin,
      marginalAcceptanceFloor: money(directDec.div(denom)),
      fullAllocatedBreakEvenRate: totalAllocated ? money(totalAllocated.div(denom)) : null,
    };
  });

  return {
    comparable: true as const,
    currency: jobs[0].currency,
    basis,
    totalRevenue: money(totalRevenueDec),
    totalDirectCost: hasMissingDirect ? null : money(totalDirect),
    totalCommonCost: money(commonDec),
    totalCost: hasMissingDirect ? null : money(totalCostDec),
    unallocated: allocation.unallocated,
    allocationReason: allocation.reason ?? null,
    loads,
    isHypothetical: true as const,
    realizedSavingsAllowed: false as const,
  };
}

// Trip-level commercial scenario. Price only complete, tax-compatible road legs.
export function costManifest(
  jobs: Revenue[],
  rates: SharedRates,
  curve: Curve,
  legs: {
    payloadKg: number;
    km: number | null;
    toll: string | null;
    day: string;
  }[],
  scope?: {
    durationMinutes: number | null;
    payloadKg: number | null;
    allocationBasis?: 'WEIGHT' | 'VOLUME_M3' | 'PALLETS' | 'LDM';
  },
) {
  if (!legs.length || jobs.some((j) => j.currency !== rates.currency || j.taxBasis !== rates.taxBasis))
    return null;
  if (curve.includesAuxiliary && !decimal(rates.auxiliaryPer100Km).isZero()) return null;
  const energy = [];
  let fuel = decimal(),
    toll = decimal(),
    distance = decimal(),
    empty = decimal();
  for (const l of legs) {
    if (l.km === null || l.toll === null || decimal(l.toll).lt(0)) return null;
    const leg = energyForLeg(
      {
        ...rates,
        curve,
        configuration: curve.configuration,
        day: l.day,
        auxiliary: decimal(rates.auxiliaryPer100Km).mul(l.km).div(100).toString(),
      },
      l.payloadKg,
      l.km,
    );
    if (!leg) return null;
    fuel = fuel.add(leg.cost);
    toll = toll.add(l.toll);
    distance = distance.add(l.km);
    if (!l.payloadKg) empty = empty.add(l.km);
    energy.push(leg);
  }
  const other = distance.mul(rates.otherPerKm);
  const economics = sharedEconomics(
    jobs,
    [fuel.toString(), toll.toString(), other.toString(), rates.fixed, rates.service],
    scope?.allocationBasis ?? 'WEIGHT',
  );
  if (economics.profit === null || !economics.allocation) return null;
  const profit = decimal(economics.profit);
  const shippedKg = jobs.reduce((total, j) => total.add(j.weightKg), decimal());
  const capacity = scope?.payloadKg;
  const minutes = scope?.durationMinutes;
  const kgKm = legs.reduce((total, l) => total.add(decimal(l.payloadKg).mul(l.km!)), decimal());
  return {
    ...economics,
    estimate: {
      curve: curve.source.label,
      evidence: curve.source.evidence,
      km: distance.toNumber(),
      emptyKm: empty.toNumber(),
      breakEven: economics.cost,
      profitPerDay: minutes && minutes > 0 ? money(profit.mul(1440).div(minutes)) : null,
      costPerTonne: shippedKg.gt(0) ? money(decimal(economics.cost!).mul(1000).div(shippedKg)) : null,
      utilisation:
        capacity && capacity > 0 && distance.gt(0) && legs.every((l) => l.payloadKg <= capacity)
          ? money(kgKm.mul(100).div(distance.mul(capacity)))
          : null,
      perKm: distance.gt(0) ? money(profit.div(distance)) : null,
      margin: decimal(economics.revenue!).gt(0) ? money(profit.mul(100).div(economics.revenue!)) : null,
      fuel: money(fuel),
      other: money(other),
      toll: money(toll),
      shares: economics.allocation.shares,
      unallocated: economics.allocation.unallocated,
      allocationFailureReason: economics.allocation.reason ?? null,
      legs: energy,
    },
  };
}

// Remaining whole legs in the reviewed scenario. This is not live odometry or actual spend.
// The first leg must start at the most recently completed stop with the current payload.
export function remainingScenario(
  legs: { km: number | null; minutes: number | null; payloadKg: number; toll: string | null; status: string }[],
  state: { next: number; actualKg: number; interrupted: boolean; scheduleChanged: boolean },
  cost?: { energy: { cost: string }[]; otherPerKm: string },
) {
  if (state.interrupted || state.scheduleChanged || state.next < 0 || state.next >= legs.length) return null;
  const remaining = legs.slice(state.next);
  if (
    Math.abs(remaining[0].payloadKg - state.actualKg) > 1e-6 ||
    remaining.some(
      (l) => l.status !== 'VERIFIED_TRUCK_ROUTE' || l.km == null || l.km < 0 || l.minutes == null || l.minutes < 0,
    )
  )
    return null;
  const distance = remaining.reduce((sum, l) => sum.add(l.km!), decimal());
  const minutes = remaining.reduce((sum, l) => sum + l.minutes!, 0);
  const variable =
    cost && cost.energy.length === legs.length && remaining.every((l) => l.toll !== null)
      ? remaining.reduce(
          (sum, l, i) => sum.add(cost.energy[state.next + i].cost).add(l.toll!),
          distance.mul(cost.otherPerKm),
        )
      : null;
  return { km: distance.toNumber(), minutes, variable: variable ? money(variable) : null };
}
