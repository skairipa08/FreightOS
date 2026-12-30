import type { ImportDatasetKind, ImportRowError } from '@freightos/contracts';
import ExcelJS from 'exceljs';
import { fromBufferPromise } from 'yauzl';

export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_IMPORT_ROWS = 2000;
const XLSX_ARCHIVE_LIMITS = {
  entries: 512,
  entryBytes: 16 * 1024 * 1024,
  totalBytes: 32 * 1024 * 1024,
};

export async function validateXlsxArchive(bytes: Buffer, limits = XLSX_ARCHIVE_LIMITS): Promise<void> {
  const archive = await fromBufferPromise(bytes, { strictFileNames: true, validateEntrySizes: true });
  if (archive.entryCount > limits.entries) throw new Error('XLSX_ARCHIVE_LIMIT');

  const names = new Set<string>();
  let expandedBytes = 0;
  let elements = 0;
  for await (const entry of archive.eachEntry()) {
    expandedBytes += entry.uncompressedSize;
    if (entry.uncompressedSize > limits.entryBytes || expandedBytes > limits.totalBytes) {
      throw new Error('XLSX_ARCHIVE_LIMIT');
    }
    const key = entry.fileName.toLowerCase();
    if (key.length > 256 || key.includes(':') || key.includes('\\') || key.includes('/./')
      || key.startsWith('./') || key.endsWith('.bin') || key.startsWith('xl/externallinks/')
      || key.startsWith('xl/embeddings/') || names.has(key)) throw new Error('INVALID_XLSX_ARCHIVE');
    names.add(key);

    const xml = key.endsWith('.xml') || key.endsWith('.rels');
    const chunks: Buffer[] = [];
    const stream = await archive.openReadStreamPromise(entry);
    for await (const chunk of stream) {
      if (!Buffer.isBuffer(chunk)) throw new Error('INVALID_XLSX_ARCHIVE');
      if (xml) chunks.push(chunk);
    }
    if (xml) {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
      if (/<!DOCTYPE|<!ENTITY|\0|<mergeCell\b|TargetMode\s*=\s*["']External/i.test(text)) {
        throw new Error('INVALID_XLSX_ARCHIVE');
      }
      const element = /<(?:c|si|xf|row)\b/g;
      while (element.test(text)) {
        if (++elements > 300_000) throw new Error('XLSX_ARCHIVE_LIMIT');
      }
    }
  }
}

export interface TemplateColumn {
  key: string;
  header: string;
  required?: boolean;
  example: string | number;
  aliases: string[];
}

export const IMPORT_TEMPLATES: Record<ImportDatasetKind, { sheetName: string; fileName: string; columns: TemplateColumn[] }> = {
  VEHICLES: {
    sheetName: 'Araclar',
    fileName: 'FreightOS-Araclar-Sablonu.xlsx',
    columns: [
      { key: 'plate', header: 'Plaka', required: true, example: '34 ABC 123', aliases: ['plaka', 'plate'] },
      { key: 'kind', header: 'Tur', required: true, example: 'TRACTOR', aliases: ['tur', 'tür', 'kind', 'type'] },
      { key: 'brand', header: 'Marka', required: true, example: 'Mercedes-Benz', aliases: ['marka', 'brand'] },
      { key: 'model', header: 'Model', required: true, example: 'Actros 1851', aliases: ['model'] },
      { key: 'year', header: 'Yil', example: 2023, aliases: ['yil', 'yıl', 'year'] },
      { key: 'payloadKg', header: 'Kapasite (kg)', example: 24000, aliases: ['kapasite', 'kapasite (kg)', 'payloadkg', 'payload_kg'] },
      { key: 'fuelType', header: 'Yakit', example: 'DIESEL', aliases: ['yakit', 'yakıt', 'fueltype', 'fuel'] },
    ],
  },
  DRIVERS: {
    sheetName: 'Suruculer',
    fileName: 'FreightOS-Suruculer-Sablonu.xlsx',
    columns: [
      { key: 'firstName', header: 'Ad', required: true, example: 'Ahmet', aliases: ['ad', 'firstname', 'first_name'] },
      { key: 'lastName', header: 'Soyad', required: true, example: 'Yilmaz', aliases: ['soyad', 'lastname', 'last_name'] },
      { key: 'workEmail', header: 'E-posta', example: 'ahmet@ornek.tr', aliases: ['e-posta', 'eposta', 'email', 'workemail'] },
      { key: 'workPhone', header: 'Telefon', example: '+905551234567', aliases: ['telefon', 'phone', 'workphone'] },
      { key: 'licenseClass', header: 'Ehliyet Sinifi', required: true, example: 'CE', aliases: ['ehliyet', 'ehliyet sinifi', 'ehliyet sınıfı', 'licenseclass'] },
      { key: 'licenseExpires', header: 'Ehliyet Bitis Tarihi', example: '15.08.2028', aliases: ['ehliyet bitis', 'ehliyet bitis tarihi', 'licenseexpires'] },
    ],
  },
  FREIGHT: {
    sheetName: 'Yukler',
    fileName: 'FreightOS-Yukler-Sablonu.xlsx',
    columns: [
      { key: 'originCity', header: 'Cikis Sehri', required: true, example: 'Bursa', aliases: ['cikis sehri', 'origincity'] },
      { key: 'originCountry', header: 'Cikis Ulke', required: true, example: 'TR', aliases: ['cikis ulke', 'origincountry'] },
      { key: 'destinationCity', header: 'Varis Sehri', required: true, example: 'Berlin', aliases: ['varis sehri', 'destinationcity'] },
      { key: 'destinationCountry', header: 'Varis Ulke', required: true, example: 'DE', aliases: ['varis ulke', 'destinationcountry'] },
      { key: 'cargo', header: 'Yuk', required: true, example: 'Tekstil', aliases: ['yuk', 'cargo'] },
      { key: 'pickupDate', header: 'Yukleme Tarihi', required: true, example: '2027-01-15', aliases: ['yukleme tarihi', 'pickupdate'] },
      { key: 'weightKg', header: 'Agirlik kg', required: true, example: '12000', aliases: ['agirlik kg', 'weightkg'] },
      { key: 'rateAmount', header: 'Navlun', required: true, example: '2200,50', aliases: ['navlun', 'rateamount'] },
      { key: 'currency', header: 'Para Birimi', required: true, example: 'EUR', aliases: ['para birimi', 'currency'] },
    ],
  },
  TRIPS: {
    sheetName: 'Seferler',
    fileName: 'FreightOS-Seferler-Sablonu.xlsx',
    columns: [
      { key: 'reference', header: 'Referans', required: true, example: 'SFR-2026-001', aliases: ['referans', 'reference', 'sefer no'] },
      { key: 'vehiclePlate', header: 'Plaka', required: true, example: '34 ABC 123', aliases: ['plaka', 'vehicleplate', 'plate'] },
      { key: 'originCity', header: 'Cikis Sehri', required: true, example: 'Istanbul', aliases: ['cikis sehri', 'çıkış şehri', 'origincity'] },
      { key: 'destinationCity', header: 'Varis Sehri', required: true, example: 'Ankara', aliases: ['varis sehri', 'varış şehri', 'destinationcity'] },
      { key: 'plannedPickup', header: 'Yukleme Tarihi', required: true, example: '20.12.2026', aliases: ['yukleme tarihi', 'yükleme tarihi', 'plannedpickup'] },
      { key: 'plannedDelivery', header: 'Teslim Tarihi', required: true, example: '21.12.2026', aliases: ['teslim tarihi', 'planneddelivery'] },
      { key: 'note', header: 'Not', example: 'Marmara koridoru', aliases: ['not', 'note', 'aciklama'] },
    ],
  },
  CUSTOMERS: {
    sheetName: 'Musteriler',
    fileName: 'FreightOS-Musteriler-Sablonu.xlsx',
    columns: [
      { key: 'name', header: 'Unvan', required: true, example: 'Marmara Lojistik A.S.', aliases: ['unvan', 'ünvan', 'firma', 'name'] },
      { key: 'taxNumber', header: 'Vergi No', example: '1234567890', aliases: ['vergi no', 'vkn', 'taxnumber'] },
      { key: 'city', header: 'Sehir', example: 'Kocaeli', aliases: ['sehir', 'şehir', 'city'] },
      { key: 'country', header: 'Ulke Kodu', example: 'TR', aliases: ['ulke', 'ülke', 'ulke kodu', 'country'] },
      { key: 'contactName', header: 'Yetkili', example: 'Ayse Demir', aliases: ['yetkili', 'contactname'] },
      { key: 'email', header: 'E-posta', example: 'info@marmaralojistik.tr', aliases: ['e-posta', 'eposta', 'email'] },
      { key: 'phone', header: 'Telefon', example: '+902621234567', aliases: ['telefon', 'phone'] },
      { key: 'externalCode', header: 'Dis Kod', example: 'MUS-001', aliases: ['dis kod', 'dış kod', 'kod', 'externalcode'] },
      { key: 'notes', header: 'Not', example: 'Pilot cari', aliases: ['not', 'aciklama', 'notes'] },
    ],
  },
  FINANCE: {
    sheetName: 'Gelir-Gider',
    fileName: 'FreightOS-Gelir-Gider-Sablonu.xlsx',
    columns: [
      { key: 'type', header: 'Tur (REVENUE/EXPENSE)', required: true, example: 'EXPENSE', aliases: ['tur', 'tür', 'type'] },
      { key: 'category', header: 'Kategori', required: true, example: 'FUEL', aliases: ['kategori', 'category'] },
      { key: 'collection', header: 'Tahsilat (REVENUE: PAID/PARTIAL/UNPAID)', example: '', aliases: ['tahsilat', 'collection'] },
      { key: 'amount', header: 'Tutar', required: true, example: '1.250,50', aliases: ['tutar', 'amount'] },
      { key: 'currency', header: 'Para Birimi', required: true, example: 'TRY', aliases: ['para birimi', 'kur', 'currency'] },
      { key: 'entryDate', header: 'Tarih', required: true, example: '18.12.2026', aliases: ['tarih', 'entrydate', 'date'] },
      { key: 'description', header: 'Aciklama', required: true, example: 'Motorin alimi', aliases: ['aciklama', 'açıklama', 'description'] },
      { key: 'reference', header: 'Belge No', example: 'FTR-2026-44', aliases: ['belge no', 'referans', 'reference'] },
      { key: 'tripReference', header: 'Sefer Referansi', required: true, example: 'SFR-2026-001', aliases: ['sefer referansi', 'sefer referansı', 'sefer no', 'sefer', 'tripreference', 'trip_reference', 'trip ref'] },
    ],
  },
};

const FORMULA_PREFIX_RE = /^(?:[\t\r\n]|[\s\u200b-\u200f]*[=+\-@])/;

export function isFormulaLike(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  return FORMULA_PREFIX_RE.test(value);
}

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) on export.
 * Numbers and booleans stay typed; strings starting with =, +, -, @, \t, \r are prefixed with `'`.
 */
