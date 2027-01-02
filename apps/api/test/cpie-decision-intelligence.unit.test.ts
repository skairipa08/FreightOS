import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  analyzeTripSensitivity,
  allocateMultiStopPartialLoads,
  allocatePlanCost,
  calculateTrip,
  classifyCostBehavior,
  computeBreakEvenThresholds,
  computeNegotiationThresholds,
  costManifest,
  decimal,
  decisionIntelligenceVersion,
  engineVersion,
  evaluateDecisionIntelligence,
  evaluateRiskAdjustedProfitability,
  evaluateSavingsRadar,
  money,
  syntheticP02,
  type EngineInput,
} from '@freightos/cpie';
import {
  calculationResult,
  decisionIntelligenceSummarySchema,
  manifestView,
  matchingEconomicSchema,
  pilotDecisionEvaluateResponseSchema,
  pilotDecisionOutcomeSchema,
  returnEconomicsSchema,
  routeEconomicSummarySchema,
  routeEconomicsComparisonRowSchema,
  type CostInput,
} from '@freightos/contracts';

const SRC_A = { label: 'Verified Test Source', evidence: 'A' as const };

function makeBaseEngineInput(overrides: Partial<EngineInput> = {}): EngineInput {
  return {
    currency: 'EUR',
    date: '2027-03-01',
    revenue: '3000.00',
    loadedKm: '400',
    emptyKm: '100',
    payloadKg: '15000',
    driveHours: '8',
    waitHours: '2',
    vehicleDays: '1',
    configuration: 'TRACTOR_TRAILER',
    curve: {
      ...syntheticP02,
      source: SRC_A,
      points: [
        { kg: '0', consumption: '20' },
        { kg: '15000', consumption: '120' },
        { kg: '25000', consumption: '140' },
      ],
    },
    fuelPrice: '1.50',
    fuelPriceCurrency: 'EUR',
    fuelSource: SRC_A,
    commission: '0.05',
    commissionSource: SRC_A,
    targetMargin: '0.15',
    tollIncludesCrossings: false,
    exchange: [],
    lines: [
      { category: 'ADBLUE', status: 'NOT_APPLICABLE', reason: 'Excluded for G-02 baseline' },
      { category: 'TOLL', status: 'ESTIMATED', quantity: '500', unit: 'km', unitPrice: '0.10', currency: 'EUR', source: SRC_A },
      { category: 'MAINT', status: 'ESTIMATED', quantity: '500', unit: 'km', unitPrice: '0.25', currency: 'EUR', source: SRC_A },
      { category: 'TYRE', status: 'ESTIMATED', quantity: '500', unit: 'km', unitPrice: '0.15', currency: 'EUR', source: SRC_A },
      { category: 'WAIT', status: 'ESTIMATED', quantity: '2', unit: 'h', unitPrice: '25.00', currency: 'EUR', source: SRC_A },
      { category: 'DRIVER', status: 'ESTIMATED', quantity: '1', unit: 'day', unitPrice: '1000.00', currency: 'EUR', source: SRC_A },
      { category: 'OFFICE', status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: '400.00', currency: 'EUR', source: SRC_A },
    ],
    ...overrides,
  };
}

