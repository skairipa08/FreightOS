import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import supertest from 'supertest';
import { maintenanceState, driverPageSchema, driverSchema, freightSchema, odometerPageSchema, operationsOverviewSchema, tripPageSchema, tripSchema, vehiclePageSchema, vehicleSchema } from '@freightos/contracts';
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
  let app = await createApp();
  await app.init();
  t.after(() => app.close());
  let server = supertest(app.getHttpServer());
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
    const serviceEntry = { date: '2026-12-01', work: 'Brake repair', parts: 'Front pads', intervalDays: 90 };
    await server.patch(vehiclePath()).set(viewer).send({ serviceEntry }).expect(403);
    await server.patch(vehiclePath()).set(owner).send({ serviceEntry: { ...serviceEntry, intervalDays: 0 } }).expect(400);
    await server.patch(vehiclePath()).set(owner).send({ serviceEntry }).expect(200);
    const serviced = vehicleSchema.parse((await server.get(vehiclePath()).set(owner).expect(200)).body);
    assert.deepEqual(serviced.serviceLog, [serviceEntry]);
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
    const order = { orderId: randomUUID(), date: '2030-10-04', dueKm: 140, work: 'Service', parts: '', intervalDays: null };
    const service = (serviceEntry: object) => server.patch(vehiclePath()).set(owner).send({ serviceEntry });
    const scheduled = vehicleSchema.parse((await service(order).expect(200)).body);
    assert.equal(maintenanceState(scheduled.serviceLog!, order, scheduled.odometerKm, '2029-01-01'), 'DUE');
    assert.equal(maintenanceState(scheduled.serviceLog!, order, null, '2029-01-01'), 'PLANNED');
    assert.equal(maintenanceState(scheduled.serviceLog!, order, null, order.date), 'DUE');
    await service(order).expect(409);
    const complete = { completes: order.orderId, date: '2029-01-01', work: 'Completed', parts: '', intervalDays: null };
    await service({ ...complete, maintenanceExpenseId: randomUUID() }).expect(409);
    const closed = vehicleSchema.parse((await service(complete).expect(200)).body);
    assert.equal(maintenanceState(closed.serviceLog!, order, 150, order.date), 'CLOSED');
    await service(complete).expect(409);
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
  const createVehicle = async (name: string, headers = owner, overrides: Record<string, unknown> = {}) => {
    const response = await server.post(prefix + '/vehicles').set(headers)
      .send({ ...vehicleInput, plate: name + '-' + suffix, ...overrides });
    assert.equal(response.status, 201, name + ': ' + String(response.body.code ?? response.status));
    return vehicleSchema.parse(response.body);
  };
  const createDriver = async (headers = owner) => driverSchema.parse((await server.post(prefix + '/drivers').set(headers).send({
    firstName: 'Test', lastName: suffix, licenseClass: 'CE', licenseExpires: '2030-01-01',
    workEmail: null, workPhone: null, status: 'AVAILABLE',
  }).expect(201)).body);
  const createFreight = async (cargo: string) => freightSchema.parse((await server.post(prefix + '/freight-listings').set(owner).send({
    cargo, originCity: 'Berlin', originCountry: 'DE', destinationCity: 'Lyon', destinationCountry: 'FR',
    pickupDate: '2027-03-01', weightKg: 16500, rateAmount: '1250.00', currency: 'EUR',
  }).expect(201)).body);

  await t.test('yükten sefer, kapasite ve ekipman uyarısı, şirket ilişkileri, atama çakışmaları ve anlık görüntü', async () => {
    const vehicle = await createVehicle('MOTOR');
    const driver = await createDriver();
    const load = await createFreight('Kurgusal yük ' + suffix);
    const otherLoad = await createFreight('İkinci yük ' + suffix);
    const small = await createVehicle('VAN', owner, { type: 'VAN', payloadKg: 650 });
    const inShop = await createVehicle('SHOP', owner, { status: 'MAINTENANCE' });
    const otherVehicle = await createVehicle('OTHER', other);
    const otherDriver = await createDriver(other);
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
    const vehicle = await createVehicle('RACE');
    const driver = await createDriver();
    const first = await createFreight('Yarış A ' + suffix);
    const second = await createFreight('Yarış B ' + suffix);
    const input = { vehicleId: vehicle.id, trailerId: null, driverId: driver.id,
      plannedPickup: '2027-04-01T08:00:00Z', plannedDelivery: '2027-04-01T12:00:00Z',
      requiredEquipment: 'Kutu', note: null, status: 'PLANNED' };
    const responses = await Promise.all([first, second].map(freight =>
      server.post(trips).set(owner).send({ ...input, freightId: freight.id })));
    assert.deepEqual(responses.map(response => response.status).sort(), [201, 409]);
  });

  await t.test('çekici ve treyler ayrımı, eksik kapasite ve izinli sürücü', async () => {
    const tractor = await createVehicle('TRACTOR', owner, { type: 'TRACTOR', payloadKg: null });
    const trailer = await createVehicle('TRAILER', owner, { type: 'TRAILER', payloadKg: null, odometerKm: null });
    const driver = await createDriver();
    const load = await createFreight('Treyler yükü ' + suffix);
    const input = { freightId: load.id, vehicleId: tractor.id, driverId: driver.id, trailerId: trailer.id,
      plannedPickup: '2027-02-01T08:00:00Z', plannedDelivery: '2027-02-01T18:00:00Z',
      requiredEquipment: 'Kutu', note: null, status: 'DRAFT' };

    await server.post(prefix + '/vehicles/' + trailer.id + '/odometer').set(owner).send({ km: 10 }).expect(409);
    await server.post(trips).set(owner).send({ ...input, trailerId: null }).expect(409);
    await server.post(trips).set(owner).send({ ...input, vehicleId: trailer.id, trailerId: null }).expect(409);
    await server.patch(prefix + '/drivers/' + driver.id).set(owner).send({ status: 'ON_LEAVE' }).expect(200);
    const leave = await server.post(trips).set(owner).send(input).expect(409);
    assert.equal(leave.body.code, 'DRIVER_UNAVAILABLE');
    await server.patch(prefix + '/drivers/' + driver.id).set(owner).send({ status: 'AVAILABLE' }).expect(200);
    const preview = await server.post(trips + '/check').set(owner).send(input).expect(200);
    assert.deepEqual(preview.body, { warnings: ['PAYLOAD_UNKNOWN'], payloadKg: null });
    const created = tripSchema.parse((await server.post(trips).set(owner).send(input).expect(201)).body);
    const planned = await server.patch(trips + '/' + created.id + '/status').set(owner)
      .send({ status: 'PLANNED', version: created.version }).expect(200);
    assert.equal(tripSchema.parse(planned.body).trailerId, trailer.id);
    const available = await server.get(prefix + '/vehicles').set(owner).query({
      type: 'TRAILER', search: trailer.plate, from: input.plannedPickup, to: input.plannedDelivery,
    }).expect(200);
    assert.equal(vehiclePageSchema.parse(available.body).total, 0);
  });

  await t.test('durum makinesi, fiili atama, kilometre ve dashboard tutarlılığı', async () => {
    const dispatcher = { ...await login('dispatch@north.example.test'), 'X-Organization-Id': owner['X-Organization-Id'] };
    const vehicle = await createVehicle('RUN');
    const driver = await createDriver();
    const load = await createFreight('Durum testi ' + suffix);
    const later = await createFreight('İptal testi ' + suffix);
    await server.patch(prefix + '/vehicles/' + vehicle.id).set(dispatcher).send({ model: 'Yetkisiz' }).expect(403);
    const overview = async () => operationsOverviewSchema.parse((await server.get(trips + '/overview').set(owner).expect(200)).body);
    const baseline = await overview();
    const input = { vehicleId: vehicle.id, driverId: driver.id, trailerId: null,
      plannedPickup: '2027-01-01T06:00:00Z', plannedDelivery: '2027-01-01T10:00:00Z',
      requiredEquipment: 'Kutu', note: null, status: 'PLANNED' };
    let trip = tripSchema.parse((await server.post(trips).set(dispatcher).send({ ...input, freightId: load.id }).expect(201)).body);
    let adjacent = tripSchema.parse((await server.post(trips).set(dispatcher).send({ ...input, freightId: later.id,
      plannedPickup: input.plannedDelivery, plannedDelivery: '2027-01-01T14:00:00Z' }).expect(201)).body);
    assert.equal((await overview()).plannedTrips, baseline.plannedTrips + 2);

    const update = (current: typeof trip, status: string, extras?: Record<string, unknown>, headers = dispatcher) =>
      server.patch(trips + '/' + current.id + '/status').set(headers).send({ status, version: current.version, ...extras });
    await update(trip, 'DELIVERED').expect(409);
    await update(trip, 'LOADING', {}, viewer).expect(403);
    trip = tripSchema.parse((await update(trip, 'LOADING', { km: 120 }).expect(200)).body);
    assert.ok(trip.startedAt);
    await update(adjacent, 'LOADING').expect(409);
    const active = await overview();
    assert.equal(active.runningVehicles, baseline.runningVehicles + 1);
    assert.equal(active.availableVehicles, baseline.availableVehicles - 1);
    assert.equal(active.availableDrivers, baseline.availableDrivers - 1);
    assert.equal(active.runningTrips, baseline.runningTrips + 1);
    const onTrip = await server.get(prefix + '/vehicles').set(owner).query({ status: 'ON_TRIP', search: vehicle.plate }).expect(200);
    assert.equal(vehiclePageSchema.parse(onTrip.body).items[0].activeTrip?.id, trip.id);
    const assignedDriver = await server.get(prefix + '/drivers/' + driver.id).set(owner).expect(200);
    assert.equal(driverSchema.parse(assignedDriver.body).status, 'ON_TRIP');
    const calendar = await server.get(trips).set(owner).query({
      schedule: 'active', after: '2027-01-01T05:00:00Z', before: '2027-01-01T08:00:00Z', vehicleId: vehicle.id,
    }).expect(200);
    assert.deepEqual(tripPageSchema.parse(calendar.body).items.map(row => row.id), [trip.id]);

    trip = tripSchema.parse((await update(trip, 'IN_TRANSIT').expect(200)).body);
    await update(trip, 'DELIVERED', { km: 119 }).expect(409);
    trip = tripSchema.parse((await update(trip, 'DELIVERED', { km: 250 }).expect(200)).body);
    assert.ok(trip.deliveredAt);
    trip = tripSchema.parse((await update(trip, 'COMPLETED').expect(200)).body);
    await server.get(trips + '/fleet-report').set(viewer).expect(403);
    const report = (await server.get(trips + '/fleet-report').set(owner).expect(200)).body;
    assert.ok(report.drivers.some((row: { driverId: string; completed: number }) => row.driverId === trip.driverId && row.completed > 0));
    const isolated = (await server.get(trips + '/fleet-report').set(other).expect(200)).body;
    assert.ok(!isolated.drivers.some((row: { driverId: string }) => row.driverId === trip.driverId));
    assert.deepEqual(trip.events.map(event => event.next), ['PLANNED', 'LOADING', 'IN_TRANSIT', 'DELIVERED', 'COMPLETED']);
    assert.ok(trip.events.every(event => event.actorId === trip.events[0].actorId));
    await update(trip, 'LOADING').expect(409);
    const idle = await overview();
    assert.equal(idle.runningTrips, baseline.runningTrips);
    assert.equal(idle.availableVehicles, baseline.availableVehicles);
    assert.equal(idle.availableDrivers, baseline.availableDrivers);
    assert.equal(idle.recentCompleted[0].id, trip.id);

    adjacent = tripSchema.parse((await update(adjacent, 'LOADING').expect(200)).body);
    await update(adjacent, 'CANCELLED').expect(400);
    adjacent = tripSchema.parse((await update(adjacent, 'CANCELLED', { reason: 'Kurgusal iptal nedeni' }).expect(200)).body);
    assert.equal(adjacent.events.at(-1)?.reason, 'Kurgusal iptal nedeni');
    assert.equal((await overview()).runningVehicles, baseline.runningVehicles);
    const mileage = await server.get(prefix + '/vehicles/' + vehicle.id + '/odometer').set(owner).expect(200);
    assert.deepEqual(odometerPageSchema.parse(mileage.body).items.map(row => row.km), [250, 120, 100]);

    await app.close();
    app = await createApp();
    await app.init();
    server = supertest(app.getHttpServer());
    const recovered = await server.get(trips + '/' + trip.id).set(owner).expect(200);
    assert.equal(tripSchema.parse(recovered.body).endKm, 250);
    await server.get(trips + '/' + trip.id).set(other).expect(404);
  });
});
