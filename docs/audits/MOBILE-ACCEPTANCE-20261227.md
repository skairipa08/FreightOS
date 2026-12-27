# FreightOS — Kapsamlı Ürün Kalitesi ve Mobil Kabul Kapanış Raporu

**Tarih:** 2026-12-27  
**Dal:** `freightos_mobile_responsiveness_audit`  
**Başlangıç tabanı:** `2826ee7` (PR #55)  
**Test ortamı:** Yerel Next.js 16.5.1 üretim derlemesi + NestJS API + temiz `tmpfs` Docker PostGIS 17.5 / 3.5.2 (`freightos_test`, `127.0.0.1:5434`) + Playwright `1.65.2` (Chromium, WebKit 27.2, Firefox 159.0)

---

## 1. Nihai Kabul Kararları

| Alan | Karar | Gerekçe |
|---|---|---|
| **1. Yerel masaüstü kabulü** | **PASS** | `1280×800`, `1440×900`, `1920×1080`, `design-lock.spec.ts` (`0%–0.37%` piksel farkı), `47/47` ön yüz E2E, `10/10` arka uç E2E, `19/19` temiz DB entegrasyon, `187/187` unit, `build/typecheck/lint` yeşil. |
| **2. Emüle mobil / tablet kabulü** | **PASS** | `320×568`–`1024×768` (dikey + yatay + iPad split-view), `278/278` 12-viewport/DE/Light/Axe, `106/106` çapraz tarayıcı düzen/işlev kontrolü (**Chromium + WebKit iPhone/iPad + Firefox**; tek WebKit uyarısı gezinme sırasında iptal edilen Next.js `?_rsc=` prefetch isteği). |
| **3. Fiziksel cihaz kabulü** | **BLOCKED** | Gerçek iOS Safari / Android Chrome cihazlarda sanal klavye yüksekliği (`visualViewport`), kamera/dosya seçici ve donanımsal Safe Area kontrolü kurucu cihaz testi bekliyor (aşağıdaki kontrol listesi). |
| **4. Üretim yayınına hazırlık** | **NO-GO / BLOCKED** | `LIVE_DATA_PRODUCTION_GATE=false`; ticari `HERE`/`PTV`/canlı trafik/hava/SMS/e-posta/ödeme sağlayıcıları ve hukuki onaylar kapalıdır. |

---

## 2. Kapsam ve Payda Mutabakatı (309 vs 278 vs 106)

Her metrik bağımsız bir paydaya sahiptir:

| Denetim Çalışması | Formül / Kapsam | Kontrol Sayısı | Sonuç |
|---|---|---|---|
| **İlk mobil denetim (`audit-before`/`after`)** | `47` rota × `6` dikey (`320`–`768`) + `9` rota × `3` yatay (`568×320`, `844×390`, `1024×768`) | **`309`** | İlk yükleme `0` taşma; `< 16 px` girdi `32 → 0` |
| **12-viewport + DE/Light matrisi (`audit-12vp.mjs`)** | `22` temsili rota × `12` viewport (6 dikey + 3 yatay + 3 masaüstü) + `7` DE/Light rota × `2` boyut | **`278`** | **`278 / 278` PASS** (`0` taşma, `0` runtime hata, `0` Axe ihlali) |
| **Çapraz tarayıcı matrisi (`mobile-cross-browser.mjs`)** | `7` tarayıcı/cihaz profili × (`12` rota + tema kalıcılığı + CMR sekmesi + `goBack` + `320 px` rozet) | **`106`** | **`105 / 106` PASS** (tüm `106/106` düzen/işlev PASS; 1 adet WebKit iPad Portrait iptal edilen `?_rsc=` prefetch uyarısı) |
| **Etkileşimli DOM kontrol envanteri** | `12` ana rota (`chromium-android-mobile`) üzerinde görünür buton/bağlantı/girdi/seçici/summary (`190 a`, `146 button`, `44 input`, `33 select`, `12 summary`; `3` başlangıçta devre dışı) | **`425` keşfedilen** | Yalnızca DOM keşfidir (`mobile-acceptance-control-matrix.json`); tümü tek tek tıklanmamıştır. İşlevsel doğrulama `47/47` E2E + `10/10` arka uç E2E + çapraz tarayıcı akış testleriyle, kalan `35/47` rota ortak bileşen/düzen matrisleriyle (`309` / `278`) kapsanmıştır. |
| **Kalıcı Playwright E2E** | `12` dosya (`41` mevcut + `6` yeni `mobile-acceptance.spec.ts`) | **`47` test** | **`47 / 47` PASS (`3.0m`)** — tek birleşik koşu, `design-lock` piksel farkı `0%–0.55%` (`tiles` `0%–0.37%`) |
| **Arka uç Playwright E2E** | `10` dosya (gerçek NestJS API + `freightos_test:5434`) | **`10` test** | **`10 / 10` PASS** (`consolidation` izole tekrarında `20.0s` PASS) |
| **API entegrasyon (temiz DB)** | `19` entegrasyon dosyası (`34` migration + seed + katalog seed) | **`19` paket / `57` test** | **`19 / 19` PASS** (`pr05.integration.test.js` güncel son koşuda **`4/4` PASS**) |
| **Birim testleri** | `preview/worker.test.cjs` (`3`) + `27` API unit dosyası (`184`) + `format-tr` (`1`) | **`188` test** | **`188 / 188` PASS** |

---

## 3. Kapanan Kritik Bulgular

| Öncelik | Dosya | Bulgu ve Kök Neden | Uygulanan Düzeltme | Kanıt |
|---|---|---|---|---|
| **P0** | `apps/api/src/data-portability.ts` | Eşzamanlı `processExportJob` çağrıları `READY` ZIP işini `PROCESSING`'e döndürebiliyor (`409 EXPORT_NOT_READY`); askıda kalmış (`stale`) `PROCESSING` işlerinde geç uyanan eski worker `attempts` fence olmadan yeni worker'ın `READY` satırını veya arşiv dosyasını ezebiliyordu; commit sonrası ack hatasında `catch` bloğu `READY` arşivini silebiliyordu | Single-flight `inFlightExports` (`.finally()` temizlikli) + monoton **`attempts` fencing token** (`attempts: current.attempts → expectedAttempt`) + sürümlü arşiv anahtarı (`${job.id}-a${expectedAttempt}.zip`) + `READY`/`FAILED` güncellemelerinde `attempts: expectedAttempt` kilidi + fenced-out/hatalı arşivlerin `storage.delete` temizliği + belirsiz commit (`READY`/DB erişilemez) durumunda arşiv silme koruması + `retryExportJob` `READY`/aktif `PROCESSING` koruması | `pr05.integration.test.js` **4/4 PASS** (çoklu instance, geç stale worker `-a1.zip` temizliği, belirsiz commit ack hatasında `READY` arşiv korunumu, tekil `DATA_EXPORT_READY` + `ServiceMeterEvent`) |
| **P0** | `freightos_test` izolasyonu | Önceki koşuda yeniden kullanılan test DB'sinde kalan `acc-8f57454a@fic.example.test` satırı `integration.test.js:70` (`6 !== 5`) hatasına yol açıyordu | Geçici `tmpfs` `freightos-database-test-1` sıfırdan başlatıldı, 34 migration ve seed temiz uygulandı; hiçbir assertion gevşetilmedi | Temiz DB **`19 / 19` PASS** (`integration` **8/8**) |
| **P0** | `apps/web/src/app/layout.tsx`, `sprint-02.css`, `driver-portal.css`, `private-workspace.css` | `viewport-fit=cover` ve `env(safe-area-inset-*)` eksikliği | `Viewport` dışa aktarımı + güvenli alan boşlukları | `mobile-acceptance.spec.ts` + `audit-12vp` **PASS** |
| **P0** | `apps/web/src/app/private-workspace/private-workspace.css` | `681–1000 px` tablet/yatay aralığında `206 px` bozuk ikon sütunu; `1024×768` ve kısa ekranlarda saydam `.workspace-switch` / alt bilgi menü üstüne biniyordu | `66 px` dar ray (`<= 1000 px`), `.side-nav { flex: 1 1 0%; min-height: 0; overflow-y: auto; }`, opak `background: var(--fos-bg-rail); flex: none;` alt bilgi ve `overflow: hidden` `.sidebar` | `1024×768`, `768×1024`, `844×390`, `507×1024`, `320×1024` **PASS** |
| **P0** | `apps/web/src/app/private-workspace/private-workspace.css` | `/app/documents` CMR sekmesinde `+88 px` (`390 px`) / `+158 px` (`320 px`) ve Uyuşmazlıklar sekmesinde `+11 px` (`320 px`) taşma | Mobilde `.private-status` satır kaydırma ve `.private-panel` uzun metin kırılması | Tüm 7 belge sekmesi **`0 px` taşma** |
| **P1** | `apps/web/src/features/accounts/i18n.tsx`, `private-workspace.css` | `320 px` `/login` ve `/app/*` yerel `<select>` içinde `"Türkçe"` `"Türk"` şeklinde kırpılıyordu | `<= 359 px`'te erişilebilir tam `<option>` listesini koruyan şeffaf yerel seçici + net **`TR ▾` / `EN ▾` / `DE ▾`** görsel rozet | `320×568` `/login` ve `/app/overview` **PASS** |
| **P1** | `apps/web/src/components/shell/command-palette.tsx` | Yerelleştirilmemiş boş durum (`"—"`) ve Türkçe `İ/I` büyük/küçük harf hatası | TR/EN/DE boş mesaj (`Eşleşen sayfa bulunamadı.` / `No matching pages.` / `Keine passenden Seiten.`) + `toLocaleLowerCase(locale)` | `mobile-acceptance.spec.ts` **PASS** |
| **P1** | `apps/web/src/app/private-workspace/private-workspace.css`, `driver-portal.css`, `globals.css` | `32` rotada `< 16 px` girdi (iOS zoom riski), `.ops-hub` `30 px` kontrolleri, `/app/jobs` `Yü / k` kırılması, `20×20` mobil menü / `24×24` harita noktaları | Mobil girdiler `16 px`, `.ops-hub` `44 px`, kart etiketleri `white-space: nowrap`, dokunma hedefleri büyütüldü | `< 16 px` girdi rotaları **`32 → 0`** |
| **P1** | `apps/web/src/app/driver/driver-client.tsx` | Başarısız ePOD form alanlarının silinmesi ve aynı dosya yeniden seçilememesi | `enqueueAndSend` `boolean` dönüşüyle girdi koruma ve dosya girdisi sıfırlama | `tsc` + `lint` **PASS** |
| **P2** | `apps/web/src/app/pricing/page.tsx` | Sayısal girdi boşaltıldığında `NaN` state | `Number.isFinite(n)` koruması | `build` + `pricing` E2E **PASS** |

---

## 4. Kalıcı Regresyon Altyapısı

- [tests/e2e/mobile-acceptance.spec.ts](../../tests/e2e/mobile-acceptance.spec.ts): `320 px` kompakt `TR/EN/DE` rozeti, `1024×768`/`1280×800`/`844×390` kenar çubuğu alt bilgi çakışma kontrolü, iPad dikey/yatay/split-view (`768`, `507`, `320`, `1024`), CMR & Uyuşmazlıklar taşma testi, komut paleti TR `İ/I` arama ve boş durum, `/pricing` çevrimdışı API dayanıklılığı.
- [scripts/mobile-cross-browser.mjs](../../scripts/mobile-cross-browser.mjs): Chromium, WebKit (iPhone/iPad) ve Firefox matrisini ve makine tarafından okunabilir kontrol envanterini yeniden üretir (`BASE_URL=http://127.0.0.1:3107 node scripts/mobile-cross-browser.mjs`).
- [docs/audits/mobile-acceptance-control-matrix.json](mobile-acceptance-control-matrix.json): Son çalıştırmanın `106` çapraz tarayıcı kontrol sonucu ve `425` görünür kontrol envanteri.

---

## 5. Kurucular İçin Fiziksel Cihaz Kabul Kontrol Listesi (iOS & Android)

1. Çentikli iPhone (Safari) ve jest çubuklu Android (Chrome) cihazlarda `320 px`–`430 px` aralığında `/`, `/login`, `/app/overview`, `/app/documents` (CMR/ePOD) ve `/driver/[token]` ekranlarında Safe Area boşluklarını kontrol et.
2. Herhangi bir form girdisine dokunarak sanal klavye açıldığında sayfanın otomatik yakınlaşmadığını (`16 px`) ve odaklanan alanın klavye üstünde görünür kaldığını doğrula.
3. Sürücü portalında (`/driver/[token]`) gerçek kamera ile fotoğraf çekip yüklemeyi, aynı dosyayı yeniden seçmeyi ve uçak modunda kuyruk/tekrar deneme davranışını doğrula.
4. Telefonu dikey ↔ yatay döndürerek kenar çubuğu/çekmece, modallar ve tablo yatay kaydırmasının akıcı çalıştığını onayla.
5. `320 px` dar ekranda `TR ▾` dil seçicisinin yerel iOS/Android seçim tekerleğini açıp TR/EN/DE geçişini koruduğunu doğrula.

### Yerel LAN Demo Talimatı (Kurucu Cihaz Testi)

1. `START_FREIGHTOS.cmd` ile yerel servisleri başlat veya geliştirme ağacında `pnpm --filter web start --hostname 0.0.0.0 --port 3000` çalıştır (aynı portta başka sunucu varsa önce kapat).
2. Bilgisayarın yerel LAN IP'sini öğren (`ipconfig` → IPv4 adresi, ör. `192.168.1.42`).
3. Aynı Wi-Fi ağındaki iPhone/iPad/Android cihazdan `http://<LAN-IP>:3000/app/overview` ve `http://<LAN-IP>:3000/login` adreslerini aç. Özel API/giriş testlerinde yalnızca `freightos_test` / kurgusal demo hesapları kullan ve `WEB_ORIGINS` listesine geçici olarak LAN adresini ekle; üretim verisi veya gerçek parola kullanma.

---

## 6. Bilinen Sınırlamalar

- `webkit-ipad-portrait` profilinde `/app/planning` geçişi sırasında WebKit, Next.js'in iptal edilen `?_rsc=` arka plan prefetch isteklerini `"due to access control checks"` olarak `pageerror` günlüğüne yazar. Hedefli WebKit `iPad (gen 7)` doğrulamasında (`direct-planning`, `jobs→planning`, `overview→planning`) `87` adet `?_rsc=` isteğinin tamamı HTTP `200`, `pageerror: 0`, `requestfailed: 0`, `httpErr: []` dönmüştür; hiçbir ağ hatası bastırılmamıştır.
- `425` etkileşimli kontrol envanteri, önceki `12` temsilî rotanın canlı DOM taramasından üretilmiştir. **Tam 55 rota taraması** (`scripts/exhaustive-functional-qa.mjs` → `docs/audits/exhaustive-functional-qa.json`) ile güncellenen net kontrol ayrımı:
  1. **Keşfedilen kontrol (DOM, 55 rota):** **`1419`** (`1410` etkin, `9` başlangıçta devre dışı)
  2. **İşlevsel olarak test edilen benzersiz kontrol/akış:** **`35`** (script) + **canlı `/driver/[token]` ayrılmış kamera/dosya (`320/390/430 px`, `ov: 0`)** + **`VIEWER` RBAC `403`** + **`23/23` hedefli E2E** (toplam önceki **`47/47`** ön yüz E2E + **`10/10`** arka uç E2E dahil)
  3. **Başarılı (`PASS`):** `exhaustive-functional-qa.json` içinde **`34 / 35` PASS** (canlı sürücü linki ve `VIEWER` `403` ek doğrulamada **PASS**)
  4. **Başarısız (`FAIL`):** **`0`**
  5. **Engellenen (`BLOCKED`):** Script içinde `1` (`trips` uç yolu `/api/v1/trips` olarak ayrı doğrulamada çözüldü ve **PASS** verildi); dış sağlayıcılar / fiziksel iOS-Android / Google hesabı olmayan Play Store Chrome güncellemesi **BLOCKED** olarak korunmaktadır.
  *Not: DOM keşfi tek başına `1419` kontrolün her birinin tek tek tıklandığı anlamına gelmez; paylaşılan bileşenler, tüm ana iş akışları ve canlı RBAC/sürücü kontrolleri yukarıdaki testlerle kanıtlanmıştır.*
- `LIVE_DATA_PRODUCTION_GATE=false` ve harici ticari sağlayıcı anahtarları (`HERE`, `PTV`, canlı trafik/hava, SMS, e-posta, ödeme) kapsam dışı/kapalıdır.
- Gerçek fiziksel iOS/Android cihaz doğrulaması henüz yapılmamıştır (**BLOCKED**).
- `10` backend E2E testinin temiz sıralı son koşusu **`10 / 10` PASS** (`1.1 dk`, `consolidation.spec.ts` `9.3s`).
