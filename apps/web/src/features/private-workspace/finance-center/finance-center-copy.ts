import { useAccountLocale } from '@/features/accounts/i18n';

export type FinanceTab =
  | 'overview'
  | 'profitability'
  | 'vehiclesDrivers'
  | 'customersCarriers'
  | 'routesShipments'
  | 'expenses'
  | 'budgets'
  | 'invoices'
  | 'cashFlow'
  | 'valueLedger'
  | 'cpie'
  | 'profiles'
  | 'scenarios';

export function useFinanceCenterCopy() {
  const { locale } = useAccountLocale();
  const tr = (t: string, e: string, d: string) => (locale === 'tr' ? t : locale === 'de' ? d : e);

  const tabs: Record<FinanceTab, string> = {
    overview: tr('Genel Bakış', 'Overview', 'Übersicht'),
    profitability: tr('Kârlılık', 'Profitability', 'Rentabilität'),
    vehiclesDrivers: tr('Araçlar / Sürücüler', 'Vehicles / Drivers', 'Fahrzeuge / Fahrer'),
    customersCarriers: tr('Müşteriler / Taşıyıcılar', 'Customers / Carriers', 'Kunden / Frachtführer'),
    routesShipments: tr('Rotalar / Gönderiler', 'Routes / Shipments', 'Routen / Sendungen'),
    expenses: tr('Giderler & Sabit Maliyet', 'Expenses & Fixed Costs', 'Kosten & Fixkosten'),
    budgets: tr('Bütçeler', 'Budgets', 'Budgets'),
    invoices: tr('Faturalar & Mutabakat', 'Invoices & Reconciliation', 'Rechnungen & Abstimmung'),
    cashFlow: tr('Nakit Akışı', 'Cash Flow', 'Cashflow'),
    valueLedger: tr('FreightOS Tasarruf / ROI', 'FreightOS Savings / ROI', 'FreightOS Einsparung / ROI'),
    cpie: tr('CPIE Hesap', 'CPIE Calculator', 'CPIE-Rechner'),
    profiles: tr('Maliyet Profilleri', 'Cost Profiles', 'Kostenprofile'),
    scenarios: tr('Senaryolar', 'Scenarios', 'Szenarien'),
  };

  const labels = {
    title: tr('Finans İstihbarat Merkezi', 'Finance Intelligence Center', 'Finanz-Intelligenzzentrum'),
    subtitle: tr(
      'Filo kârlılığı, gönderici harcamaları, nakit akışı ve doğrulanmış FreightOS tasarruf defteri.',
      'Fleet profitability, shipper spending, cash flow, and verified FreightOS value ledger.',
      'Flottenrentabilität, Verladerkosten, Cashflow und verifiziertes FreightOS-Wertbuch.',
    ),
    fleetMode: tr('Filo Finansı', 'Fleet Finance', 'Flottenfinanzen'),
    shipperMode: tr('Gönderici Finansı', 'Shipper Finance', 'Verladerfinanzen'),
    from: tr('Başlangıç', 'From', 'Von'),
    to: tr('Bitiş', 'To', 'Bis'),
    currency: tr('Para Birimi', 'Currency', 'Währung'),
    taxBasis: tr('Vergi Bazı', 'Tax Basis', 'Steuerbasis'),
    period: tr('Dönem', 'Period', 'Zeitraum'),
    refresh: tr('Yenile', 'Refresh', 'Aktualisieren'),
    exportXlsx: tr('Excel İndir', 'Export Excel', 'Excel exportieren'),
    exportPdf: tr('PDF İndir', 'Export PDF', 'PDF exportieren'),
    loading: tr('Finansal veriler yükleniyor…', 'Loading financial data…', 'Finanzdaten werden geladen…'),
    unavailable: tr('Veri yok', 'Unavailable', 'Nicht verfügbar'),
    partialData: tr('Kısmi veri', 'Partial data', 'Teildaten'),
    fullCoverage: tr('Tam kapsam', 'Full coverage', 'Volle Abdeckung'),
    missingData: tr('Eksik veri', 'Missing data', 'Fehlende Daten'),
    readOnlyAccountant: tr(
      'Muhasebeci salt okuma ve dışa aktarma yetkisi aktif. Kayıt oluşturma, revizyon ve onay işlemleri kapalıdır.',
      'Accountant read-only and export access is active. Creating, revising, and approving records are disabled.',
      'Lese- und Exportzugriff für Buchhaltung aktiv. Erstellen, Ändern und Freigeben sind deaktiviert.',
    ),
    cashDisclaimer: tr(
      'Nakit akışı yalnızca gerçekleşen tahsilat ve ödemeleri gösterir; tahakkuk eden gelir veya faaliyet kârı değildir.',
      'Cash flow reflects actual cash collected and paid; it is not accrued revenue or operating profit.',
      'Der Cashflow zeigt tatsächliche Ein- und Auszahlungen, nicht Umsatz oder Betriebsgewinn.',
    ),
    driverCaveat: tr(
      'Sürücü kıyaslaması araç tipi, yük ağırlığı, koridor eğimi ve trafik koşullarına göre kontrol edilmeden yapılmamalıdır.',
      'Do not rank drivers without controlling for vehicle type, payload, corridor grade, and traffic conditions.',
      'Fahrer nicht ohne Berücksichtigung von Fahrzeugtyp, Nutzlast, Strecke und Verkehr bewerten.',
    ),
    shipperPrivacy: tr(
      'Başka bir taşıyıcının özel CPIE verileri, iç maliyetleri veya kâr marjları bu ekranda asla gösterilmez.',
      'Another carrier’s private CPIE data, internal costs, or profit margins are never exposed here.',
      'Interne CPIE-Daten, Kosten oder Margen von Frachtführern werden niemals offengelegt.',
    ),
    goodsValueNote: tr(
      'Mal bedeli (goodsValue) satış geliri veya kâr sayılmaz. Yetkili gelir kaynağı yoksa marj UNAVAILABLE kalır.',
      'Goods value is never treated as revenue or profit. Margin stays UNAVAILABLE without authorized revenue.',
      'Warenwert gilt niemals als Umsatz oder Gewinn. Ohne autorisierten Umsatz bleibt die Marge UNAVAILABLE.',
    ),
    noPlatformFee: tr(
      'Bu dönemde platform ücreti 0 olduğu için ROI hesaplanamaz (sıfıra bölme engellendi).',
      'Platform fee is zero for this period; ROI is unavailable (division by zero prevented).',
      'Plattformgebühr ist null; ROI nicht berechenbar (Division durch Null verhindert).',
    ),
    verifiedVsEstimated: tr(
      'Tahmini etkiler doğrulanmış tasarruf ve faaliyet kârına ASLA dahil edilmez.',
      'Estimated impacts are NEVER included in verified savings or operating profit.',
      'Geschätzte Effekte werden NIEMALS in verifizierte Einsparungen oder Betriebsgewinn eingerechnet.',
    ),
    emptyRecords: tr('Seçili filtreler için kayıt bulunamadı.', 'No records found for selected filters.', 'Keine Einträge für die ausgewählten Filter.'),
    revenue: tr('Gelir', 'Revenue', 'Umsatz'),
    operatingProfit: tr('Faaliyet Kârı', 'Operating Profit', 'Betriebsgewinn'),
    contribution: tr('Katkı Payı', 'Contribution Margin', 'Deckungsbeitrag'),
    variableCost: tr('Değişken Gider', 'Variable Cost', 'Variable Kosten'),
    fixedCost: tr('Sabit Gider', 'Fixed Cost', 'Fixkosten'),
    knownCost: tr('Bilinen Gider', 'Known Cost', 'Bekannte Kosten'),
    cashIn: tr('Tahsil edilen nakit', 'Cash Collected', 'Erhaltene Zahlungen'),
    cashOut: tr('Ödenen nakit', 'Cash Paid', 'Geleistete Zahlungen'),
    receivables: tr('Açık Alacaklar', 'Outstanding Receivables', 'Offene Forderungen'),
    payables: tr('Açık Borçlar', 'Outstanding Payables', 'Offene Verbindlichkeiten'),
    coverage: tr('Finansal Kapsam', 'Financial Coverage', 'Finanzielle Abdeckung'),
    lossIndicators: tr('Zarar Göstergeleri', 'Loss Indicators', 'Verlustindikatoren'),
    insights: tr('Finansal Bulgular & Uyarılar', 'Financial Insights & Alerts', 'Finanzhinweise & Warnungen'),
    totalSpending: tr('Fiili Faturalı Harcama', 'Actual Invoiced Spending', 'Tatsächliche Rechnungsausgaben'),
    committedSpending: tr('Sözleşmeli Taahhüt (Faturasız)', 'Contracted Commitments (Uninvoiced)', 'Vertragliche Verpflichtungen (Nicht fakturiert)'),
    plannedOpportunity: tr('Planlanan İlan (Rezervasyonsuz)', 'Planned Listing (Unbooked)', 'Geplante Sendung (Ungebucht)'),
    totalExposure: tr('Toplam Finansal Maruziyet', 'Total Financial Exposure', 'Gesamtes Finanzrisiko'),
    actualVsBudgetChart: tr('Aylık Fiili Faturalı Harcama vs Bütçe', 'Monthly Actual Invoiced Spending vs Budget', 'Monatliche Rechnungsausgaben vs. Budget'),
    exposureVsBudgetChart: tr('Aylık Taahhüt / Toplam Maruziyet vs Bütçe', 'Monthly Committed / Total Exposure vs Budget', 'Monatliche Verpflichtungen / Gesamtrisiko vs. Budget'),
    uninvSepNotice: tr(
      'Rezervasyonsuz ilan fiyatları taahhüt sayılmaz; faturasız sözleşme taahhütleri ise fiili harcamadan ayrı olarak maruziyet alanında gösterilir.',
      'Unbooked listing asking prices are not commitments; uninvoiced contracted commitments are separated from actual spending.',
      'Ungebuchte Ausschreibungen sind keine Verpflichtungen; nicht fakturierte Verpflichtungen werden getrennt ausgewiesen.',
    ),
    monthlyBudget: tr('Aylık Bütçe', 'Monthly Budget', 'Monatsbudget'),
    budgetVariance: tr('Bütçe Sapması', 'Budget Variance', 'Budgetabweichung'),
    costPerShipment: tr('Gönderi Başı Maliyet', 'Cost / Shipment', 'Kosten / Sendung'),
    costPerTonne: tr('Ton Başı Maliyet', 'Cost / Tonne', 'Kosten / Tonne'),
    costPerPallet: tr('Palet Başı Maliyet', 'Cost / Pallet', 'Kosten / Palette'),
    verifiedSavings: tr('Doğrulanmış Tasarruf', 'Verified Savings', 'Verifizierte Einsparungen'),
    estimatedImpact: tr('Tahmini Etki (Potansiyel)', 'Estimated Impact (Potential)', 'Geschätzter Effekt (Potenzial)'),
    avoidedCosts: tr('Önlenen Maliyet', 'Avoided Costs', 'Vermiedene Kosten'),
    platformFees: tr('Platform Ücreti', 'Platform Fees', 'Plattformgebühren'),
    netBenefit: tr('Doğrulanmış Net Fayda', 'Verified Net Benefit', 'Verifizierter Nettonutzen'),
    monthlyRoi: tr('Aylık Doğrulanmış ROI', 'Monthly Verified ROI', 'Monatlicher verifizierter ROI'),
    save: tr('Kaydet', 'Save', 'Speichern'),
    cancel: tr('Vazgeç', 'Cancel', 'Abbrechen'),
    verify: tr('Doğrula', 'Verify', 'Verifizieren'),
    reverse: tr('Ters Kayıt', 'Reverse', 'Stornieren'),
    revise: tr('Revize Et', 'Revise', 'Revidieren'),
    archive: tr('Arşivle', 'Archive', 'Archivieren'),
    recordCandidate: tr('Deftere Kaydet', 'Record to Ledger', 'Im Buch erfassen'),
    close: tr('Kapat', 'Close', 'Schließen'),
    details: tr('Ayrıntılar', 'Details', 'Details'),
    loadMore: tr('Daha Fazla Yükle', 'Load More', 'Mehr laden'),
    reason: tr('Gerekçe', 'Reason', 'Begründung'),
    amount: tr('Tutar', 'Amount', 'Betrag'),
    status: tr('Durum', 'Status', 'Status'),
    actions: tr('İşlem', 'Action', 'Aktion'),
    waterfallTitle: tr('Kârlılık Köprüsü (Waterfall)', 'Profitability Waterfall', 'Rentabilitätsbrücke'),
    editBudget: tr('Düzenle', 'Edit', 'Bearbeiten'),
    fxUnavailableNotice: tr(
      'Eksik döviz kuru nedeniyle ROI hesaplanamadı (eksik veriyle yanıltıcı oran üretilmez).',
      'ROI unavailable due to missing FX rates (no misleading partial ratio computed).',
      'ROI wegen fehlender Wechselkurse nicht verfügbar (keine irreführende Teilquote).',
    ),
    excludedRowsNotice: tr(
      'Eksik kur, vergi bazı uyuşmazlığı veya belirsiz rezervasyon nedeniyle özet toplam dışında tutulan kayıt sayısı:',
      'Rows excluded from headline totals due to missing FX, tax-basis mismatch, or ambiguous booking:',
      'Wegen fehlendem Kurs, Steuerbasis-Abweichung oder unklarer Buchung ausgeschlossene Zeilen:',
    ),
    missingDueDateNotice: tr(
      'Vade tarihi eksik olduğu için yaşlandırmaya alınmayan açık fatura sayısı:',
      'Open invoices excluded from aging due to missing due date:',
      'Offene Rechnungen ohne Fälligkeitsdatum (nicht in Fälligkeitsanalyse):',
    ),
  };

  return { locale, tr, tabs, labels };
}

export function formatMoney(value: string | null | undefined, currency: string, locale: string, fallback = '—') {
  if (value === null || value === undefined) return fallback;
  const num = Number(value);
  if (!Number.isFinite(num)) return `${value} ${currency}`;
  try {
    return new Intl.NumberFormat(locale === 'tr' ? 'tr-TR' : locale === 'de' ? 'de-DE' : 'en-GB', {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(num);
  } catch {
    return `${value} ${currency}`;
  }
}
