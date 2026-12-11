# Yol haritası

1. **Sprint 01–02** · Web tanıtımı, tarayıcı demosu, işlev ve erişilebilirlik testleri.
2. **Sprint 03** · Gerçek PostgreSQL üzerinde oturum, organizasyon üyeliği, özel yük kaydı, audit ve OpenAPI. Demo ayrı rotada çalışır.
3. **Sprint 04** · GitHub sürüm kontrolü, PostgreSQL yedekleme, kayıt, şirket kurulumu, yerel doğrulama/kurtarma, ekip yönetimi ve oturum temizleme komutu. Sonraki üretim işleri için e-posta sağlayıcısı, gizlilik metni, hesap kapatma, zamanlanmış bakım ve audit saklama politikaları.
4. **Sprint 05** · Şirkete özel filo, sürücü, tek yükten sefer, operasyon durumları, planlama ve PostgreSQL özeti.
5. **Ürün doğrulaması** · Envanterden tek bir müşteri akışını doğrulama. Açık yük yayını, teklif ve taşıma durumları için paylaşım sözleşmeleri.
6. **Operasyon entegrasyonları** · Harita, kamyon rotası, GPS, belgeler, finans ve bildirimler. Veri ve servis lisanslarının doğrulanması.
7. **Diğer istemciler** · Web iş akışları olgunlaştığında mobil ve masaüstü.

## CPIE · Stratejik ürün çekirdeği

| Sprint | Ürün hedefi |
|---|---|
| 06 | Deterministik tahmin, kârlılık, teklif eşiği, gider defteri ve mutabakat. |
| 06.5 | Avrupa ağır vasıta katalog temeli, EEA HDV, VECTO, doğrulanmış tüketim, enerji ve kaynak güveni. |
| 07 | Açık yük pazaryerinde teklif öncesi maliyet ve kâr tahmini. |
| 07.5 | Tarayıcı demosu ve özel çalışma alanının deneyim uyumu, CPIE örnekleri, mobil ticaret, operasyon ve bildirimler. |
| 08 | Araç, yük, boş kilometre ve kârlılık odaklı eşleştirme. Araç ve treyler planlama ayrımı, gelişmiş filtreler ve Gantt. |
| 09 | Kamyona özel yönlendirme, otomatik mesafe, araç kısıtları, toll ve geçiş olayları. Otomatik mesafe ve toll bağlayıcı ürün hedefidir. |
| 09.5 | Geçmiş ve canlı trafik, ETA bazlı hava, rüzgâr, eğim ve sınır beklemesi. |
| 09.6 | Birleşik CPIE, alternatif rota, dönüş yükü kârlılığı, yakıt alımı optimizasyonu ve AI karar açıklamaları. |
| 11 | Firmalarla pilot. Fatura, yakıt, telemetri ve operasyon kayıtlarıyla tahmin hatasının ölçümü. |
| 12 | Yeterli saha verisinden sonra öğrenme, araç kalibrasyonu ve risk ayarlı optimizasyon. |

06.5 başlangıç kataloğu ve P02 kalem doğrulaması tamamlandı. EEA ham veri eşlemesi ve daha geniş marka/dorse kapsamı veri çalışmasında açık. 07’de fiyat eşiğini pazaryerine taşırken kapsam ve kanıt düzeyi teklifte korunacak. CPIE 0.2’nin pilot hedefleri yakıt ve toplam maliyet ortalama mutlak yüzde hatası için <%10, yeterli araç verisinde özel yakıt tahmini için <%5 ve kaynağın/eksikliğin izlenebilirliği için %100. Pilot ölçümü planlı.

## Vehicle Data Expansion

- EEA ağır vasıta ham dosya erişimi ve doğrulanmış alan eşlemesi.
- VECTO veri setlerinin kaynak, sürüm ve lisans koşullarının doğrulanması.
- Mercedes-Benz, Volvo, Scania, MAN, DAF, Renault Trucks, Iveco ve diğer üreticilerin teknik varyantları.
- Dağıtım hakları doğrulanan kaynak lisansları ve gerçek filo tüketim kalibrasyonu.

Bu iş paketi pazaryeri pilotunun dışında ilerler. Sprint 08 eşleştirmesi için pilotun yayın, teklif, rezervasyon, gizlilik ve sefer akışları kabul edilmelidir. Katalog kapsamı ve CPIE eksik veri davranışı eşleştirme girdilerinde görünür kalmalıdır.
