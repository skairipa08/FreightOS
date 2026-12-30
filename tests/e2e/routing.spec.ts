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

test('ROUTING-UNIFICATION-01 · Unified operational routing (live TR+BG Valhalla when available, honest UNAVAILABLE otherwise)', async ({
  page,
}) => {
  await page.goto('/app/routes');
  await expect(page.locator('.workspace')).toHaveAttribute('data-ready', 'true');
  await expect(page.locator('.routing-workspace')).toBeVisible();

  // Never advertise synthetic fixture routing mode on operational /app/routes
  await expect(page.locator('.routing-workspace')).not.toContainText(/Demo \/ Fixture Synthetic Mode/i);
  await expect(page.locator('.routing-workspace')).toContainText(/Demo · Real Map & Routing/i);

  // Check whether self-hosted Valhalla + TR/BG PMTiles are active on this host
  const provRes = await page.request.get('/api/routing/demo');
  expect(provRes.status()).toBe(200);
  const provJson = await provRes.json() as {
    primaryProvider: string;
    allowFixtureInEnv: boolean;
    providers: unknown[];
    supportedCountries?: string[];
  };
  expect(provJson.allowFixtureInEnv).toBe(false);
  expect(provJson.primaryProvider).toBe('CUSTOM');

  if (!Array.isArray(provJson.providers) || provJson.providers.length === 0) {
    // CI / offline runner without local Valhalla & PMTiles: verify honest fail-closed state (zero fake routes)
    await expect(page.locator('.route-provider-unconfigured')).toBeVisible();
    await expect(page.locator('.route-alt-card')).toHaveCount(0);
    await expect(page.locator('.routing-workspace')).toContainText(/No fake distances are generated|UNAVAILABLE/i);

    const axeOffline = await new AxeBuilder({ page })
      .include('.routing-workspace')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice'])
      .analyze();
    expect(axeOffline.violations).toEqual([]);

    // Localization + 390px mobile overflow guard
    await page.getByRole('combobox', { name: 'Language' }).selectOption('tr');
    await expect(page.getByRole('button', { name: 'Kamyon rotası hesapla', exact: true })).toBeVisible();
    await page.getByRole('combobox', { name: 'Dil' }).selectOption('de');
    await expect(page.getByRole('button', { name: 'Lkw-Route berechnen', exact: true })).toBeVisible();
    await page.getByRole('combobox', { name: 'Sprache' }).selectOption('en');

    await page.setViewportSize({ width: 390, height: 844 });
    const scrollDiff = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(scrollDiff).toBeLessThanOrEqual(1);
    return;
  }

  // Live host with self-hosted Valhalla 3.9.3 + TR/BG PMTiles + FTS5 geocoding
  expect(provJson.supportedCountries).toEqual(['TR', 'BG']);

  // 1. Out-of-coverage country (DE/FR) must fail closed with HTTP 422 OUTSIDE_COVERAGE (zero fixture routes)
  const oocRes = await page.request.post('/api/routing/demo', {
    headers: { Origin: new URL(page.url()).origin },
    data: {
      action: 'calculate',
      nowIso: '2026-12-30T10:00:00Z',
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
    alternatives: Array<{ legs: Array<{ provenanceEvidence?: { verified: boolean } }> }>;
  };
  expect(routeJson.providerUsed).toBe('CUSTOM');
  expect(routeJson.dataSourceKind).toBe('LIVE_PROVIDER');
  expect(routeJson.alternatives.length).toBeGreaterThanOrEqual(1);
  expect(routeJson.alternatives[0].legs[0].provenanceEvidence?.verified).toBe(true);

  await expect(page.getByTestId('routing-workspace-map')).toBeVisible();
  await expect(page.locator('.route-map-panel')).toContainText(/Real Road Network/i);
  await expect(page.locator('.route-synthetic-banner')).toHaveCount(0);
  await expect(page.locator('.route-alt-card').first()).toBeVisible();
  await expect(page.locator('.route-status-matrix').first()).toBeVisible();
  await capture(page, '01-route-map-layers-alternatives');

  // Duration must never show raw floating-point decimals
  const altText = await page.locator('.route-alt-card').first().innerText();
  expect(altText).not.toMatch(/\d+\.\d{4,}\s*(?:min|dk|Min)/);

  // Accessibility check on Routing workspace
  const axeDesktop = await new AxeBuilder({ page })
    .include('.routing-workspace')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice'])
    .analyze();
  expect(axeDesktop.violations).toEqual([]);

  // 3. Switching alternative route & inspecting detail tabs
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

  // 4. Cross-border TR -> BG corridor: İstanbul -> Sofia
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
  const bgJson = await bgRes.json() as { dataSourceKind: string; alternatives: Array<{ totalDistanceKm: number }> };
  expect(bgJson.dataSourceKind).toBe('LIVE_PROVIDER');
  expect(bgJson.alternatives[0].totalDistanceKm).toBeGreaterThan(400);

  // 5. Transfer to CPIE preserves real calculated distance
  await page.locator('.route-alt-card').first().getByRole('button', { name: 'Transfer to CPIE', exact: true }).click();
  await expect(page.locator('input[name="loadedKm"]')).toBeVisible();
  const loadedVal = await page.locator('input[name="loadedKm"]').inputValue();
  expect(Number(loadedVal)).toBeGreaterThan(400);

  // 6. Localization (TR / DE / EN) + Light theme + 390px mobile overflow guard
  await page.getByRole('navigation').getByRole('link', { name: /Routes|Rotalar|Rota ve Toll/i }).click();
  await expect(page.locator('.routing-workspace')).toBeVisible();
  await page.getByRole('combobox', { name: 'Language' }).selectOption('tr');
  await expect(page.getByRole('button', { name: 'Kamyon rotası hesapla', exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Dil' }).selectOption('de');
  await expect(page.getByRole('button', { name: 'Lkw-Route berechnen', exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Sprache' }).selectOption('en');

  await page.getByRole('button', { name: 'Light theme', exact: true }).click();
  await expect(page.locator('.private-app')).toHaveClass(/light/);
  await page.getByRole('button', { name: 'Dark theme', exact: true }).click();

  await page.setViewportSize({ width: 390, height: 844 });
  const scrollDiff = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(scrollDiff).toBeLessThanOrEqual(1);
});
