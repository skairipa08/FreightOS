import { expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const SHOT_DIR = resolve('docs/screenshots/map-01');

/**
 * MAP-01-FIX-02: Isolated E2E test suite.
 * - Security, Map UI unavailable states, and Dashboard/Fleet authorized integration tests
 *   ALWAYS execute (no mid-test test.skip masking downstream assertions).
 * - Live PMTiles + Valhalla integration tests are isolated in their own describe block
 *   for local / self-hosted runners with verified OSM archives and loopback Valhalla.
 */

test.describe('MAP-01 · Security & Proxy Guards (Always Run)', () => {
  test('enforces health contract, path traversal blocks, CSRF, spoofed X-Forwarded-Host, and body cap', async ({ request }) => {
    const tileHealthRes = await request.get('/api/map-tiles/health');
    expect(tileHealthRes.status()).toBe(200);
    const tileHealth = await tileHealthRes.json();
    expect(typeof tileHealth.pmtilesReady).toBe('boolean');

    // Reject path traversal (400) & non-active archive probing (404)
    const badPathRes = await request.get('/api/map-tiles/..%2F..%2Fetc%2Fpasswd');
    expect(badPathRes.status()).toBe(400);
    const dotDotRes = await request.get('/api/map-tiles/foo..bar.pmtiles');
    expect(dotDotRes.status()).toBe(400);
    const nonActiveRes = await request.get('/api/map-tiles/other-secret.pmtiles');
    expect(nonActiveRes.status()).toBe(404);

    // Reject cross-origin CSRF POST to demo routing proxy (403)
    const csrfRes = await request.post('/api/map-routing/demo', {
      headers: { Origin: 'https://evil.example.com' },
      data: { originKey: 'duzce', destinationKey: 'sakarya' },
    });
    expect(csrfRes.status()).toBe(403);

    // Reject spoofed X-Forwarded-Host attempting to bypass Origin check (403 when MAP_TRUST_PROXY != true)
    const spoofHostRes = await request.post('/api/map-routing/demo', {
      headers: {
        Origin: 'https://evil.example.com',
        'X-Forwarded-Host': 'evil.example.com',
      },
      data: { originKey: 'duzce', destinationKey: 'sakarya' },
    });
    expect(spoofHostRes.status()).toBe(403);

    // Reject oversized request body (413)
    const hugeRes = await request.post('/api/map-routing/demo', {
      data: { originKey: 'duzce', destinationKey: 'sakarya', padding: 'x'.repeat(20_000) },
    });
    expect(hugeRes.status()).toBe(413);
  });
});

test.describe('MAP-01 · Map UI & Honest Unavailable States (Always Run)', () => {
  test('renders /map-demo cleanly with explicit simulation labeling and no straight-line fallback', async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on('console', msg => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    const healthRes = await page.request.get('/api/map-tiles/health');
    const tileHealth = await healthRes.json();
    const probeRes = await page.request.get('/api/map-routing/demo?probe=1');
    expect(probeRes.status()).toBe(200);
    const probe = await probeRes.json();
    expect(typeof probe.valhallaReady).toBe('boolean');
    expect(typeof probe.engineReady).toBe('boolean');
    expect(typeof probe.coverageReady).toBe('boolean');

    await page.setViewportSize({ width: 1440, height: 920 });
    await page.goto('/map-demo', { waitUntil: 'networkidle' });

    // Explicit isolation / non-live-GPS warning must always be visible
    await expect(page.getByText(/Canlı GPS \/ Şirket Verisi Değildir/i)).toBeVisible();

    if (!tileHealth.pmtilesReady) {
      // On CI runners without local PMTiles archive, probe must report engineReady=false
      // and the UI must show explicit UNAVAILABLE state without firing a failing 503 POST.
      expect(probe.engineReady).toBe(false);
      expect(probe.coverageReady).toBe(false);
      await expect(page.locator('.fos-map-empty-overlay')).toBeVisible();
      await expect(page.getByTestId('recalculate-route-btn')).toBeDisabled();
      await expect(page.getByTestId('recalculate-route-btn')).toContainText('UNAVAILABLE');
    } else {
      await page.waitForSelector('canvas.maplibregl-canvas');
      await expect(page.getByTestId('map-demo-main')).toHaveAttribute('data-map-init-count', '1');
    }

    expect(consoleErrors.filter(e => !e.includes('favicon'))).toEqual([]);
  });
});

test.describe('MAP-01 · Dashboard & Fleet Authorized Integration (Always Run)', () => {
  test('renders OperationsDataMap with honest non-live status badges and explicit route geometry status', async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on('console', msg => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.setViewportSize({ width: 1440, height: 920 });
    await page.goto('/app/overview', { waitUntil: 'networkidle' });

    const overviewMap = page.getByTestId('overview-operations-map-panel');
    await expect(overviewMap).toBeVisible();
    await expect(overviewMap.getByText(/Canlı GPS bağlı değildir \(UNAVAILABLE\)/i)).toBeVisible();
    // Never show live telemetry tone when live GPS is UNAVAILABLE
    await expect(overviewMap.locator('.fos-map-pill.is-live')).toHaveCount(0);
    // Route geometry availability must be explicitly reported
    const overviewRouteStatus = page.getByTestId('overview-operations-map-route-status');
    await expect(overviewRouteStatus).toBeVisible();
    await expect(overviewRouteStatus).toContainText(/Rota geometrisi: UNAVAILABLE|Kayıtlı rota geometrisi:/i);

    await page.goto('/app/fleet', { waitUntil: 'networkidle' });
    const fleetMap = page.getByTestId('fleet-positions-map-panel');
    await expect(fleetMap).toBeVisible();
    await expect(fleetMap.getByText(/Canlı GPS bağlı değildir \(UNAVAILABLE\)/i)).toBeVisible();
    await expect(fleetMap.locator('.fos-map-pill.is-live')).toHaveCount(0);
    await expect(page.getByTestId('fleet-positions-map-route-status')).toBeVisible();

    expect(consoleErrors.filter(e => !e.includes('favicon'))).toEqual([]);
  });
});

test.describe('MAP-01 · Self-Hosted PMTiles & Valhalla Integration (Local/Self-Hosted Runner)', () => {
  test('verifies cache-versioned Range responses, multi-stop Valhalla routes, zero MapLibre recreation, perf, and screenshots', async ({ page }) => {
    test.setTimeout(90_000);
    const healthRes = await page.request.get('/api/map-tiles/health');
    const tileHealth = await healthRes.json();
    test.skip(
      !tileHealth.pmtilesReady,
      'Requires self-hosted PMTiles archive + loopback Valhalla gateway (set up via infrastructure/map-tiles/README.md)',
    );

    mkdirSync(SHOT_DIR, { recursive: true });

    // Single-country Geofabrik extracts carry an upstream .md5 file; merged multi-country archives
    // (turkey-bulgaria) verify both SHA-256 and recorded composite MD5 honestly.
    expect(tileHealth.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(tileHealth.osmMd5).toMatch(/^[a-f0-9]{32}$/);
    if (tileHealth.region !== 'turkey-bulgaria') {
      expect(tileHealth.osmMd5Verified).toBe(true);
    }
    expect(tileHealth.security.activeAllowlistOnly).toBe(true);
    expect(tileHealth.security.symlinkChecked).toBe(true);
    expect(tileHealth.security.rateLimitScope).toBe('PROCESS_LOCAL');
    expect(tileHealth.tilesUrl).toMatch(/\?v=[a-f0-9]{12}$/);

    // Immutable content-versioned single HTTP Range Request
    const rangeT0 = Date.now();
    const rangeRes = await page.request.get(tileHealth.tilesUrl, {
      headers: { Range: 'bytes=0-127' },
    });
    const rangeMs = Date.now() - rangeT0;
    expect(rangeRes.status()).toBe(206);
    expect(rangeRes.headers()['accept-ranges']).toBe('bytes');
    expect(rangeRes.headers()['content-range']).toMatch(/^bytes 0-127\/\d+$/);
    expect(rangeRes.headers()['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(rangeRes.headers()['x-content-type-options']).toBe('nosniff');
    expect(rangeRes.headers()['x-freightos-dataset-version']).toBe(tileHealth.datasetVersion);

    // Mutable alias MUST revalidate on every request (never immutable)
    const aliasRes = await page.request.head(tileHealth.activeAliasUrl);
    expect(aliasRes.status()).toBe(200);
    expect(aliasRes.headers()['cache-control']).toBe('public, no-cache, must-revalidate');

    // Mismatched ?v= MUST return 409 Conflict
    const mismatchUrl = tileHealth.tilesUrl.replace(/\?v=[a-f0-9]{12}$/, '?v=000000000000');
    const mismatchRes = await page.request.get(mismatchUrl, {
      headers: { Range: 'bytes=0-127' },
    });
    expect(mismatchRes.status()).toBe(409);

    // Stale If-Range MUST NOT return 206 partial bytes from a different version
    const staleIfRangeRes = await page.request.get(tileHealth.tilesUrl, {
      headers: { Range: 'bytes=0-127', 'If-Range': '"stale-etag-000"' },
    });
    expect([200, 412]).toContain(staleIfRangeRes.status());

    // Reject multi-range header (416)
    const multiRangeRes = await page.request.get(tileHealth.tilesUrl, {
      headers: { Range: 'bytes=0-10, 20-30' },
    });
    expect(multiRangeRes.status()).toBe(416);

    // --- Live Valhalla: Single-Leg, Exact Coords & Multi-Stop Waypoints ---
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

    // --- Interactive /map-demo UI, Zero Recreation & Perf ---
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
    expect(await mapCard.getAttribute('data-map-init-count')).toBe('1');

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

    // Toggle theme & 3D buildings — prove MapLibre instance is NOT recreated
    await page.getByRole('button', { name: /Koyu|Açık/ }).click();
    await page.waitForTimeout(400);
    await page.getByRole('button', { name: '3D Binalar' }).click();
    await page.waitForTimeout(300);
    await page.getByRole('button', { name: '3D Binalar' }).click();
    await page.getByRole('button', { name: /Koyu|Açık/ }).click();
    await page.waitForTimeout(400);
    expect(await mapCard.getAttribute('data-map-init-count')).toBe('1');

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

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(1000);
    const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(mobileOverflow).toBeLessThanOrEqual(4);
    await page.screenshot({ path: resolve(SHOT_DIR, '05-mobile-map-demo.png'), fullPage: false });

    // Capture refreshed dashboard & fleet screenshots with honest non-live status badges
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
      datasetVersion: tileHealth.datasetVersion,
      tileArchiveBytes: tileHealth.sizeBytes,
      rangeFirstProbeMs: rangeMs,
      rangeRequests206Count: tileTransferBytes.length,
      totalTileBytesTransferred: tileTransferBytes.reduce((a, b) => a + b, 0),
      desktopFps: perfBefore.fps,
      jsHeapMb: perfBefore.usedHeapMb,
      mapInitCountAfterToggles: '1',
      mobileOverflowPx: mobileOverflow,
      singleLegAlts: singleJson.alternatives.length,
      singleLegDistanceKm: singleJson.alternatives[0].distanceKm,
      multiStopDistanceKm: multiStopJson.alternatives[0].distanceKm,
      exactCoordDistanceKm: exactJson.alternatives[0].distanceKm,
    };
    writeFileSync(resolve(SHOT_DIR, 'perf-metrics.json'), JSON.stringify(metrics, null, 2) + '\n', 'utf-8');

    expect(consoleErrors.filter(e => !e.includes('favicon'))).toEqual([]);
  });

  test('tile failure hides route overlays and retry recovers real map rendering', async ({ page }) => {
    const healthRes = await page.request.get('/api/map-tiles/health');
    const tileHealth = await healthRes.json();
    test.skip(!tileHealth.pmtilesReady, 'Requires self-hosted PMTiles archive for real recovery check');

    let failTiles = true;
    await page.route('**/api/map-tiles/health', route => {
      if (failTiles) {
        return route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ status: 'unavailable', pmtilesReady: false }),
        });
      }
      return route.continue();
    });

    await page.goto('/map-demo', { waitUntil: 'domcontentloaded' });
    const errorOverlay = page.getByTestId('map-demo-main-error');
    await expect(errorOverlay).toBeVisible({ timeout: 10_000 });
    const canvasHost = page.locator('[data-route-overlays-hidden]');
    await expect(canvasHost).toHaveAttribute('data-route-overlays-hidden', 'true');
    await expect(canvasHost).toHaveCSS('visibility', 'hidden');

    // Recover tile health and trigger retry button -> must restore real basemap & hide alert
    failTiles = false;
    let recovered206 = 0;
    page.on('response', r => {
      if (r.url().includes('.pmtiles') && r.status() === 206) recovered206 += 1;
    });
    await errorOverlay.getByRole('button', { name: /Haritayı yeniden dene|Retry map|Erneut laden/i }).click();
    await expect(errorOverlay).toBeHidden({ timeout: 15_000 });
    await expect(canvasHost).toHaveAttribute('data-route-overlays-hidden', 'false');
    await expect(canvasHost).toHaveCSS('visibility', 'visible');
    await expect.poll(() => recovered206, { timeout: 15_000 }).toBeGreaterThan(0);
  });
});
