import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { NextRequest } from 'next/server';
import { checkRateLimit, getClientKey, resolveContainedFile } from '../_lib/map-security';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface OsmPlaceEntry {
  osmId?: number;
  name: string;
  lat: number;
  lng: number;
  place?: string;
  population?: number | null;
}

interface PlaceSearchResult {
  id: string;
  name: string;
  label: string;
  countryCode: string;
  lat: number;
  lng: number;
  kind: string;
  source: 'LOCAL_OSM_PLACES' | 'VERIFIED_HUB_REFERENCE';
  precision: 'CITY_APPROXIMATE' | 'DISTRICT_APPROXIMATE';
}

const CROSS_BORDER_REFERENCE_HUBS: PlaceSearchResult[] = [
  { id: 'ref-bg-sofia', name: 'Sofia', label: 'Sofia, BG', countryCode: 'BG', lat: 42.6977, lng: 23.3219, kind: 'city', source: 'VERIFIED_HUB_REFERENCE', precision: 'CITY_APPROXIMATE' },
  { id: 'ref-bg-plovdiv', name: 'Plovdiv', label: 'Plovdiv, BG', countryCode: 'BG', lat: 42.1354, lng: 24.7453, kind: 'city', source: 'VERIFIED_HUB_REFERENCE', precision: 'CITY_APPROXIMATE' },
  { id: 'ref-de-munich', name: 'Munich', label: 'München, DE', countryCode: 'DE', lat: 48.1351, lng: 11.582, kind: 'city', source: 'VERIFIED_HUB_REFERENCE', precision: 'CITY_APPROXIMATE' },
  { id: 'ref-de-hamburg', name: 'Hamburg', label: 'Hamburg, DE', countryCode: 'DE', lat: 53.5511, lng: 9.9937, kind: 'city', source: 'VERIFIED_HUB_REFERENCE', precision: 'CITY_APPROXIMATE' },
  { id: 'ref-nl-rotterdam', name: 'Rotterdam', label: 'Rotterdam, NL', countryCode: 'NL', lat: 51.9244, lng: 4.4777, kind: 'city', source: 'VERIFIED_HUB_REFERENCE', precision: 'CITY_APPROXIMATE' },
  { id: 'ref-at-vienna', name: 'Vienna', label: 'Wien, AT', countryCode: 'AT', lat: 48.2082, lng: 16.3738, kind: 'city', source: 'VERIFIED_HUB_REFERENCE', precision: 'CITY_APPROXIMATE' },
  { id: 'ref-it-milan', name: 'Milan', label: 'Milano, IT', countryCode: 'IT', lat: 45.4642, lng: 9.19, kind: 'city', source: 'VERIFIED_HUB_REFERENCE', precision: 'CITY_APPROXIMATE' },
  { id: 'ref-ro-bucharest', name: 'Bucharest', label: 'București, RO', countryCode: 'RO', lat: 44.4268, lng: 26.1025, kind: 'city', source: 'VERIFIED_HUB_REFERENCE', precision: 'CITY_APPROXIMATE' },
  { id: 'ref-gr-thessaloniki', name: 'Thessaloniki', label: 'Thessaloniki, GR', countryCode: 'GR', lat: 40.6401, lng: 22.9444, kind: 'city', source: 'VERIFIED_HUB_REFERENCE', precision: 'CITY_APPROXIMATE' },
  { id: 'ref-rs-belgrade', name: 'Belgrade', label: 'Belgrade, RS', countryCode: 'RS', lat: 44.7866, lng: 20.4489, kind: 'city', source: 'VERIFIED_HUB_REFERENCE', precision: 'CITY_APPROXIMATE' },
];

let cachedPlaces: PlaceSearchResult[] | null = null;
let cachedAtMs = 0;

function normalizeTr(input: string): string {
  return input
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'i')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

async function loadLocalOsmPlaces(): Promise<PlaceSearchResult[]> {
  const now = Date.now();
  if (cachedPlaces && now - cachedAtMs < 5 * 60_000) return cachedPlaces;

  const valhallaRoot = resolve(/*turbopackIgnore: true*/ process.env.VALHALLA_DATA_DIR || 'D:/FreightOS-valhalla-data');
  const activePtr = resolveContainedFile(valhallaRoot, 'active.json');
  const out: PlaceSearchResult[] = [];
  const seen = new Set<string>();

  if (activePtr) {
    try {
      const ptr = JSON.parse(await readFile(/*turbopackIgnore: true*/ activePtr, 'utf-8')) as {
        datasetRelPath?: string;
      };
      if (ptr.datasetRelPath) {
        const placesFile = resolveContainedFile(valhallaRoot, `${ptr.datasetRelPath}/places.json`);
        if (placesFile) {
          const raw = JSON.parse(await readFile(/*turbopackIgnore: true*/ placesFile, 'utf-8')) as Record<string, OsmPlaceEntry[]>;
          for (const entries of Object.values(raw)) {
            if (!Array.isArray(entries)) continue;
            for (const entry of entries) {
              if (
                typeof entry?.name !== 'string'
                || typeof entry?.lat !== 'number'
                || typeof entry?.lng !== 'number'
                || !Number.isFinite(entry.lat)
                || !Number.isFinite(entry.lng)
              ) continue;
              const dedupeKey = `${normalizeTr(entry.name)}:${entry.lat.toFixed(2)}:${entry.lng.toFixed(2)}`;
              if (seen.has(dedupeKey)) continue;
              seen.add(dedupeKey);
              const kind = entry.place === 'town' || entry.place === 'district' ? 'district' : (entry.place || 'city');
              out.push({
                id: `osm-${entry.osmId ?? `${entry.lat.toFixed(4)}-${entry.lng.toFixed(4)}`}`,
                name: entry.name,
                label: `${entry.name}, TR`,
                countryCode: 'TR',
                lat: Number(entry.lat.toFixed(6)),
                lng: Number(entry.lng.toFixed(6)),
                kind,
                source: 'LOCAL_OSM_PLACES',
                precision: kind === 'district' ? 'DISTRICT_APPROXIMATE' : 'CITY_APPROXIMATE',
              });
            }
          }
        }
      }
    } catch {
      // Fall through cleanly; cross-border reference hubs remain separate
    }
  }

  cachedPlaces = out;
  cachedAtMs = now;
  return out;
}

function approxLocalDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const meanLat = ((lat1 + lat2) * 0.5) * (Math.PI / 180);
  const dx = (lng2 - lng1) * (Math.PI / 180) * Math.cos(meanLat) * 6371.0;
  const dy = (lat2 - lat1) * (Math.PI / 180) * 6371.0;
  return Math.hypot(dx, dy);
}

/**
 * Self-hosted OSM place search, forward autocomplete, and reverse nearest-settlement lookup.
 * Strictly avoids public Nominatim autocomplete traffic (per OSMF usage policy).
 * NOTE: Nearest-settlement sorting uses local equirectangular delta solely for geocoding index lookup,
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
  const mode = sp.get('mode') === 'reverse' ? 'reverse' : 'search';
  const includeEu = sp.get('includeEu') !== '0';
  const limitRaw = Number(sp.get('limit') ?? 12);
  const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(30, Math.round(limitRaw))) : 12;

  const osmPlaces = await loadLocalOsmPlaces();

  if (mode === 'reverse') {
    const lat = Number(sp.get('lat'));
    const lng = Number(sp.get('lng'));
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return Response.json({ error: 'INVALID_COORDINATES' }, { status: 400 });
    }
    const pool = includeEu ? [...osmPlaces, ...CROSS_BORDER_REFERENCE_HUBS] : osmPlaces;
    if (pool.length === 0) {
      return Response.json({ status: 'unavailable', error: 'PLACES_INDEX_UNAVAILABLE', result: null }, { status: 503 });
    }
    let best: PlaceSearchResult | null = null;
    let bestDelta = Number.POSITIVE_INFINITY;
    for (const p of pool) {
      const d = approxLocalDistanceKm(lat, lng, p.lat, p.lng);
      if (d < bestDelta) {
        bestDelta = d;
        best = p;
      }
    }
    return Response.json(
      {
        status: 'ok',
        mode: 'reverse',
        source: best?.source ?? 'LOCAL_OSM_PLACES',
        attribution: '© OpenStreetMap contributors · ODbL-1.0',
        result: best,
        coordinates: { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) },
        warning: 'SETTLEMENT_APPROXIMATE_NOT_DOOR_ADDRESS',
      },
      { headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
    );
  }

  const query = (sp.get('q') ?? '').trim();
  const pool = includeEu ? [...osmPlaces, ...CROSS_BORDER_REFERENCE_HUBS] : osmPlaces;
  if (!query) {
    // Return major Türkiye provincial centers & optional EU hubs when empty
    const featured = ['İstanbul', 'Ankara', 'İzmir', 'Bursa', 'Düzce', 'Sakarya', 'Antalya', 'Samsun', 'Trabzon', 'Erzurum', 'Van', 'Gaziantep', 'Diyarbakır', 'Mardin', 'Konya', 'Edirne', 'Hakkâri'];
    const featuredSet = new Set(featured.map(normalizeTr));
    const picks = pool.filter(p => featuredSet.has(normalizeTr(p.name)) || p.source === 'VERIFIED_HUB_REFERENCE');
    return Response.json(
      {
        status: 'ok',
        mode: 'search',
        totalIndexed: osmPlaces.length,
        attribution: '© OpenStreetMap contributors · ODbL-1.0',
        results: picks.slice(0, limit),
      },
      { headers: { 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff' } },
    );
  }

  const nq = normalizeTr(query);
  const scored: Array<{ place: PlaceSearchResult; rank: number }> = [];
  for (const p of pool) {
    const np = normalizeTr(p.name);
    const nl = normalizeTr(p.label);
    let rank = 99;
    if (np === nq) rank = 0;
    else if (np.startsWith(nq)) rank = 1;
    else if (nl.includes(nq)) rank = 2;
    else continue;
    if (p.countryCode === 'TR') rank -= 0.1;
    scored.push({ place: p, rank });
  }
  scored.sort((a, b) => a.rank - b.rank || a.place.name.localeCompare(b.place.name, 'tr'));

  return Response.json(
    {
      status: 'ok',
      mode: 'search',
      query,
      totalIndexed: osmPlaces.length,
      attribution: '© OpenStreetMap contributors · ODbL-1.0',
      results: scored.slice(0, limit).map(s => s.place),
    },
    { headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
  );
}
