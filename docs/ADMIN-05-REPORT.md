# ADMIN-05 · Bağımsız Denetim, ADMIN-05-FIX ve Sürüm Kapanış Raporu

- **Dal / PR Yığını:** `codex/admin-05` (**PR #72**, draft) → taban: **PR #71** (`codex/admin-04`, `c48bc52`, CI Quality: 2/2 `SUCCESS`) ← **PR #70** (`codex/admin-03`, `b3d1ace`, CI Quality: 2/2 `SUCCESS`) ← **PR #69** (`codex/admin-02`, `658d552`, CI Quality: 2/2 `FAILURE` — downstream `codex/admin-03` dalında düzeltildi) ← **PR #66** (`codex/admin-01`, `1f67edf`, CI Quality: 2/2 `SUCCESS`).
- **PR #72 taban (`c92912c`) CI sonucu:** Quality **2/2 `SUCCESS`**. Bu `ADMIN-05-FIX` commit'inin uzak CI durumu push sonrası ayrıca doğrulanmalıdır.
- **Not:** `main` dalına birleştirme, dağıtım, ücretli servis veya sürüm kapısı aktivasyonu **yapılmamıştır**.
- **İleri migration'lar:** `202612290001_admin_05_audit_closure` ve `202612300001_admin_05_fix` (önceki tüm migration checksum'ları korunmuştur; **41/41**).

## Açık Karar: GO / NO-GO

| Kapsam | Karar | Gerekçe |
|---|---|---|
| **Yerel Admin Kabulü (`localhost:3009` / izole DB `55781`)** | **GO (Koşullu — push sonrası CI bekleniyor)** | `A05-01..06`, `A05-10` ve bağımsız yeniden açılan **`F01..F05`** P0 bulgularının tamamı deterministik pozitif/negatif testlerle kapatıldı: **41/41** migration, `build`/`typecheck`/`lint` (0 hata), API unit **192/192**, admin entegrasyon **7/7**, Playwright admin E2E **2/2** geçti. |
| **Üretim / Pilot Yayını (`LIVE_DATA_PRODUCTION_GATE`)** | **NO-GO** | Canlı ticari GPS, PTV/HERE ücretli kamyon rotası, canlı yol trafik/hava sağlayıcısı, canlı kurumsal abonelik/tahsilat verisi, çok bacaklı kısmi rezervasyon şema genişlemesi, harici rapor e-posta onayı ve hukuki/KVKK onayları kapalı/eksiktir (`UNAVAILABLE` / `DISABLED`). |

## ADMIN-05-FIX Kapatılan P0 Bulguları (`F01` .. `F05`)

