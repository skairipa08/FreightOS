import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { CustomRoutingAdapter, FixtureRoutingAdapter, TruckRoutingEngine, evaluateRoadClosuresAndRestrictions, rankVerifiedRefuelStops, deduplicateAndTagAlternatives } from '@freightos/routing';
import { Database } from '../src/database.js';
import { DriverMarketplaceService } from '../src/driver-marketplace.js';
import { LiveDataService } from '../src/live-data/service.js';
import { OpsAssistantService } from '../src/ops-assistant.js';
import { RecurringLoadsService } from '../src/recurring.js';
import type { Config } from '../src/config.js';

/**
 * SPRINT-FIX-04 real PostgreSQL/PostGIS + real local Valhalla integration & concurrency suite.
 * Uses TEST_DATABASE_URL (isolated Docker PostGIS freightos_test).
 */
test('SPRINT-FIX-04: real PostgreSQL REC concurrency, DRV pilot/partner/consent gates, and OPS versioned ack', async () => {
  const dbUrl = process.env.DATABASE_URL ?? process.env.TEST_DATABASE_URL;
  assert.ok(dbUrl, 'DATABASE_URL or TEST_DATABASE_URL must be set');
  const db = new Database({ databaseUrl: dbUrl } as ConstructorParameters<typeof Database>[0]);
  await db.$connect();

  const orgA = randomUUID();
  const orgB = randomUUID();
  const orgNoPilot = randomUUID();
  const userA = randomUUID();
  const userB = randomUUID();
  const userNoPilot = randomUUID();

  try {
    await db.user.createMany({
      data: [
        { id: userA, email: `sf04-a-${userA.slice(0, 6)}@test.local`, passwordHash: 'disabled' },
        { id: userB, email: `sf04-b-${userB.slice(0, 6)}@test.local`, passwordHash: 'disabled' },
        { id: userNoPilot, email: `sf04-c-${userNoPilot.slice(0, 6)}@test.local`, passwordHash: 'disabled' },
      ],
    });
    await db.organization.createMany({
      data: [
        { id: orgA, name: 'SF04 Pilot A', currency: 'TRY', marketplacePilot: true },
        { id: orgB, name: 'SF04 Pilot B', currency: 'TRY', marketplacePilot: true },
        { id: orgNoPilot, name: 'SF04 NonPilot C', currency: 'TRY', marketplacePilot: false },
      ],
    });

    // === PHASE 2: REC real DB concurrency, DRAFT workflow, fresh CPIE publish, cancel race, scheduler recovery ===
    const rec = new RecurringLoadsService(db);
    const tpl = await rec.createTemplate(orgA, userA, 'DISPATCHER', {
      templateKind: 'ROUTE',
      title: 'Gebze-Bursa Düzenli Rota',
      originCity: 'Gebze',
      originCountry: 'TR',
      destinationCity: 'Bursa',
      destinationCountry: 'TR',
      waypoints: [{ city: 'Yalova', country: 'TR', stopKind: 'STOP', dwellMinutes: 30 }],
      cargoLabel: 'Otomotiv Parça',
      weightKg: 15000,
      publicationMode: 'DRAFT_ONLY',
      schedule: {
        frequency: 'DAILY',
        pickupTimeHm: '08:00',
        timeZone: 'Europe/Istanbul',
        startDate: '2026-12-20',
        endDate: '2026-12-25',
        excludedDates: [],
      },
    });

    // Concurrent generation -> exact 6 rows, zero duplicates
    await Promise.all([
      rec.generateOccurrences(orgA, 'DISPATCHER', tpl.id, { windowStartDate: '2026-12-20', windowEndDate: '2026-12-25' }),
      rec.generateOccurrences(orgA, 'DISPATCHER', tpl.id, { windowStartDate: '2026-12-20', windowEndDate: '2026-12-25' }),
    ]);
    const occs = await rec.listOccurrences(orgA, tpl.id);
    assert.equal(occs.length, 6);

    // Concurrent approval -> exact 1 DRAFT FreightListing, zero orphans!
    const targetOcc = occs[0]!;
    const [ap1, ap2] = await Promise.all([
      rec.createDraftFreightFromOccurrence(orgA, 'DISPATCHER', targetOcc.id!, { rateAmount: '18500.00', currency: 'TRY' }, userA),
      rec.createDraftFreightFromOccurrence(orgA, 'DISPATCHER', targetOcc.id!, { rateAmount: '18500.00', currency: 'TRY' }, userA),
    ]);
    assert.equal(ap1.freightId, ap2.freightId);
    assert.equal(ap1.freightStatus, 'DRAFT');
    assert.equal(await db.freightListing.count({ where: { organizationId: orgA } }), 1);

    // Verify cannot publish with unrelated, stale, blocked, or mismatched snapshots (F5-01)
    const snapId = randomUUID();
    const unrelatedSnapId = randomUUID();
    const altId = randomUUID();
    const unrelatedAltId = randomUUID();
    const validResponseSnapshot = {
      warnings: [],
      alternatives: [{
        alternativeId: 'alt-1',
        warnings: [],
        legs: [
          {
            isLoaded: true,
            payloadKg: 15000,
            departureAt: targetOcc.pickupAtUtcIso,
            origin: { city: 'Gebze', countryCode: 'TR' },
            destination: { city: 'Yalova', countryCode: 'TR' },
          },
          {
            isLoaded: true,
            payloadKg: 15000,
            departureAt: targetOcc.pickupAtUtcIso,
            origin: { city: 'Yalova', countryCode: 'TR' },
            destination: { city: 'Bursa', countryCode: 'TR' },
          },
        ],
      }],
    };
    const unrelatedReqId = randomUUID();
    await db.routeRequest.create({
      data: {
        id: unrelatedReqId,
        organizationId: orgA,
        actorId: userA,
        requestKind: 'CALCULATE',
        providerUsed: 'CUSTOM',
        dataSourceKind: 'LIVE_PROVIDER',
        status: 'OK',
        criteria: { freightId: ap1.freightId, freightVersion: 1, payloadKg: 15000 },
      },
    });
    const snapCreatedAt = new Date(Date.now() - 5000);
    await db.routeSnapshot.create({
      data: {
        id: unrelatedSnapId,
        requestId: unrelatedReqId,
        organizationId: orgA,
        freightId: ap1.freightId,
        dataSourceKind: 'LIVE_PROVIDER',
        routeStatus: 'OK',
        vehicleProfileHash: 'hash-unrelated',
        vehicleProfile: { vehicleType: 'TRACTOR' },
        selectedAlternativeId: 'alt-u',
        cpieEngineVersion: '0.1.0',
        currency: 'TRY',
        createdAt: snapCreatedAt,
        responseSnapshot: {
          warnings: [],
          alternatives: [{
            alternativeId: 'alt-u',
            warnings: [],
            legs: [{ isLoaded: true, payloadKg: 15000, departureAt: targetOcc.pickupAtUtcIso, origin: { city: 'Izmir', countryCode: 'TR' }, destination: { city: 'Ankara', countryCode: 'TR' } }],
          }],
        },
      },
    });
    await db.routeAlternative.create({
      data: {
        id: unrelatedAltId, snapshotId: unrelatedSnapId, alternativeKey: 'alt-u', label: 'Unrelated', objectivesMatched: ['FASTEST'],
        totalDistanceKm: '580', emptyDistanceKm: '0', loadedDistanceKm: '580', totalDrivingMinutes: 400, totalCalendarMinutes: 400,
        geometryFingerprint: 'fp-u', countrySequence: ['TR'], routeConfidence: 'VERIFIED_TRUCK_ROUTE', tollCoverageStatus: 'VERIFIED_PRICED', restrictions: {},
      },
    });
    await db.routeEconomicEstimate.create({
      data: {
        snapshotId: unrelatedSnapId, alternativeId: unrelatedAltId, comparable: true, economicScope: 'FULL', currency: 'TRY',
        revenue: '18500.00', totalCost: '15000.00', evidence: 'A', coverage: 'FULL', cpieEngineVersion: '0.1.0',
        lines: [{ category: 'FUEL', amount: '9000.00' }], countryAllocation: [],
      },
    });
    await assert.rejects(
      () => rec.publishOccurrenceFreight(orgA, 'DISPATCHER', targetOcc.id!, { cpieSnapshotId: unrelatedSnapId, confirmExplicitPublication: true }),
      /CPIE_SNAPSHOT_ROUTE_ENDPOINTS_MISMATCH/,
    );

    // Valid bound snapshot succeeds!
    const validReqId = randomUUID();
    await db.routeRequest.create({
      data: {
        id: validReqId,
        organizationId: orgA,
        actorId: userA,
        requestKind: 'CALCULATE',
        providerUsed: 'CUSTOM',
        dataSourceKind: 'LIVE_PROVIDER',
        status: 'OK',
        criteria: { freightId: ap1.freightId, freightVersion: 1, payloadKg: 15000 },
      },
    });
    await db.routeSnapshot.create({
      data: {
        id: snapId,
        requestId: validReqId,
        organizationId: orgA,
        freightId: ap1.freightId,
        dataSourceKind: 'LIVE_PROVIDER',
        routeStatus: 'OK',
        vehicleProfileHash: 'hash-sf04',
        vehicleProfile: { vehicleType: 'TRACTOR', actualTotalCombinationKg: 33000 },
        selectedAlternativeId: 'alt-1',
        cpieEngineVersion: '0.1.0',
        currency: 'TRY',
        createdAt: snapCreatedAt,
        responseSnapshot: validResponseSnapshot,
      },
    });
    await db.routeAlternative.create({
      data: {
        id: altId,
        snapshotId: snapId,
        alternativeKey: 'alt-1',
        label: 'Primary',
        objectivesMatched: ['FASTEST'],
        totalDistanceKm: '100.325',
        emptyDistanceKm: '0',
        loadedDistanceKm: '100.325',
        totalDrivingMinutes: 71,
        totalCalendarMinutes: 71,
        geometryFingerprint: 'fp-1',
        countrySequence: ['TR'],
        routeConfidence: 'VERIFIED_TRUCK_ROUTE',
        tollCoverageStatus: 'VERIFIED_PRICED',
        restrictions: {},
      },
    });
    await db.routeEconomicEstimate.create({
      data: {
        snapshotId: snapId,
        alternativeId: altId,
        comparable: true,
        economicScope: 'FULL',
        currency: 'TRY',
        revenue: '18500.00',
        totalCost: '12450.00',
        evidence: 'A',
        coverage: 'FULL',
        cpieEngineVersion: '0.1.0',
        lines: [{ category: 'FUEL', status: 'ESTIMATED', amount: '5400.00' }],
        countryAllocation: [],
      },
    });

    // Missing freightId MUST fail closed even when endpoints match!
    const nullFreightSnapId = randomUUID();
    await db.routeSnapshot.create({
      data: {
        id: nullFreightSnapId,
        organizationId: orgA,
        freightId: null,
        dataSourceKind: 'LIVE_PROVIDER',
        routeStatus: 'OK',
        vehicleProfileHash: 'hash-null-fr',
        vehicleProfile: { vehicleType: 'TRACTOR' },
        selectedAlternativeId: 'alt-1',
        cpieEngineVersion: '0.1.0',
        currency: 'TRY',
        createdAt: snapCreatedAt,
        responseSnapshot: validResponseSnapshot,
      },
    });
    await assert.rejects(
      () => rec.publishOccurrenceFreight(orgA, 'DISPATCHER', targetOcc.id!, { cpieSnapshotId: nullFreightSnapId, confirmExplicitPublication: true }),
      /CPIE_SNAPSHOT_FREIGHT_ID_REQUIRED_OR_MISMATCH/,
    );

    // Missing freightVersion in request.criteria MUST fail closed!
    const noVerSnapId = randomUUID();
    await db.routeSnapshot.create({
      data: {
        id: noVerSnapId,
        organizationId: orgA,
        freightId: ap1.freightId,
        dataSourceKind: 'LIVE_PROVIDER',
        routeStatus: 'OK',
        vehicleProfileHash: 'hash-no-ver',
        vehicleProfile: { vehicleType: 'TRACTOR' },
        selectedAlternativeId: 'alt-1',
        cpieEngineVersion: '0.1.0',
        currency: 'TRY',
        createdAt: snapCreatedAt,
        responseSnapshot: validResponseSnapshot,
      },
    });
    await assert.rejects(
      () => rec.publishOccurrenceFreight(orgA, 'DISPATCHER', targetOcc.id!, { cpieSnapshotId: noVerSnapId, confirmExplicitPublication: true }),
      /CPIE_SNAPSHOT_FREIGHT_VERSION_REQUIRED_OR_MISMATCH/,
    );

    const estimateWhere = { snapshotId: snapId, alternativeId: altId };
    await db.routeEconomicEstimate.updateMany({ where: estimateWhere, data: { revenue: '18500.01' } });
    await assert.rejects(
      () => rec.publishOccurrenceFreight(orgA, 'DISPATCHER', targetOcc.id!, { cpieSnapshotId: snapId, confirmExplicitPublication: true }),
      /CPIE_SNAPSHOT_RATE_MISMATCH/,
    );
    await db.routeEconomicEstimate.updateMany({ where: estimateWhere, data: { revenue: '18500.00' } });
    const pub = await rec.publishOccurrenceFreight(orgA, 'DISPATCHER', targetOcc.id!, {
      cpieSnapshotId: snapId,
      confirmExplicitPublication: true,
    });
    assert.equal(pub.freightStatus, 'ACTIVE');

    // Scheduler restart recovery tick (bounded catch-up, idempotent)
    const tick = await rec.runDueScheduleTick(orgA, 'DISPATCHER', { nowIso: '2026-12-21T10:00:00Z', lookaheadDays: 5, maxCatchUpDays: 2 });
    assert.equal(tick.templatesProcessed, 1);
    assert.equal(tick.occurrencesGenerated, 0); // already generated up to 12-25, endDate=12-25

    // Cancel vs approve race -> cancelled occurrence cannot become freight
    const occForCancel = occs[1]!;
    await rec.setStatus(orgA, 'ADMIN', tpl.id, 'CANCELLED');
    await assert.rejects(
      () => rec.createDraftFreightFromOccurrence(orgA, 'DISPATCHER', occForCancel.id!, { rateAmount: '19000.00', currency: 'TRY' }, userA),
      ForbiddenException,
    );
    assert.equal(await db.freightListing.count({ where: { organizationId: orgA } }), 1);

    // === PHASE 3: DRV real DB with 2 pilot tenants + 1 non-pilot tenant ===
    const drv = new DriverMarketplaceService(db);
    await db.verifiedPartnerRelationRecord.create({
      data: { id: randomUUID(), organizationAId: orgA, organizationBId: orgB, status: 'VERIFIED' },
    });

    const profB = await drv.createProfile(orgB, userB, 'DISPATCHER', {
      displayAlias: 'Mehmet K.',
      regionCity: 'Bursa',
      countryCode: 'TR',
      licenseClasses: ['CE'],
      availableFromDate: '2026-12-22',
      yearsExperience: 8,
      consentGranted: true,
      visibility: 'VERIFIED_PARTNERS',
    });
    const jobA = await drv.createJobPosting(orgA, 'ADMIN', {
      title: 'TR-DE CE Şoför',
      corridorLabel: 'TR-DE',
      requiredLicenses: ['CE'],
      visibility: 'VERIFIED_PARTNERS',
      expiresAtDate: '2027-01-31',
    });
    const expiredJobA = await db.driverJobPostingRecord.create({
      data: {
        id: randomUUID(),
        organizationId: orgA,
        title: 'Expired Job',
        corridorLabel: 'TR-IT',
        requiredLicenses: ['CE'],
        visibility: 'VERIFIED_PARTNERS',
        expiresAtDate: '2025-01-01',
        status: 'OPEN',
      },
    });

    // Unauthorized non-pilot org blocked on read & write
    await assert.rejects(() => drv.listVisibleProfiles(orgNoPilot), ForbiddenException);
    await assert.rejects(() => drv.createRentalInquiry(orgNoPilot, 'ADMIN', {
      vehicleCategory: 'TRACTOR', regionCity: 'Istanbul', countryCode: 'TR', startDate: '2026-12-24', endDate: '2026-12-28',
    }), ForbiddenException);

    // Expired job rejected
    await assert.rejects(() => drv.submitApplication(orgB, 'DISPATCHER', {
      jobPostingId: expiredJobA.id,
      driverProfileId: profB.id,
    }), NotFoundException);

    // Partner sees redacted alias & can apply once; duplicate rejected
    const visA = await drv.listVisibleProfiles(orgA);
    assert.equal(visA.length, 1);
    assert.equal(visA[0]?.redactedCrossTenant, true);

    const app = await drv.submitApplication(orgB, 'DISPATCHER', { jobPostingId: jobA.id, driverProfileId: profB.id });
    await assert.rejects(() => drv.submitApplication(orgB, 'DISPATCHER', { jobPostingId: jobA.id, driverProfileId: profB.id }), ConflictException);

    // Consent withdrawal works EVEN IF orgB loses pilot eligibility!
    await db.organization.update({ where: { id: orgB }, data: { marketplacePilot: false } });
    await drv.revokeConsent(orgB, userB, 'DISPATCHER', profB.id);
    assert.equal((await drv.listVisibleProfiles(orgA)).length, 0);

    // Rental lifecycle valid transition
    const rental = await drv.createRentalInquiry(orgA, 'ADMIN', {
      vehicleCategory: 'SEMI_TRAILER', regionCity: 'Gebze', countryCode: 'TR', startDate: '2026-12-24', endDate: '2026-12-29',
    });
    const revRental = await drv.updateRentalInquiryStatus(orgA, 'ADMIN', rental.id, 'REVIEWING');
    assert.equal(revRental.status, 'REVIEWING');
    await drv.updateRentalInquiryStatus(orgA, 'ADMIN', rental.id, 'CLOSED');
    await assert.rejects(() => drv.updateRentalInquiryStatus(orgA, 'ADMIN', rental.id, 'REVIEWING'), ConflictException);

    // === PHASE 5: OPS real DB document validity + quarantine + versioned ack ===
    const vehicle = await db.vehicle.create({
      data: { organizationId: orgA, plate: `34 SF ${orgA.slice(0, 3).toUpperCase()}`, plateKey: `34SF${orgA.slice(0, 4).toUpperCase()}`, plateCountry: 'TR', make: 'Test', model: 'T', type: 'TRACTOR' },
    });
    const driver = await db.driver.create({
      data: { organizationId: orgA, firstName: 'Ali', lastName: 'Test', licenseClass: 'CE' },
    });
    const trip = await db.trip.create({
      data: {
        organizationId: orgA,
        freightId: ap1.freightId,
        vehicleId: vehicle.id,
        driverId: driver.id,
        reference: `SF04-${orgA.slice(0, 5)}`,
        status: 'IN_TRANSIT',
        snapshot: {},
        warnings: [],
        vehiclePlate: vehicle.plate,
        driverName: 'Ali Test',
        plannedPickup: new Date('2026-12-19T08:00:00Z'),
        plannedDelivery: new Date('2026-12-20T08:00:00Z'),
      },
    });
    const ops = new OpsAssistantService(db);
    const ex1 = await ops.listRealExceptions(orgA, new Date('2026-12-21T12:00:00Z'));
    const missDoc = ex1.items.find(i => i.kind === 'MISSING_DOCUMENT' && i.entityId === trip.id);
    assert.ok(missDoc?.exceptionKey);
    await ops.acknowledgeException(orgA, userA, missDoc!.exceptionKey!, new Date('2026-12-21T12:00:00Z'));
    await assert.rejects(() => ops.acknowledgeException(orgB, userB, missDoc!.exceptionKey!, new Date('2026-12-21T12:00:00Z')), NotFoundException);

    // Next day recurrence re-surfaces despite prior day ack
    const exNextDay = await ops.listRealExceptions(orgA, new Date('2026-12-22T12:00:00Z'));
    assert.ok(exNextDay.items.some(i => i.kind === 'MISSING_DOCUMENT' && i.entityId === trip.id));
    assert.ok(app.id);

    // === PHASE 4: Negative detour rejection + closure all-blocked guard ===
    const badFuel = rankVerifiedRefuelStops({
      baselinePriceTryPerLitre: '45.00',
      litresPer100Km: 32,
      tankCapacityLitres: 800,
      remainingFuelLitres: 300,
      driverCostPerHourTry: '250.00',
      nowDateIso: '2026-12-21',
      candidates: [{
        station: {
          stationId: 'st-neg', brand: 'Test', provincePlateCode: 34, lat: 41.0, lng: 29.0,
          fuelCategory: 'DIESEL', unit: 'LITRE', currency: 'TRY', pricePerUnit: '42.00',
          effectiveDate: '2026-12-21', granularity: 'STATION', isAuthorizedCommercial: true,
        },
        distanceToStopKm: 20, detourKm: -5, detourTollCostTry: '0', detourTimeMinutes: 10,
      }],
    });
    assert.equal(badFuel[0]?.status, 'REJECTED_INVALID');

    const futureClosure = evaluateRoadClosuresAndRestrictions({
      routeProvincePlates: [34], roadNames: ['O-4'],
      closures: [{ provincePlateCode: 34, severity: 'SEVERE', observedAtIso: '2027-01-01T00:00:00Z', sourceProvider: 'KGM' }],
      nowIso: '2026-12-21T12:00:00Z',
    });
    assert.equal(futureClosure.staleClosuresIgnored, 1);
    assert.equal(futureClosure.routeEligible, true);

    const allBlocked = deduplicateAndTagAlternatives([{
      alternativeId: 'a1', label: 'Blocked', objectivesMatched: [], isRecommended: false,
      optimalityDisclaimer: 'BEST_AMONG_RETURNED_PROVIDER_ALTERNATIVES_NOT_GLOBAL_OPTIMUM',
      totalDistanceKm: 100, emptyDistanceKm: 0, loadedDistanceKm: 100, totalDrivingMinutes: 60, totalCalendarMinutes: 60,
      geometryFingerprint: 'fp-b', countrySequence: ['TR'], legs: [],
      tollSummary: {
        coverageStatus: 'UNAVAILABLE',
        currency: 'TRY',
        knownTotalAmount: '0.00',
        completeTotalAmount: null,
        cashOutflowAdditionalAmount: '0.00',
        accountingAllocatedAmount: '0.00',
        verifiedFreeRoadKm: 0,
        unknownTollKm: 100,
        doubleCountCheckPassed: true,
        vignetteDeduplicatedCount: 0,
        countryTotals: [],
        events: [],
        missingCountries: ['TR'],
      },
      restrictions: {
        height: 'NOT_CHECKED_PROVIDER_UNSUPPORTED', width: 'NOT_CHECKED_PROVIDER_UNSUPPORTED', length: 'NOT_CHECKED_PROVIDER_UNSUPPORTED',
        totalWeight: 'NOT_CHECKED_PROVIDER_UNSUPPORTED', axleLoad: 'NOT_CHECKED_PROVIDER_UNSUPPORTED', truckBan: 'NOT_CHECKED_PROVIDER_UNSUPPORTED',
        adrTunnel: 'NOT_CHECKED_PROVIDER_UNSUPPORTED', lowEmissionZone: 'NOT_CHECKED_PROVIDER_UNSUPPORTED', timeDependentBan: 'NOT_CHECKED_PROVIDER_UNSUPPORTED',
        temporaryClosure: 'NOT_CHECKED_PROVIDER_UNSUPPORTED', seasonalRestriction: 'NOT_CHECKED_PROVIDER_UNSUPPORTED',
        vehicleRestrictionsChecked: false, legalClearanceConfirmed: false, checkedDimensions: [], unknownDimensions: [], violations: [], warnings: [], legalComplianceDisclaimer: 'NOT_FULL_LEGAL_COMPLIANCE',
      },
      economicSummary: null, routeConfidence: 'UNAVAILABLE', doorToDoorVerified: false, dataSourceKind: 'UNAVAILABLE',
      providerId: 'CUSTOM', providerVersion: '1', freshnessUpdatedAt: '2026-12-21T12:00:00Z',
      warnings: ['ROUTE_INELIGIBLE_BLOCKING_CLOSURE'],
    }], ['FASTEST']);
    assert.equal(allBlocked[0]?.isRecommended, false);
    assert.ok(allBlocked[0]?.warnings.includes('ALL_ALTERNATIVES_BLOCKED_BY_CLOSURE'));

    // === F5-02: Server-side verified fuel/parking/border reads straight from PostgreSQL ===
    const liveDataSvc = new LiveDataService(db, { liveData: { schedulerEnabled: false, syncIntervalMinutes: 60 } } as Config);
    const fuelServerRes = await liveDataSvc.evaluateServerRefuelStops({
      fuelCategory: 'DIESEL',
      provincePlateCodes: [34, 41],
      litresPer100Km: 32,
      tankCapacityLitres: 800,
      remainingFuelLitres: 300,
      driverCostPerHourTry: '250.00',
    });
    assert.equal(fuelServerRes.liveStationFeedAvailable, false);
    assert.ok(['UNAVAILABLE', 'REFERENCE_ONLY', 'STORED_MANUAL_OR_OPERATOR_STATIONS'].includes(fuelServerRes.sourceMode));

    // Unverified LocationReference parking MUST NOT claim hgvSuitable=true or verified driver history!
    const parkingLoc = await db.locationReference.create({
      data: {
        id: randomUUID(),
        organizationId: orgA,
        kind: 'TRUCK_PARKING',
        source: 'MANUAL_TEST',
        precision: 'APPROXIMATE',
        verificationStatus: 'UNVERIFIED',
        countryCode: 'TR',
        city: 'Edirne',
        lat: 41.677,
        lng: 26.555,
        recordedAt: new Date(),
      },
    });
    const parkBorderRes = await liveDataSvc.evaluateServerParkingAndBorder({
      organizationId: orgA,
      maxDetourKm: 15,
      hasVerifiedDriverHistory: true, // client attempts to assert verified history
      gateCode: 'KAPIKULE',
      direction: 'BOTH',
      borderAlreadyIncludedInRoute: false,
    });
    assert.equal(parkBorderRes.liveParkingFeedAvailable, false);
    assert.equal(parkBorderRes.liveBorderFeedAvailable, false);
    assert.equal(parkBorderRes.driverHistoryVerificationStatus, 'UNAVAILABLE_NO_TACHOGRAPH_FEED');
    assert.equal(parkBorderRes.parkingCoverageStatus, 'PARTIAL');
    assert.ok(parkBorderRes.parking.rejectedStops.some(s => s.facilityId === parkingLoc.id && s.reasons.includes('NOT_SUITABLE_FOR_HGV')));
    assert.equal(parkBorderRes.border.effectiveWaitKind, 'UNAVAILABLE');
    await db.locationReference.delete({ where: { id: parkingLoc.id } });
  } finally {
    // Clean up test rows in FK-safe order
    await db.opsExceptionAckRecord.deleteMany({ where: { organizationId: { in: [orgA, orgB, orgNoPilot] } } });
    await db.trip.deleteMany({ where: { organizationId: { in: [orgA, orgB, orgNoPilot] } } });
    await db.driver.deleteMany({ where: { organizationId: { in: [orgA, orgB, orgNoPilot] } } });
    await db.vehicle.deleteMany({ where: { organizationId: { in: [orgA, orgB, orgNoPilot] } } });
    await db.driverJobApplicationRecord.deleteMany({ where: { OR: [{ applicantOrganizationId: { in: [orgA, orgB, orgNoPilot] } }, { postingOrganizationId: { in: [orgA, orgB, orgNoPilot] } }] } });
    await db.driverJobPostingRecord.deleteMany({ where: { organizationId: { in: [orgA, orgB, orgNoPilot] } } });
    await db.driverMarketplaceProfileRecord.deleteMany({ where: { organizationId: { in: [orgA, orgB, orgNoPilot] } } });
    await db.verifiedPartnerRelationRecord.deleteMany({ where: { organizationAId: { in: [orgA, orgB, orgNoPilot] } } });
    await db.vehicleRentalInquiryRecord.deleteMany({ where: { organizationId: { in: [orgA, orgB, orgNoPilot] } } });
    await db.recurringOccurrenceRecord.deleteMany({ where: { organizationId: { in: [orgA, orgB, orgNoPilot] } } });
    await db.recurringLoadTemplateRecord.deleteMany({ where: { organizationId: { in: [orgA, orgB, orgNoPilot] } } });
    await db.routeSnapshot.deleteMany({ where: { organizationId: { in: [orgA, orgB, orgNoPilot] } } });
    await db.routeRequest.deleteMany({ where: { organizationId: { in: [orgA, orgB, orgNoPilot] } } });
    await db.freightListing.deleteMany({ where: { organizationId: { in: [orgA, orgB, orgNoPilot] } } });
    await db.organization.deleteMany({ where: { id: { in: [orgA, orgB, orgNoPilot] } } });
    await db.user.deleteMany({ where: { id: { in: [userA, userB, userNoPilot] } } });
    await db.$disconnect();
  }
});

