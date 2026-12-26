import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  classifyCommodity,
  COMMODITY_CATEGORIES,
  COMMODITY_TAXONOMY,
  normalizeTr,
  TAXONOMY_VERSION,
  type DictionaryOverride,
} from '../src/fie-taxonomy';
import {
  adaptPublicBenchmarkPayload,
  benchmarkImportSchema,
} from '../src/fie-public-adapters';

test('Turkish commodity taxonomy has >= 100 subcategories across required sectors', () => {
  const realSubs = COMMODITY_TAXONOMY.filter((c) => c.code !== 'BILINMEYEN');
  assert.ok(realSubs.length >= 100, `Expected >= 100 subcategories, got ${realSubs.length}`);
  assert.ok(COMMODITY_CATEGORIES.length >= 12);

  // Unique codes
  assert.equal(new Set(COMMODITY_TAXONOMY.map((c) => c.code)).size, COMMODITY_TAXONOMY.length);

  // Required sectors deterministically classified with Turkish normalization
  assert.equal(classifyCommodity('Gıda', 'Natürel Sızma Zeytinyağı').code, 'ZEYTINYAGI.SIZMA');
  assert.equal(classifyCommodity('Tarım', 'Gemlik Siyah Zeytin').code, 'ZEYTIN.SIYAH');
  assert.equal(classifyCommodity('Otomotiv', 'Fren balatası ve disk').code, 'OTOMOTIV.FREN');
  assert.equal(classifyCommodity('Sanayi', 'CNC Torna Tezgâhı').code, 'MAKINE.CNC');
  assert.equal(classifyCommodity('Elektrik', 'Güneş Paneli GES').code, 'ELEKTRONIK.GUNES');
  assert.equal(classifyCommodity('Kimya', 'Polipropilen Granül').code, 'KIMYA.PLASTIK_GRANUL');
  assert.equal(classifyCommodity('Yapı', 'Seramik ve fayans').code, 'INSAAT.SERAMIK');
  assert.equal(classifyCommodity('İçecek', 'Dondurulmuş gıda').code, 'GIDA.DONDURULMUS');
  assert.equal(classifyCommodity('Tarım', 'İthal BUĞDAY').code, 'TARIM.BUGDAY');
  assert.equal(classifyCommodity('Tekstil', 'Denim kumaş topu').code, 'TEKSTIL.KUMAS');
  assert.equal(classifyCommodity('Sanayi', 'Çelik sac rulo').code, 'METAL.CELIK_SAC');
  assert.equal(classifyCommodity('Ambalaj', 'Oluklu mukavva koli').code, 'AMBALAJ.KARTON');
  assert.equal(classifyCommodity('Genel', 'Tamamen tanımsız xqz99').code, 'BILINMEYEN');

  // Turkish case folding (İ -> i, I -> ı)
  assert.equal(normalizeTr('İSTANBUL IĞDIR'), 'istanbul ığdır');

  // Reviewed dictionary override precedes deterministic rule
  const dict = new Map<string, DictionaryOverride>([
    [
      'sanayi',
      {
        term: 'Sanayi',
        productCode: 'ZEYTINYAGI.DOKME',
        product: 'Zeytinyağı · Dökme tanker zeytinyağı',
        revision: 3,
      },
    ],
  ]);
  const overridden = classifyCommodity('Sanayi', 'Çelik sac rulo', dict);
  assert.equal(overridden.source, 'DICTIONARY_EXACT');
  assert.equal(overridden.code, 'ZEYTINYAGI.DOKME');
  assert.equal(overridden.dictionaryRevision, 3);
  assert.equal(overridden.taxonomyVersion, TAXONOMY_VERSION);
});

test('public benchmark adapters preserve missing values, deduplicate and enforce HTTPS', () => {
  const parsed = benchmarkImportSchema.parse({
    sourceId: 'EUROSTAT_ROAD_GO_TA',
    datasetVersion: '2026-Q3',
    sourceUrl: 'https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/road_go_ta_tchg',
    rows: [
      { period: '2025-06', regionCode: 'TR', commodityCode: 'NST2007_GT01', metricName: 'tonnes', value: '12540.5', unit: 'thousand_t' },
      { period: '2025-06', regionCode: 'tr', commodityCode: 'nst2007_gt01', metricName: 'tonnes', value: '12540.5', unit: 'thousand_t' }, // duplicate
      { period: '2025-07', regionCode: 'TR', commodityCode: 'NST2007_GT01', metricName: 'tonnes', value: ':', unit: 'thousand_t' }, // confidential/missing
      { period: '2025-08', regionCode: 'DE', metricName: 'tonne_km', value: null, unit: 'million_tkm' },
    ],
  });

  const out = adaptPublicBenchmarkPayload(parsed);
  assert.equal(out.length, 3);
  assert.equal(out[0].dataKind, 'EXTERNAL_BENCHMARK');
  assert.equal(out[0].periodMonth, '2025-06-01');
  assert.equal(out[0].metricValue, '12540.5');
  assert.equal(out[1].metricValue, null, 'Eurostat ":" flag must stay null, never 0');
  assert.equal(out[2].metricValue, null);
  assert.match(out[0].license, /CC-BY-4\.0/);

  assert.throws(() =>
    benchmarkImportSchema.parse({
      sourceId: 'TUIK_ROAD_FREIGHT',
      datasetVersion: 'v1',
      sourceUrl: 'http://insecure.example.com/data',
      rows: [{ period: '2025', regionCode: 'TR', metricName: 't', value: 1, unit: 't' }],
    }),
  );
});
