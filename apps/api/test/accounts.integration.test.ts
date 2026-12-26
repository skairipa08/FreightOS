import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import supertest from 'supertest';
import { createApp } from '../src/app';
import { Database } from '../src/database';

const origin = 'http://127.0.0.1:3102';
const secret = () => randomBytes(24).toString('base64url');
const email = () => 'fixture-' + randomUUID() + '@sprint04.test';
const mailbox = process.env.LOCAL_MAILBOX!;
const organization = {
  legalName: 'Kurgusal Test Taşımacılık', name: 'Kurgusal Test Şirketi', country: 'TR', city: 'İstanbul',
  currency: 'EUR', timeZone: 'Europe/Istanbul', locale: 'tr', activities: ['CARRIER', 'FORWARDER'],
};

async function mail(to: string, kind: string, different?: string) {
  for (const file of await readdir(mailbox)) {
    const message = JSON.parse(await readFile(join(mailbox, file), 'utf8')) as { to: string; kind: string; text: string };
    if (message.to !== to || message.kind !== kind) continue;
    const link = new URL(message.text.trim().split('\n').at(-1)!);
    const token = new URLSearchParams(link.hash.slice(1)).get('token');
    if (token && token !== different) return token;
  }
  throw new Error('Beklenen yerel posta bulunamadı.');
}

