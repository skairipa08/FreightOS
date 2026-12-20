# FreightOS RC-02.1 · Öncelikli Edinme, Hesap Kurulumu ve API Anahtarı Kontrol Listesi

> **Güvenlik Kuralı:** Gerçek API anahtarları, parolalar, oturum belirteçleri ve özel sertifikalar **asla** Git deposuna, dokümanlara veya sohbete eklenmez. Tüm değerler yalnızca yerel `.env` veya gizli anahtar yöneticisine (Vault / Secrets Manager) yazılır.

## P0 · Pilot Çıkışı İçin Zorunlu (Ücretsiz / En Düşük Maliyet)

### 1. MET Norway Locationforecast 2.0 (Hava Durumu — Birincil)
- **Maliyet:** €0 (CC BY 4.0, ticari kullanıma açık, atıf zorunlu).
- **Canlı Test Bulgusu (20.12.2026):** `evaluation@example.com` yer tutucusu **HTTP 403** döndü. Gerçek şirket e-postası veya alan adı zorunludur.
- **İnsan Aksiyonu:** Gerçek iletişim adresini onaylayın (`ops@freightos.com.tr` veya üretim alan adı).
- **Yapılandırma (`.env`):**
  ```env
  MET_NORWAY_CONTACT=ops@<gercek-alan-adi>
  ```
- **Doğrulama:** `MetNorwayAdapter` 48 saatlik tahmini en az **3 saatlik ızgara önbelleği** ile çekmeli; yanıtta CC BY 4.0 atfı arayüzde gösterilmeli.

### 2. HERE Location Services · Base Plan (Ağır Vasıta Rotalama — Birincil)
- **Maliyet:** €0 başlangıç (kredi kartı gerekmez): **30.000 standart** / **5.000 gelişmiş (kamyon + canlı trafik) işlem/ay** ücretsiz.
- **Kurulum Adımları:**
  1. https://platform.here.com/ adresinden kurumsal hesap açın (şirket e-postası doğrulaması — **insan aksiyonu**).
  2. *Access Manager → Apps* altında `FreightOS-Pilot` uygulaması oluşturun.
  3. *Credentials → API Keys* bölümünden tek bir API anahtarı üretin ve **yalnız Routing v8** yetkisini bırakın.
  4. Kota uyarısı (4.000 / 5.000 işlem %80 eşiği) ve günlük harcama sınırı ekleyin.
- **Yapılandırma (`.env`):**
  ```env
  ROUTING_PRIMARY_PROVIDER=HERE
  HERE_API_KEY=<gizli-anahtar>
  ```
- **Lisans / Önbellek Notu:** Kalıcı rota/geometri veritabanı yasaktır; `TenantRouteCache` yalnız HTTP başlıklarına uyumlu kısa TTL ile kullanılmalıdır.

### 3. Resend (İşlemsel E-posta — Birincil)
- **Maliyet:** €0 (3.000 e-posta/ay, 100/gün limit). Aşımda Pro **$20/ay** (50.000 e-posta).
- **Kurulum Adımları:**
  1. https://resend.com/ üzerinde hesap oluşturun (**insan aksiyonu**: e-posta doğrulaması).
  2. Gönderici alan adını (`freightos...`) ekleyin; verilen **SPF, DKIM ve DMARC** DNS kayıtlarını alan adı sağlayıcısına ekleyin (**insan aksiyonu**).
  3. Yalnız `Sending access` yetkili API anahtarı üretin.
- **Yapılandırma (`.env`):**
  ```env
  EMAIL_PROVIDER=RESEND
  EMAIL_FROM_ADDRESS=noreply@<dogrulanmis-alan-adi>
  RESEND_API_KEY=<gizli-anahtar>
  ```

---

## P1 · Türkiye Operasyonu ve Üretim Altyapısı

### 4. Netgsm (SMS — Türkiye Birincil)
- **Maliyet:** Ön ödemeli TL paketler (KDV+ÖİV dahil). Standart ~₺0,42/SMS, 10.000 toplu ~₺899 (~₺0,09/SMS), 1.000 OTP ~₺316.
- **Zorunlu İnsan / Yasal Aksiyonlar:**
  1. Kurumsal abonelik başvurusu (vergi levhası, imza sirküleri, kimlik doğrulama).
  2. Alfanümerik gönderici başlığı (`FREIGHTOS` vb.) tescil onayı.
  3. **İYS** (İleti Yönetim Sistemi) ve **KVKK** aydınlatma metni onayı.
  4. İlk OTP/SMS paketinin satın alınması (önceden yazılı onay olmadan satın alma yapılmaz).
