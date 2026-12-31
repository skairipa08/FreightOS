# FreightOS Gerçek Harita Standardı (`REAL_MAP_STANDARD.md`)

**Durum:** Kalıcı · Bağlayıcı · İstisnasız  
**Bağlayıcı Kurucu Kararı (`TR-ONLY-01`):** Aksi açıkça değiştirilene kadar FreightOS **yalnızca Türkiye (`TR`)** kapsamındadır. Önceki Avrupa/BG genişleme hedefleri pasife alınmıştır; Avrupa donanım/sağlayıcı gereksinimleri aktif engel değildir.  
**Kapsam:** Mevcut ve gelecekteki tüm FreightOS yüzeyleri (kamusal web sitesi, `/map-demo`, `/app` demo çalışma alanı, `/private-workspace`, `/driver`, `/admin`, mobil/PWA görünümleri, gömülü harita önizlemeleri ve yönetim panelleri).

---

## 1. Bağlayıcı İlke

> **Demo modunda sentetik iş kayıtları (örnek şirketler, yükler, fiyatlar, simüle edilmiş seferler) kullanılabilir. Sentetik coğrafya, sahte yol ağı, boş arka planlı rota çizgisi ve düz çizgi (kuş uçuşu / Haversine) rota yaklaşımı ürünün tamamında kesinlikle yasaktır.**

Mevcut Düzce–Sakarya gerçek OSM vektör harita demosu yalnızca **asgari görsel taban çizgisidir**; aktif coğrafi kapsam **yalnızca Türkiye (`TR`)** — **81 ilin tamamı, ilçeler ve mevcut sokak düzeyi OSM detayıdır** (`TR-ONLY-01`).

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
8. **`no-fixture-routing-runtime`:** `apps/web/src/` çalışma zamanı dosyalarında `FixtureRoutingAdapter`, `FixtureTrafficProvider` veya `FixtureWeatherAdapter` kullanımı yasaktır. Operasyonel yönlendirme `/api/routing/demo` üzerinden `TruckRoutingEngine` + `CustomRoutingAdapter` + self-hosted Valhalla 3.9.3 (`turkey-probe-a1a01197`) + salt-`TR` FTS5 OSM diziniyle yürütülür (fixture adaptörleri yalnızca otomatik testlerde kalır).

## 5. Veri Depolama, Geokodlama ve Güncelleme Standartları

- Büyük coğrafi artefaktlar (`.osm.pbf`, `.pmtiles`, Valhalla `tiles/`, `tolls.sqlite`, `geocoding.sqlite`) **Git dışında** saklanır ve ortam değişkenleriyle yapılandırılır (`MAP_TILES_DATA_DIR`, `VALHALLA_DATA_DIR`, `GEOCODING_DB_PATH`).
- **Ölçülen Aktif Kapsam — Yalnızca Türkiye (`TR-ONLY-01`, otoriter OSM `relation/174737` `ISO3166-1=TR` `admin_level=2` sınırı):**
  - İdari Sınır (`apps/web/src/app/api/_lib/turkey-osm-boundary.json`, `87,7 KiB`, `4.570` basitleştirilmiş nokta / `72.929` ham nokta, `eps=0.001°`, `ODbL-1.0`, `MD5 a1a0119710114b7ca5b20ec9da4b2c0d`, `bbox [25.56563, 35.8059, 44.81766, 42.297]`): kıyı/ada/sınır/feribot (`Gökçeada`, `Bozcaada`, `Marmara Adası`, `Kapıkule`, `İpsala`, `Sarp-TR`, `Yayladağı`, `Şemdinli`, `Eskihisar–Topçular`, `Çanakkale–Eceabat`) noktalarını kapsar; komşu ülke/adaları (`Plovdiv`, `Svilengrad`, `Alexandroupoli`, `Batumi`, `Aleppo`, `Mosul`, `Yerevan`, `Rhodes`, `Lesvos`, `Kastellorizo`) reddeder.
  - Vektör Altlık (`turkey-omt-a1a01197`): `turkey.pmtiles` — **`751,98 MiB`**, `387.171` tile (`z0–z14`, OpenMapTiles şeması, Planetiler 0.12.0, `osmMd5Verified: true`). Pasif arşiv (`previous.json`): `tr-bg-omt-809e1980`.
  - Yönlendirme Grafiği (`turkey-probe-a1a01197`): **`1.816` tile**, `12.396` geçiş ücreti fiyatı, `377` gişe, `10` köprü, kanonik SHA-256 `artifactSha256` & `datasetVersion` ile mühürlü. Pasif arşiv (`previous.json`): `tr-bg-a1a01197-b21b0cb7`.
  - Geokodlama Dizini (`geocoding.sqlite`): **`155,7 MiB`**, çalışma zamanında SQL `country_code = 'TR'` filtresiyle yalnızca Türkiye kayıtları (`82.916` yerleşim, `180.000` cadde/sokak, `113.135` adres, `20.516` POI) servis edilir.
