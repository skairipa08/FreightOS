import {
  REST_AMENITY_CODES,
  type RestAmenityCode,
  type RestFacilityQuery,
  type TrRestFacilityRecord,
} from '@freightos/contracts';
import {
  TR_REST_FACILITIES_DATA,
  TR_REST_FACILITIES_META,
} from './data/tr-rest-facilities-data';

export { TR_REST_FACILITIES_META };

export function getAllTrRestFacilities(): readonly TrRestFacilityRecord[] {
  return TR_REST_FACILITIES_DATA;
}

export function deriveUnknownAmenities(
  verifiedAmenities: readonly RestAmenityCode[],
): RestAmenityCode[] {
  const present = new Set<RestAmenityCode>(verifiedAmenities);
  return REST_AMENITY_CODES.filter(code => !present.has(code));
}

export function queryTrRestFacilities(
  query: RestFacilityQuery,
  extraFacilities: readonly TrRestFacilityRecord[] = [],
): {
  items: Array<TrRestFacilityRecord & { unknownAmenities: RestAmenityCode[] }>;
  totalMatched: number;
  meta: typeof TR_REST_FACILITIES_META;
} {
  const searchNorm = query.search?.trim().toLocaleLowerCase('tr-TR') ?? '';
  const all = extraFacilities.length > 0
    ? [...TR_REST_FACILITIES_DATA, ...extraFacilities]
    : TR_REST_FACILITIES_DATA;

  const matched: TrRestFacilityRecord[] = [];
  for (const fac of all) {
    if (query.provincePlateCode !== undefined && fac.provincePlateCode !== query.provincePlateCode) {
      continue;
    }
    if (query.kind !== undefined && fac.facilityKind !== query.kind) {
      continue;
    }
    if (query.onlyVerifiedHgv && !fac.hgvSuitable) {
      continue;
    }
    if (searchNorm) {
      const hay = `${fac.name} ${fac.provinceName} ${fac.operator ?? ''} ${fac.osmId}`.toLocaleLowerCase('tr-TR');
      if (!hay.includes(searchNorm)) continue;
    }
    matched.push(fac);
  }

  matched.sort((a, b) => {
    const hgvRank = (f: TrRestFacilityRecord) => (f.hgvSuitable ? 0 : 1);
    const diff = hgvRank(a) - hgvRank(b);
    if (diff !== 0) return diff;
    const capRank = (f: TrRestFacilityRecord) => (f.totalSpaces !== null ? 0 : 1);
    const cdiff = capRank(a) - capRank(b);
    if (cdiff !== 0) return cdiff;
    return a.name.localeCompare(b.name, 'tr-TR');
  });

  const sliced = matched.slice(0, query.limit).map(fac => ({
    ...fac,
    unknownAmenities: deriveUnknownAmenities(fac.amenities),
  }));

  return {
    items: sliced,
    totalMatched: matched.length,
    meta: TR_REST_FACILITIES_META,
  };
}
