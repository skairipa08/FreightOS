# Sprint 08.5 İlerleme Kaydı — Matching & Economic Engine Correctness Hardening

- **Başlangıç tarihi:** 2026-12-11T14:00:00+03:00
- **Bitiş tarihi:** 2026-12-11T14:25:00+03:00
- **Dal:** `sprint/08.5-matching-hardening` (`42b8f48f6d4f5b68e769d355854223930da47e14` tabanlı)
- **Hedef:** Yeni ürün özelliği veya Sprint 09 sağlayıcı entegrasyonu eklemeden Sprint 08 eşleştirme/ekonomi motorundaki P0/P1/P2 doğruluk bulgularını gidermek ve bağlayıcı rota/mesafe kararını kalıcı olarak uygulamak.

## Aşamalar

- [x] **Faz 0:** Devir protokolü kontrolü, `sprint/08.5-matching-hardening` dalı açılışı ve bağlayıcı rota/mesafe kararının `AGENTS.md`, `AGENT_HANDOFF.md`, `docs/ROADMAP.md` ve `freightos-algorithm-engineering` skill'ine işlenmesi (`629e93c`).
- [x] **Faz 1 (TDD Red):** P0/P1 bulgularını yeniden üreten başarısız regresyon testlerinin yazılması (`apps/api/test/matching.hardening.unit.test.ts` — 12 testin 10'u Sprint 08 taban kodunda beklendiği gibi kırmızı/FAIL oldu).
- [x] **Faz 2:** `packages/contracts` ve `packages/matching` domain çekirdeğinin sağlamlaştırılması (`ed0df8d` — `haversineKm`/`STRAIGHT_LINE_APPROXIMATE`/`PROXIMITY` kaldırıldı, boş km `'0'` varsayımı kaldırıldı, aday bazlı mesafe izolasyonu, 3 bacaklı `@freightos/cpie` dönüş yükü hesabı, `FULL`/`VARIABLE` kapsam ayrımı, `ON_TRIP` gelecek müsaitlik + gecikmiş sefer engeli, ehliyet sınıfı/ADR/frigo doğrulama ayrımı).
- [x] **Faz 3:** `apps/api` çoklu batch cursor tarama (200 sınırının aşılması -> 205 ilan regresyonu), 13 noktalı `MarketEstimate` güncelliği ve `VIEWER`/finans rol gizliliği sertleştirmesi + PostgreSQL integration regresyon testleri (`ed0df8d`).
- [x] **Faz 4:** `apps/web` TR/EN/DE gerekçe/enum yerelleştirme, seçici metin taşmaları, kompakt kartlar, CPIE detayına aday girdi aktarımı, demo adaptörü güncellemesi ve E2E testleri (`7027a6a`).
- [x] **Faz 5:** Genişletilmiş 50.000 ilan benchmark'ı (6 ayrı zamanlama + gerçek HTTP API E2E tam/kısmi tarama) ve tam build/lint/typecheck/unit/migration/integration/E2E doğrulaması.
- [x] **Faz 6:** `docs/SPRINT_08_5_REPORT.md`, `docs/FEATURE_STATUS.md`, güvenlik denetimi, Sprint 08 tabanına taslak PR + CI doğrulaması ve `AGENT_HANDOFF.md` kapanışı.
