# Sprint 11.1 · Frontend deneyimi

Çalışma dalı `sprint/11.1-frontend-overhaul`, doğrulanan Sprint 11 kapanış commit’i `18e207d` üzerinden açıldı. Sprint 11’in son kod commit’i `dfa7829` bu temelde yer alıyor. Codex için ayrı çalışma ağacı kullanıldı.

## Uygulanan değişiklikler

| Yüzey | Değişiklik |
|---|---|
| Operasyon özeti | Öncelikli işler pazaryeri sayaçlarının önüne alındı. Kompakt aksiyon satırları planlama, pazaryeri, belge ve finans bağlantılarını korur. Demo ve şirket kayıtları kaynak etiketiyle görünür. |
| Pazaryeri | Teslimat penceresi ve sonuç sayısı eklendi. Liste moduna dönerken uygulanmış arama, ülke, sıralama ve gelişmiş filtre değerleri geri yüklenir. Mevcut detay drawer’ı ve bağlantıları korunur. |
| Akıllı eşleştirme | Ekonomik tahmin, kural uygunluğu, mesafe kaynağı ve teslimat zamanının doğrulanmamış olması ayrı görünür. Kâr/km mevcut CPIE sonucundan gelir. |
| Sefer Karar Merkezi | Karar bağlamı, yakıt ve sürücü maliyetleri, düzenlenebilir senaryolar ve sonuç tablosu görünür hiyerarşi kazanır. Form değerleri açma ve kapama sırasında korunur. Sonuçta toplam gider, kâr, ek katkı, mesafe, veri kaynağı ve eksik maliyetler yerelleştirilir. Sürüş geçmişi beyanı takograf kanıtı olarak gönderilmez. |
| Routing | Zaman, sürücü ve bekleme ayarları açılır bölümde. Kısıt doğrulaması gerekiyorsa tarayıcı ilgili alan görünür olacak şekilde bölümü açar. Rota ayrıntıları kontrollü yatay kaydırma kullanır. |
| CPIE | Üst karar şeridi motorun kâr/km ve kâr/araç-gün sonuçlarını gösterir. |
| Mobil ePOD | Durak ve durum, miktar ve çekince, fotoğraf, teslim alan ve onay sırası uygulanır. İsteğe bağlı notlar ve konum açılır bölümde. Konum izni ve imza yöntemi kuralları korunur. |

## Tasarım kaynakları

