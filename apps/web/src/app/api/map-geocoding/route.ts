import { existsSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import type { NextRequest } from 'next/server';
import { resolveGeocodingDbPath } from '../_lib/map-paths';
import { checkRateLimit, getClientKey } from '../_lib/map-security';
import { isInsideTurkeyPolygon } from '../_lib/turkey-coverage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type GeocodingKind = 'settlement' | 'street' | 'address' | 'poi';

export interface GeocodingResultItem {
  id: string;
  name: string;
  label: string;
  street: string | null;
  houseNumber: string | null;
  city: string | null;
  district: string | null;
  countryCode: string;
  kind: GeocodingKind;
  lat: number;
  lng: number;
  source: 'LOCAL_OSM_INDEX';
  precision: 'ADDRESS_APPROXIMATE' | 'STREET_APPROXIMATE' | 'POI_APPROXIMATE' | 'SETTLEMENT_APPROXIMATE';
  distanceKm?: number;
}

const BG_CITY_ALIASES: Array<[string, string]> = [
  ['sofia', 'софия'],
  ['sofiya', 'софия'],
  ['plovdiv', 'пловдив'],
  ['varna', 'варна'],
  ['burgas', 'бургас'],
  ['ruse', 'русе'],
  ['stara zagora', 'стара загора'],
  ['pleven', 'плевен'],
  ['sliven', 'сливен'],
  ['dobrich', 'добрич'],
  ['shumen', 'шумен'],
  ['pernik', 'перник'],
  ['haskovo', 'хасково'],
  ['yambol', 'ямбол'],
  ['pazardzhik', 'пазарджик'],
  ['blagoevgrad', 'благоевград'],
  ['veliko tarnovo', 'велико търново'],
  ['svilengrad', 'свиленград'],
  ['kapitan andreevo', 'капитан андреево'],
  ['kyustendil', 'кюстендил'],
  ['kazanlak', 'казанлък'],
  ['gabrovo', 'габрово'],
  ['vratsa', 'враца'],
  ['kardzhali', 'кърджали'],
  ['smolyan', 'смолян'],
  ['harmanli', 'харманли'],
  ['dimitrovgrad', 'димитровград'],
  ['dupnitsa', 'дупница'],
  ['samokov', 'самоков'],
  ['ihtiman', 'ихтиман'],
];

function expandSearchVariants(normalized: string): string[] {
  const variants = new Set<string>([normalized]);
  for (const [latin, cyrillic] of BG_CITY_ALIASES) {
    if (normalized === latin || latin.startsWith(normalized) && normalized.length >= 3) {
      variants.add(latin);
      variants.add(cyrillic);
    } else if (normalized === cyrillic || cyrillic.startsWith(normalized) && normalized.length >= 3) {
      variants.add(cyrillic);
      variants.add(latin);
    }
  }
  return Array.from(variants);
}

// Binding founder decision (TR-ONLY-01): FreightOS targets Türkiye (TR) only.
const SUPPORTED_COUNTRIES = new Set(['TR']);
const MAX_REVERSE_RADIUS_KM = 80;
const PRECISION_THRESHOLD_KM: Record<GeocodingKind, number> = {
  address: 0.5,
  street: 2.0,
  poi: 5.0,
  settlement: 80.0,
};

function normalizeTr(input: string): string {
  return input
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .replace(/ı/g, 'i')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function parseStrictFiniteParam(raw: string | null, min: number, max: number): number | null {
  if (raw === null) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return num;
}

function precisionForKind(kind: GeocodingKind): GeocodingResultItem['precision'] {
  switch (kind) {
    case 'address':
      return 'ADDRESS_APPROXIMATE';
    case 'street':
      return 'STREET_APPROXIMATE';
    case 'poi':
      return 'POI_APPROXIMATE';
    default:
      return 'SETTLEMENT_APPROXIMATE';
  }
}

function localEquirectangularKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const meanLat = ((lat1 + lat2) * 0.5) * (Math.PI / 180);
  const dx = (lng2 - lng1) * (Math.PI / 180) * Math.cos(meanLat) * 6371.0;
  const dy = (lat2 - lat1) * (Math.PI / 180) * 6371.0;
  return Math.hypot(dx, dy);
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

let cachedDb: { path: string; db: DatabaseSync; manifest: Record<string, unknown> | null } | null = null;

function openGeocodingDb(): { path: string; db: DatabaseSync; manifest: Record<string, unknown> | null } | null {
  const dbPath = resolveGeocodingDbPath();
  if (!existsSync(/*turbopackIgnore: true*/ dbPath)) {
    cachedDb = null;
    return null;
  }
  if (cachedDb && cachedDb.path === dbPath) {
    return cachedDb;
  }
  try {
    if (cachedDb) {
      try { cachedDb.db.close(); } catch { /* ignore */ }
    }
    const db = new DatabaseSync(/*turbopackIgnore: true*/ dbPath, { readOnly: true });
    let manifest: Record<string, unknown> | null = null;
    const manifestPath = dbPath.replace(/\.sqlite$/i, '.manifest.json');
    if (existsSync(/*turbopackIgnore: true*/ manifestPath)) {
      manifest = JSON.parse(readFileSync(/*turbopackIgnore: true*/ manifestPath, 'utf-8')) as Record<string, unknown>;
    } else {
      const row = db.prepare('SELECT value FROM meta WHERE key = ?').get('manifest') as { value?: string } | undefined;
      if (row?.value) manifest = JSON.parse(row.value) as Record<string, unknown>;
    }
    cachedDb = { path: dbPath, db, manifest };
    return cachedDb;
  } catch {
    cachedDb = null;
    return null;
  }
}

function mapRow(r: RawRow, distanceKm?: number): GeocodingResultItem {
  return {
    id: r.id,
    name: r.name,
    label: r.display_label,
    street: r.street || null,
    houseNumber: r.house_number || null,
    city: r.city || null,
    district: r.district || null,
    countryCode: r.country_code,
    kind: r.kind,
    lat: Number(r.lat),
    lng: Number(r.lng),
    source: 'LOCAL_OSM_INDEX',
    precision: precisionForKind(r.kind),
    ...(distanceKm !== undefined ? { distanceKm: Number(distanceKm.toFixed(2)) } : {}),
  };
}

/**
 * Self-hosted OSM FTS5 geocoding endpoint supporting settlements, named streets,
 * street addresses, industrial/logistics POIs, ambiguity detection, and bounded reverse lookup.
 *
 * Strictly avoids public Nominatim autocomplete traffic (per OSMF usage policy).
 * NOTE: Reverse distance sorting uses local equirectangular delta solely for geocoding index lookup,
 * NEVER for FreightOS operational routing, distance, empty-km, CPIE, or matching calculations.
 */
export async function GET(req: NextRequest): Promise<Response> {
  const rl = checkRateLimit(getClientKey(req, 'map-geocoding'), 180, 60_000);
  if (!rl.allowed) {
    return Response.json(
      { status: 'rate_limited', error: 'RATE_LIMITED' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } },
    );
  }

  const sp = req.nextUrl.searchParams;
  const rawMode = sp.get('mode');
  const mode = rawMode === 'health' ? 'health' : rawMode === 'reverse' ? 'reverse' : 'search';
  const kindFilter = sp.get('kind');
  const validKind = kindFilter && ['settlement', 'street', 'address', 'poi'].includes(kindFilter)
    ? (kindFilter as GeocodingKind)
    : null;
  const rawCountry = sp.get('country')?.trim().toUpperCase() || null;
  if (rawCountry && !SUPPORTED_COUNTRIES.has(rawCountry)) {
    return Response.json(
      {
        status: 'error',
        error: 'UNSUPPORTED_COUNTRY',
        message: `Country '${rawCountry}' is outside FreightOS Türkiye (TR) coverage.`,
        supportedCountries: Array.from(SUPPORTED_COUNTRIES),
        results: [],
      },
      { status: 400, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
    );
  }
  const countryFilter = 'TR';
  const limitRaw = parseStrictFiniteParam(sp.get('limit'), 1, 30);
  const limit = limitRaw !== null ? Math.round(limitRaw) : 12;

  const handle = openGeocodingDb();
  if (!handle) {
    return Response.json(
      {
        status: 'unavailable',
        geocodingReady: false,
        error: 'GEOCODING_INDEX_UNAVAILABLE',
        message: 'Self-hosted OSM SQLite FTS5 geocoding index is not available on this host.',
        results: [],
      },
      { status: mode === 'health' ? 200 : 503, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
    );
  }

  const { db, manifest } = handle;
  const totals = (manifest?.totals as Record<string, number> | undefined) ?? null;
  const totalIndexed = typeof manifest?.totalEntries === 'number' ? manifest.totalEntries : null;

  if (mode === 'health') {
    return Response.json(
      {
        status: 'ok',
        geocodingReady: true,
        engine: 'sqlite-fts5-osm',
        totalIndexed,
        totals,
        license: 'ODbL-1.0',
        attribution: '© OpenStreetMap contributors',
        builtAt: manifest?.builtAt ?? null,
      },
      { headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
    );
  }

  if (mode === 'reverse') {
    const lat = parseStrictFiniteParam(sp.get('lat'), -90, 90);
    const lng = parseStrictFiniteParam(sp.get('lng'), -180, 180);
    if (lat === null || lng === null) {
      return Response.json(
        { status: 'error', error: 'INVALID_COORDINATES', message: 'Provide valid finite lat (-90..90) and lng (-180..180).' },
        { status: 400, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
      );
    }
    const maxRadiusKm = validKind ? PRECISION_THRESHOLD_KM[validKind] : MAX_REVERSE_RADIUS_KM;
    if (!isInsideTurkeyPolygon(lat, lng)) {
      return Response.json(
        {
          status: 'outside_coverage',
          mode: 'reverse',
          error: 'OUTSIDE_COVERAGE',
          coordinates: { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) },
          result: null,
          maxRadiusKm,
          precisionThresholdsKm: PRECISION_THRESHOLD_KM,
          supportedCountries: Array.from(SUPPORTED_COUNTRIES),
          attribution: '© OpenStreetMap contributors · ODbL-1.0',
        },
        { status: 404, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
      );
    }

    const cosLat = Math.max(0.1, Math.cos((lat * Math.PI) / 180));
    // Spatially expanding search rings (never truncate by priority before distance ordering!).
    const radiiKm = [0.5, 2.0, 5.0, 20.0, 80.0].filter(r => r <= maxRadiusKm || (r === 80.0 && maxRadiusKm > 20.0));
    if (radiiKm.length === 0) radiiKm.push(maxRadiusKm);

    let best: { row: RawRow; distKm: number } | null = null;
    for (const radiusKm of radiiKm) {
      const latDelta = radiusKm / 111.0;
      const lngDelta = radiusKm / (111.0 * cosLat);
      const gridMinLat = Math.floor((lat - latDelta) * 20);
      const gridMaxLat = Math.ceil((lat + latDelta) * 20);
      const gridMinLng = Math.floor((lng - lngDelta) * 20);
      const gridMaxLng = Math.ceil((lng + lngDelta) * 20);

      const clauses = [
        'grid_lat BETWEEN ? AND ?',
        'grid_lng BETWEEN ? AND ?',
        'lat BETWEEN ? AND ?',
        'lng BETWEEN ? AND ?',
      ];
      const params: Array<string | number> = [
        gridMinLat, gridMaxLat,
        gridMinLng, gridMaxLng,
        lat - latDelta, lat + latDelta,
        lng - lngDelta, lng + lngDelta,
      ];
      if (validKind) {
        clauses.push('kind = ?');
        params.push(validKind);
      }
      if (countryFilter) {
        clauses.push('country_code = ?');
        params.push(countryFilter);
      }

      // Sort by true approximate Euclidean-squared distance in SQL BEFORE LIMIT so the nearest
      // address/street/POI is NEVER evicted by distant higher-priority settlements.
      const cos2 = cosLat * cosLat;
      const rows = db.prepare(
        `SELECT id, name, display_label, street, house_number, city, district, country_code, kind, lat, lng, priority
         FROM entries
         WHERE ${clauses.join(' AND ')}
         ORDER BY ((lat - ?) * (lat - ?) + (lng - ?) * (lng - ?) * ?) ASC,
                  CASE kind WHEN 'address' THEN 0 WHEN 'street' THEN 1 WHEN 'poi' THEN 2 ELSE 3 END ASC,
                  priority DESC
         LIMIT 60`,
      ).all(...params, lat, lat, lng, lng, cos2) as unknown as RawRow[];

      for (const r of rows) {
        const d = localEquirectangularKm(lat, lng, r.lat, r.lng);
        const allowedForKind = PRECISION_THRESHOLD_KM[r.kind];
        if (d > allowedForKind) continue;
        if (!best || d < best.distKm - 0.01 || (Math.abs(d - best.distKm) <= 0.01 && r.priority > best.row.priority)) {
          best = { row: r, distKm: d };
        }
      }
      // Stop expanding once we have an accurate match within this ring's radius.
      if (best && best.distKm <= radiusKm) break;
    }

    if (!best) {
      return Response.json(
        {
          status: 'outside_coverage',
          mode: 'reverse',
          error: 'OUTSIDE_COVERAGE',
          coordinates: { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) },
          result: null,
          maxRadiusKm,
          precisionThresholdsKm: PRECISION_THRESHOLD_KM,
          supportedCountries: Array.from(SUPPORTED_COUNTRIES),
          attribution: '© OpenStreetMap contributors · ODbL-1.0',
        },
        { status: 404, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
      );
    }

    return Response.json(
      {
        status: 'ok',
        mode: 'reverse',
        source: 'LOCAL_OSM_INDEX',
        attribution: '© OpenStreetMap contributors · ODbL-1.0',
        result: mapRow(best.row, best.distKm),
        precisionThresholdKm: PRECISION_THRESHOLD_KM[best.row.kind],
        coordinates: { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) },
        warning: best.row.kind === 'address'
          ? 'APPROXIMATE_ADDRESS_MATCH'
          : best.row.kind === 'street'
            ? 'NEAREST_STREET_NOT_DOOR_ADDRESS'
            : 'NEAREST_OSM_FEATURE_NOT_CERTIFIED_DOOR',
      },
      { headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
    );
  }

  // Forward search / autocomplete
  const query = (sp.get('q') ?? '').trim();
  if (!query) {
    const featured = ['İstanbul', 'Ankara', 'İzmir', 'Bursa', 'Düzce', 'Sakarya', 'Antalya', 'Samsun', 'Trabzon', 'Erzurum', 'Van', 'Gaziantep', 'Diyarbakır', 'Mardin', 'Konya', 'Edirne', 'Hakkâri'];
    const normFeatured = featured.map(normalizeTr);
    const placeholders = normFeatured.map(() => '?').join(',');
    const rows = db.prepare(
      `SELECT id, name, display_label, street, house_number, city, district, country_code, kind, lat, lng, priority
       FROM entries
       WHERE kind = 'settlement' AND priority >= 80 AND norm_name IN (${placeholders})
       ORDER BY priority DESC, name ASC
       LIMIT ?`,
    ).all(...normFeatured, limit) as unknown as RawRow[];

    return Response.json(
      {
        status: 'ok',
        mode: 'search',
        totalIndexed,
        totals,
        ambiguous: false,
        attribution: '© OpenStreetMap contributors · ODbL-1.0',
        results: rows.map(r => mapRow(r)),
      },
      { headers: { 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff' } },
    );
  }

  const nq = normalizeTr(query);
  const queryVariants = expandSearchVariants(nq);
  const ftsClauses = queryVariants.map(toFtsPrefixQuery).filter(Boolean);
  if (ftsClauses.length === 0) {
    return Response.json(
      { status: 'ok', mode: 'search', query, totalIndexed, totals, ambiguous: false, results: [] },
      { headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
    );
  }
  const ftsQuery = ftsClauses.length === 1 ? ftsClauses[0] : ftsClauses.map(c => `(${c})`).join(' OR ');

  const clauses = ['entries_fts MATCH ?'];
  const params: Array<string | number> = [ftsQuery];
  if (validKind) {
    clauses.push('e.kind = ?');
    params.push(validKind);
  }
  if (countryFilter) {
    clauses.push('e.country_code = ?');
    params.push(countryFilter);
  }

  const exactPlaceholders = queryVariants.map(() => '?').join(',');
  let rows: RawRow[] = [];
  try {
    rows = db.prepare(
      `SELECT e.id, e.name, e.display_label, e.street, e.house_number, e.city, e.district, e.country_code, e.kind, e.lat, e.lng, e.priority
       FROM entries_fts
       JOIN entries e ON e.rowid = entries_fts.rowid
       WHERE ${clauses.join(' AND ')}
       ORDER BY
         CASE WHEN e.norm_name IN (${exactPlaceholders}) THEN 0 WHEN e.norm_name LIKE ? THEN 1 ELSE 2 END,
         e.priority DESC,
         CASE e.kind WHEN 'settlement' THEN 0 WHEN 'address' THEN 1 WHEN 'poi' THEN 2 ELSE 3 END,
         length(e.display_label) ASC
       LIMIT ?`,
    ).all(...params, ...queryVariants, `${nq}%`, limit) as unknown as RawRow[];
  } catch {
    return Response.json(
      { status: 'error', error: 'INVALID_QUERY', results: [] },
      { status: 400, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
    );
  }

  // Flag ambiguous exact matches when >= 2 spatially distinct locations (> 1.5 km apart) share any normalized alias
  const variantSet = new Set(queryVariants);
  const exactMatches = rows.filter(r => variantSet.has(normalizeTr(r.name)));
  const distinctClusters: Array<{ countryCode: string; lat: number; lng: number }> = [];
  for (const r of exactMatches) {
    const alreadyClustered = distinctClusters.some(
      c => c.countryCode === r.country_code && localEquirectangularKm(c.lat, c.lng, r.lat, r.lng) <= 1.5,
    );
    if (!alreadyClustered) {
      distinctClusters.push({ countryCode: r.country_code, lat: r.lat, lng: r.lng });
    }
  }
  const hasMultipleCountries = new Set(distinctClusters.map(c => c.countryCode)).size > 1;

  return Response.json(
    {
      status: 'ok',
      mode: 'search',
      query,
      totalIndexed,
      totals,
      supportedCountries: Array.from(SUPPORTED_COUNTRIES),
      ambiguous: distinctClusters.length > 1,
      ambiguousCount: distinctClusters.length > 1 ? distinctClusters.length : 0,
      ambiguityReason: distinctClusters.length > 1
        ? (hasMultipleCountries ? 'MULTIPLE_COUNTRIES' : 'MULTIPLE_LOCATIONS')
        : null,
      attribution: '© OpenStreetMap contributors · ODbL-1.0',
      results: rows.map(r => mapRow(r)),
    },
    { headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
  );
}
