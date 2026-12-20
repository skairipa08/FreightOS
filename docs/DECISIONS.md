# Architecture decisions

## Sprint 11.5.3 · 2026-12-13

Exercise the native disclosure through its visible summary. Keep costs collapsed by default and scope assertions to the opened comparison. Stop launcher-owned processes before a Windows production build to release Prisma's DLL and reserve port 3001 for isolated browser tests. Preserve the sprint graph for a single reviewed integration after approval.

## Sprint 04 · 8 Aralık 2026

- Profil alanları User, şirket tercihleri Organization üzerinde tutulur. Sprint 03 satırları varsayılan ve nullable alanlarla korunur.
- Kayıt ve parola kurtarmada uygunluk sonucundan bağımsız kabul yanıtı verilir. Bekleyen bağlantılar amaç bazlı ve özetlenmiş halde tutulur. Yerel teslim için depo dışı dosya posta kutusu kullanılır.
- Admin yalnızca Dispatcher ve Viewer rollerini verir ve bu rollerdeki üyeleri yönetir. Owner yönetimi ve Owner devri ekip API'si üzerinden yapılamaz.
- Private GitHub deposunda `main` kararlı Sprint 03 commit'ini izler. Sprint 04 değişiklikleri PR ile incelemeye açılır. Geliştirici davetleri ayrıca yetkilendirilir.

## Sprint 03 · 8 Aralık 2026

- NestJS 11 modüler monolit ve PostgreSQL 17 seçildi. Prisma 6.19.3, kullanılan CommonJS/TypeScript düzeni ve PostgreSQL sorguları ile doğrulandı. Prisma yapılandırma zincirindeki iki güvenlik düzeltmesi için pnpm override'ları sürüme özel uygulandı.
- Paylaşılması gereken sözleşmeler `@freightos/contracts` paketinde birleşir. İstek doğrulama, OpenAPI ve istemci yanıt doğrulaması aynı Zod şemalarına dayanır. Web istemcisi yalnızca özel çalışma alanında yüklenir.
- Opaque oturum çerezinin 32 baytlık rastgele anahtarı yalnızca tarayıcıya verilir. PostgreSQL'de SHA-256 özeti saklanır. Argon2id parola doğrulaması ve tam origin eşleşmesi kullanılır.
- Organizasyon kapsamı oturum ve üyelikle doğrulanır. Üye olmayan kullanıcı ve başka şirkete ait kayıt için 404 döner. Silme yerine audit eşliğinde arşivleme uygulanır.
- Aktif yük düzenlemelerinde sayısal sürüm kullanılır. Yazma, üyelik kontrolü ve audit tek Serializable transaction içinde çalışır. Eşzamanlı sürüm çakışması 409 verir.
- Test veritabanı ayrı adlı PostgreSQL veri deposudur. Docker bulunmadığında mevcut yerel PostgreSQL kullanılabilir. PostGIS, ilk veri modelinin bağımlılığı olmadan Compose tanımında hazırlanır.
- İlk iş akışı kurgusal şirketlerle yerel geliştirmenin kapsamındadır. Üretim için kimlik yaşam döngüsü, güvenilir ingress, yedek ve saklama işletimi ayrıca doğrulanır.

- 2026-12-08: Keep the first sprint web only and use a pnpm monorepo.
- 2026-12-08: Store demo edits in localStorage. This makes the prototype functional without suggesting a backend exists.
- 2026-12-08: Use an abstract network diagram rather than route or tracking claims.
- 2026-12-08: Defer NestJS, maps, charts and shared packages until real contracts and datasets are defined.
- 2026-12-08: Keep third party design guidance as reviewed references; do not execute unreviewed installer scripts.
# Sprint 01 architecture decisions — 8 Aralık 2026

## Sprint 02 — 8 Aralık 2026

- Görsel yön “Industrial Intelligence” kimliğini sürdürür. Ana sayfada örnek yük akışı ve durum ayrımları kompozisyonu yönetir; müşteri kanıtı veya canlı takip iddiası üretilmez.
- Tanıtım koridoru SVG şemasıdır. Coğrafi harita, lisanslı döşeme kaynağı ve yönlendirme sözleşmesi netleşene kadar MapLibre kurulmaz. Şema kamyon rotası olarak sunulmaz.
- Tanıtım hareketi bir defalık CSS çizimi ve mobil menü geçişiyle sınırlı; küçük tanıtım bileşenlerine Motion istemci yükü eklenmedi. Uygulama kabuğunda Motion korunur. ScrollTrigger, GSAP, Lenis ve 3D kütüphaneleri somut gereksinim olmadan eklenmez.
- Gerçek demo ekran görüntüleri `apps/web/public/previews/` içinde yerel sunulur. Yeni kabuk parçaları `components/shell/` altına ayrılır.
- Turborepo, Next.js, React ve mevcut işlev testleri korunur. Tasarım güncellemesi backend veya veri modelinin üretim durumu hakkında yeni bir iddia oluşturmaz.

- `sprint/01-frontend-foundation` dalı, mevcut prototipin `e8585b3` başlangıç commit'inden ayrıldı. Üçüncü taraf kaynak kopyaları Git dışında kalır.
- Turborepo mevcut pnpm workspace üzerinde görevleri çalıştırır. Yalnızca kullanılan `design-tokens` paketi açıldı; boş API ve platform paketleri oluşturulmadı.
- TanStack Table 8.x seçildi. Kurulumda gelen 9.x API'si mevcut `useReactTable` entegrasyonu ile uyumsuzdu.
- Demo veri erişimi `FreightRepository` arayüzünün tarayıcı uygulamasına taşındı. REST geçişinde veri sahipliği, yetki ve sözleşme ayrıca tasarlanacak.
- Radix Dialog tabanlı panel, form ve komut paleti odak hapsetme, Escape ve odak iadesini yönetir. Motion yalnızca kullanıcıya bağlı geçişlerde kullanılır.
- Playwright, derlenmiş uygulamayı 3101 portunda başlatır. Geliştirme sunucusu ve `next build` aynı `.next` dizinini paylaşınca tarayıcı hidratasyonu bozulduğu için bu ayrım gereklidir.

