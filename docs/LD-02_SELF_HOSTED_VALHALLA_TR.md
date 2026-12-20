# LD-02 · Self-Hosted Valhalla Kamyon Yönlendirme Motoru (Marmara ve Tüm Türkiye)

- **Tarih:** 20 Aralık 2026
- **Dal:** `self_hosted_valhalla_turkey` (taban: `origin/freightos_live_data_foundation` / `06258bc`)
- **PR Hedefi:** `freightos_live_data_foundation` (taslak PR; `main` dalına birleştirilmedi)
- **Yayın Durumu:** **NO-GO** (üretim kapıları kapalı tutulmuştur; `LIVE_DATA_PRODUCTION_GATE=false`)
- **İzole Dağıtım:** `freightos/valhalla-gateway:3.9.3` (Docker Desktop Linux motoru, `516 MB` imaj, kök olmayan `uid 10001`, `read_only: true`, `cap_drop: [ALL]`, `no-new-privileges:true`, yalnız loopback `127.0.0.1:18077:8077`)

> Not: Yerel `8077` portu mevcut pilot servisi tarafından kullanıldığı için LD-02 doğrulama konteyneri izole `127.0.0.1:18077` portunda çalıştırılmış, mevcut hizmetlere dokunulmamıştır.

## 1. Veri Kaynağı ve Derlenen Sürümlü Veri Setleri

- **Kaynak:** Geofabrik `https://download.geofabrik.de/europe/turkey/turkey-latest.osm.pbf` (`657.425.129` bayt ≈ `627 MiB`)
- **MD5 (resmî `.md5` ile doğrulandı):** `a1a0119710114b7ca5b20ec9da4b2c0d` (`osmMd5Verified=true`)
- **SHA-256:** `f9aa77eb5af90979a787f93091c6acbc848ac06562219975957430ea0961f2d5`
- **Veri dizini:** `D:/FreightOS-valhalla-data` (Git dışında tutulmuştur)

| Veri Seti (`datasetId`) | Kapsam (`bbox`) | Yerleşim (`places.json`) | Tile Sayısı | Tile Diski | Derleme Süresi | Çalışma Zamanı RAM |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `marmara-v1-a1a01197` | `[25.5, 39.0, 31.5, 42.2]` (Marmara) | `223` | `260` | `305,2 MiB` | `227,1 sn` (`174 sn` tile, 2 thread) | `290,0 MiB` |
| `turkey-probe-a1a01197` | `[25.5, 35.8, 44.9, 42.2]` (Tüm Türkiye) | `1.094` | `1.816` | `1.096,2 MiB` (`1,07 GiB`) | `795,7 sn` (`654,12 sn` tile, 1 thread) | `650,4 MiB` |

- **Önemli bulgu:** Tüm Türkiye tile seti katı **`--memory=2048m`** Docker sınırı içinde OOM olmadan derlenmiştir (`concurrency=1`, `max_cache_size=512 MiB`, `use_admin_db=false`, `use_timezone_db=false`).

## 2. Altyapı, API Entegrasyonu ve Güvenlik İyileştirmeleri

- **Yeni yeniden kullanılabilir yığın (`infrastructure/valhalla/`):**
  - `Dockerfile`: `python:3.12-slim-bookworm` + `osmium-tool` + `pyvalhalla==3.9.3` + `osmium==4.4.0`.
  - `build_dataset.py`: MD5/SHA-256 doğrulama, bölge kırpma, gerçek OSM `places.json`, `manifest.json` köken (provenance) kaydı, atomik `active.json`/`previous.json` aktivasyonu ve `rollback`.
  - `gateway.py`: `ThreadingHTTPServer`, `GET /health`, `GET /ready`, `GET /provenance`, `POST /geocode` (`resolvedLocationSchema` ve `CITY_APPROXIMATE` uyumlu), `POST /truck-routes`, `POST /progress`, `POST /admin/reload`.
    - `weight` ve `axle_load` değerleri kg → **metrik ton** (`/ 1000.0`) olarak Valhalla `truck` maliyet profiline gönderilir.
    - Tarife arşivi bağlı değilken `tollRoadKm` değeri `unknownTollKm` içinde korunur (`countryStats.unknownTollKm = unknown_km + (toll_km if not events else 0)`), hiçbir ücret sıfır varsayılmaz.
    - `health` ve `provenance` uç noktalarında `active.json` mtime kontrolüyle **sıfır kesintili anlık sürüm geçişi ve rollback** sağlanır.
    - Opsiyonel Bearer kimlik doğrulama (`hmac.compare_digest`), CSRF `Origin` engeli (`403`), Host beyaz listesi (`403`), kapsam dışı/aşırı tonaj/ADR reddi (`422`, kuş uçuşu yedekleme yok).
  - `compose.valhalla.yaml`: Loopback-only (`127.0.0.1:${VALHALLA_PORT:-8077}:8077`), kaynak limitleri ve sağlık kontrolü.
