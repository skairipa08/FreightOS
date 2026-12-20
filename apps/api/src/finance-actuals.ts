import type { EntryInput } from '@freightos/contracts';
import { decimal, money } from './cpie';

export function difference(forecast: string | null, actual: string | null) {
  if (forecast === null || actual === null) return { difference: null, ratio: null };
  const delta = decimal(actual).sub(forecast);
  const base = decimal(forecast).abs();
  return { difference: money(delta), ratio: base.isZero() ? null : delta.div(base).toFixed(6) };
}

// Empty running is a share of the same trip, never another debit.
export function economics(revenue: string, cost: string | null, km: number | null, empty: number | null) {
  const profit = cost === null ? null : decimal(revenue).sub(cost);
  const distance = km !== null && km > 0 ? decimal(km) : null;
  const share =
    distance && empty !== null && empty >= 0 && distance.gte(empty) ? decimal(empty).div(distance) : null;
  return {
    margin: profit && !decimal(revenue).isZero() ? profit.div(revenue).toFixed(6) : null,
    profitPerKm: profit && distance ? money(profit.div(distance)) : null,
    emptyKm: share ? String(empty) : null,
    emptyShare: share?.toFixed(6) ?? null,
    allocatedEmptyCost: share && cost !== null ? money(share.mul(cost)) : null,
  };
}

export function validEntryEvidence(e: EntryInput) {
  if (e.origin === 'FUEL_RECEIPT' && !['L', 'LITRE'].includes(e.unit.toUpperCase())) return false;
  if (e.basis === 'ALLOCATED' && !e.allocationRule) return false;
  if (e.origin && e.origin !== 'MANUAL' && (!e.externalRef || !e.taxBasis)) return false;
  if (e.origin === 'FUEL_RECEIPT' && e.category !== 'FUEL') return false;
  if (e.origin === 'HGS' && !['TOLL', 'BRIDGE_TUNNEL'].includes(e.category)) return false;
  if (e.waitingLocation && e.category !== 'WAIT') return false;
  if (e.basis === 'MEASURED' && (!e.externalRef || !e.taxBasis)) return false;
  return true;
}

export function basisOf(e: EntryInput) {
  return e.basis ?? (e.source.evidence === 'A' ? 'MEASURED' : undefined);
}
