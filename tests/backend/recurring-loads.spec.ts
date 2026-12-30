import { expect, test } from '@playwright/test';
import { fixtureAccount } from './fixture-account';

test('a bounded daily lane generates once and needs explicit draft approval', async ({ page, baseURL }) => {
  await fixtureAccount(page, baseURL!, 'recurring');
  const org = await page.request.post('/api/v1/organization-management', {
    headers: { Origin: baseURL! },
    data: { name: 'Scheduled Freight', legalName: 'Scheduled Freight', country: 'TR', city: 'Bursa',
      currency: 'TRY', locale: 'tr', timeZone: 'Europe/Istanbul', activities: ['SHIPPER'] },
  });
  expect(org.status()).toBe(201);
  await page.goto('/private-workspace/operasyon');
  await expect(page.locator('#org-select')).toHaveValue((await org.json()).id);
  const form = page.getByRole('form', { name: 'Düzenli taşıma' });
  await form.getByLabel('Şablon türü').selectOption('LOAD');
  for (const [field, value] of Object.entries({
    'Başlık': 'Bursa Pilot', 'Çıkış şehri': 'Bursa', 'Varış şehri': 'Ankara',
    'Çıkış ülkesi': 'TR', 'Varış ülkesi': 'TR', 'Yük türü': 'Palet', 'Ağırlık': '2800',
  })) await form.getByPlaceholder(field).fill(value);
  const now = Date.now();
  const date = (days: number) => new Date(now + days * 86400000).toISOString().slice(0, 10);
  await form.getByLabel('Tekrar sıklığı').selectOption('MONTHLY');
  await form.getByLabel('İlk yükleme').fill('2030-01-31');
  await expect(form.getByRole('status')).toContainText('aylar atlanır');
  await form.getByLabel('Tekrar sıklığı').selectOption('DAILY');
  await expect(form.getByRole('status')).toHaveCount(0);
  await form.getByLabel('İlk yükleme').fill(date(2));
  await form.getByLabel('Son tarih').fill(date(4));
  await form.getByLabel('Yükleme saati').fill('09:30');
  await form.getByRole('button', { name: 'Şablon Oluştur' }).click();
  const generate = page.getByRole('button', { name: 'Üret', exact: true });
  for (const expected of [3, 0]) {
    const result = page.waitForResponse(res => res.url().endsWith('/generate'));
    await generate.click();
    const data = await (await result).json();
    expect(data.createdCount).toBe(expected);
    if (expected) expect(data.items.map((item: { localDate: string }) => item.localDate).sort()).toEqual([date(2), date(3), date(4)]);
    await expect(page.getByText(expected + ' oluşum üretildi', { exact: false })).toBeVisible();
  }
  const approvals = page.getByRole('button', { name: 'Taslak Onayla' });
  await expect(approvals).toHaveCount(3);
  await expect(approvals.first()).toBeDisabled();
  await page.getByPlaceholder('Navlun TRY').fill('2750');
  const approved = page.waitForResponse(res => res.url().endsWith('/approve-freight'));
  await approvals.first().click();
  expect(await (await approved).json()).toMatchObject({ freightStatus: 'DRAFT' });
  await expect(approvals).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'CPIE ile Yayınla' })).toBeDisabled();
});
