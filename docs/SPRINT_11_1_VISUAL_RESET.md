# Sprint 11.1 · Pazaryeri görsel onayı

**Görsel onay alındı.** · Yerel prototip commit’i `c646ee31a60b9dd01ccfe68792b2e5041ddbf565`. Dal `sprint/11.1-frontend-overhaul`, başlangıç `7253284`. Sprint 11 tabanı `18e207d` ve önceki kontrol noktası `7f4ed4f` geçmişte doğrulandı.

## Yerel önizleme

Bu çalışma ağacının kökünde bağımlılıklar kurulu olduğunda aşağıdaki komutla [yerel sayfayı](http://127.0.0.1:3211/) açın.

```powershell
pnpm --dir apps/web exec next dev preview --webpack -H 127.0.0.1 -p 3211
```

Ayrı Next.js dizini üretim uygulamasına rota eklemez. 12 kurgusal ilan mevcut sözleşmeden seçilmiş alanları kullanır. Kaydetme, filtreleme ve fiyat sıralaması yerel bellektedir. Yenileme seçimleri sıfırlar. Teklif düğmesi devre dışıdır. Diğer modül adları yalnızca gezinme düzenini gösterir. API ve sağlayıcı çağrısı yoktur.

## Görsel kararlar

Güzergâh, tarih ve navlun aynı satırda karşılaştırılır. Mavi seçim işareti satırı 344 px detay paneline bağlar. Çizim yük tipini ve tonajı gösterir. Uzun şirket adı tabloda kısalır, panelde tam açılır. 1360 px altında detay çekmeceye, 720 px ve altında tablo etiketli listeye dönüşür.

[01 Koyu](screenshots/sprint-11.1-visual-reset/01-marketplace-dark-1440.png) · [02 Açık](screenshots/sprint-11.1-visual-reset/02-marketplace-light-1440.png) · [03 Mobil](screenshots/sprint-11.1-visual-reset/03-marketplace-mobile-390.png)

[21st.dev / Xevrion](https://21st.dev/@xevrion/components/xevrion-collapsible-sidebar) daralan menü davranışı için incelendi. Bileşen kodu alınmadı. Kabuk, tablo, CSS bayrakları ve SVG araç çizimi proje için yazıldı. Mevcut React ve Next.js (MIT), lucide-react (ISC), DM Sans (OFL-1.1) kullanıldı. Yeni bağımlılık yok.

## Doğrulama

- Chromium ve Playwright ile 1440 × 900 görünümünde 64 px yüksekliğinde 10 tam satır ve aynı seçimin iki teması doğrulandı. 390 × 844 listesi ve detay akışı denendi.
- 1280 ve 768 px dahil metin sınırları, TR/EN/DE etiketleri, uzun Almanca şirket ve çok günlük pencere kontrol edildi. Tarih aralığındaki tarayıcı ve sunucu boşluk farkı giderildi.
- Arama, LTL filtresi, sıfırlama, fiyat sıralama, kayıt kaldırma, menü, satır seçimi, panel geçişi, Enter, Escape ve odak dönüşü geçti. Axe WCAG 2.1 A/AA etiketlerinde masaüstü iki tema, mobil liste ve çekmecede sıfır ihlal bildirdi.
- `apps/web` içinde `pnpm exec tsc --noEmit -p preview` ve `pnpm exec eslint preview --max-warnings 0` karşılığı yerel araçlar geçti. Çalışan geliştirme sunucusu doğrulandı. Üretim derlemesi, tam regresyon, migration ve benchmark çalıştırılmadı. Docker nedeniyle önceki API entegrasyonu ve backend E2E doğrulaması hâlâ açık.

Kullanıcı görsel tasarımı ve diğer ekranlara aktarımı onayladı. [Entegrasyon kaydı](SPRINT_11_1_REPORT.md) sonraki uygulama ve testleri açıklar.
