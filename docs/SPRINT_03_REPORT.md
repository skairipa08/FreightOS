# FreightOS · Sprint 03 sonuç raporu

8 Aralık 2026 · `sprint/03-backend-foundation`

## 1. Başlangıç durumu

Sprint 02 uygulama commit'i `123bcc9`, en güncel belge commit'i `d730f76`. Yeni dal `d730f76` üzerinden açıldı. Başlangıçta yalnızca Next.js'in ürettiği `apps/web/next-env.d.ts` dosyasındaki geliştirme tip yolu çalışma ağacında değişmişti. Başlangıç lint, tür denetimi ve üretim derlemesi geçti. Mevcut Playwright paketi 12/12 geçti. Lint, TanStack Table için bir React Compiler uyarısı verdi.

`AGENTS.md`, `DESIGN.md`, README, önceki sprint ve proje belgeleri, ürün envanteri, ürün ağacı ve pazar araştırmaları incelendi. Özel yük kaydı, ürün ağacındaki 1 ve 2 numaralı envanter maddelerinin dar şirket içi kullanımına karşılık gelir.

## 2. Backend mimarisi

NestJS modüler monolitinde Config, Database, Health, Auth, Users, Organizations, Memberships, Authorization, FreightListings ve AuditLogs bulunur. Controller HTTP, Zod istek doğrulaması, servis iş akışı, repository de veri erişimi sorumluluğunu üstlenir. Pino, HTTP yöntemi, sonuç kodu ve üretilen istek UUID'sini yazar. API sağlığı ve PostgreSQL hazırlığı ayrı uç noktalardır.

## 3. Repository dizin yapısı

| Konum | İçerik |
|---|---|
| `apps/web` | Next.js, açık demo, özel çalışma alanı ve tipli API istemcisi |
| `apps/api` | NestJS, Prisma, migration, seed, birim ve HTTP entegrasyon testleri |
| `packages/contracts` | Zod istek/yanıt ve TypeScript sözleşmeleri |
| `packages/design-tokens` | Ortak görsel token'lar |
| `infrastructure` | Ayrı geliştirme ve test PostgreSQL servisleri |
| `tests` | Mevcut demo regresyonu ve gerçek backend tarayıcı akışı |
| `docs` | Teknik belgeler ve yerel ekran görüntüleri |

## 4. Yeni paketler ve sürümleri

NestJS 11.2.12, NestJS Swagger 11.4.8, Swagger UI 5.34.1, Prisma/Client 6.19.3, Argon2 0.45.2, Express 5.3.0, Helmet 8.3.1, express-rate-limit 8.7.5, Pino 10.4.0, Supertest 7.3.2, TanStack React Query 5.108.7, ISO ülke ve para birimi veri paketleri 2.1.1 ve 2.2.0. Node.js 24.23.0, pnpm 9.1.0, Next.js 16.5.1 ve TypeScript 5.9.3 ile yerelde doğrulandı. Ayrıntılı lisans listesi [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) içinde.

## 5. Veritabanı şeması

| Tablo | Veri ve kısıtlar |
|---|---|
| User | UUID, benzersiz e-posta, Argon2id özeti, devre dışı kalma zamanı |
| Organization | UUID ve şirket adı |
| OrganizationMembership | Kullanıcı ve şirket yabancı anahtarlarından oluşan birleşik PK, dört değerli rol enum'u |
| Session | UUID, kullanıcı FK, benzersiz token özeti, son kullanma ve iptal zamanları |
| FreightListing | UUID, şirket FK, şehirler, ISO ülkeler, yükleme günü, kg, opsiyonel km, `decimal(11,2)`, ISO para birimi, sürüm, durum ve arşiv zamanı |
| AuditLog | UUID, isteğe bağlı aktör/şirket FK'leri, eylem türü, istek ve kayıt UUID'si, oluşturma zamanı |

Uygulama kayıtlarında oluşturma/güncelleme alanları bulunur. Audit eklemeli olay kaydıdır ve oluşturma zamanı taşır. Sorgular için üyelik, oturum süresi ve şirket/durum/sıralama indeksleri oluşturuldu. Zaman anları `timestamptz` ile UTC temsiline dönüştürülür. Yükleme günü takvim tarihi olarak saklanır.

