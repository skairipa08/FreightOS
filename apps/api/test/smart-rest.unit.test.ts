import assert from 'node:assert/strict';
import test from 'node:test';
import {
  REST_AMENITY_CODES,
  smartRestPlanRequestSchema,
  smartRestPlanResponseSchema,
} from '@freightos/contracts';
import {
  OutsideTurkeyCoverageError,
  createValhallaDetourMeasurer,
  getAllTrRestFacilities,
  getDriverRuleset,
  locatePointOnRoute,
  planSmartRestStops,
  queryTrRestFacilities,
  simulateDriverHours,
} from '@freightos/routing';

// Real corridor points along O-4 / Ankara-Istanbul highway (strictly inside TR)
const IST_TO_ANKARA_GEOM: Array<[number, number]> = [
  [29.376, 40.822], // Tuzla / İstanbul
  [29.941, 40.766], // İzmit
  [30.394, 40.756], // Sakarya
  [31.156, 40.844], // Düzce
  [31.606, 40.735], // Bolu
  [32.192, 40.665], // Gerede
  [32.648, 40.214], // Kızılcahamam
  [32.859, 39.933], // Ankara
];

test('SMART-REST-01: nationwide TR OSM catalog is strictly TR-only and truthful', () => {
  const facilities = getAllTrRestFacilities();
  assert.ok(facilities.length >= 850, `Expected >=850 TR facilities, got ${facilities.length}`);

  const provinces = new Set<number>();
  let verifiedHgv = 0;
  let knownCap = 0;
  for (const fac of facilities) {
    assert.equal(fac.countryCode, 'TR');
    assert.ok(fac.provincePlateCode >= 1 && fac.provincePlateCode <= 81);
    assert.equal(fac.sourceKind, 'STATIC_OSM');
    assert.equal(fac.availabilityStatus, 'UNAVAILABLE');
    assert.equal(fac.availableSpaces, null);
    assert.equal(fac.reservationSupported, false);
    if (fac.hgvSuitable) {
      verifiedHgv += 1;
      assert.equal(fac.hgvSuitability, 'VERIFIED_OSM_HGV');
    } else {
      assert.notEqual(fac.hgvSuitability, 'VERIFIED_OSM_HGV');
    }
    if (fac.totalSpaces !== null) knownCap += 1;
    provinces.add(fac.provincePlateCode);
    // Strict TR-ONLY-01 geographic bounds (Bulgaria/neighboring border leaks excluded)
    assert.ok(fac.lat >= 35.8 && fac.lat <= 42.2, `Lat out of TR bounds: ${fac.lat}`);
    assert.ok(fac.lng >= 25.5 && fac.lng <= 44.9, `Lng out of TR bounds: ${fac.lng}`);
    assert.ok(!/Тир Паркинг/i.test(fac.name), `Unexpected excluded BG facility: ${fac.name}`);
  }
  assert.ok(provinces.size >= 70, `Expected >=70 provinces, got ${provinces.size}`);
  assert.ok(verifiedHgv >= 40, `Expected >=40 verified HGV facilities, got ${verifiedHgv}`);
  assert.ok(knownCap >= 15, `Expected >=15 facilities with explicit capacity, got ${knownCap}`);

  const queried = queryTrRestFacilities({ provincePlateCode: 34, onlyVerifiedHgv: true, limit: 20 });
  assert.ok(queried.items.length >= 1);
  for (const item of queried.items) {
    assert.equal(item.provincePlateCode, 34);
    assert.equal(item.hgvSuitable, true);
    assert.equal(item.amenities.length + item.unknownAmenities.length, REST_AMENITY_CODES.length);
  }
});

