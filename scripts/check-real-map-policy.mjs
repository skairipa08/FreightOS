#!/usr/bin/env node
/**
 * FreightOS Permanent Real-Map Policy Regression Guard
 * Enforces docs/REAL_MAP_STANDARD.md across runtime application code.
 * Exits non-zero if any prohibited fake/schematic map, blank-background style,
 * crow-flies routing fallback, or public OSM tile/Nominatim abuse is detected.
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

    // Enforce single shared MapLibre engine instantiation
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
      // Skip pure comments asserting the policy wording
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

// Verify core FreightOSMap preserves PMTiles protocol & ODbL attribution
const coreMapPath = join(ROOT, 'apps', 'web', 'src', 'components', 'map', 'FreightOSMap.tsx');
if (existsSync(coreMapPath)) {
  const core = readFileSync(coreMapPath, 'utf8');
  if (!core.includes('pmtiles') && !core.includes('PMTiles')) {
    violations.push({ file: 'apps/web/src/components/map/FreightOSMap.tsx', line: 0, rule: 'pmtiles-required', message: 'FreightOSMap must integrate PMTiles vector basemap.' });
  }
  if (!core.includes('osmAttribution') && !core.includes('OpenStreetMap')) {
    violations.push({ file: 'apps/web/src/components/map/FreightOSMap.tsx', line: 0, rule: 'attribution-required', message: 'FreightOSMap must render OpenStreetMap ODbL attribution.' });
  }
}

const stylePath = join(ROOT, 'apps', 'web', 'src', 'components', 'map', 'freightos-map-style.ts');
if (existsSync(stylePath)) {
  const style = readFileSync(stylePath, 'utf8');
  for (const requiredLayer of ['water', 'transportation', 'building', 'place']) {
    if (!style.includes(`'source-layer': '${requiredLayer}'`) && !style.includes(`source-layer': '${requiredLayer}'`)) {
      violations.push({ file: 'apps/web/src/components/map/freightos-map-style.ts', line: 0, rule: 'basemap-layers', message: `Missing required OpenMapTiles source-layer: ${requiredLayer}` });
    }
  }
}

if (violations.length > 0) {
  console.error(`\n[REAL_MAP_STANDARD] FAILED with ${violations.length} violation(s):\n`);
  for (const v of violations) {
    console.error(`  - ${v.file}${v.line ? `:${v.line}` : ''} [${v.rule}] ${v.message}`);
  }
  console.error('\nSee docs/REAL_MAP_STANDARD.md for binding requirements.\n');
  process.exit(1);
}

console.log('[REAL_MAP_STANDARD] OK — 0 fake-map, blank-basemap, or prohibited routing violations found.');
