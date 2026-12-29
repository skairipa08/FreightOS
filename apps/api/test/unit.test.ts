import type { Response } from 'express';
import { sendError, validInputShape, validQuery } from '../src/http';
import { WebhookEmailProvider } from '../src/messaging/email-provider';
import { TwilioSmsProvider } from '../src/messaging/sms-provider';
import { createHmac, randomBytes } from 'node:crypto';
import { screenPassword } from '../src/password-policy';
import { clientBucket } from '../src/identity-limit';
import { permits, requiresElevation, type Permission } from '../src/authorization';
import { clockStep, validTotp, totp, open, seal } from '../src/mfa';
import { locationAccess, TripLocations } from '../src/trip-location';
import { MetNorwayAdapter } from '@freightos/routing';
import { readTruckRoutes } from '../src/marketplace-routes';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registrationSchema, resetPasswordSchema, changePasswordSchema, freightInputSchema, freightPatchSchema, freightQuerySchema } from '@freightos/contracts';
import type { Role } from '@freightos/contracts';
import { readConfig } from '../src/config';

test('SEC-03 organization role decisions cover every permission', () => {
  assert.equal(permits('UNKNOWN' as Role, 'read'), false);
  assert.equal(permits('OWNER', 'UNKNOWN' as Permission), false);
  const roles: Record<Role, true> = {
    OWNER: true, ADMIN: true, DISPATCHER: true, ACCOUNTANT: true, DRIVER: true, VIEWER: true,
  };
  const all = Object.keys(roles) as Role[];
  const managers: Role[] = ['OWNER', 'ADMIN'];
  const operations: Role[] = [...managers, 'DISPATCHER'];
  const finance: Role[] = [...managers, 'ACCOUNTANT'];
  const expected: Record<Permission, Role[]> = {
    'trust-self': all,
    'driver-tasks': ['DRIVER'],
    'delivery-proof': [...operations, 'DRIVER'],
    read: [...operations, 'ACCOUNTANT', 'VIEWER'],
    write: operations,
    archive: managers,
    team: managers,
    settings: ['OWNER'],
    'fleet-manage': managers,
    dispatch: operations,
    'finance-read': finance,
    'finance-estimate': operations,
    'finance-profile': managers,
    'finance-cost': managers,
    'finance-revenue': managers,
    'finance-correct': managers,
    'finance-export': finance,
    'marketplace-write': operations,
    'marketplace-book': managers,
    'documents-verify': managers,
    'documents-quarantine-release': managers,
    'documents-anonymize': managers,
    'documents-share': operations,
  };
  for (const permission of Object.keys(expected) as Permission[]) {
    for (const role of all) {
      assert.equal(permits(role, permission), expected[permission].includes(role), `${role} / ${permission}`);
    }
  }
});

test('sözleşme hatalı ISO kodlarını, finansal sayı tipini ve bilinmeyen filtreleri reddeder', () => {
  const freight = {
    originCity: 'Berlin', originCountry: 'DE', destinationCity: 'Rotterdam', destinationCountry: 'NL',
    cargo: 'Palet', pickupDate: '2027-02-14', weightKg: 1000, rateAmount: '1200.12', currency: 'EUR',
  };
  assert.equal(freightInputSchema.safeParse(freight).success, true);
  for (const patch of [{ originCountry: 'ZZ' }, { currency: 'ZZZ' }, { rateAmount: 1.01 }, { rateAmount: '1.001' },
    { pickupDate: '2027-02-31' }, { organizationId: 'unchecked' }]) {
    assert.equal(freightInputSchema.safeParse({ ...freight, ...patch }).success, false);
  }
  assert.equal(freightPatchSchema.safeParse({ version: 1 }).success, false);
  assert.equal(freightPatchSchema.safeParse({ version: 1, distanceKm: null }).success, true);
  for (const values of [{ limit: '51' }, { sort: 'currency' }, { price: '22' }, { page: ['1', '2'] }]) {
    assert.equal(freightQuerySchema.safeParse(values).success, false);
  }
});