test('SMART-REST-01: TR_KTY_M98 enforces conservative 9h domestic daily cap with no 10h extension', () => {
  const rules = getDriverRuleset('TR_KTY_M98', '2026-12-31');
  assert.equal(rules.continuousDriveLimitMin, 270);
  assert.equal(rules.mandatoryBreakMin, 45);
  assert.equal(rules.dailyDriveRegularMin, 540);
  assert.equal(rules.dailyDriveExtendedMin, 540);
  assert.equal(rules.maxExtendedDaysPerWeek, 0);
  assert.equal(rules.weeklyDriveLimitMin, 3240);
  assert.equal(rules.fortnightlyDriveLimitMin, 5400);
  assert.equal(rules.dailyRestRegularMin, 660);
  assert.equal(rules.dailyRestReducedMin, 540);
  assert.equal(rules.weeklyRestRegularMin, 1440);

  // 10h domestic driving MUST trigger a daily rest after 9h (540 min)
  const sim = simulateDriverHours({
    departureAtUtc: '2026-12-31T06:00:00Z',
    driverState: {
      regime: 'TR_KTY_M98',
      regimeSelected: true,
      historyKnown: true,
      multiManning: false,
      multiManningKnown: true,
      fortnightlyDrivingKnown: true,
      fortnightlyDrivingUsedMinutes: 0,
      drivingSinceLastBreakMinutes: 0,
      dailyDrivingUsedMinutes: 0,
      weeklyDrivingUsedMinutes: 0,
      extendedDailyDrivingUsedThisWeek: 0,
      reducedDailyRestsUsedSinceWeeklyRest: 0,
      hoursSinceLastWeeklyRest: 0,
      allowSplitBreak15Plus30: false,
    },
    segments: [
      { segmentId: 'seg-1', countryCode: 'TR', drivingMinutes: 600, trafficDelayMinutes: 0, waitMinutes: 0 },
    ],
  });
  assert.equal(sim.summary.complianceStatus, 'COMPLIANT_VERIFIED');
  assert.ok(sim.summary.scheduledEvents.some(e => e.kind === 'MANDATORY_BREAK_45M'));
  assert.ok(sim.summary.scheduledEvents.some(e => e.kind === 'DAILY_REST_REDUCED_9H' || e.kind === 'DAILY_REST_11H'));
  assert.ok(sim.summary.warnings.includes('TR_KTY_M98_DOMESTIC_CEILING_9H_DAILY_NO_10H_EXTENSION'));
});

test('SMART-REST-01: unknown driver history never claims legal compliance and missing detour stays UNAVAILABLE', async () => {
  const req = smartRestPlanRequestSchema.parse({
    departureAtUtc: '2026-12-31T08:00:00Z',
    legs: [
      {
        legId: 'leg-ist-ank',
        countryCode: 'TR',
        distanceKm: 440,
        drivingMinutes: 330,
        trafficDelayMinutes: 15,
        waitMinutes: 0,
        geometry: IST_TO_ANKARA_GEOM,
      },
    ],
    driverState: {
      regime: 'TR_KTY_M98',
      historyKnown: false,
    },
    measureRoadDetours: false,
  });

  const plan = await planSmartRestStops(req);
  smartRestPlanResponseSchema.parse(plan);

  assert.equal(plan.historyKnown, false);
  assert.equal(plan.planStatus, 'UNVERIFIED_MISSING_DRIVER_HISTORY');
  assert.equal(plan.parkingGuaranteed, false);
  assert.equal(plan.driverComplianceGuaranteed, false);
  assert.equal(plan.liveParkingFeedAvailable, false);
  assert.ok(plan.scheduledStops.length >= 1);
  assert.equal(plan.scheduledStops[0].event.kind, 'MANDATORY_BREAK_45M');
  assert.equal(plan.economics.totalBreakMinutes, 45);
  assert.equal(plan.economics.totalJourneyMinutes, 330 + 15 + 45);
  assert.equal(plan.economics.detourMeasurementStatus, 'UNAVAILABLE');
  assert.equal(plan.economics.totalVerifiedDetourKm, null);
  assert.equal(plan.economics.parkingFeeStatus, 'UNKNOWN_NOT_ASSUMED_ZERO');

  if (plan.scheduledStops[0].recommendedStop) {
    assert.equal(plan.scheduledStops[0].recommendedStop.detour.source, 'UNAVAILABLE');
    assert.equal(plan.scheduledStops[0].recommendedStop.detour.detourKm, null);
    assert.equal(plan.scheduledStops[0].recommendedStop.availabilityStatus, 'UNAVAILABLE');
  }
});

