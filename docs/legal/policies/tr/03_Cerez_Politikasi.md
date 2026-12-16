# 03 · Çerezler ve tarayıcı depolaması

> TR-0.1 · 16 Aralık 2026 · İnceleme taslağı. Yürürlükte değildir. [Yayın koşulları](../../README.md)

Tarayıcı, oturumunuzu sürdürmek ve seçtiğiniz görünümü hatırlamak için küçük kayıtlar tutabilir. Bazıları tarayıcı kapatıldığında da kalır. Bir tercihin kaydedilmesi reklam izni vermez.

| Alan | Amaç ve tetikleyici | Süre ve kontrol |
|---|---|---|
| Oturum ve istek güvenliği | Giriş sonrası hesabı doğrulama ve yetkisiz isteği önleme | [Canlı çerez adları, süreleri ve alan adları ağ testiyle doldurulacak]. Oturum kapatılınca sunucu erişimi sonlandırılmalı |
| freightos-theme | Seçtiğiniz temayı bu cihazda gösterme | Yerel depolama, değiştirene veya site verisini temizleyene kadar |
| freightos-account-language | Hesap dilinizi hatırlama | Yerel depolama, değiştirene veya silene kadar |
| Davet anahtarı | Davetle kayıt sırasında akışı tamamlama | Sekme oturumu, tamamlanmada temizleme. Sunucu geçerliliği ayrıca sınırlı |
| freightos-demo-route-prefill ve demo durumu | Örnek veriyi ekranlar arasında taşıma | Sekme oturumu, ön doldurma okunduktan sonra kaldırılır. Gerçek belge girmeyin |

Tarayıcınızdan site verilerini temizleyebilirsiniz. Oturum kaydı engellenirse giriş ve korumalı işlemler çalışmayabilir. Tercih saklanmazsa varsayılan görünüm kullanılabilir. Ortak cihazlarda çıkış yapın.

Pilot için reklam, oturum tekrarı ve davranışsal izleme öngörülmüyor. Referans kodu doğrudan formdan alınır. Harita, font, hata izleme ve diğer dış istekler çerez bırakmasa bile IP veya konum aktarımı bakımından incelenir. [Etkin üçüncü taraf, ülke, amaç ve dayanak bilgisi ağ testiyle tamamlanacak.]

Rıza gereken amaçlar izin öncesinde çalıştırılmaz. Kullanıcı aynı görünürlükte kabul, ret ve tercih yönetimine erişir. Seçimler amaç bazında değiştirilebilir. Reddetmek temel hesaba erişimi engellemez. Saklama veya sağlayıcı değişikliğinde liste güncellenir. Haklar için [aydınlatma ve başvuru](02_Gizlilik_ve_KVKK.md).