test('üretim HTTPS ve güvenli çerez kullanır, Swagger kapalıdır', () => {
  const env = { NODE_ENV: 'production', DATABASE_URL: 'postgresql://localhost/freightos', SWAGGER_ENABLED: 'true' };
  assert.throws(() => readConfig(env), /HTTPS/);
  const production = readConfig({ ...env, WEB_ORIGINS: 'https://ops.example.test' });
  for (const setting of [{ DEV_SEED_PASSWORD: 'fixture' }, { FREIGHTOS_E2E_SHARED_ORIGIN: 'true' }]) {
    assert.throws(() => readConfig({ ...env, WEB_ORIGINS: 'https://ops.example.test', ...setting }), /Development/);
  }
  assert.throws(() => readConfig({ ...env, WEB_ORIGINS: 'https://ops.example.test', BILLING_ADMIN_USER_IDS: 'fixture' }), /SECURITY_MFA_KEY/);
  assert.equal(production.secureCookies, true);
  assert.equal(production.swagger, false);
  assert.throws(() => readConfig({ DATABASE_URL: 'file:///test.db' }));
  assert.throws(() => readConfig({ DATABASE_URL: env.DATABASE_URL, API_PORT: '0' }));
});

test('market routes isolate revisions and expose only valid loaded truck summaries', () => {
  const summary = { provider: 'CUSTOM', loadedMeters: 123456, drivingMinutes: 135, validUntil: '2099-01-01T00:00:00Z' };
  const entry = { ...summary, kind: 'PROVIDER_TRUCK_ROUTE', privateCost: 42 };
  const lookup = readTruckRoutes(JSON.stringify({ 'a:2': entry }));
  assert.deepEqual(lookup('a', 2), summary);
  assert.equal(lookup('b', 2), null);
  assert.equal(lookup('a', 3), null);
  for (const invalid of [{ kind: 'USER_PROVIDED' }, { loadedMeters: 0 }, { drivingMinutes: -1 },
    { validUntil: '2020-01-01T00:00:00Z' }]) {
    assert.equal(readTruckRoutes(JSON.stringify({ 'a:2': { ...entry, ...invalid } }))('a', 2), null);
  }
  assert.equal(readTruckRoutes('{')('a', 2), null);
  assert.equal(readTruckRoutes()('a', 2), null);
});

test('GPS · scoped sharing, expiry, replay rejection and session ownership', () => {
  const previous = process.env.PILOT_DRIVER_LINKS;
  try {
    process.env.PILOT_DRIVER_LINKS = 'org:driver:user';
    assert.equal(locationAccess('org','driver','user',false,true),true);
    assert.equal(locationAccess('org','driver','dispatcher',true,false),false);
    assert.throws(() => locationAccess('org','driver','dispatcher',true,true));
    assert.throws(() => locationAccess('other','driver','user',false,false));
  } finally {
    if (previous === undefined) delete process.env.PILOT_DRIVER_LINKS;
    else process.env.PILOT_DRIVER_LINKS = previous;
  }
  const positions = new TripLocations();
  const now = Date.now();
  const fix = { lat: 41, lng: 29, accuracy: 12, recordedAt: new Date(now).toISOString() };
  positions.update('a','user',{ session:'first', fix },now);
  assert.equal(positions.read('b',now),null);
  assert.throws(() => positions.update('a','user',{ session:'first', fix },now));
  positions.update('a','user',{ session:'other',fix:null },now);
  assert.deepEqual(positions.read('a',now),{ ...fix, receivedAt: new Date(now).toISOString() });
  // Trip progress checks identity across two reads to reject superseded samples.
  assert.strictEqual(positions.read('a',now), positions.read('a',now + 1));
  assert.equal(positions.read('a',now+90000),null);
  positions.update('a','user',{ session:'first',fix:null },now);
  assert.equal(positions.read('a',now),null);
  assert.throws(() => positions.update('a','user',{ session:'first', fix },now+91000));
  assert.throws(() => positions.update('a','user',{ session:'first', fix },now+90000));
  const futureFix = { lat: 41, lng: 29, accuracy: 12, recordedAt: new Date(now + 1000).toISOString() };
  assert.throws(() => positions.update('a','user',{ session:'first', fix: futureFix },now));
});

