import type { NextRequest } from 'next/server';
import { z } from 'zod';
import {
  geocodeRequestSchema,
  geocodeResponseSchema,
  routeCalculateRequestSchema,
  routeReturnCompareRequestSchema,
} from '@freightos/contracts';
import {
  RoutingProviderError,
  type RoutingFinanceContext,
  type VehicleProfileAssetInput,
} from '@freightos/routing';
import {
  buildDemoFinanceContext,
  demoQuota,
  getVerifiedDemoRoutingEngine,
  isHttpsRequest,
  withSessionCookie,
} from '../../_lib/demo-routing-core';
import {
  isSupportedRoutingCountry,
  resolveLocationFromOsmIndex,
} from '../../_lib/osm-geocoding-resolve';
import { isInsideTurkeyPolygon } from '../../_lib/turkey-coverage';
import {
  SESSION_DAILY_BUDGET,
  getServerQuotaState,
  hasVerifiedCalculateProvenance,
  hasVerifiedReturnCompareProvenance,
  resolveDemoSessionId,
  validateCalculateResponseCoverage,
  validateReturnCompareCoverage,
} from '../../_lib/routing-demo-policy';
import { checkRateLimit, getClientKey, isAllowedOrigin, readJsonWithLimit } from '../../_lib/map-security';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BODY_BYTES = 64 * 1024;

const vehicleAssetSchema = z.object({
  vehicleId: z.string().nullable().default(null),
  vehicleType: z.enum(['TRACTOR', 'RIGID', 'VAN', 'TRAILER']).default('TRACTOR'),
  trailerId: z.string().nullable().default(null),
  tractorCurbKg: z.number().finite().positive().default(7800),
  trailerCurbKg: z.number().finite().positive().nullable().default(6700),
  tractorMaxGrossKg: z.number().finite().positive().default(18000),
  technicalMaxCombinationKg: z.number().finite().positive().default(40000),
  totalLengthMm: z.number().finite().positive().default(16500),
  totalWidthMm: z.number().finite().positive().default(2550),
  totalHeightMm: z.number().finite().positive().default(3950),
  axleCount: z.number().int().min(2).max(9).default(5),
  axleLoadsKg: z.array(z.number().finite().positive()).min(2).max(9).default([7500, 11500, 8000, 8000, 8000]),
  euroClass: z.string().default('EURO_6'),
  co2Class: z.string().default('CLASS_1'),
  fuelEnergyType: z.enum(['DIESEL', 'LNG', 'CNG', 'ELECTRIC', 'HVO', 'B100', 'HYDROGEN']).nullable().default('DIESEL'),
  payloadKg: z.number().finite().nonnegative().default(0),
});

const requestEnvelopeSchema = z.object({
  action: z.enum(['geocode', 'calculate', 'return-compare']),
  // Accepted for backwards payload compatibility but NEVER used for quotas or cache expiry.
  nowIso: z.string().optional(),
  vehicleAsset: vehicleAssetSchema.optional(),
  payload: z.unknown(),
});

export async function GET(req: NextRequest): Promise<Response> {
  const rl = checkRateLimit(getClientKey(req, 'routing-demo-providers'), 120, 60_000);
  if (!rl.allowed) {
    return Response.json({ error: 'RATE_LIMITED' }, { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } });
  }

  // Strictly server-controlled clock & isolated session identity cookie.
  const serverNowIso = new Date().toISOString();
  const serverDay = serverNowIso.slice(0, 10);
  const session = resolveDemoSessionId(req.headers.get('cookie'));
  const baseHeaders = withSessionCookie(
    { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
    session,
    isHttpsRequest(req),
  );
  const res = await getVerifiedDemoRoutingEngine();
  if (!res.ok) {
    return Response.json(
      {
        primaryProvider: 'CUSTOM',
        fallbackProvider: null,
        allowFixtureInEnv: false,
        singleflightScope: 'PROCESS_LOCAL_SINGLEFLIGHT',
        trafficProviderConfigured: false,
        weatherProviderConfigured: false,
        providers: [],
        countryTollMatrix: [],
        coverageStatus: 'UNAVAILABLE',
        error: res.code,
        message: res.message,
        tenantQuota: getServerQuotaState(demoQuota, session.tenantKey, serverDay),
      },
      { status: 200, headers: baseHeaders },
    );
  }

  const { engine, datasetId, artifactSha256, coverageBbox } = res.bundle;
  const status = engine.getStatus();
  return Response.json(
    {
      primaryProvider: status.primaryProvider,
      fallbackProvider: status.fallbackProvider,
      allowFixtureInEnv: false,
      singleflightScope: status.singleflightScope,
      trafficProviderConfigured: status.trafficProviderConfigured,
      weatherProviderConfigured: status.weatherProviderConfigured,
      providers: status.providers,
      countryTollMatrix: status.countryTollMatrix,
      activeDatasetId: datasetId,
      activeArtifactSha256: artifactSha256,
      activeCoverageBbox: coverageBbox,
      supportedCountries: ['TR'],
      tenantQuota: getServerQuotaState(demoQuota, session.tenantKey, serverDay),
    },
    { headers: baseHeaders },
  );
}

