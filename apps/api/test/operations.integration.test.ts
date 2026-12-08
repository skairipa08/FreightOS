import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import supertest from 'supertest';
import { driverPageSchema, driverSchema, freightSchema, odometerPageSchema, tripSchema, vehiclePageSchema, vehicleSchema } from '@freightos/contracts';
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

  const trips = prefix + '/trips';
  const createVehicle = async (name: string, headers = owner, overrides: Record<string, unknown> = {}) =>
    vehicleSchema.parse((await server.post(prefix + '/vehicles').set(headers)
      .send({ ...vehicleInput, plate: name + '-' + suffix, ...overrides }).expect(201)).body);
  const createDriver = async (headers = owner) => driverSchema.parse((await server.post(prefix + '/drivers').set(headers).send({
    firstName: 'Test', lastName: suffix, licenseClass: 'CE', licenseExpires: '2030-01-01',
    workEmail: null, workPhone: null, status: 'AVAILABLE',
  }).expect(201)).body);
  const createFreight = async (cargo: string) => freightSchema.parse((await server.post(prefix + '/freight-listings').set(owner).send({
    cargo, originCity: 'Berlin', originCountry: 'DE', destinationCity: 'Lyon', destinationCountry: 'FR',
    pickupDate: '2027-03-01', weightKg: 16500, rateAmount: '1250.00', currency: 'EUR',
  }).expect(201)).body);

  await t.test('yükten sefer, kapasite ve ekipman uyarısı, şirket ilişkileri, atama çakışmaları ve anlık görüntü', async () => {
    const [vehicle, driver, load, otherLoad, small, inShop, otherVehicle, otherDriver] = await Promise.all([
      createVehicle('MOTOR'), createDriver(), createFreight('Kurgusal yük ' + suffix), createFreight('İkinci yük ' + suffix),
      createVehicle('VAN', owner, { type: 'VAN', payloadKg: 650 }), createVehicle('SHOP', owner, { status: 'MAINTENANCE' }),
      createVehicle('OTHER', other), createDriver(other),
    ]);
    const request = { freightId: load.id, vehicleId: vehicle.id, trailerId: null, driverId: driver.id,
      plannedPickup: '2027-03-01T08:00:00Z', plannedDelivery: '2027-03-01T12:00:00Z',
      requiredEquipment: null, note: null, status: 'PLANNED' };
    await server.post(trips).set(viewer).send(request).expect(403);
    async function reject(changes: Record<string, unknown>, status: number, code?: string) {
      const response = await server.post(trips).set(owner).send({ ...request, ...changes }).expect(status);
      if (code) assert.equal(response.body.code, code);
    }
    await reject({ vehicleId: inShop.id }, 409, 'VEHICLE_UNAVAILABLE');
    await reject({ vehicleId: small.id }, 409, 'PAYLOAD_EXCEEDED');
    await reject({ vehicleId: otherVehicle.id }, 404);
    await reject({ driverId: otherDriver.id }, 404);
    await reject({ plannedDelivery: request.plannedPickup }, 400);
    const checked = await server.post(trips + '/check').set(owner).send(request).expect(200);
    assert.ok(checked.body.warnings.includes('EQUIPMENT_UNKNOWN'));
    const response = await server.post(trips).set(owner).send(request).expect(201);
    const trip = tripSchema.parse(response.body);
    assert.equal(trip.events[0].next, 'PLANNED');
    assert.equal(trip.vehicleId, vehicle.id);
    assert.equal(trip.driverId, driver.id);
    await server.get(trips + '/' + trip.id).set(other).expect(404);
    await reject({}, 409, 'FREIGHT_ASSIGNED');
    await reject({ freightId: otherLoad.id }, 409, 'VEHICLE_OVERLAP');
    const another = await createVehicle('MOTOR2');
    await reject({ freightId: otherLoad.id, vehicleId: another.id }, 409, 'DRIVER_OVERLAP');
    const adjacent = await server.post(trips).set(owner).send({ ...request, freightId: otherLoad.id,
      plannedPickup: request.plannedDelivery, plannedDelivery: '2027-03-01T16:00:00Z' }).expect(201);
    assert.equal(tripSchema.parse(adjacent.body).vehicleId, vehicle.id);
    await server.patch(prefix + '/vehicles/' + vehicle.id).set(owner).send({ archived: true }).expect(409);
    await server.patch(prefix + '/drivers/' + driver.id).set(owner).send({ status: 'ON_LEAVE' }).expect(409);
    await server.patch(prefix + '/freight-listings/' + load.id).set(owner)
      .send({ version: load.version, status: 'ARCHIVED' }).expect(409);
    await server.patch(prefix + '/freight-listings/' + load.id).set(owner)
      .send({ version: load.version, cargo: 'Düzenlenen kurgusal yük', weightKg: 20000 }).expect(200);
    const edited = await server.patch(trips + '/' + trip.id).set(owner)
      .send({ ...request, version: trip.version, note: 'Kurgusal operasyon notu' }).expect(200);
    assert.deepEqual(tripSchema.parse(edited.body).snapshot, trip.snapshot);
  });

  await t.test('eşzamanlı çakışan araç ve sürücü atamalarından yalnız biri kaydedilir', async () => {
    const [vehicle, driver, first, second] = await Promise.all([
      createVehicle('RACE'), createDriver(), createFreight('Yarış A ' + suffix), createFreight('Yarış B ' + suffix),
    ]);
    const input = { vehicleId: vehicle.id, trailerId: null, driverId: driver.id,
      plannedPickup: '2027-04-01T08:00:00Z', plannedDelivery: '2027-04-01T12:00:00Z',
      requiredEquipment: 'Kutu', note: null, status: 'PLANNED' };
    const responses = await Promise.all([first, second].map(freight =>
      server.post(trips).set(owner).send({ ...input, freightId: freight.id })));
    assert.deepEqual(responses.map(response => response.status).sort(), [201, 409]);
  });
});
