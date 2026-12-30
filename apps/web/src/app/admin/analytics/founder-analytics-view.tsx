'use client';
import Link from 'next/link';
import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowLeft,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Download,
  Landmark,
  Layers,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import {
  CohortHeatmap,
  DonutChart,
  EmptyState,
  GroupedBarChart,
  HorizontalBarList,
  MultiLineChart,
  SkeletonDashboard,
  Sparkline,
  WaterfallChart,
  downloadCsv,
  formatMoney,
  formatNum,
} from './charts';
import type { FounderAnalyticsPayload, KpiItem } from './types';
import './analytics.css';

export type AnalyticsTabKey =
  | 'overview'
  | 'membership'
  | 'revenue'
  | 'expenses'
  | 'cashflow'
  | 'ar_ap'
  | 'quality';

const TABS: Array<{ key: AnalyticsTabKey; label: string; icon: typeof Activity }> = [
  { key: 'overview', label: 'Genel Bakış', icon: Activity },
  { key: 'membership', label: 'Üyelik & Müşteriler', icon: Users },
  { key: 'revenue', label: 'Gelir', icon: TrendingUp },
  { key: 'expenses', label: 'Giderler & Maliyet', icon: Layers },
  { key: 'cashflow', label: 'Nakit Akışı', icon: Wallet },
  { key: 'ar_ap', label: 'Alacak & Borç', icon: ReceiptText },
  { key: 'quality', label: 'Veri Kalitesi & Metodoloji', icon: ShieldCheck },
];

const SERIES_COLORS = ['var(--fa-s1)', 'var(--fa-s2)', 'var(--fa-s3)', 'var(--fa-s4)', 'var(--fa-s5)'];

function StatusBadge({ status }: { status: string }) {
  const cls = status.toLowerCase();
  return <span className={`fa-badge ${cls}`}>{status}</span>;
}

function DeltaPill({ item }: { item: KpiItem }) {
  if (item.deltaPct === null) {
    return (
      <span className="fa-delta-pill flat">
        {item.deltaReason === 'PREV_ZERO' ? 'Önc. 0' : 'Önc. yok'}
      </span>
    );
  }
  const pctNum = Number(item.deltaPct);
  const up = pctNum > 0;
  const down = pctNum < 0;
  const goodDir = item.goodDirection ?? 'up';
  const tone =
    !up && !down
      ? 'flat'
      : goodDir === 'neutral'
        ? 'flat'
        : (up && goodDir === 'up') || (down && goodDir === 'down')
          ? 'good'
          : 'bad';
  return (
    <span className={`fa-delta-pill ${tone}`}>
      {up ? <ArrowUpRight size={12} aria-hidden="true" /> : down ? <ArrowDownRight size={12} aria-hidden="true" /> : null}
      {up ? '+' : ''}
      {item.deltaPct}%
    </span>
  );
}

/** Exact minor-unit decimal subtraction without floating-point drift. */
function diffMoneyDecimal(a: string, b: string): string {
  const toCents = (s: string) => {
    const neg = s.trim().startsWith('-');
    const clean = s.trim().replace('-', '');
    const [whole = '0', frac = '0'] = clean.split('.');
    const f = `${frac}00`.slice(0, 2);
    const val = BigInt(whole || '0') * BigInt(100) + BigInt(f);
    return neg ? -val : val;
  };
  const d = toCents(a) - toCents(b);
  const neg = d < BigInt(0);
  const abs = neg ? -d : d;
  return `${neg ? '-' : ''}${abs / BigInt(100)}.${String(abs % BigInt(100)).padStart(2, '0')}`;
}

