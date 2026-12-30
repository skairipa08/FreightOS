import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import supertest from 'supertest';
import { matchingEvaluateResponseSchema, matchingSearchResponseSchema, returnLoadResponseSchema } from '@freightos/contracts';
import { createApp } from '../src/app';
import { hashPassword } from '../src/auth';

const origin = 'http://127.0.0.1:3103';
const api = '/api/v1';
const market = api + '/marketplace';
const matching = api + '/matching';
const day = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

test('Sprint 08 PostgreSQL eşleştirme, dönüş yükü, gizlilik ve güncellik akışı', async t => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/freightos_test');
  process.env.WEB_ORIGINS = origin;

  const prisma = new PrismaClient();
  const app = await createApp();
  await app.init();
  t.after(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  const http = supertest(app.getHttpServer());
  const password = randomBytes(24).toString('base64url');
  const passwordHash = await hashPassword(password);

  async function account(label: string, activity: 'SHIPPER' | 'CARRIER', pilot = true) {
    const email = randomUUID() + '@matching.test.local';
    const org = await prisma.organization.create({
      data: {
        name: label,
        activities: [activity],
        marketplacePilot: pilot, businessVerifiedAt: pilot ? new Date() : null,
        memberships: {
          create: {
            role: 'OWNER',
            user: { create: { email, passwordHash, emailVerifiedAt: new Date() } },
          },
        },
      },
    });
    const login = await http.post(api + '/auth/login').set('Origin', origin).send({ email, password }).expect(200);
    const cookies = login.headers['set-cookie'] as unknown as string[];
    return { id: org.id, headers: { Origin: origin, Cookie: cookies[0].split(';')[0], 'X-Organization-Id': org.id } };
  }

  const shipper = await account('Matching Shipper', 'SHIPPER');
  const directShipper = await account('Direct Matching Shipper', 'SHIPPER');
  const carrier = await account('Matching Carrier', 'CARRIER');
  const rival = await account('Matching Rival', 'CARRIER');
  const noPilot = await account('Matching NoPilot', 'CARRIER', false);

  // Pilot guard check
  await http.post(matching + '/search').set(noPilot.headers).send({}).expect(403);

  // Create carrier fleet: tractor + curtainsider trailer + driver + backup rigid
  const tractor = (await http.post(api + '/vehicles').set(carrier.headers).send({
    plate: 'MCH ' + randomUUID().slice(0, 6),
    plateCountry: 'TR',
    make: 'Kurgusal',
    model: 'Tractor A',
    modelYear: 2024,
    type: 'TRACTOR',
    equipment: null,
    payloadKg: 24000,
    volumeM3: null,
    pallets: null,
    odometerKm: 55000,
    status: 'AVAILABLE',
    lastKnownCity: 'Istanbul',
    lastKnownCountry: 'TR',
    locationRecordedAt: new Date().toISOString(),
    locationSource: 'MANUAL',
  }).expect(201)).body;

  const trailer = (await http.post(api + '/vehicles').set(carrier.headers).send({
    plate: 'TRL ' + randomUUID().slice(0, 6),
    plateCountry: 'TR',
    make: 'Kurgusal',
    model: 'Trailer A',
    modelYear: 2024,
    type: 'TRAILER',
    equipment: 'Curtainsider',
    payloadKg: 24000,
    volumeM3: 90,
    pallets: 33,
    odometerKm: null,
    status: 'AVAILABLE',
    registeredTechnical: { trailerKind: 'CURTAINSIDER' },
  }).expect(201)).body;

  const backupRigid = (await http.post(api + '/vehicles').set(carrier.headers).send({
    plate: 'RGD ' + randomUUID().slice(0, 6),
    plateCountry: 'TR',
    make: 'Kurgusal',
    model: 'Rigid B',
    modelYear: 2023,
    type: 'RIGID',
    equipment: 'Curtainsider',
    payloadKg: 18000,
    volumeM3: 55,
    pallets: 18,
    odometerKm: 42000,
    status: 'AVAILABLE',
  }).expect(201)).body;

  const driver = (await http.post(api + '/drivers').set(carrier.headers).send({
    firstName: 'Ada',
    lastName: 'Yilmaz',
    workEmail: null,
    workPhone: null,
    licenseClass: 'CE',
    licenseExpires: day(365),
    status: 'AVAILABLE',
  }).expect(201)).body;

  // Shipper publishes 3 listings:
  // 1) Open compatible Istanbul -> Munich
  // 2) Direct request addressed ONLY to rival (carrier must NOT see it)
  // 3) Return load Munich -> Istanbul
  const openId = randomUUID();
  const directRivalId = randomUUID();
  const returnId = randomUUID();

  const makeTerms = (overrides: Record<string, unknown>) => ({
    title: 'Kurgusal yük',
    originCountry: 'TR',
    originCity: 'Istanbul',
    destinationCountry: 'DE',
    destinationCity: 'Munich',
    pickup: { start: day(3) + 'T08:00:00Z', end: day(3) + 'T12:00:00Z' },
    delivery: { start: day(5) + 'T08:00:00Z', end: day(5) + 'T14:00:00Z' },
    weightKg: 16000,
    volumeM3: 60,
    pallets: 24,
    category: 'Industrial',
    description: 'Kurgusal eşleştirme testi',
    mode: 'FTL',
    vehicleType: 'TRACTOR',
    trailerKind: 'CURTAINSIDER',
    price: '3100.00',
    currency: 'EUR',
    taxBasis: 'NET',
    deadline: day(2) + 'T18:00:00Z',
    originAddress: 'GİZLİ YÜKLEME ADRESİ',
    privateNote: 'GİZLİ GÖNDERİCİ NOTU',
    contact: 'Gizli İrtibat',
    ...overrides,
  });

  await http.post(market + '/listings').set(shipper.headers).send({ id: openId, terms: makeTerms({ title: 'Open Istanbul-Munich' }) }).expect(201);
  await http.patch(market + '/listings/' + openId + '/status').set(shipper.headers).send({ version: 1, status: 'PUBLISHED' }).expect(200);

  await http.post(market + '/listings').set(directShipper.headers).send({
    id: directRivalId,
    recipientId: rival.id,
    terms: makeTerms({ title: 'Direct Rival Only' }),
  }).expect(201);
  await http.patch(market + '/listings/' + directRivalId + '/status').set(directShipper.headers).send({ version: 1, status: 'PUBLISHED' }).expect(200);

  await http.post(market + '/listings').set(shipper.headers).send({
    id: returnId,
    terms: makeTerms({
      title: 'Return Munich-Istanbul',
      originCountry: 'DE',
      originCity: 'Munich',
      destinationCountry: 'TR',
      destinationCity: 'Istanbul',
      pickup: { start: day(6) + 'T08:00:00Z', end: day(6) + 'T12:00:00Z' },
      delivery: { start: day(8) + 'T08:00:00Z', end: day(8) + 'T16:00:00Z' },
      deadline: day(5) + 'T20:00:00Z',
      price: '2500.00',
    }),
  }).expect(201);
  await http.patch(market + '/listings/' + returnId + '/status').set(shipper.headers).send({ version: 1, status: 'PUBLISHED' }).expect(200);

  // Rival submits a confidential bid on openId — carrier matching MUST NOT leak rival bid
  await http.post(market + '/listings/' + openId + '/bids').set(rival.headers).send({
    requestKey: randomUUID(),
    listingVersion: 1,
    terms: {
      price: '2850.00',
      currency: 'EUR',
      taxBasis: 'NET',
      vehicleType: 'TRACTOR',
      trailerKind: 'CURTAINSIDER',
      pickupAt: day(3) + 'T09:00:00Z',
      deliveryAt: day(5) + 'T10:00:00Z',
      validUntil: day(2) + 'T17:00:00Z',
    },
  }).expect(201);

  // Search as carrier with candidate-scoped road distances (never broadcast across unrelated listings)
  const searchRes = await http.post(matching + '/search').set(carrier.headers).send({
    vehicleId: tractor.id,
    trailerId: trailer.id,
    driverId: driver.id,
    includeIneligible: true,
    candidateDistances: [
      { listingId: openId, listingVersion: 1, vehicleId: tractor.id, trailerId: trailer.id, loadedKm: '1800', emptyKm: '0', source: 'USER_PROVIDED' },
    ],
    currency: 'EUR',
  }).expect(200);

  const searchBody = matchingSearchResponseSchema.parse(searchRes.body);
  const rawJson = JSON.stringify(searchRes.body);
  assert.ok(!rawJson.includes('Direct Rival Only'), 'Direct request to rival leaked');
  assert.ok(!rawJson.includes('GİZLİ YÜKLEME ADRESİ'), 'Private address leaked');
  assert.ok(!rawJson.includes('GİZLİ GÖNDERİCİ NOTU'), 'Private note leaked');
  assert.ok(!rawJson.includes('2850.00'), 'Rival bid price leaked');

  const openItem = searchBody.items.find(i => i.listing.id === openId);
  const returnPreviewItem = searchBody.items.find(i => i.listing.id === returnId);
  assert.ok(openItem);
  assert.ok(returnPreviewItem);
  assert.equal(openItem.eligibility.status, 'ELIGIBLE');
  assert.equal(openItem.location.vehicleCity, 'Istanbul');
  assert.equal(openItem.location.distanceKind, 'USER_PROVIDED');
  assert.equal(openItem.location.loadedKm, 1800);
  // Candidate distances for openId must NOT leak onto returnId
  assert.equal(returnPreviewItem.location.distanceKind, 'UNAVAILABLE');
  assert.equal(returnPreviewItem.location.loadedKm, null);

  // Shared legacy manualLoadedKm across search is flagged synthetic & not comparable
  const syntheticSearch = await http.post(matching + '/search').set(carrier.headers).send({
    vehicleId: tractor.id,
    trailerId: trailer.id,
    driverId: driver.id,
    manualLoadedKm: '1800',
    manualEmptyKm: '0',
    currency: 'EUR',
  }).expect(200);
  const synBody = matchingSearchResponseSchema.parse(syntheticSearch.body);
  for (const item of synBody.items) {
    assert.equal(item.economic.comparable, false);
  }

  // A partial legacy scenario cannot supply a missing loaded road leg.
  const partial = await http.post(matching + '/search').set(carrier.headers).send({
    vehicleId: tractor.id, trailerId: trailer.id, driverId: driver.id,
    manualEmptyKm: '12', currency: 'EUR',
  }).expect(200);
  const incomplete = matchingSearchResponseSchema.parse(partial.body).items.find(item => item.listing.id === openId);
  assert.ok(incomplete);
  assert.equal(incomplete.location.loadedKm, null);
  assert.equal(incomplete.location.emptyKm, 12);
  assert.equal(incomplete.economic.comparable, false);
  const relocated = await http.post(matching + '/search').set(carrier.headers).send({
    vehicleId: tractor.id, trailerId: trailer.id, driverId: driver.id,
    manualLocation: { city: 'Bursa', country: 'TR' },
    candidateDistances: [
      { listingId: openId, listingVersion: 1, originCity: 'Istanbul', loadedKm: '1800', emptyKm: '0' },
      { listingId: openId, listingVersion: 1, originCity: 'Bursa', loadedKm: '1800', emptyKm: '155' },
    ],
  }).expect(200);
  const moved = matchingSearchResponseSchema.parse(relocated.body).items.find(item => item.listing.id === openId);
  assert.equal(moved?.location.vehicleCity, 'Bursa');
  assert.equal(moved?.location.emptyKm, 155);

  // Evaluate with snapshot persistence
  const eval1 = await http.post(matching + '/evaluate').set(carrier.headers).send({
    listingId: openId,
    listingVersion: 1,
    vehicleId: tractor.id,
    trailerId: trailer.id,
    driverId: driver.id,
    manualLoadedKm: '1800',
    manualEmptyKm: '0',
    persistSnapshot: true,
  }).expect(200);
  const eval1Body = matchingEvaluateResponseSchema.parse(eval1.body);
  assert.equal(eval1Body.staleListingWarning, false);
  assert.ok(eval1Body.snapshotId);

  // Shipper revises listing to v2 -> evaluate with listingVersion: 1 flags staleListingWarning
  await http.patch(market + '/listings/' + openId).set(shipper.headers).send({
    version: 1,
    terms: makeTerms({ title: 'Open Istanbul-Munich v2', weightKg: 17000 }),
  }).expect(200);
  const evalStale = await http.post(matching + '/evaluate').set(carrier.headers).send({
    listingId: openId,
    listingVersion: 1,
    vehicleId: tractor.id,
    trailerId: trailer.id,
    driverId: driver.id,
  }).expect(200);
  const evalStaleBody = matchingEvaluateResponseSchema.parse(evalStale.body);
  assert.equal(evalStaleBody.staleListingWarning, true);
  assert.equal(evalStaleBody.candidate.listingVersion, 2);

  // Post-match availability change: assign tractor+trailer+driver to an overlapping private trip
  const privateFreight = (await http.post(api + '/freight-listings').set(carrier.headers).send({
    originCountry: 'TR',
    originCity: 'Istanbul',
    destinationCountry: 'AT',
    destinationCity: 'Vienna',
    cargo: 'Conflict Cargo',
    weightKg: 10000,
    pickupDate: day(3),
    rateAmount: '2000',
    currency: 'EUR',
  }).expect(201)).body;

  const conflictTrip = (await http.post(api + '/trips').set(carrier.headers).send({
    freightId: privateFreight.id,
    vehicleId: tractor.id,
    trailerId: trailer.id,
    driverId: driver.id,
    plannedPickup: day(3) + 'T07:00:00Z',
    plannedDelivery: day(5) + 'T10:00:00Z',
    requiredEquipment: null,
    note: null,
    status: 'PLANNED',
  }).expect(201)).body;

  const evalAfterConflict = await http.post(matching + '/evaluate').set(carrier.headers).send({
    listingId: openId,
    vehicleId: tractor.id,
    trailerId: trailer.id,
    driverId: driver.id,
  }).expect(200);
  const conflictBody = matchingEvaluateResponseSchema.parse(evalAfterConflict.body);
  assert.equal(conflictBody.candidate.eligibility.status, 'INELIGIBLE');
  assert.ok(conflictBody.candidate.eligibility.reasons.some(r => r.code === 'TRIP_VEHICLE_OVERLAP'));

  // Return load search anchored to conflictTrip (Munich return) with candidate-scoped distance
  const returnRes = await http.post(matching + '/return-loads').set(carrier.headers).send({
    tripId: conflictTrip.id,
    originCity: 'Munich',
    originCountry: 'DE',
    returnTargetCity: 'Istanbul',
    returnTargetCountry: 'TR',
    baselinePayloadKg: 10000,
    baselineLoadedKm: '1800',
    baselineEmptyKm: '100',
    baselineEmptyReturnKm: '1800',
    candidateDistances: [
      { listingId: returnId, listingVersion: 1, vehicleId: tractor.id, trailerId: trailer.id, originCity: 'Istanbul', loadedKm: '1750', emptyKm: '0' },
      { listingId: returnId, listingVersion: 1, vehicleId: tractor.id, trailerId: trailer.id, originCity: 'Munich', loadedKm: '1750', emptyKm: '50', postEmptyKm: '0', source: 'USER_PROVIDED' },
    ],
    currency: 'EUR',
  }).expect(200);
  const returnBody = returnLoadResponseSchema.parse(returnRes.body);
  const backhaul = returnBody.items.find(i => i.listing.id === returnId);
  assert.ok(backhaul);
  assert.equal(backhaul.location.emptyKm, 50);
  assert.equal(backhaul.location.loadedKm, 1750);
  assert.equal(backhaul.returnMatch.corridorAlignment, 'EXACT_TARGET_CITY');
  const partialReturn = await http.post(matching + '/return-loads').set(carrier.headers).send({
    tripId: conflictTrip.id, originCity: 'Munich', originCountry: 'DE',
    returnTargetCity: 'Istanbul', returnTargetCountry: 'TR', manualEmptyKm: '12', currency: 'EUR',
  }).expect(200);
  const unknown = returnLoadResponseSchema.parse(partialReturn.body).items.find(i => i.listing.id === returnId);
  assert.ok(unknown);
  assert.equal(unknown.location.loadedKm, null);
  assert.equal(unknown.returnMatch.deadheadSavingsClaimed, false);
  assert.equal(unknown.returnEconomics.savedEmptyKm, null);

  // AUD-36: Verify return-loads executes cleanly with useTruckRouting enabled (outside DB transaction)
  const routedReturnRes = await http.post(matching + '/return-loads').set(carrier.headers).send({
    tripId: conflictTrip.id,
    originCity: 'Munich',
    originCountry: 'DE',
    returnTargetCity: 'Istanbul',
    returnTargetCountry: 'TR',
    baselinePayloadKg: 10000,
    baselineLoadedKm: '1800',
    baselineEmptyKm: '100',
    baselineEmptyReturnKm: '1800',
    useTruckRouting: true,
    routeBudget: 2,
    currency: 'EUR',
  }).expect(200);
  const routedReturnBody = returnLoadResponseSchema.parse(routedReturnRes.body);
  assert.ok(routedReturnBody.items.some(i => i.listing.id === returnId));

  // Role isolation: VIEWER member in carrier org receives operational match, NEVER private finance figures
  const viewerEmail = randomUUID() + '@viewer.test.local';
  const viewerUser = await prisma.user.create({ data: { email: viewerEmail, passwordHash, emailVerifiedAt: new Date() } });
  await prisma.organizationMembership.create({
    data: {
      organizationId: carrier.id,
      userId: viewerUser.id,
      role: 'VIEWER',
    },
  });
  const viewerLogin = await http.post(api + '/auth/login').set('Origin', origin).send({ email: viewerEmail, password }).expect(200);
  const viewerHeaders = {
    Origin: origin,
    Cookie: (viewerLogin.headers['set-cookie'] as unknown as string[])[0].split(';')[0],
    'X-Organization-Id': carrier.id,
  };
  const viewerEval = await http.post(matching + '/evaluate').set(viewerHeaders).send({
    listingId: openId,
    vehicleId: tractor.id,
    trailerId: trailer.id,
    driverId: driver.id,
    manualLoadedKm: '1800',
    manualEmptyKm: '0',
  }).expect(200);
  const viewerEvalBody = matchingEvaluateResponseSchema.parse(viewerEval.body);
  assert.equal(viewerEvalBody.candidate.economic.comparable, false);
  assert.equal(viewerEvalBody.candidate.economic.profit, null);
  assert.equal(viewerEvalBody.candidate.economic.totalCost, null);
  assert.ok(viewerEvalBody.candidate.economic.explanations.includes('FINANCE_ACCESS_RESTRICTED'));

  // Stale / incomplete MarketEstimate snapshot must NEVER be reused as fresh,
  // and 201st+ listing cursor scan must find listing #205 ranked #1 by profit.
  const ownerRow = await prisma.organizationMembership.findFirstOrThrow({ where: { organizationId: carrier.id, role: 'OWNER' } });
  await prisma.financeProfile.create({
    data: {
      id: randomUUID(),
      organizationId: carrier.id,
      actorId: ownerRow.userId,
      kind: 'COMPANY',
      name: 'Carrier Policy',
      scopeKey: 'carrier-policy',
      effectiveOn: new Date(day(-5)),
      version: 1,
      configuration: {
        currency: 'EUR',
        taxBasis: 'NET',
        fuelPrice: '1.50',
        adBlueRatio: '0.015',
        adBluePrice: '0.60',
        driverPerHour: '25',
        maintenancePerKm: '0.09',
        tyresPerKm: '0.04',
        commission: '0.05',
        targetMargin: '0.15',
        fixedAllocation: 'COMPANY_KM',
        annualKm: '120000',
        fixed: [{ category: 'OFFICE', amount: '12000', period: 'YEAR' }],
        source: { label: 'Verified carrier policy', evidence: 'A' },
      },
    },
  });
  await prisma.financeProfile.create({
    data: {
      id: randomUUID(),
      organizationId: carrier.id,
      actorId: ownerRow.userId,
      vehicleId: tractor.id,
      kind: 'CONSUMPTION',
      name: 'Tractor Curve',
      scopeKey: tractor.id,
      effectiveOn: new Date(day(-5)),
      version: 1,
      configuration: {
        energy: 'DIESEL',
        unit: 'L_100KM',
        configuration: 'TRACTOR_TRAILER',
        basis: 'PAYLOAD_KG',
        includesAdBlue: false,
        includesIdle: false,
        includesAuxiliary: false,
        source: { label: 'Verified telemetry curve', evidence: 'A' },
        points: [
          { kg: '0', consumption: '21' },
          { kg: '25000', consumption: '33' },
        ],
      },
    },
  });

  // Insert an incomplete/missing-snapshot MarketEstimate row for openId -> must NOT be treated as fresh
  await prisma.marketEstimate.create({
    data: {
      id: randomUUID(),
      organizationId: carrier.id,
      actorId: ownerRow.userId,
      listingId: openId,
      listingVersion: 2,
      input: { vehicleId: tractor.id, trailerId: trailer.id, currency: 'EUR', date: day(0) },
      result: {
        engineVersion: '0.1.0',
        currency: 'EUR',
        distanceKm: '1800',
        emptyRatio: '0',
        fuelLitres: '500.000000',
        revenue: '3100.00',
        commission: '155.00',
        knownCost: '1000.00',
        totalCost: '1000.00',
        profit: '2100.00',
        margin: '0.677419',
        breakEven: '1052.63',
        targetRevenue: '1250.00',
        costPerKm: '0.56',
        profitPerKm: '1.17',
        profitPerDay: '700.00',
        contribution: '2200.00',
        marginGap: '0.527419',
        lines: [],
        evidence: 'A',
        explanations: [],
        coverage: 'FULL',
      },
      snapshot: {}, // missing profiles array!
    },
  });
  const staleSnapCheck = await http.post(matching + '/evaluate').set(carrier.headers).send({
    listingId: openId,
    vehicleId: tractor.id,
    trailerId: trailer.id,
    driverId: driver.id,
    manualLoadedKm: '1800',
    manualEmptyKm: '0',
  }).expect(200);
  assert.equal(matchingEvaluateResponseSchema.parse(staleSnapCheck.body).candidate.economic.estimateFresh, false);

  // Seed 205 bulk published listings where listing #205 has latest deadline + highest freight rate
  const bulkRows = [];
  const bulkIds: string[] = [];
  for (let idx = 0; idx < 205; idx++) {
    const id = randomUUID();
    bulkIds.push(id);
    const isTop205 = idx === 204;
    const deadlineDate = new Date(Date.now() + (10 + idx) * 86_400_000);
    const pickupStartDate = new Date(Date.now() + (12 + idx) * 86_400_000);
    const pickupEndDate = new Date(pickupStartDate.getTime() + 4 * 3_600_000);
    const deliveryStartDate = new Date(pickupStartDate.getTime() + 48 * 3_600_000);
    const deliveryEndDate = new Date(deliveryStartDate.getTime() + 6 * 3_600_000);
    const termsObj = makeTerms({
      title: isTop205 ? 'Top Profit Listing 205' : `Bulk Listing ${idx}`,
      originCountry: 'DE',
      originCity: 'Berlin',
      destinationCountry: 'FR',
      destinationCity: 'Lyon',
      pickup: { start: pickupStartDate.toISOString(), end: pickupEndDate.toISOString() },
      delivery: { start: deliveryStartDate.toISOString(), end: deliveryEndDate.toISOString() },
      deadline: deadlineDate.toISOString(),
      price: isTop205 ? '9500.00' : '2200.00',
    });
    bulkRows.push({
      id,
      organizationId: shipper.id,
      status: 'PUBLISHED' as const,
      version: 1,
      publishedAt: new Date(),
      title: termsObj.title,
      category: termsObj.category,
      originCountry: 'DE',
      originCity: 'Berlin',
      destinationCountry: 'FR',
      destinationCity: 'Lyon',
      pickupStart: pickupStartDate,
      weightKg: 16000,
      mode: 'FTL' as const,
      vehicleType: 'TRACTOR' as const,
      trailerKind: 'CURTAINSIDER' as const,
      price: isTop205 ? 9500 : 2200,
      currency: 'EUR' as const,
      deadline: deadlineDate,
      terms: termsObj,
    });
  }
  await prisma.marketplaceListing.createMany({ data: bulkRows });

  const id205 = bulkIds[204];
  const id0 = bulkIds[0];

  // Create fresh complete MarketEstimate rows matching 13 freshness checks for id0 & id205
  for (const [lid, rev, profit] of [
    [id0, '2200.00', '500.00'],
    [id205, '9500.00', '6800.00'],
  ] as const) {
    await prisma.marketEstimate.create({
      data: {
        id: randomUUID(),
        organizationId: carrier.id,
        actorId: ownerRow.userId,
        listingId: lid,
        listingVersion: 1,
        input: {
          vehicleId: tractor.id,
          trailerId: trailer.id,
          driverId: driver.id,
          currency: 'EUR',
          date: day(0),
          loadedKm: '1050',
          emptyKm: '0',
          fuelPrice: '1.50',
          exchange: [],
          costContext: { scope: 'FULL' },
        },
        result: {
          engineVersion: '0.1.0',
          currency: 'EUR',
          distanceKm: '1050',
          emptyRatio: '0',
          fuelLitres: '300.000000',
          revenue: rev,
          commission: '110.00',
          knownCost: '1700.00',
          totalCost: '1700.00',
          profit,
          margin: '0.500000',
          breakEven: '1800.00',
          targetRevenue: '2100.00',
          costPerKm: '1.62',
          profitPerKm: '1.00',
          profitPerDay: '800.00',
          contribution: profit,
          marginGap: '0.100000',
          lines: [],
          evidence: 'A',
          explanations: [],
          coverage: 'FULL',
        },
        snapshot: {
          profiles: [
            { kind: 'COMPANY', version: 1 },
            { kind: 'CONSUMPTION', version: 1 },
          ],
          revenueSource: { label: 'MARKETPLACE_LISTING', agreed: { amount: rev, currency: 'EUR' } },
          taxBasis: 'NET',
        },
      },
    });
  }

  const beyond200Search = await http.post(matching + '/search').set(carrier.headers).send({
    vehicleId: tractor.id,
    trailerId: trailer.id,
    driverId: driver.id,
    originCountry: 'DE',
    sortBy: 'total_profit',
    includeAlternatives: false,
    candidateDistances: [
      { listingId: id0, listingVersion: 1, vehicleId: tractor.id, trailerId: trailer.id, loadedKm: '1050', emptyKm: '0', source: 'USER_PROVIDED' },
      { listingId: id205, listingVersion: 1, vehicleId: tractor.id, trailerId: trailer.id, loadedKm: '1050', emptyKm: '0', source: 'USER_PROVIDED' },
    ],
    currency: 'EUR',
  }).expect(200);
  const beyond200Body = matchingSearchResponseSchema.parse(beyond200Search.body);
  assert.ok(beyond200Body.scanScope.scannedListings >= 205, `Expected >=205 scanned listings, got ${beyond200Body.scanScope.scannedListings}`);
  assert.equal(beyond200Body.scanScope.partialScan, false);
  assert.equal(beyond200Body.items[0].listing.id, id205, 'Listing #205 beyond 200 ceiling must rank #1 by total_profit');
  assert.equal(beyond200Body.items[0].economic.estimateFresh, true);
  void backupRigid;
});
