# ADMIN-07 · Founder Analytics & Financial Command Center

- **Dal / Yığın:** `codex/admin-06-founder-analytics` (**stacked draft PR #73**) → taban: **PR #72** (`codex/admin-05`, `4f45ef8`).
- **Rota:** `/admin/analytics` · **API:** `GET /api/v1/admin/founder-analytics` (`schemaVersion: founder-analytics-v2`).
- **Migration eşitliği:** **43/43** (ek migration gerekmedi; mevcut checksum'lar ve `202612310001_admin_06_membership_history` korundu).
- **Karar:** Yerel geliştirme & inceleme **GO** · Üretim/Pilot Yayını **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`).

## 21st.dev Tasarım Altyapısı ve Yeniden Tasarım

- Mevcut Antigravity oturumunda resmi **21st.dev MCP** (`21st`) kurulu ve doğrulanmış olarak erişilebilir durumdadır.
- Yapılan aramalardan (`admin dashboard`, `KPI card`, `filter toolbar`, `chart container`, `data table`, `donut`) **`Charts & KPI Cards` (id `33507`, Layro UI System)** referans alınarak (ek `recharts` bağımlılığı eklemeden!) FreightOS koyu tasarım token'larına (`packages/design-tokens/tokens.css`) uyarlandı:
  - Sabit polariteli değişim rozetleri (`goodDirection: 'up' | 'down'`; gider artışı kırmızı, düşüşü yeşil).
  - KPI kartları içinde satır içi SVG sparkline trend çizgileri.
  - Sabit seri renk slotları (`--fa-s1..--fa-s5`), ince 2px çizgiler, yuvarlatılmış çubuklar, gradient alan dolguları ve dinamik konumlanan hover ipuçları.
  - Her kartezian grafikte erişilebilir **`sr-only` veri tablosu** yedeği ve `prefers-reduced-motion` destekli iskelet yükleyici.
  - Formül enjeksiyonuna (`=`, `+`, `-`, `@`, tab, CR) karşı korumalı aggregate-only CSV dışa aktarımı.
- **7 Sekmeli Komuta Merkezi:** `Genel Bakış`, `Üyelik & Müşteriler`, `Gelir`, `Giderler & Maliyet`, `Nakit Akışı`, `Alacak & Borç`, `Veri Kalitesi & Metodoloji`.

## Bağımsız Denetim Bulgularının Kapatılması

| Bulgu | Çözüm |
|---|---|
| **A. Sahte vs gerçek veri** | `environment` bloğu (`databaseName`, `datasetClassification`, `isEmptyLocalDb`, `liveProductionGate: false`) ve `NO_DATA` durumu eklendi. İzole yerel uygulama veritabanı (`fos-admin01 / freightos`) salt okuma sorgusuyla **boş** doğrulandı (`0` kullanıcı, `0` kurum, `0` yevmiye). `freightos_test` yalnızca önceki entegrasyon testlerinden kalan test fikstürlerini içerir (`285` kullanıcı, `387` kurum, `182` üyelik, `481` yevmiye). |
| **B. Üyelik ve segment tutarsızlığı** | `membership.reconciliation` eklendi: ayrık kurum toplamı (`carrierOnly + shipperOnly + forwarderOnly + multiActivity + unclassified === totalOrganizations`), `CARRIER` içi `OWNER`/`ADMIN`/`DISPATCHER` ve tekil birleşim (`fleetManagersUnion`), `nonCarrierManagers`, `usersWithMultipleRoles` ve `orgsWithoutActiveMembers` matematiksel olarak ayrıştırılır. `Rol Dağılımı` donut etiketi `ROL TOPLAMI` olarak düzeltildi. |
| **C. Tarihsel doğruluk** | `admin_membership_history_v1` başlangıç tarihi (`historyAvailableFrom`) öncesindeki aylar `beforeHistoryCoverage: true` olarak işaretlenir ve büyüme/churn değerleri `null` (`UNAVAILABLE`) döndürülür. |
| **D. Grafik dönem tutarlılığı** | `last_12m`, `yoy` ve `custom` aralıklarında istenen tüm aylar (sıfır aktiviteli aylar dahil, en fazla 60 ay) eksiksiz döndürülür. |
| **E. Ekran görüntüsü ve viewport doğrulaması** | `1440×900`, `1920×1080` ve `390×844` görünümlerinde `window.innerWidth × window.innerHeight`, yatay taşma olmaması (`scrollWidth <= innerWidth`), para birimi senkronizasyonu (`EUR` seçiliyken `€` gösterimi) ve gerçek PNG piksel boyutları doğrulandı. |

## Backend ve Muhasebe İyileştirmeleri (`admin-founder-analytics.ts`)

- **`yoy` karşılaştırma modu** (`mtd`, `prev_month_equiv`, `prev_full_month`, `yoy`, `last_12m`, `custom`) ve `profitability` (YTD P&L, YTD nakit, tahakkuk gelir marjı, modellenmiş başabaş, kârlılık şelalesi `waterfall`).
- **`revenue.bySource`**, **`revenue.byCustomer`** (anonim `org-<8char>`), **`revenue.grossRevenueTotal`**, **`revenue.recurringRevenue` / `nonRecurringRevenue`**, ve **`revenueCategory` filtre tutarlılığı** (`attributionCoveragePct` artık kategori filtresiyle tutarlı; `>100%` olmaz).
- **`expenses.bySupplier`**, **`expenses.byMonthByAccount`**, **`expenses.paidVsUnpaid`**, ve `costNature` (`FIXED_OR_MIXED` / `VARIABLE`).
- **`coverage.otherCurrenciesBreakdown`**: `TRY`, `EUR`, `USD`, `GBP` satırları kesinlikle birbirinden izole tutulur; güvenilir FX kuru olmadan toplanmaz.
- **Üyelik analitiği:** `newVsReturningByMonth`, `cohortRetention` (gerçek `User` + `AuditLog.LOGIN_SUCCEEDED`), `driverProfilesByMonth`, `churnByMonthRows` ve 20 temel üyelik KPI’sı + 6 açık metodoloji tanımı.
- **Görsel / Kod İnceleme Düzeltmeleri:**
  1. `.fa-badge.env` Türkçe büyük harf hatası (`FREİGHTOS` → `freightos`) `text-transform: none` ile kapatıldı.
  2. `formatCompactMoney` negatif işareti para birimi sembolünün önüne alındı (`-₺900`, `-₺600`).
  3. `GroupedBarChart` Y-ekseni `0` / negatif etiket çakışması kapatıldı.
  4. `WaterfallChart` ESLint `react-hooks/immutability` hatası `reduce()` ile giderildi.
  5. `1440px` filtre çubuğu ve güncellik damgası tek satıra hizalandı.

## Yerel Veritabanı Durumu (Salt Okuma Doğrulaması — `fos-admin01` @ `127.0.0.1:55781`)

| Tablo | `freightos` (Uygulama DB) | `freightos_test` (Test DB Fikstürleri) |
|---|---|---|
| `User` | 0 | 285 |
| `Organization` | 0 | 387 |
| `OrganizationMembership` | 0 | 182 |
| `Driver` | 0 | 40 |
| `BillingEntry` | 0 | 163 |
| `corp_journal_entries_v1` | 0 | 481 |
| `corp_invoices_v1` | 0 | 0 |
| `ServiceMeterEvent` | 0 | 3384 |
| `SupplierBill` | 0 | 6 |
| `admin_membership_history_v1` | 0 | 223 |
| Migration sayısı | **43/43** | **43/43** |

> [!NOTE]
> `freightos_test` içindeki sayılar önceki entegrasyon testlerinin bıraktığı sentetik test fikstürleridir; **gerçek FreightOS müşteri verisi değildir**. Gerçek uygulama veritabanı (`freightos`) boştur ve bu nedenle `/admin/analytics` çalışma anında `NO_DATA` durumunu gösterir.

## Doğrulama Özeti

- **API Typecheck & Compile (`tsc --noEmit` + `tsc`):** PASS (0 hata).
- **API Lint (`eslint src test`):** PASS (0 hata, 0 uyarı).
- **Web Typecheck & Build (`next build`):** PASS (**58/58** statik rota).
- **Web Analytics Lint (`eslint src/app/admin/analytics/`):** PASS (0 hata, 0 uyarı).
- **Entegrasyon Testi (`freightos_test`):** `admin-06-founder-analytics.integration.test.js` **PASS** (`auth`, `401/403`, eksik allowlist, bayat MFA `403`, devre dışı admin `401`, `reconciliation`, `last_12m` 12 nokta, `yoy`, `waterfall`, `otherCurrenciesBreakdown`, `bySource`, `byCustomer`, `bySupplier`, `revenueCategory` filtre tutarlılığı, GMV/kurucu fonlaması ayrımı, çift sayım engeli).
- **Playwright E2E (`tests/e2e/admin-analytics.spec.ts`):** **3/3 PASS** (`6.3s`) — `1440×900`, `1920×1080`, `390×844` yatay taşma yok, `NO_DATA` ve `403` doğrulandı.
- **Güvenlik Denetimi:** Parametreli Prisma `$queryRaw`, `queryRawUnsafe`/`dangerouslySetInnerHTML`/`eval` yok, PII sızıntısı yok, `Cache-Control: private, no-store`.
- **Ekran Görüntüleri (`docs/screenshots/admin-07/` — Playwright UI Fikstürü, gerçek iş verisi değildir):**
  - `overview-1440x900.png` (`1440×1471`)
  - `membership-1440x900.png` (`1440×2026`)
  - `cashflow-1440x900.png` (`1440×1635`)
  - `overview-1920x1080.png` (`1920×1080`)
  - `overview-390x844.png` (`390×844`)
  - `empty-nodata-1440x900.png` (`1440×900`)

## Açık Kalan / `UNAVAILABLE` Göstergeler ve Üretim Bloklayıcıları

- **Doğrudan sürücü ödemeleri (`DIRECT_DRIVER`):** `UNAVAILABLE` (sürücü bazlı gelir defteri yok).
- **`ARPU`:** `UNAVAILABLE` (tekil ödeyen kullanıcı defteri yok; `ARPA` yerine konmaz).
- **Tarihsel MRR anlık görüntüleri / Churn / NRR / GRR / Tahmini gelir:** `UNAVAILABLE` (`BillingEntry` tarihsel anlık görüntü tablosu ve kalibre tahmin modeli yok).
- **Pazaryeri komisyonları:** `NO_DATA` (kayıtlı komisyon yevmiyesi yok).
- **Üretim bloklayıcıları:** Canlı ödeme/tahsilat sağlayıcısı yok, ticari rota/trafik/hava anahtarları (`BLOCKED_EXTERNAL_PROVIDER`), canlı müşteri verisi yok (`LIVE_DATA_PRODUCTION_GATE=false`).
