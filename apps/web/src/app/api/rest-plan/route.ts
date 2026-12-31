import type { NextRequest } from 'next/server';
import { smartRestPlanRequestSchema, restFacilityQuerySchema } from '@freightos/contracts';
import {
  OutsideTurkeyCoverageError,
  createValhallaDetourMeasurer,
  planSmartRestStops,
  queryTrRestFacilities,
} from '@freightos/routing';
import { findHealthyLoopbackGateway } from '../_lib/demo-routing-core';
import { checkRateLimit, getClientKey, isAllowedOrigin, readJsonWithLimit } from '../_lib/map-security';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BODY_BYTES = 512 * 1024;

export async function GET(req: NextRequest) {
  const rl = checkRateLimit(getClientKey(req, 'rest-facilities'), 120, 60_000);
  if (!rl.allowed) {
    return Response.json(
      { code: 'RATE_LIMITED', message: 'Çok fazla istek gönderildi. Lütfen kısa süre sonra tekrar deneyin.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } },
    );
  }

  const sp = req.nextUrl.searchParams;
  const parsed = restFacilityQuerySchema.safeParse({
    provincePlateCode: sp.get('provincePlateCode') ?? undefined,
    kind: sp.get('kind') ?? undefined,
    onlyVerifiedHgv: sp.get('onlyVerifiedHgv') === 'true' ? true : undefined,
    search: sp.get('search') ?? undefined,
    limit: sp.get('limit') ?? undefined,
  });
  if (!parsed.success) {
    return Response.json(
      { code: 'VALIDATION_ERROR', message: 'Geçersiz tesis sorgusu.', issues: parsed.error.issues.slice(0, 5) },
      { status: 400 },
    );
  }

  const result = queryTrRestFacilities(parsed.data);
  return Response.json(result, {
    headers: { 'Cache-Control': 'private, max-age=300' },
  });
}

export async function POST(req: NextRequest) {
  if (!isAllowedOrigin(req)) {
    return Response.json({ code: 'FORBIDDEN_ORIGIN', message: 'Origin not allowed.' }, { status: 403 });
  }

  const rl = checkRateLimit(getClientKey(req, 'rest-plan'), 40, 60_000);
  if (!rl.allowed) {
    return Response.json(
      { code: 'RATE_LIMITED', message: 'Çok fazla mola planı isteği. Lütfen bekleyin.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } },
    );
  }

  const rawBody = await readJsonWithLimit(req, MAX_BODY_BYTES);
  if (!rawBody.ok) {
    return Response.json({ code: 'INVALID_BODY', message: rawBody.error }, { status: rawBody.status });
  }

  const parsed = smartRestPlanRequestSchema.safeParse(rawBody.data);
  if (!parsed.success) {
    return Response.json(
      { code: 'VALIDATION_ERROR', message: 'Geçersiz akıllı mola planı girdisi.', issues: parsed.error.issues.slice(0, 8) },
      { status: 400 },
    );
  }

  let measureDetours = undefined;
  if (parsed.data.measureRoadDetours) {
    const gw = await findHealthyLoopbackGateway();
    if (gw) {
      measureDetours = createValhallaDetourMeasurer({
        gatewayBaseUrl: gw.baseUrl,
        apiKey: process.env.CUSTOM_ROUTING_API_KEY,
        vehicle: parsed.data.vehicle,
        departureAtIso: parsed.data.departureAtUtc,
        maxCandidatesPerStop: 4,
        timeoutMs: 3500,
      });
    }
  }

  try {
    const plan = await planSmartRestStops(parsed.data, { measureDetours });
    return Response.json(plan, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    if (err instanceof OutsideTurkeyCoverageError) {
      return Response.json({ code: 'OUTSIDE_COVERAGE', message: err.message }, { status: 422 });
    }
    throw err;
  }
}
