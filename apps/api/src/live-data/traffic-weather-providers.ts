import { evaluateWeatherRoadRisk, MetNorwayAdapter } from '@freightos/routing';
import { ResilientHttpClient, sanitizeErrorMessage, sha256Hex } from './http-client';
import { TURKEY_CORRIDOR_GRIDS } from './providers';

export interface ParsedTrafficObservation {
  observationKey: string;
  observationKind: 'INDEX' | 'CLOSURE' | 'ROADWORK' | 'INCIDENT';
  region: string;
  corridorRef: string | null;
  roadName: string | null;
  direction: string;
  trafficIndex: number | null;
  trafficIndexAnadolu: number | null;
  trafficIndexAvrupa: number | null;
  severity: 'INFO' | 'LOW' | 'MEDIUM' | 'HIGH';
  startKm: string | null;
  endKm: string | null;
  reason: string | null;
  description: string | null;
  observedAt: Date;
  validUntil: Date | null;
  sourceUrl: string;
}

const IBB_CURRENT_URL = 'https://tkmservices.ibb.gov.tr/web/api/TrafficData/v1/TrafficIndex_Sc1_Cont';
const IBB_HISTORY_URL = 'https://api.ibb.gov.tr/tkmservices/api/TrafficData/v1/TrafficIndexHistory/1/5M';
const KGM_CLOSURES_URL = 'https://www.kgm.gov.tr/Sayfalar/KGM/SiteTr/YolDanisma/TrafigeKapaliYollar.aspx';

function decodeHtmlEntities(s: string): string {
  return s
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function trafficTime(raw: string) {
  // Offset-free IBB observations use Istanbul time. Preserve explicit offsets.
  if (typeof raw !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)?$/.test(raw)) return new Date(NaN);
  return new Date(/(?:Z|[+-]\d\d:\d\d)$/.test(raw) ? raw : raw + '+03:00');
}
function validIndex(n: unknown): n is number {
  return typeof n === 'number' && n >= 0 && n <= 100;
}

function parseTrDateTime(raw: string): Date | null {
  const m = /(\d{2})\.(\d{2})\.(\d{4})\s+(\d{2}):(\d{2})(?::(\d{2}))?/.exec(raw.trim());
  if (!m) return null;
  const [, dd, mm, yyyy, hh, mi, ss = '00'] = m;
  const iso = `${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}+03:00`;
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d : null;
}

/**
 * Pure parser for İBB TrafficIndexHistory XML/JSON response.
 */
