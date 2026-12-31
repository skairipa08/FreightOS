# SEC-01 repository policy

> **2026-12-31 Güncelleme (Kurucu Yetkisi):** `main` ruleset (`30139330`) üzerinde zorunlu insan onayı (`required_approving_review_count: 0`) kalıcı olarak kaldırılmış, `require_last_push_approval: false` yapılmıştır. `pull_request`, `non_fast_forward`, `deletion` ve katı zorunlu `quality` ile `security` CI kontrolleri (`strict_required_status_checks_policy: true`) değişmeden yürürlüktedir. Güncel kural tanımı [main-ruleset.json](main-ruleset.json) dosyasındadır. Üretim kapısı **NO-GO** durumunu korur.

The owner approved applying [the proposed ruleset](main-ruleset.json) after both `quality` and `security` succeed on the SEC-01 PR. Target scope is `refs/heads/main`. Historically, the rules required an independent approval of the latest reviewable push, stale-review dismissal and up-to-date GitHub Actions checks. Force pushes and branch deletion are blocked. The verified repository owner retains an emergency bypass through a PR with an audit trail and can edit the rules.

Verified-signature enforcement is a separate forward-only step. It requires a successful verified-commit test by Codex and Antigravity and a review of open PRs for merge compatibility. The currently observed unsigned history remains intact. The approved JSON intentionally omits that rule until the two signing workflows are verified.

Read back both the ruleset and effective branch rules after application. Verify the required check names and GitHub Actions integration ID against the actual check runs. Preserve the branch and all open PRs. [GitHub ruleset documentation](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets)
