# FreightOS LD-FIX-01 & LD-FIX-02 — Bağımsız Denetim Düzeltme Matrisi (AUD-01–28)

**Son güncelleme:** 2026-12-20  
**Temel zincir:** `7409f23` (PR #38) → `ac72411` (`ld_fix_01_audit_remediation`, PR #39) → `ld_fix_02_final_remediation`  
**Yayın kararı:** **NO-GO** — `LIVE_DATA_PRODUCTION_GATE=false`, ticari sağlayıcı anahtarları ve hukuki onaylar kapalıdır. Hiçbir ücretli servis satın alınmamış, sahte veri üretilmemiş, bilinmeyen maliyet sıfır kabul edilmemiş, uygulanmış migration checksum'ları değiştirilmemiş ve test assertion'ları zayıflatılmamıştır.

---

## 1. AUD-01–28 Denetim Düzeltme Matrisi

| Bulgu | Öncelik | Durum | Dosya Referansları | Test Kanıtı | Kalan Risk / Sınır |
|---|---|---|---|---|---|
| **AUD-01 / 01-R** | P0 | **FIXED** | [gateway.py](../infrastructure/valhalla/gateway.py), [tr-national-intelligence.ts](../packages/routing/src/tr-national-intelligence.ts) | `test_aud01_repeated_bridge_crossings_preserved` & `test_aud01r_single_included_session_consumes_only_one_bridge_crossing` (PASS, real `pyvalhalla 3.9.3`), `AUD-01` Node test (PASS) | Her `INCLUDED` oturumu **tek** pencere üretir ve en fazla **tek** fiziksel köprü geçişini tüketir (önceki çift `entry_dt`/`exit_dt` pencere hatası giderildi). |
| **AUD-02 / 02-R** | P0 | **FIXED** | [gateway.py](../infrastructure/valhalla/gateway.py) | `test_aud02_separate_motorway_reentry_sessions` & `test_aud02r_immediate_motorway_exit_splits_without_edge_count_heuristic` (PASS) | Keyfi `>12` / `>=5` edge eşiği ve orantılı geometri indeks tahmini kaldırıldı; Valhalla gerçek `edge.begin_shape_index`/`edge.end_shape_index` ve açık otoyol oturum kapanışı kullanılır. |
| **AUD-03** | P0 | **FIXED** | [gateway.py](../infrastructure/valhalla/gateway.py), [toll-engine.ts](../packages/routing/src/toll-engine.ts), [engine.ts](../packages/routing/src/engine.ts) | `test_aud03_unresolved_single_gate_tracked_alongside_priced_bridge` (PASS), `AUD-19-R` Node test (`evaluateTolls` `PARTIAL` + `completeTotalAmount: null`), canlı Gebze–Bursa (`2950.00` + `410.00` + `TOLL_COVERAGE_PARTIAL`) | Eksik/belirsiz uyarılar `TollEngine` → `CPIE` → `deduplicateAndTagAlternatives` zincirinde kısmi kapsamı zorunlu kılar. |
| **AUD-04 / 04-R** | P0 | **FIXED** | [gateway.py](../infrastructure/valhalla/gateway.py) | `test_aud04_topology_rejects_parallel_urban_street` & `test_aud04r_ambiguous_gates_without_ref_marked_incomplete` (PASS) | `edge.begin_shape_index..end_shape_index` dışı eşleşmeler yapılmaz; belirsiz çoklu koridor eşleşmeleri `TOLL_AMBIGUOUS:*` olarak işaretlenir. |
| **AUD-05 / 05-R** | P0 | **FIXED** | [turkey-provinces-81.ts](../packages/routing/src/data/turkey-provinces-81.ts), [turkey-provinces-81.geojson](../kaynaklar/LD-03_04/turkey-provinces-81.geojson), [extract_turkey_provinces.py](../infrastructure/valhalla/extract_turkey_provinces.py), [ld05-dynamic-intelligence.ts](../packages/routing/src/ld05-dynamic-intelligence.ts) | `AUD-05-R` Node test (PASS — İstanbul/Kocaeli/Sakarya/Bolu/Ankara/İzmir/Gaziantep poligonları ve Berlin=`null`) | En yakın şehir merkezi tahmini tamamen kaldırıldı; Geofabrik OSM `admin_level=4` (`ISO3166-2=TR-*`, ODbL-1.0, **81/81 il**, 200 KB) poligonları kullanılır. |
| **AUD-06** | P0 | **FIXED** | [tr-national-intelligence.ts](../packages/routing/src/tr-national-intelligence.ts), [service.ts](../apps/api/src/live-data/service.ts) | `AUD-05, 06, 07, 11, 18` Node test (PASS) | Tazelik her okuma anında yeniden hesaplanır; ileri tarihli ve bayat kayıtlar reddedilir. |
| **AUD-07** | P0 | **FIXED** | [tr-national-intelligence.ts](../packages/routing/src/tr-national-intelligence.ts), [service.ts](../apps/api/src/live-data/service.ts) | `AUD-05, 06, 07, 11, 18` Node test (PASS — `PROVINCE_MEDIAN_LATEST_DATE`) | En güncel tarihteki geçerli markaların deterministik medyanı kullanılır; istasyon fiyatı uydurulmaz. |
| **AUD-08** | P0 | **FIXED** | [service.ts](../apps/api/src/live-data/service.ts) | `AUD-08` Node test (PASS — `DB_WRITE_FAILED` rollback) | Atomik `$transaction` içinde yürür; commit öncesi başarı dönmez. |
| **AUD-09** | P0 | **FIXED** | [gateway.py](../infrastructure/valhalla/gateway.py), [tr-national-intelligence.ts](../packages/routing/src/tr-national-intelligence.ts) | `test_aud09_reverse_lookup_rejects_directional_row` (PASS), `AUD-09 & AUD-10` Node test (PASS) | Ters arama yalnızca `BIDIRECTIONAL` satırlara açıktır. |
| **AUD-10** | P0 | **FIXED** | [gateway.py](../infrastructure/valhalla/gateway.py), [tr-national-intelligence.ts](../packages/routing/src/tr-national-intelligence.ts) | `test_aud10_midnight_turkey_local_date_switch` (PASS), `LD-03` Çeşmeli-Kızkalesi açılış testi (PASS) | `Europe/Istanbul` (UTC+3) yerel tarife tarihi kullanılır. |
| **AUD-11 / 11-R** | P0 | **FIXED** | [tr-national-intelligence.ts](../packages/routing/src/tr-national-intelligence.ts) | `AUD-11-R` Node test (PASS — `NET_SAVINGS_VERIFIED` `2154.00`, `RANGE_EXCEEDED`, eksik veride `INFORMATIONAL_ONLY`) | Durağa gerçek mesafe, kalan yakıt, boş depo kapasitesi, sapma yakıtı, sapma toll ve sapma süre maliyeti eksiksiz değilse öneri `INFORMATIONAL_ONLY` kalır. |
| **AUD-12** | P0 | **FIXED** | [tr-national-intelligence.ts](../packages/routing/src/tr-national-intelligence.ts) | `AUD-12` Node test (PASS) | Ters veya bozuk `effectiveFrom`/`effectiveTo` pencereleri reddedilir. |
| **AUD-13** | P0 | **FIXED** | [live-data.ts](../packages/contracts/src/live-data.ts), [service.ts](../apps/api/src/live-data/service.ts) | `AUD-13 & AUD-18` Node test (PASS) | Varsayılan `isAuthorizedCommercial=false`; `true` için `provenanceNote` zorunludur. |
| **AUD-14** | P1 | **FIXED** | [http-client.ts](../apps/api/src/live-data/http-client.ts), [providers.ts](../apps/api/src/live-data/providers.ts) | `AUD-14/15/16/17` Node test (PASS) | Yalnızca izinli host'lara yönlendirme (`.geofabrik.de`) ve cross-origin hassas başlık temizliği. |
| **AUD-15** | P1 | **FIXED** | [http-client.ts](../apps/api/src/live-data/http-client.ts) | `AUD-14/15/16/17` Node test (PASS) | `10 MiB` sert yanıt sınırı (senkron `done(reject)`). |
| **AUD-16** | P1 | **FIXED** | [http-client.ts](../apps/api/src/live-data/http-client.ts) | `AUD-14/15/16/17` Node test (PASS) | Tam RFC 9110 `Retry-After` + `totalDeadlineMs`. |
| **AUD-17** | P1 | **FIXED** | [http-client.ts](../apps/api/src/live-data/http-client.ts) | `AUD-14/15/16/17` Node test (PASS) | Host bazlı seri rate-limit mutex. |
| **AUD-18** | P0 | **FIXED** | [providers.ts](../apps/api/src/live-data/providers.ts), [ld05-dynamic-intelligence.ts](../packages/routing/src/ld05-dynamic-intelligence.ts), [tr-national-intelligence.ts](../packages/routing/src/tr-national-intelligence.ts) | `AUD-13 & AUD-18` Node test (PASS) | Yakıt sınıfı, birim (`Litre`/`Kilogram`) ve vergi tabanı doğrulanır. |
| **AUD-19 / 19-R** | P0 | **FIXED** | [routing.ts](../apps/api/src/routing.ts), [matching.ts](../apps/api/src/matching.ts), [routing.ts (contracts)](../packages/contracts/src/routing.ts) | `AUD-19-R` Node test (PASS), `routing.integration.test.js` & `matching.integration.test.js` (PASS), `web build` (55/55 PASS) | Gerçek `RouteAlternative.dynamicContext` + `durationBreakdown` + `deduplicateAndTagAlternatives` yeniden sıralaması aktif; `matching.ts` (`search` & `returnLoads`) canlı TCMB FX ve il bazlı yetkili yakıt verisini `rankCandidates` / `rankReturnLoadCandidates` içine besler. |
| **AUD-20** | P0 | **FIXED** | [ld05-dynamic-intelligence.ts](../packages/routing/src/ld05-dynamic-intelligence.ts), [routing.ts](../apps/api/src/routing.ts) | `AUD-20/21/22/23` Node test (PASS) | İBB TI açıkça `CITYWIDE_INDEX_PROXY` etiketlidir; segment hızı olarak sunulmaz. |
| **AUD-21** | P0 | **FIXED** | [ld05-dynamic-intelligence.ts](../packages/routing/src/ld05-dynamic-intelligence.ts), [routing.ts](../apps/api/src/routing.ts) | `AUD-20/21/22/23` Node test (PASS) | Tüm kalibre edilmemiş katsayılar `UNCALIBRATED_ENGINEERING_ESTIMATE` olarak işaretlenir. |
| **AUD-22** | P0 | **FIXED** | [service.ts](../apps/api/src/live-data/service.ts) | `AUD-20/21/22/23` Node test (PASS) | Kalıcı `epdk_province_cursor` + üstel backoff + `Retry-After` ile 81 il döndürülür (canlı EPDK 429 sınırı `BLOCKED_EXTERNAL_PROVIDER`). |
| **AUD-23** | P0 | **FIXED** | [ld05-dynamic-intelligence.ts](../packages/routing/src/ld05-dynamic-intelligence.ts), [routing.ts](../apps/api/src/routing.ts) | `AUD-20/21/22/23` Node test (PASS) | Çifte trafik/hava sayımı `doubleCountPrevented` / `weatherAlreadyApplied` korumalarıyla engellenir. |
| **AUD-24 / 25** | P0 | **FIXED** | [routing.ts](../apps/api/src/routing.ts), [ld05-dynamic-intelligence.ts](../packages/routing/src/ld05-dynamic-intelligence.ts) | `AUD-24/25/26` Node test (PASS — `driverWaitCostTry: null`, `fixedCostTry: null`, `comparable: false`) | Sabit `31/22` tüketim, `'0.00'` sürücü/sabit maliyet ve paralel `buildDynamicCpieComparison` çağrısı `routing.ts`'ten kaldırıldı; mevcut `@freightos/cpie` `finance.curve`/`finance.lines` ve Decimal hesapları kullanılır. |
| **AUD-26** | P0 | **FIXED** | [ld05-dynamic-intelligence.ts](../packages/routing/src/ld05-dynamic-intelligence.ts), [routing.ts](../apps/api/src/routing.ts) | `AUD-24/25/26` Node test (PASS — `EUR->TRY 5503.22`, yanlış tarih/eksik kur `null`) | `convertCurrencyStrict` tarihli resmî kur ve para birimi eşleşmesini zorunlu kılar. |
| **AUD-27** | P0 | **FIXED** | [ld05-dynamic-intelligence.ts](../packages/routing/src/ld05-dynamic-intelligence.ts), [routing.ts](../apps/api/src/routing.ts) | `AUD-27/28` Node test (PASS — `MATCHED`, `STALE_FORECAST` reddi) | Gerçek rota koordinatları karşılık gelen ETA anlarında tazelik ve mesafe limitleriyle örneklenir. |
| **AUD-28** | P0 | **FIXED** | [ld05-dynamic-intelligence.ts](../packages/routing/src/ld05-dynamic-intelligence.ts), [routing.ts](../apps/api/src/routing.ts) | `AUD-27/28` Node test (PASS — 450 km / 300 dk İstanbul–Ankara rotasında İBB proxy yalnız 60 dk İstanbul kesimine uygulandı) | Şehir geneli İBB tıkanıklığı asla tüm ulusal yolculuğa uygulanmaz. |

---

## 2. Yayın Blokajı Düzeltmeleri (LD-FIX-02)

1. **PR-05 Entegrasyon SMS Test Config:** [pr05.integration.test.ts](../apps/api/test/pr05.integration.test.ts) içinde `DriverPortalService` test kurucusuna açık `messaging.sms.provider: 'SANDBOX'` verildi; üretim fail-closed varsayılanları dokunulmadan korundu (**2/2 PASS**).
2. **PostGIS Temiz Kurulum ve Yükseltme (`search_path`):** [test-upgrade.cjs](../scripts/test-upgrade.cjs) içinde `withIsolatedDatabase` ile ayrı geçici PostgreSQL/PostGIS veritabanında (`public` içinde `postgis` eklentisi) **32/32 migration** temiz kurulum (`cleanInstall`) VE PR-06 → LD-01..06 tarihsel veri korumalı yükseltme (**PASS**) doğrulandı. Hiçbir uygulanmış migration checksum'ı değiştirilmedi.

---

## 3. LD-FIX-02 Doğrulama Özeti (Gerçek Sonuçlar)

| Kontrol | Sonuç |
|---|---|
| Valhalla Docker (`freightos/valhalla-gateway:3.9.3`) | **PASS** — canlı Gebze–Bursa (`106.466 km`): **hem** `TR_B_OSMANGAZI#x0` (`2950.00 TRY`) **hem** `TR_O5_GEBZE_IZMIR#s0` (`410.00 TRY`) + `TOLL_COVERAGE_PARTIAL` |
| Python gateway denetim testleri | **9/9 PASS** (host + Docker `pyvalhalla 3.9.3`) |
| Hedefli LD birim testleri (`ld02`, `ld03-04`, `ld05-06`, `ld-fix-01`, `ld-fix-02`) | **30/30 PASS** |
| API birim test paketi (`pnpm --filter api test`) | **131/131 PASS** |
| `pnpm build` / `pnpm typecheck` / `pnpm lint` | **PASS** (`web` 55/55) / **12/12 PASS** / **2/2 PASS** |
| Semgrep (`scripts/semgrep-trust.yml --error`, 8 TS dosyası) | **0 bulgu** |
| Migration (`node scripts/test-upgrade.cjs`) | **PASS** (32/32 temiz kurulum + Sprint 03→LD-05/06 yükseltme) |
| PostGIS entegrasyon (18 paket) | **17/18 paket PASS** (`pr05` 2/2, `pr06` 2/2, `routing`, `matching`, `finance`, `documents`, `billing`, `security`, `trust-*` dâhil). **Açık not:** `consolidation.integration.test.js` yeniden kullanılan `freightos_test` üzerinde kalan ilan kayıtlarından ötürü `line 215 peakKg` hatası verdi (konsolidasyon koduna dokunulmadı). |
| Playwright tarayıcı E2E (`pnpm test:e2e`) | **41/41 PASS** (`design-lock` görsel regresyon dâhil) |
| Playwright backend E2E (`scripts/test-database.cjs browser`) | **10/10 PASS** (55.3s) |

## 4. LD-FIX-03 — Bağımsız Ekonomik Hat Kapatması (AUD-19-R / AUD-29–34)

**Dal:** `ld_fix_03_economic_closure` (taban: `d7d8105`, PR #40) · **Tarih:** 2026-12-20

| Bulgu | Durum | Yapılan Düzeltme ve Dosya Referansları | Test Kanıtı |
|---|---|---|---|
| **AUD-19-R / AUD-30 / AUD-31** | **FIXED** | Canlı dinamik trafik (İstanbul kapsamlı İBB proxy) ve ETA hava örneklemesi **kanonik CPIE değerlendirmesinden önce** `TruckRoutingEngine.calculateRoutes` içine taşındı (`packages/routing/src/engine.ts`). `apps/api/src/routing.ts` içindeki hesaplama sonrası (`post-hoc`) mutasyon bloğu kaldırıldı. Gecikme `leg.drivingMinutes` üzerine çift eklenmeden `effectiveTrafficSummary.totalDelayMinutes` ve `simulateDriverHours` (EU 561 / AETR) üzerinden sürücü molası, `totalCalendarMinutes`, `economicSummary.totalCost` ve `profit` değerlerine gerçek olarak yansıtılıyor. Ayrı/paralel ekonomik motor eklenmedi. | `ld-fix-03.unit.test.js`: `totalDelayMinutes`, `totalCalendarMinutes`, `totalCost` artış ve `profit` düşüş doğrulaması (PASS) |
| **AUD-29** | **FIXED** | Önbellek anahtarı hem `apps/api/src/routing.ts` (`buildFullRouteCacheKey`) hem de `TruckRoutingEngine.calculateRoutes` içindeki `InMemoryRouteCache` anahtarına (`:dyn=<fnv1a>`, 5 dakikalık İBB kovası + hava özeti) bağlandı. Her iki katmanda da `structuredClone` kullanılarak önbellek mutasyonu ve tekrarlanan gecikme birikmesi önlendi; canlı İBB verisinde TTL `<= 300s` ile sınırlandı. | `ld-fix-03.unit.test.js`: aynı `liveDynamicContext` ile tekrar çağrıda birebir eşit sonuç; `baseline` vs `congested` önbellek çakışması yakalanıp düzeltildi (PASS) |
| **AUD-32** | **FIXED** | `packages/routing/src/tr-national-intelligence.ts`: `RouteFuelEstimateResult` içine `coveredProvincePlates`, `missingProvincePlates`, `coverageRatio` eklendi; çok illi koridorda herhangi bir il eksik/eski ise `coverageStatus` artık `'PARTIAL'` döner ve `PARTIAL_PROVINCE_FUEL_COVERAGE` eklenir. `apps/api/src/matching.ts` kısmi koridor yakıt kaynağını `:PARTIAL_CORRIDOR(...)` olarak etiketler ve kanıt sınıfını `'A'→'B'` düşürür. | `ld-fix-03.unit.test.js` (5 illi koridorda yalnızca İstanbul: `PARTIAL`, `coverageRatio: 0.2`) ve `ld03-04-national-intelligence.unit.test.js` (`[34, 41, 16]` Bursa `STALE` iken `PARTIAL`, `missingProvincePlates: [16]`) (PASS) |
| **AUD-33** | **FIXED** | `apps/api/src/matching.ts` rota tabanlı `search` akışında `selectedRouteAlt.trafficSummary.totalDelayMinutes` ve `driverCompliance.totalWaitMinutes` değerlerini `effectiveWaitHours` olarak `buildFinanceContext` ve `evaluateCandidatePair` içine iletir. `deduplicateAndTagAlternatives` (`packages/routing/src/cpie-bridge.ts`) kısmi/eksik toll (`PARTIAL`) alternatiflerinin `LOWEST_ECONOMIC_COST` kazanmasını engeller. | `ld-fix-03.unit.test.js`: ucuz görünen `PARTIAL` rota `LOWEST_ECONOMIC_COST` dışındadır; `VERIFIED_PRICED` rota seçilir (PASS) |
| **AUD-34** | **FIXED** | `consolidation.integration.test.js` yeniden oluşturulan temiz `freightos_test` üzerinde **1/1 PASS** (`CLEAN_CONSOL_EXIT=0`, 5.6s) olarak yeniden üretildi. Kök neden `manifest.ts:795` (`candidates.slice(0, 20)`) hatası değil, tekrarlanan test koşumlarından kalan `PUBLISHED` test ilanlarının 20 aday sınırını doldurmasıydı. `apps/api/test/consolidation.integration.test.ts` başında/sonunda yalnızca test organizasyonlarının eski `PUBLISHED` ilanlarını `CLOSED` yapacak temizlik eklendi; hiçbir assertion zayıflatılmadı. | `node scripts/test-database.cjs integration`: **18/18 paket (53/53 test) PASS** |
| **AUD-35** | **FIXED** | `apps/api/src/matching.ts` içindeki uydurma `120 dk` yedek bekleme kaldırıldı; paylaşılan `resolveRouteWaitHours(alt, explicitWaitHours?)` yardımcısı eklendi. Yalnızca raporlanan `driverCompliance.totalWaitMinutes` ve gömülü olmayan `trafficSummary.totalDelayMinutes` toplanır; ikisi de `0` ise `undefined` döner (meşru temel `options.waitHours ?? '2'` politikası korunur). Ayrıca `packages/routing/src/engine.ts` içinde **gerçek gömülü gecikme çift sayım hatası** yakalanıp düzeltildi: harici trafik sağlayıcısı `NONE` iken segmentlerde `trafficDelayIncludedInEta: true` varsa `alreadyEmbeddedInEta: true` ve `effectiveTrafficSummary.includedInProviderEta: true` olarak normalize edilir (`+68 dk` İBB proxy eklenmesi engellendi). | `ld-fix-03.unit.test.js`: `resolveRouteWaitHours` (6 senaryo) + gömülü gecikme testi (`trafficAdditionalDelayMinutes === 0`, `includedInProviderEta === true`) (PASS) |
| **AUD-36** | **FIXED** | `apps/api/src/matching.ts` `returnLoads` akışı şemada zaten bulunan `useTruckRouting` / `routeBudget` alanlarını artık kullanıyor. Başlangıç okuması (`RepeatableRead`) HTTP rota çağrılarından önce kapatılır; adaylar `this.routing.calculate` (aynı `liveDynamicContext`, İBB trafik, hava ETA, EU 561 / AETR ve kanonik CPIE hattı) üzerinden geçirilir ve `effectiveDriveHours`, `effectiveWaitHours` (`resolveRouteWaitHours`), `effectiveVehicleDays` ve kısmi toll koruması (`MISSING`) ile `evaluateReturnLoadCandidate`'a iletilir. | `matching.integration.test.ts`: `POST /matching/return-loads` (`useTruckRouting: true`, `routeBudget: 2`) **PASS** (`18/18` entegrasyon) |

### LD-FIX-03 Tam Doğrulama Sonuçları

| Kontrol | Sonuç |
|---|---|
| `pnpm build` / `pnpm typecheck` / `pnpm lint` | **PASS** (8 paket, `web` 55/55 static sayfa) / **PASS** / **PASS** |
| API birim test paketi (`pnpm --filter api test`) | **131/131 PASS** |
| Hedefli LD birim testleri (`ld02`, `ld03-04`, `ld05-06`, `ld-fix-01`, `ld-fix-02`, `ld-fix-03`) | **35/35 PASS** |
| Semgrep (`scripts/semgrep-trust.yml --error`, değişen TS dosyaları) | **0 bulgu** |
| Migration (`node scripts/test-upgrade.cjs`) | `c27771f` üzerinde **PASS** (32/32; şema değişmedi) |
| PostGIS entegrasyon (`node scripts/test-database.cjs integration`) | **18/18 paket (53/53 test) PASS** (`consolidation`, `matching` AUD-36, `pr05`, `pr06` dâhil) |
| Playwright tarayıcı E2E (`pnpm test:e2e`) | `c27771f` üzerinde **41/41 PASS** (web değişmedi) |
| Playwright backend E2E (`node scripts/test-database.cjs browser`) | `c27771f` üzerinde **10/10 PASS** (57.6s; şema/UI değişmedi) |
| Python Valhalla gateway testleri | `gateway.py` değiştirilmedi; `d7d8105` üzerinde **9/9 PASS** |

## 5. Kalan Sınırlar ve Açık Kapılar
- Ticari sağlayıcı anahtarları/lisansları (`HERE_API_KEY`, `PTV_API_KEY`, `TOMTOM_API_KEY`, ticari `OPEN_METEO`, `OPET` ticari API lisansı) ve `EPDK` 429 hız sınırı nedeniyle üretim kapısı **NO-GO** kalır.
- Şehir geneli İBB TI, gerçek segment hızı değildir; trafik ve hava çarpanları `UNCALIBRATED_ENGINEERING_ESTIMATE` olarak etiketlenir.
