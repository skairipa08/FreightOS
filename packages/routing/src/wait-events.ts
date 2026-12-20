import type {
  OperationalWaitEvent,
  OperationalWaitEventInput,
  RouteSegment,
} from '@freightos/contracts';

export interface EvaluateWaitEventsParams {
  segments: readonly RouteSegment[];
  userWaitInputs: readonly OperationalWaitEventInput[];
  nowUtc: string;
}

export interface EvaluatedWaitSummary {
  events: OperationalWaitEvent[];
  perSegmentWaitMinutes: Map<string, number>;
  perSegmentLoadingMinutes: Map<string, number>;
  perSegmentUnloadingMinutes: Map<string, number>;
  totalKnownWaitMinutes: number;
  idleFuelWaitHours: number;
  hasMissingBorderData: boolean;
}

/**
 * Evaluates border crossings, customs, loading, unloading, port, ferry, terminal, and operational waits.
 * - Preserves USER_PROVIDED sourceKind when entered by operator.
 * - Detects country border crossings along segments; when verified border data is absent, marks
 *   wait duration as `estimatedMinutes: null` with `sourceKind: 'UNAVAILABLE'` (NEVER assigns a fixed universal wait).
 * - Enforces wait != legal rest (`countsAsLegalRest: false` except qualified ferry bunk rest).
 */
