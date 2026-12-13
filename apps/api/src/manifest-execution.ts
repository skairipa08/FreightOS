import { planAction, type PlanAction } from '@freightos/contracts';
import { manifestProgress, type Job } from '@freightos/matching';
import { operationConflict } from './operations-store';

// Planning evidence is never a pickup, delivery or schedule command.
export function manifestCommand(detail: unknown) {
  const entry = detail as { reorder?: unknown; candidateScan?: unknown; routeReview?: unknown; command?: unknown };
  if (entry.reorder || entry.candidateScan || entry.routeReview) return null;
  return planAction.parse(entry.command ?? detail);
}

// Rebuild custody in event version order. Road reviews never advance a physical stop.
export function progress(
  row: { snapshot: unknown; events: { detail: unknown; occurredAt?: Date }[] },
  event?: PlanAction['event'],
) {
  const s = row.snapshot as {
    itinerary?: { key: string }[];
    jobs: Job[];
    search: { best?: { order: string[] } | null };
    capacity: { payloadKg: number | null };
  };
  const redirects: Record<string, NonNullable<PlanAction['redirect']> & { retryAt: string; recordedAt: string }> =
    {};
  let retryAt: string | undefined;
  let scheduleChanged = !!s.itinerary;
  const times: (string | undefined)[] = [];
  const events = row.events.flatMap((e) => {
    const action = manifestCommand(e.detail);
    const road = (e.detail as { routeReview?: { active?: unknown } }).routeReview;
    if (!action) {
      if (road?.active) scheduleChanged = true;
      return [];
    }
    if (action.action === 'RESCHEDULE') {
      retryAt = action.retryAt;
      const key = (e.detail as { stop?: string }).stop;
      if (key && retryAt) {
        if (action.redirect && e.occurredAt)
          redirects[key] = { ...action.redirect, retryAt, recordedAt: e.occurredAt.toISOString() };
        else if (redirects[key]) redirects[key].retryAt = retryAt;
      }
      scheduleChanged = true;
    }
    if (action.event) {
      times.push(e.occurredAt?.toISOString());
      retryAt = undefined;
    }
    return action.event ? [action.event] : [];
  });
  if (event) events.push(event);
  try {
    const order = s.itinerary?.map((x) => x.key) ?? s.search.best?.order ?? [];
    const state = manifestProgress(s.jobs, order, events, s.capacity.payloadKg);
    return {
      ...state,
      attempts: state.attempts.map((item, i) => ({ ...item, source: 'MANUAL' as const, recordedAt: times[i] })),
      redirects,
      retryAt,
      scheduleChanged,
      interrupted: !!events.length && events.at(-1)?.stop === order[state.next],
    };
  } catch {
    return operationConflict('INVALID_STOP', 'Durak miktarlarını kontrol edin.');
  }
}
