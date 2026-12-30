import { elevateForTest } from './security-fixture';
import { access, catalog } from '../src/billing-policy';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import supertest from 'supertest';
import { createApp } from '../src/app';
import { hashPassword } from '../src/auth';

const origin = 'http://127.0.0.1:3102';
const api = '/api/v1';
const market = api + '/marketplace';
const day = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

test('organization billing, quota race, offers, downgrade and history', async (t) => {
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
  async function account(label: string, activity: 'SHIPPER' | 'CARRIER', enabled = true) {
    const email = randomUUID() + '@example.test';
    const org = await prisma.organization.create({
      data: {
        name: label,
        activities: [activity],
        marketplacePilot: enabled,
        memberships: {
          create: { role: 'OWNER', user: { create: { email, passwordHash, emailVerifiedAt: new Date() } } },
        },
      },
    });
    const login = await http
      .post(api + '/auth/login')
      .set('Origin', origin)
      .send({ email, password })
      .expect(200);
    const cookies = login.headers['set-cookie'] as unknown as string[];
    return {
      userId: (await prisma.organizationMembership.findFirstOrThrow({ where: { organizationId: org.id } })).userId,
      id: org.id,
      headers: { Origin: origin, Cookie: cookies[0].split(';')[0], 'X-Organization-Id': org.id },
    };
  }
  const a = await account('Gönderici test', 'SHIPPER');
  const b = await account('Taşıyıcı test', 'CARRIER');
  const c = await account('Rakip test', 'CARRIER');
  const blocked = await account('Pilot dışı test', 'CARRIER', false);
  const terms = {
    title: 'Kurgusal pilot yükü',
    originCountry: 'TR',
    originCity: 'Bursa',
    destinationCountry: 'DE',
    destinationCity: 'Berlin',
    pickup: { start: day(4) + 'T07:00:00Z', end: day(4) + 'T09:00:00Z' },
    delivery: { start: day(5) + 'T07:00:00Z', end: day(5) + 'T09:00:00Z' },
    weightKg: 8000,
    category: 'Palet',
    description: 'Kurgusal test',
    mode: 'FTL',
    vehicleType: 'RIGID',
    price: '1200',
    currency: 'EUR',
    taxBasis: 'NET',
    deadline: day(3) + 'T12:00:00Z',
    originAddress: 'Kurgusal gizli adres',
    privateNote: 'Yalnızca gönderici notu',
    contact: 'Kurgusal teslim sorumlusu',
  };

  const url = api + '/billing';
  const dashboard = async () => (await http.get(url).set(a.headers).expect(200)).body;
  const post = (cmd: object) =>
    http
      .post(url)
      .set(a.headers)
      .send({ key: randomUUID(), ...cmd });
  await http
    .get(url)
    .set({ ...a.headers, 'X-Organization-Id': b.id })
    .expect(404);
  await http
    .get(url + '/admin')
    .set(a.headers)
    .expect(403);
  process.env.BILLING_ADMIN_USER_IDS = [b.userId,c.userId].join(',');
  await http.get(url + '/admin').set(b.headers).expect(403);
  await prisma.organizationMembership.create({data:{userId:c.userId,organizationId:b.id,role:'ADMIN'}});
  await elevateForTest(prisma,b.userId);
  await elevateForTest(prisma,c.userId);
  const admin = (cmd: object) => ({
    async expect(status: number) {
      const proposal = await http.post(api + '/security/propose').set(b.headers)
        .send({kind:'billing',payload:cmd}).expect(201);
      await http.post(api + '/security/decide').set({...c.headers,'X-Organization-Id':b.id})
        .send({id:proposal.body.id,approve:true}).expect(201);
      return http.post(url + '/admin').set(b.headers).send({key:randomUUID(), ...cmd}).expect(status);
    }
  });
  const { version } = (await dashboard()).pricing;
  const ids = Array.from({ length: 3 }, () => randomUUID());
  for (const id of ids)
    await http
      .post(market + '/listings')
      .set(a.headers)
      .send({ id, terms })
      .expect(201);
  assert.equal((await dashboard()).usage.listings, 0);
  const publish = (id: string, version = 1, status = 'PUBLISHED') =>
    http
      .patch(market + '/listings/' + id + '/status')
      .set(a.headers)
      .send({ version, status });
  await prisma.organization.update({ where: { id: a.id }, data: { businessVerifiedAt: new Date() } });
  await publish(ids[0]).expect(200);
  const result = await Promise.all(ids.slice(1).map((id) => publish(id)));
  assert.deepEqual(result.map((r) => r.status).sort(), [200, 409]);
  await publish(ids[0], 1, 'PAUSED').expect(200);
  await publish(ids[0], 1).expect(200);
  assert.equal((await dashboard()).usage.listings, 2);
  const activation = { action: 'activate', program: 'trial', key: randomUUID() };
  await post(activation).expect(201);
  await post(activation).expect(201);
  await post({ ...activation, program: 'solo' }).expect(409);
  const now = new Date();
  const { policy } = await catalog(prisma);
  const active = await access(prisma, a.id, policy);
  assert.ok(Math.abs(active[0].endsAt!.getTime() - now.getTime() - 30 * 86400000) < 5000);
  assert.equal((await access(prisma, a.id, policy, active[0].endsAt!))[0].program, 'expired');
  await publish(ids[1 + result.findIndex((r) => r.status === 409)]).expect(200);
  await post({
    action: 'request',
    version,
    lane: 'shipper',
    name: 'Free',
    capacity: 2,
    yearly: false,
    note: '',
  }).expect(201);
  const offer = await prisma.billingEntry.findFirstOrThrow({ where: { organizationId: a.id, kind: 'offer' } });
  await http.post(url).set(b.headers).send({ action: 'accept', offer: offer.id, key: randomUUID() }).expect(409);
  await post({ action: 'accept', offer: offer.id }).expect(409);
  await post({ action: 'cancel', lane: 'shipper' }).expect(201);
  assert.equal((await dashboard()).usage.listings, 3);
  await admin({ action: 'pilot', organizationId: c.id }).expect(201);
  assert.equal((await access(prisma, c.id, policy))[0].program, 'pilot');
  const ledger = {
    action: 'record',
    organizationId: blocked.id,
    category: 'sms',
    currency: 'TRY',
    amount: 3,
    reference: randomUUID(),
  };
  await admin(ledger).expect(201);
  await admin(ledger).expect(409);
  const report = await http
    .get(url + '/admin')
    .set(b.headers)
    .expect(200);
  assert.ok(report.body.metrics.TRY);
  const launch = new Date(Date.now() - 86400000).toISOString();
  const code = randomUUID();
  const next = {
    ...policy,
    launch,
    codes: [
      {
        code,
        discount: 25,
        referrer: b.id,
        customer: a.id,
        expires: new Date(Date.now() + 86400000).toISOString(),
      },
    ],
  };
  await admin({ action: 'catalog', version, policy: next }).expect(201);
  await admin({ action: 'catalog', version, policy }).expect(409);
  const pricing = await http.get(url + '/pricing').expect(200);
  assert.equal(pricing.body.codes, undefined);
  const org = blocked.id;
  await prisma.organization.update({
    where: { id: org },
    data: { registrationNumber: randomUUID(), businessVerifiedAt: new Date(), country: 'TR' },
  });
  const vehicle = {
    plate: 'BL ' + randomUUID().slice(0, 7),
    plateCountry: 'TR',
    make: 'Test',
    model: 'Test',
    modelYear: null,
    type: 'RIGID',
    equipment: null,
    payloadKg: 10000,
    volumeM3: null,
    pallets: null,
    odometerKm: null,
    status: 'AVAILABLE',
  };
  await http
    .post(api + '/vehicles')
    .set(blocked.headers)
    .send(vehicle)
    .expect(201);
  await http
    .post(url)
    .set(blocked.headers)
    .send({ key: randomUUID(), action: 'activate', program: 'solo' })
    .expect(201);
  const solo = (await access(prisma, org, next))[0];
  assert.equal(solo.program, 'solo');
  assert.ok(Math.abs(solo.endsAt!.getTime() - Date.now() - 365 * 86400000) < 5000);
  await http
    .post(api + '/vehicles')
    .set(blocked.headers)
    .send({ ...vehicle, plate: 'BL ' + randomUUID().slice(0, 7) })
    .expect(409);
  await post({
    action: 'request',
    lane: 'shipper',
    name: 'Starter',
    capacity: 10,
    yearly: true,
    version: pricing.body.version,
    code,
    note: '',
  }).expect(201);
  const pending = await prisma.billingEntry.findFirstOrThrow({
    where: { organizationId: a.id, kind: 'request', version: pricing.body.version },
  });
  await admin({ action: 'approve', organizationId: a.id, request: pending.id }).expect(201);
  await admin({ action: 'approve', organizationId: a.id, request: pending.id }).expect(409);
  const deal = await prisma.billingEntry.findFirstOrThrow({
    where: { organizationId: a.id, kind: 'offer' },
    orderBy: { createdAt: 'desc' },
  });
  await post({ action: 'accept', offer: deal.id }).expect(201);
  await post({ action: 'accept', offer: deal.id }).expect(409);
  const metrics = await http
    .get(url + '/admin')
    .set(b.headers)
    .expect(200);
  assert.equal(metrics.body.metrics.TRY.MRR, report.body.metrics.TRY.MRR + 120000);
  // An entitlement changes MRR without inventing a collection or an invoice.
  assert.equal(metrics.body.metrics.TRY.cash, report.body.metrics.TRY.cash);
  const settlements = () => prisma.billingEntry.findMany({
    where: { organizationId: a.id, kind: { in: ['payment', 'invoice'] } },
  });
  assert.equal((await settlements()).length, 0);
  const manualPayment = { ...ledger, organizationId: a.id, category: 'payment', reference: randomUUID(), amount: 120000 };
  await admin(manualPayment).expect(201);
  await admin(manualPayment).expect(409);
  assert.equal((await settlements()).length, 1);
  const recorded = await http.get(url + '/admin').set(b.headers).expect(200);
  assert.equal(recorded.body.metrics.TRY.cash, metrics.body.metrics.TRY.cash + manualPayment.amount);
  assert.equal(recorded.body.metrics.TRY.MRR, metrics.body.metrics.TRY.MRR);
  const exported = await http
    .get(url + '/export')
    .set(a.headers)
    .expect(200);
  assert.equal(exported.body.listings.length, 3);
  assert.equal(exported.body.vehicles.length, 0);
  await admin({ action: 'catalog', version: pricing.body.version, policy }).expect(201);
  const override = new Date(Date.now() + 10 * 86400000).toISOString();
  await admin({ action: 'pilot', organizationId: org, solo: true, end: override }).expect(201);
  assert.equal((await access(prisma, org, policy))[0].endsAt?.toISOString(), override);
  const custom = {
    ...policy.plans[0],
    name: 'Private override',
    sms: 2,
    storage: 0,
    api: null,
    features: ['fleet'],
  };
  await admin({
    action: 'offer',
    organizationId: b.id,
    plan: custom,
    currency: 'TRY',
    yearly: false,
    validUntil: override,
  }).expect(201);
  const ownOffer = await prisma.billingEntry.findFirstOrThrow({ where: { kind: 'offer', organizationId: b.id } });
  await http
    .post(url)
    .set(b.headers)
    .send({ action: 'accept', offer: ownOffer.id, key: randomUUID() })
    .expect(201);
  await admin({ ...ledger, organizationId: b.id, reference: randomUUID() }).expect(409);
  await admin({ ...ledger, organizationId: b.id, amount: 2, reference: randomUUID() }).expect(201);
  const vehicleRequest = () =>
    http
      .post(api + '/vehicles')
      .set(b.headers)
      .send({ ...vehicle, plate: 'BL ' + randomUUID().slice(0, 7) });
  const race = await Promise.all([vehicleRequest(), vehicleRequest()]);
  assert.deepEqual(race.map((x) => x.status).sort(), [201, 409]);
  const guard = await import('../src/billing-policy.js');
  const req = {
    scope: { organizationId: b.id, userId: b.userId, role: 'OWNER' },
  } as import('../src/http').ApiRequest;
  await assert.rejects(guard.enforce(prisma, req, 'storage', 1), /STORAGE_LIMIT/);
  await assert.rejects(guard.enforce(prisma, req, 'matching'), /Feature disabled/);
  await prisma.organizationMembership.update({
    where: { userId_organizationId: { userId: b.userId, organizationId: b.id } },
    data: { role: 'VIEWER' },
  });
  await http.get(url).set(b.headers).expect(403);
  await http
    .get(url + '/admin')
    .set(b.headers)
    .expect(403);
  delete process.env.BILLING_ADMIN_USER_IDS;
});
