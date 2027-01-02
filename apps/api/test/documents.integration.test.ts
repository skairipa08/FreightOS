import { categoryQueryVariants, vehicleSchema } from '@freightos/contracts';
import { z } from 'zod';
import { TripLocations } from '../src/trip-location';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { inflateSync } from 'node:zlib';
import supertest from 'supertest';
import {
  cmrDocumentViewSchema,
  customerTrackingCreateResponseSchema,
  customerTrackingPublicViewSchema,
  documentCreateResponseSchema,
  documentDownloadTokenResponseSchema,
  documentExtractionJobViewSchema,
  documentInvoiceViewSchema,
  documentUploadResponseSchema,
  documentViewSchema,
  epodRecordViewSchema,
  estimatedVsActualComparisonSchema,
  matchingEvaluateResponseSchema,
  requirementsEvaluationResultSchema,
  tripSchema,
  waitDisputeCaseViewSchema,
} from '@freightos/contracts';
import { extractPdfText, sha256Hex } from '@freightos/documents';
import { createApp } from '../src/app';
import { hashPassword } from '../src/auth';
import { Database } from '../src/database';
import { UnconfiguredMalwareScanner, LocalPrivateStorageProvider } from '../src/storage-provider';

const origin = 'http://127.0.0.1:3102';
const api = '/api/v1';