export function sanitizeExcelCell(value: unknown): string | number | boolean | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value;
  const text = value instanceof Date ? value.toISOString().slice(0, 10) : String(value);
  const cleaned = text.replace(/\0/g, '');
  if (FORMULA_PREFIX_RE.test(cleaned)) {
    return `'${cleaned}`;
  }
  return cleaned;
}

/**
 * Parses Turkish and international formatted numbers safely.
 * Examples:
 * - "1.234,56" -> 1234.56
 * - "1234,5"   -> 1234.5
 * - "1.234"    -> 1234
 * - "1234.56"  -> 1234.56
 * - "1,234.56" -> 1234.56
 * Returns null if invalid or empty.
 */
export function parseTurkishNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/\s+/g, '').replace(/[₺€$£]/g, '');
  if (!trimmed || FORMULA_PREFIX_RE.test(trimmed)) {
    // Allow leading minus only for negative numeric values without formula chars
    if (!/^-[0-9.,]+$/.test(trimmed)) return null;
  }
  const hasComma = trimmed.includes(',');
  const hasDot = trimmed.includes('.');
  let normalized = trimmed;
  if (hasComma && hasDot) {
    if (trimmed.lastIndexOf(',') > trimmed.lastIndexOf('.')) {
      // Turkish format: 1.234,56
      normalized = trimmed.replace(/\./g, '').replace(',', '.');
    } else {
      // US format: 1,234.56
      normalized = trimmed.replace(/,/g, '');
    }
  } else if (hasComma) {
    normalized = trimmed.replace(',', '.');
  } else if (hasDot && /^\-?\d{1,3}(\.\d{3})+$/.test(trimmed)) {
    // Turkish thousands separator without decimals: 1.234 or 12.500
    normalized = trimmed.replace(/\./g, '');
  }
  if (!/^-?\d+(?:\.\d+)?$/.test(normalized)) return null;
  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}

