import { createHash } from 'node:crypto';
import { z } from 'zod';

export type PublicBenchmarkSource = 'TUIK_ROAD_FREIGHT' | 'EUROSTAT_ROAD_GO_TA' | 'KGM_TRAFFIC_SUMMARY';

export interface ExternalBenchmarkRecord {
  fingerprint: string;
  sourceId: PublicBenchmarkSource;
  datasetVersion: string;
  periodMonth: string; // YYYY-MM-01
  regionCode: string;
  commodityCode: string | null;
  metricName: string;
  metricValue: string | null; // Decimal string or null for suppressed/unavailable
  unit: string;
  license: string;
  sourceUrl: string;
  dataKind: 'EXTERNAL_BENCHMARK';
}

export const benchmarkImportSchema = z.strictObject({
  sourceId: z.enum(['TUIK_ROAD_FREIGHT', 'EUROSTAT_ROAD_GO_TA', 'KGM_TRAFFIC_SUMMARY']),
  datasetVersion: z.string().trim().min(1).max(40),
  sourceUrl: z
    .string()
    .trim()
    .url()
    .max(500)
    .refine((v) => v.startsWith('https://'), { message: 'Yalnızca HTTPS kaynak URL kabul edilir.' }),
  rows: z
    .array(
      z.strictObject({
        period: z.string().trim().regex(/^\d{4}(?:-(?:0[1-9]|1[0-2]))?(?:-\d{2})?$/),
        regionCode: z.string().trim().min(2).max(20).regex(/^[A-Z0-9_-]+$/i),
        commodityCode: z.string().trim().max(40).regex(/^[A-Z0-9._-]+$/i).nullable().optional(),
        metricName: z.string().trim().min(2).max(60),
        value: z.union([z.string().max(40), z.number().finite(), z.null()]),
        unit: z.string().trim().min(1).max(24),
      }),
    )
    .min(1)
    .max(500),
});

export type BenchmarkImportPayload = z.infer<typeof benchmarkImportSchema>;

const SOURCE_LICENSES: Record<PublicBenchmarkSource, string> = {
  TUIK_ROAD_FREIGHT: 'TÜİK Açık Veri · Kaynak gösterilerek kullanım (EXTERNAL_BENCHMARK)',
  EUROSTAT_ROAD_GO_TA: 'CC-BY-4.0 · © European Union / Eurostat (EXTERNAL_BENCHMARK)',
  KGM_TRAFFIC_SUMMARY: 'KGM Kamu Açık İstatistik Özeti (EXTERNAL_BENCHMARK)',
};

function normalizeMonth(period: string): string {
  if (/^\d{4}$/.test(period)) return `${period}-01-01`;
  if (/^\d{4}-\d{2}$/.test(period)) return `${period}-01`;
  return `${period.slice(0, 7)}-01`;
}

function parseStrictNumeric(raw: string | number | null): string | null {
  if (raw === null) return null;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return null;
    return String(raw);
  }
  const cleaned = raw.trim();
  // Eurostat / TÜİK missing/confidential flags MUST remain null (never coerced to 0)
  if (!cleaned || /^[:.\-cbupsn]+$/i.test(cleaned)) return null;
  const normalized = cleaned.replace(',', '.');
  if (!/^-?\d+(?:\.\d{1,6})?$/.test(normalized)) return null;
  return normalized;
}

export function adaptPublicBenchmarkPayload(payload: BenchmarkImportPayload): ExternalBenchmarkRecord[] {
  const license = SOURCE_LICENSES[payload.sourceId];
  const seen = new Set<string>();
  const out: ExternalBenchmarkRecord[] = [];
  for (const row of payload.rows) {
    const periodMonth = normalizeMonth(row.period);
    const regionCode = row.regionCode.toUpperCase();
    const commodityCode = row.commodityCode ? row.commodityCode.toUpperCase() : null;
    const metricName = row.metricName.trim();
    const metricValue = parseStrictNumeric(row.value);
    const unit = row.unit.trim();
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify([
          payload.sourceId,
          payload.datasetVersion,
          periodMonth,
          regionCode,
          commodityCode,
          metricName,
          unit,
        ]),
      )
      .digest('hex');
    if (seen.has(fingerprint)) continue;
    seen.add(fingerprint);
    out.push({
      fingerprint,
      sourceId: payload.sourceId,
      datasetVersion: payload.datasetVersion,
      periodMonth,
      regionCode,
      commodityCode,
      metricName,
      metricValue,
      unit,
      license,
      sourceUrl: payload.sourceUrl,
      dataKind: 'EXTERNAL_BENCHMARK',
    });
  }
  return out;
}
