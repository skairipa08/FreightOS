# FREIGHTOS · SPRINT 09 TESLİM RAPORU

## Truck-Aware Routing, Road Network Intelligence, Toll Engine & Economic Route Optimization

---

## 1. Başlangıç ve Final Branch / Commit Hash

- **Başlangıç dalı ve final commit'i:** `sprint/08.5-matching-hardening` · `2a4954b` (`2a4954bb...`)
- **Çalışma dalı:** `sprint/09-truck-routing-toll-engine`
- **Çalışma ağacı:** `C:\Users\Administrator\.gemini\antigravity\worktrees\FreightOS\truck_aware_routing_engine`
- **Checkpoint commit zinciri:**
  1. `175b7de` — `chore: initialize sprint/09-truck-routing-toll-engine branch and progress tracking`
  2. `a658494` — `feat(contracts,routing): add Sprint 09 routing contracts, @freightos/routing domain, toll engine, and adapters`
  3. `f1ee456` — `feat(api,db): add Sprint 09 routing schema, migration, RoutingModule, and matching integration`
  4. `8528123` — `feat(web): add interactive truck route map, route alternatives, toll breakdown, and demo routing`
  5. `5d24921` — `test: add Sprint 09 R01-R35 tests, E2E screenshots, and controlled routing benchmark`
  6. Kapanış commit'i — bu raporu, `ADR-009`'u, kalıcı dokümantasyon güncellemelerini ve `AGENT_HANDOFF.md` kapanış devir kaydını içerir (`git rev-parse HEAD` üzerinden kapanış sonrasında doğrulanabilir).

---

## 2. Kullanılan Ajan ve Model

- **Ana ajan:** Antigravity (tek ajan akışı; gereksiz paralel ajan başlatılmadı)
- **Model:** Gemini 4 Neon (`High`) — Carbon veya harici model kullanılmadı.

---

## 3. Mevcut Mimarinin Değerlendirilmesi

- **Başlangıç durumu:** Sprint 08.5 (`2a4954b`) üzerinde `packages/contracts`, `packages/cpie`, `packages/matching`, `apps/api` (`MatchingModule`, `FinanceModule`, `OperationsStore`) ve `apps/web` (private + demo workspace) çalışır durumdaydı ve `37` unit, `30` integration, `17` web E2E, `6` backend E2E testi yeşil doğrulandı.
- **Sprint 09 öncesi tespit edilen boşluklar:**
  - `routeProviderContractSchema` yalnızca gelecek sözleşme yer tutucusuydu; kamyona özel gerçek karayolu ağı adaptörü, geocoding belirsizlik yönetimi, kapı (`gateLat`/`gateLng`) vs şehir merkezi ayrımı ve çok bacaklı geometri desteği yoktu.
  - Otomatik otoyol/vinyet/köprü/tünel toll motoru, ülke kapsam matrisi, vinyet sahiplik ayrımı ve çift sayım koruması mevcut değildi.
  - `@freightos/matching` çok aşamalı bütçe kontrollü dış rota taraması ile bağlı değildi.
  - `RoutingService` ilk şirket profil entegrasyonunda `COMPANY.fixed` (`OFFICE` vb.) kalemlerini henüz CPIE bacak satırlarına bağlamadığından entegrasyon testinde `FIXED_POLICY_MISSING` -> `PARTIAL` yakalandı ve `loadVehicleAndFinanceContext` içinde düzeltildi.

---

## 4. Yeni Mimari Kararlar

Ayrıntılı kayıt için bakınız: [docs/adr/ADR-009-truck-routing-toll-engine.md](adr/ADR-009-truck-routing-toll-engine.md).

- **Bağımsız domain paketi (`@freightos/routing`):** Sağlayıcıdan bağımsız kamyon rotası, bağlayıcı mesafe politikası (`UNAVAILABLE` zorunluluğu, Haversine/düz çizgi yasağı), otomatik toll/vinyet motoru, araç profili oluşturucu, CPIE köprüsü ve resilience katmanı (`ProviderExecutor`, `QuotaTracker`, `InMemoryRouteCache`) `packages/routing` altında toplandı.
- **Ağ vs domain ayrımı:** HTTP/sağlayıcı çağrıları veritabanı Serializable transaction'ları dışına alındı; `CapabilityRegistry` ile her sağlayıcının desteklediği/desteklemediği özellikler açıkça yönetiliyor.
- **PostGIS kararı:** Polygon kesişimi/geofence sorgusu Sprint 09 kapsamı dışında olduğundan ek PostGIS geometri kolonu/migration'ı eklenmeyip Sprint 09.5'e bırakıldı; mevcut `database-test` imajı `PostGIS 3.5` hazır kalmaktadır.
- **Kapsam & benchmark politikası:** Kullanıcı yönlendirmesi gereği `10.000`/`50.000` ilanlık ve uzun süreli stres / yüksek eşzamanlılık benchmark'ları yerel bağımsız çalıştırmaya **`DEFERRED_LOCAL_BENCHMARK`** olarak ayrıldı; geliştirme doğrulaması kontrollü 100 ve 1.000 ilanlık senaryolarla sınırlı tutuldu.

---

## 5. Eklenen ve Değiştirilen Dosyalar

- **Sözleşmeler (`packages/contracts`):**
  - `packages/contracts/src/routing.ts` (yeni — geocoding, konum modeli, kamyon profili, kısıtlar, çoklu bacak, segment, toll olayı & manuel düzeltme, CPIE rota özeti, 6 bacaklı dönüş yükü karşılaştırması, sağlayıcı sağlık/kota sözleşmeleri)
  - `packages/contracts/src/matching.ts`, `packages/contracts/src/index.ts` (geriye dönük uyumlu `matchingSearchInputSchema`, `returnLoadSearchInputSchema`, `matchingScanScopeSchema`, `routeProviderContractSchema` genişletmesi)
