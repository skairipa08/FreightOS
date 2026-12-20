import { marketRouteEstimate } from '@freightos/contracts';

// Server-only provider exports, keyed by immutable listing revision.
// Only pickup-to-delivery summaries may be shared with listing readers.
export function readTruckRoutes(raw?: string) {
  let records: unknown;
  try {
    records = raw && JSON.parse(raw);
  } catch {
    records = null;
  }
  return (id: string, version: number) => {
    const key = id + ':' + version;
    if (!records || typeof records !== 'object' || !Object.hasOwn(records, key)) return null;
    const entry: unknown = Reflect.get(records, key);
    if (!entry || typeof entry !== 'object' || !('kind' in entry) || entry.kind !== 'PROVIDER_TRUCK_ROUTE') return null;
    const result = marketRouteEstimate.safeParse(entry);
    return result.success && Date.parse(result.data.validUntil) > Date.now() ? result.data : null;
  };
}
