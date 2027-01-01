import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { istanbulDate, istanbulDateAddDays } from '../src/istanbul-time';
import { expiringSoonCutoffIstanbul } from '../src/trips';

describe('Wave 0 · F8 Europe/Istanbul Document Expiry Cutoff Consistency', () => {
  it('istanbulDateAddDays & expiringSoonCutoffIstanbul cross TRT midnight at 21:00Z (not 00:00Z)', () => {
    const beforeMidnightTrt = new Date('2026-12-01T20:59:59.000Z'); // 2026-12-01T23:59:59+03:00
    const afterMidnightTrt = new Date('2026-12-01T21:00:01.000Z'); // 2026-12-02T00:00:01+03:00

    assert.equal(istanbulDate(beforeMidnightTrt), '2026-12-01');
    assert.equal(istanbulDateAddDays(beforeMidnightTrt, 30), '2026-12-31');
    assert.equal(expiringSoonCutoffIstanbul(beforeMidnightTrt, 30), '2026-12-31');

    assert.equal(istanbulDate(afterMidnightTrt), '2026-12-02');
    assert.equal(istanbulDateAddDays(afterMidnightTrt, 30), '2027-01-01');
    assert.equal(expiringSoonCutoffIstanbul(afterMidnightTrt, 30), '2027-01-01');
  });

  it('handles leap-year, negative offsets, and rejects non-finite arguments', () => {
    assert.equal(istanbulDateAddDays(new Date('2028-02-28T21:00:00.000Z'), 1), '2028-03-01');
    assert.equal(istanbulDateAddDays(new Date('2026-12-31T21:00:00.000Z'), -1), '2026-12-31');
    assert.throws(() => istanbulDateAddDays(new Date('invalid'), 30), RangeError);
    assert.throws(() => istanbulDateAddDays(new Date('2026-12-01T00:00:00Z'), Number.NaN), RangeError);
  });
});