test('MET Norway · hourly wind, cache reuse, no data before forecast issuance', async () => {
  const nowUtc = new Date().toISOString();
  let calls = 0;
  const adapter = new MetNorwayAdapter('ops@example.test', async () => {
    calls++;
    return Response.json({ properties: { meta: { updated_at: nowUtc }, timeseries: [
      { time: nowUtc, data: { instant: { details: { air_temperature: 10, wind_speed: 5, wind_from_direction: 240 } } } },
    ] } });
  });
  const point = { sampleId: 's', segmentId:'a', legId:'b', lat:41, lng:29, etaUtc:nowUtc, reason:'PERIODIC_STEP' as const };
  const wx = await adapter.getBatchForecast([point], { nowUtc });
  assert.equal(wx.samples[0].windSpeedKmh,18);
  assert.equal((await adapter.getBatchForecast([point], {nowUtc})).batchQueryCount,0);
  assert.equal((await adapter.getBatchForecast([point], {nowUtc,quoteAsOfUtc:new Date(Date.parse(nowUtc)-1000).toISOString()})).samples.length,0);
  assert.equal(calls,1);
});

test('MFA envelopes enforce canonical length, identity binding and authentication', () => {
  const original = process.env.SECURITY_MFA_KEY;
  try {
    process.env.SECURITY_MFA_KEY = randomBytes(32).toString('hex');
    const secret = randomBytes(20);
    const encoded = seal('alice', secret);
    assert.deepEqual(open('alice', encoded), secret);
    assert.notEqual(seal('alice', secret), encoded);
    assert.throws(() => open('bob', encoded));
    for (const bad of ['', encoded.slice(1), encoded + '=', '!' + encoded.slice(1), Buffer.alloc(48).toString('base64')]) {
      assert.throws(() => open('alice', bad));
    }
    delete process.env.SECURITY_MFA_KEY;
    assert.throws(() => open('alice', encoded));
  } finally {
    if (original === undefined) delete process.env.SECURITY_MFA_KEY;
    else process.env.SECURITY_MFA_KEY = original;
  }
});

test('offline screening blocks breached, repeated, padded and contextual credentials without rejecting unrelated passphrases', () => {
  const email = 'exampleperson@fixture.test';
  for (const value of ['password', 'passwordpassword', 'Password123456789!', 'Freight-OS-2027!', 'exampleperson-2027!']) {
    assert.throws(() => screenPassword(value, email));
  }
  assert.doesNotThrow(() => screenPassword('pines over a stormy harbour', email));
});

test('TOTP uses one half-open interval and checks bytes before constant-time comparison', () => {
  const seed = Buffer.from('12345678901234567890');
  const value = totp(seed, 1);
  for (const ms of [29999, 30000, 59999, 60000]) {
    assert.equal(validTotp(seed, clockStep(ms, ms), value), ms >= 30000 && ms < 60000);
  }
  assert.equal(clockStep(30000, 32000), 1);
  for (const ms of [27999, 32001, NaN, Infinity]) assert.throws(() => clockStep(30000, ms));
  for (const bad of ['１２３４５６', 'é23456', '12345😀', '123456\n', '1234\u000056', '12345\ud800']) {
    assert.equal(validTotp(seed, 1, bad), false);
  }
});

test('only the single verified Caddy peer can partition client buckets', () => {
  const ingress = '172.30.253.254';
  assert.equal(clientBucket('192.0.2.1', '192.0.2.2', ingress), '192.0.2.1');
  assert.equal(clientBucket('::ffff:' + ingress, '192.0.2.2', ingress), '192.0.2.2');
  assert.equal(clientBucket(ingress, '192.0.2.2, 192.0.2.3', ingress), ingress);
  assert.equal(clientBucket(ingress, '192.0.2.2'), ingress);
  assert.notEqual(clientBucket(ingress, '192.0.2.2', ingress), clientBucket(ingress, '192.0.2.3', ingress));
  assert.equal(clientBucket(ingress, '2001:db8::1', ingress), clientBucket(ingress, '2001:db8::2', ingress));
});

