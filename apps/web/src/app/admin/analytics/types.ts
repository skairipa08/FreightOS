export type DataStatus = 'COMPUTED' | 'PARTIAL' | 'UNAVAILABLE' | 'NO_DATA' | 'STALE';

export interface KpiItem {
  key: string;
  label: string;
  current: string | null;
  previous: string | null;
  deltaAbs: string | number | null;
  deltaPct: string | null;
  deltaReason?: string;
  goodDirection?: 'up' | 'down' | 'neutral';
  period?: string;
  comparisonPeriod?: string | null;
  completeness?: string;
  unit: string;
  currency: string | null;
  status: string;
  source: string;
  sparkline?: number[];
}

export interface MonthlyTrendPoint {
  period: string;
  revenue: string;
  expenses: string;
  netOperatingResult: string;
  cashInflow: string;
  cashOutflow: string;
  netCashFlow: string;
  closingCashBalance?: string;
  newRegistrations: number;
  newVerifiedMembers: number;
  mau: number;
  newActiveUsers?: number;
  returningActiveUsers?: number;
  newOrgs: number;
  newCarrierOrgs: number;
  newShipperOrgs: number;
  newForwarderOrgs: number;
  newDriverProfiles?: number;
  membershipJoined?: number | null;
  membershipLeft?: number | null;
  membershipRoleChanged?: number | null;
  membershipNetChange?: number | null;
  beforeHistoryCoverage?: boolean;
}

export interface CohortRow {
  cohortMonth: string;
  cohortSize: number;
  months: Array<{ offset: number; retained: number | null; pct: string | null }>;
}

export interface WaterfallStep {
  key: string;
  label: string;
  amount: string;
  kind: 'TOTAL' | 'SUBTOTAL' | 'SUBTRACT';
}