## 6. Migration sonuçları

`202612080001_foundation` geliştirme `freightos` ve ayrı `freightos_test` üzerinde uygulandı. Git'e alınan LF biçimindeki migration ayrıca boş bir test şemasında doğrulandı. İlk migration PK, FK, benzersizlik, indeks ve doğrulama kısıtlarını içerir. Beş kurgusal hesap, iki kurgusal şirket ve üyelikleri seed ile oluşturuldu. Seed tekrarı fixture parolalarını yeniler ve önceki oturumları iptal eder. Parola ortamdan alınır.

## 7. ER diyagramı

```mermaid
erDiagram
  USER ||--o{ ORGANIZATION_MEMBERSHIP : "üye olur"
  ORGANIZATION ||--o{ ORGANIZATION_MEMBERSHIP : "üyelik içerir"
  USER ||--o{ SESSION : "oturum açar"
  ORGANIZATION ||--o{ FREIGHT_LISTING : "sahiptir"
  USER o|--o{ AUDIT_LOG : "aktör olabilir"
  ORGANIZATION o|--o{ AUDIT_LOG : "işlem kapsamı olabilir"
```

Audit içindeki kayıt UUID'si işlem türüne göre yorumlanan referanstır.

## 8. REST uç noktaları ve OpenAPI

API taban yolu `/api/v1`.

| Yöntem ve yol | İşlem |
|---|---|
| `GET /health`, `GET /ready` | Canlılık ve PostgreSQL bağlantısı |
| `POST /auth/login`, `POST /auth/logout`, `GET /auth/me` | Oturum açma, iptal, profil |
| `GET /organizations`, `GET /organizations/:id` | Doğrulanmış üyeliklere göre şirket sorguları |
| `GET /freight-listings`, `POST /freight-listings` | Aynı şirkette arama/listeleme ve yeni kayıt |
| `GET /freight-listings/:id`, `PATCH /freight-listings/:id` | Aynı şirkette kayıt okuma, sürümlü düzenleme ve arşiv |

Sayfa boyutu en fazla 50. Sıralama ve filtre alanları sözleşmede tanımlı. Hata yanıtında durum kodu, sabit hata kodu, mesaj, istek kimliği ve gerekirse alan adları bulunur. Geliştirme Swagger UI `/docs`, JSON sözleşmesi `/docs-json` adresindedir. Swagger'ın Execute düğmesiyle giriş ve ardından tarayıcı oturum çereziyle korumalı profil çağrısı yerelde 200 döndürdü. Girdi ve çıktı şemaları ortak Zod sözleşmelerinden türetilir.

## 9. Kimlik doğrulama

Parola Argon2id ile doğrulanır. Girişte 32 rastgele baytlık opaque anahtar üretilir ve PostgreSQL'e SHA-256 özeti yazılır. Sekiz saatlik oturum HttpOnly, SameSite=Strict ve üretimde Secure çerezle taşınır. Korunan istekte sona erme, iptal ve hesabın etkinliği denetlenir. Başarılı giriş yanıtı kullanıcı kimliği, e-posta ve son kullanma zamanı içerir.

## 10. Rol ve izin matrisi

| Rol | Kendi şirketini ve yüklerini oku | Oluştur ve aktif yükü düzenle | Arşivle |
|---|:---:|:---:|:---:|
| Organization Owner | ✓ | ✓ | ✓ |
| Admin | ✓ | ✓ | ✓ |
| Dispatcher | ✓ | ✓ | — |
| Viewer | ✓ | — | — |

Driver, Finance ve üyelik yönetimi planlanıyor.

## 11. Organizasyon izolasyonu

`X-Organization-Id` istenen kapsamı bildirir. Server guard bu UUID'yi oturuma bağlı kullanıcıyla üyelik tablosunda doğrular. Yük sorgularında hem şirket hem üyelik koşulu bulunur. Yazma yetkisi Serializable transaction içinde tekrar kontrol edilir. Şirket dışı UUID ile okuma, güncelleme ve arşiv istekleri 404 döndürdü. Kalıcı DELETE uç noktası yok. Test, doğrudan DELETE denemesi sonrası kaydın korunduğunu da doğruladı.

