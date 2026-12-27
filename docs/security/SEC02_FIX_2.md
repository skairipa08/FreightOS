# SEC-02-FIX-2 · PR #57

Resumed 8b7ea26af35537034e3998591bac4f19e2cc5aa4 on codex/sec-02. Parent #56 remains 854b2cdf647e8c1fa7a04ee878173b7c34bf31d5. Main 2826ee7376e62f5d3b221d2c31a98d29cd56da07 remains separate. No migration, scanner exception, financial logic or release-policy changes.

See [SEC02-15 through SEC02-17](FINDINGS.md) and the [ASVS matrix](ASVS_MATRIX.md). Account security is reachable from onboarding. An enrolled user can provide the current password and authenticator or unused recovery code directly. Both operations use the user lock and validate the live session. Invalid factor attempts persist while the requested mutation is withheld. The existing one-use elevation path remains supported. Unicode length checks preserve the exact accepted password for hashing.

## Validation

- pnpm --filter @freightos/contracts build and typecheck, pnpm --filter api exec tsc, pnpm --filter web exec tsc --noEmit and ESLint on changed API and web files passed. The contracts package provides typecheck and has no standalone ESLint configuration.
- node --test apps/api/dist/test/unit.test.js passed 12. In apps/api, node --test --test-concurrency=1 dist/test/documents.integration.test.js dist/test/accounts.integration.test.js dist/test/security.integration.test.js passed 18 with no skips on an isolated synthetic PostGIS fixture. The original quarantine assertions remain intact.
- The backend browser suite includes a registration test for supplementary characters. Use the exact revision and Quality and Security checks on PR #57 for final hosted evidence and independent review. No production access. Existing [SEC-09 blockers](SEC09_RELEASE_BLOCKERS.md) remain NO-GO.
