# LD-05/06 · Trafik, Hava Durumu ve Dinamik CPIE

- **Tarih:** 20 Aralık 2026
- **Dal:** `traffic_weather_dynamic_cpie` (taban: `origin/national_toll_fuel_intelligence` / `3be2f75`; RC-04 ve LD-01–04 atası korundu)
- **Yayın Durumu:** **NO-GO** (üretim kapıları kapalıdır: `LIVE_DATA_PRODUCTION_GATE=false`)
- **İzole Doğrulama:** PostgreSQL 17 + PostGIS 3.5 (`127.0.0.1:5434`, `freightos_ld03_dev` ve `freightos_test`), Valhalla 3.9.3 + `tolls.sqlite` (`ld03`, `127.0.0.1:18077`)

## 1. Veri Boşluklarının Kapatılması (LD-05.1)

- **Gişe alias & yakınlık düzeltmeleri:** `build_toll_sqlite.py` içine 16 doğrulanmış Türkçe/OSM alias (ör. `Havalimanı→TAHTALIÇAY (HAVALİMANI)`, `Çamlıdere`, `Kızılcahamam`, `Nurdağı`, `Gaziantep Kuzey`, `Yeni/Eski Foça`, `Mersin Doğu`, `Fahih→FATİH`), 9 otopark/hastane/orman dışı bırakma kuralı ve bölgesel koridor bounding-box koruması eklendi.
  - Eşleşen gişe sayısı **`350` → `377`** (`150` benzersiz ad; toplam PostGIS `TollAssetLocation`: **`382`**, `bad=0`).
  - `gateway.py` yakınlık yarıçapı **`260 m` denemesinde paralel otoyol rampası eşleştiği için güvenli `160 m`** değerine sabitlendi (regresyon testiyle doğrulandı).
  - `extract-kgm-2026-tariffs.py` içinde `TR_O3_AVRUPA` `ESENYURT` ön-ek artığı temizlendi (`12.396` satır, `mono_warnings=0`).
- **EPDK 81 il zamanlayıcı ve aykırı değer denetimi:** `selectEpdkProvinceBatch()` (10 dönemsel grupta `81/81` benzersiz il) ve `validateFuelPriceRecord()` (aykırı değer `DIESEL <30 / >160 TRY/L`, `>365 gün` arşiv reddi, plaka/birim denetimi) eklendi. Canlı taze kapsam şimdilik `1/81` (Ankara `il=6`: `186` güncel 2026 satırı; Pazar günleri `il=34` `200 null` dönmektedir).

## 2. Trafik ve Hava Zekâsı (LD-05.2 / LD-05.3)

- **Additive Prisma Migration:** `202612200007_traffic_weather_dynamic_cpie` (**32/32** migration temiz uygulandı).
  - `TrafficObservationRecord` tablosu ve `WeatherForecastSnapshot` risk kolonları (`snowCmPerHr`, `visibilityM`, `icingRisk`, `headwindKmh`, `roadRiskLevel`).
- **Canlı Resmî/Lisanslı Kaynaklar (`apps/api/src/live-data/traffic-weather-providers.ts`):**
  - **`IBB_OPEN_DATA`** (*Istanbul Metropolitan Municipality Open Data License*): **`LIVE`** — Genel **`%47`**, Anadolu **`%58`**, Avrupa **`%42`** + **48 × 5 dk tarihsel gözlem** (`713 ms`).
  - **`KGM_ROAD_CLOSURES`** (`TrafigeKapaliYollar.aspx`): **`LIVE`** — **52 aktif resmî kapalı yol ve çalışma** (ör. `61-80 Kar ve Tipi [HIGH]`, `54-52 Sel Tahribatı [HIGH]`, `20-26 Yol Çalışması [MEDIUM]`) (`971 ms`).
  - **`MET_NORWAY`** (Locationforecast 2.0, **CC BY 4.0** ticari serbest): **`LIVE`** — İstanbul `14,4°C / 30,6 km/s` (`LOW`), Kocaeli-Gebze `11,9°C / 9,4 km/s` (`LOW`) (`421 ms`).
