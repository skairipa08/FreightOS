# Third-party inventory

Runtime and build packages are declared in `apps/web/package.json`; installed versions are locked in `pnpm-lock.yaml`. Verify each installed package's bundled license before distribution.

| Dependency/reference | Use | License status |
|---|---|---|
| Next.js, React, ESLint, Zod | Framework, tooling and demo validation | MIT package metadata |
| TypeScript | Type checking | Apache-2.0 package metadata |
| Lucide React | Icons | ISC package metadata |
| Tailwind CSS, @tailwindcss/postcss | Web styles | MIT; check bundled transitive notices before distribution |
| @radix-ui/react-dialog | Accessible dialog primitive | MIT package metadata |
| TanStack React Table, Motion, Turborepo, Playwright, axe-core | Table, motion, build and tests | MIT package metadata |
| Fontsource: DM Sans, Space Grotesk | Locally hosted web typography | OFL-1.1 font metadata; no Google Fonts runtime request |
| clsx, tailwind-merge | UI class composition | MIT package metadata |
| Anthropic frontend-design | Reviewed skill reference | Apache-2.0 per upstream license |
| UI UX Pro Max | Reviewed skill reference | MIT per upstream license |

No third-party component source or proprietary design assets were copied.

`pnpm licenses list --json` was run on 8 December 2026; transitive packages include multiple SPDX categories. `pnpm audit --audit-level moderate` reported no known vulnerabilities. These checks do not replace a release-specific notice and dependency review. The nine project skills and 44 sparse source checkouts remain references; no code was imported from those checkouts.

Sprint 02 introduced no new runtime library or external image asset. The SVG corridor and layout code are authored in this repository. Actual demo screenshots are local project output, not third-party media. Motion and Lucide remain the only source families used for the new interactive presentation. No code was copied from the 44 local reference repositories. MapLibre and third-party tile data were deliberately not added; geographic data attribution therefore does not apply to the current schematic.

See [SOURCE_INSTALLATION.md](SOURCE_INSTALLATION.md) for the complete external source and skill installation record. GitHub API license metadata is not a substitute for reviewing the license of code selected for use.