21st.dev MCP aramasında yoğun ölçüm şeridi, etkileşimli tablo ve aşamalı form örnekleri değerlendirildi. Uygulama FreightOS token’ları ve mevcut bileşenlerle ilerledi. 21st kontrolü hata ve uyarı üretmedi. Değişen CSS dosyasında, mevcut iki sabit renk için bilgi düzeyinde öneri kaydetti. [Business Metrics Bar](https://21st.dev/@shadcnspace/components/statistics-02) · [Interactive Logs Table](https://21st.dev/@moumensoliman/components/interactive-logs-table-shadcnui) · [Multi Step Form](https://21st.dev/@infiniterraetincelle/components/multi-step-form)

[Sprint 11 referans görüntüleri](screenshots/sprint-11) ile [Sprint 11.1 masaüstü ve 390 px mobil görüntüleri](screenshots/sprint-11.1) incelendi.

## Doğrulama

- Frozen pnpm kurulumu, build, lint ve strict typecheck geçti. Lint iki mevcut TanStack Table uyarısı verdi.
- 78 birim testi geçti.
- 21 demo tarayıcı testi geçti. Daha sonraki Sefer Karar Merkezi değişiklikleri hedefli Sprint 11 tarayıcı akışı ve Axe ile tekrar doğrulandı.
- Temiz, yerel PostGIS örneğinde 15 migration uygulandı ve gerçek API kullanan 7 özel alan E2E testi geçti.
- Modül çapında API entegrasyon paketi, eski şemadan yükseltme testi ve canlı sağlayıcı doğrulaması bu çalışmada koşulmadı.

## Açık kapsam

Ortak kabukta yetkili kayıt araması ve sayfaya özgü işlem komutları, gösterge panelinde sefer riski ve yaklaşan teslimat listesi, yeni pazaryeri bölünmüş görünümü ve dönüş yükü karşılaştırması, pilot profillerinden otomatik maliyet doldurma, harita öncelikli kapsamlı yerleşim, CPIE karşılaştırma grafikleri ve filo/sürücü/CMR yüzeylerine özgü P1 yenilemeleri açık. ePOD tek formda gruplandı. Ayrı adımlı sürücü çalışma alanı açık.

İstek eki 15. bölümün son cümlesinde kesiliyor. Doğrulanan kapsam ekin görünen bölümlerine dayanır.

## GitHub

`skairipa08/FreightOS` GitHub’da `PRIVATE`. Proje yönergesi public hedef belirtir. Ayrıca Sprint 11 taban dalı uzakta bulunmuyor. Checkpoint’ler yerel dalda kayıtlı. Push, PR ve uzak CI sonucu yok.

## Devam çalışması · P0 checkpoint

Başlangıç `2e0b118`, Sprint 11 tabanı `18e207d`, P0 uygulama checkpoint’i `7f4ed4f`. Kapanış belgesi commit’inden sonra dal ucu `git rev-parse HEAD` ile doğrulanır.

- **Sefer Karar Merkezi.** Özel alanda boş bırakılan yakıt ve sürücü maliyet girdileri sunucudaki geçerli şirket profiline bırakılır. Şirket profili ancak para birimi ve vergi temeli eşleşirse kullanılır. Yönetim rolleri için maliyet profillerine doğrudan bağlantı sunulur. Opsiyonel `driveAndWaitMinutes` alanı planlanan sürüş ve beklemeyi gösterir. Takograf veya takvimsel teslimat doğrulaması bu değerden türetilmez.
- **Rota.** Seçilen rota geometrisi çerçeveyi belirler. Yakınlaştırma ve sıfırlama SVG görünüm alanını değiştirir. Karşılaştırma tablosunda klavye erişimli yatay kaydırma var. Sentetik alternatiflerin rota etiketi fixture kaynağını gösterir.
- **CPIE.** Gelir, maliyet ve vergi öncesi kâr aynı parasal ölçekte gösterilir. Zarar işaretli tutar ve semantik renkle görünür. Toplam maliyet veya kâr bilinmiyorsa grafik gösterilmez. Mevcut gider dağılımı ve gider tablosu korunur.
- **Pazaryeri.** Masaüstünde rota düğmesi yan özetin seçimini değiştirir. Ayrıntı, kayıt ve teklif işlemleri mevcut drawer üzerinden açılır. Akıllı eşleştirme marj ve veri kapsamını öncelikli metriklere taşır. Dönüş yükü kartı boş ve yüklü dönüş maliyetlerini, ek araç-günü ve karşılaştırma koşullarını gösterir.
- **Tasarım ve bağımlılıklar.** Önceden incelenen üç 21st.dev referansı yeniden indirilmeden kullanıldı. MCP statik incelemesinde hata ve uyarı yoktu. Var olan iki sabit renk için bilgi düzeyinde öneri çıktı. Yeni paket, şema veya migration yok.

### Görsel fark ve doğrulama

Sprint 11 [harita tabanı](screenshots/sprint-11/03-routing-desktop-primary-map.png) ile [seçili rotaya odaklanan harita](screenshots/sprint-11.1/06-routing-fitted-map.png) karşılaştırıldı. Uygulama Chromium’da açıldı. [Pazaryeri bölünmüş görünümü](screenshots/sprint-11.1/07-marketplace-split-view.png), [dönüş karşılaştırması](screenshots/sprint-11.1/08-return-cost-comparison.png) ve [CPIE koyu](screenshots/sprint-11.1/09-cpie-financial-comparison.png) / [açık](screenshots/sprint-11.1/10-cpie-light-theme.png) tema görüntüleri eklendi. Mevcut beş görüntü korundu.

- Build, typecheck ve lint geçti. Lint iki mevcut TanStack Table uyarısı verdi. 78 birim testi geçti.
- Tam demo paketi 21/21 geçti. Görsel inceleme sonrası pilot ve routing hedefli E2E geçti. Pazaryeri görünümü 1440, 1280, 768 ve 390 px genişlikte belge taşması açısından kontrol edildi. Pilot Axe kontrolü ve mevcut TR/EN/DE akışları geçti.
- API entegrasyon ve backend E2E komutları çalıştırıldı. Bu oturumda Docker Desktop Linux motoru başlayamadı ve ayrı test veritabanı adresi sağlanamadı. İki paket test aşamasına ulaşmadı. Şema ve migration geçmişi değişmediği için bağımsız migration regresyonu tekrarlanmadı.

### Kalan kabul kapsamı

Rota girişinin daha kompakt şekilde harita önünde düzenlenmesi, doğrulanmış gerçekleşen gider ile tahmini giderin aynı görünümde karşılaştırılması, sabit/değişken gider görsel ayrımı ve dönüş yükünde sonraki iş uygunluğu açık. Dashboard risk ve yaklaşan teslimat ayrıntıları, çok aşamalı mobil ePOD, yetkili kayıt arama ve bağlamsal komutlar, filo/sürücü/sefer ve CMR sunum çalışmaları açık. Uygunluk ve ticari hizmetlerle ilgili önceki üretim engelleri geçerlidir. Sprint 11.5 başlatılmadı.

Bu oturumda GitHub depo görünürlüğü `PUBLIC` olarak doğrulandı. Uzak Sprint 11 taban dalı bulunmadı. Çalışma yerel checkpoint olarak saklandı. PR ve uzak CI sonucu yok.

## Onaylanan tasarımın çalışma alanına aktarımı

Kullanıcı Pazaryeri prototipini ve tasarımın diğer ekranlara aktarılmasını onayladı. Yerel uygulama commit’i `32928dffa3efa2955d708e1569232d7769a7ef74`. Çalışma ağacının kökünden `pnpm build` ve ardından `pnpm --filter web start --hostname 127.0.0.1 --port 3222` ile [demo](http://127.0.0.1:3222/app/overview) açılır. Özel alan ayrı API ve oturum gerektirir.

- [Genel bakış](screenshots/sprint-11.1-integration/overview-dark.png) ve [Pazaryeri](screenshots/sprint-11.1-integration/marketplace-light.png) ortak menü, tema ve şirket bağlamını kullanır. İlan seçimi, filtreler, ödeme tutarı ve şirket doğrulaması mevcut modelden gelir. Güzergâhı seçmek önizlemeyi, yük adını seçmek işlem penceresini açar.
- [Rota](screenshots/sprint-11.1-integration/routes-dark.png) araç, yükleme ve teslimat alanlarını ayırır. [CPIE](screenshots/sprint-11.1-integration/cpie-dark.png) gider, gelir ve kârı karşılaştırır. [Sefer Karar Merkezi](screenshots/sprint-11.1-integration/pilot-dark.png) koridor seçimini sekmelerde sunar. [Belgeler](screenshots/sprint-11.1-integration/documents-dark.png), mobil ePOD, finans ve operasyon ekranları ortak stilleri kullanır. Görüntüler kurgusal demo kayıtlarıdır.
- Üretim derlemesi, 12 typecheck görevi ve lint geçti. İki mevcut TanStack uyarısı var. 78 birim testi, migration yükseltme ve kurulum kontrolü, 43 PostgreSQL entegrasyon testi, 22 demo ve 7 özel alan E2E testi geçti. İlk koşuda zaman aşımına uğrayan planlama ve şirket izolasyonu tekrar koşularda geçti. Finans testi artık özet ile grafik tutarlarının eşitliğini kontrol ediyor.
- Docker erişilemediği için testlerde ayrı yerel PostgreSQL 17 örneği kullanıldı. PostGIS kurulu değildi. CI'daki zorunlu mekânsal uzantı kontrolü yerelde doğrulanmadı. Test sunucusu durduruldu.
- Tam tarayıcı koşularından sonra yapılan son görsel dokunuşlar teklif satırında metin kaydırma, mobil dokunma alanı ve finans başlığı ile sayaç dizilimini kapsar. Son derlemede 1180/1280/1440 px teklif durumu ölçümleri ve yedi ekranda (genel bakış, pazaryeri, finans, CPIE, rota, pilot, belgeler) iki tema için Axe WCAG 2.1 A/AA kontrolleri geçti. Son dokunuşlar sonrası tam E2E tekrarlanmadı.
- Veri modeli, API, sağlayıcılar ve bağımlılıklar değişmedi. Önceki bölümdeki görsel aktarım dışı ürün ve canlı doğrulama işleri açık. Sprint 11.5 başlatılmadı. Push, PR, uzak CI ve dağıtım yapılmadı.
