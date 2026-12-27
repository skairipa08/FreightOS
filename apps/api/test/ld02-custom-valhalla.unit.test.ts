import assert from 'node:assert/strict';
import test from 'node:test';
import { tollChargeEventSchema } from '@freightos/contracts';
import { CustomRoutingAdapter, RoutingProviderError, buildTruckRouteProfile } from '@freightos/routing';
import type { AdapterRouteLegInput } from '@freightos/routing';
import type { ResilientHttpClient } from '../src/live-data/http-client';
import { fetchValhallaReleaseSnapshot } from '../src/live-data/providers';

const SAMPLE_LEG_INPUT: AdapterRouteLegInput = {
  origin: {
    id: null,
    kind: 'CITY_COUNTRY',
    source: 'LOCAL_OSM',
    precision: 'CITY_APPROXIMATE',
    geocodingProvider: 'CUSTOM',
    verificationStatus: 'APPROXIMATE',
    updatedAt: null,
    countryCode: 'TR',
    city: 'İstanbul',
    postalCode: null,
    timeZone: 'Europe/Istanbul',
    confidence: 0.75,
    originalAddress: 'İstanbul',
    normalizedAddress: 'İstanbul, TR',
    lat: 41.0082,
    lng: 28.9784,
    gateLat: null,
    gateLng: null,
    gateOperationalOffsetM: null,
    doorToDoorVerified: false,
    approximateWarning: true,
    alternatives: [],
  },
  destination: {
    id: null,
    kind: 'CITY_COUNTRY',
    source: 'LOCAL_OSM',
    precision: 'CITY_APPROXIMATE',
    geocodingProvider: 'CUSTOM',
    verificationStatus: 'APPROXIMATE',
    updatedAt: null,
    countryCode: 'TR',
    city: 'Kocaeli',
    postalCode: null,
    timeZone: 'Europe/Istanbul',
    confidence: 0.75,
    originalAddress: 'Kocaeli',
    normalizedAddress: 'Kocaeli, TR',
    lat: 40.7654,
    lng: 29.9408,
    gateLat: null,
    gateLng: null,
    gateOperationalOffsetM: null,
    doorToDoorVerified: false,
    approximateWarning: true,
    alternatives: [],
  },
  profile: buildTruckRouteProfile({
    vehicleType: 'TRACTOR',
    tractorCurbKg: 8000,
    trailerCurbKg: 7000,
    totalHeightMm: 4000,
    totalWidthMm: 2550,
    totalLengthMm: 16500,
    wheelbaseMm: 3800,
    axleCount: 5,
    axleLoadsKg: [7500, 10500, 7500, 7250, 7250],
    technicalMaxCombinationKg: 40000,
    payloadKg: 25000,
    euroClass: 'EURO_6',
    fuelEnergyType: 'DIESEL',
  }),
  departureAtIso: '2026-12-21T09:00:00+03:00',
  objectives: ['FASTEST'],
  includeTraffic: false,
  avoidTolls: false,
  avoidFerry: true,
  avoidCountries: [],
  currency: 'TRY',
};

