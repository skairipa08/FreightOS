#!/usr/bin/env node
/**
 * FreightOS Sprint 11 — Real Route & Toll Provider Validation Runner (12-Case Suite)
 *
 * Usage:
 *   node --env-file-if-exists=.env scripts/validate-routing-providers.cjs
 *   node --env-file-if-exists=.env scripts/validate-routing-providers.cjs --live
 *
 * Security rule: NEVER log or print API keys, tokens, or authorization headers.
 */

const fs = require('node:fs');
const path = require('node:path');

const CASES = [
  { id: 'C01_GEMLIK_GEBZE', label: 'Gemlik (Orhangazi) -> Gebze (Dilovası)', expectedCountries: ['TR'], checks: ['bridge_or_bay_options', 'truck_profile', 'toll_coverage'] },
  { id: 'C02_DUZCE_SAKARYA', label: 'Düzce -> Arifiye/Sakarya', expectedCountries: ['TR'], checks: ['highway_vs_d100', 'distance_accuracy'] },
  { id: 'C03_ISTANBUL_ANKARA', label: 'İstanbul (Hadımköy) -> Ankara (Sincan)', expectedCountries: ['TR'], checks: ['distance_toll', 'bridge_toll', 'rest_break_schedule'] },
  { id: 'C04_TR_DE', label: 'İstanbul (TR) -> München (DE)', expectedCountries: ['TR', 'BG', 'RS', 'HU', 'AT', 'DE'], checks: ['multi_country_tolls', 'vignette_dedup', 'eu561_aetr'] },
  { id: 'C05_SAME_CITY_TWO_FACILITIES', label: 'Gebze TOSB -> Gebze Dilovası Limanı', expectedCountries: ['TR'], checks: ['nonzero_gate_distance', 'door_to_door_offset'] },
  { id: 'C06_AXLE_WEIGHT_PROFILES', label: '40t 5-axle Tractor+Trailer vs 18t 2-axle Rigid', expectedCountries: ['TR'], checks: ['axle_count_param', 'gross_weight_param', 'toll_class_diff'] },
  { id: 'C07_BRIDGE_VS_NO_BRIDGE', label: 'Osmangazi Bridge vs Körfez D-100', expectedCountries: ['TR'], checks: ['distinct_alternatives', 'bridge_toll_delta'] },
  { id: 'C08_MISSING_TOLL_DATA', label: 'Missing toll data corridor (e.g. RS/unpriced)', expectedCountries: ['RS'], checks: ['no_zero_silent_fallback', 'partial_or_unavailable'] },
  { id: 'C09_RESTRICTED_ROUTE', label: '4.15m height / 44t gross / ADR tunnel restriction', expectedCountries: ['AT'], checks: ['restriction_violation_flagged'] },
  { id: 'C10_LOADED_VS_EMPTY_RETURN', label: 'Loaded outbound vs Empty return leg', expectedCountries: ['TR'], checks: ['separate_leg_payloads', 'no_double_counting'] },
  { id: 'C11_TARIFF_VALIDITY_BOUNDARY', label: 'RO TollRo >= 2026-10-01 / NL >= 2026-07-01 / AT night', expectedCountries: ['RO', 'AT'], checks: ['eta_tariff_transition', 'vignette_expiry_boundary'] },
  { id: 'C12_SHARED_TOLL_NO_DOUBLE_COUNT', label: 'Parent summary + child toll + repeated vignette', expectedCountries: ['HU', 'AT'], checks: ['double_count_check_passed', 'vignette_deduplicated'] },
];

const hasHere = Boolean(process.env.HERE_API_KEY && process.env.HERE_API_KEY.trim());
const hasPtv = Boolean(process.env.PTV_API_KEY && process.env.PTV_API_KEY.trim());
const hasCustom = Boolean(process.env.CUSTOM_ROUTING_BASE_URL && process.env.CUSTOM_ROUTING_BASE_URL.trim());
const liveRequested = process.argv.includes('--live');

const statusReport = {
  checkedAtUtc: new Date().toISOString(),
  providers: {
    HERE: hasHere ? 'CONFIGURED_NOT_LOGGED' : 'BLOCKED_EXTERNAL_PROVIDER',
    PTV_LOGISTICS: hasPtv ? 'CONFIGURED_NOT_LOGGED' : 'BLOCKED_EXTERNAL_PROVIDER',
    CUSTOM: hasCustom ? 'CONFIGURED_NOT_LOGGED' : 'BLOCKED_EXTERNAL_PROVIDER',
  },
  evaluationSuiteSize: CASES.length,
  cases: CASES,
};

