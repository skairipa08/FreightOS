import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const BASE = 'http://127.0.0.1:3200';
const SHOT_DIR = resolve(process.cwd(), 'docs/screenshots/demo-rebuild-01');
mkdirSync(SHOT_DIR, { recursive: true });

const results = {
  baseUrl: BASE,
  capturedAt: new Date().toISOString(),
  pages: [],
  pmtilesRangeRequests: 0,
  valhallaRouteRequests: 0,
  consoleErrors: [],
  pageErrors: [],
  citiesVerified: [],
};

const browser = await chromium.launch({
  headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});

async function checkPage(name, path, viewport, opts = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errs = [];
  const pErrs = [];
  let pmtiles206 = 0;
  let route200 = 0;

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const txt = msg.text();
      if (!txt.includes('favicon')) errs.push(txt);
    }
  });
  page.on('pageerror', (err) => pErrs.push(err.message));
  page.on('response', (res) => {
    const u = res.url();
    if (u.includes('.pmtiles') && res.status() === 206) pmtiles206 += 1;
    if (u.includes('/api/map-routing/demo') && res.status() === 200 && res.request().method() === 'POST') route200 += 1;
  });

  await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(opts.waitMs ?? 3500);

  if (opts.action) {
    await opts.action(page);
    await page.waitForTimeout(opts.afterMs ?? 2500);
  }

  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    overflowPx: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
    canvasCount: document.querySelectorAll('canvas').length,
    brokenImages: Array.from(document.querySelectorAll('img')).filter((img) => img.complete && img.naturalWidth === 0).map((img) => img.src),
    hasAttribution: document.body.innerText.includes('OpenStreetMap'),
  }));

  if (opts.screenshot) {
    await page.screenshot({
      path: resolve(SHOT_DIR, opts.screenshot),
      fullPage: Boolean(opts.fullPage),
      timeout: 30000,
    });
  }

  results.pmtilesRangeRequests += pmtiles206;
  results.valhallaRouteRequests += route200;
  results.consoleErrors.push(...errs.map((e) => `${name}: ${e}`));
  results.pageErrors.push(...pErrs.map((e) => `${name}: ${e}`));
  results.pages.push({
    name,
    path,
    viewport,
    overflowPx: metrics.overflowPx,
    canvasCount: metrics.canvasCount,
    brokenImages: metrics.brokenImages,
    hasAttribution: metrics.hasAttribution,
    pmtiles206,
    route200,
    consoleErrors: errs.length,
    pageErrors: pErrs.length,
  });

  await ctx.close();
}

try {
  // 1. Homepage multi-viewport checks + screenshots
  await checkPage('home-desktop', '/', { width: 1440, height: 900 }, { screenshot: '01-home-desktop-1440.png', waitMs: 5000 });
  await checkPage('home-desktop-full', '/', { width: 1440, height: 900 }, { screenshot: '02-home-desktop-full.png', fullPage: true, waitMs: 4500 });
  await checkPage('home-ipad', '/', { width: 768, height: 1024 }, { screenshot: '03-home-ipad-768.png', waitMs: 4500 });
  await checkPage('home-ipad-landscape', '/', { width: 1024, height: 768 }, { waitMs: 3000 });
  await checkPage('home-mobile', '/', { width: 390, height: 844 }, { screenshot: '04-home-mobile-390.png', waitMs: 4500 });
  await checkPage('home-1920', '/', { width: 1920, height: 1080 }, { waitMs: 3000 });

  // 2. Nationwide /map-demo + city preset captures
  await checkPage('map-demo-default', '/map-demo', { width: 1440, height: 900 }, {
    screenshot: '05-map-demo-turkey.png',
    waitMs: 5000,
    action: async (page) => {
      const btn = page.getByRole('button', { name: 'Türkiye (81 İl)' });
      if (await btn.count()) await btn.first().click();
    },
    afterMs: 3000,
  });

  await checkPage('map-demo-istanbul', '/map-demo', { width: 1440, height: 900 }, {
    screenshot: '06-map-demo-istanbul.png',
    waitMs: 4000,
    action: async (page) => {
      const btn = page.getByRole('button', { name: 'İstanbul' });
      if (await btn.count()) await btn.first().click();
    },
    afterMs: 3500,
  });

  await checkPage('map-demo-ankara', '/map-demo', { width: 1440, height: 900 }, {
    screenshot: '07-map-demo-ankara.png',
    waitMs: 4000,
    action: async (page) => {
      const btn = page.getByRole('button', { name: 'Ankara' });
      if (await btn.count()) await btn.first().click();
    },
    afterMs: 3500,
  });

  // 3. Interactive demo & public interior routes
  await checkPage('app-overview', '/app/overview', { width: 1440, height: 900 }, { screenshot: '08-app-overview.png', waitMs: 3500 });
  await checkPage('app-routes', '/app/routes', { width: 1440, height: 900 }, { screenshot: '09-app-routes.png', waitMs: 3500 });
  await checkPage('pricing', '/pricing', { width: 1440, height: 900 }, { screenshot: '10-pricing.png', waitMs: 2500 });
  await checkPage('platform', '/platform', { width: 1440, height: 900 }, { waitMs: 2000 });
  await checkPage('solutions', '/solutions', { width: 1440, height: 900 }, { waitMs: 2000 });
  await checkPage('trust', '/trust', { width: 1440, height: 900 }, { waitMs: 2000 });
  await checkPage('legal', '/legal', { width: 1440, height: 900 }, { waitMs: 2000 });

  // 4. Verify all 14 mandatory detailed cities resolve via real local OSM geocoding
  const cities = ['İstanbul', 'Ankara', 'İzmir', 'Bursa', 'Düzce', 'Sakarya', 'Antalya', 'Samsun', 'Trabzon', 'Erzurum', 'Van', 'Gaziantep', 'Diyarbakır', 'Mardin'];
  for (const city of cities) {
    const res = await fetch(`${BASE}/api/map-geocoding?q=${encodeURIComponent(city)}&limit=1`);
    const json = await res.json();
    const top = json.results?.[0];
    results.citiesVerified.push({ city, ok: Boolean(top), name: top?.name ?? null, lat: top?.lat ?? null, lng: top?.lng ?? null });
  }

  writeFileSync(resolve(SHOT_DIR, 'qa-report.json'), JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
} finally {
  await browser.close();
}
