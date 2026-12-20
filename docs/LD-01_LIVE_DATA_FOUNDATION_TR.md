# LD-01 · FreightOS Canlı Veri Temeli (Live Data Foundation)

- **Tarih:** 20 Aralık 2026
- **Dal:** `freightos_live_data_foundation` (`codex/rc-04` / `ca641f4` tabanlı)
- **Yayın Durumu:** **NO-GO** (üretim kapıları kapalı tutulmuştur; `LIVE_DATA_PRODUCTION_GATE=false`)
- **İzole Doğrulama Ortamı:** Yerel PostgreSQL 17 + PostGIS 3.5 (`127.0.0.1:55439`, veritabanı `freightos_ld01_dev`, paylaşılan geliştirme kümesinden tamamen ayrı)

## 1. Yeniden Kullanılan Mevcut Altyapı

- `@freightos/routing` içindeki `OpenMeteoWeatherAdapter` gerçek HTTP istemcisi, Zod şema doğrulaması, TTL önbellek, yeniden deneme ve sıkı ticari lisans kapısıyla yükseltildi.
- `MetNorwayAdapter`, `here.ts`, `ptv.ts`, `custom.ts`, `infrastructure/marmara/` (`pyvalhalla==3.9.3` mimarisi) ve mevcut `ServiceMeterEvent` / `resolveConfiguredUnitCost` birim maliyet altyapısı korundu.
- Yönetici paneli (`apps/api/src/operations-readiness.ts`, `apps/api/src/billing.ts`, `apps/web/src/features/billing/unit-economics-panel.tsx`) gizli bilgi içermeyen LD-01 sağlayıcı sağlığı, tazelik, kapsama ve son başarılı senkronizasyon görünümüyle genişletildi.

## 2. Eklenen Veri Modeli ve API Uç Noktaları

- **Prisma Migration:** `202612200005_live_data_foundation` (yalnız ekleyici/additive; mevcut kiracı ve finans tablolarına dokunulmadı; 30/30 migration temiz uygulandı).
  - `LiveDataSyncRun`, `LiveDataCacheEntry`, `FxRateRecord`, `FuelPriceRecord`, `TollTariffRecord`, `OsmDatasetSnapshot`, `WeatherForecastSnapshot`
- **API Modülü:** `apps/api/src/live-data/` (`http-client.ts`, `freshness.ts`, `providers.ts`, `service.ts`, `controller.ts`) ve `apps/api/live-data-cli.ts`.
  - Yönetici (`@OrganizationAccess('settings')` + platform admin + MFA): `GET /api/v1/live-data/status`, `POST /api/v1/live-data/sync`
  - Kimlik doğrulamalı salt-okunur referans uç noktaları (`@OrganizationAccess('read')`): `GET /api/v1/live-data/fx`, `GET /api/v1/live-data/fuel`, `GET /api/v1/live-data/tolls`, `GET /api/v1/live-data/datasets`
- **Zamanlama ve Dayanıklılık:** PostgreSQL `pg_try_advisory_lock` ile çoklu kopya çakışma koruması, L2 önbellek ve bayat veri (stale) işaretleme, HTTP `429 Retry-After` + üstel geri çekilme, güvenli HTTPS `301/302/303/307/308` yönlendirme takibi (maks. 3 adım), SHA-256 bütünlük doğrulaması ve hata mesajlarında gizli anahtar maskeleme (`[REDACTED]`).
- **Maliyet Takibi:** Bilinmeyen sağlayıcı maliyetleri `null` bırakılır; hiçbir eksik ücret veya maliyet sıfır (`0`) olarak varsayılmaz.

## 3. Gerçek Sağlayıcı Bağlantıları ve İzole PostgreSQL'e Kaydedilen Veriler

| Sağlayıcı | Kaynak Uç Nokta | Durum / Tazelik | HTTP | Çekilen / Kaydedilen / Reddedilen | Doğrulanan Örnek & Kalite Kanıtı |
| --- | --- | --- | --- | --- | --- |
| `TCMB_FX` | `https://www.tcmb.gov.tr/kurlar/today.xml` | `SUCCEEDED` / **`LIVE`** | 200 | **22 / 22 / 0** | Bülten `2026/239` (`18.12.2026`): `USD=51,324100`, `EUR=55,032200`, `GBP=65,778100` |
| `EPDK_FUEL_LPG` | `https://apigateway.epdk.gov.tr/lpgBayiSatisFiyatBultenGunluk` | `SUCCEEDED` / **`LIVE`** | 200 | **8 / 8 / 0** | `Otogaz=47,558750 TRY/L`, `Dökme LPG (Mix)=102,557010 TRY/kg` (`20.12.2026`) |
| `KGM_TOLLS` | `https://www.kgm.gov.tr/Sayfalar/KGM/SiteTr/Otoyollar/UcretlerYeni.aspx` + 2026 resmî PDF'leri (`scripts/extract-kgm-2026-tariffs.py`) | `SUCCEEDED` / **`LIVE`** | 200 | **48 / 48 / 0** | 4 köprü (15 Temmuz/FSM, Osmangazi, YSS, 1915 Çanakkale) + 4 ana otoyol × 6 araç sınıfı. `amountTry <= 0`: **0**; tüm koridorlarda monotonik sınıf doğrulaması ve SHA-256 geçti. |
| `GEOFABRIK_OSM` | `https://download.geofabrik.de/europe/turkey/turkey-latest.osm.pbf` (+ `.md5`) | `SUCCEEDED` / **`FRESH`** | 200 (307 yönlendirme sonrası) | **1 / 1 / 0** | `turkey-latest.osm.pbf`, `657.425.129` bayt, MD5 `a1a0119710114b7ca5b20ec9da4b2c0d` |
| `VALHALLA_ROUTING` | `https://api.github.com/repos/valhalla/valhalla/releases/latest` | `PARTIAL` / **`PARTIAL`** | 200 | **1 / 1 / 0** | Güncel sürüm `3.9.3` (MIT); `localTilesReady=false` (`VALHALLA_TILES_NOT_DEPLOYED`) |
| `OPEN_METEO` | `https://api.open-meteo.com/v1/forecast` (yalnız izole geliştirme şema kontrolü) | `SUCCEEDED` / **`DEMO_ONLY`** | 200 | **28 / 28 / 0** | 7 Türkiye lojistik koridor noktası × 4 zaman dilimi (`isNonCommercialDev=true`); ticari üretimde **kapalıdır**. |
| `EPDK_FUEL_PETROL` | `https://apigateway.epdk.gov.tr/petrolPiyasasiIllereGoreAkaryakitFiyatlari` | `FAILED` / **`DEGRADED`** | 429 | **0 / 0 / 0** | EPDK API Gateway `ERR-224` hız sınırı; sahte motorin fiyatı **üretilmedi**. |

