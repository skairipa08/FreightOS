import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('home and dashboard pass accessibility audit', async ({ page }) => {
  for (const path of ['/', '/app/overview']) {
    await page.goto(path);
    if (path.startsWith('/app')) {
      await expect(page.locator('.workspace')).toHaveAttribute('data-ready', 'true');
    }
    const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(result.violations).toEqual([]);
  }
});

test('site navigation and product pages in default Turkish', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'tr');
  await page.getByRole('link', { name: 'Platform', exact: true }).first().click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('operasyon görünümü');
  await page.goto('/marketplace');
  await expect(page.getByRole('heading', { name: 'Gerçek demo ekranını görün.' })).toBeVisible();
  await page.getByRole('link', { name: 'Örnek ilanları aç' }).click();
  await expect(page.getByRole('heading', { name: 'Pazar yeri', exact: true })).toBeVisible();
});

test('language switching persists across navigation and reload', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'tr');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Her sevkiyatın');

  await page.getByRole('combobox', { name: 'Dil' }).selectOption('en');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Every movement');

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Every movement');

  await page.goto('/app/overview');
  await expect(page.locator('.workspace')).toHaveAttribute('data-ready', 'true');
  await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible();

  await page.getByRole('combobox', { name: 'Language' }).selectOption('tr');
  await expect(page.locator('html')).toHaveAttribute('lang', 'tr');
  await expect(page.getByRole('heading', { name: 'Genel bakış', exact: true })).toBeVisible();
});

test('mobile menu, keyboard and reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.locator('summary[aria-label="Site gezinmesini aç"]').click();
  await expect(page.getByRole('navigation', { name: 'Mobil site gezinmesi' })).toBeVisible();
  await page.getByRole('link', { name: 'Çözümler', exact: true }).last().click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Operasyon masası');
  await page.keyboard.press('Tab');
  await expect(page.locator(':focus')).toBeVisible();
});

test('responsive widths have no document overflow', async ({ page }) => {
  for (const width of [360, 390, 430, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `home width ${width}`).toBeLessThanOrEqual(1);
    await page.goto('/app/marketplace');
    await expect(page.locator('.workspace')).toHaveAttribute('data-ready', 'true');
    const appOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(appOverflow, `marketplace width ${width}`).toBeLessThanOrEqual(1);
  }
});
