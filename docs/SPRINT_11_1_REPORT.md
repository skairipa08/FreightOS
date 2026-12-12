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
