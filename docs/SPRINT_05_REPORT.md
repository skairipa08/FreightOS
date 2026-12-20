# Sprint 05 · Filo, sürücü ve sefer yönetimi

9 Aralık 2026 · `sprint/05-fleet-driver-trip`

## Başlangıç ve GitHub

Çalışma ağacı temizdi. Sprint 04.5 uygulama commit’leri `27dc76f`, `b6d61eb`, `a6bc491` ve `128d9f6` ile rapor ucu `ac89a2d` doğrulandı. Sprint 05 dalı `ac89a2d` üzerinden açıldı. Kararlı `main` başlangıçta `065dfd6` üzerindeydi.

GitHub CLI, `origin` ile aynı sahibi ve adresi doğruladı. `skairipa08/FreightOS` açık görünüyor. Sprint 04.5 ve 05 yerel, gönderim ve uzak CI bekliyor. Sprint 04 PR #1 açık ve taslak. Depo özel olduğunda Sprint 04.5 PR hedefi `sprint/04-account-organization`, Sprint 05 PR hedefi `sprint/04.5-visual-experience` olmalı. Birleşme durumu değişirse hedef tekrar doğrulanmalı.
Uzak `main` `065dfd6`, Sprint 04 dalı `8c4da7e` üzerinde. Sprint 04 PR #1 için mevcut iki Quality işi başarılı. Sprint 04.5 ve 05 dalları uzakta görünmüyor. [Depo](https://github.com/skairipa08/FreightOS) · [Sprint 04 PR #1](https://github.com/skairipa08/FreightOS/pull/1) · [Quality](https://github.com/skairipa08/FreightOS/actions/runs/48136406972) · [Quality](https://github.com/skairipa08/FreightOS/actions/runs/48136420537)


| Aşama | Yerel commit |
|---|---|
| A · Filo ve kilometre | `abb61be` |
| B · Sürücü | `24f17ff` |
| C · Sefer ve atama | `df59e76` |
| D · Durum, takvim ve genel bakış | `e5c67be` |
| E · Doğrulama ve rapor | Bu raporu içeren sprint ucu |

## Modeller ve migration

| Model | İşlev |
|---|---|
| `Vehicle` | Şirket içi araç, ISO plaka ülkesi, normalize plaka, tip, ekipman, kapasite, kilometre ve arşiv |
| `VehicleOdometerRecord` | Önceki ve yeni kilometre, varsa düzeltme gerekçesi, aktör ve zaman |
| `Driver` | Hesaptan bağımsız sürücü, iş iletişimi, ehliyet sınıfı ve geçerlilik günü, müsaitlik ve arşiv |
| `Trip` | Bir yük, motorlu araç, isteğe bağlı treyler, sürücü, zaman aralığı, yük anlık görüntüsü ve operasyon notu |
| `TripStatusEvent` | Aktör, önceki ve sonraki sefer durumu, zaman ve açıklama |

Ayrı bir yerel PostgreSQL örneğinde yeni oluşturulan `freightos_test` veritabanının `public` şemasına altı migration sırasıyla uygulandı. Boş operasyon tabloları doğrulandı. Otomatik migration testi aynı zinciri izole bir şemada tekrar çalıştırdı. Sprint 03 → 04 ve 04 → 05 yükseltmelerinde kullanıcı, organizasyon, üyelik ve yük kayıtları karşılaştırılarak korundu. Test, aynı yük için tek açık sefer ve fiili atamaların benzersiz indekslerini de doğruladı.

## API ve yetkiler

| Yöntem ve yol, `/api/v1` altında | İşlem |
|---|---|
| `GET, POST /vehicles` · `GET, PATCH /vehicles/:id` | Filo listesi, ölçümler, oluşturma, detay, düzenleme, durum ve arşiv |
| `GET, POST /vehicles/:id/odometer` · `POST /vehicles/:id/odometer/correction` | Sayfalı kilometre geçmişi, artış ve gerekçeli düzeltme |
| `GET, POST /drivers` · `GET, PATCH /drivers/:id` | Sürücü listesi, oluşturma, detay, müsaitlik ve arşiv |
| `GET, POST /trips` · `GET, PATCH /trips/:id` | Sefer listesi, oluşturma, detay ve taslak/plan düzenleme |
| `POST /trips/check` · `POST /trips/:id/check` | Kaydetme öncesi kapasite, ekipman, müsaitlik ve çakışma kontrolü |
| `PATCH /trips/:id/status` | Sürümlü durum geçişi |
| `GET /trips/context` · `GET /trips/overview` | Şirket saat dilimi ve gerçek operasyon özeti |

