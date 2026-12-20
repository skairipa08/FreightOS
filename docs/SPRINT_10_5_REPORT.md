# FREIGHTOS · SPRINT 10.5 TESLİM RAPORU

## Signature Design System, Product Identity & User Experience Consolidation

---

## 1. Başlangıç ve Final Branch / Commit Bilgisi

- **Sprint 10 doğrulanan başlangıç ucu:** `sprint/10-digital-documents-trust` · kapanış dokümantasyon commit'i `3309cd5` (`docs(sprint-10): add Sprint 10 report and update handoff and governance docs`), son test edilmiş kod commit'i `ace0de2` (`fix(sprint-10): stabilize Gate 1 E2E rate-limit, proxy keep-alive, and integration test isolation`).
- **Çalışma dalı:** `sprint/10.5-signature-design`
- **Çalışma alanı:** `C:/Users/Administrator/.gemini/antigravity/worktrees/FreightOS/freightos_sprint_ten_config`
- **Ana ajan ve model:** Antigravity · Gemini 4 Neon (`High`) — tek ajan akışı, Carbon/harici model veya paralel ajan kullanılmadı.
- **Checkpoint ve final commit zinciri:**
  1. `aab44ce` — `fix(sprint-10.5): close Sprint 10 security, PDF limits, e-CMR/eFTI, anonymization and compliance findings`
  2. `4fe43c2` — `feat(design): consolidate FreightOS Signature Design System, tokens, shared UI, P0/P1 ergonomics and 7 visual proofs`
  3. `3e30dbe` — `fix(sprint-10.5): preserve trips/check contract, tighten light-theme nav contrast and 768px DE header layout`
  4. Dokümantasyon kapanış commit'i — bu raporu, `DESIGN.md`, `docs/ROADMAP.md`, `docs/FEATURE_STATUS.md` ve `AGENT_HANDOFF.md` güncellemelerini içerir (`git rev-parse HEAD`).

---

## 2. Sprint 10 Hedefli Kapanış Denetimi (7 Madde)

Ayrı bir hardening sprinti açılmadan yalnızca doğrulanan bulgular düzeltildi ve birim/entegrasyon testleriyle kilitlendi:

| # | Denetim Konusu | Doğrulanan Bulgu ve Uygulanan Düzeltme | Dosyalar |
|---|---|---|---|
| **1** | Üretimde `SCAN_UNAVAILABLE` / taranmamış belge serbest bırakma engeli | `releaseQuarantine` daha önce yalnızca `INFECTED` durumunu engelliyor, üretimde `SCAN_UNAVAILABLE`/`QUARANTINED` dosyaların serbest bırakılıp paylaşılmasına izin veriyordu. `config.ts` içine fail-closed `DOCUMENTS_ALLOW_UNSCANNED_RELEASE` koruması (üretimde `true` başlangıçta reddedilir) eklendi; üretimde `releaseQuarantine`, `createShare`, `issueDownloadToken` ve `downloadByToken` uç noktaları `scanStatus !== 'CLEAN'` olan dosyaları `403` ile engeller. Demo/test istisnası yalnızca üretim dışı ortama izole edildi. | `apps/api/src/config.ts`, `apps/api/src/documents.ts` |
| **2** | PDF metin ayrıştırıcısı & `FlateDecode` kaynak/DoS korumaları | `zlib.inflateSync` çağrısında `maxOutputLength` ve ayrıştırıcıda toplam açılmış veri, akış, nesne, sayfa, CMap ve işlem süresi korumaları yoktu. `packages/documents/src/pdf-text-parser.ts` içine `DEFAULT_PDF_PARSER_LIMITS` (`10 MB` giriş, akış başına `2 MB`, kümülatif `8 MB`, maks. `256` akış, `4096` nesne, `100` sayfa, `32768` CMap girdisi, `512 KB` metin, `1500 ms` zaman bütçesi) ve `PdfParserLimitError` eklendi; `extraction-provider.ts` `inflateSync(compressed, { maxOutputLength })` kullanır ve sınır aşımını çökmeden `status: 'FAILED'` olarak döner. | `packages/documents/src/pdf-text-parser.ts`, `apps/api/src/extraction-provider.ts` |
| **3** | Karantinadaki güvenilmeyen belgelerin OCR / ayrıştırma güvenliği | `DocumentReconciliationService.startExtraction` yalnızca `scanStatus === 'INFECTED'` kontrolü yapıp `version.quarantined === true` dosyaları depolamadan okuyup ayrıştırabiliyordu. Artık `version.quarantined || version.scanStatus === 'INFECTED'` (üretimde ayrıca `scanStatus !== 'CLEAN'`) dosyalar baytlar okunmadan önce `403 QUARANTINE_BLOCKED` + audit kaydı ile engellenir. | `apps/api/src/document-reconciliation.ts` |
| **4** | Zorunlu belge eksikliği vs demo/geriye dönük uyumluluk ayrımı | `requirements-engine.ts` ve `document-requirements.ts` en güncel sürümün karantina/virüs durumunu değerlendirmeye aldı (karantinadaki veya eksik zorunlu belge asla `COMPLIANT_VERIFIED` üretmez). `trip-rules.ts` ve `trips.ts` içine `enforceMandatoryDocuments` (üretimde ve `DOCUMENTS_STRICT_MANDATORY_TRIP_CHECK=true` iken zorunlu belge eksikliğinde `409 MANDATORY_DOCUMENT_MISSING`) eklendi; Sprint 05 geriye dönük uyumlu `POST /trips/check` sözleşmesi korundu. | `packages/documents/src/requirements-engine.ts`, `apps/api/src/document-requirements.ts`, `apps/api/src/trip-rules.ts`, `apps/api/src/trips.ts`, `apps/api/src/config.ts` |
| **5** | e-CMR Madde 3 & Madde 5 (QES, güvenilir e-kimlik doğrulama ve eFTI) | `unece-ecmr.ts`, `packages/contracts/src/documents.ts` ve `cmr-workspace.tsx` üzerinde Madde 3 kimlik doğrulama sınıfı (`QES_VERIFIED`, `RELIABLE_ELECTRONIC_AUTH_UNVERIFIED`, `INTERNAL_APPROVAL_ONLY`, `SIMPLE_VISUAL_ONLY`, `UNSIGNED`), Madde 5 usul mutabakat durumu ve AB eFTI (`EU 2020/1056`) sınıflandırması ayrıştırıldı. eFTI, tüm e-CMR belgeleri için koşulsuz zorunluluk değil AB otorite denetimi (B2G) kapsamı (`mandatoryForEcmrContractValidity: false`) olarak tanımlandı; harici hukuki doğrulama yokken güvenli statü korundu. | `packages/contracts/src/documents.ts`, `packages/documents/src/unece-ecmr.ts`, `apps/web/src/features/private-workspace/cmr-workspace.tsx` |
| **6** | Belge anonimleştirme kapsamı (eski sürümler, OCR, türetilmiş PII) | `anonymizeDocument` daha önce `containsPersonalData=false` olan belgelerde diskteki ikilileri silmiyor, aktif paylaşım/indirme token'larını iptal etmiyor ve `EpodPhoto.caption` / `WaitDisputeEvent.note` / CMR kişi iletişim alanlarını temizlemiyordu. Artık anonimleştirme tüm güncel ve geçmiş sürüm dosyalarını diskten siler, tüm aktif paylaşım ve indirme token'larını anında iptal eder, belge ve tüm sürümlere bağlı OCR ham metin/alanlarını ve ePOD/CMR/uyuşmazlık kişisel veri alanlarını temizlerken değişmez `SHA-256` özetini ve `AuditLog` izlerini korur. | `apps/api/src/documents.ts` |
| **7** | İndirme token'ları, paylaşım iptali, idempotency ve `VIEWER` koruması | İndirme token'ları (5 dk TTL, tek kullanım, `SHA-256`, kullanıcı/üyelik/`VIEWER`/karantina/bütünlük doğrulaması), anında paylaşım iptali ve CMR/fatura/ödeme idempotency mekanizmaları doğrulandı. Ek olarak `listDocuments` içinde `VIEWER` rolünün `?category=CMR` veya `?entityKind=...` sorgusunun `VIEWER` filtresiyle üzerine yazılması hatası `AND` bileşimiyle giderildi. | `apps/api/src/documents.ts` |

