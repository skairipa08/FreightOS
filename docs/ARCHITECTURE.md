# Mimari

## Sprint 04 hesap ve şirket yönetimi

`AccountsModule` profil, kayıt, doğrulama, parola ve oturum işlemlerini sunar. `OrganizationManagementModule` doğrulanmış hesaplardan şirket oluşturur. Şirket ayarlarını ve ekip işlemlerini ayrı izinlerle korur. Mevcut NestJS oturum guard'ı, üyelik kapsamı ve yük repository'si kullanılır.

`UserActionToken` kullanıcının her amaç için bir bağlantı kaydını tutar. `OrganizationInvitation` şirket ve normalleştirilmiş e-posta çiftine benzersizdir. Rastgele bağlantı anahtarları SHA-256 özetiyle saklanır. Bağlantı kullanımı, üyelik değişikliği ve ilgili audit aynı transaction içinde yazılır. Owner devri bu sürümde kapalıdır.

Posta bağlantısı URL fragment'ında taşınır. Yerel posta kutusu geliştirme ve izole testte depo dışında çalışır. Üretim sağlayıcısı yapılandırılana kadar mail kullanan uç noktalar 503 döndürür. Dosyaya gönderim transaction dışında olduğundan yazma başarısızlığından sonra kontrollü yeniden gönderim gerekir.

Hesap ve yönetim ekranları TR, EN ve DE sözlüğünü ve Sprint 03'teki özel çalışma alanı token'larını kullanır. TanStack Query özel veriyi kullanıcı, şirket ve sorgu türüyle anahtarlar. Şirket değişiminde açık formu içeren bölüm yeniden kurulur.

FreightOS, pnpm ve Turborepo ile yönetilen iki uygulamalı monorepo. `apps/web` Next.js App Router üzerinde tanıtımı, tarayıcı demosunu ve özel geliştirme çalışma alanını sunar. `apps/api` NestJS modüler monolitidir. PostgreSQL kalıcı sistem kaydıdır.

## Sprint 07.5 açık demo

`/app` rol seçimidir. `/app/[section]` ve `/private-workspace` sunum bileşenlerini paylaşır. Özel alanın adaptörü aynı-origin `/api/v1` istemcisidir. Demo, ayrı React Query istemcisi ve tarayıcı adaptörü kullanır. Adaptör yalnızca kurgusal organizasyon kimliğini kabul eder, Zod yanıt sözleşmelerini uygular ve eşleşmeyen istekte yerel hata döndürür. Özel API’yi çağıran bir geri dönüş yolu yoktur.

Sürümlü demo depo anahtarı `sessionStorage` içindedir. Demo rol değişimi ve sıfırlama demo sorgu önbelleğini temizler. Sıfırlama kurgusal örnekleri yeniden kurar. Dil ve tema tercihleri ayrı anahtarlarda kalır. Tohum verisinin zaman dayanağı tarayıcıda oturum açılışında bir defa üretilir. Demoda şirketler, maliyet girdileri ve karşı taraf işlemleri kurgusaldır. Gerçek hesap menüsü ve yönetim ekranları özel alanın oturum ve üyelik kapsamındadır.

`@freightos/cpie` saf hesaplama çekirdeğini API ve web arasında paylaşır. Şirkete ait maliyet kaynağı çözümlemesi, kayıt, mutabakat ve teklif gizliliği özel API katmanında sürer. Demo, kurgusal P02 profili ve defter kayıtlarıyla aynı hesaplama çekirdeğini çağırır.

## HTTP ve veri akışı

```mermaid
flowchart LR
  Demo["Açık demo"] --> Local["Tarayıcı demo deposu"]
  UI["Özel çalışma alanı"] --> Query["TanStack Query ve tipli istemci"]
  Query --> Next["Next.js aynı origin proxy"]
  Next --> API["NestJS /api/v1"]
  API --> Guards["Oturum ve organizasyon guard'ları"]
  Guards --> Service["Organizasyon ve yük servisleri"]
  Service --> Prisma["Prisma repository ve transaction"]
  Prisma --> DB[("PostgreSQL")]
```