export function parseIbbTrafficHistory(bodyText: string, sourceUrl = IBB_HISTORY_URL): ParsedTrafficObservation[] {
  const trimmed = bodyText.trim();
  const out: ParsedTrafficObservation[] = [];

  if (trimmed.startsWith('[')) {
    const arr = JSON.parse(trimmed) as Array<{ TrafficIndex?: number; TrafficIndexDate?: string }>;
    for (const item of arr) {
      if (!validIndex(item?.TrafficIndex) || !item.TrafficIndexDate) continue;
      const dt = trafficTime(item.TrafficIndexDate);
      if (!Number.isFinite(dt.getTime())) continue;
      out.push({
        observationKey: `IBB_HIST:${item.TrafficIndexDate}`,
        observationKind: 'INDEX',
        region: 'ISTANBUL',
        corridorRef: 'TR-34-ALL',
        roadName: 'İstanbul Geneli (5 dk Tarihsel)',
        direction: 'BIDIRECTIONAL',
        trafficIndex: Math.round(item.TrafficIndex),
        trafficIndexAnadolu: null,
        trafficIndexAvrupa: null,
        severity: item.TrafficIndex >= 65 ? 'HIGH' : item.TrafficIndex >= 45 ? 'MEDIUM' : 'LOW',
        startKm: null,
        endKm: null,
        reason: null,
        description: null,
        observedAt: dt,
        validUntil: new Date(dt.getTime() + 10 * 60_000),
        sourceUrl,
      });
    }
    return out;
  }

  // XML DataContract format (`<ResponseTrafficIndexHistory>...`)
  const blockRe = /<ResponseTrafficIndexHistory>([\s\S]*?)<\/ResponseTrafficIndexHistory>/g;
  let match: RegExpExecArray | null;
  while ((match = blockRe.exec(trimmed)) !== null) {
    const block = match[1] ?? '';
    const tiRaw = /<TrafficIndex>(\d+)<\/TrafficIndex>/.exec(block)?.[1];
    const dtRaw = /<TrafficIndexDate>([^<]+)<\/TrafficIndexDate>/.exec(block)?.[1];
    if (!tiRaw || !dtRaw) continue;
    const ti = Number(tiRaw);
    const dt = trafficTime(dtRaw);
    if (!validIndex(ti) || !Number.isFinite(dt.getTime())) continue;
    out.push({
      observationKey: `IBB_HIST:${dtRaw}`,
      observationKind: 'INDEX',
      region: 'ISTANBUL',
      corridorRef: 'TR-34-ALL',
      roadName: 'İstanbul Geneli (5 dk Tarihsel)',
      direction: 'BIDIRECTIONAL',
      trafficIndex: ti,
      trafficIndexAnadolu: null,
      trafficIndexAvrupa: null,
      severity: ti >= 65 ? 'HIGH' : ti >= 45 ? 'MEDIUM' : 'LOW',
      startKm: null,
      endKm: null,
      reason: null,
      description: null,
      observedAt: dt,
      validUntil: new Date(dt.getTime() + 10 * 60_000),
      sourceUrl,
    });
  }
  return out;
}

/**
 * Fetches live İBB Open Data traffic index (overall + Anadolu + Avrupa) plus 5-minute history.
 * License: Istanbul Metropolitan Municipality Open Data License.
 */
export async function fetchIbbTrafficObservations(
  client: ResilientHttpClient,
  timeoutMs: number,
  maxRetries: number,
) {
  const now = new Date();
  const observations: ParsedTrafficObservation[] = [];
  let durationMs = 0;
  let httpStatus = 0;

  const curRes = await client.request({
    url: IBB_CURRENT_URL,
    method: 'GET',
    headers: { Accept: 'application/json' },
    timeoutMs,
    maxRetries,
  });
  httpStatus = curRes.status;
  durationMs += curRes.durationMs;
  if (curRes.status === 200) {
    const body = curRes.body.toString('utf-8').trim();
    const json = JSON.parse(body) as { TI?: number; TI_An?: number; TI_Av?: number };
    if (validIndex(json?.TI)) {
      const bucket = now.toISOString().slice(0, 16);
      observations.push({
        observationKey: `IBB_LIVE:${bucket}`,
        observationKind: 'INDEX',
        region: 'ISTANBUL',
        corridorRef: 'TR-34-LIVE',
        roadName: 'İstanbul Geneli (Canlı İBB TI)',
        direction: 'BIDIRECTIONAL',
        trafficIndex: Math.round(json.TI),
        trafficIndexAnadolu: validIndex(json.TI_An) ? Math.round(json.TI_An) : null,
        trafficIndexAvrupa: validIndex(json.TI_Av) ? Math.round(json.TI_Av) : null,
        severity: json.TI >= 65 ? 'HIGH' : json.TI >= 45 ? 'MEDIUM' : 'LOW',
        startKm: null,
        endKm: null,
        reason: null,
        description: `Genel: %${json.TI} · Anadolu: %${json.TI_An ?? '?'} · Avrupa: %${json.TI_Av ?? '?'}`,
        observedAt: now,
        validUntil: new Date(now.getTime() + 15 * 60_000),
        sourceUrl: IBB_CURRENT_URL,
      });
    }
  }

  try {
    const histRes = await client.request({
      url: IBB_HISTORY_URL,
      method: 'GET',
      headers: { Accept: 'application/json, application/xml' },
      timeoutMs,
      maxRetries: 0,
    });
    durationMs += histRes.durationMs;
    if (histRes.status === 200) {
      const histRows = parseIbbTrafficHistory(histRes.body.toString('utf-8')).slice(0, 48);
      observations.push(...histRows.filter(row => row.observedAt <= now));
    }
  } catch {
    // Live current index remains valid even if optional 5M history times out.
  }

  return {
    sourceUrl: IBB_CURRENT_URL,
    httpStatus,
    durationMs,
    sha256: sha256Hex(JSON.stringify(observations.map((o) => [o.observationKey, o.trafficIndex]))),
    observations,
  };
}

