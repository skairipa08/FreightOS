# Araç kataloğu kaynakları ve içe aktarma

| Kaynak | Sürüm ve kapsam | Kullanım |
|---|---|---|
| FreightOS CPIE teknik referansı | 0.2, 9 Aralık 2026. S. 3–6, 12–13 ve 17. | Kimlik adayları U, araştırma eğrileri ve araç sınıfı aralıkları C. Doğrulanmamış tüketim gözlemleri karantinada. Kaynak PDF yerel. |
| Ford Trucks | Eylül 2024 GEN1.5 ve Şubat 2025 GEN2 teknik föyleri. | Üretici tarafından bildirilmiş seçili teknik olgular. Yayın tarihi üretim yılına çevrilmez. [2024](https://media.fordtrucks.com.tr/Uploads/aracteknikfoyleri_131124/en/f-maxseries-en.pdf) · [2025](https://media.fordtrucks.com.tr/Uploads/11nisanteknikfoylertr/f-maxserisi-tr.pdf) |
| Schmitz Cargobull | S.CS PAPER teknik sayfası. | Tenteli ürün tipi ve palet kapasitesi. İç ölçüler, rota için dış ölçü gibi kullanılmaz. [Üretici](https://www.cargobull.com/en/products/curtainsider/curtainsider-semi-trailer/s-cs-paper) |
| Trucker | 01/2025 Volvo FH Aero 500 yol testi ve karşılaştırma paneli. | Dört B gözlemi. AdBlue’nun oransal dahil edildiği 32 t, 342,8 km karma test ve bağımsız panel değerleri ayrı tutulur. [Yol testi](https://www.volvotrucks.com/content/dam/volvo-trucks/markets/global/news-stories/fh-aero-test-results/final_SD_eng_TR_01_2025_Volvo_mAnz_WZ.pdf) |
| CNR | 2025, Fransa dizel uzun mesafe örneklemi. | B filo gözlemi. Araç varyantı ve tekil çalışma eğrisi atanmaz. [CNR](https://www.cnr.fr/espaces/2/indicateurs/5?noContext=1) |
| ICCT | 2017 teknoloji simülasyonu ve 2018 karşılaştırmalı ölçüm. | Kaynak başına bir B gözlemi. 2015 referans simülasyonu ve kontrollü 2018 ölçümü farklı yöntemlerle saklanır. [2017 çalışma](https://theicct.org/publication/fuel-efficiency-technology-in-european-heavy-duty-vehicles-baseline-and-potential-for-the-2020-2030-timeframe/) · [2018 çalışma](https://theicct.org/publication/comparison-of-fuel-consumption-and-emissions-for-representative-heavy-duty-vehicles-in-europe/) |
| EEA HDV | 2024–2025 yayını 29 Temmuz 2026. Raporlayıcı makamlar ve üreticilerden yeni tescil/sertifikasyon. | Yayın metadatası bulundu. Bu ortamdan Datahub veri bağlantısı 20 saniyede 0 bayt ile zaman aşımına uğradı. Güncel ham dosya ve sözlük eşleşmesi doğrulanmadı, 0 satır işlendi. Önceki sürümün CC BY 4.0 şartı güncel dosyaya varsayımla taşınmaz. [EEA Datahub](https://www.eea.europa.eu/en/datahub/datahubitem-view/13f5615a-0524-4a18-9666-7165e55c11ba) · [EEA veri politikası](https://www.eea.europa.eu/en/datahub/eea-data-policy/) |
| VECTO | Avrupa Komisyonu sertifikasyon aracı, görev çevrimi ve yük sınıfı bazlı çıktı. | Katalog teknik alanları için referans. Simülasyon çıktısı yol ölçümü sayılmaz, gram CO₂ veya MJ değerinden otomatik dizel tüketimi türetilmez. [VECTO](https://climate.ec.europa.eu/areas-action/transport-decarbonisation/road-transport/vehicle-energy-consumption-calculation-tool-vecto_en) |
| Eurostat, ACEA, TÜİK | Eurostat `road_eqs`, ACEA 2026 raporu ve TÜİK taşıt kayıt bülteni. | Pazar ve stok istatistiği. Varyant eşleştirmesi için bireysel teknik kayıt üretilmedi. [Eurostat](https://ec.europa.eu/eurostat/cache/metadata/en/road_eqs_esms.htm) · [ACEA](https://www.acea.auto/publication/report-vehicles-on-european-roads-2026/) · [TÜİK](https://data.tuik.gov.tr/Bulten/Index?p=Motorlu-Kara-Tasitlari-Aralik-2025-54047) |

## Yerel aktarım

`pnpm build` ve veritabanı migrasyonundan sonra, veri yöneticisi kaynak bildirimi ve normalleştirilmiş NDJSON verir.

```text
pnpm catalog:validate <manifest.json> <records.ndjson>
pnpm catalog:import <manifest.json> <records.ndjson>
pnpm catalog:seed
pnpm catalog:report
```

Bildirim `key`, `publisher`, `version`, `license`, `permission`, `scope`, `retrievedOn`, varsa HTTPS `url` ve kaynak SHA-256 alanlarını taşır. Aktarım dosyasının SHA-256’sı ayrıca hesaplanır. `validate` bağlantısız prova yapar. `import`, işlemi veritabanına uygular. `seed` yukarıdaki onaylı başlangıç tablosunu tekrar üretir. `report` veritabanı sayımlarını verir.

Üretici/model tanımları kanonik küçük harfli `key` ile, alanlar [katalog sözleşmesindeki](../packages/contracts/src/catalog.ts) birimlerle aktarılır. Her satır tek JSON nesnesidir. Büyük dosya satır akışında okunur. Geçersiz satırın kimliği ve hash’i karantinaya girer; ham satır atılır. Lisans incelemesi açık dosya `UNCONFIRMED` olarak işaretlenir. Yeni imzalı dosya veya düzeltilen kaynak bildirimi ayrı aktarım partisi üretir. Tekrarlanan ve aynı SHA-256’ya sahip parti idempotenttir.

EEA dosyasına erişildiğinde sürüme ait lisans ve teknik sözlük önce doğrulanır. Ham CSV ve SQL dosyaları yerel tutulur. Üretici, aile, araç kategorisi, güç, aks, kütle ve bilinen emisyon alanları açık eşlemeyle NDJSON’a dönüştürülür. Araç kimlikleri ve kişisel alanlar eşlemeye dahil edilmez. Sertifikasyon çevrimleri ve birimler ham tanımıyla korunur.
