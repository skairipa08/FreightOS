const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { cpSync, mkdirSync, mkdtempSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { PrismaClient } = require('../apps/api/node_modules/@prisma/client');

const api = resolve(__dirname, '../apps/api');
const source = join(api, 'prisma');
const base = new URL(process.env.TEST_DATABASE_URL ?? '');
if (!['postgres:', 'postgresql:'].includes(base.protocol)
  || !['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)
  || base.pathname !== '/freightos_test'
  || (process.env.DATABASE_URL && new URL(process.env.DATABASE_URL).pathname === base.pathname)) {
  throw new Error('Yükseltme testi ayrı yerel freightos_test veritabanı gerektirir.');
}

const schema = 'sprint06_upgrade_' + randomUUID().replaceAll('-', '');
base.searchParams.set('schema', schema);
const scratch = mkdtempSync(join(tmpdir(), 'freightos-upgrade-'));
mkdirSync(join(scratch, 'migrations'));
cpSync(join(source, 'schema.prisma'), join(scratch, 'schema.prisma'));
cpSync(join(source, 'migrations', 'migration_lock.toml'), join(scratch, 'migrations', 'migration_lock.toml'));

const sprint05 = ['202612090001_fleet', '202612090002_drivers', '202612090003_trips', '202612090004_running_assignments'];
const sprint06 = ['202612090005_finance', '202612090006_finance_reconciliation'];

function deploy(url, schemaPath) {
  const result = spawnSync(process.execPath, [
    'node_modules/prisma/build/index.js', 'migrate', 'deploy', '--schema', schemaPath,
  ], {
    cwd: api, env: { ...process.env, DATABASE_URL: url.toString() }, stdio: 'inherit',
  });
  if (result.status !== 0) throw new Error('Migration adımı başarısız.');
}

function applyMigration(...names) {
  for (const name of names) cpSync(join(source, 'migrations', name), join(scratch, 'migrations', name), { recursive: true });
  deploy(base, join(scratch, 'schema.prisma'));
}

async function withIsolatedDatabase(prefix, fn) {
  const dbName = `${prefix}_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
  const admin = new PrismaClient({ datasourceUrl: base.toString().replace(/\?schema=.*$/, '') });
  const isoUrl = new URL(base);
  isoUrl.searchParams.delete('schema');
  isoUrl.pathname = `/${dbName}`;
  await admin.$connect();
  try {
    await admin.$executeRawUnsafe(`CREATE DATABASE "${dbName}"`);
    const isoClient = new PrismaClient({ datasourceUrl: isoUrl.toString() });
    await isoClient.$connect();
    try {
      await isoClient.$executeRawUnsafe('CREATE EXTENSION IF NOT EXISTS postgis SCHEMA public');
      await fn(isoUrl, isoClient);
    } finally {
      await isoClient.$disconnect();
    }
  } finally {
    await admin.$executeRawUnsafe(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${dbName}' AND pid <> pg_backend_pid()`);
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${dbName}"`);
    await admin.$disconnect();
  }
}

