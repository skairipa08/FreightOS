// Run only after sec03-rls.sql in the disposable fixture database.
const assert = require('node:assert/strict');
const { PrismaClient } = require('../../apps/api/node_modules/@prisma/client');

async function verifyPool() {
  const url = new URL(process.env.TEST_DATABASE_URL);
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/sec03_rls_fixture');
  assert.equal(process.env.NODE_ENV, 'test');
  url.searchParams.set('connection_limit', '1');
  const client = new PrismaClient({ datasourceUrl: url.href });
  const sessions = new Set();
  async function check(tenant, rollback = false) {
    await client.$transaction(async tx => {
      await tx.$executeRaw`SET LOCAL ROLE sec03_reader`;
      if (tenant) await tx.$queryRaw`SELECT set_config('fixture.tenant', ${tenant}, true)`;
      const [row] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid, current_user::text AS actor,
        (SELECT array_agg(tenant) FROM fixture_rows) AS tenants`;
      sessions.add(row.pid);
      assert.equal(row.actor, 'sec03_reader');
      assert.deepEqual(row.tenants, tenant ? [tenant] : null);
      if (rollback) throw new Error('intentional rollback');
    });
  }
  try {
    await check('north');
    await check(null);
    await assert.rejects(check('south', true), /intentional rollback/);
    await check(null);
    await Promise.all([check('north'), check('south'), check(null)]);
    assert.equal(sessions.size, 1);
    console.log('PASS Prisma single-connection reuse with non-owner transaction role');
  } finally {
    await client.$disconnect();
  }
}
verifyPool().catch(() => {
  console.error('SEC-04 pool fixture failed');
  process.exitCode = 1;
});
