# ADR 11.5 · Ticari araç ve çoklu taşıma

13 Aralık 2026 · Yerel uygulama kararı

## Kimlik ve sorumluluk

Sözleşme, rezervasyon ve fiziksel seferin ömürleri farklıdır. İlanın paketleri ve paylaşım izni teklif seçimi sırasında dondurulur. TransportBooking gönderiyi, SharedPlan önerilen tek araç programını, PlanBooking üyeliği temsil eder. Araç sınıfı, yükleme alanı, ekipman ve enerji ayrı tutulur. Asset ruhsat değerleri şirket kapsamındadır. İçe aktarma bu değerleri değiştirmez. Katalog kaynakları ve şirket tüketim profili ayrı denetlenir.

## Karar

* Trip eski yük bağlantısını ilk iş üzerinden korur. Tüm yükler için PlanBooking kullanılır. İkinci gönderinin belgesi ilk gönderiden alan devralamaz. Eski tek yük işlemleri ortak sefer durumunu değiştiremez.
* Taslaklar kapasite ayırmaz. Plan sahibi yeni bir sıra veya iş kümesi seçtiğinde yeni UUID ile yeni taslak oluşur. Her aday dizi bütün seçili işleri kapsar. UNASSIGN işlemi yalnız hareket etmemiş ve aktif belgesi veya defter hareketi bulunmayan sefer içindir. Bağlantılar iptal edilir. İşler yeni plan için onaylı kalır. Alt küme karşılaştırması ilk işi korur ve yalnız kullanıcı seçimiyle ayrı bir taslak açar. Diğer sözleşmeler geçerliliğini korur.
* PostgreSQL serializable yazma işleminde sürüm, sahiplik, zaman çakışması, ruhsat, gönderi, sürücü ve kapasite yeniden denetlenir. Azami 15 dakikalık tahsis sefer başlangıcını aşmaz. Aynı komut ve sürüm tekrarı yeni iş üretmez. Sonraki komut güncel sürümü gerektirir.
* Yol sorguları işlem dışında yapılır. Her yol incelemesinin sonucu PlanEvent içinde bacak, sağlayıcı, rota görüntüsü kimliği ve fiyat bilgisiyle tutulur. Sonuç yazılırken sürüm ve girdiler karşılaştırılır. Yol, ücret veya enerji eksikse hesaplanamayan değer null kalır. Uzak servis olmadan operasyon yetkilisinin kontrol notu saklanabilir. Bu işlem doğrulanmış sürüş izni sağlamaz.
* Her durak olayında satır sırası ve miktar korunur. PlanEvent ile yeniden oynatılan yük durumu sayesinde eksik miktar kendiliğinden kapanmaz. ePOD sefer, durak ve miktar ile eşleşir. Paylaşılan bağlantı bir işe bağlıdır. Başka gönderilerin rotası, tutarları, imzaları ve açıklamaları dışarı verilmez. İptal ve süre sonu mevcut takip servisindedir.
* CPIE ticari senaryoyu ve defter toplamlarını ayrı hesaplar. Varsayılan dağıtım ağırlığa göredir. İkinci seçenek onaylı planın doğrulanmış bacaklarında her gönderinin araçta kaldığı kg × km toplamıdır. Boş yaklaşım dahil tüm ortak gider kuruş cinsinden en büyük kalan yöntemiyle dağıtılır. Payda sıfırsa veya durak, yük ya da yol kanıtı uyuşmazsa tüm gider dağıtılmadan tutulur. Gerçek gider dağıtımında da aynı sözleşme esası korunur. Hesaplar farklı para birimi veya vergi esasında birleştirilmez.

* Karşılaştırma hedefi plan girdisinde saklanır. Maliyet ve yol incelemesi eksiksiz seçenekler kâr, boş km veya toplam km hedefine göre sıralanır. Önce ilk işin kâr farkı hesaplanır. Eksik seçenekler sırasız kalır. Onay ve rezervasyon her zaman ayrı bir işlemdir.

* İlave ilan taraması, mevcut sırayı sabit tutar. İlanın kamusal alanlarından geçici bir aday türetir. Ek gelir, sözleşme ve rezervasyon kaydetmez. Bir sonraki planlı sefer ayrı bir konum ve süre kısıtıdır. Konumlanma bacağı bu işlerin maliyetine eklenmez.
* Yükün fiili durumu paket satırı bazında olaylardan türetilir. Reddedilen mal araçta kalır. Hasarlı teslim adedi kanıtla karşılaştırılır. Eski bir olayın miktarı bilinmiyorsa sıfır hasar varsayılmaz.

* Bir durak kesilirse yetkili operatör RESCHEDULE ile aynı konumda yeni saat kaydeder. Güncellenen araç ve sürücü zaman aralığı yeniden denetlenir. Önceki ekonomik senaryo korunur. Kalan kesim hesabı ancak yük ve zaman varsayımları geçerliyse gösterilir.

* Çalışan sefer için sürüm ve elle girilen çıkış adresi taşıyan yol sorgusu ayrı bir olaydır. Sürücü takibi yapılmaz. Durak sırası ve ilk tahmin korunur. Yük veya zaman değişiminde önceki kalan tahmin kullanılmaz. Sonraki fiziksel olay, yeni sorgu veya 15 dakika sonunda kalan hesap yenilenmelidir.

## Sonuçlar

Kısmi teslimat sonraki durağa geçişi bekletir. Birleşik seferi taşıma sırasında bölme ve başka araca aktarma yoktur. Programın tümü aynı araçta ayrılır. Aynı zaman diliminde ayrı planların kalan kapasiteyi kullanması engellenir. Kaynak veya fiyat değişiminden sonra eski taslak saklanır ve yeni hesap gerekir. Gerçek ağ, dingil, mevzuat ve kalibrasyon kapsamı [kabul kaydında](../SPRINT_11_5_REPORT.md) belirtilmiştir.