/**
 * Pure HTML table parser for official KGM `TrafigeKapaliYollar.aspx` closed roads bulletin.
 */
export function parseKgmClosedRoadsHtml(html: string, sourceUrl = KGM_CLOSURES_URL): {
  observations: ParsedTrafficObservation[];
  rejected: number;
} {
  const observations: ParsedTrafficObservation[] = [];
  let rejected = 0;
  const trMatches = html.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) ?? [];

  for (const tr of trMatches) {
    const tdMatches = tr.match(/<td[^>]*>[\s\S]*?<\/td>/gi);
    if (!tdMatches || tdMatches.length < 12) continue;
    const cells = tdMatches.map((td) => decodeHtmlEntities(td.replace(/<[^>]+>/g, ' ')));
    const seqNo = cells[0] ?? '';
    if (!/^\d+$/.test(seqNo)) continue;

    const regionBranch = cells[2] ?? '';
    const roadCode = cells[3] ?? '';
    const roadName = cells[5] ?? '';
    const reason = cells[6] ?? '';
    const startKm = cells[7] ?? null;
    const endKm = cells[8] ?? null;
    const updatedRaw = cells[11] ?? '';
    const description = (cells[12] ?? '').slice(0, 580) || null;
    if (!roadCode && !roadName) {
      rejected++;
      continue;
    }

    const obsDate = parseTrDateTime(updatedRaw) ?? new Date();
    const isRoadwork = reason.toLocaleLowerCase('tr-TR').includes('çalışma');
    const isSevere = /heyelan|sel|çökme|kar|tipi|köprü/i.test(reason);

    observations.push({
      observationKey: `KGM_CLOSE:${roadCode}:${startKm ?? '0'}-${endKm ?? '0'}:${seqNo}`,
      observationKind: isRoadwork ? 'ROADWORK' : 'CLOSURE',
      region: regionBranch.slice(0, 80) || 'TR',
      corridorRef: roadCode.slice(0, 48) || null,
      roadName: roadName.slice(0, 240) || null,
      direction: 'BIDIRECTIONAL',
      trafficIndex: null,
      trafficIndexAnadolu: null,
      trafficIndexAvrupa: null,
      severity: isSevere ? 'HIGH' : 'MEDIUM',
      startKm: startKm?.slice(0, 24) || null,
      endKm: endKm?.slice(0, 24) || null,
      reason: reason.slice(0, 120) || null,
      description,
      observedAt: obsDate,
      validUntil: new Date(obsDate.getTime() + 12 * 3_600_000),
      sourceUrl,
    });
  }
  return { observations, rejected };
}

export async function fetchKgmRoadClosures(
  client: ResilientHttpClient,
  timeoutMs: number,
  maxRetries: number,
) {
  const res = await client.request({
    url: KGM_CLOSURES_URL,
    method: 'GET',
    headers: { Accept: 'text/html' },
    timeoutMs,
    maxRetries,
  });
  if (res.status !== 200) {
    throw new Error(`KGM_CLOSURES_HTTP_${res.status}`);
  }
  const parsed = parseKgmClosedRoadsHtml(res.body.toString('utf-8'));
  return {
    sourceUrl: KGM_CLOSURES_URL,
    httpStatus: res.status,
    durationMs: res.durationMs,
    sha256: res.sha256,
    ...parsed,
  };
}

