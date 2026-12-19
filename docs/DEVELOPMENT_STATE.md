# FreightOS · Güncel Geliştirme Durumu (Development State)

**Son güncelleme:** 19 Aralık 2026  
**Tek yetkili referans belge.** Her yeni Codex ve Antigravity oturumu başlamadan önce bu belgeyi ve [AGENT_HANDOFF.md](../AGENT_HANDOFF.md) dosyasını okumalıdır.

## Aktif Yetkili Taban

| Alan | Değer |
|---|---|
| Yetkili GitHub deposu | `https://github.com/skairipa08/FreightOS` (`origin`) |
| Varsayılan / kararlı dal (`main`) | `065dfd67712e26fcb4a6407306ac4c1862f4bec3` *(ESKİ — Sprint 03)* |
| Yetkili güncel ürün tabanı | `origin/codex/pilot-release-baseline` (`0ac3777a371d1c63e9beb8c2d51a82c689cce733`) |
| Aktif entegrasyon dalı | `integration/master-stabilization-v1` |
| Aktif entegrasyon worktree'si | `C:\Users\Administrator\.gemini\antigravity\worktrees\FreightOS\master_stabilization_v1` |
| Başlangıç commit'i | `0ac3777a371d1c63e9beb8c2d51a82c689cce733` |
| Birincil dil politikası | **Türkçe (`tr-TR`)** varsayılan ve birincil ürün dili |

## Önemli Eski ve Yan Dallar

| Dal | HEAD | `065dfd6` (Sprint 03) farkı | Durum |
|---|---|---|---|
| `main` / `origin/main` | `065dfd6` | `0` | Eski kararlı Sprint 03 — yeni geliştirme tabanı olarak **kullanılmaz** |
| `codex/monetization-v1` | `4061184` | `+161` | `0ac3777`'nin 15 commit gerisinde |
| `codex/pilot-release-baseline` | `0ac3777` | `+176` | **Doğrulanmış en güncel ürün tabanı** |
| `global_localization_turkish_policy` | `e64ff41` | `+1` | Sprint 03 tabanlı (doğrudan merge edilmez; politika ve kurallar uyarlanır) |
| `product_audit_ux_optimization` | `dd01d2e` | `+2` | Yalnızca yerel, Sprint 03 tabanlı eski denetim (korunur, merge edilmez) |

## Çalışma Öncesi Zorunlu Preflight

```powershell
node scripts/preflight.cjs
```

Betik; depo kimliğini (`skairipa08/FreightOS`), mevcut dalı, `HEAD` özetini, çalışma ağacı durumunu ve eski `main` (`065dfd6`) üzerinde yanlışlıkla geliştirme yapılıp yapılmadığını doğrular.
