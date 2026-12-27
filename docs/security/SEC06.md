# SEC-06 file, document and export security

Base #78 at f1b51a8029438a64a8b542044ad722f7f2d3d300. Code checkpoint 85230e0ded29a27d98b1d73b9a41ce0eb7372e7b. Fetched main 9d56a07e2493c8f4a1cb72a89fe92f8f10309f86 stayed separate. See the stacked PR for hosted results and independent review on final HEAD.

## Progress and review

- Reviewed the previous handoff, inventory, document tree and existing SEC-00 pins. No remaining SEC-05 implementation correction was reported. Preserve the finance history reconciliation and SEC-09 release blockers.
- Hardened existing document, driver, OCR, import, storage and export paths. No new dependency or scanner exception. See [finding ledger](FINDINGS.md) and [ASVS coverage](ASVS_MATRIX.md).
- Initial independent review found a positive rescan had to persist across retries. Persist infection against the exact stored bytes, recheck state when releasing and test a second release denial. Added a successful document-free retry with an eligible clean file and checked its manifest and ZIP.

## Processing contract

Private document uploads accept PDF, static PNG, JPEG, static WebP and UTF-8 plain text up to 10 MiB. Driver uploads retain their narrower contract. Image headers are limited to 16,384 pixels per axis and 40 million pixels total. PDF checks cover framing and selected active content. Existing extraction limits include 2 MiB per inflated stream and 8 MiB in total. OCR still requires human approval for financial changes.

The API requires a configured scanner. An outage quarantines uploads and blocks spreadsheet ingestion. Four concurrent scans per API process, 10 MiB per scan, 1 KiB daemon reply, 15 second default deadline and 30 second local CLI timeout. Reconnect the scanner, verify signature freshness and request owner or admin rescan. The server checks hash, structure and permissions before release. Infected versions remain isolated. Submit corrected bytes as a new version. The migration restores quarantine on legacy overrides and preserves the audit trail. Re-preview pending imports without scan evidence using a new key.

CSV and XLSX accept up to 5 MiB and 2,000 data rows. XLSX allows 512 entries, 16 MiB per entry, 32 MiB expanded, 300,000 counted worksheet/style elements and 128 mapped columns. Merged cells, embedded binaries and external links are rejected. ZIP generation has a 48 MiB uncompressed file budget. Documents excluded for scan, integrity or budget reasons appear in the manifest. Old jobs default to no document inclusion on retry. Existing ready archives should expire or be invalidated before rollout. Document tokens last five minutes and are rechecked at consumption.

## Isolated verification

- Checked the ClamAV 1.5.5 ZIP against [SEC-00 SHA256SUMS](../sec00/SHA256SUMS) and compared both executable files with the archive. Ran .sec00/clamav/clamav-1.5.5.win.x64/freshclam.exe --config-file=.sec00/audit/clam/freshclam.conf on 2026-12-26. Database test passed, daily 28222, main 63, bytecode 339. Ran node scripts/security/sec06-clam.cjs with a private loopback daemon. Clean synthetic text passed and the standard harmless EICAR marker was detected and quarantined in memory. No live malware.
- pnpm --filter @freightos/documents build, pnpm --filter api exec prisma generate and pnpm --filter api exec tsc --pretty false passed. Targeted web type checks and ESLint passed. Early local runs used stale compiled tests and an obsolete deployment assertion. Updated the pin assertions and included rc03.unit in Quality.
- pnpm --filter api exec node --test dist/test/documents.unit.test.js dist/test/pr05.unit.test.js dist/test/rc03.unit.test.js passed 24/24.
- Private PostgreSQL 17.12 with PostGIS on an OS-selected loopback port. Ran pnpm --filter api exec prisma migrate deploy, synthetic seed and catalog seed. From apps/api ran node --test --test-concurrency=1 dist/test/pr05.integration.test.js dist/test/documents.integration.test.js and passed 16/16. Stopped the owned cluster. Regressions use synthetic verdicts. The browser fixture accepts only its exact synthetic invoice frame after an initial outage.
- Staged diffs passed git diff --cached --check and redacted Gitleaks stdin.

## Remaining limits

Static structural validation is partial. No full content disarm, exhaustive codec testing, production scanning, object-store rollout, distributed load, live provider or historical customer migration was tested. Keep the private root controlled by the service account and outside public directories. Validate real ACLs, signature monitoring, scanner limits, export retention and artifact provenance before release. SEC-09 remains NO-GO. Human approval required. No deployment or automatic merge.

## Hosted validation follow-up

Quality 51996030419 on 7af7452 passed the 41 browser tests and stopped on a concurrent XLSX test expecting success without a scanner. Security 51996030570 passed. The updated HTTP test first checks a denial and zero saved jobs during the outage. Its scoped mock accepts only the two synthetic inputs for the concurrent tenant and malformed archive assertions. No runtime policy change. In the same isolated database setup, node --test --test-concurrency=1 dist/test/integration.test.js passed 12/12. Final results are attached to PR #79.

Quality 51996978270 on 19a33e2 passed integration and migration. The backend browser test correctly observed both clean badges but still asserted the previous unscanned release state. Updated that assertion to verify both badges and absence of stale scanner and override labels. The outage and denied download checks before rescan remain in place. Security 51996978391 passed.
