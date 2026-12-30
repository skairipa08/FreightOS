import { test, expect } from '@playwright/test';
import { forecast, sample, sum } from '../../apps/web/src/app/admin/data';

test('only estimate with sufficient observable history', () => {
  expect(forecast(Array(11).fill(15))).toBeNull();
  expect(forecast([4, ...Array(12).fill(15)])).toBeNull();
  expect(forecast(Array(12).fill(15))).toEqual({ next: 15, mae: 0, tests: 6 });
  const demo = sample();
  expect(sum(demo.rows)).toBe(demo.totals['İlanlar']);
});

test('isolated terminal filters, unified real map, tonnes switch and saved split', async ({ page }) => {
  const calls: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/v1/')) calls.push(r.url());
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/admin?demo=1');
  await expect(page.getByText('İzole örneklem')).toBeVisible();
  // Unified real vector map (no legacy SVG schematic toggle)
  await expect(page.getByTestId('admin-unified-map')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Şematik SVG' })).toHaveCount(0);
  await expect(page.getByText(/GPS:\s*UNAVAILABLE/)).toBeVisible();
  await expect(page.getByText(/OpenStreetMap contributors/).first()).toBeVisible();
  // No straight-line fallback advertised as verified route
  await expect(page.getByText(/Rota geometrisi UNAVAILABLE|PMTiles/i).first()).toBeVisible();
  await page.getByRole('button', { name: 'Ton', exact: true }).click();
  await expect(page.getByText('Ölçüt: Bilinen ton')).toBeVisible();
  await page.getByLabel('Ürün', { exact: true }).selectOption('Zeytinyağı · Natürel sızma zeytinyağı');
  await expect(page.locator('.line')).toHaveCount(1);
  await page.getByRole('button', { name: 'Yük zekâsı', exact: true }).click();
  await expect(page.getByText('Harici kıyas (EXTERNAL_BENCHMARK · ayrı tutulur)')).toBeVisible();
  await page.getByRole('slider').press('ArrowRight');
  await page.reload();
  await expect(page.getByRole('slider')).toHaveValue('66');
  expect(calls).toEqual([]);
});
