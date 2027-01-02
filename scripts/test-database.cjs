const { spawnSync } = require('node:child_process');
const { resolve } = require('node:path');
const { mkdtempSync } = require('node:fs');
const { tmpdir } = require('node:os');

function testEnv() {
  const database = new URL(process.env.TEST_DATABASE_URL ?? '');
  const development = process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL) : undefined;
  if (!['postgres:', 'postgresql:'].includes(database.protocol)
    || !['localhost', '127.0.0.1', '[::1]'].includes(database.hostname)
    || database.pathname !== '/freightos_test'
    || development?.pathname === '/freightos_test') {
    throw new Error('TEST_DATABASE_URL yalnızca ayrı, yerel freightos_test veritabanına bağlanmalıdır.');
  }
  return {
    ...process.env, DATABASE_URL: database.toString(), NODE_ENV: 'test',
    LOCAL_MAILBOX: mkdtempSync(resolve(tmpdir(), 'freightos-test-mailbox-')),
    DOCUMENT_STORAGE_ROOT: mkdtempSync(resolve(tmpdir(), 'freightos-test-docs-')),
  };
}

function run(cwd, args, env) {
  const { status, error } = spawnSync(process.execPath, args, { cwd, env, stdio: 'inherit' });
  if (error) throw error;
  if (status !== 0) process.exit(status ?? 1);
}

const env = testEnv();
const api = resolve(__dirname, '../apps/api');
run(api, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], env);
run(api, ['dist/seed.js'], env);
run(api, ['dist/catalog-cli.js', 'seed'], env);

switch (process.argv[2]) {
  case 'integration':
    for (const file of [
      'dist/test/integration.test.js',
      'dist/test/accounts.integration.test.js',
      'dist/test/operations.integration.test.js',
      'dist/test/finance.integration.test.js',
      'dist/test/catalog.integration.test.js',
      'dist/test/marketplace.integration.test.js',
      'dist/test/matching.integration.test.js',
      'dist/test/routing.integration.test.js',
      'dist/test/documents.integration.test.js',
      'dist/test/pilot.integration.test.js',
      'dist/test/cpie-calibration-lifecycle.integration.test.js',
      'dist/test/consolidation.integration.test.js',
      'dist/test/billing.integration.test.js',
      'dist/test/security.integration.test.js',
      'dist/test/admin-fie-fix.integration.test.js',
      'dist/test/admin-02.integration.test.js',
      'dist/test/admin-03.integration.test.js',
      'dist/test/admin-04.integration.test.js',
      'dist/test/admin-05.integration.test.js',
      'dist/test/admin-05-fix.integration.test.js',
      'dist/test/trust-policies.integration.test.js',
      'dist/test/verification.integration.test.js',
      'dist/test/trust-requests.integration.test.js',
      'dist/test/pr05.integration.test.js',
      'dist/test/pr06.integration.test.js',
      'dist/test/sprint-fix-04-closure.integration.test.js',
      'dist/test/finance-intelligence.integration.test.js',
      'dist/test/re02-tariffs.integration.test.js',
      'dist/test/re-intelligence.integration.test.js',
      'dist/test/hardening-operational-simulation.integration.test.js',
      'dist/test/hardening-resilience.integration.test.js',
      'dist/test/hardening-security.integration.test.js',
      'dist/test/wave0-finance-pagination.integration.test.js',
    ]) {
      run(api, ['--test', file], env);
    }
    // Explicitly enable RUN_DB_INTEGRATION_TESTS for Founder Analytics against verified freightos_test
    run(api, ['--test', 'dist/test/admin-06-founder-analytics.integration.test.js'], {
      ...env,
      RUN_DB_INTEGRATION_TESTS: 'true',
    });
    break;
  case 'browser':
    run(resolve(__dirname, '..'), ['node_modules/@playwright/test/cli.js', 'test', '-c', 'playwright.backend.config.ts', ...process.argv.slice(3)], env);
    break;
}
