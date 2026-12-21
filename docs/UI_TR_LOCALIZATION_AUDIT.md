# FreightOS · UI-TR — Türkçeleştirme ve Görsel Bütünlük Denetimi

**Tarih:** 2026-12-21  
**Taban:** `origin/main` `484ba73` (PR #43)  
**Dal:** `feat/ui-tr-localization`  
**Tasarım koruması:** Marka renkleri, `packages/design-tokens/tokens.css`, gezinme, duyarlı düzen, API enum değerleri ve `design-lock` referans ekran görüntüleri **değiştirilmemiştir**.

---

## 1. Birleştirilmemiş Dalların Seçici İncelemesi

| Dal | Uç SHA | Karar | Gerekçe |
|---|---|---|---|
| `origin/global_localization_turkish_policy` | `e64ff41` | **TOPTAN BİRLEŞTİRİLMEDİ** | `41` dosyada `2.976` satırlık kapsamlı yeniden yazım içerir (`workspace.tsx`, `dashboard.tsx`, `marketplace.tsx`, `private-workspace.tsx`, `layout.tsx`, `sprint-02.spec.ts`). LD-01–06 ve `design-lock` ile çakışma ve görsel regresyon riski yüksek olduğundan yalnızca Türkçe varsayılan `lang="tr"` yaklaşımı seçici olarak alındı. |
| `origin/integration/master-stabilization-v1` | `bf3a553` | **TOPTAN BİRLEŞTİRİLMEDİ** | `21` commit'lik eski bir konsolidasyon dalıdır (`5204048` Türkçe `<html lang="tr">`, `72ae4a2` 9 iç sayfa, F1–F6/M1–M6/C1–C6/R1–R5 presetleri). `origin/main` (`484ba73`) zaten PR-01–07, RC-01–04 ve LD-01–06 üzerine kurulduğu için yalnız uyumlu `lang="tr"` varsayılanı ve yardımcı biçimlendiriciler alındı. |

---

## 2. Bu Sprintte Uygulanan Seçici Değişiklikler

1. **`apps/web/src/app/layout.tsx`:** `<html lang="en">` → `<html lang="tr">` (mevcut `BRAND_CONFIG.name` ve `version` başlık kalıbı korundu; E2E testlerinin hiçbiri `lang="en"` sabitlemiyor, `workspace.spec.ts:272` zaten `lang="tr"` bekliyor).
2. **`apps/web/src/lib/format-tr.ts`:** Bilinmeyen tutar/tarih/mesafeyi asla sıfıra çevirmeyen (`'Bilinmiyor'`) `Intl.NumberFormat('tr-TR')` ve `Europe/Istanbul` tabanlı biçimlendiriciler (`formatCurrencyTr`, `formatTryCurrency`, `formatDateTr`, `formatDateTimeTr`, `formatDistanceKmTr`, `formatWeightKgTr`, `translateApiErrorTr`).
3. **`apps/web/src/lib/format-tr.unit.test.mjs`:** Para birimi, `Europe/Istanbul` gece yarısı geçişi, birim biçimlendirme ve API hata eşlemesi birim testi.

## 3. Bilinçli Olarak Ertelenenler
- `design-lock` kapsamındaki tanıtım ve çalışma alanı bileşenlerinin büyük çaplı metin değişimi (görsel regresyon referanslarını bozmadan ayrı onaylı PR ile yapılmalıdır).
- `origin/codex/kratos-lead-engine` (`431a13d`) kapsam dışı olarak korundu.
