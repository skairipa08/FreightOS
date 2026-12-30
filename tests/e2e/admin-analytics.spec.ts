import { test, expect } from '@playwright/test';

// Strictly labeled Playwright UI FIXTURE (NOT real FreightOS business statistics!).
// Mirrors full 12-month series (2026-01 .. 2026-12) and mathematically reconciled org/role counts.
const buildFixtureMonths = () =>
  Array.from({ length: 12 }, (_, idx) => {
    const m = String(idx + 1).padStart(2, '0');
    const period = `2026-${m}`;
    const rev = idx >= 9 ? (idx === 9 ? 2200 : idx === 10 ? 3100 : 5200) : idx * 250;
    const exp = idx >= 9 ? (idx === 9 ? 1900 : idx === 10 ? 2100 : 2900) : 900 + idx * 80;
    const ci = idx >= 9 ? (idx === 9 ? 3000 : idx === 10 ? 4200 : 9800) : rev + 300;
    const co = exp;
    const closing = 10000 + (idx + 1) * 700;
    const beforeHistory = idx < 11;
    return {
      period,
      revenue: rev.toFixed(2),
      expenses: exp.toFixed(2),
      netOperatingResult: (rev - exp).toFixed(2),
      cashInflow: ci.toFixed(2),
      cashOutflow: co.toFixed(2),
      netCashFlow: (ci - co).toFixed(2),
      closingCashBalance: closing.toFixed(2),
      newRegistrations: idx >= 8 ? 2 + (idx - 8) : 1,
      newVerifiedMembers: idx >= 8 ? 1 + (idx - 8) : 1,
      mau: 4 + idx,
      newActiveUsers: idx >= 9 ? 2 : 1,
      returningActiveUsers: 3 + Math.floor(idx / 2),
      newOrgs: idx % 2 === 0 ? 1 : 0,
      newCarrierOrgs: idx % 3 === 0 ? 1 : 0,
      newShipperOrgs: idx % 4 === 0 ? 1 : 0,
      newForwarderOrgs: idx === 10 || idx === 11 ? 1 : 0,
      newDriverProfiles: idx >= 9 ? 2 : 1,
      membershipJoined: beforeHistory ? null : 3,
      membershipLeft: beforeHistory ? null : 1,
      membershipRoleChanged: beforeHistory ? null : 1,
      membershipNetChange: beforeHistory ? null : 2,
      beforeHistoryCoverage: beforeHistory,
    };
  });