| Kod | İlgili | Durum | Kapatılan Kök Neden ve Test Kanıtı |
|---|---|---|---|
| **F01** | `A05-01/02` | **Implemented** | `GET /api/v1/admin/geospatial/segments` yalnızca en güncel revizyondan **>= 3 noktalı düz olmayan** gerçek `RouteSnapshot.responseSnapshot` geometrilerini (`geojsonFeatures`) döndürür; `DEMO/SYNTHETIC/FALLBACK/FIXTURE` ve `UNAVAILABLE/FAILED` kayıtları SQL'de hariç tutar, 2 noktalı düz çizgileri `excludedNonRoadCount` olarak sayar ve yönlü SHA-256 segment özetiyle tekilleştirir. `maplibre-atlas.tsx` canlı **`Gerçek Rota`** katmanını (segment tıklama detayıyla) **`Şematik OD (karayolu değildir)`** kesik çizgili isteğe bağlı katmandan ayırır; veri yokluğunda `UNAVAILABLE` gösterir. Test: `admin-05-fix.integration.test.ts` (rev 2 seçildi, 2 nokta & demo hariç tutuldu). Görsel kanıt: `docs/screenshots/admin-05-fix/maplibre-real-vs-schematic.png`. |
| **F02** | `A05-04` | **Implemented** | `apps/api/src/admin-reconciliation.ts` (`queryValidatedReconciliation`) hem `overview` hem `cpie-calibration` için **tek ortak Decimal hesaplama yolunu** sağlar; sayısal regex, `taxBasis` eşitliği ve `actCurrency === estCurrency` doğrular; eksikleri `excludedReasons` altında ayırır. `POST /api/v1/admin/corporate-finance/recognize-deferred` idempotent `DEFREC:<entryId>:<month>` anahtarıyla dengeli **`2400 -> 4000`** ertelenmiş gelir tahakkuku kaydeder. Test: `admin-05-fix` (`estimated: 5000.00`, `actual: 5250.00`, `mae: 50.00`, `bias: -50.00`, 4 ayrı dışlama nedeni, `recognize-deferred` 1. çağrı `postedCount >= 1`, 2. çağrı `0`). |
| **F03** | `A05-05` | **Implemented** | `202612300001_admin_05_fix` ile `ade_env_is_test_v1()` (`current_setting('freightos.app_env', true)`) eklendi; bid/booking/trip/meter tetikleyicileri `is_demo`/`is_test`/`is_admin` bilgisini gerçek bağlamdan taşır. `fie_purge_expired_retention_v1()` süresi dolan kayıtları silip etkilenen kovaları `RETENTION_PURGE` ile yeniden kuyruğa alır. Test: `admin-05-fix` (`freightos.app_env='test'` -> `is_test=true`, silme + outbox enqueue doğrulandı). |
| **F04** | `A05-03/06` | **Implemented** | `signals` hem `pipeline.freshnessState === 'FRESH'` koşulunu hem de kesintisiz 12 kapalı ay serisinin **tam olarak en son kapalı takvim ayında (`previousClosedMonthUtc()`) bitmesini** zorunlu kılar. `getPipelineStatus` artık kalp atışı yaşını (`heartbeatAgeMinutes > 60`), en eski bekleyen kova yaşını (`> 15 dk`) ve `lastError` bilgisini denetler (`STALE`/`DEGRADED`). `admin-foundation.ts` `data-quality` ucu da `getPipelineStatus` ile birleştirildi. Test: `admin-05-fix` (2 ay önce biten 12 ay -> `INSUFFICIENT_DATA`; eski kalp atışı -> `STALE_PIPELINE` & `STALE`; enjekte SQL trigger hatası -> `SAVEPOINT` rollback, `FAILED` + `attempts`/`last_error`, kardeş geçerli kova `DONE`). |
| **F05** | `A05-10` | **Implemented** | `platform-overview` sorgusu `page > 1` isteğini **`400`** ile reddeder (UI `Sonraki sayfa` düğmesi platform kapsamında devre dışı). `filterHash` artık **tüm etkin filtreleri** (`period`, `city`, `direction`, `stage`, `category`, `product`, `mode`, `vehicle`, `dateFrom`, `dateTo`, `page`) kanonikleştirir; `filter.stage` SQL'de de uygulanır; `truncated` ve `hasSuppressedData` pre-LIMIT `elig` sorgusuyla ayrı hesaplanır ve UI alt bilgisinde ayrı gösterilir. Test: `admin-05-fix` (5 ayrı kurum, `page=1` 200 / `page=2` 400, farklı `direction` -> farklı `filter_hash`, 3/5 fiyat -> `rate: null`, bastırmalı sorguda `totalListings: null`). |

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

## Doğrulama Özeti (`ADMIN-05-FIX`)

- Migration: **41/41** (`freightos` ve `freightos_test`, Docker `fos-admin01`).
- `pnpm build`, `pnpm typecheck`, `pnpm lint` (0 hata): **Geçti**.
- `pnpm test`: Worker **3/3**, API unit **192/192 geçti**.
- Hedefli entegrasyon: **7/7 geçti** (`admin-05-fix`, `admin-05`, `admin-04`, `admin-03`, `admin-02`, `admin-fie-fix`, `security`). `admin-05-fix` kapanışta `fie_pipeline_status_v2` durumunu temizleyerek test sırası bağımsızlığını korur.
- Playwright E2E (`tests/e2e/admin.spec.ts`): **2/2 geçti**.
- Başlatıcı kontrolü: `D:\FreightOS\STATUS_ADMIN.cmd` (`Ana uygulama (port 3000): DINLIYOR`, `3009`/`35781` `BOSTA`).
- Görsel kanıt: `docs/screenshots/admin-01-fix/`, `docs/screenshots/admin-03/`, `docs/screenshots/admin-04/`, `docs/screenshots/admin-05-fix/maplibre-real-vs-schematic.png`.
- Çalıştırılmayan/ertelenen kontroller: `DEFERRED_LOCAL_BENCHMARK` (10k/50k ilan), tam backend E2E matrisi (`playwright.backend.config.ts`) ve canlı dış ticari sağlayıcı testleri (ücretli/lisanslı anahtar yok).
