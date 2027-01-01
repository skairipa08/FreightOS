import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  calculateTrip,
  decimal,
  evaluateDecisionIntelligence,
  evaluateSavingsRadar,
  syntheticP02,
  type EngineInput,
} from '@freightos/cpie';
import {
  matchingEconomicSchema,
  pilotDecisionEvaluateInputSchema,
  pilotDecisionEvaluateResponseSchema,
  pilotDecisionOutcomeSchema,
  returnEconomicsSchema,
  routeEconomicSummarySchema,
  type CostInput,
  type RouteLeg,
  type Source,
  type TollSummary,
} from '@freightos/contracts';
import {
  evaluateCandidatePair,
  evaluateConditionalWaitScenario,
  evaluateEconomics,
  evaluatePilotDecision,
  evaluateReturnLoadCandidate,
  evaluateReturnLoadEconomics,
  rankCandidates,
  rankReturnLoadCandidates,
  type LocationEvaluationResult,
  type MatchingDriverInput,
  type MatchingFinanceContext,
  type MatchingListingInput,
  type MatchingVehicleInput,
} from '@freightos/matching';
import { buildEconomicScenarios, evaluateAlternativeEconomics } from '@freightos/routing';

const NOW_ISO = '2027-03-01T08:00:00.000Z';
const CARRIER_ORG = '10000000-0000-4000-8000-000000000001';
const SHIPPER_ORG = '20000000-0000-4000-8000-000000000002';
const SRC_A: Source = { label: 'Verified Source', evidence: 'A' };

function makeListing(
  overrides: Partial<Omit<MatchingListingInput, 'terms'>> & { terms?: Partial<MatchingListingInput['terms']> } = {},
): MatchingListingInput {
  const { terms: termOverrides, ...rest } = overrides;
  return {
    id: '40000000-0000-4000-8000-000000000201',
    organizationId: SHIPPER_ORG,
    recipientId: null,
    owner: { id: SHIPPER_ORG, name: 'Shipper', verified: true },
    status: 'PUBLISHED',
    version: 1,
    publishedAt: '2027-02-28T10:00:00.000Z',
    saved: false,
    ...rest,
    terms: {
      title: 'Istanbul -> Munich',
      originCountry: 'TR',
      originCity: 'Istanbul',
      destinationCountry: 'DE',
      destinationCity: 'Munich',
      pickup: { start: '2027-03-02T08:00:00.000Z', end: '2027-03-02T12:00:00.000Z' },
      delivery: { start: '2027-03-05T08:00:00.000Z', end: '2027-03-05T16:00:00.000Z' },
      category: 'Industrial',
      description: 'Palletized',
      weightKg: 15000,
      volumeM3: 60,
      pallets: 24,
      vehicleType: 'TRACTOR',
      trailerKind: 'CURTAINSIDER',
      mode: 'FTL',
      temperatureC: null,
      adr: false,
      equipment: 'Curtainsider',
      price: '3200.00',
      currency: 'EUR',
      taxBasis: 'NET',
      paymentDays: 30,
      deadline: '2027-03-01T18:00:00.000Z',
      conditions: null,
      originAddress: null,
      destinationAddress: null,
      contact: null,
      privateNote: null,
      ...termOverrides,
    },
  };
}

function makeTractor(overrides: Partial<MatchingVehicleInput> = {}): MatchingVehicleInput {
  return {
    id: '50000000-0000-4000-8000-000000000201',
    organizationId: CARRIER_ORG,
    plate: '34 M2 01',
    type: 'TRACTOR',
    status: 'AVAILABLE',
    archivedAt: null,
    payloadKg: 24000,
    volumeM3: null,
    pallets: null,
    equipment: 'CURTAINSIDER',
    lastKnownCity: 'Istanbul',
    lastKnownCountry: 'TR',
    locationRecordedAt: NOW_ISO,
    locationSource: 'MANUAL',
    ...overrides,
  };
}

function makeTrailer(overrides: Partial<MatchingVehicleInput> = {}): MatchingVehicleInput {
  return {
    id: '50000000-0000-4000-8000-000000000202',
    organizationId: CARRIER_ORG,
    plate: '34 M2 TRL',
    type: 'TRAILER',
    status: 'AVAILABLE',
    archivedAt: null,
    payloadKg: 24000,
    volumeM3: 90,
    pallets: 33,
    equipment: 'CURTAINSIDER',
    trailerKind: 'CURTAINSIDER',
    ...overrides,
  };
}

function makeDriver(): MatchingDriverInput {
  return {
    id: '60000000-0000-4000-8000-000000000201',
    organizationId: CARRIER_ORG,
    firstName: 'Can',
    lastName: 'Yilmaz',
    status: 'AVAILABLE',
    archivedAt: null,
    licenseClass: 'CE',
    licenseExpires: '2029-01-01',
  };
}

function makeFullFinance(overrides: Partial<MatchingFinanceContext> = {}): MatchingFinanceContext {
  const lines: CostInput[] = [
    { category: 'ADBLUE', status: 'ESTIMATED', quantity: '20', unit: 'L', unitPrice: '0.60', currency: 'EUR', source: SRC_A },
    { category: 'TOLL', status: 'ESTIMATED', quantity: '1800', unit: 'km', unitPrice: '0.18', currency: 'EUR', source: SRC_A },
    { category: 'DRIVER', status: 'ESTIMATED', quantity: '30', unit: 'h', unitPrice: '20.00', currency: 'EUR', source: SRC_A },
    { category: 'MAINT', status: 'ESTIMATED', quantity: '1800', unit: 'km', unitPrice: '0.09', currency: 'EUR', source: SRC_A },
    { category: 'TYRE', status: 'ESTIMATED', quantity: '1800', unit: 'km', unitPrice: '0.04', currency: 'EUR', source: SRC_A },
    { category: 'INSURANCE', status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: '80.00', currency: 'EUR', source: SRC_A },
    { category: 'OFFICE', status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: '100.00', currency: 'EUR', source: SRC_A },
  ];
  return {
    currency: 'EUR',
    date: '2027-03-01',
    curve: { ...syntheticP02, source: SRC_A },
    fuelPrice: '1.50',
    fuelPriceCurrency: 'EUR',
    fuelSource: SRC_A,
    commission: '0.05',
    commissionSource: SRC_A,
    targetMargin: '0.15',
    lines,
    exchange: [],
    ...overrides,
  };
}

