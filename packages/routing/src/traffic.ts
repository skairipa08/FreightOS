import type {
  DataProvenance,
  RouteSegment,
  TrafficIncident,
  TrafficSummary,
} from '@freightos/contracts';
import { getLocalHourAndDayOfWeek } from './timeline';

export interface TrafficSegmentQueryItem {
  segmentId: string;
  countryCode: string;
  roadClass: RouteSegment['roadClass'];
  distanceKm: number;
  drivingMinutes: number;
  entryAtUtc: string;
  localTimeZone: string;
  trafficDelayIncludedInEta: boolean;
  trafficDelayMinutesIncluded: number;
}

export interface TrafficProviderRequest {
  segments: readonly TrafficSegmentQueryItem[];
  nowUtc: string;
  quoteAsOfUtc?: string | null;
}

export interface TrafficSegmentResult {
  segmentId: string;
  coverageStatus: 'FULL' | 'PARTIAL' | 'UNAVAILABLE';
  additionalDelayMinutes: number;
  historicalFactorApplied: number;
  incidents: TrafficIncident[];
}

export interface TrafficProviderResult {
  coverageStatus: 'FULL' | 'PARTIAL' | 'UNAVAILABLE';
  mode: TrafficSummary['mode'];
  segmentResults: TrafficSegmentResult[];
  provenance: DataProvenance;
}

export interface TrafficProvider {
  readonly providerId: string;
  readonly isSyntheticTestOnly: boolean;
  getTrafficForSegments(req: TrafficProviderRequest): Promise<TrafficProviderResult>;
}

/**
 * Unconfigured traffic provider returns UNAVAILABLE without ever inventing fake speeds or zero delay.
 */
export class UnconfiguredTrafficProvider implements TrafficProvider {
  readonly providerId = 'NONE';
  readonly isSyntheticTestOnly = false;

  async getTrafficForSegments(req: TrafficProviderRequest): Promise<TrafficProviderResult> {
    return {
      coverageStatus: 'UNAVAILABLE',
      mode: 'UNAVAILABLE',
      segmentResults: req.segments.map(s => ({
        segmentId: s.segmentId,
        coverageStatus: 'UNAVAILABLE',
        additionalDelayMinutes: 0,
        historicalFactorApplied: 1.0,
        incidents: [],
      })),
      provenance: {
        source: 'NONE',
        sourceVersion: null,
        retrievedAt: req.nowUtc,
        validFrom: null,
        validTo: null,
        forecastIssuedAt: null,
        forecastValidAt: null,
        confidence: 'UNAVAILABLE',
        coverage: 'UNAVAILABLE',
        valueKind: 'MISSING',
        assumption: 'No live or historical traffic provider configured; missing traffic delay is never fabricated or asserted as verified zero.',
        modelVersion: null,
      },
    };
  }
}

/**
 * Surfaces traffic delays already embedded in a real routing provider's ETA
 * (e.g. HERE Routing v8 `duration` vs `baseDuration`) without making extra API calls
 * and without double-counting delays. Strictly returns UNAVAILABLE when no segments
 * carry embedded traffic evidence — never fabricates zero delay.
 */
export class EmbeddedRouteTrafficProvider implements TrafficProvider {
  readonly providerId = 'ROUTING_EMBEDDED';
  readonly isSyntheticTestOnly = false;