- **TypeScript adaptör ve canlı veri entegrasyonu:**
  - `packages/routing/src/adapters/custom.ts`: `redirect: 'error'`, `health()` ve `provenance()` yardımcıları, HTTP `422` → yeniden denenmeyen `DATA_COVERAGE_UNAVAILABLE`, boş alternatif ve bozuk geometri (<2 nokta / `<=0` km) reddi.
  - `apps/api/src/live-data/providers.ts` & `service.ts`: `GET /health` yanıtında katı JSON doğrulaması (`localTilesReady === true`), `datasetId`, `region`, `tileCount`, `osmMd5`, `osmMd5Verified`, `odblAttribution` kayıtları.
  - `apps/api/src/matching.ts` & `apps/web/src/features/private-workspace/pilot-map.tsx`: Mevcut `CUSTOM_ROUTING_BASE_URL` ve ODbL atıflı (`© OpenStreetMap contributors · ODbL`) `PilotMap` üzerinden yeniden kullanıma hazır.
    - *Not:* `PilotMap` altlık GeoJSON katmanı şu an `/marmara-roads.geojson` kapsamındadır; ancak tüm Türkiye rota çizgileri (`routes` LineString) doğru `[lng, lat]` koordinatlarıyla haritada çizilir.

## 3. Koridor, Araç Sınıfı ve Güvenlik Doğrulamaları

### 3.1 Marmara ve Araç Sınıfı Matrisi (24/24 PASS)

- `VAN_3_5T` (3,5 t), `RIGID_18T` (18 t), `ARTIC_40T_LOADED` (40 t), `ARTIC_15T_EMPTY` (15 t) × 6 koridor (`İstanbul→Kocaeli`, `İstanbul→Bursa`, `İstanbul→Tekirdağ`, `Kocaeli→Bursa`, `Tekirdağ→Çanakkale`, `Sakarya→Balıkesir`).
- Gerçek kamyon kısıtı farkı:
  - `İstanbul → Tekirdağ`: `VAN_3_5T` = `140,142 km` (103 dk) vs `ARTIC_40T_LOADED` = **`141,780 km`** (105 dk, `+1,64 km`).
  - `İstanbul → Bursa`: `avoidTolls=false` = `221,067 km` (`134,426 km` ücretli) vs `avoidTolls=true` = **`192,035 km`** (`34,867 km` ücretli, `TOLL_AVOIDANCE_INCOMPLETE`).
- Kuş uçuşu vs gerçek karayolu (`İstanbul → Bursa`): `91,93 km` kuş uçuşu → **`221,067 km`** gerçek yol (**`2,405×`**).
- Negatif güvenlik kontrolleri: `Origin` CSRF (`403`), kapsam dışı Berlin (`422 OUTSIDE_COVERAGE`), aşırı tonaj (`422 OVERWEIGHT_TECHNICAL_LIMIT`), ADR (`422 UNSUPPORTED_RESTRICTION`) **PASS**.

### 3.2 Tüm Türkiye Ulusal Koridorları (9/9 PASS, `turkey-probe-a1a01197`, 40 t TIR)

| Koridor | Kuş Uçuşu | Gerçek Karayolu | Sapma | Süre | Alternatif | Nokta / Segment | `toll` / `free` / `unknown` (km) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Edirne → İstanbul | 215,1 km | 237,5 km | 1,10× | 169 dk | 4 | 3.921 / 33 | 0,0 / 237,5 / 0,0 * |
| İstanbul → Ankara | 349,6 km | 521,3 km | 1,49× | 314 dk | 5 | 6.239 / 66 | 304,5 / 216,8 / 304,5 |
| İstanbul → İzmir | 328,2 km | 548,1 km | 1,67× | 387 dk | 6 | 6.519 / 123 | 134,4 / 413,7 / 134,4 |
| İstanbul → Mersin | 676,7 km | 997,7 km | 1,47× | 610 dk | 6 | 9.810 / 108 | 371,6 / 626,1 / 371,6 |
| Ankara → Gaziantep | 505,9 km | 647,9 km | 1,28× | 433 dk | 4 | 6.255 / 100 | 0,0 / 647,8 / 0,0 * |
| İzmir → Antalya | 357,8 km | 453,7 km | 1,27× | 305 dk | 4 | 4.887 / 80 | 0,0 / 453,7 / 0,0 |
| Samsun → Trabzon | 286,3 km | 327,6 km | 1,14× | 225 dk | 1 | 3.675 / 39 | 0,0 / 327,6 / 0,0 |
| Konya → Mersin | 223,6 km | 349,2 km | 1,56× | 214 dk | 3 | 2.907 / 36 | 110,3 / 238,8 / 110,3 |
| Adana → Van | 729,0 km | 883,5 km | 1,21× | 539 dk | 6 | 7.928 / 77 | 186,2 / 697,2 / 186,2 |

