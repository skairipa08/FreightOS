# FreightOS project status

## [FINAL MOBILE QA REMEDIATION](audits/VIRTUAL-DEVICE-ACCEPTANCE-20261227.md) · 2026-12-27

`freightos_mobile_responsiveness_audit` dalı (taban `2826ee7`, push/merge yapılmadı) üzerinde **5/5 Android sanal cihaz** (`small_phone`, `medium_phone`, `flagship_phone`, `medium_tablet` + **`api37_latest` Android 17 / Chrome `149.0.7827.5`**) doğrulaması tamamlandı: **`55/55` tüm uygulama rotaları** (`0 px` taşma, `0` konsol/sayfa/HTTP hatası), **`1419` keşfedilen kontrol** (`34/35` işlevsel test PASS, `0` FAIL), sürücü portalı ayrılmış kamera/dosya yükleme (`320/390/430 px`, `ov: 0`, `VIEWER` RBAC `403`), `/app/documents` WAI-ARIA `tablist`/`tab`/`tabpanel` klavye gezintisi ve `23/23` hedefli E2E (`design-lock` `0%–0.55%`) **PASS**. Fiziksel iOS/Android ve macOS/Xcode Simulator (**BLOCKED**) ile üretim kapısı (`LIVE_DATA_PRODUCTION_GATE=false`, **NO-GO**) ayrı tutulmaktadır.

## [PR-04](pilot-readiness/PR-04.md) · 2026-12-20

[Taslak #28](https://github.com/skairipa08/FreightOS/pull/28) PR-02 dalı üzerinde incelemede. PR-03 ile paylaşılan şemayı değiştirmedi. Saha doğrulaması ve canlı sağlayıcı izinleri bekleniyor.

## [PR-02](pilot-readiness/PR-02.md) · 2026-12-19

Güven Merkezi ve manuel doğrulama [#26](https://github.com/skairipa08/FreightOS/pull/26) ile PR-01 üzerinde incelemede. Hukuki onay, saklama politikası ve sağlayıcı hakları üretimi engelliyor.

## [PR-01](pilot-readiness/PR-01.md) · 2026-12-16

Pilot #25 includes #14 and corrected #15. The previous integration blockers are resolved. Review remains required.

## Sprint 11.5.3 · 2026-12-13

The web development baseline is [PR #13](https://github.com/skairipa08/FreightOS/pull/13) against Sprint 11.5.2. Main remains at Sprint 03. See the [gate report](SPRINT_11_5_3_REPORT.md), [progress](SPRINT_11_5_3_PROGRESS.md) and [feature evidence](FEATURE_STATUS.md).

- IMPLEMENTED — compact return-load comparisons, shared vehicle manifests, joint insertion screening and versioned changes to remaining stops.
- VERIFIED_LOCAL — Chromium fixtures and isolated PostgreSQL tests. The browser demo uses temporary data. Private workspace tests exercise the API.
- VERIFIED_CI — [Quality on fb99e25](https://github.com/skairipa08/FreightOS/actions/runs/49125724831) including PostGIS. Use the PR checks for the final revision.
- PARTIAL — vehicle coverage and operational validation. Production readiness and field validation remain unproven.
- BLOCKED_EXTERNAL_PROVIDER — live truck routes, restrictions, toll coverage and live environmental inputs.
- DEFERRED — large local benchmarks (DEFERRED_LOCAL_BENCHMARK).
- NOT_STARTED — Sprint 12. Explicit approval is required.

[Archived pre-Sprint 01 audit](PROJECT_STATUS_PRE_SPRINT_01.md)

## Sprint 11.5.4

Partner preview points to owner-approved f87048e. Windows changes are under review in PR #16. Main is unchanged. [Release notes](SPRINT_11_5_4_REPORT.md)

## Sprint 12 local integration

The local Marmara pilot is under review. Road restrictions and toll coverage remain partial. No production navigation or field calibration is claimed.

## Sprint 12 TomTom comparison

Development only. TomTom comparison uses the local Marmara gateway and the shared evaluation quota. Production access is disabled.

## Sprint 12 paired truck legs

Development only. Explicitly selected empty and loaded legs require continuous truck mode and checked axle inputs. Matching is limited to compatible city-only listings for the same user and vehicle for up to 15 minutes. Toll cost remains unknown and excludes profitability ranking. Field calibration is pending.

## Monetization v1 · 2026-12-16

Versioned pricing, organization terms, metering, administration and reporting are implemented for review. Launch, live collection and regulated services remain disabled. [Sprint report](MONETIZATION_V1_REPORT.md) · [Strategy](business/MONETIZATION_STRATEGY_v1.0.md) · [Inventory](../kaynaklar/MONETIZATION_v1.md)
