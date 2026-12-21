import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import supertest from 'supertest';
import { PrismaClient } from '@prisma/client';
import { createApp } from '../src/app';
import { hashPassword } from '../src/auth';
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
  const attempts = await Promise.all(Array.from({ length: 8 }, () => allowAttempt(db, key, 3)));
  assert.equal(attempts.filter(Boolean).length, 3);
  const alice = await login(a.email);
  const bob = await login(b.email);
  const post = (path: string, body: object, headers = alice) =>
    http
      .post(security + path)
      .set(headers)
      .send(body);
  const dashboard = () => http.get(api + '/billing/admin').set(alice);
  await dashboard().expect(403);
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
  await http.get(api + '/auth/me').set(alice).expect(401);
  const cookie = (r: supertest.Response) => (r.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
  alice.Cookie = cookie(verified);
  await post('challenge', { code, password }).expect(403);
  await post('enroll', { password }).expect(409);
  await dashboard().expect(200);
  const signIn = (factor?: string) => http.post(api + '/auth/login').set('Origin', origin)
    .send({ email: a.email, password, code: factor });
  await signIn().expect(403);
  await signIn(code).expect(403);
  const freshCode = totp(secret, Math.floor(Date.now() / 30000) + 1);
  const factorLogin = await signIn(freshCode).expect(200);
  const authenticated = { ...alice, Cookie: cookie(factorLogin) };
  await http.get(api + '/auth/me').set(authenticated).expect(200);
  await http.get(api + '/billing/admin').set(authenticated).expect(403);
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
