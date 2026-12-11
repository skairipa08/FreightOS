# FreightOS — Sprint 08.5 Doğruluk ve Sağlamlaştırma Raporu

**Sprint:** 08.5 · Matching & Economic Engine Correctness Hardening (+ Bağlayıcı Rota ve Mesafe Kararı)  
**Geliştirme dalı:** `sprint/08.5-matching-hardening` (Sprint 08 doğrulanmış ucu `42b8f48f6d4f5b68e769d355854223930da47e14` tabanlı)  
**Tarih:** 2026-12-11  
**Kullanılan ajan ve modeller:**  
- **Ana ajan:** Antigravity — Gemini 4 Neon (High)  
- **Alt ajan kullanımı:** Bu sprintte paralel/harici alt ajan başlatılmadı; Carbon ve harici modeller kesinlikle kullanılmadı; tüm mimari, uygulama, test ve doğrulama adımları tek ana ajan (Gemini 4 Neon) tarafından yürütüldü.

---

## 1. Bağlayıcı Rota ve Mesafe Kararı

- **Karar:** Kuş uçuşu, Haversine veya düz çizgi mesafeleri FreightOS'un operasyonel eşleştirme, dönüş yükü, boş kilometre, ekonomik sıralama, CPIE veya kullanıcıya sunulan rota mesafesi hesaplamalarında **kesinlikle kullanılmaz**. Gerçek karayolu mesafesi yoksa durum `UNAVAILABLE` (bilinmiyor) olarak işaretlenir; sahte mesafe veya otomatik `0 km` varsayımı üretilmez.
- **Kalıcı belgeler:** `AGENTS.md`, `.agents/skills/freightos-algorithm-engineering/SKILL.md`, `docs/ROADMAP.md`, `docs/FEATURE_STATUS.md` ve `AGENT_HANDOFF.md` dosyalarına işlenmiştir.
- **Kod etkisi:**
  - `haversineKm` fonksiyonu `@freightos/matching` paketinden tamamen çıkarıldı.
  - `STRAIGHT_LINE_APPROXIMATE` ve `PROXIMITY` / `PROXIMITY_CORRIDOR` enum değerleri sözleşmelerden kaldırıldı (`matchingDistanceKindSchema`: `USER_PROVIDED | PROVIDER_TRUCK_ROUTE | UNAVAILABLE`).
  - Demo çalışma alanındaki `DEMO_CITY_COORDS` tablosu kaldırıldı (`apps/web/src/features/demo-workspace/matching.ts`).

---

## 2. Tespit Edilen P0 / P1 / P2 Problemleri, Kök Nedenler ve Düzeltmeler

### P0.1 — Bilinmeyen boş kilometrenin `'0'` varsayılması ve Haversine sızıntısı
- **Kök neden:** `packages/matching/src/economics.ts` (`evaluateEconomics`) içinde `options.manualEmptyKm ?? '0'` geri düşüşü vardı; `packages/matching/src/location.ts` koordinat bulunduğunda `haversineKm` hesaplıyordu.
- **Önceki davranış:** Boş km verilmediğinde veya araç ile ilan aynı şehirde olduğunda sistem `emptyKm = '0'` kabul ederek `comparable: true` ve `coverage: 'FULL'` üretebiliyordu. Koordinat varsa düz çizgi mesafesi `emptyKm` / `loadedKm` / `detourKmApproximate` içine giriyordu.
- **Yeni davranış:** Bilinmeyen boş mesafe `null` (`distanceKind: 'UNAVAILABLE'`, `emptyKmExplicitZero: false`) olarak kalır; aynı şehirde bulunmak otomatik `0 km` sayılmaz. Sadece kullanıcı veya ilerideki sağlayıcı tarafından açıkça `'0'` veya pozitif karayolu km girildiğinde `emptyKm` kabul edilir (`T1`, `T2`, `T3`, `T4`). Eksik karayolu mesafesiyle `comparable: false` ve `economicScope: 'UNAVAILABLE'` döndürülür.
- **Değiştirilen dosyalar:** `packages/contracts/src/matching.ts`, `packages/matching/src/location.ts`, `packages/matching/src/economics.ts`, `packages/matching/src/return-loads.ts`.
- **Kalan sınır:** Otomatik karayolu ağı ve gerçek yaklaşma/yüklü mesafe hesaplaması Sprint 09 kapsamındadır.

