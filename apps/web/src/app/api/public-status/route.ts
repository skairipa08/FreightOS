export const dynamic = 'force-dynamic';

/**
 * Sanitized public service status endpoint.
 * Intentionally does NOT expose /api/v1/ready, database checks, internal hosts,
 * versions, stack traces, or environment secrets (SEC-09 boundary).
 */
export function GET(): Response {
  const liveDataGateOpen = process.env.LIVE_DATA_PRODUCTION_GATE === 'true';
  return Response.json(
    {
      service: 'zarvekt-web',
      status: liveDataGateOpen ? 'operational' : 'preview',
      productionStatus: liveDataGateOpen ? 'CONTROLLED' : 'NO-GO',
      liveDataGate: liveDataGateOpen,
      checkedAt: new Date().toISOString(),
    },
    {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'X-Robots-Tag': 'noindex, nofollow',
      },
    },
  );
}
