export type MetricMode = 'count' | 'tonnes';
export type StageKey =
  | ''
  | 'ADVERTISED'
  | 'MATCHED'
  | 'PICKED_UP'
  | 'PARTIAL_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export type Flow = {
  bucket: string;
  oc: string;
  dc: string;
  origin: string;
  destination: string;
  originDistrict?: string;
  destinationDistrict?: string;
  originOsb?: string;
  destinationOsb?: string;
  categoryCode?: string;
  productCode?: string;
  product: string;
  vehicle: string | null;
  mode: string;
  currency: string;
  n: number;
  known: number;
  kg: number | null;
  offers: number;
  matched: number;
  matchedKg?: number | null;
  started: number;
  pickedUpKg?: number | null;
  partialDelivered?: number;
  partialDeliveredKg?: number | null;
  delivered: number;
  deliveredKg?: number | null;
  cancelled: number;
  cancelledKg?: number | null;
  rate: string | null;
  minutes: number | null;
  distinctOrgs?: number;
};

export type StageSummary = {
  stage: string;
  eventMonthCount: number;
  count: number;
  knownWeightCount: number;
  knownKg: number | null;
  tonnes: number | null;
};

export type ProfileEntry = {
  name: string;
  outboundCount: number;
  outboundKg: number;
  inboundCount: number;
  inboundKg: number;
  totalCount: number;
  totalKg: number;
  sharePct: number;
};

export type CoverageMetadata = {
  windowStart: string;
  windowEnd: string;
  page: number;
  limit: number;
  totalMatchingCells: number;
  returnedCells: number;
  truncated: boolean;
  suppressedCells: number | null;
  suppressedListings: number | null;
  hasSuppressedData?: boolean;
  knownWeightCount: number;
  unknownWeightCount: number;
  weightCoveragePct: number | null;
  distinctDistrictCount: number;
  distinctOsbCount: number;
  differencingProtected?: boolean;
  privacyModel?: string;
  minOrgThreshold?: number;
  minListingThreshold: number;
  dataStatus: 'LIVE' | 'PARTIAL' | 'UNAVAILABLE';
  notes: string[];
};

export type PipelineStatus = {
  freshnessState: 'FRESH' | 'LAGGING' | 'STALE' | 'DEGRADED';
  pendingOutboxBuckets: number;
  failedOutboxBuckets: number;
  pendingClassificationEvents: number;
  oldestPendingAt: string | null;
  oldestPendingAgeMinutes?: number | null;
  lastSuccessAt: string | null;
  heartbeatAgeMinutes?: number | null;
  lastError?: string | null;
};

export type BenchmarkRow = {
  sourceId: string;
  datasetVersion: string;
  periodMonth: string;
  regionCode: string;
  commodityCode: string | null;
  metricName: string;
  metricValue: string | null;
  unit: string;
  license: string;
  sourceUrl: string;
};

export type GpsObservation = {
  id: string;
  tripId: string;
  eventType: string;
  occurredAt: string;
  lat: number;
  lng: number;
  accuracyM: number | null;
  ageMinutes: number;
  freshness: 'FRESH' | 'STALE';
};

