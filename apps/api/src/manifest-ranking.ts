import { decimal } from '@freightos/cpie';
import type { PlanRequest } from '@freightos/contracts';

export function sameDeliveryEnd(reference: readonly string[], order: readonly string[]) {
  const last = reference.at(-1);
  return !!last && last.startsWith('D') && order.at(-1) === last;
}

type Candidate = {
  profitPerDay?: string | null;
  utilisation?: string | null;
  differentEnd?: boolean;
  profit: string | null;
  distance?: number;
  emptyKm?: number;
  rank?: number;
  rejected: string[];
};

// Keep the baseline at index zero until deltas have been computed.
export function rankReviewed(rows: Candidate[], objective: PlanRequest['objective']) {
  const metric =
    objective === 'PROFIT_DAY' ? 'profitPerDay' : objective === 'UTILISATION' ? 'utilisation' : undefined;
  for (const row of rows) delete row.rank;
  const eligible = rows.filter(
    (r) =>
      !r.differentEnd &&
      (!metric || r[metric] != null) &&
      !r.rejected.length &&
      r.profit !== null &&
      r.emptyKm !== undefined &&
      r.distance !== undefined,
  );
  eligible.sort((a, b) => {
    const profit = decimal(b.profit!).cmp(a.profit!);
    const distance = a.distance! - b.distance!;
    if (metric) return decimal(b[metric]!).cmp(a[metric]!) || profit || distance;
    if (objective === 'DISTANCE') return distance || profit;
    if (objective === 'EMPTY_KM') return a.emptyKm! - b.emptyKm! || profit || distance;
    return profit || distance;
  });
  eligible.forEach((row, i) => {
    row.rank = i + 1;
  });
  rows.sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity));
}
