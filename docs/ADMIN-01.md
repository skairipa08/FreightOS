# ADMIN-01 · Command Center and Freight Intelligence v1

**Draft · incomplete · release gates unchanged.** The terminal reports observations from one authorized FreightOS organization. It cannot measure Turkish market share or total national freight. No external analytics, commercial navigation, telemetry or paid service is enabled.

## Access and preview

Open `/admin` after signing in and completing the existing security challenge. The server verifies membership, team permission, the platform allowlist, a verified active account, a valid matching session and fresh elevation in the transaction. Send the existing session cookie and X-Organization-Id. Read and review events commit with their operations. Organization selection confers no new access. The unauthenticated shell exposes only the access instructions and an explicit `/admin?demo=1` link. Synthetic mode makes no business API requests and does not persist records. Only the panel split is saved.

Apply `pnpm db:migrate` to PostgreSQL with PostGIS already installed. Build with FREIGHTOS_API_URL set to the isolated loopback API origin. For this worktree use web 35780, API 35781 and database 55781. Keep credentials outside Git. No demo user receives platform grants automatically.

## Dataset and contracts

- GET `/api/v1/admin/overview?period=month&purpose=monitor` returns the institution's operational totals, redacted security activity, fleet counts, provider measurements, ledger sums, historical reconciliation summaries and freight cells. Period supports day, week, month and year, in UTC. The UI uses monthly cohorts. Operational counters are all-time and independent of FIE filters.
- `purpose=export` rechecks authorization and audits the read. Only grouped data is returned. The browser applies the active filters, quotes values and neutralizes spreadsheet formula prefixes in a UTF-8 semicolon CSV. POST `/api/v1/admin/workbook` takes the monthly filters city, product, vehicle, month and q. It re-authorizes, records access and uses the existing sanitized XLSX writer. No workbook macros or raw identifiers.
- POST `/api/v1/admin/dictionary` accepts a category and reviewed canonical product. Tenant-local exact category mappings precede Turkish title/category rules. Same-value retries preserve the dictionary revision. Corrections reclassify history on read. Never enter customer identifiers. Source text remains on the original listing.
- `fie_publication_v1` upserts one row per published listing and removes it on withdrawal of publication or deletion. The feature view retains no names, descriptions, plates or precise coordinates. Source deletes remove contributions through the foreign key or live joins. The observation window starts 35 calendar months before the current month. This is a visibility window. Physical retention follows source deletion. Dictionary entries cascade with tenant deletion.
- `fie_features_v1` uses listing identity, current revision, first offer, distinct bidders and earliest confirmed match. Trip loading start is not proof of pickup. Delivery requires all joined legs to be delivered. Cancellation time uses the last update of a cancelled listing. A listing may reach several stages. Never add stage counts. Independent reposts without a shared source key cannot be resolved safely.
- Groups include origin and destination countries and cities, product, vehicle, shipment mode, quote currency and publication bucket. Suppress groups below five listings. This is a listing count, not a guarantee of five independent shippers. Return at most 2,000 cells and flag truncation. Boundaries, suppressed cells and the current month imply partial coverage. Null weight is excluded from known kilograms. Quoted means and match minutes require five measurements. Quotes are not contracted or collected amounts. No FX conversion. Monetary sums use database decimals by currency. CPIE comparisons use the latest approved snapshot per trip and tax basis, independent of subsequent ledger edits.
- Forecasts require 12 consecutive visible closed monthly buckets with at least five observations each and no truncation. Use the last six months' mean. Each historical test fits only the preceding six months. MAE is the mean absolute out-of-sample error in listings, not a confidence interval. Unobserved periods cannot be inferred as zero. Arcs connect province display anchors and have no distance semantics. Road outlines are for context only.

## Coverage matrix

| Area | Implemented | Remaining |
|---|---|---|
| Overview | Tenant KPIs, search across freight fields, saved split, 60-second refresh | Cross-organization rollups, multi-window synchronization |
| Operations | Province drill-down, zoom, pan, fullscreen, intensity and flow layers, fleet classes and availability | Purpose-authorized GPS, vehicle clustering, replay, live road itineraries and stops |
| Logistics | City directions, FTL/LTL, corridor ranks | Districts, OSBs, ports, returns, capacity, environmental and toll layers |
| Marketplace | Listings, offers, cohort conversion and cancellations | Moderation, dispute workflow and accepted-price series |
| Users | Members, drivers, verification review counts | Segments, subscription and lifecycle actions |
| Finance | Non-reversed trip ledger totals by kind and currency | MRR, ARR, churn, GMV, collection and pilot economics |
| CPIE | Approved cost comparison, profit and absolute error | Calibration actions, empty distance and return economics |
| Security | MFA, role checks, audit kinds and timestamps | Session management, quarantine and incident triage |
| Support | Trust request status counts | Dedicated tickets, feedback and acceptance funnel |
| Infrastructure | Routing status, latency and metered costs | Queue, storage, backup and host telemetry |
| Product | Environment and live-data gate readout | Flag changes and roadmap controls |
| FIE | Incremental publication index, query-time rollups, correction, monthly matrix, YoY, backtesting, CSV and XLSX | Materialized incremental rollups, event history, additional dimensions, rate indices, anomaly detection, prediction intervals and external adapters |

Screenshots are local synthetic captures. No approved visual baseline was changed. See [progress and validation](ADMIN-01-REPORT.md).
