# FreightOS project status

## [ZARVEKT-DEEP-HARDENING-01](audits/ZARVEKT_DEEP_HARDENING_01_REPORT.md) · 2027-01-01 (Otonom Derin Sertleştirme Kampanyası, WP1–WP8)

NO-GO (`LIVE_DATA_PRODUCTION_GATE=false`, `PILOT_OPERATIONAL_DOCUMENTS_ENABLED=false`). `origin/main` (`8415ee9` → rebase `5b94978`, PR #104) üzerinden izole `D:/FreightOS-Worktrees/zarvekt-deep-hardening-01` (`feat/zarvekt-deep-hardening-01`) ağacında tamamlandı; **TR-ONLY-01** ve **ZARVEKT** korundu. Toplam **22 doğrulanmış bulgu** (`1` P0, `15` P1, `5` P2, `1` P3) kapatıldı (`H-16` sürücü saatleri sonsuz döngüsü, `H-01..H-06` finans/döviz/AdBlue/bilinmeyen boş km, `H-07..H-13`/`H-15` `Europe/Istanbul` 2026→2027 geçişi, `H-14` LRU önbellek ve klon izolasyonu, `H-17..H-18` mobil Axe ve marka sızıntısı, `H-19..H-22` 1–250 sentetik araç performans optimizasyonu). Final doğrulama: `build` (`7/7`), `typecheck` (`12/12`), `lint` (`0` hata, `0` harita ihlali), `check:i18n`, `test` (`3/3 + 317/317`), `test:migration`, `test:integration` (32 suite), `test:e2e:backend` (`17/17`), `test-gates.py` (`11/11`), `semgrep` (`0` bulgu); `test:e2e` `76/77` (`map-demo.spec.ts:79` izole `.env`'de `CUSTOM_ROUTING_BASE_URL` yokluğundan beklenen `503` konsol mesajı; 3 atlandı). `QUOTA_MONITORING_UNSUPPORTED`, fiziksel cihaz testi yapılmadı (tarayıcı emülasyonu), PR #103 ile minimal çakışma notu korundu.

## [ROUTE-ECONOMICS-FIX-02](CHANGELOG.md) · 2026-12-31 (2027 KGM/YİD Tarife Kaynak Doğrulaması, Provenance ve Europe/Istanbul Sertleştirmesi)

Üretim durumu **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`), kapsam **TR-ONLY-01**, müşteri markası **ZARVEKT**. `origin/main` (`c7cde0e`) üzerinden izole `D:/FreightOS-Worktrees/route-economics-fix-02` (`feat/route-economics-fix-02`) çalışma ağacında tamamlandı. 20 resmî `kgm.gov.tr` 2027 PDF'sinin (`2026Gecis_Ucret/` altında yerinde yayımlanan, `Last-Modified: 2026-12-31T20:03:00–06Z`, `01/01/2027 00:00 TRT` yürürlüklü, `KDV_INCLUSIVE`) SHA-256 doğrulaması yapıldı ve tüm 20 tarihsel 2026 özeti (`effectiveTo: 2026-12-31`, `matrixIngested: true`) korundu. Yasal bitiş tarihi bulunmadığı ve tam gişe matrisi henüz yeniden içe aktarılmadığı için 2027 kayıtları `checkedUntil: 2027-01-01`, `matrixIngested: false` (fail-closed `PARTIAL`) olarak sabitlendi. Varsayılan `LIVE_PROVIDER` sınıflandırması kaldırıldı, güvenilir sunucu tarafı provenance (API içinde tenant-kapsamlı `snapshotId` araması) zorunlu kılındı, çelişen istemci `tollTariffValidity` iddiaları reddedildi (`400 CONFLICTING_TARIFF_VALIDITY_CLAIM`), gerçek gişe geçiş zamanlarında (`tollCrossingTimesIso`) `Europe/Istanbul` tarihleri doğrulandı ve `fuelDetourMinutes`/`fuelDetourCostTry` entegre edildi. Doğrulama: `typecheck` (`12/12 PASS`), `lint` (`0` hata, 3 mevcut uyarı), `build` (`7/7 PASS`), `pnpm test` (`303/303 PASS`), hedefli rota E2E (`1 passed`, `1 skipped` self-hosted Valhalla canlı testi). Çalıştırılmayanlar: DB integration/migration paketleri (şema değişikliği yok) ve canlı Valhalla E2E. Açık engeller: 20 doğrulanmış PDF'den tam 2027 gişe matrisinin yeniden içe aktarılması, canlı ticari sağlayıcı anahtarları, canlı yakıt fiyat beslemesi ve Caddy `v2.11.9` CVE'leri.

## [SEC-IMAGE-CLOSURE-01](security/SEC09_RELEASE_BLOCKERS.md) · 2026-12-31 (İmaj CVE Kapanışı ve CI Provenance Attestation)

NO-GO (`LIVE_DATA_PRODUCTION_GATE=false`, `PILOT_OPERATIONAL_DOCUMENTS_ENABLED=false`). `origin/main` (`c7cde0e`) üzerinden izole `feat/sec-image-closure-01` dalında tamamlandı; **TR-ONLY-01** ve **ZARVEKT** korundu. `infrastructure/deploy/Dockerfile.caddy` (sabit `v2.11.9` kaynak arşiv SHA-256 doğrulamalı, `golang:1.27.5-alpine3.25`, `alpine:3.25.1`, `smallstep/certificates@v0.31.0`, `klauspost/compress@v1.21.0`, `golang.org/x/net@v0.65.0`, `USER 1000:1000`) ile 22 Caddy HIGH CVE kapatıldı. `Dockerfile.postgis` (`gosu` Go `1.27.5`, `krb5-libs>=1.22.5-r0`, `sqlite-libs>=3.54.1-r2`), `Dockerfile.clamav` (`busybox`/`ssl_client` `1.38.0-r13`) ve `valhalla` Trivy `0.77.0` `--release` taramasında `0` HIGH/CRITICAL döndü. `scripts/security/image-dispositions.json` içindeki tüm istisna listeleri sıfırlandı (`matches: []`, `expires_utc: 2027-01-15` uzatılmadı). CI'da `write-provenance-manifest.py` + `actions/attest-build-provenance` ile provenance manifesti ve Valhalla SBOM imzalama eklendi; imzalı **OCI registry manifest digest** yayınlama onayı dışındaki üretim engeli (`SEC05-07`) açık tutulur.

## [ZARVEKT-INFRA-CONSOLIDATION-01](ZARVEKT_EDGE.md) · 2026-12-31 (Alt Ağ İzolasyonu, Fail-Closed NO-GO ve E2E Düzeltmesi)

NO-GO (`LIVE_DATA_PRODUCTION_GATE=false`). İzole `D:/FreightOS-Worktrees/zarvekt-infra-consolidation` (`feat/zarvekt-infra-consolidation`) ağacında `7add5ed` (`PR #99` + `fe469b9` + `origin/main` `f51337b` `FUEL-INTELLIGENCE-01`) üzerine tamamlandı. `FOS_INGRESS_PREFIX` benzersiz `/24` değerleriyle zorunlu hâle getirildi (`demo: 172.30.251`, `staging: 172.30.252`, `production: 172.30.253`, `recovery-drill: 172.30.250`), `compose.production.yaml` + `start-service.sh` yanlış çağrıda dahi fail-closed `NO-GO` uygulayacak şekilde sertleştirildi ve `52961478157` CI `quality` hatasının `tests/e2e/trust.spec.ts` (`/api/v1/ready` `503` eski beklentisi) olduğu kanıtlanıp düzeltildi. `docker compose config --format json` ile tüm 3 ortam hem `compose.no-go.yaml` ile hem onsuz doğrulandı.

## [ZARVEKT-INFRA-CLOSURE](ZARVEKT_EDGE.md) · 2026-12-31 (Tekilleştirilmiş Altyapı Hazırlığı)

NO-GO (`LIVE_DATA_PRODUCTION_GATE=false`). `fe469b9` ve PR #99 (`5fe9ddd`) güncel `main` (`f51337b`, `FUEL-INTELLIGENCE-01`) üzerine birleştirildi. GitHub repository ruleset `30139330` (`FreightOS main review and CI`) aktiftir; savunmasız Caddy `v2.11.9` imajı (`image-dispositions.json`, bitiş `2027-01-15`) üretim `--release` kapısında engelli tutulur. DNS, e-posta teslimatı ve sağlayıcı kurulumları kurucu kimlik doğrulaması ve bütçe onayı bekliyor.

## [FUEL-INTELLIGENCE-01](CHANGELOG.md) · 2026-12-31 (Türkiye Yakıt Zekâsı ve Denetim Kapanışı)

`origin/main` (`2573e82`, `Quality` `52945056287` ve `Security` `52945056335` PASS) üzerinden izole `D:/FreightOS-Worktrees/fuel-intelligence-01` (`feat/fuel-intelligence-01`) ağacında tamamlandı. **ZARVEKT** müşteri markası, **yalnızca Türkiye (`TR-ONLY-01`)** kapsamı ve üretim **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`) korundu.

- **Denetim kapanışı:** Bilinmeyen park/dinlenme/geçiş maliyeti `FULL` ve `netProfitTry` üretimini engeller; `tollFreeEvidence: 'VERIFIED_ZERO_TOLL'` pozitif kanıtı zorunlu; %50 gidiş sapması yerine gerçek Valhalla `approachKm`/`approachMinutes` ölçülür ve tüm sürüş limitleri kontrol edilir; `RouteEconomicsPanel` `departureAtIso` yerel tarihini (`toTurkeyLocalDate`) ve canlı `SmartRestPlanResponse` verisini kullanır; sentetik/doğrulanmamış rotalar önerilen sıralamadan hariç tutulur.
- **Yakıt zekâsı:** `1.200` gerçek OSM istasyonu (`81` il, `ODbL-1.0`, `MD5: a1a0119710114b7ca5b20ec9da4b2c0d`, `hgvAccess: UNKNOWN`, `stationPriceTry: null`), `planFuelStops()`, `Decimal` güvenli `reconcileFuelExpenses()`, `/api/fuel-intelligence`, `GET /api/v1/routing/fuel-stations`, `POST /api/v1/routing/fuel-plan`, `POST /api/v1/routing/fuel-reconcile`, `SEC03_MATRIX.tsv`, `FreightOSMap` `fuel_recommended`/`fuel_alternative` işaretçileri ve `FuelIntelligencePanel`.
- **Doğrulama:** `pnpm build` (`7/7`), `pnpm typecheck`, `pnpm lint`, `check-i18n`, `check-real-map-policy` (`0` ihlal), `semgrep` (`0` bulgu), API unit `297/297` (`fuel-intelligence` `6/6`, `smart-rest` `8/8`, `route-economics` `6/6`) ve canlı Valhalla 3.9.3 `turkey-probe-a1a01197` duman testi (İstanbul → Adana `891 km`, `34.62 L/100km`, `Opet/Mogaz` Bolu `741.7 L`, `approachMinutes: 4`, `detourKm: 0`, `detourMinutes: 31`, `finalFuelLitres: 633.21 L`).

## [ROUTE-ECONOMICS-01](CHANGELOG.md) · 2026-12-31 (Rota Ekonomisi ve SMART-REST Denetim Kapanışı)

`origin/main` (`303ef5a`) üzerinden izole `D:/FreightOS-Worktrees/route-economics-01` (`feat/route-economics-01`) ağacında tamamlandı. **ZARVEKT** müşteri markası, **yalnızca Türkiye (`TR-ONLY-01`)** kapsamı ve üretim **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`) korundu.