### P0.2 — İlanlar arasında tek manuel mesafenin ortak kullanılması
- **Kök neden:** `MatchingService.search` ve `returnLoads` (`apps/api/src/matching.ts`), istek gövdesindeki tekil `manualLoadedKm` / `manualEmptyKm` değerini farklı güzergâhtaki tüm ilanlara aynı şekilde geçiriyordu.
- **Önceki davranış:** Tek arama isteğindeki `manualLoadedKm: '1800'` hem İstanbul–Münih hem Bursa–Milano ilanına aynı km'yi uygulayarak geçersiz kâr sıralaması üretiyordu.
- **Yeni davranış:** `candidateRoadDistanceInputSchema` ile her karayolu mesafesi `(listingId, listingVersion, vehicleId, trailerId, originCity, pickupCity, deliveryCity, source)` ile ilişkilendirildi. Ortak mesafe yalnızca açıkça etiketlenmiş `syntheticScenarioDistance` / sentetik önizleme olarak işaretlenir (`syntheticDistanceUsed: true`, `comparable: false`, `SHARED_SYNTHETIC_DISTANCE_NOT_COMPARABLE`) ve gerçek ekonomik sıralamaya dahil edilmez. Tekil ilan değerlendirmesi (`/matching/evaluate`) ise o tek ilana özgü mesafeyi kabul eder.
- **Değiştirilen dosyalar:** `packages/contracts/src/matching.ts`, `apps/api/src/matching.ts`, `apps/web/src/features/demo-workspace/matching.ts`.
- **Test kanıtı:** `apps/api/test/matching.integration.test.ts` içinde `openId` için verilen mesafenin `returnId` ilanına sızmadığı ve paylaşılan `manualLoadedKm` çağrısında `comparable === false` olduğu doğrulandı.

### P0.3 — Dönüş yükü matematiğindeki bacak/ağırlık/gider hataları
- **Kök neden:** `evaluateReturnLoadEconomics` (`packages/matching/src/economics.ts`) gidiş yükü ağırlığını `'15000'` olarak sabitliyor, dönüş senaryosunda tüm birleşik kilometreyi (`baselineLoadedKm + returnLoadedKm`) dönüş yükü ağırlığıyla tek `calculateTrip` çağrısına sokuyor, aynı `finance.lines` dizisini kullanıyor, eksik baseline mesafelerini `'0'` kabul ediyor ve `doubleCountingPrevented: true` sabitini koşulsuz döndürüyordu.
- **Önceki davranış:** Gidişte 20 ton taşırken dönüşe 1 ton yük eklendiğinde gidiş yakıtı da 1 tondan hesaplanabiliyor ve net ek yakıt negatif çıkabiliyordu.
- **Yeni davranış:** `@freightos/cpie` çekirdeği **3 ayrı yol bacağı** üzerinden çalıştırılır:
  - **Bacak 1 (Gidiş):** Gerçek `baselineTrip.payloadKg`, `baselineLoadedKm`, `baselineEmptyKm`, `driveHours`, `waitHours`, `vehicleDays` ve tek seferlik sabit giderler (`INSURANCE`/`OFFICE` `unit: 'trip'`).
  - **Bacak 2A (Senaryo A — Boş dönüş):** `loadedKm: '0'`, `emptyKm: baselineEmptyReturnKm`, `payloadKg: '0'`, boş dönüş yakıt eğrisi, km bazlı `MAINT`/`TYRE`/geçiş ücreti (`baselineTollAmount` veya km oranı) ve gün/saat sürücü maliyeti (gidiş sabitleri `NOT_APPLICABLE` olarak dışlanır).
  - **Bacak 2B (Senaryo B — Dönüş yükü):** `loadedKm: returnLoadedKm`, `emptyKm: returnApproachEmptyKm + returnPostEmptyKm`, `payloadKg: listing.terms.weightKg`, dönüşe özgü `MAINT`/`TYRE`/geçiş ücreti (`returnTollAmount` veya km oranı), dönüş komisyonu ve dönüş gün/saat sürücü maliyeti.
  - `IncrementalProfit = ProfitB - ProfitA`, `IncrementalKm = TotalKmB - TotalKmA`, `SavedEmptyKm = EmptyKmA - EmptyKmB`. Eksik baseline verisinde `comparable: false` ve `doubleCountingChecked: false` üretilir (`T5`, `T6`).
