# Sprint 06.5 · Araç kataloğu ve CPIE kaynak doğrulaması

## Başlangıç

Geliştirme dalı `sprint/06.5-vehicle-intelligence`, Sprint 06 kabul commit’ini (`7875d9f`) içeren `f38e215` ucundan açıldı. Başlangıçta çalışma ağacı temizdi. Sprint 04–06 zincirindeki dört PR açık taslaktı. Sprint 06’nın son iki Quality işi başarılı. [PR #4](https://github.com/skairipa08/FreightOS/pull/4) · [Sprint 06 CI](https://github.com/skairipa08/FreightOS/actions/runs/48548689292)

Kullanıcının sağladığı CPIE teknik referansı 21 sayfa, sürüm 0.2, tarih 9 Aralık 2026. SHA-256 `f39bad8dd76d79ad2434ba8d629932d22940f496b58e465b8540872a5fde768f`. Kapsam kararı için s. 2–6 ve 14–21, matematik ve mutabakat için s. 10–13 okundu. S. 12 gider tablosu sayfa görüntüsüyle karşılaştırıldı. Kaynak belge yerel tutuldu.

## Finans düzeltmeleri

- Tam ekonomik maliyet kontrolü sefer koşulu, çekici/dorse ve uygulanabilir gider matrisini kullanır. Çıkarılan gider satırı gerekiyorsa eksik olarak yeniden doğar. Açık muafiyetin gerekçesi ve sefer politikası tahmine kaydedilir. Değişken maliyet görünümü bilinen gideri gösterir. Eksik kapsamda kesin toplam, kâr ve teklif eşiği boş kalır.
- Şirket ve varlık maliyetleri ayrı dağıtılır. 24.000 EUR ve 1.000.000 filo kilometresi testte 0,024 EUR/km üretir. Varlık kilometresi, gün, araç başına ve gerekçeli manuel oran ayrıca desteklenir.
- Tahmin farkı, gerçekleşen eksi tahmini gelir ile tahmini eksi gerçekleşen gider olarak gösterilir. Tarayıcıdaki kayıtlar €950 tahmini gelir, €183,98 tahmini gider ve −€98 gerçekleşen kârdan −€910 gelir etkisi ve +€45,98 maliyet etkisi üretir. Tahsilat durumu gelir tutarından ayrı kalır.
- Maliyet profilleri ve tahmin kaynakları okunabilir alanlarla gösterilir. Komisyon tutarı ve oranı ayrı etiketlenir. Oran girişleri yüzde, miktarlar dil ve birime göre biçimlenir. €40/L stres senaryosu saklanır ve yakıt fiyatı uyarısı gösterilir.

### P02 kalem bazında mutabakat

| Kalem | Beklenen ve testte hesaplanan EUR |
|---|---:|
| Yüklü yakıt | 826,20 |
| Boş yakıt | 126,00 |
| Otoyol ve vinyet | 310,00 |
| Köprü ve tünel | 50,00 |
| Sürücü işçiliği | 390,00 |
| Harcırah | 160,00 |
| Bakım | 154,00 |
| Lastik | 66,00 |
| Çekici amortismanı | 190,00 |
| Dorse amortismanı | 60,00 |
| Sigorta, vergi ve izin | 90,00 |
| Ofis, GPS ve diğer sabit | 100,00 |
| AdBlue | 20,00 |
| Park | 25,00 |
| Gümrük ve belge | 35,00 |
| Komisyon | 150,00 |
| **Komisyon dışı gider** | **2.602,20** |
| **Toplam gider** | **2.752,20** |

Hesap 634,8 L dizel, €247,80 kâr, %8,26 marj, €2.739,16 başabaş ve €3.252,75 hedef navlun üretir. Belgedeki yaklaşık AdBlue birim fiyatı `~0,595` ve toplamı €20,00’dır. Testte %5,3 × 634,8 L = 33,6444 L için yaklaşık tarifenin temsili hassas değeri 0,59445 EUR/L kullanıldı. Decimal satır sonucunu en yakın sente, eşitlikte yukarı yuvarlar. İki gruplanmış sabit gider kalemi belgedeki kapsamıyla korunur.

## Kaynaklı katalog

`CatalogSource`, `CatalogImportBatch`, `CatalogRecord` ve `CatalogReviewEvent` kaynak, parti, değişmez revizyon ve karantina olaylarını saklar. Marka ve model ailesi filtre ve sayım için ayrı normalize edilir. Motor ve teknik alanlar varyantın sıkı tipli kaydında tutulur. Tüketim eğrileri, aralıklar ve gözlemler ayrı kayıt türleridir. Ortak katalog ile şirket özel filo ve `FinanceProfile` kayıtları ayrıdır.

| Kaynak | İşlenen | Kataloğa kabul | Karantina |
|---|---:|---:|---:|
| CPIE 0.2 başlangıç matrisi | 119 | 103 | 16 |
| Ford Trucks 2025 ve 2024 | 4 | 4 | 0 |
| Schmitz Cargobull | 1 | 1 | 0 |
| Trucker yol testi ve paneli | 4 | 4 | 0 |
| ICCT 2017 ve 2018 | 2 | 2 | 0 |
| CNR 2025 | 1 | 1 | 0 |
| EEA HDV ve diğer pazar istatistikleri | 0 | 0 | 0 |

Yerel PostgreSQL başlangıç kataloğu veri sürümü `d98fe7712da6`. 21 marka, 91 marka/aile birleşimi, 5 teknik varyant, 7 gözlem ve 5 eğri var. A/B/C/U dağılımı **5/7/13/106**. U sayısı 90 aday aile ve 16 karantina gözleminden oluşur. Teknik zorunlu alan kapsamı seçili varyant sözleşmesine göre %73,33. Tekrar sayısı ve işlenen kaynakların lisans eksikliği 0. Aynı başlangıç aktarımı yeniden çalıştırıldığında yeni satır oluşmadı.

EEA 2024–2025 veri setinin yayın metadatası bulundu. Datahub bağlantısı yerel ortamda 20 saniyede 0 baytla zaman aşımına uğradı, bu yüzden güncel kaynak dosyası ve alan eşlemesi doğrulanamadı. EEA kapsamı yeni tescil/sertifikasyondur. İndirilen ham veri dosyası sayısı 0. Üretici ve araştırma sitelerinde okunabilen teknik olgular normalleştirildi. Başlangıçta doğrulanmış varyantlar Ford çekicileri ve bir Schmitz dorseyle sınırlı. Dorse sözleşmesi 11 tip içerir. Euro, CO₂, ruhsat ve teknik azami ağırlık alanları bağımsızdır. [Kaynak ve aktarım rehberi](VEHICLE_CATALOG_SOURCES.md)

## CPIE bağlantısı ve erişim

İlk tercih uyumlu şirket aracının özel eğrisidir. Ortak katalogda A/B eğrisi için araç varyantı, görev çevrimi ve enerji eşleşmesi gerekir. P01–P05 C eğrileri yalnızca açık seçimle, 4×2 çekici, tenteli dorse, uzun yol ve kaynak kütle sınırında değerlendirilir. Katalog gözlemleri ve U kayıtları fiyatlamaya girmez. Boş dorse ve dorsesiz etap farklı tüketim konfigürasyonlarıdır. Özel profilde brüt kütle ve yükün ayrı girilmesi gerekir. Alternatif enerji kataloğu kWh, kg ve litre birimlerini ayırır. CPIE hesap desteği dizel için doğrulanmıştır.

`GET /api/v1/catalog`, `GET /api/v1/catalog/:id` ve yetkili `GET /api/v1/catalog/quality` ortak veri okuması sağlar. Araç ekleme/düzenleme, mevcut `/api/v1/vehicles` sözleşmesiyle isteğe bağlı katalog revizyonunu ve ruhsatla doğrulanan alanları saklar. `/api/v1/finance` tahmin, senaryo ve mutabakat uçları yeni kaynak ve kapsam alanlarını kullanır. Küresel yazma, uygulama kullanıcısına açılmadı.

## Görsel kanıtlar

- [Mobil varyant seçimi](screenshots/sprint-06.5/mobile-variant-picker.png) ve [mobil araç detayı](screenshots/sprint-06.5/mobile-vehicle-detail.png)
- [Yük ağırlığına göre tüketim grafiği](screenshots/sprint-06.5/consumption-curves.png) ve [kaynaklı CPIE seçimi](screenshots/sprint-06.5/cpie-catalog-profile.png)
- [Koyu temada katalog kalite paneli](screenshots/sprint-06.5/catalog-quality-dark.png) ve [açık temada varyant listesi](screenshots/sprint-06.5/catalog-light.png)
- [Eksik gider kapsamı](screenshots/sprint-06.5/missing-data.png), [stres senaryosu](screenshots/sprint-06.5/scenario-analysis.png) ve [gelir/maliyet sapması](screenshots/sprint-06.5/estimate-actual.png)

## Test, migrasyon ve gönderim denetimi

| Kontrol | Sonuç |
|---|---|
| Derleme, strict TypeScript ve lint | Başarılı. Lint mevcut üç TanStack uyarısını raporladı. |
| Birim | 11/11 |
| PostgreSQL entegrasyonu | 28/28. Temiz test şeması kullanıldı. |
| Web Playwright | 16/16 |
| PostgreSQL Playwright | 5/5. Katalog açık/koyu tema ve finans axe kontrolleri başarılı. |
| Migrasyon | Boş şemaya kurulum ve Sprint 06 araç/sefer kayıtlarını koruyan yükseltme başarılı. |
| Bağımlılık taraması | `pnpm audit --audit-level moderate` bilinen açık raporlamadı. |

Gitleaks on katalog ve varyant tanımlayıcısını genel anahtar kuralıyla işaretledi. Eşleşmeler ilgili commit ve satırlarında doğrulanıp yalnız bu parmak izleriyle yerel taramadan çıkarıldı. Gönderim aralığında gizli bilgi bulgusu kalmadı. Dokuz görsel, kurgusal filo ve işlem kayıtlarından üretildi. Kaynak PDF, ham veri ve yeniden dağıtım hakkı belirsiz dosyalar gönderim kapsamı dışında kaldı.

Kabul commit’i `c2c23ea` için GitHub Quality hem dal gönderiminde hem PR olayında başarılı. Sprint 06.5 taslağının tabanı Sprint 06. [Push CI](https://github.com/skairipa08/FreightOS/actions/runs/48558846073) · [PR CI](https://github.com/skairipa08/FreightOS/actions/runs/48559086231) · [Taslak PR #5](https://github.com/skairipa08/FreightOS/pull/5)

## Sürüm denetimi ve sonraki kapsam

Sprint 07’de pazaryerine teklif öncesi maliyet yansıtımı için ilk koşullar, eksik veri ve düşük güven durumlarının açıkça gösterilmesi, katalog sürümlerinin teklife taşınması ve şirket özel maliyetlerinin paylaşım sınırında korunmasıdır. EEA ham kaynak eşlemesi, daha geniş üretici kapsamı ve gerçek filo kalibrasyonu ayrı veri çalışması olarak açık. [Yol haritası](ROADMAP.md)

| Aşama | Commit |
|---|---|
| A · Finans kapsamı ve P02 | `4ed2f5b` |
| B · Şema, ETL ve karantina | `e5d1485` |
| C · Kaynaklı veri ve gözlemler | `2d79ef7`, `2e97b18` |
| D · CPIE ile sürümlü bağlantı | `5c3f088` |
| E · Filo ve katalog arayüzü | `864e4ec` |
| F · Kabul raporu ve görsel kanıtlar | `c2c23ea` |
