import {
  FUEL_TYPE_CODES,
  type FuelStationQuery,
  type FuelTypeCode,
  type TrFuelStationRecord,
} from '@freightos/contracts';
import {
  TR_FUEL_STATIONS_DATA,
  TR_FUEL_STATIONS_META,
} from './data/tr-fuel-stations-data';

export { TR_FUEL_STATIONS_META };

export function getAllTrFuelStations(): readonly TrFuelStationRecord[] {
  return TR_FUEL_STATIONS_DATA;
}

export function deriveUnknownFuelTypes(
  verifiedFuelTypes: readonly FuelTypeCode[],
): FuelTypeCode[] {
  const present = new Set<FuelTypeCode>(verifiedFuelTypes);
  return FUEL_TYPE_CODES.filter(code => !present.has(code));
}

export function queryTrFuelStations(
  query: FuelStationQuery,
  extraStations: readonly TrFuelStationRecord[] = [],
): {
  items: Array<TrFuelStationRecord & { unknownFuelTypes: FuelTypeCode[] }>;
  totalMatched: number;
  meta: typeof TR_FUEL_STATIONS_META;
} {
  const searchNorm = query.search?.trim().toLocaleLowerCase('tr-TR') ?? '';
  const brandNorm = query.brand?.trim().toLocaleLowerCase('tr-TR') ?? '';
  const all = extraStations.length > 0
    ? [...TR_FUEL_STATIONS_DATA, ...extraStations]
    : TR_FUEL_STATIONS_DATA;

  const matched: TrFuelStationRecord[] = [];
  for (const st of all) {
    if (query.provincePlateCode !== undefined && st.provincePlateCode !== query.provincePlateCode) {
      continue;
    }
    if (brandNorm) {
      const stBrand = (st.brand ?? '').toLocaleLowerCase('tr-TR');
      if (!stBrand.includes(brandNorm)) continue;
    }
    if (query.onlyVerifiedHgv && st.hgvAccess === 'UNKNOWN') {
      continue;
    }
    if (query.fuelType !== undefined && !st.fuelTypes.includes(query.fuelType)) {
      continue;
    }
    if (searchNorm) {
      const hay = `${st.name} ${st.brand ?? ''} ${st.provinceName} ${st.operator ?? ''} ${st.osmId}`.toLocaleLowerCase('tr-TR');
      if (!hay.includes(searchNorm)) continue;
    }
    matched.push(st);
  }

  matched.sort((a, b) => {
    const hgvRank = (s: TrFuelStationRecord) =>
      s.hgvAccess === 'DESIGNATED' ? 0 : s.hgvAccess === 'VERIFIED_YES' ? 1 : 2;
    const hDiff = hgvRank(a) - hgvRank(b);
    if (hDiff !== 0) return hDiff;
    const dieselRank = (s: TrFuelStationRecord) => (s.fuelTypes.includes('DIESEL') ? 0 : 1);
    const dDiff = dieselRank(a) - dieselRank(b);
    if (dDiff !== 0) return dDiff;
    if (a.provincePlateCode !== b.provincePlateCode) {
      return a.provincePlateCode - b.provincePlateCode;
    }
    return a.name.localeCompare(b.name, 'tr-TR');
  });

  const sliced = matched.slice(0, query.limit).map(st => ({
    ...st,
    unknownFuelTypes: deriveUnknownFuelTypes(st.fuelTypes),
  }));

  return {
    items: sliced,
    totalMatched: matched.length,
    meta: TR_FUEL_STATIONS_META,
  };
}
