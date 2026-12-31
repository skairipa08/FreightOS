import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import type {
  GeocodingCandidate,
  ResolvedLocation,
  RoutingLocationInput,
} from '@freightos/contracts';
import type { AdapterGeocodeResult } from '@freightos/routing';
import { resolveGeocodingDbPath } from './map-paths';
import { isInsideTurkeyPolygon } from './turkey-coverage';

type Bbox = [number, number, number, number];
type GeocodingKind = 'settlement' | 'street' | 'address' | 'poi';

// Binding founder decision (TR-ONLY-01): FreightOS targets Türkiye (TR) only.
const SUPPORTED_COUNTRIES = new Set(['TR']);

interface RawRow {
  id: string;
  name: string;
  display_label: string;
  street: string;
  house_number: string;
  city: string;
  district: string;
  country_code: string;
  kind: GeocodingKind;
  lat: number;
  lng: number;
  priority: number;
}

let cachedDb: { path: string; db: DatabaseSync } | null = null;

function openDb(): DatabaseSync | null {
  const dbPath = resolveGeocodingDbPath();
  if (!existsSync(/*turbopackIgnore: true*/ dbPath)) {
    cachedDb = null;
    return null;
  }
  if (cachedDb && cachedDb.path === dbPath) {
    return cachedDb.db;
  }
  try {
    if (cachedDb) {
      try { cachedDb.db.close(); } catch { /* ignore */ }
    }
    const db = new DatabaseSync(/*turbopackIgnore: true*/ dbPath, { readOnly: true });
    cachedDb = { path: dbPath, db };
    return db;
  } catch {
    cachedDb = null;
    return null;
  }
}

function normalizeText(input: string): string {
  return input
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .replace(/ı/g, 'i')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function toFtsPrefixQuery(normalized: string): string {
  const tokens = normalized
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(t => t.length > 0)
    .slice(0, 6);
  if (tokens.length === 0) return '';
  return tokens.map(t => `"${t}"*`).join(' AND ');
}

function precisionForKind(kind: GeocodingKind): ResolvedLocation['precision'] {
  switch (kind) {
    case 'address':
      return 'BUILDING_ROOFTOP';
    case 'street':
      return 'STREET_SEGMENT';
    case 'poi':
      return 'STREET_SEGMENT';
    default:
      return 'CITY_APPROXIMATE';
  }
}

function localApproxKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const meanLat = ((lat1 + lat2) * 0.5) * (Math.PI / 180);
  const dx = (lng2 - lng1) * (Math.PI / 180) * Math.cos(meanLat) * 6371.0;
  const dy = (lat2 - lat1) * (Math.PI / 180) * 6371.0;
  return Math.hypot(dx, dy);
}

function insideActiveTurkeyCoverage(lat: number, lng: number, bbox: Bbox): boolean {
  return (
    Number.isFinite(lat)
    && Number.isFinite(lng)
    && lng >= bbox[0]
    && lng <= bbox[2]
    && lat >= bbox[1]
    && lat <= bbox[3]
    && isInsideTurkeyPolygon(lat, lng)
  );
}

function unavailableResult(loc: RoutingLocationInput, warning: string): AdapterGeocodeResult {
  const cc = loc.country ? loc.country.toUpperCase() : null;
  return {
    status: 'UNAVAILABLE',
    location: {
      id: loc.id ?? null,
      kind: loc.kind,
      source: 'LOCAL_OSM_INDEX',
      precision: 'UNVERIFIED',
      geocodingProvider: 'CUSTOM',
      verificationStatus: 'UNVERIFIED',
      updatedAt: null,
      countryCode: cc && cc.length === 2 ? cc : null,
      city: loc.city ?? null,
      postalCode: loc.postalCode ?? null,
      timeZone: 'Europe/Istanbul',
      confidence: null,
      originalAddress: loc.addressLine ?? loc.city ?? null,
      normalizedAddress: null,
      lat: null,
      lng: null,
      gateLat: null,
      gateLng: null,
      gateOperationalOffsetM: null,
      doorToDoorVerified: false,
      approximateWarning: true,
      alternatives: [],
    },
    alternatives: [],
    warnings: [warning],
  };
}

function toCandidate(r: RawRow): GeocodingCandidate {
  return {
    candidateId: `osm-fts-${r.id}`,
    label: r.display_label || `${r.name}, TR`,
    normalizedAddress: r.display_label || `${r.name}, TR`,
    city: r.city || r.name,
    region: r.district || null,
    postalCode: null,
    countryCode: 'TR',
    timeZone: 'Europe/Istanbul',
    lat: Number(r.lat),
    lng: Number(r.lng),
    precision: precisionForKind(r.kind),
    confidence: r.kind === 'address' ? 0.92 : r.kind === 'street' ? 0.84 : r.kind === 'poi' ? 0.8 : 0.75,
  };
}

