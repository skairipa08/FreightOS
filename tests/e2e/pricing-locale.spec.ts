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
