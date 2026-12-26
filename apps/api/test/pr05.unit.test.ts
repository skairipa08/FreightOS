import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import ExcelJS from 'exceljs';
import { fromBufferPromise } from 'yauzl';
import {
  buildTemplateWorkbookBuffer,
  buildXlsxBuffer,
  isFormulaLike,
  MAX_IMPORT_ROWS,
  maskPhoneNumber,
  parseSpreadsheetBuffer,
  parseTurkishDate,
  parseTurkishNumber,
  resolveColumnMapping,
  sanitizeExcelCell,
  validateXlsxArchive,
} from '../src/data-portability-helpers';
import { computeDriverWaitingIntervals, hashDriverToken } from '../src/driver-portal';

describe('PR-05 Data Portability Helpers', () => {
  it('parses Turkish and international number formats accurately', () => {
    assert.equal(parseTurkishNumber('1.234,56'), 1234.56);
    assert.equal(parseTurkishNumber('1234,5'), 1234.5);
    assert.equal(parseTurkishNumber('12.500'), 12500);
    assert.equal(parseTurkishNumber('1234.56'), 1234.56);
    assert.equal(parseTurkishNumber('1,234.56'), 1234.56);
    assert.equal(parseTurkishNumber('₺ 2.450,75'), 2450.75);
    assert.equal(parseTurkishNumber('=1+2'), null);
    assert.equal(parseTurkishNumber('abc'), null);
    assert.equal(parseTurkishNumber(''), null);
  });

  it('parses Turkish and ISO dates and rejects invalid calendar dates', () => {
    assert.equal(parseTurkishDate('18.12.2026'), '2026-12-18');
    assert.equal(parseTurkishDate('5/1/2026'), '2026-01-05');
    assert.equal(parseTurkishDate('2026-12-20'), '2026-12-20');
    assert.equal(parseTurkishDate('31.02.2026'), null);
    assert.equal(parseTurkishDate('not-a-date'), null);
    assert.equal(parseTurkishDate(''), null);
  });

  it('neutralizes spreadsheet formula injection on export', () => {
    assert.equal(isFormulaLike('=SUM(A1:A2)'), true);
    assert.equal(isFormulaLike('+cmd'), true);
    assert.equal(isFormulaLike('-1+1'), true);
    assert.equal(isFormulaLike('@evil'), true);
    assert.equal(isFormulaLike('Normal text'), false);

    assert.equal(sanitizeExcelCell('=1+1'), "'=1+1");
    assert.equal(sanitizeExcelCell('+44'), "'+44");
    assert.equal(sanitizeExcelCell('-test'), "'-test");
    assert.equal(sanitizeExcelCell('@foo'), "'@foo");
    assert.equal(sanitizeExcelCell(1234.56), 1234.56);
    assert.equal(sanitizeExcelCell('Istanbul'), 'Istanbul');
  });

  it('masks phone numbers safely for UI and logs', () => {
    const masked = maskPhoneNumber('+905551234567');
    assert.ok(masked.includes('***'));
    assert.ok(!masked.includes('12345'));
    assert.ok(masked.endsWith('67'));
  });

  it('builds valid Excel templates and round-trips XLSX safely while blocking formulas', async () => {
    const tpl = await buildTemplateWorkbookBuffer('CUSTOMERS');
    assert.ok(tpl.byteLength > 100);
    const parsed = await parseSpreadsheetBuffer('customers.xlsx', tpl);
    assert.ok(parsed.headers.includes('Unvan'));
    assert.equal(parsed.rows.length, 1);
    assert.equal(parsed.formulaErrors.length, 0);

    const mapping = resolveColumnMapping('CUSTOMERS', parsed.headers);
    assert.equal(mapping.name, 'Unvan');
    assert.equal(mapping.taxNumber, 'Vergi No');

    const csvBytes = Buffer.from('Unvan;Vergi No\n=HYPERLINK("http://evil");1234567890\nMarmara AS;9876543210\n', 'utf8');
    const csvParsed = await parseSpreadsheetBuffer('musteriler.csv', csvBytes);
    assert.equal(csvParsed.formulaErrors.length, 1);
    assert.equal(csvParsed.formulaErrors[0].code, 'FORMULA_INJECTION_BLOCKED');
    assert.equal(csvParsed.rows.length, 2);
  });

  it('SEC-06 rejects malformed CSV and hidden formula prefixes', async () => {
    for (const text of ['Name,Name\nX,X', 'Name\n"unfinished', ['Name', ...Array(128).fill('X')].join(',')]) {
      await assert.rejects(parseSpreadsheetBuffer('test.csv', Buffer.from(text)));
    }
    assert.equal(sanitizeExcelCell(' \u200b=1+1'), "' \u200b=1+1");
    await assert.rejects(parseSpreadsheetBuffer('test.csv', Buffer.from([0xff, 0x00])));
  });

  it('sanitizes formula-like strings in exported XLSX buffers', async () => {
    const buf = await buildXlsxBuffer('Test', [{ key: 'note', header: 'Not' }], [{ note: '=CMD|calc' }]);
    const parsed = await parseSpreadsheetBuffer('export.xlsx', buf);
    assert.equal(parsed.rows.length, 1);
    assert.equal(parsed.rows[0].values.Not, "'=CMD|calc");
    assert.equal(parsed.formulaErrors.length, 0);
  });

  it('rejects malformed archives and workbooks above the archive entry budget', async () => {
    const workbook = new ExcelJS.Workbook();
    for (let index = 0; index < 513; index++) workbook.addWorksheet(`Sheet ${index + 1}`);
    const archive = Buffer.from(await workbook.xlsx.writeBuffer());
    await assert.rejects(parseSpreadsheetBuffer('oversized.xlsx', archive), /XLSX_ARCHIVE_LIMIT/);
    await assert.rejects(parseSpreadsheetBuffer('truncated.xlsx', archive.subarray(0, 60)));
  });

  it('accepts an ordinary workbook at exact size budgets and rejects each smaller budget', async () => {
    const bytes = await buildTemplateWorkbookBuffer('CUSTOMERS');
    const archive = await fromBufferPromise(bytes);
    const sizes: number[] = [];
    for await (const entry of archive.eachEntry()) sizes.push(entry.uncompressedSize);
    const limits = {
      entries: sizes.length,
      entryBytes: Math.max(...sizes),
      totalBytes: sizes.reduce((total, size) => total + size, 0),
    };
    await validateXlsxArchive(bytes, limits);
    for (const key of ['entries', 'entryBytes', 'totalBytes'] as const) {
      await assert.rejects(validateXlsxArchive(bytes, { ...limits, [key]: limits[key] - 1 }), /XLSX_ARCHIVE_LIMIT/);
    }
  });

  it('parses a sparse worksheet at the row limit and rejects the next row', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Customers');
    sheet.getCell('A1').value = 'Unvan';
    sheet.getCell('P1').value = 'Sehir';
    for (let row = 2; row <= MAX_IMPORT_ROWS + 1; row++) {
      sheet.getCell(row, 1).value = `Customer ${row - 1}`;
      if (row % 2 === 0) sheet.getCell(row, 16).value = 'Bursa';
    }
    const bytes = Buffer.from(await workbook.xlsx.writeBuffer());
    const result = await parseSpreadsheetBuffer('customers.xlsx', bytes);
    assert.equal(result.rows.length, MAX_IMPORT_ROWS);
    assert.deepEqual(result.rows.at(-1)?.values, { Unvan: `Customer ${MAX_IMPORT_ROWS}`, Sehir: null });
    sheet.getCell(MAX_IMPORT_ROWS + 2, 1).value = 'Extra customer';
    await assert.rejects(
      parseSpreadsheetBuffer('customers.xlsx', Buffer.from(await workbook.xlsx.writeBuffer())),
      /TOO_MANY_ROWS/,
    );
  });

  it('computes waiting intervals accurately without negative or double-counted minutes', () => {
    const base = Date.parse('2026-12-20T08:00:00Z');
    const res = computeDriverWaitingIntervals([
      { eventType: 'ARRIVED_PICKUP', occurredAtUtc: new Date(base) },
      // Overlapping manual wait inside pickup interval -> must NOT double count
      { eventType: 'WAITING_START', occurredAtUtc: new Date(base + 10 * 60_000) },
      { eventType: 'WAITING_END', occurredAtUtc: new Date(base + 30 * 60_000) },
      { eventType: 'LOADING_COMPLETE', occurredAtUtc: new Date(base + 45 * 60_000) },
      { eventType: 'ARRIVED_DELIVERY', occurredAtUtc: new Date(base + 180 * 60_000) },
      { eventType: 'DELIVERY_COMPLETE', occurredAtUtc: new Date(base + 210 * 60_000) },
      // Standalone manual wait outside pickup/delivery -> must count
      { eventType: 'WAITING_START', occurredAtUtc: new Date(base + 240 * 60_000) },
      { eventType: 'WAITING_END', occurredAtUtc: new Date(base + 260 * 60_000) },
    ]);
    assert.equal(res.intervals.length, 3);
    assert.equal(res.totalMinutes, 45 + 30 + 20);
  });

  it('hashes driver access tokens deterministically without storing plaintext', () => {
    const raw = 'opaque-random-token-value-123456';
    const h1 = hashDriverToken(raw);
    const h2 = hashDriverToken(raw);
    assert.equal(h1, h2);
    assert.equal(h1.length, 64);
    assert.notEqual(h1, raw);
  });
});
