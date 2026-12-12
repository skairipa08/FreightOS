import { mkdir } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';

const primary = /Industrial components.*01/;
const screenshots = process.env.SPRINT075_SCREENSHOTS === 'true';
test.use({ actionTimeout: 8_000 });

async function capture(page: Page, name: string) {
  if (!screenshots) return;
  const folder = 'docs/screenshots/sprint-07.5';
  await mkdir(folder, { recursive: true });
  await page.screenshot({ path: `${folder}/${name}.png`, animations: 'disabled' });
}

async function open(page: Page, section: string) {
  await page.goto('/app/' + section);
  await expect(page.locator('.workspace')).toHaveAttribute('data-ready', 'true');
}

async function fit(page: Page, width: number) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `document at ${width}px`).toBeLessThanOrEqual(1);
  const dialog = page.getByRole('dialog');
  if (await dialog.count()) {
    expect(await dialog.evaluate(element => element.scrollWidth - element.clientWidth), `dialog at ${width}px`).toBeLessThanOrEqual(1);
    for (const input of await dialog.locator('input[type=datetime-local]:visible').all()) {
      const box = (await input.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(width + 0.5);
    }
  }
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('freightos-account-language')) localStorage.setItem('freightos-account-language', 'en');
  });
  await page.setViewportSize({ width: 1440, height: 900 });
});

test('ana sayfa, demosuz giriş ayrımı ve filo, sürücü, planlama, finans', async ({ page }) => {
  await page.goto('/');
  await capture(page, 'ana-sayfa');
  await expect(page.getByRole('main').getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
  await page.getByRole('link', { name: 'Explore the demo' }).first().click();
  await expect(page.getByRole('heading', { name: 'FreightOS public demo' })).toBeVisible();
  await capture(page, 'demo-giris');
  await page.getByRole('link', { name: /Open carrier demo/ }).click();
  await expect(page.locator('.workspace')).toHaveAttribute('data-ready', 'true');
  await expect(page.getByRole('combobox', { name: 'Demo experience' })).toHaveValue('carrier');
  await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible();
  await expect(page.getByText('Motor vehicles', { exact: true })).toBeVisible();
  await expect(page.getByText('Trailers', { exact: true })).toBeVisible();
  await capture(page, 'tasiyici-genel-bakis');
  for (const [nav, marker, name] of [['Fleet', 'DEMO 110', 'demo-filo'], ['Drivers', 'Deniz Kaya', 'demo-suruculer'],
    ['Trips', 'DEMO-T1', 'demo-seferler'], ['Planning', 'Planning date', 'demo-planlama'], ['Finance', 'Finance', 'demo-finans']]) {
    await page.getByRole('navigation').getByRole('link', { name: nav, exact: true }).click();
    await expect(page.locator('.workspace')).toHaveAttribute('data-ready', 'true');
    await expect(page.getByRole('heading', { name: nav, exact: true, level: 1 })).toBeVisible();
    if (nav === 'Planning') await expect(page.getByLabel(marker)).toBeVisible();
    else if (nav === 'Finance') await expect(page.locator('.finance-summary-metrics')).toBeVisible();
    else await expect(page.getByText(marker, { exact: false }).filter({ visible: true }).first()).toBeVisible();
    await capture(page, name);
  }
  await page.getByRole('combobox', { name: 'Demo experience' }).selectOption('shipper');
  await expect(page.getByRole('navigation').getByRole('link', { name: 'My listings', exact: true })).toBeVisible();
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Fleet', exact: true })).toHaveCount(0);
  await capture(page, 'gonderici-genel-bakis');
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Demo experience' })).toHaveValue('shipper');
  if (screenshots) {
    await page.setViewportSize({ width: 390, height: 900 });
    await page.getByRole('combobox', { name: 'Demo experience' }).selectOption('carrier');
    await open(page, 'overview');
    await expect(page.getByText('Motor vehicles', { exact: true })).toBeVisible();
    await capture(page, 'mobil-genel-bakis');
    await open(page, 'fleet');
    await expect(page.getByRole('heading', { name: 'Fleet', exact: true })).toBeVisible();
    await expect(page.getByText('DEMO 110', { exact: false }).filter({ visible: true }).first()).toBeVisible();
    await capture(page, 'mobil-filo');
    await page.goto('/');
    await capture(page, 'mobil-ana-sayfa');
  }
});

test('yerelleştirilmiş ülke filtresi, sıralama, sayfalama ve kaydedilen yük', async ({ page }) => {
  await open(page, 'marketplace');
  await expect(page.getByRole('button', { name: primary }).first()).toBeVisible();
  await capture(page, 'demo-pazaryeri');
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByText(/Page 2 · 34 records/)).toBeVisible();
  await page.locator('.market-filters summary').click();
  await page.getByLabel('Destination country').fill('Germany');
  await page.getByRole('button', { name: 'Filter loads' }).click();
  await expect(page.getByRole('button', { name: primary }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Machine parts/ })).toHaveCount(0);
  await page.getByRole('button', { name: primary }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Remove saved load' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.reload();
  await page.getByRole('button', { name: 'Saved', exact: true }).click();
  await expect(page.getByRole('button', { name: primary }).first()).toBeVisible();
});

