# FreightOS — Sanal Cihaz (OS Düzeyinde) Kabul Raporu

**Tarih:** 2026-12-27  
**Dal:** `freightos_mobile_responsiveness_audit` (taban: `1b64092`, PR/push/merge yok)  
**Ana makine:** Windows 10 Pro `10.0.19045` · AMD Ryzen 5 7640HS (6 çekirdek / 12 mantıksal) · `WHPX(10.0.19045)` kullanılabilir (`accel: 0`) · `15,2 GB RAM` (`~2,3–3,5 GB` boş; emülatörler tek tek çalıştırıldı) · `D:\Android\Sdk` (kurulum sonrası `D:` `35,6 GB`, `C:` `34,1 GB` boş)  
**Altyapı:** `android` CLI `1.1.17205650` · `emulator` `37.3.10` · `platform-tools` `37.0.3` · minimal Google Play görselleri (`android-35`, `android-36`, `android-36.1`)  
**Bağlantı modeli:** `adb reverse tcp:3000 tcp:3000` → gerçek Android Chrome `http://localhost:3000` üzerinden Next.js proxy (`/api/v1/*`) → `127.0.0.1:3001` NestJS API → `freightos_test:5434` (`HttpOnly; SameSite=Strict` çerezler korunur; LAN portu açılmaz)

---

## 1. Doğrulama Katmanlarının Ayrımı

| Katman | Yöntem | Durum |
|---|---|---|
| **Masaüstü tarayıcı emülasyonu** | Playwright (`1.65.2`) Chromium / WebKit `27.2` / Firefox `159.0` (`47/47` E2E, `278/278` 12-VP, `105/106` çapraz tarayıcı) | **PASS** (önceki `1b64092` doğrulaması) |
| **OS düzeyinde sanal cihaz simülasyonu** | Gerçek Android 15/16 AVD + **gerçek Google Chrome `124` / `133` / `134`** + Gboard IME + `wm user-rotation lock` + `font_scale 1.3` | **PASS** (**4 / 4 Android AVD**) |
| **Apple iOS / iPadOS Simulator / uzak cihaz** | Windows 10 üzerinde yetkili macOS / Xcode / uzak cihaz altyapısı yok; ücretli servis satın alınmadı. Mevcut WebKit `27.2` kanıtı korunuyor. | **BLOCKED** (altyapı yok) |
| **Fiziksel cihaz testi** | Gerçek iPhone Safari / Android Chrome cihazlarda saha testi (kamera, biyometrik, gerçek şebeke geçişi, donanım Safe Area) | **BLOCKED** (kurucu testi bekliyor) |
| **Üretim yayını** | `LIVE_DATA_PRODUCTION_GATE=false`; harici ticari sağlayıcılar kapalı | **NO-GO / BLOCKED** |

---

## 2. Android Sanal Cihaz Matrisi ve Sonuçlar

| AVD | Sınıf | OS / API | Chrome / WebView | Ekran / DPI | RAM (AVD / Bitiş Boş) | Chrome PSS | Açılış | Rotalar | FCP (ort / maks) | Sonuç |
|---|---|---|---|---|---|---|---|---|---|---|
| **`small_phone`** | Düşük / kısıtlı | Android 16 (API 36.1) | `134.0.6998.135` | `720×1280 @320` (`360 dp`) | `2468 / 871 MB`* (`nproc: 2`) | `79 MB` | `25,7s` | **`12/12`** | `1482 / 2096 ms` | **PASS** |
| **`medium_phone`** | Orta segment | Android 16 (API 36) | `133.0.6943.137` | `1080×2400 @420` (`412 dp`) | `2473 / 888 MB` | `81 MB` | `25,8s` | **`12/12`** | `795 / 1848 ms` | **PASS** |
| **`flagship_phone`** | Amiral gemisi | Android 15 (API 35) | `124.0.6367.219` | `1440×3120 @560` (`412 dp`) | `3920 / 1842 MB` | `105 MB` | `48,7s` | **`12/12`** | `1558 / 2478 ms` | **PASS** |
| **`medium_tablet`** | Tablet (`Pixel Tablet`) | Android 15 (API 35) | `124.0.6367.219` | `2560×1600 @320` (`1280 dp`) | `3920 / 1723 MB` | `96 MB` | `23,4s` | **`12/12`** | `1135 / 2170 ms` | **PASS** |
| **`api37_latest`** | En yeni kararlı SDK (`android-37.2`) | Android 17 (API 37) | **`149.0.7827.5`** | `1080×2400 @420` (`411 dp`) | `3912 / 1977 MB` | `138 MB` | `122,2s` | **`55/55`** | DOM `0` hata | **PASS** |