export type Snapshot = {
  status: 'LIVE' | 'DEMO' | 'UNAVAILABLE';
  scope?: 'TENANT_ISOLATED' | 'PLATFORM_AGGREGATED';
  asOf: string;
  truncated: boolean;
  rows: Flow[];
  stageTotals?: StageSummary[];
  profiles?: {
    cities: ProfileEntry[];
    districts: ProfileEntry[];
    osbs: ProfileEntry[];
    commodities: Array<{
      categoryCode: string;
      productCode: string;
      label: string;
      count: number;
      knownKg: number | null;
      sharePct: number;
    }>;
  };
  coverage?: CoverageMetadata;
  pipeline?: PipelineStatus;
  seasonality?: Array<{ bucket: string; count: number; declaredKg: number | null; measuredKg: number | null }>;
  taxonomy?: {
    version: string;
    categoryCount: number;
    subcategoryCount: number;
    categories: Array<{ code: string; name: string }>;
  };
  totals: Record<string, number>;
  events: { kind: string; createdAt: string }[];
  finance: { kind: string; currency: string; _sum: { amount: string } }[];
  platformFinance?: {
    receivables: Array<{ status: string; currency: string; amount: string | null; count: number }>;
    payments: Array<{ currency: string; amount: string | null; count: number }>;
    supplierBills: Array<{ status: string; currency: string; billedMinor: string | null; varianceMinor: string | null; count: number }>;
    saasMetrics: { mrr: null; arr: null; cac: null; ltv: null; status: string };
  };
  gates?: {
    liveData: boolean;
    environment: string;
    taxonomyVersion?: string;
    platformScopeConfigured?: boolean;
  };
  fleet?: { type: string; status: string; _count: number }[];
  cases?: { status: string; _count: number }[];
  verifications?: { status: string; _count: number }[];
  disputes?: { status: string; _count: number }[];
  approvals?: { state: string; _count: number }[];
  syncRuns?: Array<{
    providerId: string;
    status: string;
    freshnessStatus: string;
    finishedAt: string;
    durationMs: number;
    recordsPersisted: number;
    recordsRejected: number;
  }>;
  costs?: {
    category: string;
    currency: string | null;
    basis: string;
    amount: string | null;
  }[];
  reconciled?: {
    currency: string;
    basis: string;
    engineVersion?: string;
    n: number;
    completeCount?: number;
    incompleteCount?: number;
    waitingCount?: number;
    fxAdjustedCount?: number;
    estimated: string | null;
    actual: string | null;
    profit?: string | null;
    mae: string | null;
    bias?: string | null;
  }[];
  providers: {
    providerId: string;
    status: string;
    _avg: { latencyMs: number };
    _count: number;
  }[];
};

export const STAGE_LABELS: Record<string, string> = {
  ADVERTISED: 'Yayınlandı',
  MATCHED: 'Eşleşti',
  PICKED_UP: 'Alındı / Yolda',
  PARTIAL_DELIVERY: 'Kısmi teslim',
  DELIVERED: 'Teslim edildi',
  CANCELLED: 'İptal edildi',
};

export const sum = (rows: Flow[]) => rows.reduce((n, r) => n + r.n, 0);
export const sumTonnes = (rows: Flow[]) =>
  Math.round((rows.reduce((n, r) => n + (r.kg ?? 0), 0) / 1000) * 10) / 10;

export const metricValue = (r: Flow, mode: MetricMode): number =>
  mode === 'tonnes' ? (r.kg ?? 0) / 1000 : r.n;

export const sumMetric = (rows: Flow[], mode: MetricMode): number =>
  mode === 'tonnes' ? sumTonnes(rows) : sum(rows);

export function forecast(series: number[]) {
  if (series.length < 12 || series.some((n) => n < 5)) return null;
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  const errors = series
    .slice(6)
    .map((actual, i) => Math.abs(actual - mean(series.slice(i, i + 6))));
  const mae = mean(errors);
  return {
    next: Math.round(mean(series.slice(-6))),
    mae: Math.round(mae),
    tests: errors.length,
  };
}

