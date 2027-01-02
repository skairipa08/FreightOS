import type {
  BreakEvenThresholds,
  CalculationResult,
  CostBehaviorSummary,
  DecisionIntelligenceSummary,
  Exchange,
  ExplainableRecommendation,
  MissingInputResolution,
  NegotiationThresholds,
  RiskAdjustedProfitability,
  ScenarioAssumption,
  SensitivityAnalysis,
  SensitivityDriver,
  SupportingFact,
} from '@freightos/contracts';
import DecimalJs from 'decimal.js';
import { calculateTrip, convert, curveConsumption, decimal, money, validSource, type EngineInput } from './index';

export const decisionIntelligenceVersion = '0.2.0' as const;

type Line = CalculationResult['lines'][number];
type Category = Line['category'];
type Currency = CalculationResult['currency'];
type Evidence = CalculationResult['evidence'];
type Bucket = 'FIXED_PERIOD' | 'SEMI_FIXED_TRIP' | 'INCREMENTAL_VARIABLE' | 'COMMISSION';

const FIXED_PERIOD_ALWAYS = new Set<Category>([
  'TRACTOR_DEPRECIATION',
  'TRAILER_DEPRECIATION',
  'TRACTOR_LEASE',
  'TRAILER_LEASE',
  'INTEREST',
  'INSURANCE',
  'CASCO',
  'TAX',
  'INSPECTION',
  'PERMITS',
  'SOFTWARE',
  'OFFICE',
  'IDLE_CAPACITY',
]);

const INCREMENTAL_ALWAYS = new Set<Category>([
  'FUEL',
  'ADBLUE',
  'MAINT',
  'TYRE',
  'REEFER_PTO',
]);

const SEMI_FIXED_ALWAYS = new Set<Category>([
  'BRIDGE_TUNNEL',
  'FERRY_RAIL',
  'HANDLING',
  'CUSTOMS',
  'PARK',
  'BANK_FX',
  'RISK',
]);

function normalizeUnit(unit: string | null | undefined): string {
  return (unit ?? '').trim().toLowerCase();
}

function isHourlyUnit(unit: string | null | undefined): boolean {
  const u = normalizeUnit(unit);
  return u === 'h' || u === 'hr' || u === 'hrs' || u === 'hour' || u === 'hours';
}

function isDailyUnit(unit: string | null | undefined): boolean {
  const u = normalizeUnit(unit);
  return u === 'day' || u === 'days';
}

function isKmUnit(unit: string | null | undefined): boolean {
  const u = normalizeUnit(unit);
  return u === 'km' || u === 'kms';
}

export function resolveLineBucket(
  category: Category,
  unit: string | null | undefined,
  driverUnitHint?: string | null,
): Bucket {
  if (category === 'BROKER') return 'COMMISSION';
  if (FIXED_PERIOD_ALWAYS.has(category)) return 'FIXED_PERIOD';
  if (INCREMENTAL_ALWAYS.has(category)) return 'INCREMENTAL_VARIABLE';
  if (SEMI_FIXED_ALWAYS.has(category)) return 'SEMI_FIXED_TRIP';

  if (category === 'TOLL') {
    return isKmUnit(unit) ? 'INCREMENTAL_VARIABLE' : 'SEMI_FIXED_TRIP';
  }
  if (category === 'WAIT') {
    return isHourlyUnit(unit) ? 'INCREMENTAL_VARIABLE' : 'SEMI_FIXED_TRIP';
  }
  if (category === 'ALLOWANCE') {
    return isDailyUnit(unit) ? 'FIXED_PERIOD' : 'SEMI_FIXED_TRIP';
  }
  if (category === 'DRIVER') {
    if (isDailyUnit(unit)) return 'FIXED_PERIOD';
    if (isHourlyUnit(unit)) return 'INCREMENTAL_VARIABLE';
    if (!unit && driverUnitHint) {
      if (isDailyUnit(driverUnitHint)) return 'FIXED_PERIOD';
      if (isHourlyUnit(driverUnitHint)) return 'INCREMENTAL_VARIABLE';
    }
    if (normalizeUnit(unit) === 'trip') return 'SEMI_FIXED_TRIP';
    return 'INCREMENTAL_VARIABLE';
  }
  return 'SEMI_FIXED_TRIP';
}

export type CostBehaviorLineInput = Pick<Line, 'category' | 'status' | 'unit' | 'amount'>;

export function classifyCostBehavior(
  lines: readonly CostBehaviorLineInput[],
  context?: { variableOnly?: boolean; driverUnitHint?: string | null },
): CostBehaviorSummary {
  let fixedSum = decimal(0);
  let semiFixedSum = decimal(0);
  let incrementalSum = decimal(0);
  let commissionSum = decimal(0);

  const missingFixed: string[] = [];
  const missingSemiFixed: string[] = [];
  const missingIncremental: string[] = [];
  let missingCommission = false;

  let hasHourlyDriver = false;
  let hasFixedDriver = false;
  let hasMissingDriver = false;

  for (const row of lines) {
    if (row.status === 'NOT_APPLICABLE') continue;
    const bucket = resolveLineBucket(row.category, row.unit, context?.driverUnitHint);

    if (row.category === 'DRIVER') {
      if (row.status === 'MISSING' || row.amount === null) {
        hasMissingDriver = true;
      } else if (isHourlyUnit(row.unit)) {
        hasHourlyDriver = true;
      } else {
        hasFixedDriver = true;
      }
    }

    if (row.status === 'MISSING' || row.amount === null) {
      if (bucket === 'FIXED_PERIOD') missingFixed.push(row.category);
      else if (bucket === 'SEMI_FIXED_TRIP') missingSemiFixed.push(row.category);
      else if (bucket === 'INCREMENTAL_VARIABLE') missingIncremental.push(row.category);
      else missingCommission = true;
      continue;
    }

    const amt = decimal(row.amount);
    if (bucket === 'FIXED_PERIOD') fixedSum = fixedSum.add(amt);
    else if (bucket === 'SEMI_FIXED_TRIP') semiFixedSum = semiFixedSum.add(amt);
    else if (bucket === 'INCREMENTAL_VARIABLE') incrementalSum = incrementalSum.add(amt);
    else commissionSum = commissionSum.add(amt);
  }

  let driverClassification: CostBehaviorSummary['driverClassification'] = 'UNAVAILABLE';
  if (!hasMissingDriver) {
    if (hasHourlyDriver && hasFixedDriver) driverClassification = 'MIXED';
    else if (hasHourlyDriver) driverClassification = 'INCREMENTAL_HOURLY';
    else if (hasFixedDriver) driverClassification = 'FIXED_DAY_OR_SALARY';
  }

  const fixedPeriodTotal = context?.variableOnly || missingFixed.length > 0 ? null : money(fixedSum);
  const semiFixedTripTotal = missingSemiFixed.length > 0 ? null : money(semiFixedSum);
  const incrementalVariableTotal = missingIncremental.length > 0 ? null : money(incrementalSum);
  const commissionTotal = missingCommission ? null : money(commissionSum);

  return {
    fixedPeriodTotal,
    semiFixedTripTotal,
    incrementalVariableTotal,
    commissionTotal,
    driverClassification,
    missingCategoriesByBucket: {
      fixedPeriod: missingFixed,
      semiFixedTrip: missingSemiFixed,
      incrementalVariable: missingIncremental,
    },
    isHypothetical: true,
  };
}

