# Sprint 11.5 · Araç, parsiyel yük ve çoklu taşıma

13 Aralık 2026 · Yerel uygulama raporu · Kısmi kabul · Sprint 12 başlamadı

## Sonuç

İki ayrı göndericinin iki farklı sözleşmesi, tek araç, dört durak ve tek gider defteri PostgreSQL üzerinde çalıştı. Kısmi teslimattan sonra yük araçta kaldı. Her teslim kendi ePOD kaydı ile kapandı. Özel uygulama ve tarayıcı demosu ayrı veri kullanır. Üretim veya gerçek ticari pilot onayı verilmedi. İstenen ASTRA 6.3 Medium ayarı bu çalışma ortamında seçilemedi. Çalışma GPT-6 oturumunda yürütüldü.

## Başlangıç ve sürüm izi

`sprint/11.5-multi-vehicle-consolidation` dalının tabanı `sprint/11.1-frontend-overhaul` üzerindeki `ff6a6964945a76559ebda1f39dff2ae3f810442b`. Tasarım onay kaydı, entegre `32928dffa3efa2955d708e1569232d7769a7ef74`, prototip `c646ee31a60b9dd01ccfe68792b2e5041ddbf565` ve Sprint 11 tabanı `18e207d` soy zincirinde doğrulandı. D:\FreightOS altındaki diğer dalın değişiklikleri korunmuştur.

`main` yerelde ve origin üzerinde `065dfd67712e26fcb4a6407306ac4c1862f4bec3`. skairipa08/FreightOS herkese açıktır. Uzak 11.1 tabanı yoktur. Uzak 08.5 ucundan 11.1'e kadar 35 yayımlanmamış commit bulunur. Önceki sprintleri ve kaynakları herkese açma onayı olmadan gönderim yapılmadı. PR, uzak CI, merge, dağıtım ve satın alma yoktur.

### Uygulama checkpoint'leri

Aşağıdaki 38 kontrol noktası uygulama sürümü `cbe833afb220967a6600df5a1674062458ec5472` ile biter. Taban ile uygulama arasında 101 dosya değişti. Devir ve sonuç belgeleri ayrı kaydedildi. Sonraki belgelerin SHA değerini `git rev-parse sprint/11.5-multi-vehicle-consolidation`, dosya listesini `git diff --name-status ff6a696..HEAD` verir.