const DEMO_PATHS: Array<{
  origin: string;
  destination: string;
  originDistrict: string;
  destinationDistrict: string;
  originOsb: string;
  destinationOsb: string;
  categoryCode: string;
  productCode: string;
  product: string;
  mode: 'FTL' | 'LTL';
  vehicle: 'TRACTOR' | 'RIGID' | 'VAN';
  avgKg: number;
  rate: number;
}> = [
  { origin: 'İstanbul', destination: 'Ankara', originDistrict: 'Başakşehir', destinationDistrict: 'Sincan', originOsb: 'İkitelli OSB', destinationOsb: 'Ankara OSB', categoryCode: 'OTOMOTIV', productCode: 'OTOMOTIV.FREN', product: 'Otomotiv ve mekanik parçalar · Fren sistemleri', mode: 'FTL', vehicle: 'TRACTOR', avgKg: 14200, rate: 19500 },
  { origin: 'Balıkesir', destination: 'İstanbul', originDistrict: 'Ayvalık', destinationDistrict: 'Tuzla', originOsb: 'Ayvalık Gıda', destinationOsb: 'Tuzla OSB', categoryCode: 'ZEYTINYAGI', productCode: 'ZEYTINYAGI.SIZMA', product: 'Zeytinyağı · Natürel sızma zeytinyağı', mode: 'FTL', vehicle: 'TRACTOR', avgKg: 18500, rate: 16200 },
  { origin: 'Bursa', destination: 'İzmir', originDistrict: 'Gemlik', destinationDistrict: 'Kemalpaşa', originOsb: 'Gemlik OSB', destinationOsb: 'Kemalpaşa OSB', categoryCode: 'ZEYTIN', productCode: 'ZEYTIN.SIYAH', product: 'Zeytin · Siyah sofralık zeytin', mode: 'LTL', vehicle: 'RIGID', avgKg: 7600, rate: 12800 },
  { origin: 'Bursa', destination: 'Konya', originDistrict: 'Nilüfer', destinationDistrict: 'Selçuklu', originOsb: 'Bursa OSB', destinationOsb: 'Konya OSB', categoryCode: 'OTOMOTIV', productCode: 'OTOMOTIV.DISLI_MIL', product: 'Otomotiv ve mekanik parçalar · Dişli, mil ve hidrolik parça', mode: 'FTL', vehicle: 'TRACTOR', avgKg: 15800, rate: 17400 },
  { origin: 'Kocaeli', destination: 'İzmir', originDistrict: 'Gebze', destinationDistrict: 'Aliağa', originOsb: 'GOSB', destinationOsb: 'Aliağa OSB', categoryCode: 'KIMYA', productCode: 'KIMYA.PLASTIK_GRANUL', product: 'Kimyasallar ve plastik · Plastik hammadde ve granül', mode: 'FTL', vehicle: 'TRACTOR', avgKg: 21000, rate: 21200 },
  { origin: 'İzmir', destination: 'Antalya', originDistrict: 'Torbalı', destinationDistrict: 'Döşemealtı', originOsb: 'Torbalı OSB', destinationOsb: 'Antalya OSB', categoryCode: 'GIDA', productCode: 'GIDA.KONSERVE', product: 'Gıda ve içecek · Konserve, salça ve turşu', mode: 'FTL', vehicle: 'TRACTOR', avgKg: 16400, rate: 15800 },
  { origin: 'Ankara', destination: 'Samsun', originDistrict: 'OSTİM', destinationDistrict: 'Tekkeköy', originOsb: 'OSTİM OSB', destinationOsb: 'Samsun OSB', categoryCode: 'MAKINE', productCode: 'MAKINE.CNC', product: 'Makine ve ekipman · CNC ve takım tezgâhları', mode: 'FTL', vehicle: 'TRACTOR', avgKg: 13200, rate: 18400 },
  { origin: 'Mersin', destination: 'Gaziantep', originDistrict: 'Akdeniz', destinationDistrict: 'Şehitkamil', originOsb: 'Mersin Liman', destinationOsb: 'Gaziantep OSB', categoryCode: 'TARIM', productCode: 'TARIM.NARENCIYE', product: 'Tarım ve hayvancılık · Narenciye', mode: 'FTL', vehicle: 'TRACTOR', avgKg: 19200, rate: 14100 },
  { origin: 'Konya', destination: 'Adana', originDistrict: 'Karatay', destinationDistrict: 'Sarıçam', originOsb: 'Konya OSB', destinationOsb: 'Adana HOSB', categoryCode: 'TARIM', productCode: 'TARIM.BUGDAY', product: 'Tarım ve hayvancılık · Buğday', mode: 'FTL', vehicle: 'TRACTOR', avgKg: 22400, rate: 13900 },
  { origin: 'Kayseri', destination: 'İstanbul', originDistrict: 'Melikgazi', destinationDistrict: 'Esenyurt', originOsb: 'Kayseri OSB', destinationOsb: 'Esenyurt OSB', categoryCode: 'ELEKTRONIK', productCode: 'ELEKTRONIK.BEYAZ_ESYA', product: 'Elektronik ve elektrik · Beyaz eşya ve iklimlendirme', mode: 'FTL', vehicle: 'TRACTOR', avgKg: 11800, rate: 22600 },
  { origin: 'Denizli', destination: 'İzmir', originDistrict: 'Merkezefendi', destinationDistrict: 'Bornova', originOsb: 'Denizli OSB', destinationOsb: 'Atatürk OSB', categoryCode: 'TEKSTIL', productCode: 'TEKSTIL.EV_TEKSTILI', product: 'Tekstil ve hazır giyim · Ev tekstili ve havlu', mode: 'LTL', vehicle: 'RIGID', avgKg: 6400, rate: 9400 },
  { origin: 'Hatay', destination: 'Ankara', originDistrict: 'İskenderun', destinationDistrict: 'Polatlı', originOsb: 'İskenderun OSB', destinationOsb: 'Polatlı OSB', categoryCode: 'METAL', productCode: 'METAL.CELIK_SAC', product: 'Metal ve maden · Çelik sac ve rulo', mode: 'FTL', vehicle: 'TRACTOR', avgKg: 23500, rate: 23800 },
  { origin: 'Eskişehir', destination: 'Bursa', originDistrict: 'Odunpazarı', destinationDistrict: 'İnegöl', originOsb: 'Eskişehir OSB', destinationOsb: 'İnegöl OSB', categoryCode: 'INSAAT', productCode: 'INSAAT.SERAMIK', product: 'İnşaat ve yapı · Seramik, fayans ve vitrifiye', mode: 'FTL', vehicle: 'TRACTOR', avgKg: 20100, rate: 11200 },
  { origin: 'Tekirdağ', destination: 'İstanbul', originDistrict: 'Çorlu', destinationDistrict: 'Hadımköy', originOsb: 'Çorlu OSB', destinationOsb: 'Hadımköy OSB', categoryCode: 'AMBALAJ', productCode: 'AMBALAJ.KARTON', product: 'Ambalaj ve kâğıt · Karton koli ve oluklu mukavva', mode: 'LTL', vehicle: 'VAN', avgKg: 3200, rate: 6900 },
  { origin: 'Gaziantep', destination: 'Diyarbakır', originDistrict: 'Şehitkamil', destinationDistrict: 'Bağlar', originOsb: 'Gaziantep OSB', destinationOsb: 'Diyarbakır OSB', categoryCode: 'GIDA', productCode: 'GIDA.UN_MAKARNA', product: 'Gıda ve içecek · Un, makarna ve irmik', mode: 'FTL', vehicle: 'TRACTOR', avgKg: 19600, rate: 12500 },
  { origin: 'Samsun', destination: 'Trabzon', originDistrict: 'Tekkeköy', destinationDistrict: 'Ortahisar', originOsb: 'Samsun OSB', destinationOsb: 'Trabzon OSB', categoryCode: 'INSAAT', productCode: 'INSAAT.CIMENTO', product: 'İnşaat ve yapı · Çimento ve bağlayıcılar', mode: 'FTL', vehicle: 'TRACTOR', avgKg: 22000, rate: 13100 },
];

