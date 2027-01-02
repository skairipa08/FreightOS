import DecimalJs from 'decimal.js';
import type { CalculationResult, CostInput, Curve, Exchange, Source } from '@freightos/contracts';

const Decimal = DecimalJs.clone({ precision: 38, rounding: DecimalJs.ROUND_HALF_UP });
export const decimal = (value: string | number | DecimalJs = 0) => {
  const result = new Decimal(value);
  if (!result.isFinite()) throw new CalculationError('INVALID_NUMBER');
  return result;
};
export const money = (value: DecimalJs) => value.toFixed(2);
export const engineVersion = '0.1.0';
type Line = CalculationResult['lines'][number];
type Currency = CalculationResult['currency'];
type Category = Line['category'];
type Evidence = CalculationResult['evidence'];

export const syntheticP02: Curve = {
  energy: 'DIESEL', unit: 'L_100KM', configuration: 'TRACTOR_TRAILER', basis: 'PAYLOAD_KG',
  includesAdBlue: false, includesIdle: false, includesAuxiliary: false,
  source: { label: 'P02 · sentetik araştırma örneği', evidence: 'C' },
  points: ['21', '23.4', '25.8', '28.2', '30.6', '33'].map((consumption, index) => ({ kg: String(index * 5000), consumption })),
};
export const coreCategories: Category[] = ['FUEL', 'ADBLUE', 'TOLL', 'DRIVER', 'MAINT', 'TYRE'];
const fixedCategories = new Set<Category>([
  'TRACTOR_DEPRECIATION', 'TRAILER_DEPRECIATION', 'TRACTOR_LEASE', 'TRAILER_LEASE', 'INTEREST', 'INSURANCE',
  'CASCO', 'TAX', 'INSPECTION', 'PERMITS', 'SOFTWARE', 'OFFICE', 'IDLE_CAPACITY',
]);
const evidenceOrder: Evidence[] = ['A', 'B', 'C', 'U'];
export const isFixed = (category: Category) => fixedCategories.has(category);
export const validSource = (source: Source, day: string) => ['A', 'B', 'C'].includes(source.evidence) && source.label.trim().length > 0
  && (!source.validOn || source.validOn <= day) && (!source.expiresOn || source.expiresOn >= day);

export class CalculationError extends Error {
  constructor(readonly code: string) { super(code); }
}

export function curveConsumption(profile: Curve, weight: string) {
  const w = decimal(weight);
  if (w.isNegative()) throw new CalculationError('INVALID_NUMBER');
  const points = profile.points.map(point => ({ kg: decimal(point.kg), consumption: decimal(point.consumption) }));
  if (points.some((point, index) => point.kg.isNegative() || point.consumption.isNegative()
    || (index > 0 && point.kg.lte(points[index - 1].kg)))) throw new CalculationError('CURVE_POINTS');
  if (w.lt(points[0].kg) || w.gt(points[points.length - 1].kg)) return null;
  const index = points.findIndex(point => point.kg.gte(w));
  const right = points[index];
  if (right.kg.eq(w)) return right.consumption;
  const left = points[index - 1];
  return left.consumption.add(right.consumption.sub(left.consumption).mul(w.sub(left.kg)).div(right.kg.sub(left.kg)));
}

export function convert(value: DecimalJs, from: Currency, to: Currency, day: string, rates: readonly Exchange[]) {
  if (from === to) return { value, exchange: null };
  const exchange = rates.find(rate => rate.from === from && rate.to === to && rate.date === day && validSource(rate.source, day));
  if (!exchange || !decimal(exchange.rate).gt(0)) return null;
  return { value: value.mul(exchange.rate), exchange };
}

export type EngineInput = {
  currency: Currency; date: string; revenue: string; loadedKm: string; emptyKm: string; payloadKg: string;
  driveHours: string; waitHours: string; vehicleDays: string; configuration: Curve['configuration'];
  loadedGrossKg?: string; emptyGrossKg?: string; curve?: Curve; fuelPrice?: string; fuelPriceCurrency?: Currency;
  electricityPrice?:string; chargingEfficiency?:string; auxiliaryKwh?:string;
  fuelSource?: Source; idleLitres?: string; auxiliaryLitres?: string; consumptionMultiplier?: string;
  adBlue?: { ratio: string; price: string; currency: Currency; source: Source };
  commission?: string; commissionSource?: Source; targetMargin?: string; lines: readonly CostInput[];
  exchange: readonly Exchange[]; tollIncludesCrossings: boolean;
  variableOnly?: boolean;
  emptyCurve?: Curve; emptyConfiguration?: Curve['configuration'];
};