- **Çifte sayım ve dürüst risk:** `evaluateTurkishTrafficDelay()` canlı İBB TI'yi yalnız `<=4 saat` / `<=45 dk` taze kalkışlarda uygular; gelecek kalkışlarda tarihsel tahmine geçer ve `alreadyEmbeddedInEta=true` olduğunda `0 dk` ekler. `evaluateWeatherRoadRisk()` eksik sensörleri (`VISIBILITY_UNAVAILABLE`, `SNOW_DEPTH_UNAVAILABLE`) açıkça raporlar.

## 3. Parasal Hassasiyet Denetimi ve Dinamik CPIE (LD-06)

- **`161,60 × 87,10` yuvarlama farkı çözüldü:**
  - `521,28 km × 31,0 L/100km = 161,596800 L` (kesin değer).
  - `161,596800 × 87,10 = 14.075,08128` → **`14.075,08 TRY`** (`€255,76`).
  - Yuvarlanmış gösterim `161,60 × 87,10 = 14.075,36 TRY` (`-0,2787 TRY` yalnız gösterim yuvarlaması farkıydı).
  - `tr-national-intelligence.ts` ve `ld05-dynamic-intelligence.ts` içinde tüm parasal hesaplar `Decimal.js` tam hassasiyetle yapılır; `exactLitres` (`161.596800`) ve `displayLitres` (`161.60`) ile `roundingAudit` alanı açıkça döndürülür.
- **Dinamik karşılaştırma (`buildDynamicCpieComparison`):** `FASTEST` / `CHEAPEST` / `MOST_PROFITABLE` etiketleri; boş yaklaşım, yüklü etap, dönüş yükü, yakıt sapması, bekleme ve EU 561 dinlenme süreleri; **eksik geçiş ücretli rota asla `CHEAPEST` veya `MOST_PROFITABLE` olamaz**.

## 4. Arayüz, Test ve Doğrulama Kanıtları

- **`PilotMap`:** Köprü & gişe aç/kapa katmanı, opsiyonel hava/yol riski katmanı ve İBB Trafik + KGM Kapalı Yol rozeti eklendi (`© OpenStreetMap contributors · ODbL / KGM 2026 / İBB Açık Veri / MET Norway CC BY 4.0`).
- **Yeni API uç noktaları:** `GET /api/v1/live-data/traffic`, `GET /api/v1/live-data/weather`, `GET /api/v1/live-data/fuel-coverage`.
- **Doğrulanan Testler:**
  - `pnpm typecheck`: **12/12 PASS** · `pnpm lint`: **2/2 PASS** · `pnpm --filter web build`: **55/55 sayfa PASS**.
  - Birim testleri (`ld05-06`, `ld03-04`, `ld02`, `live-data`, `cpie`, `matching`, `routing`, `routing.time-env`): **80/80 PASS**.
  - PostgreSQL 17 + PostGIS 3.5 entegrasyon (`finance`, `matching`, `routing` — `seed.js` + `catalog-cli.js seed` sonrası `freightos_test`): **6/6 PASS**.
  - Semgrep (`scripts/semgrep-trust.yml`, 7 TS dosyası): **0 bulgu**.
  - İzole `freightos_ld03_dev`: **32/32 migration**, **`5` canlı sağlayıcı**, **`12.718` kalıcı kayıt**, **`382` PostGIS asset**.

## 5. Kalan Engeller (`NO-GO`)

1. `EPDK_81_PROVINCE_WEEKDAY_BACKFILL`: Pazar günü `il=34` gibi iller `200 null` döndürüyor; 81 il hafta içi günlük zamanlamayla birikecek (şu an canlı `1/81`).
2. `E2E_BROWSER_SUITE_NOT_EXECUTED`: `test:e2e` / `test:e2e:backend` (3000/3001 çalışan tam tarayıcı oturumu) ve kalan 15 entegrasyon testi bu izole oturumda çalıştırılmadı.
3. `ODBL_LEGAL_REVIEW`: ODbL 1.0 hukuki onayı ve saha HGS doğrulaması.
4. `COMMERCIAL_TRUCK_VALIDATION`: `HERE_API_KEY` / `PTV_API_KEY` ve `TOMTOM_API_KEY` yok; `O-3` / `O-52` bazı gişe rampaları hâlâ `TOLL_COVERAGE_INCOMPLETE`.
5. `WEATHER_SENSOR_PARTIAL`: MET Norway `compact` yanıtında görüş mesafesi (`visibilityM`) ve kar derinliği (`snowCmPerHr`) yoktur; açıkça `unsupportedEffects` olarak işaretlenir.