/**
 * Fetches live corridor forecasts from MET Norway Locationforecast 2.0 (CC BY 4.0, commercial allowed)
 * and enriches each sample with defensible road-risk / icing assessments.
 */
export async function fetchMetNorwayCorridorForecasts(params: {
  contact: string | undefined;
  timeoutMs: number;
}) {
  if (!params.contact) {
    return {
      configured: false,
      sourceUrl: 'https://api.met.no/weatherapi/locationforecast/2.0/compact',
      durationMs: 0,
      points: [],
      errorCode: 'MET_NORWAY_CONTACT_MISSING',
      errorMessage: 'MET_NORWAY_CONTACT (real User-Agent contact required by CC BY 4.0 ToS) is not set.',
    };
  }

  const started = Date.now();
  const now = new Date();
  // Use 4 representative corridor hubs per batch to respect MetNorwayAdapter's polite 4-call cap
  const adapter = new MetNorwayAdapter(params.contact);
  const hubs = TURKEY_CORRIDOR_GRIDS.slice(0, 4);
  const etaHours = [0, 6, 12];
  const specs = hubs.flatMap((hub, idx) =>
    etaHours.map((h) => ({
      sampleId: `met-${idx}-${h}`,
      legId: `met-${hub.name.toLowerCase()}`,
      segmentId: `met-grid-${idx}-${h}`,
      lat: hub.lat,
      lng: hub.lon,
      etaUtc: new Date(now.getTime() + h * 3_600_000).toISOString(),
      reason: 'PERIODIC_STEP' as const,
    })),
  );

  try {
    const res = await adapter.getBatchForecast(specs, { nowUtc: now.toISOString() });
    const points = res.samples
      .filter((s) => s.forecastValidAt)
      .map((s) => {
        const risk = evaluateWeatherRoadRisk({
          temperatureC: s.temperatureC,
          rainMmPerHr: s.rainMmPerHr,
          snowCmPerHr: s.snowCmPerHr,
          windSpeedKmh: s.windSpeedKmh,
          visibilityM: s.visibilityM,
        });
        return {
          gridLat: s.lat.toFixed(2),
          gridLon: s.lng.toFixed(2),
          forecastIssuedAt: s.forecastIssuedAt ? new Date(s.forecastIssuedAt) : now,
          validAt: new Date(s.forecastValidAt!),
          temperatureC: s.temperatureC !== null ? s.temperatureC.toFixed(2) : null,
          precipitationMm: s.rainMmPerHr !== null ? s.rainMmPerHr.toFixed(2) : null,
          snowCmPerHr: s.snowCmPerHr !== null ? s.snowCmPerHr.toFixed(2) : null,
          visibilityM: s.visibilityM,
          windSpeedKmh: s.windSpeedKmh !== null ? s.windSpeedKmh.toFixed(2) : null,
          windDirectionDeg: s.windFromDeg !== null ? s.windFromDeg.toFixed(2) : null,
          elevationM: null,
          icingRisk: risk.icingRisk,
          headwindKmh: null,
          roadRiskLevel: risk.overallRiskLevel,
          isNonCommercialDev: false,
        };
      });
    return {
      configured: true,
      sourceUrl: 'https://api.met.no/weatherapi/locationforecast/2.0/compact',
      durationMs: Date.now() - started,
      points,
      errorCode: points.length === 0 ? 'MET_NORWAY_EMPTY' : null,
      errorMessage: null,
    };
  } catch (err) {
    return {
      configured: true,
      sourceUrl: 'https://api.met.no/weatherapi/locationforecast/2.0/compact',
      durationMs: Date.now() - started,
      points: [],
      errorCode: 'MET_NORWAY_FETCH_ERROR',
      errorMessage: sanitizeErrorMessage(err),
    };
  }
}
