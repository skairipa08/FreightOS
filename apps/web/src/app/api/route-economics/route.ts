import type { NextRequest } from 'next/server';
import { routeEconomicsCompareRequestSchema } from '@freightos/contracts';
import {
  compareRouteEconomics,
  evaluateTurkishTariffValidity,
  TURKISH_AUTHORIZED_TARIFF_SOURCES_2026,
  TURKISH_TARIFF_VERIFIED_UNTIL,
  TURKISH_TOLL_DEFAULT_VAT_RATE,
} from '@freightos/routing';
import { checkRateLimit, getClientKey, isAllowedOrigin, readJsonWithLimit } from '../_lib/map-security';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BODY_BYTES = 256 * 1024;

export async function GET(req: NextRequest) {
  const rl = checkRateLimit(getClientKey(req, 'route-tariffs'), 120, 60_000);
  if (!rl.allowed) {
    return Response.json(
      { code: 'RATE_LIMITED', message: 'Çok fazla istek gönderildi.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } },
    );
  }
  const dateIso = req.nextUrl.searchParams.get('date') || new Date().toISOString().slice(0, 10);
  return Response.json(
    {
      countryScope: 'TR',
      verifiedUntil: TURKISH_TARIFF_VERIFIED_UNTIL,
      defaultVatRate: TURKISH_TOLL_DEFAULT_VAT_RATE,
      taxBasis: 'KDV_INCLUSIVE',
      validityOnDate: evaluateTurkishTariffValidity(dateIso),
      effectiveDateIso: dateIso,
      sources: TURKISH_AUTHORIZED_TARIFF_SOURCES_2026,
    },
    { headers: { 'Cache-Control': 'private, max-age=300' } },
  );
}

export async function POST(req: NextRequest) {
  if (!isAllowedOrigin(req)) {
    return Response.json({ code: 'FORBIDDEN_ORIGIN', message: 'Origin not allowed.' }, { status: 403 });
  }
  const rl = checkRateLimit(getClientKey(req, 'route-economics'), 60, 60_000);
  if (!rl.allowed) {
    return Response.json(
      { code: 'RATE_LIMITED', message: 'Çok fazla rota ekonomisi isteği.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } },
    );
  }
  const rawBody = await readJsonWithLimit(req, MAX_BODY_BYTES);
  if (!rawBody.ok) {
    return Response.json({ code: 'INVALID_BODY', message: rawBody.error }, { status: rawBody.status });
  }
  const parsed = routeEconomicsCompareRequestSchema.safeParse(rawBody.data);
  if (!parsed.success) {
    return Response.json(
      { code: 'VALIDATION_ERROR', message: 'Geçersiz rota ekonomisi girdisi.', issues: parsed.error.issues.slice(0, 8) },
      { status: 400 },
    );
  }
  const result = compareRouteEconomics(parsed.data);
  return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
}
