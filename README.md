# FreightOS

An early web prototype for European road freight operations. All operational records are demonstration data stored in the browser. FreightOS is a provisional codename.

## Run locally

```powershell
cd D:\FreightOS
$env:NODE_OPTIONS='--use-system-ca'
pnpm install
pnpm dev
```

Open `http://localhost:3000`. Run `pnpm typecheck`, `pnpm lint`, and `pnpm build` for checks. The system CA option is needed in this environment for npm registry access.

## Structure

- `apps/web` — Next.js App Router marketing site and demo workspace.
- `docs` — product, architecture, roadmap, decisions, status, license and change history.
- `packages` and `apps/api` are deferred until stable shared contracts and backend requirements emerge.

No production authentication, backend, GPS, pricing or contact capture is connected.
