# ZARVEKT-DEEP-HARDENING-01 — Bulgular Kayıt Defteri (P0–P3)

- **Taban SHA:** `8415ee9` (başlangıç, PR #102 — `SEC-IMAGE-CLOSURE-01`), rebase sonrası **`5b94978`** (`origin/main`, PR #104 — `SEC-IMAGE-CLOSURE-01-FIX`)
- **Commit zinciri (rebase sonrası):** `594c8ad` (WP2), `58599bd` (WP3), `4ef983c` (WP1/WP5/WP4/WP7), `71699e8` (WP6), `2764245` (test kaydı + lint temizliği)
- **Dal:** `feat/zarvekt-deep-hardening-01`
- **İzole çalışma ağacı:** `D:/FreightOS-Worktrees/zarvekt-deep-hardening-01`
- **İzole altyapı:** Docker PostGIS `zarvekt-hardening-db` (`127.0.0.1:55441/freightos`), `zarvekt-hardening-db-test` (`127.0.0.1:55442/freightos_test`), API `127.0.0.1:3411`, Web `127.0.0.1:3410`
- **Yayın kapısı:** **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`, `PILOT_OPERATIONAL_DOCUMENTS_ENABLED=false`)
- **Kapsam & marka:** `TR-ONLY-01`, `ZARVEKT`
- **Kota izleme durumu:** `QUOTA_MONITORING_UNSUPPORTED` (`agy` CLI kurulu değil, `/usage` kullanıcı komutudur; sahte kota okuması üretilmedi, her iş paketi sonrası güvenli checkpoint commit oluşturulur.)
- **Açık çakışma notu:** PR #103 (`feat/route-economics-fix-02`, `dba557c`) 2027 KGM/BOT tarife doğrulaması ve `Europe/Istanbul` kontrolleri üzerinde açık; doğrudan ezilmez, yalnızca gerekli çelişkisiz sertleştirmeler belgelenerek uygulanır.

## Öncelikli Bulgu Tablosu

| ID | Öncelik | Paket | Dosya / Bileşen | Bulgu Özeti | Durum | Doğrulama |
|---|---|---|---|---|---|---|
| H-01 | P1 | WP2 | `packages/matching/src/economics.ts:130-165` | Mevcut `MarketEstimate` yeniden kullanımında para birimi (`currency === targetCurrency`) ve döviz dönüşümü doğrulanmadan `listing.terms.price` ile farklı para birimindeki kâr/maliyet alanları karıştırılabiliyor. | KAPATILDI | `hardening-financial-algorithm.unit.test.ts` PASS |
| H-02 | P1 | WP2 | `packages/matching/src/economics.ts:445-455` | `buildLegLines` içinde `ADBLUE` `L` birimi için sabit `0.015 L/km` sihirli katsayısı kullanılıyor; yakıt tüketimi/oranı bilinmiyorken uydurma AdBlue miktarı üretiliyor. | KAPATILDI | `hardening-financial-algorithm.unit.test.ts` PASS |
| H-03 | P1 | WP2 | `packages/matching/src/economics.ts:629` | `evaluateReturnLoadEconomics` içinde `baseline.emptyKm` eksikse sessizce `'0'` varsayılıyor (bilinmeyen sıfır olamaz kuralı). | KAPATILDI | `hardening-financial-algorithm.unit.test.ts` PASS |
| H-04 | P1 | WP2 | `packages/cpie/src/re07-intelligence.ts:300` | `rankDeterministicActions` kur aramasında `validSource(r.source, fx.day)` ve `rate > 0` doğrulaması yapılmıyor; süresi dolmuş veya sıfır/negatif kurla sıralama yapılabiliyor. | KAPATILDI | `hardening-financial-algorithm.unit.test.ts` PASS |
| H-05 | P1 | WP2 | `apps/api/src/finance-fx.ts:158-165` | `FinanceFxResolver.convert()` açık `explicitExchange` kaydında `validSource` ve `rate > 0` kontrolü yapmıyor. | KAPATILDI | `hardening-financial-algorithm.unit.test.ts` PASS |
| H-06 | P1 | WP2 | `packages/routing/src/route-economics.ts:115-117` | `tollTaxBasis === 'UNKNOWN'` iken `tollForEconomicTotal` brüt/belirsiz tutarı net maliyetlerle toplayarak `hasAllCore=true` (`FULL`) üretebiliyor. | KAPATILDI | `hardening-financial-algorithm.unit.test.ts` PASS |
| H-07 | P1 | WP3 | `apps/api/src/billing-policy.ts:40,148,199` | `usage()` dönemi `Europe/Istanbul` yerine UTC (`toISOString().slice(0,7)`) kullanıyor; `31 Ara 21:00Z–23:59Z` aralığı `2027-01` yerine `2026-12` yazılıyor. `activate`/`protectSolo` enjekte `now` yerine `new Date()` kullanıyor. | KAPATILDI | `istanbul-time.ts` + `hardening-rollover-2027.unit.test.ts` PASS |
| H-08 | P1 | WP3 | `apps/api/src/authorization.ts:87` | Her istekte `billingUsage` sayacı UTC ayı ile artıyor; yılbaşı TRT penceresinde (`21:00Z–23:59Z`) yanlış döneme (`2026-12`) yazılıyor. | KAPATILDI | `istanbulPeriod()` PASS |
| H-09 | P1 | WP3 | `apps/api/src/billing.ts:384` | SMS kota sayacı UTC ayı kullanıyor (`Europe/Istanbul` değil). | KAPATILDI | `istanbulPeriod(now)` PASS |
| H-10 | P1 | WP3 | `apps/api/src/unit-economics.ts:99,266` | `recordMeterEvent` ve `computeUnitEconomics` dönem anahtarını UTC ile hesaplıyor (`Europe/Istanbul` değil). | KAPATILDI | `istanbulPeriod()` + `unit-economics.unit.test.ts` PASS |
| H-11 | P1 | WP3 | `packages/documents/src/requirements-engine.ts:189-231` | `evaluateRequirementRules` içinde `doc.validFrom` hiç kontrol edilmiyor; geçerlilik başlangıcı gelecekte olan belge (`2027-01-01`) `2026-12-31` tarihinde `VERIFIED` sayılabiliyor. | KAPATILDI | `hardening-rollover-2027.unit.test.ts` + `documents.unit.test.ts` PASS |
| H-12 | P1 | WP3 | `apps/api/src/document-reconciliation.ts:750,1079,1566` | Fatura vadesi (`todayUtc`) ve varsayılan ödeme tarihi `Europe/Istanbul` yerine UTC ile hesaplanıyor. | KAPATILDI | `istanbulDate()` PASS |
| H-13 | P2 | WP3 | `apps/api/src/admin-founder-analytics.ts`, `admin-geospatial.ts`, `cmr.ts`, `document-requirements.ts`, `finance-intelligence-rules.ts` | Dönem/gün pencereleri UTC ile hesaplanıyor; `Europe/Istanbul` gece yarısı geçişlerinde gün/ay/yıl kayması oluşuyor. | KAPATILDI | `hardening-rollover-2027.unit.test.ts` PASS |
| H-14 | P2 | WP6/WP4 | `apps/api/src/routing-cache.ts:11,19-34` & `packages/routing/src/engine.ts:109` | `TenantRouteCache.l1` ve `InMemoryRouteCache` sınırsız boyutlu `Map` (bellek büyümesi riski) ve `TenantRouteCache.get()` `structuredClone()` kullanmadığı için dönen nesne mutasyonu önbelleği kirletebiliyor. | KAPATILDI | LRU sınırı + `structuredClone` eklendi; `hardening-resilience.integration.test.ts` PASS |
| H-15 | P1 | WP3 | `packages/routing/src/route-economics.ts:38,54-58` | Varsayılan `effectiveDateIso` UTC kullanıyor; ayrıca çağıran `tollTariffValidity: 'VALID'` gönderirse `2027-01-01` için `2026` tarife süre aşımı ezilebiliyor (**PR #103 ile minimal çakışmasız düzeltme**). | KAPATILDI | `route-economics.unit.test.ts` + `hardening-rollover-2027.unit.test.ts` PASS |
| H-16 | P0 | WP3 | `packages/routing/src/driver-hours.ts:249-307` | `simulateDriverHours` 90 saatlik iki haftalık (fortnightly) sürüş sınırına ulaşıldığında haftalık dinlenme sonrası `weeklyDrive` sıfırlanıyor ancak `fortnightlyDrive` hiç yuvarlanmıyor; `while (remainingSegDrive > 0)` **sonsuz döngüye (API DoS/OOM)** giriyor! | KAPATILDI | `hardening-rollover-2027.unit.test.ts` + `routing.time-env.unit.test.ts` PASS |
| H-17 | P2 | WP5 | `apps/web/src/app/pricing/page.tsx:202` | Mobil (`390x844`) fiyatlandırma karşılaştırma tablosu kaydırma alanı klavyeyle odaklanamıyordu (Axe WCAG 2.1 AA serious: `scrollable-region-focusable`). | KAPATILDI | `tabIndex={0} role="region" aria-label=...` eklendi; `mobile:recheck-H17` Axe 0 ihlal |
| H-18 | P3 | WP5 | `apps/web/src/features/private-workspace/consolidation-preset-sandbox.tsx:45-53` | Müşteriye görünür `/app/jobs` ekranında iç paket adı (`@freightos/matching`) ve ham fonksiyon adı (`occupancy()`) yer alıyordu. | KAPATILDI | `ZARVEKT` ve anlaşılır metinle değiştirildi; `mobile:recheck-H18` sızıntı yok |
| H-19 | P1 | WP6 | `apps/api/src/trips.ts:139-250` | `GET /api/v1/trips/overview` her çağrıda 19 ayrı SQL sorgusu (6 `vehicle.count`, 3 `document.count`, 3 `trip.count` dahil) ve tekrarlı ilişkili alt sorgular çalıştırıyor; 250 araçlık sentetik filoda `p50=199.08 ms`, `p95=270.10 ms` seviyesine çıkıyor. | KAPATILDI | `WITH busy` CTE + `FILTER` toplulaştırması ile 19→10 sorgu (`dbCallsPerReq` 25→15), 250 araçta `p50 199.08→22.50 ms` (−88.7%), `p95 270.10→25.04 ms` (−90.7%) |
| H-20 | P1 | WP6 | `apps/api/src/vehicles.ts:85-120` | `GET /api/v1/vehicles` metrik hesaplaması için 6 ayrı `vehicle.count`/`aggregate` sorgusu çalıştırıyor; 250 araçta `p50=119.03 ms`, `p95=128.03 ms`. | KAPATILDI | `WITH busy` CTE + `FILTER` toplulaştırması ile `dbCallsPerReq` 14→8, 250 araçta `p50 119.03→22.91 ms` (−80.8%), `p95 128.03→25.38 ms` (−80.2%) |
| H-21 | P2 | WP6 | `apps/api/src/authorization.ts:88-120` | `OrganizationGuard` her yetkili API isteğinde seri `billingUsage.upsert` + `recordMeterEvent` (`findUnique` + `create`) ile 3 ardışık DB gidiş-dönüşü yapıyor. | KAPATILDI | `Promise.all` + `serviceMeterEvent.createMany({ skipDuplicates: true })` ile 2 paralel yazım; liste uçlarında `dbCallsPerReq` 8→7, `drivers` `p50 22.05→17.21 ms` |
| H-22 | P2 | WP6 | `apps/api/src/finance-ledger.ts:328-385`, `apps/api/src/billing-report.ts:18` | `finance/overview` tüm `COMPLETED` seferlerin `snapshot` ve JSON detaylarını sınırsız yüklüyor (300 seferde 184.8 KB); `billing-report.ts` gereksiz kolonları da çekiyor. | KAPATILDI | Mutabakatsız seferler yalnızca `count()`, mutabakatlı seferler deterministik `deliveredAt DESC` ve `fleet` listesi `100` ile sınırlandı (toplamlar %100 eksiksiz); 300 seferde yanıt boyutu `184,793→101,093` bayt (−45.3%); `billing-report.ts` dar `select` |

## WP6 Sentetik Filo Benchmark Sonuçları (1 / 10 / 50 / 250 Araç — Önce vs Sonra)

İzole `freightos_test` (`127.0.0.1:55442`) üzerinde `scripts/benchmark-hardening-fleets.cjs` ile ölçüldü (`DEFERRED_LOCAL_BENCHMARK` kapsamında 10k/50k stres testi yapılmadı). `fleetVehicles=250` senaryosunda 250 çekici + 250 treyler (500 araç), 250 sürücü, 300 tamamlanmış sefer ve 250 belge içerir.

| Filo | Uç Nokta | Önce p50 (ms) | Sonra p50 (ms) | Önce p95 (ms) | Sonra p95 (ms) | Önce DB Çağrısı | Sonra DB Çağrısı | Önce Boyut (B) | Sonra Boyut (B) |
|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | `vehicles` | 27.99 | 19.43 | 31.00 | 33.55 | 14 | 8 | 1,468 | 1,468 |
| 1 | `trips_overview` | 37.12 | 22.10 | 40.55 | 41.82 | 25 | 15 | 2,361 | 2,361 |
| 10 | `vehicles` | 28.03 | 16.87 | 31.37 | 21.10 | 14 | 8 | 13,353 | 13,353 |
| 10 | `trips_overview` | 35.88 | 21.06 | 48.81 | 23.68 | 25 | 15 | 5,249 | 5,253 |
| 50 | `vehicles` | 33.56 | 18.23 | 47.80 | 21.80 | 14 | 8 | 16,681 | 16,681 |
| 50 | `trips_overview` | 44.97 | 21.68 | 48.34 | 36.75 | 25 | 15 | 5,259 | 5,258 |
| 50 | `finance_overview` | 33.88 | 51.84 | 36.77 | 71.02 | 8 | 8 | 100,892 | 100,892 |
| 250 | `vehicles` | 119.03 | **22.91** | 128.03 | **25.38** | 14 | **8** | 16,706 | 16,706 |
| 250 | `drivers` | 22.05 | **17.21** | 30.65 | **18.72** | 8 | **7** | 9,318 | 9,318 |
| 250 | `trips` | 20.04 | **13.98** | 37.19 | **29.83** | 8 | **7** | 24,102 | 24,092 |
| 250 | `trips_overview` | 199.08 | **22.50** | 270.10 | **25.04** | 25 | **15** | 5,281 | 5,280 |
| 250 | `finance_overview` | 60.54 | 64.25 | 77.57 | 91.32 | 8 | 8 | 184,793 | **101,093** |
| 250 | `documents` | 20.98 | **16.79** | 31.82 | 39.39 | 8 | **7** | 18,833 | 18,831 |

> Not: `finance_overview` için `fleet` detayı en güncel 100 kapanmış seferle sınırlandırıldı; `totals`, `completeTrips` ve `incompleteTrips` alanları tüm mutabakatlı/mutabakatsız seferler üzerinden eksiksiz hesaplanmaya devam eder. `deliveredAt DESC` deterministik sıralaması eklendiği için 50 ve 250 araçta `p50` hafif arttı (`33.88→51.84 ms`, `60.54→64.25 ms`), ancak aktarım boyutu −45.3% azaldı.

### Tarayıcı Render Ölçümleri (`1440x900` emülasyonu — fiziksel cihaz doğrulaması DEĞİLDİR)

- `/app/routes`: `wallMs=1157`, `domContentLoadedMs=31`, `loadMs=102`, `fcpMs=72`, `ttfbMs=10`, `resourceCount=70`, `transferBytes=995,201`
- `/private-workspace` (`owner@north.example.test`): `wallMs=830`, `domContentLoadedMs=66`, `loadMs=74`, `fcpMs=80`, `ttfbMs=7`, `resourceCount=76`, `transferBytes=206,333`

### Güvenlik Taraması (WP6/WP7)

- `semgrep scan --config p/typescript --config p/owasp-top-ten --quiet --error` (8 değiştirilen güvenlik/API dosyası): **0 bulgu** (çıkış kodu `0`).
- `python scripts/security/test-gates.py`: **11/11 PASS** (`0.617s`).

## Final Doğrulama Döngüsü (WP8 — tek temiz koşum)

- `corepack pnpm build`: **7/7 PASS**
- `corepack pnpm typecheck`: **12/12 PASS**
- `corepack pnpm lint` (+ `check-real-map-policy.mjs`): **PASS** (`0` hata, `3` mevcut `<img>` uyarısı, `0` harita ihlali)
- `corepack pnpm check:i18n`: **PASS** (`messages 86 TR en/de`, `presentationCopy 86 TR en/de`, `homeCopy 56 TR en/de`, `contentByLocale 33 TR en`)
- `corepack pnpm test`: **PASS** (`preview/worker.test.cjs` **3/3** + API unit **317/317**, 8 suite — WP2/WP3 sertleştirme testleri dahil)
- `corepack pnpm test:migration`: **PASS** (tüm yükseltme zinciri)
- `corepack pnpm test:integration`: **PASS** (32 suite; `SEC03_MATRIX.tsv`, `hardening-operational-simulation`, `hardening-resilience`, `hardening-security`, `ADMIN-06` dahil)
- `corepack pnpm test:e2e`: **76 geçti, 3 atlandı, 1 ortam kaynaklı başarısız** (`tests/e2e/map-demo.spec.ts:79` — izole `.env` içinde `CUSTOM_ROUTING_BASE_URL` tanımlı olmadığı için beklenen fail-closed `503` konsol mesajı; `design-lock.spec.ts` ve tüm diğer ekranlar referanslara dokunulmadan geçti)
- `corepack pnpm test:e2e:backend`: **17/17 PASS** (izole port `3412`/`3102`)
