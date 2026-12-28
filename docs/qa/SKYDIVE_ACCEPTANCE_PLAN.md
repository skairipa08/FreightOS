# Skydive · 40-minute manual acceptance

Use a fresh isolated Windows pilot with PostgreSQL 17 and PostGIS. Run pnpm pilot:setup once in a clean checkout after frozen installation. Start START_FREIGHTOS.cmd and check /api/v1/ready on localhost:3000. Keep development and test databases separate. Use only the locally generated DEV_SEED_PASSWORD. Never attach it, cookies, GPS, tokens or raw documents to evidence.

North accounts use @north.example.test with owner, admin, dispatch, driver, accountant and viewer local parts. South uses owner@south.example.test. Admin is organization-scoped. North is the intended carrier and South the shipper. Seed does not authorize marketplace participation, confer business verification, accept legal terms or grant platform access. Preflight approved pilot access and synthetic transaction fixtures before timing. Record BLOCKED for unmet prerequisites.

|Minutes|Action|Expected|
|---|---|---|
0–4|Open separate browser profiles. Log in as the two owners at /login and select organizations at /private-workspace.|Each sees only their organization. Confirm candidate revision and language.|
4–10|South posts synthetic SKY-01 Bursa to Ankara, 8 t pallets, pickup tomorrow. North bids EUR 950. Compare and accept once. Retry acceptance.|One winning bid, one booking. Private records remain scoped. No manual distance or invented route.|
10–15|Dispatch assigns a compatible vehicle and linked driver. Inspect route, fuel, tolls and deadlines.|Missing evidence remains unavailable. No unsupported profit, confirmed ETA or navigation claim.|
15–20|Driver opens assigned work at phone width. Try an unassigned trip. Disconnect, retry, revoke access and refresh.|Only assigned tasks. No false offline success, duplicate event or further authorized writes after revocation.|
20–25|Upload synthetic delivery evidence on a separate authorized trip. Try download before scan, after clean scan and after revocation.|Quarantine enforced. Only authorized clean content accessible. No regulated signature.|
25–31|Use an authorized finance writer to record EUR 950 gross and EUR 400 paid without tax adjustments. Accountant reads overview and attempts profile creation. Viewer opens finance.|EUR 550 outstanding. Verify currency and gross/net labels. Accountant write denied. Viewer denied.|
31–35|Switch organizations and attempt access to the other company’s private invoice. Check org admin versus platform dashboard.|Foreign record concealed. No platform privilege from org admin.|
35–40|Toggle TR/EN and themes. Tab through pricing and document dialogs at desktop and 390 px. Sign out and revisit private URL.|No clipping or lost focus. No real checkout. Reauthentication required.|

Record revision, elapsed time, role, browser, steps, expected and observed result and redacted evidence per case. Stop on cross-tenant disclosure or incorrect balances. A blocked case prevents sign-off. Public /app demo is separate from authenticated ledger evidence.

Reset by signing out, running STOP_FREIGHTOS.cmd in this checkout and provisioning a fresh isolated checkout on unused pilot ports. Preserve previous data for review. Never reseed an existing development database or reuse shared clusters. For recovery testing use a migrated seven-account freightos_test fixture and pnpm pilot:drill with port 55434 free.
