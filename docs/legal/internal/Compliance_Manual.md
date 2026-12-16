# 09 · Uyum ve olay yönetimi

> TR-0.1 · 16 Aralık 2026 · İnceleme taslağı. Yürürlükte değildir. [Hazırlık kaydı](../README.md)

Yalnız boş şablon ve iş kuralları depodadır. Doldurulmuş kayıtlar, müşteri ve personel bilgileri, tedarikçi sözleşmeleri ve teknik olay ayrıntıları özel erişimli kayıt alanında tutulur. Her görev için sorumlu ve yedek kişi belirlenir. Açılış öncesi isimleri eksik görevler kapatılamaz.

## Veri envanteri ve imha

Her işlem satırına süreç sahibi, ilgili kişi, alanlar, kaynak, amaç, dayanak, menfaat dengesi, rol, alıcı, ülke, sistem, erişim, başlangıç olayı, süre, imha yöntemi ve son test kanıtını yaz. Değişen servis ve yeni fiyat programında tekrar değerlendir. Aşağıdakiler mühendislik hedefleridir. Özel yasal süresi veya ispat gerekçesi olan kayıtları ayrı sınıflandır.

| Kayıt | Başlangıç ve önerilen işlem | Yetkili |
|---|---|---|
| Sahipsiz geçici yükleme | Oluşumdan 24 saat sonra temizle | Operasyon |
| Yükleme hakkı | Önerilen 60 dakika, ilk başarılı yazım veya iptal anından erken olanında kapat | Operasyon |
| Hata kaydı | Oluşumdan 30 gün sonra sil, istek gövdesi ve anahtar yazma | Teknik |
| Olağan güvenlik kaydı | 90 gün sonra sil, açık olayın kanıtını ayır | Güvenlik |
| 5651 trafik verisi | Rol ve ikincil mevzuat kararıyla 1–2 yıl bandında kesin süreyi yaz, içerik saklama | Hukuk ve güvenlik |
| Fatura, defter ve ticari belge | VUK ve TTK kapsamı ile başlangıç tarihini mali müşavir belge türü bazında belirler | Mali işler |
| Sefer, ePOD ve çalışan verisi | Müşteri talimatı ve hukuki süre bitiminde dosya, önizleme ve indeksleri tasfiye et | Müşteri sorumlusu |
| Sözleşme, indirim ve kampanya eşleştirmesi | Program bitimi ve uygun ispat süresini ayrı belirle. Sahip, plaka ve işletme özetlerini kişisel veri gibi koru | Ticari operasyon |
| Yedek | Önerilen 30 günlük döngü, geri yüklemede silme listesini tekrar uygula | Teknik |
| İmha kanıtı | İşlemden itibaren en az 3 yıl. İçeriği kopyalama | Uyum |

Çıkış için önerilen 30 gün salt okunur erişim süresini mevcut geçmiş ve dışa aktarma haklarıyla uzlaştırmadan otomatik silme açma. Kanuni saklama kilidinde kayıt sınıfı, gerekçe, karar sahibi, başlangıç, sonraki kontrol ve kaldırma kaydı tut. Kilidi tüm şirkete yayma. İmha kaydına yöntem, kapsam, tarih, sonuç, istisna ve doğrulayan kişiyi ekle.

## Başvuru ve veri çıkışı

1. Tüm geçerli başvuru kanallarını izle. İlk alım zamanını, rolü ve en geç 30 günlük süreyi kaydet. Müşteri adına işlenen talebi gecikmeden işletmeye ilet.
2. Kimliği orantılı doğrula. Diğer şirket veya teslim alanların verilerini ayır. Sistem, dosya, destek, aktarım ve yedek sorumlularını belirle.
3. Düzeltme ve silme taleplerinde dayanağı ve gerekli bildirim yapılacak alıcıları kaydet. Otomatik ret için farklı yetkiliye insan incelemesi aç.
4. İç kontrolü 20. günde tamamla. Gerekçeli yanıtı güvenle ilet, teslim kanıtını kaydet. Başvurunun kendisiyle şirket dışa aktarımını karıştırma. Toplu JSON çıktısı finansal ve üçüncü kişi bilgisi içerebilir.
5. İmha politikasının zorunluluğunu ve dönemini doğrula. Her silmede türevler, erişim bağlantıları ve yedekten dönüşü örnekle.

## Olay anında

İlk gören kişi tespit ve öğrenme zamanını ayrı kaydeder. Etkilenen bağlantıyı veya hesabı sınırlar, asgari olay kanıtını bütünlüğünü koruyarak ayırır ve güvenlik sorumlusu ile yedeğine derhal haber verir. Kök nedenin tamamlanması bildirim için beklenmez.

| Eşzamanlı değerlendirme | İşlem ve kanıt |
|---|---|
| 7545 m.7 kapsamındaki zafiyet veya olay | Siber Güvenlik Başkanlığına gecikmeksizin güncel resmî kanal üzerinden bildirim. Kişisel veri değerlendirmesini bekleme. Başvuru numarasını sakla |
| Sağlayıcı veri işleyense | Müşterinin olay irtibatına gecikmeksizin bilgi, kapsam ve düzenli güncelleme |
| Sağlayıcı veri sorumlusu ve bildirim gerektiren ihlal varsa | Öğrenmeden itibaren gecikmeksizin ve en geç 72 saat içinde Kurula bildir. Eksikleri aşamalı tamamla, gecikmeyi gerekçelendir |
| Etkilenen kişiler | Belirlendikten sonra makul en kısa sürede anlaşılır biçimde risk, tarih, veri türü, önlem ve iletişim ilet |

Kapanışta etkilenen kayıt ve kişi gruplarını, zaman çizelgesini, alıcıları, bildirmeme gerekçesi varsa karar sahibini, kök nedeni, düzeltmeyi ve tekrar testini kaydet. İlk gerçek veri öncesinde hem kişisel veri içermeyen zafiyet hem şirketler arası yanlış belge erişimi tatbikatı yap. Makam talebinde yetki, usul, kapsam ve gizlilik kararını doğrula, güvenli teslim tutanağı al.

## Tedarikçi ve yönetici denetimi

Her servis için ürün, ülke, alt işleyen, uzaktan erişim, veri alanları, maliyet, ticari kullanım, atıf, önbellek, türev kullanım, saklama, silme kanıtı, aktarım aracı ve sona erme tarihini doldur. Standart sözleşmede son imzadan itibaren beş iş günlük Kurum bildirimini takip et. Eksik kayıtta entegrasyonu kapat.

Katalog, pilot tarih istisnası, kupon, partner geliri ve yönetici listesi değişikliklerinde talep, gerekçe, önceki ve sonraki değer, aktör, ikinci kontrol ve işlem kimliğini özel kayda al. Aylık erişim ve kota mutabakatı yap. Fiyat değişiminde eski kabulün tutarını kontrol et. Gerçek ödeme verisi, sır ve erişim anahtarı kaydetme.