test('LD-02 CustomRoutingAdapter sends bearer auth, disables redirects, and parses health/provenance', async () => {
  const seen: Array<{ url: string; method?: string; redirect?: string; auth?: string | null }> = [];
  const adapter = new CustomRoutingAdapter({
    baseUrl: 'http://127.0.0.1:8077/',
    apiKey: 'secret-token-value',
    allowInsecureLoopback: true,
    fetcher: async (input, init) => {
      const headers = new Headers(init?.headers);
      seen.push({
        url: String(input),
        method: init?.method,
        redirect: init?.redirect,
        auth: headers.get('authorization'),
      });
      if (String(input).endsWith('/health')) {
        return new Response(
          JSON.stringify({
            status: 'ok',
            localTilesReady: true,
            engineVersion: '3.9.3',
            datasetId: 'marmara-20261220-a1a01197',
            region: 'marmara',
            tileCount: 12,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          activePointer: { datasetId: 'marmara-20261220-a1a01197' },
          previousPointer: null,
          rollbackAvailable: false,
          manifest: { license: 'ODbL-1.0' },
          tollArchiveAttached: false,
          restrictionCsvAttached: false,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    },
  });

  const health = await adapter.health();
  assert.equal(health.localTilesReady, true);
  assert.equal(health.datasetId, 'marmara-20261220-a1a01197');

  const prov = await adapter.provenance();
  assert.equal(prov.manifest.license, 'ODbL-1.0');
  assert.equal(seen[0]?.url, 'http://127.0.0.1:8077/health');
  assert.equal(seen[0]?.redirect, 'error');
  assert.equal(seen[1]?.url, 'http://127.0.0.1:8077/provenance');
  assert.equal(seen[1]?.auth, 'Bearer secret-token-value');
  assert.equal(seen[1]?.redirect, 'error');
});

test('LD-02 CustomRoutingAdapter rejects HTTP 422 as non-retryable DATA_COVERAGE_UNAVAILABLE (no straight-line fallback)', async () => {
  const adapter = new CustomRoutingAdapter({
    baseUrl: 'http://127.0.0.1:8077',
    allowInsecureLoopback: true,
    fetcher: async () =>
      new Response(JSON.stringify({ error: 'OUTSIDE_COVERAGE' }), {
        status: 422,
        headers: { 'Content-Type': 'application/json' },
      }),
  });

  await assert.rejects(
    () => adapter.calculateTruckLeg(SAMPLE_LEG_INPUT, new AbortController().signal),
    (err: unknown) => {
      assert.ok(err instanceof RoutingProviderError);
      assert.equal(err.code, 'DATA_COVERAGE_UNAVAILABLE');
      assert.equal(err.retryable, false);
      assert.equal(err.httpStatus, 422);
      assert.match(err.message, /OUTSIDE_COVERAGE/);
      return true;
    },
  );
});

test('LD-02 CustomRoutingAdapter rejects empty alternatives and malformed geometry', async () => {
  const emptyAdapter = new CustomRoutingAdapter({
    baseUrl: 'http://127.0.0.1:8077',
    allowInsecureLoopback: true,
    fetcher: async () =>
      new Response(
        JSON.stringify({
          providerId: 'CUSTOM',
          providerVersion: 'valhalla-3.9.3:test',
          dataSourceKind: 'LIVE_PROVIDER',
          alternatives: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
  });

  await assert.rejects(
    () => emptyAdapter.calculateTruckLeg(SAMPLE_LEG_INPUT, new AbortController().signal),
    (err: unknown) => err instanceof RoutingProviderError && err.code === 'DATA_COVERAGE_UNAVAILABLE',
  );

  const badGeomAdapter = new CustomRoutingAdapter({
    baseUrl: 'http://127.0.0.1:8077',
    allowInsecureLoopback: true,
    fetcher: async () =>
      new Response(
        JSON.stringify({
          providerId: 'CUSTOM',
          providerVersion: 'valhalla-3.9.3:test',
          dataSourceKind: 'LIVE_PROVIDER',
          alternatives: [
            {
              providerRouteId: 'bad',
              label: 'Bad',
              distanceKm: 100,
              drivingMinutes: 60,
              geometry: [[28.97, 41.0]],
              segments: [],
              countryStats: [],
              tollEvents: [],
              restrictionSignals: [],
              checkedDimensions: [],
              warnings: [],
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
  });

  await assert.rejects(
    () => badGeomAdapter.calculateTruckLeg(SAMPLE_LEG_INPUT, new AbortController().signal),
    (err: unknown) => err instanceof RoutingProviderError && err.code === 'UPSTREAM_ERROR',
  );
});

test('CustomRoutingAdapter normalizes live Valhalla taxBasis INCLUSIVE to GROSS and preserves contract semantics', async () => {
  const baseEvent = {
    chargeEventId: 'fp|TR_O4_ANADOLU|s0|ÇAMLICA|AKINCI|4|2026-12-26T08:00:00+03:00',
    chargeKey: 'TR_O4_ANADOLU|s0|ÇAMLICA|AKINCI|4',
    country: 'TR',
    operator: 'KGM',
    chargeType: 'DISTANCE_TOLL',
    segmentId: 'TR_O4_ANADOLU#s0:ÇAMLICA->AKINCI',
    crossingAt: '2026-12-26T08:00:00+03:00',
    vehicleClass: '4',
    amount: '1727.00',
    currency: 'TRY',
    normalizedAmount: null,
    normalizedCurrency: 'TRY',
    tariffVersion: '2026-01-01',
    source: 'KGM_2026_OFFICIAL_PDF',
    calculatedAt: '2026-12-25T13:45:00.000Z',
    coverageStatus: 'VERIFIED_PRICED',
    vignetteOwnership: 'NOT_APPLICABLE',
    vignetteValidityWindow: null,
    additionalCashOutflow: null,
    accountingAllocatedAmount: null,
    isParentSummary: false,
    manualOverride: null,
  };
  const adapter = new CustomRoutingAdapter({
    baseUrl: 'https://routing.example.test',
    fetcher: async () =>
      new Response(
        JSON.stringify({
          providerId: 'CUSTOM',
          providerVersion: 'valhalla-3.9.3:turkey-probe-a1a01197',
          dataSourceKind: 'LIVE_PROVIDER',
          alternatives: [
            {
              providerRouteId: 'tr-valhalla-1',
              label: 'Turkey Valhalla · 1 (FASTEST, 32.6t)',
              distanceKm: 521.34,
              drivingMinutes: 311.58,
              geometry: [[28.975872, 41.006381], [32.85405, 39.920776]],
              segments: [],
              countryStats: [],
              tollEvents: [
                { ...baseEvent, chargeType: 'BRIDGE', taxBasis: 'INCLUSIVE' },
                { ...baseEvent, chargeEventId: 'ev-excl', taxBasis: 'EXCLUSIVE' },
                { ...baseEvent, chargeEventId: 'ev-exempt', taxBasis: 'EXEMPT' },
                { ...baseEvent, chargeEventId: 'ev-net', taxBasis: 'NET' },
                { ...baseEvent, chargeEventId: 'ev-unk', taxBasis: 'UNRECOGNIZED' },
              ],
              restrictionSignals: [],
              checkedDimensions: [],
              warnings: ['TOLL_COVERAGE_PARTIAL'],
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
  });

  const res = await adapter.calculateTruckLeg(SAMPLE_LEG_INPUT, new AbortController().signal);
  const events = res.alternatives[0]!.tollEvents;
  assert.deepEqual(
    events.map((ev) => ev.taxBasis),
    ['GROSS', 'NET', 'EXEMPT', 'NET', 'UNKNOWN'],
  );
  for (const ev of events) {
    assert.doesNotThrow(() => tollChargeEventSchema.parse(ev));
  }
});

test('LD-02 fetchValhallaReleaseSnapshot strictly requires JSON localTilesReady=true', async () => {
  const makeClient = (healthBody: string) =>
    ({
      async request(req: { url: string }) {
        if (req.url.includes('api.github.com')) {
          return {
            status: 200,
            headers: new Headers(),
            body: Buffer.from(
              JSON.stringify({
                tag_name: '3.9.3',
                published_at: '2026-11-17T08:27:41Z',
                html_url: 'https://github.com/valhalla/valhalla/releases/tag/3.9.3',
              }),
            ),
            sha256: 'abc123',
            durationMs: 12,
            finalUrl: req.url,
          };
        }
        return {
          status: 200,
          headers: new Headers(),
          body: Buffer.from(healthBody),
          sha256: 'def456',
          durationMs: 4,
          finalUrl: req.url,
        };
      },
    }) as unknown as ResilientHttpClient;

  // Non-JSON 200 HTML must NOT mark tiles ready
  const htmlProbe = await fetchValhallaReleaseSnapshot(
    makeClient('<html>OK</html>'),
    'http://127.0.0.1:8077',
    3000,
    0,
  );
  assert.equal(htmlProbe.snapshot.localTilesReady, false);

  // Valid Valhalla gateway health JSON marks tiles ready & records provenance
  const validProbe = await fetchValhallaReleaseSnapshot(
    makeClient(
      JSON.stringify({
        status: 'ok',
        localTilesReady: true,
        engineVersion: '3.9.3',
        datasetId: 'marmara-20261220-a1a01197',
        region: 'marmara',
        tileCount: 8,
        osmMd5: 'a1a0119710114b7ca5b20ec9da4b2c0d',
        osmMd5Verified: true,
        tollArchiveAttached: false,
        odblAttribution: '© OpenStreetMap contributors',
      }),
    ),
    'http://127.0.0.1:8077',
    3000,
    0,
  );
  assert.equal(validProbe.snapshot.localTilesReady, true);
  assert.equal(validProbe.snapshot.artifactName, 'marmara-20261220-a1a01197');
  assert.equal(validProbe.snapshot.checksumMd5, 'a1a0119710114b7ca5b20ec9da4b2c0d');
  assert.equal(validProbe.snapshot.region, 'europe/turkey:marmara');
  assert.equal(validProbe.gatewayHealth?.tileCount, 8);
});
