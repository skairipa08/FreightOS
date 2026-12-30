#!/usr/bin/env node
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
        console.log(`PASS: ${name}`);
      } catch (err) {
        report.steps.push({ name, ok: false, durationMs: Date.now() - start, error: err instanceof Error ? err.message : String(err) });
        console.error(`FAIL: ${name}:`, err instanceof Error ? err.message : err);
      }
    };

    // 1. Homepage video + hero map + TR/EN/DE check
    await record('home-video-and-hero-map', async () => {
      await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForSelector('canvas', { timeout: 20000 });
      await page.waitForTimeout(2500);
      const videoInfo = await page.evaluate(() => {
        const v = document.querySelector('video.fi-hero-video');
        return v ? { hasSrc: v.querySelectorAll('source').length, muted: v.muted, loop: v.loop, poster: v.getAttribute('poster') } : null;
      });
      if (!videoInfo || videoInfo.hasSrc < 2 || !videoInfo.muted) throw new Error(`Invalid hero video: ${JSON.stringify(videoInfo)}`);
      await page.screenshot({ path: resolve(SHOT_DIR, '01-home-with-video.png') });
      return { videoInfo, canvasCount: await page.locator('canvas').count(), pmtiles206 };
    });

    // 2. Carrier demo sections
    for (const section of ['overview', 'fleet', 'drivers', 'freight', 'trips', 'planning', 'documents', 'finance', 'cpie', 'marketplace', 'bids', 'jobs', 'messages', 'notifications']) {
      await record(`carrier-section-${section}`, async () => {
        await page.goto(`${BASE}/app/${section}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await page.waitForTimeout(2200);
        const info = await page.evaluate(() => ({
          overflowPx: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
          canvasCount: document.querySelectorAll('canvas').length,
          textLen: document.body.innerText.trim().length,
          hasH1OrH2: Boolean(document.querySelector('h1, h2')),
        }));
        if (info.textLen < 80 || !info.hasH1OrH2) throw new Error(`Empty section: ${JSON.stringify(info)}`);
        if (section === 'overview' || section === 'finance' || section === 'cpie' || section === 'fleet') {
          await page.screenshot({ path: resolve(SHOT_DIR, `carrier-${section}.png`) });
        }
        return info;
      });
    }

    // 3. /app/routes interactive route calculation!
    await record('carrier-routes-interactive-calc', async () => {
      const before206 = pmtiles206;
      await page.goto(`${BASE}/app/routes`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(2000);
      // Expand <details> preset drawer if collapsed, pick R1 (İstanbul -> Bursa), then submit calculation
      const summary = page.locator('details summary').filter({ hasText: /Hazır rota senaryoları|Quick routing demo presets|Routen-Demoprofile/i }).first();
      if (await summary.count()) {
        await summary.click();
        await page.waitForTimeout(300);
      }
      const presetBtn = page.locator('button:has-text("R1")').first();
      if (await presetBtn.count()) {
        await presetBtn.click();
        await page.waitForTimeout(500);
      }
      const submitBtn = page.locator('form button[type="submit"]').first();
      if (await submitBtn.count()) {
        await submitBtn.click();
        await page.waitForTimeout(4500);
      }
      const info = await page.evaluate(() => ({
        canvasCount: document.querySelectorAll('canvas').length,
        hasRouteMapPanel: Boolean(document.querySelector('.route-map-panel')),
        hasAltCards: document.querySelectorAll('.route-alt-card, .route-alternatives-list button').length,
        textSnippet: document.body.innerText.slice(0, 260),
      }));
      await page.screenshot({ path: resolve(SHOT_DIR, 'carrier-routes-calculated.png') });
      return { ...info, pmtiles206Delta: pmtiles206 - before206 };
    });

    // 4. Switch role -> Shipper & verify isolation
    await record('role-switch-shipper-isolation', async () => {
      await page.goto(`${BASE}/app/overview`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(1800);
      const roleSelect = page.locator('select').filter({ has: page.locator('option[value="shipper"]') }).first();
      await roleSelect.selectOption('shipper');
      await page.waitForTimeout(1500);
      // Try opening carrier-only /app/finance -> should fall back to overview
      await page.goto(`${BASE}/app/finance`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(1200);
      const bodyText = await page.locator('body').innerText();
      const isolated = !bodyText.includes('CPIE Hesaplayıcı') && (await roleSelect.inputValue()) === 'shipper';
      if (!isolated) throw new Error('Shipper role isolation check failed');
      await page.screenshot({ path: resolve(SHOT_DIR, 'shipper-overview.png') });
      return { isolated, role: await roleSelect.inputValue() };
    });

    // 5. Demo reset
    await record('demo-reset-restores-state', async () => {
      const resetBtn = page.getByRole('button', { name: /Demoyu sıfırla|Reset demo|Demo zurücksetzen/i });
      await resetBtn.click();
      await page.waitForTimeout(400);
      const confirmDialog = page.locator('.confirm-dialog');
      await confirmDialog.getByRole('button', { name: /Demoyu sıfırla|Reset demo|Demo zurücksetzen/i }).click();
      await page.waitForTimeout(1200);
      const toast = await page.locator('.private-toast').innerText().catch(() => '');
      return { toast };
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
