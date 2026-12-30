#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { gunzipSync } from 'node:zlib';

const require = createRequire(import.meta.url);
const { PMTiles } = require('../apps/web/node_modules/pmtiles');
const { chromium } = require('../node_modules/@playwright/test');

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3200';
const SHOT_DIR = resolve(process.cwd(), 'docs/screenshots/demo-rebuild-01/81-provinces');
mkdirSync(SHOT_DIR, { recursive: true });

const ALL_81_PROVINCES = [
  'Adana', 'Adıyaman', 'Afyonkarahisar', 'Ağrı', 'Amasya', 'Ankara', 'Antalya', 'Artvin', 'Aydın',
  'Balıkesir', 'Bilecik', 'Bingöl', 'Bitlis', 'Bolu', 'Burdur', 'Bursa', 'Çanakkale', 'Çankırı',
  'Çorum', 'Denizli', 'Diyarbakır', 'Edirne', 'Elazığ', 'Erzincan', 'Erzurum', 'Eskişehir',
  'Gaziantep', 'Giresun', 'Gümüşhane', 'Hakkâri', 'Hatay', 'Isparta', 'Mersin', 'İstanbul', 'İzmir',
  'Kars', 'Kastamonu', 'Kayseri', 'Kırklareli', 'Kırşehir', 'Kocaeli', 'Konya', 'Kütahya', 'Malatya',
  'Manisa', 'Kahramanmaraş', 'Mardin', 'Muğla', 'Muş', 'Nevşehir', 'Niğde', 'Ordu', 'Rize', 'Sakarya',
  'Samsun', 'Siirt', 'Sinop', 'Sivas', 'Tekirdağ', 'Tokat', 'Trabzon', 'Tunceli', 'Şanlıurfa', 'Uşak',
  'Van', 'Yozgat', 'Zonguldak', 'Aksaray', 'Bayburt', 'Karaman', 'Kırıkkale', 'Batman', 'Şırnak',
  'Bartın', 'Ardahan', 'Iğdır', 'Yalova', 'Karabük', 'Kilis', 'Osmaniye', 'Düzce',
];

const REPRESENTATIVE_DISTRICTS = [
  'Gebze', 'İskenderun', 'Alanya', 'Bandırma', 'Çorlu', 'Tarsus',
  'Çeşme', 'Ereğli', 'Fethiye', 'Midyat', 'Silopi', 'Söke',
];

const BULGARIA_CITIES = [
  { name: 'Sofia', country: 'BG', lat: 42.697708, lng: 23.321868 },
  { name: 'Plovdiv', country: 'BG', lat: 42.135408, lng: 24.74529 },
  { name: 'Svilengrad', country: 'BG', lat: 41.7667, lng: 26.2 },
];

// Minimal spec-compliant protobuf wire-format decoder for Mapbox Vector Tile v2 (MVT).
// Parses top-level field 3 (Layer), layer field 1 (name), field 2 (Feature messages), field 15 (version).
function readVarint(buf, offset) {
  let result = 0;
  let shift = 0;
  let pos = offset;
  while (pos < buf.length) {
    const byte = buf[pos++];
    result |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) return { value: result >>> 0, pos };
    shift += 7;
    if (shift > 35) throw new Error('Varint overflow');
  }
  throw new Error('Truncated varint');
}

function skipField(buf, pos, wireType) {
  if (wireType === 0) return readVarint(buf, pos).pos;
  if (wireType === 1) return pos + 8;
  if (wireType === 2) {
    const len = readVarint(buf, pos);
    return len.pos + len.value;
  }
  if (wireType === 5) return pos + 4;
  throw new Error(`Unsupported protobuf wireType ${wireType}`);
}

