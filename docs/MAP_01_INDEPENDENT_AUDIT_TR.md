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
