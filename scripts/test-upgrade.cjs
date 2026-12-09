const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { cpSync, mkdirSync, mkdtempSync, readdirSync } = require('node:fs');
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

const schema = 'sprint05_upgrade_' + randomUUID().replaceAll('-', '');
base.searchParams.set('schema', schema);
const scratch = mkdtempSync(join(tmpdir(), 'freightos-upgrade-'));
mkdirSync(join(scratch, 'migrations'));
cpSync(join(source, 'schema.prisma'), join(scratch, 'schema.prisma'));
cpSync(join(source, 'migrations', 'migration_lock.toml'), join(scratch, 'migrations', 'migration_lock.toml'));

const sprint05 = readdirSync(join(source, 'migrations'), { withFileTypes: true })
  .filter(entry => entry.isDirectory() && entry.name.startsWith('20261209')).map(entry => entry.name).sort();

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
  url.searchParams.set('schema', 'sprint05_clean_' + randomUUID().replaceAll('-', ''));
  deploy(url, join(source, 'schema.prisma'));
  const db = new PrismaClient({ datasourceUrl: url.toString() });
  try {
    assert.deepEqual(await Promise.all([db.user.count(), db.vehicle.count(), db.driver.count(), db.trip.count()]), [0, 0, 0, 0]);
    const indexes = await db.$queryRaw`SELECT indexname FROM pg_indexes WHERE schemaname = current_schema() AND tablename = 'Trip'`;
    const names = indexes.map(index => index.indexname);
    for (const expected of ['Trip_open_freight_key', 'Trip_running_motor_key', 'Trip_running_trailer_key', 'Trip_running_driver_key']) {
      assert.ok(names.includes(expected), expected);
    }
    console.log('Sprint 05 zinciri boş PostgreSQL şemasına kuruldu ve sefer kısıtları doğrulandı.');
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
    const [person, company, member, shipment] = await Promise.all([
      db.user.findUniqueOrThrow({ where: { id: user }, select: { email: true, emailVerifiedAt: true } }),
      db.organization.findUniqueOrThrow({ where: { id: organization }, select: { name: true, legalName: true, currency: true } }),
      db.organizationMembership.findUniqueOrThrow({ where: { userId_organizationId: { userId: user, organizationId: organization } } }),
      db.freightListing.findUniqueOrThrow({ where: { id: freight } }),
    ]);
    assert.deepEqual(person, { email: 'legacy@sprint04.test', emailVerifiedAt: null });
    assert.deepEqual(company, { name: 'Kurgusal eski şirket', legalName: null, currency: 'EUR' });
    assert.equal(member.role, 'OWNER');
    assert.equal(shipment.rateAmount.toFixed(2), '100.20');
    assert.equal(shipment.organizationId, organization);
    console.log('Sprint 03 → 04 yükseltmesi kullanıcı, şirket, üyelik ve yük kaydını korudu.');
    await db.$disconnect();
    assert.equal(sprint05.length, 4);
    applyMigration(...sprint05);
    const [laterUser, laterOrganization, laterMembership, laterFreight] = await Promise.all([
      db.user.findUniqueOrThrow({ where: { id: user }, select: { email: true, emailVerifiedAt: true } }),
      db.organization.findUniqueOrThrow({ where: { id: organization }, select: { name: true, legalName: true, currency: true } }),
      db.organizationMembership.findUniqueOrThrow({ where: { userId_organizationId: { userId: user, organizationId: organization } } }),
      db.freightListing.findUniqueOrThrow({ where: { id: freight } }),
    ]);
    assert.deepEqual(laterUser, person);
    assert.deepEqual(laterOrganization, company);
    assert.deepEqual(laterMembership, member);
    assert.deepEqual(laterFreight, shipment);
    assert.equal(await db.trip.count({ where: { organizationId: organization } }), 0);
    console.log('Sprint 04 → 05 yükseltmesi kullanıcı, şirket, üyelik ve yük kaydını korudu.');
  } finally { await db.$disconnect(); }
}

verify().then(cleanInstall).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
