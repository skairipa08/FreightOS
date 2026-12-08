# Architecture

The current repository is a pnpm workspace with one Next.js App Router app. Server rendered marketing routes and a client-side demo workspace share typed sample freight records. Demo mutations persist to localStorage. No network service or authentication is represented.

Planned evolution: add a modular NestJS API with PostgreSQL/PostGIS, OpenAPI contracts, and shared packages for types, validation, business logic, API client, i18n and design tokens. Add Redis and WebSockets only with a demonstrated need. Mobile and desktop are later phases.

Deviation from the suggested tree: empty API and package shells were omitted to avoid implying implemented contracts. CSS tokens remain in the web app until cross-platform contracts stabilize.