function decodeMvtLayerStats(rawTileBuf) {
  const buf = rawTileBuf[0] === 0x1f && rawTileBuf[1] === 0x8b ? gunzipSync(rawTileBuf) : rawTileBuf;
  const layers = {};
  let pos = 0;
  while (pos < buf.length) {
    const tag = readVarint(buf, pos);
    pos = tag.pos;
    const fieldNum = tag.value >>> 3;
    const wireType = tag.value & 7;
    if (fieldNum === 3 && wireType === 2) {
      const len = readVarint(buf, pos);
      const end = len.pos + len.value;
      pos = len.pos;
      let layerName = '';
      let featureCount = 0;
      let lp = pos;
      while (lp < end) {
        const ltag = readVarint(buf, lp);
        lp = ltag.pos;
        const lfield = ltag.value >>> 3;
        const lwire = ltag.value & 7;
        if (lfield === 1 && lwire === 2) {
          const slen = readVarint(buf, lp);
          layerName = buf.subarray(slen.pos, slen.pos + slen.value).toString('utf8');
          lp = slen.pos + slen.value;
        } else if (lfield === 2 && lwire === 2) {
          featureCount += 1;
          lp = skipField(buf, lp, lwire);
        } else {
          lp = skipField(buf, lp, lwire);
        }
      }
      if (layerName) layers[layerName] = (layers[layerName] || 0) + featureCount;
      pos = end;
    } else {
      pos = skipField(buf, pos, wireType);
    }
  }
  return layers;
}

function lngLatToTile(lng, lat, z) {
  const n = 2 ** z;
  const x = Math.floor(((lng + 180) / 360) * n);
  const latRad = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
  return { x, y };
}

async function resolvePlace(name, country = 'TR') {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const res = await fetch(`${BASE}/api/map-geocoding?q=${encodeURIComponent(name)}&kind=settlement&country=${country}&limit=3`);
    if (res.status === 429) {
      const waitSec = Number(res.headers.get('retry-after') || '5');
      await new Promise(r => setTimeout(r, (Math.min(waitSec, 65) + 1) * 1000));
      continue;
    }
    const json = await res.json();
    const top = json.results?.[0];
    if (!top) throw new Error(`Geocoding failed for ${name} (${country}) HTTP ${res.status}`);
    return top;
  }
  throw new Error(`Geocoding rate-limited repeatedly for ${name} (${country})`);
}

