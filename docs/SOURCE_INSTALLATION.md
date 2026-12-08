# External source installation

The 44 GitHub repositories named in the original brief were fetched as shallow, sparse source checkouts under `.agents/sources/` on 2026-12-08. This includes `Leonxlnx/taste-skill`, which was fetched first. The remaining 43 fetches succeeded; see `.agents/source-fetch-result.json`. Sparse checkouts contain repository root files, with additional skill files checked out where needed. They are references, not application dependencies or executed software.

Project-level Codex skills installed in `.agents/skills/`:

| Skill | Source | Installation |
|---|---|---|
| frontend-design | anthropics/skills | Skill directory and Apache-2.0 license |
| ui-ux-pro-max | nextlevelbuilder/ui-ux-pro-max-skill | Skill directory; MIT repository |
| impeccable | pbakaus/impeccable | Codex skill directory and Apache-2.0 license; CLI not executed |
| design-taste-frontend | Leonxlnx/taste-skill | Codex adaptation; Claude Stop hook omitted; full source checkout retained, MIT |
| animate | emilkowalski/skills | Skill directory; MIT repository |
| interface-design | dammyjay93/interface-design | Skill directory; MIT repository |
| fixing-motion-performance | ibelick/skills | Skill directory; MIT repository |
| react-best-practices | vercel-labs/agent-skills | Skill directory; MIT skill |
| web-design-guidelines | vercel-labs/agent-skills | Skill directory; repository license requires further review |

`openai/skills` and `vercel-labs/skills` were fetched as references. Their large catalogs were not activated wholesale because many skills target unrelated workflows or services. `VoltAgent/awesome-design-md` is a resource catalog, not a Codex skill.

Component, visualization, animation and test repositories were fetched as references. They were **not** added to `apps/web/package.json` merely because they appeared in the brief. `lucide-react` is already an application dependency. Unused libraries, including Three.js, deck.gl, MapLibre, GSAP, Storybook and Playwright, remain uninstalled in the application. Some GitHub API license results are `NOASSERTION` or `unknown`; these require repository-level license review before importing code. No third-party install scripts were executed.

Source metadata and GitHub API license responses are recorded in `.agents/all-source-audit.json`. Sparse checkouts have their own `.git` metadata and are excluded from the project `.gitignore` to avoid accidentally committing external repositories.