- **Değiştirilen dosyalar:** `packages/contracts/src/matching.ts`, `packages/matching/src/economics.ts`, `apps/api/src/matching.ts`, `apps/web/src/features/private-workspace/marketplace-matching.tsx`.

### P0.4 — Ekonomik kapsam ayrımı ve 13 noktalı `MarketEstimate` güncelliği
- **Kök neden:** `evaluateEconomics` yalnızca 5 alanı kontrol ediyor, eksik `snapshot.profiles` referansını taze kabul edebiliyor ve `VARIABLE` vs `FULL` kapsam ayrımını `comparable` / sıralama seviyesinde kilitlemiyordu.
- **Önceki davranış:** Eksik `snapshot` veya eski `engineVersion`/yakıt fiyatı/mesafe içeren tahminler `estimateFresh: true` olarak yeniden kullanılabiliyordu.
- **Yeni davranış:** `economicScope` (`FULL | VARIABLE | UNAVAILABLE`) zorunlu hale getirildi; `VARIABLE` ve `syntheticDistanceUsed` adayları `FULL` kârlılık sıralamasının önüne geçemez (`T7`). `CandidateFinder.buildFinanceContext` 13 güncellik ölçütünün tamamını (`listingVersion`, `vehicleId`/`trailerId`, `driverId` + sürücü profili sürümü, şirket profili, araç profili, tüketim eğrisi ve tarih geçerliliği, yakıt fiyatı ve tarihi, FX kurları, `loadedKm`/`emptyKm`, süre girdileri, ilan navlun/para birimi/`taxBasis`, hesaplama kapsamı, `engineVersion`) doğrular; eksik snapshot dizisi reddedilir.
- **Değiştirilen dosyalar:** `packages/matching/src/economics.ts`, `packages/matching/src/ranker.ts`, `apps/api/src/matching-candidates.ts`.

### P1.1 — Gelecekteki araç müsaitliği ve geciken aktif sefer kontrolü
- **Kök neden:** `evaluateEligibility` yalnızca anlık `vehicle.status === 'AVAILABLE'` durumuna bakıyor, aktif seferlerin `plannedDelivery < nowIso` gecikme halini ve `IN_TRANSIT`/`LOADING` ETA belirsizliğini ayırt etmiyordu.
- **Yeni davranış:** `MAINTENANCE` ve `OUT_OF_SERVICE` kalıcı olarak `INELIGIBLE` kalır. Aktif seferlerden biri planlanan teslimat saatini geçmiş ve `deliveredAt === null` ise `TRIP_DELAYED_AVAILABILITY_UNVERIFIED` (`INELIGIBLE`) üretilir (`T9`). Planlanan bitişi gelecek yüklemeden önce olan aktif `IN_TRANSIT`/`LOADING`/`DISPATCHED` seferlerde `ACTIVE_TRIP_ETA_UNVERIFIED` ile canlı rota/ETA doğrulanmadığı için `CONDITIONAL` döndürülür (`T8`); yarı açık `[pickup, delivery)` çakışma koruması korunur.
- **Değiştirilen dosyalar:** `packages/matching/src/eligibility.ts`, `packages/matching/src/ranker.ts`.