async function main() {
  const report = {
    baseUrl: BASE,
    capturedAt: new Date().toISOString(),
    decoder: 'MVT v2 protobuf wire-format decoder (real decoded feature counts)',
    pmtilesZoom: 13,
    provincesTotal: ALL_81_PROVINCES.length,
    provincesTileOk: 0,
    provincesBrowserRenderedOk: 0,
    districtsTotal: REPRESENTATIVE_DISTRICTS.length,
    districtsTileOk: 0,
    bulgariaTotal: BULGARIA_CITIES.length,
    bulgariaTileOk: 0,
    provinces: [],
    districts: [],
    bulgaria: [],
    routingMatrix: [],
    crossBorderScreenshots: [],
    failureRecovery: {},
  };

  const pmtiles = new PMTiles(`${BASE}/api/map-tiles/active.pmtiles`);
  const header = await pmtiles.getHeader();
  report.pmtilesHeader = {
    tileType: header.tileType,
    minZoom: header.minZoom,
    maxZoom: header.maxZoom,
    minLon: header.minLon,
    minLat: header.minLat,
    maxLon: header.maxLon,
    maxLat: header.maxLat,
    tileCompression: header.tileCompression,
  };

  // 1. Decode real MVT v2 features for all 81 Turkish provincial centers
  for (const prov of ALL_81_PROVINCES) {
    const place = await resolvePlace(prov, 'TR');
    const { x, y } = lngLatToTile(place.lng, place.lat, 13);
    const tile = await pmtiles.getZxy(13, x, y);
    const bytes = tile?.data?.byteLength ?? 0;
    const layerCounts = bytes > 0 ? decodeMvtLayerStats(Buffer.from(tile.data)) : {};
    const roadFeatures = layerCounts.transportation ?? 0;
    const ok = bytes > 500 && roadFeatures > 0;
    if (ok) report.provincesTileOk += 1;
    report.provinces.push({
      province: prov,
      matchedName: place.name,
      lat: place.lat,
      lng: place.lng,
      tile: `13/${x}/${y}`,
      bytes,
      layerFeatureCounts: layerCounts,
      roadFeatures,
      tileOk: ok,
      browserRenderedOk: false,
      uniqueSampleColors: 0,
    });
  }

  // 2. Representative TR districts
  for (const dist of REPRESENTATIVE_DISTRICTS) {
    const place = await resolvePlace(dist, 'TR');
    const { x, y } = lngLatToTile(place.lng, place.lat, 13);
    const tile = await pmtiles.getZxy(13, x, y);
    const bytes = tile?.data?.byteLength ?? 0;
    const layerCounts = bytes > 0 ? decodeMvtLayerStats(Buffer.from(tile.data)) : {};
    const roadFeatures = layerCounts.transportation ?? 0;
    const ok = bytes > 400 && roadFeatures > 0;
    if (ok) report.districtsTileOk += 1;
    report.districts.push({
      district: dist,
      lat: place.lat,
      lng: place.lng,
      tile: `13/${x}/${y}`,
      bytes,
      roadFeatures,
      buildingFeatures: layerCounts.building ?? 0,
      ok,
    });
  }

  // 3. Bulgarian cities (TR+BG basemap alignment)
  for (const bg of BULGARIA_CITIES) {
    const { x, y } = lngLatToTile(bg.lng, bg.lat, 13);
    const tile = await pmtiles.getZxy(13, x, y);
    const bytes = tile?.data?.byteLength ?? 0;
    const layerCounts = bytes > 0 ? decodeMvtLayerStats(Buffer.from(tile.data)) : {};
    const roadFeatures = layerCounts.transportation ?? 0;
    const ok = bytes > 500 && roadFeatures > 0;
    if (ok) report.bulgariaTileOk += 1;
    report.bulgaria.push({
      city: bg.name,
      country: bg.country,
      lat: bg.lat,
      lng: bg.lng,
      tile: `13/${x}/${y}`,
      bytes,
      roadFeatures,
      buildingFeatures: layerCounts.building ?? 0,
      ok,
    });
  }

  console.log(`MVT v2 decoded: ${report.provincesTileOk}/81 TR provinces, ${report.districtsTileOk}/${REPRESENTATIVE_DISTRICTS.length} districts, ${report.bulgariaTileOk}/${BULGARIA_CITIES.length} BG cities.`);

  // 4. Real Valhalla routing matrix (TR + BG cross-border + domestic + short street + waypoint)
  const routeTests = [
    { name: 'short-street-duzce', body: { originCoord: { lat: 40.8438, lng: 31.1565, label: 'Düzce Merkez' }, destinationCoord: { lat: 40.8482, lng: 31.1684, label: 'Düzce Sanayi' }, vehicleClass: 'ARTIC_40T' } },
    { name: 'duzce-sakarya-40t', body: { originKey: 'duzce', destinationKey: 'sakarya', vehicleClass: 'ARTIC_40T' } },
    { name: 'duzce-sakarya-18t-waypoint', body: { originKey: 'duzce', destinationKey: 'sakarya', waypoints: [{ placeKey: 'hendek' }], vehicleClass: 'RIGID_18T' } },
    { name: 'istanbul-sofia-crossborder', body: { originKey: 'istanbul', destinationKey: 'sofia', vehicleClass: 'ARTIC_40T' } },
    { name: 'sofia-plovdiv-bg', body: { originKey: 'sofia', destinationKey: 'plovdiv', vehicleClass: 'ARTIC_40T' } },
    { name: 'istanbul-ankara', body: { originKey: 'istanbul', destinationKey: 'ankara', vehicleClass: 'ARTIC_40T' } },
    { name: 'edirne-hakkari', body: { originKey: 'edirne', destinationKey: 'hakkari', vehicleClass: 'ARTIC_40T' } },
  ];

  for (const rt of routeTests) {
    const res = await fetch(`${BASE}/api/map-routing/demo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: BASE },
      body: JSON.stringify(rt.body),
    });
    const json = await res.json();
    const alt = json.alternatives?.[0];
    report.routingMatrix.push({
      name: rt.name,
      status: res.status,
      distanceKm: alt?.distanceKm ?? null,
      drivingMinutes: alt?.drivingMinutes ?? null,
      geometryPoints: alt?.geometry?.length ?? 0,
      ok: res.status === 200 && Boolean(alt?.distanceKm > 0 && alt?.geometry?.length >= 2),
    });
  }
  console.log(`Routing matrix: ${report.routingMatrix.filter(r => r.ok).length}/${routeTests.length} OK.`);

  // 5. Real headless Chromium MapLibre GL JS rendering across ALL 81 provinces + Sofia + Plovdiv at z=13
  const maplibreJs = readFileSync(resolve(process.cwd(), 'apps/web/node_modules/maplibre-gl/dist/maplibre-gl.js'), 'utf8');
  const pmtilesJs = readFileSync(resolve(process.cwd(), 'apps/web/node_modules/pmtiles/dist/pmtiles.js'), 'utf8');

  const browser = await chromium.launch({
    headless: true,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });

  try {
    const harnessCtx = await browser.newContext({ viewport: { width: 512, height: 384 }, deviceScaleFactor: 1 });
    const hPage = await harnessCtx.newPage();
    await hPage.route('http://127.0.0.1:3200/__verify-81', route => route.fulfill({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      body: '<!doctype html><html><body style="margin:0"><div id="map" style="width:512px;height:384px"></div></body></html>',
    }));
    await hPage.goto(`${BASE}/__verify-81`, { waitUntil: 'domcontentloaded' });
    await hPage.addScriptTag({ content: pmtilesJs });
    await hPage.addScriptTag({ content: maplibreJs });

    let pmtiles206Harness = 0;
    hPage.on('response', r => {
      if (r.url().includes('.pmtiles') && r.status() === 206) pmtiles206Harness += 1;
    });

    await hPage.evaluate(async base => {
      const protocol = new window.pmtiles.Protocol();
      window.maplibregl.addProtocol('pmtiles', protocol.tile);
      const map = new window.maplibregl.Map({
        container: 'map',
        preserveDrawingBuffer: true,
        attributionControl: false,
        fadeDuration: 0,
        style: {
          version: 8,
          sources: {
            omt: { type: 'vector', url: `pmtiles://${base}/api/map-tiles/active.pmtiles` },
          },
          layers: [
            { id: 'bg', type: 'background', paint: { 'background-color': '#eef1ea' } },
            { id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water', paint: { 'fill-color': '#9ec8e8' } },
            { id: 'landcover', type: 'fill', source: 'omt', 'source-layer': 'landcover', paint: { 'fill-color': '#cfe0c4' } },
            { id: 'building', type: 'fill', source: 'omt', 'source-layer': 'building', paint: { 'fill-color': '#c6d1db' } },
            { id: 'roads-minor', type: 'line', source: 'omt', 'source-layer': 'transportation', filter: ['!', ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary']]]], paint: { 'line-color': '#94a3b8', 'line-width': 1.2 } },
            { id: 'roads-major', type: 'line', source: 'omt', 'source-layer': 'transportation', filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary']]], paint: { 'line-color': '#e69f00', 'line-width': 2.8 } },
          ],
        },
        center: [32.854, 39.921],
        zoom: 13,
      });
      await new Promise((res, rej) => {
        const t = setTimeout(() => rej(new Error('MapLibre harness load timeout')), 12000);
        map.on('error', e => console.error('MAPERR', e.error?.message));
        map.once('load', () => { clearTimeout(t); res(); });
      });
      window.__verifyMap = map;
      window.__sampleColors = () => {
        const c = map.getCanvas();
        const gl = c.getContext('webgl2') || c.getContext('webgl');
        const px = new Uint8Array(4 * c.width * c.height);
        gl.readPixels(0, 0, c.width, c.height, gl.RGBA, gl.UNSIGNED_BYTE, px);
        const colors = new Set();
        for (let i = 0; i < px.length; i += 64) {
          colors.add((px[i] >> 4) * 256 + (px[i + 1] >> 4) * 16 + (px[i + 2] >> 4));
        }
        return colors.size;
      };
      window.__jumpAndSample = (lng, lat) => new Promise(res => {
        map.jumpTo({ center: [lng, lat], zoom: 13 });
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          map.once('render', () => res(window.__sampleColors()));
          map.triggerRepaint();
        };
        const timer = setTimeout(finish, 3000);
        map.once('idle', () => {
          clearTimeout(timer);
          finish();
        });
      });
    }, BASE);

    for (let i = 0; i < report.provinces.length; i += 1) {
      const p = report.provinces[i];
      const colors = await hPage.evaluate(([lng, lat]) => window.__jumpAndSample(lng, lat), [p.lng, p.lat]);
      p.uniqueSampleColors = colors;
      p.browserRenderedOk = colors >= 3;
      if (p.browserRenderedOk) report.provincesBrowserRenderedOk += 1;
      if ((i + 1) % 20 === 0 || i === report.provinces.length - 1) {
        console.log(`Rendered ${i + 1}/81 provinces (ok=${report.provincesBrowserRenderedOk})`);
      }
    }
    report.harnessPmtiles206 = pmtiles206Harness;
    await harnessCtx.close();
    console.log(`Chromium z=13 rendered: ${report.provincesBrowserRenderedOk}/81 provinces (HTTP 206 tiles: ${pmtiles206Harness}).`);

    // 6. Visual screenshots of Istanbul -> Sofia and Sofia -> Plovdiv in the REAL /map-demo UI!
    const uiCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const page = await uiCtx.newPage();
    await page.goto(`${BASE}/map-demo`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForSelector('canvas', { timeout: 20000 });
    await page.waitForTimeout(3000);

    // Select İstanbul -> Sofia
    const selects = page.locator('section[aria-label="Rota parametreleri"] select');
    await selects.nth(0).selectOption('istanbul');
    await selects.nth(1).selectOption('sofia');
    await page.waitForTimeout(4000);
    await page.screenshot({ path: resolve(SHOT_DIR, 'istanbul-sofia-crossborder.png'), timeout: 20000 });
    report.crossBorderScreenshots.push('istanbul-sofia-crossborder.png');

    // Select Sofia -> Plovdiv
    await selects.nth(0).selectOption('sofia');
    await selects.nth(1).selectOption('plovdiv');
    await page.waitForTimeout(3500);
    await page.screenshot({ path: resolve(SHOT_DIR, 'sofia-plovdiv-bg.png'), timeout: 20000 });
    report.crossBorderScreenshots.push('sofia-plovdiv-bg.png');
    await uiCtx.close();

    // 7. Intentional failure/recovery checks (isolated from normal-mode acceptance)
    const routeCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const routePage = await routeCtx.newPage();
    let basemapAlive = 0;
    routePage.on('response', r => {
      if (r.url().includes('.pmtiles') && r.status() === 206) basemapAlive += 1;
    });
    await routePage.route('**/api/map-routing/demo', route => {
      if (route.request().method() === 'POST') {
        return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'VALHALLA_GATEWAY_UNAVAILABLE', message: 'Simulated routing outage' }) });
      }
      return route.continue();
    });
    await routePage.goto(`${BASE}/map-demo`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await routePage.waitForTimeout(3500);
    const routeAlerts = await routePage.locator('[role="alert"]').allInnerTexts();
    report.failureRecovery.routingFailure = {
      basemapPmtiles206: basemapAlive,
      alertsShown: routeAlerts.length,
      sample: routeAlerts.join(' | ').slice(0, 220),
    };
    await routeCtx.close();
  } finally {
    await browser.close();
  }

  writeFileSync(resolve(SHOT_DIR, '81-provinces-tiles-report.json'), JSON.stringify(report, null, 2));
  assert.equal(report.provincesTileOk, 81, `Expected 81/81 decoded MVT v2 provinces, got ${report.provincesTileOk}`);
  assert.equal(report.provincesBrowserRenderedOk, 81, `Expected 81/81 Chromium-rendered provinces, got ${report.provincesBrowserRenderedOk}`);
  assert.equal(report.bulgariaTileOk, BULGARIA_CITIES.length, `Expected ${BULGARIA_CITIES.length} BG cities decoded`);
  assert.ok(report.routingMatrix.every(r => r.ok), 'Expected all routing matrix routes OK');
  assert.ok(report.failureRecovery.routingFailure.basemapPmtiles206 > 0, 'Basemap must stay alive during routing outage');
}

main().catch(err => {
  console.error('VERIFY FAILED:', err);
  process.exit(1);
});