function queryCandidates(db: DatabaseSync, text: string, preferredKinds?: GeocodingKind[]): RawRow[] {
  const nq = normalizeText(text);
  const ftsQuery = toFtsPrefixQuery(nq);
  if (!ftsQuery) return [];

  // TR-ONLY-01: strictly restrict FTS5 queries to country_code = 'TR' even if archive DB contains BG rows.
  const clauses = ['entries_fts MATCH ?', "e.country_code = 'TR'"];
  const params: Array<string | number> = [ftsQuery];
  if (preferredKinds && preferredKinds.length > 0) {
    clauses.push(`e.kind IN (${preferredKinds.map(() => '?').join(',')})`);
    params.push(...preferredKinds);
  }

  try {
    return db.prepare(
      `SELECT e.id, e.name, e.display_label, e.street, e.house_number, e.city, e.district, e.country_code, e.kind, e.lat, e.lng, e.priority
       FROM entries_fts
       JOIN entries e ON e.rowid = entries_fts.rowid
       WHERE ${clauses.join(' AND ')}
       ORDER BY
         CASE WHEN e.norm_name = ? THEN 0 WHEN e.norm_name LIKE ? THEN 1 ELSE 2 END,
         CASE e.kind WHEN 'settlement' THEN 0 WHEN 'address' THEN 1 WHEN 'poi' THEN 2 ELSE 3 END,
         e.priority DESC,
         length(e.display_label) ASC
       LIMIT 16`,
    ).all(...params, nq, `${nq}%`) as unknown as RawRow[];
  } catch {
    return [];
  }
}

/**
 * Resolves a RoutingLocationInput using the self-hosted nationwide Türkiye (TR) SQLite FTS5 OSM index
 * (settlements, streets, addresses, POIs). Strictly rejects non-TR countries and coordinates outside
 * the actual national Türkiye boundary (not merely a rectangular bounding box).
 */
