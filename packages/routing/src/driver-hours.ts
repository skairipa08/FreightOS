import type {
  DriverComplianceSummary,
  DriverInitialStateInput,
  DriverRuleRegime,
  OperationalWaitEvent,
  ScheduledRestEvent,
} from '@freightos/contracts';
import { addMinutesToIso, countryToDefaultTimeZone, formatLocalIsoInTimeZone } from './timeline';

export interface DriverRuleConstants {
  ruleVersion: string;
  continuousDriveLimitMin: number;
  mandatoryBreakMin: number;
  dailyDriveRegularMin: number;
  dailyDriveExtendedMin: number;
  maxExtendedDaysPerWeek: number;
  weeklyDriveLimitMin: number;
  fortnightlyDriveLimitMin: number;
  dailyRestRegularMin: number;
  dailyRestReducedMin: number;
  maxReducedDailyRestsPerPeriod: number;
  weeklyRestRegularMin: number;
  weeklyRestReducedMin: number;
  maxHoursBetweenWeeklyRests: number;
  multiManningCycleRestMin: number;
  multiManningCycleMaxDriveMin: number;
}

export function getDriverRuleset(regime: DriverRuleRegime, effectiveDate = '2026-12-11'): DriverRuleConstants {
  // Türkiye domestic road freight (>3.5t): Karayolları Trafik Yönetmeliği Md. 98
  // Conservative domestic ceiling: 9h daily (no 10h extension), 4.5h continuous / 45m break
  // (split min 15m blocks), 11h daily rest (9h max 3x/wk), 24h weekly rest after max 6x24h,
  // 90h fortnightly. International routes must select AETR.
  if (regime === 'TR_KTY_M98') {
    return {
      ruleVersion: `TR_KTY_M98_${effectiveDate}`,
      continuousDriveLimitMin: 270, // 4h30
      mandatoryBreakMin: 45,
      dailyDriveRegularMin: 540, // 9h
      dailyDriveExtendedMin: 540, // Conservative KTY m.98 domestic ceiling (no 10h extension)
      maxExtendedDaysPerWeek: 0,
      weeklyDriveLimitMin: 3240, // 6 x 9h = 54h effective cycle limit under KTY m.98
      fortnightlyDriveLimitMin: 5400, // 90h across 2 consecutive weeks
      dailyRestRegularMin: 660, // 11h continuous
      dailyRestReducedMin: 540, // 9h max 3x/week
      maxReducedDailyRestsPerPeriod: 3,
      weeklyRestRegularMin: 1440, // 24h hafta tatili under KTY m.98
      weeklyRestReducedMin: 1440, // 24h (minimum weekly rest)
      maxHoursBetweenWeeklyRests: 144, // 6 x 24h periods
      multiManningCycleRestMin: 540, // 9h
      multiManningCycleMaxDriveMin: 1080, // Conservative 2 x 9h cycle
    };
  }

  // Mobility Package I (Regulation (EU) 2020/1054 amending (EC) 561/2006) & UNECE AETR core driving/rest limits
  if (regime === 'AETR') {
    return {
      ruleVersion: `AETR_UNECE_${effectiveDate}`,
      continuousDriveLimitMin: 270, // 4h30
      mandatoryBreakMin: 45,
      dailyDriveRegularMin: 540, // 9h
      dailyDriveExtendedMin: 600, // 10h max 2x/wk
      maxExtendedDaysPerWeek: 2,
      weeklyDriveLimitMin: 3360, // 56h
      fortnightlyDriveLimitMin: 5400, // 90h
      dailyRestRegularMin: 660, // 11h
      dailyRestReducedMin: 540, // 9h max 3x between weekly rests
      maxReducedDailyRestsPerPeriod: 3,
      weeklyRestRegularMin: 2700, // 45h
      weeklyRestReducedMin: 1440, // 24h
      maxHoursBetweenWeeklyRests: 144, // 6 x 24h periods
      multiManningCycleRestMin: 540, // 9h within 30h cycle
      multiManningCycleMaxDriveMin: 1200, // 2 x 10h or 2 x 9h equivalent cycle
    };
  }

  return {
    ruleVersion: `EU_561_2006_MP2020_${effectiveDate}`,
    continuousDriveLimitMin: 270, // 4.5h Art. 7
    mandatoryBreakMin: 45,
    dailyDriveRegularMin: 540, // 9h Art. 6(1)
    dailyDriveExtendedMin: 600, // 10h twice weekly Art. 6(1)
    maxExtendedDaysPerWeek: 2,
    weeklyDriveLimitMin: 3360, // 56h Art. 6(2)
    fortnightlyDriveLimitMin: 5400, // 90h Art. 6(3)
    dailyRestRegularMin: 660, // 11h Art. 8(2)
    dailyRestReducedMin: 540, // 9h max 3x Art. 8(4)
    maxReducedDailyRestsPerPeriod: 3,
    weeklyRestRegularMin: 2700, // 45h Art. 8(6) (prohibited in cabin under 2020/1054)
    weeklyRestReducedMin: 1440, // 24h (compensation required within 3 weeks under Art. 8(6))
    maxHoursBetweenWeeklyRests: 144, // 6 x 24h periods
    multiManningCycleRestMin: 540, // 9h within 30h Art. 8(5)
    multiManningCycleMaxDriveMin: 1200, // Two drivers alternating
  };
}

