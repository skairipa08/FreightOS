# ADMIN-05 · Bağımsız Denetim ve Sürüm Kapanış Raporu

- **Dal / PR Yığını:** `codex/admin-05` → taban: **PR #71** (`codex/admin-04`, `c48bc52521ef5a0bc1f566695a6ba9994faf35d2`) ← **PR #70** (`codex/admin-03`, `b3d1ace`, CI Quality: 2/2 `SUCCESS`) ← **PR #69** (`codex/admin-02`, `658d552`) ← **PR #66** (`codex/admin-01`, `1f67edf`, CI Quality: 2/2 `SUCCESS`).
- **Not:** `main` dalına birleştirme, dağıtım, ücretli servis veya sürüm kapısı aktivasyonu **yapılmamıştır**.
- **Yeni ileri migration:** `202612290001_admin_05_audit_closure` (önceki tüm migration checksum'ları korunmuştur).

## Açık Karar: GO / NO-GO

| Kapsam | Karar | Gerekçe |
|---|---|---|
| **Yerel Admin Kabulü (`localhost:3009` / izole DB `55781`)** | **KOŞULLU GO** | Tüm P0 regresyon düzeltmeleri (`A05-01..06`, `A05-10`), `40/40` migration, `build`/`typecheck`/`lint`, `192/192` birim, `6/6` admin entegrasyon ve `2/2` admin Playwright E2E testleri geçti. PR #71 ve PR #72 GitHub CI sonuçlarının tamamlanması izlenmelidir. |
| **Üretim / Pilot Yayını (`LIVE_DATA_PRODUCTION_GATE`)** | **NO-GO** | Canlı ticari GPS, PTV/HERE ücretli kamyon rotası, canlı yol trafik/hava sağlayıcısı, canlı kurumsal abonelik/tahsilat verisi, harici rapor e-posta onayı ve hukuki/KVKK onayları kapalı/eksiktir (`UNAVAILABLE` / `DISABLED`). |

## Kapatılan Bulgular (`A05-01` .. `A05-10`)

| Kod | Önem | Durum | Yapılan Düzeltme ve Kanıt |
|---|---|---|---|
| **A05-01/02** | P0 | **Implemented** | `GET /api/v1/admin/geospatial/segments` artık depolanmış gerçek `RouteSnapshot` satırlarını (`totalDistanceKm > 0`, `providerId`, `dataSourceKind`, `passageKind: 'PLANNED_ROUTE_SNAPSHOT'`) rızalı GPS'ten ayrı döndürür; canlı yol trafiği `UNAVAILABLE_NO_LICENSED_LIVE_FEED`. |
| **A05-03** | P0 | **Implemented** | `signals` ardışık kapalı ay sürekliliğini (`isConsecutiveMonth`) ve kronolojik out-of-sample MAE backtestini doğrular. UI tahmini artık sayfalanmış `data.rows` yerine tam `data.seasonality` dizisini kullanır ve `hasSuppressedData` / `truncated` / `freshnessState !== 'FRESH'` durumunda bastırılır. |
| **A05-04** | P0 | **Implemented** | `cpie-calibration` güvenli regex doğrulamalı JSON sayısal dönüşümü kullanır, vergi tabanı (`taxBasis`) eşleşmesini doğrular ve bozuk/eksik kayıtları `excludedMalformedCount` olarak ayırır. `corp_check_line_period_lock_v1` artık `UPDATE`/`DELETE` işlemlerinde **hem `OLD.entry_id` hem `NEW.entry_id`** kontrol eder. |
| **A05-05** | P0 | **Implemented** | `202612290001_admin_05_audit_closure` ile `ade_capture_bid_v1`, `ade_capture_booking_v1`, `ade_capture_trip_v1` ve `ade_capture_meter_v1` ilişkili `MarketplaceListing.terms->>'isDemo'`, `Trip.snapshot->>'isDemo'` ve `ServiceMeterEvent.metadata/source` üzerinden gerçek `is_demo`/`is_test` bilgisini taşır. |
| **A05-06** | P0 | **Implemented** | `processFieOutbox` her kova yenilemesini PostgreSQL `SAVEPOINT sp_outbox_job` sınırında çalıştırır; tek bir hatalı kova tüm işlemi bozmadan `FAILED` + `attempts` + `last_error` olarak kaydedilir. `FieOutboxWorker` yakalanan hataları `fie_pipeline_status_v2.last_error` alanına yazar. |
| **A05-07/08** | P1 | **Partial** | `Simülatör`, `Kararlar`, `Raporlar`, `profiles-360`, hedefler, öneriler ve MapLibre GL v5 (`3D`, `Marmara/TR/AB`, KGM 2026 köprü/gişe, çift ekran sync) çalışır durumdadır; canlı GPS oynatma, kabul edilmiş vs teklif fiyat karşılaştırmalı endeks ve otomatik zamanlanmış dış gönderim **Blocked / Partial** bırakılmıştır. |
| **A05-09** | P1 | **Implemented** | `admin-dev.ps1` devralınan `DATABASE_URL` ortam değişkenini temizler (`.env` otoriterdir) ve `Test-OwnedProcess` boş olmayan `createdAt` + `commandLine` + `worktree` eşleşmesi zorunlu kılar. `D:\FreightOS\STATUS_ADMIN.cmd` ana `3000` portunu bozmadan doğrulandı; çift `stop` idempotent çalıştı. |
| **A05-10** | P0 | **Implemented** | `platform-overview` sorgusu `LIMIT (cap + 1)` ile gerçek `truncated` bayrağını döndürür; `suppressedCells` ve `suppressedListings` değerleri `null` tutulur; serbest metin `q` ve ince coğrafi kırılım kapalıdır. |

## Kapsam Matrisi (`Implemented` / `Partial` / `Blocked`)

| Alan | Durum | Not |
|---|---|---|
| Güvenlik, MFA, ayrı yetkiler (`admin-auth.ts`) | **Implemented** | Fail-closed, denetim izi, çapraz kurum `404` |
| Değişmez olay tarihçesi & `k >= 5` gizlilik | **Implemented** | `fie_lifecycle_events_v2`, `fie_bucket_rollup_v3`, `platform_privacy_audit_v2` |
| 128 alt kategorili TR ürün + araç/treyler taksonomisi | **Implemented** | Sürümlü sözlük geçmişi dahil |
| Kurumsal çift taraflı muhasebe (GMV'den ayrı) | **Implemented** | `OLD`/`NEW` dönem kilidi, `cash_date` açılış, `2400` ertelenmiş plan |
| Adil FIFO outbox işçisi & `SAVEPOINT` kurtarma | **Implemented** | 1.000 ilan / 5 kiracı benchmark: `ingest 402ms`, `outbox 90ms`, `P50 0.63ms`, `P95 2.23ms` |
| MapLibre GL v5 yerel OSM/ODbL + KGM 2026 harita | **Implemented** | Ücretli tile API yok; şematik OD yol geometrisinden ayrı |
| Yönetim merkezi UI CRUD | **Partial** | Okuma/oluşturma API'leri hazır; canlı SaaS tahsilatı ve tüm alt ekran formları tamamlanmadı |
| Çok bacaklı kısmi rezervasyon ağırlık dağıtımı | **Blocked** | Mevcut Prisma `1:1` kısıtı nedeniyle şema genişlemesi bekliyor |
| Canlı ticari GPS, PTV/HERE, canlı trafik/hava | **Blocked** | Lisans/API anahtarı ve `LIVE_DATA_PRODUCTION_GATE=false` |
| Harici rapor gönderimi & ücretli hizmetler | **Blocked** | `internalOnly: true`, kurucu onayı olmadan kapalı |

## Doğrulama Özeti

- Migration: **40/40** (`freightos` ve `freightos_test`, Docker `fos-admin01`).
- `pnpm build`, `pnpm typecheck`, `pnpm lint` (0 hata): **Geçti**.
- `pnpm test`: Worker **3/3**, API unit **192/192 geçti**.
- Hedefli entegrasyon: **6/6 geçti** (`security`, `admin-fie-fix`, `admin-02`, `admin-03`, `admin-04`, `admin-05`). Not: `admin-03` sabit `0.00` yerine delta kontrolüne geçirilerek test sırası bağımlılığı (flaky) kalıcı olarak giderildi.
- Playwright E2E (`tests/e2e/admin.spec.ts`): **2/2 geçti**.
- Başlatıcı testi: `admin-dev.ps1 start -NoBrowser` → `D:\FreightOS\STATUS_ADMIN.cmd` (`3000 DINLIYOR`) → çift `stop` idempotent geçti.
- Görsel kanıtlar: `docs/screenshots/admin-01-fix/`, `docs/screenshots/admin-03/`, `docs/screenshots/admin-04/`.
- Gizli bilgi taraması: `SECRET_SCAN_CLEAN`.
