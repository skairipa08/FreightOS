# FREIGHTOS · SPRINT 09.5 TESLİM RAPORU

## Time-Aware Routing, Environmental Intelligence & Dynamic Cost Estimation

---

## 1. Başlangıç ve Final Branch / Commit Bilgisi

- **Başlangıç dalı ve commit'i:** `sprint/09-truck-routing-toll-engine` · `c3de35c` (`c3de35c94556797d7fa292658a1e12672fa5ff8f`)
- **Çalışma dalı:** `sprint/09.5-time-env-dynamic-routing`
- **Çalışma alanı:** `C:/Users/Administrator/.gemini/antigravity/worktrees/FreightOS/truck_aware_routing_engine`
- **Ajan ve model:** Antigravity · Gemini 4 Neon (`High`) — tek ajan yürütme; harici veya Carbon modeli kullanılmadı.
- **Checkpoint ve final commit zinciri:**
  1. `df1f7d1` — `feat(routing): Sprint 09 audit fixes and time/env/driver domain engines` (Faz 0 + Faz 1 çekirdek + Faz 2 domain motorları)
  2. `728bd2e` — `feat(api): Sprint 09.5 migration, atomic quota, immutable toll override and VIEWER hardening` (Faz 3 DB migration + API)
  3. `3f9ce73` — `feat(web): Sprint 09.5 map layers, driver/env controls and return-load profit clarity` (Faz 4 harita & arayüz)
  4. `c6cf09a` — `test(routing): verify Sprint 09.5 unit, integration, migration and E2E suites` (Faz 5 hedefli testler + tam regresyon + ekran görüntüleri)
  5. Dokümantasyon kapanış commit'i — bu raporu, `docs/SPRINT_09_5_PROGRESS.md` tamamlanmasını ve kalıcı proje dokümanlarının güncellemesini içerir (`git rev-parse HEAD` üzerinden doğrulanabilir).

---

## 2. Doğrulanan Sprint 09 Denetim Konuları (1.1 – 1.10) ve Düzeltmeler

