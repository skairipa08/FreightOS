import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { authorizationMatrix } from './authorization-matrix';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createApp } from '../src/app';
import { Memberships } from '../src/memberships';
import { Database } from '../src/database';
import { UnconfiguredMalwareScanner } from '../src/storage-provider';
import { buildXlsxBuffer } from '../src/data-portability-helpers';
import supertest from 'supertest';
import { dataImportJobViewSchema, errorSchema, freightSchema, identitySchema, organizationsPageSchema } from '@freightos/contracts';

const origin = 'http://127.0.0.1:3102';
const api = '/api/v1';
const password = process.env.DEV_SEED_PASSWORD!;
const ownerEmail = 'owner@north.example.test';
const cargo = 'Entegrasyon paleti ' + randomUUID();
const input = {
  originCity: 'Berlin', originCountry: 'DE', destinationCity: 'Rotterdam', destinationCountry: 'NL',
  cargo, pickupDate: '2027-02-14', weightKg: 12300, rateAmount: '1250.50', currency: 'EUR',
};

test('gerçek PostgreSQL ile NestJS API akışı', async t => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/freightos_test');
  process.env.WEB_ORIGINS = origin;
  process.env.SWAGGER_ENABLED = 'true';
  let app = await createApp();
  await app.listen(0, '127.0.0.1');
  t.after(async () => { await app.close(); });
  await t.test('SEC-03 registered controller permissions match the reviewed matrix', () => {
    const path = resolve(__dirname, '../../../../docs/security/SEC03_MATRIX.tsv');
    assert.equal(authorizationMatrix(app), readFileSync(path, 'utf8').replace(/\r\n/g, '\n'));
  });
  let db = app.get(Database);
  let server = supertest(app.getHttpServer());

  const login = async (email: string) => {
    const response = await server.post(api + '/auth/login').set('Origin', origin).send({ email, password }).expect(200);
    identitySchema.parse(response.body);
    assert.deepEqual(Object.keys(response.body).sort(), ['email', 'expiresAt', 'id']);
    const cookies = response.headers['set-cookie'] as unknown as string[];
    assert.match(cookies[0], /HttpOnly/);
    assert.match(cookies[0], /SameSite=Strict/);
    assert.match(cookies[0], /Path=\/api\/v1/);
    return cookies[0].split(';')[0];
  };
  const organization = async (cookie: string) => {
    const response = await server.get(api + '/organizations').set('Cookie', cookie).expect(200);
    const result = organizationsPageSchema.parse(response.body);
    assert.equal(result.total, 1);
    return result.items[0].id;
  };
  let northCookie = '';
  let southCookie = '';
  let viewerCookie = '';
  let dispatcherCookie = '';
  let north = '';
  let south = '';
  let id = '';

  await t.test('sağlık, PostgreSQL bağlantısı, migration ve seed verileri', async () => {
    await server.get(api + '/health').expect(200, { status: 'ok' });
    await server.get(api + '/ready').expect(200, { status: 'ready' });
    const unavailable = t.mock.method(Database.prototype, 'checkReadiness', async () => {
      throw new Error('Missing pilot migration');
    });
    try {
      await server.get(api + '/health').expect(200, { status: 'ok' });
      await server.get(api + '/ready').expect(503);
    } finally {
      unavailable.mock.restore();
    }
    const [result] = await db.$queryRaw<Array<{ version: string }>>`SELECT version()`;
    assert.match(result.version, /^PostgreSQL /);
    const fixture = "O'Neil & Łódź";
    const [bound] = await db.$queryRaw<Array<{ label: string }>>`SELECT ${fixture}::text AS label`;
    assert.equal(bound.label, fixture);
    const migrations = await db.$queryRaw<Array<{ migration_name: string }>>`SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL`;
    assert.ok(migrations.some(row => row.migration_name === '202612080001_foundation'));
    const seeded = await db.user.findMany({
      where: { OR: ['@north.example.test', '@south.example.test'].map(endsWith => ({ email: { endsWith } })) },
      select: { email: true },
    });
    assert.deepEqual(seeded.map(row => row.email).sort(), [
      'accountant@north.example.test', 'admin@north.example.test', 'dispatch@north.example.test',
      'driver@north.example.test', 'owner@north.example.test', 'owner@south.example.test', 'viewer@north.example.test',
    ]);
    const extensions = await db.$queryRaw<Array<{ extversion: string }>>`SELECT extversion FROM pg_extension WHERE extname = 'postgis'`;
    if (process.env.REQUIRE_POSTGIS === 'true') assert.ok(extensions[0]?.extversion);
    if (extensions.length) {
      const [spatial] = await db.$queryRaw<Array<{ srid: number; version: string }>>`
        SELECT ST_SRID(ST_SetSRID(ST_MakePoint(13.4, 52.5), 4326)) AS srid, postgis_full_version() AS version
      `;
      assert.equal(spatial.srid, 4326);
      assert.match(spatial.version, /POSTGIS=/);
    }
    t.diagnostic(extensions.length ? 'PostGIS ' + extensions[0].extversion : 'PostGIS bu test veritabanında kurulu değil');
  });

  await t.test('hatalı parola, oturumsuz erişim, CSRF, boyut ve OpenAPI', async () => {
    const failed = await server.post(api + '/auth/login').set('Origin', origin)
      .send({ email: ownerEmail, password: 'wrong' }).expect(401);
    errorSchema.parse(failed.body);
    const unauthenticated = await server.get(api + '/organizations').expect(401);
    assert.equal(unauthenticated.body.message, 'Oturum veya giriş bilgileri geçersiz.');
    const english = await server.get(api + '/organizations').set('Accept-Language', 'tr;q=0.3,en-GB;q=0.9').expect(401);
    assert.equal(english.body.code, unauthenticated.body.code);
    assert.equal(english.body.message, 'Session or credentials are invalid.');
    await server.get(api + '/auth/me').set('Cookie', 'freightos_session=' + 'a'.repeat(43)).expect(401);
    await server.post(api + '/auth/login').set('Origin', 'https://other.example.test').send({ email: ownerEmail, password }).expect(403);
    await server.post(api + '/auth/login').set('Origin', origin).set('Content-Type', 'text/plain').send('text').expect(415);
    await server.post(api + '/auth/login').set('Origin', origin).send({ email: ownerEmail, password: 'x'.repeat(18000) }).expect(413);
    const { port } = app.getHttpServer().address() as { port: number };
    const docsResponse = await fetch('http://127.0.0.1:' + port + '/docs-json');
    assert.equal(docsResponse.status, 200);
    const docsBody = await docsResponse.json() as {
      paths: Record<string, { post?: { requestBody?: unknown } }>;
      components: { securitySchemes: { session?: unknown } };
    };
    assert.ok(docsBody.paths[api + '/freight-listings'].post?.requestBody);
    assert.ok(docsBody.components.securitySchemes.session);
  });

  await t.test('SEC-04 origin policy, request limits and generic validation errors', async () => {
    const endpoint = api + '/organizations';
    const preflight = (site: string) => server.options(endpoint)
      .set('Origin', site).set('Access-Control-Request-Method', 'GET');
    const allowed = await preflight(origin).expect(204);
    assert.equal(allowed.headers['access-control-allow-origin'], origin);
    assert.equal(allowed.headers['access-control-allow-credentials'], 'true');
    const denied = await preflight('https://other.example.test');
    assert.equal(denied.headers['access-control-allow-origin'], undefined);
    await server.post(api + '/auth/logout').expect(403);
    const excessive = await server.get(endpoint + '?' + 'item=1&'.repeat(101)).expect(400);
    assert.equal(excessive.headers['cache-control'], 'no-store');
    assert.equal(errorSchema.parse(excessive.body).code, 'INVALID_REQUEST');
    await server.get(endpoint).expect(401);
  });

  await t.test('giriş, rol ve organizasyon sınırları', async () => {
    northCookie = await login(ownerEmail);
    southCookie = await login('owner@south.example.test');
    viewerCookie = await login('viewer@north.example.test');
    dispatcherCookie = await login('dispatch@north.example.test');
    north = await organization(northCookie);
    south = await organization(southCookie);
    assert.equal(await db.organizationMembership.count({
      where: { user: { email: 'accountant@north.example.test' }, role: 'ACCOUNTANT', organizationId: north },
    }), 1);
    assert.equal(await db.organizationMembership.count({
      where: { user: { email: 'driver@north.example.test' }, role: 'DRIVER', organizationId: north,
        driver: { workEmail: 'driver@north.example.test', status: 'AVAILABLE', archivedAt: null } },
    }), 1);
    assert.notEqual(north, south);
    await server.get(api + '/auth/me').set('Cookie', northCookie).expect(200);
    await server.get(api + '/organizations/' + north).set('Cookie', northCookie).expect(200);
    await server.get(api + '/organizations/' + north).set('Cookie', southCookie).expect(404);
    await server.post(api + '/freight-listings').set('Cookie', viewerCookie).set('Origin', origin)
      .set('X-Organization-Id', north).send(input).expect(403);
  });

  await t.test('concurrent XLSX previews isolate tenant state and reject an invalid workbook', async t => {
    const imports = api + '/data-portability/imports';
    const bytes = await buildXlsxBuffer('Customers', [{ key: 'name', header: 'Unvan' }], [{ name: 'Synthetic Freighter' }]);
    const request = {
      dataset: 'CUSTOMERS',
      fileName: 'customers.xlsx',
      base64Content: bytes.toString('base64'),
      idempotencyKey: randomUUID(),
    };
    const preview = (cookie: string, scope: string) => server.post(imports + '/preview')
      .set('Origin', origin).set('Cookie', cookie).set('X-Organization-Id', scope);
    const organizations = { organizationId: { in: [north, south] } };
    const before = await db.customerRecord.count({ where: organizations });
    await preview(northCookie, north).send(request).expect(403);
    assert.equal(await db.dataImportJob.count({ where: { idempotencyKey: request.idempotencyKey } }), 0);
    t.mock.method(UnconfiguredMalwareScanner.prototype, 'scan', async (input: Uint8Array) => {
      const payload = Buffer.from(input);
      assert.ok(payload.equals(bytes) || payload.equals(bytes.subarray(0, 60)));
      return { scanStatus: 'CLEAN', quarantined: false, detail: 'Synthetic XLSX', scannedAt: new Date() };
    });
    const [first, second] = await Promise.all([
      preview(northCookie, north).send(request).expect(201),
      preview(southCookie, south).send(request).expect(201),
      preview(northCookie, north).send({
        ...request,
        base64Content: bytes.subarray(0, 60).toString('base64'),
        idempotencyKey: randomUUID(),
      }).expect(400),
    ]);
    const northJob = dataImportJobViewSchema.parse(first.body);
    const southJob = dataImportJobViewSchema.parse(second.body);
    assert.equal(northJob.validRows, 1);
    assert.equal(southJob.validRows, 1);
    assert.notEqual(northJob.id, southJob.id);
    await server.get(imports + '/' + northJob.id).set('Cookie', southCookie).set('X-Organization-Id', south).expect(404);
    await server.get(imports + '/' + southJob.id).set('Cookie', northCookie).set('X-Organization-Id', north).expect(404);
    assert.equal(await db.customerRecord.count({ where: organizations }), before);
  });

  await t.test('yük doğrulaması, oluşturma, okuma, düzenleme ve sürüm çakışması', async () => {
    const post = () => server.post(api + '/freight-listings').set('Origin', origin)
      .set('Cookie', northCookie).set('X-Organization-Id', north);
    await post().send({ ...input, weightKg: -12 }).expect(400);
    await post().send({ ...input, organizationId: south }).expect(400);
    const created = await post().send(input).expect(201);
    const record = freightSchema.parse(created.body);
    id = record.id;
    assert.equal(record.rateAmount, '1250.50');
    assert.equal(record.organizationId, north);
    await server.get(api + '/freight-listings/' + id).set('Cookie', viewerCookie).set('X-Organization-Id', north).expect(200);
    const patch = () => server.patch(api + '/freight-listings/' + id).set('Origin', origin)
      .set('Cookie', northCookie).set('X-Organization-Id', north);
    const attempts = await Promise.all([
      patch().send({ version: 1, rateAmount: '1200.10' }),
      patch().send({ version: 1, rateAmount: '1200.10' }),
    ]);
    assert.deepEqual(attempts.map(response => response.status).sort(), [200, 409]);
    assert.equal(attempts.find(response => response.status === 200)?.body.rateAmount, '1200.10');
    await server.patch(api + '/freight-listings/' + id).set('Cookie', dispatcherCookie).set('Origin', origin)
      .set('X-Organization-Id', north).send({ version: 2, status: 'ARCHIVED' }).expect(403);
    await post().send({ ...input, cargo: cargo + ' ikinci' }).expect(201);
  });

  await t.test('filtre, arama, sayfalama ve doğrudan UUID ile tenant izolasyonu', async () => {
    const list = (query: string) => server.get(api + '/freight-listings' + query).set('Cookie', northCookie).set('X-Organization-Id', north);
    const filter = '?originCountry=DE&sort=oldest&limit=1&search=' + encodeURIComponent(cargo);
    const first = await list(filter + '&page=1').expect(200);
    const second = await list(filter + '&page=2').expect(200);
    assert.equal(first.body.total, 2);
    assert.equal(first.body.items[0].id, id);
    assert.notEqual(first.body.items[0].id, second.body.items[0].id);
    await list('?sort=organizationId').expect(400);
    await list('?unexpected=true').expect(400);

    const target = api + '/freight-listings/' + id;
    for (const org of [north, south]) {
      await server.get(target).set('Cookie', southCookie).set('X-Organization-Id', org).expect(404);
      await server.patch(target).set('Cookie', southCookie).set('Origin', origin).set('X-Organization-Id', org)
        .send({ version: 2, cargo: 'Değişiklik' }).expect(404);
      await server.patch(target).set('Cookie', southCookie).set('Origin', origin).set('X-Organization-Id', org)
        .send({ version: 2, status: 'ARCHIVED' }).expect(404);
      await server.delete(target).set('Cookie', southCookie).set('Origin', origin).set('X-Organization-Id', org).expect(404);
    }
    const isolated = await server.get(api + '/freight-listings' + filter)
      .set('Cookie', southCookie).set('X-Organization-Id', south).expect(200);
    assert.equal(isolated.body.total, 0);
    const stored = await db.freightListing.findUniqueOrThrow({ where: { id } });
    assert.equal(stored.cargo, cargo);
    assert.equal(stored.status, 'ACTIVE');
  });

  await t.test('SEC-03 resolves roles per organization and revokes access on the same session', async t => {
    const user = await db.user.findUniqueOrThrow({ where: { email: 'owner@south.example.test' } });
    const key = { userId: user.id, organizationId: north };
    const where = { userId_organizationId: key };
    const listings = api + '/freight-listings';
    const read = (org: string) => server.get(listings + '?search=' + encodeURIComponent(cargo))
      .set('Cookie', southCookie).set('X-Organization-Id', org);
    const write = () => server.post(listings).set('Cookie', southCookie).set('Origin', origin)
      .set('X-Organization-Id', north).send(input);
    await read(north).expect(404);
    const integrated = (path: string) => server.get(api + path)
      .set('Cookie', southCookie).set('X-Organization-Id', north);
    for (const path of ['/finance/context', '/admin/founder-analytics', '/ops-assistant/exceptions',
      '/driver-marketplace/profiles', '/recurring-loads']) await integrated(path).expect(404);
    await db.organizationMembership.create({ data: { ...key, role: 'VIEWER' } });
    t.after(async () => { await db.organizationMembership.deleteMany({ where: key }); });
    const [shared, own] = await Promise.all([read(north).expect(200), read(south).expect(200)]);
    assert.equal(shared.body.total, 2);
    assert.equal(own.body.total, 0);
    await write().expect(403);
    await integrated('/admin/founder-analytics').expect(403);
    await integrated('/finance/fleet/export').expect(403);
    await db.organizationMembership.update({ where, data: { role: 'ACCOUNTANT' } });
    const finance = (await integrated('/finance/context').expect(200)).body;
    assert.equal(finance.canExport, true);
    assert.equal(finance.canCorrect, false);
    await integrated('/admin/founder-analytics').expect(403);
    await db.organizationMembership.update({ where, data: { role: 'DISPATCHER' } });
    const memberships = app.get(Memberships);
    const lookup = memberships.role.bind(memberships);
    const change = t.mock.method(memberships, 'role', async (uid: string, org: string) => {
      const role = await lookup(uid, org);
      if (uid === user.id && org === north && role === 'DISPATCHER') {
        await db.organizationMembership.update({ where, data: { role: 'VIEWER' } });
      }
      return role;
    });
    try {
      await write().expect(404);
    } finally {
      change.mock.restore();
    }
    await write().expect(403);
    assert.equal((await read(north).expect(200)).body.total, 2);
    await db.organizationMembership.delete({ where });
    await Promise.all([read(north).expect(404), write().expect(404), read(south).expect(200)]);
  });

  await t.test('API yeniden başlatıldığında kayıt ve oturum kalıcıdır; arşiv ve audit atomiktir', async () => {
    await app.close();
    app = await createApp();
    await app.listen(0, '127.0.0.1');
    db = app.get(Database);
    server = supertest(app.getHttpServer());
    const response = await server.get(api + '/freight-listings/' + id).set('Cookie', northCookie)
      .set('X-Organization-Id', north).expect(200);
    assert.equal(response.body.rateAmount, '1200.10');
    const archived = await server.patch(api + '/freight-listings/' + id).set('Cookie', northCookie).set('Origin', origin)
      .set('X-Organization-Id', north).send({ version: 2, status: 'ARCHIVED' }).expect(200);
    assert.equal(archived.body.status, 'ARCHIVED');
    assert.ok(archived.body.archivedAt);
    const audit = await db.auditLog.findMany({ where: { resourceId: id }, orderBy: { createdAt: 'asc' } });
    assert.deepEqual(audit.map(event => event.action), ['FREIGHT_CREATED', 'FREIGHT_UPDATED', 'FREIGHT_ARCHIVED']);
    assert.equal(audit[2].organizationId, north);
    assert.equal(audit[2].requestId, archived.headers['x-request-id']);
    assert.ok(await db.auditLog.count({ where: { action: 'LOGIN_FAILED' } }));
    assert.ok(await db.auditLog.count({ where: { action: 'ACCESS_DENIED' } }));
  });

  await t.test('iptal, son kullanma ve giriş sınırlandırması', async () => {
    await server.post(api + '/auth/logout').set('Origin', origin).set('Cookie', northCookie).expect(204);
    await server.get(api + '/auth/me').set('Cookie', northCookie).expect(401);
    await db.session.updateMany({
      where: { user: { email: 'viewer@north.example.test' }, revokedAt: null },
      data: { expiresAt: new Date(0) },
    });
    await server.get(api + '/auth/me').set('Cookie', viewerCookie).expect(401);
    for (let attempt = 0; attempt < 10; attempt++) {
      await server.post(api + '/auth/login').set('Origin', origin).send({ email: 'nobody@example.test', password: 'wrong' }).expect(401);
    }
    await server.post(api + '/auth/login').set('Origin', origin).send({ email: ownerEmail, password }).expect(429);
  });
});