function unavailable(category: Category, currency: Currency, reason: string): Line {
  return { category, currency, status: 'MISSING', quantity: null, unit: null, unitPrice: null,
    amount: null, source: null, reason, method: 'unavailable' };
}
const ratio = (numerator: DecimalJs, denominator: DecimalJs) =>
  denominator.isZero() ? null : numerator.div(denominator).toFixed(6);
const optionalMoney = (value: DecimalJs | null) => value === null ? null : money(value);

export function calculateTrip(input: EngineInput): CalculationResult {
  const { currency, date } = input;
  const base = decimal(input.revenue);
  const loaded = decimal(input.loadedKm);
  const empty = decimal(input.emptyKm);
  const distance = loaded.add(empty);
  const days = decimal(input.vehicleDays);
  const commissionRate = input.commission === undefined ? null : decimal(input.commission);
  const target = input.targetMargin === undefined ? null : decimal(input.targetMargin);
  const quantities = [base, loaded, empty, days, decimal(input.payloadKg), decimal(input.driveHours), decimal(input.waitHours),
    decimal(input.idleLitres), decimal(input.auxiliaryLitres), decimal(input.consumptionMultiplier ?? '1')];
  if (quantities.some(value => !value.isFinite() || value.isNegative())) throw new CalculationError('INVALID_NUMBER');
  if (commissionRate?.isNegative() || commissionRate?.gte(1) || target?.isNegative() || target?.gte(1)
    || (commissionRate && target && commissionRate.add(target).gte(1))) throw new CalculationError('INVALID_RATES');
  const categories = input.lines.map(line => line.category);
  const rateKeys = input.exchange.map(rate => [rate.from, rate.to, rate.date].join('/'));
  if (new Set(categories).size !== categories.length || categories.includes('FUEL') || categories.includes('BROKER')
    || new Set(rateKeys).size !== rateKeys.length) throw new CalculationError('DUPLICATE_COST');
  const applied = (category: Category) => input.lines.some(line => line.category === category && line.status !== 'NOT_APPLICABLE');
  if ((applied('TRACTOR_DEPRECIATION') && applied('TRACTOR_LEASE')) || (applied('TRAILER_DEPRECIATION') && applied('TRAILER_LEASE'))
    || (input.tollIncludesCrossings && applied('TOLL') && (applied('BRIDGE_TUNNEL') || applied('FERRY_RAIL')))) {
    throw new CalculationError('DUPLICATE_COST');
  }

  function line(entry: CostInput, method = 'quantity × unit price'): Line {
    if (entry.status === 'NOT_APPLICABLE' || entry.status === 'MISSING') {
      return { ...unavailable(entry.category, currency, entry.reason ?? 'UNSPECIFIED'), status: entry.status };
    }
    const source = entry.source!;
    const originalCurrency = entry.currency!;
    const result = { ...unavailable(entry.category, originalCurrency, 'SOURCE_UNUSABLE'), quantity: entry.quantity!, unit: entry.unit!,
      unitPrice: entry.unitPrice!, source, method };
    if (!validSource(source, date)) return result;
    const converted = convert(decimal(entry.quantity).mul(entry.unitPrice!), originalCurrency, currency, date, input.exchange);
    return converted
      ? { ...result, status: entry.status, amount: money(converted.value), reason: entry.reason ?? null }
      : { ...result, reason: 'FX_MISSING' };
  }

  const rows = input.lines.filter(entry => !input.variableOnly || !isFixed(entry.category)).map(entry => line(entry));
  const profile = input.curve;
  const emptyProfile = input.emptyConfiguration && input.emptyConfiguration !== input.configuration ? input.emptyCurve : profile;
  let litres: DecimalJs | null = null;
  let purchasedKwh:string|undefined;
  let fuelLegs: CalculationResult['fuelLegs'];
  let fuel = unavailable('FUEL', currency, 'CURVE_MISSING');
  if (profile) {
    const appliedProfiles = [profile, ...(empty.gt(0) && emptyProfile ? [emptyProfile] : [])];
    if (appliedProfiles.some(curve => (curve.includesAdBlue && (input.adBlue || applied('ADBLUE')))
      || (curve.includesIdle && !decimal(input.idleLitres).isZero())
      || (curve.includesAuxiliary && (!decimal(input.auxiliaryLitres).isZero() || applied('REEFER_PTO'))))) {
      throw new CalculationError('DUPLICATE_COST');
    }
    if (profile.energy === 'ELECTRIC' && input.electricityPrice !== undefined) {
      if (input.adBlue || applied('ADBLUE') || decimal(input.idleLitres).gt(0) || decimal(input.auxiliaryLitres).gt(0)
        || (profile.includesAuxiliary && decimal(input.auxiliaryKwh).gt(0))) throw new CalculationError('DUPLICATE_COST');
      const efficiency = decimal(input.chargingEfficiency);
      const rate = profile.basis === 'PAYLOAD_KG' ? curveConsumption(profile,input.payloadKg) : null;
      const emptyRate = empty.isZero() ? decimal(0) : emptyProfile === profile ? curveConsumption(profile,'0') : null;
      if (profile.configuration !== input.configuration || profile.unit !== 'KWH_100KM' || !validSource(profile.source,date))
        fuel.reason = 'PROFILE_INCOMPATIBLE';
      else if (!rate || !emptyRate) fuel.reason = 'CURVE_RANGE';
      else if (input.electricityPrice === undefined || !input.fuelSource || !efficiency.gt(0) || !efficiency.lte(1)
        || (!profile.includesAuxiliary && input.auxiliaryKwh === undefined) || decimal(input.auxiliaryKwh).lt(0)
        || !decimal(input.electricityPrice).gt(0)) fuel.reason = 'ENERGY_INPUT_MISSING';
      else {
        purchasedKwh = loaded.mul(rate).add(empty.mul(emptyRate)).div(100).mul(input.consumptionMultiplier ?? 1)
          .add(input.auxiliaryKwh ?? 0).div(efficiency).toFixed(6);
        fuel = line({category:'FUEL',status:'ESTIMATED',quantity:purchasedKwh,unitPrice:input.electricityPrice,
          unit:'kWh',currency,source:input.fuelSource},'battery energy / charging efficiency');
      }
      if (!categories.includes('ADBLUE')) rows.push({...unavailable('ADBLUE',currency,'BATTERY_ELECTRIC'),status:'NOT_APPLICABLE'});
    } else if (profile.energy !== 'DIESEL' || profile.unit !== 'L_100KM' || profile.configuration !== input.configuration) {
      fuel.reason = 'PROFILE_INCOMPATIBLE';
    } else if (empty.gt(0) && (!emptyProfile || emptyProfile.energy !== 'DIESEL' || emptyProfile.unit !== 'L_100KM'
      || emptyProfile.configuration !== (input.emptyConfiguration ?? input.configuration))) {
      fuel.reason = 'EMPTY_PROFILE_MISSING';
    } else if (!validSource(profile.source, date) || (empty.gt(0) && !validSource(emptyProfile!.source, date))) {
      fuel.reason = 'SOURCE_UNUSABLE';
    } else {
      const loadWeight = profile.basis === 'PAYLOAD_KG' ? input.payloadKg : input.loadedGrossKg;
      const emptyWeight = emptyProfile?.basis === 'PAYLOAD_KG' ? '0' : input.emptyGrossKg;
      const loadedRate = loaded.isZero() ? decimal(0) : loadWeight === undefined ? null : curveConsumption(profile, loadWeight);
      const emptyRate = empty.isZero() ? decimal(0) : emptyWeight === undefined ? null : curveConsumption(emptyProfile!, emptyWeight);
      if (loadedRate && emptyRate) {
        const quantity = (distance: DecimalJs, rate: DecimalJs) =>
          distance.mul(rate).div(100).mul(input.consumptionMultiplier ?? '1');
        const loadedLitres = quantity(loaded, loadedRate);
        const emptyLitres = quantity(empty, emptyRate);
        litres = loadedLitres.add(emptyLitres).add(input.idleLitres ?? '0').add(input.auxiliaryLitres ?? '0');
        fuelLegs = ([['LOADED', loadedLitres], ['EMPTY', emptyLitres]] as const).map(([stage, value]) => {
          const converted = input.fuelPrice !== undefined && input.fuelSource && validSource(input.fuelSource, date)
            ? convert(value.mul(input.fuelPrice), input.fuelPriceCurrency ?? currency, currency, date, input.exchange) : null;
          return { stage, litres: value.toFixed(6), cost: converted ? money(converted.value) : null };
        });
        fuel = input.fuelPrice === undefined || !input.fuelSource ? { ...fuel, reason: 'FUEL_PRICE_MISSING', quantity: litres.toFixed(6), unit: 'L' }
          : line({ category: 'FUEL', status: 'ESTIMATED', quantity: litres.toFixed(6), unitPrice: input.fuelPrice,
            unit: 'L', currency: input.fuelPriceCurrency ?? currency, source: input.fuelSource }, 'distance × interpolated consumption / 100 + idle + auxiliary');
      } else fuel.reason = 'CURVE_RANGE';
    }
  }
  rows.unshift(fuel);
  if (profile?.energy !== 'ELECTRIC' && profile?.includesAdBlue && (empty.isZero() || emptyProfile?.includesAdBlue) && !categories.includes('ADBLUE')) rows.push({
    ...unavailable('ADBLUE', currency, 'INCLUDED_IN_PROFILE'), status: 'NOT_APPLICABLE',
  });
  if (input.adBlue) {
    if (applied('ADBLUE')) throw new CalculationError('DUPLICATE_COST');
    const generated = litres === null ? unavailable('ADBLUE', currency, 'FUEL_QUANTITY_MISSING')
      : line({ category: 'ADBLUE', status: 'ESTIMATED', quantity: litres.mul(input.adBlue.ratio).toFixed(6),
        unit: 'L', unitPrice: input.adBlue.price, currency: input.adBlue.currency, source: input.adBlue.source });
    const index = rows.findIndex(row => row.category === 'ADBLUE');
    if (index < 0) rows.push(generated);
    else rows[index] = generated;
  }
  for (const category of coreCategories) {
    if (!rows.some(row => row.category === category)) rows.push(unavailable(category, currency, 'INPUT_MISSING'));
  }
  if (!input.variableOnly && !rows.some(row => isFixed(row.category))) rows.push(unavailable('OFFICE', currency, 'FIXED_POLICY_MISSING'));
  const commission = commissionRate ? base.mul(commissionRate).toDecimalPlaces(2) : null;
  rows.push(commission === null ? unavailable('BROKER', currency, 'COMMISSION_MISSING') : {
    category: 'BROKER', status: 'ESTIMATED', amount: money(commission), quantity: base.toFixed(2),
    unit: currency, unitPrice: commissionRate!.toFixed(6), currency, source: input.commissionSource ?? null,
    reason: null, method: 'revenue × commission rate',
  });
  const knownCost = rows.reduce((sum, row) => row.amount === null ? sum : sum.add(row.amount), decimal(0));
  const complete = !input.variableOnly && rows.every(row => row.status !== 'MISSING');
  const total = complete ? knownCost : null;
  const profit = total === null ? null : base.sub(total);
  const nonCommission = complete && commission !== null ? knownCost.sub(commission) : null;
  const breakEven = nonCommission && commissionRate ? nonCommission.div(decimal(1).sub(commissionRate)) : null;
  const targetRevenue = nonCommission && commissionRate && target
    ? nonCommission.div(decimal(1).sub(commissionRate).sub(target)) : null;
  const contribution = profit?.add(rows.reduce((sum, row) => isFixed(row.category) && row.amount !== null ? sum.add(row.amount) : sum, decimal(0))) ?? null;
  const margin = profit === null ? null : ratio(profit, base);
  const explanations = [
    ...(margin !== null && target && decimal(margin).lt(target) ? ['BELOW_TARGET'] : []),
    ...(targetRevenue?.gt(base) ? ['QUOTE_BELOW_TARGET'] : []),
    ...(fuel.amount !== null && rows.every(row => row.amount === null || decimal(fuel.amount!).gte(row.amount)) ? ['FUEL_LARGEST'] : []),
    ...(!distance.isZero() && empty.div(distance).gte('0.25') ? ['HIGH_EMPTY_KM'] : []),
    ...(rows.some(row => row.category === 'TOLL' && row.status === 'MISSING') ? ['TOLL_MISSING'] : []),
    ...(profile?.source.evidence === 'C' ? ['LOW_CONFIDENCE_CURVE'] : []),
    ...(input.fuelPrice && decimal(input.fuelPrice).gt(5) && (input.fuelPriceCurrency ?? currency) === 'EUR' ? ['FUEL_PRICE_REVIEW'] : []),
    ...(litres && distance.gt(0) && litres.mul(100).div(distance).gt(60) ? ['CONSUMPTION_REVIEW'] : []),
    ...(distance.gt(5000) ? ['DISTANCE_REVIEW'] : []),
    ...(!complete ? ['INCOMPLETE'] : []),
  ];
  const evidence = [profile?.source.evidence, ...(empty.gt(0) ? [emptyProfile?.source.evidence] : []), ...rows.map(row => row.source?.evidence),
    ...input.exchange.map(rate => rate.source.evidence)].reduce<Evidence>((worst, item) =>
    item && evidenceOrder.indexOf(item) > evidenceOrder.indexOf(worst) ? item : worst, complete ? 'A' : 'U');
  return {
    engineVersion, currency, purchasedKwh, distanceKm: distance.toString(), emptyRatio: ratio(empty, distance), fuelLitres: litres?.toFixed(6) ?? null,
    revenue: money(base), commission: optionalMoney(commission), knownCost: money(knownCost), totalCost: optionalMoney(total),
    profit: optionalMoney(profit), margin, breakEven: optionalMoney(breakEven), targetRevenue: optionalMoney(targetRevenue),
    costPerKm: total && !distance.isZero() ? money(total.div(distance)) : null,
    profitPerKm: profit && !distance.isZero() ? money(profit.div(distance)) : null,
    profitPerDay: profit && !days.isZero() ? money(profit.div(days)) : null,
    contribution: optionalMoney(contribution), marginGap: margin !== null && target ? decimal(margin).sub(target).toFixed(6) : null,
    lines: rows, evidence, explanations, fuelLegs, coverage: input.variableOnly ? 'VARIABLE' : complete ? 'FULL' : 'PARTIAL',
  };
}

