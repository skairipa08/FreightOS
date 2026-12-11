# Sprint 09 İlerleme Kaydı — Truck-Aware Routing, Road Network Intelligence, Toll Engine & Economic Route Optimization

- **Başlangıç tarihi:** 2026-12-11T15:52:00+03:00
- **Dal:** `sprint/09-truck-routing-toll-engine` (`2a4954b` / `sprint/08.5-matching-hardening` tabanlı)
- **Çalışma ağacı:** `C:\Users\Administrator\.gemini\antigravity\worktrees\FreightOS\truck_aware_routing_engine`
- **Hedef:** Sağlayıcıdan bağımsız (`HERE`, `PTV_LOGISTICS`, `CUSTOM`, test/demo `FIXTURE`), kamyon kısıtlarına duyarlı çok bacaklı rota motoru, otomatik toll/vinyet motoru, CPIE ve smart matching/return-load entegrasyonu, etkileşimli harita arayüzü ve R01–R35 doğrulaması.
- **Dış sağlayıcı durumu:** Ortamda harici API anahtarı bulunmadığından (`HERE_API_KEY`, `PTV_API_KEY`, `CUSTOM_ROUTING_BASE_URL` yok) ücretli servis başlatılmamıştır; canlı sağlayıcı duman testleri `BLOCKED_EXTERNAL_PROVIDER` olarak raporlanacaktır.

## Aşamalar

- [x] **Faz 1:** Sprint 08.5 taban doğrulaması (`build`, `typecheck`, `lint`, `37` unit, `30` integration, `17` web E2E, `6` backend E2E, `test:migration`) ve `sprint/09-truck-routing-toll-engine` dalı açılışı.
- [x] **Faz 2:** `packages/contracts/src/routing.ts` + geriye dönük uyumlu `matching.ts` genişletmesi ve `@freightos/routing` saf domain, toll/vinyet, resilience ve adaptör paketi.
- [x] **Faz 3:** Prisma şeması + SQL migration `202612120001_truck_routing_toll_engine`, `RoutingModule`, `MatchingModule` çok aşamalı bütçe kontrollü entegrasyon ve `VIEWER`/tenant güvenliği.
- [x] **Faz 4:** `apps/web` etkileşimli rota haritası, alternatif rota kartları, CPIE/eşleştirme/sefer aktarımı, ara durak düzenleyici, demo adaptörü ve TR/EN/DE + mobil erişilebilirlik.
- [x] **Faz 5:** R01–R35 unit/integration/E2E testleri, kontrollü 100/1.000 rota benchmark'ı (`10k`/`50k` ve uzun stres testleri `DEFERRED_LOCAL_BENCHMARK` olarak `--scale=50k` arkasına ayrıldı) ve tam kabul doğrulaması (`build`, `typecheck`, `lint`, `test`, `test:migration`, `test:integration`, `test:e2e`, `test:e2e:backend`).
- [x] **Faz 6:** `ADR-009`, `SPRINT_09_REPORT.md` ve kalıcı belgelerin güncellenmesi (`AVAILABLE` devir kapatıldı).
