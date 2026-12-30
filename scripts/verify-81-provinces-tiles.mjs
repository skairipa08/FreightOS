#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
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

const DETAILED_14_CITIES = [
  'İstanbul', 'Ankara', 'İzmir', 'Bursa', 'Düzce', 'Sakarya', 'Antalya',
  'Samsun', 'Trabzon', 'Erzurum', 'Van', 'Gaziantep', 'Diyarbakır', 'Mardin',
];

// Fallback coordinates only for geocoding lookup disambiguation (province name -> OSM search)
function lngLatToTile(lng, lat, z) {
  const n = 2 ** z;
  const x = Math.floor(((lng + 180) / 360) * n);
  const latRad = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
  return { x, y };
}

function detectMvtLayers(buf) {
  // Check gunzip magic 0x1f 0x8b
  const raw = buf[0] === 0x1f && buf[1] === 0x8b ? gunzipSync(buf) : buf;
  const str = raw.toString('latin1');
  const candidates = ['transportation', 'building', 'place', 'water', 'waterway', 'landuse', 'landcover', 'park', 'boundary', 'transportation_name'];
  return candidates.filter(name => str.includes(name));
}

async function resolvePlace(name) {
  const res = await fetch(`${BASE}/api/map-geocoding?q=${encodeURIComponent(name)}&kind=settlement&country=TR&limit=3`);
  const json = await res.json();
  const top = json.results?.[0];
  if (!top) throw new Error(`Geocoding failed for ${name}`);
  return top;
}