describe('Wave 2 M2 · Matching, Pilot Decision & Routing Bridge Decision Intelligence', () => {
  it('evaluateEconomics populates decisionIntelligence and preserves cached existingEstimate fields without data loss', () => {
    const location: LocationEvaluationResult = {
      vehicleCity: 'Istanbul',
      vehicleCountry: 'TR',
      recordedAt: NOW_ISO,
      source: 'MANUAL',
      distanceKind: 'USER_PROVIDED',
      emptyKm: 50,
      emptyKmExplicitZero: false,
      loadedKm: 1750,
      corridorMatch: 'ROAD_DISTANCE_KNOWN',
      timingVerified: false,
      score0To1: 0.9,
    };
    const finance = makeFullFinance();
    const computed = evaluateEconomics({
      listing: makeListing(),
      vehicle: makeTractor(),
      trailer: makeTrailer(),
      location,
      options: {
        nowIso: NOW_ISO,
        organizationId: CARRIER_ORG,
        manualLoadedKm: '1750',
        manualEmptyKm: '50',
        finance,
      },
    });
    matchingEconomicSchema.parse(computed);
    assert.equal(computed.decisionIntelligenceVersion, '0.2.0');
    assert.ok(computed.costBehavior);
    assert.ok(computed.negotiationThresholds);
    assert.ok(computed.breakEvenThresholds);
    assert.ok(computed.recommendations);
    assert.equal(computed.negotiationThresholds.isHypothetical, true);
    assert.equal(computed.negotiationThresholds.realizedSavingsAllowed, false);

    // Build exact DecisionIntelligenceSummary for cache roundtrip check
    const sampleInput: EngineInput = {
      currency: 'EUR',
      date: '2027-03-01',
      revenue: '3200.00',
      loadedKm: '1750',
      emptyKm: '50',
      payloadKg: '15000',
      driveHours: '25',
      waitHours: '2',
      vehicleDays: '3.33',
      configuration: 'TRACTOR_TRAILER',
      curve: { ...syntheticP02, source: SRC_A },
      fuelPrice: '1.50',
      fuelPriceCurrency: 'EUR',
      fuelSource: SRC_A,
      commission: '0.05',
      commissionSource: SRC_A,
      targetMargin: '0.15',
      lines: finance.lines!,
      exchange: [],
      tollIncludesCrossings: false,
    };
    const sampleCalc = calculateTrip(sampleInput);
    const di = evaluateDecisionIntelligence({ input: sampleInput, result: sampleCalc });
    const calibration = {
      proposalId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      versionNumber: 2,
      targetScope: 'CONSUMPTION_MULTIPLIER' as const,
      value: '1.060000',
      vehicleId: null,
    };

    const cached = evaluateEconomics({
      listing: makeListing(),
      vehicle: makeTractor(),
      trailer: makeTrailer(),
      location,
      options: {
        nowIso: NOW_ISO,
        organizationId: CARRIER_ORG,
        manualLoadedKm: '1750',
        manualEmptyKm: '50',
        finance: {
          ...finance,
          appliedCalibrations: [calibration],
          existingEstimate: {
            id: '90000000-0000-4000-8000-000000000901',
            listingVersion: 1,
            vehicleId: makeTractor().id,
            trailerId: makeTrailer().id,
            currency: 'EUR',
            fxSnapshot: [],
            fuelLitres: sampleCalc.fuelLitres,
            profit: sampleCalc.profit,
            totalCost: sampleCalc.totalCost,
            margin: sampleCalc.margin,
            breakEven: sampleCalc.breakEven,
            targetRevenue: sampleCalc.targetRevenue,
            costPerKm: sampleCalc.costPerKm,
            profitPerKm: sampleCalc.profitPerKm,
            profitPerDay: sampleCalc.profitPerDay,
            coverage: 'FULL',
            evidence: 'A',
            fresh: true,
            appliedCalibrations: [calibration],
            decisionIntelligence: di,
          },
        },
      },
    });
    assert.equal(cached.estimateFresh, true);
    assert.equal(cached.fuelLitres, sampleCalc.fuelLitres);
    assert.equal(cached.breakEven, sampleCalc.breakEven);
    assert.equal(cached.targetRevenue, sampleCalc.targetRevenue);
    assert.equal(cached.costPerKm, sampleCalc.costPerKm);
    assert.equal(cached.profitPerKm, sampleCalc.profitPerKm);
    assert.deepEqual(cached.appliedCalibrations, [calibration]);
    assert.deepEqual(cached.negotiationThresholds, di.negotiationThresholds);
    assert.deepEqual(cached.breakEvenThresholds, di.breakEvenThresholds);
    assert.deepEqual(cached.costBehavior, di.costBehavior);
    assert.deepEqual(cached.recommendations, di.recommendations);

    // Mismatched appliedCalibrations invalidates cached existingEstimate
    const staleCalibration = evaluateEconomics({
      listing: makeListing(),
      vehicle: makeTractor(),
      trailer: makeTrailer(),
      location,
      options: {
        nowIso: NOW_ISO,
        organizationId: CARRIER_ORG,
        manualLoadedKm: '1750',
        manualEmptyKm: '50',
        finance: {
          ...finance,
          appliedCalibrations: [{ ...calibration, versionNumber: 3, value: '1.120000' }],
          existingEstimate: {
            id: '90000000-0000-4000-8000-000000000901',
            listingVersion: 1,
            vehicleId: makeTractor().id,
            trailerId: makeTrailer().id,
            currency: 'EUR',
            fxSnapshot: [],
            profit: sampleCalc.profit,
            totalCost: sampleCalc.totalCost,
            margin: sampleCalc.margin,
            profitPerDay: sampleCalc.profitPerDay,
            coverage: 'FULL',
            evidence: 'A',
            fresh: true,
            appliedCalibrations: [calibration],
          },
        },
      },
    });
    assert.equal(staleCalibration.estimateFresh, false);
  });

  it('evaluateReturnLoadEconomics computes breakEvenDetourKm, breakEvenFuelPrice, incrementalFloorRate & costBehavior', () => {
    const returnListing = makeListing({
      id: '40000000-0000-4000-8000-000000000202',
      terms: {
        title: 'Munich -> Istanbul Return',
        originCity: 'Munich',
        originCountry: 'DE',
        destinationCity: 'Istanbul',
        destinationCountry: 'TR',
        pickup: { start: '2027-03-05T18:00:00.000Z', end: '2027-03-05T22:00:00.000Z' },
        delivery: { start: '2027-03-08T12:00:00.000Z', end: '2027-03-08T18:00:00.000Z' },
        deadline: '2027-03-05T12:00:00.000Z',
        price: '2400.00',
      },
    });

    const ret = evaluateReturnLoadEconomics({
      listing: returnListing,
      vehicle: makeTractor({ lastKnownCity: 'Munich', lastKnownCountry: 'DE' }),
      trailer: makeTrailer(),
      location: {
        vehicleCity: 'Munich',
        vehicleCountry: 'DE',
        recordedAt: NOW_ISO,
        source: 'MANUAL',
        distanceKind: 'USER_PROVIDED',
        emptyKm: 40,
        emptyKmExplicitZero: false,
        loadedKm: 1800,
        corridorMatch: 'ROAD_DISTANCE_KNOWN',
        timingVerified: false,
        score0To1: 0.9,
      },
      options: {
        nowIso: NOW_ISO,
        organizationId: CARRIER_ORG,
        manualLoadedKm: '1800',
        manualEmptyKm: '40',
        returnPostEmptyKm: '0',
        baselineLoadedKm: '1800',
        baselineEmptyKm: '100',
        baselineEmptyReturnKm: '1800',
        baselinePayloadKg: 15000,
        baselineTrip: {
          id: '70000000-0000-4000-8000-000000000201',
          originCity: 'Istanbul',
          originCountry: 'TR',
          destinationCity: 'Munich',
          destinationCountry: 'DE',
          plannedPickup: '2027-03-02T08:00:00.000Z',
          plannedDelivery: '2027-03-05T16:00:00.000Z',
          revenue: '3200.00',
          currency: 'EUR',
          payloadKg: 15000,
          loadedKm: '1800',
          emptyKm: '100',
          emptyReturnKm: '1800',
          driveHours: '26',
          waitHours: '4',
          vehicleDays: '3.33',
        },
        finance: makeFullFinance(),
      },
    });

    returnEconomicsSchema.parse(ret);
    assert.equal(ret.comparable, true);
    assert.equal(ret.isHypothetical, true);
    assert.equal(ret.realizedSavingsAllowed, false);
    assert.ok(ret.costBehavior);
    assert.ok(ret.negotiationThresholds);
    assert.ok(ret.breakEvenThresholds);
    assert.ok(ret.incrementalFloorRate !== null && decimal(ret.incrementalFloorRate).gt(0));
    assert.ok(ret.breakEvenDetourKm !== null && decimal(ret.breakEvenDetourKm).gt(0));
    assert.ok(ret.breakEvenFuelPrice !== null && decimal(ret.breakEvenFuelPrice).gt('1.50'));
  });

  it('G-04: conditional wait scenario evaluates pure math, UNKNOWN_NOT_ASSUMED_ZERO for missing parking fee, and EU 561 daily rest rule', () => {
    // 1. Exact G-04 pure math check
    const g04 = evaluateConditionalWaitScenario({
      waitHours: '8',
      qualifiesAsDailyRest: false,
      emptyReturnBaselineProfit: '120.00',
      grossReturnFoundProfit: '310.00',
      waitParkingFee: '0.00',
      waitHourlyDriverCost: '15.00',
      currency: 'EUR',
      day: '2027-03-01',
    });
    assert.equal(g04.waitCost, '120.00');
    assert.equal(g04.unconditionalReturnFoundProfit, '190.00');
    assert.equal(g04.waitFailureFallbackProfit, '0.00');
    assert.equal(g04.expectedRiskAdjustedProfit, '95.00');
    assert.equal(g04.successProbability, '0.50');
    assert.equal(g04.assumptionsSource, 'UNVERIFIED_DEFAULT_PROBABILITY');
    assert.equal(g04.calibrated, false);
    assert.equal(g04.isHypothetical, true);
    assert.equal(g04.realizedSavingsAllowed, false);

    // 2. Missing parking fee -> UNAVAILABLE (UNKNOWN_NOT_ASSUMED_ZERO)
    const missingPark = evaluateConditionalWaitScenario({
      waitHours: '8',
      qualifiesAsDailyRest: false,
      emptyReturnBaselineProfit: '120.00',
      grossReturnFoundProfit: '310.00',
      waitHourlyDriverCost: '15.00',
      currency: 'EUR',
      day: '2027-03-01',
    });
    assert.equal(missingPark.waitCost, null);
    assert.ok(missingPark.missingWaitInputs.includes('WAIT_PARKING_FEE'));
    assert.equal(missingPark.expectedRiskAdjustedProfit, null);

    // 3. Integrated evaluatePilotDecision with 4th scenario CONDITIONAL_WAIT_FOR_RETURN + EU 561 daily rest check
    assert.equal(pilotDecisionOutcomeSchema.parse('ACCEPTED_CONDITIONAL_WAIT'), 'ACCEPTED_CONDITIONAL_WAIT');
    const baseCtx = {
      vehicle: makeTractor(),
      trailer: makeTrailer(),
      vehiclePlate: '34 M2 01',
      trailerPlate: '34 M2 TRL',
      curve: { ...syntheticP02, source: SRC_A },
      adBlue: { ratio: '0.05', price: '0.60', currency: 'EUR' as const, source: SRC_A },
      maintenancePerKm: '0.09',
      tyresPerKm: '0.04',
      commission: '0',
      commissionSource: SRC_A,
      companyFixedLines: [
        { category: 'OFFICE' as const, status: 'ESTIMATED' as const, quantity: '1', unit: 'trip', unitPrice: '20.00', currency: 'EUR' as const, source: SRC_A },
      ],
      evaluatedAtIso: NOW_ISO,
    };

    const makePilotWaitInput = (waitHours: string, qualifiesAsDailyRest: boolean, extra: Record<string, unknown> = {}) =>
      pilotDecisionEvaluateInputSchema.parse({
        vehicleId: makeTractor().id,
        trailerId: makeTrailer().id,
        startingCity: 'Gemlik',
        startingCountry: 'TR',
        finalDestinationCity: 'Gebze',
        finalDestinationCountry: 'TR',
        horizonStartAt: '2027-03-01T06:00:00Z',
        horizonEndAt: '2027-03-02T18:00:00Z',
        currency: 'EUR',
        fuelPrice: '1.50',
        driverHourlyCost: '15.00',
        outboundTrip: {
          label: 'Outbound',
          pickupCity: 'Gemlik',
          pickupCountry: 'TR',
          deliveryCity: 'Gebze',
          deliveryCountry: 'TR',
          payloadKg: 15000,
          revenue: '600.00',
          currency: 'EUR',
          pickupWindowStart: '2027-03-01T06:00:00Z',
          deliveryWindowEnd: '2027-03-01T12:00:00Z',
          approachRoadKm: '0',
          loadedRoadKm: '300',
          postDeliveryEmptyRoadKm: '0',
          driveHours: '5.0',
          waitHours: '0',
          tollAmount: '20.00',
          isConfirmedContract: true,
        },
        emptyReturnRoadKm: '300',
        emptyReturnDriveHours: '4.5',
        emptyReturnTollAmount: '20.00',
        returnOffer: {
          label: 'Low Immediate Return',
          pickupCity: 'Gebze',
          pickupCountry: 'TR',
          deliveryCity: 'Gemlik',
          deliveryCountry: 'TR',
          payloadKg: 15000,
          revenue: '250.00',
          currency: 'EUR',
          pickupWindowStart: '2027-03-01T12:30:00Z',
          deliveryWindowEnd: '2027-03-01T18:00:00Z',
          approachRoadKm: '10',
          loadedRoadKm: '290',
          postDeliveryEmptyRoadKm: '0',
          driveHours: '5.0',
          waitHours: '0',
          tollAmount: '20.00',
        },
        alternativeOffer: {
          label: 'Alternative Return',
          pickupCity: 'Tuzla',
          pickupCountry: 'TR',
          deliveryCity: 'Gemlik',
          deliveryCountry: 'TR',
          payloadKg: 15000,
          revenue: '260.00',
          currency: 'EUR',
          pickupWindowStart: '2027-03-01T12:30:00Z',
          deliveryWindowEnd: '2027-03-01T18:00:00Z',
          approachRoadKm: '15',
          loadedRoadKm: '295',
          postDeliveryEmptyRoadKm: '0',
          driveHours: '5.0',
          waitHours: '0',
          tollAmount: '20.00',
        },
        conditionalWait: {
          waitHours,
          qualifiesAsDailyRest,
          expectedReturnRevenue: '900.00',
          expectedLoadedKm: '290',
          expectedApproachKm: '10',
          expectedPostEmptyKm: '0',
          expectedDriveHours: '5.0',
          expectedTollAmount: '20.00',
          waitParkingFee: '15.00',
          waitHourlyDriverCost: '10.00',
          successProbability: '0.80',
        },
        nextConfirmedJob: {
          label: 'Next Confirmed Contract',
          originCity: 'Gemlik',
          originCountry: 'TR',
          pickupEarliestAt: '2027-03-02T03:00:00Z',
          pickupLatestAt: '2027-03-02T06:00:00Z',
          approachDriveHours: '0.5',
          confirmedRevenue: '1000.00',
          estimatedVariableCost: '400.00',
        },
        driverHistoryKnown: true,
        ...extra,
      });

    // Total drive = 5.0 + 5.0 + 0.5 = 10.5h (630 min > 540 min => triggers 11h = 660 min daily rest if wait doesn't qualify).
    // With waitHours = '9', qualifiesAsDailyRest = true:
    // totalElapsed = 630 + 540 (9h wait) + 90 (2*45m breaks) + 0 (daily rest satisfied!) = 1260 min = 21h -> ETA 2027-03-02T03:00Z (slack +180 min -> FEASIBLE_VERIFIED!)
    const restQualifiedRes = evaluatePilotDecision(makePilotWaitInput('9', true), baseCtx);
    pilotDecisionEvaluateResponseSchema.parse(restQualifiedRes);
    assert.equal(restQualifiedRes.scenarios.length, 4);
    const cwRest = restQualifiedRes.scenarios.find(s => s.scenarioKey === 'CONDITIONAL_WAIT_FOR_RETURN')!;
    assert.equal(cwRest.nextJobFeasibility.status, 'FEASIBLE_VERIFIED');
    assert.ok(cwRest.nextJobFeasibility.reasons.includes('CONDITIONAL_WAIT_COUNTED_AS_DAILY_REST'));
    assert.equal(cwRest.conditionalWaitDetails?.assumptionsSource, 'EXPLICIT_USER_PROBABILITY');
    assert.equal(restQualifiedRes.recommendedScenarioKey, 'CONDITIONAL_WAIT_FOR_RETURN');
    assert.equal(restQualifiedRes.recommendations?.action, 'WAIT_CONDITIONAL');

    // With waitHours = '8', qualifiesAsDailyRest = true (< 9h! Cannot count as daily rest -> 660m daily rest STILL added -> INFEASIBLE!)
    const shortWaitRes = evaluatePilotDecision(makePilotWaitInput('8', true), baseCtx);
    const cwShort = shortWaitRes.scenarios.find(s => s.scenarioKey === 'CONDITIONAL_WAIT_FOR_RETURN')!;
    assert.ok(cwShort.nextJobFeasibility.reasons.includes('CONDITIONAL_WAIT_NOT_DAILY_REST'));
    assert.equal(cwShort.nextJobFeasibility.status, 'INFEASIBLE');
  });

  it('G-05: nextConfirmedJob computes monetary opportunity cost, FX/taxBasis guards, and flips recommendation to REJECT_OR_RETURN_EMPTY', () => {
    const ctx = {
      vehicle: makeTractor(),
      trailer: makeTrailer(),
      vehiclePlate: '34 M2 01',
      trailerPlate: '34 M2 TRL',
      curve: { ...syntheticP02, source: SRC_A },
      adBlue: { ratio: '0.05', price: '0.60', currency: 'EUR' as const, source: SRC_A },
      maintenancePerKm: '0.09',
      tyresPerKm: '0.04',
      commission: '0',
      commissionSource: SRC_A,
      companyFixedLines: [
        { category: 'OFFICE' as const, status: 'ESTIMATED' as const, quantity: '1', unit: 'trip', unitPrice: '20.00', currency: 'EUR' as const, source: SRC_A },
      ],
      evaluatedAtIso: NOW_ISO,
    };

    // Outbound 2h, Empty return 1h (total 3h -> arrives 09:00Z, slack vs 10:15Z = +75m -> FEASIBLE_VERIFIED).
    // Return offer takes 3h (total 5h -> arrives 11:00Z, slack vs 10:15Z = -45m -> INFEASIBLE!).
    const g05Input = pilotDecisionEvaluateInputSchema.parse({
      vehicleId: makeTractor().id,
      trailerId: makeTrailer().id,
      startingCity: 'Gemlik',
      startingCountry: 'TR',
      finalDestinationCity: 'Gebze',
      finalDestinationCountry: 'TR',
      horizonStartAt: '2027-03-01T06:00:00Z',
      horizonEndAt: '2027-03-01T18:00:00Z',
      currency: 'EUR',
      taxBasis: 'NET',
      fuelPrice: '1.50',
      driverHourlyCost: '15.00',
      outboundTrip: {
        label: 'Outbound',
        pickupCity: 'Gemlik',
        pickupCountry: 'TR',
        deliveryCity: 'Gebze',
        deliveryCountry: 'TR',
        payloadKg: 15000,
        revenue: '400.00',
        currency: 'EUR',
        pickupWindowStart: '2027-03-01T06:00:00Z',
        deliveryWindowEnd: '2027-03-01T08:00:00Z',
        approachRoadKm: '0',
        loadedRoadKm: '100',
        postDeliveryEmptyRoadKm: '0',
        driveHours: '2.0',
        waitHours: '0',
        tollAmount: '10.00',
        isConfirmedContract: true,
      },
      emptyReturnRoadKm: '50',
      emptyReturnDriveHours: '1.0',
      emptyReturnTollAmount: '5.00',
      returnOffer: {
        label: 'Late Return Offer',
        pickupCity: 'Gebze',
        pickupCountry: 'TR',
        deliveryCity: 'Gemlik',
        deliveryCountry: 'TR',
        payloadKg: 15000,
        revenue: '350.00',
        currency: 'EUR',
        pickupWindowStart: '2027-03-01T08:00:00Z',
        deliveryWindowEnd: '2027-03-01T11:00:00Z',
        approachRoadKm: '20',
        loadedRoadKm: '100',
        postDeliveryEmptyRoadKm: '0',
        driveHours: '3.0',
        waitHours: '0',
        tollAmount: '15.00',
      },
      nextConfirmedJob: {
        label: 'Confirmed Port Contract',
        originCity: 'Gemlik',
        originCountry: 'TR',
        pickupEarliestAt: '2027-03-01T09:30:00Z',
        pickupLatestAt: '2027-03-01T11:00:00Z',
        approachDriveHours: '0',
        confirmedRevenue: '1000.00',
        currency: 'EUR',
        taxBasis: 'NET',
        estimatedVariableCost: '400.00',
        latePenaltyAmount: '150.00',
      },
      driverHistoryKnown: true,
    });

    const res = evaluatePilotDecision(g05Input, ctx);
    const emptySc = res.scenarios.find(s => s.scenarioKey === 'RETURN_EMPTY')!;
    const retSc = res.scenarios.find(s => s.scenarioKey === 'ACCEPT_RETURN_OFFER')!;

    assert.equal(emptySc.nextJobFeasibility.status, 'FEASIBLE_VERIFIED');
    assert.equal(emptySc.nextJobOpportunityCost?.status, 'NONE');
    assert.equal(emptySc.nextJobOpportunityCost?.totalOpportunityCost, '0.00');

    assert.equal(retSc.nextJobFeasibility.status, 'INFEASIBLE');
    assert.equal(retSc.nextJobFeasibility.slackMinutes, -45);
    assert.equal(retSc.nextJobOpportunityCost?.status, 'MISSED_CONFIRMED_TRIP');
    assert.equal(retSc.nextJobOpportunityCost?.estimatedLostContribution, '600.00');
    assert.equal(retSc.nextJobOpportunityCost?.penaltyOrReplacementCost, '150.00');
    assert.equal(retSc.nextJobOpportunityCost?.totalOpportunityCost, '750.00');
    assert.equal(
      retSc.nextJobOpportunityCost?.opportunityAdjustedIncrementalProfit,
      decimal(retSc.incrementalContributionProfit!).sub('750.00').toFixed(2),
    );
    assert.equal(
      retSc.nextJobOpportunityCost?.opportunityAdjustedProfit,
      decimal(retSc.totalTripProfit!).sub('750.00').toFixed(2),
    );
    assert.equal(res.recommendedScenarioKey, 'RETURN_EMPTY');
    assert.equal(res.recommendations?.action, 'REJECT_OR_RETURN_EMPTY');

    // Missing nextConfirmedJob economics -> UNAVAILABLE_ECONOMICS (never assumed 0!)
    const missingEconRes = evaluatePilotDecision(
      {
        ...g05Input,
        nextConfirmedJob: {
          label: 'Confirmed Port Contract',
          originCity: 'Gemlik',
          originCountry: 'TR',
          pickupEarliestAt: '2027-03-01T09:30:00Z',
          pickupLatestAt: '2027-03-01T10:15:00Z',
          approachDriveHours: '0',
        },
      },
      ctx,
    );
    const retMissingEcon = missingEconRes.scenarios.find(s => s.scenarioKey === 'ACCEPT_RETURN_OFFER')!;
    assert.equal(retMissingEcon.nextJobOpportunityCost?.status, 'UNAVAILABLE_ECONOMICS');
    assert.equal(retMissingEcon.nextJobOpportunityCost?.reason, 'NEXT_JOB_ECONOMICS_MISSING');
    assert.equal(retMissingEcon.nextJobOpportunityCost?.totalOpportunityCost, null);

    // Missing FX -> FX_MISSING
    const fxMissingRes = evaluatePilotDecision(
      {
        ...g05Input,
        nextConfirmedJob: {
          ...g05Input.nextConfirmedJob!,
          currency: 'TRY',
        },
      },
      ctx,
    );
    assert.equal(fxMissingRes.scenarios[1].nextJobOpportunityCost?.status, 'UNAVAILABLE_ECONOMICS');
    assert.equal(fxMissingRes.scenarios[1].nextJobOpportunityCost?.reason, 'FX_MISSING');

    // TaxBasis mismatch -> TAX_BASIS_MISMATCH
    const taxMismatchRes = evaluatePilotDecision(
      {
        ...g05Input,
        nextConfirmedJob: {
          ...g05Input.nextConfirmedJob!,
          taxBasis: 'GROSS',
        },
      },
      ctx,
    );
    assert.equal(taxMismatchRes.scenarios[1].nextJobOpportunityCost?.status, 'UNAVAILABLE_ECONOMICS');
    assert.equal(taxMismatchRes.scenarios[1].nextJobOpportunityCost?.reason, 'TAX_BASIS_MISMATCH');
  });

  it('G-07 & routing cpie-bridge: buildEconomicScenarios removes +28 magic constant and evaluateAlternativeEconomics adds costBehavior + breakEvenSummary', () => {
    const baseToll: TollSummary = {
      coverageStatus: 'VERIFIED_PRICED',
      currency: 'EUR',
      knownTotalAmount: '40.00',
      completeTotalAmount: '40.00',
      cashOutflowAdditionalAmount: '40.00',
      accountingAllocatedAmount: '40.00',
      verifiedFreeRoadKm: 0,
      unknownTollKm: 0,
      doubleCountCheckPassed: true,
      vignetteDeduplicatedCount: 0,
      countryTotals: [
        {
          countryCode: 'TR',
          distanceKm: 200,
          tollRoadKm: 150,
          freeRoadKm: 50,
          unknownTollKm: 0,
          knownAmount: '40.00',
          currency: 'EUR',
          coverageStatus: 'VERIFIED_PRICED',
        },
      ],
      events: [
        {
          chargeEventId: 'ev-1',
          chargeKey: 'k-1',
          country: 'TR',
          operator: 'KGM',
          chargeType: 'DISTANCE_TOLL',
          segmentId: null,
          crossingAt: null,
          vehicleClass: '4',
          amount: '40.00',
          currency: 'EUR',
          normalizedAmount: '40.00',
          normalizedCurrency: 'EUR',
          taxBasis: 'NET',
          tariffVersion: '2027-01',
          source: 'FIXTURE',
          calculatedAt: NOW_ISO,
          coverageStatus: 'VERIFIED_PRICED',
          vignetteOwnership: 'NOT_APPLICABLE',
          vignetteValidityWindow: null,
          additionalCashOutflow: '40.00',
          accountingAllocatedAmount: '40.00',
          isParentSummary: false,
          manualOverride: null,
        },
      ],
      missingCountries: [],
    };
    const loc = {
      id: null,
      kind: 'CITY_COUNTRY' as const,
      source: 'MANUAL',
      precision: 'GATE_EXACT' as const,
      geocodingProvider: null,
      verificationStatus: 'VERIFIED' as const,
      updatedAt: null,
      countryCode: 'TR',
      city: 'Istanbul',
      postalCode: null,
      timeZone: 'Europe/Istanbul',
      confidence: 1,
      originalAddress: null,
      normalizedAddress: null,
      lat: 41,
      lng: 29,
      gateLat: 41,
      gateLng: 29,
      gateOperationalOffsetM: 0,
      doorToDoorVerified: true,
      approximateWarning: false,
      alternatives: [],
    };
    const leg: RouteLeg = {
      legId: 'leg-1',
      legKind: 'LOADED_HAUL',
      sequence: 0,
      origin: loc,
      destination: loc,
      payloadKg: 15000,
      isLoaded: true,
      vehicleProfileHash: 'h1',
      distanceKm: 200,
      drivingMinutes: 180,
      calendarDurationMinutes: 200,
      departureAt: NOW_ISO,
      arrivalAt: '2027-03-01T11:20:00.000Z',
      driverRestIncluded: false,
      deliveryFeasibilityStatus: 'MEETS_WINDOW_VERIFIED',
      geometry: [],
      geometryFingerprint: 'fp-1',
      countryBreakdown: [
        { countryCode: 'TR', distanceKm: 200, drivingMinutes: 180, tollAmount: '40.00', currency: 'EUR', coverageStatus: 'VERIFIED_PRICED' },
      ],
      segments: [],
      tollSummary: baseToll,
      restrictions: {
        height: 'CHECKED_CLEAR',
        width: 'CHECKED_CLEAR',
        length: 'CHECKED_CLEAR',
        totalWeight: 'CHECKED_CLEAR',
        axleLoad: 'CHECKED_CLEAR',
        truckBan: 'CHECKED_CLEAR',
        adrTunnel: 'CHECKED_CLEAR',
        lowEmissionZone: 'CHECKED_CLEAR',
        timeDependentBan: 'CHECKED_CLEAR',
        temporaryClosure: 'CHECKED_CLEAR',
        seasonalRestriction: 'CHECKED_CLEAR',
        vehicleRestrictionsChecked: true,
        legalClearanceConfirmed: true,
        checkedDimensions: ['HEIGHT'],
        unknownDimensions: [],
        violations: [],
        warnings: [],
        legalComplianceDisclaimer: 'NOT_FULL_LEGAL_COMPLIANCE',
      },
      providerId: 'FIXTURE',
      providerVersion: '1',
      dataSourceKind: 'FIXTURE_SYNTHETIC',
    };

    const econ = evaluateAlternativeEconomics({
      legs: [leg],
      tollSummary: baseToll,
      revenue: '1200.00',
      revenueCurrency: 'EUR',
      finance: {
        currency: 'EUR',
        date: '2027-03-01',
        curve: { ...syntheticP02, source: SRC_A },
        configuration: 'TRACTOR_TRAILER',
        fuelPrice: '1.50',
        fuelPriceCurrency: 'EUR',
        fuelSource: SRC_A,
        commission: '0.05',
        commissionSource: SRC_A,
        targetMargin: '0.15',
        lines: [
          { category: 'ADBLUE', status: 'NOT_APPLICABLE', reason: 'N/A' },
          { category: 'MAINT', status: 'ESTIMATED', quantity: '200', unit: 'km', unitPrice: '0.10', currency: 'EUR', source: SRC_A },
          { category: 'TYRE', status: 'ESTIMATED', quantity: '200', unit: 'km', unitPrice: '0.05', currency: 'EUR', source: SRC_A },
          { category: 'DRIVER', status: 'ESTIMATED', quantity: '3.33', unit: 'h', unitPrice: '20.00', currency: 'EUR', source: SRC_A },
          { category: 'OFFICE', status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: '100.00', currency: 'EUR', source: SRC_A },
        ],
        exchange: [],
      },
      evaluatedAt: NOW_ISO,
      providerLabel: 'FIXTURE',
      isFixture: true,
    });
    routeEconomicSummarySchema.parse(econ);
    assert.equal(econ.decisionIntelligenceVersion, '0.2.0');
    assert.ok(econ.costBehavior);
    assert.ok(econ.breakEvenSummary);
    assert.equal(econ.costBehavior.fixedPeriodTotal, '100.00');
    assert.equal(econ.costBehavior.semiFixedTripTotal, '40.00');

    // With explicit driverHourlyCost = 20.00: PESSIMISTIC adds exactly 20.00 (NOT magic 28!)
    const withDriver = buildEconomicScenarios({
      baseSummary: econ,
      departureAtIso: NOW_ISO,
      baseCalendarMinutes: 200,
      environmentalFuelImpact: null,
      trafficDelayMinutes: 20,
      borderWaitMinutes: 0,
      driverHourlyCost: '20.00',
      waitHourlyCost: null,
    })!;
    assert.equal(
      decimal(withDriver[2].totalCost!).sub(withDriver[0].totalCost!).toFixed(2),
      '20.00',
    );
    assert.ok(!withDriver[2].assumptions.includes('UNAVAILABLE_DRIVER_RATE'));

    // Without driverHourlyCost / waitHourlyCost: +60 min time buffer only, 0.00 monetary delay buffer, UNAVAILABLE_DRIVER_RATE logged
    const withoutDriver = buildEconomicScenarios({
      baseSummary: econ,
      departureAtIso: NOW_ISO,
      baseCalendarMinutes: 200,
      environmentalFuelImpact: null,
      trafficDelayMinutes: 20,
      borderWaitMinutes: 0,
      driverHourlyCost: null,
      waitHourlyCost: null,
    })!;
    assert.equal(withoutDriver[2].totalCost, withoutDriver[0].totalCost);
    assert.equal(withoutDriver[2].totalCalendarMinutes, 200 + 60 + Math.round(20 * 0.3));
    assert.ok(withoutDriver[2].assumptions.includes('UNAVAILABLE_DRIVER_RATE'));
  });

  it('G-09: VIEWER redaction, hypothetical != realized guard, and 1e12/0.005 Decimal precision across ranker, return-loads & cpie-bridge', () => {
    // 1. VIEWER redaction in evaluateEconomics & evaluateReturnLoadEconomics & evaluatePilotDecision
    const viewerEcon = evaluateEconomics({
      listing: makeListing(),
      vehicle: makeTractor(),
      trailer: makeTrailer(),
      location: {
        vehicleCity: 'Istanbul',
        vehicleCountry: 'TR',
        recordedAt: NOW_ISO,
        source: 'MANUAL',
        distanceKind: 'USER_PROVIDED',
        emptyKm: 50,
        emptyKmExplicitZero: false,
        loadedKm: 1750,
        corridorMatch: 'ROAD_DISTANCE_KNOWN',
        timingVerified: false,
        score0To1: 0.9,
      },
      options: {
        nowIso: NOW_ISO,
        organizationId: CARRIER_ORG,
        manualLoadedKm: '1750',
        manualEmptyKm: '50',
        finance: makeFullFinance({ restrictedByRole: true }),
      },
    });
    assert.equal(viewerEcon.profit, null);
    assert.equal(viewerEcon.negotiationThresholds, null);
    assert.equal(viewerEcon.breakEvenThresholds, null);
    assert.equal(viewerEcon.costBehavior, null);
    assert.equal(viewerEcon.recommendations, null);

    const viewerPilot = evaluatePilotDecision(
      pilotDecisionEvaluateInputSchema.parse({
        vehicleId: makeTractor().id,
        trailerId: makeTrailer().id,
        startingCity: 'Gemlik',
        startingCountry: 'TR',
        finalDestinationCity: 'Gebze',
        finalDestinationCountry: 'TR',
        horizonStartAt: '2027-03-01T06:00:00Z',
        horizonEndAt: '2027-03-01T18:00:00Z',
        currency: 'EUR',
        fuelPrice: '1.50',
        driverHourlyCost: '15.00',
        outboundTrip: {
          label: 'Outbound',
          pickupCity: 'Gemlik',
          pickupCountry: 'TR',
          deliveryCity: 'Gebze',
          deliveryCountry: 'TR',
          payloadKg: 15000,
          revenue: '400.00',
          currency: 'EUR',
          pickupWindowStart: '2027-03-01T06:00:00Z',
          deliveryWindowEnd: '2027-03-01T08:00:00Z',
          approachRoadKm: '0',
          loadedRoadKm: '100',
          postDeliveryEmptyRoadKm: '0',
          driveHours: '2.0',
          waitHours: '0',
          tollAmount: '10.00',
        },
        emptyReturnRoadKm: '50',
        emptyReturnDriveHours: '1.0',
        emptyReturnTollAmount: '5.00',
      }),
      {
        vehicle: makeTractor(),
        trailer: makeTrailer(),
        vehiclePlate: '34 M2 01',
        trailerPlate: '34 M2 TRL',
        curve: { ...syntheticP02, source: SRC_A },
        restrictedByRole: true,
        evaluatedAtIso: NOW_ISO,
      },
    );
    assert.equal(viewerPilot.redactedByRole, true);
    assert.equal(viewerPilot.riskAdjusted, null);
    assert.equal(viewerPilot.recommendations, null);
    assert.equal(viewerPilot.scenarios[0].negotiationThresholds, null);
    assert.equal(viewerPilot.scenarios[0].breakEvenThresholds, null);
    assert.equal(viewerPilot.scenarios[0].nextJobOpportunityCost, null);

    // 2. Hypothetical outputs never enter REALIZED savings
    const radar = evaluateSavingsRadar([
      {
        savingsEventKey: 'm2-opp-cost',
        kind: 'REALIZED',
        amount: '750.00',
        serverBaselineSnapshotId: null,
        completedTripActualId: null,
        ledgerReconciled: false,
      },
    ]);
    assert.equal(radar.realized, '0.00');
    assert.equal(radar.downgradedToHypothetical, 1);

    // 3. 1e16+ scale Decimal sorting precision (Number() loses 0.01 precision above 2^53)
    const baseCand = evaluateCandidatePair({
      listing: makeListing({ id: '40000000-0000-4000-8000-000000000301' }),
      vehicle: makeTractor(),
      trailer: makeTrailer(),
      driver: makeDriver(),
      openTrips: [],
      options: {
        nowIso: NOW_ISO,
        organizationId: CARRIER_ORG,
        manualLoadedKm: '100',
        manualEmptyKm: '0',
        finance: makeFullFinance(),
      },
    });
    const highScaleA = {
      ...baseCand,
      listing: { ...baseCand.listing, id: '40000000-0000-4000-8000-000000000302' },
      economic: { ...baseCand.economic, comparable: true, economicScope: 'FULL' as const, profit: '9007199254740992.00' },
    };
    const highScaleB = {
      ...baseCand,
      listing: { ...baseCand.listing, id: '40000000-0000-4000-8000-000000000303' },
      economic: { ...baseCand.economic, comparable: true, economicScope: 'FULL' as const, profit: '9007199254740992.01' },
    };
    const rankedHighScale = rankCandidates({
      candidates: [highScaleA, highScaleB],
      sortBy: 'total_profit',
    });
    assert.equal(rankedHighScale.items[0].listing.id, highScaleB.listing.id);

    const baseRet = evaluateReturnLoadCandidate({
      listing: makeListing({ id: '40000000-0000-4000-8000-000000000304' }),
      vehicle: makeTractor({ lastKnownCity: 'Munich', lastKnownCountry: 'DE' }),
      trailer: makeTrailer(),
      driver: makeDriver(),
      openTrips: [],
      options: { nowIso: NOW_ISO, organizationId: CARRIER_ORG },
    });
    const retLow = {
      ...baseRet,
      listing: { ...baseRet.listing, id: '40000000-0000-4000-8000-000000000305' },
      returnMatch: { ...baseRet.returnMatch, corridorAlignment: 'EXACT_TARGET_CITY' as const },
      returnEconomics: {
        ...baseRet.returnEconomics,
        comparable: true,
        economicScope: 'FULL' as const,
        incrementalProfit: '9007199254740992.00',
      },
    };
    const retHigh = {
      ...baseRet,
      listing: { ...baseRet.listing, id: '40000000-0000-4000-8000-000000000306' },
      returnMatch: { ...baseRet.returnMatch, corridorAlignment: 'EXACT_TARGET_CITY' as const },
      returnEconomics: {
        ...baseRet.returnEconomics,
        comparable: true,
        economicScope: 'FULL' as const,
        incrementalProfit: '9007199254740992.01',
      },
    };
    const rankedRet = rankReturnLoadCandidates([retLow, retHigh]);
    assert.equal(rankedRet[0].listing.id, retHigh.listing.id);

    // 4. buildEconomicScenarios 1e16+ Decimal precision (no Number() drift)
    const hugeScenarios = buildEconomicScenarios({
      baseSummary: {
        comparable: true,
        economicScope: 'FULL',
        currency: 'EUR',
        revenue: '9007199254741992.01',
        fuelLitres: '100.00',
        fuelCost: '150.00',
        tollCost: '40.00',
        knownCost: '1000.00',
        totalCost: '1000.00',
        profit: '9007199254740992.01',
        margin: '0.9999',
        breakEven: '1000.00',
        targetRevenue: '1200.00',
        costPerKm: '5.00',
        profitPerKm: '45035996273704.96',
        profitPerDay: '9007199254740992.01',
        vehicleDays: '1.00',
        coverage: 'FULL',
        evidence: 'A',
        missingCategories: [],
        explanations: [],
        lines: [],
        countryAllocation: [
          {
            countryCode: 'TR',
            distanceKm: 200,
            distanceShareRatio: '1.0000',
            directTollAmount: '40.00',
            allocatedFuelAmount: '150.00',
            allocatedFixedAndTimeAmount: '810.00',
            totalAllocatedAmount: '1000.00',
            currency: 'EUR',
            allocationMethod: 'PROPORTIONAL_BY_ROAD_KM_AND_DIRECT_COUNTRY_TOLL',
            allocatedOnlyNotAddedToTotal: true,
          },
        ],
        redactedByRole: false,
      },
      departureAtIso: NOW_ISO,
      baseCalendarMinutes: 200,
      environmentalFuelImpact: null,
      trafficDelayMinutes: 0,
      borderWaitMinutes: 0,
      driverHourlyCost: '0.01',
      waitHourlyCost: null,
    })!;
    assert.equal(hugeScenarios[0].profit, '9007199254740992.01');
    assert.equal(hugeScenarios[2].profit, '9007199254740992.00');
  });
});
