# Changelog

## [Final Mobile QA Remediation](audits/VIRTUAL-DEVICE-ACCEPTANCE-20261227.md) · 2026-12-27

Sürücü portalında kamera çekimi (`capture="environment"`, yalnızca görsel) ile dosya/PDF seçimi (`capture` yok, PDF + görsel) ayrıldı ve gizli dosya girdisinden kaynaklanan `+32 px` yatay taşma giderildi (`320/390/430 px` `0 px`). `/app/documents` sekmeleri WAI-ARIA `role="tablist"` / `role="tab"` / `aria-selected` / `role="tabpanel"` ve `ArrowLeft/ArrowRight/Home/End` klavye gezintisine taşındı. `api37_latest` (**Android 17 / Chrome `149.0.7827.5`**) ve `exhaustive-functional-qa.mjs` ile **55/55 tüm uygulama rotaları** (`1419` keşfedilen kontrol, `34/35` işlevsel test PASS, `0` FAIL) doğrulandı; `small_phone` RAM alt sınırı (`1536 → 2560 MB`, misafir `2468 MB`, `nproc: 2`) ve Play Store hesapsız Chrome güncelleme kısıtı belgelendi. `LIVE_DATA_PRODUCTION_GATE=false` · **NO-GO**.

## [Mobile Acceptance Final Closure](audits/MOBILE-ACCEPTANCE-20261227.md) · 2026-12-27

Mobil/tablet duyarlılık, `viewport-fit=cover` / Safe Area, `66 px` tablet rayı, kaydırılabilir opak kenar çubuğu, `320 px` erişilebilir `TR/EN/DE` dil seçici, `16 px` mobil girdiler, CMR/Uyuşmazlıklar taşma düzeltmesi, Türkçe `İ/I` uyumlu komut paleti boş durumu, `/pricing` `NaN` koruması, sürücü portalı form/dosya koruması ve `DataPortabilityService.processExportJob` single-flight + monoton `attempts` fencing-token + sürümlü arşiv + stale kurtarma düzeltmesi tamamlandı. Kalıcı `tests/e2e/mobile-acceptance.spec.ts`, `scripts/mobile-cross-browser.mjs` ve kontrol matrisi eklendi. `LIVE_DATA_PRODUCTION_GATE=false` · **NO-GO**.

## [Sprint 01–11 FINAL](audits/FINAL-INTEGRATION-20261221.md) · 2026-12-21

PR #44–#54 ile denetim (`MAIN-AUDIT`), CI kör noktası ve önbellek izolasyonu düzeltmesi (`01-FIX`), yerel Windows başlatıcı doğrulaması (`LOCAL-SYNC`), canlı veri kaynak matrisi (`LD-07A`), KGM kapalı yol/araç kısıt fail-closed (`LD-07B`), istasyon yakıt doğrulama ve ikmal sıralaması (`LD-07C`), park/sınır bekleme (`LD-07D`), Türkçe `<html lang="tr">` ve `format-tr.ts` (`UI-TR`), DST uyumlu idempotent düzenli yükler (`REC-01`), pilot-kapalı sürücü/araç pazaryeri (`DRV-01`) ve `RULE_BASED_LOCAL` Türkçe destek asistanı (`OPS-01`) eklendi. `LIVE_DATA_PRODUCTION_GATE=false` · **NO-GO**.

## [PR-04](pilot-readiness/PR-04.md) · 2026-12-20

Gelir ve gider defteri, fiş ve HGS referansları, fatura payları, sefer mutabakatı ve çoklu yük sonuçları genişletildi. Nakit hareketlerinin pilot kârına katılması ve eski onayın düzeltme sonrası geçerli görünmesi giderildi.

## [PR-02](pilot-readiness/PR-02.md) · 2026-12-19

Dört ek veritabanı geçişi, değiştirilemeyen politika kayıtları, izin yönetimi, Güven Merkezi, veri talebi takibi, iki aşamalı yönetici doğrulaması ve pazaryeri erişim kontrolleri eklendi.

## [PR-01](pilot-readiness/PR-01.md) · 2026-12-16

Integrated refused-delivery redirects and assigned drivers. Preserved billing limits and fixed staged membership reads.

## Sprint 11.5.3 · 2026-12-13

Fixed two Playwright regressions by opening Cost comparison and checking the visible heading and both leg labels. Windows start and stop now prefer the stabilization worktree with the original 11.5 branch as fallback. Archived the original status audit. No product, schema, dataset or dependency changes.

## 2026-12-08

- Initialized the web workspace and architecture documentation.
- Added marketing routes, responsive demo shell, operational overview, marketplace listing interactions and shipment status editing.
- Added local demo persistence, theme and partial language switching.

## Sprint 11.5.4

Added a Windows preview installer and launcher with per-profile data and rollback. Developer scripts now use their own checkout. [Release notes](SPRINT_11_5_4_REPORT.md)

## Sprint 12 local integration

Corrected Turkish axle tariff classes, filtered restricted crossings and added optional per-route measurements. CPIE proposal evidence now includes only unique trips with usable target observations and uses decimal arithmetic.

## Sprint 12 TomTom comparison

Added an isolated truck comparison with section-level warnings and fixed solo tractor selection.

## Sprint 12 paired truck legs

Development only. Explicitly selected empty and loaded legs require continuous truck mode and checked axle inputs. Matching is limited to compatible city-only listings for the same user and vehicle for up to 15 minutes. Toll cost remains unknown and excludes profitability ranking. Field calibration is pending.

## Monetization v1 · 2026-12-16

Versioned pricing, organization terms, metering, administration and reporting are implemented for review. Launch, live collection and regulated services remain disabled. [Sprint report](MONETIZATION_V1_REPORT.md) · [Strategy](business/MONETIZATION_STRATEGY_v1.0.md) · [Inventory](../kaynaklar/MONETIZATION_v1.md)
