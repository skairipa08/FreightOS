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
- `apps/api/prisma/migrations/202612260002_invoice_payments_ledger/migration.sql` (36. migration)
  - `DocumentInvoicePayment` denetlenebilir ödeme defteri (`amount Decimal(20,4)`, `currency`, `paidOn Date`, `requestKey` benzersiz idempotency, `proofDocumentId`, `reversedAt`/`reversalReason`/`reversedBy`, `INVOICE_PAYMENT_REVERSED` denetim olayı).
  - `ReceivableInvoice.documentInvoiceId` (nullable FK + kısmi benzersiz indeks) ile `ReceivableInvoice` ↔ `DocumentInvoice (RECEIVABLE)` çift sayım önlemi.
  - Tarihsel `DocumentInvoice.paidAmount` değerleri sahte ödeme tarihi uydurulmadan korunur; ödeme kaydı bulunmayan kısım nakit akışında `undatedHistoricalCashPaid` / `undatedHistoricalCashCollected` olarak ayrı raporlanır.
- `apps/api/prisma/migrations/202612260003_invitation_role_accountant/migration.sql` (37. migration)
  - `InvitationRole` PostgreSQL enum'una `ACCOUNTANT` değeri eklendi; organizasyonlar artık muhasebeci davet edebilir ve ekip rolü olarak atayabilir (`assignableRoleSchema`, `organization-management.ts`, `accounts/i18n.tsx`, `accounts/management.tsx`).

## 4. Bağımsız Denetim Düzeltmeleri (PR #77 — Prompt 1/3)
- **Filo kârlılığı (`finance-fleet.ts`):** Seçilen seferlerin tüm aktif `FinanceEntry` satırları `transactionOn` filtresine takılmadan yüklenir. Mutabakat tazeliği `finance-ledger.ts` içindeki kanonik `entrySignature` ile doğrulanır; eksik veya bayat mutabakat `PARTIAL` kapsam ve `null` faaliyet kârı döndürür.
- **Sabit gider havuzu değişmezi (`finance-intelligence-rules.ts`):** Tüm uygun seferlerde aynı sabit kategori doğrudan kayıtlıysa `skippedDuplicatePool` filo toplamına dahil edilmez (`periodFixedCostPool = allocatedTotal + unallocatedPool`). `sum(groups.knownTotalCost) + unallocatedPeriodFixedCost === overview.knownTotalCost` değişmezi sağlanır.
- **Gerçek nakit akışı (`document-reconciliation.ts`, `documents-controller.ts`):** Ödemeler `DocumentInvoicePayment.paidOn` üzerinden kaydedilir, terslenir ve listelenir (`GET /finance/invoices/:id/payments`, `PATCH /finance/invoices/:id/payments/:paymentId/reversal`). Nakit akışı asla `invoiceDate` kullanmaz.
- **Value Ledger sıkı doğrulama ve ROI (`finance-value-ledger.ts`):** Yalnızca `BILLING_ENTRY` destekli `PLATFORM_FEE_COST` doğrudan `VERIFIED` başlar; diğer tüm kayıtlar `ESTIMATED` açılır. `verifyEvent` kaynak türüne özgü doğrulama yapar (`WAIT_DISPUTE` bağlı `FinanceEntry` türü/seferi/para birimi/tutarı, `MANUAL_EVIDENCE` organizasyona ait aktif `Document`/`DocumentInvoice`, `BOOKING` `CONFIRMED`, `ROUTE_SNAPSHOT` ≥2 `comparable` alternatif). `monthlyRoi` platform ücretlerini `BillingEntry.id` bazında tekilleştirir, tüm `monthlySeries` aylarına tarihsel ücretleri yansıtır ve tarihli FX dönüşümünü / eksik kur uyarısını uygular.
- **Gönderici ve bütçe doğruluğu (`finance-shipper.ts`):** `costsByFreight` çoklu kayıt dizisiyle deterministik eşleşir; birden fazla `CONFIRMED` rezervasyon varsa `AMBIGUOUS_BOOKING` işaretlenir. `NET`/`GROSS` uyumsuzlukları (`TAX_BASIS_MISMATCH`) toplam dışına alınır. Eksik FX asla `0` yapılmaz veya gönderiyi gizlemez (`fxMissing: true`). `uninvoicedAgreedTotal` faturalanan tutardan ayrı tutulur. Bütçeler gerçek ay sonu gününü (29/30/31) kapsar ve `CARRIER_OPEX` yalnızca filo işletme giderlerini (`FinanceEntry(COST/ECONOMIC)` + tekrarsız `PeriodFixedCost`) ölçer.
- **Arayüz ve demo izolasyonu (`finance-workspace.tsx`):** Sabit `'TRY'` varsayılanı kaldırıldı; para birimi `/finance/context` yanıtındaki organizasyon para biriminden başlatılır ve kullanıcı seçimi korunur. Kamu demosu (`demo === true`) yalnızca `sessionStorage` demo bağdaştırıcısını ve `Finance` başlığını kullanır.

