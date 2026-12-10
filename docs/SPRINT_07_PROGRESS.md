# Sprint 07 ilerleme kaydı

## A · Başlangıç ve veri modeli

Sprint 06.5 ucu `a75928a`, kabul commit’i `c2c23ea`. Aradaki fark iki rapor dosyası. Beş açık taslak PR zinciri ve PR #5’in iki Quality sonucu doğrulandı. Kararlı `main` (`065dfd6`) tabanın atasıdır. Sprint dalı `sprint/07-marketplace-bidding` açıldı. Yerel Next geliştirme dosyasındaki mevcut değişiklik sprint kapsamı dışındadır.

Ürün ağacı ve envanterde Modül 01/1–12 okundu. İlan, teklif, rezervasyon, mesaj, bildirim, kayıtlı ilan, özel CPIE tahmini ve şablon modeli eklendi. Pilot erişim varsayılan kapalıdır. Rezervasyonun etkin ilan başına benzersizliği PostgreSQL kısmi indeksi ile korunur.

## B · İlan ve listeleme

PostgreSQL üzerinde taslak, açık yayımlama, duraklatma, iptal, revizyon ve kayıtlı ilan API’si eklendi. Ülke/şehir, tarih, yük, ekipman, ağırlık ve tek para biriminde fiyat filtreleri sunucuda çalışır. Ayrıntılı adres ve kişi alanları ilan sahibine ayrıdır. Pilot yetkisi veritabanı işletim komutuyla açılır. API ve sözleşme derlemesi, 11 birim testi ve migrasyon doğrulaması geçti.

## C · Kapalı teklif ve müzakere

İlan başına şirketin tek teklif kaydı, değişmez revizyonlar, işlem anahtarı ve teklif olayları eklendi. İlan sahibi gelen teklifleri, taşıyıcı kendi teklifini okuyabilir. İlan düzenlenince aktif teklifler eski revizyonda kalır ve yeniden onay ister. Karşı teklif, taşıyıcı revizyonu, kabul, ret ve geri çekme uçları eklendi.

## D · Rezervasyon ve operasyon

Seçilen teklif ve ilan revizyonu rezervasyona bağlı. Taşıyıcı onayı anlaşılmış navlunla taşıyıcıya özel yükü aynı işlemde oluşturur. Sefer mevcut kapasite ve müsaitlik kontrollerinden geçer. Gönderici ortak durumu görür. Gerçekleşen finans defteri oluşmaz. Üç bağımsız şirketle teklif izolasyonu, eşzamanlı seçim ve tekrar onayı dahil 29 PostgreSQL entegrasyon testi geçti.

## E · Özel CPIE tahmini ve iş araçları

- Teklif öncesi tahmin aynı CPIE hesaplayıcısını kullanır. Kaydedilen girdi ve çıktı taşıyıcının özel alanındadır. Teklif API'si hesap kimliğini karşı tarafa iletmez.
- Doğrudan talep, tarihleri yeniden girilen şablon, teklif taraflarına özel metin mesajları, organizasyona özel bildirimler ve pazaryeri sayaçları eklendi.
- Temiz bir PostgreSQL şemasında 29 entegrasyon testi geçti. Yeni akış CPIE eksik maliyeti ve izolasyonu, mesaj tekrarları, erişim ihlalleri, bildirimin okunması, doğrudan talep ve şablon taslağını kapsıyor.

## F · Özel çalışma alanı ve kabul

- `c3b4486` özel ilan, pazaryeri, teklif, taşıma işi, mesaj ve bildirim ekranlarını mevcut çalışma alanına bağladı. Gönderici özel yükten açık kullanıcı eylemi ile taslak açabilir. Taşıyıcı onaylanan işten sefer planını açabilir.
- Temiz PostGIS üzerinde 29 entegrasyon testi geçti. Tarayıcıda iki ayrı uygulama hesabı ve üç pilot şirketle yayın, özel CPIE, teklif karşılaştırma, karşı teklif onayı, rezervasyon, mesaj ve operasyon bağlantısı doğrulandı. 17 kurgusal ekran kanıtı kaydedildi.
- Geçiş, boş şema, bağımlılık taraması ve 50.000 ilanlık PostgreSQL sorgu planı tamamlandı. Kapanış ve CI kayıtları [sonuç raporunda](SPRINT_07_REPORT.md) tutulur.
- Kod ve kabul kanıtları `ce602ed` ucuyla gönderildi. [PR #6](https://github.com/skairipa08/FreightOS/pull/6) Sprint 06.5 tabanına taslak açıldı. [Güncel dal ucu CI kontrolleri](https://github.com/skairipa08/FreightOS/pull/6/checks)
