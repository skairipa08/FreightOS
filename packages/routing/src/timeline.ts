import type {
  RouteLeg,
  RouteSegment,
  SegmentDurationBreakdown,
} from '@freightos/contracts';

const COUNTRY_DEFAULT_TIMEZONE: Record<string, string> = {
  TR: 'Europe/Istanbul',
  BG: 'Europe/Sofia',
  RO: 'Europe/Bucharest',
  RS: 'Europe/Belgrade',
  HU: 'Europe/Budapest',
  AT: 'Europe/Vienna',
  DE: 'Europe/Berlin',
  FR: 'Europe/Paris',
  IT: 'Europe/Rome',
  NL: 'Europe/Amsterdam',
  BE: 'Europe/Brussels',
  PL: 'Europe/Warsaw',
  CZ: 'Europe/Prague',
  SK: 'Europe/Bratislava',
  SI: 'Europe/Ljubljana',
  HR: 'Europe/Zagreb',
  CH: 'Europe/Zurich',
  ES: 'Europe/Madrid',
  PT: 'Europe/Lisbon',
  GB: 'Europe/London',
};

export function countryToDefaultTimeZone(countryCode: string | null | undefined): string {
  if (!countryCode) return 'UTC';
  return COUNTRY_DEFAULT_TIMEZONE[countryCode.toUpperCase()] ?? 'UTC';
}

/**
 * Formats a UTC ISO instant into a deterministic local wall-clock ISO-like string
 * in the target IANA timezone, accurately handling DST transitions and midnight crossings.
 */
export function formatLocalIsoInTimeZone(utcIso: string, timeZone: string): string {
  const date = new Date(utcIso);
  if (!Number.isFinite(date.getTime())) return utcIso;

  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(date);

    const get = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find(p => p.type === type)?.value ?? '00';
    // Guard against hour=24 edge case in some Intl implementations at midnight
    const hrRaw = get('hour');
    const hr = hrRaw === '24' ? '00' : hrRaw;

    const tzParts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'shortOffset',
    }).formatToParts(date);
    const offsetRaw = tzParts.find(p => p.type === 'timeZoneName')?.value ?? 'GMT';
    const normalizedOffset = normalizeGmtOffset(offsetRaw);

    return `${get('year')}-${get('month')}-${get('day')}T${hr}:${get('minute')}:${get('second')}${normalizedOffset}`;
  } catch {
    return date.toISOString();
  }
}

function normalizeGmtOffset(gmtOffset: string): string {
  if (gmtOffset === 'GMT' || gmtOffset === 'UTC') return '+00:00';
  const match = /^GMT([+-])(\d{1,2})(?::?(\d{2}))?$/.exec(gmtOffset);
  if (!match) return '+00:00';
  const sign = match[1];
  const hh = match[2].padStart(2, '0');
  const mm = (match[3] ?? '00').padStart(2, '0');
  return `${sign}${hh}:${mm}`;
}

export function getLocalHourAndDayOfWeek(utcIso: string, timeZone: string): {
  localDate: string;
  localHour: number;
  dayOfWeek: number; // 0=Sun..6=Sat
} {
  const date = new Date(utcIso);
  if (!Number.isFinite(date.getTime())) {
    return { localDate: utcIso.slice(0, 10), localHour: 12, dayOfWeek: 1 };
  }
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      weekday: 'short',
      hour12: false,
    }).formatToParts(date);
    const get = (t: Intl.DateTimeFormatPartTypes) => parts.find(p => p.type === t)?.value ?? '';
    const hourStr = get('hour') === '24' ? '00' : get('hour');
    const wd = get('weekday').toLowerCase();
    const dayMap: Record<string, number> = {
      sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6,
    };
    return {
      localDate: `${get('year')}-${get('month')}-${get('day')}`,
      localHour: Number.parseInt(hourStr || '0', 10),
      dayOfWeek: dayMap[wd.slice(0, 3)] ?? date.getUTCDay(),
    };
  } catch {
    return {
      localDate: date.toISOString().slice(0, 10),
      localHour: date.getUTCHours(),
      dayOfWeek: date.getUTCDay(),
    };
  }
}