if (!hasHere && !hasPtv && !hasCustom) {
  console.log(JSON.stringify({
    ...statusReport,
    status: 'BLOCKED_EXTERNAL_PROVIDER',
    message: 'No live HERE_API_KEY, PTV_API_KEY, or CUSTOM_ROUTING_BASE_URL is configured. Preserving BLOCKED_EXTERNAL_PROVIDER.',
    liveValidationCommands: [
      'HERE_API_KEY="<your-here-key>" node scripts/validate-routing-providers.cjs --live',
      'PTV_API_KEY="<your-ptv-key>" node scripts/validate-routing-providers.cjs --live',
      'pnpm --filter api test',
    ],
  }, null, 2));
  process.exit(0);
}

if (!liveRequested) {
  console.log(JSON.stringify({
    ...statusReport,
    status: 'READY_FOR_LIVE_SMOKE_WITH_FLAG',
    message: 'Provider key detected in environment (not printed). Re-run with --live to execute controlled smoke requests.',
  }, null, 2));
  process.exit(0);
}

async function runLiveSmoke() {
  const routingDist = path.resolve(__dirname, '../packages/routing/dist/index.js');
  if (!fs.existsSync(routingDist)) {
    throw new Error('Build @freightos/routing first: pnpm --filter @freightos/routing build');
  }
  const { HereRoutingAdapter, PtvRoutingAdapter, CustomRoutingAdapter, buildTruckRouteProfile } = require(routingDist);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  const results = [];

  try {
    const profile = buildTruckRouteProfile({
      vehicleId: '00000000-0000-4000-8000-000000000001',
      vehicleType: 'TRACTOR',
      trailerId: '00000000-0000-4000-8000-000000000002',
      tractorCurbKg: 7800,
      trailerCurbKg: 6700,
      tractorMaxGrossKg: 18000,
      technicalMaxCombinationKg: 40000,
      totalLengthMm: 16500,
      totalWidthMm: 2550,
      totalHeightMm: 3950,
      axleCount: 5,
      axleLoadsKg: [7500, 11500, 8000, 8000, 8000],
      euroClass: 'EURO_6',
      co2Class: 'CLASS_1',
      fuelEnergyType: 'DIESEL',
      payloadKg: 18000,
    });

    const smokeOrigin = { kind: 'PICKUP_POINT', city: 'Gemlik', country: 'TR', lat: 40.4319, lng: 29.1564, precision: 'CITY_APPROXIMATE', verificationStatus: 'USER_CONFIRMED', source: 'LIVE_SMOKE', geocodingProvider: null, updatedAt: new Date().toISOString(), id: null, postalCode: null, timeZone: 'Europe/Istanbul', confidence: 0.9, originalAddress: 'Gemlik, TR', normalizedAddress: 'Gemlik, TR', gateLat: null, gateLng: null, gateOperationalOffsetM: null, doorToDoorVerified: false, approximateWarning: false, alternatives: [] };
    const smokeDest = { kind: 'DELIVERY_POINT', city: 'Gebze', country: 'TR', lat: 40.8027, lng: 29.4307, precision: 'CITY_APPROXIMATE', verificationStatus: 'USER_CONFIRMED', source: 'LIVE_SMOKE', geocodingProvider: null, updatedAt: new Date().toISOString(), id: null, postalCode: null, timeZone: 'Europe/Istanbul', confidence: 0.9, originalAddress: 'Gebze, TR', normalizedAddress: 'Gebze, TR', gateLat: null, gateLng: null, gateOperationalOffsetM: null, doorToDoorVerified: false, approximateWarning: false, alternatives: [] };

    const adapters = [];
    if (hasHere) adapters.push(new HereRoutingAdapter({ apiKey: process.env.HERE_API_KEY }));
    if (hasPtv) adapters.push(new PtvRoutingAdapter({ apiKey: process.env.PTV_API_KEY }));
    if (hasCustom) adapters.push(new CustomRoutingAdapter({ baseUrl: process.env.CUSTOM_ROUTING_BASE_URL, apiKey: process.env.CUSTOM_ROUTING_API_KEY }));

    for (const adapter of adapters) {
      const legRes = await adapter.calculateTruckLeg({
        origin: smokeOrigin,
        destination: smokeDest,
        profile,
        departureAtIso: '2026-12-15T08:00:00Z',
        currency: 'EUR',
        objectives: ['FASTEST', 'SHORTEST'],
        avoidTolls: false,
        avoidFerry: false,
        avoidCountries: [],
      }, controller.signal);
      results.push({
        provider: adapter.providerId,
        alternativesCount: legRes.alternatives.length,
        firstDistanceKm: legRes.alternatives[0]?.distanceKm ?? null,
        firstDurationMin: legRes.alternatives[0]?.drivingMinutes ?? null,
        tollsCount: legRes.alternatives[0]?.tollEvents?.length ?? 0,
      });
    }

    console.log(JSON.stringify({ status: 'LIVE_SMOKE_COMPLETED', results }, null, 2));
  } finally {
    clearTimeout(timer);
  }
}

runLiveSmoke().catch(err => {
  console.error('Live validation failed (keys omitted):', err?.code ?? err?.message ?? 'ERROR');
  process.exit(1);
});
