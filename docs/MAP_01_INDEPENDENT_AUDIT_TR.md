# MAP-01 · Gerçek Dünya 3D Harita ve Düzce–Sakarya Yük Simülasyonu — Bağımsız Denetim Raporu

- **Tarih:** 25 Aralık 2026
- **Dal:** `real_world_3d_mapping`
- **Kaynak Commit:** `2826ee7`
- **Yayın Durumu:** Yerel demo **BAŞARILI**, üretim dağıtımı **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`, ODbL hukuki onayı ve canlı ticari doğrulamalar açık).

## 1. Uçtan Uca Mimari ve Veri Akışı İzlemesi

| Katman | Gerçekleşen Bileşen | Doğrulama Kanıtı |
| --- | --- | --- |
| OSM Ham Veri | `D:/FreightOS-valhalla-data/downloads/turkey-latest.osm.pbf` (`657.425.129` bayt, MD5 `a1a0119710114b7ca5b20ec9da4b2c0d` doğrulandı) | Mükerrer indirme yapılmadan yeniden kullanıldı. |
| Koridor Kırpma | `osmium extract --strategy=complete_ways --bbox=30.15,40.55,31.50,41.15` → `duzce-sakarya.osm.pbf` (`8,55 MiB`) | `D:/FreightOS-map-data/extracts/` (Git dışı). |
| Vektör Tile Üretimi | `infrastructure/map-tiles/build_vector_tiles.py` (Planetiler 0.12.0, `--nodemap-type=compact --storage=ram --maxzoom=15 --languages=tr,en,de`) | `duzce-sakarya.pmtiles` (`18,99 MiB`, `12.028` tile, SHA-256 `77f645e00bb219bd...`), **16 sn** derleme. |
| Türkçe Glif Fontları | `apps/web/public/map-fonts/Noto Sans {Regular,Medium}/{0-255,256-511,512-767,8192-8447}.pbf` (SIL OFL, `protomaps/basemaps-assets`) | ~730 KB, dış CDN bağımlılığı yok; `İ, ı, Ş, ş, Ğ, ğ, Ü, ü, Ö, ö, Ç, ç` doğrulandı. |
| HTTP Range Sunucusu | `apps/web/src/app/api/map-tiles/[file]/route.ts` + `/api/map-tiles/health` | `GET` `Range: bytes=0-127` → `HTTP 206 Partial Content`, `Accept-Ranges: bytes`, `Content-Range`, path traversal → `HTTP 400`. |
| Yönlendirme Motoru | Mevcut self-hosted `freightos/valhalla-gateway:3.9.3` (`127.0.0.1:18077:8077`, loopback-only) | `turkey-probe-a1a01197`, `1.816` tile, `osmMd5Verified=true`, LD-03 tarife arşivi bağlı (`12.396` fiyat, `377` gişe, `10` köprü). |
| Demo Rota Proxy | `apps/web/src/app/api/map-routing/demo/route.ts` (SSRF korumalı loopback beyaz liste) | Düzce → Sakarya 40t TIR: **2 gerçek alternatif** (`70,69 km / 53 dk / 693 nokta` + `78,27 km / 54 dk / 946 nokta`). |
| Birleşik Harita Bileşeni | `apps/web/src/components/map/{FreightOSMap,freightos-map-style,truck-playback,truck-3d-layer,map-config,CorridorPreviewCard}` | Tek yapılandırma, 2D/3D, `fill-extrusion` 3D binalar, lazy-loaded Three.js 3D TIR, oynatma denetimleri. |
| Ekran Entegrasyonları | `/map-demo`, `route-map.tsx` (SVG kaldırıldı), `pilot-map.tsx` (`/turkey-roads.geojson` kaldırıldı), `overview.tsx`, `fleet.tsx`, `trips.tsx` | Tüm yüzeyler aynı `FreightOSMap` bileşeni ve kanonik `[lng, lat]` koordinatlarını tüketir. |

## 2. Bağımsız Denetim Bulguları ve Kapatılan Sorunlar

| # | Önem | Bulgu | Çözüm |
| --- | --- | --- | --- |
| 1 | **Kritik** | Planetiler varsayılan `--nodemap-type=array --storage=mmap` Windows Docker mount'unda 112 GB seyrek dosya oluşturup disk hatasına yol açtı. | `tmp` temizlendi; `build_vector_tiles.py` bölgesel üretimde `--nodemap-type=compact --storage=ram` kullanacak şekilde düzeltildi (16 sn, 52,6 GB boş). |
| 2 | **Yüksek** | `fonts.openmaptiles.org` HTTP yanıtı PBF yerine 3 KB HTML döndürdü. | Dosyalar silindi; gerçek SIL OFL `Noto Sans Regular/Medium` ikili PBF glifleri `protomaps/basemaps-assets` kaynağından doğrulanarak (`62–126 KB`) yüklendi. |
| 3 | **Yüksek** | Açık tema harita araç çubuğu butonları koyu `--fos-bg-elevated` arka planı miras alarak düşük kontrast oluşturdu. | `.fos-map-card.is-light .fos-map-chip` ve `.fos-map-speed-select` için yüksek kontrastlı açık tema stilleri eklendi. |
| 4 | **Yüksek** | `speed` varsayılanı `4` olduğu için `[0.5,1,2,5,10,20]` listesinde eşleşmeyip `0.5×` görünüyordu. | Varsayılan hız `5` olarak düzeltildi. |
| 5 | **Yüksek** | Oynatma döngüsündeki `easeTo` çağrısı, `3D Kamyon` `flyTo` yakınlaştırma animasyonunu iptal ediyordu. | `cameraLockUntilRef` eklendi ve takip `setCenter`/`setBearing` olarak ayrıştırıldı (`Zoom 16 · Eğim 60°` doğrulandı). |
| 6 | **Yüksek** | Three.js `s.makeScale(scale, -scale, scale)` negatif Y ölçeklemesi nedeniyle arka yüz elemesi (`back-face culling`) TIR gövdesini gizliyordu. | Materyallere `side: THREE.DoubleSide` eklendi; Düzce caddesinde 3D TIR katı ve gölgeli biçimde görsel olarak doğrulandı. |
| 7 | **Orta** | `DuzceSakarya` kırpımı `marmara.osm.pbf` üzerinden yapıldığı için doğu sınırındaki (`31.50`) bazı ilişkilerde `Missing location for node` uyarısı oluştu. | Koridor içi tüm yol/bina/etiketler etkilenmedi; gelecekteki yeniden üretimde doğrudan `turkey-latest.osm.pbf` üzerinden kırpılması önerilir. |
| 8 | **Orta** | `active.json` dosyasında atıf yalnızca `© OpenStreetMap contributors` idi (yeni `build_vector_tiles.py` güncellemesi öncesi üretildi). | UI (`MAP_CONFIG.osmAttribution`) zaten `© OpenMapTiles © OpenStreetMap contributors · ODbL` göstermektedir. Sonraki build `active.json` alanını da güncelleyecektir. |

## 3. Doğrulama ve Test Kanıtları

- **Birim testleri (`node --test scripts/test-map-playback.mjs`):** **8/8 PASS** (`[lng, lat]` doğrulama, bbox, PMTiles URL, yön/açı sarmalama, mesafe korunumu, kesintisiz tamamlanan/kalan ayrımı).
- **ESLint (`pnpm --filter web lint`):** **0 hata, 0 uyarı**.
- **Monorepo Derleme (`pnpm build`):** **7/7 paket PASS** (`57/57` Next.js sayfası, `/map-demo` ve `/api/map-*` rotaları dâhil).
- **TypeScript (`pnpm typecheck`):** **12/12 görev PASS**.
- **Playwright E2E (`pnpm test:e2e tests/e2e/map-demo.spec.ts`):** **1/1 PASS** (`18,1 sn`, sıfır konsol hatası, `HTTP 206` Range, path traversal `400`, canlı Valhalla Düzce→Sakarya, 2D/3D, oynatma ve `390px` mobil taşma `<= 4px`).
- **Görsel Kanıtlar (`docs/screenshots/map-01/`):**
  - `01-duzce-sakarya-corridor.png` — Düzce–Sakarya koridoru, gerçek D-100 & O-4 alternatifleri, açık tema.
  - `02-duzce-sakarya-2d.png` — 2D kamera geçişi.
  - `03-duzce-3d-streets-buildings.png` — Düzce şehir içi 3D OSM binaları ve Türkçe sokak/POI etiketleri.
  - `04-moving-truck-playback.png` — Gümüşova/D-100 üzerinde yeşil/mavi ayrışmış rota (`27,42 km` / `43,27 km`, `278°`).
  - `05-mobile-map-demo.png` — `390px` mobil duyarlı görünüm.
  - `06-truck-3d-closeup.png` — Düzce şehir içi (`Mansur Bayram Cad.`, `Kuyumcu Sok.`, `D-100`) 3D eklemli FreightOS TIR yakın çekimi.

## 4. Kalan Engeller ve Üretim Sınırları (`NO-GO`)

- **Canlı GPS / Telematik:** Oynatma **simüle edilmiş rota takibidir**; canlı araç GPS verisi bağlı değildir ve açıkça etiketlenmiştir.
- **Arazi DEM (Elevation):** Yerel lisanslı DEM arşivi bağlı değildir; dış sunuculara sessiz çağrı yapılmaz.
- **Bina Yükseklikleri:** OSM `height` / `building:levels` etiketleri yoksa varsayılan `9 m` tahmini yükseklik kullanılır; fotogerçekçi uydu/Street View yoktur.
- **ODbL / CC-BY Hukuki İnceleme & Ticari Doğrulama:** `LIVE_DATA_PRODUCTION_GATE=false`, canlı trafik/HGS doğrulaması ve `ODBL_LEGAL_REVIEW` açık kalmaktadır.

## 5. MAP-01-FIX Güvenlik, Entegrasyon ve Kapanış Güncellemesi (25 Aralık 2026)

- **Güvenlik Sertleştirmesi (`apps/web/src/app/api/_lib/map-security.ts`):**
  - PMTiles uç noktası (`/api/map-tiles/[file]`) yalnız `active.json` izin listesini (`active.pmtiles` veya aktif dosya adı) sunar; `realpathSync` symlink kaçış koruması, tek Range parçası sınırı (`16 MiB`), `>64 MiB` arşivlerde zorunlu Range (`416`), çoklu Range reddi (`416`), `600 istek/dk` oran sınırı ve güvenli hata mesajları eklendi.
  - `/api/map-routing/demo`: CSRF `Origin` kontrolü (`403`), `16 KB` gövde sınırı (`413`), `30 istek/dk` oran sınırı (`429`), sıkı loopback Valhalla kilidi, **tam `[lng, lat]` koordinat** ve **en fazla 3 ara durak (`waypoints`)** desteği eklendi.
- **MapLibre Yeniden Oluşturma Engeli:** `applyMapThemeInPlace` ve `apply3DBuildingsInPlace` ile tema, 3D bina, 2D/3D ve alternatif değişikliklerinde **MapLibre örneği yeniden oluşturulmaz** (`data-map-init-count === "1"`).
- **Yetkili Veri Entegrasyonu:** Jenerik `CorridorPreviewCard` kaldırıldı. `OperationsDataMap` ile `overview.tsx` ve `fleet.tsx` yalnız yetkili kayıtların gerçek `lastKnownLat`/`lastKnownLng` konumlarını otomatik çerçeveleyerek çizer (`16/16` demo araç konumu doğrulandı; canlı GPS `UNAVAILABLE`); `trips.tsx` içinde sahte demo haritası kaldırıldı.
- **`START_FREIGHTOS.cmd` / `infrastructure/windows-dev.ps1`:** Yerel `active.json`, `/api/map-tiles/health` ve `freightos-valhalla-valhalla-gateway-1` otomatik başlatma/sağlık kontrolü eklendi.
- **Gerçek Ölçümler (`docs/screenshots/map-01/perf-metrics.json`):** `rangeFirstProbeMs: 14 ms`, `desktopFps: 61.2`, `jsHeapMb: 31.57 MB`, `mapInitCountAfterToggles: 1`, `mobileOverflowPx: 0 px`, tek bacak `70,688 km`, ara duraklı `Düzce→Hendek→Sakarya` `71,93 km`, tam koordinat `70,648 km`.
- **Doğrulama:** `node --test scripts/test-map-playback.mjs` (**8/8**), `web lint` (**0/0**), `pnpm build` (**7/7**), `pnpm typecheck` (**12/12**), `tests/e2e/map-demo.spec.ts` (**1/1**, güvenlik 206/416/400/404/403/413 + Dashboard/Filo ekran görüntüleri `07`–`08`).

## 6. MAP-01-FIX-02 Bağımsız Denetim Düzeltmeleri (26 Aralık 2026)

PR #68 (`real_world_3d_mapping`, önceki HEAD `db27c93`) üzerindeki bağımsız denetim bulgularının tamamı düzeltildi ve hedefli regresyon testleriyle doğrulandı.

| # | Önem | Bulgu | Uygulanan Çözüm | Doğrulama |
| --- | --- | --- | --- | --- |
| 1 | **Yüksek** | `tests/e2e/map-demo.spec.ts` gövde ortasında `test.skip(!tileHealth.pmtilesReady)` çağırarak tüm sonraki doğrulamaları atlıyordu. | Test paketi 4 bağımsız `test.describe` bloğuna bölündü: (1) Güvenlik/proxy korumaları (her zaman çalışır), (2) Harita UI & dürüst `UNAVAILABLE` durumları (her zaman çalışır), (3) Dashboard & Filo yetkili entegrasyonu (her zaman çalışır), (4) Self-hosted PMTiles & Valhalla entegrasyonu (yerel / self-hosted runner). | Yerel: **4/4 PASS (0 skipped)**; CI sonuçları PR #68 üzerinde ayrıca raporlanır (atlanan testler asla geçti sayılmaz). |
| 2 | **Yüksek** | `overview.tsx` rota geometrisi geçirmiyor; `OperationsDataMap` yalnız araç noktalarını çiziyor; `trip-gps.tsx` `plan()` yanıtındaki geometrileri atıyordu. | `overview.tsx` yetkili `GET /routing/snapshots?limit=20` ve `GET /routing/snapshots/:id` (en fazla 3) çağrılarıyla kanonik `[lng, lat]` geometrileri `OperationsDataMap` bileşenine aktarır. `trip-gps.tsx` açılışta seferin kayıtlı anlık görüntüsünü yükler, `plan()` sonrasında `res.alternatives` geometrisini koruyarak `PilotMap` üzerinde çizer. | `web lint` (**0/0**), `pnpm build` (**7/7**), `pnpm typecheck` (**12/12**), `map-demo.spec.ts` Test 3 & Test 4 **PASS**. |
| 3 | **Orta** | `OperationsDataMap` canlı GPS `UNAVAILABLE` iken `statusBadge.tone = 'live'` kullanıyordu. | `OperationsDataMap` içinde `tone` değeri `demo ? 'warning' : 'info'` olarak düzeltildi; `trip-gps.tsx` yalnız `<= 90 sn` taze sürücü paylaşımında `'live'` tonunu kullanır. `.fos-map-pill.is-info` eklendi. | Test 3: `.fos-map-pill.is-live` sayısı **0**; `07` ve `08` ekran görüntülerinde görsel doğrulama **PASS**. |
| 4 | **Yüksek** | `map-security.ts` güvenilen proxy sınırı olmadan `x-forwarded-for` / `x-real-ip` / `x-forwarded-host` başlıklarına güveniyordu; hız sınırlayıcı süreç-yerel (`PROCESS_LOCAL`). | `MAP_TRUST_PROXY !== 'true'` iken tüm yönlendirme başlıkları yok sayılır (`:direct` kovası ve gerçek `host`). Güvenilir proxy aktifse `X-Forwarded-For` sağdan `MAP_TRUSTED_PROXY_HOPS` kadar soyulur. `scope: 'PROCESS_LOCAL'` açıkça döner; çok örnekli üretimde paylaşımlı ingress sınırlaması zorunludur. | `scripts/test-map-security.mjs` (**5/5 PASS**), Test 1 sahte `X-Forwarded-Host` → **403**. |
| 5 | **Orta** | `build_vector_tiles.py` `:latest` imaj etiketi kullanıyor ve büyük derleme öncesi kaynak kontrolü yapmıyordu. | Planetiler **0.12.0** kesin digest ile sabitlendi (`sha256:299c15ae274958c668d5b8fce4c162582becf7c944e7639865dc44006c996e2c`); `compact`+`ram` varsayılan yapıldı (112 GiB Windows sparse-disk riski önlendi), `check_resources()` eklendi (`--force-low-resources` ile bilinçli geçilebilir) ve `manifest.json` içine `generatorDigest`, `resolvedGeneratorVersion`, `storageMode`, `nodemapType` yazılıyor. | `python -m py_compile` **PASS**; `README.md` güncellendi. |
| 6 | **Orta** | Aktif arşiv uç noktası `Cache-Control: public, max-age=3600` döndürdüğü için veri değişiminden sonra bayat/karışık Range riski vardı. | `health` içerik sürümlü `/api/map-tiles/<dosya>.pmtiles?v=<sha12>` URL'si döner (yalnız bu URL `immutable`). Değişken `active.pmtiles` ve sürümsüz istekler `public, no-cache, must-revalidate` alır. Uyuşmaz `?v=` → **409**, bayat `If-Range` → **200/412** (asla **206** değil). ETag içerik `sha12` önekini içerir. | Test 4: `206` immutable, alias `must-revalidate`, `?v=` mismatch **409**, bayat `If-Range` **200/412**, çoklu Range **416** **PASS**. |

### 6.1 Rota Geometrisi Geri Dönüş (Fallback) Davranışı Spesifikasyonu

FreightOS harita ve sefer ekranlarında rota geometrisi çözümlemesi aşağıdaki katı sırayı izler; **kuş uçuşu, Haversine veya düz çizgi geometrisi hiçbir koşulda üretilmez**:

1. **Kayıtlı Yetkili Rota Anlık Görüntüsü (`RouteSnapshot`):** Öncelikle aynı `organizationId` kapsamında ilgili `tripId` ile eşleşen en güncel anlık görüntü (genel bakışta eşleşen yoksa en son 3 yetkili anlık görüntü) `GET /routing/snapshots` ve `GET /routing/snapshots/:id` uç noktalarından yüklenir. Yalnız `isValidLngLat` doğrulamasından geçen ve en az 2 noktalı `legs[].geometry` dizileri çizilir.
2. **Kullanıcı Tetiklemeli Anlık Hesaplama:** Sefer detayında (`trip-gps.tsx`) yetkili kullanıcı rota planlamayı çalıştırdığında dönen `alternatives[].legs[].geometry` verisi korunur ve haritada gösterilir; izole `/map-demo` ekranı yalnız loopback Valhalla 3.9.3 üzerinden demo rotası üretir ve şirket verisiyle karıştırılmaz.
3. **Açık `UNAVAILABLE` Durumu (Son Aşama):** Kayıtlı veya hesaplanmış geçerli karayolu geometrisi yoksa harita sahte çizgi üretmez; `OperationsDataMap` ve `trip-gps.tsx` açıkça **`Rota geometrisi: UNAVAILABLE`** mesajı gösterir. Araç konumu (`lastKnownLng`/`lastKnownLat`) yalnız kayıtlı son bilinen nokta olarak işaretlenir; canlı GPS bağlı veya `<= 90 sn` taze değilse `'live'` rozeti asla gösterilmez.

### 6.2 Somut Kabul Kontrol Listesi

- [x] `map-demo.spec.ts` içinde gövde ortası `test.skip` kaldırıldı; güvenlik, UI `UNAVAILABLE` ve dashboard/filo testleri her zaman çalışıyor.
- [x] `overview.tsx` ve `trip-gps.tsx` yetkili `RouteSnapshot` / `routing/calculate` geometrilerini haritaya aktarıyor; eksik olduğunda açıkça `Rota geometrisi: UNAVAILABLE` gösteriyor.
- [x] `OperationsDataMap` canlı GPS `UNAVAILABLE` iken `.fos-map-pill.is-live` göstermiyor (`demo → warning`, kayıtlı → `info`).
- [x] `map-security.ts` varsayılan olarak `X-Forwarded-For` / `X-Real-IP` / `X-Forwarded-Host` başlıklarını yok sayıyor ve `PROCESS_LOCAL` kapsamını raporluyor.
- [x] `build_vector_tiles.py` kesin Planetiler digest'i sabitliyor, disk ön kontrolü yapıyor ve `compact`+`ram` kullanıyor.
- [x] PMTiles Range sunucusu sürümlü URL'leri `immutable`, değişken `active.pmtiles` takma adını `no-cache, must-revalidate` olarak sunuyor; `?v=` uyumsuzluğunda `409`, bayat `If-Range` durumunda `206` dışı yanıt veriyor.
- [x] `scripts/test-map-playback.mjs` + `scripts/test-map-security.mjs` **13/13 PASS**, `web lint` **0/0**, `pnpm build` **7/7**, `pnpm typecheck` **12/12**.
- [x] Yerel `map-demo.spec.ts` **4/4 PASS (0 skipped)**, `pilot-readiness.spec.ts` + `routing.spec.ts` + `signature-design.spec.ts` **3/3 PASS**.
- [x] Güncellenmiş görsel kanıtlar (`docs/screenshots/map-01/07-dashboard-operations-map.png`, `08-fleet-positions-map.png`, `perf-metrics.json`: `datasetVersion: 77f645e00bb2`, `rangeFirstProbeMs: 12 ms`, `desktopFps: 61`, `jsHeapMb: 29.75 MB`, `mapInitCountAfterToggles: 1`, `mobileOverflowPx: 0`). *(Not: `rangeRequests206Count: 0`, önceki çalıştırmada `immutable` önbelleğe alınan Range yanıtlarının tarayıcı tarafından yeniden kullanılmasındandır.)*
- [ ] **Üretim Yayını (Kapalı):** `LIVE_DATA_PRODUCTION_GATE=false` (**NO-GO**); çok örnekli üretim ingress hız sınırlaması, ODbL hukuki incelemesi, canlı GPS/trafik/DEM kaynakları ve Marmara/Türkiye vektör arşivi üretimi açık kalmaktadır.

## 7. MAP-01-FIX-03 Odaklı Denetim Düzeltmeleri (26 Aralık 2026)

PR #68 (`real_world_3d_mapping`, önceki HEAD `9f98da1`) üzerindeki 4 bağımsız denetim bulgusu minimal hedefli doğrulama ile kapatıldı:

| # | Önem | Bulgu | Uygulanan Çözüm | Durum |
| --- | --- | --- | --- | --- |
| 1 | **Yüksek** | `DuzceSakaryaDemo.tsx` yalnız `pmtilesReady` kontrol ediyor, Valhalla hazır değilken rota isteği gönderebiliyordu. | `GET /api/map-routing/demo?probe=1` bağımsız sağlık kontrolü eklendi (varsayılan `503` korundu; `?probe=1` HTTP `200` + `valhallaReady: false`). `DuzceSakaryaDemo.tsx` PMTiles ve Valhalla'yı `Promise.all` ile bağımsız sorgular; `valhallaReady !== true` iken rota isteği göndermez, butonu devre dışı bırakır ve ayrı `UNAVAILABLE` durumları gösterir. | **DÜZELTİLDİ** (hedefli lint + typecheck PASS; canlı tarayıcı E2E bilinçli çalıştırılmadı) |
| 2 | **Yüksek** | `sanitizeLineCoords` / `createPlaybackIndex` bozuk ara noktaları silip kalan noktaları düz çizgiyle birleştiriyordu; `FreightOSMap` kopuk bacakları birleştiriyordu. | `validateContinuousLineCoords` (tek bozuk noktada tüm bacağı reddeder), `splitValidLineSegments` (geçerli bitişik alt parçaları ayırır) ve `joinContinuousLegs` (kopuk `>150 m` veya bozuk bacakları reddeder) eklendi. `sanitizeLineCoords` ve `createPlaybackIndex` katı red moduna alındı. `map-routing/demo` çok duraklı zincirde `>250 m` kopukluğu `422 DISCONNECTED_MULTI_STOP_GEOMETRY` ile reddeder. Sürekli geometri yokken oynatma devre dışı bırakılır. | **DÜZELTİLDİ** (`test-map-playback.mjs` PASS) |
| 3 | **Yüksek** | `isAllowedOrigin` yalnız `host` karşılaştırıyor, şema (`http:`/`https:`) ve port doğrulamasını kaçırıyordu. | Tam köken doğrulaması eklendi: şema (`http:`/`https:`), küçük harf hostname ve normalize edilmiş port; HTTP/HTTPS uyuşmazlığı, port uyuşmazlığı, virgül enjeksiyonlu `X-Forwarded-*` ve kimlik bilgili host reddedilir. `MAP_TRUST_PROXY=true` tek başına proxy güveni sağlamaz (yalnız izole, başlık ezen ingress arkasında geçerlidir) uyarısı `map-security.ts` ve `README.md` içine eklendi. | **DÜZELTİLDİ** (`test-map-security.mjs` PASS) |
| 4 | **Orta** | `trip-gps.tsx` ve `TripLocations` gelecek tarihli GPS zaman damgalarını kabul edebiliyor; sunucu alım zamanı (`receivedAt`) tutmuyordu. | `packages/contracts/src/trips.ts` çıktısına `receivedAt` eklendi (istemci girdisine kapalı). `TripLocations` strict `0 <= ageMs <= 90_000` kuralına geçti ve sunucu `receivedAt` döndürür; `trips.ts` `/progress` çağrısında bunu soyarak gateway sözleşmesini korur. `isGpsFixFresh` sunucu `receivedAt` değerini tercih edip gelecek/bayat kayıtları reddeder. | **DÜZELTİLDİ** (`apps/api/dist/test/unit.test.js` 6/6 + `test-map-playback.mjs` PASS) |

- **Çalıştırılan hedefli testler (minimal politika):**
  - `node --test scripts/test-map-playback.mjs scripts/test-map-security.mjs`: **15/15 PASS** (`395 ms`)
  - `pnpm --filter @freightos/contracts build && pnpm --filter api exec tsc && node --test apps/api/dist/test/unit.test.js`: **6/6 PASS** (`2,7 s`)
  - Değiştirilen 8 web dosyasına özel `eslint`: **0 hata / 0 uyarı**
  - `pnpm --filter web typecheck`: **PASS**
- **Bilinçli çalıştırılmayan / doğrulanmamış alanlar:** Tam Playwright E2E, tam entegrasyon paketleri, tam monorepo `pnpm build` ve tekrarlanan CI koşuları minimal test politikası gereği çalıştırılmadı. Canlı `DuzceSakaryaDemo` tarayıcı probe davranışı ve çok duraklı `422` gateway yanıtı ayrıca tam entegrasyon ortamında doğrulanmalıdır. `LIVE_DATA_PRODUCTION_GATE=false` (**NO-GO**).