- **Routing Domain Paketi (`packages/routing`):**
  - `packages/routing/package.json`, `tsconfig.json`, `src/index.ts`
  - `packages/routing/src/{capabilities,policy,vehicle-profile,toll-engine,toll-engine-types,cpie-bridge,resilience,engine}.ts`
  - `packages/routing/src/adapters/{types,here,ptv,custom,fixture}.ts`
- **API & Veritabanı (`apps/api`):**
  - `apps/api/prisma/schema.prisma` (+12 tablo ve `AuditAction` enum eklemeleri)
  - `apps/api/prisma/migrations/202612120001_truck_routing_toll_engine/migration.sql`
  - `apps/api/src/{routing,routing-cache,app,config,matching,matching-candidates}.ts`
  - `apps/api/test/{routing.unit.test.ts,routing.integration.test.ts}`, `apps/api/package.json`
- **Web Arayüzü & Demo (`apps/web`):**
  - `apps/web/src/features/private-workspace/{routing-workspace,route-map,routing-copy,workspace-presentation,private-workspace,finance-workspace,finance-calculator}.tsx`
  - `apps/web/src/features/demo-workspace/{routing,demo-workspace,routes,store}.ts`
  - `apps/web/src/app/private-workspace/private-workspace.css`, `apps/web/package.json`, `apps/web/next.config.ts`
- **Test, Benchmark & Dokümantasyon:**
  - `tests/e2e/routing.spec.ts`, `scripts/benchmark-routing.cjs`, `scripts/{test-database,test-upgrade}.cjs`
  - `docs/adr/ADR-009-truck-routing-toll-engine.md`, `docs/SPRINT_09_PROGRESS.md`, `docs/SPRINT_09_REPORT.md`, `docs/screenshots/sprint-09/01..07*.png`
  - `AGENTS.md`, `AGENT_HANDOFF.md`, `docs/ROADMAP.md`, `docs/FEATURE_STATUS.md`, `docs/THIRD_PARTY_LICENSES.md`, `docs/ARCHITECTURE.md`, `.agents/skills/freightos-algorithm-engineering/SKILL.md`

---

## 6. Sağlayıcı Adaptörleri ve Desteklenen Yetenekler

| Sağlayıcı ID | Sınıf | Mod | Ticari Durum | Kamyon Profili | Alternatifler | Toll / Vinyet | Matrix | Canlı Trafik | Gelişmiş Özellikler |
|---|---|---|---|---|---|---|---|---|---|
| `HERE` | `HereRoutingAdapter` | API v8 + Geocode | Key yok (`UNCONFIGURED`) | Boyut, ağırlık, aks, ADR tünel, emisyon (`transportMode=truck`, asla `car` değil) | `alternatives=2` | Ülke & geçiş ücreti ayrımı sözleşmesi | Opsiyonel (`HERE_API_KEY` sonrası) | `LIVE_TRAFFIC` (dokümante edilmiş alanlar) | Request param inşası test edildi (`R05`); canlı HTTP doğrulaması **`BLOCKED_EXTERNAL_PROVIDER`** |
| `PTV_LOGISTICS` | `PtvRoutingAdapter` | Developer Routing v1 + Geocoding | Key yok (`UNCONFIGURED`) | `EUR_TRAILER_TRUCK` / `EUR_TRUCK_40T`, aks yükü, yükseklik/genişlik/uzunluk, `monetaryCostOptions` | Resmi alternative profile / seçenekleri | Detaylı toll event & vignette parser sözleşmesi | Matrix & Sequence hook'ları | `LIVE_TRAFFIC` & `HISTORICAL` | Request param & parse test edildi (`R05`); canlı HTTP doğrulaması **`BLOCKED_EXTERNAL_PROVIDER`** |
| `CUSTOM` | `CustomRoutingAdapter` | Müşteri/Gateway HTTP | Key yok (`UNCONFIGURED`) | FreightOS JSON sözleşmesi | Gateway yeteneğine bağlı | Gateway yeteneğine bağlı | Kapasite kaydına bağlı | `HISTORICAL_SCHEDULED` | Capability registry ve HTTP hata ayrımı hazır |
| `FIXTURE` | `FixtureRoutingAdapter` | Yalnızca test & açık demo | `HEALTHY` (yalnızca `ROUTING_ALLOW_FIXTURE=true` ile veya demo deposunda) | Tüm boyutlar + yükseklik/ağırlık ihlali + belirsiz `Frankfurt` geocode | Gerçek çoklu alternatif (`München->Lyon` 3, `Sofia->Plovdiv` 1, `İstanbul->München` 3) | TR, DE, AT, FR, CH, IT, RO, BG, RS senaryoları (sentetik) | Desteklenir | `NONE` | `FIXTURE_SYNTHETIC` olarak işaretlenir; canlı veri yerine konulamaz |

---

## 7. Gerçek Sağlayıcı Entegrasyon Durumu ve Sınıflandırma

**Kritik Uyarı:** Bu çalışma ortamında `HERE_API_KEY`, `PTV_API_KEY` veya `CUSTOM_ROUTING_BASE_URL` kimlik bilgileri bulunmamaktadır ve hiçbir ücretli abonelik/çağrı başlatılmamıştır. Bu nedenle sistem **production-ready ticari kamyon navigasyonu olarak ilan edilemez**; canlı sağlayıcı duman testleri **`BLOCKED_EXTERNAL_PROVIDER`** durumundadır.

### Yetenek Durum Sınıflandırması (Section 19 Standardı)

