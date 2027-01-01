import type { NextRequest } from 'next/server';
import { routeEconomicsCompareRequestSchema } from '@freightos/contracts';
import {
  compareRouteEconomics,
  evaluateTurkishTariffValidity,
  getTurkishTariffPublishingSummary,
  resolveTurkishTariffDateIstanbul,
  RouteEconomicsValidationError,
  TURKISH_AUTHORIZED_TARIFF_SOURCES_2026,
  TURKISH_AUTHORIZED_TARIFF_SOURCES_2027,
  TURKISH_TARIFF_2027_CHECKED_UNTIL,
  TURKISH_TARIFF_2027_VERIFIED_EFFECTIVE_FROM,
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
  const rawDate = req.nextUrl.searchParams.get('date');
  const effectiveDateIso = rawDate
    ? resolveTurkishTariffDateIstanbul(rawDate)
    : resolveTurkishTariffDateIstanbul(new Date().toISOString());
  if (!effectiveDateIso) {
    return Response.json(
      { code: 'INVALID_DATE', message: 'Geçersiz tarih parametresi (YYYY-MM-DD veya açık saat dilimli ISO zamanı bekleniyor).' },
      { status: 400 },
    );
  }
  return Response.json(
    {
      countryScope: 'TR',
      verifiedUntil: TURKISH_TARIFF_VERIFIED_UNTIL,
      tariff2027VerifiedEffectiveFrom: TURKISH_TARIFF_2027_VERIFIED_EFFECTIVE_FROM,
      tariff2027CheckedUntil: TURKISH_TARIFF_2027_CHECKED_UNTIL,
      published2027Status: getTurkishTariffPublishingSummary().published2027Status,
      defaultVatRate: TURKISH_TOLL_DEFAULT_VAT_RATE,
      taxBasis: 'KDV_INCLUSIVE',
      validityOnDate: evaluateTurkishTariffValidity(effectiveDateIso),
      validity2027OnDate: evaluateTurkishTariffValidity(effectiveDateIso, 'KGM_2027_01'),
      effectiveDateIso,
      sources: TURKISH_AUTHORIZED_TARIFF_SOURCES_2026,
      sources2027: TURKISH_AUTHORIZED_TARIFF_SOURCES_2027,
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
  try {
    // Public route NEVER supports snapshot provenance, NEVER trusts client provenance assertions,
    // and rejects conflicting tariff validity or toll-free claims with 400.
    const result = compareRouteEconomics(
      {
        ...parsed.data,
        snapshotId: undefined,
      },
      {
        rejectConflictingTariffClaims: true,
      },
    );
    return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    if (err instanceof RouteEconomicsValidationError) {
      return Response.json(
        { code: err.code, message: err.message, details: err.details },
        { status: 400 },
      );
    }
    throw err;
  }
}