## 4.1 Finansal Bütünlük, Ödeme Defteri Arayüzü ve E2E (PR #77 — Prompt 2/3)
- **Value Ledger matematiksel izlenebilirlik (`finance-value-ledger.ts`):**
  - `BILLING_ENTRY` platform ücretlerinin tutarı ve para birimi artık istemci girdisinden değil doğrudan gerçek `BillingEntry.payload` kaydından türetilir (`BILLING_ENTRY_AMOUNT_MISMATCH` / `BILLING_ENTRY_CURRENCY_MISMATCH`).
  - `verifyEvent` yalnızca kayıt varlığını yeterli saymaz; `INVOICE`, `BOOKING`, `ROUTE_SNAPSHOT`, `MATCHING_SNAPSHOT`, `PILOT_DECISION`, `WAIT_DISPUTE` ve `MANUAL_EVIDENCE` (`verificationStatus === 'VERIFIED'` belge veya aktif fatura) için kaynak veriden matematiksel yeniden hesaplama ve para birimi eşleşmesi uygular.
  - `monthlyRoi` tekilleştirmesi yalnızca **doğrulanmış (`VERIFIED`) `PLATFORM_FEE_COST`** kayıtlarının kendi `BillingEntry` satırını bastırmasına izin verir; `ESTIMATED` veya farklı tür kayıtlar ücreti gizleyemez.
- **Gönderici bütünlüğü (`finance-shipper.ts`):**
  - `upsertShipmentCost` içindeki keyfi `bookings[0]` / `take: 1` kaldırıldı. Birden fazla `CONFIRMED` rezervasyonda `bookingId` zorunludur (`AMBIGUOUS_BOOKING`). Farklı yük/rezervasyon (`BOOKING_FREIGHT_MISMATCH`, `INVOICE_BOOKING_MISMATCH`, `INVOICE_FREIGHT_MISMATCH`, `INVOICE_CARRIER_MISMATCH`) bağlantıları reddedilir.
  - `freight.currency` tutarları asla `input.currency` olarak yeniden etiketlenmez; tarihli FX kuru yoksa `CURRENCY_MISMATCH_FX_UNAVAILABLE` döndürülür.
- **Nakit akışı tarihsel FX ve karşı taraf duyarlı tekilleştirme (`finance-fleet.ts`):**
  - Tarihsiz geçmiş fatura ödemeleri (`undatedDiff`) asla bugünün kuruyla çevrilmez; kaynak para biriminde `undatedHistoricalByCurrency` içinde korunur ve `unresolvedHistoricalCount` ile `UNDATED_HISTORICAL_FX_UNAVAILABLE` uyarısı verilir.
  - `ReceivableInvoice` ↔ `DocumentInvoice (RECEIVABLE)` tekilleştirmesi yalnızca fatura numarasıyla değil, açık `documentInvoiceId` bağı veya sıkı `(karşı taraf + normalize fatura no + para birimi)` anahtarıyla yapılır.
- **Eşzamanlılık ve ödeme defteri arayüzü (`document-reconciliation.ts`, `documents-api.ts`, `reconciliation-disputes.tsx`):**
  - `recordPayment`, `reversePayment` ve `voidInvoice` işlemlerinde `SELECT ... FOR UPDATE` satır kilidi ile eşzamanlı fazla ödeme yarışı (race condition) kapatıldı.
  - Faturalar sekmesine her fatura için açılır **Ödeme Defteri** (`paidOn`, tutar, para birimi, kanıt belgesi, durum, not/gerekçe), zorunlu gerekçeli **Ters Kayıt** onay penceresi, `OWNER`/`ADMIN`/`ACCOUNTANT` salt okuma kısıtları ve `invoices` / `invoice-payments` / `fc` tam sorgu yenilemesi eklendi.