Araç ve sürücü listeleri planlanan zaman penceresi için filtrelenebilir. Sefer listesi tarih aralığı, araç, sürücü, durum, arama ve sıralamayı destekler. Sözleşmeler OpenAPI ve web yanıt doğrulamasında ortaktır.

| Rol | Filo ve sürücü yönetimi | Sefer oluşturma, düzenleme ve geçiş | Şirket kapsamlı okuma |
|---|---|---|---|
| Owner, Admin | Var | Var | Var |
| Dispatcher | Okuma | Var | Var |
| Viewer | Okuma | Okuma | Var |

Sunucu oturum ve üyeliği denetler. Yazma işlemlerinde rol transaction içinde tekrar doğrulanır. İlişkili kayıtlar şirket anahtarıyla aranır ve PostgreSQL yabancı anahtarları bu sınırı korur. Tarayıcı önbelleği kullanıcı ve şirket kimliklerini içerir. Açık demo kendi veri deposunu kullanır.

## Atama ve durum makinesi

Müsaitlik, bakım/izin, arşiv, kapasite, kayıtlı ehliyet bitişi ve ekipman sunucuda kontrol edilir. Bilinen yetersizlik reddedilir. Bilinmeyen kapasite, eksik ekipman veya ehliyet bitişi kullanıcıya uyarı olarak gösterilir. Araç listesinde boş kapasite çizgiyle gösterilir. Çekiciye treyler gerekir. Rijit kamyon veya hafif ticari araç tek başına atanır. Atama sözleşmesi yasal sürüş uygunluğuna dair bir doğrulama üretmez.

Planlanan aralık yarı açıktır. Arka arkaya planlar kabul edilir. Eşzamanlı çakışan işlemler Serializable kontrol ve PostgreSQL indeksleriyle sınırlandırılır. Bir önceki sefer fiilen devam ediyorsa yeni yükleme başlatılamaz. Arşiv ve müsaitlik değişiklikleri açık atamalarla karşılaştırılır. Yük düzenlemesi tamamlanmış operasyon bilgisini değiştirmez.

| Durum | Sonraki durumlar |
|---|---|
| Taslak | Planlandı, İptal edildi |
| Planlandı | Yükleme aşamasında, İptal edildi |
| Yükleme aşamasında | Taşımada, İptal edildi |
| Taşımada | Teslim edildi, İptal edildi |
| Teslim edildi | Tamamlandı |
| Tamamlandı, İptal edildi | Son durum |

İptalde gerekçe zorunludur. Fiili yükleme başlangıç, teslim gerçek teslim zamanı olarak kayıt altına alınır. İsteğe bağlı kilometre aynı işlemde araç geçmişine yazılır. Tamamlama ve iptal, araç ve sürücünün fiili müsaitliğinde sorgu anında görünür.

## Arayüz ve görsel kanıtlar

Industrial Intelligence kabuğu, açık/koyu tema, ortak dialog hareketi ve masaüstü tabloları korundu. Mobilde aynı operasyon alanları kartlaştırıldı. Planlama günlük ve haftalık çalışır, saatleri seçili şirketin zaman diliminde gösterir. Genel bakış aktif yük, araç, sürücü, planlanan ve devam eden sefer sayıları ile yaklaşan yüklemeleri ve son tamamlanan seferleri gerçek API’den alır. Arayüz ve operasyon hata kodları TR, EN ve DE sözlüklerini kullanır.