| # | Doğrulanan Konu | Bulgular ve Uygulanan Düzeltme | Dosyalar |
|---|---|---|---|
| **1.1** | Romanya & Hollanda toll rejimleri | Resmî kaynaklara göre (`https://portal.etoll.ro/en/informa%C8%9Bii-generale-tollro`) Romanya'da `>3.5t` ağır vasıta **TollRo** (`>= 2026-10-01` -> `DISTANCE_TOLL`, öncesi Rovinieta `VIGNETTE`); Hollanda'da `>= 2026-07-01` **Trucktoll** (`DISTANCE_TOLL`, öncesi Eurovignette) olarak modellendi (`resolveCountryTollRegime`). | `packages/routing/src/capabilities.ts`, `packages/contracts/src/routing.ts`, `packages/routing/src/adapters/fixture.ts` |
| **1.2** | `PROVIDER_DOCUMENTED` vs `LIVE_VERIFIED` | Tüm ülke kapsam kayıtlarında dokümante yetenek statüsü (`PROVIDER_DOCUMENTED` / `TRANSITION_REGIME`) ile canlı doğrulama bayrağı (`liveVerified: false`) ayrıştırıldı. | `packages/routing/src/capabilities.ts`, `packages/contracts/src/routing.ts` |
| **1.3** | Sağlayıcı fatura birimi muhasebesi | `routingBillingOperationSchema` (`GEOCODE`, `ROUTE_LEG`, `TRAFFIC`, `WEATHER_BATCH`, `RETRY`, `FALLBACK`), `routingBillingBreakdownSchema` ve `ProviderExecutor` içinde `BillingHook` eklendi; API kota kaydı operasyon birimiyle işlenir. | `packages/contracts/src/routing.ts`, `packages/routing/src/resilience.ts`, `packages/routing/src/engine.ts` |
| **1.4** | Cache zaman dilimi ve tarife sınırları | `buildRouteCacheKey` içine 15 dakikalık UTC kovası, kalkış yerel tarihi, `tariffRegimeKey`, `driverContextHash`, `environmentalContextHash`, `includeTraffic`, `includeWeather` ve `quoteAsOfUtc` eklendi; gece yarısı tarife geçişinde TTL'yi kısaltan `computeEffectiveCacheTtlSeconds` uygulandı. | `packages/routing/src/policy.ts`, `packages/routing/src/engine.ts`, `apps/api/src/routing.ts` |
| **1.5** | Singleflight kapsamı & atomik kota | Bellek içi `ProviderExecutor` tek-uçuş mekanizması açıkça `PROCESS_LOCAL_SINGLEFLIGHT` olarak etiketlendi; çok sunuculu ortamda sahte dağıtık garanti iddiası kaldırıldı. PostgreSQL tarafında `reserveTenantQuotaAtomic` ile `pg_advisory_xact_lock` atomik kota rezervasyonu eklendi. | `packages/routing/src/resilience.ts`, `apps/api/src/routing.ts` |
| **1.6** | `VIEWER` dolaylı finans sızıntısı | `redactResponseForViewer` alternatifleri yalnızca operasyonel (`totalDrivingMinutes`, `totalDistanceKm`) sıralar; `LOWEST_ECONOMIC_COST` seçimini kapatıp `selectedAlternativeId` ve `isRecommended` alanlarını yeniden üretir ve tüm parasal toll/yakıt/senaryo/CPIE alanlarını temizler. | `apps/api/src/routing.ts` |
| **1.7** | Üretimde `FIXTURE` fail-closed | `apps/api/src/config.ts` açılışta `NODE_ENV=production` iken `ROUTING_ALLOW_FIXTURE=true`, `ROUTING_PRIMARY_PROVIDER=FIXTURE`, `ROUTING_FALLBACK_PROVIDER=FIXTURE` veya `WEATHER_ALLOW_FIXTURE=true` ayarlarını hata fırlatarak engeller. | `apps/api/src/config.ts` |
| **1.8** | Değişmez toll override + CPIE | `overrideTollEvent` özgün `RouteSnapshot`, `TollChargeEvent` ve `RouteEconomicEstimate` satırlarına hiç dokunmaz; yeni çocuk revizyon (`parentSnapshotId`, `revisionNumber`, `revisionReason: 'MANUAL_TOLL_OVERRIDE'`) ve güncel CPIE `evaluateAlternativeEconomics` kaydı oluşturur. | `apps/api/prisma/schema.prisma`, `apps/api/src/routing.ts` |
| **1.9** | Benchmark metrik payda & kapsamı | `scripts/benchmark-routing.cjs` içinde `budgetSkippedCount` ile `providerFailedCount` ayrıldı, oran paydaları (`metricDefinitions`) ve `endToEndRouteMs` / `isolatedTollRecalcMs` / `isolatedCpieRecalcMs` tanımlandı. (`10k/50k` koşulmadı — `DEFERRED_LOCAL_BENCHMARK`.) | `scripts/benchmark-routing.cjs` |
| **1.10** | Dönüş yükü kâr etiketleri | Dönüş yükü B kartında toplam sefer kârı (`comparison.totalTripProfitWithReturn`) ile dönüş yükü ek katkı kârı (`comparison.returnContributionProfit`) birbirinden ayrı etiket ve açıklamayla gösterildi. | `apps/web/src/features/private-workspace/routing-workspace.tsx`, `routing-copy.ts` |

---

## 3. Yeni Algoritmalar ve Mimari Değişiklikler

### 3.1 Segment Bazlı Zaman Çizelgesi (`packages/routing/src/timeline.ts`)
- Yol segmentleri gerçek karayolu mesafesi, IANA saat dilimi (`formatLocalIsoInTimeZone` — DST ve gece yarısı geçişleri dahil), yol sınıfı, ön yön açısı (`computeForwardBearingDeg` — yalnızca rüzgâr vektörü içindir, asla operasyonel mesafe/hava yönü tahmini için değil), yük ağırlığı, toplam kütle ve giriş/çıkış UTC/yerel zamanlarıyla takip edilir.
- Sürüş, bekleme, yükleme, boşaltma, çalışma, mola, günlük/haftalık dinlenme, feribot ve **takvimsel toplam yolculuk süresi** (`sumSegmentBreakdowns`) ayrı alanlarda tutulur.

