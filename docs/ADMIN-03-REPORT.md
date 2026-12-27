# ADMIN-03 · İş ve Yönetim Merkezi Raporu

- **Dal / Bağımlılık:** `codex/admin-03` (taban: PR #69 `codex/admin-02`, HEAD `658d55229625d708b9664c7ed961efa5b6e9d610`, PR #66 üzerine yığılı). `main` dalına birleştirme, dağıtım veya kapı aktivasyonu yapılmadı.
- **İzole yerel ortam ve kalıcı önizleme başlatıcı:**
  - Başlatıcı: `D:\fos-admin\START_ADMIN.cmd` / `STOP_ADMIN.cmd` ([infrastructure/admin-dev.ps1](file:///D:/fos-admin/infrastructure/admin-dev.ps1))
  - Demo URL: `http://localhost:3009/admin?demo=1` (iş API çağrısı yapmaz)
  - Canlı (MFA) URL: `http://localhost:3009/admin` (API `127.0.0.1:35781`, PostGIS `fos-admin01` `127.0.0.1:55781`; ana uygulama portu `3000` korunur; port çakışmasında ilgisiz süreç kapatılmaz)
- **Uygulanan yeni ileri migration:** `202612270001_admin_03_management` (önceki tüm migration checksum'ları korunmuştur).

## Kapatılan P0 Denetim Bulguları (`A03-01` .. `A03-09`)

- **A03-01/08 (SaaS metrikleri):** [admin-saas-metrics.ts](file:///D:/fos-admin/apps/api/src/admin-saas-metrics.ts) abonelik sayısı yerine tekil `organizationId` ve ayrı tekil `payingUserId` kullanır; `ARPU` asla `ARPA` ile değiştirilmez (`DISTINCT_PAYING_USERS_UNKNOWN` → `UNAVAILABLE`). `contractedMrr`, `recognizedRevenue` ve `cashCollected` ayrıştırıldı; ücretsiz Solo/pilot ve iadeler işlendi; `LTV`, `runwayMonths` ve `breakEvenCustomers` `modeled: true` olarak etiketlendi.
- **A03-02 (Kurumsal defter bütünlüğü):** `corp_period_locks_v1` (kilitli dönem yazım engeli), `corp_invoices_v1`, `corp_deferred_schedules_v1` (yıllık peşin ödemeler için aylık otomatik gelir tahakkuk planı), DB commit anında ertelenebilir denge tetikleyicisi (`corp_je_balance_trg_v1`), pozitif FX kaynak doğrulaması (`corp_je_fx_provenance_check`), SHA-256 `payload_hash` çakışma reddi (`409 IDEMPOTENCY_CONFLICT`) ve açılış / dönem hareketi / kapanış bakiye ayrımı tamamlandı.
- **A03-03 (Ayrı en az ayrıcalıklı yetkiler):** [admin-auth.ts](file:///D:/fos-admin/apps/api/src/admin-auth.ts) üzerinden `FINANCE_READ`, `FINANCE_WRITE`, `FINANCE_APPROVE`, `DOMAIN_EVENTS`, `JOBS`, `PLATFORM_ANALYTICS` ve `MANAGEMENT` ayrıldı; küresel kapsamlar boş env durumunda **fail-closed** (`403`) döner, genel `BILLING_ADMIN_USER_IDS` izni bu yolları açmaz. Çağıranın kendi `isDemo`/`isTest` beyanı reddedilir.
- **A03-04/05 (Otomatik yakalama ve arka plan işçisi):** `User`, `Organization`, `Vehicle` ve `MarketplaceListing` için doğrudan PostgreSQL `LIVE_TRANSACTIONAL` yakalama tetikleyicileri eklendi. [fie-outbox-worker.ts](file:///D:/fos-admin/apps/api/src/fie-outbox-worker.ts) `pg_try_advisory_xact_lock` ile güvenli periyodik `processFieOutbox` çalıştırır (test ortamında otomatik kapalı).
- **A03-06 (Eski veri temizliği):** Desteklenmeyen eski `PICKED_UP`/`PARTIAL_DELIVERY`/`DELIVERED` miktarları `EXPLICIT_CORRECTION` ile `UNKNOWN`/`NULL` olarak temizlendi ve etkilenen günlük kovalar outbox kuyruğuna alındı.
- **A03-07 (Gizlilik):** Platform özetinde serbest metin `q` araması (`400 FREE_TEXT_PROBE_BLOCKED`) ve `day`/`week`/`district`/`osb` kırılımları kapatıldı; metrik/aşama bazında `k >= 5` ve tam bastırılan sayı gizleme korundu.
- **A03-09 (Sınırlı yerel benchmark — [benchmark-admin-03.cjs](file:///D:/fos-admin/scripts/benchmark-admin-03.cjs)):** 200 ilan → alım + tetikleyici + outbox: **`130 ms`**, 20 günlük kova yenileme: **`79 ms`**, rollup sorgusu: **`8 ms`** (`Aggregate`).

## ADMIN-03 Yönetim Çalışma Alanları

- API ([admin-management.ts](file:///D:/fos-admin/apps/api/src/admin-management.ts)): `profiles-360` (tekil kullanıcı vs rol ataması), `goals`, `decisions`, `recommendations` (gerçek DB verisinden kural tabanlı öneriler), izole `scenarios` (gerçek defteri asla değiştirmez), `feature-requests`, `saved-views` ve `reports` (`internal_only = true`, dış gönderim kapalı).
- Arayüz ([management.tsx](file:///D:/fos-admin/apps/web/src/app/admin/management.tsx), [page.tsx](file:///D:/fos-admin/apps/web/src/app/admin/page.tsx)): `Simülatör`, `Kararlar`, `Raporlar` sekmeleri ve `Kullanıcılar`/`Finans`/`Ürün` entegrasyonları; World Monitor koyu tema korundu.

## Doğrulama Sonuçları

- Migration: **38/38** (`freightos` ve `freightos_test`).
- `pnpm build`, `pnpm typecheck`, `pnpm lint`: **Geçti** (0 hata; 1 önceden mevcut `location.assign()` uyarısı).
- `pnpm test`: Worker **3/3**, API unit **192/192 geçti** (`admin-03.unit.test.ts` dahil).
- Hedefli entegrasyon: **4/4 geçti** (`security`, `admin-fie-fix`, `admin-02`, `admin-03`).
- Playwright E2E (`tests/e2e/admin.spec.ts`): **2/2 geçti**.
- Sentetik görsel kanıtlar: `docs/screenshots/admin-03/1920x1080-admin03-overview.png`, `1440x900-admin03-simulator.png`.

## Açık Blokajlar / Sınırlar

- Canlı abonelik/tahsilat verisi olmadığından üretim SaaS metrikleri ve `subscriptionStatus` dürüstçe `UNAVAILABLE` kalır.
- Harici rapor gönderimi (`externalSendingBlocked = true`), ticari fiyatlama ve `LIVE_DATA_PRODUCTION_GATE=false` kapalıdır.
- Diğer uzun entegrasyon ve backend Playwright paketleri bu oturumda yeniden çalıştırılmadı.
