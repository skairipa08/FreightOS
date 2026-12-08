# FreightOS

An early web prototype for European road freight operations. All operational records are demonstration data stored in the browser. FreightOS is a provisional codename.

## Run locally

```powershell
cd D:\FreightOS
$env:NODE_OPTIONS='--use-system-ca'
pnpm install
pnpm dev
```

Open `http://localhost:3000`. Run `pnpm typecheck`, `pnpm lint`, `pnpm build`, and then `pnpm test:e2e` for checks. Playwright starts the built app on port 3101; install Chromium with `pnpm exec playwright install chromium` once. The system CA option is needed in this environment for npm registry access.

## Structure

- `apps/web` — Next.js App Router marketing site and modular demo workspace.
- `packages/design-tokens` — shared visual values used by the web app.
- `tests/e2e` — Playwright browser and accessibility checks.
- `docs` — product, architecture, roadmap, decisions, status, license and change history.
Other shared packages and `apps/api` are deferred until stable shared contracts and backend requirements emerge. Turborepo orchestrates workspace tasks.

No production authentication, backend, GPS, pricing or contact capture is connected.