async function main() {
  const report = {
    baseUrl: BASE,
    capturedAt: new Date().toISOString(),
    pmtilesZoom: 13,
    provincesTotal: ALL_81_PROVINCES.length,
    provincesTileOk: 0,
    districtsTotal: REPRESENTATIVE_DISTRICTS.length,
    districtsTileOk: 0,
    provinces: [],
    districts: [],
    browserCityRenders: [],
    routingMatrix: [],
    failureRecovery: {},
  };

  const pmtiles = new PMTiles(`${BASE}/api/map-tiles/turkey.pmtiles`);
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

  // 1. Verify actual z=13 PMTiles vector tile bytes + OSM layers for all 81 provinces
  for (const prov of ALL_81_PROVINCES) {
    const place = await resolvePlace(prov);
    const { x, y } = lngLatToTile(place.lng, place.lat, 13);
    const tile = await pmtiles.getZxy(13, x, y);
    const bytes = tile?.data?.byteLength ?? 0;
    const layers = bytes > 0 ? detectMvtLayers(Buffer.from(tile.data)) : [];
    const hasRoadLayer = layers.includes('transportation');
    const ok = bytes > 500 && hasRoadLayer;
    if (ok) report.provincesTileOk += 1;
    report.provinces.push({
      province: prov,
      matchedName: place.name,
      lat: place.lat,
      lng: place.lng,
      tile: `13/${x}/${y}`,
      bytes,
      layers,
      ok,
    });
  }

  // 2. Verify representative districts at z=13
  for (const dist of REPRESENTATIVE_DISTRICTS) {
    const place = await resolvePlace(dist);
    const { x, y } = lngLatToTile(place.lng, place.lat, 13);
    const tile = await pmtiles.getZxy(13, x, y);
    const bytes = tile?.data?.byteLength ?? 0;
    const layers = bytes > 0 ? detectMvtLayers(Buffer.from(tile.data)) : [];
    const ok = bytes > 400 && layers.includes('transportation');
    if (ok) report.districtsTileOk += 1;
    report.districts.push({
      district: dist,
      matchedName: place.name,
      lat: place.lat,
      lng: place.lng,
      tile: `13/${x}/${y}`,
      bytes,
      layers,
      ok,
    });
  }

  console.log(`PMTiles z=13 verified: ${report.provincesTileOk}/81 provinces, ${report.districtsTileOk}/${REPRESENTATIVE_DISTRICTS.length} districts.`);

  // 3. Real Valhalla routing matrix (short street, long-distance, intermediate stop, truck profiles)
  const routeTests = [
    { name: 'short-street-duzce', body: { originCoord: { lat: 40.8438, lng: 31.1565, label: 'Düzce Merkez' }, destinationCoord: { lat: 40.8482, lng: 31.1684, label: 'Düzce Sanayi' }, vehicleClass: 'ARTIC_40T' } },
    { name: 'duzce-sakarya-40t', body: { originKey: 'duzce', destinationKey: 'sakarya', vehicleClass: 'ARTIC_40T' } },
    { name: 'duzce-sakarya-18t-waypoint', body: { originKey: 'duzce', destinationKey: 'sakarya', waypoints: [{ placeKey: 'hendek' }], vehicleClass: 'RIGID_18T' } },
    { name: 'duzce-sakarya-van-avoid-tolls', body: { originKey: 'duzce', destinationKey: 'sakarya', vehicleClass: 'VAN_3_5T', avoidTolls: true } },
    { name: 'istanbul-ankara', body: { originKey: 'istanbul', destinationKey: 'ankara', vehicleClass: 'ARTIC_40T' } },
    { name: 'bursa-izmir', body: { originKey: 'bursa', destinationKey: 'izmir', vehicleClass: 'ARTIC_40T' } },
    { name: 'ankara-samsun', body: { originKey: 'ankara', destinationKey: 'samsun', vehicleClass: 'ARTIC_40T' } },
    { name: 'antalya-konya', body: { originKey: 'antalya', destinationKey: 'konya', vehicleClass: 'ARTIC_40T' } },
    { name: 'gaziantep-van', body: { originKey: 'gaziantep', destinationKey: 'van', vehicleClass: 'ARTIC_40T' } },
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
      alternatives: json.alternatives?.length ?? 0,
      geometryPoints: alt?.geometry?.length ?? 0,
      providerId: json.providerId ?? null,
      ok: res.status === 200 && Boolean(alt?.distanceKm > 0 && alt?.geometry?.length >= 2),
    });
  }

  console.log(`Routing matrix verified: ${report.routingMatrix.filter(r => r.ok).length}/${routeTests.length} OK.`);

  // 4. Real headless Chromium verification of 14 mandatory detailed cities + failure/recovery states
  const browser = await chromium.launch({
    headless: true,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });

  try {
    // 4a. Normal /map-demo + 14 cities
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    let pmtiles206 = 0;
    let route200 = 0;
    page.on('response', r => {
      if (r.url().includes('.pmtiles') && r.status() === 206) pmtiles206 += 1;
      if (r.url().includes('/api/map-routing/demo') && r.request().method() === 'POST' && r.status() === 200) route200 += 1;
    });

    await page.goto(`${BASE}/map-demo`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForSelector('canvas', { timeout: 20000 });
    await page.waitForTimeout(3000);

    for (const city of DETAILED_14_CITIES) {
      const before206 = pmtiles206;
      const beforeRoute = route200;
      const searchInput = page.getByTestId('map-place-search');
      await searchInput.fill(city);
      await page.waitForTimeout(450);
      const list = page.getByTestId('map-search-results');
      if (await list.count()) {
        await list.getByRole('option').first().click();
        await page.waitForTimeout(350);
        const calcBtn = page.getByTestId('recalculate-route-btn');
        if (await calcBtn.isEnabled()) {
          await calcBtn.click();
          await page.waitForTimeout(2400);
        }
      }
      const slug = city.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
      const canvasEl = page.locator('canvas').first();
      const box = await canvasEl.boundingBox();
      let screenshotSaved = false;
      if (box && box.width > 100 && box.height > 100) {
        await page.screenshot({ path: resolve(SHOT_DIR, `city-${slug}.png`), clip: box, timeout: 15000 });
        screenshotSaved = true;
      }
      report.browserCityRenders.push({
        city,
        pmtiles206Delta: pmtiles206 - before206,
        route200Delta: route200 - beforeRoute,
        screenshotSaved,
        canvasSize: box ? `${Math.round(box.width)}x${Math.round(box.height)}` : null,
      });
    }
    await ctx.close();

    // 4b. Tile failure guard: intercept .pmtiles -> 500
    const tileCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const tilePage = await tileCtx.newPage();
    await tilePage.route('**/*.pmtiles*', route => route.fulfill({ status: 500, body: 'tile failure test' }));
    await tilePage.goto(`${BASE}/map-demo`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await tilePage.waitForTimeout(3500);
    const tileAlert = await tilePage.locator('[role="alert"]').allInnerTexts();
    report.failureRecovery.tileFailure = {
      alertsShown: tileAlert.length,
      sample: tileAlert.join(' | ').slice(0, 220),
    };
    await tileCtx.close();

    // 4c. Routing failure guard: intercept POST /api/map-routing/demo -> 503 while basemap stays alive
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
  console.log('\nReport saved:', resolve(SHOT_DIR, '81-provinces-tiles-report.json'));
  assert.equal(report.provincesTileOk, 81, `Expected 81/81 provinces OK, got ${report.provincesTileOk}`);
  assert.ok(report.routingMatrix.every(r => r.ok), 'Expected all routing matrix tests OK');
  assert.ok(report.failureRecovery.routingFailure.basemapPmtiles206 > 0, 'Basemap must stay alive during routing outage');
}

main().catch(err => {
  console.error('VERIFY FAILED:', err);
  process.exit(1);
});
