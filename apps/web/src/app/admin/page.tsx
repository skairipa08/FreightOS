'use client';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Activity,
  ArrowUpRight,
  Boxes,
  ChartNoAxesCombined,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Download,
  Gauge,
  Landmark,
  MapPinned,
  Menu,
  PanelRight,
  Radio,
  Search,
  Settings2,
  ShieldCheck,
  Store,
  TrendingUp,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { Atlas } from './map';
import { MapLibreAtlas } from './maplibre-atlas';
import { Intelligence } from './intelligence';
import { ManagementPanel } from './management';
import { SkeletonDashboard } from './analytics/charts';
import type { AnalyticsTabKey } from './analytics/founder-analytics-view';
import {
  sample,
  download,
  sum,
  sumTonnes,
  sumMetric,
  forecast,
  STAGE_LABELS,
  type BenchmarkRow,
  type Flow,
  type GpsObservation,
  type MetricMode,
  type Snapshot,
  type StageKey,
} from './data';
import './terminal.css';
import './console.css';

const FounderAnalyticsView = dynamic(
  () => import('./analytics/founder-analytics-view').then((m) => m.FounderAnalyticsView),
  { ssr: false, loading: () => <div style={{ padding: 22 }}><SkeletonDashboard /></div> },
);

type ConsoleSection =
  | 'overview'
  | 'analytics'
  | 'users'
  | 'fleet'
  | 'marketplace'
  | 'geospatial'
  | 'finance'
  | 'cpie'
  | 'security'
  | 'platform';

const NAV_GROUPS: Array<{
  label: string;
  items: Array<{ key: ConsoleSection; label: string; icon: typeof Activity }>;
}> = [
  {
    label: 'Komuta Merkezi',
    items: [
      { key: 'overview', label: 'Genel Bakış', icon: Boxes },
      { key: 'analytics', label: 'Founder Analytics', icon: TrendingUp },
    ],
  },
  {
    label: 'Operasyon & Müşteri',
    items: [
      { key: 'users', label: 'Kullanıcı & Üyelik', icon: Users },
      { key: 'fleet', label: 'Kurum & Filo', icon: Truck },
      { key: 'marketplace', label: 'Pazaryeri & Operasyon', icon: Store },
      { key: 'geospatial', label: 'Coğrafya & Yük Zekâsı', icon: MapPinned },
    ],
  },
  {
    label: 'Finans & Yönetişim',
    items: [
      { key: 'finance', label: 'Finans & Muhasebe', icon: Landmark },
      { key: 'cpie', label: 'CPIE & Veri Kalitesi', icon: Gauge },
      { key: 'security', label: 'Güvenlik & Denetim', icon: ShieldCheck },
      { key: 'platform', label: 'Platform & Kararlar', icon: Settings2 },
    ],
  },
];

const ALL_SECTIONS = NAV_GROUPS.flatMap((g) => g.items);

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
  'Simülatör',
  'Kararlar',
  'Raporlar',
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
  'Canlı ticari GPS ve kamyon navigasyonu',
  'Boş kapasite ve sınır bekleme',
  'Otomatik moderasyon aksiyonları',
  'Abonelik ve fatura yaşam döngüsü',
  'Canlı tahsilat sağlayıcısı',
  'Otomatik kalibrasyon',
  'Karantina ve olay müdahalesi',
  'Kabul oranı hunisi',
  'Yedekleme ve depo kotası',
  'Sürüm kapı değişiklikleri',
  '',
  '',
  '',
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

function group(rows: Flow[], key: (r: Flow) => string, mode: MetricMode) {
  const groups = new Map<string, Flow[]>();
  for (const r of rows) {
    const k = key(r);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(r);
  }
  return Array.from(groups, ([name, list]) => ({
    name,
    list,
    n: sumMetric(list, mode),
  })).sort((a, b) => b.n - a.n);
}

function parseSection(raw: string | null): ConsoleSection {
  if (raw && ALL_SECTIONS.some((s) => s.key === raw)) return raw as ConsoleSection;
  return 'overview';
}

function parseAnalyticsTab(raw: string | null): AnalyticsTabKey {
  const valid: AnalyticsTabKey[] = ['overview', 'membership', 'revenue', 'expenses', 'cashflow', 'ar_ap', 'quality'];
  if (raw && valid.includes(raw as AnalyticsTabKey)) return raw as AnalyticsTabKey;
  return 'overview';
}

function UnifiedAdminConsoleInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isDemoQuery = searchParams.get('demo') === '1';
  const [section, setSection] = useState<ConsoleSection>(() => parseSection(searchParams.get('section')));
  const [analyticsInitialTab, setAnalyticsInitialTab] = useState<AnalyticsTabKey>(() =>
    parseAnalyticsTab(searchParams.get('tab')),
  );
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [data, set] = useState<Snapshot>();
  const [error, fail] = useState(false);
  const [scope, setScope] = useState<'tenant' | 'platform'>('tenant');
  const [scopeMessage, setScopeMessage] = useState('');
  const [org, choose] = useState('');
  const [orgs, options] = useState<{ id: string; name: string }[]>([]);
  const [tab, open] = useState(0);
  const [city, select] = useState('');
  const [direction, setDirection] = useState<'both' | 'outbound' | 'inbound'>('both');
  const [product, filter] = useState('');
  const [vehicle, truck] = useState('');
  const [stage, setStage] = useState<StageKey>('');
  const [metricMode, setMetricMode] = useState<MetricMode>('count');
  const [mapEngine, setMapEngine] = useState<'svg' | 'maplibre'>('svg');
  const [q, search] = useState('');
  const [month, date] = useState('');
  const [page, setPage] = useState(1);
  const [benchmarks, setBenchmarks] = useState<BenchmarkRow[]>([]);
  const [gps, setGps] = useState<{
    status: 'CONSENTED_OBSERVED' | 'UNAVAILABLE';
    observations: GpsObservation[];
  }>({ status: 'UNAVAILABLE', observations: [] });
  const [width, size] = useState(() =>
    typeof window === 'undefined'
      ? 65
      : Math.max(
          55,
          Math.min(75, Number(localStorage.getItem('fos-panel')) || 65),
        ),
  );
  const [notice, notify] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const navigateSection = (next: ConsoleSection, subTab?: AnalyticsTabKey) => {
    setSection(next);
    if (subTab) setAnalyticsInitialTab(subTab);
    setDrawerOpen(false);
    const params = new URLSearchParams(searchParams.toString());
    params.set('section', next);
    if (subTab) params.set('tab', subTab);
    else params.delete('tab');
    router.replace(`/admin?${params.toString()}`, { scroll: false });
  };

  useEffect(() => {
    let active = true;
    async function load() {
      if (isDemoQuery) {
        if (active) {
          set(sample());
          fail(false);
        }
        return;
      }
      try {
        if (!org) {
          const body = await get('organizations?limit=50&page=1');
          const list = body.items ?? body.organizations ?? [];
          if (!list.length) throw Error('NO_ORG');
          if (active) {
            options(list);
            choose(list[0].id);
          }
          return;
        }
        if (section === 'analytics') return;
        const params = new URLSearchParams({
          period: 'month',
          page: String(page),
          limit: scope === 'platform' ? '200' : '2000',
        });
        if (city) params.set('city', city);
        if (direction !== 'both') params.set('direction', direction);
        if (product) params.set('product', product);
        if (vehicle) params.set('vehicle', vehicle);
        if (stage) params.set('stage', stage);
        if (month) {
          params.set('dateFrom', month);
          params.set('dateTo', month);
        }
        if (q.trim()) params.set('q', q.trim());

        const endpoint =
          scope === 'platform'
            ? `admin/platform-overview?${params.toString()}`
            : `admin/overview?${params.toString()}`;
        const snapshot = await get(endpoint, org);
        if (active) {
          if (scope === 'platform') {
            set({
              ...snapshot,
              totals: snapshot.totals ?? { İlanlar: snapshot.totalListings ?? 0 },
              events: snapshot.events ?? [],
              finance: snapshot.finance ?? [],
              providers: snapshot.providers ?? [],
            });
            setScopeMessage('Platform geneli anonimleştirilmiş veri (k ≥ 5 kurum, fark koruması aktif)');
          } else {
            set(snapshot);
            setScopeMessage('');
          }
          fail(false);
        }
        if (scope === 'tenant') {
          void get('admin/benchmarks?limit=20', org)
            .then((b) => active && setBenchmarks(b.rows ?? []))
            .catch(() => active && setBenchmarks([]));
          void get('admin/gps-observations?purpose=operations&limit=50', org)
            .then(
              (g) =>
                active &&
                setGps({
                  status: g.status === 'CONSENTED_OBSERVED' ? 'CONSENTED_OBSERVED' : 'UNAVAILABLE',
                  observations: g.observations ?? [],
                }),
            )
            .catch(() => active && setGps({ status: 'UNAVAILABLE', observations: [] }));
        }
      } catch (err) {
        if (active) {
          const status = err instanceof Error ? err.message : '';
          if (scope === 'platform' && status === '403') {
            setScopeMessage('Platform geneli analitik için ayrı yetki listesi ve güncel MFA gerekli.');
            setScope('tenant');
          } else {
            set(undefined);
            fail(true);
          }
        }
      }
    }
    void Promise.resolve().then(load);
    const timer = setInterval(() => {
      if (!document.hidden && !isDemoQuery) void load();
    }, 60000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [org, section, scope, page, city, direction, product, vehicle, stage, month, q, refreshTick, isDemoQuery]);

  const activeSectionMeta = ALL_SECTIONS.find((s) => s.key === section) ?? ALL_SECTIONS[0];

  // Unified shell wraps BOTH operational terminal and Founder Analytics — even during auth locked states!
  const renderSidebar = () => (
    <aside id="admin-unified-sidebar" className="admin-sidebar" aria-label="Yönetici konsolu gezinme menüsü">
      <div className="admin-sidebar-brand">
        <span className="admin-sidebar-mark" aria-hidden="true">
          <Boxes size={17} />
        </span>
        <div>
          <strong>FreightOS</strong>
          <small>Admin Console</small>
        </div>
      </div>

      <nav className="admin-sidebar-nav" aria-label="Modüller">
        {NAV_GROUPS.map((grp) => (
          <div key={grp.label}>
            <div className="admin-nav-group-label">{grp.label}</div>
            {grp.items.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.key}
                  type="button"
                  className="admin-nav-item"
                  aria-current={section === item.key ? 'page' : undefined}
                  onClick={() => navigateSection(item.key)}
                >
                  <Icon size={15} aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="admin-sidebar-footer">
        <span>GATE: {data?.gates?.liveData ? 'LIVE' : 'OFF'}</span>
        <span>{isDemoQuery ? 'MOD: DEMO' : data ? `KAPSAM: ${data.scope === 'PLATFORM_AGGREGATED' ? 'k≥5' : 'ORG'}` : 'MFA KORUMALI'}</span>
        <Link href="/app">
          <ArrowUpRight size={12} /> Çalışma Alanı
        </Link>
      </div>
    </aside>
  );

  // Founder Analytics renders directly inside the unified shell (never requires operational snapshot to load!)
  if (section === 'analytics') {
    return (
      <div className={`admin-console-shell${drawerOpen ? ' drawer-open' : ''}`}>
        <div className="admin-drawer-backdrop" onClick={() => setDrawerOpen(false)} aria-hidden="true" />
        {renderSidebar()}
        <div className="admin-main-wrap">
          <div className="admin-mobile-bar">
            <button
              type="button"
              className="admin-mobile-toggle"
              aria-expanded={drawerOpen}
              aria-controls="admin-unified-sidebar"
              onClick={() => setDrawerOpen((v) => !v)}
            >
              {drawerOpen ? <X size={15} /> : <Menu size={15} />}
              Menü
            </button>
            <span className="admin-mobile-title">{activeSectionMeta.label}</span>
          </div>
          <FounderAnalyticsView
            key={analyticsInitialTab}
            embedded
            orgIdOverride={org}
            demo={isDemoQuery}
            initialTab={analyticsInitialTab}
          />
        </div>
      </div>
    );
  }

  // Auth / loading guard for operational sections (inside unified shell!)
  if (!data) {
    return (
      <div className={`admin-console-shell${drawerOpen ? ' drawer-open' : ''}`}>
        <div className="admin-drawer-backdrop" onClick={() => setDrawerOpen(false)} aria-hidden="true" />
        {renderSidebar()}
        <div className="admin-main-wrap">
          <div className="admin-mobile-bar">
            <button
              type="button"
              className="admin-mobile-toggle"
              aria-expanded={drawerOpen}
              aria-controls="admin-unified-sidebar"
              onClick={() => setDrawerOpen((v) => !v)}
            >
              {drawerOpen ? <X size={15} /> : <Menu size={15} />}
              Menü
            </button>
            <span className="admin-mobile-title">FreightOS Admin</span>
          </div>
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
                <button onClick={() => router.push('/admin?demo=1')}>
                  İzole demoyu görüntüle
                </button>
              </>
            ) : (
              <p>Erişim denetleniyor…</p>
            )}
          </main>
        </div>
      </div>
    );
  }

  const demo = data.status === 'DEMO';
  const unit = metricMode === 'tonnes' ? 't' : 'ilan';

  const matches = (r: Flow) =>
    (!city ||
      (direction === 'outbound'
        ? r.origin === city
        : direction === 'inbound'
          ? r.destination === city
          : r.origin === city || r.destination === city)) &&
    (!product || product === r.product) &&
    (!vehicle || r.vehicle === vehicle) &&
    [
      r.origin,
      r.destination,
      r.originDistrict ?? '',
      r.destinationDistrict ?? '',
      r.originOsb ?? '',
      r.destinationOsb ?? '',
      r.product,
      r.productCode ?? '',
      r.vehicle ?? '',
      r.mode,
      r.oc,
      r.dc,
    ]
      .join(' ')
      .toLocaleLowerCase('tr')
      .includes(q.trim().toLocaleLowerCase('tr'));

  const history = data.rows.filter(matches);
  const rows = history.filter((r) => !month || r.bucket === month);
  const periods = group(history, (r) => r.bucket, metricMode).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const full = periods.filter((p) => p.name.slice(0, 7) < data.asOf.slice(0, 7));
  const forecastSeries =
    data.seasonality && data.seasonality.length > 0
      ? data.seasonality
          .filter((s) => s.bucket.slice(0, 7) < data.asOf.slice(0, 7))
          .map((s) => ({ name: s.bucket, n: s.count }))
      : full;
  const forecastContiguous = forecastSeries.every(
    (p, i) => !i || Date.parse(p.name) - Date.parse(forecastSeries[i - 1].name) < 32 * 86400000,
  );
  const prediction =
    forecastContiguous &&
    !data.truncated &&
    !data.coverage?.hasSuppressedData &&
    (!data.pipeline || data.pipeline.freshnessState === 'FRESH') &&
    metricMode === 'count'
      ? forecast(forecastSeries.map((p) => p.n))
      : null;

  const routes = group(rows, (r) => r.origin + ' → ' + r.destination, metricMode);
  const products = group(rows, (r) => r.product, metricMode);
  const total = sum(rows);
  const totalTonnes = sumTonnes(rows);
  const known = rows.reduce((s, r) => s + r.known, 0);
  const peak = Math.max(1, ...periods.map((p) => p.n));

  const fields = [
    ['İl', city, select, distinct(data.rows.flatMap((r) => [r.origin, r.destination]))],
    ['Ürün', product, filter, distinct(data.rows.map((r) => r.product))],
    ['Araç', vehicle, truck, distinct(data.rows.map((r) => r.vehicle || '').filter(Boolean))],
    ['Dönem', month, date, distinct(data.rows.map((r) => r.bucket))],
  ] as const;

  const reset = () => {
    select('');
    setDirection('both');
    filter('');
    truck('');
    setStage('');
    date('');
    search('');
    setPage(1);
  };

  const renderDedicatedSection = () => {
    if (section === 'users') {
      return (
        <main className="admin-section-view command">
          <div className="admin-section-header">
            <div>
              <h1>Kullanıcı &amp; Üyelik</h1>
              <p>Profiles 360, tekil üyeler, roller ve sürücü hesapları</p>
            </div>
            <button type="button" className="admin-action-btn" onClick={() => navigateSection('analytics', 'membership')}>
              <TrendingUp size={14} /> Üyelik Analitiğine Git
            </button>
          </div>
          <div className="admin-card-grid">
            <article className="admin-panel-card">
              <h2>Üyelik Özeti</h2>
              <p><span>Üyeler</span><b>{fmt(data.totals['Üyeler'] ?? 0)}</b></p>
              <p><span>Sürücüler</span><b>{fmt(data.totals['Sürücüler'] ?? 0)}</b></p>
              <p><span>Abonelik ve fatura yaşam döngüsü</span><b className="amber">UNAVAILABLE</b></p>
            </article>
            <article className="admin-panel-card">
              <h2>Profiles 360</h2>
              <ManagementPanel mode="profiles" org={org} demo={demo} />
            </article>
          </div>
        </main>
      );
    }

    if (section === 'fleet') {
      return (
        <main className="admin-section-view command">
          <div className="admin-section-header">
            <div>
              <h1>Kurum &amp; Filo Yönetimi</h1>
              <p>Araçlar, seferler, teslimler ve rızalı GPS gözlemleri</p>
            </div>
          </div>
          <div className="admin-card-grid">
            <article className="admin-panel-card">
              <h2>Operasyon Sayaçları</h2>
              <p><span>Araçlar</span><b>{fmt(data.totals['Araçlar'] ?? 0)}</b></p>
              <p><span>Seferler</span><b>{fmt(data.totals['Seferler'] ?? 0)}</b></p>
              <p><span>Teslimler</span><b>{fmt(data.totals['Teslimler'] ?? 0)}</b></p>
              <p>
                <span>Rızalı GPS gözlemleri</span>
                <b className={gps.status === 'CONSENTED_OBSERVED' ? 'mint' : 'amber'}>
                  {gps.status === 'CONSENTED_OBSERVED' ? `${gps.observations.length} kayıt` : 'UNAVAILABLE'}
                </b>
              </p>
            </article>
            <article className="admin-panel-card">
              <h2>Filo Dağılımı</h2>
              {(data.fleet ?? []).length === 0 ? (
                <p><span>Araç grubu kaydı</span><b className="amber">NO_DATA</b></p>
              ) : (
                data.fleet?.map((f) => (
                  <p key={f.type + f.status}><span>{f.type} · {f.status}</span><b>{f._count}</b></p>
                ))
              )}
            </article>
          </div>
        </main>
      );
    }

    if (section === 'marketplace') {
      return (
        <main className="admin-section-view command">
          <div className="admin-section-header">
            <div>
              <h1>Pazaryeri &amp; Operasyon</h1>
              <p>İlanlar, teklifler, eşleşmeler, uyuşmazlıklar ve taşıma modları</p>
            </div>
          </div>
          <div className="admin-card-grid">
            <article className="admin-panel-card">
              <h2>Pazaryeri Özeti</h2>
              <p><span>İlanlar</span><b>{fmt(data.totals['İlanlar'] ?? 0)}</b></p>
              <p><span>Teklifler</span><b>{fmt(data.totals['Teklifler'] ?? 0)}</b></p>
              <p><span>İptaller</span><b>{fmt(data.totals['İptaller'] ?? 0)}</b></p>
              <p><span>Eşleştirme istekleri</span><b>{fmt(data.totals['Eşleştirme istekleri'] ?? 0)}</b></p>
              {!!total && (
                <p><span>Görünür ilanlarda eşleşme</span><b>{((100 * rows.reduce((s, r) => s + r.matched, 0)) / total).toFixed(1)}%</b></p>
              )}
            </article>
            <article className="admin-panel-card">
              <h2>Mod ve Uyuşmazlıklar</h2>
              {group(rows, (r) => r.mode, metricMode).map((g) => (
                <p key={g.name}><span>{g.name}</span><b>{fmt(Math.round(g.n))} {unit}</b></p>
              ))}
              {(data.disputes ?? []).map((d) => (
                <p key={d.status}><span>Uyuşmazlık · {d.status}</span><b>{d._count}</b></p>
              ))}
            </article>
          </div>
        </main>
      );
    }

    if (section === 'geospatial') {
      return (
        <main className="admin-section-view command">
          <div className="admin-section-header">
            <div>
              <h1>Coğrafya &amp; Yük Zekâsı</h1>
              <p>MapLibre GL 3D / Şematik SVG Atlas, mevsimsellik, 128 alt kategori ve harici kıyas</p>
            </div>
            <button type="button" className="admin-action-btn" onClick={() => setMapEngine(mapEngine === 'maplibre' ? 'svg' : 'maplibre')}>
              {mapEngine === 'maplibre' ? 'Şematik SVG' : 'MapLibre 3D'}
            </button>
          </div>
          <div className="admin-card-grid">
            <article className="admin-panel-card" style={{ minHeight: 460 }}>
              <h2>Türkiye · Yönlü Yük Akışları</h2>
              {mapEngine === 'maplibre' ? (
                <MapLibreAtlas
                  rows={rows}
                  city={city}
                  org={org}
                  demo={demo}
                  metricMode={metricMode}
                  gpsObservations={gps.observations}
                  gpsStatus={gps.status}
                  select={(s) => select(s === city ? '' : s)}
                />
              ) : (
                <Atlas
                  rows={rows}
                  city={city}
                  metricMode={metricMode}
                  gpsObservations={gps.observations}
                  gpsStatus={gps.status}
                  select={(s) => select(s === city ? '' : s)}
                />
              )}
            </article>
            <article className="admin-panel-card">
              <h2>FIE v2 Yük Zekâsı</h2>
              <Intelligence
                rows={history}
                asOf={data.asOf}
                select={date}
                org={org}
                demo={demo}
                metricMode={metricMode}
                categories={data.taxonomy?.categories}
                districts={data.profiles?.districts}
                osbs={data.profiles?.osbs}
                benchmarks={benchmarks}
                onDictionarySaved={() => setRefreshTick((v) => v + 1)}
              />
            </article>
          </div>
        </main>
      );
    }

    if (section === 'finance') {
      return (
        <main className="admin-section-view command">
          <div className="admin-section-header">
            <div>
              <h1>Finans &amp; Muhasebe</h1>
              <p>Kurumsal defter özeti, kiracı GMV ayrımı, tedarikçi faturaları ve senaryo simülatörü</p>
            </div>
            <button type="button" className="admin-action-btn" onClick={() => navigateSection('analytics', 'revenue')}>
              <TrendingUp size={14} /> Founder Analytics Finans Ekranı
            </button>
          </div>
          <div className="admin-card-grid">
            <article className="admin-panel-card">
              <h2>Platform Kurumsal Defter</h2>
              <ManagementPanel mode="finance" org={org} demo={demo} />
              {(data.platformFinance?.receivables ?? []).map((r) => (
                <p key={r.status + r.currency}><span>Alacak · {r.status}</span><b>{r.amount ?? '—'} {r.currency} ({r.count})</b></p>
              ))}
              {(data.platformFinance?.supplierBills ?? []).map((b) => (
                <p key={b.status + b.currency}><span>Tedarikçi · {b.status}</span><b>{b.billedMinor ?? '—'} {b.currency} alt birim</b></p>
              ))}
            </article>
            <article className="admin-panel-card">
              <h2>İzole Finansal Senaryo Simülatörü</h2>
              <ManagementPanel mode="simulator" org={org} demo={demo} />
            </article>
            <article className="admin-panel-card" style={{ gridColumn: '1 / -1' }}>
              <h2>Kurum Sefer Defteri (Kiracı GMV — Platform Geliri Değildir)</h2>
              {data.finance.length === 0 ? (
                <p><span>Kayıtlı sefer finansı</span><b className="amber">NO_DATA</b></p>
              ) : data.finance.map((f) => (
                <p key={f.kind + f.currency}>
                  <span>{f.kind === 'COST' ? 'Sefer gideri' : 'Sefer geliri'}</span>
                  <b>{f._sum.amount} {f.currency}</b>
                </p>
              ))}
            </article>
          </div>
        </main>
      );
    }

    if (section === 'cpie') {
      return (
        <main className="admin-section-view command">
          <div className="admin-section-header">
            <div>
              <h1>CPIE &amp; Veri Kalitesi</h1>
              <p>Maliyet mutabakatı, tahmin sapması (bias/MAE), hizmet maliyetleri ve boru hattı durumu</p>
            </div>
            <button type="button" className="admin-action-btn" onClick={() => navigateSection('analytics', 'quality')}>
              <ShieldCheck size={14} /> Veri Kalitesi Öz-Denetimi
            </button>
          </div>
          <div className="admin-card-grid">
            <article className="admin-panel-card">
              <h2>CPIE Mutabakatları</h2>
              {(data.reconciled ?? []).length === 0 ? (
                <p><span>Mutabakat kaydı</span><b className="amber">NO_DATA</b></p>
              ) : data.reconciled?.map((r) => (
                <div key={r.currency + r.basis + (r.engineVersion ?? '')}>
                  <p><span>{r.currency} · {r.basis}{r.engineVersion ? ` · ${r.engineVersion}` : ''}</span><b>n = {r.n}</b></p>
                  <p><span>Tahmin / Gerçekleşen</span><b>{r.estimated ?? 'UNAVAILABLE'} / {r.actual ?? 'UNAVAILABLE'}</b></p>
                  <p><span>Bias / MAE</span><b>{r.bias ?? 'UNAVAILABLE'} / {r.mae ?? 'UNAVAILABLE'}</b></p>
                </div>
              ))}
            </article>
            <article className="admin-panel-card">
              <h2>Sağlayıcı &amp; Maliyet Ölçümleri</h2>
              {(data.costs ?? []).map((c, i) => (
                <p key={i}><span>{c.category} · {c.basis}</span><b>{c.amount && c.currency ? `${c.amount} ${c.currency} alt birim` : 'UNAVAILABLE'}</b></p>
              ))}
              {data.providers.map((f) => (
                <p key={f.providerId + f.status}><span>{f.providerId} · {f.status}</span><b>{Math.round(f._avg.latencyMs)} ms · {f._count}</b></p>
              ))}
            </article>
          </div>
        </main>
      );
    }

    if (section === 'security') {
      return (
        <main className="admin-section-view command">
          <div className="admin-section-header">
            <div>
              <h1>Güvenlik &amp; Denetim</h1>
              <p>MFA yükseltmesi, doğrulama incelemeleri, çift onaylar ve destek talepleri</p>
            </div>
          </div>
          <div className="admin-card-grid">
            <article className="admin-panel-card">
              <h2>Erişim ve Onaylar</h2>
              <p><span>MFA · son denetim</span><b className={demo ? 'amber' : 'mint'}>{demo ? 'DEMO' : 'Doğrulandı'}</b></p>
              {(data.verifications ?? []).map((v) => (
                <p key={v.status}><span>Doğrulama · {v.status}</span><b>{v._count}</b></p>
              ))}
              {(data.approvals ?? []).map((a) => (
                <p key={a.state}><span>Çift onay · {a.state}</span><b>{a._count}</b></p>
              ))}
            </article>
            <article className="admin-panel-card">
              <h2>Açık Destek Talepleri</h2>
              <p><span>Açık talepler</span><b>{fmt(data.totals['Açık talepler'] ?? 0)}</b></p>
              {(data.cases ?? []).map((c) => (
                <p key={c.status}><span>{c.status}</span><b>{c._count}</b></p>
              ))}
            </article>
          </div>
        </main>
      );
    }

    // platform
    return (
      <main className="admin-section-view command">
        <div className="admin-section-header">
          <div>
            <h1>Platform, Özellikler &amp; Kararlar</h1>
            <p>Özellik kapıları, senkron işleri, hedefler, öneriler, karar günlüğü ve iç raporlar</p>
          </div>
        </div>
        <div className="admin-card-grid">
          <article className="admin-panel-card">
            <h2>Özellik Kapıları &amp; Senkron</h2>
            {data.gates && (
              <>
                <p><span>Ortam</span><b>{data.gates.environment}</b></p>
                <p><span>Taksonomi sürümü</span><b>v{data.gates.taxonomyVersion ?? '2.0.0'}</b></p>
                <p><span>Canlı veri kapısı</span><b className={data.gates.liveData ? 'mint' : 'amber'}>{data.gates.liveData ? 'Açık' : 'DISABLED'}</b></p>
              </>
            )}
            {(data.syncRuns ?? []).map((s, i) => (
              <p key={s.providerId + i}><span>Senkron · {s.providerId} ({s.freshnessStatus})</span><b>{s.status} ({s.durationMs} ms)</b></p>
            ))}
          </article>
          <article className="admin-panel-card">
            <h2>Hedefler (CEO)</h2>
            <ManagementPanel mode="ceo" org={org} demo={demo} />
          </article>
          <article className="admin-panel-card">
            <h2>Özellik İstekleri</h2>
            <ManagementPanel mode="features" org={org} demo={demo} />
          </article>
          <article className="admin-panel-card">
            <h2>Karar Günlüğü</h2>
            <ManagementPanel mode="decisions" org={org} demo={demo} />
          </article>
          <article className="admin-panel-card">
            <h2>Büyüme Önerileri</h2>
            <ManagementPanel mode="growth" org={org} demo={demo} />
          </article>
          <article className="admin-panel-card">
            <h2>İç Rapor Tanımları</h2>
            <ManagementPanel mode="reports" org={org} demo={demo} />
          </article>
        </div>
      </main>
    );
  };

  return (
    <div className={`admin-console-shell${drawerOpen ? ' drawer-open' : ''}`}>
      <div className="admin-drawer-backdrop" onClick={() => setDrawerOpen(false)} aria-hidden="true" />
      {renderSidebar()}

      <div className="admin-main-wrap">
        <div className="admin-mobile-bar">
          <button
            type="button"
            className="admin-mobile-toggle"
            aria-expanded={drawerOpen}
            aria-controls="admin-unified-sidebar"
            onClick={() => setDrawerOpen((v) => !v)}
          >
            {drawerOpen ? <X size={15} /> : <Menu size={15} />}
            Menü
          </button>
          <span className="admin-mobile-title">{activeSectionMeta.label}</span>
        </div>

        {section !== 'overview' ? (
          renderDedicatedSection()
        ) : (
          <main className="command">
            <header>
              <strong>
                <Boxes />
                FreightOS
              </strong>
              <b>Komuta merkezi</b>
              <span className={demo ? 'amber' : data.scope === 'PLATFORM_AGGREGATED' ? 'cyan' : 'mint'}>
                ● {demo ? 'DEMO' : data.scope === 'PLATFORM_AGGREGATED' ? 'PLATFORM k≥5' : 'LIVE'}
              </span>
              <label>
                <Search size={15} />
                <input
                  placeholder="İl, ilçe, OSB, ürün, araç ara"
                  value={q}
                  onChange={(e) => search(e.target.value)}
                />
              </label>
              {demo ? (
                <span>İzole örneklem</span>
              ) : (
                <>
                  <select
                    aria-label="Kapsam"
                    value={scope}
                    onChange={(e) => {
                      setPage(1);
                      setScope(e.target.value as 'tenant' | 'platform');
                    }}
                  >
                    <option value="tenant">Seçili kurum</option>
                    <option value="platform">Platform geneli (k≥5)</option>
                  </select>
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
                </>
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
                  <button key={key} onClick={() => open([4, 4, 1, 3, 3, 1, 1, 3][i] ?? 0)}>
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
              <select
                aria-label="Yön"
                value={direction}
                onChange={(e) => setDirection(e.target.value as 'both' | 'outbound' | 'inbound')}
              >
                <option value="both">Yön · Tümü</option>
                <option value="outbound">Giden</option>
                <option value="inbound">Gelen</option>
              </select>
              <select
                aria-label="Aşama"
                value={stage}
                onChange={(e) => setStage(e.target.value as StageKey)}
              >
                <option value="">Aşama · Tümü</option>
                {Object.entries(STAGE_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>{label}</option>
                ))}
              </select>
              <div className="metric-toggle" role="group" aria-label="Ölçüt birimi">
                <button aria-pressed={metricMode === 'count'} onClick={() => setMetricMode('count')}>İlan</button>
                <button aria-pressed={metricMode === 'tonnes'} onClick={() => setMetricMode('tonnes')}>Ton</button>
              </div>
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
                      const fresh: Snapshot = await get('admin/overview?purpose=export', org);
                      download(fresh.rows.filter((r) => matches(r) && (!month || month === r.bucket)));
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
                        headers: { 'Content-Type': 'application/json', 'X-Organization-Id': org },
                        body: JSON.stringify({ city, direction, product, vehicle, stage, month, q }),
                      });
                      if (!response.ok) throw Error();
                      const url = URL.createObjectURL(await response.blob());
                      const link = document.createElement('a');
                      link.href = url;
                      link.download = 'freightos-fie-v2.xlsx';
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
              {scopeMessage && <span className="amber">{scopeMessage}</span>}
              {notice}
            </div>

            <div className="panes" style={{ gridTemplateColumns: width + '% 1fr' }}>
              <section className="west">
                <article>
                  <h2>
                    <MapPinned />
                    Türkiye · Yönlü yük akışları{' '}
                    <button
                      className="engine-btn"
                      aria-pressed={mapEngine === 'maplibre'}
                      onClick={() => setMapEngine(mapEngine === 'maplibre' ? 'svg' : 'maplibre')}
                    >
                      {mapEngine === 'maplibre' ? 'Şematik SVG' : 'MapLibre 3D'}
                    </button>
                    <span>
                      {city || 'Tüm iller'} / {metricMode === 'tonnes' ? `${fmt(totalTonnes)} t` : `${fmt(total)} ilan`}
                    </span>
                  </h2>
                  {mapEngine === 'maplibre' ? (
                    <MapLibreAtlas
                      rows={rows}
                      city={city}
                      org={org}
                      demo={demo}
                      metricMode={metricMode}
                      gpsObservations={gps.observations}
                      gpsStatus={gps.status}
                      select={(s) => select(s === city ? '' : s)}
                    />
                  ) : (
                    <Atlas
                      rows={rows}
                      city={city}
                      metricMode={metricMode}
                      gpsObservations={gps.observations}
                      gpsStatus={gps.status}
                      select={(s) => select(s === city ? '' : s)}
                    />
                  )}
                  {city && (
                    <aside>
                      <button onClick={() => select('')}>×</button>
                      <b>{city}</b>
                      <p>
                        Giden {fmt(sumMetric(rows.filter((r) => r.origin === city), metricMode))} {unit} · Gelen{' '}
                        {fmt(sumMetric(rows.filter((r) => r.destination === city), metricMode))} {unit}
                      </p>
                      {products.slice(0, 6).map((p) => (
                        <p key={p.name}>{p.name} · {fmt(Math.round(p.n))} {unit}</p>
                      ))}
                    </aside>
                  )}
                </article>
                <article>
                  <h2>
                    <ChartNoAxesCombined />
                    Aylık talep ({unit}){' '}
                    <span>
                      {prediction
                        ? `ESTIMATED · Sonraki ay ${prediction.next} · MAE ${prediction.mae} · ${prediction.tests} sınama`
                        : 'Tahmin · UNAVAILABLE'}
                    </span>
                  </h2>
                  <div className="bars">
                    {periods.map((p) => (
                      <button
                        key={p.name}
                        aria-pressed={month === p.name}
                        title={`${p.name} · ${fmt(Math.round(p.n))} ${unit}`}
                        onClick={() => date(month === p.name ? '' : p.name)}
                        style={{ height: Math.max(5, (p.n / peak) * 100) + '%' }}
                      >
                        <small>{p.name.slice(5, 7) === '01' ? p.name.slice(0, 4) : p.name.slice(5, 7)}</small>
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
                  {tab === 12 ? (
                    <ManagementPanel mode="simulator" org={org} demo={demo} />
                  ) : tab === 13 ? (
                    <ManagementPanel mode="decisions" org={org} demo={demo} />
                  ) : tab === 14 ? (
                    <ManagementPanel mode="reports" org={org} demo={demo} />
                  ) : tab === 11 ? (
                    <Intelligence
                      rows={history}
                      asOf={data.asOf}
                      select={date}
                      org={org}
                      demo={demo}
                      metricMode={metricMode}
                      categories={data.taxonomy?.categories}
                      districts={data.profiles?.districts}
                      osbs={data.profiles?.osbs}
                      benchmarks={benchmarks}
                      onDictionarySaved={() => setRefreshTick((v) => v + 1)}
                    />
                  ) : tab > 0 && tab < 11 ? (
                    <>
                      {modules[tab].map((k) => (
                        <p key={k}>{k}<b>{fmt(data.totals[k] ?? 0)}</b></p>
                      ))}
                      {tab === 1 && data.fleet?.map((f) => (
                        <p key={f.type + f.status}>{f.type} · {f.status}<b>{f._count}</b></p>
                      ))}
                      {tab === 1 && (
                        <p>
                          Rızalı GPS gözlemleri
                          <b className={gps.status === 'CONSENTED_OBSERVED' ? 'mint' : 'amber'}>
                            {gps.status === 'CONSENTED_OBSERVED' ? `${gps.observations.length} kayıt` : 'UNAVAILABLE'}
                          </b>
                        </p>
                      )}
                      {tab === 2 && group(rows, (r) => r.mode, metricMode).map((g) => (
                        <p key={g.name}>{g.name}<b>{fmt(Math.round(g.n))} {unit}</b></p>
                      ))}
                      {tab === 3 && !!total && (
                        <p>Görünür ilanlarda eşleşme<b>{((100 * rows.reduce((s, r) => s + r.matched, 0)) / total).toFixed(1)}%</b></p>
                      )}
                      {tab === 3 && data.disputes?.map((d) => (
                        <p key={d.status}>Uyuşmazlık · {d.status}<b>{d._count}</b></p>
                      ))}
                      {tab === 4 && <ManagementPanel mode="profiles" org={org} demo={demo} />}
                      {tab === 5 && <ManagementPanel mode="finance" org={org} demo={demo} />}
                      {tab === 10 && <ManagementPanel mode="features" org={org} demo={demo} />}
                      {tab === 5 && (
                        <>
                          <p className="subhead">Kurum sefer defteri (GMV / tenant)</p>
                          {data.finance.map((f) => (
                            <p key={f.kind + f.currency}>{f.kind === 'COST' ? 'Sefer gideri' : 'Sefer geliri'}<b>{f._sum.amount} {f.currency}</b></p>
                          ))}
                          <p className="subhead">Platform kurumsal finans (ayrı)</p>
                          {data.platformFinance?.receivables.map((r) => (
                            <p key={r.status + r.currency}>Alacak · {r.status}<b>{r.amount ?? '—'} {r.currency} ({r.count})</b></p>
                          ))}
                          {data.platformFinance?.supplierBills.map((b) => (
                            <p key={b.status + b.currency}>Tedarikçi · {b.status}<b>{b.billedMinor ?? '—'} {b.currency} alt birim</b></p>
                          ))}
                        </>
                      )}
                      {tab === 6 && data.reconciled?.map((r) => (
                        <div key={r.currency + r.basis + (r.engineVersion ?? '')}>
                          <p>Son onaylar · {r.currency} · {r.basis}{r.engineVersion ? ` · ${r.engineVersion}` : ''}<b>n = {r.n}</b></p>
                          <p>Tahmin / gerçekleşen maliyet<b>{r.estimated ?? 'UNAVAILABLE'} / {r.actual ?? 'UNAVAILABLE'}</b></p>
                          <p>Sapma (bias) / ortalama mutlak hata (MAE)<b>{r.bias ?? 'UNAVAILABLE'} / {r.mae ?? 'UNAVAILABLE'}</b></p>
                        </div>
                      ))}
                      {tab === 7 && !demo && (
                        <>
                          <p>MFA · son denetim<b className="mint">Doğrulandı</b></p>
                          {data.verifications?.map((v) => (<p key={v.status}>Doğrulama · {v.status}<b>{v._count}</b></p>))}
                          {data.approvals?.map((a) => (<p key={a.state}>Çift onay · {a.state}<b>{a._count}</b></p>))}
                        </>
                      )}
                      {tab === 8 && data.cases?.map((c) => (<p key={c.status}>{c.status}<b>{c._count}</b></p>))}
                      {tab === 9 && (
                        <>
                          {data.costs?.map((c, i) => (<p key={i}>{c.category} · {c.basis}<b>{c.amount && c.currency ? `${c.amount} ${c.currency} alt birim` : 'UNAVAILABLE'}</b></p>))}
                          {data.providers.map((f) => (<p key={f.providerId + f.status}>{f.providerId} · {f.status}<b>{Math.round(f._avg.latencyMs)} ms · {f._count}</b></p>))}
                          {data.syncRuns?.map((s, i) => (<p key={s.providerId + i}>Senkron · {s.providerId} · {s.freshnessStatus}<b>{s.status} ({s.durationMs} ms)</b></p>))}
                        </>
                      )}
                      {tab === 10 && data.gates && (
                        <>
                          <p>Ortam<b>{data.gates.environment}</b></p>
                          <p>Taksonomi sürümü<b>v{data.gates.taxonomyVersion ?? '2.0.0'}</b></p>
                          <p>Canlı veri kapısı<b>{data.gates.liveData ? 'Açık' : 'DISABLED'}</b></p>
                        </>
                      )}
                      <p>{missing[tab]}<b className="amber">UNAVAILABLE</b></p>
                    </>
                  ) : (
                    <>
                      <div className="metrics">
                        <div>İlan<b>{fmt(total)}</b></div>
                        <div>Bilinen ton<b>{known ? fmt(totalTonnes) : '—'}</b></div>
                        <div>Ağırlık kapsamı<b>{total ? Math.round((known / total) * 100) + '%' : '—'}</b></div>
                      </div>
                      {products.slice(0, 10).map((p) => (
                        <button className="line" key={p.name} onClick={() => filter(p.name)}>
                          <span>{p.name}</span>
                          <i style={{ width: (p.n / Math.max(1, products[0]?.n ?? 1)) * 40 + '%' }} />
                          {fmt(Math.round(p.n))} {unit}
                        </button>
                      ))}
                      {!total && <p>Görünür grup yok · UNAVAILABLE</p>}
                    </>
                  )}
                </article>

                <article>
                  <h2>
                    <Truck />
                    Koridor sıralaması ({unit}) <span>{routes.length} hat</span>
                  </h2>
                  {routes.slice(0, 15).map(({ name, list, n }, i) => (
                    <button className="route" key={name} onClick={() => select(list[0].origin)}>
                      <small>{String(i + 1).padStart(2, '0')}</small>
                      {name}
                      <b>{fmt(Math.round(n))} {unit}</b>
                      <i style={{ width: (n / Math.max(1, routes[0]?.n ?? 1)) * 100 + '%' }} />
                    </button>
                  ))}
                </article>

                <article>
                  <h2>
                    <Radio />
                    {tab === 11 ? 'Ayrı yaşam döngüsü aşamaları' : 'Olay akışı'}
                    <span>{demo ? 'DEMO' : '60 sn'}</span>
                  </h2>
                  {tab === 11
                    ? (data.stageTotals ?? []).map((st) => (
                        <p key={st.stage}>
                          {STAGE_LABELS[st.stage] ?? st.stage}
                          <b>{metricMode === 'tonnes' ? (st.tonnes !== null ? `${fmt(st.tonnes)} t` : 'UNAVAILABLE') : fmt(st.count)}</b>
                        </p>
                      ))
                    : data.events.map((e, i) => (
                        <p key={i}>
                          <span className={e.kind.includes('iptal') ? 'red' : 'mint'}>●</span>
                          {e.kind}
                          <small>{e.createdAt.slice(11, 16)}</small>
                        </p>
                      ))}
                </article>
              </section>
            </div>

            <footer>
              FreightOS · {demo ? 'Sentetik veri' : data.scope === 'PLATFORM_AGGREGATED' ? 'Platform geneli (k≥5)' : 'Seçili kurum'}{' '}
              · FIE v2 ({data.taxonomy?.subcategoryCount ?? 128} alt kategori) ·{' '}
              {data.coverage
                ? `${data.coverage.hasSuppressedData ? 'Bastırılmış veri mevcut' : 'Bastırma yok'}${data.coverage.truncated ? ' · Kısaltıldı (TRUNCATED)' : ''} · Kapsam %${data.coverage.weightCoveragePct ?? '—'}`
                : 'Kısmi kapsam'}{' '}
              {data.pipeline ? `· Boru hattı: ${data.pipeline.freshnessState} (${data.pipeline.pendingOutboxBuckets} bekliyor)` : ''}{' '}
              · Pazar toplamını göstermez
              {!demo && data.coverage && (
                <span className="pager">
                  <button aria-label="Önceki sayfa" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                    <ChevronLeft size={13} />
                  </button>
                  S.{page}
                  <button
                    aria-label="Sonraki sayfa"
                    disabled={scope === 'platform' || !data.coverage.truncated}
                    title={scope === 'platform' ? 'Platform kapsamında yalnızca 1. sayfa desteklenir' : undefined}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    <ChevronRight size={13} />
                  </button>
                </span>
              )}
              <span>GPS · {gps.status === 'CONSENTED_OBSERVED' ? 'CONSENTED' : 'UNAVAILABLE'}</span>
            </footer>
          </main>
        )}
      </div>
    </div>
  );
}

export default function Admin() {
  return (
    <Suspense fallback={<div style={{ padding: 24, color: '#93a8b4', fontFamily: 'monospace' }}>Admin Konsolu yükleniyor…</div>}>
      <UnifiedAdminConsoleInner />
    </Suspense>
  );
}