test('Sprint 10 · PostgreSQL Digital Documents, Security, CMR/e-CMR, ePOD, Requirements, Reconciliation & Wait Disputes Integration', async t => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/freightos_test');
  const tempStorageRoot = mkdtempSync(join(tmpdir(), 'freightos-docs-int-'));
  process.env.WEB_ORIGINS = origin;
  process.env.DOCUMENT_STORAGE_ROOT = tempStorageRoot;

  const app = await createApp();
  await app.init();
  const db = app.get(Database);
  const storage = app.get(LocalPrivateStorageProvider);
  const scanner = app.get(UnconfiguredMalwareScanner);
  const cleanNextScan = () => t.mock.method(scanner, 'scan', async () => ({
    scanStatus: 'CLEAN', quarantined: false, detail: 'Synthetic rescan', scannedAt: new Date(),
  }), { times: 1 });
  const server = supertest(app.getHttpServer());

  t.after(async () => {
    await app.close();
    rmSync(tempStorageRoot, { recursive: true, force: true });
  });

  const password = 'TestPassword-Sprint10-Only!';
  const passwordHash = await hashPassword(password);
  const suf = randomUUID().slice(0, 8);

  const carrierOwnerEmail = `doc-carrier-owner-${suf}@example.test`;
  const carrierDispatcherEmail = `doc-carrier-disp-${suf}@example.test`;
  const carrierViewerEmail = `doc-carrier-view-${suf}@example.test`;
  const shipperOwnerEmail = `doc-shipper-owner-${suf}@example.test`;
  const rivalOwnerEmail = `doc-rival-owner-${suf}@example.test`;

  const carrier = await db.organization.create({
    data: {
      name: `Boğaziçi Nakliyat ${suf}`,
      country: 'TR',
      city: 'İstanbul',
      activities: ['CARRIER'],
      marketplacePilot: true,
      memberships: {
        create: [
          { role: 'OWNER', user: { create: { email: carrierOwnerEmail, passwordHash, emailVerifiedAt: new Date() } } },
          { role: 'DISPATCHER', user: { create: { email: carrierDispatcherEmail, passwordHash, emailVerifiedAt: new Date() } } },
          { role: 'VIEWER', user: { create: { email: carrierViewerEmail, passwordHash, emailVerifiedAt: new Date() } } },
        ],
      },
    },
  });
  const shipper = await db.organization.create({
    data: {
      name: `Süddeutsche Handel ${suf}`,
      country: 'DE',
      city: 'München',
      activities: ['SHIPPER'],
      marketplacePilot: true,
      memberships: {
        create: { role: 'OWNER', user: { create: { email: shipperOwnerEmail, passwordHash, emailVerifiedAt: new Date() } } },
      },
    },
  });
  const rival = await db.organization.create({
    data: {
      name: `Rival Logistics ${suf}`,
      country: 'PL',
      city: 'Warsaw',
      activities: ['CARRIER'],
      marketplacePilot: true,
      memberships: {
        create: { role: 'OWNER', user: { create: { email: rivalOwnerEmail, passwordHash, emailVerifiedAt: new Date() } } },
      },
    },
  });

  const loginAs = async (email: string, orgId: string) => {
    const res = await server.post(`${api}/auth/login`).set('Origin', origin).send({ email, password }).expect(200);
    const cookie = (res.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
    return { Origin: origin, Cookie: cookie, 'X-Organization-Id': orgId };
  };

  const carrierOwner = await loginAs(carrierOwnerEmail, carrier.id);
  const carrierDispatcher = await loginAs(carrierDispatcherEmail, carrier.id);
  const carrierViewer = await loginAs(carrierViewerEmail, carrier.id);
  const shipperOwner = await loginAs(shipperOwnerEmail, shipper.id);
  const rivalOwner = await loginAs(rivalOwnerEmail, rival.id);

  // Create operational fixtures: tractor, trailer, driver, freight listings, confirmed booking, two trips
  const tractor = await db.vehicle.create({
    data: {
      organizationId: carrier.id,
      plate: `34 DOC ${suf.slice(0, 3).toUpperCase()}`,
      plateKey: `34DOC${suf.slice(0, 3).toUpperCase()}`,
      plateCountry: 'TR',
      make: 'Fictional',
      model: 'F-MAX',
      type: 'TRACTOR',
      payloadKg: 24000,
      status: 'AVAILABLE',
      lastKnownCity: 'İstanbul',
      lastKnownCountry: 'TR',
    },
  });
  const trailer = await db.vehicle.create({
    data: {
      organizationId: carrier.id,
      plate: `34 TRL ${suf.slice(0, 3).toUpperCase()}`,
      plateKey: `34TRL${suf.slice(0, 3).toUpperCase()}`,
      plateCountry: 'TR',
      make: 'Fictional',
      model: 'Curtain',
      type: 'TRAILER',
      equipment: 'Curtainsider',
      payloadKg: 24000,
      volumeM3: 90,
      pallets: 33,
      status: 'AVAILABLE',
      registeredTechnical: { curbKg: 7000, trailerKind: 'CURTAINSIDER' },
    },
  });
  const driver = await db.driver.create({
    data: {
      organizationId: carrier.id,
      firstName: 'Şükrü',
      lastName: `Çağlar ${suf}`,
      licenseClass: 'CE',
      licenseExpires: new Date('2029-01-01'),
      status: 'AVAILABLE',
    },
  });

  const freight1 = await db.freightListing.create({
    data: {
      organizationId: carrier.id,
      originCity: 'İstanbul',
      originCountry: 'TR',
      destinationCity: 'München',
      destinationCountry: 'DE',
      cargo: 'Paletli makine parçaları',
      pickupDate: new Date('2026-12-20'),
      weightKg: 18500,
      distanceKm: 1850,
      rateAmount: '3400.00',
      currency: 'EUR',
    },
  });
  const freight2 = await db.freightListing.create({
    data: {
      organizationId: carrier.id,
      originCity: 'München',
      originCountry: 'DE',
      destinationCity: 'İstanbul',
      destinationCountry: 'TR',
      cargo: 'Endüstriyel ekipman',
      pickupDate: new Date('2026-12-26'),
      weightKg: 14000,
      distanceKm: 1850,
      rateAmount: '2900.00',
      currency: 'EUR',
    },
  });

  const marketListingId = randomUUID();
  const bidId = randomUUID();
  await db.marketplaceListing.create({
    data: {
      id: marketListingId,
      organizationId: shipper.id,
      status: 'BOOKED',
      version: 1,
      title: 'İstanbul -> München Export',
      originCountry: 'TR',
      originCity: 'İstanbul',
      destinationCountry: 'DE',
      destinationCity: 'München',
      pickupStart: new Date('2026-12-20T08:00:00Z'),
      deadline: new Date('2026-12-19T18:00:00Z'),
      weightKg: 18500,
      category: 'Industrial',
      mode: 'FTL',
      vehicleType: 'TRACTOR',
      trailerKind: 'CURTAINSIDER',
      currency: 'EUR',
      price: '3400.00',
      terms: {
        title: 'İstanbul -> München Export',
        originCountry: 'TR',
        originCity: 'İstanbul',
        destinationCountry: 'DE',
        destinationCity: 'München',
        pickup: { start: '2026-12-20T08:00:00.000Z', end: '2026-12-20T12:00:00.000Z' },
        delivery: { start: '2026-12-23T08:00:00.000Z', end: '2026-12-23T18:00:00.000Z' },
        category: 'Industrial',
        description: 'Export cargo',
        weightKg: 18500,
        volumeM3: 70,
        pallets: 26,
        vehicleType: 'TRACTOR',
        trailerKind: 'CURTAINSIDER',
        mode: 'FTL',
        temperatureC: null,
        adr: false,
        equipment: 'Curtainsider',
        price: '3400.00',
        currency: 'EUR',
        taxBasis: 'NET',
        paymentDays: 30,
        deadline: '2026-12-19T18:00:00.000Z',
        conditions: 'No transshipment',
        originAddress: 'İkitelli OSB No:12',
        destinationAddress: 'Großmarktstraße 7',
        contact: null,
        privateNote: null,
      },
      publishedAt: new Date('2026-12-14T08:00:00Z'),
      revisions: {
        create: {
          version: 1,
          actorId: randomUUID(),
          terms: { title: 'İstanbul -> München Export', price: '3400.00', currency: 'EUR' },
        },
      },
    },
  });
  await db.freightBid.create({
    data: {
      id: bidId,
      listingId: marketListingId,
      carrierId: carrier.id,
      status: 'ACCEPTED',
      version: 1,
      listingVersion: 1,
      authorParty: 'CARRIER',
      validUntil: new Date('2026-12-20T08:00:00Z'),
      terms: {
        amount: '3400.00',
        currency: 'EUR',
        pickupAt: '2026-12-20T08:00:00.000Z',
        deliveryAt: '2026-12-23T18:00:00.000Z',
        vehicleType: 'TRACTOR',
        trailerKind: 'CURTAINSIDER',
        note: null,
      },
      revisions: {
        create: {
          version: 1,
          listingVersion: 1,
          actorId: randomUUID(),
          authorParty: 'CARRIER',
          requestKey: randomUUID(),
          terms: { amount: '3400.00', currency: 'EUR' },
        },
      },
    },
  });
  const booking = await db.transportBooking.create({
    data: {
      id: randomUUID(),
      listingId: marketListingId,
      bidId,
      carrierId: carrier.id,
      bidVersion: 1,
      listingVersion: 1,
      status: 'CONFIRMED',
      expiresAt: new Date('2026-12-20T08:00:00Z'),
      selectedBy: randomUUID(),
      confirmedBy: randomUUID(),
      confirmedAt: new Date('2026-12-14T12:00:00Z'),
      freightId: freight1.id,
      snapshot: {
        terms: {
          price: '3400.00',
          currency: 'EUR',
          taxBasis: 'NET',
          pickupAt: '2026-12-20T08:00:00.000Z',
          deliveryAt: '2026-12-23T18:00:00.000Z',
          validUntil: '2026-12-19T18:00:00.000Z',
          vehicleType: 'TRACTOR',
          trailerKind: 'CURTAINSIDER',
          paymentDays: 30,
          conditions: null,
          note: null,
        },
      },
    },
  });

  // Create Trip 1 (PLANNED initially) & Trip 2 (COMPLETED for multi-trip invoice posting)
  const trip1Res = await server.post(`${api}/trips`).set(carrierOwner).send({
    freightId: freight1.id,
    vehicleId: tractor.id,
    trailerId: trailer.id,
    driverId: driver.id,
    plannedPickup: '2026-12-20T08:00:00.000Z',
    plannedDelivery: '2026-12-23T18:00:00.000Z',
    requiredEquipment: 'Curtainsider',
    note: null,
    status: 'PLANNED',
  }).expect(201);
  const trip1 = tripSchema.parse(trip1Res.body);

  const trip2Res = await server.post(`${api}/trips`).set(carrierOwner).send({
    freightId: freight2.id,
    vehicleId: tractor.id,
    trailerId: trailer.id,
    driverId: driver.id,
    plannedPickup: '2026-12-26T08:00:00.000Z',
    plannedDelivery: '2026-12-29T18:00:00.000Z',
    requiredEquipment: 'Curtainsider',
    note: null,
    status: 'PLANNED',
  }).expect(201);
  let trip2 = tripSchema.parse(trip2Res.body);
  for (const st of ['LOADING', 'IN_TRANSIT', 'DELIVERED', 'COMPLETED'] as const) {
    trip2 = tripSchema.parse((await server.patch(`${api}/trips/${trip2.id}/status`).set(carrierOwner).send({ status: st, version: trip2.version }).expect(200)).body);
  }

  // -------------------------------------------------------------------------
  // 1. 2-Step Upload, Magic Bytes, Size Limit, Quarantine, Tokenized Download,
  //    Immutability, Tenant Isolation & Immediate Share Revocation
  // -------------------------------------------------------------------------
  await t.test('2-step upload, magic-bytes, quarantine enforcement, download tokens, tampering check, and share revocation', async () => {
    const createMeta = await server.post(`${api}/documents`).set(carrierOwner).send({
      category: 'WAYBILL',
      title: 'İrsaliye Belgesi TR-DE',
      documentNumber: 'IRS-2026-001',
      containsPersonalData: false,
      originalFileName: '../../evil-path/irsaliye.pdf',
      mimeType: 'application/pdf',
      links: [{ entityKind: 'TRIP', entityId: trip1.id }],
    }).expect(201);
    const created = documentCreateResponseSchema.parse(createMeta.body);
    assert.equal(created.document.status, 'PENDING_UPLOAD');
    assert.equal(created.document.verificationStatus, 'UNVERIFIED');
    assert.equal(created.version.quarantined, true);

    // Unsupported media type rejected (415)
    await server.post(`${api}${created.uploadPath.replace('/api/v1', '')}`)
      .set(carrierOwner)
      .set('Content-Type', 'application/xml')
      .send('<xml/>')
      .expect(415);

    // Magic-byte mismatch rejected (400)
    await server.post(`${api}${created.uploadPath.replace('/api/v1', '')}`)
      .set(carrierOwner)
      .set('Content-Type', 'application/pdf')
      .send(Buffer.from([0x4d, 0x5a, 0x90, 0x00]))
      .expect(400);

    // Oversized > 10MB rejected (413)
    const over10Mb = Buffer.alloc(10 * 1024 * 1024 + 10);
    over10Mb.write('%PDF-1.4\n', 0, 'ascii');
    await server.post(`${api}${created.uploadPath.replace('/api/v1', '')}`)
      .set(carrierOwner)
      .set('Content-Type', 'application/pdf')
      .send(over10Mb)
      .expect(413);

    // Valid PDF upload succeeds, stays QUARANTINED (SCAN_UNAVAILABLE), NEVER auto-VERIFIED
    const pdfPayload = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\nWaybill IRS-2026-001\n%%EOF\n', 'utf8');
    const uploadedRes = await server.post(`${api}${created.uploadPath.replace('/api/v1', '')}`)
      .set(carrierOwner)
      .set('Content-Type', 'application/pdf')
      .send(pdfPayload)
      .expect(200);
    const uploaded = documentUploadResponseSchema.parse(uploadedRes.body);
    assert.equal(uploaded.document.status, 'ACTIVE');
    assert.equal(uploaded.document.verificationStatus, 'UNVERIFIED');
    assert.equal(uploaded.version.scanStatus, 'SCAN_UNAVAILABLE');
    assert.equal(uploaded.version.quarantined, true);
    assert.equal(uploaded.version.contentHash, sha256Hex(pdfPayload));

    // Quarantined file MUST NOT be served via download token (403)
    await server.post(`${api}/documents/${uploaded.document.id}/download-token`)
      .set(carrierOwner)
      .send({})
      .expect(403);

    // DISPATCHER cannot release quarantine (403)
    await server.post(`${api}/documents/${uploaded.document.id}/versions/${uploaded.version.id}/quarantine-release`)
      .set(carrierDispatcher)
      .send({ acknowledgeUnscannedRisk: true, reason: 'Dispatcher attempt' })
      .expect(403);

    // Even the owner must wait for a successful scan.
    await server.post(`${api}/documents/${uploaded.document.id}/versions/${uploaded.version.id}/quarantine-release`)
      .set(carrierOwner).send({ acknowledgeUnscannedRisk: true, reason: 'Scanner unavailable' }).expect(403);
    cleanNextScan();
    const releasedRes = await server.post(`${api}/documents/${uploaded.document.id}/versions/${uploaded.version.id}/quarantine-release`)
      .set(carrierOwner)
      .send({ acknowledgeUnscannedRisk: true, reason: 'Approved internal PDF waybill' })
      .expect(200);
    assert.equal(releasedRes.body.quarantined, false);
    assert.equal(releasedRes.body.scanStatus, 'CLEAN');

    // Cross-tenant IDOR blocked with 404
    await server.get(`${api}/documents/${uploaded.document.id}`).set(rivalOwner).expect(404);
    await server.post(`${api}/documents/${uploaded.document.id}/download-token`).set(rivalOwner).send({}).expect(404);

    // Share with shipper via bookingId -> shipper can get download token; revoking takes effect immediately!
    const shareRes = await server.post(`${api}/documents/${uploaded.document.id}/shares`)
      .set(carrierDispatcher)
      .send({ bookingId: booking.id, allowDownload: true })
      .expect(201);
    const shareId = shareRes.body.id as string;

    const shipperDoc = await server.get(`${api}/documents/${uploaded.document.id}`).set(shipperOwner).expect(200);
    assert.equal(documentViewSchema.parse(shipperDoc.body).id, uploaded.document.id);

    const tokenRes = await server.post(`${api}/documents/${uploaded.document.id}/download-token`)
      .set(shipperOwner)
      .send({})
      .expect(201);
    const tok = documentDownloadTokenResponseSchema.parse(tokenRes.body);

    // Revoke share immediately -> download token issued via that share is immediately blocked!
    await server.post(`${api}/documents/${uploaded.document.id}/shares/${shareId}/revoke`)
      .set(carrierDispatcher)
      .send({})
      .expect(200);
    await server.get(`${api}/documents/${uploaded.document.id}`).set(shipperOwner).expect(404);
    await server.get(`${api}/documents/download/${tok.token}`)
      .set({ Cookie: shipperOwner.Cookie })
      .expect(403);

    const expiredToken = documentDownloadTokenResponseSchema.parse(
      (await server.post(`${api}/documents/${uploaded.document.id}/download-token`).set(carrierOwner).send({}).expect(201)).body,
    );
    await db.documentDownloadToken.updateMany({ where: { documentId: uploaded.document.id },
      data: { expiresAt: new Date(Date.now() - 1000) } });
    await server.get(`${api}/documents/download/${expiredToken.token}`).set({ Cookie: carrierOwner.Cookie }).expect(403);

    // Owner gets download token and downloads with strict headers; 2nd use blocked (single-use)
    const ownerTok = documentDownloadTokenResponseSchema.parse(
      (await server.post(`${api}/documents/${uploaded.document.id}/download-token`).set(carrierOwner).send({}).expect(201)).body,
    );
    const dl = await server.get(`${api}/documents/download/${ownerTok.token}`)
      .set({ Cookie: carrierOwner.Cookie })
      .expect(200);
    assert.match(dl.headers['content-disposition'], /^attachment;/);
    assert.equal(dl.headers['x-content-type-options'], 'nosniff');
    assert.equal(dl.headers['cache-control'], 'no-store');
    assert.equal(Buffer.compare(dl.body as Buffer, pdfPayload), 0);

    await server.get(`${api}/documents/download/${ownerTok.token}`)
      .set({ Cookie: carrierOwner.Cookie })
      .expect(403);

    // Immutable v2 upload does NOT mutate v1 hash, and SHA-256 tamper detection catches disk tampering
    const v2Meta = documentCreateResponseSchema.parse(
      (await server.post(`${api}/documents/${uploaded.document.id}/versions`).set(carrierOwner).send({
        originalFileName: 'irsaliye-v2.txt',
        mimeType: 'text/plain',
      }).expect(201)).body,
    );
    const v2Bytes = Buffer.from('Waybill v2 signed text', 'utf8');
    const v2Up = documentUploadResponseSchema.parse(
      (await server.post(`${api}${v2Meta.uploadPath.replace('/api/v1', '')}`)
        .set(carrierOwner)
        .set('Content-Type', 'text/plain')
        .send(v2Bytes)
        .expect(200)).body,
    );
    assert.equal(v2Up.version.versionNumber, 2);
    cleanNextScan();
    await server.post(`${api}/documents/${uploaded.document.id}/versions/${v2Up.version.id}/quarantine-release`)
      .set(carrierOwner)
      .send({ acknowledgeUnscannedRisk: true, reason: 'Release v2' })
      .expect(200);

    // Tamper stored file on disk and verify download catches SHA-256 mismatch
    const v2Row = await db.documentVersion.findUniqueOrThrow({ where: { id: v2Up.version.id } });
    const tamperTok = documentDownloadTokenResponseSchema.parse(
      (await server.post(`${api}/documents/${uploaded.document.id}/download-token`).set(carrierOwner).send({ versionId: v2Up.version.id }).expect(201)).body,
    );
    const fullDiskPath = join(tempStorageRoot, v2Row.storageKey);
    writeFileSync(fullDiskPath, Buffer.from('TAMPERED BYTES', 'utf8'));
    const tamperRes = await server.get(`${api}/documents/download/${tamperTok.token}`)
      .set({ Cookie: carrierOwner.Cookie })
      .expect(409);
    assert.equal(tamperRes.body.code, 'FILE_INTEGRITY_MISMATCH');
    // Restore clean bytes
    await storage.put(v2Row.storageKey, v2Bytes, 'text/plain');
  });

  // -------------------------------------------------------------------------
  // 2. CMR / e-CMR: Snapshot from Trip, Sign, Amend (no carried sigs), Unicode PDF, VIEWER Redaction
  // -------------------------------------------------------------------------
  await t.test('CMR from-trip snapshot, counterparty signing, amendment signature isolation, Unicode PDF & VIEWER redaction', async () => {
    const cmrRes = await server.post(`${api}/cmr/from-trip/${trip1.id}`)
      .set(carrierDispatcher)
      .send({ locale: 'tr', bookingId: booking.id, art5ProcedureAgreed: true })
      .expect(201);
    let cmr = cmrDocumentViewSchema.parse(cmrRes.body);
    assert.equal(cmr.status, 'DRAFT');
    assert.equal(cmr.legalValidityStatus, 'DRAFT_NOT_VALID');

    // Draft cannot be signed (409)
    await server.post(`${api}/cmr/${cmr.id}/sign`).set(carrierDispatcher).send({
      requestKey: randomUUID(),
      version: cmr.version,
      signerPartyRole: 'CARRIER',
      signerName: 'Şükrü Çağlar',
      signerAuthority: 'Carrier Dispatcher',
      signatureMethod: 'USER_APPROVAL',
      consentStatement: 'Taşıyıcı teslim alma onayı veriyorum.',
    }).expect(409);

    // Mutate listing rate after CMR creation -> CMR snapshot remains unchanged
    await db.freightListing.update({
      where: { id: freight1.id },
      data: { rateAmount: '9999.00' },
    });

    // Issue CMR
    cmr = cmrDocumentViewSchema.parse(
      (await server.post(`${api}/cmr/${cmr.id}/issue`).set(carrierDispatcher).send({ version: cmr.version }).expect(200)).body,
    );
    assert.equal(cmr.status, 'ISSUED');
    assert.equal(cmr.revisions![0].particulars.agreedFreightAmount, '3400.00');

    // VIEWER cannot sign (403)
    await server.post(`${api}/cmr/${cmr.id}/sign`).set(carrierViewer).send({
      requestKey: randomUUID(),
      version: cmr.version,
      signerPartyRole: 'CARRIER',
      signerName: 'Viewer',
      signerAuthority: 'Viewer',
      signatureMethod: 'USER_APPROVAL',
      consentStatement: 'Viewer signature attempt.',
    }).expect(403);

    // Carrier signs as CARRIER (USER_APPROVAL)
    cmr = cmrDocumentViewSchema.parse(
      (await server.post(`${api}/cmr/${cmr.id}/sign`).set(carrierDispatcher).send({
        requestKey: randomUUID(),
        version: cmr.version,
        signerPartyRole: 'CARRIER',
        signerName: 'Şükrü Çağlar',
        signerAuthority: 'Operations Dispatcher',
        signatureMethod: 'USER_APPROVAL',
        consentStatement: 'Yük teslim alındı ve CMR şartları onaylandı.',
      }).expect(200)).body,
    );
    assert.equal(cmr.status, 'PARTIALLY_SIGNED');

    // Confirmed booking shipper signs as CONSIGNOR (cannot sign as CARRIER -> 403)
    await server.post(`${api}/cmr/${cmr.id}/sign`).set(shipperOwner).send({
      requestKey: randomUUID(),
      version: cmr.version,
      signerPartyRole: 'CARRIER',
      signerName: 'Fake Carrier',
      signerAuthority: 'Shipper',
      signatureMethod: 'USER_APPROVAL',
      consentStatement: 'Trying wrong party role.',
    }).expect(403);

    cmr = cmrDocumentViewSchema.parse(
      (await server.post(`${api}/cmr/${cmr.id}/sign`).set(shipperOwner).send({
        requestKey: randomUUID(),
        version: cmr.version,
        signerPartyRole: 'CONSIGNOR',
        signerName: 'Hans Mühlbauer',
        signerAuthority: 'Export Manager',
        signatureMethod: 'USER_APPROVAL',
        consentStatement: 'Gönderici olarak CMR verilerini onaylıyorum.',
      }).expect(200)).body,
    );
    assert.equal(cmr.status, 'SIGNED');
    // USER_APPROVAL is NEVER legally valid e-CMR without qualified TSP
    assert.equal(cmr.legalValidityStatus, 'NOT_LEGALLY_VALID_ECMR_UNQUALIFIED_SIGNATURE');

    // VIEWER sees redacted commercial amounts in GET /cmr/:id and PDF
    const viewerCmr = cmrDocumentViewSchema.parse(
      (await server.get(`${api}/cmr/${cmr.id}`).set(carrierViewer).expect(200)).body,
    );
    assert.equal(viewerCmr.revisions![0].particulars.agreedFreightAmount, null);
    assert.equal(viewerCmr.revisions![0].particulars.carrierChargesAndTerms, '[REDACTED]');

    const viewerPdfRes = await server.get(`${api}/cmr/${cmr.id}/pdf`).set(carrierViewer).expect(200);
    const viewerPdfText = extractPdfText(viewerPdfRes.body as Buffer, c => new Uint8Array(inflateSync(c))).rawText;
    assert.ok(viewerPdfText.includes('[REDACTED]'));
    assert.ok(!viewerPdfText.includes('3400.00'));
    assert.ok(viewerPdfText.includes('Şükrü Çağlar'));

    const ownerPdfRes = await server.get(`${api}/cmr/${cmr.id}/pdf`).set(carrierOwner).expect(200);
    const ownerPdfText = extractPdfText(ownerPdfRes.body as Buffer, c => new Uint8Array(inflateSync(c))).rawText;
    assert.ok(ownerPdfText.includes('3400.00'));

    // Amend creates Revision #2 (AMENDED) and carries 0 signatures forward!
    const amended = cmrDocumentViewSchema.parse(
      (await server.patch(`${api}/cmr/${cmr.id}`).set(carrierDispatcher).send({
        requestKey: randomUUID(),
        version: cmr.version,
        amendmentReason: 'Brüt ağırlık tartım güncellemesi',
        particulars: {
          ...cmr.revisions![0].particulars,
          grossWeightKg: 19100,
        },
      }).expect(200)).body,
    );
    assert.equal(amended.status, 'AMENDED');
    assert.equal(amended.currentRevision, 2);
    assert.equal(amended.revisions!.length, 2);
    assert.equal(amended.revisions![0].signatures!.length, 2);
    assert.equal(amended.revisions![1].signatures!.length, 0);
  });

  // -------------------------------------------------------------------------
  await t.test('SEC-08 driver scope, replica replay, anomalous samples and stop', async () => {
    const path = api + '/trips/' + trip1.id + '/location';
    const previous = process.env.PILOT_DRIVER_LINKS;
    const user = await db.user.findUniqueOrThrow({ where: { email: carrierDispatcherEmail } });
    const key = [carrier.id, trip1.id, tractor.id, driver.id].join(':');
    const replica = new TripLocations();
    const session = randomUUID();
    const now = Date.now();
    const fix = { lat: 41, lng: 29, accuracy: 12, recordedAt: new Date(now - 2000).toISOString() };
    const send = (sample: typeof fix | null) => server.post(path).set(carrierDispatcher).send({ session, fix: sample });
    await send(fix).expect(404);
    await db.trip.update({ where: { id: trip1.id }, data: { status: 'IN_TRANSIT' } });
    try {
      process.env.PILOT_DRIVER_LINKS = [carrier.id, driver.id, user.id].join(':');
      await server.get(path).set(rivalOwner).expect(404);
      await server.post(path).set(carrierOwner).send({session,fix}).expect(403);
      await send({...fix,lat:91}).expect(400);
      for (const delta of [-91000, 60000]) await send({...fix,recordedAt:new Date(now + delta).toISOString()}).expect(409);
      const pair = await Promise.all([send(fix), send(fix)]);
      assert.deepEqual(pair.map(r => r.status).sort(), [200,409]);
      const { receivedAt, ...observed } = (await server.get(path).set(carrierOwner).expect(200)).body.fix;
      assert.deepEqual(observed, fix);
      assert.ok(Date.parse(receivedAt) >= now && Date.parse(receivedAt) <= Date.now());
      await server.post(path).set(carrierDispatcher).send({ session, fix: { ...fix, receivedAt } }).expect(400);
      await assert.rejects(replica.ingest(db, trip1.id, key, user.id, {session,fix}), /STALE_GPS/);
      await send({...fix,lat:42,recordedAt:new Date(now).toISOString()}).expect(409);
      await send({...fix,lng:31,recordedAt:new Date(now).toISOString()}).expect(409);
      await replica.ingest(db, trip1.id, key, user.id, {session,fix:null});
      await replica.ingest(db, trip1.id, key, user.id, {session:randomUUID(),fix:null});
      assert.equal((await server.get(path).set(carrierOwner).expect(200)).body.fix,null);
      await send(fix).expect(409);
      await send({...fix,recordedAt:new Date(Date.now()+500).toISOString()}).expect(409);
      assert.equal((await db.trip.findUniqueOrThrow({where:{id:trip1.id}})).status,'IN_TRANSIT');
    } finally {
      if (previous === undefined) delete process.env.PILOT_DRIVER_LINKS;
      else process.env.PILOT_DRIVER_LINKS = previous;
      await db.trip.update({ where: { id: trip1.id }, data: { status: 'PLANNED' } });
    }
  });

  // 3. ePOD: Partial Delivery, Refusal, Consented GPS, Photos, No Trip Auto-Complete
  //    & Customer Tracking Link Redaction + Revocation
  // -------------------------------------------------------------------------
  await t.test('ePOD partial delivery & refusal, GPS consent guard, no Trip auto-complete, and redacted customer tracking', async () => {
    // Reject unconsented GPS
    await server.post(`${api}/trips/${trip1.id}/epod`).set(carrierDispatcher).send({
      stopSequence: 1,
      deliveryStatus: 'DELIVERED_CLEAN',
      recipientName: 'Klaus Weber',
      recipientRole: 'Receiver',
      deliveredAtUtc: '2026-12-23T15:00:00.000Z',
      geoConsentGiven: false,
      geoLat: 48.1351,
      geoLng: 11.582,
      photos: [],
    }).expect(409);

    // Partial delivery with consented GPS
    const epod1 = epodRecordViewSchema.parse(
      (await server.post(`${api}/trips/${trip1.id}/epod`).set(carrierDispatcher).send({
        stopSequence: 1,
        deliveryStatus: 'PARTIAL_DELIVERY',
        recipientName: 'Klaus Weber',
        recipientRole: 'Warehouse Supervisor',
        deliveredAtUtc: '2026-12-23T15:10:00.000Z',
        expectedQuantity: 26,
        deliveredQuantity: 24,
        damagedQuantity: 1,
        missingQuantity: 2,
        unitLabel: 'palet',
        reservations: '2 palet eksik, 1 kap ezik',
        geoConsentGiven: true,
        geoLat: 48.1351,
        geoLng: 11.582,
        geoAccuracyM: 15,
        photos: [],
        signature: {
          requestKey: randomUUID(),
          signatureMethod: 'SIMPLE_DRAWN',
          consentStatement: 'Teslim alınan miktar ve çekinceler alıcı tarafından onaylandı.',
          drawnSvgOrDataRef: 'svg:M0,0 L10,10',
        },
      }).expect(201)).body,
    );
    assert.equal(epod1.deliveryStatus, 'PARTIAL_DELIVERY');
    assert.equal(epod1.verificationStatus, 'UNVERIFIED');

    // Trip status MUST NOT auto-transition to COMPLETED or DELIVERED
    const tripAfterEpod = tripSchema.parse((await server.get(`${api}/trips/${trip1.id}`).set(carrierOwner).expect(200)).body);
    assert.equal(tripAfterEpod.status, 'PLANNED');

    // Verify ePOD separately
    const verifiedEpod = epodRecordViewSchema.parse(
      (await server.patch(`${api}/trips/${trip1.id}/epod/${epod1.id}/verify`).set(carrierDispatcher).send({
        verificationStatus: 'VERIFIED',
        remarks: 'Checked against tally sheet',
        version: epod1.version,
      }).expect(200)).body,
    );
    assert.equal(verifiedEpod.verificationStatus, 'VERIFIED');

    for (const offset of [-1, 31 * 86400000]) {
      await server.post(api + '/tracking').set(carrierDispatcher)
        .send({ tripId: trip1.id, expiresAt: new Date(Date.now() + offset).toISOString() }).expect(409);
    }
    // Customer tracking link hides driver identity, license, and financials
    const trackCreate = customerTrackingCreateResponseSchema.parse(
      (await server.post(`${api}/tracking`).set(carrierDispatcher).send({
        tripId: trip1.id,
        allowEpodSummary: true,
        allowCmrStatus: true,
        expiresAt: new Date(Date.now() + 86400000).toISOString(),
      }).expect(201)).body,
    );
    const pubRes = await server.get(`${api}/tracking/${trackCreate.token}`).expect(200);
    const lookup = () => server.post(api + '/tracking/view').set('Origin',origin).send({token:trackCreate.token});
    assert.equal(trackCreate.trackingPath,'/track#token=' + trackCreate.token);
    assert.equal(pubRes.headers['referrer-policy'], 'no-referrer');
    assert.deepEqual((await lookup().expect(200)).body, pubRes.body);
    await server.post(api + '/tracking/view').set('Origin',origin).send({token:'invalid'}).expect(400);
    const pub = customerTrackingPublicViewSchema.parse(pubRes.body);
    assert.equal(pubRes.headers['cache-control'], 'no-store');
    assert.ok(pub.epodSummary?.length && pub.epodSummary.every(e => e.reservations === null));
    assert.ok(!pubRes.text.includes('palet eksik') && !pubRes.text.includes(trackCreate.token));
    await server.get(api + '/tracking/' + 'x'.repeat(32)).expect(404);
    assert.equal(pub.tripReference, trip1.reference);
    assert.ok(pub.redactedFieldsNotice.includes('DRIVER_IDENTITY'));
    assert.ok(pub.redactedFieldsNotice.includes('FREIGHT_PRICE'));
    assert.ok(!JSON.stringify(pub).includes('Şükrü'));
    assert.ok(!JSON.stringify(pub).includes('3400'));

    await server.post(`${api}/tracking/${trackCreate.link.id}/revoke`).set(carrierDispatcher).send({}).expect(200);
    await server.get(`${api}/tracking/${trackCreate.token}`).expect(404);
    await lookup().expect(404);
  });

  // -------------------------------------------------------------------------
  // 4. Document Requirements, Expired Doc Blocking in Matching & Trip Assignment
  // -------------------------------------------------------------------------
  await t.test('Document requirements evaluation, manual verify RBAC, and expired license blocking in matching & trip assignment', async () => {
    const expiredLicMeta = documentCreateResponseSchema.parse(
      (await server.post(`${api}/documents`).set(carrierOwner).send({
        category: 'DRIVER_LICENSE',
        title: 'Sürücü Ehliyeti',
        validFrom: '2020-01-01',
        validUntil: '2026-12-21', // Valid today (2026-12-15), expires BEFORE trip1 plannedDelivery (2026-12-23)!
        containsPersonalData: true,
        originalFileName: 'ehliyet.txt',
        mimeType: 'text/plain',
        links: [{ entityKind: 'DRIVER', entityId: driver.id }],
      }).expect(201)).body,
    );
    await server.post(`${api}${expiredLicMeta.uploadPath.replace('/api/v1', '')}`)
      .set(carrierOwner)
      .set('Content-Type', 'text/plain')
      .send(Buffer.from('Driver License CE Valid Until: 2026-12-21', 'utf8'))
      .expect(200);

    // DISPATCHER cannot verify official compliance docs (403)
    await server.post(`${api}/documents/${expiredLicMeta.document.id}/verify`)
      .set(carrierDispatcher)
      .send({
        verificationStatus: 'VERIFIED',
        verificationSourceLevel: 'MANUAL_INTERNAL_REVIEW',
        version: 2,
      })
      .expect(403);

    // Evaluate requirements on trip1 planned date (2026-12-23) -> DRIVER_LICENSE EXPIRED!
    const evalRes = requirementsEvaluationResultSchema.parse(
      (await server.post(`${api}/document-requirements/evaluate`).set(carrierOwner).send({
        tripId: trip1.id,
        todayUtc: '2026-12-15',
        plannedTransportDate: '2026-12-23',
      }).expect(200)).body,
    );
    assert.equal(evalRes.overallStatus, 'BLOCKED_EXPIRED_OR_REJECTED');
    assert.equal(
      evalRes.items.find(i => i.requiredCategory === 'DRIVER_LICENSE')?.complianceStatus,
      'EXPIRED',
    );

    // verifyAssignment / POST /trips blocks assignment when uploaded DRIVER_LICENSE expires before plannedDelivery!
    const freight3 = await db.freightListing.create({
      data: {
        organizationId: carrier.id,
        originCity: 'Ankara',
        originCountry: 'TR',
        destinationCity: 'Berlin',
        destinationCountry: 'DE',
        cargo: 'Tekstil',
        pickupDate: new Date('2026-12-20'),
        weightKg: 12000,
        distanceKm: 2000,
        rateAmount: '2500.00',
        currency: 'EUR',
      },
    });
    const blockedTrip = await server.post(`${api}/trips`).set(carrierOwner).send({
      freightId: freight3.id,
      vehicleId: tractor.id,
      trailerId: trailer.id,
      driverId: driver.id,
      plannedPickup: '2026-12-24T08:00:00.000Z',
      plannedDelivery: '2026-12-25T18:00:00.000Z',
      requiredEquipment: null,
      note: null,
      status: 'PLANNED',
    }).expect(409);
    assert.equal(blockedTrip.body.code, 'LICENSE_EXPIRED');

    // Rejecting or expiring the document also blocks matching when doc is expired today
    const expiredTodayDoc = documentCreateResponseSchema.parse(
      (await server.post(`${api}/documents`).set(carrierOwner).send({
        category: 'DRIVER_LICENSE',
        title: 'Süresi Geçmiş Ehliyet',
        validFrom: '2018-01-01',
        validUntil: '2025-01-01',
        containsPersonalData: true,
        originalFileName: 'old-lic.txt',
        mimeType: 'text/plain',
        links: [{ entityKind: 'DRIVER', entityId: driver.id }],
      }).expect(201)).body,
    );
    await server.post(`${api}${expiredTodayDoc.uploadPath.replace('/api/v1', '')}`)
      .set(carrierOwner)
      .set('Content-Type', 'text/plain')
      .send(Buffer.from('Old License', 'utf8'))
      .expect(200);
    // Reject the newer 2026-12-21 license so all driver licenses are expired/rejected
    await server.post(`${api}/documents/${expiredLicMeta.document.id}/verify`)
      .set(carrierOwner)
      .send({
        verificationStatus: 'REJECTED',
        verificationSourceLevel: 'MANUAL_INTERNAL_REVIEW',
        verificationNote: 'Superseded',
        version: 2,
      })
      .expect(200);

    // Matching evaluation against an open marketplace listing returns INELIGIBLE (DRIVER_LICENSE_EXPIRED)
    const openMarketId = randomUUID();
    await db.marketplaceListing.create({
      data: {
        id: openMarketId,
        organizationId: shipper.id,
        status: 'PUBLISHED',
        version: 1,
        title: 'Open Load for Matching',
        originCountry: 'DE',
        originCity: 'München',
        destinationCountry: 'FR',
        destinationCity: 'Lyon',
        pickupStart: new Date('2027-02-01T08:00:00Z'),
        deadline: new Date('2027-01-30T18:00:00Z'),
        weightKg: 15000,
        category: 'Industrial',
        mode: 'FTL',
        vehicleType: 'TRACTOR',
        trailerKind: 'CURTAINSIDER',
        currency: 'EUR',
        price: '2100.00',
        terms: {
          title: 'Open Load for Matching',
          originCountry: 'DE',
          originCity: 'München',
          destinationCountry: 'FR',
          destinationCity: 'Lyon',
          pickup: { start: '2027-02-01T08:00:00.000Z', end: '2027-02-01T12:00:00.000Z' },
          delivery: { start: '2027-02-03T08:00:00.000Z', end: '2027-02-03T18:00:00.000Z' },
          category: 'Industrial',
          description: 'Industrial load',
          weightKg: 15000,
          volumeM3: 60,
          pallets: 22,
          vehicleType: 'TRACTOR',
          trailerKind: 'CURTAINSIDER',
          mode: 'FTL',
          temperatureC: null,
          adr: false,
          equipment: 'Curtainsider',
          price: '2100.00',
          currency: 'EUR',
          taxBasis: 'NET',
          paymentDays: 30,
          deadline: '2027-01-30T18:00:00.000Z',
          conditions: null,
          originAddress: null,
          destinationAddress: null,
          contact: null,
          privateNote: null,
        },
        publishedAt: new Date('2026-12-14T08:00:00Z'),
      },
    });
    const matchRes = matchingEvaluateResponseSchema.parse(
      (await server.post(`${api}/matching/evaluate`).set(carrierOwner).send({
        listingId: openMarketId,
        vehicleId: tractor.id,
        trailerId: trailer.id,
        driverId: driver.id,
        currency: 'EUR',
        manualLoadedKm: '700',
        manualEmptyKm: '50',
      }).expect(200)).body,
    );
    assert.equal(matchRes.candidate.eligibility.status, 'INELIGIBLE');
    assert.ok(matchRes.candidate.eligibility.reasons.some(r => r.code === 'DRIVER_LICENSE_EXPIRED'));

    // KVKK anonymization on expiredLicMeta scrubs PII, deletes binary, preserves SHA-256 contentHash & AuditLogs
    const anonRes = documentViewSchema.parse(
      (await server.post(`${api}/documents/${expiredLicMeta.document.id}/anonymize`).set(carrierOwner).send({
        reason: 'KVKK retention expiry test',
        version: 3,
      }).expect(200)).body,
    );
    assert.equal(anonRes.status, 'ANONYMIZED');
    assert.equal(anonRes.title, '[ANONYMIZED]');
    assert.equal(anonRes.versions![0].originalFileName, 'anonymized-v1');
    assert.equal(anonRes.versions![0].contentHash.length, 64);
    const anonAuditCount = await db.auditLog.count({
      where: { organizationId: carrier.id, resourceId: expiredLicMeta.document.id, action: 'DOCUMENT_ANONYMIZED' },
    });
    assert.equal(anonAuditCount, 1);
  });

  // -------------------------------------------------------------------------
  // 5. Extraction Review Gate, Invoice Reconciliation (Multi-Trip, Duplicate,
  //    Incomplete Trip, Payments, Void + Re-upload), VIEWER Restrictions
  // -------------------------------------------------------------------------
  await t.test('Extraction approval gate, VIEWER financial blocking, invoice duplicate/multi-trip/void/payment & wait disputes', async () => {
    const invDocMeta = documentCreateResponseSchema.parse(
      (await server.post(`${api}/documents`).set(carrierOwner).send({
        category: 'FUEL_RECEIPT',
        title: 'Shell Fuel Invoice DE-881',
        containsPersonalData: false,
        originalFileName: 'fuel-881.txt',
        mimeType: 'text/plain',
      }).expect(201)).body,
    );
    const invText = Buffer.from(
      'Issuer: Shell Deutschland GmbH\nInvoice No: SH-2026-881\nInvoice Date: 2026-12-28\nCurrency: EUR\nNet Amount: 400.00\nTax Amount: 76.00\nGross Amount: 476.00\nFuel Litres: 260.00',
      'utf8',
    );
    await server.post(`${api}${invDocMeta.uploadPath.replace('/api/v1', '')}`)
      .set(carrierOwner)
      .set('Content-Type', 'text/plain')
      .send(invText)
      .expect(200);

    // VIEWER strictly blocked (403) from financial documents and extraction jobs
    await server.get(`${api}/documents/${invDocMeta.document.id}`).set(carrierViewer).expect(403);
    await server.get(`${api}/documents/${invDocMeta.document.id}/extractions`).set(carrierViewer).expect(403);
    await server.get(`${api}/finance/invoices`).set(carrierViewer).expect(403);
    await server.get(`${api}/finance/invoices`).set(carrierDispatcher).expect(403);

    // Sprint 10.5 closure: Quarantined untrusted file MUST be blocked from OCR/extraction (403 QUARANTINE_BLOCKED)
    const blockedExtract = await server.post(`${api}/documents/${invDocMeta.document.id}/extract`)
      .set(carrierOwner)
      .send({ preferFixture: false })
      .expect(403);
    assert.equal(blockedExtract.body.code, 'QUARANTINE_BLOCKED');

    // Release quarantine in non-production test mode before extraction
    cleanNextScan();
    await server.post(`${api}/documents/${invDocMeta.document.id}/versions/${invDocMeta.version.id}/quarantine-release`)
      .set(carrierOwner)
      .send({ acknowledgeUnscannedRisk: true, reason: 'Verified test fuel invoice text' })
      .expect(200);

    // Extraction runs & caches idempotently; NEVER auto-creates DocumentInvoice
    const job1 = documentExtractionJobViewSchema.parse(
      (await server.post(`${api}/documents/${invDocMeta.document.id}/extract`).set(carrierOwner).send({ preferFixture: false }).expect(200)).body,
    );
    assert.equal(job1.status, 'NEEDS_REVIEW');
    assert.equal(job1.providerId, 'PLAIN_TEXT_EXTRACTOR');
    const job2 = documentExtractionJobViewSchema.parse(
      (await server.post(`${api}/documents/${invDocMeta.document.id}/extract`).set(carrierOwner).send({ preferFixture: false }).expect(200)).body,
    );
    assert.equal(job1.id, job2.id);

    // Approve extracted fields
    const approvedJob = documentExtractionJobViewSchema.parse(
      (await server.post(`${api}/documents/extractions/${job1.id}/approve`).set(carrierOwner).send({
        fields: job1.fields!.map(f => ({ fieldId: f.id, approvalStatus: 'APPROVED' as const })),
      }).expect(200)).body,
    );
    assert.equal(approvedJob.status, 'APPROVED');
    assert.equal(await db.documentInvoice.count({ where: { organizationId: carrier.id } }), 0);

    // Incomplete trip (trip1 is PLANNED) blocked when postToLedger: true (409 TRIP_INCOMPLETE)
    const incompleteRes = await server.post(`${api}/finance/invoices/reconcile`).set(carrierOwner).send({
      requestKey: randomUUID(),
      documentId: invDocMeta.document.id,
      direction: 'PAYABLE',
      issuerName: 'Shell Deutschland GmbH',
      invoiceNumber: 'SH-2026-881',
      invoiceDate: '2026-12-28',
      dueDate: '2027-01-28',
      currency: 'EUR',
      taxBasis: 'NET',
      netAmount: '400.00',
      taxAmount: '76.00',
      grossAmount: '476.00',
      allocations: [
        {
          tripId: trip1.id,
          category: 'FUEL',
          allocatedNetAmount: '400.00',
          allocatedTaxAmount: '76.00',
          allocatedGrossAmount: '476.00',
          postToLedger: true,
        },
      ],
    }).expect(409);
    assert.equal(incompleteRes.body.code, 'TRIP_INCOMPLETE');

    // Multi-trip split: trip1 draft (not posted), trip2 COMPLETED (posted to FinanceEntry!)
    const reqKey = randomUUID();
    const inv = documentInvoiceViewSchema.parse(
      (await server.post(`${api}/finance/invoices/reconcile`).set(carrierOwner).send({
        requestKey: reqKey,
        documentId: invDocMeta.document.id,
        direction: 'PAYABLE',
        issuerName: 'Shell Deutschland GmbH',
        invoiceNumber: 'SH-2026-881',
        invoiceDate: '2026-12-28',
        dueDate: '2027-01-28',
        currency: 'EUR',
        taxBasis: 'NET',
        netAmount: '400.00',
        taxAmount: '76.00',
        grossAmount: '476.00',
        allocations: [
          {
            tripId: trip1.id,
            category: 'FUEL',
            allocatedNetAmount: '150.00',
            allocatedTaxAmount: '28.50',
            allocatedGrossAmount: '178.50',
            postToLedger: false,
          },
          {
            tripId: trip2.id,
            category: 'FUEL',
            allocatedNetAmount: '250.00',
            allocatedTaxAmount: '47.50',
            allocatedGrossAmount: '297.50',
            postToLedger: true,
          },
        ],
      }).expect(201)).body,
    );
    assert.equal(inv.allocations!.length, 2);
    assert.equal(inv.allocations!.find(a => a.tripId === trip2.id)?.postedToLedger, true);

    // Duplicate invoice with different requestKey blocked (409 DUPLICATE_INVOICE)
    const dupInv = await server.post(`${api}/finance/invoices/reconcile`).set(carrierOwner).send({
      requestKey: randomUUID(),
      documentId: invDocMeta.document.id,
      direction: 'PAYABLE',
      issuerName: 'SHELL DEUTSCHLAND GMBH',
      invoiceNumber: 'sh2026881',
      invoiceDate: '2026-12-28',
      currency: 'EUR',
      taxBasis: 'NET',
      netAmount: '400.00',
      taxAmount: '76.00',
      grossAmount: '476.00',
      allocations: [],
    }).expect(409);
    assert.equal(dupInv.body.code, 'DUPLICATE_INVOICE');

    // Partial payment with separate payment proof doc
    const proofDoc = documentCreateResponseSchema.parse(
      (await server.post(`${api}/documents`).set(carrierOwner).send({
        category: 'OTHER',
        title: 'Dekont',
        containsPersonalData: false,
        originalFileName: 'dekont.txt',
        mimeType: 'text/plain',
      }).expect(201)).body,
    );
    await server.post(`${api}${proofDoc.uploadPath.replace('/api/v1', '')}`)
      .set(carrierOwner)
      .set('Content-Type', 'text/plain')
      .send(Buffer.from('Bank Transfer 200.00 EUR', 'utf8'))
      .expect(200);

    const paidPartial = documentInvoiceViewSchema.parse(
      (await server.post(`${api}/finance/invoices/${inv.id}/payments`).set(carrierOwner).send({
        requestKey: randomUUID(),
        paymentAmount: '200.00',
        paymentProofDocumentId: proofDoc.document.id,
        paidOn: '2026-12-29',
      }).expect(200)).body,
    );
    assert.equal(paidPartial.paymentStatus, 'PARTIALLY_PAID');
    assert.equal(paidPartial.paidAmount, '200.00');
    assert.equal(paidPartial.paymentProofDocumentId, proofDoc.document.id);

    // Estimated vs Actual CPIE comparison
    const comp = estimatedVsActualComparisonSchema.parse(
      (await server.get(`${api}/finance/invoices/trips/${trip2.id}/comparison`).set(carrierOwner).expect(200)).body,
    );
    assert.equal(comp.actualPostedCost, '250.00');
    assert.equal(comp.actualInvoicedCost, '250.00');
    assert.equal(comp.doubleCountGuardPassed, true);

    // Voiding reverses linked FinanceEntry and allows re-reconciliation!
    const voided = documentInvoiceViewSchema.parse(
      (await server.post(`${api}/finance/invoices/${inv.id}/void`).set(carrierOwner).send({
        reason: 'Tax rate correction needed',
      }).expect(200)).body,
    );
    assert.equal(voided.status, 'VOIDED');
    const reversedEntry = await db.financeEntry.findUniqueOrThrow({
      where: { id: inv.allocations!.find(a => a.tripId === trip2.id)!.financeEntryId! },
    });
    assert.ok(reversedEntry.reversedAt);

    // Re-upload / re-create with same invoice identity AND re-post FinanceEntry succeeds after void
    await server.post(`${api}/finance/invoices/reconcile`).set(carrierOwner).send({
      requestKey: randomUUID(),
      documentId: invDocMeta.document.id,
      direction: 'PAYABLE',
      issuerName: 'Shell Deutschland GmbH',
      invoiceNumber: 'SH-2026-881',
      invoiceDate: '2026-12-28',
      currency: 'EUR',
      taxBasis: 'NET',
      netAmount: '400.00',
      taxAmount: '76.00',
      grossAmount: '476.00',
      allocations: [
        {
          tripId: trip2.id,
          category: 'FUEL',
          allocatedNetAmount: '250.00',
          allocatedTaxAmount: '47.50',
          allocatedGrossAmount: '297.50',
          postToLedger: true,
        },
      ],
    }).expect(201);

    // Wait-Time Dispute Case: overlap rejection, VIEWER redaction, non-binding disclaimer & anti-double-count fee posting
    let dispute = waitDisputeCaseViewSchema.parse(
      (await server.post(`${api}/wait-disputes`).set(carrierDispatcher).send({
        tripId: trip2.id,
        bookingId: booking.id,
        contractFreeWaitMinutes: 60,
        rateAmount: '50.00',
        rateUnit: 'HOURLY',
        currency: 'EUR',
      }).expect(201)).body,
    );
    assert.equal(dispute.legalDisclaimer, 'EVIDENCE_DOSSIER_NOT_BINDING_LEGAL_DECISION');

    dispute = waitDisputeCaseViewSchema.parse(
      (await server.post(`${api}/wait-disputes/${dispute.id}/events`).set(carrierDispatcher).send({
        eventKind: 'LOADING_START',
        waitKind: 'BORDER_CROSSING',
        occurredAtUtc: '2026-12-27T08:00:00.000Z',
        endAtUtc: '2026-12-27T11:00:00.000Z',
        countsAsLegalRest: false,
        partyRole: 'CARRIER',
        note: 'Kapıkule border queue',
      }).expect(201)).body,
    );
    assert.equal(dispute.totalRecordedWaitMinutes, 180);
    assert.equal(dispute.billableWaitMinutes, 120);
    assert.equal(dispute.claimedAmount, '100.00');

    // Overlapping interval rejected (409 OVERLAPPING_WAIT_INTERVAL)
    const overlapRes = await server.post(`${api}/wait-disputes/${dispute.id}/events`).set(carrierDispatcher).send({
      eventKind: 'DELAY_LOGGED',
      waitKind: 'BORDER_CROSSING',
      occurredAtUtc: '2026-12-27T10:00:00.000Z',
      endAtUtc: '2026-12-27T12:00:00.000Z',
      countsAsLegalRest: false,
      partyRole: 'CARRIER',
    }).expect(409);
    assert.equal(overlapRes.body.code, 'OVERLAPPING_WAIT_INTERVAL');

    // VIEWER sees redacted commercial rate/claim
    const viewerDispute = waitDisputeCaseViewSchema.parse(
      (await server.get(`${api}/wait-disputes/${dispute.id}`).set(carrierViewer).expect(200)).body,
    );
    assert.equal(viewerDispute.rateAmount, null);
    assert.equal(viewerDispute.claimedAmount, null);
    assert.equal(viewerDispute.redactedByRole, true);

    // Unilateral dispute cannot post fee (409 DISPUTE_NOT_AGREED)
    const unagreedPost = await server.post(`${api}/wait-disputes/${dispute.id}/post-fee`)
      .set(carrierOwner)
      .send({ direction: 'RECEIVABLE' })
      .expect(409);
    assert.equal(unagreedPost.body.code, 'DISPUTE_NOT_AGREED');

    // Transition to SUBMITTED -> RESOLVED_AGREED -> post-fee once; 2nd post blocked
    dispute = waitDisputeCaseViewSchema.parse(
      (await server.patch(`${api}/wait-disputes/${dispute.id}/status`).set(carrierDispatcher).send({
        status: 'SUBMITTED',
        version: dispute.version,
      }).expect(200)).body,
    );
    dispute = waitDisputeCaseViewSchema.parse(
      (await server.patch(`${api}/wait-disputes/${dispute.id}/status`).set(carrierDispatcher).send({
        status: 'RESOLVED_AGREED',
        version: dispute.version,
        note: 'Agreed by both parties',
      }).expect(200)).body,
    );
    const postedDispute = waitDisputeCaseViewSchema.parse(
      (await server.post(`${api}/wait-disputes/${dispute.id}/post-fee`).set(carrierOwner).send({
        direction: 'RECEIVABLE',
        transactionOn: '2026-12-29',
      }).expect(200)).body,
    );
    assert.ok(postedDispute.linkedFinanceEntryId);

    const dupPost = await server.post(`${api}/wait-disputes/${dispute.id}/post-fee`).set(carrierOwner).send({
      direction: 'RECEIVABLE',
    }).expect(409);
    assert.equal(dupPost.body.code, 'WAIT_FEE_ALREADY_POSTED');
  });

  // -------------------------------------------------------------------------
  // 6. Challenger Regression Probes: Boundary, Security & Idempotency
  // -------------------------------------------------------------------------
  await t.test('Challenger 6a: null-byte filename rejection (400, never 500)', async () => {
    const nullNameRes = await server.post(`${api}/documents`).set(carrierOwner).send({
      category: 'WAYBILL',
      title: 'Null Byte Filename Guard',
      containsPersonalData: false,
      originalFileName: 'evil\0.pdf',
      mimeType: 'application/pdf',
    });
    assert.equal(nullNameRes.status, 400, `Expected 400 for null-byte filename, got ${nullNameRes.status}`);
  });

  await t.test('Challenger 6b: INFECTED block, concurrent orphan cleanup, and ADR plannedDelivery check', async () => {
    // INFECTED version cannot be released even by OWNER
    const infDoc = documentCreateResponseSchema.parse(
      (await server.post(`${api}/documents`).set(carrierOwner).send({
        category: 'WAYBILL',
        title: 'Infected Quarantine Test',
        containsPersonalData: false,
        originalFileName: 'infected.txt',
        mimeType: 'text/plain',
      }).expect(201)).body,
    );
    const infUp = documentUploadResponseSchema.parse(
      (await server.post(`${api}${infDoc.uploadPath.replace('/api/v1', '')}`)
        .set(carrierOwner)
        .set('Content-Type', 'text/plain')
        .send(Buffer.from('infected-sample', 'utf8'))
        .expect(200)).body,
    );
    t.mock.method(scanner, 'scan', async () => ({
      scanStatus: 'INFECTED', quarantined: true, detail: 'Synthetic detection', scannedAt: new Date(),
    }), { times: 1 });
    await server.post(`${api}/documents/${infDoc.document.id}/versions/${infUp.version.id}/quarantine-release`)
      .set(carrierOwner).send({ acknowledgeUnscannedRisk: true, reason: 'Rescan after outage' }).expect(403);
    const infected = await db.documentVersion.findUniqueOrThrow({ where: { id: infUp.version.id } });
    assert.equal(infected.scanStatus, 'INFECTED');
    assert.equal(infected.quarantined, true);
    const relBlocked = await server.post(`${api}/documents/${infDoc.document.id}/versions/${infUp.version.id}/quarantine-release`)
      .set(carrierOwner)
      .send({ acknowledgeUnscannedRisk: true, reason: 'Force release attempt' })
      .expect(409);
    assert.equal(relBlocked.body.code, 'INFECTED_FILE_CANNOT_BE_RELEASED');

    // Concurrent upload to same versionId leaves zero orphan files on disk
    const countFiles = (dir: string): number => readdirSync(dir, { withFileTypes: true })
      .reduce((sum, e) => sum + (e.isDirectory() ? countFiles(join(dir, e.name)) : 1), 0);
    const filesBefore = countFiles(tempStorageRoot);
    const concDoc = documentCreateResponseSchema.parse(
      (await server.post(`${api}/documents`).set(carrierOwner).send({
        category: 'WAYBILL',
        title: 'Concurrent Upload Cleanup',
        containsPersonalData: false,
        originalFileName: 'conc.txt',
        mimeType: 'text/plain',
      }).expect(201)).body,
    );
    const [upA, upB] = await Promise.all([
      server.post(`${api}${concDoc.uploadPath.replace('/api/v1', '')}`)
        .set(carrierOwner).set('Content-Type', 'text/plain').send(Buffer.from('payload A', 'utf8')),
      server.post(`${api}${concDoc.uploadPath.replace('/api/v1', '')}`)
        .set(carrierOwner).set('Content-Type', 'text/plain').send(Buffer.from('payload B', 'utf8')),
    ]);
    assert.deepEqual([upA.status, upB.status].sort(), [200, 409]);
    assert.equal(countFiles(tempStorageRoot), filesBefore + 1);

    // verifyAssignment blocks ADR_CERTIFICATE expiring before plannedDelivery even if valid today
    const adrDriver = await db.driver.create({
      data: {
        organizationId: carrier.id,
        firstName: 'ADR',
        lastName: `Challenger ${suf}`,
        licenseClass: 'CE',
        licenseExpires: new Date('2030-01-01'),
        status: 'AVAILABLE',
      },
    });
    const adrDoc = documentCreateResponseSchema.parse(
      (await server.post(`${api}/documents`).set(carrierOwner).send({
        category: 'ADR_CERTIFICATE',
        title: 'Expiring ADR Cert',
        validFrom: '2020-01-01',
        validUntil: '2026-12-21',
        containsPersonalData: true,
        originalFileName: 'adr.txt',
        mimeType: 'text/plain',
        links: [{ entityKind: 'DRIVER', entityId: adrDriver.id }],
      }).expect(201)).body,
    );
    await server.post(`${api}${adrDoc.uploadPath.replace('/api/v1', '')}`)
      .set(carrierOwner).set('Content-Type', 'text/plain').send(Buffer.from('ADR cert', 'utf8')).expect(200);
    const adrFreight = await db.freightListing.create({
      data: {
        organizationId: carrier.id,
        originCity: 'İstanbul',
        originCountry: 'TR',
        destinationCity: 'München',
        destinationCountry: 'DE',
        cargo: 'ADR UN1203 Flammable Fuel',
        pickupDate: new Date('2026-12-24'),
        weightKg: 14000,
        distanceKm: 1850,
        rateAmount: '3100.00',
        currency: 'EUR',
      },
    });
    const adrBlocked = await server.post(`${api}/trips`).set(carrierOwner).send({
      freightId: adrFreight.id,
      vehicleId: tractor.id,
      trailerId: trailer.id,
      driverId: adrDriver.id,
      plannedPickup: '2026-12-24T08:00:00.000Z',
      plannedDelivery: '2026-12-25T18:00:00.000Z',
      requiredEquipment: 'Curtainsider',
      note: null,
      status: 'PLANNED',
    }).expect(409);
    assert.equal(adrBlocked.body.code, 'DOCUMENT_EXPIRED_OR_REJECTED');
  });

  await t.test('Challenger 6c: DRAFT CMR amendment must be idempotent on requestKey', async () => {
    const draftCmr = cmrDocumentViewSchema.parse(
      (await server.post(`${api}/cmr/from-trip/${trip1.id}`)
        .set(carrierDispatcher).send({ locale: 'tr', bookingId: booking.id, art5ProcedureAgreed: true }).expect(201)).body,
    );
    const draftAmendKey = randomUUID();
    const draftAmendPayload = {
      requestKey: draftAmendKey,
      version: draftCmr.version,
      amendmentReason: 'Draft CMR idempotency check',
      particulars: { ...draftCmr.revisions![0].particulars, grossWeightKg: 18600 },
    };
    const da1 = await server.patch(`${api}/cmr/${draftCmr.id}`).set(carrierDispatcher).send(draftAmendPayload).expect(200);
    const da2 = await server.patch(`${api}/cmr/${draftCmr.id}`).set(carrierDispatcher).send(draftAmendPayload).expect(200);
    assert.equal(da1.body.version, da2.body.version);
  });

  await t.test('Challenger 6d: Invoice concurrent reconcile, multi-trip reconcileExistingInvoice, and recordPayment requestKey idempotency', async () => {
    const idemInvDoc = documentCreateResponseSchema.parse(
      (await server.post(`${api}/documents`).set(carrierOwner).send({
        category: 'INVOICE',
        title: 'Idempotency Test Invoice',
        containsPersonalData: false,
        originalFileName: 'idem-inv.txt',
        mimeType: 'text/plain',
      }).expect(201)).body,
    );
    await server.post(`${api}${idemInvDoc.uploadPath.replace('/api/v1', '')}`)
      .set(carrierOwner).set('Content-Type', 'text/plain').send(Buffer.from('Idem Invoice Bytes', 'utf8')).expect(200);

    const createInvKey = randomUUID();
    const createInvPayload = {
      requestKey: createInvKey,
      documentId: idemInvDoc.document.id,
      direction: 'PAYABLE',
      issuerName: 'Idem Issuer GmbH',
      invoiceNumber: 'CH-IDEM-001',
      invoiceDate: '2026-12-28',
      currency: 'EUR',
      taxBasis: 'NET',
      netAmount: '200.00',
      taxAmount: '40.00',
      grossAmount: '240.00',
      allocations: [],
    };
    const [ci1, ci2] = await Promise.all([
      server.post(`${api}/finance/invoices/reconcile`).set(carrierOwner).send(createInvPayload),
      server.post(`${api}/finance/invoices/reconcile`).set(carrierOwner).send(createInvPayload),
    ]);
    assert.ok([200, 201].includes(ci1.status), `Concurrent reconcile #1 status=${ci1.status}`);
    assert.ok([200, 201].includes(ci2.status), `Concurrent reconcile #2 status=${ci2.status}`);
    assert.equal(ci1.body.id, ci2.body.id);

    const multiAllocKey = randomUUID();
    const multiAllocPayload = {
      requestKey: multiAllocKey,
      allocations: [
        { tripId: trip1.id, category: 'TOLL', allocatedNetAmount: '100.00', allocatedTaxAmount: '20.00', allocatedGrossAmount: '120.00', postToLedger: false },
        { tripId: trip2.id, category: 'TOLL', allocatedNetAmount: '100.00', allocatedTaxAmount: '20.00', allocatedGrossAmount: '120.00', postToLedger: false },
      ],
    };
    await server.post(`${api}/finance/invoices/${ci1.body.id}/reconcile`).set(carrierOwner).send(multiAllocPayload).expect(200);
    await server.post(`${api}/finance/invoices/${ci1.body.id}/reconcile`).set(carrierOwner).send(multiAllocPayload).expect(200);

    const payKey = randomUUID();
    const payPayload = {
      requestKey: payKey,
      paymentAmount: '100.00',
      paidOn: '2026-12-29',
    };
    const p1 = documentInvoiceViewSchema.parse(
      (await server.post(`${api}/finance/invoices/${ci1.body.id}/payments`).set(carrierOwner).send(payPayload).expect(200)).body,
    );
    const p2 = documentInvoiceViewSchema.parse(
      (await server.post(`${api}/finance/invoices/${ci1.body.id}/payments`).set(carrierOwner).send(payPayload).expect(200)).body,
    );
    assert.equal(p1.paidAmount, '100.00');
    assert.equal(p2.paidAmount, '100.00', 'Duplicate payment with same requestKey must not double-count paidAmount');
  });

  await t.test('Sprint 10.5 closure: production quarantine block, multi-version anonymization purge, VIEWER category filter, and trip compliance check', async () => {
    // 1. Multi-version anonymization purges BOTH v1 and v2 binaries, scrubs OCR & revokes shares/download tokens
    const mvMeta = documentCreateResponseSchema.parse(
      (await server.post(`${api}/documents`).set(carrierOwner).send({
        category: 'WAYBILL',
        title: 'Multi-Version Anonymize Test',
        containsPersonalData: false, // Even when containsPersonalData=false, explicit anonymize must purge all binaries!
        originalFileName: 'v1-secret.txt',
        mimeType: 'text/plain',
      }).expect(201)).body,
    );
    await server.post(`${api}${mvMeta.uploadPath.replace('/api/v1', '')}`)
      .set(carrierOwner).set('Content-Type', 'text/plain').send(Buffer.from('Issuer: PII Carrier v1\nInvoice No: MV-001', 'utf8')).expect(200);
    cleanNextScan();
    await server.post(`${api}/documents/${mvMeta.document.id}/versions/${mvMeta.version.id}/quarantine-release`)
      .set(carrierOwner).send({ acknowledgeUnscannedRisk: true, reason: 'Release v1 for extraction' }).expect(200);
    await server.post(`${api}/documents/${mvMeta.document.id}/extract`)
      .set(carrierOwner).send({ preferFixture: false }).expect(200);

    const v2Meta = documentCreateResponseSchema.parse(
      (await server.post(`${api}/documents/${mvMeta.document.id}/versions`).set(carrierOwner).send({
        originalFileName: 'v2-secret.txt',
        mimeType: 'text/plain',
      }).expect(201)).body,
    );
    await server.post(`${api}${v2Meta.uploadPath.replace('/api/v1', '')}`)
      .set(carrierOwner).set('Content-Type', 'text/plain').send(Buffer.from('Issuer: PII Carrier v2\nInvoice No: MV-002', 'utf8')).expect(200);
    cleanNextScan();
    await server.post(`${api}/documents/${mvMeta.document.id}/versions/${v2Meta.version.id}/quarantine-release`)
      .set(carrierOwner).send({ acknowledgeUnscannedRisk: true, reason: 'Release v2' }).expect(200);

    const mvShare = await server.post(`${api}/documents/${mvMeta.document.id}/shares`)
      .set(carrierOwner).send({ targetOrgId: shipper.id, allowDownload: true }).expect(201);
    const mvTok = documentDownloadTokenResponseSchema.parse(
      (await server.post(`${api}/documents/${mvMeta.document.id}/download-token`).set(carrierOwner).send({}).expect(201)).body,
    );

    const versionsBefore = await db.documentVersion.findMany({ where: { documentId: mvMeta.document.id } });
    assert.equal(versionsBefore.length, 2);
    for (const v of versionsBefore) {
      assert.equal(await storage.exists(v.storageKey), true);
    }

    const docBeforeAnon = documentViewSchema.parse(
      (await server.get(`${api}/documents/${mvMeta.document.id}`).set(carrierOwner).expect(200)).body,
    );
    await server.post(`${api}/documents/${mvMeta.document.id}/anonymize`)
      .set(carrierOwner)
      .send({ reason: 'Full GDPR erasure test', version: docBeforeAnon.version })
      .expect(200);

    for (const v of versionsBefore) {
      assert.equal(await storage.exists(v.storageKey), false, `Expected version ${v.versionNumber} binary to be purged`);
    }
    const shareAfter = await db.documentShare.findUniqueOrThrow({ where: { id: mvShare.body.id } });
    assert.ok(shareAfter.revokedAt, 'Active share must be revoked on anonymization');
    await server.get(`${api}/documents/download/${mvTok.token}`).set({ Cookie: carrierOwner.Cookie }).expect(403);
    const jobsAfter = await db.documentExtractionJob.findMany({
      where: { documentId: mvMeta.document.id },
      include: { fields: true },
    });
    assert.ok(jobsAfter.length >= 1);
    assert.equal(jobsAfter[0].rawText, null);
    assert.ok(jobsAfter[0].fields.every(f => f.rawText === '[ANONYMIZED]' && f.normalizedValue === '[ANONYMIZED]'));

    // 2. VIEWER category filter must preserve requested non-restricted category without leaking other categories
    const viewerCmrList = await server.get(`${api}/documents?category=CMR`).set(carrierViewer).expect(200);
    assert.ok(
      (viewerCmrList.body.items as Array<{ category: string }>).every(item => item.category === 'CMR'),
      'VIEWER ?category=CMR filter must only return CMR documents',
    );

    // 3. Production quarantine isolation: when NODE_ENV=production, SCAN_UNAVAILABLE release & download are blocked
    const prodDoc = documentCreateResponseSchema.parse(
      (await server.post(`${api}/documents`).set(carrierOwner).send({
        category: 'WAYBILL',
        title: 'Prod Quarantine Guard',
        containsPersonalData: false,
        originalFileName: 'prod-guard.txt',
        mimeType: 'text/plain',
      }).expect(201)).body,
    );
    await server.post(`${api}${prodDoc.uploadPath.replace('/api/v1', '')}`)
      .set(carrierOwner).set('Content-Type', 'text/plain').send(Buffer.from('unscanned prod doc', 'utf8')).expect(200);

    const prevNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const prodRel = await server.post(`${api}/documents/${prodDoc.document.id}/versions/${prodDoc.version.id}/quarantine-release`)
        .set(carrierOwner)
        .send({ acknowledgeUnscannedRisk: true, reason: 'Attempt release in prod' })
        .expect(403);
      assert.equal(prodRel.body.code, 'UNSCANNED_RELEASE_BLOCKED_IN_PRODUCTION');
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
    }

    // 4. Real operational strict mode blocks missing mandatory docs (409 MANDATORY_DOCUMENT_MISSING)
    //    while requirements evaluation NEVER returns COMPLIANT_VERIFIED when mandatory docs are missing
    const freshFreight = await db.freightListing.create({
      data: {
        organizationId: carrier.id,
        originCity: 'İstanbul',
        originCountry: 'TR',
        destinationCity: 'Wien',
        destinationCountry: 'AT',
        cargo: 'General Cargo Compliance Check',
        pickupDate: new Date('2027-03-10'),
        weightKg: 10000,
        distanceKm: 1500,
        rateAmount: '2500.00',
        currency: 'EUR',
      },
    });
    const freshDriver = await db.driver.create({
      data: {
        organizationId: carrier.id,
        firstName: 'Compliance',
        lastName: `Driver ${suf}`,
        licenseClass: 'CE',
        licenseExpires: new Date('2030-01-01'),
        status: 'AVAILABLE',
      },
    });
    const reqEvalMissing = requirementsEvaluationResultSchema.parse(
      (await server.post(`${api}/document-requirements/evaluate`).set(carrierOwner).send({
        vehicleId: tractor.id,
        trailerId: trailer.id,
        driverId: freshDriver.id,
        freightId: freshFreight.id,
        routeCountries: ['TR', 'AT'],
        isInternational: true,
        adrRequired: false,
        plannedTransportDate: '2027-03-10',
      }).expect(200)).body,
    );
    assert.notEqual(reqEvalMissing.overallStatus, 'COMPLIANT_VERIFIED');
    assert.ok(reqEvalMissing.missingCount > 0);

    const prevStrict = process.env.DOCUMENTS_STRICT_MANDATORY_TRIP_CHECK;
    process.env.DOCUMENTS_STRICT_MANDATORY_TRIP_CHECK = 'true';
    try {
      const strictTripBlock = await server.post(`${api}/trips/check`).set(carrierOwner).send({
        freightId: freshFreight.id,
        vehicleId: tractor.id,
        trailerId: trailer.id,
        driverId: freshDriver.id,
        plannedPickup: '2027-03-10T08:00:00.000Z',
        plannedDelivery: '2027-03-12T18:00:00.000Z',
        requiredEquipment: 'Curtainsider',
        note: null,
        status: 'PLANNED',
      }).expect(409);
      assert.equal(strictTripBlock.body.code, 'MANDATORY_DOCUMENT_MISSING');
    } finally {
      if (prevStrict === undefined) delete process.env.DOCUMENTS_STRICT_MANDATORY_TRIP_CHECK;
      else process.env.DOCUMENTS_STRICT_MANDATORY_TRIP_CHECK = prevStrict;
    }
  });

  await t.test('HTTP financial evidence verification metadata, RBAC, category/link checks and version invalidation', async () => {
    const finFreight = await db.freightListing.create({
      data: {
        organizationId: carrier.id,
        originCity: 'İstanbul',
        originCountry: 'TR',
        destinationCity: 'Berlin',
        destinationCountry: 'DE',
        cargo: 'HTTP Financial Evidence',
        pickupDate: new Date('2027-03-15'),
        weightKg: 10000,
        distanceKm: 2000,
        rateAmount: '1500.00',
        currency: 'EUR',
      },
    });
    const pdfPayload = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

    // Create + upload linked TRANSPORT_CONTRACT
    const created = documentCreateResponseSchema.parse(
      (await server.post(`${api}/documents`).set(carrierOwner).send({
        category: 'TRANSPORT_CONTRACT',
        title: 'HTTP Bench Contract',
        originalFileName: 'bench.pdf',
        mimeType: 'application/pdf',
        containsPersonalData: false,
        links: [{ entityKind: 'FREIGHT', entityId: finFreight.id }],
      }).expect(201)).body,
    );
    const uploaded = documentUploadResponseSchema.parse(
      (await server.post(`${api}${created.uploadPath.replace('/api/v1', '')}`).set(carrierOwner).set('Content-Type', 'application/pdf').send(pdfPayload).expect(200)).body,
    );

    // VIEWER cannot verify (403)
    await server.post(`${api}/documents/${created.document.id}/verify`).set(carrierViewer).send({
      verificationStatus: 'VERIFIED',
      verificationSourceLevel: 'MANUAL_INTERNAL_REVIEW',
      verifiedAmount: '1500.00',
      verifiedCurrency: 'EUR',
      verifiedTaxBasis: 'NET',
      version: uploaded.document.version,
    }).expect(403);

    // Partial financial fields rejected (400)
    await server.post(`${api}/documents/${created.document.id}/verify`).set(carrierOwner).send({
      verificationStatus: 'VERIFIED',
      verificationSourceLevel: 'MANUAL_INTERNAL_REVIEW',
      verifiedAmount: '1500.00',
      version: uploaded.document.version,
    }).expect(400);

    // Valid HTTP financial verification persists & serializes metadata
    const verified = documentViewSchema.parse(
      (await server.post(`${api}/documents/${created.document.id}/verify`).set(carrierOwner).send({
        verificationStatus: 'VERIFIED',
        verificationSourceLevel: 'MANUAL_INTERNAL_REVIEW',
        verificationNote: 'HTTP üzerinden doğrulandı',
        verifiedAmount: '1500.00',
        verifiedCurrency: 'EUR',
        verifiedTaxBasis: 'NET',
        version: uploaded.document.version,
      }).expect(200)).body,
    );
    assert.equal(verified.verificationStatus, 'VERIFIED');
    assert.equal(verified.verifiedAmount, '1500.0000');
    assert.equal(verified.verifiedCurrency, 'EUR');
    assert.equal(verified.verifiedTaxBasis, 'NET');
    assert.ok(verified.verifiedById);
    assert.ok(verified.verifiedAt);

    // Uploading a new version clears ALL financial verification metadata
    const v2 = await server.post(`${api}/documents/${created.document.id}/versions`).set(carrierOwner).send({
      originalFileName: 'bench-v2.pdf',
      mimeType: 'application/pdf',
    }).expect(201);
    const v2Uploaded = documentUploadResponseSchema.parse(
      (await server.post(`${api}${v2.body.uploadPath.replace('/api/v1', '')}`).set(carrierOwner).set('Content-Type', 'application/pdf').send(pdfPayload).expect(200)).body,
    );
    assert.equal(v2Uploaded.document.verificationStatus, 'UNVERIFIED');
    assert.equal(v2Uploaded.document.verifiedAmount, null);
    assert.equal(v2Uploaded.document.verifiedCurrency, null);
    assert.equal(v2Uploaded.document.verifiedTaxBasis, null);
    assert.equal(v2Uploaded.document.verificationNote, null);
  });

  await t.test('HTTP correction invoice lifecycle & unified payable accounting (1200 - 200 = 1000; -450 paid = 550 outstanding)', async () => {
    const uploadDoc = async (auth: Record<string, string>, title: string, marker: string) => {
      const c = documentCreateResponseSchema.parse(
        (await server.post(`${api}/documents`).set(auth).send({
          category: 'INVOICE',
          title,
          originalFileName: `${title.toLowerCase().replace(/[^a-z0-9]/g, '-')}.pdf`,
          mimeType: 'application/pdf',
          containsPersonalData: false,
          links: [],
        }).expect(201)).body,
      );
      const u = documentUploadResponseSchema.parse(
        (await server.post(`${api}${c.uploadPath.replace('/api/v1', '')}`)
          .set(auth)
          .set('Content-Type', 'application/pdf')
          .send(Buffer.from(`%PDF-1.4\n1 0 obj<<>>endobj\n% ${marker}\ntrailer<<>>\n%%EOF\n`))
          .expect(200)).body,
      );
      return u.document.id;
    };

    const origDocId = await uploadDoc(carrierOwner, 'CN Orig 1200', `orig-${randomUUID()}`);
    const cnDocId = await uploadDoc(carrierOwner, 'CN 200', `cn-${randomUUID()}`);
    const cnBigDocId = await uploadDoc(carrierOwner, 'CN Too Big', `cnbig-${randomUUID()}`);
    const cnCycleDocId = await uploadDoc(carrierOwner, 'CN Cycle', `cncyc-${randomUUID()}`);
    const replDocId = await uploadDoc(carrierOwner, 'Repl 950', `repl-${randomUUID()}`);
    const crossDocId = await uploadDoc(shipperOwner, 'Cross Tenant CN', `cross-${randomUUID()}`);

    // 1) Create original 1,200.00 EUR PAYABLE invoice via HTTP
    const origInv = documentInvoiceViewSchema.parse(
      (await server.post(`${api}/finance/invoices/reconcile`).set(carrierOwner).send({
        requestKey: randomUUID(),
        documentId: origDocId,
        direction: 'PAYABLE',
        issuerName: 'Unified Test Vendor GmbH',
        invoiceNumber: `UNI-ORIG-${suf}`,
        invoiceDate: '2026-12-05',
        dueDate: '2026-12-28',
        currency: 'EUR',
        taxBasis: 'NET',
        netAmount: '1000.00',
        taxAmount: '200.00',
        grossAmount: '1200.00',
        allocations: [],
      }).expect(201)).body,
    );
    assert.equal(origInv.isCreditNote, false);
    assert.equal(origInv.originalInvoiceId, null);

    // 2) Missing originalInvoiceId when isCreditNote=true rejected (400)
    await server.post(`${api}/finance/invoices/reconcile`).set(carrierOwner).send({
      requestKey: randomUUID(),
      documentId: cnDocId,
      direction: 'PAYABLE',
      issuerName: 'Unified Test Vendor GmbH',
      invoiceNumber: `UNI-NOORIG-${suf}`,
      invoiceDate: '2026-12-06',
      currency: 'EUR',
      taxBasis: 'NET',
      netAmount: '200.00',
      taxAmount: '0.00',
      grossAmount: '200.00',
      isCreditNote: true,
      allocations: [],
    }).expect(400);

    // 3) Cross-tenant credit note referencing carrier's original invoice rejected (404)
    await server.post(`${api}/finance/invoices/reconcile`).set(shipperOwner).send({
      requestKey: randomUUID(),
      documentId: crossDocId,
      direction: 'PAYABLE',
      issuerName: 'Unified Test Vendor GmbH',
      invoiceNumber: `UNI-CROSS-${suf}`,
      invoiceDate: '2026-12-06',
      currency: 'EUR',
      taxBasis: 'NET',
      netAmount: '200.00',
      taxAmount: '0.00',
      grossAmount: '200.00',
      isCreditNote: true,
      originalInvoiceId: origInv.id,
      allocations: [],
    }).expect(404);

    // 4) Replacement invoice on ACTIVE original rejected (409 REPLACEMENT_REQUIRES_VOIDED_ORIGINAL)
    const badReplRes = await server.post(`${api}/finance/invoices/reconcile`).set(carrierOwner).send({
      requestKey: randomUUID(),
      documentId: cnDocId,
      direction: 'PAYABLE',
      issuerName: 'Unified Test Vendor GmbH',
      invoiceNumber: `UNI-BADREPL-${suf}`,
      invoiceDate: '2026-12-06',
      currency: 'EUR',
      taxBasis: 'NET',
      netAmount: '900.00',
      taxAmount: '50.00',
      grossAmount: '950.00',
      isCreditNote: false,
      originalInvoiceId: origInv.id,
      allocations: [],
    }).expect(409);
    assert.equal(badReplRes.body.code, 'REPLACEMENT_REQUIRES_VOIDED_ORIGINAL');

    // 5) Valid credit note 200.00 EUR via HTTP -> original outstanding = 1,000.00 EUR!
    const cnInv = documentInvoiceViewSchema.parse(
      (await server.post(`${api}/finance/invoices/reconcile`).set(carrierOwner).send({
        requestKey: randomUUID(),
        documentId: cnDocId,
        direction: 'PAYABLE',
        issuerName: 'Unified Test Vendor GmbH',
        invoiceNumber: `UNI-CN-${suf}`,
        invoiceDate: '2026-12-06',
        currency: 'EUR',
        taxBasis: 'NET',
        netAmount: '200.00',
        taxAmount: '0.00',
        grossAmount: '200.00',
        isCreditNote: true,
        originalInvoiceId: origInv.id,
        allocations: [],
      }).expect(201)).body,
    );
    assert.equal(cnInv.isCreditNote, true);
    assert.equal(cnInv.originalInvoiceId, origInv.id);

    // 6) Correction cycle (referencing credit note as original) rejected (409)
    const cycRes = await server.post(`${api}/finance/invoices/reconcile`).set(carrierOwner).send({
      requestKey: randomUUID(),
      documentId: cnCycleDocId,
      direction: 'PAYABLE',
      issuerName: 'Unified Test Vendor GmbH',
      invoiceNumber: `UNI-CYC-${suf}`,
      invoiceDate: '2026-12-07',
      currency: 'EUR',
      taxBasis: 'NET',
      netAmount: '50.00',
      taxAmount: '0.00',
      grossAmount: '50.00',
      isCreditNote: true,
      originalInvoiceId: cnInv.id,
      allocations: [],
    }).expect(409);
    assert.equal(cycRes.body.code, 'CORRECTION_CYCLE_NOT_ALLOWED');

    // 7) Cumulative credit limit (200 + 1001 > 1200) rejected (409)
    const overCnRes = await server.post(`${api}/finance/invoices/reconcile`).set(carrierOwner).send({
      requestKey: randomUUID(),
      documentId: cnBigDocId,
      direction: 'PAYABLE',
      issuerName: 'Unified Test Vendor GmbH',
      invoiceNumber: `UNI-BIG-${suf}`,
      invoiceDate: '2026-12-07',
      currency: 'EUR',
      taxBasis: 'NET',
      netAmount: '1001.00',
      taxAmount: '0.00',
      grossAmount: '1001.00',
      isCreditNote: true,
      originalInvoiceId: origInv.id,
      allocations: [],
    }).expect(409);
    assert.equal(overCnRes.body.code, 'CREDIT_NOTE_EXCEEDS_ORIGINAL');

    // 8) Verify listInvoices: 1,200 - 200 = 1,000 outstanding; credit note itself = 0 outstanding!
    const list1 = (await server.get(`${api}/finance/invoices`).set(carrierOwner).expect(200)).body as Array<Record<string, unknown>>;
    const lOrig1 = list1.find(x => x.id === origInv.id)!;
    const lCn1 = list1.find(x => x.id === cnInv.id)!;
    assert.equal(lOrig1.creditedAmount, '200.00');
    assert.equal(lOrig1.netPayableGrossAmount, '1000.00');
    assert.equal(lOrig1.outstandingAmount, '1000.00');
    assert.equal(lCn1.outstandingAmount, '0.00');

    // 9) Payment on credit note rejected (409 CREDIT_NOTE_CANNOT_BE_PAID)
    const cnPayRes = await server.post(`${api}/finance/invoices/${cnInv.id}/payments`).set(carrierOwner).send({
      requestKey: randomUUID(),
      paymentAmount: '50.00',
      paidOn: '2026-12-10',
    }).expect(409);
    assert.equal(cnPayRes.body.code, 'CREDIT_NOTE_CANNOT_BE_PAID');

    // Capture baseline cash-flow paid on carrier org (prior subtests may have paid earlier invoices on the same org!)
    const cfBaseline = (await server.get(`${api}/finance/fleet/cash-flow?from=2026-12-01&to=2026-12-31&currency=EUR`).set(carrierOwner).expect(200)).body;

    // 10) Pay 450.00 on original -> 550.00 outstanding!
    const paid450 = documentInvoiceViewSchema.parse(
      (await server.post(`${api}/finance/invoices/${origInv.id}/payments`).set(carrierOwner).send({
        requestKey: randomUUID(),
        paymentAmount: '450.00',
        paidOn: '2026-12-10',
      }).expect(200)).body,
    );
    assert.equal(paid450.paidAmount, '450.00');
    assert.equal(paid450.netPayableGrossAmount, '1000.00');
    assert.equal(paid450.outstandingAmount, '550.00');
    assert.equal(paid450.paymentStatus, 'PARTIALLY_PAID');

    // 11) Overpayment against corrected balance (450 + 600 > 1,000) rejected (409)!
    const overPayRes = await server.post(`${api}/finance/invoices/${origInv.id}/payments`).set(carrierOwner).send({
      requestKey: randomUUID(),
      paymentAmount: '600.00',
      paidOn: '2026-12-11',
    }).expect(409);
    assert.equal(overPayRes.body.code, 'PAYMENT_EXCEEDS_INVOICE_GROSS');

    // 12) Voiding original preserves actual +450.00 cash paid in cash-flow (credit note NEVER counts as cash refund!)
    const cfBeforeVoid = (await server.get(`${api}/finance/fleet/cash-flow?from=2026-12-01&to=2026-12-31&currency=EUR`).set(carrierOwner).expect(200)).body;
    assert.equal((Number(cfBeforeVoid.totalPaid) - Number(cfBaseline.totalPaid)).toFixed(2), '450.00');
    await server.post(`${api}/finance/invoices/${origInv.id}/void`).set(carrierOwner).send({ reason: 'Yenileme faturası kesildi' }).expect(200);
    const cfAfterVoid = (await server.get(`${api}/finance/fleet/cash-flow?from=2026-12-01&to=2026-12-31&currency=EUR`).set(carrierOwner).expect(200)).body;
    assert.equal(cfAfterVoid.totalPaid, cfBeforeVoid.totalPaid);

    // 13) Fail-closed replacement: MUST reject while active CREDIT_NOTE exists on VOIDED original!
    const replBlockedCn = await server.post(`${api}/finance/invoices/reconcile`).set(carrierOwner).send({
      requestKey: randomUUID(),
      documentId: replDocId,
      direction: 'PAYABLE',
      issuerName: 'Unified Test Vendor GmbH',
      invoiceNumber: `UNI-REPL-BL-${suf}`,
      invoiceDate: '2026-12-12',
      dueDate: '2026-12-30',
      currency: 'EUR',
      taxBasis: 'NET',
      netAmount: '900.00',
      taxAmount: '50.00',
      grossAmount: '950.00',
      isCreditNote: false,
      originalInvoiceId: origInv.id,
      allocations: [],
    }).expect(409);
    assert.equal(replBlockedCn.body.code, 'ORIGINAL_HAS_ACTIVE_CREDIT_NOTES');

    // Void the active credit note first
    await server.post(`${api}/finance/invoices/${cnInv.id}/void`).set(carrierOwner).send({ reason: 'Yenileme öncesi dekont iptali' }).expect(200);

    // 14) Fail-closed replacement: MUST reject while original still has active 450.00 EUR payment!
    const replBlockedPay = await server.post(`${api}/finance/invoices/reconcile`).set(carrierOwner).send({
      requestKey: randomUUID(),
      documentId: replDocId,
      direction: 'PAYABLE',
      issuerName: 'Unified Test Vendor GmbH',
      invoiceNumber: `UNI-REPL-BP-${suf}`,
      invoiceDate: '2026-12-12',
      dueDate: '2026-12-30',
      currency: 'EUR',
      taxBasis: 'NET',
      netAmount: '900.00',
      taxAmount: '50.00',
      grossAmount: '950.00',
      isCreditNote: false,
      originalInvoiceId: origInv.id,
      allocations: [],
    }).expect(409);
    assert.equal(replBlockedPay.body.code, 'ORIGINAL_INVOICE_HAS_PAYMENTS');

    // 15) Actual cash refund workflow (NOT erroneous reversal!):
    //     a) Partial refund (200.00 EUR) keeps 450.00 EUR outflow visible, records 200.00 EUR inflow, STILL blocks replacement!
    const origPayments = (await server.get(`${api}/finance/invoices/${origInv.id}/payments`).set(carrierOwner).expect(200)).body as Array<{ id: string; amount: string; reversedAt: string | null }>;
    assert.equal(origPayments.length, 1);
    const partialRf = await server.post(`${api}/finance/invoices/${origInv.id}/payments/${origPayments[0].id}/refunds`)
      .set(carrierOwner)
      .send({
        requestKey: randomUUID(),
        amount: '200.00',
        currency: 'EUR',
        refundedOn: '2026-12-13',
        reason: 'Yenileme öncesi kısmi nakit iadesi',
        proofDocumentId: replDocId,
      })
      .expect(201);
    assert.equal(partialRf.body.amount, '200.00');
    assert.equal(partialRf.body.refundedOn, '2026-12-13');

    const replBlockedPartial = await server.post(`${api}/finance/invoices/reconcile`).set(carrierOwner).send({
      requestKey: randomUUID(),
      documentId: replDocId,
      direction: 'PAYABLE',
      issuerName: 'Unified Test Vendor GmbH',
      invoiceNumber: `UNI-REPL-PR-${suf}`,
      invoiceDate: '2026-12-13',
      dueDate: '2026-12-30',
      currency: 'EUR',
      taxBasis: 'NET',
      netAmount: '900.00',
      taxAmount: '50.00',
      grossAmount: '950.00',
      isCreditNote: false,
      originalInvoiceId: origInv.id,
      allocations: [],
    }).expect(409);
    assert.equal(replBlockedPartial.body.code, 'ORIGINAL_INVOICE_HAS_PAYMENTS');

    //     b) Remaining 250.00 EUR refund -> cumulative 450.00 EUR actual refund!
    await server.post(`${api}/finance/invoices/${origInv.id}/payments/${origPayments[0].id}/refunds`)
      .set(carrierOwner)
      .send({
        requestKey: randomUUID(),
        amount: '250.00',
        currency: 'EUR',
        refundedOn: '2026-12-14',
        reason: 'Yenileme öncesi kalan nakit iadesi',
        proofDocumentId: replDocId,
      })
      .expect(201);

    const cfAfterRefund = (await server.get(`${api}/finance/fleet/cash-flow?from=2026-12-01&to=2026-12-31&currency=EUR`).set(carrierOwner).expect(200)).body;
    // BOTH gross movements remain visible: +450.00 outflow AND +450.00 inflow -> net delta 0.00!
    assert.equal((Number(cfAfterRefund.totalPaid) - Number(cfBaseline.totalPaid)).toFixed(2), '450.00');
    assert.equal((Number(cfAfterRefund.totalCollected) - Number(cfBaseline.totalCollected)).toFixed(2), '450.00');
    assert.equal((Number(cfAfterRefund.totalRefundsReceived) - Number(cfBaseline.totalRefundsReceived ?? 0)).toFixed(2), '450.00');
    assert.equal((Number(cfAfterRefund.netCashFlow) - Number(cfBaseline.netCashFlow)).toFixed(2), '0.00');

    // Original payment remains untouched (reversedAt === null) with 450.00 refunded & 0.00 netPaid!
    const histAfterRf = (await server.get(`${api}/finance/invoices/${origInv.id}/payments`).set(carrierOwner).expect(200)).body as Array<{
      reversedAt: string | null; refundedAmount: string; netPaidAmount: string; refunds: Array<{ amount: string }>;
    }>;
    assert.equal(histAfterRf[0].reversedAt, null, 'Actual refunded payment must NOT be marked as reversed');
    assert.equal(histAfterRf[0].refundedAmount, '450.00');
    assert.equal(histAfterRf[0].netPaidAmount, '0.00');
    assert.equal(histAfterRf[0].refunds.length, 2);

    // 16) Now REPLACEMENT_INVOICE (950.00 EUR) succeeds cleanly with 0 paid and 950.00 outstanding!
    const replInv = documentInvoiceViewSchema.parse(
      (await server.post(`${api}/finance/invoices/reconcile`).set(carrierOwner).send({
        requestKey: randomUUID(),
        documentId: replDocId,
        direction: 'PAYABLE',
        issuerName: 'Unified Test Vendor GmbH',
        invoiceNumber: `UNI-REPL-${suf}`,
        invoiceDate: '2026-12-12',
        dueDate: '2026-12-30',
        currency: 'EUR',
        taxBasis: 'NET',
        netAmount: '900.00',
        taxAmount: '50.00',
        grossAmount: '950.00',
        isCreditNote: false,
        originalInvoiceId: origInv.id,
        allocations: [],
      }).expect(201)).body,
    );
    assert.equal(replInv.originalInvoiceId, origInv.id);
    assert.equal(replInv.isCreditNote, false);
    assert.equal(replInv.paidAmount, '0.00');
    const listAfterRepl = (await server.get(`${api}/finance/invoices`).set(carrierOwner).expect(200)).body as Array<Record<string, unknown>>;
    const lRepl = listAfterRepl.find(x => x.id === replInv.id)!;
    assert.equal(lRepl.outstandingAmount, '950.00');
    const lOrigFinal = listAfterRepl.find(x => x.id === origInv.id)!;
    assert.equal(lOrigFinal.outstandingAmount, '0.00');
  });

  await t.test('P0 allocation integrity & concurrent correction limits via real HTTP endpoints', async () => {
    const uploadDoc = async (title: string) => {
      const c = documentCreateResponseSchema.parse(
        (await server.post(`${api}/documents`).set(carrierOwner).send({
          category: 'INVOICE',
          title,
          originalFileName: `${title.toLowerCase().replace(/[^a-z0-9]/g, '-')}.pdf`,
          mimeType: 'application/pdf',
          containsPersonalData: false,
          links: [],
        }).expect(201)).body,
      );
      const u = documentUploadResponseSchema.parse(
        (await server.post(`${api}${c.uploadPath.replace('/api/v1', '')}`)
          .set(carrierOwner)
          .set('Content-Type', 'application/pdf')
          .send(Buffer.from(`%PDF-1.4\n1 0 obj<<>>endobj\n% ${title}-${randomUUID()}\ntrailer<<>>\n%%EOF\n`))
          .expect(200)).body,
      );
      return u.document.id;
    };

    const mkTrip = async (label: string) => {
      const fl = await db.freightListing.create({
        data: {
          organizationId: carrier.id,
          originCity: 'İstanbul',
          originCountry: 'TR',
          destinationCity: 'Munich',
          destinationCountry: 'DE',
          cargo: `AllocInt-${label}-${suf}`,
          pickupDate: new Date('2026-12-01'),
          weightKg: 8000,
          distanceKm: 1800,
          rateAmount: '1000.00',
          currency: 'EUR',
        },
      });
      const trp = await db.trip.create({
        data: {
          organizationId: carrier.id,
          reference: `AI-${label}-${randomUUID().slice(0, 6)}`,
          freightId: fl.id,
          vehicleId: tractor.id,
          driverId: driver.id,
          snapshot: {},
          vehiclePlate: tractor.plate,
          driverName: `${driver.firstName} ${driver.lastName}`,
          plannedPickup: new Date('2026-12-01T08:00:00Z'),
          plannedDelivery: new Date('2026-12-03T18:00:00Z'),
          status: 'COMPLETED',
        },
      });
      return trp.id;
    };

    const tripA = await mkTrip('A');
    const tripB = await mkTrip('B');
    const tripC = await mkTrip('C');

    // Original allocated invoice: Trip A = 700, Trip B = 500 -> total 1,200 EUR (net=1200, tax=0, gross=1200)
    const origDoc = await uploadDoc('Alloc Orig 1200');
    const orig = documentInvoiceViewSchema.parse(
      (await server.post(`${api}/finance/invoices/reconcile`).set(carrierOwner).send({
        requestKey: randomUUID(),
        documentId: origDoc,
        direction: 'PAYABLE',
        issuerName: 'Alloc Vendor GmbH',
        invoiceNumber: `ALC-ORIG-${suf}`,
        invoiceDate: '2026-12-05',
        dueDate: '2026-12-30',
        currency: 'EUR',
        taxBasis: 'NET',
        netAmount: '1200.00',
        taxAmount: '0.00',
        grossAmount: '1200.00',
        allocations: [
          { tripId: tripA, category: 'FUEL', allocatedNetAmount: '700.00', allocatedTaxAmount: '0.00', allocatedGrossAmount: '700.00', postToLedger: false },
          { tripId: tripB, category: 'FUEL', allocatedNetAmount: '500.00', allocatedTaxAmount: '0.00', allocatedGrossAmount: '500.00', postToLedger: false },
        ],
      }).expect(201)).body,
    );

    // 1) Allocated original + UNALLOCATED credit note MUST fail closed (409 CORRECTION_ALLOCATION_REQUIRED)
    const unallocCnDoc = await uploadDoc('Alloc Unalloc CN');
    const unallocCnRes = await server.post(`${api}/finance/invoices/reconcile`).set(carrierOwner).send({
      requestKey: randomUUID(),
      documentId: unallocCnDoc,
      direction: 'PAYABLE',
      issuerName: 'Alloc Vendor GmbH',
      invoiceNumber: `ALC-UNCN-${suf}`,
      invoiceDate: '2026-12-06',
      currency: 'EUR',
      taxBasis: 'NET',
      netAmount: '100.00',
      taxAmount: '0.00',
      grossAmount: '100.00',
      isCreditNote: true,
      originalInvoiceId: orig.id,
      allocations: [],
    }).expect(409);
    assert.equal(unallocCnRes.body.code, 'CORRECTION_ALLOCATION_REQUIRED');

    // 2) Cross-trip allocation mismatch (Trip C not on original!) -> 409 CORRECTION_TRIP_MISMATCH
    const badTripRes = await server.post(`${api}/finance/invoices/reconcile`).set(carrierOwner).send({
      requestKey: randomUUID(),
      documentId: unallocCnDoc,
      direction: 'PAYABLE',
      issuerName: 'Alloc Vendor GmbH',
      invoiceNumber: `ALC-BADTRIP-${suf}`,
      invoiceDate: '2026-12-06',
      currency: 'EUR',
      taxBasis: 'NET',
      netAmount: '100.00',
      taxAmount: '0.00',
      grossAmount: '100.00',
      isCreditNote: true,
      originalInvoiceId: orig.id,
      allocations: [
        { tripId: tripC, category: 'FUEL', allocatedNetAmount: '100.00', allocatedTaxAmount: '0.00', allocatedGrossAmount: '100.00', postToLedger: false },
      ],
    }).expect(409);
    assert.equal(badTripRes.body.code, 'CORRECTION_TRIP_MISMATCH');

    // 3) Allocation total mismatch (invoice 200, allocation sum 150) -> 409 CORRECTION_ALLOCATION_TOTAL_MISMATCH
    const sumMisRes = await server.post(`${api}/finance/invoices/reconcile`).set(carrierOwner).send({
      requestKey: randomUUID(),
      documentId: unallocCnDoc,
      direction: 'PAYABLE',
      issuerName: 'Alloc Vendor GmbH',
      invoiceNumber: `ALC-SUMMIS-${suf}`,
      invoiceDate: '2026-12-06',
      currency: 'EUR',
      taxBasis: 'NET',
      netAmount: '200.00',
      taxAmount: '0.00',
      grossAmount: '200.00',
      isCreditNote: true,
      originalInvoiceId: orig.id,
      allocations: [
        { tripId: tripB, category: 'FUEL', allocatedNetAmount: '150.00', allocatedTaxAmount: '0.00', allocatedGrossAmount: '150.00', postToLedger: false },
      ],
    }).expect(409);
    assert.equal(sumMisRes.body.code, 'CORRECTION_ALLOCATION_TOTAL_MISMATCH');

    // 4) Multiple credit notes exceeding per-trip allocation limit (Trip B limit = 500; CN1=300 OK, CN2=250 -> 409!)
    const cnB1Doc = await uploadDoc('Alloc CN B1');
    const cnB1 = documentInvoiceViewSchema.parse(
      (await server.post(`${api}/finance/invoices/reconcile`).set(carrierOwner).send({
        requestKey: randomUUID(),
        documentId: cnB1Doc,
        direction: 'PAYABLE',
        issuerName: 'Alloc Vendor GmbH',
        invoiceNumber: `ALC-CNB1-${suf}`,
        invoiceDate: '2026-12-06',
        currency: 'EUR',
        taxBasis: 'NET',
        netAmount: '300.00',
        taxAmount: '0.00',
        grossAmount: '300.00',
        isCreditNote: true,
        originalInvoiceId: orig.id,
        allocations: [
          { tripId: tripB, category: 'FUEL', allocatedNetAmount: '300.00', allocatedTaxAmount: '0.00', allocatedGrossAmount: '300.00', postToLedger: false },
        ],
      }).expect(201)).body,
    );
    const cnB2Doc = await uploadDoc('Alloc CN B2');
    const cnB2Res = await server.post(`${api}/finance/invoices/reconcile`).set(carrierOwner).send({
      requestKey: randomUUID(),
      documentId: cnB2Doc,
      direction: 'PAYABLE',
      issuerName: 'Alloc Vendor GmbH',
      invoiceNumber: `ALC-CNB2-${suf}`,
      invoiceDate: '2026-12-07',
      currency: 'EUR',
      taxBasis: 'NET',
      netAmount: '250.00',
      taxAmount: '0.00',
      grossAmount: '250.00',
      isCreditNote: true,
      originalInvoiceId: orig.id,
      allocations: [
        { tripId: tripB, category: 'FUEL', allocatedNetAmount: '250.00', allocatedTaxAmount: '0.00', allocatedGrossAmount: '250.00', postToLedger: false },
      ],
    }).expect(409);
    assert.equal(cnB2Res.body.code, 'CREDIT_NOTE_TRIP_LIMIT_EXCEEDED');

    // 5) Concurrent correction attempts on Trip A (limit = 700; two parallel 400.00 CNs -> EXACTLY 1 succeeds, 1 fails!)
    const raceDoc1 = await uploadDoc('Alloc Race 1');
    const raceDoc2 = await uploadDoc('Alloc Race 2');
    const [r1, r2] = await Promise.all([
      server.post(`${api}/finance/invoices/reconcile`).set(carrierOwner).send({
        requestKey: randomUUID(),
        documentId: raceDoc1,
        direction: 'PAYABLE',
        issuerName: 'Alloc Vendor GmbH',
        invoiceNumber: `ALC-RC1-${suf}`,
        invoiceDate: '2026-12-07',
        currency: 'EUR',
        taxBasis: 'NET',
        netAmount: '400.00',
        taxAmount: '0.00',
        grossAmount: '400.00',
        isCreditNote: true,
        originalInvoiceId: orig.id,
        allocations: [
          { tripId: tripA, category: 'FUEL', allocatedNetAmount: '400.00', allocatedTaxAmount: '0.00', allocatedGrossAmount: '400.00', postToLedger: false },
        ],
      }),
      server.post(`${api}/finance/invoices/reconcile`).set(carrierOwner).send({
        requestKey: randomUUID(),
        documentId: raceDoc2,
        direction: 'PAYABLE',
        issuerName: 'Alloc Vendor GmbH',
        invoiceNumber: `ALC-RC2-${suf}`,
        invoiceDate: '2026-12-07',
        currency: 'EUR',
        taxBasis: 'NET',
        netAmount: '400.00',
        taxAmount: '0.00',
        grossAmount: '400.00',
        isCreditNote: true,
        originalInvoiceId: orig.id,
        allocations: [
          { tripId: tripA, category: 'FUEL', allocatedNetAmount: '400.00', allocatedTaxAmount: '0.00', allocatedGrossAmount: '400.00', postToLedger: false },
        ],
      }),
    ]);
    const raceStatuses = [r1.status, r2.status].sort();
    assert.deepEqual(raceStatuses, [201, 409]);
    const loser = r1.status === 409 ? r1 : r2;
    assert.ok(['CREDIT_NOTE_TRIP_LIMIT_EXCEEDED', 'OPERATIONS_CONCURRENT'].includes(loser.body.code), `Unexpected loser code: ${loser.body.code}`);
    const winningCnId = r1.status === 201 ? r1.body.id : r2.body.id;

    // Verify real outstanding balance: 1,200 - 300 (Trip B) - 400 (Trip A) = 500.00 EUR!
    const listMid = (await server.get(`${api}/finance/invoices`).set(carrierOwner).expect(200)).body as Array<Record<string, unknown>>;
    assert.equal(listMid.find(x => x.id === orig.id)!.outstandingAmount, '500.00');

    // Void both active credit notes and the original invoice before replacement
    await server.post(`${api}/finance/invoices/${cnB1.id}/void`).set(carrierOwner).send({ reason: 'Yenileme hazırlığı B1' }).expect(200);
    await server.post(`${api}/finance/invoices/${winningCnId}/void`).set(carrierOwner).send({ reason: 'Yenileme hazırlığı A' }).expect(200);
    await server.post(`${api}/finance/invoices/${orig.id}/void`).set(carrierOwner).send({ reason: 'Tahsisli yenileme faturası' }).expect(200);

    // 6) Allocated VOIDED original + UNALLOCATED replacement -> MUST reject (409 CORRECTION_ALLOCATION_REQUIRED)
    const replDoc = await uploadDoc('Alloc Repl 950');
    const unallocReplRes = await server.post(`${api}/finance/invoices/reconcile`).set(carrierOwner).send({
      requestKey: randomUUID(),
      documentId: replDoc,
      direction: 'PAYABLE',
      issuerName: 'Alloc Vendor GmbH',
      invoiceNumber: `ALC-UNREPL-${suf}`,
      invoiceDate: '2026-12-10',
      currency: 'EUR',
      taxBasis: 'NET',
      netAmount: '950.00',
      taxAmount: '0.00',
      grossAmount: '950.00',
      isCreditNote: false,
      originalInvoiceId: orig.id,
      allocations: [],
    }).expect(409);
    assert.equal(unallocReplRes.body.code, 'CORRECTION_ALLOCATION_REQUIRED');

    // 7) Valid allocated replacement matching Trip A (600) + Trip B (350) = 950.00 EUR -> 201!
    const replOk = documentInvoiceViewSchema.parse(
      (await server.post(`${api}/finance/invoices/reconcile`).set(carrierOwner).send({
        requestKey: randomUUID(),
        documentId: replDoc,
        direction: 'PAYABLE',
        issuerName: 'Alloc Vendor GmbH',
        invoiceNumber: `ALC-REPLOK-${suf}`,
        invoiceDate: '2026-12-10',
        dueDate: '2026-12-30',
        currency: 'EUR',
        taxBasis: 'NET',
        netAmount: '950.00',
        taxAmount: '0.00',
        grossAmount: '950.00',
        isCreditNote: false,
        originalInvoiceId: orig.id,
        allocations: [
          { tripId: tripA, category: 'FUEL', allocatedNetAmount: '600.00', allocatedTaxAmount: '0.00', allocatedGrossAmount: '600.00', postToLedger: false },
          { tripId: tripB, category: 'FUEL', allocatedNetAmount: '350.00', allocatedTaxAmount: '0.00', allocatedGrossAmount: '350.00', postToLedger: false },
        ],
      }).expect(201)).body,
    );
    assert.equal(replOk.allocations?.length, 2);
    const listEnd = (await server.get(`${api}/finance/invoices`).set(carrierOwner).expect(200)).body as Array<Record<string, unknown>>;
    assert.equal(listEnd.find(x => x.id === replOk.id)!.outstandingAmount, '950.00');

    // 8) Symmetric check: UNALLOCATED original + ALLOCATED credit note MUST fail closed (409 CORRECTION_ALLOCATION_MODE_MISMATCH)
    const unallocOrigDoc = await uploadDoc('Unalloc Orig 400');
    const unallocOrig = documentInvoiceViewSchema.parse(
      (await server.post(`${api}/finance/invoices/reconcile`).set(carrierOwner).send({
        requestKey: randomUUID(),
        documentId: unallocOrigDoc,
        direction: 'PAYABLE',
        issuerName: 'Alloc Vendor GmbH',
        invoiceNumber: `ALC-UORIG-${suf}`,
        invoiceDate: '2026-12-11',
        currency: 'EUR',
        taxBasis: 'NET',
        netAmount: '400.00',
        taxAmount: '0.00',
        grossAmount: '400.00',
        allocations: [],
      }).expect(201)).body,
    );
    const allocOnUnallocDoc = await uploadDoc('Alloc CN On Unalloc Orig');
    const modeMisRes = await server.post(`${api}/finance/invoices/reconcile`).set(carrierOwner).send({
      requestKey: randomUUID(),
      documentId: allocOnUnallocDoc,
      direction: 'PAYABLE',
      issuerName: 'Alloc Vendor GmbH',
      invoiceNumber: `ALC-MODEMIS-${suf}`,
      invoiceDate: '2026-12-11',
      currency: 'EUR',
      taxBasis: 'NET',
      netAmount: '100.00',
      taxAmount: '0.00',
      grossAmount: '100.00',
      isCreditNote: true,
      originalInvoiceId: unallocOrig.id,
      allocations: [
        { tripId: tripA, category: 'FUEL', allocatedNetAmount: '100.00', allocatedTaxAmount: '0.00', allocatedGrossAmount: '100.00', postToLedger: false },
      ],
    }).expect(409);
    assert.equal(modeMisRes.body.code, 'CORRECTION_ALLOCATION_MODE_MISMATCH');
  });

  await t.test('P0 actual refunds, reversal separation, concurrency & legacy undated payment resolution via HTTP', async () => {
    const uploadDoc = async (title: string) => {
      const c = documentCreateResponseSchema.parse(
        (await server.post(`${api}/documents`).set(carrierOwner).send({
          category: 'INVOICE',
          title,
          originalFileName: `${title.toLowerCase().replace(/[^a-z0-9]/g, '-')}.pdf`,
          mimeType: 'application/pdf',
          containsPersonalData: false,
          links: [],
        }).expect(201)).body,
      );
      const u = documentUploadResponseSchema.parse(
        (await server.post(`${api}${c.uploadPath.replace('/api/v1', '')}`)
          .set(carrierOwner)
          .set('Content-Type', 'application/pdf')
          .send(Buffer.from(`%PDF-1.4\n1 0 obj<<>>endobj\n% ${title}-${randomUUID()}\ntrailer<<>>\n%%EOF\n`))
          .expect(200)).body,
      );
      return u.document.id;
    };

    const cfStart = (await server.get(`${api}/finance/fleet/cash-flow?from=2026-11-01&to=2026-11-30&currency=EUR`).set(carrierOwner).expect(200)).body;

    // A) Invoice with 450.00 EUR payment: test excess, duplicate idempotency, concurrent refunds, cross-tenant & reversal lock
    const doc1 = await uploadDoc('Refund Matrix Orig');
    const proofDoc = await uploadDoc('Refund Bank Receipt');
    const inv1 = documentInvoiceViewSchema.parse(
      (await server.post(`${api}/finance/invoices/reconcile`).set(carrierOwner).send({
        requestKey: randomUUID(),
        documentId: doc1,
        direction: 'PAYABLE',
        issuerName: 'Refund Vendor GmbH',
        invoiceNumber: `RF-M1-${suf}`,
        invoiceDate: '2026-11-02',
        dueDate: '2026-11-30',
        currency: 'EUR',
        taxBasis: 'NET',
        netAmount: '450.00',
        taxAmount: '0.00',
        grossAmount: '450.00',
        allocations: [],
      }).expect(201)).body,
    );
    await server.post(`${api}/finance/invoices/${inv1.id}/payments`).set(carrierOwner).send({
      requestKey: randomUUID(),
      paymentAmount: '450.00',
      paidOn: '2026-11-05',
      paymentProofDocumentId: proofDoc,
    }).expect(200);
    const [p1] = (await server.get(`${api}/finance/invoices/${inv1.id}/payments`).set(carrierOwner).expect(200)).body as Array<{ id: string }>;

    // Exceeding payment rejected (409 REFUND_EXCEEDS_PAYMENT)
    const tooBig = await server.post(`${api}/finance/invoices/${inv1.id}/payments/${p1.id}/refunds`).set(carrierOwner).send({
      requestKey: randomUUID(),
      amount: '450.01',
      currency: 'EUR',
      refundedOn: '2026-11-10',
      reason: 'Aşım testi',
    }).expect(409);
    assert.equal(tooBig.body.code, 'REFUND_EXCEEDS_PAYMENT');

    // Currency mismatch rejected (409 REFUND_CURRENCY_MISMATCH)
    const badCur = await server.post(`${api}/finance/invoices/${inv1.id}/payments/${p1.id}/refunds`).set(carrierOwner).send({
      requestKey: randomUUID(),
      amount: '100.00',
      currency: 'TRY',
      refundedOn: '2026-11-10',
      reason: 'Para birimi uyumsuzluğu',
    }).expect(409);
    assert.equal(badCur.body.code, 'REFUND_CURRENCY_MISMATCH');

    // Cross-tenant refund attempt rejected (404)
    await server.post(`${api}/finance/invoices/${inv1.id}/payments/${p1.id}/refunds`).set(rivalOwner).send({
      requestKey: randomUUID(),
      amount: '50.00',
      currency: 'EUR',
      refundedOn: '2026-11-10',
      reason: 'Yetkisiz kiracı',
    }).expect(404);

    // Concurrent race: two parallel 300.00 EUR refunds on 450.00 EUR payment -> EXACTLY [201, 409]!
    const raceKey1 = randomUUID();
    const raceKey2 = randomUUID();
    const [rf1, rf2] = await Promise.all([
      server.post(`${api}/finance/invoices/${inv1.id}/payments/${p1.id}/refunds`).set(carrierOwner).send({
        requestKey: raceKey1,
        amount: '300.00',
        currency: 'EUR',
        refundedOn: '2026-11-10',
        reason: 'Eşzamanlı iade 1',
        proofDocumentId: proofDoc,
      }),
      server.post(`${api}/finance/invoices/${inv1.id}/payments/${p1.id}/refunds`).set(carrierOwner).send({
        requestKey: raceKey2,
        amount: '300.00',
        currency: 'EUR',
        refundedOn: '2026-11-10',
        reason: 'Eşzamanlı iade 2',
        proofDocumentId: proofDoc,
      }),
    ]);
    assert.deepEqual([rf1.status, rf2.status].sort(), [201, 409]);
    const winnerKey = rf1.status === 201 ? raceKey1 : raceKey2;
    const winnerId = rf1.status === 201 ? rf1.body.id : rf2.body.id;

    // Duplicate idempotent replay returns same refund without double-counting
    const replay = await server.post(`${api}/finance/invoices/${inv1.id}/payments/${p1.id}/refunds`).set(carrierOwner).send({
      requestKey: winnerKey,
      amount: '300.00',
      currency: 'EUR',
      refundedOn: '2026-11-10',
      reason: 'Eşzamanlı iade tekrarı',
      proofDocumentId: proofDoc,
    }).expect(201);
    assert.equal(replay.body.id, winnerId);
    const refundsList = (await server.get(`${api}/finance/invoices/${inv1.id}/payments/${p1.id}/refunds`).set(carrierOwner).expect(200)).body as Array<{ amount: string }>;
    assert.equal(refundsList.length, 1);
    assert.equal(refundsList[0].amount, '300.00');

    // Reversing a payment that already has an actual refund MUST fail closed (409 PAYMENT_HAS_REFUNDS)!
    const revBlocked = await server.patch(`${api}/finance/invoices/${inv1.id}/payments/${p1.id}/reversal`)
      .set(carrierOwner)
      .send({ reason: 'İadeli ödemeyi tersleme denemesi' })
      .expect(409);
    assert.equal(revBlocked.body.code, 'PAYMENT_HAS_REFUNDS');

    // B) Erroneous payment reversal is distinct from actual refund!
    const doc2 = await uploadDoc('Erroneous Payment Orig');
    const inv2 = documentInvoiceViewSchema.parse(
      (await server.post(`${api}/finance/invoices/reconcile`).set(carrierOwner).send({
        requestKey: randomUUID(),
        documentId: doc2,
        direction: 'PAYABLE',
        issuerName: 'Erroneous Vendor GmbH',
        invoiceNumber: `RF-ERR-${suf}`,
        invoiceDate: '2026-11-03',
        currency: 'EUR',
        taxBasis: 'NET',
        netAmount: '120.00',
        taxAmount: '0.00',
        grossAmount: '120.00',
        allocations: [],
      }).expect(201)).body,
    );
    await server.post(`${api}/finance/invoices/${inv2.id}/payments`).set(carrierOwner).send({
      requestKey: randomUUID(),
      paymentAmount: '120.00',
      paidOn: '2026-11-06',
    }).expect(200);
    const [pErr] = (await server.get(`${api}/finance/invoices/${inv2.id}/payments`).set(carrierOwner).expect(200)).body as Array<{ id: string }>;
    await server.patch(`${api}/finance/invoices/${inv2.id}/payments/${pErr.id}/reversal`)
      .set(carrierOwner)
      .send({ reason: 'Yanlışlıkla girilen mükerrer kayıt' })
      .expect(200);

    // Refunding an erroneously reversed payment MUST fail (409 PAYMENT_ALREADY_REVERSED)!
    const rfOnRev = await server.post(`${api}/finance/invoices/${inv2.id}/payments/${pErr.id}/refunds`).set(carrierOwner).send({
      requestKey: randomUUID(),
      amount: '120.00',
      currency: 'EUR',
      refundedOn: '2026-11-11',
      reason: 'Terslenmiş ödemeye iade denemesi',
    }).expect(409);
    assert.equal(rfOnRev.body.code, 'PAYMENT_ALREADY_REVERSED');

    // Verify November cash flow: inv1 (+450 outflow, +300 refund inflow, net -150), inv2 erroneous payment excluded (0)!
    const cfNov = (await server.get(`${api}/finance/fleet/cash-flow?from=2026-11-01&to=2026-11-30&currency=EUR`).set(carrierOwner).expect(200)).body;
    assert.equal((Number(cfNov.totalPaid) - Number(cfStart.totalPaid)).toFixed(2), '450.00');
    assert.equal((Number(cfNov.totalCollected) - Number(cfStart.totalCollected)).toFixed(2), '300.00');
    assert.equal((Number(cfNov.totalRefundsReceived) - Number(cfStart.totalRefundsReceived ?? 0)).toFixed(2), '300.00');
    assert.equal((Number(cfNov.netCashFlow) - Number(cfStart.netCashFlow)).toFixed(2), '-150.00');

    // C) Legacy undated payment resolution (never fabricate dates or silently reset paidAmount!)
    const legacyDoc = await uploadDoc('Legacy Undated Invoice');
    const legacyReplDoc = await uploadDoc('Legacy Replacement Invoice');
    const legacyInv = documentInvoiceViewSchema.parse(
      (await server.post(`${api}/finance/invoices/reconcile`).set(carrierOwner).send({
        requestKey: randomUUID(),
        documentId: legacyDoc,
        direction: 'PAYABLE',
        issuerName: 'Legacy Vendor GmbH',
        invoiceNumber: `RF-LEG-${suf}`,
        invoiceDate: '2026-11-01',
        currency: 'EUR',
        taxBasis: 'NET',
        netAmount: '500.00',
        taxAmount: '0.00',
        grossAmount: '500.00',
        allocations: [],
      }).expect(201)).body,
    );
    // Simulate pre-36th-migration legacy row: paidAmount=300.00 with zero DocumentInvoicePayment rows!
    await db.documentInvoice.update({
      where: { id: legacyInv.id },
      data: { paidAmount: '300.0000', paymentStatus: 'PARTIALLY_PAID' },
    });
    await server.post(`${api}/finance/invoices/${legacyInv.id}/void`).set(carrierOwner).send({ reason: 'Eski fatura yenileme denemesi' }).expect(200);

    // Replacement MUST reject with explicit actionable legacy error (409 ORIGINAL_INVOICE_HAS_LEGACY_UNDATED_PAYMENTS)
    const legBlocked = await server.post(`${api}/finance/invoices/reconcile`).set(carrierOwner).send({
      requestKey: randomUUID(),
      documentId: legacyReplDoc,
      direction: 'PAYABLE',
      issuerName: 'Legacy Vendor GmbH',
      invoiceNumber: `RF-LEGR-${suf}`,
      invoiceDate: '2026-11-12',
      currency: 'EUR',
      taxBasis: 'NET',
      netAmount: '500.00',
      taxAmount: '0.00',
      grossAmount: '500.00',
      isCreditNote: false,
      originalInvoiceId: legacyInv.id,
      allocations: [],
    }).expect(409);
    assert.equal(legBlocked.body.code, 'ORIGINAL_INVOICE_HAS_LEGACY_UNDATED_PAYMENTS');

    // Missing proof or date fails validation (400)
    await server.post(`${api}/finance/invoices/${legacyInv.id}/legacy-payments/resolve`).set(carrierOwner).send({
      requestKey: randomUUID(),
      amount: '300.00',
      paidOn: '2026-11-03',
      note: 'Kanıt eksik denemesi',
    }).expect(400);

    // Resolve with real date + active proof document -> paidAmount stays 300.00, legacyUndated drops to 0.00!
    const resolvedInv = documentInvoiceViewSchema.parse(
      (await server.post(`${api}/finance/invoices/${legacyInv.id}/legacy-payments/resolve`).set(carrierOwner).send({
        requestKey: randomUUID(),
        amount: '300.00',
        paidOn: '2026-11-03',
        proofDocumentId: proofDoc,
        note: 'Banka dekontu ile doğrulandı',
      }).expect(200)).body,
    );
    assert.equal(resolvedInv.paidAmount, '300.00');
    assert.equal(resolvedInv.legacyUndatedPaidAmount, '0.00');

    // Reversing a LEGACY_RESOLVED row must NOT silently reset paidAmount to 0.00 — it restores legacyUndatedPaidAmount!
    const [legPay1] = (await server.get(`${api}/finance/invoices/${legacyInv.id}/payments`).set(carrierOwner).expect(200)).body as Array<{ id: string; sourceKind: string }>;
    assert.equal(legPay1.sourceKind, 'LEGACY_RESOLVED');
    const afterLegRev = documentInvoiceViewSchema.parse(
      (await server.patch(`${api}/finance/invoices/${legacyInv.id}/payments/${legPay1.id}/reversal`)
        .set(carrierOwner)
        .send({ reason: 'Yanlış tarih düzeltmesi' })
        .expect(200)).body,
    );
    assert.equal(afterLegRev.paidAmount, '300.00', 'Reversing legacy resolution must NOT silently wipe paidAmount');
    assert.equal(afterLegRev.legacyUndatedPaidAmount, '300.00');

    // Re-resolve with true date & refund full 300.00 EUR -> replacement now succeeds cleanly!
    await server.post(`${api}/finance/invoices/${legacyInv.id}/legacy-payments/resolve`).set(carrierOwner).send({
      requestKey: randomUUID(),
      amount: '300.00',
      paidOn: '2026-11-04',
      proofDocumentId: proofDoc,
      note: 'Doğru banka dekont tarihi',
    }).expect(200);
    const legPayments2 = (await server.get(`${api}/finance/invoices/${legacyInv.id}/payments`).set(carrierOwner).expect(200)).body as Array<{ id: string; reversedAt: string | null }>;
    const activeLegPay = legPayments2.find(p => !p.reversedAt)!;
    await server.post(`${api}/finance/invoices/${legacyInv.id}/payments/${activeLegPay.id}/refunds`).set(carrierOwner).send({
      requestKey: randomUUID(),
      amount: '300.00',
      currency: 'EUR',
      refundedOn: '2026-11-12',
      reason: 'Eski faturanın tam nakit iadesi',
      proofDocumentId: proofDoc,
    }).expect(201);

    const legReplOk = documentInvoiceViewSchema.parse(
      (await server.post(`${api}/finance/invoices/reconcile`).set(carrierOwner).send({
        requestKey: randomUUID(),
        documentId: legacyReplDoc,
        direction: 'PAYABLE',
        issuerName: 'Legacy Vendor GmbH',
        invoiceNumber: `RF-LEGR-OK-${suf}`,
        invoiceDate: '2026-11-13',
        dueDate: '2026-11-30',
        currency: 'EUR',
        taxBasis: 'NET',
        netAmount: '500.00',
        taxAmount: '0.00',
        grossAmount: '500.00',
        isCreditNote: false,
        originalInvoiceId: legacyInv.id,
        allocations: [],
      }).expect(201)).body,
    );
    assert.equal(legReplOk.paidAmount, '0.00');
  });
  await t.test('maintenance reconciles only active scoped costs and can downgrade without losing history', async () => {
    const path = api + '/vehicles/' + tractor.id;
    const actor = await db.user.findUniqueOrThrow({ where: { email: carrierOwnerEmail } });
    const cost = await db.financeEntry.create({ data: {
      id: randomUUID(), organizationId: carrier.id, tripId: trip2.id, actorId: actor.id,
      category: categoryQueryVariants('MAINT')[0], kind: 'COST', amount: '123.4500', currency: 'EUR',
      transactionOn: new Date('2026-11-12'), details: {},
    } });
    const patch = (serviceEntry: object) => server.patch(path).set(carrierOwner).send({serviceEntry});
    const service = { date: '2026-11-12', work:'Maintenance', parts:'Filter', intervalDays:null };
    const orderId = randomUUID();
    await patch({...service,orderId,dueKm:1000}).expect(200);
    const linked = {...service,completes:orderId,maintenanceExpenseId:cost.id};
    await server.patch(path).set(carrierDispatcher).send({serviceEntry:linked}).expect(403);
    await server.patch(path).set(rivalOwner).send({serviceEntry:linked}).expect(404);
    await patch(linked).expect(200);
    const detail = async () => vehicleSchema.parse((await server.get(path).set(carrierOwner).expect(200)).body);
    assert.equal((await detail()).serviceLog?.at(-1)?.maintenanceExpenseId,cost.id);
    assert.ok(!(await server.get(path).set(carrierViewer).expect(200)).text.includes(cost.id));
    await patch({...service,maintenanceExpenseId:cost.id}).expect(409);
    const current = await db.financeEntry.findUniqueOrThrow({where:{id:cost.id}});
    assert.equal(current.amount.toFixed(4),'123.4500');
    assert.equal(current.currency,'EUR');
    await db.financeEntry.update({where:{id:cost.id},data:{
      reversedAt:new Date(),reversalReason:'Test reversal',reversedBy:actor.id,
    }});
    assert.equal((await detail()).serviceLog?.at(-1)?.maintenanceExpenseId,undefined);
    const raw = await db.vehicle.findUniqueOrThrow({where:{id:tractor.id}});
    assert.equal((raw.serviceLog.at(-1) as typeof linked).maintenanceExpenseId,cost.id);

    // Exercise the documented downgrade projection only on a disposable fixture.
    const oldEntry = z.strictObject({
      date:z.iso.date(), work:z.string().trim().min(1).max(180),
      parts:z.string().trim().max(120), intervalDays:z.int().min(1).max(3650).nullable(),
    });
    const archive = vehicleSchema.parse((await detail())).serviceLog!;
    assert.equal(oldEntry.array().safeParse(archive).success,false);
    const legacy = archive.filter(row=>!row.orderId).map(({date,work,parts,intervalDays})=>
      oldEntry.parse({date,work,parts,intervalDays}));
    assert.deepEqual(legacy.at(-1),service);
    await assert.rejects(db.$transaction(async tx=>{
      const downgraded = await tx.vehicle.update({ where:{id:tractor.id},data:{serviceLog:{set:legacy}} });
      assert.deepEqual(oldEntry.array().parse(downgraded.serviceLog),legacy);
      throw new Error('ROLLBACK_FIXTURE');
    }),/ROLLBACK_FIXTURE/);
    assert.deepEqual((await db.vehicle.findUniqueOrThrow({where:{id:tractor.id}})).serviceLog,raw.serviceLog);
  });
});