```text
1512cf12b51f16477cd3c9923055f6aac899dd60 feat(catalog): seed traceable multi-vehicle records and Turkish technical reference
4f2fb1a2043f92dc4288ea1dc0beeed166ae207b feat(freight): persist shared plans and validate asset, package and handling requirements
e5da8627065075a5ca40d94899645528cf024dda feat(matching): check per-stop occupancy and search bounded orders with unit-safe CPIE
0aa2b14b19e012538310b0da35c9ee67fadc483a feat(dispatch): reserve and operate shared trips with scoped proof and ledger allocation
da885b3231bbbc2bba089e565ecdaf77d07a7783 feat(web): integrate multi-load planning, package editor, driver proof and isolated demo
ce50512a5225122e75ca0805bc073d046330fbf9 feat(cpie): price electric legs, check routed stops and reconcile recorded shares
6a31c9d6cbf90d7186f9fed33a856f4d2b50884c fix(finance): retain incompatible energy warning for electric assets without applicable inputs
2d26c3afe5d87b5578b67476199fe12aa9a6c5eb test(catalog): verify exported tables, joins and coverage by canonical digest
61f1243c165f462ac42c89e603a394832ad74a82 feat(cpie): apply fleet energy profiles to reviewed legs and reconcile trip estimates
4aa507109ae5b1dd55d6024ec9d6c5e8f57ea3b8 feat(planner): compare anchored job combinations and expose body, thermal and handling inputs
9a2d74069233637ca1dd93662f0eb4382b73b388 feat(documents): scope CMR drafts, revocable tracking and handling history to each booking
9b70f6acce2e4e1b6eca00d040f17b5bd3135d6f feat(dispatch): validate limited drawbar assignments and release unstarted trips without cancelling freight
c88e4695fd5a2be4a7b7c18e57f728c7ebf0bf89 feat(catalog): distinguish chassis allowances and legal mass across 30 scoped variants
41dc78fee2bdaeadd24d6ee2238d79c3fa25d5ae feat(routing): preserve reviewed costs and reserve time from the declared dispatch location
9b05d601495af77ea6f9bff2e5d5ffc4acfdae2b feat(web): show vehicle silhouettes, remaining space and country review requirements
77bf6e490eee928f2114623188d5ff4f940d95d0 checkpoint(11.5): preserve reviewed scenario ranking and paused handoff
084e4e729c1ebdc23db628a035c5e90fb0563df8 feat(dispatch): replay per-line custody and validate damage counts against proof
6cf1549761f6c628856d7cd315cf05be2802875b feat(dispatch): version the next vehicle commitment and check positioning separately
f1c30aa59895bf5b129cc71c213d6ae382789fe0 feat(cpie): expose tonne-kilometre utilization and time-normalized returns
21c48515988193824cd505e0ce1289451d764dc6 feat(marketplace): screen scoped open freight around fixed manifest stops
a776224e17d78ef3a126edacbce78fc20f2e6450 feat(dispatch): reschedule interrupted stops and guard per-stop delivery evidence
bcf7a2f4fa2745113f0e7dbd8c1cafd0fe6efca1 feat(catalog): source Toyota pickup and compact van variants and guard hybrid onboarding
58d76ebc98af7b64d4f8f6102ca775871bfe2441 feat(routing): screen French, Dutch, Belgian and Polish toll scope with localized warnings
9530822d0628e3522e20e933b452e32b98680182 feat(matching): bound floor placement and exclude advisory routes from pricing
d657d331eb0322892869436c0a7518f6acb64a78 feat(cpie): project remaining verified legs until actual custody or timing diverges
a82ee147fee643567ae9cd9c040f58e1d38673fb docs(sprint-11.5): record tested revision, acceptance gaps and handoff
dbe5ba0e30642b02027022ff934ced863d44193b feat(manifest): recheck remaining legs from dispatch position without changing approved costs
ecc08c82da3ff3d8ffb2cd71f149fbb8e6b94126 feat(cpie): allocate common costs by verified planned tonne-km or weight
3bf027d2e174bf62ad412522fe7956610c5e55f7 docs: record Sprint 11.5 allocation and remaining route verification
aa02b7ffb5872c9fa5886a75a04645f851c34641 feat(manifest): rank equivalent final deliveries by daily profit or utilisation
9517f1972d4a14e7aaccfec34a1f6243c69dbb92 docs: record comparison eligibility and targeted checks
fb88cc334d646b3a5c18444a5b321c270eaf566e fix(manifest): constrain insertion searches to free driver and vehicle intervals
386863e73f485f34b2fcdc66713defda966b93b2 docs: record insertion reservation regression results
b164d52658a56fa2a89523880639ad4d60242ffb feat(manifest): persist versioned insertion evidence without copying marketplace text
3ca3a61dba094277f457aec4a2bd3e06c9e12976 docs: record candidate scan persistence checks
d8dcacaef20d216eba4554bbb70287a89dc4d364 fix(manifest): exclude planning evidence from booking history and public tracking
e77181501bb028277dd47819b117aacd07987dee docs: record private browser and tracking regression results
cbe833afb220967a6600df5a1674062458ec5472 feat(manifest): retain per-attempt damage and shortage history
```

## Kaynak ve araştırma

[Kalıcı klasör](../kaynaklar/FreightOS_MultiVehicle_Database_v1_0/) içinde README.md, database.json, vehicle_families.json, vehicle_variants.json, body_configurations.json, class_ranges.json, consumption_profiles.json, consumption_points.json, energy_observations.json, sources.json, rules.json, coverage.json, validate.py, report.py ve [Türkçe teknik rapor](../kaynaklar/FreightOS_MultiVehicle_Database_v1_0/FreightOS_MultiVehicle_Veritabani_ve_Algoritma_Raporu_v1_0.pdf) sürüm kontrolündedir. Dört sayfa metin çıkarımı ve görsel inceleme yapıldı. Raporu üretmek için dizinde Python, ReportLab ve Windows Arial ile `python report.py` kullanılır.

| Kayıt | Adet | Sınır |
|---|---:|---|
| Aday aile | 129 U | Araştırma dizini, doğrulanmış araç veya pazar payı anlamına gelmez |
| Teknik varyant | 35 A | 18 VAN, 12 RIGID, 4 TRACTOR ve 1 TRAILER. Yalnız kaynaklı alanlar |
| Gözlem | 29 | 6 A, 7 B, 16 U karantina |
| Sınıf aralığı | 8 C | Varsayılan tüketim değildir |
| Profil | 5 C | 30 bağlı nokta, ağır vasıta senaryosu |
| Toplam | 206 | 41 A, 7 B, 13 C, 145 U. Gövde görünümleri ve eğri noktaları yeniden sayılmaz |