> `*` **Kritik veri sınırlaması:** `Edirne → İstanbul` (TEM O-3) ve `Ankara → Gaziantep` (TAG/O-52) koridorlarında OSM `toll=yes` etiketlemesi eksiktir. Bu nedenle `tollRoadKm=0` hiçbir zaman "ücretsiz yol" olarak kabul edilmez; `TOLL_COVERAGE_INCOMPLETE` uyarısı ve ayrı KGM tarife katmanı (LD-03) zorunludur.

## 4. Performans, Eşzamanlılık, Geri Alma ve İşletme Maliyeti

### 4.1 Gecikme ve Eşzamanlılık (`İstanbul → Bursa`, `ARTIC_40T_LOADED`, tek worker süreç)

- **Sıralı (20 istek):**
  - Marmara: `min=60,01 ms`, **`p50=63,10 ms`**, **`p95=80,62 ms`**, **`p99=92,24 ms`**, `max=95,14 ms`
  - Tüm Türkiye: `min=55,50 ms`, **`p50=64,70 ms`**, **`p95=80,34 ms`**, **`p99=82,02 ms`**, `max=82,43 ms`
- **Eşzamanlılık taraması (Tüm Türkiye, 72 istek, `0` hata):**
  - `c=1`: `14,03 rps`, `p50=68,03 ms`
  - `c=5`: `17,29 rps`, `p50=275,20 ms`, `p95=296,63 ms`
  - `c=10`: `16,87 rps`, `p50=475,69 ms`, `p95=1.130,95 ms`
  - `c=20`: `17,78 rps`, `p50=993,42 ms`, `p95=1.158,34 ms`
  - *(Not: Tek Python sürecinde `threading.RLock` nedeniyle tavan ~17 req/sn'dir; yatay ölçekleme veya çoklu worker ile doğrusal artırılabilir.)*

### 4.2 Sıfır Kesintili Rollback Kanıtı

1. `marmara-v1-a1a01197` → `marmara-v1-shadow` aktivasyonu: `GET /health` yeniden başlatma olmadan `datasetId="marmara-v1-shadow"` döndü (`rollbackAvailable=true`).
2. `build_dataset.py rollback`: `GET /health` anında `datasetId="marmara-v1-a1a01197"` döndü.
3. Ardından `turkey-probe-a1a01197` aktif edildi (`prev="marmara-v1-a1a01197"`, `rollbackAvailable=true`).

### 4.3 Tahmini İşletme Maliyeti (RC-04 TCMB `18.12.2026`: `1 EUR = 55,0322 TRY`)

| Bileşen (KDV hariç, Hetzner Cloud referansı) | Aylık EUR | Aylık TRY | Not |
| --- | ---: | ---: | --- |
| CX23 (2 vCPU, 4 GB RAM, 40 GB NVMe — tek node Marmara/TR) | €5,99 | ₺329,64 | Mevcut 650 MiB TR RAM kullanımına rahatlıkla yeter |
| CX33 (4 vCPU, 8 GB RAM, 80 GB NVMe — önerilen üretim/build) | €8,99 | ₺494,74 | Paralel tile build + yüksek eşzamanlılık için önerilir |
| Storage Box BX11 (yedek PBF/tile arşivi, opsiyonel) | €3,20 | ₺176,10 | Sürümlü dataset yedekleme/rollback arşivi |
| HERE Routing v8 karşılaştırması (100.000 istek/ay) | ~$277,40 | ~₺14.237 | Self-hosted Valhalla marjinal istek ücreti **`₺0`** |

> Müşteri abonelik fiyatları değiştirilmemiştir. Destek/operasyon ve hukuki uyum maliyetleri ayrı bütçe kalemleridir.

## 5. ODbL Uyumluluğu, Kapsama Sınırları ve Açık Engeller

- **Lisanslar:** Valhalla motoru **MIT**; OSM ham verisi (`turkey-latest.osm.pbf`) **ODbL 1.0** (`© OpenStreetMap contributors`). Üretim dağıtımı öncesi ODbL atıf ve share-alike hukuki onayı zorunludur (`ODBL_LEGAL_REVIEW`).
- **Kapsama ve operasyonel sınırlar:**
  - HGS/köprü tarifeleri tile içine gömülü değildir; harici KGM/YİD tarife arşivi olmadan geçiş ücretleri `UNAVAILABLE`/`INCOMPLETE` kalır.
  - Türkiye OSM ağır vasıta kısıt etiketleri (`maxheight`, `maxweight`, `maxwidth`, `maxaxles`, `hazmat`) saha sertifikalı değildir.
  - Canlı trafik, anlık hava ve gerçek zamanlı yol kapamaları dahil değildir (statik hız hiyerarşisi).
  - ADR tünel kodları, feribot tarifeleri ve özel taşıma izinleri otomatik onaylanmaz.
  - Şehir merkezi `CITY_APPROXIMATE` sonuçları kapıdan kapıya teslimat doğrulaması değildir.
- **LD-03 / LD-04 bağımsız durum kontrolü:**
  - **LD-03 (KGM Tarifeleri):** `UcretlerYeni.aspx` üzerinde **20 resmî 2026 PDF** doğrulandı (LD-01'de 8 PDF / 48 satır aktarıldı; kalan 12 PDF'nin ayrıştırılması bekleniyor). `vatandas.kgm.gov.tr/Toll/GetTolls` canlı (`HTTP 405, Allow: POST`).
  - **LD-04 (Yakıt Kaynakları):** EPDK LPG günlük bülteni canlı (`LIVE`). `EPDK_FUEL_PETROL` daha önceki 429 hız sınırı nedeniyle dikkatli/günlük düşük frekanslı çekim veya kurumsal erişim izni bekliyor.
- **Kalan engeller (`NO-GO`):**
  - `ODBL_LEGAL_REVIEW`: ODbL 1.0 hukuki onayı.
  - `TOLL_ARCHIVE_INCOMPLETE`: Kalan 12 KGM 2026 PDF ve gişe-gişe matrisinin bağlanması (`vatandas.kgm.gov.tr/Toll/GetTolls` + saha HGS doğrulaması).
  - `COMMERCIAL_TRUCK_VALIDATION`: `HERE_API_KEY` / `PTV_API_KEY` olmadan ticari kamyon kısıt karşılaştırması yapılamamıştır.
  - `LIVE_TRAFFIC_UNAVAILABLE`: Canlı trafik ve saha hız doğrulaması yoktur.
  - `LOCAL_DB_E2E_NOT_EXECUTED`: Bu izole worktree'de `.env` ve ayrı E2E sunucusu olmadığı için tam `test:integration`, `test:migration`, `test:e2e`, `test:e2e:backend` paketleri çalıştırılmadı.

## 6. Doğrulama Kanıtları Özeti

- `pnpm lint && pnpm typecheck`: **12/12 PASS** (0 hata, 0 uyarı)
- `pnpm build`: **7/7 PASS** (`apps/web` 55/55 statik sayfa, `apps/api` ve tüm paketler)
- Birim testleri (`ld02-custom-valhalla`, `live-data`, `routing`): **27/27 PASS**
- `infrastructure/marmara/test_tomtom.py`: **3/3 PASS**
- Semgrep (`scripts/semgrep-trust.yml`, 3 değiştirilen TS dosyası): **0 bulgu**
- Canlı `TruckRoutingEngine` + `CustomRoutingAdapter` + `TollEngine` + `CPIE` + `EU 561` testi (Tekirdağ → İstanbul boş `142,65 km` + İstanbul → Bursa yüklü `221,07 km`, `3` alternatif, `tollCoverage=UNAVAILABLE`, `totalCost=null`): **PASS** (`1,3 sn`)
- Canlı `fetchValhallaReleaseSnapshot` LD-01 sağlık probu: **PASS** (`localTilesReady=true`, `checksumMd5=a1a01197...`)
- Canlı Marmara (24/24) ve Tüm Türkiye (9/9) koridor doğrulaması, gecikme/eşzamanlılık ölçümü ve sıfır kesintili rollback: **PASS**