### 3.2 Trafik ve Hava/Rüzgâr Zekâsı (`traffic.ts` & `weather.ts`)
- **Trafik (`TrafficProvider`, `UnconfiguredTrafficProvider`, `FixtureTrafficProvider`):** Sağlayıcı ETA'sına zaten gömülü trafik gecikmesinin çift sayılmasını önleyen `trafficDelayIncludedInEta` bayrağı ve kalkıştan `>6 saat` sonraki zamanlar için güncel canlı olayların uygulanmasını engelleyen koruma uygulandı. Eksik veri `PARTIAL` / `UNAVAILABLE` döner.
- **Hava ve rüzgâr (`WeatherProvider`, `OpenMeteoWeatherAdapter`, `FixtureWeatherAdapter`):**
  - Her segment için ayrı ücretli çağrı yapılmaz; `buildAdaptiveWeatherSamplePoints` ~40 km / ~45 dk aralığında ve ülke sınırı, keskin eğim (`>2%`), yük değişimi ve sert dönüşlerde ek örnekleme üretir.
  - Hava verisi **kalkış saatine değil ilgili segmentin tahmini varış zamanına (`etaMidUtc`)** göre eşleştirilir ve 384 saat (16 gün) ufku dışında sahte tahmin üretilmez (`UNAVAILABLE`).
  - `quoteAsOfUtc` geçmiş sefer simülasyonlarında gelecek tahminlerin teklif tarihinde biliniyormuş gibi sızmasını engeller.
  - Karşı/yan rüzgâr bileşenleri gerçek vektör izdüşümüyle (`windSpeed * cos(bearing - windFromDeg)`) hesaplanır (`computeHeadwindAndCrosswind`).

### 3.3 Çevresel Yakıt Farkı (`packages/routing/src/environment-fuel.ts`)
- `@freightos/cpie` tonaj bazlı yakıt eğrileri tek finansal doğruluk kaynağı olarak korundu; her bacak yalnızca kendi taşınan yük ağırlığıyla değerlendirilir.
- Eğim, karşı/arka rüzgâr, düşük sıcaklık, yağış, dur-kalk trafik, rölanti ve frigorifik soğutma etkileri `UNVERIFIED_ENGINEERING_ESTIMATE` / `LOW` güven etiketiyle ayrı delta olarak üretilir; `curve.includesIdle` / `includesAuxiliary` bayrakları çift sayımı önler.

### 3.4 Deterministik Sürücü Süreleri ve Bekleme Olayları (`driver-hours.ts` & `wait-events.ts`)
- **EU 561/2006 & Mobility Package I / AETR (`EU_561_2006_MP2020_SOLO`, `_MULTI`, `AETR_UNECE_*`):** 4.5 saat sürüş / 45 dk (veya 15+30 dk) mola, 9 saat / haftada en fazla 2 kez 10 saat günlük sürüş, 56 saat haftalık ve 90 saat iki haftalık sürüş limitleri, 11 saat / haftada 3 kez 9 saat günlük dinlenme, 45 saat / 24 saat (144 saat kuralı) haftalık dinlenme ve çoklu sürücü 9/30 saat kuralı deterministik olarak rota zaman çizelgesine işlenir.
- `historyKnown === false` durumunda geçmiş çalışma sıfır varsayılmaz ve asla `COMPLIANT_VERIFIED` üretilmez (`SCENARIO_ESTIMATE_ONLY`).
- **Beklemeler (`wait-events.ts`):** Sınır, gümrük, yükleme, boşaltma, liman, feribot, terminal ve operasyonel bekleme olayları `USER_PROVIDED` veya `UNAVAILABLE` kaynaklıdır; doğrulanmamış sınır geçişine sabit bekleme süresi uydurulmaz ve bekleme süreleri yasal dinlenme yerine sayılmaz. CPIE tarafında da zorunlu dinlenme süreleri bekleme saatiyle çift sayılmaz (`cpie-bridge.ts`).

