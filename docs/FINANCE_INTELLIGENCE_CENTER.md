# FreightOS — Finance Intelligence Center (Metodoloji, Şema ve API)

## 1. Kapsam
Tek bir birleşik Finans İstihbarat Merkezi (`view=finance`) altında üç tam kapsamlı modül:
1. **Filo Finansı (Fleet Owner Finance):** Yönetici özeti, araç/sürücü/müşteri/rota/sefer kârlılığı, araç kullanımı, dönemsel sabit gider havuzu (`PeriodFixedCost`), nakit akışı ve alacak/borç yaşlandırması.
2. **Gönderici Finansı (Shipper Finance):** Harcama özeti, taşıyıcı fiyat ve fatura kıyaslaması, bütçe yönetimi (`FinanceBudget`), gönderi maliyet/uyuşmazlık analizi (`FinanceShipmentCost`).
3. **FreightOS Value Ledger:** Doğrulanmış tasarruf, önlenen maliyet, tahmini potansiyel etki ve aylık platform ROI (`ValueLedgerEvent`).

## 2. Kapatılan Mevcut P0/P1 Hatalar
- **`MAINT`/`TYRE` vs `MAINTENANCE`/`TIRE` normalizasyonu:** `normalizeFinanceCategory` ve `categoryQueryVariants` (`packages/contracts/src/finance-intelligence.ts`) eklendi; `getFleetMaintenanceSummary` her iki isimlendirmeyi kapsar.
- **Karışık para birimi koruması (`getTripEstimatedVsActual`):** `FinanceFxResolver` ile tarihli `FxRateRecord` çevrimi uygulanır; eksik kur varsa tutarlar asla toplanmaz (`currencyMismatch: true`, `varianceAmount: null`, `coverageStatus: 'FX_MISSING'`).
- **Tarihli kur (`FxRateRecord`) entegrasyonu:** `apps/api/src/finance-fx.ts` doğrudan, ters ve çapraz (`TCMB_FX`) tarihli kur çözümlemesi sağlar (7 gün hafta sonu/tatil geriye bakışı `isExactDate: false` olarak işaretlenir; kur yoksa `null`).
- **Gerçekleşen kur farkı:** `ReceivableInvoice.bookedCurrency`/`bookedFxRate`/`bookedFxRateDate`/`bookedFxSource` eklendi. `realizedFxDifference = paymentAmount × (paymentFxRate − bookedFxRate)` yalnızca her iki kur bağımsız kayıtlıysa hesaplanır.
- **`CustomerRecord` FK bağı ve güvenli geri doldurma:** `Trip.customerId` ve `ReceivableInvoice.customerId` eklendi; aynı organizasyonda tekil tam isim eşleşmesiyle geri dolduruldu.
- **`ACCOUNTANT` salt okuma görünürlüğü:** `reconciliation-disputes.tsx` ve `finance-workspace.tsx` üzerinde salt okuma/dışa aktarma erişimi açıldı; tüm yazma/doğrulama uçları `403` döndürür.
- **Sessiz `take` kesmesinin kaldırılması:** `listReceivables`, `getFleetMaintenanceSummary`, `listInvoices` (`take: 200`), filo/gönderici agregasyonları ve cursor tabanlı sayfalama (`limit` ≤ `200`, `nextCursor`) ile 250+ kayıt doğrulandı.

## 3. Veritabanı Migration
- `apps/api/prisma/migrations/202612260001_finance_intelligence_center/migration.sql` (35. migration)
- Yeni tablolar (`Decimal(20,4)`, `organizationId` izolasyonlu, silme yerine ters kayıt): `FinanceBudget`, `FinanceShipmentCost`, `PeriodFixedCost`, `ValueLedgerEvent`.
- Kısmi benzersiz indeksler: `FinanceBudget_active_scope_unique`, `PeriodFixedCost_active_externalRef_unique`.
- Polimorfik kaynak doğrulaması: `ValueLedgerEvent` için uygulama katmanında organizasyon bazlı `verifySourceOwnership`.

## 4. Temel Finansal Kurallar & Formüller
- **Aritmetik:** `decimal.js` (precision `38`, `ROUND_HALF_UP`). Eksik veri asla `0` sayılmaz (`null`, `MISSING_DATA`, `PARTIAL`, `UNAVAILABLE`).
- **Nakit Akışı ≠ Gelir ≠ Faaliyet Kârı ≠ Tahmini Tasarruf:** Her katman ayrı KPI ve uyarılarla sunulur.
- **Çift sayım engeli:** Bir seferde aynı sabit kategori `FinanceEntry` içinde zaten kayıtlıysa, `PeriodFixedCost` havuzu o sefere ikinci kez dağıtılmaz.
- **Gönderici gizliliği ve marj:** Taşıyıcı özel CPIE verileri asla göndericiye açılmaz. `goodsValue` gelir/kâr sayılmaz; yetkili gelir yoksa marj `UNAVAILABLE_NO_REVENUE` kalır.
- **Value Ledger ROI:** `ROI = (Doğrulanmış Tasarruf + Önlenen Maliyet − Platform Ücreti) / Platform Ücreti`. Platform ücreti `0` ise `ROI = null` (`NO_PLATFORM_FEE`). `ESTIMATED` kalemler doğrulanmış ROI'ye asla eklenmez.

## 5. API Uç Noktaları (`/api/v1`)
- `GET /finance/context`
- `GET /finance/fleet/{overview,profitability,utilization,cash-flow,fixed-costs,export}`
- `POST /finance/fleet/fixed-costs` · `PATCH /finance/fleet/fixed-costs/:id/{revise,reversal}`
- `GET /finance/shipper/{overview,shipments,carriers,budgets,export}`
- `POST /finance/shipper/{shipments,budgets}` · `PATCH /finance/shipper/budgets/:id`
- `GET /finance/value-ledger/{events,candidates,monthly-roi,export}`
- `POST /finance/value-ledger/events` · `POST /finance/value-ledger/events/:id/verify` · `PATCH /finance/value-ledger/events/:id/reversal`

## 6. Bilinen Sınırlar / Dış Blokajlar
- Canlı `TCMB_FX` verisi otomatik senkronize edilmedikçe tarihli kur çevrimi mevcut `FxRateRecord` satırlarına veya kullanıcı onaylı işlem kuruna bağlıdır (`LIVE_DATA_PRODUCTION_GATE=false`).
- `21st.dev` günlük ücretsiz bileşen kilidi dolduğundan hazır kaynak kod kopyalanmadan yalnızca görsel tasarım örüntüleri mevcut `--fos-*` token'larına uyarlanmıştır.
