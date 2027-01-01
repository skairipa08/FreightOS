# Changelog

## 2027-01-01 · ZARVEKT-INTELLIGENCE-SCALE-01 · Wave 0 (PR #105 + PR #103 Entegrasyonu & F1–F9 Denetim Kapanışı)

Merged PR #105 (`622174e`), PR #103 (`dba557c`), and `origin/main` (`e8ac509`, PR #106) cleanly onto `feat/zarvekt-intel-wave0` while preserving `H-06` (`UNKNOWN` toll tax-basis protection) and `H-15` (`Europe/Istanbul` rollover). Closed all 9 external audit findings (`F1–F9`) with adversarial regression tests: bound `RouteEconomics` snapshot alternatives to authoritative server `RouteSnapshot` values with fail-closed `400 SNAPSHOT_INPUT_MISMATCH` and unverified client override blocking (`F1`/`F6`/`F9`), restored `OrganizationMembership` `EXISTS` predicates and `RepeatableRead` `404` checks in `trips.ts`/`vehicles.ts` raw SQL (`F2`/`F9`), decoupled fixed calendar-week (`UTC` / `Europe/Istanbul`) rollovers from weekly rest cycles and resolved `TR_KTY_M98` rolling-24h cooldown / `O(N^2)` micro-stepping (`F3`), replaced the silent 100-row cap in `finance-ledger.ts` with complete totals + `fleetPage`/`fleetLimit` pagination (`F4`), enforced positive currency + FX snapshot matching in `matching/economics.ts` and strict blank/negative/nonfinite distance rejection across `economics.ts`/`location.ts`/`return-loads.ts` (`F5`/`F9`), fixed `map-demo` `503` probe mismatch and classified all skipped tests in `docs/audits/WAVE0_SKIPPED_TESTS_CLASSIFICATION.md` (`F7`), and aligned `trips.ts`/`trust-verification.ts` document expiry cutoffs to `Europe/Istanbul` (`F8`). Verified full 13/13 Gate 1 checks (`lint`, `check:real-map`, `check:i18n`, `build`, `typecheck`, `test` 329/329, `format-tr`, Python 16/16, Security 11/11, `test:integration` 118/118 + 1 infra skip, `test:migration`, `test:e2e` 77/77 + 3 infra skips, `test:e2e:backend` 17/17) and Gate 2 independent reviews/challenger (`PASS`). Marked `REVIEW_REQUIRED` (`TR-ONLY-01`, `ZARVEKT`, `NO-GO`, `LIVE_DATA_PRODUCTION_GATE=false`, `PILOT_OPERATIONAL_DOCUMENTS_ENABLED=false`).

## 2027-01-01 · [ZARVEKT-DEEP-HARDENING-01](audits/ZARVEKT_DEEP_HARDENING_01_REPORT.md) (WP1–WP8 Deep Hardening & 1–250 Fleet Performance)