*\*`small_phone` RAM mutabakatı: `config.ini` `hw.ramSize=1536` ve açık `-memory 1536` parametresi verildi; ancak Android Emulator `37.3.10`, `API 36.1 Google Play` görselinde **`INFO | Increasing RAM size to 2560MB`** alt sınırı uyguladığından misafir `/proc/meminfo` `MemTotal: 2527520 kB (≈2468 MB)` raporlar. CPU çekirdek sayısı ADB ile **`nproc: 2`** (`/proc/cpuinfo`: 2) doğrulandı.*

*Chrome güncelleme durumu:* Emülatörlerde Google hesabı tanımlı olmadığından (`dumpsys account`: **`Accounts: 0`**) Play Store (`47.9.30-31`) üzerinden uygulama içi Chrome güncellemesi **BLOCKED** durumundadır. Resmi Google SDK kanalındaki en yeni kararlı `system-images/android-37.2/google_apis_playstore/x86_64` görseli kurulup **`Chrome 149.0.7827.5`** üzerinde **55/55 uygulama rotası** doğrulanmıştır (`api37_latest` koşusunda `chromeFre` `"Stay signed out"` / bildirim diyaloğu nedeniyle `virtualKeyboard` `WARN` döndü ve yatay ekran görüntüsü döndürme anında yakalandı; Gboard `mInputShown=true` önceki 4 AVD'nin tamamında **PASS** olarak kanıtlanmıştır).*

*Test edilen kapsam:* İlk 4 AVD'de 12 temsilî rota (`48/48`); **`api37_latest` (`Android 17 / Chrome 149`)** üzerinde **55/55 tüm uygulama rotaları** (`overflowX: 0`, `consoleErrors: 0`, `pageErrors: 0`, `failedHttp: 0`, `navOverlap: false`).

---

## 3. Gerçek Android Chrome İşlev ve OS Kontrolleri

| Kontrol | `small_phone` | `medium_phone` | `flagship_phone` | `medium_tablet` |
|---|---|---|---|---|
| **Gboard sanal klavye (`mInputShown=true` + girdi görünür)** | **PASS** | **PASS** | **PASS** | **PASS** |
| **Dokunmatik kaydırma (`adb input swipe`)** | `0 → 386` **PASS** | `0 → 587` **PASS** | `0 → 557` **PASS** | `0 → 493` **PASS** |
| **Dikey ↔ yatay geçiş** | `360×536` (`0 px`)* | **`915×308 ↔ 412×811`** (`rotated: true`, `0 px`) **PASS** | `412×769` (`0 px`)* | **`800×1116 ↔ 1280×636`** (`rotated: true`, `0 px`) **PASS** |
| **Yerel `<select>` dil seçici (`en → de → tr`)** | **PASS** | **PASS** | **PASS** | **PASS** |
| **Tarayıcı geçmişi (`history.back()` / bfcache)** | `/app/overview` **PASS** | `/app/overview` **PASS** | `/app/overview` **PASS** | `/app/overview` **PASS** |
| **CMR sekmesi & ePOD dosya girdisi** | `0 px` **PASS** | `0 px` **PASS** | `0 px` **PASS** | `0 px` **PASS** |
| **Gerçek oturum kalıcılığı (`login 200` → reload → `me 200`)** | **PASS** | **PASS** | **PASS** | **PASS** |
| **Sürücü portalı (`/driver/invalid-demo-token`)** | `0 px` **PASS** | `0 px` **PASS** | `0 px` **PASS** | `0 px` **PASS** |
| **Yavaş ağ (`Slow 3G`) / çevrimdışı / kurtarma (`/pricing`)** | `562 ms` **PASS** | `541 ms` **PASS** | `538 ms` **PASS** | `506 ms` **PASS** |
| **Büyük yazı erişilebilirliği (`font_scale 1.3`)** | `0 px` **PASS** | `0 px` **PASS** | `0 px` **PASS** | `0 px` **PASS** |

*\*İlk `small_phone` ve `flagship_phone` koşuları `settings put system user_rotation` kullandığı için `rotated: false` döndü (daha sonraki `small_phone` ekran görüntüsü `640×256` yatay düzeni görsel olarak doğrulamıştı); `wm user-rotation lock` geçişinden sonra `medium_phone` ve `medium_tablet` gerçek OS dönüşünü (`rotated: true`) doğruladı.*

---

## 4. Tespit Edilen Bulgular ve Uygulanan Düzeltme

| Öncelik | Dosya | Bulgu | Durum |
|---|---|---|---|
| **P1** | `apps/web/src/app/driver/driver-client.tsx`, `driver-portal.css` | Tek dosya girdisinde `accept="application/pdf,image/..."` ile `capture="environment"` birlikteydi; düzeltme sırasında `.dp-field input` özgüllüğü gizli dosya girdilerini `width: 100%` yaparak canlı `/driver/[token]`'de `+32 px` yatay taşma oluşturdu. | **Düzeltildi** — `Dosya / galeri seç` (`PDF + görsel`, `capture: null`, `48 px`) ve `Kamerayla çek` (`yalnızca görsel`, `capture="environment"`, `48 px`) ayrıldı; `.dp-field { position: relative; }` ve `.dp-field input.dp-hidden-file` ile `320/390/430 px` canlı sürücü linkinde **`ov: 0`** doğrulandı. |
| **P2** | `apps/web/src/features/private-workspace/documents-workspace.tsx`, `private-workspace.css` | `/app/documents` sekmeleri `role="tab"` yerine `<button aria-pressed>` kullanıyordu. | **Düzeltildi** — WAI-ARIA `role="tablist"`, `role="tab"`, `aria-selected`, `aria-controls`, `role="tabpanel"` ve `ArrowRight/ArrowLeft/Home/End` klavye gezintisi uygulandı (`design-lock` `documents` farkı `%0.03`, `api37_latest` `cmrAriaSelected: "true"`, `mobile-acceptance.spec.ts` `7/7` PASS). |
| **P2** | `apps/web/src/app/pricing/pricing.css` | `small_phone` (`360 px`) ve `medium_phone` (`412 px`) üzerinde `/pricing` sayısal girdisinde `< 16 px` yazı boyutu (`smallFontInputs: 1`). | **Düzeltildi** — `@media (max-width: 768px)` kapsamında `font-size: 16px` uygulandı; masaüstü etkilenmedi. |
| **Bilgi** | `medium_tablet` (`1280 dp`) | `smallInputs: 74` — masaüstü kırılımında (`> 768 px`) beklenen tasarım token boyutudur; Android Chrome bu genişlikte odak yakınlaştırması yapmaz. | Beklenen davranış. |

---

## 5. Tekrarlanabilir Altyapı ve Kanıtlar

- Betik: [scripts/android-virtual-device-qa.mjs](../../scripts/android-virtual-device-qa.mjs) (`ANDROID_SDK_ROOT` ve `AVD_NAME` ortam değişkenleriyle tekrarlanabilir; gizli bilgi veya makine yolu içermez).
- JSON raporları: `docs/audits/android-vd-qa-{small_phone,medium_phone,flagship_phone,medium_tablet}.json`.
- Ekran görüntüleri (oturum scratch dizininde, depoyu şişirmemek için commit edilmedi):
  - `small_phone`: `01__app_overview_portrait.png`, `02_login_keyboard.png`, `03_overview_landscape.png`, `01__app_documents_portrait.png`, `04_overview_large_text_130.png`
  - `medium_phone`: `02_login_keyboard.png`, `03_overview_landscape.png` (`915×308` dar raylı yatay görünüm)
  - `flagship_phone`: `01__app_overview_portrait.png`
  - `medium_tablet`: `01__app_overview_portrait.png` (`1280×636`), `03_overview_landscape.png` (`800×1116` dikey tablet görünümü)

---

## 6. Kalan Sınırlamalar

- **Apple iOS / iPadOS Simulator / uzak gerçek cihaz:** Windows 10 üzerinde yetkili macOS ortamı bulunmadığından **BLOCKED**.
- **Gerçek fiziksel cihazlar:** Kamera fotoğraf çekip yükleme, donanım Safe Area, biyometrik/bildirim ve gerçek LTE/5G geçişleri kurucu cihaz testi bekliyor (**BLOCKED**).
- **Kısıtlı bellek notu:** `15,2 GB` ana makine RAM'inde `4` AVD eşzamanlı değil yalnızca **tek tek** çalıştırılabilir; `medium_phone` ilk soğuk açılışta geçici `System UI isn't responding` ANR verdi (`aerr_wait` sonrası temiz geçti).
- **Üretim yayını:** `LIVE_DATA_PRODUCTION_GATE=false` (**NO-GO**).