export function computeNegotiationThresholds(params: {
  costBehavior: CostBehaviorSummary;
  commission?: string;
  targetMargin?: string;
  offeredRevenue?: string | null;
}): NegotiationThresholds {
  const { costBehavior, commission, targetMargin, offeredRevenue } = params;
  const offeredDec = offeredRevenue !== undefined && offeredRevenue !== null ? decimal(offeredRevenue) : null;
  const offeredRate = offeredDec !== null ? money(offeredDec) : null;

  if (commission === undefined) {
    return {
      incrementalFloorRate: null,
      fullCostBreakEvenRate: null,
      targetMarginRate: null,
      offeredRate,
      offerGapToBreakEven: null,
      offerGapToTarget: null,
      offerGapToIncrementalFloor: null,
      band: 'UNAVAILABLE',
      reason: 'MISSING_COMMISSION',
      isHypothetical: true,
      realizedSavingsAllowed: false,
    };
  }

  const c = decimal(commission);
  const m = targetMargin !== undefined ? decimal(targetMargin) : null;
  if (c.isNegative() || c.gte(1)) {
    return {
      incrementalFloorRate: null,
      fullCostBreakEvenRate: null,
      targetMarginRate: null,
      offeredRate,
      offerGapToBreakEven: null,
      offerGapToTarget: null,
      offerGapToIncrementalFloor: null,
      band: 'UNAVAILABLE',
      reason: 'INVALID_COMMISSION_RATE',
      isHypothetical: true,
      realizedSavingsAllowed: false,
    };
  }

  const denomBreakEven = decimal(1).sub(c);
  const denomTarget = m !== null && !m.isNegative() && m.lt(1) ? decimal(1).sub(c).sub(m) : null;

  const incKnown =
    costBehavior.incrementalVariableTotal !== null && costBehavior.semiFixedTripTotal !== null;
  const incBase = incKnown
    ? decimal(costBehavior.incrementalVariableTotal!).add(costBehavior.semiFixedTripTotal!)
    : null;
  const fullKnown = incKnown && costBehavior.fixedPeriodTotal !== null;
  const fullBase = fullKnown ? incBase!.add(costBehavior.fixedPeriodTotal!) : null;

  const incrementalFloorRate = incBase !== null ? money(incBase.div(denomBreakEven)) : null;
  const fullCostBreakEvenRate = fullBase !== null ? money(fullBase.div(denomBreakEven)) : null;
  const targetMarginRate =
    fullBase !== null && denomTarget !== null && denomTarget.gt(0)
      ? money(fullBase.div(denomTarget))
      : null;

  const offerGapToBreakEven =
    offeredDec !== null && fullCostBreakEvenRate !== null
      ? money(offeredDec.sub(fullCostBreakEvenRate))
      : null;
  const offerGapToTarget =
    offeredDec !== null && targetMarginRate !== null
      ? money(offeredDec.sub(targetMarginRate))
      : null;
  const offerGapToIncrementalFloor =
    offeredDec !== null && incrementalFloorRate !== null
      ? money(offeredDec.sub(incrementalFloorRate))
      : null;

  let band: NegotiationThresholds['band'] = 'UNAVAILABLE';
  let reason: string | null = null;

  if (offeredDec === null) {
    reason = 'OFFERED_REVENUE_MISSING';
  } else if (incrementalFloorRate === null) {
    reason = 'INCREMENTAL_OR_SEMI_FIXED_COST_MISSING';
  } else if (fullCostBreakEvenRate === null) {
    if (offeredDec.lt(incrementalFloorRate)) {
      band = 'BELOW_INCREMENTAL_FLOOR';
    } else {
      band = 'CONDITIONAL_CONTRIBUTION_ONLY';
      reason = 'FIXED_COSTS_UNAVAILABLE';
    }
  } else if (targetMarginRate !== null && offeredDec.gte(targetMarginRate)) {
    band = 'TARGET_ACHIEVED';
  } else if (offeredDec.gte(fullCostBreakEvenRate)) {
    band = 'ABOVE_BREAK_EVEN';
  } else if (offeredDec.gte(incrementalFloorRate)) {
    band = 'CONDITIONAL_CONTRIBUTION_ONLY';
  } else {
    band = 'BELOW_INCREMENTAL_FLOOR';
  }

  return {
    incrementalFloorRate,
    fullCostBreakEvenRate,
    targetMarginRate,
    offeredRate,
    offerGapToBreakEven,
    offerGapToTarget,
    offerGapToIncrementalFloor,
    band,
    reason,
    isHypothetical: true,
    realizedSavingsAllowed: false,
  };
}

function convertBiDirectional(
  value: DecimalJs,
  from: Currency,
  to: Currency,
  day: string,
  rates: readonly Exchange[],
): DecimalJs | null {
  if (from === to) return value;
  const direct = convert(value, from, to, day, rates);
  if (direct) return direct.value;
  const reverse = rates.find(
    rate => rate.from === to && rate.to === from && rate.date === day && validSource(rate.source, day),
  );
  if (reverse && decimal(reverse.rate).gt(0)) {
    return value.div(reverse.rate);
  }
  return null;
}

export interface BreakEvenOptions {
  operationalCeilingHours?: string;
  idleLitresPerHour?: string;
  averageSpeedKmH?: string;
  marginalDetourCostPerKm?: string;
  waitHourlyCostOverride?: string;
}

