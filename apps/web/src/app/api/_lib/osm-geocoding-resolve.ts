import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import type {
  GeocodingCandidate,
  ResolvedLocation,
  RoutingLocationInput,
} from '@freightos/contracts';
import type { AdapterGeocodeResult } from '@freightos/routing';
import { resolveGeocodingDbPath } from './map-paths';

type Bbox = [number, number, number, number];
type GeocodingKind = 'settlement' | 'street' | 'address' | 'poi';

const SUPPORTED_COUNTRIES = new Set(['TR', 'BG']);

// Multi-script alias groups (international Latin, Bulgarian Cyrillic, and OSM name:tr exonyms stored in the index).
const BG_CITY_ALIAS_GROUPS: string[][] = [
  ['sofia', 'sofiya', 'софия', 'sofya'],
  ['plovdiv', 'пловдив', 'filibe'],
  ['varna', 'варна'],
  ['burgas', 'бургас', 'burgaz'],
  ['ruse', 'русе', 'ruscuk'],
  ['stara zagora', 'стара загора', 'eski zagra'],
  ['pleven', 'плевен', 'plevne'],
  ['sliven', 'сливен', 'islimiye'],
  ['dobrich', 'добрич', 'hacioglu pazarcik'],
  ['shumen', 'шумен', 'sumnu'],
  ['pernik', 'перник'],
  ['haskovo', 'хасково', 'haskoy'],
  ['yambol', 'ямбол', 'yanbolu'],
  ['pazardzhik', 'пазарджик', 'pazarcik'],
  ['blagoevgrad', 'благоевград', 'yukari cuma'],
  ['veliko tarnovo', 'велико търново', 'tirnova'],
  ['svilengrad', 'свиленград', 'cisri mustafapasa'],
  ['kapitan andreevo', 'капитан андреево'],
  ['kyustendil', 'кюстендил', 'kostendil'],
  ['kazanlak', 'казанлък', 'kazanlik'],
  ['gabrovo', 'габрово', 'gabrova'],
  ['vratsa', 'враца', 'ivraca'],
  ['kardzhali', 'кърджали', 'kircaali'],
  ['smolyan', 'смолян', 'pasmakli'],
  ['lovech', 'ловеч', 'lofca'],
  ['montana', 'монтана', 'kutlu vice'],
  ['razgrad', 'разград'],
  ['silistra', 'силистра', 'silistire'],
  ['targovishte', 'търговище', 'eski cuma'],
  ['vidin', 'видин'],
  ['harmanli', 'харманли', 'harmanli'],
  ['dimitrovgrad', 'димитровград'],
  ['dupnitsa', 'дупница', 'dupnice'],
  ['samokov', 'самоков'],
  ['ihtiman', 'ихтиман'],
];

const CITY_CANONICAL_LATIN: Record<string, string> = {
  софия: 'Sofia',
  sofya: 'Sofia',
  пловдив: 'Plovdiv',
  filibe: 'Plovdiv',
  варна: 'Varna',
  бургас: 'Burgas',
  burgaz: 'Burgas',
  русе: 'Ruse',
  ruscuk: 'Ruse',
  'стара загора': 'Stara Zagora',
  'eski zagra': 'Stara Zagora',
  плевен: 'Pleven',
  plevne: 'Pleven',
  сливен: 'Sliven',
  islimiye: 'Sliven',
  добрич: 'Dobrich',
  'hacioglu pazarcik': 'Dobrich',
  шумен: 'Shumen',
  sumnu: 'Shumen',
  перник: 'Pernik',
  хасково: 'Haskovo',
  haskoy: 'Haskovo',
  ямбол: 'Yambol',
  yanbolu: 'Yambol',
  пазарджик: 'Pazardzhik',
  pazarcik: 'Pazardzhik',
  благоевград: 'Blagoevgrad',
  'yukari cuma': 'Blagoevgrad',
  'велико търново': 'Veliko Tarnovo',
  tirnova: 'Veliko Tarnovo',
  свиленград: 'Svilengrad',
  'cisri mustafapasa': 'Svilengrad',
  'капитан андреево': 'Kapitan Andreevo',
};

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

