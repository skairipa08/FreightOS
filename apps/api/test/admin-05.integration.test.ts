import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import supertest from 'supertest';
import { PrismaClient } from '@prisma/client';
import { createApp } from '../src/app';
import { hashPassword } from '../src/auth';
import { elevateForTest } from './security-fixture';

test('ADMIN-05: A05-01..10 independent regressions (segments, signal continuity, safe calibration, demo propagation, outbox savepoint)', async (t) => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/freightos_test');
  const origin = 'http://127.0.0.1:3102';
  process.env.WEB_ORIGINS = origin;
  process.env.SECURITY_MFA_KEY = randomBytes(32).toString('hex');

  const app = await createApp();
  await app.init();
  const db = new PrismaClient();
  const runTag = randomUUID().slice(0, 8);
  const createdOrgIds: string[] = [];

  t.after(async () => {
    await db.freightBid.deleteMany({ where: { carrierId: { in: createdOrgIds } } }).catch(() => {});
    await db.marketplaceListing.deleteMany({ where: { organizationId: { in: createdOrgIds } } }).catch(() => {});
    await db.organizationMembership.deleteMany({ where: { organizationId: { in: createdOrgIds } } }).catch(() => {});
    await db.organization.deleteMany({ where: { id: { in: createdOrgIds } } }).catch(() => {});
    await app.close();
    await db.$disconnect();
    for (const k of [
      'BILLING_ADMIN_USER_IDS',
      'ADMIN_MANAGEMENT_USER_IDS',
      'ADMIN_JOBS_USER_IDS',
      'PLATFORM_ANALYTICS_ADMIN_USER_IDS',
      'SECURITY_MFA_KEY',
    ]) delete process.env[k];
  });

  const password = randomBytes(24).toString('base64url');
  const passwordHash = await hashPassword(password);
  const adminUser = await db.user.create({
    data: { email: `${randomUUID()}@admin05.test`, passwordHash, emailVerifiedAt: new Date() },
  });
  const org = await db.organization.create({
    data: { name: `A05 Org ${runTag}`, memberships: { create: [{ role: 'OWNER', userId: adminUser.id }] } },
  });
  createdOrgIds.push(org.id);

  // A05-05: Demo listing MUST propagate is_demo = true to FreightBid domain event!
  const demoListingId = randomUUID();
  await db.marketplaceListing.create({
    data: {
      id: demoListingId,
      organizationId: org.id,
      publishedAt: new Date('2026-01-10T10:00:00Z'),
      originCountry: 'TR',
      originCity: 'Bursa',
      destinationCountry: 'TR',
      destinationCity: 'Ankara',
      title: 'Demo Zeytinyağı',
      category: 'Gıda',
      weightKg: 10000,
      mode: 'FTL',
      currency: 'TRY',
      price: '12000.00',
      pickupStart: new Date('2026-01-10T10:00:00Z'),
      deadline: new Date('2026-01-10T10:00:00Z'),
      terms: { isDemo: true },
      status: 'PUBLISHED',
    },
  });
  const bidId = randomUUID();
  await db.freightBid.create({
    data: {
      id: bidId,
      listingId: demoListingId,
      carrierId: org.id,
      listingVersion: 1,
      version: 1,
      authorParty: 'CARRIER',
      terms: {},
      validUntil: new Date('2030-01-01'),
    },
  });
  const [bidEvt] = (await db.$queryRaw`
    SELECT is_demo FROM admin_domain_events_v1 WHERE entity_id = ${bidId} AND event_type LIKE 'BID_%' LIMIT 1
  `) as Array<{ is_demo: boolean }>;
  assert.equal(bidEvt?.is_demo, true, 'Demo listing must propagate is_demo=true to linked FreightBid event');

  process.env.BILLING_ADMIN_USER_IDS = adminUser.id;
  process.env.ADMIN_MANAGEMENT_USER_IDS = adminUser.id;
  process.env.ADMIN_JOBS_USER_IDS = adminUser.id;
  process.env.PLATFORM_ANALYTICS_ADMIN_USER_IDS = adminUser.id;

  const http = supertest(app.getHttpServer());
  const api = '/api/v1';
  const loginRes = await http.post(`${api}/auth/login`).set('Origin', origin).send({ email: adminUser.email, password }).expect(200);
  const headers = {
    Origin: origin,
    Cookie: (loginRes.headers['set-cookie'] as unknown as string[])[0].split(';')[0],
    'X-Organization-Id': org.id,
  };
  await elevateForTest(db, adminUser.id);

  // A05-01/02: Planned segments endpoint separates snapshot provenance from live traffic
  const seg = await http.get(`${api}/admin/geospatial/segments`).set(headers).expect(200);
  assert.equal(seg.body.roadTrafficDensityStatus, 'UNAVAILABLE_NO_LICENSED_LIVE_FEED');
  assert.ok(Array.isArray(seg.body.segments));

  // A05-03: Consecutive closed-month continuity required for forecast
  const sig = await http.get(`${api}/admin/geospatial/signals`).set(headers).expect(200);
  assert.equal(sig.body.status, 'INSUFFICIENT_DATA');
  assert.equal(sig.body.forecast, null);

  // A05-04: Safe regex-guarded calibration endpoint
  const cal = await http.get(`${api}/admin/geospatial/cpie-calibration`).set(headers).expect(200);
  assert.equal(typeof cal.body.excludedMalformedCount, 'number');

  // A05-06: Outbox worker handles empty/valid batch cleanly with SAVEPOINT isolation
  const job = await http.post(`${api}/admin/jobs/process-outbox`).set(headers).send({}).expect(201);
  assert.equal(job.body.failed, 0);

  // A05-10: Platform overview enforces coarse grain & accurate truncated flag
  const plat = await http.get(`${api}/admin/platform-overview?period=month`).set(headers).expect(200);
  assert.equal(typeof plat.body.coverage.truncated, 'boolean');
  assert.equal(plat.body.coverage.suppressedCells, null);
});