export function computeBreakEvenThresholds(params: {
  input: Pick<
    EngineInput,
    | 'currency'
    | 'date'
    | 'loadedKm'
    | 'emptyKm'
    | 'driveHours'
    | 'waitHours'
    | 'configuration'
    | 'curve'
    | 'emptyCurve'
    | 'emptyConfiguration'
    | 'fuelPrice'
    | 'fuelPriceCurrency'
    | 'fuelSource'
    | 'electricityPrice'
    | 'chargingEfficiency'
    | 'consumptionMultiplier'
    | 'adBlue'
    | 'commission'
    | 'lines'
    | 'exchange'
    | 'variableOnly'
  >;
  result: Pick<
    CalculationResult,
    'currency' | 'revenue' | 'totalCost' | 'profit' | 'fuelLitres' | 'purchasedKwh' | 'breakEven' | 'lines'
  >;
  options?: BreakEvenOptions;
}): BreakEvenThresholds {
  const { input, result, options } = params;
  const profitDec = result.profit !== null ? decimal(result.profit) : null;
  const alreadyUnprofitable = profitDec !== null && profitDec.lt(0);

  // 1. Revenue break-even
  const revenueBreakEven: BreakEvenThresholds['revenue'] = (() => {
    if (result.breakEven === null) {
      return {
        value: null,
        status: 'UNAVAILABLE',
        reason: input.commission === undefined ? 'COMMISSION_MISSING' : 'TOTAL_COST_UNAVAILABLE',
      };
    }
    if (alreadyUnprofitable) {
      return {
        value: result.breakEven,
        status: 'ALREADY_UNPROFITABLE',
        reason: 'ALREADY_UNPROFITABLE',
      };
    }
    return {
      value: result.breakEven,
      status: 'COMPUTED',
      reason: null,
    };
  })();

  // 2. Fuel / electricity unit price break-even
  const fuelBreakEven: BreakEvenThresholds['fuelPrice'] = (() => {
    const isElectric = input.curve?.energy === 'ELECTRIC' && input.electricityPrice !== undefined;
    const unit: 'L' | 'KWH' = isElectric ? 'KWH' : 'L';
    const priceCurrency = isElectric ? input.currency : (input.fuelPriceCurrency ?? input.currency);
    const qtyStr = isElectric ? result.purchasedKwh : result.fuelLitres;
    const currentPriceStr = isElectric ? input.electricityPrice : input.fuelPrice;

    if (!qtyStr || decimal(qtyStr).lte(0) || currentPriceStr === undefined || decimal(currentPriceStr).lt(0)) {
      return {
        maxUnitPrice: null,
        currentUnitPrice: currentPriceStr !== undefined ? money(decimal(currentPriceStr)) : null,
        headroomPct: null,
        unit,
        currency: priceCurrency,
        status: 'UNAVAILABLE',
        reason: isElectric ? 'ENERGY_QUANTITY_OR_PRICE_UNAVAILABLE' : 'FUEL_QUANTITY_OR_PRICE_UNAVAILABLE',
      };
    }

    const currentPrice = decimal(currentPriceStr);
    const qty = decimal(qtyStr);

    if (profitDec === null) {
      return {
        maxUnitPrice: null,
        currentUnitPrice: money(currentPrice),
        headroomPct: null,
        unit,
        currency: priceCurrency,
        status: 'UNAVAILABLE',
        reason: 'PROFIT_UNAVAILABLE',
      };
    }

    const convertedProfit = convertBiDirectional(profitDec, input.currency, priceCurrency, input.date, input.exchange);
    if (convertedProfit === null) {
      return {
        maxUnitPrice: null,
        currentUnitPrice: money(currentPrice),
        headroomPct: null,
        unit,
        currency: priceCurrency,
        status: 'UNAVAILABLE',
        reason: 'FX_MISSING',
      };
    }

    if (alreadyUnprofitable) {
      return {
        maxUnitPrice: null,
        currentUnitPrice: money(currentPrice),
        headroomPct: null,
        unit,
        currency: priceCurrency,
        status: 'ALREADY_UNPROFITABLE',
        reason: 'ALREADY_UNPROFITABLE',
      };
    }

    const maxPrice = currentPrice.add(convertedProfit.div(qty));
    const headroomPct = currentPrice.gt(0) ? maxPrice.sub(currentPrice).div(currentPrice).toFixed(6) : null;
    return {
      maxUnitPrice: money(maxPrice),
      currentUnitPrice: money(currentPrice),
      headroomPct,
      unit,
      currency: priceCurrency,
      status: 'COMPUTED',
      reason: null,
    };
  })();

  // 3. Waiting hours break-even
  const waitingBreakEven: BreakEvenThresholds['waitingHours'] = (() => {
    const ceilingStr =
      options?.operationalCeilingHours !== undefined
        ? decimal(options.operationalCeilingHours).toFixed(2)
        : null;

    let hourlyCostDec: DecimalJs | null = null;
    let hourlyFailReason: string | null = null;

    if (options?.waitHourlyCostOverride !== undefined) {
      const ov = decimal(options.waitHourlyCostOverride);
      if (ov.lte(0)) {
        hourlyFailReason = 'WAIT_HOURLY_COST_UNAVAILABLE';
      } else {
        hourlyCostDec = ov;
      }
    } else {
      let sumHourly = decimal(0);
      let hasExplicitHourlyComponent = false;
      let driverDailyWithoutWaitRate = false;

      const waitLine = input.lines.find(l => l.category === 'WAIT');
      if (waitLine) {
        if (waitLine.status === 'MISSING') {
          hourlyFailReason = 'WAIT_HOURLY_COST_UNAVAILABLE';
        } else if (waitLine.status !== 'NOT_APPLICABLE' && isHourlyUnit(waitLine.unit) && waitLine.unitPrice !== undefined) {
          const conv = convert(
            decimal(waitLine.unitPrice),
            waitLine.currency ?? input.currency,
            input.currency,
            input.date,
            input.exchange,
          );
          if (!conv) {
            hourlyFailReason = 'FX_MISSING';
          } else {
            sumHourly = sumHourly.add(conv.value);
            hasExplicitHourlyComponent = true;
          }
        }
      }

      const driverLine = input.lines.find(l => l.category === 'DRIVER');
      if (!hourlyFailReason && driverLine) {
        if (driverLine.status === 'MISSING') {
          hourlyFailReason = 'WAIT_HOURLY_COST_UNAVAILABLE';
        } else if (driverLine.status !== 'NOT_APPLICABLE') {
          if (isHourlyUnit(driverLine.unit) && driverLine.unitPrice !== undefined) {
            const conv = convert(
              decimal(driverLine.unitPrice),
              driverLine.currency ?? input.currency,
              input.currency,
              input.date,
              input.exchange,
            );
            if (!conv) {
              hourlyFailReason = 'FX_MISSING';
            } else {
              sumHourly = sumHourly.add(conv.value);
              hasExplicitHourlyComponent = true;
            }
          } else if (isDailyUnit(driverLine.unit)) {
            driverDailyWithoutWaitRate = true;
          }
        }
      }

      if (!hourlyFailReason && options?.idleLitresPerHour !== undefined && decimal(options.idleLitresPerHour).gt(0)) {
        if (input.fuelPrice === undefined || !input.fuelSource || !validSource(input.fuelSource, input.date)) {
          hourlyFailReason = 'FUEL_PRICE_MISSING';
        } else {
          const conv = convert(
            decimal(options.idleLitresPerHour).mul(input.fuelPrice),
            input.fuelPriceCurrency ?? input.currency,
            input.currency,
            input.date,
            input.exchange,
          );
          if (!conv) {
            hourlyFailReason = 'FX_MISSING';
          } else {
            sumHourly = sumHourly.add(conv.value);
            hasExplicitHourlyComponent = true;
          }
        }
      }

      if (!hourlyFailReason) {
        if (!hasExplicitHourlyComponent || sumHourly.lte(0) || (driverDailyWithoutWaitRate && sumHourly.lte(0))) {
          hourlyFailReason = 'WAIT_HOURLY_COST_UNAVAILABLE';
        } else {
          hourlyCostDec = sumHourly;
        }
      }
    }

    if (hourlyFailReason || hourlyCostDec === null || hourlyCostDec.lte(0)) {
      return {
        maxAdditionalHours: null,
        maxTotalHours: null,
        hourlyCost: null,
        operationalCeilingHours: ceilingStr,
        status: 'UNAVAILABLE',
        reason: hourlyFailReason ?? 'WAIT_HOURLY_COST_UNAVAILABLE',
      };
    }

    if (profitDec === null) {
      return {
        maxAdditionalHours: null,
        maxTotalHours: null,
        hourlyCost: money(hourlyCostDec),
        operationalCeilingHours: ceilingStr,
        status: 'UNAVAILABLE',
        reason: 'PROFIT_UNAVAILABLE',
      };
    }

    if (alreadyUnprofitable) {
      return {
        maxAdditionalHours: null,
        maxTotalHours: null,
        hourlyCost: money(hourlyCostDec),
        operationalCeilingHours: ceilingStr,
        status: 'ALREADY_UNPROFITABLE',
        reason: 'ALREADY_UNPROFITABLE',
      };
    }

    const maxAdd = profitDec.div(hourlyCostDec);
    const maxTotal = decimal(input.waitHours).add(maxAdd);
    return {
      maxAdditionalHours: maxAdd.toFixed(2),
      maxTotalHours: maxTotal.toFixed(2),
      hourlyCost: money(hourlyCostDec),
      operationalCeilingHours: ceilingStr,
      status: 'COMPUTED',
      reason: null,
    };
  })();

  // 4. Detour / empty km break-even
  const detourBreakEven: BreakEvenThresholds['detourKm'] = (() => {
    const assumption = 'ASSUMES_NO_NEW_FLAT_TOLL_OR_BORDER_CROSSING';
    let marginalPerKm: DecimalJs | null = null;
    let detourFailReason: string | null = null;

    if (options?.marginalDetourCostPerKm !== undefined) {
      const ov = decimal(options.marginalDetourCostPerKm);
      if (ov.lte(0)) {
        detourFailReason = 'MARGINAL_COST_PER_KM_ZERO_OR_UNAVAILABLE';
      } else {
        marginalPerKm = ov;
      }
    } else {
      const emptyProfile =
        input.emptyConfiguration && input.emptyConfiguration !== input.configuration
          ? input.emptyCurve
          : input.curve;
      if (!emptyProfile || !validSource(emptyProfile.source, input.date)) {
        detourFailReason = 'EMPTY_CURVE_UNAVAILABLE';
      } else {
        const emptyWeight = emptyProfile.basis === 'PAYLOAD_KG' ? '0' : undefined;
        const emptyRate = emptyWeight !== undefined ? curveConsumption(emptyProfile, emptyWeight) : null;
        if (!emptyRate) {
          detourFailReason = 'EMPTY_CURVE_RANGE';
        } else {
          const mult = decimal(input.consumptionMultiplier ?? '1');
          const perKmEnergyQty = emptyRate.div(100).mul(mult);
          let sumPerKm = decimal(0);

          if (emptyProfile.energy === 'ELECTRIC') {
            const eff = input.chargingEfficiency ? decimal(input.chargingEfficiency) : null;
            if (!input.electricityPrice || !eff || eff.lte(0) || eff.gt(1)) {
              detourFailReason = 'ENERGY_INPUT_MISSING';
            } else {
              sumPerKm = sumPerKm.add(perKmEnergyQty.div(eff).mul(input.electricityPrice));
            }
          } else {
            if (input.fuelPrice === undefined || !input.fuelSource || !validSource(input.fuelSource, input.date)) {
              detourFailReason = 'FUEL_PRICE_MISSING';
            } else {
              const conv = convert(
                perKmEnergyQty.mul(input.fuelPrice),
                input.fuelPriceCurrency ?? input.currency,
                input.currency,
                input.date,
                input.exchange,
              );
              if (!conv) detourFailReason = 'FX_MISSING';
              else sumPerKm = sumPerKm.add(conv.value);
            }
          }

          if (!detourFailReason && input.adBlue && emptyProfile.energy !== 'ELECTRIC') {
            const conv = convert(
              perKmEnergyQty.mul(input.adBlue.ratio).mul(input.adBlue.price),
              input.adBlue.currency,
              input.currency,
              input.date,
              input.exchange,
            );
            if (!conv) detourFailReason = 'FX_MISSING';
            else sumPerKm = sumPerKm.add(conv.value);
          }

          if (!detourFailReason) {
            for (const cat of ['ADBLUE', 'MAINT', 'TYRE', 'TOLL'] as const) {
              const line = input.lines.find(l => l.category === cat);
              if (!line) continue;
              if (line.status === 'MISSING') {
                detourFailReason = `MISSING_${cat}`;
                break;
              }
              if (line.status !== 'NOT_APPLICABLE' && isKmUnit(line.unit) && line.unitPrice !== undefined) {
                const conv = convert(
                  decimal(line.unitPrice),
                  line.currency ?? input.currency,
                  input.currency,
                  input.date,
                  input.exchange,
                );
                if (!conv) {
                  detourFailReason = 'FX_MISSING';
                  break;
                }
                sumPerKm = sumPerKm.add(conv.value);
              }
            }
          }

          if (!detourFailReason) {
            const driverLine = input.lines.find(l => l.category === 'DRIVER');
            if (driverLine) {
              if (driverLine.status === 'MISSING') {
                detourFailReason = 'MISSING_DRIVER';
              } else if (driverLine.status !== 'NOT_APPLICABLE' && isHourlyUnit(driverLine.unit) && driverLine.unitPrice !== undefined) {
                const distance = decimal(input.loadedKm).add(input.emptyKm);
                const driveHours = decimal(input.driveHours);
                const avgSpeed =
                  options?.averageSpeedKmH !== undefined
                    ? decimal(options.averageSpeedKmH)
                    : driveHours.gt(0) && distance.gt(0)
                      ? distance.div(driveHours)
                      : null;
                if (!avgSpeed || avgSpeed.lte(0)) {
                  detourFailReason = 'DRIVER_SPEED_UNAVAILABLE';
                } else {
                  const conv = convert(
                    decimal(driverLine.unitPrice),
                    driverLine.currency ?? input.currency,
                    input.currency,
                    input.date,
                    input.exchange,
                  );
                  if (!conv) detourFailReason = 'FX_MISSING';
                  else sumPerKm = sumPerKm.add(conv.value.div(avgSpeed));
                }
              }
            }
          }

          if (!detourFailReason) {
            marginalPerKm = sumPerKm;
          }
        }
      }
    }

    if (detourFailReason || marginalPerKm === null || marginalPerKm.lte(0)) {
      return {
        maxAdditionalKm: null,
        maxTotalEmptyKm: null,
        marginalCostPerKm: null,
        assumption,
        status: 'UNAVAILABLE',
        reason: detourFailReason ?? 'MARGINAL_COST_PER_KM_ZERO_OR_UNAVAILABLE',
      };
    }

    if (profitDec === null) {
      return {
        maxAdditionalKm: null,
        maxTotalEmptyKm: null,
        marginalCostPerKm: money(marginalPerKm),
        assumption,
        status: 'UNAVAILABLE',
        reason: 'PROFIT_UNAVAILABLE',
      };
    }

    if (alreadyUnprofitable) {
      return {
        maxAdditionalKm: null,
        maxTotalEmptyKm: null,
        marginalCostPerKm: money(marginalPerKm),
        assumption,
        status: 'ALREADY_UNPROFITABLE',
        reason: 'ALREADY_UNPROFITABLE',
      };
    }

    const maxAddKm = profitDec.div(marginalPerKm);
    const maxTotalEmpty = decimal(input.emptyKm).add(maxAddKm);
    return {
      maxAdditionalKm: maxAddKm.toFixed(2),
      maxTotalEmptyKm: maxTotalEmpty.toFixed(2),
      marginalCostPerKm: money(marginalPerKm),
      assumption,
      status: 'COMPUTED',
      reason: null,
    };
  })();

  return {
    revenue: revenueBreakEven,
    fuelPrice: fuelBreakEven,
    waitingHours: waitingBreakEven,
    detourKm: detourBreakEven,
    requiredProfitRecovery: alreadyUnprofitable && profitDec !== null ? money(profitDec.abs()) : null,
    isHypothetical: true,
    realizedSavingsAllowed: false,
  };
}

