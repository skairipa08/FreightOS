import { expect, test } from '@playwright/test';

test('C1–C6 konsolidasyon demo senaryoları: uygunluk, sert red, canlı kapasite değişimi ve sıfırlama', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('freightos-account-language', 'tr'));
  await page.goto('/app/jobs');
  const summary = page.locator('summary', { hasText: 'Konsolidasyon demo senaryoları' });
  await expect(summary).toBeVisible();
  await summary.click();

  const panel = page.locator('section[aria-label="Konsolidasyon demo senaryoları"]');

  // C1 uyumlu küçük yükler -> UYGUN, 850 kg, 350 kg kalan
  await panel.getByRole('button', { name: /C1 · Uyumlu küçük yükler/ }).click();
  await expect(panel).toContainText('UYGUN');
  await expect(panel).toContainText('850 kg');
  await expect(panel).toContainText('350 kg');

  // C3 kapasite aşımı -> RED, PAYLOAD
  await panel.getByRole('button', { name: /C3 · Kapasite aşımı/ }).click();
  await expect(panel).toContainText('RED');
  await expect(panel).toContainText('PAYLOAD');

  // Araç kapasitesini 1200 -> 2000 kg yükselt -> canlı olarak UYGUN'a döner (500 kg kalan)
  await panel.getByLabel('Araç kapasitesi (kg)').fill('2000');
  await expect(panel).toContainText('UYGUN');
  await expect(panel).toContainText('500 kg');

  // Profile sıfırla -> tekrar RED ve PAYLOAD
  await panel.getByRole('button', { name: 'Profile sıfırla' }).click();
  await expect(panel).toContainText('RED');
  await expect(panel).toContainText('PAYLOAD');

  // C5 özel FTL çakışması -> EXCLUSIVE
  await panel.getByRole('button', { name: /C5 · Özel yük/ }).click();
  await expect(panel).toContainText('EXCLUSIVE');

  // C6 ADR kısıt -> ADR_SPECIALIST
  await panel.getByRole('button', { name: /C6 · Karma araç \/ ADR/ }).click();
  await expect(panel).toContainText('ADR_SPECIALIST');
});
