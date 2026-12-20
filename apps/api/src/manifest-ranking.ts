import { decimal } from '@freightos/cpie';
import type { PlanRequest, ObjectiveWeights } from '@freightos/contracts';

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
  score?: number;
  rank?: number;
  rejected: string[];
};

// Keep the baseline at index zero until deltas have been computed.
export function rankReviewed(rows: Candidate[], objective: PlanRequest['objective'], weights?: ObjectiveWeights) {
  const metric =
    objective === 'PROFIT_DAY' ? 'profitPerDay' : objective === 'UTILISATION' ? 'utilisation' : undefined;
  for (const row of rows) {
    delete row.rank;
    delete row.score;
  }
  const criteria =
    objective === 'WEIGHTED' && weights
      ? (Object.keys(weights) as (keyof ObjectiveWeights)[]).filter((k) => weights[k] > 0)
      : [];
  if (objective === 'WEIGHTED' && criteria.length < 2) return;
  const eligible = rows.filter(
    (r) =>
      criteria.every((k) => r[k] != null) &&
      !r.differentEnd &&
      (!metric || r[metric] != null) &&
      !r.rejected.length &&
      r.profit !== null &&
      r.emptyKm !== undefined &&
      r.distance !== undefined,
  );
  // Scale each comparable metric across this shortlist. Constant metrics tie.
  if (criteria.length && weights && eligible.length) {
    const sum = criteria.reduce((n, k) => n + weights[k], 0);
    const scores = eligible.map(() => decimal());
    for (const k of criteria) {
      const values = eligible.map((r) => decimal(r[k]!));
      const min = values.reduce((a, b) => (a.lt(b) ? a : b)),
        max = values.reduce((a, b) => (a.gt(b) ? a : b));
      const minimize = k === 'distance' || k === 'emptyKm';
      values.forEach((v, i) => {
        const fraction = max.eq(min) ? decimal('0.5') : (minimize ? max.sub(v) : v.sub(min)).div(max.sub(min));
        scores[i] = scores[i].add(fraction.mul(weights[k]));
      });
    }
    eligible.forEach((r, i) => {
      r.score = scores[i].mul(100).div(sum).toDecimalPlaces(4).toNumber();
    });
  }
  eligible.sort((a, b) => {
    if (a.score !== b.score) return b.score! - a.score!;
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
