#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('../node_modules/@playwright/test');

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3200';
const SHOT_DIR = resolve(process.cwd(), 'docs/screenshots/demo-rebuild-01/workflows');
mkdirSync(SHOT_DIR, { recursive: true });

async function main() {
  const report = {
    baseUrl: BASE,
    capturedAt: new Date().toISOString(),
    existingE2ECoverage: [
      'tests/e2e/workspace.spec.ts (mobile quote, counter-offer, booking, trip assignment, 3-step load creation, isolation, reset)',
      'tests/e2e/matching.spec.ts (smart matching, return loads, Gantt planning)',
      'tests/e2e/routing.spec.ts (truck-aware routing, alternatives, tolls, CPIE transfer, ambiguity)',
      'tests/e2e/documents.spec.ts (archive, quarantine, OCR review, CMR/e-CMR, 390px ePOD, reconciliation)',
      'tests/e2e/cpie-presets.spec.ts (P1-P8 presets, live recalculation, missing toll, loss-making)',
      'tests/e2e/pilot-readiness.spec.ts (pilot decision flow, 390px ePOD)',
    ],
    steps: [],
    consoleErrors: [],
    pageErrors: [],
  };

  const browser = await chromium.launch({
    headless: true,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });

  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.on('console', msg => {
      if (msg.type() === 'error') {
        const txt = msg.text();
        if (!txt.includes('favicon')) report.consoleErrors.push(txt);
      }
    });
    page.on('pageerror', err => report.pageErrors.push(err.message));

    let pmtiles206 = 0;
    page.on('response', r => {
      if (r.url().includes('.pmtiles') && r.status() === 206) pmtiles206 += 1;
    });

    const record = async (name, fn) => {
      const start = Date.now();
      try {
        const details = await fn();
        report.steps.push({ name, ok: true, durationMs: Date.now() - start, ...(details || {}) });
        console.log('PASS:', name);
      } catch (err) {
        report.steps.push({ name, ok: false, durationMs: Date.now() - start, error: err instanceof Error ? err.message : String(err) });
        console.error('FAIL:', name, err instanceof Error ? err.message : err);
      }
    };

    // 1. Homepage video + single deduplicated route request + hero map
    await record('home-video-and-dedup-route-map', async () => {
      let routePosts = 0;
      const listener = r => {
        if (r.url().includes('/api/map-routing/demo') && r.request().method() === 'POST') routePosts += 1;
      };
      page.on('response', listener);
      await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForSelector('canvas', { timeout: 20000 });
      await page.waitForTimeout(3000);
      page.off('response', listener);
      const videoInfo = await page.evaluate(() => {
        const v = document.querySelector('video.fi-hero-video');
        return v ? { hasSrc: v.querySelectorAll('source').length, muted: v.muted, loop: v.loop, poster: v.getAttribute('poster') } : null;
      });
      assert.ok(videoInfo && videoInfo.hasSrc >= 2 && videoInfo.muted, 'Hero video missing or invalid');
      assert.ok(pmtiles206 >= 1, 'Expected real PMTiles 206 responses on homepage');
      assert.ok(routePosts <= 1, `Expected deduplicated route POST <= 1, got ${routePosts}`);
      await page.screenshot({ path: resolve(SHOT_DIR, '01-home-with-video.png') });
      return { videoInfo, pmtiles206, routePosts };
    });

    // 2. Fleet mutation & reload persistence (Add real vehicle -> verify -> reload -> verify still there)
    await record('fleet-create-vehicle-persists', async () => {
      await page.goto(`${BASE}/app/fleet`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(1800);
      const addBtn = page.getByRole('button', { name: /Yeni araç|Araç ekle|Add vehicle|Neues Fahrzeug/i }).first();
      await addBtn.click();
      await page.waitForTimeout(350);
      const dialog = page.getByRole('dialog');
      await dialog.locator('input[name="plate"]').fill('34 QA 2026');
      await dialog.locator('input[name="plateCountry"]').fill('TR');
      await dialog.locator('input[name="make"]').fill('Volvo');
      await dialog.locator('input[name="model"]').fill('FH 500');
      const submitBtn = dialog.locator('button[type="submit"]').first();
      await submitBtn.click();
      await page.waitForTimeout(1000);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(1800);
      const text = await page.locator('body').innerText();
      assert.ok(text.includes('34 QA 2026'), 'Created vehicle did not persist across reload');
      return { persistedVehicle: '34 QA 2026' };
    });

    // 3. CPIE live scenario switching changes actual computed numbers (Tam maliyet -> Eksik geçiş -> Zararlı navlun)
    await record('cpie-live-scenario-mutations', async () => {
      await page.goto(`${BASE}/app/cpie`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(1800);
      const before = await page.locator('main, .private-content, body').first().innerText();
      await page.getByRole('button', { name: /Eksik geçiş gideri|Missing toll/i }).click();
      await page.waitForTimeout(400);
      const missingText = await page.locator('main, .private-content, body').first().innerText();
      assert.notEqual(missingText, before, 'CPIE missing-toll scenario did not change UI');
      await page.getByRole('button', { name: /Zararlı navlun|Loss-making/i }).click();
      await page.waitForTimeout(400);
      const lossText = await page.locator('main, .private-content, body').first().innerText();
      assert.ok(lossText.includes('-') || /zarar|loss/i.test(lossText), 'CPIE loss-making scenario did not show negative profit/loss');
      await page.screenshot({ path: resolve(SHOT_DIR, 'carrier-cpie-loss.png') });
      return { changedOnMissing: true, showedLoss: true };
    });

    // 4. Finance tab switching + reconciliation view
    await record('finance-tabs-and-reconciliation', async () => {
      await page.goto(`${BASE}/app/finance`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(1800);
      const tabRev = page.getByRole('button', { name: /^Gelirler$|^Income$|^Einnahmen$/i }).first();
      await tabRev.click();
      await page.waitForTimeout(500);
      const revText = await page.locator('main, .private-content, body').first().innerText();
      const tabScenario = page.getByRole('button', { name: /Senaryo analizi|Scenario/i }).first();
      await tabScenario.click();
      await page.waitForTimeout(500);
      const scenarioText = await page.locator('main, .private-content, body').first().innerText();
      assert.notEqual(scenarioText, revText, 'Finance tab switch did not update content');
      return { tabsSwitched: true };
    });

    // 5. Documents Hub WAI-ARIA tablist keyboard navigation (CMR / Disputes / Archive)
    await record('documents-keyboard-tablist-navigation', async () => {
      await page.goto(`${BASE}/app/documents`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(1800);
      const firstTab = page.getByRole('tab').first();
      await firstTab.focus();
      const initialLabel = await firstTab.innerText();
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(300);
      const selectedTab = page.locator('[role="tab"][aria-selected="true"]').first();
      const nextLabel = await selectedTab.innerText();
      assert.notEqual(nextLabel, initialLabel, 'ArrowRight did not move active tab');
      return { initialLabel, nextLabel };
    });

    // 6. Routing workspace R1 interactive calculation + real PMTiles basemap + transfer button
    await record('routes-interactive-calc-and-map', async () => {
      const before206 = pmtiles206;
      await page.goto(`${BASE}/app/routes`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(1500);
      const summary = page.locator('details summary').filter({ hasText: /Hazır rota senaryoları|Quick routing demo presets/i }).first();
      await summary.click();
      await page.waitForTimeout(250);
      await page.locator('button:has-text("R1")').first().click();
      await page.waitForTimeout(350);
      await page.locator('form button[type="submit"]').first().click();
      await page.waitForSelector('.route-map-panel canvas', { timeout: 15000 });
      await page.waitForTimeout(2500);
      const info = await page.evaluate(() => ({
        canvasCount: document.querySelectorAll('.route-map-panel canvas').length,
        hasAlt: Boolean(document.querySelector('.route-alternatives-list')),
      }));
      assert.ok(info.canvasCount >= 1 && info.hasAlt, 'Route map canvas or alternatives missing');
      assert.ok(pmtiles206 - before206 >= 1, 'Expected real PMTiles 206 tiles inside /app/routes');
      await page.screenshot({ path: resolve(SHOT_DIR, 'carrier-routes-calculated.png') });
      return { ...info, pmtiles206Delta: pmtiles206 - before206 };
    });

    // 7. Marketplace + Shipper role isolation + verify carrier-only routes blocked
    await record('shipper-role-switch-and-isolation', async () => {
      await page.goto(`${BASE}/app/marketplace`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(1500);
      const carrierMarket = await page.locator('body').innerText();
      assert.ok(carrierMarket.length > 200, 'Carrier marketplace empty');
      const roleSelect = page.locator('select').filter({ has: page.locator('option[value="shipper"]') }).first();
      await roleSelect.selectOption('shipper');
      await page.waitForTimeout(1200);
      await page.goto(`${BASE}/app/finance`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(1000);
      const shipperFinanceAttempt = await page.locator('body').innerText();
      assert.ok(!shipperFinanceAttempt.includes('Gider dökümü'), 'Shipper saw carrier-only finance view');
      assert.equal(await roleSelect.inputValue(), 'shipper', 'Role did not stay shipper');
      return { isolated: true };
    });

    // 8. Demo reset clears persisted mutation (34 QA 2026 MUST be gone!)
    await record('demo-reset-clears-persisted-vehicle', async () => {
      const resetBtn = page.getByRole('button', { name: /Demoyu sıfırla|Reset demo|Demo zurücksetzen/i });
      await resetBtn.click();
      await page.waitForTimeout(350);
      const dialog = page.locator('.confirm-dialog');
      await dialog.getByRole('button', { name: /Demoyu sıfırla|Reset demo|Demo zurücksetzen/i }).click();
      await page.waitForTimeout(1200);
      // Switch back to carrier and verify 34 QA 2026 is completely gone
      const roleSelect = page.locator('select').filter({ has: page.locator('option[value="carrier"]') }).first();
      await roleSelect.selectOption('carrier');
      await page.waitForTimeout(1000);
      await page.goto(`${BASE}/app/fleet`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(1500);
      const fleetAfterReset = await page.locator('body').innerText();
      assert.ok(!fleetAfterReset.includes('34 QA 2026'), 'Persisted vehicle survived demo reset');
      return { clearedVehicle: true };
    });

    await ctx.close();
  } finally {
    await browser.close();
  }

  writeFileSync(resolve(SHOT_DIR, 'workflows-report.json'), JSON.stringify(report, null, 2));
  const failed = report.steps.filter(s => !s.ok);
  console.log(`\nWorkflows summary: ${report.steps.length - failed.length}/${report.steps.length} passed.`);
  if (failed.length > 0) process.exit(1);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
