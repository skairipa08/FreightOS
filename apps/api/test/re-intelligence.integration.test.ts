import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import ExcelJS from 'exceljs';
import supertest from 'supertest';
import { createApp } from '../src/app';
import { Database } from '../src/database';

const origin = 'http://127.0.0.1:3102';
const api = '/api/v1';

test('RE-Intelligence PG/API: RBAC, cross-tenant vehicle, principal settlement FX, groupBy reconciliation', async t => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/freightos_test');
  process.env.WEB_ORIGINS = origin;

  const app = await createApp();
  await app.init();
  t.after(() => app.close());

  const db = app.get(Database);
  const http = supertest(app.getHttpServer());

  async function scope(email: string, organizationName: string) {
    const auth = await http.post(api + '/auth/login').set('Origin', origin)
      .send({ email, password: process.env.DEV_SEED_PASSWORD }).expect(200);
    const Cookie = (auth.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
    for (let page = 1; ; page++) {
      const companies = await http.get(api + '/organizations?limit=50&page=' + page).set({ Cookie }).expect(200);
      const selected = (companies.body.items as Array<{ id: string; name: string }>).find(row => row.name === organizationName);
      if (selected) return { Cookie, Origin: origin, 'X-Organization-Id': selected.id, orgId: selected.id };
      assert.ok(page * 50 < companies.body.total, organizationName);
    }
  }

  const owner = await scope('owner@north.example.test', 'Kuzey Kurgusal Lojistik');
  const dispatcher = await scope('dispatch@north.example.test', 'Kuzey Kurgusal Lojistik');
  const viewer = await scope('viewer@north.example.test', 'Kuzey Kurgusal Lojistik');
  const rival = await scope('owner@south.example.test', 'Güney Kurgusal Lojistik');
  const userOwner = await db.user.findUniqueOrThrow({ where: { email: 'owner@north.example.test' } });
  const orgRow = await db.organization.findUniqueOrThrow({ where: { id: owner.orgId }, select: { currency: true } });

  // 1. Unauthenticated access rejected (401)
  await http.get(api + '/re-intelligence/status').set('X-Organization-Id', owner.orgId).expect(401);

  await http.get(api + '/re-intelligence/dispatch/comparisons').set(viewer).expect(403);
  // 2. RBAC: viewer and dispatcher denied finance-read (403)
  await http.get(api + '/re-intelligence/finance/savings-radar').set(viewer).expect(403);
  await http.get(api + '/re-intelligence/finance/customer-profitability').set(dispatcher).expect(403);

  // 3. Real cross-tenant vehicle belonging to rival org MUST be rejected (404)
  const suffix = randomUUID().slice(0, 6);
  const rivalVeh = await http.post(api + '/vehicles').set(rival).send({
    plate: 'RIV-' + suffix, plateCountry: 'TR', make: 'Test', model: 'Rival', type: 'RIGID',
    status: 'AVAILABLE', equipment: 'Kutu', payloadKg: 12000, modelYear: null, volumeM3: null, pallets: null, odometerKm: null,
  }).expect(201);

  await http.post(api + '/re-intelligence/fuel/calibrate').set(owner).send({
    vehicleId: rivalVeh.body.id,
    fills: [{ id: 'f1', odometerKm: 10000, litres: 100, isFullTank: true, fuelGrade: 'DIESEL', filledAtIso: '2026-12-01T08:00:00Z' }],
  }).expect(404);

  // 4. Forged client REALIZED savings downgraded to HYPOTHETICAL
  const forged = await http.post(api + '/re-intelligence/finance/savings-radar').set(owner).send({
    entries: [{ savingsEventKey: 'fake-' + suffix, kind: 'REALIZED', amount: '50000.00' }],
  }).expect(201);
  assert.equal(forged.body.realized, '0.00');
  assert.equal(forged.body.hypothetical, '50000.00');

  // 5. Partial payment + reversed payment + FULLY PAID EUR invoice across FX change
  const invPartial = await db.receivableInvoice.create({
    data: {
      organizationId: owner.orgId,
      invoiceRef: `RE-INV-${suffix}`,
      customerName: `RE Partial ${suffix}`,
      amount: '10000.00',
      currency: 'TRY',
      issuedOn: new Date('2026-12-01'),
      dueOn: new Date('2026-12-31'),
      status: 'PARTIAL',
      createdById: userOwner.id,
    },
  });
  await db.receivablePayment.create({
    data: {
      organizationId: owner.orgId,
      receivableId: invPartial.id,
      idempotencyKey: `re-pay-${suffix}`,
      amount: '3500.00',
      currency: 'TRY',
      paidOn: new Date('2026-12-10'),
      method: 'BANK_TRANSFER',
      recordedById: userOwner.id,
    },
  });
  await db.receivablePayment.create({
    data: {
      organizationId: owner.orgId,
      receivableId: invPartial.id,
      idempotencyKey: `re-pay-rev-${suffix}`,
      amount: '2000.00',
      currency: 'TRY',
      paidOn: new Date('2026-12-11'),
      method: 'BANK_TRANSFER',
      recordedById: userOwner.id,
      reversedAt: new Date('2026-12-12'),
      reversalReason: 'Returned transfer',
    },
  });

  const invPaidEur = await db.receivableInvoice.create({
    data: {
      organizationId: owner.orgId,
      invoiceRef: `RE-EUR-${suffix}`,
      customerName: `RE PaidEUR ${suffix}`,
      amount: '1000.00',
      currency: 'EUR',
      issuedOn: new Date('2026-11-30'),
      dueOn: new Date('2026-12-31'),
      status: 'PAID',
      createdById: userOwner.id,
    },
  });
  await db.receivablePayment.create({
    data: {
      organizationId: owner.orgId,
      receivableId: invPaidEur.id,
      idempotencyKey: `re-eur-pay-${suffix}`,
      amount: '1000.00',
      currency: 'EUR',
      paidOn: new Date('2026-12-15'),
      method: 'BANK_TRANSFER',
      recordedById: userOwner.id,
    },
  });

  const syncRun = await db.liveDataSyncRun.create({
    data: {
      providerId: 'TCMB_FX',
      sourceUrl: 'https://www.tcmb.gov.tr/kurlar/today.xml',
      status: 'SUCCEEDED',
      freshnessStatus: 'LIVE',
      startedAt: new Date('2026-12-01T10:00:00Z'),
      finishedAt: new Date('2026-12-01T10:00:01Z'),
      durationMs: 100,
      licenseTag: 'TCMB_PUBLIC',
    },
  });
  const fx1 = await db.fxRateRecord.create({
    data: {
      provider: 'TCMB_FX',
      bulletinNo: `RE-FX1-${suffix}`,
      rateDate: new Date('2026-11-30'),
      currencyCode: 'EUR',
      quoteCurrency: 'TRY',
      unit: 1,
      forexSelling: '55.000000',
      sourceUrl: 'https://www.tcmb.gov.tr/kurlar/today.xml',
      fetchedAt: new Date('2026-12-01T10:00:01Z'),
      syncRunId: syncRun.id,
    },
  });
  const fx2 = await db.fxRateRecord.create({
    data: {
      provider: 'TCMB_FX',
      bulletinNo: `RE-FX2-${suffix}`,
      rateDate: new Date('2026-12-15'),
      currencyCode: 'EUR',
      quoteCurrency: 'TRY',
      unit: 1,
      forexSelling: '60.000000',
      sourceUrl: 'https://www.tcmb.gov.tr/kurlar/today.xml',
      fetchedAt: new Date('2026-12-15T10:00:01Z'),
      syncRunId: syncRun.id,
    },
  });

  try {
    const prof = await http.get(api + '/re-intelligence/finance/customer-profitability').set(owner).expect(200);
    assert.equal(prof.body.evidenceSource, 'DATABASE_CANONICAL_LEDGER');
    assert.equal(prof.body.baseCurrency, orgRow.currency.trim().toUpperCase());
    assert.equal(prof.body.reconciliation.groupByMatched, true);

    const partial = (prof.body.customers as Array<{ customerId: string; unpaidReceivables: string }>)
      .find(c => c.customerId === `RE Partial ${suffix}`);
    assert.ok(partial);
    const expectedPartial = orgRow.currency.trim().toUpperCase() === 'EUR' ? '118.18' : '6500.00';
    assert.equal(partial.unpaidReceivables, expectedPartial);

    const paidEur = (prof.body.customers as Array<{ customerId: string; unpaidReceivables: string }>)
      .find(c => c.customerId === `RE PaidEUR ${suffix}`);
    assert.ok(paidEur);
    assert.equal(paidEur.unpaidReceivables, '0.00'); // fully paid EUR stays 0.00 despite FX rate shift!

    // 6. Strict reporting period validation (400 on bad format or reversed range) & payment cutoff
    await http.get(api + '/re-intelligence/finance/customer-profitability?from=bad-date').set(owner).expect(400);
    await http.get(api + '/re-intelligence/finance/customer-profitability?from=2026-12-31&to=2026-12-01').set(owner).expect(400);
    // Cutoff before payment date (2026-12-05 < 2026-12-10) must NOT subtract future payment!
    const cutoffProf = await http.get(api + '/re-intelligence/finance/customer-profitability?from=2026-12-01&to=2026-12-05').set(owner).expect(200);
    const cutoffPartial = (cutoffProf.body.customers as Array<{ customerId: string; unpaidReceivables: string }>)
      .find(c => c.customerId === `RE Partial ${suffix}`);
    assert.ok(cutoffPartial);
    const expectedFullBeforePay = orgRow.currency.trim().toUpperCase() === 'EUR' ? '181.82' : '10000.00';
    assert.equal(cutoffPartial.unpaidReceivables, expectedFullBeforePay);

    // 7. Real evidence-backed operational actions endpoint
    const acts = await http.get(api + '/re-intelligence/finance/actions').set(owner).expect(200);
    assert.equal(acts.body.evidenceSource, 'DATABASE_TENANT_SCOPED');
    assert.equal(acts.body.requiresHumanApproval, true);
    assert.equal(acts.body.autonomousExecutionAllowed, false);

    // 8. Immutable dispatch comparison save + idempotent replay + 409 conflict + DB equipment override + XLSX import
    const snapId = `re-cmp-${suffix}`;
    const ownerVeh = await http.post(api + '/vehicles').set(owner).send({
      plate: 'OWN-' + suffix, plateCountry: 'TR', make: 'Ford', model: 'F-MAX', type: 'TRACTOR',
      status: 'AVAILABLE', equipment: 'CURTAINSIDER', payloadKg: 24000, modelYear: null, volumeM3: null, pallets: 33, odometerKm: null,
    }).expect(201);

    // Non-UUID vehicleId rejected (RE-AUD-86)
    await http.post(api + '/re-intelligence/dispatch/compare').set(owner).send({
      assumptions: { snapshotId: snapId, frozenDateIso: '2026-12-24', currency: 'TRY', fuelPricePerLitre: '48.00', driverCostPerHour: '300.00', fxDigest: 'a'.repeat(64), tollTariffVersion: 'KGM_2026' },
      vehicles: [{ vehicleId: 'not-a-uuid', plate: 'FAKE', maxPayloadKg: 24000, maxPallets: 33, equipmentTypes: ['CURTAINSIDER'], supportsColdChain: false, availableShiftMinutes: 540 }],
      orders: [{ orderId: 'o1', customerId: 'c1', weightKg: 10000, pallets: 10, requiredEquipment: 'CURTAINSIDER', requiresColdChain: false, pickupWindowStartIso: '2026-12-24T06:00:00Z', pickupWindowEndIso: '2026-12-24T10:00:00Z', deliveryWindowEndIso: '2026-12-24T18:00:00Z', revenue: '20000' }],
      originalAssignments: [], proposedAssignments: [],
    }).expect(400);

    // DB equipment ('CURTAINSIDER') overrides forged client supportsColdChain=true!
    const forgedCold = await http.post(api + '/re-intelligence/dispatch/compare').set(owner).send({
      assumptions: { snapshotId: snapId, frozenDateIso: '2026-12-24', currency: 'TRY', fuelPricePerLitre: '48.00', driverCostPerHour: '300.00', fxDigest: 'a'.repeat(64), tollTariffVersion: 'KGM_2026' },
      vehicles: [{ vehicleId: ownerVeh.body.id, plate: 'FORGED', maxPayloadKg: 99999, maxPallets: 99, equipmentTypes: ['REEFER'], supportsColdChain: true, availableShiftMinutes: 540 }],
      orders: [{ orderId: 'o-cold', customerId: 'c1', weightKg: 10000, pallets: 10, requiredEquipment: 'REEFER', requiresColdChain: true, pickupWindowStartIso: '2026-12-24T06:00:00Z', pickupWindowEndIso: '2026-12-24T10:00:00Z', deliveryWindowEndIso: '2026-12-24T18:00:00Z', revenue: '20000' }],
      originalAssignments: [{ orderId: 'o-cold', vehicleId: ownerVeh.body.id, emptyApproachKm: 10, loadedKm: 100, estimatedMinutes: 120, fuelLitres: '40', tollAmount: '100', tollComplete: true, routeVerified: true, pickupAtIso: '2026-12-24T07:00:00Z', arrivalAtIso: '2026-12-24T10:00:00Z' }],
      proposedAssignments: [],
    }).expect(201);
    assert.equal(forgedCold.body.original.unassigned[0].reason, 'COLD_CHAIN_REQUIRED');

    const cmpPayload = {
      assumptions: { snapshotId: snapId, frozenDateIso: '2026-12-24', currency: 'TRY', fuelPricePerLitre: '48.00', driverCostPerHour: '300.00', fxDigest: 'a'.repeat(64), tollTariffVersion: 'KGM_2026' },
      vehicles: [{ vehicleId: ownerVeh.body.id, plate: 'IGNORED', maxPayloadKg: 1, maxPallets: 1, equipmentTypes: ['CURTAINSIDER'], supportsColdChain: false, availableShiftMinutes: 540 }],
      orders: [{ orderId: 'o1', customerId: 'c1', weightKg: 10000, pallets: 10, requiredEquipment: 'CURTAINSIDER', requiresColdChain: false, pickupWindowStartIso: '2026-12-24T06:00:00Z', pickupWindowEndIso: '2026-12-24T10:00:00Z', deliveryWindowEndIso: '2026-12-24T18:00:00Z', revenue: '20000' }],
      originalAssignments: [{ orderId: 'o1', vehicleId: ownerVeh.body.id, emptyApproachKm: 60, loadedKm: 200, estimatedMinutes: 180, fuelLitres: '80', tollAmount: '500', tollComplete: true, routeVerified: true, pickupAtIso: '2026-12-24T07:00:00Z', arrivalAtIso: '2026-12-24T11:00:00Z' }],
      proposedAssignments: [{ orderId: 'o1', vehicleId: ownerVeh.body.id, emptyApproachKm: 20, loadedKm: 200, estimatedMinutes: 160, fuelLitres: '70', tollAmount: '500', tollComplete: true, routeVerified: true, pickupAtIso: '2026-12-24T07:00:00Z', arrivalAtIso: '2026-12-24T10:30:00Z' }],
    };
    const savedCmp = await http.post(api + '/re-intelligence/dispatch/comparisons').set(owner).send(cmpPayload).expect(201);
    assert.equal(savedCmp.body.snapshotId, snapId);
    assert.equal(savedCmp.body.idempotentReplay, false);
    assert.equal(savedCmp.body.comparison.deltas.emptyKmDelta, -40);

    // Exact replay returns original persisted result (idempotentReplay=true)
    const replayCmp = await http.post(api + '/re-intelligence/dispatch/comparisons').set(owner).send(cmpPayload).expect(201);
    assert.equal(replayCmp.body.idempotentReplay, true);
    assert.equal(replayCmp.body.fileHash, savedCmp.body.fileHash);

    // Conflicting payload under same snapshotId MUST return 409 Conflict (RE-AUD-88)
    await http.post(api + '/re-intelligence/dispatch/comparisons').set(owner).send({
      ...cmpPayload,
      orders: [{ ...cmpPayload.orders[0]!, revenue: '99999' }],
    }).expect(409);

    // RE-AUD-95..101: Missing cost inputs fail closed (no hardcoded 48/300 TRY fallback on EUR org!)
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Dispatch');
    ws.addRow(['orderId', 'customerId', 'vehiclePlate', 'weightKg', 'pallets', 'equipment', 'coldChain', 'revenue', 'origEmptyKm', 'loadedKm', 'minutes', 'fuelLitres', 'tollAmount']);
    ws.addRow(['XLSX-1', 'CUST-X', 'OWN-' + suffix, 12000, 16, 'CURTAINSIDER', 'false', 28000, 70, 300, 210, 110, 900]);
    const xlsxBuf = Buffer.from(await wb.xlsx.writeBuffer());

    const missingPrices = await http.post(api + '/re-intelligence/dispatch/import-optimize').set(owner).send({
      fileName: 'plan.xlsx',
      base64Content: xlsxBuf.toString('base64'),
      persist: false,
    }).expect(201);
    assert.equal(missingPrices.body.canOptimize, false);
    assert.ok((missingPrices.body.errors as string[]).some(e => e.includes('yakıt')));

    // With explicit prices, imported unverified routes FAIL CLOSED (never verified, never fabricated 50% empty-km savings!)
    const xlsxOpt = await http.post(api + '/re-intelligence/dispatch/import-optimize').set(owner).send({
      fileName: 'plan.xlsx',
      base64Content: xlsxBuf.toString('base64'),
      fuelPricePerLitre: '1.65',
      driverCostPerHour: '32.00',
      persist: false,
    }).expect(201);
    assert.equal(xlsxOpt.body.evidenceMode, 'HYPOTHETICAL_UNVERIFIED_IMPORT');
    assert.equal(xlsxOpt.body.canOptimize, false);
    assert.equal(xlsxOpt.body.validRows, 1);
    assert.equal(xlsxOpt.body.comparison.deltas.costDelta, null);
    assert.equal(xlsxOpt.body.comparison.deltas.emptyKmDelta, null);

    // Changing vehicle alone must NOT fabricate savings (RE-AUD-95)
    assert.equal(xlsxOpt.body.comparison.proposed.totals.emptyKm, xlsxOpt.body.comparison.original.totals.emptyKm);
    // Malformed non-numeric fuel price fails closed with 201 validation error (never 500)
    const badPrice = await http.post(api + '/re-intelligence/dispatch/import-optimize').set(owner).send({
      fileName: 'plan.xlsx',
      base64Content: xlsxBuf.toString('base64'),
      fuelPricePerLitre: 'not-a-number',
      driverCostPerHour: '32.00',
      persist: false,
    }).expect(201);
    assert.equal(badPrice.body.canOptimize, false);
    assert.ok((badPrice.body.errors as string[]).some(e => e.includes('yakıt')));

    // Concurrent identical saves remain strictly consistent (RE-AUD-101)
    const concSnapId = `re-conc-${suffix}`;
    const concPayload = { ...cmpPayload, assumptions: { ...cmpPayload.assumptions, snapshotId: concSnapId } };
    const [c1, c2] = await Promise.all([
      http.post(api + '/re-intelligence/dispatch/comparisons').set(owner).send(concPayload),
      http.post(api + '/re-intelligence/dispatch/comparisons').set(owner).send(concPayload),
    ]);
    assert.equal(c1.status, 201);
    assert.equal(c2.status, 201);
    assert.equal(c1.body.fileHash, c2.body.fileHash);
    assert.equal([c1.body.idempotentReplay, c2.body.idempotentReplay].filter(Boolean).length, 1);
    await db.dataImportJob.deleteMany({ where: { organizationId: owner.orgId, idempotencyKey: `re-dispatch-cmp:${concSnapId}` } });

    const listOwner = await http.get(api + '/re-intelligence/dispatch/comparisons').set(owner).expect(200);
    assert.ok((listOwner.body.items as Array<{ snapshotId: string }>).some(i => i.snapshotId === snapId));
    const listRival = await http.get(api + '/re-intelligence/dispatch/comparisons').set(rival).expect(200);
    assert.ok(!(listRival.body.items as Array<{ snapshotId: string }>).some(i => i.snapshotId === snapId));

    // 9. Cross-tenant header denied (404)
    await http.get(api + '/re-intelligence/finance/savings-radar')
      .set({ Cookie: owner.Cookie, Origin: origin, 'X-Organization-Id': rival.orgId })
      .expect(404);
  } finally {
    await db.dataImportJob.deleteMany({ where: { organizationId: owner.orgId, idempotencyKey: `re-dispatch-cmp:re-cmp-${suffix}` } });
    await db.receivablePayment.deleteMany({ where: { receivableId: { in: [invPartial.id, invPaidEur.id] } } });
    await db.receivableInvoice.deleteMany({ where: { id: { in: [invPartial.id, invPaidEur.id] } } });
    await db.fxRateRecord.deleteMany({ where: { id: { in: [fx1.id, fx2.id] } } });
    await db.liveDataSyncRun.delete({ where: { id: syncRun.id } });
  }
});
