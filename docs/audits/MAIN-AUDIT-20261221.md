# FreightOS · MAIN-AUDIT-20261221 — Konsolidasyon Sonrası Bağımsız Teknik Denetim

**Tarih:** 2026-12-21  
**Depo / Hedef:** `skairipa08/FreightOS` · `origin/main`  
**Denetlenen taban commit:** `484ba73e5bbc0b28848c4d40538d1649c49a0d54` (PR #43)  
**Denetim dalı:** `audit/main-audit-20261221`  
**Ürün kodu değişikliği:** **Yok** (salt denetim ve rapor)  
**Üretim / ticari yayın kapısı:** `LIVE_DATA_PRODUCTION_GATE=false` · **NO-GO**  
**Denetim kararı:** **FIX GEREKLİ (`Sprint 01-FIX`)** — 1 adet P0/P1 CI kör noktası + kırık regresyon testi, 3 adet P1 doğruluk/izolasyon bulgusu ve 4 adet P2/P3 bulgu tespit edildi.

---

## 1. Ata Zinciri (Ancestry) ve CI Doğrulaması

### 1.1 Dal Ata Doğrulaması (`git merge-base --is-ancestor origin/<dal> origin/main`)

| Grup | Dal | Uç SHA | Durum |
|---|---|---|---|
| PR-01 | `codex/pilot-release-baseline` | `0ac3777` | **MERGED** |
| PR-02 | `codex/pilot-trust` | `9033eea` | **MERGED** |
| PR-03 | `freightos_pilot_pr_three` | `d0c2bb2` | **MERGED** |
| PR-04 | `codex/pilot-cpie-actuals` | `be27c1f` | **MERGED** |
| PR-05 (sürücü) | `codex/driver-access` | `4e27bc7` | **MERGED** |
| PR-05 (mobil) | `freightos_mobile_driver_portal` | `9555f20` | **MERGED** |
| PR-05 (red/yönlendirme) | `codex/refused-delivery-redirect` | `9b50f34` | **MERGED** |
| PR-06 | `freightos_pilot_pr_six` | `e911205` | **MERGED** |
| PR-07 | `codex/pilot-pr-07` | `1d3f517` | **MERGED** |
| RC-01 | `codex/rc-01` | `ce607c0` | **MERGED** |
| RC-02 | `codex/rc-02` | `3dee30f` | **MERGED** |
| RC-03 | `codex/rc-03` | `c1fb7bc` | **MERGED** |
| RC-04 | `codex/rc-04` | `ca641f4` | **MERGED** |
| LD-01 | `freightos_live_data_foundation` | `06258bc` | **MERGED** |
| LD-02 | `self_hosted_valhalla_turkey` | `3e2d0b1` | **MERGED** |
| LD-03/04 | `national_toll_fuel_intelligence` | `3be2f75` | **MERGED** |
| LD-05/06 | `traffic_weather_dynamic_cpie` | `7409f23` | **MERGED** |
| LD-FIX-01 | `ld_fix_01_audit_remediation` | `ac72411` | **MERGED** |
| LD-FIX-02 | `ld_fix_02_final_remediation` | `d7d8105` | **MERGED** |
| LD-FIX-03 | `ld_fix_03_economic_closure` | `dbd0d00` | **MERGED** |
| Konsolidasyon (PR #43) | `integration/main-consolidation-20261220` | `968e1f8` | **MERGED** |
| Kapsam dışı (korunan) | `codex/kratos-lead-engine` | `431a13d` | **UNMERGED** |
| Kapsam dışı (korunan) | `global_localization_turkish_policy` | `e64ff41` | **UNMERGED** |
| Kapsam dışı (korunan) | `integration/master-stabilization-v1` | `bf3a553` | **UNMERGED** |

### 1.2 CI ve Üretim Kapıları
- **PR #43 (`484ba73`):** `Quality` workflow (`push` koşusu `50660367866`, `8m34s`) **SUCCESS**.
- **Üretim kapısı:** `apps/api/src/config.ts:61,195` — `productionGateOpen: config.LIVE_DATA_PRODUCTION_GATE === 'true'` (varsayılan `false`, fail-closed).
- **Canlı veri admin RBAC:** `apps/api/src/live-data/controller.ts:29-56,146-158` — tüm yazma/yönetim uç noktaları `@OrganizationAccess('settings')`, `isPlatformAdmin`, `audit.denied` ve `requireTrustAdmin` ile korunuyor.
- **Toll topolojisi (`AUD-01/02/04`):** `infrastructure/valhalla/gateway.py:534-542,630-690` — gerçek `edge.begin_shape_index`/`end_shape_index` topolojisi, `INCLUDED` oturumu başına tek pencere (`consumed_windows`), `BIDIRECTIONAL` ters arama kısıtı ve `Europe/Istanbul` (`TR_TZ`) yerel tarih kullanımı doğrulandı.
- **Kısmi yakıt kapsamı (`AUD-32`):** `packages/routing/src/tr-national-intelligence.ts:481-548` — eksik/bayat il olduğunda `'PARTIAL'` ve `PARTIAL_PROVINCE_FUEL_COVERAGE` döndürüldüğü, `apps/api/src/matching.ts:151-160` içinde `:PARTIAL_CORRIDOR(...)` etiketi ve kanıt sınıfı düşürmesi (`'A' -> 'B'`) doğrulandı.
- **Wait ve gömülü gecikme (`AUD-35`):** `apps/api/src/matching.ts:80-94` (`resolveRouteWaitHours`) içinde uydurma `120 dk` yedeğinin kaldırıldığı ve `packages/routing/src/engine.ts:1865-1888` içinde `trafficDelayIncludedInEta: true` segmentleri için çift sayımın engellendiği doğrulandı.
- **Kısmi toll sıralama koruması (`AUD-33`):** `packages/routing/src/cpie-bridge.ts:730-740` — yalnızca `VERIFIED_PRICED` veya `VERIFIED_FREE_ROAD` ve `economicScope === 'FULL'` olan rotalar `LOWEST_ECONOMIC_COST` kazanabilir.
- **Migration envanteri:** `apps/api/prisma/migrations/` altında **32** migration klasörü + `migration_lock.toml` mevcut. `202612160003_billing` ve `202612160003_driver_role` aynı zaman damgası önekini paylaşıyor (Prisma alfabetik sıralar; mevcut olduğu için dokunulmamalıdır).

---

## 2. Tespit Edilen Bulgular (Öncelik Sırasıyla)

### MA-01 · **P0** · CI (`pnpm test`) tüm LD / LD-FIX ve Python testlerini atlıyor; `main` üzerinde kırık test var
- **Dosya/Satır:** `apps/api/package.json:11`, `.github/workflows/quality.yml:23`, `apps/api/test/ld-fix-03.unit.test.ts:947` (derlenmiş: `dist/test/ld-fix-03.unit.test.js:883`)
- **Kanıt / Yeniden üretim:**
  - `apps/api/package.json:11` `test` script listesinde `ld02-custom-valhalla.unit.test.js`, `ld03-04-national-intelligence.unit.test.js`, `ld05-06-dynamic-cpie.unit.test.js`, `ld-fix-01.unit.test.js`, `ld-fix-02.unit.test.js` ve `ld-fix-03.unit.test.js` (**toplam 36 test**) yer almıyor.
  - `.github/workflows/quality.yml` içinde Python Valhalla testleri (`infrastructure/valhalla/test_gateway_audit.py`, 9 test) de çalıştırılmıyor.
  - `D:\FreightOS` (`484ba73`) üzerinde hedefli çalıştırmada:
    ```text
    ✖ MAIN-CONSOLIDATION: compareReturnLoads applies liveDynamicContext and prevents embedded double-count (11.896ms)
      AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
      'PARTIAL' !== 'OK'
    ```
  - Neden: `makeFinanceCtx()` (`apps/api/test/ld-fix-03.unit.test.ts`) eksik maliyet kategorileri içerdiğinden `compareReturnLoadRoutes` (`packages/routing/src/cpie-bridge.ts:977-1018`) `comparable: false`, `economicScope: 'UNAVAILABLE'`, `status: 'PARTIAL'` döndürüyor.
- **Minimal düzeltme önerisi:**
  1. 6 `ld*.unit.test.js` dosyasını `apps/api/package.json:11` `test` script'ine ekleyin.
  2. `.github/workflows/quality.yml` içine `python3 -m unittest infrastructure/valhalla/test_gateway_audit.py` adımını ekleyin.
  3. `ld-fix-03.unit.test.ts` içindeki `MAIN-CONSOLIDATION` testinin finans fixture'ını gerçek `FULL` kapsam sağlayacak şekilde tamamlayın (veya `variableOnly: true` / beklenen `PARTIAL` kapsamını açıkça ayırıp ayrı bir tam-kapsam kontrolü ekleyin — **ürün assertion'larını zayıflatmayın**).

---

### MA-02 · **P1** · `InMemoryRouteCache` anahtarında `tenantId` ve finansal bağlam (`currency`, `revenue`, `fuelPrice`, `exchange`) yok — çapraz tenant önbellek sızıntısı riski
- **Dosya/Satır:** `packages/routing/src/engine.ts:1575-1585`, `packages/routing/src/policy.ts:184-213`
- **Kanıt / Yeniden üretim:**
  - `TruckRoutingEngine.calculateRoutes` içindeki `cacheKey = ${baseCacheKey}:dyn=${liveDynamicKey}` yalnızca rota geometrisi, araç profili, yük, zaman ve dinamik bağlamı içerir; **`tenantId` ve finansal girdiler yoktur**.
  - `D:\FreightOS` (`484ba73`) üzerinde canlı yeniden üretim (`node -e`):
    ```json
    {
      "tenantA_cacheHit": false,
      "tenantB_cacheHit": true,
      "crossTenantLeaked": true
    }
    ```
    `tenant-A` (`revenue: 20000.00`, `fuelPrice: 87.10`, `driverPrice: 400.00`) çağrısından sonra `tenant-B` (`revenue: 99999.00`, `fuelPrice: 40.00`, `driverPrice: 900.00`) aynı koridoru çağırdığında **`cacheHit: true`** ile `tenant-A`'nın önbellek kaydı dönmektedir!
  - `apps/api/src/routing.ts:998` kendi DB önbelleğinde `getForTenant(organizationId, cacheKey)` kullandığından normal DB-hit'te tenant izolasyonu vardır; **ancak DB cache miss veya `persistSnapshot: true` (`apps/api/src/routing.ts:999`) durumlarında** ortak `InMemoryRouteCache` devreye girer.
- **Minimal düzeltme önerisi:**
  - `TruckRoutingEngine.calculateRoutes` içindeki `InMemoryRouteCache` anahtarına `tenantId`, `currency`, `revenue`/`revenueCurrency`, `variableOnly`, `fuelPrice`/`fuelPriceCurrency` ve `finance` özet hash'ini ekleyin (veya `InMemoryRouteCache` kaydını `tenantId` ile izole edin ve ekonomik hesaplamayı yalnızca geometri/maliyet-bağımsız katmanda paylaşın).

---

### MA-03 · **P1** · API DB önbellek anahtarı (`buildFullRouteCacheKey` / `loadLiveDynamicContext`) hava değerlerini, 20. satır sonrasını, 5-dk İBB kovasını ve finansal girdileri özetlemiyor
- **Dosya/Satır:** `apps/api/src/routing.ts:253-308`, `apps/api/src/routing.ts:922-928`, `apps/api/src/routing.ts:993-1003`
- **Detay:**
  1. `observedAt.slice(0, 15)` (`apps/api/src/routing.ts:923`) **10 dakikalık** kovalar üretir (`YYYY-MM-DDTHH:M`), motor ise (`packages/routing/src/engine.ts:1560`) **5 dakikalık** (`300_000 ms`) kovalar kullanır.
  2. `wxHash` (`apps/api/src/routing.ts:925-927`) yalnızca `weatherRows.slice(0, 20)` içindeki `gridLat, gridLon, validAt` alanlarını hash'ler; **gerçek hava değerleri (`temperatureC`, `precipitationMm`, `snowCmPerHr`, `windSpeedKmh`) ve 20+ satır özet dışıdır**. Aynı grid/zaman için güncellenmiş fırtına/kar tahmini bayat DB cache hit dönebilir.
  3. `buildFullRouteCacheKey` (`apps/api/src/routing.ts:253-308`) aynı tenant içinde `currency`, `fuelPrice`, `fuelPriceCurrency`, `revenue`, `revenueCurrency`, `variableOnly`, `exchange` değişimlerini anahtara bağlamaz.
- **Minimal düzeltme önerisi:**
  - `loadLiveDynamicContext` içinde 5-dk kova (`Math.floor(obsMs / 300_000)`) ve sıralanmış tüm `weatherRows` için tam değer digest'i üretin (motor `engine.ts:1560-1565` ile birebir hizalayın).
  - `buildFullRouteCacheKey` içine `currency`, `revenue`, `revenueCurrency`, `fuelPrice`, `fuelPriceCurrency`, `variableOnly` ve `exchange` digest'ini ekleyin.

---

### MA-04 · **P1** · `compareReturnLoads` ile `calculateRoutes` arasında canlı dinamik ve sürücü mola parite eksiği
- **Dosya/Satır:** `packages/routing/src/engine.ts:2338-2339,2446-2492`, `apps/api/src/routing.ts:1396-1399`
- **Detay:**
  1. `apps/api/src/routing.ts:1396-1399` `loadLiveDynamicContext(..., { includeTraffic: true, includeWeather: true })` ile veritabanından hava kayıtlarını çeker; ancak `compareReturnLoads` (`engine.ts:2446-2491`) `liveCtx.weatherSnapshots` alanını **hiç kullanmaz**.
  2. `compareReturnLoads` İBB trafik gecikmesini yalnızca `calendarDurationMinutes`, `arrivalAt` ve `durationBreakdown.trafficDelayMinutes` üzerine ekler; `calculateRoutes` (`engine.ts:1917-1943`) gibi **EU 561 / AETR `simulateDriverHours` yeniden simülasyonunu** çalıştırmaz ve bacak bazında `trafficSummary` / `dynamicContext` üretmez.
  3. `returnDepart` (`engine.ts:2339`) açıkça verilmediğinde `outboundLeg.arrivalAt` yerine sabit `addMinutesIso(outboundDepart, 24 * 60)` kullanır; gidiş bacağı 24 saatten uzun sürerse dönüş bacağı gidiş varışından **önce** başlayabilir.
- **Minimal düzeltme önerisi:**
  - `compareReturnLoads` içinde `emptyReturnLeg` ve `returnApproachLeg` için varsayılan `returnDepart` olarak `outboundLeg.arrivalAt` kullanın (açık `request.returnDepartureAt` verilmemişse).
  - İBB gecikmesi eklendiğinde veya hava tahminleri mevcut olduğunda `calculateRoutes` ile paylaşılan küçük bir dinamik değerlendirme yardımcısını (`simulateDriverHours` + ETA hava örnekleme) kullanın; ya da hava henüz uygulanmıyorsa `returnCompare` içinde `includeWeather: false` ile gereksiz DB sorgusunu ve yanıltıcı kapsamı kapatın.

---

### MA-05 · **P2** · `loadLiveDynamicContext` içinde `includeTraffic: false, includeWeather: true` durumunda hava verisi sessizce atlanıyor
- **Dosya/Satır:** `apps/api/src/routing.ts:911`
- **Detay:** `if (this.liveData && provincePlates.length > 0 && options.includeTraffic)` koşulu yalnızca `options.includeTraffic` kontrol ettiği için trafik kapatılıp hava açık bırakıldığında `getWeatherSummary()` hiç çağrılmıyor.
- **Minimal düzeltme önerisi:** Koşulu `if (this.liveData && provincePlates.length > 0 && (options.includeTraffic || options.includeWeather))` yapın ve trafik özetini yalnızca `options.includeTraffic` iken yükleyin.

---

### MA-06 · **P2** · `calculate` içinde `persistSnapshot` RBAC kontrolü yalnızca `VIEWER` rolüne daraltılmış
- **Dosya/Satır:** `apps/api/src/routing.ts:941` (karşılaştırma: `apps/api/src/matching.ts:576`)
- **Detay:** `if (input.persistSnapshot && !permits(request.scope!.role, 'finance-estimate') && request.scope!.role === 'VIEWER')` — gelecekte `finance-estimate` yetkisi olmayan başka bir rol (ör. `DRIVER` veya salt operasyon rolü) `persistSnapshot: true` gönderirse bu kontrol atlanabilir. `matching.ts:576` doğru biçimde `&& !permits(..., 'finance-estimate')` kullanmaktadır.
- **Minimal düzeltme önerisi:** `&& request.scope!.role === 'VIEWER'` koşulunu kaldırın.

---

### MA-07 · **P3** · `redactToll` gizlenen tutarları `null` yerine `'0.00'` döndürüyor
- **Dosya/Satır:** `apps/api/src/routing.ts:326-340`
- **Detay:** `knownTotalAmount`, `cashOutflowAdditionalAmount`, `accountingAllocatedAmount` ve `countryTotals[].knownAmount` alanları `VIEWER` için `'0.00'` olarak maskeleniyor (`completeTotalAmount: null`). Bir arayüz bileşeni `redactedByRole` kontrolünü atlarsa "0 TRY ücretsiz geçiş" gibi yanlış okunabilir.
- **Minimal düzeltme önerisi:** Sözleşme şeması `nullable` uyumluysa `null` kullanın; uyumlu değilse tüm çağrı yerlerinde `redactedByRole` / `restrictedByRole` bayrağını zorunlu kontrol eden UI testi ekleyin.

---

### MA-08 · **P3** · `AGENT_HANDOFF.md` içinde birleştirilmemiş `kratos-lead-engine` SHA kaydı güncel değil
- **Dosya/Satır:** `AGENT_HANDOFF.md:819`
- **Detay:** `AGENT_HANDOFF.md:819` `origin/codex/kratos-lead-engine` ucunu `bfed75a` olarak kaydediyor; `git rev-parse --short origin/codex/kratos-lead-engine` gerçek güncel ucu `431a13d` olarak döndürüyor.
- **Minimal düzeltme önerisi:** Bir sonraki devir kaydında güncel SHA'yı (`431a13d`) kaydedin.

---

## 3. Çalıştırılan Doğrulama Komutları ve Sonuçlar

*(Ürün kodu değiştirilmeden, `484ba73` üzerinde salt okuma/doğrulama olarak çalıştırıldı.)*

| Kontrol | Komut / Kapsam | Sonuç |
|---|---|---|
| Ata zinciri (24 dal) | `git merge-base --is-ancestor` | **21/21 MERGED**, 3 kapsam dışı **UNMERGED** |
| CI durumu (`main`) | `gh run list --branch main --limit 5` | `50660367866` (`484ba73`) **SUCCESS** (`8m34s`) |
| Python Valhalla audit | `python -m unittest infrastructure/valhalla/test_gateway_audit.py` | **9/9 PASS** (`0.082s`) |
| `ld02` + `ld05-06` unit | `node --test ld02-custom-valhalla.unit.test.js ld05-06-dynamic-cpie.unit.test.js` | **11/11 PASS** (`323ms`) |
| `ld03-04` + `ld-fix-01/02/03` unit | `node --test ld03-04 / ld-fix-01 / ld-fix-02 / ld-fix-03` | **24/25 PASS, 1 FAIL** (`MAIN-CONSOLIDATION: 'PARTIAL' !== 'OK'`) |
| Çapraz tenant cache repro | `TruckRoutingEngine.calculateRoutes` (`tenant-A` vs `tenant-B`) | **BUG REPRODUCED** (`tenantB_cacheHit: true`, `crossTenantLeaked: true`) |
| PostgreSQL integration / migration / E2E | Bu denetimde yerelde yeniden çalıştırılmadı | PR #43 / CI `50660367866` üzerinde **PASS** (mevcut kanıt) |

---

## 4. Kalan Riskler ve Sonraki Adım Önerisi

- **Sprint 02'ye geçmeden önce** (`Sprint 01-FIX`) **MA-01, MA-02, MA-03** ve mümkünse **MA-04/05/06** dar kapsamlı bir düzeltme PR'ı ile kapatılmalıdır.
- **Dış sağlayıcı ve ticari kapılar:** `HERE_API_KEY`, `PTV_API_KEY`, `TOMTOM_API_KEY`, ticari Open-Meteo onayı, EPDK 429 hız sınırı ve hukuki onaylar hâlâ açıktır. `LIVE_DATA_PRODUCTION_GATE=false` ve ticari karar **NO-GO** kalır.
- **Özet:** Ana daldaki mimari korumalar (ata zinciri, admin RBAC, toll topolojisi, kısmi yakıt/toll etiketlemesi, wait yedeği temizliği ve gömülü gecikme koruması) güçlüdür; ancak **CI kör noktası (MA-01)** ve **önbellek izolasyonu (MA-02/03)** ile **`compareReturnLoads` paritesi (MA-04)** düzeltilmeden Sprint 02'ye geçilmemesi önerilir.
