# Production readiness · HOLD

Working release gates derived from the local FreightOS_Production_Readiness_Checklist.md v1.0 sections 2–7. Owner approval and source version confirmation pending. Preserve the original separately. Every open item requires dated evidence, revision, reviewer and disposition.

- [ ] Product owner verifies every core acceptance criterion in [tracker](MASTER_COMPLETION_TRACKER.md), accessibility, localization, navigation, errors and physical iOS/Android.
- [ ] Security reviewer obtains original IND-31–39, resolves Caddy High matches, Semgrep warnings and partial parses, verifies SBOMs against images, signatures, provenance and release-mode policy. See [SEC095](security/SEC095.md).
- [ ] Security and operations verify MFA, session revocation, tenant isolation, least-privilege roles, RLS readiness, quarantine, SSRF defenses, audit immutability, GPS consent, retention, key rotation and external incident routing.
- [ ] Finance owner reconciles invoices, refunds, credit notes, FX, exports and legacy imports to source entries. Verify concurrency and replay under scoped roles.
- [ ] Legal and commercial owners approve privacy terms, dataset licenses, provider budgets, payment scope and regulated signatures. Keep real collection and live data gates closed.
- [ ] Infrastructure owner demonstrates immutable deployment, role separation, alert delivery, rollback, off-host encrypted restore, RPO/RTO and recovery of documents and ledger. Local cluster copies prove only limited recovery.
- [ ] Release manager verifies reproducible installation and runs build, typecheck, lint, test, migration, integration, both E2E suites, security and restore on the integrated revision.
- [ ] Protected PR passes required `quality` and `security` CI (`required_approving_review_count: 0` per 2026-12-31 founder decision; all other branch protections active). Record owner production GO separately before deployment.
