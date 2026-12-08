# FreightOS

FreightOS, Avrupa karayolu taşımacılığı için geliştirilen web uygulamasının geçici adıdır. Açık demo örnek kayıtları tarayıcıda tutar. Özel geliştirme çalışma alanı, oturum açan kullanıcıların kendi şirketlerine ait yük kayıtlarını PostgreSQL'de yönetmesini sağlar.

## Windows'ta başlatma

Node.js 24 ve pnpm 9.1.0 kullanın. Compose seçeneği için Docker Desktop'ın Linux motoru çalışıyor olmalıdır.

```powershell
cd D:\FreightOS
Copy-Item .env.example .env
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
| `FREIGHTOS_API_URL` | Next.js derlemesinin yönleneceği API origin'i. Varsayılan `http://127.0.0.1:3001`. Değiştirirken web sürecine ortam değişkeni olarak verin ve tekrar derleyin |

Kurumsal sertifika kullanan ağlarda gerekli olduğunda `$env:NODE_OPTIONS='--use-system-ca'` ayarını kullanın.

```powershell
pnpm db:up
pnpm db:migrate
pnpm build
pnpm db:seed
pnpm dev
```

- [Özel çalışma alanı](http://localhost:3000/private-workspace) için `owner@north.example.test` ve `DEV_SEED_PASSWORD` ile giriş yapın. Karşı şirket hesabı `owner@south.example.test`. Kuzey şirketinde `admin@north.example.test`, `dispatch@north.example.test` ve `viewer@north.example.test` de bulunur. Seed yeniden çalıştığında bu fixture hesaplarının parolaları güncellenir ve mevcut oturumları iptal edilir.
- [Swagger](http://127.0.0.1:3001/docs) içindeki `POST /api/v1/auth/login` işlemi tarayıcı oturum çerezini ayarlar. `GET /api/v1/organizations` ile şirket UUID'sini alın. Yük isteklerinde bunu `X-Organization-Id` başlığında gönderin.
- [Açık demo](http://localhost:3000/app/overview) bağımsız çalışır. Yalnızca web sunucusu için `pnpm dev:web` kullanın.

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
| `pnpm test:e2e:backend` | Test migration ve seed, sonra gerçek API ve Chromium. Web portu 3102 ve API portu 3001 boş olmalı |

Playwright için bir kez `pnpm exec playwright install chromium` çalıştırın. Arka arkaya çalışan veritabanı testleri aynı test hesabını yeniden seed eder. Test komutlarını birbiriyle eşzamanlı çalıştırmayın. `$env:REQUIRE_POSTGIS='true'` ile entegrasyon testinde eklenti kontrolünü zorunlu kılabilirsiniz.

## Dizinler

- `apps/web` · Tanıtım, açık demo, özel geliştirme çalışma alanı ve tipli API istemcisi
- `apps/api` · NestJS, Prisma şeması ve migration'lar, seed ve API testleri
- `packages/contracts` · Zod API sözleşmeleri ve TypeScript tipleri
- `packages/design-tokens` · Ortak CSS token'ları
- `infrastructure` · PostgreSQL/PostGIS Compose tanımı
- `tests` · Açık demo ve backend bağlantılı Playwright akışları
- `docs` · Mimari, kapsam, kararlar, lisanslar ve sprint raporları

Güncel kapsam ve yerel doğrulama için [Sprint 03 raporu](docs/SPRINT_03_REPORT.md).