| Kategori | Kapsam ve Kanıt |
|---|---|
| **Implemented and verified** | `@freightos/routing` deterministik domain kuralları; Haversine/düz çizgi yasağı (`R01–R03`); kamyon profil oluşturma & kısıt doğrulama (`R06–R07`); toll/vinyet tekilleştirme, çift köprü geçişi koruması, FX normalizasyonu (`R13–R18`); CPIE entegrasyonu (`R12, R35`); 6 bacaklı dönüş yükü karşılaştırması (`R19–R20`); Prisma 12 tablolu şema & SQL CHECK kısıtlı migration; `RoutingModule` HTTP uç noktaları; `VIEWER` redaksiyonu ve cross-tenant izolasyonu (`R28–R29`); etkileşimli harita & CPIE aktarımı (`R30–R33`); `build`, `typecheck`, `lint`, `52` unit, `8` integration dosyası (`31` test), `test:migration`, `18` web E2E, `6` backend E2E. |
| **Implemented and fixture-tested** | `HereRoutingAdapter` / `PtvRoutingAdapter` parametre inşası ve kısıt mapping'i; `FixtureRoutingAdapter` üzerinden `München->Lyon`, `İstanbul->München`, `Sofia->Plovdiv`, `İstanbul->Ankara`, `İstanbul->İstanbul` koridorları; `AMBIGUOUS_LOCATION` (`Frankfurt`) seçici; tek alternatifin yapay 3'e tamamlanmaması (`R11`); kontrollü `100`/`1.000` benchmark, mock `25ms` gecikme, simüle timeout ve `429` retry kurtarması (`scripts/benchmark-routing.cjs`). |
| **Blocked by external credentials** | Gerçek HERE v8 / PTV v1 / Custom Gateway canlı HTTP istekleri ve Bölüm 17 canlı koridor duman testleri (İstanbul–Ankara, Türkiye–Almanya, Türkiye–İtalya, Almanya–Fransa, Avusturya/İsviçre, feribotlu rota) — **`BLOCKED_EXTERNAL_PROVIDER`**. |
| **Blocked by licensing or provider coverage** | Türkiye (`TR`), Sırbistan (`RS`) ve AB dışı transit geçişlerin ticari sağlayıcı tarife doğruluğu (`EXTERNAL_VERIFICATION_REQUIRED` — harici lisans ve sağlayıcı veri kapsam onayı olmadan `VERIFIED_PRICED` işaretlenmez); `10k`/`50k` & stres/yüksek eşzamanlılık koşuları **`DEFERRED_LOCAL_BENCHMARK`** kararı kapsamında bilerek ertelenmiştir. |
| **Planned for Sprint 09.5** | Tarihsel/canlı trafik & kapanmalar; segment ETA'sına göre hava durumu/rüzgâr/eğim örneklemesi (`weatherSampleAtIso` hook'u hazır); sınır kapısı/gümrük bekleme tahmini; EU 561/2006 sürücü sürüş-mola takograf hesabı; canlı GPS konum akışı, rota sapma (off-route), geofence; yakıt istasyonu & park optimizasyonu; PostGIS `geography`/`geometry` GiST indeksleri. |
| **Not implemented** | Çok araçlı VRP rota optimizasyonu; çoklu yük konsolidasyon çözücüsü; canlı harici e-posta/bildirim veya OCR fatura eşleştirmesi (Sprint 10). |

---

## 8. Ülke ve Geçiş Ücreti (Toll / Vignette) Kapsam Matrisi

| Ülke Kodu | Ülke | Kapsam Durumu | Desteklenen Ücret Tipleri | Önemli Kısıt / Not |
|---|---|---|---|---|
| `TR` | Türkiye | `EXTERNAL_VERIFICATION_REQUIRED` | Mesafe / Köprü-Tünel (varsayılan ticari doğrulama gerektirir) | Sağlayıcı tarife onayı olmadan sıfır varsayılmaz; eksikse `UNAVAILABLE` / `PARTIAL`. |
| `BG` | Bulgaristan | `PARTIAL_COVERAGE` | BGTOLL mesafe, Tuna köprüsü (`BRIDGE`) | Aynı köprüden iki ayrı geçiş korunur (`R16`). |
| `RO` | Romanya | `VIGNETTE_BASED` | Rovinieta vinyet + köprü geçişi | Aynı hak penceresinde vinyet tekilleştirilir; `EXISTING_VALID_VIGNETTE` nakit çıkışına eklenmez (`R15`). |
| `RS` | Sırbistan | `EXTERNAL_VERIFICATION_REQUIRED` | Otoyol geçişi (Putevi Srbije) | Eksik ücret sıfır varsayılmaz; tam maliyetli alternatifin önüne geçemez (`R35`). |
| `HU`, `AT`, `DE`, `IT`, `FR`, `NL`, `BE`, `PL`, `CZ`, `SK`, `SI`, `HR`, `ES`, `PT` | AB Koridor Ülkeleri | `VERIFIED_SUPPORT` / `VIGNETTE_BASED` | HU-GO, ASFINAG GO-Box, Toll Collect (`CO₂`/Euro sınıfı), Telepass, APRR/ASF, LKW-Maut | Sağlayıcı kimlik bilgisi bağlandığında aktif; aks/ağırlık/Euro/CO₂ parametreleri aktarılır. |
| `CH`, `GB` | AB Dışı Avrupa | `PARTIAL_COVERAGE` | LSVA (`CH`), Dartford/M6 (`GB`) | Gümrük & AB dışı tarife uyarıları gösterilir; eksik kısım `PARTIAL` işaretlenir. |

---

## 9. API Endpoint ve Contract Değişiklikleri

### `@freightos/contracts` (`packages/contracts/src/routing.ts` & `matching.ts`)

