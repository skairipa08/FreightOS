# Sprint 08 · Akıllı Eşleştirme, Dönüş Yükleri ve Ekonomik Karar Motoru Raporu

## 1. Dal, Başlangıç ve Kapsam

- **Geliştirme dalı:** `sprint/08-smart-matching`
- **Taban dal / commit:** `sprint/07.5-product-experience` (`6410f64f84d9cf903b4d7882ab163f1ae15b3205`)
- **Kapsam kaynakları:** `kaynaklar/FreightOS_Detayli_Urun_Agaci_v2_0.pdf` (Özellik 13–22, 24–25), `kaynaklar/FreightOS_Urun_Envanteri_v2_0.xlsx`, `docs/ROADMAP.md`, `.agents/skills/freightos-algorithm-engineering/SKILL.md`

Bu sprintte taşıyıcının kendi araçları, dorseleri, sürücüleri, açık/tamamlanmış seferleri, pazaryeri yükleri ve `@freightos/cpie` maliyet verileri üzerinden **deterministik, kural tabanlı ve açıklanabilir** yük önerileri ile dönüş yükü ekonomik katkı analizi geliştirilmiştir. Sistem öneri üretir; kullanıcının yerine otomatik teklif vermez, rezervasyon yapmaz veya sefer atamaz.

---

## 2. Eşleştirme Algoritması ve Matematik

Saf karar çekirdeği `packages/matching` (`@freightos/matching`) paketinde yan etkisiz (`Math.random()` ve `Date.now()` olmadan, dışarıdan geçilen UTC `nowIso` ile) geliştirilmiştir.

### 2.1 Operasyonel Uyum İndeksi (`0–100`)

Operasyonel uyum skoru, yalnızca `ELIGIBLE` ve `CONDITIONAL` adaylar için hesaplanır (`INELIGIBLE` adaylar için skor daima `0` olur):

$$\text{Score}_{0..100} = \operatorname{clamp}_{[0,100]}\!\left(100 \cdot \sum_{k \in D} w_k \cdot s_k\right)$$

Burada $s_k \in [0, 1]$ dört ayrı boyuttur:
1. **`vehicleCapacityScore` ($w = 0.30$):** Bilinen ağırlık kapasitesi varsa $0.40 + 0.60 \cdot \min(1, \text{weightKg} / \text{effectivePayloadKg})$; kapasite bilinmiyorsa `0.25`.
2. **`timingAvailabilityScore` ($w = 0.25$):** Yükleme penceresinin yakınlığı ($\max(0.40, \min(1, 1 - \Delta h / 336))$); sürücü atanmamışsa `0.70` çarpanı uygulanır.
3. **`locationCorridorScore` ($w = 0.25$):** Aynı şehir = `1.0`, kullanıcı/Haversine mesafesi varsa $\max(0.10, \min(1, 1 - \text{emptyKm}/550))$, aynı ülke = `0.60`, yalnızca konum kaynağı varsa `0.25`, konum yoksa `0`.
4. **`dataCompletenessScore` ($w = 0.20$):** $\max(0, 1 - \text{missingCount} / 7)$.

- **Eksik veri ağırlık kuralı:** Eksik alanların ağırlığı kesinlikle diğer kriterlere yeniden dağıtılmaz; eksik veri adaya avantaj sağlamaz.
- **Etiketleme:** `operationalFit.isAiProbability = false`, `weightsExperimental = true`, `policyVersion = "0.1.0-experimental"`. Bu skor yapay zekâ başarı olasılığı değildir; Sprint 11–12 saha kalibrasyonuna kadar mühendislik varsayımıdır.

---

## 3. Zorunlu Koşullar ve Üç Durumlu Uygunluk Modeli

Puanlama ve ekonomik sıralamadan önce tüm zorunlu koşullar denetlenir:

