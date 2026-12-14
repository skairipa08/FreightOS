# FreightOS tasarım sistemi

## Görsel yön

Endüstriyel sinema ve Avrupa karayolu operasyonları. Ana sayfa çelik tonlu lojistik fotoğrafları, karbon zemin, sinyal yeşili ve mineral renkli ürün anlatımıyla ilerler. Fotoğraflar özgün, temsili sahnelerdir. Ürün durumu ilgili yüzeylerde belirtilir.

## Sprint 11.1 · Onaylanan çalışma alanı

Demo ve özel çalışma alanında aynı kabuk, DM Sans ve tabular rakamlar kullanılır. Masaüstü başlığı 64 px, sol menü 206 px ve daraltılmış menü 62 px genişliğindedir. Şirket, oturum, dil, tema ve sayfa araması mevcut yetki ve bağlamı korur. Demo etiketi ve rol seçimi görünür kalır. Açıklama etiketten açılır.

Koyu zeminde `#10141b`, menüde `#0b0f15`, panelde `#161c25` kullanılır. Açık zeminde karşılıkları `#ffffff`, `#f1f4f9` ve `#f8faff` olur. Mavi seçim ve ana işlemi, yeşil olumlu sonuçları, amber uyarıları gösterir. Her durumun metin karşılığı bulunur. Ortak değişkenler `packages/design-tokens/tokens.css` içindedir. Tanıtım sayfası kendi kimliğini korur.

Pazaryerinde güzergâh seçimi 1180 px ve üstünde bağlamsal paneli, daha dar ekranlarda ilan penceresini açar. Yük adı her genişlikte tam ilanı açar. Tarih ve saatler şirketin saat diliminde gösterilir. Genel bakışta sayaçlar ile işlem gerektiren kayıtlar, rota ekranında araç konumu ve yükleme/teslimat grupları, finans ekranlarında ise tutarlar ve karşılaştırma çubukları önceliklidir.

## Sprint 10.5 · Signature Design System

- **Ortak bileşenler:** `AppShell` (`data-theme`), `StatusBadge` (semantik `tone`: `success | warning | danger | info | neutral`, renge tek başına dayanmayan metin ve kenarlık kontrastı), `SourceTag` (`actual | estimate | scenario | fixture` veri kaynağı ayrımı) ve üst çubukta aktif şirket/mod bağlam etiketi standartlaştırıldı.
- **Ekonomik karar & harita deneyimi:** CPIE görünümünde tahmin (`CPIE`), defter gerçeği (`Ledger`) ve en yüksek maliyet sürücüsü açıkça ayrılır. `RouteMap` seçili rota halo vurgusu, 4 göstergeli mesafe/süre/toll özet şeridi ve yüklü/boş bacak ayrımı sunar; veri yoksa `UNAVAILABLE` korunur.
- **Mobil 390px ePOD & CMR:** ePOD ekranı 46px tek dokunuş teslimat durumu butonları, belirgin fotoğraf yükleme alanı ve 48px tam genişlik kayıt eylemiyle 390px taşmasız çalışır; CMR kartı Madde 3, Madde 5 ve eFTI (AB B2G kapsamı) ayrımını ve tema uyumlu imza tuvalini kullanır. Müşteri takip ekranı (`/track/[token]`) açık/koyu tema desteği sunar.

## Çalışma alanı

Sprint 07.5’te açık demo ve özel alan aynı gezinme kabuğunu, operasyon tablolarını, formları ve drawer bileşenlerini kullanır. Menü genel, ticaret, operasyon, finans, iletişim ve yönetim bölümlerine ayrılır. Masaüstünde simge görünümüne daralır. Mobilde kapalı menü klavyeyle gezinmeden çıkar ve Escape menü düğmesine odağı döndürür. Sayfa araması görünür ve yetkili modülleri kapsar.

Demo girişinde taşıyıcı ve gönderici seçilir. Çalışma alanında rol seçici, kurgusal veri bildirimi ve geri alınamayan demo değişikliklerini sıfırlamadan önce onay adımı görünür. Listelerde para tutarları tek parça kalır ve küçük ekranlarda aynı alanlar kartlara dönüşür. İlan editörü üç aşamada ilerler. Teklif karşılaştırması satır bazında ticari ölçütleri ve güncel revizyonu, rezervasyon paneli tarafları ve onay zamanlarını gösterir. Mobil mesajlarda konuşma listesi ve mesaj içeriği birer görünüm olarak açılır.

`AppShell`, `Sidebar`, `HeaderBar`, `PageHeader`, `Breadcrumbs`, `DataTable`, `FilterBar` ve `StatusBadge` demo ile özel alan tarafından kullanılır. Özel alan şirket seçimi, kullanıcı menüsü, rol bazlı gezinme ve API durumları içerir. Access ve ayarlar `FormField` ve `Toast` bileşenlerini paylaşır. `SettingsLayout` şirket, ekip ve hesap ekranlarını düzenler. Masaüstünde veri satırları, mobil görünümde yük kartları kullanılır.

Access masaüstünde görsel ve form olarak iki sütuna ayrılır. Mobilde formlar tek sütunda açılır. Parola denetimi 44 px hedef, görünür etiket, otomatik doldurma ve parola kuralı içerir. Onboarding ilerlemesi profil, şirket bilgileri, faaliyetler, bölgesel tercihler ve hazırlığı gösterir. Ülke, para birimi ve saat dilimi alanları yerelleştirilmiş önerilerle API kodunu kabul eder. Ticari doğrulama durumunu API belirler.