export interface SensitivityOptions {
  fuelPriceDeltaPct?: string;
  emptyKmDeltaPct?: string;
  waitHoursDeltaPct?: string;
  waitHoursWorstExtra?: string;
  consumptionDeltaPct?: string;
  revenueDeltaPct?: string;
  tollDeltaPct?: string;
  fxDeltaPct?: string;
}

function scaleTripInput(
  baseInput: EngineInput,
  overrides: {
    fuelMultiplier?: DecimalJs;
    emptyKmMultiplier?: DecimalJs;
    consumptionMultiplierFactor?: DecimalJs;
    waitHoursNew?: DecimalJs;
    revenueMultiplier?: DecimalJs;
    tollMultiplier?: DecimalJs;
    fxMultiplier?: DecimalJs;
  },
): EngineInput {
  const baseLoadedKm = decimal(baseInput.loadedKm);
  const baseEmptyKm = decimal(baseInput.emptyKm);
  const baseDistance = baseLoadedKm.add(baseEmptyKm);
  const newEmptyKm = overrides.emptyKmMultiplier
    ? baseEmptyKm.mul(overrides.emptyKmMultiplier).toDecimalPlaces(4)
    : baseEmptyKm;
  const newDistance = baseLoadedKm.add(newEmptyKm);

  const baseWait = decimal(baseInput.waitHours);
  const newWait = overrides.waitHoursNew ?? baseWait;
  const deltaWait = newWait.sub(baseWait);
  const baseDrive = decimal(baseInput.driveHours);

  const newLines = baseInput.lines.map(line => {
    if (line.status === 'NOT_APPLICABLE' || line.status === 'MISSING') return line;
    const next = { ...line };

    if (isKmUnit(line.unit) && line.quantity !== undefined && baseDistance.gt(0) && decimal(line.quantity).eq(baseDistance)) {
      next.quantity = newDistance.toFixed(4).replace(/\.?0+$/, '') || '0';
    }
    if (overrides.tollMultiplier && (line.category === 'TOLL' || line.category === 'BRIDGE_TUNNEL' || line.category === 'FERRY_RAIL') && line.unitPrice !== undefined) {
      next.unitPrice = decimal(line.unitPrice).mul(overrides.tollMultiplier).toFixed(6);
    }
    if (!deltaWait.isZero()) {
      if (line.category === 'WAIT' && isHourlyUnit(line.unit) && line.quantity !== undefined) {
        const updatedQty = decimal(line.quantity).add(deltaWait);
        next.quantity = (updatedQty.isNegative() ? decimal(0) : updatedQty).toFixed(4);
      } else if (line.category === 'DRIVER' && isHourlyUnit(line.unit) && line.quantity !== undefined) {
        if (decimal(line.quantity).eq(baseDrive.add(baseWait))) {
          const updatedQty = decimal(line.quantity).add(deltaWait);
          next.quantity = (updatedQty.isNegative() ? decimal(0) : updatedQty).toFixed(4);
        }
      }
    }
    return next;
  });

  const newExchange = overrides.fxMultiplier
    ? baseInput.exchange.map(rate => ({
        ...rate,
        rate: decimal(rate.rate).mul(overrides.fxMultiplier!).toFixed(6),
      }))
    : baseInput.exchange;

  return {
    ...baseInput,
    revenue: overrides.revenueMultiplier
      ? money(decimal(baseInput.revenue).mul(overrides.revenueMultiplier))
      : baseInput.revenue,
    emptyKm: newEmptyKm.toFixed(4).replace(/\.?0+$/, '') || '0',
    waitHours: newWait.toFixed(4).replace(/\.?0+$/, '') || '0',
    fuelPrice:
      overrides.fuelMultiplier && baseInput.fuelPrice !== undefined
        ? decimal(baseInput.fuelPrice).mul(overrides.fuelMultiplier).toFixed(6)
        : baseInput.fuelPrice,
    electricityPrice:
      overrides.fuelMultiplier && baseInput.electricityPrice !== undefined
        ? decimal(baseInput.electricityPrice).mul(overrides.fuelMultiplier).toFixed(6)
        : baseInput.electricityPrice,
    consumptionMultiplier: overrides.consumptionMultiplierFactor
      ? decimal(baseInput.consumptionMultiplier ?? '1').mul(overrides.consumptionMultiplierFactor).toFixed(6)
      : baseInput.consumptionMultiplier,
    lines: newLines,
    exchange: newExchange,
  };
}

