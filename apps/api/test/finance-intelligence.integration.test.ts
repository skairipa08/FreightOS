import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { AuditLogs } from '../src/audit-logs';
import { DocumentsService } from '../src/documents';
import { DocumentReconciliationService } from '../src/document-reconciliation';
import type { DocumentExtractionProvider } from '../src/extraction-provider';
import { FinanceFleetService } from '../src/finance-fleet';
import { FinanceShipperService } from '../src/finance-shipper';
import { FinanceValueLedgerService } from '../src/finance-value-ledger';
import { Memberships } from '../src/memberships';
import { OperationsStore } from '../src/operations-store';
import { ReceivablesService } from '../src/receivables';
import { LocalPrivateStorageProvider, UnconfiguredMalwareScanner } from '../src/storage-provider';
import type { Database } from '../src/database';
import type { ApiRequest } from '../src/http';

const testDbUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

describe('Finance Intelligence Center · PostgreSQL Integration Suite', () => {
  let prisma: PrismaClient;
  let fleet: FinanceFleetService;
  let shipper: FinanceShipperService;
  let valueLedger: FinanceValueLedgerService;
  let receivables: ReceivablesService;
  let docReconcile: DocumentReconciliationService;

  let orgAId: string;
  let orgBId: string;
  let ownerAId: string;
  let accountantAId: string;
  let ownerBId: string;
  let vehicleAId: string;
  let driverAId: string;
  let customerAId: string;

  function makeReq(orgId: string, userId: string, role: string): ApiRequest {
    return {
      requestId: randomUUID(),
      headers: {},
      scope: { organizationId: orgId, userId, role },
      session: { userId, id: randomUUID() },
      ip: '127.0.0.1',
      socket: { remoteAddress: '127.0.0.1' },
      query: {},
    } as unknown as ApiRequest;
  }

  before(async () => {
    assert.ok(testDbUrl, 'TEST_DATABASE_URL required');
    prisma = new PrismaClient({ datasources: { db: { url: testDbUrl } } });
    const db = prisma as unknown as Database;
    const audit = new AuditLogs(db);
    const memberships = new Memberships(db);
    const store = new OperationsStore(db, memberships, audit);
    fleet = new FinanceFleetService(store, audit);
    shipper = new FinanceShipperService(store, audit);
    valueLedger = new FinanceValueLedgerService(store, audit);
    receivables = new ReceivablesService(db, store, audit);
    docReconcile = new DocumentReconciliationService(
      store,
      audit,
      {} as LocalPrivateStorageProvider,
      {} as DocumentExtractionProvider,
    );

    orgAId = randomUUID();
    orgBId = randomUUID();
    ownerAId = randomUUID();
    accountantAId = randomUUID();
    ownerBId = randomUUID();
    vehicleAId = randomUUID();
    driverAId = randomUUID();
    customerAId = randomUUID();

    await prisma.user.createMany({
      data: [
        { id: ownerAId, email: `fic-oa-${ownerAId.slice(0, 6)}@example.test`, passwordHash: 'x', firstName: 'Owner', lastName: 'A', emailVerifiedAt: new Date() },
        { id: accountantAId, email: `fic-aa-${accountantAId.slice(0, 6)}@example.test`, passwordHash: 'x', firstName: 'Acc', lastName: 'A', emailVerifiedAt: new Date() },
        { id: ownerBId, email: `fic-ob-${ownerBId.slice(0, 6)}@example.test`, passwordHash: 'x', firstName: 'Owner', lastName: 'B', emailVerifiedAt: new Date() },
      ],
    });
    await prisma.organization.createMany({
      data: [
        { id: orgAId, name: 'FIC Carrier+Shipper A', currency: 'TRY', timeZone: 'Europe/Istanbul', locale: 'tr', activities: ['CARRIER', 'SHIPPER'] },
        { id: orgBId, name: 'FIC Org B', currency: 'EUR', timeZone: 'Europe/Berlin', locale: 'de', activities: ['SHIPPER'] },
      ],
    });
    await prisma.organizationMembership.createMany({
      data: [
        { organizationId: orgAId, userId: ownerAId, role: 'OWNER' },
        { organizationId: orgAId, userId: accountantAId, role: 'ACCOUNTANT' },
        { organizationId: orgBId, userId: ownerBId, role: 'OWNER' },
      ],
    });
    await prisma.vehicle.create({
      data: {
        id: vehicleAId,
        organizationId: orgAId,
        plate: `34 FC ${randomUUID().slice(0, 2).toUpperCase()}`,
        plateCountry: 'TR',
        plateKey: `34FC${randomUUID().slice(0, 4).toUpperCase()}`,
        make: 'Ford',
        model: 'F-MAX',
        type: 'TRACTOR',
        status: 'AVAILABLE',
      },
    });
    await prisma.driver.create({
      data: {
        id: driverAId,
        organizationId: orgAId,
        firstName: 'Murat',
        lastName: 'Demir',
        licenseClass: 'CE',
        status: 'AVAILABLE',
      },
    });
    await prisma.customerRecord.create({
      data: {
        id: customerAId,
        organizationId: orgAId,
        name: 'Anadolu Tekstil A.Ş.',
        country: 'TR',
      },
    });
  });

  after(async () => {
    await prisma.$disconnect();
  });

  it('normalizes MAINT/MAINTENANCE & TYRE/TIRE in maintenance summary and computes realized FX diff when bookedFxRate exists', async () => {
    const ownerA = makeReq(orgAId, ownerAId, 'OWNER');
    const freightId = randomUUID();
    const tripId = randomUUID();

    await prisma.freightListing.create({
      data: {
        id: freightId,
        organizationId: orgAId,
        originCity: 'Istanbul',
        originCountry: 'TR',
        destinationCity: 'Izmir',
        destinationCountry: 'TR',
        cargo: 'Kumaş',
        pickupDate: new Date('2026-12-10'),
        weightKg: 12000,
        rateAmount: '25000.00',
        currency: 'TRY',
        status: 'ACTIVE',
      },
    });
    await prisma.trip.create({
      data: {
        id: tripId,
        organizationId: orgAId,
        reference: `FIC-${randomUUID().slice(0, 6).toUpperCase()}`,
        freightId,
        vehicleId: vehicleAId,
        driverId: driverAId,
        customerId: customerAId,
        snapshot: { originCity: 'Istanbul', destinationCity: 'Izmir', cargo: 'Kumaş' },
        vehiclePlate: '34 FC 01',
        driverName: 'Murat Demir',
        plannedPickup: new Date('2026-12-10T08:00:00Z'),
        plannedDelivery: new Date('2026-12-10T18:00:00Z'),
        startKm: 1000,
        endKm: 1500,
        status: 'COMPLETED',
      },
    });
    await prisma.financeEntry.createMany({
      data: [
        { id: randomUUID(), organizationId: orgAId, tripId, kind: 'COST', category: 'MAINT', currency: 'TRY', amount: '3000.00', transactionOn: new Date('2026-12-10'), actorId: ownerAId, details: {} },
        { id: randomUUID(), organizationId: orgAId, tripId, kind: 'COST', category: 'MAINTENANCE', currency: 'TRY', amount: '1000.00', transactionOn: new Date('2026-12-10'), actorId: ownerAId, details: {} },
        { id: randomUUID(), organizationId: orgAId, tripId, kind: 'COST', category: 'TYRE', currency: 'TRY', amount: '2000.00', transactionOn: new Date('2026-12-10'), actorId: ownerAId, details: {} },
        { id: randomUUID(), organizationId: orgAId, tripId, kind: 'COST', category: 'TIRE', currency: 'TRY', amount: '500.00', transactionOn: new Date('2026-12-10'), actorId: ownerAId, details: {} },
      ],
    });

    const summary = await receivables.getFleetMaintenanceSummary(ownerA);
    const tryRow = summary.find(r => r.currency === 'TRY');
    assert.ok(tryRow);
    assert.equal(tryRow.maintenanceTotal, '4000.00'); // MAINT + MAINTENANCE
    assert.equal(tryRow.tireTotal, '2500.00'); // TYRE + TIRE

    // Booked FX rate enables exact realized FX difference
    const rec = await receivables.createReceivable(ownerA, {
      invoiceRef: `FX-${randomUUID().slice(0, 6)}`,
      customerId: customerAId,
      customerName: 'Anadolu Tekstil A.Ş.',
      tripId,
      amount: '10000.00',
      currency: 'TRY',
      bookedCurrency: 'EUR',
      bookedFxRate: '35.00',
      bookedFxRateDate: '2026-12-01',
      bookedFxSource: 'TCMB_TEST',
      issuedOn: '2026-12-01',
      dueOn: '2026-12-30',
    });
    const paid = await receivables.recordPayment(ownerA, rec.id, {
      idempotencyKey: randomUUID(),
      amount: '100.00',
      currency: 'EUR',
      paidOn: '2026-12-15',
      method: 'BANK_TRANSFER',
      fxRate: '36.50',
      fxRateDate: '2026-12-15',
      fxSource: 'TCMB_TEST',
    });
    assert.equal(paid.realizedFxDifference, '150.00');

    // Mixed-currency guard in getTripEstimatedVsActual
    const mixedTripId = randomUUID();
    const mixedFreightId = randomUUID();
    await prisma.freightListing.create({
      data: {
        id: mixedFreightId,
        organizationId: orgAId,
        originCity: 'Istanbul',
        originCountry: 'TR',
        destinationCity: 'Berlin',
        destinationCountry: 'DE',
        cargo: 'Otomotiv',
        pickupDate: new Date('2026-12-12'),
        weightKg: 10000,
        rateAmount: '2000.00',
        currency: 'EUR',
        status: 'ACTIVE',
      },
    });
    await prisma.trip.create({
      data: {
        id: mixedTripId,
        organizationId: orgAId,
        reference: `MX-${randomUUID().slice(0, 6).toUpperCase()}`,
        freightId: mixedFreightId,
        vehicleId: vehicleAId,
        driverId: driverAId,
        snapshot: {},
        vehiclePlate: '34 FC 01',
        driverName: 'Murat Demir',
        plannedPickup: new Date('2026-12-12T08:00:00Z'),
        plannedDelivery: new Date('2026-12-14T18:00:00Z'),
        status: 'COMPLETED',
      },
    });
    await prisma.financialEstimate.create({
      data: {
        id: randomUUID(),
        organizationId: orgAId,
        freightId: mixedFreightId,
        tripId: mixedTripId,
        actorId: ownerAId,
        engineVersion: '0.1.0',
        currency: 'EUR',
        revenue: '2000.00',
        knownCost: '1500.00',
        totalCost: '1500.00',
        profit: '500.00',
        input: {},
        snapshot: {},
        result: {},
      },
    });
    await prisma.financeEntry.create({
      data: {
        id: randomUUID(),
        organizationId: orgAId,
        tripId: mixedTripId,
        kind: 'COST',
        category: 'FUEL',
        currency: 'GBP', // no FX rate seeded for GBP -> MUST flag currencyMismatch!
        amount: '300.00',
        transactionOn: new Date('2026-12-12'),
        actorId: ownerAId,
        details: {},
      },
    });
    const cmp = await docReconcile.getTripEstimatedVsActual(ownerA, mixedTripId);
    assert.equal(cmp.currencyMismatch, true);
    assert.equal(cmp.varianceAmount, null);
    assert.equal(cmp.coverageStatus, 'FX_MISSING');
  });

  it('supports PeriodFixedCost CRUD, revision, reversal, RBAC and tenant isolation', async () => {
    const ownerA = makeReq(orgAId, ownerAId, 'OWNER');
    const accountantA = makeReq(orgAId, accountantAId, 'ACCOUNTANT');
    const ownerB = makeReq(orgBId, ownerBId, 'OWNER');

    const created = await fleet.createFixedCost(ownerA, {
      requestKey: randomUUID(),
      vehicleId: vehicleAId,
      category: 'INSURANCE',
      period: '2026-12',
      currency: 'TRY',
      taxBasis: 'NET',
      amount: '10000.00',
      allocationBasis: 'VEHICLE_DIRECT',
      externalRef: `POL-${randomUUID().slice(0, 6)}`,
      sourceLabel: 'Kasko 2026',
    });
    assert.equal(created.amount, '10000.00');
    assert.equal(created.version, 1);

    // Accountant CANNOT create or reverse
    await assert.rejects(() => fleet.createFixedCost(accountantA, {
      category: 'OFFICE', period: '2026-12', currency: 'TRY', taxBasis: 'NET', amount: '5000.00',
      allocationBasis: 'FLEET_KM', sourceLabel: 'Kira',
    }));
    await assert.rejects(() => fleet.reverseFixedCost(accountantA, created.id, 'Yetkisiz'));

    // Cross-tenant CANNOT see or reverse
    const bList = await fleet.listFixedCosts(ownerB, {});
    assert.equal(bList.length, 0);
    await assert.rejects(() => fleet.reverseFixedCost(ownerB, created.id, 'Saldırı'));

    // Revise creates version 2 linked to version 1
    const revised = await fleet.reviseFixedCost(ownerA, created.id, {
      amount: '11500.00',
      sourceLabel: 'Kasko 2026 Ek Zeyil',
      reason: 'Prim güncellemesi',
    });
    assert.equal(revised.version, 2);
    assert.equal(revised.supersedesId, created.id);
    assert.equal(revised.amount, '11500.00');

    const reversed = await fleet.reverseFixedCost(ownerA, revised.id, 'Poliçe iptal');
    assert.ok(reversed.reversedAt);
  });

  it('supports Shipper budgets, shipment costs (goodsValue != revenue) and Value Ledger ROI & dedupe', async () => {
    const ownerA = makeReq(orgAId, ownerAId, 'OWNER');
    const ownerB = makeReq(orgBId, ownerBId, 'OWNER');
    const accountantA = makeReq(orgAId, accountantAId, 'ACCOUNTANT');

    // Budget create + duplicate rejection + archive
    const b1 = await shipper.createBudget(ownerA, {
      scopeKind: 'SHIPPER_FREIGHT',
      period: '2026-12',
      corridorKey: '',
      carrierOrgKey: '',
      currency: 'TRY',
      taxBasis: 'NET',
      budgetAmount: '100000.00',
      alertThresholdPct: 85,
    });
    await assert.rejects(() => shipper.createBudget(ownerA, {
      scopeKind: 'SHIPPER_FREIGHT',
      period: '2026-12',
      corridorKey: '',
      carrierOrgKey: '',
      currency: 'TRY',
      taxBasis: 'NET',
      budgetAmount: '120000.00',
      alertThresholdPct: 85,
    }));
    await assert.rejects(() => shipper.updateBudget(ownerB, b1.id, { budgetAmount: '1.00' }));

    // Shipment cost with goodsValue only -> margin MUST be UNAVAILABLE_NO_REVENUE
    const freightId = randomUUID();
    await prisma.freightListing.create({
      data: {
        id: freightId,
        organizationId: orgAId,
        originCity: 'Bursa',
        originCountry: 'TR',
        destinationCity: 'Munich',
        destinationCountry: 'DE',
        cargo: 'Parça',
        pickupDate: new Date('2026-12-18'),
        weightKg: 8000,
        rateAmount: '4000.00',
        currency: 'TRY',
        status: 'ACTIVE',
      },
    });
    const shipInvDocId = randomUUID();
    const shipInvId = randomUUID();
    await prisma.document.create({
      data: { id: shipInvDocId, organizationId: orgAId, category: 'INVOICE', title: 'Taşıyıcı Faturası', status: 'ACTIVE', createdById: ownerAId },
    });
    await prisma.documentInvoice.create({
      data: {
        id: shipInvId, organizationId: orgAId, documentId: shipInvDocId, status: 'ACTIVE', direction: 'PAYABLE',
        issuerName: 'Test Taşıyıcı', issuerNormalized: 'TESTTAŞIYICI', invoiceNumber: 'TS-2026-01', invoiceNumberNormalized: 'TS202601',
        invoiceDate: new Date('2026-12-10'), currency: 'TRY', taxBasis: 'NET',
        netAmount: '4250.00', taxAmount: '0.00', grossAmount: '4250.00', contentHash: 'a'.repeat(64), createdById: ownerAId,
      },
    });
    await shipper.upsertShipmentCost(ownerA, {
      freightId,
      invoiceId: shipInvId,
      carrierName: 'Test Taşıyıcı',
      palletCount: 16,
      agreedAmount: '4000.00',
      goodsValue: '500000.00', // MUST NOT be treated as revenue!
      currency: 'TRY',
      taxBasis: 'NET',
    });
    const list = await shipper.listShipments(ownerA, { from: '2026-12-01', to: '2026-12-31', currency: 'TRY', taxBasis: 'NET', limit: 50 });
    const row = list.items.find(i => i.freightId === freightId);
    assert.ok(row);
    assert.equal(row.discrepancyAmount, '250.00');
    assert.equal(row.shipmentMargin, null);
    assert.equal(row.shipmentMarginStatus, 'UNAVAILABLE_NO_REVENUE');
    assert.equal(row.costPerPallet, '265.63'); // 4250 / 16

    // Value Ledger event + canonical server-side dedupe + strict invoice-backed verification + zero-fee ROI null guard
    const evidenceDocId = randomUUID();
    const evidenceInvId = randomUUID();
    const evidenceFreightId = randomUUID();
    await prisma.document.create({
      data: {
        id: evidenceDocId,
        organizationId: orgAId,
        category: 'INVOICE',
        title: 'Tasarruf Kanıt Belgesi',
        status: 'ACTIVE',
        verificationStatus: 'VERIFIED',
        verificationSourceLevel: 'MANUAL_INTERNAL_REVIEW',
        verifiedById: ownerAId,
        verifiedAt: new Date('2026-12-18T10:00:00Z'),
        verifiedAmount: '1000.00',
        verifiedCurrency: 'TRY',
        verifiedTaxBasis: 'NET',
        createdById: ownerAId,
      },
    });
    await prisma.documentInvoice.create({
      data: {
        id: evidenceInvId,
        organizationId: orgAId,
        documentId: evidenceDocId,
        status: 'ACTIVE',
        direction: 'PAYABLE',
        issuerName: 'Kanıt Tedarikçi',
        issuerNormalized: 'KANITTEDARIKÇI',
        invoiceNumber: 'EV-2026-01',
        invoiceNumberNormalized: 'EV202601',
        invoiceDate: new Date('2026-12-18'),
        currency: 'TRY',
        taxBasis: 'NET',
        netAmount: '700.00',
        taxAmount: '0.00',
        grossAmount: '700.00',
        contentHash: 'e'.repeat(64),
        createdById: ownerAId,
      },
    });
    await prisma.freightListing.create({
      data: {
        id: evidenceFreightId, organizationId: orgAId, originCity: 'Ankara', originCountry: 'TR',
        destinationCity: 'Izmir', destinationCountry: 'TR', cargo: 'Ev', pickupDate: new Date('2026-12-18'),
        weightKg: 5000, rateAmount: '1000.00', currency: 'TRY', status: 'ACTIVE',
      },
    });
    await prisma.documentLink.create({
      data: { organizationId: orgAId, documentId: evidenceDocId, entityKind: 'FREIGHT', entityId: evidenceFreightId },
    });
    const evCost = await shipper.upsertShipmentCost(ownerA, {
      freightId: evidenceFreightId, invoiceId: evidenceInvId, carrierName: 'Kanıt Tedarikçi', contractedBenchmarkAmount: '1000.00',
      baselineSource: { evidenceDocumentId: evidenceDocId, contractRef: 'CTR-2026-01' },
      agreedAmount: '1000.00', currency: 'TRY', taxBasis: 'NET',
    });
    await shipper.reconcileShipmentCost(ownerA, evCost.id, { invoiceId: evidenceInvId, note: 'Mutabakat onaylandı' });
    const ev = await valueLedger.recordEvent(ownerA, {
      eventKind: 'VERIFIED_SAVING', // MUST be downgraded to ESTIMATED_IMPACT until verified!
      category: 'ROUTE_TOLL',
      sourceKind: 'MANUAL_EVIDENCE',
      sourceId: evidenceInvId, // Bound directly to underlying evidenceInvoiceId!
      currency: 'TRY',
      baselineAmount: '1000.00',
      actualOrSelectedAmount: '700.00',
      confidence: 'VERIFIED',
      methodologyVersion: 'vl-1.0',
      baselineSource: { doc: 'TEST-DOC-01', evidenceDocumentId: evidenceDocId, evidenceInvoiceId: evidenceInvId },
      period: '2020-01', // Backdated caller period MUST be overridden by invoiceDate (2026-12)!
      occurredOn: '2020-01-01',
    });
    assert.equal(ev.impactAmount, '300.00');
    assert.equal(ev.eventKind, 'ESTIMATED_IMPACT');
    assert.equal(ev.confidence, 'ESTIMATED');
    assert.equal(ev.period, '2026-12');
    assert.equal(ev.occurredOn, '2026-12-18');

    // Canonical server-side dedupe: rejected even with DIFFERENT requestKey, dedupeKey, category, or INVOICE alias!
    await assert.rejects(() => valueLedger.recordEvent(ownerA, {
      requestKey: randomUUID(),
      dedupeKey: 'caller-spoofed-alias-key',
      eventKind: 'ESTIMATED_IMPACT',
      category: 'FUEL_OPTIMIZATION',
      sourceKind: 'MANUAL_EVIDENCE',
      sourceId: evidenceInvId,
      currency: 'TRY',
      baselineAmount: '1000.00',
      actualOrSelectedAmount: '700.00',
      confidence: 'ESTIMATED',
      methodologyVersion: 'vl-1.0',
      baselineSource: { doc: 'TEST-DOC-01', evidenceDocumentId: evidenceDocId, evidenceInvoiceId: evidenceInvId },
      period: '2026-12',
      occurredOn: '2026-12-18',
    }), /kanonik çift sayım/);
    await assert.rejects(() => valueLedger.recordEvent(ownerA, {
      requestKey: randomUUID(),
      eventKind: 'ESTIMATED_IMPACT',
      category: 'INVOICE_ERROR_CAUGHT',
      sourceKind: 'INVOICE',
      sourceId: evidenceInvId,
      currency: 'TRY',
      impactAmount: '300.00',
      confidence: 'ESTIMATED',
      methodologyVersion: 'vl-1.0',
      baselineSource: { invoiceId: evidenceInvId },
      period: '2026-12',
      occurredOn: '2026-12-18',
    }), /kanonik çift sayım/);

    // Accountant CANNOT verify
    await assert.rejects(() => valueLedger.verifyEvent(accountantA, ev.id, {}));

    // Owner verifies against real invoice-backed shipment cost -> upgrades to VERIFIED_SAVING
    const verified = await valueLedger.verifyEvent(ownerA, ev.id, { note: 'Onaylandı' });
    assert.equal(verified.eventKind, 'VERIFIED_SAVING');
    assert.equal(verified.confidence, 'VERIFIED');

    // No platform fee -> ROI must be null (NO_PLATFORM_FEE)
    const roiNoFee = await valueLedger.monthlyRoi(ownerA, { period: '2026-12', currency: 'TRY' });
    assert.equal(roiNoFee.roiStatus, 'NO_PLATFORM_FEE');
    assert.equal(roiNoFee.verifiedRoiRatio, null);
    assert.equal(roiNoFee.verifiedSavings, '300.00');

    // Record real BillingEntry platform fee -> ROI calculates accurately
    const feeEntryId = randomUUID();
    await prisma.billingEntry.create({
      data: {
        id: feeEntryId,
        organizationId: orgAId,
        key: `fee-${feeEntryId}`,
        kind: 'payment',
        actorId: ownerAId,
        version: 1,
        payload: { amount: '100.00', currency: 'TRY', method: 'CARD' },
        createdAt: new Date('2026-12-20T10:00:00Z'),
      },
    });
    const roiWithFee = await valueLedger.monthlyRoi(ownerA, { period: '2026-12', currency: 'TRY' });
    assert.equal(roiWithFee.roiStatus, 'CALCULATED');
    assert.equal(roiWithFee.verifiedNetBenefit, '200.00');
    assert.equal(roiWithFee.verifiedRoiPct, '200.00');

    // Per-individual BillingEntry.id dedupe: recording feeEntryId into ValueLedger MUST NOT double-count it,
    // while a second BillingEntry in the same month IS still counted!
    await valueLedger.recordEvent(ownerA, {
      eventKind: 'PLATFORM_FEE_COST',
      category: 'PLATFORM_FEE',
      sourceKind: 'BILLING_ENTRY',
      sourceId: feeEntryId,
      currency: 'TRY',
      impactAmount: '100.00',
      confidence: 'VERIFIED',
      methodologyVersion: 'vl-1.0',
      baselineSource: { billingEntryId: feeEntryId },
      period: '2026-12',
      occurredOn: '2026-12-20',
    });
    const secondFeeId = randomUUID();
    await prisma.billingEntry.create({
      data: {
        id: secondFeeId,
        organizationId: orgAId,
        key: `fee-${secondFeeId}`,
        kind: 'payment',
        actorId: ownerAId,
        version: 1,
        payload: { amount: '50.00', currency: 'TRY', method: 'CARD' },
        createdAt: new Date('2026-12-21T10:00:00Z'),
      },
    });
    const roiDeduped = await valueLedger.monthlyRoi(ownerA, { period: '2026-12', currency: 'TRY' });
    assert.equal(roiDeduped.platformFees, '150.00'); // 100 (VL) + 50 (unrecorded BillingEntry), NEVER 250!
    assert.equal(roiDeduped.verifiedNetBenefit, '150.00');
    assert.equal(roiDeduped.verifiedRoiPct, '100.00');
  });

  it('paginates 250+ shipper shipments accurately with zero silent take-limit truncation', async () => {
    const ownerB = makeReq(orgBId, ownerBId, 'OWNER');
    const freights = Array.from({ length: 260 }, (_, idx) => ({
      id: randomUUID(),
      organizationId: orgBId,
      originCity: 'Hamburg',
      originCountry: 'DE',
      destinationCity: 'Munich',
      destinationCountry: 'DE',
      cargo: `Bulk-${idx}`,
      pickupDate: new Date('2026-12-15'),
      weightKg: 1000,
      rateAmount: '100.00',
      currency: 'EUR',
      status: 'ACTIVE' as const,
    }));
    await prisma.freightListing.createMany({ data: freights });

    const overview = await shipper.overview(ownerB, { from: '2026-12-01', to: '2026-12-31', currency: 'EUR', taxBasis: 'NET' });
    assert.equal(overview.shipmentCount, 260);
    // All 260 shipments are UNBOOKED listings -> actual = 0, committed = 0, exposure = 0, planned = 26,000!
    assert.equal(overview.actualSpending, '0.00');
    assert.equal(overview.totalSpending, '0.00');
    assert.equal(overview.committedSpending, '0.00');
    assert.equal(overview.totalExposure, '0.00');
    assert.equal(overview.plannedOpportunityTotal, '26000.00');

    let seen = 0;
    let cursor: string | undefined;
    let pages = 0;
    do {
      const page = await shipper.listShipments(ownerB, {
        from: '2026-12-01', to: '2026-12-31', currency: 'EUR', taxBasis: 'NET', cursor, limit: 100,
      });
      seen += page.items.length;
      cursor = page.nextCursor ?? undefined;
      pages++;
    } while (cursor && pages < 10);
    assert.equal(seen, 260);
    assert.equal(pages, 3);
  });

  it('Prompt 1/3 regressions: out-of-window trip entries, stale reconciliation, skipped-duplicate fixed-cost invariant, and CARRIER_OPEX budget', async () => {
    const isoOrgId = randomUUID();
    const isoUserId = randomUUID();
    const isoVehicleId = randomUUID();
    const isoDriverId = randomUUID();
    const isoFreightId = randomUUID();
    const isoTripId = randomUUID();

    await prisma.user.create({
      data: { id: isoUserId, email: `p13-${isoUserId.slice(0, 6)}@example.test`, passwordHash: 'x', firstName: 'Iso', lastName: 'Owner', emailVerifiedAt: new Date() },
    });
    await prisma.organization.create({
      data: { id: isoOrgId, name: 'Prompt13 Fleet ISO', currency: 'EUR', timeZone: 'Europe/Berlin', locale: 'de', activities: ['CARRIER', 'SHIPPER'] },
    });
    await prisma.organizationMembership.create({
      data: { organizationId: isoOrgId, userId: isoUserId, role: 'OWNER' },
    });
    await prisma.vehicle.create({
      data: { id: isoVehicleId, organizationId: isoOrgId, plate: 'M-P13-1', plateCountry: 'DE', plateKey: `MP13${isoVehicleId.slice(0, 4)}`, make: 'MAN', model: 'TGX', type: 'TRACTOR', status: 'AVAILABLE' },
    });
    await prisma.driver.create({
      data: { id: isoDriverId, organizationId: isoOrgId, firstName: 'Hans', lastName: 'Test', licenseClass: 'CE', status: 'AVAILABLE' },
    });
    await prisma.freightListing.create({
      data: {
        id: isoFreightId, organizationId: isoOrgId,
        originCity: 'Munich', originCountry: 'DE', destinationCity: 'Vienna', destinationCountry: 'AT',
        cargo: 'Machinery', pickupDate: new Date('2026-11-15'), weightKg: 10000, rateAmount: '99999.00', currency: 'EUR', status: 'ACTIVE',
      },
    });
    await prisma.trip.create({
      data: {
        id: isoTripId, organizationId: isoOrgId, reference: `P13-${isoTripId.slice(0, 6).toUpperCase()}`,
        freightId: isoFreightId, vehicleId: isoVehicleId, driverId: isoDriverId,
        snapshot: { originCity: 'Munich', destinationCity: 'Vienna', cargo: 'Machinery' },
        vehiclePlate: 'M-P13-1', driverName: 'Hans Test',
        plannedPickup: new Date('2026-11-15T08:00:00Z'), plannedDelivery: new Date('2026-11-16T18:00:00Z'),
        startKm: 100, endKm: 550, status: 'COMPLETED',
      },
    });

    const revEntryId = randomUUID();
    const costEntryId = randomUUID();
    // Recorded in DECEMBER even though trip plannedPickup is in NOVEMBER!
    await prisma.financeEntry.createMany({
      data: [
        { id: revEntryId, organizationId: isoOrgId, tripId: isoTripId, kind: 'REVENUE', category: 'FREIGHT', currency: 'EUR', amount: '2000.00', transactionOn: new Date('2026-12-05'), actorId: isoUserId, details: {} },
        { id: costEntryId, organizationId: isoOrgId, tripId: isoTripId, kind: 'COST', category: 'FUEL', currency: 'EUR', amount: '600.00', transactionOn: new Date('2026-12-06'), actorId: isoUserId, details: {} },
        // Direct INSURANCE cost -> PeriodFixedCost INSURANCE pool for 2026-11 MUST be skipped as duplicate!
        { id: randomUUID(), organizationId: isoOrgId, tripId: isoTripId, kind: 'COST', category: 'INSURANCE', currency: 'EUR', amount: '200.00', transactionOn: new Date('2026-11-20'), actorId: isoUserId, details: {} },
      ],
    });
    const req = makeReq(isoOrgId, isoUserId, 'OWNER');

    // Add duplicate fleet INSURANCE pool (all eligible trips already have INSURANCE)
    await fleet.createFixedCost(req, {
      category: 'INSURANCE', period: '2026-11', currency: 'EUR', taxBasis: 'NET',
      amount: '500.00', allocationBasis: 'FLEET_KM', sourceLabel: 'Dup Pool',
    });
    // Add non-duplicate TRACTOR_LEASE pool
    await fleet.createFixedCost(req, {
      vehicleId: isoVehicleId, category: 'TRACTOR_LEASE', period: '2026-11', currency: 'EUR', taxBasis: 'NET',
      amount: '300.00', allocationBasis: 'VEHICLE_DIRECT', sourceLabel: 'Truck Lease',
    });

    // Without reconciliation record -> PARTIAL coverage & null profit!
    const ovUnreconciled = await fleet.overview(req, { from: '2026-11-01', to: '2026-11-30', currency: 'EUR', taxBasis: 'NET' });
    assert.equal(ovUnreconciled.revenue, '2000.00'); // Out-of-window Dec entry WAS included!
    assert.equal(ovUnreconciled.variableCost, '600.00');
    assert.equal(ovUnreconciled.directFixedCost, '200.00');
    assert.equal(ovUnreconciled.periodFixedCostPool, '300.00'); // Dup 500 excluded!
    assert.equal(ovUnreconciled.skippedDuplicatePeriodFixedCost, '500.00');
    assert.equal(ovUnreconciled.operatingProfit, null);
    assert.equal(ovUnreconciled.coverageStatus, 'PARTIAL');

    // Invariant: sum(groups.knownTotalCost) + unallocatedPeriodFixedCost === overview.knownTotalCost
    const prof = await fleet.profitability(req, { from: '2026-11-01', to: '2026-11-30', currency: 'EUR', taxBasis: 'NET', groupBy: 'trip', limit: 50 });
    const groupCostSum = prof.items.reduce((acc, g) => acc + Number(g.knownTotalCost), 0);
    assert.equal((groupCostSum + Number(ovUnreconciled.unallocatedPeriodFixedCost ?? 0)).toFixed(2), Number(ovUnreconciled.knownTotalCost).toFixed(2));

    // Add STALE reconciliation (mismatched entrySignature) -> MUST still be PARTIAL and null profit!
    const estId = randomUUID();
    await prisma.financialEstimate.create({
      data: {
        id: estId, organizationId: isoOrgId, freightId: isoFreightId, tripId: isoTripId, actorId: isoUserId,
        engineVersion: '0.1.0', currency: 'EUR', revenue: '2000.00', knownCost: '800.00', totalCost: '800.00', profit: '1200.00',
        input: {}, snapshot: {}, result: {},
      },
    });
    await prisma.financeReconciliation.create({
      data: {
        id: randomUUID(), organizationId: isoOrgId, tripId: isoTripId, estimateId: estId, actorId: isoUserId,
        fingerprint: 'f'.repeat(64),
        details: { signature: 'stale-old-signature' },
      },
    });
    const ovStale = await fleet.overview(req, { from: '2026-11-01', to: '2026-11-30', currency: 'EUR', taxBasis: 'NET' });
    assert.equal(ovStale.operatingProfit, null);
    assert.equal(ovStale.coverageStatus, 'PARTIAL');

    // CARRIER_OPEX budget MUST come from fleet operating expenses (200 Nov direct + 300 Nov TRACTOR_LEASE = 500),
    // NOT from FreightListing rateAmount (99999.00)!
    await shipper.createBudget(req, {
      scopeKind: 'CARRIER_OPEX', period: '2026-11', corridorKey: '', carrierOrgKey: '',
      currency: 'EUR', taxBasis: 'NET', budgetAmount: '1000.00', alertThresholdPct: 80,
    });
    const budgets = await shipper.listBudgets(req, {});
    const opexBudget = budgets.find(b => b.scopeKind === 'CARRIER_OPEX');
    assert.ok(opexBudget);
    assert.equal(opexBudget.actualAmount, '500.00');
  });

  it('Prompt 1/3 regressions: DocumentInvoicePayment ledger, idempotency, reversal, undated historical cash & receivable dedupe', async () => {
    const cfOrgId = randomUUID();
    const cfUserId = randomUUID();
    const cfOtherOrgId = randomUUID();
    const cfOtherUserId = randomUUID();

    await prisma.user.createMany({
      data: [
        { id: cfUserId, email: `cf-${cfUserId.slice(0, 6)}@example.test`, passwordHash: 'x', firstName: 'CF', lastName: 'Owner', emailVerifiedAt: new Date() },
        { id: cfOtherUserId, email: `cfo-${cfOtherUserId.slice(0, 6)}@example.test`, passwordHash: 'x', firstName: 'CF', lastName: 'Other', emailVerifiedAt: new Date() },
      ],
    });
    await prisma.organization.createMany({
      data: [
        { id: cfOrgId, name: 'CF Test Fleet', currency: 'EUR', timeZone: 'Europe/Berlin', locale: 'en', activities: ['CARRIER'] },
        { id: cfOtherOrgId, name: 'CF Attacker Org', currency: 'EUR', timeZone: 'Europe/Berlin', locale: 'en', activities: ['CARRIER'] },
      ],
    });
    await prisma.organizationMembership.createMany({
      data: [
        { organizationId: cfOrgId, userId: cfUserId, role: 'OWNER' },
        { organizationId: cfOtherOrgId, userId: cfOtherUserId, role: 'OWNER' },
      ],
    });
    const req = makeReq(cfOrgId, cfUserId, 'OWNER');
    const attacker = makeReq(cfOtherOrgId, cfOtherUserId, 'OWNER');

    const doc1 = randomUUID();
    const inv1 = randomUUID();
    const doc2 = randomUUID();
    const inv2 = randomUUID();
    await prisma.document.createMany({
      data: [
        { id: doc1, organizationId: cfOrgId, category: 'INVOICE', title: 'Payable Inv', status: 'ACTIVE', createdById: cfUserId },
        { id: doc2, organizationId: cfOrgId, category: 'INVOICE', title: 'Legacy Inv', status: 'ACTIVE', createdById: cfUserId },
      ],
    });
    await prisma.documentInvoice.createMany({
      data: [
        {
          id: inv1, organizationId: cfOrgId, documentId: doc1, status: 'ACTIVE', direction: 'PAYABLE',
          issuerName: 'Fuel Corp', issuerNormalized: 'FUELCORP', invoiceNumber: 'F-100', invoiceNumberNormalized: 'F100',
          invoiceDate: new Date('2026-10-01'), dueDate: new Date('2026-10-31'), currency: 'EUR', taxBasis: 'NET',
          netAmount: '1000.00', taxAmount: '0.00', grossAmount: '1000.00', paidAmount: '0.00',
          contentHash: '1'.repeat(64), createdById: cfUserId,
        },
        {
          id: inv2, organizationId: cfOrgId, documentId: doc2, status: 'ACTIVE', direction: 'PAYABLE',
          paymentStatus: 'PARTIALLY_PAID',
          issuerName: 'Old Corp', issuerNormalized: 'OLDCORP', invoiceNumber: 'OLD-1', invoiceNumberNormalized: 'OLD1',
          invoiceDate: new Date('2026-10-05'), dueDate: new Date('2026-11-05'), currency: 'EUR', taxBasis: 'NET',
          netAmount: '800.00', taxAmount: '0.00', grossAmount: '800.00', paidAmount: '300.00', // legacy undated!
          contentHash: '2'.repeat(64), createdById: cfUserId,
        },
      ],
    });

    // Record payment in DECEMBER for an OCTOBER invoice (paidOn != invoiceDate!)
    const payKey = randomUUID();
    await docReconcile.recordPayment(req, inv1, {
      requestKey: payKey,
      paymentAmount: '400.00',
      paidOn: '2026-12-10',
      note: 'Aralık kısmi ödeme',
    });
    // Idempotent replay MUST NOT duplicate payment!
    await docReconcile.recordPayment(req, inv1, {
      requestKey: payKey,
      paymentAmount: '400.00',
      paidOn: '2026-12-10',
    });
    const payments = await docReconcile.listInvoicePayments(req, inv1);
    assert.equal(payments.length, 1);
    assert.equal(payments[0].paidOn, '2026-12-10');

    // Cross-tenant CANNOT view or reverse payments
    await assert.rejects(() => docReconcile.listInvoicePayments(attacker, inv1));
    await assert.rejects(() => docReconcile.reversePayment(attacker, inv1, payments[0].id, 'Attack'));

    // October cash flow MUST NOT fabricate payment dates for either inv1 or legacy inv2!
    const cfOct = await fleet.cashFlow(req, { from: '2026-10-01', to: '2026-10-31', currency: 'EUR', taxBasis: 'NET' });
    assert.equal(cfOct.totalPaid, '0.00');
    assert.equal(cfOct.undatedHistoricalCashPaid, '300.00');

    // December cash flow reflects the exact Dec 10 payment of 400.00!
    const cfDec = await fleet.cashFlow(req, { from: '2026-12-01', to: '2026-12-31', currency: 'EUR', taxBasis: 'NET' });
    assert.equal(cfDec.totalPaid, '400.00');

    // Reverse payment -> paidAmount returns to 0 and status returns to UNPAID
    await docReconcile.reversePayment(req, inv1, payments[0].id, 'Yanlış dekont');
    const afterRev = await prisma.documentInvoice.findUniqueOrThrow({ where: { id: inv1 } });
    assert.equal(afterRev.paidAmount.toFixed(2), '0.00');
    const cfDecAfter = await fleet.cashFlow(req, { from: '2026-12-01', to: '2026-12-31', currency: 'EUR', taxBasis: 'NET' });
    assert.equal(cfDecAfter.totalPaid, '0.00');
  });

  it('Prompt 1/3 regressions: Shipper tax-basis mismatch, missing FX preservation, uninvoiced separation, and month-end budget', async () => {
    const shOrgId = randomUUID();
    const shUserId = randomUUID();
    await prisma.user.create({
      data: { id: shUserId, email: `sh13-${shUserId.slice(0, 6)}@example.test`, passwordHash: 'x', firstName: 'SH', lastName: 'Owner', emailVerifiedAt: new Date() },
    });
    await prisma.organization.create({
      data: { id: shOrgId, name: 'Shipper P13 GmbH', currency: 'EUR', timeZone: 'Europe/Berlin', locale: 'en', activities: ['SHIPPER'] },
    });
    await prisma.organizationMembership.create({
      data: { organizationId: shOrgId, userId: shUserId, role: 'OWNER' },
    });
    const req = makeReq(shOrgId, shUserId, 'OWNER');

    const fUninvoiced = randomUUID();
    const fGross = randomUUID();
    const fFxMissing = randomUUID();
    await prisma.freightListing.createMany({
      data: [
        { id: fUninvoiced, organizationId: shOrgId, originCity: 'Berlin', originCountry: 'DE', destinationCity: 'Paris', destinationCountry: 'FR', cargo: 'Uninv', pickupDate: new Date('2026-04-30'), weightKg: 5000, rateAmount: '1200.00', currency: 'EUR', status: 'ACTIVE' },
        { id: fGross, organizationId: shOrgId, originCity: 'Berlin', originCountry: 'DE', destinationCity: 'Paris', destinationCountry: 'FR', cargo: 'Gross', pickupDate: new Date('2026-04-15'), weightKg: 5000, rateAmount: '1000.00', currency: 'EUR', status: 'ACTIVE' },
        { id: fFxMissing, organizationId: shOrgId, originCity: 'Berlin', originCountry: 'DE', destinationCity: 'London', destinationCountry: 'GB', cargo: 'FxMiss', pickupDate: new Date('2026-04-20'), weightKg: 5000, rateAmount: '800.00', currency: 'GBP', status: 'ACTIVE' },
      ],
    });
    const fGrossDocId = randomUUID();
    const fGrossInvId = randomUUID();
    await prisma.document.create({ data: { id: fGrossDocId, organizationId: shOrgId, category: 'INVOICE', title: 'Gross Inv', status: 'ACTIVE', createdById: shUserId } });
    await prisma.documentInvoice.create({
      data: {
        id: fGrossInvId, organizationId: shOrgId, documentId: fGrossDocId, status: 'ACTIVE', direction: 'PAYABLE',
        issuerName: 'Gross Carrier', issuerNormalized: 'GROSSCARRIER', invoiceNumber: 'GR-100', invoiceNumberNormalized: 'GR100',
        invoiceDate: new Date('2026-04-15'), currency: 'EUR', taxBasis: 'GROSS',
        netAmount: '1000.00', taxAmount: '190.00', grossAmount: '1190.00', contentHash: 'b'.repeat(64), createdById: shUserId,
      },
    });
    await shipper.upsertShipmentCost(req, {
      freightId: fGross, invoiceId: fGrossInvId, carrierName: 'Gross Carrier', agreedAmount: '1000.00',
      currency: 'EUR', taxBasis: 'GROSS',
    });

    const list = await shipper.listShipments(req, { from: '2026-04-01', to: '2026-04-30', currency: 'EUR', taxBasis: 'NET', limit: 50 });
    assert.equal(list.items.length, 3); // GBP shipment with missing FX MUST remain visible!
    const grossRow = list.items.find(i => i.freightId === fGross);
    const fxRow = list.items.find(i => i.freightId === fFxMissing);
    assert.equal(grossRow?.costStatus, 'TAX_BASIS_MISMATCH');
    assert.equal(fxRow?.fxMissing, true);

    const ov = await shipper.overview(req, { from: '2026-04-01', to: '2026-04-30', currency: 'EUR', taxBasis: 'NET' });
    assert.equal(ov.actualSpending, '0.00');
    assert.equal(ov.committedSpending, '0.00');
    assert.equal(ov.plannedOpportunityTotal, '1200.00');

    // Month-end budget (April has 30 days -> Apr 30 unbooked EUR listing appears in plannedOpportunityAmount, NOT actual/committed!)
    await shipper.createBudget(req, {
      scopeKind: 'SHIPPER_FREIGHT', period: '2026-04', corridorKey: '', carrierOrgKey: '',
      currency: 'EUR', taxBasis: 'NET', budgetAmount: '2000.00', alertThresholdPct: 90,
    });
    const budgets = await shipper.listBudgets(req, {});
    const apr = budgets.find(b => b.period === '2026-04');
    assert.ok(apr);
    assert.equal(apr.actualAmount, null);
    assert.equal(apr.committedAmount, '0.00');
    assert.equal(apr.plannedOpportunityAmount, '1200.00');
    assert.equal(apr.coverageStatus, 'PARTIAL');
    assert.ok(apr.unconvertedCurrencies?.includes('GBP'));
  });

  it('Prompt 2/3 regressions: Value Ledger mathematical verification, BILLING_ENTRY derivation, ROI dedupe & WAIT_DISPUTE rejections', async () => {
    const vlOrgId = randomUUID();
    const vlUserId = randomUUID();
    const vlVehicleId = randomUUID();
    const vlDriverId = randomUUID();
    const vlFreightId = randomUUID();
    const vlTripId = randomUUID();
    await prisma.user.create({
      data: { id: vlUserId, email: `vl23-${vlUserId.slice(0, 6)}@example.test`, passwordHash: 'x', firstName: 'VL', lastName: 'Owner', emailVerifiedAt: new Date() },
    });
    await prisma.organization.create({
      data: { id: vlOrgId, name: 'VL P23 Org', currency: 'EUR', timeZone: 'Europe/Berlin', locale: 'en', activities: ['CARRIER', 'SHIPPER'] },
    });
    await prisma.organizationMembership.create({ data: { organizationId: vlOrgId, userId: vlUserId, role: 'OWNER' } });
    await prisma.vehicle.create({ data: { id: vlVehicleId, organizationId: vlOrgId, plate: 'M-VL-23', plateCountry: 'DE', plateKey: `MVL${vlVehicleId.slice(0, 5)}`, make: 'MAN', model: 'TGX', type: 'TRACTOR', status: 'AVAILABLE' } });
    await prisma.driver.create({ data: { id: vlDriverId, organizationId: vlOrgId, firstName: 'Max', lastName: 'VL', licenseClass: 'CE', status: 'AVAILABLE' } });
    await prisma.freightListing.create({
      data: { id: vlFreightId, organizationId: vlOrgId, originCity: 'Berlin', originCountry: 'DE', destinationCity: 'Lyon', destinationCountry: 'FR', cargo: 'Goods', pickupDate: new Date('2026-12-10'), weightKg: 9000, rateAmount: '1500.00', currency: 'EUR', status: 'ACTIVE' },
    });
    await prisma.trip.create({
      data: {
        id: vlTripId, organizationId: vlOrgId, reference: `VL-${vlTripId.slice(0, 6)}`, freightId: vlFreightId,
        vehicleId: vlVehicleId, driverId: vlDriverId, snapshot: {}, vehiclePlate: 'M-VL-23', driverName: 'Max VL',
        plannedPickup: new Date('2026-12-10T08:00:00Z'), plannedDelivery: new Date('2026-12-11T18:00:00Z'), status: 'COMPLETED',
      },
    });
    const req = makeReq(vlOrgId, vlUserId, 'OWNER');

    // 1. BILLING_ENTRY forged amount & wrong currency MUST be rejected
    const beId = randomUUID();
    await prisma.billingEntry.create({
      data: { id: beId, organizationId: vlOrgId, key: `be-${beId}`, kind: 'payment', actorId: vlUserId, version: 1, payload: { amount: '120.00', currency: 'EUR' }, createdAt: new Date('2026-12-15T10:00:00Z') },
    });
    await assert.rejects(() => valueLedger.recordEvent(req, {
      eventKind: 'PLATFORM_FEE_COST', category: 'PLATFORM_FEE', sourceKind: 'BILLING_ENTRY', sourceId: beId,
      currency: 'EUR', impactAmount: '999.00', confidence: 'VERIFIED', methodologyVersion: 'vl-1.0',
      baselineSource: { billingEntryId: beId }, period: '2026-12', occurredOn: '2026-12-15',
    }), /eşleşmiyor/);
    await assert.rejects(() => valueLedger.recordEvent(req, {
      eventKind: 'PLATFORM_FEE_COST', category: 'PLATFORM_FEE', sourceKind: 'BILLING_ENTRY', sourceId: beId,
      currency: 'USD', impactAmount: '120.00', confidence: 'VERIFIED', methodologyVersion: 'vl-1.0',
      baselineSource: { billingEntryId: beId }, period: '2026-12', occurredOn: '2026-12-15',
    }), /eşleşmiyor/);

    // 2. BILLING_ENTRY may ONLY represent PLATFORM_FEE_COST (never positive savings or ESTIMATED_IMPACT!)
    await assert.rejects(() => valueLedger.recordEvent(req, {
      eventKind: 'ESTIMATED_IMPACT', category: 'PLATFORM_FEE', sourceKind: 'BILLING_ENTRY', sourceId: beId,
      currency: 'EUR', confidence: 'ESTIMATED', methodologyVersion: 'vl-1.0',
      baselineSource: { billingEntryId: beId }, period: '2026-12', occurredOn: '2026-12-15',
    }), /PLATFORM_FEE_COST/);
    const roiCheck = await valueLedger.monthlyRoi(req, { period: '2026-12', currency: 'EUR' });
    assert.equal(roiCheck.platformFees, '120.00');

    // 3. Manual document verification alone does NOT prove a financial amount (no evidenceInvoiceId!)
    const unverifiedDocId = randomUUID();
    await prisma.document.create({
      data: { id: unverifiedDocId, organizationId: vlOrgId, category: 'INVOICE', title: 'Unverified', status: 'ACTIVE', verificationStatus: 'VERIFIED', createdById: vlUserId },
    });
    const manEv = await valueLedger.recordEvent(req, {
      eventKind: 'ESTIMATED_IMPACT', category: 'ROUTE_TOLL', sourceKind: 'MANUAL_EVIDENCE', sourceId: unverifiedDocId,
      currency: 'EUR', baselineAmount: '500.00', actualOrSelectedAmount: '300.00', confidence: 'ESTIMATED',
      methodologyVersion: 'vl-1.0', baselineSource: { evidenceDocumentId: unverifiedDocId }, period: '2026-12', occurredOn: '2026-12-15',
    });
    await assert.rejects(() => valueLedger.verifyEvent(req, manEv.id, {}), /evidenceInvoiceId|kanıtlamaz/);

    // 4. INVOICE without trusted FinanceShipmentCost overcharge/correction cannot be verified by caller amounts
    const invDocId = randomUUID();
    const invId = randomUUID();
    await prisma.document.create({ data: { id: invDocId, organizationId: vlOrgId, category: 'INVOICE', title: 'Inv Doc', status: 'ACTIVE', createdById: vlUserId } });
    await prisma.documentInvoice.create({
      data: {
        id: invId, organizationId: vlOrgId, documentId: invDocId, status: 'ACTIVE', direction: 'PAYABLE',
        issuerName: 'Vendor', issuerNormalized: 'VENDOR', invoiceNumber: 'INV-VL-1', invoiceNumberNormalized: 'INVVL1',
        invoiceDate: new Date('2026-12-10'), currency: 'EUR', taxBasis: 'NET', netAmount: '400.00', taxAmount: '0.00', grossAmount: '400.00',
        contentHash: '9'.repeat(64), createdById: vlUserId,
      },
    });
    const invEv = await valueLedger.recordEvent(req, {
      eventKind: 'ESTIMATED_IMPACT', category: 'INVOICE_ERROR_CAUGHT', sourceKind: 'INVOICE', sourceId: invId,
      currency: 'EUR', impactAmount: '150.00', confidence: 'ESTIMATED', methodologyVersion: 'vl-1.0',
      baselineSource: { invoiceId: invId }, period: '2026-12', occurredOn: '2026-12-15',
    });
    await assert.rejects(() => valueLedger.verifyEvent(req, invEv.id, {}), /FinanceShipmentCost|türetilmelidir/);

    // 5. Invalid WAIT_DISPUTE (linked FinanceEntry is COST instead of REVENUE) MUST fail verification!
    const costEntryId = randomUUID();
    await prisma.financeEntry.create({
      data: { id: costEntryId, organizationId: vlOrgId, tripId: vlTripId, kind: 'COST', category: 'WAIT', currency: 'EUR', amount: '200.00', transactionOn: new Date('2026-12-11'), actorId: vlUserId, details: {} },
    });
    const disputeId = randomUUID();
    await prisma.waitDisputeCase.create({
      data: {
        id: disputeId, organizationId: vlOrgId, tripId: vlTripId, linkedFinanceEntryId: costEntryId,
        status: 'RESOLVED_AGREED', contractFreeWaitMinutes: 120, totalRecordedWaitMinutes: 240, billableWaitMinutes: 120,
        rateAmount: '100.00', currency: 'EUR', claimedAmount: '200.00', createdById: vlUserId,
      },
    });
    const wdEv = await valueLedger.recordEvent(req, {
      eventKind: 'ESTIMATED_IMPACT', category: 'WAIT_RECOVERY', sourceKind: 'WAIT_DISPUTE', sourceId: disputeId,
      currency: 'EUR', impactAmount: '200.00', confidence: 'ESTIMATED', methodologyVersion: 'vl-1.0',
      baselineSource: { disputeId }, period: '2026-12', occurredOn: '2026-12-11',
    });
    await assert.rejects(() => valueLedger.verifyEvent(req, wdEv.id, {}), /REVENUE/);
  });

  it('Prompt 2/3 regressions: Shipper booking/invoice/currency integrity & CORRIDOR/CARRIER budget scopes', async () => {
    const spOrgId = randomUUID();
    const spUserId = randomUUID();
    const c1OrgId = randomUUID();
    const c2OrgId = randomUUID();
    await prisma.user.create({ data: { id: spUserId, email: `sp23-${spUserId.slice(0, 6)}@example.test`, passwordHash: 'x', firstName: 'SP', lastName: 'Owner', emailVerifiedAt: new Date() } });
    await prisma.organization.createMany({
      data: [
        { id: spOrgId, name: 'Shipper P23', currency: 'EUR', timeZone: 'Europe/Berlin', locale: 'en', activities: ['SHIPPER'] },
        { id: c1OrgId, name: 'Carrier One', currency: 'EUR', timeZone: 'Europe/Berlin', locale: 'en', activities: ['CARRIER'] },
        { id: c2OrgId, name: 'Carrier Two', currency: 'EUR', timeZone: 'Europe/Berlin', locale: 'en', activities: ['CARRIER'] },
      ],
    });
    await prisma.organizationMembership.create({ data: { organizationId: spOrgId, userId: spUserId, role: 'OWNER' } });
    const req = makeReq(spOrgId, spUserId, 'OWNER');

    const f1 = randomUUID();
    const f2 = randomUUID();
    await prisma.freightListing.createMany({
      data: [
        { id: f1, organizationId: spOrgId, originCity: 'Hamburg', originCountry: 'DE', destinationCity: 'Milan', destinationCountry: 'IT', cargo: 'F1', pickupDate: new Date('2026-09-10'), weightKg: 8000, rateAmount: '2000.00', currency: 'EUR', status: 'ACTIVE' },
        { id: f2, organizationId: spOrgId, originCity: 'Berlin', originCountry: 'DE', destinationCity: 'Warsaw', destinationCountry: 'PL', cargo: 'F2', pickupDate: new Date('2026-09-12'), weightKg: 6000, rateAmount: '900.00', currency: 'EUR', status: 'ACTIVE' },
      ],
    });
    const ml1 = randomUUID();
    const ml2 = randomUUID();
    await prisma.marketplaceListing.createMany({
      data: [
        {
          id: ml1, organizationId: spOrgId, freightId: f1, status: 'PUBLISHED',
          title: 'Hamburg-Milan', originCountry: 'DE', originCity: 'Hamburg', destinationCountry: 'IT', destinationCity: 'Milan',
          pickupStart: new Date('2026-09-10T08:00:00Z'), deadline: new Date('2026-09-15T18:00:00Z'),
          weightKg: 8000, category: 'GENERAL', mode: 'FTL', currency: 'EUR', price: '2000.00', terms: {},
        },
        {
          id: ml2, organizationId: spOrgId, freightId: f2, status: 'PUBLISHED',
          title: 'Berlin-Warsaw', originCountry: 'DE', originCity: 'Berlin', destinationCountry: 'PL', destinationCity: 'Warsaw',
          pickupStart: new Date('2026-09-12T08:00:00Z'), deadline: new Date('2026-09-16T18:00:00Z'),
          weightKg: 6000, category: 'GENERAL', mode: 'FTL', currency: 'EUR', price: '900.00', terms: {},
        },
      ],
    });
    const bid1 = randomUUID();
    const bid2 = randomUUID();
    const bid3 = randomUUID();
    await prisma.freightBid.createMany({
      data: [
        { id: bid1, listingId: ml1, carrierId: c1OrgId, status: 'ACCEPTED', version: 1, listingVersion: 1, authorParty: 'CARRIER', validUntil: new Date('2026-09-20T00:00:00Z'), terms: { amount: '1900.00', currency: 'EUR' } },
        { id: bid2, listingId: ml1, carrierId: c2OrgId, status: 'ACCEPTED', version: 1, listingVersion: 1, authorParty: 'CARRIER', validUntil: new Date('2026-09-20T00:00:00Z'), terms: { amount: '1950.00', currency: 'EUR' } },
        { id: bid3, listingId: ml2, carrierId: c1OrgId, status: 'ACCEPTED', version: 1, listingVersion: 1, authorParty: 'CARRIER', validUntil: new Date('2026-09-20T00:00:00Z'), terms: { amount: '850.00', currency: 'EUR' } },
      ],
    });
    const bk1 = randomUUID();
    const bkOtherFreight = randomUUID();
    const c1f1 = randomUUID();
    const c1f2 = randomUUID();
    await prisma.freightListing.createMany({
      data: [
        { id: c1f1, organizationId: c1OrgId, originCity: 'Hamburg', originCountry: 'DE', destinationCity: 'Milan', destinationCountry: 'IT', cargo: 'F1-C1', pickupDate: new Date('2026-09-10'), weightKg: 8000, rateAmount: '1900.00', currency: 'EUR', status: 'ACTIVE' },
        { id: c1f2, organizationId: c1OrgId, originCity: 'Berlin', originCountry: 'DE', destinationCity: 'Warsaw', destinationCountry: 'PL', cargo: 'F2-C1', pickupDate: new Date('2026-09-12'), weightKg: 6000, rateAmount: '850.00', currency: 'EUR', status: 'ACTIVE' },
      ],
    });
    await prisma.marketListingRevision.createMany({
      data: [
        { listingId: ml1, version: 1, actorId: spUserId, terms: {} },
        { listingId: ml2, version: 1, actorId: spUserId, terms: {} },
      ],
    });
    await prisma.marketBidRevision.createMany({
      data: [
        { bidId: bid1, version: 1, listingVersion: 1, actorId: spUserId, authorParty: 'CARRIER', requestKey: randomUUID(), terms: { amount: '1900.00', currency: 'EUR' } },
        { bidId: bid2, version: 1, listingVersion: 1, actorId: spUserId, authorParty: 'CARRIER', requestKey: randomUUID(), terms: { amount: '1950.00', currency: 'EUR' } },
        { bidId: bid3, version: 1, listingVersion: 1, actorId: spUserId, authorParty: 'CARRIER', requestKey: randomUUID(), terms: { amount: '850.00', currency: 'EUR' } },
      ],
    });
    await prisma.transportBooking.createMany({
      data: [
        { id: bk1, listingId: ml1, bidId: bid1, carrierId: c1OrgId, freightId: c1f1, bidVersion: 1, listingVersion: 1, status: 'CONFIRMED', expiresAt: new Date('2026-09-20'), selectedBy: spUserId, confirmedBy: spUserId, confirmedAt: new Date('2026-09-10T09:00:00Z'), snapshot: {} },
        { id: bkOtherFreight, listingId: ml2, bidId: bid3, carrierId: c1OrgId, freightId: c1f2, bidVersion: 1, listingVersion: 1, status: 'CONFIRMED', expiresAt: new Date('2026-09-20'), selectedBy: spUserId, confirmedBy: spUserId, confirmedAt: new Date('2026-09-12T09:00:00Z'), snapshot: {} },
      ],
    });

    // 1. Cross-freight bookingId -> BOOKING_FREIGHT_MISMATCH
    await assert.rejects(() => shipper.upsertShipmentCost(req, {
      freightId: f1, bookingId: bkOtherFreight, currency: 'EUR', taxBasis: 'NET', agreedAmount: '1900.00',
    }), /ait değil/);

    // 2. Relabeling freight.currency (EUR) as GBP without agreedAmount or FX -> rejected!
    await assert.rejects(() => shipper.upsertShipmentCost(req, {
      freightId: f2, bookingId: bkOtherFreight, currency: 'GBP', taxBasis: 'NET',
    }), /dönüşüm kuru/);

    // 3. Invoice bound to bkOtherFreight attached to f1/bk1 -> INVOICE_BOOKING_MISMATCH
    const invDoc = randomUUID();
    const invWrong = randomUUID();
    await prisma.document.create({ data: { id: invDoc, organizationId: spOrgId, category: 'INVOICE', title: 'Wrong Inv', status: 'ACTIVE', createdById: spUserId } });
    await prisma.documentInvoice.create({
      data: {
        id: invWrong, organizationId: spOrgId, documentId: invDoc, bookingId: bkOtherFreight, status: 'ACTIVE', direction: 'PAYABLE',
        issuerName: 'Carrier One', issuerNormalized: 'CARRIERONE', invoiceNumber: 'INV-BK2', invoiceNumberNormalized: 'INVBK2',
        invoiceDate: new Date('2026-09-12'), currency: 'EUR', taxBasis: 'NET', netAmount: '850.00', taxAmount: '0.00', grossAmount: '850.00',
        contentHash: '8'.repeat(64), createdById: spUserId,
      },
    });
    await assert.rejects(() => shipper.upsertShipmentCost(req, {
      freightId: f1, bookingId: bk1, invoiceId: invWrong, currency: 'EUR', taxBasis: 'NET', agreedAmount: '1900.00',
    }), /bookingId|rezervasyona/);

    // 5. Explicit valid booking assignments + CORRIDOR and CARRIER budget scopes
    await shipper.upsertShipmentCost(req, { freightId: f1, bookingId: bk1, currency: 'EUR', taxBasis: 'NET', agreedAmount: '1900.00' });
    await shipper.upsertShipmentCost(req, { freightId: f2, bookingId: bkOtherFreight, currency: 'EUR', taxBasis: 'NET', agreedAmount: '850.00' });
    await shipper.createBudget(req, { scopeKind: 'CORRIDOR', period: '2026-09', corridorKey: 'Hamburg → Milan', carrierOrgKey: '', currency: 'EUR', taxBasis: 'NET', budgetAmount: '2000.00', alertThresholdPct: 90 });
    await shipper.createBudget(req, { scopeKind: 'CARRIER', period: '2026-09', corridorKey: '', carrierOrgKey: c1OrgId, currency: 'EUR', taxBasis: 'NET', budgetAmount: '3000.00', alertThresholdPct: 90 });
    const budgets = await shipper.listBudgets(req, { period: '2026-09' });
    const cor = budgets.find(b => b.scopeKind === 'CORRIDOR');
    const car = budgets.find(b => b.scopeKind === 'CARRIER');
    assert.equal(cor?.actualAmount, '0.00');
    assert.equal(cor?.committedAmount, '1900.00');
    assert.equal(car?.actualAmount, '0.00');
    assert.equal(car?.committedAmount, '2750.00'); // 1900 (f1/bk1) + 850 (f2/bkOtherFreight)
  });

  it('Prompt 2/3 regressions: Cash Flow undated FX integrity, counterparty-aware dedupe & concurrent payment overpayment lock', async () => {
    const ccOrgId = randomUUID();
    const ccUserId = randomUUID();
    await prisma.user.create({ data: { id: ccUserId, email: `cc23-${ccUserId.slice(0, 6)}@example.test`, passwordHash: 'x', firstName: 'CC', lastName: 'Owner', emailVerifiedAt: new Date() } });
    await prisma.organization.create({ data: { id: ccOrgId, name: 'CC Fleet GmbH', currency: 'EUR', timeZone: 'Europe/Berlin', locale: 'en', activities: ['CARRIER'] } });
    await prisma.organizationMembership.create({ data: { organizationId: ccOrgId, userId: ccUserId, role: 'OWNER' } });
    const req = makeReq(ccOrgId, ccUserId, 'OWNER');

    // Seed a today FX rate for GBP -> EUR to prove undated historical GBP payment MUST NOT use today's rate!
    const now = new Date();
    const day = now.toISOString().slice(0, 10);
    const rateDate = new Date(day + 'T00:00:00Z');
    const sourceUrl = 'https://www.tcmb.gov.tr/kurlar/today.xml';
    // A restored test database may already contain today's fixture. Never overwrite an unrelated rate.
    const rate = await prisma.fxRateRecord.upsert({
      where: { provider_rateDate_currencyCode: { provider: 'TCMB_FX', rateDate, currencyCode: 'GBP' } },
      update: {},
      create: {
        id: randomUUID(), provider: 'TCMB_FX', rateDate, currencyCode: 'GBP', quoteCurrency: 'EUR',
        unit: 1, forexBuying: '1.180000', forexSelling: '1.190000', sourceUrl, fetchedAt: now,
        syncRun: { create: {
          id: randomUUID(), providerId: 'TCMB_FX', sourceUrl,
          status: 'SUCCEEDED', freshnessStatus: 'FRESH', httpStatus: 200,
          startedAt: now, finishedAt: now, durationMs: 120,
          recordsFetched: 1, recordsPersisted: 1, recordsRejected: 0, licenseTag: 'TEST_ONLY',
        } },
      },
      include: { syncRun: true },
    });
    assert.equal(rate.syncRun.licenseTag, 'TEST_ONLY');
    assert.equal(rate.syncRun.status, 'SUCCEEDED');
    assert.equal(rate.quoteCurrency, 'EUR');
    assert.equal(rate.unit, 1);
    assert.equal(rate.forexBuying?.toFixed(6), '1.180000');
    assert.equal(rate.forexSelling?.toFixed(6), '1.190000');

    const fxOwner = makeReq(orgAId, ownerAId, 'OWNER');
    try {
      const auto = await receivables.createReceivable(fxOwner, {
        invoiceRef: 'AUTO-' + randomUUID(), customerName: 'Synthetic FX',
        amount: '100.00', currency: 'EUR', issuedOn: day, dueOn: day,
      });
      const autoInput = { idempotencyKey: randomUUID(), amount: '10', currency: 'GBP',
        paidOn: day, method: 'BANK_TRANSFER' as const };
      const first = await receivables.recordPayment(fxOwner, auto.id, autoInput);
      assert.ok(first.payments[0].fxRate);
      const retry = await receivables.recordPayment(fxOwner, auto.id, autoInput);
      assert.deepEqual(retry.payments, first.payments);
      await assert.rejects(() => receivables.recordPayment(fxOwner, auto.id,
        { ...autoInput, fxRate: '1.18', fxSource: 'Manual', fxRateDate: day }), { status: 409 });

      const dHist = randomUUID();
      const dRec = randomUUID();
      const iHist = randomUUID();
      const iShared = randomUUID();
      await prisma.document.createMany({
        data: [
          { id: dHist, organizationId: ccOrgId, category: 'INVOICE', title: 'Hist GBP', status: 'ACTIVE', createdById: ccUserId },
          { id: dRec, organizationId: ccOrgId, category: 'INVOICE', title: 'Shared Ref B', status: 'ACTIVE', createdById: ccUserId },
        ],
      });
      await prisma.documentInvoice.createMany({
        data: [
          {
            id: iHist, organizationId: ccOrgId, documentId: dHist, status: 'ACTIVE', direction: 'PAYABLE', paymentStatus: 'PARTIALLY_PAID',
            issuerName: 'UK Vendor', issuerNormalized: 'UKVENDOR', invoiceNumber: 'UK-HIST-1', invoiceNumberNormalized: 'UKHIST1',
            invoiceDate: new Date('2026-08-01'), currency: 'GBP', taxBasis: 'NET', netAmount: '500.00', taxAmount: '0.00', grossAmount: '500.00', paidAmount: '200.00',
            contentHash: '3'.repeat(64), createdById: ccUserId,
          },
          {
            id: iShared, organizationId: ccOrgId, documentId: dRec, status: 'ACTIVE', direction: 'RECEIVABLE', paymentStatus: 'UNPAID',
            issuerName: 'Beta Logistics', issuerNormalized: 'BETALOGISTICS', invoiceNumber: 'SHARED-001', invoiceNumberNormalized: 'SHARED001',
            invoiceDate: new Date('2026-08-10'), dueDate: new Date('2026-08-20'), currency: 'EUR', taxBasis: 'NET', netAmount: '600.00', taxAmount: '0.00', grossAmount: '600.00', paidAmount: '0.00',
            contentHash: '4'.repeat(64), createdById: ccUserId,
          },
        ],
      });
      // Receivable for Alpha GmbH sharing the SAME invoiceRef 'SHARED-001' MUST NOT suppress Beta Logistics' DocumentInvoice!
      await receivables.createReceivable(req, {
        invoiceRef: 'SHARED-001', customerName: 'Alpha GmbH', amount: '400.00', currency: 'EUR',
        issuedOn: '2026-08-10', dueOn: '2026-08-25',
      });

      const cf = await fleet.cashFlow(req, { from: '2026-08-01', to: '2026-08-31', currency: 'EUR', taxBasis: 'NET' });
      assert.equal(cf.undatedHistoricalCashPaid, '0.00'); // NOT converted with today's 1.19 rate!
      assert.ok((cf.undatedHistoricalByCurrency ?? []).some(x => x.currency === 'GBP' && x.amount === '200.00'));
      assert.ok((cf.unresolvedHistoricalCount ?? 0) >= 1);
      assert.ok(cf.warnings.includes('UNDATED_HISTORICAL_FX_UNAVAILABLE'));
      assert.equal(cf.warnings.includes('DUPLICATE_RECEIVABLE_DOC_INVOICE_SKIPPED'), false);

      // Concurrent payment overpayment prevention (2 × 700.00 on a 1000.00 invoice -> exactly 1 succeeds!)
      const dConc = randomUUID();
      const iConc = randomUUID();
      await prisma.document.create({ data: { id: dConc, organizationId: ccOrgId, category: 'INVOICE', title: 'Concurrent Inv', status: 'ACTIVE', createdById: ccUserId } });
      await prisma.documentInvoice.create({
        data: {
          id: iConc, organizationId: ccOrgId, documentId: dConc, status: 'ACTIVE', direction: 'PAYABLE',
          issuerName: 'Conc Vendor', issuerNormalized: 'CONCVENDOR', invoiceNumber: 'CONC-1', invoiceNumberNormalized: 'CONC1',
          invoiceDate: new Date('2026-12-01'), currency: 'EUR', taxBasis: 'NET', netAmount: '1000.00', taxAmount: '0.00', grossAmount: '1000.00', paidAmount: '0.00',
          contentHash: '5'.repeat(64), createdById: ccUserId,
        },
      });
      const results = await Promise.allSettled([
        docReconcile.recordPayment(req, iConc, { requestKey: randomUUID(), paymentAmount: '700.00', paidOn: '2026-12-10' }),
        docReconcile.recordPayment(req, iConc, { requestKey: randomUUID(), paymentAmount: '700.00', paidOn: '2026-12-11' }),
      ]);
      const okCount = results.filter(r => r.status === 'fulfilled').length;
      const errCount = results.filter(r => r.status === 'rejected').length;
      assert.equal(okCount, 1);
      assert.equal(errCount, 1);
      const finalInv = await prisma.documentInvoice.findUniqueOrThrow({ where: { id: iConc } });
      assert.equal(finalInv.paidAmount.toFixed(2), '700.00');
    } finally {
      if (rate.syncRun.licenseTag === 'TEST_ONLY') {
        await prisma.fxRateRecord.deleteMany({ where: { id: rate.id } });
        await prisma.liveDataSyncRun.deleteMany({ where: { id: rate.syncRunId } });
      }
    }
  });

  it('Prompt 3/3 invariants: Shipper canonical breakdown reconciliation, immutability, independent receivable aging, missing due dates & 1000-record pagination', async () => {
    const p3OrgId = randomUUID();
    const p3UserId = randomUUID();
    await prisma.user.create({ data: { id: p3UserId, email: `p3-${p3UserId.slice(0, 6)}@example.test`, passwordHash: 'x', firstName: 'P3', lastName: 'Owner', emailVerifiedAt: new Date() } });
    await prisma.organization.create({ data: { id: p3OrgId, name: 'Prompt3 Shipper+Fleet', currency: 'EUR', timeZone: 'Europe/Berlin', locale: 'en', activities: ['CARRIER', 'SHIPPER'] } });
    await prisma.organizationMembership.create({ data: { organizationId: p3OrgId, userId: p3UserId, role: 'OWNER' } });
    const req = makeReq(p3OrgId, p3UserId, 'OWNER');

    // Mixed EUR + missing-FX GBP + mismatched GROSS rows
    const fEur = randomUUID();
    const fGbp = randomUUID();
    const fGross = randomUUID();
    await prisma.freightListing.createMany({
      data: [
        { id: fEur, organizationId: p3OrgId, originCity: 'Berlin', originCountry: 'DE', destinationCity: 'Munich', destinationCountry: 'DE', cargo: 'EUR1', pickupDate: new Date('2026-07-10'), weightKg: 4000, rateAmount: '1000.00', currency: 'EUR', status: 'ACTIVE' },
        { id: fGbp, organizationId: p3OrgId, originCity: 'Berlin', originCountry: 'DE', destinationCity: 'London', destinationCountry: 'GB', cargo: 'GBP1', pickupDate: new Date('2026-07-11'), weightKg: 4000, rateAmount: '900.00', currency: 'GBP', status: 'ACTIVE' },
        { id: fGross, organizationId: p3OrgId, originCity: 'Berlin', originCountry: 'DE', destinationCity: 'Rome', destinationCountry: 'IT', cargo: 'GR1', pickupDate: new Date('2026-07-12'), weightKg: 4000, rateAmount: '500.00', currency: 'EUR', status: 'ACTIVE' },
      ],
    });
    await shipper.upsertShipmentCost(req, { freightId: fGross, carrierName: 'GrossCo', agreedAmount: '500.00', currency: 'EUR', taxBasis: 'GROSS' });

    // Immutability: changing currency or taxBasis on existing FinanceShipmentCost MUST fail!
    await assert.rejects(() => shipper.upsertShipmentCost(req, { freightId: fGross, agreedAmount: '500.00', currency: 'USD', taxBasis: 'GROSS' }), /değiştirilemez/);
    await assert.rejects(() => shipper.upsertShipmentCost(req, { freightId: fGross, agreedAmount: '500.00', currency: 'EUR', taxBasis: 'NET' }), /değiştirilemez/);

    // Canonical aggregation invariants across headline, carrierBreakdown, corridorBreakdown & monthlyTrend
    const ov = await shipper.overview(req, { from: '2026-07-01', to: '2026-07-31', currency: 'EUR', taxBasis: 'NET' });
    assert.equal(ov.excludedRowCount, 2); // GBP + GROSS excluded!
    assert.equal(ov.actualSpending, '0.00');
    assert.equal(ov.totalSpending, '0.00');
    assert.equal(ov.committedSpending, '0.00');
    assert.equal(ov.plannedOpportunityTotal, '1000.00');
    assert.equal(ov.totalExposure, '0.00');
    assert.equal(ov.carrierBreakdown.reduce((s, c) => s + Number(c.agreedTotal), 0).toFixed(2), ov.agreedTotal);
    assert.equal(ov.corridorBreakdown.reduce((s, c) => s + Number(c.totalSpending), 0).toFixed(2), ov.actualSpending);
    assert.equal(ov.corridorBreakdown.reduce((s, c) => s + Number(c.committedSpending ?? 0), 0).toFixed(2), ov.committedSpending);
    assert.equal(ov.monthlyTrend.reduce((s, m) => s + Number(m.spending), 0).toFixed(2), ov.actualSpending);
    assert.equal(ov.monthlyTrend.reduce((s, m) => s + Number(m.planned ?? 0), 0).toFixed(2), ov.plannedOpportunityTotal);

    // RECEIVABLE invoice rejected on shipper carrier-cost line
    const dRec = randomUUID();
    const dNoDue = randomUUID();
    const iRec = randomUUID();
    const iNoDue = randomUUID();
    await prisma.document.createMany({
      data: [
        { id: dRec, organizationId: p3OrgId, category: 'INVOICE', title: 'Indep Rec', status: 'ACTIVE', createdById: p3UserId },
        { id: dNoDue, organizationId: p3OrgId, category: 'INVOICE', title: 'No Due', status: 'ACTIVE', createdById: p3UserId },
      ],
    });
    await prisma.documentInvoice.createMany({
      data: [
        {
          id: iRec, organizationId: p3OrgId, documentId: dRec, status: 'ACTIVE', direction: 'RECEIVABLE',
          issuerName: 'Solo Customer', issuerNormalized: 'SOLOCUSTOMER', invoiceNumber: 'REC-SOLO-1', invoiceNumberNormalized: 'RECSOLO1',
          invoiceDate: new Date('2026-07-01'), dueDate: new Date('2026-07-15'), currency: 'EUR', taxBasis: 'NET',
          netAmount: '1200.00', taxAmount: '0.00', grossAmount: '1200.00', paidAmount: '0.00', contentHash: '6'.repeat(64), createdById: p3UserId,
        },
        {
          id: iNoDue, organizationId: p3OrgId, documentId: dNoDue, status: 'ACTIVE', direction: 'PAYABLE',
          issuerName: 'NoDue Vendor', issuerNormalized: 'NODUEVENDOR', invoiceNumber: 'ND-1', invoiceNumberNormalized: 'ND1',
          invoiceDate: new Date('2026-07-05'), dueDate: null, currency: 'EUR', taxBasis: 'NET',
          netAmount: '300.00', taxAmount: '0.00', grossAmount: '300.00', paidAmount: '0.00', contentHash: '7'.repeat(64), createdById: p3UserId,
        },
      ],
    });
    await assert.rejects(() => shipper.upsertShipmentCost(req, { freightId: fEur, invoiceId: iRec, currency: 'EUR', taxBasis: 'NET' }), /PAYABLE/);

    // Independent DocumentInvoice receivable appears in aging + missing dueDate flagged!
    const cf = await fleet.cashFlow(req, { from: '2026-07-01', to: '2026-07-31', currency: 'EUR', taxBasis: 'NET' });
    assert.equal(cf.receivableAging.totalOutstanding, '1200.00');
    assert.equal(cf.missingDueDateCount, 1);
    assert.ok(cf.warnings.includes('INVOICE_MISSING_DUE_DATE'));

    // Missing BillingEntry payload currency produces FX_UNAVAILABLE (never substitutes target currency!)
    await prisma.billingEntry.create({
      data: { id: randomUUID(), organizationId: p3OrgId, key: `nocur-${randomUUID()}`, kind: 'payment', actorId: p3UserId, version: 1, payload: { amount: '99.00' }, createdAt: new Date('2026-07-10T10:00:00Z') },
    });
    const roiBad = await valueLedger.monthlyRoi(req, { period: '2026-07', currency: 'EUR' });
    assert.equal(roiBad.roiStatus, 'FX_UNAVAILABLE');
    assert.equal(roiBad.verifiedRoiRatio, null);
    assert.ok(roiBad.warnings.includes('BILLING_CURRENCY_MISSING'));

    // 1,000-record deterministic cursor pagination test (no silent truncation)
    const bulkOrgId = randomUUID();
    await prisma.organization.create({ data: { id: bulkOrgId, name: 'Bulk 1000 Shipper', currency: 'EUR', timeZone: 'Europe/Berlin', locale: 'en', activities: ['SHIPPER'] } });
    await prisma.organizationMembership.create({ data: { organizationId: bulkOrgId, userId: p3UserId, role: 'OWNER' } });
    const bulkReq = makeReq(bulkOrgId, p3UserId, 'OWNER');
    await prisma.freightListing.createMany({
      data: Array.from({ length: 1000 }, (_, i) => ({
        id: randomUUID(), organizationId: bulkOrgId, originCity: 'DE', originCountry: 'DE',
        destinationCity: 'FR', destinationCountry: 'FR', cargo: `B1000-${i}`,
        pickupDate: new Date('2026-05-15'), weightKg: 1000, rateAmount: '10.00', currency: 'EUR', status: 'ACTIVE' as const,
      })),
    });
    const bulkOv = await shipper.overview(bulkReq, { from: '2026-05-01', to: '2026-05-31', currency: 'EUR', taxBasis: 'NET' });
    assert.equal(bulkOv.shipmentCount, 1000);
    assert.equal(bulkOv.actualSpending, '0.00');
    assert.equal(bulkOv.totalSpending, '0.00');
    assert.equal(bulkOv.committedSpending, '0.00');
    assert.equal(bulkOv.plannedOpportunityTotal, '10000.00');
    assert.equal(bulkOv.totalExposure, '0.00');
    let seen = 0;
    let cursor: string | undefined;
    for (let p = 0; p < 10; p++) {
      const page = await shipper.listShipments(bulkReq, { from: '2026-05-01', to: '2026-05-31', currency: 'EUR', taxBasis: 'NET', cursor, limit: 200 });
      seen += page.items.length;
      if (!page.nextCursor) break;
      cursor = page.nextCursor;
    }
    assert.equal(seen, 1000);
  });

  it('Independent Audit P0/P1/P2 adversarial regressions: MANUAL_EVIDENCE signed loss & alias dedupe, DISPUTED/VOIDED invoice rejection, fabricated booking rejection, reconciler gate, shipper 45k commitment & carrier denominators', async () => {
    const audOrgId = randomUUID();
    const audUserId = randomUUID();
    const audCarrierId = randomUUID();
    await prisma.user.create({ data: { id: audUserId, email: `aud-${audUserId.slice(0, 6)}@example.test`, passwordHash: 'x', firstName: 'Aud', lastName: 'Owner', emailVerifiedAt: new Date() } });
    await prisma.organization.createMany({
      data: [
        { id: audOrgId, name: 'Audit Shipper TRY', currency: 'TRY', timeZone: 'Europe/Istanbul', locale: 'tr', activities: ['SHIPPER'] },
        { id: audCarrierId, name: 'Audit Carrier TR', currency: 'TRY', timeZone: 'Europe/Istanbul', locale: 'tr', activities: ['CARRIER'] },
      ],
    });
    await prisma.organizationMembership.create({ data: { organizationId: audOrgId, userId: audUserId, role: 'OWNER' } });
    const req = makeReq(audOrgId, audUserId, 'OWNER');

    // A. Shipper 3-step regression fixture:
    // 1) Unbooked listing, TRY 45,000 -> actual = 0, committed = 0, exposure = 0, planned = 45,000!
    const f45 = randomUUID();
    await prisma.freightListing.create({
      data: { id: f45, organizationId: audOrgId, originCity: 'Bursa', originCountry: 'TR', destinationCity: 'Berlin', destinationCountry: 'DE', cargo: 'Palet', pickupDate: new Date('2026-12-15'), weightKg: 9000, rateAmount: '45000.00', currency: 'TRY', status: 'ACTIVE' },
    });
    const ov45Unbooked = await shipper.overview(req, { from: '2026-12-01', to: '2026-12-31', currency: 'TRY', taxBasis: 'NET' });
    assert.equal(ov45Unbooked.actualSpending, '0.00');
    assert.equal(ov45Unbooked.totalSpending, '0.00');
    assert.equal(ov45Unbooked.committedSpending, '0.00');
    assert.equal(ov45Unbooked.totalExposure, '0.00');
    assert.equal(ov45Unbooked.plannedOpportunityTotal, '45000.00');
    assert.equal(ov45Unbooked.costPerShipment, null);
    const decUnbooked = ov45Unbooked.monthlyTrend.find(p => p.period === '2026-12');
    assert.equal(decUnbooked?.spending, '0.00');
    assert.equal(decUnbooked?.committed, '0.00');
    assert.equal(decUnbooked?.planned, '45000.00');

    // 2) Confirmed booking (no invoice) -> committed = 45,000, exposure = 45,000, planned = 0!
    const ml45 = randomUUID();
    const bid45 = randomUUID();
    const bk45 = randomUUID();
    const cf45 = randomUUID();
    await prisma.freightListing.create({ data: { id: cf45, organizationId: audCarrierId, originCity: 'Bursa', originCountry: 'TR', destinationCity: 'Berlin', destinationCountry: 'DE', cargo: 'Palet-C', pickupDate: new Date('2026-12-15'), weightKg: 9000, rateAmount: '45000.00', currency: 'TRY', status: 'ACTIVE' } });
    await prisma.marketplaceListing.create({ data: { id: ml45, organizationId: audOrgId, freightId: f45, status: 'PUBLISHED', title: 'Bursa-Berlin', originCountry: 'TR', originCity: 'Bursa', destinationCountry: 'DE', destinationCity: 'Berlin', pickupStart: new Date('2026-12-15T08:00:00Z'), deadline: new Date('2026-12-18T18:00:00Z'), weightKg: 9000, category: 'GENERAL', mode: 'FTL', currency: 'TRY', price: '45000.00', terms: {} } });
    await prisma.marketListingRevision.create({ data: { listingId: ml45, version: 1, actorId: audUserId, terms: {} } });
    await prisma.freightBid.create({ data: { id: bid45, listingId: ml45, carrierId: audCarrierId, status: 'ACCEPTED', version: 1, listingVersion: 1, authorParty: 'CARRIER', validUntil: new Date('2026-12-25T00:00:00Z'), terms: { amount: '45000.00', currency: 'TRY' } } });
    await prisma.marketBidRevision.create({ data: { bidId: bid45, version: 1, listingVersion: 1, actorId: audUserId, authorParty: 'CARRIER', requestKey: randomUUID(), terms: { amount: '45000.00', currency: 'TRY' } } });
    await prisma.transportBooking.create({ data: { id: bk45, listingId: ml45, bidId: bid45, carrierId: audCarrierId, freightId: cf45, bidVersion: 1, listingVersion: 1, status: 'CONFIRMED', expiresAt: new Date('2026-12-25'), selectedBy: audUserId, confirmedBy: audUserId, confirmedAt: new Date('2026-12-15T09:00:00Z'), snapshot: {} } });
    const ov45Booked = await shipper.overview(req, { from: '2026-12-01', to: '2026-12-31', currency: 'TRY', taxBasis: 'NET' });
    assert.equal(ov45Booked.actualSpending, '0.00');
    assert.equal(ov45Booked.committedSpending, '45000.00');
    assert.equal(ov45Booked.totalExposure, '45000.00');
    assert.equal(ov45Booked.plannedOpportunityTotal, '0.00');

    // B. Carrier denominator check: 2 shipments (1 invoiced at 12,000 TRY / 10t, 1 uninvoiced at 8,000 TRY / 10t)
    const fInv = randomUUID();
    const dInv = randomUUID();
    const inv1 = randomUUID();
    await prisma.freightListing.create({
      data: { id: fInv, organizationId: audOrgId, originCity: 'Bursa', originCountry: 'TR', destinationCity: 'Berlin', destinationCountry: 'DE', cargo: 'Inv', pickupDate: new Date('2026-12-16'), weightKg: 10000, rateAmount: '12000.00', currency: 'TRY', status: 'ACTIVE' },
    });
    await prisma.document.create({ data: { id: dInv, organizationId: audOrgId, category: 'INVOICE', title: 'Audit Inv', status: 'ACTIVE', verificationStatus: 'VERIFIED', createdById: audUserId } });
    await prisma.documentInvoice.create({
      data: {
        id: inv1, organizationId: audOrgId, documentId: dInv, status: 'ACTIVE', direction: 'PAYABLE',
        issuerName: 'Carrier X', issuerNormalized: 'CARRIERX', invoiceNumber: 'AX-1', invoiceNumberNormalized: 'AX1',
        invoiceDate: new Date('2026-12-16'), currency: 'TRY', taxBasis: 'NET', netAmount: '12000.00', taxAmount: '0.00', grossAmount: '12000.00',
        contentHash: 'c'.repeat(64), createdById: audUserId,
      },
    });
    // Manual invoicedAmount WITHOUT invoiceId MUST be rejected!
    await assert.rejects(() => shipper.upsertShipmentCost(req, {
      freightId: fInv, agreedAmount: '12000.00', invoicedAmount: '12000.00', currency: 'TRY', taxBasis: 'NET',
    }), /DocumentInvoice/);
    // Direct status RECONCILED on ordinary upsert MUST be rejected!
    await assert.rejects(() => shipper.upsertShipmentCost(req, {
      freightId: fInv, invoiceId: inv1, carrierName: 'Carrier X', agreedAmount: '12000.00', currency: 'TRY', taxBasis: 'NET', status: 'RECONCILED' as unknown as 'INVOICED',
    }), /RECONCILED/);
    // Currency mismatch bypass with manual invoicedAmount MUST be rejected!
    await assert.rejects(() => shipper.upsertShipmentCost(req, {
      freightId: fInv, invoiceId: inv1, carrierName: 'Carrier X', agreedAmount: '12000.00', invoicedAmount: '12000.00', currency: 'EUR', taxBasis: 'NET',
    }), /para birimi/);
    // Valid link + 2nd uninvoiced freight under same carrierName (explicit cost record for Carrier X)
    const fCar2 = randomUUID();
    await prisma.freightListing.create({ data: { id: fCar2, organizationId: audOrgId, originCity: 'Bursa', originCountry: 'TR', destinationCity: 'Berlin', destinationCountry: 'DE', cargo: 'Uninv2', pickupDate: new Date('2026-12-17'), weightKg: 10000, rateAmount: '8000.00', currency: 'TRY', status: 'ACTIVE' } });
    await shipper.upsertShipmentCost(req, { freightId: fInv, invoiceId: inv1, carrierName: 'Carrier X', agreedAmount: '12000.00', currency: 'TRY', taxBasis: 'NET' });
    await shipper.upsertShipmentCost(req, { freightId: fCar2, carrierName: 'Carrier X', agreedAmount: '8000.00', currency: 'TRY', taxBasis: 'NET' });
    const cmp = await shipper.carrierComparison(req, { from: '2026-12-01', to: '2026-12-31', currency: 'TRY', taxBasis: 'NET' });
    const cx = cmp.find(c => c.carrierName === 'Carrier X');
    assert.ok(cx);
    assert.equal(cx.shipmentCount, 2);
    assert.equal(cx.invoicedShipmentCount, 1);
    assert.equal(cx.avgCostPerShipment, '12000.00'); // 12,000 / 1 (NOT 6,000!)
    assert.equal(cx.avgCostPerTonne, '1200.00'); // 12,000 / 10t (NOT 631.58!)

    // C. MANUAL_EVIDENCE signed loss (overrun) CANNOT become verified savings!
    const fLoss = randomUUID();
    const dLoss = randomUUID();
    const invLoss = randomUUID();
    await prisma.freightListing.create({
      data: { id: fLoss, organizationId: audOrgId, originCity: 'Izmir', originCountry: 'TR', destinationCity: 'Lyon', destinationCountry: 'FR', cargo: 'Loss', pickupDate: new Date('2026-12-10'), weightKg: 5000, rateAmount: '10000.00', currency: 'TRY', status: 'ACTIVE' },
    });
    await prisma.document.create({
      data: {
        id: dLoss, organizationId: audOrgId, category: 'INVOICE', title: 'Loss Inv', status: 'ACTIVE',
        verificationStatus: 'VERIFIED', verificationSourceLevel: 'MANUAL_INTERNAL_REVIEW', verifiedById: audUserId, verifiedAt: new Date('2026-12-10T10:00:00Z'),
        verifiedAmount: '10000.00', verifiedCurrency: 'TRY', verifiedTaxBasis: 'NET', createdById: audUserId,
      },
    });
    await prisma.documentLink.create({ data: { organizationId: audOrgId, documentId: dLoss, entityKind: 'FREIGHT', entityId: fLoss } });
    await prisma.documentInvoice.create({
      data: {
        id: invLoss, organizationId: audOrgId, documentId: dLoss, status: 'ACTIVE', direction: 'PAYABLE',
        issuerName: 'Loss Co', issuerNormalized: 'LOSSCO', invoiceNumber: 'LS-1', invoiceNumberNormalized: 'LS1',
        invoiceDate: new Date('2026-12-10'), currency: 'TRY', taxBasis: 'NET', netAmount: '12500.00', taxAmount: '0.00', grossAmount: '12500.00',
        contentHash: 'd'.repeat(64), createdById: audUserId,
      },
    });
    const lossCost = await shipper.upsertShipmentCost(req, {
      freightId: fLoss, invoiceId: invLoss, carrierName: 'Loss Co', agreedAmount: '10000.00', contractedBenchmarkAmount: '10000.00',
      baselineSource: { evidenceDocumentId: dLoss }, currency: 'TRY', taxBasis: 'NET',
    });
    await shipper.reconcileShipmentCost(req, lossCost.id, { invoiceId: invLoss });
    // P0: RECONCILED record MUST reject ordinary financial mutations via upsertShipmentCost!
    await assert.rejects(() => shipper.upsertShipmentCost(req, {
      freightId: fLoss, agreedAmount: '9999.00', currency: 'TRY', taxBasis: 'NET',
    }), /RECONCILED/);
    // Spoofed sourceId != evidenceInvoiceId MUST be rejected!
    await assert.rejects(() => valueLedger.recordEvent(req, {
      eventKind: 'ESTIMATED_IMPACT', category: 'ROUTE_TOLL', sourceKind: 'MANUAL_EVIDENCE', sourceId: randomUUID(),
      currency: 'TRY', impactAmount: '2500.00', confidence: 'ESTIMATED', methodologyVersion: 'vl-1.0',
      baselineSource: { evidenceInvoiceId: invLoss }, period: '2026-12', occurredOn: '2026-12-10',
    }), /sourceId değeri evidenceInvoiceId/);
    // Valid sourceId = invLoss, try verifying overrun (10000 - 12500 = -2500) -> MUST fail!
    const lossEv = await valueLedger.recordEvent(req, {
      eventKind: 'ESTIMATED_IMPACT', category: 'ROUTE_TOLL', sourceKind: 'MANUAL_EVIDENCE', sourceId: invLoss,
      currency: 'TRY', impactAmount: '2500.00', confidence: 'ESTIMATED', methodologyVersion: 'vl-1.0',
      baselineSource: { evidenceInvoiceId: invLoss }, period: '2026-12', occurredOn: '2026-12-10',
    });
    await assert.rejects(() => valueLedger.verifyEvent(req, lossEv.id, {}), /olumsuz fark|tasarruf olarak doğrulanamaz/);

    // D. Concurrent duplicate ValueLedgerEvent creation -> exactly 1 succeeds!
    const fDup = randomUUID();
    const dDup = randomUUID();
    const invDup = randomUUID();
    await prisma.freightListing.create({ data: { id: fDup, organizationId: audOrgId, originCity: 'A', originCountry: 'TR', destinationCity: 'B', destinationCountry: 'DE', cargo: 'Dup', pickupDate: new Date('2026-12-12'), weightKg: 4000, rateAmount: '5000.00', currency: 'TRY', status: 'ACTIVE' } });
    await prisma.document.create({ data: { id: dDup, organizationId: audOrgId, category: 'INVOICE', title: 'Dup', status: 'ACTIVE', verificationStatus: 'VERIFIED', createdById: audUserId } });
    await prisma.documentInvoice.create({
      data: {
        id: invDup, organizationId: audOrgId, documentId: dDup, status: 'ACTIVE', direction: 'PAYABLE',
        issuerName: 'Dup Co', issuerNormalized: 'DUPCO', invoiceNumber: 'DP-1', invoiceNumberNormalized: 'DP1',
        invoiceDate: new Date('2026-12-12'), currency: 'TRY', taxBasis: 'NET', netAmount: '5000.00', taxAmount: '0.00', grossAmount: '5000.00',
        contentHash: '1'.repeat(64).slice(0, 63) + 'z', createdById: audUserId,
      },
    });
    const concVl = await Promise.allSettled([
      valueLedger.recordEvent(req, { requestKey: randomUUID(), eventKind: 'ESTIMATED_IMPACT', category: 'INVOICE_ERROR_CAUGHT', sourceKind: 'INVOICE', sourceId: invDup, currency: 'TRY', impactAmount: '100.00', confidence: 'ESTIMATED', methodologyVersion: 'vl-1.0', baselineSource: { invoiceId: invDup }, period: '2026-12', occurredOn: '2026-12-12' }),
      valueLedger.recordEvent(req, { requestKey: randomUUID(), eventKind: 'ESTIMATED_IMPACT', category: 'ROUTE_TOLL', sourceKind: 'MANUAL_EVIDENCE', sourceId: invDup, currency: 'TRY', impactAmount: '100.00', confidence: 'ESTIMATED', methodologyVersion: 'vl-1.0', baselineSource: { evidenceInvoiceId: invDup }, period: '2026-12', occurredOn: '2026-12-12' }),
    ]);
    assert.equal(concVl.filter(r => r.status === 'fulfilled').length, 1);
    assert.equal(concVl.filter(r => r.status === 'rejected').length, 1);

    // E. DISPUTED invoice & bare VOIDED invoice CANNOT verify savings!
    const fDisp = randomUUID();
    const dDisp = randomUUID();
    const invDisp = randomUUID();
    await prisma.freightListing.create({ data: { id: fDisp, organizationId: audOrgId, originCity: 'A', originCountry: 'TR', destinationCity: 'B', destinationCountry: 'DE', cargo: 'Disp', pickupDate: new Date('2026-12-13'), weightKg: 4000, rateAmount: '4000.00', currency: 'TRY', status: 'ACTIVE' } });
    await prisma.document.create({ data: { id: dDisp, organizationId: audOrgId, category: 'INVOICE', title: 'Disp', status: 'ACTIVE', createdById: audUserId } });
    await prisma.documentInvoice.create({
      data: {
        id: invDisp, organizationId: audOrgId, documentId: dDisp, status: 'ACTIVE', direction: 'PAYABLE',
        issuerName: 'Disp Co', issuerNormalized: 'DISPCO', invoiceNumber: 'DSP-1', invoiceNumberNormalized: 'DSP1',
        invoiceDate: new Date('2026-12-13'), currency: 'TRY', taxBasis: 'NET', netAmount: '5000.00', taxAmount: '0.00', grossAmount: '5000.00',
        contentHash: 'f'.repeat(63) + '1', createdById: audUserId,
      },
    });
    await shipper.upsertShipmentCost(req, { freightId: fDisp, invoiceId: invDisp, carrierName: 'Disp Co', agreedAmount: '4000.00', currency: 'TRY', taxBasis: 'NET', status: 'DISPUTED' });
    const dispEv = await valueLedger.recordEvent(req, { eventKind: 'ESTIMATED_IMPACT', category: 'INVOICE_ERROR_CAUGHT', sourceKind: 'INVOICE', sourceId: invDisp, currency: 'TRY', impactAmount: '1000.00', confidence: 'ESTIMATED', methodologyVersion: 'vl-1.0', baselineSource: { invoiceId: invDisp }, period: '2026-12', occurredOn: '2026-12-13' });
    await assert.rejects(() => valueLedger.verifyEvent(req, dispEv.id, {}), /DISPUTED/);

    // Bare VOIDED invoice without correctionInvoiceId MUST fail!
    const fVoid = randomUUID();
    const dVoid = randomUUID();
    const invVoid = randomUUID();
    const dRepl = randomUUID();
    const invRepl = randomUUID();
    await prisma.freightListing.create({ data: { id: fVoid, organizationId: audOrgId, originCity: 'A', originCountry: 'TR', destinationCity: 'B', destinationCountry: 'DE', cargo: 'Void', pickupDate: new Date('2026-12-14'), weightKg: 4000, rateAmount: '4000.00', currency: 'TRY', status: 'ACTIVE' } });
    await prisma.document.createMany({
      data: [
        { id: dVoid, organizationId: audOrgId, category: 'INVOICE', title: 'Void Orig', status: 'ACTIVE', createdById: audUserId },
        { id: dRepl, organizationId: audOrgId, category: 'INVOICE', title: 'Repl Inv', status: 'ACTIVE', createdById: audUserId },
      ],
    });
    await prisma.documentInvoice.createMany({
      data: [
        { id: invVoid, organizationId: audOrgId, documentId: dVoid, status: 'VOIDED', voidedAt: new Date(), voidReason: 'Overcharge', direction: 'PAYABLE', issuerName: 'V', issuerNormalized: 'V', invoiceNumber: 'VD-1', invoiceNumberNormalized: 'VD1', invoiceDate: new Date('2026-12-14'), currency: 'TRY', taxBasis: 'NET', netAmount: '5000.00', taxAmount: '0.00', grossAmount: '5000.00', contentHash: 'f'.repeat(63) + '2', createdById: audUserId },
        { id: invRepl, organizationId: audOrgId, documentId: dRepl, originalInvoiceId: invVoid, status: 'ACTIVE', direction: 'PAYABLE', issuerName: 'V', issuerNormalized: 'V', invoiceNumber: 'VD-2', invoiceNumberNormalized: 'VD2', invoiceDate: new Date('2026-12-19'), currency: 'TRY', taxBasis: 'NET', netAmount: '4000.00', taxAmount: '0.00', grossAmount: '4000.00', contentHash: 'f'.repeat(63) + '3', createdById: audUserId },
      ],
    });
    await prisma.financeShipmentCost.create({
      data: { id: randomUUID(), organizationId: audOrgId, freightId: fVoid, bookingKey: '', invoiceId: invVoid, carrierName: 'V', corridorKey: 'A → B', weightKg: 4000, agreedAmount: '4000.00', invoicedAmount: '5000.00', currency: 'TRY', taxBasis: 'NET', status: 'INVOICED', createdById: audUserId },
    });
    const voidEv = await valueLedger.recordEvent(req, { eventKind: 'ESTIMATED_IMPACT', category: 'INVOICE_ERROR_CAUGHT', sourceKind: 'INVOICE', sourceId: invVoid, currency: 'TRY', impactAmount: '1000.00', confidence: 'ESTIMATED', methodologyVersion: 'vl-1.0', baselineSource: { invoiceId: invVoid }, period: '2026-12', occurredOn: '2026-12-14' });
    await assert.rejects(() => valueLedger.verifyEvent(req, voidEv.id, {}), /correctionInvoiceId/);
    // Reverse bare voidEv & create WITH replacement invoice -> verifies with replacement invoiceDate!
    await valueLedger.reverseEvent(req, voidEv.id, 'Eksik kanıt');
    const voidEvOk = await valueLedger.recordEvent(req, { eventKind: 'ESTIMATED_IMPACT', category: 'INVOICE_ERROR_CAUGHT', sourceKind: 'INVOICE', sourceId: invVoid, currency: 'TRY', impactAmount: '1000.00', confidence: 'ESTIMATED', methodologyVersion: 'vl-1.0', baselineSource: { invoiceId: invVoid, correctionInvoiceId: invRepl, correctionType: 'REPLACEMENT_INVOICE' }, period: '2026-12', occurredOn: '2026-12-14' });
    const voidVerified = await valueLedger.verifyEvent(req, voidEvOk.id, {});
    assert.equal(voidVerified.confidence, 'VERIFIED');
    assert.equal(voidVerified.impactAmount, '1000.00');
    assert.equal(voidVerified.occurredOn, '2026-12-19');

    // F. Fabricated BOOKING benchmark without invoice CANNOT become VERIFIED & discoverCandidates canonical dedupe matches!
    const fBk = randomUUID();
    const mlBk = randomUUID();
    const bidBk = randomUUID();
    const bkId = randomUUID();
    const cfBk = randomUUID();
    await prisma.freightListing.createMany({
      data: [
        { id: fBk, organizationId: audOrgId, originCity: 'K', originCountry: 'TR', destinationCity: 'L', destinationCountry: 'DE', cargo: 'Bk', pickupDate: new Date('2026-12-17'), weightKg: 6000, rateAmount: '9000.00', currency: 'TRY', status: 'ACTIVE' },
        { id: cfBk, organizationId: audCarrierId, originCity: 'K', originCountry: 'TR', destinationCity: 'L', destinationCountry: 'DE', cargo: 'Bk-C', pickupDate: new Date('2026-12-17'), weightKg: 6000, rateAmount: '8000.00', currency: 'TRY', status: 'ACTIVE' },
      ],
    });
    await prisma.marketplaceListing.create({ data: { id: mlBk, organizationId: audOrgId, freightId: fBk, status: 'PUBLISHED', title: 'KL', originCountry: 'TR', originCity: 'K', destinationCountry: 'DE', destinationCity: 'L', pickupStart: new Date('2026-12-17T08:00:00Z'), deadline: new Date('2026-12-19T18:00:00Z'), weightKg: 6000, category: 'GENERAL', mode: 'FTL', currency: 'TRY', price: '9000.00', terms: {} } });
    await prisma.marketListingRevision.create({ data: { listingId: mlBk, version: 1, actorId: audUserId, terms: {} } });
    await prisma.freightBid.create({ data: { id: bidBk, listingId: mlBk, carrierId: audCarrierId, status: 'ACCEPTED', version: 1, listingVersion: 1, authorParty: 'CARRIER', validUntil: new Date('2026-12-25T00:00:00Z'), terms: { amount: '8000.00', currency: 'TRY' } } });
    await prisma.marketBidRevision.create({ data: { bidId: bidBk, version: 1, listingVersion: 1, actorId: audUserId, authorParty: 'CARRIER', requestKey: randomUUID(), terms: { amount: '8000.00', currency: 'TRY' } } });
    await prisma.transportBooking.create({ data: { id: bkId, listingId: mlBk, bidId: bidBk, carrierId: audCarrierId, freightId: cfBk, bidVersion: 1, listingVersion: 1, status: 'CONFIRMED', expiresAt: new Date('2026-12-25'), selectedBy: audUserId, confirmedBy: audUserId, confirmedAt: new Date('2026-12-17T09:00:00Z'), snapshot: {} } });
    await shipper.upsertShipmentCost(req, { freightId: fBk, bookingId: bkId, contractedBenchmarkAmount: '12000.00', agreedAmount: '8000.00', currency: 'TRY', taxBasis: 'NET' });
    const candsBefore = await valueLedger.discoverCandidates(req, '2026-12');
    const bkCand = candsBefore.find(c => c.sourceKind === 'BOOKING' && c.sourceId === bkId);
    assert.ok(bkCand);
    assert.equal(bkCand.dedupeKey, `BOOKING:${bkId}`);
    assert.equal(bkCand.alreadyRecorded, false);
    assert.equal(bkCand.confidence, 'ESTIMATED');
    const bkEv = await valueLedger.recordEvent(req, { eventKind: 'ESTIMATED_IMPACT', category: 'BID_NEGOTIATION', sourceKind: 'BOOKING', sourceId: bkId, currency: 'TRY', impactAmount: '4000.00', confidence: 'ESTIMATED', methodologyVersion: 'vl-1.0', baselineSource: { bookingId: bkId }, period: '2020-01', occurredOn: '2020-01-01' });
    assert.equal(bkEv.period, '2026-12'); // Authoritative booking date, NOT caller 2020-01!
    await assert.rejects(() => valueLedger.verifyEvent(req, bkEv.id, {}), /baselineDocumentId|evidenceDocumentId|Aktif PAYABLE/);
    const candsAfter = await valueLedger.discoverCandidates(req, '2026-12');
    assert.equal(candsAfter.find(c => c.sourceKind === 'BOOKING' && c.sourceId === bkId)?.alreadyRecorded, true);

    // G. Final Audit P0/P1 adversarial suite:
    // G1. Baseline document MUST be VERIFIED + verifiedAmount/Currency/TaxBasis + DocumentLink!
    const dUnver = randomUUID();
    const dNoAmt = randomUUID();
    const dWrongAmt = randomUUID();
    await prisma.document.createMany({
      data: [
        { id: dUnver, organizationId: audOrgId, category: 'INVOICE', title: 'Unver Doc', status: 'ACTIVE', verificationStatus: 'UNVERIFIED', createdById: audUserId },
        { id: dNoAmt, organizationId: audOrgId, category: 'INVOICE', title: 'NoAmt Doc', status: 'ACTIVE', verificationStatus: 'VERIFIED', verificationSourceLevel: 'MANUAL_INTERNAL_REVIEW', verifiedById: audUserId, verifiedAt: new Date('2026-12-15T10:00:00Z'), createdById: audUserId },
        { id: dWrongAmt, organizationId: audOrgId, category: 'INVOICE', title: 'WrongAmt Doc', status: 'ACTIVE', verificationStatus: 'VERIFIED', verificationSourceLevel: 'MANUAL_INTERNAL_REVIEW', verifiedById: audUserId, verifiedAt: new Date('2026-12-15T10:00:00Z'), verifiedAmount: '999.00', verifiedCurrency: 'TRY', verifiedTaxBasis: 'NET', createdById: audUserId },
      ],
    });
    const fBase = randomUUID();
    await prisma.freightListing.create({ data: { id: fBase, organizationId: audOrgId, originCity: 'X', originCountry: 'TR', destinationCity: 'Y', destinationCountry: 'DE', cargo: 'Base', pickupDate: new Date('2026-12-15'), weightKg: 5000, rateAmount: '1000.00', currency: 'TRY', status: 'ACTIVE' } });
    await assert.rejects(() => shipper.upsertShipmentCost(req, { freightId: fBase, contractedBenchmarkAmount: '2000.00', baselineSource: { evidenceDocumentId: dUnver }, agreedAmount: '1000.00', currency: 'TRY', taxBasis: 'NET' }), /VERIFIED/);
    await assert.rejects(() => shipper.upsertShipmentCost(req, { freightId: fBase, contractedBenchmarkAmount: '2000.00', baselineSource: { evidenceDocumentId: dNoAmt }, agreedAmount: '1000.00', currency: 'TRY', taxBasis: 'NET' }), /verifiedAmount/);
    await assert.rejects(() => shipper.upsertShipmentCost(req, { freightId: fBase, contractedBenchmarkAmount: '2000.00', baselineSource: { evidenceDocumentId: dWrongAmt }, agreedAmount: '1000.00', currency: 'TRY', taxBasis: 'NET' }), /eşleşmiyor/);

    // G2. Unlinked CREDIT_NOTE rejected; linked CREDIT_NOTE + persisted correctionDocumentId/correctionInvoiceId work + /correct reverses VERIFIED VL event atomically!
    const dCn = randomUUID();
    const invOrig = randomUUID();
    const invCnBad = randomUUID();
    const invCnGood = randomUUID();
    const dBaseGood = randomUUID();
    await prisma.document.createMany({
      data: [
        { id: dCn, organizationId: audOrgId, category: 'INVOICE', title: 'CN Doc', status: 'ACTIVE', verificationStatus: 'VERIFIED', verificationSourceLevel: 'MANUAL_INTERNAL_REVIEW', verifiedById: audUserId, verifiedAt: new Date('2026-12-15T10:00:00Z'), createdById: audUserId },
        { id: dBaseGood, organizationId: audOrgId, category: 'INVOICE', title: 'Valid Bench', status: 'ACTIVE', verificationStatus: 'VERIFIED', verificationSourceLevel: 'MANUAL_INTERNAL_REVIEW', verifiedById: audUserId, verifiedAt: new Date('2026-12-15T10:00:00Z'), verifiedAmount: '1500.00', verifiedCurrency: 'TRY', verifiedTaxBasis: 'NET', createdById: audUserId },
      ],
    });
    await prisma.documentLink.create({ data: { organizationId: audOrgId, documentId: dBaseGood, entityKind: 'FREIGHT', entityId: fBase } });
    await prisma.documentInvoice.createMany({
      data: [
        { id: invOrig, organizationId: audOrgId, documentId: dCn, status: 'ACTIVE', direction: 'PAYABLE', issuerName: 'CN Co', issuerNormalized: 'CNCO', invoiceNumber: 'CN-ORIG', invoiceNumberNormalized: 'CNORIG', invoiceDate: new Date('2026-12-15'), currency: 'TRY', taxBasis: 'NET', netAmount: '1200.00', taxAmount: '0.00', grossAmount: '1200.00', contentHash: 'c'.repeat(63) + '1', createdById: audUserId },
        { id: invCnBad, organizationId: audOrgId, documentId: dCn, status: 'ACTIVE', direction: 'PAYABLE', isCreditNote: true, originalInvoiceId: null, issuerName: 'CN Co', issuerNormalized: 'CNCO', invoiceNumber: 'CN-BAD', invoiceNumberNormalized: 'CNBAD', invoiceDate: new Date('2026-12-16'), currency: 'TRY', taxBasis: 'NET', netAmount: '200.00', taxAmount: '0.00', grossAmount: '200.00', contentHash: 'c'.repeat(63) + '2', createdById: audUserId },
        { id: invCnGood, organizationId: audOrgId, documentId: dCn, status: 'ACTIVE', direction: 'PAYABLE', isCreditNote: true, originalInvoiceId: invOrig, issuerName: 'CN Co', issuerNormalized: 'CNCO', invoiceNumber: 'CN-OK', invoiceNumberNormalized: 'CNOK', invoiceDate: new Date('2026-12-16'), currency: 'TRY', taxBasis: 'NET', netAmount: '200.00', taxAmount: '0.00', grossAmount: '200.00', contentHash: 'c'.repeat(63) + '3', createdById: audUserId },
      ],
    });
    const scBase = await shipper.upsertShipmentCost(req, { freightId: fBase, invoiceId: invOrig, carrierName: 'CN Co', agreedAmount: '1000.00', contractedBenchmarkAmount: '1500.00', baselineSource: { evidenceDocumentId: dBaseGood }, currency: 'TRY', taxBasis: 'NET' });
    await assert.rejects(() => shipper.reconcileShipmentCost(req, scBase.id, { invoiceId: invOrig, correctionType: 'CREDIT_NOTE', correctionInvoiceId: invCnBad }), /originalInvoiceId/);
    const recOk = await shipper.reconcileShipmentCost(req, scBase.id, { invoiceId: invOrig, correctionType: 'CREDIT_NOTE', correctionInvoiceId: invCnGood });
    assert.equal(recOk.correctionInvoiceId, invCnGood);
    assert.equal(recOk.correctionType, 'CREDIT_NOTE');
    assert.equal(recOk.invoicedAmount, '1000.00'); // Authoritative net-payable: 1,200 - 200 = 1,000!

    // Verify VL INVOICE event via linked CREDIT_NOTE -> VERIFIED, then call /correct -> atomically REVERSES the VERIFIED VL event!
    const cnEv = await valueLedger.recordEvent(req, { eventKind: 'ESTIMATED_IMPACT', category: 'INVOICE_ERROR_CAUGHT', sourceKind: 'INVOICE', sourceId: invOrig, currency: 'TRY', impactAmount: '200.00', confidence: 'ESTIMATED', methodologyVersion: 'vl-1.0', baselineSource: { invoiceId: invOrig, correctionType: 'CREDIT_NOTE', correctionInvoiceId: invCnGood }, period: '2026-12', occurredOn: '2026-12-16' });
    const cnVer = await valueLedger.verifyEvent(req, cnEv.id, {});
    assert.equal(cnVer.confidence, 'VERIFIED');
    const corrRes = await shipper.correctShipmentCost(req, scBase.id, { reason: 'Yeniden faturalama gerekti', agreedAmount: '1050.00' });
    assert.equal(corrRes.status, 'INVOICED');
    assert.equal(corrRes.reversedValueLedgerEvents, 1);
    const cnAfter = await prisma.valueLedgerEvent.findUniqueOrThrow({ where: { id: cnEv.id } });
    assert.ok(cnAfter.reversedAt);

    // G3. Allocation integrity: invoice WITH allocations for Freight A attached to Freight B MUST reject (never fall back to full invoice!)
    const fAllocA = randomUUID();
    const fAllocB = randomUUID();
    const vAlloc = randomUUID();
    const drvAlloc = randomUUID();
    const tAllocA = randomUUID();
    const dAlloc = randomUUID();
    const invAlloc = randomUUID();
    await prisma.vehicle.create({ data: { id: vAlloc, organizationId: audOrgId, plate: '34 AL 01', plateCountry: 'TR', plateKey: `AL${vAlloc.slice(0, 6)}`, make: 'MAN', model: 'TGX', type: 'TRACTOR', status: 'AVAILABLE' } });
    await prisma.driver.create({ data: { id: drvAlloc, organizationId: audOrgId, firstName: 'Al', lastName: 'Loc', licenseClass: 'CE', status: 'AVAILABLE' } });
    await prisma.freightListing.createMany({
      data: [
        { id: fAllocA, organizationId: audOrgId, originCity: 'A', originCountry: 'TR', destinationCity: 'B', destinationCountry: 'DE', cargo: 'AA', pickupDate: new Date('2026-12-10'), weightKg: 5000, rateAmount: '3000.00', currency: 'TRY', status: 'ACTIVE' },
        { id: fAllocB, organizationId: audOrgId, originCity: 'C', originCountry: 'TR', destinationCity: 'D', destinationCountry: 'DE', cargo: 'AB', pickupDate: new Date('2026-12-10'), weightKg: 5000, rateAmount: '2000.00', currency: 'TRY', status: 'ACTIVE' },
      ],
    });
    await prisma.trip.create({ data: { id: tAllocA, organizationId: audOrgId, reference: `AL-${tAllocA.slice(0, 6)}`, freightId: fAllocA, vehicleId: vAlloc, driverId: drvAlloc, snapshot: {}, vehiclePlate: '34 AL 01', driverName: 'Al Loc', plannedPickup: new Date('2026-12-10T08:00:00Z'), plannedDelivery: new Date('2026-12-11T18:00:00Z'), status: 'COMPLETED' } });
    await prisma.document.create({ data: { id: dAlloc, organizationId: audOrgId, category: 'INVOICE', title: 'Alloc Inv', status: 'ACTIVE', createdById: audUserId } });
    await prisma.documentInvoice.create({ data: { id: invAlloc, organizationId: audOrgId, documentId: dAlloc, status: 'ACTIVE', direction: 'PAYABLE', issuerName: 'Alloc Co', issuerNormalized: 'ALLOCCO', invoiceNumber: 'ALC-1', invoiceNumberNormalized: 'ALC1', invoiceDate: new Date('2026-12-10'), currency: 'TRY', taxBasis: 'NET', netAmount: '5000.00', taxAmount: '0.00', grossAmount: '5000.00', contentHash: 'a'.repeat(63) + '9', createdById: audUserId } });
    await prisma.invoiceTripAllocation.create({ data: { id: randomUUID(), organizationId: audOrgId, invoiceId: invAlloc, tripId: tAllocA, category: 'FREIGHT', currency: 'TRY', allocatedNetAmount: '3000.00', allocatedTaxAmount: '0.00', allocatedGrossAmount: '3000.00', createdById: audUserId } });
    await assert.rejects(() => shipper.upsertShipmentCost(req, { freightId: fAllocB, invoiceId: invAlloc, carrierName: 'Alloc Co', agreedAmount: '2000.00', currency: 'TRY', taxBasis: 'NET' }), /tahsis bulunamadı/);

    // G4. Missing bookingId / wrong carrierOrgId on booked shipment rejected in reconcileShipmentCost!
    const dUnbound = randomUUID();
    const invUnbound = randomUUID();
    await prisma.document.create({ data: { id: dUnbound, organizationId: audOrgId, category: 'INVOICE', title: 'Unbound', status: 'ACTIVE', createdById: audUserId } });
    await prisma.documentInvoice.create({ data: { id: invUnbound, organizationId: audOrgId, documentId: dUnbound, status: 'ACTIVE', direction: 'PAYABLE', bookingId: null, carrierOrgId: null, issuerName: 'Audit Carrier TR', issuerNormalized: 'AUDITCARRIERTR', invoiceNumber: 'UB-1', invoiceNumberNormalized: 'UB1', invoiceDate: new Date('2026-12-15'), currency: 'TRY', taxBasis: 'NET', netAmount: '45000.00', taxAmount: '0.00', grossAmount: '45000.00', contentHash: 'b'.repeat(63) + '8', createdById: audUserId } });
    const sc45 = await shipper.upsertShipmentCost(req, { freightId: f45, bookingId: bk45, agreedAmount: '45000.00', currency: 'TRY', taxBasis: 'NET' });
    await assert.rejects(() => shipper.reconcileShipmentCost(req, sc45.id, { invoiceId: invUnbound }), /bookingId|taşıyıcı/);

    // G5. Concurrent verifyEvent vs correctShipmentCost strictly serializes (no VERIFIED event left on corrected row!)
    const scConc = await shipper.reconcileShipmentCost(req, scBase.id, { invoiceId: invOrig, correctionType: 'CREDIT_NOTE', correctionInvoiceId: invCnGood });
    const raceEv = await valueLedger.recordEvent(req, { eventKind: 'ESTIMATED_IMPACT', category: 'INVOICE_ERROR_CAUGHT', sourceKind: 'INVOICE', sourceId: invOrig, currency: 'TRY', impactAmount: '200.00', confidence: 'ESTIMATED', methodologyVersion: 'vl-1.0', baselineSource: { invoiceId: invOrig, correctionType: 'CREDIT_NOTE', correctionInvoiceId: invCnGood }, period: '2026-12', occurredOn: '2026-12-16' });
    await Promise.allSettled([
      valueLedger.verifyEvent(req, raceEv.id, {}),
      shipper.correctShipmentCost(req, scConc.id, { reason: 'Eşzamanlı düzeltme testi', agreedAmount: '1100.00' }),
    ]);
    const postRaceEv = await prisma.valueLedgerEvent.findUniqueOrThrow({ where: { id: raceEv.id } });
    const postRaceSc = await prisma.financeShipmentCost.findUniqueOrThrow({ where: { id: scConc.id } });
    assert.equal(postRaceSc.status, 'INVOICED');
    assert.ok(postRaceEv.reversedAt !== null || postRaceEv.confidence !== 'VERIFIED');
  });

  it('Second Independent Audit P0/P1: verifies real DocumentsService API metadata + version invalidation, credit note 1200-200=1000 across overview/budget/VL, voided exclusion, replacement flow, booking lifecycle, carrier immutability and fail-closed counterparty', async () => {
    const db = prisma as unknown as Database;
    const audit = new AuditLogs(db);
    const memberships = new Memberships(db);
    const store = new OperationsStore(db, memberships, audit);
    const tmpRoot = mkdtempSync(join(tmpdir(), 'freightos-sec-audit-'));
    const docs = new DocumentsService(store, audit, memberships, LocalPrivateStorageProvider.forRoot(tmpRoot), new UnconfiguredMalwareScanner());

    const orgId = randomUUID();
    const carrierId = randomUUID();
    const ownerId = randomUUID();
    const accId = randomUUID();
    const req = makeReq(orgId, ownerId, 'OWNER');
    const accReq = makeReq(orgId, accId, 'ACCOUNTANT');

    try {
      await prisma.user.createMany({
        data: [
          { id: ownerId, email: `sa-ow-${ownerId.slice(0, 6)}@example.test`, passwordHash: 'x', firstName: 'Sec', lastName: 'Owner', emailVerifiedAt: new Date() },
          { id: accId, email: `sa-ac-${accId.slice(0, 6)}@example.test`, passwordHash: 'x', firstName: 'Sec', lastName: 'Acc', emailVerifiedAt: new Date() },
        ],
      });
      await prisma.organization.createMany({
        data: [
          { id: orgId, name: 'Sec Audit Shipper', currency: 'TRY', timeZone: 'Europe/Istanbul', locale: 'tr', activities: ['SHIPPER'] },
          { id: carrierId, name: 'Sec Audit Carrier', currency: 'TRY', timeZone: 'Europe/Istanbul', locale: 'tr', activities: ['CARRIER'] },
        ],
      });
      await prisma.organizationMembership.createMany({
        data: [
          { organizationId: orgId, userId: ownerId, role: 'OWNER' },
          { organizationId: orgId, userId: accId, role: 'ACCOUNTANT' },
        ],
      });

      const pdfBytes = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

      // 1) Freight + confirmed booking (Carrier) for Credit Note 1,200 - 200 = 1,000 + Document verification via DocumentsService
      const fCn = randomUUID();
      const cfCn = randomUUID();
      const mlCn = randomUUID();
      const bidCn = randomUUID();
      const bkCn = randomUUID();
      await prisma.freightListing.createMany({
        data: [
          { id: fCn, organizationId: orgId, originCity: 'Istanbul', originCountry: 'TR', destinationCity: 'Munich', destinationCountry: 'DE', cargo: 'CN-Cargo', pickupDate: new Date('2026-12-10'), weightKg: 10000, rateAmount: '1200.00', currency: 'TRY', status: 'ACTIVE' },
          { id: cfCn, organizationId: carrierId, originCity: 'Istanbul', originCountry: 'TR', destinationCity: 'Munich', destinationCountry: 'DE', cargo: 'CN-Cargo-C', pickupDate: new Date('2026-12-10'), weightKg: 10000, rateAmount: '1200.00', currency: 'TRY', status: 'ACTIVE' },
        ],
      });
      await prisma.marketplaceListing.create({ data: { id: mlCn, organizationId: orgId, freightId: fCn, status: 'PUBLISHED', title: 'IST-MUC', originCountry: 'TR', originCity: 'Istanbul', destinationCountry: 'DE', destinationCity: 'Munich', pickupStart: new Date('2026-12-10T08:00:00Z'), deadline: new Date('2026-12-13T18:00:00Z'), weightKg: 10000, category: 'GENERAL', mode: 'FTL', currency: 'TRY', price: '1200.00', terms: {} } });
      await prisma.marketListingRevision.create({ data: { listingId: mlCn, version: 1, actorId: ownerId, terms: {} } });
      await prisma.freightBid.create({ data: { id: bidCn, listingId: mlCn, carrierId, status: 'ACCEPTED', version: 1, listingVersion: 1, authorParty: 'CARRIER', validUntil: new Date('2026-12-25T00:00:00Z'), terms: { amount: '1200.00', currency: 'TRY' } } });
      await prisma.marketBidRevision.create({ data: { bidId: bidCn, version: 1, listingVersion: 1, actorId: ownerId, authorParty: 'CARRIER', requestKey: randomUUID(), terms: { amount: '1200.00', currency: 'TRY' } } });
      await prisma.transportBooking.create({ data: { id: bkCn, listingId: mlCn, bidId: bidCn, carrierId, freightId: cfCn, bidVersion: 1, listingVersion: 1, status: 'CONFIRMED', expiresAt: new Date('2026-12-25'), selectedBy: ownerId, confirmedBy: ownerId, confirmedAt: new Date('2026-12-10T09:00:00Z'), snapshot: {} } });

      // Test #1: Real DocumentsService create -> upload -> verify with financial metadata + RBAC + audit trail
      const createdBench = await docs.createDocument(req, {
        category: 'TRANSPORT_CONTRACT',
        title: 'Sözleşme Benchmark 1500',
        originalFileName: 'contract.pdf',
        mimeType: 'application/pdf',
        containsPersonalData: false,
        links: [{ entityKind: 'FREIGHT', entityId: fCn }],
      });
      const uploadedV1 = await docs.uploadVersion(req, createdBench.document.id, createdBench.version.id, pdfBytes);
      // ACCOUNTANT cannot verify financial evidence (RBAC check)
      await assert.rejects(() => docs.verifyDocument(accReq, createdBench.document.id, {
        verificationStatus: 'VERIFIED',
        verificationSourceLevel: 'MANUAL_INTERNAL_REVIEW',
        verifiedAmount: '1500.00',
        verifiedCurrency: 'TRY',
        verifiedTaxBasis: 'NET',
        version: uploadedV1.document.version,
      }));
      // Unlinked doc cannot receive financial verification
      const unlinked = await docs.createDocument(req, {
        category: 'TRANSPORT_CONTRACT',
        title: 'Bağsız Belge',
        originalFileName: 'unlinked.pdf',
        mimeType: 'application/pdf',
        containsPersonalData: false,
        links: [],
      });
      const upUnlinked = await docs.uploadVersion(req, unlinked.document.id, unlinked.version.id, pdfBytes);
      await assert.rejects(() => docs.verifyDocument(req, unlinked.document.id, {
        verificationStatus: 'VERIFIED',
        verificationSourceLevel: 'MANUAL_INTERNAL_REVIEW',
        verifiedAmount: '1500.00',
        verifiedCurrency: 'TRY',
        verifiedTaxBasis: 'NET',
        version: upUnlinked.document.version,
      }), /bağlanmalıdır/);
      // OWNER verifies linked contract with 1,500.00 TRY NET
      const verifiedBench = await docs.verifyDocument(req, createdBench.document.id, {
        verificationStatus: 'VERIFIED',
        verificationSourceLevel: 'MANUAL_INTERNAL_REVIEW',
        verificationNote: 'İmzalı çerçeve sözleşme doğrulandı',
        verifiedAmount: '1500.00',
        verifiedCurrency: 'TRY',
        verifiedTaxBasis: 'NET',
        version: uploadedV1.document.version,
      });
      assert.equal(verifiedBench.verificationStatus, 'VERIFIED');
      assert.equal(verifiedBench.verifiedAmount, '1500.0000');
      assert.equal(verifiedBench.verifiedCurrency, 'TRY');
      assert.equal(verifiedBench.verifiedTaxBasis, 'NET');
      assert.equal(verifiedBench.verifiedById, ownerId);
      assert.ok(verifiedBench.verifiedAt);
      const verAudit = await prisma.auditLog.findFirst({ where: { organizationId: orgId, action: 'DOCUMENT_VERIFIED', resourceId: createdBench.document.id } });
      assert.ok(verAudit);

      // Test #2: Uploading a new version clears ALL financial verification metadata!
      const v2Draft = await docs.createVersion(req, createdBench.document.id, { originalFileName: 'contract-v2.pdf', mimeType: 'application/pdf' });
      const uploadedV2 = await docs.uploadVersion(req, createdBench.document.id, v2Draft.version.id, pdfBytes);
      assert.equal(uploadedV2.document.verificationStatus, 'UNVERIFIED');
      assert.equal(uploadedV2.document.verificationSourceLevel, 'NONE');
      assert.equal(uploadedV2.document.verifiedAmount, null);
      assert.equal(uploadedV2.document.verifiedCurrency, null);
      assert.equal(uploadedV2.document.verifiedTaxBasis, null);
      assert.equal(uploadedV2.document.verifiedById, null);
      assert.equal(uploadedV2.document.verifiedAt, null);
      // Stale doc now rejected as baseline evidence!
      await assert.rejects(() => shipper.upsertShipmentCost(req, {
        freightId: fCn, bookingId: bkCn, agreedAmount: '1200.00', contractedBenchmarkAmount: '1500.00',
        baselineSource: { evidenceDocumentId: createdBench.document.id }, currency: 'TRY', taxBasis: 'NET',
      }), /VERIFIED/);
      // Re-verify v2 for subsequent tests
      const reVerified = await docs.verifyDocument(req, createdBench.document.id, {
        verificationStatus: 'VERIFIED',
        verificationSourceLevel: 'MANUAL_INTERNAL_REVIEW',
        verifiedAmount: '1500.00',
        verifiedCurrency: 'TRY',
        verifiedTaxBasis: 'NET',
        version: uploadedV2.document.version,
      });
      assert.equal(reVerified.verifiedAmount, '1500.0000');

      // Test #3: Credit note 1,200 - 200 = 1,000 across reconcile, overview, budget, and Value Ledger BOOKING!
      const inv1200 = randomUUID();
      const cn200 = randomUUID();
      await prisma.documentInvoice.createMany({
        data: [
          { id: inv1200, organizationId: orgId, documentId: createdBench.document.id, status: 'ACTIVE', direction: 'PAYABLE', bookingId: bkCn, carrierOrgId: carrierId, issuerName: 'Sec Audit Carrier', issuerNormalized: 'SECAUDITCARRIER', invoiceNumber: 'SA-1200', invoiceNumberNormalized: 'SA1200', invoiceDate: new Date('2026-12-11'), currency: 'TRY', taxBasis: 'NET', netAmount: '1200.00', taxAmount: '0.00', grossAmount: '1200.00', contentHash: '1'.repeat(63) + 'a', createdById: ownerId },
          { id: cn200, organizationId: orgId, documentId: createdBench.document.id, status: 'ACTIVE', direction: 'PAYABLE', isCreditNote: true, originalInvoiceId: inv1200, bookingId: bkCn, carrierOrgId: carrierId, issuerName: 'Sec Audit Carrier', issuerNormalized: 'SECAUDITCARRIER', invoiceNumber: 'SA-CN200', invoiceNumberNormalized: 'SACN200', invoiceDate: new Date('2026-12-12'), currency: 'TRY', taxBasis: 'NET', netAmount: '200.00', taxAmount: '0.00', grossAmount: '200.00', contentHash: '1'.repeat(63) + 'b', createdById: ownerId },
        ],
      });
      await shipper.createBudget(req, { scopeKind: 'SHIPPER_FREIGHT', period: '2026-12', corridorKey: '', carrierOrgKey: '', currency: 'TRY', taxBasis: 'NET', budgetAmount: '2000.00', alertThresholdPct: 90 });
      const scCn = await shipper.upsertShipmentCost(req, {
        freightId: fCn, bookingId: bkCn, invoiceId: inv1200, agreedAmount: '1200.00', contractedBenchmarkAmount: '1500.00',
        baselineSource: { evidenceDocumentId: createdBench.document.id }, currency: 'TRY', taxBasis: 'NET',
      });
      const recCn = await shipper.reconcileShipmentCost(req, scCn.id, { invoiceId: inv1200, correctionType: 'CREDIT_NOTE', correctionInvoiceId: cn200 });
      assert.equal(recCn.invoicedAmount, '1000.00');
      assert.equal(recCn.discrepancyAmount, '-200.00');
      const ovCn = await shipper.overview(req, { from: '2026-12-01', to: '2026-12-31', currency: 'TRY', taxBasis: 'NET' });
      assert.equal(ovCn.actualSpending, '1000.00');
      assert.equal(ovCn.invoicedTotal, '1000.00');
      const budCn = await shipper.listBudgets(req, { period: '2026-12', scopeKind: 'SHIPPER_FREIGHT' });
      assert.equal(budCn[0].actualAmount, '1000.00');
      // Value Ledger BOOKING verification: benchmark 1,500 - net payable 1,000 = 500 saving (NOT 300!)
      const bkEvCn = await valueLedger.recordEvent(req, {
        eventKind: 'ESTIMATED_IMPACT', category: 'BID_NEGOTIATION', sourceKind: 'BOOKING', sourceId: bkCn,
        currency: 'TRY', impactAmount: '500.00', confidence: 'ESTIMATED', methodologyVersion: 'vl-1.0',
        baselineSource: { bookingId: bkCn }, period: '2026-12', occurredOn: '2026-12-12',
      });
      const bkVerCn = await valueLedger.verifyEvent(req, bkEvCn.id, {});
      assert.equal(bkVerCn.confidence, 'VERIFIED');
      assert.equal(bkVerCn.actualOrSelectedAmount, '1000.00');
      assert.equal(bkVerCn.impactAmount, '500.00');

      // Test #7: Reconciled carrier identity cannot be altered via ordinary upsert!
      await assert.rejects(() => shipper.upsertShipmentCost(req, {
        freightId: fCn, bookingId: bkCn, carrierName: 'Spoofed Carrier Ltd', currency: 'TRY', taxBasis: 'NET',
      }), /RECONCILED/);

      // Test #6: Completed/expired booking lifecycle cannot create duplicate shipment costs!
      await prisma.transportBooking.update({
        where: { id: bkCn },
        data: { status: 'EXPIRED', confirmedBy: null, confirmedAt: null, freightId: null },
      });
      await assert.rejects(() => shipper.upsertShipmentCost(req, {
        freightId: fCn, agreedAmount: '1111.00', currency: 'TRY', taxBasis: 'NET',
      }), /RECONCILED/); // Resolved to existing bkCn row instead of creating duplicate '' row!
      assert.equal(await prisma.financeShipmentCost.count({ where: { organizationId: orgId, freightId: fCn } }), 1);

      // Test #4 & #5: Voided invoice excluded from actual spending & budgets until valid REPLACEMENT_INVOICE is reconciled!
      const fVoid = randomUUID();
      const dVoid = randomUUID();
      const invVoid = randomUUID();
      const invRepl = randomUUID();
      await prisma.freightListing.create({ data: { id: fVoid, organizationId: orgId, originCity: 'Ankara', originCountry: 'TR', destinationCity: 'Wien', destinationCountry: 'AT', cargo: 'VoidTest', pickupDate: new Date('2026-12-14'), weightKg: 8000, rateAmount: '900.00', currency: 'TRY', status: 'ACTIVE' } });
      await prisma.document.create({ data: { id: dVoid, organizationId: orgId, category: 'INVOICE', title: 'Void Inv Doc', status: 'ACTIVE', createdById: ownerId } });
      await prisma.documentInvoice.createMany({
        data: [
          { id: invVoid, organizationId: orgId, documentId: dVoid, status: 'ACTIVE', direction: 'PAYABLE', issuerName: 'Repl Co', issuerNormalized: 'REPLCO', invoiceNumber: 'RP-OLD', invoiceNumberNormalized: 'RPOLD', invoiceDate: new Date('2026-12-14'), currency: 'TRY', taxBasis: 'NET', netAmount: '900.00', taxAmount: '0.00', grossAmount: '900.00', contentHash: '2'.repeat(63) + 'a', createdById: ownerId },
          { id: invRepl, organizationId: orgId, documentId: dVoid, status: 'ACTIVE', direction: 'PAYABLE', originalInvoiceId: invVoid, issuerName: 'Repl Co', issuerNormalized: 'REPLCO', invoiceNumber: 'RP-NEW', invoiceNumberNormalized: 'RPNEW', invoiceDate: new Date('2026-12-15'), currency: 'TRY', taxBasis: 'NET', netAmount: '750.00', taxAmount: '0.00', grossAmount: '750.00', contentHash: '2'.repeat(63) + 'b', createdById: ownerId },
        ],
      });
      const scVoid = await shipper.upsertShipmentCost(req, { freightId: fVoid, invoiceId: invVoid, carrierName: 'Repl Co', agreedAmount: '900.00', currency: 'TRY', taxBasis: 'NET' });
      // Now void the original invoice: stale invoicedAmount=900 MUST be excluded from overview & budgets!
      await prisma.documentInvoice.update({ where: { id: invVoid }, data: { status: 'VOIDED' } });
      const ovVoid = await shipper.overview(req, { from: '2026-12-01', to: '2026-12-31', currency: 'TRY', taxBasis: 'NET' });
      assert.equal(ovVoid.actualSpending, '1000.00'); // Only fCn (1,000), NOT voided 900!
      assert.ok(ovVoid.warnings.includes('VOIDED_INVOICE_EXCLUDED'));
      const budVoid = await shipper.listBudgets(req, { period: '2026-12', scopeKind: 'SHIPPER_FREIGHT' });
      assert.equal(budVoid[0].actualAmount, '1000.00');
      // End-to-end REPLACEMENT_INVOICE reconciliation on VOIDED original succeeds and uses 750.00!
      await assert.rejects(() => shipper.reconcileShipmentCost(req, scVoid.id, { invoiceId: invVoid }), /VOIDED/);
      const recRepl = await shipper.reconcileShipmentCost(req, scVoid.id, { invoiceId: invVoid, correctionType: 'REPLACEMENT_INVOICE', correctionInvoiceId: invRepl });
      assert.equal(recRepl.status, 'RECONCILED');
      assert.equal(recRepl.invoiceId, invVoid);
      assert.equal(recRepl.correctionInvoiceId, invRepl);
      assert.equal(recRepl.correctionType, 'REPLACEMENT_INVOICE');
      assert.equal(recRepl.invoicedAmount, '750.00');
      const ovRepl = await shipper.overview(req, { from: '2026-12-01', to: '2026-12-31', currency: 'TRY', taxBasis: 'NET' });
      assert.equal(ovRepl.actualSpending, '1750.00'); // 1,000 + 750!
      const budRepl = await shipper.listBudgets(req, { period: '2026-12', scopeKind: 'SHIPPER_FREIGHT' });
      assert.equal(budRepl[0].actualAmount, '1750.00');

      // Test #8: Missing or placeholder counterparty ('Taşıyıcı atanmadı') MUST fail closed!
      const fNoCp = randomUUID();
      const invNoCp = randomUUID();
      await prisma.freightListing.create({ data: { id: fNoCp, organizationId: orgId, originCity: 'Izmir', originCountry: 'TR', destinationCity: 'Prag', destinationCountry: 'CZ', cargo: 'NoCp', pickupDate: new Date('2026-12-16'), weightKg: 5000, rateAmount: '600.00', currency: 'TRY', status: 'ACTIVE' } });
      await prisma.documentInvoice.create({ data: { id: invNoCp, organizationId: orgId, documentId: dVoid, status: 'ACTIVE', direction: 'PAYABLE', issuerName: 'Mystery Co', issuerNormalized: 'MYSTERYCO', invoiceNumber: 'MS-1', invoiceNumberNormalized: 'MS1', invoiceDate: new Date('2026-12-16'), currency: 'TRY', taxBasis: 'NET', netAmount: '600.00', taxAmount: '0.00', grossAmount: '600.00', contentHash: '3'.repeat(64), createdById: ownerId } });
      await assert.rejects(() => shipper.upsertShipmentCost(req, {
        freightId: fNoCp, invoiceId: invNoCp, carrierName: 'Taşıyıcı atanmadı', agreedAmount: '600.00', currency: 'TRY', taxBasis: 'NET',
      }), /karşı taraf kimliği|INVOICE_COUNTERPARTY_REQUIRED/);
    } finally {
      rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('Final Integrity Fix: Value Ledger live revalidation + cross-source overlap block + doc invalidation auto-reversal + shipper export parity', async () => {
    const db = prisma as unknown as Database;
    const audit = new AuditLogs(db);
    const memberships = new Memberships(db);
    const store = new OperationsStore(db, memberships, audit);
    const tmpRoot = mkdtempSync(join(tmpdir(), 'freightos-final-int-'));
    const docs = new DocumentsService(store, audit, memberships, LocalPrivateStorageProvider.forRoot(tmpRoot), new UnconfiguredMalwareScanner());

    const orgId = randomUUID();
    const carrierId = randomUUID();
    const ownerId = randomUUID();
    const req = makeReq(orgId, ownerId, 'OWNER');

    try {
      await prisma.user.create({
        data: { id: ownerId, email: `fi-ow-${ownerId.slice(0, 6)}@example.test`, passwordHash: 'x', firstName: 'FI', lastName: 'Owner', emailVerifiedAt: new Date() },
      });
      await prisma.organization.createMany({
        data: [
          { id: orgId, name: 'Final Integrity Shipper', currency: 'TRY', timeZone: 'Europe/Istanbul', locale: 'tr', activities: ['SHIPPER'] },
          { id: carrierId, name: 'Final Integrity Carrier', currency: 'TRY', timeZone: 'Europe/Istanbul', locale: 'tr', activities: ['CARRIER'] },
        ],
      });
      await prisma.organizationMembership.create({ data: { organizationId: orgId, userId: ownerId, role: 'OWNER' } });

      // 1) Cross-source overlap prevention + document invalidation auto-reversal on Value Ledger!
      const f = randomUUID();
      const cf = randomUUID();
      const ml = randomUUID();
      const bid = randomUUID();
      const bk = randomUUID();
      const inv = randomUUID();
      await prisma.freightListing.createMany({
        data: [
          { id: f, organizationId: orgId, originCity: 'Istanbul', originCountry: 'TR', destinationCity: 'Frankfurt', destinationCountry: 'DE', cargo: 'FI', pickupDate: new Date('2026-12-10'), weightKg: 10000, rateAmount: '1200.00', currency: 'TRY', status: 'ACTIVE' },
          { id: cf, organizationId: carrierId, originCity: 'Istanbul', originCountry: 'TR', destinationCity: 'Frankfurt', destinationCountry: 'DE', cargo: 'FI-C', pickupDate: new Date('2026-12-10'), weightKg: 10000, rateAmount: '1200.00', currency: 'TRY', status: 'ACTIVE' },
        ],
      });
      await prisma.marketplaceListing.create({ data: { id: ml, organizationId: orgId, freightId: f, status: 'PUBLISHED', title: 'IST-FRA', originCountry: 'TR', originCity: 'Istanbul', destinationCountry: 'DE', destinationCity: 'Frankfurt', pickupStart: new Date('2026-12-10T08:00:00Z'), deadline: new Date('2026-12-13T18:00:00Z'), weightKg: 10000, category: 'GENERAL', mode: 'FTL', currency: 'TRY', price: '1200.00', terms: {} } });
      await prisma.marketListingRevision.create({ data: { listingId: ml, version: 1, actorId: ownerId, terms: {} } });
      await prisma.freightBid.create({ data: { id: bid, listingId: ml, carrierId, status: 'ACCEPTED', version: 1, listingVersion: 1, authorParty: 'CARRIER', validUntil: new Date('2026-12-25T00:00:00Z'), terms: { amount: '1000.00', currency: 'TRY' } } });
      await prisma.marketBidRevision.create({ data: { bidId: bid, version: 1, listingVersion: 1, actorId: ownerId, authorParty: 'CARRIER', requestKey: randomUUID(), terms: { amount: '1000.00', currency: 'TRY' } } });
      await prisma.transportBooking.create({ data: { id: bk, listingId: ml, bidId: bid, carrierId, freightId: cf, bidVersion: 1, listingVersion: 1, status: 'CONFIRMED', expiresAt: new Date('2026-12-25'), selectedBy: ownerId, confirmedBy: ownerId, confirmedAt: new Date('2026-12-10T09:00:00Z'), snapshot: {} } });

      const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
      const createdDoc = await docs.createDocument(req, {
        category: 'TRANSPORT_CONTRACT', title: 'FI Contract', originalFileName: 'fi.pdf', mimeType: 'application/pdf', containsPersonalData: false,
        links: [{ entityKind: 'FREIGHT', entityId: f }],
      });
      const up1 = await docs.uploadVersion(req, createdDoc.document.id, createdDoc.version.id, pdf);
      await docs.verifyDocument(req, createdDoc.document.id, {
        verificationStatus: 'VERIFIED', verificationSourceLevel: 'MANUAL_INTERNAL_REVIEW',
        verifiedAmount: '1500.00', verifiedCurrency: 'TRY', verifiedTaxBasis: 'NET', version: up1.document.version,
      });
      await prisma.documentInvoice.create({
        data: {
          id: inv, organizationId: orgId, documentId: createdDoc.document.id, status: 'ACTIVE', direction: 'PAYABLE',
          bookingId: bk, carrierOrgId: carrierId, issuerName: 'Final Integrity Carrier', issuerNormalized: 'FINALINTEGRITYCARRIER',
          invoiceNumber: 'FI-1', invoiceNumberNormalized: 'FI1', invoiceDate: new Date('2026-12-11'), currency: 'TRY', taxBasis: 'NET',
          netAmount: '1000.00', taxAmount: '0.00', grossAmount: '1000.00', contentHash: '9'.repeat(64), createdById: ownerId,
        },
      });
      const sc = await shipper.upsertShipmentCost(req, {
        freightId: f, bookingId: bk, invoiceId: inv, agreedAmount: '1000.00', contractedBenchmarkAmount: '1500.00',
        baselineSource: { evidenceDocumentId: createdDoc.document.id }, currency: 'TRY', taxBasis: 'NET',
      });
      await shipper.reconcileShipmentCost(req, sc.id, { invoiceId: inv });

      const bkEv = await valueLedger.recordEvent(req, {
        eventKind: 'ESTIMATED_IMPACT', category: 'BID_NEGOTIATION', sourceKind: 'BOOKING', sourceId: bk,
        currency: 'TRY', impactAmount: '500.00', confidence: 'ESTIMATED', methodologyVersion: 'vl-1.0',
        baselineSource: { bookingId: bk }, period: '2026-12', occurredOn: '2026-12-11',
      });
      await valueLedger.verifyEvent(req, bkEv.id, {});

      // Overlapping MANUAL_EVIDENCE for the SAME FinanceShipmentCost MUST be rejected at verifyEvent!
      const ovEv = await valueLedger.recordEvent(req, {
        eventKind: 'ESTIMATED_IMPACT', category: 'ROUTE_TOLL', sourceKind: 'MANUAL_EVIDENCE', sourceId: inv,
        currency: 'TRY', impactAmount: '500.00', confidence: 'ESTIMATED', methodologyVersion: 'vl-1.0',
        baselineSource: { evidenceInvoiceId: inv, evidenceDocumentId: createdDoc.document.id }, period: '2026-12', occurredOn: '2026-12-11',
      });
      await assert.rejects(() => valueLedger.verifyEvent(req, ovEv.id, {}), /çift sayım|zaten doğrulanmış/);

      // Uploading a new document version MUST atomically reverse bkEv!
      const v2 = await docs.createVersion(req, createdDoc.document.id, { originalFileName: 'fi-v2.pdf', mimeType: 'application/pdf' });
      await docs.uploadVersion(req, createdDoc.document.id, v2.version.id, pdf);
      const bkAfterV2 = await prisma.valueLedgerEvent.findUniqueOrThrow({ where: { id: bkEv.id } });
      assert.ok(bkAfterV2.reversedAt, 'Expected ValueLedgerEvent to be auto-reversed on document version upload');
      const roiAfterV2 = await valueLedger.monthlyRoi(req, { period: '2026-12', currency: 'TRY' });
      assert.equal(roiAfterV2.verifiedSavings, '0.00');

      // 2) Live revalidation in monthlyRoi catches directly invalidated stored VERIFIED events!
      const fakeStale = await prisma.valueLedgerEvent.create({
        data: {
          id: randomUUID(), organizationId: orgId, eventKind: 'VERIFIED_SAVING', category: 'BID_NEGOTIATION',
          sourceKind: 'BOOKING', sourceId: randomUUID(), dedupeKey: `BOOKING:${randomUUID()}`,
          currency: 'TRY', baselineAmount: '2000.00', actualOrSelectedAmount: '1000.00', impactAmount: '1000.00',
          confidence: 'VERIFIED', methodologyVersion: 'vl-1.0', baselineSource: {}, period: '2026-12', occurredOn: new Date('2026-12-15'),
          createdById: ownerId, verifiedById: ownerId, verifiedAt: new Date(),
        },
      });
      const roiReval = await valueLedger.monthlyRoi(req, { period: '2026-12', currency: 'TRY' });
      assert.equal(roiReval.verifiedSavings, '0.00');
      assert.ok(roiReval.warnings.includes('STALE_VERIFIED_VALUE_EVENT_EXCLUDED'));
      assert.ok((await prisma.valueLedgerEvent.findUnique({ where: { id: fakeStale.id } })) !== null);

      // 3) Shipper exportReport parity: tax-basis mismatch row excluded from numeric totals & labelled explicitly!
      const fGross = randomUUID();
      await prisma.freightListing.create({ data: { id: fGross, organizationId: orgId, originCity: 'Izmir', originCountry: 'TR', destinationCity: 'Wien', destinationCountry: 'AT', cargo: 'Gross', pickupDate: new Date('2026-12-18'), weightKg: 5000, rateAmount: '9999.00', currency: 'TRY', status: 'ACTIVE' } });
      await shipper.upsertShipmentCost(req, { freightId: fGross, agreedAmount: '9999.00', currency: 'TRY', taxBasis: 'GROSS' });
      const ov = await shipper.overview(req, { from: '2026-12-01', to: '2026-12-31', currency: 'TRY', taxBasis: 'NET' });
      assert.equal(ov.actualSpending, '1000.00');
      assert.equal(ov.excludedRowCount, 1);
      const exp = await shipper.exportReport(req, { from: '2026-12-01', to: '2026-12-31', currency: 'TRY', taxBasis: 'NET', format: 'xlsx' });
      const ExcelJS = (await import('exceljs')).default;
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(exp.bytes as unknown as Parameters<typeof wb.xlsx.load>[0]);
      const ws = wb.getWorksheet('Veriler')!;
      let actualSum = 0;
      let sawExcludedLabel = false;
      ws.eachRow((row, rowNum) => {
        if (rowNum <= 1) return;
        const vals = row.values as unknown[];
        const eligibility = String(vals[10] ?? '');
        if (eligibility === 'EXCLUDED_TAX_BASIS_MISMATCH') {
          sawExcludedLabel = true;
          assert.equal(String(vals[4] ?? ''), '0.00');
          assert.equal(String(vals[5] ?? ''), '0.00');
        }
        if (eligibility === 'INCLUDED') {
          actualSum += Number(vals[4] ?? 0);
        }
      });
      assert.ok(sawExcludedLabel, 'Expected EXCLUDED_TAX_BASIS_MISMATCH row label in Excel export');
      assert.equal(actualSum.toFixed(2), ov.actualSpending);
    } finally {
      rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