---

## 3. Tasarım Sistemi Kararları ve Görsel Referans Katkıları

- **Tek kaynak token mimarisi (`packages/design-tokens/tokens.css`):** Mevcut `@freightos/design-tokens` paketi `--fos-*` semantik ad alanıyla genişletildi; `globals.css` içindeki mükerrer `:root` ve `private-workspace.css` içindeki çift light-theme dialog blokları ile dağınık sabit renk değerleri temizlendi.
- **FreightOS Signature kimliği:** Marka adı ve logo korundu. Karbon `#0B1015` / `#0A0F14`, çelik `#121B22` / `#192630`, sinyal yeşili `#32D6A0` (açık tema metin/odak `#0B5A40`), operasyonel amber `#E9A23B` / `#F3B352` ve mineral açık yüzey `#F2F5F7` / `#FFFFFF` paleti; `Space Grotesk` (tabular rakamlı KPI ve başlıklar) + `DM Sans` (kompakt kontrol ve yoğun tablolar) + monospace referans/hash tipografisi; `4px / 6px / 8px` mimari köşe ölçeği ve `1px` ince çizgi hiyerarşisi standartlaştırıldı. Dekoratif gradyan, cam efekti, aşırı yuvarlak kart ve sürekli animasyon kullanılmadı.
- **Referans ürünlerin UX ilkelerine katkısı (kopyalama yapılmadan):**
  - **Linear:** `56px` kompakt üst başlık, `236px` gruplandırılmış kenar çubuğu, net aktif modül çizgisi, açık/koyu tema tutarlılığı ve `⌘K` hızlı gezinme.
  - **Samsara:** 8 göstergeli filo/sefer durum şeridi ile yaklaşan yükleme ve son sefer listelerinin operasyonel bütünlüğü.
  - **PTV Map&Guide:** Çok sütunlu kompakt kamyon rota parametre şeridi, vurgulu seçili rota geometrisi (yüklü düz + halo vs boş kesikli), harita altı 4 göstergeli telemetri özeti ve yan yana rota alternatif karşılaştırması.
  - **Stripe:** CPIE tahmin ve defter gerçek gider ayrımı (`SourceTag`: `Ledger` / `CPIE` / `Fixture`), en yüksek maliyet sürücüsü paylaşımı ve tabular rakamlı kârlılık göstergeleri.
  - **Trans.eu:** Yüksek yoğunluklu, tek bakışta taranabilir koridor/tonaj/ekipman/fiyat tablosu ve hızlı filtre şeridi.
  - **Dashdoc:** Planlama Gantt şeridi, dijital CMR yaşam döngüsü vs e-CMR hukuki durum ayrımı, revizyon seçici ve tema uyumlu imza tuvali.
  - **Track-POD:** `390px` mobil ePOD ekranında 46px tek dokunuş teslimat durumu butonları, belirgin fotoğraf yükleme alanı ve tam genişlikte 48px kayıt aksiyonu.

---

## 4. Yeniden Kullanılan ve Geliştirilen Bileşenler ile Güncellenen Ekranlar

