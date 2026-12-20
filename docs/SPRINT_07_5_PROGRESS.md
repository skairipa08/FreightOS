# Sprint 07.5 ilerleme kaydı

## A · Başlangıç denetimi

- Başlangıç dalı `sprint/07-marketplace-bidding`, doğrulanan yerel ve uzak uç `1e50a6dc3d61a0a48c9aa4ad395b15de6574fdae`. Kabul commit’i `ce602ed50478ce63c2d594127b9ea406261148ec` geçmişte bulunuyor.
- Kararlı `main` yerel ve uzak olarak `065dfd67712e26fcb4a6407306ac4c1862f4bec3`. Sprint dalı `sprint/07.5-product-experience`.
- [PR #6](https://github.com/skairipa08/FreightOS/pull/6) taslak zincirinde açık ve başlangıç ucu için iki Quality koşusu başarılı.
- Node.js 24.23.0 ve pnpm 9.1.0 doğrulandı. Yerel servisler 3000 ve 3001, API hazırlık kontrolü başarılı. Geliştirme ve test bağlantıları farklı veritabanı adlarına sahip. Önceden değiştirilmiş Next.js tip bildirimi sprint dosya listesine alınmadı.
- `/app/[section]` başlangıçta dört kurgusal yükten besleniyordu. Filo, sürücü ve finans ekranları yol haritası metnine düşüyordu. `/private-workspace` organizasyon ve oturum kapsamlı API kullanıyordu.
- Başlangıç görselleri mevcut yerel Sprint 07 geliştirme sunucusundan 390 ve 1440 px genişlikte alındı.

## B · Ortak çalışma alanı

- Gruplu menü, masaüstü daraltma, mobil klavye odağı, ortak tablo ve form yüzeyleri. Eski demo kabuğu kaldırıldı.

## C · Demo senaryoları ve izolasyon

- Taşıyıcı ve gönderici seçimi, kurgusal şirketler, ayrı tarayıcı adaptörü, sıfırlama ve ayrı sorgu önbelleği.
- CPIE çekirdeği ortak pakete taşındı. P02 referansları birim ve tarayıcı testlerinde doğrulandı.

## D · Ticaret, sefer ve finans

- İlan sihirbazı, ülke filtreleri, teklif karşılaştırması, rezervasyon özeti ve araç/sürücü ataması. Teklif üzerinden CPIE ve sentetik P02 girdileri.

## E · Özet, iletişim ve mobil

- Motorlu araç ve dorse sayımları, izinli finans özeti ve gönderici taşıma işleri. TR/EN/DE bildirim metinleri ve mobil konuşma listesi.
- Playwright 360, 390, 768, 1024, 1440 ve 1920 px genişliklerini, odak iadesini ve Axe denetimini kapsıyor.

## F · Tanıtım ve doğrulama

- Ana sayfa, demo rol seçimi ve hesap girişi güncellendi. Kurgusal arayüz ekranları ürün tanıtımında kullanılıyor.
- Önceki test koşularının verilerinden bağımsız doğrulama için geçici PostgreSQL/PostGIS örnekleri ayrıldı. Geliştirme veritabanı sıfırlanmadı.
- Test, ölçüm, gönderim ve CI sonuçları [sprint raporunda](SPRINT_07_5_REPORT.md) izlenir.
