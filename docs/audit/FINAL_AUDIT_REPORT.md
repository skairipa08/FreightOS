# FreightOS — Master Sprint Final Denetim ve Uzlaştırma Raporu

**Tarih:** 19 Aralık 2026  
**Yetkili depo:** `https://github.com/skairipa08/FreightOS.git`  
**Başlangıç commit'i:** `0ac3777a371d1c63e9beb8c2d51a82c689cce733` (`origin/codex/pilot-release-baseline`)  
**Çalışma dalı:** `integration/master-stabilization-v1`  
**Worktree:** `C:\Users\Administrator\.gemini\antigravity\worktrees\FreightOS\master_stabilization_v1`

## 1. Depo Uzlaştırma Sonucu

- Önceki denetim dalı `product_audit_ux_optimization` (`eb9440d`, `dd01d2e`) ve yerelleştirme dalı `global_localization_turkish_policy` (`e64ff41`) **eski Sprint 03 `main` (`065dfd6`)** tabanından açılmıştır.
- `origin/codex/pilot-release-baseline` (`0ac3777`), `main` dalından **176 commit** ve `codex/monetization-v1` (`4061184`) dalından **15 commit** ileridedir.
- Tüm eski dallar, yerel commit'ler ve worktree'ler korunmuştur. `main` dalına merge yapılmamış, force-push yapılmamıştır.
- `dd01d2e` içindeki basitleştirilmiş `cost-estimator.ts` dosyası `@freightos/cpie` ile çakıştığından **reddedilmiş ve taşınmamıştır**.

## 2. Kalıcı Depo Yönetişimi

- [docs/DEVELOPMENT_STATE.md](../DEVELOPMENT_STATE.md) — tek yetkili geliştirme durumu kaydı.
- [docs/BRANCH_GOVERNANCE.md](../BRANCH_GOVERNANCE.md) — Codex / Antigravity ortak dal ve worktree standardı.
- [docs/INTEGRATION_REGISTER.md](../INTEGRATION_REGISTER.md) — eski commit/dalların kabul/red/arşiv kayıtları.
- [scripts/preflight.cjs](../../scripts/preflight.cjs) — geliştirme öncesi depo kimliği, dal, `HEAD` ve eski `main` koruması.
- [AGENTS.md](../../AGENTS.md) — kalıcı yönetişim kuralları ve **Türkçe (`tr-TR`) varsayılan ürün dili** politikası eklendi.

## 3. Gerçek Ürün Mimarisi ve Algoritma Doğrulaması (`0ac3777`)

- **9 workspace paketi:** `@freightos/contracts`, `@freightos/cpie`, `@freightos/design-tokens`, `@freightos/documents`, `@freightos/matching`, `@freightos/routing`, `api`, `web` ve kök.
- **52 statik Next.js sayfası:** Tanıtım, ürün sayfaları, `/(accounts)/*`, `/app`, `/app/[section]`, `/legal`, `/legal/[policy]`, `/pricing`, `/private-workspace`, `/track`, `/track/[token]`.
- **102/102 birim ve property testi geçti (`1,6 s`):**
  - `@freightos/cpie` (`decimal.js`, 38 hane hassasiyet, `A/B/C/U` kanıt seviyeleri, 13 sabit gider kategorisi)
  - `@freightos/matching` (akıllı eşleştirme, uygunluk, dönüş yükü ekonomisi, konsolidasyon, 100 senaryolu property test)
  - `@freightos/routing` (R01–R35, Haversine yasağı, HERE/PTV/CUSTOM/FIXTURE adaptörleri, geçiş ücreti tekilleştirme, incomplete-cost koruması)
  - Sprint 09.5 (ETA bazlı hava/rüzgâr, EU 561/2006 & AETR sürücü süreleri, sınırlı yakınsama döngüsü)
  - Sprint 11 (12 senaryolu gerçek sağlayıcı değerlendirme seti, fail-closed malware tarama koruması, pilot karar akışı)
  - TomTom kapsamlı bacak ekonomisi, GPS paylaşım izolasyonu, MET Norway önbelleği, auth/sözleşme/konfigürasyon testleri.
- **Bağımlılık güvenliği:** `pnpm audit --audit-level moderate` → **Bilinen açık yok**.

## 4. Uygulanan İyileştirmeler

1. **Türkçe Varsayılan Kök Yapılandırma:** [apps/web/src/app/layout.tsx](../../apps/web/src/app/layout.tsx) içinde `<html lang="tr">` ve Türkçe varsayılan metadata ayarlandı (`FREIGHTOS_VERSION` geliştirme sürüm göstergesi korundu; mevcut `tr/en/de` dinamik geçiş altyapısı bozulmadı).
2. **Gerçek `@freightos/cpie` Tabanlı 8 İnteraktif Demo Profili (`P1`–`P8`):**
   - [apps/web/src/features/demo-workspace/demo-presets.ts](../../apps/web/src/features/demo-workspace/demo-presets.ts) ve [cpie-examples.tsx](../../apps/web/src/features/demo-workspace/cpie-examples.tsx)
   - Hiçbir kopya hesaplama motoru eklenmeden doğrudan `@freightos/cpie` (`calculateTrip`) kullanılır.
   - `P1` Kısa mesafe yurt içi · `P2` Tam yüklü uzun mesafe (P02 referansı) · `P3` Türkiye–Avrupa uluslararası · `P4` Eksik geçiş maliyeti koruması · `P5` Küçük ticari araç (panelvan) · `P6` Çoklu durak / konsolidasyon · `P7` Zararlı navlun uyarısı · `P8` Tekrarlayan hat (düşük boş km).
   - **Temel / Gelişmiş** mod (kademeli gösterim), anlık `calculateTrip` yeniden hesaplama, `Profile sıfırla` ve TR/EN/DE etiketleri eklendi.

## 5. Kalan Engeller ve Sonraki Adımlar

- **Canlı PostgreSQL / Docker:** Docker Linux motoru kapalıdır; taşınabilir PostgreSQL 17 (`%LOCALAPPDATA%\FreightOS\PostgreSQL17`) kurulu ancak durdurulmuş durumdadır. İzole `.env` ile `pnpm test:integration`, `pnpm test:migration` ve `pnpm test:e2e:backend` canlı DB ortamında koşulmalıdır.
- **Harici sağlayıcılar (`BLOCKED_EXTERNAL_PROVIDER`):** `HERE_API_KEY`, `PTV_API_KEY`, `CUSTOM_ROUTING_BASE_URL` ve ticari Open-Meteo onayı olmadan canlı ticari navigasyon/çevre tahmini devre dışıdır.
- **Eski `localhost:3000` / `main` riski:** `main` hâlâ Sprint 03'tedir (`065dfd6`). Geliştirme ekipleri yeni ortak taban olarak doğrulanmış `integration/master-stabilization-v1` (veya sahip onayıyla `develop`) dalını kullanmalıdır.