- **Erişim ve durum:** Kendi ilanı olmama, doğrudan talep alıcı kontrolü (`recipientId`), `PUBLISHED` durum ve `deadline > now`.
- **Araç ve dorse kombinasyonu:** `TRACTOR` mutlaka `TRAILER` gerektirir; `RIGID`/`VAN` tek başına çalışır; `TRAILER` tek başına ana araç olamaz. `terms.vehicleType` ve `terms.trailerKind` kontrol edilir.
- **Kapasite kesişimi:** Çekici + dorse çiftinde etkin ağırlık kapasitesi $\min(\text{tractor.payloadKg}, \text{trailer.payloadKg})$ üzerinden hesaplanır. Yük ağırlığı, hacim (`volumeM3`) ve palet (`pallets`) sınırları aşılırsa `INELIGIBLE` üretilir.
- **Ekipman, sıcaklık ve ADR:** Sıcaklık kontrollü yüklerde frigorifik (`REEFER`) donanım gerekir. ADR yüklerinde doğrulanmış araç/sürücü belgesi yoksa `ELIGIBLE` yerine `CONDITIONAL` (`ADR_CERTIFICATION_UNVERIFIED`) verilir.
- **Müsaitlik ve yarı açık zaman çakışması:** Arşivli, bakımda veya hizmet dışı araç/dorse/sürücü ve teslimattan önce süresi dolan ehliyet `INELIGIBLE` üretir. Açık seferlerle çakışma `[a1, b1)` ve `[a2, b2)` yarı açık aralıklarında $a_1 < b_2 \land a_2 < b_1$ kuralıyla denetlenir; bitişik `[t0, t1)` ve `[t1, t2)` aralıkları çakışmaz.

### Üç Durum Ayrımı
- `ELIGIBLE`: Denetlenebilen zorunlu koşullarla uyumlu (`legalComplianceDisclaimer: "NOT_FULL_LEGAL_COMPLIANCE"`).
- `CONDITIONAL`: Kritik veya destekleyici veri eksik (`PAYLOAD_UNKNOWN`, `VOLUME_UNKNOWN`, `PALLETS_UNKNOWN`, `TRAILER_KIND_UNKNOWN`, `EQUIPMENT_UNKNOWN`, `ADR_CERTIFICATION_UNVERIFIED`, `DRIVER_UNASSIGNED`, `DRIVER_LICENSE_EXPIRY_UNKNOWN`). Bilinmeyen kapasite **asla sınırsız kabul edilmez**.
- `INELIGIBLE`: Bilinen zorunlu koşul ihlali var. Yüksek kâr veya acil yük etiketi zorunlu koşul ihlalini **asla telafi edemez**.

---

## 4. Ağırlıklar, Varsayımlar ve Sıralama

| Boyut | Başlangıç Ağırlığı | Durum |
|---|---:|---|
| Araç ve kapasite uyumu | 0.30 | Mühendislik varsayımı (`0.1.0-experimental`) |
| Zaman ve müsaitlik uyumu | 0.25 | Mühendislik varsayımı (`0.1.0-experimental`) |
| Konum ve koridor uyumu | 0.25 | Mühendislik varsayımı (`0.1.0-experimental`) |
| Veri kapsamı ve güveni | 0.20 | Mühendislik varsayımı (`0.1.0-experimental`) |

**Sıralama hedefleri:** `operational_fit`, `total_profit`, `profit_per_day`, `empty_km`, `profit_margin`, `upcoming_pickup`.
- Sıralamada daima `ELIGIBLE` < `CONDITIONAL` < `INELIGIBLE` katman sırası korunur.
- Ekonomik sıralamada (`total_profit`, `profit_per_day`, `profit_margin`) yalnızca `comparable === true` (aynı para birimi veya geçerli `Exchange` kuru bulunan, yol mesafesi girilmiş ve tam maliyetli) adaylar üstte kıyaslanır; kârı bilinmeyen adaylar sıfır kârlı veya zararlı kabul edilmez, ayrı alt grupta gösterilir.
- **Kararlı eşitlik bozma (tie-break):** `eligibilityTier` → birincil metrik → `operationalFit.score0To100` → `emptyKm` (artan, `null` sonda) → `evidence` (`A < B < C < U`) → `listing.id` → `vehicleId` → `trailerId`.

---

## 5. CPIE, Konum Sınırları ve Dönüş Yükü Hesabı

- **CPIE entegrasyonu:** `@freightos/cpie` içindeki `calculateTrip`, `convert`, `decimal`, `money` ve `validSource` doğrudan kullanılır; paralel maliyet formülü yazılmamıştır. `U` kanıt düzeyindeki eğriler `validSource` tarafından reddedilir (`comparable: false`, `U_CLASS_CURVE_EXCLUDED`).
- **Bağlı araç-günü:** `profitPerDay` değeri yalnızca sürüş saatleri üzerinden değil, planlanan yükleme–teslimat süresinden hesaplanan tam ekonomik `vehicleDays` üzerinden üretilir.
- **Konum ve mesafe sınırı (Sprint 09 öncesi):** Gerçek kamyon rotası ve canlı GPS henüz yoktur. Yalnızca kayıtlı araç konumu (`MANUAL` / `LAST_TRIP_DESTINATION`), sefer varış noktası, şehir bilgisi veya kullanıcı girişi mesafe kullanılır. Koordinat varsa hesaplanan Haversine mesafesi açıkça `STRAIGHT_LINE_APPROXIMATE` olarak etiketlenir ve **asla CPIE kesin sürüş mesafesi olarak kullanılmaz** (`timingVerified: false`).
- **Dönüş yükü ek katkısı:**
  $$\text{IncrementalProfit} = (\text{RevenueWithReturn} - \text{RevenueWithoutReturn}) - (\text{CostWithReturn} - \text{CostWithoutReturn})$$
  Gidiş seferinin sabit giderleri ve gidiş mesafesi iki senaryoda da yalnızca bir kez hesaba katılır (`doubleCountingPrevented: true`); tam sefer kârı (`fullTripProfit`) ile ek katkı kârı (`incrementalProfit`) ayrı raporlanır. Maliyet kalemleri veya yol mesafesi eksikse kesin katkı kârı üretilmez (`comparable: false`).

