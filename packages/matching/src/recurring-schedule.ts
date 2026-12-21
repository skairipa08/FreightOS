import type { DstAdjustment, GeneratedOccurrenceRecord, RecurringLoadTemplate } from '@freightos/contracts';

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

function getLocalWallClockParts(utcMs: number, fmt: Intl.DateTimeFormat) {
  const parts = fmt.formatToParts(new Date(utcMs));
  const get = (t: string) => Number(parts.find(p => p.type === t)?.value ?? 0);
  const hour = get('hour') === 24 ? 0 : get('hour');
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour,
    minute: get('minute'),
    second: get('second'),
  };
}

/**
 * Deterministic DST-aware local wall-clock → UTC conversion:
 * - Normal instants: exact wall-clock match.
 * - DST spring-forward GAP (e.g., Europe/Berlin 2026-03-29 02:30 does not exist):
 *   deterministically shifts forward to the first valid post-transition instant (03:30 CEST = 01:30Z)
 *   and reports `dstAdjustment: 'SHIFTED_FORWARD_GAP'`.
 * - DST fall-back OVERLAP (e.g., Europe/Berlin 2026-10-25 02:30 occurs twice):
 *   deterministically selects the FIRST (pre-transition / summer DST) occurrence (02:30 CEST = 00:30Z)
 *   and reports `dstAdjustment: 'FIRST_OVERLAP_OCCURRENCE'`.
 */
export function resolveLocalDateTimeWithDstPolicy(
  ymd: string,
  timeHm: string,
  timeZone: string,
): { utcIso: string; dstAdjustment: DstAdjustment } {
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
  const offsetMsAt = (utcMs: number): number => {
    const p = getLocalWallClockParts(utcMs, fmt);
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    return asUtc - utcMs;
  };
  const matchesTarget = (utcMs: number): boolean => {
    const p = getLocalWallClockParts(utcMs, fmt);
    return p.year === year && p.month === month && p.day === day && p.hour === hh && p.minute === mm;
  };

  // Sample offsets 12h before and 12h after naive UTC to reliably capture any DST transition.
  const offsetBefore = offsetMsAt(naiveUtcMs - 12 * 3_600_000);
  const offsetAfter = offsetMsAt(naiveUtcMs + 12 * 3_600_000);
  const candEarly = naiveUtcMs - offsetBefore;
  const candLate = naiveUtcMs - offsetAfter;

  const earlyMatches = matchesTarget(candEarly);
  const lateMatches = matchesTarget(candLate);

  if (earlyMatches && lateMatches && candEarly !== candLate) {
    // Fall-back overlap: deterministically choose the earlier (pre-transition / DST) UTC instant.
    const chosen = Math.min(candEarly, candLate);
    return { utcIso: new Date(chosen).toISOString(), dstAdjustment: 'FIRST_OVERLAP_OCCURRENCE' };
  }
  if (earlyMatches) {
    return { utcIso: new Date(candEarly).toISOString(), dstAdjustment: 'NONE' };
  }
  if (lateMatches) {
    return { utcIso: new Date(candLate).toISOString(), dstAdjustment: 'NONE' };
  }

  // Spring-forward gap: wall-clock time does not exist! Shift forward by the DST jump (usually +60 min).
  const shiftCandidate = Math.max(candEarly, candLate);
  return { utcIso: new Date(shiftCandidate).toISOString(), dstAdjustment: 'SHIFTED_FORWARD_GAP' };
}

export function resolveLocalDateTimeToUtcIso(ymd: string, timeHm: string, timeZone: string): string {
  return resolveLocalDateTimeWithDstPolicy(ymd, timeHm, timeZone).utcIso;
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

    const resolved = resolveLocalDateTimeWithDstPolicy(
      localDate,
      template.schedule.pickupTimeHm,
      template.schedule.timeZone,
    );

    created.push({
      idempotencyKey,
      templateId: template.id,
      organizationId: template.organizationId,
      localDate,
      localTimeHm: template.schedule.pickupTimeHm,
      timeZone: template.schedule.timeZone,
      pickupAtUtcIso: resolved.utcIso,
      dstAdjustment: resolved.dstAdjustment,
      publicationState: template.publicationMode === 'REQUIRES_APPROVAL' ? 'PENDING_APPROVAL' : 'DRAFT',
      requiresFreshCpieEvaluation: true,
      cpieEvaluationStatus: 'PENDING',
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