- Yeni Zod şemaları: `routingLocationInputSchema`, `resolvedLocationSchema`, `truckRouteProfileSchema`, `routeRestrictionSummarySchema`, `tollChargeEventSchema`, `tollSummarySchema`, `routeLegSchema`, `routeSegmentSchema`, `routeEconomicSummarySchema`, `routeAlternativeSchema`, `routeCalculateRequestSchema`, `routeCalculateResponseSchema`, `geocodeRequestSchema`, `geocodeResponseSchema`, `routeReturnCompareRequestSchema`, `routeReturnCompareResponseSchema`, `routeManualTollOverrideRequestSchema`, `providerStatusResponseSchema`, `routeSnapshotSummarySchema`.
- Mevcut `matchingSearchInputSchema`, `returnLoadSearchInputSchema`, `matchingScanScopeSchema` ve `routeProviderContractSchema` alanları varsayılan/opsiyonel eklenerek Sprint 08/08.5 istemcileriyle %100 geriye dönük uyumlu korundu.

### `apps/api` (`/api/v1/routing/*` & `/api/v1/matching/*`)

- `GET /api/v1/routing/providers` — Sağlayıcı yetenekleri, sağlık durumu, ülke toll kapsam matrisi ve günlük organizasyon kotası.
- `POST /api/v1/routing/geocode` — Adres/koordinat çözümleme, belirsiz adayların döndürülmesi (`AMBIGUOUS`), kapı/bina ofseti ve opsiyonel `LocationReference` kaydı.
- `POST /api/v1/routing/calculate` — Kamyon rotası, çoklu alternatif, toll/kısıt/CPIE değerlendirmesi, `persistSnapshot` ile immutable `RouteSnapshot` kaydı ve `VIEWER` redaksiyonu.
- `GET /api/v1/routing/snapshots` ve `GET /api/v1/routing/snapshots/:id` — Tenant kapsamlı rota geçmişi (`VIEWER` finansal alanları redakte edilir; farklı tenant ID ile erişimde `404`).
- `PATCH /api/v1/routing/snapshots/:id/tolls/:chargeEventId` — Yalnızca yetkili roller (`OWNER`/`ADMIN` vb.; `VIEWER` -> `403`) tarafından kaynak ve gerekçeli manuel toll düzeltmesi; `originalAutoSnapshot` ve `AuditLog` (`ROUTE_TOLL_OVERRIDDEN`) korunur.
- `POST /api/v1/routing/return-compare` — 6 bacaklı Senaryo A (gidiş + boş dönüş) vs Senaryo B (gidiş + dönüş yüküne boş yaklaşma + dönüş yüklü + nihai hedef) karşılaştırması.
- `POST /api/v1/matching/search` — `useTruckRouting: true` ve bütçe sınırı (`routeBudget`, `searchRouteBudget`) ile çok aşamalı gerçek kamyon rotası entegrasyonu.

---

## 10. Database ve Migration Değişiklikleri

Migration: `apps/api/prisma/migrations/202612120001_truck_routing_toll_engine/migration.sql` (Prisma 6.19.3 / PostgreSQL 17):

- **Yeni tablolar (12):** `LocationReference`, `RouteProviderCapability`, `RouteRequest`, `RouteSnapshot`, `RouteAlternative`, `RouteLeg`, `RouteSegment`, `TollChargeEvent`, `RouteEconomicEstimate`, `RouteCacheEntry`, `RoutingProviderLog`, `RoutingProviderUsage`.
- **Enum genişletmesi:** `AuditAction` -> `ROUTE_CALCULATED`, `ROUTE_TOLL_OVERRIDDEN`.
- **Veri bütünlüğü:** Tüm mesafe ve süre alanlarında PostgreSQL `CHECK (... >= 0)` kısıtları, `timestamptz(3)` UTC zaman damgaları, finansal sütunlarda `Decimal(14, 2)`/`Decimal(14, 6)` hassasiyeti, `RouteCacheEntry` ve `RoutingProviderUsage` için benzersiz tenant/key indeksleri ve tenant yabancı anahtarları.
- **Doğrulama:** `pnpm test:migration` ile hem Sprint 04→05→06→06.5→07→08→09 aşamalı yükseltmesi hem de temiz boş şemaya sıfırdan kurulum doğrulandı.

---

## 11. CPIE ve Matching Entegrasyonu

- `@freightos/cpie` (`calculateTrip`, `convert`, `validSource`) **tek finansal doğruluk kaynağıdır**.
- `packages/routing/src/cpie-bridge.ts`, her rota alternatifini yük ağırlığı, yakıt eğrisi, AdBlue, bakım, lastik, sürücü ücreti, sabit overhead dağılımı (Sprint 09 entegrasyon testinde keşfedilen `COMPANY.fixed` / `vehicleCfg` eksiksiz bağlandı), köprü/tünel, feribot/tren, otoyol ve komisyon kalemleriyle birlikte CPIE üzerinden hesaplar.
- `economicScope` (`FULL`, `VARIABLE`, `UNAVAILABLE`) ve `tollSummary.coverageStatus` (`VERIFIED_PRICED`, `VERIFIED_FREE_ROAD`, `PARTIAL`, `UNAVAILABLE`) ayrılır; eksik maliyetli alternatif asla `LOWEST_ECONOMIC_COST` seçilmez (`R35`).
- Ülke bazlı maliyet dağılımı (`PROPORTIONAL_BY_ROAD_KM_AND_DIRECT_COUNTRY_TOLL`) yalnızca muhasebe gösterimidir ve toplam maliyete ikinci kez eklenmez.
- `MatchingModule`: Aşama 1 operasyonel filtreleme (`loadSearchBatch`), Aşama 2 önbellek, Aşama 3 `routeBudget` kontrollü rota çağrısı, Aşama 4 CPIE, Aşama 5 sıralama (`scanScope` ile tam/kısmi kapsam raporu).

---

## 12. Alternatif Rota ve Dönüş Yükü Örnekleri (Fixture Kanıtlı)

