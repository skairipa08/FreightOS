import { planAction, type PlanAction } from '@freightos/contracts';
import { manifestProgress, type Job } from '@freightos/matching';
import { operationConflict } from './operations-store';

// Rebuild custody in event version order. Road reviews never advance a physical stop.
export function progress(row: { snapshot: unknown; events: { detail: unknown }[] }, event?: PlanAction['event']) {
  const s = row.snapshot as {
    jobs: Job[];
    search: { best?: { order: string[] } | null };
    capacity: { payloadKg: number | null };
  };
  let retryAt: string | undefined;
  let scheduleChanged = false;
  const events = row.events.flatMap((e) => {
    if ((e.detail as { candidateScan?: unknown }).candidateScan) return [];
    const road = (e.detail as { routeReview?: { active?: unknown } }).routeReview;
    if (road) {
      if (road.active) scheduleChanged = true;
      return [];
    }
    const action = planAction.parse((e.detail as { command?: unknown }).command ?? e.detail);
    if (action.action === 'RESCHEDULE') {
      retryAt = action.retryAt;
      scheduleChanged = true;
    }
    if (action.event) retryAt = undefined;
    return action.event ? [action.event] : [];
  });
  if (event) events.push(event);
  try {
    const order = s.search.best?.order ?? [];
    const state = manifestProgress(s.jobs, order, events, s.capacity.payloadKg);
    return {
      ...state,
      retryAt,
      scheduleChanged,
      interrupted: !!events.length && events.at(-1)?.stop === order[state.next],
    };
  } catch {
    return operationConflict('INVALID_STOP', 'Durak miktarlarını kontrol edin.');
  }
}