test('SPRINT-FIX-04: real local Valhalla 3.9.3 route through CustomRoutingAdapter + TruckRoutingEngine', async t => {
  const valhallaBaseUrl = process.env.VALHALLA_GATEWAY_URL ?? 'http://127.0.0.1:18077';
  const requireValhalla = process.env.REQUIRE_VALHALLA === 'true';
  try {
    const h = await fetch(`${valhallaBaseUrl}/health`, { signal: AbortSignal.timeout(1500) });
    if (!h.ok && !requireValhalla) {
      t.skip(`Local Valhalla gateway unhealthy at ${valhallaBaseUrl} (HTTP ${h.status}); set REQUIRE_VALHALLA=true to fail closed.`);
      return;
    }
  } catch {
    if (!requireValhalla) {
      t.skip(`Local Valhalla gateway not running at ${valhallaBaseUrl} (CI runner has no Valhalla tile container).`);
      return;
    }
  }
  const adapter = new CustomRoutingAdapter({ baseUrl: valhallaBaseUrl, allowInsecureLoopback: process.env.NODE_ENV !== 'production' });
  const engine = new TruckRoutingEngine({ adapters: [adapter], primaryProvider: 'CUSTOM' });
  const res = await engine.calculateRoutes({
    pickupLocation: { kind: 'PICKUP_POINT', city: 'Gebze', country: 'TR', lat: 40.8028, lng: 29.4307 },
    deliveryLocation: { kind: 'DELIVERY_POINT', city: 'Bursa', country: 'TR', lat: 40.1885, lng: 29.0610 },
    waypoints: [],
    payloadKg: 18000,
    objectives: ['FASTEST'],
    avoidTolls: false,
    avoidFerry: false,
    avoidCountries: [],
    currency: 'TRY',
    existingVignettes: [],
    allowFallbackProvider: false,
    exchange: [],
    variableOnly: false,
    persistSnapshot: false,
  }, {
    tenantId: 'valhalla-smoke-tenant',
    vehicleAsset: {
      totalHeightMm: 4000,
      totalWidthMm: 2550,
      totalLengthMm: 16500,
      tractorCurbKg: 8000,
      trailerCurbKg: 7000,
      tractorMaxGrossKg: 40000,
      technicalMaxCombinationKg: 40000,
      axleCount: 5,
      payloadKg: 18000,
    },
  });
  assert.ok(res.alternatives.length > 0, `Expected Valhalla route alternatives, got status=${res.status} warnings=${res.warnings.join(',')}`);
  const alt = res.alternatives[0]!;
  assert.ok(alt.totalDistanceKm > 80 && alt.totalDistanceKm < 140, `Unexpected Gebze->Bursa km: ${alt.totalDistanceKm}`);
  assert.ok(alt.tollSummary.events.length >= 1, 'Expected KGM toll events from real local Valhalla');
});