test('mobil teklif, kurgu karşı teklif, karşılaştırma, rezervasyon ve sefer ataması', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, 'marketplace');
  await expect(page.getByRole('button', { name: primary })).toBeVisible();
  await capture(page, 'mobil-pazaryeri');
  await page.getByRole('button', { name: primary }).click();
  let drawer = page.getByRole('dialog');
  await drawer.getByRole('button', { name: 'Private CPIE estimate' }).click();
  const motor = drawer.getByRole('combobox', { name: 'Motor vehicle', exact: true });
  await motor.selectOption({ label: 'DEMO 110 · Atlas Demo M-serisi' });
  await drawer.getByRole('combobox', { name: 'Trailer', exact: true }).selectOption({ label: 'DEMO 126' });
  await drawer.getByRole('button', { name: 'Use P02 sample inputs' }).click();
  await drawer.getByRole('button', { name: 'Calculate', exact: true }).click();
  await expect(drawer.locator('.finance-metrics')).toContainText('€2,752.20');
  await drawer.getByRole('button', { name: 'Bids', exact: true }).click();
  await drawer.getByRole('button', { name: 'Place bid' }).click();
  await expect(drawer.getByLabel('Link private CPIE estimate')).toBeVisible();
  await drawer.getByLabel('Link private CPIE estimate').check();
  await fit(page, 390);
  await capture(page, 'mobil-teklif');
  await drawer.getByRole('button', { name: 'Submit bid' }).click();
  await drawer.getByRole('button', { name: 'Accept counteroffer' }).click();
  await expect(drawer.getByRole('list', { name: 'Bids', exact: true }).getByText('Accepted · v2', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('combobox', { name: 'Demo experience' }).selectOption('shipper');
  await page.getByRole('navigation').getByRole('link', { name: 'My listings' }).click();
  await page.getByRole('button', { name: primary }).click();
  drawer = page.getByRole('dialog');
  await drawer.getByRole('button', { name: 'Bids', exact: true }).click();
  await drawer.getByRole('button', { name: 'Compare bids' }).click();
  const comparison = drawer.getByRole('table', { name: 'Incoming bids' });
  await expect(comparison.getByRole('columnheader', { name: 'Status' })).toBeVisible();
  expect(await comparison.locator('..').evaluate(table => table.scrollWidth - table.clientWidth)).toBeLessThanOrEqual(1);
  await capture(page, 'teklif-karsilastirma');
  await drawer.getByRole('button', { name: 'Marmara Atlas Transport', exact: false }).click();
  await drawer.getByRole('button', { name: 'Select bid' }).click();
  await drawer.getByRole('button', { name: 'Request confirmation' }).click();
  await expect(drawer.getByText('Confirmation requested.', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');

  await page.getByRole('combobox', { name: 'Demo experience' }).selectOption('carrier');
  await page.getByRole('navigation').getByRole('link', { name: 'Transport jobs', exact: true }).click();
  await page.getByRole('button', { name: primary }).click();
  drawer = page.getByRole('dialog');
  await drawer.getByRole('button', { name: 'Confirm terms' }).click();
  await expect(drawer.getByRole('button', { name: 'Plan trip' })).toBeVisible();
  await capture(page, 'rezervasyon-detayi');
  await drawer.getByRole('button', { name: 'Plan trip' }).click();
  drawer = page.getByRole('dialog');
  await drawer.getByRole('button', { name: 'Continue', exact: true }).click();
  await drawer.getByRole('combobox', { name: 'Motor vehicle', exact: true }).selectOption({ value: '75000000-0000-4000-8000-000000000105' });
  await drawer.getByRole('combobox', { name: 'Trailer', exact: true }).selectOption({ value: '75000000-0000-4000-8000-000000000120' });
  await drawer.getByRole('combobox', { name: 'Driver', exact: true }).selectOption({ value: '75000000-0000-4000-8000-000000000204' });
  await drawer.getByRole('button', { name: 'Check assignments' }).click();
  await expect(drawer.getByText('Recorded assignment checks passed.')).toBeVisible();
  await drawer.getByRole('button', { name: 'Create trip' }).click();
  await expect(page.getByText('Record saved.')).toBeVisible();
});

test('üç aşamalı mobil ilan, düzenleme, oturum izolasyonu ve sıfırlama', async ({ page, browser, baseURL }) => {
  const network: string[] = [];
  page.on('request', request => { if (new URL(request.url()).pathname.startsWith('/api/v1/')) network.push(request.url()); });
  await open(page, 'overview');
  await page.getByRole('combobox', { name: 'Demo experience' }).selectOption('shipper');
  await page.getByRole('navigation').getByRole('link', { name: 'My listings' }).click();
  await page.setViewportSize({ width: 360, height: 844 });
  await page.getByRole('button', { name: 'New listing' }).click();
  const dialog = page.getByRole('dialog');
  const title = 'Sprint 07.5 fictional listing';
  const date = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10) + 'T10:00';
  await dialog.getByLabel('Listing title').fill(title);
  await dialog.getByLabel('Origin country').fill('Türkiye');
  await dialog.getByLabel('Origin city').fill('Bursa');
  await dialog.getByLabel('Destination country').fill('Germany');
  await dialog.getByLabel('Destination city').fill('Dortmund');
  for (const [field, days] of [['Pickup from', 4], ['Pickup until', 5], ['Delivery from', 7], ['Delivery until', 8], ['Bid deadline', 6]] as const) {
    await dialog.getByLabel(field, { exact: true }).fill(date(days));
  }
  await dialog.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await dialog.getByLabel('Bid deadline').fill(date(3));
  await fit(page, 360);
  await capture(page, 'mobil-ilan');
  await dialog.getByRole('button', { name: 'Next', exact: true }).click();
  await dialog.getByLabel('Cargo category').fill('Pallets');
  await dialog.getByLabel('Description').fill('Fictional load for acceptance');
  await dialog.getByLabel('Weight (kg)').fill('15000');
  await dialog.getByRole('button', { name: 'Previous', exact: true }).click();
  await expect(dialog.getByLabel('Listing title')).toHaveValue(title);
  await dialog.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(dialog.getByLabel('Weight (kg)')).toHaveValue('15000');
  await dialog.getByRole('button', { name: 'Next', exact: true }).click();
  await dialog.getByLabel('Published price').fill('1990');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Publish', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Edit', exact: true }).click();
  await dialog.getByLabel('Listing title').fill(title + ' updated');
  await dialog.getByRole('button', { name: 'Next', exact: true }).click();
  await dialog.getByRole('button', { name: 'Next', exact: true }).click();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await dialog.getByRole('button', { name: 'Publish', exact: true }).click();
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(page.getByRole('button', { name: title + ' updated', exact: true })).toBeVisible();
  const separate = await browser.newContext({ baseURL });
  try {
    const visitor = await separate.newPage();
    await open(visitor, 'marketplace');
    await expect(visitor.getByRole('button', { name: title + ' updated', exact: true })).toHaveCount(0);
  } finally { await separate.close(); }
  await page.getByRole('button', { name: 'Reset demo', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Reset demo', exact: true }).click();
  await expect(page.getByText('Demo sample data restored.')).toBeVisible();
  await page.getByRole('combobox', { name: 'Demo experience' }).selectOption('shipper');
  await open(page, 'listings');
  await expect(page.getByRole('button', { name: title + ' updated', exact: true })).toHaveCount(0);
  expect(network).toEqual([]);
});

test('CPIE tam, eksik ve zararlı senaryolar, finans, tema ve mobil navigasyon', async ({ page }) => {
  await open(page, 'cpie');
  for (const figure of ['€3,000.00', '€2,752.20', '€247.80', '€2,739.16', '€3,252.75']) {
    await expect(page.locator('.finance-metrics')).toContainText(figure);
  }
  await capture(page, 'demo-cpie');
  await capture(page, 'koyu-tema');
  await page.getByRole('button', { name: 'Missing toll cost' }).click();
  await expect(page.locator('.finance-metrics')).not.toContainText('€247.80');
  await page.getByRole('button', { name: 'Loss scenario' }).click();
  await expect(page.locator('[data-sign=loss]')).toBeVisible();
  await page.getByRole('button', { name: 'Light theme', exact: true }).click();
  await expect(page.locator('.workspace')).toHaveClass(/light/);
  await capture(page, 'acik-tema');
  await page.setViewportSize({ width: 390, height: 844 });
  const toggle = page.getByRole('button', { name: 'Workspace navigation', exact: true });
  await toggle.click();
  await page.keyboard.press('Escape');
  await expect(toggle).toBeFocused();
  await toggle.click();
  await page.getByRole('navigation').getByRole('link', { name: 'Finance', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Finance', exact: true })).toBeVisible();
  await expect(page.locator('.workspace')).toHaveClass(/light/);
  await fit(page, 390);
  await capture(page, 'mobil-finans');
});

test('mesaj, bildirim bağlantısı ve üç dil', async ({ page }) => {
  await open(page, 'notifications');
  await expect(page.getByText('New message', { exact: true })).toBeVisible();
  await capture(page, 'bildirimler');
  await page.getByRole('link', { name: 'Open related record' }).first().click();
  await expect(page.getByRole('heading', { name: 'Bosphorus Assembly', exact: true })).toBeVisible();
  await page.getByLabel('Message', { exact: true }).fill('Fictional confirmation');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText('Fictional confirmation', { exact: true })).toBeVisible();
  await capture(page, 'mesajlasma');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Back to conversations' }).click();
  await expect(page.getByRole('list', { name: 'Conversations' })).toBeVisible();
  await open(page, 'notifications');
  await page.getByRole('combobox', { name: 'Language' }).selectOption('de');
  await expect(page.getByText('Neue Nachricht', { exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Sprache' }).selectOption('tr');
  await expect(page.getByText('Yeni mesaj', { exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'tr');
  await expect(page.getByText('MESSAGE_RECEIVED', { exact: true })).toHaveCount(0);
});

test('temiz konsol ve duyarlı ekranlar, Axe ve klavye odağı', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  for (const width of [360, 390, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await open(page, 'marketplace');
    await fit(page, width);
    await page.getByRole('button', { name: primary }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Bids', exact: true }).click();
    await dialog.getByRole('button', { name: 'Place bid' }).click();
    await fit(page, width);
    if (width === 390) {
      const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
      expect(result.violations).toEqual([]);
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('button', { name: primary })).toBeFocused();
    await open(page, 'finance');
    await fit(page, width);
  }
  expect(errors).toEqual([]);
});

test('pazaryeri paneli, klavye odağı ve mobil ilan geçişi', async ({ page }) => {
  await open(page, 'marketplace');
  const panel = page.getByRole('complementary', { name: 'Selected load' });
  const lane = page.locator('.market-preview-trigger:visible').nth(1);
  await expect(panel).toBeVisible();
  await expect(panel).toContainText(primary);
  await lane.press('Enter');
  await expect(panel).toBeFocused();
  await expect(panel).toContainText('Machine parts');
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(lane).toBeFocused();
  await lane.click();
  await expect(panel).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(panel).toBeHidden();
  await lane.click();
  await expect(page.getByRole('dialog')).toContainText('Machine parts');
  await page.keyboard.press('Escape');
  await expect(lane).toBeFocused();
});
