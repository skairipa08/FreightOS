# Passive observations | 2026-12-21

VERIFIED — Playwright Edge, clean context, DevTools Protocol Network.responseReceived. See evidence/online.json and trial.json. Only type, host, path without query, HTTP status, MIME, cache policy and selected source-map header checks retained. No bodies, identities, cookies or tokens.

- GET https://velocost.app/en/enterprise → 200 text/html, s-maxage=3600, stale-while-revalidate=31532400. Two CSS and twenty JS response events under /_next/static/chunks including Turbopack naming. Samples show public max-age=31536000 immutable. Event counts include repeats. INFERRED Next.js with Turbopack. UNKNOWN versions, actual edge hits, client state library and source map availability. No positive SourceMap header checks in this sample. T limits code analysis.
- VERIFIED No Fetch/XHR response captured in these windows. UNKNOWN business endpoint paths, methods, payload shapes, authorization, cache keys and retry semantics. D §5 describes self-hosted Supabase, Play billing and Firebase messaging. These are publisher statements.
- VERIFIED Reproduce in a fresh browser at F, wait for load plus 3 s, scroll first numeric input to center, replace fields in order using Ctrl+A, type and Tab, wait 650 ms per step. Inputs [vehicles, km/vehicle/month, L/100 km, TRY/L] and two result strings appear in obs. Repeat offline after load plus 4 s with fill, blur and 500 ms waits (trial.json). cdp.json is the earlier 200 ms run. reduced.json repeats with reduced motion. These arrays are observer format only.
- VERIFIED DOM values changed, both cost strings stayed fixed. online.png shows incomplete rendering despite DOM text. UNKNOWN hydration or environment failure. No valid response curve. route.png captures R independently. F sample dashboard illustrations provide no live API evidence.
- VERIFIED REA 6.7.0 checked via Codex registered stdio transport, initialize, tools/list (207), tools/call analyze_javascript_application on isolated local repro.cjs with minimal package manifest. Evidence ev_3610451ff93ea290f7b80c01a061b269f6c30f3ed78594da3818ca5c097a5e2d. This smoke test concerns the local harness only.

## RE-FIX-01 | REA transport check

VERIFIED — Codex registration enabled. Direct MCP stdio initialized REA 6.7.0 and listed 207 tools. Playwright Edge captured a clean public GET of F and its same-host static CSS/JS response metadata only. No account state, request parameters, headers, scripts or bodies retained. Response observation timestamps stand in for start times. Durations unavailable.

Replay REA inspect_web_network_capture with format har and absolute capture_path to evidence/re01-meta.har. SHA256 a068f876ebb9ec444b1c24d3eccc13f748596aa2ab9484614b2d9421b93cf559. Evidence ev_768c4646e2c952d153a6b8cdd68c2f272ab8e04904af5d750e5853ba3ca45359. REA normalized 23 records. All 23 reported HTTP 200. Seven JS records reported zero response body bytes in Playwright request sizes.

INFERRED — The status codes alone overstate what was verified about successful loading. UNKNOWN whether caching, transfer problems or rendering caused the static calculator output. The filtered HAR cannot establish application API absence or execution. No reverse engineering of protected code or account workflows.
