import { mkdir } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';

const screenshots = process.env.SPRINT09_SCREENSHOTS === 'true' || process.env.SPRINT09_5_SCREENSHOTS === 'true';
test.use({ actionTimeout: 12_000 });

async function capture(page: Page, name: string) {
  if (!screenshots) return;
  const folder = 'docs/screenshots/sprint-09.5';
  await mkdir(folder, { recursive: true });
  await page.screenshot({ path: `${folder}/${name}.png`, animations: 'disabled', fullPage: true });
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('freightos-account-language')) localStorage.setItem('freightos-account-language', 'en');
  });
  await page.setViewportSize({ width: 1440, height: 900 });
});

test.describe('TR-ONLY-01 · Offline & Security Contract (Always Run)', () => {
  test('never advertises synthetic fixture routing, enforces TR-only cookie quota, and fails closed when Valhalla is unavailable', async ({ page }) => {
    await page.goto('/app/routes');
    await expect(page.locator('.workspace')).toHaveAttribute('data-ready', 'true');
    await expect(page.locator('.routing-workspace')).toBeVisible();

    await expect(page.locator('.routing-workspace')).not.toContainText(/Demo \/ Fixture Synthetic Mode/i);
    await expect(page.locator('.routing-workspace')).toContainText(/Demo · Real Map & Routing/i);

    // Fresh cookie-less request must receive an isolated HttpOnly + SameSite=Lax session cookie
    const provRes = await page.request.get('/api/routing/demo', { headers: { Cookie: '' } });
    expect(provRes.status()).toBe(200);
    const setCookie = provRes.headers()['set-cookie'] ?? '';
    expect(setCookie).toMatch(/freightos_demo_route_sid=[0-9a-f-]{36}/i);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Lax/i);

    const provJson = await provRes.json() as {
      primaryProvider: string;
      allowFixtureInEnv: boolean;
      providers: unknown[];
      tenantQuota: { dailyBudget: number; globalDailyBudget?: number };
    };
    expect(provJson.allowFixtureInEnv).toBe(false);
    expect(provJson.primaryProvider).toBe('CUSTOM');
    expect(provJson.tenantQuota.dailyBudget).toBe(250);
    expect(provJson.tenantQuota.globalDailyBudget).toBe(5000);

    if (!Array.isArray(provJson.providers) || provJson.providers.length === 0) {
      await expect(page.locator('.route-provider-unconfigured')).toBeVisible();
      await expect(page.locator('.route-alt-card')).toHaveCount(0);
      await expect(page.locator('.routing-workspace')).toContainText(/No fake distances are generated|UNAVAILABLE/i);
    }

    const axeOffline = await new AxeBuilder({ page })
      .include('.routing-workspace')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice'])
      .analyze();
    expect(axeOffline.violations).toEqual([]);

    await page.getByRole('combobox', { name: 'Language' }).selectOption('tr');
    await expect(page.getByRole('button', { name: 'Kamyon rotası hesapla', exact: true })).toBeVisible();
    await page.getByRole('combobox', { name: 'Dil' }).selectOption('de');
    await expect(page.getByRole('button', { name: 'Lkw-Route berechnen', exact: true })).toBeVisible();
    await page.getByRole('combobox', { name: 'Sprache' }).selectOption('en');

    await page.setViewportSize({ width: 390, height: 844 });
    const scrollDiff = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(scrollDiff).toBeLessThanOrEqual(1);
  });
});