/**
 * Parses Turkish (DD.MM.YYYY, DD/MM/YYYY) or ISO (YYYY-MM-DD) dates into ISO YYYY-MM-DD.
 */
export function parseTurkishDate(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw.toISOString().slice(0, 10);
  }
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/.exec(trimmed);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return isValidCalendarDate(Number(y), Number(m), Number(d)) ? `${y}-${m}-${d}` : null;
  }
  const trMatch = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(trimmed);
  if (trMatch) {
    const d = Number(trMatch[1]);
    const m = Number(trMatch[2]);
    const y = Number(trMatch[3]);
    if (!isValidCalendarDate(y, m, d)) return null;
    return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  return null;
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1970 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

export async function buildTemplateWorkbookBuffer(dataset: ImportDatasetKind): Promise<Buffer> {
  const tpl = IMPORT_TEMPLATES[dataset];
  const wb = new ExcelJS.Workbook();
  wb.creator = 'FreightOS';
  wb.created = new Date();
  const sheet = wb.addWorksheet(tpl.sheetName);
  sheet.columns = tpl.columns.map(c => ({ header: c.header, key: c.key, width: Math.max(18, c.header.length + 6) }));
  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true };
  const exampleObj: Record<string, string | number | boolean | null> = {};
  for (const col of tpl.columns) {
    exampleObj[col.key] = sanitizeExcelCell(col.example);
  }
  sheet.addRow(exampleObj);
  const buffer = await wb.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

export async function buildXlsxBuffer(
  sheetName: string,
  headers: Array<{ key: string; header: string; width?: number }>,
  rows: Array<Record<string, unknown>>,
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'FreightOS';
  wb.created = new Date();
  const sheet = wb.addWorksheet(sheetName.slice(0, 31));
  sheet.columns = headers.map(h => ({ header: h.header, key: h.key, width: h.width ?? 20 }));
  sheet.getRow(1).font = { bold: true };
  for (const row of rows) {
    const safe: Record<string, string | number | boolean | null> = {};
    for (const h of headers) {
      safe[h.key] = sanitizeExcelCell(row[h.key]);
    }
    sheet.addRow(safe);
  }
  const buffer = await wb.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

export interface ParsedSpreadsheet {
  headers: string[];
  rows: Array<{ rowNumber: number; values: Record<string, unknown> }>;
  formulaErrors: ImportRowError[];
}

function normalizeHeader(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function resolveColumnMapping(
  dataset: ImportDatasetKind,
  headers: string[],
  customMapping?: Record<string, string>,
): Record<string, string> {
  const tpl = IMPORT_TEMPLATES[dataset];
  const resolved: Record<string, string> = {};
  if (customMapping) {
    for (const [k, v] of Object.entries(customMapping)) {
      if (headers.includes(v)) resolved[k] = v;
    }
  }
  for (const col of tpl.columns) {
    if (resolved[col.key]) continue;
    const match = headers.find(h => {
      const nh = normalizeHeader(h);
      return nh === normalizeHeader(col.header)
        || nh === col.key.toLowerCase()
        || col.aliases.includes(nh);
    });
    if (match) resolved[col.key] = match;
  }
  return resolved;
}

function cellValueToSafePrimitive(cellValue: ExcelJS.CellValue): { value: unknown; isFormula: boolean } {
  if (cellValue === null || cellValue === undefined) return { value: null, isFormula: false };
  if (typeof cellValue === 'object') {
    if (cellValue instanceof Date) return { value: cellValue, isFormula: false };
    if ('formula' in cellValue || 'sharedFormula' in cellValue) {
      return { value: null, isFormula: true };
    }
    if ('richText' in cellValue && Array.isArray(cellValue.richText)) {
      return { value: cellValue.richText.map(r => r.text).join(''), isFormula: false };
    }
    if ('text' in cellValue) return { value: String(cellValue.text), isFormula: false };
    return { value: null, isFormula: false };
  }
  if (typeof cellValue === 'string' && isFormulaLike(cellValue)) {
    return { value: null, isFormula: true };
  }
  return { value: cellValue, isFormula: false };
}

function parseCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      if (result.length >= 127) throw new Error('TOO_MANY_COLUMNS');
      result.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  if (inQuotes) throw new Error('INVALID_CSV');
  result.push(current);
  return result;
}

function validateHeaders(headers: string[]) {
  if (!headers.length || headers.some(h => !h || h.length > 160 || isFormulaLike(h)
    || Object.hasOwn(Object.prototype, h)) || new Set(headers).size !== headers.length) throw new Error('INVALID_HEADERS');
}

export async function parseSpreadsheetBuffer(
  fileName: string,
  bytes: Buffer,
): Promise<ParsedSpreadsheet> {
  if (bytes.byteLength === 0) {
    throw new Error('EMPTY_FILE');
  }
  if (bytes.byteLength > MAX_IMPORT_FILE_BYTES) {
    throw new Error('FILE_TOO_LARGE');
  }

  const lower = fileName.toLowerCase();
  const formulaErrors: ImportRowError[] = [];

  if (lower.endsWith('.csv')) {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (text.includes('\0') || text.startsWith('PK\x03\x04')) throw new Error('INVALID_CSV');
    if (text.split('\n', MAX_IMPORT_ROWS + 3).length > MAX_IMPORT_ROWS + 2) throw new Error('TOO_MANY_ROWS');
    const lines = text.split(/\r?\n/).filter(l => l.trim().length > 0);
    if (lines.length === 0) throw new Error('EMPTY_FILE');
    if (lines[0].length > 16384) throw new Error('INVALID_HEADERS');
    const delimiter = lines[0].split(';').length >= lines[0].split(',').length ? ';' : ',';
    const headers = parseCsvLine(lines[0], delimiter).map(h => h.trim());
    validateHeaders(headers);
    const dataLines = lines.slice(1);
    if (dataLines.length > MAX_IMPORT_ROWS) {
      throw new Error('TOO_MANY_ROWS');
    }
    const rows: ParsedSpreadsheet['rows'] = [];
    for (let i = 0; i < dataLines.length; i++) {
      const cols = parseCsvLine(dataLines[i], delimiter);
      const values: Record<string, unknown> = {};
      let hasAny = false;
      headers.forEach((header, idx) => {
        const raw = (cols[idx] ?? '').trim();
        if (raw.length > 0) hasAny = true;
        if (raw && isFormulaLike(raw)) {
          formulaErrors.push({
            row: i + 2,
            column: header,
            code: 'FORMULA_INJECTION_BLOCKED',
            message: 'Güvenlik nedeniyle formül ifadeleri (=, +, -, @) içe aktarılamaz.',
          });
          values[header] = null;
        } else {
          values[header] = raw || null;
        }
      });
      if (hasAny) rows.push({ rowNumber: i + 2, values });
    }
    return { headers, rows, formulaErrors };
  }

  if (lower.endsWith('.xlsx')) {
    // Magic bytes check for ZIP-based XLSX (PK\x03\x04)
    if (bytes.byteLength < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 0x03 || bytes[3] !== 0x04) {
      throw new Error('INVALID_XLSX_MAGIC_BYTES');
    }
    await validateXlsxArchive(bytes);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bytes as unknown as Parameters<ExcelJS.Workbook['xlsx']['load']>[0]);
    const sheet = wb.worksheets[0];
    if (!sheet) throw new Error('EMPTY_WORKBOOK');
    if (sheet.rowCount > MAX_IMPORT_ROWS + 1) {
      throw new Error('TOO_MANY_ROWS');
    }
    const headerRow = sheet.getRow(1);
    const headers: string[] = [];
    headerRow.eachCell({ includeEmpty: false }, (cell, colNumber) => {
      if (colNumber > 128 || cellValueToSafePrimitive(cell.value).isFormula) throw new Error('INVALID_HEADERS');
      const text = String(cell.value ?? '').trim();
      if (text) headers[colNumber - 1] = text;
    });
    const cleanHeaders = headers.filter(Boolean);
    validateHeaders(cleanHeaders);
    const rows: ParsedSpreadsheet['rows'] = [];
    for (let r = 2; r <= sheet.rowCount; r++) {
      const row = sheet.getRow(r);
      const values: Record<string, unknown> = {};
      let hasAny = false;
      for (let c = 0; c < headers.length; c++) {
        const header = headers[c];
        if (!header) continue;
        const parsed = cellValueToSafePrimitive(row.getCell(c + 1).value);
        if (parsed.isFormula) {
          formulaErrors.push({
            row: r,
            column: header,
            code: 'FORMULA_INJECTION_BLOCKED',
            message: 'Güvenlik nedeniyle formül ifadeleri (=, +, -, @) içe aktarılamaz.',
          });
          values[header] = null;
          hasAny = true;
        } else {
          if (parsed.value !== null && String(parsed.value).trim() !== '') hasAny = true;
          values[header] = parsed.value;
        }
      }
      if (hasAny) rows.push({ rowNumber: r, values });
    }
    return { headers: cleanHeaders, rows, formulaErrors };
  }

  throw new Error('UNSUPPORTED_FILE_TYPE');
}

export function maskPhoneNumber(raw: string): string {
  const digits = raw.replace(/[^\d+]/g, '');
  if (digits.length <= 4) return '****';
  return `${digits.slice(0, Math.min(4, digits.length - 2))}***${digits.slice(-2)}`;
}
