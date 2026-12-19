import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const openWorkspace = async (page: Page, path: string) => {
  await page.goto(path);
  await expect(page.locator('.workspace')).toHaveAttribute('data-ready', 'true');
};

test('ana sayfa, dashboard ve pazaryeri açılır', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('h1')).toBeVisible();
  await openWorkspace(page, '/app/overview');
  await expect(page.getByRole('heading', { name: 'Genel bakış', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Pazar yeri', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Pazar yeri', exact: true })).toBeVisible();
});

test('ilan oluşturma, düzenleme ve yenilemede saklama', async ({ page }) => {
  await openWorkspace(page, '/app/marketplace');
  await page.getByRole('button', { name: 'Yeni ilan' }).click();
  await page.getByPlaceholder('Çıkış').fill('Utrecht, NL');
  await page.getByPlaceholder('Varış').fill('Berlin, DE');
  await page.getByPlaceholder('Kargo', { exact: true }).fill('Test yükü');
  await page.getByPlaceholder('Bedel (€)').fill('1500');
  await page.getByRole('button', { name: 'Demo ilan oluştur' }).click();
  await expect(page.getByRole('heading', { name: '5 kayıt', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /FR-/ }).first().click();
  await page.getByRole('button', { name: 'İlanı düzenle' }).click();
  await page.getByPlaceholder('Kargo', { exact: true }).fill('Güncellenen yük');
  await page.getByRole('button', { name: 'Değişiklikleri kaydet' }).click();
  await expect(page.getByRole('cell', { name: 'Güncellenen yük' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('cell', { name: 'Güncellenen yük' })).toBeVisible();
});

test('arama, filtreleme, sıralama ve sayfalama', async ({ page }) => {
  await openWorkspace(page, '/app/marketplace');
  await page.getByRole('textbox', { name: 'Yük ara' }).fill('Hamburg');
  await expect(page.getByRole('heading', { name: '1 kayıt', exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: 'Yük ara' }).fill('');
  await page.getByRole('combobox', { name: 'Duruma göre filtrele' }).selectOption('Open');
  await expect(page.getByRole('heading', { name: '2 kayıt', exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Duruma göre filtrele' }).selectOption('All');
  await page.getByRole('combobox', { name: 'Yükleri sırala' }).selectOption('price');
  await expect(page.locator('.desktop-freight tbody tr').first()).toContainText('FR-2050');
  await page.getByRole('button', { name: 'Yeni ilan' }).click();
  await page.getByPlaceholder('Çıkış').fill('Paris');
  await page.getByPlaceholder('Varış').fill('Rome');
  await page.getByPlaceholder('Kargo', { exact: true }).fill('Food');
  await page.getByPlaceholder('Bedel (€)').fill('1200');
  await page.getByRole('button', { name: 'Demo ilan oluştur' }).click();
  await page.getByRole('button', { name: 'Yeni ilan' }).click();
  await page.getByPlaceholder('Çıkış').fill('Madrid');
  await page.getByPlaceholder('Varış').fill('Lisbon');
  await page.getByPlaceholder('Kargo', { exact: true }).fill('Machinery');
  await page.getByPlaceholder('Bedel (€)').fill('900');
  await page.getByRole('button', { name: 'Demo ilan oluştur' }).click();
  await page.getByRole('button', { name: 'Sonraki' }).click();
  await expect(page.getByText('6–6 / 6 kayıt gösteriliyor')).toBeVisible();
});

test('durum değiştirme ve paneli Escape ile kapatma', async ({ page }) => {
  await openWorkspace(page, '/app/marketplace');
  await page.getByRole('button', { name: 'FR-2048', exact: true }).click();
  await page.getByRole('combobox', { name: 'DURUM' }).selectOption('Matched');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.desktop-freight tbody tr').first()).toContainText('Eşleşti');
});

test('tema, mobil gezinme ve planlanan modül', async ({ page }) => {
  await openWorkspace(page, '/app/overview');
  await page.getByRole('button', { name: 'Temayı değiştir' }).click();
  await expect(page.locator('.workspace')).toHaveClass(/light/);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Gezinmeyi aç' }).click();
  await page.getByRole('link', { name: 'Filo', exact: true }).click();
  await expect(page.getByText('PLANLANAN YETENEK')).toBeVisible();
});

test('modal odağı, Escape ve erişilebilirlik', async ({ page }) => {
  await openWorkspace(page, '/app/marketplace');
  await page.getByRole('button', { name: 'Yeni ilan' }).click();
  await expect(page.getByRole('dialog', { name: 'Yük ilanı formu' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(results.violations).toEqual([]);
});