---

## 6. Veri Modelleri, API ve Yetkilendirme

### Prisma Şeması ve Migration (`202612110001_smart_matching`)
- `Vehicle` tablosuna isteğe bağlı konum alanları eklendi: `lastKnownCity`, `lastKnownCountry`, `lastKnownLat`, `lastKnownLng`, `locationRecordedAt`, `locationSource`.
- `MatchingPolicyVersion`, `MatchingRequest`, `MatchingSnapshot` modelleri ve `AuditAction.MATCHING_EVALUATED` eklendi.
- `MarketplaceListing` üzerine aday ön filtrelemesi için `MarketplaceListing_status_recipientId_deadline_weightKg_idx` bileşik indeksi eklendi.
- Çoklu yük birleştirme (Özellik 22) için yalnızca mimari sözleşme (`consolidationContractSchema`, `PLANNED_ARCHITECTURAL_ONLY`) tanımlandı.

### REST API Uç Noktaları (`MatchingModule`)
- `POST /api/v1/matching/search`
- `POST /api/v1/matching/evaluate` (teklif/atama öncesi güncel ilan revizyonu ve canlı varlık müsaitliğini yeniden doğrular; `persistSnapshot: true` için `finance-estimate` izni ve audit kaydı gerekir)
- `POST /api/v1/matching/return-loads`

**Yetkilendirme ve Gizlilik:** Tüm uç noktalar `@OrganizationAccess('read')` + `marketActor(tx, request, 'carrier')` (pilot kapsamı ve taşıyıcı üyelik doğrulaması) ile `RepeatableRead` veya `Serializable` işlem içinde çalışır. Rakip teklifleri, göndericinin özel adres/notları (`privateTerms`) ve diğer şirketlerin filo/maliyet profilleri yanıtlara **asla** sızdırılmaz.

---

## 7. Eksik Veri Davranışı

- Bilinmeyen kapasite → `CONDITIONAL`, sınırsız sayılmaz.
- Bilinmeyen/eksik yol mesafesi → CPIE `ROAD_DISTANCE_MISSING`, `comparable: false`.
- Farklı para biriminde kur eksikliği → `FX_RATE_MISSING`, doğrudan kıyaslama yapılmaz.
- Eksik maliyet kalemi veya `U` sınıfı tüketim eğrisi → `comparable: false`, sıfır maliyet varsayılmaz.
- Eski ilan revizyonu (`listingVersion !== listing.version`) → `staleListingWarning: true`.

---

## 8. Test Sonuçları

Tüm testler son kod değişikliğinden sonra yerel izole test ortamında çalıştırılmıştır:

| Kontrol | Komut | Sonuç |
|---|---|---|
| Derleme | `pnpm build` | 5/5 paket geçti (`contracts`, `cpie`, `matching`, `api`, `web`) |
| Lint | `pnpm lint` | Geçti (0 hata; mevcut 2 TanStack Table uyumluluk uyarısı korundu) |
| Strict TypeScript | `pnpm typecheck` | 8/8 görev geçti |
| Birim & Property-Based | `pnpm test` | 25/25 geçti (11 önceki + 14 Sprint 08 birim ve 100 senaryolu PRNG invariant testi) |
| Migration | `pnpm test:migration` | Sprint 03 → 08 yükseltme ve boş PostgreSQL kurulumu geçti |
| PostgreSQL Entegrasyon | `pnpm test:integration` | 7/7 dosya, 30/30 test geçti (29 önceki + Sprint 08 eşleştirme/gizlilik/güncellik testi) |
| Playwright Açık Web & Demo E2E | `pnpm test:e2e` | 17/17 geçti (16 önceki + `tests/e2e/matching.spec.ts` Axe, TR/EN/DE, mobil, tema) |
| Playwright Arka Uç E2E | `pnpm test:e2e:backend` | 6/6 geçti |

