# Architecture

The repository is a pnpm workspace orchestrated by Turborepo. `apps/web` is the only application. Server rendered marketing routes and a client-side demo workspace use typed sample freight records. The workspace delegates dashboard, marketplace, table, form and detail panel to feature components. `FreightRepository` isolates browser persistence behind a typed interface; it is not an API or a shared database.

Planned evolution: add a modular NestJS API with PostgreSQL/PostGIS, OpenAPI contracts, and shared packages for types, validation, business logic, API client, i18n and design tokens. Add Redis and WebSockets only with a demonstrated need. Mobile and desktop are later phases.

`packages/design-tokens` provides CSS custom properties. Platform-neutral token values can later be exported to React Native and Tauri without carrying web components. API, mobile, desktop and unused package shells remain deferred. GSAP, MapLibre, Deck.gl, ECharts and React Three Fiber require a validated user workflow, licensing and performance review before integration. MapLibre needs a licensed tile source; illustrative lines in the current UI are not routes.