export function addMinutesToIso(iso: string, minutes: number): string {
  const baseMs = Date.parse(iso);
  if (!Number.isFinite(baseMs)) return iso;
  return new Date(baseMs + Math.round(minutes) * 60_000).toISOString();
}

/**
 * Computes initial compass forward bearing [0, 360) degrees clockwise from True North
 * from two `[lng, lat]` coordinates. Used exclusively for wind-vector alignment — NEVER for distance!
 */
export function computeForwardBearingDeg(
  startCoord: readonly [number, number] | null | undefined,
  endCoord: readonly [number, number] | null | undefined,
): number | null {
  if (!startCoord || !endCoord) return null;
  const [lng1Deg, lat1Deg] = startCoord;
  const [lng2Deg, lat2Deg] = endCoord;
  if (Math.abs(lng1Deg - lng2Deg) < 1e-7 && Math.abs(lat1Deg - lat2Deg) < 1e-7) return null;

  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;

  const lat1 = toRad(lat1Deg);
  const lat2 = toRad(lat2Deg);
  const dLng = toRad(lng2Deg - lng1Deg);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return ((toDeg(Math.atan2(y, x)) % 360) + 360) % 360;
}

export function interpolateGeometryCoordAtRatio(
  geometry: ReadonlyArray<readonly [number, number]>,
  ratio: number,
): [number, number] | null {
  if (geometry.length === 0) return null;
  if (geometry.length === 1) return [geometry[0][0], geometry[0][1]];
  const clamped = Math.max(0, Math.min(1, ratio));
  const pos = clamped * (geometry.length - 1);
  const idx = Math.floor(pos);
  const next = Math.min(geometry.length - 1, idx + 1);
  const frac = pos - idx;
  const lng = geometry[idx][0] + (geometry[next][0] - geometry[idx][0]) * frac;
  const lat = geometry[idx][1] + (geometry[next][1] - geometry[idx][1]) * frac;
  return [Number(lng.toFixed(5)), Number(lat.toFixed(5))];
}

export interface AdaptiveWeatherSampleSpec {
  sampleId: string;
  legId: string;
  segmentId: string;
  lat: number;
  lng: number;
  etaUtc: string;
  reason: 'PERIODIC_STEP' | 'BORDER_TRANSITION' | 'STEEP_GRADE' | 'PAYLOAD_CHANGE' | 'DIRECTION_SHIFT';
}

/**
 * Generates adaptive weather sample coordinates (CPIE ref pp. 7–8):
 * ~35 km / 45 min intervals, plus mandatory extra samples at country borders, steep grades (>= 3.5%),
 * payload changes between legs, and sharp bearing shifts (>= 45 deg).
 * Keeps API batch count small while avoiding single departure-time weather approximations.
 */
