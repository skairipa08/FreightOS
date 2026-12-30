// Disposable Windows pilot only. Never open the shared developer cluster.
const fs = require('node:fs');
const { join, resolve } = require('node:path');
const { randomBytes, randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { parseEnv } = require('node:util');
const assert = require('node:assert/strict');
const { PrismaClient } = require('../apps/api/node_modules/@prisma/client');

const root = resolve(__dirname, '..');
const bin = join(process.env.LOCALAPPDATA, 'FreightOS/PostgreSQL17/native/bin');
const home = join(root, '.data/pilot');
const envFile = join(root, '.env');
const secret = () => randomBytes(32).toString('hex');
const databases = [
  ['DATABASE_URL', 'freightos', 55431],
  ['TEST_DATABASE_URL', 'freightos_test', 55432],
];

function run(tool, args) {
  const result = spawnSync(join(bin, tool + '.exe'), args, { stdio: 'ignore', windowsHide: true, timeout: 60000 });
  if (result.status !== 0 && !(args.includes('status') && result.status === 3))
    throw Error(tool + ' failed. Check native PostgreSQL 17 and pilot logs.');
  return result.status;
}

function running(data) {
  return run('pg_ctl', ['-D', data, 'status']) === 0;
}

function start(data, port) {
  if (!running(data))
    run('pg_ctl', ['-D', data, '-l', data + '.log', '-o', '-h 127.0.0.1 -p ' + port, '-w', 'start']);
  const pid = fs.readFileSync(join(data, 'postmaster.pid'), 'utf8').split(/\r?\n/);
  assert.ok(pid[3] === String(port) && pid[5] === '127.0.0.1');
}

function stop(data) {
  if (running(data)) run('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop']);
}

async function provision(data, name, port, password, initialized) {
  const admin = secret();
  const pw = join(home, randomUUID());
  fs.writeFileSync(pw, admin + '\n', { flag: 'wx', mode: 0o600 });
  try {
    run('initdb', ['-D', data, '-U', 'pilot_admin', '-A', 'scram-sha-256',
      '--pwfile=' + pw, '-E', 'UTF8', '--locale=C']);
  } finally {
    fs.unlinkSync(pw);
  }
  initialized.push(data);
  start(data, port);
  const client = new PrismaClient({ datasourceUrl: 'postgresql://pilot_admin:' + admin + '@127.0.0.1:' + port + '/postgres' });
  try {
    // Fixed role/database identifiers and generated hex only.
    await client.$executeRawUnsafe("CREATE ROLE " + name + " LOGIN PASSWORD '" + password + "'");
    await client.$executeRawUnsafe('CREATE DATABASE ' + name + ' OWNER ' + name);
  } finally {
    await client.$disconnect();
  }
  // LD-03/04 requires geometry. Keep extension creation separate from application grants.
  const spatial = new PrismaClient({ datasourceUrl: 'postgresql://pilot_admin:' + admin + '@127.0.0.1:' + port + '/' + name });
  try {
    await spatial.$executeRaw`CREATE EXTENSION postgis`;
  } finally {
    await spatial.$disconnect();
  }
}

async function snapshot(url) {
  const db = new PrismaClient({ datasourceUrl: url });
  try {
    const migrations = await db.$queryRawUnsafe('SELECT migration_name, checksum FROM "_prisma_migrations" WHERE finished_at IS NOT NULL ORDER BY migration_name');
    const users = await db.user.findMany({ where: { email: { endsWith: '.example.test' } },
      select: { id: true, email: true, memberships: {
        select: { organizationId: true, role: true, driverId: true }, orderBy: { organizationId: 'asc' },
      } }, orderBy: { id: 'asc' } });
    // Integration runs add other synthetic identities. Compare every row and require each seed.
    const seeds = ['driver', 'owner', 'admin', 'dispatch', 'accountant', 'viewer'].map(role => role + '@north.example.test');
    seeds.push('owner@south.example.test');
    for (const email of seeds) assert.equal(users.filter(user => user.email === email).length, 1);
    const expected = fs.readdirSync(join(root, 'apps/api/prisma/migrations'), { withFileTypes: true })
      .filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
    assert.deepEqual(migrations.map(row => row.migration_name).sort(), expected);
    const ledger = {};
    for (const name of ['documentInvoice', 'documentInvoicePayment', 'documentInvoicePaymentRefund', 'receivableInvoice', 'receivablePayment']) {
      const digest = require('node:crypto').createHash('sha256');
      let cursor;
      do {
        const rows = await db[name].findMany({
          orderBy: { id: 'asc' }, take: 250, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        });
        for (const row of rows) digest.update(JSON.stringify(row));
        cursor = rows.length === 250 ? rows.at(-1).id : undefined;
      } while (cursor);
      ledger[name] = digest.digest('hex');
    }
    return { ledger, migrations, users, plans: await db.billingCatalog.count(), memberships: await db.organizationMembership.count() };
  } finally {
    await db.$disconnect();
  }
}

