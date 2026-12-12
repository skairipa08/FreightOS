import { mkdir } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';

const screenshots = process.env.SPRINT11_1_SCREENSHOTS === 'true';
test.use({ actionTimeout: 12_000, reducedMotion: 'reduce' });

async function capture(page: Page, name: string, fullPage = false) {
  if (!screenshots) return;
  const folder = 'docs/screenshots/sprint-11.1';
  await mkdir(folder, { recursive: true });
  await page.screenshot({ path: `${folder}/${name}.png`, animations: 'disabled', fullPage });
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('freightos-account-language')) {
      localStorage.setItem('freightos-account-language', 'en');
    }
  });
  await page.setViewportSize({ width: 1440, height: 900 });
});

test('Sprint 11 · Targeted UX Fixes, Pilot Decision Flow & Mobile 390px ePOD', async ({ page }) => {
  test.setTimeout(90_000);
  const pageErrors: string[] = [];
  page.on('pageerror', err => pageErrors.push(`pageerror: ${err.message}`));

  // 1. Dashboard: Real Action-Required summary (zero fake KPIs/charts)
  await page.goto('/app/overview');
  await expect(page.locator('.workspace')).toHaveAttribute('data-ready', 'true', { timeout: 15_000 });
  await expect(page.locator('.overview-action-panel')).toBeVisible();
  await expect(page.locator('.overview-action-grid')).toContainText(/Upcoming pickups/i);
  await expect(page.locator('.overview-action-grid')).toContainText(/Financial reconciliations/i);
  await expect(page.locator('.overview-action-panel')).toContainText('Demo records');
  await capture(page, '01-dashboard-action-summary', false);

  // 2. Pilot Decision Flow: Gemlik-Orhangazi <-> Gebze-Dilovası, 4 scenarios, incremental vs total profit
  await page.goto('/app/pilot');
  await expect(page.locator('.workspace')).toHaveAttribute('data-ready', 'true', { timeout: 15_000 });
  const pilotWs = page.getByTestId('pilot-workspace');
  await expect(pilotWs).toBeVisible();
  await pilotWs.getByText('Next Confirmed Job Check (Scenario 4)', { exact: true }).click();
  await pilotWs.getByRole('checkbox', { name: /I reviewed the driving history/ }).check();
  await expect(pilotWs).toContainText('Tachograph evidence remains unverified.');
  await pilotWs.getByRole('button', { name: 'Compare 4 Scenarios', exact: true }).click();
  await expect(pilotWs).toContainText(/Total Trip Profit/i);
  await expect(pilotWs).toContainText(/Incremental Contribution/i);
  await expect(pilotWs).toContainText(/Next Confirmed Job/i);
  await capture(page, '02-pilot-decision-flow', true);

  const pilotAxe = await new AxeBuilder({ page })
    .include('.pilot-workspace')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice'])
    .analyze();
  expect(pilotAxe.violations).toEqual([]);

  // 3. Routing Workspace: Sticky desktop primary map, compact table toggle, collapsible details, synthetic label
  await page.goto('/app/routes');
  await expect(page.locator('.workspace')).toHaveAttribute('data-ready', 'true', { timeout: 15_000 });
  await page.getByRole('button', { name: 'Calculate truck route', exact: true }).click();
  await expect(page.locator('.route-map-svg')).toBeVisible();
  await expect(page.locator('.route-synthetic-banner')).toContainText(/synthetic route geometry/i);
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await expect(page.locator('.route-compare-table')).toBeVisible();
  await expect(page.locator('.route-detail-accordion').first()).toBeVisible();
  await capture(page, '03-routing-desktop-primary-map', false);

  // 3b. Marketplace & Matching density + clearance badges
  await page.goto('/app/marketplace');
  await expect(page.locator('.workspace')).toHaveAttribute('data-ready', 'true', { timeout: 15_000 });
  await page.getByRole('button', { name: 'Smart matching', exact: true }).click();
  await expect(page.locator('.matching-priority-strip').first()).toBeVisible();
  await expect(page.locator('.matching-priority-strip').first()).toContainText('Delivery feasibility unverified');
  await expect(page.getByText('Operationally & Economically Verified')).toHaveCount(0);
  await capture(page, '05-matching-density', false);

  // 4. Mobile 390px ePOD: Unified status group, conditional damage/missing/refusal fields, readable consent textarea
  await page.goto('/app/documents');
  await expect(page.locator('.workspace')).toHaveAttribute('data-ready', 'true', { timeout: 15_000 });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId('docs-tab-epod').click();
  const epodPanel = page.getByTestId('epod-panel');
  await expect(epodPanel).toBeVisible();
  // Unified delivery status control (single button group, no duplicate select combobox for delivery status)
  await expect(epodPanel.getByRole('combobox', { name: 'Delivery Status' })).toHaveCount(0);
  await expect(epodPanel.locator('input[name="damagedQuantity"]')).toHaveCount(0);
  await epodPanel.getByRole('button', { name: 'Delivered with Reservations', exact: true }).click();
  await expect(epodPanel.locator('input[name="damagedQuantity"]')).toBeVisible();
  await expect(epodPanel.locator('textarea[name="reservations"]')).toBeVisible();
  await expect(epodPanel.locator('textarea[name="consentStatement"]')).toBeVisible();

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
  await capture(page, '04-mobile-epod-390', true);

  expect(pageErrors).toEqual([]);
});
