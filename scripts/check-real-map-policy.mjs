#!/usr/bin/env node
/**
 * FreightOS Permanent Real-Map Policy Regression Guard (Hardened)
 * Enforces docs/REAL_MAP_STANDARD.md across runtime application code:
 *  1. Bans obsolete fake/schematic map files and AI-generated legacy visuals.
 *  2. Enforces single shared MapLibre instantiation inside FreightOSMap.tsx.
 *  3. Bans public tile.openstreetmap.org / nominatim.openstreetmap.org runtime calls.
 *  4. Bans Haversine / crow-flies / straight-line fallback geometry in runtime code.
 *  5. Verifies OpenMapTiles required source-layers, PMTiles protocol, and ODbL attribution.
 *  6. Verifies WebGL preflight & tile-error blank-basemap guards exist in FreightOSMap.tsx.
 *  7. Verifies runtime route provenance fields (`sourceKind`, `notLiveNavigation`) exist.
 *  8. Verifies zero hardcoded Windows `D:/FreightOS-*` paths in runtime web routes.
 *  9. Verifies geocoding endpoint enforces strict finite coordinate parsing and out-of-coverage guard.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = resolve(process.cwd());
const SCAN_DIRS = [join(ROOT, 'apps', 'web', 'src')];
const ALLOWED_MAPLIBRE_INSTANTIATION = new Set([
  'apps/web/src/components/map/FreightOSMap.tsx',
]);

const FORBIDDEN_FILES = [
  'apps/web/src/components/corridor-schematic.tsx',
  'apps/web/src/features/marketing/network-3d.tsx',
  'apps/web/src/app/admin/map.tsx',
  'apps/web/public/visuals/europe-natural-earth.webp',
  'apps/web/public/visuals/freight-highway-640.webp',
  'apps/web/public/visuals/freight-highway-1024.webp',
  'apps/web/public/visuals/freight-highway-1536.webp',
  'apps/web/public/visuals/freight-terminal.webp',
];

const RULES = [
  {
    id: 'no-schematic-imports',
    pattern: /from\s+['"][^'"]*(?:corridor-schematic|network-3d|\/admin\/map)['"]/,
    message: 'Forbidden import of obsolete fake/schematic map component.',
  },
  {
    id: 'no-public-osm-tiles',
    pattern: /https?:\/\/(?:[abc]\.)?tile\.openstreetmap\.org\b/,
    message: 'Direct public tile.openstreetmap.org usage is prohibited; use self-hosted PMTiles.',
  },
  {
    id: 'no-public-nominatim',
    pattern: /https?:\/\/nominatim\.openstreetmap\.org\b/,
    message: 'Direct public Nominatim usage is prohibited; use self-hosted /api/map-geocoding.',
  },
  {
    id: 'no-haversine-runtime',
    pattern: /\bhaversineKm\b|STRAIGHT_LINE_APPROXIMATE|crow[- ]flies fallback/i,
    message: 'Haversine / straight-line routing fallback is strictly prohibited in runtime code.',
  },
  {
    id: 'no-ai-legacy-visuals',
    pattern: /\/visuals\/(?:freight-highway|freight-terminal|europe-natural-earth)/,
    message: 'Removed AI-generated or schematic map visual reference found.',
  },
  {
    id: 'no-static-geojson-blank-atlas',
    pattern: /['"]\/turkey-roads\.geojson['"]/,
    message: 'Static /turkey-roads.geojson blank-background overlay is prohibited; use PMTiles basemap.',
  },
  {
    id: 'no-leaflet-or-d3-fake-map',
    pattern: /from\s+['"](?:leaflet|d3-geo|react-simple-maps)['"]/,
    message: 'Unapproved disconnected map library detected; use unified FreightOSMap (MapLibre GL + PMTiles).',
  },
  {
    id: 'no-hardcoded-windows-map-path',
    pattern: /['"]D:\/FreightOS-(?:map|valhalla)-data['"]/,
    message: 'Hardcoded Windows data path prohibited in runtime code; use map-paths.ts env helpers.',
  },
  {
    id: 'no-fixture-routing-runtime',
    pattern: /\b(?:FixtureRoutingAdapter|FixtureTrafficProvider|FixtureWeatherAdapter)\b/,
    message: 'Fixture routing/traffic/weather adapters are prohibited in web runtime paths; reuse TruckRoutingEngine + self-hosted Valhalla.',
  },
];

const CODE_EXTS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.css']);

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === '.next' || entry === 'dist') continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else {
      const ext = entry.slice(entry.lastIndexOf('.'));
      if (CODE_EXTS.has(ext) && !entry.includes('.test.') && !entry.includes('.spec.')) {
        out.push(full);
      }
    }
  }
  return out;
}

const violations = [];
const assertContract = (rel, content, checks) => {
  for (const [id, ok, message] of checks) {
    if (!ok) violations.push({ file: rel, line: 0, rule: id, message });
  }
};

for (const rel of FORBIDDEN_FILES) {
  if (existsSync(join(ROOT, rel))) {
    violations.push({ file: rel, line: 0, rule: 'forbidden-legacy-file', message: 'Forbidden fake-map or AI-generated visual file must be removed.' });
  }
}

for (const dir of SCAN_DIRS) {
  for (const file of walk(dir)) {
    const rel = relative(ROOT, file).replace(/\\/g, '/');
    const content = readFileSync(file, 'utf8');
    const lines = content.split(/\r?\n/);

    if (/new\s+(?:maplibregl|mapboxgl)\.Map\s*\(/.test(content) && !ALLOWED_MAPLIBRE_INSTANTIATION.has(rel)) {
      const ln = lines.findIndex((l) => /new\s+(?:maplibregl|mapboxgl)\.Map\s*\(/.test(l)) + 1;
      violations.push({
        file: rel,
        line: ln,
        rule: 'single-map-engine',
        message: 'MapLibre must only be instantiated inside shared FreightOSMap.tsx.',
      });
    }

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (/^\s*(?:\/\/|\*|\/\*)/.test(line) && /prohibited|never|disabled|yasak|replaced|replaces/i.test(line)) {
        continue;
      }
      for (const rule of RULES) {
        if (rule.pattern.test(line)) {
          violations.push({ file: rel, line: i + 1, rule: rule.id, message: rule.message });
        }
      }
    }
  }
}

// Structural contract checks on core runtime map files
const coreMapRel = 'apps/web/src/components/map/FreightOSMap.tsx';
const coreMapPath = join(ROOT, coreMapRel);
if (existsSync(coreMapPath)) {
  const core = readFileSync(coreMapPath, 'utf8');
  assertContract(coreMapRel, core, [
    ['pmtiles-required', /pmtiles/i.test(core), 'FreightOSMap must integrate PMTiles vector basemap.'],
    ['attribution-required', /osmAttribution|OpenStreetMap/.test(core), 'FreightOSMap must render OpenStreetMap ODbL attribution.'],
    ['webgl-preflight-required', core.includes('webglError') && core.includes('getContext(\'webgl2\')'), 'FreightOSMap must preflight WebGL and prevent blank route canvas.'],
    ['tile-error-recovery-required', core.includes('tileError') && core.includes('retryNonce'), 'FreightOSMap must display recoverable error when basemap tiles fail.'],
  ]);
}

const styleRel = 'apps/web/src/components/map/freightos-map-style.ts';
const stylePath = join(ROOT, styleRel);
if (existsSync(stylePath)) {
  const style = readFileSync(stylePath, 'utf8');
  for (const layer of ['water', 'transportation', 'building', 'place']) {
    if (!style.includes(`'source-layer': '${layer}'`) && !style.includes(`source-layer': '${layer}'`)) {
      violations.push({ file: styleRel, line: 0, rule: 'basemap-layers', message: `Missing required OpenMapTiles source-layer: ${layer}` });
    }
  }
}

const demoRouteRel = 'apps/web/src/app/api/map-routing/demo/route.ts';
const demoRoutePath = join(ROOT, demoRouteRel);
if (existsSync(demoRoutePath)) {
  const routeSrc = readFileSync(demoRoutePath, 'utf8');
  assertContract(demoRouteRel, routeSrc, [
    ['route-provenance-required', routeSrc.includes('sourceKind') && routeSrc.includes('SELF_HOSTED_VALHALLA_OSM'), 'Demo routing API must emit explicit sourceKind provenance.'],
    ['route-safety-flag-required', routeSrc.includes('notLiveNavigation: true'), 'Demo routing API must explicitly declare notLiveNavigation: true.'],
    ['route-no-straight-line', routeSrc.includes('VALHALLA_GATEWAY_UNAVAILABLE') && routeSrc.includes('503'), 'Demo routing API must fail closed (503) when Valhalla is offline.'],
  ]);
}

const geoRel = 'apps/web/src/app/api/map-geocoding/route.ts';
const geoPath = join(ROOT, geoRel);
if (existsSync(geoPath)) {
  const geoSrc = readFileSync(geoPath, 'utf8');
  assertContract(geoRel, geoSrc, [
    ['geo-fts5-required', geoSrc.includes('entries_fts') && geoSrc.includes('DatabaseSync'), 'Geocoding API must query indexed SQLite FTS5 store.'],
    ['geo-strict-coords', geoSrc.includes('parseStrictFiniteParam'), 'Geocoding API must reject empty/non-finite coordinates.'],
    ['geo-outside-coverage', geoSrc.includes('OUTSIDE_COVERAGE') && geoSrc.includes('MAX_REVERSE_RADIUS_KM'), 'Reverse geocoding must reject out-of-coverage coordinates.'],
    ['geo-unavailable-503', geoSrc.includes('GEOCODING_INDEX_UNAVAILABLE') && geoSrc.includes('503'), 'Geocoding API must return 503 when index is missing.'],
  ]);
}

if (violations.length > 0) {
  console.error(`\n[REAL_MAP_STANDARD] FAILED with ${violations.length} violation(s):\n`);
  for (const v of violations) {
    console.error(`  - ${v.file}${v.line ? `:${v.line}` : ''} [${v.rule}] ${v.message}`);
  }
  console.error('\nSee docs/REAL_MAP_STANDARD.md for binding requirements.\n');
  process.exit(1);
}

console.log('[REAL_MAP_STANDARD] OK — 0 violations (policy, single engine, WebGL/tile guards, provenance, portability, geocoding contracts).');