## 4.2 Final Bütünlük, `origin/main` Entegrasyonu & Kabul (PR #77 — Prompt 3/3)
- **`origin/main` (`9d56a07`) birleştirmesi:** Merge commit `21eb81b` ile Admin Console & Founder Analytics (`ADMIN-01..08`, 9 migration) ve `consolidation.spec.ts` düzeltmesi temiz şekilde entegre edildi (**toplam 46 migration**).
- **Value Ledger kanonik dedupe & counterfactual:** `ROUTE_SNAPSHOT` ve `MATCHING_SNAPSHOT` `ESTIMATED` olarak kalır; `PILOT_DECISION` `linkedTripId` + `FinanceReconciliation` gerektirir; `BOOKING` yalnızca faturalanmış & `RECONCILED` olduğunda doğrulanır; `INVOICE` ve `MANUAL_EVIDENCE` güvenilir `FinanceShipmentCost` kaydından türetilir. İstemci `dedupeKey` yoksayılır; `BILLING_ENTRY` yalnızca `PLATFORM_FEE_COST` olabilir; eksik kur `roiStatus: 'FX_UNAVAILABLE'` döndürür.
- **Shipper kanonik agregasyon & değişmezlik:** `overview` (`agreedTotal`, `totalSpending`, `carrierBreakdown`, `corridorBreakdown`, `monthlyTrend`, `overspentBudgets`) ve `carrierComparison` tekil `comparableRows` kuralını kullanır. `FinanceShipmentCost` üzerinde `currency`/`taxBasis` değiştirilemez ve `RECEIVABLE` fatura bağlanamaz.
- **Fleet & Cash Flow:** Bağımsız `DocumentInvoice (RECEIVABLE)` kayıtları yaşlandırmaya dahil edildi; vadesi eksik faturalar `missingDueDateCount` ve `INVOICE_MISSING_DUE_DATE` ile ayrıldı.
- **Kabul raporu:** [FINANCE_CENTER_FINAL_ACCEPTANCE.md](FINANCE_CENTER_FINAL_ACCEPTANCE.md).
- **Bağımsız denetim P0/P1/P2 sertleştirme (`9f35b6f` sonrası):** `MANUAL_EVIDENCE` işaretli fark (`trustedBase.sub(trustedActual)`, `.abs()` kaldırıldı) ve `INVOICE:<id>` kanonik tekilleştirme (`ValueLedgerEvent_active_org_dedupe_uidx` kısmi tekil indeks, 47. migration); `upsertShipmentCost` üzerinden `invoicedAmount` ve `RECONCILED` kapatıldı (`POST /finance/shipper/shipments/:id/reconcile` eklendi); `INVOICE` doğrulaması `DISPUTED` ve yerine fatura konmamış `VOIDED` kayıtları reddeder; `computeMonthlyRoi` dönem-bazlı `missingFxByPeriod` ile `monthlySeries` içinde eksik FX aylarını `FX_UNAVAILABLE`/`null` yapar; Gönderici finansı `actualSpending` (yalnızca faturalanan) ve `committedSpending` (faturasız taahhüt) ile `totalExposure` ayrımını uygular; `discoverCandidates` kanonik `sourceKind:sourceId` anahtarlarını kullanır.

## 5. Temel Finansal Kurallar & Formüller
- **Aritmetik:** `decimal.js` (precision `38`, `ROUND_HALF_UP`). Eksik veri asla `0` sayılmaz (`null`, `MISSING_DATA`, `PARTIAL`, `UNAVAILABLE`).
- **Nakit Akışı ≠ Gelir ≠ Faaliyet Kârı ≠ Tahmini Tasarruf:** Her katman ayrı KPI ve uyarılarla sunulur.
- **Çift sayım engeli:** Bir seferde aynı sabit kategori `FinanceEntry` içinde zaten kayıtlıysa, `PeriodFixedCost` havuzu o sefere ikinci kez dağıtılmaz ve `skippedDuplicatePool` filo toplamına eklenmez.
- **Gönderici gizliliği ve marj:** Taşıyıcı özel CPIE verileri asla göndericiye açılmaz. `goodsValue` gelir/kâr sayılmaz; yetkili gelir yoksa marj `UNAVAILABLE_NO_REVENUE` kalır.
- **Value Ledger ROI:** `ROI = (Doğrulanmış Tasarruf + Önlenen Maliyet − Platform Ücreti) / Platform Ücreti`. Platform ücreti `0` ise `ROI = null` (`NO_PLATFORM_FEE`). `ESTIMATED` kalemler doğrulanmış ROI'ye asla eklenmez.