test('non-platform sensitive role policy is independent of platform allowlists', () => {
  for (const role of ['OWNER', 'ADMIN', 'ACCOUNTANT', 'DISPATCHER'] as const) {
    assert.equal(requiresElevation(role, 'trust-self', 'POST'), true);
    assert.equal(requiresElevation(role, 'finance-export', 'GET'), true);
    assert.equal(requiresElevation(role, 'write', 'PATCH'), true);
    assert.equal(requiresElevation(role, 'read', 'GET'), false);
  }
});

test('new password bounds count Unicode code points for all three flows', () => {
  for (const n of [14, 15, 128, 129]) {
    const password = '\u{1F69A}'.repeat(n);
    const pair = { password, passwordConfirmation: password };
    const expected = n >= 15 && n <= 128;
    assert.equal(registrationSchema.safeParse({ ...pair, email: 'alice@example.test',
      firstName: 'Alice', lastName: 'North', locale: 'en' }).success, expected);
    assert.equal(resetPasswordSchema.safeParse({ ...pair, token: 'a'.repeat(43) }).success, expected);
    assert.equal(changePasswordSchema.safeParse({ ...pair, currentPassword: 'prior' }).success, expected);
  }
  const broken = 'a'.repeat(15) + '\ud800';
  assert.equal(changePasswordSchema.safeParse({ currentPassword: 'prior', password: broken,
    passwordConfirmation: broken }).success, false);
});

test('SEC-04 bounds nested inputs, reserved names, query cardinality and public error fields', () => {
  assert.equal(validInputShape({ constructorLabel: 'fixture', rows: [{ cost: '12.50' }] }), true);
  for (const name of ['__proto__', 'prototype', 'constructor']) {
    assert.equal(validInputShape([{ [name]: 'fixture' }]), false);
    assert.equal(validQuery('/?' + name + '=fixture'), false);
  }
  assert.equal(validInputShape([1, 2], 3), true);
  assert.equal(validInputShape([1, 2, 3], 3), false);
  assert.equal(validInputShape(Array.from({ length: 33 }).reduce<unknown>(value => [value], 1)), false);
  assert.equal(validInputShape({ cost: Infinity }), false);
  assert.equal(validQuery('/?' + 'a=1&'.repeat(100)), true);
  assert.equal(validQuery('/?' + 'a=1&'.repeat(101)), false);
  assert.equal(validQuery('/' + 'a'.repeat(8192)), false);
  let output: unknown;
  const response = { status() { return this; }, json(body: unknown) { output = body; } };
  sendError(response as unknown as Response, 'fixture', 500, undefined, { code: 'INTERNAL', message: 'private fixture' });
  assert.doesNotMatch(JSON.stringify(output), /private fixture/);
  sendError(response as unknown as Response, 'fixture', 400, ['items.0', 'unsafe\nfield', 'x'.repeat(120)]);
  assert.deepEqual((output as { fields: string[] }).fields, ['items.0']);
});

test('SEC-04 permits configured HTTPS and local routing gateways only', () => {
  const config = (url: string) => readConfig({ DATABASE_URL: 'postgresql://localhost/freightos_test', CUSTOM_ROUTING_BASE_URL: url });
  for (const url of ['http://127.0.0.1:8077', 'http://valhalla-gateway:8077', 'https://routing.example.test/v1']) {
    assert.equal(config(url).routing.customBaseUrl, url);
  }
  for (const url of ['file:///fixture', 'http://routing.example.test', 'https://user@routing.example.test',
    'https://192.0.2.1', 'https://routing.example.test/?x=y']) assert.throws(() => config(url));
});

