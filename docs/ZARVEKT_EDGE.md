# ZARVEKT · 31 Aralık 2026 · NO-GO

## Kapsam ve kanıt

GitHub main 2573e82. Ayrı çalışma ağacındaki fe469b9 taslağı bu değişikliğe dahil edilmedi. İki Caddy taslağını birlikte çalıştırmayın. db6f960 yalnızca yerel tanıtım ve kapalı ortam şablonlarıdır. DNS yazımı, satın alma, dağıtım, abonelik ve marka başvurusu yapılmadı.

[Verisign](https://rdap.verisign.com/com/v1/domain/zarvekt.com) GoDaddy, 31.12.2026–31.12.2027 09:59 UTC, clientTransferProhibited, clientUpdateProhibited, clientDeleteProhibited ve clientRenewProhibited gösterdi. Sonuncusu otomatik yenileme tercihini göstermez. GoDaddy destekten yenileme kısıtını teyit edin. Sahip, ödeme yöntemi, otomatik yenileme ve gizlilik panelden doğrulanmalı. İki kurucu ayrı yetkili hesap kullansın. [GoDaddy kimlik doğrulaması](https://www.godaddy.com/help/what-is-an-identity-verification-method-31995) için doğrulayıcı uygulaması, ikinci yöntem ve alan adından bağımsız kurtarma adresi kullanın. Kurtarma kodlarını çevrimdışı saklayın. Yenilemeden 60/30/7 gün önce uyarı kurun. SSL, site oluşturucu, e-posta ve koruma eklerinin faturasını inceleyin. Sahip onayı olmadan iptal etmeyin.

Dış gözlem, tam bölge yedeği değildir. NS61/62.DOMAINCONTROL.COM, DS imzası yok, @ A 160.153.0.249, www CNAME zarvekt.com, apex AAAA/MX/TXT yok. _dmarc TXT quarantine, gevşek SPF/DKIM hizalaması ve mevcut harici rapor adresi var. Diğer altı servis A sorgusunda bulunamadı. HTTP 301, HTTPS apex ve www HEAD 404. HSTS, CSP, X-Frame-Options ve nosniff gözlenmedi.

## Kontrollü geçiş

1. GoDaddy bölgesini tarihli, özel depoya dışa aktarın. Kayıtların TTL, öncelik, TXT, CAA, SRV, doğrulama, DKIM ve yönlendirme ayarlarını karşılaştırın. Mevcut park IP’sini uygulama sunucusu olarak kullanmayın.
2. Kurucu onaylı [Cloudflare Free tam kurulumunda](https://developers.cloudflare.com/dns/zone-setups/full-setup/setup/) bütün kayıtları önce DNS-only karşılaştırın. E-posta kayıtları hep DNS-only. Eksik kayıt, eski DS veya doğrulanmamış hedef varsa durun. Yalnızca atanan iki NS’yi girin. Eski bölgeyi koruyun. Yetkili sunucular, 1.1.1.1 ve 8.8.8.8 ile NS/SOA/MX/TXT karşılaştırın. Active sonrası DNSSEC açıp üretilen DS’yi GoDaddy’ye girin ve doğrulayan çözümleyicide AD kontrol edin.
3. Yalnız hazır kurumsal kök ve www için gerçek sertifika, [Full strict](https://developers.cloudflare.com/ssl/origin-configuration/ssl-modes/full-strict/), minimum TLS 1.2, HTTPS, yönetilen ücretsiz kurallar, origin güvenlik duvarı ve sertifika bitiş uyarıları kullanın. Testteki geçici CA üretime taşınmaz. ACME durumunu kalıcı tutun, yenilemeyi sınayın. Onaydan sonra noindex kaldırılır ve robots sitemap adresini duyurur.
4. Hata halinde yeni DS’yi kaldırın, TTL sonrasında yokluğunu doğrulayın, eski NS çiftini ve yedeği geri yükleyin. Eski ve yeni posta kutularını geçiş boyunca koruyun. Uygulama hatasında önce erişimi kapatıp önceki imaj özetine dönün. Şema uyumsuzsa ayrı veritabanına doğrulanmış yedeği geri yükleyin.

## E-posta

Baran ve Kerem için baran@zarvekt.com ve kerem@zarvekt.com ayrı MFA korumalı kutular. info, sales ve support iki kurucuya, security ve privacy yalnız atanmış sorumluya teslim edilecek grup adresleri. Paylaşılan parola yok. [Zoho](https://www.zoho.com/mail/compare/overview.html) uygun bölgede ücretsiz plan sunuyor. Grup yetkileri ve gönderici desteğini doğrulayın. [Exchange Online P1](https://www.microsoft.com/en-us/microsoft-365/exchange/compare-microsoft-exchange-online-plans) iki kullanıcı için yıllık taahhütle 8 USD/ay, 96 USD/yıl ABD liste fiyatı.

Önce sahiplik TXT ve kutular, sonra sağlayıcının bölgeye özel MX ve tek SPF kaydı, panelde üretilen DKIM seçicisi ve açık anahtarı. Mevcut DMARC kaydını çoğaltmayın veya zayıflatmayın. Harici rapor alıcısını ve iznini doğrulayın. MX değişiminden önce sağlayıcı gönderimini sınayın. Sonrasında yedi adrese dışarıdan sentetik ileti gönderin, yetkili adreslerden yanıtlayın ve iki bağımsız alıcıda Authentication-Results SPF/DKIM/DMARC pass, hizalama ve spam klasörünü kontrol edin. Hata durumunda önceki MX/TXT kümesine dönün.

## Yerel doğrulama ve ortamlar

Repo kökünde:

```sh
docker compose -f infrastructure/corporate/compose.yaml up -d
node infrastructure/corporate/check.cjs
node infrastructure/corporate/layout.cjs
docker compose -f infrastructure/corporate/compose.yaml down
```

Yalnız loopback 18080/18443. Yerel CA geçici, sistem güven deposuna eklenmez. Menü ve taşma testleri 360/1440, güvenli başlıklar, statik dosyalar, 308, kapalı yollar ve altı reddedilen TLS adı geçti. Mevcut ikon, tasarım değişkenleri ve görsel kullanılır. Yeni bağımlılık yok.

infrastructure/deploy dizininde aşağıdaki komut yalnızca yapılandırmayı işler. demo yerine staging ve production da doğrulandı.

```sh
docker compose --env-file .env.production.example --env-file zarvekt-demo.env.example -f compose.production.yaml -f compose.no-go.yaml config --quiet
```

Son katman zorunlu. Her ortamın proje adı, sır dizini, veritabanı ve HTTPS origin değeri ayrı. LIVE_DATA_PRODUCTION_GATE=false. Dış port bulunmuyor. app üretime ayrıldı. demo sentetik veri ve süreli müşteri daveti, staging ekip MFA, admin ayrı yönetici kimliği ve RBAC gerektirir. Access veya özel ağ ile doğrudan origin erişimi kapanana kadar DNS yok. api ve status da ayrıldı. Tarayıcı API çağrıları aynı origin /api üzerinden kalır. apps/api/src/app.ts CORS ve değişikliklerde Origin denetimi, auth.ts HttpOnly/Secure/SameSite Strict ve /api/v1 kapsamı, local-mail.ts ilk origin bağlantısı korunur. Harici OAuth dönüşü eklenmedi. İleride tam dönüş yollarını ortam başına kaydedin. Tenant, RBAC ve oturum testleri geçmeden açmayın.

Mevcut API sınırı 300/dk, güvenilir proxy dışında istemci IP başlığı kabul edilmemeli. Üretim öncesi mevcut backup-postgres.sh ve restore-drill.sh ile şifreli ayrı depoya günlük yedek ve aylık geri yükleme testi, özel belgeler için ayrı yedek, alerts.yml için alıcı ve sentetik erişilebilirlik kontrolü gerekli. Kimlik bilgileri ve istek gövdelerini loglamayın. Yerel Caddy günlükleri 2 × 5 MB ile sınırlı.

## Bütçe ve marka

Ryzen 5 7640HS, yaklaşık 15,2 GiB RAM, gözlemde 1,2 GiB boş. Yalnız özel demo. Next.js, NestJS, PostgreSQL/PostGIS ve ClamAV için Frankfurt bölgesinde 16 GB başlangıç varsayımı. Türkiye’den p95 ve bellek ölçülmedi. [Lightsail](https://aws.amazon.com/lightsail/pricing/) 84 USD/ay, 1008/yıl. [DigitalOcean](https://www.digitalocean.com/pricing/droplets) 8 vCPU 96 USD, haftalık yedekle 115,20/ay, 1382,40/yıl. Tek sunucu yüksek erişilebilirlik sağlamaz. Önce işlemci ve RAM artırımı, sonra DB ayrımı. Üç eşit DigitalOcean sunucusu ve iki Exchange hesabı 353,60/ay, 4243,20/yıl. Vergi, yenileme, ek trafik, bağımsız yedek, rota hizmeti ve izleme hariç. Taahhüt yok.

.tr ve .com.tr öncelikli, .net ve .io ikincil. NS yanıtı alınmaması satın alınabilirlik kanıtı değildir. Alan adı marka hakkı sağlamaz. [TÜRKPATENT](https://www.turkpatent.gov.tr/research) üzerinden ZARVEKT ve benzerlerini araştırın. Hak sahibi, marka örneği, mal/hizmet listesi, gerekirse vekâlet ve ücret onayı hazırlayın. Yazılım hizmetleri için 42, indirilebilir yazılım için 9, fiilen sunuluyorsa 35 ve 39 kapsamını uzmanla doğrulayın. [EPATS](https://epats.turkpatent.gov.tr/) üzerinden başvuru kurucu onayına bağlıdır.