`packages/contracts` Zod istek ve yanıt şemalarını ve çıkarılan TypeScript tiplerini sağlar. API `SchemaPipe` ile bağımsız doğrulama yapar ve Swagger şemaları aynı sözleşmelerden üretilir. Web istemcisi yanıtları sözleşmeye göre doğrular. `packages/design-tokens` ortak CSS değişkenlerini sağlar.

| Modül | Sorumluluk |
|---|---|
| Config, Database | Ortam doğrulaması ve Prisma bağlantı yaşam döngüsü |
| Health | Canlılık ve veritabanı hazırlık kontrolü |
| Auth, Users | Kimlik bilgisi okuma, Argon2id doğrulaması, sunucu oturumları |
| Organizations, Memberships | Kullanıcının organizasyon listesi, üye kaydı ve rol çözümleme |
| Authorization | Okuma, yazma ve arşiv izinleri |
| FreightListings | Controller, servis ve repository katmanlarıyla özel yük çalışması |
| AuditLogs | Oturum olayları, yetki retleri ve yük değişiklikleri |

## Organizasyon izolasyonu ve işlem sınırları

Oturum çerezi, sunucuda çözülen doğrulanmış bir kullanıcıya bağlanır. Başlıktaki `X-Organization-Id` seçilen şirketi ifade eder. Guard oturumdaki kullanıcı ve UUID ile üyeliği arar. Yük repository'si organizasyon kimliği ve üyelik koşulunu sorgulara ekler. Yazma izni aynı Serializable işlemde tekrar doğrulanır. Yük değişikliği ve denetim kaydı tek transaction içinde tamamlanır. İstemci kayıt sürümünü PATCH ile yollar. Çakışma 409 döndürür. Arşivli kayıtlar değiştirilemez. Tenant izolasyonu uygulama sorguları ve doğrulanmış üyeliğe dayanır. PostgreSQL RLS, gelecekte başka veri erişim kanalları ekleneceğinde değerlendirilecek.

PostgreSQL anları `timestamptz(3)`, saat içermeyen yükleme gününü `date` ile saklar. API zaman değerlerini UTC ISO biçiminde döndürür. Ülke ve para birimleri ISO veri kümelerine göre doğrulanır. Ağırlık kg, mesafe km, tutar `decimal(11,2)` ve API'de ondalık metindir.

## Saklama ve kayıt politikası

Yükler `ACTIVE → ARCHIVED` geçişiyle saklanır. Genel silme uç noktası bulunmaz. Oturumlar sekiz saat sonunda veya iptal tarihinde geçersiz olur. Üretim öncesi bitmiş oturumlar için düzenli temizleme işi ve arşivler için şirket bazında saklama süresi tanımlanmalı. Audit kayıtları aktör, şirket, işlem, zaman ve istek kimliği tutar. Varsa kayıt UUID'si eklenir. Aktör silinirse audit bağlantısı boşaltılabilir. Operasyon, audit ve yasal saklama süreleri belirlenmeden şirket silme işlemi açılmaz. Dışa aktarım, anonimleştirme, erişim denetimi ve yedek geri yükleme prosedürü üretim öncesi tasarlanmalı.

## Genişleme

`apps/api/src` altında ayrı Nest modülleri olarak **Documents** ve **Finance** gibi yeni modüller açılabilir. İlgili modül organizasyon kapsamını ve değişiklik audit'ini kendi işleme sınırında uygular. Açık pazaryeri yayını, teklifler ve taraflar arası erişim ilkeleri özel yük modeline ayrı bir yayın katmanıyla eklenir. API sözleşmeleri web, ileride mobil ve masaüstü istemciler için ortak sınırdır.

## PostGIS planı

