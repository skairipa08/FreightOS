# FreightOS Gerçek Harita Standardı (`REAL_MAP_STANDARD.md`)

**Durum:** Kalıcı · Bağlayıcı · İstisnasız  
**Bağlayıcı Kurucu Kararı (`TR-ONLY-01`):** Aksi açıkça değiştirilene kadar FreightOS **yalnızca Türkiye (`TR`)** kapsamındadır. Önceki Avrupa/BG genişleme hedefleri pasife alınmıştır; Avrupa donanım/sağlayıcı gereksinimleri aktif engel değildir.  
**Kapsam:** Mevcut ve gelecekteki tüm FreightOS yüzeyleri (kamusal web sitesi, `/map-demo`, `/app` demo çalışma alanı, `/private-workspace`, `/driver`, `/admin`, mobil/PWA görünümleri, gömülü harita önizlemeleri ve yönetim panelleri).

---

## 1. Bağlayıcı İlke

> **Demo modunda sentetik iş kayıtları (örnek şirketler, yükler, fiyatlar, simüle edilmiş seferler) kullanılabilir. Sentetik coğrafya, sahte yol ağı, boş arka planlı rota çizgisi ve düz çizgi (kuş uçuşu / Haversine) rota yaklaşımı ürünün tamamında kesinlikle yasaktır.**

Mevcut Düzce–Sakarya gerçek OSM vektör harita demosu yalnızca **asgari görsel taban çizgisidir**; nihai coğrafi kapsam **81 ilin tamamı, ilçeler ve mevcut sokak düzeyi OSM detayı** ile desteklenen Avrupa koridorlarıdır.

## 2. Zorunlu Mimari Kurallar

1. **Tek Paylaşılan Harita Çekirdeği:** Kullanıcıya görünen her harita yüzeyi `apps/web/src/components/map/FreightOSMap.tsx` (MapLibre GL JS v5 + PMTiles vektör altlık) çekirdeğini kullanır. Bağımsız/kopuk SVG veya özel boş stil (`background`-only) harita motorları yasaktır.
2. **Gerçek Vektör Altlık (PMTiles):** Her harita yüzeyi gerçek OpenMapTiles şemalı `.pmtiles` vektör katmanlarını (`water`, `landcover`, `landuse`, `park`, `transportation`, `transportation_name`, `building`, `place`, `boundary`) HTTP Range (`206 Partial Content`) desteğiyle yükler.
3. **Gerçek Yol Ağı Geometrisi:** Rota çizgileri yalnızca doğrulanmış yönlendirme motorundan (self-hosted Valhalla 3.9.3 veya yetkili ticari sağlayıcı: HERE / PTV Logistics) gelen gerçek yol geometrisini içerir.
4. **Düz Çizgi ve Haversine Yasağı:** Operasyonel eşleştirme, dönüş yükü, boş km, CPIE, ekonomik sıralama ve kullanıcıya sunulan rota geometrilerinde kuş uçuşu / Haversine / Bezier yay fallback'leri **asla** üretilmez.
5. **Açık Hata ve Kurtarma Durumları (Runtime Güvenlik Ağı):**
   - Yönlendirme servisi (Valhalla) erişilemiyorsa gerçek çalışan vektör altlık harita korunur ve açık bir `UNAVAILABLE` / yeniden deneme durumu gösterilir.
   - Altlık harita (PMTiles) yüklenemiyorsa boş tuval üstüne rota çizilmez; açık ve kurtarılabilir bir hata kartı gösterilir.
   - *Not:* Zarif hata ekranı bir çalışma zamanı güvenlik önlemidir; kabul testi başarısı sayılmaz.
6. **Atıf, Lisans ve Veri Kökeni:** Her harita görünümünde `© OpenMapTiles © OpenStreetMap contributors` (ODbL-1.0 / CC-BY-4.0) atfı görünür tutulur. Simüle edilmiş hareket/takip her zaman açıkça `Simüle Edilmiş Takip / Canlı GPS Değildir` etiketi taşır.
7. **Harita Sağlayıcı Politikaları:** Kamuya açık OSM tile sunucularına toplu indirme yapılmaz. Kamuya açık Nominatim otomatik tamamlama (autocomplete) arka ucu olarak kullanılmaz. Arama ve geokodlama, yerel OSM dizini üzerinden self-hosted olarak sunulur.

