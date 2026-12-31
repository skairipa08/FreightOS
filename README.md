# ZARVEKT

ZARVEKT (dahili depo/paket kodu: `FreightOS`), Türkiye karayolu taşımacılığı (`TR-ONLY-01`) için geliştirilen web uygulamasının müşteri odaklı markasıdır. Açık demo, taşıyıcı ve gönderici senaryolarındaki örnek kayıtları tarayıcı oturumunda tutar. Özel çalışma alanı şirket kapsamlı yük, operasyon ve finans kayıtlarını PostgreSQL’de yönetir. Pazaryeri özel alanda pilot şirketlere açıktır.

## PR-01 · Yerel pilot

[İzole kurulum, test, yedek ve geri dönüş](docs/pilot-readiness/PR-01.md). İlk kurulumda temiz çalışma ağacında pnpm pilot:setup kullanın. Paylaşılan ortam aşağıda açıklanmıştır.

## Windows'ta günlük kullanım

`START_FREIGHTOS.cmd` bulunduğu çalışma ağacını kullanır ve [localhost:3000](http://localhost:3000) adresini açar. Bu ağaçta Node 24, pnpm 10.34.10, kurulu bağımlılıklar, kök `.env` ve aşağıda açıklanan yerel PostgreSQL 17 kümesi gerekir. Docker veya WSL gerekmez.

- Next.js geliştirme sunucusu 3000 portunda çalışır. Tarayıcı sekmesinde dal ve başlangıç commit'i görünür. Aynı origin üzerindeki `/api/v1`, 127.0.0.1:3001 adresine iletilir. Geliştirme veritabanı 127.0.0.1:5433 üzerinde `freightos` adlı veritabanıdır. Test hesabı ve veritabanı ayrıdır.
- Soğuk başlangıç bekleyen migration'ları uygular, API ve paketleri derler, v1.0 kataloğunu yinelenebilir biçimde içe aktarır. Kullanıcıları yeniden oluşturmaz. Demo verisi yalnız tarayıcı oturumundadır. Özel geliştirme hesapları aşağıdadır. Sadece kurgusal şirketler için gerekirse `pnpm marketplace:pilot <şirket-UUID> enable` kullanın. Canlı sağlayıcılar ayrıca yapılandırılmalıdır.
- Web HMR ve TypeScript izleyicileri açıktır. Aynı sürüm yeniden başlatıldığında mevcut süreçler kullanılır. Yeni commit sonrası START komutunu tekrarlayın. Ortam, şema veya bağımlılık değişince önce STOP, sonra START çalıştırın. Günlükler `.data/windows-dev/` altındadır.
- `STOP_FREIGHTOS.cmd` oluşturulma zamanı ve rastgele süreç etiketi doğrulanmış web, API ve derleyici süreçlerini kapatır. Geliştirme ve testin paylaştığı PostgreSQL açık kalır. İlgisiz port sahiplerine müdahale edilmez.

## İlk kurulum ve alternatif Compose akışı

Node.js 24 ve pnpm 10.34.10 kullanın. Compose seçeneği için Docker Desktop'ın Linux motoru çalışıyor olmalıdır.

```powershell
# Sprint 11.5 çalışma ağacının kökünde
if (!(Test-Path .env)) { Copy-Item .env.example .env }
pnpm install --frozen-lockfile
```

Aşağıdaki değişkenleri Git dışında kalan kök `.env` dosyasında doldurun. Geliştirme ve test için farklı rastgele parolalar kullanın. PowerShell 7'de `[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(24))` her çalıştırıldığında URL'de kullanılabilecek yeni bir değer üretir.

| Değişken | Yerel ayar |
|---|---|
| `DB_PASSWORD` | Compose geliştirme veritabanı parolası |
| `TEST_DB_PASSWORD` | Compose test veritabanı parolası |
| `DATABASE_URL` | `postgresql://freightos:<URL-kodlanmış-parola>@127.0.0.1:5433/freightos` |
| `TEST_DATABASE_URL` | `postgresql://freightos_test:<URL-kodlanmış-test-parolası>@127.0.0.1:5434/freightos_test` |
| `DEV_SEED_PASSWORD` | Kurgusal seed hesapları için 16–256 karakterlik geçici parola |
| `API_HOST`, `API_PORT` | Varsayılan `127.0.0.1` ve `3001` |
| `WEB_ORIGINS` | Varsayılan `http://localhost:3000`. Birden çok origin için virgülle ayırın |
| `SWAGGER_ENABLED` | Loopback geliştirme API'sinde `true` |
| `LOCAL_MAILBOX` | Geliştirme için depo dışında mutlak posta kutusu yolu. Windows örneği `C:/Users/YourName/AppData/Local/FreightOS/mailbox` |
| `FREIGHTOS_API_URL` | Next.js derlemesinin yönleneceği API origin'i. Varsayılan `http://127.0.0.1:3001`. Değiştirirken web sürecine ortam değişkeni olarak verin ve tekrar derleyin |

Kurumsal sertifika kullanan ağlarda gerekli olduğunda `$env:NODE_OPTIONS='--use-system-ca'` ayarını kullanın.

```powershell
pnpm db:up
pnpm db:migrate
pnpm build
pnpm db:seed
pnpm dev
```

- [Özel çalışma alanı](http://localhost:3000/private-workspace) için `owner@north.example.test` ve `DEV_SEED_PASSWORD` ile giriş yapın. Karşı şirket hesabı `owner@south.example.test`. Kuzey şirketinde `admin@north.example.test`, `dispatch@north.example.test`, `accountant@north.example.test`, `driver@north.example.test` ve `viewer@north.example.test` de bulunur. Geliştirme seed işlemi yalnızca boş kullanıcı ve şirket tablolarında çalışır. Test ortamı kurgusal hesapların parolalarını ve oturumlarını sıfırlar.
- [Swagger](http://127.0.0.1:3001/docs) içindeki `POST /api/v1/auth/login` işlemi tarayıcı oturum çerezini ayarlar. `GET /api/v1/organizations` ile şirket UUID'sini alın. Yük isteklerinde bunu `X-Organization-Id` başlığında gönderin.
- [Açık demo](http://localhost:3000/app) taşıyıcı veya gönderici seçimiyle başlar. Yalnızca web sunucusu için `pnpm dev:web` kullanın.

Docker motoru kullanılamıyorsa mevcut yerel PostgreSQL'de `freightos` ve ayrı bir `freightos_test` veritabanını oluşturun, her biri için ayrı kullanıcı kullanın ve URL'leri eşleyin. İlk migration için PostgreSQL yeterlidir. Compose geliştirme verisi `freight-data` biriminde kalır. `docker compose -f infrastructure/compose.yaml stop` birimi korur.

## Kontroller

| Komut | Kapsam |
|---|---|
| `pnpm lint` | API ve web ESLint |
| `pnpm build` | Paylaşılan sözleşmeler, Prisma Client, API ve Next.js |
| `pnpm typecheck` | Strict TypeScript. Temiz kurulumda önce `pnpm build` kullanın |
| `pnpm test` | Derlenen API birim testleri |
| `pnpm test:e2e` | Derlenen açık demo, yerel port 3101 |
| `pnpm db:test:up` | Ayrı test veritabanı, yerel port 5434 |
| `pnpm test:integration` | Test migration ve seed, sonra Supertest ve gerçek PostgreSQL |
| `pnpm test:migration` | Ayrı test şemasında Sprint 03 → 07 yükseltme zinciri ve boş şemaya kurulum |
| `pnpm db:cleanup` | Süresi dolmuş oturum, hesap bağlantısı ve davetlerin saklama eşiğine göre temizlenmesi |
| `pnpm test:e2e:backend` | Test migration ve seed, sonra gerçek API ve Chromium. Web portu 3102 ve API portu 3001 boş olmalı |

Playwright için bir kez `pnpm exec playwright install chromium` çalıştırın. Arka arkaya çalışan veritabanı testleri aynı test hesabını yeniden seed eder. Test komutlarını birbiriyle eşzamanlı çalıştırmayın. `$env:REQUIRE_POSTGIS='true'` ile entegrasyon testinde eklenti kontrolünü zorunlu kılabilirsiniz.

Geliştirme API’si 3001 portunu kullanıyorsa backend tarayıcı testine ayrı port verin. Örneğin web derlemesini `FREIGHTOS_API_URL=http://127.0.0.1:3115` ile oluşturup `pnpm test:e2e:backend` komutunu `FREIGHTOS_E2E_API_PORT=3115` ile çalıştırın.

## Dizinler

- `apps/web` · Tanıtım, açık demo, özel geliştirme çalışma alanı ve tipli API istemcisi
- `apps/api` · NestJS, Prisma şeması ve migration'lar, seed ve API testleri
- `packages/contracts` · Zod API sözleşmeleri ve TypeScript tipleri
- `packages/design-tokens` · Ortak CSS token'ları
- `infrastructure` · PostgreSQL/PostGIS Compose tanımı
- `tests` · Açık demo ve backend bağlantılı Playwright akışları
- `docs` · Mimari, kapsam, kararlar, lisanslar ve sprint raporları

## Hesap, yerel posta ve yedek

[Kayıt](http://localhost:3000/register) ve [giriş](http://localhost:3000/login) aynı özel API'yi kullanır. Yerel posta kutusundaki son JSON dosyasının `text` alanındaki bağlantıyı açın. Doğrulanmış hesap şirket kurabilir veya kendi adresine gönderilmiş daveti kabul edebilir. Şirket üyeleri [özel çalışma alanında](http://localhost:3000/private-workspace) organizasyonlarını seçebilir.

Posta kutusu geliştirme ve test içindir. Dosyaları kullanıcıya özel yerel dizinde tutun. Üretim modu yerel posta kutusunu reddeder. Üretim posta sağlayıcısı ve uygulama gizlilik metni henüz yapılandırılmadı.

Bu Windows makinesindeki taşınabilir PostgreSQL kurulumu `%LOCALAPPDATA%\FreightOS\PostgreSQL17` altındadır. Geliştirme ve test ayrı ad ve rollerle aynı loopback kümesini kullanır. Çalışan veri `data`, bağımsız soğuk yedekler `backups` içindedir. Başka makinede PostgreSQL 17 Windows ikililerini bu kökün `native` altına yerleştirin. Geçerli kümeyi temiz durdurup `data` dizinine kopyalayın veya yeni küme için `initdb` ile SCRAM doğrulaması kullanın. Geliştirme ve test veritabanlarını ayrı giriş rolleriyle oluşturun.

```powershell
pwsh -File infrastructure/postgres-local.ps1 -Action status
pwsh -File infrastructure/postgres-local.ps1 -Action start
pnpm db:migrate
pnpm build
pnpm db:seed
pwsh -File infrastructure/postgres-local.ps1 -Action backup
pwsh -File infrastructure/postgres-local.ps1 -Action restore-test -BackupName <yedek-dizin-adı>
pwsh -File infrastructure/postgres-local.ps1 -Action stop
```

`backup` işlemi çalışan kümeyi geçici olarak durdurur, yeni dizine kopyalar ve tekrar başlatır. `restore-test`, yedeği ayrı dizinde 55433 portunda açar. Bağlantı URI'sinin yalnızca portunu değiştirerek SQL ile doğrulayın. Doğrulama örneğini ilgili `restore-check` dizinini hedefleyerek `pg_ctl -D <geri-yüklenen-dizin> -m fast -w stop` ile durdurun. Asıl veriye geri yükleme, planlı kesintide önce çalışan kümenin yeniden yedeklenmesini ve doğru hedefin doğrulanmasını gerektirir.

Compose PostgreSQL için `docker compose -f infrastructure/compose.yaml exec -T database pg_dump -U freightos -d freightos` çıktısını depo dışındaki bir SQL dosyasına yönlendirin. Geri yükleme doğrulamasını ayrı bir veritabanında `psql -X -v ON_ERROR_STOP=1` ile yapın.

Güncel web tasarımı ve doğrulama sonuçları [Sprint 04.5 raporunda](docs/SPRINT_04_5_REPORT.md). Hesap ve şirket backend kapsamı [Sprint 04 raporunda](docs/SPRINT_04_REPORT.md).

## Sprint 05 çalışma alanı

Şirketi seçtikten sonra Filo ve Sürücüler ekranlarından kayıt oluşturun. Yük kayıtlarındaki mevcut bir yükü Seferler ekranında seçin. Şirket saat diliminde yükleme ve teslimatı girin, araç ve sürücüyü atayın ve sunucu kontrollerini inceleyin. Sefer detayında yükleme, taşıma, teslim ve tamamlama durumlarını ilerletin. Planlama ve Genel bakış seçili şirketin PostgreSQL kayıtlarını gösterir.

`pnpm test:migration` sıfırdan kurulumu ve Sprint 03 → 04 → 05 veri korumasını ayrı yerel test veritabanındaki izole şemalarda doğrular. `pnpm test:e2e:backend` araç ve sürücü oluşturma, sefer planlama, operasyon durumu, şirket değişimi ve mobil klavye akışını doğrular. `SPRINT05_SCREENSHOTS=true` ile tarayıcı testi kurgusal görsel kanıtları kaydeder.

[Sprint 05 raporu](docs/SPRINT_05_REPORT.md) · [İlerleme kaydı](docs/SPRINT_05_PROGRESS.md)

## Sprint 06 · CPIE ve finans

Özel çalışma alanında Finans’ı açın veya bir yükün veya seferin Finans analizi eylemini kullanın. Şirket, araç, sürücü ve tüketim profilleri geçerlilik tarihiyle kaydedilir. Teklif hesaplayıcıda yüklü ve boş mesafeyi, süreyi ve gider girdilerini girin. Kayıtlı politika ve tüketim verisi hesaplanır. Eksik veriler bilinen alt toplamla birlikte görünür.

Tamamlanmış seferler için Gelirler ve Giderler sekmelerinden kayıt girin. Her gelir için şirket içinde benzersiz bir referans kullanın. Sefer kârlılığında bir kayıtlı tahmin seçip gerçekleşen kayıtları mutabakata alın. Kur dönüşümü, işlem tarihine ait izlenebilir kur gerektirir.

`pnpm test:migration` finans yükseltmesini ve boş şemada kurulumu doğrular. `pnpm test:e2e:backend` özel finans ve sefer akışlarını çalıştırır. `SPRINT06_SCREENSHOTS=true` ile finans testinin kurgusal ekran görüntüleri alınır.

[Sprint 06 raporu](docs/SPRINT_06_REPORT.md) · [İlerleme kaydı](docs/SPRINT_06_PROGRESS.md)

## Sprint 06.5 · Araç kataloğu

Migrasyon ve derlemeden sonra `pnpm catalog:seed` kaynaklı başlangıç kataloğunu oluşturur. `pnpm catalog:report` gerçek PostgreSQL sayımlarını verir. Filo formunda katalog varyantı isteğe bağlıdır. CPIE seçilen profili, uyum ve maliyet kapsamını gösterir.

[Sprint 06.5 raporu](docs/SPRINT_06_5_REPORT.md) · [Kaynak ve aktarım rehberi](docs/VEHICLE_CATALOG_SOURCES.md)

## Windows partner preview

Use the extracted installer ZIP for partners. [Turkish guide](docs/KEREM_KURULUM.txt) · [Release procedure](docs/PREVIEW_RELEASE.md). In a development checkout START and STOP use the current worktree.
