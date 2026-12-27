# ADMIN-06 · Kurucu Analitik ve Platform Finans Komuta Merkezi

- **Dal / Yığın:** `codex/admin-06-founder-analytics` (**stacked draft PR #73**) → taban: **PR #72** (`codex/admin-05`, HEAD `4f45ef8`, Quality **2/2 `SUCCESS`**: `51884096346`, `51884102793`).
- **İleri migration:** `202612310001_admin_06_membership_history` (43/43 migration eşitliği; uygulanmış checksum'lar korundu; değişmez `admin_membership_history_v1` ve `JOINED`/`ROLE_CHANGED`/`LEFT` tetikleyicileri + `BASELINE_SNAPSHOT` dolgu).
- **Rota:** `/admin/analytics` (`GET /api/v1/admin/founder-analytics`) — operasyonel `/admin` ekranından doğrudan **`Founder Analytics`** bağlantısı eklendi.
- **Karar:** Yerel geliştirme & inceleme **GO** · Üretim/Pilot Yayını **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`).

## Güvenlik ve Yetkilendirme

- Aktif, doğrulanmış, taze MFA yükseltmeli yönetici + `requireTrustAdmin` + **her iki** açık izin listesi (`PLATFORM_ANALYTICS_ADMIN_USER_IDS` ve `ADMIN_FINANCE_READ_USER_IDS`) zorunludur (eksik yapılandırmada fail-closed `403`, `SecurityEvent` denetim izi).
- Yanıtlar `Cache-Control: private, no-store` taşır; e-posta, parola özeti, isim veya kişisel tanımlayıcı **asla** döndürülmez.
- Dahili yöneticiler açık env yapılandırması ile müşteri edinim metriklerinden hariç tutulur; e-posta alan adından demo/test tahmini yapılmaz.

## Uygulanan Backend ve Muhasebe Kuralları

- **Üyelik ve Segmentler (`User`, `Organization`, `OrganizationMembership`, `Driver`, `AuditLog`):** Aktif tekil üye (`COUNT(DISTINCT userId)`), devre dışı ve doğrulanmamış hesapların hariç tutulması, çoklu üyelik tekilleştirme, örtüşen `CARRIER`/`SHIPPER`/`FORWARDER`/`MULTI_ACTIVITY` açıklaması, `OWNER`/`ADMIN`/`DISPATCHER ∈ CARRIER` türetilmiş filo yöneticileri, `DRIVER` hesabı ile `Driver` profil sayısı ayrımı, `MAU`/`WAU` (`LOGIN_SUCCEEDED`).
- **Resmî Gelir / Gider (`corp_journal_entries_v1` / `corp_journal_lines_v1`):** `4000`/`4100` (`credit - debit`), `5000–5400` (`debit - credit`), iade/ters kayıt desteği, yıllık peşinatlar için `2400` ertelenmiş gelir ayrımı, kurucu fonlaması (`2800`/`3000`, `is_founder_funded = true`) ve kiracı GMV/`FinanceEntry` kesin hariç tutma. Kurucu fonlu giderler işletme giderine dâhil edilir.
- **Nakit Akışı:** Hesap `1000` ve `cash_date` bazlı açılış/giriş/çıkış/net/kapanış, kurucu finansmanı ayrımı ve `corp_invoices_v1` alacak/borç yaşlandırma kovaları.
- **Abonelikler (`BillingEntry`):** En güncel aktif dönem (`yıllık / 12`), ücretsiz `solo`/`pilot`/`trial`/sıfır tutar hariç, `BillingCatalog` tahsilat değildir, `ARPU` `UNAVAILABLE` (asla `ARPA` yerine konmaz).
- **Maliyet ve Çift Sayım Engeli (`ServiceMeterEvent`, `SupplierBill`):** SQL düzeyinde tam toplama (2.000/50 satır sınırı yok); `billReference` bağlı olaylar birleşik toplamdan hariç tutulur; bilinmeyen maliyet (`costMinor IS NULL`) sessizce `0` yapılmaz.
- **Para Birimi İzolasyonu ve Hassasiyet:** `Prisma.Decimal` + PostgreSQL `NUMERIC`/`BigInt`; `TRY`/`EUR`/`USD`/`GBP` sessizce karıştırılmaz.
- **Karşılaştırmalı İnceleme #1 Bulguları (Düzeltildi):**
  1. `revMonthly` içinde `is_founder_funded = false` genel `WHERE` koşulunun kurucu fonlu giderleri trendden düşürmesi düzeltildi (`CASE WHEN a.account_type = 'REVENUE' AND e.is_founder_funded = false`).
  2. `queryPeriodLedger` `LEFT JOIN` para birimi sızıntısı (`999 EUR`'nun `TRY` toplamına girmesi) entegrasyon testiyle yakalanıp `CASE WHEN e.id IS NOT NULL` ile kapatıldı.
  3. `founderFinancing` hesabında dengeli girişte borç/alacak sıfırlanması yakalanıp yalnızca `2800`/`3000` finansman hesapları üzerinden hesaplandı.

## Frontend (`/admin/analytics`) ve Görsel Kanıt

- Sıfır yeni bağımlılık: erişilebilir, duyarlı SVG/CSS grafik bileşenleri (`charts.tsx`, `analytics.css`, `page.tsx`).
- **12 KPI Kartı** (güncel, önceki, mutlak/yüzde değişim, durum rozeti ve kaynak).
- **12 Bağımsız Grafik:** (1) Gelir vs Gider ve Net, (2) Nakit Akışı, (3) Üye Büyümesi ve MAU, (4) Rol Dağılımı, (5) Kurum Segment Dağılımı, (6) Segmente Göre Gelir, (7) Gelir Bileşimi, (8) Gider Dağılımı (`5000–5400`), (9) Hizmet Maliyet Analizi, (10) MRR/ARR (Segment), (11) Müşteri Hunisi, (12) Alacak & Borç Yaşlandırma.
- **Detay Tabloları, Veri Kalitesi Öz-Denetimi ve Metodoloji** bölümü; senkronize filtreler (dönem, özel tarih, para birimi, kırılım, segment, trend metriği, yenileme).
- **Ekran Görüntüleri:** `docs/screenshots/admin-06/analytics-desktop.png`, `docs/screenshots/admin-06/analytics-mobile.png`.
- **Karşılaştırmalı İnceleme #2 Bulguları (Düzeltildi):** `current` yaşlandırma etiket kırpılması (`/^\d{4}-\d{2}$/` kontrolü), Grafik 12 yükseklik oranı (`maxHeight: 230`), Grafik 1 sağ etiket kenar boşluğu (`padR: 24`) ve detay tablolarının sağdan kırpılmaması için tam genişlikli tek sütun düzeni (`.fa-table-grid { grid-template-columns: 1fr; }`, `font: 11px`, `padding: 6px 9px`).

## Yerel Veritabanı Durumu (`D:/fos-admin`, `freightos` @ `55781`)

- İzole yerel `freightos` veritabanı **boştur** (`0` kullanıcı, `0` kurum, `0` üyelik, `0` sürücü, `0` abonelik, `0` yevmiye, `0` meter olayı, `0` tedarikçi faturası). Tüm ekran görüntüleri izole Playwright mock yanıtlarıyla alınmıştır; gerçek DB boş olduğunda tüm grafikler dürüst `UNAVAILABLE`/boş durum gösterir.

## Doğrulama Özeti

- **Migration:** **43/43** eşit (`freightos` ve `freightos_test`, Docker `fos-admin01`).
- **Build / Typecheck / Lint:** `pnpm build` (web 58/58 statik rota), `pnpm typecheck` (12/12), `pnpm lint` (0 hata; web'de 2 önceden var olan uyarı) **PASS**.
- **Python gateway (`test_gateway_audit.py`, *stub actor*):** **12/12 PASS**.
- **Birim testleri:** worker **3/3**, API unit **192/192 PASS**.
- **11 hedefli paket (30/30 alt test):** `ld02-custom-valhalla.unit` **4/4**, `routing.unit` **15/15**, `admin-06-founder-analytics` **1/1**, `admin-05-fix` **1/1** (`F01..F33`), `admin-05..02` **4/4**, `admin-fie-fix` **1/1**, `security` **1/1**, `sprint-fix-04-closure` **3/3** (gerçek yerel Valhalla 3.9.3 testi).
- **Playwright E2E:** `tests/e2e/admin.spec.ts` + `tests/e2e/admin-analytics.spec.ts` **4/4 PASS** (`6.7s`; cila sonrası `admin-analytics.spec.ts` **2/2 PASS**).
- **Başlatıcı & port koruma:** `admin-dev.ps1 start -NoBrowser` → `STATUS_ADMIN.cmd` → çift `stop` **PASS** (`3000`/`3001` korundu).
- **Gizli bilgi taraması:** `NO_SECRET_MATCHES`.

## Açık Kalan / `UNAVAILABLE` Metrikler ve Üretim Bloklayıcıları

- **Doğrudan sürücü bazlı gelir (`DIRECT_DRIVER`):** `UNAVAILABLE` (gerçek sürücü faturalama defteri yok).
- **`ARPU`:** `UNAVAILABLE` (tekil ödeyen kullanıcı defteri yok; `ARPA` yerine konmaz).
- **Churn / NRR / GRR / Tahmini gelir:** `UNAVAILABLE` (geçmiş abonelik MRR anlık görüntü tarihçesi ve kalibre tahmin modeli yok).
- **Üretim bloklayıcıları:** Canlı ödeme/tahsilat sağlayıcısı yok, ticari HERE/PTV canlı yanıtı (`BLOCKED_EXTERNAL_PROVIDER`), canlı GPS/trafik/hava, hukuki/KVKK onayları ve `DEFERRED_LOCAL_BENCHMARK`.
