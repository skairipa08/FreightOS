# ADMIN-01-FIX · Doğrulama ve Kapatma Raporu

- **Dal / PR:** `codex/admin-01` → [Taslak PR #66](https://github.com/skairipa08/FreightOS/pull/66) (`main` dalına birleştirilmedi, dağıtım ve kapı aktivasyonu yapılmadı).
- **Taban commit:** `65c7209` (`codex/admin-01` / ADMIN-01 ucu).
- **İzole ortam:** Çalışma ağacı `D:/fos-admin`, Docker PostgreSQL 17 + PostGIS `fos-admin01` (`127.0.0.1:55781`), web önizleme portu `35780`.

## Kapatılan bağımsız inceleme bulguları

1. **Değişmez olay akışı ve artımlı toplulaştırma (`202612250001_admin_fie_fix`):** Canlı değişken ilan/teklif/sefer join'leri okuma yolundan kaldırıldı; `fie_observation_snapshots_v2` (revizyon başına PII içermeyen anlık görüntü), `fie_lifecycle_events_v2` (idempotent yaşam döngüsü olayları), `fie_daily_rollup_v2` (indeksli artımlı toplulaştırma) ve `ON DELETE CASCADE` + tetikleyici tabanlı silme yayılımı eklendi.
2. **Ayrı yaşam döngüsü tarihleri ve çift sayım engeli:** `ADVERTISED`, `MATCHED`, `PICKED_UP` (`LOADING` başlangıcı artık alım sayılmaz; gerçek `IN_TRANSIT` geçişi gerekir), `PARTIAL_DELIVERY`, `DELIVERED` ve `CANCELLED` aşamaları gerçek olay tarihlerine göre ayrıştırıldı; tekrar ilanlar (`repostOfListingId` / `sourceKey`) tekilleştirildi.
3. **Hiyerarşik Türkçe ürün taksonomisi (`apps/api/src/fie-taxonomy.ts`):** 14 ana kategori ve 128 anlamlı alt kategori (zeytinyağı, zeytin, otomotiv/mekanik parçalar, makine, elektronik, kimya, inşaat, gıda, tarım, tekstil, metal, ambalaj dahil), Türkçe normalizasyon (`İ/i`, `I/ı`) + aksan katlama, incelenmiş eş anlamlılar ve `fie_dictionary_history_v2` sürümlü düzeltme geçmişi eklendi.
4. **Yönlü il/ilçe/OSB profilleri, sayfalama ve kapsam metaverisi:** SQL seviyesinde `LIMIT`/`OFFSET` öncesi indeksli filtreleme, giden/gelen yön filtresi, aşama filtresi, kapsam metaverisi (`suppressedCells`, `weightCoveragePct`, `dataStatus`) ve desteklenmeyen tahmin/YoY bastırma uygulandı.
5. **Mutabakat doğrulaması ve ayrı platform geneli toplulaştırma:** `FinanceReconciliation` en son onaylı anlık görüntüsü `NET`/`GROSS` vergi tabanı ve para birimine göre ayrıştırıldı; eksik maliyetler `null`/`incompleteCount` olarak raporlandı. `GET /api/v1/admin/platform-overview` yalnızca ayrı `PLATFORM_ANALYTICS_ADMIN_USER_IDS` izni + güncel MFA + denetim kaydı + `COUNT(DISTINCT tenant) >= 5` + tamamlayıcı fark (differencing) koruması ile açılır.
6. **Rızalı GPS, platform finansı ve açık veri adaptörleri:** `GET /api/v1/admin/gps-observations` (yalnızca `geoConsentGiven=true`, kaba koordinat, tazelik durumu; veri yoksa `UNAVAILABLE`), kurumsal finans / sefer defteri ayrımı, uyuşmazlık/doğrulama/çift onay/senkronizasyon özetleri ve `fie_external_benchmarks_v1` (`TUIK_ROAD_FREIGHT`, `EUROSTAT_ROAD_GO_TA`, `KGM_TRAFFIC_SUMMARY`) çevrimdışı adaptörleri eklendi.
7. **World Monitor arayüz geliştirmeleri:** `İlan / Ton` geçişi, yönlü ok ve ısı haritası modları, `GPS · YOK` dürüst katman durumu, ayrı yaşam döngüsü paneli, sayfalama, kapsam çubuğu ve harici kıyas (`EXTERNAL_BENCHMARK`) bölümü eklendi.

## Doğrulama sonuçları

- `pnpm build`: Başarılı (tüm paketler ve Next.js 57 rota derlendi).
- `pnpm typecheck`: Başarılı (0 hata).
- `pnpm lint`: Başarılı (0 hata; 1 önceden mevcut `location.assign()` uyarısı).
- `pnpm test`: **189/189 geçti** (yeni `admin-fie-fix.unit.test.ts` dahil).
- Migration (`202612250001_admin_fie_fix`): Hem `freightos` hem `freightos_test` izole PostGIS DB'lerine uygulandı (36/36 güncel).
- Hedefli entegrasyon (`security.integration.test.js` + `admin-fie-fix.integration.test.js`): **2/2 geçti** (MFA, çapraz kurum 404, `PLATFORM_SCOPE_REQUIRED`, `k >= 5` anonimlik, tekrar ilan tekilleştirme, `LOADING != PICKED_UP`, gerçek `CANCELLED`/`IN_TRANSIT`/`DELIVERED` olay tarihleri, sözlük geçmişi, harici kıyas ayrımı, GPS `UNAVAILABLE`, silme yayılımı ve XLSX dışa aktarım).
- Playwright E2E (`tests/e2e/admin.spec.ts`): **2/2 geçti** (demo modda 0 `/api/v1/` çağrısı, `Ton` geçişi, `GPS` durumu, yönlü il çekmecesi, `Yük zekâsı` ve kayıtlı panel bölmesi).
- Görsel kanıt (sentetik demo, onaylı referanslara dokunulmadı): `docs/screenshots/admin-01-fix/1920x1080-overview.png`, `1440x900-overview.png`, `1440x900-intelligence-tonnes.png`.

## Açık blokajlar ve kapsam sınırları

- Çok bacaklı kısmi teslim ağırlık paylaştırma mantığı SQL katmanında (`fie_sync_listing_v2`) hazırdır; ancak mevcut Prisma şeması aktif rezervasyon/seferleri `1:1` (`UNIQUE(organizationId, freightId)`) ile kısıtladığından tam çok bacaklı senaryo gelecekteki kısmi rezervasyon şema genişlemesine bağlıdır.
- Canlı ticari GPS, PTV/HERE ücretli kamyon rotası, canlı TÜİK/Eurostat ağ çekimleri, tam kurumsal MRR/ARR/CAC/LTV defteri ve `LIVE_DATA_PRODUCTION_GATE` kapalı/açık blokaj olarak korunmuştur (`UNAVAILABLE` / `DISABLED`).
- Diğer uzun entegrasyon ve backend Playwright paketleri ADMIN-01-FIX kapsamı dışında yeniden çalıştırılmadı; CI kontrolleri PR #66 üzerinde izlenecektir.
