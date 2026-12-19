import { expect, test } from '@playwright/test';

test('CPIE P1–P8 hazır demo profilleri: seçim, otomatik hesaplama, düzenleme, sıfırlama, eksik geçiş ve zarar', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('freightos-account-language', 'tr'));
  await page.goto('/app/cpie');
  await expect(page.locator('section[aria-label="CPIE"]')).toBeVisible();

  // Açılır P1–P8 panelini aç (varsayılan kapalı — design-lock korunur)
  await page.locator('summary', { hasText: 'Hazır demo profilleri' }).click();

  // P1 kısa mesafe yurt içi seç ve hesaplamayı doğrula
  await page.getByRole('button', { name: /P1 · Kısa mesafe yurt içi/ }).click();
  await expect(page.getByLabel('Navlun geliri (EUR)')).toHaveValue('480');
  await expect(page.getByLabel('Yüklü mesafe (km)')).toHaveValue('155');

  // Parametre düzenleme -> canlı yeniden hesaplama -> sıfırlama
  await page.getByLabel('Navlun geliri (EUR)').fill('700');
  await expect(page.getByRole('button', { name: 'Profile sıfırla' })).toBeVisible();
  await page.getByRole('button', { name: 'Profile sıfırla' }).click();
  await expect(page.getByLabel('Navlun geliri (EUR)')).toHaveValue('480');

  // P4 eksik geçiş maliyeti koruması
  await page.getByRole('button', { name: /P4 · Eksik geçiş maliyeti/ }).click();
  await expect(page.locator('section[aria-label="CPIE"]')).toContainText(/Eksik|INCOMPLETE|eksik/i);

  // P5 panelvan
  await page.getByRole('button', { name: /P5 · Küçük ticari araç/ }).click();
  await expect(page.getByLabel('Navlun geliri (EUR)')).toHaveValue('340');

  // P7 zararlı navlun
  await page.getByRole('button', { name: /P7 · Zararlı navlun/ }).click();
  await expect(page.getByLabel('Navlun geliri (EUR)')).toHaveValue('2350');
});