### 3.5 Zaman Bağımlı Toll ve Sınırlı Yeniden Hesaplama Döngüsü (`toll-engine.ts` & `engine.ts`)
- `evaluateTimeDependentTolls` geçiş olaylarını segment ETA'sına göre saat dilimine çevirir; Avusturya gece tarifesi (22:00–05:00 yerel), RO/NL rejim geçiş tarihleri ve vinyet bitiş sınırlarını zaman duyarlı olarak yeniden değerlendirir.
- `TruckRoutingEngine` içindeki birleşik döngü varsayılan `maxIterations = 3` (üst sınır 5) ile ETA değişimi `<10 dk` altına inene kadar trafik/sürücü/hava/toll/CPIE yeniden değerlendirmesini yapar; sınır aşılırsa `convergenceStatus` belirsizliği raporlar.
- `statusMatrix` her rotada rota doğruluğu, ekonomik kapsam, trafik kapsamı, hava kapsamı ve sürücü hukuki uygunluğunu birbirinden bağımsız raporlar; duyarlılık senaryoları (`BASE`, `OPTIMISTIC`, `PESSIMISTIC`) yalnızca `SENSITIVITY_SCENARIO_NO_CALIBRATED_PROBABILITY` taşır (kalibrasyon olmadan P10/P50/P90 veya olasılık yüzdesi üretilmez).

### 3.6 Veritabanı ve UI Genişletmeleri
- **Migration `202612130001_time_aware_environmental_routing`:** `RouteSnapshot` (sürücü/zaman/ekonomik/duyarlılık alanları + `parentSnapshotId` / `revisionNumber` öz-ilişkisi), `RouteSegment` (zaman çizelgesi, saat dilimi, bekleme, hava örnek noktası alanları) ve `RoutingProviderUsage` (faturalandırma birimi breakdown) eklendi.
- **UI (`route-map.tsx` & `routing-workspace.tsx`):** Mevcut haritada trafik, hava, riskli segment, mola/dinlenme, sınır geçişi ve segment ETA katmanları eklendi (veri yoksa sahte nokta çizilmez); zaman/sürücü/bekleme denetimleri, 5 rozetli kapsam matrisi, kalem kalem gider ve Base/Optimistic/Pessimistic kartları TR/EN/DE tam yerelleştirme ile sunuldu.

---

## 4. Kullanılan ve Kullanılamayan Veri Kaynakları

| Alan | Geliştirme / Test Kaynağı | Canlı / Üretim Durumu |
|---|---|---|
| Kamyon rotası & toll (`HERE`, `PTV_LOGISTICS`, `CUSTOM`) | `FixtureRoutingAdapter` (`FIXTURE` etiketli sentetik veri) | **`BLOCKED_EXTERNAL_PROVIDER`** — canlı API anahtarları (`HERE_API_KEY`, `PTV_API_KEY`, `CUSTOM_ROUTING_BASE_URL`) yetkili değil/tanımlı değil. |
| Trafik profilleri & olaylar (`TrafficProvider`) | `FixtureTrafficProvider` / `UnconfiguredTrafficProvider` | **`BLOCKED_EXTERNAL_PROVIDER`** — canlı trafik/kapama akışı anahtarsız çalıştırılmaz. |
| Hava durumu & rüzgâr (`WeatherProvider`) | `FixtureWeatherAdapter` + `OpenMeteoWeatherAdapter` kod iskeleti | **`BLOCKED_EXTERNAL_PROVIDER`** — ticari lisans onayı (`WEATHER_OPEN_METEO_COMMERCIAL_CONFIRMED=true`) olmadan yetkisiz canlı HTTP çağrısı yapılmaz. |
| Sürücü geçmişi & sınır kuyrukları | Kullanıcı girişi (`USER_PROVIDED`) veya bilinmiyor (`historyKnown: false`) | Fiziksel takograf, canlı GPS ve sınır kapısı gerçek zamanlı kuyruk akışı Sprint 09.5 kapsamı dışındadır. |
| Yakıt çevre katsayıları | Sürüm etiketli mühendislik katsayıları (`LOW` / `UNVERIFIED_ENGINEERING_ESTIMATE`) | Gerçek filo telemetrisi / gerçekleşen sefer kalibrasyonu olmadan üretim fiyatlandırması olarak kabul edilmez. |

