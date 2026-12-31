# ZARVEKT Altyapı, Alan Adı, Kurumsal Tanıtım ve Kapalı Ortam Kılavuzu · 31 Aralık 2026 · NO-GO

## Kapsam, birleştirme ve kanıt

- **Durum:** Üretim **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`, `PILOT_OPERATIONAL_DOCUMENTS_ENABLED=false`). Kapsam **yalnızca Türkiye (`TR-ONLY-01`)**, müşteri markası **ZARVEKT**.
- **Taban ve birleştirme:** `origin/main` `f51337b` (`FUEL-INTELLIGENCE-01`, #100) tüm değişiklikleriyle korundu; taslak PR #99 (`5fe9ddd`) ve yerel `fe469b9` taslağındaki benzersiz katkılar bu tek altyapı PR'ında birleştirildi. Çakışan `Caddyfile.zarvekt`, `.env.zarvekt.example` ve ayrı Türkçe rapor dosyası tekilleştirilerek kaldırıldı.
- **GitHub dal koruması düzeltmesi:** Önceki `fe469b9` raporundaki *"branch protection yok"* bulgusu **yanlıştı**; yalnızca eski `/branches/main/protection` uç noktası sorgulanmıştı. Gerçek koruma **GitHub Repository Ruleset `30139330` (`FreightOS main review and CI`)** ile `refs/heads/main` üzerinde **aktiftir** (`deletion`, `non_fast_forward`, `pull_request`, zorunlu `quality` ve `security` kontrolleri, strict up-to-date). Koruma ayarlarına dokunulmadı.
- **Yapılmayanlar:** DNS yazımı, satın alma, abonelik, herkese açık dağıtım, hesap değişikliği veya marka başvurusu yapılmadı.

## Alan adı ve güvenlik (`zarvekt.com`)

- [Verisign RDAP](https://rdap.verisign.com/com/v1/domain/zarvekt.com) / [GoDaddy RDAP](https://rdap.godaddy.com/v1/domain/zarvekt.com): GoDaddy.com, LLC (IANA 146), `2026-12-31`–`2027-12-31 09:59 UTC`, `Domains By Proxy, LLC` gizlilik koruması etkin, `clientTransferProhibited`, `clientUpdateProhibited`, `clientDeleteProhibited`, `clientRenewProhibited`. Sonuncusu otomatik yenileme tercihini göstermez; GoDaddy destekten teyit edin.
- Sahip, ödeme yöntemi, otomatik yenileme ve ek ücretli eklentiler (SSL, site oluşturucu, üst koruma paketi, e-posta denemesi) panelden doğrulanmalı; kurucu onayı olmadan iptal edilmemeli. İki kurucu ayrı MFA korumalı hesap ([GoDaddy kimlik doğrulaması](https://www.godaddy.com/help/what-is-an-identity-verification-method-31995)) ve alan adından bağımsız kurtarma adresi kullanmalı; kurtarma kodlarını çevrimdışı saklamalı.
- Dış DNS gözlemi tam bölge yedeği değildir: `ns61/ns62.domaincontrol.com`, `DS` yok (`delegationSigned: false`), `@ A 160.153.0.249` (GoDaddy park; HTTP başlığındaki `Server: cloudflare` GoDaddy'nin kendi kenar ağıdır), `www CNAME zarvekt.com`, apex `AAAA/MX/TXT` yok. `_dmarc TXT` mevcut (`p=quarantine; adkim=r; aspf=r; rua=mailto:dmarc_rua@onsecureserver.net;`). Altı alt alan adı (`app`, `demo`, `admin`, `api`, `staging`, `status`) NXDOMAIN'dir; asılı kayıt yoktur.

## Kontrollü Cloudflare geçişi

1. GoDaddy bölgesini tarihli ve özel olarak dışa aktarın; referans şablon: `infrastructure/deploy/cloudflare-dns-zarvekt.bind`.
2. Kurucu onaylı [Cloudflare Free tam kurulumunda](https://developers.cloudflare.com/dns/zone-setups/full-setup/setup/) kayıtları önce DNS-only karşılaştırın. E-posta kayıtları her zaman DNS-only kalır.
3. Yalnız hazır kurumsal kök ve `www` için gerçek sertifika, [Full (strict)](https://developers.cloudflare.com/ssl/origin-configuration/ssl-modes/full-strict/), minimum TLS 1.2, HTTPS, ücretsiz WAF kuralları, origin güvenlik duvarı ve sertifika bitiş uyarıları kullanın.
4. Atanan iki NS’yi GoDaddy’ye girin; `1.1.1.1` ve `8.8.8.8` üzerinde NS/SOA/MX/TXT karşılaştırın. `Active` sonrası DNSSEC açıp `DS` kaydını GoDaddy’ye girin ve doğrulayan çözümleyicide `AD` / `delegationSigned: true` doğrulayın.
5. **Rollback:** Yeni `DS` kaydını kaldırın, TTL sonrasında yokluğunu doğrulayın, eski NS çiftini (`ns61/ns62.domaincontrol.com`) geri yükleyin.

## Tekilleştirilmiş Caddy, ortam ve güvenlik sınırları

- **İzole kurumsal tanıtım (`infrastructure/corporate/`):** Yalnızca loopback (`127.0.0.1:18080/18443`) üzerinde statik Türkçe sayfa, SRI `sha384` sabitlenmiş varlıklar, `Link: <https://zarvekt.com/>; rel=canonical` başlığı, `308` `www → apex` yönlendirme, `X-Robots-Tag: noindex`, sıkı CSP (`default-src 'none'`), sterilize edilmiş `/status.json` ve `/api`, `/app`, `/login`, `/admin`, `/demo`, `/metrics`, `/.env` yollarında `404`. Altı hazır olmayan alt alan adı TLS el sıkışmasında reddedilir.
- **Kapalı uygulama ortamları (`infrastructure/deploy/`):**
  - `compose.production.yaml` tek başına (yanlışlıkla `compose.no-go.yaml` olmadan) çalıştırılsa bile **fail-closed NO-GO** kalır: `caddy` varsayılan olarak `profiles: ["disabled-edge"]` altındadır, `Caddyfile.closed` (`403`) bağlar ve yalnızca `127.0.0.1` arayüzüne bağlıdır; `api`, `web` ve `migrate` üzerinde `LIVE_DATA_PRODUCTION_GATE: "false"`, `api` üzerinde `PILOT_OPERATIONAL_DOCUMENTS_ENABLED: "false"` sabitlenir; `start-service.sh` `LIVE_DATA_PRODUCTION_GATE != false` durumunda süreci exit `1` ile durdurur.
  - `compose.no-go.yaml` savunma derinliği (defense-in-depth) katmanı olarak portları `!reset []` ile sıfırlar ve kapalı bayrakları yineler.
  - **Benzersiz `/24` ingress alt ağları (`FOS_INGRESS_PREFIX` zorunlu `:?`, varsayılan yok):** `zarvekt-demo` → `172.30.251.0/24` (`.254`), `zarvekt-staging` → `172.30.252.0/24` (`.254`), `zarvekt-production` → `172.30.253.0/24` (`.254`), `recovery-drill.py` → `172.30.250.0/24`. Her ortam ayrı `FOS_ENV`, `APP_DOMAIN`, `FOS_SECRET_DIR`, `CADDY_STATE_DIR`, `POSTGRES_DB` kullanır.
  - `zarvekt-demo.env.example` ve `zarvekt-staging.env.example` üzerinde `PILOT_INVITE_ONLY=true` ve **Cloudflare Zero Trust Access / özel VPN zorunludur**.
  - Mevcut `infrastructure/deploy/Caddyfile` dosyası `rc03.unit.test.ts` ve `runtime-smoke.py` uyumluluğu için tek kanonik reverse-proxy şablonu olarak korundu.
