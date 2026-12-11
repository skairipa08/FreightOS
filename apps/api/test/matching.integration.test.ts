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
        marketplacePilot: pilot,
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

  await http.post(market + '/listings').set(shipper.headers).send({
    id: directRivalId,
    recipientId: rival.id,
    terms: makeTerms({ title: 'Direct Rival Only' }),
  }).expect(201);
  await http.patch(market + '/listings/' + directRivalId + '/status').set(shipper.headers).send({ version: 1, status: 'PUBLISHED' }).expect(200);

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

  // Search as carrier
  const searchRes = await http.post(matching + '/search').set(carrier.headers).send({
    vehicleId: tractor.id,
    trailerId: trailer.id,
    driverId: driver.id,
    includeIneligible: true,
    manualLoadedKm: '1800',
    manualEmptyKm: '0',
    currency: 'EUR',
  }).expect(200);

  const searchBody = matchingSearchResponseSchema.parse(searchRes.body);
  const rawJson = JSON.stringify(searchRes.body);
  assert.ok(!rawJson.includes('Direct Rival Only'), 'Direct request to rival leaked');
  assert.ok(!rawJson.includes('GİZLİ YÜKLEME ADRESİ'), 'Private address leaked');
  assert.ok(!rawJson.includes('GİZLİ GÖNDERİCİ NOTU'), 'Private note leaked');
  assert.ok(!rawJson.includes('2850.00'), 'Rival bid price leaked');

  const openItem = searchBody.items.find(i => i.listing.id === openId);
  assert.ok(openItem);
  assert.equal(openItem.eligibility.status, 'ELIGIBLE');
  assert.equal(openItem.location.vehicleCity, 'Istanbul');

  // Evaluate with snapshot persistence
  const eval1 = await http.post(matching + '/evaluate').set(carrier.headers).send({
    listingId: openId,
    listingVersion: 1,
    vehicleId: tractor.id,
    trailerId: trailer.id,
    driverId: driver.id,
    manualLoadedKm: '1800',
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

  // Return load search anchored to conflictTrip (Munich return)
  const returnRes = await http.post(matching + '/return-loads').set(carrier.headers).send({
    tripId: conflictTrip.id,
    originCity: 'Munich',
    originCountry: 'DE',
    returnTargetCity: 'Istanbul',
    returnTargetCountry: 'TR',
    baselineLoadedKm: '1800',
    baselineEmptyKm: '100',
    manualLoadedKm: '1750',
    manualEmptyKm: '50',
    currency: 'EUR',
  }).expect(200);
  const returnBody = returnLoadResponseSchema.parse(returnRes.body);
  assert.ok(returnBody.items.some(i => i.listing.id === returnId));
  void backupRigid;
});
