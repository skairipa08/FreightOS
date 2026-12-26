// Offline SEC-00 installation, run after building @freightos/cpie.
const assert = require('node:assert/strict');
const fc = require('../../.sec00/node_modules/fast-check/lib/fast-check.js');
const { decimal, money } = require('../../packages/cpie/dist/index.js');
const seed = 260005;
fc.assert(fc.property(fc.integer({ min: -999999999, max: 999999999 }),
  fc.integer({ min: 1, max: 999999 }), (units, factor) => {
    const product = BigInt(units) * BigInt(factor);
    const cents = ((product < 0n ? -product : product) + 5000n) / 10000n;
    const expected = (product < 0n ? '-' : '') + (cents / 100n) + '.' + String(cents % 100n).padStart(2, '0');
    assert.equal(money(decimal(units).div(1000).mul(decimal(factor).div(1000))), expected);
  }), { seed, numRuns: 5000 });
console.log('SEC-05: 5000 decimal products matched integer half-up oracle, seed', seed);