## 6. API Uç Noktaları (`/api/v1`)
- `GET /finance/context`
- `GET /finance/invoices/:id/payments` · `POST /finance/invoices/:id/payments` · `PATCH /finance/invoices/:id/payments/:paymentId/reversal`
- `GET /finance/fleet/{overview,profitability,utilization,cash-flow,fixed-costs,export}`
- `POST /finance/fleet/fixed-costs` · `PATCH /finance/fleet/fixed-costs/:id/{revise,reversal}`
- `GET /finance/shipper/{overview,shipments,carriers,budgets,export}`
- `POST /finance/shipper/{shipments,budgets}` · `POST /finance/shipper/shipments/:id/{reconcile,correct}` · `PATCH /finance/shipper/budgets/:id`
- `GET /finance/value-ledger/{events,candidates,monthly-roi,export}`
- `POST /finance/value-ledger/events` · `POST /finance/value-ledger/events/:id/verify` · `PATCH /finance/value-ledger/events/:id/reversal`

## 7. Bilinen Sınırlar / Dış Blokajlar
- Canlı `TCMB_FX` verisi otomatik senkronize edilmedikçe tarihli kur çevrimi mevcut `FxRateRecord` satırlarına veya kullanıcı onaylı işlem kuruna bağlıdır (`LIVE_DATA_PRODUCTION_GATE=false`).
- `21st.dev` günlük ücretsiz bileşen kilidi dolduğundan hazır kaynak kod kopyalanmadan yalnızca görsel tasarım örüntüleri mevcut `--fos-*` token'larına uyarlanmıştır.

## 8. İkinci Bağımsız Denetim Düzeltmeleri (PR #77)
- **Belge finansal doğrulama iş akışı:** `POST /api/v1/documents/:id/verify` (`documentVerificationInputSchema`) artık `verifiedAmount`, `verifiedCurrency`, `verifiedTaxBasis` alanlarını tümü birlikte, yalnızca `VERIFIED` durumunda ve geçerli kategori/bağlantı (`DocumentLink.entityKind`) kanıtıyla yazar; `serializeDocument` bu alanları döndürür; `uploadVersion` yeni sürüm yüklendiğinde tüm finansal doğrulama meta verisini (`verificationStatus`, `verificationSourceLevel`, `verifiedById`, `verifiedAt`, `verificationNote`, `verifiedAmount`, `verifiedCurrency`, `verifiedTaxBasis`) temizler.
- **Tek yetkili net ödenecek tutar (`resolveNetPayableForShipmentCost`):** `reconcileShipmentCost`, `loadShipments` (özet/trend/kırılım/export), `listBudgets` ve `ValueLedger` (`INVOICE`, `BOOKING`, `MANUAL_EVIDENCE`) aynı hesaplamayı paylaşır: `ACTIVE` + `CREDIT_NOTE` (`1.200 − 200 = 1.000`), `VOIDED`/`CANCELLED` yenilemesiz faturanın fiili harcama ve bütçeden dışlanması (`VOIDED_INVOICE_EXCLUDED`), `VOIDED` + aktif bağlı `REPLACEMENT_INVOICE` mutabakatı.
- **Yaşam döngüsü & karşı taraf güvenliği:** `upsertShipmentCost` mevcut kaydı rezervasyon durumundan bağımsız olarak `bookingId` üzerinden çözer (mükerrer `bookingKey: ''` satırı oluşmaz); `RECONCILED_IMMUTABLE` `carrierName` dahil taşıyıcı kimliğini korur; `validateInvoiceCounterpartyAndBooking` eksik/yer tutucu (`Taşıyıcı atanmadı`) karşı tarafta fail-closed (`INVOICE_COUNTERPARTY_REQUIRED`) davranır.

