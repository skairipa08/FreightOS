import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  PdfParserLimitError,
  buildAmendedCmrRevision,
  buildBoundedInvoiceExternalRef,
  computeCmrRevisionContentHash,
  computeInvoicePaymentStatus,
  computeWaitDisputeTotals,
  evaluateEcmrLegalStatus,
  evaluateRequirementRules,
  extractPdfText,
  hasOverlappingWaitInterval,
  sanitizeEpodGeo,
  validateEpodSubmission,
  validateFileMagicBytes,
  validateInvoiceAllocations,
  validateInvoiceTotals,
} from '@freightos/documents';
import type { CmrDocumentView, CmrParticulars, CmrRevisionView } from '@freightos/contracts';
import { evaluateEligibility, type MatchingDriverInput, type MatchingListingInput, type MatchingVehicleInput } from '@freightos/matching';
import { deflateSync, inflateSync } from 'node:zlib';
import { generateCmrPdf } from '../src/cmr-pdf';
import { readConfig } from '../src/config';
import { DocumentExtractionProvider } from '../src/extraction-provider';
import {
  LocalPrivateStorageProvider,
  S3CompatibleStorageProvider,
  UnconfiguredMalwareScanner,
  assertPrivateStorageRoot, safeAttachmentName,
  resolveContainedStoragePath,
} from '../src/storage-provider';

function makeParticulars(overrides: Partial<CmrParticulars> = {}): CmrParticulars {
  return {
    placeOfIssue: 'İstanbul',
    dateOfIssue: '2026-12-14',
    consignor: {
      name: 'Boğaziçi Şekerleme A.Ş.',
      address: 'İkitelli OSB Mah. No:12',
      city: 'İstanbul',
      postalCode: '34490',
      country: 'TR',
      taxOrRegNo: 'TR1234567890',
      contact: '+90 212 000 0000',
    },
    carrier: {
      name: 'München Güney Taşımacılık GmbH',
      address: 'Industriestraße 44',
      city: 'München',
      postalCode: '80331',
      country: 'DE',
      taxOrRegNo: 'DE99887766',
      contact: '+49 89 000000',
    },
    placeOfTakingOver: 'İstanbul, TR',
    dateOfTakingOver: '2026-12-15',
    placeOfDelivery: 'München, DE',
    consignee: {
      name: 'Süddeutsche Handel GmbH',
      address: 'Großmarktstraße 7',
      city: 'München',
      postalCode: '81371',
      country: 'DE',
      taxOrRegNo: 'DE11223344',
      contact: '',
    },
    goodsNatureAndMethodOfPacking: 'Paletli makine parçaları · Çelik kasa',
    numberOfPackages: 24,
    marksAndNumbers: 'FR-TR-DE-2026',
    grossWeightKg: 18500,
    volumeM3: 68,
    carrierChargesAndTerms: '3450.00 EUR Peşin / Prepaid',
    customsAndFormalitiesInstructions: 'T1 transit beyannamesi Kapıkule çıkışı',
    cmrConventionParamountStatement: true,
    dangerousGoods: { isDangerousGoods: false },
    cashOnDeliveryAmount: '500.00',
    cashOnDeliveryCurrency: 'EUR',
    declaredValueAmount: '45000.00',
    declaredValueCurrency: 'EUR',
    agreedFreightAmount: '3450.00',
    agreedFreightCurrency: 'EUR',
    agreedDeliveryTimeLimit: '2026-12-19',
    transshipmentProhibited: true,
    attachedDocumentsList: ['Fatura-2026-01.pdf', 'ATR-Belgesi.pdf'],
    specialAgreements: 'Sıcaklık kontrollü değildir, kuru yük.',
    reservationsAndObservations: 'Çekince yok / Keine Vorbehalte',
    vehicleRegistrationPlate: '34 FRT 10',
    trailerRegistrationPlate: '34 TRL 99',
    driverName: 'Şükrü Çağlar',
    ...overrides,
  };
}