export interface DriverScheduleSegmentInput {
  segmentId: string;
  countryCode: string;
  drivingMinutes: number;
  trafficDelayMinutes: number;
  waitMinutes: number;
  ferryRestQualifiedMinutes?: number;
}

export interface SimulateDriverHoursParams {
  departureAtUtc: string;
  promisedDeliveryAtUtc?: string | null;
  driverState?: DriverInitialStateInput;
  segments: readonly DriverScheduleSegmentInput[];
  waitEvents?: readonly OperationalWaitEvent[];
}

export interface SegmentRestAllocation {
  segmentId: string;
  breakMinutes: number;
  restMinutes: number;
  events: ScheduledRestEvent[];
}

export interface DriverSimulationResult {
  summary: DriverComplianceSummary;
  perSegment: SegmentRestAllocation[];
  estimatedArrivalUtc: string;
}

const atMillisecondPrecision = (minutes: number) => Math.round(minutes * 60_000) / 60_000;

function safeNonNegativeFinite(value: number | undefined | null, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;
}

export function nextMondayMidnightUtc(cursorIso: string, refTz: 'Europe/Istanbul' | 'UTC'): string {
  const cursorMs = Date.parse(cursorIso);
  if (!Number.isFinite(cursorMs)) return cursorIso;
  if (refTz === 'Europe/Istanbul') {
    // Türkiye permanently observes UTC+03:00 since 2016 (no DST).
    const offsetMs = 3 * 3_600_000;
    const local = new Date(cursorMs + offsetMs);
    const dow = local.getUTCDay(); // 0=Sun..6=Sat
    const daysUntilMonday = dow === 0 ? 1 : 8 - dow;
    const nextMonLocalMs = Date.UTC(
      local.getUTCFullYear(),
      local.getUTCMonth(),
      local.getUTCDate() + daysUntilMonday,
      0,
      0,
      0,
      0,
    );
    return new Date(nextMonLocalMs - offsetMs).toISOString();
  }
  const utc = new Date(cursorMs);
  const dow = utc.getUTCDay();
  const daysUntilMonday = dow === 0 ? 1 : 8 - dow;
  return new Date(
    Date.UTC(
      utc.getUTCFullYear(),
      utc.getUTCMonth(),
      utc.getUTCDate() + daysUntilMonday,
      0,
      0,
      0,
      0,
    ),
  ).toISOString();
}

/**
 * Deterministically simulates EU 561/2006 (+ 2020/1054) / AETR breaks, daily rests, and weekly rests
 * across route segments and operational waits.
 *
 * Critical safeguards:
 * - If `driverState` is omitted or `historyKnown === false`, NEVER assumes a freshly rested driver
 *   and NEVER returns `COMPLIANT_VERIFIED` or `MEETS_WINDOW` (`UNVERIFIED_MISSING_DRIVER_HISTORY` instead).
 * - Operational waits (border, customs, loading, unloading, terminal) NEVER count as legally valid rest!
 * - Evaluates delivery window compliance strictly against calendar total arrival (driving + traffic + waits + breaks + rests).
 */
