# FreightOS Sprint 07 · Pilot yük pazaryeri

## Git ve entegrasyon

Sprint 06.5 kabul commit’i `c2c23ea`, Sprint 07 tabanı `a75928a3371a09c37d095bdc9866dcf723f7f037`. İki uç arasındaki fark Sprint 06.5 rapor ve ilerleme kayıtlarından oluşur. Kararlı `main` (`065dfd6`) tabanın atasıdır. Başlangıçta #1 → #2 → #3 → #4 → #5 taslak zinciri açık ve #5 Quality kontrolleri yeşildi. Sprint 07 dalı `sprint/07-marketplace-bidding`, PR tabanı `sprint/06.5-vehicle-intelligence`. Public depoya Sprint 07 gönderimi için kullanıcı onayı alındı.

| Aşama | Commit |
|---|---|
| Pilot, şema ve yetki | `349e73c` |
| İlan, yayın ve arama | `7c8ec8d` |
| Kapalı teklif ve müzakere | `e79ed48` |
| Rezervasyon ve sefer | `bac2b98` |
| CPIE, mesaj, bildirim ve şablon | `aad353d` |

## İş modeli

- `MarketplaceListing` özel operasyon yüküne isteğe bağlı bağlanır. `MarketListingRevision` sürüm koşullarını, `SavedMarketListing` kaydedilen ilanları tutar. Doğrudan talep aynı modelde alıcı şirketle sınırlandırılır. Şablondan taslak için yeni yükleme, teslim ve son teklif tarihleri zorunludur.
- Taslak yayımlanır veya iptal edilir. Aktif ilan duraklatılabilir veya iptal edilebilir. Son tarih dolunca ilan yeni teklif almaz. Seçim geçici rezervasyon açar. Onay kesinleşme sağlar ve sonrasında ilan kapatılabilir. Red veya rezervasyon süresi dolması halinde teklif penceresi uygunsa ilan yeniden açılır.
- Taşıyıcı ve ilan birleşimi tek teklif kaydı tutar. `MarketBidRevision` ticari koşulları, ilişkili ilan sürümünü, tarafı ve geçerliliği korur. `MarketBidEvent` durum değişikliklerini kaydeder. Ticari ilan revizyonunda önceki teklifler `STALE` olur. Güncel taşıyıcı teklifi veya taşıyıcının kabul ettiği karşı teklif seçilebilir. Kesinleşmede diğer açık teklifler kapanır.
- `TransportBooking` seçilen ilan ve teklif sürümlerini, ticari snapshot’ı ve onay zamanlarını tutar. `MarketBookingEvent` geçişleri kaydeder. PostgreSQL kısmi benzersiz indeksi eşzamanlı etkin rezervasyonu, işlem anahtarları ve transaction sınırları tekrar isteklerini güvenli yönetir.
- Taşıyıcı onayında özel operasyon yükü aynı transaction içinde açılır. Sefer ve atamalar mevcut Filo, Sürücü ve Sefer akışında planlanır. Gönderici ortak taşıma durumunu görür. Anlaşılan navlun sefer snapshot’ına geçer. Gerçekleşen finans mevcut mutabakat adımında işlenir.

## Yetki ve veri paylaşımı

| Rol | Pilot yetkisi |
|---|---|
| Owner, Admin | Faaliyet tipinin izin verdiği okuma ve yazma, rezervasyon seçimi ve onayı |
| Dispatcher | Faaliyet tipinin izin verdiği okuma, ilan, teklif, özel CPIE ve mesaj |
| Viewer | Organizasyon ve işlem kapsamındaki okuma |

Pilot erişimi varsayılan kapalıdır ve işletim komutuyla yönetilir. Gönderici kendi ilanlarına gelen teklifleri karşılaştırır. Taşıyıcı kendi teklifini ve müzakeresini görür. Forwarder her iki faaliyeti üstlenebilir. Şirket kendi ilanına teklif veremez. Ticari doğrulama durumu ayrı gösterilir. Açık demo kendi verisiyle çalışır.

Açık görünüm şehir, yük, ekipman ve gerekli ticari koşulları içerir. Onaydan sonra işin taraflarına adres ve iletişim açılır. İç not, filo envanteri, sürücü kişisel bilgileri ve finans verileri şirket kapsamında kalır. Mesajlar teklif taraflarına, bildirimler hedef organizasyona özeldir.

`MarketEstimate` taşıyıcının CPIE girdi, sonuç ve kaynak snapshot’ını saklar. Hesap mevcut CPIE motorunda çalışır. Özel tahmin teklif revizyonuna bağlanabilir. Gönderici yanıtı ticari alanları içerir. Eksik gider veya tüketim verisinde CPIE tam maliyet ve kesin kârlılık alanlarını boş bırakır.

## API

Tüm uçlar `/api/v1/marketplace` altında organizasyon kapsamlıdır. OpenAPI ve doğrulama ortak Zod sözleşmelerini kullanır.

