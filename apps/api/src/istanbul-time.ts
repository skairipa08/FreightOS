export const ISTANBUL_TIME_ZONE = 'Europe/Istanbul';

const istanbulFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: ISTANBUL_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

export interface IstanbulDateParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  hour: number; // 0..23
  minute: number; // 0..59
  second: number; // 0..59
}

export function istanbulParts(now: Date = new Date()): IstanbulDateParts {
  const parts = istanbulFormatter.formatToParts(now);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find(p => p.type === type)?.value ?? '0';
  const hourRaw = get('hour');
  const hour = hourRaw === '24' ? 0 : Number.parseInt(hourRaw, 10);
  return {
    year: Number.parseInt(get('year'), 10),
    month: Number.parseInt(get('month'), 10),
    day: Number.parseInt(get('day'), 10),
    hour,
    minute: Number.parseInt(get('minute'), 10),
    second: Number.parseInt(get('second'), 10),
  };
}

/**
 * Returns local calendar date `YYYY-MM-DD` in `Europe/Istanbul` (permanent UTC+03:00 since 2016).
 */
export function istanbulDate(now: Date = new Date()): string {
  const { year, month, day } = istanbulParts(now);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Adds a signed integer number of calendar days to the `Europe/Istanbul` local date of `now`
 * and returns `YYYY-MM-DD`.
 */
export function istanbulDateAddDays(now: Date, days: number): string {
  if (!Number.isFinite(now.getTime()) || !Number.isFinite(days)) {
    throw new RangeError('INVALID_ISTANBUL_DATE_ARGS');
  }
  const { year, month, day } = istanbulParts(now);
  const shifted = new Date(Date.UTC(year, month - 1, day + Math.trunc(days)));
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Returns local billing/reporting period `YYYY-MM` in `Europe/Istanbul`.
 */
export function istanbulPeriod(now: Date = new Date()): string {
  const { year, month } = istanbulParts(now);
  return `${year}-${String(month).padStart(2, '0')}`;
}

/**
 * Returns UTC instant for `YYYY-MM-01T00:00:00+03:00` (start of month in `Europe/Istanbul`).
 */
export function istanbulMonthStartUtc(period: string): Date {
  if (!/^\d{4}-\d{2}$/.test(period)) {
    throw new RangeError(`INVALID_PERIOD:${period}`);
  }
  return new Date(`${period}-01T00:00:00+03:00`);
}

/**
 * Returns UTC instant for the start of the NEXT month in `Europe/Istanbul`.
 */
export function istanbulNextMonthStartUtc(period: string): Date {
  if (!/^\d{4}-\d{2}$/.test(period)) {
    throw new RangeError(`INVALID_PERIOD:${period}`);
  }
  const [yStr, mStr] = period.split('-');
  let y = Number.parseInt(yStr!, 10);
  let m = Number.parseInt(mStr!, 10) + 1;
  if (m > 12) {
    m = 1;
    y += 1;
  }
  return new Date(`${y}-${String(m).padStart(2, '0')}-01T00:00:00+03:00`);
}

/**
 * Signed integer calendar-day difference between two YYYY-MM-DD strings (`later - earlier`).
 */
export function computeDaysBetweenCalendarDates(earlierYmd: string, laterYmd: string): number {
  const [ey, em, ed] = earlierYmd.split('-').map(Number);
  const [ly, lm, ld] = laterYmd.split('-').map(Number);
  const utcA = Date.UTC(ey, em - 1, ed);
  const utcB = Date.UTC(ly, lm - 1, ld);
  return Math.round((utcB - utcA) / 86_400_000);
}

/**
 * Signed integer calendar-day difference between two instants/dates evaluated in `Europe/Istanbul`.
 */
export function istanbulDiffDays(earlier: Date, later: Date): number {
  return computeDaysBetweenCalendarDates(istanbulDate(earlier), istanbulDate(later));
}