export function simulateDriverHours(params: SimulateDriverHoursParams): DriverSimulationResult {
  const depMs = Date.parse(params.departureAtUtc);
  if (!Number.isFinite(depMs)) {
    throw new RangeError(`INVALID_DEPARTURE_AT_UTC:${params.departureAtUtc}`);
  }
  const effectiveDate = params.driverState?.regimeEffectiveDate ?? params.departureAtUtc.slice(0, 10);
  const regimeSelected =
    params.driverState?.regimeSelected !== undefined
      ? params.driverState.regimeSelected
      : params.driverState?.regime !== undefined;
  const multiManningKnown =
    params.driverState?.multiManningKnown !== undefined
      ? params.driverState.multiManningKnown
      : params.driverState?.multiManning !== undefined;
  const fortnightlyDrivingKnown =
    params.driverState?.fortnightlyDrivingKnown !== undefined
      ? params.driverState.fortnightlyDrivingKnown
      : params.driverState?.fortnightlyDrivingUsedMinutes !== undefined;
  const regime: DriverRuleRegime = params.driverState?.regime ?? 'EU_561_2006';
  const refTz: 'Europe/Istanbul' | 'UTC' = regime === 'TR_KTY_M98' ? 'Europe/Istanbul' : 'UTC';
  const rules = getDriverRuleset(regime, effectiveDate);
  const weeklyRestCompensationKnown =
    regime === 'TR_KTY_M98'
      ? true
      : params.driverState?.weeklyRestCompensationKnown !== undefined
        ? params.driverState.weeklyRestCompensationKnown
        : params.driverState?.weeklyRestCompensationOwedMinutes !== undefined
          ? true
          : params.driverState?.lastWeeklyRestWasReduced === false;
  const historyKnown = params.driverState?.historyKnown ?? false;
  const multiManning = params.driverState?.multiManning ?? false;

  let sinceBreak = atMillisecondPrecision(safeNonNegativeFinite(params.driverState?.drivingSinceLastBreakMinutes));
  let dailyDrive = atMillisecondPrecision(safeNonNegativeFinite(params.driverState?.dailyDrivingUsedMinutes));
  const initialWeeklyDrive = atMillisecondPrecision(safeNonNegativeFinite(params.driverState?.weeklyDrivingUsedMinutes));
  const initialFortnightlyDrive = atMillisecondPrecision(safeNonNegativeFinite(params.driverState?.fortnightlyDrivingUsedMinutes));
  let currentCalendarWeekDrive = initialWeeklyDrive;
  let prevCalendarWeekDrive = atMillisecondPrecision(Math.max(0, initialFortnightlyDrive - initialWeeklyDrive));
  let fortnightlyDrive = atMillisecondPrecision(prevCalendarWeekDrive + currentCalendarWeekDrive);
  let sinceWeeklyRestDrive = initialWeeklyDrive;
  let extendedUsedThisWeek = Math.floor(safeNonNegativeFinite(params.driverState?.extendedDailyDrivingUsedThisWeek));
  let reducedRestsUsed = Math.floor(safeNonNegativeFinite(params.driverState?.reducedDailyRestsUsedSinceWeeklyRest));
  let elapsedSinceWeeklyRestMin = atMillisecondPrecision(safeNonNegativeFinite(params.driverState?.hoursSinceLastWeeklyRest) * 60);
  let lastWeeklyWasReduced = params.driverState?.lastWeeklyRestWasReduced ?? false;
  let owedWeeklyRestCompMin = atMillisecondPrecision(safeNonNegativeFinite(params.driverState?.weeklyRestCompensationOwedMinutes));

  const warnings: string[] = [];
  const pushWarningOnce = (code: string) => {
    if (!warnings.includes(code)) warnings.push(code);
  };
  if (!historyKnown) {
    warnings.push('DRIVER_TACHOGRAPH_HISTORY_UNKNOWN_CANNOT_CONFIRM_LEGAL_COMPLIANCE');
  }
  if (!regimeSelected) {
    warnings.push('DRIVER_REGIME_SELECTION_MISSING');
  }
  if (!multiManningKnown) {
    warnings.push('DRIVER_MULTI_MANNING_STATUS_UNKNOWN');
  }
  if (!fortnightlyDrivingKnown) {
    warnings.push('DRIVER_FORTNIGHTLY_DRIVING_HISTORY_UNKNOWN');
  }
  if (regime === 'TR_KTY_M98') {
    warnings.push('TR_KTY_M98_DOMESTIC_CEILING_9H_DAILY_NO_10H_EXTENSION');
    warnings.push('TR_KTY_M98_ROLLING_24H_LIMIT_CHECKED');
  }
  if (!weeklyRestCompensationKnown) {
    warnings.push('DRIVER_WEEKLY_REST_COMPENSATION_UNKNOWN');
  }
  const allDriverHistoryConfirmed =
    historyKnown
    && regimeSelected
    && multiManningKnown
    && fortnightlyDrivingKnown
    && weeklyRestCompensationKnown;

  let cursorIso = new Date(depMs).toISOString();
  let totalDriving = 0;
  let totalBreak = 0;
  let totalDailyRest = 0;
  let totalWeeklyRest = 0;
  let totalWait = 0;
  const allEvents: ScheduledRestEvent[] = [];
  const perSegment: SegmentRestAllocation[] = [];
  // Track driving intervals for strict TR_KTY_M98 rolling 24-hour (1440 min) verification.
  const drivingIntervals: Array<{ startMin: number; endMin: number }> = [];
  if (regime === 'TR_KTY_M98' && dailyDrive > 0) {
    // Seed prior same-day driving immediately preceding departure conservatively into rolling 24h window.
    drivingIntervals.push({ startMin: -dailyDrive, endMin: 0 });
  }
  const rolling24hDrivingAt = (nowMin: number): number => {
    const winStart = nowMin - 1440;
    let sum = 0;
    for (const iv of drivingIntervals) {
      const s = Math.max(iv.startMin, winStart);
      const e = Math.min(iv.endMin, nowMin);
      if (e > s) sum += e - s;
    }
    return sum;
  };

  const rollCalendarWeek = () => {
    prevCalendarWeekDrive = currentCalendarWeekDrive;
    currentCalendarWeekDrive = 0;
    fortnightlyDrive = prevCalendarWeekDrive;
    extendedUsedThisWeek = 0;
  };

  const advanceTimeTo = (nextIso: string) => {
    const nextMs = Date.parse(nextIso);
    let scanIso = cursorIso;
    while (true) {
      const boundaryIso = nextMondayMidnightUtc(scanIso, refTz);
      const boundaryMs = Date.parse(boundaryIso);
      if (!Number.isFinite(boundaryMs) || boundaryMs > nextMs) break;
      rollCalendarWeek();
      scanIso = boundaryIso;
    }
    cursorIso = nextIso;
  };

  let totalRemainingPlannedDrive = atMillisecondPrecision(
    params.segments.reduce((sum, s) => sum + safeNonNegativeFinite(s.drivingMinutes), 0),
  );

  for (const seg of params.segments) {
    const segEvents: ScheduledRestEvent[] = [];
    let segBreak = 0;
    let segRest = 0;
    const tz = countryToDefaultTimeZone(seg.countryCode);

    // Note: traffic delays & operational waits consume calendar time toward 6x24h (144h) weekly limit
    // and DO NOT reset continuous/daily driving rest unless marked qualified ferry bunk rest!
    const segTraffic = safeNonNegativeFinite(seg.trafficDelayMinutes);
    const segWait = safeNonNegativeFinite(seg.waitMinutes);
    const preDriveWait = atMillisecondPrecision(segTraffic + segWait);
    totalWait = atMillisecondPrecision(totalWait + segWait);
    if (preDriveWait > 0) {
      advanceTimeTo(addMinutesToIso(cursorIso, preDriveWait));
      elapsedSinceWeeklyRestMin = atMillisecondPrecision(elapsedSinceWeeklyRestMin + preDriveWait);
    }

    let remainingSegDrive = atMillisecondPrecision(safeNonNegativeFinite(seg.drivingMinutes));
    totalDriving = atMillisecondPrecision(totalDriving + remainingSegDrive);

    while (remainingSegDrive > 0) {
      const prevCursorMs = Date.parse(cursorIso);
      const weeklyCycleHit =
        regime === 'TR_KTY_M98'
        && atMillisecondPrecision(rules.weeklyDriveLimitMin - sinceWeeklyRestDrive) <= 0;
      const calendarWeekHit =
        regime !== 'TR_KTY_M98'
        && atMillisecondPrecision(rules.weeklyDriveLimitMin - currentCalendarWeekDrive) <= 0;
      const fortnightlyHit = atMillisecondPrecision(rules.fortnightlyDriveLimitMin - fortnightlyDrive) <= 0;
      const weeklyElapsedHit = atMillisecondPrecision(rules.maxHoursBetweenWeeklyRests * 60 - elapsedSinceWeeklyRestMin) <= 0;

      // 1. Weekly rest cycle exhaustion -> mandatory statutory weekly rest (never prematurely resets calendar week!)
      if (
        weeklyElapsedHit
        || weeklyCycleHit
        || ((calendarWeekHit || fortnightlyHit) && (elapsedSinceWeeklyRestMin > 0 || owedWeeklyRestCompMin > 0))
      ) {
        const activeWeeklyDrive = regime === 'TR_KTY_M98' ? sinceWeeklyRestDrive : currentCalendarWeekDrive;
        const canReduce = regime !== 'TR_KTY_M98' && !lastWeeklyWasReduced && activeWeeklyDrive < rules.weeklyDriveLimitMin;
        const appliedCompMin = !canReduce && owedWeeklyRestCompMin > 0 ? owedWeeklyRestCompMin : 0;
        const weeklyRestDur = canReduce
          ? rules.weeklyRestReducedMin
          : rules.weeklyRestRegularMin + appliedCompMin;
        const kind = regime === 'TR_KTY_M98'
          ? 'WEEKLY_REST_REDUCED_24H'
          : canReduce ? 'WEEKLY_REST_REDUCED_24H' : 'WEEKLY_REST_45H';
        const endIso = addMinutesToIso(cursorIso, weeklyRestDur);
        const baseReason =
          weeklyCycleHit || calendarWeekHit
            ? regime === 'TR_KTY_M98'
              ? 'KTY Md. 98 6x9h (54h) cycle driving limit reached'
              : 'Weekly 56h driving limit reached'
            : fortnightlyHit
              ? 'Fortnightly 90h driving limit reached'
              : '6x24h (144h) period since previous weekly rest elapsed';
        const ev: ScheduledRestEvent = {
          eventId: `rest-${allEvents.length + 1}`,
          kind,
          atSegmentId: seg.segmentId,
          startAtUtc: cursorIso,
          endAtUtc: endIso,
          durationMinutes: weeklyRestDur,
          localTimeZone: tz,
          localStartIso: formatLocalIsoInTimeZone(cursorIso, tz),
          reason: appliedCompMin > 0 ? `${baseReason} (+${appliedCompMin}m reduced weekly rest compensation)` : baseReason,
          legalReference:
            regime === 'TR_KTY_M98'
              ? 'TR KTY Md. 98 (en az 24s hafta tatili)'
              : regime === 'EU_561_2006'
                ? 'EC 561/2006 Art. 6 & Art. 8(6) (2020/1054 cabin ban for 45h)'
                : 'AETR Art. 6 & Art. 8',
        };
        if (appliedCompMin > 0) {
          owedWeeklyRestCompMin = 0;
        }
        segEvents.push(ev);
        allEvents.push(ev);
        segRest += weeklyRestDur;
        totalWeeklyRest += weeklyRestDur;
        advanceTimeTo(endIso);
        sinceBreak = 0;
        dailyDrive = 0;
        sinceWeeklyRestDrive = 0;
        reducedRestsUsed = 0;
        elapsedSinceWeeklyRestMin = 0;
        lastWeeklyWasReduced = canReduce;
        if (!canReduce && regime === 'EU_561_2006') {
          pushWarningOnce('EU_2020_1054_REGULAR_45H_WEEKLY_REST_PROHIBITED_IN_CABIN');
        }
        continue;
      }

      // 2. Fixed legal calendar week / fortnightly cap still exhausted after weekly rest -> advance to next Monday 00:00 in refTz
      if (fortnightlyHit || calendarWeekHit) {
        if (fortnightlyHit) {
          pushWarningOnce('FORTNIGHTLY_DRIVING_LIMIT_REQUIRES_MULTI_WEEK_REST');
        } else {
          pushWarningOnce('WEEKLY_DRIVING_LIMIT_REQUIRES_NEXT_CALENDAR_WEEK');
        }
        const nextWeekIso = nextMondayMidnightUtc(cursorIso, refTz);
        const waitMin = atMillisecondPrecision((Date.parse(nextWeekIso) - prevCursorMs) / 60_000);
        advanceTimeTo(nextWeekIso);
        elapsedSinceWeeklyRestMin = atMillisecondPrecision(elapsedSinceWeeklyRestMin + waitMin);
        if (waitMin >= rules.dailyRestRegularMin) {
          sinceBreak = 0;
          dailyDrive = 0;
        } else if (
          waitMin >= rules.dailyRestReducedMin
          && !multiManning
          && reducedRestsUsed < rules.maxReducedDailyRestsPerPeriod
        ) {
          sinceBreak = 0;
          dailyDrive = 0;
          reducedRestsUsed += 1;
        } else if (waitMin >= rules.mandatoryBreakMin) {
          sinceBreak = 0;
        }
        if (
          waitMin >= rules.weeklyRestRegularMin
          || (regime === 'TR_KTY_M98' && waitMin >= rules.weeklyRestReducedMin)
        ) {
          sinceWeeklyRestDrive = 0;
          reducedRestsUsed = 0;
          elapsedSinceWeeklyRestMin = 0;
        }
        continue;
      }

      // 3. Check daily limit AND rolling 24-hour window ceiling for TR_KTY_M98
      const cursorMin = (Date.parse(cursorIso) - depMs) / 60_000;
      const rollingUsed = regime === 'TR_KTY_M98' ? rolling24hDrivingAt(cursorMin) : 0;
      const rollingHit = regime === 'TR_KTY_M98' && atMillisecondPrecision(rules.dailyDriveRegularMin - rollingUsed) <= 0;

      // If daily rest already completed (dailyDrive === 0) yet TR rolling 24h window still blocks driving,
      // wait out the remaining rolling-24h cooldown without burning another reduced daily rest allowance.
      if (regime === 'TR_KTY_M98' && dailyDrive === 0 && rollingHit) {
        const targetHeadroom = Math.min(
          Math.max(remainingSegDrive, totalRemainingPlannedDrive),
          rules.continuousDriveLimitMin,
        );
        const maxAllowedRolling = Math.max(0, atMillisecondPrecision(rules.dailyDriveRegularMin - targetHeadroom));
        let lo = 0;
        let hi = 1440;
        for (let iter = 0; iter < 42; iter++) {
          const mid = (lo + hi) / 2;
          if (atMillisecondPrecision(rolling24hDrivingAt(cursorMin + mid) - maxAllowedRolling) <= 0) {
            hi = mid;
          } else {
            lo = mid;
          }
        }
        const cooldownMin = Math.max(1 / 60_000, atMillisecondPrecision(hi));
        const endIso = addMinutesToIso(cursorIso, cooldownMin);
        const prevEvent = allEvents[allEvents.length - 1];
        if (
          prevEvent
          && prevEvent.endAtUtc === cursorIso
          && (prevEvent.kind === 'DAILY_REST_REDUCED_9H' || prevEvent.kind === 'DAILY_REST_11H')
        ) {
          prevEvent.endAtUtc = endIso;
          prevEvent.durationMinutes = Math.round(prevEvent.durationMinutes + cooldownMin);
          if (prevEvent.kind === 'DAILY_REST_REDUCED_9H' && prevEvent.durationMinutes >= rules.dailyRestRegularMin) {
            prevEvent.kind = 'DAILY_REST_11H';
            reducedRestsUsed = Math.max(0, reducedRestsUsed - 1);
          }
        } else {
          const ev: ScheduledRestEvent = {
            eventId: `rest-${allEvents.length + 1}`,
            kind: 'DAILY_REST_11H',
            atSegmentId: seg.segmentId,
            startAtUtc: cursorIso,
            endAtUtc: endIso,
            durationMinutes: Math.max(1, Math.ceil(cooldownMin)),
            localTimeZone: tz,
            localStartIso: formatLocalIsoInTimeZone(cursorIso, tz),
            reason: 'TR KTY Md. 98 rolling 24h driving window cooldown',
            legalReference: 'TR KTY Md. 98 (24 saatlik dönemdeki 9 saat sınırı)',
          };
          segEvents.push(ev);
          allEvents.push(ev);
        }
        segRest += cooldownMin;
        totalDailyRest += cooldownMin;
        advanceTimeTo(endIso);
        elapsedSinceWeeklyRestMin = atMillisecondPrecision(elapsedSinceWeeklyRestMin + cooldownMin);
        continue;
      }

      const dailyCap = multiManning
        ? rules.multiManningCycleMaxDriveMin
        : dailyDrive >= rules.dailyDriveRegularMin && extendedUsedThisWeek < rules.maxExtendedDaysPerWeek
          ? rules.dailyDriveExtendedMin
          : rules.dailyDriveRegularMin;

      // Allow 10h extension automatically up to 2x/wk when remaining drive exceeds 9h
      const effectiveDailyCap =
        !multiManning && dailyDrive === rules.dailyDriveRegularMin && remainingSegDrive > 0 && extendedUsedThisWeek < rules.maxExtendedDaysPerWeek
          ? rules.dailyDriveExtendedMin
          : dailyCap;

      if (atMillisecondPrecision(effectiveDailyCap - dailyDrive) <= 0 || rollingHit) {
        const rollingBlockedAfterReduced =
          regime === 'TR_KTY_M98'
          && atMillisecondPrecision(rules.dailyDriveRegularMin - rolling24hDrivingAt(cursorMin + rules.dailyRestReducedMin)) <= 0;
        const useReduced =
          !multiManning
          && !rollingBlockedAfterReduced
          && reducedRestsUsed < rules.maxReducedDailyRestsPerPeriod;
        const restDur = multiManning
          ? rules.multiManningCycleRestMin
          : useReduced
            ? rules.dailyRestReducedMin
            : rules.dailyRestRegularMin;
        const kind: ScheduledRestEvent['kind'] = multiManning
          ? 'MULTI_MANNING_REST_9H'
          : useReduced
            ? 'DAILY_REST_REDUCED_9H'
            : 'DAILY_REST_11H';
        const endIso = addMinutesToIso(cursorIso, restDur);
        const ev: ScheduledRestEvent = {
          eventId: `rest-${allEvents.length + 1}`,
          kind,
          atSegmentId: seg.segmentId,
          startAtUtc: cursorIso,
          endAtUtc: endIso,
          durationMinutes: restDur,
          localTimeZone: tz,
          localStartIso: formatLocalIsoInTimeZone(cursorIso, tz),
          reason: multiManning
            ? 'Multi-manning cycle daily rest required (9h within 30h)'
            : `Daily driving limit (${(effectiveDailyCap / 60).toFixed(0)}h) reached`,
          legalReference:
            regime === 'TR_KTY_M98'
              ? 'TR KTY Md. 98 (günlük dinlenme)'
              : regime === 'EU_561_2006'
                ? 'EC 561/2006 Art. 8(2)-(5)'
                : 'AETR Art. 8',
        };
        if (dailyDrive > rules.dailyDriveRegularMin) {
          extendedUsedThisWeek += 1;
        }
        if (useReduced) {
          reducedRestsUsed += 1;
        }
        segEvents.push(ev);
        allEvents.push(ev);
        segRest += restDur;
        totalDailyRest += restDur;
        advanceTimeTo(endIso);
        elapsedSinceWeeklyRestMin = atMillisecondPrecision(elapsedSinceWeeklyRestMin + restDur);
        sinceBreak = 0;
        dailyDrive = 0;
        continue;
      }

      // 4. Check 4.5h continuous break
      if (atMillisecondPrecision(rules.continuousDriveLimitMin - sinceBreak) <= 0) {
        if (params.driverState?.allowSplitBreak15Plus30) {
          const end15Iso = addMinutesToIso(cursorIso, 15);
          const ev15: ScheduledRestEvent = {
            eventId: `brk-${allEvents.length + 1}`,
            kind: 'SPLIT_BREAK_15M',
            atSegmentId: seg.segmentId,
            startAtUtc: cursorIso,
            endAtUtc: end15Iso,
            durationMinutes: 15,
            localTimeZone: tz,
            localStartIso: formatLocalIsoInTimeZone(cursorIso, tz),
            reason: 'Split break first block (15m) of 4.5h cycle',
            legalReference:
              regime === 'TR_KTY_M98'
                ? 'TR KTY Md. 98 (bölünmüş mola 15+30 dk)'
                : regime === 'EU_561_2006'
                  ? 'EC 561/2006 Art. 7'
                  : 'AETR Art. 7',
          };
          const end30Iso = addMinutesToIso(end15Iso, 30);
          const ev30: ScheduledRestEvent = {
            eventId: `brk-${allEvents.length + 2}`,
            kind: 'SPLIT_BREAK_30M',
            atSegmentId: seg.segmentId,
            startAtUtc: end15Iso,
            endAtUtc: end30Iso,
            durationMinutes: 30,
            localTimeZone: tz,
            localStartIso: formatLocalIsoInTimeZone(end15Iso, tz),
            reason: 'Split break second block (30m) completing 45m requirement',
            legalReference:
              regime === 'TR_KTY_M98'
                ? 'TR KTY Md. 98 (bölünmüş mola 30 dk)'
                : regime === 'EU_561_2006'
                  ? 'EC 561/2006 Art. 7'
                  : 'AETR Art. 7',
          };
          segEvents.push(ev15, ev30);
          allEvents.push(ev15, ev30);
          segBreak += 45;
          totalBreak += 45;
          advanceTimeTo(end30Iso);
          elapsedSinceWeeklyRestMin = atMillisecondPrecision(elapsedSinceWeeklyRestMin + 45);
          sinceBreak = 0;
          continue;
        }
        const brkDur = rules.mandatoryBreakMin;
        const endIso = addMinutesToIso(cursorIso, brkDur);
        const ev: ScheduledRestEvent = {
          eventId: `brk-${allEvents.length + 1}`,
          kind: 'MANDATORY_BREAK_45M',
          atSegmentId: seg.segmentId,
          startAtUtc: cursorIso,
          endAtUtc: endIso,
          durationMinutes: brkDur,
          localTimeZone: tz,
          localStartIso: formatLocalIsoInTimeZone(cursorIso, tz),
          reason: '4.5h continuous driving threshold reached',
          legalReference:
            regime === 'TR_KTY_M98'
              ? 'TR KTY Md. 98 (4,5s / 45 dk mola)'
              : regime === 'EU_561_2006'
                ? 'EC 561/2006 Art. 7'
                : 'AETR Art. 7',
        };
        segEvents.push(ev);
        allEvents.push(ev);
        segBreak += brkDur;
        totalBreak += brkDur;
        advanceTimeTo(endIso);
        elapsedSinceWeeklyRestMin = atMillisecondPrecision(elapsedSinceWeeklyRestMin + brkDur);
        sinceBreak = 0;
        continue;
      }

      // 5. Advance driving chunk up to the nearest limit (splitting cleanly at Monday 00:00 in refTz)
      const toBreak = Math.max(0, atMillisecondPrecision(rules.continuousDriveLimitMin - sinceBreak));
      const nextDailyGoal =
        !multiManning && dailyDrive < rules.dailyDriveRegularMin
          ? rules.dailyDriveRegularMin
          : effectiveDailyCap;
      const toDaily = Math.max(0, atMillisecondPrecision(nextDailyGoal - dailyDrive));
      const toWeekly = Math.max(
        0,
        atMillisecondPrecision(
          rules.weeklyDriveLimitMin - (regime === 'TR_KTY_M98' ? sinceWeeklyRestDrive : currentCalendarWeekDrive),
        ),
      );
      const toFortnight = Math.max(0, atMillisecondPrecision(rules.fortnightlyDriveLimitMin - fortnightlyDrive));
      const toRolling24h =
        regime === 'TR_KTY_M98'
          ? Math.max(0, atMillisecondPrecision(rules.dailyDriveRegularMin - rollingUsed))
          : Number.POSITIVE_INFINITY;
      const toWeeklyElapsed = Math.max(
        0,
        atMillisecondPrecision(rules.maxHoursBetweenWeeklyRests * 60 - elapsedSinceWeeklyRestMin),
      );
      const nextWeekIso = nextMondayMidnightUtc(cursorIso, refTz);
      const toWeekBoundary = Math.max(
        1 / 60_000,
        atMillisecondPrecision((Date.parse(nextWeekIso) - prevCursorMs) / 60_000),
      );

      const chunk = atMillisecondPrecision(
        Math.min(remainingSegDrive, toBreak, toDaily, toRolling24h, toWeekly, toFortnight, toWeeklyElapsed, toWeekBoundary),
      );
      const nextIso = addMinutesToIso(cursorIso, chunk);
      const nextMs = Date.parse(nextIso);
      if (chunk <= 0 || !Number.isFinite(nextMs) || nextMs <= prevCursorMs) {
        throw new Error(`DRIVER_HOURS_SIMULATION_NO_PROGRESS: remaining=${remainingSegDrive}`);
      }

      const chunkStartMin = (prevCursorMs - depMs) / 60_000;
      if (regime === 'TR_KTY_M98') {
        drivingIntervals.push({ startMin: chunkStartMin, endMin: chunkStartMin + chunk });
        const pruneBefore = chunkStartMin + chunk - 1440;
        while (drivingIntervals.length > 0 && drivingIntervals[0]!.endMin <= pruneBefore) {
          drivingIntervals.shift();
        }
      }
      remainingSegDrive = atMillisecondPrecision(remainingSegDrive - chunk);
      totalRemainingPlannedDrive = atMillisecondPrecision(Math.max(0, totalRemainingPlannedDrive - chunk));
      sinceBreak = atMillisecondPrecision(sinceBreak + chunk);
      dailyDrive = atMillisecondPrecision(dailyDrive + chunk);
      sinceWeeklyRestDrive = atMillisecondPrecision(sinceWeeklyRestDrive + chunk);
      currentCalendarWeekDrive = atMillisecondPrecision(currentCalendarWeekDrive + chunk);
      fortnightlyDrive = atMillisecondPrecision(prevCalendarWeekDrive + currentCalendarWeekDrive);
      elapsedSinceWeeklyRestMin = atMillisecondPrecision(elapsedSinceWeeklyRestMin + chunk);
      advanceTimeTo(nextIso);
    }

    perSegment.push({
      segmentId: seg.segmentId,
      breakMinutes: segBreak,
      restMinutes: segRest,
      events: segEvents,
    });
  }

  const totalCalendarMinutes = Math.max(
    0,
    Math.ceil((Date.parse(cursorIso) - depMs) / 60_000),
  );

  // Delivery window evaluation uses total calendar ETA (NOT raw driving time!)
  let deliveryStatus: DriverComplianceSummary['deliveryWindow']['status'] = 'NO_WINDOW_SPECIFIED';
  let slackMinutes: number | null = null;
  if (params.promisedDeliveryAtUtc) {
    const promisedMs = Date.parse(params.promisedDeliveryAtUtc);
    const estMs = Date.parse(cursorIso);
    if (Number.isFinite(promisedMs) && Number.isFinite(estMs)) {
      // Even a sub-minute overrun misses the deadline. Only count full minutes remaining.
      slackMinutes = Math.floor((promisedMs - estMs) / 60_000);
      deliveryStatus = !allDriverHistoryConfirmed
        ? 'UNVERIFIED_MISSING_HISTORY'
        : slackMinutes >= 0
          ? 'MEETS_WINDOW'
          : 'MISSES_WINDOW';
    }
  }

  const complianceStatus: DriverComplianceSummary['complianceStatus'] = !allDriverHistoryConfirmed
    ? 'UNVERIFIED_MISSING_DRIVER_HISTORY'
    : deliveryStatus === 'MISSES_WINDOW'
      ? 'NON_COMPLIANT_WINDOW'
      : 'COMPLIANT_VERIFIED';

  return {
    summary: {
      regime,
      ruleVersion: rules.ruleVersion,
      complianceStatus,
      historyKnown: allDriverHistoryConfirmed,
      multiManning,
      totalDrivingMinutes: totalDriving,
      totalBreakMinutes: totalBreak,
      totalDailyRestMinutes: totalDailyRest,
      totalWeeklyRestMinutes: totalWeeklyRest,
      totalWaitMinutes: totalWait,
      totalCalendarMinutes,
      scheduledEvents: allEvents,
      warnings,
      deliveryWindow: {
        promisedByUtc: params.promisedDeliveryAtUtc ?? null,
        estimatedArrivalUtc: cursorIso,
        status: deliveryStatus,
        slackMinutes,
      },
    },
    perSegment,
    estimatedArrivalUtc: cursorIso,
  };
}