---

## 5. Doğrulama ve Test Sonuçları (Commit `c6cf09a` Üzerinde Çalıştırıldı)

| Kontrol | Kapsam | Gözlenen Sonuç |
|---|---|---|
| `pnpm build` | 6 çalışma alanı paketi (`contracts`, `cpie`, `routing`, `matching`, `api`, `web` 41 rota) | **Geçti (6/6 paket, çıkış 0)** |
| `pnpm typecheck` | 10 Turborepo görevi | **Geçti (10/10 görev, 0 hata)** |
| `pnpm lint` | `apps/api` ve `apps/web` ESLint | **Geçti (0 hata)** |
| `pnpm test` | Birim testleri (Sprint 09 52 + Sprint 09.5 `routing.time-env.unit.test.ts` 10 yeni test bloğu) | **Geçti (62/62 test, 0 başarısız; 870.8ms)** |
| `pnpm test:migration` | Docker PostgreSQL (`5434`) temiz şema + artırımlı 13 migration | **Geçti (13 migration uygulandı)** |
| `pnpm test:integration` | PostgreSQL entegrasyon testleri (`routing.integration.test.ts` atomik kota, değişmez override, `VIEWER` redaksiyonu dahil) | **Geçti (8/8 suite)** |
| `pnpm test:e2e` | Web Playwright E2E (TR/EN/DE, harita katmanları, dönüş kâr etiketi, WCAG21AA Axe 0 ihlal, 390px mobil taşma <= 1px) | **Geçti (18/18 spec)** |
| `pnpm test:e2e:backend` | Canlı Fastify/Nest API (`127.0.0.1:3011`) + PostgreSQL (`5434`) üzerinde tam uçtan uca tarayıcı testleri | **Geçti (6/6 spec, 37.8s)** *(sonrasında `web` varsayılan proxy yapılandırmasıyla yeniden build edildi)* |

---

## 6. Uygulama Ekran Görüntüleri

