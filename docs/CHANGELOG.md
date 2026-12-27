# Changelog

## [SEC-01](security/SEC01.md) · 2026-12-21

Pinned workflow Actions, added security checks and SBOMs, hardened XLSX intake and pinned container inputs. Verified isolated image migration, readiness and backup/restore.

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

## 2026-12-21 · [SEC-02](security/SEC02.md)

Stacked identity hardening adds enrolled-factor login, session rotation, database throttling and atomic driver exchanges. Independent review pending. Production remains NO-GO. See the [open findings](security/FINDINGS.md).

## 2026-12-22 · [SEC-02-FIX](security/SEC02_FIX.md)

PR #57 adds offline password screening, verified authenticator replacement, strict TOTP timing, explicit session activity and sensitive-role step-up. Independent acceptance pending. Production remains NO-GO.

## 2026-12-26 · [SEC-02-FIX-2](security/SEC02_FIX_2.md)

PR #57 addresses shared account throttling, personal MFA after membership removal and Unicode password bounds. Production remains NO-GO.

## 2026-12-26 · [SEC-02-FIX-3](security/SEC02_FIX_3.md)

Rebuilt PostGIS and Valhalla. Local Trivy confirmed 20 new High matches reduced to zero. Independent review and CI required. Release remains blocked.

## 2026-12-26 · [SEC-03](security/SEC03.md)

Added a registered-controller permission snapshot and membership, cache, export and RLS regression fixtures.

## 2026-12-26 · [SEC-04](security/SEC04.md)

Bounded API requests and errors, isolated provider redirects and enabled per-request browser CSP. No visual changes intended.

## 2026-12-26 · [SEC-05](security/SEC05.md)

Routed spreadsheet amounts through CPIE and the ledger, validated FX evidence and customer scope, and hardened concurrent payment replay. No pricing change.

## 2026-12-26 · [SEC-06](security/SEC06.md)

Added rescan enforcement, scoped export retries, spreadsheet and static image limits, integrity checks and a pinned scanner regression.

## 2026-12-27 · [SEC-07](security/SEC07.md)

Protected commercial revisions and booking evidence, rechecked both parties, added actor quotas, scoped replay checks and human review signals.

## 2026-12-27 · [SEC-08](security/SEC08.md)

Added per-trip replay metadata, tracking redaction, bounded provider reads, traffic and route validation, tenant cache checks and outbound relay signatures.

## 2026-12-27 · [SEC-09](security/SEC09.md)

Added deployment file secrets, non-root limits, private probes and authenticated backup with an isolated CI recovery drill.

## 2026-12-27 · [SEC-10](security/SEC10.md)

Redacted alerts and restricted audit grants passed synthetic delivery and recovery tests. External on-call delivery remains blocked. Production remains NO-GO.

## 2026-12-27 · [SEC-11](security/FINAL_SECURITY_AUDIT.md)

Independent candidate review returned security NO-GO. Synthetic contracts passed. Expanded Semgrep failed and 55 image matches remain open. Production remains NO-GO.
