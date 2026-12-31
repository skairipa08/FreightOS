# Yol haritası

## [ZARVEKT-DEEP-HARDENING-01](audits/ZARVEKT_DEEP_HARDENING_01_REPORT.md) · 2027-01-01

WP1–WP8 otonom derin sertleştirme kampanyası tamamlandı (`22` bulgu kapatıldı: `1` P0, `15` P1, `5` P2, `1` P3; `250` araçta `trips_overview` `p50` `199.08→22.50 ms`, `vehicles` `p50` `119.03→22.91 ms`, `finance_overview` boyut `−45.3%`). Sıradaki adımlar: bağımsız PR incelemesi, PR #103 (`feat/route-economics-fix-02`) ile koordinasyon, resmî `2027` KGM/YİD tarife PDF içe aktarımı, dış sağlayıcı/fiziksel cihaz doğrulaması ve `SEC05-07` registry digest imzalama. Üretim **NO-GO**, `LIVE_DATA_PRODUCTION_GATE=false`, `TR-ONLY-01`, `ZARVEKT`.

## [ROUTE-ECONOMICS-FIX-02](CHANGELOG.md) · 2026-12-31

2027 KGM/YİD resmî PDF kaynak doğrulaması (20 SHA-256 + 4 köprü tarifesi), tarihsel 2026 kayıtlarının korunması, varsayılan `LIVE_PROVIDER` kaldırma, sunucu tarafı tarife geçerliliği/provenance sertleştirmesi, `Europe/Istanbul` gece yarısı/yıl geçişi doğrulaması ve yakıt/mola sapması entegrasyonu tamamlandı. Sonraki adım: 20 resmî 2027 PDF'den tam gişe matrisinin (12k+ satır) yeniden içe aktarılması (`matrixIngested: true`), canlı sağlayıcı anahtarları ve üretim kapısı engellerinin kapatılması.

## [SEC-IMAGE-CLOSURE-01](security/SEC09_RELEASE_BLOCKERS.md) · 2026-12-31

Caddy (22 HIGH), PostGIS/gosu (`CVE-2025-68121` + `sqlite-libs` 2 HIGH) ve ClamAV (3 HIGH) imaj bulguları kaynakta kapatıldı; `image-dispositions.json` sıfır aktif istisnaya (`matches: []`) indirildi (`expires_utc: 2027-01-15` uzatılmadı) ve CI'da `actions/attest-build-provenance` ile Valhalla SBOM/provenance manifest imzalama eklendi. Açık üretim engelleri: kurucu onaylı DNS/Cloudflare geçişi, kurumsal e-posta doğrulaması, barındırma seçimi, yetkili OCI registry manifest digest imzalama (`SEC05-07`) ve `LIVE_DATA_PRODUCTION_GATE=false` / `PILOT_OPERATIONAL_DOCUMENTS_ENABLED=false` kapıları.

## [ZARVEKT-INFRA-CONSOLIDATION-01](ZARVEKT_EDGE.md) · 2026-12-31

Tek kanonik Caddy/Compose mimarisi, benzersiz `/24` alt ağ izolasyonu, yanlış Compose çağrısında dahi fail-closed `NO-GO` koruması ve `trust.spec.ts` E2E düzeltmesi tamamlandı. Açık engeller: kurucu onaylı DNS/Cloudflare geçişi, kurumsal e-posta doğrulaması, barındırma seçimi ve Caddy `v2.11.9` HIGH CVE'leri (`image-dispositions.json`, bitiş `2027-01-15`).

## [ZARVEKT-INFRA-CLOSURE](ZARVEKT_EDGE.md) · 2026-12-31

Sonraki adımlar kurucu onaylı GoDaddy/Cloudflare bölge aktarımı, DNSSEC, kurumsal e-posta (Zoho/Exchange + Resend) teslimat testi, barındırma seçimi ve savunmasız Caddy `v2.11.9` imajındaki HIGH CVE'lerin üst akış yamasıyla kapatılmasıdır.

## [FUEL-INTELLIGENCE-01](CHANGELOG.md) · 2026-12-31