Completed 8-package hardening campaign on `feat/zarvekt-deep-hardening-01` (baseline `8415ee9`, rebased onto `5b94978` PR #104). Closed 22 verified findings (`H-01..H-22`: 1 P0, 15 P1, 5 P2, 1 P3), including P0 infinite loop on 90h fortnightly driving limit in `packages/routing/src/driver-hours.ts` (`H-16`), financial/FX/AdBlue/unknown-empty-km/tax-basis guards (`H-01..H-06`), `Europe/Istanbul` `2026-12-31→2027-01-01` calendar rollover helpers and `validFrom`/tariff expiry checks (`H-07..H-13`, `H-15`), bounded LRU route caches with `structuredClone` (`H-14`), mobile `/pricing` keyboard scrollregion (`H-17`), customer-facing `/app/jobs` branding cleanup (`H-18`), and WP6 query optimizations cutting 250-vehicle `trips_overview` `p50` `199.08→22.50 ms` (`-88.7%`), `vehicles` `p50` `119.03→22.91 ms` (`-80.8%`), guard DB calls `8→7`, and `finance_overview` payload `184,793→101,093` bytes (`-45.3%`) (`H-19..H-22`). Added golden/property unit tests, rollover unit tests, WP1/WP4/WP7 integration suites, and `scripts/benchmark-hardening-fleets.cjs`. Preserved `TR-ONLY-01`, `ZARVEKT`, production **NO-GO**, `LIVE_DATA_PRODUCTION_GATE=false`, and `PILOT_OPERATIONAL_DOCUMENTS_ENABLED=false`.

## 2026-12-31 · [ROUTE-ECONOMICS-FIX-02](FEATURE_STATUS.md) (Resmî 2027 KGM/YİD Kaynak Doğrulaması, Sunucu Tarafı Geçerlilik/Provenance ve Europe/Istanbul Geçişleri)

`2026-12-31T20:03:06Z` (`23:03 TRT`) tarihinde `kgm.gov.tr/Sayfalar/KGM/SiteTr/Otoyollar/UcretlerYeni.aspx` üzerinden 20 resmî KGM/YİD PDF'nin `01/01/2027 Saat 00:00'dan itibaren geçerlidir` ve `KDV dahil` olarak **aynı `2026Gecis_Ucret/` adreslerinde yerinde güncellendiği** (`2027Gecis_Ucret/` `HTTP 404`) doğrulandı. Tarihsel 2026 SHA-256 özetleri (`TURKISH_AUTHORIZED_TARIFF_SOURCES_2026`, `matrixIngested: true`, `effectiveTo: '2026-12-31'`) korunurken 2027 kaynakları (`TURKISH_AUTHORIZED_TARIFF_SOURCES_2027`, `KGM_2027_01`/`BOT_2027_01`, `checkedUntil: '2027-01-01'`, `effectiveTo: null`, `matrixIngested: false`) ve 4 köprü tarifesi (`TURKISH_BRIDGE_TARIFFS_2027_VERIFIED`) ayrı kaydedildi; tam gişe matrisi yeniden içe aktarılana kadar 2027 geçişleri `PARTIAL` / fail-closed tutulur. `dataSourceKind` varsayılanı `'LIVE_PROVIDER'` → `'UNAVAILABLE'` yapıldı; güvenilir sunucu provenance (`trustedProvenanceByAltId` / tenant-kapsamlı `snapshotId`) olmadan doğrulanmış öneri üretilmez. Tarife geçerliliği `Europe/Istanbul` saat diliminde gerçek gişe geçiş zamanlarında (`tollCrossingTimesIso`) sunucu tarafından türetilir ve çelişen istemci iddiaları HTTP uçlarında `400 CONFLICTING_TARIFF_VALIDITY_CLAIM` ile reddedilir. Yakıt/mola sapması (`fuelDetourMinutes`/`fuelDetourCostTry`) çift sayım engelli ve eksik maliyet fail-closed olacak şekilde entegre edildi. `TR-ONLY-01`, `ZARVEKT`, tenant izolasyonu ve üretim `NO-GO` (`LIVE_DATA_PRODUCTION_GATE=false`) korundu.

## 2026-12-31 · [SEC-IMAGE-CLOSURE-01](security/SEC09_RELEASE_BLOCKERS.md) (Caddy/PostGIS/ClamAV Remediation & CI Provenance)

Added `infrastructure/deploy/Dockerfile.caddy` (pinned Caddy `v2.11.9` commit `0d98caea58f794f88e709b1bef2880996a471bca` with verified tarball SHA-256, `golang:1.27.5-alpine3.25`, `alpine:3.25.1`, `GOSUMDB=sum.golang.org` upgrades for `smallstep/certificates@v0.31.0`, `klauspost/compress@v1.21.0`, and `golang.org/x/net@v0.65.0`, non-root `USER 1000:1000`), removing all 22 Caddy HIGH CVEs. Enforced `sqlite-libs>=3.54.1-r2` in `Dockerfile.postgis` (fixing `CVE-2026-154739`/`CVE-2026-154740` alongside Go `1.27.5` `gosu`). Wired `Dockerfile.caddy` into `compose.production.yaml`, `infrastructure/corporate/compose.yaml`, `runtime-smoke.py`, `scan-images.sh`, `image-gate.py`, and `rc03.unit.test.ts`; updated stale Debian digest in `scripts/security/testcontainers-interrupt.cjs`. Cleared all stale exceptions in `scripts/security/image-dispositions.json` (`matches: []`, `expires_utc: 2027-01-15` unchanged). Added `scripts/security/write-provenance-manifest.py` and least-privilege `attest-provenance` job in `.github/workflows/security.yml` using SHA-pinned `actions/attest-build-provenance@v4.2.2` (`push-to-registry: false`). Preserved `TR-ONLY-01`, `ZARVEKT`, production **NO-GO**, and disabled live-data/document gates.

## 2026-12-31 · [ZARVEKT-INFRA-CONSOLIDATION-01](ZARVEKT_EDGE.md) (Alt Ağ Çakışması, Fail-Closed NO-GO ve E2E 503 Kapanışı)

`FOS_INGRESS_PREFIX` varsayılanı kaldırılıp zorunlu (`:?`) yapıldı; `zarvekt-demo` (`172.30.251`), `zarvekt-staging` (`172.30.252`), `zarvekt-production` (`172.30.253`) ve `recovery-drill.py` (`172.30.250`) benzersiz `/24` alt ağlarına ayrıldı. `compose.production.yaml` (`disabled-edge`, `Caddyfile.closed`, loopback bind, sabit `LIVE_DATA_PRODUCTION_GATE: "false"`, `PILOT_OPERATIONAL_DOCUMENTS_ENABLED: "false"`) ve `start-service.sh` yanlış Compose çağrısında dahi fail-closed `NO-GO` olacak şekilde sertleştirildi. `tests/e2e/trust.spec.ts` `/api/public-status` (`503`) sözleşmesine güncellendi ve `rc03.unit.test.ts` ortam izolasyon testleriyle genişletildi.

## 2026-12-31 · [ZARVEKT-INFRA-CLOSURE](ZARVEKT_EDGE.md) (Alan Adı, İzole Tanıtım, SEO ve Kapalı Ortam Birleştirmesi)

`fe469b9` ve taslak PR #99 (`5fe9ddd`) güncel `main` (`f51337b`, `FUEL-INTELLIGENCE-01`) ile birleştirildi; çakışan Caddy/env/doküman şablonları tekilleştirildi. İzole Türkçe statik kurumsal tanıtım (`infrastructure/corporate/`), kapalı ortam katmanları (`compose.no-go.yaml` + `Caddyfile.closed` + `zarvekt-{production,staging,demo}.env.example`), Cloudflare DNS BIND şablonu (`infrastructure/deploy/cloudflare-dns-zarvekt.bind`), sayfa bazlı canonical URL (`apps/web/src/lib/seo.ts`, `robots.ts`, `sitemap.ts`, `opengraph-image.tsx`), özel yollar için `noindex`/`X-Robots-Tag` ve sterilize edilmiş `/api/public-status` + `/status.json` eklendi. Repository ruleset `30139330` aktif olarak düzeltildi; savunmasız Caddy imajı (`v2.11.9` HIGH CVE'ler) üretim kapısından (`--release`) engelli kaldı.

## 2026-12-31 · FUEL-INTELLIGENCE-01 (Türkiye Yakıt Zekâsı ve Denetim Kapanışı)

6 denetim bulgusu kapatıldı (bilinmeyen park/dinlenme/geçiş maliyeti `FULL` ve `netProfitTry` engeli, pozitif `tollFreeEvidence: 'VERIFIED_ZERO_TOLL'` kanıtı, varsayılan %50 sapma yerine gerçek Valhalla `approachKm`/`approachMinutes` ölçümü ve tüm sürüş limitleri, `RouteEconomicsPanel` üzerinde `departureAtIso` yerel tarih + canlı `SmartRestPlanResponse` beslemesi, doğrulanmamış/sentetik rotaların önerilen sıralamadan hariç tutulması). Gerçek OSM `1.200` istasyon kataloğu (`81` il, `ODbL-1.0`), `planFuelStops()`, `reconcileFuelExpenses()`, `/api/fuel-intelligence`, `GET /api/v1/routing/fuel-stations`, `POST /api/v1/routing/fuel-plan`, `POST /api/v1/routing/fuel-reconcile`, `SEC03_MATRIX.tsv`, `FreightOSMap` yakıt işaretçileri ve `FuelIntelligencePanel` eklendi.

## 2026-12-31 · ROUTE-ECONOMICS-01 (Rota Ekonomisi ve SMART-REST Denetim Kapanışı)

`SMART-REST-01` denetim bulguları kapatıldı (`reachabilityStatus`, iteratif yeniden planlama, hedef/araç kısıtı/ADR fail-closed korumalı Valhalla sapma ölçümü, veri seti kapsamlı önbellek + `AtomicDemoQuotaCoordinator` + provenance doğrulama, örneklemesiz tam geometri `TR-ONLY-01`, `TR_KTY_M98` kayan 24 saat sınırı, çift sayım ve kısmi CPIE yükseltme engeli). Yetkili 20 KGM/YİD 2026 tarife kaydı (`tr-toll-tariffs.ts`), `Decimal` güvenli `compareRouteEconomics()`, `/api/route-economics`, `/api/v1/routing/economics/compare`, `/api/v1/routing/tariffs/tr`, `SEC03_MATRIX.tsv` ve `RouteEconomicsPanel` eklendi.

## 2026-12-31 · SMART-REST-01 (Türkiye Nationwide Intelligent Rest Planning)

Added nationwide Turkish OSM truck parking & rest catalog (`895` facilities, `71` provinces, `ODbL-1.0`), verified `TR_KTY_M98` driving/rest ruleset, deterministic `planSmartRestStops()` engine, bounded/cached SSRF-safe `createValhallaDetourMeasurer()`, `/api/rest-plan`, `GET /api/v1/routing/rest-facilities`, `POST /api/v1/routing/rest-plan`, MapLibre `rest_recommended`/`rest_alternative` markers, `SmartRestPanel`, and workflow integrations across routing, drivers, fleet, planning, trips, and `/driver/[token]`. Live occupancy and fees remain honestly `UNAVAILABLE` / `UNKNOWN`. Retained unexpired `minimumReleaseAgeExclude` pins in `pnpm-workspace.yaml` (`2027-01-01T21:53Z` / `2027-01-04T22:06Z`).

## 2026-12-31 · LEGACY-CLOSURE-01 (Historical Debt & Documentation Reconciliation)

Reconciled `MASTER_COMPLETION_TRACKER`, `FEATURE_STATUS`, `PROJECT_STATUS`, `ROADMAP`, `SKYDIVE_EXTERNAL_BLOCKERS`, `PRODUCTION_READINESS_CHECKLIST`, security reports (`FINAL_SECURITY_AUDIT`, `SEC095`, `REPOSITORY_POLICY`, `main-ruleset.json`), `AGENTS.md`, and `AGENT_HANDOFF.md` against `main` (`e5cfea5`). Audited PR #87 (superseded) and 19 unmerged remote branches (no missing required changes). Preserved all security gates (`minimumReleaseAge: 10080`, `trustPolicy: no-downgrade`, `blockExoticSubdeps: true`, `2027-01-15` expiry), ZARVEKT branding, Türkiye-only scope (`TR-ONLY-01`), and production **NO-GO**.

## 2026-12-31 · ZARVEKT Customer-Facing Brand

Replaced customer-facing `FreightOS` display branding with centralized `ZARVEKT` (`BRAND_CONFIG` in `packages/contracts/src/brand.ts` and `icon.svg`) across marketing, metadata/Open Graph, navigation/footer, admin, carrier/shipper/Solo/demo workspaces, driver portal, tracking, legal titles, password policy (`zarvekt` added alongside `freightos`), assistant, mail subjects (TR/EN/DE), SMS previews, OpenAPI title, PDF/CMR exports, and Excel templates/workbooks (`ZARVEKT-*.xlsx`). Preserved internal package names, API routes, schemas, cookies, storage keys, headers, env vars, legal document versions, and historical records.

## 2026-12-30 · Skydive

Configure recurring schedules and country pairs, reject unknown zones and remove the preset approval rate.

Require explicit driver choice, consent, matching credentials and partner visibility. Clear stale compliance results and identify overdue renewals. Add browser coverage for direct requests, bid history, documents, vehicle capacity, per-kilometre costs and invoice aging. Preserve missing distances as unavailable.

## 2026-12-28 · [Skydive checkpoint](FINAL_COMPLETION_REPORT.md)

Provision PostGIS for isolated pilots, verify recovery membership links and clean up failed setup.

## [SEC-01](security/SEC01.md) · 2026-12-21

Pinned workflow Actions, added security checks and SBOMs, hardened XLSX intake and pinned container inputs. Verified isolated image migration, readiness and backup/restore.

## [Final Mobile QA Remediation](audits/VIRTUAL-DEVICE-ACCEPTANCE-20261227.md) · 2026-12-27

Sürücü portalında kamera çekimi (`capture="environment"`, yalnızca görsel) ile dosya/PDF seçimi (`capture` yok, PDF + görsel) ayrıldı ve gizli dosya girdisinden kaynaklanan `+32 px` yatay taşma giderildi (`320/390/430 px` `0 px`). `/app/documents` sekmeleri WAI-ARIA `role="tablist"` / `role="tab"` / `aria-selected` / `role="tabpanel"` ve `ArrowLeft/ArrowRight/Home/End` klavye gezintisine taşındı. `api37_latest` (**Android 17 / Chrome `149.0.7827.5`**) ve `exhaustive-functional-qa.mjs` ile **55/55 tüm uygulama rotaları** (`1419` keşfedilen kontrol, `34/35` işlevsel test PASS, `0` FAIL) doğrulandı; `small_phone` RAM alt sınırı (`1536 → 2560 MB`, misafir `2468 MB`, `nproc: 2`) ve Play Store hesapsız Chrome güncelleme kısıtı belgelendi. `LIVE_DATA_PRODUCTION_GATE=false` · **NO-GO**.

## [Mobile Acceptance Final Closure](audits/MOBILE-ACCEPTANCE-20261227.md) · 2026-12-27

Mobil/tablet duyarlılık, `viewport-fit=cover` / Safe Area, `66 px` tablet rayı, kaydırılabilir opak kenar çubuğu, `320 px` erişilebilir `TR/EN/DE` dil seçici, `16 px` mobil girdiler, CMR/Uyuşmazlıklar taşma düzeltmesi, Türkçe `İ/I` uyumlu komut paleti boş durumu, `/pricing` `NaN` koruması, sürücü portalı form/dosya koruması ve `DataPortabilityService.processExportJob` single-flight + monoton `attempts` fencing-token + sürümlü arşiv + stale kurtarma düzeltmesi tamamlandı. Kalıcı `tests/e2e/mobile-acceptance.spec.ts`, `scripts/mobile-cross-browser.mjs` ve kontrol matrisi eklendi. `LIVE_DATA_PRODUCTION_GATE=false` · **NO-GO**.

## [Finance Intelligence Center · Final Cash Refund Accounting Fix](FINANCE_CENTER_FINAL_ACCEPTANCE.md) · 2026-12-27

PR #77 (`feat/finance-intelligence-center`, `51379d9` üzerine, **49.** migration: `202612310004_payment_refunds_and_legacy_source`): Değişmez `DocumentInvoicePaymentRefund` defteri eklendi; gerçek nakit iadeleri orijinal ödeme çıkışını silmeden ayrı brüt nakit girişi (`totalRefundsReceived` / `totalRefundsPaid`) olarak raporlanır. Hatalı kayıt terslemesi (`PATCH .../reversal`) yalnızca iadesiz ödemelerde izin verir (`409 PAYMENT_HAS_REFUNDS`). Tarihsiz eski ödemeler (`legacyUndatedPaid`) için `POST /finance/invoices/:id/legacy-payments/resolve` (`sourceKind: 'LEGACY_RESOLVED'`, zorunlu tarih ve aktif kanıt belgesi) eklendi. `LIVE_DATA_PRODUCTION_GATE=false` · **NO-GO**.

## [Finance Intelligence Center · Final P0 Muhasebe Denetimi](FINANCE_CENTER_FINAL_ACCEPTANCE.md) · 2026-12-27

PR #77 (`feat/finance-intelligence-center`, `9c29417` üzerine, yeni migration yok — **48** migration): Ödemesi veya aktif alacak dekontu bulunan `VOIDED` faturaların doğrudan yenilenmesi fail-closed engellendi (`ORIGINAL_HAS_ACTIVE_CREDIT_NOTES`, `ORIGINAL_INVOICE_HAS_PAYMENTS`). `validateCorrectionAllocations` ile `CREDIT_NOTE` ve `REPLACEMENT_INVOICE` için simetrik tahsis-modu, toplam mutabakatı, `tripId`/`freightId` sahipliği ve kümülatif sefer alacak limiti uygulandı. `OperationsStore.write` `SELECT ... FOR UPDATE` altında Prisma 6 `P2010` (`40001`/`40P01`) yeniden denemesini ekledi (`[201, 409]` yarış testi). `pnpm audit --prod --audit-level=low`: `0` açık. `LIVE_DATA_PRODUCTION_GATE=false` · **NO-GO**.

## [Finance Intelligence Center](FINANCE_CENTER_FINAL_ACCEPTANCE.md) · 2026-12-26

PR #77 (`feat/finance-intelligence-center`) ile Filo Finansı, Gönderici Finansı, FreightOS Value Ledger, `DocumentInvoicePayment` ödeme defteri, davet edilebilir `ACCOUNTANT` rolü ve 5 yeni migration (`202612260001..0003`, `202612310002_value_ledger_active_unique`, `202612310003_trusted_baseline_and_corrections`) eklendi; `origin/main` (`9d56a07`, Admin Console & 9 migration) ile birleştirildi (toplam **48** migration). Final denetim düzeltmeleri: `Document.verifiedAmount/Currency/TaxBasis` + `DocumentLink`, kalıcı `originalInvoiceId`/`correction*`/`baselineDocumentId`, `RECONCILED_IMMUTABLE` + atomik `/correct`, tahsis fallback engeli, birebir rezervasyon/taşıyıcı bağı ve rezervasyonsuz ilanların `PLANNED_OPPORTUNITY` ayrımı. `unzipper@0.12.5` (0 high, 1 moderate `uuid@8.3.2`). `LIVE_DATA_PRODUCTION_GATE=false` · **NO-GO**.
## [MAP-01-FIX-03](MAP_01_INDEPENDENT_AUDIT_TR.md) · 2026-12-26

4 odaklı denetim bulgusu kapatıldı: bağımsız PMTiles/Valhalla hazır oluş kontrolü (`?probe=1`), bozuk ara nokta/kopuk bacak birleştirmeyi reddeden katı rota geometrisi bütünlüğü (`validateContinuousLineCoords`, `splitValidLineSegments`, `joinContinuousLegs`, `422 DISCONNECTED_MULTI_STOP_GEOMETRY`) ve sürekli geometri yokken oynatma kilidi, şema+hostname+port tam CSRF origin doğrulaması (`MAP_TRUST_PROXY=true` güven sınırı notu), strict `0 <= ageMs <= 90_000` GPS tazelik kontrolü ve sunucu `receivedAt` damgası. Minimal hedefli doğrulama (`15/15` map birim, `6/6` API birim, hedefli eslint ve `web typecheck`) **PASS**. Üretim kapıları **NO-GO**.

## [MAP-01-FIX-02](MAP_01_INDEPENDENT_AUDIT_TR.md) · 2026-12-26

Bağımsız PR #68 denetim bulguları kapatıldı: `tests/e2e/map-demo.spec.ts` 4 bağımsız teste bölündü (gövde ortası `test.skip` kaldırıldı), `overview.tsx` ve `trip-gps.tsx` yetkili `RouteSnapshot` geometrilerini haritaya aktarıp eksikte açık `UNAVAILABLE` gösterecek şekilde güncellendi, `OperationsDataMap` canlı GPS yokken `'live'` rozeti yerine `'info'`/`'warning'` tonuna geçirildi, `map-security.ts` güvenilen proxy sınırı (`MAP_TRUST_PROXY`) ve `PROCESS_LOCAL` kapsamıyla sertleştirildi, `build_vector_tiles.py` Planetiler `0.12.0` digest'ine sabitlenip `compact`+`ram` ve disk ön kontrolü eklendi, PMTiles Range uç noktasında sürümlü `?v=<sha12>` `immutable` / `active.pmtiles` `must-revalidate` önbellekleme (`409`/`If-Range`) uygulandı. Somut kabul listesi ve rota fallback spesifikasyonu eklendi. Üretim kapıları **NO-GO**.

## [MAP-01](MAP_01_INDEPENDENT_AUDIT_TR.md) · 2026-12-25

Self-hosted **OpenStreetMap → Planetiler → PMTiles** vektör harita altyapısı (Düzce–Sakarya `z0–z15`, 12.028 tile, `18,99 MiB`, Marmara/Türkiye genişletilebilir), HTTP Range sunucusu (`/api/map-tiles/[file]`), loopback Valhalla 3.9.3 demo proxy (`/api/map-routing/demo`), birleşik `FreightOSMap` (2D/3D, gerçek OSM 3D bina ekstrüzyonları, Türkçe SIL OFL glif etiketler, lazy-loaded Three.js 3D TIR oynatımı) ve `/map-demo` rotası eklendi. Eski SVG `route-map.tsx` ve `/turkey-roads.geojson` tabanlı `pilot-map.tsx` birleşik vektör haritaya taşındı; `overview.tsx`, `fleet.tsx` ve `trips.tsx` entegre edildi. Üretim kapıları **NO-GO**.

## [Sprint 01–11 FINAL](audits/FINAL-INTEGRATION-20261221.md) · 2026-12-21

PR #44–#54 ile denetim (`MAIN-AUDIT`), CI kör noktası ve önbellek izolasyonu düzeltmesi (`01-FIX`), yerel Windows başlatıcı doğrulaması (`LOCAL-SYNC`), canlı veri kaynak matrisi (`LD-07A`), KGM kapalı yol/araç kısıt fail-closed (`LD-07B`), istasyon yakıt doğrulama ve ikmal sıralaması (`LD-07C`), park/sınır bekleme (`LD-07D`), Türkçe `<html lang="tr">` ve `format-tr.ts` (`UI-TR`), DST uyumlu idempotent düzenli yükler (`REC-01`), pilot-kapalı sürücü/araç pazaryeri (`DRV-01`) ve `RULE_BASED_LOCAL` Türkçe destek asistanı (`OPS-01`) eklendi. `LIVE_DATA_PRODUCTION_GATE=false` · **NO-GO**.

## [PR-04](pilot-readiness/PR-04.md) · 2026-12-20

Gelir ve gider defteri, fiş ve HGS referansları, fatura payları, sefer mutabakatı ve çoklu yük sonuçları genişletildi. Nakit hareketlerinin pilot kârına katılması ve eski onayın düzeltme sonrası geçerli görünmesi giderildi.

## [PR-02](pilot-readiness/PR-02.md) · 2026-12-19

Dört ek veritabanı geçişi, değiştirilemeyen politika kayıtları, izin yönetimi, Güven Merkezi, veri talebi takibi, iki aşamalı yönetici doğrulaması ve pazaryeri erişim kontrolleri eklendi.

## [PR-01](pilot-readiness/PR-01.md) · 2026-12-16

Integrated refused-delivery redirects and assigned drivers. Preserved billing limits and fixed staged membership reads.

## Sprint 11.5.3 · 2026-12-13

Fixed two Playwright regressions by opening Cost comparison and checking the visible heading and both leg labels. Windows start and stop now prefer the stabilization worktree with the original 11.5 branch as fallback. Archived the original status audit. No product, schema, dataset or dependency changes.

## 2026-12-08

- Initialized the web workspace and architecture documentation.
- Added marketing routes, responsive demo shell, operational overview, marketplace listing interactions and shipment status editing.
- Added local demo persistence, theme and partial language switching.

## Sprint 11.5.4

Added a Windows preview installer and launcher with per-profile data and rollback. Developer scripts now use their own checkout. [Release notes](SPRINT_11_5_4_REPORT.md)

## Sprint 12 local integration

Corrected Turkish axle tariff classes, filtered restricted crossings and added optional per-route measurements. CPIE proposal evidence now includes only unique trips with usable target observations and uses decimal arithmetic.

## Sprint 12 TomTom comparison

Added an isolated truck comparison with section-level warnings and fixed solo tractor selection.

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

Added a registered-controller permission snapshot and membership, cache, export and RLS regression fixtures.

## 2026-12-26 · [SEC-04](security/SEC04.md)

Bounded API requests and errors, isolated provider redirects and enabled per-request browser CSP. No visual changes intended.

## 2026-12-26 · [SEC-05](security/SEC05.md)

Routed spreadsheet amounts through CPIE and the ledger, validated FX evidence and customer scope, and hardened concurrent payment replay. No pricing change.

## 2026-12-26 · [SEC-06](security/SEC06.md)

Added rescan enforcement, scoped export retries, spreadsheet and static image limits, integrity checks and a pinned scanner regression.

## 2026-12-27 · [SEC-07](security/SEC07.md)

Protected commercial revisions and booking evidence, rechecked both parties, added actor quotas, scoped replay checks and human review signals.

## 2026-12-27 · [SEC-08](security/SEC08.md)

Added per-trip replay metadata, tracking redaction, bounded provider reads, traffic and route validation, tenant cache checks and outbound relay signatures.

## 2026-12-27 · [SEC-09](security/SEC09.md)

Added deployment file secrets, non-root limits, private probes and authenticated backup with an isolated CI recovery drill.

## 2026-12-27 · [SEC-10](security/SEC10.md)

Redacted alerts and restricted audit grants passed synthetic delivery and recovery tests. External on-call delivery remains blocked. Production remains NO-GO.

## 2026-12-27 · [SEC-11](security/FINAL_SECURITY_AUDIT.md)

Independent candidate review returned security NO-GO. Synthetic contracts passed. Expanded Semgrep failed and 55 image matches remain open. Production remains NO-GO.


## [ADMIN-01](ADMIN-01.md) · 2026-12-24

Added /admin, an isolated synthetic preview, two admin read/export paths, category review and the 202612240001_admin_fie migration.


## [ADMIN-01-FIX](ADMIN-01-FIX-REPORT.md) · 2026-12-25

`202612250001_admin_fie_fix` ile değişmez gözlem anlık görüntüleri (`fie_observation_snapshots_v2`), idempotent yaşam döngüsü olayları (`fie_lifecycle_events_v2`), artımlı `fie_daily_rollup_v2`, kademeli silme yayılımı ve `fie_dictionary_history_v2` eklendi. 14 kategori / 128 alt kategorili Türkçe ürün taksonomisi (`fie-taxonomy.ts`), çevrimdışı TÜİK/Eurostat/KGM adaptörleri (`fie-public-adapters.ts`), ayrı yetkili platform geneli `k >= 5` + fark korumalı analitik (`GET /api/v1/admin/platform-overview`), rızalı GPS okuma (`GET /api/v1/admin/gps-observations`) ve `İlan / Ton` geçişli yönlü harita/arayüz tamamlandı.


## [ADMIN-02](ADMIN-02-REPORT.md) · 2026-12-25

`202612260001_admin_02_foundation` ileri migration'ı ile `A02-01..A02-05` P0 bulguları kapatıldı: değişmez `ADVERTISED`/`REVISED`/`REVERSAL` olay tarihçesi, kanıtlı ağırlık / `startedAt` kaldırma, aşama ve metrik bazında `k >= 5` + gizlilik bütçesi (`platform_privacy_audit_v2`), tek kovalı durable outbox (`fie_rollup_outbox_v2`, `fie_refresh_bucket_v3`) ve gerçek günlük taneli `fie_bucket_rollup_v3`. Paylaşılan alan olayları, çift taraflı FreightOS kurumsal finans defteri, `Prisma.Decimal` SaaS metrik motoru, araç/treyler/elleçleme ayrımı ve veri kalitesi API'leri eklendi.


## [ADMIN-03](ADMIN-03-REPORT.md) · 2026-12-25

`202612270001_admin_03_management` ile `A03-01..09` kapatıldı: ayrı en az ayrıcalıklı yetkiler (`admin-auth.ts`), tekil kurum/kullanıcı SaaS metrikleri ve modellenmiş etiketler, DB commit anında dengeli çift taraflı yevmiye/dönem kilidi/ertelenmiş gelir planı/fatura tablosu, otomatik `LIVE_TRANSACTIONAL` alan olayı tetikleyicileri, advisory-lock `FieOutboxWorker`, eski miktar temizliği ve serbest metin gizlilik engeli. Türkçe yönetim çalışma alanları (`Simülatör`, `Kararlar`, `Raporlar`, `profiles-360`, hedefler, öneriler, özellik istekleri, kayıtlı görünümler) ve kalıcı `http://localhost:3009/admin` başlatıcısı (`START_ADMIN.cmd`) eklendi.


## [ADMIN-04](ADMIN-04-REPORT.md) · 2026-12-25

`202612280001_admin_04_geospatial` ile `A04-01..07` kapatıldı: ana FreightOS köküne güvenli `START_ADMIN.cmd`/`STOP_ADMIN.cmd`/`STATUS_ADMIN.cmd` kuruldu, `FreightBid`/`TransportBooking`/`Trip`/`ServiceMeterEvent` otomatik olay yakalama eklendi, adil FIFO çok partili outbox işçisi devreye alındı, `cash_date` açılış nakit ve `2400` alacaklı ertelenmiş gelir düzeltildi, kilitli dönem satır mutasyon kilidi ve kiracı izole öneriler eklendi. Ücretli tile API'siz **MapLibre GL v5** (`3D`, `Marmara/TR/AB`, KGM 2026 köprü/gişe, çift ekran sync) ve `admin-geospatial.ts` API'leri tamamlandı.


## [ADMIN-05](ADMIN-05-REPORT.md) · 2026-12-25

Bağımsız denetim kapanışı: `202612290001_admin_05_audit_closure` (`OLD`/`NEW` dönem kilidi, ilişkili `is_demo`/`is_test` olay yayılımı), `SAVEPOINT` korumalı outbox kurtarma, ardışık ay süreklilik kontrollü `signals` ve tam seri UI tahmin koruması, regex doğrulamalı `cpie-calibration`, `LIMIT + 1` doğru `truncated` bayrağı, gerçek `RouteSnapshot` planlı segment okuması ve güçlendirilmiş başlatıcı PID/env doğrulaması. Karar: **Yerel Admin = Koşullu GO**, **Üretim/Pilot = NO-GO**.


## [ADMIN-05-FIX](ADMIN-05-REPORT.md) · 2026-12-26

Bağımsız yeniden denetim P0 bulguları (`F01..F05`) kapatıldı: `202612300001_admin_05_fix` (`ade_env_is_test_v1()`, `is_demo`/`is_test`/`is_admin` tetikleyici yayılımı, `fie_purge_expired_retention_v1()`), `admin-reconciliation.ts` ortak Decimal mutabakat/kalibrasyon yolu ve idempotent `POST /api/v1/admin/corporate-finance/recognize-deferred` (`2400 -> 4000`), gerçek `>= 3` noktalı `RouteSnapshot` GeoJSON segmentleri ile `maplibre-atlas.tsx` `Gerçek Rota` / isteğe bağlı `Şematik OD (karayolu değildir)` ayrımı, en son kapalı ayda bitme ve `FRESH`/`STALE` kalp atışı kontrollü `signals` + `data-quality`, platform kapsamında `page > 1` engeli + tüm etkin filtrelerin `filter_hash` özeti + ayrı `truncated`/`hasSuppressedData` hesabı ve `admin-05-fix.integration.test.ts` (7/7 admin entegrasyon PASS, 41/41 migration).


## [ADMIN-05-FIX2](ADMIN-05-REPORT.md) · 2026-12-26

İkinci bağımsız denetim P0 bulguları (`F06..F10`) kapatıldı: `202612300002_admin_05_fix2` (`fie_evt_retention_expired_idx`, `FOR UPDATE SKIP LOCKED` sınırlı `fie_purge_expired_retention_v2(200)`), `admin-reconciliation.ts` zorunlu/normalize gerçekleşen para birimi (`missingCurrency`), `admin-geospatial.ts` `LIVE_PROVIDER` (`HERE`/`PTV_LOGISTICS`/`CUSTOM`) + `VERIFIED_TRUCK_ROUTE` + collinear/koordinat denetimi, `database.ts` `withAppEnvOption` + `operations-store.ts` `set_config` + `POST /admin/domain-events` `ade_env_is_test_v1()`, `FieOutboxWorker.tick()` otomatik retention purge ve temiz kurtarma turunda `last_error = NULL` temizliği (42/42 migration, 7/7 entegrasyon, 2/2 admin E2E, `1a957b3` Quality 2/2 `SUCCESS`).


## [ADMIN-05-FIX3](ADMIN-05-REPORT.md) · 2026-12-26

Üçüncü bağımsız denetim bulguları (`F11..F15`) kapatıldı: `@freightos/contracts` `financeCurrency` çift taraflı doğrulama (`unsupportedCurrency`), `verifyCustomGatewayProvenance()` ve `CUSTOM`'ın doğrulanana kadar harita geometrisinden hariç tutulması, `RouteSnapshot`/`responseSnapshot`/`selectedAlternativeId` tam eşitlik ve sessiz fallback yasağı, tükenmiş (`attempts >= 5`) ve gecikmeli (`next_attempt_at > now()`) `FAILED` outbox satırlarında hata koruma, `withAppEnvOption()` çakışan `freightos.app_env` temizliği ve `%20` kodlaması (42/42 migration, 8/8 entegrasyon, 2/2 admin E2E, `0408305` Quality 2/2 `SUCCESS`).


## [ADMIN-05-FIX4](ADMIN-05-REPORT.md) · 2026-12-26

Dördüncü bağımsız denetim bulguları (`F16..F19`) kapatıldı: `CustomRoutingAdapter.calculateTruckLeg()` çalışma zamanı köken/checksum/lisans doğrulaması (`osmMd5Verified=true` tek başına reddedildi), `routeProvenanceEvidenceSchema` ile `provenanceEvidence` kalıcılığı, `TruckRoutingEngine` fail-closed `UNAVAILABLE` durumu, `null` dâhil tam `selectedAlternativeId` eşitliği + belirsizlik reddi ve `routeCalculateResponseSchema.parse()` onaylı `FIXTURE_SYNTHETIC` sözleşme fixture'ı (42/42 migration, 8/8 entegrasyon, 2/2 admin E2E, `7fe49e5` Quality 2/2 `SUCCESS`).


## [ADMIN-05-FIX5](ADMIN-05-REPORT.md) · 2026-12-26

Beşinci bağımsız denetim bulguları (`F20..F22`) kapatıldı: `config.ts`/`routing.ts` üzerinden `CustomRoutingAdapter` out-of-band güven çıpaları (`CUSTOM_ROUTING_EXPECTED_*`) ve genel lisans reddi, `routeLegSchema.provenanceEvidence` ile çok bacaklı veri seti değişimi reddi (`MULTI_LEG_PROVENANCE_MISMATCH`), `routeCalculateResponseSchema.safeParse()` ve eksik/boş/yanlış tipli `selectedAlternativeId` reddi (42/42 migration, 8/8 entegrasyon `F01..F22`, 2/2 admin E2E, `1f5f0ed` Quality 2/2 `SUCCESS`).


## [ADMIN-05-FIX6](ADMIN-05-REPORT.md) · 2026-12-26

Altıncı bağımsız denetim bulguları (`F23..F27`) kapatıldı: `CUSTOM_ROUTING_ALLOWED_LICENSES` sabit lisans kaydına kesişim ve `CONFIGURED_LICENSE_NOT_PERMITTED` reddi, `expectedDatasetId` dâhil üçlü güven çıpası zorunluluğu (gerçek `RoutingService` testi), `/truck-routes` ↔ `/health`+`/provenance` TOCTOU `datasetId`/`SHA-256`/`datasetVersion` bağ doğrulaması, 64-hex SHA-256 zorunluluğu (MD5 yalnızca bilgilendirici), uzak HTTP/bearer-token engeli (`allowInsecureLoopback` varsayılan `false`) ve `.env.example` güncellemesi (42/42 migration, 10 hedefli paket 29/29 alt test, 2/2 admin E2E, `a5c8305` Quality 2/2 `SUCCESS`).


## [ADMIN-05-FIX7](ADMIN-05-REPORT.md) · 2026-12-26

Yedinci bağımsız denetim bulguları (`F28..F31`) kapatıldı: `build_dataset.py` ve `gateway.py` değişmez `datasetVersion`, `/health` `osmSha256` ve kilitli `/truck-routes` (`datasetId`/`datasetVersion`/`datasetSha256`) sözleşmesi, `custom.ts` gerçek `osmSha256` alanı doğrulaması ve katı `datasetVersion` eşitliği (`manifest`/`activePointer`/`health`/`route`), Python gateway `11/11` ve stub-actor HTTP `gateway.py` → `CustomRoutingAdapter` testi (`2314974` Quality 2/2 `SUCCESS`).


## [ADMIN-05-FIX8](ADMIN-05-REPORT.md) · 2026-12-26

Sekizinci bağımsız denetim bulguları (`F32..F34`) kapatıldı: kanonik routing artifact SHA-256 manifesti (`artifactFiles`, `artifactSha256`), aktivasyon/rollback/`reload()` gerçek dosya baytı doğrulaması, güven çıpasının `artifactSha256` alanına bağlanması (`osmSha256` bilgilendirici), sıkı `health.datasetVersion` 4'lü eşitliği (`73174fe` Quality **2/2 `SUCCESS`**).


## [ADMIN-05 · Phase A (F35..F38)](ADMIN-05-REPORT.md) · 2026-12-26

`F35..F38` kapatıldı: `build_dataset.py` symlink/özel dosya reddeden `_scan_dir_safe`, `gateway.py` katı `mjolnir.tile_dir` doğrulaması, paylaşılan kanonik `resolve_contained_dataset_dir()` (`is_relative_to`) ve `73174fe` CI bağlantılarıyla tam dokümantasyon senkronizasyonu (Python gateway `12/12 PASS`, `4f45ef8` Quality **2/2 `SUCCESS`**).


## [ADMIN-06 · Founder Analytics](ADMIN-06-REPORT.md) · 2026-12-26

`codex/admin-06-founder-analytics` (**stacked draft PR #73**) ile değişmez `admin_membership_history_v1` (43. migration), çift-yetkili/MFA korumalı `GET /api/v1/admin/founder-analytics` (`Prisma.Decimal` tam para birimi izolasyonu, GMV/kurucu fonlaması ayrımı, `ServiceMeterEvent`/`SupplierBill` çift sayım engeli) ve `/admin/analytics` (12 KPI, 12 sıfır-bağımlılıklı SVG/CSS grafik, detay tabloları, öz-denetim, metodoloji) eklendi.


## [ADMIN-07 · Founder Analytics & Financial Command Center](ADMIN-07-REPORT.md) · 2026-12-26

`codex/admin-06-founder-analytics` (**PR #73**) üzerinde `founder-analytics-v2` API (`environment`, `NO_DATA`, üyelik/segment `reconciliation`, `yoy`, `profitability.waterfall`, `revenue.bySource`/`byCustomer`, `expenses.bySupplier`/`paidVsUnpaid`/`byMonthByAccount`, `otherCurrenciesBreakdown`, `cohortRetention`, `newVsReturning`, `churnByMonth`) ve 21st.dev (`id 33507`) uyarlı 7 sekmeli `/admin/analytics` arayüzü tamamlandı.


## [ADMIN-08 · Final Birleşik Admin Konsolu](ADMIN-08-REPORT.md) · 2026-12-26

`codex/admin-final-console` dalıyla `ADMIN-01..07` zinciri konsolide edildi; `/admin` tek birleşik kenar çubuklu konsola (10 gerçek modül, mobil çekmece, lazy-loaded 7 sekmeli `FounderAnalyticsView`, `/admin/analytics` sorgu korumalı yönlendirmesi) dönüştürüldü. `35.56%` vs `44.23%` faaliyet marjı paydaları (`marginReconciliation`), `qtd` karşılaştırması ve `financialReconciliation` (`Prisma.Decimal`) değişmezleri eklendi.

## [ADMIN-08-FIX · Bağımsız Denetim Düzeltmeleri](ADMIN-08-REPORT.md) · 2026-12-26

`codex/admin-final-console` (**PR #76**) üzerinde segment/gelir/gider filtre tutarlılığı, filtrelenmemiş şirket geneli SaaS birim ekonomisi, para biriminden bağımsız `activePaidOrgs`/`freeOrgs`, bağımsız Hesap `1000` defter bakiyesi + `cash_date IS NULL` mutabakatı (`formulaIdentities` vs `independentReconciliations`), üyelik geçmişinde dahili admin dışlama, ön yüz yükleme/ağ-hatası bayat veri koruması ve `admin-dev.ps1` doğrudan Chrome başlatma tamamlandı. PR `#66` (`codex/admin-01`) **PR #76** lehine kapatıldı.

## [ADMIN-08-FIX2 · Final Bağımsız Denetim](ADMIN-08-REPORT.md) · 2026-12-26

`computeSaasMetrics()` aylık normalizasyonu (`periodMonths`, `MONTHLY_NORMALIZED`), `COMPANY_WIDE` birim ekonomisi kapsamı, `PLATFORM_WIDE` nakit akışı ve çok kurumlu iade tekilleştirmesi, `scripts/test-database.cjs` CI entegrasyon test kaydı (`RUN_DB_INTEGRATION_TESTS=true`), özel tarih aralığı bekleme durumu, `userTotals` dahili admin dışlama hizalaması, test fikstür temizliği, `admin-dev.ps1` `/freightos` DB adı doğrulaması ve mutabakat dokümantasyonu tamamlandı.

## [ADMIN-08-FINAL-CLOSURE · Faaliyet Bazlı Burn Rate & Kapanış](ADMIN-08-REPORT.md) · 2026-12-26

`admin-founder-analytics.ts` içinde fiş bazlı `entry_cash` CTE ile `2800`/`3000` finansman girişleri ve geri ödemeleri `operatingNetCashFlow` hesabından ayrıştırıldı; SaaS `netBurnRate` ve `runwayMonths` finansman kaynaklı nakit girişiyle maskelenmeyecek şekilde güncellendi (`cashFlow.netCashFlow` ve Hesap `1000` mutabakatı korundu). `GBP` regresyon testi eklendi; PR #76 kurucu onayıyla `main` dalına squash-merge edilmek üzere kapatıldı (`LIVE_DATA_PRODUCTION_GATE=false`).

## [Finance Center · İkinci Bağımsız Denetim Düzeltmeleri (PR #77)](FINANCE_CENTER_FINAL_ACCEPTANCE.md) · 2026-12-27

`POST /api/v1/documents/:id/verify` ve `DocumentView` üzerinde `verifiedAmount`/`verifiedCurrency`/`verifiedTaxBasis` yazımı, serileştirmesi, RBAC/kategori/`DocumentLink.entityKind` doğrulaması ve yeni sürüm yüklemede (`uploadVersion`) tüm doğrulama alanlarının sıfırlanması tamamlandı. Tek yetkili `resolveNetPayableForShipmentCost` ile `CREDIT_NOTE` (`1.200 − 200 = 1.000`) muhasebesi, yenilemesiz `VOIDED`/`CANCELLED` faturaların dışlanması ve `VOIDED` + aktif `REPLACEMENT_INVOICE` mutabakatı tüm görünümlere, bütçelere ve Value Ledger'a uygulandı. `upsertShipmentCost` üzerinde rezervasyon yaşam döngüsü mükerrer kayıt önlemi, `RECONCILED` `carrierName` kilidi ve fail-closed karşı taraf doğrulaması (`INVOICE_COUNTERPARTY_REQUIRED`) eklendi. Yeni migration gerekmedi (`48/48` korundu).

## [Finance Center · Final Integrity Fix (PR #77)](FINANCE_CENTER_FINAL_ACCEPTANCE.md) · 2026-12-27

Düzeltme faturası (`CREDIT_NOTE` / `REPLACEMENT_INVOICE`) oluşturma akışı API/UI sözleşmesine ve arayüze (`originalInvoiceId`, `isCreditNote`, `bookingId`, `carrierOrgId`) taşındı. `computeCorrectedInvoiceBalance` ile birleşik borç/alacak bakiyesi (`1.200 − 200 = 1.000`, `450` ödeme sonrası `550`) hem fatura ödeme/durum hem nakit akışı/yaşlandırma modüllerine uygulandı. Belge sürüm güncelleme, doğrulama düşürme ve fatura iptali `VERIFIED` Value Ledger kayıtlarını atomik olarak tersler; `monthlyRoi` canlı kanıt yeniden doğrulaması ve çapraz kaynak çakışma engeli eklendi. Gönderici Excel/PDF ihracı `overview` uygunluk kurallarıyla eşitlendi (`eligibilityStatus`). Özel çalışma alanında finansal belge doğrulama UI, Gönderici satır içi fatura bağlama, tam TR/EN/DE yerelleştirme ve `exceljs@4.4.0 > uuid: 11.1.1` (**0 bilinen üretim güvenlik açığı**) tamamlandı.

## 2026-12-27 · [SEC-09.5](security/SEC095.md)

Combined main 6ae3079 with PR #84. Preserved financial and admin features. Caddy and owner prerequisites remain open. Production remains NO-GO.
