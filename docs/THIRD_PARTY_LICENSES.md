# Third-party inventory

Runtime and build packages are declared in `apps/web/package.json`; installed versions are locked in `pnpm-lock.yaml`. Verify each installed package's bundled license before distribution.

| Dependency/reference | Use | License status |
|---|---|---|
| Next.js, React, TypeScript, ESLint | App framework and tooling | Package metadata to audit before distribution |
| Lucide React | Icons | Package metadata to audit before distribution |
| Zod | Reserved for later validation contracts | Package metadata to audit before distribution |
| Google Fonts: DM Sans, Space Grotesk | Web typography | External font service; self-host or review privacy requirements before production |
| Anthropic frontend-design | Reviewed skill reference | Apache-2.0 per upstream license |
| UI UX Pro Max | Reviewed skill reference | MIT per upstream license |

No third-party component source or proprietary design assets were copied.

See [SOURCE_INSTALLATION.md](SOURCE_INSTALLATION.md) for the complete external source and skill installation record. GitHub API license metadata is not a substitute for reviewing the license of code selected for use.
| Project skill: Anthropic frontend-design | Installed at `.agents/skills/frontend-design` | Apache-2.0 license copied with skill |
