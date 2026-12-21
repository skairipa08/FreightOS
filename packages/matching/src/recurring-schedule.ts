import type { GeneratedOccurrenceRecord, RecurringLoadTemplate } from '@freightos/contracts';

function parseYmd(ymd: string): { year: number; month: number; day: number } {
  const [y, m, d] = ymd.split('-').map(Number);
  return { year: y!, month: m!, day: d! };
}

function formatYmd(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysYmd(ymd: string, days: number): string {
  const { year, month, day } = parseYmd(ymd);
  const dt = new Date(Date.UTC(year, month - 1, day + days));
  return formatYmd(dt);
}

function diffDaysYmd(a: string, b: string): number {
  const pa = parseYmd(a);
  const pb = parseYmd(b);
  const ma = Date.UTC(pa.year, pa.month - 1, pa.day);
  const mb = Date.UTC(pb.year, pb.month - 1, pb.day);
  return Math.round((mb - ma) / 86_400_000);
}

function getDayOfWeekYmd(ymd: string): number {
  const { year, month, day } = parseYmd(ymd);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/**
 * Resolves a local wall-clock YYYY-MM-DD + HH:mm in the given IANA timezone to a UTC ISO timestamp,
 * accounting cleanly for DST offsets (e.g. Europe/Berlin summer CEST +02:00 vs winter CET +01:00).
 */
export function resolveLocalDateTimeToUtcIso(ymd: string, timeHm: string, timeZone: string): string {
  const { year, month, day } = parseYmd(ymd);
  const [hh, mm] = timeHm.split(':').map(Number);
  const naiveUtcMs = Date.UTC(year, month - 1, day, hh!, mm!, 0, 0);

  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const extractOffsetMs = (utcMs: number): number => {
    const parts = fmt.formatToParts(new Date(utcMs));
    const get = (t: string) => Number(parts.find(p => p.type === t)?.value ?? 0);
    const localHour = get('hour') === 24 ? 0 : get('hour');
    const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), localHour, get('minute'), get('second'));
    return asUtc - utcMs;
  };

  const firstOffset = extractOffsetMs(naiveUtcMs);
  let candidateUtcMs = naiveUtcMs - firstOffset;
  const secondOffset = extractOffsetMs(candidateUtcMs);
  if (secondOffset !== firstOffset) {
    candidateUtcMs = naiveUtcMs - secondOffset;
  }
  return new Date(candidateUtcMs).toISOString();
}

export function matchesRecurrenceDate(template: RecurringLoadTemplate, ymd: string): boolean {
  const { schedule } = template;
  if (ymd < schedule.startDate) return false;
  if (schedule.endDate && ymd > schedule.endDate) return false;
  if (schedule.excludedDates.includes(ymd)) return false;

  const deltaDays = diffDaysYmd(schedule.startDate, ymd);
  if (deltaDays < 0) return false;

  switch (schedule.frequency) {
    case 'DAILY':
      return true;
    case 'WEEKLY': {
      const allowedDays = schedule.daysOfWeek && schedule.daysOfWeek.length > 0
        ? schedule.daysOfWeek
        : [getDayOfWeekYmd(schedule.startDate)];
      return allowedDays.includes(getDayOfWeekYmd(ymd));
    }
    case 'BIWEEKLY': {
      const weekIndex = Math.floor(deltaDays / 7);
      if (weekIndex % 2 !== 0) return false;
      const allowedDays = schedule.daysOfWeek && schedule.daysOfWeek.length > 0
        ? schedule.daysOfWeek
        : [getDayOfWeekYmd(schedule.startDate)];
      return allowedDays.includes(getDayOfWeekYmd(ymd));
    }
    case 'MONTHLY': {
      const targetDay = schedule.dayOfMonth ?? parseYmd(schedule.startDate).day;
      return parseYmd(ymd).day === targetDay;
    }
  }
}

export function generateRecurringOccurrences(params: {
  template: RecurringLoadTemplate;
  windowStartDate: string;
  windowEndDate: string;
  existingKeys: ReadonlySet<string>;
  nowIso: string;
  maxDays?: number;
}): GeneratedOccurrenceRecord[] {
  const { template, windowStartDate, windowEndDate, existingKeys, nowIso } = params;
  if (template.status !== 'ACTIVE') return [];
  const maxDays = Math.min(params.maxDays ?? 180, 366);
  const totalDays = diffDaysYmd(windowStartDate, windowEndDate);
  if (totalDays < 0 || totalDays > maxDays) return [];

  const created: GeneratedOccurrenceRecord[] = [];
  for (let i = 0; i <= totalDays; i += 1) {
    const localDate = addDaysYmd(windowStartDate, i);
    if (!matchesRecurrenceDate(template, localDate)) continue;
    const idempotencyKey = `${template.id}:${localDate}`;
    if (existingKeys.has(idempotencyKey)) continue;

    created.push({
      idempotencyKey,
      templateId: template.id,
      organizationId: template.organizationId,
      localDate,
      localTimeHm: template.schedule.pickupTimeHm,
      timeZone: template.schedule.timeZone,
      pickupAtUtcIso: resolveLocalDateTimeToUtcIso(
        localDate,
        template.schedule.pickupTimeHm,
        template.schedule.timeZone,
      ),
      publicationState: template.publicationMode === 'REQUIRES_APPROVAL' ? 'PENDING_APPROVAL' : 'DRAFT',
      requiresFreshCpieEvaluation: true,
      originCity: template.originCity,
      originCountry: template.originCountry,
      destinationCity: template.destinationCity,
      destinationCountry: template.destinationCountry,
      weightKg: template.weightKg,
      createdAtIso: nowIso,
    });
  }

  return created;
}
