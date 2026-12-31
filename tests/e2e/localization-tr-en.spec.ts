import { expect, test } from '@playwright/test';

test('Türkçe varsayılan, İngilizce geçiş, kalıcılık ve tüm yeni preset/iç sayfa çevirileri', async ({ page }) => {
  // 1. Ana sayfa varsayılan olarak Türkçe açılır
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'tr');
  await expect(page.locator('h1')).toContainText(/Her kilometreyi yönetin|Her seferin kârını bilin/i);

  // 2. İç tanıtım sayfası (/platform) varsayılan olarak Türkçe açılır
  await page.goto('/platform');
  await expect(page.locator('h1')).toContainText('tek operasyon resmi');

  // 3. Dil seçiciden İngilizceye geç ve yenileme sonrası kalıcılığı doğrula
  await page.locator('select').first().selectOption('en');
  await expect(page.locator('h1')).toContainText('One operating picture');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('h1')).toContainText('One operating picture');

  // 4. /app/fleet F1–F6 preset paneli İngilizce görünür
  await page.goto('/app/fleet');
  const enSummary = page.locator('summary', { hasText: 'Fleet demo profiles' });
  await expect(enSummary).toBeVisible();
  await enSummary.click();
  await expect(page.getByText('Single-truck independent carrier')).toBeVisible();
  await expect(page.getByText('Vehicles', { exact: true })).toBeVisible();

  // 5. Türkçeye geri dön ve /app/fleet F1–F6 panelini Türkçe doğrula
  await page.evaluate(() => localStorage.setItem('freightos-account-language', 'tr'));
  await page.goto('/app/fleet');
  const trSummary = page.locator('summary', { hasText: 'Hazır filo profilleri' });
  await expect(trSummary).toBeVisible();
  await trSummary.click();
  await expect(page.getByText('Tek çekicili bireysel taşıyıcı')).toBeVisible();
  await expect(page.getByText('Araç', { exact: true })).toBeVisible();
});