Compose, PostgreSQL 17 ve PostGIS 3.5 imajını tanımlar. İlk veri migration'ı genel PostgreSQL ile çalışır. Coğrafi veri eklendiğinde önce eklenti yönetici yetkili sürümlü bir migration ile etkinleştirilir. WGS84 noktalar araç konumları, yükleme/teslimat noktaları, depo ve park alanlarına temel olur. Metre cinsinden yakınlık sorguları için `geography(Point,4326)`, geofence ve rota geometrileri için iş akışına uygun Polygon/LineString ve GiST indeksleri değerlendirilir. Prisma 6'da gerekirse `Unsupported` alanları ve parametreli `$queryRaw` kullanılır. Önce SRID, indeks planı ve örnek yakınlık sorguları gerçek PostGIS ile test edilir. [Prisma PostgreSQL eklentileri](https://www.prisma.io/docs/orm/v6/prisma-schema/postgresql-extensions).

## Sprint 04.5 web sunumu

Demo ve özel alan sunum bileşenlerini ve temayı paylaşır. Özel React Query anahtarları kullanıcı, şirket ve filtreleri taşır. Demo verisi tarayıcı deposunda kalır. Özel özet aktif ve arşivlenmiş kayıt toplamlarını mevcut yük listeleme API’sinden okur. Yük yazma, arşivleme, sürüm ve sunucu yetkilendirmesi mevcut sözleşme üzerinden çalışır.

Tanıtım haritası yerel Natural Earth tabanını kullanır. Uygulama API veya PostGIS üzerinden harita verisi istemez.

## Sprint 05 filo ve sefer operasyonları

`VehiclesModule`, `DriversModule` ve `TripsModule`, doğrulanmış oturum ve şirket üyeliğinden işlem kapsamını alır. `OperationsStore`, yazma iznini ve üyeliği Serializable işlem içinde tekrar denetler. Kayıt ve audit aynı işlemde saklanır. PostgreSQL serileştirme hatasında işlem taze veriler üzerinde iki kez yeniden denenebilir. Araç ve sürücü listelerinin başlangıç durumu bu tablolardan, seferde durumu fiili sefer atamasından okunur. Liste ve dashboard sayımları Repeatable Read kullanır.

`Trip` tek yük, motorlu araç, isteğe bağlı treyler ve sürücüye bileşik şirket/kimlik yabancı anahtarlarıyla bağlanır. Atamalar seferin ve bakım/izin/arşiv değişikliklerinin ortak işlem kapsamında doğrulanır. Yük adı, rota, ağırlık ve planlanan yükleme günü anlık görüntüde saklanır. Sefer referansı, o andaki araç plakaları ve sürücü adı geçmişe taşınır. `TripStatusEvent` aktör, önceki ve sonraki durum, zaman ve gerekçeyi kaydeder. `VehicleOdometerRecord` ölçüm değişikliklerini tutar.

Açık seferlere ilişkin zaman aralığı `[yükleme, teslimat)` şeklindedir. Seri hale getirilebilir işlem çakışan planlamayı ve varlık durumundaki eşzamanlı değişimi engeller. Kısmi benzersiz indeksler aynı yük için ikinci açık seferi ve fiili aşamalarda ikinci araç, treyler veya sürücü atamasını engeller. Durum ve plan düzenlemelerinde istemci sürümü doğrulanır. Fiziksel operasyonun başlaması eski bir planın hâlâ devam ettiği durumla ayrıca karşılaştırılır.

Takvim ISO anlarını organizasyonun IANA saat diliminde gösterir. UI yerel giriş saatini gönderimden önce UTC’ye çevirir. Saat değişimindeki belirsiz veya atlanan yerel zaman girdileri için kullanıcıdan farklı bir saat istenir.

## CPIE ve finans işlemleri

`FinanceModule` üyelik ve izin denetiminden geçen üç hizmeti barındırır. `FinanceProfiles` şirket, araç, sürücü ve tüketim profillerini tür, kaynak, kapsam ve geçerlilik tarihine göre sürümler. `FinanceEstimates` yük veya sefer bağlamını çözerek saf CPIE fonksiyonuna girdi verir. `FinanceLedger` tamamlanmış seferlerin gerçekleşenlerini ve mutabakatını yönetir.

`FinanceProfile` türüne göre doğrulanmış JSON yapılandırması taşır. Tüketim eğrisi noktaları profil sürümüyle birlikte saklanır. `FinancialEstimate` doğrulanmış girdileri, geçerli profil ve kur snapshot’larını, CPIE sürümünü ve sonucu saklar. `FinancialEstimateLine` gider tutarını PostgreSQL numeric ile ayrı kaydeder. Temel, iyimser ve olumsuz senaryolar ayrı tahmin olarak saklanabilir.

`FinanceEntry` gelir ve gideri türle ayırır. Düzeltme, özgün satırı koruyan gerekçeli ters kayıttır. `FinanceReconciliation` seçilen tahmini, geçerli kayıt kümesinin özetini, kur verisini ve aktörü saklar. Sonraki gider veya ters kayıt yeniden mutabakat gerektirir. Birleşik kayıt, audit olayları ve tahmin satırları Serializable işlemle kaydedilir. API UUID ve finans referansı tekrarlarını denetler.

Tutarlar kapalı aritmetik katmanında Prisma Decimal ile hesaplanır ve API’de ondalık metin olarak taşınır. Geçerli kur bulunursa her satır karşılaştırma para birimine dönüştürülür. Şirket özetinde para birimleri ayrı bırakılır. Fiilî süre veya kilometre fiziksel denetimi geçmezse araç kilometresi metriğinden çıkarılır. Finans sorgularının istemci anahtarı kullanıcı ve organizasyonla ayrılır.

## Vehicle Intelligence

Ortak PostgreSQL kataloğu kaynak sürümünü, dosya SHA-256’sını, kayıt revizyonunu ve inceleme sonucunu ayrı tutar. Marka, model ailesi ve sınıf sorgulanabilir alanlardır. Varyant teknik bilgisi, eğri noktaları ve gözlem koşulları tür bazında doğrulanır. Kuruluş kuralları katalogdan okuma ve filo kaydı yetkisini ayırır. Küresel yazma, veritabanı işletim komutlarıyla yapılır.

Araç, değişmez bir katalog revizyonuna isteğe bağlı bağlanır. Belgeyle doğrulanan değerler şirket aracında ayrı saklanır. CPIE motor ve dorse konfigürasyonuna, enerjiye ve çalışma koşuluna uygun profili değerlendirir. Tahmin kaydı katalog revizyonu, eğri sürümü, doğrulanmış bilgiler ve girdileri anlık görüntüsünde korur. Tam maliyet kipinde uygulanabilirliği doğrulanmamış giderler kesin teklif eşiklerini engeller.

## Sprint 07 · Pilot pazaryeri

Pazaryeri modülü, mevcut oturum ve organizasyon kapsamı üzerinden çalışır. Pilot yetkisi şirket faaliyetlerinden, organizasyon içi rolden ve ticari doğrulama durumundan bağımsızdır. Yeni şirketler pilot dışında başlar. Liste ve nesne erişimi API tarafından denetlenir. Özel çalışma alanının sorgu anahtarı kullanıcı ve şirket kimliğini içerir.

İlan, özel operasyon yüküne isteğe bağlı bir ilişkiyle bağlanır. Açık ilanlarda şehir düzeyi rota ve ticari şartlar paylaşılır. Tam adres ve iletişim bilgisi kesinleşmiş işin taraflarına açılır. Özel iç not ve taşıyıcının filo, sürücü ve finans kayıtları şirket kapsamında kalır. Doğrudan talep, alıcısı belirlenmiş ilan ve aynı müzakere akışını kullanır.

İlan ve teklif revizyonları geçmişi korur. Rezervasyon seçilen iki sürümü ve ticari şartları sabitler. PostgreSQL kısmi benzersiz indeksi etkin ilan rezervasyonunu sınırlar. Onay aynı işlemde taşıyıcıya özel yük açar; sefer ve gerçekleşen finans mevcut sprintlerden gelen ayrı işlemlerdir. PostgreSQL migration zinciri eski şirketlerde pilot erişimini kapalı başlatır.

## Sprint 08 · Akıllı eşleştirme ve dönüş yükü motoru

`@freightos/matching` paketi, PostgreSQL ve NestJS'ten bağımsız saf deterministik eşleştirme kurallarını (`evaluateEligibility`, `evaluateLocation`, `evaluateEconomics`, `evaluateReturnLoadEconomics`, `rankCandidates`, `findAlternativeAssets`, `evaluateReturnLoadCandidate`) barındırır. Ekonomik değerlendirme paralel maliyet formülü yazmadan doğrudan `@freightos/cpie` (`calculateTrip`, `convert`, `validSource`) çekirdeğini çağırır.

`apps/api` içinde `MatchingModule` (`CandidateFinder`, `MatchingService`, `MatchingController`) `POST /api/v1/matching/search`, `/evaluate` ve `/return-loads` uç noktalarını sunar. `CandidateFinder`, PostgreSQL seviyesinde pilot/aktif ilan ön filtrelemesi (`take: 200`) ve tek geçişli toplu sorgular (`Promise.all`) kullanarak N+1 ve sınırsız Kartezyen çarpımı önler. İsteğe bağlı anlık değerlendirme kayıtları `MatchingPolicyVersion`, `MatchingRequest` ve `MatchingSnapshot` tablolarında saklanır; araçlarda kayıtlı son konum (`lastKnownCity`, `lastKnownCountry`, `lastKnownLat`, `lastKnownLng`, `locationRecordedAt`, `locationSource`) saklanır. Açık demo (`apps/web/src/features/demo-workspace/matching.ts`), kurgusal filo ve ilanlar üzerinde aynı `@freightos/matching` çekirdeğini çalıştırır; özel API ile hiçbir geri dönüş yolu yoktur.

## Sprint 09 · Kamyon Rotası ve Otomatik Geçiş Ücreti Motoru (`@freightos/routing` + `RoutingModule`)

- **`packages/routing` (`@freightos/routing`):** Sağlayıcıdan bağımsız kamyon yönlendirme domain çekirdeği (`TruckRoutingEngine`, `HereRoutingAdapter`, `PtvRoutingAdapter`, `CustomRoutingAdapter`, test/demo `FixtureRoutingAdapter`), yetenek kaydı (`CapabilityRegistry`), otomatik toll/vinyet ayrıştırıcı (`evaluateTolls`), ağır vasıta profili ve kısıt denetleyicisi (`buildTruckRouteProfile`, `evaluateRouteRestrictions`), tek uçuş/yeniden deneme/kota yöneticisi (`ProviderExecutor`, `QuotaTracker`) ve CPIE köprüsü (`evaluateAlternativeEconomics`, `compareReturnLoadEconomics`).
- **`RoutingModule` (`apps/api/src/routing.ts` & `routing-cache.ts`):** `GET /api/v1/routing/providers`, `POST /api/v1/routing/{geocode,calculate,return-compare}`, `GET /api/v1/routing/snapshots/:id?` ve `PATCH /api/v1/routing/snapshots/:id/tolls/:chargeEventId` uç noktalarını sunar. Tüm dış çağrılar PostgreSQL transaction'ı dışında çalışır; `RouteSnapshot` kayıtları değişmezdir (`originalAutoSnapshot` + `AuditLog`); `VIEWER` rolü finansal alanlardan ve dolaylı sıralama etiketlerinden redakte edilir.
- **Veritabanı (`202612120001_truck_routing_toll_engine`):** `LocationReference`, `RouteProviderCapability`, `RouteRequest`, `RouteSnapshot`, `RouteAlternative`, `RouteLeg`, `RouteSegment`, `TollChargeEvent`, `RouteEconomicEstimate`, `RouteCacheEntry`, `RoutingProviderLog` ve `RoutingProviderUsage` tabloları eklendi (`CHECK >= 0`, `Decimal`, UTC `timestamptz(3)`). PostGIS polygon/geofence sorguları kapsam dışı ertelendi ([ADR-009](adr/ADR-009-truck-routing-toll-engine.md)).

## Sprint 09.5 · Zaman Farkındalıklı Rota, Çevre Zekâsı ve Dinamik Maliyet

- **`@freightos/routing` zaman/çevre/sürücü modülleri:** `timeline.ts` (IANA DST/gece yarısı + ~40 km/45 dk adaptif örnekleme + yön açısı), `traffic.ts` (`trafficDelayIncludedInEta` + >6h ileri kalkış koruması), `weather.ts` (`OpenMeteoWeatherAdapter` ticari lisans geçidi + 384 saat ufku + `quoteAsOfUtc` geçmiş veri koruması + kosinüs rüzgâr vektörü), `environment-fuel.ts` (tonaj izolasyonlu, düşük güven etiketli mühendislik delta modeli), `driver-hours.ts` (deterministik EU 561/2006 MP2020 & AETR motoru), `wait-events.ts` ve `toll-engine.ts` (`evaluateTimeDependentTolls`) `TruckRoutingEngine` içinde varsayılan 3 turluk yakınsama döngüsüyle birleştirildi.
- **Veritabanı & API sertleştirmesi (`202612130001_time_aware_environmental_routing`):** `RouteSnapshot` (sürücü/çevre/duyarlılık sütunları + `parentSnapshotId`/`revisionNumber` değişmez revizyon zinciri), `RouteSegment` (zaman çizelgesi, saat dilimi, bekleme ve hava örnek noktası alanları) ve `RoutingProviderUsage` (faturalandırma operasyonu ayrımı) eklendi. PostgreSQL `pg_advisory_xact_lock` atomik kota rezervasyonu (`reserveTenantQuotaAtomic`), üretimde fail-closed `FIXTURE` engeli (`apps/api/src/config.ts`) ve `VIEWER` rolünde operasyonel yeniden sıralamalı tam redaksiyon (`redactResponseForViewer`) uygulandı.

## Sprint 10 · Dijital Belgeler, CMR/e-CMR, ePOD ve Operasyonel Güven

- **`packages/documents` (`@freightos/documents`):** Saf deterministik domain kuralları (`unece-ecmr.ts`, `cmr-lifecycle.ts`, `epod-rules.ts`, `requirements-engine.ts`, `reconciliation-rules.ts`, `wait-dispute-rules.ts`, `magic-bytes.ts`, `pdf-text-parser.ts`).
- **`DocumentsModule` (`apps/api/src/`):** `DocumentsService`, `CmrService`, `EpodService`, `DocumentRequirementsService`, `DocumentReconciliationService` ve `WaitDisputesService` servisleri `OperationsStore` (`Serializable` transaction'lar), `AuditLogs` ve `@OrganizationAccess` izin matrisi (`documents-verify`, `documents-quarantine-release`, `documents-anonymize`, `documents-share`) ile entegre edildi. `StorageProvider` (`LocalPrivateStorageProvider` `apps/web/public` dışında rastgele anahtarlarla; `S3CompatibleStorageProvider` `BLOCKED_EXTERNAL_PROVIDER`), `UnconfiguredMalwareScanner` (`SCAN_UNAVAILABLE`, `quarantined = true`), `cmr-pdf.ts` (`pdfkit` + `Geist-Regular.ttf`) ve `DocumentExtractionProvider` (`PdfTextExtractionAdapter` + `LocalOcrAdapter` `BLOCKED_ENGINE_UNAVAILABLE`) eklendi; `matching-candidates.ts`, `trip-rules.ts` ve `finance-ledger.ts` gerçek belge kontrolleriyle bağlandı.
- **Veritabanı & Güvenlik Sınırları (`202612140001_digital_documents_cmr_trust`):** `Document`, `DocumentVersion`, `DocumentLink`, `DocumentShare`, `DocumentDownloadToken`, `CmrDocument`, `CmrRevision`, `ElectronicSignatureRecord`, `EpodRecord`, `EpodPhoto`, `DocumentRequirementRule`, `DocumentExtractionJob`, `DocumentExtractionField`, `DocumentInvoice`, `InvoiceTripAllocation`, `WaitDisputeCase`, `WaitDisputeEvent`, `CustomerTrackingLink`, `DocumentRetentionPolicy` ve `DocumentIdempotencyKey` tabloları (18 yeni enum, kısmi benzersiz indeksler, `CHECK` kısıtları ve 10 başlangıç kuralı tohumu) eklendi. 2 aşamalı `10 MB` sihirli bayt yüklemesi, yetim dosya temizliği, 5 dk `SHA-256` özetli indirme token'ları, anında paylaşım/takip iptali, `VIEWER` finans redaksiyonu, genel `/api/v1/tracking/:token` redaksiyonu ve `contentHash` koruyarak PII temizleyen KVKK/GDPR anonimleştirmesi uygulandı.

## Sprint 11.5 · Çoklu taşıma

[ADR 11.5](adr/ADR-011-5-multi-consignment.md) tek araç, çok iş ve tek defter ilişkisini açıklar. Veri akışı katalog → şirket aracı → dondurulmuş iş → SharedPlan → Trip → PlanEvent şeklindedir. Karar işlevleri contracts, matching, routing ve cpie paketlerinde kalır. NestJS yetkilendirmeyi, eşzamanlılığı ve kayıtları yönetir. Next.js özel alanı gerçek API'ye bağlanır. Demo deposu tarayıcı oturumundadır. [API ve durum geçişleri](SPRINT_11_5_REPORT.md) belgelenmiştir.
