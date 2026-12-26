import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import supertest from 'supertest';
import { PrismaClient } from '@prisma/client';
import { createApp } from '../src/app';
import { hashPassword } from '../src/auth';
import { totp } from '../src/trust-security';
import { elevateForTest } from './security-fixture';

test('MFA challenge, recovery, device alerts, tenant isolation and approval consumption', async (t) => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/freightos_test');
  const origin = 'http://127.0.0.1:3102';
  process.env.WEB_ORIGINS = origin;
  process.env.SECURITY_MFA_KEY = randomBytes(32).toString('hex');
  const app = await createApp();
  await app.init();
  const db = new PrismaClient();
  t.after(async () => {
    await app.close();
    await db.$disconnect();
    delete process.env.BILLING_ADMIN_USER_IDS;
    delete process.env.SECURITY_MFA_KEY;
  });
  const password = randomBytes(25).toString('base64url');
  const passwordHash = await hashPassword(password);
  async function person() {
    return db.user.create({
      data: { email: randomUUID() + '@security.test', passwordHash, emailVerifiedAt: new Date() },
    });
  }
  const a = await person();
  const b = await person();
  process.env.BILLING_ADMIN_USER_IDS = [a.id, b.id].join(',');
  process.env.ADMIN_JOBS_USER_IDS = [a.id, b.id].join(',');
  const org = await db.organization.create({
    data: {
      name: 'Synthetic security team',
      memberships: {
        create: [
          { role: 'OWNER', userId: a.id },
          { role: 'ADMIN', userId: b.id },
        ],
      },
    },
  });
  const http = supertest(app.getHttpServer());
  const api = '/api/v1';
  const security = api + '/security/';
  async function login(email: string) {
    const r = await http
      .post(api + '/auth/login')
      .set('Origin', origin)
      .send({ email, password })
      .expect(200);
    return {
      Origin: origin,
      Cookie: (r.headers['set-cookie'] as unknown as string[])[0].split(';')[0],
      'X-Organization-Id': org.id,
    };
  }
  const alice = await login(a.email);
  const bob = await login(b.email);
  const post = (path: string, body: object, headers = alice) =>
    http
      .post(security + path)
      .set(headers)
      .send(body);
  const dashboard = () => http.get(api + '/billing/admin').set(alice);
  await dashboard().expect(403);
  const monitor = () => http.get(api + '/admin/overview').set(alice);
  await monitor().expect(403);
  await http
    .get(security + 'status')
    .set({ ...alice, 'X-Organization-Id': randomUUID() })
    .expect(404);
  const initial = await http
    .get(security + 'status')
    .set(alice)
    .expect(200);
  assert.equal(initial.body.fresh, false);
  assert.ok(initial.body.alerts.some((e: { kind: string }) => e.kind === 'NEW_DEVICE'));
  const setup = await post('enroll', { password }).expect(201);
  const bits = Array.from(setup.body.secret as string, (c) =>
    'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0'),
  ).join('');
  const secret = Buffer.from(bits.match(/.{8}/g)!.map((x) => parseInt(x, 2)));
  assert.equal(totp(Buffer.from('12345678901234567890'), 1), '287082');
  const code = totp(secret, Math.floor(Date.now() / 30000));
  const verified = await post('challenge', { code, password }).expect(201);
  assert.equal(verified.body.codes.length, 8);
  await post('challenge', { code, password }).expect(403);
  await post('enroll', { password }).expect(409);
  await dashboard().expect(200);
  const foreign = await db.organization.create({ data: { name: 'Other synthetic tenant' } });
  await monitor().set('X-Organization-Id', foreign.id).expect(404);
  process.env.BILLING_ADMIN_USER_IDS = b.id;
  await monitor().expect(403);
  process.env.BILLING_ADMIN_USER_IDS = [a.id, b.id].join(',');
  process.env.ADMIN_JOBS_USER_IDS = [a.id, b.id].join(',');
  const publishedAt = new Date(Date.now() - 86400000);
  const fixtures = Array.from({ length: 6 }, (_, i) => ({
    id: randomUUID(), organizationId: i === 5 ? foreign.id : org.id, publishedAt,
    originCity: 'Bursa', destinationCity: 'Ankara', originCountry: 'TR', destinationCountry: 'TR',
    title: 'Çelik sac', category: 'Sanayi', weightKg: 1234, mode: 'FTL', currency: 'TRY',
    price: '1234.51', pickupStart: new Date(Date.now()+86400000), deadline: new Date(),
    terms: {}, status: 'PUBLISHED' as const,
  }));
  await db.marketplaceListing.createMany({ data: fixtures });
  const listingId = fixtures[0].id;
  await db.marketplaceListing.update({ where: { id:listingId }, data: { version: 2 } });
  await db.freightBid.create({data:{id:randomUUID(),listingId,carrierId:foreign.id,
    listingVersion:2,version:3,authorParty:'CARRIER',terms:{},validUntil:new Date()}});
  await http.post(api+'/admin/jobs/process-outbox').set(alice).send({}).expect(201);
  await http.post(api+'/admin/jobs/process-outbox').set(alice).send({}).expect(201);
  const observed = await monitor().expect(200);
  assert.equal(observed.body.rows.length,1);
  const [row] = observed.body.rows;
  assert.equal(row.n,5);
  assert.equal(row.kg,6170);
  assert.equal(row.rate,'1234.51');
  assert.equal(row.product,'Metal ve maden · Çelik sac ve rulo');
  assert.equal(row.productCode,'METAL.CELIK_SAC');
  assert.equal(row.offers,1);
  await http.post(api+'/admin/workbook').set(alice)
    .send({city:'Bursa',product:'Metal ve maden · Çelik sac ve rulo',vehicle:'',month:'',q:''})
    .expect('Content-Type',/spreadsheetml/).expect(201);
  await db.marketplaceListing.update({where:{id:listingId},data:{publishedAt:new Date('2010-01-01T00:00:00Z')}});
  await http.post(api+'/admin/jobs/process-outbox').set(alice).send({}).expect(201);
  await http.post(api+'/admin/jobs/process-outbox').set(alice).send({}).expect(201);
  await db.marketplaceListing.delete({where:{id:fixtures[1].id}});
  await http.post(api+'/admin/jobs/process-outbox').set(alice).send({}).expect(201);
  await http.post(api+'/admin/jobs/process-outbox').set(alice).send({}).expect(201);
  assert.deepEqual((await monitor().expect(200)).body.rows,[]);
  assert.deepEqual(await db.$queryRaw`SELECT listing FROM fie_publication_v1 WHERE listing=${fixtures[1].id}::uuid`,[]);
  const second = await login(a.email);
  await post('challenge', { password, code: verified.body.codes[0] }, second).expect(201);
  await post('challenge', { password, code: verified.body.codes[0] }, second).expect(403);
  await dashboard().expect(401);
  const payload = { action: 'pilot', organizationId: org.id };
  const command = (organizationId = org.id) =>
    http
      .post(api + '/billing/admin')
      .set(second)
      .send({ ...payload, organizationId, key: randomUUID() });
  await command().expect(403);
  const { id } = (await post('propose', { kind: 'billing', payload }, second).expect(201)).body;
  await post('decide', { id, approve: true }, second).expect(403);
  await post('decide', { id, approve: true }, bob).expect(403);
  await elevateForTest(db, b.id);
  await post('decide', { id, approve: true }, bob).expect(201);
  await post('decide', { id, approve: true }, bob).expect(403);
  await command(randomUUID()).expect(403);
  await command().expect(201);
  await command().expect(403);
  assert.equal(await db.securityEvent.count({ where: { reference: id } }), 3);

  const third = await person();
  process.env.BILLING_ADMIN_USER_IDS += ',' + third.id;
  await db.organizationMembership.create({
    data: { userId: third.id, organizationId: org.id, role: 'VIEWER' },
  });
  const promote = () =>
    http
      .patch(api + '/organization-management/team/' + third.id)
      .set(second)
      .send({ role: 'ADMIN' });
  await promote().expect(403);
  const role = await post('propose', { kind: 'admin-role', payload: { userId: third.id } }, second).expect(
    201,
  );
  await post('decide', { id: role.body.id, approve: true }, bob).expect(201);
  await promote().expect(200);
  const member = await login(third.email);
  const status = await http
    .get(security + 'status')
    .set(member)
    .expect(200);
  assert.ok(status.body.alerts.some((e: { kind: string }) => e.kind === 'PRIVILEGE_CHANGED'));
  assert.equal(status.body.fresh, false);
  await db.securityElevation.updateMany({
    data: { expiresAt: new Date(0) },
    where: { sessionId: { in: (await db.session.findMany({ where: { userId: a.id } })).map((s) => s.id) } },
  });
  await command()
    .expect(403)
    .expect((r) => assert.equal(r.body.code, 'MFA_REQUIRED'));
});