  async getTrafficForSegments(req: TrafficProviderRequest): Promise<TrafficProviderResult> {
    const withEmbedded = req.segments.filter(s => s.trafficDelayIncludedInEta);
    if (withEmbedded.length === 0) {
      return {
        coverageStatus: 'UNAVAILABLE',
        mode: 'UNAVAILABLE',
        segmentResults: req.segments.map(s => ({
          segmentId: s.segmentId,
          coverageStatus: 'UNAVAILABLE',
          additionalDelayMinutes: 0,
          historicalFactorApplied: 1.0,
          incidents: [],
        })),
        provenance: {
          source: this.providerId,
          sourceVersion: null,
          retrievedAt: req.nowUtc,
          validFrom: null,
          validTo: null,
          forecastIssuedAt: null,
          forecastValidAt: null,
          confidence: 'UNAVAILABLE',
          coverage: 'UNAVAILABLE',
          valueKind: 'MISSING',
          assumption: 'Routing provider did not embed live traffic delays in segment ETAs; missing delay is never asserted as zero.',
          modelVersion: null,
        },
      };
    }

    const allCovered = withEmbedded.length === req.segments.length;
    const coverageStatus = allCovered ? 'FULL' : 'PARTIAL';

    return {
      coverageStatus,
      mode: 'LIVE_AND_HISTORICAL',
      segmentResults: req.segments.map(s => ({
        segmentId: s.segmentId,
        coverageStatus: s.trafficDelayIncludedInEta ? 'FULL' : 'UNAVAILABLE',
        additionalDelayMinutes: 0, // Already embedded in provider ETA; never double-count.
        historicalFactorApplied: 1.0,
        incidents: [],
      })),
      provenance: {
        source: this.providerId,
        sourceVersion: 'embedded-eta-v1',
        retrievedAt: req.nowUtc,
        validFrom: req.nowUtc,
        validTo: null,
        forecastIssuedAt: req.nowUtc,
        forecastValidAt: null,
        confidence: allCovered ? 'MEDIUM' : 'LOW',
        coverage: coverageStatus,
        valueKind: 'MEASURED',
        assumption: 'Traffic delay extracted from routing provider ETA (baseDuration vs duration); zero additional delay added to prevent double-counting.',
        modelVersion: null,
      },
    };
  }
}

/**
 * Deterministic synthetic traffic provider for development and tests:
 * - Respects provider ETA trafficDelayIncludedInEta to NEVER double-count traffic delay.
 * - Ignores live incidents for future departures (> 6h ahead), falling back cleanly to historical day-of-week/hour patterns.
 * - Never active in production (`NODE_ENV === 'production'`).
 */
export class FixtureTrafficProvider implements TrafficProvider {
  readonly providerId = 'FIXTURE_TRAFFIC';
  readonly isSyntheticTestOnly = true;
  private readonly coveredCountries = new Set(['DE', 'AT', 'HU', 'FR', 'IT', 'NL', 'BE', 'PL', 'BG', 'RO', 'TR']);

  constructor(
    private readonly options: {
      simulatedIncidentsByCountry?: Record<string, { description: string; delayMinutes: number; kind?: TrafficIncident['kind'] }>;
    } = {},
  ) {}