1. **`München (GVZ München-Riem Tor 4) -> Lyon (Port Édouard-Herriot)`, 18.000 kg, €2.400 navlun (yaklaşma: `Milano -> München`, 498 km boş):**
   - **Alternatif 1 — `A8 / A5 / A36 (Karlsruhe–Mulhouse)` [`FASTEST`]:** `1.260 km` (`498` boş / `762` yüklü), `15 sa 30 dk`, Toll `€476,02` (`VERIFIED_PRICED`), Yakıt `330,4 L / €495,66`, Toplam Maliyet `€1.552,34`, Kâr `€847,66 (%35,3)`.
   - **Alternatif 2 — `A96 / A1 CH / A40 (Zürich–Genf)` [`SHORTEST`]:** `1.216 km` (en kısa km!), `16 sa 5 dk`, `CH` kısmi toll kapsamı (`PARTIAL` -> Toplam Maliyet `—`, Kâr `—`, `HIGH_WEIGHT`/kısmi uyarı — ekonomik kazanan olamaz).
   - **Alternatif 3 — `A8 / B31 / N83 / A39` [`LOWEST_ECONOMIC_COST`]:** `1.286 km` (`498` boş / `788` yüklü), `16 sa 35 dk`, Toll `€238,41` (`VERIFIED_PRICED`), Toplam Maliyet `€1.336,09`, Kâr **`€1.063,91 (%44,3)`** — en kısa olmamasına rağmen en yüksek ekonomik katkıyı üretir (`R12`).
2. **Dönüş Yükü Karşılaştırması (`München -> Lyon` + dönüş `Lyon -> München`, 12.000 kg, €1.450 navlun):**
   - **Senaryo A (Gidiş + Boş Dönüş):** `1.524 / 762 km` boş, Gidiş bacağı maliyeti `€1.153,82`, Toplam kâr `€552,33`.
   - **Senaryo B (Gidiş + Dönüş Yükü):** `1.524 / 0 km` boş, Önlenen boş km `762,00 km`, Gidiş bacağı maliyeti korundu (`€1.153,82` — `R19`), Dönüş katkı kârı **`€1.096,11`**.

---

## 13. Harita ve Arayüz Ekran Görüntüleri

Playwright (`SPRINT09_SCREENSHOTS=true pnpm test:e2e`) tarafından yakalanan ve incelenen gerçek arayüz görüntüleri:

- [`01-route-map-alternatives.png`](screenshots/sprint-09/01-route-map-alternatives.png) — Etkileşimli SVG harita, boş (kesikli) vs yüklü (düz) bacak ayrımı, 3 alternatif kart ve CPIE detay tablosu (`München -> Lyon` + `Milano` yaklaşma).
- [`02-ambiguous-geocode.png`](screenshots/sprint-09/02-ambiguous-geocode.png) — Belirsiz `Frankfurt` aramasında sessiz koordinat seçilmemesi (`Frankfurt am Main` vs `Frankfurt (Oder)` seçim butonları).
- [`03-cpie-toll-breakdown.png`](screenshots/sprint-09/03-cpie-toll-breakdown.png) — Kısmi toll kapsamlı `CH` alternatifinin seçilmesiyle CPIE kapsamının `UNAVAILABLE` / eksik toll durumuna senkron güncellenmesi.
- [`04-return-compare.png`](screenshots/sprint-09/04-return-compare.png) — Senaryo A vs B dönüş yükü karşılaştırması (`€552,33` vs `€1.096,11` katkı, korunan `€1.153,82` gidiş maliyeti).
- [`05-coverage-matrix.png`](screenshots/sprint-09/05-coverage-matrix.png) — Sağlayıcı yetenek/sağlık tablosu ve Türkiye + Avrupa toll kapsam matrisi.
- [`06-mobile-390.png`](screenshots/sprint-09/06-mobile-390.png) — `390x844` mobil görünüm (`scrollWidth - innerWidth <= 1`).
- [`07-light-theme.png`](screenshots/sprint-09/07-light-theme.png) — Aydınlık tema görünümü ve sentetik demo veri uyarı banner'ı.

---

## 14. TR / EN / DE Yerelleştirme ve Mobil Erişilebilirlik

- Tüm yeni ekran bileşenleri (`routing-workspace.tsx`, `route-map.tsx`, `routing-copy.ts`) eksiksiz **TR / EN / DE** çevirilerine sahiptir; E2E testinde (`R32`) ham enum kodlarının (`FIXTURE_SYNTHETIC`, `EMPTY_APPROACH`, `LOADED_HAUL`, `VERIFIED_PRICED`, `NOT_CHECKED_MISSING_PROFILE`) arayüze sızmadığı doğrulandı.
- **Axe WCAG 2.1 AA + Best Practice:** Heading hiyerarşisi (`h1 -> h2`) ilk E2E denetiminde yakalanıp düzeltildikten sonra `AxeBuilder` sıfır (`0`) ihlal bildirdi.
- **390px Mobil Görünüm:** Yatay taşma `<= 1 px` doğrulandı.

---

## 15. Güvenlik Testleri

- **`VIEWER` Finansal Gizlilik (`R28`):** `routing.integration.test.ts` içinde `VIEWER` kullanıcısı `POST /api/v1/routing/calculate`, `GET /api/v1/routing/snapshots` ve `GET /api/v1/routing/snapshots/:id` çağrılarında hem doğrudan finansal alanlardan (`economicSummary: null`) hem de dolaylı finansal sıralama sızıntısından (`!objectivesMatched.includes('LOWEST_ECONOMIC_COST')`) mahrum bırakılır; `PATCH .../tolls/...` çağrısında `403 Forbidden` alır.
- **Tenant İzolasyonu (`R29`):** Rakip organizasyon (`rival`) başka şirkete ait `snapshotId` okuma ve başkasının araç ID'siyle rota hesaplama isteklerinde `404 Not Found` alır.
- **Sır ve Veri Minimasyonu:** `HERE_API_KEY` / `PTV_API_KEY` hiçbir frontend paketine veya git geçmişine girmez; sağlayıcı adaptörlerine yalnızca rota parametreleri gönderilir (navlun, müşteri adı, sürücü kimliği gönderilmez).

