# ADMIN-02 · Veri ve Finansal Temel Raporu

- **Dal / Bağımlılık:** `codex/admin-02` (taban: PR #66, `codex/admin-01`, `1f67edfacc1f295f4603e8f6851876f2d0638288` — CI Quality: 2/2 SUCCESS). `main` dalına birleştirme, dağıtım veya kapı aktivasyonu yapılmadı.
- **İzole ortam:** `D:/fos-admin`, Docker PostgreSQL 17 + PostGIS `fos-admin01` (`127.0.0.1:55781`).
- **Uygulanan yeni ileri migration:** `202612260001_admin_02_foundation` (önceki `202612240001_admin_fie` ve `202612250001_admin_fie_fix` checksum'ları korunmuştur).

## Kapatılan P0 Denetim Bulguları (`A02-01` .. `A02-05`)

- **A02-01 (Tarihçe ve değişmezlik):** `fie_sync_listing_v2` artık `ADVERTISED` satırının alanlarını sessizce üzerine yazmaz; değişen ağırlık, fiyat, rota, kategori/başlık için eklenebilir `REVISED` olayı ve yayından kaldırmada `REVERSAL` kaydı üretir. `provenance`, `reverses_event_key` ve `is_current` alanları eklendi.
- **A02-02 (Yük, kanıtlı ağırlık ve tekrar ilan zinciri):** İlan ağırlığı `DECLARED_LISTING` olarak ayrıldı; `PICKED_UP` için `startedAt` yedeği tamamen kaldırıldı (yalnızca yetkili `TripStatusEvent.next = 'IN_TRANSIT'`). `DELIVERED` kanıtlı ölçüm (`snapshot.measuredWeightKg`) yoksa `weight_kg = NULL`, `quantity_basis = 'UNKNOWN'` kalır. `fie_resolve_canonical_v3` döngü korumalı `A → B → C` tekrar ilan zincirini kanonik ilana bağlar.
- **A02-03 (Gizlilik ve PII azaltma):** `queryPlatformAggregates` aşama ve metrik bazında ayrı `COUNT(DISTINCT tenant) >= 5` ve `count >= 5` uygular (ör. 5 kurum ilan verip yalnızca 2'si fiyat girdiyse `rate = null`). Tam bastırılan sayılar ve tamamlayıcı toplamlar gizlenir (`hasSuppressedData: boolean`), `day`/`week`/`district`/`osb` engellenir, `platform_privacy_audit_v2` ile 5 dakikada en fazla 25 farklı filtre şekli bütçesi uygulanır. Sınıflandırma sonrası ham `title_norm` temizlenir ve `title_hash` saklanır.
- **A02-04 (Artımlı toplulaştırma ve outbox):** Tüm kiracıyı silip yeniden kuran yenileme kaldırıldı; `fie_rollup_outbox_v2` + `fie_refresh_bucket_v3` yalnızca etkilenen `(tenant, event_day)` kovasını günceller. Sınıflandırma `GET` isteklerinden tamamen çıkarıldı; `POST /api/v1/admin/jobs/process-outbox` sınırlı parti (`SKIP LOCKED`) ile işler ve `pipeline` tazelik/bekleyen durumu raporlanır.
- **A02-05 (Sorgu doğruluğu):** Gerçek günlük taneli `fie_bucket_rollup_v3` (`day`/`week`/`month`/`year`), 36 aylık saklama sınırı, ters tarih reddi (`400 INVALID_DATE_RANGE`), bağımsız aşama görünürlüğü, sayfalama öncesi SQL profil/mevsimsellik hesaplaması, kararlı `origin_geo_id`/`destination_geo_id` (TR plaka kodlu) ve UI sunucu tarafı filtre bağlantısı tamamlandı.

## Yeni ADMIN-02 Veri ve Finansal Temel Kapsamı

- **Paylaşılan alan olayları (`admin_domain_events_v1`):** Idempotent, sürümlü, demo/test/admin dışlamalı (`USER`, `ORGANIZATION`, `VEHICLE`, `FREIGHT`, `SUBSCRIPTION`, `PAYMENT`, `EXPENSE`, `PRODUCT_USAGE`, `SERVICE_COST`, `PILOT_OUTCOME`).
- **FreightOS kurumsal finans defteri (kiracı GMV'den ayrı):** Çift taraflı dengeli yevmiye (`corp_ledger_accounts_v1`, `corp_journal_entries_v1`, `corp_journal_lines_v1`), tahakkuk vs nakit (`cash_date`) ayrımı, yıllık peşin ertelenmiş gelir (`2400`), kurucu finansmanı (`2800`), bütçeler (`corp_budgets_v1`) ve banka/defter mutabakatı (`corp_reconciliations_v1`).
- **SaaS metrik ve birim ekonomi motoru** ([admin-saas-metrics.ts](file:///D:/fos-admin/apps/api/src/admin-saas-metrics.ts)): `Prisma.Decimal` hassasiyetinde `MRR`, `ARR`, `ARPU`, `ARPA`, `CAC`, `LTV`, `LTV:CAC`, `Logo/Revenue Churn`, `GRR` (`<= 100%`), `NRR`, `Gross/Operating Margin`, `Net Burn`, `Runway`, `Break-Even` ve `METRIC_DEFINITIONS` sözlüğü.
- **Araç/treyler ve elleçleme ayrımı** ([admin-vehicle-taxonomy.ts](file:///D:/fos-admin/apps/api/src/admin-vehicle-taxonomy.ts)): 14 araç/treyler sınıfı, 13 elleçleme kısıtı ve karma yük ağırlık korunumu doğrulayıcısı.
- **Maliyet dağıtımı ve veri kalitesi:** `MEASURED`/`ALLOCATED`/`UNKNOWN` ayrımlı `admin_cost_allocations_v1`, `GET /api/v1/admin/data-quality` (dengesiz yevmiye, outbox kuyruğu, kapsam envanteri) ve `GET /api/v1/admin/metric-definitions`.

## Doğrulama Sonuçları

- Migration: `37/37` (`freightos` ve `freightos_test` izole PostGIS DB).
- `pnpm build`, `pnpm typecheck`, `pnpm lint`: Geçti (0 hata).
- `pnpm test`: **191/191 geçti** (`admin-02.unit.test.ts` + `admin-fie-fix.unit.test.ts` dahil).
- Hedefli entegrasyon (`security.integration.test.js`, `admin-fie-fix.integration.test.js`, `admin-02.integration.test.js`): **3/3 geçti**.
- Playwright E2E (`tests/e2e/admin.spec.ts`): **2/2 geçti**.

## Açık Blokajlar / Sınırlar

- Tam canlı abonelik/tahsilat verisi olmadan kurumsal SaaS metrikleri üretim ekranlarında `UNAVAILABLE` kalır; ticari fiyatlama ve yayın kapıları (`LIVE_DATA_PRODUCTION_GATE=false`) kapalıdır.
- Çok bacaklı kısmi rezervasyon şema genişlemesi, diğer uzun entegrasyon/E2E paketleri ve büyük ölçekli yerel yük benchmark'ı (`DEFERRED_LOCAL_BENCHMARK`) bu oturumda çalıştırılmadı.
