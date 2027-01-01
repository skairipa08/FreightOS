# Third-party inventory

2026-12-31 · `FUEL-INTELLIGENCE-01`: Extracted nationwide Turkish OSM fuel station catalog (`packages/routing/src/data/tr-fuel-stations-data.ts`, `1,200` stations across `81` provinces; `1,109` explicit diesel, `22` explicit AdBlue, `0` fabricated pump prices or unverified HGV tags) from `turkey-latest.osm.pbf` (`MD5: a1a0119710114b7ca5b20ec9da4b2c0d`, `ODbL-1.0`, `© OpenStreetMap contributors`) via `infrastructure/valhalla/extract_tr_fuel_stations.py`. No new npm dependencies added.

2026-12-31 · `LEGACY-CLOSURE-01`: Updated scoped overrides to `archiver-utils@5.0.2>glob@15.0.14` (BlueOak-1.0.0) and `glob@15.0.14>minimatch@11.0.26` (BlueOak-1.0.0) to resolve `GHSA-w4g8-mp59-hhc3` (CWE-863, low, published 2026-12-31T00:30Z). Scoped exact-version `minimumReleaseAgeExclude` in `pnpm-workspace.yaml` pins `glob@15.0.14`, `minimatch@11.0.26`, and already-locked `@isaacs/nonrecursive-glob-match@1.1.14` until 7-day maturity (`2027-01-01T21:53Z` / `2027-01-04T22:06Z`).

2026-12-29 · pnpm 10.34.10 (MIT) is the pinned workspace, CI and container build tool. No runtime package change. The vendored modern-screenshot helper under .agents has a local CSS URL replacement patch.

## [SEC-01](security/SEC01.md) · 2026-12-21

Added yauzl 3.4.0 and @types/yauzl 3.4.0 (MIT). Scoped overrides update archiver, archiver-utils, unzipper and uuid (MIT) and glob (BlueOak-1.0.0). Linux scanner pins retain the SEC-00 versions and licenses. Container image digests and observed packages are in the SEC-01 evidence.

## [PR-04](pilot-readiness/PR-04.md) · 2026-12-20

Yeni lisans veya paket yok. 21st.dev Finance Dashboard Workspace görsel referans olarak incelendi. Kodu ve varlıkları aktarılmadı.

## [PR-02](pilot-readiness/PR-02.md) · 2026-12-19

Yeni paket, lisans veya dış hizmet eklenmedi. 21st.dev yalnız görsel referans olarak incelendi. Mevcut bileşenler ve Node.js yerleşik işlevleri kullanıldı.

## Sprint 07.5

Ortak CPIE paketi `decimal.js` 10.6.0 kullanır. Kilit dosyası ve paket meta verisindeki MIT lisansı doğrulandı. Telif ve izin metni dağıtım bildirimi olarak depoda bulunur. [MIT bildirimi](licenses/decimal-js-MIT.md).

## Sprint 04