export function analyzeTripSensitivity(
  baseInput: EngineInput,
  opts?: SensitivityOptions,
): SensitivityAnalysis {
  const fuelPct = decimal(opts?.fuelPriceDeltaPct ?? '0.15');
  const emptyPct = decimal(opts?.emptyKmDeltaPct ?? '0.25');
  const waitPct = decimal(opts?.waitHoursDeltaPct ?? '0.50');
  const waitWorstExtra = decimal(opts?.waitHoursWorstExtra ?? '4');
  const consPct = decimal(opts?.consumptionDeltaPct ?? '0.10');
  const revPct = decimal(opts?.revenueDeltaPct ?? '0.10');
  const tollPct = decimal(opts?.tollDeltaPct ?? '0.15');
  const fxPct = decimal(opts?.fxDeltaPct ?? '0.05');

  const baseRes = calculateTrip(baseInput);

  const baseWait = decimal(baseInput.waitHours);
  const bestWait = baseWait.mul(decimal(1).sub(waitPct));
  const waitPctExtra = baseWait.mul(waitPct);
  const worstWait = baseWait.add(waitPctExtra.gt(waitWorstExtra) ? waitPctExtra : waitWorstExtra);

  const bestInput = scaleTripInput(baseInput, {
    fuelMultiplier: decimal(1).sub(fuelPct),
    emptyKmMultiplier: decimal(1).sub(emptyPct),
    consumptionMultiplierFactor: decimal(1).sub(consPct),
    waitHoursNew: bestWait.isNegative() ? decimal(0) : bestWait,
    tollMultiplier: decimal(1).sub(tollPct),
  });
  const bestRes = calculateTrip(bestInput);

  const worstInput = scaleTripInput(baseInput, {
    fuelMultiplier: decimal(1).add(fuelPct),
    emptyKmMultiplier: decimal(1).add(emptyPct),
    consumptionMultiplierFactor: decimal(1).add(consPct),
    waitHoursNew: worstWait,
    tollMultiplier: decimal(1).add(tollPct),
  });
  const worstRes = calculateTrip(worstInput);

  const fuelPctLabel = fuelPct.mul(100).toFixed(0);
  const emptyPctLabel = emptyPct.mul(100).toFixed(0);
  const consPctLabel = consPct.mul(100).toFixed(0);
  const waitPctLabel = waitPct.mul(100).toFixed(0);
  const tollPctLabel = tollPct.mul(100).toFixed(0);
  const revPctLabel = revPct.mul(100).toFixed(0);
  const fxPctLabel = fxPct.mul(100).toFixed(0);

  const buildDriver = (
    parameter: SensitivityDriver['parameter'],
    lowLabel: string,
    highLabel: string,
    lowInput: EngineInput,
    highInput: EngineInput,
  ): SensitivityDriver => {
    const low = calculateTrip(lowInput);
    const high = calculateTrip(highInput);
    const swing =
      low.profit !== null && high.profit !== null
        ? money(decimal(high.profit).sub(low.profit).abs())
        : null;
    return {
      parameter,
      lowLabel,
      highLabel,
      profitLow: low.profit,
      profitHigh: high.profit,
      swing,
    };
  };

  const drivers: SensitivityDriver[] = [
    buildDriver(
      'FUEL_PRICE',
      `-${fuelPctLabel}%`,
      `+${fuelPctLabel}%`,
      scaleTripInput(baseInput, { fuelMultiplier: decimal(1).sub(fuelPct) }),
      scaleTripInput(baseInput, { fuelMultiplier: decimal(1).add(fuelPct) }),
    ),
    buildDriver(
      'EMPTY_KM',
      `-${emptyPctLabel}%`,
      `+${emptyPctLabel}%`,
      scaleTripInput(baseInput, { emptyKmMultiplier: decimal(1).sub(emptyPct) }),
      scaleTripInput(baseInput, { emptyKmMultiplier: decimal(1).add(emptyPct) }),
    ),
    buildDriver(
      'WAIT_HOURS',
      `-${waitPctLabel}%`,
      `+${worstWait.sub(baseWait).toFixed(1)}h`,
      scaleTripInput(baseInput, { waitHoursNew: bestWait.isNegative() ? decimal(0) : bestWait }),
      scaleTripInput(baseInput, { waitHoursNew: worstWait }),
    ),
    buildDriver(
      'REVENUE',
      `-${revPctLabel}%`,
      `+${revPctLabel}%`,
      scaleTripInput(baseInput, { revenueMultiplier: decimal(1).sub(revPct) }),
      scaleTripInput(baseInput, { revenueMultiplier: decimal(1).add(revPct) }),
    ),
    buildDriver(
      'TOLL',
      `-${tollPctLabel}%`,
      `+${tollPctLabel}%`,
      scaleTripInput(baseInput, { tollMultiplier: decimal(1).sub(tollPct) }),
      scaleTripInput(baseInput, { tollMultiplier: decimal(1).add(tollPct) }),
    ),
    baseInput.exchange.length > 0
      ? buildDriver(
          'FX_RATE',
          `-${fxPctLabel}%`,
          `+${fxPctLabel}%`,
          scaleTripInput(baseInput, { fxMultiplier: decimal(1).sub(fxPct) }),
          scaleTripInput(baseInput, { fxMultiplier: decimal(1).add(fxPct) }),
        )
      : {
          parameter: 'FX_RATE',
          lowLabel: 'NO_FX_EXPOSURE',
          highLabel: 'NO_FX_EXPOSURE',
          profitLow: baseRes.profit,
          profitHigh: baseRes.profit,
          swing: baseRes.profit !== null ? '0.00' : null,
        },
  ];

  return {
    bestCase: {
      label: 'BEST_CASE',
      assumptions: [
        `FUEL_PRICE_-_${fuelPctLabel}%`,
        `EMPTY_KM_-_${emptyPctLabel}%`,
        `CONSUMPTION_-_${consPctLabel}%`,
        `WAIT_HOURS_-_${waitPctLabel}%`,
        `TOLL_-_${tollPctLabel}%`,
      ],
      totalCost: bestRes.totalCost,
      profit: bestRes.profit,
      margin: bestRes.margin,
      isHypothetical: true,
    },
    baseCase: {
      label: 'BASE_CASE',
      assumptions: ['CPIE_BASELINE_INPUTS'],
      totalCost: baseRes.totalCost,
      profit: baseRes.profit,
      margin: baseRes.margin,
      isHypothetical: true,
    },
    worstCase: {
      label: 'WORST_CASE',
      assumptions: [
        `FUEL_PRICE_+_${fuelPctLabel}%`,
        `EMPTY_KM_+_${emptyPctLabel}%`,
        `CONSUMPTION_+_${consPctLabel}%`,
        `WAIT_HOURS_+_${worstWait.sub(baseWait).toFixed(1)}h`,
        `TOLL_+_${tollPctLabel}%`,
      ],
      totalCost: worstRes.totalCost,
      profit: worstRes.profit,
      margin: worstRes.margin,
      isHypothetical: true,
    },
    drivers,
    isHypothetical: true,
    realizedSavingsAllowed: false,
  };
}