export function buildAdaptiveWeatherSamplePoints(
  legs: readonly RouteLeg[],
  stepKm = 40,
  stepMinutes = 45,
): AdaptiveWeatherSampleSpec[] {
  const specs: AdaptiveWeatherSampleSpec[] = [];
  const seenBucket = new Set<string>();
  let prevCountry: string | null = null;
  let prevPayloadKg: number | null = null;
  let prevBearing: number | null = null;

  for (const leg of legs) {
    const legDist = Math.max(1, leg.segments.reduce((acc, s) => acc + s.distanceKm, 0));
    let cumKm = 0;
    let sinceLastKm = stepKm;
    let sinceLastMin = stepMinutes;

    for (const seg of leg.segments) {
      const ratioStart = cumKm / legDist;
      const ratioEnd = (cumKm + seg.distanceKm) / legDist;
      cumKm += seg.distanceKm;

      const startPt = seg.startCoord ?? interpolateGeometryCoordAtRatio(leg.geometry, ratioStart);
      const endPt = seg.endCoord ?? interpolateGeometryCoordAtRatio(leg.geometry, ratioEnd);
      const midPt = interpolateGeometryCoordAtRatio(leg.geometry, (ratioStart + ratioEnd) / 2) ?? endPt ?? startPt;
      if (!midPt) continue;

      const isBorder = prevCountry !== null && prevCountry !== seg.countryCode;
      const isSteep = seg.averageGradePct !== null && Math.abs(seg.averageGradePct) >= 3.5;
      const isPayloadChange = prevPayloadKg !== null && prevPayloadKg !== leg.payloadKg;
      const bearing = seg.bearingDeg ?? computeForwardBearingDeg(startPt, endPt);
      const isDirectionShift =
        prevBearing !== null
        && bearing !== null
        && Math.abs(((bearing - prevBearing + 540) % 360) - 180) >= 45;

      sinceLastKm += seg.distanceKm;
      sinceLastMin += seg.drivingMinutes;

      const reason: AdaptiveWeatherSampleSpec['reason'] | null = isBorder
        ? 'BORDER_TRANSITION'
        : isPayloadChange
          ? 'PAYLOAD_CHANGE'
          : isSteep
            ? 'STEEP_GRADE'
            : isDirectionShift
              ? 'DIRECTION_SHIFT'
              : sinceLastKm >= stepKm || sinceLastMin >= stepMinutes
                ? 'PERIODIC_STEP'
                : null;

      if (reason) {
        const etaUtc = seg.entryAtUtc ?? seg.estimatedArrivalAt;
        // Spatial (~11 km grid) + 1-hour bucket deduplication prevents redundant weather calls
        const bucketKey = `${midPt[1].toFixed(1)},${midPt[0].toFixed(1)}@${etaUtc.slice(0, 13)}`;
        if (!seenBucket.has(bucketKey)) {
          seenBucket.add(bucketKey);
          specs.push({
            sampleId: `wx-${leg.legId}-${seg.segmentId}-${specs.length}`,
            legId: leg.legId,
            segmentId: seg.segmentId,
            lat: midPt[1],
            lng: midPt[0],
            etaUtc,
            reason,
          });
        }
        sinceLastKm = 0;
        sinceLastMin = 0;
      }

      prevCountry = seg.countryCode;
      prevPayloadKg = leg.payloadKg;
      if (bearing !== null) prevBearing = bearing;
    }
  }

  return specs;
}

export function sumSegmentBreakdowns(
  segments: readonly RouteSegment[],
): SegmentDurationBreakdown {
  let drivingMinutes = 0;
  let trafficDelayMinutes = 0;
  let waitMinutes = 0;
  let loadingMinutes = 0;
  let unloadingMinutes = 0;
  let workingMinutes = 0;
  let breakMinutes = 0;
  let restMinutes = 0;
  let ferryMinutes = 0;

  for (const s of segments) {
    const bd = s.durationBreakdown;
    if (bd) {
      drivingMinutes += bd.drivingMinutes;
      trafficDelayMinutes += bd.trafficDelayMinutes;
      waitMinutes += bd.waitMinutes;
      loadingMinutes += bd.loadingMinutes;
      unloadingMinutes += bd.unloadingMinutes;
      workingMinutes += bd.workingMinutes;
      breakMinutes += bd.breakMinutes;
      restMinutes += bd.restMinutes;
      ferryMinutes += bd.ferryMinutes;
    } else {
      drivingMinutes += s.drivingMinutes;
      waitMinutes += s.borderWaitMinutes ?? 0;
      if (s.trafficDelayIncludedInEta) trafficDelayMinutes += s.trafficDelayMinutesIncluded;
      if (s.roadClass === 'FERRY') ferryMinutes += s.drivingMinutes;
    }
  }

  const calendarDurationMinutes =
    drivingMinutes + trafficDelayMinutes + waitMinutes + loadingMinutes + unloadingMinutes + breakMinutes + restMinutes;
  return {
    drivingMinutes,
    trafficDelayMinutes,
    waitMinutes,
    loadingMinutes,
    unloadingMinutes,
    workingMinutes,
    breakMinutes,
    restMinutes,
    ferryMinutes,
    calendarDurationMinutes,
  };
}
