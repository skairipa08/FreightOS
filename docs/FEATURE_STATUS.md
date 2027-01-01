# Özellik durumu

## [ZARVEKT-DEEP-HARDENING-01](audits/ZARVEKT_DEEP_HARDENING_01_REPORT.md) · 2027-01-01 (WP1–WP8 Derin Sertleştirme ve 1–250 Filo Performansı)

NO-GO (`LIVE_DATA_PRODUCTION_GATE=false`, `PILOT_OPERATIONAL_DOCUMENTS_ENABLED=false`). Kapsam **yalnızca Türkiye (`TR-ONLY-01`)**, marka **ZARVEKT**. 8 iş paketinde **22 bulgu** (`1` P0, `15` P1, `5` P2, `1` P3) kapatıldı: P0 `driver-hours.ts` 90 saatlik iki haftalık sürüş sınırı sonsuz döngüsü (`H-16`), `Decimal`/döviz/AdBlue/vergi bazı/boş km doğruluğu (`H-01..H-06`), `Europe/Istanbul` `2026-12-31→2027-01-01` dönem/vade/`validFrom`/tarife geçişi (`H-07..H-13`, `H-15`), sınırlı LRU önbellek + `structuredClone` (`H-14`), mobil `/pricing` Axe ve `/app/jobs` marka temizliği (`H-17..H-18`), `250` araçta `trips_overview` **8.8×** (`199.08→22.50 ms`), `vehicles` **5.2×** (`119.03→22.91 ms`) ve `finance_overview` boyut **−45.3%** iyileştirmeleri (`H-19..H-22`). İzole DB kesinti/kurtarma ve `pg_dump`/`pg_restore` (`158→158` tablo) doğrulandı. Ayrıntılı kanıt: [ZARVEKT_DEEP_HARDENING_01_LEDGER.md](audits/ZARVEKT_DEEP_HARDENING_01_LEDGER.md).

## [ROUTE-ECONOMICS-FIX-02](CHANGELOG.md) · 2026-12-31 (2027 KGM/YİD Kaynak Doğrulaması, Provenance ve Europe/Istanbul Geçiş Sertleştirmesi)

NO-GO (`LIVE_DATA_PRODUCTION_GATE=false`). Kapsam **yalnızca Türkiye (`TR-ONLY-01`)**, marka **ZARVEKT**.
- **2027 KGM/YİD kaynak kaydı:** `2026-12-31T20:03:06Z` tarihinde 20 resmî `kgm.gov.tr` PDF'si canlı indirildi (`01/01/2027 00:00 TRT`, `KDV_INCLUSIVE`). Tarihsel 2026 SHA-256 özetleri korunur; KGM dosyaları `2026Gecis_Ucret/` altında yerinde güncellediği için (`2027Gecis_Ucret/` `404`) iki sürüm ayrı tutulur. 2027 kaynakları `checkedUntil: '2027-01-01'`, `effectiveTo: null`, `matrixIngested: false` olarak kaydedildi; 4 köprü (15 Temmuz/FSM, Osmangazi, YSS, 1915 Çanakkale) sınıf 1–6 tarifeleri `TURKISH_BRIDGE_TARIFFS_2027_VERIFIED` içinde sabitlendi. Tam 12k satırlık otoyol gişe matrisi yeniden içe aktarılana kadar 2027 hesapları fail-closed (`PARTIAL`) kalır.
- **Provenance & geçerlilik:** `routeEconomicsAlternativeInputSchema.dataSourceKind` varsayılanı `'UNAVAILABLE'` oldu. İstemcinin `LIVE_PROVIDER` veya çelişen `tollTariffValidity` iddiaları sunucu tarafından reddedilir/düşürülür (`CONFLICTING_TARIFF_VALIDITY_CLAIM`, `UNVERIFIED_CLIENT_PROVENANCE_REJECTED`). `POST /api/v1/routing/economics/compare` opsiyonel `snapshotId` doğrulamasını tenant izolasyonuyla (`organizationId`) yapar ve geçiş zamanı/tarife sürümünü anlık görüntüden alır.
- **Zaman & sapma:** Tüm tarife tarihleri `Europe/Istanbul` saat diliminde (`resolveTurkishTariffDateIstanbul`) ve gerçek gişe geçiş zamanlarında (`tollCrossingTimesIso`) doğrulanır; `2026-12-31T21:00:00Z` (`2027-01-01 00:00 TRT`) gece yarısı/yıl geçişleri yakalanır. `fuelDetourMinutes` / `fuelDetourCostTry` çift sayım engelli eklendi.

## [SEC-IMAGE-CLOSURE-01](security/SEC09_RELEASE_BLOCKERS.md) · 2026-12-31 (İmaj Güvenliği Kapanışı ve CI Provenance)

NO-GO (`LIVE_DATA_PRODUCTION_GATE=false`, `PILOT_OPERATIONAL_DOCUMENTS_ENABLED=false`). Kapsam **yalnızca Türkiye (`TR-ONLY-01`)**, marka **ZARVEKT**. Caddy (`Dockerfile.caddy`: 22 HIGH CVE kaynakta giderildi), PostGIS/gosu (`sqlite-libs>=3.54.1-r2` + Go `1.27.5` `gosu`: `CVE-2025-68121` dahil `0` HIGH/CRITICAL), ClamAV (`busybox`/`ssl_client` `1.38.0-r13`: `0` HIGH/CRITICAL) ve Valhalla (`0` HIGH/CRITICAL) yerel Trivy `0.77.0` `--release` kapısından geçti. `image-dispositions.json` sıfır aktif istisna (`matches: []`) ile temizlendi; `expires_utc: 2027-01-15` değiştirilmedi. `security.yml` içine `write-provenance-manifest.py` ve `actions/attest-build-provenance` (least-privilege `attest-provenance` işi, `push-to-registry: false`) eklendi. Yetkili OCI registry manifest digest imzalama ve üretim dağıtım onayı açık dış engel (`SEC05-07`) olarak korunur.

## [ZARVEKT-INFRA-CONSOLIDATION-01](ZARVEKT_EDGE.md) · 2026-12-31 (Alt Ağ İzolasyonu, Fail-Closed NO-GO ve E2E Düzeltmesi)

NO-GO (`LIVE_DATA_PRODUCTION_GATE=false`). Kapsam **yalnızca Türkiye (`TR-ONLY-01`)**, marka **ZARVEKT**. Taslak PR #99 (`5fe9ddd` → `7add5ed`) ve `fe469b9`, `origin/main` (`f51337b`, `FUEL-INTELLIGENCE-01`) üzerine tekilleştirilmiş kanonik Caddy/Compose mimarisinde birleştirildi. `FOS_INGRESS_PREFIX` zorunlu (`:?`) yapılarak `demo` (`172.30.251`), `staging` (`172.30.252`), `production` (`172.30.253`) ve `recovery-drill.py` (`172.30.250`) alt ağ çakışmaları giderildi. `compose.production.yaml` ve `start-service.sh` yanlış Compose çağrısında dahi fail-closed `NO-GO` (`profiles: ["disabled-edge"]`, `Caddyfile.closed`, loopback bind, sabit `LIVE_DATA_PRODUCTION_GATE: "false"`) zorlar. `tests/e2e/trust.spec.ts` `/api/public-status` (`503`) sözleşmesine güncellendi. Canlı DNS, genel dağıtım, satın alma ve yeni bağımlılık yok.

## [ZARVEKT-INFRA-CLOSURE](ZARVEKT_EDGE.md) · 2026-12-31 (İzole Kurumsal Tanıtım, Kapalı Ortamlar ve SEO)

NO-GO (`LIVE_DATA_PRODUCTION_GATE=false`). Kapsam **yalnızca Türkiye**, marka **ZARVEKT**. İzole Türkçe statik kurumsal tanıtım (`infrastructure/corporate/`), kapalı `compose.no-go.yaml` + üç ayrı ortam katmanı (`production`, `staging`, `demo`), `cloudflare-dns-zarvekt.bind`, sayfa bazlı canonical URL, özel ekranlarda `noindex`/`X-Robots-Tag` ve sterilize edilmiş `/api/public-status` + `/status.json` hazırlandı. Demo/staging erişimi kimlik doğrulama/Access kurulana kadar kapalı tutulur. Canlı GoDaddy/Cloudflare DNS yazımı, e-posta teslimatı ve sunucu satın alımı yapılmadı.

## [FUEL-INTELLIGENCE-01](CHANGELOG.md) · 2026-12-31 (Türkiye Yakıt Zekâsı ve Denetim Kapanışı)