---

## 16. Test Sonuçları, Gerçek Komut Çıktıları ve R01–R35 Matrisi

### Gerçek Komut Doğrulamaları (Final Koşular)

| Komut | Ortam / Not | Sonuç |
|---|---|---|
| `pnpm build` | `NODE_OPTIONS=--use-system-ca`, temiz `web` + `api` + 4 paket | **Geçti (6/6 görev, exit 0)** |
| `pnpm typecheck` | Strict TypeScript (tüm paket ve uygulamalar) | **Geçti (10/10 görev, exit 0)** |
| `pnpm lint` | ESLint (`apps/api`, `apps/web`, paketler) | **Geçti (0 hata; 2 mevcut TanStack Table uyarısı)** |
| `pnpm test` | `node --test` (unit + property + R01–R27, R33–R35) | **Geçti (52/52 test; 37 mevcut + 15 Sprint 09 test bloğu, exit 0)** |
| `pnpm test:migration` | Docker PG 17 (`5434/freightos_test`), Sprint 04→09 yükseltme + temiz kurulum | **Geçti (exit 0)** |
| `pnpm test:integration` | Docker PG 17 (`5434/freightos_test`) | **Geçti (8/8 dosya, 31 test: 30 mevcut + `routing.integration.test.ts`, exit 0)** |
| `pnpm test:e2e` | Playwright Chromium (`SPRINT09_SCREENSHOTS=true`) | **Geçti (18/18 test: 17 mevcut + `tests/e2e/routing.spec.ts`, exit 0)** |
| `pnpm test:e2e:backend` | İzole API port `3011` + temiz PG `5434` (sonrasında `FREIGHTOS_API_URL` kaldırılıp `web` `3001` için yeniden derlendi) | **Geçti (6/6 test, exit 0)** |

### R01–R35 Zorunlu Test İzlenebilirliği

| Kod | Beklenen Davranış | Test Kanıtı | Sonuç |
|---|---|---|---|
| R01 | Kuş uçuşu / düz çizgi fallback oluşmaz | `routing.unit.test.ts` (R01) | Geçti |
| R02 | Aynı şehirde farklı adresler otomatik `0 km` sayılmaz | `routing.unit.test.ts` (R02) | Geçti |
| R03 | Sağlayıcı yoksa `UNAVAILABLE`/`PROVIDER_UNCONFIGURED` (`USER_PROVIDED` geometri taklidi yapmaz) | `routing.unit.test.ts` (R03) & `routing.integration.test.ts` | Geçti |
| R04 | Belirsiz geocoding sessizce seçilmez | `routing.unit.test.ts` (R04) & `tests/e2e/routing.spec.ts` (`02-ambiguous-geocode.png`) | Geçti |
| R05 | Kamyon profilinde otomobil routing kullanılmaz (`HERE` & `PTV` sözleşmesi) | `routing.unit.test.ts` (R05) | Geçti |
| R06 | Uygun olmayan yükseklik/ağırlık kısıtı doğru işlenir | `routing.unit.test.ts` (R06) | Geçti |
| R07 | Eksik kısıt verisi `vehicleRestrictionsChecked: true` üretmez | `routing.unit.test.ts` (R07) | Geçti |
| R08 | Yüklü ve boş bacaklar ayrı hesaplanır (`Milano -> München -> Lyon`) | `routing.unit.test.ts` (R08) & `tests/e2e/routing.spec.ts` | Geçti |
| R09 | Farklı ilanların rota/mesafeleri birbirine sızmaz | `routing.integration.test.ts` & `matching.hardening.unit.test.ts` | Geçti |
| R10 | Alternatif rota geometrileri fingerprint ile ayrılır | `routing.unit.test.ts` (R10) | Geçti |
| R11 | Tek alternatif üç alternatif gibi gösterilmez (`Sofia -> Plovdiv`) | `routing.unit.test.ts` (R11) | Geçti |
| R12 | En kısa rota her zaman en ekonomik sayılmaz (`München -> Lyon`) | `routing.unit.test.ts` (R12) & `01-route-map-alternatives.png` | Geçti |
| R13 | Toll eksikliği sıfır maliyet oluşturmaz | `routing.unit.test.ts` (R13) & `03-cpie-toll-breakdown.png` | Geçti |
| R14 | Doğrulanmış ücretsiz yol sıfır ücret üretebilir (`VERIFIED_FREE_ROAD`) | `routing.unit.test.ts` (R14) | Geçti |
| R15 | Vinyet aynı geçerlilik kapsamında çifte sayılmaz | `routing.unit.test.ts` (R15) | Geçti |
| R16 | İki ayrı ücretli köprü geçişi doğru hesaplanır | `routing.unit.test.ts` (R16) | Geçti |
| R17 | Toll toplamı ve alt kalemler (`isParentSummary`) çifte sayılmaz | `routing.unit.test.ts` (R17) | Geçti |
| R18 | Farklı para birimleri doğru normalize edilir (`TRY -> EUR`) | `routing.unit.test.ts` (R18) | Geçti |
| R19 | Dönüş yükü gidiş yakıt/maliyetini değiştirmez | `routing.unit.test.ts` (R19) & `04-return-compare.png` (`€1.153,82`) | Geçti |
| R20 | Dönüş senaryoları aynı nihai noktada karşılaştırılır | `routing.unit.test.ts` (R20) | Geçti |
| R21 | Araç/dorse/tonaj değişimi route cache'ini geçersiz kılar | `routing.unit.test.ts` (R21) & `routing.integration.test.ts` | Geçti |
| R22 | Kalkış tarihi değişimi ilgili cache anahtarını geçersiz kılar | `routing.unit.test.ts` (R22) | Geçti |
| R23 | Eski ekonomik/rota snapshot yanlışlıkla taze sayılmaz (`MarketEstimate` 13 nokta + immutable `RouteSnapshot`) | `routing.integration.test.ts` & `matching.integration.test.ts` | Geçti |
| R24 | Timeout, 429 rate-limit, auth hatası ve circuit breaker güvenli yönetilir | `routing.unit.test.ts` (R24) & `scripts/benchmark-routing.cjs` (`1k`) | Geçti |
| R25 | Eşzamanlı aynı istek tek uçuş (singleflight) ile gereksiz çağrı oluşturmaz | `routing.unit.test.ts` (R25) | Geçti |
| R26 | Rota çağrı bütçesi (`routeBudget` & kota) aşılmaz | `routing.unit.test.ts` (R26) & `routing.integration.test.ts` | Geçti |
| R27 | Kısmi tarama (`partialScan` / `routeBudgetExhausted`) açıkça raporlanır | `routing.integration.test.ts` & `scripts/benchmark-routing.cjs` (`1k`) | Geçti |
| R28 | `VIEWER` finansal verileri doğrudan veya dolaylı (`LOWEST_ECONOMIC_COST` dahil) göremez | `routing.integration.test.ts` | Geçti |
| R29 | Tenant dışı rota/araç erişimi `404` ile engellenir | `routing.integration.test.ts` | Geçti |
| R30 | Haritadan rota seçimi `Transfer to CPIE` ile CPIE hesaplayıcıya aktarılır | `tests/e2e/routing.spec.ts` | Geçti |
| R31 | Demo/fixture ve gerçek sağlayıcı sonuçları açıkça ayrılır | `tests/e2e/routing.spec.ts` (`01-route-map-alternatives.png`) & `routing.unit.test.ts` | Geçti |
| R32 | TR/EN/DE yerelleştirme ve 390px mobil erişilebilirlik (Axe 0 ihlal) korunur | `tests/e2e/routing.spec.ts` | Geçti |
| R33 | Ara durak veya yük değişiminde bacaklar yeniden hesaplanır (`München -> Milano -> İstanbul`) | `routing.unit.test.ts` (R33) & `tests/e2e/routing.spec.ts` | Geçti |
| R34 | Eksik sürücü dinlenme verisi kesin teslimat uygunluğu üretmez | `routing.unit.test.ts` (R34) | Geçti |
| R35 | Eksik maliyetli rota (`RS` veya `CH` kısmi toll), tam kapsamlı ekonomik sıralamayı yanıltmaz | `routing.unit.test.ts` (R35) & `01/03*.png` | Geçti |

