# FreightOS project status

## [SEC-01](security/SEC01.md) · 2026-12-21

The SEC-01 branch is ready for independent review. Release remains NO-GO while residual container advisories and signature readiness are open.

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

## 2026-12-21 · [SEC-02](security/SEC02.md)

Stacked identity hardening adds enrolled-factor login, session rotation, database throttling and atomic driver exchanges. Independent review pending. Production remains NO-GO. See the [open findings](security/FINDINGS.md).

## 2026-12-22 · [SEC-02-FIX](security/SEC02_FIX.md)

PR #57 adds offline password screening, verified authenticator replacement, strict TOTP timing, explicit session activity and sensitive-role step-up. Independent acceptance pending. Production remains NO-GO.

## 2026-12-26 · [SEC-02-FIX-2](security/SEC02_FIX_2.md)

PR #57 addresses shared account throttling, personal MFA after membership removal and Unicode password bounds. Production remains NO-GO.

## 2026-12-26 · [SEC-02-FIX-3](security/SEC02_FIX_3.md)

Rebuilt PostGIS and Valhalla. Local Trivy confirmed 20 new High matches reduced to zero. Independent review and CI required. Release remains blocked.

## 2026-12-26 · [SEC-03](security/SEC03.md)

Tenant guard, cache and export changes ready for review. Local targeted checks passed. See the stacked PR for hosted CI.

## 2026-12-26 · [SEC-04](security/SEC04.md)

API and browser controls implemented on codex/sec-04. Local synthetic checks passed. Hosted outcomes and independent review are tracked on the stacked PR.

## 2026-12-26 · [SEC-05](security/SEC05.md)

Financial integrity changes await review on the SEC-04 stack. Isolated synthetic migration and restore verified. Release remains blocked.

## 2026-12-26 · [SEC-06](security/SEC06.md)

File security changes await owner review. Local ClamAV and isolated DB checks passed. Release remains blocked.

## 2026-12-27 · [SEC-07](security/SEC07.md)

Pilot marketplace integrity controls added. Production, payments and open trading remain NO-GO.

## 2026-12-27 · [SEC-08](security/SEC08.md)

GPS replay and public tracking controls added. External integrations and production remain NO-GO.

## 2026-12-27 · [SEC-09](security/SEC09.md)

Reference deployment hardened and isolated encrypted recovery exercised. Production remains NO-GO.

## 2026-12-27 · [SEC-10](security/SEC10.md)

Redacted alerts and restricted audit grants passed synthetic delivery and recovery tests. External on-call delivery remains blocked. Production remains NO-GO.

## 2026-12-27 · [SEC-11](security/FINAL_SECURITY_AUDIT.md)

Independent candidate review returned security NO-GO. Synthetic contracts passed. Expanded Semgrep failed and 55 image matches remain open. Production remains NO-GO.
