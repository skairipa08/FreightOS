import Decimal from 'decimal.js';
import type { WaitDisputeRateUnit, WaitDisputeStatus } from '@freightos/contracts';

export const WAIT_DISPUTE_LEGAL_DISCLAIMER = 'EVIDENCE_DOSSIER_NOT_BINDING_LEGAL_DECISION' as const;

export const WAIT_DISPUTE_ALLOWED_TRANSITIONS: Record<
  WaitDisputeStatus,
  readonly WaitDisputeStatus[]
> = {
  DRAFT: ['EVIDENCE_COLLECTED', 'SUBMITTED', 'CLOSED_UNRESOLVED'],
  EVIDENCE_COLLECTED: ['SUBMITTED', 'UNDER_REVIEW', 'CLOSED_UNRESOLVED'],
  SUBMITTED: ['UNDER_REVIEW', 'OBJECTED', 'RESOLVED_AGREED', 'CLOSED_UNRESOLVED'],
  UNDER_REVIEW: ['OBJECTED', 'RESOLVED_AGREED', 'CLOSED_UNRESOLVED'],
  OBJECTED: ['UNDER_REVIEW', 'RESOLVED_AGREED', 'CLOSED_UNRESOLVED'],
  RESOLVED_AGREED: [],
  CLOSED_UNRESOLVED: [],
};

export function canTransitionWaitDisputeStatus(
  from: WaitDisputeStatus,
  to: WaitDisputeStatus,
): boolean {
  return WAIT_DISPUTE_ALLOWED_TRANSITIONS[from].includes(to);
}

export interface WaitIntervalLike {
  occurredAtUtc: string;
  endAtUtc: string | null;
  durationMinutes?: number | null;
  countsAsLegalRest?: boolean;
}

/**
 * Checks whether a candidate interval `[occurredAtUtc, endAtUtc)` overlaps any existing interval
 * on the same WaitDisputeCase to prevent double-counting wait durations.
 */
export function hasOverlappingWaitInterval(
  existing: readonly WaitIntervalLike[],
  candidate: WaitIntervalLike,
): boolean {
  if (!candidate.endAtUtc) return false;
  const candStart = Date.parse(candidate.occurredAtUtc);
  const candEnd = Date.parse(candidate.endAtUtc);
  if (!Number.isFinite(candStart) || !Number.isFinite(candEnd) || candEnd <= candStart) {
    return false;
  }
  for (const item of existing) {
    if (!item.endAtUtc) continue;
    const itemStart = Date.parse(item.occurredAtUtc);
    const itemEnd = Date.parse(item.endAtUtc);
    if (!Number.isFinite(itemStart) || !Number.isFinite(itemEnd)) continue;
    if (candStart < itemEnd && candEnd > itemStart) {
      return true;
    }
  }
  return false;
}

export function resolveEventWaitMinutes(ev: WaitIntervalLike): number {
  if (ev.countsAsLegalRest) return 0;
  if (ev.endAtUtc) {
    const startMs = Date.parse(ev.occurredAtUtc);
    const endMs = Date.parse(ev.endAtUtc);
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs) {
      return Math.round((endMs - startMs) / 60_000);
    }
  }
  return Math.max(0, ev.durationMinutes ?? 0);
}

export interface WaitDisputeCalculationResult {
  totalRecordedWaitMinutes: number;
  billableWaitMinutes: number;
  claimedAmount: string;
  legalDisclaimer: typeof WAIT_DISPUTE_LEGAL_DISCLAIMER;
}

export function computeWaitDisputeTotals(params: {
  contractFreeWaitMinutes: number;
  events: readonly WaitIntervalLike[];
  rateAmount: string;
  rateUnit: WaitDisputeRateUnit;
}): WaitDisputeCalculationResult {
  const totalRecordedWaitMinutes = params.events.reduce(
    (sum, ev) => sum + resolveEventWaitMinutes(ev),
    0,
  );
  const freeMin = Math.max(0, Math.trunc(params.contractFreeWaitMinutes));
  const billableWaitMinutes = Math.max(0, totalRecordedWaitMinutes - freeMin);

  const rate = new Decimal(params.rateAmount);
  const divisor = params.rateUnit === 'DAILY' ? 1440 : 60;
  const claimed = billableWaitMinutes > 0
    ? rate.mul(billableWaitMinutes).div(divisor).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    : new Decimal(0);

  return {
    totalRecordedWaitMinutes,
    billableWaitMinutes,
    claimedAmount: claimed.toFixed(2),
    legalDisclaimer: WAIT_DISPUTE_LEGAL_DISCLAIMER,
  };
}