test('SMART-REST-01: recalculates stop ETA/count on driver history change and enforces manual override warnings', async () => {
  const baseReq = {
    departureAtUtc: '2026-12-31T08:00:00Z',
    promisedDeliveryAtUtc: '2026-12-31T14:00:00Z',
    legs: [
      {
        legId: 'leg-ist-ank',
        countryCode: 'TR',
        distanceKm: 440,
        drivingMinutes: 300,
        trafficDelayMinutes: 0,
        waitMinutes: 0,
        geometry: IST_TO_ANKARA_GEOM,
      },
    ],
    vehicle: {
      vehicleType: 'TRACTOR' as const,
      heightMm: 4150,
      lengthMm: 17200,
      grossKg: 40000,
      adrClass: 'CLASS_3',
      fuelLPer100Km: 32,
    },
    fuelPriceTryPerLitre: 45,
    driverCostPerHourTry: 300,
    parkingFeeKnownTry: 120,
    baseDrivingCpieTry: 12000,
    baseCpieScope: 'FULL' as const,
    measureRoadDetours: true,
  };

  // Fresh verified driver: 1 break of 45m -> 345m total -> meets 14:00 (360m window)
  const freshPlan = await planSmartRestStops(
    smartRestPlanRequestSchema.parse({
      ...baseReq,
      driverState: {
        regime: 'TR_KTY_M98',
        regimeSelected: true,
        historyKnown: true,
        multiManning: false,
        multiManningKnown: true,
        fortnightlyDrivingKnown: true,
        fortnightlyDrivingUsedMinutes: 0,
        drivingSinceLastBreakMinutes: 0,
        dailyDrivingUsedMinutes: 0,
      },
    }),
    {
      measureDetours: async ({ candidates }) => ({
        gatewayStatus: 'USED',
        detours: Object.fromEntries(
          candidates.map((c, idx) => [
            c.facilityId,
            { detourKm: idx === 0 ? 2.5 : 8.0, detourMinutes: idx === 0 ? 4 : 11, approachKm: idx === 0 ? 1.2 : 4.0, approachMinutes: idx === 0 ? 2 : 6, source: 'VALHALLA_ROAD' as const },
          ]),
        ),
      }),
    },
  );
  assert.equal(freshPlan.deliveryWindow.status, 'MEETS_WINDOW');
  assert.equal(freshPlan.economics.detourMeasurementStatus, 'COMPLETE');
  assert.equal(freshPlan.economics.totalVerifiedDetourKm, 2.5);
  assert.equal(freshPlan.economics.totalVerifiedDetourMinutes, 4);
  assert.equal(freshPlan.economics.incrementalDetourFuelTry, 36); // 2.5 * 32 / 100 * 45 = 36
  assert.equal(freshPlan.economics.incrementalBreakRestTimeCostTry, 225); // 45/60 * 300
  assert.equal(freshPlan.economics.incrementalDetourTimeCostTry, 20); // 4/60 * 300
  assert.equal(freshPlan.economics.parkingFeeStatus, 'KNOWN');
  assert.equal(freshPlan.economics.parkingFeeKnownTry, 120);
  assert.equal(freshPlan.economics.adjustedCpieScope, 'FULL');
  assert.equal(freshPlan.economics.adjustedCpieTotalTry, 12401);
  assert.equal(freshPlan.economics.doubleCountPrevented, true);

  // Vehicle ADR / oversize warnings propagated
  const recWarnings = freshPlan.scheduledStops[0]?.recommendedStop?.warnings ?? [];
  assert.ok(recWarnings.includes('ADR_PARKING_RESTRICTION_UNVERIFIED'));
  assert.ok(recWarnings.includes('OVERHEIGHT_VEHICLE_CLEARANCE_UNVERIFIED'));
  assert.ok(recWarnings.includes('OVERSIZE_VEHICLE_ACCESS_UNVERIFIED'));

  // Manual override delaying start + shortening break triggers NON_COMPLIANT_MANUAL_OVERRIDE
  const overridden = await planSmartRestStops(
    smartRestPlanRequestSchema.parse({
      ...baseReq,
      driverState: {
        regime: 'TR_KTY_M98',
        regimeSelected: true,
        historyKnown: true,
        multiManning: false,
        multiManningKnown: true,
        fortnightlyDrivingKnown: true,
        fortnightlyDrivingUsedMinutes: 0,
        drivingSinceLastBreakMinutes: 200,
        dailyDrivingUsedMinutes: 300,
      },
      manualOverrides: [
        {
          eventId: freshPlan.scheduledStops[0].event.eventId,
          overrideStartOffsetMin: 30,
          overrideDurationMin: 15,
        },
      ],
    }),
  );
  assert.equal(overridden.planStatus, 'NON_COMPLIANT_MANUAL_OVERRIDE');
  assert.ok(
    overridden.scheduledStops[0].complianceWarnings.includes('MANUAL_OVERRIDE_EXCEEDS_4H30_CONTINUOUS'),
  );
  assert.ok(
    overridden.scheduledStops[0].complianceWarnings.some(w => w.startsWith('MANUAL_OVERRIDE_DURATION_TOO_SHORT_')),
  );
});