## 3. Kesinlikle Yasaklanan Desenler

- Boş arka plan (`background`-only style veya düz renk SVG/canvas) üzerine çizilmiş rota çizgileri
- Sahte veya şematik SVG coğrafya (`CorridorSchematic`, `admin/map.tsx` vb.)
- Bezier / yay eğrileriyle çizilmiş temsili koridor bağlantıları (`CorridorNetwork`, `Network3d` vb.)
- Sabit kodlanmış dekoratif rotalar veya rastgele / uydurma `[lng, lat]` koordinatları
- Statik görsellerin etkileşimli harita gibi sunulması
- Gerçek zamanlı olmayan verilerin "Canlı GPS", "Canlı Trafik" veya "Sertifikalı Kamyon Navigasyonu" olarak etiketlenmesi
- Altlık yüklenmeden görünür rota katmanı bırakılması

Fixture/test geometrileri yalnızca otomatik test dosyaları altında (`tests/`, `*.test.ts`, `*.spec.ts`) bulunabilir.

## 4. Otomatik Regresyon Koruması

`scripts/check-real-map-policy.mjs` aracı her `lint` / CI koşusunda çalışma zamanı kaynak dosyalarını (`apps/web/src/`) tarayarak şunları engeller:

1. Yasaklanmış şematik/sahte harita bileşenlerinin (`CorridorSchematic`, `admin/map.tsx`, `Network3d`, `corridor-network.tsx` SVG/Three.js yay haritası) varlığı veya import edilmesi.
2. `new maplibregl.Map` çağrılarının paylaşılan `FreightOSMap` çekirdeği dışında boş/bağımsız stillerle oluşturulması.
3. Üretim/demo kodunda `haversine` / `crow-flies` / `straight-line fallback` rota geometrisi üretimi.
4. `tile.openstreetmap.org` veya `nominatim.openstreetmap.org` doğrudan istemci çağrıları.
5. `FreightOSMap.tsx` içinde `pmtiles` altlığı, ODbL atfı, WebGL ön kontrolü veya kurtarılabilir tile hata kalkanının kaldırılması.
6. Taşınabilir çalışma zamanı kodunda (`apps/web/src/`) sabit Windows harita yolu (`D:/FreightOS-*`) bulunması (`map-paths.ts` env değişkenleri kullanılmalıdır).
7. `/api/map-geocoding` üzerinde SQLite FTS5, katı koordinat doğrulaması (`parseStrictFiniteParam`), `OUTSIDE_COVERAGE` veya `GEOCODING_INDEX_UNAVAILABLE` (`503`) sözleşmelerinin kaldırılması.
8. **`no-fixture-routing-runtime`:** `apps/web/src/` çalışma zamanı dosyalarında `FixtureRoutingAdapter`, `FixtureTrafficProvider` veya `FixtureWeatherAdapter` kullanımı yasaktır. Operasyonel yönlendirme `/api/routing/demo` üzerinden `TruckRoutingEngine` + `CustomRoutingAdapter` + self-hosted Valhalla 3.9.3 + TR/BG FTS5 OSM diziniyle yürütülür (fixture adaptörleri yalnızca otomatik testlerde kalır).

## 5. Veri Depolama, Geokodlama ve Güncelleme Standartları

