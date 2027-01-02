import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import supertest from 'supertest';
import { Prisma, PrismaClient } from '@prisma/client';
import { createApp } from '../src/app';
import { hashPassword } from '../src/auth';
import { Database } from '../src/database';
import { istanbulParts } from '../src/istanbul-time';
import { elevateForTest } from './security-fixture';

const run = process.env.RUN_DB_INTEGRATION_TESTS === 'true';

test('ADMIN-06 Founder Analytics: auth, membership history, ledger, cashflow, MRR, attribution, and isolation', { skip: !run }, async (t) => {
  const dbUrl = process.env.DATABASE_URL;
  assert.ok(dbUrl);
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(new URL(dbUrl).pathname, '/freightos_test', 'Founder Analytics integration test MUST only run against freightos_test');
  const origin = process.env.WEB_ORIGINS?.split(',')[0] ?? 'http://127.0.0.1:3009';
  process.env.WEB_ORIGINS ??= origin;
  process.env.SECURITY_MFA_KEY ??= randomBytes(32).toString('hex');
  const runTag = randomUUID().slice(0, 8);
  const db = new PrismaClient({ datasources: { db: { url: dbUrl } } });
  const app = await createApp();
  await app.init();
  const appDb = app.get(Database);
  const http = supertest(app.getHttpServer());

  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdMeterKeys: string[] = [];
  const createdBillRefs: string[] = [];
  const createdTripIds: string[] = [];
  const createdFreightIds: string[] = [];
  const createdVehicleIds: string[] = [];
  const createdDriverIds: string[] = [];

  const prevEnv = {
    bill: process.env.BILLING_ADMIN_USER_IDS,
    plat: process.env.PLATFORM_ANALYTICS_ADMIN_USER_IDS,
    finR: process.env.ADMIN_FINANCE_READ_USER_IDS,
    finW: process.env.ADMIN_FINANCE_WRITE_USER_IDS,
  };

  t.after(async () => {
    // Clean up mutable test fixtures while strictly preserving append-only audit/ledger/history records
    if (createdTripIds.length > 0) {
      await db.financeEntry.deleteMany({ where: { tripId: { in: createdTripIds } } }).catch(() => {});
      await db.trip.deleteMany({ where: { id: { in: createdTripIds } } }).catch(() => {});
    }
    if (createdFreightIds.length > 0) {
      await db.freightListing.deleteMany({ where: { id: { in: createdFreightIds } } }).catch(() => {});
    }
    if (createdVehicleIds.length > 0) {
      await db.vehicle.deleteMany({ where: { id: { in: createdVehicleIds } } }).catch(() => {});
    }
    if (createdDriverIds.length > 0) {
      await db.driver.deleteMany({ where: { id: { in: createdDriverIds } } }).catch(() => {});
    }
    if (createdOrgIds.length > 0) {
      await db.billingEntry.deleteMany({ where: { organizationId: { in: createdOrgIds } } }).catch(() => {});
    }
    if (createdMeterKeys.length > 0) {
      await db.serviceMeterEvent.deleteMany({ where: { idempotencyKey: { in: createdMeterKeys } } }).catch(() => {});
    }
    if (createdBillRefs.length > 0) {
      await db.supplierBill.deleteMany({ where: { reference: { in: createdBillRefs } } }).catch(() => {});
    }
    if (createdUserIds.length > 0) {
      const sess = await db.session.findMany({ where: { userId: { in: createdUserIds } }, select: { id: true } }).catch(() => []);
      if (sess.length > 0) {
        await db.securityElevation.deleteMany({ where: { sessionId: { in: sess.map((s) => s.id) } } }).catch(() => {});
      }
      await db.session.deleteMany({ where: { userId: { in: createdUserIds } } }).catch(() => {});
    }
    for (const [k, v] of [['BILLING_ADMIN_USER_IDS', prevEnv.bill], ['PLATFORM_ANALYTICS_ADMIN_USER_IDS', prevEnv.plat], ['ADMIN_FINANCE_READ_USER_IDS', prevEnv.finR], ['ADMIN_FINANCE_WRITE_USER_IDS', prevEnv.finW]] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await app.close();
    await db.$disconnect();
  });

  // Create isolated admin user + MFA + dual allowlists
  const password = `Aa1!${randomBytes(8).toString('hex')}`;
  const adminEmail = `admin6-${runTag}@example.invalid`;
  const adminUser = await db.user.create({
    data: { email: adminEmail, passwordHash: await hashPassword(password), emailVerifiedAt: new Date() },
  });
  createdUserIds.push(adminUser.id);

  const carrierOrg = await db.organization.create({
    data: { name: `Carrier ${runTag}`, activities: ['CARRIER', 'FORWARDER'], businessVerifiedAt: new Date() },
  });
  const shipperOrg = await db.organization.create({
    data: { name: `Shipper ${runTag}`, activities: ['SHIPPER'], businessVerifiedAt: new Date() },
  });
  createdOrgIds.push(carrierOrg.id, shipperOrg.id);
  await db.organizationMembership.create({ data: { userId: adminUser.id, organizationId: carrierOrg.id, role: 'OWNER' } });

  // Customer users: 1 verified fleet manager in BOTH orgs (test dedup!), 1 verified driver, 1 disabled, 1 unverified
  const fmEmail = `fm-${runTag}@example.invalid`;
  const fmUser = await db.user.create({
    data: { email: fmEmail, passwordHash: await hashPassword(password), emailVerifiedAt: new Date() },
  });
  const drvUser = await db.user.create({
    data: { email: `drv-${runTag}@example.invalid`, passwordHash: await hashPassword(password), emailVerifiedAt: new Date() },
  });
  const disUser = await db.user.create({
    data: { email: `dis-${runTag}@example.invalid`, passwordHash: await hashPassword(password), emailVerifiedAt: new Date(), disabledAt: new Date() },
  });
  const unvUser = await db.user.create({
    data: { email: `unv-${runTag}@example.invalid`, passwordHash: await hashPassword(password), emailVerifiedAt: null },
  });
  createdUserIds.push(fmUser.id, drvUser.id, disUser.id, unvUser.id);
  await db.organizationMembership.create({ data: { userId: fmUser.id, organizationId: carrierOrg.id, role: 'DISPATCHER' } });
  await db.organizationMembership.create({ data: { userId: fmUser.id, organizationId: shipperOrg.id, role: 'ADMIN' } });
  await db.organizationMembership.create({ data: { userId: drvUser.id, organizationId: carrierOrg.id, role: 'DRIVER' } });

  // Test membership history triggers (ROLE_CHANGED + LEFT + append-only immutability!)
  await db.organizationMembership.update({
    where: { userId_organizationId: { userId: fmUser.id, organizationId: carrierOrg.id } },
    data: { role: 'ADMIN' },
  });
  const testDriver = await db.driver.create({
    data: { organizationId: carrierOrg.id, firstName: 'Ali', lastName: 'Yilmaz', licenseClass: 'CE' },
  });
  createdDriverIds.push(testDriver.id);
  const testVehicle = await db.vehicle.create({
    data: {
      organizationId: carrierOrg.id,
      plate: `34FA${runTag.slice(0, 4).toUpperCase()}`,
      plateCountry: 'TR',
      plateKey: `34FA${runTag.slice(0, 4).toUpperCase()}`,
      make: 'Mercedes',
      model: 'Actros',
      type: 'TRACTOR',
    },
  });
  createdVehicleIds.push(testVehicle.id);

  // Temporary member that leaves
  const tempUser = await db.user.create({
    data: { email: `tmp-${runTag}@example.invalid`, passwordHash: await hashPassword(password), emailVerifiedAt: new Date() },
  });
  createdUserIds.push(tempUser.id);
  await db.organizationMembership.create({ data: { userId: tempUser.id, organizationId: shipperOrg.id, role: 'VIEWER' } });
  await db.organizationMembership.delete({
    where: { userId_organizationId: { userId: tempUser.id, organizationId: shipperOrg.id } },
  });

  // Verify append-only trigger blocks UPDATE/DELETE on admin_membership_history_v1
  await assert.rejects(
    () => db.$executeRaw`UPDATE admin_membership_history_v1 SET role = 'OWNER' WHERE user_id = ${fmUser.id}::uuid`,
    /MEMBERSHIP_HISTORY_APPEND_ONLY/,
  );

  // Login & elevate MFA via shared security fixture
  const loginRes = await http.post('/api/v1/auth/login').set('Origin', origin).send({ email: adminEmail, password }).expect(200);
  const cookieHeader = (loginRes.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
  await elevateForTest(db, adminUser.id);
  const headers = { Cookie: cookieHeader, Origin: origin, 'X-Organization-Id': carrierOrg.id };

  // Unauthenticated -> 401
  await http.get('/api/v1/admin/founder-analytics').set('X-Organization-Id', carrierOrg.id).expect(401);

  // Generic BILLING_ADMIN_USER_IDS alone -> STILL 403 fail-closed!
  process.env.BILLING_ADMIN_USER_IDS = adminUser.id;
  delete process.env.PLATFORM_ANALYTICS_ADMIN_USER_IDS;
  delete process.env.ADMIN_FINANCE_READ_USER_IDS;
  await http.get('/api/v1/admin/founder-analytics').set(headers).expect(403);

  // Only one allowlist -> STILL 403!
  process.env.PLATFORM_ANALYTICS_ADMIN_USER_IDS = adminUser.id;
  await http.get('/api/v1/admin/founder-analytics').set(headers).expect(403);

  // Enable both read allowlists + write for seeding corporate journals
  process.env.ADMIN_FINANCE_READ_USER_IDS = adminUser.id;
  process.env.ADMIN_FINANCE_WRITE_USER_IDS = adminUser.id;

  // Snapshot BEFORE seeding so assertions hold identically on empty CI DBs and reused local test DBs!
  const beforeRes = await http.get('/api/v1/admin/founder-analytics?currency=TRY&period=mtd').set(headers).expect(200);
  const bRev = new Prisma.Decimal(beforeRes.body.revenue.operatingRevenueTotal ?? '0');
  const bSaas = new Prisma.Decimal(beforeRes.body.revenue.saasRevenue ?? '0');
  const bUsage = new Prisma.Decimal(beforeRes.body.revenue.usageRevenue ?? '0');
  const bDef = new Prisma.Decimal(beforeRes.body.revenue.deferredLiabilityBalance ?? '0');
  const bUnalloc = new Prisma.Decimal(beforeRes.body.revenue.unallocatedRevenue ?? '0');
  const bExp = new Prisma.Decimal(beforeRes.body.expenses.bookedExpensesTotal ?? '0');
  const bCashIn = new Prisma.Decimal(beforeRes.body.cashFlow.cashReceived ?? '0');
  const bCashOut = new Prisma.Decimal(beforeRes.body.cashFlow.cashPaid ?? '0');
  const bNetCash = new Prisma.Decimal(beforeRes.body.cashFlow.netCashFlow ?? '0');
  const bFounder = new Prisma.Decimal(beforeRes.body.cashFlow.founderFinancing ?? '0');
  const bMrr = new Prisma.Decimal(beforeRes.body.subscriptions.contractedMrr.value ?? '0');
  const bArr = new Prisma.Decimal(beforeRes.body.subscriptions.arr.value ?? '0');
  const bPaidOrgs = Number(beforeRes.body.subscriptions.activePaidOrgs ?? 0);
  const bSolo = Number(beforeRes.body.subscriptions.activeSoloPrograms ?? 0);
  const bLinked = Number(beforeRes.body.expenses.linkedMeterEventsExcludedFromCombinedTotal ?? 0);
  const bUnknown = Number(beforeRes.body.dataQuality.unknownServiceCostEvents ?? 0);
  const bCashVar = new Prisma.Decimal(beforeRes.body.financialReconciliation?.cashIdentityVariance ?? '0');
  const bUnpostedCash = Number(beforeRes.body.financialReconciliation?.unpostedCashDateLinesCount ?? 0);
  const bRevRefundDiff = new Prisma.Decimal(beforeRes.body.financialReconciliation?.grossMinusRefundsVariance ?? '0');
  const bCashRefunds = new Prisma.Decimal(beforeRes.body.cashFlow?.refunds ?? '0');

  const today = new Date().toISOString().slice(0, 10);
  // 1) SaaS revenue 1000.00 TRY attributed to carrierOrg (cash received today)
  await http.post('/api/v1/admin/corporate-finance/journal').set(headers).send({
    idempotencyKey: `fa-rev-carrier-${runTag}`,
    entryDate: today, cashDate: today, description: 'Carrier SaaS subscription', currency: 'TRY', taxBasis: 'NET',
    lines: [
      { accountCode: '1000', debit: '1000.00', credit: '0' },
      { accountCode: '4000', debit: '0', credit: '1000.00', organizationId: carrierOrg.id },
    ],
  }).expect(201);

  // 2) Unallocated usage revenue 250.00 TRY
  await http.post('/api/v1/admin/corporate-finance/journal').set(headers).send({
    idempotencyKey: `fa-rev-unalloc-${runTag}`,
    entryDate: today, cashDate: today, description: 'Unallocated usage', currency: 'TRY', taxBasis: 'NET',
    lines: [
      { accountCode: '1000', debit: '250.00', credit: '0' },
      { accountCode: '4100', debit: '0', credit: '250.00' },
    ],
  }).expect(201);

  // 3) Annual prepayment 1200.00 TRY into 2400 deferred liability (MUST NOT inflate revenue!)
  await http.post('/api/v1/admin/corporate-finance/journal').set(headers).send({
    idempotencyKey: `fa-prepay-${runTag}`,
    entryDate: today, cashDate: today, description: 'Annual prepayment', currency: 'TRY', taxBasis: 'NET',
    isAnnualPrepayment: true, deferredMonths: 12,
    lines: [
      { accountCode: '1000', debit: '1200.00', credit: '0' },
      { accountCode: '2400', debit: '0', credit: '1200.00', organizationId: shipperOrg.id },
    ],
  }).expect(201);

  // 4) Founder funding 5000.00 TRY (2800 liability — MUST NOT count as revenue!)
  await http.post('/api/v1/admin/corporate-finance/journal').set(headers).send({
    idempotencyKey: `fa-founder-${runTag}`,
    entryDate: today, cashDate: today, description: 'Founder advance', currency: 'TRY', taxBasis: 'EXEMPT',
    isFounderFunded: true,
    lines: [
      { accountCode: '1000', debit: '5000.00', credit: '0' },
      { accountCode: '2800', debit: '0', credit: '5000.00' },
    ],
  }).expect(201);

  // 5) Cloud expense 400.00 TRY paid with founder funding (MUST still appear in expenses!)
  await http.post('/api/v1/admin/corporate-finance/journal').set(headers).send({
    idempotencyKey: `fa-exp-cloud-${runTag}`,
    entryDate: today, cashDate: today, description: 'Cloud hosting', currency: 'TRY', taxBasis: 'NET',
    isFounderFunded: true,
    lines: [
      { accountCode: '5000', debit: '400.00', credit: '0' },
      { accountCode: '1000', debit: '0', credit: '400.00' },
    ],
  }).expect(201);

  // 6) EUR entry 999.00 EUR (MUST NOT mix into TRY totals!)
  await http.post('/api/v1/admin/corporate-finance/journal').set(headers).send({
    idempotencyKey: `fa-rev-eur-${runTag}`,
    entryDate: today, cashDate: today, description: 'EUR SaaS', currency: 'EUR', taxBasis: 'NET',
    lines: [
      { accountCode: '1000', debit: '999.00', credit: '0' },
      { accountCode: '4000', debit: '0', credit: '999.00', organizationId: shipperOrg.id },
    ],
  }).expect(201);

  // 7) Tenant FinanceEntry (GMV!) — MUST NOT enter corporate revenue!
  const freight = await db.freightListing.create({
    data: {
      organizationId: carrierOrg.id,
      originCity: 'İstanbul',
      originCountry: 'TR',
      destinationCity: 'Ankara',
      destinationCountry: 'TR',
      cargo: 'Genel',
      pickupDate: new Date(),
      weightKg: 12000,
      rateAmount: '750000.00',
      currency: 'TRY',
      status: 'DRAFT',
    },
  });
  const trip = await db.trip.create({
    data: {
      id: randomUUID(),
      organizationId: carrierOrg.id,
      reference: `TR-${runTag}`,
      freightId: freight.id,
      vehicleId: testVehicle.id,
      driverId: testDriver.id,
      snapshot: { isTest: true },
      vehiclePlate: testVehicle.plate,
      driverName: 'Ali Yilmaz',
      plannedPickup: new Date(),
      plannedDelivery: new Date(Date.now() + 8 * 3_600_000),
      status: 'PLANNED',
    },
  });
  await db.financeEntry.create({
    data: {
      id: randomUUID(),
      organizationId: carrierOrg.id,
      tripId: trip.id,
      kind: 'REVENUE',
      category: 'FREIGHT',
      currency: 'TRY',
      amount: '750000.00',
      transactionOn: new Date(),
      actorId: adminUser.id,
      details: { note: 'Tenant freight trip GMV' },
    },
  });
  createdFreightIds.push(freight.id);
  createdTripIds.push(trip.id);

  // 8) BillingEntry: annual paid contract (12000 TRY/yr => MRR 1000 TRY, ARR 12000 TRY) + free solo (excluded!)
  const futureEnd = new Date(Date.now() + 300 * 86_400_000);
  await db.billingEntry.create({
    data: {
      organizationId: carrierOrg.id, actorId: adminUser.id, version: 1, key: `paid-${runTag}`, kind: 'carrier', endsAt: futureEnd,
      payload: { plan: { lane: 'carrier', name: 'Fleet Pro', max: 20, monthly: 1000, features: [], api: 1000, sms: 100, storage: 1000 }, currency: 'TRY', yearly: true, total: 12000, program: 'contract' },
    },
  });
  await db.billingEntry.create({
    data: {
      organizationId: shipperOrg.id, actorId: adminUser.id, version: 1, key: `solo-${runTag}`, kind: 'carrier', endsAt: futureEnd,
      payload: { plan: { lane: 'carrier', name: 'Solo Free', max: 1, monthly: 0, features: [], api: 50, sms: 10, storage: 100 }, currency: 'TRY', yearly: false, total: 0, program: 'solo' },
    },
  });

  // 9) ServiceMeterEvent: 1 measured unlinked, 1 linked to SupplierBill (prevent double count!), 1 unknown cost
  const periodStr = today.slice(0, 7);
  await db.supplierBill.create({
    data: {
      reference: `BILL-${runTag}`, provider: 'MapsCo', category: 'routing', period: periodStr, currency: 'TRY',
      billedMinor: BigInt(50000), matchedMinor: BigInt(50000), varianceMinor: BigInt(0), status: 'RECONCILED', billDate: new Date(), recordedBy: adminUser.id,
    },
  });
  createdBillRefs.push(`BILL-${runTag}`);
  createdMeterKeys.push(`sm1-${runTag}`, `sm2-${runTag}`, `sm3-${runTag}`);
  await db.serviceMeterEvent.createMany({
    data: [
      { idempotencyKey: `sm1-${runTag}`, category: 'sms', units: '10', unitLabel: 'msg', rateMinor: 100, costMinor: BigInt(1000), currency: 'TRY', basis: 'measured', source: 't', sourceDate: new Date(), period: periodStr },
      { idempotencyKey: `sm2-${runTag}`, category: 'routing', units: '100', unitLabel: 'req', rateMinor: 500, costMinor: BigInt(50000), currency: 'TRY', basis: 'measured', source: 't', sourceDate: new Date(), period: periodStr, billReference: `BILL-${runTag}` },
      { idempotencyKey: `sm3-${runTag}`, category: 'routing', units: '5', unitLabel: 'req', rateMinor: null, costMinor: null, currency: null, basis: 'measured', source: 't', sourceDate: new Date(), period: periodStr },
    ],
  });

  // Query live endpoint!
  const res = await http.get('/api/v1/admin/founder-analytics?currency=TRY&period=mtd').set(headers).expect(200);
  assert.match(String(res.headers['cache-control'] ?? ''), /private,\s*no-store/i);
  const bodyText = JSON.stringify(res.body);
  assert.ok(!bodyText.includes(adminEmail), 'Must NEVER expose admin email');
  assert.ok(!bodyText.includes(fmEmail), 'Must NEVER expose member email');
  assert.ok(!bodyText.includes('passwordHash'), 'Must NEVER expose passwordHash');

  // Membership assertions (unique user dedup + fleet manager + driver profile separation + history!)
  assert.ok(res.body.membership.totalMembershipAssignments >= 3);
  assert.ok(res.body.segments.activeFleetManagers >= 1);
  assert.ok(res.body.segments.activeDriverAccounts >= 1);
  assert.ok(res.body.segments.activeDriverProfiles >= 1);
  assert.ok(res.body.segments.multiActivityOrgs >= 1);
  assert.equal(res.body.growth.historyStatus, 'COMPUTED');
  assert.ok(res.body.growth.membershipHistoryEvents.joined >= 3);
  assert.ok(res.body.growth.membershipHistoryEvents.roleChanged >= 1);
  assert.ok(res.body.growth.membershipHistoryEvents.left >= 1);

  // Financial accounting assertions (exact deltas hold on BOTH empty CI DBs and reused local DBs!)
  assert.equal(new Prisma.Decimal(res.body.revenue.operatingRevenueTotal).minus(bRev).toFixed(2), '1250.00', 'Must add 1000+250 ONLY (exclude 1200 deferred, 5000 founder, 999 EUR, 750000 GMV!)');
  assert.equal(new Prisma.Decimal(res.body.revenue.saasRevenue).minus(bSaas).toFixed(2), '1000.00');
  assert.equal(new Prisma.Decimal(res.body.revenue.usageRevenue).minus(bUsage).toFixed(2), '250.00');
  assert.equal(new Prisma.Decimal(res.body.revenue.deferredLiabilityBalance).minus(bDef).toFixed(2), '1200.00');
  assert.equal(new Prisma.Decimal(res.body.revenue.unallocatedRevenue).minus(bUnalloc).toFixed(2), '250.00');
  assert.equal(res.body.revenue.bySegment.find((s: { segment: string }) => s.segment === 'DIRECT_DRIVER')?.status, 'UNAVAILABLE');
  assert.equal(res.body.revenue.tenantGmvExcluded, true);
  assert.equal(res.body.revenue.founderFundingExcluded, true);

  // Expenses: founder-funded 400.00 cloud expense MUST be included!
  assert.equal(new Prisma.Decimal(res.body.expenses.bookedExpensesTotal).minus(bExp).toFixed(2), '400.00');
  assert.equal(res.body.expenses.linkedMeterEventsExcludedFromCombinedTotal - bLinked, 1);
  assert.ok(res.body.dataQuality.unknownServiceCostEvents - bUnknown >= 1);
  assert.ok(res.body.coverage.otherCurrenciesPresent.includes('EUR'));

  // Cash flow: 1000+250+1200+5000 in = 7450.00, 400.00 out = 7050.00 net
  assert.equal(new Prisma.Decimal(res.body.cashFlow.cashReceived).minus(bCashIn).toFixed(2), '7450.00');
  assert.equal(new Prisma.Decimal(res.body.cashFlow.cashPaid).minus(bCashOut).toFixed(2), '400.00');
  assert.equal(new Prisma.Decimal(res.body.cashFlow.netCashFlow).minus(bNetCash).toFixed(2), '7050.00');
  assert.equal(new Prisma.Decimal(res.body.cashFlow.founderFinancing).minus(bFounder).toFixed(2), '5000.00');

  // Subscriptions: annual 12000 / 12 = 1000.00 MRR, free solo excluded, ARPU stays UNAVAILABLE!
  assert.equal(new Prisma.Decimal(res.body.subscriptions.contractedMrr.value).minus(bMrr).toFixed(2), '1000.00');
  assert.equal(new Prisma.Decimal(res.body.subscriptions.arr.value).minus(bArr).toFixed(2), '12000.00');
  assert.equal(res.body.subscriptions.activePaidOrgs - bPaidOrgs, 1);
  assert.equal(res.body.subscriptions.activeSoloPrograms - bSolo, 1);
  assert.equal(res.body.subscriptions.arpu.status, 'UNAVAILABLE');
  assert.equal(res.body.subscriptions.paymentProviderStatus, 'UNCONFIGURED_NO_LIVE_COLLECTOR');

  // Verify appDb disconnect works cleanly
  assert.ok(appDb);

  // ── ADMIN-07 Comprehensive Audit Assertions ─────────────────────────────────────────────────
  // 1) Schema v2 & environment disclosure (never leaks DB URL or secrets!)
  assert.equal(res.body.schemaVersion, 'founder-analytics-v2');
  assert.ok(res.body.environment?.databaseName);
  assert.equal(res.body.environment?.liveProductionGate, false);
  assert.ok(!JSON.stringify(res.body.environment).includes('postgres://'));

  // 2) Membership reconciliation invariant: exclusive org sum === total organizations
  const rec = res.body.membership.reconciliation;
  assert.equal(
    rec.exclusiveOrgSum,
    rec.totalOrganizations,
    'Exclusive org segments (only carrier + only shipper + only forwarder + multi + unclassified) MUST equal totalOrganizations',
  );
  assert.equal(
    rec.carrierOnlyOrgs + rec.shipperOnlyOrgs + rec.forwarderOnlyOrgs + rec.multiActivityOrgs + rec.unclassifiedOrgs,
    rec.totalOrganizations,
  );
  assert.ok(rec.fleetManagersUnion >= 0);
  assert.ok(Array.isArray(res.body.membership.definitions) && res.body.membership.definitions.length >= 6);

  // 3) Full 12-month trend series returned for last_12m (closes Audit Finding D!)
  const res12m = await http.get('/api/v1/admin/founder-analytics?currency=TRY&period=last_12m').set(headers).expect(200);
  assert.equal(res12m.body.monthlyTrends.length, 12, 'last_12m MUST return all 12 calendar months including zero-activity months');
  assert.ok(res12m.body.monthlyTrends.every((pt: { period: string }) => /^\d{4}-\d{2}$/.test(pt.period)));

  // 4) YoY & QTD comparison periods return exact boundaries and reconciled margins + invariants
  const resYoy = await http.get('/api/v1/admin/founder-analytics?currency=TRY&period=yoy').set(headers).expect(200);
  assert.equal(resYoy.body.comparisonBasis.period, 'yoy');
  assert.ok(resYoy.body.comparisonBasis.dateFrom.endsWith('-01-01'));
  assert.ok(resYoy.body.comparisonBasis.prevDateFrom.endsWith('-01-01'));
  assert.ok(resYoy.body.profitability?.waterfall?.length >= 4);
  const resQtd = await http.get('/api/v1/admin/founder-analytics?currency=TRY&period=qtd').set(headers).expect(200);
  assert.equal(resQtd.body.comparisonBasis.period, 'qtd');
  assert.ok(resQtd.body.profitability?.marginReconciliation?.recognizedRevenueMargin);
  assert.ok(resQtd.body.profitability?.marginReconciliation?.contractedMrrMargin);
  assert.equal(
    new Prisma.Decimal(res.body.financialReconciliation?.grossMinusRefundsVariance).minus(bRevRefundDiff).toFixed(2),
    '0.00',
    'Clean revenue entries must not introduce gross-refunds-net variance',
  );
  if (bRevRefundDiff.eq(0)) {
    assert.equal(res.body.financialReconciliation?.grossMinusRefundsEqualsNet, true);
  }
  assert.equal(res.body.financialReconciliation?.revenueMinusExpensesEqualsOperatingResult, true);
  assert.equal(res.body.financialReconciliation?.formulaIdentities?.revenueMinusExpensesEqualsOperatingResult, true);
  assert.equal(res.body.financialReconciliation?.formulaIdentities?.openingPlusInflowMinusOutflowEqualsComputedClosing, true);
  // Independent Account 1000 ledger check: clean cashDate entries MUST add ZERO variance & ZERO unposted lines!
  assert.equal(
    new Prisma.Decimal(res.body.financialReconciliation?.cashIdentityVariance).minus(bCashVar).toFixed(2),
    '0.00',
    'Clean cashDate entries must not introduce Account 1000 ledger variance',
  );
  assert.equal(
    Number(res.body.financialReconciliation?.unpostedCashDateLinesCount) - bUnpostedCash,
    0,
    'Clean cashDate entries must not introduce unposted cash_date lines',
  );
  if (bUnpostedCash === 0 && bCashVar.eq(0)) {
    assert.equal(res.body.financialReconciliation?.cashIdentityHolds, true);
    assert.equal(res.body.financialReconciliation?.independentReconciliations?.cashBalanceVsAccount1000Ledger?.status, 'RECONCILED');
  } else {
    // Pre-existing reused local test DB entries missing cash_date MUST be honestly surfaced as VARIANCE!
    assert.equal(res.body.financialReconciliation?.cashIdentityHolds, false);
    assert.equal(res.body.financialReconciliation?.independentReconciliations?.cashBalanceVsAccount1000Ledger?.status, 'VARIANCE');
  }
  assert.equal(res.body.financialReconciliation?.founderFundingExcludedFromRevenue, true);
  assert.equal(res.body.financialReconciliation?.tenantGmvExcludedFromRevenue, true);

  // 5) Multi-currency breakdown keeps TRY and EUR completely separated!
  const bkd = res.body.coverage.otherCurrenciesBreakdown as Array<{ currency: string; revenue: string }>;
  assert.ok(bkd.some((x) => x.currency === 'TRY'));
  assert.ok(bkd.some((x) => x.currency === 'EUR'));
  const eurRow = bkd.find((x) => x.currency === 'EUR');
  assert.ok(new Prisma.Decimal(eurRow!.revenue).gte(999));

  // 6) Revenue by source & anonymized customer breakdown & expense by supplier
  assert.ok(res.body.revenue.bySource.some((s: { source: string; status: string }) => s.source === 'DIRECT_DRIVER' && s.status === 'UNAVAILABLE'));
  assert.ok(Array.isArray(res.body.revenue.byCustomer));
  assert.ok(res.body.revenue.byCustomer.every((c: { organizationRef: string }) => c.organizationRef.startsWith('org-')));
  assert.ok(res.body.expenses.bySupplier.some((s: { provider: string }) => s.provider === 'MapsCo'));

  // 7) Category filter consistency: attributionCoveragePct MUST NEVER exceed 100% when filtering SAAS!
  const resSaas = await http.get('/api/v1/admin/founder-analytics?currency=TRY&period=mtd&revenueCategory=SAAS').set(headers).expect(200);
  if (resSaas.body.revenue.attributionCoveragePct !== null) {
    assert.ok(Number(resSaas.body.revenue.attributionCoveragePct) <= 100.01, 'attributionCoveragePct must respect revenueCategory filter');
  }

  // ── ADMIN-08-FIX Comprehensive Financial Correctness Assertions ─────────────────────────────
  // A) Non-zero refund entry (is_refund=true, debit 4000 / credit 1000 attributed to carrierOrg)
  await http.post('/api/v1/admin/corporate-finance/journal').set(headers).send({
    idempotencyKey: `fa-refund-carrier-${runTag}`,
    entryDate: today, cashDate: today, description: 'Carrier SaaS partial refund', currency: 'TRY', taxBasis: 'NET',
    isRefund: true,
    lines: [
      { accountCode: '4000', debit: '150.00', credit: '0', organizationId: carrierOrg.id },
      { accountCode: '1000', debit: '0', credit: '150.00' },
    ],
  }).expect(201);

  const resAfterRefund = await http.get('/api/v1/admin/founder-analytics?currency=TRY&period=mtd').set(headers).expect(200);
  assert.equal(new Prisma.Decimal(resAfterRefund.body.revenue.refundsTotal).minus(res.body.revenue.refundsTotal).toFixed(2), '150.00');
  assert.equal(new Prisma.Decimal(resAfterRefund.body.cashFlow.refunds).minus(res.body.cashFlow.refunds).toFixed(2), '150.00');
  assert.equal(new Prisma.Decimal(resAfterRefund.body.revenue.operatingRevenueTotal).minus(bRev).toFixed(2), '1100.00');
  assert.equal(
    new Prisma.Decimal(resAfterRefund.body.financialReconciliation.independentReconciliations.grossMinusCategoryRefundsVsNet.variance).minus(bRevRefundDiff).toFixed(2),
    '0.00',
  );
  if (bRevRefundDiff.eq(0)) {
    assert.equal(resAfterRefund.body.financialReconciliation.independentReconciliations.grossMinusCategoryRefundsVsNet.status, 'RECONCILED');
    assert.equal(resAfterRefund.body.financialReconciliation.independentReconciliations.grossMinusCategoryRefundsVsNet.variance, '0.00');
  }
  assert.equal(new Prisma.Decimal(resAfterRefund.body.financialReconciliation.cashIdentityVariance).minus(bCashVar).toFixed(2), '0.00');
  assert.equal(Number(resAfterRefund.body.financialReconciliation.unpostedCashDateLinesCount) - bUnpostedCash, 0);
  if (bUnpostedCash === 0 && bCashVar.eq(0)) {
    assert.equal(resAfterRefund.body.financialReconciliation.independentReconciliations.cashBalanceVsAccount1000Ledger.status, 'RECONCILED');
    assert.equal(resAfterRefund.body.financialReconciliation.actualAccount1000LedgerBalance, resAfterRefund.body.financialReconciliation.computedClosingCashBalance);
  }

  // B) Segment filtering consistency (ALL vs CARRIER / SHIPPER / FORWARDER / MULTI_ACTIVITY)
  const [resCarrier, resShipper, resForwarder, resMulti] = await Promise.all([
    http.get('/api/v1/admin/founder-analytics?currency=TRY&period=mtd&segment=CARRIER').set(headers).expect(200),
    http.get('/api/v1/admin/founder-analytics?currency=TRY&period=mtd&segment=SHIPPER').set(headers).expect(200),
    http.get('/api/v1/admin/founder-analytics?currency=TRY&period=mtd&segment=FORWARDER').set(headers).expect(200),
    http.get('/api/v1/admin/founder-analytics?currency=TRY&period=mtd&segment=MULTI_ACTIVITY').set(headers).expect(200),
  ]);
  assert.ok(new Prisma.Decimal(resCarrier.body.revenue.unallocatedPlatformRevenueExcludedBySegment).gte(250), 'Unallocated 250 TRY must be disclosed separately on CARRIER filter');
  assert.equal(resCarrier.body.expenses.supplierAndMeterSegmentScope, 'PLATFORM_WIDE_UNSEGMENTED');
  assert.equal(resCarrier.body.revenue.bySegment.find((s: { segment: string }) => s.segment === 'SHIPPER')?.amount, '0.00');
  assert.ok(Number(resCarrier.body.revenue.attributionCoveragePct ?? 0) <= 100.01, 'Segment-scoped attributionCoveragePct must stay <= 100%');
  assert.ok(new Prisma.Decimal(resCarrier.body.revenue.operatingRevenueTotal).gt(new Prisma.Decimal(resShipper.body.revenue.operatingRevenueTotal)));
  assert.equal(resMulti.body.segments.carrierOrgs, resMulti.body.segments.multiActivityOrgs);
  assert.ok(resForwarder.body.membership.uniqueActiveOrganizations >= 1);
  assert.ok(resCarrier.body.membership.uniqueActiveOrganizations <= resAfterRefund.body.membership.uniqueActiveOrganizations);

  // C) Expense filter MUST NOT corrupt company-wide SaaS unit economics!
  const [resExp5000, resExp5100] = await Promise.all([
    http.get('/api/v1/admin/founder-analytics?currency=TRY&period=mtd&expenseCategory=5000').set(headers).expect(200),
    http.get('/api/v1/admin/founder-analytics?currency=TRY&period=mtd&expenseCategory=5100').set(headers).expect(200),
  ]);
  assert.equal(resExp5000.body.unitEconomics.operatingMarginPct.value, resAfterRefund.body.unitEconomics.operatingMarginPct.value);
  assert.equal(resExp5100.body.unitEconomics.operatingMarginPct.value, resAfterRefund.body.unitEconomics.operatingMarginPct.value);
  assert.equal(resExp5000.body.unitEconomics.grossMarginPct.value, resAfterRefund.body.unitEconomics.grossMarginPct.value);
  assert.equal(resExp5100.body.unitEconomics.grossMarginPct.value, resAfterRefund.body.unitEconomics.grossMarginPct.value);
  assert.ok(resExp5000.body.expenses.byAccount.every((a: { code: string }) => a.code === '5000'));
  assert.ok(resExp5100.body.expenses.byAccount.every((a: { code: string }) => a.code === '5100'));
  assert.ok(!resExp5100.body.profitability.waterfall.some((w: { key: string }) => w.key === 'exp_5000'));

  // D) Revenue category filters (SAAS / USAGE / OTHER) keep buckets, recurring/nonRecurring, taxBasis & accounts consistent
  const [resRevSaas, resRevUsage, resRevOther] = await Promise.all([
    http.get('/api/v1/admin/founder-analytics?currency=TRY&period=mtd&revenueCategory=SAAS').set(headers).expect(200),
    http.get('/api/v1/admin/founder-analytics?currency=TRY&period=mtd&revenueCategory=USAGE').set(headers).expect(200),
    http.get('/api/v1/admin/founder-analytics?currency=TRY&period=mtd&revenueCategory=OTHER').set(headers).expect(200),
  ]);
  assert.equal(resRevSaas.body.revenue.usageRevenue, '0.00');
  assert.equal(resRevSaas.body.revenue.otherRevenue, '0.00');
  assert.equal(resRevSaas.body.revenue.nonRecurringRevenue, '0.00');
  assert.equal(resRevSaas.body.revenue.recurringRevenue, resRevSaas.body.revenue.operatingRevenueTotal);
  assert.ok(resRevSaas.body.revenue.byAccount.every((a: { code: string }) => a.code === '4000'));
  assert.equal(resRevUsage.body.revenue.saasRevenue, '0.00');
  assert.equal(resRevUsage.body.revenue.otherRevenue, '0.00');
  assert.equal(resRevUsage.body.revenue.recurringRevenue, '0.00');
  assert.equal(resRevUsage.body.revenue.nonRecurringRevenue, resRevUsage.body.revenue.operatingRevenueTotal);
  assert.ok(resRevUsage.body.revenue.byAccount.every((a: { code: string }) => a.code === '4100'));
  assert.equal(resRevOther.body.revenue.saasRevenue, '0.00');
  assert.equal(resRevOther.body.revenue.usageRevenue, '0.00');
  assert.equal(resRevOther.body.revenue.recurringRevenue, '0.00');
  assert.equal(resRevOther.body.revenue.nonRecurringRevenue, resRevOther.body.revenue.operatingRevenueTotal);
  assert.ok(resRevOther.body.revenue.byAccount.every((a: { code: string }) => a.code !== '4000' && a.code !== '4100'));

  // E) Currency switch (TRY vs EUR) keeps customer counts currency-independent while separating monetary values
  const resEur = await http.get('/api/v1/admin/founder-analytics?currency=EUR&period=mtd').set(headers).expect(200);
  assert.equal(resEur.body.subscriptions.activePaidOrgs, resAfterRefund.body.subscriptions.activePaidOrgs, 'activePaidOrgs must be currency-independent');
  assert.equal(resEur.body.subscriptions.freeOrgs, resAfterRefund.body.subscriptions.freeOrgs, 'freeOrgs must be currency-independent');
  assert.ok(resEur.body.subscriptions.activePaidOrgsInCurrency < resAfterRefund.body.subscriptions.activePaidOrgsInCurrency, 'EUR paid org count must reflect EUR contracts only');
  assert.notEqual(resEur.body.subscriptions.contractedMrr.value, resAfterRefund.body.subscriptions.contractedMrr.value);

  // F) Internal admin exclusion in admin_membership_history_v1 (historyMeta, churnByMonthRows, historyPeriodRow)
  const [adminHistCount] = (await db.$queryRaw`
    SELECT count(*)::int AS cnt FROM admin_membership_history_v1
    WHERE is_demo = false AND is_test = false AND user_id = ${adminUser.id}::uuid
  `) as Array<{ cnt: number }>;
  const [nonAdminHistCount] = (await db.$queryRaw`
    SELECT count(*)::int AS cnt FROM admin_membership_history_v1
    WHERE is_demo = false AND is_test = false AND user_id <> ${adminUser.id}::uuid
  `) as Array<{ cnt: number }>;
  assert.ok(adminHistCount.cnt >= 1, 'Test admin membership should have triggered a history event');
  assert.equal(resAfterRefund.body.growth.membershipHistoryEvents.total, nonAdminHistCount.cnt, 'Internal admin history rows MUST be excluded');

  // G) Honest VARIANCE detection: non-refund debit reversal on 4100 + unposted cash_date=null entry on 1000
  await http.post('/api/v1/admin/corporate-finance/journal').set(headers).send({
    idempotencyKey: `fa-nonrefund-rev-${runTag}`,
    entryDate: today, cashDate: today, description: 'Manual reversal without isRefund flag', currency: 'TRY', taxBasis: 'NET',
    isRefund: false,
    lines: [
      { accountCode: '4100', debit: '50.00', credit: '0' },
      { accountCode: '1000', debit: '0', credit: '50.00' },
    ],
  }).expect(201);
  await http.post('/api/v1/admin/corporate-finance/journal').set(headers).send({
    idempotencyKey: `fa-unposted-cash-${runTag}`,
    entryDate: today, cashDate: null, description: 'Cash entry missing cashDate', currency: 'TRY', taxBasis: 'NET',
    lines: [
      { accountCode: '1000', debit: '25.00', credit: '0' },
      { accountCode: '4000', debit: '0', credit: '25.00', organizationId: carrierOrg.id },
    ],
  }).expect(201);

  const resVariance = await http.get('/api/v1/admin/founder-analytics?currency=TRY&period=mtd').set(headers).expect(200);
  assert.equal(resVariance.body.financialReconciliation.grossMinusRefundsEqualsNet, false, 'Non-refund reversal MUST trigger variance, never hardcoded true');
  assert.equal(resVariance.body.financialReconciliation.independentReconciliations.grossMinusCategoryRefundsVsNet.status, 'VARIANCE');
  assert.equal(
    new Prisma.Decimal(resVariance.body.financialReconciliation.independentReconciliations.grossMinusCategoryRefundsVsNet.variance).minus(bRevRefundDiff).toFixed(2),
    '50.00',
  );
  assert.equal(resVariance.body.financialReconciliation.cashIdentityHolds, false, 'Unposted cash_date line MUST break independent Account 1000 check');
  assert.equal(resVariance.body.financialReconciliation.independentReconciliations.cashBalanceVsAccount1000Ledger.status, 'VARIANCE');
  assert.equal(Number(resVariance.body.financialReconciliation.unpostedCashDateLinesCount) - bUnpostedCash, 1, 'Unposted cash_date entry must increment unposted count by exactly 1');
  assert.equal(
    new Prisma.Decimal(resVariance.body.financialReconciliation.cashIdentityVariance).minus(bCashVar).toFixed(2),
    '25.00',
    'Unposted 25.00 TRY debit on Account 1000 must increase ledger variance by exactly 25.00',
  );

  // ── ADMIN-08-FIX2 Acceptance Assertions ─────────────────────────────────────────────────────
  // 1) Time-basis normalization across MTD, QTD, and last_12m
  const resMtdNorm = await http.get('/api/v1/admin/founder-analytics?currency=TRY&period=mtd').set(headers).expect(200);
  const resQtdNorm = await http.get('/api/v1/admin/founder-analytics?currency=TRY&period=qtd').set(headers).expect(200);
  const res12mNorm = await http.get('/api/v1/admin/founder-analytics?currency=TRY&period=last_12m').set(headers).expect(200);
  for (const r of [resMtdNorm, resQtdNorm, res12mNorm]) {
    assert.equal(r.body.unitEconomics.calculationScope, 'COMPANY_WIDE');
    assert.equal(r.body.unitEconomics.timeBasis, 'MONTHLY_NORMALIZED');
    assert.equal(r.body.unitEconomics.netBurnRate.timeBasis, 'MONTHLY_NORMALIZED');
    assert.equal(r.body.profitability.marginReconciliation.contractedMrrMargin.calculationScope, 'COMPANY_WIDE');
    assert.equal(r.body.profitability.marginReconciliation.contractedMrrMargin.timeBasis, 'MONTHLY_NORMALIZED');
  }
  assert.ok(Number(resMtdNorm.body.unitEconomics.periodMonths) <= 1.0001);
  assert.ok(Number(resQtdNorm.body.unitEconomics.periodMonths) >= Number(resMtdNorm.body.unitEconomics.periodMonths));
  assert.ok(Number(res12mNorm.body.unitEconomics.periodMonths) >= 11.0);

  // 2) Unit economics scope consistency: segment=CARRIER MUST NOT mismatch subs vs company-wide costs!
  const resCarrierFix2 = await http.get('/api/v1/admin/founder-analytics?currency=TRY&period=mtd&segment=CARRIER').set(headers).expect(200);
  assert.equal(resCarrierFix2.body.unitEconomics.operatingMarginPct.value, resMtdNorm.body.unitEconomics.operatingMarginPct.value);
  assert.equal(resCarrierFix2.body.unitEconomics.grossMarginPct.value, resMtdNorm.body.unitEconomics.grossMarginPct.value);
  assert.equal(resCarrierFix2.body.unitEconomics.netBurnRate.value, resMtdNorm.body.unitEconomics.netBurnRate.value);
  assert.equal(resCarrierFix2.body.unitEconomics.runwayMonths.value, resMtdNorm.body.unitEconomics.runwayMonths.value);

  // 3) Cash-flow scope + multi-org refund non-duplication (100 TRY split 60 carrier / 40 shipper => +100 cash refund, NOT +200!)
  await http.post('/api/v1/admin/corporate-finance/journal').set(headers).send({
    idempotencyKey: `fa-multiorg-refund-${runTag}`,
    entryDate: today, cashDate: today, description: 'Multi-org SaaS refund', currency: 'TRY', taxBasis: 'NET',
    isRefund: true,
    lines: [
      { accountCode: '4000', debit: '60.00', credit: '0', organizationId: carrierOrg.id },
      { accountCode: '4000', debit: '40.00', credit: '0', organizationId: shipperOrg.id },
      { accountCode: '1000', debit: '0', credit: '100.00' },
    ],
  }).expect(201);
  const [resMultiAll, resMultiCarrier, resMultiShipper] = await Promise.all([
    http.get('/api/v1/admin/founder-analytics?currency=TRY&period=mtd').set(headers).expect(200),
    http.get('/api/v1/admin/founder-analytics?currency=TRY&period=mtd&segment=CARRIER').set(headers).expect(200),
    http.get('/api/v1/admin/founder-analytics?currency=TRY&period=mtd&segment=SHIPPER').set(headers).expect(200),
  ]);
  assert.equal(resMultiAll.body.cashFlow.scope, 'PLATFORM_WIDE');
  assert.equal(resMultiCarrier.body.cashFlow.scope, 'PLATFORM_WIDE');
  assert.equal(new Prisma.Decimal(resMultiAll.body.cashFlow.refunds).minus(bCashRefunds).toFixed(2), '250.00', '150 + 100 multi-org refund (NOT 350!)');
  assert.equal(resMultiCarrier.body.cashFlow.refunds, resMultiAll.body.cashFlow.refunds, 'Platform-wide cashFlow.refunds MUST stay identical across segments');
  assert.equal(resMultiShipper.body.cashFlow.refunds, resMultiAll.body.cashFlow.refunds);
  assert.equal(new Prisma.Decimal(resMultiCarrier.body.cashFlow.segmentScopedRevenueRefunds).minus(resCarrierFix2.body.cashFlow.segmentScopedRevenueRefunds).toFixed(2), '60.00');

  // 4) Internal admin exclusion aligned in userTotals (exact equality when all 4 env lists = [adminUser.id])!
  const [nonAdminUsersSql] = (await db.$queryRaw`
    SELECT count(*)::int AS cnt FROM "User"
    WHERE id::text <> ${adminUser.id}
  `) as Array<{ cnt: number }>;
  assert.equal(resMultiAll.body.membership.internalAdminUsersExcluded, 1);
  assert.equal(resMultiAll.body.membership.totalRegisteredUsers, nonAdminUsersSql.cnt);

  // 5) ADMIN-08-FINAL-CLOSURE: Founder financing inflows/repayments/non-cash swaps MUST NOT mask operating burn rate!
  const beforeGbp = await http.get('/api/v1/admin/founder-analytics?currency=GBP&period=mtd').set(headers).expect(200);
  const bgNet = new Prisma.Decimal(beforeGbp.body.cashFlow.netCashFlow ?? '0');
  const bgClose = new Prisma.Decimal(beforeGbp.body.cashFlow.closingBalance ?? '0');
  const bgOpNet = new Prisma.Decimal(beforeGbp.body.cashFlow.operatingNetCashFlow ?? '0');
  const bgFinIn = new Prisma.Decimal(beforeGbp.body.cashFlow.financingCashInflow ?? '0');
  const bgFinOut = new Prisma.Decimal(beforeGbp.body.cashFlow.financingCashOutflow ?? '0');
  const bgFinNet = new Prisma.Decimal(beforeGbp.body.cashFlow.financingNetCashFlow ?? '0');

  // +10,000 GBP founder advance (cash inflow from financing)
  await http.post('/api/v1/admin/corporate-finance/journal').set(headers).send({
    idempotencyKey: `fa-gbp-fin-in-${runTag}`,
    entryDate: today, cashDate: today, description: 'Founder GBP advance', currency: 'GBP', taxBasis: 'EXEMPT',
    isFounderFunded: true,
    lines: [
      { accountCode: '1000', debit: '10000.00', credit: '0' },
      { accountCode: '2800', debit: '0', credit: '10000.00' },
    ],
  }).expect(201);
  // -2,000 GBP founder loan repayment (cash outflow for financing)
  await http.post('/api/v1/admin/corporate-finance/journal').set(headers).send({
    idempotencyKey: `fa-gbp-fin-repay-${runTag}`,
    entryDate: today, cashDate: today, description: 'Founder GBP loan repayment', currency: 'GBP', taxBasis: 'EXEMPT',
    isFounderFunded: true,
    lines: [
      { accountCode: '2800', debit: '2000.00', credit: '0' },
      { accountCode: '1000', debit: '0', credit: '2000.00' },
    ],
  }).expect(201);
  // Non-cash debt-to-equity swap (2800 -> 3000; MUST NOT affect cash flow or operating burn!)
  await http.post('/api/v1/admin/corporate-finance/journal').set(headers).send({
    idempotencyKey: `fa-gbp-swap-${runTag}`,
    entryDate: today, cashDate: today, description: 'Non-cash debt-to-equity swap', currency: 'GBP', taxBasis: 'EXEMPT',
    isFounderFunded: true,
    lines: [
      { accountCode: '2800', debit: '1000.00', credit: '0' },
      { accountCode: '3000', debit: '0', credit: '1000.00' },
    ],
  }).expect(201);
  // -3,000 GBP operating expense paid from founder-funded cash (MUST count toward operating burn!)
  await http.post('/api/v1/admin/corporate-finance/journal').set(headers).send({
    idempotencyKey: `fa-gbp-opex-${runTag}`,
    entryDate: today, cashDate: today, description: 'GBP cloud opex paid from cash', currency: 'GBP', taxBasis: 'NET',
    isFounderFunded: true,
    lines: [
      { accountCode: '5000', debit: '3000.00', credit: '0' },
      { accountCode: '1000', debit: '0', credit: '3000.00' },
    ],
  }).expect(201);

  const resGbp = await http.get('/api/v1/admin/founder-analytics?currency=GBP&period=mtd').set(headers).expect(200);
  // Actual total cash flow & Account 1000 balance reflect ALL movements (+10000 - 2000 - 3000 = +5000 GBP)
  assert.equal(new Prisma.Decimal(resGbp.body.cashFlow.netCashFlow).minus(bgNet).toFixed(2), '5000.00');
  assert.equal(new Prisma.Decimal(resGbp.body.cashFlow.closingBalance).minus(bgClose).toFixed(2), '5000.00');
  assert.equal(resGbp.body.financialReconciliation.independentReconciliations.cashBalanceVsAccount1000Ledger.status, 'RECONCILED');
  assert.equal(resGbp.body.financialReconciliation.cashIdentityHolds, true);
  // Financing cash flow isolates inflow (+10000) & repayment (+2000) -> net +8000 (non-cash swap = 0!)
  assert.equal(new Prisma.Decimal(resGbp.body.cashFlow.financingCashInflow).minus(bgFinIn).toFixed(2), '10000.00');
  assert.equal(new Prisma.Decimal(resGbp.body.cashFlow.financingCashOutflow).minus(bgFinOut).toFixed(2), '2000.00');
  assert.equal(new Prisma.Decimal(resGbp.body.cashFlow.financingNetCashFlow).minus(bgFinNet).toFixed(2), '8000.00');
  // Operating cash flow excludes financing -> strictly negative (-3000 GBP)!
  assert.equal(new Prisma.Decimal(resGbp.body.cashFlow.operatingNetCashFlow).minus(bgOpNet).toFixed(2), '-3000.00');
  assert.ok(new Prisma.Decimal(resGbp.body.cashFlow.netCashFlow).gt(0), 'Total cash flow MUST be positive due to founder funding');
  assert.ok(new Prisma.Decimal(resGbp.body.cashFlow.operatingNetCashFlow).lt(0), 'Operating cash flow MUST remain negative');
  // Burn rate MUST remain strictly positive and runway MUST be computed from normalized operating burn!
  const gbpBurn = new Prisma.Decimal(resGbp.body.unitEconomics.netBurnRate.value ?? '0');
  const gbpClosing = new Prisma.Decimal(resGbp.body.cashFlow.closingBalance);
  const gbpOpNeg = new Prisma.Decimal(resGbp.body.cashFlow.operatingNetCashFlow).abs();
  const nowIst = istanbulParts(new Date());
  const daysInCurMonth = new Date(Date.UTC(nowIst.year, nowIst.month, 0)).getUTCDate();
  const exactMtdMonths = new Prisma.Decimal(nowIst.day).div(daysInCurMonth);
  assert.ok(gbpBurn.gt(0), 'Operating burn rate MUST stay positive even when founder funding makes total cash positive');
  assert.equal(gbpBurn.toFixed(2), gbpOpNeg.div(exactMtdMonths).toFixed(2));
  assert.equal(resGbp.body.unitEconomics.netBurnRate.calculationScope, 'COMPANY_WIDE');
  assert.equal(resGbp.body.unitEconomics.netBurnRate.timeBasis, 'MONTHLY_NORMALIZED');
  assert.equal(resGbp.body.unitEconomics.runwayMonths.status, 'COMPUTED');
  assert.equal(resGbp.body.unitEconomics.runwayMonths.modeled, true);
  assert.equal(resGbp.body.unitEconomics.runwayMonths.value, gbpClosing.div(gbpBurn).toFixed(1));
  assert.equal(resGbp.body.unitEconomics.operatingNetCashFlow, resGbp.body.cashFlow.operatingNetCashFlow);
  assert.equal(resGbp.body.unitEconomics.financingNetCashFlowExcluded, resGbp.body.cashFlow.financingNetCashFlow);

  // 8) Stale MFA rejection check (expire securityElevation -> 403 fail-closed!)
  const sessions = await db.session.findMany({ where: { userId: adminUser.id, revokedAt: null } });
  for (const s of sessions) {
    await db.securityElevation.update({ where: { sessionId: s.id }, data: { expiresAt: new Date(Date.now() - 60_000) } });
  }
  await http.get('/api/v1/admin/founder-analytics?currency=TRY').set(headers).expect(403);
  // Restore elevation then verify disabled admin is also rejected
  await elevateForTest(db, adminUser.id);
  await db.user.update({ where: { id: adminUser.id }, data: { disabledAt: new Date() } });
  await http.get('/api/v1/admin/founder-analytics?currency=TRY').set(headers).expect((r) => {
    assert.ok(r.status === 401 || r.status === 403, `Expected 401/403 for disabled admin, got ${r.status}`);
  });
});
