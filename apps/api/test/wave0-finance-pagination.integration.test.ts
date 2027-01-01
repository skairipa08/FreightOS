import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import supertest from 'supertest';
import { financeOverview } from '@freightos/contracts';
import { createApp } from '../src/app';
import { hashPassword } from '../src/auth';
import { decimal, money } from '../src/cpie';
import { Database } from '../src/database';
import { entrySignature } from '../src/finance-ledger';

const origin = 'http://127.0.0.1:3410';
const api = '/api/v1';

test('F4 · Finance overview pagination preserves complete totals across >100 settled trips (freightos_test)', async t => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/freightos_test');
  process.env.WEB_ORIGINS = origin;

  const app = await createApp();
  await app.init();
  const db = app.get(Database);
  const server = supertest(app.getHttpServer());

  const suffix = randomUUID().slice(0, 8).toUpperCase();
  const pw = process.env.DEV_SEED_PASSWORD!;
  const orgId = randomUUID();
  const userId = randomUUID();
  const email = `f4-pagination-${suffix.toLowerCase()}@hardening.example.test`;

  t.after(async () => {
    try {
      await db.auditLog.deleteMany({ where: { organizationId: orgId } });
      await db.billingUsage.deleteMany({ where: { organizationId: orgId } });
      await db.serviceMeterEvent.deleteMany({ where: { organizationId: orgId } });
      await db.financeReconciliation.deleteMany({ where: { organizationId: orgId } });
      await db.financeEntry.deleteMany({ where: { organizationId: orgId } });
      await db.financialEstimate.deleteMany({ where: { organizationId: orgId } });
      await db.trip.deleteMany({ where: { organizationId: orgId } });
      await db.freightListing.deleteMany({ where: { organizationId: orgId } });
      await db.driver.deleteMany({ where: { organizationId: orgId } });
      await db.vehicle.deleteMany({ where: { organizationId: orgId } });
      await db.session.deleteMany({ where: { userId } });
      await db.organizationMembership.deleteMany({ where: { organizationId: orgId } });
      await db.organization.deleteMany({ where: { id: orgId } });
      await db.user.deleteMany({ where: { id: userId } });
    } finally {
      await app.close();
    }
  });

  const passwordHash = await hashPassword(pw);
  await db.user.create({
    data: { id: userId, email, passwordHash, firstName: 'Finance', lastName: 'Pagination', emailVerifiedAt: new Date() },
  });
  await db.organization.create({
    data: { id: orgId, name: `F4 Pagination Org ${suffix}`, currency: 'TRY', timeZone: 'Europe/Istanbul', locale: 'tr', activities: ['CARRIER'] },
  });
  await db.organizationMembership.create({
    data: { userId, organizationId: orgId, role: 'OWNER' },
  });

  const vehicle = await db.vehicle.create({
    data: {
      organizationId: orgId,
      plate: `34PG${suffix.slice(0, 4)}`,
      plateCountry: 'TR',
      plateKey: `34PG${suffix.slice(0, 4)}`,
      make: 'Ford',
      model: 'F-MAX',
      type: 'TRACTOR',
      status: 'AVAILABLE',
      payloadKg: 24000,
    },
  });
  const driver = await db.driver.create({
    data: {
      organizationId: orgId,
      firstName: 'F4',
      lastName: 'Driver',
      licenseClass: 'CE',
      status: 'AVAILABLE',
    },
  });
  const freight = await db.freightListing.create({
    data: {
      organizationId: orgId,
      originCity: 'İstanbul',
      originCountry: 'TR',
      destinationCity: 'İzmir',
      destinationCountry: 'TR',
      cargo: `F4-LOAD-${suffix}`,
      pickupDate: new Date('2027-01-15T00:00:00.000Z'),
      weightKg: 15000,
      distanceKm: 200,
      rateAmount: '2500.00',
      currency: 'TRY',
      status: 'ACTIVE',
    },
  });
  const estimateId = randomUUID();
  await db.financialEstimate.create({
    data: {
      id: estimateId,
      organizationId: orgId,
      freightId: freight.id,
      tripId: null,
      actorId: userId,
      engineVersion: '1.0.0',
      currency: 'TRY',
      revenue: '2500.00',
      knownCost: '1500.00',
      totalCost: '1500.00',
      profit: '1000.00',
      input: { title: 'F4 Seed Estimate' },
      snapshot: { taxBasis: 'NET' },
      result: { currency: 'TRY' },
    },
  });

  const TOTAL_SETTLED = 105;
  const TOTAL_UNRECONCILED = 2;
  const KM_PER_TRIP = 200;
  const baseMs = Date.parse('2027-01-01T08:00:00.000Z');
  const emptySig = entrySignature([]);

  let expectedRevenue = decimal();
  let expectedCost = decimal();
  let expectedProfitable = 0;
  let expectedLoss = 0;

  const settledTripsData: Array<{
    id: string;
    organizationId: string;
    reference: string;
    freightId: string;
    vehicleId: string;
    driverId: string;
    vehiclePlate: string;
    driverName: string;
    snapshot: object;
    warnings: string[];
    plannedPickup: Date;
    plannedDelivery: Date;
    startedAt: Date;
    deliveredAt: Date;
    startKm: number;
    endKm: number;
    status: 'COMPLETED';
  }> = [];

  const reconciliationsData: Array<{
    id: string;
    organizationId: string;
    tripId: string;
    estimateId: string;
    actorId: string;
    fingerprint: string;
    details: object;
  }> = [];

  // Ordered oldest (i=0) to newest (i=104) by deliveredAt so DESC order yields 104..0
  const expectedTripOrderDesc: string[] = [];
  for (let i = 0; i < TOTAL_SETTLED; i += 1) {
    const tripId = randomUUID();
    expectedTripOrderDesc.unshift(tripId);
    const isLoss = i >= 100; // 100 profitable trips (0..99) + 5 loss-making trips (100..104)
    const revStr = isLoss ? (1000 + i).toFixed(2) : (2000 + i * 10).toFixed(2);
    const costStr = isLoss ? (1500 + i * 2).toFixed(2) : (1200 + i * 5).toFixed(2);
    const revDec = decimal(revStr);
    const costDec = decimal(costStr);
    expectedRevenue = expectedRevenue.add(revDec);
    expectedCost = expectedCost.add(costDec);
    if (revDec.gt(costDec)) expectedProfitable += 1;
    if (revDec.lt(costDec)) expectedLoss += 1;

    const startedAt = new Date(baseMs + i * 60_000);
    const deliveredAt = new Date(startedAt.getTime() + 4 * 3_600_000); // 4h for 200km = 50 km/h
    settledTripsData.push({
      id: tripId,
      organizationId: orgId,
      reference: `F4-${suffix}-${String(i + 1).padStart(3, '0')}`,
      freightId: freight.id,
      vehicleId: vehicle.id,
      driverId: driver.id,
      vehiclePlate: vehicle.plate,
      driverName: 'F4 Driver',
      snapshot: {
        cargo: freight.cargo,
        originCity: 'İstanbul',
        originCountry: 'TR',
        destinationCity: 'İzmir',
        destinationCountry: 'TR',
        weightKg: 15000,
        pickupDate: '2027-01-15',
        agreedFreight: { amount: revStr, currency: 'TRY', distanceKm: KM_PER_TRIP },
      },
      warnings: [],
      plannedPickup: startedAt,
      plannedDelivery: deliveredAt,
      startedAt,
      deliveredAt,
      startKm: 1000,
      endKm: 1000 + KM_PER_TRIP,
      status: 'COMPLETED',
    });

    reconciliationsData.push({
      id: randomUUID(),
      organizationId: orgId,
      tripId,
      estimateId,
      actorId: userId,
      fingerprint: createHash('sha256').update(`f4-${tripId}`).digest('hex'),
      details: {
        signature: emptySig,
        revenue: revStr,
        cost: costStr,
        basis: 'NET',
        waiting: [],
        input: {
          currency: 'TRY',
          estimateId,
          reason: `F4 mutabakat #${i + 1}`,
          exchange: [],
          customer: `Müşteri ${i + 1}`,
        },
      },
    });
  }

  // Also add 2 completed unreconciled trips to verify incompleteTrips stays accurate
  for (let u = 0; u < TOTAL_UNRECONCILED; u += 1) {
    const startedAt = new Date(baseMs + (TOTAL_SETTLED + u) * 60_000);
    const deliveredAt = new Date(startedAt.getTime() + 4 * 3_600_000);
    settledTripsData.push({
      id: randomUUID(),
      organizationId: orgId,
      reference: `F4U-${suffix}-${u + 1}`,
      freightId: freight.id,
      vehicleId: vehicle.id,
      driverId: driver.id,
      vehiclePlate: vehicle.plate,
      driverName: 'F4 Driver',
      snapshot: {
        cargo: freight.cargo,
        originCity: 'İstanbul',
        originCountry: 'TR',
        destinationCity: 'İzmir',
        destinationCountry: 'TR',
        weightKg: 15000,
        pickupDate: '2027-01-15',
      },
      warnings: [],
      plannedPickup: startedAt,
      plannedDelivery: deliveredAt,
      startedAt,
      deliveredAt,
      startKm: 1000,
      endKm: 1000 + KM_PER_TRIP,
      status: 'COMPLETED',
    });
  }

  await db.trip.createMany({ data: settledTripsData });
  await db.financeReconciliation.createMany({ data: reconciliationsData });

  const auth = await server.post(`${api}/auth/login`).set('Origin', origin).send({ email, password: pw }).expect(200);
  const cookie = (auth.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
  const headers = { Cookie: cookie, 'X-Organization-Id': orgId, Origin: origin };

  const expectedProfit = expectedRevenue.sub(expectedCost);
  const expectedTotalKm = TOTAL_SETTLED * KM_PER_TRIP;
  const expectedTotals = [{
    currency: 'TRY',
    basis: 'NET',
    revenue: money(expectedRevenue),
    cost: money(expectedCost),
    profit: money(expectedProfit),
    margin: expectedProfit.div(expectedRevenue).toFixed(6),
    costPerKm: money(expectedCost.div(expectedTotalKm)),
    withDistance: TOTAL_SETTLED,
    profitable: expectedProfitable,
    loss: expectedLoss,
  }];

  // Page 1 (default /finance/overview)
  const page1Res = await server.get(`${api}/finance/overview`).set(headers).expect(200);
  const page1 = financeOverview.parse(page1Res.body);
  assert.equal(page1.fleet?.length, 100);
  assert.deepEqual(page1.fleetPagination, {
    page: 1,
    limit: 100,
    totalCount: TOTAL_SETTLED,
    totalPages: 2,
    hasMore: true,
  });
  assert.equal(page1.completeTrips, TOTAL_SETTLED);
  assert.equal(page1.incompleteTrips, TOTAL_UNRECONCILED);
  assert.deepEqual(page1.totals, expectedTotals);

  // Page 2 (?fleetPage=2&fleetLimit=100)
  const page2Res = await server.get(`${api}/finance/overview?fleetPage=2&fleetLimit=100`).set(headers).expect(200);
  const page2 = financeOverview.parse(page2Res.body);
  assert.equal(page2.fleet?.length, 5);
  assert.deepEqual(page2.fleetPagination, {
    page: 2,
    limit: 100,
    totalCount: TOTAL_SETTLED,
    totalPages: 2,
    hasMore: false,
  });
  assert.equal(page2.completeTrips, TOTAL_SETTLED);
  assert.equal(page2.incompleteTrips, TOTAL_UNRECONCILED);
  assert.deepEqual(page2.totals, page1.totals, 'Totals on page 2 must be identical to page 1');

  // Verify zero overlap and exact 105-trip completeness across page 1 + page 2
  const page1Ids = page1.fleet!.map(row => row.tripId);
  const page2Ids = page2.fleet!.map(row => row.tripId);
  const page1Set = new Set(page1Ids);
  for (const id of page2Ids) {
    assert.equal(page1Set.has(id), false, `Page 2 tripId ${id} must not overlap Page 1`);
  }
  assert.deepEqual([...page1Ids, ...page2Ids], expectedTripOrderDesc);

  // Custom page size (?fleetPage=3&fleetLimit=50) -> 5 remaining rows, same totals
  const page3Res = await server.get(`${api}/finance/overview?fleetPage=3&fleetLimit=50`).set(headers).expect(200);
  const page3 = financeOverview.parse(page3Res.body);
  assert.equal(page3.fleet?.length, 5);
  assert.deepEqual(page3.fleetPagination, {
    page: 3,
    limit: 50,
    totalCount: TOTAL_SETTLED,
    totalPages: 3,
    hasMore: false,
  });
  assert.equal(page3.completeTrips, TOTAL_SETTLED);
  assert.deepEqual(page3.totals, page1.totals);
  assert.deepEqual(page3.fleet!.map(r => r.tripId), page2Ids);

  // Beyond last page -> 0 rows, totals still preserved
  const beyondRes = await server.get(`${api}/finance/overview?fleetPage=3&fleetLimit=100`).set(headers).expect(200);
  const beyond = financeOverview.parse(beyondRes.body);
  assert.equal(beyond.fleet?.length, 0);
  assert.deepEqual(beyond.fleetPagination, {
    page: 3,
    limit: 100,
    totalCount: TOTAL_SETTLED,
    totalPages: 2,
    hasMore: false,
  });
  assert.equal(beyond.completeTrips, TOTAL_SETTLED);
  assert.deepEqual(beyond.totals, page1.totals);

  // Invalid query bounds rejected with 400
  await server.get(`${api}/finance/overview?fleetLimit=101`).set(headers).expect(400);
  await server.get(`${api}/finance/overview?fleetPage=0`).set(headers).expect(400);
});