- **Ortak bileşenler:** `AppShell` (`data-theme`), `Sidebar`, `HeaderBar`, `PageHeader`, `Breadcrumbs`, `Button`, `DataTable`, `FilterBar`, `Dialog`, `FormField`, `StatusBadge` (yeni semantik `tone`: `success | warning | danger | info | neutral`, renge tek başına dayanmayan metin/kenarlık kontrastı), yeni `SourceTag` (`actual | estimate | scenario | fixture`), `Toast` ve `PrivateShell` (`workspace-context-meta` şirket/mod rozeti + `⌘K` kısayol göstergesi).
- **P0 ekranlar:** Ana operasyon dashboard'u (`overview.tsx`), yük pazaryeri (`marketplace-workspace.tsx` & `private-freight-table.tsx`), Smart Matching & dönüş yükü (`marketplace-matching.tsx`), Routing Workspace & `RouteMap` (`routing-workspace.tsx`, `route-map.tsx`), CPIE maliyet/kârlılık (`finance-estimate-view.tsx`) ve sefer detay/rozetleri (`trips.tsx`).
- **P1 & P2 ekranlar:** Filo ve sürücüler (`fleet.tsx`, `drivers.tsx`), Planlama Gantt (`planning.tsx`), Belge arşivi & dijital CMR (`documents-workspace.tsx`, `cmr-workspace.tsx`), 390px mobil ePOD (`epod-panel.tsx`), fatura mutabakatı & uyuşmazlıklar (`reconciliation-disputes.tsx`), açık/koyu tema destekli müşteri takip ekranı (`track/tracking-client.tsx`) ve ayar/erişim/onboarding formları (ortak token ve CSS katmanı üzerinden).

---

## 5. Önce / Sonra Kullanıcı Deneyimi Farkları

1. **Üst alan ve bilgi yoğunluğu:** Çalışma alanı üst çubuğu `76px` → `56px`, sayfa başlığı `44px` → `22–28px` aralığına indirildi; tablo ve panel boşlukları sıkılaştırılarak ilk ekranda daha fazla operasyonel veri görünür kılındı.
2. **Routing & CPIE okunabilirliği:** Tek sütuna yığılan rota formu çok sütunlu PTV-tarzı komut şeridine dönüştü; haritada seçili rota halo vurgusu ve 4 göstergeli mesafe/süre/toll özet şeridi eklendi; CPIE ekranında tahmin, defter gerçeği ve en büyük maliyet sürücüsü açıkça ayrıldı.
3. **Masaüstü tablo / mobil kart tutarlılığı:** Masaüstünde hem tablo hem kartların çift görünme riski giderildi; `390px` mobil ePOD ekranına tek dokunuş durum seçiciler, 46–48px dokunma hedefleri ve sıfır yatay taşma kazandırıldı.
4. **Hukuki ve güvenlik netliği:** CMR detay kartı Madde 3 kimlik doğrulama sınıfı, Madde 5 usul anlaşması ve eFTI (AB B2G kapsamı) ayrımını açıkça gösterir; tema uyumlu imza tuvali hem açık hem koyu temada net görünür.

---

## 6. Temsilî Ekran Görüntüleri (7 Ekran)

Playwright `tests/e2e/signature-design.spec.ts` (`SPRINT10_5_SCREENSHOTS=true`) ile `docs/screenshots/sprint-10.5/` altında üretilen 7 temsilî ekran görüntüsü:

