import { useState } from 'react';
import {
  sumMetric,
  type BenchmarkRow,
  type Flow,
  type MetricMode,
  type ProfileEntry,
} from './data';

export function Intelligence({
  rows,
  asOf,
  select,
  org,
  demo,
  metricMode = 'count',
  categories = [],
  districts = [],
  osbs = [],
  benchmarks = [],
  onDictionarySaved,
}: {
  rows: Flow[];
  asOf: string;
  select: (s: string) => void;
  org: string;
  demo: boolean;
  metricMode?: MetricMode;
  categories?: Array<{ code: string; name: string }>;
  districts?: ProfileEntry[];
  osbs?: ProfileEntry[];
  benchmarks?: BenchmarkRow[];
  onDictionarySaved?: () => void;
}) {
  const [message, setMessage] = useState('');
  const monthly = new Map<string, Flow[]>();
  for (const row of rows) {
    const key = row.bucket.slice(0, 7);
    if (!monthly.has(key)) monthly.set(key, []);
    monthly.get(key)!.push(row);
  }
  const months = [...monthly.keys()].sort();
  const years = [...new Set(months.map((m) => m.slice(0, 4)))];
  const completed = months.filter((k) => k < asOf.slice(0, 7));
  const max = Math.max(1, ...completed.map((k) => sumMetric(monthly.get(k)!, metricMode)));
  const last = completed.at(-1);
  const peak = completed.find((k) => sumMetric(monthly.get(k)!, metricMode) === max);
  const priorKey = last ? String(Number(last.slice(0, 4)) - 1) + last.slice(4) : '';
  const prior = priorKey && completed.includes(priorKey) ? monthly.get(priorKey) : null;
  const lastVal = last ? sumMetric(monthly.get(last)!, metricMode) : 0;
  const priorVal = prior ? sumMetric(prior, metricMode) : 0;
  const yoy =
    prior && last && priorVal >= 5 && lastVal >= 5
      ? ((lastVal / priorVal - 1) * 100).toFixed(1) + '%'
      : 'UNAVAILABLE';
  const unit = metricMode === 'tonnes' ? 't' : 'ilan';

  const commodityGroups = new Map<string, { label: string; val: number }>();
  for (const r of rows) {
    const label = r.product;
    const prev = commodityGroups.get(label);
    const add = metricMode === 'tonnes' ? (r.kg ?? 0) / 1000 : r.n;
    if (prev) prev.val += add;
    else commodityGroups.set(label, { label, val: add });
  }
  const totalVal = Math.max(1, sumMetric(rows, metricMode));
  const topCommodities = Array.from(commodityGroups.values())
    .sort((a, b) => b.val - a.val)
    .slice(0, 8);

  const fallbackCategories = categories.length
    ? categories
    : [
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
      ];

  const defaultProducts = [
    'Zeytinyağı · Natürel sızma zeytinyağı',
    'Zeytin · Siyah sofralık zeytin',
    'Otomotiv ve mekanik parçalar · Otomotiv yedek parça (genel)',
    'Makine ve ekipman · Sanayi makinesi ve aksamı',
    'Elektronik ve elektrik · Elektrikli cihaz ve elektronik',
    'Kimyasallar ve plastik · Kimyasal ürünler (genel)',
    'İnşaat ve yapı · İnşaat malzemesi (genel)',
    'Gıda ve içecek · Kuru gıda ve market ürünleri',
    'Tarım ve hayvancılık · Yaş meyve',
    'Tekstil ve hazır giyim · Tekstil ürünleri (genel)',
    'Metal ve maden · Metal ürünleri (genel)',
    'Ambalaj ve kâğıt · Karton koli ve oluklu mukavva',
    'Bilinmeyen',
  ];

  return (
    <>
      <p>
        Mevsimsellik ({unit}) · kapalı dönemler{' '}
        <b>{peak ? 'Zirve ' + peak : 'UNAVAILABLE'}</b>
      </p>
      {years.map((y) => (
        <div key={y} className="season">
          <small>{y}</small>
          {Array.from({ length: 12 }, (_, i) => {
            const m = y + '-' + String(i + 1).padStart(2, '0');
            const val = sumMetric(monthly.get(m) ?? [], metricMode);
            return (
              <button
                key={m}
                title={`${m} · ${val ? `${Math.round(val)} ${unit}` : 'UNAVAILABLE'}`}
                disabled={!val}
                style={{
                  background:
                    'rgba(24,189,146,' + Math.min(0.75, (0.75 * val) / max) + ')',
                }}
                onClick={() => select(m + '-01')}
              >
                {i + 1}
              </button>
            );
          })}
        </div>
      ))}
      <p>
        {last ?? 'Dönem'} · Yıllık değişim (YoY)
        <b className={yoy === 'UNAVAILABLE' ? 'amber' : 'mint'}>{yoy}</b>
      </p>
      <p>
        Gözlenen toplam · güven sınırlı
        <b>
          {Math.round(sumMetric(rows, metricMode)).toLocaleString('tr-TR')} {unit}
        </b>
      </p>

      <details open>
        <summary>Ürün kırılımı ve payları ({fallbackCategories.length} ana kategori)</summary>
        {topCommodities.map((c) => (
          <p key={c.label}>
            <span>{c.label}</span>
            <b>
              {Math.round(c.val).toLocaleString('tr-TR')} {unit} ·{' '}
              {((c.val / totalVal) * 100).toFixed(1)}%
            </b>
          </p>
        ))}
      </details>

      {!!districts.length && (
        <details>
          <summary>İlçe profilleri ({districts.length})</summary>
          {districts.slice(0, 8).map((d) => (
            <p key={d.name}>
              <span>{d.name}</span>
              <b>
                Giden {d.outboundCount} · Gelen {d.inboundCount}
              </b>
            </p>
          ))}
        </details>
      )}

      {!!osbs.length && (
        <details>
          <summary>OSB profilleri ({osbs.length})</summary>
          {osbs.slice(0, 8).map((o) => (
            <p key={o.name}>
              <span>{o.name}</span>
              <b>
                Giden {o.outboundCount} · Gelen {o.inboundCount}
              </b>
            </p>
          ))}
        </details>
      )}

      <details>
        <summary>Harici kıyas (EXTERNAL_BENCHMARK · ayrı tutulur)</summary>
        {benchmarks.length === 0 ? (
          <p>
            TÜİK / Eurostat / KGM verisi
            <b className="amber">UNAVAILABLE</b>
          </p>
        ) : (
          benchmarks.slice(0, 6).map((b, i) => (
            <p key={`${b.sourceId}-${b.periodMonth}-${b.regionCode}-${i}`}>
              <span>
                {b.sourceId} · {b.regionCode} · {b.periodMonth.slice(0, 7)}
              </span>
              <b>
                {b.metricValue ?? 'UNAVAILABLE'} {b.unit}
              </b>
            </p>
          ))
        )}
      </details>

      {!demo && (
        <details>
          <summary>Sürümlü kategori sözlüğü · inceleme</summary>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const values = Object.fromEntries(new FormData(e.currentTarget));
              try {
                const response = await fetch('/api/v1/admin/dictionary', {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    'X-Organization-Id': org,
                  },
                  body: JSON.stringify(values),
                });
                if (!response.ok) throw Error();
                setMessage('Kaydedildi ve revizyon günlüğüne işlendi.');
                onDictionarySaved?.();
              } catch {
                setMessage(
                  'Kaydedilemedi. Yetkinizi, seçili ürünü ve MFA durumunu kontrol edin.',
                );
              }
            }}
          >
            <input
              name="category"
              aria-label="Kaynak kategori"
              placeholder="Kaynak kategori"
              maxLength={50}
              required
            />
            <select name="product" aria-label="Düzeltilmiş ürün">
              {defaultProducts.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
            <input
              name="reason"
              aria-label="Değişiklik gerekçesi"
              placeholder="İnceleme gerekçesi (opsiyonel)"
              maxLength={240}
            />
            <button>İnceledim ve uygula</button>
            <p role="status">{message}</p>
          </form>
        </details>
      )}
    </>
  );
}
