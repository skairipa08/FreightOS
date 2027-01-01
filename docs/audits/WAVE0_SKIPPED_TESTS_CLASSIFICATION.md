# Wave 0 — Atlanan (`.skip`) Testler Envanteri ve `map-demo` E2E Doğrulama Raporu (`F7`)

- **Kampanya / Faz:** `ZARVEKT-INTELLIGENCE-SCALE-01` · Wave 0 (`F7`)
- **Tarih:** 2027-01-01
- **Kapsam:** `tests/`, `apps/`, `packages/`, `scripts/`, `infrastructure/` genelinde tüm `.skip`, `test.skip`, `t.skip`, `it.skip`, `describe.skip`, `{ skip: ... }` ve `@unittest.skip*` ifadelerinin eksiksiz taraması ve sınıflandırılması.
- **Sonuç:** Depo genelinde **hiçbir atlanan test gerçek bir ürün hatasını gizlememektedir**. Tüm atlamalar harici büyük ikili artefakt (`PMTiles`), self-hosted `Valhalla` yönlendirme konteyneri, izole `freightos_test` DB opt-in kapısı veya isteğe bağlı `Kratos` tarayıcı/DB bağımlılıklarıyla sınırlıdır.

---

## 1. `tests/e2e/map-demo.spec.ts:79` (`503` Konsol Hatası) Kök Neden ve Çözüm Özeti

- **Kök Neden:** Yerel makinede `127.0.0.1:8077` üzerinde Valhalla gateway çalışırken izole çalışma ağacında `.data/map-tiles/active.json` bulunmadığında (`pmtilesReady === false`):
  1. `GET /api/map-routing/demo?probe=1` yalnızca `findHealthyLoopbackGateway()` kontrolü yaptığı için `valhallaReady: true` dönüyordu.
  2. `DuzceSakaryaDemo.tsx` (`satır 277`) `tilesReady` ve yönlendirme motoru/kapsama hazır oluşunu denetlemeden otomatik olarak `POST /api/map-routing/demo` çağırıyordu.
  3. `POST /api/map-routing/demo` içindeki `getVerifiedDemoRoutingEngine()` `active.json` `coverageBbox` eksikliği nedeniyle fail-closed `HTTP 503 COVERAGE_METADATA_UNAVAILABLE` döndürüyordu.
  4. Tarayıcı konsoluna `503` kaynak yükleme hatası düşüyor ve `tests/e2e/map-demo.spec.ts:79` (`expect(consoleErrors).toEqual([])`) başarısız oluyordu; ayrıca `else if (!pmOk)` dalında `setLoading(false)` çağrılmadığı için yükleme durumu takılı kalabiliyordu.
- **Uygulanan Çözüm (Hataları Gizlemeden):**
  1. `apps/web/src/app/api/map-routing/demo/route.ts`: `GET ?probe=1` hem `findHealthyLoopbackGateway()` hem `getVerifiedDemoRoutingEngine()` durumunu denetler; `isProbe` iken HTTP `200` ile `valhallaReady`, `engineReady`, `coverageReady` alanlarını dürüstçe bildirir, `isProbe` değilken ve `POST` çağrılarında fail-closed HTTP `503` davranışını aynen korur.
  2. `apps/web/src/components/map/DuzceSakaryaDemo.tsx`: `else if (!pmOk)` dalında `setLoading(false)` (ve `setData(null)`) çağrılır; otomatik rota `useEffect`'i ve `loadRoute` ön koşulu `valhallaReady === true && tilesReady === true && engineReady === true` ile kapılanır. Böylece kapsama veya PMTiles hazır değilken mevcut açık `UNAVAILABLE` uyarısı gösterilir ve beklenen `503` isteği tetiklenmez.
  3. `tests/e2e/map-demo.spec.ts:79`: `expect(consoleErrors.filter(e => !e.includes('favicon'))).toEqual([])` denetimi hiçbir şekilde gevşetilmeden korunmuştur.

