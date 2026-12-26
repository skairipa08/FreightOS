import { mkdir } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';

const screenshots = process.env.SPRINT08_SCREENSHOTS === 'true';
test.use({ actionTimeout: 10_000 });

async function capture(page: Page, name: string) {
  if (!screenshots) return;
  const folder = 'docs/screenshots/sprint-08';
  await mkdir(folder, { recursive: true });
  await page.screenshot({ path: `${folder}/${name}.png`, animations: 'disabled' });
}

async function openDemoMarketplace(page: Page) {
  await page.goto('/app/marketplace');
  await expect(page.locator('.workspace')).toHaveAttribute('data-ready', 'true');
  await expect(page.getByRole('button', { name: 'Smart matching', exact: true })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('freightos-account-language')) localStorage.setItem('freightos-account-language', 'en');
  });
  await page.setViewportSize({ width: 1440, height: 900 });
});

test('Sprint 08 · Akıllı eşleştirme, dönüş yükleri, Gantt planlama, erişilebilirlik ve mobil', async ({ page }) => {
  await openDemoMarketplace(page);

  // 1. Smart matching tab
  await page.getByRole('button', { name: 'Smart matching', exact: true }).click();
  await expect(page.locator('.matching-summary-bar')).toBeVisible();
  await expect(page.locator('.matching-card-list .matching-card').first()).toBeVisible();
  await capture(page, '01-smart-matching');

  // Accessibility check on Smart Matching workspace
  const axeMatching = await new AxeBuilder({ page })
    .include('.matching-workspace')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice'])
    .analyze();
  expect(axeMatching.violations).toEqual([]);

  // 2. Vehicle selection (switch to VAN DEMO 124 to see payload/vehicle type mismatches & alternatives)
  const vehicleSelect = page.getByLabel('Vehicle', { exact: true });
  await vehicleSelect.focus();
  await capture(page, '02-vehicle-selection');

  // 3. Eligible & Conditional (select AVAILABLE Reefer trailer DEMO 131 so both ELIGIBLE reefer loads and CONDITIONAL ADR/temp reefer load appear on page 1)
  const trailerSelect = page.getByLabel('Trailer', { exact: true });
  const reeferOption = await trailerSelect.locator('option', { hasText: 'DEMO 131' }).getAttribute('value');
  expect(reeferOption).toBeTruthy();
  await trailerSelect.selectOption(reeferOption!);
  await expect(page.locator('.matching-status-eligible').first()).toBeVisible();
  await expect(page.locator('.matching-status-conditional').first()).toBeVisible();
  await page.locator('.matching-card-conditional').first().scrollIntoViewIfNeeded();
  await capture(page, '03-eligible-and-conditional');

  // 4. Ineligible reasons + alternatives (switch to VAN DEMO 124)
  const vanOption = await vehicleSelect.locator('option', { hasText: 'DEMO 124' }).getAttribute('value');
  expect(vanOption).toBeTruthy();
  await vehicleSelect.selectOption(vanOption!);
  await expect(page.locator('.matching-card-ineligible').first()).toBeVisible();
  await expect(page.locator('.matching-alternatives').first()).toBeVisible();
  await page.locator('.matching-card-ineligible').first().scrollIntoViewIfNeeded();
  await capture(page, '04-ineligible-reasons');

  // Switch back to tractor DEMO 110 + Curtainsider DEMO 126 and sort by Estimated total profit
  const tractorOption = await vehicleSelect.locator('option', { hasText: 'DEMO 110' }).getAttribute('value');
  await vehicleSelect.selectOption(tractorOption!);
  const curtainOption = await page.getByLabel('Trailer', { exact: true }).locator('option', { hasText: 'DEMO 126' }).getAttribute('value');
  await page.getByLabel('Trailer', { exact: true }).selectOption(curtainOption!);
  const sortSelect = page.getByLabel('Sort objective', { exact: true });
  await sortSelect.selectOption('total_profit');
  await expect(page.locator('.matching-card-eligible').first()).toBeVisible();
  await page.locator('.matching-controls').scrollIntoViewIfNeeded();
  await capture(page, '05-economic-sorting');

  // 6. CPIE details drawer from matching card — preserves selected candidate inputs
  await page.locator('.matching-card-eligible').first().getByRole('button', { name: 'Open CPIE details', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Private CPIE estimate', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const loadedInput = page.getByRole('dialog').locator('input[name="loadedKm"]');
  const emptyInput = page.getByRole('dialog').locator('input[name="emptyKm"]');
  await expect(loadedInput).not.toHaveValue('');
  await expect(emptyInput).not.toHaveValue('');
  await capture(page, '07-cpie-details');
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();

  // Verify EN Smart Matching UI has NO Turkish leakage and NO raw enum codes
  const matchingBodyTextEn = await page.locator('.matching-workspace').innerText();
  expect(matchingBodyTextEn).not.toMatch(/STRAIGHT_LINE_APPROXIMATE|EXACT_TARGET_CITY|SAME_CITY|USER_PROVIDED|ADR_CERTIFICATION_UNVERIFIED|Sürücü|Dorse tipi|taşımacılık/i);

  // Switch to DE on Smart Matching to verify localized German reasons
  await page.getByRole('combobox', { name: 'Language' }).selectOption('de');
  await expect(page.locator('.matching-card-list .matching-card').first()).toBeVisible();
  const matchingBodyTextDe = await page.locator('.matching-workspace').innerText();
  expect(matchingBodyTextDe).not.toMatch(/STRAIGHT_LINE_APPROXIMATE|SAME_CITY|Sürücü|Dorse tipi/);
  await page.getByRole('combobox', { name: 'Sprache' }).selectOption('en');

  // 7. Return loads tab
  await page.getByRole('button', { name: 'Return loads', exact: true }).click();
  await expect(page.locator('.matching-card-list .matching-card').first()).toBeVisible();
  const comparison = page.locator('details').filter({ has: page.locator('summary', { hasText: /^Cost comparison/ }) }).first();
  await comparison.locator('summary').click();
  await expect(comparison.getByRole('heading', { name: 'Without vs With return load' })).toBeVisible();
  const returnBodyTextEn = await page.locator('.matching-workspace').innerText();
  expect(returnBodyTextEn).not.toMatch(/EXACT_TARGET_CITY|TARGET_COUNTRY|STRAIGHT_LINE_APPROXIMATE/);
  await capture(page, '06-return-load-comparison');

  // 8. Planning Resource Timeline (Gantt)
  await page.getByRole('navigation').getByRole('link', { name: 'Planning', exact: true }).click();
  await expect(page.locator('.workspace')).toHaveAttribute('data-ready', 'true');
  await page.getByRole('button', { name: /Resource timeline/i }).click();
  await expect(page.locator('.planning-gantt')).toBeVisible();
  await expect(page.locator('.planning-gantt-bar').first()).toBeVisible();
  await capture(page, '08-planning-timeline');

  const axeGantt = await new AxeBuilder({ page })
    .include('.planning-gantt')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice'])
    .analyze();
  expect(axeGantt.violations).toEqual([]);

  // 9. TR/EN/DE switch verification
  await page.getByRole('combobox', { name: 'Language' }).selectOption('tr');
  await expect(page.getByRole('button', { name: /Kaynak zaman çizelgesi/i })).toBeVisible();
  await page.getByRole('combobox', { name: 'Dil' }).selectOption('de');
  await expect(page.getByRole('button', { name: /Ressourcen-Zeitachse/i })).toBeVisible();
  await page.getByRole('combobox', { name: 'Sprache' }).selectOption('en');

  // 10. Light theme screenshot on Smart Matching
  await page.getByRole('navigation').getByRole('link', { name: 'Marketplace', exact: true }).click();
  await page.getByRole('button', { name: 'Smart matching', exact: true }).click();
  await expect(page.locator('.matching-card-list .matching-card').first()).toBeVisible();
  await page.getByRole('button', { name: 'Light theme', exact: true }).click();
  await expect(page.locator('.private-app')).toHaveClass(/light/);
  await capture(page, '10-theme-light-dark');

  // 11. Mobile layout check + screenshot
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.matching-card-list .matching-card').first()).toBeVisible();
  const scrollDiff = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(scrollDiff).toBeLessThanOrEqual(1);
  await capture(page, '09-mobile-matching');
});