6 doğrulanmış denetim bulgusu kapatıldı (bilinmeyen park/dinlenme/geçiş maliyeti engeli, pozitif `VERIFIED_ZERO_TOLL` kanıtı, gerçek Valhalla yaklaşma sapması ve tüm sürüş limitleri, `departureAtIso` + canlı smart-rest beslemesi, sentetik rota izolasyonu). Türkiye genelinde `1.200` gerçek OSM akaryakıt istasyonu (`81` il, `ODbL-1.0`), tüketim/depo/rezerv/sıralı ikmal planlaması, mola+yakıt birleştirme, `Decimal` güvenli yakıt mutabakatı, API ve UI entegrasyonu tamamlandı. Canlı pompa fiyatı beslemesi ve OSM `hgv` erişim etiketleri açık dış bağımlılık olarak korunur; üretim **NO-GO**, kapsam **TR-ONLY-01**, marka **ZARVEKT**.

## [ROUTE-ECONOMICS-01](CHANGELOG.md) · 2026-12-31

SMART-REST denetim bulgularının tamamı kapatıldı (erişilebilirlik + iteratif yeniden planlama, paylaşılan kota/provenance/veri seti kapsamlı önbellek, tam geometri `TR-ONLY-01`, `TR_KTY_M98` kayan 24 saat limiti, çift sayım ve kısmi CPIE koruması) ve yetkili 2026 KGM/YİD tarifeleriyle `FASTEST`/`SHORTEST`/`NO_TOLL`/`LOWEST_ECONOMIC_COST`/`HIGHEST_PROFIT`/`BALANCED` rota ekonomisi karşılaştırması ve `RouteEconomicsPanel` eklendi. Üretim **NO-GO**, kapsam **TR-ONLY-01**, marka **ZARVEKT**.

## [SMART-REST-01](CHANGELOG.md) · 2026-12-31

Türkiye genelinde (`TR-ONLY-01`) gerçek OSM tır parkı/dinlenme kataloğu (`895` tesis, `71` il, `ODbL-1.0`), `TR_KTY_M98` sürüş/dinlenme kuralları, Valhalla 3.9.3 gerçek yol sapma ölçümü, CPIE ek maliyet entegrasyonu ve harita/yönlendirme/filo/sürücü/planlama/sefer/sürücü portalı akışları tamamlandı. Canlı park doluluğu ve rezervasyon Türkiye'de açık ulusal API bulunmadığından `UNAVAILABLE` olarak korunur; müşteri markası **ZARVEKT**, üretim kapısı **NO-GO**.

## [LEGACY-CLOSURE-01](CHANGELOG.md) · 2026-12-31

Tarihsel teknik borç ve belge mutabakatı `main` (`e5cfea5`) üzerinde tamamlandı. Kapsam **yalnızca Türkiye (`TR-ONLY-01`)**, müşteri markası **ZARVEKT**, üretim kapısı **NO-GO**. Yeni genişleme özellikleri (akıllı mola planlama, gelişmiş rota ekonomisi, yakıt zekâsı, yeni ERP entegrasyonları) başlatılmadı. Gerçek dış engeller (`ID 64/80/110`, Caddy `v2.11.9` / `go-jose/v3` `v3.0.5`, ticari sağlayıcılar, fiziksel cihazlar, `IND-31..39`, `SEC05-07` provenance) ve P2 ertelenen kapsam ayrı tutularak korunur.

## [TR-ONLY-01](REAL_MAP_STANDARD.md) · 2026-12-30 (Bağlayıcı Kurucu Kararı)

Aksi açıkça değiştirilene kadar FreightOS yalnızca **Türkiye (`TR`)** pazarına ve ulusal coğrafyasına (81 il, ilçeler, sokak düzeyi OSM haritası ve Türkiye içi kamyon rotalama) odaklanır. Avrupa genişlemesi, geniş AB donanım/depolama yükseltmeleri ve yabancı ülke sağlayıcı gereksinimleri aktif yol haritası engeli olmaktan çıkarılmıştır; mevcut `TR + BG` artefaktları silinmeden pasif arşiv (`previous.json`) olarak korunur.

## 2026-12-30 · Skydive

Prioritize the remaining [core workflows](MASTER_COMPLETION_TRACKER.md), including dispatch, route availability, accounting and enterprise controls. Keep driver availability ranges and job offers open. Obtain protected review and complete the timed role walkthrough on the integrated revision before release.