const buildMockPayload = (currency = 'TRY') => ({
  schemaVersion: 'founder-analytics-v2',
  asOf: '2026-12-26T12:00:00.000Z',
  dataStatus: 'PARTIAL',
  environment: {
    databaseName: 'playwright_mock_fixture',
    runtimeEnv: 'test',
    liveProductionGate: false,
    isEmptyLocalDb: false,
    datasetClassification: 'NON_PROD_TEST_DB',
  },
  currency,
  comparisonBasis: {
    period: 'last_12m',
    dateFrom: '2026-01-01',
    dateTo: '2026-12-26',
    prevDateFrom: '2025-01-01',
    prevDateTo: '2025-12-31',
    isIncompleteCurrentMonth: true,
    explanation: 'Son 12 aylık pencere, önceki 12 aylık pencere ile karşılaştırılır (TEST FIXTURE).',
  },
  coverage: {
    journalEntriesCount: 12,
    revenueLinesCount: 6,
    expenseLinesCount: 5,
    billingTermsCount: 4,
    serviceMeterEventsCount: 3,
    supplierBillsCount: 2,
    invoicesCount: 2,
    membershipHistoryEventsCount: 5,
    otherCurrenciesPresent: currency === 'TRY' ? ['EUR'] : ['TRY'],
    otherCurrenciesBreakdown: [
      { currency: 'TRY', journalCount: 10, revenue: '22000.00', expenses: '15000.00' },
      { currency: 'EUR', journalCount: 2, revenue: '999.00', expenses: '0.00' },
    ],
    fxRatesSeen: [],
  },
  kpis: [
    { key: 'totalActiveMembers', label: 'Aktif Tekil Üye', current: '13', previous: '10', deltaAbs: 3, deltaPct: '30.00', goodDirection: 'up', unit: 'users', currency: null, status: 'COMPUTED', source: 'User', sparkline: [1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 3, 4] },
    { key: 'activeCompanies', label: 'Aktif Kurum', current: '6', previous: '4', deltaAbs: 2, deltaPct: '50.00', goodDirection: 'up', unit: 'orgs', currency: null, status: 'COMPUTED', source: 'Org', sparkline: [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 1] },
    { key: 'fleetManagers', label: 'Filo Yöneticileri', current: '5', previous: null, deltaAbs: null, deltaPct: null, goodDirection: 'up', unit: 'users', currency: null, status: 'COMPUTED', source: 'CARRIER OWNER/ADMIN/DISPATCHER' },
    { key: 'driverAccounts', label: 'Aktif Sürücü Hesabı', current: '7', previous: null, deltaAbs: null, deltaPct: null, goodDirection: 'up', unit: 'users', currency: null, status: 'COMPUTED', source: 'DRIVER membership' },
    { key: 'mau', label: 'Aylık Aktif (MAU)', current: '11', previous: '8', deltaAbs: 3, deltaPct: '37.50', goodDirection: 'up', unit: 'users', currency: null, status: 'COMPUTED', source: 'AuditLog', sparkline: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] },
    { key: 'activePaidOrgs', label: 'Ücretli Kurum', current: '2', previous: null, deltaAbs: null, deltaPct: null, goodDirection: 'up', unit: 'orgs', currency: null, status: 'COMPUTED', source: 'BillingEntry (3 ücretsiz)' },
    { key: 'mrr', label: 'Sözleşmeli MRR', current: '4500.00', previous: null, deltaAbs: null, deltaPct: null, goodDirection: 'up', unit: currency, currency, status: 'COMPUTED', source: 'BillingEntry' },
    { key: 'monthlyRecognizedRevenue', label: 'Tahakkuk Eden Gelir', current: '5200.00', previous: '3100.00', deltaAbs: '2100.00', deltaPct: '67.74', goodDirection: 'up', unit: currency, currency, status: 'COMPUTED', source: 'Ledger', sparkline: [0, 250, 500, 750, 1000, 1250, 1500, 1750, 2000, 2200, 3100, 5200] },
    { key: 'monthlyCashReceived', label: 'Nakit Tahsilat', current: '9800.00', previous: '4200.00', deltaAbs: '5600.00', deltaPct: '133.33', goodDirection: 'up', unit: currency, currency, status: 'COMPUTED', source: '1000', sparkline: [300, 550, 800, 1050, 1300, 1550, 1800, 2050, 2300, 3000, 4200, 9800] },
    { key: 'monthlyExpenses', label: 'Kayıtlı Giderler', current: '2900.00', previous: '2100.00', deltaAbs: '800.00', deltaPct: '38.10', goodDirection: 'down', unit: currency, currency, status: 'COMPUTED', source: '5000-5400', sparkline: [900, 980, 1060, 1140, 1220, 1300, 1380, 1460, 1540, 1900, 2100, 2900] },
    { key: 'netOperatingResult', label: 'Net Faaliyet Sonucu', current: '2300.00', previous: '1000.00', deltaAbs: '1300.00', deltaPct: '130.00', goodDirection: 'up', unit: currency, currency, status: 'COMPUTED', source: 'Gelir - Gider' },
    { key: 'closingCashBalance', label: 'Kapanış Nakit', current: '18400.00', previous: '11500.00', deltaAbs: '6900.00', deltaPct: '60.00', goodDirection: 'up', unit: currency, currency, status: 'COMPUTED', source: '1000' },
  ],
  membership: {
    totalRegisteredUsers: 18,
    activeVerifiedUsers: 16,
    activeUniqueMembers: 13,
    disabledAccounts: 1,
    unverifiedAccounts: 1,
    uniqueActiveOrganizations: 6,
    totalOrganizations: 6,
    orgsWithoutActiveMembers: 0,
    totalMembershipAssignments: 15,
    usersWithMultipleRoles: 2,
    distinctDispatchers: 3,
    internalAdminUsersExcluded: 1,
    roleDistribution: [
      { role: 'OWNER', uniqueUsers: 4, assignments: 5 },
      { role: 'DISPATCHER', uniqueUsers: 3, assignments: 3 },
      { role: 'DRIVER', uniqueUsers: 7, assignments: 7 },
    ],
    reconciliation: {
      exclusiveOrgSum: 6,
      totalOrganizations: 6,
      carrierOnlyOrgs: 2,
      shipperOnlyOrgs: 1,
      forwarderOnlyOrgs: 1,
      multiActivityOrgs: 2,
      unclassifiedOrgs: 0,
      carrierOwners: 3,
      carrierAdmins: 0,
      carrierDispatchers: 3,
      fleetManagersUnion: 5,
      nonCarrierManagers: 1,
      usersWithMultipleRoles: 2,
      note: 'Ayrık kurum toplamı = 6; OWNER+DISPATCHER içinde 1 kişi ortak ve 1 yönetici CARRIER dışındadır.',
    },
    definitions: [
      { term: 'Aktif Bireysel Kullanıcı', definition: 'emailVerifiedAt dolu, disabledAt boş ve dahili admin hariç.' },
      { term: 'Filo Yöneticisi', definition: 'CARRIER kurumda OWNER/ADMIN/DISPATCHER DISTINCT userId.' },
    ],
    cohortRetention: [
      {
        cohortMonth: '2026-09',
        cohortSize: 4,
        months: [
          { offset: 0, retained: 4, pct: '100.0' },
          { offset: 1, retained: 3, pct: '75.0' },
          { offset: 2, retained: 2, pct: '50.0' },
          { offset: 3, retained: 2, pct: '50.0' },
          { offset: 4, retained: null, pct: null },
          { offset: 5, retained: null, pct: null },
        ],
      },
      {
        cohortMonth: '2026-10',
        cohortSize: 5,
        months: [
          { offset: 0, retained: 5, pct: '100.0' },
          { offset: 1, retained: 4, pct: '80.0' },
          { offset: 2, retained: 3, pct: '60.0' },
          { offset: 3, retained: null, pct: null },
          { offset: 4, retained: null, pct: null },
          { offset: 5, retained: null, pct: null },
        ],
      },
    ],
  },
  growth: {
    newRegistrationsInPeriod: 12,
    prevRegistrationsInPeriod: 6,
    newOrgsInPeriod: 6,
    prevOrgsInPeriod: 2,
    mau: 11,
    wau: 7,
    mauPrevious: 8,
    historyAvailableFrom: '2026-12-01T00:00:00.000Z',
    historyStatus: 'COMPUTED',
    joinedInPeriod: 3,
    leftInPeriod: 1,
    netMembershipGrowthInPeriod: 2,
    membershipHistoryEvents: { total: 5, joined: 3, roleChanged: 1, left: 1, baselineSnapshot: 0 },
  },
  subscriptions: {
    activePaidOrgs: 2,
    freeOrgs: 3,
    activeSoloPrograms: 2,
    activePilotPrograms: 1,
    activeTrialPrograms: 0,
    contractedMrr: { value: '4500.00', status: 'COMPUTED' },
    arr: { value: '54000.00', status: 'COMPUTED' },
    recognizedRevenue: { value: '5200.00', status: 'COMPUTED' },
    cashCollected: { value: '9800.00', status: 'COMPUTED' },
    forecastRevenue: { value: null, status: 'UNAVAILABLE' },
    mrrBySegment: [{ segment: 'CARRIER', mrr: '3000.00', arr: '36000.00' }, { segment: 'SHIPPER', mrr: '1500.00', arr: '18000.00' }],
    newPayingCustomers: 1,
    expiredSubscriptions: 0,
    cancelledSubscriptions: 0,
    conversionRate: { value: '40.00', status: 'COMPUTED' },
    churn: { value: null, status: 'UNAVAILABLE' },
    arpa: { value: '2250.00', status: 'COMPUTED' },
    arpu: { value: null, status: 'UNAVAILABLE' },
    paymentProviderStatus: 'UNCONFIGURED_NO_LIVE_COLLECTOR',
    catalogPolicyNote: 'Politika',
    rows: [{ organizationRef: 'org-11112222', segment: 'CARRIER', lane: 'carrier', program: 'contract', status: 'PAID_ACTIVE', currency, interval: 'ANNUAL', monthlyEquivalent: '3000.00', endsAt: '2027-12-01T00:00:00Z' }],
    totalRows: 1,
  },
  revenue: {
    grossRevenueTotal: '5500.00',
    operatingRevenueTotal: '5200.00',
    ytdRevenueTotal: '22000.00',
    saasRevenue: '4500.00',
    usageRevenue: '700.00',
    otherRevenue: '0.00',
    recurringRevenue: '4500.00',
    nonRecurringRevenue: '700.00',
    refundsTotal: '300.00',
    deferredLiabilityBalance: '12000.00',
    deferredScheduledTotal: '12000.00',
    deferredRecognizedTotal: '1000.00',
    attributionCoveragePct: '86.54',
    unallocatedRevenue: '700.00',
    byAccount: [{ code: '4000', name: 'SaaS Abonelik Geliri', amount: '4500.00' }, { code: '4100', name: 'Hizmet / Kullanım Geliri', amount: '700.00' }],
    bySource: [
      { source: 'FLEET_SUBSCRIPTIONS', label: 'Filo / Taşıyıcı Abonelikleri', amount: '3000.00', status: 'COMPUTED', recurring: true },
      { source: 'SHIPPER_SUBSCRIPTIONS', label: 'Yük Veren Abonelikleri', amount: '1500.00', status: 'COMPUTED', recurring: true },
      { source: 'MARKETPLACE_COMMISSIONS', label: 'Pazaryeri Komisyonları', amount: null, status: 'NO_DATA', recurring: false },
      { source: 'ADDITIONAL_PAID_SERVICES', label: 'Ek Ücretli Hizmetler (4100)', amount: '700.00', status: 'COMPUTED', recurring: false },
      { source: 'DIRECT_DRIVER', label: 'Doğrudan Sürücü Ödemeleri', amount: null, status: 'UNAVAILABLE', recurring: false },
    ],
    byCustomer: [
      { organizationRef: 'org-11112222', segment: 'CARRIER', recurring: '3000.00', nonRecurring: '0.00', total: '3000.00' },
      { organizationRef: 'org-33334444', segment: 'SHIPPER', recurring: '1500.00', nonRecurring: '0.00', total: '1500.00' },
    ],
    bySegment: [
      { segment: 'CARRIER', label: 'Taşıyıcı / Filo', amount: '3000.00', status: 'COMPUTED' },
      { segment: 'SHIPPER', label: 'Yük Veren', amount: '1500.00', status: 'COMPUTED' },
      { segment: 'DIRECT_DRIVER', label: 'Doğrudan Sürücü', amount: null, status: 'UNAVAILABLE' },
      { segment: 'UNALLOCATED', label: 'Atanmamış', amount: '700.00', status: 'COMPUTED' },
    ],
    byTaxBasis: [{ taxBasis: 'NET', amount: '5200.00' }],
  },
  expenses: {
    bookedExpensesTotal: '2900.00',
    ytdExpensesTotal: '15000.00',
    byAccount: [
      { code: '5000', name: 'Altyapı ve Cloud', amount: '1200.00', costNature: 'FIXED_OR_MIXED' },
      { code: '5100', name: 'Harita / API', amount: '900.00', costNature: 'VARIABLE' },
      { code: '5200', name: 'Pazarlama', amount: '800.00', costNature: 'VARIABLE' },
    ],
    byMonthByAccount: [
      { period: '2026-10', code: '5000', amount: '1000.00' },
      { period: '2026-11', code: '5000', amount: '1100.00' },
      { period: '2026-12', code: '5000', amount: '1200.00' },
      { period: '2026-10', code: '5100', amount: '500.00' },
      { period: '2026-11', code: '5100', amount: '700.00' },
      { period: '2026-12', code: '5100', amount: '900.00' },
    ],
    bySupplier: [
      { provider: 'MapsCo', category: 'routing', billCount: 1, billedAmount: '500.00', matchedAmount: '500.00', varianceAmount: '0.00', otherCurrencyCount: 0 },
      { provider: 'CloudEU', category: 'cloud', billCount: 1, billedAmount: '1200.00', matchedAmount: '1200.00', varianceAmount: '0.00', otherCurrencyCount: 0 },
    ],
    paidVsUnpaid: { paidAmount: '1200.00', unpaidAmount: '500.00', invoiceCount: 2, status: 'COMPUTED' },
    serviceMeterCosts: [
      { basis: 'MEASURED', eventCount: 2, unknownCostCount: 0, linkedToBillCount: 1, unlinkedCostMajor: '120.00', totalCostMajor: '620.00' },
      { basis: 'UNKNOWN', eventCount: 1, unknownCostCount: 1, linkedToBillCount: 0, unlinkedCostMajor: null, totalCostMajor: null },
    ],
    serviceMeterByCategory: [],
    linkedMeterEventsExcludedFromCombinedTotal: 1,
    supplierBills: {
      totalBills: 2,
      unreconciledCount: 0,
      billedTotal: '1700.00',
      matchedTotal: '1700.00',
      varianceTotal: '0.00',
      rows: [
        { id: 'b1', reference: 'BILL-01', provider: 'MapsCo', category: 'routing', period: '2026-12', currency, status: 'RECONCILED', billDate: '2026-12-01', billedAmount: '500.00', matchedAmount: '500.00', varianceAmount: '0.00' },
      ],
    },
    allocations: [],
  },
  profitability: {
    ytdRevenue: '22000.00',
    ytdExpenses: '15000.00',
    ytdNetOperatingResult: '7000.00',
    ytdCashInflow: '28000.00',
    ytdCashOutflow: '15000.00',
    ytdNetCashFlow: '13000.00',
    operatingMarginOnRecognizedRevenuePct: '44.23',
    marginReconciliation: {
      recognizedRevenueMargin: { value: '44.23', denominatorLabel: 'Tahakkuk Eden Net Gelir', denominatorValue: '5200.00', formula: '(5200 - 2900) / 5200 * 100' },
      contractedMrrMargin: { value: '35.56', denominatorLabel: 'Sözleşmeli MRR', denominatorValue: '4500.00', formula: '(4500 - 2900) / 4500 * 100' },
      note: 'Tahakkuk marjı (44.23%, payda 5.200 TRY) ve sözleşmeli MRR marjı (35.56%, payda 4.500 TRY) farklı paydalar kullanır.',
    },
    breakEvenCustomers: { value: null, status: 'UNAVAILABLE', modeled: true },
    waterfall: [
      { key: 'grossRevenue', label: 'Brüt Gelir', amount: '5500.00', kind: 'TOTAL' },
      { key: 'refunds', label: 'İade', amount: '-300.00', kind: 'SUBTRACT' },
      { key: 'netRevenue', label: 'Net Gelir', amount: '5200.00', kind: 'SUBTOTAL' },
      { key: 'exp_5000', label: '5000 Cloud', amount: '-1200.00', kind: 'SUBTRACT' },
      { key: 'exp_5100', label: '5100 API', amount: '-900.00', kind: 'SUBTRACT' },
      { key: 'exp_5200', label: '5200 Pazarlama', amount: '-800.00', kind: 'SUBTRACT' },
      { key: 'netOperatingResult', label: 'Net Sonuç', amount: '2300.00', kind: 'TOTAL' },
    ],
  },
  financialReconciliation: {
    grossMinusRefundsEqualsNet: true,
    grossMinusRefundsVariance: '0.00',
    revenueMinusExpensesEqualsOperatingResult: true,
    cashIdentityHolds: true,
    cashIdentityVariance: '0.00',
    founderFundingExcludedFromRevenue: true,
    tenantGmvExcludedFromRevenue: true,
    linkedMeterEventsExcluded: 1,
  },
  cashFlow: {
    openingBalance: '11500.00',
    cashReceived: '9800.00',
    cashPaid: '2900.00',
    netCashFlow: '6900.00',
    closingBalance: '18400.00',
    refunds: '300.00',
    founderFinancing: '5000.00',
    receivables: { total: '1500.00', buckets: [{ bucket: 'current', count: 1, amount: '1500.00' }, { bucket: '1-30d', count: 0, amount: '0.00' }, { bucket: '31-60d', count: 0, amount: '0.00' }, { bucket: '61-90d', count: 0, amount: '0.00' }, { bucket: '90+d', count: 0, amount: '0.00' }] },
    payables: { total: '500.00', buckets: [{ bucket: 'current', count: 1, amount: '500.00' }, { bucket: '1-30d', count: 0, amount: '0.00' }, { bucket: '31-60d', count: 0, amount: '0.00' }, { bucket: '61-90d', count: 0, amount: '0.00' }, { bucket: '90+d', count: 0, amount: '0.00' }] },
  },
  unitEconomics: {
    netOperatingResult: '2300.00',
    costPerActiveOrg: '483.33',
    costPerActiveMember: '223.08',
    grossMarginPct: { value: '53.33', status: 'COMPUTED' },
    operatingMarginPct: { value: '35.56', status: 'COMPUTED' },
    netBurnRate: { value: '0.00', status: 'COMPUTED' },
    runwayMonths: { value: null, status: 'UNAVAILABLE' },
  },
  segments: {
    carrierOrgs: 4,
    shipperOrgs: 2,
    forwarderOrgs: 2,
    multiActivityOrgs: 2,
    unclassifiedOrgs: 0,
    overlapNote: 'Örtüşen alt küme açıklaması.',
    activeFleetManagers: 5,
    activeDriverAccounts: 7,
    activeDriverProfiles: 9,
    accountantAccounts: 1,
    viewerAccounts: 1,
    table: [{ segment: 'CARRIER', label: 'Taşıyıcı (CARRIER)', orgCount: 4, activeUsersNote: '5 filo yöneticisi', revenue: '3000.00', mrr: '3000.00' }],
  },
  monthlyTrends: buildFixtureMonths(),
  dataQuality: {
    lastUpdatedAt: '2026-12-26T12:00:00.000Z',
    missingFinancialRecords: false,
    unknownServiceCostEvents: 1,
    unallocatedRevenue: '700.00',
    unreconciledSupplierBills: 0,
    missingMembershipHistoryCoverage: false,
    currencyConversionLimitations: 'Diğer para birimleri tespit edildi (EUR).',
    paymentProviderLimitation: 'Canlı ödeme sağlayıcısı kayıtlı değildir.',
    fxRatesCount: 0,
  },
  methodology: [{ metric: 'Aktif Tekil Üye', formula: 'COUNT(DISTINCT userId)' }],
  pagination: { page: 1, pageSize: 20, supplierBillsTotal: 2, subscriptionsTotal: 1 },
});

