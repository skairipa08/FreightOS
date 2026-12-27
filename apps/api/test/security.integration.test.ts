import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import supertest from 'supertest';
import { PrismaClient } from '@prisma/client';
import { createApp } from '../src/app';
import { hashPassword } from '../src/auth';
import { CONFIG, type Config } from '../src/config';
import { tokenDigest } from '../src/account-tokens';
import { allowAttempt } from '../src/identity-limit';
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
  const key = randomUUID();
  const otherReplica = new PrismaClient();
  t.after(() => otherReplica.$disconnect());
  const attempts = await Promise.all(Array.from({ length: 8 }, (_, i) => allowAttempt(i % 2 ? db : otherReplica, key, 3)));
  assert.equal(attempts.filter(Boolean).length, 3);
  const prefix = tokenDigest(key).slice(0, 2);
  const expired = Array.from({ length: 24 }, (_, i) => prefix + i.toString(16).padStart(62, '0'));
  await db.$executeRaw`INSERT INTO "IdentityLimit" ("key", "expiresAt", attempts)
    SELECT value, NOW() - INTERVAL '1 hour', 1 FROM unnest(${expired}::text[]) AS value`;
  await db.$executeRaw`UPDATE "IdentityLimit" SET "expiresAt" = NOW() - INTERVAL '1 second'
    WHERE "key" = ${tokenDigest(key)}`;
  assert.equal(await allowAttempt(otherReplica, key, 3), true);
  const [remaining] = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "IdentityLimit"
    WHERE "key" = ANY(${expired}::text[])`;
  assert.equal(remaining.n, 8);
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
  await avoidRollover();
  const code = totp(secret, Math.floor(Date.now() / 30000));
  const verified = await post('challenge', { code, password }).expect(201);
  assert.equal(verified.body.codes.length, 8);
  await http.get(api + '/auth/me').set(alice).expect(401);
  const cookie = (r: supertest.Response) => (r.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
  alice.Cookie = cookie(verified);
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
  const signIn = (factor?: string) => http.post(api + '/auth/login').set('Origin', origin)
    .send({ email: a.email, password, code: factor });
  await signIn().expect(403);
  await signIn(code).expect(403);
  const freshCode = verified.body.codes[2];
  const factorLogin = await signIn(freshCode).expect(200);
  const authenticated = { ...alice, Cookie: cookie(factorLogin) };
  await http.get(api + '/auth/me').set(authenticated).expect(200);
  await http.get(api + '/billing/admin').set(authenticated).expect(403);
  const changed = randomBytes(24).toString('hex');
  await http.post(api + '/account/password/change').set(authenticated)
    .send({ currentPassword: password, password: changed, passwordConfirmation: changed }).expect(403);
  const race = await Promise.all([signIn(verified.body.codes[1]), signIn(verified.body.codes[1])]);
  assert.deepEqual(race.map(r => r.status).sort(), [200, 403]);
  await http.get(api + '/auth/me').set(authenticated).expect(401);
  const second = { ...alice, Cookie: cookie(race.find(r => r.status === 200)!) };
  await http.get(api + '/auth/me').set({ ...second, Cookie: second.Cookie + '; ' + second.Cookie }).expect(401);
  const recovered = await post('challenge', { password, code: verified.body.codes[0] }, second).expect(201);
  await http.get(api + '/auth/me').set(second).expect(401);
  second.Cookie = cookie(recovered);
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
  const stale = await login(third.email);
  await db.session.updateMany({ where: { userId: third.id }, data: { updatedAt: new Date(0) } });
  await http.get(api + '/auth/me').set(stale).expect(401);
  await http.post(api + '/auth/activity').set(stale).send({}).expect(401);
  const member = await login(third.email);
  const status = await http
    .get(security + 'status')
    .set(member)
    .expect(200);
  assert.ok(status.body.alerts.some((e: { kind: string }) => e.kind === 'PRIVILEGE_CHANGED'));
  assert.equal(status.body.fresh, false);
  await db.organizationMembership.deleteMany({ where: { organizationId: org.id, userId: third.id } });
  await http.get(security + 'status').set(member).expect(404);
  await db.session.updateMany({ where: { userId: third.id }, data: { expiresAt: new Date(0) } });
  await http.get(api + '/auth/me').set(member).expect(401);
  await db.user.update({ where: { id: b.id }, data: { disabledAt: new Date() } });
  await http.get(api + '/auth/me').set(bob).expect(401);
  await http.post(api + '/auth/login').set('Origin', origin).send({ email: b.email, password }).expect(401);
  await db.securityElevation.updateMany({
    data: { expiresAt: new Date(0) },
    where: { sessionId: { in: (await db.session.findMany({ where: { userId: a.id } })).map((s) => s.id) } },
  });
  await command()
    .expect(403)
    .expect((r) => assert.equal(r.body.code, 'MFA_REQUIRED'));
});

async function avoidRollover() {
  const remaining = 30000 - (Date.now() % 30000);
  if (remaining < 3500) await new Promise(resolve => setTimeout(resolve, remaining + 100));
}

function decodeSeed(value: string) {
  const bits = Array.from(value, c => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  return Buffer.from(bits.match(/.{8}/g)!.map(x => parseInt(x, 2)));
}

test('non-platform enrollment, polling, distributed ingress and atomic factor replacement', async t => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/freightos_test');
  const origin = 'http://127.0.0.1:3102';
  process.env.WEB_ORIGINS = origin;
  process.env.SECURITY_MFA_KEY = randomBytes(32).toString('hex');
  const db = new PrismaClient();
  const app = await createApp();
  await app.init();
  t.after(async () => {
    delete process.env.SECURITY_MFA_KEY;
    await db.$disconnect();
    await app.close();
  });
  const http = supertest(app.getHttpServer());
  const config = app.get<Config>(CONFIG);
  const auth = { email: randomUUID() + '@fixture.invalid', password: randomBytes(28).toString('hex') };
  const user = await db.user.create({ data: { email: auth.email, passwordHash: await hashPassword(auth.password), emailVerifiedAt: new Date() } });
  const org = await db.organization.create({ data: { name: 'Synthetic team',
    memberships: { create: { userId: user.id, role: 'ACCOUNTANT' } } } });
  const post = (path: string, body: object) => http.post('/api/v1/' + path).set('Origin', origin).send(body);
  const cookie = (r: supertest.Response) => (r.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
  const headers = { Cookie: cookie(await post('auth/login', auth).expect(200)), 'X-Organization-Id': org.id };
  const session = await db.session.findFirstOrThrow({ where: { userId: user.id } });
  const idle = new Date(Date.now() - 25 * 60000);
  await db.session.update({ where: { id: session.id }, data: { updatedAt: idle } });
  await http.get('/api/v1/security/status').set(headers).expect(200);
  await http.get('/api/v1/organizations').set(headers).expect(200);
  assert.equal((await db.session.findUniqueOrThrow({ where: { id: session.id } })).updatedAt.getTime(), idle.getTime());
  await post('auth/activity', {}).set(headers).expect(204);
  assert.ok((await db.session.findUniqueOrThrow({ where: { id: session.id } })).updatedAt > idle);
  const { password } = auth;
  const setup = await post('security/enroll', { password }).set(headers).expect(201);
  const old = decodeSeed(setup.body.secret);
  await avoidRollover();
  const step = Math.floor(Date.now() / 30000);
  const enrolled = await post('security/challenge', { password, code: totp(old, step) }).set(headers).expect(201);
  headers.Cookie = cookie(enrolled);
  const status = await http.get('/api/v1/security/status').set(headers).expect(200);
  assert.equal(status.body.admin, false);
  assert.equal(status.body.fresh, true);
  await http.get('/api/v1/billing/admin').set(headers).expect(403);
  const ticket = (await post('auth/factor/setup', auth).expect(201)).body;
  const next = decodeSeed(ticket.secret);
  await avoidRollover();
  const body = { ...auth, issued: ticket.issued, ticket: ticket.ticket, code: enrolled.body.codes[0],
    nextCode: totp(next, Math.floor(Date.now() / 30000)) };
  await post('auth/factor/replace', { ...body, code: 'é23456' }).expect(400);
  await post('auth/factor/replace', { ...body, issued: 1 }).expect(401);
  await post('auth/factor/replace', { ...body, code: '0'.repeat(32) }).expect(401);
  const replace = () => post('auth/factor/replace', body);
  const results = await Promise.all([replace(), replace()]);
  assert.deepEqual(results.map(r => r.status).sort(), [201, 401]);
  assert.equal(await db.securityElevation.count({ where: { sessionId: session.id } }), 0);
  await http.get('/api/v1/auth/me').set(headers).expect(401);
  await post('auth/login', { ...auth, code: enrolled.body.codes[1] }).expect(403);
  await post('auth/login', { ...auth, code: totp(old, Math.floor(Date.now() / 30000)) }).expect(403);
  const codes = results.find(r => r.status === 201)!.body.codes;
  const restored = await post('auth/login', { ...auth, code: codes[0] }).expect(200);
  headers.Cookie = cookie(restored);
  const factor = await db.securityFactor.findUniqueOrThrow({ where: { userId: user.id } });
  assert.ok(!factor.recovery.includes(tokenDigest(enrolled.body.codes[2])));
  assert.equal(factor.recovery.length, 7);

  // The test application has a loopback peer. Activate the production policy on this isolated instance only.
  config.nodeEnv = 'production';
  await post('account/sessions/revoke-others', {}).set(headers).expect(403);
  await http.get('/api/v1/trust/requests/' + randomUUID() + '/export').set(headers).expect(403);
  const elevated = await post('security/challenge', { password, code: codes[1] }).set(headers).expect(201);
  headers.Cookie = cookie(elevated);
  await post('account/sessions/revoke-others', {}).set(headers).expect(200);
  await post('account/sessions/revoke-others', {}).set(headers).expect(403);
  const spoof = (i: number) => post('auth/login', auth).set('X-Forwarded-For', '192.0.2.' + i)
    .set('X-FreightOS-Client-IP', '192.0.2.' + i);
  await spoof(1).expect(429);
  config.trustedIngress = '127.0.0.1';
  await spoof(2).expect(403);
  await spoof(3).expect(403);
  const replica = await createApp();
  await replica.init();
  t.after(() => replica.close());
  const replicaConfig = replica.get<Config>(CONFIG);
  replicaConfig.nodeEnv = 'production';
  replicaConfig.trustedIngress = '127.0.0.1';
  const other = supertest(replica.getHttpServer());
  const replicaLogin = (index: number, email: string) => other.post('/api/v1/auth/login')
    .set('Origin', origin).set('X-FreightOS-Client-IP', '192.0.2.' + index).send({ ...auth, email });
  for (let i = 4; i <= 11; i++) await replicaLogin(i, auth.email).expect(403);
  await spoof(12).expect(429);
  await replicaLogin(12, randomUUID() + '@fixture.invalid').expect(401);

  // One canonical account budget across endpoints, peers, whitespace and replicas.
  const mailbox = randomUUID() + '@example.test';
  const mail = (index: number, email: string) => (index % 2 ? http : other)
    .post('/api/v1/account/' + (index % 2 ? 'verify/request' : 'password/forgot'))
    .set('Origin', origin).set('X-FreightOS-Client-IP', '192.0.2.' + (index + 20))
    .send({ email, locale: 'en' });
  for (let i = 0; i < 10; i++) {
    await mail(i, ' '.repeat(i === 9 ? 260 : i) + mailbox.toUpperCase() + ' ').expect(202);
  }
  await mail(10, mailbox).expect(429);
  await mail(11, '\t' + mailbox + '\n').expect(429);
  await mail(10, randomUUID() + '@example.test').expect(202);

  // Last membership removed. Personal proofs cannot grant or restore organization access.
  await db.organizationMembership.deleteMany({ where: { userId: user.id } });
  await post('security/challenge', { password, code: codes[2] }).set(headers).expect(404);
  const personal = { Cookie: headers.Cookie };
  const otherToken = randomBytes(32).toString('base64url');
  await db.session.create({ data: { userId: user.id, tokenHash: tokenDigest(otherToken),
    expiresAt: new Date(Date.now() + 600000) } });
  const revoke = (code: string) => post('account/sessions/revoke-others',
    { currentPassword: password, code }).set(personal);
  await revoke(codes[1]).expect(403);
  const attempts = await Promise.all([revoke(codes[2]), revoke(codes[2])]);
  assert.deepEqual(attempts.map(r => r.status).sort(), [200, 403]);
  await http.get('/api/v1/auth/me').set('Cookie', 'freightos_session=' + otherToken).expect(401);
  const newPassword = randomBytes(20).toString('hex') + '\u{1F69A}'.repeat(88);
  const change = (code: string) => post('account/password/change', { currentPassword: password,
    password: newPassword, passwordConfirmation: newPassword, code }).set(personal);
  await change(codes[2]).expect(403);
  const changed = await change(codes[3]).expect(200);
  await http.get('/api/v1/auth/me').set(personal).expect(401);
  await http.get('/api/v1/auth/me').set('Cookie', cookie(changed)).expect(200);
  await http.get('/api/v1/security/status').set({ ...headers, Cookie: cookie(changed) }).expect(404);
  assert.equal(await db.securityElevation.count({ where: { sessionId:
    { in: (await db.session.findMany({ where: { userId: user.id } })).map(s => s.id) } } }), 0);
});