export function evaluateRiskAdjustedProfitability(params: {
  bestCase: SensitivityAnalysis['bestCase'];
  baseCase: SensitivityAnalysis['baseCase'];
  worstCase: SensitivityAnalysis['worstCase'];
  weights?: { best: string; base: string; worst: string };
  evidence?: Evidence;
}): RiskAdjustedProfitability {
  const { bestCase, baseCase, worstCase, weights, evidence = 'C' } = params;
  const usingExplicit = Boolean(weights);
  const rawWeights = weights ?? { best: '0.200000', base: '0.500000', worst: '0.300000' };

  const wBest = decimal(rawWeights.best);
  const wBase = decimal(rawWeights.base);
  const wWorst = decimal(rawWeights.worst);

  if (wBest.isNegative() || wBase.isNegative() || wWorst.isNegative() || !wBest.add(wBase).add(wWorst).eq(1)) {
    throw new Error('INVALID_RISK_WEIGHTS');
  }

  const allProfitsKnown =
    bestCase.profit !== null && baseCase.profit !== null && worstCase.profit !== null;

  const expectedProfit = allProfitsKnown
    ? money(
        wBest
          .mul(bestCase.profit!)
          .add(wBase.mul(baseCase.profit!))
          .add(wWorst.mul(worstCase.profit!)),
      )
    : null;
  const downsideSpread =
    baseCase.profit !== null && worstCase.profit !== null
      ? money(decimal(baseCase.profit).sub(worstCase.profit))
      : null;

  const assumptions: ScenarioAssumption[] = [
    { key: 'WEIGHT_BEST', value: wBest.toFixed(6), unit: 'ratio', evidence },
    { key: 'WEIGHT_BASE', value: wBase.toFixed(6), unit: 'ratio', evidence },
    { key: 'WEIGHT_WORST', value: wWorst.toFixed(6), unit: 'ratio', evidence },
    {
      key: 'CALIBRATION_STATUS',
      value: 'UNCALIBRATED_SCENARIO_WEIGHTS',
      unit: 'flag',
      evidence,
    },
  ];

  return {
    expectedProfit,
    downsideSpread,
    worstCaseProfit: worstCase.profit,
    weights: {
      best: wBest.toFixed(6),
      base: wBase.toFixed(6),
      worst: wWorst.toFixed(6),
    },
    assumptionsSource: usingExplicit ? 'EXPLICIT_USER_WEIGHTS' : 'UNVERIFIED_DEFAULT_WEIGHTS',
    calibrated: false,
    assumptions,
    isHypothetical: true,
    realizedSavingsAllowed: false,
  };
}