async function cleanInstall() {
  // Fresh isolated PostgreSQL/PostGIS database with PostGIS in `public` — NEVER modifies applied migration checksums.
  await withIsolatedDatabase('freightos_clean', async (url, db) => {
    deploy(url, join(source, 'schema.prisma'));
    assert.deepEqual(await Promise.all([
      db.user.count(), db.vehicle.count(), db.driver.count(), db.trip.count(), db.financeProfile.count(),
      db.financialEstimate.count(), db.financeEntry.count(), db.financeReconciliation.count(), db.catalogRecord.count(),
      db.marketplaceListing.count(), db.transportBooking.count(),
    ]), [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const indexes = await db.$queryRaw`SELECT indexname FROM pg_indexes WHERE schemaname = current_schema() AND tablename = 'Trip'`;
    const names = indexes.map(index => index.indexname);
    for (const expected of ['Trip_open_freight_key', 'Trip_running_motor_key', 'Trip_running_trailer_key', 'Trip_running_driver_key']) {
      assert.ok(names.includes(expected), expected);
    }
    const financeIndex = await db.$queryRaw`SELECT indexname FROM pg_indexes WHERE schemaname = current_schema()
      AND indexname = 'FinanceEntry_active_freight_key'`;
    assert.equal(financeIndex.length, 1);
    assert.deepEqual(await Promise.all([
      db.matchingPolicyVersion.count(), db.matchingRequest.count(), db.matchingSnapshot.count(),
    ]), [0, 0, 0]);
    const matchingIndex = await db.$queryRaw`SELECT indexname FROM pg_indexes WHERE schemaname = current_schema()
      AND indexname = 'MarketplaceListing_status_recipientId_deadline_weightKg_idx'`;
    assert.equal(matchingIndex.length, 1);
    assert.deepEqual(await Promise.all([
      db.locationReference.count(), db.routeProviderCapability.count(), db.routeRequest.count(), db.routeSnapshot.count(),
      db.routeAlternative.count(), db.routeLeg.count(), db.routeSegment.count(), db.tollChargeEvent.count(),
      db.routeEconomicEstimate.count(), db.routeCacheEntry.count(), db.routingProviderLog.count(), db.routingProviderUsage.count(),
    ]), [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const routingIndex = await db.$queryRaw`SELECT indexname FROM pg_indexes WHERE schemaname = current_schema()
      AND indexname = 'RouteSnapshot_organizationId_tripId_createdAt_idx'`;
    assert.equal(routingIndex.length, 1);
    assert.deepEqual(await Promise.all([
      db.document.count(), db.documentVersion.count(), db.documentLink.count(), db.documentShare.count(),
      db.documentDownloadToken.count(), db.cmrDocument.count(), db.cmrRevision.count(),
      db.electronicSignatureRecord.count(), db.epodRecord.count(), db.epodPhoto.count(),
      db.documentExtractionJob.count(), db.documentExtractionField.count(),
      db.documentInvoice.count(), db.invoiceTripAllocation.count(),
      db.waitDisputeCase.count(), db.waitDisputeEvent.count(),
      db.customerTrackingLink.count(), db.documentRetentionPolicy.count(), db.documentIdempotencyKey.count(),
    ]), [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    assert.equal(await db.documentRequirementRule.count({ where: { organizationId: null } }), 10);
    const docIndexes = await db.$queryRaw`SELECT indexname FROM pg_indexes WHERE schemaname = current_schema()
      AND indexname IN ('EpodRecord_active_stop_key', 'DocumentInvoice_active_issuer_num_key', 'DocumentInvoice_active_content_hash_key', 'FinanceEntry_organizationId_id_key')`;
    assert.equal(docIndexes.length, 4);
    // LD-FIX-02: Verify LD-01..06 PostGIS toll/fuel/traffic/weather tables & GIST spatial index exist cleanly.
    assert.deepEqual(await Promise.all([
      db.fxRateRecord.count(), db.fuelPriceRecord.count(), db.tollTariffRecord.count(),
      db.tollAssetLocation.count(), db.tollOsmGapFinding.count(),
      db.trafficObservationRecord.count(), db.weatherForecastSnapshot.count(),
    ]), [0, 0, 0, 0, 0, 0, 0]);
    const gistIdx = await db.$queryRaw`SELECT indexname FROM pg_indexes WHERE schemaname = current_schema()
      AND indexname = 'TollAssetLocation_geom_gist_idx'`;
    assert.equal(gistIdx.length, 1);
    const vlIdx = await db.$queryRaw`SELECT indexname FROM pg_indexes WHERE schemaname = current_schema()
      AND indexname = 'ValueLedgerEvent_active_org_dedupe_uidx'`;
    assert.equal(vlIdx.length, 1);
    const corrIdx = await db.$queryRaw`SELECT indexname FROM pg_indexes WHERE schemaname = current_schema()
      AND indexname = 'DocumentInvoice_organizationId_originalInvoiceId_idx'`;
    assert.equal(corrIdx.length, 1);
    console.log('Tüm 61 migration boş PostgreSQL/PostGIS veritabanına kuruldu. Belgeler, CMR, ePOD, LD-01..06 PostGIS, GIST, ValueLedgerEvent kısmi indeks, düzeltme ve ödeme iade defteri doğrulandı.');
  });
}

async function verify() {
  applyMigration('202612080001_foundation');
  const db = new PrismaClient({ datasourceUrl: base.toString() });
  try {
    const user = randomUUID();
    const organization = randomUUID();
    const freight = randomUUID();
    await db.$transaction([
      db.$executeRaw`INSERT INTO "User" ("id","email","passwordHash","updatedAt")
        VALUES (${user}::uuid, 'legacy@sprint04.test','fixture-disabled',now())`,
      db.$executeRaw`INSERT INTO "Organization" ("id","name","updatedAt")
        VALUES (${organization}::uuid, 'Kurgusal eski şirket',now())`,
      db.$executeRaw`INSERT INTO "OrganizationMembership" ("userId","organizationId","role","updatedAt")
        VALUES (${user}::uuid,${organization}::uuid,'OWNER',now())`,
      db.$executeRaw`INSERT INTO "FreightListing" ("id","organizationId","originCity","originCountry","destinationCity",
        "destinationCountry","cargo","pickupDate","weightKg","rateAmount","currency","updatedAt")
        VALUES (${freight}::uuid,${organization}::uuid,'Berlin','DE','Lyon','FR','Kurgusal palet','2027-01-01',9000,100.20,'EUR',now())`,
    ]);
    await db.$disconnect();
    applyMigration('202612080002_account_organization');
    // The current Prisma client also knows driverId, which does not exist at these stages.
    const membershipKey = { userId_organizationId: { userId: user, organizationId: organization } };
    const readLegacyMembership = () => db.organizationMembership.findUniqueOrThrow({
      where: membershipKey,
      select: { userId: true, organizationId: true, role: true, createdAt: true, updatedAt: true },
    });
    const [person, company, member, shipment] = await Promise.all([
      db.user.findUniqueOrThrow({ where: { id: user }, select: { email: true, emailVerifiedAt: true } }),
      db.organization.findUniqueOrThrow({ where: { id: organization }, select: { name: true, legalName: true, currency: true } }),
      readLegacyMembership(),
      db.freightListing.findUniqueOrThrow({ where: { id: freight } }),
    ]);
    assert.deepEqual(person, { email: 'legacy@sprint04.test', emailVerifiedAt: null });
    assert.deepEqual(company, { name: 'Kurgusal eski şirket', legalName: null, currency: 'EUR' });
    assert.equal(member.role, 'OWNER');
    assert.equal(shipment.rateAmount.toFixed(2), '100.20');
    assert.equal(shipment.organizationId, organization);
    console.log('Sprint 03 → 04 yükseltmesi kullanıcı, şirket, üyelik ve yük kaydını korudu.');
    await db.$disconnect();
    applyMigration(...sprint05);
    const [laterUser, laterOrganization, laterMembership, laterFreight] = await Promise.all([
      db.user.findUniqueOrThrow({ where: { id: user }, select: { email: true, emailVerifiedAt: true } }),
      db.organization.findUniqueOrThrow({ where: { id: organization }, select: { name: true, legalName: true, currency: true } }),
      readLegacyMembership(),
      db.freightListing.findUniqueOrThrow({ where: { id: freight } }),
    ]);
    assert.deepEqual(laterUser, person);
    assert.deepEqual(laterOrganization, company);
    assert.deepEqual(laterMembership, member);
    assert.deepEqual(laterFreight, shipment);
    assert.equal(await db.trip.count({ where: { organizationId: organization } }), 0);
    console.log('Sprint 04 → 05 yükseltmesi kullanıcı, şirket, üyelik ve yük kaydını korudu.');
    // The current client writes array defaults for serviceLog and shiftWindow, absent in Sprint 05.
    const motor = { id: randomUUID(), plate: 'TEST 06' };
    const driver = { id: randomUUID() };
    await db.$executeRaw`INSERT INTO "Vehicle"
      ("id","organizationId","plate","plateKey","plateCountry","make","model","type","updatedAt")
      VALUES (${motor.id}::uuid,${organization}::uuid,${motor.plate},'TEST06','DE','Kurgusal','Test','RIGID',now())`;
    await db.$executeRaw`INSERT INTO "Driver"
      ("id","organizationId","firstName","lastName","licenseClass","updatedAt")
      VALUES (${driver.id}::uuid,${organization}::uuid,'Kurgusal','Test','CE',now())`;
    const tripSelect05 = { id: true, organizationId: true, freightId: true, vehicleId: true, driverId: true, reference: true, status: true, vehiclePlate: true, driverName: true };
    const legacy = await db.trip.create({ data: { organizationId: organization, freightId: freight, vehicleId: motor.id, driverId: driver.id,
      reference: 'FR-LEGACY-06', status: 'COMPLETED', snapshot: { cargo: 'Kurgusal palet', weightKg: 9000 }, warnings: [],
      vehiclePlate: motor.plate, driverName: 'Kurgusal Test', plannedPickup: new Date('2027-01-01'), plannedDelivery: new Date('2027-01-02') }, select: tripSelect05 });
    await db.$disconnect();
    applyMigration(...sprint06);
    assert.deepEqual(await db.trip.findUniqueOrThrow({ where: { id: legacy.id }, select: tripSelect05 }), legacy);
    assert.equal((await db.freightListing.findUniqueOrThrow({ where: { id: freight } })).rateAmount.toFixed(2), '100.20');
    assert.equal(await db.financialEstimate.count({ where: { organizationId: organization } }), 0);
    console.log('Sprint 05 → 06 yükseltmesi operasyon kaydını ve navlunu korudu.');
    await db.$disconnect();
    applyMigration('202612100001_vehicle_catalog');
    const vehicleColumns065 = { id: true, plate: true, catalogVariantId: true, registeredTechnical: true };
    const migrated = await db.vehicle.findUniqueOrThrow({ where: { id: motor.id }, select: vehicleColumns065 });
    assert.equal(migrated.plate, motor.plate);
    assert.equal(migrated.catalogVariantId, null);
    assert.equal(migrated.registeredTechnical, null);
    assert.deepEqual(await db.trip.findUniqueOrThrow({ where: { id: legacy.id }, select: tripSelect05 }), legacy);
    console.log('Sprint 06 → 06.5 yükseltmesi eski araç ve seferi korudu.');
    await db.$disconnect();
    applyMigration('202612100002_marketplace');
    assert.deepEqual(await db.vehicle.findUniqueOrThrow({ where: { id: motor.id }, select: vehicleColumns065 }), migrated);
    assert.equal((await db.organization.findUniqueOrThrow({ where: { id: organization } })).marketplacePilot, false);
    assert.equal(await db.marketplaceListing.count(), 0);
    assert.equal((await db.$queryRaw`SELECT indexname FROM pg_indexes WHERE schemaname = current_schema()
      AND indexname = 'TransportBooking_open_listing_key'`).length, 1);
    console.log('Sprint 06.5 → 07 yükseltmesi filo kaydını korudu ve pilot erişimi kapalı başlattı.');
    await db.$disconnect();
    applyMigration('202612110001_smart_matching');
    const readLegacyVehicle = () => db.vehicle.findUniqueOrThrow({
      where: { id: motor.id }, omit: { serviceLog: true },
    });
    const vehicleAfter08 = await readLegacyVehicle();
    assert.equal(vehicleAfter08.plate, motor.plate);
    assert.equal(vehicleAfter08.lastKnownCity, null);
    assert.equal(vehicleAfter08.lastKnownCountry, null);
    assert.equal(await db.matchingRequest.count(), 0);
    assert.equal(await db.matchingSnapshot.count(), 0);
    console.log('Sprint 07 → 08 yükseltmesi araç, sefer ve pazaryeri kayıtlarını korudu.');
    await db.$disconnect();
    applyMigration('202612120001_truck_routing_toll_engine');
    assert.deepEqual(await readLegacyVehicle(), vehicleAfter08);
    assert.deepEqual(await db.trip.findUniqueOrThrow({ where: { id: legacy.id }, select: tripSelect05 }), legacy);
    assert.equal(await db.routeSnapshot.count(), 0);
    assert.equal(await db.tollChargeEvent.count(), 0);
    console.log('Sprint 08 → 09 yükseltmesi araç, sefer, finans ve eşleştirme kayıtlarını korudu.');
    await db.$disconnect();
    applyMigration('202612130001_time_aware_environmental_routing');
    assert.equal(await db.routeSnapshot.count(), 0);
    await db.$disconnect();
    applyMigration('202612140001_digital_documents_cmr_trust');
    assert.deepEqual(await readLegacyVehicle(), vehicleAfter08);
    assert.deepEqual(await db.trip.findUniqueOrThrow({ where: { id: legacy.id }, select: tripSelect05 }), legacy);
    assert.equal(await db.document.count(), 0);
    assert.equal(await db.documentRequirementRule.count({ where: { organizationId: null } }), 10);
    const partialDocIndexes = await db.$queryRaw`SELECT indexname FROM pg_indexes WHERE schemaname = current_schema()
      AND indexname IN ('EpodRecord_active_stop_key', 'DocumentInvoice_active_issuer_num_key', 'DocumentInvoice_active_content_hash_key')`;
    assert.equal(partialDocIndexes.length, 3);
    console.log('Sprint 09.5 → 10 yükseltmesi araç, sefer ve rota kayıtlarını korudu; baseline gereksinim kuralları ve kısmi indeksler doğrulandı.');
    await db.$disconnect();
    applyMigration('202612150001_pilot_readiness_calibration','202612160001_consolidation','202612160002_tracking_scope','202612160003_billing');
    assert.deepEqual(await db.trip.findUniqueOrThrow({where:{id:legacy.id},select:tripSelect05}),legacy);
    assert.equal(await db.sharedPlan.count(),0);
    console.log('Sprint 11.5 upgrade preserved legacy trip and did not fabricate assignments.');
    const catalog = await db.billingCatalog.findFirstOrThrow({ orderBy: { version: 'desc' } });
    await db.$disconnect();
    applyMigration('202612160003_driver_role');
    assert.deepEqual(await db.billingCatalog.findUniqueOrThrow({ where: { version: catalog.version } }), catalog);
    assert.deepEqual(await db.organizationMembership.findUniqueOrThrow({ where: membershipKey }),
      { ...member, driverId: null });
    console.log('Driver upgrade preserved the owner membership without assigning a driver.');
    await db.$disconnect();
    applyMigration('202612170001_admin_security', '202612170002_policies', '202612170003_verification',
      '202612170004_trust_requests');
    assert.deepEqual(await db.organizationMembership.findUniqueOrThrow({ where: membershipKey }),
      { ...member, driverId: null });
    assert.equal(await db.trustPolicyEvent.count(), 0);
    assert.equal(await db.verificationReview.count(), 0);
    assert.equal(await db.securityFactor.count(), 0);
    assert.equal(await db.trustRequest.count(), 0);
    console.log('Trust upgrade preserved membership and created no acceptance or verification history.');
  } finally { await db.$disconnect(); }

  // LD-FIX-02: Verify full Sprint 03 -> LD-05/06 (all 32 migrations) upgrade on an isolated PostGIS database
  // without altering any applied migration checksums.
  await withIsolatedDatabase('freightos_upgrade', async (url, upgDb) => {
    const upgScratch = mkdtempSync(join(tmpdir(), 'freightos-ld-upgrade-'));
    mkdirSync(join(upgScratch, 'migrations'));
    cpSync(join(source, 'schema.prisma'), join(upgScratch, 'schema.prisma'));
    cpSync(join(source, 'migrations', 'migration_lock.toml'), join(upgScratch, 'migrations', 'migration_lock.toml'));
    const preLd = [
      '202612080001_foundation', '202612080002_account_organization',
      ...sprint05, ...sprint06,
      '202612100001_vehicle_catalog', '202612100002_marketplace',
      '202612110001_smart_matching', '202612120001_truck_routing_toll_engine',
      '202612130001_time_aware_environmental_routing', '202612140001_digital_documents_cmr_trust',
      '202612150001_pilot_readiness_calibration', '202612160001_consolidation',
      '202612160002_tracking_scope', '202612160003_billing', '202612160003_driver_role',
      '202612170001_admin_security', '202612170002_policies', '202612170003_verification',
      '202612170004_trust_requests', '202612180001_unit_economics_metering',
      '202612180002_shipper_free_limit_2', '202612200001_pr05_driver_portal_portability',
      '202612200002_pr06_receivables_compliance', '202612200003_pilot_feedback',
      '202612200004_sms_dispatch_sent_status',
    ];
    for (const m of preLd) cpSync(join(source, 'migrations', m), join(upgScratch, 'migrations', m), { recursive: true });
    deploy(url, join(upgScratch, 'schema.prisma'));
    const orgId = randomUUID();
    const userId = randomUUID();
    await upgDb.user.create({ data: { id: userId, email: 'hist@ldfix02.test', passwordHash: 'disabled' } });
    await upgDb.organization.create({ data: { id: orgId, name: 'Tarihsel Kargo AŞ', currency: 'TRY' } });
    await upgDb.organizationMembership.create({ data: { userId, organizationId: orgId, role: 'OWNER' } });
    // Now deploy LD-01..06 migrations on top of existing historical data!
    for (const m of ['202612200005_live_data_foundation', '202612200006_national_toll_fuel_intelligence', '202612200007_traffic_weather_dynamic_cpie']) {
      cpSync(join(source, 'migrations', m), join(upgScratch, 'migrations', m), { recursive: true });
    }
    deploy(url, join(upgScratch, 'schema.prisma'));
    const keptOrg = await upgDb.organization.findUniqueOrThrow({ where: { id: orgId } });
    assert.equal(keptOrg.name, 'Tarihsel Kargo AŞ');
    assert.equal(await upgDb.tollAssetLocation.count(), 0);
    assert.equal(await upgDb.trafficObservationRecord.count(), 0);
    console.log('PR-06 -> LD-01..06 tam PostGIS yükseltmesi tarihsel veriyi korudu.');
  });

  // Verify 35th -> 36th migration upgrade preserves historical DocumentInvoice.paidAmount without fabricating payment dates.
  await withIsolatedDatabase('freightos_fic_upgrade', async (url, ficDb) => {
    const ficScratch = mkdtempSync(join(tmpdir(), 'freightos-fic-upgrade-'));
    mkdirSync(join(ficScratch, 'migrations'));
    cpSync(join(source, 'schema.prisma'), join(ficScratch, 'schema.prisma'));
    cpSync(join(source, 'migrations', 'migration_lock.toml'), join(ficScratch, 'migrations', 'migration_lock.toml'));
    const upTo35 = [
      '202612080001_foundation', '202612080002_account_organization',
      ...sprint05, ...sprint06,
      '202612100001_vehicle_catalog', '202612100002_marketplace',
      '202612110001_smart_matching', '202612120001_truck_routing_toll_engine',
      '202612130001_time_aware_environmental_routing', '202612140001_digital_documents_cmr_trust',
      '202612150001_pilot_readiness_calibration', '202612160001_consolidation',
      '202612160002_tracking_scope', '202612160003_billing', '202612160003_driver_role',
      '202612170001_admin_security', '202612170002_policies', '202612170003_verification',
      '202612170004_trust_requests', '202612180001_unit_economics_metering',
      '202612180002_shipper_free_limit_2', '202612200001_pr05_driver_portal_portability',
      '202612200002_pr06_receivables_compliance', '202612200003_pilot_feedback',
      '202612200004_sms_dispatch_sent_status', '202612200005_live_data_foundation',
      '202612200006_national_toll_fuel_intelligence', '202612200007_traffic_weather_dynamic_cpie',
      '202612260001_finance_intelligence_center',
    ];
    for (const m of upTo35) cpSync(join(source, 'migrations', m), join(ficScratch, 'migrations', m), { recursive: true });
    deploy(url, join(ficScratch, 'schema.prisma'));

    const orgId = randomUUID();
    const userId = randomUUID();
    const docId = randomUUID();
    const invId = randomUUID();
    await ficDb.user.create({ data: { id: userId, email: 'hist@fic36.test', passwordHash: 'disabled' } });
    await ficDb.organization.create({ data: { id: orgId, name: 'Tarihsel Filo FIC', currency: 'EUR' } });
    await ficDb.organizationMembership.create({ data: { userId, organizationId: orgId, role: 'OWNER' } });
    await ficDb.$executeRaw`
      INSERT INTO "Document" ("id","organizationId","category","title","status","createdById","updatedAt")
      VALUES (${docId}::uuid, ${orgId}::uuid, 'INVOICE', 'Tarihsel Fatura', 'ACTIVE', ${userId}::uuid, now())
    `;
    await ficDb.$executeRaw`
      INSERT INTO "DocumentInvoice" (
        "id","organizationId","documentId","status","direction","paymentStatus","taxBasis",
        "issuerName","issuerNormalized","invoiceNumber","invoiceNumberNormalized",
        "invoiceDate","dueDate","currency","netAmount","taxAmount","grossAmount","paidAmount",
        "contentHash","createdById","updatedAt"
      ) VALUES (
        ${invId}::uuid, ${orgId}::uuid, ${docId}::uuid, 'ACTIVE', 'PAYABLE', 'PARTIALLY_PAID', 'NET',
        'Tedarikçi A.Ş.', 'TEDARIKCIAS', 'HIST-001', 'HIST001',
        '2026-12-01', '2026-12-30', 'EUR', 1000.00, 200.00, 1200.00, 450.00,
        ${'a'.repeat(64)}, ${userId}::uuid, now()
      )
    `;

    // Apply 36th migration (202612260002_invoice_payments_ledger)
    cpSync(join(source, 'migrations', '202612260002_invoice_payments_ledger'), join(ficScratch, 'migrations', '202612260002_invoice_payments_ledger'), { recursive: true });
    deploy(url, join(ficScratch, 'schema.prisma'));

    const preserved = await ficDb.documentInvoice.findUniqueOrThrow({
      where: { id: invId },
      select: { paidAmount: true, paymentStatus: true },
    });
    assert.equal(preserved.paidAmount.toFixed(2), '450.00');
    assert.equal(preserved.paymentStatus, 'PARTIALLY_PAID');
    assert.equal(await ficDb.documentInvoicePayment.count({ where: { invoiceId: invId } }), 0);
    console.log('35. -> 36. migration yükseltmesi tarihsel fatura paidAmount değerini korudu ve sahte ödeme tarihi üretmedi.');
  });

  // Verify the actual 49-migration main branch before applying the security stack.
  await withIsolatedDatabase('freightos_sec95', async (url, db) => {
    const security = new Set(['202612210001_identity_limits', '202612260001_finance_integrity',
      '202612260002_export_scope', '202612270001_market_evidence', '202612270002_location_cursor']);
    const lastBaselineMigration = '202612310004_payment_refunds_and_legacy_source';
    const stage = mkdtempSync(join(tmpdir(), 'freightos-sec95-'));
    mkdirSync(join(stage, 'migrations'));
    cpSync(join(source, 'schema.prisma'), join(stage, 'schema.prisma'));
    for (const name of require('node:fs').readdirSync(join(source, 'migrations'))) {
      if (name !== 'migration_lock.toml' && (name > lastBaselineMigration || security.has(name))) continue;
      cpSync(join(source, 'migrations', name), join(stage, 'migrations', name), { recursive: true });
    }
    deploy(url, join(stage, 'schema.prisma'));
    const count = async () => (await db.$queryRaw`SELECT count(*)::int AS n FROM "_prisma_migrations"
      WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`)[0].n;
    assert.equal(await count(), 49);
    const id = randomUUID();
    await db.organization.create({ data: { id, name: 'Synthetic SEC95', currency: 'EUR' } });
    deploy(url, join(source, 'schema.prisma'));
    const totalMigrations = require('node:fs').readdirSync(join(source, 'migrations'), { withFileTypes: true }).filter(d => d.isDirectory()).length;
    assert.equal(await count(), totalMigrations);
    assert.equal((await db.organization.findUniqueOrThrow({ where: { id } })).currency, 'EUR');
    console.log(`SEC-09.5 main 49 -> integrated ${totalMigrations} migrations passed`);
  });
  // Preserve the historical pre-finance upgrade scenario.
  await withIsolatedDatabase('freightos_main_to_fic', async (url, mDb) => {
    const { readdirSync } = require('node:fs');
    const mScratch = mkdtempSync(join(tmpdir(), 'freightos-main-fic-'));
    mkdirSync(join(mScratch, 'migrations'));
    cpSync(join(source, 'schema.prisma'), join(mScratch, 'schema.prisma'));
    cpSync(join(source, 'migrations', 'migration_lock.toml'), join(mScratch, 'migrations', 'migration_lock.toml'));
    const financeMigrations = new Set([
      '202612260001_finance_intelligence_center',
      '202612260002_invoice_payments_ledger',
      '202612260003_invitation_role_accountant',
      '202612310002_value_ledger_active_unique',
      '202612310003_trusted_baseline_and_corrections',
      '202612310004_payment_refunds_and_legacy_source',
    ]);
    const allDirs = readdirSync(join(source, 'migrations'), { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name).sort();
    for (const m of allDirs.filter(name => !financeMigrations.has(name))) {
      cpSync(join(source, 'migrations', m), join(mScratch, 'migrations', m), { recursive: true });
    }
    deploy(url, join(mScratch, 'schema.prisma'));
    const orgId = randomUUID();
    const userId = randomUUID();
    await mDb.user.create({ data: { id: userId, email: 'hist@main43.test', passwordHash: 'disabled' } });
    await mDb.organization.create({ data: { id: orgId, name: 'Main43 Historical Org', currency: 'EUR' } });
    await mDb.organizationMembership.create({ data: { userId, organizationId: orgId, role: 'OWNER' } });

    // Apply all 6 Finance Intelligence Center migrations on top of main's 43 migrations!
    for (const m of financeMigrations) {
      cpSync(join(source, 'migrations', m), join(mScratch, 'migrations', m), { recursive: true });
    }
    deploy(url, join(mScratch, 'schema.prisma'));
    assert.equal((await mDb.organization.findUniqueOrThrow({ where: { id: orgId } })).name, 'Main43 Historical Org');
    assert.equal(await mDb.documentInvoicePayment.count(), 0);
    assert.equal(await mDb.documentInvoicePaymentRefund.count(), 0);
    assert.equal(await mDb.valueLedgerEvent.count(), 0);
    const vlIdx = await mDb.$queryRaw`SELECT indexname FROM pg_indexes WHERE schemaname = current_schema()
      AND indexname = 'ValueLedgerEvent_active_org_dedupe_uidx'`;
    assert.equal(vlIdx.length, 1);
    const corrIdx = await mDb.$queryRaw`SELECT indexname FROM pg_indexes WHERE schemaname = current_schema()
      AND indexname = 'DocumentInvoice_organizationId_originalInvoiceId_idx'`;
    assert.equal(corrIdx.length, 1);
    const rfIdx = await mDb.$queryRaw`SELECT indexname FROM pg_indexes WHERE schemaname = current_schema()
      AND indexname = 'DocumentInvoicePaymentRefund_organizationId_requestKey_key'`;
    assert.equal(rfIdx.length, 1);
    console.log('Pre-finance with security -> Finance Intelligence Center yükseltmesi başarılı.');
  });
}

verify().then(cleanInstall).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