## 12. Frontend API bağlantısı

`/private-workspace` aynı origin proxy üzerinden gerçek API'ye bağlanır. TanStack Query oturum, şirket ve yük verisini yönetir. Oturum yok, süresi dolmuş, yetki reddi, bağlantı hatası, yükleniyor ve boş liste durumları kullanıcıya gösterilir. `/app/marketplace` açık demosu kendi tarayıcı deposunu kullanır. E2E testi, aktif oturum varken açık demo rotasının API isteği yapmadığını doğruladı.

## 13. Gerçek veritabanı test sonuçları

Docker Desktop CLI kuruluydu, Linux motoru başlatılamadı. Sistem servisi kurmadan, geçici dizinde PostgreSQL 17.12 Windows ikilileri başlatıldı. PostgreSQL yalnızca loopback'te, SCRAM kimlik doğrulamasıyla çalıştı. Geliştirme ve test veritabanları ayrıydı. Testin `SELECT version()` sorgusu gerçek PostgreSQL'i doğruladı. Veri ve etkin oturum yeni NestJS uygulaması örneği başlatıldıktan sonra tekrar okundu. Compose tanımı yerelde `config --quiet` ile doğrulandı.

## 14. Otomatik test sonuçları

| Kontrol | Sonuç |
|---|---|
| `pnpm lint` | Geçti. Mevcut tek TanStack Table uyumluluk uyarısı |
| `pnpm typecheck` | Geçti |
| `pnpm build` | Geçti. API ve 27 Next.js sayfa çıktısı |
| `pnpm test` | 3/3 birim testi geçti |
| `pnpm test:integration` | 7 alt senaryo ve kapsayıcı test geçti. 8/8 |
| `pnpm test:e2e` | Sprint 01–02 regresyonları 12/12 geçti |
| `pnpm test:e2e:backend` | 1/1 uçtan uca test geçti. Oluşturma, düzenleme, yenileme, tenant sınırı, çıkış, ana içerikte axe WCAG A/AA |
| `pnpm dev` | Temiz kopyada web ve API birlikte başladı. Özel sayfa 200, aynı origin üzerinden veritabanı hazırlığı `ready` |
| `pnpm audit --audit-level moderate` | Bilinen açık bildirilmedi |

Entegrasyon paketinde sağlık, gerçek bağlantı, migration/seed, yanlış parola, geçersiz/süresi dolmuş/iptal edilmiş oturum, CSRF, boyut limiti, rol izinleri, doğrulama, sürüm çakışması, filtre ve sayfalama, şirketler arası sınır, audit ve süreç yeniden başlatma doğrulandı. Görsel kanıtlar [masaüstü](screenshots/sprint-03/private-freight.png), [mobil](screenshots/sprint-03/private-freight-mobile.png) ve [Swagger](screenshots/sprint-03/swagger.png).

## 15. Güvenlik kontrolleri

API sunucusu doğrulanmış ayarlarla başlar. Varsayılan yerel bağlama, CORS origin listesi, değişikliklerde tam Origin eşleşmesi, güvenlik başlıkları, 16 KiB JSON limiti, genel ve oturum açma hız sınırı uygulanır. Prisma sorguları parametreli çalışır. Standart hata yanıtları altyapı ayrıntılarını açmaz. Audit başarılı/başarısız giriş, engellenen erişim ve kayıt değişikliklerini saklar. Parola, token veya istek gövdesi Pino ve audit'e yazılmaz. Geliştirme ve test gizli değerleri Git dışındaki `.env` dosyasındadır.

## 16. Lisans denetimi