### P1.2 — Sürücü ehliyet sınıfı, ADR sertifikası, sıcaklık aralığı ve kapasite ayrımı
- **Kök neden:** Yalnızca ehliyet bitiş tarihi denetleniyor, ADR bayrağı ile resmi sertifika ayrılmıyor, herhangi bir reefer her sıcaklığı karşılar kabul ediliyor ve çekici `payloadKg: null` iken kombinasyon tam uygun gösterilebiliyordu.
- **Yeni davranış:**
  - Çekici+dorse (`CE`), solo çekici (`C`/`CE`), rijit kamyon (`C`/`CE` veya azami brüt ≤7500 kg doğrulamalı `C1`/`C1E`), hafif ticari (`B`+) uyumluluk matrisi eklendi (`DRIVER_LICENSE_CLASS_INCOMPATIBLE` -> `INELIGIBLE`, `T10`). Bilinmeyen ehliyet sınıflarında ve ulusal hukuk kontrolünde tam hukuki onay iddia edilmez.
  - ADR beyanı (`adrCertified`) ile doğrulanmış resmi belge (`adrVerifiedCertificate`) ayrıldı; belge yoksa `ADR_CERTIFICATE_UNVERIFIED` (`CONDITIONAL`, `T11`).
  - Reefer donanımında doğrulanmış alt/üst çalışma sıcaklığı (`reeferMinTempC`/`reeferMaxTempC`) yoksa `TEMPERATURE_RANGE_UNVERIFIED` (`CONDITIONAL`, `T11`); aralık dışındaysa `TEMPERATURE_OUT_OF_RANGE` (`INELIGIBLE`).
  - Çekici `payloadKg`, dorse `payloadKg` ve `technicalMaxCombinationKg` ayrı ayrı izlenir (`TRACTOR+TRAILER` için dorse kapasitesi zorunludur; çekici hem `payloadKg` hem `technicalMaxCombinationKg` taşımıyorsa `CONDITIONAL`, `T12`).
- **Değiştirilen dosyalar:** `packages/matching/src/eligibility.ts`, `apps/api/src/matching-candidates.ts`, `apps/web/src/features/demo-workspace/fixtures.ts` (demo çekicilere gerçekçi `maxCombinationKg: 40000` teknik verisi eklendi; toplam 34 `PUBLISHED` ilan sayısı korundu).

### P1.3 — `take: 200` aday sınırının aşılması ve tarama kapsamı raporlaması
- **Kök neden:** `CandidateFinder.loadSearchBatch` tek sorguda `take: 200` kullanıyor ve 201+ sıradaki daha kârlı ilanları sessizce dışarıda bırakıyordu.
- **Yeni davranış:** `totalMatchingListings` sayımıyla birlikte `200`'erlik deterministic cursor (`[{ deadline: 'asc' }, { id: 'asc' }]`) batch döngüsü (`maxScanBudget: 2000`) eklendi. Yanıta `scanScope` (`totalMatchingListings`, `scannedListings`, `economicallyEvaluatedListings`, `partialScan`, `budgetExhausted`) eklendi.
- **Test kanıtı:** `matching.integration.test.ts` içinde 205 yayınlanmış ilan arasında en geç son tarihli 205. ilanın (`9500.00 EUR`) `total_profit` sıralamasında 1. sıraya çıktığı doğrulandı.

### P1.4 — Finansal rol gizliliği (`VIEWER`) ve sunucu güncelliği
- **Kök neden:** `MatchingController` `@OrganizationAccess('read')` ile çalışıyor, `VIEWER` rolüne de özel taşıyıcı maliyet ve kâr verisi döndürebiliyordu.
- **Yeni davranış:** `MatchingService` içinde `permits(role, 'finance-estimate') || permits(role, 'finance-read')` kontrolü uygulanır. `VIEWER` rolü operasyonel uygunluğu ve kamu ilan şartlarını görür ancak `economic` / `returnEconomics` alanlarındaki taşıyıcı özel maliyet/kâr/yakıt değerleri sunucu tarafında tamamen gizlenir (`comparable: false`, `profit: null`, `totalCost: null`, `FINANCE_ACCESS_RESTRICTED`).