## 2026-12-28 · [Skydive checkpoint](FINAL_COMPLETION_REPORT.md)

Reconcile localization after approval and close the outstanding security and acceptance gates.

## [SEC-01](security/SEC01.md) · 2026-12-21

[SEC-01-FIX review](security/SEC01_FIX.md) tracks signing readiness. [SEC-09 release blockers](security/SEC09_RELEASE_BLOCKERS.md) track residual image advisories and artifact provenance.

## [PR-04](pilot-readiness/PR-04.md) · 2026-12-20

Filo giderleri ve gerçekleşen kârlılık incelemede. Kalibrasyonun pilot örnek eşiği ile gerçek saha verilerinin yeterliliği ayrıca değerlendirilmeli.

## [PR-02](pilot-readiness/PR-02.md) · 2026-12-19

PR-01 tabanındaki güvenlik ve politika akışları incelemede. Sonraki adım bağımsız kod incelemesi ve dış onayların doğrulanmasıdır.

## [PR-01](pilot-readiness/PR-01.md) · 2026-12-16

Review the combined pilot and confirm final CI before release. The driver migration and branch conflicts are resolved.

## Sprint 11.5.3 · 2026-12-13

Stabilization only. Review [PR #13](https://github.com/skairipa08/FreightOS/pull/13), verify both head and merge checks, then obtain a separate decision on [main consolidation](SPRINT_11_5_3_REPORT.md#main-consolidation). Before Sprint 12, record the approved baseline and open risks, agree scope and obtain explicit authorization. Keep DEFERRED_LOCAL_BENCHMARK and provider gates in force.

1. **Sprint 01–02** · Web tanıtımı, tarayıcı demosu, işlev ve erişilebilirlik testleri.
2. **Sprint 03** · Gerçek PostgreSQL üzerinde oturum, organizasyon üyeliği, özel yük kaydı, audit ve OpenAPI. Demo ayrı rotada çalışır.
3. **Sprint 04** · GitHub sürüm kontrolü, PostgreSQL yedekleme, kayıt, şirket kurulumu, yerel doğrulama/kurtarma, ekip yönetimi ve oturum temizleme komutu. Sonraki üretim işleri için e-posta sağlayıcısı, gizlilik metni, hesap kapatma, zamanlanmış bakım ve audit saklama politikaları.
4. **Sprint 05** · Şirkete özel filo, sürücü, tek yükten sefer, operasyon durumları, planlama ve PostgreSQL özeti.
5. **Ürün doğrulaması** · Envanterden tek bir müşteri akışını doğrulama. Açık yük yayını, teklif ve taşıma durumları için paylaşım sözleşmeleri.
6. **Operasyon entegrasyonları** · Harita, kamyon rotası, GPS, belgeler, finans ve bildirimler. Veri ve servis lisanslarının doğrulanması.
7. **Diğer istemciler** · Web iş akışları olgunlaştığında mobil ve masaüstü.

## CPIE · Stratejik ürün çekirdeği

| Sprint | Ürün hedefi |
|---|---|
| 06 | Deterministik tahmin, kârlılık, teklif eşiği, gider defteri ve mutabakat. |
| 06.5 | Avrupa ağır vasıta katalog temeli, EEA HDV, VECTO, doğrulanmış tüketim, enerji ve kaynak güveni. |
| 07 | Açık yük pazaryerinde teklif öncesi maliyet ve kâr tahmini. |
| 07.5 | Tarayıcı demosu ve özel çalışma alanının deneyim uyumu, CPIE örnekleri, mobil ticaret, operasyon ve bildirimler. |
| 08 | Akıllı eşleştirme ve dönüş yükleri. Araç, yük, boş kilometre ve kârlılık odaklı deterministik öneri motoru, araç/treyler/sürücü kaynak planlama (Gantt) ayrımı. |
| 08.5 | Eşleştirme ve ekonomik karar motoru doğruluk sağlamlaştırması: kuş uçuşu/Haversine mesafelerin operasyonel kararlardan tamamen kaldırılması, bilinmeyen boş km sıfır varsayımının kaldırılması, aday bazlı karayolu mesafe izolasyonu, gidiş/dönüş ayrı bacaklı CPIE dönüş yükü matematiği, 13 noktalı tahmin güncelliği, çoklu batch aday tarama, sürücü/teknik uyumluluk ve finans rol gizliliği sertleştirmesi. |
| 09 | Gerçek kamyon rotası, otomatik mesafe, harita ve toll. Sağlayıcıdan bağımsız (`@freightos/routing`: `HERE`, `PTV_LOGISTICS`, `CUSTOM`, test/demo `FIXTURE`) kamyon rota motoru, otomatik karayolu/yüklü-yüksüz bacak hesabı, alternatif güzergâhlar, otomatik toll/vinyet motoru, araç kısıtları, CPIE ve çok aşamalı `MatchingModule` entegrasyonu (`BLOCKED_EXTERNAL_PROVIDER` harici canlı kimlik bekliyor; GPS/canlı trafik 09.5'te). |
| 09.5 | Zaman farkındalıklı rota, çevre zekâsı ve dinamik maliyet. Segment bazlı ETA zaman çizelgesi, trafik (`TrafficProvider`), segment-ETA eşli hava/rüzgâr (`WeatherProvider` + `OpenMeteoWeatherAdapter` lisans geçitli), çevresel yakıt duyarlılığı, EU 561/AETR mola/dinlenme, sınır/terminal beklemesi, zaman bağımlı toll ve sınırlı (`maxIterations: 3`) yeniden hesaplama döngüsü (`FIXTURE` testli; canlı sağlayıcılar `BLOCKED_EXTERNAL_PROVIDER`; canlı GPS/geofence/off-route kapsam dışı bırakılıp sonraya ertelendi). |
| 09.6 | Birleşik CPIE, rota alternatifleri ve AI karar motoru. Yakıt alımı optimizasyonu ve gelişmiş karar açıklamaları. |
| 10 | Dijital belgeler, CMR/e-CMR, ePOD ve operasyonel güven (`@freightos/documents`, `DocumentsModule`, `202612140001_digital_documents_cmr_trust`). 2 aşamalı özel depolama & karantina, süreli token indirme, UNECE Art. 3/5/6 uyumlu CMR + `pdfkit` Unicode PDF, 390px ePOD, belge gereksinim motoru, metin PDF çıkarımı, `COMPLETED` sefer fatura mutabakatı, bekleme uyuşmazlığı dosyası, redakte müşteri takibi, `VIEWER` redaksiyonu ve KVKK anonimleştirme tamamlandı (S3, canlı AV, `tesseract`/OCR, nitelikli e-imza TSP ve eFTI `BLOCKED_EXTERNAL_PROVIDER`). |
| 10.5 — Signature Design | **Tamamlandı (`sprint/10.5-signature-design`):** Sprint 10 hedefli 7 maddelik güvenlik/PDF/e-CMR/eFTI/anonimleştirme kapanış düzeltmeleri + tek kaynak `@freightos/design-tokens` (`--fos-*`), 56px kompakt kabuk, semantik `StatusBadge`/`SourceTag`, geliştirilmiş `RouteMap`/CPIE ekonomik karar görünümü, 390px mobil ePOD ve 7 temsilî ekran görüntüsü (`75` unit, `14` migration, `42` integration, `20` web E2E, `7` backend E2E). |
| 11 | **Tamamlandı (`sprint/11-pilot-readiness`):** Pilot hazırlığı, pazaryeri ilansız 4 senaryolu pilot karar akışı (Gemlik–Orhangazi ↔ Gebze–Dilovası, yedek Düzce–Arifiye/Sakarya; ADR dışı standart tenteli çekici-dorse FTL), 12 senaryolu gerçek rota/toll doğrulama seti (`BLOCKED_EXTERNAL_PROVIDER` korunur), gerçekleşen sefer karşılaştırması ve insan onaylı sürümlü CPIE kalibrasyon önerileri, üretim fail-closed belge yükleme kapısı, pilot ölçüm telemetrisi ve hedefli Signature Design UX iyileştirmeleri. |
| 11.5 — Çoklu araç ve parsiyel taşıma | [Yerel uygulama ve kalan işler](SPRINT_11_5_REPORT.md). Panelvan ve rijit kamyon akışları, çekici-dorse uyumluluğu, kaynaklı katalog, paylaşım, duraklar, belge ve masraf dağıtımı. Saha ve ticari sağlayıcı doğrulaması açık. |
| 12–14 | İleri optimizasyon, mobil ve masaüstü. Saha verisinden öğrenme, araç kalibrasyonu, risk ayarlı optimizasyon ve diğer istemciler. |

06.5 başlangıç kataloğu ve P02 kalem doğrulaması tamamlandı. EEA ham veri eşlemesi ve daha geniş marka/dorse kapsamı veri çalışmasında açık. 07’de fiyat eşiğini pazaryerine taşırken kapsam ve kanıt düzeyi teklifte korunacak. CPIE 0.2’nin pilot hedefleri yakıt ve toplam maliyet ortalama mutlak yüzde hatası için <%10, yeterli araç verisinde özel yakıt tahmini için <%5 ve kaynağın/eksikliğin izlenebilirliği için %100. Pilot ölçümü planlı.

## Vehicle Data Expansion

- EEA ağır vasıta ham dosya erişimi ve doğrulanmış alan eşlemesi.
- VECTO veri setlerinin kaynak, sürüm ve lisans koşullarının doğrulanması.
- Mercedes-Benz, Volvo, Scania, MAN, DAF, Renault Trucks, Iveco ve diğer üreticilerin teknik varyantları.
- Dağıtım hakları doğrulanan kaynak lisansları ve gerçek filo tüketim kalibrasyonu.

Bu iş paketi pazaryeri pilotunun dışında ilerler. Sprint 08 eşleştirmesi için pilotun yayın, teklif, rezervasyon, gizlilik ve sefer akışları kabul edilmelidir. Katalog kapsamı ve CPIE eksik veri davranışı eşleştirme girdilerinde görünür kalmalıdır.

## Sprint 11.5.4

Validate the Windows package on a clean machine before wider distribution. [Release notes](SPRINT_11_5_4_REPORT.md)

## Sprint 12 local integration

Next validate candidate restrictions, tariff dates and vehicle dimensions against field evidence. Collect reconciled trip observations before applying any calibration.

## Sprint 12 TomTom comparison

Review gate access and additional road restrictions before any operational TomTom use. Verify toll prices independently.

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

Validate database cutover, signed runtime provenance and all remaining image findings before SEC-09 release.

## 2026-12-26 · [SEC-03](security/SEC03.md)

RLS adoption remains deferred pending transaction-local context and non-owner deployment validation. No release approval.

## 2026-12-26 · [SEC-04](security/SEC04.md)

Retain deployment verification for egress, crash recovery, pool topology and release provenance.

## 2026-12-26 · [SEC-05](security/SEC05.md)

Financial integrity review precedes release. Reconcile existing import records and validate historical data against payment checks before rollout. Retain SEC-09 gates.

## 2026-12-26 · [SEC-06](security/SEC06.md)

Confirm operational ClamAV freshness, private volume controls and historical archive expiry before rollout.

## 2026-12-27 · [SEC-07](security/SEC07.md)

Before release, validate company evidence, review staffing, abuse thresholds and retention with owners. Preserve SEC-09 image and provenance blockers.

## 2026-12-27 · [SEC-08](security/SEC08.md)

Require external relay verification, commercial permissions, retention and device trust review before release. Preserve SEC-09 image and provenance blockers.

## 2026-12-27 · [SEC-09](security/SEC09.md)

Before release, require infrastructure owner evidence for vault and rotation, network policy, image provenance, immutable offsite backups and full recovery objectives.

## 2026-12-27 · [SEC-10](security/SEC10.md)

Redacted alerts and restricted audit grants passed synthetic delivery and recovery tests. External on-call delivery remains blocked. Production remains NO-GO.

## 2026-12-27 · [SEC-11](security/FINAL_SECURITY_AUDIT.md)

Independent candidate review returned security NO-GO. Synthetic contracts passed. Expanded Semgrep failed and 55 image matches remain open. Production remains NO-GO.


## [ADMIN-01](ADMIN-01.md) · 2026-12-24

Open work includes purpose-limited tracking, lifecycle controls, materialized rollups, coverage improvements and calibration.

## 2026-12-27 · [SEC-09.5](security/SEC095.md)

Combined main 6ae3079 with PR #84. Preserved financial and admin features. Caddy and owner prerequisites remain open. Production remains NO-GO.
