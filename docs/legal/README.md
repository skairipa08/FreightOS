# Türkiye B2B pilotu · inceleme dosyası

**Müşteri metinleri TR-0.2 · 16 Aralık 2026 · Yalnız taslak önizleme.** İç kayıtlar TR-0.1 sürümünde kalır. Bu paketteki hiçbir metin imzalanmış, uzman onaylı veya müşteri ekranlarında yürürlükte değildir. [Onaylı ticari katalog](../business/MONETIZATION_STRATEGY_v1.0.md) esas alınmıştır. Fiyat değişiminde tabloyu ve teklif örneklerini yeniden doğrulayın.

## Okuma sırası

1. [Kurumsal hizmet sözleşmesi](policies/tr/01_Kurumsal_Hizmet_Sozlesmesi.md)
2. [Gizlilik, kişi bazlı aydınlatma ve haklar](policies/tr/02_Gizlilik_ve_KVKK.md)
3. [Çerezler ve tarayıcı depolaması](policies/tr/03_Cerez_Politikasi.md)
4. [Müşteri adına veri işleme eki](policies/tr/04_Veri_Isleme_Sozlesmesi.md)
5. [Abonelik, Solo, pilot, deneme ve indirimler](policies/tr/05_Abonelik_ve_Kampanyalar.md)
6. [Kullanım kuralları ve itirazlar](policies/tr/06_Kabul_Edilebilir_Kullanim.md)
7. [Rota, CPIE ve teslim belgeleri](policies/tr/07_Rota_CPIE_ve_Belgeler.md)
8. [Kapalı pazaryeri eki](policies/tr/08_Pazaryeri_Kosullari.md)
9. [Dahili uyum ve olay yönetimi](internal/Compliance_Manual.md)

## Yayın koşulları

Önce [uzman inceleme formunu](review/Kararlar.md), ardından [kabul tutanağını](acceptance/Pilot.md) kullanın. Kurulu şirket, marka, adres, yetkililer, başvuru kanalı, veri alıcıları ve ülkeler gerçek bilgilerle doğrulanmalı. Köşeli parantezli alanları, iç notları ve kapalı hizmetleri müşteri kopyasından çıkarın. Yürürlük tarihi, dil, sürüm, önceki sürümden fark ve bütünlük özetini saklayın. Canlı işlemler için onaylı metin bulunmadığında kabul almayın.

### Sipariş formu için özel kayıtta doldurulacak alanlar

- Sağlayıcı ve Müşteri unvanı, adresi, işletme kaydı, vergi bilgisi, yetkili, yetki dayanağı ve bildirim kanalları.
- Seçilen faaliyet, paket, açık ve hariç özellikler, aktif araç veya yayın kapasitesi, API, SMS ve saklama sınırları.
- Program, teklif kimliği, katalog sürümü, başlangıç ve bitiş (saat dilimiyle), indirim sırası, net, vergi, toplam, ödeme ve fatura koşulları.
- İptal etkisi, iade yöntemi, veri çıkış süresi, saklama matrisi, alt işleyenler ve imzalı güvenlik eki.
- Kabul edilen her metnin sürümü, özeti ve teslim kanıtı, imza zamanı ve taraflar. Aydınlatma sunumu ve gerekiyorsa seçimli rıza ayrı kayıtlardır.

## Teknik sınırlar

Eski kataloglarda bindingBookings ve paidSubscriptions varsayılan olarak kapalıdır. Uygulama politikası ve ilgili sunucu onayı birlikte gerekir. RFQ veya pazaryeri iznine ek olarak teklif kabulü, rezervasyon oluşturma ve onayında LEGAL_APPROVAL_BINDINGBOOKINGS kontrol edilir. Pozitif tutarlı teklif kabulünde LEGAL_APPROVAL_PAIDSUBSCRIPTIONS, yük sahibi sözleşmesinde ayrıca LEGAL_APPROVAL_MARKETPLACE aranır. Test istisnası yalnız test modunda yerel freightos_test veritabanı içindir. Gerçek müşteri test veritabanına alınmaz.

Web önizlemesi /legal altında yalnız sekiz müşteri metnini gösterir. Bu dal izinleri açmaz. Mevcut dönemlerin otomatik kapatılması, hukuki metin imza kaydı, canlı ödeme, SMS ve saklama otomasyonu bu teslimde yoktur. Geliştirme ortamı tek başına muafiyet sağlamaz. Teklif istemek ve iptal, sözleşmeyi kabul etmekten ayrı kalır.
