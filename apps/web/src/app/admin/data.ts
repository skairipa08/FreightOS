export type Flow = {
  bucket: string;
  oc: string;
  dc: string;
  origin: string;
  destination: string;
  product: string;
  vehicle: string | null;
  mode: string;
  currency: string;
  n: number;
  known: number;
  kg: number | null;
  offers: number;
  matched: number;
  started: number;
  delivered: number;
  cancelled: number;
  rate: string | null;
  minutes: number | null;
};
export type Snapshot = {
  status: 'LIVE' | 'DEMO';
  asOf: string;
  truncated: boolean;
  rows: Flow[];
  totals: Record<string, number>;
  events: { kind: string; createdAt: string }[];
  finance: { kind: string; currency: string; _sum: { amount: string } }[];
  gates?: { liveData: boolean; environment: string };
  fleet?: { type: string; status: string; _count: number }[];
  cases?: { status: string; _count: number }[];
  costs?: {
    category: string;
    currency: string | null;
    basis: string;
    amount: string | null;
  }[];
  reconciled?: {
    currency: string;
    basis: string;
    n: number;
    estimated: string;
    actual: string;
    profit: string;
    mae: string;
  }[];
  providers: {
    providerId: string;
    status: string;
    _avg: { latencyMs: number };
    _count: number;
  }[];
};
export const sum = (rows: Flow[]) => rows.reduce((n, r) => n + r.n, 0);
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
const paths = [
  'İstanbul|Ankara',
  'Kocaeli|İzmir',
  'Bursa|Konya',
  'İzmir|Antalya',
  'Ankara|Samsun',
  'Mersin|Gaziantep',
  'Konya|Adana',
  'Kayseri|İstanbul',
  'Samsun|Trabzon',
  'Gaziantep|Diyarbakır',
  'Tekirdağ|Bursa',
  'Antalya|Mersin',
  'Ankara|Erzurum',
  'Van|Kayseri',
  'Eskişehir|Ankara',
  'Trabzon|Erzurum',
  'Adana|İstanbul',
  'Denizli|İzmir',
];
export function sample(): Snapshot {
  const rows = paths.flatMap((path, i) =>
    Array.from({ length: 24 }, (_, m) => {
      const [origin, destination] = path.split('|');
      const n = Math.round(
        8 + (19 - i) * (1.5 + Math.sin(m * 0.7 + i) * 0.65) + m * 0.32,
      );
      return {
        origin,
        destination,
        oc: 'TR',
        dc: 'TR',
        bucket: new Date(Date.UTC(2024, m, 1)).toISOString().slice(0, 10),
        n,
        known: n,
        kg: n * (7300 + i * 350),
        mode: i % 3 ? 'FTL' : 'LTL',
        product: ['Metal', 'Tekstil', 'Tahıl', 'Yaş meyve ve sebze'][i % 4],
        vehicle: ['TRACTOR', 'RIGID', 'VAN'][i % 3],
        offers: n * 2,
        matched: n - 5,
        started: n - 6,
        delivered: n - 7,
        cancelled: 2,
        rate: String(13000 + i * 710),
        currency: 'TRY',
        minutes: 30 + i * 6,
      };
    }),
  );
  const total = (key: 'n' | 'offers' | 'started' | 'delivered' | 'cancelled') =>
    rows.reduce((a, b) => a + b[key], 0);
  return {
    status: 'DEMO',
    asOf: '2025-12-31T20:00:00Z',
    truncated: false,
    rows,
    totals: {
      Üyeler: 832,
      Sürücüler: 468,
      Araçlar: 625,
      İlanlar: total('n'),
      Teklifler: total('offers'),
      Seferler: total('started'),
      Teslimler: total('delivered'),
      İptaller: total('cancelled'),
      'Açık talepler': 16,
      'Doğrulama incelemeleri': 32,
      Mutabakatlar: 291,
      'Eşleştirme istekleri': 906,
    },
    events: [
      'Teklif alındı · İstanbul → Ankara',
      'Teslim edildi · Konya → Adana',
      'İlan iptal edildi · Tekirdağ → Bursa',
      'Yük eşleşti · Mersin → Gaziantep',
      'Doğrulama talebi',
      'Sefer başladı · İzmir → Antalya',
    ].map((kind, i) => ({
      kind,
      createdAt: new Date(Date.UTC(2025, 11, 31, 19, 59 - i * 4)).toISOString(),
    })),
    finance: [],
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
  const url = URL.createObjectURL(
    new Blob(
      [
        '\ufeff',
        [Object.keys(rows[0]), ...rows.map((r) => Object.values(r))]
          .map((line) => line.map(cell).join(';'))
          .join('\r\n'),
      ],
      { type: 'text/csv;charset=utf-8' },
    ),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = 'freightos-fie-v1.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