- **SMART-REST denetim kapanışı:** Erişilebilirlik kontrolü ve 3 iterasyonlu sapma kaynaklı ek mola yeniden planlaması; seçilen rota hedefleri/kısıtlarıyla (ADR fail-closed) Valhalla sapma ölçümü; paylaşılan `AtomicDemoQuotaCoordinator`, veri seti kapsamlı önbellek ve provenance doğrulaması; örneklemesiz tam geometri `TR-ONLY-01` denetimi; `TR_KTY_M98` kayan 24 saat tavanı ve kural uygulanabilirlik uyarıları; çift dinlenme maliyeti ve kısmi CPIE yükseltme engeli.
- **Rota ekonomisi:** `packages/routing/src/tr-toll-tariffs.ts` (`20` yetkili KGM/YİD 2026 PDF, `checkedUntil: 2026-12-31`, `KDV_INCLUSIVE` brüt/net `Decimal` ayrımı), `packages/routing/src/route-economics.ts` (`FASTEST`, `SHORTEST`, `NO_TOLL`, `LOWEST_ECONOMIC_COST`, `HIGHEST_PROFIT`, `BALANCED` karşılaştırması, `TRY / kazanılan saat`, `tollFreeMatchesCheapest`, `VIEWER` redaksiyonu), `/api/route-economics`, `/api/v1/routing/economics/compare`, `/api/v1/routing/tariffs/tr` ve `RouteEconomicsPanel`.
- **Doğrulama:** `pnpm build` (`7/7`), `pnpm typecheck`, `pnpm lint`, `check-i18n`, `check-real-map-policy` (`0` ihlal), `semgrep` (`0` bulgu), API unit `290/290` (`route-economics.unit.test.js` + `smart-rest.unit.test.js`).

## [SMART-REST-01](CHANGELOG.md) · 2026-12-31 (Türkiye Nationwide Intelligent Rest Planning)

Implemented nationwide Türkiye intelligent rest planning (`SMART-REST-01`) on `feat/smart-rest-01` from `origin/main` (`0fdb3d0`) in isolated worktree `D:/FreightOS-Worktrees/smart-rest-01`. **ZARVEKT** remains the sole customer-facing brand, scope remains **Türkiye (`TR-ONLY-01`)**, and production remains **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`).

- **Real OSM Catalog:** Extracted `895` real Turkish facilities across `71` provinces (`49` `VERIFIED_OSM_HGV`, `20` explicit capacity, `95` verified amenity tags; `4` outside-TR records and `1,610` private/`hgv=no` excluded) from `turkey-latest.osm.pbf` (`MD5: a1a0119710114b7ca5b20ec9da4b2c0d`, `ODbL-1.0`) via `infrastructure/valhalla/extract_tr_rest_facilities.py` into `packages/routing/src/data/tr-rest-facilities-data.ts`. Live occupancy remains `UNAVAILABLE` nationwide (`liveParkingFeedAvailable: false`).
- **Verified Rules & Planner:** Added `TR_KTY_M98` (Karayolları Trafik Yönetmeliği Md. 98, conservative 9h daily ceiling, no 10h extension) to `@freightos/contracts` & `@freightos/routing/src/driver-hours.ts`; added pure `planSmartRestStops()` and SSRF-safe cached `createValhallaDetourMeasurer()` (zero Haversine/straight-line distance surfaced; fail-closed `UNAVAILABLE` on missing gateway/metrics); integrated CPIE rest & detour economics with zero double-counting.
- **Endpoints & Workflows:** Added `/api/rest-plan`, `GET /api/v1/routing/rest-facilities`, and `POST /api/v1/routing/rest-plan` (with `VIEWER` cost redaction). Added `rest_recommended` / `rest_alternative` markers to `FreightOSMap`, `SmartRestPanel` inside routing workspace, and workflow links/notices across drivers, fleet, planning, trips, and `/driver/[token]`.
- **Package Age Exceptions:** Checked `pnpm-workspace.yaml` on `2026-12-31T08:25Z` — `glob@15.0.14` & `minimatch@11.0.26` (`2027-01-01T21:53Z`) and `@isaacs/nonrecursive-glob-match@1.1.14` (`2027-01-04T22:06Z`) have **not** reached maturity yet and were intentionally retained.
- **Validation Evidence:** `pnpm build` (8/8), `pnpm typecheck`, `pnpm lint`, `check-real-map-policy.mjs` (0 violations), `check-i18n.mjs`, `semgrep` (0 findings on new files), API unit tests `282/282` (including `5/5` `smart-rest.unit.test.js` and `21/21` `routing.time-env` + `ld07d-parking-border`), and live Valhalla 3.9.3 smoke test on Tuzla → Adana (`891.268 km`, `539 min`, `45 min` break + `4 min` real road detour, `245 TRY`).

## [LEGACY-CLOSURE-01](CHANGELOG.md) · 2026-12-31 (Historical Closure & Reconciliation)

Reconciled historical status trackers, security docs, `main` ruleset mirror (`docs/security/main-ruleset.json`), PR #87, and all 19 unmerged remote branches against latest `main` (`e5cfea5`) in isolated worktree `D:/FreightOS-Worktrees/legacy-closure-01` (`chore/legacy-closure-01`). **ZARVEKT** remains the sole customer-facing brand, scope remains **Türkiye (`TR-ONLY-01`)**, and production remains **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`).

