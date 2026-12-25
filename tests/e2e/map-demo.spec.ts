import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const SHOT_DIR = resolve('docs/screenshots/map-01');

test.describe('MAP-01 Real-World 3D Mapping & Düzce–Sakarya Demo', () => {
  test('renders real OSM PMTiles, Valhalla Düzce–Sakarya route, 2D/3D transitions, and truck playback', async ({ page }) => {
    mkdirSync(SHOT_DIR, { recursive: true });

    // 1. Verify health endpoints directly (PMTiles + loopback Valhalla)
    const tileHealthRes = await page.request.get('/api/map-tiles/health');
    expect(tileHealthRes.status()).toBe(200);
    const tileHealth = await tileHealthRes.json();
    expect(tileHealth.pmtilesReady).toBe(true);
    expect(tileHealth.region).toBe('duzce-sakarya');
    expect(tileHealth.osmMd5Verified).toBe(true);

    // 2. Verify HTTP Range Request (206 Partial Content) on PMTiles archive
    const rangeRes = await page.request.get(tileHealth.tilesUrl, {
      headers: { Range: 'bytes=0-127' },
    });
    expect(rangeRes.status()).toBe(206);
    expect(rangeRes.headers()['accept-ranges']).toBe('bytes');
    expect(rangeRes.headers()['content-range']).toMatch(/^bytes 0-127\/\d+$/);

    // 3. Verify path traversal rejection
    const badRes = await page.request.get('/api/map-tiles/..%2F..%2Fetc%2Fpasswd');
    expect(badRes.status()).toBe(400);

    // 4. Verify live Valhalla Düzce -> Sakarya route API
    const routeRes = await page.request.post('/api/map-routing/demo', {
      data: { originKey: 'duzce', destinationKey: 'sakarya', vehicleClass: 'ARTIC_40T', avoidTolls: false },
    });
    expect(routeRes.status()).toBe(200);
    const routeJson = await routeRes.json();
    expect(routeJson.isSimulatedPlayback).toBe(true);
    expect(routeJson.alternatives.length).toBeGreaterThanOrEqual(1);
    expect(routeJson.alternatives[0].distanceKm).toBeGreaterThan(50);
    expect(routeJson.alternatives[0].geometry.length).toBeGreaterThan(100);

    // 5. Open /map-demo in browser
    await page.setViewportSize({ width: 1440, height: 920 });
    const consoleErrors: string[] = [];
    page.on('console', msg => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.goto('/map-demo', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('map-demo-main')).toBeVisible();
    await expect(page.getByTestId('map-demo-main-sim-badge')).toBeVisible();
    await expect(page.getByTestId('map-demo-main-playback')).toBeVisible();

    // Wait for MapLibre canvas + vector tiles to paint
    await page.waitForSelector('canvas.maplibregl-canvas');
    await page.waitForTimeout(3500);

    // Screenshot 1: Düzce–Sakarya Corridor 3D overview with real Valhalla alternatives
    await page.screenshot({ path: resolve(SHOT_DIR, '01-duzce-sakarya-corridor.png'), fullPage: false });

    // Switch to 2D mode
    await page.getByTestId('map-demo-main-mode-2d').click();
    await page.waitForTimeout(1200);
    await page.screenshot({ path: resolve(SHOT_DIR, '02-duzce-sakarya-2d.png'), fullPage: false });

    // Switch to Düzce 3D street-level preset (buildings + road labels)
    await page.getByRole('button', { name: 'Düzce 3D' }).click();
    await page.waitForTimeout(2800);
    await page.screenshot({ path: resolve(SHOT_DIR, '03-duzce-3d-streets-buildings.png'), fullPage: false });

    // Scrub truck playback to 35% and play forward
    await page.getByRole('button', { name: 'Koridor' }).click();
    await page.waitForTimeout(1400);
    const scrubber = page.getByTestId('map-demo-main-scrubber');
    await scrubber.fill('350');
    await scrubber.dispatchEvent('input');
    await page.waitForTimeout(500);
    await expect(page.getByTestId('map-demo-main-progress-text')).not.toHaveText('0.0%');
    await page.getByTestId('map-demo-main-play-toggle').click();
    await page.waitForTimeout(1600);
    await page.screenshot({ path: resolve(SHOT_DIR, '04-moving-truck-playback.png'), fullPage: false });

    // Capture street-level 3D articulated semi-truck close-up inside Düzce next to real 3D buildings
    await page.getByTestId('map-demo-main-play-toggle').click(); // pause briefly
    await scrubber.fill('12');
    await scrubber.dispatchEvent('input');
    await page.getByTestId('map-demo-main-focus-truck').click();
    await page.waitForTimeout(2600);
    await page.screenshot({ path: resolve(SHOT_DIR, '06-truck-3d-closeup.png'), fullPage: false });

    // Check attribution & provenance text
    await expect(page.getByTestId('map-demo-main')).toContainText('OpenStreetMap');

    // Mobile responsive check (390px)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(1200);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(4);
    await page.screenshot({ path: resolve(SHOT_DIR, '05-mobile-map-demo.png'), fullPage: false });

    expect(consoleErrors.filter(e => !e.includes('favicon'))).toEqual([]);
  });
});