export function resolveLocationFromOsmIndex(
  loc: RoutingLocationInput,
  coverageBbox: Bbox,
): AdapterGeocodeResult {
  const countryCode = loc.country?.trim().toUpperCase() || null;
  if (countryCode && !SUPPORTED_COUNTRIES.has(countryCode)) {
    return unavailableResult(loc, `OUTSIDE_COVERAGE:${countryCode}`);
  }

  const pinLat = loc.gateLat ?? loc.lat ?? null;
  const pinLng = loc.gateLng ?? loc.lng ?? null;
  if (pinLat !== null && pinLng !== null && Number.isFinite(pinLat) && Number.isFinite(pinLng)) {
    if (!insideActiveTurkeyCoverage(pinLat, pinLng, coverageBbox)) {
      return unavailableResult(loc, 'OUTSIDE_COVERAGE_COORDINATES');
    }
    return {
      status: 'RESOLVED',
      location: {
        id: loc.id ?? null,
        kind: loc.kind,
        source: loc.source ?? 'USER_PIN_IN_COVERAGE',
        precision: loc.gateLat !== null && loc.gateLat !== undefined ? 'GATE_EXACT' : 'BUILDING_ROOFTOP',
        geocodingProvider: 'CUSTOM',
        verificationStatus: loc.userConfirmedPin ? 'USER_CONFIRMED' : 'APPROXIMATE',
        updatedAt: null,
        countryCode: 'TR',
        city: loc.city ?? null,
        postalCode: loc.postalCode ?? null,
        timeZone: 'Europe/Istanbul',
        confidence: 0.9,
        originalAddress: loc.addressLine ?? loc.city ?? null,
        normalizedAddress: loc.addressLine || loc.city || `${pinLat.toFixed(5)}, ${pinLng.toFixed(5)}`,
        lat: pinLat,
        lng: pinLng,
        gateLat: loc.gateLat ?? null,
        gateLng: loc.gateLng ?? null,
        gateOperationalOffsetM: null,
        doorToDoorVerified: Boolean(loc.gateLat !== null && loc.gateLat !== undefined),
        approximateWarning: !(loc.gateLat !== null && loc.gateLat !== undefined),
        alternatives: [],
      },
      alternatives: [],
      warnings: [],
    };
  }

  const db = openDb();
  if (!db) {
    return unavailableResult(loc, 'GEOCODING_INDEX_UNAVAILABLE');
  }

  const cityRaw = (loc.city ?? '').trim();
  const addrRaw = (loc.addressLine ?? '').trim();
  if (!cityRaw && !addrRaw) {
    return unavailableResult(loc, 'EMPTY_LOCATION_QUERY');
  }

  let rows: RawRow[] = [];
  const warnings: string[] = [];
  let usedCityFallback = false;

  if (addrRaw && cityRaw) {
    const cityNorm = normalizeText(cityRaw);
    const combined = queryCandidates(db, `${addrRaw} ${cityRaw}`, ['address', 'street', 'poi']);
    const cityFiltered = combined.filter(r => {
      const lbl = normalizeText(r.display_label);
      const rc = normalizeText(r.city);
      return lbl.includes(cityNorm) || rc.includes(cityNorm);
    });
    if (cityFiltered.length > 0) {
      rows = cityFiltered;
    }
  }

  if (rows.length === 0 && cityRaw) {
    rows = queryCandidates(db, cityRaw, ['settlement']);
    if (rows.length === 0) {
      rows = queryCandidates(db, cityRaw);
    }
    if (addrRaw && rows.length > 0) {
      usedCityFallback = true;
      warnings.push('ADDRESS_FALLBACK_TO_CITY_CENTER');
    }
  }

  if (rows.length === 0 && addrRaw) {
    rows = queryCandidates(db, addrRaw);
  }

  rows = rows.filter(r => insideActiveTurkeyCoverage(Number(r.lat), Number(r.lng), coverageBbox));
  if (rows.length === 0) {
    return unavailableResult(loc, 'PLACE_NOT_FOUND');
  }

  const candidates = rows.slice(0, 8).map(toCandidate);
  const selected = loc.selectedAlternativeId
    ? candidates.find(c => c.candidateId === loc.selectedAlternativeId) ?? null
    : null;

  if (selected) {
    return {
      status: usedCityFallback ? 'APPROXIMATE' : 'RESOLVED',
      location: {
        id: loc.id ?? null,
        kind: loc.kind,
        source: 'LOCAL_OSM_INDEX',
        precision: selected.precision,
        geocodingProvider: 'CUSTOM',
        verificationStatus: usedCityFallback ? 'APPROXIMATE' : 'USER_CONFIRMED',
        updatedAt: null,
        countryCode: 'TR',
        city: selected.city,
        postalCode: selected.postalCode,
        timeZone: 'Europe/Istanbul',
        confidence: selected.confidence,
        originalAddress: addrRaw || cityRaw,
        normalizedAddress: selected.normalizedAddress,
        lat: selected.lat,
        lng: selected.lng,
        gateLat: null,
        gateLng: null,
        gateOperationalOffsetM: null,
        doorToDoorVerified: false,
        approximateWarning: usedCityFallback || selected.precision === 'CITY_APPROXIMATE',
        alternatives: candidates,
      },
      alternatives: candidates,
      warnings,
    };
  }

  let ambiguous = false;
  if (!addrRaw && cityRaw) {
    const cityNorm = normalizeText(cityRaw);
    const exactTop = rows.filter(r => r.kind === 'settlement' && normalizeText(r.name) === cityNorm);
    if (exactTop.length >= 2) {
      const topPriority = exactTop[0].priority;
      const peers = exactTop.filter(r => r.priority >= topPriority - 5);
      const distinctClusters: RawRow[] = [];
      for (const p of peers) {
        if (!distinctClusters.some(c => localApproxKm(c.lat, c.lng, p.lat, p.lng) <= 5.0)) {
          distinctClusters.push(p);
        }
      }
      if (distinctClusters.length > 1) ambiguous = true;
    }
  }

  const best = candidates[0];
  const isApprox = usedCityFallback || best.precision === 'CITY_APPROXIMATE';
  return {
    status: ambiguous ? 'AMBIGUOUS' : isApprox ? 'APPROXIMATE' : 'RESOLVED',
    location: {
      id: loc.id ?? null,
      kind: loc.kind,
      source: 'LOCAL_OSM_INDEX',
      precision: best.precision,
      geocodingProvider: 'CUSTOM',
      verificationStatus: ambiguous ? 'AMBIGUOUS' : isApprox ? 'APPROXIMATE' : 'VERIFIED',
      updatedAt: null,
      countryCode: 'TR',
      city: best.city,
      postalCode: best.postalCode,
      timeZone: 'Europe/Istanbul',
      confidence: best.confidence,
      originalAddress: addrRaw || cityRaw,
      normalizedAddress: best.normalizedAddress,
      lat: best.lat,
      lng: best.lng,
      gateLat: null,
      gateLng: null,
      gateOperationalOffsetM: null,
      doorToDoorVerified: false,
      approximateWarning: isApprox,
      alternatives: candidates,
    },
    alternatives: candidates,
    warnings,
  };
}

export function isSupportedRoutingCountry(countryCode: string | undefined | null): boolean {
  if (!countryCode) return true;
  return SUPPORTED_COUNTRIES.has(countryCode.trim().toUpperCase());
}
