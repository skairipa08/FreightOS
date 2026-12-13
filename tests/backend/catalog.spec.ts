import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { fixtureAccount } from './fixture-account';

test.use({ actionTimeout: 12_000, locale: 'tr-TR', reducedMotion: 'reduce' });
const directory = 'docs/screenshots/sprint-06.5';

async function capture(page: Page, name: string) {
  if (process.env.SPRINT065_SCREENSHOTS !== 'true') return;
  await mkdir(directory, { recursive: true });
  await page.screenshot({ path: join(directory, name + '.png'), fullPage: true, animations: 'disabled' });
}

test('mobil katalog bağlantısı, kaynaklı P02 ve veri kalitesi', async ({ page, baseURL }) => {
  test.setTimeout(100_000);
  const origin = baseURL!;
  await fixtureAccount(page, origin, 'sprint065');
  const created = await page.request.post('/api/v1/organization-management', { headers: { Origin: origin }, data: {
    name: 'Atlas Kurgusal Filo', legalName: 'Atlas Kurgusal Filo', country: 'TR', city: 'Bursa',
    timeZone: 'Europe/Istanbul', locale: 'tr', currency: 'EUR', activities: ['CARRIER'],
  } });
  expect(created.status()).toBe(201);
  const organizationId = String((await created.json()).id);
  const headers = { Origin: origin, 'X-Organization-Id': organizationId };
  const workflow = (view: string) => '/private-workspace?organization=' + organizationId + '&view=' + view;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(workflow('fleet'));
  await page.getByRole('button', { name: 'Yeni araç', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Yeni araç', exact: true });
  await form.locator('select[name="type"]').selectOption('VAN');
  await form.getByText('Araç kataloğu',{exact:true}).click();
  await form.getByRole('combobox',{name:'Marka',exact:true}).selectOption('Ford');
  await form.getByRole('combobox',{name:'Model ailesi'}).selectOption('Transit Courier');
  await form.getByRole('combobox',{name:'Kaynak dönemi'}).selectOption('2024-01');
  await form.getByRole('combobox',{name:'Varyant veya motor'}).selectOption({index:1});
  await form.getByRole('button',{name:'Varyantı araca uygula'}).click();
  await expect(form.locator('input[name="payloadKg"]')).not.toHaveValue('');
  if(process.env.CAPTURE_115==='1')await page.screenshot({path:'docs/screenshots/sprint-11.5/09-van.png'});
  await form.getByRole('combobox',{name:'Marka',exact:true}).selectOption('Toyota');
  await form.getByRole('combobox',{name:'Model ailesi'}).selectOption('Hilux');
  await form.getByRole('combobox',{name:'Varyant veya motor'}).selectOption({index:1});
  await form.getByRole('button',{name:'Varyantı araca uygula'}).click();
  await expect(form.locator('input[name="payloadKg"]')).toHaveValue('');
  await expect(form.locator('select[name="body"]')).toHaveValue('OPEN');
  await expect(form.locator('select[name="powertrain"]')).toHaveValue('HYBRID');
  await expect(form.locator('select[name="energy"]')).toBeDisabled();
  await expect(form.locator('input[name="maxCombinationKg"]')).toHaveCount(1);
  await form.locator('select[name="type"]').selectOption('TRACTOR');
  await form.getByText('Araç kataloğu', { exact: true }).click();
  await form.getByRole('combobox', { name: 'Marka', exact: true }).selectOption('Ford Trucks');
  await form.getByRole('combobox', { name: 'Model ailesi' }).selectOption('F-MAX');
  await form.getByRole('combobox', { name: 'Kaynak dönemi' }).selectOption('2025-02');
  await form.getByRole('combobox', { name: 'Varyant veya motor' }).selectOption({ label: 'F-MAX 510 · Ecotorq GEN2' });
  await form.getByRole('button', { name: 'Varyantı araca uygula' }).click();
  await expect(form.locator('input[name="make"]')).toHaveValue('Ford Trucks');
  await expect(form.locator('input[name="model"]')).toHaveValue('F-MAX 510');
  await capture(page, 'mobile-variant-picker');
  await form.locator('input[name="plate"]').fill('34 TEST 650');
  await form.locator('input[name="plateCountry"]').fill('TR');
  await form.locator('input[name="payloadKg"]').fill('25000');
  await form.getByText('Araç belgesiyle doğrulanan bilgiler', { exact: true }).click();
  await form.locator('input[name="curbKg"]').fill('8000');
  await form.locator('input[name="maxCombinationKg"]').fill('40000');
  await form.getByRole('checkbox', { name: 'Katalog seçimimi ve araç bilgilerini kontrol ettim' }).check();
  const post = page.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith('/api/v1/vehicles'));
  await form.getByRole('button', { name: 'Kaydet', exact: true }).click();
  const vehicleResponse = await post;
  expect(vehicleResponse.status()).toBe(201);
  const vehicle = await vehicleResponse.json();
  expect(vehicle.registeredTechnical.curbKg).toBe(8000);
  expect(vehicle.catalogVariantId).toBeTruthy();
  const detail = page.getByRole('dialog', { name: '34 TEST 650', exact: true });
  await detail.getByText('Katalog teknik bilgisi', { exact: true }).click();
  await expect(detail.getByRole('heading', { name: 'F-MAX 510', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await capture(page, 'mobile-vehicle-detail');
  await page.keyboard.press('Escape');

  const trailerResponse = await page.request.post('/api/v1/vehicles', { headers, data: {
    plate: '34 TEST 651', plateCountry: 'TR', make: 'Kurgusal', model: 'Tenteli', type: 'TRAILER',
    modelYear: null, equipment: 'Tenteli', payloadKg: 25000, volumeM3: null, pallets: null, odometerKm: null,
    status: 'AVAILABLE', registeredTechnical: { curbKg: 7000, trailerKind: 'CURTAINSIDER' },
  } });
  expect(trailerResponse.status()).toBe(201);
  const trailer = await trailerResponse.json();
  const freightResponse = await page.request.post('/api/v1/freight-listings', { headers, data: {
    cargo: 'Kurgusal katalog yükü', originCity: 'Bursa', originCountry: 'TR', destinationCity: 'Lyon', destinationCountry: 'FR',
    pickupDate: '2027-09-15', weightKg: 20000, rateAmount: '3000', currency: 'EUR', distanceKm: 1800,
  } });
  expect(freightResponse.status()).toBe(201);
  const freight = await freightResponse.json();
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto(workflow('finance') + '&financeFreight=' + freight.id);
  const quote = page.locator('form.finance-form');
  await quote.getByRole('combobox', { name: 'Motorlu araç', exact: true }).selectOption(vehicle.id);
  await quote.getByRole('combobox', { name: 'Treyler', exact: true }).selectOption(trailer.id);
  await quote.locator('select[name="mission"]').selectOption('LONG_HAUL');
  const curve = quote.getByRole('combobox', { name: 'Katalog tüketim profili' });
  await curve.selectOption({ label: 'P02 · FreightOS · 0.2 · C' });
  await quote.getByText('Girdiler ve kaynaklar', { exact: true }).click();
  for (const [key, value] of Object.entries({
    loadedKm: '1800', emptyKm: '400', driveHours: '28', waitHours: '0', vehicleDays: '4',
    fuelPrice: '1.50', commission: '5', targetMargin: '15',
  })) await quote.locator('input[name="' + key + '"]').fill(value);
  const computed = page.waitForResponse(response => response.url().endsWith('/api/v1/finance/estimates/calculate'));
  await quote.getByRole('button', { name: 'Hesapla', exact: true }).click();
  const calculation = await computed;
  expect(calculation.status()).toBe(200);
  const result = await calculation.json();
  expect(result.fuelLitres).toBe('634.800000');
  expect(result.profit).toBeNull();
  await expect(page.getByText(/Seçilen araştırma eğrisi/)).toBeVisible();
  await capture(page, 'cpie-catalog-profile');

  await page.goto(workflow('fleet'));
  await page.getByRole('button', { name: 'Kataloğu incele' }).click();
  const browser = page.getByRole('dialog', { name: 'Araç kataloğu' });
  await browser.getByRole('button', { name: 'Tüketim eğrileri' }).click();
  await expect(browser.getByText('Yük ağırlığına göre tüketim', { exact: true })).toBeVisible();
  await capture(page, 'consumption-curves');
  await browser.getByRole('button', { name: 'Veri kalitesi' }).click();
  await expect(browser.getByText('Karantinadaki kayıtlar', { exact: true })).toBeVisible();
  await capture(page, 'catalog-quality-dark');
  const issues = await new AxeBuilder({ page }).include('.catalog-drawer').withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(issues.violations).toEqual([]);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Açık tema', exact: true }).click();
  await page.getByRole('combobox', { name: 'Dil', exact: true }).selectOption('en');
  await page.getByRole('button', { name: 'Browse catalog', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Vehicle catalog' })).toBeVisible();
  expect((await new AxeBuilder({ page }).include('.catalog-drawer').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
  await capture(page, 'catalog-light');
  await page.keyboard.press('Escape');
  await page.getByRole('combobox', { name: 'Language', exact: true }).selectOption('de');
  await page.getByRole('button', { name: 'Katalog ansehen', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Fahrzeugkatalog' })).toBeVisible();
});