- [Filo özeti](screenshots/sprint-05/fleet-dashboard.png), [araç listesi](screenshots/sprint-05/vehicle-list.png), [araç detayı](screenshots/sprint-05/vehicle-detail.png), [yeni araç](screenshots/sprint-05/new-vehicle.png).
- [Sürücü listesi](screenshots/sprint-05/driver-list.png), [sürücü detayı ve atamaları](screenshots/sprint-05/driver-detail.png).
- [Sefer sihirbazı](screenshots/sprint-05/trip-wizard.png), [atama seçimi](screenshots/sprint-05/trip-assignments.png), [uyarı inceleme](screenshots/sprint-05/trip-review.png), [sefer detayı](screenshots/sprint-05/trip-detail.png), [tamamlanmış sefer](screenshots/sprint-05/trip-completed.png).
- [Haftalık planlama](screenshots/sprint-05/planning-week.png), [günlük planlama](screenshots/sprint-05/planning-day.png), [genel bakış](screenshots/sprint-05/operations-overview.png).
- [Mobil filo](screenshots/sprint-05/fleet-mobile.png), [mobil sefer listesi](screenshots/sprint-05/trips-mobile.png), [mobil sefer detayı](screenshots/sprint-05/trip-detail-mobile.png), [açık tema](screenshots/sprint-05/fleet-light.png), [koyu tema](screenshots/sprint-05/fleet-dark.png).

## Test sonuçları

| Kontrol | Sonuç |
|---|---|
| Build ve strict typecheck | Başarılı. Windows’ta son test dosyası düzenlemesi, Prisma istemcisi zaten üretildiği için doğrudan TypeScript derlemesiyle tekrar doğrulandı. |
| Lint | Başarılı. TanStack Table kullanan üç bileşende React Compiler memoization uyarısı var. |
| Birim testleri | 3/3 başarılı. |
| Ayrı PostgreSQL entegrasyonu | 22/22 başarılı. Roller, organizasyon sınırı, kilometre, kapasite, treyler, seri işlem, geçişler, özet sayımları ve API yeniden başlatması. |
| Temiz kurulum ve yükseltme | Altı migration temiz veritabanında başarılı. Sprint 03 → 04 → 05 veri koruması ve indeks kontrolü başarılı. |
| Açık demo ve görsel regresyon | 16/16 başarılı. |
| PostgreSQL bağlı tarayıcı akışları | 3/3 başarılı. Yükten tamamlanmış sefere, günlük ve haftalık takvim, TR/EN/DE filo başlıkları, şirket ve önbellek ayrımı, mobil klavye ve Axe. Geliştirme API’si açıkken test için ayrı loopback portu kullanıldı. |

Önceki 34 testin kapsamı korundu. Yeni testlerle toplam 44 yerel test geçti. Kurgusal sefer, tarayıcı ve şirket farklı saat dilimlerindeyken planlandı. Gerçek kayıt ve özet, seçilen şirket değiştiğinde yeniden doğrulandı.

## Güvenlik, lisans ve kapsam

Gitleaks yerel Git geçmişinde GitHub depo adresini genel anahtar kuralıyla eşleştirdi. Eşleşme tarihsel ilerleme belgesindeki depo adresiydi. Tam eşleşme kimliği dışarıda bırakılarak yeniden taranan geçmişte ikinci bulgu çıkmadı. `.env` Git tarafından yok sayılır. Mevcut kaynak belgeler uzak kararlı ağaçta da bulunur ve Sprint 05 bu belgeleri değiştirmez. Kamuya açık geçmişin üçüncü taraf kopyaları ve kaynakların yeniden dağıtım izinleri, depo özel olduğunda ayrı inceleme gerektirir. `pnpm audit --audit-level moderate` sistem güven deposu kullanılarak başarılı oldu ve bilinen güvenlik açığı bildirmedi. Yeni bağımlılık, dış hizmet, ücretli takvim eklentisi veya görsel lisansı eklenmedi.

[Özellik durumu](FEATURE_STATUS.md) envanter 34, 38, 42, 43 ve 44 ile kısmi 18, 50, 96 ve 97 ilerlemesini gösterir. Tarihli bakım blokları, vardiyalar, ek yük ve duraklar, takip, belge ve finans bu sprintin kalan ürün kapsamındadır.

## Sonraki sprint

Müşteri operasyonlarıyla farklı yük/ekipman türlerini ve adres-saat alanlarını doğrulayın. Vardiya, bakım blokları ve çok duraklı taşıma için veri ihtiyaçlarını netleştirin. Depo özel olduktan sonra gönderim ve PR zincirini doğrulayın.
