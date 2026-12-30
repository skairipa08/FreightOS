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

test('pilot ilanından eşzamanlı rezervasyona ve özel sefere PostgreSQL akışı', async t => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/freightos_test');
  process.env.WEB_ORIGINS = origin;
  const prisma = new PrismaClient();
  const app = await createApp();
  await app.init();
  t.after(async () => { await app.close(); await prisma.$disconnect(); });
  const http = supertest(app.getHttpServer());
  const password = randomBytes(24).toString('base64url');
  const passwordHash = await hashPassword(password);
  async function account(label: string, activity: 'SHIPPER' | 'CARRIER', enabled = true) {
    const email = randomUUID() + '@example.test';
    const org = await prisma.organization.create({ data: { name: label, activities: [activity], marketplacePilot: enabled,
      memberships: { create: { role: 'OWNER', user: { create: { email, passwordHash, emailVerifiedAt: new Date() } } } } } });
    const login = await http.post(api + '/auth/login').set('Origin', origin).send({ email, password }).expect(200);
    const cookies = login.headers['set-cookie'] as unknown as string[];
    return { id: org.id, headers: { Origin: origin, Cookie: cookies[0].split(';')[0], 'X-Organization-Id': org.id } };
  }
  const a = await account('Gönderici test', 'SHIPPER');
  const b = await account('Taşıyıcı test', 'CARRIER');
  const c = await account('Rakip test', 'CARRIER');
  const blocked = await account('Pilot dışı test', 'CARRIER', false);
  const privateFreight = await http.post(api + '/freight-listings').set(a.headers).send({
    originCountry: 'TR', originCity: 'Bursa', destinationCountry: 'DE', destinationCity: 'Berlin',
    cargo: 'Kurgusal kapalı kayıt', weightKg: 8000, pickupDate: day(4), rateAmount: '1200', currency: 'EUR',
  }).expect(201);
  await http.get(api + '/freight-listings/' + privateFreight.body.id).set(b.headers).expect(404);
  await http.get(api + '/freight-listings/' + privateFreight.body.id).set(c.headers).expect(404);
  await http.get(market + '/listings').set(blocked.headers).expect(403);

  const id = randomUUID();
  const terms = {
    title: 'Kurgusal pilot yükü', originCountry: 'TR', originCity: 'Bursa', destinationCountry: 'DE', destinationCity: 'Berlin',
    pickup: { start: day(4) + 'T07:00:00Z', end: day(4) + 'T09:00:00Z' },
    delivery: { start: day(5) + 'T07:00:00Z', end: day(5) + 'T09:00:00Z' },
    weightKg: 8000, category: 'Palet', description: 'Kurgusal test', mode: 'FTL', vehicleType: 'RIGID',
    price: '1200', currency: 'EUR', taxBasis: 'NET', deadline: day(3) + 'T12:00:00Z', originAddress: 'Kurgusal gizli adres',
    privateNote: 'Yalnızca gönderici notu', contact: 'Kurgusal teslim sorumlusu',
  };
  const bidTerms = { price: '1150', currency: 'EUR', taxBasis: 'NET', vehicleType: 'RIGID',
    pickupAt: day(4) + 'T08:00:00Z', deliveryAt: day(5) + 'T08:00:00Z', validUntil: day(2) + 'T19:00:00Z' };
  const cancelledDraft = randomUUID();
  await http.post(market + '/listings').set(a.headers).send({ id:cancelledDraft, freightId:privateFreight.body.id, terms }).expect(201);
  await http.patch(market + '/listings/' + cancelledDraft + '/status').set(a.headers).send({version:1,status:'CANCELLED'}).expect(200);
  await http.post(market + '/listings').set(a.headers).send({ id, freightId: privateFreight.body.id, terms }).expect(201);
  await http.get(market + '/listings/' + id).set(b.headers).expect(404);
  const publish = (listingId: string) => http.patch(market + '/listings/' + listingId + '/status').set(a.headers)
    .send({ version: 1, status: 'PUBLISHED' }).expect(200);
  await http.patch(market + '/listings/' + id + '/status').set(a.headers).send({version:1,status:'PUBLISHED'}).expect(403);
  await prisma.organization.update({ where: { id: a.id }, data: { businessVerifiedAt: new Date() } });
  await publish(id);
  const shown = await http.get(market + '/listings/' + id).set(b.headers).expect(200);
  assert.equal(shown.body.owner.verified, true);
  assert.equal(shown.body.privateTerms, undefined);
  assert.equal(shown.body.terms.originAddress, undefined);
  const filtered = await http.get(market + '/listings?sort=price&currency=EUR&minPrice=1150&originCountry=TR').set(c.headers).expect(200);
  assert.ok(filtered.body.items.some((row: { id: string }) => row.id === id));
  await http.get(market + '/listings?sort=price').set(c.headers).expect(400);
  const exact = {
    originCity: 'Bursa', destinationCity: 'Berlin', pickupOn: day(4), vehicleType: 'RIGID',
    category: 'Palet', minWeight: '8000', maxWeight: '8000', currency: 'EUR', minPrice: '1200', maxPrice: '1200',
  };
  const matches = async (override: Record<string, string>) => {
    const response = await http.get(market + '/listings').query({ ...exact, ...override }).set(c.headers).expect(200);
    return response.body.items.some((row: { id: string }) => row.id === id);
  };
  assert.equal(await matches({}), true);
  for (const [field, value] of Object.entries({
    originCity: 'Ankara', destinationCity: 'Hamburg', pickupOn: day(5), category: 'Koli', vehicleType: 'TRACTOR',
    minWeight: '8001', maxWeight: '7999', minPrice: '1201', maxPrice: '1199', currency: 'USD',
  })) {
    const range: Record<string, string> = field.endsWith('Weight') ? { minWeight: '1', maxWeight: '9000' }
      : field.endsWith('Price') ? { minPrice: '1', maxPrice: '1500' } : {};
    assert.equal(await matches({ ...range, [field]: value }), false, field);
  }
  await http.patch(market + '/listings/' + id + '/saved').set(b.headers).send({ saved: true }).expect(200);
  const save = await http.get(market + '/listings?view=saved').set(b.headers).expect(200);
  assert.ok(save.body.items.some((row: { id: string }) => row.id === id));

  const quoteVehicle = await http.post(api + '/vehicles').set(b.headers).send({
    plate: 'QUOTE ' + randomUUID().slice(0, 8), plateCountry: 'TR', make: 'Kurgusal', model: 'Rijit', modelYear: null,
    type: 'RIGID', equipment: null, payloadKg: 20000, volumeM3: null, pallets: null, odometerKm: null, status: 'AVAILABLE',
  }).expect(201);
  const quoteId = randomUUID();
  const quote = await http.post(market + '/listings/' + id + '/estimates').set(b.headers).send({
    id: quoteId, listingVersion: 1, vehicleId: quoteVehicle.body.id, currency: 'EUR', date: day(0), loadedKm: '2200', emptyKm: '50',
    driveHours: '30', waitHours: '2', vehicleDays: '3', fuelPrice: '1.45', targetMargin: '0.15',
  }).expect(201);
  assert.equal(quote.body.result.revenue, '1200.00');
  assert.equal(quote.body.result.totalCost, null);
  assert.ok(quote.body.result.lines.some((line: { status: string }) => line.status === 'MISSING'));
  await http.get(market + '/estimates/' + quoteId).set(b.headers).expect(200);
  await http.get(market + '/estimates/' + quoteId).set(a.headers).expect(403);
  await http.get(market + '/estimates/' + quoteId).set(c.headers).expect(404);

  const body = { requestKey: randomUUID(), listingVersion: 1, terms: bidTerms, estimateId: quoteId };
  const submit = (headers: typeof b.headers, input: { requestKey: string; listingVersion: number; terms: typeof bidTerms; estimateId?: string } = body) => http.post(market + '/listings/' + id + '/bids').set(headers).send(input);
  await http.post(market + '/reviews').set(b.headers).send({ rating: 5 }).expect(404);
  await http.post(market + '/listings').set(a.headers).send({ id, freightId: privateFreight.body.id, terms }).expect(201);
  await http.post(market + '/listings').set(a.headers).send({ id: randomUUID(), freightId: privateFreight.body.id, terms }).expect(409);
  await submit(b.headers).expect(403);
  await prisma.organization.updateMany({ where: { id: { in: [a.id,b.id,c.id] } }, data: { businessVerifiedAt: new Date() } });
  const { userId } = await prisma.organizationMembership.findFirstOrThrow({where:{organizationId:b.id}});
  const conflict = {userId,organizationId:a.id};
  await prisma.organizationMembership.create({data:{...conflict,role:'VIEWER'}});
  await submit(b.headers).expect(403);
  await prisma.organizationMembership.delete({where:{userId_organizationId:conflict}});
  const bBid = (await submit(b.headers).expect(201)).body;
  assert.equal((await http.get(market + '/listings/' + id).set(b.headers).expect(200)).body.myBidStatus, 'SUBMITTED');
  assert.equal((await http.get(market + '/listings/' + id).set(c.headers).expect(200)).body.myBidStatus, undefined);
  assert.equal((await http.get(market + '/listings/' + id).set(a.headers).expect(200)).body.myBidStatus, undefined);
  await assert.rejects(prisma.marketBidRevision.updateMany({ where: { bidId: bBid.id }, data: { terms: {} } }), /MARKET_EVIDENCE_IMMUTABLE/);
  await submit(b.headers).expect(201);
  await submit(b.headers, { ...body, requestKey: randomUUID() }).expect(409);
  await submit(c.headers, { ...body, requestKey: randomUUID() }).expect(404);
  const cBid = (await submit(c.headers, { ...body, requestKey: randomUUID(), estimateId: undefined,
    terms: { ...bidTerms, price: '1125' } }).expect(201)).body;
  await http.get(market + '/bids/' + bBid.id).set(c.headers).expect(404);
  await http.get(market + '/bids/' + cBid.id).set(b.headers).expect(404);
  const received = await http.get(market + '/listings/' + id + '/bids').set(a.headers).expect(200);
  assert.equal(received.body.length, 2);
  assert.ok(!received.text.includes(quoteId));
  assert.equal((await http.get(market + '/listings/' + id + '/bids').set(c.headers).expect(200)).body.length, 1);
  const message = { id: randomUUID(), body: 'Kurgusal yükleme teyidi' };
  const messages = market + '/conversations/' + bBid.id + '/messages';
  await http.post(messages).set(c.headers).send(message).expect(404);
  await http.post(messages).set(a.headers).send({ ...message, body: '<b>İçerik</b>' }).expect(400);
  await http.post(messages).set(a.headers).send(message).expect(201);
  await http.post(messages).set(a.headers).send(message).expect(201);
  await http.get(messages).set(c.headers).expect(404);
  const inbox = await http.get(messages).set(b.headers).expect(200);
  assert.equal(inbox.body.length, 1);
  assert.equal(inbox.body[0].body, message.body);
  assert.equal(inbox.body[0].readAt, null);
  const notices = await http.get(market + '/notifications').set(b.headers).expect(200);
  const notification = notices.body.find((row: { kind: string }) => row.kind === 'MESSAGE_RECEIVED');
  assert.ok(notification);
  await http.patch(market + '/notifications/' + notification.id + '/read').set(c.headers).send({ read: true }).expect(404);
  await http.patch(market + '/notifications/' + notification.id + '/read').set(b.headers).send({ read: true }).expect(200);
  await http.patch(market + '/conversations/' + bBid.id + '/read').set(b.headers).send({ read: true }).expect(200);
  assert.ok((await http.get(messages).set(b.headers).expect(200)).body[0].readAt);

  const directId = randomUUID();
  await http.post(market + '/listings').set(a.headers).send({ id: directId, recipientId: b.id, terms }).expect(201);
  await publish(directId);
  await http.patch(market + '/listings/' + directId + '/status').set(a.headers).send({version:1,status:'PAUSED'}).expect(200);
  await publish(directId);
  assert.equal(await prisma.marketNotice.count({where:{resourceId:directId,kind:'REQUEST_RECEIVED'}}),1);
  await http.get(market + '/listings/' + directId).set(c.headers).expect(404);
  const requests = await http.get(market + '/listings?view=requests').set(b.headers).expect(200);
  assert.ok(requests.body.items.some((row: { id: string }) => row.id === directId));
  const directBid = (await http.post(market + '/listings/' + directId + '/bids').set(b.headers).send({
    requestKey: randomUUID(), listingVersion: 1, terms: { ...bidTerms, currency: 'USD' },
  }).expect(201)).body;
  await http.patch(market + '/listings/' + directId).set(a.headers).send({
    version: 1, terms: { ...terms, weightKg: terms.weightKg + 500 },
  }).expect(200);
  const stale = (await http.get(market + '/bids/' + directBid.id).set(a.headers).expect(200)).body;
  assert.equal(stale.status, 'STALE');
  assert.equal(stale.listingVersion, 1);
  assert.equal(stale.revisions[0].terms.currency, 'USD');
  const staleBookingId = randomUUID();
  await http.post(market + '/bids/' + directBid.id + '/select').set(a.headers).send({
    id: staleBookingId, version: 1, listingVersion: 1,
  }).expect(409);
  assert.equal(await prisma.transportBooking.count({ where: { id: staleBookingId } }), 0);

  const expiryShipper = await account('Vade testi g�ndericisi', 'SHIPPER');
  await prisma.organization.update({where:{id:expiryShipper.id},data:{businessVerifiedAt:new Date()}});
  const expiredId = randomUUID();
  await http.post(market + '/listings').set(expiryShipper.headers).send({ id: expiredId, terms }).expect(201);
  await http.patch(market + '/listings/' + expiredId + '/status').set(expiryShipper.headers)
    .send({ version: 1, status: 'PUBLISHED' }).expect(200);
  await prisma.marketplaceListing.update({ where: { id: expiredId }, data: { deadline: new Date(Date.now() - 1000) } });
  await http.post(market + '/listings/' + expiredId + '/bids').set(c.headers).send({
    requestKey: randomUUID(), listingVersion: 1, terms: bidTerms,
  }).expect(404);
  assert.equal(await prisma.freightBid.count({ where: { listingId: expiredId } }), 0);

  const templateId = randomUUID();
  await http.post(market + '/templates').set(a.headers).send({ id: templateId, listingId: directId, name: 'Kurgusal şablon' }).expect(201);
  const draftId = randomUUID();
  const draft = await http.post(market + '/templates/' + templateId + '/drafts').set(a.headers).send({
    id: draftId, pickup: terms.pickup, delivery: terms.delivery, deadline: terms.deadline,
  }).expect(201);
  assert.equal(draft.body.status, 'DRAFT');
  assert.equal(draft.body.direct, false);
  await http.get(market + '/listings/' + draftId).set(b.headers).expect(404);
  const revise = (headers: typeof b.headers, version: number, price: string, listingVersion = 1) =>
    http.post(market + '/bids/' + bBid.id + '/revisions').set(headers).send({
      version, listingVersion, requestKey: randomUUID(), terms: { ...bidTerms, price },
    });
  await http.post(market + '/bids/' + bBid.id + '/revisions').set(b.headers).send({...body,version:1}).expect(409);
  await revise(a.headers, 1, '1000').expect(201);
  const altered = await revise(b.headers, 2, '1080').expect(201);
  assert.deepEqual(altered.body.revisions.map((entry: { terms: { price: string } }) => entry.terms.price), ['1080','1000','1150']);
  const select = (bidId: string, version: number, bookingId: string) =>
    http.post(market + '/bids/' + bidId + '/select').set(a.headers).send({ id: bookingId, version, listingVersion: 1 });
  const bookingId = randomUUID();
  await select(bBid.id, 1, bookingId).expect(409);
  const selected = await Promise.all([select(bBid.id, 3, bookingId), select(cBid.id, 1, randomUUID())]);
  assert.deepEqual(selected.map(row => row.status).sort(), [201,409]);
  const winner = selected[0].status === 201 ? { organization: b, bid: bBid.id, expected: '1080.00' }
    : { organization: c, bid: cBid.id, expected: '1125.00' };
  const other = winner.organization.id === b.id ? c : b;
  const booking = selected.find(row => row.status === 201)!.body;
  await select(winner.bid, booking.bidVersion, booking.id).expect(201);
  const confirm = (headers: typeof b.headers) => http.patch(market + '/bookings/' + booking.id + '/confirm').set(headers)
    .send({ version: booking.bidVersion, confirm: true });
  await confirm(other.headers).expect(404);
  await assert.rejects(prisma.transportBooking.update({ where: { id: booking.id }, data: { snapshot: {} } }), /MARKET_EVIDENCE_IMMUTABLE/);
  await prisma.organization.update({ where: { id: a.id }, data: { businessVerifiedAt: null } });
  await confirm(winner.organization.headers).expect(403);
  await prisma.organization.update({ where: { id: a.id }, data: { businessVerifiedAt: new Date() } });
  const selector = { organizationId: a.id };
  await prisma.organizationMembership.updateMany({ where: selector, data: { role: 'VIEWER' } });
  await confirm(winner.organization.headers).expect(404);
  await prisma.organizationMembership.updateMany({ where: selector, data: { role: 'OWNER' } });
  const { userId: subjectId } = await prisma.organizationMembership.findFirstOrThrow({where:selector});
  const { id: reviewerId } = await prisma.user.create({data:{email:randomUUID()+'@review.test',passwordHash,emailVerifiedAt:new Date()}});
  const review = {organizationId:a.id,subjectId,reviewerId,status:'APPROVED',scope:'Synthetic',
    evidenceRef:'TEST-07',expiresAt:new Date(Date.now()+600000)};
  await prisma.organization.update({where:{id:a.id},data:{activities:['FORWARDER']}});
  await prisma.verificationReview.create({data:{...review,revision:1,level:3}});
  await confirm(winner.organization.headers).expect(403);
  await prisma.verificationReview.create({data:{...review,revision:2,level:4}});
  const accepted = await Promise.all([confirm(winner.organization.headers), confirm(winner.organization.headers)]);
  assert.deepEqual(accepted.map(response => response.status), [200,200]);
  const freightId = accepted[0].body.freightId;
  assert.ok(freightId && accepted[1].body.freightId === freightId);
  assert.equal(await prisma.transportBooking.count({ where: { listingId: id, status: 'CONFIRMED' } }), 1);
  assert.equal(await prisma.financeEntry.count({ where: { organizationId: winner.organization.id } }), 0);
  const loser = await http.get(market + '/bids/' + (winner.bid === bBid.id ? cBid.id : bBid.id)).set(a.headers).expect(200);
  assert.equal(loser.body.status, 'REJECTED');
  await http.get(api + '/freight-listings/' + freightId).set(a.headers).expect(404);
  const asset = await http.post(api + '/vehicles').set(winner.organization.headers).send({
    plate: 'TEST ' + randomUUID().slice(0, 8), plateCountry: 'TR', make: 'Kurgusal', model: 'Kurgusal', modelYear: null,
    type: 'RIGID', equipment: null, payloadKg: 12000, volumeM3: null, pallets: null, odometerKm: null, status: 'AVAILABLE',
  }).expect(201);
  const driver = await http.post(api + '/drivers').set(winner.organization.headers).send({
    firstName: 'Kurgusal', lastName: 'Sürücü', licenseClass: 'CE', licenseExpires: null, status: 'AVAILABLE', workEmail: null, workPhone: null,
  }).expect(201);
  const planned = await http.post(api + '/trips').set(winner.organization.headers).send({
    freightId, vehicleId: asset.body.id, trailerId: null, driverId: driver.body.id, plannedPickup: bidTerms.pickupAt,
    plannedDelivery: bidTerms.deliveryAt, requiredEquipment: null, note: null,
  }).expect(201);
  assert.equal(planned.body.status, 'PLANNED');
  const trip = await prisma.trip.findUniqueOrThrow({ where: { id: planned.body.id } });
  assert.equal((trip.snapshot as { agreedFreight: { amount: string } }).agreedFreight.amount, winner.expected);
  await http.patch(api + '/trips/' + trip.id + '/status').set(other.headers)
    .send({ version: trip.version, status: 'LOADING' }).expect(404);
  await http.patch(api + '/trips/' + trip.id + '/status').set(winner.organization.headers)
    .send({ version: trip.version, status: 'LOADING' }).expect(200);
  const jobs = await http.get(market + '/bookings').set(a.headers).expect(200);
  assert.equal(jobs.body[0].transportStatus, 'LOADING');
  assert.equal(jobs.body[0].freightId, null);
  assert.equal(jobs.body[0].driverName, undefined);
  assert.equal(jobs.body[0].privateTerms.privateNote, null);

  // Reject a pending reservation twice. The offer is withdrawn and the listing is released once.
  const releaseId = randomUUID();
  await http.post(market + '/listings').set(expiryShipper.headers).send({ id: releaseId, terms }).expect(201);
  await http.patch(market + '/listings/' + releaseId + '/status').set(expiryShipper.headers)
    .send({ version: 1, status: 'PUBLISHED' }).expect(200);
  const offer = (await http.post(market + '/listings/' + releaseId + '/bids').set(b.headers)
    .send({ requestKey: randomUUID(), listingVersion: 1, terms: bidTerms }).expect(201)).body;
  const pending = (await http.post(market + '/bids/' + offer.id + '/select').set(expiryShipper.headers)
    .send({ id: randomUUID(), version: 1, listingVersion: 1 }).expect(201)).body;
  const reject = () => http.patch(market + '/bookings/' + pending.id + '/confirm').set(b.headers)
    .send({ version: pending.bidVersion, confirm: false });
  for (const result of await Promise.all([reject(), reject()])) {
    assert.equal(result.status, 200);
    assert.equal(result.body.status, 'REJECTED');
  }
  assert.equal(await prisma.marketBookingEvent.count({ where: { bookingId: pending.id, status: 'REJECTED' } }), 1);
  assert.equal(await prisma.marketNotice.count({ where: { resourceId: pending.id, kind: 'BOOKING_REJECTED' } }), 1);
  assert.equal((await prisma.marketplaceListing.findUniqueOrThrow({ where: { id: releaseId } })).status, 'PUBLISHED');
  assert.equal((await prisma.freightBid.findUniqueOrThrow({ where: { id: offer.id } })).status, 'WITHDRAWN');
  await http.patch(market + '/bookings/' + pending.id + '/confirm').set(b.headers)
    .send({ version: pending.bidVersion, confirm: true }).expect(409);

  // Seed only historical counters to exercise both thresholds without load testing.
  async function bidWindow(target: number) {
    const count = await prisma.marketBidRevision.count({where:{actorId:userId}});
    await prisma.marketBidRevision.createMany({data:Array.from({length:target-count},(_,i)=>({
      bidId:directBid.id, actorId:userId, version:target*100+i, listingVersion:1,
      authorParty:'CARRIER', requestKey:randomUUID(), terms:bidTerms,
    }))});
  }

  await bidWindow(29);
  const last = (await http.post(market + '/bids/' + directBid.id + '/revisions').set(b.headers)
    .send({requestKey:randomUUID(),version:1,listingVersion:2,terms:bidTerms}).expect(201)).body;
  assert.equal(await prisma.securityEvent.count({where:{actorId:userId,kind:'BID_RATE'}}),1);
  await bidWindow(60);
  await http.post(market + '/bids/' + last.id + '/revisions').set(b.headers)
    .send({requestKey:randomUUID(),version:2,listingVersion:2,terms:bidTerms}).expect(429);

  const { actorId } = await prisma.marketListingRevision.findFirstOrThrow({ where: { listingId: id } });
  async function seedWindow(target: number) {
    const count = await prisma.marketListingRevision.count({ where: { actorId } });
    await prisma.marketListingRevision.createMany({ data: Array.from({ length: target - count }, (_, i) =>
      ({ listingId: id, actorId, version: target * 100 + i, terms })) });
  }
  const post = () => http.post(market + '/listings').set(a.headers).send({ id: randomUUID(), terms });
  await seedWindow(14);
  await post().expect(201);
  assert.equal(await prisma.securityEvent.count({ where: { actorId, kind: 'LISTING_RATE' } }), 1);
  await seedWindow(30);
  await post().expect(429);
});