export function evaluateOperationalWaitEvents(
  params: EvaluateWaitEventsParams,
): EvaluatedWaitSummary {
  const { segments, userWaitInputs, nowUtc } = params;
  const events: OperationalWaitEvent[] = [];
  const perSegmentWaitMinutes = new Map<string, number>();
  const perSegmentLoadingMinutes = new Map<string, number>();
  const perSegmentUnloadingMinutes = new Map<string, number>();

  // 1) Process explicit user / upstream wait inputs
  for (let i = 0; i < userWaitInputs.length; i += 1) {
    const inp = userWaitInputs[i];
    const targetSeg =
      (inp.segmentId ? segments.find(s => s.segmentId === inp.segmentId) : undefined)
      ?? (inp.countryCode ? segments.find(s => s.countryCode === inp.countryCode?.toUpperCase()) : undefined)
      ?? segments[0];

    const mins = inp.actualMinutes ?? inp.estimatedMinutes;
    if (mins !== null && mins > 0 && targetSeg) {
      if (inp.kind === 'LOADING') {
        perSegmentLoadingMinutes.set(targetSeg.segmentId, (perSegmentLoadingMinutes.get(targetSeg.segmentId) ?? 0) + mins);
      } else if (inp.kind === 'UNLOADING') {
        perSegmentUnloadingMinutes.set(targetSeg.segmentId, (perSegmentUnloadingMinutes.get(targetSeg.segmentId) ?? 0) + mins);
      } else {
        perSegmentWaitMinutes.set(targetSeg.segmentId, (perSegmentWaitMinutes.get(targetSeg.segmentId) ?? 0) + mins);
      }
    }

    events.push({
      waitEventId: `wait-user-${i + 1}`,
      kind: inp.kind,
      locationLabel: inp.locationLabel,
      countryCode: inp.countryCode?.toUpperCase() ?? targetSeg?.countryCode ?? null,
      segmentId: targetSeg?.segmentId ?? inp.segmentId ?? null,
      startAtUtc: targetSeg?.entryAtUtc ?? null,
      endAtUtc: null,
      estimatedMinutes: inp.estimatedMinutes,
      actualMinutes: inp.actualMinutes ?? null,
      countsAsLegalRest: inp.kind === 'FERRY' && Boolean(inp.ferryBunkRestQualified),
      countsAsWorkingTime: inp.countsAsWorkingTime,
      idleFuelActive: inp.idleFuelActive,
      sourceKind: inp.sourceKind,
      provenance: {
        source: inp.sourceKind,
        sourceVersion: null,
        retrievedAt: nowUtc,
        validFrom: nowUtc,
        validTo: null,
        forecastIssuedAt: null,
        forecastValidAt: null,
        confidence: inp.sourceKind === 'ACTUAL' ? 'HIGH' : inp.sourceKind === 'UNAVAILABLE' ? 'UNAVAILABLE' : 'MEDIUM',
        coverage: mins !== null ? 'FULL' : 'UNAVAILABLE',
        valueKind: inp.sourceKind === 'ACTUAL' ? 'MEASURED' : mins !== null ? 'ESTIMATED' : 'MISSING',
        assumption:
          inp.sourceKind === 'USER_PROVIDED'
            ? 'Operator-entered wait/dwell estimate; counts toward calendar ETA and working time, NOT mandatory EU 561 rest.'
            : 'Operational wait event.',
        modelVersion: 'wait-events-v0.9.5',
      },
    });
  }

  // 2) Detect country border crossings across segments that were not already overridden by user border inputs
  let hasMissingBorderData = false;
  for (let idx = 0; idx < segments.length - 1; idx += 1) {
    const curr = segments[idx];
    const next = segments[idx + 1];
    if (curr.countryCode === next.countryCode) continue;

    const alreadyHasBorderInput = userWaitInputs.some(
      u => (u.kind === 'BORDER_CROSSING' || u.kind === 'CUSTOMS')
        && (u.segmentId === curr.segmentId || u.countryCode?.toUpperCase() === curr.countryCode),
    );
    if (alreadyHasBorderInput) continue;

    const providerWait = curr.borderWaitMinutes;
    if (providerWait !== null && providerWait > 0) {
      perSegmentWaitMinutes.set(curr.segmentId, (perSegmentWaitMinutes.get(curr.segmentId) ?? 0) + providerWait);
      events.push({
        waitEventId: `border-${curr.countryCode}-${next.countryCode}-${idx}`,
        kind: 'BORDER_CROSSING',
        locationLabel: `${curr.countryCode} -> ${next.countryCode}`,
        countryCode: curr.countryCode,
        segmentId: curr.segmentId,
        startAtUtc: curr.exitAtUtc ?? curr.estimatedArrivalAt,
        endAtUtc: null,
        estimatedMinutes: providerWait,
        actualMinutes: null,
        countsAsLegalRest: false,
        countsAsWorkingTime: true,
        idleFuelActive: true,
        sourceKind: 'PROVIDER_ESTIMATE',
        provenance: {
          source: 'ROUTING_BORDER_ESTIMATE',
          sourceVersion: '0.9.5',
          retrievedAt: nowUtc,
          validFrom: nowUtc,
          validTo: null,
          forecastIssuedAt: null,
          forecastValidAt: null,
          confidence: 'LOW',
          coverage: 'PARTIAL',
          valueKind: 'ESTIMATED',
          assumption: 'Provider-supplied border crossing dwell estimate; does not qualify as legal rest.',
          modelVersion: 'wait-events-v0.9.5',
        },
      });
    } else {
      hasMissingBorderData = true;
      events.push({
        waitEventId: `border-${curr.countryCode}-${next.countryCode}-${idx}`,
        kind: 'BORDER_CROSSING',
        locationLabel: `${curr.countryCode} -> ${next.countryCode}`,
        countryCode: curr.countryCode,
        segmentId: curr.segmentId,
        startAtUtc: curr.exitAtUtc ?? curr.estimatedArrivalAt,
        endAtUtc: null,
        estimatedMinutes: null,
        actualMinutes: null,
        countsAsLegalRest: false,
        countsAsWorkingTime: true,
        idleFuelActive: false,
        sourceKind: 'UNAVAILABLE',
        provenance: {
          source: 'NONE',
          sourceVersion: null,
          retrievedAt: nowUtc,
          validFrom: null,
          validTo: null,
          forecastIssuedAt: null,
          forecastValidAt: null,
          confidence: 'UNAVAILABLE',
          coverage: 'UNAVAILABLE',
          valueKind: 'MISSING',
          assumption: 'Verified border wait time unavailable; system refuses to assign a fabricated fixed border wait.',
          modelVersion: 'wait-events-v0.9.5',
        },
      });
    }
  }

  let totalKnownWaitMinutes = 0;
  let idleMinutes = 0;
  for (const ev of events) {
    const mins = ev.actualMinutes ?? ev.estimatedMinutes;
    if (mins !== null && mins > 0) {
      totalKnownWaitMinutes += mins;
      if (ev.idleFuelActive) idleMinutes += mins;
    }
  }

  return {
    events,
    perSegmentWaitMinutes,
    perSegmentLoadingMinutes,
    perSegmentUnloadingMinutes,
    totalKnownWaitMinutes,
    idleFuelWaitHours: idleMinutes / 60,
    hasMissingBorderData,
  };
}