**Toplam kalıcı kayıt:** **108** (`FxRateRecord=22`, `FuelPriceRecord=8`, `TollTariffRecord=48`, `OsmDatasetSnapshot=2`, `WeatherForecastSnapshot=28`) · `LiveDataSyncRun=7` · `LiveDataCacheEntry=3`.

## 4. Kullanılamayan Sağlayıcılar, Erişim Gereksinimleri ve Açık Engeller

| Sağlayıcı / Bileşen | Engel Kodu | Gerekli Kimlik Bilgisi / Erişim / Hukuki Onay |
| --- | --- | --- |
| `EPDK_FUEL_PETROL` | `EPDK_THROTTLED_429` | Ücretsiz ve anahtarsız resmî Swagger uç noktası mevcut; ancak yoğun hız sınırı (`ERR-224` HTTP 429) uygulanıyor ve Pazar günü bazı illerde `200 null` dönüyor. Düşük frekanslı günlük zamanlama (tekil il sorgusu + uzun aralık) veya kurumsal EPDK erişim izni gerekir. |
| `KGM_TOLLS` (tam matris) | `PDF_EXTENSION_PENDING` | 2026 yılı 20 resmî PDF kataloglandı ve 4 köprü + 4 otoyol tam parkur (48 satır) aktarıldı. Ara gişe-gişe kombinasyonları ve YİD otoyollarının tam matrisi için `vatandas.kgm.gov.tr/Toll/GetTolls` / kalan 12 PDF'nin ayrıştırılması ve saha HGS doğrulaması gerekir. |
| `VALHALLA_ROUTING` | `VALHALLA_TILES_NOT_DEPLOYED` | Yerel Python 3.11 / 3.14 ortamında `pyvalhalla`, `duckdb`, `osmium` kurulu değil. 627 MiB Türkiye PBF dosyasının 1,5–2,5 GB Valhalla tile'a derlenmesi için 4–8 GB RAM'li build worker ve `CUSTOM_ROUTING_BASE_URL` gateway servisi gerekir. HGS/köprü ücretleri ayrı tarife katmanından gelir. |
| `GEOFABRIK_OSM` | `ODBL_LEGAL_REVIEW` | ODbL atıf ve share-alike hukuki onayı üretim öncesi zorunludur. |
| `OPEN_METEO` | `BLOCKED_LICENSE` | Ücretsiz `api.open-meteo.com` uç noktası ticari kullanıma **kapalıdır**. Üretim için ticari abonelik (`WEATHER_OPEN_METEO_COMMERCIAL_CONFIRMED=true` + `WEATHER_OPEN_METEO_API_KEY` + `WEATHER_OPEN_METEO_BASE_URL`) veya self-hosted Open-Meteo sunucusu gerekir. |
| `MET_NORWAY` | `BLOCKED_CREDENTIALS` | CC BY 4.0 gereği gerçek iletişim adresi içeren `MET_NORWAY_CONTACT` tanımlanmalıdır. |
| `HERE_ROUTING` / `PTV_ROUTING` | `BLOCKED_CREDENTIALS` | Canlı ticari kamyon kısıtları ve HGS doğrulaması için `HERE_API_KEY` ve `PTV_API_KEY` gerekir. |

## 5. Güvenlik ve Yayın Kapısı Politikası

- Kuş uçuşu / Haversine mesafe ikamesi yoktur.
- Eksik geçiş ücreti, eksik yakıt fiyatı veya bilinmeyen sağlayıcı maliyeti asla `0` olarak doldurulmaz.
- `DEMO_ONLY`, `STALE`, `PARTIAL` ve `DEGRADED` veriler asla `LIVE` olarak etiketlenmez.
- Üretim yayın kapısı (`LIVE_DATA_PRODUCTION_GATE=false`) ve ticari Open-Meteo kapısı (`WEATHER_OPEN_METEO_COMMERCIAL_CONFIRMED=false`) varsayılan olarak kapalıdır.
