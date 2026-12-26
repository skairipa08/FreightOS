# Changelog

## [MAP-01-FIX-03](MAP_01_INDEPENDENT_AUDIT_TR.md) · 2026-12-26

4 odaklı denetim bulgusu kapatıldı: bağımsız PMTiles/Valhalla hazır oluş kontrolü (`?probe=1`), bozuk ara nokta/kopuk bacak birleştirmeyi reddeden katı rota geometrisi bütünlüğü (`validateContinuousLineCoords`, `splitValidLineSegments`, `joinContinuousLegs`, `422 DISCONNECTED_MULTI_STOP_GEOMETRY`) ve sürekli geometri yokken oynatma kilidi, şema+hostname+port tam CSRF origin doğrulaması (`MAP_TRUST_PROXY=true` güven sınırı notu), strict `0 <= ageMs <= 90_000` GPS tazelik kontrolü ve sunucu `receivedAt` damgası. Minimal hedefli doğrulama (`15/15` map birim, `6/6` API birim, hedefli eslint ve `web typecheck`) **PASS**. Üretim kapıları **NO-GO**.

## [MAP-01-FIX-02](MAP_01_INDEPENDENT_AUDIT_TR.md) · 2026-12-26

Bağımsız PR #68 denetim bulguları kapatıldı: `tests/e2e/map-demo.spec.ts` 4 bağımsız teste bölündü (gövde ortası `test.skip` kaldırıldı), `overview.tsx` ve `trip-gps.tsx` yetkili `RouteSnapshot` geometrilerini haritaya aktarıp eksikte açık `UNAVAILABLE` gösterecek şekilde güncellendi, `OperationsDataMap` canlı GPS yokken `'live'` rozeti yerine `'info'`/`'warning'` tonuna geçirildi, `map-security.ts` güvenilen proxy sınırı (`MAP_TRUST_PROXY`) ve `PROCESS_LOCAL` kapsamıyla sertleştirildi, `build_vector_tiles.py` Planetiler `0.12.0` digest'ine sabitlenip `compact`+`ram` ve disk ön kontrolü eklendi, PMTiles Range uç noktasında sürümlü `?v=<sha12>` `immutable` / `active.pmtiles` `must-revalidate` önbellekleme (`409`/`If-Range`) uygulandı. Somut kabul listesi ve rota fallback spesifikasyonu eklendi. Üretim kapıları **NO-GO**.

## [MAP-01](MAP_01_INDEPENDENT_AUDIT_TR.md) · 2026-12-25

Self-hosted **OpenStreetMap → Planetiler → PMTiles** vektör harita altyapısı (Düzce–Sakarya `z0–z15`, 12.028 tile, `18,99 MiB`, Marmara/Türkiye genişletilebilir), HTTP Range sunucusu (`/api/map-tiles/[file]`), loopback Valhalla 3.9.3 demo proxy (`/api/map-routing/demo`), birleşik `FreightOSMap` (2D/3D, gerçek OSM 3D bina ekstrüzyonları, Türkçe SIL OFL glif etiketler, lazy-loaded Three.js 3D TIR oynatımı) ve `/map-demo` rotası eklendi. Eski SVG `route-map.tsx` ve `/turkey-roads.geojson` tabanlı `pilot-map.tsx` birleşik vektör haritaya taşındı; `overview.tsx`, `fleet.tsx` ve `trips.tsx` entegre edildi. Üretim kapıları **NO-GO**.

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