- **Yapılandırma (`.env`):**
  ```env
  SMS_PROVIDER=NETGSM
  NETGSM_USERCODE=<abone-no>
  NETGSM_PASSWORD=<api-parolasi>
  NETGSM_MSGHEADER=<onayli-baslik>
  ```

### 5. Hetzner Cloud + Storage Box + Cloudflare R2 (Barındırma, Yedek, Belge)
- **Maliyet (Pilot 100 kullanıcı):** Hetzner EU ~€18/ay + Storage Box BX11 (1 TB) €3,20/ay + Cloudflare R2 (10 GB ücretsiz, $0 egress).
- **Zorunlu İnsan Aksiyonları:** Ödeme yöntemi ekleme, AB veri işleme sözleşmesi (DPA/GDPR) kabulü ve KVKK yurt dışı aktarım değerlendirmesi.
- **Önerilen Otomasyon (kurulum sonrası):**
  - PostgreSQL 17 + PostGIS Docker Compose veya yerel servis.
  - Gece `pg_dump` + **Restic/Borg** ile şifrelenmiş otomatik yedek → Hetzner Storage Box (3-2-1 kuralı).
  - Sentry Developer (Free) ve Grafana Cloud Free uyarı kuralları.

### 6. Türkiye HGS / Köprü Canlı Doğrulama (YSS, Osmangazi, Çanakkale, KGM)
- **Durum:** Resmî ücretsiz JSON REST API mevcut değildir.
- **Aksiyon:** `HERE_API_KEY` alındıktan sonra İstanbul–Gebze, İstanbul–Bursa (Osmangazi), Kuzey Marmara (YSS) ve Çanakkale geçişleri en az 3 araç sınıfı/aks profili için gerçek tarifelerle karşılaştırılmalı; farklar `toll-engine.ts` sürümlü override tablosuna işlenmeden `TR` için `liveVerified: true` yapılmamalıdır.

---

## P2 · Yedek (Fallback) ve Büyüme Aşaması

### 7. PTV Developer v1 (Rota / Geçiş — Yedek)
- https://developer.myptv.com/ üzerinden süresiz ücretsiz geliştirici anahtarı alın (matris ≤250 ilişki).
- Avrupa ölçeğinde ticari sözleşme gerekirse teklif talep edin.
- **Yapılandırma:** `ROUTING_FALLBACK_PROVIDER=PTV_LOGISTICS`, `PTV_API_KEY=<gizli-anahtar>`.

### 8. Twilio (Uluslararası SMS — Yedek)
- AB/Avrupa sürücüleri için yedek kanal. Türkiye'de Türkçe karakter (UCS-2) segment çarpanı nedeniyle maliyet yüksek olabilir.
- **Yapılandırma:** `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`.

### 9. Open-Meteo Ticari Plan (Hava Durumu — Yedek SLA)
- MET Norway SLA sunmadığından, kurumsal SLA gerekiyorsa **$29/ay Standard (1M çağrı/ay)** planı değerlendirilebilir.
- Onay alınmadan `WEATHER_OPEN_METEO_COMMERCIAL_CONFIRMED=false` kalmalıdır.

### 10. Birim Maliyet Muhasebe Değişkenleri (RC-02)
Sözleşme fiyatları netleştiğinde (eksik değer asla `0` sayılmaz, `null` kalır):
```env
PROVIDER_UNIT_COST_CURRENCY=EUR
PROVIDER_UNIT_COST_ROUTING_MINOR=
PROVIDER_UNIT_COST_TRAFFIC_MINOR=
PROVIDER_UNIT_COST_WEATHER_MINOR=
PROVIDER_UNIT_COST_SMS_MINOR=
PROVIDER_UNIT_COST_EMAIL_MINOR=
PROVIDER_UNIT_COST_STORAGE_MINOR=
```

---

## Yapılanlar vs İnsan Onayı Bekleyenler Özeti
- **Otomatik Tamamlanan:** RC-02 analizi, güncel fiyat/kota/lisans araştırması, 5 ücretsiz canlı uç nokta testi, Excel maliyet modeli, Türkçe PDF raporu ve bu kontrol listesi.
- **İnsan Onayı Zorunlu:** Hesap açma/KYC doğrulamaları, DNS (SPF/DKIM/DMARC) ekleme, İYS/KVKK/GDPR hukuki onayı, kredi kartı/paket satın alımları ve gerçek API anahtarlarının `.env`/Vault içine girilmesi.