- Büyük coğrafi artefaktlar (`.osm.pbf`, `.pmtiles`, Valhalla `tiles/`, `tolls.sqlite`, `geocoding.sqlite`) **Git dışında** saklanır ve ortam değişkenleriyle yapılandırılır (`MAP_TILES_DATA_DIR`, `VALHALLA_DATA_DIR`, `GEOCODING_DB_PATH`).
- **Ölçülen Aktif Kapsam (TR + BG, `bbox [22.3, 35.8, 44.9, 44.3]`):**
  - Vektör Altlık (`tr-bg-omt-809e1980`): `turkey-bulgaria.pmtiles` — **`967,40 MiB`**, `581.197` tile (`z0–z14`, OpenMapTiles şeması, Planetiler 0.12.0, `421 sn` derleme, `previous.json` ile `turkey-omt-a1a01197`'ye geri alınabilir).
  - Yönlendirme Grafiği (`tr-bg-a1a01197-b21b0cb7`): **`1.328,0 MiB`**, `2.191` tile, `5.513.272` düğüm, `14.715.848` yönlü kenar, `1.650 sn` derleme (`previous.json` ile `turkey-probe-a1a01197`'ye geri alınabilir).
  - Geokodlama Dizini (`geocoding.sqlite`): **`155,7 MiB`**, `471.913` kayıt (TR: `82.916` yerleşim, `180.000` cadde/sokak, `113.135` adres, `20.516` POI; BG: `9.618` yerleşim, `46.886` cadde/sokak, `14.722` adres, `4.120` POI).
- **Öncelikli 17 Ülkeli Avrupa (EU) Depolama / Donanım Kısıtları (Ölçüm Bazlı Tahmin):**
  - Mevcut yerel ana makine: `15,2 GB` RAM (`Docker WSL2 3,83 GiB`, `6 vCPU`), `D:` üzerinde ~`50 GiB` boş alan (`C:` üzerinde ~`106 GiB`).
  - Öncelikli 17 ülke (`TR, BG, RS, RO, HU, AT, DE, FR, NL, BE, IT, CH, CZ, SK, SI, HR, PL`): ~`19–22 GiB` ham PBF, ~`25–30 GiB` Valhalla tile'ları, ~`25–35 GiB` PMTiles (`z0–z14`) → toplam ~`70–90+ GiB` çalışma SSD alanı ve `16–32 GiB` derleme RAM'i gerektirir.
  - Tüm Avrupa Geofabrik (`europe-latest.osm.pbf`): ham PBF ~`31–35 GiB`, PMTiles (`z0–z14`) ~`45–60 GiB`, Valhalla tile'ları ~`35–55 GiB` (≥`180 GiB` SSD, `16–32 GiB` RAM). Bu nedenle aktif güvenli en geniş bölge `TR + BG` olarak tutulmuştur (`HARDWARE_STORAGE_CONSTRAINED`).
- **Birleşik Operasyonel Yönlendirme (`/api/routing/demo` — `ROUTING-UNIFICATION-01`):**
  - `FixtureRoutingAdapter`, `apps/web/src/features/demo-workspace/routing.ts` ve tüm kullanıcıya açık çalışma zamanı yollarından kaldırıldı.
  - `/api/routing/demo`, `TruckRoutingEngine` + `CustomRoutingAdapter` + `OsmIndexedCustomAdapter` (`471.913` kayıtlık TR+BG FTS5 SQLite çözümleyici, 27 Bulgar il merkezi için üçlü `Latin ↔ Kiril ↔ OSM name:tr` takma ad desteği) üzerinden **kriptografik SHA-256 `trustAnchorVerified: true`** (`datasetVersion` + `artifactSha256`) doğrulamasıyla çalışır.
  - `FASTEST`, `AVOID_TOLLS` (`CHEAPEST`) ve `SHORTEST` alternatifleri döndürülür; eksik geçiş ücretleri asla sıfır yapılmaz (`completeTotalAmount: null`, `coverageStatus: 'UNAVAILABLE'`). Kapsam dışı ülkeler (`DE`, `FR` vb.) fail-closed `422 OUTSIDE_COVERAGE` döner.
  - Ölçülen canlı `/app/routes` gecikmeleri (`127.0.0.1:3200`, `tr-bg-a1a01197-b21b0cb7`): `İstanbul → Bursa` `1,88 sn` (önbellek `90 ms`), `Düzce → Sakarya` `361 ms–1,91 sn`, `İstanbul → Ankara` `316 ms–4,57 sn`, `Bursa → İzmir` `1,88–2,29 sn`, `İstanbul → Sofia` `2,09–2,58 sn`, `Sofia → Plovdiv` `624 ms–1,59 sn`.
  - Hazır rota ön ayarları (`R1–R6`) yalnızca doğrulanmış `TR + BG` kapsamıyla hizalandı (`DE`/`FR` ön ayarları kaldırıldı).
- **Ters Geokodlama ve Bilinen Dizin Sınırları:**
  - Ters arama önce öncelik değil **gerçek uzamsal mesafeye göre** SQLite içinde sıralanır ve hassasiyet eşiklerini zorlar (`address ≤ 0,5 km`, `street ≤ 2,0 km`, `poi ≤ 5,0 km`, `settlement ≤ 80,0 km`). Yalnızca `TR` ve `BG` ülke kodları desteklenir (`400 UNSUPPORTED_COUNTRY`).
  - Bulgaristan yerleşimleri birincil OSM Kiril (`София`, `Пловдив`) adlarıyla dizinlenmiştir; `/api/map-geocoding` çift yönlü Latin ↔ Kiril takma ad genişletmesiyle (`BG_CITY_ALIASES`: `Sofia ↔ София`, `Plovdiv ↔ Пловдив`, `Svilengrad ↔ Свиленград` vb.) hem Latin hem Kiril sorguları çözer. Kırsal/sanayi sokak adresleri OSM katkılarıyla sınırlıdır ve sertifikalı kapı numarası doğrulaması yerine geçmez.
- **Kapsam Kesişimi ve Tam Geometri Doğrulama (Fail-Closed):** `POST /api/map-routing/demo`, aktif PMTiles veya Valhalla `coverageBbox` meta verisi eksik/geçersizse **`503 COVERAGE_METADATA_UNAVAILABLE`** ile kapalı kalır. Durak koordinatlarıyla birlikte **dönen tüm rota geometrisinin her noktası** (tek bacak, çok duraklı bacaklar, birleştirilmiş geometri ve önbellek isabetleri dâhil) aktif kesişim bbox'ına göre doğrulanır (`422 ROUTE_GEOMETRY_OUTSIDE_COVERAGE`).
- **Bağımsız Render Düzeneği vs. Ürün Arayüzü Kabulü:** `scripts/verify-81-provinces-tiles.mjs` içindeki 81 il `z=13` doğrulaması, tüm 81 il merkezinde gerçek PMTiles `HTTP 206` vektör döşemelerini ve WebGL piksellerini doğrulayan **bağımsız MapLibre+PMTiles render düzeneğidir**. Ürün arayüzü kabulü ise paylaşılan **`FreightOSMap`** bileşeni üzerinde `/`, `/map-demo`, `/app/overview`, `/app/fleet`, `/app/routes` ve `/admin` ekranlarında (`tests/e2e/map-demo.spec.ts`, `scripts/verify-demo-workflows.mjs`, `scripts/verify-cross-browser-cwv.mjs`) ayrı olarak doğrulanır.
- Her veri seti `manifest.json` içinde kaynak URL, MD5, SHA-256, bbox, min/max zoom, derleme zamanı ve bilinen kısıtları taşır.
- Güncelleme ve kurtarma adımları:
  - Vektör altlık: `infrastructure/map-tiles/README.md` (`build_vector_tiles.py`, `turkey` ve `turkey-bulgaria`)
  - Yönlendirme grafiği: `infrastructure/valhalla/README.md` (`build_dataset.py`, `turkey` ve `turkey_bulgaria`)
  - Geokodlama dizini: `infrastructure/geocoding/build_geocoding_index.py`
  - Başlatma ve sağlık doğrulama: `START_FREIGHTOS.cmd` / `infrastructure/windows-dev.ps1` (`/api/map-tiles/health`, `/api/map-geocoding?mode=health`, `http://127.0.0.1:18077/health`)
  - İzole Tailscale HTTPS önizleme: `https://desktop-n7hg9id.taila343e5.ts.net:8443 -> http://127.0.0.1:3200` (mevcut `443 -> 3000` kuralından bağımsızdır; `MAP_TRUST_PROXY=true` yalnızca izole Tailnet loopback proxy arkasında etkindir).