function expandVariants(normalized: string): string[] {
  const out = new Set<string>([normalized]);
  for (const group of BG_CITY_ALIAS_GROUPS) {
    if (group.includes(normalized)) {
      for (const alias of group) out.add(alias);
    }
  }
  return Array.from(out);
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

function tzForCountry(cc: string): string {
  return cc === 'BG' ? 'Europe/Sofia' : 'Europe/Istanbul';
}

function localApproxKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const meanLat = ((lat1 + lat2) * 0.5) * (Math.PI / 180);
  const dx = (lng2 - lng1) * (Math.PI / 180) * Math.cos(meanLat) * 6371.0;
  const dy = (lat2 - lat1) * (Math.PI / 180) * 6371.0;
  return Math.hypot(dx, dy);
}

function insideBbox(lat: number, lng: number, bbox: Bbox): boolean {
  return lng >= bbox[0] && lng <= bbox[2] && lat >= bbox[1] && lat <= bbox[3];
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
      timeZone: cc ? tzForCountry(cc) : null,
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
  const normalizedName = normalizeText(r.name);
  const cityLabel = CITY_CANONICAL_LATIN[normalizedName] ?? r.city ?? r.name;
  return {
    candidateId: `osm-fts-${r.id}`,
    label: r.display_label || `${r.name}, ${r.country_code}`,
    normalizedAddress: r.display_label || `${r.name}, ${r.country_code}`,
    city: cityLabel,
    region: r.district || null,
    postalCode: null,
    countryCode: r.country_code,
    timeZone: tzForCountry(r.country_code),
    lat: Number(r.lat),
    lng: Number(r.lng),
    precision: precisionForKind(r.kind),
    confidence: r.kind === 'address' ? 0.92 : r.kind === 'street' ? 0.84 : r.kind === 'poi' ? 0.8 : 0.75,
  };
}

function queryCandidates(db: DatabaseSync, text: string, countryFilter: string | null, preferredKinds?: GeocodingKind[]): RawRow[] {
  const nq = normalizeText(text);
  const variants = expandVariants(nq);
  const ftsClauses = variants.map(toFtsPrefixQuery).filter(Boolean);
  if (ftsClauses.length === 0) return [];
  const ftsQuery = ftsClauses.length === 1 ? ftsClauses[0] : ftsClauses.map(c => `(${c})`).join(' OR ');

  const clauses = ['entries_fts MATCH ?'];
  const params: Array<string | number> = [ftsQuery];
  if (countryFilter) {
    clauses.push('e.country_code = ?');
    params.push(countryFilter);
  }
  if (preferredKinds && preferredKinds.length > 0) {
    clauses.push(`e.kind IN (${preferredKinds.map(() => '?').join(',')})`);
    params.push(...preferredKinds);
  }

  const exactPlaceholders = variants.map(() => '?').join(',');
  try {
    return db.prepare(
      `SELECT e.id, e.name, e.display_label, e.street, e.house_number, e.city, e.district, e.country_code, e.kind, e.lat, e.lng, e.priority
       FROM entries_fts
       JOIN entries e ON e.rowid = entries_fts.rowid
       WHERE ${clauses.join(' AND ')}
       ORDER BY
         CASE WHEN e.norm_name IN (${exactPlaceholders}) THEN 0 WHEN e.norm_name LIKE ? THEN 1 ELSE 2 END,
         CASE e.kind WHEN 'settlement' THEN 0 WHEN 'address' THEN 1 WHEN 'poi' THEN 2 ELSE 3 END,
         e.priority DESC,
         length(e.display_label) ASC
       LIMIT 16`,
    ).all(...params, ...variants, `${nq}%`) as unknown as RawRow[];
  } catch {
    return [];
  }
}

