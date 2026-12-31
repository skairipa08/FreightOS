import { mkdir } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';

const screenshots = process.env.SPRINT10_5_SCREENSHOTS === 'true';
test.use({ actionTimeout: 12_000, reducedMotion: 'reduce' });

async function capture(page: Page, name: string, fullPage = false) {
  if (!screenshots) return;
  const folder = 'docs/screenshots/sprint-10.5';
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

test('Sprint 10.5 · Signature Design System: 7 representative screens, dark/light WCAG 2.1 AA, DE long text & 390px mobile ePOD', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const pageErrors: string[] = [];
  page.on('pageerror', err => pageErrors.push(`pageerror: ${err.message}`));

  // 1. Main Operations Dashboard (Dark)
  await page.goto('/app/overview');
  await expect(page.locator('.workspace')).toHaveAttribute('data-ready', 'true', { timeout: 15_000 });
  await expect(page.locator('.workspace')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('.workspace-context-meta')).toBeVisible();
  await expect(page.locator('.s2-dispatch-strip')).toBeVisible();
  const darkOverviewAxe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice'])
    .analyze();
  expect(darkOverviewAxe.violations).toEqual([]);
  await capture(page, '01-dashboard-dark', true);

  // 2. Freight Marketplace (Dark)
  await page.goto('/app/marketplace');
  await expect(page.locator('.workspace')).toHaveAttribute('data-ready', 'true', { timeout: 15_000 });
  await expect(page.getByRole('button', { name: 'Smart matching', exact: true })).toBeVisible();
  await capture(page, '02-marketplace-dark', false);

  // 3. Smart Matching & Return Load (Dark)
  await page.getByRole('button', { name: 'Smart matching', exact: true }).click();
  await expect(page.locator('.matching-summary-bar')).toBeVisible();
  await expect(page.locator('.matching-card-list .matching-card').first()).toBeVisible();
  await capture(page, '03-matching-return-dark', false);

  // 4. Routing & CPIE (Dark) — real TR+BG Valhalla when active, honest UNAVAILABLE otherwise
  await page.goto('/app/routes');
  await expect(page.locator('.workspace')).toHaveAttribute('data-ready', 'true', { timeout: 15_000 });
  const routingProv = await (await page.request.get('/api/routing/demo')).json() as { providers?: unknown[] };
  if (Array.isArray(routingProv.providers) && routingProv.providers.length > 0) {
    const [routeRes] = await Promise.all([
      page.waitForResponse(r => r.url().includes('/api/routing/demo') && r.request().method() === 'POST'),
      page.getByRole('button', { name: 'Calculate truck route', exact: true }).click(),
    ]);
    expect(routeRes.status()).toBe(200);
    await expect(page.getByTestId('routing-workspace-map')).toBeVisible();
    await expect(page.locator('.route-map-summary-strip')).toBeVisible();
    await expect(page.locator('.route-synthetic-banner')).toHaveCount(0);
    await capture(page, '04-routing-cpie-dark', true);
  } else {
    await expect(page.locator('.route-provider-unconfigured')).toBeVisible();
    await expect(page.locator('.route-alt-card')).toHaveCount(0);
  }

  // 5. Documents / CMR (Dark)
  await page.goto('/app/documents');
  await expect(page.locator('.workspace')).toHaveAttribute('data-ready', 'true', { timeout: 15_000 });
  await page.getByTestId('docs-tab-cmr').click();
  await expect(page.getByTestId('cmr-detail-card')).toBeVisible();
  await expect(page.getByTestId('cmr-detail-card')).toContainText(/eFTI \(EU 2020\/1056\)/i);
  await capture(page, '05-documents-cmr-dark', false);

  // 6. Mobile 390px ePOD (Dark)
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId('docs-tab-epod').click();
  await expect(page.getByTestId('epod-panel')).toBeVisible();
  await expect(page.locator('.epod-quick-status button')).toHaveCount(4);
  const mobileOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(mobileOverflow).toBeLessThanOrEqual(1);
  await capture(page, '06-mobile-epod-390', true);

  // 7. Light Theme Dashboard + Axe WCAG 2.1 AA + German (DE) long-text check
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/app/overview');
  await expect(page.locator('.workspace')).toHaveAttribute('data-ready', 'true', { timeout: 15_000 });
  await page.getByRole('button', { name: 'Light theme', exact: true }).click();
  await expect(page.locator('.workspace')).toHaveAttribute('data-theme', 'light');
  const lightOverviewAxe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice'])
    .analyze();
  expect(lightOverviewAxe.violations).toEqual([]);
  await capture(page, '07-light-theme-dashboard', true);

  // Switch to German (DE) and verify zero horizontal overflow on light theme
  await page.getByRole('combobox', { name: 'Language', exact: true }).selectOption('de');
  const deOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(deOverflow).toBeLessThanOrEqual(1);

  expect(pageErrors).toEqual([]);
});
