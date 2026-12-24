'use client';
import Link from 'next/link';
import { Intelligence } from './intelligence';
import { useEffect, useState } from 'react';
import {
  Activity,
  Radio,
  Search,
  Download,
  MapPinned,
  ChartNoAxesCombined,
  ShieldCheck,
  Truck,
  Boxes,
  Clock3,
  ArrowUpRight,
  PanelRight,
} from 'lucide-react';
import { Atlas } from './map';
import {
  sample,
  download,
  sum,
  forecast,
  type Snapshot,
  type Flow,
} from './data';
import './terminal.css';

const tabs = [
  'Genel bakış',
  'Operasyon',
  'Lojistik',
  'Pazaryeri',
  'Kullanıcılar',
  'Finans',
  'CPIE',
  'Güvenlik',
  'Destek',
  'Altyapı',
  'Ürün',
  'Yük zekâsı',
];
const modules = [
  [],
  ['Araçlar', 'Seferler', 'Teslimler'],
  ['İlanlar', 'Eşleştirme istekleri'],
  ['İlanlar', 'Teklifler', 'İptaller'],
  ['Üyeler', 'Sürücüler'],
  [],
  ['Mutabakatlar'],
  ['Doğrulama incelemeleri'],
  ['Açık talepler'],
  [],
  [],
  [],
];
const missing = [
  '',
  'GPS ve kamyon rotası',
  'Boş kapasite ve sınır bekleme',
  'Uyuşmazlıklar',
  'Abonelikler',
  'MRR, ARR ve tahsilat',
  'Kalibrasyon hatası',
  'Karantina',
  'Kabul oranı',
  'Yedekleme ve kota',
  'Sürüm yönetimi',
  '',
];
const fmt = (n: number) => n.toLocaleString('tr-TR');
const distinct = (s: string[]) =>
  Array.from(new Set(s)).sort((a, b) => a.localeCompare(b, 'tr'));