- **Birleşik Operasyonel Yönlendirme (`/api/routing/demo` — `TR-ONLY-01`):**
  - `FixtureRoutingAdapter` tüm kullanıcıya açık çalışma zamanı yollarından kaldırıldı.
  - `/api/routing/demo`, `TruckRoutingEngine` + `CustomRoutingAdapter` + `AtomicDemoQuotaCoordinator` (oturum `250`/gün + global `5.000`/gün, `AsyncLocalStorage` delta muhasebesi) + `DatasetScopedRouteCache` ile **kriptografik SHA-256 `trustAnchorVerified: true`** doğrulamasıyla çalışır.
  - Yol sınıfı (`tollRoadKm`, `freeRoadKm`, `unknownTollKm`) tarife tamlığından (`coverageStatus`, `completeTotalAmount: null`) kesin olarak ayrılır; toplamlar çift sayım ve `0,01 km` yaması olmadan `distanceKm`'e eşitlenir.
  - `AVOID_TOLLS` yalnızca ücretli yoldan kaçınma modudur; eksik maliyetli rotalar asla `LOWEST_ECONOMIC_COST` veya `CHEAPEST` olarak etiketlenmez.
  - Hazır rota ön ayarları (`R1–R6`) yalnızca Türkiye koridorlarıdır (`İstanbul→Bursa`, `İstanbul→Ankara`, `Düzce→Sakarya`, `Antalya→Konya`, `Gaziantep→Van`, `Ankara→Konya`). Türkiye dışı ülke/koordinatlar fail-closed `422 OUTSIDE_COVERAGE` döner.
- **Ters Geokodlama ve Bilinen Dizin Sınırları:**
  - Ters arama **gerçek uzamsal mesafeye göre** SQLite içinde sıralanır ve hassasiyet eşiklerini zorlar (`address ≤ 0,5 km`, `street ≤ 2,0 km`, `poi ≤ 5,0 km`, `settlement ≤ 80,0 km`). Yalnızca `TR` ülke kodu desteklenir (`400 UNSUPPORTED_COUNTRY`).
  - Kırsal/sanayi sokak adresleri OSM katkılarıyla sınırlıdır ve sertifikalı kapı numarası doğrulaması yerine geçmez.
- **Kapsam Kesişimi ve Tam Geometri Doğrulama (Fail-Closed):** `POST /api/map-routing/demo`, aktif PMTiles veya Valhalla `coverageBbox` meta verisi eksik/geçersizse **`503 COVERAGE_METADATA_UNAVAILABLE`** ile kapalı kalır. Durak koordinatlarıyla birlikte **dönen tüm rota geometrisinin her noktası** (tek bacak, çok duraklı bacaklar, birleştirilmiş geometri ve önbellek isabetleri dâhil) aktif kesişim bbox'ına göre doğrulanır (`422 ROUTE_GEOMETRY_OUTSIDE_COVERAGE`).
- **Bağımsız Render Düzeneği vs. Ürün Arayüzü Kabulü:** `scripts/verify-81-provinces-tiles.mjs` içindeki 81 il `z=13` doğrulaması, tüm 81 il merkezinde gerçek PMTiles `HTTP 206` vektör döşemelerini ve WebGL piksellerini doğrulayan **bağımsız MapLibre+PMTiles render düzeneğidir**. Ürün arayüzü kabulü ise paylaşılan **`FreightOSMap`** bileşeni üzerinde `/`, `/map-demo`, `/app/overview`, `/app/fleet`, `/app/routes` ve `/admin` ekranlarında (`tests/e2e/map-demo.spec.ts`, `scripts/verify-demo-workflows.mjs`, `scripts/verify-cross-browser-cwv.mjs`) ayrı olarak doğrulanır.
- Her veri seti `manifest.json` içinde kaynak URL, MD5, SHA-256, bbox, min/max zoom, derleme zamanı ve bilinen kısıtları taşır.
- Güncelleme ve kurtarma adımları:
  - Vektör altlık: `infrastructure/map-tiles/README.md` (`build_vector_tiles.py`, `turkey` ve `turkey-bulgaria`)
  - Yönlendirme grafiği: `infrastructure/valhalla/README.md` (`build_dataset.py`, `turkey` ve `turkey_bulgaria`)
  - Geokodlama dizini: `infrastructure/geocoding/build_geocoding_index.py`
  - Başlatma ve sağlık doğrulama: `START_FREIGHTOS.cmd` / `infrastructure/windows-dev.ps1` (`/api/map-tiles/health`, `/api/map-geocoding?mode=health`, `http://127.0.0.1:8077/health`)
  - İzole Tailscale HTTPS önizleme: `https://desktop-n7hg9id.taila343e5.ts.net:8443 -> http://127.0.0.1:3200` (mevcut `443 -> 3000` kuralından bağımsızdır; `MAP_TRUST_PROXY=true` yalnızca izole Tailnet loopback proxy arkasında etkindir).