test('Sprint 04 hesap, şirket ve üyelik akışı gerçek PostgreSQL üzerinde', async t => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/freightos_test');
  process.env.WEB_ORIGINS = origin;
  const app = await createApp();
  t.after(() => app.close());
  await app.init();
  const db = app.get(Database);
  const server = supertest(app.getHttpServer());
  const path = '/api/v1';
  const ownerEmail = email();
  const ownerPassword = secret();
  const inviteeEmail = email();
  const inviteePassword = secret();
  let owner = '';
  let orgId = '';
  let invitee = '';

  const post = (route: string, body: object, cookie?: string, org?: string) => {
    const call = server.post(path + route).set('Origin', origin).send(body);
    if (cookie) call.set('Cookie', cookie);
    if (org) call.set('X-Organization-Id', org);
    return call;
  };
  const get = (route: string, cookie: string, org?: string) => {
    const call = server.get(path + route).set('Cookie', cookie);
    if (org) call.set('X-Organization-Id', org);
    return call;
  };
  const patch = (route: string, body: object, cookie: string, org?: string) => {
    const call = server.patch(path + route).set('Origin', origin).set('Cookie', cookie).send(body);
    if (org) call.set('X-Organization-Id', org);
    return call;
  };
  const login = async (address: string, password: string) => {
    const response = await post('/auth/login', { email: address, password }).expect(200);
    return (response.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
  };
  const registration = (address: string, password: string) => ({
    firstName: 'Kurgusal', lastName: 'Sınama', email: address, password, passwordConfirmation: password, locale: 'tr',
  });

  await t.test('kayıt doğrulaması, mükerrer yanıt, e-posta ve token tekrar kullanımı', async () => {
    const input = registration(ownerEmail.toUpperCase(), ownerPassword);
    await post('/account/register', { ...input, passwordConfirmation: 'uyumsuz' }).expect(400);
    await post('/account/register', { ...input, role: 'OWNER' }).expect(400);
    const weak = 'Freight-OS-padded-2027';
    await post('/account/register', registration(ownerEmail, weak)).expect(400);
    const first = await post('/account/register', input).expect(202);
    const duplicate = await post('/account/register', { ...input, firstName: 'Değişiklik' }).expect(202);
    assert.deepEqual(first.body, duplicate.body);

    owner = await login(ownerEmail, ownerPassword);
    assert.equal((await get('/account', owner).expect(200)).body.emailVerified, false);
    await post('/organization-management', organization, owner).expect(403);
    await post('/account/verify', { token: secret() }).expect(400);
    const expired = await mail(ownerEmail, 'verify');
    await db.userActionToken.updateMany({
      where: { user: { email: ownerEmail }, kind: 'VERIFY_EMAIL' },
      data: { expiresAt: new Date(0), updatedAt: new Date(0) },
    });
    await post('/account/verify', { token: expired }).expect(400);
    await post('/account/verify/request', { email: ownerEmail, locale: 'de' }).expect(202);
    const token = await mail(ownerEmail, 'verify', expired);
    const results = await Promise.all([post('/account/verify', { token }), post('/account/verify', { token })]);
    assert.deepEqual(results.map(result => result.status).sort(), [200, 400]);
    assert.equal((await get('/account', owner).expect(200)).body.emailVerified, true);
    await patch('/account', { firstName: 'Kurgusal', lastName: 'Güncel', locale: 'en' }, owner).expect(200);
  });

  await t.test('şirket kuruluşu, sahibi ve izinsiz şirket erişimi', async () => {
    process.env.PILOT_INVITE_ONLY = 'true';
    await post('/organization-management', organization, owner).expect(403);
    process.env.PILOT_OWNER_EMAILS = ownerEmail;
    const org = await post('/organization-management', organization, owner).expect(201);
    await post('/organization-management', organization, owner).expect(409);
    delete process.env.PILOT_INVITE_ONLY;
    delete process.env.PILOT_OWNER_EMAILS;
    orgId = org.body.id;
    assert.equal(org.body.businessVerified, false);
    const list = await get('/organizations', owner).expect(200);
    assert.equal(list.body.items.find((item: { id: string }) => item.id === orgId)?.role, 'OWNER');
    const foreign = await login('owner@south.example.test', process.env.DEV_SEED_PASSWORD!);
    await get('/organization-management/profile', foreign, orgId).expect(404);
    await get('/organization-management/team', foreign, orgId).expect(404);
    await patch('/organization-management/profile', { ...organization, city: 'Ankara' }, owner, orgId).expect(200);
  });

  await t.test('davet, iptal, eşzamanlı kabul, rol yükseltme ve üyelik kaldırma', async () => {
    await post('/account/register', registration(inviteeEmail, inviteePassword)).expect(202);
    await post('/account/verify', { token: await mail(inviteeEmail, 'verify') }).expect(200);
    invitee = await login(inviteeEmail, inviteePassword);
    const org = '/organization-management';
    const body = { email: inviteeEmail, role: 'ADMIN', locale: 'tr' };
    await post(org + '/invitations', { ...body, role: 'OWNER' }, owner, orgId).expect(400);
    await post(org + '/invitations', body, owner, orgId).expect(202);
    const [initial] = (await get(org + '/invitations', owner, orgId).expect(200)).body;
    const first = await mail(inviteeEmail, 'invite');
    await post(org + '/invitations/accept', { token: first }, owner).expect(404);
    await post(org + '/invitations/' + initial.id + '/resend', {}, owner, orgId).expect(409);
    await db.organizationInvitation.update({ where: { id: initial.id }, data: { updatedAt: new Date(0) } });
    await post(org + '/invitations/' + initial.id + '/resend', {}, owner, orgId).expect(202);
    await post(org + '/invitations/accept', { token: first }, invitee).expect(404);
    const second = await mail(inviteeEmail, 'invite', first);
    await post(org + '/invitations/' + initial.id + '/revoke', {}, owner, orgId).expect(200);
    await post(org + '/invitations/accept', { token: second }, invitee).expect(404);
    await post(org + '/invitations', body, owner, orgId).expect(202);
    const files = await readdir(mailbox);
    let token = '';
    for (const file of files) {
      const message = JSON.parse(await readFile(join(mailbox, file), 'utf8'));
      if (message.to !== inviteeEmail || message.kind !== 'invite') continue;
      const value = new URLSearchParams(new URL(message.text.trim().split('\n').at(-1)).hash.slice(1)).get('token');
      if (value && value !== first && value !== second) token = value;
    }
    const outcome = await Promise.all([post(org + '/invitations/accept', { token }, invitee), post(org + '/invitations/accept', { token }, invitee)]);
    assert.equal(outcome.filter(result => result.status === 200).length, 1);
    assert.ok(outcome.some(result => [404, 409].includes(result.status)));
    await post(org + '/invitations/accept', { token }, invitee).expect(404);
    const ownerProfile = (await get('/account', owner).expect(200)).body;
    const invitedProfile = (await get('/account', invitee).expect(200)).body;
    await post(org + '/team/' + ownerProfile.id + '/remove', {}, invitee, orgId).expect(403);
    await post(org + '/team/' + ownerProfile.id + '/remove', {}, owner, orgId).expect(403);
    await patch(org + '/team/' + ownerProfile.id, { role: 'VIEWER' }, owner, orgId).expect(403);
    await post(org + '/invitations', { email: email(), role: 'ADMIN' }, invitee, orgId).expect(403);
    await patch(org + '/team/' + invitedProfile.id, { role: 'DISPATCHER' }, owner, orgId).expect(200);
    await get(org + '/team', invitee, orgId).expect(403);
    await post(org + '/team/' + invitedProfile.id + '/remove', {}, owner, orgId).expect(200);
    await get('/freight-listings', invitee, orgId).expect(404);
  });

  await t.test('parola kurtarma, aktif oturumlar, yeniden doğrulama ve audit', async () => {
    const previous = await login(ownerEmail, ownerPassword);
    const next = await post('/auth/login', { email: ownerEmail, password: ownerPassword }, previous).expect(200);
    const secondOwnerSession = (next.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
    assert.notEqual(previous, secondOwnerSession);
    await get('/auth/me', previous).expect(401);
    const initial = (await get('/account/sessions', owner).expect(200)).body;
    assert.equal(initial.length, 2);
    await post('/account/sessions/revoke-others', {}, owner).expect(200);
    await get('/auth/me', secondOwnerSession).expect(401);
    const unknown = await post('/account/password/forgot', { email: email() }).expect(202);
    const known = await post('/account/password/forgot', { email: ownerEmail }).expect(202);
    assert.deepEqual(unknown.body, known.body);
    const token = await mail(ownerEmail, 'reset');
    const password = secret();
    const reset = { token, password, passwordConfirmation: password };
    const blocked = 'password'.repeat(2);
    await post('/account/password/reset', { token, password: blocked, passwordConfirmation: blocked }).expect(400);
    const resetRace = await Promise.all([post('/account/password/reset', reset), post('/account/password/reset', reset)]);
    assert.deepEqual(resetRace.map(r => r.status).sort(), [200, 400]);
    await get('/auth/me', owner).expect(401);
    await post('/auth/login', { email: ownerEmail, password: ownerPassword }).expect(401);
    owner = await login(ownerEmail, password);
    const final = secret();
    await post('/account/password/change', { currentPassword: ownerPassword, password: final, passwordConfirmation: final }, owner).expect(401);
    await post('/account/password/change', { currentPassword: password, password: blocked, passwordConfirmation: blocked }, owner).expect(400);
    const rotated = await post('/account/password/change', { currentPassword: password, password: final, passwordConfirmation: final }, owner).expect(200);
    await get('/auth/me', owner).expect(401);
    owner = (rotated.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
    await post('/auth/logout', {}, owner).expect(204);
    await get('/auth/me', owner).expect(401);
    const eventNames = (await db.auditLog.findMany({
      where: { organizationId: orgId }, select: { action: true },
    })).map(event => event.action);
    for (const action of ['ORGANIZATION_CREATED', 'ORGANIZATION_UPDATED', 'INVITATION_CREATED', 'INVITATION_RESENT',
      'INVITATION_REVOKED', 'INVITATION_ACCEPTED', 'MEMBERSHIP_ROLE_CHANGED', 'MEMBERSHIP_REMOVED']) {
      assert.ok(eventNames.some(event => event === action));
    }
  });
});
