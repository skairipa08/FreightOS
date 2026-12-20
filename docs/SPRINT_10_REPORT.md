# FREIGHTOS · SPRINT 10 TESLİM RAPORU

## Digital Documents, CMR/e-CMR, Electronic Proof of Delivery & Operational Trust

---

## 1. Başlangıç ve Final Branch / Commit Bilgisi

- **Başlangıç dalı ve commit'i:** `sprint/09.5-time-env-dynamic-routing` · `9277166` (`92771660cdc9f001a31f54c19048285ed1f10726`)
- **Çalışma dalı:** `sprint/10-digital-documents-trust`
- **Çalışma alanı:** `C:/Users/Administrator/.gemini/antigravity/worktrees/FreightOS/truck_aware_routing_engine`
- **Ajan ve model:** Antigravity · Gemini 4 Neon (`High`)
- **Checkpoint ve final commit zinciri:**
  1. `69b1dc4` — `feat(documents): Sprint 10 M1 routing closure fixes, contracts, domain package and Prisma schema` (R2.1–R2.5 düzeltmeleri, `@freightos/contracts` & `@freightos/documents`, Prisma şema & `202612140001_digital_documents_cmr_trust` migration)
  2. `854fcbe` — `feat(api): Sprint 10 M2 DocumentsModule, CMR/ePOD, extraction, reconciliation and disputes` (`DocumentsModule`, `StorageProvider`, `cmr-pdf.ts`, `extraction-provider.ts`, eşleştirme/sefer/finans bağlantıları ve backend unit/integration testleri)
  3. `d3a4cea` — `feat(web): Sprint 10 M3 documents, CMR/ePOD, OCR review, reconciliation, disputes and tracking UI` (Özel çalışma alanı ve demo çalışma alanı belge, CMR/ePOD, OCR inceleme, fatura mutabakatı, bekleme uyuşmazlığı ve `/track/[token]` arayüzleri)
  4. `bed5f4c` — `test(e2e): Sprint 10 M4 web/backend E2E, screenshots and E2E-discovered fixes` (`tests/e2e/documents.spec.ts`, `tests/backend/documents.spec.ts` ve 7 ekran görüntüsü)
  5. `4a164fc` — `fix(sprint-10): resolve Gate 2 security, idempotency, matching and UX/i18n findings` (Gate 2 güvenlik, idempotency, eşleştirme ve TR/EN/DE arayüz düzeltmeleri)
  6. `ace0de2` — `fix(sprint-10): stabilize Gate 1 E2E rate-limit, proxy keep-alive, and integration test isolation` (Gate 1 tam kabul paketi üzerinde doğrulanmış kod/test commit'i)
  7. Dokümantasyon kapanış commit'i — bu raporu ve kalıcı proje/devir belgelerinin güncellemesini içerir (`git rev-parse HEAD` üzerinden doğrulanabilir).

---

## 2. Sprint 09.5 Hedefli Kapanış Denetimi (R2.1 – R2.7)

| ID | Denetim Konusu | Bulgu ve Uygulanan Düzeltme | Dosyalar |
|---|---|---|---|
| **R2.1** | EU 561 Art. 8(4) azaltılmış günlük dinlenme sıfırlaması & AETR ayrımı | `reducedDailyRestsUsedSinceWeeklyRest` sayacının takvim haftasında değil yalnızca haftalık dinlenme (`WEEKLY_REST_45H` / `WEEKLY_REST_24H`) ile sıfırlandığı ve AETR ile EU 2020/1054 kabin yasağı uyarı ayrımının korunduğu doğrulandı; açık birim test iddiaları eklendi. | `packages/routing/src/driver-hours.ts`, `apps/api/test/routing.time-env.unit.test.ts` |
| **R2.2** | Sürücü geçmişi & haftalık dinlenme telafisi (`COMPLIANT_VERIFIED` koruması) | `driverInitialStateInputSchema` ve `simulateDriverHours` içine `regimeSelected`, `multiManningKnown`, `fortnightlyDrivingKnown`, `weeklyRestCompensationKnown` ve `weeklyRestCompensationOwedMinutes` eklendi. Bunlardan herhangi biri eksik veya doğrulanmamışsa `{ historyKnown: true }` verilse dahi `COMPLIANT_VERIFIED` reddedilip `UNVERIFIED_MISSING_DRIVER_HISTORY` + spesifik eksik uyarı kodları döndürülür; borçlu telafi süresi (`weeklyRestCompensationOwedMinutes`) bir sonraki `WEEKLY_REST_45H` dinlenmesine eklenir. | `packages/contracts/src/routing.ts`, `packages/routing/src/driver-hours.ts`, `apps/api/test/routing.time-env.unit.test.ts` |
| **R2.3** | Çevresel yakıt katsayıları & CPIE sıralama izolasyonu | `environmentalFuelImpact` alanının `UNVERIFIED_ENGINEERING_ESTIMATE` / `LOW` güven etiketiyle yalnızca bilgi amaçlı üretildiği, CPIE `totalCost`, `profit`, `breakEven`, `targetRevenue`, `deduplicateAndTagAlternatives` ve `LOWEST_ECONOMIC_COST` seçimini değiştirmediği doğrulandı ve test edildi. | `packages/routing/src/environment-fuel.ts`, `packages/routing/src/cpie-bridge.ts`, `apps/api/test/routing.time-env.unit.test.ts` |
| **R2.4** | Sınırlı yeniden hesaplama döngüsü yakınsama çıkışı | `evaluateAlternativeDynamicTimeline` içinde `prevDriverScheduleKey`, `prevForecastBoundaryKey` ve `prevRestrictionBoundaryKey` takibi eklendi; zaman bağımlı kısıt/yasak sinyalleri kaydırılmış segment ETA'larına karşı yeniden değerlendirilir. `maxShiftMin < 10` olsa bile sürücü mola/dinlenme planı, kısıt/yasak penceresi, hava saati veya tahmin ufku (`horizonExceeded`) değiştiyse erken çıkış engellenir. | `packages/routing/src/engine.ts`, `apps/api/test/routing.time-env.unit.test.ts` |
| **R2.5** | Açık kalkış zamanı cache anahtarı & yerel tarife/yasak TTL sınırı | `buildRouteCacheKey` içine `isExplicitDeparture` eklendi: kullanıcı açık `departureAt` verdiğinde 15 dakikalık UTC kovası yerine dakika hassasiyeti (`YYYY-MM-DDTHH:MM` UTC + yerel `HH:MM` + tarife/yasak pencere anahtarı) kodlanır; 15 dakikalık kova yalnızca kalkış saati verilmediğinde kullanılır. `engine.ts` ve `apps/api/src/routing.ts` içinde `computeEffectiveCacheTtlSeconds` bir sonraki UTC gece yarısı, yerel tarife/yasak penceresi (ör. `22:00`/`05:00`) ve `forecastValidUntilMs` sınırlarının en erkenine sıkıştırılır. | `packages/routing/src/policy.ts`, `packages/routing/src/engine.ts`, `apps/api/src/routing.ts`, `apps/api/test/routing.time-env.unit.test.ts` |
| **R2.6** | Hava & trafik dış sağlayıcı hazırlık sınıfı | `OpenMeteoWeatherAdapter` ticari lisans geçitli (`WEATHER_OPEN_METEO_COMMERCIAL_CONFIRMED=true` + `WEATHER_OPEN_METEO_BASE_URL` olmadan `UNAVAILABLE`), `TrafficProvider` yalnızca `UnconfiguredTrafficProvider` / `FixtureTrafficProvider` ve tüm toll matrisi `liveVerified: false` olarak doğrulandı; canlı sağlayıcılar `BLOCKED_EXTERNAL_PROVIDER` statüsünde tutuldu. | `packages/routing/src/weather.ts`, `packages/routing/src/traffic.ts`, `packages/routing/src/capabilities.ts` |
| **R2.7** | `kaynaklar/` eksik kaynak doğrulaması | `FreightOS_CPIE_Veritabani_ve_Algoritma_Raporu_v0_2.pdf` dosyasının `kaynaklar/` dizininde bulunmadığı doğrulandı ve kapsam uydurulmadan eksik kaynak olarak kayda geçirildi. | `kaynaklar/` |

---

## 3. Eklenen Belge, İmza, ePOD, Gereksinim, Çıkarım, Mutabakat ve Uyuşmazlık Altyapısı

- **`@freightos/contracts` (`packages/contracts/src/documents.ts`):** Belge üst verisi, sürüm, bağlantı, paylaşım, indirme token'ı, CMR/e-CMR alanları (Art. 6), elektronik imza, ePOD, gereksinim kuralları ve değerlendirmesi, OCR/çıkarım işi ve alan onayı, fatura mutabakatı / çoklu sefer dağıtımı (`InvoiceTripAllocation`), bekleme uyuşmazlığı olayları, müşteri takip bağlantısı ve KVKK/GDPR saklama politikası Zod şemaları ve TypeScript tipleri eklendi.
- **`@freightos/documents` (`packages/documents/src/`):** Tarayıcı ve Node güvenli saf deterministik domain paketi (`decimal.js` ve `@freightos/contracts` bağımlılıklarıyla):
  - `unece-ecmr.ts`: UNECE e-CMR Protokolü taraf ülke anlık görüntüsü (`UNTC_XI_B_11_b`, `2026-12-11`), CMR Art. 6(1) zorunlu 11 alan ve Art. 6(2) koşullu alan doğrulaması, Art. 3 imza güvenilirlik sınıflandırması, Art. 5 usul mutabakatı ve katı `evaluateEcmrLegalStatus` hesaplaması (taslak, yurt içi, taraf olmayan ülke, Art. 5 eksikliği veya niteliksiz imza hiçbir zaman `LEGALLY_VALID_ECMR` olarak işaretlenmez).
  - `cmr-lifecycle.ts`: `DRAFT -> ISSUED -> PARTIALLY_SIGNED -> SIGNED -> AMENDED -> CANCELLED` durum makinesi ve önceki imzaları yeni revizyona taşımayan revizyon kuralı.
  - `epod-rules.ts`: Teslimat durumu (`EpodDeliveryStatus`) ile doğrulama durumunun (`EpodVerificationStatus`) ayrımı, kısmi/hasarlı/reddedilen miktar değişmezleri ve açık onay (`geoConsentGiven === true`) olmadan GPS koordinatı kaydetmeme koruması.
  - `requirements-engine.ts`: `COMPANY`, `VEHICLE`, `TRAILER`, `DRIVER`, `FREIGHT` ve `ROUTE_COUNTRY` kapsamlarında hem `todayUtc` hem de `plannedTransportDate` tarihlerine göre `MISSING | UPLOADED | PENDING_REVIEW | VERIFIED | REJECTED | EXPIRED | EXPIRING_SOON | NOT_APPLICABLE | VERIFICATION_UNAVAILABLE` durumu ile `MANUAL_INTERNAL_REVIEW` vs `OFFICIAL_AUTHORITY_VERIFIED` düzeyini hesaplar.
  - `reconciliation-rules.ts`: `netAmount + taxAmount = grossAmount`, çoklu sefer dağıtım toplamı `<= fatura tutarı`, `NET`/`GROSS` vergi tabanı, normalize edilmiş düzenleyen/fatura no/para birimi ve `contentHash` çift kayıt denetimi ile deterministik `externalRef` üretimi (`INV:<sha256_24>:<tripId>:<category>`).
  - `wait-dispute-rules.ts`: `decimal.js` ile ücretsiz bekleme süresi düşümlü faturalanabilir dakika ve tutar hesabı, zaman aralığı çakışma kontrolü ve bağlayıcı olmayan kanıt dosyası uyarısı (`EVIDENCE_DOSSIER_NOT_BINDING_LEGAL_DECISION`).
  - `magic-bytes.ts` & `pdf-text-parser.ts`: İstemci `Content-Type` beyanına güvenmeden `%PDF-`, PNG, JPEG, WEBP ve UTF-8 metin sihirli bayt doğrulaması; `FlateDecode` içerik akışları ve `/ToUnicode` CMap (`beginbfchar`/`beginbfrange`) destekli saf JS PDF metin ayrıştırıcısı.
- **`DocumentsModule` (`apps/api/src/`):**
  - `storage-provider.ts`: `StorageProvider` soyutlaması; `apps/web/public` dışında rastgele UUID nesne anahtarları (`org/<orgId>/<yyyy-mm>/<uuid>.<ext>`) ve yol kaçışı (path traversal) engeliyle çalışan `LocalPrivateStorageProvider`, kimlik/kova tanımlanana kadar `BLOCKED_EXTERNAL_PROVIDER` dönen `S3CompatibleStorageProvider` ve gerçek tarayıcı olmadan asla `CLEAN` döndürmeyen `UnconfiguredMalwareScanner` (`SCAN_UNAVAILABLE`, `quarantined = true`).
  - `cmr-pdf.ts`: `pdfkit` (`0.21.0`, MIT) ve gömülü `apps/api/assets/fonts/Geist-Regular.ttf` (OFL-1.1) kullanarak işletim sistemi font yollarına dayanmadan TR (`şğıöüçŞĞİÖÜÇ`), EN ve DE (`äöüßÄÖÜ`, `€`) Unicode CMR PDF üretimi, `DRAFT`/`CANCELLED` filigranları, 18 kutulu düzen ve `VIEWER` rolü için ticari tutar redaksiyonu.
  - `extraction-provider.ts`: Önce `PdfTextExtractionAdapter` (`zlib.inflateSync` + `/ToUnicode` CMap ile metin PDF'lerini rasterize etmeden okur) ve düz metin ayrıştırıcısını dener; taranmış PDF/görsellerde `LocalOcrAdapter` sistemde `tesseract` ikilisi yoksa `BLOCKED_ENGINE_UNAVAILABLE` (`OCR_ENGINE_UNAVAILABLE`) döndürür ve sahte güven yüzdesi (`engineConfidence: null`) uydurmaz. `FixtureExtractionAdapter` yalnızca `NODE_ENV !== 'production'` ve açık `OCR_ALLOW_FIXTURE=true` + `preferFixture` isteğinde çalışır (`apps/api/src/config.ts` üretimde fail-closed engeller).
  - **Eşleştirme ve sefer uyumluluk entegrasyonu (`matching-candidates.ts`, `packages/matching/src/eligibility.ts`, `trip-rules.ts`):** Aktif `ADR_CERTIFICATE` ve `DRIVER_LICENSE` belgeleri eşleştirme adaylarına yansıtılır (`EXPIRED`/`REJECTED` ADR belgesi `HARD_FAIL`, eksik/doğrulanmamış ADR `CONDITIONAL`). `trip-rules.ts` içinde eksik belgeler mevcut test geriye dönük uyumluluğu için bloke etmeyen `TripWarning` üretirken, `plannedDelivery` tarihinde süresi dolmuş veya `REJECTED` yüklü `DRIVER_LICENSE`/`ADR_CERTIFICATE` atamayı `409 LICENSE_EXPIRED` / `409 DOCUMENT_EXPIRED_OR_REJECTED` ile engeller.

---

## 4. Veritabanı ve API Uç Noktaları

### 4.1 Veritabanı Şeması (`202612140001_digital_documents_cmr_trust`)
- **19 yeni tablo:** `Document`, `DocumentVersion`, `DocumentLink`, `DocumentShare`, `DocumentDownloadToken`, `CmrDocument`, `CmrRevision`, `ElectronicSignatureRecord`, `EpodRecord`, `EpodPhoto`, `DocumentRequirementRule`, `DocumentExtractionJob`, `DocumentExtractionField`, `DocumentInvoice`, `InvoiceTripAllocation`, `WaitDisputeCase`, `WaitDisputeEvent`, `CustomerTrackingLink`, `DocumentRetentionPolicy`, ayrıca idempotency için `DocumentIdempotencyKey` (şema ve migration'da toplam 19 domain + 1 idempotency = 20 yeni `CREATE TABLE` bloğu; `FinanceEntry` üzerine bileşik `@@unique([organizationId, id])` eklendi).
- **18 yeni enum + `AuditAction` genişletmeleri:** Belge kategorisi, yaşam döngüsü, doğrulama düzeyi/kaynağı, zararlı tarama durumu, CMR yaşam döngüsü/hukuki geçerliliği, imza yöntemi/taraf rolü, ePOD durumları, gereksinim uyumluluğu, çıkarım durumu, fatura/ödeme ve bekleme uyuşmazlığı enum'ları ile 27 yeni `AuditAction` değeri eklendi.
- **Kısıtlar, kısmi benzersiz indeksler ve başlangıç tohumları:**
  - `EpodRecord_active_stop_key`: `(organizationId, tripId, stopSequence) WHERE isCurrent = true` kısmi benzersiz indeksi.
  - `DocumentInvoice_active_issuer_num_key` ve `DocumentInvoice_active_content_hash_key`: `WHERE status NOT IN ('VOIDED', 'CANCELLED')` kısmi benzersiz indeksleri (iptal sonrası yeniden yüklemeye izin verirken aktif mükerrer faturayı veritabanında engeller) + `CHECK (netAmount + taxAmount = grossAmount AND paidAmount >= 0 AND paidAmount <= grossAmount)`.
  - 10 sistem seviyesi başlangıç `DocumentRequirementRule` (`organizationId = NULL`) kaydı eklendi (TR/AB taşıma yetki belgesi, araç/treyler ruhsat-muayene-sigorta, sürücü ehliyeti/SRC-CPC/ADR ve uluslararası CMR).

### 4.2 API Uç Noktaları (`apps/api/src/documents-controller.ts`)
Tüm uç noktalar CORS ve JSON ayrıştırıcı sınırlarıyla uyumlu `GET` / `POST` / `PATCH` yöntemlerini kullanır:
- **Belgeler & Saklama (`/api/v1/documents/*`):** `GET /`, `POST /`, `GET /:id`, `POST /:id/versions`, `POST /:id/versions/:versionId/upload` (yalnızca bu uç noktada `express.raw` `10mb` sınırı; diğer tüm JSON uç noktaları `16kb`), `POST /:id/versions/:versionId/quarantine-release`, `POST /:id/verify`, `POST /:id/links`, `POST /:id/shares`, `POST /:id/shares/:shareId/revoke`, `POST /:id/download-token`, `GET /download/:token`, `POST /:id/anonymize`, `GET/POST /retention-policies`, `POST /:id/extract`, `GET /:id/extractions`, `POST /extractions/:jobId/approve`.
- **CMR / e-CMR (`/api/v1/cmr/*`):** `GET /`, `POST /`, `POST /from-trip/:tripId`, `GET /:id`, `POST /:id/issue`, `PATCH /:id` & `POST /:id/amend`, `POST /:id/cancel`, `POST /:id/sign`, `GET /:id/pdf`.
- **ePOD (`/api/v1/trips/:tripId/epod/*`):** `GET /`, `POST /`, `PATCH /:epodId/verify` & `POST /:epodId/verify`.
- **Gereksinimler (`/api/v1/document-requirements/*`):** `GET /rules`, `POST /rules`, `POST /evaluate`.
- **Fatura Mutabakatı (`/api/v1/finance/invoices/*`):** `GET /`, `GET /trips/:tripId/comparison`, `POST /` & `POST /reconcile`, `POST /:id/reconcile`, `POST /:id/payments`, `POST /:id/void`.
- **Bekleme Uyuşmazlıkları (`/api/v1/wait-disputes/*`):** `GET /`, `POST /`, `GET /:id`, `POST /:id/events`, `PATCH /:id/status`, `POST /:id/post-fee`.
- **Müşteri Takip Bağlantısı (`/api/v1/tracking*`):** `GET /tracking-links`, `POST /tracking`, `POST /tracking/:id/revoke`, `GET /tracking/:token` (genel token doğrulamalı redakte görünüm).

---

## 5. CPIE ve Operasyon Entegrasyonu

- **Tahmin vs Gerçekleşen Çift Sayım Koruması:** `DocumentInvoice` ve `InvoiceTripAllocation` kayıtları hiçbir zaman otomatik olarak tahmini maliyetin (`FinancialEstimate`) üzerine eklenmez; `GET /api/v1/finance/invoices/trips/:tripId/comparison` tahmini satırlarla defter (`FinanceEntry`) gerçekleşenlerini ayrı sütunlarda karşılaştırır.
- **Yakıt Fişi Hacmi vs Sefer Tüketimi:** Yakıt fişinden okunan/onaylanan `fuelLitres` yalnızca mali gider mutabakatına (`FUEL` kategorisi, `unitPrice` & tutar) bağlanır; hiçbir şekilde otomatik sefer yakıt tüketimi (`consumption`) ölçümü olarak değerlendirilmez.
- **`COMPLETED` Sefer Defter Koruması & Çoklu Sefer Dağıtımı:** `InvoiceTripAllocation` taslak (`postedToLedger: false`) olarak hazırlanabilir ancak `FinanceEntry` defterine işleme (`postedToLedger: true`) yalnızca `trip.status === 'COMPLETED'` ise kabul edilir (`409 TRIP_INCOMPLETE`). Dağıtımlar `net`, `tax` ve `gross` toplamlarının fatura sınırlarını aşmasını engeller ve `FinanceEntry.details` şemasıyla (`z.strictObject`) tam uyumlu deterministik `externalRef` üretir.
- **Kısmi Ödeme ve İptal (Void):** `POST /api/v1/finance/invoices/:id/payments` `paidAmount <= grossAmount` sınırını ve isteğe bağlı ödeme kanıt belgesini (`paymentProofDocumentId`) doğrular; `POST /api/v1/finance/invoices/:id/void` faturayı `VOIDED` durumuna alıp bağlı `FinanceEntry` kayıtlarını atomik olarak tersler (`reverseLedgerEntryInTx`), böylece düzeltilmiş fatura mükerrerlik kilidine takılmadan yeniden işlenebilir.
- **Bekleme Uyuşmazlığı & ePOD Ayrımı:** `WaitDisputeEvent` Sprint 09.5 `waitKind` (`BORDER_CROSSING`, `CUSTOMS`, `LOADING`, `UNLOADING`, `PORT`, `FERRY`, `TERMINAL`, `OPERATIONAL_WAIT`) ve `countsAsLegalRest: false` semantiğini paylaşır; aynı vaka üzerinde çakışan `[occurredAtUtc, endAtUtc)` zaman aralıklarını (`409 OVERLAPPING_WAIT_INTERVAL`) ve defterde aynı kaleme bağlı mükerrer bekleme ücreti kaydını engeller. ePOD kaydı `Trip.status` alanını otomatik olarak `COMPLETED` durumuna geçirmez.

---

## 6. Belge Güvenliği, RBAC, İzolasyon ve KVKK/GDPR

- **2 Aşamalı Yükleme, Sihirli Baytlar ve Karantina:** Yükleme akışı önce `PENDING_UPLOAD` metadata kaydı açar, ardından ikili dosya gövdesini `10 MB` sınırıyla alır; sihirli bayt doğrulaması, boş olmayan içerik ve `SHA-256` özetini hesaplar; istemci dosya adını dosya sistemine asla geçirmez ve DB işlemi başarısız olursa `StorageProvider.delete(storageKey)` ile yetim dosyayı hemen temizler. Tarayıcı yokluğunda dosyalar `quarantined = true` (`SCAN_UNAVAILABLE`) kalır ve indirme/paylaşıma kapatılır (`403 QUARANTINE_BLOCKED`); yalnızca `OWNER` veya `ADMIN` rolünün denetimli (`AuditAction.DOCUMENT_QUARANTINE_RELEASED`) serbest bırakma işlemiyle (`POST .../quarantine-release`) indirilebilir (`INFECTED` hiçbir zaman serbest bırakılmaz).
- **Süreli İmzalı İndirme Token'ları ve Anında İptal:** İndirme işlemi 5 dakika geçerli, `SHA-256` özeti DB'de saklanan tekil token'lar üzerinden çalışır; indirme anında token süresi, paylaşım iptal durumu (`DocumentShare.revokedAt`), kullanıcının güncel şirket üyeliği ve `VIEWER` kısıtı, belge durumu (`CANCELLED`/`ANONYMIZED`), karantina durumu ve dosya baytlarının `SHA-256` bütünlüğü yeniden doğrulanır (`Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, `Cache-Control: no-store`). Paylaşım veya müşteri takip bağlantısı iptal edildiğinde erişim anında kesilir.
- **RBAC ve `VIEWER` Redaksiyonu (`apps/api/src/authorization.ts`):** `documents-verify`, `documents-quarantine-release`, `documents-anonymize` ve `documents-share` izinleri eklendi. `DISPATCHER` karantina çözemez, belge anonimleştiremez, resmi uyumluluk doğrulayamaz ve fatura mutabakatını deftere yazamaz. `VIEWER` rolü finansal kategorilere (`INVOICE`, `FUEL_RECEIPT`, `TOLL_RECEIPT`, `TRANSPORT_CONTRACT`), `FINANCE_ENTRY`/`INVOICE` bağlantılı belgelere, finansal OCR çıkarımlarına ve fatura uç noktalarına `403` ile engellenir; CMR PDF/detay ve bekleme uyuşmazlığında tüm parasal tutarlar `null` / `'[REDACTED]'` olarak gizlenir.
- **Genel Takip Redaksiyonu & KVKK/GDPR Anonimleştirme:** `GET /api/v1/tracking/:token` varsayılan olarak sürücü kimliğini, sürücü ehliyet/ADR belgelerini ve finansal tutarları gizler. `DocumentRetentionPolicy` yasal saklama kilidini (`retentionUntil`) kişisel veri anonimleştirme süresinden (`anonymizePersonalDataAfterDays`) ayırır; `POST /api/v1/documents/:id/anonymize` (`OWNER`/`ADMIN`) değişmez `contentHash` (`SHA-256`) ve `AuditLog` UUID izlerini koruyarak dosya adı, OCR ham metni/alanları, CMR imza adları, IP özeti, ePOD alıcı adı/konumu ve kimlik ikililerini temizler.

---

## 7. Gerçek vs Fixture Doğrulama ve Engelli Dış Servisler

- **Gerçek bileşenler (üretim odaklı yerel/DB doğrulaması):** PostgreSQL 17 + Prisma 6 kalıcılığı (19+1 tablo, kısıtlar ve kısmi indeksler), RBAC ve çoklu kiracı izolasyonu, sihirli bayt ve `SHA-256` doğrulamalı özel disk depolama (`LocalPrivateStorageProvider`), `pdfkit` + `Geist-Regular.ttf` Unicode PDF üretimi, `PdfTextExtractionAdapter` (`zlib` + `/ToUnicode` CMap) metin PDF çıkarımı ve Playwright web/gerçek API tarayıcı akışları gerçek bileşenlerle doğrulandı.
- **Fixture ile sınırlandırılanlar:** Demo çalışma alanı (`/app`) ve geliştirme/test amaçlı açık `preferFixture: true` OCR çıkarım senaryoları (`OCR_ALLOW_FIXTURE=true`, üretimde fail-closed engelli) ile Sprint 09/09.5 rota/hava/trafik fixture'ları.
- **`BLOCKED_EXTERNAL_PROVIDER` / Engelli Dış Servisler:**
  1. **Nesne Depolama (`S3CompatibleStorageProvider`):** S3 kimlik bilgileri ve kova yapılandırması olmadığı için `BLOCKED_EXTERNAL_PROVIDER`.
  2. **Zararlı Yazılım Tarayıcısı (`UnconfiguredMalwareScanner`):** Canlı AV motoru (`ClamAV` vb.) tanımlı olmadığı için tüm yüklemeler `SCAN_UNAVAILABLE` olarak karantinada başlar.
  3. **Görüntü OCR (`LocalOcrAdapter`):** Konak sistemde `tesseract` ikilisi ve harici ücretli OCR API'si olmadığı için taranmış PDF/görsellerde `BLOCKED_ENGINE_UNAVAILABLE` (`OCR_ENGINE_UNAVAILABLE`) döner.
  4. **Nitelikli Elektronik İmza (QES TSP) & eFTI & Resmî Otorite Doğrulaması:** eIDAS/5070 nitelikli TSP, AB eFTI geçitleri ve devlet/sigorta/ehliyet canlı API doğrulamaları yapılandırılmamıştır; bu nedenle e-CMR hukuki geçerliliği ve otorite doğrulama düzeyi asla sahte `LEGALLY_VALID_ECMR` veya `OFFICIAL_AUTHORITY_VERIFIED` olarak işaretlenmez.
  5. **Rota / Trafik / Hava (`HERE`, `PTV_LOGISTICS`, `CUSTOM`, `Open-Meteo`):** Sprint 09/09.5 `BLOCKED_EXTERNAL_PROVIDER` durumu devam etmektedir.

---

## 8. Gate 1 Final Doğrulama ve Test Sonuçları (Commit `ace0de2` Üzerinde)

Test veritabanı: Docker `freightos-database-test-1` (`PostgreSQL 17.5`, `127.0.0.1:5434/freightos_test`, temiz `tmpfs` durumu).

| # | Komut | Durum | Kapsam ve Sonuçlar | Notlar |
|---|---|---|---|---|
| 1 | `pnpm build` | **GEÇTİ** | **7/7** Turborepo görevi (8 paket: `@freightos/contracts`, `@freightos/cpie`, `@freightos/design-tokens`, `@freightos/documents`, `@freightos/matching`, `@freightos/routing`, `api`, `web`) | `10.84s`; Prisma Client v6.19.3 üretildi |
| 2 | `pnpm typecheck` | **GEÇTİ** | **12/12** Turborepo görevi | `8.00s`; katı TypeScript 0 hata |
| 3 | `pnpm lint` | **GEÇTİ** | **2/2** görev (`api`, `web`), **0 hata** | `4.12s`; 2 mevcut TanStack Table `react-hooks/incompatible-library` uyarısı (`operations-ui.tsx`, `private-freight-table.tsx`) |
| 4 | `pnpm test` | **GEÇTİ** | **74/74** birim testi geçti (7 dosya, 0 başarısız, 0 atlanan) | `2.43s`; R2.1–R2.5 (`routing.time-env.unit.test.js` 14) ve `documents.unit.test.js` (7) dâhil |
| 5 | `pnpm test:migration` | **GEÇTİ** | **14/14** Prisma migration uygulandı (Sprint 03→10 artımlı yükseltme + temiz kurulum) | `14.28s`; `202612140001_digital_documents_cmr_trust` kural tohumları ve kısmi indeksler doğrulandı |
| 6 | `pnpm test:integration` | **GEÇTİ** | **41/41** PostgreSQL entegrasyon testi geçti (9 dosya, 0 başarısız) | `31.77s`; `documents.integration.test.js` (`10/10`) dâhil |
| 7 | `pnpm test:e2e` | **GEÇTİ** | **19/19** Playwright Web/Demo E2E testi geçti (0 başarısız) | `68.50s`; `documents.spec.ts` (`1/1`, `3.6s`), TR/EN/DE, WCAG21AA Axe 0 ihlal, 390px mobil düzen |
| 8 | `pnpm test:e2e:backend` | **GEÇTİ** | **7/7** Playwright Gerçek API + PostgreSQL E2E testi geçti (0 başarısız) | `53.96s`; `documents.spec.ts` (`6.6s`) dâhil |

- **Performans benchmark'ları:** Kalıcı `DEFERRED_LOCAL_BENCHMARK` politikası gereği `benchmark-routing.cjs` ve `benchmark-matching.cjs` çalıştırılmadı.

---

## 9. Uygulama Ekran Görüntüleri

Playwright E2E akışı sırasında üretilen ve `docs/screenshots/sprint-10/` altında saklanan 7 iş akışı ekran görüntüsü:

- [01 · Belge Arşivi ve Güvenlik/Karantina Durumları](file:///C:/Users/Administrator/.gemini/antigravity/worktrees/FreightOS/truck_aware_routing_engine/docs/screenshots/sprint-10/01-documents-archive.png)
- [02 · Dijital CMR / e-CMR Düzenleme, İmza ve PDF Dışa Aktarım](file:///C:/Users/Administrator/.gemini/antigravity/worktrees/FreightOS/truck_aware_routing_engine/docs/screenshots/sprint-10/02-cmr-workspace.png)
- [03 · Mobil 390px ePOD Teslimat Kaydı ve Fotoğraflar](file:///C:/Users/Administrator/.gemini/antigravity/worktrees/FreightOS/truck_aware_routing_engine/docs/screenshots/sprint-10/03-epod-mobile-390.png)
- [04 · OCR / PDF Metin Çıkarım ve İnsan Onayı Kuyruğu](file:///C:/Users/Administrator/.gemini/antigravity/worktrees/FreightOS/truck_aware_routing_engine/docs/screenshots/sprint-10/04-ocr-review.png)
- [05 · Fatura Mutabakatı ve Bekleme Uyuşmazlık Zaman Çizelgesi](file:///C:/Users/Administrator/.gemini/antigravity/worktrees/FreightOS/truck_aware_routing_engine/docs/screenshots/sprint-10/05-reconciliation-disputes.png)
- [06 · Eksik / Süresi Yaklaşan Belge Uyarıları ve Uyumluluk Matrisi](file:///C:/Users/Administrator/.gemini/antigravity/worktrees/FreightOS/truck_aware_routing_engine/docs/screenshots/sprint-10/06-compliance-alerts.png)
- [07 · Müşteri Takip Bağlantısı (Redakte Görünüm)](file:///C:/Users/Administrator/.gemini/antigravity/worktrees/FreightOS/truck_aware_routing_engine/docs/screenshots/sprint-10/07-customer-tracking-redacted.png)

---

## 10. Hukuki / Üretim Engelleri, Kapsam Dışı İşler ve Sprint 10.5 Devir Notu

- **Üretim kullanımı engelleri:**
  1. Canlı S3 uyumlu özel nesne depolama kimlik bilgileri (`S3_STORAGE_*`).
  2. Gerçek zararlı yazılım tarayıcı entegrasyonu (`ClamAV` veya eşdeğer kurumsal AV tarayıcısı).
  3. Taranmış belge/görseller için `tesseract` veya yetkili harici OCR motoru.
  4. e-CMR yasal geçerliliği için nitelikli elektronik imza güven hizmeti sağlayıcısı (QES TSP / eIDAS / 5070) ve eFTI geçidi.
  5. Canlı HERE/PTV/Open-Meteo rota, trafik ve hava durumu ticari anahtarları/onayları.
- **Kasıtlı ertelenen / kapsam dışı işler:** Otomatik hukuki hakemlik/bağlayıcı uyuşmazlık kararı, emanet/ödeme transferi (`escrow`), karşılıklı derecelendirme (#86–92), canlı GPS/takograf telemetrisi, `10k/50k` stres benchmark'ları (`DEFERRED_LOCAL_BENCHMARK`) ve Signature Design görsel sistem dönüşümü (Sprint 10.5).
- **Sonraki sprint (Sprint 10.5) devir notu:** Sprint 10 tüm hedefleriyle `sprint/10-digital-documents-trust` dalında tamamlanmıştır. **Kullanıcı açıkça talimat vermedikçe Sprint 10.5'e (Signature Design) başlanmamalı**, `main` dalına incelemesiz birleştirme yapılmamalı ve harici ücretli servis aboneliği başlatılmamalıdır.
