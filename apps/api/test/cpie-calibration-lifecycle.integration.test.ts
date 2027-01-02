import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import supertest from 'supertest';
import {
  calculationAnalysisResultSchema,
  calibrationAccuracySummarySchema,
  cpieCalibrationProposalViewSchema,
  matchingEvaluateResponseSchema,
  matchingSearchResponseSchema,
  pilotDecisionEvaluateResponseSchema,
  pilotDecisionRecordViewSchema,
  routeCalculateResponseSchema,
  tripActualComparisonSchema,
} from '@freightos/contracts';
import { createApp } from '../src/app';
import { hashPassword } from '../src/auth';
import { Database } from '../src/database';

const origin = 'http://127.0.0.1:3114';
const api = '/api/v1';

test('Wave 2 M3 · CPIE Calibration Lifecycle (G-08), Analyze Endpoint, Accuracy, Cache Isolation, Rollback & VIEWER Redaction', async t => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/freightos_test');
  process.env.WEB_ORIGINS = origin;
  process.env.ROUTING_ALLOW_FIXTURE = 'true';
  process.env.ROUTING_PRIMARY_PROVIDER = 'FIXTURE';

  const app = await createApp();
  await app.init();
  const db = app.get(Database);
  const server = supertest(app.getHttpServer());

  t.after(async () => {
    await db.marketplaceListing.updateMany({
      where: { organizationId: otherOrgId, status: 'PUBLISHED' },
      data: { status: 'CLOSED' },
    });
    await app.close();
  });

  const password = 'TestPassword-Wave2-M3-Only!';
  const passwordHash = await hashPassword(password);
  const suf = randomUUID().slice(0, 8);
  const day = new Date().toISOString().slice(0, 10);

  const ownerEmail = `w2-owner-${suf}@example.test`;
  const dispatcherEmail = `w2-disp-${suf}@example.test`;
  const accountantEmail = `w2-acct-${suf}@example.test`;
  const viewerEmail = `w2-view-${suf}@example.test`;
  const otherEmail = `w2-other-${suf}@example.test`;

  const [ownerUser, dispUser, acctUser, viewerUser, otherUser] = await Promise.all([
    db.user.create({ data: { id: randomUUID(), email: ownerEmail, passwordHash, emailVerifiedAt: new Date(), locale: 'tr' } }),
    db.user.create({ data: { id: randomUUID(), email: dispatcherEmail, passwordHash, emailVerifiedAt: new Date(), locale: 'tr' } }),
    db.user.create({ data: { id: randomUUID(), email: accountantEmail, passwordHash, emailVerifiedAt: new Date(), locale: 'tr' } }),
    db.user.create({ data: { id: randomUUID(), email: viewerEmail, passwordHash, emailVerifiedAt: new Date(), locale: 'tr' } }),
    db.user.create({ data: { id: randomUUID(), email: otherEmail, passwordHash, emailVerifiedAt: new Date(), locale: 'tr' } }),
  ]);

  const orgId = randomUUID();
  const otherOrgId = randomUUID();
  await db.organization.create({
    data: {
      id: orgId,
      name: `Wave2 M3 Org ${suf}`,
      country: 'TR',
      currency: 'EUR',
      timeZone: 'Europe/Istanbul',
      activities: ['CARRIER'],
      marketplacePilot: true,
      businessVerifiedAt: new Date(),
      memberships: {
        create: [
          { userId: ownerUser.id, role: 'OWNER' },
          { userId: dispUser.id, role: 'DISPATCHER' },
          { userId: acctUser.id, role: 'ACCOUNTANT' },
          { userId: viewerUser.id, role: 'VIEWER' },
        ],
      },
    },
  });
  await db.organization.create({
    data: {
      id: otherOrgId,
      name: `Wave2 M3 Shipper ${suf}`,
      country: 'TR',
      currency: 'EUR',
      timeZone: 'Europe/Istanbul',
      activities: ['SHIPPER'],
      marketplacePilot: true,
      businessVerifiedAt: new Date(),
      memberships: { create: [{ userId: otherUser.id, role: 'OWNER' }] },
    },
  });

  async function loginCookie(email: string) {
    const res = await server.post(`${api}/auth/login`).set('Origin', origin).send({ email, password }).expect(200);
    return (res.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
  }

  const [ownerCookie, dispCookie, acctCookie, viewerCookie, otherCookie] = await Promise.all([
    loginCookie(ownerEmail),
    loginCookie(dispatcherEmail),
    loginCookie(accountantEmail),
    loginCookie(viewerEmail),
    loginCookie(otherEmail),
  ]);

  const ownerHdr = { Origin: origin, Cookie: ownerCookie, 'X-Organization-Id': orgId };
  const dispHdr = { Origin: origin, Cookie: dispCookie, 'X-Organization-Id': orgId };
  const acctHdr = { Origin: origin, Cookie: acctCookie, 'X-Organization-Id': orgId };
  const viewerHdr = { Origin: origin, Cookie: viewerCookie, 'X-Organization-Id': orgId };
  const otherHdr = { Origin: origin, Cookie: otherCookie, 'X-Organization-Id': otherOrgId };

  const tractor = await db.vehicle.create({
    data: {
      id: randomUUID(),
      organizationId: orgId,
      plate: `34W2${suf.slice(0, 4).toUpperCase()}`,
      plateCountry: 'TR',
      plateKey: `34W2${suf.slice(0, 4).toUpperCase()}`,
      make: 'Ford',
      model: 'F-MAX',
      type: 'TRACTOR',
      equipment: 'CURTAINSIDER',
      payloadKg: 24000,
      lastKnownCity: 'München',
      lastKnownCountry: 'DE',
      registeredTechnical: {
        energy: 'DIESEL',
        curbKg: 7800,
        maxGrossKg: 18000,
        maxCombinationKg: 40000,
        heightMm: 3950,
        axleConfiguration: '4x2',
      },
    },
  });
  const trailer = await db.vehicle.create({
    data: {
      id: randomUUID(),
      organizationId: orgId,
      plate: `34WT${suf.slice(0, 4).toUpperCase()}`,
      plateCountry: 'TR',
      plateKey: `34WT${suf.slice(0, 4).toUpperCase()}`,
      make: 'Schmitz',
      model: 'S.CS',
      type: 'TRAILER',
      equipment: 'CURTAINSIDER',
      payloadKg: 26000,
      registeredTechnical: { trailerKind: 'CURTAINSIDER', curbKg: 6700 },
    },
  });
  const driver = await db.driver.create({
    data: {
      id: randomUUID(),
      organizationId: orgId,
      firstName: 'Kemal',
      lastName: 'Yilmaz',
      licenseClass: 'CE',
      licenseExpires: new Date('2030-01-01'),
      status: 'AVAILABLE',
    },
  });

  // Company & Consumption profiles (25 L/100km @ 0 kg .. 35 L/100km @ 25000 kg -> 100 km @ 10000 kg = 29 L, @ 0 kg = 25 L)
  const srcA = { label: 'Carrier Policy A', evidence: 'A' };
  const companyRes = await server
    .post(`${api}/finance/cost-profiles`)
    .set(ownerHdr)
    .send({
      kind: 'COMPANY',
      name: `W2 Company ${suf}`,
      effectiveOn: '2026-01-01',
      configuration: {
        currency: 'EUR',
        source: srcA,
        fuelPrice: '1.50',
        maintenancePerKm: '0.12',
        tyresPerKm: '0.06',
        driverPerHour: '20.00',
        commission: '0.05',
        targetMargin: '0.15',
        annualKm: '120000',
        fixedAllocation: 'KM',
        taxBasis: 'NET',
        fixed: [{ category: 'OFFICE', amount: '24000', period: 'YEAR' }],
      },
    })
    .expect(201);

  const curveRes = await server
    .post(`${api}/finance/cost-profiles`)
    .set(ownerHdr)
    .send({
      kind: 'CONSUMPTION',
      name: `W2 Curve ${suf}`,
      effectiveOn: '2026-01-01',
      vehicleId: tractor.id,
      configuration: {
        energy: 'DIESEL',
        unit: 'L_100KM',
        configuration: 'TRACTOR_TRAILER',
        basis: 'PAYLOAD_KG',
        includesAdBlue: false,
        includesIdle: false,
        includesAuxiliary: false,
        source: { label: 'OEM Curve', evidence: 'B' },
        points: [
          { kg: '0', consumption: '25' },
          { kg: '25000', consumption: '25' },
        ],
      },
    })
    .expect(201);

  // Seed server dated FxRateRecord (EUR/TRY = 40.00 -> inverse TRY/EUR = 0.025)
  const fxSyncRun = await db.liveDataSyncRun.create({
    data: {
      id: randomUUID(),
      providerId: 'TCMB_FX',
      sourceUrl: 'https://www.tcmb.gov.tr/kurlar/today.xml',
      status: 'SUCCEEDED',
      freshnessStatus: 'LIVE',
      startedAt: new Date(),
      finishedAt: new Date(),
      durationMs: 12,
      recordsFetched: 1,
      recordsPersisted: 1,
      licenseTag: 'TCMB_PUBLIC_TEST',
    },
  });
  await db.fxRateRecord.upsert({
    where: {
      provider_rateDate_currencyCode: {
        provider: 'TCMB_FX',
        rateDate: new Date(`${day}T00:00:00Z`),
        currencyCode: 'EUR',
      },
    },
    update: { unit: 1, quoteCurrency: 'TRY', forexSelling: '40.000000', syncRunId: fxSyncRun.id },
    create: {
      id: randomUUID(),
      provider: 'TCMB_FX',
      rateDate: new Date(`${day}T00:00:00Z`),
      currencyCode: 'EUR',
      quoteCurrency: 'TRY',
      unit: 1,
      forexSelling: '40.000000',
      sourceUrl: 'https://www.tcmb.gov.tr/kurlar/today.xml',
      fetchedAt: new Date(),
      syncRunId: fxSyncRun.id,
    },
  });

  const naCats = [
    'ADBLUE', 'MAINT', 'TYRE', 'DRIVER', 'OFFICE', 'INSURANCE', 'TRACTOR_DEPRECIATION', 'TRAILER_DEPRECIATION',
    'ALLOWANCE', 'CUSTOMS', 'BRIDGE_TUNNEL', 'FERRY_RAIL', 'REEFER_PTO',
  ];

  // Helper to create & reconcile a completed trip with an estimate and measured fuel
  async function createReconciledTrip(params: {
    idx: number;
    loadedKm: string;
    idleLitres?: string;
    measuredLitres: string;
    tollEstimated?: string;
    tollActual?: string;
  }) {
    const freight = await db.freightListing.create({
      data: {
        id: randomUUID(),
        organizationId: orgId,
        originCity: 'Bursa',
        originCountry: 'TR',
        destinationCity: 'Gebze',
        destinationCountry: 'TR',
        cargo: `Cargo ${params.idx}`,
        pickupDate: new Date(day),
        weightKg: 10000,
        distanceKm: Number(params.loadedKm),
        rateAmount: '1000.00',
        currency: 'EUR',
      },
    });
    const trip = await db.trip.create({
      data: {
        id: randomUUID(),
        organizationId: orgId,
        reference: `W2-${suf}-${params.idx}`,
        freightId: freight.id,
        vehicleId: tractor.id,
        trailerId: trailer.id,
        driverId: driver.id,
        snapshot: {
          cargo: `Cargo ${params.idx}`,
          originCity: 'Bursa',
          originCountry: 'TR',
          destinationCity: 'Gebze',
          destinationCountry: 'TR',
          weightKg: 10000,
          pickupDate: day,
        },
        vehiclePlate: tractor.plate,
        trailerPlate: trailer.plate,
        driverName: 'Kemal Yilmaz',
        warnings: [],
        plannedPickup: new Date(`${day}T08:00:00Z`),
        plannedDelivery: new Date(`${day}T12:00:00Z`),
        startedAt: new Date(`${day}T08:00:00Z`),
        deliveredAt: new Date(`${day}T11:30:00Z`),
        startKm: 50000 + params.idx * 200,
        endKm: 50000 + params.idx * 200 + Number(params.loadedKm),
        status: 'COMPLETED',
      },
    });

    const estId = randomUUID();
    const tollAmt = params.tollEstimated ?? '20.00';
    const estRes = await server
      .post(`${api}/finance/estimates`)
      .set(ownerHdr)
      .send({
        id: estId,
        tripId: trip.id,
        title: `Est ${params.idx}`,
        date: day,
        currency: 'EUR',
        companyProfileId: companyRes.body.id,
        curveProfileId: curveRes.body.id,
        fuelPrice: '1.50',
        commission: '0',
        loadedKm: params.loadedKm,
        emptyKm: '0',
        ...(params.idleLitres !== undefined ? { idleLitres: params.idleLitres } : {}),
        driveHours: '2',
        waitHours: '1',
        vehicleDays: '1',
        revenue: '1000.00',
        lines: [
          {
            category: 'TOLL',
            status: 'ESTIMATED',
            quantity: '1',
            unit: 'trip',
            unitPrice: tollAmt,
            currency: 'EUR',
            source: { label: 'EST', evidence: 'C' },
          },
          ...naCats.map(category => ({ category, status: 'NOT_APPLICABLE' as const, reason: 'TEST_MIN' })),
        ],
      })
      .expect(201);

    await server
      .post(`${api}/finance/trips/${trip.id}/revenue`)
      .set(ownerHdr)
      .send({
        id: randomUUID(),
        category: 'FREIGHT',
        currency: 'EUR',
        quantity: '1',
        unitPrice: '1000.00',
        unit: 'trip',
        description: 'Invoice',
        transactionOn: day,
        externalRef: `INV-W2-${suf}-${params.idx}`,
        collection: 'PAID',
        source: { label: 'INVOICE', evidence: 'A' },
      })
      .expect(201);

    await server
      .post(`${api}/finance/trips/${trip.id}/costs`)
      .set(ownerHdr)
      .send({
        id: randomUUID(),
        category: 'FUEL',
        currency: 'EUR',
        quantity: params.measuredLitres,
        unitPrice: '1.50',
        unit: 'L_MEASURED',
        basis: 'MEASURED',
        taxBasis: 'NET',
        externalRef: `CAN-W2-${suf}-${params.idx}`,
        description: 'Measured trip consumption',
        transactionOn: day,
        source: { label: 'TELEMATICS', evidence: 'A' },
      })
      .expect(201);

    await server
      .post(`${api}/finance/trips/${trip.id}/costs`)
      .set(ownerHdr)
      .send({
        id: randomUUID(),
        category: 'TOLL',
        currency: 'EUR',
        quantity: '1',
        unitPrice: params.tollActual ?? tollAmt,
        unit: 'trip',
        basis: 'MEASURED',
        taxBasis: 'NET',
        origin: 'HGS',
        externalRef: `HGS-W2-${suf}-${params.idx}`,
        description: 'Measured HGS toll',
        transactionOn: day,
        source: { label: 'HGS', evidence: 'A' },
      })
      .expect(201);

    await server
      .post(`${api}/finance/trips/${trip.id}/costs`)
      .set(ownerHdr)
      .send({
        id: randomUUID(),
        category: 'BROKER',
        currency: 'EUR',
        quantity: '1',
        unitPrice: '0',
        unit: 'trip',
        description: 'Direct',
        transactionOn: day,
        source: { label: 'DIRECT', evidence: 'A' },
      })
      .expect(201);

    await server
      .post(`${api}/finance/trips/${trip.id}/reconcile`)
      .set(ownerHdr)
      .send({ currency: 'EUR', estimateId: estId, reason: 'Reconciled for calibration' })
      .expect(201);

    return { trip, estimate: estRes.body };
  }

  // 1. Seed 3 baseline reconciled trips (100 km -> raw 25.00 L, measured 27.00 L -> ratio 1.080000)
  const trip1 = await createReconciledTrip({ idx: 1, loadedKm: '100', measuredLitres: '27.00' });
  const trip2 = await createReconciledTrip({ idx: 2, loadedKm: '100', measuredLitres: '27.00' });
  const trip3 = await createReconciledTrip({ idx: 3, loadedKm: '100', measuredLitres: '27.00' });

  // Verify accuracy endpoint before calibration (baseline default) + RBAC
  await server.get(`${api}/pilot/calibration/accuracy`).set(viewerHdr).expect(403);
  const accBeforeRes = await server.get(`${api}/pilot/calibration/accuracy`).set(acctHdr).expect(200);
  const accBefore = calibrationAccuracySummarySchema.parse(accBeforeRes.body);
  assert.equal(accBefore.redactedByRole, false);
  assert.equal(accBefore.sampleCount, 3);
  assert.ok(accBefore.activeByScope.every(s => s.isBaselineDefault));

  // Verify POST /finance/estimates/analyze RBAC & sensitivity & decisionIntelligence
  const analyzePayload = {
    freightId: trip1.trip.freightId,
    vehicleId: tractor.id,
    trailerId: trailer.id,
    driverId: driver.id,
    title: 'Wave 2 Analyze',
    date: day,
    currency: 'EUR',
    companyProfileId: companyRes.body.id,
    curveProfileId: curveRes.body.id,
    loadedKm: '100',
    emptyKm: '0',
    driveHours: '2',
    waitHours: '1',
    vehicleDays: '1',
    revenue: '1000.00',
    lines: [
      { category: 'TOLL', status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: '20.00', currency: 'EUR', source: { label: 'EST', evidence: 'C' } },
      ...naCats.map(category => ({ category, status: 'NOT_APPLICABLE' as const, reason: 'TEST' })),
    ],
  };

  await server.post(`${api}/finance/estimates/analyze`).set(viewerHdr).send(analyzePayload).expect(403);
  await server.post(`${api}/finance/estimates/analyze`).set(acctHdr).send(analyzePayload).expect(403);
  await server.post(`${api}/finance/estimates/analyze`).set(otherHdr).send(analyzePayload).expect(404);

  const preCalAnalyzeRes = await server.post(`${api}/finance/estimates/analyze`).set(dispHdr).send(analyzePayload).expect(200);
  const preCalAnalyze = calculationAnalysisResultSchema.parse(preCalAnalyzeRes.body);
  assert.equal(preCalAnalyze.result.fuelLitres, '25.000000');
  assert.equal(preCalAnalyze.appliedCalibrations.length, 0);
  assert.ok(preCalAnalyze.decisionIntelligence !== null);
  assert.ok(preCalAnalyze.sensitivity !== null);
  assert.ok(preCalAnalyze.riskAdjusted !== null);
  assert.equal(preCalAnalyze.isHypothetical, true);
  assert.equal(preCalAnalyze.realizedSavingsAllowed, false);

  // Create & approve CONSUMPTION_MULTIPLIER = 1.080000 (G-08)
  const propRes = await server
    .post(`${api}/pilot/calibration/proposals`)
    .set(ownerHdr)
    .send({
      vehicleId: tractor.id,
      targetScope: 'CONSUMPTION_MULTIPLIER',
      tripIds: [trip1.trip.id, trip2.trip.id, trip3.trip.id],
      rationale: 'Measured telematics shows +8% traction consumption',
    })
    .expect(201);
  const prop = cpieCalibrationProposalViewSchema.parse(propRes.body);
  assert.equal(prop.proposedValue, '1.08');

  await server
    .patch(`${api}/pilot/calibration/proposals/${prop.id}/review`)
    .set(ownerHdr)
    .send({ decision: 'APPROVED', reviewNote: 'Verified against 3 CAN-bus closures' })
    .expect(200);

  // G-08 (1): New estimate applies 1.08 multiplier and records snapshot.appliedCalibrations; applyCalibration=false stays 1.00
  const calAnalyzeRes = await server.post(`${api}/finance/estimates/analyze`).set(ownerHdr).send(analyzePayload).expect(200);
  const calAnalyze = calculationAnalysisResultSchema.parse(calAnalyzeRes.body);
  assert.equal(calAnalyze.result.fuelLitres, '27.000000');
  assert.equal(calAnalyze.appliedCalibrations.length, 1);
  assert.equal(calAnalyze.appliedCalibrations[0].targetScope, 'CONSUMPTION_MULTIPLIER');
  assert.equal(calAnalyze.appliedCalibrations[0].proposalId, prop.id);

  const uncalAnalyzeRes = await server
    .post(`${api}/finance/estimates/analyze`)
    .set(ownerHdr)
    .send({ ...analyzePayload, applyCalibration: false })
    .expect(200);
  assert.equal(uncalAnalyzeRes.body.result.fuelLitres, '25.000000');
  assert.equal(uncalAnalyzeRes.body.appliedCalibrations.length, 0);

  // G-08 (2): Historical FinancialEstimate rows remain immutable (still 25.000000)
  const histEst = await server.get(`${api}/finance/estimates/${trip1.estimate.id}`).set(ownerHdr).expect(200);
  assert.equal(histEst.body.result.fuelLitres, '25.000000');

  // G-08 (3): Calibrated trip with idleLitres=5 -> 27.00 traction + 5.00 idle = 32.00 L;
  // /actuals stays 32.00 while next calibration normalizes ONLY traction fuel back to 25.00 + 5.00 = 30.00 (no 1.08 * 1.08 double calibration!)
  const trip4 = await createReconciledTrip({ idx: 4, loadedKm: '100', idleLitres: '5', measuredLitres: '32.40' });
  const trip5 = await createReconciledTrip({ idx: 5, loadedKm: '100', idleLitres: '5', measuredLitres: '32.40' });
  const trip6 = await createReconciledTrip({ idx: 6, loadedKm: '100', idleLitres: '5', measuredLitres: '32.40' });

  assert.equal(trip4.estimate.result.fuelLitres, '32.000000');
  assert.equal(trip4.estimate.snapshot.appliedCalibrations.length, 1);

  const actuals4Res = await server.get(`${api}/pilot/trips/${trip4.trip.id}/actuals`).set(ownerHdr).expect(200);
  const actuals4 = tripActualComparisonSchema.parse(actuals4Res.body);
  assert.equal(actuals4.consumption.estimatedLitres, '32.00', '/actuals must preserve stored calibrated estimate without mutation');

  // Propose from calibrated trips 4,5,6 -> rawBaseline = (27/1.08)+5 = 30.00, measured = 32.40 -> ratio = 32.40 / 30.00 = 1.080000 (NOT 32.40/32.00 = 1.0125!)
  const prop2Res = await server
    .post(`${api}/pilot/calibration/proposals`)
    .set(ownerHdr)
    .send({
      vehicleId: tractor.id,
      targetScope: 'CONSUMPTION_MULTIPLIER',
      tripIds: [trip4.trip.id, trip5.trip.id, trip6.trip.id],
      rationale: 'Re-check with calibrated trips',
    })
    .expect(201);
  assert.equal(prop2Res.body.proposedValue, '1.08');

  // Verify accuracy summary after calibration (MAE drops from 8.00% before to <= ~1.33% after)
  const accAfterRes = await server.get(`${api}/pilot/calibration/accuracy`).set(ownerHdr).expect(200);
  const accAfter = calibrationAccuracySummarySchema.parse(accAfterRes.body);
  const consScope = accAfter.beforeVsAfter.find(b => b.targetScope === 'CONSUMPTION_MULTIPLIER')!;
  assert.equal(consScope.sampleCount, 6);
  assert.ok(Number(consScope.maeAfterPct) < Number(consScope.maeBeforePct));

  // Verify Matching + MarketEstimate cache + Pilot + Routing apply active calibration, and VIEWER is redacted
  const listingId = randomUUID();
  const futureStart = new Date(Date.now() + 2 * 86400000).toISOString();
  const futureEnd = new Date(Date.now() + 3 * 86400000).toISOString();
  const deadline = new Date(Date.now() + 86400000).toISOString();
  const listingTerms = {
    title: 'M3 Calibration Test Load',
    originCountry: 'DE',
    originCity: 'München',
    destinationCountry: 'FR',
    destinationCity: 'Lyon',
    pickup: { start: futureStart, end: futureStart },
    delivery: { start: futureEnd, end: futureEnd },
    weightKg: 18000,
    category: 'General',
    description: 'M3 calibration test',
    mode: 'FTL',
    vehicleType: 'TRACTOR',
    adr: false,
    price: '2400.00',
    currency: 'EUR',
    taxBasis: 'NET',
    deadline,
  };
  await server.post(`${api}/marketplace/listings`).set(otherHdr).send({ id: listingId, terms: listingTerms }).expect(201);
  await server.patch(`${api}/marketplace/listings/${listingId}/status`).set(otherHdr).send({ version: 1, status: 'PUBLISHED' }).expect(200);

  // Seed a stale uncalibrated MarketEstimate row (appliedCalibrations: []) -> must NOT match when 1.08 is active!
  await db.marketEstimate.create({
    data: {
      id: randomUUID(),
      organizationId: orgId,
      actorId: ownerUser.id,
      listingId,
      listingVersion: 1,
      input: {
        vehicleId: tractor.id,
        trailerId: trailer.id,
        driverId: driver.id,
        currency: 'EUR',
        date: day,
        loadedKm: '900',
        emptyKm: '0',
        fuelPrice: '1.50',
        exchange: [],
        costContext: { scope: 'FULL' },
      },
      result: {
        engineVersion: '0.1.0',
        currency: 'EUR',
        distanceKm: '900',
        emptyRatio: '0',
        fuelLitres: '225.000000',
        revenue: '2400.00',
        commission: '120.00',
        knownCost: '1000.00',
        totalCost: '1000.00',
        profit: '1400.00',
        margin: '0.583333',
        breakEven: '1052.63',
        targetRevenue: '1250.00',
        costPerKm: '1.11',
        profitPerKm: '1.56',
        profitPerDay: '1400.00',
        contribution: '1400.00',
        marginGap: '0.433333',
        lines: [],
        evidence: 'B',
        explanations: [],
        coverage: 'FULL',
      },
      snapshot: {
        profiles: [
          { kind: 'COMPANY', version: 1 },
          { kind: 'CONSUMPTION', version: 1 },
        ],
        revenueSource: { label: 'MARKETPLACE_LISTING', agreed: { amount: '2400.00', currency: 'EUR' } },
        taxBasis: 'NET',
      },
    },
  });

  const matchEvalCal = await server
    .post(`${api}/matching/evaluate`)
    .set(ownerHdr)
    .send({
      listingId,
      vehicleId: tractor.id,
      trailerId: trailer.id,
      driverId: driver.id,
      currency: 'EUR',
      manualLoadedKm: '900',
      manualEmptyKm: '0',
      fuelPrice: '1.50',
      persistSnapshot: true,
    })
    .expect(200);
  const evalParsed = matchingEvaluateResponseSchema.parse(matchEvalCal.body);
  assert.equal(evalParsed.candidate.economic.estimateFresh, false, 'Uncalibrated MarketEstimate must not satisfy calibrated request');
  assert.equal(evalParsed.candidate.economic.appliedCalibrations?.length, 1);
  assert.equal(evalParsed.candidate.economic.fuelLitres, '243.000000', '900km * 25 * 1.08 / 100 = 243L');

  // VIEWER redaction on matching/evaluate and matching/search
  const viewerMatchEval = await server
    .post(`${api}/matching/evaluate`)
    .set(viewerHdr)
    .send({
      listingId,
      vehicleId: tractor.id,
      trailerId: trailer.id,
      driverId: driver.id,
      currency: 'EUR',
      manualLoadedKm: '900',
      manualEmptyKm: '0',
      fuelPrice: '1.50',
      persistSnapshot: false,
    })
    .expect(200);
  assert.equal(viewerMatchEval.body.candidate.economic.costBehavior, null);
  assert.equal(viewerMatchEval.body.candidate.economic.negotiationThresholds, null);
  assert.equal(viewerMatchEval.body.candidate.economic.breakEvenThresholds, null);
  assert.equal(viewerMatchEval.body.candidate.economic.recommendations, null);
  assert.equal(viewerMatchEval.body.candidate.economic.profit, null);

  // Seed a calibrated MarketEstimate row (appliedCalibrations: [prop]) -> used while active, invalidated after ROLLBACK
  await db.marketEstimate.create({
    data: {
      id: randomUUID(),
      organizationId: orgId,
      actorId: ownerUser.id,
      listingId,
      listingVersion: 1,
      input: {
        vehicleId: tractor.id,
        trailerId: trailer.id,
        driverId: driver.id,
        currency: 'EUR',
        date: day,
        loadedKm: '900',
        emptyKm: '0',
        fuelPrice: '1.50',
        exchange: [],
        costContext: { scope: 'FULL' },
      },
      result: {
        engineVersion: '0.1.0',
        currency: 'EUR',
        distanceKm: '900',
        emptyRatio: '0',
        fuelLitres: '243.000000',
        revenue: '2400.00',
        commission: '120.00',
        knownCost: '1100.00',
        totalCost: '1100.00',
        profit: '1300.00',
        margin: '0.541667',
        breakEven: '1157.89',
        targetRevenue: '1375.00',
        costPerKm: '1.22',
        profitPerKm: '1.44',
        profitPerDay: '1300.00',
        contribution: '1300.00',
        marginGap: '0.391667',
        lines: [],
        evidence: 'B',
        explanations: [],
        coverage: 'FULL',
      },
      snapshot: {
        profiles: [
          { kind: 'COMPANY', version: 1 },
          { kind: 'CONSUMPTION', version: 1 },
        ],
        revenueSource: { label: 'MARKETPLACE_LISTING', agreed: { amount: '2400.00', currency: 'EUR' } },
        taxBasis: 'NET',
        appliedCalibrations: [
          {
            proposalId: prop.id,
            versionNumber: prop.versionNumber,
            targetScope: 'CONSUMPTION_MULTIPLIER',
            value: prop.proposedValue,
            vehicleId: tractor.id,
          },
        ],
      },
    },
  });

  const matchSearchCal = await server
    .post(`${api}/matching/search`)
    .set(ownerHdr)
    .send({
      vehicleId: tractor.id,
      trailerId: trailer.id,
      driverId: driver.id,
      currency: 'EUR',
      includeAlternatives: false,
      candidateDistances: [
        { listingId, listingVersion: 1, vehicleId: tractor.id, trailerId: trailer.id, loadedKm: '900', emptyKm: '0', source: 'USER_PROVIDED' },
      ],
    })
    .expect(200);
  const searchCalParsed = matchingSearchResponseSchema.parse(matchSearchCal.body);
  const calItem = searchCalParsed.items.find(i => i.listing.id === listingId)!;
  assert.equal(calItem.economic.estimateFresh, true, 'Calibrated MarketEstimate should hit while calibration active');
  assert.equal(calItem.economic.fuelLitres, '243.000000');

  // Pilot decision evaluate: applies calibration + server FxRateRecord (for TRY nextConfirmedJob) + ACCEPTED_CONDITIONAL_WAIT
  const pilotPayload = {
    corridorPreset: 'GEMLIK_GEBZE',
    vehicleId: tractor.id,
    trailerId: trailer.id,
    driverId: driver.id,
    startingCity: 'Gemlik',
    startingCountry: 'TR',
    finalDestinationCity: 'Gebze',
    finalDestinationCountry: 'TR',
    horizonStartAt: `${day}T08:00:00Z`,
    horizonEndAt: `${day}T20:00:00Z`,
    currency: 'EUR',
    taxBasis: 'NET',
    fuelPrice: '1.50',
    driverHourlyCost: '20.00',
    outboundTrip: {
      label: 'Gemlik -> Gebze',
      pickupCity: 'Gemlik',
      pickupCountry: 'TR',
      deliveryCity: 'Gebze',
      deliveryCountry: 'TR',
      payloadKg: 10000,
      revenue: '500.00',
      currency: 'EUR',
      pickupWindowStart: `${day}T08:00:00Z`,
      deliveryWindowEnd: `${day}T10:00:00Z`,
      approachRoadKm: '0',
      loadedRoadKm: '100',
      postDeliveryEmptyRoadKm: '0',
      driveHours: '2',
      waitHours: '0',
      tollAmount: '20.00',
      isConfirmedContract: true,
      adr: false,
    },
    emptyReturnRoadKm: '100',
    emptyReturnDriveHours: '2',
    emptyReturnTollAmount: '20.00',
    conditionalWait: {
      waitHours: '4',
      qualifiesAsDailyRest: false,
      expectedReturnRevenue: '450.00',
      expectedLoadedKm: '90',
      expectedApproachKm: '10',
      expectedPostEmptyKm: '0',
      expectedDriveHours: '2',
      expectedTollAmount: '20.00',
      waitParkingFee: '10.00',
      waitHourlyDriverCost: '20.00',
      successProbability: '0.70',
    },
    nextConfirmedJob: {
      label: 'Next TR Job',
      originCity: 'Gemlik',
      originCountry: 'TR',
      pickupEarliestAt: `${day}T11:30:00Z`,
      pickupLatestAt: `${day}T12:00:00Z`,
      confirmedRevenue: '40000.00',
      currency: 'TRY',
      estimatedVariableCost: '20000.00',
      latePenaltyAmount: '4000.00',
    },
    driverHistoryKnown: true,
  };

  const pilotCalRes = await server.post(`${api}/pilot/decision-evaluate`).set(ownerHdr).send(pilotPayload).expect(200);
  const pilotCal = pilotDecisionEvaluateResponseSchema.parse(pilotCalRes.body);
  assert.equal(pilotCal.appliedCalibrations?.length, 1);
  const waitScenario = pilotCal.scenarios.find(s => s.scenarioKey === 'CONDITIONAL_WAIT_FOR_RETURN')!;
  assert.ok(waitScenario.conditionalWaitDetails !== null);
  assert.equal(waitScenario.nextJobOpportunityCost?.status, 'MISSED_CONFIRMED_TRIP');
  // 40000 - 20000 + 4000 TRY = 24000 TRY * 0.025 (from server FxRateRecord!) = 600.00 EUR
  assert.equal(waitScenario.nextJobOpportunityCost?.totalOpportunityCost, '600.00');

  const outcomeRes = await server
    .patch(`${api}/pilot/decisions/${pilotCal.decisionId}/outcome`)
    .set(ownerHdr)
    .send({ outcome: 'ACCEPTED_CONDITIONAL_WAIT', reason: 'Conditional wait selected in test' })
    .expect(200);
  assert.equal(pilotDecisionRecordViewSchema.parse(outcomeRes.body).outcome, 'ACCEPTED_CONDITIONAL_WAIT');

  // VIEWER redaction on pilot/decision-evaluate
  const viewerPilotRes = await server.post(`${api}/pilot/decision-evaluate`).set(viewerHdr).send(pilotPayload).expect(200);
  assert.equal(viewerPilotRes.body.redactedByRole, true);
  assert.equal(viewerPilotRes.body.riskAdjusted, null);
  assert.equal(viewerPilotRes.body.recommendations, null);

  // Routing calculate with FIXTURE while calibrated -> appliedCalibrations present & cached cleanly
  const routeReq = {
    vehicleId: tractor.id,
    trailerId: trailer.id,
    driverId: driver.id,
    pickupLocation: { kind: 'FULL_ADDRESS', city: 'München', country: 'DE', addressLine: 'GVZ' },
    deliveryLocation: { kind: 'FULL_ADDRESS', city: 'Lyon', country: 'FR', addressLine: 'Port' },
    payloadKg: 18000,
    revenue: '2400.00',
    currency: 'EUR',
  };
  const routeCalRes = await server.post(`${api}/routing/calculate`).set(ownerHdr).send(routeReq).expect(200);
  const routeCal = routeCalculateResponseSchema.parse(routeCalRes.body);
  assert.equal(routeCal.alternatives[0].economicSummary?.appliedCalibrations?.length, 1);

  // G-08 (4): ROLLBACK -> new calculations immediately revert to 1.00 baseline; MarketEstimate & TenantRouteCache do NOT serve stale calibrated results!
  const rollbackRes = await server
    .patch(`${api}/pilot/calibration/proposals/${prop.id}/review`)
    .set(ownerHdr)
    .send({ decision: 'ROLLBACK', reviewNote: 'Revert to 1.00 baseline' })
    .expect(200);
  assert.equal(cpieCalibrationProposalViewSchema.parse(rollbackRes.body).status, 'ROLLED_BACK');

  const postRollbackAnalyze = await server.post(`${api}/finance/estimates/analyze`).set(ownerHdr).send(analyzePayload).expect(200);
  assert.equal(postRollbackAnalyze.body.result.fuelLitres, '25.000000');
  assert.equal(postRollbackAnalyze.body.appliedCalibrations.length, 0);

  const postRollbackSearch = await server
    .post(`${api}/matching/search`)
    .set(ownerHdr)
    .send({
      vehicleId: tractor.id,
      trailerId: trailer.id,
      driverId: driver.id,
      currency: 'EUR',
      includeAlternatives: false,
      candidateDistances: [
        { listingId, listingVersion: 1, vehicleId: tractor.id, trailerId: trailer.id, loadedKm: '900', emptyKm: '0', source: 'USER_PROVIDED' },
      ],
    })
    .expect(200);
  const postRollbackItem = matchingSearchResponseSchema.parse(postRollbackSearch.body).items.find(i => i.listing.id === listingId)!;
  assert.equal(postRollbackItem.economic.fuelLitres, '225.000000', 'Must not serve stale 243L calibrated cache after ROLLBACK');
  assert.equal(postRollbackItem.economic.appliedCalibrations?.length ?? 0, 0);

  const postRollbackRoute = await server.post(`${api}/routing/calculate`).set(ownerHdr).send(routeReq).expect(200);
  const postRollbackRouteParsed = routeCalculateResponseSchema.parse(postRollbackRoute.body);
  assert.equal(postRollbackRouteParsed.cacheHit, false, 'TenantRouteCache must isolate calibrated vs rolled-back financeContextHash');
  assert.equal(postRollbackRouteParsed.alternatives[0].economicSummary?.appliedCalibrations?.length ?? 0, 0);
});
