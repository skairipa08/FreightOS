import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import supertest from 'supertest';
import { driverPageSchema, driverSchema, odometerPageSchema, vehiclePageSchema, vehicleSchema } from '@freightos/contracts';
import { createApp } from '../src/app';

const origin = 'http://127.0.0.1:3102';
const prefix = '/api/v1';
const suffix = randomUUID().slice(0, 8).toUpperCase();
const vehicleInput = {
  plate: 'TEST-' + suffix, plateCountry: 'DE', make: 'Kurgusal', model: 'Kamyon',
  modelYear: 2025, type: 'RIGID', equipment: 'Kutu', payloadKg: 18000, volumeM3: 42, pallets: 18,
  status: 'AVAILABLE', odometerKm: 100,
};

test('PostgreSQL üzerinde organizasyon operasyonları', async t => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/freightos_test');
  process.env.WEB_ORIGINS = origin;
  const app = await createApp();
  await app.init();
  t.after(() => app.close());
  const server = supertest(app.getHttpServer());
  async function login(email: string) {
    const response = await server.post(prefix + '/auth/login').set('Origin', origin)
      .send({ email, password: process.env.DEV_SEED_PASSWORD }).expect(200);
    const cookie = (response.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
    const result = await server.get(prefix + '/organizations').set('Cookie', cookie).expect(200);
    return { Cookie: cookie, 'X-Organization-Id': String(result.body.items[0].id), Origin: origin };
  }

  const owner = await login('owner@north.example.test');
  const other = await login('owner@south.example.test');
  const viewer = await login('viewer@north.example.test');
  let vehicleId = '';
  const vehiclePath = () => prefix + '/vehicles/' + vehicleId;

  await t.test('araç oluşturma, düzenleme, benzersizlik ve şirket sınırı', async () => {
    await server.post(prefix + '/vehicles').set(viewer).send(vehicleInput).expect(403);
    const created = await server.post(prefix + '/vehicles').set(owner).send(vehicleInput).expect(201);
    const vehicle = vehicleSchema.parse(created.body);
    vehicleId = vehicle.id;
    await server.get(vehiclePath()).set(other).expect(404);
    const duplicate = await server.post(prefix + '/vehicles').set(owner)
      .send({ ...vehicleInput, plate: 'test ' + suffix.toLowerCase() }).expect(409);
    assert.equal(duplicate.body.code, 'PLATE_EXISTS');
    await server.post(prefix + '/vehicles').set(other).send(vehicleInput).expect(201);
    const changed = await server.patch(vehiclePath()).set(owner).send({ model: 'Model B' }).expect(200);
    assert.equal(vehicleSchema.parse(changed.body).model, 'Model B');
    const list = await server.get(prefix + '/vehicles').set(owner).query({ search: suffix, sort: 'newest', limit: 1 }).expect(200);
    assert.deepEqual(vehiclePageSchema.parse(list.body).items.map(v => v.id), [vehicleId]);
  });

  await t.test('kilometre geçmişi, artış ve gerekçeli düzeltme', async () => {
    await server.post(vehiclePath() + '/odometer').set(owner).send({ km: -1 }).expect(400);
    await server.post(vehiclePath() + '/odometer').set(owner).send({ km: 99 }).expect(409);
    await server.post(vehiclePath() + '/odometer').set(owner).send({ km: 150 }).expect(201);
    await server.post(vehiclePath() + '/odometer/correction').set(owner).send({ km: 140, reason: 'Kurgusal ölçüm düzeltmesi' }).expect(201);
    const history = await server.get(vehiclePath() + '/odometer').set(owner).expect(200);
    assert.deepEqual(odometerPageSchema.parse(history.body).items.map(row => [row.km, row.previousKm]), [[140, 150], [150, 100], [100, null]]);
    await server.get(vehiclePath() + '/odometer').set(other).expect(404);
  });

  await t.test('arşivlenen araç aktif listeden çıkar ve düzenlenemez', async () => {
    const archived = await server.patch(vehiclePath()).set(owner).send({ archived: true }).expect(200);
    assert.ok(vehicleSchema.parse(archived.body).archivedAt);
    await server.patch(vehiclePath()).set(owner).send({ model: 'Model C' }).expect(409);
    const list = await server.get(prefix + '/vehicles').set(owner).query({ search: suffix }).expect(200);
    assert.equal(vehiclePageSchema.parse(list.body).total, 0);
  });

  await t.test('sürücü hesabı gerektirmeyen kayıt, düzenleme, müsaitlik ve arşiv', async () => {
    const input = { firstName: 'Test', lastName: suffix, licenseClass: 'CE', licenseExpires: '2030-01-01',
      workEmail: 'driver@example.test', workPhone: null, status: 'AVAILABLE' };
    await server.post(prefix + '/drivers').set(viewer).send(input).expect(403);
    const created = await server.post(prefix + '/drivers').set(owner).send(input).expect(201);
    const driver = driverSchema.parse(created.body);
    const path = prefix + '/drivers/' + driver.id;
    await server.get(path).set(other).expect(404);
    const changed = await server.patch(path).set(owner).send({ status: 'ON_LEAVE', firstName: 'Deneme' }).expect(200);
    assert.equal(driverSchema.parse(changed.body).status, 'ON_LEAVE');
    const list = await server.get(prefix + '/drivers').set(owner).query({ status: 'ON_LEAVE', search: 'Deneme ' + suffix }).expect(200);
    assert.deepEqual(driverPageSchema.parse(list.body).items.map(row => row.id), [driver.id]);
    assert.ok(!Object.hasOwn(list.body.items[0], 'workEmail'));
    const archived = await server.patch(path).set(owner).send({ archived: true }).expect(200);
    assert.ok(driverSchema.parse(archived.body).archivedAt);
  });
});