  async getTrafficForSegments(req: TrafficProviderRequest): Promise<TrafficProviderResult> {
    const referenceNowMs = Date.parse(req.quoteAsOfUtc ?? req.nowUtc);
    let anyCovered = false;
    let anyUncovered = false;
    let ignoredLiveForFuture = false;
    let usedLive = false;

    const results: TrafficSegmentResult[] = req.segments.map(seg => {
      const code = seg.countryCode.toUpperCase();
      if (!this.coveredCountries.has(code)) {
        anyUncovered = true;
        return {
          segmentId: seg.segmentId,
          coverageStatus: 'UNAVAILABLE',
          additionalDelayMinutes: 0,
          historicalFactorApplied: 1.0,
          incidents: [],
        };
      }
      anyCovered = true;

      // Anti-double-count rule: if upstream routing provider already baked traffic delay into drivingMinutes/ETA, do NOT add delay twice!
      if (seg.trafficDelayIncludedInEta) {
        return {
          segmentId: seg.segmentId,
          coverageStatus: 'FULL',
          additionalDelayMinutes: 0,
          historicalFactorApplied: 1.0,
          incidents: [],
        };
      }

      const { localHour, dayOfWeek } = getLocalHourAndDayOfWeek(seg.entryAtUtc, seg.localTimeZone);
      const isWeekday = dayOfWeek >= 1 && dayOfWeek <= 5;
      const isPeakHour = isWeekday && ((localHour >= 7 && localHour <= 9) || (localHour >= 16 && localHour <= 18));
      const historicalFactor = isPeakHour ? 1.12 : dayOfWeek === 0 ? 0.98 : 1.03;
      const historicalExtra = Math.max(0, Math.round(seg.drivingMinutes * (historicalFactor - 1)));

      const segEntryMs = Date.parse(seg.entryAtUtc);
      const isNearTerm = Number.isFinite(segEntryMs) && segEntryMs <= referenceNowMs + 6 * 3600_000;

      const incidents: TrafficIncident[] = [];
      let incidentExtra = 0;

      const customIncident = this.options.simulatedIncidentsByCountry?.[code];
      if (customIncident) {
        if (isNearTerm) {
          usedLive = true;
          incidentExtra = customIncident.delayMinutes;
          incidents.push({
            incidentId: `inc-fix-${seg.segmentId}`,
            kind: customIncident.kind ?? 'CONGESTION',
            severity: customIncident.delayMinutes >= 30 ? 'HIGH' : 'MEDIUM',
            segmentId: seg.segmentId,
            delayMinutes: customIncident.delayMinutes,
            validFrom: req.nowUtc,
            validTo: new Date(referenceNowMs + 6 * 3600_000).toISOString(),
            description: customIncident.description,
            source: 'FIXTURE_TRAFFIC',
          });
        } else {
          // Critical Sprint 09.5 rule: live current incidents MUST NOT blindly be applied to future departures!
          ignoredLiveForFuture = true;
        }
      }

      return {
        segmentId: seg.segmentId,
        coverageStatus: 'FULL',
        additionalDelayMinutes: historicalExtra + incidentExtra,
        historicalFactorApplied: historicalFactor,
        incidents,
      };
    });

    const coverageStatus: TrafficProviderResult['coverageStatus'] = !anyCovered
      ? 'UNAVAILABLE'
      : anyUncovered
        ? 'PARTIAL'
        : 'FULL';

    const mode: TrafficSummary['mode'] =
      coverageStatus === 'UNAVAILABLE'
        ? 'UNAVAILABLE'
        : usedLive
          ? 'LIVE_AND_HISTORICAL'
          : ignoredLiveForFuture
            ? 'LIVE_IGNORED_FUTURE_DEPARTURE'
            : 'HISTORICAL_ONLY';

    return {
      coverageStatus,
      mode,
      segmentResults: results,
      provenance: {
        source: 'FIXTURE_TRAFFIC',
        sourceVersion: 'fixture-traffic-0.9.5',
        retrievedAt: req.nowUtc,
        validFrom: req.nowUtc,
        validTo: new Date(referenceNowMs + 3600_000).toISOString(),
        forecastIssuedAt: req.nowUtc,
        forecastValidAt: req.segments[0]?.entryAtUtc ?? req.nowUtc,
        confidence: coverageStatus === 'FULL' ? 'MEDIUM' : coverageStatus === 'PARTIAL' ? 'LOW' : 'UNAVAILABLE',
        coverage: coverageStatus,
        valueKind: 'SYNTHETIC_FIXTURE',
        assumption: 'Synthetic fixture day-of-week/hour traffic model for test & demo; live incidents skipped beyond +6h departure horizon.',
        modelVersion: 'fixture-traffic-v0.9.5',
      },
    };
  }
}

export function evaluateRouteTrafficSummary(params: {
  segments: readonly RouteSegment[];
  providerResult: TrafficProviderResult;
}): TrafficSummary {
  const { segments, providerResult } = params;
  const resultMap = new Map(providerResult.segmentResults.map(r => [r.segmentId, r]));

  const includedInProviderEta = segments.some(s => s.trafficDelayIncludedInEta);
  let includedDelay = 0;
  let additionalDelay = 0;
  const allIncidents: TrafficIncident[] = [];

  for (const s of segments) {
    if (s.trafficDelayIncludedInEta) {
      includedDelay += s.trafficDelayMinutesIncluded;
    }
    const r = resultMap.get(s.segmentId);
    if (r) {
      if (!s.trafficDelayIncludedInEta) {
        additionalDelay += r.additionalDelayMinutes;
      }
      allIncidents.push(...r.incidents);
    }
  }

  return {
    coverageStatus: providerResult.coverageStatus,
    mode: providerResult.mode,
    totalDelayMinutes:
      providerResult.coverageStatus === 'UNAVAILABLE' && !includedInProviderEta
        ? null
        : includedDelay + additionalDelay,
    includedInProviderEta,
    additionalDelayMinutes:
      providerResult.coverageStatus === 'UNAVAILABLE' ? null : additionalDelay,
    incidents: allIncidents,
    provenance: providerResult.provenance,
  };
}