Bağımlılık metadatası ve kilit dosyası incelendi. Prisma yapılandırma paketinin bağlı olduğu Effect ve deepmerge-ts uyarıları sürüme özel pnpm override ile giderildi. Tarama yeniden çalıştırıldı. [Effect güvenlik bildirimi](https://github.com/advisories/GHSA-7589-6fvf-x4pw) ve [deepmerge-ts güvenlik bildirimi](https://github.com/advisories/GHSA-ggr8-5vv4-36mx).

## 17. Next.js Issue araştırması

Mevcut Next.js geliştirme günlüğü React hidrasyon farkında sunucu HTML'sinde bulunmayan `bis_skin_checked`, `bis_register` ve `__processed_…` özniteliklerini gösterdi. Bulgular tarayıcı uzantılarının hidrasyondan önce DOM'u değiştirmesiyle uyumlu. Eklentisiz Chromium'da ana sayfa, özet ve pazaryeri rotalarında kırmızı Issue, konsol hatası veya başarısız istek görülmedi. Özel çalışma alanı oturumsuz açıldığında kimlik sorgusu beklenen 401'i döndürdü. Next.js'in bağımsız smooth-scroll uyarısı kök HTML özniteliğiyle düzeltildi. TanStack Table 8'in `useReactTable` API'si için ESLint uyarısı sürüyor. React Compiler bu bileşende otomatik memoizasyonu atlıyor. Mevcut tablo regresyonları geçti.

## 18. Tamamlanan kabul kriterleri

Çalışan NestJS, gerçek PostgreSQL bağlantısı, migration ve seed, kullanıcı/organizasyon/üyelik, oturum ve rol denetimi, tenant izolasyonu, kalıcı özel yük akışı, ayrı açık demo, OpenAPI, yerel testler, build, lint, tür denetimi, Next.js araştırması ve teknik belgeler tamamlandı.

## 19. Tamamlanamayan doğrulamalar

Docker Linux motoru çalışmadığından Compose üzerindeki PostGIS çalışma zamanı yerelde doğrulanamadı. Windows PostGIS arşiv sunucusuna yapılan deneme zaman aşımına uğradı. Entegrasyon testi Compose ortamında `REQUIRE_POSTGIS=true` ile eklentiyi zorunlu doğrulayacak şekilde hazır. Uzak GitHub Actions çalıştırılmadı. Eklentili kullanıcı tarayıcısındaki tam uzantı profili yeniden test edilmedi.

## 20. Bilinen teknik borçlar

Hız sınırı süreç içindedir ve proxy arkasında doğrudan socket IP'sini kullanır. Üretim ingress topolojisi ve kalıcı hız sınırı bu sprintte kapsam dışı. Oturum temizleme, audit/iş kayıtları için saklama ve yedek geri yükleme işletimi, rol yaşam döngüsü ve PostgreSQL RLS değerlendirmesi üretim öncesi işlerdir. TanStack Table derleyici uyarısı Sprint 02'den kalmıştır.

## 21. Git dalı ve commit bilgileri

Dal `sprint/03-backend-foundation`. Taban `d730f76`. Uygulama ve test commit'i `d4a1074`. Belgeler ve ekran görüntüleri sonraki yerel commit'te yer alır. Başlangıçtaki üretilmiş `next-env.d.ts` değişikliği çalışma ağacında korundu. Uzak gönderim yapılmadı.

## 22. Başlatma komutları

Kök `.env` ayarlandıktan sonra `pnpm install --frozen-lockfile`, `pnpm db:up`, `pnpm db:migrate`, `pnpm build`, `pnpm db:seed` ve `pnpm dev` çalıştırılır. Mevcut yerel PostgreSQL kullanılıyorsa Compose adımı atlanır. Ayrı test ortamı `pnpm db:test:up`, `pnpm test:integration` ve `pnpm test:e2e:backend` ile çalışır. Ortam tablosu ve yerel URL'ler [README.md](../README.md) içinde.

## 23. Sonraki sprint

Şirket kurulumu ve kullanıcı kayıt akışlarıyla başlayın. E-posta doğrulama, parola kurtarma ve rol değişikliklerinin audit kapsamını netleştirin. PostGIS'i gerçek Compose ortamında çalıştırıp mekânsal veri sözleşmesi, GiST indeksleri ve yakınlık sorgularını doğrulayın. Harita işini veri kaynağı lisansı ve kamyon rotası gereksinimleriyle ayrı yürütün. [Mimari genişleme](ARCHITECTURE.md).