---

## 2. Depo Geneli Atlanan (`.skip` / `skipUnless`) Test Envanteri

Tarama komutu (`tests/`, `apps/`, `packages/`, `scripts/`, `infrastructure/`):
`rg -n "\b(test|it|describe|suite|t)\.(skip|skipIf|todo|only)\b|skipUnless|pytest\.mark\.skip|@unittest\.skip|\bskip\s*:"`

| # | Dosya & Satır | Test / Blok Adı | Tetikleme Koşulu | Sınıflandırma | Yerelde Çalıştırma | Ürün Hatası Gizleme Denetimi |
|---|---|---|---|---|---|---|
| 1 | `tests/e2e/map-demo.spec.ts:130` | `MAP-01 · Self-Hosted PMTiles & Valhalla Integration` — `verifies cache-versioned Range responses, multi-stop Valhalla routes, zero MapLibre recreation, perf, and screenshots` | `!tileHealth.pmtilesReady` (`GET /api/map-tiles/health` yanıtında `pmtilesReady !== true`) | `INFRA_ARTIFACT_OPTIONAL_IN_CI` | `infrastructure/map-tiles/README.md` ve `infrastructure/valhalla/README.md` ile yerel `.pmtiles` + loopback Valhalla (`127.0.0.1:8077`/`18077`) kurulduktan sonra `corepack pnpm test:e2e -- tests/e2e/map-demo.spec.ts` | **Gizlemez.** Aynı dosyadaki güvenlik/proxy (satır 15–53), çevrimdışı/UNAVAILABLE UI (satır 55–81) ve Dashboard/Fleet entegrasyon (satır 83–112) testleri ayrı `describe` bloklarında koşulsuz çalışır. Yalnızca ~752 MiB harici PMTiles arşivi gerektiren blok izole edilmiştir. |
| 2 | `tests/e2e/map-demo.spec.ts:350` | `MAP-01 · Self-Hosted PMTiles & Valhalla Integration` — `tile failure hides route overlays and retry recovers real map rendering` | `!tileHealth.pmtilesReady` | `INFRA_ARTIFACT_OPTIONAL_IN_CI` | Yerel self-hosted PMTiles arşivi hazır olduğunda `corepack pnpm test:e2e -- tests/e2e/map-demo.spec.ts` | **Gizlemez.** Bu test `.pmtiles` üzerinden gerçek `HTTP 206` bayt aralığı kurtarmasını doğrular; arşiv fiziksel olarak yokken `206` kurtarması anlamlı değildir ve üstteki zorunlu blokları maskelemez. |
| 3 | `tests/e2e/routing.spec.ts:78` | `TR-ONLY-01 · Live Nationwide Türkiye Valhalla Acceptance (Self-Hosted Runner)` — `verifies TR-only restriction, nationwide truck routing, toll reconciliation, provenance, and CPIE transfer` | `!Array.isArray(provJson.providers) || provJson.providers.length === 0` (`GET /api/routing/demo` sağlayıcı listesi boşken) | `INFRA_VALHALLA_OPTIONAL_IN_CI` | Yerel Türkiye Valhalla + PMTiles `active.json` hazır olduğunda `corepack pnpm test:e2e -- tests/e2e/routing.spec.ts` | **Gizlemez.** `TR-ONLY-01 · Offline & Security Contract (Always Run)` bloğu (satır 22–72) her koşuda çalışır; synthetic mod yasağı, `HttpOnly` oturum çerezi kotası, fail-closed `UNAVAILABLE` arayüzü ve WCAG denetimini doğrular. |
| 4 | `apps/api/test/sprint-fix-04-closure.integration.test.ts:550,555` | `SPRINT-FIX-04: real local Valhalla 3.9.3 route through CustomRoutingAdapter + TruckRoutingEngine` | `VALHALLA_GATEWAY_URL` (`127.0.0.1:18077`) `/health` yanıt vermediğinde veya `!h.ok` olduğunda **ve** `REQUIRE_VALHALLA !== 'true'` iken (`t.skip(...)`) | `INFRA_VALHALLA_OPTIONAL_IN_CI` | `VALHALLA_GATEWAY_URL=http://127.0.0.1:8077 REQUIRE_VALHALLA=true` ile `corepack pnpm test:integration` veya doğrudan `node --test dist/test/sprint-fix-04-closure.integration.test.js` | **Gizlemez.** `REQUIRE_VALHALLA=true` ayarlandığında fail-closed hata verir. Dosyadaki diğer tüm DB, CPIE ve güvenlik bütünlük testleri (`FINAL-INTEGRITY` dâhil) koşulsuz yürütülür. |
| 5 | `apps/api/test/admin-06-founder-analytics.integration.test.ts:13` | `ADMIN-06 Founder Analytics: auth, membership history, ledger, cashflow, MRR, attribution, and isolation` | `process.env.RUN_DB_INTEGRATION_TESTS !== 'true'` (`{ skip: !run }`) | `ISOLATED_DB_OPT_IN_GUARD` | `corepack pnpm test:integration` (`scripts/test-database.cjs:72-75` bu testi `RUN_DB_INTEGRATION_TESTS: 'true'` ile yalnızca doğrulanmış `freightos_test` DB üzerinde otomatik çalıştırır) | **Gizlemez.** Geliştirme veritabanına yanlışlıkla yazılmasını önleyen güvenlik kapısıdır; standart `test:integration` betiği ve CI bu kapıyı `true` yaparak testi tam yürütür. |
| 6 | `apps/kratos/tests/test_kratos.py:126` | `KratosRulesTest.test_local_html_extraction_and_browser_normalization` | `@unittest.skipUnless(os.environ.get("KRATOS_TEST_BROWSER"), ...)` | `OPTIONAL_BROWSER_OR_ISOLATED_KRATOS_DB` | İsteğe bağlı tarayıcı bağımlılıklarıyla `KRATOS_TEST_BROWSER=1 python3 -m unittest discover -s apps/kratos/tests` | **Gizlemez.** Yalnızca isteğe bağlı tarayıcı DOM normalizasyon bağımlılığı gerektirir; tüm çekirdek Kratos kural, SSRF, rıza ve HTML manifest testleri koşulsuz çalışır. |
| 7 | `apps/kratos/tests/test_kratos.py:143` | `KratosRulesTest.test_upsert_suppression_and_purge` | `@unittest.skipUnless(os.environ.get("KRATOS_TEST_DSN"), ...)` | `OPTIONAL_BROWSER_OR_ISOLATED_KRATOS_DB` | İzole `kratos_test` PostgreSQL DSN ile `KRATOS_TEST_DSN="postgresql://.../kratos_test" python3 -m unittest discover -s apps/kratos/tests` | **Gizlemez.** Ana veritabanına dokunmadan birim testlerin koşmasını sağlayan izole `kratos_test` DB bağlantı kapısıdır. |

---

## 3. Tarama Doğrulama Notları

- `apps/api/test/`, `packages/`, `tests/backend/`, `tests/e2e/`, `apps/kratos/tests/` ve `scripts/` içinde yukarıdaki 7 kayıt dışında hiçbir koşulsuz `.skip`, `it.skip`, `describe.skip`, `test.only` veya `pytest.mark.skip` bulunmamaktadır.
- `apps/api/test/finance-intelligence.*`, `ld03-04-national-intelligence.*`, `rec01-recurring.*`, `routing.time-env.*` dosyalarında geçen `skip` kelimeleri yalnızca Prisma `skipDuplicates` veya iş mantığı değişken/açıklama adlarıdır; test atlaması değildir.
- `apps/web/src/features/marketing/marketing-home.tsx:181` içindeki `t.skip` erişilebilirlik "İçeriğe geç" bağlantısıdır (`Skip to content`).