Playwright E2E çalıştırması sırasında üretilen ve [01-route-map-layers-alternatives.png](file:///C:/Users/Administrator/.gemini/antigravity/worktrees/FreightOS/truck_aware_routing_engine/docs/screenshots/sprint-09.5/01-route-map-layers-alternatives.png) ile [03-return-compare-labels.png](file:///C:/Users/Administrator/.gemini/antigravity/worktrees/FreightOS/truck_aware_routing_engine/docs/screenshots/sprint-09.5/03-return-compare-labels.png) dâhil görsel incelemeden geçirilen Sprint 09.5 çıktıları:

- [Harita katmanları ve rota alternatifleri](file:///C:/Users/Administrator/.gemini/antigravity/worktrees/FreightOS/truck_aware_routing_engine/docs/screenshots/sprint-09.5/01-route-map-layers-alternatives.png)
- [Belirsiz geocoding seçimi](file:///C:/Users/Administrator/.gemini/antigravity/worktrees/FreightOS/truck_aware_routing_engine/docs/screenshots/sprint-09.5/02-ambiguous-geocode.png)
- [CPIE ve duyarlılık senaryoları dökümü](file:///C:/Users/Administrator/.gemini/antigravity/worktrees/FreightOS/truck_aware_routing_engine/docs/screenshots/sprint-09.5/02-cpie-scenarios-breakdown.png)
- [Dönüş yükü toplam vs ek katkı kâr etiketleri](file:///C:/Users/Administrator/.gemini/antigravity/worktrees/FreightOS/truck_aware_routing_engine/docs/screenshots/sprint-09.5/03-return-compare-labels.png)
- [Ülke ve kapsam matrisi](file:///C:/Users/Administrator/.gemini/antigravity/worktrees/FreightOS/truck_aware_routing_engine/docs/screenshots/sprint-09.5/05-coverage-matrix.png)
- [390px mobil görünüm](file:///C:/Users/Administrator/.gemini/antigravity/worktrees/FreightOS/truck_aware_routing_engine/docs/screenshots/sprint-09.5/06-mobile-390.png)
- [Açık tema görünümü](file:///C:/Users/Administrator/.gemini/antigravity/worktrees/FreightOS/truck_aware_routing_engine/docs/screenshots/sprint-09.5/07-light-theme.png)

---

## 7. API Çağrı ve Kaynak Maliyeti Optimizasyonları

- **Adaptif örnekleme (`buildAdaptiveWeatherSamplePoints`):** 2.500 km'lik güzergâhta her mikro yol segmenti için ayrı hava çağrısı yerine ~40 km / ~45 dk aralığında ve kritik geçiş noktalarında (sınır, yük değişimi, keskin eğim/dönüş) batch örnekleme uygulanır.
- **Sınır duyarlı önbellek & TTL:** 15 dakikalık UTC kovası ve yerel gece yarısı tarife sınırı kısıtı sayesinde güncel ücretli geçişler bozulmadan gereksiz aynı rota tekrarları önlenir.
- **Sınırlı yeniden hesaplama (`maxIterations = 3`):** `<10 dk` ETA yakınsama eşiğiyle yalnızca zaman veya tarife bandı gerçekten değiştiğinde yeniden değerlendirme yapılır; kontrolsüz API döngüsü önlenir.
- **Sıfır yeni ağır altyapı bağımlılığı:** Redis, harici kuyruk veya PostGIS eklentisi eklenmeden PostgreSQL `pg_advisory_xact_lock` atomik kota rezervasyonu ve Node standart kütüphanesi kullanıldı.
- **Kaynak verimliliği politikası:** Geliştirme boyunca yalnızca değiştirilen katmanların hedefli testleri çalıştırıldı; zorunlu tam kabul paketi tek seferde koşuldu.

---

## 8. Ertelenen ve Kapsam Dışı Tutulan İşler

- **`DEFERRED_LOCAL_BENCHMARK`:** `10k/50k` ilanlık ölçek, yüksek eşzamanlılık ve uzun stres benchmark'ları kalıcı politika gereği çalıştırılmadı; mevcut scriptler (`scripts/benchmark-routing.cjs`, `scripts/benchmark-matching.cjs`) yerel bağımsız doğrulama için korundu.
- **Sprint 09.5 Bölüm 15 kapsam dışı işleri:** Canlı GPS akışı, fiziksel takograf entegrasyonu, sürekli araç takibi, off-route yeniden rotalama, PostGIS geofence, akıllı park rezervasyonu, yakıt ikmal optimizasyonu, çok araçlı VRP, makine öğrenmesi modeli eğitimi, Redis/mikroservis eklenmesi ve Signature Design dönüşümü (Sprint 10.5) uygulanmadı; mimari sınırları açık bırakıldı.

---

## 9. Üretim Kullanımını Engelleyen Dış Bağımlılıklar ve Sonraki Sprint Önerileri

- **Üretim engelleri:**
  1. Ticari rota ve toll sağlayıcı sözleşmeleri / anahtarları (`HERE_API_KEY`, `PTV_API_KEY` veya `CUSTOM_ROUTING_BASE_URL`).
  2. Hava durumu API ticari kullanım onayı ve endpoint yapılandırması (`WEATHER_OPEN_METEO_COMMERCIAL_CONFIRMED=true`, `WEATHER_OPEN_METEO_BASE_URL`).
  3. Canlı trafik olayları, gümrük/sınır bekleme telemetrisi ve filo gerçekleşen yakıt tüketim kalibrasyon verileri.
- **Sonraki adım önerileri:**
  1. Kullanıcı yetkili API anahtarlarını sağladığında ilk iş olarak HERE/PTV/Open-Meteo canlı koridor doğrulama testlerini çalıştırıp `BLOCKED_EXTERNAL_PROVIDER` durumunu kapatmak.
  2. **Sprint 10 (Dijital Belgeler & Güven):** Dijital CMR, ePOD, OCR/doğrulama ve uyuşmazlık akışına geçmek (mevcut `Sprint 09.5` zaman/çevre/sürücü altyapısını koruyarak).
  3. **Sprint 10.5:** Signature Design sistem dönüşümü ve görsel tasarım konsolidasyonu.