describe('Sprint 10 · Documents Unit Tests', () => {
  it('classifies local text for human review without matching incidental substrings', async () => {
    const provider = new DocumentExtractionProvider();
    for (const [text, expected] of [
      ['e-CMR Consignor', 'CMR'], ['Gönderen: Firma\nİrsaliye', 'WAYBILL'],
      ['Gönderen: Firma\nFatura', 'INVOICE'], ['Diesel Rechnung', 'FUEL_RECEIPT'],
      ['ehliyet', 'DRIVER_LICENSE'], ['ADR sertifika', 'ADR_CERTIFICATE'],
      ['Adresse Certificate', null], ['Unfuelled', null],
    ] as const) {
      const result = await provider.extract({ bytes: Buffer.from(text), mimeType: 'text/plain', input: { preferFixture: false } });
      assert.equal(result.detectedCategory, expected);
      assert.equal(result.status, 'NEEDS_REVIEW');
    }
  });
  it('validates file magic bytes, rejects mismatched MIME, empty payloads and >10MB uploads', () => {
    const pdfBytes = new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n');
    assert.equal(validateFileMagicBytes(pdfBytes, 'application/pdf').valid, true);
    assert.equal(validateFileMagicBytes(pdfBytes, 'image/png').valid, false);

    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    assert.equal(validateFileMagicBytes(pngBytes, 'image/png').valid, false);

    const jpgBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    assert.equal(validateFileMagicBytes(jpgBytes, 'image/jpeg').valid, false);

    const webpBytes = new TextEncoder().encode('RIFF1234WEBP');
    assert.equal(validateFileMagicBytes(webpBytes, 'image/webp').valid, false);

    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
    assert.equal(validateFileMagicBytes(png, 'image/png').valid, true);
    png.writeUInt32BE(100000, 16);
    assert.equal(validateFileMagicBytes(png, 'image/png').valid, false);
    for (const payload of ['%PDF-1.4', '%PDF-1.4\n1 0 obj << /J#53() >> endobj\n%%EOF']) {
      assert.equal(validateFileMagicBytes(Buffer.from(payload), 'application/pdf').valid, false);
    }
    const exePretendingPdf = new Uint8Array([0x4d, 0x5a, 0x90, 0x00]); // MZ header
    assert.equal(validateFileMagicBytes(exePretendingPdf, 'application/pdf').valid, false);
    const elfPretendingPdf = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01]); // ELF header
    assert.equal(validateFileMagicBytes(elfPretendingPdf, 'application/pdf').valid, false);
    const htmlPretendingPdf = new TextEncoder().encode('<!DOCTYPE html><html></html>');
    assert.equal(validateFileMagicBytes(htmlPretendingPdf, 'application/pdf').valid, false);
    assert.equal(validateFileMagicBytes(new Uint8Array(0), 'application/pdf').reason, 'EMPTY_FILE_CONTENT');

    const exact10Mb = new Uint8Array(10 * 1024 * 1024);
    exact10Mb.fill(0x20);
    exact10Mb.set(pdfBytes);
    assert.equal(validateFileMagicBytes(exact10Mb, 'application/pdf').valid, true);

    const oversized = new Uint8Array(10 * 1024 * 1024 + 1);
    oversized.set([0x25, 0x50, 0x44, 0x46, 0x2d]);
    assert.equal(validateFileMagicBytes(oversized, 'application/pdf').reason, 'FILE_EXCEEDS_10MB_LIMIT');

    // Null byte beyond 64KB in text/plain must still be rejected as binary
    const lateNullText = new Uint8Array(70_000).fill(0x41);
    lateNullText[68_000] = 0x00;
    assert.equal(validateFileMagicBytes(lateNullText, 'text/plain').valid, false);
  });

  it('blocks path traversal, rejects public storage roots, enforces quarantine and unconfigured S3 status', async () => {
    const tmpRoot = mkdtempSync(join(tmpdir(), 'freightos-storage-unit-'));
    try {
      assert.throws(() => assertPrivateStorageRoot('/repo/apps/web/public/uploads'));
      assert.throws(() => resolveContainedStoragePath(tmpRoot, '../etc/passwd'));
      assert.throws(() => resolveContainedStoragePath(tmpRoot, '..\\evil.pdf'));
      assert.throws(() => resolveContainedStoragePath(tmpRoot, 'org/evil\0.pdf'));
      assert.throws(() => resolveContainedStoragePath(tmpRoot, 'org/../../secret.pdf'));
      assert.throws(() => resolveContainedStoragePath(tmpRoot, '/absolute/path.pdf'));

      const local = LocalPrivateStorageProvider.forRoot(tmpRoot);
      assert.equal(safeAttachmentName('../file.pdf.exe', 'application/pdf'), '___file_pdf.pdf');
      assert.equal(safeAttachmentName('CON.exe', 'text/plain'), 'document.txt');
      symlinkSync(tmpRoot, join(tmpRoot, 'linked'), 'junction');
      await assert.rejects(local.put('linked/demo.txt', Buffer.from('data'), 'text/plain'));
      await assert.rejects(local.get('linked/demo.txt'));
      for (const key of ['org/a:stream', 'org/con.txt', 'org/a.', 'org/../doc']) {
        assert.throws(() => resolveContainedStoragePath(tmpRoot, key));
      }
      const key = `org/${randomUUID()}/2026-12/${randomUUID()}.txt`;
      const payload = new TextEncoder().encode('confidential freight document');
      await local.put(key, payload, 'text/plain');
      assert.equal(await local.exists(key), true);
      assert.equal((await local.get(key)).toString('utf8'), 'confidential freight document');
      await local.delete(key);
      assert.equal(await local.exists(key), false);

      const s3 = new S3CompatibleStorageProvider();
      const s3Health = await s3.healthStatus();
      assert.equal(s3Health.available, false);
      assert.equal(s3Health.status, 'BLOCKED_EXTERNAL_PROVIDER');
      await assert.rejects(() => s3.put(key, payload, 'text/plain'), /BLOCKED_EXTERNAL_PROVIDER/);

      const scanner = new UnconfiguredMalwareScanner();
      const scanRes = await scanner.scan(payload, 'text/plain');
      assert.equal(scanRes.scanStatus, 'SCAN_UNAVAILABLE');
      assert.equal(scanRes.quarantined, true);
    } finally {
      rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('strictly enforces UNECE e-CMR legal validity and prevents carrying signatures across amendments', () => {
    const particulars = makeParticulars();

    // Draft is NEVER legally valid e-CMR
    const draftEval = evaluateEcmrLegalStatus({
      lifecycleStatus: 'DRAFT',
      isInternational: true,
      originCountry: 'TR',
      destinationCountry: 'DE',
      art5ProcedureAgreed: true,
      particulars,
      signaturesOnCurrentRevision: [
        { signerPartyRole: 'CONSIGNOR', signatureMethod: 'QUALIFIED_ESIGNATURE', providerVerificationStatus: 'VERIFIED' },
        { signerPartyRole: 'CARRIER', signatureMethod: 'QUALIFIED_ESIGNATURE', providerVerificationStatus: 'VERIFIED' },
      ],
    });
    assert.equal(draftEval.legalValidityStatus, 'DRAFT_NOT_VALID');

    // Domestic carriage is NEVER e-CMR Protocol valid
    const domesticEval = evaluateEcmrLegalStatus({
      lifecycleStatus: 'SIGNED',
      isInternational: false,
      originCountry: 'TR',
      destinationCountry: 'TR',
      art5ProcedureAgreed: true,
      particulars,
      signaturesOnCurrentRevision: [
        { signerPartyRole: 'CONSIGNOR', signatureMethod: 'QUALIFIED_ESIGNATURE', providerVerificationStatus: 'VERIFIED' },
        { signerPartyRole: 'CARRIER', signatureMethod: 'QUALIFIED_ESIGNATURE', providerVerificationStatus: 'VERIFIED' },
      ],
    });
    assert.equal(domesticEval.legalValidityStatus, 'NOT_LEGALLY_VALID_ECMR_DOMESTIC');

    // Non-contracting party (US) is NOT valid e-CMR
    const nonPartyEval = evaluateEcmrLegalStatus({
      lifecycleStatus: 'SIGNED',
      isInternational: true,
      originCountry: 'TR',
      destinationCountry: 'US',
      art5ProcedureAgreed: true,
      particulars,
      signaturesOnCurrentRevision: [
        { signerPartyRole: 'CONSIGNOR', signatureMethod: 'QUALIFIED_ESIGNATURE', providerVerificationStatus: 'VERIFIED' },
        { signerPartyRole: 'CARRIER', signatureMethod: 'QUALIFIED_ESIGNATURE', providerVerificationStatus: 'VERIFIED' },
      ],
    });
    assert.equal(nonPartyEval.legalValidityStatus, 'NOT_LEGALLY_VALID_ECMR_UNVERIFIED_COUNTRY');

    // Simple drawn / internal user approval is NOT legally valid e-CMR
    const simpleEval = evaluateEcmrLegalStatus({
      lifecycleStatus: 'SIGNED',
      isInternational: true,
      originCountry: 'TR',
      destinationCountry: 'DE',
      art5ProcedureAgreed: true,
      particulars,
      signaturesOnCurrentRevision: [
        { signerPartyRole: 'CONSIGNOR', signatureMethod: 'SIMPLE_DRAWN', providerVerificationStatus: 'VISUAL_CAPTURED' },
        { signerPartyRole: 'CARRIER', signatureMethod: 'USER_APPROVAL', providerVerificationStatus: 'INTERNAL_USER_CONFIRMED' },
      ],
    });
    assert.equal(simpleEval.legalValidityStatus, 'NOT_LEGALLY_VALID_ECMR_UNQUALIFIED_SIGNATURE');

    // Qualified TSP verified + contracting parties + Art 5 + Art 6 => LEGALLY_VALID_ECMR
    const validEval = evaluateEcmrLegalStatus({
      lifecycleStatus: 'SIGNED',
      isInternational: true,
      originCountry: 'TR',
      destinationCountry: 'DE',
      art5ProcedureAgreed: true,
      particulars,
      signaturesOnCurrentRevision: [
        { signerPartyRole: 'CONSIGNOR', signatureMethod: 'QUALIFIED_ESIGNATURE', providerVerificationStatus: 'VERIFIED' },
        { signerPartyRole: 'CARRIER', signatureMethod: 'QUALIFIED_ESIGNATURE', providerVerificationStatus: 'VERIFIED' },
      ],
    });
    assert.equal(validEval.legalValidityStatus, 'LEGALLY_VALID_ECMR');

    // Amendment creates new revision and carries 0 signatures
    const amended = buildAmendedCmrRevision({
      currentStatus: 'SIGNED',
      currentRevision: 1,
      nextParticulars: { ...particulars, grossWeightKg: 19200 },
      amendmentReason: 'Scale weight corrected at terminal',
    });
    assert.equal(amended.revisionNumber, 2);
    assert.equal(amended.nextStatus, 'AMENDED');
    assert.equal(amended.carriedSignatureCount, 0);
    assert.notEqual(amended.contentHash, computeCmrRevisionContentHash(particulars));
  });

  it('generates TR/EN/DE Unicode PDF, extracts text without rasterization, adds DRAFT watermark and redacts VIEWER amounts', async () => {
    const particulars = makeParticulars();
    const contentHash = computeCmrRevisionContentHash(particulars);
    const cmr: CmrDocumentView = {
      id: randomUUID(),
      organizationId: randomUUID(),
      tripId: randomUUID(),
      freightId: null,
      bookingId: null,
      documentId: null,
      cmrNumber: 'CMR-2026-TRDE01',
      status: 'DRAFT',
      legalValidityStatus: 'DRAFT_NOT_VALID',
      locale: 'tr',
      currentRevision: 1,
      art5ProcedureAgreed: false,
      art5AgreementAt: null,
      isInternational: true,
      originCountry: 'TR',
      destinationCountry: 'DE',
      cancelledAt: null,
      cancelledReason: null,
      version: 1,
      createdById: randomUUID(),
      createdAt: '2026-12-14T10:00:00.000Z',
      updatedAt: '2026-12-14T10:00:00.000Z',
    };
    const revision: CmrRevisionView = {
      id: randomUUID(),
      cmrId: cmr.id,
      revisionNumber: 1,
      particulars,
      contentHash,
      amendmentReason: null,
      createdById: cmr.createdById,
      createdAt: '2026-12-14T10:00:00.000Z',
    };

    const fullPdf = await generateCmrPdf({
      cmr,
      revision,
      signatures: [],
      redactCommercialAmounts: false,
    });
    assert.equal(validateFileMagicBytes(fullPdf, 'application/pdf').valid, true);

    const extractedFull = extractPdfText(fullPdf, compressed => new Uint8Array(inflateSync(compressed)));
    assert.ok(extractedFull.rawText.includes('Boğaziçi Şekerleme'));
    assert.ok(extractedFull.rawText.includes('München Güney Taşımacılık'));
    assert.ok(extractedFull.rawText.includes('Şükrü Çağlar'));
    assert.ok(extractedFull.rawText.includes('3450.00 EUR'));
    assert.ok(extractedFull.rawText.includes('TASLAK'));

    // VIEWER PDF redaction
    const redactedPdf = await generateCmrPdf({
      cmr,
      revision,
      signatures: [],
      redactCommercialAmounts: true,
    });
    const extractedRedacted = extractPdfText(redactedPdf, compressed => new Uint8Array(inflateSync(compressed)));
    assert.ok(extractedRedacted.rawText.includes('[REDACTED]'));
    assert.ok(!extractedRedacted.rawText.includes('3450.00'));
    assert.ok(!extractedRedacted.rawText.includes('45000.00'));

    // Extraction provider extracts text PDFs without rasterization and never fakes OCR confidence on PNG
    const extractor = new DocumentExtractionProvider();
    const invoicePdfText = await extractor.extract({
      bytes: fullPdf,
      mimeType: 'application/pdf',
      categoryHint: 'CMR',
      input: { preferFixture: false },
    });
    assert.equal(invoicePdfText.providerId, 'PDF_TEXT_EXTRACTOR');
    assert.equal(invoicePdfText.status, 'NEEDS_REVIEW');
    assert.ok(invoicePdfText.fields.every(f => f.engineConfidence === null));

    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    const ocrRes = await extractor.extract({
      bytes: pngBytes,
      mimeType: 'image/png',
      categoryHint: 'INVOICE',
      input: { preferFixture: false },
    });
    assert.equal(ocrRes.status, 'BLOCKED_ENGINE_UNAVAILABLE');
    assert.equal(ocrRes.errorCode, 'OCR_ENGINE_UNAVAILABLE');
    assert.equal(ocrRes.fields.length, 0);
  });

  it('enforces ePOD partial/refusal rules and strict GPS consent guard', () => {
    const stripped = sanitizeEpodGeo({ geoConsentGiven: false, geoLat: 41.01, geoLng: 28.97, geoAccuracyM: 12 });
    assert.equal(stripped.geoLat, null);
    assert.equal(stripped.geoLng, null);

    const badGeo = validateEpodSubmission({
      stopSequence: 1,
      deliveryStatus: 'DELIVERED_CLEAN',
      recipientName: 'Hans Weber',
      recipientRole: 'Warehouse Lead',
      deliveredAtUtc: '2026-12-18T12:00:00.000Z',
      geoConsentGiven: false,
      geoLat: 48.13,
      geoLng: 11.58,
      photos: [],
    });
    assert.equal(badGeo.valid, false);
    assert.ok(badGeo.errors.includes('EPOD_GEO_COORDINATES_REQUIRE_CONSENT'));

    const badRefusal = validateEpodSubmission({
      stopSequence: 1,
      deliveryStatus: 'REFUSED',
      recipientName: 'Hans Weber',
      recipientRole: 'Warehouse Lead',
      deliveredAtUtc: '2026-12-18T12:00:00.000Z',
      deliveredQuantity: 5,
      geoConsentGiven: false,
      photos: [],
    });
    assert.equal(badRefusal.valid, false);
    assert.ok(badRefusal.errors.includes('EPOD_REFUSAL_REASON_REQUIRED'));
    assert.ok(badRefusal.errors.includes('EPOD_REFUSED_MUST_NOT_HAVE_POSITIVE_DELIVERED_QTY'));

    const partialOk = validateEpodSubmission({
      stopSequence: 1,
      deliveryStatus: 'PARTIAL_DELIVERY',
      recipientName: 'Hans Weber',
      recipientRole: 'Warehouse Lead',
      deliveredAtUtc: '2026-12-18T12:00:00.000Z',
      expectedQuantity: 24,
      deliveredQuantity: 22,
      missingQuantity: 2,
      damagedQuantity: 1,
      reservations: '2 pallets missing, 1 box dented',
      geoConsentGiven: true,
      geoLat: 48.1351,
      geoLng: 11.582,
      photos: [],
    });
    assert.equal(partialOk.valid, true);
    assert.equal(partialOk.initialVerificationStatus, 'UNVERIFIED');
  });

  it('evaluates requirement rules against both todayUtc and plannedTransportDate and wires expired docs into matching', () => {
    const orgId = randomUUID();
    const driverId = randomUUID();
    const res = evaluateRequirementRules({
      rules: [
        {
          id: randomUUID(),
          organizationId: null,
          ruleKey: 'SYS_DRIVER_LICENSE',
          ruleVersion: 1,
          scopeKind: 'DRIVER',
          countryCode: null,
          requiredCategory: 'DRIVER_LICENSE',
          conditionExpr: {},
          expiringWarningDays: 30,
          legalSource: 'EU 2006/126/EC',
          effectiveFrom: '2026-01-01',
          isActive: true,
        },
        {
          id: randomUUID(),
          organizationId: null,
          ruleKey: 'SYS_DRIVER_ADR',
          ruleVersion: 1,
          scopeKind: 'DRIVER',
          countryCode: null,
          requiredCategory: 'ADR_CERTIFICATE',
          conditionExpr: { adrRequired: true },
          expiringWarningDays: 30,
          legalSource: 'UNECE ADR 8.2',
          effectiveFrom: '2026-01-01',
          isActive: true,
        },
      ],
      documents: [
        {
          id: randomUUID(),
          category: 'DRIVER_LICENSE',
          status: 'ACTIVE',
          verificationStatus: 'UNVERIFIED',
          verificationSourceLevel: 'NONE',
          validFrom: '2020-01-01',
          // Valid on todayUtc (2026-12-14), expires BEFORE plannedTransportDate (2026-12-22)!
          validUntil: '2026-12-18',
          currentVersionNumber: 1,
          links: [{ entityKind: 'DRIVER', entityId: driverId }],
        },
      ],
      context: {
        organizationId: orgId,
        todayUtc: '2026-12-14',
        plannedTransportDate: '2026-12-22',
        driver: { id: driverId },
        routeCountries: ['TR', 'DE'],
        adrRequired: true,
        isInternational: true,
      },
      evaluatedAtUtc: '2026-12-14T10:00:00.000Z',
    });

    assert.equal(res.overallStatus, 'BLOCKED_EXPIRED_OR_REJECTED');
    assert.equal(res.expiredCount, 1);
    assert.equal(res.missingCount, 1);
    assert.equal(res.items.find(i => i.requiredCategory === 'DRIVER_LICENSE')?.reasonCode, 'DOCUMENT_EXPIRES_BEFORE_PLANNED_TRANSPORT_DRIVER_LICENSE');

    // Matching eligibility check with expired ADR document
    const listing: MatchingListingInput = {
      id: randomUUID(),
      organizationId: randomUUID(),
      recipientId: null,
      owner: { id: randomUUID(), name: 'Shipper', verified: true },
      status: 'PUBLISHED',
      version: 1,
      publishedAt: '2026-12-14T08:00:00.000Z',
      saved: false,
      terms: {
        title: 'ADR Load',
        originCountry: 'TR',
        originCity: 'Istanbul',
        destinationCountry: 'DE',
        destinationCity: 'Munich',
        pickup: { start: '2026-12-18T08:00:00.000Z', end: '2026-12-18T12:00:00.000Z' },
        delivery: { start: '2026-12-21T08:00:00.000Z', end: '2026-12-21T16:00:00.000Z' },
        category: 'Chemicals',
        description: 'ADR cargo',
        weightKg: 15000,
        volumeM3: 40,
        pallets: 20,
        vehicleType: 'RIGID',
        trailerKind: null,
        mode: 'FTL',
        temperatureC: null,
        adr: true,
        equipment: 'Box',
        price: '3500.00',
        currency: 'EUR',
        taxBasis: 'NET',
        paymentDays: 30,
        deadline: '2026-12-17T18:00:00.000Z',
        conditions: null,
        originAddress: null,
        destinationAddress: null,
        contact: null,
        privateNote: null,
      },
    };
    const vehicle: MatchingVehicleInput = {
      id: randomUUID(),
      organizationId: orgId,
      plate: '34 ADR 01',
      type: 'RIGID',
      status: 'AVAILABLE',
      archivedAt: null,
      payloadKg: 18000,
      volumeM3: 45,
      pallets: 22,
      equipment: 'Box',
      adrCertified: true,
      adrVerifiedCertificate: true,
    };
    const driver: MatchingDriverInput = {
      id: driverId,
      organizationId: orgId,
      firstName: 'Ali',
      lastName: 'Kaya',
      status: 'AVAILABLE',
      archivedAt: null,
      licenseClass: 'CE',
      licenseExpires: '2028-01-01',
      adrCertified: false,
      adrCertificateExpired: true,
    };
    const elig = evaluateEligibility({
      listing,
      vehicle,
      trailer: null,
      driver,
      openTrips: [],
      options: { nowIso: '2026-12-14T10:00:00.000Z', organizationId: orgId },
    });
    assert.equal(elig.status, 'INELIGIBLE');
    assert.ok(elig.reasons.some(r => r.code === 'ADR_CERTIFICATE_EXPIRED'));
  });

  it('validates invoice totals, multi-trip allocation bounds, bounded externalRef, and wait-dispute overlap/billing', () => {
    assert.equal(validateInvoiceTotals({ netAmount: '100.00', taxAmount: '19.00', grossAmount: '119.00' }).valid, true);
    assert.equal(validateInvoiceTotals({ netAmount: '100.00', taxAmount: '19.00', grossAmount: '120.00' }).valid, false);

    const t1 = randomUUID();
    const t2 = randomUUID();
    const allocCheck = validateInvoiceAllocations({
      invoiceNet: '100.00',
      invoiceTax: '20.00',
      invoiceGross: '120.00',
      existingAllocations: [
        { tripId: t1, category: 'FUEL', allocatedNetAmount: '60.00', allocatedTaxAmount: '12.00', allocatedGrossAmount: '72.00' },
      ],
      newAllocations: [
        { tripId: t2, category: 'FUEL', allocatedNetAmount: '50.00', allocatedTaxAmount: '10.00', allocatedGrossAmount: '60.00' },
      ],
    });
    assert.equal(allocCheck.valid, false);
    assert.ok(allocCheck.errors.includes('ALLOCATIONS_EXCEED_INVOICE_GROSS'));

    const ref = buildBoundedInvoiceExternalRef({
      invoiceId: randomUUID(),
      issuerNormalized: 'SHELLDEUTSCHLAND',
      invoiceNumberNormalized: 'INV20260001',
      currency: 'EUR',
      tripId: t1,
      category: 'FUEL',
    });
    const ref2 = buildBoundedInvoiceExternalRef({
      invoiceId: randomUUID(),
      issuerNormalized: 'SHELLDEUTSCHLAND',
      invoiceNumberNormalized: 'INV20260001',
      currency: 'EUR',
      tripId: t1,
      category: 'FUEL',
    });
    assert.ok(ref.length <= 120);
    assert.ok(ref.startsWith('INV:'));
    assert.notEqual(ref, ref2);

    assert.equal(
      computeInvoicePaymentStatus({ grossAmount: '119.00', paidAmount: '50.00', dueDate: '2026-12-31', todayUtc: '2026-12-15' }),
      'PARTIALLY_PAID',
    );
    assert.equal(
      computeInvoicePaymentStatus({ grossAmount: '119.00', paidAmount: '0.00', dueDate: '2026-12-10', todayUtc: '2026-12-15' }),
      'OVERDUE',
    );

    const existingEvents = [
      { occurredAtUtc: '2026-12-15T08:00:00Z', endAtUtc: '2026-12-15T11:00:00Z', countsAsLegalRest: false },
    ];
    assert.equal(
      hasOverlappingWaitInterval(existingEvents, {
        occurredAtUtc: '2026-12-15T10:30:00Z',
        endAtUtc: '2026-12-15T12:00:00Z',
      }),
      true,
    );
    // Adjacent interval does NOT overlap
    assert.equal(
      hasOverlappingWaitInterval(existingEvents, {
        occurredAtUtc: '2026-12-15T11:00:00Z',
        endAtUtc: '2026-12-15T13:00:00Z',
      }),
      false,
    );

    const totals = computeWaitDisputeTotals({
      contractFreeWaitMinutes: 120,
      events: [
        { occurredAtUtc: '2026-12-15T08:00:00Z', endAtUtc: '2026-12-15T11:00:00Z', countsAsLegalRest: false }, // 180 min
        { occurredAtUtc: '2026-12-15T11:00:00Z', endAtUtc: '2026-12-15T12:00:00Z', countsAsLegalRest: true }, // 0 billable
      ],
      rateAmount: '60.00',
      rateUnit: 'HOURLY',
    });
    assert.equal(totals.totalRecordedWaitMinutes, 180);
    assert.equal(totals.billableWaitMinutes, 60);
    assert.equal(totals.claimedAmount, '60.00');
    assert.equal(totals.legalDisclaimer, 'EVIDENCE_DOSSIER_NOT_BINDING_LEGAL_DECISION');
  });

  it('Sprint 10.5 closure: enforces PDF FlateDecode/page/stream/object limits, e-CMR Art. 3/5 & eFTI classification, production fail-closed config, and quarantined compliance guard', async () => {
    // 1. Production config fail-closed blocks DOCUMENTS_ALLOW_UNSCANNED_RELEASE=true
    assert.throws(
      () =>
        readConfig({
          NODE_ENV: 'production',
          DATABASE_URL: 'postgresql://user:pass@127.0.0.1:5432/freightos',
          WEB_ORIGINS: 'https://freightos.example',
          DOCUMENTS_ALLOW_UNSCANNED_RELEASE: 'true',
        }),
      /karantina istisnası/,
    );
    const prodCfg = readConfig({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://user:pass@127.0.0.1:5432/freightos',
      WEB_ORIGINS: 'https://freightos.example',
    });
    assert.equal(prodCfg.documents.allowUnscannedQuarantineRelease, false);
    assert.equal(prodCfg.documents.enforceMandatoryTripDocuments, true);

    // 2. PDF FlateDecode zip-bomb protection (maxOutputLength) & page/stream limits
    const bombContent = Buffer.from(`BT /F1 12 Tf (${'A'.repeat(250_000)}) Tj ET`, 'latin1');
    const compressedBomb = deflateSync(bombContent);
    const bombPdf = Buffer.concat([
      Buffer.from('%PDF-1.4\n1 0 obj\n<< /Filter /FlateDecode /Length ' + compressedBomb.length + ' >>\nstream\n', 'latin1'),
      compressedBomb,
      Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1'),
    ]);
    assert.throws(
      () =>
        extractPdfText(
          bombPdf,
          (c, maxOut) => new Uint8Array(inflateSync(c, { maxOutputLength: maxOut })),
          { maxStreamInflatedBytes: 16_384, maxTotalInflatedBytes: 32_768 },
        ),
      (err: unknown) => err instanceof PdfParserLimitError && err.code === 'PDF_DECOMPRESSION_LIMIT_EXCEEDED',
    );

    const manyPagesPdf = Buffer.from(
      `%PDF-1.4\n${Array.from({ length: 12 }, (_, i) => `${i + 1} 0 obj\n<< /Type /Page >>\nendobj\n`).join('')}%%EOF\n`,
      'latin1',
    );
    assert.throws(
      () => extractPdfText(manyPagesPdf, undefined, { maxPages: 5 }),
      (err: unknown) => err instanceof PdfParserLimitError && err.code === 'PDF_PAGE_LIMIT_EXCEEDED',
    );

    // Extraction provider catches PdfParserLimitError cleanly as FAILED (never throws OOM)
    const overLimitBomb = deflateSync(Buffer.from(`BT (${'B'.repeat(3_000_000)}) Tj ET`, 'latin1'));
    const overLimitPdf = Buffer.concat([
      Buffer.from(`%PDF-1.4\n1 0 obj\n<< /Filter /FlateDecode /Length ${overLimitBomb.length} >>\nstream\n`, 'latin1'),
      overLimitBomb,
      Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1'),
    ]);
    const extractor = new DocumentExtractionProvider();
    const bombOutcome = await extractor.extract({
      bytes: overLimitPdf,
      mimeType: 'application/pdf',
      input: { preferFixture: false },
    });
    assert.equal(bombOutcome.status, 'FAILED');
    assert.equal(bombOutcome.errorCode, 'PDF_DECOMPRESSION_LIMIT_EXCEEDED');

    // 3. e-CMR Art. 3, Art. 5 & eFTI classification: eFTI is EU B2G inspection, NOT unconditional e-CMR requirement
    const particulars = makeParticulars();
    const trToCh = evaluateEcmrLegalStatus({
      lifecycleStatus: 'SIGNED',
      isInternational: true,
      originCountry: 'TR',
      destinationCountry: 'CH',
      art5ProcedureAgreed: true,
      particulars,
      signaturesOnCurrentRevision: [
        { signerPartyRole: 'CONSIGNOR', signatureMethod: 'QUALIFIED_ESIGNATURE', providerVerificationStatus: 'VERIFIED' },
        { signerPartyRole: 'CARRIER', signatureMethod: 'QUALIFIED_ESIGNATURE', providerVerificationStatus: 'VERIFIED' },
      ],
    });
    assert.equal(trToCh.legalValidityStatus, 'LEGALLY_VALID_ECMR');
    assert.equal(trToCh.art3AuthenticationClass, 'QES_VERIFIED');
    assert.equal(trToCh.art5ProcedureStatus, 'AGREED');
    assert.equal(trToCh.eftiClassification?.applicableForEuAuthorityInspection, false);
    assert.equal(trToCh.eftiClassification?.mandatoryForEcmrContractValidity, false);

    const trToDeUnverifiedQes = evaluateEcmrLegalStatus({
      lifecycleStatus: 'SIGNED',
      isInternational: true,
      originCountry: 'TR',
      destinationCountry: 'DE',
      art5ProcedureAgreed: true,
      particulars,
      signaturesOnCurrentRevision: [
        { signerPartyRole: 'CONSIGNOR', signatureMethod: 'QUALIFIED_ESIGNATURE', providerVerificationStatus: 'BLOCKED_EXTERNAL_PROVIDER' },
        { signerPartyRole: 'CARRIER', signatureMethod: 'QUALIFIED_ESIGNATURE', providerVerificationStatus: 'BLOCKED_EXTERNAL_PROVIDER' },
      ],
    });
    assert.equal(trToDeUnverifiedQes.legalValidityStatus, 'NOT_LEGALLY_VALID_ECMR_UNQUALIFIED_SIGNATURE');
    assert.equal(trToDeUnverifiedQes.art3AuthenticationClass, 'RELIABLE_ELECTRONIC_AUTH_UNVERIFIED');
    assert.equal(trToDeUnverifiedQes.eftiClassification?.applicableForEuAuthorityInspection, true);
    assert.equal(trToDeUnverifiedQes.eftiClassification?.mandatoryForEcmrContractValidity, false);

    // 4. Quarantined or missing mandatory documents NEVER yield COMPLIANT_VERIFIED
    const orgId = randomUUID();
    const drvId = randomUUID();
    const quarantinedEval = evaluateRequirementRules({
      rules: [
        {
          id: randomUUID(),
          organizationId: null,
          ruleKey: 'DRIVER_LICENSE_REQUIRED',
          ruleVersion: 1,
          scopeKind: 'DRIVER',
          countryCode: null,
          requiredCategory: 'DRIVER_LICENSE',
          conditionExpr: {},
          expiringWarningDays: 30,
          legalSource: 'Test',
          effectiveFrom: '2026-01-01',
          isActive: true,
        },
      ],
      documents: [
        {
          id: randomUUID(),
          category: 'DRIVER_LICENSE',
          status: 'ACTIVE',
          verificationStatus: 'VERIFIED',
          verificationSourceLevel: 'MANUAL_INTERNAL_REVIEW',
          validFrom: '2025-01-01',
          validUntil: '2029-01-01',
          currentVersionNumber: 1,
          latestVersionQuarantined: true,
          latestScanStatus: 'SCAN_UNAVAILABLE',
          links: [{ entityKind: 'DRIVER', entityId: drvId }],
        },
      ],
      context: {
        organizationId: orgId,
        todayUtc: '2026-12-14',
        plannedTransportDate: '2026-12-20',
        driver: { id: drvId },
        routeCountries: ['TR', 'DE'],
        adrRequired: false,
        isInternational: true,
      },
      evaluatedAtUtc: '2026-12-14T10:00:00Z',
    });
    assert.notEqual(quarantinedEval.overallStatus, 'COMPLIANT_VERIFIED');
    assert.equal(quarantinedEval.items[0].complianceStatus, 'PENDING_REVIEW');
  });
});
