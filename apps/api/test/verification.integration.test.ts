import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import supertest from 'supertest';
import { createApp } from '../src/app';
import { hashPassword } from '../src/auth';
import { elevateForTest } from './security-fixture';

test('manual reviews gate listings and matching by tenant, level, rejection and expiry', async t => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/freightos_test');
  const origin = 'http://127.0.0.1:3102';
  process.env.WEB_ORIGINS = origin;
  const db = new PrismaClient();
  const app = await createApp();
  await app.init();
  t.after(async () => { await app.close(); await db.$disconnect(); });
  const api = supertest(app.getHttpServer());
  const password = randomBytes(24).toString('base64url');
  const passwordHash = await hashPassword(password);
  const org = await db.organization.create({ data: { name: 'Verification fixture', marketplacePilot: true, activities: ['CARRIER'] } });
  async function account() {
    const email = randomUUID() + '@verification.test';
    const user = await db.user.create({ data: { email, passwordHash, emailVerifiedAt: new Date(),
      memberships: { create: { role: 'OWNER', organizationId: org.id } } } });
    const login = await api.post('/api/v1/auth/login').set('Origin', origin).send({ email, password }).expect(200);
    const Cookie = (login.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
    return { id: user.id, headers: { Cookie, Origin: origin, 'X-Organization-Id': org.id } };
  }
  const subject = await account(), reviewer = await account(), second = await account();
  process.env.BILLING_ADMIN_USER_IDS = [reviewer.id, second.id].join(',');
  const endpoint = '/api/v1/trust/verification';
  const reviews = endpoint + '/reviews';
  await api.get(reviews).set(subject.headers).expect(403);
  await api.get(reviews).set(reviewer.headers).expect(403);
  await elevateForTest(db, reviewer.id);
  await elevateForTest(db, second.id);
  const other = await db.organization.create({ data: { name: 'Other tenant' } });
  await api.get(endpoint).set(subject.headers).set('X-Organization-Id', other.id).expect(404);
  const input = {
    subjectId: subject.id, revision: 1, scope: 'Test carrier', evidenceRef: 'TEST-001', status: 'APPROVED',
    level: 4, expiresAt: new Date(Date.now() + 86400000).toISOString(),
  };
  const decide = (payload: unknown) => api.post(reviews).set(reviewer.headers).send(payload as object);
  await decide({ ...input, subjectId: reviewer.id }).expect(403);
  await decide({ ...input, subjectId: randomUUID() }).expect(404);
  await decide(input).expect(403);
  const proposal = await api.post('/api/v1/security/propose').set(reviewer.headers)
    .send({ kind: 'verification', payload: input }).expect(201);
  await api.post('/api/v1/security/decide').set(second.headers).send({ id: proposal.body.id, approve: true }).expect(201);
  await decide({ ...input, level: 5 }).expect(403);
  await decide(input).expect(201);
  await decide(input).expect(201);
  assert.equal(await db.verificationReview.count({ where: { organizationId: org.id } }), 1);
  const listing = () => api.get('/api/v1/marketplace/listings').set(subject.headers);
  const denied = async () => {
    await listing().expect(403);
    await api.post('/api/v1/matching/search').set(subject.headers).send({}).expect(403);
    assert.equal((await api.get('/api/v1/marketplace/access').set(subject.headers).expect(200)).body.enabled, false);
  };
  await listing().expect(200);
  assert.equal((await api.get(endpoint).set(subject.headers).expect(200)).body.review.valid, true);
  await api.get('/api/v1/marketplace/listings').set(second.headers).expect(403);
  await decide({ ...input, revision: 2, status: 'SUSPICIOUS', expiresAt: null }).expect(201);
  await denied();
  await decide({ ...input, revision: 3, status: 'REJECTED', expiresAt: null }).expect(201);
  await denied();
  const fixture = { ...input, organizationId: org.id, reviewerId: reviewer.id };
  await db.verificationReview.create({ data: { ...fixture, revision: 4, level: 3 } });
  await denied();
  const initial = await db.verificationReview.findFirstOrThrow({ where: { organizationId: org.id, revision: 1 } });
  const expiresAt = new Date(initial.reviewedAt.getTime() + 1);
  await db.verificationReview.create({ data: { ...fixture, revision: 5, reviewedAt: initial.reviewedAt, expiresAt } });
  await denied();
  assert.equal((await api.get(endpoint).set(subject.headers).expect(200)).body.review.valid, false);
});