function buildMissingResolution(line: Line): MissingInputResolution {
  if (line.category === 'BROKER' || line.reason === 'COMMISSION_MISSING') {
    return {
      field: 'commission',
      category: 'BROKER',
      blocking: true,
      impact: 'BREAK_EVEN_AND_NEGOTIATION_BAND_BLOCKED',
      resolutionPath: 'SET_COMPANY_OR_QUOTE_COMMISSION_RATE',
      ownerRole: 'ACCOUNTANT',
    };
  }
  if (line.category === 'FUEL') {
    const isPrice = line.reason === 'FUEL_PRICE_MISSING' || line.reason === 'ENERGY_INPUT_MISSING';
    return {
      field: isPrice ? 'fuelPrice' : 'consumptionCurve',
      category: 'FUEL',
      blocking: true,
      impact: 'TOTAL_COST_AND_FUEL_BREAK_EVEN_BLOCKED',
      resolutionPath: isPrice ? 'PROVIDE_DATED_FUEL_OR_KWH_PRICE' : 'ASSIGN_VEHICLE_CONSUMPTION_CURVE',
      ownerRole: isPrice ? 'ACCOUNTANT' : 'DISPATCHER',
    };
  }
  if (line.category === 'TOLL' || line.category === 'BRIDGE_TUNNEL' || line.category === 'FERRY_RAIL') {
    return {
      field: 'tollAmount',
      category: line.category,
      blocking: true,
      impact: 'SEMI_FIXED_FLOOR_AND_TOTAL_COST_BLOCKED',
      resolutionPath: 'CALCULATE_TRUCK_ROUTE_OR_ENTER_VERIFIED_TOLL',
      ownerRole: 'DISPATCHER',
    };
  }
  if (line.reason === 'FX_MISSING') {
    return {
      field: 'exchange',
      category: line.category,
      blocking: true,
      impact: 'CROSS_CURRENCY_CONVERSION_BLOCKED',
      resolutionPath: 'PROVIDE_DATED_FX_RATE',
      ownerRole: 'ACCOUNTANT',
    };
  }
  if (line.category === 'OFFICE' || line.reason === 'FIXED_POLICY_MISSING') {
    return {
      field: 'fixedPolicy',
      category: line.category,
      blocking: true,
      impact: 'FULL_COST_BREAK_EVEN_BLOCKED',
      resolutionPath: 'CONFIGURE_COMPANY_FIXED_COST_POLICY_OR_SELECT_VARIABLE_SCOPE',
      ownerRole: 'ACCOUNTANT',
    };
  }
  return {
    field: line.category.toLowerCase(),
    category: line.category,
    blocking: true,
    impact: 'TOTAL_COST_AND_PROFIT_BLOCKED',
    resolutionPath: `PROVIDE_${line.category}_ESTIMATE`,
    ownerRole: line.category === 'DRIVER' || line.category === 'WAIT' ? 'ACCOUNTANT' : 'DISPATCHER',
  };
}