### P2 — Küçük arayüz düzeltmeleri (`apps/web`, Signature Design öncesi kapsamda)
- Tüm `reason.code` kodları ve sözleşme enum'ları (`SAME_CITY`, `EXACT_TARGET_CITY`, `USER_PROVIDED`, `PARTIAL`, araç/sürücü durumları) TR/EN/DE sözlükleriyle yerelleştirildi; EN/DE ekranlarında Türkçe metin ve ham kod gösterimi kaldırıldı (`marketplace-matching.tsx`).
- Araç/sürücü seçicilerinde taşmayı önleyen ızgara/genişlik düzeni ve daha kompakt sonuç kartları eklendi; `CONDITIONAL` kartlar için açık doğrulama kutusu ayrıldı; düz çizgi mesafe etiketleri kaldırılıp maliyet kapsamı ile rota güveni ayrıştırıldı (`private-workspace.css`).
- Eşleştirme kartlarından `CPIE detayına geç` tıklandığında seçili `vehicleId`, `trailerId`, `driverId`, `currency`, `loadedKm` ve `emptyKm` değerlerinin `QuotePanel` -> `FinanceCalculator` içine otomatik aktarılması sağlandı (`marketplace-workspace.tsx`, `finance-calculator.tsx`).

---

## 3. Sprint 09 Rota ve Geçiş Ücreti Sözleşme Hazırlığı

Henüz ücretli servis satın alınmadan ve sağlayıcı çağrısı yapılmadan `packages/contracts/src/matching.ts` içinde sağlayıcıdan bağımsız `routeProviderContractSchema` (`PTV_LOGISTICS | HERE | CUSTOM`, `status: 'PLANNED_SPRINT_09'`) tanımlandı. Bu sözleşme Sprint 09'da:
- `loadedLegKm`, `emptyApproachKm`, `emptyReturnKm` bacaklarının ayrı hesaplanmasını,
- `FASTEST`, `SHORTEST`, `LOWEST_ECONOMIC_COST` rota karşılaştırmasını ve harita alternatif sayısını (`alternativeRouteCount`),
- otomatik geçiş ücreti (`tollAmount`, `tollCurrency`) ve araç kısıtları kontrolünü (`vehicleRestrictionsChecked`)
doğrudan CPIE ve eşleştirme motoruna taşıyacak geçiş noktasıdır.

---

## 4. Test Sonuçları (TDD Red → Green)

- **TDD Kırmızı Faz (düzeltme öncesi):** `apps/api/test/matching.hardening.unit.test.ts` çalıştırıldığında 12 regresyon testinden 10'u (`T1, T3, T4, T5, T6, T8, T9, T10, T11, T12`) Sprint 08 kodundaki gerçek hataları yeniden üreterek başarısız oldu (`T2` kontrol senaryosu ve `T7` ön kontrolü geçti; ardından `T7` sentetik yüksek değişken kâr vakasıyla da doğrulandı).
- **Son kod değişikliği sonrası tüm doğrulama sonuçları:**

| Kontrol | Komut | Sonuç | Kapsam / Kanıt |
|---|---|---|---|
| Build | `pnpm build` | Geçti | 5/5 paket (`contracts`, `cpie`, `matching`, `api`, `web`) |
| Typecheck | `pnpm typecheck` | Geçti | 8/8 görev (strict TypeScript) |
| Lint | `pnpm lint` | Geçti | 0 hata (2 mevcut TanStack Table uyarısı) |
| Unit + Hardening Regresyon | `pnpm test` | 37 / 37 geçti | 25 önceki (CPIE + Sprint 08) + 12 yeni Sprint 08.5 sertleştirme testi |
| Migration | `pnpm test:migration` | Geçti | Sprint 04 → 05 → 06 → 06.5 → 07 → 08 yükseltme ve boş kurulum |
| Integration | `pnpm test:integration` | 30 / 30 geçti (7 dosya) | Temiz `freightos_test`; 205 ilan cursor taraması, `VIEWER` redaksiyonu, 13 noktalı güncellik, mesafe izolasyonu |
| Web / Demo E2E | `pnpm test:e2e` | 17 / 17 geçti | TR/EN/DE gerekçe yerelleştirme, ham enum yokluğu, CPIE girdi aktarımı, Axe WCAG21AA, 390px mobil |
| Backend E2E | `pnpm test:e2e:backend` | 6 / 6 geçti | Hesaplar, katalog, finans, pazaryeri, operasyon, özel çalışma alanı |

