import { setTimeout as delay } from 'node:timers/promises';
import { UnconfiguredMalwareScanner, LocalPrivateStorageProvider } from '../src/storage-provider';
import { UnauthorizedException } from '@nestjs/common';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { PrismaClient } from '@prisma/client';
import JSZip from 'jszip';
import { buildXlsxBuffer } from '../src/data-portability-helpers';
import { DataPortabilityService } from '../src/data-portability';
import { DRIVER_SESSION_COOKIE, DriverPortalService } from '../src/driver-portal';
import { AuditLogs } from '../src/audit-logs';
import { Memberships } from '../src/memberships';
import { OperationsStore } from '../src/operations-store';
import type { Database } from '../src/database';
import type { Config } from '../src/config';
import type { ApiRequest } from '../src/http';
import type { Response } from 'express';

const testDbUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

describe('PR-05 Integration (Driver Portal, SMS Metering, Excel Import, Async ZIP Export)', () => {
  let prisma: PrismaClient;
  let driverPortal: DriverPortalService;
  let portability: DataPortabilityService;
  let portabilityPeer: DataPortabilityService;
  let orgAId: string;
  let orgBId: string;
  let userAId: string;
  let userBId: string;
  let tripAId: string;

  function makeReq(orgId: string, userId: string, role = 'OWNER', cookie?: string): ApiRequest {
    return {
      requestId: randomUUID(),
      headers: cookie ? { cookie } : {},
      scope: { organizationId: orgId, userId, role },
      session: { userId, id: randomUUID() },
      ip: '127.0.0.1',
      socket: { remoteAddress: '127.0.0.1' },
      query: {},
    } as unknown as ApiRequest;
  }

  function makeRes() {
    const cookies: Record<string, string> = {};
    const headers: Record<string, string> = {};
    let sentBody: Buffer | null = null;
    const res = {
      cookie(name: string, value: string) { cookies[name] = value; },
      setHeader(name: string, value: string) { headers[name] = value; },
      send(body: Buffer) { sentBody = body; },
      getCookie(name: string) { return cookies[name]; },
      getHeader(name: string) { return headers[name]; },
      getBody() { return sentBody; },
    };
    return res as unknown as Response & { getCookie: (n: string) => string; getHeader: (n: string) => string; getBody: () => Buffer | null };
  }

  before(async () => {
    assert.ok(testDbUrl, 'TEST_DATABASE_URL required');
    prisma = new PrismaClient({ datasources: { db: { url: testDbUrl } } });
    const db = prisma as unknown as Database;
    const audit = new AuditLogs(db);
    const memberships = new Memberships(db);
    const store = new OperationsStore(db, memberships, audit);
    // Inject explicit test-only SMS SANDBOX configuration; production fail-closed defaults stay untouched.
    const testConfig = {
      documents: { malwareScannerMode: 'UNCONFIGURED' },
      messaging: { sms: { provider: 'SANDBOX' } },
      providerUnitCosts: {},
    } as unknown as Config;
    driverPortal = new DriverPortalService(db, store, audit, testConfig);
    portability = new DataPortabilityService(db, store, audit);
    portabilityPeer = new DataPortabilityService(db, store, audit);

    orgAId = randomUUID();
    orgBId = randomUUID();
    userAId = randomUUID();
    userBId = randomUUID();
    tripAId = randomUUID();

    await prisma.user.createMany({
      data: [
        { id: userAId, email: `pr05-a-${userAId.slice(0, 6)}@example.test`, passwordHash: 'x', firstName: 'Ali', lastName: 'Yilmaz', emailVerifiedAt: new Date() },
        { id: userBId, email: `pr05-b-${userBId.slice(0, 6)}@example.test`, passwordHash: 'x', firstName: 'Veli', lastName: 'Kaya', emailVerifiedAt: new Date() },
      ],
    });
    await prisma.organization.createMany({
      data: [
        { id: orgAId, name: 'PR05 Test Carrier A', currency: 'TRY', timeZone: 'Europe/Istanbul', locale: 'tr' },
        { id: orgBId, name: 'PR05 Test Carrier B', currency: 'TRY', timeZone: 'Europe/Istanbul', locale: 'tr' },
      ],
    });
    await prisma.organizationMembership.createMany({
      data: [
        { organizationId: orgAId, userId: userAId, role: 'OWNER' },
        { organizationId: orgBId, userId: userBId, role: 'OWNER' },
      ],
    });

    const freightId = randomUUID();
    const vehicleId = randomUUID();
    const driverId = randomUUID();
    await prisma.freightListing.create({
      data: {
        id: freightId,
        organizationId: orgAId,
        originCity: 'Istanbul',
        originCountry: 'TR',
        destinationCity: 'Ankara',
        destinationCountry: 'TR',
        cargo: 'Paletli Yük',
        pickupDate: new Date('2026-12-20'),
        weightKg: 12000,
        rateAmount: '45000.00',
        currency: 'TRY',
        status: 'ACTIVE',
      },
    });
    await prisma.vehicle.create({
      data: {
        id: vehicleId,
        organizationId: orgAId,
        plate: `34 PR ${randomUUID().slice(0, 3).toUpperCase()}`,
        plateCountry: 'TR',
        plateKey: `34PR${randomUUID().slice(0, 4).toUpperCase()}`,
        make: 'Mercedes-Benz',
        model: 'Actros 1851',
        type: 'TRACTOR',
        status: 'AVAILABLE',
      },
    });
    await prisma.driver.create({
      data: {
        id: driverId,
        organizationId: orgAId,
        firstName: 'Mehmet',
        lastName: 'Demir',
        licenseClass: 'CE',
        status: 'AVAILABLE',
      },
    });
    await prisma.trip.create({
      data: {
        id: tripAId,
        organizationId: orgAId,
        reference: `SFR-${randomUUID().slice(0, 6).toUpperCase()}`,
        freightId,
        vehicleId,
        driverId,
        snapshot: { originCity: 'Istanbul', originCountry: 'TR', destinationCity: 'Ankara', destinationCountry: 'TR', cargo: 'Paletli Yük', weightKg: 12000, rateAmount: '45000.00' },
        vehiclePlate: '34 PR 100',
        driverName: 'Mehmet Demir',
        plannedPickup: new Date('2026-12-20T08:00:00Z'),
        plannedDelivery: new Date('2026-12-20T18:00:00Z'),
        status: 'IN_TRANSIT',
      },
    });
  });

  after(async () => {
    await prisma.$disconnect();
  });

  it('creates expiring link, logs sandbox SMS metering with null unknown cost, exchanges cookie with NO financial leakage, and revokes', async () => {
    const reqA = makeReq(orgAId, userAId, 'OWNER');
    const created = await driverPortal.createLink(reqA, {
      tripId: tripAId,
      recipientName: 'Mehmet Demir',
      recipientPhone: '+905551234567',
      ttlHours: 12,
      maxExchanges: 1,
      sendSmsSandbox: true,
    });
    assert.ok(created.rawToken.length >= 32);
    assert.ok(created.sms);
    assert.equal(created.sms.provider, 'SANDBOX');
    assert.equal(created.sms.status, 'SANDBOX_QUEUED');

    // Verify SMS metering hook preserved unknown rate as NULL (never zero!)
    const meter = await prisma.serviceMeterEvent.findFirst({
      where: { organizationId: orgAId, category: 'sms' },
    });
    assert.ok(meter);
    assert.equal(meter.rateMinor, null);
    assert.equal(meter.costMinor, null);

    // Exchange token -> HttpOnly session cookie
    const responses = [makeRes(), makeRes()];
    const attempts = await Promise.allSettled(responses.map(r => driverPortal.exchangeToken(created.rawToken, r)));
    const winner = attempts.findIndex(result => result.status === 'fulfilled');
    assert.equal(attempts.filter(result => result.status === 'fulfilled').length, 1);
    const success = attempts[winner];
    assert.ok(success.status === 'fulfilled');
    const state = success.value;
    const res = responses[winner];
    await assert.rejects(driverPortal.exchangeToken(created.rawToken, makeRes()), UnauthorizedException);
    const sessionCookie = res.getCookie(DRIVER_SESSION_COOKIE);
    assert.ok(sessionCookie);
    assert.equal(state.trip.id, tripAId);

    // Verify zero financial leakage in serialized driver state
    const serialized = JSON.stringify(state);
    assert.ok(!serialized.includes('45000'));
    assert.ok(!serialized.includes('rateAmount'));

    // Record arrival + loading complete -> idempotent replay & waiting interval
    const driverReq = makeReq(orgAId, userAId, 'DRIVER', `${DRIVER_SESSION_COOKIE}=${sessionCookie}`);
    const idemKey = randomUUID();
    const ev1 = await driverPortal.recordEvent(driverReq, {
      idempotencyKey: idemKey,
      eventType: 'ARRIVED_PICKUP',
      occurredAtUtc: '2026-12-20T08:00:00Z',
      geoConsentGiven: false,
    });
    const ev1Replay = await driverPortal.recordEvent(driverReq, {
      idempotencyKey: idemKey,
      eventType: 'ARRIVED_PICKUP',
      occurredAtUtc: '2026-12-20T08:00:00Z',
      geoConsentGiven: false,
    });
    assert.equal(ev1.id, ev1Replay.id);

    const ev2 = await driverPortal.recordEvent(driverReq, {
      idempotencyKey: randomUUID(),
      eventType: 'LOADING_COMPLETE',
      occurredAtUtc: '2026-12-20T08:40:00Z',
      geoConsentGiven: false,
    });
    assert.equal(ev2.waitingMinutes, 40);

    await driverPortal.recordEvent(driverReq, {
      idempotencyKey: randomUUID(), eventType: 'ARRIVED_DELIVERY',
      occurredAtUtc: '2026-12-20T13:15:00Z', geoConsentGiven: false,
    });
    const proof = {
      idempotencyKey: randomUUID(), recipientName: 'Pilot Recipient', recipientRole: 'Warehouse',
      deliveredAtUtc: '2026-12-20T13:42:00Z', deliveryStatus: 'DELIVERED_CLEAN' as const,
      photoDocumentIds: [], geoConsentGiven: false,
    };
    const delivered = await driverPortal.recordDeliveryProof(driverReq, proof);
    const replay = await driverPortal.recordDeliveryProof(driverReq, proof);
    assert.equal(replay.deduplicated, true);
    assert.equal(replay.epodId, delivered.epodId);
    const refreshed = await driverPortal.getSessionState(driverReq);
    assert.deepEqual(refreshed.waitingIntervals.map(item => [item.phase, item.durationMinutes]),
      [['PICKUP', 40], ['DELIVERY', 27]]);
    assert.equal(refreshed.totalWaitingMinutes, 67);
    assert.deepEqual(refreshed.events.filter(event => event.eventType === 'DELIVERY_COMPLETE')
      .map(event => event.waitingMinutes), [27]);

    // Revoke link -> subsequent access MUST fail with 401
    await driverPortal.revokeLink(reqA, created.link.id);
    await assert.rejects(() => driverPortal.getSessionState(driverReq));
  });

  it('imports freight once after a clean preview and rejects cross-tenant commit', async t => {
    const owner = makeReq(orgAId, userAId, 'OWNER');
    const row = { originCity: 'Bursa', originCountry: 'TR', destinationCity: 'Berlin', destinationCountry: 'DE',
      cargo: 'Textiles', pickupDate: '2027-01-15', weightKg: 12000, rateAmount: '2200,50', currency: 'EUR' };
    const xlsx = await buildXlsxBuffer('Yukler', Object.keys(row).map(key => ({ key, header: key })),
      [row, row, { ...row, weightKg: -1 }, { ...row, cargo: 'Machine' }]);
    t.mock.method(UnconfiguredMalwareScanner.prototype, 'scan', async () => ({
      scanStatus: 'CLEAN', quarantined: false, detail: 'Synthetic import', scannedAt: new Date(),
    }));
    const preview = await portability.previewImport(owner, { dataset: 'FREIGHT', fileName: 'loads.xlsx',
      base64Content: xlsx.toString('base64'), idempotencyKey: randomUUID() });
    assert.equal(preview.validRows, 2);
    assert.equal(preview.duplicateRows, 1);
    await assert.rejects(() => portability.commitImport(makeReq(orgBId, userBId, 'OWNER'), preview.id), { status: 404 });
    assert.equal((await portability.commitImport(owner, preview.id)).committedRows, 2);
    await portability.commitImport(owner, preview.id);
    const rows = await prisma.freightListing.findMany({ where: { organizationId: orgAId, cargo: { in: ['Textiles', 'Machine'] } } });
    assert.equal(rows.length, 2);
    assert.ok(rows.every(r => r.distanceKm === null && r.rateAmount.toFixed(2) === '2200.50'));
  });

  it('previews Excel import with dedupe/errors, commits explicitly, and builds tenant-isolated async ZIP export', async t => {
    const reqA = makeReq(orgAId, userAId, 'OWNER');
    const reqB = makeReq(orgBId, userBId, 'OWNER');

    const xlsx = await buildXlsxBuffer('Musteriler', [
      { key: 'name', header: 'Unvan' },
      { key: 'taxNumber', header: 'Vergi No' },
      { key: 'city', header: 'Sehir' },
    ], [
      { name: 'Marmara Cari AS', taxNumber: '1112223334', city: 'Kocaeli' },
      { name: 'Marmara Cari AS', taxNumber: '1112223334', city: 'Kocaeli' }, // duplicate
      { name: '', taxNumber: '9999999999', city: 'Bursa' }, // invalid required
    ]);

    await assert.rejects(() => portability.previewImport(reqA, {
      dataset: 'CUSTOMERS', fileName: 'fixture.xlsx', base64Content: xlsx.toString('base64'),
      idempotencyKey: randomUUID(),
    }), { status: 403 });
    t.mock.method(UnconfiguredMalwareScanner.prototype, 'scan', async () => ({
      scanStatus: 'CLEAN', quarantined: false, detail: 'Synthetic import', scannedAt: new Date(),
    }));
    const preview = await portability.previewImport(reqA, {
      dataset: 'CUSTOMERS',
      fileName: 'musteriler.xlsx',
      base64Content: xlsx.toString('base64'),
      idempotencyKey: randomUUID(),
    });
    assert.equal(preview.totalRows, 3);
    assert.equal(preview.validRows, 1);
    assert.equal(preview.duplicateRows, 1);
    assert.equal(preview.errorRows, 2);

    const committed = await portability.commitImport(reqA, preview.id);
    assert.equal(committed.status, 'COMMITTED');
    assert.equal(committed.committedRows, 1);

    const financePreview = await portability.previewImport(reqA, {
      dataset: 'FINANCE',
      fileName: 'gelir-gider.xlsx',
      base64Content: (await portability.getTemplate('FINANCE')).buffer.toString('base64'),
      idempotencyKey: randomUUID(),
    });
    const dispatcher = makeReq(orgAId, userAId, 'DISPATCHER');
    assert.ok((await portability.listImports(dispatcher)).every(job => job.dataset !== 'FINANCE'));
    await assert.rejects(() => portability.getImport(dispatcher, financePreview.id), { status: 404 });
    const ledgerCount = await prisma.financeEntry.count({ where: { organizationId: orgAId } });
    // Template example references unknown trip -> must remain blocked/fail-closed.
    assert.equal(financePreview.validRows, 0);
    assert.equal(financePreview.errorRows, 1);
    assert.equal(financePreview.errors[0]?.code, 'TRIP_NOT_FOUND');
    await assert.rejects(() => portability.commitImport(reqA, financePreview.id), { status: 409 });
    assert.equal(await prisma.financeEntry.count({ where: { organizationId: orgAId } }), ledgerCount);

    // Verified trip mapping for FINANCE import succeeds and preserves RBAC + dedupe.
    const tripA = await prisma.trip.findUniqueOrThrow({ where: { id: tripAId } });
    const validFinanceXlsx = await buildXlsxBuffer('Gelir-Gider', [
      { key: 'type', header: 'Tur' },
      { key: 'category', header: 'Kategori' },
      { key: 'collection', header: 'Tahsilat' },
      { key: 'amount', header: 'Tutar' },
      { key: 'currency', header: 'Para Birimi' },
      { key: 'entryDate', header: 'Tarih' },
      { key: 'description', header: 'Aciklama' },
      { key: 'reference', header: 'Belge No' },
      { key: 'tripReference', header: 'Sefer Referansi' },
    ], [
      { type: 'REVENUE', category: 'FREIGHT_REVENUE', amount: '2000,005', currency: 'TRY', collection: 'UNPAID',
        entryDate: '20.12.2026', description: 'Freight', reference: 'SEC05-REV', tripReference: tripA.reference },
      { type: 'EXPENSE', category: 'FUEL', amount: '10', currency: 'ZZZ',
        entryDate: '20.12.2026', description: 'Bad currency', reference: 'SEC05-BAD', tripReference: tripA.reference },
      { type: 'EXPENSE', category: 'FUEL', amount: '1.250,50', currency: 'TRY', entryDate: '20.12.2026', description: 'Motorin', reference: 'RC01-FTR-1', tripReference: tripA.reference },
      { type: 'EXPENSE', category: 'FUEL', amount: '100,00', currency: 'TRY', entryDate: '20.12.2026', description: 'Bilinmeyen sefer', reference: 'RC01-FTR-2', tripReference: 'SFR-YOK-999' },
      { type: 'EXPENSE', category: 'FUEL', amount: '100,00', currency: 'TRY', entryDate: '20.12.2026', description: 'Eksik sefer', reference: 'RC01-FTR-3', tripReference: '' },
    ]);
    const previewFinance = () => portability.previewImport(reqA, {
      dataset: 'FINANCE',
      fileName: 'gelir-gider-eslesmis.xlsx',
      base64Content: validFinanceXlsx.toString('base64'),
      idempotencyKey: randomUUID(),
    });
    const incomplete = await previewFinance();
    assert.ok(incomplete.errors.some(e => e.code === 'TRIP_INCOMPLETE'));
    const setCompleted = (done: boolean) => prisma.trip.update({
      where: { id: tripAId }, data: { status: done ? 'COMPLETED' : 'IN_TRANSIT' },
    });
    await setCompleted(true);
    const legacy = await previewFinance();
    await prisma.dataImportJob.update({ where: { id: legacy.id },
      data: { previewRows: [{ tripId: tripAId, kind: 'COST', amount: '1.00', category: 'FUEL',
        entryDate: '2026-12-20', description: 'Legacy', currency: 'TRY' }] } });
    await assert.rejects(() => portability.commitImport(reqA, legacy.id), { status: 409 });
    const beforeScans = await previewFinance();
    await prisma.dataImportJob.update({ where: { id: beforeScans.id }, data: { cleanScanAt: null } });
    await assert.rejects(() => portability.commitImport(reqA, beforeScans.id), { status: 409 });
    const mappedFinancePreview = await previewFinance();
    assert.equal(mappedFinancePreview.validRows, 2);
    assert.equal(mappedFinancePreview.errorRows, 3);
    assert.ok(mappedFinancePreview.errors.some(e => e.code === 'INVALID_CURRENCY'));
    assert.ok(mappedFinancePreview.errors.some(e => e.code === 'TRIP_NOT_FOUND'));
    assert.ok(mappedFinancePreview.errors.some(e => e.code === 'TRIP_MATCH_REQUIRED'));

    await setCompleted(false);
    await assert.rejects(() => portability.commitImport(reqA, mappedFinancePreview.id), { status: 409 });
    assert.equal(await prisma.financeEntry.count({ where: { organizationId: orgAId } }), ledgerCount);
    await setCompleted(true);
    const financeCommitted = await portability.commitImport(reqA, mappedFinancePreview.id);
    assert.equal(financeCommitted.status, 'COMMITTED');
    assert.equal(financeCommitted.committedRows, 2);
    const revenue = await prisma.financeEntry.findFirstOrThrow({ where: { organizationId: orgAId, externalRef: 'SEC05-REV' } });
    assert.equal(revenue.category, 'FREIGHT');
    assert.equal(revenue.amount.toString(), '2000.01');
    assert.equal((await previewFinance()).duplicateRows, 2);
    const createdEntry = await prisma.financeEntry.findFirst({
      where: { organizationId: orgAId, externalRef: 'RC01-FTR-1' },
    });
    assert.ok(createdEntry);
    assert.equal(createdEntry.tripId, tripAId);
    assert.equal(createdEntry.kind, 'COST');
    assert.equal(createdEntry.amount.toString(), '1250.5');
    const { entryInput } = await import('@freightos/contracts');
    assert.equal(entryInput.parse(createdEntry.details).unitPrice, '1250.50');

    // TRIPS preview rejects inverted dates and unknown vehicle plates, and commit stays fail-closed.
    const vehicleA = await prisma.vehicle.findFirstOrThrow({ where: { organizationId: orgAId } });
    const tripsXlsx = await buildXlsxBuffer('Seferler', [
      { key: 'reference', header: 'Referans' },
      { key: 'vehiclePlate', header: 'Plaka' },
      { key: 'originCity', header: 'Cikis Sehri' },
      { key: 'destinationCity', header: 'Varis Sehri' },
      { key: 'plannedPickup', header: 'Yukleme Tarihi' },
      { key: 'plannedDelivery', header: 'Teslim Tarihi' },
    ], [
      { reference: 'RC01-SFR-BAD1', vehiclePlate: vehicleA.plate, originCity: 'Istanbul', destinationCity: 'Ankara', plannedPickup: '21.12.2026', plannedDelivery: '20.12.2026' },
      { reference: 'RC01-SFR-BAD2', vehiclePlate: '99 XXX 999', originCity: 'Istanbul', destinationCity: 'Izmir', plannedPickup: '20.12.2026', plannedDelivery: '21.12.2026' },
      { reference: 'RC01-SFR-OK', vehiclePlate: vehicleA.plate, originCity: 'Istanbul', destinationCity: 'Bursa', plannedPickup: '20.12.2026', plannedDelivery: '21.12.2026' },
    ]);
    const tripsPreview = await portability.previewImport(reqA, {
      dataset: 'TRIPS',
      fileName: 'seferler.xlsx',
      base64Content: tripsXlsx.toString('base64'),
      idempotencyKey: randomUUID(),
    });
    assert.equal(tripsPreview.validRows, 1);
    assert.equal(tripsPreview.errorRows, 2);
    assert.ok(tripsPreview.errors.some(e => e.code === 'INVALID_DATE_RANGE'));
    assert.ok(tripsPreview.errors.some(e => e.code === 'VEHICLE_NOT_FOUND'));
    await assert.rejects(() => portability.commitImport(reqA, tripsPreview.id), { status: 409 });

    // Idempotent second commit does not duplicate
    const reCommit = await portability.commitImport(reqA, preview.id);
    assert.equal(reCommit.committedRows, 1);

    // SEC-06 includes only the clean, intact version, even with a legacy quarantine override.
    const store = new LocalPrivateStorageProvider();
    const bytes = Buffer.from('SEC-06 synthetic document');
    const eligible: string[] = [];
    for (const status of ['CLEAN', 'SCAN_UNAVAILABLE', 'TAMPERED'] as const) {
      const key = 'org/' + orgAId + '/' + randomUUID() + '.txt';
      await store.put(key, bytes, 'text/plain');
      t.after(() => store.delete(key));
      const doc = await prisma.document.create({ data: {
        organizationId: orgAId, title: status, status: 'ACTIVE', category: 'WAYBILL',
        createdById: userAId, currentVersionNumber: 1,
      } });
      await prisma.documentVersion.create({ data: {
        organizationId: orgAId, documentId: doc.id, versionNumber: 1, uploadedById: userAId,
        originalFileName: 'fixture.txt', mimeType: 'text/plain', sizeBytes: bytes.length,
        contentHash: status === 'TAMPERED' ? '0'.repeat(64) : createHash('sha256').update(bytes).digest('hex'),
        storageProvider: 'LOCAL_PRIVATE', storageKey: key, quarantined: false,
        scanStatus: status === 'SCAN_UNAVAILABLE' ? status : 'CLEAN',
      } });
      eligible.push(doc.id);
    }
    const failed = await prisma.dataExportJob.create({ data: {
      organizationId: orgAId, requestedById: userAId, status: 'FAILED', includeDocuments: false,
      expiresAt: new Date(Date.now() + 60000),
    } });
    let retried = await portability.retryExportJob(reqA, failed.id);
    for (let i = 0; i < 200 && ['QUEUED', 'PROCESSING'].includes(retried.status); i++) {
      await delay(50);
      retried = await portability.getExport(reqA, failed.id);
    }
    assert.equal(retried.status, 'READY');
    assert.ok(!JSON.stringify(retried.manifest).includes(eligible[0]));
    const reduced = makeRes();
    await portability.downloadExport(reqA, failed.id, reduced);
    assert.ok(!Object.keys((await JSZip.loadAsync(reduced.getBody()!)).files).some(n => n.startsWith('Belgeler/')));

    // Async ZIP export
    const exportJob = await portability.createExportJob(reqA, { includeDocuments: true, ttlHours: 24 });
    let ready = await portability.getExport(reqA, exportJob.id);
    for (let wait = 0; wait < 200 && ['QUEUED', 'PROCESSING'].includes(ready.status); wait++) {
      await delay(50);
      ready = await portability.getExport(reqA, exportJob.id);
    }
    assert.equal(ready.status, 'READY');
    assert.ok(ready.contentHash);
    assert.ok(ready.manifest);

    // Wrong-tenant download MUST fail with 404
    const resB = makeRes();
    await assert.rejects(() => portability.downloadExport(reqB, exportJob.id, resB), { status: 404 });
    assert.equal((await portability.listExports(reqB)).some(row => row.id === exportJob.id), false);
    await assert.rejects(() => portability.getExport(reqB, exportJob.id), { status: 404 });
    await assert.rejects(() => portability.retryExportJob(reqB, exportJob.id), { status: 404 });
    const queued = await prisma.dataExportJob.create({
      data: { organizationId: orgAId, requestedById: userBId, expiresAt: new Date(Date.now() + 60000) },
    });
    await portability.processExportJob(queued.id, orgBId);
    const state = () => prisma.dataExportJob.findUniqueOrThrow({ where: { id: queued.id } });
    assert.equal((await state()).status, 'QUEUED');
    await portability.processExportJob(queued.id, orgAId);
    const blocked = await state();
    assert.equal(blocked.status, 'FAILED');
    assert.equal(blocked.errorDetail, 'EXPORT_ACCESS_REVOKED');
    assert.equal(blocked.storageKey, null);

    await assert.rejects(() => portability.retryExportJob(reqA, exportJob.id), { status: 409 });

    // Owner tenant downloads valid ZIP with all required files
    const resA = makeRes();
    await portability.downloadExport(reqA, exportJob.id, resA);
    const zipBytes = resA.getBody();
    assert.ok(zipBytes);
    await prisma.dataExportJob.update({ where: { id: exportJob.id }, data: { contentHash: '0'.repeat(64) } });
    await assert.rejects(() => portability.downloadExport(reqA, exportJob.id, makeRes()), { status: 403 });
    const zip = await JSZip.loadAsync(zipBytes);
    const names = Object.keys(zip.files);
    assert.ok(names.some(n => n.includes(eligible[0])));
    assert.ok(!names.some(n => n.includes(eligible[1]) || n.includes(eligible[2])));
    for (const expected of [
      'Araclar.xlsx',
      'Suruculer.xlsx',
      'Seferler.xlsx',
      'Musteriler.xlsx',
      'Gelir-Gider.xlsx',
      'CPIE-Hesaplamalari.xlsx',
      'Abonelik-Gecmisi.pdf',
      'manifest.json',
    ]) {
      assert.ok(names.includes(expected), `ZIP missing ${expected}`);
    }
  });

  it('redacts historic and new storage failures without publishing an export', async t => {
    const job = await prisma.dataExportJob.create({
      data: { organizationId: orgAId, requestedById: userAId, expiresAt: new Date(Date.now() + 60000),
        errorDetail: 'fixture private path' },
    });
    const request = makeReq(orgAId, userAId, 'OWNER');
    assert.equal((await portability.getExport(request, job.id)).errorDetail, 'EXPORT_ERROR');
    t.mock.method(LocalPrivateStorageProvider.prototype, 'put', async () => {
      throw new Error('fixture private path');
    });
    await portability.processExportJob(job.id, orgAId, false);
    const row = await prisma.dataExportJob.findUniqueOrThrow({ where: { id: job.id } });
    assert.equal(row.status, 'FAILED');
    assert.equal(row.errorDetail, 'EXPORT_ERROR');
    assert.equal(row.storageKey, null);
    await assert.rejects(() => portability.downloadExport(request, job.id, makeRes()), { status: 404 });
  });

  for (const failedCleanup of [false, true]) {
    it(`claims an export once and handles revoked ZIP cleanup (failure=${failedCleanup})`, async t => {
      const job = await prisma.dataExportJob.create({
        data: { organizationId: orgAId, requestedById: userAId, expiresAt: new Date(Date.now() + 60000) },
      });
      const key = `org/${orgAId}/exports/${job.id}-a1.zip`;
      const where = { userId_organizationId: { userId: userAId, organizationId: orgAId } };
      const storage = new LocalPrivateStorageProvider();
      const remove = storage.delete.bind(storage);
      if (failedCleanup) {
        t.mock.method(LocalPrivateStorageProvider.prototype, 'delete', async () => { throw new Error('fixture'); });
      }
      const put = storage.put.bind(storage);
      const writes = t.mock.method(LocalPrivateStorageProvider.prototype, 'put', async (...args: Parameters<typeof put>) => {
        assert.equal(args[0], key);
        const result = await put(...args);
        await prisma.organizationMembership.update({ where, data: { role: 'VIEWER' } });
        return result;
      });
      try {
        await Promise.all([1, 2].map(() => portability.processExportJob(job.id, orgAId, false)));
        assert.equal(writes.mock.callCount(), 1);
        const row = await prisma.dataExportJob.findUniqueOrThrow({ where: { id: job.id } });
        assert.equal(row.status, 'FAILED');
        assert.equal(row.attempts, 1);
        assert.equal(row.errorDetail, failedCleanup ? 'EXPORT_REVOKED_CLEANUP_REQUIRED' : 'EXPORT_ACCESS_REVOKED');
        assert.equal(row.storageKey, null);
        if (failedCleanup) {
          await assert.rejects(() => portability.downloadExport(makeReq(orgAId, userAId), job.id, makeRes()), { status: 404 });
        } else {
          await assert.rejects(() => storage.get(key), { code: 'ENOENT' });
        }
      } finally {
        writes.mock.restore();
        if (failedCleanup) await remove(key);
        await prisma.organizationMembership.update({ where, data: { role: 'OWNER' } });
      }
    });
  }

  it('guarantees atomic export claiming, READY preservation, stale/failed recovery, single-flight cleanup, and no duplicate audit', async () => {
    const reqA = makeReq(orgAId, userAId, 'OWNER');

    // 1. Concurrent processExportJob calls must claim once, keep READY, and log DATA_EXPORT_READY once.
    const job1 = await portability.createExportJob(reqA, { includeDocuments: false, ttlHours: 24 });
    await Promise.all([
      portability.processExportJob(job1.id, orgAId, false),
      portability.processExportJob(job1.id, orgAId, false),
      portability.processExportJob(job1.id, orgAId, false),
    ]);
    const job1After = await prisma.dataExportJob.findUniqueOrThrow({ where: { id: job1.id } });
    assert.equal(job1After.status, 'READY');
    assert.equal(job1After.attempts, 1);
    const readyAudits1 = await prisma.auditLog.count({
      where: { organizationId: orgAId, action: 'DATA_EXPORT_READY', resourceId: job1.id },
    });
    assert.equal(readyAudits1, 1);

    // 2. Repeated processExportJob and retryExportJob on a READY job preserve READY state.
    await portability.processExportJob(job1.id, orgAId, false);
    const job1Repeat = await prisma.dataExportJob.findUniqueOrThrow({ where: { id: job1.id } });
    assert.equal(job1Repeat.status, 'READY');
    assert.equal(job1Repeat.attempts, 1);
    await assert.rejects(() => portability.retryExportJob(reqA, job1.id), { status: 409 });

    // 3. Active PROCESSING job blocks retry with 409 EXPORT_IN_PROGRESS.
    const job2 = await prisma.dataExportJob.create({
      data: {
        organizationId: orgAId,
        requestedById: userAId,
        status: 'PROCESSING',
        attempts: 1,
        maxAttempts: 3,
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    });
    await assert.rejects(() => portability.retryExportJob(reqA, job2.id), { status: 409 });

    // 4. Stale PROCESSING job (>10m) is safely reclaimed and finalized to READY without losing attempts cap.
    const elevenMinutesAgo = new Date(Date.now() - 11 * 60_000);
    await prisma.$executeRaw`UPDATE "DataExportJob" SET "updatedAt" = ${elevenMinutesAgo} WHERE id = ${job2.id}::uuid`;
    await portability.processExportJob(job2.id, orgAId, false);
    const job2After = await prisma.dataExportJob.findUniqueOrThrow({ where: { id: job2.id } });
    assert.equal(job2After.status, 'READY');
    assert.equal(job2After.attempts, 2);

    // 5. FAILED job recovers cleanly via retryExportJob and single-flight map is empty after completion.
    const job3 = await prisma.dataExportJob.create({
      data: {
        organizationId: orgAId,
        requestedById: userAId,
        status: 'FAILED',
        attempts: 1,
        maxAttempts: 3,
        errorDetail: 'TEMP_STORAGE_ERROR',
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    });
    const retried = await portability.retryExportJob(reqA, job3.id);
    assert.equal(retried.status, 'QUEUED');
    await portability.processExportJob(job3.id, orgAId, false);
    const job3After = await prisma.dataExportJob.findUniqueOrThrow({ where: { id: job3.id } });
    assert.equal(job3After.status, 'READY');
    assert.equal(job3After.attempts, 2);
    assert.match(job3After.storageKey ?? '', /-a2\.zip$/);

    // 6. Multi-instance simulation: two independent DataPortabilityService instances share the DB.
    const secondInstance = portabilityPeer;
    const job4 = await portability.createExportJob(reqA, { includeDocuments: false, ttlHours: 24 });
    await Promise.all([
      portability.processExportJob(job4.id, orgAId, false),
      secondInstance.processExportJob(job4.id, orgAId, false),
    ]);
    const job4After = await prisma.dataExportJob.findUniqueOrThrow({ where: { id: job4.id } });
    assert.equal(job4After.status, 'READY');
    assert.equal(job4After.attempts, 1);
    assert.match(job4After.storageKey ?? '', /-a1\.zip$/);
    const readyAudits4 = await prisma.auditLog.count({
      where: { organizationId: orgAId, action: 'DATA_EXPORT_READY', resourceId: job4.id },
    });
    assert.equal(readyAudits4, 1);
    assert.equal(
      await prisma.serviceMeterEvent.count({ where: { organizationId: orgAId, idempotencyKey: `meter:storage:export:${job4.id}` } }),
      1,
    );

    assert.equal((portability as unknown as { inFlightExports: Map<string, Promise<void>> }).inFlightExports.size, 0);
    assert.equal((secondInstance as unknown as { inFlightExports: Map<string, Promise<void>> }).inFlightExports.size, 0);
  });

  it('fences out late stale worker (cleans up orphan archive) and preserves READY archive on ambiguous commit error', async () => {
    const reqA = makeReq(orgAId, userAId, 'OWNER');

    // Scenario A: Stale Worker A writes -a1.zip, then Worker B reclaims stale PROCESSING (attempts=2) and commits READY (-a2.zip).
    // When Worker A resumes, its fenced updateMany returns 0, -a1.zip is deleted, and DB/metering/audit stay on -a2.zip.
    const jobStale = await portability.createExportJob(reqA, { includeDocuments: false, ttlHours: 24 });
    const workerAStorage = (portability as unknown as {
      storage: { put: (k: string, b: Buffer, c: string) => Promise<void>; delete: (k: string) => Promise<void>; get: (k: string) => Promise<Buffer> };
    }).storage;
    const origPutA = workerAStorage.put.bind(workerAStorage);
    const origDeleteA = workerAStorage.delete.bind(workerAStorage);
    const deletedKeysA: string[] = [];
    let reclaimed = false;
    workerAStorage.delete = async (key: string) => {
      deletedKeysA.push(key);
      return origDeleteA(key);
    };
    workerAStorage.put = async (key: string, buf: Buffer, ct: string) => {
      await origPutA(key, buf, ct);
      if (!reclaimed && key.includes(jobStale.id) && key.endsWith('-a1.zip')) {
        reclaimed = true;
        const staleAt = new Date(Date.now() - 11 * 60_000);
        await prisma.$executeRaw`UPDATE "DataExportJob" SET "updatedAt" = ${staleAt} WHERE id = ${jobStale.id}::uuid`;
        await portabilityPeer.processExportJob(jobStale.id, orgAId, false);
      }
    };
    try {
      await portability.processExportJob(jobStale.id, orgAId, false);
    } finally {
      workerAStorage.put = origPutA;
      workerAStorage.delete = origDeleteA;
    }
    assert.equal(reclaimed, true);
    const jobStaleAfter = await prisma.dataExportJob.findUniqueOrThrow({ where: { id: jobStale.id } });
    assert.equal(jobStaleAfter.status, 'READY');
    assert.equal(jobStaleAfter.attempts, 2);
    assert.match(jobStaleAfter.storageKey ?? '', /-a2\.zip$/);
    assert.ok(deletedKeysA.some(k => k.includes(jobStale.id) && k.endsWith('-a1.zip')), 'stale -a1.zip must be deleted');
    assert.equal(deletedKeysA.some(k => k.endsWith('-a2.zip')), false, 'winning -a2.zip must not be deleted');
    assert.equal(
      await prisma.auditLog.count({ where: { organizationId: orgAId, action: 'DATA_EXPORT_READY', resourceId: jobStale.id } }),
      1,
    );
    assert.equal(
      await prisma.serviceMeterEvent.count({ where: { organizationId: orgAId, idempotencyKey: `meter:storage:export:${jobStale.id}` } }),
      1,
    );
    const winnerKey = jobStaleAfter.storageKey!;
    for (const invalidKey of [winnerKey.replace('-a2.zip', '-a1.zip'), winnerKey.replace(orgAId, orgBId)]) {
      await prisma.dataExportJob.update({ where: { id: jobStale.id }, data: { storageKey: invalidKey } });
      await assert.rejects(() => portability.downloadExport(reqA, jobStale.id, makeRes()), { status: 404 });
    }
    await prisma.dataExportJob.update({ where: { id: jobStale.id }, data: { storageKey: winnerKey } });
    const resWinner = makeRes();
    await portability.downloadExport(reqA, jobStale.id, resWinner);
    assert.ok(resWinner.getBody()?.byteLength);

    // Scenario B: Ambiguous commit error — $transaction commits READY on DB then throws on ack.
    // catch block MUST NOT delete the committed READY archive.
    const jobAmbig = await portability.createExportJob(reqA, { includeDocuments: false, ttlHours: 24 });
    const origTx = prisma.$transaction.bind(prisma);
    const deletedKeysB: string[] = [];
    const origDeleteB = workerAStorage.delete.bind(workerAStorage);
    let injected = false;
    workerAStorage.delete = async (key: string) => {
      deletedKeysB.push(key);
      return origDeleteB(key);
    };
    (prisma as unknown as { $transaction: typeof prisma.$transaction }).$transaction = (async (fn: unknown, opts?: unknown) => {
      const result = await origTx(fn as Parameters<typeof prisma.$transaction>[0], opts as Parameters<typeof prisma.$transaction>[1]);
      if (!injected && result === true) {
        injected = true;
        throw new Error('SIMULATED_ACK_DROP_AFTER_COMMIT');
      }
      return result;
    }) as typeof prisma.$transaction;
    try {
      await portability.processExportJob(jobAmbig.id, orgAId, false);
    } finally {
      (prisma as unknown as { $transaction: typeof prisma.$transaction }).$transaction = origTx;
      workerAStorage.delete = origDeleteB;
    }
    assert.equal(injected, true);
    const jobAmbigAfter = await prisma.dataExportJob.findUniqueOrThrow({ where: { id: jobAmbig.id } });
    assert.equal(jobAmbigAfter.status, 'READY');
    assert.equal(deletedKeysB.some(k => k.includes(jobAmbig.id)), false, 'committed READY archive must NOT be deleted on ack drop');
    const resAmbig = makeRes();
    await portability.downloadExport(reqA, jobAmbig.id, resAmbig);
    assert.ok(resAmbig.getBody()?.byteLength);
    assert.equal((portability as unknown as { inFlightExports: Map<string, Promise<void>> }).inFlightExports.size, 0);
  });

  it('restarts a queued retry on the same instance after an in-flight stale export settles', async () => {
    const reqA = makeReq(orgAId, userAId, 'OWNER');
    const job = await portability.createExportJob(reqA, { includeDocuments: false, ttlHours: 24 });
    // Clear any immediate run race by resetting to fresh QUEUED if not yet started; pause attempt 1 inside storage.put.
    const storage = (portability as unknown as {
      storage: { put: (k: string, b: Buffer, c: string) => Promise<void>; delete: (k: string) => Promise<void> };
    }).storage;
    const origPut = storage.put.bind(storage);
    const origDelete = storage.delete.bind(storage);
    const deletedKeys: string[] = [];
    let attempt1Paused = false;
    let releaseAttempt1!: () => void;
    const attempt1Gate = new Promise<void>(resolve => { releaseAttempt1 = resolve; });
    const attempt1Reached = new Promise<void>(resolve => {
      storage.put = async (key: string, buf: Buffer, ct: string) => {
        await origPut(key, buf, ct);
        if (!attempt1Paused && key.includes(job.id) && key.endsWith('-a1.zip')) {
          attempt1Paused = true;
          resolve();
          await attempt1Gate;
        }
      };
    });
    storage.delete = async (key: string) => {
      deletedKeys.push(key);
      return origDelete(key);
    };

    try {
      const workerPromise = portability.processExportJob(job.id, orgAId, false);
      await attempt1Reached;

      // Mark attempt 1 stale while it is still in-flight on this exact instance, then call retryExportJob.
      const staleAt = new Date(Date.now() - 11 * 60_000);
      await prisma.$executeRaw`UPDATE "DataExportJob" SET "updatedAt" = ${staleAt} WHERE id = ${job.id}::uuid`;
      const retried = await portability.retryExportJob(reqA, job.id);
      assert.equal(retried.status, 'QUEUED');

      // Allow setImmediate inside retryExportJob to run while attempt 1 is still in-flight, queuing pendingExportRetries.
      await new Promise<void>(resolve => setImmediate(() => setImmediate(resolve)));
      assert.equal(
        (portability as unknown as { pendingExportRetries: Map<string, unknown> }).pendingExportRetries.has(job.id),
        true,
        'retry must register in pendingExportRetries while original export is in-flight',
      );

      releaseAttempt1();
      await workerPromise;
    } finally {
      storage.put = origPut;
      storage.delete = origDelete;
    }

    const finalJob = await prisma.dataExportJob.findUniqueOrThrow({ where: { id: job.id } });
    assert.equal(finalJob.status, 'READY');
    assert.equal(finalJob.attempts, 2);
    assert.match(finalJob.storageKey ?? '', /-a2\.zip$/);
    assert.ok(deletedKeys.some(k => k.includes(job.id) && k.endsWith('-a1.zip')), 'fenced-out -a1.zip must be deleted');
    assert.equal(deletedKeys.some(k => k.endsWith('-a2.zip')), false, 'winning -a2.zip must be preserved');
    assert.equal(
      await prisma.auditLog.count({ where: { organizationId: orgAId, action: 'DATA_EXPORT_READY', resourceId: job.id } }),
      1,
    );
    assert.equal(
      await prisma.serviceMeterEvent.count({ where: { organizationId: orgAId, idempotencyKey: `meter:storage:export:${job.id}` } }),
      1,
    );
    assert.equal((portability as unknown as { inFlightExports: Map<string, Promise<void>> }).inFlightExports.size, 0);
    assert.equal((portability as unknown as { pendingExportRetries: Map<string, unknown> }).pendingExportRetries.size, 0);
    const res = makeRes();
    await portability.downloadExport(reqA, job.id, res);
    assert.ok(res.getBody()?.byteLength);
  });
});
