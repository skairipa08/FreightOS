# Sprint 04.5 · Görsel deneyim

- 9 Aralık 2026
- Sprint dalı `sprint/04.5-visual-experience`
- Başlangıç commit’i `8c4da7e`. PR taslaktı ve iki Quality kontrolü başarılıydı. [Sprint 04 PR #1](https://github.com/skairipa08/FreightOS/pull/1)

## Önce ve sonra

| Yüzey | Sprint 04 | Sprint 04.5 |
|---|---|---|
| Ana sayfa | Bölünmüş başlık ve şematik koridor | Özgün otoyol ve terminal WebP görselleri, coğrafi ağ, ürün ekranı seçici ve web ürünü için erişim çağrısı |
| FreightOS Access | Tek sütunlu temel formlar ve metinli parola düğmesi | Ortak iki sütunlu kabuk, mobil tek sütun, görünür etiketler, parola göz düğmesi ve parola kuralı |
| Şirket kurulumu | Profil ve tek şirket formu | Profil, şirket bilgileri, faaliyetler, bölgesel tercihler ve hazırlanma ilerlemesi |
| Özel çalışma alanı | Ayrı görsel kabuk ve liste görünümü | Demo ile ortak kabuk, gerçek API’den aktif/arşivlenmiş sayılar ve son yükler, şirket ve rol bilgisi |
| Özel yükler | Kart benzeri satırlar ve satır içi form | TanStack tablosu, sunucu filtreleri ve sıralama, mobil kartlar, düzenleme paneli ve arşiv onayı |
| Yönetim | Temel form ve liste bileşenleri | Ortak kabukta şirket ve hesap ayarları, avatar ve rol içeren üye tablosu, davet ve kaldırma dialog’ları |

## Tasarım skill’leri ve uygulanan kararlar

| Skill | Kodda görülen karar |
|---|---|
| frontend-design | Sol tarafta başlık ve sağ tarafta kamyon silueti bulunan otoyol kompozisyonu. Karbon tonları ve Space Grotesk. |
| design-taste-frontend | Ana sayfada gerçek demo ekranları ve yerel örnek kayıt açıklaması. Planlanan modüller kendi durumunu gösterir. |
| impeccable | Tanıtımın fotoğraf ve tipografiye, operasyonun okunabilir satırlar ve göreve odaklanması. Masaüstü ve mobil tarayıcı denetimi. |
| interface-design | Şirket ve rol bilgisi çalışma alanının üst seviyesinde. Başlık, menü ve tablo sunumu ayrı bileşenler. |
| animate | Ürün önizleme ilerlemesi kaydırmaya, seçili arka plan önizleme seçimine bağlandı. |
| fixing-motion-performance | Kaydırma efektinde transform ve opaklık kullanıldı. WebGL çizimi görünüm alanı dışında durur ve bileşen kapanırken kaynaklar serbest bırakılır. |
| ui-ux-pro-max | Parola kontrolünde 44 px hedef, görünür etiket ve hataya yakın geri bildirim. Mobilde tablo yerine yük kartı. |
| vercel-react-best-practices | WebGL kullanıcı seçimiyle, GSAP görünürlükten sonra yüklenir. Statik harita ve ilk ürün içeriği ilk çizimde kullanılabilir. |
| web-design-guidelines | Klavye odağı, erişilebilir kontrol adları, semantik tablo başlıkları, form etiketleri ve azaltılmış hareket kontrol edildi. |

Tasarım referansları, kısa ürün anlatımı ve gerçek ekranla açıklama biçimi için incelendi. FreightOS renkleri ve etkileşimleri projeye özgü tutuldu. [Linear](https://linear.app/) · [Stripe](https://stripe.com/) · [Vercel](https://vercel.com/) · [Samsara](https://www.samsara.com/) · [Flexport](https://www.flexport.com/) · [Codrops](https://tympanus.net/codrops/) · [Mobbin](https://mobbin.com/) · [21st.dev](https://21st.dev/).

## Görselleştirme ve animasyon

- Natural Earth 1:110m yerel harita ve dokuz WGS84 şehir noktası. Seçili şehir, komşu örnek bağlantılar ve yakınlaştırma klavyeyle kullanılabilir.
- Three.js, örnek koridor yayları üzerinde animasyonlu WebGL 2 işaretleri çizer. Mobilde ve azaltılmış hareket tercihinde coğrafi 2B görünüm kullanılır. WebGL başlatma hatası aynı görünüme döner. Çizgiler taşıma ilişkisi örneğidir. Canlı GPS ve kamyon navigasyonu kapsam dışıdır.
- GSAP 3.15.1 ve ScrollTrigger kaydırmaya bağlı ilerleme çizgisini, başlığın ve ürün görselinin küçük konum geçişlerini yönetir. Kullanıcı animasyonlu haritayı açınca GSAP seçili koridorların çizim geçişini çalıştırır. Mevcut Motion, MIT lisanslı Motion Primitives Animated Background uyarlamasını ve dialog geçişlerini çalıştırır.
- Görsel kaynakları, boyutlar ve lisanslar [manifestte](VISUAL_ASSETS.md) ve [bağımlılık kayıtlarında](THIRD_PARTY_LICENSES.md).

## Güvenlik ve veri sınırı

Demo tarayıcı verilerini kullanır. Özel alan aynı origin üzerinden mevcut API’ye bağlanır. Özel sorgu anahtarlarında kullanıcı ve şirket yer alır. Yük yazımı tipli sözleşme, sürüm denetimi ve mevcut API rol kontrolünden geçer. PostgreSQL migration ve audit işlemleri mevcut backend kapsamındadır. E-posta bağlantı kodu istemci belleğine alındıktan sonra adres çubuğundaki fragment kaldırılır. Ekran görüntüleri yalnızca kurgusal test hesaplarını ve şirketlerini kullanır. `pnpm audit --audit-level moderate` bilinen açık bildirmedi.

## Görsel kanıtlar

- [Ana sayfa ilk ekran](screenshots/sprint-04.5/home-hero.png), [tam sayfa](screenshots/sprint-04.5/home-full.png), [mobil](screenshots/sprint-04.5/home-mobile.png), [coğrafi ağ](screenshots/sprint-04.5/network.png), [WebM](screenshots/sprint-04.5/home-story.webm).
- [Giriş](screenshots/sprint-04.5/login.png), [kayıt](screenshots/sprint-04.5/register.png), [e-posta doğrulama](screenshots/sprint-04.5/verify-email.png), [şirket kurulumu](screenshots/sprint-04.5/onboarding.png), [mobil kurulum](screenshots/sprint-04.5/onboarding-mobile.png).
- [Özel dashboard](screenshots/sprint-04.5/dashboard.png), [yük tablosu](screenshots/sprint-04.5/private-workspace.png), [mobil yük kartları](screenshots/sprint-04.5/private-freight-mobile.png), [ekip](screenshots/sprint-04.5/team.png), [şirket ayarları](screenshots/sprint-04.5/organization-settings.png), [hesap güvenliği](screenshots/sprint-04.5/account-security.png), [açık tema](screenshots/sprint-04.5/workspace-light.png), [koyu tema](screenshots/sprint-04.5/workspace-dark.png).

## Performans ve erişilebilirlik

Lighthouse 13.7.0, yerel Next.js üretim sunucusu ve varsayılan mobil profil. Başlangıç ve sprint ölçümleri tekil laboratuvar çalıştırmasıdır.

| Ölçüm | Sprint 04 | Sprint 04.5 | Hedef |
|---|---:|---:|---:|
| Performans | 100 | 100 | 90+ |
| Erişilebilirlik | 100 | 100 | 95+ |
| SEO | 100 | 100 | 95+ |
| LCP | 0,92 sn | 1,66 sn | ≤ 2,50 sn |
| CLS | 0,0172 | 0,0010 | ≤ 0,10 |

İlk ekrana tam boy fotoğraf eklendi ve ölçülen LCP 0,74 sn arttı. WebP varyantları ve ilk görselin istek önceliği kullanıldı. 360, 390, 430, 768, 1024, 1440 ve 1920 px genişliklerde Türkçe ve Almanca ana sayfa ve özel çalışma alanının taşması kontrol edildi. Axe kontrolleri test kapsamındaki sayfa durumlarına aittir.

## Test sonuçları

| Kontrol | Sonuç |
|---|---|
| `pnpm install --frozen-lockfile`, `pnpm build`, `pnpm typecheck` | İzole Windows çalışma ağacında başarılı. İlk derlemede geliştirme API’sinin tuttuğu Prisma DLL dosya kilidi bu şekilde aşıldı. |
| `pnpm lint` | Başarılı. React Compiler, iki TanStack Table çağrısında otomatik memoization uyarısı verdi. |
| `pnpm test` | 3/3 başarılı. |
| `pnpm test:integration` | Ayrı yerel PostgreSQL’de 13/13 başarılı. Yerel test veritabanında PostGIS eklentisi bulunmuyordu. |
| `pnpm test:migration` | Başarılı. Sprint 03 → 04 yükseltmesinde kullanıcı, şirket, üyelik ve yük kaydı korundu. |
| `pnpm test:e2e` | Chromium’da 16/16 başarılı. Açık demo akışları, klavye, temel sayfa Axe taramaları, dil, WebGL, alternatif harita ve reduced-motion. |
| `pnpm test:e2e:backend` | Chromium ve ayrı yerel PostgreSQL’de 2/2 başarılı. Hesap, doğrulama, parola kurtarma, şirket değişimi, davet, rol, yük düzenleme ve arşiv, demo veri sınırı ve açık tema Axe taraması. |
| `pnpm audit --audit-level moderate` | Bilinen açık bildirmedi. |

Impeccable’ın değişen arayüz dosyalarındaki mekanik taraması bulgu vermedi. İkinci görsel denetimde ana sayfa, harita, Access, onboarding, özel dashboard ve yönetim ekranlarının masaüstü ve mobil tarayıcı kanıtları karşılaştırıldı.

## GitHub

- Yerel uygulama commit’leri `27dc76f`, `b6d61eb`, `a6bc491` ve `128d9f6`.
- GitHub API, sprint başında özel görünen `skairipa08/FreightOS` deposunu gönderim öncesi kontrolde açık olarak bildirdi. Özel depo şartı nedeniyle push, taslak PR ve Sprint 04.5 GitHub Actions sonucu bekliyor.
- Sprint 04 [PR #1](https://github.com/skairipa08/FreightOS/pull/1) açık ve taslak olduğundan Sprint 04.5 PR hedefi `sprint/04-account-organization` olmalı.

## Sınırlar ve sonraki sprint

Bu sprint iç tanıtım sayfalarının ve eski açık demo içeriklerinin tam TR/EN/DE çevirisini kapsamıyor. Bölgesel alanlar tarayıcının doğal öneri arayüzünü kullanır. Mobil harita ve reduced-motion görünümü etkileşimli 2B haritadır. Sonraki sprintte kullanıcılarla özel yük ve ekip akışları doğrulanabilir. Üretim işletimi öncesinde posta sağlayıcısı ve şirket doğrulama süreci ayrıca ele alınır.
