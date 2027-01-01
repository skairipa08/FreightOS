# ZARVEKT-DEEP-HARDENING-01 — Bulgular Kayıt Defteri (P0–P3)

- **Taban SHA:** `8415ee9` (`origin/main`, PR #102 — `SEC-IMAGE-CLOSURE-01`)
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
| H-14 | P2 | WP6/WP4 | `apps/api/src/routing-cache.ts:11,19-34` | `TenantRouteCache.l1` sınırsız boyutlu `Map` (bellek büyümesi riski) ve `get()` metodu `structuredClone()` kullanmadığı için dönen nesne mutasyonu önbelleği kirletebiliyor. | AÇIK | WP4'te kapatılacak |
| H-15 | P1 | WP3 | `packages/routing/src/route-economics.ts:38,54-58` | Varsayılan `effectiveDateIso` UTC kullanıyor; ayrıca çağıran `tollTariffValidity: 'VALID'` gönderirse `2027-01-01` için `2026` tarife süre aşımı ezilebiliyor (**PR #103 ile minimal çakışmasız düzeltme**). | KAPATILDI | `route-economics.unit.test.ts` + `hardening-rollover-2027.unit.test.ts` PASS |
| H-16 | P0 | WP3 | `packages/routing/src/driver-hours.ts:249-307` | `simulateDriverHours` 90 saatlik iki haftalık (fortnightly) sürüş sınırına ulaşıldığında haftalık dinlenme sonrası `weeklyDrive` sıfırlanıyor ancak `fortnightlyDrive` hiç yuvarlanmıyor; `while (remainingSegDrive > 0)` **sonsuz döngüye (API DoS/OOM)** giriyor! | KAPATILDI | `hardening-rollover-2027.unit.test.ts` + `routing.time-env.unit.test.ts` PASS |