export async function POST(req: NextRequest): Promise<Response> {
  if (!isAllowedOrigin(req)) {
    return Response.json({ error: 'FORBIDDEN_ORIGIN' }, { status: 403 });
  }
  const rl = checkRateLimit(getClientKey(req, 'routing-demo-unified'), 90, 60_000);
  if (!rl.allowed) {
    return Response.json({ error: 'RATE_LIMITED' }, { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } });
  }

  const bodyRes = await readJsonWithLimit(req, MAX_BODY_BYTES);
  if (!bodyRes.ok) {
    return Response.json({ error: bodyRes.error }, { status: bodyRes.status });
  }

  const envParsed = requestEnvelopeSchema.safeParse(bodyRes.data);
  if (!envParsed.success) {
    return Response.json({ error: 'INVALID_REQUEST' }, { status: 400 });
  }

  const engRes = await getVerifiedDemoRoutingEngine();
  if (!engRes.ok) {
    return Response.json(
      { error: engRes.code, message: engRes.message },
      { status: 503, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
    );
  }

  const { engine, coverageBbox } = engRes.bundle;
  // Server-controlled clock ALWAYS governs quotas and cache expiry — never trust client nowIso.
  const serverNowIso = new Date().toISOString();
  const serverDay = serverNowIso.slice(0, 10);
  const session = resolveDemoSessionId(req.headers.get('cookie'));
  const baseHeaders = withSessionCookie(
    { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
    session,
    isHttpsRequest(req),
  );
  const tenantId = session.tenantKey;

  try {
    if (envParsed.data.action === 'geocode') {
      const input = geocodeRequestSchema.parse(envParsed.data.payload);
      if (!isSupportedRoutingCountry(input.location.country)) {
        return Response.json(
          {
            error: 'OUTSIDE_COVERAGE',
            message: `Country '${input.location.country}' is outside FreightOS Türkiye (TR) coverage.`,
            supportedCountries: ['TR'],
          },
          { status: 422, headers: baseHeaders },
        );
      }
      const geo = resolveLocationFromOsmIndex(input.location, coverageBbox);
      if (geo.status === 'UNAVAILABLE') {
        return Response.json(
          {
            error: geo.warnings[0] ?? 'PLACE_NOT_FOUND',
            message: 'Location could not be resolved inside active Türkiye (TR) coverage.',
            supportedCountries: ['TR'],
          },
          { status: 422, headers: baseHeaders },
        );
      }
      // Strictly conforms to geocodeResponseSchema (`providerId`, not `providerUsed`).
      const validated = geocodeResponseSchema.parse({
        status: geo.status,
        providerId: 'CUSTOM',
        dataSourceKind: 'LIVE_PROVIDER',
        location: { ...geo.location, updatedAt: geo.location.updatedAt ?? serverNowIso },
        referenceId: null,
        warnings: geo.warnings,
      });
      return Response.json(validated, { headers: baseHeaders });
    }

    if (envParsed.data.action === 'calculate') {
      const input = routeCalculateRequestSchema.parse(envParsed.data.payload);
      const allStopsToCheck = [
        input.vehicleStartLocation,
        input.pickupLocation,
        input.deliveryLocation,
        ...input.waypoints.map(w => w.location),
      ].filter((loc): loc is NonNullable<typeof loc> => Boolean(loc));
      const unsupportedCountry = allStopsToCheck
        .map(l => l.country)
        .find((c): c is string => Boolean(c) && !isSupportedRoutingCountry(c));
      if (unsupportedCountry) {
        return Response.json(
          {
            error: 'OUTSIDE_COVERAGE',
            message: `Country '${unsupportedCountry.toUpperCase()}' is outside FreightOS Türkiye (TR) coverage.`,
            supportedCountries: ['TR'],
          },
          { status: 422, headers: baseHeaders },
        );
      }
      const outsidePin = allStopsToCheck.find(l => {
        const lat = l.gateLat ?? l.lat ?? null;
        const lng = l.gateLng ?? l.lng ?? null;
        return lat !== null && lng !== null && !isInsideTurkeyPolygon(lat, lng);
      });
      if (outsidePin) {
        return Response.json(
          {
            error: 'OUTSIDE_COVERAGE',
            message: 'Provided coordinates fall outside the national Türkiye (TR) boundary.',
            supportedCountries: ['TR'],
          },
          { status: 422, headers: baseHeaders },
        );
      }
      const vehicleAsset: VehicleProfileAssetInput = envParsed.data.vehicleAsset ?? {
        vehicleId: input.vehicleId ?? null,
        vehicleType: 'TRACTOR',
        trailerId: input.trailerId !== undefined ? input.trailerId : '00000000-0000-4000-8000-000000000001',
        tractorCurbKg: 7800,
        trailerCurbKg: input.trailerId === null ? null : 6700,
        tractorMaxGrossKg: 18000,
        technicalMaxCombinationKg: input.trailerId === null ? 18000 : 40000,
        totalLengthMm: input.trailerId === null ? 8500 : 16500,
        totalWidthMm: 2550,
        totalHeightMm: 3950,
        axleCount: input.trailerId === null ? 2 : 5,
        axleLoadsKg: input.trailerId === null ? [7500, 10500] : [7500, 11500, 8000, 8000, 8000],
        euroClass: 'EURO_6',
        co2Class: 'CLASS_1',
        fuelEnergyType: 'DIESEL',
        payloadKg: input.payloadKg,
      };
      const configType =
        vehicleAsset.vehicleType === 'TRACTOR'
          ? (vehicleAsset.trailerId ? 'TRACTOR_TRAILER' : 'TRACTOR_SOLO')
          : vehicleAsset.vehicleType === 'RIGID'
            ? 'RIGID'
            : 'VAN';
      const finance: RoutingFinanceContext = buildDemoFinanceContext({
        currency: input.currency,
        day: serverDay,
        fuelPrice: input.fuelPrice,
        fuelPriceCurrency: input.fuelPriceCurrency,
        exchange: input.exchange,
        variableOnly: input.variableOnly,
        configuration: configType,
      });

      const run = await demoQuota.runWithAdmission(tenantId, serverDay, 1, () =>
        engine.calculateRoutes(input, {
          tenantId,
          nowIso: serverNowIso,
          vehicleAsset,
          finance,
          dailyBudget: SESSION_DAILY_BUDGET,
        }),
      );
      if (!run.ok) {
        return Response.json(
          {
            error: run.error,
            message: run.error === 'GLOBAL_DAILY_QUOTA_EXCEEDED'
              ? 'Daily demo routing host capacity reached.'
              : 'Daily demo routing session quota reached.',
          },
          { status: 429, headers: baseHeaders },
        );
      }
      const res = run.value;

      if (res.errorCode === 'QUOTA_EXCEEDED') {
        return Response.json(
          { error: 'SESSION_QUOTA_EXCEEDED', message: 'Daily demo routing session quota reached.' },
          { status: 429, headers: baseHeaders },
        );
      }

      if (res.alternatives.length > 0 && !validateCalculateResponseCoverage(res, coverageBbox)) {
        return Response.json(
          {
            error: 'ROUTE_GEOMETRY_OUTSIDE_COVERAGE',
            message: 'Returned route geometry leaves verified Türkiye (TR) national coverage or contains invalid geometry.',
            coverageBbox,
          },
          { status: 422, headers: baseHeaders },
        );
      }

      if (res.alternatives.length > 0 && !hasVerifiedCalculateProvenance(res)) {
        return Response.json(
          {
            error: 'PROVENANCE_UNVERIFIED',
            message: 'Routing provider provenance could not be cryptographically verified for every alternative and leg.',
          },
          { status: 502, headers: baseHeaders },
        );
      }

      return Response.json(res, { headers: baseHeaders });
    }

    // action === 'return-compare'
    const input = routeReturnCompareRequestSchema.parse(envParsed.data.payload);
    const retStops = [
      input.outboundStartLocation,
      input.outboundPickupLocation,
      input.outboundDeliveryLocation,
      input.returnPickupLocation,
      input.returnDeliveryLocation,
      input.finalTargetLocation,
    ];
    const retUnsupported = retStops
      .map(l => l.country)
      .find((c): c is string => Boolean(c) && !isSupportedRoutingCountry(c));
    if (retUnsupported) {
      return Response.json(
        {
          error: 'OUTSIDE_COVERAGE',
          message: `Country '${retUnsupported.toUpperCase()}' is outside FreightOS Türkiye (TR) coverage.`,
          supportedCountries: ['TR'],
        },
        { status: 422, headers: baseHeaders },
      );
    }
    const retOutsidePin = retStops.find(l => {
      const lat = l.gateLat ?? l.lat ?? null;
      const lng = l.gateLng ?? l.lng ?? null;
      return lat !== null && lng !== null && !isInsideTurkeyPolygon(lat, lng);
    });
    if (retOutsidePin) {
      return Response.json(
        {
          error: 'OUTSIDE_COVERAGE',
          message: 'Provided return-load coordinates fall outside the national Türkiye (TR) boundary.',
          supportedCountries: ['TR'],
        },
        { status: 422, headers: baseHeaders },
      );
    }
    const vehicleAsset: VehicleProfileAssetInput = envParsed.data.vehicleAsset ?? {
      vehicleId: input.vehicleId ?? null,
      vehicleType: 'TRACTOR',
      trailerId: input.trailerId !== undefined ? input.trailerId : '00000000-0000-4000-8000-000000000001',
      tractorCurbKg: 7800,
      trailerCurbKg: input.trailerId === null ? null : 6700,
      tractorMaxGrossKg: 18000,
      technicalMaxCombinationKg: input.trailerId === null ? 18000 : 40000,
      totalLengthMm: input.trailerId === null ? 8500 : 16500,
      totalWidthMm: 2550,
      totalHeightMm: 3950,
      axleCount: input.trailerId === null ? 2 : 5,
      axleLoadsKg: input.trailerId === null ? [7500, 10500] : [7500, 11500, 8000, 8000, 8000],
      euroClass: 'EURO_6',
      co2Class: 'CLASS_1',
      fuelEnergyType: 'DIESEL',
      payloadKg: input.outboundPayloadKg,
    };
    const configType = vehicleAsset.trailerId ? 'TRACTOR_TRAILER' : 'TRACTOR_SOLO';
    const finance = buildDemoFinanceContext({
      currency: input.currency,
      day: serverDay,
      fuelPrice: input.fuelPrice,
      fuelPriceCurrency: input.fuelPriceCurrency,
      exchange: input.exchange,
      configuration: configType,
    });

    // Concurrency-safe atomic admission & per-call provider-unit accounting.
    // Matches engine.compareReturnLoads minimum admission check (>= 6 units).
    const retRun = await demoQuota.runWithAdmission(tenantId, serverDay, 6, () =>
      engine.compareReturnLoads(input, {
        tenantId,
        nowIso: serverNowIso,
        vehicleAsset,
        finance,
        dailyBudget: SESSION_DAILY_BUDGET,
      }),
    );
    if (!retRun.ok) {
      return Response.json(
        {
          error: retRun.error,
          message: retRun.error === 'GLOBAL_DAILY_QUOTA_EXCEEDED'
            ? 'Daily demo routing host capacity reached.'
            : 'Daily demo routing session quota reached.',
        },
        { status: 429, headers: baseHeaders },
      );
    }
    const cmp = retRun.value;

    if (cmp.warnings.includes('QUOTA_EXCEEDED')) {
      return Response.json(
        { error: 'SESSION_QUOTA_EXCEEDED', message: 'Daily demo routing session quota reached.' },
        { status: 429, headers: baseHeaders },
      );
    }

    if (!validateReturnCompareCoverage(cmp, coverageBbox)) {
      return Response.json(
        {
          error: 'ROUTE_GEOMETRY_OUTSIDE_COVERAGE',
          message: 'Return-load comparison geometry leaves verified Türkiye (TR) coverage or is missing for a positive-distance leg.',
          coverageBbox,
        },
        { status: 422, headers: baseHeaders },
      );
    }

    if (
      (cmp.scenarioA.legs.length > 0 || cmp.scenarioB.legs.length > 0)
      && !hasVerifiedReturnCompareProvenance(cmp)
    ) {
      return Response.json(
        {
          error: 'PROVENANCE_UNVERIFIED',
          message: 'Return-load routing provenance could not be cryptographically verified.',
        },
        { status: 502, headers: baseHeaders },
      );
    }

    return Response.json(cmp, { headers: baseHeaders });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return Response.json({ error: 'INVALID_REQUEST', issues: err.issues.map(i => i.path.join('.')) }, { status: 400 });
    }
    if (err instanceof RoutingProviderError && err.code === 'DATA_COVERAGE_UNAVAILABLE') {
      return Response.json(
        { error: 'OUTSIDE_COVERAGE', message: err.message, supportedCountries: ['TR'] },
        { status: 422, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
      );
    }
    return Response.json(
      { error: 'ROUTING_CALCULATION_FAILED', message: err instanceof Error ? err.message : 'Routing error' },
      { status: 502, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
    );
  }
}