export function sample(): Snapshot {
  const rows: Flow[] = DEMO_PATHS.flatMap((p, i) =>
    Array.from({ length: 24 }, (_, m) => {
      const n = Math.round(
        9 + (DEMO_PATHS.length - i) * (1.2 + Math.sin(m * 0.6 + i) * 0.5) + m * 0.28,
      );
      const kg = n * p.avgKg;
      const matched = Math.max(0, n - 4);
      const started = Math.max(0, n - 5);
      const delivered = Math.max(0, n - 6);
      const cancelled = 2;
      return {
        origin: p.origin,
        destination: p.destination,
        originDistrict: p.originDistrict,
        destinationDistrict: p.destinationDistrict,
        originOsb: p.originOsb,
        destinationOsb: p.destinationOsb,
        categoryCode: p.categoryCode,
        productCode: p.productCode,
        product: p.product,
        oc: 'TR',
        dc: 'TR',
        bucket: new Date(Date.UTC(2024, m, 1)).toISOString().slice(0, 10),
        n,
        known: n,
        kg,
        mode: p.mode,
        vehicle: p.vehicle,
        offers: n * 2,
        matched,
        matchedKg: matched * p.avgKg,
        started,
        pickedUpKg: started * p.avgKg,
        partialDelivered: 1,
        partialDeliveredKg: Math.round(p.avgKg * 0.5),
        delivered,
        deliveredKg: delivered * p.avgKg,
        cancelled,
        cancelledKg: cancelled * p.avgKg,
        rate: String(p.rate),
        currency: 'TRY',
        minutes: 28 + i * 5,
      };
    }),
  );

  const stageTotal = (
    stage: string,
    cntKey: 'n' | 'matched' | 'started' | 'delivered' | 'cancelled',
    kgKey: 'kg' | 'matchedKg' | 'pickedUpKg' | 'deliveredKg' | 'cancelledKg',
  ): StageSummary => {
    const count = rows.reduce((a, b) => a + (b[cntKey] ?? 0), 0);
    const knownKg = rows.reduce((a, b) => a + (b[kgKey] ?? 0), 0);
    return {
      stage,
      eventMonthCount: 24,
      count,
      knownWeightCount: count,
      knownKg,
      tonnes: Math.round((knownKg / 1000) * 10) / 10,
    };
  };

  return {
    status: 'DEMO',
    scope: 'TENANT_ISOLATED',
    asOf: '2025-12-31T20:00:00Z',
    truncated: false,
    rows,
    stageTotals: [
      stageTotal('ADVERTISED', 'n', 'kg'),
      stageTotal('MATCHED', 'matched', 'matchedKg'),
      stageTotal('PICKED_UP', 'started', 'pickedUpKg'),
      stageTotal('DELIVERED', 'delivered', 'deliveredKg'),
      stageTotal('CANCELLED', 'cancelled', 'cancelledKg'),
    ],
    coverage: {
      windowStart: '2024-01-01',
      windowEnd: '2025-12-31',
      page: 1,
      limit: 2000,
      totalMatchingCells: rows.length,
      returnedCells: rows.length,
      truncated: false,
      suppressedCells: 0,
      suppressedListings: 0,
      knownWeightCount: sum(rows),
      unknownWeightCount: 0,
      weightCoveragePct: 100,
      distinctDistrictCount: 16,
      distinctOsbCount: 16,
      minListingThreshold: 5,
      dataStatus: 'PARTIAL',
      notes: ['SYNTHETIC_DEMO_SAMPLE'],
    },
    taxonomy: {
      version: '2.0.0',
      categoryCount: 14,
      subcategoryCount: 128,
      categories: [
        { code: 'ZEYTINYAGI', name: 'Zeytinyağı' },
        { code: 'ZEYTIN', name: 'Zeytin' },
        { code: 'OTOMOTIV', name: 'Otomotiv ve mekanik parçalar' },
        { code: 'MAKINE', name: 'Makine ve ekipman' },
        { code: 'ELEKTRONIK', name: 'Elektronik ve elektrik' },
        { code: 'KIMYA', name: 'Kimyasallar ve plastik' },
        { code: 'INSAAT', name: 'İnşaat ve yapı' },
        { code: 'GIDA', name: 'Gıda ve içecek' },
        { code: 'TARIM', name: 'Tarım ve hayvancılık' },
        { code: 'TEKSTIL', name: 'Tekstil ve hazır giyim' },
        { code: 'METAL', name: 'Metal ve maden' },
        { code: 'AMBALAJ', name: 'Ambalaj ve kâğıt' },
      ],
    },
    totals: {
      Üyeler: 832,
      Sürücüler: 468,
      Araçlar: 625,
      İlanlar: sum(rows),
      Teklifler: rows.reduce((a, b) => a + b.offers, 0),
      Seferler: rows.reduce((a, b) => a + b.started, 0),
      Teslimler: rows.reduce((a, b) => a + b.delivered, 0),
      İptaller: rows.reduce((a, b) => a + b.cancelled, 0),
      'Açık talepler': 16,
      'Doğrulama incelemeleri': 32,
      Mutabakatlar: 291,
      'Eşleştirme istekleri': 906,
    },
    events: [
      'Teklif alındı · İstanbul → Ankara (Otomotiv)',
      'Teslim edildi · Balıkesir → İstanbul (Zeytinyağı)',
      'İlan iptal edildi · Tekirdağ → İstanbul (Ambalaj)',
      'Yük eşleşti · Bursa → Konya (Mekanik parça)',
      'Doğrulama talebi',
      'Sefer başladı · İzmir → Antalya (Gıda)',
    ].map((kind, i) => ({
      kind,
      createdAt: new Date(Date.UTC(2025, 11, 31, 19, 59 - i * 4)).toISOString(),
    })),
    finance: [],
    platformFinance: {
      receivables: [],
      payments: [],
      supplierBills: [],
      saasMetrics: { mrr: null, arr: null, cac: null, ltv: null, status: 'UNAVAILABLE' },
    },
    providers: [],
  };
}

export function download(rows: Flow[]) {
  if (!rows.length) return;
  const cell = (s: unknown) => {
    const v = String(s ?? '');
    return (
      '"' + (/^[\s]*[=+@-]/.test(v) ? "'" : '') + v.replaceAll('"', '""') + '"'
    );
  };
  const keys = Object.keys(rows[0]);
  const url = URL.createObjectURL(
    new Blob(
      [
        '\ufeff',
        [keys, ...rows.map((r) => keys.map((k) => (r as Record<string, unknown>)[k]))]
          .map((line) => line.map(cell).join(';'))
          .join('\r\n'),
      ],
      { type: 'text/csv;charset=utf-8' },
    ),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = 'freightos-fie-v2.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