/**
 * Resolves a RoutingLocationInput using the self-hosted TR+BG SQLite FTS5 OSM index
 * (settlements, streets, addresses, POIs, Latin/Cyrillic BG aliases).
 * Fails closed (`UNAVAILABLE`) for unsupported countries or coordinates outside active coverage.
 * Never fabricates coordinates or falls back to fixtures.
 */
export function resolveLocationFromOsmIndex(
  loc: RoutingLocationInput,
  coverageBbox: Bbox,
): AdapterGeocodeResult {
  const countryCode = loc.country?.trim().toUpperCase() || null;
  if (countryCode && !SUPPORTED_COUNTRIES.has(countryCode)) {
    return unavailableResult(loc, `OUTSIDE_COVERAGE:${countryCode}`);
  }

  // Direct pin coordinates (strict coverage enforcement)
  const pinLat = loc.gateLat ?? loc.lat ?? null;
  const pinLng = loc.gateLng ?? loc.lng ?? null;
  if (pinLat !== null && pinLng !== null && Number.isFinite(pinLat) && Number.isFinite(pinLng)) {
    if (!insideBbox(pinLat, pinLng, coverageBbox)) {
      return unavailableResult(loc, 'OUTSIDE_COVERAGE_COORDINATES');
    }
    const cc = countryCode ?? (pinLng < 28.6 && pinLat > 41.2 ? 'BG' : 'TR');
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
        countryCode: cc,
        city: loc.city ?? null,
        postalCode: loc.postalCode ?? null,
        timeZone: tzForCountry(cc),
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

  // Prefer specific street/address/POI hit when addressLine is provided AND matches in the target city
  let rows: RawRow[] = [];
  const warnings: string[] = [];
  let usedCityFallback = false;

  if (addrRaw && cityRaw) {
    const cityNorm = normalizeText(cityRaw);
    const cityVariants = expandVariants(cityNorm);
    const combined = queryCandidates(db, `${addrRaw} ${cityRaw}`, countryCode, ['address', 'street', 'poi']);
    const cityFiltered = combined.filter(r => {
      const lbl = normalizeText(r.display_label);
      const rc = normalizeText(r.city);
      return cityVariants.some(v => lbl.includes(v) || rc.includes(v));
    });
    if (cityFiltered.length > 0) {
      rows = cityFiltered;
    }
  }

  if (rows.length === 0 && cityRaw) {
    rows = queryCandidates(db, cityRaw, countryCode, ['settlement']);
    if (rows.length === 0) {
      rows = queryCandidates(db, cityRaw, countryCode);
    }
    if (addrRaw && rows.length > 0) {
      usedCityFallback = true;
      warnings.push('ADDRESS_FALLBACK_TO_CITY_CENTER');
    }
  }

  if (rows.length === 0 && addrRaw) {
    rows = queryCandidates(db, addrRaw, countryCode);
  }

  rows = rows.filter(r => insideBbox(Number(r.lat), Number(r.lng), coverageBbox));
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
        countryCode: selected.countryCode,
        city: selected.city,
        postalCode: selected.postalCode,
        timeZone: selected.timeZone,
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

  // Flag ambiguity only when multiple exact-name settlements of equal high relevance are far apart (> 5 km)
  let ambiguous = false;
  if (!addrRaw && cityRaw) {
    const cityNorm = normalizeText(cityRaw);
    const cityVariants = new Set(expandVariants(cityNorm));
    const exactTop = rows.filter(r => r.kind === 'settlement' && cityVariants.has(normalizeText(r.name)));
    if (exactTop.length >= 2) {
      const topPriority = exactTop[0].priority;
      const peers = exactTop.filter(r => r.priority >= topPriority - 5);
      const distinctClusters: RawRow[] = [];
      for (const p of peers) {
        if (!distinctClusters.some(c => c.country_code === p.country_code && localApproxKm(c.lat, c.lng, p.lat, p.lng) <= 5.0)) {
          distinctClusters.push(p);
        }
      }
      if (distinctClusters.length > 1) {
        ambiguous = true;
      }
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
      countryCode: best.countryCode,
      city: best.city,
      postalCode: best.postalCode,
      timeZone: best.timeZone,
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
