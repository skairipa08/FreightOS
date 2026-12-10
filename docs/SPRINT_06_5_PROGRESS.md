# Sprint 06.5 ilerleme kaydı

## Başlangıç

Sprint 06 kabul commit’i `7875d9f`, doğrulanan Sprint 06 ucu `f38e215`. PR #4 açık taslak. Ucun iki Quality işi başarılı. Sprint 06.5 bu uçtan `sprint/06.5-vehicle-intelligence` dalında başladı. [Sprint 06 PR](https://github.com/skairipa08/FreightOS/pull/4) · [Başlangıç CI](https://github.com/skairipa08/FreightOS/actions/runs/48548689292)

Kullanıcının paylaştığı CPIE 0.2 araştırma belgesi 21 sayfa, 9 Aralık 2026. SHA-256 `f39bad8dd76d79ad2434ba8d629932d22940f496b58e465b8540872a5fde768f`. Sayfa 12’nin gider tablosu görsel olarak ve sayfa 13’ün teklif eşikleri metinden kontrol edildi. PDF çalışma ağacının dışında tutuluyor.

## A · Finans güvenilirliği

Uygulanabilir gider denetimi, değişken maliyet görünümü, filo toplamı ve varlık bazlı dağıtım, etap yakıtı ve gerçekleşen kâr farkının gelir/maliyet etkileri eklendi. P02 kaynak kalemleri ve AdBlue yuvarlaması birim testinde doğrulandı.

## B · Katalog altyapısı

Kaynak, aktarım partisi, değişmez katalog revizyonu ve karantina olayları ayrı tablolarda. Yerel NDJSON aktarımı, satır doğrulaması ve SHA-256 denetiminden geçer. Aynı dosya ve kaynak sürümü tekrarlanırsa katalog çoğalmaz. Katalog okuma API’si şirket üyeliğine, kalite özeti filo yetkisine bağlı. Küresel yazma komutları veritabanı işletim erişimi gerektirir.

## C · Kaynaklı başlangıç verileri

CPIE tablosundaki 20 marka için güncel ve eski aile adayları, beş C eğrisi, sekiz sınıf aralığı ve 16 karantina gözlemi işlendi. İki Ford teknik föyünden dört çekici varyantı, Schmitz Cargobull’dan bir dorse ve CNR ile Trucker’dan iki ayrı gözlem eklendi. EEA güncel yayın kaydı bulundu, doğrudan erişim zaman aşımına uğradı. [Kaynak ve aktarım rehberi](VEHICLE_CATALOG_SOURCES.md)

## D · CPIE ve katalog

Firma aracı katalog revizyonuna isteğe bağlı bağlanabilir. Ruhsatla doğrulanan bilgiler bağımsız saklanır. CPIE uygun özel profili, uyumlu A/B varyant eğrisini veya açıkça seçilen C eğrisini değerlendirir. Dorse, görev çevrimi, enerji, brüt kütle ve varsa aks koşulları kontrol edilir. Dorsesiz boş etap ayrı eğri kullanır. Tahminin katalog, kaynak ve profil sürümleri anlık görüntüde korunur. 11 birim ve 28 PostgreSQL entegrasyon testi geçti.

## E · Filo ve katalog arayüzü

Filo formu marka, model ailesi, kaynak dönemi ve motor/varyant seçimini, otomatik dolumu ve kullanıcı doğrulamasını tamamlıyor. Teknik katalog, aday aileler, gözlemler, eğri karşılaştırması ve kalite paneli erişilebilir dialog içinde açılır. Mobilde katalog bağlantısı ve CPIE P02 seçimi, masaüstünde iki tema ve TR/EN/DE akışı Playwright ile doğrulandı. ICCT ve Trucker kaynak incelemesi sonrası başlangıçta yedi B gözlemi bulunur.

## F · Kabul ve sürüm doğrulaması

Yerelde 60 test geçti. Temiz kurulum ve Sprint 06 yükseltmesi doğrulandı. Dokuz kurgusal ekran görüntüsü ve PostgreSQL katalog sayımları raporlandı. Paket taraması ve commit aralığı denetimi tamamlandı. [Sprint 06.5 raporu](SPRINT_06_5_REPORT.md)

Sprint 06 tabanlı taslak PR #5 açık. Kabul commit’i `c2c23ea` için GitHub Quality iki olayda başarılı. [Taslak PR #5](https://github.com/skairipa08/FreightOS/pull/5) · [Push CI](https://github.com/skairipa08/FreightOS/actions/runs/48558846073) · [PR CI](https://github.com/skairipa08/FreightOS/actions/runs/48559086231)