async function drill(data, url, port) {
  const before = await snapshot(url);
  const backup = join(home, 'backup-' + randomUUID());
  const restored = backup + '-restore';
  stop(data);
  try {
    assert.ok(!fs.existsSync(join(data, 'postmaster.pid')));
    fs.cpSync(data, backup, { recursive: true, force: false, errorOnExist: true });
  } finally {
    start(data, port);
  }
  fs.cpSync(backup, restored, { recursive: true, force: false, errorOnExist: true });
  start(restored, 55434);
  try {
    assert.deepEqual(await snapshot(url.replace(':' + port + '/', ':55434/')), before);
    console.log('PASS restored test migrations, seed IDs, membership and catalog counts', backup);
  } finally {
    stop(restored);
  }
}

async function main(action) {
  assert.ok(['setup', 'start', 'stop', 'drill'].includes(action));
  if (action === 'setup') {
    assert.ok(!fs.existsSync(envFile) && (!fs.existsSync(home) || !fs.readdirSync(home).length), 'Use a fresh checkout. Existing files preserved.');
    if (!fs.existsSync(resolve(bin, '../share/extension/postgis.control'))) {
      throw new Error('Install PostGIS for the native PostgreSQL 17 pilot before setup.');
    }
    fs.mkdirSync(home, { recursive: true });
    const privateRoot = join(process.env.LOCALAPPDATA, 'FreightOS', randomUUID());
    const lines = ['FREIGHTOS_LOCAL_PILOT=1', 'SECURITY_MFA_KEY=' + secret(), 'DEV_SEED_PASSWORD=' + secret(),
      'LOCAL_MAILBOX="' + join(privateRoot, 'mailbox') + '"', 'DOCUMENT_STORAGE_ROOT="' + join(privateRoot, 'documents') + '"'];
    const ports = [process.env.FREIGHTOS_PILOT_DB_PORT, process.env.FREIGHTOS_PILOT_TEST_DB_PORT]
      .map((value, index) => Number(value ?? databases[index][2]));
    assert.ok(ports.every(port => Number.isInteger(port) && port >= 49152 && port <= 65535 && port !== 55434)
      && ports[0] !== ports[1], 'Choose two distinct local pilot ports, excluding restore port 55434.');
    const initialized = [];
    try {
      for (const [index, [key, name]] of databases.entries()) {
        const port = ports[index];
        const password = secret();
        await provision(join(home, name), name, port, password, initialized);
        lines.push(key + '=postgresql://' + name + ':' + password + '@127.0.0.1:' + port + '/' + name);
      }
      fs.writeFileSync(envFile, lines.join('\n') + '\n', { flag: 'wx', mode: 0o600 });
    } catch (error) {
      for (const data of initialized.reverse()) {
        try { stop(data); } catch { console.error('Check pilot cluster shutdown manually', data); }
      }
      console.error('Pilot setup failed. Data preserved. Retry in a fresh checkout.');
      throw error;
    }
    return;
  }
  const env = parseEnv(fs.readFileSync(envFile, 'utf8'));
  assert.ok(env.FREIGHTOS_LOCAL_PILOT === '1');
  for (const [key, name] of databases) {
    const data = join(home, name);
    const url = env[key];
    const port = Number(new URL(url).port);
    assert.ok(Number.isInteger(port) && port >= 49152 && port <= 65535 && port !== 55434);
    assert.ok(new RegExp('^postgresql://' + name + ':[a-f0-9]{64}@127\\.0\\.0\\.1:' + port + '/' + name + '$').test(url));
    assert.ok(!process.env[key] || process.env[key] === url, 'Conflicting database environment');
    if (action === 'stop') stop(data);
    if (action === 'start') start(data, port);
    if (action === 'drill' && name === 'freightos_test') await drill(data, url, port);
  }
}

main(process.argv[2]).catch(error => {
  console.error(error.name === 'Error' ? error.message : error.name, error.code, error.stack?.split('\n').find(line => line.includes('at ') && line.includes('pilot-db.cjs')));
  process.exitCode = 1;
});
