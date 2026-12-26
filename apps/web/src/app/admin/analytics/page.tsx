'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { RefreshCw, ArrowLeft, ShieldAlert, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  DonutChart,
  GroupedBarChart,
  HorizontalBarList,
  MultiLineChart,
  formatMoney,
  formatNum,
} from './charts';
import './analytics.css';

interface KpiItem {
  key: string;
  label: string;
  current: string | null;
  previous: string | null;
  deltaAbs: string | number | null;
  deltaPct: string | null;
  unit: string;
  currency: string | null;
  status: string;
  source: string;
}

interface FounderAnalyticsPayload {
  schemaVersion: string;
  asOf: string;
  dataStatus: 'COMPUTED' | 'PARTIAL' | 'UNAVAILABLE';
  currency: string;
  comparisonBasis: {
    period: string;
    dateFrom: string;
    dateTo: string;
    prevDateFrom: string;
    prevDateTo: string;
    isIncompleteCurrentMonth: boolean;
    explanation: string;
  };
  coverage: {
    journalEntriesCount: number;
    revenueLinesCount: number;
    expenseLinesCount: number;
    billingTermsCount: number;
    serviceMeterEventsCount: number;
    supplierBillsCount: number;
    invoicesCount: number;
    membershipHistoryEventsCount: number;
    otherCurrenciesPresent: string[];
    fxRatesSeen: Array<{ currency: string; fxRate: string; fxSource: string | null; fxDate: string | null }>;
  };
  kpis: KpiItem[];
  membership: {
    totalRegisteredUsers: number;
    activeVerifiedUsers: number;
    activeUniqueMembers: number;
    disabledAccounts: number;
    unverifiedAccounts: number;
    uniqueActiveOrganizations: number;
    totalMembershipAssignments: number;
    internalAdminUsersExcluded: number;
    roleDistribution: Array<{ role: string; uniqueUsers: number; assignments: number }>;
  };
  growth: {
    newRegistrationsInPeriod: number;
    prevRegistrationsInPeriod: number;
    newOrgsInPeriod: number;
    prevOrgsInPeriod: number;
    mau: number;
    wau: number;
    mauPrevious: number;
    historyAvailableFrom: string | null;
    historyStatus: string;
    membershipHistoryEvents: { total: number; joined: number; roleChanged: number; left: number; baselineSnapshot: number };
  };
  subscriptions: {
    activePaidOrgs: number;
    freeOrgs: number;
    activeSoloPrograms: number;
    activePilotPrograms: number;
    activeTrialPrograms: number;
    contractedMrr: { value: string | null; status: string };
    arr: { value: string | null; status: string };
    recognizedRevenue: { value: string | null; status: string };
    cashCollected: { value: string | null; status: string };
    forecastRevenue: { value: string | null; status: string; reason?: string };
    mrrBySegment: Array<{ segment: string; mrr: string; arr: string }>;
    newPayingCustomers: number;
    expiredSubscriptions: number;
    cancelledSubscriptions: number;
    conversionRate: { value: string | null; status: string };
    churn: { value: string | null; status: string; reason?: string };
    arpa: { value: string | null; status: string };
    arpu: { value: string | null; status: string; reason?: string };
    paymentProviderStatus: string;
    catalogPolicyNote: string;
    rows: Array<{
      organizationRef: string;
      segment: string;
      lane: string;
      program: string;
      status: string;
      currency: string;
      interval: string;
      monthlyEquivalent: string | null;
      endsAt: string | null;
    }>;
    totalRows: number;
  };
  revenue: {
    operatingRevenueTotal: string | null;
    saasRevenue: string | null;
    usageRevenue: string | null;
    otherRevenue: string | null;
    refundsTotal: string;
    deferredLiabilityBalance: string;
    deferredScheduledTotal: string;
    deferredRecognizedTotal: string;
    attributionCoveragePct: string | null;
    unallocatedRevenue: string;
    byAccount: Array<{ code: string; name: string; amount: string }>;
    bySegment: Array<{ segment: string; label: string; amount: string | null; status: string; reason?: string }>;
    byTaxBasis: Array<{ taxBasis: string; amount: string }>;
  };
  expenses: {
    bookedExpensesTotal: string | null;
    byAccount: Array<{ code: string; name: string; amount: string }>;
    serviceMeterCosts: Array<{
      basis: string;
      eventCount: number;
      unknownCostCount: number;
      linkedToBillCount: number;
      unlinkedCostMajor: string | null;
      totalCostMajor: string | null;
    }>;
    serviceMeterByCategory: Array<{
      category: string;
      basis: string;
      eventCount: number;
      unknownCostCount: number;
      unlinkedCostMajor: string | null;
    }>;
    linkedMeterEventsExcludedFromCombinedTotal: number;
    supplierBills: {
      totalBills: number;
      unreconciledCount: number;
      billedTotal: string;
      matchedTotal: string;
      varianceTotal: string;
      rows: Array<{
        id: string;
        reference: string;
        provider: string;
        category: string;
        period: string;
        currency: string;
        status: string;
        billDate: string;
        billedAmount: string;
        matchedAmount: string;
        varianceAmount: string;
      }>;
    };
    allocations: Array<{ category: string; costBasis: string; count: number; amount: string | null }>;
  };
  cashFlow: {
    openingBalance: string | null;
    cashReceived: string | null;
    cashPaid: string | null;
    netCashFlow: string | null;
    closingBalance: string | null;
    refunds: string;
    founderFinancing: string;
    receivables: { total: string; buckets: Array<{ bucket: string; count: number; amount: string }> };
    payables: { total: string; buckets: Array<{ bucket: string; count: number; amount: string }> };
  };
  unitEconomics: {
    netOperatingResult: string | null;
    costPerActiveOrg: string | null;
    costPerActiveMember: string | null;
    grossMarginPct: { value: string | null; status: string };
    operatingMarginPct: { value: string | null; status: string };
    netBurnRate: { value: string | null; status: string };
    runwayMonths: { value: string | null; status: string };
  };
  segments: {
    carrierOrgs: number;
    shipperOrgs: number;
    forwarderOrgs: number;
    multiActivityOrgs: number;
    unclassifiedOrgs: number;
    overlapNote: string;
    activeFleetManagers: number;
    activeDriverAccounts: number;
    activeDriverProfiles: number;
    accountantAccounts: number;
    viewerAccounts: number;
    table: Array<{ segment: string; label: string; orgCount: number; activeUsersNote: string; revenue: string; mrr: string }>;
  };
  monthlyTrends: Array<{
    period: string;
    revenue: string;
    expenses: string;
    netOperatingResult: string;
    cashInflow: string;
    cashOutflow: string;
    netCashFlow: string;
    newRegistrations: number;
    newVerifiedMembers: number;
    mau: number;
    newOrgs: number;
    newCarrierOrgs: number;
    newShipperOrgs: number;
    newForwarderOrgs: number;
  }>;
  dataQuality: {
    lastUpdatedAt: string;
    missingFinancialRecords: boolean;
    unknownServiceCostEvents: number;
    unallocatedRevenue: string;
    unreconciledSupplierBills: number;
    missingMembershipHistoryCoverage: boolean;
    currencyConversionLimitations: string | null;
    paymentProviderLimitation: string;
    fxRatesCount: number;
  };
  methodology: Array<{ metric: string; formula: string }>;
  pagination: { page: number; pageSize: number; supplierBillsTotal: number; subscriptionsTotal: number };
}

