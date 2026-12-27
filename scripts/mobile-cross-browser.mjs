import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium, webkit, firefox, devices } = require('@playwright/test');

const BASE_URL = process.env.BASE_URL ?? 'http://127.0.0.1:3107';
const OUT_DIR = process.env.OUT_DIR ?? 'docs/audits';

const MATRIX_TARGETS = [
  { name: 'chromium-desktop', type: chromium, opts: { viewport: { width: 1440, height: 900 } } },
  { name: 'chromium-android-mobile', type: chromium, opts: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
  { name: 'chromium-320', type: chromium, opts: { viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true } },
  { name: 'webkit-iphone', type: webkit, opts: { ...devices['iPhone 14'], viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
  { name: 'webkit-ipad-portrait', type: webkit, opts: { viewport: { width: 768, height: 1024 }, hasTouch: true, isMobile: true } },
  { name: 'webkit-ipad-landscape', type: webkit, opts: { viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: false } },
  { name: 'firefox-desktop', type: firefox, opts: { viewport: { width: 1280, height: 800 } } },
];

const ROUTES = [
  '/',
  '/pricing',
  '/legal',
  '/login',
  '/track',
  '/app/overview',
  '/app/marketplace',
  '/app/documents',
  '/app/routes',
  '/app/cpie',
  '/app/jobs',
  '/app/planning',
];

async function run() {
  await mkdir(OUT_DIR, { recursive: true });
  const results = [];
  const controlMatrix = [];
  let failCount = 0;

  for (const target of MATRIX_TARGETS) {
    const browser = await target.type.launch({ headless: true });
    try {
      const ctx = await browser.newContext({ ...target.opts, reducedMotion: 'reduce' });
      await ctx.addInitScript(() => {
        if (!localStorage.getItem('freightos-account-language')) localStorage.setItem('freightos-account-language', 'tr');
        if (!localStorage.getItem('freightos-theme')) localStorage.setItem('freightos-theme', 'dark');
      });
      const page = await ctx.newPage();
      const pageErrors = [];

      for (const route of ROUTES) {
        const routeErrors = [];
        const onErr = err => { routeErrors.push(err.message); pageErrors.push(err.message); };
        page.on('pageerror', onErr);
        await page.goto(BASE_URL + route, { waitUntil: 'domcontentloaded', timeout: 25_000 });
        if (route.startsWith('/app/')) {
          await page.locator('.private-app[data-ready=true]').first().waitFor({ timeout: 10_000 }).catch(() => {});
        }
        await page.evaluate(() => document.fonts.ready);
        page.off('pageerror', onErr);
        const metrics = await page.evaluate(() => {
          const ov = document.documentElement.scrollWidth - document.documentElement.clientWidth;
          const nav = document.querySelector('.side-nav');
          const footer = document.querySelector('.side-bottom');
          const navOverlap = Boolean(nav && footer && nav.getBoundingClientRect().bottom > footer.getBoundingClientRect().top + 1);
          const vpMeta = document.querySelector('meta[name="viewport"]')?.getAttribute('content') ?? '';
          const controls = Array.from(document.querySelectorAll('button, a[href], input:not([type="hidden"]), select, textarea, summary'))
            .filter(el => {
              const r = el.getBoundingClientRect();
              return r.width > 0 && r.height > 0;
            })
            .map(el => ({
              tag: el.tagName.toLowerCase(),
              type: el.getAttribute('type') ?? undefined,
              label: (el.getAttribute('aria-label') || el.getAttribute('data-testid') || el.textContent || el.getAttribute('placeholder') || el.getAttribute('name') || '').trim().replace(/\s+/g, ' ').slice(0, 40),
              disabled: el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true',
            }));
          return { ov, navOverlap, vpMeta, controlCount: controls.length, controls };
        });

        const status = metrics.ov <= 1 && !metrics.navOverlap && routeErrors.length === 0 ? 'PASS' : 'FAIL';
        if (status === 'FAIL') failCount++;
        results.push({
          engine: target.name,
          route,
          overflowX: metrics.ov,
          navOverlap: metrics.navOverlap,
          viewportMeta: metrics.vpMeta,
          controlCount: metrics.controlCount,
          routeErrors: routeErrors.length ? routeErrors : undefined,
          status,
        });

        // Capture full DOM interactive-control inventory once (from chromium-android-mobile)
        if (target.name === 'chromium-android-mobile') {
          controlMatrix.push({
            route,
            role: route.startsWith('/app/') ? 'demo-carrier' : 'public',
            controlCount: metrics.controlCount,
            status,
            controls: metrics.controls,
          });
        }
      }

      // Critical workflow check per engine: theme + language persistence + back/forward + dialog
      await page.goto(BASE_URL + '/app/overview', { waitUntil: 'domcontentloaded' });
      await page.locator('.private-app[data-ready=true]').waitFor({ timeout: 10_000 });
      await page.locator('.desk-theme').click();
      const themeAfter = await page.locator('.private-app').getAttribute('data-theme');
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('.private-app[data-ready=true]').waitFor({ timeout: 10_000 });
      const themeReloaded = await page.locator('.private-app').getAttribute('data-theme');
      const persistOk = themeAfter === 'light' && themeReloaded === 'light';
      if (!persistOk) failCount++;
      results.push({
        engine: target.name,
        route: '/app/overview (theme-persistence)',
        status: persistOk ? 'PASS' : 'FAIL',
        detail: `${themeAfter}->${themeReloaded}`,
      });

      await page.goto(BASE_URL + '/app/documents', { waitUntil: 'domcontentloaded' });
      await page.locator('.private-app[data-ready=true]').waitFor({ timeout: 10_000 });
      await page.getByTestId('docs-tab-cmr').click();
      const cmrOv = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (cmrOv > 1) failCount++;
      results.push({ engine: target.name, route: '/app/documents#cmr', overflowX: cmrOv, status: cmrOv <= 1 ? 'PASS' : 'FAIL' });

      // Browser back/forward check
      await page.goBack({ waitUntil: 'domcontentloaded' });
      const backOk = page.url().includes('/app/overview');
      results.push({ engine: target.name, route: 'history-back', status: backOk ? 'PASS' : 'FAIL', detail: page.url() });
      if (!backOk) failCount++;

      // 320px compact badge check
      if (target.name === 'chromium-320') {
        await page.goto(BASE_URL + '/login', { waitUntil: 'domcontentloaded' });
        const shortTxt = await page.locator('.access-header .language-select-short').textContent();
        const ok320 = shortTxt?.trim() === 'TR';
        if (!ok320) failCount++;
        results.push({ engine: target.name, route: '/login (compact-lang-badge)', status: ok320 ? 'PASS' : 'FAIL', detail: shortTxt });
      }

      await ctx.close();
      console.log(`Done ${target.name} (errors=${pageErrors.length})`);
    } finally {
      await browser.close();
    }
  }

  const outJson = {
    generatedAt: new Date().toISOString(),
    engines: MATRIX_TARGETS.map(t => t.name),
    totalChecks: results.length,
    passCount: results.filter(r => r.status === 'PASS').length,
    failCount,
    results,
    interactiveControlInventory: controlMatrix,
  };
  await writeFile(join(OUT_DIR, 'mobile-acceptance-control-matrix.json'), JSON.stringify(outJson, null, 2));
  console.log(`\nCROSS-BROWSER SUMMARY: ${outJson.passCount}/${outJson.totalChecks} PASS, ${failCount} FAIL`);
  if (failCount > 0) process.exit(1);
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