| Grup | Uçlar |
|---|---|
| İlan | `/access`, `/listings`, `/listings/:id`, `/listings/:id/status`, `/listings/:id/saved` |
| Teklif | `/listings/:id/bids`, `/bids`, `/bids/:id`, `/bids/:id/revisions`, `/bids/:id/status`, `/bids/:id/select` |
| İş | `/bookings`, `/bookings/:id/confirm` |
| CPIE | `/listings/:id/estimates`, `/estimates/:id` |
| İletişim | `/conversations`, `/conversations/:id/messages`, `/conversations/:id/read`, `/notifications`, `/notifications/:id/read` |
| İş araçları | `/carriers`, `/templates`, `/templates/:id/drafts`, `/metrics` |

## PostgreSQL ve veri güvenliği

`scripts/marketplace-query-plan.sql` yerel PostgreSQL’e 50.000 kurgusal ilan yükleyip transaction’ı geri aldı. TR–FR koridoru, EUR ve en az 1.000 navlunla 20 satır getiren ilk sayfanın yürütme süresi 0,393 ms, 360 eşleşmenin sayımı 1,871 ms oldu. Sayfa para birimi/fiyat, sayım koridor indeksini kullandı. Bunlar tek yerel ölçümdeki SQL süreleridir. API gecikmesi ve çok kullanıcılı yük ayrı ölçüm gerektirir. Liste ilişkileri Prisma sorgusuna dahildir.

Sprint 06.5 → 07 yükseltmesi PostgreSQL üzerinde örnek operasyon verisini korudu ve pilot erişimini kapalı başlattı. Boş şemaya tüm migration zinciri uygulandı. Sprint yeni uygulama bağımlılığı veya katalog verisi eklemiyor. Ekran kanıtları kurgusal hesap ve ilanlarla `docs/screenshots/sprint-07/` altında üretilir.

## Sprint 08 geçiş kriterleri

Pilot erişim, gizlilik, çift rezervasyon engeli, iki taraflı iş onayı ve sefer bağlantısı kabul testlerinden geçmelidir. Çok kriterli eşleştirme Sprint 08 kapsamındadır. Otomatik açık artırma, zamanlanmış ilan, tam ticari doğrulama ve gerçek ödeme planlandı. EEA ham veri, VECTO, teknik varyantlar, kaynak lisansları ve saha kalibrasyonu Vehicle Data Expansion iş paketinde izlenir.

## Yerel doğrulama

| Kontrol | Sonuç |
|---|---|
| Build, strict typecheck, lint | Başarılı. ESLint dört mevcut TanStack Table uyumluluk uyarısı verdi. |
| API birim testleri | 11 geçti. |
| Temiz PostgreSQL/PostGIS entegrasyonu | 29 geçti. Eski ilan sürümü, süresi dolmuş ilan, farklı para biriminin korunması ve eşzamanlı rezervasyon dahil. |
| Playwright | Açık web/demoda 16, veritabanına bağlı tarayıcı paketinde 6 test geçti. |
| Erişilebilirlik, mobil, tema ve dil | Pazaryeri ana alanı Axe WCAG 2.1 AA taramasında ihlal çıkmadı. 390 px mobil, açık/koyu tema ve TR/EN/DE doğrulandı. |
| Bağımlılık denetimi | Orta ve üstü seviyede bilinen bulgu çıkmadı. |
| Görsel kanıtlar | 17 PNG. [Ekran görüntüleri](screenshots/sprint-07/) |

Pilot arayüzünün araç, şablon, mesaj, bildirim ve taşıma işi seçicilerinde ilk 50 sonuç gösterilir. Ana yük listesi ve teklifler sayfalanır. Doğrudan talep yaşam döngüsü kapsamlı bir istek modeli yerine alıcısı belirlenmiş ilan, teklif ve rezervasyon durumlarıyla temsil edilir. Kesinleşen ticari şartları iki tarafın tekrar onaylayacağı değişiklik akışı planlandı.

## GitHub teslimi

Uygulama ve yerel kabul ucu `ce602ed50478ce63c2d594127b9ea406261148ec`. Gitleaks bu uç dahil yedi sprint commit’ini tarayıp bulgu vermedi. Gönderilen kapsamda gerçek müşteri ve maliyet verileri, ham veri setleri ve yerel kimlik bilgileri bulunmadı. Kurgusal ekran kanıtları testten üretildi.

- [Taslak PR #6](https://github.com/skairipa08/FreightOS/pull/6)
- [Kabul ucu push Quality koşusu](https://github.com/skairipa08/FreightOS/actions/runs/48676253912)
- [Kabul ucu PR Quality koşusu](https://github.com/skairipa08/FreightOS/actions/runs/48676261952)
- [PR’nin güncel dal ucu ve sonuçları](https://github.com/skairipa08/FreightOS/pull/6/checks)
