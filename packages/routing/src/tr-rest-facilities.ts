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
import { TURKEY_PROVINCES_81 } from './data/turkey-provinces-81';

export { TR_REST_FACILITIES_META };

function pointInRing(lng: number, lat: number, ring: ReadonlyArray<ReadonlyArray<number>>): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    if ((yi > lat) !== (yj > lat)) {
      const denom = yj - yi;
      if (denom !== 0 && lng < ((xj - xi) * (lat - yi)) / denom + xi) {
        inside = !inside;
      }
    }
  }
  return inside;
}

let lastProvinceIdx = -1;

function isInsideProvince(lng: number, lat: number, provIdx: number): boolean {
  const prov = TURKEY_PROVINCES_81[provIdx];
  const [minLng, minLat, maxLng, maxLat] = prov.bbox;
  if (lng < minLng || lng > maxLng || lat < minLat || lat > maxLat) return false;
  for (const poly of prov.polys) {
    if (poly.length === 0 || !pointInRing(lng, lat, poly[0])) continue;
    let inHole = false;
    for (let h = 1; h < poly.length; h++) {
      if (pointInRing(lng, lat, poly[h])) {
        inHole = true;
        break;
      }
    }
    if (!inHole) return true;
  }
  return false;
}

/**
 * Authoritative TR-ONLY-01 polygon check against the 81 Turkish provinces (ODbL-1.0).
 * Caches the last matching province index so full-geometry checks over 8,000+ road
 * vertices complete in milliseconds without sampling gaps.
 */
export function isCoordInsideTurkey(lng: number, lat: number): boolean {
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return false;
  if (lng < 25.5 || lng > 45.0 || lat < 35.5 || lat > 42.5) return false;
  if (lastProvinceIdx >= 0 && lastProvinceIdx < TURKEY_PROVINCES_81.length) {
    if (isInsideProvince(lng, lat, lastProvinceIdx)) return true;
  }
  for (let i = 0; i < TURKEY_PROVINCES_81.length; i++) {
    if (i === lastProvinceIdx) continue;
    if (isInsideProvince(lng, lat, i)) {
      lastProvinceIdx = i;
      return true;
    }
  }
  return false;
}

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