test('ADMIN-08 Unified Console redirects /admin/analytics, renders 10 sidebar modules + 7 analytics tabs, reconciles margins, and passes 4-viewport responsive & mobile drawer audit', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const dims1440 = await page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));
  expect(dims1440).toEqual({ w: 1440, h: 900 });

  await page.route('**/api/v1/organizations*', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [{ id: 'org-1', name: 'Fixture Org' }], organizations: [{ id: 'org-1', name: 'Fixture Org' }] }) }),
  );
  await page.route('**/api/v1/admin/founder-analytics*', (route) => {
    const url = new URL(route.request().url());
    const ccy = url.searchParams.get('currency') ?? 'TRY';
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(buildMockPayload(ccy)) });
  });

  // Verify legacy deep-link redirect preserves query string and lands inside unified /admin shell
  await page.goto('/admin/analytics?period=last_12m');
  await page.waitForURL(/\/admin\?.*section=analytics/);
  await expect(page.getByRole('heading', { name: 'Founder Analytics' })).toBeVisible();
  await expect(page.locator('#admin-unified-sidebar .admin-nav-item')).toHaveCount(10);
  await expect(page.locator('.fa-kpi-card')).toHaveCount(12);
  await expect(page.locator('[role="tab"]')).toHaveCount(7);
  await expect(page.getByText('12 nokta')).toBeVisible();
  await page.screenshot({ path: 'docs/screenshots/admin-08/unified-analytics-1440x900.png', fullPage: true });

  // Verify no horizontal overflow on 1440
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // Switch tabs & verify margin reconciliation + financial invariants
  await page.getByRole('tab', { name: /Üyelik & Müşteriler/i }).click();
  await expect(page.getByText('Kurum Segment Toplam Kontrolü')).toBeVisible();
  await page.getByRole('tab', { name: /Nakit Akışı/i }).click();
  await expect(page.getByText(/Marj Payda Açıklaması/i)).toBeVisible();
  await expect(page.getByText('44.23%', { exact: true })).toBeVisible();
  await expect(page.getByText('35.56%', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: /Veri Kalitesi & Metodoloji/i }).click();
  await expect(page.getByText('Bağımsız Muhasebe Mutabakatı vs Formül Özdeşlikleri (Prisma.Decimal)')).toBeVisible();
  await page.getByRole('tab', { name: /Genel Bakış/i }).click();

  // Currency filter sync
  const reqPromise = page.waitForRequest((r) => r.url().includes('/api/v1/admin/founder-analytics') && r.url().includes('currency=EUR'));
  await page.getByLabel('Para birimi').selectOption('EUR');
  await reqPromise;
  await expect(page.locator('.fa-kpi-value').filter({ hasText: '€' }).first()).toBeVisible();

  // 1920x1080
  await page.setViewportSize({ width: 1920, height: 1080 });
  expect(await page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }))).toEqual({ w: 1920, h: 1080 });
  await page.screenshot({ path: 'docs/screenshots/admin-08/unified-analytics-1920x1080.png', fullPage: false });

  // 768x1024 Tablet + drawer check
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.waitForTimeout(260);
  expect(await page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }))).toEqual({ w: 768, h: 1024 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: 'docs/screenshots/admin-08/unified-analytics-768x1024.png', fullPage: false });

  // 390x844 Mobile + drawer navigation accessibility check!
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(260);
  expect(await page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }))).toEqual({ w: 390, h: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const toggleBtn = page.getByRole('button', { name: /Menü/i });
  await expect(toggleBtn).toBeVisible();
  await toggleBtn.click();
  await expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');
  await page.waitForTimeout(260);
  await page.screenshot({ path: 'docs/screenshots/admin-08/mobile-drawer-390x844.png', fullPage: false });
  await page.keyboard.press('Escape');
  await expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
  await page.waitForTimeout(260);
  await page.screenshot({ path: 'docs/screenshots/admin-08/unified-analytics-390x844.png', fullPage: false });

  // Also capture unified operational demo console view
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/admin?demo=1');
  await expect(page.getByText('İzole örneklem')).toBeVisible();
  await expect(page.locator('#admin-unified-sidebar .admin-nav-item')).toHaveCount(10);
  await page.screenshot({ path: 'docs/screenshots/admin-08/unified-overview-demo-1440x900.png', fullPage: false });
});