test('SMART-REST-01: Valhalla detour measurer blocks non-loopback HTTP (SSRF guard)', async () => {
  const measurer = createValhallaDetourMeasurer({
    gatewayBaseUrl: 'http://example.com:8077',
    fetchFn: async () => {
      throw new Error('Should never fetch non-loopback HTTP');
    },
  });
  const res = await measurer({
    anchorCoord: [31.156, 40.844],
    legStartCoord: [29.376, 40.822],
    legEndCoord: [32.859, 39.933],
    candidates: getAllTrRestFacilities().slice(0, 2),
  });
  assert.equal(res.gatewayStatus, 'UNAVAILABLE');
});

test('SMART-REST-01: rejects non-TR legs and coordinates outside Türkiye (OUTSIDE_COVERAGE)', async () => {
  await assert.rejects(
    () =>
      planSmartRestStops(
        smartRestPlanRequestSchema.parse({
          departureAtUtc: '2026-12-31T08:00:00Z',
          legs: [
            {
              legId: 'de-leg',
              countryCode: 'DE',
              distanceKm: 100,
              drivingMinutes: 90,
              geometry: [[13.405, 52.52], [11.582, 48.135]],
            },
          ],
          measureRoadDetours: false,
        }),
      ),
    (err: unknown) => err instanceof OutsideTurkeyCoverageError && err.code === 'OUTSIDE_COVERAGE',
  );

  await assert.rejects(
    () =>
      planSmartRestStops(
        smartRestPlanRequestSchema.parse({
          departureAtUtc: '2026-12-31T08:00:00Z',
          legs: [
            {
              legId: 'bg-spoofed-tr',
              countryCode: 'TR',
              distanceKm: 120,
              drivingMinutes: 100,
              geometry: [[26.2, 41.7], [25.55, 42.15]], // Sofia/Svilengrad direction inside bbox but outside TR polygon
            },
          ],
          measureRoadDetours: false,
        }),
      ),
    (err: unknown) => err instanceof OutsideTurkeyCoverageError && err.code === 'OUTSIDE_COVERAGE',
  );
});

