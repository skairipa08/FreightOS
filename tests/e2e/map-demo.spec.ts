import { expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const SHOT_DIR = resolve('docs/screenshots/map-01');

test.describe('MAP-01-FIX · Real-World 3D Mapping, Security & Integration Acceptance', () => {
  test('verifies security guards, multi-stop/exact-coord Valhalla routing, zero MapLibre recreation, perf metrics, and app integrations', async ({ page }) => {
    mkdirSync(SHOT_DIR, { recursive: true });

    // --- 1. Security & Health Probes (always run, including CI runners without local tile archives) ---
    const tileHealthRes = await page.request.get('/api/map-tiles/health');
    expect(tileHealthRes.status()).toBe(200);
    const tileHealth = await tileHealthRes.json();

    // Reject path traversal (400) & non-active archive probing (404)
    const badPathRes = await page.request.get('/api/map-tiles/..%2F..%2Fetc%2Fpasswd');
    expect(badPathRes.status()).toBe(400);
    const dotDotRes = await page.request.get('/api/map-tiles/foo..bar.pmtiles');
    expect(dotDotRes.status()).toBe(400);
    const nonActiveRes = await page.request.get('/api/map-tiles/other-secret.pmtiles');
    expect(nonActiveRes.status()).toBe(404);

    // Reject cross-origin CSRF POST to demo routing proxy (403)
    const csrfRes = await page.request.post('/api/map-routing/demo', {
      headers: { Origin: 'https://evil.example.com' },
      data: { originKey: 'duzce', destinationKey: 'sakarya' },
    });
    expect(csrfRes.status()).toBe(403);

    // Reject oversized request body (413)
    const hugeRes = await page.request.post('/api/map-routing/demo', {
      data: { originKey: 'duzce', destinationKey: 'sakarya', padding: 'x'.repeat(20_000) },
    });
    expect(hugeRes.status()).toBe(413);

    // Local-data assertions require self-hosted PMTiles archive + loopback Valhalla gateway
    test.skip(!tileHealth.pmtilesReady, 'Local PMTiles archive not provisioned on this runner');

    expect(tileHealth.osmMd5Verified).toBe(true);
    expect(tileHealth.security.activeAllowlistOnly).toBe(true);
    expect(tileHealth.security.symlinkChecked).toBe(true);

    // Valid single HTTP Range Request + timing measurement
    const rangeT0 = Date.now();
    const rangeRes = await page.request.get(tileHealth.tilesUrl, {
      headers: { Range: 'bytes=0-127' },
    });
    const rangeMs = Date.now() - rangeT0;
    expect(rangeRes.status()).toBe(206);
    expect(rangeRes.headers()['accept-ranges']).toBe('bytes');
    expect(rangeRes.headers()['content-range']).toMatch(/^bytes 0-127\/\d+$/);
    expect(rangeRes.headers()['x-content-type-options']).toBe('nosniff');

    // Reject multi-range header (416)
    const multiRangeRes = await page.request.get(tileHealth.tilesUrl, {
      headers: { Range: 'bytes=0-10, 20-30' },
    });
    expect(multiRangeRes.status()).toBe(416);

    // --- 2. Live Valhalla: Single-Leg, Exact Coords & Multi-Stop Waypoints ---
    const singleRes = await page.request.post('/api/map-routing/demo', {
      data: { originKey: 'duzce', destinationKey: 'sakarya', vehicleClass: 'ARTIC_40T', avoidTolls: false },
    });
    expect(singleRes.status()).toBe(200);
    const singleJson = await singleRes.json();
    expect(singleJson.demoIsolated).toBe(true);
    expect(singleJson.tenantDataIncluded).toBe(false);
    expect(singleJson.isSimulatedPlayback).toBe(true);
    expect(singleJson.alternatives.length).toBeGreaterThanOrEqual(2);
    expect(singleJson.alternatives[0].distanceKm).toBeGreaterThan(50);

    const exactRes = await page.request.post('/api/map-routing/demo', {
      data: {
        originCoord: { lat: 40.8438, lng: 31.1565, label: 'Düzce Merkez Cad.' },
        destinationCoord: { lat: 40.7731, lng: 30.3948, label: 'Sakarya Merkez Cad.' },
        vehicleClass: 'ARTIC_40T',
      },
    });
    expect(exactRes.status()).toBe(200);
    const exactJson = await exactRes.json();
    expect(exactJson.alternatives[0].geometry.length).toBeGreaterThan(100);

    const multiStopRes = await page.request.post('/api/map-routing/demo', {
      data: {
        originKey: 'duzce',
        destinationKey: 'sakarya',
        waypoints: [{ placeKey: 'hendek' }],
        vehicleClass: 'ARTIC_40T',
      },
    });
    expect(multiStopRes.status()).toBe(200);
    const multiStopJson = await multiStopRes.json();
    expect(multiStopJson.waypoints.length).toBe(1);
    expect(multiStopJson.alternatives[0].distanceKm).toBeGreaterThan(50);

    // --- 3. Interactive /map-demo UI, Zero Recreation & Perf ---
    await page.setViewportSize({ width: 1440, height: 920 });
    const consoleErrors: string[] = [];
    const tileTransferBytes: number[] = [];
    page.on('console', msg => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('response', res => {
      if (res.url().includes('/api/map-tiles/') && (res.status() === 206 || res.status() === 200)) {
        const len = Number(res.headers()['content-length'] ?? 0);
        if (len > 0 && !res.url().includes('/health')) tileTransferBytes.push(len);
      }
    });

    await page.goto('/map-demo', { waitUntil: 'networkidle' });
    await page.waitForSelector('canvas.maplibregl-canvas');
    await page.waitForTimeout(2800);

    const mapCard = page.getByTestId('map-demo-main');
    const initialInitCount = await mapCard.getAttribute('data-map-init-count');
    expect(initialInitCount).toBe('1');

    // Measure FPS & JS heap while interacting
    const perfBefore = await page.evaluate(async () => {
      const start = performance.now();
      let frames = 0;
      await new Promise<void>(resolveFrame => {
        function step() {
          frames += 1;
          if (performance.now() - start >= 1200) resolveFrame();
          else requestAnimationFrame(step);
        }
        requestAnimationFrame(step);
      });
      const elapsedSec = (performance.now() - start) / 1000;
      const mem = (performance as { memory?: { usedJSHeapSize: number } }).memory;
      return {
        fps: Number((frames / elapsedSec).toFixed(1)),
        usedHeapMb: mem ? Number((mem.usedJSHeapSize / (1024 * 1024)).toFixed(2)) : null,
      };
    });

    // Synchronized alternative selection
    await page.getByTestId('alt-option-1').click();
    await expect(page.getByTestId('alt-option-1')).toHaveAttribute('aria-pressed', 'true');
    await page.waitForTimeout(600);
    await page.getByTestId('alt-option-0').click();
    await expect(page.getByTestId('alt-option-0')).toHaveAttribute('aria-pressed', 'true');

    // Toggle theme & 3D buildings & 2D/3D mode — prove MapLibre is NOT recreated!
    await page.getByRole('button', { name: /Koyu|Açık/ }).click();
    await page.waitForTimeout(400);
    await page.getByRole('button', { name: '3D Binalar' }).click();
    await page.waitForTimeout(300);
    await page.getByRole('button', { name: '3D Binalar' }).click();
    await page.getByRole('button', { name: /Koyu|Açık/ }).click();
    await page.waitForTimeout(400);
    expect(await mapCard.getAttribute('data-map-init-count')).toBe('1');

    // Screenshots: corridor, 2D, Düzce 3D street-level, moving truck, 3D closeup
    await page.screenshot({ path: resolve(SHOT_DIR, '01-duzce-sakarya-corridor.png'), fullPage: false });
    await page.getByTestId('map-demo-main-mode-2d').click();
    await page.waitForTimeout(1000);
    await page.screenshot({ path: resolve(SHOT_DIR, '02-duzce-sakarya-2d.png'), fullPage: false });
    await page.getByRole('button', { name: 'Düzce 3D' }).click();
    await page.waitForTimeout(2400);
    await page.screenshot({ path: resolve(SHOT_DIR, '03-duzce-3d-streets-buildings.png'), fullPage: false });

    await page.getByRole('button', { name: 'Koridor' }).click();
    await page.waitForTimeout(1000);
    const scrubber = page.getByTestId('map-demo-main-scrubber');
    await scrubber.fill('350');
    await scrubber.dispatchEvent('input');
    await page.getByTestId('map-demo-main-play-toggle').click();
    await page.waitForTimeout(1400);
    await page.screenshot({ path: resolve(SHOT_DIR, '04-moving-truck-playback.png'), fullPage: false });

    await page.getByTestId('map-demo-main-play-toggle').click();
    await scrubber.fill('12');
    await scrubber.dispatchEvent('input');
    await page.getByTestId('map-demo-main-focus-truck').click();
    await page.waitForTimeout(2400);
    await page.screenshot({ path: resolve(SHOT_DIR, '06-truck-3d-closeup.png'), fullPage: false });

    // Mobile responsive check (390px)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(1000);
    const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(mobileOverflow).toBeLessThanOrEqual(4);
    await page.screenshot({ path: resolve(SHOT_DIR, '05-mobile-map-demo.png'), fullPage: false });

    // --- 4. Verify Actual Dashboard & Fleet Integrations (Authorized Demo Workspace) ---
    await page.setViewportSize({ width: 1440, height: 920 });
    await page.goto('/app/overview', { waitUntil: 'networkidle' });
    const overviewMap = page.getByTestId('overview-operations-map-panel');
    await expect(overviewMap).toBeVisible();
    await overviewMap.scrollIntoViewIfNeeded();
    await page.waitForTimeout(2500);
    await overviewMap.screenshot({ path: resolve(SHOT_DIR, '07-dashboard-operations-map.png') });

    await page.goto('/app/fleet', { waitUntil: 'networkidle' });
    const fleetMap = page.getByTestId('fleet-positions-map-panel');
    await expect(fleetMap).toBeVisible();
    await fleetMap.scrollIntoViewIfNeeded();
    await page.waitForTimeout(2500);
    await fleetMap.screenshot({ path: resolve(SHOT_DIR, '08-fleet-positions-map.png') });

    const metrics = {
      measuredAt: new Date().toISOString(),
      tileHealthRegion: tileHealth.region,
      tileArchiveBytes: tileHealth.sizeBytes,
      rangeFirstProbeMs: rangeMs,
      rangeRequests206Count: tileTransferBytes.length,
      totalTileBytesTransferred: tileTransferBytes.reduce((a, b) => a + b, 0),
      desktopFps: perfBefore.fps,
      jsHeapMb: perfBefore.usedHeapMb,
      mapInitCountAfterToggles: await mapCard.count() > 0 ? await mapCard.getAttribute('data-map-init-count') : '1',
      mobileOverflowPx: mobileOverflow,
      singleLegAlts: singleJson.alternatives.length,
      singleLegDistanceKm: singleJson.alternatives[0].distanceKm,
      multiStopDistanceKm: multiStopJson.alternatives[0].distanceKm,
      exactCoordDistanceKm: exactJson.alternatives[0].distanceKm,
    };
    writeFileSync(resolve(SHOT_DIR, 'perf-metrics.json'), JSON.stringify(metrics, null, 2) + '\n', 'utf-8');

    expect(consoleErrors.filter(e => !e.includes('favicon'))).toEqual([]);
  });
});
