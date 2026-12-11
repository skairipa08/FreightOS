# Sprint 07.5 · Demo ve ürün deneyimi

## Dal ve başlangıç

Sprint dalı `sprint/07.5-product-experience`. Başlangıç `1e50a6dc3d61a0a48c9aa4ad395b15de6574fdae`, Sprint 07 kabul noktası `ce602ed50478ce63c2d594127b9ea406261148ec`. Tam uygulama kabul koşusu `7f5fbdc`. Teslim ucu Sprint 07’yi hedefleyen taslak PR’nin commit listesinde izlenir. [Taslak PR #7](https://github.com/skairipa08/FreightOS/pull/7), [teslim commit’leri](https://github.com/skairipa08/FreightOS/pull/7/commits).

Ürün kapsamı envanter ve detaylı ürün ağacındaki pazaryeri, taşıma onayı, filo, sürücü ataması, sefer finansı ve operasyon panolarına dayanır.

## Demo ve özel çalışma alanı

- `/app` taşıyıcı veya gönderici seçimiyle başlar. `/app/[section]` ekranları özel çalışma alanının navigasyon, tablo, form, drawer ve tema bileşenlerini paylaşır.
- Başlangıç verisi 3 kurgusal şirket, 16 motorlu araç, 6 dorse, 19 sürücü ve 36 ilan içerir. Örnek sefer, teklif, rezervasyon, finans, mesaj ve bildirim kayıtları Türkiye–Avrupa koridorlarında gösterilir.
- Gönderici ilan yayımlar, teklifleri karşılaştırır ve rezervasyon isteği gönderir. Taşıyıcı yükü inceler, araç seçer, CPIE hesaplar, teklif veya karşı teklifi değerlendirir, işi onaylayıp araç ve sürücü atar. Karşı tarafın otomatik davranışları simülasyon olarak etiketlenir.
- Demo, tarayıcıya özgü sürümlü `sessionStorage` kaydı, açıkça verilen yerel taşıma katmanı ve ayrı React Query istemcisi kullanır. Rol geçişi önbelleği temizler. Demo sıfırlaması yalnızca bu oturumun kurgusal durumunu baştan kurar. Tarih dayanağı ilk tarayıcı açılışından sonra bir kez üretilir ve yenilemelerde korunur.
- Özel oturum, şirket seçimi, pilot kapsamı, atama doğrulamaları ve finans işlemleri mevcut NestJS korumaları ve PostgreSQL üzerinden yürür. Pazaryeri satırındaki teklif durumu yalnızca isteyen taşıyıcının kendi teklifinden gelir. Bildirim kayıt bağlantıları mevcut organizasyon denetimleriyle yüklenir. Projeye bu sprintte yeni migration eklenmedi.

## Ekranlar

| Alan | Sprint 07 başlangıcı | Sprint 07.5 |
|---|---|---|
| Ana sayfa ve giriş | Yük kaydı odaklı tanıtım ve tek demo rotası | Mevcut kamyon ve ağ anlatımı, güncel kurgusal ürün önizlemeleri, ayrı giriş ve demo seçimi |
| Demo operasyonu | Dört yük kaydı ve filo, sürücü, finans yol haritası ekranları | Ortak filo, sürücü, yük, sefer, günlük/haftalık planlama, finans ve CPIE |
| Ticaret | Masaüstünde geniş tablolar ve native tarih alanları | Yerelleştirilmiş aranabilir ülke alanları, üç aşamada doğrulama, kompakt ilan satırları, mobil kartlar, kronolojik teklif revizyonları |
| Taşıma ve iletişim | Kısa iş detayı ve teknik bildirim kopuklukları | Taraflar, anlaşma, onay geçmişi, sefer ataması, bağlantılı konuşma, mobil konuşma navigasyonu ve yerelleştirilmiş bildirim |
| Genel bakış | Yük ve operasyon metrikleri | Motorlu ve dorse sayımlarının ayrılması, yaklaşan yüklemeler, son taşıma işleri ve izinli finans özeti |

34 PNG içinde sekiz başlangıç görüntüsü ile demo, mobil ve özel alan kabul görselleri bulunur. Özel alan görselleri izole test veritabanındaki kurgusal kayıtlarla alındı. [Önce/sonra ve kabul görselleri](screenshots/sprint-07.5/).

## CPIE

Mevcut matematik `@freightos/cpie` altında API ve demo tarafından paylaşılır. Decimal hassasiyeti, yuvarlama, kaynak kanıtı, eksik kalem ve hedef marj kuralları korunur. Kurgusal P02 ile tam maliyet, eksik geçiş gideri ve zarar senaryosu, ayrıca örnek tahmin–gerçekleşen farkı gösterilir.

| P02 ölçüsü | Kurgusal araştırma sonucu |
|---|---:|
| Navlun | 3.000,00 EUR |
| Toplam gider | 2.752,20 EUR |
| Kâr | 247,80 EUR |
| Başabaş navlunu | 2.739,16 EUR |
| %15 hedef marj için navlun | 3.252,75 EUR |

## Yerel doğrulama

| Kontrol | Sonuç |
|---|---|
| Derleme, lint ve strict typecheck | Başarılı. Lint mevcut iki TanStack Table uyumluluk uyarısını verdi. |
| Birim ve entegrasyon | 11 birim ve 29 PostgreSQL/PostGIS entegrasyon testi geçti. |
| Migration | Sprint 03 → 07 zinciri ve boş şema kurulumu geçti. |
| Playwright | 16 açık web ve demo, 6 özel alan testi geçti. |
| Duyarlı arayüz | 360, 390, 768, 1024, 1440 ve 1920 px. Taşma, tarih alanı, dialog odağı, açık ve koyu tema, TR/EN/DE ve Axe kontrolleri geçti. |
| Temiz Chromium | Kritik demo yüzeylerinde test, konsol hatası veya React hydration hatası kaydetmedi. |
| Veri sınırı | Demo yazma ve sıfırlama sırasında özel API isteği gözlenmedi. Özel oturum açıkken demo sıfırlandı ve PostgreSQL kaydı korundu. Oturumsuz özel istek 401 döndü. |
| Gönderim denetimi | Gitleaks Sprint 07.5 geçmişinde bulgu vermedi. Orta ve üstü bağımlılık denetimi temiz. Decimal.js MIT bildirimi depoda. |

## Lighthouse karşılaştırması

Aynı Windows makinesindeki üretim derlemeleri kullanıldı. Lighthouse 13.4.0, yeni ve eklentisiz Chromium oturumları, 1350 × 940 masaüstü profili ve simüle edilmiş kısıtlama ile ölçüm yaptı. Sprint 07 tabanı ve `7f5fbdc` için her rota üç kez dönüşümlü çalıştırıldı. Tablo medyanları gösterir. Son teklif tablosu düzeltmesi bu iki ölçüm rotasının açılış içeriğinin dışında kalır.

| Rota | Performans | Erişilebilirlik | LCP | CLS |
|---|---:|---:|---:|---:|
| Ana sayfa `/` | 99 → 99 | 100 → 100 | 932 → 936 ms | 0,0010 → 0,0089 |
| Demo genel bakış `/app/overview` | 100 → 99 | 100 → 100 | 700 → 967 ms | 0,0032 → 0,0399 |

Demo genel bakışta ölçülen LCP 267 ms arttı ve yerleşim kayması 0,0399 oldu. Ölçümler yerel masaüstü yüklemelerini kapsıyor. Mobil ağ ve gerçek kullanıcı performansına ilişkin saha ölçümü kapsam dışında kaldı.

## GitHub

- [Taslak PR #7 ve güncel kontroller](https://github.com/skairipa08/FreightOS/pull/7/checks)
- [Sprint dalının push Quality koşuları](https://github.com/skairipa08/FreightOS/actions/workflows/quality.yml?query=branch%3Asprint%2F07.5-product-experience+event%3Apush)
- İlk teslim ucu `c4a9091` için [push Quality](https://github.com/skairipa08/FreightOS/actions/runs/48752013819) ve [PR Quality](https://github.com/skairipa08/FreightOS/actions/runs/48752021163).

## Bilinen sınırlar

- Özel pazaryeri mevcut pilot programıyla sınırlı. Tam ticari doğrulama, gerçek rota ve otomatik geçiş ücreti, canlı GPS, ödeme, e-CMR ve akıllı eşleştirme yol haritasında.
- Demo profili sentetik bir maliyet örneğidir. Katalog aktarımı, üreticiye ait doğrulanmış tüketim veya telemetri temsil etmez. Gerçek finans mutabakatının muhasebe kontrolleri özel API kapsamındadır.
- Uzun konuşma, bildirim ve rezervasyon listeleri mevcut ilk 50 sonuç sınırını taşır. Kayıt ve durum etiketleri TR/EN/DE’ye çevrildi. Kurgusal yük ve mesaj serbest metinleri örnek dilinde kalır. Native tarih seçicinin görünümü platform diline bağlıdır. Alan etiketi, saat dilimi ve biçimlendirilmiş tarih/saat özeti ürün dilini izler.
- Kullanıcının gördüğü `bis_skin_checked` ve `bis_register` nitelikleri eklenti müdahalesiyle uyumlu. Bu eklentiyle test yapılmadı. Temiz, eklentisiz Chromium denetimi uygulama kaynaklı hataları kontrol eder. Genel hydration uyarısı bastırma kullanılmadı.

## Sprint 08 geçişi

Pilot paylaşım ve yalnızca taraflara açık teklifler, iki taraflı onay, sefer bağlantısı ve finans gizliliği korunmalı. Katalog alanı ve CPIE kanıt kapsamı, eşleştirme girdilerinde eksikliği görünür kılmalı. PR zinciri inceleme sırasına göre eski tabandan ilerlemeli. Her birleştirmeden sonra sıradaki PR tabanı ve son commit’in Quality sonucu yeniden doğrulanmalı. Sprint 07.5 PR’si Sprint 07 dalı üzerinde kalır.