21 teknik kaynak grubu ve [12 kural bağlantısı](../kaynaklar/FreightOS_MultiVehicle_Database_v1_0/rules.json). Varyantlarda Ford 12, Ford Trucks 7, FUSO 8, Isuzu, Renault ve Schmitz birer kayıt. Toyota 5 kayıt. 16 dizel, 12 elektrikli, 3 hibrit, 4 enerji alanı belirsiz. 24 TR, 8 EU, 1 FR ve iki pazar belirsiz. Tekil model yılı 35 kayıtta da belirsiz. [Kaynaklar](../kaynaklar/FreightOS_MultiVehicle_Database_v1_0/sources.json) ile [kapsam](../kaynaklar/FreightOS_MultiVehicle_Database_v1_0/coverage.json) birlikte değerlendirilmelidir. [FUSO eCanter](https://www.fuso-trucks.com/product/ecanter/7-49-tonnes-e/) M paketinde tablo ve açıklama tutarsız olduğundan kapasite kullanılmadı. [Ford Trucks 1833 DC](https://media.fordtrucks.com.tr/Uploads/vehicles-document/FORD_1833_DC_EU6_TR.pdf) teknik kütle ile yasal toplamı ayrı bildirir. Şasi payı bitmiş araç istiabı olarak taşınmaz. [Hilux](https://www.toyota.com.tr/content/dam/toyota/nmsc/turkey/cars/e-brosur/hilux/Toyota-Hilux-Teknik-Ozellikler-ve-Donanim-Tablosu.pdf) ve [Proace City Cargo](https://www.toyota.com.tr/content/dam/toyota/nmsc/turkey/cars/e-brosur/proace-city-cargo/Proace-City-Cargo-Teknik-ve-Donanim-Ozellikleri.pdf) için yürür kütle ve sürücü hariç istiap beyanı ayrı tutulur. Üretici dosyaları dağıtılmaz. CPIE v0.2 yerel okuma kopyası Git dışında kaldı.

## Yerel çalışma

Node 24.23.0 ve pnpm 9.1.0, yerel PostgreSQL, geliştirme ve test için farklı adresler kullanın. .env.example dosyasındaki değişkenleri ortamda doldurun. DATABASE_URL geliştirme içindir. TEST_DATABASE_URL yalnız localhost üzerindeki ayrı freightos_test veritabanına bağlanır. DEV_SEED_PASSWORD en az 16 karakterlik yerel geçici bir değer olmalıdır. Canlı servis anahtarları gerekmez.

```sh
pnpm install --frozen-lockfile
pnpm build
python kaynaklar/FreightOS_MultiVehicle_Database_v1_0/validate.py
node apps/api/dist/catalog-cli.js check-seed
pnpm db:migrate
pnpm db:seed
pnpm catalog:seed
pnpm dev
```

[İçe aktarıcı](../apps/api/src/catalog-starter.ts) tekil kaynak/anahtar, tip ve bağlantı denetimini yapar. [Kayıt işlemi](../apps/api/src/catalog-import.ts) kaynak grubu başına işlem, içerik özeti ve revizyon kullanır. Aynı sürümü tekrar vermek şirket ruhsatını veya ölçümünü güncellemez. Hatalı grubu düzeltmek için önceki revizyonu saklayıp yeni sürüm girin. PostgreSQL kurulumunda `202612160001_consolidation` ve `202612160002_tracking_scope` eklendi. 17 geçişin boş şemaya kurulumu ile eski tek yüklü seferin korunması ayrı denetlendi.

### Uygulama akışları

* Demo için `/app/jobs` üzerinde taşıyıcı rolünde DEMO 124 panelvanı seçin. Bursa A ve Gemlik B birlikte 1.000 kg eder. Nilüfer C çakışan sırada sığmaz. Bir iş ile iki işi karşılaştırın. Kapasite ayırın, kontrol notu girin, sevk edin, iki alım ve iki teslim kaydedin. Demo sağlayıcısı sentetiktir. İlan ekranı `/app/listings`, arama `/app/marketplace`.
* Özel alan `/private-workspace` üzerinden oturum ve marketplacePilot yetkisi gerektirir. Genel geliştirme hesaplarında pilot varsayılmaz. [Tarayıcı testi](../tests/backend/consolidation.spec.ts) yerel test ortamında geçici hesaplarla pilot verisini kurar. [API testi](../apps/api/test/consolidation.integration.test.ts) ayrı göndericilerle ilan, yayım, taşıyıcı teklifi, seçim, karşılıklı onay, kapasite ve finansı doğrular.
* Filo ekranında araç tipi, taşıma alanı ve ruhsatı kaydedin. Finans profilinde araca özgü tüketim eğrisi oluşturun. Gönderici paket adedi, ölçü, ağırlık, süre ve paylaşım izniyle LTL ilanı yayımlar. Taşıyıcı ve gönderici işi kesinleştirdikten sonra taşıyıcı OWNER veya ADMIN `?organization=<id>&view=marketJobs` görünümünde planı oluşturur. Yol kontrolü ayrıca başlatılır. Onay seferi oluşturur. Durak alım ve teslimleri plan içinden yapılır. Taslakta **Ek yük ara** ile görünen ilanları inceleyin. İlan bağlantısı pazaryerindeki ayrıntıyı açar. İş karşılıklı onaylandığında yeni bir taslakta seçilebilir. CMR taslağı ve 24 saatlik iptal edilebilir takip bağlantısı gönderi bazındadır. Gelir ve gideri Finans ekranında aynı sefer ve vergi esasıyla kaydedin. Kapandıktan sonra dağıtım notunu ve farkı doğrulayın.

### API ve algoritmalar

[ADR](adr/ADR-011-5-multi-consignment.md) ve [tipler](../packages/contracts/src/consolidation.ts) geçerlidir. NestJS `/api/v1/manifests` GET ile sayfalanır, POST ile taslak oluşturur. `POST /:id/roads` yol denetimi, `POST /:id` sürümlü eylem içindir. RESERVE, RELEASE, CONFIRM, UNASSIGN, DISPATCH, STOP, RESCHEDULE, CLOSE ve RECONCILE desteklenir. Atama iptalinde başlamamış, belge ve defter engeli olmayan sefer kapatılır, takip iptal edilir, sözleşmeler korunur. PlanBooking ilişki, SharedPlan karar görüntüsü, PlanEvent değişmez olay geçmişidir. Eski Trip bağlantısı ilk işi tutar. Gönderici yalnız kendi adet ve durumlarını alır.

[Arama](../packages/matching/src/consolidation.ts) tek araçta 1–5 onaylı işi, en fazla 10 durakta değerlendirir. Teslimden önce alım zorunludur. Öncelik erken kapanan pencerelerdedir. Varsayılan 192, sert sınır 512 tam sıradır. İlk işi koruyan en fazla 16 alt küme için ayrı ayrı en fazla 24 sıra incelenir. Üç alternatif tutulur. Karşılaştırılabilir maliyet, yol km, bitiş ve deterministik kimlik sırası kullanılır. Aynı iş kümesinde gelir sabittir. Bilinmeyen maliyet kazanç üstünlüğü sağlamaz. Teklif saatleri sabittir. Elle değişen sıra aynı doğrulamadan geçer. Kısmi tarama genel optimum değildir.

Fiili hareketlerin kaynağı operatördür. [Durak ve yük hesabı](../apps/api/src/manifest-execution.ts) olay sürüm sırasını kullanır. Kısmi veya reddedilen işlemde açık satırlar aynı durakta kalır. Yetkili kullanıcı kontrol gerekçesiyle aynı konumda yeni saat belirleyebilir. Sonraki sabit durağa zaman kalmazsa işlem reddedilir. Gerekirse sefer bitişi araç ve sürücü çakışması denetlenerek uzatılır. Yalnız ilgili gönderici yeni zamanı görür. ePOD yalnız açık teslim durağında kalan adet üzerinden düzenlenir. İlk ekonomik senaryo değişmeden saklanır.

Taban araması en çok 48 dikdörtgeni büyükten küçüğe işler. İzin verilen yönleri deneyerek aynı sıraya veya boş bir sıraya yerleştirir. Bulunan yerleşimde tam genişlikte kalan uzunluk gösterilir. Bir yerleşimin bulunamaması, tek başına kesin ret gerekçesi değildir. İstiflenemeyen iki paketin her yön bileşiminde hem en hem boy toplamının sınırı aşması kesin ret sebebidir. Boşluk eğrileri, teker davlumbazı, bağlantı noktaları ve indirme erişimi operatör kontrolündedir.

Her olayda ağırlık, hacim, palet, taban, kapı, yön, sıcaklık, ekipman ve paylaşım kontrolü yapılır. Dingil toplamı tek tek yük dağılımını kanıtlamaz. Hafif bağlantı için aynı kayıt referansı, iki dara, dingil değerleri, ölçüler, azami çekme ve birleşik sınır gerekir. Yük yalnız römorkta tutulur. Römorklu hafif araç için otomatik rota ve maliyet kapalıdır.

`GET /manifests/:id/candidates` yalnız taşıyıcının erişebildiği açık LTL ilanlarında çalışır. İlk 20 ilan, ilan başına en fazla 45 ekleme sırası, arama döngüsünde 350 ms sınırı vardır. Mevcut durak sırası korunur. Rotasız ön kontrol, ek alım ve teslimin olası sıra numaralarını gösterir. İlan fiyatı taahhüt değildir. Sorgu teklif, tahsis veya rezervasyon oluşturmaz.

Aynı aracın sıradaki PLANNED seferi kimlik, sürüm, çıkış ve konumla plana bağlanır. Sonraki sefer eklenir veya kaldırılırsa eski taslak yeniden hesaplanmalıdır. Son teslimden sonraki boş yaklaşım kalan sağlayıcı bütçesiyle ayrı sorgulanır. Şehir düzeyi veri ve doğrulanamayan varış koşulludur. Sonraki işe ait yaklaşım ve gelir bu seferin hesabına katılmaz.

Yol denetimi bir seçili sıra için en fazla 10 RoutingService çağrısı başlatır. 20 saniyeden sonra yeni bacak başlatılmaz. Gerçek sağlayıcı alt istekleri mevcut kota, zaman aşımı ve önbelleğe tabidir. Yeniden kontrol aralığı 30 saniyedir. 15 dakikalık canlı sonuç geçerliliği ve ayrı 15 dakikalık tahsis süresi vardır. Geçiş çakışması ve vergi belirsizliği kesin fiyatı engeller. Adres ve çıkış zamanı girilirse boş yaklaşım zaman aralığına dahildir. Bilinmeyen konuma km atanmaz.

[CPIE](../packages/cpie/src/shared.ts) yük kg ekseninde enterpolasyon yapar. Her kesimde tüketim, ek enerji, şarj verimi, enerji fiyatı ve geçiş ayrıdır. Diğer km gideri, sefer sabiti ve hizmet toplamı açık senaryo girdileridir. Varsayılan gider dağıtımı kg oranına dayanır. Planlanan ton-km seçilirse her gönderinin yalnız araçta bulunduğu doğrulanmış kesimlerdeki taşıma işi kullanılır. Boş yaklaşım dahil ortak gider en büyük kalan yöntemiyle kuruş düzeyinde dağıtılır. Testte 10,01 tutar 4,29 ve 5,72 olarak paylaşıldı. Eksik kanıt, yük uyuşmazlığı veya sıfır payda tüm tutarı dağıtılmamış bırakır ve mutabakatı engeller. Kayıt seti değişirse yeni mutabakat gerekir. Eşdeğer, güncel ve doğrulanmış yol denetimleri aynı sayfadaki taslaklar arasında karşılaştırılabilir. CPIE senaryosunda hedef kaydedilir. Karşılaştırma net kâr, 24 saatlik kâr veya ton-km kullanımını en yükseğe, boş km veya toplam km değerini en düşüğe sıralar. Son sözleşmesi ilk işin tesliminden farklı olan seçenekler aynı adreste olsalar bile ayrı tutulur. Seçili ölçütü eksik olan planlar sıra almaz. Fark her zaman ilk işin kârına göredir. Temel seçenek ölçülemediyse fark boş kalır. Sıralamaya yalnız yol, maliyet ve zaman kontrollerinden geçen karşılaştırılabilir taslaklar girer. Bu yol canlı sağlayıcıyla sınanmadı.

[Kalan kesim hesabı](../packages/cpie/src/shared.ts) son tamamlanmış duraktan sonraki doğrulanmış kesimlerin km, yol süresi ve enerji, geçiş ve km bazlı giderlerini toplar. Sefer sabiti ve hizmet toplamı ikinci kez eklenmez. Testte ikinci bacak için 24 enerji, 2 geçiş ve 10 km gideri ile toplam 36 bulunur. Değişen zaman, açık istisna veya fiili yük farkı kalan tahmini kapatır. GPS ölçümü değildir.

Özel ekranda **Kalan yolu denetle** ile şehir, ülke, adres ve UTC çıkış saati girilir. Çalışan seferde `POST /:id/roads` sürüm ve çıkış noktasını alır. Yeni sonuç ayrı olaydır. Onaylı plan, durak sırası ve defter korunur. Yeni durak hareketi veya 15 dakika sonunda yeniden denetim gerekir. İki alım sonrası 1.000 kg ve iki kalan teslim doğrulandı. Kapalı sağlayıcıda mesafe ve maliyet boş kaldı. Eski sürüm, farklı şirket ve kesintili durak reddedildi.

## Uygulama kapsamı

| Alan | Yerel kanıt | Doğrulama sınırı |
|---|---|---|
| [Katalog](../apps/api/src/catalog-starter.ts) | Veritabanı aktarımı, Toyota ve Ford seçimi, hibrit uyumsuzluğu | 129 aday ailede teknik kapsam iddiası yok |
| [Filo](../apps/web/src/features/private-workspace/fleet.tsx) ve [paketler](../apps/web/src/features/private-workspace/cargo-fields.tsx) | Panelvan ve rijit, hafif bağlantı, farklı satırlar | Aracın ruhsatı, gerçek boş kütle, aks yükü ve soğutma saha kontrolü gerektirir |
| [Eşleştirme](../packages/matching/src/consolidation.ts) ve [sevk](../apps/api/src/manifest.ts) | Sınırlandırılmış sıra araması, açık ilan ekleme, yarış, yeni deneme | Açık adaylar için ticari karar verilmez. Aday taraması genel filo optimizasyonu yapmaz |
| [Yol](../packages/routing/src/commercial.ts) ve [CPIE](../packages/cpie/src/shared.ts) | Ülke ve araç eşikleri, enerji birimleri, sentetik fiyat ve ton-km testleri | Yol servisi devre dışı testi yapıldı. Canlı ücret kapsaması, şarj ve menzil doğrulanmadı |
| [Teslim](../apps/api/src/epod.ts) ve [izleme](../apps/api/src/documents.ts) | Süreli bağlantı, taraf ayrımı, teslim kanıtı, kısmi teslim, ret | Operatör kaydı, canlı GPS ve hukuki sertifika yok |
| [Özel arayüz](../apps/web/src/features/private-workspace/manifest-planner.tsx) ve [demo](../apps/web/src/features/demo-workspace/manifest.ts) | PostgreSQL ile özel sefer, demo ile izole senaryo | Tekil gerçek operasyon veya kamuya açık pilot onayı yok |

## Doğrulama kaydı

Yerel PostgreSQL 17.12 yalnız döngü arabiriminde, ayrı test dizininde kullanıldı. Docker motoru erişilebilir değildi. PostGIS yoktu. CI uzantı zorunluluğu korunmuştur. Prisma indirme sertifika hatası nedeniyle mevcut 6.19.3 motorları ortam değişkenleriyle kullanıldı. Uygulama bağımlılığı ve kilit dosyası değişmedi.

| Komut | Kanıt |
|---|---|
| `pnpm build` | 7 görev başarılı |
| `pnpm typecheck` | 12 görev başarılı |
| `pnpm lint` | 0 hata, TanStack Table için mevcut iki uyarı |
| `pnpm test` | 88 geçti |
| `pnpm test:migration` | Temiz kurulum ve yükseltme geçti. Son şemada iki yeni migration dahil |
| `pnpm test:integration` | 11 dosyada 44 geçti, boş test veritabanında gerçek seed ile |
| Katalog | Doğrulama ve gerçek aktarım aynı sonucu verdi. 206 işlendi, 190 kabul, 16 karantina, 0 tekrar. İkinci aktarım 21/21 grubu atladı |
| `pnpm test:e2e` | d657d33 ve bcf7a2f sürümlerinde 25/25 geçti. Önceki koşuda rota ekranından CPIE aktarımı zaman aşımından sonra tek başına geçti |
| `pnpm test:e2e:backend` | d657d33, bcf7a2f ve a776224 üzerinde 8/8 tek koşuda geçti. İlk denemelerdeki belge ve pazaryeri zaman aşımları bu koşuda tekrarlanmadı |
| Erişilebilirlik | Planlayıcıda kapsamlı olmayan Axe WCAG 2.1 A/AA taraması özel alan ve demoda geçti. 1440, 1280, 820 ve 390 piksel, iki tema ve üç dil farklı senaryolarda denendi |

Geçiş denetimi bcf7a2f sürümünde tamamlandı. Sonraki üç kontrol noktası şema ve seed verisini değiştirmedi. Son test veritabanı da 17 geçişi sıfırdan uyguladı. Gizli bilgi ve hassas dosya adı denetimi 11.5 geçmişinde eşleşme bulmadı. Yayımlanmamış eski geçmişteki üç test girdisi ayrıca incelendi.

İlk entegrasyon ve özel tarayıcı komutları geçici seed parolası olmadığı için testlere ulaşmadı. Test ortamı değişkeni tanımlandı. Kayıt çağrısındaki tekil HTTP 500 tekrar etmedi. Demo rol geçişindeki çift yönlendirme ile katalog alanındaki React anahtar çakışması giderildi. Elektrikliye geçirilen araçta eski dizel profilinin uyarısı geri getirildi. Beş kasalık sıra testinde 4,5 m² tabanın yetmediği doğrulandı, uzun kasayla aynı sıra geçti. Gönderiye ait geçmiş görünümü tip denetiminde ilan yerine taşıma işine bağlandı. Sonuçlar bağımsız denemeleri toplamaz. Büyük performans koşuları yapılmadı. `DEFERRED_LOCAL_BENCHMARK` korunur.

### Kabul matrisi

| No. | Kanıt ve durum |
|---|---|
| 1 | Mevcut FTL, çekici-dorse, dönüş ve rol regresyonları geçti. Yeni saha kanıtı yok |
| 2 | Panelvan API ve rijit kamyon tarayıcı akışı geçti. Hafif römork pozitif ve negatif kapasite, tahsis ve yeniden atama geçti. Gerçek yol fiyatı bekliyor |
| 3–4 | 600 + 400 kg ile 9 m³ kabul, ek 100 kg ve hacim aşımı ret. 600 kg teslimden sonra 700 kg alım kabul. Hatalı sıra engellendi |
| 5–6 | Kapı, taban, sıcaklık, ayırma, münhasırlık ve belirsiz ADR testleri geçti. Üç boyutlu yerleşim veya gerçek aks dağılımı doğrulanmaz |
| 7 | Sabit sıra, sonraki iş zamanı, aynı konumdaki alımlar, sınırlı süreler ve belirsiz geçmiş test edildi. Sonraki seferin eklenmesi veya iptali eski taslağı geçersiz kıldı. Tüm sürücü takvimi ve transit rejimleri eksik |
| 8 | 100 km sentetik testte 10 L ve 22 kWh. Uyumsuz birim, destek dışı eğri ve eksik şarj girdisi engellendi |
| 9 | Kasa eşleşmesi, kayıtlı teknik bilgiler, yeniden içe alma ve tarihçe sınandı. Tüm varyantlar saha doğrulamalı değil |
| 10 | İki bacakta 44 enerji, 20 km gideri, 4 geçiş, 8 sefer ve hizmet, 160 gelir ve 84 kâr. 12 saatte 168/24 saat kâr, %50 ton-km kullanımı ve 76/ton maliyet. Gerçek defter testinde 50 EUR tutar 30/20 paylaştırıldı. 219 EUR kayıt ile 220 EUR anlaşma arasında −1 EUR fark |
| 11 | Kontrollü kesimlerde kısa sıra bulundu. Beş iş, araçtaki yük, süre, sabit sıra ve tarama sınırı testleri geçti. Canlı alternatifler ve çoklu hedef seçimi kısmi |
| 12 | Kapalı sağlayıcıda tüm km null. Mevcut sağlayıcı, zaman ve önbellek testleri kontrollü. Gerçek sağlayıcı ve ücret doğrulaması yok |
| 13 | Eşzamanlı yarışta bir 201 ve bir 409. Süre sonu, serbest bırakma, eski sürüm, tekrar onay, iptal ve başka şirket retleri geçti |
| 14 | İki gönderici, iki iş, dört durak, iki ayrı teslim, kısmi teslimde 700 kg araçta, ret sonrasında 400 kg araçta, ertesi gün yeniden deneme, kapanmış durakta ePOD reddi ve defter mutabakatı geçti. Özel tarayıcıda yenileme, CMR, takip, mobil ePOD ve kapanış ayrıca geçti |
| 15–16 | Eski seferin korunması, tekil kaynak, şirket sınırı, VIEWER, belge karantinası ve iptal edilen link testleri geçti. Bir gönderici diğerinin CMR kaydına ulaşamadı. Takip diğer teslimi içermedi |
| 17 | Türkçe özel kamyon, İngilizce demo, Almanca mobil karşılaştırma geçti. Tam dil × cihaz × tema matrisi açık |

İlgili kanıtlar [birim](../apps/api/test/consolidation.unit.test.ts), [PostgreSQL](../apps/api/test/consolidation.integration.test.ts), [demo](../tests/e2e/consolidation.spec.ts) ve [özel tarayıcı](../tests/backend/consolidation.spec.ts) dosyalarında bulunur.

### Ekran kanıtı

[10 görüntü](screenshots/sprint-11.5/) uygulamanın farklı kontrol noktalarından alınmıştır. 01 kapasite reddi, 02 dört durak ve demo ekonomisi, 03 yoldaki yük, 04 mobil ePOD, 05 açık tema, 06 koli satırları, 07 filtre ve ilan, 08 koşullu eşleşme, 09 özel filo kataloğu, 10 özel rijit sefer karşılaştırması. 01–08 sentetik demo, 09–10 yerel PostgreSQL test verisidir. Geçerli bir canlı yol geometrisi olmadığı için harita çizilmedi. Sonraki ayrıntı ve alan eklemelerinden önce alınan görüntüler tekrar üretilmedi.

## Kabul kararı

Son sıralama değişikliğinde sözleşme ve API derlemeleri, web tip kontrolü ve 10/10 konsolidasyon birim testi geçti. Tarayıcı testi tekrarlanmadı. Önceki ecc08c8 sürümünde derleme, tip kontrolü, 88 birim testi, 10 odaklı API testi ve consolidation.spec.ts için 3 demo ve 1 özel tarayıcı testi geçti. Lint iki mevcut uyarı verdi. Test kümeleri örtüşür. Tam entegrasyon ve tarayıcı paketleri önceki sürümde çalıştırıldı. Son değişikliklerden sonra süreyi kısaltmak için tekrarlanmadı. Canlı pilot ve CI doğrulanmadı.

Ek yük önerileri sürücü, araç ve römorkun ortak boş zaman aralığıyla sınırlıdır. Açık seferler, geçerli rezervasyonlar ve mevcut yük atamaları kontrol edilir. API derlemesi ve PostgreSQL üzerinde consolidation.integration.test.js geçti. Aynı taslak için tarama rezervasyondan önce 200, çakışan rezervasyon sırasında 409, serbest bırakılınca 200 döndü. Yerel test veritabanı durduruldu.

Özel ekrandaki Ek yük ara işlemi sürümlü POST ile taramayı kaydeder. GET önizlemesi planı değiştirmez. POST /manifests/:id/candidates tarama zamanı, algoritma, sınırlar, sabit sıra, aday kimlikleri, sürümler ve sonuçları PlanEvent içinde tutar. Listeye yalnız son olay taramaysa sayı ve zaman özeti döner. Ayrıntılar yeniden yetkili tarama gerektirir. Sözleşme ve API derlemeleri, web tip kontrolü ve PostgreSQL konsolidasyon testi geçti. Farklı şirket 404, eski sürüm 409 döndürdü. Tarayıcı sonucu aşağıdadır.

Gönderi geçmişi ve alıcı takibi, tarama ve rota kayıtlarını fiziksel hareketlerden ayırır. İlk özel tarayıcı koşusu onaydan sonra zaman aşımına uğradı. Ortak olay okuyucusu düzeltildikten sonra API ve web derlemesi, PostgreSQL entegrasyonu ve pnpm test:e2e:backend consolidation.spec.ts geçti. Yenilemede tarama özeti ve günlük kâr tercihi, CMR, takip bağlantısı, mobil teslim, kapanış ve Axe kontrol edildi. Sevk öncesi takip PLANNED döndürdü.

Durak denemelerinde beklenen, işlenen, kalan, hasarlı ve eksik adetler ayrı gösterilir. Son değişiklik için sözleşme, eşleştirme ve API derlemesi ile web tip kontrolü geçti. Yeni testler çalıştırılmadı. Kullanıcı talebiyle ek geliştirme ve testler durduruldu. Görev mevcut haliyle kapatıldı, sprint kabulü kısmi kaldı.

## Açık kabul işleri

* Dış doğrulama için lisanslı kamyon sağlayıcısı, saat ve tarife kapsama verisi, PostGIS CI ve önceki sprintlerin yayın kararı gerekir. Gerçek sürücü geçmişi, takograf, saha kalibrasyonu, tarama altyapısı ve operasyonel pilot kanıtı yoktur.
* Veritabanı ilk sürümdür. Markalar, eski nesiller, pikap ve minivanlar, kasa dönüşümleri, VECTO ve yüklü hafif ticari tüketim eğrileri eksiktir. Araç başına yasal yeterlilik doğrulanmış sayılmaz. Ülke bilgileri yalnız ön incelemedir. [ASFA](https://www.autoroutes.fr/fr/classification-des-vehicules.htm) için yükseklik ve dingil, [Viapass](https://www.viapass.be/en/faqs-and-resources/faqs/) için N1/BC istisnası, [Polonya](https://etoll.gov.pl/en/news/changes-to-the-e-toll-as-of-1-february-2026/) için katar kütlesi, [Hollanda](https://www.vrachtwagenheffing.nl/en/for-whom-and-why) için N2/N3 incelemesi TR, DE ve AT kontrollerine eklenmiştir. Tutar veya muafiyet garantisi verilmez. AETR, kabotaj, özel geçişler ve yerel istisnalar için tam mevzuat motoru yoktur.
* Açık ilan taraması bir taslağa tek ek iş önerebilir. Sonraki iş için canlı sağlayıcıyla konum ve zaman doğrulaması, tüm alternatiflerin canlı ücretlerle yeniden sıralanması, birden fazla hedefi aynı anda ağırlıklandırma ve sefer sırasında otomatik durak değişimi tamamlanmadı. İş kabulü, teklif, mali ödeme ve sevk otomatik değildir.
* Araçta kalan, alımı ve teslimi yapılan miktarlar ile alım ve teslimdeki hasar adedi paket satırından izlenir. Hasar adedi teslim kanıtıyla eşleşmelidir. Kalan miktar aynı durakta açık kalır. Reddedilen yükü başka bir konuma taşıma, ayrı sürücü rolü, kapsamlı hasar dökümü ve kalibrasyon geri beslemesi açık. Ortak gider senaryosu bütün şirket muhasebe kurallarını kendiliğinden türetmez. Gönderiye özel doğrudan masraflar ayrıca ayrıştırılmıyor. Tek fatura için gönderi bazlı otomatik yasal mutabakat yoktur.
* Sprint 11.1 görsel borcu sürüyor. Özellikle genel bakış risk ayrıntıları, hızlı arama ve komutlar, kompakt dönüş yükü satırları, harita öncelikli rota düzeni, sabit/değişken gider ayrımı ve CMR sunumu açık. Bazı teknik durum kodları ham görünür. Pilotun mevcut dar kapsamı değişmedi.
