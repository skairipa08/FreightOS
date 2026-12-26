import { test, expect } from '@playwright/test';

const mockPayload = {
  schemaVersion: 'founder-analytics-v1',
  asOf: '2026-12-26T02:30:00.000Z',
  dataStatus: 'PARTIAL',
  currency: 'TRY',
  comparisonBasis: {
    period: 'last_12m',
    dateFrom: '2026-01-01',
    dateTo: '2026-12-26',
    prevDateFrom: '2025-01-01',
    prevDateTo: '2025-12-31',
    isIncompleteCurrentMonth: true,
    explanation: 'Son 12 aylık pencere, önceki 12 aylık pencere ile karşılaştırılır.',
  },
  coverage: {
    journalEntriesCount: 6, revenueLinesCount: 3, expenseLinesCount: 2, billingTermsCount: 2,
    serviceMeterEventsCount: 3, supplierBillsCount: 1, invoicesCount: 2, membershipHistoryEventsCount: 5,
    otherCurrenciesPresent: ['EUR'], fxRatesSeen: [],
  },
  kpis: [
    { key: 'totalActiveMembers', label: 'Aktif Tekil Üye', current: '14', previous: '10', deltaAbs: 4, deltaPct: '40.00', unit: 'users', currency: null, status: 'COMPUTED', source: 'User' },
    { key: 'activeCompanies', label: 'Aktif Kurum', current: '6', previous: '4', deltaAbs: 2, deltaPct: '50.00', unit: 'orgs', currency: null, status: 'COMPUTED', source: 'Org' },
    { key: 'fleetManagers', label: 'Filo Yöneticileri', current: '5', previous: null, deltaAbs: null, deltaPct: null, unit: 'users', currency: null, status: 'COMPUTED', source: 'Role' },
    { key: 'driverAccounts', label: 'Aktif Sürücü Hesabı', current: '7', previous: null, deltaAbs: null, deltaPct: null, unit: 'users', currency: null, status: 'COMPUTED', source: 'Role' },
    { key: 'mau', label: 'Aylık Aktif (MAU)', current: '11', previous: '8', deltaAbs: 3, deltaPct: '37.50', unit: 'users', currency: null, status: 'COMPUTED', source: 'AuditLog' },
    { key: 'activePaidOrgs', label: 'Ücretli Kurum', current: '2', previous: null, deltaAbs: null, deltaPct: null, unit: 'orgs', currency: null, status: 'COMPUTED', source: 'BillingEntry' },
    { key: 'mrr', label: 'Sözleşmeli MRR', current: '4500.00', previous: null, deltaAbs: null, deltaPct: null, unit: 'TRY', currency: 'TRY', status: 'COMPUTED', source: 'BillingEntry' },
    { key: 'monthlyRecognizedRevenue', label: 'Tahakkuk Eden Gelir', current: '5200.00', previous: '3100.00', deltaAbs: '2100.00', deltaPct: '67.74', unit: 'TRY', currency: 'TRY', status: 'COMPUTED', source: 'Ledger' },
    { key: 'monthlyCashReceived', label: 'Nakit Tahsilat', current: '9800.00', previous: '4200.00', deltaAbs: '5600.00', deltaPct: '133.33', unit: 'TRY', currency: 'TRY', status: 'COMPUTED', source: '1000' },
    { key: 'monthlyExpenses', label: 'Kayıtlı Giderler', current: '2900.00', previous: '2100.00', deltaAbs: '800.00', deltaPct: '38.10', unit: 'TRY', currency: 'TRY', status: 'COMPUTED', source: '5000-5400' },
    { key: 'netOperatingResult', label: 'Net Faaliyet Sonucu', current: '2300.00', previous: '1000.00', deltaAbs: '1300.00', deltaPct: '130.00', unit: 'TRY', currency: 'TRY', status: 'COMPUTED', source: 'Derived' },
    { key: 'closingCashBalance', label: 'Kapanış Nakit', current: '18400.00', previous: '11500.00', deltaAbs: '6900.00', deltaPct: '60.00', unit: 'TRY', currency: 'TRY', status: 'COMPUTED', source: '1000' },
  ],
  membership: {
    totalRegisteredUsers: 18, activeVerifiedUsers: 16, activeUniqueMembers: 14, disabledAccounts: 1, unverifiedAccounts: 1,
    uniqueActiveOrganizations: 6, totalMembershipAssignments: 17, internalAdminUsersExcluded: 1,
    roleDistribution: [
      { role: 'OWNER', uniqueUsers: 4, assignments: 5 },
      { role: 'DISPATCHER', uniqueUsers: 3, assignments: 3 },
      { role: 'DRIVER', uniqueUsers: 7, assignments: 7 },
    ],
  },
  growth: {
    newRegistrationsInPeriod: 12, prevRegistrationsInPeriod: 6, newOrgsInPeriod: 4, prevOrgsInPeriod: 2,
    mau: 11, wau: 7, mauPrevious: 8, historyAvailableFrom: '2026-12-26T00:00:00.000Z', historyStatus: 'COMPUTED',
    membershipHistoryEvents: { total: 5, joined: 3, roleChanged: 1, left: 1, baselineSnapshot: 0 },
  },
  subscriptions: {
    activePaidOrgs: 2, freeOrgs: 3, activeSoloPrograms: 2, activePilotPrograms: 1, activeTrialPrograms: 0,
    contractedMrr: { value: '4500.00', status: 'COMPUTED' }, arr: { value: '54000.00', status: 'COMPUTED' },
    recognizedRevenue: { value: '5200.00', status: 'COMPUTED' }, cashCollected: { value: '9800.00', status: 'COMPUTED' },
    forecastRevenue: { value: null, status: 'UNAVAILABLE' },
    mrrBySegment: [{ segment: 'CARRIER', mrr: '3000.00', arr: '36000.00' }, { segment: 'SHIPPER', mrr: '1500.00', arr: '18000.00' }],
    newPayingCustomers: 1, expiredSubscriptions: 0, cancelledSubscriptions: 0,
    conversionRate: { value: '40.00', status: 'COMPUTED' }, churn: { value: null, status: 'UNAVAILABLE' },
    arpa: { value: '2250.00', status: 'COMPUTED' }, arpu: { value: null, status: 'UNAVAILABLE' },
    paymentProviderStatus: 'UNCONFIGURED_NO_LIVE_COLLECTOR', catalogPolicyNote: 'Politika',
    rows: [{ organizationRef: 'org-11112222', segment: 'CARRIER', lane: 'carrier', program: 'contract', status: 'PAID_ACTIVE', currency: 'TRY', interval: 'ANNUAL', monthlyEquivalent: '3000.00', endsAt: '2027-12-01T00:00:00Z' }],
    totalRows: 1,
  },
  revenue: {
    operatingRevenueTotal: '5200.00', saasRevenue: '4500.00', usageRevenue: '700.00', otherRevenue: '0.00',
    refundsTotal: '0.00', deferredLiabilityBalance: '12000.00', deferredScheduledTotal: '12000.00', deferredRecognizedTotal: '1000.00',
    attributionCoveragePct: '86.54', unallocatedRevenue: '700.00',
    byAccount: [{ code: '4000', name: 'SaaS Abonelik Geliri', amount: '4500.00' }, { code: '4100', name: 'Hizmet / Kullanım Geliri', amount: '700.00' }],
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
    byAccount: [
      { code: '5000', name: 'Altyapı ve Cloud', amount: '1200.00' },
      { code: '5100', name: 'Harita / API', amount: '900.00' },
      { code: '5200', name: 'Pazarlama', amount: '800.00' },
    ],
    serviceMeterCosts: [
      { basis: 'MEASURED', eventCount: 2, unknownCostCount: 0, linkedToBillCount: 1, unlinkedCostMajor: '120.00', totalCostMajor: '620.00' },
      { basis: 'UNKNOWN', eventCount: 1, unknownCostCount: 1, linkedToBillCount: 0, unlinkedCostMajor: null, totalCostMajor: null },
    ],
    serviceMeterByCategory: [],
    linkedMeterEventsExcludedFromCombinedTotal: 1,
    supplierBills: {
      totalBills: 1, unreconciledCount: 0, billedTotal: '500.00', matchedTotal: '500.00', varianceTotal: '0.00',
      rows: [{ id: 'b1', reference: 'BILL-01', provider: 'MapsCo', category: 'maps', period: '2026-12', currency: 'TRY', status: 'RECONCILED', billDate: '2026-12-01', billedAmount: '500.00', matchedAmount: '500.00', varianceAmount: '0.00' }],
    },
    allocations: [],
  },
  cashFlow: {
    openingBalance: '11500.00', cashReceived: '9800.00', cashPaid: '2900.00', netCashFlow: '6900.00', closingBalance: '18400.00',
    refunds: '0.00', founderFinancing: '5000.00',
    receivables: { total: '1500.00', buckets: [{ bucket: 'current', count: 1, amount: '1500.00' }, { bucket: '1-30d', count: 0, amount: '0.00' }, { bucket: '31-60d', count: 0, amount: '0.00' }, { bucket: '61-90d', count: 0, amount: '0.00' }, { bucket: '90+d', count: 0, amount: '0.00' }] },
    payables: { total: '500.00', buckets: [{ bucket: 'current', count: 1, amount: '500.00' }, { bucket: '1-30d', count: 0, amount: '0.00' }, { bucket: '31-60d', count: 0, amount: '0.00' }, { bucket: '61-90d', count: 0, amount: '0.00' }, { bucket: '90+d', count: 0, amount: '0.00' }] },
  },
  unitEconomics: {
    netOperatingResult: '2300.00', costPerActiveOrg: '483.33', costPerActiveMember: '207.14',
    grossMarginPct: { value: '53.33', status: 'COMPUTED' }, operatingMarginPct: { value: '35.56', status: 'COMPUTED' },
    netBurnRate: { value: '0.00', status: 'COMPUTED' }, runwayMonths: { value: null, status: 'UNAVAILABLE' },
  },
  segments: {
    carrierOrgs: 4, shipperOrgs: 2, forwarderOrgs: 2, multiActivityOrgs: 2, unclassifiedOrgs: 0,
    overlapNote: 'Örtüşen alt küme açıklaması.',
    activeFleetManagers: 5, activeDriverAccounts: 7, activeDriverProfiles: 9, accountantAccounts: 1, viewerAccounts: 1,
    table: [{ segment: 'CARRIER', label: 'Taşıyıcı (CARRIER)', orgCount: 4, activeUsersNote: '5 filo yöneticisi', revenue: '3000.00', mrr: '3000.00' }],
  },
  monthlyTrends: [
    { period: '2026-10', revenue: '2200.00', expenses: '1900.00', netOperatingResult: '300.00', cashInflow: '3000.00', cashOutflow: '1900.00', netCashFlow: '1100.00', newRegistrations: 3, newVerifiedMembers: 2, mau: 6, newOrgs: 1, newCarrierOrgs: 1, newShipperOrgs: 0, newForwarderOrgs: 0 },
    { period: '2026-11', revenue: '3100.00', expenses: '2100.00', netOperatingResult: '1000.00', cashInflow: '4200.00', cashOutflow: '2100.00', netCashFlow: '2100.00', newRegistrations: 4, newVerifiedMembers: 3, mau: 8, newOrgs: 1, newCarrierOrgs: 1, newShipperOrgs: 0, newForwarderOrgs: 1 },
    { period: '2026-12', revenue: '5200.00', expenses: '2900.00', netOperatingResult: '2300.00', cashInflow: '9800.00', cashOutflow: '2900.00', netCashFlow: '6900.00', newRegistrations: 5, newVerifiedMembers: 4, mau: 11, newOrgs: 2, newCarrierOrgs: 1, newShipperOrgs: 1, newForwarderOrgs: 1 },
  ],
  dataQuality: {
    lastUpdatedAt: '2026-12-26T02:30:00.000Z', missingFinancialRecords: false, unknownServiceCostEvents: 1,
    unallocatedRevenue: '700.00', unreconciledSupplierBills: 0, missingMembershipHistoryCoverage: false,
    currencyConversionLimitations: 'Diğer para birimleri tespit edildi (EUR).',
    paymentProviderLimitation: 'Canlı ödeme sağlayıcısı kayıtlı değildir.', fxRatesCount: 0,
  },
  methodology: [{ metric: 'Aktif Tekil Üye', formula: 'COUNT(DISTINCT userId)' }],
  pagination: { page: 1, pageSize: 20, supplierBillsTotal: 1, subscriptionsTotal: 1 },
};