export function buildExplainableRecommendations(params: {
  result: Pick<CalculationResult, 'currency' | 'revenue' | 'totalCost' | 'profit' | 'margin' | 'evidence' | 'lines' | 'coverage'>;
  costBehavior: CostBehaviorSummary;
  negotiationThresholds: NegotiationThresholds;
  breakEvenThresholds: BreakEvenThresholds;
  extraMissingResolutions?: readonly MissingInputResolution[];
  preferConditionalWait?: boolean;
}): ExplainableRecommendation {
  const { result, costBehavior, negotiationThresholds, breakEvenThresholds, extraMissingResolutions = [], preferConditionalWait } = params;

  const missingMap = new Map<string, MissingInputResolution>();
  for (const line of result.lines) {
    if (line.status === 'MISSING') {
      const res = buildMissingResolution(line);
      missingMap.set(`${res.category}:${res.field}`, res);
    }
  }
  if (negotiationThresholds.reason === 'MISSING_COMMISSION' && !missingMap.has('BROKER:commission')) {
    missingMap.set('BROKER:commission', {
      field: 'commission',
      category: 'BROKER',
      blocking: true,
      impact: 'NEGOTIATION_THRESHOLDS_BLOCKED',
      resolutionPath: 'SET_COMPANY_OR_QUOTE_COMMISSION_RATE',
      ownerRole: 'ACCOUNTANT',
    });
  }
  if (breakEvenThresholds.waitingHours.reason === 'WAIT_HOURLY_COST_UNAVAILABLE') {
    missingMap.set('WAIT:waitHourlyCost', {
      field: 'waitHourlyCost',
      category: 'WAIT',
      blocking: false,
      impact: 'BREAK_EVEN_WAIT_HOURS_UNAVAILABLE',
      resolutionPath: 'SPECIFY_HOURLY_WAIT_OR_DRIVER_RATE',
      ownerRole: 'DISPATCHER',
    });
  }
  for (const extra of extraMissingResolutions) {
    missingMap.set(`${extra.category}:${extra.field}`, extra);
  }
  const missingInputResolutions = [...missingMap.values()];

  const supportingFacts: SupportingFact[] = [
    { code: 'OFFERED_REVENUE', value: result.revenue, unit: result.currency, evidence: result.evidence },
  ];
  if (result.totalCost !== null) {
    supportingFacts.push({ code: 'TOTAL_COST', value: result.totalCost, unit: result.currency, evidence: result.evidence });
  }
  if (result.profit !== null) {
    supportingFacts.push({ code: 'ESTIMATED_PROFIT', value: result.profit, unit: result.currency, evidence: result.evidence });
  }
  if (costBehavior.incrementalVariableTotal !== null) {
    supportingFacts.push({
      code: 'INCREMENTAL_VARIABLE_COST',
      value: costBehavior.incrementalVariableTotal,
      unit: result.currency,
      evidence: result.evidence,
    });
  }
  if (costBehavior.fixedPeriodTotal !== null) {
    supportingFacts.push({
      code: 'FIXED_PERIOD_COST',
      value: costBehavior.fixedPeriodTotal,
      unit: result.currency,
      evidence: result.evidence,
    });
  }
  if (negotiationThresholds.fullCostBreakEvenRate !== null) {
    supportingFacts.push({
      code: 'FULL_COST_BREAK_EVEN_RATE',
      value: negotiationThresholds.fullCostBreakEvenRate,
      unit: result.currency,
      evidence: result.evidence,
    });
  }
  if (negotiationThresholds.incrementalFloorRate !== null) {
    supportingFacts.push({
      code: 'INCREMENTAL_FLOOR_RATE',
      value: negotiationThresholds.incrementalFloorRate,
      unit: result.currency,
      evidence: result.evidence,
    });
  }
  if (breakEvenThresholds.detourKm.maxAdditionalKm !== null) {
    supportingFacts.push({
      code: 'BREAK_EVEN_ADDITIONAL_DETOUR_KM',
      value: breakEvenThresholds.detourKm.maxAdditionalKm,
      unit: 'km',
      evidence: result.evidence,
    });
  }

  const hasBlocking = missingInputResolutions.some(r => r.blocking);
  let action: ExplainableRecommendation['action'];
  let headlineCode: string;
  let confidence: ExplainableRecommendation['confidence'];

  if (hasBlocking || negotiationThresholds.band === 'UNAVAILABLE' || result.totalCost === null) {
    action = 'HOLD_MISSING_DATA';
    headlineCode = 'HOLD_MISSING_COST_OR_TARIFF_DATA';
    confidence = 'WITHHELD';
  } else if (preferConditionalWait) {
    action = 'WAIT_CONDITIONAL';
    headlineCode = 'WAIT_CONDITIONAL_HIGHER_EXPECTED_RETURN';
    confidence = result.evidence === 'A' ? 'MEDIUM' : 'LOW';
  } else if (negotiationThresholds.band === 'TARGET_ACHIEVED' || negotiationThresholds.band === 'ABOVE_BREAK_EVEN') {
    action = 'ACCEPT';
    headlineCode =
      negotiationThresholds.band === 'TARGET_ACHIEVED'
        ? 'ACCEPT_TARGET_MARGIN_ACHIEVED'
        : 'ACCEPT_ABOVE_FULL_BREAK_EVEN';
    confidence = result.evidence === 'A' ? 'HIGH' : result.evidence === 'B' ? 'MEDIUM' : 'LOW';
  } else if (negotiationThresholds.band === 'CONDITIONAL_CONTRIBUTION_ONLY') {
    action = 'COUNTER_OFFER';
    headlineCode = 'COUNTER_OFFER_BELOW_FULL_BREAK_EVEN';
    confidence = result.evidence === 'A' || result.evidence === 'B' ? 'MEDIUM' : 'LOW';
  } else {
    action = 'REJECT_OR_RETURN_EMPTY';
    headlineCode = 'REJECT_BELOW_INCREMENTAL_FLOOR';
    confidence = result.evidence === 'A' || result.evidence === 'B' ? 'MEDIUM' : 'LOW';
  }

  return {
    action,
    headlineCode,
    confidence,
    evidenceClass: result.evidence,
    supportingFacts,
    missingInputResolutions,
    requiresHumanApproval: true,
    isHypothetical: true,
    realizedSavingsAllowed: false,
  };
}

export function evaluateDecisionIntelligence(params: {
  input: EngineInput;
  result: CalculationResult;
  breakEvenOptions?: BreakEvenOptions;
  extraMissingResolutions?: readonly MissingInputResolution[];
  preferConditionalWait?: boolean;
}): DecisionIntelligenceSummary {
  const { input, result, breakEvenOptions, extraMissingResolutions, preferConditionalWait } = params;
  const driverLine = input.lines.find(l => l.category === 'DRIVER');
  const costBehavior = classifyCostBehavior(result.lines, {
    variableOnly: input.variableOnly,
    driverUnitHint: driverLine?.unit ?? null,
  });
  const negotiationThresholds = computeNegotiationThresholds({
    costBehavior,
    commission: input.commission,
    targetMargin: input.targetMargin,
    offeredRevenue: result.revenue,
  });
  const breakEvenThresholds = computeBreakEvenThresholds({
    input,
    result,
    options: breakEvenOptions,
  });
  const recommendations = buildExplainableRecommendations({
    result,
    costBehavior,
    negotiationThresholds,
    breakEvenThresholds,
    extraMissingResolutions,
    preferConditionalWait,
  });

  return {
    decisionIntelligenceVersion,
    costBehavior,
    negotiationThresholds,
    breakEvenThresholds,
    recommendations,
    isHypothetical: true,
    realizedSavingsAllowed: false,
  };
}
