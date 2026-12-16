import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { billingPolicy, planFor, termPrice } from '@freightos/contracts';
import { inLaunchYear, contractEnd, legalAllowed } from '../src/billing-policy';
const sql = readFileSync('prisma/migrations/202612160003_billing/migration.sql', 'utf8');
const policy = billingPolicy.parse(JSON.parse(sql.split("VALUES ('")[1].split("');")[0]));
test('all approved capacity boundaries, VAT exclusive major units and annual totals', () => {
  for (const [lane, breaks] of Object.entries({
    carrier: [
      [1, 499],
      [5, 1500],
      [10, 3000],
      [30, 7500],
    ],
    shipper: [
      [5, 0],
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
  const launch = '2027-04-01T00:00:00.000Z';
  assert.equal(inLaunchYear(null, new Date()), false);
  assert.ok(inLaunchYear(launch, new Date(launch)));
  assert.ok(!inLaunchYear(launch, new Date('2028-04-01')));
  assert.equal(contractEnd(new Date('2028-01-31'), false).toISOString().slice(0, 10), '2028-02-29');
  for (const key of Object.keys(policy.legal))
    assert.equal(legalAllowed(policy, key as keyof typeof policy.legal), false);
});
