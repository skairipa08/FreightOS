# FreightOS — TR/EN Yerelleştirme Denetimi (Localization Audit)

**Tarih:** 20 Aralık 2026  
**Dal:** `integration/master-stabilization-v1`

## 1. Kalıcı Dil Politikası

- FreightOS'un birincil ve varsayılan dili **Türkçe (`tr-TR`)**'dir (`AGENTS.md` içinde kayıtlı).
- Gelecekteki yeni kullanıcı arayüzleri ve belgeler sahip açıkça istemedikçe yalnızca Türkçe geliştirilir.
- Mevcut İngilizce (`en`) ve Almanca (`de`) çeviri altyapısı korunur. Eksik çeviri anahtarları güvenli biçimde Türkçeye geri düşer.

## 2. Düzeltilen Somut Yerelleştirme Açıkları

| Alan / Dosya | Sorun | Uygulanan Düzeltme |
|---|---|---|
| `apps/web/src/app/layout.tsx` | Kök `<html lang="en">` ve İngilizce metadata | `<html lang="tr">` ve Türkçe varsayılan metadata |
| `apps/web/src/features/marketing/marketing-home.tsx` | `useAccountLocale('en')` ve `fallback="en"` | `useAccountLocale('tr')` ve `fallback="tr"` |
| `apps/web/src/features/marketing/interior-page.tsx` + `apps/web/src/app/[slug]/page.tsx` | **9 tanıtım sayfası** (`/platform`, `/solutions`, `/marketplace`, `/fleet-management`, `/route-intelligence`, `/financial-intelligence`, `/live-tracking`, `/about`, `/contact`) tamamen İngilizce sabit metin ve dil seçicisizdi | Tam TR (varsayılan) ve EN çevirisi, `<AccountLanguage fallback="tr" />` ve `<LanguageSelect fallback="tr" />` eklendi |
| `apps/web/src/features/demo-workspace/fleet-marketplace-presets.ts` + `apps/web/src/features/private-workspace/fleet.tsx` | `F1–F6` filo preset paneli yalnızca Türkçe sabit metindi | `summaryEn` eklendi; `FleetDemoPresetsPanel` `useOperationsCopy()` ile tam TR/EN uyumlu hale getirildi |

## 3. 39 Demo Profilinin TR/EN Durumu

| Grup | Adet | Dosya | TR | EN |
|---|---:|---|:---:|:---:|
| `P1–P8` CPIE | 8 | `cpie-presets-data.ts` | ✓ | ✓ |
| `R1–R5` Rotalama | 5 | `routing-presets.ts` | ✓ | ✓ |
| `M1–M6` Eşleştirme | 6 | `consolidation-presets.ts` | ✓ | ✓ |
| `C1–C6` Konsolidasyon | 6 | `consolidation-presets.ts` | ✓ | ✓ |
| `F1–F6` Filo | 6 | `fleet-marketplace-presets.ts` + `fleet.tsx` | ✓ | ✓ |
| `L1–L8` Pazaryeri | 8 | `fleet-marketplace-presets.ts` + `marketplace-editor.tsx` | ✓ | ✓ |

## 4. Kalan Sınırlamalar (Faz 12 Durumu)

- Mevcut `*-copy.ts` dosyaları (`accounts/i18n.tsx`, `home-copy.ts`, `catalog-copy.ts`, `documents-copy.ts`, `finance-copy.ts`, `marketplace-copy.ts`, `operations-copy.ts`, `routing-copy.ts`) ve düzeltilen 9 tanıtım sayfası ile 39 preset **TR/EN doğrulanmıştır**.
- Tüm 52 rotanın backend kaynaklı hata metinleri, e-posta şablonları ve PDF çıktıları dahil satır satır eksiksiz taraması henüz tamamlanmadığı için **Faz 12 dürüst olarak `PARTIAL`** durumunda tutulmaktadır.
