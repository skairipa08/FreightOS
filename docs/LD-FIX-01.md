# FreightOS LD-FIX-01 — Bağımsız Denetim Düzeltme Raporu

**Tarih:** 2026-12-20  
**Temel sürüm:** `7409f23` (`origin/traffic_weather_dynamic_cpie`, PR #38)  
**Geliştirme dalı:** `ld_fix_01_audit_remediation`  
**Yayın kararı:** **NO-GO** — `LIVE_DATA_PRODUCTION_GATE=false`, ticari sağlayıcı anahtarları ve hukuki onaylar kapalıdır. Hiçbir ücretli servis satın alınmamış, sahte veri üretilmemiş, bilinmeyen maliyet sıfır kabul edilmemiş ve test assertion'ları zayıflatılmamıştır.

---

## 1. AUD-01–23 Denetim Düzeltme Matrisi

| Bulgu | Öncelik | Durum | Dosya Referansları | Test Kanıtı | Kalan Risk / Sınır |
|---|---|---|---|---|---|
| **AUD-01** | P0 | **FIXED** | [gateway.py](../infrastructure/valhalla/gateway.py#L520-L533), [tr-national-intelligence.ts](../packages/routing/src/tr-national-intelligence.ts#L196-L227) | `test_aud01_repeated_bridge_crossings_preserved` (PASS, real `pyvalhalla 3.9.3`), `AUD-01` Node test (PASS) | `INCLUDED` penceresi varsayılan 90 dk; olağandışı uzun mola senaryolarında gerçek geçiş zamanı gerekir. |
| **AUD-02** | P0 | **FIXED** | [gateway.py](../infrastructure/valhalla/gateway.py#L535-L570) | `test_aud02_separate_motorway_reentry_sessions` (PASS) | Çıkış/yeniden giriş eşiği (`>12` edge, `>=5` otoyol dışı edge) gerçek saha telemetrisiyle ince ayar isteyebilir. |
| **AUD-03** | P0 | **FIXED** | [gateway.py](../infrastructure/valhalla/gateway.py#L580-L651) | `test_aud03_unresolved_single_gate_tracked_alongside_priced_bridge` (PASS) + canlı Gebze–Bursa duman testi (`TOLL_COVERAGE_PARTIAL` + `TOLL_UNRESOLVED:*`) | Tek gişe eşleşmeleri tam ücretli sayılmaz; bilinmeyen kısım açıkça kısmi/uyarı olarak işaretlenir. |
| **AUD-04** | P0 | **FIXED** | [gateway.py](../infrastructure/valhalla/gateway.py#L441-L476) | `test_aud04_topology_rejects_parallel_urban_street` (PASS) | OSM `ref`/`road_class` etiketi eksik tali bağlantı yollarında ek gişe kaçırma riski uyarı olarak korunur. |
| **AUD-05** | P0 | **FIXED** | [ld05-dynamic-intelligence.ts](../packages/routing/src/ld05-dynamic-intelligence.ts), [routing.ts](../apps/api/src/routing.ts), [service.ts](../apps/api/src/live-data/service.ts), [controller.ts](../apps/api/src/live-data/controller.ts) | `AUD-05, 06, 07, 11, 18` Node test (PASS); `inferTurkishProvincePlates` 28 ana il merkezi ile route/returnCompare'a bağlı | 81 il tam çokgen/il sınırı yerine 28 ana lojistik il merkezi kullanılır (yalnız yakıt il seçimi için; mesafe/toll için asla). |
| **AUD-06** | P0 | **FIXED** | [tr-national-intelligence.ts](../packages/routing/src/tr-national-intelligence.ts), [service.ts](../apps/api/src/live-data/service.ts) | `AUD-05, 06, 07, 11, 18` Node test (PASS) — sahte `LIVE` etiketli ileri tarihli/bayat fiyatlar okuma anında reddedildi | `getFuelCoverageSummary`, `getLatestFuelPrices` ve `getReferenceBundle` okuma anında tazeliği yeniden hesaplar. |
| **AUD-07** | P0 | **FIXED** | [tr-national-intelligence.ts](../packages/routing/src/tr-national-intelligence.ts), [service.ts](../apps/api/src/live-data/service.ts) | `deterministicMedianPrice` + `PROVINCE_MEDIAN_LATEST_DATE` Node test (PASS, 3 marka → medyan `86.00`) | İl bazında en güncel tarihteki geçerli markaların deterministik medyanı kullanılır; istasyon fiyatı uydurulmaz. |
| **AUD-08** | P0 | **FIXED** | [service.ts](../apps/api/src/live-data/service.ts) | `AUD-08` Node test (PASS — `DB_WRITE_FAILED` sonrası rollback, `0` commit) | Gerçek PostgreSQL üzerinde ayrıca manuel import rollback testi yazılmadı; mock `$transaction` doğrulaması yapıldı. |
| **AUD-09** | P0 | **FIXED** | [gateway.py](../infrastructure/valhalla/gateway.py#L603-L614), [tr-national-intelligence.ts](../packages/routing/src/tr-national-intelligence.ts#L171-L181) | `test_aud09_reverse_lookup_rejects_directional_row` (PASS), `AUD-09 & AUD-10` Node test (PASS) | Ters yön eşleşmesi yalnızca açıkça `BIDIRECTIONAL` satırlara izin verir. |
| **AUD-10** | P0 | **FIXED** | [gateway.py](../infrastructure/valhalla/gateway.py#L494-L518), [tr-national-intelligence.ts](../packages/routing/src/tr-national-intelligence.ts#L42-L52) | `test_aud10_midnight_turkey_local_date_switch` (PASS), `LD-03` Çeşmeli-Kızkalesi açılış testi gerçek UTC+3 hatasını yakaladı ve `2026-10-18T20:00:00Z` olarak düzeltildi (PASS) | Tarihler `Europe/Istanbul` yerel saatine göre değerlendirilir. |
| **AUD-11** | P0 | **FIXED** | [tr-national-intelligence.ts](../packages/routing/src/tr-national-intelligence.ts) | `AUD-05, 06, 07, 11, 18` Node test (PASS: `NET_SAVINGS_VERIFIED` `1354.00 TRY` ve eksik veride `INFORMATIONAL_ONLY`) | Canlı sapma mesafesi/kalan menzil yoksa öneri `INFORMATIONAL_ONLY` etiketlenir; zaman maliyeti ve istasyon doğrulaması opsiyoneldir. |
| **AUD-12** | P0 | **FIXED** | [tr-national-intelligence.ts](../packages/routing/src/tr-national-intelligence.ts#L83-L90) | `AUD-12` Node test (PASS — ters `effectiveFrom > effectiveTo` reddedildi) | Gerçek veride KGM PDF tablo güncellemesi hâlâ manuel/yarı otomatik kaynak izlemesine bağlıdır. |
| **AUD-13** | P0 | **FIXED** | [live-data.ts](../packages/contracts/src/live-data.ts#L191-L212), [service.ts](../apps/api/src/live-data/service.ts) | `AUD-13 & AUD-18` Node test (PASS — varsayılan `isAuthorizedCommercial=false`, `provenanceNote` olmadan `true` reddedildi) | — |
| **AUD-14** | P1 | **FIXED** | [http-client.ts](../apps/api/src/live-data/http-client.ts#L81-L89), [providers.ts](../apps/api/src/live-data/providers.ts) | `AUD-14/15/16/17` Node test (PASS — `REDIRECT_HOST_BLOCKED`, farklı origin/port yönlendirmede `Authorization` header silindi) | Geofabrik yönlendirmeleri `.geofabrik.de` ile sınırlandırıldı; varsayılan yalnızca aynı host'a izin verir. |
| **AUD-15** | P1 | **FIXED** | [http-client.ts](../apps/api/src/live-data/http-client.ts#L186-L198) | `AUD-14/15/16/17` Node test (PASS — `RESPONSE_TOO_LARGE:512` reddi yakalandı; ilk çalıştırmada `res.destroy` yarışı tespit edilip senkron `done(reject)` ile düzeltildi) | Varsayılan üst sınır `10 MiB`. |
| **AUD-16** | P1 | **FIXED** | [http-client.ts](../apps/api/src/live-data/http-client.ts#L55-L69) | `AUD-14/15/16/17` Node test (PASS — `parseRetryAfterMs('120')=120000`, `RetryAfterExceededError(180000)`, HTTP-date doğrulaması) | Toplam deadline (`totalDeadlineMs`) varsayılan `max(timeoutMs*2, 20s)`. |
| **AUD-17** | P1 | **FIXED** | [http-client.ts](../apps/api/src/live-data/http-client.ts#L248-L270) | `AUD-14/15/16/17` Node test (PASS — 3 eşzamanlı istek host bazında `>=500ms` aralıkla sıralandı) | Süreç-içi mutex tek instance içindir; çoklu pod için PostgreSQL advisory lock mevcuttur. |
| **AUD-18** | P0 | **FIXED** | [providers.ts](../apps/api/src/live-data/providers.ts), [ld05-dynamic-intelligence.ts](../packages/routing/src/ld05-dynamic-intelligence.ts), [tr-national-intelligence.ts](../packages/routing/src/tr-national-intelligence.ts) | `AUD-13 & AUD-18` Node test (PASS — `kg` otogaz, dökme LPG, `EXCLUSIVE` vergi tabanı ve ileri tarih reddedildi) | — |
| **AUD-19** | P0 | **PARTIAL** | [routing.ts](../apps/api/src/routing.ts) | `routing.integration.test.js` (PASS), `typecheck` (12/12 PASS), `LD-06` rounding audit (PASS) | `calculate` ve `returnCompare` canlı il yakıtı, trafik proxy ve ETA hava örneklemesine bağlandı; ancak `matching` aday sıralamasına doğrudan dynamic CPIE enjeksiyonu henüz yapılmadı (mevcut `route` uyarı ve karşılaştırma katmanı aktif). |
| **AUD-20** | P0 | **FIXED** | [ld05-dynamic-intelligence.ts](../packages/routing/src/ld05-dynamic-intelligence.ts), [routing.ts](../apps/api/src/routing.ts) | `AUD-20/21/22/23` Node test (PASS — `speedBasis: 'CITYWIDE_INDEX_PROXY'`) | İBB TI şehir geneli indekstir; ölçülmüş segment hızı olarak sunulmaz. Segment bazlı hız için ticari trafik lisansı gerekir (`BLOCKED_CREDENTIALS`). |
| **AUD-21** | P0 | **FIXED** | [ld05-dynamic-intelligence.ts](../packages/routing/src/ld05-dynamic-intelligence.ts), [routing.ts](../apps/api/src/routing.ts) | `AUD-20/21/22/23` Node test (PASS — `calibrationStatus: 'UNCALIBRATED_ENGINEERING_ESTIMATE'`) | Katsayılar saha telemetrisiyle kalibre edilmemiştir; tüm çıktılarda açıkça mühendislik tahmini olarak etiketlenir. |
| **AUD-22** | P0 | **FIXED** | [service.ts](../apps/api/src/live-data/service.ts) | `AUD-20/21/22/23` Node test (PASS — 9 slotta 81 il eksiksiz döngü) | `EPDK_FUEL_PETROL` sync akışı `LiveDataCacheEntry` (`epdk_province_cursor`) üzerinden kalıcı imleç, `coveredProvinces` ve üstel backoff/Retry-After kullanır. Canlı EPDK gateway 429 hız sınırı nedeniyle 81 ilin tamamının tek günde doldurulması bilinçli olarak kısıtlanmıştır (`BLOCKED_EXTERNAL_PROVIDER` throttling). |
| **AUD-23** | P0 | **FIXED** | [ld05-dynamic-intelligence.ts](../packages/routing/src/ld05-dynamic-intelligence.ts), [routing.ts](../apps/api/src/routing.ts) | `AUD-20/21/22/23` Node test (PASS — `selectWeatherSnapshotForArrival` rota ETA zamanına en yakın grid tahmini seçti) | `weatherAlreadyApplied` ve `alreadyEmbeddedInProviderEta` korumaları çifte sayımı önler. |

---

## 2. Doğrulama ve Test Kanıtları (Çalıştırılan Gerçek Sonuçlar)

- **Valhalla Gateway Docker yeniden derleme & canlı kontrol:** `freightos/valhalla-gateway:3.9.3` yeniden derlendi ve `127.0.0.1:18077` üzerinde yeniden başlatıldı. `/health`: `localTilesReady: true`, `tollArchiveSchema: "ld03"`, `prices: 12396`, `bridges: 10`, `gates: 377`, `gaps: 11`. Canlı `/truck-routes` Gebze→Bursa (`106.466 km`) ve Bursa→Gebze (`105.688 km`) çağrıları fiyatlanan köprü olayını (`TR_B_OSMANGAZI#x0`, `2950.00`, `INCLUSIVE`) ve çözülemeyen tek gişe uyarılarını (`TOLL_COVERAGE_PARTIAL`, `TOLL_UNRESOLVED:*`) birlikte döndürdü.
- **Python gateway denetim testleri (`infrastructure/valhalla/test_gateway_audit.py`):** **6/6 PASS** (hem yerel Python 3.11 hem Docker içinde gerçek `pyvalhalla 3.9.3` ile).
- **Hedefli LD birim testleri (`live-data`, `ld02`, `ld03-04`, `ld05-06`, `ld-fix-01`):** **33/33 PASS**.
- **API tüm birim test paketi (`pnpm --filter api test`):** **131/131 PASS** (2.4s).
- **Tip kontrolü (`pnpm typecheck`):** **12/12 PASS**.
- **Lint (`pnpm lint`):** **2/2 PASS**.
- **Web üretim derlemesi (`pnpm --filter web build`):** **55/55 statik sayfa PASS**.
- **Semgrep (`scripts/semgrep-trust.yml --error`, 8 değiştirilmiş TS dosyası):** **0 bulgu**.
- **Playwright tarayıcı E2E (`pnpm test:e2e --reporter=line`):** **41/41 PASS** (2.5m; görsel regresyon `design-lock` dâhil).
- **Playwright backend E2E (`node scripts/test-database.cjs browser --reporter=line`):** **10/10 PASS** (55.6s, izole `freightos_test`).
- **PostGIS entegrasyon testleri (`scripts/test-database.cjs integration` + `pr06`):** **52 PASS / 1 FAIL** (17/18 paket tamamen yeşil; `routing`, `matching`, `finance`, `documents`, `consolidation`, `billing`, `security`, `trust-*`, `pr06` dâhil).
  - **Açık önceden var olan başarısızlık #1 (`pr05.integration.test.ts:62`):** `DriverPortalService` test içinde config verilmeden oluşturulduğu için fail-closed varsayılan `'UNCONFIGURED'` döndürüyor; test `'SANDBOX'` bekliyor. Assertion zayıflatılmadı.
- **Migration yükseltme testi (`node scripts/test-upgrade.cjs`):** Sprint 03 → Trust tüm yükseltme adımları **PASS**; `cleanInstall()` adımında **önceden var olan hata tespit edildi**:
  - **Açık önceden var olan başarısızlık #2 (`202612200006_national_toll_fuel_intelligence`):** Prisma `?schema=<uuid>` bağlantısında `search_path` içinde `public` bulunmadığından `geometry(Point, 4326)` tipi `ERROR: type "geometry" does not exist` (42704) veriyor. Uygulanmış migration checksum'ı sessizce değiştirilmedi; ileri dönük düzeltme/ayrı clean-install `search_path` kararı kullanıcı onayına bırakıldı.

---

## 3. Açık Blokajlar ve Sonraki Adımlar

1. **Ticari sağlayıcılar (`BLOCKED_CREDENTIALS` / `BLOCKED_LICENSE`):** `HERE_API_KEY`, `PTV_API_KEY`, `TOMTOM_API_KEY`, ticari `OPEN_METEO`, `OPET` ticari API lisansı ve `MET_NORWAY_CONTACT` üretim onayı kapalıdır.
2. **EPDK 81 il hız sınırı:** Gateway `HTTP 429 ERR-224` kısıtı nedeniyle 81 il kalıcı imleçle partiler halinde çekilir; tek seferde tam tarama yapılmaz.
3. **Matching motoru tam dynamic CPIE bağlantısı (AUD-19):** `routing.ts` üzerinde canlı il yakıtı + trafik proxy + ETA hava örneklemesi aktiftir; `matching.ts` aday sıralamasına bire bir bağlanması ayrı küçük görev olarak planlanmalıdır.
4. **Önceden var olan 2 test/migration bulgusu:** `pr05.integration.test.ts` SMS sandbox config enjeksiyonu ve `202612200006` `public.geometry` şema niteliği düzeltmesi.
