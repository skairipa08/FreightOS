# Marmara pilot

Run on one machine with a single API process. Use Python 3.12+ and install
`pyvalhalla==3.9.3 duckdb==2.0.1 osmium` in an isolated environment.
On Windows use Python 3.14 for Valhalla and the existing extraction environment for osmium.
Set `$data` to an absolute private data directory. Keep it outside Git. The pilot
uses the local Marmara extract, the matching KGM SQLite archive at
`toll/tolls.sqlite` and optionally the İBB archive at `traffic/traffic.duckdb`.
Supply the matching private `restrictions/review.csv` with `osm_id` and
`rule_id` columns. The pilot excludes heavy vehicles on B15, FSM and AVR
candidates. Other candidate matches are review flags. Missing traces are rejected.
Use matching road and tariff vintages. An expired tariff yields incomplete coverage.

From the repository root, prepare a fresh dataset once.

```powershell
python infrastructure/marmara/build.py "$data/marmara.osm.pbf" "$data/graph12"
python infrastructure/marmara/places.py "$data/turkey.osm.pbf" "$data/graph12/places.json"
python infrastructure/marmara/roads.py "$data/marmara.osm.pbf"
python infrastructure/marmara/check.py $data
python infrastructure/marmara/gateway.py $data
```

The gateway listens only at 127.0.0.1 port 8077. Run the web app on the same
host as its local road layer. Do not publish the extract or generated files.
Set these API environment variables before starting FreightOS.

```ini
ROUTING_PRIMARY_PROVIDER=CUSTOM
CUSTOM_ROUTING_BASE_URL=http://127.0.0.1:8077
ROUTING_ALLOW_FIXTURE=false
ROUTING_MAX_RETRIES=0
ROUTING_TIMEOUT_MS=15000
```

- For a measured tractor and trailer configuration set PILOT_COMBINATION_MM to
  comma-separated organizationUUID:vehicleUUID:trailerUUID:lengthMm:widthMm:heightMm.
  Do not add the tractor and trailer lengths together. Record actual combined measurements.
- Set PILOT_DRIVER_LINKS to comma-separated organizationUUID:driverUUID:userUUID
  for existing organization members. Only link the actual assigned driver.
  On an in-transit trip, dispatch can save the Marmara route. The driver can
  share a foreground location over HTTPS or localhost. Dispatch sees the latest
  position only. Stop clears the session. After disconnection the server expires
  it after 90 seconds. No background tracking, trip history or cross-process replication.
- The trip view checks a single saved loaded leg against the local road network.
  Way matches are approximate. Remaining drive time excludes mandatory rest, service
  and future congestion. Do not use as truck navigation or proof of compliance.
- MET_NORWAY_CONTACT on the API enables coarse forecast queries with a public
  application contact. The external service receives rounded coordinates.
  TOMTOM_FREE_ONLY=1 and TOMTOM_FREE_KEY on the gateway enable optional sampled
  flow only with a dedicated confirmed free account and permitted use. No billing
  setup. At most 1000 attempts per UTC month per local dataset. The service receives
  a point on the remaining road geometry. Only a directed subpath match affects ETA.
  Without configuration, no calls are made. İBB historical cells are estimates
  based on departure hour and cannot establish live truck speed.
- Only resolved city centres or supplied coordinates are supported. Do not treat
  address input, ADR, ferry routes, special permits, toll gate candidates or missing
  restrictions as validated. Two-axle pricing requires wheelbase data. Unknown
  tolls remain incomplete. The local pilot cannot certify cheapest routes.
- To rerun the engine smoke test after the build, set MARMARA_LOCAL_TEST=1 and run
  `node --test --test-name-pattern=Marmara apps/api/dist/test/routing.unit.test.js`.
  The sample profile is for tests only. Set this flag only with a local gateway.
- Disable by removing the pilot environment settings and stopping the gateway.
  No database migration is required.

## TomTom truck comparison

For local evaluation only, enable Routing API on the dedicated free Traffic API
key. Both features share the same 1,000 request monthly limit. Use the loopback
CUSTOM endpoint above in development. Production API requests are disabled.
Only a manual comparison sends endpoint coordinates, departure and truck
parameters to TomTom. Blank gate fields resolve to local city centres.
Each request checks a single leg. Use the intended departure for that leg.
Addresses, waypoints, hazardous loads and special permits are unsupported.

The map marks non-truck sections in red. A ferry or any other-mode section
blocks the candidate. Incomplete mode coverage remains unknown. Truck mode
does not certify legal access. Toll counts do not establish the price.
Only server-issued, contiguous empty and loaded legs with checked axle weights
can prefill finance. City-only matching also requires the same user, vehicle,
payload, departure window and lane. Evidence expires within 15 minutes or at
departure. Unknown toll costs prevent profitability ranking. No navigation.
Run `python infrastructure/marmara/test_tomtom.py` for offline checks.
