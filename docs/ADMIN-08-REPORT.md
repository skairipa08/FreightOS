# ADMIN-08 · Final Birleşik Admin Konsolu, Finansal İstihbarat ve Depo Konsolidasyonu

- **Final entegrasyon dalı:** `codex/admin-final-console` (`origin/main` `2826ee7` üzerine doğrusal zincir: `codex/admin-01` → `ADMIN-02` → `ADMIN-03` → `ADMIN-04` → `ADMIN-05` → `ADMIN-06/07` → `ADMIN-08`).
- **Eski yığınlanmış PR'lar:** `#66` (`codex/admin-01`)..`#73` (`codex/admin-06-founder-analytics`) tek final PR altında konsolide edilir; ilgisiz PR **#67** (AI) ve **#68** (harita) ile diğer çalışma ağaçlarına dokunulmadı.
- **Migration eşitliği:** **43/43** (`freightos` ve `freightos_test`; yeni migration eklenmedi, tüm mevcut checksum'lar korundu).
- **Karar:** Yerel & Final PR incelemesi **GO** · Üretim/Pilot Yayını **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`).
- **Eski PR temizliği:** PR **#66** (`1f67edfacc1f295f4603e8f6851876f2d0638288`) ve PR **#69–#73**'ün tamamı `codex/admin-final-console` geçmişinde doğrulandıktan sonra **PR #76** lehine `superseded` notuyla kapatıldı. PR **#67** (AI) ve **#68** (harita) ile ilgisiz worktree'lere dokunulmadı.

## 1. Tek Birleşik Admin Konsolu (`/admin`)

Önceki `/admin` operasyon terminali ile bağımsız `/admin/analytics` sayfası **tek bir ortak layout, sol kenar çubuğu (sidebar), mobil çekmece menüsü ve FreightOS koyu tasarım token'larıyla** ([console.css](console.css), [page.tsx](../../apps/web/src/app/admin/page.tsx)) birleştirildi:

| # | Modül (Sidebar) | URL / Derin Bağlantı | İçerik ve Gerçek Veri Kaynakları |
|---|---|---|---|
| 1 | **Genel Bakış** | `/admin?section=overview` | Operasyonel komuta terminali (KPI'lar, SVG/MapLibre 3D harita, aylık talep, ürünler, koridorlar, olay akışı, CSV/Excel export, 15 alt sekme) |
| 2 | **Founder Analytics** | `/admin?section=analytics` (`/admin/analytics` yönlendirir) | Lazy-loaded 7 sekmeli yönetici analitik merkezi (`founder-analytics-view.tsx`): Genel Bakış, Üyelik & Müşteriler (20 KPI + mutabakat + kohort + churn), Gelir, Giderler & Maliyet, Nakit Akışı (kârlılık şelalesi + marj payda açıklaması), Alacak & Borç, Veri Kalitesi & Metodoloji |
| 3 | **Kullanıcı & Üyelik** | `/admin?section=users` | Profiles 360, üyeler/sürücüler, üyelik analitiğine hızlı geçiş |
| 4 | **Kurum & Filo** | `/admin?section=fleet` | Araçlar, seferler, teslimler, filo dağılımı ve rızalı GPS gözlemleri |
| 5 | **Pazaryeri & Operasyon** | `/admin?section=marketplace` | İlanlar, teklifler, iptaller, eşleşme oranı, mod dağılımı ve uyuşmazlıklar |
| 6 | **Coğrafya & Yük Zekâsı** | `/admin?section=geospatial` | MapLibre 3D / Şematik SVG Atlas, mevsimsellik, YoY, 128 alt kategori, ilçe/OSB profilleri, harici kıyas ve sözlük inceleme formu |
| 7 | **Finans & Muhasebe** | `/admin?section=finance` | Kurumsal defter özeti (`corp_journal_entries_v1`), kiracı GMV ayrımı, tedarikçi faturaları, izole finansal senaryo simülatörü |
| 8 | **CPIE & Veri Kalitesi** | `/admin?section=cpie` | Maliyet mutabakatları, bias/MAE, hizmet maliyetleri ve sağlayıcı gecikmeleri |
| 9 | **Güvenlik & Denetim** | `/admin?section=security` | MFA denetimi, doğrulama incelemeleri, çift onaylar ve açık destek talepleri |
| 10 | **Platform & Kararlar** | `/admin?section=platform` | Özellik kapıları, senkron işleri, hedefler (CEO), özellik istekleri, karar günlüğü, büyüme önerileri ve iç rapor tanımları |

- **Eski derin bağlantı uyumluluğu:** `/admin/analytics?...` tüm sorgu parametrelerini koruyarak `/admin?section=analytics&...` adresine yönlendirir (`analytics/page.tsx`).
- **Mobil çekmece erişilebilirliği (`<= 1024px`):** `Menü` düğmesi (`aria-expanded`, `aria-controls="admin-unified-sidebar"`), `ESC` tuşu ve arka plan tıklamasıyla kapanır; kapalı çekmece `visibility: hidden; pointer-events: none` ile klavye odağından ve tıklamalardan gizlenir.
- **Demo izolasyonu:** `/admin?demo=1` modunda **sıfır** `/api/v1/` çağrısı yapılır; Founder Analytics bölümü sahte veri göstermek yerine dürüst `DEMO / NO_DATA` ekranı sunar.

## 2. Finansal Mutabakat ve Formül Doğrulaması

- **`35.56%` vs `44.23%` faaliyet marjı ayrımı çözüldü:**
  - İkisi de hatalı değildir; **farklı paydalar** kullanır:
    - `profitability.operatingMarginOnRecognizedRevenuePct` = `(5200 - 2900) / 5200 × 100 = 44.23%` (payda: **Tahakkuk Eden Net Gelir**).
    - `unitEconomics.operatingMarginPct` (`contractedMrrMargin`) = `(4500 - 2900) / 4500 × 100 = 35.56%` (payda: **Sözleşmeli MRR**).
  - Her iki metrik API içinde `profitability.marginReconciliation` (formül + payda etiketi + payda değeri) ile kendini belgelendirir ve UI'da yan yana açık etiketlerle gösterilir.
- **Yeni `financialReconciliation` değişmezleri (Prisma.Decimal):**
  - `formulaIdentities`: `revenueMinusExpensesEqualsOperatingResult` ve `openingPlusInflowMinusOutflowEqualsComputedClosing` (hesap içi formül özdeşlikleri).
  - `independentReconciliations.cashBalanceVsAccount1000Ledger`: Hesap `1000`'in bağımsız kapanış defter bakiyesini (`actualAccount1000LedgerBalance`) `opening + cashIn - cashOut` (`computedClosingCashBalance`) ile karşılaştırır ve `cash_date IS NULL` satırlarını (`unpostedCashDateLinesCount`) raporlar. Eksik `cash_date` satırı varsa `cashIdentityHolds: false` ve `status: 'VARIANCE'` döner.
  - `independentReconciliations.grossMinusCategoryRefundsVsNet`: Brüt gelir eksi kategori-özel `is_refund=true` iadeleri net tahakkuk geliriyle karşılaştırır; `is_refund=false` ters kayıt veya düzeltme varsa zorla `true` yapmaz, gerçek `VARIANCE` farkını raporlar.
  - `founderFundingExcludedFromRevenue: true`, `tenantGmvExcludedFromRevenue: true`, `linkedMeterEventsExcluded`.
- **Ek karşılaştırma modu:** `qtd` (çeyrek başından bugüne vs önceki çeyreğin eşdeğer günü).
- **Sıfır JS float finans matematiği:** `revenueByCustomer` sıralaması `Prisma.Decimal.comparedTo()` ile yapılır; arayüzde `AR - AP` farkı `BigInt` kuruş bazlı `diffMoneyDecimal()` ile hesaplanır.

## 3. Gerçek vs Test Veritabanı Sayıları (`fos-admin01` @ `127.0.0.1:55781`)

| Tablo | `freightos` (Gerçek Uygulama DB) | `freightos_test` (Test Fikstürleri) |
|---|---|---|
| `User` | **0** | 285 |
| `Organization` | **0** | 387 |
| `OrganizationMembership` | **0** | 182 |
| `Driver` | **0** | 40 |
| `BillingEntry` | **0** | 163 |
| `corp_journal_entries_v1` | **0** | 481 |
| `corp_invoices_v1` | **0** | 0 |
| `ServiceMeterEvent` | **0** | 3384 |
| `SupplierBill` | **0** | 6 |
| `admin_membership_history_v1` | **0** | 223 |
| Migration sayısı | **43/43** | **43/43** |

Gerçek uygulama veritabanı boştur; `/admin?section=analytics` çalışma anında `NO_DATA` + `EMPTY_LOCAL_DB · freightos` durumunu üretir.

## 4. Görsel İnceleme ve Düzeltmeler

- **İncelenen 4 viewport + durum ekran görüntüleri (`docs/screenshots/admin-08/` — Playwright UI fikstürü):**
  - `unified-analytics-1920x1080.png` (`1920×1080`)
  - `unified-analytics-1440x900.png` (`1440×1503`)
  - `unified-analytics-768x1024.png` (`768×1024`)
  - `unified-analytics-390x844.png` (`390×844`)
  - `mobile-drawer-390x844.png` (`390×844` — çekmece açık, 10 modülün tamamı görünür ve erişilebilir)
  - `unified-overview-demo-1440x900.png` (`1440×900` — birleşik operasyon terminali)
  - `unified-nodata-1440x900.png` (`1440×900` — boş yerel DB `NO_DATA` durumu)
- **Görsel denetimde yakalanıp kapatılan kusurlar:**
  1. `768×1024` / `390×844` kapalı kenar çubuğunun `transform` geçişi ortasında kalması → `visibility: hidden; pointer-events: none` ve kararlı geçiş kuralıyla kapatıldı.
  2. `Önc. yok` rozetinin `1440px` kartında 2 satıra sarılması → `.fa-delta-pill { white-space: nowrap; flex-shrink: 0; }`.
  3. `founder-analytics-view.tsx` `react-hooks/set-state-in-effect` uyarısı → `key={analyticsInitialTab}` ile tamamen temizlendi.

## 5. Test ve Güvenlik Doğrulaması

- **API (`tsc`, `eslint`, birim + entegrasyon):** **6/6 PASS** (`admin-02.unit`, `admin-03.unit`, `admin-fie-fix.unit`, `admin-06-founder-analytics.integration` — `qtd`, `marginReconciliation`, `financialReconciliation`, bayat MFA `403`, devre dışı admin `401` dâhil).
- **Web (`eslint`, `next build`):** **58/58** statik rota PASS (0 hata; 1 önceden var olan `maplibre-atlas.tsx` uyarısı).
- **Playwright E2E (`admin.spec.ts` + `admin-analytics.spec.ts`):** **5/5 PASS** (`8.8s`) — `/admin/analytics` yönlendirmesi, 10 kenar çubuğu modülü, 7 analitik sekmesi, 4 viewport + yatay taşma yok, mobil çekmece aç/kapa (`ESC`), marj mutabakatı, `NO_DATA`, `403`, sıfır API çağrılı demo izolasyonu.
- **Güvenlik:** Parametreli Prisma `$queryRaw`, `queryRawUnsafe` / `dangerouslySetInnerHTML` / `eval` yok, PII sızıntısı yok, `Cache-Control: private, no-store`.

## 6. Açık Kalan Üretim Bloklayıcıları (Kapsam Dışı Harici)

- Canlı ödeme/tahsilat sağlayıcısı ve doğrudan sürücü faturalama defteri (`DIRECT_DRIVER: UNAVAILABLE`, `ARPU: UNAVAILABLE`).
- Tarihsel `BillingEntry` MRR anlık görüntü tablosu (tarihsel SaaS churn/NRR/GRR `UNAVAILABLE`).
- Ticari canlı rota/trafik/hava API anahtarları (`BLOCKED_EXTERNAL_PROVIDER`).
- Gerçek müşteri/iş verisi yok ve hukuki/KVKK onayları beklemede (`LIVE_DATA_PRODUCTION_GATE=false`).

## 7. ADMIN-08-FIX — Bağımsız Denetim Düzeltmeleri (PR #76)

`codex/admin-final-console` dalında aynı **PR #76** güncellenerek bağımsız kaynak denetimindeki 7 kusur ve başlatıcı UX düzeltmesi kapatıldı:

1. **Segment filtresi (P1):** `q.segment` (`ALL`, `CARRIER`, `SHIPPER`, `FORWARDER`, `MULTI_ACTIVITY`) artık üyelik KPI'larına (`User`, `OrganizationMembership`, `roleDistribution`, `Organization`, `Driver`), büyüme/MAU/kohort sorgularına, `admin_membership_history_v1` sorgularına, gelir/gider muhasebe satırlarına (`revByAcct`, `expByAcct`, `refundRow`, `revTaxRows`, `revByOrgRows`, `revMonthly`, `expByMonthAcctRows`) ve abonelik metriklerine tutarlı biçimde uygulanır. `refundRow` nakit iadeleri (`1000`) ve `revByOrgRows` yalnızca ilgili segmentle eşleşen satırlara bağlanır; segment dışı atanmamış gelir/gider satırları `unallocatedPlatformRevenueExcludedBySegment` / `unallocatedPlatformExpensesExcludedBySegment` olarak ayrı raporlanır; tedarikçi/meter kapsamı `supplierAndMeterSegmentScope: 'PLATFORM_WIDE_UNSEGMENTED'` ile açıkça işaretlenir.
2. **Gider filtresi & SaaS birim ekonomisi (P1):** `unitEconomics` (`directCogs`, `otherOpex`, `smSpend`, `totalUnfilteredRev`, `totalUnfilteredExp`) filtrelenmemiş şirket geneli defter toplamından (`unfilteredCompanyLedger`) hesaplanır; `expenseCategory=5000`/`5100` sunum filtresi marjları bozmaz. `expenses.byAccount`, `byMonthByAccount`, `waterfall` ve `monthlyTrends` seçili filtreyle uyumludur.
3. **Gelir kategorisi filtresi (P1):** `SAAS` (`4000`), `USAGE` (`4100`) ve `OTHER` seçimlerinde `saasRevenue`, `usageRevenue`, `otherRevenue`, `recurringRevenue`, `nonRecurringRevenue`, `byAccount`, `byTaxBasis` ve `categoryRefunds` tutarlı hesaplanır. `grossMinusRefundsEqualsNet` artık filtrelendiğinde zorla `true` yapılmaz ve fark `'0.00'` olarak sabitlenmez.
4. **Para birimi ve müşteri sayıları (P1):** `subscriptions.activePaidOrgs` ve `freeOrgs` para biriminden bağımsızdır; `TRY`/`EUR`/`USD` değişimi müşteri sayısını değiştirmez. Para birimine özel sayım `activePaidOrgsInCurrency` olarak ayrıldı; `contractedMrr` ve `arr` kesinlikle tek para biriminde tutulur.
5. **Bağımsız finansal mutabakat (P1):** `cashIdentityHolds` artık formül totolojisi yerine Hesap `1000`'in bağımsız kapanış defter bakiyesini (`actualAccount1000LedgerBalance`) `opening + in - out` (`computedClosingCashBalance`) ile karşılaştırır ve `cash_date IS NULL` satırlarını (`unpostedCashDateLinesCount`) raporlar. `formulaIdentities` ile `independentReconciliations` ayrıştırıldı. **Gerçek bulgu:** `freightos_test` DB'sinde önceki testlerden kalma `cash_date IS NULL` (`Split immediate + deferred revenue` vb.) kayıtları olduğu bağımsız kontrol tarafından gerçekten tespit edildi ve `VARIANCE` olarak dürüstçe raporlandı; temiz `cashDate` eklenen kayıtlar `0.00` fark eklerken, testteki kasıtlı `cashDate: null` (`+25.00 TRY`) kaydı `unpostedCashDateLinesCount` değerini `+1`, farkı `+25.00` olarak artırır.
6. **Üyelik geçmişinde dahili admin dışlama (P2):** `historyMeta`, `churnByMonthRows` ve `historyPeriodRow` sorgularına `NOT (h.user_id::text = ANY(${internalArr}::text[]))` filtresi eklendi.
7. **Ön yüz yükleme ve bayat veri koruması (P2):** `founder-analytics-view.tsx` içinde `currentRequestKey` / `loadedKey` / `errorState` yapısı kuruldu. Her filtre değişiminde ve yeniden denemede anında `<SkeletonDashboard />` ve `"Filtreler uygulanıyor"` bandı gösterilir; önceki filtre sonuçları yeni filtreye aitmiş gibi gösterilmez; ağ/HTTP hatasında `data` ve `loadedKey` temizlenir (`"Eski veriler temizlendi"`).
8. **Başlatıcı Chrome düzeltmesi:** `infrastructure/admin-dev.ps1` (`START_ADMIN.cmd`) `-Demo` anahtarı eklendi ve Google Chrome'u doğrudan `http://localhost:3009/admin` (veya `?demo=1`) adresinde açacak şekilde güncellendi (varsayılan tarayıcı fallback'li). PowerShell AST sözdizimi doğrulandı.

### ADMIN-08-FIX Doğrulama Özeti

- **Migration eşitliği (salt okunur, `fos-admin01`):** `freightos = 43`, `freightos_test = 43`.
- **API:** `pnpm --filter api typecheck && pnpm --filter api exec tsc && pnpm --filter api lint` **PASS (0 hata)**.
- **Web:** `pnpm --filter web exec eslint src/app/admin/ && pnpm --filter web build` **PASS (0 hata, 1 önceden var olan `maplibre-atlas.tsx` uyarısı, 58/58 statik rota)**.
- **Birim + Entegrasyon (`freightos_test`):** **6/6 PASS** (`admin-02.unit`, `admin-03.unit`, `admin-fie-fix.unit`, `admin-06-founder-analytics.integration` — sıfır olmayan iade `+150.00 TRY`, `is_refund=false` ters kayıt `50.00 TRY VARIANCE`, `cashDate=null` `+25.00 TRY / +1 satır VARIANCE`, `ALL` vs `CARRIER`/`SHIPPER`/`FORWARDER`/`MULTI_ACTIVITY`, gider filtresinde sabit SaaS birim ekonomisi, `SAAS`/`USAGE`/`OTHER` gelir filtreleri, `TRY`/`EUR` para biriminden bağımsız `activePaidOrgs`, `admin_membership_history_v1` dahili admin dışlama, bayat MFA `403`, devre dışı admin `401`).
- **Playwright E2E (`admin.spec.ts` + `admin-analytics.spec.ts`):** **6/6 PASS** (4 viewport + mobil çekmece + `NO_DATA` + `403` + filtre değişiminde bayat veri engeli + ağ hatasında eski verinin temizlenmesi).
- **Gizli bilgi taraması:** `git diff` → `SECRET_SCAN_CLEAN`.

## 8. ADMIN-08-FIX2 — Bağımsız GitHub Denetimi Düzeltmeleri (PR #76)

`d619879` tabanından devam edilerek bağımsız GitHub denetimindeki 10 bulgunun tamamı kapatıldı:

1. **MRR marjı zaman tabanı (P1):** `computeSaasMetrics()` artık `periodMonths` (`computeExactPeriodMonths`, takvim ayı kesirli hesabı: `prev_full_month=1.0`, `mtd=dom/daysInMonth`, `qtd=tam+kısmi`, `last_12m=11+kısmi`) alır ve `directCogs` ile `operatingExpenses` değerlerini aylık eşdeğerine bölerek aylık MRR ile karşılaştırır (`timeBasis: 'MONTHLY_NORMALIZED'`). Tahakkuk marjı (dönem bazlı) ile MRR marjı (şirket geneli aylık normalize) kesinlikle ayrıldı.
2. **Nakit yakım hızı ve runway (P1):** `netBurnRate` ve `runwayMonths` dönem uzunluğuna göre aylık normalize edilir (`max(0, -(netCashFlow / periodMonths))`); `MTD`, `QTD` ve `last_12m` birim testleriyle doğrulandı.
3. **Birim ekonomisi kapsam tutarlılığı (P1):** `computeSaasMetrics()` içine yalnızca `COMPANY_WIDE` (`companyWideSubInputs`, `companyWideNewPayingCustomers`, filtrelenmemiş COGS/OPEX/S&M/nakit) gönderilir; segment filtresi abonelik tablosu ve `mrr` KPI kartını daraltırken birim ekonomisi açık `calculationScope: 'COMPANY_WIDE'` etiketiyle bozulmadan kalır.
4. **Nakit akışı kapsamı ve çok kurum iadeleri (P1):** `cashFlow.refunds` artık `corp_journal_lines_v1` (`account_code = '1000'`, `is_refund = true`, `is_founder_funded = false`, `cash_date` bazlı, join çoğalması yok) üzerinden `PLATFORM_WIDE` olarak hesaplanır; çok kurumlu tek fiş iadesi (`60 + 40 = 100`) çift sayılmaz (`+100.00`). Segment bazlı tahakkuk iadeleri `cashFlow.segmentScopedRevenueRefunds` altında ayrı raporlanır.
5. **CI entegrasyon test açığı (P1):** `dist/test/admin-06-founder-analytics.integration.test.js`, `scripts/test-database.cjs` sonuna `RUN_DB_INTEGRATION_TESTS: 'true'` ile eklendi. Test başlangıcında `NODE_ENV === 'test'` ve `pathname === '/freightos_test'` doğrulanır; CI'da `SECURITY_MFA_KEY` / `WEB_ORIGINS` eksikliğinde otomatik izole test anahtarı üretilir.
6. **Özel tarih aralığı yükleme (P2):** `period === 'custom'` iken iki tarih seçilmediğinde (`isWaitingForCustomDates`) veya başlangıç > bitiş olduğunda (`isInvalidCustomRange`) eski filtre verileri gizlenir, yeni istek atılmaz ve açık bekleme/hata bandı gösterilir.
7. **Dahili yönetici sayımı (P2):** `userTotals` (`total_registered`, `active_verified`, `disabled_accounts`, `unverified_accounts`) artık dahili adminleri dışlar; `internalAdminUsersExcluded` ve `isEmptyDb` semantiği tamamen hizalandı.
8. **Test izolasyonu (P2):** `admin-06-founder-analytics.integration.test.ts` `t.after(...)` içinde tüm değiştirilebilir test kayıtlarını (`FinanceEntry`, `Trip`, `FreightListing`, `Vehicle`, `Driver`, `BillingEntry`, `ServiceMeterEvent`, `SupplierBill`, `SecurityElevation`, `Session`) temizler, append-only denetim/defter/tarihçe kayıtlarını bozmaz ve `scripts/test-database.cjs` içinde en sonda çalışır.
9. **Başlatıcı DB adı doğrulaması (P2):** `infrastructure/admin-dev.ps1` `Check-IsolatedDatabaseEnv` içinde `$uri.AbsolutePath -eq '/freightos'` kontrolü eklendi (`/freightos_test` ve farklı DB adları reddedilir).
10. **Dokümantasyon (P2):** Bölüm 2'deki eski `cashIdentityHolds` formül özdeşliği açıklaması bağımsız Hesap `1000` defter mutabakatı, `formulaIdentities` ve gerçek `VARIANCE` davranışı ile düzeltildi.

## 9. ADMIN-08-FINAL-CLOSURE — Faaliyet Bazlı Nakit Yakım Hızı ve Final Kapanış (PR #76)

`7511b189` bağımsız denetiminde tespit edilen son P1 kusur kapatıldı:

- **Finansman hariç faaliyet net nakit akışı (`operatingNetCashFlow`):** `admin-founder-analytics.ts` içinde `cashRow` toplam Hesap `1000` nakit akışını (`cashFlow.netCashFlow`, açılış/kapanış ve Hesap `1000` bağımsız defter mutabakatı) **değiştirmeden** korurken, fiş bazlı CTE (`entry_cash`) ile yalnızca `1000` ve `2800`/`3000` hesaplarının aynı fişte aynı nakit yönüyle kesişen tutarı (`financingCashInflow`, `financingCashOutflow`, `financingNetCashFlow`) ayrıştırılır.
  - Kurucu fonlama girişi (`DR 1000 / CR 2800`) faaliyet nakdine **eklenmez** ve yakım hızını maskelemez.
  - Finansman geri ödemesi (`DR 2800 / CR 1000`) faaliyet yakımını **şişirmez**.
  - Nakit dışı borç-sermaye dönüşümü (`DR 2800 / CR 3000`) nakit ve yakım hesabını **etkilemez**.
  - Kurucu fonlu nakit gider (`DR 5000 / CR 1000`, `is_founder_funded=true`) faaliyet yakım hızına **dâhil edilir**.
- **SaaS `netBurnRate` ve `runwayMonths`:** `computeSaasMetrics()` artık `operatingNetCashFlow` alır; `calculationScope: 'COMPANY_WIDE'`, `timeBasis: 'MONTHLY_NORMALIZED'`, `operatingNetCashFlow` ve `financingNetCashFlowExcluded` açıkça döndürülür.
- **Entegrasyon regresyonu (`GBP`):** Toplam nakit akışı `+5.000,00 GBP` (kurucu fonlaması `+10.000`, geri ödeme `-2.000`, nakit dışı dönüşüm `0`, faaliyet gideri `-3.000`) iken faaliyet net nakdi **`-3.000,00 GBP`**, yakım hızı **pozitif** (`3000 / periodMonths`) ve runway `closingBalance / netBurnRate` olarak doğrulandı.
- **Kapsam:** `ADMIN-01` → `ADMIN-08` tamamı bu final PR #76 ile `main` dalına squash-merge edilmek üzere kapatılır; `LIVE_DATA_PRODUCTION_GATE=false`, üretim/dağıtım ve PR `#67`/`#68` kapsam dışıdır.