export function FounderAnalyticsView({
  embedded = false,
  orgIdOverride = '',
  demo = false,
  initialTab = 'overview',
}: {
  embedded?: boolean;
  orgIdOverride?: string;
  demo?: boolean;
  initialTab?: AnalyticsTabKey;
}) {
  const [activeTab, setActiveTab] = useState<AnalyticsTabKey>(initialTab);
  const [period, setPeriod] = useState('last_12m');
  const [currency, setCurrency] = useState('TRY');
  const [granularity, setGranularity] = useState('monthly');
  const [segment, setSegment] = useState('ALL');
  const [revenueCategory, setRevenueCategory] = useState('ALL');
  const [expenseCategory, setExpenseCategory] = useState('ALL');
  const [chartMetric, setChartMetric] = useState<'all' | 'revenue' | 'net'>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [localOrgId, setLocalOrgId] = useState('');
  const [orgs, setOrgs] = useState<Array<{ id: string; name: string }>>([]);
  const [data, setData] = useState<FounderAnalyticsPayload | null>(null);
  const [loadedKey, setLoadedKey] = useState<string>('');
  const [orgsEmpty, setOrgsEmpty] = useState(false);
  const [errorState, setErrorState] = useState<{ key: string; code: string } | null>(null);
  const [orgErrorCode, setOrgErrorCode] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const effectiveOrgId = orgIdOverride || localOrgId;
  const currentRequestKey = `${effectiveOrgId}|${period}|${dateFrom}|${dateTo}|${currency}|${granularity}|${segment}|${revenueCategory}|${expenseCategory}|${page}|${refreshTick}`;
  // Invalidate once when leaving a report. Returning to its filters requires a fresh response.
  if (loadedKey && loadedKey !== currentRequestKey) setLoadedKey('');
  const errorCode = orgErrorCode ?? (errorState && errorState.key === currentRequestKey ? errorState.code : null);
  const isWaitingForCustomDates = period === 'custom' && (!dateFrom || !dateTo);
  const isInvalidCustomRange = period === 'custom' && Boolean(dateFrom && dateTo && dateFrom > dateTo);
  const isStaleForCurrentFilters = Boolean(data) && loadedKey !== currentRequestKey && !isWaitingForCustomDates && !isInvalidCustomRange;
  const isFetching = !demo && !orgsEmpty && !isWaitingForCustomDates && !isInvalidCustomRange && loadedKey !== currentRequestKey && !errorCode;

  useEffect(() => {
    if (demo || orgIdOverride) return;
    fetch('/api/v1/organizations', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((body: { organizations?: Array<{ id: string; name: string }>; items?: Array<{ id: string; name: string }> }) => {
        const list = body.organizations ?? body.items ?? [];
        setOrgs(list);
        if (list[0]) setLocalOrgId(list[0].id);
        else setOrgsEmpty(true);
      })
      .catch((st) => {
        setOrgErrorCode(String(st));
        setOrgsEmpty(true);
      });
  }, [demo, orgIdOverride]);

  useEffect(() => {
    if (demo || !effectiveOrgId || isWaitingForCustomDates || isInvalidCustomRange) return;
    const ctrl = new AbortController();
    const params = new URLSearchParams({
      period,
      currency,
      granularity,
      segment,
      revenueCategory,
      expenseCategory,
      page: String(page),
      pageSize: '20',
    });
    if (period === 'custom' && dateFrom && dateTo) {
      params.set('dateFrom', dateFrom);
      params.set('dateTo', dateTo);
    }
    fetch(`/api/v1/admin/founder-analytics?${params.toString()}`, {
      headers: { 'X-Organization-Id': effectiveOrgId },
      cache: 'no-store',
      signal: ctrl.signal,
    })
      .then(async (res) => {
        if (ctrl.signal.aborted) return;
        if (!res.ok) {
          setData(null);
          setLoadedKey('');
          setErrorState({ key: currentRequestKey, code: String(res.status) });
        } else {
          const json = (await res.json()) as FounderAnalyticsPayload;
          if (ctrl.signal.aborted) return;
          setErrorState(null);
          setData(json);
          setLoadedKey(currentRequestKey);
        }
      })
      .catch((err) => {
        if (!ctrl.signal.aborted && (err as { name?: string })?.name !== 'AbortError') {
          setData(null);
          setLoadedKey('');
          setErrorState({ key: currentRequestKey, code: 'NETWORK' });
        }
      });
    return () => ctrl.abort();
  }, [demo, effectiveOrgId, isWaitingForCustomDates, isInvalidCustomRange, period, currency, granularity, segment, revenueCategory, expenseCategory, page, dateFrom, dateTo, refreshTick, currentRequestKey]);

  const hasCustomFilters =
    period !== 'last_12m' ||
    currency !== 'TRY' ||
    granularity !== 'monthly' ||
    segment !== 'ALL' ||
    revenueCategory !== 'ALL' ||
    expenseCategory !== 'ALL';

  const resetFilters = () => {
    setPeriod('last_12m');
    setCurrency('TRY');
    setGranularity('monthly');
    setSegment('ALL');
    setRevenueCategory('ALL');
    setExpenseCategory('ALL');
    setDateFrom('');
    setDateTo('');
    setPage(1);
  };

  const handleRefresh = () => {
    if (demo) return;
    setRefreshTick((t) => t + 1);
  };

  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      setActiveTab(TABS[(idx + 1) % TABS.length].key);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setActiveTab(TABS[(idx - 1 + TABS.length) % TABS.length].key);
    }
  };

  const currentReport = data && effectiveOrgId && !orgsEmpty && !errorCode && loadedKey === currentRequestKey
    && !isWaitingForCustomDates && !isInvalidCustomRange && data.currency === currency;
  const canExport = currentReport && data.monthlyTrends.length > 0;
  const handleExportTrendsCsv = () => {
    if (!canExport) return;
    downloadCsv(
      `freightos-founder-analytics-${data.currency}-${data.comparisonBasis.dateFrom}_${data.comparisonBasis.dateTo}.csv`,
      ['Dönem', 'ParaBirimi', 'Gelir', 'Gider', 'NetFaaliyet', 'NakitGiris', 'NakitCikis', 'NetNakit', 'KapanisNakit', 'YeniKayit', 'DogrulanmisUye', 'MAU', 'YeniKurum'],
      data.monthlyTrends.map((t) => [
        t.period,
        data.currency,
        t.revenue,
        t.expenses,
        t.netOperatingResult,
        t.cashInflow,
        t.cashOutflow,
        t.netCashFlow,
        t.closingCashBalance ?? '',
        t.newRegistrations,
        t.newVerifiedMembers,
        t.mau,
        t.newOrgs,
      ]),
    );
  };

  const expenseMonthlySeries = useMemo(() => {
    if (!data?.expenses.byMonthByAccount || data.expenses.byMonthByAccount.length === 0) return null;
    const codes = Array.from(new Set(data.expenses.byMonthByAccount.map((r) => r.code))).sort();
    const points = data.monthlyTrends.map((t) => ({
      label: t.period,
      values: codes.map((c) => {
        const hit = data.expenses.byMonthByAccount?.find((r) => r.period === t.period && r.code === c);
        return hit ? Number(hit.amount) : 0;
      }),
    }));
    const series = codes.map((c, i) => ({
      name: data.expenses.byAccount.find((a) => a.code === c)?.name ?? c,
      color: SERIES_COLORS[i % SERIES_COLORS.length],
    }));
    return { points, series };
  }, [data]);

  const totalPages = data
    ? Math.max(1, Math.ceil(Math.max(data.pagination.supplierBillsTotal, data.pagination.subscriptionsTotal) / data.pagination.pageSize))
    : 1;

  if (demo) {
    return (
      <section className="fa-shell fa-embedded">
        <div className="fa-banner nodata" role="status">
          <span>
            <strong>DEMO MODU — Canlı API Çağrısı Yapılmıyor:</strong>{' '}
            Founder Analytics yalnızca kimlik doğrulamalı, MFA yükseltmeli ve çift izin listeli oturumlarda gerçek PostgreSQL verisiyle çalışır.
          </span>
          <span>NO_DATA · LIVE_DATA_PRODUCTION_GATE=false</span>
        </div>
        <EmptyState
          kind="no_data"
          message="İzole demo modunda gerçek kurucu finansı, üyelik ve muhasebe verileri asla sahte rakamlarla doldurulmaz."
        />
      </section>
    );
  }

  if (errorCode === '401' || errorCode === '403') {
    return (
      <section className={`fa-shell${embedded ? ' fa-embedded' : ''}`}>
        <div className="fa-locked">
          <ShieldAlert size={40} style={{ margin: '0 auto', color: 'var(--fos-danger)' }} />
          <h1>Yetkisiz Erişim ({errorCode})</h1>
          <p>
            Founder Analytics yalnızca aktif, doğrulanmış, taze MFA yükseltmeli ve hem{' '}
            <code>PLATFORM_ANALYTICS_ADMIN_USER_IDS</code> hem de{' '}
            <code>ADMIN_FINANCE_READ_USER_IDS</code> listesinde tanımlı yöneticilere açıktır.
          </p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            {!embedded && (
              <Link href="/admin" className="fa-btn">
                <ArrowLeft size={14} /> Komuta Merkezine Dön
              </Link>
            )}
            <Link href="/login" className="fa-btn primary">
              Oturum Aç / MFA
            </Link>
          </div>
        </div>
      </section>
    );
  }

  const membershipEmptyKind = data?.dataStatus === 'NO_DATA' ? 'no_data' : 'unavailable';
  const ledgerEmptyKind = data?.coverage.journalEntriesCount === 0 ? 'no_data' : 'unavailable';

  return (
    <div className={`fa-shell${embedded ? ' fa-embedded' : ''}`}>
      <div className="fa-container">
        <header className="fa-header">
          <div className="fa-brand">
            <div className="fa-brand-title">
              {embedded ? (
                <h2>Founder Analytics</h2>
              ) : (
                <h1>FreightOS | Founder Analytics</h1>
              )}
              <p>Executive Membership &amp; Financial Command Center</p>
            </div>
            <div className="fa-badge-cluster">
              {data && <StatusBadge status={data.dataStatus} />}
              {data?.environment && (
                <span className="fa-badge env" title={`Veritabanı: ${data.environment.databaseName}`}>
                  {data.environment.datasetClassification} · {data.environment.databaseName}
                </span>
              )}
            </div>
          </div>

          <div className="fa-header-actions">
            {!embedded && (
              <Link href="/admin" className="fa-btn">
                <ArrowLeft size={14} /> Operasyon
              </Link>
            )}
            {!orgIdOverride && orgs.length > 0 && (
              <select
                className="fa-select"
                aria-label="Kurum bağlamı"
                value={effectiveOrgId}
                onChange={(e) => {
                  setPage(1);
                  setLocalOrgId(e.target.value);
                }}
              >
                {orgs.map((o) => (
                  <option key={o.id} value={o.id}>{o.name}</option>
                ))}
              </select>
            )}
            <button className="fa-btn" type="button" onClick={handleExportTrendsCsv} disabled={!canExport}>
              <Download size={13} /> CSV
            </button>
            <button className="fa-btn primary" type="button" onClick={handleRefresh} disabled={isFetching}>
              <RefreshCw size={13} /> Yenile
            </button>
          </div>
        </header>

        <section className="fa-filters" aria-label="Analitik filtreleri">
          <label className="fa-filter-group">
            Dönem
            <select className="fa-select" value={period} onChange={(e) => { setPage(1); setPeriod(e.target.value); }}>
              <option value="mtd">Bu ay (bugüne dek)</option>
              <option value="prev_month_equiv">Önceki ay (eşdeğer gün)</option>
              <option value="prev_full_month">Önceki tam ay</option>
              <option value="qtd">Çeyrek başından bugüne (QoQ)</option>
              <option value="yoy">Yıl başından bugüne (YoY)</option>
              <option value="last_12m">Son 12 ay</option>
              <option value="custom">Özel aralık</option>
            </select>
          </label>
          {period === 'custom' && (
            <>
              <input className="fa-input" type="date" aria-label="Başlangıç tarihi" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
              <input className="fa-input" type="date" aria-label="Bitiş tarihi" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
            </>
          )}
          <label className="fa-filter-group">
            Para birimi
            <select className="fa-select" value={currency} onChange={(e) => setCurrency(e.target.value)}>
              <option value="TRY">TRY</option>
              <option value="EUR">EUR</option>
              <option value="USD">USD</option>
              <option value="GBP">GBP</option>
            </select>
          </label>
          <label className="fa-filter-group">
            Kırılım
            <select className="fa-select" value={granularity} onChange={(e) => setGranularity(e.target.value)}>
              <option value="monthly">Aylık</option>
              <option value="yearly">Yıllık</option>
            </select>
          </label>
          <label className="fa-filter-group">
            Segment
            <select className="fa-select" value={segment} onChange={(e) => { setPage(1); setSegment(e.target.value); }}>
              <option value="ALL">Tümü</option>
              <option value="CARRIER">CARRIER</option>
              <option value="SHIPPER">SHIPPER</option>
              <option value="FORWARDER">FORWARDER</option>
              <option value="MULTI_ACTIVITY">Çok Faaliyetli</option>
            </select>
          </label>
          <label className="fa-filter-group">
            Gelir tipi
            <select className="fa-select" value={revenueCategory} onChange={(e) => setRevenueCategory(e.target.value)}>
              <option value="ALL">Tümü</option>
              <option value="SAAS">SaaS (4000)</option>
              <option value="USAGE">Hizmet/Kullanım (4100)</option>
              <option value="OTHER">Diğer</option>
            </select>
          </label>
          <label className="fa-filter-group">
            Gider hesabı
            <select className="fa-select" value={expenseCategory} onChange={(e) => setExpenseCategory(e.target.value)}>
              <option value="ALL">Tümü</option>
              <option value="5000">5000 · Altyapı/Cloud</option>
              <option value="5100">5100 · Harita/API</option>
              <option value="5200">5200 · Pazarlama</option>
              <option value="5300">5300 · Personel</option>
              <option value="5400">5400 · Hukuk/İdari</option>
            </select>
          </label>
          {hasCustomFilters && (
            <button type="button" className="fa-btn" onClick={resetFilters}>
              <RotateCcw size={12} /> Sıfırla
            </button>
          )}
          <span className="fa-freshness">
            {currentReport
              ? `Güncel: ${data.asOf.slice(0, 19).replace('T', ' ')} UTC`
              : isFetching
                ? 'Yükleniyor...'
                : 'Veri yok'}
          </span>
        </section>

        {errorCode && errorCode !== '401' && errorCode !== '403' && (
          <div className="fa-banner error" role="alert">
            Analitik verisi alınamadı (Hata: {errorCode}). Eski veriler temizlendi; lütfen oturum ve veritabanı bağlantısını kontrol edin.
          </div>
        )}

        {isWaitingForCustomDates && !errorCode && (
          <div className="fa-banner nodata" role="status">
            <span>
              <strong>Özel tarih aralığı bekleniyor:</strong> Sonuçları yüklemek için başlangıç ve bitiş tarihlerini seçin. Önceki filtre verileri gizlendi.
            </span>
          </div>
        )}

        {isInvalidCustomRange && !errorCode && (
          <div className="fa-banner error" role="alert">
            Geçersiz tarih aralığı: Başlangıç tarihi bitiş tarihinden sonra olamaz. Önceki filtre verileri gizlendi.
          </div>
        )}

        {(isFetching || isStaleForCurrentFilters) && !errorCode && (
          <div aria-live="polite">
            {isStaleForCurrentFilters && (
              <div className="fa-banner nodata" role="status">
                <span><strong>Filtreler uygulanıyor:</strong> Seçili yeni filtreler için güncel veriler alınıyor…</span>
              </div>
            )}
            <SkeletonDashboard />
          </div>
        )}

        {currentReport && (
          <>
            {data.dataStatus === 'NO_DATA' ? (
              <div className="fa-banner nodata" role="status">
                <span>
                  <strong>NO_DATA — İzole Veritabanı Boş ({data.environment?.databaseName ?? 'local'}):</strong>{' '}
                  Bu ortamda henüz gerçek kullanıcı, kurum veya kurumsal yevmiye kaydı yok. Hiçbir sahte iş verisi gösterilmemektedir.
                </span>
                <span>LIVE_DATA_PRODUCTION_GATE=false</span>
              </div>
            ) : (
              <div className="fa-banner" role="note">
                <span>
                  <strong>Karşılaştırma ({data.comparisonBasis.dateFrom} → {data.comparisonBasis.dateTo} vs {data.comparisonBasis.prevDateFrom} → {data.comparisonBasis.prevDateTo}):</strong>{' '}
                  {data.comparisonBasis.explanation}
                </span>
                <span>Kiracı GMV &amp; kurucu fonlaması gelir dışı · LIVE_DATA_PRODUCTION_GATE=false</span>
              </div>
            )}

            <nav className="fa-tabs" role="tablist" aria-label="Founder Analytics bölümleri">
              {TABS.map((tab, idx) => {
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    id={`tab-${tab.key}`}
                    aria-selected={activeTab === tab.key}
                    aria-controls={`panel-${tab.key}`}
                    tabIndex={activeTab === tab.key ? 0 : -1}
                    className="fa-tab"
                    onClick={() => setActiveTab(tab.key)}
                    onKeyDown={(e) => handleTabKeyDown(e, idx)}
                  >
                    <Icon size={14} aria-hidden="true" />
                    {tab.label}
                  </button>
                );
              })}
            </nav>

            {/* ── TAB 1: OVERVIEW ─────────────────────────────────────────── */}
            {activeTab === 'overview' && (
              <section role="tabpanel" id="panel-overview" aria-labelledby="tab-overview">
                <div className="fa-section-title">
                  Yönetici Özeti <span>12 temel üyelik ve finans göstergesi · Sabit polariteli değişim rozetleri</span>
                </div>
                <div className="fa-kpi-grid" aria-label="Ana KPI kartları">
                  {data.kpis.map((k) => {
                    const display =
                      k.current === null
                        ? k.status === 'NO_DATA'
                          ? 'NO_DATA'
                          : 'UNAVAILABLE'
                        : k.currency
                          ? formatMoney(k.current, k.currency)
                          : formatNum(k.current);
                    const sparkColor = k.goodDirection === 'down' ? 'var(--fa-s5)' : 'var(--fa-s1)';
                    return (
                      <article className="fa-kpi-card" key={k.key}>
                        <div className="fa-kpi-top">
                          <span className="fa-kpi-label">{k.label}</span>
                          <StatusBadge status={k.status} />
                        </div>
                        <div className="fa-kpi-main">
                          <div className={`fa-kpi-value${k.current === null ? ' muted' : ''}`}>{display}</div>
                          {k.sparkline && <Sparkline data={k.sparkline} color={sparkColor} />}
                        </div>
                        <div className="fa-kpi-meta">
                          <DeltaPill item={k} />
                          <span className="fa-kpi-source" title={k.source}>
                            {k.previous !== null
                              ? `Önc: ${k.currency ? formatMoney(k.previous, k.currency) : formatNum(k.previous)}`
                              : k.source}
                          </span>
                        </div>
                      </article>
                    );
                  })}
                </div>

                <div className="fa-section-title">
                  Temel Trendler
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <select className="fa-select" aria-label="Trend metriği" value={chartMetric} onChange={(e) => setChartMetric(e.target.value as 'all' | 'revenue' | 'net')}>
                      <option value="all">Gelir / Gider / Net</option>
                      <option value="revenue">Yalnız Gelir</option>
                      <option value="net">Yalnız Net Sonuç</option>
                    </select>
                  </span>
                </div>

                <div className="fa-chart-grid">
                  <article className="fa-chart-card wide">
                    <div className="fa-chart-head">
                      <div>
                        <h3>Gelir vs Gider ve Net Faaliyet Sonucu</h3>
                        <small>corp_journal_entries_v1 ({data.currency}) · Tüm seçili dönem ayları ({data.monthlyTrends.length} nokta)</small>
                      </div>
                      <StatusBadge status={data.coverage.journalEntriesCount > 0 ? 'COMPUTED' : 'NO_DATA'} />
                    </div>
                    <div className="fa-chart-body">
                      <MultiLineChart
                        ariaLabel="Gelir ve gider trend grafiği"
                        currency={data.currency}
                        emptyKind={ledgerEmptyKind}
                        emptyMessage="Bu dönem/para biriminde kayıtlı kurumsal yevmiye (4000–5400) bulunamadı."
                        points={data.monthlyTrends.map((t) => ({
                          label: t.period,
                          values:
                            chartMetric === 'revenue'
                              ? [Number(t.revenue)]
                              : chartMetric === 'net'
                                ? [Number(t.netOperatingResult)]
                                : [Number(t.revenue), Number(t.expenses), Number(t.netOperatingResult)],
                        }))}
                        series={
                          chartMetric === 'revenue'
                            ? [{ name: 'Gelir', color: 'var(--fa-s1)', area: true }]
                            : chartMetric === 'net'
                              ? [{ name: 'Net Faaliyet', color: 'var(--fa-s2)', area: true }]
                              : [
                                  { name: 'Gelir', color: 'var(--fa-s1)', area: true },
                                  { name: 'Gider', color: 'var(--fa-s5)' },
                                  { name: 'Net Sonuç', color: 'var(--fa-s2)', dashed: true },
                                ]
                        }
                      />
                    </div>
                  </article>

                  <article className="fa-chart-card">
                    <div className="fa-chart-head">
                      <div>
                        <h3>Nakit Akışı Özeti</h3>
                        <small>Hesap 1000 · cash_date bazlı (tahakkuktan ayrı)</small>
                      </div>
                      <StatusBadge status={data.coverage.journalEntriesCount > 0 ? 'COMPUTED' : 'NO_DATA'} />
                    </div>
                    <div className="fa-chart-body">
                      <GroupedBarChart
                        ariaLabel="Aylık nakit giriş ve çıkışı"
                        currency={data.currency}
                        emptyKind={ledgerEmptyKind}
                        height={230}
                        emptyMessage="Nakit hareketi (cash_date) kaydı bulunamadı."
                        points={data.monthlyTrends.map((t) => ({
                          label: t.period,
                          values: [Number(t.cashInflow), Number(t.cashOutflow), Number(t.netCashFlow)],
                        }))}
                        series={[
                          { name: 'Giriş', color: 'var(--fa-s1)' },
                          { name: 'Çıkış', color: 'var(--fa-s5)' },
                          { name: 'Net', color: 'var(--fa-s2)' },
                        ]}
                      />
                    </div>
                  </article>

                  <article className="fa-chart-card wide">
                    <div className="fa-chart-head">
                      <div>
                        <h3>Üye Büyümesi ve MAU</h3>
                        <small>Yeni doğrulanmış kayıtlar &amp; AuditLog.LOGIN_SUCCEEDED</small>
                      </div>
                      <StatusBadge status={data.growth.historyStatus} />
                    </div>
                    <div className="fa-chart-body">
                      <MultiLineChart
                        ariaLabel="Üye büyümesi ve aylık aktif kullanıcılar"
                        emptyKind={membershipEmptyKind}
                        emptyMessage="Bu dönemde kayıtlı kullanıcı veya giriş olayı bulunamadı."
                        points={data.monthlyTrends.map((t) => ({
                          label: t.period,
                          values: [t.newVerifiedMembers, t.mau],
                        }))}
                        series={[
                          { name: 'Yeni Doğrulanmış Üye', color: 'var(--fa-s1)', area: true },
                          { name: 'MAU (Giriş)', color: 'var(--fa-s2)' },
                        ]}
                      />
                    </div>
                  </article>

                  <article className="fa-chart-card">
                    <div className="fa-chart-head">
                      <div>
                        <h3>Gelir Kaynağı Özeti</h3>
                        <small>Tıklayarak Gelir sekmesine geç</small>
                      </div>
                      <button type="button" className="fa-btn" onClick={() => setActiveTab('revenue')}>Detay</button>
                    </div>
                    <div className="fa-chart-body">
                      <DonutChart
                        ariaLabel="Gelir bileşimi"
                        currency={data.currency}
                        emptyKind={ledgerEmptyKind}
                        emptyMessage="Kayıtlı gelir hesabı hareketi yok."
                        slices={[
                          { label: 'SaaS (4000)', value: Number(data.revenue.saasRevenue ?? 0), color: 'var(--fa-s1)' },
                          { label: 'Kullanım (4100)', value: Number(data.revenue.usageRevenue ?? 0), color: 'var(--fa-s2)' },
                          { label: 'Diğer', value: Number(data.revenue.otherRevenue ?? 0), color: 'var(--fa-s3)' },
                        ]}
                      />
                    </div>
                  </article>
                </div>
              </section>
            )}

            {/* ── TAB 2: MEMBERSHIP & CUSTOMERS ───────────────────────────── */}
            {activeTab === 'membership' && (
              <section role="tabpanel" id="panel-membership" aria-labelledby="tab-membership">
                <div className="fa-section-title">
                  Üyelik ve Müşteri KPI’ları <span>20 temel metrik · DISTINCT userId ile tekilleştirilmiş</span>
                </div>
                <div className="fa-kpi-grid compact">
                  {[
                    { l: 'Toplam Kayıtlı', v: formatNum(data.membership.totalRegisteredUsers) },
                    { l: 'Aktif Bireysel Üye', v: formatNum(data.membership.activeUniqueMembers) },
                    { l: 'Doğrulanmış Kullanıcı', v: formatNum(data.membership.activeVerifiedUsers) },
                    { l: 'Aktif Kurum', v: formatNum(data.membership.uniqueActiveOrganizations) },
                    { l: 'CARRIER Kurum*', v: formatNum(data.segments.carrierOrgs) },
                    { l: 'SHIPPER Kurum*', v: formatNum(data.segments.shipperOrgs) },
                    { l: 'FORWARDER Kurum*', v: formatNum(data.segments.forwarderOrgs) },
                    { l: 'Çok Faaliyetli Kurum', v: formatNum(data.segments.multiActivityOrgs) },
                    { l: 'Filo Yöneticileri', v: formatNum(data.segments.activeFleetManagers) },
                    { l: 'Dispatcher (Tekil)', v: formatNum(data.membership.distinctDispatchers ?? 0) },
                    { l: 'Aktif Sürücü Hesabı', v: formatNum(data.segments.activeDriverAccounts) },
                    { l: 'Sürücü Profili (Driver)', v: formatNum(data.segments.activeDriverProfiles) },
                    { l: 'MAU (30g)', v: formatNum(data.growth.mau) },
                    { l: 'Yeni Kayıt (Dönem)', v: formatNum(data.growth.newRegistrationsInPeriod) },
                    { l: 'Yeni Kurum (Dönem)', v: formatNum(data.growth.newOrgsInPeriod) },
                    {
                      l: 'Ücretli Kurum',
                      v:
                        data.subscriptions.activePaidOrgsInCurrency !== undefined &&
                        data.subscriptions.activePaidOrgsInCurrency !== data.subscriptions.activePaidOrgs
                          ? `${formatNum(data.subscriptions.activePaidOrgs)} (${data.subscriptions.activePaidOrgsInCurrency} ${data.currency})`
                          : formatNum(data.subscriptions.activePaidOrgs),
                    },
                    { l: 'Ücretsiz Kurum', v: formatNum(data.subscriptions.freeOrgs) },
                    { l: 'Askıya/Pasif Hesap', v: formatNum(data.membership.disabledAccounts + data.membership.unverifiedAccounts) },
                    { l: 'Üyelik Giriş (Dönem)', v: data.growth.joinedInPeriod !== null && data.growth.joinedInPeriod !== undefined ? formatNum(data.growth.joinedInPeriod) : 'UNAVAILABLE' },
                    { l: 'Üyelik Çıkış / Net', v: data.growth.leftInPeriod !== null && data.growth.leftInPeriod !== undefined ? `${formatNum(data.growth.leftInPeriod)} / ${formatNum(data.growth.netMembershipGrowthInPeriod ?? 0)}` : 'UNAVAILABLE' },
                  ].map((item) => (
                    <article className="fa-kpi-card" key={item.l}>
                      <span className="fa-kpi-label">{item.l}</span>
                      <div className={`fa-kpi-value sm${item.v === 'UNAVAILABLE' ? ' muted' : ''}`}>{item.v}</div>
                    </article>
                  ))}
                </div>

                {data.membership.reconciliation && (
                  <>
                    <div className="fa-section-title">
                      Üyelik ve Segment Mutabakatı <span>Örtüşen roller ve çok faaliyetli kurumlar matematiksel olarak ayrıştırılır</span>
                    </div>
                    <div className="fa-recon-grid">
                      <div className="fa-recon-card">
                        <h4>Kurum Segment Toplam Kontrolü</h4>
                        <div>Toplam Kurum: <b>{data.membership.reconciliation.totalOrganizations}</b></div>
                        <div>Ayrık Toplam: <b>{data.membership.reconciliation.exclusiveOrgSum}</b> (Yalnız CARRIER {data.membership.reconciliation.carrierOnlyOrgs} + Yalnız SHIPPER {data.membership.reconciliation.shipperOnlyOrgs} + Yalnız FORWARDER {data.membership.reconciliation.forwarderOnlyOrgs} + Çok Faaliyetli {data.membership.reconciliation.multiActivityOrgs} + Sınıfsız {data.membership.reconciliation.unclassifiedOrgs})</div>
                        <div>Üyesiz Kurum: <b>{data.membership.orgsWithoutActiveMembers ?? 0}</b></div>
                      </div>
                      <div className="fa-recon-card">
                        <h4>Filo Yöneticisi Birleşim Kontrolü</h4>
                        <div>CARRIER OWNER: <b>{data.membership.reconciliation.carrierOwners}</b> · ADMIN: <b>{data.membership.reconciliation.carrierAdmins}</b> · DISPATCHER: <b>{data.membership.reconciliation.carrierDispatchers}</b></div>
                        <div>Tekil Filo Yöneticisi (Birleşim): <b>{data.membership.reconciliation.fleetManagersUnion}</b></div>
                        <div>CARRIER dışı OWNER/ADMIN/DISPATCHER: <b>{data.membership.reconciliation.nonCarrierManagers}</b></div>
                      </div>
                      <div className="fa-recon-card">
                        <h4>Çoklu Rol &amp; Tarihçe Kapsamı</h4>
                        <div>Toplam Rol Ataması: <b>{data.membership.totalMembershipAssignments}</b> · Tekil Üye: <b>{data.membership.activeUniqueMembers}</b></div>
                        <div>Çoklu Role Sahip Kullanıcı: <b>{data.membership.reconciliation.usersWithMultipleRoles}</b></div>
                        <div>Tarihçe Başlangıcı: <b>{data.growth.historyAvailableFrom ? data.growth.historyAvailableFrom.slice(0, 10) : 'UNAVAILABLE'}</b></div>
                      </div>
                    </div>
                  </>
                )}

                <div className="fa-section-title">Üyelik Grafikleri</div>
                <div className="fa-chart-grid">
                  <article className="fa-chart-card wide">
                    <div className="fa-chart-head">
                      <div>
                        <h3>Kurum Büyümesi (Segment Bazlı)</h3>
                        <small>Aylık yeni eklenen kurum sayıları</small>
                      </div>
                      <StatusBadge status={data.dataStatus === 'NO_DATA' ? 'NO_DATA' : 'COMPUTED'} />
                    </div>
                    <div className="fa-chart-body">
                      <MultiLineChart
                        ariaLabel="Segment bazlı kurum büyümesi"
                        emptyKind={membershipEmptyKind}
                        emptyMessage="Bu dönemde yeni kurum kaydı bulunamadı."
                        points={data.monthlyTrends.map((t) => ({
                          label: t.period,
                          values: [t.newOrgs, t.newCarrierOrgs, t.newShipperOrgs, t.newForwarderOrgs],
                        }))}
                        series={[
                          { name: 'Toplam', color: 'var(--fa-s1)', area: true },
                          { name: 'CARRIER', color: 'var(--fa-s2)' },
                          { name: 'SHIPPER', color: 'var(--fa-s3)' },
                          { name: 'FORWARDER', color: 'var(--fa-s4)' },
                        ]}
                      />
                    </div>
                  </article>

                  <article className="fa-chart-card">
                    <div className="fa-chart-head">
                      <div>
                        <h3>Rol Dağılımı (Tekil)</h3>
                        <small>Roller örtüşebilir; tekil üye toplamı ayrıdır</small>
                      </div>
                      <StatusBadge status={data.membership.roleDistribution.length > 0 ? 'COMPUTED' : 'NO_DATA'} />
                    </div>
                    <div className="fa-chart-body">
                      <DonutChart
                        ariaLabel="Rol dağılımı"
                        centerLabel="ROL TOPLAMI"
                        emptyKind={membershipEmptyKind}
                        emptyMessage="Aktif rol ataması bulunamadı."
                        slices={data.membership.roleDistribution.map((r, i) => ({
                          label: r.role,
                          value: r.uniqueUsers,
                          color: SERIES_COLORS[i % SERIES_COLORS.length],
                        }))}
                      />
                    </div>
                  </article>

                  <article className="fa-chart-card">
                    <div className="fa-chart-head">
                      <div>
                        <h3>Yeni vs Geri Dönen Kullanıcılar</h3>
                        <small>AuditLog.LOGIN_SUCCEEDED × kayıt ayı</small>
                      </div>
                      <StatusBadge status={data.monthlyTrends.some((t) => (t.newActiveUsers ?? 0) + (t.returningActiveUsers ?? 0) > 0) ? 'COMPUTED' : 'NO_DATA'} />
                    </div>
                    <div className="fa-chart-body">
                      <GroupedBarChart
                        ariaLabel="Yeni ve geri dönen aktif kullanıcılar"
                        emptyKind="no_data"
                        emptyMessage="Giriş etkinliği verisi bulunamadı."
                        points={data.monthlyTrends.map((t) => ({
                          label: t.period,
                          values: [t.newActiveUsers ?? 0, t.returningActiveUsers ?? 0],
                        }))}
                        series={[
                          { name: 'Yeni', color: 'var(--fa-s1)' },
                          { name: 'Geri Dönen', color: 'var(--fa-s2)' },
                        ]}
                      />
                    </div>
                  </article>

                  <article className="fa-chart-card">
                    <div className="fa-chart-head">
                      <div>
                        <h3>Ücretli vs Ücretsiz Kurum</h3>
                        <small>Sözleşmeli BillingEntry (Solo/Pilot/Trial hariç)</small>
                      </div>
                      <StatusBadge status={data.subscriptions.activePaidOrgs + data.subscriptions.freeOrgs > 0 ? 'COMPUTED' : 'NO_DATA'} />
                    </div>
                    <div className="fa-chart-body">
                      <DonutChart
                        ariaLabel="Ücretli ve ücretsiz kurum dağılımı"
                        emptyKind="no_data"
                        emptyMessage="Aktif abonelik kaydı bulunamadı."
                        slices={[
                          { label: 'Ücretli Aktif', value: data.subscriptions.activePaidOrgs, color: 'var(--fa-s1)' },
                          { label: 'Solo (Ücretsiz)', value: data.subscriptions.activeSoloPrograms, color: 'var(--fa-s2)' },
                          { label: 'Pilot', value: data.subscriptions.activePilotPrograms, color: 'var(--fa-s3)' },
                          { label: 'Trial', value: data.subscriptions.activeTrialPrograms, color: 'var(--fa-s4)' },
                        ]}
                      />
                    </div>
                  </article>

                  <article className="fa-chart-card">
                    <div className="fa-chart-head">
                      <div>
                        <h3>Müşteri Hunisi</h3>
                        <small>Kayıt → Doğrulanmış → Aktif Kurum → Ücretli</small>
                      </div>
                      <StatusBadge status={data.dataStatus === 'NO_DATA' ? 'NO_DATA' : 'COMPUTED'} />
                    </div>
                    <div className="fa-chart-body">
                      <HorizontalBarList
                        ariaLabel="Müşteri hunisi"
                        emptyKind={membershipEmptyKind}
                        emptyMessage="Kullanıcı/kurum verisi yok."
                        items={[
                          { label: 'Toplam Kayıtlı Kullanıcı', value: data.membership.totalRegisteredUsers, color: 'var(--fa-s2)' },
                          { label: 'Doğrulanmış Aktif Kullanıcı', value: data.membership.activeVerifiedUsers, color: 'var(--fa-s1)' },
                          { label: 'Aktif Üyelikli Kurum', value: data.membership.uniqueActiveOrganizations, color: 'var(--fa-s3)' },
                          { label: 'Ücretli Aktif Kurum', value: data.subscriptions.activePaidOrgs, color: 'var(--fa-s4)' },
                        ]}
                      />
                    </div>
                  </article>

                  <article className="fa-chart-card wide">
                    <div className="fa-chart-head">
                      <div>
                        <h3>Üyelik Churn &amp; Net Büyüme Trendi</h3>
                        <small>Yalnızca tarihçe başlangıcı ({data.growth.historyAvailableFrom?.slice(0, 10) ?? 'yok'}) sonrası dönemler çizilir</small>
                      </div>
                      <StatusBadge status={data.growth.historyStatus} />
                    </div>
                    <div className="fa-chart-body">
                      <GroupedBarChart
                        ariaLabel="Üyelik giriş çıkış trendi"
                        emptyKind="unavailable"
                        emptyMessage="Tarihçe başlangıcından sonra kaydedilmiş JOINED / LEFT üyelik olayı bulunmuyor."
                        points={data.monthlyTrends
                          .filter((t) => !t.beforeHistoryCoverage)
                          .map((t) => ({
                            label: t.period,
                            values: [t.membershipJoined ?? 0, t.membershipLeft ?? 0, t.membershipNetChange ?? 0],
                          }))}
                        series={[
                          { name: 'Katılım (JOINED)', color: 'var(--fa-s1)' },
                          { name: 'Ayrılma (LEFT)', color: 'var(--fa-s5)' },
                          { name: 'Net Değişim', color: 'var(--fa-s2)' },
                        ]}
                      />
                    </div>
                  </article>

                  <article className="fa-chart-card">
                    <div className="fa-chart-head">
                      <div>
                        <h3>Sürücü Profil Büyümesi</h3>
                        <small>Yeni oluşturulan Driver kartları (aylık)</small>
                      </div>
                      <StatusBadge status={data.monthlyTrends.some((t) => (t.newDriverProfiles ?? 0) > 0) ? 'COMPUTED' : 'NO_DATA'} />
                    </div>
                    <div className="fa-chart-body">
                      <GroupedBarChart
                        ariaLabel="Yeni sürücü profili sayısı"
                        emptyKind="no_data"
                        emptyMessage="Bu dönemde yeni sürücü profili bulunamadı."
                        points={data.monthlyTrends.map((t) => ({ label: t.period, values: [t.newDriverProfiles ?? 0] }))}
                        series={[{ name: 'Yeni Driver Profili', color: 'var(--fa-s4)' }]}
                      />
                    </div>
                  </article>

                  <article className="fa-chart-card full">
                    <div className="fa-chart-head">
                      <div>
                        <h3>Aylık Tutunma Kohortları (Retention)</h3>
                        <small>Kayıt ayına göre sonraki aylarda LOGIN_SUCCEEDED üreten kullanıcı oranı</small>
                      </div>
                      <StatusBadge status={(data.membership.cohortRetention?.length ?? 0) > 0 ? 'COMPUTED' : 'NO_DATA'} />
                    </div>
                    <CohortHeatmap
                      rows={data.membership.cohortRetention ?? []}
                      emptyMessage="Kohort tutunma hesabı için yeterli kayıt ve giriş geçmişi bulunamadı."
                    />
                  </article>
                </div>
              </section>
            )}

            {/* ── TAB 3: REVENUE ──────────────────────────────────────────── */}
            {activeTab === 'revenue' && (
              <section role="tabpanel" id="panel-revenue" aria-labelledby="tab-revenue">
                <div className="fa-section-title">
                  Gelir Analitiği ({data.currency}) <span>Sözleşmeli MRR, tahakkuk eden gelir ve tahsilat kesin olarak ayrılır</span>
                </div>
                <div className="fa-kpi-grid">
                  {[
                    { l: 'Brüt Gelir', v: data.revenue.grossRevenueTotal ? formatMoney(data.revenue.grossRevenueTotal, data.currency) : 'NO_DATA' },
                    { l: 'Net Tahakkuk Geliri', v: data.revenue.operatingRevenueTotal ? formatMoney(data.revenue.operatingRevenueTotal, data.currency) : 'NO_DATA' },
                    { l: 'YTD Gelir', v: data.revenue.ytdRevenueTotal ? formatMoney(data.revenue.ytdRevenueTotal, data.currency) : 'NO_DATA' },
                    { l: 'Tekrarlayan (4000)', v: data.revenue.recurringRevenue ? formatMoney(data.revenue.recurringRevenue, data.currency) : 'NO_DATA' },
                    { l: 'Tek Seferlik / Ek', v: data.revenue.nonRecurringRevenue ? formatMoney(data.revenue.nonRecurringRevenue, data.currency) : 'NO_DATA' },
                    { l: 'Sözleşmeli MRR / ARR', v: data.subscriptions.contractedMrr.value ? `${formatMoney(data.subscriptions.contractedMrr.value, data.currency)} / ${formatMoney(data.subscriptions.arr.value, data.currency)}` : 'NO_DATA' },
                    { l: 'Ertelenmiş Gelir (2400)', v: formatMoney(data.revenue.deferredLiabilityBalance, data.currency) },
                    { l: 'İade / Ters Kayıt', v: formatMoney(data.revenue.refundsTotal, data.currency) },
                  ].map((item) => (
                    <article className="fa-kpi-card" key={item.l}>
                      <span className="fa-kpi-label">{item.l}</span>
                      <div className={`fa-kpi-value sm${item.v === 'NO_DATA' ? ' muted' : ''}`}>{item.v}</div>
                    </article>
                  ))}
                </div>

                <div className="fa-chart-grid two" style={{ marginTop: 14 }}>
                  <article className="fa-chart-card">
                    <div className="fa-chart-head">
                      <div>
                        <h3>Kaynağa Göre Gelir</h3>
                        <small>Doğrudan sürücü faturalama defteri yoksa UNAVAILABLE</small>
                      </div>
                      <StatusBadge status={data.coverage.revenueLinesCount > 0 ? 'COMPUTED' : 'NO_DATA'} />
                    </div>
                    <div className="fa-chart-body">
                      <HorizontalBarList
                        ariaLabel="Kaynağa göre gelir"
                        currency={data.currency}
                        emptyKind={ledgerEmptyKind}
                        emptyMessage="Bu dönemde gelir kaydı bulunamadı."
                        items={(data.revenue.bySource ?? []).map((s, i) => ({
                          label: s.label,
                          value: s.amount === null ? null : Number(s.amount),
                          status: s.status,
                          color: SERIES_COLORS[i % SERIES_COLORS.length],
                        }))}
                      />
                    </div>
                  </article>

                  <article className="fa-chart-card">
                    <div className="fa-chart-head">
                      <div>
                        <h3>Segmente Göre Gelir</h3>
                        <small>Atama kapsamı: {data.revenue.attributionCoveragePct ?? '—'}%</small>
                      </div>
                      <StatusBadge status={data.coverage.revenueLinesCount > 0 ? 'COMPUTED' : 'NO_DATA'} />
                    </div>
                    <div className="fa-chart-body">
                      <HorizontalBarList
                        ariaLabel="Segmente göre gelir"
                        currency={data.currency}
                        emptyKind={ledgerEmptyKind}
                        emptyMessage="Atanmış gelir kaydı bulunamadı."
                        items={data.revenue.bySegment.map((s, i) => ({
                          label: s.label,
                          value: s.amount === null ? null : Number(s.amount),
                          status: s.status,
                          color: SERIES_COLORS[i % SERIES_COLORS.length],
                        }))}
                      />
                    </div>
                  </article>

                  <article className="fa-chart-card">
                    <div className="fa-chart-head">
                      <div>
                        <h3>MRR / ARR (Segment)</h3>
                        <small>Sözleşmeli (yıllık / 12) · Tarihsel MRR snapshot yok</small>
                      </div>
                      <StatusBadge status={data.subscriptions.contractedMrr.status} />
                    </div>
                    <div className="fa-chart-body">
                      <HorizontalBarList
                        ariaLabel="Segmente göre MRR"
                        currency={data.currency}
                        emptyKind="no_data"
                        emptyMessage="Ücretli aktif abonelik bulunamadı."
                        items={data.subscriptions.mrrBySegment.map((m, i) => ({
                          label: m.segment,
                          value: Number(m.mrr),
                          color: SERIES_COLORS[i % SERIES_COLORS.length],
                          note: `ARR ${formatMoney(m.arr, data.currency)}`,
                        }))}
                      />
                    </div>
                  </article>

                  <article className="fa-chart-card">
                    <div className="fa-chart-head">
                      <div>
                        <h3>Tekrarlayan vs Tek Seferlik</h3>
                        <small>SaaS Abonelik (4000) vs Hizmet/Diğer</small>
                      </div>
                      <StatusBadge status={data.coverage.revenueLinesCount > 0 ? 'COMPUTED' : 'NO_DATA'} />
                    </div>
                    <div className="fa-chart-body">
                      <DonutChart
                        ariaLabel="Tekrarlayan ve tek seferlik gelir"
                        currency={data.currency}
                        emptyKind={ledgerEmptyKind}
                        emptyMessage="Kayıtlı gelir hareketi yok."
                        slices={[
                          { label: 'Tekrarlayan (4000)', value: Number(data.revenue.recurringRevenue ?? data.revenue.saasRevenue ?? 0), color: 'var(--fa-s1)' },
                          { label: 'Tek Seferlik / Ek', value: Number(data.revenue.nonRecurringRevenue ?? data.revenue.usageRevenue ?? 0), color: 'var(--fa-s2)' },
                        ]}
                      />
                    </div>
                  </article>
                </div>

                <div className="fa-section-title">Anonim Müşteri Bazlı Gelir &amp; Abonelik Tablosu</div>
                <div className="fa-table-grid">
                  <article className="fa-table-card">
                    <div className="fa-table-head">Müşteri Bazlı Gelir ({data.revenue.byCustomer?.length ?? 0} kurum · PII gizli)</div>
                    <div className="fa-table-wrap">
                      <table className="fa-table">
                        <thead><tr><th>Kurum Ref</th><th>Segment</th><th className="num">Tekrarlayan</th><th className="num">Tek Seferlik</th><th className="num">Toplam ({data.currency})</th></tr></thead>
                        <tbody>
                          {(data.revenue.byCustomer ?? []).length === 0 ? (
                            <tr><td colSpan={5} style={{ color: 'var(--fos-text-muted)' }}>Kurum atamalı gelir satırı bulunamadı.</td></tr>
                          ) : (data.revenue.byCustomer ?? []).map((c) => (
                            <tr key={c.organizationRef}>
                              <td>{c.organizationRef}</td><td>{c.segment}</td>
                              <td className="num">{formatMoney(c.recurring, data.currency)}</td>
                              <td className="num">{formatMoney(c.nonRecurring, data.currency)}</td>
                              <td className="num">{formatMoney(c.total, data.currency)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </article>

                  <article className="fa-table-card">
                    <div className="fa-table-head">
                      <span>Abonelik Durumu ({data.subscriptions.totalRows})</span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        Sayfa {data.pagination.page}/{totalPages}
                        <button className="fa-btn" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} aria-label="Önceki sayfa"><ChevronLeft size={13} /></button>
                        <button className="fa-btn" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} aria-label="Sonraki sayfa"><ChevronRight size={13} /></button>
                      </span>
                    </div>
                    <div className="fa-table-wrap">
                      <table className="fa-table">
                        <thead><tr><th>Kurum Ref</th><th>Segment</th><th>Program</th><th>Dönem</th><th>Durum</th><th className="num">Aylık Eş.</th></tr></thead>
                        <tbody>
                          {data.subscriptions.rows.length === 0 ? (
                            <tr><td colSpan={6} style={{ color: 'var(--fos-text-muted)' }}>Kayıtlı abonelik bulunamadı.</td></tr>
                          ) : data.subscriptions.rows.map((s, idx) => (
                            <tr key={`${s.organizationRef}-${s.lane}-${idx}`}>
                              <td>{s.organizationRef}</td><td>{s.segment}</td><td>{s.program}</td><td>{s.interval}</td>
                              <td><StatusBadge status={s.status} /></td>
                              <td className="num">{s.monthlyEquivalent ? formatMoney(s.monthlyEquivalent, s.currency) : '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </article>
                </div>
              </section>
            )}

            {/* ── TAB 4: EXPENSES & COSTS ─────────────────────────────────── */}
            {activeTab === 'expenses' && (
              <section role="tabpanel" id="panel-expenses" aria-labelledby="tab-expenses">
                <div className="fa-section-title">
                  Gider ve Maliyet Analizi ({data.currency}) <span>Tedarikçi faturaları ile bağlı ServiceMeterEvent çift sayılmaz</span>
                </div>
                <div className="fa-kpi-grid">
                  {[
                    { l: 'Toplam Kayıtlı Gider', v: data.expenses.bookedExpensesTotal ? formatMoney(data.expenses.bookedExpensesTotal, data.currency) : 'NO_DATA' },
                    { l: 'YTD Gider', v: data.expenses.ytdExpensesTotal ? formatMoney(data.expenses.ytdExpensesTotal, data.currency) : 'NO_DATA' },
                    { l: 'Aktif Kurum Başı Maliyet', v: data.unitEconomics.costPerActiveOrg ? formatMoney(data.unitEconomics.costPerActiveOrg, data.currency) : 'UNAVAILABLE' },
                    { l: 'Aktif Üye Başı Maliyet', v: data.unitEconomics.costPerActiveMember ? formatMoney(data.unitEconomics.costPerActiveMember, data.currency) : 'UNAVAILABLE' },
                    { l: 'Tedarikçi Faturası', v: `${formatNum(data.expenses.supplierBills.totalBills)} (${formatMoney(data.expenses.supplierBills.billedTotal, data.currency)})` },
                    { l: 'Mutabık Olmayan Fatura', v: formatNum(data.expenses.supplierBills.unreconciledCount) },
                    { l: 'Ödenen Borç (Fatura)', v: data.expenses.paidVsUnpaid?.status === 'COMPUTED' ? formatMoney(data.expenses.paidVsUnpaid.paidAmount, data.currency) : 'NO_DATA' },
                    { l: 'Ödenmemiş Borç (Fatura)', v: data.expenses.paidVsUnpaid?.status === 'COMPUTED' ? formatMoney(data.expenses.paidVsUnpaid.unpaidAmount, data.currency) : 'NO_DATA' },
                  ].map((item) => (
                    <article className="fa-kpi-card" key={item.l}>
                      <span className="fa-kpi-label">{item.l}</span>
                      <div className={`fa-kpi-value sm${item.v === 'NO_DATA' || item.v === 'UNAVAILABLE' ? ' muted' : ''}`}>{item.v}</div>
                    </article>
                  ))}
                </div>

                <div className="fa-chart-grid two" style={{ marginTop: 14 }}>
                  <article className="fa-chart-card">
                    <div className="fa-chart-head">
                      <div>
                        <h3>Hesap Bazlı Gider Dağılımı (5000–5400)</h3>
                        <small>Sabit/Karma ve Değişken sınıflandırmasıyla</small>
                      </div>
                      <StatusBadge status={data.coverage.expenseLinesCount > 0 ? 'COMPUTED' : 'NO_DATA'} />
                    </div>
                    <div className="fa-chart-body">
                      <HorizontalBarList
                        ariaLabel="Hesap bazlı gider dağılımı"
                        currency={data.currency}
                        emptyKind={ledgerEmptyKind}
                        emptyMessage="Bu dönemde kayıtlı gider hareketi bulunamadı."
                        items={data.expenses.byAccount.map((e, i) => ({
                          label: `${e.code} · ${e.name}`,
                          value: Number(e.amount),
                          color: SERIES_COLORS[i % SERIES_COLORS.length],
                          note: e.costNature === 'VARIABLE' ? 'Değişken' : 'Sabit/Karma',
                        }))}
                      />
                    </div>
                  </article>

                  <article className="fa-chart-card">
                    <div className="fa-chart-head">
                      <div>
                        <h3>Sağlayıcı / Tedarikçi Maliyeti</h3>
                        <small>SupplierBill ({data.currency}) · Diğer para birimleri hariç</small>
                      </div>
                      <StatusBadge status={(data.expenses.bySupplier?.length ?? 0) > 0 ? 'COMPUTED' : 'NO_DATA'} />
                    </div>
                    <div className="fa-chart-body">
                      <HorizontalBarList
                        ariaLabel="Tedarikçi bazlı maliyet"
                        currency={data.currency}
                        emptyKind="no_data"
                        emptyMessage="Bu dönemde tedarikçi faturası bulunamadı."
                        items={(data.expenses.bySupplier ?? []).map((s, i) => ({
                          label: `${s.provider} (${s.category})`,
                          value: Number(s.billedAmount),
                          color: SERIES_COLORS[i % SERIES_COLORS.length],
                          note: s.otherCurrencyCount > 0 ? `+${s.otherCurrencyCount} farklı kur` : `${s.billCount} fatura`,
                        }))}
                      />
                    </div>
                  </article>

                  <article className="fa-chart-card">
                    <div className="fa-chart-head">
                      <div>
                        <h3>Aylık Gider Trendi (Hesap Bazlı)</h3>
                        <small>5000–5400 kurumsal defter kırılımı</small>
                      </div>
                      <StatusBadge status={expenseMonthlySeries ? 'COMPUTED' : 'NO_DATA'} />
                    </div>
                    <div className="fa-chart-body">
                      {expenseMonthlySeries ? (
                        <MultiLineChart
                          ariaLabel="Aylık hesap bazlı gider trendi"
                          currency={data.currency}
                          emptyKind="no_data"
                          emptyMessage="Gider trend verisi yok."
                          points={expenseMonthlySeries.points}
                          series={expenseMonthlySeries.series}
                        />
                      ) : (
                        <EmptyState kind="no_data" message="Aylık gider kırılımı için kayıt bulunamadı." />
                      )}
                    </div>
                  </article>

                  <article className="fa-chart-card">
                    <div className="fa-chart-head">
                      <div>
                        <h3>Hizmet Maliyet Analizi (ServiceMeterEvent)</h3>
                        <small>Çift sayım engeli: {data.expenses.linkedMeterEventsExcludedFromCombinedTotal} bağlı olay hariç</small>
                      </div>
                      <StatusBadge status={data.dataQuality.unknownServiceCostEvents > 0 ? 'PARTIAL' : data.coverage.serviceMeterEventsCount > 0 ? 'COMPUTED' : 'NO_DATA'} />
                    </div>
                    <div className="fa-chart-body">
                      <HorizontalBarList
                        ariaLabel="Ölçüm bazına göre hizmet maliyeti"
                        currency={data.currency}
                        emptyKind="no_data"
                        emptyMessage="ServiceMeterEvent kaydı bulunamadı."
                        items={data.expenses.serviceMeterCosts.map((c) => ({
                          label: `${c.basis} (${c.eventCount} olay)`,
                          value: c.unlinkedCostMajor === null ? null : Number(c.unlinkedCostMajor),
                          status: c.unlinkedCostMajor === null ? 'UNAVAILABLE' : 'COMPUTED',
                          color: c.basis === 'MEASURED' ? 'var(--fa-s1)' : c.basis === 'ALLOCATED' ? 'var(--fa-s2)' : 'var(--fa-s3)',
                          note: c.linkedToBillCount > 0 ? `${c.linkedToBillCount} fatura bağlı` : undefined,
                        }))}
                      />
                    </div>
                  </article>
                </div>

                <div className="fa-section-title">Tedarikçi Faturaları Detayı</div>
                <article className="fa-table-card">
                  <div className="fa-table-head">Tedarikçi Faturaları ({data.expenses.supplierBills.totalBills})</div>
                  <div className="fa-table-wrap">
                    <table className="fa-table">
                      <thead><tr><th>Referans</th><th>Sağlayıcı</th><th>Kategori</th><th>Tarih</th><th>Durum</th><th className="num">Fatura</th><th className="num">Eşleşen</th><th className="num">Fark</th></tr></thead>
                      <tbody>
                        {data.expenses.supplierBills.rows.length === 0 ? (
                          <tr><td colSpan={8} style={{ color: 'var(--fos-text-muted)' }}>Kayıtlı tedarikçi faturası bulunamadı.</td></tr>
                        ) : data.expenses.supplierBills.rows.map((b) => (
                          <tr key={b.id}>
                            <td>{b.reference}</td><td>{b.provider}</td><td>{b.category}</td><td>{b.billDate}</td>
                            <td><StatusBadge status={b.status} /></td>
                            <td className="num">{formatMoney(b.billedAmount, b.currency)}</td>
                            <td className="num">{formatMoney(b.matchedAmount, b.currency)}</td>
                            <td className="num">{formatMoney(b.varianceAmount, b.currency)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </article>
              </section>
            )}

            {/* ── TAB 5: CASH FLOW & PROFITABILITY ────────────────────────── */}
            {activeTab === 'cashflow' && (
              <section role="tabpanel" id="panel-cashflow" aria-labelledby="tab-cashflow">
                <div className="fa-section-title">
                  Nakit Akışı ve Kârlılık ({data.currency}) <span>Nakit hareketi ≠ tahakkuk eden kâr · Kurucu finansmanı ayrıdır</span>
                </div>
                <div className="fa-kpi-grid">
                  {[
                    { l: 'Açılış Nakit', v: data.cashFlow.openingBalance ? formatMoney(data.cashFlow.openingBalance, data.currency) : 'NO_DATA' },
                    { l: 'Nakit Girişi', v: data.cashFlow.cashReceived ? formatMoney(data.cashFlow.cashReceived, data.currency) : 'NO_DATA' },
                    { l: 'Nakit Çıkışı', v: data.cashFlow.cashPaid ? formatMoney(data.cashFlow.cashPaid, data.currency) : 'NO_DATA' },
                    { l: 'Net Nakit Akışı', v: data.cashFlow.netCashFlow ? formatMoney(data.cashFlow.netCashFlow, data.currency) : 'NO_DATA' },
                    { l: 'Faaliyet Net Nakit (Burn Bazı)', v: data.cashFlow.operatingNetCashFlow ? formatMoney(data.cashFlow.operatingNetCashFlow, data.currency) : 'NO_DATA' },
                    { l: 'Kapanış Nakit', v: data.cashFlow.closingBalance ? formatMoney(data.cashFlow.closingBalance, data.currency) : 'NO_DATA' },
                    { l: 'Kurucu Fonlaması (2800/3000)', v: formatMoney(data.cashFlow.founderFinancing, data.currency) },
                    {
                      l: `Tahakkuk Marjı (Payda: ${data.profitability?.marginReconciliation?.recognizedRevenueMargin.denominatorValue ?? 'Gelir'})`,
                      v: data.profitability?.operatingMarginOnRecognizedRevenuePct ? `${data.profitability.operatingMarginOnRecognizedRevenuePct}%` : 'UNAVAILABLE',
                    },
                    {
                      l: `SaaS MRR Marjı (${data.unitEconomics.calculationScope ?? 'COMPANY_WIDE'} · Payda: ${data.profitability?.marginReconciliation?.contractedMrrMargin.denominatorValue ?? 'MRR'})`,
                      v: data.unitEconomics.operatingMarginPct.value ? `${data.unitEconomics.operatingMarginPct.value}%` : 'UNAVAILABLE',
                    },
                  ].map((item) => (
                    <article className="fa-kpi-card" key={item.l}>
                      <span className="fa-kpi-label">{item.l}</span>
                      <div className={`fa-kpi-value sm${item.v === 'NO_DATA' || item.v === 'UNAVAILABLE' ? ' muted' : ''}`}>{item.v}</div>
                    </article>
                  ))}
                </div>

                {data.cashFlow.scopeNote && (
                  <div className="fa-banner" role="note" style={{ marginTop: 10 }}>
                    <span>
                      <strong>Kapsam ({data.cashFlow.scope ?? 'PLATFORM_WIDE'}):</strong> {data.cashFlow.scopeNote}
                    </span>
                    <span>
                      Birim ekonomisi: {data.unitEconomics.calculationScope ?? 'COMPANY_WIDE'} ({data.unitEconomics.timeBasis ?? 'MONTHLY_NORMALIZED'} · {data.unitEconomics.periodMonths ?? '1'} ay)
                    </span>
                  </div>
                )}

                {data.profitability?.marginReconciliation && (
                  <div className="fa-banner nodata" role="note">
                    <span>
                      <strong>Marj Payda Açıklaması:</strong>{' '}
                      {data.profitability.marginReconciliation.note}
                    </span>
                    <span>
                      Tahakkuk: {data.profitability.marginReconciliation.recognizedRevenueMargin.value ?? '—'}% ·
                      MRR: {data.profitability.marginReconciliation.contractedMrrMargin.value ?? '—'}%
                    </span>
                  </div>
                )}

                <div className="fa-chart-grid two" style={{ marginTop: 14 }}>
                  <article className="fa-chart-card">
                    <div className="fa-chart-head">
                      <div>
                        <h3>Kapanış Nakit Bakiyesi İlerlemesi</h3>
                        <small>Açılış bakiyesi + kümülatif aylık net nakit</small>
                      </div>
                      <StatusBadge status={data.coverage.journalEntriesCount > 0 ? 'COMPUTED' : 'NO_DATA'} />
                    </div>
                    <div className="fa-chart-body">
                      <MultiLineChart
                        ariaLabel="Nakit bakiye ilerlemesi"
                        currency={data.currency}
                        emptyKind={ledgerEmptyKind}
                        emptyMessage="Nakit hareketi bulunamadı."
                        points={data.monthlyTrends.map((t) => ({
                          label: t.period,
                          values: [Number(t.closingCashBalance ?? 0)],
                        }))}
                        series={[{ name: 'Kapanış Nakit', color: 'var(--fa-s1)', area: true }]}
                      />
                    </div>
                  </article>

                  <article className="fa-chart-card">
                    <div className="fa-chart-head">
                      <div>
                        <h3>Aylık Nakit Giriş / Çıkış / Net</h3>
                        <small>Hesap 1000 · cash_date bazlı</small>
                      </div>
                      <StatusBadge status={data.coverage.journalEntriesCount > 0 ? 'COMPUTED' : 'NO_DATA'} />
                    </div>
                    <div className="fa-chart-body">
                      <GroupedBarChart
                        ariaLabel="Nakit akışı"
                        currency={data.currency}
                        emptyKind={ledgerEmptyKind}
                        emptyMessage="Nakit hareketi bulunamadı."
                        points={data.monthlyTrends.map((t) => ({
                          label: t.period,
                          values: [Number(t.cashInflow), Number(t.cashOutflow), Number(t.netCashFlow)],
                        }))}
                        series={[
                          { name: 'Giriş', color: 'var(--fa-s1)' },
                          { name: 'Çıkış', color: 'var(--fa-s5)' },
                          { name: 'Net', color: 'var(--fa-s2)' },
                        ]}
                      />
                    </div>
                  </article>

                  <article className="fa-chart-card full">
                    <div className="fa-chart-head">
                      <div>
                        <h3>Kârlılık Şelalesi (Waterfall)</h3>
                        <small>Brüt Gelir → İadeler → Net Gelir → Giderler (5000–5400) → Net Faaliyet Sonucu</small>
                      </div>
                      <StatusBadge status={(data.profitability?.waterfall.length ?? 0) > 0 ? 'COMPUTED' : 'NO_DATA'} />
                    </div>
                    <div className="fa-chart-body">
                      <WaterfallChart
                        steps={data.profitability?.waterfall ?? []}
                        currency={data.currency}
                        emptyMessage="Kârlılık şelalesi için kurumsal yevmiye kaydı bulunamadı."
                      />
                    </div>
                  </article>
                </div>

                <div className="fa-section-title">Aylık P&amp;L ve Nakit Tablosu</div>
                <article className="fa-table-card">
                  <div className="fa-table-wrap">
                    <table className="fa-table">
                      <thead><tr><th>Dönem</th><th className="num">Gelir</th><th className="num">Gider</th><th className="num">Net Faaliyet</th><th className="num">Nakit Giriş</th><th className="num">Nakit Çıkış</th><th className="num">Net Nakit</th><th className="num">Kapanış Nakit</th></tr></thead>
                      <tbody>
                        {data.monthlyTrends.map((t) => (
                          <tr key={t.period}>
                            <td>{t.period}</td>
                            <td className="num">{formatMoney(t.revenue, data.currency)}</td>
                            <td className="num">{formatMoney(t.expenses, data.currency)}</td>
                            <td className="num">{formatMoney(t.netOperatingResult, data.currency)}</td>
                            <td className="num">{formatMoney(t.cashInflow, data.currency)}</td>
                            <td className="num">{formatMoney(t.cashOutflow, data.currency)}</td>
                            <td className="num">{formatMoney(t.netCashFlow, data.currency)}</td>
                            <td className="num">{t.closingCashBalance ? formatMoney(t.closingCashBalance, data.currency) : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </article>
              </section>
            )}

            {/* ── TAB 6: RECEIVABLES & PAYABLES ───────────────────────────── */}
            {activeTab === 'ar_ap' && (
              <section role="tabpanel" id="panel-ar_ap" aria-labelledby="tab-ar_ap">
                <div className="fa-section-title">
                  Alacak ve Borç Yaşlandırma (corp_invoices_v1 · {data.currency}) <span>Kesilen fatura tahsilat değildir</span>
                </div>
                <div className="fa-kpi-grid">
                  <article className="fa-kpi-card">
                    <span className="fa-kpi-label">Açık Ticari Alacak</span>
                    <div className="fa-kpi-value">{formatMoney(data.cashFlow.receivables.total, data.currency)}</div>
                  </article>
                  <article className="fa-kpi-card">
                    <span className="fa-kpi-label">Açık Ticari Borç</span>
                    <div className="fa-kpi-value">{formatMoney(data.cashFlow.payables.total, data.currency)}</div>
                  </article>
                  <article className="fa-kpi-card">
                    <span className="fa-kpi-label">Net Çalışma Farkı (AR − AP)</span>
                    <div className="fa-kpi-value">{formatMoney(diffMoneyDecimal(data.cashFlow.receivables.total, data.cashFlow.payables.total), data.currency)}</div>
                  </article>
                  <article className="fa-kpi-card">
                    <span className="fa-kpi-label">Toplam Fatura Kaydı</span>
                    <div className="fa-kpi-value">{formatNum(data.coverage.invoicesCount)}</div>
                  </article>
                </div>

                <article className="fa-chart-card" style={{ marginTop: 14 }}>
                  <div className="fa-chart-head">
                    <div>
                      <h3>Alacak &amp; Borç Yaşlandırma Kovaları</h3>
                      <small>current / 1-30g / 31-60g / 61-90g / 90+g</small>
                    </div>
                    <StatusBadge status={data.coverage.invoicesCount > 0 ? 'COMPUTED' : 'NO_DATA'} />
                  </div>
                  <div className="fa-chart-body">
                    <GroupedBarChart
                      ariaLabel="Alacak ve borç yaşlandırma"
                      currency={data.currency}
                      emptyKind="no_data"
                      emptyMessage="Açık veya kısmi kurumsal fatura bulunamadı."
                      points={data.cashFlow.receivables.buckets.map((b, i) => ({
                        label: b.bucket,
                        values: [Number(b.amount), Number(data.cashFlow.payables.buckets[i]?.amount ?? 0)],
                      }))}
                      series={[
                        { name: 'Ticari Alacak', color: 'var(--fa-s1)' },
                        { name: 'Ticari Borç', color: 'var(--fa-s5)' },
                      ]}
                    />
                  </div>
                </article>

                <div className="fa-section-title">Yaşlandırma Tablosu</div>
                <article className="fa-table-card">
                  <div className="fa-table-wrap">
                    <table className="fa-table">
                      <thead><tr><th>Vade Kovası</th><th className="num">Alacak Adet</th><th className="num">Alacak ({data.currency})</th><th className="num">Borç Adet</th><th className="num">Borç ({data.currency})</th></tr></thead>
                      <tbody>
                        {data.cashFlow.receivables.buckets.map((b, i) => {
                          const p = data.cashFlow.payables.buckets[i];
                          return (
                            <tr key={b.bucket}>
                              <td>{b.bucket}</td>
                              <td className="num">{formatNum(b.count)}</td>
                              <td className="num">{formatMoney(b.amount, data.currency)}</td>
                              <td className="num">{formatNum(p?.count ?? 0)}</td>
                              <td className="num">{formatMoney(p?.amount ?? 0, data.currency)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </article>
              </section>
            )}

            {/* ── TAB 7: DATA QUALITY & METHODOLOGY ───────────────────────── */}
            {activeTab === 'quality' && (
              <section role="tabpanel" id="panel-quality" aria-labelledby="tab-quality">
                <div className="fa-section-title">
                  Veri Kalitesi ve Ortam Öz-Denetimi <span>Eksik veya farklı para birimli veriler asla sessizce 0 veya TRY yapılmaz</span>
                </div>
                <div className="fa-quality-grid">
                  <div className="fa-quality-item">
                    <span>Veritabanı Ortamı</span>
                    <b>{data.environment?.databaseName ?? 'unknown'}</b>
                    <small>{data.environment?.datasetClassification ?? 'UNKNOWN'}</small>
                  </div>
                  <div className="fa-quality-item">
                    <span>Kurumsal Yevmiye</span>
                    <b>{data.dataQuality.missingFinancialRecords ? 'NO_DATA' : formatNum(data.coverage.journalEntriesCount)}</b>
                    <small>Gelir satırı: {data.coverage.revenueLinesCount} · Gider: {data.coverage.expenseLinesCount}</small>
                  </div>
                  <div className="fa-quality-item">
                    <span>Bilinmeyen Maliyet Olayı</span>
                    <b>{formatNum(data.dataQuality.unknownServiceCostEvents)}</b>
                    <small>Sessizce 0 yapılmaz</small>
                  </div>
                  <div className="fa-quality-item">
                    <span>Atanmamış Gelir</span>
                    <b>{formatMoney(data.dataQuality.unallocatedRevenue, data.currency)}</b>
                    <small>org_id olmayan satırlar</small>
                  </div>
                </div>

                {data.financialReconciliation && (
                  <>
                    <div className="fa-section-title">Bağımsız Muhasebe Mutabakatı vs Formül Özdeşlikleri (Prisma.Decimal)</div>
                    <div className="fa-recon-grid">
                      <div className="fa-recon-card">
                        <h4>Bağımsız: Hesap 1000 Defter Bakiyesi</h4>
                        <div>Durum: <b>{data.financialReconciliation.independentReconciliations?.cashBalanceVsAccount1000Ledger.status ?? (data.financialReconciliation.cashIdentityHolds ? 'RECONCILED' : 'VARIANCE')}</b> (Fark: {data.financialReconciliation.cashIdentityVariance})</div>
                        <div>Defter: <b>{formatMoney(data.financialReconciliation.actualAccount1000LedgerBalance ?? data.cashFlow.closingBalance, data.currency)}</b> · Hesaplanan: <b>{formatMoney(data.financialReconciliation.computedClosingCashBalance ?? data.cashFlow.closingBalance, data.currency)}</b></div>
                        <div>cash_date eksik satır: <b>{data.financialReconciliation.unpostedCashDateLinesCount ?? 0}</b></div>
                      </div>
                      <div className="fa-recon-card">
                        <h4>Bağımsız: Brüt − Kategori İadesi = Net</h4>
                        <div>Durum: <b>{data.financialReconciliation.independentReconciliations?.grossMinusCategoryRefundsVsNet.status ?? (data.financialReconciliation.grossMinusRefundsEqualsNet ? 'RECONCILED' : 'VARIANCE')}</b> (Fark: {data.financialReconciliation.grossMinusRefundsVariance})</div>
                        <div>{data.financialReconciliation.independentReconciliations?.grossMinusCategoryRefundsVsNet.note ?? ''}</div>
                      </div>
                      <div className="fa-recon-card">
                        <h4>Formül Özdeşliği &amp; Kapsam</h4>
                        <div>Gelir − Gider = Faaliyet: <b>{data.financialReconciliation.revenueMinusExpensesEqualsOperatingResult ? 'DOĞRULANDI' : 'SAPMA'}</b></div>
                        <div>GMV &amp; kurucu fonlaması hariç · Bağlı meter hariç: <b>{data.financialReconciliation.linkedMeterEventsExcluded}</b></div>
                        {(data.revenue.unallocatedPlatformRevenueExcludedBySegment !== '0.00' || data.expenses.unallocatedPlatformExpensesExcludedBySegment !== '0.00') && (
                          <div>Segment dışı atanmamış: Gelir <b>{formatMoney(data.revenue.unallocatedPlatformRevenueExcludedBySegment ?? '0.00', data.currency)}</b> · Gider <b>{formatMoney(data.expenses.unallocatedPlatformExpensesExcludedBySegment ?? '0.00', data.currency)}</b></div>
                        )}
                      </div>
                    </div>
                  </>
                )}

                <div className="fa-section-title">
                  Para Birimi İzolasyonu <span><Landmark size={13} style={{ verticalAlign: 'middle' }} /> Farklı kurlar güvenilir FX kuru olmadan toplanmaz</span>
                </div>
                <article className="fa-table-card">
                  <div className="fa-table-wrap">
                    <table className="fa-table">
                      <thead><tr><th>Para Birimi</th><th className="num">Yevmiye Adedi</th><th className="num">Gelir (Kendi Kuru)</th><th className="num">Gider (Kendi Kuru)</th></tr></thead>
                      <tbody>
                        {(data.coverage.otherCurrenciesBreakdown ?? []).length === 0 ? (
                          <tr><td colSpan={4} style={{ color: 'var(--fos-text-muted)' }}>Bu dönemde kayıtlı çoklu para birimi yevmiyesi bulunamadı.</td></tr>
                        ) : (data.coverage.otherCurrenciesBreakdown ?? []).map((row) => (
                          <tr key={row.currency}>
                            <td>{row.currency}</td>
                            <td className="num">{formatNum(row.journalCount)}</td>
                            <td className="num">{formatMoney(row.revenue, row.currency)}</td>
                            <td className="num">{formatMoney(row.expenses, row.currency)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </article>

                {data.membership.definitions && (
                  <>
                    <div className="fa-section-title">Üyelik ve Aktivite Tanımları</div>
                    <article className="fa-table-card">
                      <div className="fa-table-wrap">
                        <table className="fa-table">
                          <thead><tr><th>Kavram</th><th>Tanım</th></tr></thead>
                          <tbody>
                            {data.membership.definitions.map((d) => (
                              <tr key={d.term}>
                                <td style={{ color: 'var(--fos-accent)' }}>{d.term}</td>
                                <td style={{ whiteSpace: 'normal' }}>{d.definition}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </article>
                  </>
                )}

                <div className="fa-section-title">Muhasebe Metodolojisi ve Kapsam Dışı / UNAVAILABLE Göstergeler</div>
                <article className="fa-table-card">
                  <div className="fa-table-wrap">
                    <table className="fa-table">
                      <thead><tr><th>Metrik</th><th>Formül / Kaynak</th></tr></thead>
                      <tbody>
                        {data.methodology.map((m) => (
                          <tr key={m.metric}>
                            <td style={{ color: 'var(--fos-accent)' }}>{m.metric}</td>
                            <td style={{ whiteSpace: 'normal' }}>{m.formula}</td>
                          </tr>
                        ))}
                        <tr><td style={{ color: 'var(--fos-warning)' }}>Doğrudan Sürücü Geliri</td><td style={{ whiteSpace: 'normal' }}>UNAVAILABLE — Gerçek sürücü faturalama defteri bulunmadığı için kurum geliri sürücülere bölünmez.</td></tr>
                        <tr><td style={{ color: 'var(--fos-warning)' }}>ARPU</td><td style={{ whiteSpace: 'normal' }}>UNAVAILABLE — Tekil ödeyen kullanıcı defteri yok; ARPA asla ARPU yerine kullanılmaz.</td></tr>
                        <tr><td style={{ color: 'var(--fos-warning)' }}>Üyelik Tarihçesi Başlangıcı</td><td style={{ whiteSpace: 'normal' }}>{data.growth.historyAvailableFrom ?? 'UNAVAILABLE'} · Bu tarih öncesinde büyüme/churn uydurulmaz.</td></tr>
                        <tr><td style={{ color: 'var(--fos-warning)' }}>Ödeme Sağlayıcısı</td><td style={{ whiteSpace: 'normal' }}>{data.dataQuality.paymentProviderLimitation}</td></tr>
                      </tbody>
                    </table>
                  </div>
                </article>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}
