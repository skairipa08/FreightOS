# Skydive completion tracker

2026-12-28 · base 8e5e817 · HOLD. [Main quality](https://github.com/skairipa08/FreightOS/actions/runs/52195791343) and [security](https://github.com/skairipa08/FreightOS/actions/runs/52195791424) succeeded. PR checks do not grant release clearance.

## Open core workflows through 09cf634

97 verified, 21 partial and three externally blocked. IDs refer to the first 121 inventory rows. Verification covers the web pilot and named fixtures only.

- Matching and road decisions (18, 20, 26), fleet operations (36, 43, 45).
- Participant trust and risk (82–85), capacity (101–103).
- Enterprise operations (105, 107–109, 111, 112), decision support (115, 116).

## Package queue

|Priority / package|Depends on|Status|Evidence and exit test|
|---|---|---|---|
P0 P00 / P11|inventory v2|PARTIAL|Below. Trace each criterion to a passing test and an authorized UI path before marking VERIFIED.
P0 P01|P00|OWNER_REQUIRED|6bf6f53 ports #90. 236 catalog keys checked. 8851a87, d3e60ca and 8b8dbc5 cover legacy preferences, hydration and active-language feedback. #87 comparison below. Protected approval remains open.
P0 P02|P00|BLOCKED_EXTERNAL|edd0c48, 3ece007, fc8f243. Targeted Semgrep checks cleared three partial parses and five network findings. aa58210 replaces Kratos role SQL composition with psycopg ClientCursor binding. A disposable PostgreSQL 17 cluster verified login with special characters, repeat setup and nonprivileged role flags. All 11 original paths rescanned with seven remaining findings and zero diagnostics. Require full release scan. After registry drift on e92ba95, two downloads matched SHA-256 cc8ced7631bc2386d210e78dd98c977c0e097c8a2a09cfdf999bc0ffc79e2d52. Independent comparison against 3be23ae776ff19410f26d1da6e3d6b765014238f45897f1e784f5886609738b6 found only rv_id, version_id and URL metadata changes in 18 rules. All 1,074 IDs, order, logic and severities are unchanged. Retest on 13 paths preserved the same seven matches and zero diagnostics. No rule files published. Offline Trivy DB 2026-12-25 reproduced 22 High matches across 13 CVEs on the pinned Caddy digest. Keep IND-31–39 originals, SBOM, provenance and recovery gates open.
P0 P03|P02|PARTIAL|finance-ledger, receivables, finance-fx. 8cee9a8 compared five financial tables on a restored pilot test cluster. Replayed 20 documents and finance tests on the copy including credit, refunds, payment idempotency and concurrency. 271790c covers net versus gross totals and missing versus explicit zero tax (12 CPIE tests passed). 1637351 fixes same-day FX fixture collisions after restore without overwriting rates. A fresh copy of the prior test backup passed 29/29 CPIE, finance intelligence, founder analytics, billing and marketplace checks. Includes missing FX, historical payments and concurrent overpayment rejection.
P1 P04|P03,P05|PARTIAL|marketplace.integration, consolidation.unit. 25 targeted consolidation/LD tests passed including missing costs. b33a92d verifies concurrent pending reservation rejection, one event and notice, withdrawn bid, reopened listing and blocked later confirmation. Post-confirmation cancellation remains separate.
P0 P05|P02|BLOCKED_EXTERNAL|ld05-06-dynamic-cpie.unit. Require licensed truck, toll, weather and traffic samples and field calibration.
P1 P06|P02,P05|PARTIAL|operations.integration. A temporary local mid-trip probe denied two writes after pilot unlink (403) and rejected stale replay (409) after re-link. Physical offline recovery remains open.
P1 P07|P02,P06|PARTIAL|documents.integration. Reject quarantined or foreign downloads. Regulated signing disabled.
P1 P08|P03|PARTIAL|admin-fie-fix.integration. b453619 and 9bf4834 block stale CSV downloads. Three Playwright cases cover the filtered row, invalid dates and rapid ALL → CARRIER → ALL changes with pending responses. Reconcile to the live test ledger by tenant and currency.
P1 P09|P02|PARTIAL|ai/safety, rag, eval-suite. Replay Turkish denials and fallback. Kratos isolated, Turkey-only sample authorization pending.
P1 P10|P03|PARTIAL|billing.integration. Quota race and downgrade passed. 22c0523 verifies acceptance changes MRR without payment, dual-approved manual cash recording, duplicate refusal and unchanged MRR. No external collection.
P1 P12|P01,P11|PARTIAL|[Prior device results](audits/VIRTUAL-DEVICE-ACCEPTANCE-20261227.md). Updated local scripts/exhaustive-functional-qa.mjs passed 55/55 routes and 37/37 assertions. Review remaining unexercised controls and physical devices.
P0 P13|P02|PARTIAL|Pilot PostGIS setup and test cluster restore passed. Launcher ready. Missing PostGIS and busy second port probes passed. Require rollback and alerts per readiness checklist.
P0 P14|P01–P13|OWNER_REQUIRED|Run full acceptance once integrated. Require protected CI and independent review.
P0 P15|P13,P14|PARTIAL|Seven identities seeded. SKY-02 created twice on a fresh pilot with one payment and quarantined PDF. No real transfer. Finance read 200, write 403, foreign tenant 404. Run 40-minute plan on isolated synthetic database and record evidence.

## Review update · 2026-12-29

- P01 · 8b8dbc5. Independent comparison covered the twelve #87 routes (nine current dynamic pages plus pricing, login and registration) and #90 transport, dialogs and language preferences. The current shell replaces the retired one. The first identity and onboarding requests now use saved preferences. Feedback uses translation keys, including invalid freight fields. All six pricing-locale browser cases and localization-tr-en passed. Protected approval remains open.
- P02 · 4bf0b0f and 9eb3946 supersede the earlier seven findings. The pinned registry (cc8ced76…, 1,074 rules) scanned all four affected files with zero findings and zero diagnostics. All three JavaScript syntax checks, six glob checks and the nine-project frozen lockfile check passed. Review confirmed pnpm 10.34.10 across workspace, CI and image builds. A full release scan remains required.
- Edge proxy · The offline Trivy report for the pinned Caddy image separates 13 Alpine and nine Go matches. Replacing only the base leaves Go dependencies. The [v2.11.9 module list](https://raw.githubusercontent.com/caddyserver/caddy/v2.11.9/go.mod) still includes go-jose/v3, x/net and compress. The report has no fixed version for go-jose/v3 CVE-2026-116587. Evaluate [NGINX with ACME](https://nginx.org/en/docs/http/ngx_http_acme_module.html) only on an isolated candidate with a scanned digest, SBOM and provenance. Require persistent certificate renewal, unprivileged read-only execution, TLS 1.2/1.3, existing security headers, private 404s, client address overwrite, size and timeout limits, compression, API and web forwarding and loopback health checks before considering replacement. No proxy changes or production clearance.

## Pilot evidence · 2026-12-29

VERIFIED denotes the minimum inventory criterion in an isolated synthetic pilot only. No commercial marketplace, legal approval or release clearance follows. The PostgreSQL case in apps/api/test/marketplace.integration.test.ts and the two-account Playwright case in tests/backend/marketplace-workspace.spec.ts exercise the following paths.

- ID 2 checks origin, destination, pickup day, category, vehicle, weight and price with currency. 6327b62 covers inclusive limits and negative API cases. bd5893a exercises both exclusion and restoration on the carrier screen.
- ID 3 collects two competing bids and enables the shipper comparison action.
- ID 4 submits priced terms with pickup, delivery and expiry. The carrier can attach an incomplete private estimate without inventing total cost.
- ID 7 exercises concurrent selection, stale versions, confirmation, immutable evidence and access to the private address after confirmation.
- IDs 30, 31 and 48 remain partial. Local Valhalla 18077 returned 293.26 km on Silivri–Istanbul–Bursa, 202.46 driving minutes and 203 calendar minutes after 2c59bb8. eadc17c preserves the break when 270.4 minutes are split. Static speeds, absent driver history and incomplete tolls preclude verified navigation or profit. A geometry sample returned 146.49 km and 94 minutes remaining. A trusted trip snapshot and device replay are still required.

### Additional pilot criteria

- IDs 74–76 · e3315f4. finance-center.spec.ts passed both its payment history and separate liquidity cases. A 125 EUR invoice seven days overdue appeared in alerts. The 30-day projection included 800 EUR in receivables and 350 EUR in payables. The 45-day liability was excluded and realized cash stayed zero. The other case covers partial payment, reversal and accountant read-only access.

- ID 44 · f26b8c8. operations.spec.ts verified three assets, two available and one in maintenance. The fleet dashboard showed 18,400 kg from the available rigid truck. The trailer and maintenance van were excluded. While the truck was on a trip the API reported no known available payload, then restored it on completion.

- IDs 35, 37, 65, 66 · 2ba73a6 and 95d6365. documents.spec.ts created three vehicle rules and found missing registration, inspection and insurance documents. Quick upload prefilled the correct vehicle. Only exact synthetic PDF bytes received clean fixture responses. All three rows showed seven days left at transport and enabled renewal. Changing the vehicle cleared the previous result. The same test issued, signed and amended a trip CMR without inheriting the prior revision's signature. In-app reminders only.
- IDs 40 and 70 · 2797a19. finance.spec.ts linked the vehicle and trip to 40 EUR income and 138 EUR cost, selected the plate and checked −0.98 EUR/km profit. A test-only two-hour interval for odometer readings 12000–12100 produced 1.38 EUR/km fleet cost. Before applying that interval the near-instant test trip correctly returned null for implausible speed.

- IDs 1, 6, 8 · 09665ac. The authenticated shipper completed the three-step editor for Bursa–Ankara with equipment, dates and a named carrier. The recipient saw the direct request and an unrelated organization received 404. On Bursa–Lyon, the shipper saw both 1,750 and 1,720 EUR revisions, authors and the accepted revision. marketplace.integration.test.ts also confirmed rejection of the losing bid. ID 12 remains open for explicit border crossing evidence.

- IDs 62–63 · b54c105. documents.spec.ts uploaded invoice and waybill PDFs, rejected incomplete trip links and confirmed both saved trip IDs via case-insensitive archive search. The viewer's queries returned zero invoice items and zero total, one waybill and one total. Quarantine and financial access restrictions were preserved.
- ID 19 · 5fe45b5 independently checks the score against the four weighted components in the 100-scenario invariant test. ID 69 covers directly posted costs including office expense. Automated overhead allocation is outside this evidence. ID 73 covers toll posting. apps/api/test/cpie.test.ts also covers bridge and tunnel charges and double-count protection.

- IDs 13, 14, 19, 21 · b395837 and dad7787. The PostgreSQL matching integration and 15 matching unit tests passed. marketplace-workspace.spec.ts passed with two synthetic shippers on the EE–LV lane. The carrier saw positive equal fit scores for two loads at the exact 15,000 kg, 45 m³ and 16 pallet limits. The imminent deadline ranked first. Wrong vehicle type and excess capacity returned zero fit and explicit rejection reasons. No assumption of known road distance.
- IDs 69, 71–73 · ea71092. finance.spec.ts passed against freightos_test. The finance user recorded fuel (42 EUR), toll (18), driver (30) and allowance (5) through the trip ledger. The API echoed the trip, amount and category. Including the other cost entries, reconciliation returned 40 EUR revenue less 138 EUR expenses, a loss of 98 EUR. The foreign organization received 404. This verifies manual posting, not provider import.

Paired tests refer to apps/api/test and tests/backend respectively. The pilot uses synthetic payloads and local services throughout.

- ID 9 — marketplace.integration rejects foreign conversation reads and checks idempotency. marketplace-workspace.spec lines 214–221 sends a booking message and receives a shipper notice.
- ID 38 — operations.integration checks the ordered odometer history, correction and tenant isolation. operations.spec lines 53–63 reads the recorded mileage from the vehicle dialog.
- ID 56 — operations.integration checks completed-trip overview consistency. operations.spec lines 151–165 transitions through delivery and checks the completed record on the overview.
- ID 22 — consolidation.unit and consolidation.integration with consolidation.spec. Two consignments on one vehicle, concurrent capacity checks, fixed slots, unloading order, custody and completion. No live route optimality claim.
- ID 34 — operations.integration and operations.spec. Register and read a vehicle, reject duplicates and deny cross-company reads.
- ID 42 — the same cases assign a driver and powered vehicle to a trip. Concurrent conflicting assignments yield one winner.
- ID 53 — documents.integration and documents.spec lines 562–610. Partial delivery is visible, driver and prices are redacted, revoked link fails.
- ID 58 — the same pair covers CMR creation from trip, issue, amendment and signature isolation. Operational documents only, no qualified signing.
- IDs 59, 60, 61 — documents.spec lines 492–529 submits partial delivery with a photo, recipient and drawn signature. documents.integration verifies refusal and consent controls. Unverified POD leaves trip status unchanged.
- IDs 68 and 78 — finance.integration and finance.spec lines 149–204. Record actual expenses and income by trip, check loss and reconciliation history, deny foreign reads.
- ID 104 — accounts.integration and accounts.spec lines 164–188. Invitation, acceptance, role change and removal. Browser case passed separately after initial timeout.
- ID 117 — finance.integration and finance.spec lines 88–141. Missing costs keep profit unknown, then a complete scenario persists and displays the expense total. No live provider acceptance.

Local retest after 4ae3ac6 ran all 14 backend browser cases together without failure. Before aa58210 the original 11 Semgrep targets returned eight findings and zero diagnostics. Four tooling regex matches, three package-policy findings and the Kratos role query remain. fd574c9 parsed both local health responses and rejected malformed or non-boolean readiness. e82ec55 restored approximate city precision for trusted gateway data after the ADMIN-05 CI failure. The unchanged integration case and 37 routing tests passed locally.

## Inventory

Source FreightOS_Urun_Envanteri_v2_0.xlsx, 170 Özellik and detailed tree v2.0. Original descriptions are minimum acceptance criteria. P1 core depends on P02 and corresponding package above. P2 expansion requires scope approval. Paths relative to apps/api/src are investigation anchors only. PARTIAL means evidence incomplete and may include missing behavior.

|ID|Module|Feature|Minimum acceptance|Priority|Status|Source area|
|---|---|---|---|---|---|---|
|1|01 Load Marketplace & Bidding|Yük ilanı oluşturma|Göndericinin yük, rota, tarih, ekipman ve yük bilgilerini ilan etmesi.|1|VERIFIED|09665ac marketplace-workspace.spec.ts|
|2|01 Load Marketplace & Bidding|Yükleri listeleme ve filtreleme|Konum, tarih, araç tipi, yük tipi, ağırlık ve fiyatla arama.|1|VERIFIED|marketplace-listings.ts|
|3|01 Load Marketplace & Bidding|Açık artırma / teklif usulü|Göndericinin bir yük için teklif toplaması.|1|VERIFIED|marketplace-bids.ts|
|4|01 Load Marketplace & Bidding|Taşıyıcı teklifi verme|Taşıyıcının fiyat, müsaitlik ve şartlarla teklif sunması.|1|VERIFIED|marketplace-bids.ts|
|5|01 Load Marketplace & Bidding|Teklif karşılaştırma|Göndericinin fiyat, süre, puan ve uygunluk karşılaştırması.|1|VERIFIED|25f473e quality 52777903794 marketplace-workspace browser flow compares competing bids, timing, equipment and own ratings with rival privacy.|
|6|01 Load Marketplace & Bidding|Taşıma talebi oluşturma|İlan açmadan belirli taşıyıcıya taşıma talebi gönderme.|1|VERIFIED|09665ac marketplace-workspace.spec.ts|
|7|01 Load Marketplace & Bidding|Rezervasyon ve iş onayı|Tarafların taşıma koşullarını onaylayıp işi kesinleştirmesi.|1|VERIFIED|marketplace-bookings.ts|
|8|01 Load Marketplace & Bidding|Teklif ve fiyat geçmişi|Tekliflerin ve kabul/red kararlarının kaydı.|1|VERIFIED|09665ac marketplace-workspace.spec.ts|
|9|01 Load Marketplace & Bidding|Taraflar arası mesajlaşma|Yük ve taşıma işi bağlamında iletişim.|1|VERIFIED|messaging|
|10|01 Load Marketplace & Bidding|Yük durum takibi|İlanın teklif, onay, yükleme, taşıma ve teslim aşamaları.|1|VERIFIED|c758263 · marketplace-workspace + consolidation backend E2E. Bid through completion, hidden competitor history, older/newer pages and off-page selection during refresh.|
|11|01 Load Marketplace & Bidding|Tekrarlayan taşıma talepleri|Düzenli hatlar için periyodik iş oluşturma.|1|VERIFIED|082ad12 + 482d22a. Five REC-01 tests and recurring-loads.spec.ts passed. Bounded daily lane generated three dates then zero duplicates. Explicit approval produced one DRAFT. CPIE publication stayed gated. Monthly short-month warning checked.|
|12|01 Load Marketplace & Bidding|Yurt içi ve uluslararası yükler|Ülke, sınır geçişi ve taşıma türüne göre ilan.|1|VERIFIED|25f473e quality 52777903794 marketplace-workspace covers planned Kapıkule crossing on TR to FR FTL and domestic LTL. No customs integration.|
|13|02 Smart Load & Vehicle Matching|Araç tipi eşleştirme|Yükün kamyon, çekici, tenteli, frigorifik vb. gereksinimleriyle eşleştirilmesi.|1|VERIFIED|dad7787 marketplace-workspace.spec.ts|
|14|02 Smart Load & Vehicle Matching|Araç kapasitesi eşleştirme|Ağırlık, hacim, palet ve yükleme kapasitesine göre uygunluk.|1|VERIFIED|dad7787 marketplace-workspace.spec.ts|
|15|02 Smart Load & Vehicle Matching|Araç konumu eşleştirme|Yükleme noktasına yakın ve uygun araçları bulma.|1|VERIFIED|7af68a2 and 24c541a matching.unit ranks each eligible truck using its own road approach and city. Bursa 0.4 before Ankara 450, Istanbul unknown. No borrowed position.|
|16|02 Smart Load & Vehicle Matching|Yükleme / teslimat noktası uyumu|Araç ve yükün lokasyon/hat uyumunu kontrol etme.|1|VERIFIED|a6ddf0f PostgreSQL matching and marketplace-workspace.spec.ts passed. Changing origin to Bursa excludes stale Istanbul km. Munich departure and Istanbul return matched by city. Riga target card shows alignment without a road detour claim. Missing loaded leg stays null.|
|17|02 Smart Load & Vehicle Matching|Teslimat zamanı uyumu|Teslimat penceresi ve tahmini varış süresini karşılaştırma.|1|VERIFIED|a797583, 77ab41f, 057fae3. 43 routing/time/LD tests and routing.spec.ts deadline case passed. UTC arrival includes traffic and rest, one millisecond late misses, unknown history stays unverified. Truck fixtures only. No live navigation or legal clearance.|
|18|02 Smart Load & Vehicle Matching|Sürücü ve araç müsaitliği|Takvim, vardiya ve mevcut işlere göre uygunluk.|1|PARTIAL|matching.ts|
|19|02 Smart Load & Vehicle Matching|Akıllı yük-araç eşleştirme|Birden fazla kriteri puanlayarak eşleştirme.|1|VERIFIED|dad7787 marketplace-workspace.spec.ts|
|20|02 Smart Load & Vehicle Matching|Alternatif taşıyıcı önerileri|İlk eşleşme uygun değilse diğer seçenekleri sunma.|1|PARTIAL|matching.ts|
|21|02 Smart Load & Vehicle Matching|Acil yük eşleştirme|Zaman hassasiyetli yükleri önceliklendirme.|1|VERIFIED|dad7787 marketplace-workspace.spec.ts|
|22|02 Smart Load & Vehicle Matching|Aynı rota üzerinde çoklu yük birleştirme|Birden fazla yükü kapasite ve zaman kısıtlarıyla birleştirme.|1|VERIFIED|manifest.ts|
|23|03 Route & Empty-KM Optimization|Otomatik rota planlama|Başlangıç, varış ve ara duraklardan rota üretme.|1|VERIFIED|25f473e routing.unit R33/R34 Munich to Bucharest to Istanbul fixture unloads 18t to 10t across two legs. Missing rest data stays unverified.|
|24|03 Route & Empty-KM Optimization|Dönüş yükü bulma|Varış noktasından dönüş yönünde yük arama.|1|VERIFIED|a6ddf0f PostgreSQL matching and marketplace-workspace.spec.ts passed. Changing origin to Bursa excludes stale Istanbul km. Munich departure and Istanbul return matched by city. Riga target card shows alignment without a road detour claim. Missing loaded leg stays null.|
|25|03 Route & Empty-KM Optimization|Boş kilometre azaltma|Boş seyir mesafesini azaltan yük/rota önerileri.|1|VERIFIED|86d28c1 · Matching hardening regression. Operational fit and lowest empty km both select the feasible 45 km approach over 120 km. Ineligible 5 km excluded, unknown remains null. Existing matching.integration covers origin-scoped road inputs. Fixture only.|
|26|03 Route & Empty-KM Optimization|Mevcut araç konumuna göre yük önerisi|GPS konumuna yakın uygun yükleri bulma.|1|PARTIAL|matching-candidates.ts|
|27|03 Route & Empty-KM Optimization|Yakıt maliyetli rota hesabı|Araç tüketimi ve yakıt fiyatıyla tahmini yakıt gideri.|1|VERIFIED|1d27824 · routing.unit R10–18 and prior R30–33 browser coverage. Three Munich–Lyon fixture options, EUR 1.50/L, toll classes and vignette deduplication. EUR 2200 revenue less 913.87 cost yields 1286.13 profit. Incomplete toll coverage leaves total and profit null. No live tariff claims.|
|28|03 Route & Empty-KM Optimization|Toll ve yol ücreti hesabı|Ülke, araç sınıfı ve rota bazında geçiş ücretleri.|1|VERIFIED|1d27824 · routing.unit R10–18 and prior R30–33 browser coverage. Three Munich–Lyon fixture options, EUR 1.50/L, toll classes and vignette deduplication. EUR 2200 revenue less 913.87 cost yields 1286.13 profit. Incomplete toll coverage leaves total and profit null. No live tariff claims.|
|29|03 Route & Empty-KM Optimization|Çoklu durak optimizasyonu|Birden fazla yükleme/teslimat noktasını sıralama.|1|VERIFIED|25f473e consolidation.unit and backend consolidation.spec cover capacity, windows, fixed next stop and reordering two pickups and deliveries with proof.|
|30|03 Route & Empty-KM Optimization|Tahmini seyahat süresi|Mesafe, trafik ve araç tipine göre ETA.|1|VERIFIED|a797583, 77ab41f, 057fae3. 43 routing/time/LD tests and routing.spec.ts deadline case passed. UTC arrival includes traffic and rest, one millisecond late misses, unknown history stays unverified. Truck fixtures only. No live navigation or legal clearance.|
|31|03 Route & Empty-KM Optimization|Sürüş ve dinlenme süresine uygun planlama|Sürücü çalışma/dinlenme kurallarını rota planına katma.|1|VERIFIED|a797583, 77ab41f, 057fae3. 43 routing/time/LD tests and routing.spec.ts deadline case passed. UTC arrival includes traffic and rest, one millisecond late misses, unknown history stays unverified. Truck fixtures only. No live navigation or legal clearance.|
|32|03 Route & Empty-KM Optimization|Alternatif rota önerileri|Süre, ücret ve mesafe açısından seçenekler.|1|VERIFIED|1d27824 · routing.unit R10–18 and prior R30–33 browser coverage. Three Munich–Lyon fixture options, EUR 1.50/L, toll classes and vignette deduplication. EUR 2200 revenue less 913.87 cost yields 1286.13 profit. Incomplete toll coverage leaves total and profit null. No live tariff claims.|
|33|03 Route & Empty-KM Optimization|Rota kârlılığı|Rota bazında gelir ve tahmini gider karşılaştırması.|1|VERIFIED|1d27824 · routing.unit R10–18 and prior R30–33 browser coverage. Three Munich–Lyon fixture options, EUR 1.50/L, toll classes and vignette deduplication. EUR 2200 revenue less 913.87 cost yields 1286.13 profit. Incomplete toll coverage leaves total and profit null. No live tariff claims.|
|34|04 Fleet & Vehicle Management|Araç kayıtları|Filo araçlarının temel bilgilerinin tutulması.|1|VERIFIED|vehicles.ts|
|35|04 Fleet & Vehicle Management|Araç belgeleri|Ruhsat, sigorta, muayene ve diğer evrakların saklanması.|1|VERIFIED|2ba73a6 + 95d6365 documents.spec.ts|
|36|04 Fleet & Vehicle Management|Bakım ve servis takvimi|Periyodik bakım ve servis planı.|1|PARTIAL|vehicles.ts|
|37|04 Fleet & Vehicle Management|Muayene / sigorta hatırlatmaları|Son tarih ve yenileme bildirimleri.|1|VERIFIED|2ba73a6 + 95d6365 documents.spec.ts|
|38|04 Fleet & Vehicle Management|Kilometre takibi|Araç kilometre geçmişi.|1|VERIFIED|vehicles.ts|
|39|04 Fleet & Vehicle Management|Yakıt tüketimi takibi|Litre, mesafe ve ortalama tüketim.|1|VERIFIED|5550012 RE-04 accepted 400 L over 1000 km gives 40 L/100 km. Rejects duplicates, odometer reversal and other vehicles. No coverage returns null. Totals UI browser check pending.|
|40|04 Fleet & Vehicle Management|Araç gelir-gider kaydı|Araç bazında gelir ve masraf.|1|VERIFIED|2797a19 finance.spec.ts|
|41|04 Fleet & Vehicle Management|Filo performans raporları|Araç kullanım, maliyet ve verimlilik metrikleri.|1|VERIFIED|3f84017 finance.spec.ts and invoice aging case passed. Annual chart shows September EUR 40 revenue and 138 cost. Vehicle profit -98, August empty. Two active hours of 720 and 1.38 per km. Critical loss and EUR 125 overdue collection action shown.|
|42|04 Fleet & Vehicle Management|Sürücü-araç ataması|Sürücülerin araçlarla eşleştirilmesi.|1|VERIFIED|drivers.ts|
|43|04 Fleet & Vehicle Management|Araç müsaitlik takvimi|Araçların boş, işte, bakımda durumları.|1|PARTIAL|vehicles.ts|
|44|04 Fleet & Vehicle Management|Filo kapasite yönetimi|Toplam kullanılabilir araç/kapasite görünümü.|1|VERIFIED|f26b8c8 operations.spec.ts|
|45|04 Fleet & Vehicle Management|Arıza ve bakım geçmişi|Arıza, onarım, parça ve servis geçmişi.|1|PARTIAL|vehicles.ts|
|46|05 GPS & Shipment Tracking|Canlı araç konumu|Yetkili filo kullanıcılarının araç konumunu görmesi.|1|VERIFIED|25f473e documents.integration SEC-08 and GPS unit cover consent, scoped driver link, replay, stop and 90s expiry. Dispatch polls every 15s.|
|47|05 GPS & Shipment Tracking|Harita üzerinde takip|Araç ve sevkiyatın haritada gösterilmesi.|1|VERIFIED|PilotMap component probe passed vehicle coordinates and selected route to map, rejected invalid point. 25f473e map-demo.spec separates demo geometry from navigation.|
|48|05 GPS & Shipment Tracking|ETA hesaplama|Tahmini varış zamanını güncelleme.|1|VERIFIED|4da562d routing.time-env unit uses fresh fix and remaining road minutes without double counting traffic. Driving ETA excludes rests. Missing or stale data suppressed.|
|49|05 GPS & Shipment Tracking|Rota dışına çıkma uyarısı|Planlı rotadan sapma bildirimi.|1|VERIFIED|4da562d routing.time-env off-route fixture and TripGps warning use gateway road match. Live provider unverified.|
|50|05 GPS & Shipment Tracking|Yükleme / boşaltma durumları|Operasyon adımlarının sürücü tarafından güncellenmesi.|1|VERIFIED|c6b875b. operations.spec.ts passed on an isolated 390px driver page, four one-tap milestones and delivery proof, two displayed waits and link revocation. PR05 PostgreSQL session reload verified 40 + 27 = 67 minutes and deduplicated proof. Dispatch transitions remain operator-controlled.|
|51|05 GPS & Shipment Tracking|Bekleme süresi takibi|Yükleme ve boşaltma noktalarındaki bekleme süresi.|1|VERIFIED|c6b875b. operations.spec.ts passed on an isolated 390px driver page, four one-tap milestones and delivery proof, two displayed waits and link revocation. PR05 PostgreSQL session reload verified 40 + 27 = 67 minutes and deduplicated proof. Dispatch transitions remain operator-controlled.|
|52|05 GPS & Shipment Tracking|Geofence bildirimleri|Belirlenen alana giriş/çıkış bildirimi.|1|VERIFIED|4da562d zone inside/outside fixture and TripGps session entry/exit display. 09cf634 guards stale responses and clears state on stop. Foreground only.|
|53|05 GPS & Shipment Tracking|Müşteri takip bağlantısı|Müşteriye sınırlı ve güvenli takip linki.|1|VERIFIED|trips.ts|
|54|05 GPS & Shipment Tracking|Teslimat öncesi bildirim|Tahmini varıştan önce bilgilendirme.|1|VERIFIED|4da562d routing.time-env checks 30 versus 31 minutes to arrival. Foreground trip reminder only.|
|55|05 GPS & Shipment Tracking|Gecikme uyarıları|ETA değişimi ve gecikme riskinin bildirilmesi.|1|VERIFIED|4da562d routing.time-env checks late driving ETA against planned delivery. Stale and missing fixes suppressed. In-screen only.|
|56|05 GPS & Shipment Tracking|Sevkiyat geçmişi|Tamamlanan taşıma kayıtları.|1|VERIFIED|driver-portal.ts|
|57|05 GPS & Shipment Tracking|Sürücü uygulaması durum güncellemeleri|Sürücünün tek dokunuşla durum bildirmesi.|1|VERIFIED|c6b875b. operations.spec.ts passed on an isolated 390px driver page, four one-tap milestones and delivery proof, two displayed waits and link revocation. PR05 PostgreSQL session reload verified 40 + 27 = 67 minutes and deduplicated proof. Dispatch transitions remain operator-controlled.|
|58|06 Digital Documents & e-CMR|Dijital CMR|Taşıma belgesinin dijital oluşturulması/yönetimi.|1|VERIFIED|cmr.ts|
|59|06 Digital Documents & e-CMR|ePOD|Elektronik teslimat kanıtı.|1|VERIFIED|epod.ts|
|60|06 Digital Documents & e-CMR|Teslimat fotoğrafları|Yük ve teslimat durumunun fotoğrafla belgelenmesi.|1|VERIFIED|epod.ts|
|61|06 Digital Documents & e-CMR|İmza ve teslimat onayı|Teslim alan imzası ve teslim teyidi.|1|VERIFIED|epod.ts|
|62|06 Digital Documents & e-CMR|Fatura / irsaliye yükleme|İlgili belgelerin sevkiyata eklenmesi.|1|VERIFIED|b54c105 documents.spec.ts|
|63|06 Digital Documents & e-CMR|Belge arşivi|Belgelerin aranabilir ve erişim kontrollü saklanması.|1|VERIFIED|b54c105 documents.spec.ts|
|64|06 Digital Documents & e-CMR|OCR belge okuma|Belge alanlarının otomatik tanınması.|1|BLOCKED_EXTERNAL|extraction-provider.ts|
|65|06 Digital Documents & e-CMR|Eksik belge uyarıları|Sevkiyat için gerekli belgelerin kontrolü.|1|VERIFIED|2ba73a6 + 95d6365 documents.spec.ts|
|66|06 Digital Documents & e-CMR|Taşıma belgesi yönetimi|Sevkiyat belgelerinin süreç bazlı takibi.|1|VERIFIED|2ba73a6 + 95d6365 documents.spec.ts|
|67|06 Digital Documents & e-CMR|Müşteri / taşıyıcı belge paylaşımı|Yetkiye göre belge paylaşımı.|1|VERIFIED|4d84bd1 · documents.integration.test.ts. Carrier dispatcher grants booking-specific access to shipper and revocation blocks an issued download token.|
|68|07 Finance & Profitability|Gelir-gider kaydı|Şirket ve sefer finans hareketleri.|1|VERIFIED|finance-actuals.ts|
|69|07 Finance & Profitability|Sefer başına kâr|Gelir eksi doğrudan/dağıtılmış gider.|1|VERIFIED|ea71092 finance.spec.ts|
|70|07 Finance & Profitability|Kilometre başına maliyet|Araç veya filo bazında maliyet/km.|1|VERIFIED|2797a19 finance.spec.ts|
|71|07 Finance & Profitability|Yakıt giderleri|Yakıt alımlarının sefer/araçla ilişkilendirilmesi.|1|VERIFIED|ea71092 finance.spec.ts|
|72|07 Finance & Profitability|Sürücü maliyetleri|Ücret, harcırah ve ilgili işçilik giderleri.|1|VERIFIED|ea71092 finance.spec.ts|
|73|07 Finance & Profitability|Toll giderleri|Otoyol, köprü, tünel ve geçiş giderleri.|1|VERIFIED|ea71092 finance.spec.ts|
|74|07 Finance & Profitability|Fatura ve ödeme takibi|Kesilen/gelen faturalar ve ödeme durumu.|1|VERIFIED|e3315f4 finance-center.spec.ts|
|75|07 Finance & Profitability|Vadesi geçmiş alacak uyarıları|Tahsilat gecikmesi bildirimi.|1|VERIFIED|e3315f4 finance-center.spec.ts|
|76|07 Finance & Profitability|Nakit akışı görünümü|Beklenen giriş/çıkış ve likidite.|1|VERIFIED|e3315f4 finance-center.spec.ts|
|77|07 Finance & Profitability|Araç kârlılığı|Araç bazında dönemsel kâr.|1|VERIFIED|3f84017 finance.spec.ts and invoice aging case passed. Annual chart shows September EUR 40 revenue and 138 cost. Vehicle profit -98, August empty. Two active hours of 720 and 1.38 per km. Critical loss and EUR 125 overdue collection action shown.|
|78|07 Finance & Profitability|Sefer kârlılığı|Tek bir taşımanın gelir-gider analizi.|1|VERIFIED|finance.ts|
|79|07 Finance & Profitability|Aylık/yıllık finans raporları|Dönemsel finansal raporlama.|1|VERIFIED|3f84017 finance.spec.ts and invoice aging case passed. Annual chart shows September EUR 40 revenue and 138 cost. Vehicle profit -98, August empty. Two active hours of 720 and 1.38 per km. Critical loss and EUR 125 overdue collection action shown.|
|80|07 Finance & Profitability|Fatura OCR veri çıkarımı|Fatura kalemlerinin otomatik okunması.|1|BLOCKED_EXTERNAL|finance.ts|
|81|07 Finance & Profitability|Finansal risk göstergeleri|Gecikme, marj ve tahsilat riski sinyalleri.|1|VERIFIED|3f84017 finance.spec.ts and invoice aging case passed. Annual chart shows September EUR 40 revenue and 138 cost. Vehicle profit -98, August empty. Two active hours of 720 and 1.38 per km. Critical loss and EUR 125 overdue collection action shown.|
|82|08 Trust, Verification & Risk|Taşıyıcı doğrulama|Taşıyıcı şirket bilgilerinin kontrolü.|1|PARTIAL|trust-verification.ts|
|83|08 Trust, Verification & Risk|Gönderici doğrulama|Yük veren şirket bilgilerinin kontrolü.|1|PARTIAL|trust-verification.ts|
|84|08 Trust, Verification & Risk|Şirket/ticaret belgesi kontrolü|Şirket ve kayıt belgelerinin doğrulanması.|1|PARTIAL|trust-verification.ts|
|85|08 Trust, Verification & Risk|Sürücü profil doğrulama|Sürücü kimlik/ehliyet/mesleki bilgi kontrolü.|1|PARTIAL|trust-verification.ts|
|86|08 Trust, Verification & Risk|Karşılıklı puanlama|Gönderici ve taşıyıcının birbirini değerlendirmesi.|1|VERIFIED|f0470f0 · marketplace-workspace and consolidation backend browser tests. Both directions, optional comments, role, bounds, duplicate and completion gates. Shared loads unlock individually.|
|87|08 Trust, Verification & Risk|İşlem sonrası yorumlar|Tamamlanan taşıma sonrası geri bildirim.|1|VERIFIED|f0470f0 · marketplace-workspace and consolidation backend browser tests. Both directions, optional comments, role, bounds, duplicate and completion gates. Shared loads unlock individually.|
|88|08 Trust, Verification & Risk|Taşıma geçmişi|Kullanıcı/şirketin platform işlem geçmişi.|1|VERIFIED|c758263 · marketplace-workspace + consolidation backend E2E. Bid through completion, hidden competitor history, older/newer pages and off-page selection during refresh.|
|89|08 Trust, Verification & Risk|Güvenilirlik performans skoru|Zamanında teslim, iptal ve puanlardan skor.|1|VERIFIED|4d84bd1 · carrier-performance.unit, consolidation integration and two backend browser cases. Last 50 confirmed carrier bookings. Equal weight for on-time share including cancellations and received stars. No rating means no score. Replanning excluded.|
|90|08 Trust, Verification & Risk|İptal/gecikme istatistikleri|Geçmiş operasyon performansının ölçümü.|1|VERIFIED|4d84bd1 · carrier-performance.unit, consolidation integration and two backend browser cases. Last 50 confirmed carrier bookings. Equal weight for on-time share including cancellations and received stars. No rating means no score. Replanning excluded.|
|91|08 Trust, Verification & Risk|Şüpheli hesap/işlem tespiti|Anormal davranışların işaretlenmesi.|1|VERIFIED|fd36321 · Four security-monitor tests. Repeated denials and refund/reversal bursts produce private review signals. Actor and tenant isolation, time reset, suppression and redaction covered. No automated fraud decision.|
|92|08 Trust, Verification & Risk|Dolandırıcılık risk göstergeleri|Ödeme ve taraf davranışlarına ilişkin risk sinyalleri.|1|VERIFIED|fd36321 · Four security-monitor tests. Repeated denials and refund/reversal bursts produce private review signals. Actor and tenant isolation, time reset, suppression and redaction covered. No automated fraud decision.|
|93|08 Trust, Verification & Risk|Ödeme güvenliği ve uyuşmazlık yönetimi|İtiraz, kanıt ve çözüm süreci.|1|VERIFIED|4d84bd1 · documents.integration.test.ts. Wait fee dispute, evidence intervals, role redaction, recorded agreement and one-time posting. Human resolution only, no funds moved.|
|94|09 Driver & Vehicle Marketplace|Sürücü ilanları|İş arayan sürücü profilleri.|1|VERIFIED|a8a8f45 + fdab345 driver-profiles.spec.ts passed with PostgreSQL. Pilot-only opt-in, stored credentials and experience, city/license/years/date filters, explicit qualified application and revocation. Two DRV-01 unit tests cover partner visibility and missing qualifications.|
|95|09 Driver & Vehicle Marketplace|Sürücü arama ve filtreleme|Ehliyet, deneyim, konum ve müsaitlik filtresi.|1|VERIFIED|a8a8f45 + fdab345 driver-profiles.spec.ts passed with PostgreSQL. Pilot-only opt-in, stored credentials and experience, city/license/years/date filters, explicit qualified application and revocation. Two DRV-01 unit tests cover partner visibility and missing qualifications.|
|96|09 Driver & Vehicle Marketplace|Sürücü deneyim/ehliyet bilgisi|Yetkinlik ve belge bilgilerinin tutulması.|1|VERIFIED|a8a8f45 + fdab345 driver-profiles.spec.ts passed with PostgreSQL. Pilot-only opt-in, stored credentials and experience, city/license/years/date filters, explicit qualified application and revocation. Two DRV-01 unit tests cover partner visibility and missing qualifications.|
|97|09 Driver & Vehicle Marketplace|Sürücü müsaitlik takvimi|İşe uygun zaman aralıkları.|1|VERIFIED|4e3f95e DRV-01 covers consent and scoped profile availability dates. Tenant identifiers masked.|
|98|09 Driver & Vehicle Marketplace|Sürücü-şirket eşleştirme|İşveren ve sürücü eşleştirmesi.|1|VERIFIED|a8a8f45 + fdab345 driver-profiles.spec.ts passed with PostgreSQL. Pilot-only opt-in, stored credentials and experience, city/license/years/date filters, explicit qualified application and revocation. Two DRV-01 unit tests cover partner visibility and missing qualifications.|
|99|09 Driver & Vehicle Marketplace|İş başvurusu ve teklifleri|İş ilanına başvuru/iş teklifi akışı.|1|VERIFIED|4e3f95e DRV-01 shortlist to OFFERED and withdrawal. PostgreSQL rollback probe accepted offer then blocked revoked consent under transaction locks.|
|100|09 Driver & Vehicle Marketplace|Geçici sürücü bulma|Kısa süreli veya acil sürücü ihtiyacı.|1|VERIFIED|4e3f95e DRV-01 temporary availability must cover both endpoints. Unknown end excluded. Migration 58 applied locally.|
|101|09 Driver & Vehicle Marketplace|Araç kiralama ilanları|Araç/treyler kiralama ilanları.|1|PARTIAL|driver-marketplace.ts|
|102|09 Driver & Vehicle Marketplace|Araç/filo kapasitesi paylaşımı|Atıl kapasiteyi başka işletmelere açma.|1|PARTIAL|driver-marketplace.ts|
|103|09 Driver & Vehicle Marketplace|Sürücü performans geçmişi|İş geçmişi ve doğrulanmış performans.|1|PARTIAL|driver-marketplace.ts|
|104|10 Enterprise Logistics & Integrations|Çoklu kullanıcı ve rol yetkileri|Kullanıcı bazlı erişim ve yetki yönetimi.|1|VERIFIED|authorization.ts|
|105|10 Enterprise Logistics & Integrations|Şirket/şube yönetimi|Birden fazla şube ve tüzel yapı yönetimi.|1|PARTIAL|organization-management.ts|
|106|10 Enterprise Logistics & Integrations|Departman bazlı erişim|Operasyon, finans ve yönetim ayrımı.|1|VERIFIED|SEC03_MATRIX.tsv, integration.test.ts at 29ee1c9 and 18 direct permits checks at 86d28c1. Six roles tested against dispatch, financial export and team management.|
|107|10 Enterprise Logistics & Integrations|Çoklu filo yönetimi|Birden fazla filonun tek panelden yönetimi.|1|PARTIAL|organization-management.ts|
|108|10 Enterprise Logistics & Integrations|Kurumsal sevkiyat yönetimi|Yüksek hacimli kurumsal taşıma operasyonları.|1|PARTIAL|trips.ts|
|109|10 Enterprise Logistics & Integrations|Toplu yük/sipariş oluşturma|Dosya veya entegrasyonla toplu kayıt.|1|PARTIAL|data-portability.ts|
|110|10 Enterprise Logistics & Integrations|ERP entegrasyonu|Kurumsal kaynak planlama sistemleriyle bağlantı.|1|BLOCKED_EXTERNAL|openapi.ts|
|111|10 Enterprise Logistics & Integrations|API erişimi|Harici sistemler için kontrollü API.|1|PARTIAL|openapi.ts|
|112|10 Enterprise Logistics & Integrations|Kurumsal raporlama|Şirket ve şube bazında raporlar.|1|PARTIAL|operations-store.ts|
|113|10 Enterprise Logistics & Integrations|Operasyon panoları|Anlık KPI ve iş akışı panoları.|1|VERIFIED|413797b OPS-01 scoped priority counts and actions. Visible operations panel refreshes every 60s with distinct error and empty states.|
|114|10 Enterprise Logistics & Integrations|Audit log and activity history|Kullanıcı işlemlerinin, kritik değişikliklerin ve erişim hareketlerinin denetlenebilir kaydı.|1|VERIFIED|25f473e integration.test freight create, update and archive audit ordering, organization, request, failed login and access denial. Local records.|
|115|11 AI & Advanced Optimization|Akıllı fiyatlama|Piyasa, rota ve kapasiteye göre fiyat önerisi.|1|PARTIAL|re-intelligence.ts|
|116|11 AI & Advanced Optimization|Talep tahmini|Hat/bölge bazında yük talebi tahmini.|1|PARTIAL|re-intelligence.ts|
|117|11 AI & Advanced Optimization|Taşıma maliyeti tahmini|Sefer giderlerini önceden tahmin etme.|1|VERIFIED|cpie.ts|
|118|11 AI & Advanced Optimization|Yük/araç eşleştirme optimizasyonu|Çok kriterli eşleştirme optimizasyonu.|1|VERIFIED|86d28c1 · Matching hardening regression. Operational fit and lowest empty km both select the feasible 45 km approach over 120 km. Ineligible 5 km excluded, unknown remains null. Existing matching.integration covers origin-scoped road inputs. Fixture only.|
|119|11 AI & Advanced Optimization|Anomali/gecikme tespiti|Operasyon sapmalarını erken belirleme.|1|VERIFIED|413797b OPS-01 missed planned pickup escalates independently of acknowledged reminder. Repeated alerts deduplicated. Local rules.|
|120|11 AI & Advanced Optimization|Otomatik belge sınıflandırma|Belgeleri tür ve içeriklerine göre ayırma.|1|VERIFIED|bf22b16 extraction fixtures classify six multilingual document types, Turkish sender ambiguity and two false positives. Review required. No live OCR claim.|
|121|11 AI & Advanced Optimization|Operasyon karar destek asistanı|Veriye dayalı öneri ve açıklamalar.|1|VERIFIED|413797b OPS-01 scoped exception summary supplies reasons, priority, recommended action and citation. Driver access denied. Local rules with human confirmation.|
|122|12 Smart Truck Parking & Rest Optimization|Kamyon park haritası|Kamyon park alanlarını haritada gösterme.|2|DEFERRED|Gelecek genişleme|
|123|12 Smart Truck Parking & Rest Optimization|Gerçek zamanlı doluluk|Mevcut/son bilinen doluluk durumunu sunma.|2|DEFERRED|Gelecek genişleme|
|124|12 Smart Truck Parking & Rest Optimization|Varış anı doluluk tahmini|Tahmini varış saatindeki doluluğu öngörme.|2|DEFERRED|Gelecek genişleme|
|125|12 Smart Truck Parking & Rest Optimization|Park kapasitesi|Toplam kapasite ve boş yer bilgisini gösterme.|2|DEFERRED|Gelecek genişleme|
|126|12 Smart Truck Parking & Rest Optimization|Araç tipi uygunluğu|Çekici, tanker, dorse ve boyut uygunluğu.|2|DEFERRED|Gelecek genişleme|
|127|12 Smart Truck Parking & Rest Optimization|Güvenli park filtresi|Aydınlatma, güvenlik ve kontrollü alan filtreleri.|2|DEFERRED|Gelecek genişleme|
|128|12 Smart Truck Parking & Rest Optimization|Park yeri puanları|Sürücü değerlendirmeleri.|2|DEFERRED|Gelecek genişleme|
|129|12 Smart Truck Parking & Rest Optimization|Tesis olanakları|Duş, tuvalet, restoran, market vb.|2|DEFERRED|Gelecek genişleme|
|130|12 Smart Truck Parking & Rest Optimization|Park ücretleri|Ücret ve ödeme koşulları.|2|DEFERRED|Gelecek genişleme|
|131|12 Smart Truck Parking & Rest Optimization|Rota entegrasyonu|Güzergâh üzerindeki park alanlarını gösterme.|2|PARTIAL|live-data/service.ts|
|132|12 Smart Truck Parking & Rest Optimization|Alternatif park önerisi|Dolu/uygunsuz alana alternatif sunma.|2|DEFERRED|Gelecek genişleme|
|133|12 Smart Truck Parking & Rest Optimization|Park yerine ETA|Park noktasına tahmini varış zamanı.|2|DEFERRED|Gelecek genişleme|
|134|12 Smart Truck Parking & Rest Optimization|Rezervasyon|Destekleyen işletmelerde yer ayırma.|2|DEFERRED|Gelecek genişleme|
|135|12 Smart Truck Parking & Rest Optimization|Sürücü doluluk bildirimi|Giriş/çıkış ve doluluk bildirimi.|2|DEFERRED|Gelecek genişleme|
|136|12 Smart Truck Parking & Rest Optimization|Park geçmişi|Araç/sürücü park kayıtları.|2|DEFERRED|Gelecek genişleme|
|137|12 Smart Truck Parking & Rest Optimization|Akıllı mola planlama|Sürüş/dinlenme kurallarıyla mola planlama.|2|DEFERRED|Gelecek genişleme|
|138|12 Smart Truck Parking & Rest Optimization|Park maliyeti optimizasyonu|Ücret, mesafe ve zaman karşılaştırması.|2|DEFERRED|Gelecek genişleme|
|139|12 Smart Truck Parking & Rest Optimization|Doluluk bildirimleri|Doluluk değişimi uyarıları.|2|DEFERRED|Gelecek genişleme|
|140|12 Smart Truck Parking & Rest Optimization|Filo park analitiği|Filo park ve mola raporları.|2|DEFERRED|Gelecek genişleme|
|141|13 Fuel Intelligence & Cost Optimization|Bölgesel yakıt fiyatı haritası|Ülke, bölge ve şehir bazında fiyat görünümü.|2|DEFERRED|Gelecek genişleme|
|142|13 Fuel Intelligence & Cost Optimization|İstasyon bazında güncel fiyat|İstasyondaki pompa fiyatını gösterme.|2|DEFERRED|Gelecek genişleme|
|143|13 Fuel Intelligence & Cost Optimization|Fiyat kaynağı ve güncellik|Veri sağlayıcı ve son güncelleme zamanını gösterme.|2|PARTIAL|../test/ld07c-fuel-toll-gaps.unit.test.ts|
|144|13 Fuel Intelligence & Cost Optimization|Yakıt türü filtreleri|Diesel, benzin, HVO, LNG, CNG ve AdBlue.|2|DEFERRED|Gelecek genişleme|
|145|13 Fuel Intelligence & Cost Optimization|Ağır vasıta uyumlu istasyon filtresi|Kamyon erişimi ve uygun altyapı.|2|DEFERRED|Gelecek genişleme|
|146|13 Fuel Intelligence & Cost Optimization|Rota üzeri istasyon bulma|Planlı güzergâhta yakıt noktaları.|2|DEFERRED|Gelecek genişleme|
|147|13 Fuel Intelligence & Cost Optimization|Yakıt fiyatı karşılaştırma|Yakındaki/rota üzerindeki fiyatları kıyaslama.|2|PARTIAL|../test/ld07c-fuel-toll-gaps.unit.test.ts|
|148|13 Fuel Intelligence & Cost Optimization|Rota sapması hesabı|İstasyona uğramanın ek mesafesini hesaplama.|2|PARTIAL|../test/ld07c-fuel-toll-gaps.unit.test.ts|
|149|13 Fuel Intelligence & Cost Optimization|Net tasarruf hesabı|Fiyat farkı ile sapma maliyetini karşılaştırma.|2|PARTIAL|../test/ld07c-fuel-toll-gaps.unit.test.ts|
|150|13 Fuel Intelligence & Cost Optimization|Yakıt fiyatı geçmişi|İstasyon/bölge bazında tarihsel trend.|2|DEFERRED|Gelecek genişleme|
|151|13 Fuel Intelligence & Cost Optimization|Bölgesel fiyat karşılaştırması|Ülkeler ve bölgeler arası kıyaslama.|2|DEFERRED|Gelecek genişleme|
|152|13 Fuel Intelligence & Cost Optimization|Filo yakıt tüketimi|Araç/sürücü bazında tüketim görünümü.|2|DEFERRED|Gelecek genişleme|
|153|13 Fuel Intelligence & Cost Optimization|Filo yakıt maliyeti|Dönem ve sefer bazında yakıt gideri.|2|DEFERRED|Gelecek genişleme|
|154|13 Fuel Intelligence & Cost Optimization|Filo kartı/indirim entegrasyonu|Kurumsal yakıt kartı ve anlaşmalı fiyatlar.|2|DEFERRED|Gelecek genişleme|
|155|13 Fuel Intelligence & Cost Optimization|Yakıt alım geçmişi|Fiş, litre, fiyat ve istasyon kaydı.|2|DEFERRED|Gelecek genişleme|
|156|14 Toll, Vignette & Vehicle-Aware Routing|Ülke bazında vinyet hesabı|Zamana bağlı vinyet gereksinimi ve maliyeti.|2|DEFERRED|Gelecek genişleme|
|157|14 Toll, Vignette & Vehicle-Aware Routing|Mesafe bazlı kamyon toll hesabı|Rota ve araç sınıfına göre geçiş ücreti.|2|DEFERRED|Gelecek genişleme|
|158|14 Toll, Vignette & Vehicle-Aware Routing|Aks sayısı bazlı ücretlendirme|Aks sayısına göre sınıf ve ücret hesabı.|2|DEFERRED|Gelecek genişleme|
|159|14 Toll, Vignette & Vehicle-Aware Routing|Ağırlık bazlı ücretlendirme|Azami yüklü ağırlık sınıfına göre hesap.|2|DEFERRED|Gelecek genişleme|
|160|14 Toll, Vignette & Vehicle-Aware Routing|CO₂/emisyon sınıfı etkisi|Ücret tarifesindeki çevresel sınıf etkisi.|2|DEFERRED|Gelecek genişleme|
|161|14 Toll, Vignette & Vehicle-Aware Routing|Köprü/tünel/özel geçiş ücretleri|Özel ücretli altyapıların hesaba katılması.|2|PARTIAL|../test/ld07c-fuel-toll-gaps.unit.test.ts|
|162|14 Toll, Vignette & Vehicle-Aware Routing|Araç yüksekliği kısıtları|Yükseklik sınırlı yol ve geçitleri eleme.|2|DEFERRED|Gelecek genişleme|
|163|14 Toll, Vignette & Vehicle-Aware Routing|Araç genişliği/uzunluğu kısıtları|Boyut kısıtlarına göre rota uygunluğu.|2|DEFERRED|Gelecek genişleme|
|164|14 Toll, Vignette & Vehicle-Aware Routing|Ağırlık ve aks yükü kısıtları|Toplam ve aks yükü sınırlarını kontrol.|2|DEFERRED|Gelecek genişleme|
|165|14 Toll, Vignette & Vehicle-Aware Routing|ADR sınıfı uyumluluğu|Tehlikeli madde sınıfına göre yol uygunluğu.|2|DEFERRED|Gelecek genişleme|
|166|14 Toll, Vignette & Vehicle-Aware Routing|ADR tünel kısıtları|Tünel kategorisi ve yük kodu uyumu.|2|DEFERRED|Gelecek genişleme|
|167|14 Toll, Vignette & Vehicle-Aware Routing|Kamyon trafik yasakları|Ülke/bölge/saat bazlı yasaklar.|2|DEFERRED|Gelecek genişleme|
|168|14 Toll, Vignette & Vehicle-Aware Routing|Mevsimsel ve saatlik kısıtlar|Geçici, hafta sonu ve dönemsel kısıtlar.|2|DEFERRED|Gelecek genişleme|
|169|14 Toll, Vignette & Vehicle-Aware Routing|Ücretli/ücretsiz alternatif rotalar|Toll ve süre karşılaştırması.|2|DEFERRED|Gelecek genişleme|
|170|14 Toll, Vignette & Vehicle-Aware Routing|Araç profiline göre rota optimizasyonu|Yasal uygunluk, süre, yakıt ve toll birlikte.|2|PARTIAL|../test/ld02-custom-valhalla.unit.test.ts|