---

## 17. Performans Benchmark Sonuçları (`100` & `1.000` Kontrollü ve `DEFERRED_LOCAL_BENCHMARK`)

**Önemli Uyarı:** Tüm ölçümler **`FIXTURE` / kontrollü mock sağlayıcı** ve izole geçici PostgreSQL 17 (`5434`) şeması üzerinde yapılmıştır; hiçbir canlı ticari HERE/PTV performansını temsil etmez.

### Ölçülen Kontrollü Senaryolar (`node --env-file=.env scripts/benchmark-routing.cjs`, varsayılan `scaleMode: 1k_CONTROLLED`)

| Senaryo (`1.000` havuz, `routeBudget` kontrollü) | Sorgu (ms) | Elig. (ms) | Geo (ms) | Rota (ms) | Toll (ms) | CPIE (ms) | Rank (ms) | Toplam (ms) | Çağrı Sayısı | Cache Hit Ratio | Eval Ratio | Fail/Missing Ratio |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Cold Cache (`100` aday, budget `15`) | 11,59 | 9,43 | 0,96 | 1,28 | 2,79 | 5,86 | 0,04 | 48,36 | 6 | 0,956 | 1,000 | 0,000 |
| Warm Cache (`100` aday, budget `15`) | 8,80 | 10,35 | 0,00 | 0,00 | 1,35 | 3,13 | 0,01 | 26,75 | 0 | 1,000 | 1,000 | 0,000 |
| `1.000` Aday (budget `15`) | 64,70 | 112,46 | 0,25 | 0,18 | 1,69 | 2,88 | 0,01 | 187,13 | 6 | 0,956 | 1,000 | 0,000 |
| Kontrollü Mock Gecikme (`25 ms`, `100` aday, budget `10`) | 10,88 | 6,39 | 109,05 | 61,85 | 1,06 | 1,67 | 0,00 | 140,91 | 6 | 0,933 | 1,000 | 0,000 |
| Simüle Provider Timeout (budget `5`, `maxRetries=0`) | 8,57 | 6,95 | 136,07 | 0,00 | 0,00 | 0,00 | 0,00 | 106,81 | 4 | 0,000 | 0,000 | 1,000 (`UNAVAILABLE`) |
| Simüle `429` Rate Limit (`1` retry kurtarma, budget `5`) | 8,72 | 6,03 | 0,24 | 0,11 | 0,53 | 0,79 | 0,00 | 33,67 | 4 | 0,933 | 1,000 | 0,000 |

- **Kontrollü HTTP API (`1.000` havuz, `routeBudget: 10`, RSS `286,4 MB`, Heap `82,3 MB`):**
  - `POST /api/v1/routing/calculate` (Cold): `P50 = 46,28 ms`, `P95 = 146,96 ms`, `P99 = 146,96 ms`
  - `POST /api/v1/routing/calculate` (Warm): `P50 = 19,69 ms`, `P95 = 21,04 ms`, `P99 = 22,05 ms`
  - `POST /api/v1/matching/search` (`useTruckRouting=true`, `routeBudget=10`): `P50 = 1105,00 ms`, `P95 = 1180,88 ms`, `scanScope` -> `scannedListings: 400`, `routedCandidates: 152`, `routeCacheHits: 142`, `routeCacheMisses: 10`, `providerCalls: 10`, `routeBudgetExhausted: true`, `providerErrorCount: 0`.

