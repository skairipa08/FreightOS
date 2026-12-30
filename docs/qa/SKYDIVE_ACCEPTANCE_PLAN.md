# Skydive · 40-minute manual acceptance

For PR #91 including recovery 8cee9a8, launcher fd574c9, routing e82ec55, language d3e60ca and admin 9bf4834 and FX replay 1637351, record the exact checked-out SHA, protected check URLs and reviewer decision before starting the clock. Recheck on every subsequent integrated revision. Keep production NO-GO.

- During account setup choose English on pricing, reload and verify the first request uses English. Switch to Turkish and retry a denied action. Confirm localized text and a stable error code.
- During analytics acceptance change currency and segment. Return to the previous segment before its replacement loads and confirm CSV stays disabled until the new response arrives. Verify CSV is disabled during loading and incomplete custom periods. Compare the final downloaded month and totals against the selected ledger. Check that accepting a plan never creates a payment.
- During marketplace acceptance filter by pickup city, destination, date, category, vehicle, weight and currency-qualified price. Exclude an incompatible vehicle and restore the match. Check that only confirmed parties see private addresses.
- During route acceptance verify PMTiles byte ranges (206) on the Düzce–Sakarya archive. With authorized OSM data on 127.0.0.1 port 18077, check both legs, ETA and partial toll coverage. Treat missing trust evidence as unavailable. Do not use this for navigation. Check stop-sharing and a second device before recording GPS acceptance.

Use a fresh isolated Windows pilot with PostgreSQL 17 and PostGIS. Run pnpm pilot:setup once in a clean checkout after frozen installation. Start START_FREIGHTOS.cmd and check /api/v1/ready on localhost:3000. Keep development and test databases separate. Use only the locally generated DEV_SEED_PASSWORD. Never attach it, cookies, GPS, tokens or raw documents to evidence.

After launcher startup, run `node scripts/skydive-fixtures.cjs` from the isolated checkout. It starts a temporary loopback API using the pilot database and signs in as each fixture owner. It configures the synthetic North carrier and South shipper profiles, creates a private planned trip SKY-02, a separate EUR 950 receivable with one EUR 400 mock payment, and a synthetic PDF waybill linked to the trip. Missing scan service means quarantine. Repeat only on an unchanged fixture. Stop and use a fresh checkout if records drift. The command rejects external scanner hosts. No pilot grant, verification, consent, regulated signature or payment processing is included.

Only on the synthetic pilot, use the existing README procedure to enable the two test organizations after profile setup. Never enable a real organization for this exercise.

```
pnpm marketplace:pilot f205b777-cde0-415d-a19d-94c6635d7b4a enable
pnpm marketplace:pilot 8248ba82-a90a-47b7-8fd2-de8ce82159c2 enable
```

Before manual testing, set OUT_DIR to an ignored subdirectory of .artifacts/test-results and run `node --env-file=.env scripts/exhaustive-functional-qa.mjs`. Check failures and blocked cases separately. Allow the login rate window to expire between repeated runs. Keep account passwords and driver links out of reports.

North accounts use @north.example.test with owner, admin, dispatch, driver, accountant and viewer local parts. South uses owner@south.example.test. Admin is organization-scoped. North is the intended carrier and South the shipper. Seed does not authorize marketplace participation, confer business verification, accept legal terms or grant platform access. Preflight approved pilot access and synthetic transaction fixtures before timing. Record BLOCKED for unmet prerequisites.

|Minutes|Action|Expected|
|---|---|---|
0–4|Open separate browser profiles. Log in as the two owners at /login and select organizations at /private-workspace.|Each sees only their organization. Confirm candidate revision and language.|
4–10|South posts synthetic SKY-01 Bursa to Ankara, 8 t pallets, pickup tomorrow. North bids EUR 950. Compare and accept once. Retry acceptance.|One winning bid, one booking. Private records remain scoped. No manual distance or invented route.|
10–15|Dispatch assigns a compatible vehicle and linked driver. Inspect route, fuel, tolls and deadlines.|Missing evidence remains unavailable. No unsupported profit, confirmed ETA or navigation claim.|
15–20|Driver opens assigned work at phone width. Try an unassigned trip. Disconnect, retry, revoke access and refresh.|Only assigned tasks. No false offline success, duplicate event or further authorized writes after revocation.|
20–25|Upload synthetic delivery evidence on a separate authorized trip. Try download before scan, after clean scan and after revocation.|Quarantine enforced. Only authorized clean content accessible. No regulated signature.|
25–31|Read SKY-02, EUR 950 invoiced and EUR 400 paid. Do not post the payment twice. Accountant reads overview and attempts profile creation. Viewer opens finance.|EUR 550 outstanding. Verify currency and gross/net labels. Accountant write denied. Viewer denied.|
31–35|Switch organizations and attempt access to the other company’s private invoice. Check org admin versus platform dashboard.|Foreign record concealed. No platform privilege from org admin.|
35–40|Toggle TR/EN and themes. Tab through pricing and document dialogs at desktop and 390 px. Sign out and revisit private URL.|No clipping or lost focus. No real checkout. Reauthentication required.|

Record revision, elapsed time, role, browser, steps, expected and observed result and redacted evidence per case. Stop on cross-tenant disclosure or incorrect balances. A blocked case prevents sign-off. Public /app demo is separate from authenticated ledger evidence.

Disable the synthetic grants using the same commands with `disable` when the exercise ends. Reset by signing out, running STOP_FREIGHTOS.cmd in this checkout and provisioning a fresh isolated checkout on unused pilot ports. Preserve previous data for review. Never reseed an existing development database or reuse shared clusters. For recovery testing use a migrated seven-account freightos_test fixture and pnpm pilot:drill with port 55434 free.