async function get(path: string, id = '') {
  const response = await fetch('/api/v1/' + path, {
    headers: id ? { 'X-Organization-Id': id } : {},
    cache: 'no-store',
  });
  if (!response.ok) throw Error(String(response.status));
  return response.json();
}
function group(rows: Flow[], key: (r: Flow) => string) {
  const groups = new Map<string, Flow[]>();
  for (const r of rows) {
    const k = key(r);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(r);
  }
  return Array.from(groups, ([name, list]) => ({
    name,
    list,
    n: sum(list),
  })).sort((a, b) => b.n - a.n);
}
export default function Admin() {
  const [data, set] = useState<Snapshot>(),
    [error, fail] = useState(false),
    [org, choose] = useState(''),
    [orgs, options] = useState<{ id: string; name: string }[]>([]);
  const [tab, open] = useState(0),
    [city, select] = useState(''),
    [product, filter] = useState(''),
    [vehicle, truck] = useState(''),
    [q, search] = useState(''),
    [month, date] = useState(''),
    [width, size] = useState(() =>
      typeof window === 'undefined'
        ? 65
        : Math.max(
            55,
            Math.min(75, Number(localStorage.getItem('fos-panel')) || 65),
          ),
    ),
    [notice, notify] = useState('');
  useEffect(() => {
    let active = true;
    async function load() {
      if (location.search === '?demo=1') {
        if (active) set(sample());
        return;
      }
      try {
        if (!org) {
          const { items } = await get('organizations?limit=50&page=1');
          if (!items.length) throw Error();
          if (active) {
            options(items);
            choose(items[0].id);
          }
        } else {
          const snapshot = await get('admin/overview', org);
          if (active) {
            set(snapshot);
            fail(false);
          }
        }
      } catch {
        if (active) {
          set(undefined);
          fail(true);
        }
      }
    }
    void Promise.resolve().then(load);
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, 60000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [org]);
  if (!data)
    return (
      <main className="command locked">
        <ShieldCheck />
        <h1>FreightOS / Komuta merkezi</h1>
        {error ? (
          <>
            <p>
              Platform yetkisi, kurum erişimi ve güncel MFA doğrulaması gerekli.
              API bağlantısını kontrol edin.
            </p>
            <Link href="/app">Çalışma alanını aç</Link>
            {orgs.map((o) => (
              <button key={o.id} onClick={() => choose(o.id)}>
                {o.name}
              </button>
            ))}
            <button onClick={() => location.assign('/admin?demo=1')}>
              İzole demoyu görüntüle
            </button>
          </>
        ) : (
          <p>Erişim denetleniyor…</p>
        )}
      </main>
    );
  const demo = data.status === 'DEMO';
  const matches = (r: Flow) =>
    (!city || r.origin === city || r.destination === city) &&
    (!product || product === r.product) &&
    (!vehicle || r.vehicle === vehicle) &&
    [r.origin, r.destination, r.product, r.vehicle, r.mode, r.oc, r.dc]
      .join(' ')
      .toLocaleLowerCase('tr')
      .includes(q.trim().toLocaleLowerCase('tr'));
  const history = data.rows.filter(matches);
  const rows = history.filter((r) => !month || r.bucket === month);
  const periods = group(history, (r) => r.bucket).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const full = periods.filter(
    (p) => p.name.slice(0, 7) < data.asOf.slice(0, 7),
  );
  const contiguous = full.every(
    (p, i) =>
      !i || Date.parse(p.name) - Date.parse(full[i - 1].name) < 32 * 86400000,
  );
  const prediction =
    contiguous && !data.truncated ? forecast(full.map((p) => p.n)) : null;
  const routes = group(rows, (r) => r.origin + ' → ' + r.destination);
  const products = group(rows, (r) => r.product);
  const total = sum(rows),
    known = rows.reduce((s, r) => s + r.known, 0);
  const weight = rows.reduce((s, r) => s + (r.kg ?? 0), 0);
  const peak = Math.max(1, ...periods.map((p) => p.n));
  const fields = [
    [
      'İl',
      city,
      select,
      distinct(data.rows.flatMap((r) => [r.origin, r.destination])),
    ],
    ['Ürün', product, filter, distinct(data.rows.map((r) => r.product))],
    [
      'Araç',
      vehicle,
      truck,
      distinct(data.rows.map((r) => r.vehicle || '').filter(Boolean)),
    ],
    ['Dönem', month, date, distinct(data.rows.map((r) => r.bucket))],
  ] as const;
  const reset = () => {
    select('');
    filter('');
    truck('');
    date('');
    search('');
  };
  return (
    <main className="command">
      <header>
        <strong>
          <Boxes />
          FreightOS
        </strong>
        <b>Komuta merkezi</b>
        <span className={demo ? 'amber' : 'mint'}>● {data.status}</span>
        <label>
          <Search size={15} />
          <input
            placeholder="İl, ürün, taşıma türü ara"
            value={q}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        {demo ? (
          <span>İzole örneklem</span>
        ) : (
          <select
            aria-label="Kurum"
            value={org}
            onChange={(e) => {
              set(undefined);
              reset();
              choose(e.target.value);
            }}
          >
            {orgs.map((o) => (
              <option value={o.id} key={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        )}
        <Clock3 size={14} />
        {data.asOf.slice(0, 16).replace('T', ' ')} UTC
      </header>
      <nav>
        {tabs.map((name, i) => (
          <button key={name} aria-pressed={tab === i} onClick={() => open(i)}>
            {name}
          </button>
        ))}
      </nav>
      <section className="kpis">
        {Object.entries(data.totals)
          .slice(0, 8)
          .map(([key, n], i) => (
            <button key={key} onClick={() => open([4, 4, 1, 3, 3, 1, 1, 3][i])}>
              <span>{key}</span>
              <b className={i === 7 ? 'red' : i === 6 ? 'mint' : ''}>
                {fmt(n)}
              </b>
              <ArrowUpRight size={14} />
            </button>
          ))}
      </section>
      <div className="filters">
        {fields.map(([title, val, change, list]) => (
          <select
            key={title}
            value={val}
            aria-label={title}
            onChange={(e) => change(e.target.value)}
          >
            <option value="">{title} · Tümü</option>
            {list.map((v) => (
              <option key={v} value={v}>
                {title === 'Dönem' ? v.slice(0, 7) : v}
              </option>
            ))}
          </select>
        ))}
        <button onClick={reset}>Temizle</button>
        <PanelRight size={15} />
        <input
          aria-label="Harita paneli genişliği"
          type="range"
          min="55"
          max="75"
          value={width}
          onChange={(e) => {
            size(Number(e.target.value));
            localStorage.setItem('fos-panel', e.target.value);
          }}
        />
        {!demo && (
          <button
            disabled={!rows.length}
            onClick={async () => {
              try {
                const fresh: Snapshot = await get(
                  'admin/overview?purpose=export',
                  org,
                );
                download(
                  fresh.rows.filter(
                    (r) => matches(r) && (!month || month === r.bucket),
                  ),
                );
              } catch {
                notify('Dışa aktarım reddedildi');
              }
            }}
          >
            <Download size={14} /> CSV
          </button>
        )}
        {!demo && (
          <button
            disabled={!rows.length}
            onClick={async () => {
              try {
                const response = await fetch('/api/v1/admin/workbook', {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    'X-Organization-Id': org,
                  },
                  body: JSON.stringify({ city, product, vehicle, month, q }),
                });
                if (!response.ok) throw Error();
                const url = URL.createObjectURL(await response.blob());
                const link = document.createElement('a');
                link.href = url;
                link.download = 'freightos-fie-v1.xlsx';
                link.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
              } catch {
                notify('Dışa aktarım reddedildi');
              }
            }}
          >
            <Download size={14} /> Excel
          </button>
        )}
        {notice}
      </div>
      <div className="panes" style={{ gridTemplateColumns: width + '% 1fr' }}>
        <section className="west">
          <article>
            <h2>
              <MapPinned />
              Türkiye · Yük akışları{' '}
              <span>
                {city || 'Tüm iller'} / {fmt(total)} ilan
              </span>
            </h2>
            <Atlas
              rows={rows}
              city={city}
              select={(s) => select(s === city ? '' : s)}
            />
            {city && (
              <aside>
                <button onClick={() => select('')}>×</button>
                <b>{city}</b>
                <p>
                  Giden {fmt(sum(rows.filter((r) => r.origin === city)))} ·
                  Gelen {fmt(sum(rows.filter((r) => r.destination === city)))}
                </p>
                {products.map((p) => (
                  <p key={p.name}>
                    {p.name} · {p.n}
                  </p>
                ))}
              </aside>
            )}
          </article>
          <article>
            <h2>
              <ChartNoAxesCombined />
              Aylık talep{' '}
              <span>
                {prediction
                  ? 'ESTIMATED · Sonraki ay ' +
                    prediction.next +
                    ' · MAE ' +
                    prediction.mae +
                    ' · ' +
                    prediction.tests +
                    ' sınama'
                  : 'Tahmin · UNAVAILABLE'}
              </span>
            </h2>
            <div className="bars">
              {periods.map((p) => (
                <button
                  key={p.name}
                  aria-pressed={month === p.name}
                  title={p.name + ' · ' + p.n}
                  onClick={() => date(month === p.name ? '' : p.name)}
                  style={{ height: Math.max(5, (p.n / peak) * 100) + '%' }}
                >
                  <small>
                    {p.name.slice(5, 7) === '01'
                      ? p.name.slice(0, 4)
                      : p.name.slice(5, 7)}
                  </small>
                </button>
              ))}
            </div>
          </article>
        </section>
        <section className="east">
          <article>
            <h2>
              <Activity />
              {tabs[tab]}
              <span>{data.status}</span>
            </h2>
            {tab === 11 ? (
              <Intelligence
                rows={history}
                asOf={data.asOf}
                select={date}
                org={org}
                demo={demo}
              />
            ) : tab > 0 && tab < 11 ? (
              <>
                {modules[tab].map((k) => (
                  <p key={k}>
                    {k}
                    <b>{fmt(data.totals[k])}</b>
                  </p>
                ))}
                {tab === 1 &&
                  data.fleet?.map((f) => (
                    <p key={f.type + f.status}>
                      {f.type} · {f.status}
                      <b>{f._count}</b>
                    </p>
                  ))}
                {tab === 2 &&
                  group(rows, (r) => r.mode).map((g) => (
                    <p key={g.name}>
                      {g.name}
                      <b>{fmt(g.n)}</b>
                    </p>
                  ))}
                {tab === 3 && !!total && (
                  <p>
                    Görünür ilanlarda eşleşme
                    <b>
                      {(
                        (100 * rows.reduce((s, r) => s + r.matched, 0)) /
                        total
                      ).toFixed(1)}
                      %
                    </b>
                  </p>
                )}
                {tab === 6 &&
                  data.reconciled?.map((r) => (
                    <div key={r.currency + r.basis}>
                      <p>
                        Son onaylar · {r.currency} · {r.basis}
                        <b>n = {r.n}</b>
                      </p>
                      <p>
                        Tahmin / gerçekleşen maliyet
                        <b>
                          {r.estimated} / {r.actual}
                        </b>
                      </p>
                      <p>
                        Kâr / ortalama mutlak hata
                        <b>
                          {r.profit} / {r.mae}
                        </b>
                      </p>
                    </div>
                  ))}
                {tab === 7 && !demo && (
                  <p>
                    MFA · son denetim<b className="mint">Doğrulandı</b>
                  </p>
                )}
                {tab === 8 &&
                  data.cases?.map((c) => (
                    <p key={c.status}>
                      {c.status}
                      <b>{c._count}</b>
                    </p>
                  ))}
                {tab === 9 &&
                  data.costs?.map((c, i) => (
                    <p key={i}>
                      {c.category} · {c.basis}
                      <b>
                        {c.amount && c.currency
                          ? c.amount + ' ' + c.currency + ' alt birim'
                          : 'UNAVAILABLE'}
                      </b>
                    </p>
                  ))}
                {tab === 10 && data.gates && (
                  <>
                    <p>
                      Ortam<b>{data.gates.environment}</b>
                    </p>
                    <p>
                      Canlı veri kapısı
                      <b>{data.gates.liveData ? 'Açık' : 'DISABLED'}</b>
                    </p>
                  </>
                )}
                {tab === 5 &&
                  data.finance.map((f) => (
                    <p key={f.kind + f.currency}>
                      {f.kind === 'COST' ? 'Sefer gideri' : 'Sefer geliri'}
                      <b>
                        {f._sum.amount} {f.currency}
                      </b>
                    </p>
                  ))}
                {tab === 9 &&
                  data.providers.map((f) => (
                    <p key={f.providerId + f.status}>
                      {f.providerId} · {f.status}
                      <b>
                        {Math.round(f._avg.latencyMs)} ms · {f._count}
                      </b>
                    </p>
                  ))}
                <p>
                  {missing[tab]}
                  <b className="amber">UNAVAILABLE</b>
                </p>
              </>
            ) : (
              <>
                <div className="metrics">
                  <div>
                    İlan<b>{fmt(total)}</b>
                  </div>
                  <div>
                    Bilinen ton<b>{known ? fmt(weight / 1000) : '—'}</b>
                  </div>
                  <div>
                    Ağırlık kapsamı
                    <b>
                      {total ? Math.round((known / total) * 100) + '%' : '—'}
                    </b>
                  </div>
                </div>
                {products.map((p) => (
                  <button
                    className="line"
                    key={p.name}
                    onClick={() => filter(p.name)}
                  >
                    {p.name}
                    <i style={{ width: (p.n / total) * 40 + '%' }} />
                    {fmt(p.n)}
                  </button>
                ))}
                {!total && <p>Görünür grup yok · UNAVAILABLE</p>}
              </>
            )}
          </article>
          <article>
            <h2>
              <Truck />
              Koridor sıralaması <span>{routes.length} hat</span>
            </h2>
            {routes.map(({ name, list, n }, i) => (
              <button
                className="route"
                key={name}
                onClick={() => select(list[0].origin)}
              >
                <small>{String(i + 1).padStart(2, '0')}</small>
                {name}
                <b>{fmt(n)}</b>
                <i style={{ width: (n / routes[0].n) * 100 + '%' }} />
              </button>
            ))}
          </article>
          <article>
            <h2>
              <Radio />
              {tab === 11 ? 'Yük aşamaları' : 'Olay akışı'}
              <span>{demo ? 'DEMO' : '60 sn'}</span>
            </h2>
            {tab === 11
              ? (
                  ['n', 'matched', 'started', 'delivered', 'cancelled'] as const
                ).map((k, i) => (
                  <p key={k}>
                    {
                      [
                        'Yayınlandı',
                        'Eşleşti',
                        'Başladı',
                        'Teslim edildi',
                        'İptal edildi',
                      ][i]
                    }
                    <b>{fmt(rows.reduce((s, r) => s + r[k], 0))}</b>
                  </p>
                ))
              : data.events.map((e, i) => (
                  <p key={i}>
                    <span className={e.kind.includes('iptal') ? 'red' : 'mint'}>
                      ●
                    </span>
                    {e.kind}
                    <small>{e.createdAt.slice(11, 16)}</small>
                  </p>
                ))}
          </article>
        </section>
      </div>
      <footer>
        FreightOS · {demo ? 'Sentetik veri' : 'Seçili kurum'} · FIE v1 · n ≥ 5 /
        grup · {data.truncated ? 'İlk 2.000 grup' : 'Kısmi kapsam'} · Pazar
        toplamını göstermez <span>GPS · UNAVAILABLE</span>
      </footer>
    </main>
  );
}