### Ertelenen Büyük Ölçekli ve Stres Benchmark'ları (`DEFERRED_LOCAL_BENCHMARK`)

Kullanıcı kararı gereği bu sprintte ve bundan sonraki sprintlerde özel talimat verilmedikçe `10.000` ve `50.000` ilanlık benchmark'lar, uzun süreli stres testleri ve yüksek eşzamanlılık yük testleri **`DEFERRED_LOCAL_BENCHMARK`** statüsündedir (script ve veri üretim altyapısı korunmuştur; yerel bilgisayarda bağımsız olarak istenildiğinde aşağıdaki komutlarla çalıştırılabilir):

```powershell
# PowerShell 5.1 (yerel Docker freightos-database-test-1 port 5434 üzerinde)
$u = (Get-Content .env | Where-Object { $_ -match "^TEST_DATABASE_URL=" }) -replace "^TEST_DATABASE_URL=","";
$env:TEST_DATABASE_URL = $u -replace ":5433/",":5434/";
$env:NODE_OPTIONS = "--use-system-ca";

# 10k & 50k + eşzamanlı çoklu-tenant rota/toll/CPIE benchmark'ı:
$env:BENCHMARK_SCALE = "50k"; node --env-file=.env scripts/benchmark-routing.cjs

# Sprint 08.5 50k eşleştirme benchmark'ı:
node --env-file=.env scripts/benchmark-matching.cjs
```

---

## 18. API Çağrı Bütçesi, Önbellek ve Maliyet Kontrolü

- **Önbellek anahtarı (`buildRouteCacheKey`):** Normalize başlangıç/yükleme/teslimat adresleri + ara durak sırası & yük değişimleri + `vehicleProfileHash` + `payloadKg` (`isLoaded`) + kalkış saati dilimi + stratejiler + `avoidTolls`/`avoidFerry`/`avoidCountries` + sağlayıcı kimliği ve sürümü.
- **Eşzamanlı tekilleştirme:** `ProviderExecutor.coalesce` (in-memory singleflight) aynı anda gelen eş isteklerde yalnızca tek sağlayıcı çağrısı ve tek kota düşümü yapar (`R25`).
- **Sert bütçe ve kota koruması:** `QuotaTracker` + `RoutingProviderUsage` (PostgreSQL) günlük tenant limitini (`ROUTING_TENANT_DAILY_BUDGET`), `MatchingModule` ise arama başı rota çağrı bütçesini (`routeBudget` / `ROUTING_SEARCH_ROUTE_BUDGET`) zorunlu kılar; bütçe dolduğunda kontrolsüz ücretli çağrı veya sessiz düz çizgi fallback'i yapılmaz (`BUDGET_EXHAUSTED` / `routeBudgetExhausted: true`).

---

## 19. Bilinen Hatalar, Eksikler ve Dış Bağımlılıklar

1. **`BLOCKED_EXTERNAL_PROVIDER`:** Ticari `HERE_API_KEY`, `PTV_API_KEY` ve `CUSTOM_ROUTING_BASE_URL` kimlik bilgileri bulunmadığından canlı karayolu ağı ve canlı koridor duman testleri yürütülememiştir. Canlı anahtar temin edilip doğrulanana kadar ticari canlı navigasyon/toll production-ready değildir.
2. **Eksik kaynak belgesi (`kaynaklar/`):** Görev tanımında anılan `FreightOS_CPIE_Veritabani_ve_Algoritma_Raporu_v0_2.pdf` dosyası mevcut worktree'nin `kaynaklar/` dizininde yer almamaktadır (`FreightOS_Urun_Envanteri_v2_0.xlsx` ve mevcut kod tabanındaki Sprint 06–08.5 `packages/cpie` sözleşmeleri kullanılmıştır).
3. **`DEFERRED_LOCAL_BENCHMARK`:** `10.000` ve `50.000` ilanlık rota benchmark'ları ve yüksek eşzamanlılık/uzun stres testleri kullanıcı talimatı gereği yerel ortama ertelenmiştir (`scripts/benchmark-routing.cjs --scale=50k` üzerinden bağımsız çalıştırılabilir).
4. **Kısmi kısıt/ülke verileri:** `TR`, `RS` ve AB dışı koridorlarda canlı tarife/kısıt doğrulaması lisans ve sağlayıcı kapsamına bağlı olarak `EXTERNAL_VERIFICATION_REQUIRED` kalır.

---

## 20. Sprint 09.5'e Devredilen İşler

- Tarihsel trafik modelleri, haftanın günü/saat bazlı hız profilleri, canlı trafik olayları ve yol kapanmaları.
- Segment bazlı `weatherSampleAtIso` kancaları üzerinden tahmini varış anına göre hava durumu, rüzgâr yönü/şiddeti ve yol eğimi/rakım enerji modellemesi (kalkış anı havası değil segment varış anı havası prensibi korunarak).
- Sınır kapısı kuyruk süreleri, gümrük ve terminal bekleme modelleri.
- AB 561/2006 sürücü sürüş & dinlenme süreleri, takograf entegrasyonu ve takvimsel varış uygunluğu (`deliveryFeasibility` / `driverRestExcluded` alanları şemada hazır).
- Canlı GPS telemetri akışı, rota dışına çıkma (off-route) algılama, dinamik yeniden rotalama, geofence (PostGIS `GiST` indeks değerlendirmesiyle), yakıt istasyonu ve güvenli kamyon park alanı optimizasyonu.
