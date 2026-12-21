import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatDateTimeTr,
  formatDateTr,
  formatDistanceKmTr,
  formatTryCurrency,
  formatWeightKgTr,
  translateApiErrorTr,
} from './format-tr.ts';

test('UI-TR formatters render Turkish currency, dates (Europe/Istanbul) and units without zeroing unknowns', () => {
  assert.equal(formatTryCurrency(null), 'Bilinmiyor');
  assert.equal(formatTryCurrency(undefined), 'Bilinmiyor');
  assert.match(formatTryCurrency('14075.08'), /14\.075,08/);

  assert.equal(formatDateTr('2026-12-31T21:30:00Z'), '01.01.2027');
  assert.equal(formatDateTimeTr('2026-12-31T21:30:00Z'), '01.01.2027 00:30');
  assert.equal(formatDateTr(null), 'Bilinmiyor');

  assert.equal(formatDistanceKmTr(521.28), '521,3 km');
  assert.equal(formatDistanceKmTr(null), 'Bilinmiyor');
  assert.equal(formatWeightKgTr(24000), '24.000 kg');

  assert.equal(translateApiErrorTr('TOLL_DATA_UNAVAILABLE'), 'Geçiş ücreti verisi mevcut değil.');
  assert.equal(translateApiErrorTr('UNKNOWN_CODE'), 'İşlem şu anda tamamlanamadı.');
});