function StatusBadge({ status }: { status: string }) {
  const cls = status.toLowerCase();
  return <span className={`fa-badge ${cls}`}>{status}</span>;
}

export default function FounderAnalyticsPage() {
  const [period, setPeriod] = useState('last_12m');
  const [currency, setCurrency] = useState('TRY');
  const [granularity, setGranularity] = useState('monthly');
  const [segment, setSegment] = useState('ALL');
  const [chartMetric, setChartMetric] = useState<'all' | 'revenue' | 'net'>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [orgId, setOrgId] = useState('');
  const [orgs, setOrgs] = useState<Array<{ id: string; name: string }>>([]);
  const [data, setData] = useState<FounderAnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    fetch('/api/v1/organizations', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((body: { organizations?: Array<{ id: string; name: string }> }) => {
        const list = body.organizations ?? [];
        setOrgs(list);
        if (list[0]) setOrgId(list[0].id);
      })
      .catch((st) => {
        setErrorCode(String(st));
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    if (!orgId || (period === 'custom' && (!dateFrom || !dateTo))) return;
    const ctrl = new AbortController();
    const params = new URLSearchParams({
      period,
      currency,
      granularity,
      segment,
      page: String(page),
      pageSize: '20',
    });
    if (period === 'custom' && dateFrom && dateTo) {
      params.set('dateFrom', dateFrom);
      params.set('dateTo', dateTo);
    }
    fetch(`/api/v1/admin/founder-analytics?${params.toString()}`, {
      headers: { 'X-Organization-Id': orgId },
      cache: 'no-store',
      signal: ctrl.signal,
    })
      .then(async (res) => {
        if (!res.ok) {
          setData(null);
          setErrorCode(String(res.status));
        } else {
          const json = (await res.json()) as FounderAnalyticsPayload;
          setErrorCode(null);
          setData(json);
        }
      })
      .catch((err) => {
        if ((err as { name?: string })?.name !== 'AbortError') setErrorCode('NETWORK');
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [orgId, period, currency, granularity, segment, page, dateFrom, dateTo, refreshTick]);

  const handleRefresh = () => {
    setLoading(true);
    setRefreshTick((t) => t + 1);
  };

  if (errorCode === '401' || errorCode === '403') {
    return (
      <main className="fa-shell">
        <div className="fa-locked">
          <ShieldAlert size={36} style={{ margin: '0 auto', color: '#ff757f' }} />
          <h1>Yetkisiz Erişim ({errorCode})</h1>
          <p>
            Founder Analytics yalnızca aktif, doğrulanmış, taze MFA yükseltmeli ve hem{' '}
            <code>PLATFORM_ANALYTICS_ADMIN_USER_IDS</code> hem de{' '}
            <code>ADMIN_FINANCE_READ_USER_IDS</code> listesinde tanımlı yöneticilere açıktır.
          </p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
            <Link href="/admin" className="fa-btn">
              <ArrowLeft size={14} /> Admin Merkezine Dön
            </Link>
            <Link href="/login" className="fa-btn">
              Oturum Aç / MFA
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const totalPages = data ? Math.max(1, Math.ceil(Math.max(data.pagination.supplierBillsTotal, data.pagination.subscriptionsTotal) / data.pagination.pageSize)) : 1;

  return (
    <main className="fa-shell">
      <header className="fa-header">
        <div className="fa-brand">
          <div>
            <h1>FreightOS | Founder Analytics</h1>
            <p>Platform Business Intelligence &amp; Financial Command Center</p>
          </div>
          {data && <StatusBadge status={data.dataStatus} />}
        </div>
        <div className="fa-header-actions">
          <Link href="/admin" className="fa-btn">
            <ArrowLeft size={14} /> Operasyon Terminali
          </Link>
          {orgs.length > 0 && (
            <select className="fa-select" aria-label="Kurum bağlamı" value={orgId} onChange={(e) => { setPage(1); setOrgId(e.target.value); }}>
              {orgs.map((o) => (
                <option key={o.id} value={o.id}>{o.name}</option>
              ))}
            </select>
          )}
          <button className="fa-btn" type="button" onClick={handleRefresh} disabled={loading}>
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
          Trend metriği
          <select className="fa-select" value={chartMetric} onChange={(e) => setChartMetric(e.target.value as 'all' | 'revenue' | 'net')}>
            <option value="all">Gelir / Gider / Net</option>
            <option value="revenue">Yalnız Gelir</option>
            <option value="net">Yalnız Net Sonuç</option>
          </select>
        </label>
        <span className="fa-freshness">
          {data ? `Güncel: ${data.asOf.slice(0, 19).replace('T', ' ')} UTC` : loading ? 'Yükleniyor...' : 'Veri yok'}
        </span>
      </section>

      {errorCode && errorCode !== '401' && errorCode !== '403' && (
        <div className="fa-banner error" role="alert">
          Analitik verisi alınamadı (Hata: {errorCode}). Lütfen oturum ve veritabanı bağlantısını kontrol edin.
        </div>
      )}

      {data && (
        <>
          <div className="fa-banner" role="note">
            <span>
              <strong>Karşılaştırma temeli ({data.comparisonBasis.dateFrom} → {data.comparisonBasis.dateTo}):</strong>{' '}
              {data.comparisonBasis.explanation}
            </span>
            <span>Kiracı GMV hariç · Canlı tahsilat sağlayıcısı kapalı (LIVE_DATA_PRODUCTION_GATE=false)</span>
          </div>

          <div className="fa-section-title">
            Üst Düzey KPI Özeti <span>12 temel işletme ve finans göstergesi</span>
          </div>
          <section className="fa-kpi-grid" aria-label="Ana KPI kartları">
            {data.kpis.map((k) => {
              const display =
                k.current === null
                  ? 'UNAVAILABLE'
                  : k.currency
                    ? formatMoney(k.current, k.currency)
                    : formatNum(k.current);
              const pctNum = k.deltaPct !== null ? Number(k.deltaPct) : null;
              const deltaCls = pctNum === null ? 'fa-delta-flat' : pctNum > 0 ? 'fa-delta-up' : pctNum < 0 ? 'fa-delta-down' : 'fa-delta-flat';
              return (
                <article className="fa-kpi-card" key={k.key}>
                  <div className="fa-kpi-top">
                    <span className="fa-kpi-label">{k.label}</span>
                    <StatusBadge status={k.status} />
                  </div>
                  <div className={`fa-kpi-value${k.current === null ? ' muted' : ''}`}>{display}</div>
                  <div className="fa-kpi-meta">
                    <span className={deltaCls}>
                      {k.deltaPct !== null ? `${pctNum! > 0 ? '+' : ''}${k.deltaPct}%` : 'Önceki veri yok'}
                    </span>
                    <span title={k.source}>{k.previous !== null ? `Önc: ${k.currency ? formatMoney(k.previous, k.currency) : formatNum(k.previous)}` : k.unit}</span>
                  </div>
                </article>
              );
            })}
          </section>

          <div className="fa-section-title">
            Görselleştirmeler <span>12 bağımsız SVG/CSS grafik · Gerçek PostgreSQL kayıtları</span>
          </div>
          <section className="fa-chart-grid">
            {/* 1. Revenue vs Expenses */}
            <article className="fa-chart-card wide">
              <div className="fa-chart-head">
                <div>
                  <h3>1. Gelir vs Gider ve Net Faaliyet Sonucu</h3>
                  <small>corp_journal_entries_v1 ({data.currency}) · Kurucu fonlaması ve GMV hariç</small>
                </div>
                <StatusBadge status={data.coverage.journalEntriesCount > 0 ? 'COMPUTED' : 'UNAVAILABLE'} />
              </div>
              <div className="fa-chart-body">
                <MultiLineChart
                  ariaLabel="Gelir ve gider trend grafiği"
                  currency={data.currency}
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
                      ? [{ name: 'Gelir', color: '#47edb0', area: true }]
                      : chartMetric === 'net'
                        ? [{ name: 'Net Faaliyet', color: '#39bded', area: true }]
                        : [
                            { name: 'Gelir', color: '#47edb0', area: true },
                            { name: 'Gider', color: '#ff757f' },
                            { name: 'Net Sonuç', color: '#39bded', dashed: true },
                          ]
                  }
                />
              </div>
            </article>

            {/* 2. Cash Flow */}
            <article className="fa-chart-card">
              <div className="fa-chart-head">
                <div>
                  <h3>2. Nakit Akışı</h3>
                  <small>Hesap 1000 · cash_date bazlı</small>
                </div>
                <StatusBadge status={data.coverage.journalEntriesCount > 0 ? 'COMPUTED' : 'UNAVAILABLE'} />
              </div>
              <div className="fa-chart-body">
                <GroupedBarChart
                  ariaLabel="Aylık nakit giriş ve çıkışı"
                  currency={data.currency}
                  emptyMessage="Nakit hareketi (cash_date) kaydı bulunamadı."
                  points={data.monthlyTrends.map((t) => ({
                    label: t.period,
                    values: [Number(t.cashInflow), Number(t.cashOutflow), Number(t.netCashFlow)],
                  }))}
                  series={[
                    { name: 'Giriş', color: '#47edb0' },
                    { name: 'Çıkış', color: '#ff757f' },
                    { name: 'Net', color: '#39bded' },
                  ]}
                />
              </div>
            </article>

            {/* 3. Member Growth & MAU */}
            <article className="fa-chart-card wide">
              <div className="fa-chart-head">
                <div>
                  <h3>3. Üye Büyümesi ve MAU</h3>
                  <small>Yeni doğrulanmış kayıtlar &amp; AuditLog.LOGIN_SUCCEEDED</small>
                </div>
                <StatusBadge status={data.growth.historyStatus} />
              </div>
              <div className="fa-chart-body">
                <MultiLineChart
                  ariaLabel="Üye büyümesi ve aylık aktif kullanıcılar"
                  emptyMessage="Bu dönemde kayıtlı kullanıcı veya giriş olayı bulunamadı."
                  points={data.monthlyTrends.map((t) => ({
                    label: t.period,
                    values: [t.newVerifiedMembers, t.mau],
                  }))}
                  series={[
                    { name: 'Yeni Doğrulanmış Üye', color: '#47edb0', area: true },
                    { name: 'MAU (Giriş)', color: '#39bded' },
                  ]}
                />
              </div>
            </article>

            {/* 4. Membership Distribution */}
            <article className="fa-chart-card">
              <div className="fa-chart-head">
                <div>
                  <h3>4. Üyelik Rol Dağılımı</h3>
                  <small>Tekil aktif doğrulanmış kullanıcılar</small>
                </div>
                <StatusBadge status="COMPUTED" />
              </div>
              <div className="fa-chart-body">
                <DonutChart
                  ariaLabel="Rol dağılımı"
                  emptyMessage="Aktif rol ataması bulunamadı."
                  slices={data.membership.roleDistribution.map((r, i) => ({
                    label: r.role,
                    value: r.uniqueUsers,
                    color: ['#47edb0', '#39bded', '#ffbf55', '#a78bfa', '#ff757f', '#7a95a8'][i % 6],
                  }))}
                />
              </div>
            </article>

            {/* 5. Organization Distribution */}
            <article className="fa-chart-card">
              <div className="fa-chart-head">
                <div>
                  <h3>5. Kurum Segment Dağılımı</h3>
                  <small>{data.segments.overlapNote}</small>
                </div>
                <StatusBadge status="COMPUTED" />
              </div>
              <div className="fa-chart-body">
                <HorizontalBarList
                  ariaLabel="Kurum segment dağılımı"
                  emptyMessage="Aktif kurum kaydı bulunamadı."
                  items={[
                    { label: 'CARRIER', value: data.segments.carrierOrgs, color: '#47edb0' },
                    { label: 'SHIPPER', value: data.segments.shipperOrgs, color: '#39bded' },
                    { label: 'FORWARDER', value: data.segments.forwarderOrgs, color: '#ffbf55' },
                    { label: 'Çok Faaliyetli (örtüşen)', value: data.segments.multiActivityOrgs, color: '#a78bfa' },
                  ]}
                />
              </div>
            </article>

            {/* 6. Revenue by Segment */}
            <article className="fa-chart-card">
              <div className="fa-chart-head">
                <div>
                  <h3>6. Segmente Göre Gelir</h3>
                  <small>Atama kapsamı: {data.revenue.attributionCoveragePct ?? '—'}%</small>
                </div>
                <StatusBadge status={data.coverage.revenueLinesCount > 0 ? 'COMPUTED' : 'UNAVAILABLE'} />
              </div>
              <div className="fa-chart-body">
                <HorizontalBarList
                  ariaLabel="Segmente göre gelir"
                  currency={data.currency}
                  emptyMessage="Atanmış gelir kaydı bulunamadı."
                  items={data.revenue.bySegment.map((s, i) => ({
                    label: s.label,
                    value: s.amount === null ? null : Number(s.amount),
                    status: s.status,
                    color: ['#47edb0', '#39bded', '#ffbf55', '#a78bfa', '#5c272d', '#7a95a8', '#ff757f'][i % 7],
                  }))}
                />
              </div>
            </article>

            {/* 7. Revenue Composition */}
            <article className="fa-chart-card">
              <div className="fa-chart-head">
                <div>
                  <h3>7. Gelir Bileşimi</h3>
                  <small>SaaS (4000), Kullanım (4100), Diğer</small>
                </div>
                <StatusBadge status={data.coverage.revenueLinesCount > 0 ? 'COMPUTED' : 'UNAVAILABLE'} />
              </div>
              <div className="fa-chart-body">
                <DonutChart
                  ariaLabel="Gelir bileşimi"
                  currency={data.currency}
                  emptyMessage="Kayıtlı gelir hesabı hareketi yok."
                  slices={[
                    { label: 'SaaS Abonelik', value: Number(data.revenue.saasRevenue ?? 0), color: '#47edb0' },
                    { label: 'Hizmet/Kullanım', value: Number(data.revenue.usageRevenue ?? 0), color: '#39bded' },
                    { label: 'Diğer Gelir', value: Number(data.revenue.otherRevenue ?? 0), color: '#ffbf55' },
                  ]}
                />
              </div>
            </article>

            {/* 8. Expense Breakdown */}
            <article className="fa-chart-card">
              <div className="fa-chart-head">
                <div>
                  <h3>8. Gider Dağılımı (5000–5400)</h3>
                  <small>Resmî kurumsal defter giderleri</small>
                </div>
                <StatusBadge status={data.coverage.expenseLinesCount > 0 ? 'COMPUTED' : 'UNAVAILABLE'} />
              </div>
              <div className="fa-chart-body">
                <HorizontalBarList
                  ariaLabel="Hesap bazlı gider dağılımı"
                  currency={data.currency}
                  emptyMessage="Bu dönemde kayıtlı gider hareketi bulunamadı."
                  items={data.expenses.byAccount.map((e, i) => ({
                    label: `${e.code} · ${e.name}`,
                    value: Number(e.amount),
                    color: ['#ff757f', '#ffbf55', '#39bded', '#a78bfa', '#47edb0'][i % 5],
                  }))}
                />
              </div>
            </article>

            {/* 9. Service Cost Analysis */}
            <article className="fa-chart-card">
              <div className="fa-chart-head">
                <div>
                  <h3>9. Hizmet Maliyet Analizi</h3>
                  <small>ServiceMeterEvent · SQL tam toplama</small>
                </div>
                <StatusBadge status={data.dataQuality.unknownServiceCostEvents > 0 ? 'PARTIAL' : data.coverage.serviceMeterEventsCount > 0 ? 'COMPUTED' : 'UNAVAILABLE'} />
              </div>
              <div className="fa-chart-body">
                <HorizontalBarList
                  ariaLabel="Ölçüm bazına göre hizmet maliyeti"
                  currency={data.currency}
                  emptyMessage="ServiceMeterEvent kaydı bulunamadı."
                  items={data.expenses.serviceMeterCosts.map((c) => ({
                    label: `${c.basis} (${c.eventCount} olay)`,
                    value: c.unlinkedCostMajor === null ? null : Number(c.unlinkedCostMajor),
                    status: c.unlinkedCostMajor === null ? 'UNAVAILABLE' : 'COMPUTED',
                    color: c.basis === 'MEASURED' ? '#47edb0' : c.basis === 'ALLOCATED' ? '#39bded' : '#ffbf55',
                    note: c.linkedToBillCount > 0 ? `${c.linkedToBillCount} fatura bağlı` : undefined,
                  }))}
                />
              </div>
            </article>

            {/* 10. MRR/ARR by Segment */}
            <article className="fa-chart-card">
              <div className="fa-chart-head">
                <div>
                  <h3>10. MRR / ARR (Segment)</h3>
                  <small>Sözleşmeli (yıllık / 12) · Tahsilat değildir</small>
                </div>
                <StatusBadge status={data.subscriptions.contractedMrr.status} />
              </div>
              <div className="fa-chart-body">
                <HorizontalBarList
                  ariaLabel="Segmente göre MRR"
                  currency={data.currency}
                  emptyMessage="Ücretli aktif abonelik bulunamadı."
                  items={data.subscriptions.mrrBySegment.map((m, i) => ({
                    label: m.segment,
                    value: Number(m.mrr),
                    color: ['#47edb0', '#39bded', '#ffbf55', '#a78bfa'][i % 4],
                    note: `ARR ${formatMoney(m.arr, data.currency)}`,
                  }))}
                />
              </div>
            </article>

            {/* 11. Customer Funnel */}
            <article className="fa-chart-card">
              <div className="fa-chart-head">
                <div>
                  <h3>11. Müşteri Hunisi</h3>
                  <small>Kayıt → Doğrulanmış → Aktif Kurum → Ücretli</small>
                </div>
                <StatusBadge status="COMPUTED" />
              </div>
              <div className="fa-chart-body">
                <HorizontalBarList
                  ariaLabel="Müşteri hunisi"
                  emptyMessage="Kullanıcı/kurum verisi yok."
                  items={[
                    { label: 'Toplam Kayıtlı Kullanıcı', value: data.membership.totalRegisteredUsers, color: '#39bded' },
                    { label: 'Doğrulanmış Aktif Kullanıcı', value: data.membership.activeVerifiedUsers, color: '#47edb0' },
                    { label: 'Aktif Üyelikli Kurum', value: data.membership.uniqueActiveOrganizations, color: '#ffbf55' },
                    { label: 'Ücretli Aktif Kurum', value: data.subscriptions.activePaidOrgs, color: '#a78bfa' },
                  ]}
                />
              </div>
            </article>

            {/* 12. Receivables & Payables Aging */}
            <article className="fa-chart-card wide">
              <div className="fa-chart-head">
                <div>
                  <h3>12. Alacak &amp; Borç Yaşlandırma (corp_invoices_v1)</h3>
                  <small>
                    Alacak: {formatMoney(data.cashFlow.receivables.total, data.currency)} · Borç:{' '}
                    {formatMoney(data.cashFlow.payables.total, data.currency)}
                  </small>
                </div>
                <StatusBadge status={data.coverage.invoicesCount > 0 ? 'COMPUTED' : 'UNAVAILABLE'} />
              </div>
              <div className="fa-chart-body">
                <GroupedBarChart
                  ariaLabel="Alacak ve borç yaşlandırma"
                  currency={data.currency}
                  emptyMessage="Açık veya kısmi kurumsal fatura bulunamadı."
                  points={data.cashFlow.receivables.buckets.map((b, i) => ({
                    label: b.bucket,
                    values: [Number(b.amount), Number(data.cashFlow.payables.buckets[i]?.amount ?? 0)],
                  }))}
                  series={[
                    { name: 'Ticari Alacak', color: '#47edb0' },
                    { name: 'Ticari Borç', color: '#ff757f' },
                  ]}
                />
              </div>
            </article>
          </section>

          <div className="fa-section-title">
            Veri Kalitesi ve Öz-Denetim <span>Eksik, bilinmeyen ve atanmamış kayıtların şeffaf bildirimi</span>
          </div>
          <section className="fa-quality-grid">
            <div className="fa-quality-item">
              <span>Defter Kayıtları</span>
              <b>{data.dataQuality.missingFinancialRecords ? 'EKSİK' : formatNum(data.coverage.journalEntriesCount)}</b>
              <small>Kurumsal yevmiye</small>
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
            <div className="fa-quality-item">
              <span>Mutabık Olmayan Fatura</span>
              <b>{formatNum(data.dataQuality.unreconciledSupplierBills)}</b>
              <small>{data.dataQuality.currencyConversionLimitations ?? 'Kur karışımı yok'}</small>
            </div>
          </section>

          <div className="fa-section-title">
            Detay Tabloları{' '}
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              Sayfa {data.pagination.page}/{totalPages}
              <button className="fa-btn" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} aria-label="Önceki sayfa">
                <ChevronLeft size={13} />
              </button>
              <button className="fa-btn" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} aria-label="Sonraki sayfa">
                <ChevronRight size={13} />
              </button>
            </span>
          </div>
          <section className="fa-table-grid">
            <article className="fa-table-card">
              <div className="fa-table-head">Müşteri Segmentleri</div>
              <div className="fa-table-wrap">
                <table className="fa-table">
                  <thead><tr><th>Segment</th><th className="num">Kurum</th><th>Kullanıcı Notu</th><th className="num">Gelir</th><th className="num">MRR</th></tr></thead>
                  <tbody>
                    {data.segments.table.map((r) => (
                      <tr key={r.segment}><td>{r.label}</td><td className="num">{formatNum(r.orgCount)}</td><td>{r.activeUsersNote}</td><td className="num">{formatMoney(r.revenue, data.currency)}</td><td className="num">{formatMoney(r.mrr, data.currency)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </article>

            <article className="fa-table-card">
              <div className="fa-table-head">Hesap Bazlı Gelir (4000+) &amp; Gider (5000–5400)</div>
              <div className="fa-table-wrap">
                <table className="fa-table">
                  <thead><tr><th>Hesap</th><th>Tip</th><th className="num">Tutar ({data.currency})</th></tr></thead>
                  <tbody>
                    {data.revenue.byAccount.map((r) => (
                      <tr key={r.code}><td>{r.code} · {r.name}</td><td>GELİR</td><td className="num">{formatMoney(r.amount, data.currency)}</td></tr>
                    ))}
                    {data.expenses.byAccount.map((e) => (
                      <tr key={e.code}><td>{e.code} · {e.name}</td><td>GİDER</td><td className="num">{formatMoney(e.amount, data.currency)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </article>

            <article className="fa-table-card">
              <div className="fa-table-head">Abonelik Durumu ({data.subscriptions.totalRows})</div>
              <div className="fa-table-wrap">
                <table className="fa-table">
                  <thead><tr><th>Kurum Ref</th><th>Segment</th><th>Program</th><th>Durum</th><th className="num">Aylık Eş.</th></tr></thead>
                  <tbody>
                    {data.subscriptions.rows.length === 0 ? (
                      <tr><td colSpan={5} style={{ color: '#8ea3b1' }}>Kayıtlı abonelik bulunamadı.</td></tr>
                    ) : data.subscriptions.rows.map((s, idx) => (
                      <tr key={`${s.organizationRef}-${s.lane}-${idx}`}>
                        <td>{s.organizationRef}</td><td>{s.segment}</td><td>{s.program}</td><td><StatusBadge status={s.status} /></td><td className="num">{s.monthlyEquivalent ? formatMoney(s.monthlyEquivalent, s.currency) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </article>

            <article className="fa-table-card">
              <div className="fa-table-head">Tedarikçi Faturaları ({data.expenses.supplierBills.totalBills})</div>
              <div className="fa-table-wrap">
                <table className="fa-table">
                  <thead><tr><th>Ref</th><th>Sağlayıcı</th><th>Kategori</th><th>Durum</th><th className="num">Fatura</th></tr></thead>
                  <tbody>
                    {data.expenses.supplierBills.rows.length === 0 ? (
                      <tr><td colSpan={5} style={{ color: '#8ea3b1' }}>Kayıtlı tedarikçi faturası bulunamadı.</td></tr>
                    ) : data.expenses.supplierBills.rows.map((b) => (
                      <tr key={b.id}>
                        <td>{b.reference}</td><td>{b.provider}</td><td>{b.category}</td><td><StatusBadge status={b.status} /></td><td className="num">{formatMoney(b.billedAmount, b.currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </article>

            <article className="fa-table-card full">
              <div className="fa-table-head">Aylık Üyelik ve Finans Tablosu</div>
              <div className="fa-table-wrap">
                <table className="fa-table">
                  <thead><tr><th>Dönem</th><th className="num">Yeni Kayıt</th><th className="num">Doğrulanmış</th><th className="num">MAU</th><th className="num">Yeni Kurum</th><th className="num">Gelir</th><th className="num">Gider</th><th className="num">Net Faaliyet</th><th className="num">Net Nakit</th></tr></thead>
                  <tbody>
                    {data.monthlyTrends.map((t) => (
                      <tr key={t.period}>
                        <td>{t.period}</td><td className="num">{t.newRegistrations}</td><td className="num">{t.newVerifiedMembers}</td><td className="num">{t.mau}</td><td className="num">{t.newOrgs}</td>
                        <td className="num">{formatMoney(t.revenue, data.currency)}</td><td className="num">{formatMoney(t.expenses, data.currency)}</td><td className="num">{formatMoney(t.netOperatingResult, data.currency)}</td><td className="num">{formatMoney(t.netCashFlow, data.currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </article>
          </section>

          <div className="fa-section-title">
            Metodoloji ve Kapsam <span>{data.dataQuality.paymentProviderLimitation}</span>
          </div>
          <article className="fa-table-card">
            <div className="fa-table-wrap">
              <table className="fa-table">
                <thead><tr><th>Metrik</th><th>Formül / Kaynak</th></tr></thead>
                <tbody>
                  {data.methodology.map((m) => (
                    <tr key={m.metric}><td style={{ color: '#47edb0' }}>{m.metric}</td><td style={{ whiteSpace: 'normal' }}>{m.formula}</td></tr>
                  ))}
                  <tr><td style={{ color: '#ffbf55' }}>Sürücü Bazlı Gelir</td><td>UNAVAILABLE — Gerçek sürücü faturalama defteri bulunmadığı için kurum geliri sürücülere bölünmez.</td></tr>
                  <tr><td style={{ color: '#ffbf55' }}>Üyelik Tarihçesi</td><td>historyAvailableFrom: {data.growth.historyAvailableFrom ?? 'UNAVAILABLE'} · Geçmiş uydurulmaz.</td></tr>
                </tbody>
              </table>
            </div>
          </article>
        </>
      )}
    </main>
  );
}
