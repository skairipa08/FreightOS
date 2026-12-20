# FreightOS RC-04 · Güncel Finansal Model Özeti (20.12.2026)

- **Excel Model:** [FreightOS_RC-04_Finansal_Model_2026-12-20.xlsx](FreightOS_RC-04_Finansal_Model_2026-12-20.xlsx) (6 sayfa, tamamen formül tabanlı)
- **Üretim Betiği:** [build_financial_model.py](build_financial_model.py)
- **Orijinal RC-02.1 Paketi:** Korundu (`kaynaklar/RC-02.1/`).

## 1. Resmî Döviz Kurları (Hafta Sonu — Son İş Günü)

20 Aralık 2026 Pazar günü olduğundan, son resmî iş günü olan **18 Aralık 2026 (Cuma)** canlı XML verileri kullanılmıştır:

- **TCMB (`Bulten_No=2026/239`, `18.12.2026`):** `USD/TRY = 51,3241` (Satış), `EUR/TRY = 55,0322` (Satış), `GBP/TRY = 65,7781` (Satış)
- **ECB (`eurofxref-daily.xml`, `2026-12-18`):** `EUR/USD = 1,0704`, `EUR/TRY = 55,0372` (TCMB ile fark ~%0,009)
- **Kritik RC-02.1 Düzeltmesi:** RC-02.1 modelindeki örnek `1 EUR = 39,00 TRY` kuru güncel resmî kura kıyasla **-%29,1 düşük** kalmaktaydı; güncel `55,0322` kuruyla tüm dövizli maliyetler orijinal fatura para biriminden (EUR/USD/TRY) yeniden hesaplandı (**+%41,1** kur etkisi).

## 2. Doğrulanan Önemli Fiyat Değişimleri ve Kısıtlar

- **Cloudflare R2:** `01.01.2027` itibarıyla yeni hesaplarda `$0,015` → **`$0,0185 / GB-ay`** geçişi (egress `$0`). Model üst bütçe için `$0,0185` kullanır.
- **Twilio TR SMS URL Engeli:** Yerel kuruluş ve tescilli başlık olmadan Türkiye numaralarına URL içeren SMS gönderimi engellenmektedir. Sürücü bağlantısı için **Netgsm** (`~₺0,42/SMS` standart KDV+ÖİV dahil; başlangıç 1.000 paket ~₺0,90, 10.000 toplu ~₺0,09) birincil tutulmuştur.
- **Hetzner Cloud (KDV hariç):** CX23 `€5,99/ay`, CX33 `€8,99/ay`, CPX21 `€9,49/ay`, Storage Box BX11 `€3,20/ay`.
- **HERE Routing v8 (Base Plan):** 5.000 ücretsiz gelişmiş kamyon+trafik işlemi/ay; aşım **`$2,92 / 1.000`** istek.
- **Resend:** 3.000/ay ücretsiz (100/gün); Pro `$20/ay` (50.000 e-posta), aşım `$0,90/1.000`.
- **Bilinmeyenler (`BILINMIYOR`, sıfır sayılmadı):** PTV kurumsal sözleşme fiyatı, KGM/HGS resmî API ücreti, ödeme/e-Fatura işlem komisyonu, hukuk/SGK/maaş yükleri.

## 3. Ölçek Senaryoları (Bilinen Teknik Maliyet + Solo %35 Maruziyeti)

| Aktif Kullanıcı | Bilinen Teknik Maliyet (TRY/ay) | Bilinen Teknik Maliyet (EUR/ay) | Kullanıcı Başı (TRY/ay) | Solo %35 Ücretsiz Pay (TRY/ay) |
| --- | ---: | ---: | ---: | ---: |
| 100 | 1.189 | 21,61 | 11,89 | 416 |
| 500 | 6.417 | 116,61 | 12,83 | 2.246 |
| 1.000 | 15.460 | 280,92 | 15,46 | 5.411 |
| 5.000 | 67.977 | 1.235,22 | 13,60 | 23.792 |
| 10.000 | 136.009 | 2.471,45 | 13,60 | 47.603 |

> Not: Onaylı müşteri fiyatları (Solo ₺499, Fleet Starter ₺1.500, Fleet Pro ₺3.000, Fleet Business ₺7.500, Shipper Free ₺0 / Starter ₺2.000 / Pro ₺4.000 / Business ₺7.500 / Corporate ₺12.500 — KDV hariç) **değiştirilmemiştir**. Tabloda destek/operasyon insan maliyeti ayrı tahmin satırındadır (varsayım: ₺45/kullanıcı/ay).

## 4. Önerilen Bütçe Eşikleri (ETKİNLEŞTİRİLMEDİ)

- **%50 Bilgilendirme:** ₺10.000/ay (önbellek ve kullanım incelemesi)
- **%80 Uyarı:** ₺20.000/ay (kurucu onayı + self-hosted Valhalla değerlendirmesi)
- **%100 Kritik:** ₺30.000/ay (yeni Solo kayıtlarını manuel duraklatma seçeneği; mevcut 365 günlük haklar korunur)