export interface FounderAnalyticsPayload {
  schemaVersion: string;
  asOf: string;
  dataStatus: DataStatus;
  environment?: {
    databaseName: string;
    runtimeEnv: string;
    liveProductionGate: boolean;
    isEmptyLocalDb: boolean;
    datasetClassification: string;
  };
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
    otherCurrenciesBreakdown?: Array<{
      currency: string;
      journalCount: number;
      revenue: string;
      expenses: string;
    }>;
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
    totalOrganizations?: number;
    orgsWithoutActiveMembers?: number;
    totalMembershipAssignments: number;
    usersWithMultipleRoles?: number;
    distinctDispatchers?: number;
    internalAdminUsersExcluded: number;
    roleDistribution: Array<{ role: string; uniqueUsers: number; assignments: number }>;
    reconciliation?: {
      exclusiveOrgSum: number;
      totalOrganizations: number;
      carrierOnlyOrgs: number;
      shipperOnlyOrgs: number;
      forwarderOnlyOrgs: number;
      multiActivityOrgs: number;
      unclassifiedOrgs: number;
      carrierOwners: number;
      carrierAdmins: number;
      carrierDispatchers: number;
      fleetManagersUnion: number;
      nonCarrierManagers: number;
      usersWithMultipleRoles: number;
      note: string;
    };
    definitions?: Array<{ term: string; definition: string }>;
    cohortRetention?: CohortRow[];
  };
  growth: {
    newRegistrationsInPeriod: number;
    prevRegistrationsInPeriod: number;
    registrationsDelta?: { deltaAbs: number | null; deltaPct: string | null };
    newOrgsInPeriod: number;
    prevOrgsInPeriod: number;
    orgsDelta?: { deltaAbs: number | null; deltaPct: string | null };
    mau: number;
    wau: number;
    mauPrevious: number;
    historyAvailableFrom: string | null;
    historyStatus: string;
    joinedInPeriod?: number | null;
    leftInPeriod?: number | null;
    netMembershipGrowthInPeriod?: number | null;
    membershipHistoryEvents: { total: number; joined: number; roleChanged: number; left: number; baselineSnapshot: number };
  };
  subscriptions: {
    activePaidOrgs: number;
    activePaidOrgsInCurrency?: number;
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
    grossRevenueTotal?: string | null;
    operatingRevenueTotal: string | null;
    prevOperatingRevenueTotal?: string | null;
    ytdRevenueTotal?: string | null;
    revenueDelta?: { deltaAbs: string | null; deltaPct: string | null };
    saasRevenue: string | null;
    usageRevenue: string | null;
    otherRevenue: string | null;
    recurringRevenue?: string | null;
    nonRecurringRevenue?: string | null;
    refundsTotal: string;
    deferredLiabilityBalance: string;
    deferredScheduledTotal: string;
    deferredRecognizedTotal: string;
    attributionCoveragePct: string | null;
    unallocatedRevenue: string;
    unallocatedPlatformRevenueExcludedBySegment?: string;
    byAccount: Array<{ code: string; name: string; amount: string }>;
    bySource?: Array<{ source: string; label: string; amount: string | null; status: string; reason?: string; recurring: boolean }>;
    byCustomer?: Array<{ organizationRef: string; segment: string; recurring: string; nonRecurring: string; total: string }>;
    bySegment: Array<{ segment: string; label: string; amount: string | null; status: string; reason?: string }>;
    byTaxBasis: Array<{ taxBasis: string; amount: string }>;
  };
  expenses: {
    bookedExpensesTotal: string | null;
    prevBookedExpensesTotal?: string | null;
    ytdExpensesTotal?: string | null;
    expenseDelta?: { deltaAbs: string | null; deltaPct: string | null };
    byAccount: Array<{ code: string; name: string; amount: string; costNature?: string }>;
    unallocatedPlatformExpensesExcludedBySegment?: string;
    supplierAndMeterSegmentScope?: string;
    byMonthByAccount?: Array<{ period: string; code: string; amount: string }>;
    bySupplier?: Array<{
      provider: string;
      category: string;
      billCount: number;
      billedAmount: string;
      matchedAmount: string;
      varianceAmount: string;
      otherCurrencyCount: number;
    }>;
    paidVsUnpaid?: {
      paidAmount: string;
      unpaidAmount: string;
      invoiceCount: number;
      status: string;
    };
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
  profitability?: {
    ytdRevenue: string | null;
    ytdExpenses: string | null;
    ytdNetOperatingResult: string | null;
    ytdCashInflow: string | null;
    ytdCashOutflow: string | null;
    ytdNetCashFlow: string | null;
    operatingMarginOnRecognizedRevenuePct: string | null;
    marginReconciliation?: {
      recognizedRevenueMargin: {
        value: string | null;
        denominatorLabel: string;
        denominatorValue: string | null;
        formula: string;
      };
      contractedMrrMargin: {
        value: string | null;
        denominatorLabel: string;
        denominatorValue: string | null;
        calculationScope?: 'COMPANY_WIDE' | 'SEGMENT_SCOPED';
        timeBasis?: string;
        periodMonths?: string;
        formula: string;
      };
      note: string;
    };
    breakEvenCustomers: { value: string | null; status: string; reason?: string; modeled?: boolean };
    waterfall: WaterfallStep[];
  };
  financialReconciliation?: {
    grossMinusRefundsEqualsNet: boolean;
    grossMinusRefundsVariance: string;
    revenueMinusExpensesEqualsOperatingResult: boolean;
    cashIdentityHolds: boolean;
    cashIdentityVariance: string;
    actualAccount1000LedgerBalance?: string;
    computedClosingCashBalance?: string;
    unpostedCashDateLinesCount?: number;
    formulaIdentities?: {
      revenueMinusExpensesEqualsOperatingResult: boolean;
      openingPlusInflowMinusOutflowEqualsComputedClosing: boolean;
    };
    independentReconciliations?: {
      cashBalanceVsAccount1000Ledger: {
        status: 'RECONCILED' | 'VARIANCE';
        computedClosing: string;
        actualLedgerBalance: string;
        variance: string;
        unpostedCashDateLinesCount: number;
      };
      grossMinusCategoryRefundsVsNet: {
        status: 'RECONCILED' | 'VARIANCE';
        grossRevenue: string;
        categoryRefunds: string;
        netRevenue: string;
        variance: string;
        note: string;
      };
    };
    founderFundingExcludedFromRevenue: boolean;
    tenantGmvExcludedFromRevenue: boolean;
    linkedMeterEventsExcluded: number;
  };
  cashFlow: {
    scope?: 'PLATFORM_WIDE';
    scopeNote?: string;
    openingBalance: string | null;
    cashReceived: string | null;
    cashPaid: string | null;
    netCashFlow: string | null;
    operatingCashInflow?: string | null;
    operatingCashOutflow?: string | null;
    operatingNetCashFlow?: string | null;
    financingCashInflow?: string | null;
    financingCashOutflow?: string | null;
    financingNetCashFlow?: string | null;
    prevNetCashFlow?: string | null;
    netCashDelta?: { deltaAbs: string | null; deltaPct: string | null };
    closingBalance: string | null;
    refunds: string;
    segmentScopedRevenueRefunds?: string;
    founderFinancing: string;
    receivables: { total: string; buckets: Array<{ bucket: string; count: number; amount: string }> };
    payables: { total: string; buckets: Array<{ bucket: string; count: number; amount: string }> };
  };
  unitEconomics: {
    calculationScope?: 'COMPANY_WIDE' | 'SEGMENT_SCOPED';
    timeBasis?: string;
    periodMonths?: string;
    operatingNetCashFlow?: string | null;
    financingNetCashFlowExcluded?: string | null;
    scopeNote?: string;
    netOperatingResult: string | null;
    costPerActiveOrg: string | null;
    costPerActiveMember: string | null;
    grossMarginPct: { value: string | null; status: string; timeBasis?: string; periodMonths?: string; calculationScope?: string };
    operatingMarginPct: { value: string | null; status: string; timeBasis?: string; periodMonths?: string; calculationScope?: string };
    netBurnRate: { value: string | null; status: string; timeBasis?: string; periodMonths?: string; calculationScope?: string };
    runwayMonths: { value: string | null; status: string; timeBasis?: string; periodMonths?: string; calculationScope?: string };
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
  monthlyTrends: MonthlyTrendPoint[];
  dataQuality: {
    lastUpdatedAt: string;
    missingFinancialRecords: boolean;
    unknownServiceCostEvents: number;
    unallocatedRevenue: string;
    unallocatedPlatformRevenueExcludedBySegment?: string;
    unreconciledSupplierBills: number;
    missingMembershipHistoryCoverage: boolean;
    currencyConversionLimitations: string | null;
    paymentProviderLimitation: string;
    fxRatesCount: number;
  };
  methodology: Array<{ metric: string; formula: string }>;
  pagination: { page: number; pageSize: number; supplierBillsTotal: number; subscriptionsTotal: number };
}