- **HTTP 503 E2E incelemesi:** PR #99 (`52961478157`) `quality` CI başarısızlığı `map-demo.spec.ts` değil, `tests/e2e/trust.spec.ts:4-7` içindeki eski `**/api/v1/ready` (`503`) mock'u ve `/API durumu doğrulanamadı/` beklentisiydi (`status.tsx` `/api/public-status` ucuna taşındığından). `trust.spec.ts` `**/api/public-status` (`503`) ve `/Hizmet durumu doğrulanamadı/` olarak güncellendi. `map-demo.spec.ts` içindeki `503` yalnızca self-hosted PMTiles kurtarma testinde (`line 345`) bulunur; canlı önizlemede `/api/map-tiles/health` ve `/api/map-routing/demo` HTTP `200` dönmektedir.
- **Caddy imajı sertleştirmesi (`SEC-IMAGE-CLOSURE-01`):** Eski `caddy:2.11-alpine@sha256:003a9780...` (22 HIGH CVE) yerine `infrastructure/deploy/Dockerfile.caddy` (sabit `v2.11.9` kaynak arşiv SHA-256 doğrulamalı, `golang:1.27.5-alpine3.25`, `alpine:3.25.1`, `smallstep/certificates@v0.31.0`, `klauspost/compress@v1.21.0`, `golang.org/x/net@v0.65.0`, `USER 1000:1000`) kullanılır. Hem `compose.production.yaml` hem `infrastructure/corporate/compose.yaml` bu tarife bağlanmıştır; Trivy `0.77.0` `--release` sonucu `0` HIGH/CRITICAL. Üretim kapısı **NO-GO** ve `LIVE_DATA_PRODUCTION_GATE=false` / `PILOT_OPERATIONAL_DOCUMENTS_ENABLED=false` korunur.
- **Uygulama SEO ve durum ucu (`apps/web`):**
  - `apps/web/src/lib/seo.ts`: `resolveSiteUrl()`, `isNoIndex()`, `canonicalFor(path)`.
  - Sayfa bazlı `alternates.canonical`: `/` (`page.tsx`), `/[slug]` (`generateMetadata`), `/pricing` (`pricing/layout.tsx`), `/map-demo` (`map-demo/page.tsx`). Kök `layout.tsx` sabit `/` canonical **koymaz**.
  - `robots.ts`, `sitemap.ts`, `opengraph-image.tsx` eklendi; `NEXT_PUBLIC_NOINDEX=true` derlemesinde `Disallow: /` ve boş sitemap döner.
  - Özel yollar (`admin`, `app`, `private-workspace` layout'ları + `(accounts)`, `driver`, `track`, `legal`, `trust`) `robots: { index: false, follow: false }` ve `proxy.ts` üzerinden `X-Robots-Tag: noindex, nofollow` ile korunur.
  - `/api/public-status` (`apps/web/src/app/api/public-status/route.ts`) ve `trust/status.tsx`: Caddy tarafından `404` ile kapatılan `/api/v1/ready` yerine iç veritabanı/sürüm/hata sızdırmayan sterilize durum JSON'u kullanır.

## Kurumsal e-posta (7 adres)

- `baran@zarvekt.com`, `kerem@zarvekt.com` (ayrı MFA korumalı kutular); `info@`, `sales@`, `support@`, `security@`, `privacy@zarvekt.com` (rol bazlı grup/alias, paylaşılan parola yok).
- Sağlayıcı karşılaştırması:
  - **Zoho Mail Lite (EU, 5 GB):** 2 kutu × `$1/ay` (yıllık) = **`$2/ay` (`$24/yıl`)**; webmail yeterliyse Free (`$0`).
  - **Exchange Online P1:** 2 kullanıcı yıllık taahhütle **`$8/ay` (`$96/yıl`)** ABD liste fiyatı.
  - **Google Workspace / Microsoft 365 Business Basic:** 2 kullanıcı yıllık taahhütle **`$14/ay` (`$168/yıl`)**.
  - **Resend Free:** Uygulama işlemsel e-postaları (`EMAIL_PROVIDER=RESEND`, ayrı `send.zarvekt.com` alt alan adı önerilir) için **`$0/ay`**.
- MX değişiminden önce sahiplik TXT, tek SPF, DKIM seçicisi ve kutuları doğrulayın; mevcut DMARC kaydını çoğaltmayın/zayıflatmayın. 7 adrese dışarıdan test iletisi gönderip iki bağımsız alıcıda `SPF/DKIM/DMARC pass` doğrulayın.

## Barındırma ve yerel donanım

- Yerel donanım: AMD Ryzen 5 7640HS, ~15,2 GiB RAM (Windows). **Yalnızca kapalı/özel demo içindir.**
- Maliyet tahmini (KDV/yenileme/trafik/izleme hariç):
  - **Hetzner Cloud CX32/CX33 (DE, 4 vCPU / 8 GB):** `€6,80–€8,99/ay` (`€81,60–€107,88/yıl`) — tek-node staging/pilot için en uygun başlangıç.
  - **AWS Lightsail (Frankfurt, 16 GB):** `$84/ay` (`$1.008/yıl`).
  - **DigitalOcean Basic Droplet (Frankfurt, 8 vCPU / 16 GB):** `$96/ay` (haftalık yedekle `$115,20/ay`, `$1.382,40/yıl`); 3 eşit ortam + 2 Exchange hesabı `$353,60/ay` (`$4.243,20/yıl`).
- Mevcut `backup-postgres.sh`, `restore-drill.sh` ve `alerts.yml` prosedürleri korunmuştur; üretim öncesi ayrı depoya şifreli günlük yedek ve geri yükleme tatbikatı zorunludur.

## Marka koruması

- Alan adı mülkiyeti **marka hakkı değildir**. `.tr` ve `.com.tr` (TRABİS belgesiz) öncelikli, `.net` ve `.io` ikincil savunma alan adlarıdır.
- [TÜRKPATENT](https://www.turkpatent.gov.tr/research) üzerinden benzerlik araştırması yapın. 2026 resmi harçlar (Sınıf 9, 35, 39, 42 — vekillik hariç): **`11.940 TL` başvuru + `7.010 TL` tescil = `18.950 TL`**. Başvuru: [EPATS](https://epats.turkpatent.gov.tr/) (kurucu onayı gerektirir).

## Yerel doğrulama komutları

```sh
docker compose -f infrastructure/corporate/compose.yaml up -d
node infrastructure/corporate/check.cjs
node infrastructure/corporate/layout.cjs
docker compose -f infrastructure/corporate/compose.yaml down

docker compose --env-file infrastructure/deploy/.env.production.example --env-file infrastructure/deploy/zarvekt-demo.env.example -f infrastructure/deploy/compose.production.yaml -f infrastructure/deploy/compose.no-go.yaml config --quiet
```

`demo` yerine `staging` ve `production` ile de doğrulanır; `compose.no-go.yaml` her zaman son katman olarak uygulanır.