NO-GO (`LIVE_DATA_PRODUCTION_GATE=false`). Kapsam **yalnızca Türkiye (`TR-ONLY-01`)**, müşteri markası **ZARVEKT**. Taban: `main` `2573e82` (PR #98, `Quality` `52945056287` ve `Security` `52945056335` PASS).

- **Doğrulanan denetim bulgularının kapanışı:**
  - **Bilinmeyen maliyet engeli:** Bilinmeyen park ücreti (`parkingFeeStatus: 'UNKNOWN_NOT_ASSUMED_ZERO'`), eksik dinlenme maliyeti veya geçiş ücreti `FULL` toplamı ve doğrulanmış net kârı (`netProfitTry`) kesinlikle engeller.
  - **Pozitif ücretsiz yol kanıtı:** `isTollFree` sınıflandırması yalnızca `tollFreeEvidence: 'VERIFIED_ZERO_TOLL'` (`coverageStatus === 'VERIFIED_FREE_ROAD' && unknownTollKm === 0 && events.length === 0`) ile kabul edilir; eksik veri asla sıfır sayılmaz.
  - **Gerçek yaklaşma sapması & tüm sürüş limitleri:** Varsayılan %50 gidiş sapması kaldırıldı; Valhalla `/truck-routes` üzerinden gerçek `anchor -> facility` (`approachKm`, `approachMinutes`) ölçülür (eksikse `UNVERIFIED_DETOUR_UNKNOWN`). Sürekli, günlük, haftalık ve iki haftalık limitlerin tamamı kontrol edilir.
  - **Seçilen rota geometrisi & kalkış tarihi:** `RouteEconomicsPanel` artık `departureAtIso` değerini `toTurkeyLocalDate()` ile Türkiye yerel tarihine çevirir ve canlı `SmartRestPlanResponse` sonuçlarını çift sayım olmadan doğrudan rota ekonomisine aktarır.
  - **Doğrulanmamış/sentetik rota izolasyonu:** `dataSourceKind !== 'LIVE_PROVIDER'` rotalar `FULL` toplamdan, `LOWEST_ECONOMIC_COST`, `HIGHEST_PROFIT` ve `BALANCED_TOP` önerilerinden çıkarılır (`excludedUnverifiedCount`).
- **Türkiye yakıt zekâsı (`@freightos/routing`):**
  - **Gerçek OSM istasyon kataloğu:** `infrastructure/valhalla/extract_tr_fuel_stations.py` ile `turkey-latest.osm.pbf` (`MD5: a1a0119710114b7ca5b20ec9da4b2c0d`, `ODbL-1.0`) verisinden **`1.200` istasyon (`81` il)** çıkarıldı (`1.109` açık dizel, `22` açık AdBlue, `21` sınır dışı ve `1` özel kayıt elendi). Katalogda açık `hgv=yes|designated|only` etiketi bulunmadığından tamamı dürüstçe `UNKNOWN`, pompa fiyatları `UNAVAILABLE` tutulur.
  - **Planlama & mutabakat motoru:** `planFuelStops()` (`evaluateEnvironmentalFuelImpact` yeniden kullanımı, `accuracyGuaranteed: false`, depo/rezerv/sıralı ikmal, tazelik kontrolü `FRESH`/`STALE`/`FUTURE_REJECTED`, ortak Valhalla sapma ölçümü, `combinedWithRestEventId` ile mola+yakıt birleştirme, `VIEWER` redaksiyonu) ve `Decimal` güvenli `reconcileFuelExpenses()`. Sapma yolu ayrıldığında (`detourKm > 0 || detourMinutes > 0`) bilinmeyen sapma geçiş ücreti `null` kalır (`DETOUR_TOLL_UNVERIFIED_NOT_ASSUMED_ZERO`).
  - **API & UI:** `GET/POST /api/fuel-intelligence`, `GET /api/v1/routing/fuel-stations`, `POST /api/v1/routing/fuel-plan`, `POST /api/v1/routing/fuel-reconcile` (`finance-read`, [SEC03_MATRIX.tsv](security/SEC03_MATRIX.tsv) güncel), haritada `fuel_recommended`/`fuel_alternative` işaretçileri, `FuelIntelligencePanel` ve sürücü/filo/planlama/sefer/sürücü portalı entegrasyonları.
- **Dış engeller (`BLOCKED_EXTERNAL` / `UNAVAILABLE`):** Yetkili canlı pompa fiyatı API'si (EPDK/ticari akaryakıt beslemesi), OSM `hgv` erişim etiket eksikliği ve sapma geçiş ücreti doğrulaması.

## [ROUTE-ECONOMICS-01](CHANGELOG.md) · 2026-12-31 (Rota Ekonomisi ve SMART-REST Denetim Kapanışı)

NO-GO (`LIVE_DATA_PRODUCTION_GATE=false`). Kapsam **yalnızca Türkiye (`TR-ONLY-01`)**, müşteri markası **ZARVEKT**. Taban: `main` `303ef5a` (PR #97).

- **SMART-REST denetim kapanışı:**
  - **Erişilebilirlik & iteratif yeniden planlama:** Her tesis için sürüş limiti dolmadan erişilebilirlik (`reachabilityStatus`: `REACHABLE_BEFORE_LIMIT` / `EXCEEDS_DRIVING_LIMIT` / `UNVERIFIED_DETOUR_UNKNOWN`) kontrol edilir; sapma nedeniyle tetiklenen ek zorunlu duraklar sınırlı iterasyonla (`MAX_REPLAN_ITERATIONS = 3`) yeniden planlanır (`triggeredByDetourReplan`, `additionalStopsTriggeredByDetour`).
  - **Seçilen rota & kısıt koruması:** `createValhallaDetourMeasurer()` seçilen rotanın `objectives`, `avoidTolls`, `avoidFerry` ve gerçek araç kısıtlarını (`axleLoadsKg`, `totalAxleCount`, `adrTunnelCode`, `adrClass` fail-closed `UNAVAILABLE`) korur.
  - **Paylaşılan kota, provenance ve veri seti kapsamlı önbellek:** `/api/rest-plan` `AtomicDemoQuotaCoordinator` (`demoQuota.consume`), `datasetId` + `datasetVersion` + `artifactSha256` önbellek anahtarı ve yanıt provenance doğrulaması kullanır.
  - **Tam geometri & kayan 24 saat limiti:** `assertLegsInsideTurkey` artık örnekleme yapmadan **tüm** koordinat noktalarını `TURKEY_PROVINCES_81` poligonuna karşı denetler. `TR_KTY_M98` simülasyonu kayan 24 saatlik (`1440 dk`) `540 dk` sürüş tavanını ve kural uygulanabilirlik uyarılarını (`REGIME_EU_561_NOT_APPLICABLE_TO_DOMESTIC_TR_USE_KTY_M98`, `TR_KTY_M98_UNDER_3_5T_EXEMPTION_CHECK_REQUIRED`) uygular.
  - **Çift sayım & kısmi toplam engeli:** `baseCpieIncludesRestTime` / `baseCpieIncludesDriverCost` ile çift dinlenme ücreti önlenir; `baseCpieScope !== 'FULL'` veya eksik sapma maliyetlerinde `adjustedCpieTotalTry` kesinlikle `null` kalır (`PARTIAL_CPIE_NOT_PROMOTED_TO_COMPLETE_TOTAL`).
- **Rota ekonomisi (`@freightos/routing`):**
  - **Yetkili 2026 KGM/YİD tarife kaydı:** `tr-toll-tariffs.ts` (`20` resmî `kgm.gov.tr` PDF, SHA-256, `KGM_2026_01`, `BOT_2026_07`, `BOT_2026_10`, `checkedUntil: 2026-12-31`, `KDV_INCLUSIVE` brüt → net KDV hariç `Decimal` ayrıştırma).
  - **Yan yana karşılaştırma ve 4 sıralama:** `compareRouteEconomics()` (`FASTEST`, `SHORTEST`, `NO_TOLL`, `LOWEST_ECONOMIC_COST`, `HIGHEST_PROFIT`, `BALANCED`), `Δ TRY / Δ km / Δ dk`, `TRY / kazanılan saat`, `tollFreeMatchesCheapest` uyarısı (ücretsiz yol asla en ucuz sayılmaz), `VIEWER` redaksiyonu.
  - **API & UI:** `GET/POST /api/route-economics`, `POST /api/v1/routing/economics/compare`, `GET /api/v1/routing/tariffs/tr` ([SEC03_MATRIX.tsv](security/SEC03_MATRIX.tsv) güncel), `RouteEconomicsPanel` ve CPIE/Finans/Dispatch/Eşleştirme bağlantıları.
- **Dış engeller (`BLOCKED_EXTERNAL` / `UNAVAILABLE`):** Canlı tır parkı doluluğu, feribot tarifeleri ve `2027-01-01+` için henüz yayımlanmamış KGM/YİD tarife PDF'leri (`EXPIRED_AFTER_CHECKED_UNTIL`).

## [SMART-REST-01](CHANGELOG.md) · 2026-12-31 (Türkiye Ulusal Akıllı Mola ve Dinlenme Planlama)

NO-GO (`LIVE_DATA_PRODUCTION_GATE=false`). Kapsam **yalnızca Türkiye (`TR-ONLY-01`)**, müşteri markası **ZARVEKT**. Taban: `main` `0fdb3d0` (PR #96).

- **Tamamlanan (`TESTED` / `STATİK OSM`):**
  - **Gerçek OSM Türkiye tır parkı/dinlenme kataloğu:** `infrastructure/valhalla/extract_tr_rest_facilities.py` ile `turkey-latest.osm.pbf` (`MD5: a1a0119710114b7ca5b20ec9da4b2c0d`, `ODbL-1.0`) verisinden **`895` tesis (`71` il)** çıkarılıp `packages/routing/src/data/tr-rest-facilities-data.ts` olarak eklendi (`49` `VERIFIED_OSM_HGV`, `20` açık kapasiteli, `95` etiketli olanaklı, `4` sınır dışı sızıntı ve `1.610` özel/`hgv=no` kayıt elendi).
  - **Doğrulanmış Türkiye kural seti (`TR_KTY_M98`):** `driverRuleRegimeSchema` ve `getDriverRuleset()`/`simulateDriverHours()` içine Karayolları Trafik Yönetmeliği Md. 98 muhafazakâr yurt içi tavanları eklendi (`4,5s / 45 dk` mola, **`9s` günlük tavan — 10s uzatma yok**, `54s` 6 günlük / `90s` 2 haftalık, `11s / 9s` günlük dinlenme, `24s` haftalık dinlenme).
  - **Akıllı mola planlama motoru (`@freightos/routing`):** `planSmartRestStops()`, `createValhallaDetourMeasurer()`, `@freightos/contracts/src/smart-rest.ts` ile rota geometrisi boyunca durak keşfi (Haversine/düz çizgi mesafesi **yasak**), araç kısıtı ve ADR uyarıları, kalkış/rota/sürücü uygunluğu değişiminde yeniden hesaplama, manuel sapma/süre ayarı + uyum uyarıları, ETA ve CPIE ek yakıt/süre hesabı (`parkingFeeStatus: UNKNOWN_NOT_ASSUMED_ZERO`, `doubleCountPrevented: true`).
  - **API ve UI entegrasyonu:** `POST /api/rest-plan`, `GET /api/rest-plan`, `POST /api/v1/routing/rest-plan`, `GET /api/v1/routing/rest-facilities` (`VIEWER` maliyet redaksiyonu dâhil), `FreightOSMap` üzerinde önerilen (`rest_recommended`) ve alternatif (`rest_alternative`) gerçek harita işaretçileri, `SmartRestPanel`, yönlendirme (`routing-workspace.tsx`), sürücüler (`drivers.tsx`), filo (`fleet.tsx`), planlama (`planning.tsx`), seferler (`trips.tsx`) ve sürücü portalı (`/driver/[token]`) entegrasyonları.
- **Dışarıdan engellenen (`UNAVAILABLE` / `BLOCKED_EXTERNAL`):** Türkiye genelinde ulusal canlı tır parkı doluluk / rezervasyon API'si yoktur (`liveParkingFeedAvailable: false`, tüm statik OSM tesisleri `availabilityStatus: UNAVAILABLE`). Park ücret tarifeleri `UNKNOWN` olarak işaretlenir.
- **Olgunluk istisnaları (`pnpm-workspace.yaml`):** `glob@15.0.14`, `minimatch@11.0.26` (`2027-01-01T21:53Z`) ve `@isaacs/nonrecursive-glob-match@1.1.14` (`2027-01-04T22:06Z`) `2026-12-31` itibarıyla henüz olgunlaşmadığından **korunmuştur**.

## [LEGACY-CLOSURE-01](CHANGELOG.md) · 2026-12-31 (Tarihsel Borç Kapanışı ve Mutabakat)

NO-GO (`LIVE_DATA_PRODUCTION_GATE=false`). Kapsam **yalnızca Türkiye (`TR-ONLY-01`)**, müşteri markası **ZARVEKT**. Taban: `main` `e5cfea5` (`Quality` `52871974940` ve `Security` `52871974898` PASS).

- **Tamamlanan / Doğrulanan:** PR #87 ve 19 birleşmemiş uzak dal dosya/yama bazında denetlendi; gerekli tüm iyileştirmeler zaten `main` üzerinde (eski `admin/map.tsx` sahte harita yasağı nedeniyle hariç). `docs/security/main-ruleset.json` canlı `ruleset 30139330` (`required_approving_review_count: 0`) ile eşitlendi. Çelişkili onay/dil/marka/pnpm talimatları ve durum belgeleri güncellendi. `GHSA-w4g8-mp59-hhc3` (`glob@15.0.9`, 2026-12-31T00:30Z) **`glob@15.0.14` + `minimatch@11.0.26`** override'ı ile kapatıldı (`pnpm audit --audit-level=low`: `0` açık); `minimumReleaseAge: 10080`, `trustPolicy: no-downgrade` ve `blockExoticSubdeps: true` aktif tutularak yalnızca 3 tam sürüm geçici `minimumReleaseAgeExclude` listesine alındı (`2027-01-01` / `2027-01-04` olgunluk sonrası kaldırılacak).
- **Dışarıdan engellenen (`BLOCKED_EXTERNAL`):** Envanter ID 64/80 (OCR), ID 110 (ERP sandbox), Caddy `v2.11.9` (`22` High, `go-jose/v3` `v3.0.5` için düzeltilmiş sürüm yok — `CVE-2026-116587`), ticari rota/toll/trafik/hava sağlayıcıları (`HERE`, `PTV`, Open-Meteo), harici e-posta/SMS/AV/S3/TSP/eFTI ve fiziksel iOS/Android cihaz doğrulaması.
- **Sahip kararı gerektiren (`OWNER_REQUIRED`):** `IND-31..39` kayıp kaynak güvenlik raporu, `SEC05-07` imzalı provenance ve imzalama hazırlığı, harici alarm/yedekleme/anahtar rotasyonu, hukuki/KVKK ve ticari onaylar, `minimumReleaseAgeExclude` geçici listesinin olgunluk sonrası temizliği ve üretim **GO** kararı.
- **Ertelenen (`DEFERRED`):** P2 genişleme modülleri (ID 122–170: akıllı mola, gelişmiş rota ekonomisi, yakıt zekâsı, yeni ERP) ve `DEFERRED_LOCAL_BENCHMARK`.

## [BRAND-ZARVEKT](CHANGELOG.md) · 2026-12-31 (Müşteri Markası Uygulandı)

NO-GO (`LIVE_DATA_PRODUCTION_GATE=false`). Kapsam **yalnızca Türkiye (`TR-ONLY-01`)**. `BRAND_CONFIG` (`packages/contracts/src/brand.ts`) ve `icon.svg` üzerinden **ZARVEKT** tek müşteri odaklı marka olarak devreye alındı: kamusal sayfalar, SEO/Open Graph/title etiketleri, gezinme/altbilgi, admin konsolu ve founder analytics, taşıyıcı/gönderici/Solo demo ve özel çalışma alanı, sürücü portalı, takip ekranı, yasal sayfa başlıkları, parola kuralları (`zarvekt` + `freightos` engeli), e-posta davet konuları (TR/EN/DE), SMS önizlemeleri, asistan yanıtları, Swagger başlığı, CMR/abonelik PDF ve Excel şablon/rapor dışa aktarımları (`ZARVEKT-*.xlsx`) güncellendi. Paket adları (`@freightos/*`), API rotaları, veritabanı şemaları, çerezler, `localStorage` anahtarları, HTTP başlıkları, ortam değişkenleri, tarihsel kayıtlar, yasal belge sürümleri ve üçüncü taraf atıflar kasıtlı olarak korundu.

## [MAIN-MERGE-01 · Final Closure 3/3](REAL_MAP_STANDARD.md) · 2026-12-31 (Codex Bulguları Kapatıldı)

NO-GO (`LIVE_DATA_PRODUCTION_GATE=false`). PR #94 (`a713176`) üzerindeki 4 açık Codex inceleme bulgusu kapatıldı: `/api/routing/demo` `geocode` yanıtı `geocodeResponseSchema` uyumlu `providerId: 'CUSTOM'` döndürür; `findHealthyLoopbackGateway()` varsayılan `8077` portunu otomatik problar; `ProviderExecutor.executeWithResilience()` `beforeAttempt` kancasıyla kota kabulü her deneme/retry/fallback **öncesinde** atomik olarak uygulanır (çift ücretlendirme yok); `/api/map-routing/demo` doğrudan `/truck-routes` çağrısından arındırılarak `demo-routing-core.ts` (`TruckRoutingEngine`, `CustomRoutingAdapter`, `AtomicDemoQuotaCoordinator`, `DatasetScopedRouteCache`, provenance doğrulama) üzerine taşındı. `test-routing-demo-policy.mjs` `9/9`, `test-map-security.mjs` `5/5`, `test-geocoding-contracts.mjs` `11/11`, `typecheck` `12/12`, `lint` `0` hata, `check:real-map` `0` ihlal, `web build` PASS ve `VALHALLA_GATEWAY_URL` olmadan canlı `8077` + Tailscale `:8443` kabul testleri geçti. **Kurucu yetkisi (2026-12-31):** Zorunlu insan onayı kalıcı olarak kaldırıldı (`required_approving_review_count: 0`); `quality` ve `security` CI kontrolleri ile diğer dal korumaları aktiftir. PR #92 `main` dalına birleştirildi (`96ac7ba`); PR #94 `main` dalına güncellenip retarget edildi.

## [FINAL-ACCEPTANCE-01 · 2/3](REAL_MAP_STANDARD.md) · 2026-12-30 (Bağımsız İncelemeye Hazır)

NO-GO (`LIVE_DATA_PRODUCTION_GATE=false`). Kapsam **yalnızca Türkiye (`TR-ONLY-01`)** olarak donduruldu; PR #92 (`b1b0886`) bağımlılığı korundu. `AtomicDemoQuotaCoordinator` (`AsyncLocalStorage` + `globalInFlight`/`sessionInFlight` delta muhasebesi, `calculate=1` / `return-compare=6` ön rezervasyonu), otoriter OSM `relation/174737` `ISO3166-1=TR` sınırı (`turkey-osm-boundary.json`, `4.570` nokta, `87,7 KiB`, `ODbL-1.0`; ada/kıyı/sınır/feribot dâhil, komşu ülkeler hariç), yol sınıfı (`tollRoadKm`/`freeRoadKm`/`unknownTollKm`) ile tarife tamlığının (`completeTotalAmount: null`) kesin ayrımı ve kalan `BG`/`TR+BG` UI ön ayar temizliği (`DuzceSakaryaDemo.tsx`, `corridor-network.tsx`, `site-header.tsx`, `README.md`, `AGENTS.md`, `REAL_MAP_STANDARD.md`) tamamlandı. Doğrulama: `check:real-map` (`0`), `web build` PASS, `typecheck` `12/12`, `lint` `0` hata, `test-routing-demo-policy.mjs` `5/5`, `test-map-security.mjs` `5/5`, `test-geocoding-contracts.mjs` `11/11`, 9 canlı TR koridoru + `solo 18t` + `422 OUTSIDE_COVERAGE` + Tailscale HTTPS `:8443` `return-compare` (`200 LIVE_PROVIDER`), `verify-demo-workflows.mjs` `8/8`, `verify-cross-browser-cwv.mjs` `21/21` (`CLS ≤ 0.0351`), Playwright `map-demo` + `routing` `7/7`. Fiziksel iOS/iPad testi ve ticari canlı sağlayıcılar açık sınırlılık olarak korunur.

## [TR-ONLY-01](REAL_MAP_STANDARD.md) · 2026-12-30 (Bağlayıcı Kurucu Kararı)

NO-GO (`LIVE_DATA_PRODUCTION_GATE=false`). FreightOS aksi açıkça değiştirilene kadar **yalnızca Türkiye (`TR`)** kapsamındadır. Aktif veri setleri yeniden derleme yapılmadan ulusal Türkiye sürümlerine geçirildi (`turkey-omt-a1a01197` PMTiles + `turkey-probe-a1a01197` Valhalla 3.9.3); `TR + BG` artefaktları pasif arşivde (`previous.json`) korundu. Avrupa genişlemesi/donanım/yabancı sağlayıcı maddeleri aktif engel olmaktan çıkarıldı. `turkey-coverage.ts` poligonu ile dikdörtgen bbox içindeki komşu ülkeler reddedilir; `gateway.py` ve `routing-demo-policy.ts` içinde uydurma `0,01 km` ve `toll_km` çift sayımı kaldırıldı (`tollRoadKm + freeRoadKm + unknownTollKm == distanceKm`); sağlayıcı çağrısı öncesi atomik oturum+global kota rezervasyonu (`admitAtomicQuota`) ve tüm alternatif/bacaklarda (önbellek ve `return-compare` dâhil) katı provenance + geometrisiz pozitif mesafe reddi zorlandı.

## [ROUTING-UNIFICATION-FIX-01](REAL_MAP_STANDARD.md) · 2026-12-30

NO-GO (`LIVE_DATA_PRODUCTION_GATE=false`). PR #94 (`e5ae701`) bağımsız denetim bulguları kapatıldı: uydurma `55/45` sınır ötesi km dağılımı ve zorlanmış `0` `unknownTollKm` kaldırıldı (`routing-demo-policy.ts`; eksik admin/toll verisi açık uyarı ve `unknownTollKm = distanceKm` olarak korunur); `CHEAPEST` etiketi `AVOID_TOLLS` ile ayrıştırıldı; global sabit kota kimliği yerine `HttpOnly; SameSite=Lax` oturum çerezi (`250`/gün oturum + `5.000`/gün global tavan) ve sunucu kontrollü saat (`new Date()`) getirildi; veri seti/SHA-256 değişiminde rota önbelleğini sıfırlayan `DatasetScopedRouteCache` eklendi; `engine.ts` `compareReturnLoads()` `provenanceEvidence` aktarımı düzeltildi ve `route-map.tsx` / `overview.tsx` / `trip-gps.tsx` / `return-compare` üzerinde katı `LIVE_PROVIDER` + `trustAnchorVerified` + tam geometri kapsam kapısı zorlandı. `test-routing-demo-policy.mjs` (`6/6`), `test-map-security.mjs` (`5/5`), canlı `return-compare` (`HTTP 200`, `firstLegVerified: true`) ve oturum izolasyonu doğrulandı.

## [ROUTING-UNIFICATION-01](REAL_MAP_STANDARD.md) · 2026-12-30

NO-GO (`LIVE_DATA_PRODUCTION_GATE=false`). `FixtureRoutingAdapter` tüm kullanıcıya açık çalışma zamanı yollarından kaldırıldı ve `scripts/check-real-map-policy.mjs` (`no-fixture-routing-runtime`) ile kalıcı yasaklandı. Operasyonel `/app/routes` çalışma alanı, yeni `/api/routing/demo` üzerinden doğrudan `TruckRoutingEngine` + `CustomRoutingAdapter` + rebuilt Valhalla 3.9.3 (`datasetVersion` + `artifactSha256` trust anchor doğrulanmış) ve `471.913` kayıtlık TR+BG FTS5 OSM geokodlama dizinine (`Latin ↔ Kiril ↔ OSM name:tr` takma adları) bağlandı. `route-map.tsx` sahte sentetik etiketleri düzeltildi, ön ayarlar `R1–R6` TR+BG kapsamına hizalandı, süre yuvarlama ve `TR`/`BG`/`TR → BG` ülke rozetleri düzeltildi. 6 canlı koridor + `CPIE` aktarımı + izole Tailscale HTTPS `:8443` + `Bursa → Munich → Lyon` `422 OUTSIDE_COVERAGE` doğrulandı (`routing.spec.ts` + `map-demo.spec.ts` + `sprint-045.spec.ts`: `10/10` PASS). 17 ülkeli AB grafiği donanım depolama/RAM sınırı (`HARDWARE_STORAGE_CONSTRAINED`) açık.

## [FINAL MAP CLOSURE](REAL_MAP_STANDARD.md) · 2026-12-30

NO-GO (`LIVE_DATA_PRODUCTION_GATE=false`). PR #94 (`9d3ff45`) üzerindeki son 4 harita kapanış bulgusu giderildi: `POST /api/map-routing/demo` eksik/geçersiz bbox meta verisinde fail-closed (`503 COVERAGE_METADATA_UNAVAILABLE`) ve tüm dönen/önbellekli/çok duraklı rota geometrilerini kesişim bbox'ına göre doğrular (`422 ROUTE_GEOMETRY_OUTSIDE_COVERAGE`); `FreightOSMap` tile hatasında tüm rota katmanlarını/işaretçileri gizler ve yeniden deneme ile gerçek render'ı geri getirir (`map-demo.spec.ts`); `/api/map-geocoding` çift yönlü Bulgarca Latin ↔ Kiril takma ad araması (`Sofia ↔ София`, `Plovdiv ↔ Пловдив`, `Svilengrad ↔ Свиленград`) ekler; bağımsız 81 il render düzeneği ile paylaşılan `FreightOSMap` ürün arayüzü kabulü `docs/REAL_MAP_STANDARD.md`'de açıkça ayrıştırıldı.

## [DEMO-REBUILD-FIX-02](REAL_MAP_STANDARD.md) · 2026-12-30

NO-GO (`LIVE_DATA_PRODUCTION_GATE=false`). PR #94 final kabul bulguları kapatıldı: **`tr-bg-omt-809e1980`** (`turkey-bulgaria.pmtiles`, `967,40 MiB`, `581.197` tile, `bbox [22.3, 35.8, 44.9, 44.3]`) aktif Valhalla `tr-bg-a1a01197-b21b0cb7` ile hizalandı (`İstanbul → Sofia` ve `Sofia → Plovdiv` görsel doğrulandı); tüm 4 ana sayfada **`CLS ≤ 0.1`** (`home-desktop: 0.0041`, `home-mobile: 0.0018`, `map-demo: 0.0837`, `app/overview: 0.0016`); **`8/8`** durum değiştiren demo iş akışı, **`21/21`** katı Chromium/Firefox/WebKit testi (`errorAlerts === 0`, `route429 === 0`), **`12/12`** uzamsal en-yakın geokodlama testi, **`81/81` il gerçek MVT v2 decode + Chromium `z=13` render** (`314` HTTP `206`), ve `3000`'e dokunmayan izole Tailscale HTTPS önizlemesi (`:8443 -> :3200`) doğrulandı. Ticari sağlayıcılar, fiziksel iOS testi ve geniş AB depolama kısıtları açık.

## [DEMO-REBUILD-FIX-01](REAL_MAP_STANDARD.md) · 2026-12-30

NO-GO (`LIVE_DATA_PRODUCTION_GATE=false`). PR #94 (`demo-rebuild-01`, PR #92 `b1b0886` üzerinde stacked) denetim bulguları kapatıldı: `52664415514` koşusundaki 5 başarısız E2E spec'in tamamı düzeltildi ve tam CI yansıması `pnpm test:e2e` **`68/69` PASS (`0` fail, `1` skip)** aldı; canlı Valhalla/PMTiles hedefli koşusu **`24/24` PASS**. `471.913` kayıtlık self-hosted TR+BG OSM SQLite FTS5 geokodlama (`geocoding.sqlite`, `10/10` sözleşme testi PASS), taşınabilir `map-paths.ts`, güçlendirilmiş `check-real-map-policy.mjs`, **`81/81` il ve `12/12` ilçe `z=13` PMTiles**, **`10/10` Valhalla rota matrisi**, **`18/18` tam kapsamlı demo akışı** (`/app/routes` canlı hesaplama + rol izolasyonu + sıfırlama), **`21/21` Chromium/Firefox/WebKit duyarlılık testi**, CC BY 2.0 gerçek kuşbakışı otoyol videosu ve ana sayfa CWV (mobil `CLS 0.0001`, masaüstü `CLS 0.0389`, `LCP 484 ms`) doğrulandı. Ticari sağlayıcı anahtarları, fiziksel iPad testi, mevcut `3000` kuralına dokunmadan Tailscale `3200` erişimi ve derlenmekte olan TR+BG sınır ötesi Valhalla grafiği açık.

## [DEMO-REBUILD-01 + MAP-UNIFICATION-01](REAL_MAP_STANDARD.md) · 2026-12-30

NO-GO (`LIVE_DATA_PRODUCTION_GATE=false`). Kalıcı gerçek harita politikası (`docs/REAL_MAP_STANDARD.md`, `scripts/check-real-map-policy.mjs`) yürürlüğe alındı. Tüm Türkiye (81 il, `387.171` vektör tile, `z0–z14`, `751,98 MiB` PMTiles) ve Valhalla 3.9.3 (`turkey-probe-a1a01197`, `12.396` geçiş ücreti, `1.094` OSM yerleşim indeksi) çalışır durumda doğrulandı (`81/81` il arama + `7` uzun/kısa koridor). `corridor-schematic.tsx`, `network-3d.tsx`, `admin/map.tsx` ve AI görseller kaldırıldı. Kamu ana sayfası, `SiteHeader` (21st.dev `Header 3`), `TransitionPanel` (21st.dev `id: 1649`) ve gerçek Unsplash medyasıyla yenilendi. Ticari canlı API'ler, BG/AB sınır ötesi Valhalla grafiği, Pexels video indirmeleri ve fiziksel iPad doğrulaması açık.

## 2026-12-31 · Core pilot · HOLD

Through 8c3f743 the [tracker](MASTER_COMPLETION_TRACKER.md) records 118 pilot verifications, no partial core rows and three [external dependencies](SKYDIVE_EXTERNAL_BLOCKERS.md). Production remains on hold. The previous PR head 0ea195f passed [quality](https://github.com/skairipa08/FreightOS/actions/runs/52856122887), [security](https://github.com/skairipa08/FreightOS/actions/runs/52856122914) and [offline](https://github.com/skairipa08/FreightOS/actions/runs/52856122915). New head checks and independent approval are required.

## 2026-12-31 · Pilot checkpoint · HOLD

Through 09cf634 the web pilot has 97 verified core rows, 21 partial and three external. [PR 91](https://github.com/skairipa08/FreightOS/pull/91) passed quality, security and offline at 25f473e. New head CI remains to be checked. See [tracker](MASTER_COMPLETION_TRACKER.md) for individual evidence.

## Skydive · 2026-12-30 · HOLD

Bid comparison includes the shipper’s own ratings and schedule/equipment fit. Listings can declare a planned border crossing. Both passed browser acceptance at 25f473e. Private incident logs flag repeated access denials and payment adjustments for manual review. See SEC10 for thresholds. The tracker records matching, route economics and permissions evidence.

Carrier reporting uses up to 50 confirmed bookings. On-time deliveries divided by deliveries plus cancellations and average received stars divided by five each contribute up to 50 points. No rating means no score. This pilot metric has no effect on access or matching. Document sharing and wait fee resolution have PostgreSQL evidence in the tracker.

Authorized trading partners can privately rate one another once per completed booking. A shared shipment unlocks independently at full delivery. Comments are optional and limited to 500 characters.

Booking history now follows shipment stages and keeps the selected private job visible across page shifts. Outsiders cannot retrieve an older job by reference.

Mobile driver milestones and both waiting intervals, fleet reporting periods, collection warnings, return lanes and truck ETA constraints have targeted fixture evidence. Missing loaded road distance stays unknown. Scoped traffic feeds the same driver calendar as the deadline comparison. Live provider clearance remains outstanding.

Recurring templates support bounded daily, weekly, fortnightly and monthly lanes. Short months can skip a selected day. Explicit approval creates a draft. Publication still requires a valid CPIE snapshot.

The pilot now filters consenting drivers by location, experience, qualifications and availability. Applications require a specific qualified driver. Only shared profiles may apply to verified partner jobs. Date ranges and job offers remain partial. Vehicle costs, capacity transitions, document renewal, private bids and receivables have additional PostgreSQL browser evidence.

Matching prioritizes urgent loads within equal eligibility and primary sort results. Saved locale now applies to initial identity and onboarding calls. Account and freight feedback follows language changes. Seven targeted Semgrep findings cleared. See the [completion tracker](MASTER_COMPLETION_TRACKER.md) for acceptance scope and remaining release gates.

## Skydive follow-up · 2026-12-29 · NO-GO

Pricing honors the active language even with read-only preferences. Admin CSV is unavailable until current filters and organization match the loaded data. No inventory promotion from fixture-only results.


## 2026-12-29 · Skydive NO-GO

Pricing locale, structured errors and fractional driving time corrected. Pilot inventory IDs 2–4, 7, 9, 22, 34, 38, 42, 53, 56, 58–61, 68, 78, 104 and 117 now have browser and database evidence. See [tracker](MASTER_COMPLETION_TRACKER.md).


## 2026-12-28 · [Skydive checkpoint](FINAL_COMPLETION_REPORT.md)

Seven synthetic accounts across two organizations. Driver link and accountant scope tested. [SKY-02](qa/SKYDIVE_ACCEPTANCE_PLAN.md) adds a private trip, mock receivable and synthetic waybill through the API. Inventory verification remains open.

## [SEC-01](security/SEC01.md) · 2026-12-21

Spreadsheet import now checks expanded XLSX resource limits before parsing. Scoped dependency fixes and static supply-chain checks are in review.

## [FINAL MOBILE QA REMEDIATION](audits/VIRTUAL-DEVICE-ACCEPTANCE-20261227.md) · 2026-12-27

NO-GO (`LIVE_DATA_PRODUCTION_GATE=false`). **55/55** uygulama rotası (`exhaustive-functional-qa.json`: `1419` keşfedilen kontrol, `1410` etkin, `9` devre dışı, `34/35` işlevsel test PASS, `0` FAIL; canlı `/driver/[token]` ve `VIEWER` `403` ayrı doğrulamada PASS). **5 Android AVD** (`small_phone` API 36.1 / Chrome 134, `medium_phone` API 36 / Chrome 133, `flagship_phone` API 35 / Chrome 124, `medium_tablet` API 35 / Chrome 124, **`api37_latest` Android 17 / Chrome `149.0.7827.5` `55/55` rota**). Düzeltmeler: sürücü portalı ayrılmış kamera/dosya yükleme + `.dp-field input.dp-hidden-file` `0 px` taşma düzeltmesi, `/app/documents` WAI-ARIA `tablist`/`tab`/`tabpanel` klavye gezintisi ve `/pricing` `< 768 px` `16 px` girdi fontu. `web build` (`56/56`), `typecheck`, `lint`, `23/23` hedefli E2E (`design-lock` `0%–0.55%`, `mobile-acceptance` `7/7`), önceki `19/19` temiz DB entegrasyon ve `187/187` unit PASS. Fiziksel iOS/Android ve Apple Simulator **BLOCKED**.

## [Finance Intelligence Center · Final Cash Refund Accounting Fix](FINANCE_CENTER_FINAL_ACCEPTANCE.md) · 2026-12-27

`LIVE_DATA_PRODUCTION_GATE=false` · **Üretim/Pilot NO-GO** · **PR #77 (`51379d9` üzerine, 49 migration)**. `202612310004_payment_refunds_and_legacy_source` ile değişmez `DocumentInvoicePaymentRefund` defteri (`POST/GET /finance/invoices/:id/payments/:paymentId/refunds`), brüt nakit çıkışı + ayrı brüt nakit iadesi girişi (`totalRefundsReceived` / `totalRefundsPaid`), ters kayıt ayrımı (`PAYMENT_HAS_REFUNDS`, `PAYMENT_ALREADY_REVERSED`), kısmi iade yenileme engeli ve kanıtlı `POST /finance/invoices/:id/legacy-payments/resolve` (`sourceKind: 'LEGACY_RESOLVED'`) eklendi.

## [Finance Intelligence Center · Final P0 Muhasebe Denetimi](FINANCE_CENTER_FINAL_ACCEPTANCE.md) · 2026-12-27

`LIVE_DATA_PRODUCTION_GATE=false` · **Üretim/Pilot NO-GO** · **PR #77 (`9c29417` üzerine, 48 migration)**. Ödemeli/aktif alacak dekontlu faturalarda fail-closed `REPLACEMENT_INVOICE` engeli (`ORIGINAL_HAS_ACTIVE_CREDIT_NOTES`, `ORIGINAL_INVOICE_HAS_PAYMENTS`), simetrik tahsis bütünlüğü (`validateCorrectionAllocations`: mod eşitliği, toplam mutabakatı, `tripId`/`freightId` sahipliği, kümülatif sefer CN limiti), `reconcileExistingInvoice` üzerinde `CREDIT_NOTE_NO_LEDGER_COST` ve `OperationsStore` `P2010`/`40001`/`40P01` eşzamanlılık yeniden denemesi eklendi. Doğrulama: `build` (`7/7`, `web` `58/58`), `typecheck` (`12/12`), `lint` (`2/2`), `test` (`3/3 + 201/201`), `test-database.cjs integration` (`27/27`, `79 pass / 0 fail / 1 skipped`), `test-upgrade.cjs` (`exit 0`, `48`), `test-database.cjs browser` (`11/11`), `pnpm test:e2e` (`49/49`), `pnpm audit --prod --audit-level=low` (`0` açık).

## [ADMIN-08-FINAL-CLOSURE · Faaliyet Bazlı Burn Rate & Kapanış](ADMIN-08-REPORT.md) · 2026-12-26

`LIVE_DATA_PRODUCTION_GATE=false` · **Üretim/Pilot NO-GO** · **ADMIN-01..08 Final Kapanış (PR #76)**. `financingCashRow` (`entry_cash` CTE) ile `2800`/`3000` finansman girişleri, geri ödemeleri ve nakit dışı dönüşümleri faaliyet net nakdinden (`operatingNetCashFlow`) ayrıldı; `computeSaasMetrics()` `netBurnRate` ve `runwayMonths` artık yalnızca faaliyet net nakdini kullanır (`cashFlow.netCashFlow` ve Hesap `1000` mutabakatı değişmedi). `GBP` entegrasyon regresyonu (pozitif toplam nakit / negatif faaliyet nakdi / pozitif yakım hızı) eklendi.

## [ADMIN-08-FIX2 · Final Bağımsız Denetim](ADMIN-08-REPORT.md) · 2026-12-26

`LIVE_DATA_PRODUCTION_GATE=false` · **Üretim/Pilot NO-GO** · **PR #76 İncelemeye Hazır**. `codex/admin-final-console` üzerinde `computeSaasMetrics()` aylık normalizasyonu (`periodMonths`, `timeBasis: 'MONTHLY_NORMALIZED'` — MRR marjı, burn rate, runway), `COMPANY_WIDE` birim ekonomisi kapsamı, `PLATFORM_WIDE` nakit akışı + çok kurumlu iade tekilleştirmesi, `scripts/test-database.cjs` içine `admin-06-founder-analytics.integration.test.js` (`RUN_DB_INTEGRATION_TESTS=true`, `/freightos_test`), özel tarih aralığı bekleme/hata bandı, `userTotals` dahili admin dışlaması, değiştirilebilir test fikstürü temizliği, `admin-dev.ps1` `/freightos` doğrulaması ve `ADMIN-08-REPORT.md` mutabakat düzeltmeleri tamamlandı.

## [ADMIN-08-FIX · Bağımsız Denetim Düzeltmeleri](ADMIN-08-REPORT.md) · 2026-12-26

`LIVE_DATA_PRODUCTION_GATE=false` · **Üretim/Pilot NO-GO** · **Final PR #76 İncelemeye Hazır**. `codex/admin-final-console` dalında segment/gider/gelir filtre tutarlılığı (`revByAcct`, `expByAcct`, `refundRow`, `revByOrgRows`, `unfilteredCompanyLedger` SaaS birim ekonomisi), para biriminden bağımsız müşteri sayıları (`activePaidOrgs` vs `activePaidOrgsInCurrency`), bağımsız Hesap `1000` defter bakiyesi (`unpostedCashDateLinesCount`) ve `grossMinusCategoryRefundsVsNet` mutabakatı, `admin_membership_history_v1` dahili admin dışlama, `founder-analytics-view.tsx` `currentRequestKey`/`loadedKey`/`errorState` bayat-veri engeli ve `admin-dev.ps1` Chrome başlatıcısı tamamlandı. PR `#66` ve `#69–#73` kapatıldı. Doğrulama: **43/43** migration eşit, API `typecheck`/`tsc`/`lint` PASS, Web `eslint`/`build` **58/58** PASS, API birim+entegrasyon **6/6** PASS, Playwright E2E (`admin.spec.ts` + `admin-analytics.spec.ts`) **6/6** PASS, `SECRET_SCAN_CLEAN`.

## [ADMIN-06 · Founder Analytics](ADMIN-06-REPORT.md) · 2026-12-26

`LIVE_DATA_PRODUCTION_GATE=false` · **Üretim/Pilot NO-GO** · **Yerel İnceleme GO**. `codex/admin-06-founder-analytics` (stacked draft **PR #73**, taban: **PR #72** `4f45ef8` Quality **2/2 `SUCCESS`**) üzerinde `GET /api/v1/admin/founder-analytics`, `202612310001_admin_06_membership_history` (**43/43** migration), ve **`/admin/analytics`** (12 KPI kartı, 12 sıfır-bağımlılıklı SVG/CSS grafik, 5+ detay tablosu, öz-denetim paneli, metodoloji) tamamlandı. Doğrulama: `build`/`typecheck`/`lint` PASS (0 hata, web 58/58), Python gateway `12/12`, worker `3/3`, API unit `192/192`, 11 hedefli paket (`30/30`), Playwright `admin.spec.ts` + `admin-analytics.spec.ts` **4/4**, başlatıcı PASS, `NO_SECRET_MATCHES`.

## [ADMIN-05 · Phase A (F35..F38)](ADMIN-05-REPORT.md) · 2026-12-26

`LIVE_DATA_PRODUCTION_GATE=false` · **Üretim/Pilot NO-GO** · **Yerel Admin GO**. `codex/admin-05` (PR #72, önceki HEAD `73174fe` Quality **2/2 `SUCCESS`**: `51882132481`, `51882137726`) üzerinde **`F35..F38`** kapatıldı: `build_dataset.py` symlink/özel dosya reddeden güvenli tarayıcı (`F35`), `gateway.py` katı `mjolnir.tile_dir` doğrulaması (`F36`), `startswith()` yerine kanonik `is_relative_to()` dataset root containment (`F37`), ve FIX8 CI bağlantılarıyla tam dokümantasyon senkronizasyonu (`F38`). Python gateway (`stub actor`): **12/12 PASS**.

## [ADMIN-05-FIX8](ADMIN-05-REPORT.md) · 2026-12-26

`LIVE_DATA_PRODUCTION_GATE=false` · **Üretim/Pilot NO-GO** · **Yerel Admin GO** (`73174fe`, Quality **2/2 `SUCCESS`**: `51882132481`, `51882137726`). `codex/admin-05` (PR #72, önceki HEAD `2314974` Quality **2/2 `SUCCESS`**) üzerinde **`F32..F34`** kapatıldı: `build_dataset.py` kanonik routing artifact SHA-256 manifesti (`artifactFiles`, `artifactSha256`), aktivasyon/rollback/`GatewayState.reload()` gerçek dosya baytı doğrulaması, güven çıpasının `artifactSha256` alanına bağlanması ve kaynak PBF `osmSha256`'nın bilgilendirici ayrımı (`F32`), sıkı boş olmayan `health.datasetVersion` + 4'lü tam eşitlik (`F33`), dokümantasyon/PR senkronizasyonu (`F34`). Doğrulama: `42/42` migration, `build`/`typecheck`/`lint` PASS, Python gateway (`stub actor`) `11/11`, worker `3/3`, API unit `192/192`, 10 hedefli paket (`29/29`; `admin-05-fix` stub-actor HTTP sözleşme + `sprint-fix-04-closure` gerçek yerel Valhalla 3.9.3 testi), Playwright `tests/e2e/admin.spec.ts` `2/2`, başlatıcı PASS, `NO_SECRET_MATCHES`.

## [ADMIN-05-FIX7](ADMIN-05-REPORT.md) · 2026-12-26

`LIVE_DATA_PRODUCTION_GATE=false` · **Üretim/Pilot NO-GO** · **Yerel Admin GO (yeni HEAD CI doğrulanmalı)**. `codex/admin-05` (PR #72, önceki HEAD `a5c8305` Quality **2/2 `SUCCESS`**) üzerinde **`F28..F31`** kapatıldı: `build_dataset.py` ve `gateway.py` değişmez `datasetVersion`, `/health` `osmSha256` ve kilitli `/truck-routes` (`datasetId`/`datasetVersion`/`datasetSha256`) sözleşmesi (`F28`), `verifyCustomGatewayProvenance()` gerçek `osmSha256` alan uyumluluğu ve `osmMd5` bilgilendirici ayrımı (`F29`), manifest/pointer/health/route tam `datasetVersion` eşitliği (`F30`), rapor ve handoff güncellemeleri (`F31`). Doğrulama: `42/42` migration, `build`/`typecheck`/`lint` PASS (0 hata), Python gateway `11/11`, worker `3/3`, API unit `192/192`, 10 hedefli paket (`29/29`; gerçek Python `gateway.py` → `CustomRoutingAdapter` testi dâhil), Playwright `tests/e2e/admin.spec.ts` `2/2`, başlatıcı yaşam döngüsü PASS, `NO_SECRET_MATCHES`.

## [ADMIN-05-FIX6](ADMIN-05-REPORT.md) · 2026-12-26

`LIVE_DATA_PRODUCTION_GATE=false` · **Üretim/Pilot NO-GO** · **Yerel Admin GO (yeni HEAD CI doğrulanmalı)**. `codex/admin-05` (PR #72, önceki HEAD `1f5f0ed` Quality **2/2 `SUCCESS`**) üzerinde **`F23..F27`** kapatıldı: `CUSTOM_ROUTING_ALLOWED_LICENSES` sabit lisans kaydının dışına genişletilemez (`F23`), üç güven çıpası (`gatewayIdentity`, `datasetId`, SHA-256 `datasetChecksum`) gerçek `RoutingService` yolunda zorunlu (`F24`), `/truck-routes` ↔ `/health`+`/provenance` TOCTOU `datasetId`/`SHA-256`/`datasetVersion` bağ doğrulaması (`F25`), yalnızca 64-hex SHA-256 (`F26`), uzak ağ geçidinde HTTPS zorunluluğu ve remote HTTP bearer-token engeli (`F27`) + `.env.example` dokümantasyonu. Doğrulama: `42/42` migration, `build`/`typecheck`/`lint` PASS (0 hata), worker `3/3`, API unit `192/192`, 10 hedefli paket (29/29 alt test; `admin-05-fix` `F01..F27`), Playwright `tests/e2e/admin.spec.ts` `2/2`, başlatıcı yaşam döngüsü PASS, `NO_SECRET_MATCHES`.

## [ADMIN-05-FIX5](ADMIN-05-REPORT.md) · 2026-12-26

`LIVE_DATA_PRODUCTION_GATE=false` · **Üretim/Pilot NO-GO** · **Yerel Admin GO (yeni HEAD CI doğrulanmalı)**. `codex/admin-05` (PR #72, önceki HEAD `7fe49e5` Quality **2/2 `SUCCESS`**) üzerinde **`F20..F22`** kapatıldı: `Config` → `CustomRoutingAdapter` out-of-band güven çıpaları (`CUSTOM_ROUTING_EXPECTED_*`), genel lisans etiketlerinin kaldırılması, bacak bazında `provenanceEvidence` ve çok bacaklı veri seti değişimi reddi (`MULTI_LEG_PROVENANCE_MISMATCH`), `routeCalculateResponseSchema.safeParse()` + eksik/boş/yanlış tipli `selectedAlternativeId` reddi. Doğrulama: `42/42` migration, `build`/`typecheck`/`lint` PASS, worker `3/3`, API unit `192/192`, entegrasyon `8/8` (`F01..F22`), Playwright `tests/e2e/admin.spec.ts` `2/2`, başlatıcı yaşam döngüsü PASS.

## [ADMIN-05-FIX4](ADMIN-05-REPORT.md) · 2026-12-26

`LIVE_DATA_PRODUCTION_GATE=false` · **Üretim/Pilot NO-GO** · **Yerel Admin GO (yeni HEAD CI doğrulanmalı)**. `codex/admin-05` (PR #72, önceki HEAD `0408305` Quality **2/2 `SUCCESS`**) üzerinde **`F16..F19`** kapatıldı: `CustomRoutingAdapter.calculateTruckLeg()` çalışma zamanı köken doğrulaması (ağ geçidi kimliği, üçlü `datasetId`, bozuk olmayan `manifest`/`activePointer`, gerçek hex checksum karşılaştırması, izinli lisans; self-reported `osmMd5Verified=true` reddi), `engine.ts` fail-closed `UNAVAILABLE` + kalıcı `provenanceEvidence`, `null` dâhil tam `selectedAlternativeId` eşitliği ve belirsizlik reddi, `routeCalculateResponseSchema.parse()` ile doğrulanmış `FIXTURE_SYNTHETIC` sözleşme fixture'ı (ticari yakalama `BLOCKED_EXTERNAL_PROVIDER`). Doğrulama: `42/42` migration, `build`/`typecheck`/`lint` PASS, worker `3/3`, API unit `192/192`, entegrasyon `8/8`, Playwright `tests/e2e/admin.spec.ts` `2/2`, başlatıcı yaşam döngüsü PASS.

## [ADMIN-05-FIX3](ADMIN-05-REPORT.md) · 2026-12-26

`LIVE_DATA_PRODUCTION_GATE=false` · **Üretim/Pilot NO-GO** · **Yerel Admin GO (yeni HEAD CI doğrulanmalı)**. `codex/admin-05` (PR #72, önceki HEAD `1a957b3` Quality **2/2 `SUCCESS`**) üzerinde **`F11..F15`** kapatıldı: `financeCurrency` (`EUR`, `TRY`, `USD`, `GBP`) çift taraflı doğrulama (`unsupportedCurrency`), `verifyCustomGatewayProvenance()` + `CUSTOM` sağlayıcısının doğrulanana kadar harita geometrisinden hariç tutulması (canlı yakalama `BLOCKED_EXTERNAL_PROVIDER`), tam `RouteSnapshot`/`responseSnapshot`/`selectedAlternativeId` eşitliği ve sessiz fallback engeli, tükenmiş (`attempts >= 5`) ve gecikmeli (`next_attempt_at > now()`) `FAILED` outbox satırlarında hata koruma ve çakışan `freightos.app_env` URL seçeneklerini temizleyen `withAppEnvOption()`. Doğrulama: `42/42` migration, `build`/`typecheck`/`lint` PASS, worker `3/3`, API unit `192/192`, entegrasyon `8/8`, Playwright `tests/e2e/admin.spec.ts` `2/2`, başlatıcı yaşam döngüsü PASS.

## [ADMIN-05-FIX2](ADMIN-05-REPORT.md) · 2026-12-26

`LIVE_DATA_PRODUCTION_GATE=false` · **Üretim/Pilot NO-GO** · **Yerel Admin GO (yeni HEAD CI doğrulanmalı)**. `codex/admin-05` (PR #72, taban `a0882a7` Quality 2/2 `SUCCESS`) üzerinde **`F06..F10`** P0 denetim bulguları kapatıldı: `42/42` migration (`202612300002_admin_05_fix2`), zorunlu/normalize edilmiş gerçekleşen para birimi (`missingCurrency`), gerçek `routing.ts` sözleşmesine bağlı `LIVE_PROVIDER` (`HERE`/`PTV_LOGISTICS`/`CUSTOM`) + collinear reddi + koordinat/mesafe tutarlılık denetimi, havuz-güvenli `options=-c freightos.app_env` + `domain-events` `is_test` sızıntı kapatma, `FieOutboxWorker.tick()` içine bağlı indeksli/kilit-güvenli `fie_purge_expired_retention_v2(200)` ve temiz kurtarma turunda `last_error = NULL` temizliği. Doğrulama: `build`/`typecheck`/`lint` PASS, worker `3/3`, API unit `192/192`, admin entegrasyon `7/7`, Playwright `tests/e2e/admin.spec.ts` `2/2`, başlatıcı yaşam döngüsü PASS.

## [ADMIN-05-FIX](ADMIN-05-REPORT.md) · 2026-12-26

`LIVE_DATA_PRODUCTION_GATE=false` · **Üretim/Pilot NO-GO** · **Yerel Admin GO (push sonrası CI izleniyor)**. `codex/admin-05` (PR #72) üzerinde `F01..F05` P0 yeniden denetim bulguları kapatıldı: `41/41` migration (`202612300001_admin_05_fix`), ortak Decimal mutabakat/kalibrasyon (`admin-reconciliation.ts`), idempotent `recognize-deferred` (`2400 -> 4000`), gerçek `>= 3` noktalı `RouteSnapshot` GeoJSON segmentleri (`Gerçek Rota` vs isteğe bağlı `Şematik OD`), `freightos.app_env` çalışma zamanı `is_test` yayılımı + `fie_purge_expired_retention_v1()`, `STALE`/`FRESH` + en son kapalı ay `signals`, `page > 1` engeli + kanonik `filter_hash` + ayrık `truncated`/`hasSuppressedData`. Doğrulama: `build`/`typecheck`/`lint` PASS, unit `192/192` + worker `3/3`, admin entegrasyon `7/7`, Playwright `tests/e2e/admin.spec.ts` `2/2`.
## [AI-01](AI_01_REMOTE_OLLAMA_TR.md) · 2026-12-25

NO-GO (`LIVE_DATA_PRODUCTION_GATE=false`, `AI_REMOTE_PRODUCTION_GATE=false`, `OLLAMA_REMOTE_ENABLED=false`). Mevcut yerel Ollama (`callLocalOllamaGrounded`) ve `RULE_BASED_LOCAL` fallback altyapısı yeniden kullanılarak Google Colab GPU deneyleri için kimlik doğrulamalı uzak Ollama adaptörü eklendi (`feat/ai-01-remote-ollama`, taban `2826ee7`). Eklenenler: `packages/contracts/src/ops-assistant.ts` (`OLLAMA_REMOTE`, `qwen3:14b`/`gpt-oss:20b`, durum şeması), `apps/api/src/config.ts` (sunucu tarafı ayarlar; üretimde uzak Colab engelli), `apps/api/src/ai/{safety,rag,tools,remote-ollama,eval-suite}.ts` (HTTPS + açık host allowlist + DNS/IP SSRF koruması + `redirect: 'error'` + sınırlı eşzamanlılık/boyut/zaman aşımı + prompt-injection/PII redaksiyonu/`<think>` temizleme/sayısal halüsinasyon engeli + salt okunur RBAC/tenant araçları + 22 vakalık Türkçe değerlendirme), `GET /api/v1/ops-assistant/status`, `/private-workspace/operasyon` üzerinde tasarım token'larıyla (`--fos-*`) çok turlu Türkçe sohbet arayüzü, `infrastructure/colab/freightos-remote-ollama.ipynb` (loopback `127.0.0.1:11434` Ollama, `127.0.0.1:11435` kimlik doğrulamalı proxy ve Cloudflare tüneli) ve `scripts/eval-ai-assistant.cjs`. **BLOCKED_EXTERNAL:** Canlı Google Colab GPU oturumu, aktif tünel URL'si ve `OLLAMA_REMOTE_AUTH_TOKEN` sağlanmadığından uzak canlı model doğrulaması (`qwen3:14b` / `gpt-oss:20b`) çalıştırılmadı. Docker çevrimdışı olduğundan yerel DB/integration/E2E çalıştırılmadı (GitHub PR CI doğrulaması izlenecek).

## [SPRINT-FIX-04](audits/SPRINT-FIX-04-20261221.md) · 2026-12-21

NO-GO (`LIVE_DATA_PRODUCTION_GATE=false`). PR #55 (`integration/sprint-01-11-consolidation-20261221`, taban `539b406`) üzerinde tüm uygulanabilir fazlar kapatıldı ve **34. migration** (`202612210002_sprint_fix_04_closure`) izole Docker PostGIS (`postgis/postgis:17-3.5`, `127.0.0.1:5434`) üzerinde doğrulandı (**34/34 temiz kurulum + yükseltme**). `REC-01` gerçek `DRAFT` iş akışı, taze CPIE `publish-freight`, `pg_advisory_xact_lock`, dayanıklı zamanlayıcı, `ROUTE` şablonları ve DST gap/overlap ile tamamlandı. `DRV-01` çift organizasyon pilot kontrolü, kilitli rıza/partner yarış koruması ve tam CRUD/durum uçlarıyla tamamlandı. `LD-07B/C/D` per-leg kapanma kontrolü, `compareReturnLoads` paritesi, tüm alternatifler kapalıyken öneri engeli, negatif/gelecek sapma reddi ve L1/L2 önbellek paritesi ile tamamlandı. `OPS-01` sürümlü `exceptionKey`/`eventVersion`, gerçek belge kategori/karantina/süre denetimi ve yinelenen olay desteği kazandı. `/private-workspace/operasyon` 4 sekmeli etkileşimli Türkçe UI ile masaüstü/mobilde doğrulandı (`VIEWER` HTTP 403 dâhil). Doğrulama: `build` 8/8 (`web` 56/56), `typecheck` 12/12, `lint` PASS, unit **186/186** + `preview` **3/3**, `format-tr` **1/1**, Python Valhalla **9/9**, PostGIS integration **19/19** (gerçek Valhalla `CustomRoutingAdapter` dâhil), backend Playwright E2E **9/10** (`billing.spec.ts:27` reload sonrası Türkçe dil varsayılanı). **BLOCKED_EXTERNAL:** `qwen2.5:3b` Türkçe RBAC/ödeme QA halüsinasyonu nedeniyle onaylanmadı (`RULE_BASED_LOCAL` aktif) ve canlı ticari sağlayıcı anahtarları yok.

## [SPRINT-FIX-03](audits/SPRINT-FIX-03-20261221.md) · 2026-12-21

NO-GO (`LIVE_DATA_PRODUCTION_GATE=false`). PR #55 (`integration/sprint-01-11-consolidation-20261221`, taban `3868542`) üzerinde CI `web#lint` hatası (`50845484191`, `50845472650`) giderildi: `operations-hub-tr.tsx` içinde `useEffect` `setState` kaldırılarak `handleOrganizationChange` içine taşındı ve kiracı değişiminde eski istekleri iptal eden `AbortController` eklendi. `qwen2.5:0.5b` (397 MB) güvenilir Türkçe grounded yanıt üretemediği için `OLLAMA_ALLOW_SMALL_MODEL === 'true'` olmadıkça varsayılan devre dışı bırakıldı (`RULE_BASED_LOCAL`). `OPS-01` gerçek `documentLink` sorgusuyla `MISSING_DOCUMENT` ve `:v1` sürümlü onay anahtarlarını üretiyor. `DRV-01` okuma uçlarında (`listVisibleProfiles`, `listRentalInquiries`) pilot uygunluk kontrolü eklendi; rıza geri çekme hakkı korundu. Yerel Valhalla 3.9.3 `POST /truck-routes` (Gebze→Bursa 40t) **HTTP 200** doğrulandı (`100.325 km`, `71 dk`, 2 gişe). **Açık:** ≥7B yerel LLM, tam REC/DRV CRUD ve yakıt/park/sınır panelleri, `localhost:3000` ekran görüntüleri, izole Docker PostGIS üzerinde tam migration/upgrade/concurrency/E2E ve dayanıklı zamanlayıcı.

## [SPRINT-FIX-02](audits/SPRINT-FIX-02-20261221.md) · 2026-12-21

NO-GO (`LIVE_DATA_PRODUCTION_GATE=false`). PR #55 (`integration/sprint-01-11-consolidation-20261221`, taban `3ed90e6`) üzerinde `SF-01`–`SF-09` işlendi. `REC` artık uydurma `0.00` fiyatı reddeder, gerçek `cargoLabel` ve `pickupAtUtc` kullanır, occurrence `id` döndürür ve atomik `updateMany` ile yarışları önler. `DRV` her yazmada `organization.marketplacePilot === true` kontrolü ve atomik durum geçişi uygular. `ROUTE_INELIGIBLE_BLOCKING_CLOSURE` artık `deduplicateAndTagAlternatives` içinde `LOWEST_ECONOMIC_COST` ve öneriden hariç tutulur. `validateStationFuelObservation` imkânsız takvim tarihlerini reddeder. `/private-workspace/operasyon` oturum tabanlı `/api/v1/organizations` seçicisine geçirildi. Yerel `qwen2.5:0.5b` (397 MB) ile `OLLAMA_LOCAL` hattı doğrulandı; ancak `0.5b` model bağlamın tersini ürettiğinden üretim QA için **yetersiz** raporlandı (`RULE_BASED_LOCAL` güvenilir varsayılan).

## [SPRINT-FIX-01](audits/SPRINT-FIX-01-20261221.md) · 2026-12-21

NO-GO (`LIVE_DATA_PRODUCTION_GATE=false`). PR #55 (`integration/sprint-01-11-consolidation-20261221`) bağımsız denetim bulguları (`SA-01`–`SA-12`) işlendi; geri alma etiketi `pre-sprint-fix-01-20261221` (`246d05f`). **IMPLEMENTED:** REC-01/DRV-01/OPS-01 PostgreSQL/Prisma kalıcılığı ve **33. migration** (`202612210001_sprint_fix_01_persistence`), eşzamanlılık güvenli idempotency, doğrulanmış partner/rıza/iptal/P2002/durum geçişleri, gerçek DB sefer istisnaları, `HIGH`/`SEVERE` kapalı yolda `routeEligible: false`, negatif/nonfinite yakıt reddi, `closureHash` ve `redactedByRole`. **PARTIAL:** `/private-workspace/operasyon` Türkçe UI (56/56 static build; DRV/yakıt/park panelleri ve ekran görüntüleri bekliyor), zamanlayıcı/eksik-belge kuralı, native PG17 `CREATEDB` izni ve E2E. **BLOCKED:** Yerel Ollama üzerinde 0 model (`{"models":[]}`) — `RULE_BASED_LOCAL` fallback aktif. Docker Valhalla 3.9.3 (`127.0.0.1:18077/health`) **HTTP 200**.

## [SPRINT 01–11 FINAL](audits/FINAL-INTEGRATION-20261221.md) · 2026-12-21

NO-GO (`LIVE_DATA_PRODUCTION_GATE=false`). Sprint 01–11 + 01-FIX (PR #44–#54) `integration/sprint-01-11-consolidation-20261221` dalında birleştirildi (`pre-sprint-01-11-consolidation-20261221` = `484ba73`). Eklenenler: `LD-07A` kaynak doğrulama matrisi, `LD-07B` KGM kapalı yol + İstanbul dışı `UNAVAILABLE` + araç kısıt fail-closed, `LD-07C` istasyon yakıt doğrulama ve Decimal ikmal sıralaması, `LD-07D` statik/canlı tır parkı & `null != 0` sınır bekleme, `UI-TR` `<html lang="tr">` + `format-tr.ts`, `REC-01` DST uyumlu idempotent düzenli yük şablonları, `DRV-01` pilot-kapalı sürücü/araç pazaryeri (`PILOT_GATED_PRIVATE_ONLY`), `OPS-01` olay tekilleştirme ve `RULE_BASED_LOCAL` Türkçe destek asistanı. Ayrıca `MAIN-AUDIT` bulguları (`MA-01`–`MA-06`) kapatılarak tüm LD/LD-FIX ve yeni test paketleri `pnpm test` ve CI Python Valhalla adımına bağlandı. Doğrulama: `pnpm build` (8/8, `web` 55/55), `pnpm typecheck`, `pnpm lint`, `pnpm test` (**185/185**), `format-tr` (**1/1**), Python Valhalla (**9/9**) PASS. Docker Linux motoru kapalı olduğundan yerel Docker/DB/E2E çalıştırılmadı.

## MAIN CONSOLIDATION (`origin/ld_fix_03_economic_closure` `dbd0d00` → `main`) · 2026-12-20

NO-GO (`LIVE_DATA_PRODUCTION_GATE=false`). PR-01–07, RC-01–04, LD-01–06 ve LD-FIX-01–03 geçmişi `integration/main-consolidation-20261220` üzerinden `main` dalına konsolide edildi. Pre-merge yedekler: `backup/main-pre-consolidation-20261220` ve annotated tag `pre-main-consolidation-20261220` (`065dfd6`). Kapanan ek açık: doğrudan `returnCompare` uç noktası artık `loadLiveDynamicContext` ile kanonik canlı dinamik bağlamı alır; `compareReturnLoads` gömülü olmayan İstanbul geçişlerine İBB gecikmesini uygular ve `trafficDelayIncludedInEta: true` olduğunda çift sayımı önler (`DYNAMIC_TRAFFIC_DOUBLE_COUNT_PREVENTED`). Tek temiz doğrulama: `build`/`typecheck`/`lint` PASS, API unit `131/131`, Python gateway `9/9` + `3/3`, PostGIS migration `32/32`, integration `18/18`, backend E2E `10/10`, browser E2E `41/41`. PR #42 CI `quality` kontrolleri PASS (`8m44s`, `8m14s`).

## [LD-FIX-03](LD-FIX-01.md) · 2026-12-20

NO-GO (`LIVE_DATA_PRODUCTION_GATE=false`). Bağımsız ekonomik hat kapatması (AUD-19-R / AUD-29–36): canlı dinamik trafik/hava **kanonik CPIE öncesinde** `TruckRoutingEngine.calculateRoutes` içinde uygulanır (`engine.ts` gömülü `trafficDelayIncludedInEta` çift sayım düzeltmesi dâhil); `apps/api/src/routing.ts` post-hoc mutasyonu kaldırıldı; hem API hem motor (`InMemoryRouteCache`) önbellek anahtarları `liveDynamicContext` özetine bağlanıp `structuredClone` ve `<= 300s` TTL ile korunur; çok illi koridorlarda kısmi/eski yakıt kapsamı `'PARTIAL'` olarak işaretlenir; `matching.ts` içindeki uydurma `120 dk` bekleme kaldırılıp `resolveRouteWaitHours` paylaşıldı (**AUD-35**); `returnLoads` DB transaction dışında `useTruckRouting` ile aynı canlı dinamik hatta bağlandı (**AUD-36**); `consolidation` test izolasyonu temizlendi (**AUD-34**). Doğrulama: `build`/`typecheck`/`lint` PASS, Semgrep `0` bulgu, API unit `131/131`, LD unit `35/35`, PostGIS integration `18/18` (`53/53`); `c27771f` üzerinde migration `32/32`, browser E2E `41/41`, backend E2E `10/10`. Ayrıntılar: [LD-FIX-01/02/03 matrisi](LD-FIX-01.md).

## [LD-FIX-02](LD-FIX-01.md) · 2026-12-20

NO-GO (`LIVE_DATA_PRODUCTION_GATE=false`). AUD-01–28 tam denetim kapatması: tek `INCLUDED` oturum = en fazla tek köprü geçişi (`AUD-01-R`), gerçek Valhalla `edge.begin_shape_index`/`end_shape_index` oturum topolojisi ve belirsiz gişe işaretlemesi (`AUD-02-R/04-R`), Geofabrik OSM `admin_level=4` **81/81 il** sınırı (`AUD-05-R`), tam sapma/depo/menzil/toll/süre doğrulaması (`AUD-11-R`), sabit `31/22` ve `0.00` maliyet temizliği (`AUD-24/25`), tarihli FX zorunluluğu (`AUD-26`), çok noktalı rota ETA hava örneklemesi (`AUD-27`), İstanbul kesimine sınırlı İBB proxy (`AUD-28`), `RouteAlternative.dynamicContext` + `matching.ts` canlı veri bağlantısı (`AUD-19-R`), `pr05` test SMS `SANDBOX` config enjeksiyonu (2/2 PASS) ve izole PostGIS `32/32` migration temiz kurulum/yükseltme doğrulaması (PASS). Ayrıntılar: [LD-FIX-01/02 matrisi](LD-FIX-01.md).

## [LD-FIX-01](LD-FIX-01.md) · 2026-12-20

NO-GO (`LIVE_DATA_PRODUCTION_GATE=false`). Bağımsız denetim bulguları (AUD-01–23) için köprü/otoyol fiziksel geçiş ayrımı, kısmi toll uyarıları, topoloji tabanlı gişe doğrulaması, yönlü ters arama kısıtı, `Europe/Istanbul` yerel tarife tarihi, okuma anında yakıt tazelik/birim/vergi doğrulaması, deterministik medyan fiyatlama, atomik manuel import transaction'ı, varsayılan `isAuthorizedCommercial=false`, HTTP yönlendirme/boyut/Retry-After/seri hız sınırı korumaları, kalıcı 81 il EPDK imleci ve `routing.ts` üzerinde rota bazlı trafik proxy/ETA hava entegrasyonu uygulandı. Ayrıntılı AUD-01–23 matrisi, 41/41 E2E, 10/10 backend E2E, 52/53 entegrasyon ve 2 açık önceden var olan bulgu (`pr05` SMS sandbox test config, `202612200006` `public.geometry` clean-install `search_path`) için [LD-FIX-01](LD-FIX-01.md) dosyasına bakın.

## [PR-04](pilot-readiness/PR-04.md) · 2026-12-20

Finans 68–73 ve 78 kapsamında sürümlü teklif, gerçekleşen kalemler, onay geçmişi ve faaliyet kârı karşılaştırması genişletildi. Filo sonuçları rota, araç, müşteri ve bekleme yerine göre süzülebiliyor. Kalibrasyon önerileri insan onaylı ve geri alınabilir.

## [PR-02](pilot-readiness/PR-02.md) · 2026-12-19

Pilot hesapta belge ve izin geçmişi, kişisel veri talepleri, kapatma incelemesi, yönetici MFA, çift onay ve 0–5 doğrulama düzeyleri var. Pazaryeri sunucuda denetlenir. Harici sicil ve alt işleyen doğrulaması açık.

## [PR-01](pilot-readiness/PR-01.md) · 2026-12-16

Recurring transport remains planned. Assigned driver access and refused delivery redirects are integrated for review.

## Driver access for consolidated trips · 2026-12-13

VERIFIED_LOCAL · e263c29. Apply migration 202612160003_driver_role and regenerate Prisma Client. An owner or admin can invite a driver or change an existing member's role. The verified email must match exactly one non-archived driver record in that organization. Membership stores the driver ID. Access requires an available driver, matching work email and carrier pilot access.

Drivers see assigned running manifests in the web workspace. They can confirm pickups, record quantities and exceptions, submit delivery photos and signatures, resume a pending proof and confirm the current stop. Dispatch, redirection, commercial data and general document access remain outside this role. No native app or external signature verification is implied.

Local checks covered two drivers, blocked cross-assignment actions, stale proof, duplicate stop submission, redirected destination and role revocation. The 390 px browser check used simulated API responses. Outbound invitation delivery was not exercised.

## Refused delivery redirect · 2026-12-13

VERIFIED_LOCAL · 870968b. A carrier can redirect an ePOD-confirmed refusal with a new address, retry time, approval attestation and review note. The original order and CMR remain unchanged. Custody continues until a new proof is accepted. Existing booking links are revoked. Reissued public links show city, country and time only for the destination. Approval is recorded manually. Live truck routing depends on the configured provider. Contracts, API, web type checks, 14 unit checks and one isolated PostgreSQL scenario passed. Browser and live provider checks were skipped.

## Sprint 11.5.3 · 2026-12-13

VERIFIED_LOCAL — return-load disclosures, group planning, reordering, cargo custody, shipment proofs, access controls and economic guardrails. Coverage combines demo fixtures, domain tests and isolated PostgreSQL. [Release evidence](SPRINT_11_5_3_REPORT.md) defines the limits. Live route and toll verification remains BLOCKED_EXTERNAL_PROVIDER.

| Envanter | Sprint 04 durumu |
|---|---|
| 104 · Çoklu kullanıcı ve rol yetkileri | Dört rol, davet, üyelik, kapsam ve rol değişiklikleri test edildi. Üretim işletim kontrolleri açık. |
| 105 · Şirket/şube yönetimi | Ayrı organizasyonlar ve şirket ayarları test edildi. Şube hiyerarşisi planlanıyor. |
| 106 · Departman bazlı erişim | Planlanıyor. Roller organizasyon kapsamındadır. |
| 114 · Audit log ve etkinlik geçmişi | Çekirdek hesap, ekip ve operasyon olayları sunucuda kaydediliyor. Etkinlik ekranı, dışa aktarım ve üretim saklama politikası planlanıyor. |

## Kratos Lead Engine

| Yetenek | Durum | Kapsam |
|---|---|---|
| Kurumsal aday toplama | Yerelde doğrulandı | Türkiye şirket sayfalarından 20 kayıtlık pilot. Türk OSB, oda ve sektör birliği yayınlarıyla 1.000 kayıt eşiği aşıldı. |
| Doğrulama, güncelleme ve kaynak | Yerelde doğrulandı | TR ülke ve il doğrulaması. Kurumsal santral veya e-posta kanıtı, unvan ve iletişim bazında tekilleştirme, kaynak tarihi, itiraz ve saklama kuralları. |
| Aday paneli ve dışa aktarım | Yerelde doğrulandı | İl ve kategori filtreleri, kurumsal iletişim alanları, Türkçe CSV ve kategori sekmeli XLSX. Eski veri yerel arşivde. |
| Yetkili HTML ve açık API | Çevrimdışı doğrulandı | Türkiye kapsamlı kaynak manifesti, izin kaydı ve yayıncının erişim kuralları. |
| Sürücü kayıtları | Açık rıza içe aktarımı hazır | Türkiye ili, kanıtlı birinci taraf rıza ve doğrulanmış iş iletişim bağlantısı gerekir. Canlı rıza kaydı sağlanmadı. |

[Kratos kurulum ve işletim notları](../apps/kratos/README.md)

| Yetenek | Durum | Kanıt ve kapsam |
|---|---|---|
| Tanıtım ve ürün sayfaları | Görsel prototip | Sprint 04.5 ana sayfası, ürün önizlemesi ve coğrafi örnek bağlantılar |
| Duyarlı çalışma alanı gezinmesi ve tema | Demo ve özel çalışma alanı | Ortak sunum kabuğu ve tarayıcıda tema tercihi |
| İngilizce, Türkçe, Almanca gezinme | Ana sayfa ve çalışma alanında mevcut | Ortak arayüz ve bildirim türleri yerelleştirildi. Kurgusal kayıtların serbest metinleri örnek dilinde kalır |
| Operasyon özeti | Demo ve backend bağlı özel görünüm | Seferler, motorlu araçlar ve dorseler, yaklaşan yüklemeler. Yetkili kullanıcılarda finans özeti |
| Açık demo pazaryeri | Kurgusal simülasyon | Taşıyıcı ve gönderici deneyimi, ilan sihirbazı, filtre, teklif, karşı teklif, rezervasyon ve tarayıcı oturumunda sıfırlama |
| Demo filo, sürücü, yük, sefer ve planlama | Kurgusal simülasyon | Ortak operasyon ekranları ve taban atama kontrolleri |
| Özel organizasyon yük kaydı | Backend bağlı, test edildi | İlan taslağı oluşturma, okuma, düzenleme ve arşivleme. Gerçek PostgreSQL, tenant ve tarayıcı testleri |
| Özel yük arama ve filtreleme | Backend bağlı, test edildi | Şehir/yük araması, ülke ve durum filtreleri, güvenli sıralama, sayfalama |
| Kimlik, organizasyon ve üyelik | Backend bağlı, test edildi | Kurgusal hesaplarla oturum açma/kapatma, dört rol ve şirket sınırı |
| Filo, sürücüler, sefer ve planlama | Backend bağlı, Sprint 05 | Özel çalışma alanında PostgreSQL kayıtları ve manuel durum geçişleri |
| Finans, CPIE, bildirim ve mesajlaşma | Demo ve backend bağlı özel görünüm | Demo, kurgusal kaynaklarla aynı CPIE çekirdeğini kullanır. Özel iletişim pilot şirket kapsamındadır |
| Rota motoru, GPS ve belgeler | Sprint 09 + 09.5 + 10 uygulandı (Canlı GPS/sağlayıcılar `BLOCKED_EXTERNAL_PROVIDER`) | `@freightos/routing` ve `RoutingModule` üzerinde kamyon rotası, zaman bağımlı toll, trafik/hava/rüzgâr ETA örneklemesi ve EU 561/AETR sürücü süreleri (`FIXTURE` testli; canlı HERE/PTV/Open-Meteo `BLOCKED_EXTERNAL_PROVIDER`). Sprint 10 ile `@freightos/documents` ve `DocumentsModule` üzerinde belge arşivi, karantina, imzalı indirme, CMR/e-CMR PDF, ePOD, gereksinim uyumluluğu, metin PDF çıkarımı, fatura mutabakatı, bekleme uyuşmazlığı ve redakte müşteri takibi eklendi (canlı S3, AV, `tesseract` OCR, QES TSP ve eFTI `BLOCKED_EXTERNAL_PROVIDER`). |
| Kayıt, doğrulama ve parola kurtarma | Backend bağlı, yerel test edildi | Depo dışındaki geliştirme posta kutusu. Üretim posta sağlayıcısı planlanıyor |
| Şirket kurulumu, ekip daveti ve roller | Backend bağlı, test edildi | Çoklu şirket, ayarlar ve doğrulanmış davet. Ticari doğrulama, departman, şube ve Owner devri planlanıyor |
| Profil, parola değiştirme ve aktif oturumlar | Backend bağlı, test edildi | Hesap güvenliği ekranı ve diğer oturumları iptal etme |
| Şirketler arası pazaryeri, teklifler ve iletişim | Pilot kapsam | Özel API’de faaliyet tipi, rol ve taraf kapsamı uygulanır |
| Akıllı eşleştirme ve dönüş yükleri | Pilot / Sprint 08 + 08.5 | Deterministik üç durumlu uygunluk (`ELIGIBLE`/`CONDITIONAL`/`INELIGIBLE`), `@freightos/cpie` ekonomik sıralama, dönüş yükü 3 bacaklı ek katkı analizi, aday bazlı karayolu mesafe izolasyonu, 13 noktalı tahmin güncelliği ve kaynak zaman çizelgesi (Gantt). Kuş uçuşu/Haversine operasyonel kararlardan tamamen kaldırıldı; gerçek karayolu verisi yoksa `UNAVAILABLE`. Gerçek kamyon rotası ve otomatik geçiş ücreti (Sprint 09, PTV Logistics/HERE uyumlu sağlayıcıdan bağımsız mimari), çoklu yük birleştirme optimizasyonu (sözleşme taslağı) ve ödeme planlı. |

Envanterdeki **1 ve 2** numaralı özellikler özel organizasyon akışında kısmen doğrulandı. İlan yayını, ekipman ayrıntıları, gelişmiş filtreler ve şirketler arası erişim envanter kapsamının kalan parçalarıdır. Envanter **10** için tarayıcı demosu ve özel kayıt arşivleme mevcut. Tekliften teslimata taşıma durum zinciri planlanıyor. Tamamlanan envanter özelliği ve üretim statüsü ataması yok.

## Sprint 05 envanter kapsamı

| Envanter | Sprint 05 kapsamı |
|---|---|
| 34 · Araç kayıtları | Şirket kapsamlı CRUD akışı arşivleme, çekici ve treyler ayrımı, plaka normalizasyonu ve API doğrulamasıyla uygulandı. |
| 38 · Kilometre takibi | Başlangıç, artış, gerekçeli düzeltme ve sefer kilometresi geçmişte saklanıyor. GPS kaynağı planlanıyor. |
| 42 · Sürücü-araç ataması | Tek yüklü özel seferde araç ve sürücü ataması, zamansal çakışma ve eşzamanlılık koruması mevcut. |
| 43 · Araç müsaitlik takvimi | Günlük ve haftalık sefer takvimi, fiili durum ile bakım ve hizmet dışı kaydı. Tarihli bakım blokları planlanıyor. |
| 44 · Filo kapasite yönetimi | Kısmi. Müsait rijit kamyon ve hafif ticari araçların bilinen yük kapasitesi özetlenir. Çekici-treyler birleşiminin kapasitesi atamada kontrol edilir. |
| 18, 97 · Müsaitlik | Kısmi. Kayıtlı durum ve sefer penceresi denetlenir. Vardiyalar, sürüş süresi ve pazaryeri akışları planlanıyor. |
| 50 · Operasyon durumları | Kısmi. Yetkili şirket kullanıcısı manuel durum geçişi yapabilir. Sürücü uygulaması ve telemetri planlanıyor. |
| 96 · Sürücü bilgileri | Kısmi. Ehliyet sınıfı ve geçerlilik günü saklanır. Belge dosyaları ve deneyim doğrulaması planlanıyor. |
| 35–37, 39–41, 45 | Belgeler, bakım/servis takvimi, hatırlatmalar, tüketim, finans, performans raporları ve arıza geçmişi planlanıyor. |

## Sprint 06 · Finans envanteri

| Envanter | Sprint 06 kapsamı |
|---|---|
| 68, 69, 78 | Özel sefer için gelir/gider defteri, mutabakat ve tahmin–gerçekleşen karşılaştırması. |
| 70 | Tahminde maliyet/km. Mutabakatlı, fiilî mesafesi kullanılabilir seferlerde para birimine göre ağırlıklı maliyet/km özeti. |
| 71–73 | Ayrı yakıt, sürücü ve geçiş maliyetleri. Tüketim profili ve izlenebilir manuel fiyatlar. Telemetri ve otomatik toll planlanıyor. |
| 74–77, 79–81 | Fatura referansı, tahsilat durumu, risk senaryosu ve kârlılık temeli kısmi. Fatura sistemi, ödeme, gecikme uyarısı, nakit akışı, dönemsel araç/filo analizi ve OCR planlanıyor. |

## Sprint 06.5 · Araç kataloğu

34, 39, 44 ve 68–73 kapsamlarında araç kaydına isteğe bağlı kaynaklı varyant, belgeyle doğrulanan teknik alanlar, ayrı tüketim eğrisi ve sefer maliyeti kapsam denetimi eklendi. Dizel için katalogdan CPIE teklifi doğrulandı. Başlangıç kataloğunda dört çekici, bir dorse, beş düşük güvenli araştırma eğrisi ve yedi kaynaklı gözlem bulunur. Geniş EEA ham veri aktarımı, diğer enerji türleriyle maliyet ve telemetri kalibrasyonu planlı.

## Sprint 07 pilot pazaryeri

| Alan | Durum ve sınır |
|---|---|
| İlan ve filtreler | PostgreSQL üzerinde geliştirilmiş. Özel yükü ilana dönüştürme ve yayımlama ayrı kullanıcı işlemleridir. Bir para birimi seçildiğinde fiyatla filtreleme ve sıralama yapılır. |
| Kapalı teklif ve rezervasyon | Şirket başına tek teklif, değişmez revizyonlar, iki taraflı onay ve etkin rezervasyon benzersizliği. Gerçek zamanlı açık artırma planlandı. |
| CPIE | İlanla ilişkili tahmin taşıyıcıya özeldir. Kullanıcı tahmini mesafe ve gider girebilir. Otomatik rota ve ücret verisi planlandı. |
| Operasyon ve finans | Onaylanan iş taşıyıcıda özel yük açar. Mevcut sefer ve mutabakat akışları kullanılır. Ortak taşıma durumu ve anlaşılmış navlun paylaşılır. |
| Doğrudan talep, mesaj, bildirim, şablon | Pilot kapsamı. Şablondan yeni taslak için yeni tarihler zorunludur. Zamanlanmış yayın ve harici bildirim planlandı. |
| Ticari erişim | Pilot varsayılan kapalıdır. Canlı ticari açılış ve tam şirket doğrulaması planlandı. |

Aşama ve kabul kanıtları için [Sprint 07 raporuna](SPRINT_07_REPORT.md) bakın.

## Sprint 08 & 08.5 akıllı eşleştirme ve doğruluk sağlamlaştırma

| Envanter / Alan | Durum ve kapsam |
|---|---|
| 13–21 · Akıllı yük-araç eşleştirme | Araç tipi, çekici-dorse kombinasyonu, çekici/dorse/azami kombinasyon ayrımı, ağırlık/hacim/palet, ekipman, doğrulanmış sıcaklık aralığı, ADR belge ayrımı, sürücü ehliyet sınıfı (`CE`/`C`/`C1`/`B`), gelecek sefer müsaitliği ve gecikmiş sefer blokajı, yarı açık `[yükleme, teslimat)` çakışması, çoklu batch cursor taraması (200 sınırının aşılması) ve finansal rol gizliliği (`VIEWER` kısıtı) deterministik kurallarla doğrulandı. |
| 22 · Aynı rota çoklu yük birleştirme | Yalnızca mimari veri sözleşmesi (`consolidationContractSchema`, `PLANNED_ARCHITECTURAL_ONLY`) tanımlandı; çok duraklı routing/optimizasyon Sprint 09+ sonrasına bırakıldı. |
| 24–25 · Dönüş yükü ve karayolu mesafe kuralı | Gidiş yüklü bacak (Leg 1), boş dönüş baz senaryosu (Leg 2A) ve dönüş yüklü bacak (Leg 2B) `@freightos/cpie` ile ayrı ayrı hesaplanır; çifte gider sayımı kontrol edilir (`doubleCountingChecked`). Kuş uçuşu / Haversine operasyonel kararlar, boş km ve CPIE'den tamamen çıkarılmıştır; gerçek karayolu mesafesi yoksa `UNAVAILABLE` döndürülür. Sprint 09 için sağlayıcıdan bağımsız (`routeProviderContractSchema`: PTV/HERE uyumlu) sözleşme hazırlandı. |
| Planlama Gantt | Günlük/haftalık görünümde Motorlu Araç, Dorse ve Sürücü bazlı kaynak zaman çizelgesi eklendi; sefer atama motoru değiştirilmedi. |

Ayrıntılar için [Sprint 08 raporuna](SPRINT_08_REPORT.md) ve [Sprint 08.5 doğruluk raporuna](SPRINT_08_5_REPORT.md) bakın.

## Sprint 09 · Kamyon Rotası, Toll Motoru ve Ekonomik Rota Optimizasyonu

| Alan | Durum ve kapsam |
|---|---|
| Sağlayıcıdan bağımsız routing (`@freightos/routing`) | `HERE` v8, `PTV_LOGISTICS` v1, `CUSTOM` HTTP adaptörleri, `CapabilityRegistry`, tek uçuş (singleflight), circuit breaker, 429 retry/backoff ve tenant günlük kotası (`QuotaTracker` + `RoutingProviderUsage`) uygulandı. |
| Konum, kamyon profili ve toll motoru | Kapı vs bina merkezi ayrımı, belirsiz `AMBIGUOUS_LOCATION` seçici (`Frankfurt`), şehir düzeyi yaklaşık etiketi, fiilî/teknik azami ağırlık & boyut & aks yükü kontrolleri (eksik profilde `vehicleRestrictionsChecked: false`), vinyet tekilleştirme, çift köprü geçişi koruması ve TR/AB ülke toll kapsam matrisi eklendi. |
| CPIE, Smart Matching & Harita UI | Her rota alternatifi bağımsız `@freightos/cpie` ile değerlendirilir; eksik maliyetli rota `LOWEST_ECONOMIC_COST` seçilemez (`R35`). Etkileşimli SVG harita, ara duraklar, 6 bacaklı dönüş yükü senaryo karşılaştırması, CPIE hesaplayıcıya aktarım (`Transfer to CPIE`) ve `VIEWER` direct/indirect gizliliği doğrulandı. |
| Canlı sağlayıcı & benchmark kapsamı | Harici anahtar olmadığından canlı koridor duman testleri `BLOCKED_EXTERNAL_PROVIDER` durumundadır. Kontrollü `100`/`1.000` rota benchmark'ları geçti; `10k`/`50k` ilan, uzun süreli stres ve yüksek eşzamanlılık benchmark'ları kalıcı karar gereği `DEFERRED_LOCAL_BENCHMARK` olarak `scripts/benchmark-routing.cjs --scale=50k` arkasına alındı. |

Ayrıntılar için [Sprint 09 teslim raporuna](SPRINT_09_REPORT.md) ve [ADR-009](adr/ADR-009-truck-routing-toll-engine.md) kaydına bakın.

## Sprint 09.5 · Zaman Farkındalıklı Rota, Çevresel Zekâ ve Dinamik Maliyet Tahmini

| Alan | Durum ve kapsam |
|---|---|
| Sprint 09 denetim sertleştirmesi (1.1–1.10) | RO TollRo (`>= 2026-10-01`) / NL Trucktoll (`>= 2026-07-01`) rejim tarihleri, `PROVIDER_DOCUMENTED` vs `LIVE_VERIFIED` ayrımı, operasyon bazlı kota muhasebesi, 15 dk UTC + tarife sınırı cache TTL'si, `pg_advisory_xact_lock` atomik kota rezervasyonu, `PROCESS_LOCAL_SINGLEFLIGHT` etiketi, `VIEWER` tam finansal redaksiyon, üretimde `FIXTURE` fail-closed kilidi, değişmez child `RouteSnapshot` toll override revizyonu ve dönüş yükü ikili kâr etiketleri uygulandı. |
| Segment zaman çizelgesi, trafik, hava/rüzgâr & çevresel yakıt | DST/gece yarısı güvenli IANA zaman çizelgesi, çift sayım korumalı `TrafficProvider`, adaptif (~40 km/45 dk) ETA-eşli `WeatherProvider` (384 saat ufku + `quoteAsOfUtc` geçmiş veri koruması + gerçek karşı/yan rüzgâr vektörü) ve bacak yükü izolasyonlu düşük güven etiketli çevresel yakıt farkı eklendi. |
| EU 561/AETR, beklemeler, zaman bağımlı toll & döngü | Deterministik sürücü mola/dinlenme kural motoru (`historyKnown: false` durumunda `COMPLIANT_VERIFIED` engelli), 8 beklemeli model (uydurma sabit sınır süresi yok), ETA bağımlı gece/rejim toll hesabı ve `maxIterations = 3` sınırlı yeniden hesaplama döngüsü + `BASE`/`OPTIMISTIC`/`PESSIMISTIC` duyarlılık senaryoları doğrulandı (`62` unit, `13` migration, `8` integration, `18` web E2E, `6` backend E2E). |
| Kapsam dışı & dış bağımlılıklar | Canlı sağlayıcı doğrulaması `BLOCKED_EXTERNAL_PROVIDER`, `10k/50k` benchmark `DEFERRED_LOCAL_BENCHMARK` statüsündedir; canlı GPS, fiziksel takograf, off-route yeniden rotalama ve PostGIS geofence kapsam dışı tutuldu. |

Ayrıntılar için [Sprint 09.5 teslim raporuna](SPRINT_09_5_REPORT.md) bakın.

## Sprint 10 · Dijital Belgeler, CMR/e-CMR, ePOD ve Operasyonel Güven

| Alan | Durum ve kapsam |
|---|---|
| Belge arşivi, depolama & KVKK | 2 aşamalı yükleme (`PENDING_UPLOAD` -> sihirli baytlar + `SHA-256` + yetim dosya temizliği), `LocalPrivateStorageProvider` (rastgele UUID anahtarları), tarayıcı yokluğunda katı karantina (`SCAN_UNAVAILABLE`, yalnızca `OWNER`/`ADMIN` denetimli serbest bırakma), 5 dk süreli token indirme, anında paylaşım iptali, `VIEWER` finans redaksiyonu ve KVKK/GDPR saklama/anonimleştirme (`S3CompatibleStorageProvider` ve canlı AV `BLOCKED_EXTERNAL_PROVIDER`). |
| Dijital CMR / e-CMR & ePOD | UNECE e-CMR (`UNTC_XI_B_11_b` 2026-12-11 + Art. 3/5/6) kuralları, değişmez revizyonlar, `pdfkit` + `Geist-Regular.ttf` TR/EN/DE Unicode PDF üretimi, 390px mobil uyumlu ePOD (teslimat vs doğrulama ayrımı, kısmi/hasarlı/reddedilen miktarlar, yalnızca açık onaylı GPS, `TripStatus` ihlali yok). Nitelikli e-imza TSP ve eFTI `BLOCKED_EXTERNAL_PROVIDER` olduğundan basit imzalar asla `LEGALLY_VALID_ECMR` işaretlenmez. |
| Gereksinimler, çıkarım, mutabakat & uyuşmazlıklar | `DocumentRequirementsService` (`matching-candidates.ts` & `trip-rules.ts` entegre), `PdfTextExtractionAdapter` (`/ToUnicode` CMap) + `LocalOcrAdapter` (`BLOCKED_ENGINE_UNAVAILABLE`) + insan onaylı alan aktarımı, `COMPLETED` sefer defter korumalı çoklu sefer fatura mutabakatı/kısmi ödeme/void, anti-çift-sayım korumalı bekleme uyuşmazlığı dosyası ve redakte genel `/track/:token` görünümü (`74` unit, `14` migration, `41` integration, `19` web E2E, `7` backend E2E). |

Ayrıntılar için [Sprint 10 teslim raporuna](SPRINT_10_REPORT.md) bakın.

## Sprint 10.5 · Signature Design System, Ürün Kimliği ve UX Konsolidasyonu

| Alan | Durum ve kapsam |
|---|---|
| Sprint 10 hedefli kapanış denetimi | Üretimde `SCAN_UNAVAILABLE`/taranmamış belgelerin serbest bırakılması ve paylaşımı fail-closed engellendi; PDF `FlateDecode` (`maxOutputLength`), akış/sayfa/nesne/süre korumaları eklendi; karantinadaki belgeler OCR/metin ayrıştırmadan engellendi; zorunlu belge eksikliği üretimde `409 MANDATORY_DOCUMENT_MISSING` ile demo/uyumluluk modundan ayrıldı; UNECE e-CMR Madde 3/5 ve AB eFTI (B2G) sınıflandırıldı; anonimleştirme tüm sürümleri/paylaşımları/OCR/türetilmiş PII alanlarını temizleyecek şekilde genişletildi; `VIEWER` kategori filtresi düzeltildi. |
| Tasarım sistemi & ortak bileşenler | `@freightos/design-tokens/tokens.css` içinde tek kaynak `--fos-*` açık/koyu tema, tipografi (`tabular-nums`), durum/risk, grafik ve harita token'ları konsolide edildi; `56px` üst çubuk, `236px` kenar çubuğu, şirket/mod bağlam rozeti, semantik `StatusBadge` (`tone`), `SourceTag` (`actual`/`estimate`/`scenario`/`fixture`) ve tutarlı `4px/6px/8px` köşe sistemi uygulandı. |
| P0 / P1 / P2 ekranlar, harita & mobil | Çok sütunlu kompakt Routing komut şeridi, vurgulu `RouteMap` + 4 göstergeli telemetri özeti, CPIE kaynak ve en yüksek maliyet sürücüsü şeridi, 390px tek dokunuş mobil ePOD, Madde 3/5/eFTI CMR detay paneli ve tema destekli `/track/[token]` doğrulandı (`75` unit, `14` migration, `42` integration, `20` web E2E, `7` backend E2E, WCAG 2.1 AA 0 ihlal). |

Ayrıntılar için [Sprint 10.5 teslim raporuna](SPRINT_10_5_REPORT.md) bakın.

## Sprint 11 · Pilot Hazırlığı, Gerçek Veri Doğrulama ve Hedefli UX İyileştirmeleri

| Alan | Durum ve kapsam |
|---|---|
| Pilot karar akışı (`PilotModule` & `PilotWorkspace`) | Pazaryerinde aktif ilan olmasa bile taşıyıcının kendi tekliflerini aynı araç, başlangıç durumu, nihai hedef, zaman ufku, para birimi ve vergi temeli üzerinden değerlendirebildiği 4 senaryolu akış (`RETURN_EMPTY`, `ACCEPT_RETURN_OFFER`, `ALTERNATIVE_OFFER`, `nextConfirmedJob` yetişme kontrolü). İlk önerilen koridor: Gemlik–Orhangazi ↔ Gebze–Dilovası; yedek koridor: Düzce–Arifiye/Sakarya; ilk ekipman kapsamı: ADR dışı standart tenteli çekici-dorse FTL. |
| Gerçek rota/toll doğrulama & pilot güvenliği | 12 senaryolu gerçek sağlayıcı değerlendirme seti (`scripts/validate-routing-providers.cjs`, `routing.validation.unit.test.ts`); canlı anahtar olmadığından `BLOCKED_EXTERNAL_PROVIDER` korunur. Üretimde `MALWARE_SCANNER_MODE=UNCONFIGURED` iken operasyonel belge yükleme ve taranmamış serbest bırakma fail-closed engellenir (`GET /api/v1/pilot/security-readiness`). |
| Gerçekleşen sefer karşılaştırması & CPIE kalibrasyonu | 7 boyutlu tahmin–gerçekleşen karşılaştırması (`GET /api/v1/pilot/trips/:id/actuals`: yakıt satın alımı tüketim sayılmaz, seçilmeyen dönüş kârı gerçekleşmiş kazanç yazılmaz, eski snapshot değiştirilmez) ve insan onaylı sürümlü `CpieCalibrationProposal` (`PROPOSED -> APPROVED | REJECTED`, gerçek müşteri verisi yoksa kalibrasyon üretilmez). |
| Pilot ölçüm telemetrisi & hedefli UX düzeltmeleri | `PilotDecisionRecord` ile karar süresi, kabul/ret nedeni, maliyet kapsamı, kullanıcı düzeltmeleri ve yanlış olumlu takibi (`GET /api/v1/pilot/metrics`; müşteri verisi olmadan hedefler başarı sayılmaz). Routing masaüstü yapışkan harita ve açılır detaylar, Dashboard gerçek aksiyon özeti, Matching yoğunluk/güven ayrımı ve Mobil ePOD birleşik durum/koşullu alan düzeltmeleri uygulandı. |

## Sprint 11.1 · Frontend deneyimi (kısmi)

- Operasyon özeti öncelikli işlemleri önce gösterir ve demo kaynağını açıkça işaretler.
- Pazaryeri teslimat penceresini ve sonuç sayısını listeler. Filtreler görünüm geçişinden sonra uygulanan değerlerle açılır.
- Akıllı eşleştirme ekonomik tahmini, yol mesafesi kaynağını ve doğrulanmamış teslimat uygunluğunu ayrı gösterir.
- Sefer Karar Merkezi isteğe bağlı maliyet alanlarını açılır bölümde sunar. Sürüş geçmişi beyanı takograf doğrulaması olarak değerlendirilmez.
- Rota ekranında zaman ve bekleme denetimleri açılır. CPIE sonuç şeridi motorun kâr/km ve kâr/araç-gün değerlerini gösterir. ePOD formu teslimat noktası, miktar, kanıt ve onay sırasını izler.

- Devam checkpoint’i seçili kamyon rotasının çerçevelenmesini, masaüstü yük özetini, CPIE parasal karşılaştırmasını ve pilot maliyet profili geri dönüşünü ekler. Tam kapsam ve uzak CI bekliyor.

## Sprint 11.5.2 · Ek yük grupları ve kalan duraklar

- Özel taşıyıcı ekranında **Ek yük ara** tekil sonuçların yanında birlikte sığan 2–4 ek yükü gösterir. Toplam en fazla beş iştir. En fazla 20 ilan arasından tekil ön kontrolden geçen ilk sekiz aday, mevcut durakların sırası korunarak birlikte sınanır. Grup başına 90, toplam 720 ek sıra ve tekil taramayla ortak 350 ms sınırı vardır. En fazla beş seçenek gösterilir. Öncelik daha fazla ek iş, erken bitiş ve daha düşük tepe yüküdür. Açık ilanlar otomatik rezerve edilmez.
- **Kalan durakları optimize et** çalışan seferlerde mevcut saatleri kullanır. Tamamlanmış duraklar ve araçtaki yük korunur. En fazla 192 sıra değerlendirilir. Otomatik seçim, planlanan saatler arasında taşınan kg × dakika toplamını azaltmayı hedefler. Operatör sıradaki durağı seçebilir. Yeni zamanların ilan aralıklarına uyması, ayrıca operatörün tarafların saat onayını ve yol kontrolünü kaydetmesi gerekir. Açık teslim istisnası, bekleyen ePOD veya eski plan sürümü değişikliği engeller.
- POST /manifests/:id/reorder önizleme ve sürümlü onay sunar. Yeni sıra sefer, bildirim ve teslim kanıtı akışlarına yansır. İlk ekonomik senaryo ve muhasebe dağıtım temeli korunur. Yol ve ücretler otomatik doğrulanmaz. Güncel konumla kalan yol yeniden denetlenebilir.

## Sprint 11.5.1 · Sekiz hedefli iyileştirme

1. Rota, işlem, CMR ve belge uyarıları için Türkçe, İngilizce ve Almanca açıklamalar kullanılır.
2. Konsolidasyon için 12 birim, 1 PostgreSQL ve 1 özel tarayıcı senaryosu geçti. Tam regresyon ve belge tarayıcı paketleri bu teslimde çalıştırılmadı.
3. Gönderici kendi işlemlerinde paket satırı bazında kalan, eksik ve hasarlı adetleri görür. Kısmi teslim eksik bildirimine dönüşmez. Operatör notları paylaşılmaz.
4. CPIE satırları ve ara toplamları sabit ve değişken olarak ayrılır. Eksik girdiler sıfır sayılmaz. Ortak seferde hizmet ayrı gösterilir.
5. Kompakt dönüş yükü satırında güzergâh, katkı ve eylemler görünür. Ayrıntılı maliyet karşılaştırması açılır.
6. CMR özetinde taraflar, teslim yerleri, paket ve ağırlık görünür. Madde 6 eksikleri çevrildi. İmza ve geçerlilik değerlendirmesi değişmedi.
7. Kapanan seferde kayıtlı bir ekonomik gider satırı tek bir gönderiye bağlanabilir. Yalnız kalan tutar kg veya doğrulanmış ton-km ile dağıtılır. Önizleme ile kayıt aynı hesaplamayı kullanır.
8. Karşılaştırılabilir taslaklarda en az iki hedefe 1–100 ağırlık verilir. Sıfır hedefi dışlar. Her ölçüt uygun adaylar arasında min–maks ölçeklenir. Mesafe ve boş km ters yöndedir. Sabit ölçüt yarım puan alır. Ağırlıklı ortalama 100 üzerinden gösterilir. Eksik seçili ölçüt sıralamayı engeller.

## Sprint 11.5 · Ticari araç, küçük yük ve parsiyel taşıma

- Durak denemelerinde beklenen, işlenen, kalan, hasarlı ve eksik adetler ayrı gösterilir.
- Gönderi geçmişi ve alıcı takibi, tarama ve rota kayıtlarını fiziksel hareketlerden ayırır.
- Özel ekrandaki Ek yük ara işlemi sürümlü POST ile taramayı kaydeder. GET önizlemesi planı değiştirmez.
- Ek yük önerileri sürücü, araç ve römorkun ortak boş zaman aralığıyla sınırlıdır. Açık seferler, geçerli rezervasyonlar ve mevcut yük atamaları kontrol edilir.
- Yerel olarak uygulanmış ve test edilmiş özellikler arasında sürümlü katalog, araç ve paket ölçüleri, paylaşım izni, gövde filtreleri, tek araçta çoklu rezervasyon, durak bazlı kapasite, kısmi teslimat, işe bağlı CMR taslağı ve takip, ePOD ve gider dağıtımı bulunur.
- Aynı son teslimat sözleşmesini koruyan planlarda net kâr, km, boş km, günlük kâr ve ton-km kullanımı sıralaması desteklenir. Canlı sağlayıcıyla sıralama doğrulanmadı.
- Özel taşıyıcı ekranında yola çıktıktan sonra konum ve UTC saatiyle kalan duraklar yeniden denetlenebilir. Sağlayıcı kapalıyken yol ve gider bilinmiyor kalır. Ortak gider için kg veya onaylı yol üzerinden planlanan ton-km seçilebilir. Eksik kanıtla ton-km dağıtımı kaydedilemez.
- Kesintide geçersizleşen kalan kesim hesabı, 48 dikdörtgene kadar istifsiz örnek yerleşim, FR/BE/PL/NL geçiş ön kontrolü, kesintiye uğrayan durak için yeni saat ve ePOD denetimi, Hilux MHEV ve Proace City Cargo teknik kayıtları, ek yük taraması, bir sonraki seferin yaklaşım kontrolü, satır bazlı adetler ve ton-km kullanım oranı eklendi. Şirketin kendi tüketim eğrisi ve eksiksiz rota girdileri gereklidir. Gerçek sağlayıcı, mevzuat, aks yükü dağılımı, özel kasa ve kalibrasyon için açık işler vardır. Belgeli hafif bağlantıda yalnız römorkta yük taşınabilir. Bu kombinasyon için otomatik rota ve fiyat kapalıdır. Demo sentetiktir. Pilot kapsamı genişlemedi.
- [Sürüm ve kabul kaydı](SPRINT_11_5_REPORT.md) · [Araştırma](../kaynaklar/FreightOS_MultiVehicle_Database_v1_0/README.md)

## Sprint 11.1 · Çalışma alanı

Onaylanan Pazaryeri tasarımı demo ve özel çalışma alanına aktarıldı. Yük seçimi, kısa zaman aralıkları, gelişmiş filtreler, mobil ayrıntı penceresi, genel bakış, rota girişleri, sefer karar ekranı, finans, CPIE ve belge görünümleri güncellendi. Demo kurgusal verilerini korur. Şirket yetkileri, mevcut pilot sınırları ve dış sağlayıcıların doğrulama durumu değişmedi.

## Sprint 11.5.4

Windows partner preview includes one-click install, protected updates, offline reuse and isolated PostgreSQL. Clean-machine acceptance remains open. [Release notes](SPRINT_11_5_4_REPORT.md)

## P0 · Görsel regresyon

Uygulandı. [Tasarım koruması](../DESIGN.md) ve [Playwright testi](../tests/e2e/design-lock.spec.ts) onaylı altı görünümü ve demo bölümlerinin tema ve boyutlarını denetler. Windows geliştirme başlatıcısı çalışma alanını ayrı tarayıcı profilinde açar. Bu profil normal profilin oturum ve tema tercihlerini paylaşmaz.
### Private marketplace road estimates

The API reads trusted truck-provider exports from server-only `MARKET_TRUCK_ROUTES` at startup.
Use a JSON object keyed by `<listing UUID>:<version>`. Each value requires `kind` equal to
`PROVIDER_TRUCK_ROUTE`, `provider` (PTV_LOGISTICS, HERE or CUSTOM), positive integer
`loadedMeters` and `drivingMinutes` for pickup to delivery, and ISO `validUntil`.
Only publish shareable lane summaries. Missing, expired or unsupported routes are unavailable.
Private CPIE prefills the loaded leg unless matching already supplied distance. Include empty
driving in total hours. Live retrieval, vehicle-specific verification and navigation remain planned.

## Sprint 12 · Marmara pilotu

Yerel Valhalla CUSTOM sağlayıcısı, MapLibre ana yol katmanı, kısmi KGM tarife adayları ve geçmiş İBB hücreleri eklendi. Şehir merkezi sonuçları yaklaşıktır. Eksik geçiş tarifeleri tam maliyet veya doğrulanmış ekonomik sıralama üretmez. Sürücü paylaşımı ön planda, yetkili sefer üyelerine açık ve son konum 90 saniye geçerlidir. Konum POST ve GET işlemleri /trips/:id/location altında. Gerçek cihaz, saha kısıtlamaları, MET Norway ve TomTom canlı doğrulaması bekliyor. [Kurulum ve sınırlar](../infrastructure/marmara/README.md).

## Sprint 12 local integration

The Marmara pilot checks candidate road restrictions and axle classes. Missing approach legs cannot feed automatic matching. Trip measurements fill missing dimensions only for the selected local vehicle. Marketplace estimates transfer loaded distance and time only.

## Sprint 12 TomTom comparison

Private routing offers explicit TomTom evaluation for a loaded or empty leg, alternatives, shortest route, gate pins and truck mode warnings. See the paired-leg pilot below.

## Sprint 12 paired truck legs

Development only. Explicitly selected empty and loaded legs require continuous truck mode and checked axle inputs. Matching is limited to compatible city-only listings for the same user and vehicle for up to 15 minutes. Toll cost remains unknown and excludes profitability ranking. Field calibration is pending.

## Monetization v1 · 2026-12-16

Versioned pricing, organization terms, metering, administration and reporting are implemented for review. Launch, live collection and regulated services remain disabled. [Sprint report](MONETIZATION_V1_REPORT.md) · [Strategy](business/MONETIZATION_STRATEGY_v1.0.md) · [Inventory](../kaynaklar/MONETIZATION_v1.md)

## Türkiye hukuki hazırlığı · 16 Aralık 2026

[İnceleme seti](legal/README.md) taslaktır. Teklif kabulü ve rezervasyon için ek bağlayıcılık kontrolü, ücretli teklif kabulü için ayrı onay ve yalnız yerel test veritabanında istisna eklendi. Canlı satış, sözleşme sürümü kabul kaydı ve müşteri metinlerinin yayını kapalı veya planlıdır.

## LEGAL-TR web · 16 Aralık 2026

/legal ve sekiz Türkçe taslak sayfası (TR-0.2) ana sayfa alt menüsünden erişilebilir. Kayıt ekranında hizmet ve gizlilik, fiyatlarda abonelik koşulları bağlantısı vardır. Arama başlık ve özetleri kapsar. Dahili belgeler sunulmaz. Yazdırma tarayıcı üzerinden yapılır. Bu önizleme onay kaydı almaz ve hukuki yürürlük sağlamaz.

## PR-07 pilot kabulü

Şirket kurulumu üretimde doğrulanmış davetli sahip listesiyle sınırlandırılır. Pilot başlangıcı mevcut şirket, Excel/ZIP, karar ölçümleri ve kurgusal demo akışlarına bağlanır. Pilot geri bildirimi Güven Merkezi’nin şirket kapsamlı inceleme sırasına düşer. Finans ve sefer Excel aktarımı önizleme aşamasında kalır. Müşteri kârı, kayıtlarıyla eşleşen, tek para birimli tamamlanmış mutabakat kapsamı eksiksizse gösterilir. Gerçekleşen kur farkı için bağımsız defter karşılığı gerekir. [Pilot kabulü ve yayın engelleri](pilot-readiness/PR-07.md)

## RC-02 · Rota, trafik, CPIE, e-posta/SMS adaptörleri ve birim maliyet · 20 Aralık 2026

Mevcut `@freightos/routing`, CPIE, `ServiceMeterEvent`, `LocalMail` ve `driver-portal` altyapısı yeniden kullanıldı. `here.ts` ve `ptv.ts` içindeki ISO-3 ülke kodu eşlemesi (`TUR`→`TR` vb.) ile bölüm bazlı trafik gecikmesi dağıtımı düzeltildi. Gömülü trafik verisini çifte sayım olmadan ve eksik veride `UNAVAILABLE` kalarak aktaran `EmbeddedRouteTrafficProvider`, üretimde fail-closed çalışan işlemsel e-posta (`Resend`/`Webhook`) ve SMS (`Netgsm`/`Twilio`) adaptörleri ile `PROVIDER_UNIT_COST_*` yapılandırması eklendi. Canlı dış sağlayıcı anahtarları ortamda bulunmadığından dış doğrulama `BLOCKED_EXTERNAL_PROVIDER` ve ticari kapılar **NO-GO** olarak bırakıldı. [RC-02 denetim ve sağlayıcı karşılaştırması](pilot-readiness/RC-02.md)

## RC-03 · Staging/üretim dağıtımı, kalıcı ClamAV daemon, yedekleme ve izleme · 20 Aralık 2026

`ClamAvDaemonScanner` (`zINSTREAM\0` TCP protokolü, fail-closed) eklendi ve `documents.ts`, `driver-portal.ts`, `pilot.ts` içine bağlandı. `infrastructure/deploy/` altında çok aşamalı `Dockerfile.api`/`Dockerfile.web`, `postgis:17-3.5` + kalıcı `clamav` + `caddy` TLS ters vekil + kaynak limitli `compose.production.yaml`, otomatik yedekleme/geri yükleme betikleri ve Prometheus uyarı kuralları hazırlandı. Yerel Docker daemon çalışmadığından canlı konteyner çalıştırma testi `BLOCKED_LOCAL_DOCKER_DAEMON` olarak kaydedildi; yayın kapısı **NO-GO** kaldı. [RC-03 dağıtım ve kurtarma hazırlığı](pilot-readiness/RC-03.md)

## RC-04 Faz 1 · Konsolidasyon · 20 Aralık 2026

`origin/codex/rc-03` (`c1fb7bc`) tabanında izole `codex/rc-04` dalı oluşturuldu. PR-01–07 ve RC-01–03 ataları ile `e911205` entegrasyon testi doğrulandı; `kaynaklar/RC-02.1/` satın alma paketi (PDF, Excel, kaynaklar ve kontrol listesi) ile `.env.production.example` (gizli bilgi içermeyen şablon) sürümlendi. Ticari ve yasal yayın kapıları **NO-GO** olarak korunmaktadır.

## MAP-01 · Gerçek Dünya 3D Harita ve Düzce–Sakarya Demo · 25 Aralık 2026

Self-hosted OSM → Planetiler → PMTiles (`duzce-sakarya-omt-a1a01197`, `z0–z15`, 12.028 tile, `18,99 MiB`, HTTP `206` Range), self-hosted Türkçe SIL OFL Noto Sans PBF glifler, loopback Valhalla 3.9.3 demo proxy (`/api/map-routing/demo`), birleşik `FreightOSMap` (2D/3D, 3D binalar, lazy-loaded Three.js 3D TIR oynatımı) ve `/map-demo` tamamlandı. `route-map.tsx` (eski SVG), `pilot-map.tsx` (eski `/turkey-roads.geojson`), `overview.tsx`, `fleet.tsx` ve `trips.tsx` birleşik altyapıya bağlandı. **MAP-01-FIX-02 (26 Aralık 2026):** `map-demo.spec.ts` 4 bağımsız teste bölündü (gövde ortası `test.skip` kaldırıldı), `overview.tsx` ve `trip-gps.tsx` yetkili `RouteSnapshot` geometrilerini haritaya aktarıyor (eksikte açık `UNAVAILABLE`), `OperationsDataMap` canlı olmayan durumlarda `info`/`warning` tonuna geçirildi, `map-security.ts` güvenilen proxy sınırı (`MAP_TRUST_PROXY`) ve `PROCESS_LOCAL` kapsamıyla sertleştirildi, `build_vector_tiles.py` kesin Planetiler digest'ine sabitlendi + disk ön kontrolü eklendi, PMTiles sürümlü URL `immutable` / `active.pmtiles` `must-revalidate` önbellekleme uygulandı. Birim **13/13**, `web lint` **0/0**, `pnpm build` **7/7**, `pnpm typecheck` **12/12**, yerel `map-demo.spec.ts` **4/4 (0 skipped)** **PASS**. **MAP-01-FIX-03 (26 Aralık 2026):** Bağımsız PMTiles/Valhalla hazır oluş kontrolü (`?probe=1`), bozuk/kopuk rota bacaklarını düz çizgiyle birleştirmeyi yasaklayan katı geometri doğrulaması (`validateContinuousLineCoords`, `splitValidLineSegments`, `joinContinuousLegs`) ve oynatma devre dışı bırakma, tam origin CSRF doğrulaması (`scheme` + `hostname` + `port`; `MAP_TRUST_PROXY=true` tek başına yeterli değildir uyarısı), strict `0 <= ageMs <= 90_000` GPS tazeliği ve sunucu `receivedAt`. Minimal hedefli testler: `test-map-playback.mjs` + `test-map-security.mjs` **15/15**, `api/unit.test.js` **6/6**, hedefli `eslint` **0/0**, `web typecheck` **PASS**. Canlı GPS ve arazi DEM bağlı değildir; üretim kapıları **NO-GO**. [Bağımsız Türkçe Denetim](MAP_01_INDEPENDENT_AUDIT_TR.md)

## RC-04 · Otonom yayın hazırlığı denetim paketi · 20 Aralık 2026

## LD-05/06 · Trafik, Hava Durumu ve Dinamik CPIE · 20 Aralık 2026

`national_toll_fuel_intelligence` (`3be2f75`) tabanında izole `traffic_weather_dynamic_cpie` dalında uygulandı. **Gişe/yakıt boşlukları:** 16 doğrulanmış Türkçe/OSM alias, 9 otopark/hastane hariç tutma ve bölgesel koridor bounding-box ile eşleşen gişe **`350 → 377`** (`382` PostGIS noktası, `bad=0`, `160 m` güvenli yarıçap); 81 il EPDK dönemsel zamanlayıcı ve aykırı değer doğrulaması eklendi. **Trafik & hava:** `202612200007_traffic_weather_dynamic_cpie` (**32/32** migration) ile **`IBB_OPEN_DATA`** (`LIVE`, TI `%47` An `%58` / Av `%42` + 48 × 5 dk geçmiş), **`KGM_ROAD_CLOSURES`** (`LIVE`, 52 aktif kapalı yol/çalışma) ve **`MET_NORWAY`** (CC BY 4.0, `LIVE`) bağlandı. **Dinamik CPIE:** `161,596800 × 87,10 = 14.075,08 TRY` (`displayLitres: 161.60`) yuvarlama denetimi doğrulandı; `FASTEST`/`CHEAPEST`/`MOST_PROFITABLE` motoru ve `PilotMap` aç/kapa katmanları eklendi. `typecheck` (12/12), `lint` (2/2), `web build` (55/55), birim testleri (**80/80**), PostGIS entegrasyon (`finance`/`matching`/`routing` **6/6**), Semgrep (**0 bulgu**) **PASS**; üretim kapıları **NO-GO**. [LD-05/06 Türkçe rapor](LD-05_06_TRAFFIC_WEATHER_DYNAMIC_CPIE_TR.md)

## LD-03/04 · Ulusal Geçiş Ücreti ve Canlı Yakıt Zekâsı · 20 Aralık 2026

`self_hosted_valhalla_turkey` (`3e2d0b1`) tabanında izole `national_toll_fuel_intelligence` dalında uygulandı. Resmî **20/20 2026 KGM ve YİD/BOT PDF** tam giriş-çıkış matrisi (**12.396 benzersiz satır**, `mono_warnings=0`, `KDV dahil`, 3 tarife sürümü, yön bazlı ve köprü tekilleştirmeli `STANDALONE`/`INCLUDED`/`EXTRA`) ayrıştırıldı; `turkey-latest.osm.pbf` üzerinden **5 köprü (10 OSM way)**, **350 eşleşen gişe (`139` benzersiz ad)** ve **`825,27 km` eksik OSM `toll=*` etiketi** tespit edilerek `tolls.sqlite` (`ld03`) ve PostGIS `TollAssetLocation`/`TollOsmGapFinding` tablolarına (`202612200006_national_toll_fuel_intelligence`, `31/31` migration) aktarıldı. `EPDK_FUEL_PETROL` düz JSON dizisi ve **2016 arşiv satırı** hatası düzeltildi (**316** arşiv satırı reddedildi, **186** güncel Ankara 2026 motorin/benzin kaydı alındı), `EPDK_FUEL_LPG` (`47,558750 TRY/L`) ve `TCMB_FX` (`2026/239`, çift yönlü `EUR↔TRY`) `getReferenceBundle()` ve `routing.ts` içine manuel öncelikli olarak bağlandı. `PilotMap` tüm Türkiye GeoJSON (`1,1 MB`, `7.053` segment, ODbL) + köprü/gişe katmanına yükseltildi. `typecheck` (12/12), `lint` (2/2), `web build` (55/55), Semgrep (0 bulgu), sıfır kesintili Valhalla rollback ve canlı koridor/PostGIS doğrulaması **PASS**; üretim kapıları **NO-GO**. [LD-03/04 Türkçe rapor](LD-03_04_NATIONAL_TOLL_FUEL_TR.md)

## LD-02 · Self-Hosted Valhalla Kamyon Yönlendirme Motoru · 20 Aralık 2026

`freightos_live_data_foundation` (`06258bc`) tabanında izole `self_hosted_valhalla_turkey` dalında uygulandı. Mevcut `infrastructure/marmara/` prototipi korunarak sürümlemeli, sağlık kontrollü ve sıfır kesintili `rollback` destekli `infrastructure/valhalla/` Docker yığını (`pyvalhalla==3.9.3`, `osmium==4.4.0`, kök olmayan `uid 10001`, loopback-only) oluşturuldu. Doğrulanmış Geofabrik `turkey-latest.osm.pbf` (`627 MiB`, MD5 `a1a0119710114b7ca5b20ec9da4b2c0d`) verisinden hem **Marmara** (`260` tile, `305,2 MiB`, `290 MiB` RAM) hem **Tüm Türkiye** (`1.816` tile, `1,07 GiB`, `650,4 MiB` RAM, katı `2 GiB` derleme sınırı) tile setleri derlendi ve canlı `127.0.0.1:18077` üzerinde doğrulandı (`p50=64,70 ms`, `p95=80,34 ms`, 20 eşzamanlı istekte `0` hata). `CustomRoutingAdapter`, `fetchValhallaReleaseSnapshot`, `TruckRoutingEngine` + `CPIE` + `TollEngine` entegrasyonu ve sıfır kesintili rollback **PASS**; bilinmeyen geçiş ücretleri asla sıfır sayılmaz (`unknownTollKm` korundu). ODbL hukuki onayı, tam KGM/YİD tarife matrisi ve canlı trafik eksik olduğu için üretim kapıları **NO-GO**. [LD-02 Türkçe rapor](LD-02_SELF_HOSTED_VALHALLA_TR.md)

## LD-01 · Canlı Veri Temeli (Live Data Foundation) · 20 Aralık 2026

`codex/rc-04` tabanında izole `freightos_live_data_foundation` dalında uygulandı. Mevcut `@freightos/routing` (`OpenMeteoWeatherAdapter` gerçek HTTP + sıkı ticari lisans kapısı), `ServiceMeterEvent` maliyet altyapısı ve yönetici paneli (`operations-readiness.ts` + `unit-economics-panel.tsx`) genişletildi; additive Prisma şeması (`202612200005_live_data_foundation`) ve `apps/api/src/live-data/` zamanlanmış/advisory-lock veri alım modülü eklendi. İzole PostgreSQL 17 + PostGIS 3.5 kümesinde gerçek kaynaklardan **108** kayıt doğrulandı (`TCMB_FX=22 LIVE`, `EPDK_FUEL_LPG=8 LIVE`, `KGM_TOLLS=48 LIVE`, `GEOFABRIK_OSM=1 FRESH`, `VALHALLA_ROUTING=1 PARTIAL`, `OPEN_METEO=28 DEMO_ONLY`). `EPDK_FUEL_PETROL` HTTP 429 hız sınırı nedeniyle `DEGRADED` olarak kaydedildi; ticari üretim kapıları (`LIVE_DATA_PRODUCTION_GATE=false`) ve hukuki onaylar **kapalı (NO-GO)** bırakıldı. [LD-01 Türkçe rapor](LD-01_LIVE_DATA_FOUNDATION_TR.md)

`codex/rc-04` dalında Faz 1–8 tamamlandı: `egress` ağ ayrımı ve `migrate` servisi (`compose.production.yaml`), `Dockerfile.api` OpenSSL, `backup-postgres.sh` Prometheus metriği ve PostGIS/belge geri yükleme doğrulaması, `SmsProvider` gerçek adaptör bağlantısı (`202612200004_sms_dispatch_sent_status`), `resolveConfiguredUnitCost` iş akışı bağlantıları, self-hosted Valhalla değerlendirmesi, TCMB/ECB **18.12.2026** resmî kurlarıyla güncellenmiş formül tabanlı finansal model (`kaynaklar/RC-04/`), Semgrep (0 bulgu) ve eşzamanlılık/yük testleri, mevcut admin panelinde gizli bilgisiz operasyon/yayın kapısı görünürlüğü (`operations-readiness.ts`) ve Türkçe satış/pilot rehberi hazırlandı. `pnpm lint`, `pnpm typecheck`, `pnpm build` ve `pnpm test` (3/3 + 123/123) **PASS**. Docker Linux motoru, canlı sağlayıcı anahtarları ve hukuki onaylar açık olduğundan yayın kararı **NO-GO**. [RC-04 denetim paketi](pilot-readiness/RC-04.md)

## 2026-12-21 · [SEC-02](security/SEC02.md)

Stacked identity hardening adds enrolled-factor login, session rotation, database throttling and atomic driver exchanges. Independent review pending. Production remains NO-GO. See the [open findings](security/FINDINGS.md).

## 2026-12-22 · [SEC-02-FIX](security/SEC02_FIX.md)

PR #57 adds offline password screening, verified authenticator replacement, strict TOTP timing, explicit session activity and sensitive-role step-up. Independent acceptance pending. Production remains NO-GO.

## 2026-12-26 · [SEC-02-FIX-2](security/SEC02_FIX_2.md)

PR #57 addresses shared account throttling, personal MFA after membership removal and Unicode password bounds. Production remains NO-GO.

## 2026-12-26 · [SEC-02-FIX-3](security/SEC02_FIX_3.md)

PostGIS now requires fresh Alpine storage or logical restore. Valhalla retains Python 3.12 and the 3.9.3 engine.

## 2026-12-26 · [SEC-03](security/SEC03.md)

Organization access uses an immutable membership context. Background export checks the requesting membership and route calculations use a tenant-bound memory cache.

## 2026-12-26 · [SEC-04](security/SEC04.md)

Private browser pages use per-response script nonces. Requests have bounded structural validation. Export failures use public status codes.

## 2026-12-26 · [SEC-05](security/SEC05.md)

Finance imports require a completed trip, explicit supported currency and a fresh preview. Revenue needs a document reference and collection status. Unmapped categories require operator reconciliation.

## 2026-12-26 · [SEC-06](security/SEC06.md)

Private document release requires a clean scan. Imports require configured scanning. Demo OCR uses preset synthetic fields only.

## 2026-12-27 · [SEC-07](security/SEC07.md)

Pilot publication and bids require verified businesses. Sensitive profile changes invalidate verification and open a human review. Ratings and payment-detail changes remain unavailable.

## 2026-12-27 · [SEC-08](security/SEC08.md)

Assigned pilot drivers can share short-lived samples. Customer tracking uses a fragment and body lookup. Webhook delivery needs a dedicated signing key. No external telemetry or AI integration was enabled.

## 2026-12-27 · [SEC-09](security/SEC09.md)

Separated database roles and container networks. Local synthetic database and private document recovery verified. Remote backup operations remain blocked.

## 2026-12-27 · [SEC-10](security/SEC10.md)

Redacted alerts and restricted audit grants passed synthetic delivery and recovery tests. External on-call delivery remains blocked. Production remains NO-GO.

## 2026-12-27 · [SEC-11](security/FINAL_SECURITY_AUDIT.md)

Independent candidate review returned security NO-GO. Synthetic contracts passed. Expanded Semgrep failed and 55 image matches remain open. Production remains NO-GO.


## [ADMIN-01](ADMIN-01.md) · 2026-12-24

Partial · audited MFA access, province flows, cohort metrics, cost snapshots and CSV/XLSX. Precise GPS and platform financial KPIs unavailable.


## [ADMIN-01-FIX](ADMIN-01-FIX-REPORT.md) · 2026-12-25

Kısmi · Değişmez yaşam döngüsü olayları, artımlı toplulaştırma, 128 alt kategorili Türkçe ürün taksonomisi, sürümlü sözlük geçmişi, `k >= 5` + fark korumalı platform geneli özet (`PLATFORM_ANALYTICS_ADMIN_USER_IDS`), rızalı GPS okuma (`UNAVAILABLE` korumalı), ayrıştırılmış `EXTERNAL_BENCHMARK` adaptörleri ve `İlan / Ton` yönlü harita eklendi. Çok bacaklı kısmi rezervasyon şeması, canlı ticari GPS, PTV/HERE ve tam kurumsal SaaS MRR/ARR kapalıdır.


## [ADMIN-02](ADMIN-02-REPORT.md) · 2026-12-25

Kısmi · `A02-01..05` P0 kapatmaları tamamlandı; paylaşılan alan olayları, kurumsal çift taraflı muhasebe defteri (kiracı GMV'den ayrı), SaaS birim ekonomi motoru, maliyet dağıtımı (`MEASURED/ALLOCATED/UNKNOWN`), araç/treyler/elleçleme taksonomisi ve veri kalitesi API'leri eklendi. Canlı abonelik tahsilatı ve `LIVE_DATA_PRODUCTION_GATE` kapalıdır.


## [ADMIN-03](ADMIN-03-REPORT.md) · 2026-12-25

Kısmi · `A03-01..09` kapatmaları, ayrı yetkili yönetim API'leri, izole finansal senaryo simülatörü, kural tabanlı öneriler, karar günlüğü, özellik istekleri, iç rapor tanımları (`internalOnly: true`) ve `START_ADMIN.cmd` (`localhost:3009`) tamamlandı. Canlı abonelik tahsilatı, harici e-posta gönderimi ve `LIVE_DATA_PRODUCTION_GATE` kapalıdır.


## [ADMIN-04](ADMIN-04-REPORT.md) · 2026-12-25

Kısmi · `A04-01..07` kapatmaları, MapLibre GL v5 yerel OSM/ODbL + KGM 2026 harita terminali (`3D`, opaklık, yer imleri, çift ekran sync), coğrafi OD/segment/kalibrasyon/sinyal API'leri ve 1.000 ilan çok kiracılı benchmark (`P50 = 0,63 ms`) tamamlandı. Canlı GPS, ticari trafik/hava ve `LIVE_DATA_PRODUCTION_GATE` kapalıdır.


## [ADMIN-05](ADMIN-05-REPORT.md) · 2026-12-25

Bağımsız denetim tamamlandı. `A05-01..06`, `A05-09` ve `A05-10` kapatıldı; `A05-07/08` kısmi bırakıldı. Karar: **Yerel Admin = Koşullu GO**, **Üretim/Pilot = NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`).


## [ADMIN-07](ADMIN-07-REPORT.md) · 2026-12-26

Tamamlandı (Yerel/PR #73 inceleme **GO**, Üretim/Pilot **NO-GO**) · `founder-analytics-v2` API (`environment`, `NO_DATA`, tam üyelik/segment mutabakatı, `yoy`, `profitability.waterfall`, `bySource`, `byCustomer`, `bySupplier`, `paidVsUnpaid`, `otherCurrenciesBreakdown`, kohort tutunma ve `historyAvailableFrom` sınırlı churn), 21st.dev `33507` uyarlı 7 sekmeli `/admin/analytics` (sabit polariteli KPI + sparkline + `sr-only` veri tabloları + güvenli CSV export), 6 doğrulanmış ekran görüntüsü ve genişletilmiş güvenlik/finans testleri (`43/43` migration).


## [ADMIN-08](ADMIN-08-REPORT.md) · 2026-12-26

Tamamlandı (Final PR incelemesi **GO**, Üretim/Pilot **NO-GO**) · Tek birleşik `/admin` konsolu (10 gerçek modül, erişilebilir mobil çekmece, lazy-loaded 7 sekmeli Founder Analytics, `/admin/analytics` derin bağlantı yönlendirmesi), `qtd`, `marginReconciliation` (`44.23%` tahakkuk vs `35.56%` MRR), `financialReconciliation` (`Prisma.Decimal`), 4 viewport (`1920×1080`, `1440×900`, `768×1024`, `390×844`) görsel denetimi ve `codex/admin-final-console` konsolidasyonu (**43/43** migration).

## [Finance Intelligence Center](FINANCE_CENTER_FINAL_ACCEPTANCE.md) · 2026-12-26

Tamamlandı (Yerel fonksiyonel `%100.0`, toplam kapsam `%94.4`, Üretim/Pilot **NO-GO**) · PR #77 (`origin/main` `9d56a07` ile birleşik, **48/48** migration). Final Integrity Fix (`8f4b81c` sonrası): tam API/UI `CREDIT_NOTE`/`REPLACEMENT_INVOICE` yaşam döngüsü (`originalInvoiceId`, `isCreditNote`, `bookingId`, `carrierOrgId`); birleşik borç/alacak muhasebesi (`computeCorrectedInvoiceBalance`: `1.200 − 200 = 1.000`, `450` ödeme sonrası `550`); belge/fatura iptalinde atomik `ValueLedgerEvent` tersleme + `monthlyRoi` canlı kanıt yeniden doğrulama + çapraz kaynak çakışma engeli; `exportReport` = `overview` uygunluk eşitliği (`eligibilityStatus`); özel çalışma alanı finansal belge doğrulama UI + gönderici satır içi fatura bağlama + tam TR/EN/DE. `unzipper@0.12.5` + `uuid@11.1.1` (**0 bilinen üretim açığı**).

## 2026-12-27 · [SEC-09.5](security/SEC095.md)

Combined main 6ae3079 with PR #84. Preserved financial and admin features. Caddy and owner prerequisites remain open. Production remains NO-GO.
