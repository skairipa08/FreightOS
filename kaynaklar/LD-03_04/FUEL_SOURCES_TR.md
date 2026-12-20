# LD-04 · Türkiye Akaryakıt Fiyat Kaynakları Değerlendirme ve Kanıt Kaydı

- **Tarih:** 20 Aralık 2026
- **Kapsam:** Motorin (`DIESEL`), Kurşunsuz Benzin 95 (`GASOLINE_95`), Otogaz LPG (`LPG_AUTOGAS`)
- **Politika:** Yetkisiz erişim, CAPTCHA/anti-bot aşımı, sahte istasyon fiyatı üretimi ve ücretli abonelik alımı **kesinlikle yasaktır**.

## 1. Doğrulanmış Kaynak Karşılaştırma Matrisi

| Kaynak | Uç Nokta / Kanal | Durum | Lisans / Yetki | Kapsam ve Granülarite | Doğrulama Bulgusu (20.12.2026) |
| --- | --- | --- | --- | --- | --- |
| **EPDK Günlük LPG Bülteni** (`EPDK_FUEL_LPG`) | `https://apigateway.epdk.gov.tr/lpgBayiSatisFiyatBultenGunluk` | **`LIVE`** | Resmî kamu web servisi (ücretsiz) | Ulusal (`NATIONAL`), Otogaz/Dökme/Tüplü LPG | HTTP 200 `{statusCode, data}`; **`Otogaz=47,558750 TRY/L` (`2026-12-20`)** doğrulandı. |
| **EPDK İllere Göre Akaryakıt** (`EPDK_FUEL_PETROL`) | `https://apigateway.epdk.gov.tr/petrolPiyasasiIllereGoreAkaryakitFiyatlari` | **`LIVE` (il=6) / `PARTIAL` (genel)** | Resmî kamu web servisi (hız sınırlı `ERR-224`) | İl + Marka (`PROVINCE`), Motorin, Benzin 95, Diğer | **Kritik bulgu:** API zarf yerine **düz JSON dizisi** döndürür; **Pazar günleri bazı iller `200 null`** döner (`il=34`). **Ankara (`il=6`) 502 satır döndürdü:** 316 satır **2016-06-10 arşiv kaydı** olup otomatik reddedildi; **186 güncel 2026 satırı** (`2026-12-18`: Motorin `72,58–87,14 TRY/L`, Benzin 95 `66,81–76,04 TRY/L`, 32 marka!) başarıyla kaydedildi. İstekler arası min. `5.000 ms` aralık ve `429` durdurma koruması uygulanmıştır. |
| **Resmî/Yetkili Manuel İçe Aktarım** (`MANUAL_OFFICIAL_IMPORT`) | `POST /api/v1/live-data/fuel/import` | **`READY`** | Organizasyonun fatura/filo kart/EBİS kaynağı | `NATIONAL` / `PROVINCE` / `DISTRICT` / `STATION` | Admin + MFA korumalı, SHA-256 izlenebilirlikli, ticari yetki işaretli sıfır maliyetli aktarım yolu. |
| **Opet Web Arka Plan JSON** (`api.opet.com.tr`) | `https://api.opet.com.tr/api/fuelprices/*` | **`BLOCKED_LICENSE`** | **Belgelenmiş geliştirici API lisansı yok** | 82 il bölgesi (`34`/`934` ayrımı), ilçe bazlı Motorin/Benzin | Teknik olarak HTTP 200 JSON döndürdüğü ve `robots.txt Allow: /` olduğu görüldü; ancak resmî ticari API anahtarı/kullanım sözleşmesi bulunmadığı için **üretim akışına bağlanmamıştır**. |
| **Petrol Ofisi / Shell Türkiye** | Resmî web sorgulama sayfaları | **`BLOCKED_CREDENTIALS`** | Kurumsal B2B / filo kart sözleşmesi gerekir | İl/ilçe/istasyon | Kamuya açık belgelenmiş ücretsiz ticari API yoktur; yazılı B2B sözleşme olmadan veri kazıma yapılmaz. |
| **CollectAPI** | Üçüncü taraf ticari toplayıcı | **`BLOCKED_CREDENTIALS`** | Ücretli API anahtarı | İl/ilçe | Satın alma yapılmaması kuralı gereği devre dışıdır. |
| **AB Haftalık Petrol Bülteni (EC WOB)** | `energy.ec.europa.eu` | **`OUT_OF_SCOPE_TR`** | Resmî AB açık verisi (XLSX) | Yalnız AB-27 ülkeleri | Türkiye AB üyesi olmadığından kapsam dışıdır; Avrupa rotaları için sonraki aşamada değerlendirilebilir. |

## 2. Güvenlik ve Doğruluk Garantileri

- **Arşiv tarihi koruması:** 365 günden eski `GecerlilikTarihi` kayıtları (ör. EPDK `2016-06-10`) `EPDK_PETROL_ARCHIVE_STALE` sayacıyla **canlı akıştan reddedilir** ve asla güncel hesaplara girmez.
- **Satır bazlı tazelik:** `<= 5 gün` → `LIVE`, `<= 14 gün` → `FRESH`, `> 14 gün` → `STALE`. `getReferenceBundle()` ve `estimateRouteFuelAndRefueling()` yalnız `LIVE`/`FRESH` ve `isAuthorizedCommercial=true` kayıtları kabul eder.
- **Hız sınırı uyumu:** `minIntervalMs=5000`, `429 Retry-After` saygısı ve `ERR-224` anında güvenli durdurma devresi.
- **Uydurma istasyon fiyatı yasağı:** İl/ilçe düzeyi referans fiyatları asla istasyon fiyatı gibi sunulmaz (`PROVINCE_DISTRICT_REFERENCE_ONLY_NO_STATION_FABRICATION`).