test('Founder Analytics renders KPIs, 12 charts, filters, unauthorized state, and captures screenshots', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route('**/api/v1/organizations', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ organizations: [{ id: 'org-1', name: 'Test Org' }] }) }),
  );
  await page.route('**/api/v1/admin/founder-analytics*', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockPayload) }),
  );

  await page.goto('/admin/analytics');
  await expect(page.getByRole('heading', { name: 'FreightOS | Founder Analytics' })).toBeVisible();
  await expect(page.getByText('1. Gelir vs Gider ve Net Faaliyet Sonucu')).toBeVisible();
  await expect(page.getByText('12. Alacak & Borç Yaşlandırma')).toBeVisible();
  await expect(page.locator('.fa-kpi-card')).toHaveCount(12);
  await expect(page.locator('.fa-chart-card')).toHaveCount(12);

  await page.screenshot({ path: 'docs/screenshots/admin-06/analytics-desktop.png', fullPage: true });

  // Filter change triggers new request
  const reqPromise = page.waitForRequest((r) => r.url().includes('/api/v1/admin/founder-analytics') && r.url().includes('currency=EUR'));
  await page.getByLabel('Para birimi').selectOption('EUR');
  await reqPromise;

  // Mobile layout screenshot
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'docs/screenshots/admin-06/analytics-mobile.png', fullPage: false });
});

test('Founder Analytics fails closed on 403 unauthorized response', async ({ page }) => {
  await page.route('**/api/v1/organizations', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ organizations: [{ id: 'org-1', name: 'Test Org' }] }) }),
  );
  await page.route('**/api/v1/admin/founder-analytics*', (route) =>
    route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ code: 'FINANCE_READ_REQUIRED' }) }),
  );
  await page.goto('/admin/analytics');
  await expect(page.getByRole('heading', { name: /Yetkisiz Erişim \(403\)/ })).toBeVisible();
});
