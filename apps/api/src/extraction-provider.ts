import { Inject, Injectable, Optional } from '@nestjs/common';
import type { DocumentCategory, ExtractionStatus, StartExtractionInput } from '@freightos/contracts';
import { extractPdfText, PdfParserLimitError } from '@freightos/documents';
import { spawnSync } from 'node:child_process';
import { inflateSync } from 'node:zlib';
import { CONFIG, type Config } from './config';

export interface ExtractedFieldCandidate {
  fieldKey: string;
  rawText: string;
  normalizedValue: string | null;
  pageNumber: number;
  sourceRegion: string | null;
  extractionMethod: string;
  engineConfidence: number | null;
}

export interface DocumentExtractionOutcome {
  providerId: string;
  modelVersion: string;
  status: ExtractionStatus;
  detectedCategory: DocumentCategory | null;
  rawText: string | null;
  pageCount: number;
  errorCode: string | null;
  fields: ExtractedFieldCandidate[];
}

function parseKeyValueLines(rawText: string, method: string): {
  detectedCategory: DocumentCategory | null;
  fields: ExtractedFieldCandidate[];
} {
  const fields: ExtractedFieldCandidate[] = [];
  const lines = rawText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const normalized = rawText.normalize('NFC').toUpperCase().replaceAll('İ', 'I');
  const words = new Set(normalized.match(/[\p{L}\p{N}]+/gu) ?? []);
  const has = (...tokens: string[]) => tokens.some(token => words.has(token));

  let detectedCategory: DocumentCategory | null = null;
  if (has('CMR', 'ECMR')) {
    detectedCategory = 'CMR';
  } else if (has('ADR') && has('CERTIFICATE', 'SERTIFIKA', 'BESCHEINIGUNG')) {
    detectedCategory = 'ADR_CERTIFICATE';
  } else if ((has('DRIVER') && has('LICENSE', 'LICENCE')) || has('EHLIYET', 'FÜHRERSCHEIN')) {
    detectedCategory = 'DRIVER_LICENSE';
  } else if (has('WAYBILL', 'IRSALIYE', 'LIEFERSCHEIN')) {
    detectedCategory = 'WAYBILL';
  } else if (has('FUEL', 'DIESEL', 'YAKIT', 'LITRE', 'LITRES', 'MOTORIN')) {
    detectedCategory = 'FUEL_RECEIPT';
  } else if (has('INVOICE', 'FATURA', 'RECHNUNG')) {
    detectedCategory = 'INVOICE';
  } else if (has('CONSIGNOR', 'CONSIGNEE', 'GÖNDEREN')) {
    detectedCategory = 'CMR';
  }

  const patterns: Array<{ key: string; re: RegExp; normalize?: (v: string) => string }> = [
    { key: 'invoiceNumber', re: /(?:Invoice\s*(?:No|Number|#)|Fatura\s*No|Rechnungsnummer)\s*[:#]?\s*([A-Z0-9-_/]{3,40})/i },
    { key: 'issuerName', re: /(?:Issuer|Supplier|Vendor|Satıcı|Düzenleyen)\s*[:]\s*(.{2,120})/i },
    { key: 'invoiceDate', re: /(?:Invoice\s*Date|Date\s*of\s*Issue|Fatura\s*Tarihi|Tarih)\s*[:]\s*(\d{4}-\d{2}-\d{2})/i },
    { key: 'currency', re: /(?:Currency|Para\s*Birimi)\s*[:]\s*(EUR|TRY|USD|GBP)/i },
    { key: 'netAmount', re: /(?:Net\s*Amount|Net\s*Tutar|Nettobetrag)\s*[:]\s*([0-9]+(?:\.[0-9]{1,4})?)/i },
    { key: 'taxAmount', re: /(?:Tax\s*Amount|VAT|KDV|MwSt)\s*[:]\s*([0-9]+(?:\.[0-9]{1,4})?)/i },
    { key: 'grossAmount', re: /(?:Gross\s*Amount|Total\s*Amount|Toplam\s*Tutar|Bruttobetrag)\s*[:]\s*([0-9]+(?:\.[0-9]{1,4})?)/i },
    { key: 'fuelLitres', re: /(?:Fuel\s*Litres|Litres|Litre)\s*[:]\s*([0-9]+(?:\.[0-9]{1,2})?)/i },
    { key: 'cmrNumber', re: /(?:CMR\s*(?:No|Number)|CMR-Nr\.?)\s*[:#]?\s*([A-Z0-9-_/]{3,40})/i },
    { key: 'validUntil', re: /(?:Valid\s*Until|Expiry\s*Date|Geçerlilik\s*Tarihi)\s*[:]\s*(\d{4}-\d{2}-\d{2})/i },
    { key: 'grossWeightKg', re: /(?:Gross\s*Weight|Brüt\s*Ağırlık|Bruttogewicht)\s*[:]\s*([0-9]+(?:\.[0-9]+)?)\s*(?:kg)?/i },
  ];

  const seen = new Set<string>();
  lines.forEach((line, idx) => {
    for (const pat of patterns) {
      if (seen.has(pat.key)) continue;
      const m = pat.re.exec(line);
      if (m && m[1]) {
        seen.add(pat.key);
        const val = m[1].trim();
        fields.push({
          fieldKey: pat.key,
          rawText: line.slice(0, 500),
          normalizedValue: (pat.normalize ? pat.normalize(val) : val).slice(0, 500),
          pageNumber: 1,
          sourceRegion: `line:${idx + 1}`,
          extractionMethod: method,
          engineConfidence: null,
        });
      }
    }
  });

  if (fields.length === 0 && lines.length > 0) {
    fields.push({
      fieldKey: 'documentSummary',
      rawText: lines.slice(0, 4).join(' | ').slice(0, 500),
      normalizedValue: lines[0].slice(0, 500),
      pageNumber: 1,
      sourceRegion: 'line:1',
      extractionMethod: method,
      engineConfidence: null,
    });
  }

  return { detectedCategory, fields };
}

@Injectable()
export class DocumentExtractionProvider {
  private tesseractAvailableCache: boolean | null = null;

  constructor(@Optional() @Inject(CONFIG) private readonly config?: Config) {}

  isTesseractAvailable(): boolean {
    if (this.tesseractAvailableCache !== null) return this.tesseractAvailableCache;
    try {
      const res = spawnSync('tesseract', ['--version'], { timeout: 2000, stdio: 'ignore' });
      this.tesseractAvailableCache = res.status === 0;
    } catch {
      this.tesseractAvailableCache = false;
    }
    return this.tesseractAvailableCache;
  }

  async extract(params: {
    bytes: Uint8Array;
    mimeType: string;
    categoryHint?: DocumentCategory;
    input: StartExtractionInput;
  }): Promise<DocumentExtractionOutcome> {
    const { bytes, mimeType, categoryHint, input } = params;
    const isProd = this.config?.nodeEnv === 'production' || process.env.NODE_ENV === 'production';

    // Explicit fixture adapter ONLY in non-production and only when explicitly requested
    if (input.preferFixture) {
      if (isProd) {
        return {
          providerId: 'FIXTURE_EXTRACTION',
          modelVersion: 'fixture-v1',
          status: 'BLOCKED_ENGINE_UNAVAILABLE',
          detectedCategory: null,
          rawText: null,
          pageCount: 0,
          errorCode: 'FIXTURE_DISABLED_IN_PRODUCTION',
          fields: [],
        };
      }
      return this.runFixtureAdapter(input.fixtureScenario ?? (categoryHint === 'CMR' ? 'CMR_STANDARD' : 'FUEL_INVOICE'));
    }

    // 1. Text-based PDF extraction FIRST (no unnecessary rasterization!)
    if (mimeType === 'application/pdf') {
      try {
        const pdfResult = extractPdfText(
          bytes,
          (compressed, maxOutputBytes) => new Uint8Array(inflateSync(compressed, { maxOutputLength: maxOutputBytes })),
        );
        if (pdfResult.rawText.trim().length > 0) {
          const parsed = parseKeyValueLines(pdfResult.rawText, 'PDF_TEXT_STREAM');
          return {
            providerId: 'PDF_TEXT_EXTRACTOR',
            modelVersion: 'pdf-cmap-v1',
            status: 'NEEDS_REVIEW',
            detectedCategory: parsed.detectedCategory ?? categoryHint ?? null,
            rawText: pdfResult.rawText,
            pageCount: pdfResult.pageCount,
            errorCode: null,
            fields: parsed.fields,
          };
        }
      } catch (err) {
        if (err instanceof PdfParserLimitError) {
          return {
            providerId: 'PDF_TEXT_EXTRACTOR',
            modelVersion: 'pdf-cmap-v1',
            status: 'FAILED',
            detectedCategory: null,
            rawText: null,
            pageCount: 0,
            errorCode: err.code,
            fields: [],
          };
        }
        throw err;
      }
    }

    // 2. Plain UTF-8 text documents
    if (mimeType === 'text/plain') {
      const rawText = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
      const parsed = parseKeyValueLines(rawText, 'PLAIN_TEXT_PARSER');
      return {
        providerId: 'PLAIN_TEXT_EXTRACTOR',
        modelVersion: 'plain-text-v1',
        status: rawText.trim().length > 0 ? 'NEEDS_REVIEW' : 'FAILED',
        detectedCategory: parsed.detectedCategory ?? categoryHint ?? null,
        rawText,
        pageCount: 1,
        errorCode: rawText.trim().length > 0 ? null : 'EMPTY_TEXT_DOCUMENT',
        fields: parsed.fields,
      };
    }

    // 3. LocalOcrAdapter for raster images or scanned PDFs without embedded text
    if (!this.isTesseractAvailable()) {
      return {
        providerId: 'LOCAL_TESSERACT_OCR',
        modelVersion: 'tesseract-unconfigured',
        status: 'BLOCKED_ENGINE_UNAVAILABLE',
        detectedCategory: null,
        rawText: null,
        pageCount: mimeType === 'application/pdf' ? 1 : 1,
        errorCode: 'OCR_ENGINE_UNAVAILABLE',
        fields: [],
      };
    }

    // Tesseract binary present: return honest engine-needs-external-runner or unimplemented without faking confidence
    return {
      providerId: 'LOCAL_TESSERACT_OCR',
      modelVersion: 'tesseract-cli-v1',
      status: 'BLOCKED_ENGINE_UNAVAILABLE',
      detectedCategory: null,
      rawText: null,
      pageCount: 1,
      errorCode: 'OCR_ENGINE_UNAVAILABLE',
      fields: [],
    };
  }

  private runFixtureAdapter(
    scenario: NonNullable<StartExtractionInput['fixtureScenario']>,
  ): DocumentExtractionOutcome {
    if (scenario === 'CMR_STANDARD') {
      const rawText = 'CMR No: CMR-FIX-2026-001\nGross Weight: 18500 kg';
      return {
        providerId: 'FIXTURE_EXTRACTION',
        modelVersion: 'fixture-v1',
        status: 'NEEDS_REVIEW',
        detectedCategory: 'CMR',
        rawText,
        pageCount: 1,
        errorCode: null,
        fields: [
          {
            fieldKey: 'cmrNumber',
            rawText: 'CMR No: CMR-FIX-2026-001',
            normalizedValue: 'CMR-FIX-2026-001',
            pageNumber: 1,
            sourceRegion: 'fixture:header',
            extractionMethod: 'FIXTURE_DEMO',
            engineConfidence: null,
          },
          {
            fieldKey: 'grossWeightKg',
            rawText: 'Gross Weight: 18500 kg',
            normalizedValue: '18500',
            pageNumber: 1,
            sourceRegion: 'fixture:box11',
            extractionMethod: 'FIXTURE_DEMO',
            engineConfidence: null,
          },
        ],
      };
    }
    if (scenario === 'DRIVER_LICENSE') {
      return {
        providerId: 'FIXTURE_EXTRACTION',
        modelVersion: 'fixture-v1',
        status: 'NEEDS_REVIEW',
        detectedCategory: 'DRIVER_LICENSE',
        rawText: 'Driver License CE · Valid Until: 2029-06-30',
        pageCount: 1,
        errorCode: null,
        fields: [
          {
            fieldKey: 'validUntil',
            rawText: 'Valid Until: 2029-06-30',
            normalizedValue: '2029-06-30',
            pageNumber: 1,
            sourceRegion: 'fixture:4b',
            extractionMethod: 'FIXTURE_DEMO',
            engineConfidence: null,
          },
        ],
      };
    }
    if (scenario === 'ADR_CERT') {
      return {
        providerId: 'FIXTURE_EXTRACTION',
        modelVersion: 'fixture-v1',
        status: 'NEEDS_REVIEW',
        detectedCategory: 'ADR_CERTIFICATE',
        rawText: 'ADR Certificate · Valid Until: 2028-12-31',
        pageCount: 1,
        errorCode: null,
        fields: [
          {
            fieldKey: 'validUntil',
            rawText: 'Valid Until: 2028-12-31',
            normalizedValue: '2028-12-31',
            pageNumber: 1,
            sourceRegion: 'fixture:expiry',
            extractionMethod: 'FIXTURE_DEMO',
            engineConfidence: null,
          },
        ],
      };
    }

    // FUEL_INVOICE default
    return {
      providerId: 'FIXTURE_EXTRACTION',
      modelVersion: 'fixture-v1',
      status: 'NEEDS_REVIEW',
      detectedCategory: 'FUEL_RECEIPT',
      rawText: 'Issuer: Demo Fuel Station GmbH\nInvoice No: FUEL-2026-8841\nInvoice Date: 2026-12-10\nCurrency: EUR\nNet Amount: 400.00\nTax Amount: 76.00\nGross Amount: 476.00\nFuel Litres: 250.00',
      pageCount: 1,
      errorCode: null,
      fields: [
        { fieldKey: 'issuerName', rawText: 'Issuer: Demo Fuel Station GmbH', normalizedValue: 'Demo Fuel Station GmbH', pageNumber: 1, sourceRegion: 'fixture:1', extractionMethod: 'FIXTURE_DEMO', engineConfidence: null },
        { fieldKey: 'invoiceNumber', rawText: 'Invoice No: FUEL-2026-8841', normalizedValue: 'FUEL-2026-8841', pageNumber: 1, sourceRegion: 'fixture:2', extractionMethod: 'FIXTURE_DEMO', engineConfidence: null },
        { fieldKey: 'invoiceDate', rawText: 'Invoice Date: 2026-12-10', normalizedValue: '2026-12-10', pageNumber: 1, sourceRegion: 'fixture:3', extractionMethod: 'FIXTURE_DEMO', engineConfidence: null },
        { fieldKey: 'currency', rawText: 'Currency: EUR', normalizedValue: 'EUR', pageNumber: 1, sourceRegion: 'fixture:4', extractionMethod: 'FIXTURE_DEMO', engineConfidence: null },
        { fieldKey: 'netAmount', rawText: 'Net Amount: 400.00', normalizedValue: '400.00', pageNumber: 1, sourceRegion: 'fixture:5', extractionMethod: 'FIXTURE_DEMO', engineConfidence: null },
        { fieldKey: 'taxAmount', rawText: 'Tax Amount: 76.00', normalizedValue: '76.00', pageNumber: 1, sourceRegion: 'fixture:6', extractionMethod: 'FIXTURE_DEMO', engineConfidence: null },
        { fieldKey: 'grossAmount', rawText: 'Gross Amount: 476.00', normalizedValue: '476.00', pageNumber: 1, sourceRegion: 'fixture:7', extractionMethod: 'FIXTURE_DEMO', engineConfidence: null },
        { fieldKey: 'fuelLitres', rawText: 'Fuel Litres: 250.00', normalizedValue: '250.00', pageNumber: 1, sourceRegion: 'fixture:8', extractionMethod: 'FIXTURE_DEMO', engineConfidence: null },
      ],
    };
  }
}