test('SEC-04 messaging refuses redirects and rejects non-HTTPS webhook configuration', async () => {
  const env = { DATABASE_URL: 'postgresql://localhost/freightos_test' };
  assert.throws(() => readConfig({ ...env, EMAIL_WEBHOOK_URL: 'http://mail.example.test/send' }));
  assert.throws(() => readConfig({ ...env, CUSTOM_ROUTING_BASE_URL: 'http://localhost:8100' }));
  const custom = readConfig({ ...env, VALHALLA_PORT: '8100', CUSTOM_ROUTING_BASE_URL: 'http://localhost:8100' });
  assert.equal(custom.routing.customBaseUrl, 'http://localhost:8100');
  const fetcher: typeof fetch = async (_url, options) => {
    assert.equal(options?.redirect, 'error');
    throw new Error('offline fixture');
  };
  const email = new WebhookEmailProvider({
    webhookUrl: 'https://mail.example.test/send', signingKey: randomBytes(32).toString('hex'), fromAddress: 'test@example.test', fetcher,
  });
  const sms = new TwilioSmsProvider({ accountSid: 'fixture', authToken: 'fixture', fromNumber: '+15005550006', fetcher });
  await assert.rejects(email.send({ to: 'user@example.test', subject: 'fixture', text: 'fixture', kind: 'verify' }), /offline fixture/);
  await assert.rejects(sms.send({ to: '+15005550006', body: 'fixture' }), /offline fixture/);
});

test('SEC-08 outbound relay signs exact payload and timestamp with stable delivery identity', async () => {
  const signingKey = randomBytes(32).toString('hex');
  const ids: string[] = [];
  const webhookUrl = 'https://relay.example.test/send';
  const fromAddress = 'sender@example.test';
  const message = { to:'recipient@example.test',subject:'Fixture',text:'Synthetic',kind:'verify' as const };
  const fetcher: typeof fetch = async (_, init) => {
    const headers = new Headers(init?.headers);
    const time = headers.get('X-FreightOS-Timestamp')!;
    const raw = String(init?.body);
    const sign = (body:string) => 'v1=' + createHmac('sha256',Buffer.from(signingKey,'hex')).update(time+'.'+body).digest('hex');
    assert.ok(Math.abs(Date.now()/1000-Number(time)) < 5);
    assert.equal(headers.get('X-FreightOS-Signature'),sign(raw));
    assert.notEqual(headers.get('X-FreightOS-Signature'),sign(raw+' '));
    assert.equal(headers.get('Idempotency-Key'),JSON.parse(raw).idempotencyKey);
    ids.push(headers.get('Idempotency-Key')!);
    return globalThis.Response.json({id:'synthetic'});
  };
  await assert.rejects(new WebhookEmailProvider({webhookUrl,fromAddress,fetcher}).send(message));
  const relay = new WebhookEmailProvider({webhookUrl,fromAddress,fetcher,signingKey});
  await relay.send(message);
  await relay.send(message);
  await relay.send({...message,text:'Different'});
  assert.equal(ids.length,3);
  assert.equal(ids[0],ids[1]);
  assert.notEqual(ids[0],ids[2]);
});

test('localized API errors preserve codes, validated fields and detail redaction', () => {
  for (const [locale, message] of [['tr', 'Kayıt bulunamadı.'], ['en', 'Record not found.'],
    ['de', 'Datensatz nicht gefunden.'], [false, 'Kayıt bulunamadı.']] as const) {
    let output: unknown;
    const response = { req: { acceptsLanguages: () => locale }, status() { return this; },
      json(body: unknown) { output = body; } };
    sendError(response as unknown as Response, 'fixture', 404, ['cargo', 'invalid\nfield'],
      { code: 'PRIVATE', message: 'internal only' });
    assert.deepEqual(output, { statusCode: 404, code: 'NOT_FOUND', message, requestId: 'fixture', fields: ['cargo'] });
  }
});

test('structured errors keep validated codes without mixing response languages', () => {
  for (const [language, status, code, expected] of [
    ['en', 403, 'MFA_REQUIRED', 'Two-factor authentication is required.'],
    ['de', 409, 'PILOT_COMPANY_EXISTS', 'Dieses Pilotkonto hat bereits eine Firma.'],
    ['en', 403, 'UNMAPPED', 'This action is not permitted.'],
    ['tr', 409, 'PILOT_COMPANY_EXISTS', 'Kayıt mevcut.'],
  ] as const) {
    let output: unknown;
    const res = { req: { acceptsLanguages: () => language }, status() { return this; },
      json(body: unknown) { output = body; } };
    sendError(res as unknown as Response, 'fixture', status, undefined, { code, message: 'Kayıt mevcut.' });
    assert.deepEqual(output, { statusCode: status, code, message: expected, requestId: 'fixture' });
  }
});
