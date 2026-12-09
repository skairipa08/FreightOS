# Sprint 05 ilerleme kaydı

## Başlangıç

9 Aralık 2026. Çalışma ağacı temizdi. Sprint 04.5 raporu `ac89a2d` üzerinde, verilen dört uygulama commit’i tarihte doğrulandı. Kararlı `main` `065dfd6` üzerinde. Sprint dalı `sprint/05-fleet-driver-trip` doğrulanmış Sprint 04.5 ucundan açıldı.

GitHub API, `skairipa08/FreightOS` ve `origin` adresini doğruladı. Depo açık. Sprint 04 PR #1 açık ve taslak. Sprint 04.5 ve 05 gönderimi, taslak PR ve uzak CI depo özel olana kadar bekliyor.

## A · Filo

Araç ve kilometre modelleri, sürümlü API ve korumalı çalışma alanı eklendi. Şirket ve ülke içi plaka normalizasyonu, arşiv, kilometre düzeltmesi, sayfalama ve kapasite özeti uygulanıyor. Aktif seferden durum türetme ve atama varken düzenleme sınırı C aşamasında bağlanacak.

Doğrulama: Ayrı PostgreSQL üzerinde ilk filo migration’ı ve entegrasyon testleri 17/17 başarılı. Web typecheck ve lint başarılı.

## B · Sürücüler

Hesaptan bağımsız sürücü kaydı, iş iletişimi, ehliyet ve müsaitlik alanları, arama, filtre, detay ve arşiv hazır. İş iletişim alanları liste yanıtından çıkarıldı. Entegrasyon 18/18, web typecheck ve lint başarılı.

## C · Sefer ve atamalar

Yükten sefer oluşturma ve planlanan sefer düzenleme, üç adımlı panel, ön kontrol, ekipman/kapasite uyarıları, geçmiş yük bilgisi ve atama kaydı eklendi. Zaman aralıkları yarı açık. Aynı yükün bir açık seferi olabilir. PostgreSQL bileşik yabancı anahtarları şirket sınırını, Serializable işlem çakışma denetimini korur. Eşzamanlı istekte bir atama kabul edildi. Entegrasyon 20/20, web typecheck ve lint başarılı.

## D · Durum, planlama ve genel bakış

Sürümlü sefer durum geçişleri, aktör ve olay geçmişi, kilometre ve fiili atama denetimi eklendi. İptal ve tamamlamadan sonra müsaitlik aktif durumdan yeniden türetiliyor. Günlük/haftalık planlama şirket saat dilimini kullanır. Genel bakış sayıları, yaklaşan yüklemeler ve son tamamlanan seferler gerçek API’ye bağlı. Entegrasyon 21/21, web typecheck ve lint başarılı.

## E · Yerel kabul, regresyon ve rapor

Temiz PostgreSQL örneğinde migration zinciri, mevcut Sprint 04 şemasından yükseltme, 44 otomatik test ve 19 kurgusal ekran görüntüsü doğrulandı. Tarayıcıda giriş, şirket, araç, sürücü, yük atama ve tamamlama döngüsü çalışıyor. Sürüm çakışmaları ve kalıcı kayıtlar ayrı PostgreSQL üzerinde test edildi. Sonuçlar [Sprint 05 raporunda](SPRINT_05_REPORT.md).

## Bilinen sınırlar ve sonraki başlangıç

Envanterin bakım blokları, vardiya, telemetri, çoklu yük/durak ve belge kapsamı sonraki işlerde. React Compiler üç TanStack Table çağrısı için memoization uyarısı bildiriyor. GitHub deposu açık. Özel görünürlükten sonra önce Sprint 04.5 geçmiş denetimi ve PR zinciri, ardından Sprint 05 taslak PR ve gerçek CI doğrulaması yapılmalı.
