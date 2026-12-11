# FreightOS tasarım sistemi

## Görsel yön

Endüstriyel sinema ve Avrupa karayolu operasyonları. Ana sayfa çelik tonlu lojistik fotoğrafları, karbon zemin, sinyal yeşili ve mineral renkli ürün anlatımıyla ilerler. Fotoğraflar özgün, temsili sahnelerdir. Ürün durumu ilgili yüzeylerde belirtilir.

## Token ve tipografi

Karbon `#0B1015`, çelik `#192630`, sinyal yeşili `#32D6A0`, amber `#E9A23B`, açık yüzey `#F4F6F8`. Renk ve ölçü kaynakları `packages/design-tokens/tokens.css` içindedir. Demo ve özel çalışma alanı `workspace-sprint-02.css` içindeki açık ve koyu yüzey token’larını paylaşır. Açık temada kontrol, durum ve bağlantı metinleri daha koyu yeşil kullanır.

Space Grotesk başlık ve sayıları, DM Sans gövde metni ve kontrolleri taşır. Fontlar yerel Fontsource dosyalarından yüklenir. Büyük tanıtım başlıkları dengeli satır sonları kullanır. Tablolarda birim bilgisi, mobil kartlarda hat ve durum önceliklidir.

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