## Sprint 05 · 9 Aralık 2026

- Plaka, şirket ve ISO plaka ülkesi içinde boşluk, tire ve büyük/küçük harf farkından arındırılmış anahtarla benzersizdir. Arşiv plaka anahtarını korur.
- Araç yük kapasitesi, hacim, palet ve kilometre alanları boş kalabilir. Mevcut araç verisi taşıma kapasitesini kesin olarak sınırlıyorsa atama reddedilir. Çekiciye treyler gerekir. Treyler motorlu araç olarak veya motor kilometresiyle kaydedilemez.
- Sürücüler kullanıcı ve üyelik tablolarından bağımsızdır. İş iletişim bilgileri yalnızca detay yanıtına girer. Ehliyetin kayıtlı bitişi planlanan teslim günüyle karşılaştırılır. Sürüş süresi ve mevzuat doğrulaması planlanıyor.
- Taslak ve planlanmış sefer kaynakları planlanan aralıkta ayırır. Yükleme, taşıma ve teslim aşamaları fiili atamadır. Tamamlama veya gerekçeli iptal rezervasyonu bırakır. Bir yükün en fazla bir açık seferi olabilir.
- Owner ve Admin filo ve sürücü ana verisini düzenler. Dispatcher seferi planlar, düzenler ve işletir. Viewer şirketinde yalnızca okuma yapar.
- Organizasyon takvimi mevcut API ve Intl ile oluşturulur. Yeni takvim bağımlılığı eklenmedi.

## Sprint 06 · CPIE

- Para tutarları Decimal ile hesaplanır. EUR, TRY, USD ve GBP ilk sözleşmededir. Satır tutarları iki haneye yuvarlanır. Oranlar API’de altı ondalık haneyle verilir.
- Tüketim eğrisinde yük ağırlığı ile toplam araç ağırlığı ayrı temellerdir. Konfigürasyon çekici/treyler ayrımını taşır. P02 seçime bağlı sentetik C profili olarak kullanılır.
- U sınıfı veya süre dışı kaynak eksik girdi olarak ele alınır. Bilinen sıfır, eksik ve uygulanmayan kalem ayrı durumdur. Eksik gider kesin toplamı ve teklif eşiklerini kapatır.
- Şirket varsayılanını etkin araç veya sürücü profili, türetilen kategori girdisini açık manuel gider geçersiz kılabilir. Sözleşme kaydedilen kaynakları ve profil sürümlerini snapshot’ta tutar.
- Gelir, tahsilat ve nakit hareketi ayrı alanlardır. Ekonomik maliyet KPI’larına muhasebe ve nakit hareketi otomatik eklenmez.
- Kullanıcı bu sprintte yetkilendirilmiş açık GitHub deposuna, gizli bilgi ve dağıtım hakkı denetimi koşuluyla gönderimi onayladı. Önceki sprintteki private görünürlük şartı bu gönderime uygulanmaz.

## Sprint 06.5 · Katalog ve maliyet kapsamı

- Katalog kaynak ve kayıt revizyonları değişmez. Şirketler katalog verisini okuyabilir ve izinli kullanıcılar kendi araçlarına bağlayabilir. Küresel aktarım komut satırında yürütülür.
- Üretici teknik verileri ile ruhsatla doğrulanan değerler ayrı saklanır. C eğrisi açık seçim ve araç/çevrim uyumu gerektirir. U gözlemleri karantinada, B gözlemleri kendi ölçüm koşullarıyla görüntülenir.
- Tam maliyet, uygulanabilir gider matrisiyle tamamlanır. Değişken maliyet görünümü bilinen tutarları taşır. Şirket toplam kilometresi ile varlığa özel kilometre/gün paydaları ayrı uygulanır.

## Sprint 07 · Paylaşım ve ticari onay

- Pilot yönetimi, kullanıcı üyeliği, faaliyet türü ve organizasyon rolü dört ayrı erişim koşuludur. Owner ve Admin rezervasyon onayı verebilir. Dispatcher teklif ve ilan işlemlerini yapabilir. Viewer erişim kapsamı içindeki ekranları okur.
- Teklif geçmişi ilan sahibine ve teklifin taşıyıcısına açıktır. Taşıyıcı CPIE çıktısı özel bir snapshot olarak saklanır. Teklif revizyonu bu snapshot'a özel ilişki kurabilir.
- Rezervasyon iki tarafın aynı revizyonu onayladığını kaydeder. Kabulden doğan anlaşılmış navlun, Sprint 06 mutabakatı yapılana kadar operasyon verisidir. Platform onayı için hukuki imza doğrulaması planlandı.

## Sprint 07.5 · Ortak arayüz ve ayrı veri erişimi

- Ortak arayüz Zod sözleşmeleriyle sunucu veya tarayıcı adaptöründen beslenir. Tarayıcı demosu ayrı React Query istemcisi, kurgusal kimlikler ve `sessionStorage` kullanır.
- CPIE saf hesaplama çekirdeği ortak pakete taşındı. Şirkete ait profil çözümlemesi ve kalıcı kayıtlar mevcut NestJS ve PostgreSQL sınırlarında kaldı.
- Başlangıç Sprint 07’nin doğrulanmış dal ucudur. Teslim PR’si Sprint 07’yi hedefler. Kullanıcı bu sprint için var olan açık GitHub deposuna denetimli gönderimi yetkilendirdi.
