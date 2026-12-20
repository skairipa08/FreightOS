# FreightOS · Sprint 04 sonuç raporu

8 Aralık 2026 · `sprint/04-account-organization`

## 1. Başlangıç durumu

Sprint 03 uygulama commit'i `d4a1074`, rapor commit'i `065dfd6`. Başlangıçta yalnızca üretilmiş `apps/web/next-env.d.ts` geliştirme tipi yolu değişmişti. Ürün envanteri, detaylı ürün ağacı, pazar araştırmaları, tasarım sistemi ve teknik belgeler incelendi. Başlangıç lint, tür denetimi, build, 3 birim, 8 entegrasyon, 12 demo ve 1 backend tarayıcı kontrolü geçti. Windows'ta açık eski API süreci Prisma DLL dosyasını tuttuğu için ilk derleme denemesi durdu. Yerel API durdurulunca yeniden çalışma başarılı oldu.

## 2. GitHub repository bağlantısı

[skairipa08/FreightOS](https://github.com/skairipa08/FreightOS). Açıklama “European road freight logistics operating system.”

## 3. Repository görünürlüğü

Depo GitHub API ve tarayıcıdan **Private** olarak doğrulandı. Geliştirici ve ekip erişimi ayrı bir yetkilendirme görevidir. Bu sprintte yeni GitHub işbirlikçisi eklenmedi. GitHub dal koruması isteği bu private plan için 403 döndürdü. Başarılı kontrol ve insan incelemesi PR sürecinin parçası olarak belgelendi. [GitHub dal koruması kapsamı](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches).

## 4. Git dalları ve commit bilgileri

| Dal | İçerik |
|---|---|
| `main` | Doğrulanmış Sprint 03 · `065dfd6` |
| `sprint/01-frontend-foundation` | `dbeff50` |
| `sprint/02-premium-design` | `d730f76` |
| `sprint/03-backend-foundation` | `065dfd6` |
| `sprint/04-account-organization` | Uygulama commit'i `b775649` ve sprint raporu |

İlk commit'ler ve sprint geçmişi korundu. Başlangıçtaki yerel `master` referansı ile `next-env.d.ts` çalışma ağacı değişikliği yerinde kaldı.

## 5. Pull Request

[Taslak PR #1](https://github.com/skairipa08/FreightOS/pull/1) `main` dalını hedefliyor. Test sonuçları ve bilinen riskler PR açıklamasına yazıldı. `main` Sprint 03 sürümünde tutuldu.

## 6. GitHub Actions

- [Sprint 03 temel çalışma](https://github.com/skairipa08/FreightOS/actions/runs/48133584060) başarılı. PostgreSQL üzerinde PostGIS 3.5.2 görüldü.
- Sprint 04 uygulama commit'i için [push çalışması](https://github.com/skairipa08/FreightOS/actions/runs/48135519783) ve [PR çalışması](https://github.com/skairipa08/FreightOS/actions/runs/48135640351) başarılı. PR günlüğünde PostGIS 3.5.2, eski veri yükseltmesi, 12 açık demo testi ve 2 backend tarayıcı testi doğrulandı. Sonraki belge güncellemelerinin kontrolleri [PR kontrol sayfasında](https://github.com/skairipa08/FreightOS/pull/1/checks).
- Workflow, geçici test parolalarıyla ayrı bir PostgreSQL servisi başlatır. İzinler `contents: read`. Lint, strict TypeScript, üretim derlemesi, birim, PostgreSQL entegrasyon, yükseltme, açık demo ve gerçek backend Chromium testleri kapsam içindedir. PostGIS etkin sürümünü ve SRID 4326 uzamsal işlevini entegrasyon testi kontrol eder.

## 7. Git geçmişi güvenlik denetimi

İlk gönderim öncesi yedi commit ve 425 benzersiz blob incelendi. Yasaklı dosya desenleri ve ek gizli bilgi desenleri kontrol edildi. Portable Gitleaks 8.30.1, doğrulanmış sağlama toplamıyla çalıştırıldı. Hem staged değişiklikleri hem tüm geçmişi taradı. Sır bulgusu çıkmadı. Git yazar e-postasının özgün metaveri olarak korunması ve private depoya gönderilmesi için ayrıca izin alındı. `.env`, yerel posta, yedekler, PostgreSQL veri dizini, bağımlılıklar, Next.js çıktıları ve `.agents/sources` kopyaları gönderime dahil edilmedi. Görsellerde yalnızca kurgusal uygulama kayıtları ve kırpılmış GitHub durum kanıtları bulunur.

## 8. PostgreSQL ve Docker

Windows'ta taşınabilir PostgreSQL 17.12, `%LOCALAPPDATA%\FreightOS\PostgreSQL17` kalıcı dizininden loopback 5433 portunda çalışıyor. Geliştirme ve test farklı veritabanı adları ve giriş rolleri kullanır. Önceki geçici kümenin dosyaları korundu. Docker Desktop günlüğü `docker-desktop` WSL dağıtımı kaydedilirken sanal makine oluşturma adımında `HCS/ERROR_NO_SYSTEM_RESOURCES` gösterdi. WSL, Virtual Machine Platform ve Hyper-V yüklüydü. Windows ayarı, yeniden başlatma veya sistem kurulumu yapılmadı. PostGIS için GitHub Actions PostgreSQL konteyneri kullanıldı.

## 9. Yedek ve geri yükleme

Sprint 04 migration'ından önce temiz duruşla soğuk yedek alındı. Ayrı dizinden ve 55433 portundan geri yüklenen küme, kalıcı kopyayla kullanıcı, şirket, üyelik, oturum, yük ve audit sayıları üzerinden karşılaştırıldı. Kullanıcı kimlikleri ve yük sürümlerinin özeti de eşleşti. Gerçek yerel geliştirme verisinde başlangıçta yük kaydı yoktu. Ayrı yükseltme testi kurgusal bir Sprint 03 yük satırının, tutarının ve sahipliğinin korunduğunu ayrıca doğruladı. Geri yükleme örneği test sonunda durduruldu.

## 10. Veri modelleri ve migration

`202612080002_account_organization`, mevcut User tablosuna ad, soyad, dil ve doğrulama zamanı, Organization tablosuna temel şirket bilgileri, tercihleri, faaliyet türleri, opsiyonel kayıt numarası ve ticari doğrulama zamanı ekler. `UserActionToken` ve `OrganizationInvitation` ilişkileri, indeksleri ve benzersizlik kısıtlarıyla eklendi. Sprint 03 durumu üzerinden yükseltme ve boş test ortamı için migration yolu vardır. `pnpm db:cleanup`, süresi geçen bağlantı ve oturumları uygulama audit kayıtlarını koruyarak temizler.

## 11. Kayıt

`/register` ad, soyad, normalleştirilmiş e-posta ve iki parola alanı alır. Yeni parolalar en az 15 karakter ve Argon2id ile saklanır. İstemci ve sunucu aynı Zod sözleşmesini kullanır. Mevcut e-posta ve uygun yeni kayıt aynı 202 yanıtını alır. Kayıt e-posta doğrulanana kadar şirket oluşturamaz veya davet kabul edemez.

## 12. E-posta doğrulama

32 rastgele baytın özeti saklanır. Bağlantı 24 saat geçerlidir ve tek kullanımlıktır. Yeniden gönderme için hesap başına minimum 60 saniye uygulanır. Doğrulama ve tüketim transaction içindedir. Posta JSON dosyaları depo dışındadır ve URL anahtarı fragment'ta taşınır. Üretim modu bu posta yöntemini reddeder.

## 13. Parola kurtarma ve hesap güvenliği

Parola kurtarma isteği kayıt varlığını yanıt gövdesinden açığa çıkarmaz. Sıfırlama bağlantısı 30 dakika geçerlidir. Başarılı sıfırlama mevcut oturumları iptal eder. Mevcut parolayla yeniden doğrulanan parola değiştirme ve diğer oturumları iptal etme işlemleri aktif oturumu korur. Oturumlar ekranda token olmadan listelenir.

## 14. Şirket yönetimi

Doğrulanmış kullanıcı profilini tamamlar, şirket bilgilerini ve tercihini kaydeder. Şirket ve ilk Owner üyeliği tek transaction içinde oluşturulur. Şirket seçicisi API'den kullanıcının kendi üyeliklerini alır. Yeni şirketlerin ticari doğrulama durumu beklemededir.

## 15. Davet ve üyelik

Davet şirket, normalleştirilmiş e-posta ve rol ile ilişkilidir. Bağlantı 72 saat geçerlidir. Yeniden gönderim eski anahtarı geçersiz kılar. Yetkili kullanıcı daveti iptal edebilir. Kabulde doğrulanmış e-posta eşleşmesi gerekir ve üyelik ile kabul tek transaction içinde tamamlanır. Aynı anda iki kabul isteğinde tek üyelik oluştu.

## 16. Rol ve izin matrisi

| İzin | Owner | Admin | Dispatcher | Viewer |
|---|:---:|:---:|:---:|:---:|
| Kendi şirketine ait kayıtları okuma | ✓ | ✓ | ✓ | ✓ |
| Yük oluşturma ve düzenleme | ✓ | ✓ | ✓ | — |
| Yük arşivleme | ✓ | ✓ | — | — |
| Şirket ayarları | ✓ | — | — | — |
| Ekip listeleme | ✓ | ✓ | — | — |
| Dispatcher/Viewer daveti ve üyelik yönetimi | ✓ | ✓ | — | — |
| Admin daveti ve üyelik yönetimi | ✓ | — | — | — |
| Owner devri veya Owner üyeliğini kaldırma | — | — | — | — |

## 17. Frontend ekranları

`/login`, `/register`, `/verify-email`, `/forgot-password`, `/reset-password`, `/onboarding` ve `/accept-invitation` aktif. Özel çalışma alanında kayıtlar, şirket seçimi, şirket ayarları, ekip, davet, rol ve hesap güvenliği ekranları var. Açık demo önceki yerel deposunu kullanır.

## 18. Çeviri kapsamı

TR, EN ve DE sözlüğü yeni hesap, profil, kurulum, şirket ayarı, ekip, izin, doğrulama ve yeni navigasyon metinlerini karşılar. Yeni API hataları istemcide duruma göre çevrilir. E-posta konuları ve metinleri üç dilde gelir. Tanıtımın, açık demonun ve önceki özel yük formunun bütün metinleri bu sprintte çevrilmedi.

## 19. Otomatik testler

| Kontrol | Yerel sonuç |
|---|---|
| lint, strict typecheck, build | Geçti. TanStack Table uyumluluk uyarısı sürüyor |
| `pnpm test` | 3/3 |
| `pnpm test:integration` | 13/13. İki üst test ve 11 alt senaryo |
| `pnpm test:migration` | Geçti. Eski kullanıcı, şirket, üyelik ve yük korundu |
| `pnpm test:e2e` | 12/12 |
| `pnpm test:e2e:backend` | 2/2. Mobil kayıt ve kurulum, davet, dil, şirket geçişi, cache izolasyonu, özel yük, axe ve çıkış |
| `pnpm audit --audit-level moderate` | Bilinen açık bildirilmedi |

## 20. Güvenlik kontrolleri

Tam origin eşleşmeli CSRF kontrolü, HttpOnly/SameSite çerez, kötüye kullanım hız sınırı, sunucu doğrulama, hash'li bağlantılar ve organizasyon üyeliği korunur. Ekip yazılarında üyelik ve yetki Serializable transaction içinde yeniden denetlenir. Son Owner ve diğer Owner üyelikleri ekip uç noktasından değiştirilemez. Parola özetleri ve token'lar API yanıtında veya logda görünmez. Audit kayıt, doğrulama, giriş, parola, oturum, şirket, davet, rol ve üyelik olaylarını içerir.

## 21. Tamamlanan kabul kriterleri

Private GitHub push, korunmuş Git geçmişi, taslak PR, kalıcı PostgreSQL, yedek ve ayrı geri yükleme testi, kayıt ve doğrulama, giriş ve çıkış, parola kurtarma, şirket kurma, Owner, davet ve rol denetimi, tenant ve demo ayrımı, migration, testler ve teknik belgeler tamamlandı.

## 22. Açık kalan kriterler ve kapsam

Yerel Windows Docker/PostGIS çalışma zamanı çalışmadı. GitHub private planı zorunlu dal korumasına izin vermedi. Üretim e-posta entegrasyonu, yasal/gizlilik metinleri ve üretim veri işletimi planlanıyor. Şube ve departman yetkileri ile Owner devri kapsam dışı.

## 23. Teknik borç ve envanter

Hız sınırlaması süreç içidir ve reverse proxy arkasında socket kaynağına göre çalışır. Mail transaction ile aynı atomik sınırda değildir. Üretimde kalıcı teslim kuyruğu, güvenli ingress, saklama işletimi ve denetim ekranı gerekir. Envanter 104 dar rol kapsamıyla test edildi. 105 şirket düzeyinde kısmi, 106 planlı, 114 sunucu audit düzeyinde kısmi. [Özellik durumu](FEATURE_STATUS.md).

## 24. Ekran görüntüleri

[Kayıt](screenshots/sprint-04/register.png), [giriş](screenshots/sprint-04/login.png), [doğrulama](screenshots/sprint-04/verify-email.png), [parola kurtarma](screenshots/sprint-04/forgot-password.png), [parola yenileme](screenshots/sprint-04/reset-password.png), [şirket kurulumu](screenshots/sprint-04/onboarding.png), [mobil kurulum](screenshots/sprint-04/onboarding-mobile.png), [çalışma alanı](screenshots/sprint-04/private-workspace.png), [şirket ayarları](screenshots/sprint-04/organization-settings.png), [şirket seçici](screenshots/sprint-04/organization-selector.png), [ekip](screenshots/sprint-04/team.png), [davet](screenshots/sprint-04/invitation.png), [davet kabulü](screenshots/sprint-04/accept-invitation.png), [roller](screenshots/sprint-04/roles.png), [hesap güvenliği](screenshots/sprint-04/account-security.png), [Türkçe görünüm](screenshots/sprint-04/turkish-workspace.png), [private depo](screenshots/sprint-04/github-repository.jpg) ve [Sprint 04 GitHub Actions](screenshots/sprint-04/github-actions.jpg).

## 25. Sonraki sprint

Kurumsal e-posta teslimi, izinli geliştirici erişimi, hesap kapatma ve denetim kaydı işletimi üzerine çalışın. Şube ve departman akışlarını müşteri ihtiyacı doğrulandıktan sonra modelleyin. Üretim yayını öncesinde gizlilik metni, saklama süresi ve geri yükleme sorumluluklarını netleştirin.

## 26. Yerel komutlar

`pnpm install --frozen-lockfile`, `pnpm db:migrate`, `pnpm build`, `pnpm db:seed`, `pnpm dev`. Kalıcı Windows kümesi ve yedek için `pwsh -File infrastructure/postgres-local.ps1 -Action status|start|stop|backup` veya `-Action restore-test -BackupName <ad>`. Testler `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:integration`, `pnpm test:migration`, `pnpm test:e2e` ve `pnpm test:e2e:backend`. [Kurulum ve yerel posta](../README.md).