- **Branch & PR Reconciliation:** Confirmed PR #87 (`global_localization_turkish_policy`) is superseded (`scripts/check-i18n.mjs`, `<html lang="tr">`, API error localization, and dialog/client locale propagation already live on `main`). Confirmed all other unmerged branches (`RE-FIX-01`, `Kratos`, `AI-01`, `ADMIN-01..08`, `RE-02..08`, `MAP-01`, `main-cleanup`, `master-stabilization-v1`) carry no missing required runtime changes (`admin/map.tsx` intentionally removed under `REAL_MAP_STANDARD.md`).
- **Security & Supply Chain:** Confirmed `pnpm@10.34.10` with active `pnpm-workspace.yaml` gates (`minimumReleaseAge: 10080`, `trustPolicy: no-downgrade`, `blockExoticSubdeps: true`). Resolved `GHSA-w4g8-mp59-hhc3` (`glob@15.0.9`, published 2026-12-31T00:30Z, caught by PR #96 `security` OSV scan) via `archiver-utils@5.0.2>glob@15.0.14` and `glob@15.0.14>minimatch@11.0.26` with exact-version temporary `minimumReleaseAgeExclude` entries (`glob@15.0.14`, `minimatch@11.0.26`, already-locked `@isaacs/nonrecursive-glob-match@1.1.14`; removable after `2027-01-01T21:53Z` / `2027-01-04T22:06Z`). `pnpm audit --audit-level=low` now reports 0 vulnerabilities. Upstream Caddy latest remains `v2.11.9` and `go-jose/v3` latest remains `v3.0.5` (no fixed v3 for `CVE-2026-116587`).
- **Policy Sync:** Updated conflicting instructions across `AGENTS.md`, `AGENT_HANDOFF.md`, `docs/SKYDIVE_EXTERNAL_BLOCKERS.md`, `docs/PRODUCTION_READINESS_CHECKLIST.md`, `docs/security/REPOSITORY_POLICY.md`, `docs/security/main-ruleset.json`, `docs/security/FINAL_SECURITY_AUDIT.md`, `docs/security/SEC095.md`, and `docs/MASTER_COMPLETION_TRACKER.md` to reflect `required_approving_review_count: 0`, `ZARVEKT`, `TR-ONLY-01`, and Turkish reporting rules.

## [BRAND-ZARVEKT](CHANGELOG.md) · 2026-12-31 (Customer-Facing Brand Implementation)

Implemented **ZARVEKT** as the sole customer-facing brand from latest `main` (`51d562622e1a8b43cc70d862db6b963ccf8b8903`) in isolated worktree `D:/FreightOS-Worktrees/brand-zarvekt` (`feat/brand-zarvekt`). Scope remains **Türkiye (`TR-ONLY-01`)** and production remains **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`).

- **Centralized Branding:** Updated `BRAND_CONFIG` (`packages/contracts/src/brand.ts`) to `name: 'ZARVEKT'`, `wordmark: 'ZARVEKT'`, `monogram: 'Z'`, `monogramAccent: '.'`, and Türkiye-aligned taglines. Updated `icon.svg` to a minimal `Z.` mark using existing palette tokens (`#10191e`, `#f4f8f7`, `#32d6a0`). Preserved clean text wordmark without inventing slogans, domains, email addresses, legal entities, or trademark claims.
- **Customer-Facing Surfaces Updated:** Public landing/marketing (`marketing-home.tsx`, `home-copy.ts`, `interior-page.tsx`, `product-story.tsx`), metadata & Open Graph (`layout.tsx`, `map-demo`, `private-workspace`, `driver`, `track`, `legal`), shared workspace shell (`app-shell.tsx`), admin console & analytics, demo entry & map labels (`DuzceSakaryaDemo.tsx`, `FreightOSMap` aria-label, map style name), accounts password rule copy + server deny-list (`zarvekt` added alongside `freightos`), finance center & operations hub assistant, driver SMS/message previews, local mail invite subjects (TR/EN/DE), OpenAPI/Swagger title, PDF/CMR author & subscription PDF, Excel templates (`ZARVEKT-*.xlsx`) and workbook creator, and TR coverage error messages.
- **Intentional Legacy Internal References Preserved:** Package scopes (`@freightos/*`), TypeScript identifiers (`FreightOSMap`, etc.), HTTP headers (`X-FreightOS-*`), cookies (`freightos_session`, `freightos_device`, `freightos_demo_route_sid`), localStorage keys (`freightos-theme`, etc.), env vars (`FREIGHTOS_VERSION`, `FREIGHTOS_E2E_SHARED_ORIGIN`), GitHub repo URL, `kaynaklar/FreightOS_MultiVehicle_Database_v1_0` path, `FREIGHTOS_DOCS_CORPUS` / `FREIGHTOS_GROUNDED_CONTEXT`, `FREIGHTOS_INTERNAL_AUTH` / `FREIGHTOS_DRAWN_PAD`, historical curve label `P02 · FreightOS · 0.2 · C`, legal document versions/consents, and historical sprint records.

## [MAIN-MERGE-01 · Final Closure 3/3](REAL_MAP_STANDARD.md) · 2026-12-31 (Türkiye Only — Codex Findings Resolved)

Resolved all 4 open Codex review findings on PR #94 (`demo-rebuild-01`, previous green HEAD `a713176`). Preserves PR #92 dependency (`b1b0886`), branch protections, security controls, and production **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`).

- **CODEX-1 (`geocodeResponseSchema` contract):** Returned `providerId: 'CUSTOM'` (replacing `providerUsed`) and validated with `geocodeResponseSchema.parse(...)` in `/api/routing/demo`.
- **CODEX-2 (Gateway candidate probing):** Extracted `resolveLoopbackGatewayCandidates()` and `findHealthyLoopbackGateway()` probing default Compose port **`8077`** first, then `18077` (explicit env overrides never fall back silently; non-loopback hosts rejected). Verified live without `VALHALLA_GATEWAY_URL`.
- **CODEX-3 (Pre-attempt atomic quota enforcement):** Added `beforeAttempt` hook in `ProviderExecutor.executeWithResilience()` and wired it across `TruckRoutingEngine` (`geocodeLocation`, `resolveEndpoint`, `calculateRoutes`, `compareReturnLoads`, plus pre-call check for `WEATHER_BATCH`). Exhausted quota now blocks retries/fallbacks **before** invoking the provider (1 call instead of 3 on `budget=1, maxRetries=2`), without double-charging `onAttempt`.
- **CODEX-4 (Shared server-side routing core):** Created `apps/web/src/app/api/_lib/demo-routing-core.ts` and migrated `/api/map-routing/demo` off direct `callValhallaLeg()` `/truck-routes` calls. Both `/api/routing/demo` and `/api/map-routing/demo` now share `TruckRoutingEngine`, `CustomRoutingAdapter`, `AtomicDemoQuotaCoordinator`, `DatasetScopedRouteCache`, and cryptographic provenance verification while preserving existing API contracts.
- **Validation Evidence:** `test-routing-demo-policy.mjs` `9/9`, `test-map-security.mjs` `5/5`, `test-geocoding-contracts.mjs` `11/11`, `typecheck` `12/12`, `lint` `0` errors + `check:real-map` (`0` violations), `web build` PASS, live default-port-`8077` + Tailscale HTTPS `:8443` verification (`geocodeResponseSchema`, shared quota `0 → 3`, cache `HIT`, multi-stop `İstanbul→Düzce→Ankara` `523.23 km`, operational toll `304.55 / 218.22 / 0`, `complete=null`).
- **Approval Policy Update (2026-12-31):** Per founder authorization, mandatory human approval is permanently removed (`required_approving_review_count: 0` on `main` ruleset `30139330`). Required `pull_request`, `non_fast_forward`, `deletion`, and `quality`/`security` status checks remain enforced. PR #92 merged into `main` (`96ac7ba0780f79d5e88befcfcdf6d53e2b8a55a5`); PR #94 updated and retargeted to `main`. Production remains **NO-GO**.

## [FINAL-ACCEPTANCE-01 · 2/3](REAL_MAP_STANDARD.md) · 2026-12-30 (Türkiye Only — Ready for Independent Review)

Final acceptance closure on PR #94 (`demo-rebuild-01`, previous green HEAD `5ed7c7c`). Scope frozen strictly to **Türkiye (`TR-ONLY-01`)**. Preserves PR #92 stacked dependency (`b1b0886`), branch protections, security controls, and production **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`).

- **Concurrency-Safe Atomic Quota (`AtomicDemoQuotaCoordinator`):** Replaced stale pre-request snapshot reconciliation (`seedUsage`) with `AsyncLocalStorage` + separate `globalInFlight`/`sessionInFlight` reservation counters + pure synchronous delta commits (`routing-demo-policy.ts`). Reserves `1` unit for `calculate` and `6` units for `return-compare` (matching `engine.ts:2429`). Preserves actually consumed retry/multi-leg/failure units while releasing only unused reservation delta in `finally`.
- **Authoritative OSM Türkiye Administrative Boundary (`relation/174737`):** Replaced the hand-drawn polygon in `turkey-coverage.ts` with simplified OSM `ISO3166-1=TR` `admin_level=2` geometry extracted directly from Geofabrik `turkey-latest.osm.pbf` (`MD5 a1a0119710114b7ca5b20ec9da4b2c0d`, `4,570` vertices from `72,929` raw, `eps=0.001°`, `87.7 KiB`, `ODbL-1.0`, `bbox [25.56563, 35.8059, 44.81766, 42.297]`). Covers mainland, islands (Gökçeada, Bozcaada, Marmara Adası), border gates/districts, and ferry terminals while rejecting neighboring foreign cities/islands (Plovdiv, Svilengrad, Alexandroupoli, Batumi, Aleppo, Mosul, Yerevan, Rhodes, Lesvos, Kastellorizo).
- **Toll-Road Classification Separated from Tariff Completeness:** Updated `infrastructure/valhalla/gateway.py` and `normalizeValhallaAlternative()` to preserve real OSM `edge.toll` `tollRoadKm`/`freeRoadKm`/`unknownTollKm` while keeping `completeTotalAmount: null` whenever tariff coverage is `PARTIAL` or `UNAVAILABLE` (reconciled cleanly without double-counting or fake `0.01 km` drift). Verified live: `İstanbul → Ankara` (`O-4`, `522.77 km`) = `304.55 toll + 218.22 free + 0 unknown`, `knownTotalAmount: 2368.00 TRY`, `completeTotalAmount: null`; `Çanakkale → Gelibolu` (`52.46 km`) = `10.77 toll + 41.68 free + 0.01 unknown`, `knownTotalAmount: 2925.00 TRY`, `completeTotalAmount: null`.
- **Scope Cleanup (`TR-ONLY-01`):** Removed residual `Sofia`/`Plovdiv`/`Svilengrad`/`TR+BG` UI presets and labels from `DuzceSakaryaDemo.tsx`, replaced `İstanbul → Sofia` with `Adana → Trabzon` in `corridor-network.tsx`, and aligned `AGENTS.md`, `README.md`, `site-header.tsx`, and `docs/REAL_MAP_STANDARD.md`.
- **Validation Evidence:** `check:real-map` (`0` violations), `web build` PASS (`10s`), `typecheck` `12/12`, `lint` `0` errors (`3` warnings), `test-routing-demo-policy.mjs` `5/5`, `test-map-security.mjs` `5/5`, `test-geocoding-contracts.mjs` `11/11`, live 9 TR corridors + solo `18t` overweight + foreign `422 OUTSIDE_COVERAGE` + Tailscale HTTPS `:8443` `return-compare` (`HTTP 200`, `LIVE_PROVIDER`, `allLegsVerified: true`), `verify-demo-workflows.mjs` `8/8`, `verify-cross-browser-cwv.mjs` `21/21` (`CLS: home 0.0056/0.0018, map-demo 0.0351, overview 0.0016`), Playwright `map-demo.spec.ts` + `routing.spec.ts` `7/7`.
- **Explicit Open Limitations (Not Active European Blockers):** Physical iOS/iPad device testing unexecuted; commercial live providers (`HERE_API_KEY`, `PTV_API_KEY`, Open-Meteo commercial approval) unavailable; PR #92 merge dependency (`b1b0886`) and independent human review required before merge; production remains **NO-GO**.

## [TR-ONLY-01](REAL_MAP_STANDARD.md) · 2026-12-30 (Binding Founder Decision)

Final routing closure on draft PR #94 (`demo-rebuild-01`, previous green HEAD `aadd5fa`). Preserves PR #92 stacked dependency (`b1b0886`), branch protections, and production **NO-GO**.

- **Binding Founder Decision — Türkiye Only:** FreightOS targets **Türkiye (`TR`)** exclusively until explicitly changed. European expansion, wide-EU hardware upgrades, and foreign-provider requirements are removed from active blockers. `TR + BG` artifacts (`tr-bg-omt-809e1980`, `tr-bg-a1a01197-b21b0cb7`) are preserved untouched as inactive archives (`previous.json`).
- **Active Nationwide Türkiye Datasets (Reused, Zero Rebuilds):**
  - Vector basemap: `turkey-omt-a1a01197` (`turkey.pmtiles`, `751.98 MiB`, `387,171` tiles, `z0–z14`, `sha256: 37585a8f9f7e2bf4...`, `bbox: [25.5, 35.8, 44.9, 42.2]`).
  - Truck routing graph: `turkey-probe-a1a01197` (`1,816` tiles, sealed with canonical SHA-256 `artifactSha256` & `datasetVersion` over existing files).
- **National Boundary Enforcement (Beyond Rectangular Bbox):** Added `apps/web/src/app/api/_lib/turkey-coverage.ts` polygon check excluding neighboring countries inside the `[25.5, 35.8, 44.9, 42.2]` rectangle (Bulgaria, Greece, Syria, Northern Iraq, Georgia/Batumi, Armenia). Restricted `/api/map-geocoding`, `osm-geocoding-resolve.ts`, `/api/map-routing/demo`, `/api/routing/demo`, and `R1–R6` presets strictly to `TR`.
- **Domestic Toll-Distance Reconciliation:** Removed fabricated `0.01 km` adjustment and `toll_km` double-counting from `infrastructure/valhalla/gateway.py` and `routing-demo-policy.ts`. Verified strict conservation (`tollRoadKm + freeRoadKm + unknownTollKm == distanceKm`); incomplete/unresolved coverage classifies distance strictly as `unknownTollKm`.
- **Atomic Quota & Full Provenance Gates:** Added synchronous atomic `admitAtomicQuota` + `reconcileAtomicQuota` BEFORE provider calls (session `250`/day + global `5,000`/day, rolling back global reservation on session reject). Enforced `hasVerifiedCalculateProvenance` on **every alternative and leg** (including cached results) and rejected positive-distance legs without geometry across `calculate` and `return-compare`.

## [ROUTING-UNIFICATION-FIX-01](REAL_MAP_STANDARD.md) · 2026-12-30

Surgical audit-remediation pass on draft PR #94 (`demo-rebuild-01`, previous green HEAD `e5ae701`). Preserves PR #92 stacked dependency (`b1b0886`), branch protections, TR+BG infrastructure, and production **NO-GO**.

- **Removed Fabricated 55/45 Split & Zero Unknown-Toll Km:** New `apps/web/src/app/api/_lib/routing-demo-policy.ts` removes the hardcoded 55/45 cross-border allocation and forced `0` toll/unknown-toll km. Gateway multi-country stats are preserved verbatim when per-edge `admins` exist (with reconciliation check); while `tr-bg-a1a01197-b21b0cb7` lacks `admins.sqlite`, cross-border and BG routes preserve full distance as `unknownTollKm` (`freeRoadKm = 0`) with explicit `CROSS_BORDER_COUNTRY_SPLIT_UNAVAILABLE_MISSING_ADMINS` / `TOLL_COVERAGE_UNAVAILABLE_BG` warnings.
- **Avoid-Tolls vs. Cheapest Distinction:** Mapped Valhalla `CHEAPEST`/`NO_TOLL` strictly to `AVOID_TOLLS` and stripped `(CHEAPEST,` from display labels so incomplete-cost routes are never labeled cheapest.
- **Session Quota Isolation, Global Cap & Server Clock:** Replaced global `'demo-isolated-session'` with CSPRNG `HttpOnly; SameSite=Lax` cookie `freightos_demo_route_sid` (`250`/day per session + `5.000`/day global host ceiling). All quota and cache expiry calculations use server-controlled `new Date().toISOString()`; spoofed client `nowIso` is ignored.
- **Dataset-Scoped Cache Invalidation:** `DatasetScopedRouteCache` clears and recreates `InMemoryRouteCache` whenever `gatewayUrl`, `datasetId`, `artifactSha256`, or `coverageBbox` changes.
- **Provenance & Return-Compare Gates:** Fixed `compareReturnLoads()` in `packages/routing/src/engine.ts` to propagate `res.dataSourceKind` and `res.provenanceEvidence` per leg. Enforced strict `LIVE_PROVIDER` + `verified === true && trustAnchorVerified === true` + valid finite geometry gates in `route-map.tsx`, `overview.tsx`, `trip-gps.tsx`, and `/api/routing/demo` (`calculate` + `return-compare`, including full-geometry bbox checks).
- **Regression Tests & Separated Specs:** Split `tests/e2e/routing.spec.ts` into explicit offline fail-closed (always-run) and live TR+BG Valhalla (self-hosted runner) suites. Added `scripts/test-routing-demo-policy.mjs` (`6/6` PASS). Verified live `return-compare` (`HTTP 200`, `LIVE_PROVIDER`, `firstLegVerified: true`), session isolation (`S1=3`, `S2=0`, `global=3`, `serverDay=2026-12-30`), and `TR → BG` honesty (`unknownTollKm=724.09`, `completeTotalAmount=null`).

## [ROUTING-UNIFICATION-01](REAL_MAP_STANDARD.md) · 2026-12-30

Unified operational routing on draft PR #94 (`demo-rebuild-01`, previous green HEAD `1ab15d9`). Preserves PR #92 stacked dependency (`b1b0886`), branch protections, and production **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`).

- **Fixture Routing Eliminated from Runtime:** Removed `FixtureRoutingAdapter`, `FixtureTrafficProvider`, and `FixtureWeatherAdapter` from `apps/web/src/features/demo-workspace/routing.ts` and enforced permanent ban `no-fixture-routing-runtime` in `scripts/check-real-map-policy.mjs`.
- **Unified Server-Side Demo Routing (`/api/routing/demo`):** Reuses `TruckRoutingEngine`, `CustomRoutingAdapter`, `QuotaTracker`, and `InMemoryRouteCache` directly against rebuilt `freightos-valhalla-valhalla-gateway-1` (`127.0.0.1:18077`, exposing full `datasetVersion` + `artifactSha256` trust anchors). Wrapped geocoding with `apps/web/src/app/api/_lib/osm-geocoding-resolve.ts` (read-only `471,913`-entry TR+BG FTS5 SQLite index + triple `Latin ↔ Cyrillic ↔ OSM name:tr` aliases for all 27 BG provincial capitals). Enforces fail-closed `503 COVERAGE_METADATA_UNAVAILABLE`, `422 OUTSIDE_COVERAGE` (e.g. `Bursa → Munich → Lyon`), and full-geometry coverage validation.
- **Provenance & UI Fixes:** `route-map.tsx` now marks `FIXTURE_SYNTHETIC` only when geometry is actually synthetic (demo business records no longer label real OSM geometry as synthetic). Updated `routing-workspace.tsx` header (`Demo · Real Map & Routing`), presets (`R1–R6` TR+BG only), return defaults (`Bursa → İstanbul`), duration rounding (`formatDuration`), and corridor country tagging (`TR`, `BG`, `TR → BG`). Missing tolls remain `null` / `UNAVAILABLE` (never zero).
- **Live `/app/routes` & Tailscale HTTPS Verification:** Verified all 6 real corridors (`İstanbul → Bursa` `126.28 km`, `Düzce → Sakarya` `79.16 km`, `İstanbul → Ankara` `510.60 km`, `Bursa → İzmir` `336.51 km`, `İstanbul → Sofia` `724.09 km`, `Sofia → Plovdiv` `197.46 km`) with `LIVE_PROVIDER`, `trustAnchorVerified: true`, `22` HTTP `206` PMTiles responses, `Transfer to CPIE` (`197 km`), zero fixture banners, and isolated Tailscale HTTPS `:8443` (`https://desktop-n7hg9id.taila343e5.ts.net:8443/app/routes`, `LIVE_PROVIDER`, `8` PMTiles `206`).
- **Validation:** `pnpm check:real-map` (`0` violations), `pnpm --filter web build` PASS, `pnpm typecheck` (`12/12`), `pnpm lint` (`0` errors), `test-map-security.mjs` (`5/5`), `test-geocoding-contracts.mjs` (`12/12`), live-Valhalla Playwright (`routing.spec.ts`, `map-demo.spec.ts`, `sprint-045.spec.ts`: `10/10` PASS).
- **Hardware Resource Limits (17-Country EU):** Full priority EU corridor (`TR, BG, RS, RO, HU, AT, DE, FR, NL, BE, IT, CH, CZ, SK, SI, HR, PL`) requires `~70–90+ GiB` SSD and `16–32 GiB` RAM vs. current host (`15.2 GB` RAM / `3.83 GiB` Docker WSL2 / `50 GiB` free `D:`) — documented as `HARDWARE_STORAGE_CONSTRAINED`; `TR + BG` remains the largest safe verified region.

## [FINAL MAP CLOSURE](REAL_MAP_STANDARD.md) · 2026-12-30

Surgical closure pass on draft PR #94 (`demo-rebuild-01`, previous green HEAD `9d3ff45`). Preserves PR #92 dependency (`b1b0886`), branch protections, and production **NO-GO**.

- **Fail-Closed Coverage & Full Geometry Validation:** `POST /api/map-routing/demo` now fails closed (`503 COVERAGE_METADATA_UNAVAILABLE`) when active PMTiles or Valhalla `coverageBbox` metadata is missing, malformed, or disjoint, and validates **every coordinate vertex** of returned single-leg, multi-stop, combined, and cached geometries against the active intersection bbox (`422 ROUTE_GEOMETRY_OUTSIDE_COVERAGE`).
- **Tile Failure Overlay Suppression & Real Recovery:** `FreightOSMap.tsx` re-probes `/api/map-tiles/health` on retry (`retryNonce`), broadens error status matching (`404`/`429`/`5xx`/`Unexpected status`), and actively hides all route overlay layers and markers (`visibility: 'none'`, `data-route-overlays-hidden="true"`) on tile failure. Covered by `tests/e2e/map-demo.spec.ts` (`tile failure hides route overlays and retry recovers real map rendering`).
- **Bulgarian Latin/Cyrillic Search Aliases:** Added bidirectional `BG_CITY_ALIASES` expansion (`Sofia ↔ София`, `Plovdiv ↔ Пловдив`, `Svilengrad ↔ Свиленград`, and 27 additional corridor cities) inside `/api/map-geocoding` without altering the SQLite index schema.
- **Harness vs. Product UI Acceptance Distinction:** Documented explicitly in `docs/REAL_MAP_STANDARD.md` that `verify-81-provinces-tiles.mjs` is a **standalone MapLibre+PMTiles 81-province rendering harness**, while product UI acceptance of shared `FreightOSMap` is verified separately across `/`, `/map-demo`, `/app/overview`, `/app/fleet`, `/app/routes`, and `/admin` via `map-demo.spec.ts`, `verify-demo-workflows.mjs`, and `verify-cross-browser-cwv.mjs`.

## [DEMO-REBUILD-FIX-02](REAL_MAP_STANDARD.md) · 2026-12-30

Final acceptance pass on draft PR #94 (`demo-rebuild-01`, stacked on open PR #92 `b1b0886`). Production gate remains **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`).

- **TR + BG Vector Basemap Alignment:** Deduplicated TR+BG OSM PBF (`38` border duplicates removed) and built `tr-bg-omt-809e1980` (`turkey-bulgaria.pmtiles`, **`967.40 MiB`**, `581,197` tiles, `z0–z14`, bbox `[22.3, 35.8, 44.9, 44.3]`, `sha256: f01ccd1eb14d...`, Planetiler 0.12.0), matching active Valhalla `tr-bg-a1a01197-b21b0cb7` (`2,191` tiles, `1,328.0 MiB`). `POST /api/map-routing/demo` now enforces the strict intersection of active PMTiles and Valhalla `coverageBbox` (`422 BASEMAP_COVERAGE_MISMATCH`). Visually verified **`İstanbul → Sofia`** and **`Sofia → Plovdiv`** over real Bulgarian vector tiles.
- **Layout Stability (`CLS ≤ 0.1`):** Fixed `home-desktop` (`0.162 → 0.0041`), `home-mobile` (`0.0018`), `map-demo-desktop` (`0.6408 → 0.0837`), and `app-overview-desktop` (`0.439 → 0.0016`) via structural loading skeletons, fixed map/toolbar reservations, and `align-items: start` hero layout.
- **Real Mutating Demo Workflows & Strict Cross-Browser Acceptance:** Upgraded `verify-demo-workflows.mjs` to `8/8` mutating scenarios (homepage deduplicated route POST, fleet create+reload persistence, CPIE missing-toll/loss mutations, finance tabs, documents keyboard `tablist`, `/app/routes` `R1` real calculation+PMTiles, shipper role isolation, reset clears persisted vehicle). Upgraded `verify-cross-browser-cwv.mjs` to remove the `errorAlerts` escape hatch and require real canvas, PMTiles `206`, route `200`, `errorAlerts === 0`, and `route429 === 0` (`21/21` PASS across Chromium, Firefox, WebKit). Fixed duplicate homepage route POSTs via `showcaseRouteCache`/`showcaseInFlight` without weakening rate limits.
- **Geocoding Spatial Correctness:** Replaced priority-first `LIMIT 400` reverse lookup with true spatial-distance SQL ordering, country allowlist (`TR`, `BG`, `400 UNSUPPORTED_COUNTRY`), precision thresholds (`address ≤ 0.5 km`, `street ≤ 2 km`, `poi ≤ 5 km`, `settlement ≤ 80 km`), and distance-clustered ambiguity detection (`12/12` contract tests PASS). Documented Bulgarian Cyrillic primary settlement indexing limitation.
- **81-Province MVT v2 + Chromium Verification:** Upgraded `verify-81-provinces-tiles.mjs` with a spec-compliant MVT v2 protobuf wire-format decoder and real headless Chromium MapLibre GL JS `z=13` rendering with `gl.readPixels` sampling (`81/81` TR provinces decoded AND rendered, `12/12` districts, `3/3` BG cities, `314` HTTP `206` tiles, `7/7` TR+BG routing matrix).
- **Isolated Tailscale HTTPS Preview:** Exposed `https://desktop-n7hg9id.taila343e5.ts.net:8443 -> http://127.0.0.1:3200` (`tailnet only`, `MAP_TRUST_PROXY=true`) without disturbing existing `443 -> 127.0.0.1:3000` (`existingPort3000: 200`). Verified `tiles/health: 200`, `geocoding: 200`, `PMTiles Range: 206`, and `routing POST: 200`.
- **Open Blockers:** Commercial providers (`HERE_API_KEY`, `PTV_API_KEY`, Open-Meteo commercial approval), physical iOS/iPad testing (unexecuted), wider European PMTiles/Valhalla builds (`HARDWARE_STORAGE_CONSTRAINED`: ~`180+ GiB` SSD / `16–32 GiB` RAM required), BG Latin-alias settlement indexing.

## [DEMO-REBUILD-FIX-01](REAL_MAP_STANDARD.md) · 2026-12-30

Follow-up audit remediation on draft PR #94 (`demo-rebuild-01`, stacked on open PR #92 `b1b0886`). Production gate remains **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`).

- **CI Quality Failures Resolved:** Fixed all 5 failing E2E specs from run `52664415514` (`admin.spec.ts`, `localization-tr-en.spec.ts`, `sprint-02.spec.ts`, `sprint-045.spec.ts`, `workspace.spec.ts`) without weakening behavioral coverage. Restored hero `<Link href="/login">`, `#product` anchor, accessible mobile drawer selectors, WebGL failure fallback assertions, and full TR/EN/DE localization with zero marketing jargon.
- **Self-Hosted OSM FTS5 Geocoding:** Replaced 1,094-settlement JSON lookup with `471,913`-entry read-only SQLite FTS5 + 0.05° spatial-grid index (`geocoding.sqlite`, `155.7 MiB`, built via `infrastructure/geocoding/build_geocoding_index.py` using Geofabrik TR + BG PBFs with verified MD5s). Added `apps/web/src/app/api/_lib/map-paths.ts` to eliminate hardcoded Windows paths from portable runtime defaults. Verified `10/10` geocoding contract checks (streets, addresses, POIs, BG Sofia, ambiguous flag, empty/NaN/range `400`, London `404 OUTSIDE_COVERAGE`).
- **81-Province Real-Tile & Routing Verification:** Verified `81/81` provincial centers and `12/12` representative districts at `z=13` via HTTP `206` PMTiles vector tiles with decoded `transportation` layers, `10/10` real Valhalla routing matrix routes (`1.531 km` Düzce short street to `2,055.207 km` Edirne→Hakkâri, including waypoints and `VAN_3_5T`/`RIGID_18T`/`ARTIC_40T`), `14/14` city Chromium renders, and tile/routing failure recovery guards (basemap remains live with `7` HTTP `206` responses during simulated `503` routing outage). Fixed `DuzceSakaryaDemo` autocomplete dropdown re-opening after option click (`suppressSearchRef` + `Escape`).
- **Real Aerial Highway Video & Media Manifest:** Added verified Wikimedia Commons CC BY 2.0 real aerial highway video (`highway-aerial.{webm,mp4}` + `highway-aerial-poster.webp`, privacy-inspected full duration, `prefers-reduced-motion` poster fallback) to the hero and documented attribution in `docs/MEDIA_MANIFEST.md` and homepage footer.
- **Full-Stack Demo, Cross-Browser & CWV:** Verified `18/18` interactive workflow checks (`scripts/verify-demo-workflows.mjs`, including `/app/routes` interactive calculation with `1` canvas + `5` alternatives + `6` PMTiles `206` responses, shipper role isolation, and session reset). Verified `21/21` cross-browser matrix checks across **Chromium, Firefox, and WebKit** at `390×844`, `430×932`, `768×1024`, `1024×768`, `1440×900`, `1920×1080` + `/map-demo`. Homepage CWV: desktop `TTFB 9 ms`, `LCP 484 ms`, `CLS 0.0389`; mobile `TTFB 12 ms`, `LCP 336 ms`, `CLS 0.0001`.
- **Validation:** `pnpm check:real-map` PASS (`0` violations), `pnpm build` (`web` PASS), `pnpm typecheck` (`12/12`), `pnpm lint` (`0` errors, `3` `no-img-element` warnings), `pnpm test` (`259/259`), Python Valhalla (`16/16`), targeted live-map E2E (`24/24`), full CI-mirror `pnpm test:e2e` (`68 passed, 0 failed, 1 skipped`).
- **Open Blockers / Unexecuted:** Commercial routing/weather providers (`HERE_API_KEY`, `PTV_API_KEY`, Open-Meteo commercial license), physical iPad hardware testing (unexecuted), remote Tailscale `3200` preview exposure (existing `3000` Tailscale rule left undisturbed), and TR+BG cross-border Valhalla tile build (`tr-bg-a1a01197-b21b0cb7` currently building outside Git; EU-wide PMTiles expansion beyond TR remains constrained by host disk/RAM).

## [DEMO-REBUILD-01 + MAP-UNIFICATION-01](REAL_MAP_STANDARD.md) · 2026-12-30

Base: PR #92 verified HEAD `b1b0886ab8d6ef535f38c49e1f9e18999f2ff321` (`fix/registration-password-ux`). Production gate remains **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`).

- **Permanent Real-Map Policy:** Enforced via `docs/REAL_MAP_STANDARD.md`, `AGENTS.md`, `scripts/check-real-map-policy.mjs`, `package.json` (`check:real-map` + `lint`), and `.github/workflows/quality.yml`.
- **Nationwide Türkiye Vector Map:** Built and activated `turkey-omt-a1a01197` (`751.98 MiB`, `387,171` tiles, `z0–z14`, `openmaptiles` schema, SHA-256 `37585a8f9f7e2bf4...`, Geofabrik `turkey-latest.osm.pbf` MD5 verified) in `D:/FreightOS-map-data/` (outside Git). Verified HTTP `206 Partial Content` Range serving.
- **Self-Hosted Valhalla 3.9.3:** Restored `freightos-valhalla-valhalla-gateway-1` on loopback `127.0.0.1:18077` serving `turkey-probe-a1a01197` (`1,816` tiles, `12,396` toll prices, `377` gates, `10` bridges). Verified 7 nationwide truck routes (`Düzce→Sakarya`, `İstanbul→Ankara`, `Bursa→İzmir`, `Ankara→Samsun`, `Antalya→Konya`, `Gaziantep→Van`, `Edirne→Hakkâri`) and added self-hosted OSM search/reverse endpoint `/api/map-geocoding` (`1,094` indexed places, `81/81` provinces verified).
- **Fake-Map & AI-Media Elimination:** Removed `corridor-schematic.tsx`, `network-3d.tsx`, `admin/map.tsx`, AI-generated `freight-highway-*.webp`, `freight-terminal.webp`, and `europe-natural-earth.webp`. Unified `admin/maplibre-atlas.tsx`, `marketing/corridor-network.tsx`, and `DuzceSakaryaDemo.tsx` onto shared `FreightOSMap` (MapLibre GL JS + PMTiles).
- **Industrial Intelligence Public Rebuild & 21st.dev:** Rebuilt `SiteHeader` (adapted from 21st.dev Efferd `Header 3`, `id: 8971`), `TransitionPanel` (adapted from Motion Primitives `id: 1649` on existing `motion` v15), and `MarketingHome` with live real-map preview above the fold, role selector, workflow chain, and privacy-checked Unsplash photos (`docs/MEDIA_MANIFEST.md`, `docs/21ST_COMPONENT_MANIFEST.md`).
- **Validation:** `pnpm check:real-map` PASS (0 violations), `pnpm build` PASS, `pnpm typecheck` PASS, `pnpm lint` PASS (0 errors), `pnpm test` `259/259` PASS, Python Valhalla tests `16/16` OK, Playwright QA (`16` page/viewport checks, `168` HTTP `206` PMTiles responses, `13` HTTP `200` Valhalla route responses, `0` console/page errors, `0` overflow across `390/768/1024/1440/1920`).
- **Open Blockers / Unexecuted:** Commercial routing/weather providers (`HERE_API_KEY`, `PTV_API_KEY`, Open-Meteo commercial license), cross-border EU/BG Valhalla graph (`OUTSIDE_COVERAGE` for Sofia), Pexels video downloads (`BLOCKED_EXTERNAL_MEDIA_DOWNLOAD`), and physical iPad / remote Tailscale device testing remain unverified.

## Skydive · 2026-12-30 · NO-GO

PR #91 targets main. All three checks passed on 1109a1c. Later work needs its own checks and protected approval. The [tracker](MASTER_COMPLETION_TRACKER.md) separates pilot acceptance from production availability. Local HTTPS work stays outside the candidate.

## Skydive follow-up · 2026-12-29 · NO-GO

Follow-up through b453619 covers Kratos role creation, locale fallback, reservation rejection, accounting and stale export prevention. Production remains blocked. See [pilot evidence](MASTER_COMPLETION_TRACKER.md).


## 2026-12-29 · Skydive NO-GO

Independent review confirmed the fractional break fix. Protected approval, remaining core verification, security remediation and device acceptance are open. See [tracker](MASTER_COMPLETION_TRACKER.md).


## 2026-12-28 · [Skydive checkpoint](FINAL_COMPLETION_REPORT.md)

Local pilot running with synthetic transactions. Local browser sweep passed 55 routes and 37 functional assertions. Release and Skydive acceptance on hold.

## [SEC-01](security/SEC01.md) · 2026-12-21

The SEC-01 branch is ready for independent review. Release remains NO-GO while residual container advisories and signature readiness are open.

## [FINAL MOBILE QA REMEDIATION](audits/VIRTUAL-DEVICE-ACCEPTANCE-20261227.md) · 2026-12-27

`freightos_mobile_responsiveness_audit` dalı (taban `2826ee7`, push/merge yapılmadı) üzerinde **5/5 Android sanal cihaz** (`small_phone`, `medium_phone`, `flagship_phone`, `medium_tablet` + **`api37_latest` Android 17 / Chrome `149.0.7827.5`**) doğrulaması tamamlandı: **`55/55` tüm uygulama rotaları** (`0 px` taşma, `0` konsol/sayfa/HTTP hatası), **`1419` keşfedilen kontrol** (`34/35` işlevsel test PASS, `0` FAIL), sürücü portalı ayrılmış kamera/dosya yükleme (`320/390/430 px`, `ov: 0`, `VIEWER` RBAC `403`), `/app/documents` WAI-ARIA `tablist`/`tab`/`tabpanel` klavye gezintisi ve `23/23` hedefli E2E (`design-lock` `0%–0.55%`) **PASS**. Fiziksel iOS/Android ve macOS/Xcode Simulator (**BLOCKED**) ile üretim kapısı (`LIVE_DATA_PRODUCTION_GATE=false`, **NO-GO**) ayrı tutulmaktadır.

## [Finance Intelligence Center](FINANCE_CENTER_FINAL_ACCEPTANCE.md) · 2026-12-26

[PR #77](https://github.com/skairipa08/FreightOS/pull/77) (`feat/finance-intelligence-center`) integrates `origin/main` (`9d56a07`, Admin Console & Founder Analytics) with **49/49** PostgreSQL/PostGIS migrations. Following `51379d9` (Push `52104959055` & PR `52104964319` both `success`), the Final Cash Refund Accounting Fix adds migration `202612310004_payment_refunds_and_legacy_source`, immutable `DocumentInvoicePaymentRefund` records preserving both gross cash outflow and separate gross refund inflow (`totalRefundsReceived`/`totalRefundsPaid`), strict separation from erroneous payment reversals (`PAYMENT_HAS_REFUNDS`, `PAYMENT_ALREADY_REVERSED`), partial-refund replacement blocking, and auditable `POST /finance/invoices/:id/legacy-payments/resolve` (`sourceKind: 'LEGACY_RESOLVED'`, never resetting `paidAmount` or fabricating dates). Production release remains **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`).

## [PR-04](pilot-readiness/PR-04.md) · 2026-12-20

[Taslak #28](https://github.com/skairipa08/FreightOS/pull/28) PR-02 dalı üzerinde incelemede. PR-03 ile paylaşılan şemayı değiştirmedi. Saha doğrulaması ve canlı sağlayıcı izinleri bekleniyor.

## [PR-02](pilot-readiness/PR-02.md) · 2026-12-19

Güven Merkezi ve manuel doğrulama [#26](https://github.com/skairipa08/FreightOS/pull/26) ile PR-01 üzerinde incelemede. Hukuki onay, saklama politikası ve sağlayıcı hakları üretimi engelliyor.

## [PR-01](pilot-readiness/PR-01.md) · 2026-12-16

Pilot #25 includes #14 and corrected #15. The previous integration blockers are resolved. Review remains required.

## Sprint 11.5.3 · 2026-12-13

The web development baseline is [PR #13](https://github.com/skairipa08/FreightOS/pull/13) against Sprint 11.5.2. Main remains at Sprint 03. See the [gate report](SPRINT_11_5_3_REPORT.md), [progress](SPRINT_11_5_3_PROGRESS.md) and [feature evidence](FEATURE_STATUS.md).

- IMPLEMENTED — compact return-load comparisons, shared vehicle manifests, joint insertion screening and versioned changes to remaining stops.
- VERIFIED_LOCAL — Chromium fixtures and isolated PostgreSQL tests. The browser demo uses temporary data. Private workspace tests exercise the API.
- VERIFIED_CI — [Quality on fb99e25](https://github.com/skairipa08/FreightOS/actions/runs/49125724831) including PostGIS. Use the PR checks for the final revision.
- PARTIAL — vehicle coverage and operational validation. Production readiness and field validation remain unproven.
- BLOCKED_EXTERNAL_PROVIDER — live truck routes, restrictions, toll coverage and live environmental inputs.
- DEFERRED — large local benchmarks (DEFERRED_LOCAL_BENCHMARK).
- NOT_STARTED — Sprint 12. Explicit approval is required.

[Archived pre-Sprint 01 audit](PROJECT_STATUS_PRE_SPRINT_01.md)

## Sprint 11.5.4

Partner preview points to owner-approved f87048e. Windows changes are under review in PR #16. Main is unchanged. [Release notes](SPRINT_11_5_4_REPORT.md)

## Sprint 12 local integration

The local Marmara pilot is under review. Road restrictions and toll coverage remain partial. No production navigation or field calibration is claimed.

## Sprint 12 TomTom comparison

Development only. TomTom comparison uses the local Marmara gateway and the shared evaluation quota. Production access is disabled.

## Sprint 12 paired truck legs

Development only. Explicitly selected empty and loaded legs require continuous truck mode and checked axle inputs. Matching is limited to compatible city-only listings for the same user and vehicle for up to 15 minutes. Toll cost remains unknown and excludes profitability ranking. Field calibration is pending.

## Monetization v1 · 2026-12-16

Versioned pricing, organization terms, metering, administration and reporting are implemented for review. Launch, live collection and regulated services remain disabled. [Sprint report](MONETIZATION_V1_REPORT.md) · [Strategy](business/MONETIZATION_STRATEGY_v1.0.md) · [Inventory](../kaynaklar/MONETIZATION_v1.md)

## 2026-12-21 · [SEC-02](security/SEC02.md)

Stacked identity hardening adds enrolled-factor login, session rotation, database throttling and atomic driver exchanges. Independent review pending. Production remains NO-GO. See the [open findings](security/FINDINGS.md).

## 2026-12-22 · [SEC-02-FIX](security/SEC02_FIX.md)

PR #57 adds offline password screening, verified authenticator replacement, strict TOTP timing, explicit session activity and sensitive-role step-up. Independent acceptance pending. Production remains NO-GO.

## 2026-12-26 · [SEC-02-FIX-2](security/SEC02_FIX_2.md)

PR #57 addresses shared account throttling, personal MFA after membership removal and Unicode password bounds. Production remains NO-GO.

## 2026-12-26 · [SEC-02-FIX-3](security/SEC02_FIX_3.md)

Rebuilt PostGIS and Valhalla. Local Trivy confirmed 20 new High matches reduced to zero. Independent review and CI required. Release remains blocked.

## 2026-12-26 · [SEC-03](security/SEC03.md)

Tenant guard, cache and export changes ready for review. Local targeted checks passed. See the stacked PR for hosted CI.

## 2026-12-26 · [SEC-04](security/SEC04.md)

API and browser controls implemented on codex/sec-04. Local synthetic checks passed. Hosted outcomes and independent review are tracked on the stacked PR.

## 2026-12-26 · [SEC-05](security/SEC05.md)

Financial integrity changes await review on the SEC-04 stack. Isolated synthetic migration and restore verified. Release remains blocked.

## 2026-12-26 · [SEC-06](security/SEC06.md)

File security changes await owner review. Local ClamAV and isolated DB checks passed. Release remains blocked.

## 2026-12-27 · [SEC-07](security/SEC07.md)

Pilot marketplace integrity controls added. Production, payments and open trading remain NO-GO.

## 2026-12-27 · [SEC-08](security/SEC08.md)

GPS replay and public tracking controls added. External integrations and production remain NO-GO.

## 2026-12-27 · [SEC-09](security/SEC09.md)

Reference deployment hardened and isolated encrypted recovery exercised. Production remains NO-GO.

## 2026-12-27 · [SEC-10](security/SEC10.md)

Redacted alerts and restricted audit grants passed synthetic delivery and recovery tests. External on-call delivery remains blocked. Production remains NO-GO.

## 2026-12-27 · [SEC-11](security/FINAL_SECURITY_AUDIT.md)

Independent candidate review returned security NO-GO. Synthetic contracts passed. Expanded Semgrep failed and 55 image matches remain open. Production remains NO-GO.


## [ADMIN-01](ADMIN-01.md) · 2026-12-24

Draft PR #66 adds a tenant-scoped elevated console. Product coverage remains incomplete. Release gates unchanged.


## [ADMIN-01-FIX](ADMIN-01-FIX-REPORT.md) · 2026-12-25

Taslak PR #66 (`codex/admin-01`) üzerinde ADMIN-01 bağımsız inceleme bulguları kapatıldı. Derleme, tip denetimi, lint, 189 birim, 2 hedefli entegrasyon ve 2 admin Playwright E2E testi geçti. Yayın kapıları değiştirilmedi (`LIVE_DATA_PRODUCTION_GATE=false`).


## [ADMIN-02](ADMIN-02-REPORT.md) · 2026-12-25

PR #66 (`codex/admin-01`, `1f67edf`) üzerinden `codex/admin-02` dalında `A02-01..05` denetim bulguları ve paylaşılan veri/finansal temel tamamlandı. Yayın kapıları değiştirilmedi (`LIVE_DATA_PRODUCTION_GATE=false`).


## [ADMIN-03](ADMIN-03-REPORT.md) · 2026-12-25

PR #69 (`codex/admin-02`, `658d552`) üzerine yığılı `codex/admin-03` dalında `A03-01..09` ve Türkçe yönetim merkezi tamamlandı. Yayın kapıları değiştirilmedi (`LIVE_DATA_PRODUCTION_GATE=false`).


## [ADMIN-04](ADMIN-04-REPORT.md) · 2026-12-25

PR #70 (`codex/admin-03`, `b3d1ace`) üzerine yığılı `codex/admin-04` dalında `A04-01..07` ve MapLibre GL v5 coğrafi/FIE terminali tamamlandı. Yayın kapıları değiştirilmedi (`LIVE_DATA_PRODUCTION_GATE=false`).


## [ADMIN-05](ADMIN-05-REPORT.md) · 2026-12-25

`codex/admin-05` üzerinde tüm ADMIN-01..04 zincirinin bağımsız denetim kapanışı ve kanıt matrisi yayımlandı. `main` dalına birleştirme veya kapı aktivasyonu yapılmadı.


## [ADMIN-05-FIX](ADMIN-05-REPORT.md) · 2026-12-26

`codex/admin-05` (**PR #72**) üzerinde bağımsız yeniden denetim P0 bulguları (`F01..F05`) kapatıldı: `41/41` migration, `build`/`typecheck`/`lint` PASS, unit `192/192` + worker `3/3`, admin entegrasyon `7/7`, Playwright admin E2E `2/2`. PR #71 (`c48bc52`) ve PR #72 (`a0882a7`) Quality **2/2 `SUCCESS`**. `LIVE_DATA_PRODUCTION_GATE=false` · **Üretim/Pilot NO-GO**.


## [ADMIN-05-FIX2](ADMIN-05-REPORT.md) · 2026-12-26

`codex/admin-05` (**PR #72**) üzerinde **`F06..F10`** P0 denetim bulguları kapatıldı: `42/42` migration (`202612300002_admin_05_fix2`), `build`/`typecheck`/`lint` PASS, worker `3/3`, API unit `192/192`, admin entegrasyon `7/7`, Playwright admin E2E `2/2`, başlatıcı yaşam döngüsü PASS (`3000 DINLIYOR`). PR #72 (`1a957b3`) Quality **2/2 `SUCCESS`**. `LIVE_DATA_PRODUCTION_GATE=false` · **Üretim/Pilot NO-GO**.


## [ADMIN-05-FIX3](ADMIN-05-REPORT.md) · 2026-12-26

`codex/admin-05` (**PR #72**) üzerinde **`F11..F15`** kapatıldı: `42/42` migration eşitliği, `build`/`typecheck`/`lint` PASS, worker `3/3`, API unit `192/192`, entegrasyon `8/8` (`admin-05-fix`..`security` + `sprint-fix-04-closure`), Playwright admin E2E `2/2`, başlatıcı yaşam döngüsü PASS (`3000 DINLIYOR`). PR #72 (`0408305`) Quality **2/2 `SUCCESS`**. Canlı HERE/PTV yakalanmış yanıt doğrulaması: `BLOCKED_EXTERNAL_PROVIDER`. `LIVE_DATA_PRODUCTION_GATE=false` · **Üretim/Pilot NO-GO**.


## [ADMIN-05-FIX4](ADMIN-05-REPORT.md) · 2026-12-26

`codex/admin-05` (**PR #72**) üzerinde **`F16..F19`** kapatıldı: `CustomRoutingAdapter.calculateTruckLeg()` + `TruckRoutingEngine` gerçek köken/checksum/lisans doğrulaması ve `provenanceEvidence` kalıcılığı, `null` dâhil tam `selectedAlternativeId` eşitliği, `routeCalculateResponseSchema` onaylı `FIXTURE_SYNTHETIC` sözleşme fixture'ı (`BLOCKED_EXTERNAL_PROVIDER`). PR #72 (`7fe49e5`) Quality **2/2 `SUCCESS`**. `LIVE_DATA_PRODUCTION_GATE=false` · **Üretim/Pilot NO-GO**.


## [ADMIN-05-FIX5](ADMIN-05-REPORT.md) · 2026-12-26

`codex/admin-05` (**PR #72**) üzerinde **`F20..F22`** kapatıldı: `Config` → `CustomRoutingAdapter` out-of-band güven çıpaları ve genel lisans reddi, çok bacaklı `provenanceEvidence` tutarlılığı, `routeCalculateResponseSchema.safeParse()` + katı `selectedAlternativeId` denetimi. Doğrulama: `42/42` migration, `build`/`typecheck`/`lint` PASS, worker `3/3`, API unit `192/192`, entegrasyon `8/8` (`F01..F22`), Playwright admin E2E `2/2`, başlatıcı yaşam döngüsü PASS (`3000 DINLIYOR`). PR #72 (`1f5f0ed`) Quality **2/2 `SUCCESS`**. `LIVE_DATA_PRODUCTION_GATE=false` · **Üretim/Pilot NO-GO**.


## [ADMIN-05-FIX6](ADMIN-05-REPORT.md) · 2026-12-26

`codex/admin-05` (**PR #72**) üzerinde **`F23..F27`** kapatıldı: lisans allowlist bypass engeli, zorunlu üçlü güven çıpası (`gatewayIdentity`/`datasetId`/SHA-256 `datasetChecksum`), `/truck-routes` TOCTOU `datasetVersion`/SHA-256 bağ doğrulaması, SHA-256 zorunluluğu (MD5 yalnızca bilgilendirici), uzak HTTP/bearer-token engeli ve `.env.example` güncellemesi. PR #72 (`a5c8305`) Quality **2/2 `SUCCESS`**. `LIVE_DATA_PRODUCTION_GATE=false` · **Üretim/Pilot NO-GO**.


## [ADMIN-05-FIX7](ADMIN-05-REPORT.md) · 2026-12-26

`codex/admin-05` (**PR #72**) üzerinde **`F28..F31`** kapatıldı: `build_dataset.py` ve `gateway.py` gerçek değişmez `datasetVersion`, `/health` `osmSha256` ve kilitli `/truck-routes` yanıt sözleşmesi, `custom.ts` gerçek `osmSha256` doğrulaması ve katı `manifest`/`activePointer`/`health`/`route` `datasetVersion` eşitliği. PR #72 (`2314974`) Quality **2/2 `SUCCESS`**. `LIVE_DATA_PRODUCTION_GATE=false` · **Üretim/Pilot NO-GO**.


## [ADMIN-05-FIX8](ADMIN-05-REPORT.md) · 2026-12-26

`codex/admin-05` (**PR #72**) üzerinde **`F32..F34`** kapatıldı: `artifactFiles`/`artifactSha256` kanonik routing artifact bütünlük manifesti, aktivasyon/rollback/`reload()` gerçek bayt doğrulaması, güven çıpasının `artifactSha256` alanına bağlanması (kaynak `osmSha256` bilgilendirici) ve sıkı `health.datasetVersion` 4'lü eşitliği. PR #72 (`73174fe`) Quality **2/2 `SUCCESS`** (`51882132481`, `51882137726`). `LIVE_DATA_PRODUCTION_GATE=false` · **Üretim/Pilot NO-GO**.


## [ADMIN-05 · Phase A (F35..F38)](ADMIN-05-REPORT.md) · 2026-12-26

`codex/admin-05` (**PR #72**) üzerinde **`F35..F38`** kapatıldı: güvenli symlink/özel dosya reddeden artifact taraması, katı `mjolnir.tile_dir` doğrulaması, kanonik `is_relative_to()` dataset containment ve tam dokümantasyon senkronizasyonu (`4f45ef8` Quality **2/2 `SUCCESS`**: `51884096346`, `51884102793`). Python gateway (`stub actor`) **12/12 PASS**. `LIVE_DATA_PRODUCTION_GATE=false` · **Üretim/Pilot NO-GO**.


## [ADMIN-06 · Founder Analytics](ADMIN-06-REPORT.md) · 2026-12-26

`codex/admin-06-founder-analytics` (stacked draft **PR #73**, taban: **PR #72**) üzerinde `GET /api/v1/admin/founder-analytics`, `202612310001_admin_06_membership_history` (**43/43** migration) ve `/admin/analytics` (12 KPI, 12 SVG/CSS grafik, detay tabloları, öz-denetim, metodoloji) tamamlandı. `LIVE_DATA_PRODUCTION_GATE=false` · **Üretim/Pilot NO-GO**.


## [ADMIN-07 · Founder Analytics & Financial Command Center](ADMIN-07-REPORT.md) · 2026-12-26

`codex/admin-06-founder-analytics` (stacked draft **PR #73**) üzerinde ADMIN-06 bağımsız denetim bulguları (`A..E`) kapatıldı, `founder-analytics-v2` sözleşmesi ve 7 sekmeli executive `/admin/analytics` arayüzü (21st.dev `33507` desenleri + FreightOS tasarım token'ları) tamamlandı. İzole `freightos` DB boş (`NO_DATA`), **43/43** migration eşit, `LIVE_DATA_PRODUCTION_GATE=false` · **Üretim/Pilot NO-GO**.


## [ADMIN-08 · Final Birleşik Admin Konsolu](ADMIN-08-REPORT.md) · 2026-12-26

`codex/admin-final-console` (**PR #76**) dalında `ADMIN-01..08` zinciri konsolide edildi, **43/43** migration eşitliği korundu ve eski PR'lar (`#66`, `#69–#73`) kapatıldı. **ADMIN-08-FINAL-CLOSURE:** `operatingNetCashFlow` (`2800`/`3000` finansman giriş/geri ödemeleri ve nakit dışı dönüşümler hariç, toplam `cashFlow.netCashFlow` ve Hesap `1000` mutabakatı korunarak) SaaS `netBurnRate` / `runwayMonths` hesabına bağlandı; kurucu onayıyla PR #76 Quality CI sonrası `main` dalına squash-merge edilerek ADMIN-01..08 kapatılır. `LIVE_DATA_PRODUCTION_GATE=false` · **Üretim/Pilot NO-GO**.

## 2026-12-27 · [SEC-09.5](security/SEC095.md)

Combined main 6ae3079 with PR #84. Preserved financial and admin features. Caddy and owner prerequisites remain open. Production remains NO-GO.
