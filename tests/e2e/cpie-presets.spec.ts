import { expect, test } from '@playwright/test';

test('CPIE P1–P8 hazır demo profilleri: sayısal çıktılar, canlı yeniden hesaplama, sıfırlama, eksik geçiş ve zarar', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('freightos-account-language', 'tr'));
  await page.goto('/app/cpie');
  const section = page.locator('section[aria-label="CPIE"]');
  await expect(section).toBeVisible();

  // P2 (varsayılan P02 referans) kesin sayısal çıktı kontrolü
  await expect(section).toContainText('2.752,20');
  await expect(section).toContainText('247,80');

  // Açılır P1–P8 panelini aç (varsayılan kapalı — design-lock korunur)
  await page.locator('summary', { hasText: 'Hazır demo profilleri' }).click();

  // P1 kısa mesafe yurt içi seç ve hesaplama sonucunu oku
  await page.getByRole('button', { name: /P1 · Kısa mesafe yurt içi/ }).click();
  await expect(page.getByLabel('Navlun geliri (EUR)')).toHaveValue('480');
  await expect(page.getByLabel('Yüklü mesafe (km)')).toHaveValue('155');
  const beforeEdit = (await section.innerText()).trim();

  // Geliri 480 -> 900 değiştir, sonucun gerçekten değiştiğini doğrula
  await page.getByLabel('Navlun geliri (EUR)').fill('900');
  await expect.poll(async () => (await section.innerText()).trim()).not.toBe(beforeEdit);

  // Sıfırla düğmesinin orijinal değeri VE hesaplama çıktısını geri getirdiğini doğrula
  await page.getByRole('button', { name: 'Profile sıfırla' }).click();
  await expect(page.getByLabel('Navlun geliri (EUR)')).toHaveValue('480');
  await expect.poll(async () => (await section.innerText()).trim()).toBe(beforeEdit);

  // P4 eksik geçiş maliyeti koruması (uydurma toplam yok)
  await page.getByRole('button', { name: /P4 · Eksik geçiş maliyeti/ }).click();
  await expect(section).toContainText(/Eksik|INCOMPLETE|eksik/i);
  await expect(section).not.toContainText('247,80');

  // P5 panelvan
  await page.getByRole('button', { name: /P5 · Küçük ticari araç/ }).click();
  await expect(page.getByLabel('Navlun geliri (EUR)')).toHaveValue('340');
  await expect(section).not.toContainText(/INCOMPLETE/i);

  // P7 zararlı navlun (negatif kâr)
  await page.getByRole('button', { name: /P7 · Zararlı navlun/ }).click();
  await expect(page.getByLabel('Navlun geliri (EUR)')).toHaveValue('2350');
  await expect(section).toContainText('-');
});
