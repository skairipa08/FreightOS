#!/usr/bin/env node
'use strict';

const { execFileSync } = require('node:child_process');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const baseUrl = process.env.TEST_DATABASE_URL;

if (!baseUrl) {
  console.error('ERROR: TEST_DATABASE_URL is required (load root .env with --env-file=.env).');
  process.exit(1);
}

let parsed;
try {
  parsed = new URL(baseUrl);
} catch {
  console.error('ERROR: TEST_DATABASE_URL is not a valid URL.');
  process.exit(1);
}

const dbName = parsed.pathname.replace(/^\//, '');
const isSafeTestDb = dbName.includes('_test') || dbName.includes('test') || process.env.ISOLATED_TEST_DB_OK === 'true';
if (!isSafeTestDb) {
  console.error(`ERROR: Refusing to run against non-test database "${dbName}".`);
  console.error('Use a dedicated test database containing "test" in its name.');
  process.exit(1);
}

const { PrismaClient } = require(path.join(root, 'apps', 'api', 'node_modules', '@prisma', 'client'));

(async () => {
  const schemaName = 'audit_iso_' + Date.now().toString(36) + '_' + Math.floor(Math.random() * 1000).toString(36);
  const prisma = new PrismaClient({ datasources: { db: { url: baseUrl } } });
  let created = false;
  try {
    await prisma.$executeRawUnsafe(`CREATE SCHEMA "${schemaName}"`);
    created = true;
    const isoUrl = new URL(baseUrl);
    isoUrl.searchParams.set('schema', schemaName);
    console.log(`Isolated schema created: ${schemaName} (target db: ${dbName})`);

    execFileSync('pnpm', ['test:integration'], {
      cwd: root,
      env: { ...process.env, TEST_DATABASE_URL: isoUrl.toString() },
      stdio: 'inherit',
      shell: true,
    });
    console.log('ISOLATED_INTEGRATION_STATUS=PASSED');
  } finally {
    if (created) {
      try {
        await prisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
        console.log(`Isolated schema dropped: ${schemaName}`);
      } catch (cleanupError) {
        console.error('WARN: Failed to drop temporary schema:', cleanupError.message);
      }
    }
    await prisma.$disconnect();
  }
})().catch(error => {
  console.error('Isolated integration failed:', error.code || error.message);
  process.exit(1);
});