---

## 5. 50.000 İlan Kontrollü Performans Benchmark Ölçümleri

`scripts/benchmark-matching.cjs` üzerinde izole geçici PostgreSQL şeması (`50.000` kurgusal ilan, `10 × 5.000` batch seed) ve `30` yineleme ile gerçek ölçümler alındı:

### A. Domain + Multi-Batch Cursor Boru Hattı (`originCountry: 'TR'`, `2.000 / 16.333` taranan aday, kısmi bütçe)
- `candidateQueryMs`: P50 = `292.71 ms`, P95 = `508.75 ms`
- `eligibilityMs`: P50 = `159.10 ms`, P95 = `204.07 ms`
- `cpieMs`: P50 = `117.14 ms`, P95 = `141.86 ms`
- `alternativesMs`: P50 = `24.70 ms`, P95 = `41.34 ms`
- `rankingMs`: P50 = `1.18 ms`, P95 = `2.43 ms`
- `totalMs`: P50 = `608.23 ms`, P95 = `812.53 ms`

### B. Gerçek NestJS HTTP API E2E (`POST /api/v1/matching/search`)
- **Tam Tarama (`originCountry: 'ES'`, `1.000 / 1.000` aday, `partialScan: false`, `budgetExhausted: false`):**
  - `apiE2eMs`: P50 = `262.61 ms`, P95 = `621.00 ms`
  - Örnek sunucu iç kırılımı: `candidateQueryMs=92.65`, `eligibilityMs=1.89`, `cpieMs=62.12`, `alternativesMs=57.39`, `rankingMs=0.04`, `totalMs=215.55 ms`
- **Kısmi Bütçeli Tarama (`originCountry: 'TR'`, `2.000 / 16.333` aday, `partialScan: true`, `budgetExhausted: true`):**
  - `apiE2eMs`: P50 = `572.51 ms`, P95 = `634.35 ms`
  - Örnek sunucu iç kırılımı: `candidateQueryMs=388.70`, `eligibilityMs=3.21`, `cpieMs=136.82`, `alternativesMs=18.75`, `rankingMs=1.31`, `totalMs=550.89 ms`

---

## 6. Bilinen Kalan Sınırlar ve Sprint 09 Geçiş Kriterleri

- Gerçek kamyon rota ağı, canlı GPS, otomatik karayolu km, trafik/hava/rüzgâr ve otomatik geçiş ücreti (toll) henüz uygulanmamıştır (Sprint 09 ve 09.5 kapsamı).
- `Vehicle` / `Driver` kayıtlarında `adrVerifiedCertificate` ve `reeferMinTempC` / `reeferMaxTempC` alanları opsiyonel domain/katalog alanı olarak desteklenir; PostgreSQL şemasına belge yükleme/OCR eklenmesi Sprint 10 kapsamındadır.
- Çoklu batch taramada varsayılan bütçe `2.000` ilanla sınırlandırılmıştır; daha geniş filtrelerde `scanScope.partialScan` bayrağı kullanıcıya ve API istemcisine açıkça bildirilir.
- Tasarım dönüşümü (Signature Design) Sprint 10.5 kapsamındadır; bu sprintte yalnızca doğruluk ve kullanılabilirlik düzeltmeleri yapılmıştır.
