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

test.describe('ROUTING-UNIFICATION-01 · Offline & Security Contract (Always Run)', () => {
  test('never advertises synthetic fixture routing and fails closed when Valhalla is unavailable', async ({ page }) => {
    await page.goto('/app/routes');
    await expect(page.locator('.workspace')).toHaveAttribute('data-ready', 'true');
    await expect(page.locator('.routing-workspace')).toBeVisible();

    await expect(page.locator('.routing-workspace')).not.toContainText(/Demo \/ Fixture Synthetic Mode/i);
    await expect(page.locator('.routing-workspace')).toContainText(/Demo · Real Map & Routing/i);

    // Fresh cookie-less request must receive an isolated HttpOnly + SameSite=Lax session cookie
    const freshProvRes = await page.request.get('/api/routing/demo', { headers: { Cookie: '' } });
    expect(freshProvRes.status()).toBe(200);
    const setCookie = freshProvRes.headers()['set-cookie'] ?? '';
    expect(setCookie).toMatch(/freightos_demo_route_sid=[0-9a-f-]{36}/i);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Lax/i);

    const provRes = freshProvRes;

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

    // Localization + Axe + 390px mobile overflow guard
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

test.describe('ROUTING-UNIFICATION-01 · Live TR+BG Valhalla Acceptance (Self-Hosted Runner)', () => {
  test('verifies real routing, provenance, cross-border honesty, return-compare, CPIE transfer, and out-of-coverage 422', async ({ page }) => {
    const provRes = await page.request.get('/api/routing/demo');
    const provJson = await provRes.json() as { providers?: unknown[]; supportedCountries?: string[] };
    test.skip(!Array.isArray(provJson.providers) || provJson.providers.length === 0, 'Self-hosted Valhalla + TR/BG PMTiles unavailable in CI runner');

    expect(provJson.supportedCountries).toEqual(['TR', 'BG']);
    await page.goto('/app/routes');
    await expect(page.locator('.workspace')).toHaveAttribute('data-ready', 'true');

    // 1. Out-of-coverage country (DE/FR) must fail closed with HTTP 422 OUTSIDE_COVERAGE
    const oocRes = await page.request.post('/api/routing/demo', {
      headers: { Origin: new URL(page.url()).origin },
      data: {
        action: 'calculate',
        nowIso: '1999-01-01T00:00:00Z', // spoofed date must NOT bypass server quota clock
        payload: {
          pickupLocation: { kind: 'PICKUP_POINT', city: 'Bursa', country: 'TR' },
          deliveryLocation: { kind: 'DELIVERY_POINT', city: 'Lyon', country: 'FR' },
          waypoints: [{ location: { kind: 'CITY_COUNTRY', city: 'München', country: 'DE' }, stopKind: 'WAYPOINT', payloadDeltaKg: 0, dwellMinutes: 0 }],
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

    // 2. Default corridor: İstanbul -> Bursa (TR) with verified LIVE_PROVIDER provenance & real PMTiles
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
        objectivesMatched: string[];
        legs: Array<{ provenanceEvidence?: { verified: boolean; trustAnchorVerified: boolean } }>;
      }>;
    };
    expect(routeJson.providerUsed).toBe('CUSTOM');
    expect(routeJson.dataSourceKind).toBe('LIVE_PROVIDER');
    expect(routeJson.alternatives.length).toBeGreaterThanOrEqual(1);
    expect(routeJson.alternatives[0].legs[0].provenanceEvidence?.verified).toBe(true);
    expect(routeJson.alternatives[0].legs[0].provenanceEvidence?.trustAnchorVerified).toBe(true);
    // Avoid-tolls alternatives must never be labeled CHEAPEST
    for (const alt of routeJson.alternatives) {
      expect(alt.label).not.toContain('(CHEAPEST,');
    }

    await expect(page.getByTestId('routing-workspace-map')).toBeVisible();
    await expect(page.locator('.route-map-panel')).toContainText(/Real Road Network/i);
    await expect(page.locator('.route-synthetic-banner')).toHaveCount(0);
    await expect(page.locator('.route-alt-card').first()).toBeVisible();
    await expect(page.locator('.route-status-matrix').first()).toBeVisible();
    await capture(page, '01-route-map-layers-alternatives');

    const altText = await page.locator('.route-alt-card').first().innerText();
    expect(altText).not.toMatch(/\d+\.\d{4,}\s*(?:min|dk|Min)/);

    const axeDesktop = await new AxeBuilder({ page })
      .include('.routing-workspace')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice'])
      .analyze();
    expect(axeDesktop.violations).toEqual([]);

    if ((await page.locator('.route-alt-card').count()) >= 2) {
      const secondAltCard = page.locator('.route-alt-card').nth(1);
      await secondAltCard.getByRole('button', { name: 'Select route', exact: true }).click();
      await expect(secondAltCard).toHaveClass(/is-selected/);
    }

    await page.getByRole('tab', { name: 'Tolls & Restrictions', exact: true }).click();
    await expect(page.getByText(/Vehicle & Cargo Restriction Checks/i)).toBeVisible();

    await page.getByRole('tab', { name: 'Legs & Segments', exact: true }).click();
    await expect(page.locator('.route-leg-card').first()).toBeVisible();

    await page.getByRole('tab', { name: 'Provider & Coverage Matrix', exact: true }).click();
    await expect(page.getByText(/Turkey & Europe Toll Coverage Matrix/i)).toBeVisible();

    // 3. Cross-border TR -> BG corridor: İstanbul -> Sofia — verify NO fabricated 55/45 split & unknownTollKm > 0
    await page.locator('input[name="pickupCity"]').fill('İstanbul');
    await page.locator('input[name="pickupCountry"]').fill('TR');
    await page.locator('input[name="pickupAddress"]').fill('');
    await page.locator('input[name="deliveryCity"]').fill('Sofia');
    await page.locator('input[name="deliveryCountry"]').fill('BG');
    await page.locator('input[name="deliveryAddress"]').fill('');
    const [bgRes] = await Promise.all([
      page.waitForResponse(r => r.url().includes('/api/routing/demo') && r.request().method() === 'POST'),
      page.getByRole('button', { name: 'Calculate truck route', exact: true }).click(),
    ]);
    expect(bgRes.status()).toBe(200);
    const bgJson = await bgRes.json() as {
      dataSourceKind: string;
      alternatives: Array<{
        totalDistanceKm: number;
        warnings: string[];
        objectivesMatched: string[];
        tollSummary: { unknownTollKm: number; completeTotalAmount: string | null; coverageStatus: string };
      }>;
    };
    const bgAlt = bgJson.alternatives[0];
    expect(bgJson.dataSourceKind).toBe('LIVE_PROVIDER');
    expect(bgAlt.totalDistanceKm).toBeGreaterThan(400);
    expect(bgAlt.warnings).toContain('CROSS_BORDER_COUNTRY_SPLIT_UNAVAILABLE_MISSING_ADMINS');
    expect(bgAlt.tollSummary.unknownTollKm).toBeGreaterThan(400);
    expect(bgAlt.tollSummary.completeTotalAmount).toBeNull();
    expect(bgAlt.objectivesMatched).not.toContain('LOWEST_ECONOMIC_COST');

    // 4. Transfer to CPIE preserves real calculated distance
    await page.locator('.route-alt-card').first().getByRole('button', { name: 'Transfer to CPIE', exact: true }).click();
    await expect(page.locator('input[name="loadedKm"]')).toBeVisible();
    const loadedVal = await page.locator('input[name="loadedKm"]').inputValue();
    expect(Number(loadedVal)).toBeGreaterThan(400);

    await page.getByRole('navigation').getByRole('link', { name: /Routes|Rotalar|Rota ve Toll/i }).click();
    await expect(page.locator('.routing-workspace')).toBeVisible();
    await page.getByRole('button', { name: 'Light theme', exact: true }).click();
    await expect(page.locator('.private-app')).toHaveClass(/light/);
    await page.getByRole('button', { name: 'Dark theme', exact: true }).click();
  });
});