test('ADMIN-08 Founder Analytics shows honest NO_DATA state for empty local database', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route('**/api/v1/organizations*', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [{ id: 'org-1', name: 'Empty Local Org' }], organizations: [{ id: 'org-1', name: 'Empty Local Org' }] }) }),
  );
  const emptyPayload = {
    ...buildMockPayload('TRY'),
    dataStatus: 'NO_DATA',
    environment: { databaseName: 'freightos', runtimeEnv: 'development', liveProductionGate: false, isEmptyLocalDb: true, datasetClassification: 'EMPTY_LOCAL_DB' },
    coverage: { journalEntriesCount: 0, revenueLinesCount: 0, expenseLinesCount: 0, billingTermsCount: 0, serviceMeterEventsCount: 0, supplierBillsCount: 0, invoicesCount: 0, membershipHistoryEventsCount: 0, otherCurrenciesPresent: [], otherCurrenciesBreakdown: [], fxRatesSeen: [] },
    kpis: buildMockPayload('TRY').kpis.map((k) => ({ ...k, current: null, previous: null, deltaPct: null, status: 'NO_DATA', source: k.key === 'activePaidOrgs' ? 'BillingEntry (0 ücretsiz)' : k.source, sparkline: [] })),
    monthlyTrends: buildFixtureMonths().map((m) => ({ ...m, revenue: '0.00', expenses: '0.00', netOperatingResult: '0.00', cashInflow: '0.00', cashOutflow: '0.00', netCashFlow: '0.00', closingCashBalance: '0.00', newRegistrations: 0, newVerifiedMembers: 0, mau: 0, newOrgs: 0 })),
  };
  await page.route('**/api/v1/admin/founder-analytics*', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(emptyPayload) }),
  );
  await page.goto('/admin?section=analytics');
  await expect(page.getByText(/NO_DATA — İzole Veritabanı Boş/i)).toBeVisible();
  await page.screenshot({ path: 'docs/screenshots/admin-08/unified-nodata-1440x900.png', fullPage: false });
});