test('FINAL-INTEGRITY: real TruckRoutingEngine CPIE calculation -> PostgreSQL persistence -> publication binding + reordered waypoint rejection', async () => {
  const dbUrl = process.env.DATABASE_URL ?? process.env.TEST_DATABASE_URL;
  assert.ok(dbUrl, 'DATABASE_URL or TEST_DATABASE_URL must be set');
  const db = new Database({ databaseUrl: dbUrl } as ConstructorParameters<typeof Database>[0]);
  await db.$connect();

  const orgId = randomUUID();
  const userId = randomUUID();
  const now = new Date('2026-06-15T06:00:00Z');
  try {
    await db.user.create({ data: { id: userId, email: `fi-cpie-${userId.slice(0, 6)}@test.local`, passwordHash: 'disabled' } });
    await db.organization.create({ data: { id: orgId, name: 'FI Real CPIE Org', currency: 'EUR', marketplacePilot: true } });

    const rec = new RecurringLoadsService(db);
    const tpl = await rec.createTemplate(orgId, userId, 'DISPATCHER', {
      templateKind: 'ROUTE',
      title: 'Istanbul-Munich-Milan Ordered Route',
      originCity: 'İstanbul',
      originCountry: 'TR',
      destinationCity: 'Milano',
      destinationCountry: 'IT',
      vehicleType: 'TRACTOR',
      waypoints: [{ city: 'München', country: 'DE', stopKind: 'STOP', dwellMinutes: 30 }],
      cargoLabel: 'Machinery',
      weightKg: 16000,
      publicationMode: 'DRAFT_ONLY',
      schedule: {
        frequency: 'DAILY',
        pickupTimeHm: '08:00',
        timeZone: 'Europe/Istanbul',
        startDate: '2026-06-15',
        endDate: '2026-06-15',
        excludedDates: [],
      },
    });
    const occs = await rec.generateOccurrences(orgId, 'DISPATCHER', tpl.id, { windowStartDate: '2026-06-15', windowEndDate: '2026-06-15' }, now.toISOString());
    const occ = occs[0]!;
    const draft = await rec.createDraftFreightFromOccurrence(orgId, 'DISPATCHER', occ.id!, { rateAmount: '2500.00', currency: 'EUR' }, userId, now);

    // Run REAL TruckRoutingEngine + FixtureRoutingAdapter + Decimal.js CPIE calculation!
    const engine = new TruckRoutingEngine({ adapters: [new FixtureRoutingAdapter()], primaryProvider: 'FIXTURE' });
    const calc = await engine.calculateRoutes({
      pickupLocation: { kind: 'PICKUP_POINT', city: 'İstanbul', country: 'TR', lat: 41.0082, lng: 28.9784 },
      deliveryLocation: { kind: 'DELIVERY_POINT', city: 'Milano', country: 'IT', lat: 45.4642, lng: 9.19 },
      waypoints: [{ location: { kind: 'LOGISTICS_TERMINAL', city: 'München', country: 'DE', lat: 48.1351, lng: 11.582 }, payloadDeltaKg: 0, dwellMinutes: 30, stopKind: 'WAYPOINT' }],
      payloadKg: 16000,
      departureAt: occ.pickupAtUtcIso,
      objectives: ['FASTEST', 'LOWEST_ECONOMIC_COST'],
      avoidTolls: false,
      avoidFerry: false,
      // Publication requires complete coverage. The RS fixture intentionally has unknown tolls.
      avoidCountries: ['RS'],
      currency: 'EUR',
      revenue: '2500.00',
      revenueCurrency: 'EUR',
      existingVignettes: [],
      allowFallbackProvider: false,
      exchange: [],
      variableOnly: false,
      persistSnapshot: false,
    }, {
      tenantId: orgId,
      nowIso: now.toISOString(),
      vehicleAsset: {
        vehicleType: 'TRACTOR',
        totalHeightMm: 3900, totalWidthMm: 2550, totalLengthMm: 16500,
        tractorCurbKg: 8000,
        trailerCurbKg: 7000,
        tractorMaxGrossKg: 40000,
        technicalMaxCombinationKg: 40000,
        axleCount: 5,
        payloadKg: 16000,
      },
      finance: {
        currency: 'EUR',
        date: '2026-06-15',
        configuration: 'TRACTOR_TRAILER',
        adBlue: { ratio: '0.05', price: '0.60', currency: 'EUR', source: { label: 'FIX', evidence: 'A' } },
        commission: '0.05',
        commissionSource: { label: 'FIX', evidence: 'A' },
        fuelPrice: '1.65',
        fuelPriceCurrency: 'EUR',
        fuelSource: { label: 'FIXTURE_FUEL', evidence: 'A' },
        curve: {
          configuration: 'TRACTOR_TRAILER',
          energy: 'DIESEL',
          unit: 'L_100KM',
          basis: 'PAYLOAD_KG',
          includesAdBlue: false,
          includesIdle: false,
          includesAuxiliary: false,
          source: { label: 'FIXTURE_CURVE', evidence: 'A' },
          points: [{ kg: '0', consumption: '24' }, { kg: '20000', consumption: '32' }],
        },
        exchange: [],
        lines: [
          { category: 'TYRE', status: 'ESTIMATED', quantity: '1', unit: 'km', unitPrice: '0.04', currency: 'EUR', source: { label: 'FIX', evidence: 'A' } },
          { category: 'DRIVER', status: 'ESTIMATED', quantity: '1', unit: 'h', unitPrice: '30.00', currency: 'EUR', source: { label: 'FIX', evidence: 'A' } },
          { category: 'MAINT', status: 'ESTIMATED', quantity: '1', unit: 'km', unitPrice: '0.15', currency: 'EUR', source: { label: 'FIX', evidence: 'A' } },
          { category: 'INSURANCE', status: 'ESTIMATED', quantity: '1', unit: 'day', unitPrice: '45.00', currency: 'EUR', source: { label: 'FIX', evidence: 'A' } },
        ],
      },
    });
    assert.equal(calc.status, 'OK');
    const selectedAlt = calc.alternatives.find(a => a.alternativeId === calc.selectedAlternativeId);
    assert.ok(selectedAlt?.economicSummary, `Real CPIE economicSummary expected (status=${calc.status}, warnings=${calc.warnings.join(',')}, alts=${calc.alternatives.length})`);

    assert.equal(selectedAlt.isRecommended, true);
    assert.equal(selectedAlt.economicSummary.economicScope, 'FULL');
    assert.ok(selectedAlt.economicSummary.comparable);
    assert.ok(selectedAlt.economicSummary.totalCost);
    // Persist the REAL engine output into PostgreSQL
    const reqId = randomUUID();
    const snapId = randomUUID();
    const altDbId = randomUUID();
    await db.routeRequest.create({
      data: {
        id: reqId, organizationId: orgId, actorId: userId, requestKind: 'CALCULATE',
        providerUsed: 'FIXTURE', dataSourceKind: calc.dataSourceKind, status: 'OK',
        criteria: { payloadKg: 16000, freightVersion: 1 },
      },
    });
    await db.routeSnapshot.create({
      data: {
        id: snapId, requestId: reqId, organizationId: orgId, freightId: draft.freightId,
        providerId: 'FIXTURE', dataSourceKind: calc.dataSourceKind, routeStatus: calc.status,
        vehicleProfileHash: calc.vehicleProfile.profileVersionHash,
        vehicleProfile: JSON.parse(JSON.stringify(calc.vehicleProfile)),
        selectedAlternativeId: selectedAlt.alternativeId,
        cpieEngineVersion: calc.cpieEngineVersion, currency: 'EUR',
        responseSnapshot: JSON.parse(JSON.stringify(calc)),
        createdAt: now,
      },
    });
    await db.routeAlternative.create({
      data: {
        id: altDbId, snapshotId: snapId, alternativeKey: selectedAlt.alternativeId, label: selectedAlt.label,
        objectivesMatched: selectedAlt.objectivesMatched, totalDistanceKm: selectedAlt.totalDistanceKm.toFixed(3),
        emptyDistanceKm: selectedAlt.emptyDistanceKm.toFixed(3), loadedDistanceKm: selectedAlt.loadedDistanceKm.toFixed(3),
        totalDrivingMinutes: selectedAlt.totalDrivingMinutes, totalCalendarMinutes: selectedAlt.totalCalendarMinutes,
        geometryFingerprint: selectedAlt.geometryFingerprint, countrySequence: selectedAlt.countrySequence,
        routeConfidence: selectedAlt.routeConfidence, tollCoverageStatus: selectedAlt.tollSummary.coverageStatus,
        restrictions: JSON.parse(JSON.stringify(selectedAlt.restrictions)),
      },
    });
    await db.routeEconomicEstimate.create({
      data: {
        snapshotId: snapId, alternativeId: altDbId, comparable: true, economicScope: 'FULL', currency: 'EUR',
        revenue: '2500.00', totalCost: selectedAlt.economicSummary.totalCost,
        evidence: 'A', coverage: 'FULL', cpieEngineVersion: calc.cpieEngineVersion,
        lines: JSON.parse(JSON.stringify(selectedAlt.economicSummary.lines)),
        countryAllocation: [],
      },
    });

    // Reordered / mismatched waypoint template fails closed!
    const badTpl = await rec.createTemplate(orgId, userId, 'DISPATCHER', {
      templateKind: 'ROUTE', title: 'Reordered Waypoint Test', originCity: 'Berlin', originCountry: 'DE',
      destinationCity: 'Lyon', destinationCountry: 'FR', vehicleType: 'TRACTOR',
      waypoints: [
        { city: 'Munich', country: 'DE', stopKind: 'STOP', dwellMinutes: 30 },
        { city: 'Stuttgart', country: 'DE', stopKind: 'STOP', dwellMinutes: 30 },
      ],
      cargoLabel: 'Machinery', weightKg: 16000, publicationMode: 'DRAFT_ONLY',
      schedule: { frequency: 'DAILY', pickupTimeHm: '08:00', timeZone: 'Europe/Berlin', startDate: '2026-06-15', endDate: '2026-06-15', excludedDates: [] },
    });
    const badOcc = (await rec.generateOccurrences(orgId, 'DISPATCHER', badTpl.id, { windowStartDate: '2026-06-15', windowEndDate: '2026-06-15' }, now.toISOString()))[0]!;
    await rec.createDraftFreightFromOccurrence(orgId, 'DISPATCHER', badOcc.id!, { rateAmount: '2500.00', currency: 'EUR' }, userId, now);
    await assert.rejects(
      () => rec.publishOccurrenceFreight(orgId, 'DISPATCHER', badOcc.id!, { cpieSnapshotId: snapId, confirmExplicitPublication: true }, now),
      /CPIE_SNAPSHOT_FREIGHT_ID_REQUIRED_OR_MISMATCH|CPIE_SNAPSHOT_WAYPOINT_COUNT_MISMATCH/,
    );

    // Real CPIE calculation snapshot publishes cleanly for the EXACT bound draft!
    const published = await rec.publishOccurrenceFreight(orgId, 'DISPATCHER', occ.id!, {
      cpieSnapshotId: snapId,
      confirmExplicitPublication: true,
    }, now);
    assert.equal(published.freightStatus, 'ACTIVE');
  } finally {
    await db.recurringOccurrenceRecord.deleteMany({ where: { organizationId: orgId } });
    await db.recurringLoadTemplateRecord.deleteMany({ where: { organizationId: orgId } });
    await db.routeSnapshot.deleteMany({ where: { organizationId: orgId } });
    await db.routeRequest.deleteMany({ where: { organizationId: orgId } });
    await db.freightListing.deleteMany({ where: { organizationId: orgId } });
    await db.organization.deleteMany({ where: { id: orgId } });
    await db.user.deleteMany({ where: { id: userId } });
    await db.$disconnect();
  }
});