test.describe('TR-ONLY-01 · Live Nationwide Türkiye Valhalla Acceptance (Self-Hosted Runner)', () => {
  test('verifies TR-only restriction, nationwide truck routing, toll reconciliation, provenance, and CPIE transfer', async ({ page }) => {
    const provRes = await page.request.get('/api/routing/demo');
    const provJson = await provRes.json() as { providers?: unknown[]; supportedCountries?: string[] };
    test.skip(!Array.isArray(provJson.providers) || provJson.providers.length === 0, 'Self-hosted Türkiye Valhalla + PMTiles unavailable in CI runner');

    expect(provJson.supportedCountries).toEqual(['TR']);
    await page.goto('/app/routes');
    await expect(page.locator('.workspace')).toHaveAttribute('data-ready', 'true');

    // 1. Non-TR countries (BG, DE, FR) must fail closed with HTTP 422 OUTSIDE_COVERAGE
    for (const [city, country] of [['Sofia', 'BG'], ['München', 'DE'], ['Lyon', 'FR']] as const) {
      const oocRes = await page.request.post('/api/routing/demo', {
        headers: { Origin: new URL(page.url()).origin },
        data: {
          action: 'calculate',
          nowIso: '1999-01-01T00:00:00Z',
          payload: {
            pickupLocation: { kind: 'PICKUP_POINT', city: 'İstanbul', country: 'TR' },
            deliveryLocation: { kind: 'DELIVERY_POINT', city, country },
            waypoints: [],
            departureAt: '2026-12-30T10:00:00Z',
            payloadKg: 18000,
            currency: 'EUR',
            objectives: ['FASTEST'],
            avoidTolls: false,
            avoidFerry: false,
            avoidCountries: [],
            existingVignettes: [],
            allowFallbackProvider: false,
            exchange: [],
            variableOnly: false,
            persistSnapshot: false,
          },
        },
      });
      expect(oocRes.status()).toBe(422);
    }

    // 2. Default corridor: İstanbul -> Bursa (TR) with verified provenance on every alt & leg
    const [routeRes] = await Promise.all([
      page.waitForResponse(r => r.url().includes('/api/routing/demo') && r.request().method() === 'POST'),
      page.getByRole('button', { name: 'Calculate truck route', exact: true }).click(),
    ]);
    expect(routeRes.status()).toBe(200);
    const routeJson = await routeRes.json() as {
      providerUsed: string;
      dataSourceKind: string;
      alternatives: Array<{
        label: string;
        totalDistanceKm: number;
        tollSummary: {
          coverageStatus: string;
          verifiedFreeRoadKm: number;
          unknownTollKm: number;
          countryTotals: Array<{ distanceKm: number; tollRoadKm: number; freeRoadKm: number; unknownTollKm: number }>;
        };
        legs: Array<{ distanceKm: number; geometry: unknown[]; provenanceEvidence?: { verified: boolean; trustAnchorVerified: boolean } }>;
      }>;
    };
    expect(routeJson.providerUsed).toBe('CUSTOM');
    expect(routeJson.dataSourceKind).toBe('LIVE_PROVIDER');
    expect(routeJson.alternatives.length).toBeGreaterThanOrEqual(1);
    for (const alt of routeJson.alternatives) {
      expect(alt.label).not.toContain('(CHEAPEST,');
      for (const leg of alt.legs) {
        expect(leg.provenanceEvidence?.verified).toBe(true);
        expect(leg.provenanceEvidence?.trustAnchorVerified).toBe(true);
        if (leg.distanceKm > 0) expect(leg.geometry.length).toBeGreaterThanOrEqual(2);
      }
      // Domestic toll reconciliation: no double-counting!
      const ct = alt.tollSummary.countryTotals[0];
      expect(Math.abs((ct.tollRoadKm + ct.freeRoadKm + ct.unknownTollKm) - ct.distanceKm)).toBeLessThanOrEqual(0.05);
    }

    await expect(page.getByTestId('routing-workspace-map')).toBeVisible();
    await expect(page.locator('.route-map-panel')).toContainText(/Real Road Network/i);
    await expect(page.locator('.route-synthetic-banner')).toHaveCount(0);
    await expect(page.locator('.route-alt-card').first()).toBeVisible();
    await capture(page, '01-route-map-layers-alternatives');

    const altText = await page.locator('.route-alt-card').first().innerText();
    expect(altText).not.toMatch(/\d+\.\d{4,}\s*(?:min|dk|Min)/);

    const axeDesktop = await new AxeBuilder({ page })
      .include('.routing-workspace')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice'])
      .analyze();
    expect(axeDesktop.violations).toEqual([]);

    // 3. Long nationwide Turkish corridor: Gaziantep -> Van
    await page.locator('input[name="pickupCity"]').fill('Gaziantep');
    await page.locator('input[name="pickupCountry"]').fill('TR');
    await page.locator('input[name="pickupAddress"]').fill('');
    await page.locator('input[name="deliveryCity"]').fill('Van');
    await page.locator('input[name="deliveryCountry"]').fill('TR');
    await page.locator('input[name="deliveryAddress"]').fill('');
    const [eastRes] = await Promise.all([
      page.waitForResponse(r => r.url().includes('/api/routing/demo') && r.request().method() === 'POST'),
      page.getByRole('button', { name: 'Calculate truck route', exact: true }).click(),
    ]);
    expect(eastRes.status()).toBe(200);
    const eastJson = await eastRes.json() as {
      dataSourceKind: string;
      alternatives: Array<{ totalDistanceKm: number }>;
    };
    expect(eastJson.dataSourceKind).toBe('LIVE_PROVIDER');
    expect(eastJson.alternatives[0].totalDistanceKm).toBeGreaterThan(400);

    // 4. Transfer to CPIE preserves real calculated distance
    await page.locator('.route-alt-card').first().getByRole('button', { name: 'Transfer to CPIE', exact: true }).click();
    await expect(page.locator('input[name="loadedKm"]')).toBeVisible();
    const loadedVal = await page.locator('input[name="loadedKm"]').inputValue();
    expect(Number(loadedVal)).toBeGreaterThan(400);
  });
});
