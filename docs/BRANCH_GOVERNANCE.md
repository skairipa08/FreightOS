# FreightOS · Dal Yönetişimi (Branch Governance)

Bu belge Codex, Antigravity ve insan geliştiriciler için kalıcı Git dal ve worktree standardını tanımlar.

## Dal Rolleri

| Dal / Desen | Amaç | Doğrudan Push | Otomatik Merge |
|---|---|---:|---:|
| `main` | İncelenmiş kararlı üretim sürümleri | Hayır | Hayır (sahip onayı zorunlu) |
| `develop` *(önerilen)* | Doğrulanmış güncel ortak geliştirme tabanı | Hayır | PR + CI zorunlu |
| `integration/*` | Kontrollü birleştirme, uzlaştırma ve stabilizasyon | Yalnızca görev sahibi | Hayır |
| `codex/*`, `sprint/*`, `feat/*`, `fix/*` | İzole görev ve sprint geliştirme dalları | Evet (kendi dalı) | Hayır |

## Bağlayıcı Kurallar

1. Her görev öncesi `git fetch origin --tags` çalıştırılır ve [DEVELOPMENT_STATE.md](DEVELOPMENT_STATE.md) kontrol edilir.
2. `main` dalının en güncel geliştirme dalı olduğu **asla** varsayılmaz.
3. Dosya düzenlemeden önce `node scripts/preflight.cjs` ile depo kimliği, dal, `HEAD` ve worktree yolu doğrulanır.
4. `localhost` üzerinde çalışan frontend ve backend süreçlerinin hangi dizin/dal/commit'i sunduğu doğrulanmadan denetim veya test yapılmaz.
5. Her sprint raporu başlangıç ve bitiş commit hash'lerini içerir.
6. Force-push, dal silme, geçmiş üzerine yazma ve `main` dalına onaysız birleştirme **yasaktır**.
7. Var olan gelişmiş motorlar (`@freightos/cpie`, `@freightos/matching`, `@freightos/routing`, `@freightos/documents`) sessizce basitleştirilmiş kopyalarla değiştirilemez.
8. Türkçe (`tr-TR`) varsayılan ürün dilidir; yeni kullanıcı arayüzleri ve belgeler sahip açıkça istemedikçe Türkçe geliştirilir.
