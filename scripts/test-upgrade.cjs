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

async function cleanInstall() {
  const url = new URL(base);
  url.searchParams.set('schema', 'sprint06_clean_' + randomUUID().replaceAll('-', ''));
  deploy(url, join(source, 'schema.prisma'));
  const db = new PrismaClient({ datasourceUrl: url.toString() });
  try {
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
    console.log('Sprint 10 zinciri boş PostgreSQL şemasına kuruldu. Dijital belgeler, CMR, ePOD, gereksinim kuralları ve fatura mutabakatı doğrulandı.');
  } finally { await db.$disconnect(); }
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
    const motor = await db.vehicle.create({ data: { organizationId: organization, plate: 'TEST 06',
      plateKey: 'TEST06', plateCountry: 'DE', make: 'Kurgusal', model: 'Test', type: 'RIGID' }, select: { id: true, plate: true } });
    const driver = await db.driver.create({ data: { organizationId: organization, firstName: 'Kurgusal', lastName: 'Test', licenseClass: 'CE' } });
    const legacy = await db.trip.create({ data: { organizationId: organization, freightId: freight, vehicleId: motor.id, driverId: driver.id,
      reference: 'FR-LEGACY-06', status: 'COMPLETED', snapshot: { cargo: 'Kurgusal palet', weightKg: 9000 }, warnings: [],
      vehiclePlate: motor.plate, driverName: 'Kurgusal Test', plannedPickup: new Date('2027-01-01'), plannedDelivery: new Date('2027-01-02') } });
    await db.$disconnect();
    applyMigration(...sprint06);
    assert.deepEqual(await db.trip.findUniqueOrThrow({ where: { id: legacy.id } }), legacy);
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
    assert.deepEqual(await db.trip.findUniqueOrThrow({ where: { id: legacy.id } }), legacy);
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
    const vehicleAfter08 = await db.vehicle.findUniqueOrThrow({ where: { id: motor.id } });
    assert.equal(vehicleAfter08.plate, motor.plate);
    assert.equal(vehicleAfter08.lastKnownCity, null);
    assert.equal(vehicleAfter08.lastKnownCountry, null);
    assert.equal(await db.matchingRequest.count(), 0);
    assert.equal(await db.matchingSnapshot.count(), 0);
    console.log('Sprint 07 → 08 yükseltmesi araç, sefer ve pazaryeri kayıtlarını korudu.');
    await db.$disconnect();
    applyMigration('202612120001_truck_routing_toll_engine');
    assert.deepEqual(await db.vehicle.findUniqueOrThrow({ where: { id: motor.id } }), vehicleAfter08);
    assert.deepEqual(await db.trip.findUniqueOrThrow({ where: { id: legacy.id } }), legacy);
    assert.equal(await db.routeSnapshot.count(), 0);
    assert.equal(await db.tollChargeEvent.count(), 0);
    console.log('Sprint 08 → 09 yükseltmesi araç, sefer, finans ve eşleştirme kayıtlarını korudu.');
    await db.$disconnect();
    applyMigration('202612130001_time_aware_environmental_routing');
    assert.equal(await db.routeSnapshot.count(), 0);
    await db.$disconnect();
    applyMigration('202612140001_digital_documents_cmr_trust');
    assert.deepEqual(await db.vehicle.findUniqueOrThrow({ where: { id: motor.id } }), vehicleAfter08);
    assert.deepEqual(await db.trip.findUniqueOrThrow({ where: { id: legacy.id } }), legacy);
    assert.equal(await db.document.count(), 0);
    assert.equal(await db.documentRequirementRule.count({ where: { organizationId: null } }), 10);
    const partialDocIndexes = await db.$queryRaw`SELECT indexname FROM pg_indexes WHERE schemaname = current_schema()
      AND indexname IN ('EpodRecord_active_stop_key', 'DocumentInvoice_active_issuer_num_key', 'DocumentInvoice_active_content_hash_key')`;
    assert.equal(partialDocIndexes.length, 3);
    console.log('Sprint 09.5 → 10 yükseltmesi araç, sefer ve rota kayıtlarını korudu; baseline gereksinim kuralları ve kısmi indeksler doğrulandı.');
    await db.$disconnect();
    applyMigration('202612150001_pilot_readiness_calibration','202612160001_consolidation','202612160002_tracking_scope','202612160003_billing');
    assert.deepEqual(await db.trip.findUniqueOrThrow({where:{id:legacy.id}}),legacy);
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
}

verify().then(cleanInstall).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
