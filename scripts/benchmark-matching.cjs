const { spawnSync } = require('node:child_process');
const { randomBytes, randomUUID } = require('node:crypto');
const { resolve } = require('node:path');
const supertest = require('../apps/api/node_modules/supertest');
const { PrismaClient } = require('../apps/api/node_modules/@prisma/client');
const { createApp } = require('../apps/api/dist/src/app');
const { hashPassword } = require('../apps/api/dist/src/auth');
const {
  evaluateEligibility,
  evaluateLocation,
  evaluateEconomics,
  findAlternativeAssets,
  rankCandidates,
} = require('../packages/matching/dist');
const { syntheticP02 } = require('../packages/cpie/dist');

function percentile(sorted, p) {
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

async function main() {
  const base = new URL(process.env.TEST_DATABASE_URL ?? '');
  if (!['postgres:', 'postgresql:'].includes(base.protocol) || base.pathname !== '/freightos_test') {
    throw new Error('Benchmark requires TEST_DATABASE_URL pointing to freightos_test.');
  }
  const schema = 'sprint085_bench_' + randomUUID().replaceAll('-', '');
  base.searchParams.set('schema', schema);
  const urlStr = base.toString();
  const apiDir = resolve(__dirname, '../apps/api');

  const mig = spawnSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], {
    cwd: apiDir,
    env: { ...process.env, DATABASE_URL: urlStr },
    stdio: 'inherit',
  });
  if (mig.status !== 0) throw new Error('Benchmark migration failed.');

  const prevNodeEnv = process.env.NODE_ENV;
  const prevDbUrl = process.env.DATABASE_URL;
  const prevOrigins = process.env.WEB_ORIGINS;
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = urlStr;
  process.env.WEB_ORIGINS = 'http://127.0.0.1:3109';

  const prisma = new PrismaClient({ datasourceUrl: urlStr });
  let app = null;
  try {
    const password = randomBytes(16).toString('base64url');
    const passwordHash = await hashPassword(password);
    const carrierEmail = 'bench-carrier-' + randomUUID().slice(0, 8) + '@bench.local';

    const shipper = await prisma.organization.create({
      data: { name: 'Benchmark Shipper', activities: ['SHIPPER'], marketplacePilot: true },
    });
    const carrier = await prisma.organization.create({
      data: {
        name: 'Benchmark Carrier',
        activities: ['CARRIER'],
        marketplacePilot: true,
        memberships: {
          create: {
            role: 'OWNER',
            user: { create: { email: carrierEmail, passwordHash, emailVerifiedAt: new Date() } },
          },
        },
      },
    });

    const vehicle = await prisma.vehicle.create({
      data: {
        organizationId: carrier.id,
        plate: 'BCH 01',
        plateKey: 'BCH01',
        plateCountry: 'TR',
        make: 'Fictional',
        model: 'Bench',
        type: 'TRACTOR',
        payloadKg: 24000,
        status: 'AVAILABLE',
        lastKnownCity: 'Istanbul',
        lastKnownCountry: 'TR',
      },
    });
    const backupRigid = await prisma.vehicle.create({
      data: {
        organizationId: carrier.id,
        plate: 'BCH 02',
        plateKey: 'BCH02',
        plateCountry: 'TR',
        make: 'Fictional',
        model: 'Bench Rigid',
        type: 'RIGID',
        equipment: 'Reefer',
        payloadKg: 18000,
        status: 'AVAILABLE',
        lastKnownCity: 'Istanbul',
        lastKnownCountry: 'TR',
      },
    });
    const trailer = await prisma.vehicle.create({
      data: {
        organizationId: carrier.id,
        plate: 'BCH T1',
        plateKey: 'BCHT1',
        plateCountry: 'TR',
        make: 'Fictional',
        model: 'Bench Trailer',
        type: 'TRAILER',
        equipment: 'Curtainsider',
        payloadKg: 24000,
        volumeM3: 90,
        pallets: 33,
        status: 'AVAILABLE',
        registeredTechnical: { trailerKind: 'CURTAINSIDER' },
      },
    });
    const driver = await prisma.driver.create({
      data: {
        organizationId: carrier.id,
        firstName: 'Bench',
        lastName: 'Driver',
        licenseClass: 'CE',
        licenseExpires: new Date('2028-01-01'),
        status: 'AVAILABLE',
      },
    });

    // Seed 50,000 fictional listings in 10 batches of 5,000 across 10 lanes
    // (5,000 per country/lane; 1,000 for ES->PT exact corridor so full-scan vs partial-scan are both measurable)
    const lanes = [
      ['TR', 'Istanbul', 'DE', 'Munich'],
      ['TR', 'Izmir', 'DE', 'Frankfurt'],
      ['DE', 'Munich', 'FR', 'Lyon'],
      ['IT', 'Milan', 'NL', 'Rotterdam'],
      ['PL', 'Poznan', 'AT', 'Vienna'],
      ['FR', 'Paris', 'BE', 'Antwerp'],
      ['NL', 'Venlo', 'DE', 'Hamburg'],
      ['AT', 'Graz', 'IT', 'Bologna'],
      ['TR', 'Bursa', 'IT', 'Milan'],
      ['ES', 'Madrid', 'PT', 'Lisbon'], // 5,000 total; ES->PT with destinationCity Lisbon has 5,000? Let's make ES unique with 1/50 -> 1,000!
    ];
    const now = new Date();
    const pickupStart = new Date(now.getTime() + 3 * 86400000);
    const pickupEnd = new Date(pickupStart.getTime() + 4 * 3600000);
    const deliveryStart = new Date(pickupStart.getTime() + 2 * 86400000);
    const deliveryEnd = new Date(deliveryStart.getTime() + 6 * 3600000);

    for (let batch = 0; batch < 10; batch++) {
      const rows = [];
      for (let i = 0; i < 5000; i++) {
        const idx = batch * 5000 + i;
        const lane = idx % 50 === 0 ? ['ES', 'Bilbao', 'PT', 'Porto'] : lanes[idx % 9];
        const [oc, oci, dc, dci] = lane;
        const weightKg = 10000 + (idx % 15) * 1000;
        const price = (2200 + (idx % 20) * 80).toFixed(2);
        const deadline = new Date(now.getTime() + (1 + (idx % 40)) * 3600000);
        const terms = {
          title: `Bench Load ${idx}`,
          originCountry: oc,
          originCity: oci,
          destinationCountry: dc,
          destinationCity: dci,
          pickup: { start: pickupStart.toISOString(), end: pickupEnd.toISOString() },
          delivery: { start: deliveryStart.toISOString(), end: deliveryEnd.toISOString() },
          category: 'Industrial',
          description: 'Fictional 50k benchmark row',
          weightKg,
          volumeM3: 65,
          pallets: 24,
          vehicleType: 'TRACTOR',
          trailerKind: idx % 5 === 0 ? 'REEFER' : 'CURTAINSIDER',
          mode: 'FTL',
          temperatureC: null,
          adr: false,
          equipment: 'Curtainsider',
          price,
          currency: 'EUR',
          taxBasis: 'NET',
          paymentDays: 30,
          deadline: deadline.toISOString(),
          conditions: null,
          originAddress: null,
          destinationAddress: null,
          contact: null,
          privateNote: null,
        };
        rows.push({
          id: randomUUID(),
          organizationId: shipper.id,
          recipientId: null,
          status: 'PUBLISHED',
          version: 1,
          title: terms.title,
          originCountry: oc,
          originCity: oci,
          destinationCountry: dc,
          destinationCity: dci,
          pickupStart,
          deadline,
          weightKg,
          category: 'Industrial',
          mode: 'FTL',
          vehicleType: 'TRACTOR',
          trailerKind: terms.trailerKind,
          currency: 'EUR',
          price,
          terms,
          publishedAt: now,
        });
      }
      await prisma.marketplaceListing.createMany({ data: rows });
    }

    const totalCount = await prisma.marketplaceListing.count();
    console.log(`Seeded ${totalCount} fictional listings in isolated schema ${schema}.`);

    const domainVehicle = {
      id: vehicle.id,
      organizationId: carrier.id,
      plate: vehicle.plate,
      type: 'TRACTOR',
      status: 'AVAILABLE',
      archivedAt: null,
      payloadKg: 24000,
      volumeM3: null,
      pallets: null,
      equipment: null,
      lastKnownCity: 'Istanbul',
      lastKnownCountry: 'TR',
      lastKnownLat: null,
      lastKnownLng: null,
      locationRecordedAt: now.toISOString(),
      locationSource: 'MANUAL',
    };
    const domainBackup = {
      id: backupRigid.id,
      organizationId: carrier.id,
      plate: backupRigid.plate,
      type: 'RIGID',
      status: 'AVAILABLE',
      archivedAt: null,
      payloadKg: 18000,
      volumeM3: null,
      pallets: null,
      equipment: 'Reefer',
      lastKnownCity: 'Istanbul',
      lastKnownCountry: 'TR',
      lastKnownLat: null,
      lastKnownLng: null,
      locationRecordedAt: now.toISOString(),
      locationSource: 'MANUAL',
    };
    const domainTrailer = {
      id: trailer.id,
      organizationId: carrier.id,
      plate: trailer.plate,
      type: 'TRAILER',
      status: 'AVAILABLE',
      archivedAt: null,
      payloadKg: 24000,
      volumeM3: 90,
      pallets: 33,
      equipment: 'Curtainsider',
      trailerKind: 'CURTAINSIDER',
    };
    const domainDriver = {
      id: driver.id,
      organizationId: carrier.id,
      firstName: driver.firstName,
      lastName: driver.lastName,
      status: 'AVAILABLE',
      archivedAt: null,
      licenseClass: 'CE',
      licenseExpires: '2028-01-01',
    };

    const src = { label: 'Bench C', evidence: 'C' };
    const financeCtx = {
      currency: 'EUR',
      date: now.toISOString().slice(0, 10),
      curve: syntheticP02,
      fuelPrice: '1.50',
      fuelPriceCurrency: 'EUR',
      fuelSource: src,
      commission: '0.05',
      commissionSource: src,
      targetMargin: '0.15',
      lines: [
        { category: 'ADBLUE', status: 'ESTIMATED', quantity: '27', unit: 'L', unitPrice: '0.60', currency: 'EUR', source: src },
        { category: 'TOLL', status: 'ESTIMATED', quantity: '1800', unit: 'km', unitPrice: '0.16', currency: 'EUR', source: src },
        { category: 'DRIVER', status: 'ESTIMATED', quantity: '3', unit: 'day', unitPrice: '150', currency: 'EUR', source: src },
        { category: 'MAINT', status: 'ESTIMATED', quantity: '1800', unit: 'km', unitPrice: '0.09', currency: 'EUR', source: src },
        { category: 'TYRE', status: 'ESTIMATED', quantity: '1800', unit: 'km', unitPrice: '0.04', currency: 'EUR', source: src },
        { category: 'INSURANCE', status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: '80', currency: 'EUR', source: src },
        { category: 'OFFICE', status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: '100', currency: 'EUR', source: src },
      ],
      exchange: [],
    };

    // 1) Pure domain + cursor multi-batch query benchmark (partial scan budget 2,000 of ~16,300 TR rows)
    const iterations = 30;
    const queryTimes = [];
    const eligibilityTimes = [];
    const cpieTimes = [];
    const alternativesTimes = [];
    const rankingTimes = [];
    const totalTimes = [];
    const nowIso = now.toISOString();

    for (let r = 0; r < iterations; r++) {
      const t0 = performance.now();
      const candidateRows = [];
      let cursorId;
      while (candidateRows.length < 2000) {
        const take = Math.min(200, 2000 - candidateRows.length);
        const batch = await prisma.marketplaceListing.findMany({
          where: {
            status: 'PUBLISHED',
            organizationId: { not: carrier.id },
            deadline: { gt: now },
            OR: [{ recipientId: null }, { recipientId: carrier.id }],
            originCountry: 'TR',
          },
          orderBy: [{ deadline: 'asc' }, { id: 'asc' }],
          take,
          ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
          include: {
            organization: { select: { id: true, name: true, businessVerifiedAt: true } },
          },
        });
        candidateRows.push(...batch);
        if (batch.length < take) break;
        cursorId = batch[batch.length - 1].id;
      }
      const t1 = performance.now();

      let eligAcc = 0;
      let cpieAcc = 0;
      let altAcc = 0;
      const evaluated = [];
      for (const row of candidateRows) {
        const listing = {
          id: row.id,
          organizationId: row.organizationId,
          recipientId: row.recipientId,
          owner: { id: row.organization.id, name: row.organization.name, verified: false },
          status: row.status,
          version: row.version,
          publishedAt: row.publishedAt?.toISOString() ?? null,
          saved: false,
          terms: row.terms,
        };
        const opts = {
          nowIso,
          organizationId: carrier.id,
          manualLoadedKm: '1800',
          manualEmptyKm: '0',
          distanceSource: 'USER_PROVIDED',
          finance: financeCtx,
        };
        const te0 = performance.now();
        const elig = evaluateEligibility({ listing, vehicle: domainVehicle, trailer: domainTrailer, driver: domainDriver, openTrips: [], options: opts });
        const loc = evaluateLocation({ listing, vehicle: domainVehicle, options: opts });
        const te1 = performance.now();
        const econ = evaluateEconomics({ listing, vehicle: domainVehicle, trailer: domainTrailer, location: loc, options: opts });
        const te2 = performance.now();
        if (elig.status !== 'ELIGIBLE') {
          const ta0 = performance.now();
          findAlternativeAssets({
            listing,
            vehicles: [domainVehicle, domainBackup, domainTrailer],
            drivers: [domainDriver],
            openTrips: [],
            options: opts,
            excludeVehicleId: domainVehicle.id,
            limit: 3,
          });
          altAcc += performance.now() - ta0;
        }
        eligAcc += te1 - te0;
        cpieAcc += te2 - te1;
        evaluated.push({
          listing,
          listingVersion: listing.version,
          vehicleId: domainVehicle.id,
          vehiclePlate: domainVehicle.plate,
          trailerId: domainTrailer.id,
          trailerPlate: domainTrailer.plate,
          driverId: domainDriver.id,
          driverName: 'Bench Driver',
          eligibility: { status: elig.status, legalComplianceDisclaimer: 'NOT_FULL_LEGAL_COMPLIANCE', reasons: elig.reasons },
          operationalFit: {
            score0To100: elig.status === 'INELIGIBLE' ? 0 : 80,
            isAiProbability: false,
            policyVersion: '0.2.0-experimental',
            weightsExperimental: true,
            breakdown: {
              vehicleCapacityScore: 0.8,
              timingAvailabilityScore: 0.8,
              locationCorridorScore: loc.score0To1,
              dataCompletenessScore: 1,
              weights: { vehicleCapacity: 0.3, timingAvailability: 0.25, locationCorridor: 0.25, dataCompleteness: 0.2 },
            },
          },
          economic: econ,
          location: { ...loc, timingVerified: false },
          dataConfidence: { evidence: econ.evidence, completenessRatio: 1, missingFields: [] },
          urgency: { urgent: false, reason: null, hoursToDeadline: 48, hoursToPickup: 72 },
          alternatives: [],
          recommendationOnly: true,
        });
      }

      const tr0 = performance.now();
      rankCandidates({ candidates: evaluated, sortBy: 'total_profit', includeConditional: true, includeIneligible: false });
      const tr1 = performance.now();

      queryTimes.push(t1 - t0);
      eligibilityTimes.push(eligAcc);
      cpieTimes.push(cpieAcc);
      alternativesTimes.push(altAcc);
      rankingTimes.push(tr1 - tr0);
      totalTimes.push(tr1 - t0);
    }

    // 2) Real NestJS API End-to-End HTTP benchmark against the same 50,000-listing schema
    app = await createApp();
    await app.init();
    const http = supertest(app.getHttpServer());
    const loginRes = await http
      .post('/api/v1/auth/login')
      .set('Origin', 'http://127.0.0.1:3109')
      .send({ email: carrierEmail, password })
      .expect(200);
    const cookie = loginRes.headers['set-cookie'][0].split(';')[0];
    const authHeaders = {
      Origin: 'http://127.0.0.1:3109',
      Cookie: cookie,
      'X-Organization-Id': carrier.id,
    };

    const apiFullScanTimes = [];
    const apiPartialScanTimes = [];
    let fullScanSample = null;
    let partialScanSample = null;

    // Warm up 2 requests
    const w1 = await http.post('/api/v1/matching/search').set(authHeaders).send({ vehicleId: vehicle.id, originCountry: 'ES', limit: 20 });
    if (w1.status !== 200) throw new Error(`Warmup ES failed (${w1.status}): ${JSON.stringify(w1.body)}`);
    const w2 = await http.post('/api/v1/matching/search').set(authHeaders).send({ vehicleId: vehicle.id, originCountry: 'TR', limit: 20 });
    if (w2.status !== 200) throw new Error(`Warmup TR failed (${w2.status}): ${JSON.stringify(w2.body)}`);

    for (let r = 0; r < iterations; r++) {
      const tf0 = performance.now();
      const fullRes = await http
        .post('/api/v1/matching/search')
        .set(authHeaders)
        .send({ vehicleId: vehicle.id, originCountry: 'ES', sortBy: 'operational_fit', limit: 20 })
        .expect(200);
      apiFullScanTimes.push(performance.now() - tf0);
      if (r === 0) fullScanSample = { scanScope: fullRes.body.scanScope, timingsMs: fullRes.body.timingsMs };

      const tp0 = performance.now();
      const partRes = await http
        .post('/api/v1/matching/search')
        .set(authHeaders)
        .send({ vehicleId: vehicle.id, originCountry: 'TR', sortBy: 'operational_fit', limit: 20 })
        .expect(200);
      apiPartialScanTimes.push(performance.now() - tp0);
      if (r === 0) partialScanSample = { scanScope: partRes.body.scanScope, timingsMs: partRes.body.timingsMs };
    }

    for (const arr of [queryTimes, eligibilityTimes, cpieTimes, alternativesTimes, rankingTimes, totalTimes, apiFullScanTimes, apiPartialScanTimes]) {
      arr.sort((a, b) => a - b);
    }

    console.log(JSON.stringify({
      listingsCount: totalCount,
      cursorScanCap: 2000,
      cursorBatchSize: 200,
      iterations,
      domainPipeline_2000_of_TR: {
        candidateQueryMs: { p50: percentile(queryTimes, 50), p95: percentile(queryTimes, 95) },
        eligibilityMs: { p50: percentile(eligibilityTimes, 50), p95: percentile(eligibilityTimes, 95) },
        cpieMs: { p50: percentile(cpieTimes, 50), p95: percentile(cpieTimes, 95) },
        alternativesMs: { p50: percentile(alternativesTimes, 50), p95: percentile(alternativesTimes, 95) },
        rankingMs: { p50: percentile(rankingTimes, 50), p95: percentile(rankingTimes, 95) },
        totalMs: { p50: percentile(totalTimes, 50), p95: percentile(totalTimes, 95) },
      },
      apiE2eFullScan_ES_1000: {
        apiE2eMs: { p50: percentile(apiFullScanTimes, 50), p95: percentile(apiFullScanTimes, 95) },
        ...fullScanSample,
      },
      apiE2ePartialBudgetScan_TR_16333: {
        apiE2eMs: { p50: percentile(apiPartialScanTimes, 50), p95: percentile(apiPartialScanTimes, 95) },
        ...partialScanSample,
      },
    }, null, 2));
  } finally {
    if (app) await app.close();
    process.env.NODE_ENV = prevNodeEnv;
    process.env.DATABASE_URL = prevDbUrl;
    process.env.WEB_ORIGINS = prevOrigins;
    await prisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await prisma.$disconnect();
  }
}

main().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
