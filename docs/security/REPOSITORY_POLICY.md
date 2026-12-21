# SEC-01 repository policy

The owner approved applying [the proposed ruleset](main-ruleset.json) after both `quality` and `security` succeed on the SEC-01 PR. Target scope is `refs/heads/main`. The rules require an independent approval of the latest reviewable push, stale-review dismissal, resolved threads, and up-to-date GitHub Actions checks. Force pushes and branch deletion are blocked. Repository administrators retain an emergency bypass through a PR with an audit trail. Owner access to edit rules remains available.

Verified-signature enforcement is a separate forward-only step. It requires a successful verified-commit test by Codex and Antigravity and a review of open PRs for merge compatibility. The currently observed unsigned history remains intact. The approved JSON intentionally omits that rule until the two signing workflows are verified.

Read back both the ruleset and effective branch rules after application. Verify the required check names and GitHub Actions integration ID against the actual check runs. Preserve the branch and all open PRs. [GitHub ruleset documentation](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets)