---

## 9. 50.000 Kurgusal İlan Performans Ölçümü

`scripts/benchmark-matching.cjs` ile izole geçici `freightos_test` şemasında **50.000 kurgusal `MarketplaceListing`** kaydı oluşturularak aday batch limiti `200` üzerinde `30` ardışık ölçüm alınmış ve şema temizlenmiştir:

| Aşama | P50 (ms) | P95 (ms) |
|---|---:|---:|
| PostgreSQL Aday Sorgusu (`candidateQueryMs`) | 26.50 | 31.07 |
| Uygunluk ve Konum Değerlendirmesi (`eligibilityMs`) | 12.13 | 20.83 |
| CPIE Ekonomik Değerlendirme (`cpieMs`) | 7.12 | 10.14 |
| **Toplam (`totalMs`)** | **46.54** | **62.89** |

---

## 10. Görsel Kanıtlar

`docs/screenshots/sprint-08/` altında 10 kurgusal demo ekran görüntüsü üretilmiştir:
- `01-smart-matching.png`, `02-vehicle-selection.png`, `03-eligible-and-conditional.png`, `04-ineligible-reasons.png`, `05-economic-sorting.png`, `06-return-load-comparison.png`, `07-cpie-details.png`, `08-planning-timeline.png`, `09-mobile-matching.png`, `10-theme-light-dark.png`.

---

## 11. Bilinen Sınırlar ve Kapsam Dışı Öğeler

- Gerçek kamyon rotası, otomatik karayolu mesafesi, toll/geçiş ücreti motoru, canlı GPS, trafik/hava/rüzgâr ve yasal sürüş/dinlenme süresi motoru Sprint 09+ kapsamındadır; sahte veriyle çalışan modül gibi gösterilmemiştir.
- Çoklu yük birleştirme (Özellik 22) yalnızca mimari sözleşme düzeyindedir.
- Otomatik teklif/rezervasyon, LLM/ML karar motoru, yeni büyük araç veri aktarımı ve Sprint 10.5 Signature Design dönüşümü kapsam dışıdır.
- Varsayılan ağırlıklar (`0.30 / 0.25 / 0.25 / 0.20`) deneysel mühendislik varsayımıdır.

---

## 12. Kullanılan Skill'ler ve Ajan Dağılımı

- **Kullanılan skill'ler:** `freightos-algorithm-engineering`, `test-driven-development`, `systematic-debugging`, `verification-before-completion`, `nestjs`, `nestjs-data`, `nestjs-auth`, `nestjs-testing`, `prisma-client-api`, `supabase-postgres-best-practices`, `api-and-interface-design`, `security-and-hardening`, `performance-optimization`, `react-best-practices`, `interface-design`.
- **Ajan ve model dağılımı:** Ana ajan (Gemini 4 Neon) tek ajan akışında mimari tasarımı, `@freightos/matching` saf karar çekirdeğini, Prisma şemasını, `MatchingModule` API katmanını, React arayüzünü/Gantt zaman çizelgesini, testleri, 50k benchmark'ı ve kabul incelemesini gerçekleştirmiştir. Carbon veya harici model kullanılmamıştır.

---

## 13. GitHub ve CI Durumu

- **Dal:** `sprint/08-smart-matching`
- **Taslak PR:** [#8 · Sprint 08: Smart Matching, Return Loads & Economic Decision Engine](https://github.com/skairipa08/FreightOS/pull/8) (`sprint/07.5-product-experience` tabanına açıldı)
- **Quality CI (`b2ac909`):**
  - [Quality · push (`48763321696`)](https://github.com/skairipa08/FreightOS/actions/runs/48763321696/job/149908568454) — **Başarılı** (`4m26s`)
  - [Quality · pull_request (`48763331379`)](https://github.com/skairipa08/FreightOS/actions/runs/48763331379/job/149908601504) — **Başarılı** (`3m45s`)
- **Korunan yerel dosya:** `apps/web/next-env.d.ts` commit'lere dahil edilmemiştir.

---

## 14. Sprint 09 Geçiş Kriterleri

1. Sprint 09 kamyon rota motoru geldiğinde `MatchingLocation.distanceKind` değerinin `ROAD_ROUTED` ile genişletilmesi ve `timingVerified` bayrağının yalnızca gerçek ETA motoruyla `true` yapılması.
2. Otomatik karayolu mesafesi ve toll entegrasyonunun doğrudan `@freightos/cpie` girdi katmanına bağlanması.
3. Mevcut Sprint 08 deterministik kuralları, gizlilik sınırları ve üç durumlu uygunluk katmanının korunması.