test('Founder Analytics fails closed on 403 unauthorized response', async ({ page }) => {
  await page.route('**/api/v1/organizations*', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [{ id: 'org-1', name: 'Test Org' }], organizations: [{ id: 'org-1', name: 'Test Org' }] }) }),
  );
  await page.route('**/api/v1/admin/founder-analytics*', (route) =>
    route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ code: 'FINANCE_READ_REQUIRED' }) }),
  );
  await page.goto('/admin?section=analytics');
  await expect(page.getByRole('heading', { name: /Yetkisiz Erişim \(403\)/ })).toBeVisible();
});

test('ADMIN-08-FIX filter changes show loading state, block stale data, pass exact params, and clear on network failure', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route('**/api/v1/organizations*', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [{ id: 'org-1', name: 'Fixture Org' }], organizations: [{ id: 'org-1', name: 'Fixture Org' }] }) }),
  );

  let failNext = false;
  let releaseDelayed: (() => void) | null = null;
  const requestedUrls: string[] = [];

  await page.route('**/api/v1/admin/founder-analytics*', async (route) => {
    const reqUrl = route.request().url();
    requestedUrls.push(reqUrl);
    if (failNext) {
      await route.abort('failed');
      return;
    }
    const url = new URL(reqUrl);
    const ccy = url.searchParams.get('currency') ?? 'TRY';
    const seg = url.searchParams.get('segment') ?? 'ALL';
    if (seg === 'CARRIER') {
      await new Promise<void>((resolve) => {
        releaseDelayed = resolve;
      });
    }
    const payload = buildMockPayload(ccy);
    if (seg === 'CARRIER') {
      payload.kpis = payload.kpis.map((k) =>
        k.key === 'monthlyRecognizedRevenue' ? { ...k, current: '3000.00' } : k,
      );
      payload.monthlyTrends[11].revenue = '3000.00';
      payload.monthlyTrends[11].netOperatingResult = '100.00';
      payload.revenue.unallocatedPlatformRevenueExcludedBySegment = '700.00';
      payload.expenses.unallocatedPlatformExpensesExcludedBySegment = '400.00';
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) });
  });

  await page.goto('/admin?section=analytics');
  await expect(page.getByText('₺5.200,00').first()).toBeVisible();

  const csv = page.locator('.fa-header-actions').getByRole('button', { name: 'CSV', exact: true });
  await expect(csv).toBeEnabled();
  // Trigger segment=CARRIER and hold response to verify stale TRY/ALL data is hidden during load
  await page.getByLabel('Segment').selectOption('CARRIER');
  await expect(page.getByText(/Filtreler uygulanıyor:/i)).toBeVisible();
  await expect(csv).toBeDisabled();
  await expect(page.getByText('₺5.200,00')).toHaveCount(0);
  expect(requestedUrls.some((u) => u.includes('segment=CARRIER'))).toBe(true);

  // Release delayed response and confirm updated segment value renders
  if (releaseDelayed) (releaseDelayed as () => void)();
  await expect(page.getByText('₺3.000,00').first()).toBeVisible();

  const pendingDownload = page.waitForEvent('download');
  await csv.click();
  const file = await pendingDownload;
  expect(file.suggestedFilename()).toContain('TRY-2026-01-01_2026-12-26');
  const chunks: Buffer[] = [];
  for await (const chunk of await file.createReadStream()) chunks.push(chunk);
  const output = Buffer.concat(chunks).toString('utf8');
  expect(output).toContain('"2026-12","TRY","3000.00","2900.00","100.00"');
  expect(output).not.toContain('"2026-12","TRY","5200.00"');

  // Trigger revenue & expense category filters and verify exact query params
  await page.getByLabel('Gelir tipi').selectOption('SAAS');
  await page.getByLabel('Gider hesabı').selectOption('5000');
  await page.waitForTimeout(100);
  expect(requestedUrls.some((u) => u.includes('revenueCategory=SAAS'))).toBe(true);
  expect(requestedUrls.some((u) => u.includes('expenseCategory=5000'))).toBe(true);

  // Trigger network failure and confirm stale data is cleared & error banner appears
  failNext = true;
  await page.getByLabel('Para birimi').selectOption('EUR');
  await expect(page.locator('.fa-banner.error')).toContainText(/Eski veriler temizlendi/i);
  await expect(page.getByText('₺3.000,00')).toHaveCount(0);
});

