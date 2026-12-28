import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import supertest from 'supertest';
import { calculationResult, estimateView, tripSchema, varianceView } from '@freightos/contracts';
import { createApp } from '../src/app';

const origin = 'http://127.0.0.1:3102';
const api = '/api/v1';
const path = api + '/finance';
const source = { label: 'Kurgusal CPIE test kaydı', evidence: 'C' };
const date = '2027-09-15';

test('finans tahmini ve defteri gerçek PostgreSQL üzerinde', async t => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/freightos_test');
  process.env.WEB_ORIGINS = origin;
  let app = await createApp();
  await app.init();
  t.after(() => app.close());
  let http = supertest(app.getHttpServer());
  async function scope(email: string, organizationName: string) {
    const auth = await http.post(api + '/auth/login').set('Origin', origin)
      .send({ email, password: process.env.DEV_SEED_PASSWORD }).expect(200);
    const Cookie = (auth.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
    for (let page = 1; ; page++) {
      const companies = await http.get(api + '/organizations?limit=50&page=' + page).set({ Cookie }).expect(200);
      const selected = (companies.body.items as Array<{ id: string; name: string }>).find(row => row.name === organizationName);
      if (selected) return { Cookie, Origin: origin, 'X-Organization-Id': selected.id };
      assert.ok(page * 50 < companies.body.total, organizationName);
    }
  }
  const owner = await scope('owner@north.example.test', 'Kuzey Kurgusal Lojistik');
  const dispatcher = await scope('dispatch@north.example.test', 'Kuzey Kurgusal Lojistik');
  const accountant = await scope('accountant@north.example.test', 'Kuzey Kurgusal Lojistik');
  const viewer = await scope('viewer@north.example.test', 'Kuzey Kurgusal Lojistik');
  const rival = await scope('owner@south.example.test', 'Güney Kurgusal Lojistik');
  const suffix = randomUUID().slice(0, 8);
  const freight = await http.post(api + '/freight-listings').set(owner).send({
    originCity: 'Bursa', originCountry: 'TR', destinationCity: 'Prag', destinationCountry: 'CZ',
    cargo: 'CPIE test ' + suffix, pickupDate: date, weightKg: 8000, distanceKm: 1250, rateAmount: '950', currency: 'EUR',
  }).expect(201);
  const vehicle = await http.post(api + '/vehicles').set(owner).send({
    plate: 'F-' + suffix, plateCountry: 'TR', make: 'Test', model: 'Kamyon', type: 'RIGID', status: 'AVAILABLE',
    equipment: 'Kutu', payloadKg: 12000, modelYear: null, volumeM3: null, pallets: null, odometerKm: null,
  }).expect(201);
  const driver = await http.post(api + '/drivers').set(owner).send({
    firstName: 'Sürücü', lastName: 'Test', licenseClass: 'CE', licenseExpires: null, status: 'AVAILABLE', workEmail: null, workPhone: null,
  }).expect(201);
  const name = 'CPIE test ' + suffix;
  const profiles = path + '/cost-profiles';
  const companyRequest = { kind: 'COMPANY', name, effectiveOn: date, configuration: {
    currency: 'EUR', source, fuelPrice: '1.50', commission: '0', targetMargin: '0.15',
  } };
  await http.get(path + '/overview').set(accountant).expect(200);
  await http.post(profiles).set(accountant).send(companyRequest).expect(403);
  await http.get(path + '/overview').set({ ...accountant, 'X-Organization-Id': rival['X-Organization-Id'] }).expect(404);
  await http.post(profiles).set(dispatcher).send(companyRequest).expect(403);
  await http.get(path + '/overview').set(viewer).expect(403);
  await http.get(path + '/overview').set(dispatcher).expect(403);
  const company = await http.post(profiles).set(owner).send(companyRequest).expect(201);
  const curve = await http.post(profiles).set(owner).send({
    kind: 'CONSUMPTION', name, effectiveOn: date, vehicleId: vehicle.body.id,
    configuration: { energy: 'DIESEL', unit: 'L_100KM', configuration: 'RIGID', basis: 'PAYLOAD_KG',
      includesAdBlue: false, includesIdle: false, includesAuxiliary: false, source,
      points: [{ kg: '0', consumption: '20' }, { kg: '10000', consumption: '25' }] },
  }).expect(201);
  const base = {
    freightId: freight.body.id, vehicleId: vehicle.body.id, date, currency: 'EUR', title: 'Temel',
    companyProfileId: company.body.id, curveProfileId: curve.body.id, loadedKm: '100', emptyKm: '10',
    driveHours: '2', waitHours: '0', vehicleDays: '1',
    lines: ['ADBLUE', 'TOLL', 'DRIVER', 'MAINT', 'TYRE', 'OFFICE', 'INSURANCE', 'TRACTOR_DEPRECIATION', 'ALLOWANCE',
      'CUSTOMS', 'BRIDGE_TUNNEL', 'FERRY_RAIL', 'REEFER_PTO'].map(category => ({ category, status: 'NOT_APPLICABLE', reason: 'Kurgusal muafiyet' })),
  };
  let saved = '';
  await t.test('rol, profil sürümü, senaryo, tekrar ve eski tahmin değişmezliği', async () => {
    const metadata = await http.get(profiles).set(dispatcher).expect(200);
    assert.ok(metadata.body.some((row: { id: string }) => row.id === company.body.id));
    assert.ok(metadata.body.every((row: object) => !Object.hasOwn(row, 'configuration')));
    const preview = await http.post(path + '/estimates/calculate').set(dispatcher).send(base).expect(200);
    assert.equal(calculationResult.parse(preview.body).profit, '911.00');
    const missing = await http.post(path + '/estimates/calculate').set(owner).send({
      ...base, lines: base.lines.filter(line => line.category !== 'INSURANCE'),
    }).expect(200);
    assert.equal(missing.body.coverage, 'PARTIAL');
    assert.equal(missing.body.targetRevenue, null);
    assert.ok(missing.body.lines.some((row: { category: string; status: string }) => row.category === 'INSURANCE' && row.status === 'MISSING'));
    await http.post(path + '/estimates/calculate').set(rival).send(base).expect(404);
    await http.post(path + '/estimates/calculate').set(viewer).send(base).expect(403);
    const id = randomUUID();
    const initial = await http.post(path + '/estimates').set(owner).send({ ...base, id }).expect(201);
    saved = estimateView.parse(initial.body).id;
    const repeated = await http.post(path + '/estimates').set(owner).send({ ...base, id }).expect(201);
    assert.deepEqual(repeated.body, initial.body);
    await http.get(path + '/estimates/' + id).set(rival).expect(404);
    await http.get(path + '/estimates/' + id).set(dispatcher).expect(404);
    const changed = await http.post(profiles).set(owner).send({ ...companyRequest,
      configuration: { ...companyRequest.configuration, fuelPrice: '2.00' } }).expect(201);
    assert.equal(changed.body.version, 2);
    const old = await http.get(path + '/estimates/' + id).set(owner).expect(200);
    assert.equal(old.body.result.profit, '911.00');
    const comparison = await http.post(path + '/scenarios/compare').set(owner).send({ scenarios: [
      base, { ...base, title: 'İyimser', fuelPrice: '1.00' }, { ...base, title: 'Olumsuz', fuelPrice: '2.00' },
    ] }).expect(200);
    assert.deepEqual(comparison.body.map((row: { result: { profit: string } }) => row.result.profit), ['911.00', '924.00', '898.00']);
  });

  await t.test('tamamlanmış sefer defteri, eksik gider, mutabakat, düzeltme ve yeniden başlatma', async () => {
    const tripPath = api + '/trips';
    const made = await http.post(tripPath).set(owner).send({ freightId: freight.body.id, vehicleId: vehicle.body.id,
      driverId: driver.body.id, trailerId: null, plannedPickup: date + 'T08:00:00Z', plannedDelivery: date + 'T17:00:00Z',
      requiredEquipment: null, note: null }).expect(201);
    let trip = tripSchema.parse(made.body);
    const costs = path + '/trips/' + trip.id + '/costs';
    const revenue = path + '/trips/' + trip.id + '/revenue';
    const variance = path + '/trips/' + trip.id + '/variance';
    const reconcile = path + '/trips/' + trip.id + '/reconcile';
    const cost = { id: randomUUID(), category: 'FUEL', quantity: '1', unitPrice: '50', unit: 'trip', description: 'Test dizel',
      currency: 'EUR', transactionOn: date, source };
    await http.post(costs).set(owner).send(cost).expect(409);
    for (const status of ['LOADING', 'IN_TRANSIT', 'DELIVERED', 'COMPLETED']) {
      trip = tripSchema.parse((await http.patch(tripPath + '/' + trip.id + '/status').set(owner)
        .send({ status, version: trip.version }).expect(200)).body);
    }
    await http.patch(api + '/freight-listings/' + freight.body.id).set(owner).send({ version: freight.body.version,
      rateAmount: '1050', currency: 'TRY' }).expect(200);
    const request = { ...base, tripId: trip.id, id: randomUUID() };
    const estimate = estimateView.parse((await http.post(path + '/estimates').set(owner).send(request).expect(201)).body);
    assert.equal(estimate.result.revenue, '950.00');
    await http.post(costs).set(dispatcher).send(cost).expect(403);
    await http.post(costs).set(owner).send(cost).expect(201);
    await http.post(costs).set(owner).send(cost).expect(201);
    await http.post(costs).set(owner).send({ ...cost, unitPrice: '60' }).expect(409);
    await http.post(revenue).set(owner).send({ ...cost, id: randomUUID(), category: 'FREIGHT', unitPrice: '950', collection: 'UNPAID', externalRef: 'Test-' + suffix }).expect(201);
    await http.post(revenue).set(owner).send({ ...cost, id: randomUUID(), category: 'FREIGHT', unitPrice: '950', collection: 'UNPAID', externalRef: 'Test-' + suffix }).expect(409);
    await http.get(variance).set(rival).expect(404);
    assert.equal(varianceView.parse((await http.get(variance).set(owner).expect(200)).body).actual.profit, null);
    const confirmation = { currency: 'EUR', estimateId: estimate.id, reason: 'Kurgusal belgeler doğrulandı' };
    await http.post(reconcile).set(owner).send(confirmation).expect(409);
    await http.post(costs).set(owner).send({ ...cost, id: randomUUID(), category: 'BROKER', unitPrice: '0' }).expect(201);
    const closed = await http.post(reconcile).set(owner).send(confirmation).expect(201);
    assert.equal(closed.body.profit, '900.00');
    const result = varianceView.parse((await http.get(variance).set(owner).expect(200)).body);
    assert.equal(result.delta, '-11.00');
    assert.equal(result.revenueEffect, '0.00');
    assert.equal(result.costEffect, '-11.00');
    await http.patch(path + '/trips/' + trip.id + '/entries/' + cost.id + '/reversal').set(owner).send({ reason: 'Test düzeltmesi' }).expect(200);
    assert.equal(varianceView.parse((await http.get(variance).set(owner).expect(200)).body).actual.profit, null);
    await app.close();
    app = await createApp();
    await app.init();
    http = supertest(app.getHttpServer());
    await http.get(path + '/estimates/' + saved).set(owner).expect(200);
    const persisted = await http.get(costs).set(owner).expect(200);
    assert.ok(persisted.body.some((row: { id: string; reversedAt: string }) => row.id === cost.id && row.reversedAt));
  });

  await t.test('katalog profili doğru konfigürasyona bağlanır, tarihçesi ve şirket sınırı korunur', async () => {
    const variants = (await http.get(api + '/catalog?kind=VARIANT&search=F-MAX').set(owner).expect(200)).body.items;
    const variant = variants.find((row: { data: { key: string } }) => row.data.key === 'ford-f-max-gen2-510');
    const catalog = (await http.get(api + '/catalog?kind=CURVE&search=P02').set(owner).expect(200)).body.items[0];
    assert.ok(variant && catalog);
    await http.post(api + '/catalog').set(owner).send({}).expect(404);
    await http.get(api + '/catalog/quality').set(viewer).expect(403);
    await http.get(api + '/catalog/quality').set(owner).expect(200);
    const create = (type: string, plate: string, technical: object, catalogVariantId?: string) =>
      http.post(api + '/vehicles').set(owner).send({
        plate, plateCountry: 'TR', make: 'Kurgusal', model: 'Test', type, modelYear: null,
        equipment: null, payloadKg: 18000, volumeM3: null, pallets: null, odometerKm: null, status: 'AVAILABLE',
        catalogVariantId, registeredTechnical: technical,
      });
    await create('RIGID', 'X-' + suffix, {}, variant.id).expect(409);
    const truck = (await create('TRACTOR', 'T-' + suffix, { curbKg: 8000, maxCombinationKg: 40000 }, variant.id).expect(201)).body;
    const trailer = (await create('TRAILER', 'D-' + suffix, { curbKg: 7000, trailerKind: 'CURTAINSIDER' }).expect(201)).body;
    const body = { ...base, revenue: '950', curveProfileId: undefined, vehicleId: truck.id, trailerId: trailer.id, mission: 'LONG_HAUL' };
    const missing = await http.post(path + '/estimates/calculate').set(owner).send(body).expect(200);
    assert.equal(missing.body.fuelLitres, null);
    const chosen = { ...body, catalogCurveId: catalog.id, id: randomUUID() };
    const price = await http.post(path + '/estimates').set(owner).send(chosen).expect(201);
    assert.equal(price.body.result.fuelLitres, '26.940000');
    assert.equal(price.body.result.curveSelection.reason, 'RESEARCH_CURVE_SELECTED');
    assert.equal(price.body.snapshot.catalog.consumption.source.version, '0.2');
    const wrong = await http.post(path + '/estimates/calculate').set(owner).send({ ...chosen, mission: 'URBAN' }).expect(200);
    assert.equal(wrong.body.fuelLitres, null);
    await http.post(path + '/estimates/calculate').set(rival).send(chosen).expect(404);
    await http.patch(api + '/vehicles/' + truck.id).set(owner).send({ catalogVariantId: null,
      registeredTechnical: { energy: 'ELECTRIC', curbKg: 8000 } }).expect(200);
    const unsupported = await http.post(path + '/estimates/calculate').set(owner).send(chosen).expect(200);
    assert.ok(unsupported.body.explanations.includes('ENERGY_UNSUPPORTED'));
    const history = await http.get(path + '/estimates/' + chosen.id).set(owner).expect(200);
    assert.equal(history.body.result.curveSelection.revision, price.body.result.curveSelection.revision);
    assert.equal(history.body.snapshot.catalog.motor.id, variant.id);
  });
});
