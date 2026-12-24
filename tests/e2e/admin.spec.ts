import { test, expect } from '@playwright/test';
import { forecast, sample, sum } from '../../apps/web/src/app/admin/data';

test('only estimate with sufficient observable history', () => {
  expect(forecast(Array(11).fill(15))).toBeNull();
  expect(forecast([4, ...Array(12).fill(15)])).toBeNull();
  expect(forecast(Array(12).fill(15))).toEqual({ next: 15, mae: 0, tests: 6 });
  const demo = sample();
  expect(sum(demo.rows)).toBe(demo.totals['İlanlar']);
});

test('isolated terminal filters, map and saved split', async ({ page }) => {
  const calls: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/v1/')) calls.push(r.url());
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/admin?demo=1');
  await expect(page.getByText('İzole örneklem')).toBeVisible();
  await page.getByLabel('Yakınlaştır').click();
  await page.getByLabel('Sıfırla').click();
  await page.getByRole('button', { name: 'Akış', exact: true }).click();
  await page.locator('.atlas text').filter({ hasText: 'Ankara' }).click();
  await expect(page.locator('aside')).toContainText('Giden');
  await page.getByRole('button', { name: 'Temizle' }).click();
  await page.getByLabel('Ürün', { exact: true }).selectOption('Metal');
  await expect(page.locator('.line')).toHaveCount(1);
  await page.getByRole('slider').press('ArrowRight');
  await page.reload();
  await expect(page.getByRole('slider')).toHaveValue('66');
  expect(calls).toEqual([]);
});
