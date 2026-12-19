#!/usr/bin/env node
'use strict';

const { execFileSync } = require('node:child_process');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const baseUrl = process.env.TEST_DATABASE_URL;
const ALLOWED_LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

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

if (!ALLOWED_LOCAL_HOSTS.has(parsed.hostname)) {
  console.error(`ERROR: Refusing non-local host "${parsed.hostname}". Only loopback local hosts are allowed.`);
  process.exit(1);
}

const dbName = parsed.pathname.replace(/^\//, '');
if (!/_test$/i.test(dbName)) {
  console.error(`ERROR: Refusing database "${dbName}". Database name must explicitly end with "_test".`);
  process.exit(1);
}

const { PrismaClient } = require(path.join(root, 'apps', 'api', 'node_modules', '@prisma', 'client'));

(async () => {
  const schemaName = 'audit_iso_' + Date.now().toString(36) + '_' + Math.floor(Math.random() * 1000).toString(36);
  const prisma = new PrismaClient({ datasources: { db: { url: baseUrl } } });
  let created = false;
  let cleanupFailed = false;
  try {
    await prisma.$executeRawUnsafe(`CREATE SCHEMA "${schemaName}"`);
    created = true;
    const isoUrl = new URL(baseUrl);
    isoUrl.searchParams.set('schema', schemaName);

    const checkClient = new PrismaClient({ datasources: { db: { url: isoUrl.toString() } } });
    try {
      const [{ active_schema }] = await checkClient.$queryRawUnsafe('SELECT current_schema() AS active_schema');
      if (active_schema !== schemaName) {
        throw new Error(`Schema isolation check failed: expected "${schemaName}", got "${active_schema}".`);
      }
      console.log(`Isolated schema verified: ${active_schema} (local db: ${dbName})`);
    } finally {
      await checkClient.$disconnect();
    }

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
        cleanupFailed = true;
        console.error('ERROR: Failed to drop temporary schema:', cleanupError.message);
      }
    }
    await prisma.$disconnect();
    if (cleanupFailed) process.exit(1);
  }
})().catch(error => {
  console.error('Isolated integration failed:', error.code || error.message);
  process.exit(1);
});
