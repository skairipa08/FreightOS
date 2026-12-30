import assert from 'node:assert/strict';
import { test } from 'node:test';
import { summarizePerformance } from '../src/marketplace-bookings';

test('carrier performance excludes unresolved bookings and counts exact deadlines, cancellations and ratings', () => {
  const open = { agreed: 100, cancelled: false, delivered: undefined };
  assert.equal(summarizePerformance([open, { ...open, delivered: 90 }]).score, null);
  assert.deepEqual(summarizePerformance([
    open, { ...open, delivered: 100, rating: 4 }, { ...open, delivered: 101, rating: 2 }, { ...open, cancelled: true },
  ]), { bookings: 4, onTime: 1, late: 1, cancelled: 1, ratings: 2, average: 3, score: 47 });
});