describe('Wave 2 M1 · CPIE Decision Intelligence', () => {
  it('G-01: negotiation thresholds compute incremental floor, full break-even, target margin and band', () => {
    const lines: CostInput[] = [
      { category: 'ADBLUE', status: 'NOT_APPLICABLE', reason: 'N/A' },
      { category: 'TOLL', status: 'NOT_APPLICABLE', reason: 'N/A' },
      { category: 'DRIVER', status: 'ESTIMATED', quantity: '1', unit: 'h', unitPrice: '1000.00', currency: 'EUR', source: SRC_A },
      { category: 'MAINT', status: 'ESTIMATED', quantity: '1', unit: 'km', unitPrice: '600.00', currency: 'EUR', source: SRC_A },
      { category: 'TYRE', status: 'NOT_APPLICABLE', reason: 'N/A' },
      { category: 'OFFICE', status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: '400.00', currency: 'EUR', source: SRC_A },
    ];
    const calcInput: EngineInput = {
      currency: 'EUR',
      date: '2027-03-01',
      revenue: '1900.00',
      loadedKm: '0',
      emptyKm: '0',
      payloadKg: '0',
      driveHours: '0',
      waitHours: '0',
      vehicleDays: '1',
      configuration: 'TRACTOR_TRAILER',
      curve: { ...syntheticP02, source: SRC_A },
      fuelPrice: '1.50',
      fuelSource: SRC_A,
      commission: '0.05',
      commissionSource: SRC_A,
      targetMargin: '0.15',
      tollIncludesCrossings: false,
      exchange: [],
      lines,
    };

    const result = calculateTrip(calcInput);
    assert.equal(engineVersion, '0.1.0');
    const di = evaluateDecisionIntelligence({ input: calcInput, result });
    assert.equal(di.decisionIntelligenceVersion, decisionIntelligenceVersion);
    assert.equal(di.costBehavior.fixedPeriodTotal, '400.00');
    assert.equal(di.costBehavior.semiFixedTripTotal, '0.00');
    assert.equal(di.costBehavior.incrementalVariableTotal, '1600.00');

    assert.equal(di.negotiationThresholds.incrementalFloorRate, '1684.21');
    assert.equal(di.negotiationThresholds.fullCostBreakEvenRate, '2105.26');
    assert.equal(di.negotiationThresholds.targetMarginRate, '2500.00');
    assert.equal(di.negotiationThresholds.offeredRate, '1900.00');
    assert.equal(di.negotiationThresholds.offerGapToBreakEven, '-205.26');
    assert.equal(di.negotiationThresholds.offerGapToTarget, '-600.00');
    assert.equal(di.negotiationThresholds.band, 'CONDITIONAL_CONTRIBUTION_ONLY');
    assert.equal(di.recommendations.action, 'COUNTER_OFFER');

    // Other bands + zero commission + COMMISSION_MISSING fail-closed
    const targetAchieved = computeNegotiationThresholds({
      costBehavior: di.costBehavior,
      commission: '0.05',
      targetMargin: '0.15',
      offeredRevenue: '2500.00',
    });
    assert.equal(targetAchieved.band, 'TARGET_ACHIEVED');

    const aboveBreakEven = computeNegotiationThresholds({
      costBehavior: di.costBehavior,
      commission: '0.05',
      targetMargin: '0.15',
      offeredRevenue: '2200.00',
    });
    assert.equal(aboveBreakEven.band, 'ABOVE_BREAK_EVEN');

    const belowFloor = computeNegotiationThresholds({
      costBehavior: di.costBehavior,
      commission: '0.05',
      targetMargin: '0.15',
      offeredRevenue: '1500.00',
    });
    assert.equal(belowFloor.band, 'BELOW_INCREMENTAL_FLOOR');

    const zeroComm = computeNegotiationThresholds({
      costBehavior: di.costBehavior,
      commission: '0',
      targetMargin: '0.15',
      offeredRevenue: '2000.00',
    });
    assert.equal(zeroComm.fullCostBreakEvenRate, '2000.00');
    assert.equal(zeroComm.band, 'ABOVE_BREAK_EVEN');

    const missingCommInput = { ...calcInput, commission: undefined, commissionSource: undefined };
    const missingCommResult = calculateTrip(missingCommInput);
    assert.equal(missingCommResult.totalCost, null);
    assert.equal(missingCommResult.lines.find(l => l.category === 'BROKER')?.reason, 'COMMISSION_MISSING');
    const missingCommDi = evaluateDecisionIntelligence({ input: missingCommInput, result: missingCommResult });
    assert.equal(missingCommDi.negotiationThresholds.band, 'UNAVAILABLE');
    assert.equal(missingCommDi.negotiationThresholds.reason, 'MISSING_COMMISSION');
    assert.equal(missingCommDi.recommendations.action, 'HOLD_MISSING_DATA');
  });

  it('G-02: 4-axis break-even thresholds (revenue, fuelPrice, waitingHours, detourKm) + cross-currency FX & ELECTRIC', () => {
    // 400km @ 120L/100km = 480L + 100km @ 20L/100km = 20L => 500.00 L @ 1.50 = 750.00 EUR
    // TOLL 50.00 + MAINT 125.00 + TYRE 75.00 + WAIT 50.00 + DRIVER 1000.00 + OFFICE 400.00 + BROKER 150.00 = 2600.00 EUR
    // Revenue 3000.00 => Profit 400.00
    // Marginal empty km cost = (20/100 * 1.50 = 0.30) + 0.10 + 0.25 + 0.15 = 0.80 EUR/km
    // Wait hourly cost = 25.00 EUR/h
    const baseInput = makeBaseEngineInput();
    const res = calculateTrip(baseInput);
    assert.equal(res.fuelLitres, '500.000000');
    assert.equal(res.totalCost, '2600.00');
    assert.equal(res.profit, '400.00');

    const be = computeBreakEvenThresholds({ input: baseInput, result: res });
    assert.equal(be.revenue.status, 'COMPUTED');
    assert.equal(be.revenue.value, res.breakEven);
    assert.equal(be.fuelPrice.status, 'COMPUTED');
    assert.equal(be.fuelPrice.unit, 'L');
    assert.equal(be.fuelPrice.currency, 'EUR');
    assert.equal(be.fuelPrice.currentUnitPrice, '1.50');
    assert.equal(be.fuelPrice.maxUnitPrice, '2.30');
    assert.equal(be.waitingHours.status, 'COMPUTED');
    assert.equal(be.waitingHours.hourlyCost, '25.00');
    assert.equal(be.waitingHours.maxAdditionalHours, '16.00');
    assert.equal(be.waitingHours.maxTotalHours, '18.00');
    assert.equal(be.detourKm.status, 'COMPUTED');
    assert.equal(be.detourKm.marginalCostPerKm, '0.80');
    assert.equal(be.detourKm.maxAdditionalKm, '500.00');
    assert.equal(be.detourKm.maxTotalEmptyKm, '600.00');
    assert.equal(be.detourKm.assumption, 'ASSUMES_NO_NEW_FLAT_TOLL_OR_BORDER_CROSSING');

    // Cross-currency fuel price (TRY fuel price converted via dated FX)
    const fxInput = makeBaseEngineInput({
      fuelPrice: '60.00',
      fuelPriceCurrency: 'TRY',
      exchange: [{ from: 'TRY', to: 'EUR', rate: '0.025', date: '2027-03-01', source: SRC_A, kind: 'TEST' }],
    });
    const fxRes = calculateTrip(fxInput);
    assert.equal(fxRes.profit, '400.00');
    const fxBe = computeBreakEvenThresholds({ input: fxInput, result: fxRes });
    assert.equal(fxBe.fuelPrice.currency, 'TRY');
    assert.equal(fxBe.fuelPrice.currentUnitPrice, '60.00');
    // 400 EUR / 0.025 = 16000 TRY / 500 L = +32.00 TRY/L -> 92.00 TRY/L
    assert.equal(fxBe.fuelPrice.maxUnitPrice, '92.00');

    // ELECTRIC vehicle uses purchasedKwh and KWH unit
    const evInput: EngineInput = {
      currency: 'EUR',
      date: '2027-03-01',
      revenue: '500.00',
      loadedKm: '100',
      emptyKm: '0',
      payloadKg: '500',
      driveHours: '2',
      waitHours: '0',
      vehicleDays: '1',
      configuration: 'VAN',
      curve: {
        ...syntheticP02,
        energy: 'ELECTRIC',
        configuration: 'VAN',
        unit: 'KWH_100KM',
        source: SRC_A,
        points: [
          { kg: '0', consumption: '20' },
          { kg: '1000', consumption: '24' },
        ],
      },
      electricityPrice: '0.50',
      chargingEfficiency: '0.8',
      auxiliaryKwh: '2',
      fuelSource: SRC_A,
      commission: '0',
      commissionSource: SRC_A,
      tollIncludesCrossings: false,
      exchange: [],
      lines: [
        { category: 'TOLL', status: 'NOT_APPLICABLE', reason: 'Free' },
        { category: 'DRIVER', status: 'ESTIMATED', quantity: '2', unit: 'h', unitPrice: '20.00', currency: 'EUR', source: SRC_A },
        { category: 'MAINT', status: 'ESTIMATED', quantity: '100', unit: 'km', unitPrice: '0.10', currency: 'EUR', source: SRC_A },
        { category: 'TYRE', status: 'ESTIMATED', quantity: '100', unit: 'km', unitPrice: '0.05', currency: 'EUR', source: SRC_A },
        { category: 'OFFICE', status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: '30.00', currency: 'EUR', source: SRC_A },
      ],
    };
    const evRes = calculateTrip(evInput);
    assert.equal(evRes.purchasedKwh, '30.000000');
    const evBe = computeBreakEvenThresholds({ input: evInput, result: evRes });
    assert.equal(evBe.fuelPrice.unit, 'KWH');
    assert.equal(evBe.fuelPrice.status, 'COMPUTED');
    assert.ok(decimal(evBe.fuelPrice.maxUnitPrice!).gt('0.50'));
  });

  it('G-03: negative profit (ALREADY_UNPROFITABLE) and zero-division / missing-rate guards (UNAVAILABLE)', () => {
    // Profit = -150.00 (Revenue 2450.00, Cost 2600.00 -> commission 122.50, nonComm 2450 -> cost = 2572.50;
    // pick revenue = 2442.11 => comm = 122.11, nonComm = 2450 => total = 2572.11 => profit = -130.00,
    // or use commission: '0' and revenue: '2300.00' with nonComm = 2450.00 => profit = -150.00)
    const lossInput = makeBaseEngineInput({ revenue: '2300.00', commission: '0' });
    const lossRes = calculateTrip(lossInput);
    assert.equal(lossRes.profit, '-150.00');
    const lossBe = computeBreakEvenThresholds({ input: lossInput, result: lossRes });
    assert.equal(lossBe.revenue.status, 'ALREADY_UNPROFITABLE');
    assert.equal(lossBe.fuelPrice.status, 'ALREADY_UNPROFITABLE');
    assert.equal(lossBe.fuelPrice.maxUnitPrice, null);
    assert.equal(lossBe.waitingHours.status, 'ALREADY_UNPROFITABLE');
    assert.equal(lossBe.waitingHours.maxAdditionalHours, null);
    assert.equal(lossBe.detourKm.status, 'ALREADY_UNPROFITABLE');
    assert.equal(lossBe.detourKm.maxAdditionalKm, null);
    assert.equal(lossBe.requiredProfitRecovery, '150.00');

    // Zero fuelLitres (0 km) & DRIVER unit='day' without hourly WAIT -> UNAVAILABLE (never Infinity/NaN)
    const zeroInput = makeBaseEngineInput({
      loadedKm: '0',
      emptyKm: '0',
      lines: [
        { category: 'ADBLUE', status: 'NOT_APPLICABLE', reason: 'N/A' },
        { category: 'TOLL', status: 'NOT_APPLICABLE', reason: 'N/A' },
        { category: 'MAINT', status: 'NOT_APPLICABLE', reason: 'N/A' },
        { category: 'TYRE', status: 'NOT_APPLICABLE', reason: 'N/A' },
        { category: 'DRIVER', status: 'ESTIMATED', quantity: '1', unit: 'day', unitPrice: '500.00', currency: 'EUR', source: SRC_A },
        { category: 'OFFICE', status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: '400.00', currency: 'EUR', source: SRC_A },
      ],
    });
    const zeroRes = calculateTrip(zeroInput);
    assert.equal(zeroRes.fuelLitres, '0.000000');
    const zeroBe = computeBreakEvenThresholds({ input: zeroInput, result: zeroRes });
    assert.equal(zeroBe.fuelPrice.status, 'UNAVAILABLE');
    assert.equal(zeroBe.fuelPrice.maxUnitPrice, null);
    assert.equal(zeroBe.waitingHours.status, 'UNAVAILABLE');
    assert.equal(zeroBe.waitingHours.reason, 'WAIT_HOURLY_COST_UNAVAILABLE');
    assert.equal(zeroBe.detourKm.status, 'COMPUTED'); // empty curve(0)=20 L/100km * 1.50 = 0.30 EUR/km

    // Missing FX for cross-currency fuelPrice -> FX_MISSING
    const missingFxBe = computeBreakEvenThresholds({
      input: makeBaseEngineInput({ fuelPriceCurrency: 'TRY', exchange: [] }),
      result: calculateTrip(makeBaseEngineInput()),
    });
    assert.equal(missingFxBe.fuelPrice.status, 'UNAVAILABLE');
    assert.equal(missingFxBe.fuelPrice.reason, 'FX_MISSING');
  });

  it('G-06: multi-stop & partial-load allocation across WEIGHT, VOLUME_M3, PALLETS, LDM, PLANNED_TONNE_KM, PLANNED_LDM_KM', () => {
    const loads = [
      { id: 'L1', weightKg: 6000, volumeM3: 12, pallets: 10, loadingMetres: 4.2, shipment: { loadingMetres: 4.2 } },
      { id: 'L2', weightKg: 4000, volumeM3: 20, pallets: 12, loadingMetres: 5.8, shipment: { loadingMetres: 5.8 } },
      { id: 'L3', weightKg: 2000, volumeM3: 8, pallets: 4, loadingMetres: 3.0, shipment: { loadingMetres: 3.0 } },
    ];
    const common = '1000.03';

    for (const basis of ['WEIGHT', 'VOLUME_M3', 'PALLETS', 'LDM'] as const) {
      const alloc = allocatePlanCost(common, loads, basis);
      assert.equal(alloc.reason, undefined);
      assert.equal(alloc.unallocated, '0.00');
      const sum = Object.values(alloc.shares).reduce((acc, s) => acc.add(s), decimal(0));
      assert.equal(money(sum.add(alloc.unallocated)), common, `${basis} cent invariant`);
    }

    // PLANNED_TONNE_KM & PLANNED_LDM_KM along stop order
    const order = ['PL1', 'PL2', 'DL1', 'PL3', 'DL2', 'DL3'];
    const onboardKg = [0, 6000, 10000, 4000, 6000, 2000];
    const roads = {
      source: 'LIVE_PROVIDER' as const,
      blocked: false,
      legs: order.map((stop, idx) => ({
        stop,
        payloadKg: onboardKg[idx],
        km: [25, 40, 80, 30, 50, 60][idx],
        minutes: 45,
        provider: 'HERE',
        snapshotId: null,
        toll: null,
        fuelCost: null,
        geometry: [],
        status: 'VERIFIED_TRUCK_ROUTE',
      })),
    };

    for (const basis of ['PLANNED_TONNE_KM', 'PLANNED_LDM_KM'] as const) {
      const alloc = allocatePlanCost(common, loads, basis, order, roads);
      assert.equal(alloc.reason, undefined);
      assert.equal(alloc.unallocated, '0.00');
      const sum = Object.values(alloc.shares).reduce((acc, s) => acc.add(s), decimal(0));
      assert.equal(money(sum.add(alloc.unallocated)), common, `${basis} cent invariant`);
    }

    // Missing dimension -> BASIS_DIMENSION_MISSING and full amount unallocated
    const missingVol = allocatePlanCost(
      common,
      [loads[0], { ...loads[1], volumeM3: null }, loads[2]],
      'VOLUME_M3',
    );
    assert.equal(missingVol.reason, 'BASIS_DIMENSION_MISSING');
    assert.equal(missingVol.unallocated, common);
    assert.deepEqual(missingVol.shares, {});

    const missingLdm = allocatePlanCost(
      common,
      [loads[0], { ...loads[1], loadingMetres: null, shipment: {} }, loads[2]],
      'PLANNED_LDM_KM',
      order,
      roads,
    );
    assert.equal(missingLdm.reason, 'BASIS_DIMENSION_MISSING');
    assert.equal(missingLdm.unallocated, common);

    // Multi-stop partial load profitability + marginal acceptance floor
    const multi = allocateMultiStopPartialLoads({
      jobs: [
        { ...loads[0], revenue: '750.00', currency: 'TRY', taxBasis: 'NET', directCost: '150.00' },
        { ...loads[1], revenue: '650.00', currency: 'TRY', taxBasis: 'NET', directCost: '100.00' },
        { ...loads[2], revenue: '350.00', currency: 'TRY', taxBasis: 'NET', directCost: '50.00' },
      ],
      commonCost: common,
      basis: 'VOLUME_M3',
      commissionRate: '0.05',
    });
    assert.equal(multi.comparable, true);
    assert.equal(multi.totalDirectCost, '300.00');
    assert.equal(multi.totalCost, '1300.03');
    const sumAlloc = multi.loads.reduce((acc, l) => acc.add(l.totalAllocatedCost!), decimal(0));
    assert.equal(money(sumAlloc.add(multi.unallocated)), '1300.03');
    assert.equal(multi.loads[0].marginalAcceptanceFloor, money(decimal('150.00').div('0.95')));

    // costManifest with VOLUME_M3 basis preserves share alignment
    const cm = costManifest(
      [
        { id: 'L1', price: '750.00', currency: 'TRY', taxBasis: 'NET', weightKg: 6000, volumeM3: 12 },
        { id: 'L2', price: '650.00', currency: 'TRY', taxBasis: 'NET', weightKg: 4000, volumeM3: 20 },
      ],
      {
        currency: 'TRY',
        taxBasis: 'NET',
        unitPrice: '40',
        priceUnit: 'L',
        auxiliaryPer100Km: '0',
        otherPerKm: '1',
        fixed: '100',
        service: '50',
        source: 'fixture',
      },
      { ...syntheticP02, source: SRC_A },
      [{ payloadKg: 10000, km: 100, toll: '20', day: '2027-03-01' }],
      { durationMinutes: 120, payloadKg: 24000, allocationBasis: 'VOLUME_M3' },
    );
    assert.ok(cm);
    assert.equal(cm.estimate.unallocated, '0.00');
    assert.ok(decimal(cm.estimate.shares.L2).gt(cm.estimate.shares.L1));
  });

  it('G-07: cost behavior matrix, sensitivity monotonicity, and risk-adjusted profitability invariants', () => {
    const behavior = classifyCostBehavior([
      { category: 'OFFICE', status: 'ESTIMATED', unit: 'trip', amount: '100.00' },
      { category: 'TRACTOR_DEPRECIATION', status: 'ESTIMATED', unit: 'trip', amount: '200.00' },
      { category: 'DRIVER', status: 'ESTIMATED', unit: 'day', amount: '300.00' },
      { category: 'ALLOWANCE', status: 'ESTIMATED', unit: 'day', amount: '50.00' },
      { category: 'TOLL', status: 'ESTIMATED', unit: 'trip', amount: '80.00' },
      { category: 'PARK', status: 'ESTIMATED', unit: 'trip', amount: '20.00' },
      { category: 'FUEL', status: 'ESTIMATED', unit: 'L', amount: '500.00' },
      { category: 'MAINT', status: 'ESTIMATED', unit: 'km', amount: '60.00' },
      { category: 'WAIT', status: 'ESTIMATED', unit: 'h', amount: '40.00' },
      { category: 'BROKER', status: 'ESTIMATED', unit: 'EUR', amount: '150.00' },
    ]);
    assert.equal(behavior.fixedPeriodTotal, '650.00');
    assert.equal(behavior.semiFixedTripTotal, '100.00');
    assert.equal(behavior.incrementalVariableTotal, '600.00');
    assert.equal(behavior.commissionTotal, '150.00');
    assert.equal(behavior.driverClassification, 'FIXED_DAY_OR_SALARY');

    const baseInput = makeBaseEngineInput();
    const sens = analyzeTripSensitivity(baseInput);
    assert.ok(decimal(sens.bestCase.profit!).gte(sens.baseCase.profit!));
    assert.ok(decimal(sens.baseCase.profit!).gte(sens.worstCase.profit!));
    assert.deepEqual(
      sens.drivers.map(d => d.parameter),
      ['FUEL_PRICE', 'EMPTY_KM', 'WAIT_HOURS', 'REVENUE', 'TOLL', 'FX_RATE'],
    );

    const riskDefault = evaluateRiskAdjustedProfitability({
      bestCase: sens.bestCase,
      baseCase: sens.baseCase,
      worstCase: sens.worstCase,
      evidence: 'A',
    });
    assert.equal(riskDefault.assumptionsSource, 'UNVERIFIED_DEFAULT_WEIGHTS');
    assert.equal(riskDefault.calibrated, false);
    assert.equal(riskDefault.isHypothetical, true);
    assert.equal(riskDefault.realizedSavingsAllowed, false);
    const weightSum = decimal(riskDefault.weights.best)
      .add(riskDefault.weights.base)
      .add(riskDefault.weights.worst);
    assert.equal(weightSum.toFixed(6), '1.000000');
    assert.ok(decimal(riskDefault.expectedProfit!).gte(sens.worstCase.profit!));
    assert.ok(decimal(riskDefault.expectedProfit!).lte(sens.bestCase.profit!));

    assert.throws(
      () =>
        evaluateRiskAdjustedProfitability({
          bestCase: sens.bestCase,
          baseCase: sens.baseCase,
          worstCase: sens.worstCase,
          weights: { best: '0.20', base: '0.50', worst: '0.25' },
        }),
      /INVALID_RISK_WEIGHTS/,
    );
  });

  it('G-09: hypothetical outputs never enter REALIZED savings, decimal precision holds at 1e12/0.005, and contracts validate', () => {
    const baseInput = makeBaseEngineInput();
    const res = calculateTrip(baseInput);
    const di = evaluateDecisionIntelligence({ input: baseInput, result: res });

    // Schema validation
    decisionIntelligenceSummarySchema.parse(di);
    calculationResult.parse({ ...res, decisionIntelligence: di });
    assert.equal(pilotDecisionOutcomeSchema.parse('ACCEPTED_CONDITIONAL_WAIT'), 'ACCEPTED_CONDITIONAL_WAIT');

    // Backward compatibility: existing schemas accept payloads without new optional fields
    assert.ok(
      matchingEconomicSchema.safeParse({
        comparable: true,
        economicScope: 'FULL',
        syntheticDistanceUsed: false,
        routeConfidence: 'VERIFIED_TRUCK_ROUTE',
        currency: 'EUR',
        listingCurrency: 'EUR',
        revenue: '1000.00',
        fuelLitres: '100.000000',
        knownCost: '700.00',
        totalCost: '700.00',
        profit: '300.00',
        margin: '0.300000',
        breakEven: '700.00',
        targetRevenue: '850.00',
        costPerKm: '1.40',
        profitPerKm: '0.60',
        profitPerDay: '300.00',
        vehicleDays: '1.00',
        coverage: 'FULL',
        evidence: 'A',
        missingCategories: [],
        estimateId: null,
        estimateFresh: false,
        explanations: [],
      }).success,
    );
    assert.ok(
      returnEconomicsSchema.safeParse({
        comparable: false,
        economicScope: 'UNAVAILABLE',
        currency: 'EUR',
        revenueWithoutReturn: null,
        revenueWithReturn: null,
        costWithoutReturn: null,
        costWithReturn: null,
        outboundLegCost: null,
        emptyReturnLegCost: null,
        returnLoadedLegCost: null,
        incrementalRevenue: null,
        incrementalCost: null,
        incrementalProfit: null,
        incrementalFuelLitres: null,
        incrementalKm: null,
        savedEmptyKm: null,
        incrementalCommission: null,
        incrementalVehicleDays: null,
        fullTripProfit: null,
        missingReasons: [],
        doubleCountingChecked: true,
      }).success,
    );
    assert.ok(routeEconomicSummarySchema.shape.costBehavior.isOptional());
    assert.ok(routeEconomicsComparisonRowSchema.shape.breakEvenSummary.isOptional());
    assert.ok(pilotDecisionEvaluateResponseSchema.shape.riskAdjusted.isOptional());
    assert.ok(manifestView.shape.allocationBasis.isOptional());

    // Hypothetical guard in Savings Radar: even if someone passes a hypothetical R3 saving as REALIZED without server evidence, REALIZED stays 0.00
    assert.equal(di.isHypothetical, true);
    assert.equal(di.realizedSavingsAllowed, false);
    const radar = evaluateSavingsRadar([
      {
        savingsEventKey: 'r3-hypothetical-counter',
        kind: 'REALIZED',
        amount: di.negotiationThresholds.targetMarginRate ?? '100.00',
        serverBaselineSnapshotId: null,
        completedTripActualId: null,
        ledgerReconciled: false,
      },
    ]);
    assert.equal(radar.realized, '0.00');
    assert.equal(radar.downgradedToHypothetical, 1);

    // High-scale & 0.005 rounding precision test (no Number() drift)
    const hugeBehavior = classifyCostBehavior([
      { category: 'OFFICE', status: 'ESTIMATED', unit: 'trip', amount: '1000000000000.00' },
      { category: 'FUEL', status: 'ESTIMATED', unit: 'L', amount: '2000000000000.01' },
      { category: 'TOLL', status: 'ESTIMATED', unit: 'trip', amount: '0.00' },
    ]);
    const hugeNeg = computeNegotiationThresholds({
      costBehavior: hugeBehavior,
      commission: '0.05',
      targetMargin: '0.15',
      offeredRevenue: '3750000000000.01',
    });
    const expectedBreakEven = decimal('3000000000000.01').div('0.95').toFixed(2);
    assert.equal(hugeNeg.fullCostBreakEvenRate, expectedBreakEven);

    // 0.005 half-up check in allocateCommon & thresholds
    const halfUpAlloc = allocatePlanCost('0.01', [
      { id: 'A', weightKg: 1 },
      { id: 'B', weightKg: 1 },
    ]);
    assert.equal(decimal(halfUpAlloc.shares.A).add(halfUpAlloc.shares.B).toFixed(2), '0.01');
  });
});
