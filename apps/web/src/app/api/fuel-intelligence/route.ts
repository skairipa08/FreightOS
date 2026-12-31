import type { NextRequest } from 'next/server';
import {
  fuelPlanRequestSchema,
  fuelReconcileRequestSchema,
  fuelStationQuerySchema,
} from '@freightos/contracts';
import {
  OutsideTurkeyCoverageError,
  createValhallaDetourMeasurer,
  planFuelStops,
  queryTrFuelStations,
  reconcileFuelExpenses,
} from '@freightos/routing';
import {
  demoQuota,
  findHealthyLoopbackGateway,
  isHttpsRequest,
  withSessionCookie,
} from '../_lib/demo-routing-core';
import { resolveDemoSessionId } from '../_lib/routing-demo-policy';
import { checkRateLimit, getClientKey, isAllowedOrigin, readJsonWithLimit } from '../_lib/map-security';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BODY_BYTES = 512 * 1024;
const MAX_DETOUR_CALLS_PER_REQUEST = 16;

export async function GET(req: NextRequest) {
  const rl = checkRateLimit(getClientKey(req, 'fuel-stations'), 120, 60_000);
  if (!rl.allowed) {
    return Response.json(
      { code: 'RATE_LIMITED', message: 'Çok fazla istek gönderildi. Lütfen kısa süre sonra tekrar deneyin.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } },
    );
  }

  const sp = req.nextUrl.searchParams;
  const parsed = fuelStationQuerySchema.safeParse({
    provincePlateCode: sp.get('provincePlateCode') ?? undefined,
    brand: sp.get('brand') ?? undefined,
    onlyVerifiedHgv: sp.get('onlyVerifiedHgv') === 'true' ? true : undefined,
    fuelType: sp.get('fuelType') ?? undefined,
    search: sp.get('search') ?? undefined,
    limit: sp.get('limit') ?? undefined,
  });
  if (!parsed.success) {
    return Response.json(
      { code: 'VALIDATION_ERROR', message: 'Geçersiz yakıt istasyonu sorgusu.', issues: parsed.error.issues.slice(0, 5) },
      { status: 400 },
    );
  }

  const result = queryTrFuelStations(parsed.data);
  return Response.json(result, {
    headers: { 'Cache-Control': 'private, max-age=300' },
  });
}

export async function POST(req: NextRequest) {
  if (!isAllowedOrigin(req)) {
    return Response.json({ code: 'FORBIDDEN_ORIGIN', message: 'Origin not allowed.' }, { status: 403 });
  }

  const rl = checkRateLimit(getClientKey(req, 'fuel-plan'), 40, 60_000);
  if (!rl.allowed) {
    return Response.json(
      { code: 'RATE_LIMITED', message: 'Çok fazla yakıt planı isteği. Lütfen bekleyin.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } },
    );
  }

  const rawBody = await readJsonWithLimit(req, MAX_BODY_BYTES);
  if (!rawBody.ok) {
    return Response.json({ code: 'INVALID_BODY', message: rawBody.error }, { status: rawBody.status });
  }

  const session = resolveDemoSessionId(req.headers.get('cookie'));
  const secureCookie = isHttpsRequest(req);
  const respond = (body: unknown, status = 200) => {
    const baseHeaders: Record<string, string> = { 'Cache-Control': 'no-store' };
    const headers = withSessionCookie(baseHeaders, session, secureCookie);
    return Response.json(body, { status, headers });
  };

  // Optional mode: planned vs actual reconciliation
  if (rawBody.data && typeof rawBody.data === 'object' && (rawBody.data as Record<string, unknown>).mode === 'reconcile') {
    const { mode: _mode, ...rest } = rawBody.data as Record<string, unknown>;
    void _mode;
    const recParsed = fuelReconcileRequestSchema.safeParse(rest);
    if (!recParsed.success) {
      return respond(
        { code: 'VALIDATION_ERROR', message: 'Geçersiz yakıt mutabakat girdisi.', issues: recParsed.error.issues.slice(0, 8) },
        400,
      );
    }
    return respond(reconcileFuelExpenses(recParsed.data), 200);
  }

  const parsed = fuelPlanRequestSchema.safeParse(rawBody.data);
  if (!parsed.success) {
    return respond(
      { code: 'VALIDATION_ERROR', message: 'Geçersiz yakıt planı girdisi.', issues: parsed.error.issues.slice(0, 8) },
      400,
    );
  }

  const dayUtc = new Date().toISOString().slice(0, 10);
  let remainingLocalBudget = MAX_DETOUR_CALLS_PER_REQUEST;

  try {
    let measureDetours = undefined;
    if (parsed.data.measureRoadDetours) {
      const gw = await findHealthyLoopbackGateway();
      if (gw) {
        const datasetId = typeof gw.health.datasetId === 'string' ? gw.health.datasetId : null;
        const datasetVersion = typeof gw.health.datasetVersion === 'string' ? gw.health.datasetVersion : null;
        const artifactSha256 = typeof gw.health.artifactSha256 === 'string' ? gw.health.artifactSha256.toLowerCase() : null;
        measureDetours = createValhallaDetourMeasurer({
          gatewayBaseUrl: gw.baseUrl,
          apiKey: process.env.CUSTOM_ROUTING_API_KEY,
          vehicle: parsed.data.vehicle,
          objectives: parsed.data.routeObjectives,
          avoidTolls: parsed.data.avoidTolls,
          avoidFerry: parsed.data.avoidFerry,
          departureAtIso: parsed.data.departureAtUtc,
          datasetId,
          datasetVersion,
          artifactSha256,
          maxCandidatesPerStop: 4,
          timeoutMs: 3500,
          beforeAttempt: () => {
            if (remainingLocalBudget <= 0) return false;
            const admitted = demoQuota.consume(session.tenantKey, dayUtc, 1, undefined, 'ROUTE_LEG');
            if (!admitted) return false;
            remainingLocalBudget -= 1;
            return true;
          },
        });
      }
    }

    const plan = await planFuelStops(parsed.data, { measureDetours });
    return respond(plan, 200);
  } catch (err) {
    if (err instanceof OutsideTurkeyCoverageError) {
      return respond({ code: 'OUTSIDE_COVERAGE', message: err.message }, 422);
    }
    throw err;
  }
}
