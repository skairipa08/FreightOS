# ADMIN-04 · Coğrafi ve Yük Zekâsı (Geospatial & FIE) Raporu

- **Dal / Yığın:** `codex/admin-04` → taban: PR #70 (`codex/admin-03`, HEAD `b3d1ace5c1297f7f0ecf1e894b8c477305399c1c`), PR #69 ve PR #66 üzerine yığılı. `main` dalına birleştirme, dağıtım veya kapı aktivasyonu yapılmadı.
- **Uygulanan yeni ileri migration:** `202612280001_admin_04_geospatial` (önceki tüm migration checksum'ları korunmuştur).

## Kapatılan P0/P1 İnceleme Bulguları (`A04-01` .. `A04-07`)

- **A04-01 (Başlatıcı ve ana kök kurulumu):** `D:\FreightOS\START_ADMIN.cmd`, `STOP_ADMIN.cmd` ve `STATUS_ADMIN.cmd` ana FreightOS köküne (mevcut dala ve ilgisiz dosyalara dokunulmadan) kuruldu; dinamik `git worktree list` / `.local/admin-worktree.path` çözümü ile `D:\fos-admin` başlatıcısına yönlendirilir. [admin-dev.ps1](file:///D:/fos-admin/infrastructure/admin-dev.ps1) PID kimliği, komut satırı, oluşturma zamanı ve worktree doğrulaması yapar; `DATABASE_URL` portunun (`55781`) izole olduğunu gizli bilgi yazdırmadan doğrular; ilgisiz veya geri dönüştürülmüş PID'leri asla kapatmaz; ana uygulama portu `3000` korunur.
- **A04-02 (Olay yakalama):** `ade_capture_vehicle_v1` tekrar durum geçişleri için benzersiz zaman damgalı anahtar üretir; `ade_capture_user_v1` test e-posta alanlarını (`%.test` / `@example.com`) `is_test = true` işaretler; `FreightBid`, `TransportBooking`, `Trip` ve `ServiceMeterEvent` için otomatik `LIVE_TRANSACTIONAL` yakalama tetikleyicileri eklendi.
- **A04-03 (Adil FIFO outbox işçisi):** PR #69/70'teki `observed_at DESC` geçici çözümü kaldırıldı; `fie_evt_pending_fifo_idx` ile adil `ORDER BY observed_at ASC, event_key ASC` ve sınırlı çoklu parti boşaltma (10 × 200 = 2.000 satıra kadar) devreye alındı.
- **A04-04 (Finans doğruluğu):** Açılış nakit bakiyesi artık `entry_date` yerine **`cash_date < dateFrom`** kullanır (dönemler arası nakit tahsilatı doğrulandı). Yıllık peşin ertelenmiş gelir planı yalnızca **`2400` alacak toplamından** oluşturulur. Kilitli dönemlerde `corp_journal_lines_v1` satır değişiklikleri DB tetikleyicisi (`corp_jl_lock_trg_v1`) ile engellenir.
- **A04-05 (Yetki ve izolasyon):** `MANAGEMENT` yetkisindeki örtük `BILLING_ADMIN_USER_IDS` yedeği kaldırıldı; tüm admin yetkileri artık fail-closed (`403`). `admin_recommendations_v1` `organization_id` bazında izole edildi (`admin_rec_org_rule_idx`).
- **A04-06 (Kapsam temizliği):** `management.tsx` kurum/kapsam değişiminde eski durumu temizler; eksik canlı modüller açıkça `UNAVAILABLE` bırakıldı.
- **A04-07 (Gerçekçi çok kiracılı benchmark — [benchmark-admin-04.cjs](file:///D:/fos-admin/scripts/benchmark-admin-04.cjs)):** 5 kiracı, **1.000 ilan** → alım + tetikleyici + outbox: **`402 ms`**, 30 günlük kova yenileme: **`90 ms`**, OD rollup sorgusu: **`P50 = 0,63 ms`**, **`P95 = 2,23 ms`**.

## ADMIN-04 Coğrafi ve FIE Kapsamı

- **MapLibre GL v5 Harita Terminali ([maplibre-atlas.tsx](file:///D:/fos-admin/apps/web/src/app/admin/maplibre-atlas.tsx)):** Ücretli tile API'si olmadan tamamen yerel lisanslı OSM/ODbL 81 il poligonu, `/turkey-roads.geojson`, KGM 2026 köprü/gişe katmanı (`/turkey-toll-assets.json`), yönlü OD akışları, ısı haritası, opsiyonel `3D` ekstrüzyon, katman opaklığı, `Marmara` / `TR` / `AB` yer imleri, `BroadcastChannel` çift ekran senkronizasyonu ve dürüst `GPS · UNAVAILABLE` katmanı. WebGL olmayan ortamlar için mevcut SVG `Atlas` geçişi korundu.
- **Coğrafi ve FIE API'leri ([admin-geospatial.ts](file:///D:/fos-admin/apps/api/src/admin-geospatial.ts)):** `corridors` (tek para birimli, `n >= 5`, teklif bazlı endeks), `segments` (`PLANNED` / `OBSERVED` ayrımı, canlı yol trafiği `UNAVAILABLE_NO_LICENSED_LIVE_FEED`), `cpie-calibration` ve `signals` (`< 12` kapalı ay → `INSUFFICIENT_DATA`).

## Doğrulama Sonuçları

- Migration: **39/39** (`freightos` ve `freightos_test`).
- `pnpm build` (8/8 paket, 57 rota), `pnpm typecheck`, `pnpm lint` (0 hata): **Geçti**.
- `pnpm test`: API unit **192/192 geçti** (worker **3/3**).
- Hedefli entegrasyon: **5/5 geçti** (`security`, `admin-fie-fix`, `admin-02`, `admin-03`, `admin-04`).
- Playwright E2E (`tests/e2e/admin.spec.ts`): **2/2 geçti**.
- Ana kök başlatıcı testi: `D:\FreightOS\STATUS_ADMIN.cmd` (port `3000` korundu, `DINLIYOR`) ve `admin-dev.ps1 start -NoBrowser` (`ADMIN HAZIR`).
- Sentetik görsel kanıtlar: `docs/screenshots/admin-04/1920x1080-admin04-overview.png`, `1440x900-admin04-maplibre.png`.

## Açık Blokajlar / Sınırlar

- Canlı ticari GPS, PTV/HERE ücretli rota, canlı yol trafik yoğunluğu, hava katmanı ve tam çok bacaklı kısmi rezervasyon şeması kapalı/eksik olarak `UNAVAILABLE` bırakıldı.
- `LIVE_DATA_PRODUCTION_GATE=false`; diğer uzun entegrasyon ve backend Playwright paketleri bu oturumda yeniden çalıştırılmadı.
