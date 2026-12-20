# Sprint 06 · Finans, sefer kârlılığı ve CPIE v0.1

## Başlangıç ve kaynaklar

Sprint 06, Sprint 05’in `fb66c06` ucu üzerine ayrı dalda başladı. Kararlı `main` ucu `065dfd6` idi. Sprint 04.5 ve 05, bir önceki sprinti taban alan taslaklara gönderildi. İki taslağın dört Quality işi başarılı. [Sprint 04.5 PR #2](https://github.com/skairipa08/FreightOS/pull/2) · [Sprint 05 PR #3](https://github.com/skairipa08/FreightOS/pull/3)

Kapsam, ürün envanterindeki 68–81. maddelerden, ayrıntılı ürün ağacının 9. sayfasından ve Sprint 06 brief’inden alındı. Brief’in P02 örneği, maliyet politikaları, formülleri ve kanıt ayrımları uygulandı. `FreightOS_CPIE_Veritabani_ve_Algoritma_Raporu_v0_2.pdf` çalışma alanında ve eklerde bulunamadı. PDF’nin 12–17. sayfalarındaki gider satırları ve P01–P05 araştırma eğrilerinin tümü kaynakla doğrulanmayı bekliyor.

Sprint 05 planlanan zaman aralığını veritabanında korur. Fiilî zamanlar iş akışı geçişlerinden gelir ve kilometre bilgisi isteğe bağlıdır. CPIE tutarsız ve eksik fiilî girdileri hesap veya kalibrasyon için işaretler. Yeni seferler yükten alınan navlun, para birimi ve mesafeyi anlık görüntüye kaydeder. Eski seferlerin bilinemeyen navlunu boş bırakıldı.

## Hesaplama ve kanıt modeli

- Tüketim eğrisi komşu ağırlık noktaları arasında doğrusal interpolasyon yapar. Yüklü ve boş kilometre ayrı tüketim oranlarıyla çarpılır, litreye çevrilir ve varsa ayrı rölanti/yardımcı tüketim eklenir. Yakıt maliyeti litre × birim fiyat olarak hesaplanır.
- Komisyon oranı navluna uygulanır. Kâr, navlun eksi komisyon dahil ekonomik giderdir. Marj kâr ÷ navlundur. Başabaş navlunu komisyon dışı gider ÷ (1 − komisyon oranı), hedef teklif komisyon dışı gider ÷ (1 − komisyon oranı − hedef marj) olarak hesaplanır. Payda pozitif olmadığı zaman teklif değeri verilmez.
- Yakıt, AdBlue, otoyol, bağımsız köprü/tünel ve feribot/demiryolu, bakım, lastik, sürücü, sabit gider, çekici ve dorse amortismanı/kirası, ekipman, komisyon ve risk satırları ayrı tutulur. Eğriye dahil edilen yakıt bileşenleri, birleştirilmiş geçiş, amortisman ve kira için çift sayım denetlenir. Risk rezervi yalnızca tahminde yer alır.
- Kaynak sınıfları A (resmî veya doğrulanmış), B (yayımlanmış araştırma), C (mühendislik varsayımı) ve U (doğrulanmamış) olarak saklanır. Ölçülmüş, sertifikalı, teklifli, tahminî, eksik ve kapsam dışı satır durumları ayrı tutulur. Sürüm, etiket, geçerlilik ve girilmişse referans izlenebilir. Eksik zorunlu satır, doğrulanmamış kaynak veya eksik kur kesin toplamı engeller.
- EUR, TRY, USD ve GBP desteklenir. Decimal ve para tutarları API’de ondalık dizge, veritabanında Decimal olarak saklanır. Orijinal para birimi, tarih, kur yönü ve manuel kur kaynağı korunur. Net/brüt karşılaştırması tahminle aynı vergi esasını kullanır.
- Baz, iyimser ve olumsuz senaryolar aynı çekirdeğe ayrı girdilerle gönderilir ve ayrı tahminler olarak kaydedilebilir. Açıklamalar hedef marj, yakıt payı, boş kilometre, eksik geçiş ve düşük güvenli tüketim gibi kurallardan gelir.

### P02 örneği

| Ölçü | Kurgusal girdilerle sonuç |
|---|---:|
| Toplam yakıt | 634,8 L |
| Dizel gideri | €952,20 |
| Komisyon dışı gider | €2.602,20 |
| Komisyon | €150,00 |
| Toplam gider | €2.752,20 |
| Kâr | €247,80 |
| Marj | %8,26 |
| Başabaş navlunu | €2.739,16 |
| Hedef teklif | €3.252,75 |
| Boş kilometre oranı | yaklaşık %18,18 |

Çekirdek bu değerleri formüllerden üretir. Diğer örnek giderler, brief’in toplamlarını karşılayacak bağımsız test girdileridir. PDF’ye göre gider bazında mutabakat açık.

## PostgreSQL kayıtları ve erişim

Şirket, araç, sürücü ve tüketim profilleri etkinlik tarihleriyle sürümlenir. Tahmin, hesap sürümü, seçilen profil sürümleri, girişler, kanıtlar ve kurla birlikte saklanır. Gider kalemleri tahmine bağlıdır. Düzeltilen tahmin yeni sürüm olarak kaydedilir.

Tamamlanmış seferde gelir ve gider girişi açılır. Aynı istek kimliği içeriği tutarsa tekrar çalıştırılabilir. Gelir işlem referansı şirket içinde benzersizdir ve sefer başına bir etkin navlun kaydına izin verilir. Düzeltme, eski kaydın kimliğini ve gerekçesini saklayan ters kayıtla yapılır. Ekonomik, muhasebe ve nakit sınıfları ayrı tutulur. Fiilî kâr için etkin navlun, uygulanabilir ekonomik giderler, gerekiyorsa vergi ve kur ile açık mutabakat gerekir. Sonraki hareketler önceki mutabakatı yeniden incelemeye açar. Negatif sonuçlar karşılaştırmada ve tamamlanmış sefer özetinde görünür.

| Rol | Tahmin ve senaryo | Profil yazma, gerçekleşenler ve mutabakat |
|---|---|---|
| Şirket sahibi, yönetici | Evet | Evet |
| Operasyon | Evet | Kapalı |
| Görüntüleyici | Kapalı | Kapalı |

Sunucu her sorguyu üyelik, kuruluş ve işlem yetkisiyle sınırlar. Finans sekmeleri ve sefer/yük bağlantıları aynı yetkileri izler. Finans hareketleri denetim kaydı üretir. Dışa aktarma yetkisi tanımlı, dışa aktarma uç noktası planlı.

Şema `FinanceProfile`, `FinancialEstimate`, `FinancialEstimateLine`, `FinanceEntry` ve `FinanceReconciliation` modellerinden oluşur. Migrasyon testi Sprint 05 verisini koruyan yerinde yükseltmeyi ve boş PostgreSQL şemasına tam kurulum zincirini çalıştırır.

## API ve arayüz

`/api/v1/finance` altında şu uçlar web akışlarını destekler.

| İşlem | Yöntem ve yol |
|---|---|
| Şirket özeti | `GET /overview` |
| Profil listeleme ve yeni sürüm | `GET/POST /cost-profiles` |
| Tahmin önizleme ve kayıt | `POST /estimates/calculate`, `POST /estimates` |
| Tahmin geçmişi | `GET /estimates`, `GET /estimates/:id` |
| Baz, iyimser ve olumsuz senaryo | `POST /scenarios/compare` |
| Sefer gideri ve geliri | `GET/POST /trips/:id/costs`, `GET/POST /trips/:id/revenue` |
| Gerekçeli ters kayıt | `PATCH /trips/:id/entries/:entryId/reversal` |
| Tahmin ve gerçekleşen, mutabakat | `GET /trips/:id/variance`, `POST /trips/:id/reconcile` |

Finans çalışma alanı genel bakış, sefer kârlılığı, gelir, gider, maliyet profili ve senaryo sekmelerini sunar. Teklif ve kârlılık, mevcut yük veya sefer detayından açılır. Grafikler ve tablolar ortak tema belirteçleriyle, sayısal etiketlerle ve erişilebilir tablo karşılıklarıyla çizilir. Türkçe, İngilizce ve Almanca aynı hesap girdilerini ve para birimlerini kullanır.

## Görsel kanıtlar

Playwright, kurgusal şirket, kullanıcı, yük ve seferlerle 15 ekran görüntüsü üretir. `SPRINT06_SCREENSHOTS=true` ile aynı akış yeniden çalıştırılabilir.

| Akış | Görseller |
|---|---|
| Finans | [Genel bakış](screenshots/sprint-06/finance-overview.png), [mobil](screenshots/sprint-06/finance-mobile.png), [açık tema](screenshots/sprint-06/light-theme.png), [koyu tema](screenshots/sprint-06/dark-theme.png) |
| Profiller | [Şirket](screenshots/sprint-06/company-profile.png), [araç](screenshots/sprint-06/vehicle-profile.png) |
| Teklif | [Hesaplayıcı](screenshots/sprint-06/quote-calculator.png), [eksik veri](screenshots/sprint-06/missing-data.png), [gider dökümü](screenshots/sprint-06/cost-breakdown.png), [senaryo analizi](screenshots/sprint-06/scenario-analysis.png) |
| Sefer finansı | [Kârlılık](screenshots/sprint-06/trip-profitability.png), [gider](screenshots/sprint-06/actual-expense.png), [gelir](screenshots/sprint-06/revenue-record.png), [tahmin ve gerçekleşen](screenshots/sprint-06/estimate-actual.png), [zararlı sefer](screenshots/sprint-06/loss-making-trip.png) |

## Kabul kapsamı

Kabul akışı giriş ve şirket seçiminden mevcut yük için maliyet profiliyle teklif üretimine, kaynak ve gider kalemlerini incelemeye, senaryoya, kayıtlı tahmine ve tamamlanmış seferin gelir/gider mutabakatına kadar ilerler. Test, şirket değişiminde önceki kaydın gizlendiğini ve tahmin kaydına diğer şirket kimliğiyle ulaşılamadığını doğrular. Eksik giderde kesin kâr gösterilmez.

PDF kaynağının eksikliği P02 yan giderlerinin belgeyle eşleştirilmesini ve diğer araştırma profillerinin doğrulanmasını engelliyor. Kur formları işlem başına tek manuel kur satırını destekler. Birden fazla kur gerektiren işlem için API dizisi kullanılır.

## Güvenlik ve lisans

Gönderim için kullanıcının yetkilendirdiği açık `skairipa08/FreightOS` incelendi. Gitleaks, Sprint 05 tabanına göre gönderilen commit aralığında ve kabul değişikliklerinin hazırlanmış farkında bulgu vermedi. Gönderim yolları, gizli dosya, çalışma verisi ve kaynak doküman açısından denetlendi. Sprint ekranları kurgusal Playwright kayıtlarından üretildi. Grafikler uygulamanın HTML ve CSS’iyle geliştirildi. Sprint yeni üçüncü taraf bağımlılığı veya varlığı eklemedi. Paket güvenlik taraması bilinen açık raporlamadı. [Lisans envanteri](THIRD_PARTY_LICENSES.md)

## Test ve CI

| Denetim | Yerel sonuç |
|---|---|
| Derleme, strict TypeScript ve lint | Başarılı. Lint mevcut üç TanStack uyarısını raporladı. |
| Birim testleri | 9/9 |
| PostgreSQL entegrasyonu | 25/25 |
| Web Playwright | 16/16 |
| PostgreSQL ile Playwright | 4/4, finans akışında axe ihlali yok |
| Migrasyon | Boş şemaya kurulum ve Sprint 05 kayıtlarını koruyan yükseltme başarılı |

Kabul commit’i `7875d9f` için GitHub Actions Quality, hem dal gönderiminde hem PR olayında başarılı. Sprint 06 taslağının tabanı Sprint 05 dalı. [Push CI](https://github.com/skairipa08/FreightOS/actions/runs/48548071070) · [PR CI](https://github.com/skairipa08/FreightOS/actions/runs/48548084115) · [Taslak PR #4](https://github.com/skairipa08/FreightOS/pull/4)

## Yol haritası

06.5 için kaynak PDF’nin erişilebilir kopyasını kayda alıp P01–P05 eğrilerini ve 12–17. sayfa giderlerini bağımsız kabul verisi olarak doğrulamak ilk iştir. Sonraki adımlar, belge ile gerçekleşen veri kalitesi ve kalibrasyonu için [yol haritasında](ROADMAP.md) yer alır. Canlı kur, ücretli yönlendirme ve geçiş ücreti sağlayıcıları, harici muhasebe/TMS bağlantıları ve otomatik fiyat önerisi gelecek sprintlere bırakıldı.

## Çalışma commit’leri

- `dc0f810` · Finans şeması ve sefer navlun anlık görüntüsü.
- `762e1b8` · CPIE v0.1 matematiği, doğrulama ve test girdileri.
- `f8125b9` · Profiller, tahmin arşivi, finans defteri ve yetkili API.
- `0906f14` · Finans çalışma alanı, yük ve sefer girişleri.
- `7875d9f` · Kabul testleri, finans kısıtları ve görsel kanıtlar.
