# FreightOS · Entegrasyon ve Geri Kazanım Kaydı (Integration Register)

| Kaynak Dal / Commit | Taban | Durum | Gerekçe ve Karar |
|---|---|---|---|
| `origin/codex/pilot-release-baseline` (`0ac3777`) | `main` (`065dfd6`) +176 | **Temel alındı** | En güncel entegre ürün tabanı (`integration/master-stabilization-v1` buradan açıldı). |
| `origin/codex/monetization-v1` (`4061184`) | `0ac3777` -15 | **Zaten içinde** | `0ac3777` geçmişinde eksiksiz yer alıyor. |
| `origin/codex/tr-legal-pages` (`26cd60f`) | `0ac3777` geçmişi | **Zaten içinde** | `apps/web/src/app/legal` ve 8 taslak politika `0ac3777` üzerinde mevcut. |
| `origin/codex/driver-access` (`4e27bc7`) | `0ac3777` geçmişi | **Zaten içinde** | `driver-access.ts` ve sürücü akışları `0ac3777` üzerinde mevcut. |
| `eb9440d` (`product_audit_ux_optimization`) | `main` (`065dfd6`) | **Arşivlendi (Eski taban)** | Sprint 03 denetim belgeleri. Geçersiz bulgular yeni V2 denetiminde yeniden doğrulandı; yerel commit korundu. |
| `dd01d2e` (`product_audit_ux_optimization`) | `main` (`065dfd6`) | **Seçici uyarlama / Red** | `apps/web/src/lib/cost-estimator.ts` (`@freightos/cpie` ile çakışan floating-point kopya) **REDDEDİLDİ**. Demo preset fikri gerçek `@freightos/cpie` motoru üzerinde yeniden kurgulandı. |
| `origin/global_localization_turkish_policy` (`e64ff41`) | `main` (`065dfd6`) | **Kural/Yaklaşım uyarlandı** | Doğrudan merge edilmedi (Sprint 03 dosya yolları çakışır). Kök `<html lang="tr">`, Türkçe varsayılan politika ve kalıcı `AGENTS.md` kuralı `0ac3777` mevcut i18n mimarisine uyarlandı. |
