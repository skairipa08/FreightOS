#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium, firefox, webkit } = require('../node_modules/@playwright/test');

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3200';
const OUT_DIR = resolve(process.cwd(), 'docs/screenshots/demo-rebuild-01/cross-browser');
mkdirSync(OUT_DIR, { recursive: true });

const VIEWPORTS = [
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'mobile-430', width: 430, height: 932 },
  { name: 'ipad-portrait-768', width: 768, height: 1024 },
  { name: 'ipad-landscape-1024', width: 1024, height: 768 },
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'desktop-1920', width: 1920, height: 1080 },
];

async function measureCwv(browser, path, viewport, label) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    window.__cwv = { lcp: null, cls: 0, fcp: null };
    try {
      new PerformanceObserver(list => {
        for (const e of list.getEntries()) {
          if (e.name === 'first-contentful-paint') window.__cwv.fcp = Math.round(e.startTime);
        }
      }).observe({ type: 'paint', buffered: true });
      new PerformanceObserver(list => {
        const entries = list.getEntries();
        if (entries.length) window.__cwv.lcp = Math.round(entries[entries.length - 1].startTime);
      }).observe({ type: 'largest-contentful-paint', buffered: true });
      new PerformanceObserver(list => {
        for (const e of list.getEntries()) {
          if (!e.hadRecentInput) window.__cwv.cls += e.value;
        }
      }).observe({ type: 'layout-shift', buffered: true });
    } catch { /* unsupported */ }
  });
  await page.goto(`${BASE}${path}`, { waitUntil: 'load', timeout: 35000 });
  await page.waitForTimeout(3000);
  const metrics = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    const resources = performance.getEntriesByType('resource');
    const jsBytes = resources
      .filter(r => r.initiatorType === 'script')
      .reduce((acc, r) => acc + (r.transferSize || 0), 0);
    return {
      ttfbMs: nav ? Math.round(nav.responseStart - nav.requestStart) : null,
      dclMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
      loadMs: nav ? Math.round(nav.loadEventEnd) : null,
      fcpMs: window.__cwv?.fcp ?? null,
      lcpMs: window.__cwv?.lcp ?? null,
      cls: Number((window.__cwv?.cls ?? 0).toFixed(4)),
      jsTransferKb: Math.round(jsBytes / 1024),
    };
  });
  await ctx.close();
  return { label, path, viewport: `${viewport.width}x${viewport.height}`, ...metrics };
}

async function testEngine(name, engine, launchOpts) {
  const rows = [];
  let browser;
  try {
    browser = await engine.launch(launchOpts);
    for (const vp of VIEWPORTS) {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      const hydrationErrors = [];
      const pageErrors = [];
      page.on('console', m => {
        if (m.type() === 'error' && /hydration|did not match/i.test(m.text())) hydrationErrors.push(m.text());
      });
      page.on('pageerror', e => pageErrors.push(e.message));
      await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(1800);
      const metrics = await page.evaluate(() => ({
        overflowPx: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
        brokenImages: Array.from(document.querySelectorAll('img')).filter(i => i.complete && i.naturalWidth === 0).length,
        hasH1: Boolean(document.querySelector('h1')),
        canvasCount: document.querySelectorAll('canvas').length,
      }));
      rows.push({
        engine: name,
        viewport: vp.name,
        ...metrics,
        hydrationErrors: hydrationErrors.length,
        pageErrors: pageErrors.length,
        ok: metrics.overflowPx <= 1 && metrics.brokenImages === 0 && metrics.hasH1 && hydrationErrors.length === 0 && pageErrors.length === 0,
      });
      await ctx.close();
    }

    // Strict normal-mode /map-demo acceptance: MUST render actual canvas, PMTiles 206, route 200, and ZERO error alerts!
    const ctx = await browser.newContext({ viewport: { width: 1024, height: 768 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    let pmtiles206 = 0;
    let route200 = 0;
    let route429 = 0;
    page.on('response', r => {
      if (r.url().includes('.pmtiles') && r.status() === 206) pmtiles206 += 1;
      if (r.url().includes('/api/map-routing/demo') && r.request().method() === 'POST') {
        if (r.status() === 200) route200 += 1;
        if (r.status() === 429) route429 += 1;
      }
    });
    await page.goto(`${BASE}/map-demo`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForSelector('canvas', { timeout: 20000 });
    await page.waitForTimeout(3500);
    const mapCheck = await page.evaluate(() => ({
      overflowPx: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
      canvasCount: document.querySelectorAll('canvas').length,
      errorAlerts: Array.from(document.querySelectorAll('[role="alert"]')).map(el => el.textContent?.trim()).filter(Boolean),
    }));
    rows.push({
      engine: name,
      viewport: 'map-demo-1024x768',
      ...mapCheck,
      pmtiles206,
      route200,
      route429,
      // Strict: NO `|| errorAlerts.length > 0` escape hatch!
      ok: mapCheck.overflowPx <= 1 && mapCheck.canvasCount >= 1 && mapCheck.errorAlerts.length === 0 && pmtiles206 >= 1 && route200 >= 1 && route429 === 0,
    });
    await ctx.close();
  } catch (err) {
    rows.push({ engine: name, viewport: 'launch', ok: false, error: err instanceof Error ? err.message : String(err) });
  } finally {
    if (browser) await browser.close();
  }
  return rows;
}

async function main() {
  const report = {
    baseUrl: BASE,
    capturedAt: new Date().toISOString(),
    engines: [],
    cwv: [],
  };

  report.engines.push(
    ...(await testEngine('chromium', chromium, {
      headless: true,
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    })),
  );
  report.engines.push(...(await testEngine('firefox', firefox, { headless: true })));
  report.engines.push(...(await testEngine('webkit', webkit, { headless: true })));

  // Core Web Vitals on Chromium (desktop + mobile)
  const cwvBrowser = await chromium.launch({
    headless: true,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  try {
    report.cwv.push(await measureCwv(cwvBrowser, '/', { width: 1440, height: 900 }, 'home-desktop'));
    report.cwv.push(await measureCwv(cwvBrowser, '/', { width: 390, height: 844 }, 'home-mobile'));
    report.cwv.push(await measureCwv(cwvBrowser, '/map-demo', { width: 1440, height: 900 }, 'map-demo-desktop'));
    report.cwv.push(await measureCwv(cwvBrowser, '/app/overview', { width: 1440, height: 900 }, 'app-overview-desktop'));
  } finally {
    await cwvBrowser.close();
  }

  const outPath = resolve(OUT_DIR, 'cross-browser-cwv-report.json');
  writeFileSync(outPath, JSON.stringify(report, null, 2));
  const passed = report.engines.filter(r => r.ok).length;
  console.log('Cross-browser passed:', passed, '/', report.engines.length);
  console.log('CWV:', JSON.stringify(report.cwv, null, 2));
  assert.equal(passed, report.engines.length, 'Expected ALL cross-browser checks (including strict /map-demo rendering) to pass');
  for (const row of report.cwv) {
    assert.ok(row.cls <= 0.1, `Expected CLS <= 0.1 on ${row.label}, got ${row.cls}`);
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