export function auditTripMetrics(input: {
  plannedPickup: Date; plannedDelivery: Date; startedAt: Date | null; deliveredAt: Date | null;
  startKm: number | null; endKm: number | null;
}) {
  const warnings: string[] = [];
  if (!input.startedAt || !input.deliveredAt) warnings.push('ACTUAL_TIME_MISSING');
  if (input.startKm === null || input.endKm === null) warnings.push('ACTUAL_DISTANCE_MISSING');
  const hours = input.startedAt && input.deliveredAt ? (input.deliveredAt.getTime() - input.startedAt.getTime()) / 3600000 : null;
  const km = input.startKm !== null && input.endKm !== null ? input.endKm - input.startKm : null;
  if (hours !== null && hours <= 0) warnings.push('ACTUAL_TIME_INVALID');
  if (km !== null && km < 0) warnings.push('ACTUAL_DISTANCE_INVALID');
  if (hours !== null && hours > 0 && km !== null && km / hours > 120) warnings.push('PLAUSIBILITY_REVIEW');
  if (input.startedAt && input.startedAt < input.plannedPickup) warnings.push('EARLY_START');
  if (input.deliveredAt && input.deliveredAt < input.plannedDelivery) warnings.push('EARLY_DELIVERY');
  const usableKm = warnings.some(warning => ['ACTUAL_TIME_INVALID', 'ACTUAL_TIME_MISSING', 'PLAUSIBILITY_REVIEW', 'ACTUAL_DISTANCE_INVALID'].includes(warning))
    ? null : km;
  return { warnings, hours, km: usableKm };
}

export * from './shared';
export * from './re07-intelligence';
export * from './decision-intelligence';
