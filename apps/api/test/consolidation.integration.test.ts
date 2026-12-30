import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import supertest from 'supertest';
import { createApp } from '../src/app';
import { hashPassword } from '../src/auth';

const origin = 'http://127.0.0.1:3102';
const api = '/api/v1';
const market = api + '/marketplace';
const day = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

test('two shippers’ consignments, one van, racing plans, independent proof and shared ledger', async (t) => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/freightos_test');
  process.env.WEB_ORIGINS = origin;
  const prisma = new PrismaClient();
  // AUD-34: Ensure repeated runs on reused freightos_test do not inherit leftover PUBLISHED test listings
  // that push this test's group candidates past the 20-candidate bounded scan window.
  const staleTestOrgs = ['Grup adayları göndericisi', 'Kurgusal gönderici 1', 'Kurgusal gönderici 2', 'Kurgusal gönderici A', 'Kurgusal gönderici B'];
  await prisma.marketplaceListing.updateMany({
    where: { status: 'PUBLISHED', organization: { name: { in: staleTestOrgs } } },
    data: { status: 'CLOSED' },
  });
  const createdOrgs: string[] = [];
  const app = await createApp();
  await app.init();
  t.after(async () => {
    if (createdOrgs.length > 0) {
      await prisma.marketplaceListing.updateMany({
        where: { organizationId: { in: createdOrgs }, status: 'PUBLISHED' },
        data: { status: 'CLOSED' },
      });
    }
    await app.close();
    await prisma.$disconnect();
  });
  const http = supertest(app.getHttpServer());
  const password = randomBytes(24).toString('base64url');
  const passwordHash = await hashPassword(password);
  async function account(label: string, activity: 'SHIPPER' | 'CARRIER', enabled = true) {
    const email = randomUUID() + '@example.test';
    const org = await prisma.organization.create({
      data: {
        name: label,
        activities: [activity],
        marketplacePilot: enabled, businessVerifiedAt: enabled ? new Date() : null,
        memberships: {
          create: { role: 'OWNER', user: { create: { email, passwordHash, emailVerifiedAt: new Date() } } },
        },
      },
    });
    createdOrgs.push(org.id);
    const login = await http
      .post(api + '/auth/login')
      .set('Origin', origin)
      .send({ email, password })
      .expect(200);
    const cookies = login.headers['set-cookie'] as unknown as string[];
    return {
      email,
      id: org.id,
      headers: { Origin: origin, Cookie: cookies[0].split(';')[0], 'X-Organization-Id': org.id },
    };
  }
  const a = await account('Gönderici test', 'SHIPPER');
  const b = await account('Taşıyıcı test', 'CARRIER');
  const c = await account('Rakip test', 'CARRIER');
  const route = api + '/manifests';
  const asset = await http
    .post(api + '/vehicles')
    .set(b.headers)
    .send({
      plate: 'TEST ' + randomUUID().slice(0, 8),
      plateCountry: 'TR',
      make: 'Test',
      model: 'Panel',
      modelYear: null,
      type: 'VAN',
      equipment: null,
      payloadKg: 1000,
      volumeM3: 10,
      pallets: null,
      odometerKm: null,
      status: 'AVAILABLE',
      registeredTechnical: {
        energy: 'DIESEL',
        maxGrossKg: 3500,
        space: { source: 'Test', body: 'PANEL', equipment: [], operatingTareKg: 2000 },
      },
    })
    .expect(201);
  const pickup = await prisma.catalogRecord.findFirstOrThrow({ where: { key: 'toyota-hilux-adventure' } });
  const pickupInput = {
    plate: 'TEST ' + randomUUID().slice(0, 8),
    plateCountry: 'TR',
    make: 'Toyota',
    model: 'Hilux Adventure',
    modelYear: null,
    type: 'VAN',
    equipment: null,
    payloadKg: null,
    volumeM3: null,
    pallets: null,
    odometerKm: null,
    status: 'AVAILABLE',
    catalogVariantId: pickup.id,
  };
  await http
    .post(api + '/vehicles')
    .set(b.headers)
    .send({ ...pickupInput, registeredTechnical: { energy: 'DIESEL' } })
    .expect(409);
  const hybrid = await http
    .post(api + '/vehicles')
    .set(b.headers)
    .send({
      ...pickupInput,
      registeredTechnical: { space: { body: 'OPEN', powertrain: 'HYBRID', equipment: [], source: 'Test' } },
    })
    .expect(201);
  assert.equal(hybrid.body.payloadKg, null);
  assert.equal(hybrid.body.registeredTechnical.space.powertrain, 'HYBRID');
  const driver = await http
    .post(api + '/drivers')
    .set(b.headers)
    .send({
      firstName: 'Kurgusal',
      lastName: 'Sürücü',
      licenseClass: 'B',
      licenseExpires: null,
      status: 'AVAILABLE',
      workEmail: c.email,
      workPhone: null,
    })
    .expect(201);
  const bookingIds: string[] = [];
  const second = await account('İkinci gönderici', 'SHIPPER');
  for (const [i, shipper] of [a, second].entries()) {
    const id = randomUUID(),
      kg = i ? 400 : 600;
    const terms = {
      title: 'Koli ' + i,
      originCountry: 'TR',
      originCity: 'Bursa',
      originAddress: 'Private warehouse test entrance',
      destinationCountry: 'TR',
      destinationCity: 'Gebze',
      pickup: { start: day(4) + 'T07:00:00Z', end: day(4) + 'T10:00:00Z' },
      delivery: { start: day(4) + 'T12:00:00Z', end: day(4) + 'T16:00:00Z' },
      weightKg: kg,
      category: 'Koli',
      description: 'Kurgusal test',
      mode: 'LTL',
      vehicleType: 'VAN',
      volumeM3: i ? 5 : 4,
      adr: false,
      price: '120',
      currency: 'EUR',
      taxBasis: 'NET',
      deadline: day(3) + 'T12:00:00Z',
      shipment: {
        shared: true,
        lines: [{ quantity: 2, unit: 'CARTON', kg: kg / 2, rotate: false, stackable: false }],
        segregation: 'GENERAL',
        body: 'PANEL',
        handling: [],
        pickupMinutes: 10,
        deliveryMinutes: 10,
      },
    };
    await http
      .post(market + '/listings')
      .set(shipper.headers)
      .send({ id, terms })
      .expect(201);
    await http
      .patch(market + '/listings/' + id + '/status')
      .set(shipper.headers)
      .send({ version: 1, status: 'PUBLISHED' })
      .expect(200);
    const found = await http
      .get(market + '/listings?mode=LTL&body=PANEL')
      .set(b.headers)
      .expect(200);
    assert.ok(found.body.items.some((j: { id: string }) => j.id === id));
    if (i === 1) {
      const baseline = (
        await http
          .post(route)
          .set(b.headers)
          .send({
            id: randomUUID(),
            vehicleId: asset.body.id,
            driverId: driver.body.id,
            trailerId: null,
            bookingIds,
          })
          .expect(201)
      ).body;
      const extraShipper = await account('Grup adayları göndericisi', 'SHIPPER');
      const extraIds = [randomUUID(), randomUUID()];
      for (const extra of extraIds) {
        const small = {
          ...terms,
          title: 'Extra ' + extra.slice(0, 5),
          weightKg: 100,
          volumeM3: 1,
          shipment: { ...terms.shipment, lines: [{ ...terms.shipment.lines[0], kg: 50 }] },
        };
        await http
          .post(market + '/listings')
          .set(extraShipper.headers)
          .send({ id: extra, terms: small })
          .expect(201);
        await http
          .patch(market + '/listings/' + extra + '/status')
          .set(extraShipper.headers)
          .send({ version: 1, status: 'PUBLISHED' })
          .expect(200);
      }
      const scanPath = route + '/' + baseline.id + '/candidates';
      await http.get(scanPath).set(c.headers).expect(404);
      const scan = (await http.get(scanPath).set(b.headers).expect(200)).body;
      const found = scan.items.find((item: { id: string }) => item.id === id);
      assert.ok(found.pickupPosition > 0 && found.deliveryPosition > found.pickupPosition);
      assert.equal(found.peakKg, 1000);
      const group = scan.groups.find((g: { ids: string[] }) => extraIds.every((k) => g.ids.includes(k)));
      assert.equal(group.peakKg, 800);
      assert.equal(group.order.length, 6);
      assert.ok(!group.ids.includes(id));
      assert.equal(found.price, undefined);
      assert.equal(found.originAddress, undefined);
      assert.ok(!JSON.stringify(scan).includes('Private warehouse test entrance'));
      assert.equal((await prisma.sharedPlan.findUniqueOrThrow({ where: { id: baseline.id } })).version, 1);
      const parallel = (
        await http
          .post(route)
          .set(b.headers)
          .send({
            id: randomUUID(),
            vehicleId: asset.body.id,
            driverId: driver.body.id,
            trailerId: null,
            bookingIds,
          })
          .expect(201)
      ).body;
      const holdUrl = route + '/' + parallel.id;
      await http.post(holdUrl).set(b.headers).send({ action: 'RESERVE', version: 1 }).expect(201);
      const conflict = await http.get(scanPath).set(b.headers).expect(409);
      assert.match(JSON.stringify(conflict.body), /RESOURCE_OVERLAP/);
      await http.post(holdUrl).set(b.headers).send({ action: 'RELEASE', version: 2 }).expect(201);
      await http.get(scanPath).set(b.headers).expect(200);
      await http.post(scanPath).set(c.headers).send({ version: 1 }).expect(404);
      const recorded = (await http.post(scanPath).set(b.headers).send({ version: 1 }).expect(201)).body;
      assert.equal(recorded.version, 2);
      await http.post(scanPath).set(b.headers).send({ version: 1 }).expect(409);
      const archivedScan = await prisma.planEvent.findUniqueOrThrow({
        where: { planId_version: { planId: baseline.id, version: 1 } },
      });
      const detail = JSON.stringify(archivedScan.detail);
      assert.ok(detail.includes(id) && !detail.includes(terms.title) && !detail.includes(terms.originAddress));
      const reloaded = (
        await http
          .get(route + '?limit=50')
          .set(b.headers)
          .expect(200)
      ).body.find((v: { id: string }) => v.id === baseline.id);
      assert.equal(reloaded.lastScan.checked, recorded.checked);
      assert.equal(reloaded.lastScan.candidates, undefined);
      assert.equal(reloaded.next, 0);
    }
    const bid = await http
      .post(market + '/listings/' + id + '/bids')
      .set(b.headers)
      .send({
        requestKey: randomUUID(),
        listingVersion: 1,
        terms: {
          price: '110',
          currency: 'EUR',
          taxBasis: 'NET',
          vehicleType: 'VAN',
          pickupAt: day(4) + 'T0' + (8 + i) + ':00:00Z',
          deliveryAt: day(4) + 'T1' + (3 + i) + ':00:00Z',
          validUntil: day(2) + 'T19:00:00Z',
        },
      })
      .expect(201);
    const key = randomUUID();
    await http
      .post(market + '/bids/' + bid.body.id + '/select')
      .set(shipper.headers)
      .send({ id: key, version: 1, listingVersion: 1 })
      .expect(201);
    await http
      .patch(market + '/bookings/' + key + '/confirm')
      .set(b.headers)
      .send({ version: 1, confirm: true })
      .expect(200);
    bookingIds.push(key);
  }
  const input = {
    objective: 'EMPTY_KM',
    vehicleId: asset.body.id,
    driverId: driver.body.id,
    trailerId: null,
    bookingIds,
  };
  await http
    .post(route)
    .set(c.headers)
    .send({ ...input, id: randomUUID() })
    .expect(404);
  const create = () =>
    http
      .post(route)
      .set(b.headers)
      .send({ id: randomUUID(), ...input })
      .expect(201);
  const start = {
    country: 'TR',
    city: 'Bursa',
    addressLine: 'Test depot',
    departureAt: day(4) + 'T06:00:00.000Z',
  };
  await http
    .post(route)
    .set(b.headers)
    .send({ ...input, origin: { ...start, departureAt: day(5) + 'T06:00:00.000Z' }, id: randomUUID() })
    .expect(409);
  const rates = {
    currency: 'EUR',
    taxBasis: 'NET',
    unitPrice: '1.6',
    priceUnit: 'L',
    auxiliaryPer100Km: '0',
    otherPerKm: '0.10',
    service: '20',
    fixed: '4',
    source: 'fixture',
  };
  await http
    .post(route)
    .set(b.headers)
    .send({ ...input, id: randomUUID(), rates: { ...rates, currency: 'TRY' } })
    .expect(409);
  const reviewCase = (
    await http
      .post(route)
      .set(b.headers)
      .send({ ...input, id: randomUUID(), origin: start, rates, allocationBasis: 'PLANNED_TONNE_KM' })
      .expect(201)
  ).body;
  assert.equal(reviewCase.allocationBasis, 'PLANNED_TONNE_KM');
  assert.equal(reviewCase.rates.source, 'fixture');
  assert.equal(reviewCase.regimes[0].hours, 'TR_REVIEW');
  assert.equal(reviewCase.regimes[0].compliance, 'UNVERIFIED');
  assert.equal(reviewCase.origin.departureAt, start.departureAt);
  assert.equal(reviewCase.profit, null);
  const disabled = await http
    .post(route + '/' + reviewCase.id + '/roads')
    .set(b.headers)
    .send({})
    .expect(201);
  assert.equal(disabled.body.roads.source, 'UNAVAILABLE');
  assert.ok(disabled.body.roads.legs.every((l: { km: number | null }) => l.km === null));
  const archived = await prisma.planEvent.findFirstOrThrow({ where: { planId: reviewCase.id } });
  assert.ok((archived.detail as { routeReview: unknown }).routeReview);
  await http.get(route).set(b.headers).expect(200);
  const beforeFollowing = (await create()).body;
  const freight = await prisma.freightListing.create({
    data: {
      organizationId: b.id,
      originCity: 'Izmir',
      originCountry: 'TR',
      destinationCity: 'Bursa',
      destinationCountry: 'TR',
      cargo: 'Later',
      pickupDate: new Date(day(5)),
      weightKg: 100,
      rateAmount: 90,
      currency: 'EUR',
    },
  });
  const next = await prisma.trip.create({
    data: {
      organizationId: b.id,
      reference: 'NEXT-' + randomUUID().slice(0, 8),
      freightId: freight.id,
      vehicleId: input.vehicleId,
      driverId: input.driverId,
      snapshot: { originCity: 'Izmir', originCountry: 'TR' },
      vehiclePlate: asset.body.plate,
      driverName: 'Fixture',
      status: 'PLANNED',
      warnings: [],
      plannedPickup: new Date(day(5) + 'T07:00:00Z'),
      plannedDelivery: new Date(day(5) + 'T12:00:00Z'),
    },
  });
  await http
    .post(route + '/' + beforeFollowing.id)
    .set(b.headers)
    .send({ action: 'RESERVE', version: 1 })
    .expect(409);
  const constrained = (await create()).body;
  assert.equal(constrained.nextTrip.city, 'Izmir');
  assert.ok(constrained.nextTrip.gapMinutes > 0);
  const reviewed = (
    await http
      .post(route + '/' + constrained.id + '/roads')
      .set(b.headers)
      .send({})
      .expect(201)
  ).body;
  assert.equal(reviewed.roads.positioning.km, null);
  assert.equal(reviewed.roads.positioning.payloadKg, 0);
  assert.equal(reviewed.roads.legs.length, 4);
  assert.equal(reviewed.revenue, beforeFollowing.revenue);
  await prisma.trip.update({ where: { id: next.id }, data: { status: 'CANCELLED' } });
  await http
    .post(route + '/' + constrained.id)
    .set(b.headers)
    .send({ action: 'RESERVE', version: reviewed.version })
    .expect(409);
  const draft = (await create()).body;
  assert.equal(draft.objective, 'EMPTY_KM');
  assert.ok(draft.comparisons.every((c: { rank?: number }) => c.rank === undefined));
  const hold = await http
    .post(route + '/' + draft.id)
    .set(b.headers)
    .send({ action: 'RESERVE', version: 1 })
    .expect(201);
  await prisma.sharedPlan.update({ where: { id: draft.id }, data: { expires: new Date(0) } });
  await http
    .post(route + '/' + draft.id)
    .set(b.headers)
    .send({ action: 'CONFIRM', version: hold.body.version, review: 'Manual review' })
    .expect(409);
  await http
    .post(route + '/' + draft.id)
    .set(b.headers)
    .send({ action: 'RELEASE', version: hold.body.version })
    .expect(201);
  const stale = (await create()).body;
  await prisma.vehicle.update({ where: { id: asset.body.id }, data: { volumeM3: 11 } });
  await http
    .post(route + '/' + stale.id)
    .set(b.headers)
    .send({ version: 1, action: 'RESERVE' })
    .expect(409);
  const unit = async (motor: boolean) => {
    const res = await http
      .post(api + '/vehicles')
      .set(b.headers)
      .send({
        plate: 'TEST ' + randomUUID().slice(0, 8),
        plateCountry: 'TR',
        make: 'Example',
        model: 'Test',
        modelYear: null,
        type: motor ? 'VAN' : 'TRAILER',
        equipment: null,
        payloadKg: motor ? 700 : 1200,
        volumeM3: 10,
        pallets: null,
        odometerKm: null,
        status: 'AVAILABLE',
        registeredTechnical: {
          maxGrossKg: motor ? 3500 : 1800,
          ...(motor ? { maxCombinationKg: 3900 } : {}),
          space: {
            source: 'Fixture',
            body: 'PANEL',
            equipment: [],
            couplingRef: 'PAIR',
            externalMm: [4000, 2000, 2000],
            axleLimitsKg: [1500, 1500],
            operatingTareKg: motor ? 2300 : 600,
            ...(motor ? { maxTowKg: 1800 } : {}),
          },
        },
      })
      .expect(201);
    return res.body.id;
  };
  const pair = { ...input, vehicleId: await unit(true), trailerId: await unit(false) };
  await http
    .post(route)
    .set(b.headers)
    .send({ ...pair, id: randomUUID() })
    .expect(409);
  const licensed = await http
    .post(api + '/drivers')
    .set(b.headers)
    .send({
      firstName: 'Test',
      lastName: 'Tow',
      licenseClass: 'BE',
      licenseExpires: null,
      status: 'AVAILABLE',
      workEmail: a.email,
      workPhone: null,
    })
    .expect(201);
  const towing = (
    await http
      .post(route)
      .set(b.headers)
      .send({ ...pair, id: randomUUID(), driverId: licensed.body.id })
      .expect(201)
  ).body;
  assert.equal(towing.stops[1].after.remainingKg, 0);
  const pairUrl = route + '/' + towing.id;
  await http.post(pairUrl).set(b.headers).send({ action: 'RESERVE', version: 1 }).expect(201);
  const towTrip = (
    await http
      .post(pairUrl)
      .set(b.headers)
      .send({ action: 'CONFIRM', version: 2, review: 'Fixture operation' })
      .expect(201)
  ).body;
  const oldTrack = (
    await http
      .post(api + '/tracking')
      .set(b.headers)
      .send({ tripId: towTrip.tripId, bookingId: bookingIds[0], expiresAt: day(1) + 'T00:00:00Z' })
      .expect(201)
  ).body;
  await http
    .post(pairUrl)
    .set(b.headers)
    .send({ action: 'UNASSIGN', version: 3, review: 'Test rescheduling' })
    .expect(201);
  await http.get(api + '/tracking/' + oldTrack.token).expect(404);
  assert.equal((await prisma.trip.findUniqueOrThrow({ where: { id: towTrip.tripId } })).status, 'CANCELLED');
  const rescheduled = await http.get(api + '/marketplace/bookings/performance').set(b.headers).expect(200);
  assert.equal(rescheduled.body.cancelled, 0);
  const plans = [(await create()).body, (await create()).body];
  assert.equal(plans[0].stops[1].after.remainingKg, 0);
  for (const draft of plans)
    await http
      .post(route + '/' + draft.id + '/candidates')
      .set(b.headers)
      .send({ version: 1 })
      .expect(201);
  const race = await Promise.all(
    plans.map((p) =>
      http
        .post(route + '/' + p.id)
        .set(b.headers)
        .send({ action: 'RESERVE', version: 2 }),
    ),
  );
  assert.deepEqual(race.map((r) => r.status).sort(), [201, 409]);
  let plan = race.find((r) => r.status === 201)!.body;
  const url = route + '/' + plan.id;
  await http.post(url).set(c.headers).send({ version: 3, action: 'RELEASE' }).expect(404);
  const change = async (action: string, extra: object = {}) => {
    const res = await http
      .post(url)
      .set(b.headers)
      .send({ action, version: plan.version, ...extra });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    plan = res.body;
  };
  const review = 'Reviewed axle, hours and manual route checks';
  await change('CONFIRM', { review });
  await change('CONFIRM', { version: 3, review });
  assert.equal(plan.version, 4);
  const linked = await http
    .get(market + '/bookings')
    .set(second.headers)
    .expect(200);
  assert.equal(linked.body.length, 1);
  assert.equal(linked.body[0].transportStatus, 'PLANNED');
  assert.equal(linked.body[0].freightId, null);
  await http
    .patch(api + '/trips/' + plan.tripId + '/status')
    .set(b.headers)
    .send({ version: 1, status: 'LOADING' })
    .expect(409);
  const cmrPath = api + '/cmr/from-trip/' + plan.tripId;
  await http.post(cmrPath).set(b.headers).send({}).expect(409);
  await http.post(cmrPath).set(b.headers).send({ bookingId: randomUUID() }).expect(404);
  const doc = (await http.post(cmrPath).set(b.headers).send({ bookingId: bookingIds[1] }).expect(201)).body;
  assert.equal(doc.revisions[0].particulars.grossWeightKg, 400);
  assert.equal(doc.revisions[0].particulars.numberOfPackages, 2);
  assert.equal(doc.legalValidityStatus, 'DRAFT_NOT_VALID');
  await http
    .post(url)
    .set(b.headers)
    .send({ version: plan.version, action: 'UNASSIGN', review: 'Existing CMR must block' })
    .expect(409);
  await http
    .get(api + '/cmr/' + doc.id)
    .set(a.headers)
    .expect(404);
  await http
    .get(api + '/cmr/' + doc.id)
    .set(second.headers)
    .expect(200);
  const link = { tripId: plan.tripId, expiresAt: day(2) + 'T00:00:00Z' };
  await http
    .post(api + '/tracking')
    .set(b.headers)
    .send(link)
    .expect(409);
  await http
    .post(api + '/tracking')
    .set(b.headers)
    .send({ ...link, bookingId: randomUUID() })
    .expect(404);
  let track = (
    await http
      .post(api + '/tracking')
      .set(b.headers)
      .send({ ...link, bookingId: bookingIds[1] })
      .expect(201)
  ).body;
  const view = () => http.get(api + '/tracking/' + track.token);
  const beforeDispatch = (await view().expect(200)).body;
  assert.equal(beforeDispatch.tripStatus, 'PLANNED');
  assert.ok(!JSON.stringify(beforeDispatch).includes('candidateScan'));
  await change('DISPATCH');
  const bind = async (account: typeof c) => {
    const user = await prisma.user.findUniqueOrThrow({ where: { email: account.email } });
    await prisma.organizationMembership.create({
      data: { userId: user.id, organizationId: b.id, role: 'VIEWER' },
    });
    const path = api + '/organization-management/team/' + user.id;
    await http.patch(path).set(b.headers).send({ role: 'DRIVER' }).expect(200);
    return { path, headers: { ...account.headers, 'X-Organization-Id': b.id } };
  };
  const assigned = await bind(c),
    otherDriver = await bind(a);
  const tasks = route + '/driver/tasks';
  const driverTasks = async () => (await http.get(tasks).set(assigned.headers).expect(200)).body;
  assert.deepEqual((await http.get(tasks).set(otherDriver.headers).expect(200)).body, []);
  const task = (await driverTasks())[0];
  assert.equal(task.id, plan.id);
  assert.equal(task.stops.length, 4);
  for (const field of ['ledger', 'profit', 'rates', 'revenue', 'jobs', 'roads']) assert.ok(!(field in task));
  await http.get(route).set(assigned.headers).expect(403);
  for (const endpoint of ['/billing', '/billing/admin', '/billing/export', '/documents']) {
    await http.get(api + endpoint).set(assigned.headers).expect(403);
  }
  await http
    .get(api + '/trips')
    .set(assigned.headers)
    .expect(403);
  await http.post(url).set(assigned.headers).send({ action: 'CLOSE', version: plan.version }).expect(403);
  const sendStop = async (n: number, evidenceId?: string) => {
    const body = {
      version: plan.version,
      event: { stop: plan.stops[plan.next].key, quantities: [n], outcome: 'OK', evidenceId, acknowledged: true },
    };
    const path = url + '/driver-stop';
    await http.post(path).set(otherDriver.headers).send(body).expect(404);
    await http.post(path).set(assigned.headers).send(body).expect(201);
    await http.post(path).set(assigned.headers).send(body).expect(201);
    plan = (
      await http
        .get(route + '?limit=50')
        .set(b.headers)
        .expect(200)
    ).body.find((p: { id: string }) => p.id === plan.id);
    assert.equal(plan.version, body.version + 1);
  };
  const stop = (n: number, outcome = 'OK', evidenceId?: string) =>
    change('STOP', {
      event: {
        stop: plan.stops[plan.next].key,
        quantities: [n],
        outcome,
        evidenceId,
        acknowledged: true,
        note: 'Test event',
      },
    });
  await sendStop(2);
  await stop(2);
  assert.equal(plan.actualKg, 1000);
  const reorder = (firstStop: string, order?: string[], version = plan.version) =>
    http
      .post(url + '/reorder')
      .set(b.headers)
      .send({ version, firstStop, confirm: order ? { order, review: 'Confirmed revised slots' } : undefined });
  const initial = plan.stops.map((s: { key: string }) => s.key);
  await http
    .post(url + '/reorder')
    .set(c.headers)
    .send({ version: plan.version })
    .expect(404);
  const reversed = initial.slice(2).reverse();
  const preview = (await reorder(reversed[0]).expect(201)).body;
  assert.deepEqual(
    preview.stops.map((s: { key: string }) => s.key),
    reversed,
  );
  assert.equal(preview.plan, undefined);
  await reorder(reversed[0], [initial[0], reversed[1]]).expect(409);
  const oldVersion = plan.version;
  plan = (await reorder(reversed[0], reversed).expect(201)).body.plan;
  assert.equal(plan.reordered, true);
  assert.equal(plan.actualKg, 1000);
  assert.deepEqual(
    plan.stops.map((s: { key: string }) => s.key),
    initial.slice(0, 2).concat(reversed),
  );
  assert.equal(plan.remainingScenario, null);
  await reorder(reversed[0], reversed, oldVersion).expect(409);
  plan = (await reorder(initial[2], initial.slice(2)).expect(201)).body.plan;
  const departurePoint = { ...start, departureAt: day(4) + 'T10:00:00.000Z' };
  const refresh = (version: number) =>
    http
      .post(url + '/roads')
      .set(b.headers)
      .send({ origin: departurePoint, version });
  await http
    .post(url + '/roads')
    .set(c.headers)
    .send({ origin: departurePoint, version: plan.version })
    .expect(404);
  await refresh(plan.version - 1).expect(409);
  const prior = plan;
  plan = (await refresh(plan.version).expect(201)).body;
  assert.deepEqual(plan.inventory, prior.inventory);
  assert.deepEqual(plan.roads, prior.roads);
  assert.deepEqual(plan.ledger, prior.ledger);
  assert.equal(plan.activeReview.offset, 2);
  assert.equal(plan.activeReview.roads.legs.length, 2);
  assert.equal(plan.activeReview.roads.legs[0].payloadKg, 1000);
  assert.equal(plan.activeReview.roads.legs[0].km, null);
  assert.equal(plan.remainingScenario, null);
  await refresh(plan.version).expect(409);
  const proof = async (n: number, expected: number, headers = b.headers, photoId?: string) => {
    const r = await http
      .post(api + '/trips/' + plan.tripId + '/epod')
      .set(headers)
      .send({
        stopSequence: plan.next + 1,
        recipientName: 'Test recipient',
        recipientRole: 'Depot',
        deliveredAtUtc: new Date().toISOString(),
        deliveryStatus: n === 0 ? 'REFUSED' : n === expected ? 'DELIVERED_CLEAN' : 'PARTIAL_DELIVERY',
        deliveredQuantity: n,
        expectedQuantity: expected,
        missingQuantity: expected - n,
        unitLabel: 'piece',
        reservations: n === 0 ? 'Depot closed' : n === expected ? undefined : 'One remains',
        ...(photoId
          ? {
              driverStop: { version: plan.version, key: plan.stops[plan.next].key },
              signature: {
                requestKey: randomUUID(),
                signatureMethod: 'USER_APPROVAL',
                consentStatement: 'I confirm the delivery details.',
              },
            }
          : {}),
        photos: photoId ? [{ documentId: photoId, sortOrder: 0 }] : [],
        geoConsentGiven: false,
      });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return r.body.id;
  };
  await stop(1, 'PARTIAL', await proof(1, 2));
  assert.equal(plan.next, 2);
  await reorder(initial[3]).expect(409);
  assert.equal(plan.attempts.length, 3);
  assert.equal(plan.attempts[2].source, 'MANUAL');
  assert.ok(Date.parse(plan.attempts[2].recordedAt));
  assert.equal(plan.attempts[2].proof, true);
  assert.equal(plan.attempts[2].lines[0].remaining, 1);
  assert.equal(plan.attempts[2].lines[0].missing, 0);
  assert.equal(plan.activeReview, undefined);
  await refresh(plan.version).expect(409);
  assert.equal(plan.actualKg, 700);
  assert.equal(plan.availableKg, 300);
  assert.deepEqual(
    plan.inventory.map((j: { lines: { loaded: number; onboard: number; delivered: number }[] }) =>
      j.lines.map((l) => [l.loaded, l.onboard, l.delivered]),
    ),
    [[[2, 1, 1]], [[2, 2, 0]]],
  );
  const retryAt = day(4) + 'T13:15:00.000Z';
  await http
    .post(url)
    .set(b.headers)
    .send({ action: 'RESCHEDULE', version: plan.version, retryAt: day(5) + 'T13:15:00.000Z', review })
    .expect(409);
  const redirect = { country: 'TR', city: 'Izmit', addressLine: 'Synthetic depot 2', authorized: true };
  await http
    .post(url)
    .set(b.headers)
    .send({ action: 'RESCHEDULE', version: plan.version, retryAt, review, redirect })
    .expect(409);
  await change('RESCHEDULE', { retryAt, review });
  assert.equal(plan.actualKg, 700);
  assert.equal(plan.retryAt, retryAt);
  assert.equal(plan.remainingScenario, null);
  assert.equal(plan.scheduleChanged, true);
  assert.equal(
    (
      await http
        .get(market + '/bookings')
        .set(a.headers)
        .expect(200)
    ).body[0].rescheduledAt,
    retryAt,
  );
  assert.equal(
    (
      await http
        .get(market + '/bookings')
        .set(second.headers)
        .expect(200)
    ).body[0].rescheduledAt,
    undefined,
  );
  await stop(1, 'OK', await proof(1, 1));
  assert.equal(plan.retryAt, undefined);
  await http
    .post(api + '/trips/' + plan.tripId + '/epod')
    .set(b.headers)
    .send({
      stopSequence: 3,
      recipientName: 'Test recipient',
      recipientRole: 'Depot',
      deliveredAtUtc: new Date().toISOString(),
      deliveryStatus: 'DELIVERED_CLEAN',
      deliveredQuantity: 1,
      expectedQuantity: 1,
      unitLabel: 'piece',
      photos: [],
      geoConsentGiven: false,
    })
    .expect(409);
  assert.equal(plan.state, 'RUNNING');
  const own = (
    await http
      .get(market + '/bookings')
      .set(a.headers)
      .expect(200)
  ).body[0];
  assert.equal(own.transportStatus, 'DELIVERED');
  assert.equal(own.handlingHistory.length, 3);
  assert.equal(own.handlingHistory[1].outcome, 'PARTIAL');
  assert.deepEqual(own.handlingHistory[1].remaining, [1]);
  assert.deepEqual(own.handlingHistory[2].remaining, [0]);
  assert.equal(own.handlingHistory[1].missing, undefined);
  assert.ok(!JSON.stringify(own.handlingHistory).includes('Test event'));
  const other = (
    await http
      .get(market + '/bookings')
      .set(second.headers)
      .expect(200)
  ).body[0];
  assert.equal(other.handlingHistory.length, 1);
  assert.equal(other.transportStatus, 'IN_TRANSIT');
  const restricted = (await view().expect(200)).body;
  assert.equal(restricted.tripStatus, 'IN_TRANSIT');
  assert.deepEqual(restricted.epodSummary, []);
  assert.equal(restricted.cmrStatus, 'DRAFT');
  await stop(0, 'REFUSED', await proof(0, 2));
  assert.equal(plan.state, 'RUNNING');
  assert.equal(plan.actualKg, 400);
  assert.equal(plan.interrupted, true);
  const nextDay = day(5) + 'T08:10:00.000Z';
  await http
    .post(url)
    .set(b.headers)
    .send({
      action: 'RESCHEDULE',
      version: plan.version,
      retryAt: nextDay,
      review,
      redirect: { ...redirect, authorized: false },
    })
    .expect(400);
  await change('RESCHEDULE', { retryAt: nextDay, review, redirect });
  assert.equal(plan.actualKg, 400);
  assert.equal(plan.stops[plan.next].site, redirect.city);
  assert.equal(plan.remainingScenario, null);
  await view().expect(404);
  track = (
    await http
      .post(api + '/tracking')
      .set(b.headers)
      .send({ ...link, bookingId: bookingIds[1] })
      .expect(201)
  ).body;
  const publicView = (await view().expect(200)).body;
  assert.equal(publicView.destinationCity, redirect.city);
  assert.equal(publicView.plannedDelivery, nextDay);
  assert.ok(!JSON.stringify(publicView).includes(redirect.addressLine));
  assert.deepEqual(
    (
      await http
        .get(market + '/bookings')
        .set(second.headers)
        .expect(200)
    ).body[0].redirect,
    redirect,
  );
  plan = (await refresh(plan.version).expect(201)).body;
  assert.equal(plan.redirects['D' + bookingIds[1]].addressLine, redirect.addressLine);
  assert.equal(plan.retryAt, nextDay);
  const updatedTrip = await prisma.trip.findUniqueOrThrow({ where: { id: plan.tripId } });
  assert.equal(updatedTrip.plannedDelivery.toISOString(), day(5) + 'T08:20:00.000Z');
  const lastTask = (await driverTasks())[0];
  assert.equal(lastTask.stops[lastTask.next].address, redirect.addressLine);
  const outdatedProof = {
    driverStop: { version: plan.version - 1, key: lastTask.stops[lastTask.next].key },
    stopSequence: plan.next + 1,
    recipientName: 'Test recipient',
    recipientRole: 'Depot',
    deliveredAtUtc: new Date().toISOString(),
    deliveryStatus: 'DELIVERED_CLEAN',
    expectedQuantity: 2,
    deliveredQuantity: 2,
    missingQuantity: 0,
    unitLabel: 'piece',
    photos: [],
    geoConsentGiven: false,
  };
  await http
    .post(api + '/trips/' + plan.tripId + '/epod')
    .set(otherDriver.headers)
    .send(outdatedProof)
    .expect(404);
  await http
    .post(api + '/trips/' + plan.tripId + '/epod')
    .set(assigned.headers)
    .send(outdatedProof)
    .expect(409);
  const photo = {
    category: 'UNLOADING_PHOTO',
    title: 'Test photo',
    containsPersonalData: false,
    originalFileName: 'test.png',
    mimeType: 'image/png',
    links: [{ entityKind: 'TRIP', entityId: plan.tripId, stopSequence: plan.next + 1 }],
  };
  await http
    .post(api + '/documents')
    .set(otherDriver.headers)
    .send(photo)
    .expect(404);
  await http
    .post(api + '/documents')
    .set(assigned.headers)
    .send({ ...photo, category: 'OTHER' })
    .expect(404);
  const created = (
    await http
      .post(api + '/documents')
      .set(assigned.headers)
      .send(photo)
      .expect(201)
  ).body;
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
    'base64',
  );
  await http
    .post(created.uploadPath)
    .set(otherDriver.headers)
    .set('Content-Type', 'image/png')
    .send(png)
    .expect(404);
  await http.post(created.uploadPath).set(assigned.headers).set('Content-Type', 'image/png').send(png).expect(200);
  const evidence = await proof(2, 2, assigned.headers, created.document.id);
  assert.equal((await driverTasks())[0].proof.id, evidence);
  assert.equal(await prisma.electronicSignatureRecord.count({ where: { epodId: evidence } }), 1);
  await sendStop(2, evidence);
  assert.deepEqual(await driverTasks(), []);
  await http.patch(assigned.path).set(b.headers).send({ role: 'VIEWER' }).expect(200);
  await http.get(tasks).set(assigned.headers).expect(403);
  const delivered = (await view().expect(200)).body;
  assert.equal(delivered.tripStatus, 'DELIVERED');
  assert.equal(delivered.epodSummary.length, 1);
  assert.equal(delivered.epodSummary[0].stopSequence, 1);
  assert.equal(delivered.epodSummary[0].reservations, null);
  await http
    .post(api + '/tracking/' + track.link.id + '/revoke')
    .set(b.headers)
    .send({})
    .expect(200);
  await view().expect(404);
  await change('CLOSE');
  assert.equal(plan.state, 'COMPLETED');
  const cost = {
    id: randomUUID(),
    category: 'FUEL',
    quantity: '1',
    unitPrice: '50',
    unit: 'trip',
    description: 'Synthetic fuel',
    currency: 'EUR',
    taxBasis: 'NET',
    transactionOn: day(0),
    source: { label: 'Test', evidence: 'C' },
  };
  await http
    .post(api + '/finance/trips/' + plan.tripId + '/costs')
    .set(b.headers)
    .send(cost)
    .expect(201);
  const list = await http.get(route).set(b.headers).expect(200);
  const result = list.body.find((x: { id: string }) => x.id === plan.id);
  assert.equal(result.ledger.shares[bookingIds[0]], '30.00');
  assert.equal(result.ledger.shares[bookingIds[1]], '20.00');
  assert.equal(result.revenue, '220.00');
  await http
    .post(api + '/finance/trips/' + plan.tripId + '/revenue')
    .set(b.headers)
    .send({
      ...cost,
      id: randomUUID(),
      category: 'FREIGHT',
      externalRef: randomUUID(),
      collection: 'PAID',
      unitPrice: '219',
    })
    .expect(201);
  await http
    .post(url)
    .set(b.headers)
    .send({
      action: 'RECONCILE',
      version: plan.version,
      review: 'Unknown cost',
      directCosts: { [randomUUID()]: bookingIds[1] },
    })
    .expect(409);
  await http
    .post(url)
    .set(b.headers)
    .send({
      action: 'RECONCILE',
      version: plan.version,
      review: 'Unknown booking',
      directCosts: { [cost.id]: randomUUID() },
    })
    .expect(409);
  await change('RECONCILE', { review: 'Synthetic journal reviewed', directCosts: { [cost.id]: bookingIds[1] } });
  assert.equal(plan.ledger.common, '0.00');
  assert.equal(plan.ledger.shares[bookingIds[1]], '50.00');
  assert.equal(plan.ledger.total, '50.00');
  assert.equal(plan.ledger.settled, true);
  assert.equal(plan.ledger.difference, '-1.00');
  assert.equal(plan.ledger.recordedProfit,'169.00');
  assert.equal(result.ledger.recordedProfit,null);
});
