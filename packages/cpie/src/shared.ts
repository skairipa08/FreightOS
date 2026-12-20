import type { Curve, MarketTerms, SharedRates } from '@freightos/contracts';
import { curveConsumption, decimal, money, validSource } from './index';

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
export function allocateCommon(amount: string, weights: Record<string, number>) {
  const cents = decimal(amount).mul(100).round();
  const ids = Object.keys(weights).sort();
  const total = ids.reduce((sum, id) => sum.add(weights[id]), decimal());
  if (cents.isNegative() || ids.some((id) => !Number.isFinite(weights[id]) || weights[id] < 0))
    throw new RangeError('allocation');
  if (total.isZero()) return { shares: {} as Record<string, string>, unallocated: money(cents.div(100)) };
  const parts = ids
    .map((id) => {
      const exact = cents.mul(weights[id]).div(total);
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

// Allocate against the approved plan only. Empty approach and other common
// costs are shared over laden work. Missing geometry never means zero km.
export function allocatePlanCost(
  amount: string,
  jobs: { id: string; weightKg: number }[],
  basis: 'WEIGHT' | 'PLANNED_TONNE_KM' = 'WEIGHT',
  order: readonly string[] = [],
  roads?: Pick<import('@freightos/contracts').RoadReview, 'source' | 'legs' | 'blocked'>,
) {
  const weights = new Map(jobs.map((j) => [j.id, j.weightKg]));
  const unknown = () => allocateCommon(amount, {});
  if (weights.size !== jobs.length || jobs.some((j) => !Number.isFinite(j.weightKg) || j.weightKg <= 0))
    return unknown();
  if (basis === 'WEIGHT') return allocateCommon(amount, Object.fromEntries(weights));
  if (
    !roads ||
    roads.blocked ||
    roads.source !== 'LIVE_PROVIDER' ||
    order.length !== jobs.length * 2 ||
    roads.legs.length !== order.length
  )
    return unknown();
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
    )
      return unknown();
    let payload = 0;
    for (const id of onboard) {
      const kg = weights.get(id)!;
      payload += kg;
      work.set(id, work.get(id)!.add(decimal(kg).mul(l.km)));
    }
    if (!Number.isFinite(l.payloadKg) || Math.abs(payload - l.payloadKg) > 1e-6) return unknown();
    const id = l.stop.slice(1);
    if (!weights.has(id)) return unknown();
    if (l.stop[0] === 'P' && !work.has(id)) {
      onboard.add(id);
      work.set(id, decimal());
    } else if (l.stop[0] !== 'D' || !onboard.delete(id)) return unknown();
  }
  if (onboard.size || work.size !== jobs.length) return unknown();
  return allocateCommon(amount, Object.fromEntries([...work].map(([id, value]) => [id, value.toNumber()])));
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

export type Revenue = { id: string; price: string; currency: string; taxBasis: string; weightKg: number };
export function sharedEconomics(jobs: Revenue[], costs: (string | null)[]) {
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
    allocation: cost ? allocateCommon(money(cost), Object.fromEntries(jobs.map((j) => [j.id, j.weightKg]))) : null,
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
  scope?: { durationMinutes: number | null; payloadKg: number | null },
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
  const economics = sharedEconomics(jobs, [
    fuel.toString(),
    toll.toString(),
    other.toString(),
    rates.fixed,
    rates.service,
  ]);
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
