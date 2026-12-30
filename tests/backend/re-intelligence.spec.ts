import { expect, test } from '@playwright/test';
import { fixtureAccount } from './fixture-account';

test('Akıllı Finans: yakıt kalibrasyonu (40.00 L/100km), filo projeksiyonu, CSV sefer karşılaştırma ve kalıcı kayıt', async ({ page, baseURL }) => {
  await fixtureAccount(page, baseURL!, 're-final');
  const orgRes = await page.request.post('/api/v1/organization-management', {
    headers: { Origin: baseURL! },
    data: {
      name: 'RE E2E Lojistik',
      legalName: 'RE E2E Lojistik A.Ş.',
      country: 'TR',
      city: 'Bursa',
      timeZone: 'Europe/Istanbul',
      locale: 'tr',
      currency: 'TRY',
      activities: ['CARRIER'],
    },
  });
  expect(orgRes.status()).toBe(201);
  const orgId = (await orgRes.json()).id as string;

  const vehRes = await page.request.post('/api/v1/vehicles', {
    headers: { Origin: baseURL!, 'X-Organization-Id': orgId },
    data: {
      plate: '34REE2E1', plateCountry: 'TR', make: 'Ford', model: 'F-MAX', type: 'TRACTOR',
      status: 'AVAILABLE', equipment: 'CURTAINSIDER', payloadKg: 24000, modelYear: null, volumeM3: null, pallets: 33, odometerKm: null,
    },
  });
  expect(vehRes.status()).toBe(201);

  await page.goto('/private-workspace?organization=' + orgId + '&view=finance');
  const main = page.getByRole('main');
  await main.getByRole('navigation', { name: 'Finans' }).getByRole('button', { name: 'Akıllı Finans', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Tasarruf Radarı/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Müşteri Kârlılığı/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Kanıtlı Operasyonel Aksiyon Asistanı/ })).toBeVisible();

  // 1. Actual fuel calibration: 10000 -> 10400 (100L partial) -> 11000 (300L full) => 40.00 L/100km
  await page.getByRole('button', { name: 'Kalibre Et', exact: true }).click();
  await expect(page.getByText('40.00 L/100km')).toBeVisible();
  await expect(page.getByText('400 L · 1000 km', { exact: true })).toBeVisible();

  // 2. CSV dispatch import: invalid CSV blocks compare -> valid CSV compares & persists across reload
  const fileInput = page.getByLabel('CSV sefer planı dosyası');
  await fileInput.setInputFiles({
    name: 'invalid.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('orderId,customerId\nONLY_TWO_COLS,BAD\n'),
  });
  await expect(page.getByText(/eksik sütun/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Planları Karşılaştır', exact: true })).toBeDisabled();

  await fileInput.setInputFiles({
    name: 'valid.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'orderId,customerId,weightKg,pallets,equipment,coldChain,revenue,origEmptyKm,propEmptyKm,loadedKm,minutes,fuelLitres,tollAmount\n'
      + 'ORD-E2E-1,CUST-E2E,12000,18,CURTAINSIDER,false,25000,80,25,350,240,120,1200\n',
    ),
  });
  await expect(page.getByText('Doğrulanan önizleme satırı:')).toBeVisible();
  await page.getByLabel(/Yakıt Fiyatı/).fill('48.00');
  await page.getByLabel(/Sürücü Maliyeti/).fill('300.00');
  await page.getByRole('button', { name: 'Planları Karşılaştır', exact: true }).click();
  await expect(page.getByText('Atanamayan')).toBeVisible();

  await page.getByRole('button', { name: 'Karşılaştırmayı Kaydet', exact: true }).click();
  const savedBanner = page.getByText(/Kayıtlı karşılaştırma kimliği:/);
  await expect(savedBanner).toBeVisible();
  const savedText = await savedBanner.innerText();
  const exactSnapId = savedText.split(':').at(-1)?.trim() ?? '';
  expect(exactSnapId.length).toBeGreaterThan(3);
  await expect(page.getByRole('heading', { name: /Kayıtlı Karşılaştırmalar/ })).toBeVisible();

  // 3. Twelve-month forecast scenarios
  await page.getByRole('button', { name: 'Senaryoları Hesapla', exact: true }).click();
  await expect(page.getByRole('cell', { name: 'Düşük', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Yüksek', exact: true })).toBeVisible();

  // 4. Reload verifies exact saved comparison ID survives in PostgreSQL
  await page.reload();
  await main.getByRole('navigation', { name: 'Finans' }).getByRole('button', { name: 'Akıllı Finans', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Kayıtlı Karşılaştırmalar/ })).toBeVisible();
  await expect(page.getByRole('cell', { name: exactSnapId })).toBeVisible();
  await page.screenshot({ path: '.artifacts/re-final/akilli-finans-e2e.png', fullPage: true });
});