test('SMART-REST-01: re-simulates driver hours with selected road detours when crossing 9h KTY ceiling', async () => {
  const plan = await planSmartRestStops(
    smartRestPlanRequestSchema.parse({
      departureAtUtc: '2026-12-31T06:00:00Z',
      legs: [
        {
          legId: 'ist-ank-539',
          countryCode: 'TR',
          distanceKm: 891,
          drivingMinutes: 539,
          trafficDelayMinutes: 0,
          waitMinutes: 0,
          geometry: IST_TO_ANKARA_GEOM,
        },
      ],
      driverState: {
        regime: 'TR_KTY_M98',
        regimeSelected: true,
        historyKnown: true,
        multiManning: false,
        multiManningKnown: true,
        fortnightlyDrivingKnown: true,
        fortnightlyDrivingUsedMinutes: 0,
        drivingSinceLastBreakMinutes: 0,
        dailyDrivingUsedMinutes: 0,
      },
      measureRoadDetours: true,
    }),
    {
      measureDetours: async ({ candidates }) => ({
        gatewayStatus: 'USED',
        detours: Object.fromEntries(
          candidates.map(c => [c.facilityId, { detourKm: 3, detourMinutes: 4, approachKm: 1.5, approachMinutes: 2, source: 'VALHALLA_ROAD' as const }]),
        ),
      }),
    },
  );
  // Iterative replanning adds the triggered daily rest AND measures its road detour too (539 + N*4 > 540).
  assert.ok(plan.replanIterations >= 2, `Expected >=2 replan iterations, got ${plan.replanIterations}`);
  assert.ok(plan.additionalStopsTriggeredByDetour >= 1);
  assert.ok(plan.scheduledStops.some(s => s.triggeredByDetourReplan));
  assert.ok(plan.economics.totalDrivingMinutes > 540);
  assert.ok(plan.economics.totalDailyRestMinutes >= 540);
  assert.ok(plan.warnings.includes('DETOUR_EXCEEDS_DRIVING_LIMIT_ADDITIONAL_REST_REQUIRED'));
  assert.equal(plan.planStatus, 'COMPLIANT_WITH_WARNINGS');
});

test('SMART-REST-01: locates stop by arc-length progress and subtracts only elapsed waits', async () => {
  // 8 clustered points in first 0.01 deg, then 1 long edge to 32.859
  const skewedGeom: Array<[number, number]> = [
    [29.376, 40.822],
    [29.377, 40.822],
    [29.378, 40.822],
    [29.379, 40.822],
    [29.380, 40.822],
    [29.381, 40.822],
    [29.382, 40.822],
    [29.383, 40.822],
    [32.859, 39.933],
  ];
  const anchor = locatePointOnRoute(
    [{ legId: 'skew', countryCode: 'TR', distanceKm: 400, drivingMinutes: 400, trafficDelayMinutes: 0, waitMinutes: 0, geometry: skewedGeom }],
    200,
  );
  // True midpoint must be near ~31.12, NOT clustered around ~29.380
  assert.ok(anchor.anchorCoord[0] > 30.8 && anchor.anchorCoord[0] < 31.4, `Skewed anchor lng: ${anchor.anchorCoord[0]}`);

  const waitPlan = await planSmartRestStops(
    smartRestPlanRequestSchema.parse({
      departureAtUtc: '2026-12-31T06:00:00Z',
      legs: [
        { legId: 'leg-1', countryCode: 'TR', distanceKm: 300, drivingMinutes: 300, trafficDelayMinutes: 0, waitMinutes: 120, geometry: IST_TO_ANKARA_GEOM },
        { legId: 'leg-2', countryCode: 'TR', distanceKm: 200, drivingMinutes: 120, trafficDelayMinutes: 0, waitMinutes: 240, geometry: [[32.859, 39.933], [33.5, 39.8]] },
      ],
      driverState: {
        regime: 'TR_KTY_M98',
        regimeSelected: true,
        historyKnown: true,
        multiManning: false,
        multiManningKnown: true,
        fortnightlyDrivingKnown: true,
        fortnightlyDrivingUsedMinutes: 0,
      },
      measureRoadDetours: false,
    }),
  );
  // Break at 270 driving minutes on leg-1 (300 km / 300 min = 1 km/min) MUST be at km 270, unaffected by 120m wait on leg-1 or 240m wait on leg-2!
  assert.equal(waitPlan.scheduledStops[0].routeKmAtStop, 270);
});
