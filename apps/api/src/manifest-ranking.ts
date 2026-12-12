import { decimal } from '@freightos/cpie';
import type { PlanRequest } from '@freightos/contracts';

type Candidate = { profit: string | null; distance?: number; emptyKm?: number; rank?: number; rejected: string[] };

// Keep the baseline at index zero until deltas have been computed.
export function rankReviewed(rows: Candidate[], objective: PlanRequest['objective']) {
  const eligible = rows.filter(
    (r) => !r.rejected.length && r.profit !== null && r.emptyKm !== undefined && r.distance !== undefined,
  );
  eligible.sort((a, b) => {
    const profit = decimal(b.profit!).cmp(a.profit!);
    const distance = a.distance! - b.distance!;
    if (objective === 'DISTANCE') return distance || profit;
    if (objective === 'EMPTY_KM') return a.emptyKm! - b.emptyKm! || profit || distance;
    return profit || distance;
  });
  eligible.forEach((row, i) => {
    row.rank = i + 1;
  });
  rows.sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity));
}