test('ADMIN-08-FIX2 custom period without both dates hides stale data and shows waiting state', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route('**/api/v1/organizations*', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [{ id: 'org-1', name: 'Fixture Org' }], organizations: [{ id: 'org-1', name: 'Fixture Org' }] }) }),
  );
  let fetchCount = 0;
  await page.route('**/api/v1/admin/founder-analytics*', (route) => {
    fetchCount += 1;
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(buildMockPayload('TRY')) });
  });

  await page.goto('/admin?section=analytics');
  await expect(page.getByText('₺5.200,00').first()).toBeVisible();
  const countBefore = fetchCount;

  const csv = page.locator('.fa-header-actions').getByRole('button', { name: 'CSV', exact: true });
  await expect(csv).toBeEnabled();
  // Switch to custom without filling dates -> MUST hide previous data and show waiting banner
  await page.getByLabel('Dönem').selectOption('custom');
  await expect(page.getByText(/Özel tarih aralığı bekleniyor:/i)).toBeVisible();
  await expect(csv).toBeDisabled();
  await expect(page.getByText('₺5.200,00')).toHaveCount(0);
  expect(fetchCount).toBe(countBefore);

  // Fill inverted dates -> MUST show invalid range alert and NOT fetch
  await page.getByLabel('Başlangıç tarihi').fill('2026-12-20');
  await page.getByLabel('Bitiş tarihi').fill('2026-12-01');
  await expect(page.locator('.fa-banner.error')).toContainText(/Geçersiz tarih aralığı/i);
  await expect(csv).toBeDisabled();
  await expect(page.getByText('₺5.200,00')).toHaveCount(0);
  expect(fetchCount).toBe(countBefore);
});

test('admin CSV stays blocked while a previously viewed segment is reloading', async ({ page }) => {
  const orgs = [{ id: 'org-1', name: 'Fixture Org' }];
  await page.route('**/api/v1/organizations*', route => route.fulfill({ json: { items: orgs, organizations: orgs } }));
  let hold = false;
  let release!: () => void;
  const barrier = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/v1/admin/founder-analytics*', async route => {
    if (hold) await barrier;
    await route.fulfill({ json: buildMockPayload() });
  });
  await page.goto('/admin?section=analytics');
  const csv = page.locator('.fa-header-actions').getByRole('button', { name: 'CSV', exact: true });
  await expect(csv).toBeEnabled();
  hold = true;
  try {
    for (const segment of ['CARRIER', 'ALL']) {
      const pending = page.waitForRequest(req => req.url().includes('/admin/founder-analytics?')
        && new URL(req.url()).searchParams.get('segment') === segment);
      await page.getByLabel('Segment').selectOption(segment);
      await pending;
      await expect(csv).toBeDisabled();
    }
  } finally {
    release();
  }
  await expect(csv).toBeEnabled();
});
