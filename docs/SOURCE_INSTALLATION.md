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

## Backend & Engineering Skill Expansion (2026-12-11)

Sprint 08 ve sonraki backend geliştirmelerine hazırlık amacıyla, kullanıcı onayıyla 6 ek GitHub deposu sığ klon (`git clone --depth 1 --single-branch`) olarak `.agents/sources/` altına indirildi ve seçilen 19 harici skill ile 1 FreightOS yerel skill'i `.agents/skills/` altına eklendi (toplam: **50 kaynak repo**, **29 proje skill'i**).

### İndirilen Kaynak Depolar ve Sabit Commit SHA Değerleri

| Kaynak Repo | Yerel Dizin (`.agents/sources/`) | Commit SHA | Lisans | Seçilen Skill'ler (`.agents/skills/`) |
|---|---|---|---|---|
| `obra/superpowers` | `obra--superpowers` | `22f0b463e7a5e579904dd6211a520321035526f7` | MIT | `test-driven-development`, `systematic-debugging`, `requesting-code-review`, `receiving-code-review`, `verification-before-completion` |
| `nestjs/agent-skills` | `nestjs--agent-skills` | `5e70f0b0b142d79a3da6004b0e6fd09fb8c260d9` | MIT | `nestjs`, `nestjs-auth`, `nestjs-data`, `nestjs-feature`, `nestjs-production`, `nestjs-testing` |
| `prisma/skills` | `prisma--skills` | `8bc720f16102b3acce16e789c027f19b26492e87` | MIT | `prisma-client-api` |
| `supabase/agent-skills` | `supabase--agent-skills` | `c9be0e931b7930f7d02126d04774d904c381e7d7` | MIT | `supabase-postgres-best-practices` |
| `addyosmani/agent-skills` | `addyosmani--agent-skills` | `57d90c8b288b6d87787e6451f24af6e095ef4488` | MIT | `api-and-interface-design`, `security-and-hardening`, `performance-optimization`, `code-review-and-quality`, `observability-and-instrumentation` |
| `microsoft/playwright-cli` | `microsoft--playwright-cli` | `9d4d8e9a9070b2cb3438e64477b2f2674f52bce0` | Apache-2.0 | `playwright-cli` |

Ek olarak proje içi yerel standart olarak `.agents/skills/freightos-algorithm-engineering/SKILL.md` (MIT, FreightOS) oluşturuldu.

### Yeniden Kurulum (`.agents/sources/` Git Dışı Olduğundan)

```powershell
git clone --depth 1 --single-branch https://github.com/obra/superpowers.git .agents/sources/obra--superpowers
git clone --depth 1 --single-branch https://github.com/nestjs/agent-skills.git .agents/sources/nestjs--agent-skills
git clone --depth 1 --single-branch https://github.com/prisma/skills.git .agents/sources/prisma--skills
git clone --depth 1 --single-branch https://github.com/supabase/agent-skills.git .agents/sources/supabase--agent-skills
git clone --depth 1 --single-branch https://github.com/addyosmani/agent-skills.git .agents/sources/addyosmani--agent-skills
git clone --depth 1 --single-branch https://github.com/microsoft/playwright-cli.git .agents/sources/microsoft--playwright-cli
```

Hiçbir kurulum scripti, Claude/Cursor hook'u, MCP sunucusu veya `@playwright/cli` paketi çalıştırılmadı ya da kurulmadı. Ayrıntılar için [SKILL_INVENTORY.md](SKILL_INVENTORY.md) dosyasına bakın.
