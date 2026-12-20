import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { billingPolicy, planFor, termPrice } from '@freightos/contracts';
import { inLaunchYear, contractEnd, legalAllowed, isolatedLegalTest, requireLegal } from '../src/billing-policy';
const sql = readFileSync('prisma/migrations/202612160003_billing/migration.sql', 'utf8');
const rawPolicy = JSON.parse(sql.split("VALUES ('")[1].split("');")[0]);
const policy = billingPolicy.parse({
  ...rawPolicy,
  plans: rawPolicy.plans.map((x: { lane: string; name: string }) =>
    x.lane === 'shipper' && x.name === 'Free' ? { ...x, max: 2 } : x,
  ),
});
test('all approved capacity boundaries, VAT exclusive major units and annual totals', () => {
  for (const [lane, breaks] of Object.entries({
    carrier: [
      [1, 499],
      [5, 1500],
      [10, 3000],
      [30, 7500],
    ],
    shipper: [
      [2, 0],
      [50, 2000],
      [150, 4000],
      [350, 7500],
      [750, 12500],
    ],
  })) {
    let min = 1;
    for (const [max, price] of breaks) {
      for (const n of [min, max]) {
        const p = planFor(policy.plans, lane as 'shipper' | 'carrier', n)!;
        assert.equal(p.monthly, price * 100);
        assert.equal(termPrice(p.monthly!, true, policy.annualDiscount), price * 960);
      }
      min = max + 1;
    }
    assert.equal(planFor(policy.plans, lane as 'shipper' | 'carrier', min)?.monthly, null);
  }
  assert.equal(termPrice(49900, true, 20, 25), 359280);
});
test('launch window, clamped monthly terms and separate closed gates', () => {
  assert.equal(policy.legal.bindingBookings, false);
  assert.equal(policy.legal.paidSubscriptions, false);
  const launch = '2027-04-01T00:00:00.000Z';
  assert.equal(inLaunchYear(null, new Date()), false);
  assert.ok(inLaunchYear(launch, new Date(launch)));
  assert.ok(!inLaunchYear(launch, new Date('2028-04-01')));
  assert.equal(contractEnd(new Date('2028-01-31'), false).toISOString().slice(0, 10), '2028-02-29');
  for (const key of Object.keys(policy.legal))
    assert.equal(legalAllowed(policy, key as keyof typeof policy.legal), false);
});

test('only a local test database in test mode can bypass release approvals', () => {
  const url = 'postgresql://localhost/freightos_test?schema=test';
  for (const mode of ['production', 'development', 'test', undefined]) {
    const check = (DATABASE_URL: string) => isolatedLegalTest({ NODE_ENV: mode, DATABASE_URL });
    assert.equal(check(url), mode === 'test');
    assert.equal(check('postgresql://localhost/customer'), false);
    assert.equal(check('postgresql://example.org/freightos_test'), false);
    assert.equal(check('invalid'), false);
  }
});

test('RFQ approval alone cannot bind a shipment and booking approval cannot open public listings', async (t) => {
  const env = { ...process.env };
  t.after(() => { process.env = env; });
  process.env.NODE_ENV = 'development';
  const local = structuredClone(policy);
  const tx = { billingCatalog: { findFirstOrThrow: async () => ({ version: 1, policy: local }) } } as unknown as Parameters<typeof requireLegal>[0];
  process.env.LEGAL_APPROVAL_RFQ = 'true';
  await assert.rejects(requireLegal(tx, true));
  local.legal.rfq = true;
  await requireLegal(tx, true);
  process.env.LEGAL_APPROVAL_BINDINGBOOKINGS = 'true';
  await assert.rejects(requireLegal(tx, true, true));
  local.legal.bindingBookings = true;
  await requireLegal(tx, true, true);
  await assert.rejects(requireLegal(tx, false, true));
  delete process.env.LEGAL_APPROVAL_BINDINGBOOKINGS;
  await assert.rejects(requireLegal(tx, true, true));
  assert.equal(legalAllowed(local, 'paidSubscriptions'), false);
});
