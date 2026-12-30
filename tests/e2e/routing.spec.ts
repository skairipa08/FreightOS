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

test('delivery deadline uses calendar arrival and preserves missing-history uncertainty', async ({ page }) => {
  await page.goto('/app/routes');
  await expect(page.locator('.workspace')).toHaveAttribute('data-ready', 'true');
  await page.locator('.route-time-env-panel summary').first().click();
  const deadline = page.getByLabel('Promised delivery (UTC)', { exact: true });
  await deadline.fill('2026-12-15T08:01');
  const calculate = page.getByRole('button', { name: 'Calculate truck route', exact: true });
  await calculate.click();
  const first = page.locator('.route-alt-card').first();
  await expect(first).toContainText('Unverified (Missing history)');
  await expect(first).toContainText(/ETA .* UTC · Deadline .* UTC/);
  await page.getByLabel('Driver tachograph history verified').check();
  await calculate.click();
  await expect(first).toContainText('Misses delivery window');
  await deadline.fill('2026-12-23T08:00');
  await calculate.click();
  await expect(first).toContainText('Meets delivery window');
});

test('Sprint 09 · Truck-aware routing, map alternatives, tolls, CPIE transfer, ambiguity, TR/EN/DE & accessibility (R30–R33)', async ({
  page,
}) => {
  await page.goto('/app/routes');
  await expect(page.locator('.workspace')).toHaveAttribute('data-ready', 'true');
  await expect(page.locator('.routing-workspace')).toBeVisible();

  // R31: Demo workspace displays synthetic fixture notice explicitly on initial load and on the map
  await expect(page.locator('.routing-workspace')).toContainText(/Demo \/ Fixture Synthetic Mode/i);

  // 1. Verify ambiguous location disambiguation (R04: never silently picks)
  const pickupCityInput = page.locator('input[name="pickupCity"]');
  await pickupCityInput.fill('Frankfurt');
  await page.getByRole('button', { name: 'Calculate truck route', exact: true }).click();
  await expect(page.locator('.route-ambiguous-panel')).toBeVisible();
  await expect(page.getByRole('button', { name: /Frankfurt am Main/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /Frankfurt \(Oder\)/i })).toBeVisible();
  await capture(page, '02-ambiguous-geocode');

  // Restore München -> Lyon with empty approach from Milano so loaded + empty legs both appear
  await page.locator('input[name="startCity"]').fill('Milano');
  await page.locator('input[name="startCountry"]').fill('IT');
  await pickupCityInput.fill('München');
  await page.locator('input[name="pickupCountry"]').fill('DE');
  await page.locator('input[name="pickupAddress"]').fill('GVZ München-Riem Tor 4');
  await page.locator('input[name="deliveryCity"]').fill('Lyon');
  await page.locator('input[name="deliveryCountry"]').fill('FR');
  await page.locator('input[name="deliveryAddress"]').fill('Port Édouard-Herriot Terminal');

  await page.getByRole('button', { name: 'Calculate truck route', exact: true }).click();
  await expect(page.getByTestId('routing-workspace-map')).toBeVisible();
  await expect(page.locator('.route-synthetic-banner')).toContainText(/Demo \/ Fixture synthetic route (?:data|geometry)/i);
  await expect(page.locator('.route-alt-card')).toHaveCount(3);
  await expect(page.locator('.route-status-matrix').first()).toBeVisible();
  await capture(page, '01-route-map-layers-alternatives');

  // Accessibility check on Routing workspace
  const axeDesktop = await new AxeBuilder({ page })
    .include('.routing-workspace')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice'])
    .analyze();
  expect(axeDesktop.violations).toEqual([]);

  // 2. Inspect CPIE Cost Breakdown + Sensitivity Scenarios on full-scope primary alternative (without P10/P50/P90)
  await expect(page.locator('.route-details-panel')).toBeVisible();
  await expect(page.locator('.route-scenarios-grid')).toBeVisible();
  await expect(page.locator('.route-details-panel')).toContainText(/No P10-P50-P90/i);
  await capture(page, '02-cpie-scenarios-breakdown');

  // Switching alternative route updates card & CPIE table
  const secondAltCard = page.locator('.route-alt-card').nth(1);
  await secondAltCard.getByRole('button', { name: 'Select route', exact: true }).click();
  await expect(secondAltCard).toHaveClass(/is-selected/);
  await expect(page.locator('.route-scenarios-grid')).toHaveCount(0);

  // Switch through detail tabs: Tolls & Restrictions, Legs & Segments, Return Load Analysis, Provider & Coverage Matrix
  await page.getByRole('tab', { name: 'Tolls & Restrictions', exact: true }).click();
  await expect(page.getByText(/Vehicle & Cargo Restriction Checks/i)).toBeVisible();

  await page.getByRole('tab', { name: 'Legs & Segments', exact: true }).click();
  await expect(page.locator('.route-leg-card')).toHaveCount(2);

  await page.getByRole('tab', { name: 'Return Load Analysis', exact: true }).click();
  await page.getByRole('button', { name: 'Compare Scenario A vs B', exact: true }).click();
  await expect(page.locator('.route-return-grid')).toBeVisible();
  await expect(page.locator('.route-return-grid')).toContainText(/Total trip profit \(with return\)/i);
  await expect(page.locator('.route-return-grid')).toContainText(/Return contribution profit \(incremental\)/i);
  await capture(page, '03-return-compare-labels');

  await page.getByRole('tab', { name: 'Provider & Coverage Matrix', exact: true }).click();
  await expect(page.getByText(/Turkey & Europe Toll Coverage Matrix/i)).toBeVisible();
  await capture(page, '05-coverage-matrix');

  // 3. R33: Change corridor to München -> İstanbul and add intermediate waypoint Milano
  await page.locator('input[name="startCity"]').fill('');
  await page.locator('input[name="startCountry"]').fill('');
  await page.locator('input[name="deliveryCity"]').fill('İstanbul');
  await page.locator('input[name="deliveryCountry"]').fill('TR');
  await page.locator('input[name="deliveryAddress"]').fill('Hadımköy Lojistik Kapısı');
  await page.getByRole('button', { name: 'Add waypoint', exact: true }).click();
  const wpRow = page.locator('.route-waypoint-row').first();
  await wpRow.locator('input').nth(0).fill('Milano');
  await wpRow.locator('input').nth(1).fill('IT');
  await page.getByRole('button', { name: 'Calculate truck route', exact: true }).click();
  await expect(page.locator('.route-alt-card').first()).toBeVisible();
  await page.getByRole('tab', { name: 'Legs & Segments', exact: true }).click();
  await expect(page.locator('.route-leg-card')).toHaveCount(2);

  // 4. R30: Recalculate München -> Lyon with empty approach and Transfer to CPIE calculator
  await page.getByRole('button', { name: 'Remove waypoint', exact: true }).click();
  await page.locator('input[name="startCity"]').fill('Milano');
  await page.locator('input[name="startCountry"]').fill('IT');
  await page.locator('input[name="deliveryCity"]').fill('Lyon');
  await page.locator('input[name="deliveryCountry"]').fill('FR');
  await page.locator('input[name="deliveryAddress"]').fill('Port Édouard-Herriot Terminal');
  await page.getByRole('button', { name: 'Calculate truck route', exact: true }).click();
  await expect(page.locator('.route-alt-card').first()).toBeVisible();

  await page.locator('.route-alt-card').first().getByRole('button', { name: 'Transfer to CPIE', exact: true }).click();
  await expect(page.locator('input[name="loadedKm"]')).toBeVisible();
  const loadedVal = await page.locator('input[name="loadedKm"]').inputValue();
  const emptyVal = await page.locator('input[name="emptyKm"]').inputValue();
  expect(Number(loadedVal)).toBeGreaterThan(500);
  expect(Number(emptyVal)).toBeGreaterThan(300);

  // Navigate back to Routes via sidebar/nav for TR/DE + theme + mobile verification
  await page.getByRole('navigation').getByRole('link', { name: /Routes|Rotalar/i }).click();
  await expect(page.locator('.routing-workspace')).toBeVisible();
  await page.getByRole('button', { name: 'Calculate truck route', exact: true }).click();
  await expect(page.locator('.route-alt-card').first()).toBeVisible();

  // R32: TR / DE / EN localization & zero raw enum leakage
  const routeTextEn = await page.locator('.routing-workspace').innerText();
  expect(routeTextEn).not.toMatch(/FIXTURE_SYNTHETIC|EMPTY_APPROACH|LOADED_HAUL|VERIFIED_PRICED|NOT_CHECKED_MISSING_PROFILE/);

  await page.getByRole('combobox', { name: 'Language' }).selectOption('tr');
  await expect(page.getByRole('button', { name: 'Kamyon rotası hesapla', exact: true })).toBeVisible();
  const routeTextTr = await page.locator('.routing-workspace').innerText();
  expect(routeTextTr).not.toMatch(/FIXTURE_SYNTHETIC|EMPTY_APPROACH|LOADED_HAUL|VERIFIED_PRICED/);

  await page.getByRole('combobox', { name: 'Dil' }).selectOption('de');
  await expect(page.getByRole('button', { name: 'Lkw-Route berechnen', exact: true })).toBeVisible();
  const routeTextDe = await page.locator('.routing-workspace').innerText();
  expect(routeTextDe).not.toMatch(/FIXTURE_SYNTHETIC|EMPTY_APPROACH|LOADED_HAUL|VERIFIED_PRICED/);

  await page.getByRole('combobox', { name: 'Sprache' }).selectOption('en');

  // Light theme check + screenshot
  await page.getByRole('button', { name: 'Light theme', exact: true }).click();
  await expect(page.locator('.private-app')).toHaveClass(/light/);
  await capture(page, '07-light-theme');

  // Switch back to Dark for 390px mobile layout check
  await page.getByRole('button', { name: 'Dark theme', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('routing-workspace-map')).toBeVisible();
  const scrollDiff = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(scrollDiff).toBeLessThanOrEqual(1);
  await capture(page, '06-mobile-390');
});