## Harita ve hareket

Natural Earth tabanı WGS84 şehir noktalarıyla çalışır. Örnek yaylar taşıma ilişkilerini gösterir. Şehir seçimi ve yakınlaştırma her harita modunda kullanılabilir. WebGL 2 ile Three.js katmanı kurulduğunda işaretler örnek yaylar üzerinde hareket eder. Masaüstünde kullanıcı animasyonu başlatıp durdurabilir. Görünüm alanı dışında çizim durur. Mobil, reduced-motion ve WebGL hata durumlarında hafif coğrafi taban kalır.

ScrollTrigger, ürün ekranının ilerleme çizgisini ve ölçülü yer değiştirmesini görünürlükten sonra başlatır. Hareket tercihi değiştiğinde animasyon bağlamı temizlenir. Motion, önizleme seçiminin arka plan geçişi ve dialog geçişleri için kullanılır. Sayfanın doğal kaydırması sürer.

## Erişilebilirlik

Semantik başlıklar, görünür klavye odağı, doğal form etiketleri, durum ve hata duyuruları, mobil yük kartları ve dialog odağı kullanılır. Başarı ve hata metinleri ilgili işlem alanında gösterilir.

## Filo ve sefer çalışma yüzeyleri

Operasyon listelerinde masaüstü için TanStack Table, küçük ekranlar için aynı alanları içeren kartlar kullanılır. Space Grotesk toplamları, DM Sans etiketleri ve araç bilgilerini taşır. Mevcut sinyal yeşili seçim ve birincil eylemlerde görünür. Karbon ve çelik yüzeyler, açık tema ve ortak durum rozetleri korunur.

Sefer paneli yük ve zamanı, araç ve sürücü seçimini ve kontrol sonucunu üç adımda gösterir. Planlamada gün başlıkları, saatler ve atama satırları aynı hizada okunur. Durumlar metin ve işaretle birlikte görünür. Alanlar, klavye odağı ve hata duyuruları ortak kontrol örüntülerini takip eder. Panel hareketi mevcut Motion ve azaltılmış hareket tercihini kullanır.

## Finans yüzeyi

Finans, mevcut operasyon kabuğunda genel bakış, sefer kârlılığı, gelirler, giderler, profiller ve senaryo sekmelerini kullanır. Hesap sonucu önce teklif eşiklerini, ardından maliyet dökümünü ve kural tabanlı açıklamaları gösterir. Yerel HTML ölçerlerin altında klavyeyle erişilebilen metinsel döküm bulunur. Renk ve metin birlikte kârı, zararı veya eksik veriyi gösterir. Mobilde aynı satırlar kartlara dönüşür. Kayıt panelleri var olan dialog hareketini ve azaltılmış hareket tercihini korur.

## Araç kataloğu

Filo formunda araç sınıfı, marka, aile, kaynak dönemi ve varyant sıralı olarak seçilebilir. Katalog bilgisi kaynak etiketiyle, araç belgesine dayanan bilgiler kendi bölümünde gösterilir. İnceleme paneli aday aileleri, teknik varyantları, gözlemleri ve tüketim eğrilerini ayrı sekmelerde sunar. Yük ağırlığı ve tüketim değeri metin olarak ölçerin yanında okunur. Ortak açık ve koyu panel yüzeyleri portal içinde uygulanır.

## Sprint 07 · Özel pazaryeri

Yük listesi ortak tablo ve mobil kartları kullanır. İlan, teklif ve rezervasyon ayrıntıları klavye odağını yöneten ortak panelde açılır. Şirket değişiminde panel ve form durumu şirket kimliğiyle yeniden kurulur. Operasyon saatleri için çalışma alanındaki şirket saat dilimi kullanılır. Ticari doğrulama, ilan durumu ve tahmin verisinin kapsamı ilgili kaydın yanında belirtilir.

## Tasarım koruması

- Kullanıcı onayı olmadan marka renklerini değiştirme. Onay gerektiren görsel değişiklikleri ayrı raporla.
- Her sprint mevcut tasarım sistemini korur. Yeni sayfalar ortak bileşenleri ve packages/design-tokens/tokens.css değişkenlerini kullanır.
- Frontend değişikliklerinde görsel regresyon testleri zorunludur. pnpm build ve pnpm test:e2e çalıştır.
- Testleri geçirmek için referans ekranlarını değiştirme. Yeni referanslar için kullanıcı onayını ve kaynak commit'i kaydet.

Görsel kaynak [32928df entegrasyonu](docs/SPRINT_11_1_REPORT.md) ve ff6a696 ile eklenen [altı ekran](docs/screenshots/sprint-11.1-integration). Önceki sprint-11.1 klasörü tarihsel kanıttır. Tanıtım sayfası çalışma alanından bağımsızdır. 1440×900 karşılaştırmasında ortalama RGB kanal farkı 32'yi geçen 4×4 blok oranı %2 altında kalmalıdır. Referansların alındığı Windows ortamında aynı eşik tek tek pikseller için de zorunludur. Her ortamda ana palet, yazı ailesi ve kabuk ölçüleri ayrıca doğrulanır. Dinamik içerik ve yazı yumuşatma farklılıkları için tanınan bu pay renk ve ölçü kontrollerinden bağımsızdır.

CPIE için 0019f7d ile eklenen iki maliyet ara toplamını gerçek ekranda doğrula. Tam ekranı sakla. Yalnızca 11.1 ile karşılaştırılan ikinci çekimde bu iki satır yer almaz.