Uygulamaya yeni npm bağımlılığı eklenmedi. Yerel posta kutusu, taşıma ve yedekleme Node.js, PowerShell ve PostgreSQL araçlarıyla çalışır. Git geçmişi denetimi için GitHub Releases üzerinden sağlama toplamı kontrol edilmiş Gitleaks 8.30.1 kullanıldı. Araç ikilisi depo dışında tutulur. [Gitleaks lisansı](https://github.com/gitleaks/gitleaks/blob/master/LICENSE).

## Kratos Lead Engine

| Bileşen veya kaynak | Sürüm ve lisans |
|---|---|
| Scrapy, Protego | 2.20.0 ve 0.7.0 · BSD-3-Clause |
| psycopg ve psycopg-binary | 3.3.10 · LGPL-3.0-only |
| Streamlit | 1.68.0 · Apache-2.0 |
| openpyxl | 3.1.5 · MIT |
| Crawl4AI ve Playwright | 0.9.6 ve 1.66.1 · Apache-2.0, yetkili HTML aktarımı için isteğe bağlı |
| Türkiye kurumsal iletişim kaynakları | Şirketlerin yayımladığı iletişim sayfaları ve Türk oda/OSB/derneklerinin sunduğu firma indirmeleri. Yayıncı bağlantısı ve kontrol tarihi yerel kayıtta tutulur. |

Paket lisansları kurulu dağıtım meta verisinden kontrol edildi. Uygulamanın bağımlılıkları ve sürümleri değişmedi. Yerel PDF ve eski Excel kaynaklarını okumak için mevcut analiz ortamı kullanıldı. Yayıncı dosyaları ve aday listeleri yerel çalışma alanında saklanır. [UTİKAD üye listesi](https://www.utikad.org.tr/UTIKAD-Uye-Listesi) · [Bursa OSB üye listesi](https://www.bosb.org.tr/bosb-firma-0-uye_firmalar.html)

## Sprint 03

Yeni bileşenler paket meta verisi, kilit dosyası ve referans proje lisansları üzerinden kontrol edildi.

| Bileşen | Sürüm ve lisans |
|---|---|
| NestJS Common, Core, Platform Express | 11.2.12 · MIT |
| NestJS Swagger / Swagger UI | 11.4.8 / 5.34.1 · MIT / Apache-2.0 |
| Prisma CLI, Client | 6.19.3 · Apache-2.0 |
| PostgreSQL, PostGIS | Yerelde PostgreSQL 17.12, Compose hedefi PostgreSQL 17 ve PostGIS 3.5 · PostgreSQL License / GPL-2.0-or-later |
| Docker Compose | Yerel CLI 5.8.1 · Apache-2.0 |
| TanStack React Query | 5.108.7 · MIT |
| Argon2, Express, express-rate-limit, Helmet | 0.45.2, 5.3.0, 8.7.5, 8.3.1 · MIT |
| Pino, Supertest | 10.4.0, 7.3.2 · MIT |
| RxJS, reflect-metadata | 7.8.2, 0.2.2 · Apache-2.0 |
| Zod, iso-3166-1, currency-codes | 4.6.7, 2.1.1, 2.2.0 · MIT |
| TypeScript ESLint | 8.75.0 · MIT |
| Effect, deepmerge-ts | 3.22.1, 8.0.2 · MIT, BSD-3-Clause |

`pnpm licenses list --json` kontrol edildi. İki Prisma yapılandırma bağımlılığı için pnpm override uygulandı. Son `pnpm audit --audit-level moderate` bilinen açık bildirmedi. Docker imajı uygulama paketine gömülmez. İmaj, PostgreSQL/PostGIS ikilileri veya başka bağımlılıklar dağıtılacaksa ilgili lisans metinleri, kaynak sağlama yükümlülükleri ve bildirimler dağıtım kapsamında değerlendirilir.

Kaynaklar [NestJS](https://github.com/nestjs/nest), [Prisma](https://github.com/prisma/prisma), [PostgreSQL](https://github.com/postgres/postgres), [PostGIS](https://github.com/postgis/postgis), [Docker Compose](https://github.com/docker/compose), [Swagger UI](https://github.com/swagger-api/swagger-ui), [Supertest](https://github.com/ladjs/supertest), [TanStack Query](https://github.com/TanStack/query) ve [Pino](https://github.com/pinojs/pino).

Runtime and build packages are declared in `apps/web/package.json`; installed versions are locked in `pnpm-lock.yaml`. Verify each installed package's bundled license before distribution.

| Dependency/reference | Use | License status |
|---|---|---|
| Next.js, React, ESLint, Zod | Framework, tooling and demo validation | MIT package metadata |
| TypeScript | Type checking | Apache-2.0 package metadata |
| Lucide React | Icons | ISC package metadata |
| Tailwind CSS, @tailwindcss/postcss | Web styles | MIT; check bundled transitive notices before distribution |
| @radix-ui/react-dialog | Accessible dialog primitive | MIT package metadata |
| TanStack React Table, Motion, Turborepo, Playwright, axe-core | Table, motion, build and tests | MIT package metadata |
| Fontsource: DM Sans, Space Grotesk | Locally hosted web typography | OFL-1.1 font metadata; no Google Fonts runtime request |
| clsx, tailwind-merge | UI class composition | MIT package metadata |
| Anthropic frontend-design | Reviewed skill reference | Apache-2.0 per upstream license |
| UI UX Pro Max | Reviewed skill reference | MIT per upstream license |

No third-party component source or proprietary design assets were copied.

`pnpm licenses list --json` was run on 8 December 2026; transitive packages include multiple SPDX categories. `pnpm audit --audit-level moderate` reported no known vulnerabilities. These checks do not replace a release-specific notice and dependency review. The nine project skills and 44 sparse source checkouts remain references; no code was imported from those checkouts.

Sprint 02 introduced no new runtime library or external image asset. The SVG corridor and layout code are authored in this repository. Actual demo screenshots are local project output, not third-party media. Motion and Lucide remain the only source families used for the new interactive presentation. No code was copied from the 44 local reference repositories. MapLibre and third-party tile data were deliberately not added; geographic data attribution therefore does not apply to the current schematic.

See [SOURCE_INSTALLATION.md](SOURCE_INSTALLATION.md) for the complete external source and skill installation record. GitHub API license metadata is not a substitute for reviewing the license of code selected for use.

## Sprint 04.5 görselleştirme bağımlılıkları

| Bileşen | Sürüm ve kullanım | Lisans |
|---|---|---|
| GSAP ve ScrollTrigger | 3.15.1. Görünürlük sonrası yüklenen ürün anlatımı. | Standard No Charge. [Lisans](https://gsap.com/community/standard-license/) |
| Three.js | 0.187.0. Kullanıcı seçimiyle yüklenen WebGL katmanı. `@types/three` geliştirme bağımlılığıdır. | MIT. [Lisans](https://github.com/mrdoob/three.js/blob/r187/LICENSE) |
| Motion Primitives Animated Background | `120f64f6ca60348e251f929e9c81f11ccbe45eda`. Motion üzerinden ürün önizleme seçimine uyarlanan ortak arka plan. | MIT, © 2024 ibelick. [Yerel bildirim](licenses/motion-primitives-MIT.md) · [Kaynak](https://github.com/ibelick/motion-primitives/blob/120f64f6ca60348e251f929e9c81f11ccbe45eda/components/core/animated-background.tsx) |
| Natural Earth | 1:110m ülke tabanı, v5.1.2. Yerel coğrafi harita. | Kamu malı. [Koşullar](https://www.naturalearthdata.com/about/terms-of-use/) |

Görseller ve dönüşümleri [varlık manifestinde](VISUAL_ASSETS.md) kayıtlıdır.

## Sprint 05

Yeni bağımlılık, dış hizmet, Scheduler eklentisi veya görsel kaynak eklenmedi. Operasyon takvimi yerel tarayıcı tarih biçimlendirme API’sini ve mevcut bileşenleri kullanır. Sprint 05 görselleri kurgusal test kayıtlarından alınan uygulama ekranlarıdır.

## Sprint 06

Finans grafikleri mevcut HTML, CSS ve erişilebilir tablo bileşenleriyle üretildi. ECharts ve Recharts referansları incelendi. Yeni grafik paketi, kaynak kod kopyası, dış hizmet veya veri seti eklenmedi. P02 noktaları, kullanıcının brief’te paylaştığı sentetik referanstır. [ECharts](https://github.com/apache/echarts) · [Recharts](https://github.com/recharts/recharts)
## Sprint 06.5 katalog verisi

Üretici sayfalarından seçili teknik olgular ve araştırmalardan tekil sayısal gözlemler kaynak bağlantılarıyla kaydedildi. Broşür, kaynak PDF, görsel, EEA ham veri ve kişisel kayıtlar gönderim kapsamı dışında tutuldu. Yeni paket bağımlılığı eklenmedi. [Katalog kaynakları ve lisans koşulları](VEHICLE_CATALOG_SOURCES.md)

## Backend & Engineering Skill Expansion (2026-12-11)

Proje seviyesindeki `.agents/skills/` dizinine eklenen mühendislik skill'leri için upstream lisansları ve commit SHA'ları doğrulandı; uygulamaya yeni npm bağımlılığı eklenmedi:

| Kaynak Repo | Commit SHA | Doğrulanan Lisans | Seçilen Skill Sayısı |
|---|---|---|---|
| `obra/superpowers` | `22f0b463e7a5e579904dd6211a520321035526f7` | MIT | 5 |
| `nestjs/agent-skills` | `5e70f0b0b142d79a3da6004b0e6fd09fb8c260d9` | MIT | 6 |
| `prisma/skills` | `8bc720f16102b3acce16e789c027f19b26492e87` | MIT | 1 |
| `supabase/agent-skills` | `c9be0e931b7930f7d02126d04774d904c381e7d7` | MIT | 1 |
| `addyosmani/agent-skills` | `57d90c8b288b6d87787e6451f24af6e095ef4488` | MIT | 5 |
| `microsoft/playwright-cli` | `9d4d8e9a9070b2cb3438e64477b2f2674f52bce0` | Apache-2.0 | 1 |

Ayrıntılı envanter ve uyumluluk notları [SKILL_INVENTORY.md](SKILL_INVENTORY.md) ile [SOURCE_INSTALLATION.md](SOURCE_INSTALLATION.md) dosyalarında yer alır.

## Sprint 09 · Kamyon Rotası ve Geçiş Ücreti Motoru (2026-12-12)

- Monorepo içine yeni dahili paket **`packages/routing` (`@freightos/routing`)** eklendi (lisans gereksinimi mevcut `@freightos/contracts`, `@freightos/cpie` ve `decimal.js` MIT bağımlılıklarını yeniden kullanır; **yeni harici npm paketi veya ticari harita SDK'sı kurulmadı**).
- `HERE` (Routing API v8) ve `PTV Logistics` (Developer Routing API v1) için yalnızca dokümante HTTP sözleşmelerine dayalı saf TypeScript/fetch adaptörleri eklendi; hiçbir ücretli abonelik, lisans sözleşmesi veya canlı harita tile önbelleği depolanmamıştır ve etkinleştirilmemiştir.
- Web arayüzündeki rota haritası (`apps/web/src/features/private-workspace/route-map.tsx`) yerelde üretilen SVG/WGS84 koordinat projeksiyonunu kullanır; harici harita karosu (`MapLibre` / ticari tile sunucusu) eklenmemiştir.

## Sprint 09.5 · Çevresel Zekâ ve Zaman Farkındalıklı Rota (2026-12-13)

- Uygulamaya veya monorepo'ya **yeni npm bağımlılığı, Redis, mesaj kuyruğu veya harici SDK eklenmedi**.
- Hava verisi için `OpenMeteoWeatherAdapter` sözleşme/HTTP iskeleti eklendi ancak `WEATHER_OPEN_METEO_COMMERCIAL_CONFIRMED=true` açık ticari lisans onayı ve `WEATHER_OPEN_METEO_BASE_URL` tanımlanmadan canlı istek başlatılmaz (yetkisiz canlı API kullanımı veya ücretsiz lisans dışı ticari veri önbelleklemesi engellenmiştir).
- Saat dilimi ve DST dönüşümleri Node.js standart `Intl.DateTimeFormat` API'si üzerinden ek kütüphanesiz uygulanır.

## Sprint 10 · Dijital Belgeler ve PDF Üretimi (2026-12-12)

- Monorepo içine dahili **`packages/documents` (`@freightos/documents`)** paketi eklendi; yalnızca mevcut `@freightos/contracts` ve `decimal.js` (`10.6.0`, MIT) bağımlılıklarını kullanır.
- Sunucu tarafı Unicode CMR/e-CMR PDF üretimi için **`apps/api/package.json`** içine `pdfkit` (`0.21.0`, **MIT**, `@foliojs/pdfkit`) çalışma zamanı bağımlılığı ve `@types/pdfkit` (`0.17.7`, **MIT**) geliştirme bağımlılığı eklendi.
- Türkçe, İngilizce ve Almanca karakter kapsamını işletim sistemi fontlarına bağımlı kalmadan sağlamak amacıyla **`apps/api/assets/fonts/Geist-Regular.ttf`** (**SIL Open Font License 1.1 / OFL-1.1**) yazı tipi paketi depoya dâhil edildi.
- Harici ücretli OCR, S3 nesne depolama, zararlı yazılım tarayıcı veya nitelikli elektronik imza SaaS SDK'sı **eklenmedi**.

## Sprint 11.1 · 21st.dev tasarım referansları

[Business Metrics Bar](https://21st.dev/@shadcnspace/components/statistics-02), [Interactive Logs Table](https://21st.dev/@moumensoliman/components/interactive-logs-table-shadcnui) ve [Multi Step Form](https://21st.dev/@infiniterraetincelle/components/multi-step-form) içerik yoğunluğu ve görev sırası için değerlendirildi. Projeye harici kod, varlık veya bağımlılık aktarımı olmadı. Kilit dosyasına mevcut `@freightos/documents` çalışma alanı bağlantısı eklendi.

## Sprint 11.5

Yeni uygulama bağımlılığı eklenmedi. Hesaplarda mevcut decimal.js kullanılır. Çevrimdışı PDF üreticisi Python ve kurulu ReportLab ile çalışır. Windows Arial yazı tipleri yerel sistemden okunur. Bağımsız font dosyaları depoya eklenmedi. Yeniden dağıtım öncesi gömülü font ve kaynak izinleri gözden geçirilmelidir. [Kaynak kaydı](../kaynaklar/FreightOS_MultiVehicle_Database_v1_0/sources.json) belge bağlantısı ve olgu kullanımını sınırlar. [Kural bağlantıları](../kaynaklar/FreightOS_MultiVehicle_Database_v1_0/rules.json) tarife lisansı sağlamaz. Harici üretici belgeleri ve gerçek müşteri kayıtları eklenmez.

## Sprint 11.5.4

The bootstrapper downloads MinGit 2.56.1.2, Node.js 24.23.0 when needed, pnpm 9.1.0 and @embedded-postgres/windows-x64 17.12.0-beta.19. See upstream archives for bundled component notices. The installer ZIP contains no third-party binaries. [Release notes](SPRINT_11_5_4_REPORT.md)

## Sprint 12 · Local pilot

- [MapLibre GL JS](https://github.com/maplibre/maplibre-gl-js) 5.24.2, BSD-3-Clause. Transitive dependencies in pnpm-lock.yaml.
- [Valhalla](https://github.com/valhalla/valhalla) 3.9.3 MIT, [DuckDB](https://github.com/duckdb/duckdb) MIT and [pyosmium](https://github.com/osmcode/pyosmium) BSD-2-Clause run locally. No binaries or datasets included.
- © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL 1.0. Road geometry, tiles and place index derived locally from Geofabrik extracts. Retain attribution and comply with database sharing conditions before distribution.
- KGM / operator tariffs and İBB historical cell archives remain private. Redistribution rights have not been established.
- Optional [MET Norway](https://api.met.no/doc/TermsOfService) Locationforecast 2.0, CC BY 4.0. Hourly samples rounded to grid and wind units converted. [TomTom](https://developer.tomtom.com/pricing) Traffic Flow Segment Data subject to account terms. Neither hosted service is enabled by default.

- Optional [TomTom Routing API](https://docs.tomtom.com/routing-api/documentation/tomtom-maps/v1/calculate-route) for explicit development comparisons under the account evaluation terms. No route data is bundled.

## Pricing references · 2026-12-16

21st.dev preview research informed the slider and live total from [Diar Muradi, ROI Pricing Calculator](https://21st.dev/@diarmuradi/components/pricing-12), highlighted column from [7ovr, Feature Comparison Table](https://21st.dev/@olewandowski1/components/comparison-3) and compact tiers from [E2B pricing](https://21st.dev/community/sites?site=e2b.dev&section=13-section). Preview metadata did not establish redistribution rights. No third-party component code, copy, artwork or runtime dependency was imported. The page uses existing project tokens, fonts and Lucide icons.

## Yasal belge sayfaları

[markdown-to-jsx 7.7.17](https://www.npmjs.com/package/markdown-to-jsx/v/7.7.17) renders the eight reviewed-source Markdown paths at build time, with raw HTML disabled. License text follows.
The MIT License (MIT)

Copyright (c) 2015-present Evan Jacobs

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## PR-05 Eklenen Bağımlılıklar

- `exceljs` (MIT) — `apps/api`: Excel (`.xlsx`) şablon üretimi, içe aktarma önizlemesi ve veri taşınabilirliği çalışma kitapları.
- `jszip` (MIT OR GPL-3.0-or-later, MIT seçildi) — `apps/api`: Asenkron şirket veri taşınabilirliği ZIP arşivlerinin oluşturulması.

## PR-07

Yeni çalışma zamanı bağımlılığı veya üçüncü taraf arayüz kodu alınmadı. 21st.dev örnekleri incelendi ve mevcut FreightOS bileşenleri kullanıldı.

## LD-01 · Canlı Veri Kaynakları (yeni npm bağımlılığı eklenmedi)

- **TCMB Döviz Kurları (`today.xml`):** Resmî kamu verisi, kaynak atfı ile kullanılır.
- **EPDK API Gateway (`lpgBayiSatisFiyatBultenGunluk`, `petrolPiyasasiIllereGoreAkaryakitFiyatlari`):** Resmî kamu web servisi; hız sınırına (`HTTP 429`) uyulur.
- **KGM 2026 Geçiş Ücretleri PDF'leri (`www.kgm.gov.tr`):** Resmî kamu tarifesi; PDF'ler depoya gömülmez, SHA-256 ile kaynak izlenebilirliği tutulur. `scripts/extract-kgm-2026-tariffs.py` yerel Python `pymupdf` kullanır.
- **Geofabrik Türkiye OSM (`turkey-latest.osm.pbf`):** ODbL 1.0 (atıf ve share-alike hukuki incelemesi üretim öncesi zorunludur; LD-02 doğrulaması MD5 `a1a0119710114b7ca5b20ec9da4b2c0d`, yerel veri setleri Git dışında tutulur).
- **Valhalla (`valhalla/valhalla` / `pyvalhalla==3.9.3`):** MIT (`infrastructure/valhalla/` Docker konteyneri ile yerel/self-hosted çalıştırılır; ikili dosya veya tile verisi depoda barındırılmaz).
- **osmium-tool / pyosmium (`osmium==4.4.0`):** GPL-3.0 (`osmium-tool` ayrı CLI aracı olarak Docker imajında) / BSD-2-Clause (`pyosmium` Python bağlaması); yalnız yerel veri hazırlığında kullanılır, uygulamayla dağıtılmaz.
- **Open-Meteo (`api.open-meteo.com` / `open-meteo/open-meteo`):** AGPLv3 / CC BY 4.0 — ücretsiz uç nokta **yalnız ticari olmayan izole geliştirme** şema doğrulamasında kullanılır (`DEMO_ONLY`); üretimde ticari abonelik veya self-hosted kurulum zorunludur.

## MAP-01 · Self-Hosted Vektör Harita & PMTiles Altyapısı · 25 Aralık 2026

- **[pmtiles](https://github.com/protomaps/PMTiles) 4.4.0:** BSD-3-Clause (`apps/web/package.json`). Tarayıcıda HTTP Range Request ile vektör tile protokolü.
- **[Planetiler](https://github.com/onthegomap/planetiler) 0.12.0:** Apache-2.0 (DockerCLI ile yerel tile üretimi; uygulamayla dağıtılmaz).
- **[OpenMapTiles](https://github.com/openmaptiles/openmaptiles) vektör tile şeması:** CC-BY-4.0 (`© OpenMapTiles © OpenStreetMap contributors` atfı zorunludur).
- **Noto Sans PBF glif fontları (`apps/web/public/map-fonts/`, `protomaps/basemaps-assets`):** SIL OFL 1.1 (`Noto Sans Regular` & `Noto Sans Medium`, Türkçe glif aralıkları dahil).
- **Geofabrik Türkiye OSM (`duzce-sakarya.pmtiles` yerel arşivi):** ODbL-1.0 (`D:/FreightOS-map-data/`, Git dışında tutulur).

## LD-03/04 · Ulusal Geçiş ve Yakıt Kaynakları (yeni npm bağımlılığı eklenmedi)

- **KGM & YİD 2026 Resmî PDF Tarifeleri (20 belge, `www.kgm.gov.tr`):** Resmî kamu tarifesi (KDV dahil). Ham PDF'ler depoya gömülmez; SHA-256 kanıt manifesti [`kaynaklar/LD-03_04/kgm-2026-provenance-manifest.json`](../kaynaklar/LD-03_04/kgm-2026-provenance-manifest.json) altında korunur.
- **KGM & YİD 2027 Resmî PDF Tarifeleri ve Kamuya Açık Hesaplayıcı Doğrulaması (`WAVE1 / ZARVEKT-INTELLIGENCE-SCALE-01`, 2027-01-01):**
  - `https://www.kgm.gov.tr/Sayfalar/KGM/SiteTr/Otoyollar/UcretlerYeni.aspx` altındaki 20 resmî PDF (`1-15Temmuz-FSM.pdf` .. `20-Cesmeli-KizkalesiTR.pdf`), mevcut `2026Gecis_Ucret/` yolu altında `2026-12-31T20:03:06Z` itibarıyla yerinde güncellenmiş olarak doğrulanmıştır (20/20 SHA-256 eşleşmesi, 0/20 dosya 2026 ile aynı, 21. PDF yok; yürürlük `2027-01-01`, muhafazakâr `checkedUntil: 2027-01-01`, %20 KDV dahil).
  - **Yeniden kullanım hakları ve dağıtım sınırı:** KGM/YİD PDF'leri ile 7 kamu otoyolunu kapsayan [`https://vatandas.kgm.gov.tr/Toll`](https://vatandas.kgm.gov.tr/Toll) (`HighwayId: 10, 20, 31, 36, 40, 50, 60`) kamuya açık resmî tarife kaynaklarıdır. FreightOS ham PDF ikili dosyalarını Git deposuna koymaz ve yeniden dağıtmaz; yalnızca kaynak URL, SHA-256 özeti, doğrulama zaman damgası ve `scripts/extract-kgm-tariffs.py` (yerel Python `pymupdf`; yeni npm bağımlılığı eklenmedi) ile çıkarılan yapısal ücret matrisini kullanır. Kanıt manifesti [`kaynaklar/LD-03_04/kgm-2027-provenance-manifest.json`](../kaynaklar/LD-03_04/kgm-2027-provenance-manifest.json) içinde tutulur (`13.128` satır, `11.946` U-dönüşü dışı satır, 7 kamu otoyolu `vatandas.kgm.gov.tr/Toll` 30/30 çapraz doğrulaması ve `İkitelli Kuzey-Güney` `0 TL` dipnot istisnası dahil).
  - **Kapsam dışı bırakılan yapılar (Avrasya Tüneli ve KGM dışı özel operatörler):** Avrasya Tüneli (`AVR`) ve KGM dışı üçüncü taraf özel tünel/operatör web siteleri; KGM `UcretlerYeni.aspx` resmî setinde yer almadığı, ağır vasıtaya kapalı olduğu ve üçüncü taraf yeniden kullanım hakları doğrulanmadığı için veri aktarımına **dahil edilmez** ve çalışma zamanında **`UNAVAILABLE`** olarak kalır (tahmini veya `0.00` ücret üretilmez).
- **EPDK İllere Göre Akaryakıt ve Günlük LPG Bülteni (`apigateway.epdk.gov.tr`):** Resmî kamu web servisi; hız sınırı (`HTTP 429 ERR-224`) ve arşiv tarihi koruması (`>365 gün` reddi) uygulanır.
- **Türkiye Ulusal Yol Ağı GeoJSON (`apps/web/public/turkey-roads.geojson`, `turkey-toll-assets.json`):** Geofabrik `turkey-latest.osm.pbf` verisinden yerel olarak türetilmiştir — **© OpenStreetMap contributors · ODbL 1.0** (atıf ve share-alike hukuki onayı üretim öncesi zorunludur).
- **Türkiye Ulusal Tır Parkı ve Dinlenme Alanları Kataloğu (`packages/routing/src/data/tr-rest-facilities-data.ts`):** `infrastructure/valhalla/extract_tr_rest_facilities.py` ile Geofabrik `turkey-latest.osm.pbf` (`MD5: a1a0119710114b7ca5b20ec9da4b2c0d`) üzerinden yerel olarak çıkarılan `895` statik tesis (`71` il) — **© OpenStreetMap contributors · ODbL 1.0** (canlı doluluk verisi yoktur; atıf ve share-alike hukuki değerlendirmesi üretim öncesi zorunludur).
- **Yetkisiz / Ücretli Kaynaklar:** `api.opet.com.tr` (ticari geliştirici lisansı yok), web kazıma kaynakları ve ücretli `CollectAPI` projeye **eklenmemiştir**.

## LD-05/06 · Trafik ve Hava Kaynakları (yeni npm bağımlılığı eklenmedi)

- **İBB Açık Veri Portalı (`data.ibb.gov.tr`, `tkmservices.ibb.gov.tr`, `api.ibb.gov.tr`):** *Istanbul Metropolitan Municipality Open Data License* (kaynak atfı ile kullanılır).
- **KGM Trafiğe Kapalı Yollar (`www.kgm.gov.tr/.../TrafigeKapaliYollar.aspx`):** Resmî kamu yol durumu bülteni.
- **MET Norway Locationforecast 2.0 (`api.met.no`):** **CC BY 4.0** (gerçek `User-Agent` iletişim adresi ile ticari kullanıma açık; kaynak atfı zorunludur).

## SEC-02-FIX offline screening data

- common-passwords.sha256-128 derives from the [Django 5.2 validator data](https://github.com/django/django/tree/9e7cc2b628fe8fd3895986af9b7fc9525034c1b0/django/contrib/auth), © Django Software Foundation and individual contributors. [BSD terms](../apps/api/assets/DJANGO-LICENSE.txt). The validator credits [Royce Williams](https://gist.github.com/roycewilliams/226886fd01572964e1431ac8afc999ce) and the [Pwned Passwords](https://haveibeenpwned.com/Passwords) v6 common subset by Troy Hunt. This is a sorted digest adaptation.
- long-passwords.sha256-128 is separately licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Adapted from [Probable-Wordlists](https://github.com/berzerk0/Probable-Wordlists) by berzerk0 via [Gordon Chan's password_blocklist data](https://github.com/gchan/password_blocklist/tree/e0ae45e389036dbb7efd3c30b1cf7c52611220ce). Changes include length and character filtering, case folding, deduplication, digest conversion and sorting. No Ruby code is used.
- See [snapshot manifest](security/SEC02_FIX.md). No added executable dependency.


## [ADMIN-01](ADMIN-01.md) · 2026-12-24

No new dependency or copied 21st.dev code. The console reuses the existing Geofabrik/OpenStreetMap province boundaries and roads under ODbL 1.0 with on-map attribution, Lucide icons and the project ExcelJS writer.
