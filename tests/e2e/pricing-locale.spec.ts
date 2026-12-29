import { expect, test } from '@playwright/test';

test('pricing switches language for requests, retries and reloads', async ({ page }) => {
  const languages: string[] = [];
  await page.route('**/api/v1/billing/pricing', async route => {
    languages.push(route.request().headers()['accept-language']);
    await route.fulfill({ status: 503, json: {} });
  });
  await page.goto('/pricing');
  await expect.poll(() => languages[0]).toBe('tr');
  await page.getByRole('button', { name: 'English', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  const retry = page.getByRole('button', { name: 'Pricing unavailable. Retry' });
  await expect(retry).toBeVisible();
  const before = languages.length;
  await retry.click();
  await expect.poll(() => languages[before]).toBe('en');
  await expect(retry).toBeVisible();
  const reloaded = languages.length;
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(retry).toBeVisible();
  expect(languages.length).toBeGreaterThan(reloaded);
  expect(new Set(languages.slice(reloaded))).toEqual(new Set(['en']));
});

test('legacy language survives navigation and the current preference wins on reload', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('freightos-language', 'en'));
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.getByRole('link', { name: 'Explore the demo' }).first().click();
  await page.getByRole('link', { name: /Open carrier demo/ }).click();
  await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible();
  await page.goto('/pricing');
  await page.getByRole('button', { name: 'Türkçe', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'tr');
  await page.reload();
  await expect(page.getByRole('button', { name: 'English', exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'tr');
});

test('pricing language can change when preference storage is read-only', async ({ page }) => {
  await page.addInitScript(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'freightos-account-language') throw new DOMException('Unavailable', 'QuotaExceededError');
      setItem.call(this, key, value);
    };
    Object.defineProperty(document, 'cookie', { get: () => 'freightos-language=en', set: () => {} });
  });
  const languages: string[] = [];
  await page.route('**/api/v1/billing/pricing', async route => {
    languages.push(route.request().headers()['accept-language']);
    await route.fulfill({ status: 503, json: {} });
  });
  await page.goto('/pricing');
  await expect.poll(() => languages[0]).toBe('en');
  await page.getByRole('button', { name: 'Türkçe', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'tr');
  await expect.poll(() => languages.at(-1)).toBe('tr');
});

test('writable cookie wins over stale read-only storage after a language change', async ({ page }) => {
  await page.addInitScript(() => {
    const key = 'freightos-account-language';
    localStorage.setItem(key, 'en');
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key) throw new DOMException('Full', 'QuotaExceededError');
      write.call(this, name, value);
    };
  });
  await page.goto('/pricing');
  await page.getByRole('button', { name: 'Türkçe', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'tr');
  const firstRequest = page.waitForRequest('**/api/v1/billing/pricing');
  await page.reload();
  expect((await firstRequest).headers()['accept-language']).toBe('tr');
  await page.getByRole('button', { name: 'English', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
});