## 9. Final Integrity Fix (`8f4b81c` sonrası)
- **Düzeltme Faturası Yaşam Döngüsü:** `POST /api/v1/finance/invoices/reconcile` ve arayüz artık `originalInvoiceId`, `isCreditNote`, `bookingId`, `carrierOrgId` alanlarını destekler; döngü/öz-referans, tenant ihlali, kümülatif alacak limiti ve `VOIDED` orijinal kurallarını `FOR UPDATE` kilidiyle denetler.
- **Birleşik Bakiye Muhasebesi (`computeCorrectedInvoiceBalance`):** `1.200 − 200 = 1.000`, `450` ödeme sonrası `550` açık bakiye; alacak dekontu asla nakit iadesi veya ek borç değildir; iptal edilen faturalarda gerçek geçmiş nakit ödemeleri korunur.
- **Canlı Value Ledger Doğrulama & Rapor Eşitliği:** `monthlyRoi` kayıtlı `VERIFIED` olayları canlı yeniden doğrular (`STALE_VERIFIED_VALUE_EVENT_EXCLUDED`) ve çapraz kaynak çakışmalarını engeller (`OVERLAPPING_VALUE_EVENT`). `exportReport` `overview` ile birebir aynı uygunluk filtresini ve `eligibilityStatus` (`INCLUDED`/`EXCLUDED_*`) sütununu kullanır.

## 10. Final P0 Muhasebe Denetimi (`9c29417` sonrası)
- **Ödemeli Fatura Yenileme Koruması (`document-reconciliation.ts`):** `REPLACEMENT_INVOICE` aktif `CREDIT_NOTE` (`409 ORIGINAL_HAS_ACTIVE_CREDIT_NOTES`) veya terslenmemiş `DocumentInvoicePayment` / `paidAmount > 0` (`409 ORIGINAL_INVOICE_HAS_PAYMENTS`) varken reddedilir; önce aktif alacak dekontlarının iptali ve gerçek iade (veya hatalı kayıtta ters kayıt) zorunludur.
- **Simetrik Tahsis Bütünlüğü (`validateCorrectionAllocations`):** `CREDIT_NOTE` ve `REPLACEMENT_INVOICE` için tahsis-modu eşitliği (`CORRECTION_ALLOCATION_REQUIRED` / `CORRECTION_ALLOCATION_MODE_MISMATCH`), toplam eşitliği (`CORRECTION_ALLOCATION_TOTAL_MISMATCH`), `tripId`/`freightId` sahipliği (`CORRECTION_TRIP_MISMATCH` / `CORRECTION_FREIGHT_MISMATCH`) ve sefer bazlı kümülatif `CREDIT_NOTE` net/brüt limiti (`CREDIT_NOTE_TRIP_LIMIT_EXCEEDED`) uygulanır.
- **Eşzamanlılık (`operations-store.ts`):** `SELECT ... FOR UPDATE` + `Serializable` altında Prisma 6'nın fırlattığı `P2010` (`meta.code: '40001' | '40P01'`) hataları `P2034` ile birlikte yeniden denenecek şekilde eklendi (`[201, 409]` deterministik yarış sonucu).

## 11. Final Cash Refund Accounting Fix (`51379d9` sonrası — 49. migration)
- **`DocumentInvoicePaymentRefund` (`202612310004_payment_refunds_and_legacy_source`):** Değişmez nakit iadesi defteri (`POST/GET /finance/invoices/:id/payments/:paymentId/refunds`). `PAYABLE` ödemesi brüt nakit çıkışı olarak korunur; iade kendi `refundedOn` tarihinde ayrı brüt nakit girişi (`totalRefundsReceived`) olarak yazılır (`net = 0.00`). Hatalı kayıt terslemesi (`PATCH .../reversal`) yalnızca iadesiz ödemelerde çalışır (`409 PAYMENT_HAS_REFUNDS`).
- **Eski Tarihsiz Ödeme Çözümlemesi:** `DocumentInvoicePayment.sourceKind` (`PAYMENT` | `LEGACY_RESOLVED`) ve `POST /finance/invoices/:id/legacy-payments/resolve` (gerçek `paidOn` + aktif `proofDocumentId` zorunlu; `paidAmount` sıfırlanmaz). `LEGACY_RESOLVED` satırının terslenmesi bakiyeyi sessizce silmek yerine `legacyUndatedPaidAmount` içine geri döndürür.
- **Güvenlik & Yerelleştirme:** `exceljs@4.4.0 > uuid: 11.1.1` (`0` üretim güvenlik açığı), özel çalışma alanında `Belgeler & CMR` finansal doğrulama alanları, Gönderici sekmesinde satır içi fatura bağlama/mutabakat kapatma ve tam TR/EN/DE yerelleştirme.
