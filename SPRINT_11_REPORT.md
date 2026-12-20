# FREIGHTOS · SPRINT 11 TESLİM RAPORU

## Pilot Readiness, Real Data Validation & Targeted UX Optimization

---

## 1. Başlangıç ve Final Branch / Commit Bilgisi

- **Sprint 10.5 doğrulanan başlangıç ucu:** `ab7a2eb` (`sprint/10.5-signature-design` final HEAD; son test edilmiş kod commit'i `3e30dbe`).
- **Çalışma dalı:** `sprint/11-pilot-readiness`
- **Çalışma alanı:** `C:/Users/Administrator/.gemini/antigravity/worktrees/FreightOS/pilot_readiness_cpie_calibration`
- **Ana ajan ve model:** Antigravity · Gemini 4 Neon (`High`) — tek ajan akışı; gereksiz paralel ajan, Carbon veya harici model kullanılmadı.
- **Kapanış commit zinciri:** `dfa7829` (`feat(sprint-11): add pilot decision flow, CPIE actuals calibration, fail-closed security, 12-case routing validation and targeted UX fixes`) + bu rapor ve devir güncellemelerini içeren kapanış dokümantasyon commit'i (`git rev-parse HEAD`). `main` dalına incelemesiz merge yapılmadı.

> [!IMPORTANT]
> Gerçek müşteri, gerçek karayolu sağlayıcısı veya gerçek yakıt tüketimi ölçüm verisi mevcut olmadığından bu rapor **pilotun başarıyla tamamlandığını iddia etmez**. Tüm pilot hedefleri (`0 / 10` karar, `0 / 5` gerçekleşen gider, `NOT_ACHIEVED_NO_REAL_DATA`) ve dış sağlayıcı durumları (`BLOCKED_EXTERNAL_PROVIDER`) gerçek duruma sadık biçimde raporlanır.

---

## 2. Hedefli Signature Design Düzeltmeleri

Sprint 10.5 tasarım sistemi ve token mimarisi (`--fos-*`) korunarak yalnızca hedeflenen 4 alanda UX iyileştirmeleri uygulandı:

| Alan | Uygulanan Hedefli Düzeltme | Dosyalar |
|---|---|---|
| **Routing Workspace** | Masaüstünde harita sol ana sütunda sticky primary alan (`1.65fr : 0.9fr`) haline getirildi; harita altı büyük boşluk giderildi; alternatif rotalar için kompakt kart / `Kartlar / Tablo` (`Table`) görünüm seçici eklendi; CPIE kalemleri, ülke maliyet dağılımı, geçiş ücretleri ve segment detayları `<details class="route-detail-accordion">` açılabilir bölümlerine alındı; `LIVE_PROVIDER` dışındaki tüm geometriler `Synthetic / Fixture data` olarak açıkça etiketlendi. 390px mobilde `<details>` içindeki tabloların yatay taşma üretmemesi için `.route-detail-accordion` ve `.routing-workspace > *` üzerinde `min-width: 0; overflow-x: clip` sağlandı. | `apps/web/src/features/private-workspace/routing-workspace.tsx`, `route-map.tsx`, `apps/web/src/app/private-workspace/private-workspace.css` |
| **Dashboard (`Overview`)** | Sahte KPI veya uydurma grafik eklenmeden mevcut gerçek/demo operasyon ve finans kayıtlarından türetilen `Action required` (`Yaklaşan yüklemeler`, `Bekleyen teklifler ve rezervasyonlar`, `Belge uyarıları`, `Finansal mutabakatlar`) öncelik şeridi ve doğrudan `Pilot Decision Flow` geçişi eklendi. Backend `operationsOverview` `actionSummary` sayımları `VIEWER` rolünde finans ve belge redaksiyonuna saygılıdır. | `apps/api/src/trips.ts`, `packages/contracts/src/trips.ts`, `apps/web/src/features/private-workspace/overview.tsx` |
| **Marketplace & Matching** | Eşleştirme kartlarına taranabilir öncelik şeridi (`Tahmini kâr`, `Boş km`, `Kâr / gün`, `Teslimat uygunluğu`, `Eksik veri`) eklendi ve masaüstü tablo satır yoğunluğu sıkılaştırıldı (`10px → 8px`). `Kural uygunluk endeksi` (`Rule fit index`) hukuki/ekonomik onaydan kesin biçimde ayrıldı; eksik veya doğrulanmamış veride yanıltıcı pozitif onay rozeti yerine nötr/uyarı rozeti üretildi. | `apps/web/src/features/private-workspace/marketplace-matching.tsx`, `private-workspace.css` |
| **Mobil ePOD** | Yinelenen ikinci teslimat durumu `<select>` alanı kaldırılarak tek dokunuşlu 4'lü durum butonları tekilleştirildi; `hasarlı/eksik miktar` ve `çekince/hasar notları` yalnızca `DELIVERED_CLEAN` dışındaki durumlarda koşullu gösterildi; onay beyanı tam okunabilir satır kaydırmalı `<textarea rows={3}>` haline getirildi; fotoğraf ekleme/çıkarma ve çizilen imza vs `USER_APPROVAL` açıklaması sadeleştirildi; zorunlu alan ve GPS onay korumaları korundu. | `apps/web/src/features/private-workspace/epod-panel.tsx`, `private-workspace.css` |

---

## 3. Pilot Karar Akışı

Mevcut `@freightos/cpie`, `RoutingModule` ve `MatchingModule` altyapısını yeniden yazmadan tek erişilebilir `Pilot Decision` çalışma alanı (`/app/pilot` ve özel çalışma alanı `?view=pilot`) oluşturuldu:

- **Pilot kapsamı ve koridorlar:**
  - İlk koridor: `Gemlik–Orhangazi ↔ Gebze–Dilovası`
  - Yedek koridor: `Düzce–Arifiye/Sakarya`
  - Ekipman kapsamı: **ADR dışı standart tenteli çekici-dorse FTL** (`TRACTOR_TRAILER`, `CURTAINSIDER`, `adrRequired: false`)
  - Pazaryerinde sıfır aktif yük ilanı varken bile taşıyıcının kendi mevcut teklifini girebilmesi için hazır şablonlar ve serbest giriş formu sağlandı.
- **Tek seferlik 4 senaryo karşılaştırması (`evaluatePilotDecision`, `POST /api/v1/pilot/decision-evaluate`):**
  1. `RETURN_EMPTY` — Boş dön.
  2. `ACCEPT_RETURN_OFFER` — Mevcut dönüş yükünü kabul et.
  3. `ALTERNATIVE_OFFER` — Alternatif teklifi değerlendir.
  4. `nextConfirmedJob` — Sonraki kesin işe yetişme uygunluğu (`FEASIBLE_VERIFIED`, `INFEASIBLE`, `UNKNOWN_WAIT_OR_TACHO` — belirsizlikte `FEASIBLE_VERIFIED` üretilmez).
- **Ekonomik ve doğruluk kuralları:**
  - Tüm senaryolar aynı araç, başlangıç durumu, nihai hedef, zaman ufku, para birimi ve vergi temeli (`NET`/`GROSS`) üzerinden karşılaştırılır.
  - Gelecekte bulunabilecek belirsiz bir yük garanti gelir sayılmaz.
  - **Ek katkı kârı** (`incrementalContribution`) ile **toplam sefer kârı** (`totalTripProfit`) ayrı sütun ve alanlarda gösterilir.
  - Kritik maliyet kalemi eksikse (`ADBLUE`, `MAINT`, `TYRE`, `DRIVER`, `FUEL`, `TOLL`) `CLEAR_ECONOMIC_LEADER` üretilmez; karar `INCOMPLETE_DATA_WITHHELD` olarak işaretlenir ve eksik alanlar listelenir.
  - Senaryolar arasında kararı değiştiren maliyet farkları (`decisionChangingDrivers`) sıralanır.
  - `VIEWER` rolünde kâr ve maliyet kırılımı sunucu tarafında redakte edilir (`redactedByRole: true`).

---

## 4. Gerçek Veri Doğrulama Durumu (Rota/Toll ve CPIE Kalibrasyonu)

### A. Gerçek Rota & Toll Doğrulama Altyapısı

- Mevcut `HereTruckRoutingAdapter`, `PtvTruckRoutingAdapter` ve `CustomTruckRoutingAdapter` adaptörleri korundu; yeni fixture motoru veya 3. parti adaptör eklenmedi.
- `scripts/validate-routing-providers.cjs` ve `apps/api/test/routing.validation.unit.test.ts` içinde **12 senaryolu gerçek sağlayıcı değerlendirme seti** hazırlandı ve doğrulandı:
  1. `C01_GEMLIK_GEBZE` (Gemlik–Gebze)
  2. `C02_DUZCE_SAKARYA` (Düzce–Arifiye/Sakarya)
  3. `C03_ISTANBUL_ANKARA` (İstanbul–Ankara)
  4. `C04_TR_DE` (Türkiye–Almanya çok ülkeli koridor)
  5. `C05_SAME_CITY_TWO_FACILITIES` (Aynı şehirde 2 farklı tesis — sıfır km varsayılmaz)
  6. `C06_AXLE_WEIGHT_PROFILES` (Farklı aks/ağırlık profilleri)
  7. `C07_BRIDGE_VS_NO_BRIDGE` (Osmangazi Köprüsü vs Körfez D-100 alternatifi)
  8. `C08_MISSING_TOLL_DATA` (Eksik toll verisi sessiz sıfır yapılmaz)
  9. `C09_RESTRICTED_ROUTE` (Kısıtlı güzergâh / yükseklik / ağırlık / ADR tünel)
  10. `C10_LOADED_VS_EMPTY_RETURN` (Yüklü gidiş vs boş dönüş ayrı yükle hesaplanır)
  11. `C11_TARIFF_VALIDITY_BOUNDARY` (Tarife geçerlilik sınırı — RO TollRo, NL Trucktoll, AT gece tarifesi)
  12. `C12_SHARED_TOLL_NO_DOUBLE_COUNT` (Ortak geçiş ücreti ve vinyetin çift sayılmaması)
- Pilot için kaynaklı kullanıcı onaylı karayolu mesafesi ve geçiş ücreti (`USER_PROVIDED`) girişlerinin mevcut altyapıyla çalıştığı, ancak canlı kamyon navigasyonunun veya otomatik sağlayıcı verisinin yerine geçmediği testlerle kilitlendi.

### B. Gerçekleşen Sefer Verisi & CPIE Kalibrasyonu

- `PilotService` (`/api/v1/pilot/trips/:id/actuals`, `/calibration/proposals`, `/calibration/proposals/:id/review`) mevcut `FinancialEstimate`, `FinanceEntry` ve `FinanceReconciliation` tablolarını yeniden kullanır (`finance-ledger.tsx` içinde açılır mutabakat paneline bağlandı):
  - **7 boyutlu karşılaştırma:** tahmini vs gerçekleşen karayolu mesafesi, ölçülmüş sefer tüketimi (`L_MEASURED`), yakıt fiyatı ve satın alınan yakıt (`L`), tahmini vs gerçekleşen toll, sürüş/bekleme süreleri, tahmini vs gerçekleşen gider ve tahmini vs gerçekleşen kâr.
  - **Yakıt satın alımı !== tüketim:** `unit: 'L'` satın alımları ölçüm sayılmaz (`fuelPurchaseIsNotConsumption: true`); ölçülmüş tüketim (`L_MEASURED`) yoksa tüketim kalibrasyon önerisi `409 MISSING_MEASURED_CONSUMPTION` ile reddedilir.
  - **Seçilmeyen dönüş alternatifi:** gerçekleşmiş kazanç olarak gösterilmez (`unselectedReturnNotRealized: true`).
  - **Tahmin hatası kategorileri:** `DISTANCE_VARIANCE`, `TOLL_VARIANCE`, `WAIT_TIME_VARIANCE`, `DRIVING_HOURS_VARIANCE`, `FUEL_PRICE_VARIANCE`, `MISSING_MEASURED_CONSUMPTION`, `COST_OVERALL_VARIANCE`, `ESTIMATE_MISSING`.
  - **Değişmezlik ve insan onayı:** Eski `FinancialEstimate` snapshot'ları asla güncellenmez (`snapshotMutated: false`); kalibrasyon önerileri `CpieCalibrationProposal` tablosunda yeni sürüm (`PROPOSED`) olarak saklanır ve yalnızca yetkili insan (`OWNER` / `MANAGER` / `FINANCE`) incelemesiyle `APPROVED` veya `REJECTED` yapılır. Gerçek müşteri verisi yokken `NO_REAL_CALIBRATION_DATA` ile kalibrasyon sonucu üretilmez.

---

## 5. Kullanılabilir ve Engelli Sağlayıcılar (`BLOCKED_EXTERNAL_PROVIDER`)

| Servis / Sağlayıcı | Mevcut Durum | Açıklama ve Davranış |
|---|---|---|
| Ticari Kamyon Rota Sağlayıcıları (`HERE`, `PTV Logistics`, `Custom`) | **`BLOCKED_EXTERNAL_PROVIDER`** | `HERE_API_KEY`, `PTV_API_KEY`, `CUSTOM_ROUTING_BASE_URL` tanımlı değil; canlı smoke test komutları hazırlandı (`validate-routing-providers.cjs --live`). |
| Canlı Hava & Trafik Sağlayıcıları (Open-Meteo ticari onayı, canlı trafik) | **`BLOCKED_EXTERNAL_PROVIDER`** | Ticari onay ve canlı anahtar olmadan üretim tahmini verilmez. |
| Özel Nesne Depolama (`S3_STORAGE_*`) | **`BLOCKED_EXTERNAL_PROVIDER`** | Yerel özel disk (`LocalPrivateStorageProvider`) aktif; S3 anahtarları yok. |
| Zararlı Yazılım Tarayıcısı (`ClamAV`) | **`UNCONFIGURED`** (`BLOCKED_EXTERNAL_PROVIDER`) | `ClamAvLocalScanner` adaptörü (`CLAMAV_LOCAL`) eklendi; yerel ortamda `clamscan`/`clamdscan` kurulu olmadığı için üretimde operasyonel yüklemeler fail-closed kapalıdır. |
| OCR / Nitelikli E-İmza / eFTI (`tesseract`, eIDAS/5070 TSP, AB eFTI) | **`BLOCKED_EXTERNAL_PROVIDER`** | Harici doğrulama servisleri henüz bağlı değil. |
| Kaynaklı Manuel Pilot Girdisi (`USER_PROVIDED`) & CPIE/Defter/Telemetri | **KULLANILABİLİR (Sınırlı Pilot)** | Kişisel belge yüklemesiz ekonomik karar değerlendirmesi ve dahili mutabakat akışları yerel/PostgreSQL üzerinde çalışır. |

---

## 6. Güvenlik, Pilot Açılış Koşulları ve Pilot Telemetrisi

- **Aşamalı pilot açılışı (`GET /api/v1/pilot/security-readiness`):**
  - **Ekonomik karar aşaması (`economicPhaseReady: true`):** Kişisel kimlik/sürücü belgesi yüklemesi gerektirmeden pilot teklif karşılaştırması yapılabilir.
  - **Operasyonel belge yükleme aşaması (`operationalDocumentsReady: false`):** Üretim ortamında `MALWARE_SCANNER_MODE=UNCONFIGURED` iken `DocumentsController.createUploadTarget` / `uploadVersion` çağrıları **`403 OPERATIONAL_DOCUMENTS_BLOCKED_IN_PRODUCTION`** döner; `DOCUMENTS_ALLOW_UNSCANNED_RELEASE` üretimde asla etkinleşemez (`config.ts` başlangıç reddi) ve taranmamış/karantinalı belgeler serbest bırakılamaz.
  - 7 zorunlu kontrol başlığı API üzerinden izlenir: özel storage, malware taraması, tenant izolasyonu, RBAC/yetkilendirme, dosya boyutu ve PDF kaynak sınırları, yedekleme/geri yükleme politikası, saklama/anonimleştirme/silme prosedürleri.
- **Pilot telemetri ve hedefler (`GET /api/v1/pilot/metrics`):**
  - `PilotDecisionRecord` + `AuditLog` üzerinden karar değerlendirme süresi (`evaluationDurationMs`), kabul/ret sonucu ve nedeni (`ACCEPTED_RETURN`, `ACCEPTED_ALTERNATIVE`, `CHOSE_EMPTY_RETURN`, `REJECTED_ALL`), ekonomik veri kapsamı (`coverageRatio`), tahmini/gerçekleşen sapma, yanlış olumlu öneri sayısı, tekrar kullanım ve kullanıcının düzelttiği kritik alanlar ölçülür.
  - 6 pilot başlangıç hedefi (`>= 2` bağımsız taşıyıcı karar vericisi, `>= 10` karar, `>= 5` doğrulanabilir gider, `>= %70` maliyet kapsamı, `0` yanlış olumlu öneri, medyan karar süresinde `>= %30` azalma) gerçek müşteri verisi gelene kadar `NOT_ACHIEVED_NO_REAL_DATA` olarak kalır.

---

## 7. Final Doğrulama Test Sonuçları

Test veritabanı: temiz `tmpfs` Docker `freightos-database-test-1` (`PostgreSQL 17.5`, `127.0.0.1:5434/freightos_test`). Kalıcı `DEFERRED_LOCAL_BENCHMARK` politikası gereği hiçbir performans benchmark'ı (`benchmark-routing.cjs`, `benchmark-matching.cjs`) çalıştırılmadı.

| # | Komut | Sonuç | Kanıt / Kapsam |
|---|---|---|---|
| 1 | `pnpm build` | **GEÇTİ** | **7/7** Turborepo görevi (8 paket, `apps/web` 43/43 rota — `/app/pilot` dâhil, Prisma Client v6.19.3) |
| 2 | `pnpm typecheck` | **GEÇTİ** | **12/12** Turborepo görevi, katı TypeScript **0 hata** |
| 3 | `pnpm lint` | **GEÇTİ** | **2/2** görev (`api`, `web`), **0 hata** (2 mevcut TanStack Table uyarısı) |
| 4 | `pnpm test` | **GEÇTİ** | **78/78** birim testi geçti (`pilot.unit.test.js`, `routing.validation.unit.test.js` 12 senaryo + önceki tüm birimler) |
| 5 | `pnpm test:migration` | **GEÇTİ** | **15/15** Prisma migration zinciri (`202612150001_pilot_readiness_calibration` dâhil) temiz şema ve veri korumalı yükseltmede geçti |
| 6 | `pnpm test:integration` | **GEÇTİ** | **10/10** test dosyası, **43/43** PostgreSQL entegrasyon testi geçti (`pilot.integration.test.js` dâhil) |
| 7 | `pnpm test:e2e` | **GEÇTİ** | **21/21** Playwright Web/Demo E2E testi geçti (`pilot-readiness.spec.ts`, güncellenen `routing.spec.ts` 390px mobil kontrolü, `documents.spec.ts`, `signature-design.spec.ts`, Axe WCAG 2.1 AA) |
| 8 | `pnpm test:e2e:backend` | **GEÇTİ** | **7/7** Playwright gerçek API + PostgreSQL E2E testi geçti (`tests/backend/documents.spec.ts` birleştirilmiş ePOD kontrolü dâhil) |

> [!NOTE]
> `apps/api/test/integration.test.ts` içindeki `/docs-json` OpenAPI uç noktası `2.10 MB` (`2.101.021` bayt, 139 endpoint) üzerine çıktığında Node.js 24 + `supertest` keep-alive soket kapatma yarışına düştüğü gözlemlendi. Test iddiası yumuşatılmadan sunucunun dinlenen yerel soketinden doğrudan `fetch('/docs-json')` ile aynı OpenAPI doğrulaması yapıldı ve `test:integration` tamamen kararlı hale getirildi.

---

## 8. Değişen Temel Ekranların Görüntüleri (5 Ekran)

`SPRINT11_SCREENSHOTS=true pnpm test:e2e` komutu ile `docs/screenshots/sprint-11/` altında üretildi ve görsel olarak incelendi:

1. [01 · Dashboard Gerçek Aksiyon Özeti](docs/screenshots/sprint-11/01-dashboard-action-summary.png)
2. [02 · Pilot Karar Akışı (4 Senaryo & Eksik Veri Koruması)](docs/screenshots/sprint-11/02-pilot-decision-flow.png)
3. [03 · Routing Workspace (Masaüstü Primary Sticky Harita & Karşılaştırma Tablosu)](docs/screenshots/sprint-11/03-routing-desktop-primary-map.png)
4. [04 · Mobil 390px Birleştirilmiş ePOD Formu](docs/screenshots/sprint-11/04-mobile-epod-390.png)
5. [05 · Marketplace & Smart Matching Yoğunluk ve Öncelik Şeridi](docs/screenshots/sprint-11/05-matching-density.png)

---

## 9. Yerelde Çalıştırılabilecek Doğrulama Komutları

Windows PowerShell üzerinde temiz PostgreSQL (`127.0.0.1:5434`) ile doğrulama için:

```powershell
# 1. Test veritabanını sıfırla
docker compose --env-file .env -f infrastructure/compose.yaml --profile test up -d --force-recreate --wait database-test

# 2. Derleme, tip denetimi, lint ve birim testler (Prisma TLS için NODE_OPTIONS)
$env:NODE_OPTIONS="--use-system-ca"
pnpm build
pnpm typecheck
pnpm lint
pnpm test

# 3. Migration, PostgreSQL entegrasyon ve E2E testleri
pnpm test:migration
pnpm test:integration
$env:SPRINT11_SCREENSHOTS="true"; pnpm test:e2e
pnpm test:e2e:backend

# 4. Canlı sağlayıcı hazırlık durumu (anahtar olmadan güvenli BLOCKED çıktısı verir)
node scripts/validate-routing-providers.cjs
```

---

## 10. Kullanıcıdan Gereken Dış Servis Yapılandırmaları

Canlı pilot müşterisi ve gerçek operasyonel belge/rota akışını açmak için şu dış servis yapılandırmaları gereklidir:

1. **Ticari Kamyon Rota & Toll:** `HERE_API_KEY` veya `PTV_API_KEY` (alternatif olarak `CUSTOM_ROUTING_BASE_URL` + yetki) — ardından `HERE_API_KEY="..." node scripts/validate-routing-providers.cjs --live` veya `PTV_API_KEY="..." node scripts/validate-routing-providers.cjs --live`.
2. **Özel Nesne Depolama & Zararlı Yazılım Taraması (gerçek kişisel belge yüklemeleri için zorunlu):** `S3_STORAGE_*` kimlik bilgileri ve `MALWARE_SCANNER_MODE=CLAMAV_LOCAL` (`clamdscan`/`clamscan` kurulumu veya eşdeğer onaylı AV tarayıcı).
3. **Çevresel Veri / E-İmza / eFTI (opsiyonel aşamalı):** Open-Meteo ticari lisansı, OCR (`tesseract` / harici servis), eIDAS/5070 QES TSP ve sertifikalı AB eFTI geçidi.

---

## 11. Sprint 11.5 Devir Notu

`docs/ROADMAP.md` ve `docs/FEATURE_STATUS.md` dosyalarına **Sprint 11.5 — Multi-Vehicle Intelligence & Consumption Database** (`PLANNED`) eklendi. Gelecek sprint kapsamı çekici-dorse, rijit kamyon, orta sınıf kamyon (`Mercedes-Benz Atego` sınıfı), kamyonet/pick-up, `Iveco Daily`, `Mercedes-Benz Sprinter`, hafif ticari panelvan ve minivan araç sınıfları ile dizel, benzinli, elektrikli ve diğer enerji türlerini kapsayacak şekilde tanımlandı; araç sınıfı, kasa tipi, enerji türü ve ekipman sınıfı birbirinden kesin olarak ayrıştırıldı. **Sprint 11 içinde Multi-Vehicle implementasyonuna başlanmadı; kullanıcıdan araç tüketim veritabanı teknik referansı ve açık başlangıç talimatı beklenmektedir.**