1. [01 · Ana Operasyon Dashboard'u (Koyu Tema)](screenshots/sprint-10.5/01-dashboard-dark.png)
2. [02 · Yük Pazaryeri (Koyu Tema)](screenshots/sprint-10.5/02-marketplace-dark.png)
3. [03 · Smart Matching ve Dönüş Yükü Karşılaştırması](screenshots/sprint-10.5/03-matching-return-dark.png)
4. [04 · Routing Workspace, Harita Katmanları ve CPIE Kırılımı](screenshots/sprint-10.5/04-routing-cpie-dark.png)
5. [05 · Dijital Belgeler ve CMR / e-CMR (Madde 3, 5 ve eFTI)](screenshots/sprint-10.5/05-documents-cmr-dark.png)
6. [06 · Mobil 390px ePOD Teslimat Kaydı](screenshots/sprint-10.5/06-mobile-epod-390.png)
7. [07 · Açık Tema Operasyon Dashboard'u](screenshots/sprint-10.5/07-light-theme-dashboard.png)

---

## 7. Erişilebilirlik ve Final Regresyon Test Sonuçları

Test veritabanı: temiz `tmpfs` Docker `freightos-database-test-1` (`PostgreSQL 17.5`, `127.0.0.1:5434/freightos_test`). Performans benchmark'ları kalıcı politika gereği çalıştırılmadı (`DEFERRED_LOCAL_BENCHMARK`).

| # | Komut | Sonuç | Kapsam ve Kanıt |
|---|---|---|---|
| 1 | `pnpm build` | **GEÇTİ** | **7/7** Turborepo görevi (8 paket, Next.js 42/42 sayfa, Prisma Client v6.19.3) |
| 2 | `pnpm typecheck` | **GEÇTİ** | **12/12** Turborepo görevi, katı TypeScript 0 hata |
| 3 | `pnpm lint` | **GEÇTİ** | **2/2** görev (`api`, `web`), **0 hata** (2 mevcut TanStack Table uyarısı) |
| 4 | `pnpm test` | **GEÇTİ** | **75/75** birim testi geçti (Sprint 10.5 kapanış güvenlik/PDF/e-CMR/eFTI testleri dâhil) |
| 5 | `pnpm test:migration` | **GEÇTİ** | **14/14** Prisma migration yükseltme ve temiz şema doğrulaması geçti |
| 6 | `pnpm test:integration` | **GEÇTİ** | **9/9** dosya, **42/42** PostgreSQL entegrasyon testi geçti (`documents.integration.test.js` 11/11) |
| 7 | `pnpm test:e2e` | **GEÇTİ** | **20/20** Playwright Web/Demo E2E testi geçti (`signature-design.spec.ts` dâhil; koyu & açık tema Axe WCAG 2.1 AA 0 ihlal, 390px mobil ve DE uzun metin taşması `<= 1px`) |
| 8 | `pnpm test:e2e:backend` | **GEÇTİ** | **7/7** Playwright gerçek API + PostgreSQL E2E testi geçti (768px DE tablet ve açık/koyu tema Axe 0 ihlal doğrulandı) |

---

## 8. Bilinen Eksikler, Dış Servis Blokajları ve Pilot Hazırlık Önerileri

- **Dış servis blokajları (`BLOCKED_EXTERNAL_PROVIDER`):**
  1. Ticari kamyon rota/trafik/hava sağlayıcıları (`HERE_API_KEY`, `PTV_API_KEY`, `CUSTOM_ROUTING_BASE_URL`, Open-Meteo ticari onayı).
  2. Özel nesne depolama (`S3_STORAGE_*`), gerçek zararlı yazılım tarayıcısı (`ClamAV` vb.) ve taranmış belge OCR motoru (`tesseract` / harici OCR).
  3. Nitelikli elektronik imza TSP (eIDAS / 5070) ve AB otorite denetimi için sertifikalı eFTI geçidi.
- **Bilinen eksikler / kapsam dışı:** Canlı GPS/takograf, native mobil uygulama, yeni AI modeli, yeni ödeme/escrow sistemi ve `10k/50k` yük benchmark'ları (`DEFERRED_LOCAL_BENCHMARK`).
- **Pilot hazırlık önerileri (Sprint 11 öncesi):**
  1. Canlı pilot kiracısı açılmadan önce S3 uyumlu nesne depolama ve ClamAV/AV tarayıcısını bağlayarak üretimdeki `SCAN_UNAVAILABLE` karantina engelini `CLEAN` akışına geçir.
  2. Seçilen tek bir Avrupa koridorunda (`TR-DE` veya `DE-FR`) yetkili `HERE` veya `PTV Logistics` anahtarı ile canlı rota/toll duman testlerini çalıştır.
  3. Pilot müşterilerle gerçek sefer faturaları ve yakıt fişleri üzerinden CPIE tahmin-gerçekleşen sapmasını (`< %10` hedefi) ölç.
  4. Taslak PR zincirini kullanıcı incelemesiyle sırayla değerlendir; incelemesiz `main` merge yapma.
