import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { fixtureAccount } from './fixture-account';

test.use({ actionTimeout: 12_000, locale: 'tr-TR', timezoneId: 'America/New_York', reducedMotion: 'reduce' });

const directory = 'docs/screenshots/sprint-05';
async function capture(page: Page, name: string) {
  if (process.env.SPRINT05_SCREENSHOTS !== 'true') return;
  await mkdir(directory, { recursive: true });
  await page.screenshot({ path: join(directory, name + '.png'), fullPage: true, animations: 'disabled' });
}

test('tarayıcıda yükten tamamlanmış sefere, mobil görünüm ve şirket önbelleği', async ({ page, baseURL, browser }) => {
  test.setTimeout(95_000);
  const origin = baseURL!;
  await page.setViewportSize({ width: 1440, height: 960 });
  await fixtureAccount(page, origin);
  async function company(name: string) {
    const result = await page.request.post('/api/v1/organization-management', {
      headers: { Origin: origin },
      data: { name, legalName: name, country: 'TR', city: 'Bursa', timeZone: 'Europe/Istanbul',
        locale: 'tr', currency: 'EUR', activities: ['CARRIER'] },
    });
    expect(result.status()).toBe(201);
    return String((await result.json()).id);
  }
  const alpha = await company('Atlas Test Taşımacılık');
  const beta = await company('Poyraz Test Dağıtım');
  const headers = { Origin: origin, 'X-Organization-Id': alpha };
  const freight = await page.request.post('/api/v1/freight-listings', { headers, data: {
    cargo: 'Test endüstriyel paletleri', originCity: 'Bursa', originCountry: 'TR', destinationCity: 'Lyon',
    destinationCountry: 'FR', pickupDate: '2027-05-12', weightKg: 14500, rateAmount: '1700.00', currency: 'EUR',
  } });
  expect(freight.status()).toBe(201);
  const freightId = String((await freight.json()).id);

  await page.goto('/private-workspace?organization=' + alpha);
  const nav = page.getByRole('navigation');
  const open = (name: string) => nav.getByRole('button', { name, exact: true }).click();
  const org = page.getByRole('combobox', { name: 'Organizasyon', exact: true });
  await expect(org).toHaveValue(alpha);
  await open('Filo');
  const newVehicle = page.getByRole('button', { name: 'Yeni araç', exact: true });
  await newVehicle.press('Enter');
  const vehicleForm = page.getByRole('dialog', { name: 'Yeni araç' });
  await expect(vehicleForm).toBeVisible();
  for (const [label, value] of Object.entries({
    'Plaka': '34 AT 0520', 'Plaka ülkesi': 'TR', 'Marka': 'Atlas Test', 'Model': 'Rijit 18',
    'Model yılı': '2024', 'Kasa / ekipman': 'Kapalı kasa', 'Yük kapasitesi (kg)': '18400',
    'Hacim (m³)': '45', 'Palet kapasitesi': '20', 'Kilometre (km)': '122500',
  })) await vehicleForm.getByLabel(label, { exact: true }).fill(value);
  await capture(page, 'new-vehicle');
  const createVehicle = page.waitForResponse(response => response.url().endsWith('/api/v1/vehicles') && response.request().method() === 'POST');
  await vehicleForm.getByRole('button', { name: 'Kaydet' }).click();
  const vehicleResponse = await createVehicle;
  expect(vehicleResponse.status()).toBe(201);
  const vehicleId = String((await vehicleResponse.json()).id);
  const vehicleDetail = page.getByRole('dialog', { name: '34 AT 0520' });
  await expect(vehicleDetail.getByRole('heading', { name: 'Kilometre geçmişi' })).toBeVisible();
  await expect(vehicleDetail.getByText(/122.500 km/)).toBeVisible();
  await capture(page, 'vehicle-detail');
  await page.keyboard.press('Escape');
  await expect(vehicleDetail).toHaveCount(0);

  for (const item of [
    { plate: '16 AT 0516', type: 'VAN', make: 'Atlas Test', model: 'Dağıtım', status: 'MAINTENANCE', payloadKg: 1250, odometerKm: 32000 },
    { plate: '34 AT 0542', type: 'TRAILER', make: 'Poyraz Test', model: 'Kapalı Treyler', status: 'AVAILABLE', payloadKg: 24000, odometerKm: null },
  ]) {
    const result = await page.request.post('/api/v1/vehicles', { headers, data: {
      ...item, plateCountry: 'TR', modelYear: 2025, equipment: null, volumeM3: null, pallets: null,
    } });
    expect(result.status()).toBe(201);
  }
  await page.reload();
  await expect(page.getByRole('row').filter({ hasText: '34 AT 0520' })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'Bakımda' })).toBeVisible();
  await expect(page.locator('.private-metrics strong')).toHaveText(['3', '2', '0', '1']);
  await expect(page.locator('.operations-capacity strong')).toHaveText([/18\.400\s*kg/, '0']);
  await capture(page, 'fleet-dashboard');
  if (process.env.SPRINT05_SCREENSHOTS === 'true') {
    await page.getByRole('table', { name: 'Araçlar' }).screenshot({ path: join(directory, 'vehicle-list.png'), animations: 'disabled' });
  }
  await page.getByRole('button', { name: 'Açık tema', exact: true }).click();
  expect((await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
  await capture(page, 'fleet-light');
  await page.getByRole('button', { name: 'Koyu tema', exact: true }).click();
  await capture(page, 'fleet-dark');

  await open('Sürücüler');
  await page.getByRole('button', { name: 'Yeni sürücü' }).click();
  const driverForm = page.getByRole('dialog', { name: 'Yeni sürücü' });
  await driverForm.getByLabel('Ad', { exact: true }).fill('Deniz');
  await driverForm.getByLabel('Soyad', { exact: true }).fill('Test');
  await driverForm.getByLabel('Ehliyet sınıfı').fill('CE');
  await driverForm.getByLabel('Ehliyet geçerlilik tarihi').fill('2030-01-02');
  const createDriver = page.waitForResponse(response => response.url().endsWith('/api/v1/drivers') && response.request().method() === 'POST');
  await driverForm.getByRole('button', { name: 'Kaydet' }).click();
  const driverResponse = await createDriver;
  expect(driverResponse.status()).toBe(201);
  const driverId = String((await driverResponse.json()).id);
  const driverDetail = page.getByRole('dialog', { name: 'Deniz Test' });
  await expect(driverDetail.getByRole('heading', { name: 'Sefer atamaları' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('row').filter({ hasText: 'Deniz Test' })).toBeVisible();
  await capture(page, 'driver-list');

  await open('Seferler');
  await page.getByRole('button', { name: 'Yeni sefer' }).click();
  const editor = page.getByRole('dialog', { name: 'Yeni sefer' });
  await editor.getByRole('combobox', { name: 'Yük kaydı', exact: true }).selectOption(freightId);
  await editor.getByLabel('Planlanan yükleme', { exact: true }).fill('2027-05-12T07:30');
  await editor.getByLabel('Planlanan teslimat', { exact: true }).fill('2027-05-12T18:00');
  await capture(page, 'trip-wizard');
  await editor.getByRole('button', { name: 'Devam et', exact: true }).click();
  await editor.getByRole('combobox', { name: 'Motorlu araç', exact: true }).selectOption(vehicleId);
  await editor.getByRole('combobox', { name: 'Sürücü', exact: true }).selectOption(driverId);
  await editor.getByLabel('Operasyon notu').fill('Kurgusal terminal teslimatı');
  await capture(page, 'trip-assignments');
  await editor.getByRole('button', { name: 'Atamaları kontrol et' }).click();
  await expect(editor.getByText('Yük gereksinimi veya araç ekipmanı eksik. Ekipmanı kontrol edin.')).toBeVisible();
  await capture(page, 'trip-review');
  const createTrip = page.waitForResponse(response => response.url().endsWith('/api/v1/trips') && response.request().method() === 'POST');
  await editor.getByRole('button', { name: 'Seferi oluştur' }).click();
  const tripResponse = await createTrip;
  expect(tripResponse.status()).toBe(201);
  const { id, reference, plannedPickup } = await tripResponse.json();
  expect(plannedPickup).toBe('2027-05-12T04:30:00.000Z');
  const tripDetail = page.getByRole('dialog', { name: reference });
  await expect(tripDetail.getByText('Kurgusal terminal teslimatı')).toBeVisible();
  await capture(page, 'trip-detail');
  await page.keyboard.press('Escape');

  await open('Planlama');
  await page.getByLabel('Planlama tarihi').fill('2027-05-12');
  await expect(page.locator('.planning-day').getByText('Bursa → Lyon')).toBeVisible();
  await capture(page, 'planning-week');
  await page.getByRole('button', { name: 'Gün', exact: true }).click();
  await expect(page.locator('.planning-day')).toHaveCount(1);
  await expect(page.locator('.planning-day').getByText(/07:30/)).toBeVisible();
  await capture(page, 'planning-day');

  await open('Sürücüler');
  await page.getByRole('row').filter({ hasText: 'Deniz Test' }).getByRole('button', { name: 'Detaylar' }).click();
  await expect(driverDetail.getByText(reference)).toBeVisible();
  await capture(page, 'driver-detail');
  await page.keyboard.press('Escape');

  await open('Seferler');
  await page.getByRole('row').filter({ hasText: reference }).getByRole('button', { name: 'Detaylar' }).click();
  const issued = await page.request.post('/api/v1/driver-portal/links', {
    headers, data: { tripId: id, maxExchanges: 1, sendSmsSandbox: false },
  });
  expect(issued.status()).toBe(201);
  const { portalPath, link } = await issued.json();
  const mobile = await browser.newPage({ baseURL: origin, viewport: { width: 390, height: 844 } });
  try {
    await mobile.goto(portalPath);
    for (const [state, km] of [['LOADING', '122510'], ['IN_TRANSIT', ''], ['DELIVERED', '125450'], ['COMPLETED', '']] as const) {
      await tripDetail.getByRole('combobox', { name: 'Durum', exact: true }).selectOption(state);
      if (km) await tripDetail.locator('input[name="km"]').fill(km);
      const transition = page.waitForResponse(response => response.url().endsWith('/trips/' + id + '/status'));
      await tripDetail.getByRole('button', { name: 'Durumu güncelle' }).click();
      expect((await transition).status()).toBe(200);
      if (state === 'LOADING' || state === 'IN_TRANSIT') {
        for (const name of state === 'LOADING' ? ['Yükleme noktasına vardım', 'Yükleme tamamlandı'] : ['Yola çıktım', 'Teslimat noktasına vardım']) {
          await mobile.getByRole('button', { name, exact: true }).click();
          await expect(mobile.getByRole('button', { name: '✓ ' + name, exact: true })).toBeVisible();
        }
        if (state === 'IN_TRANSIT') {
          await mobile.getByPlaceholder('Örn. Mehmet Kaya').fill('Pilot Recipient');
          await mobile.getByRole('button', { name: 'Teslimatı Tamamla ve Kanıtı Kaydet' }).click();
          await expect(mobile.getByText('Teslimat tamamlandı', { exact: true })).toBeVisible();
          await expect(mobile.getByText('Kayıtlı Hareketler (5)')).toBeVisible();
          await expect(mobile.getByText(/dk bekleme/)).toHaveCount(2);
        }
      }
      if (state === 'IN_TRANSIT' || state === 'COMPLETED') {
        const fleet = await page.request.get('/api/v1/vehicles', { headers });
        expect(fleet.status()).toBe(200);
        const running = state === 'IN_TRANSIT';
        expect((await fleet.json()).metrics).toMatchObject({
          total: 3, available: running ? 1 : 2, maintenance: 1, onTrip: running ? 1 : 0,
          knownPayloadKg: running ? null : 18400, unknownPayloadCount: 0,
        });
      }
    }
  } finally {
    try {
      const revoked = await page.request.post('/api/v1/driver-portal/links/' + link.id + '/revoke', { headers });
      expect(await revoked.json()).toMatchObject({ status: 'REVOKED' });
    } finally {
      await mobile.close();
    }
  }
  await expect(tripDetail.getByText('Tamamlandı', { exact: true })).toBeVisible();
  await capture(page, 'trip-completed');
  await page.keyboard.press('Escape');
  await expect(tripDetail).toHaveCount(0);

  await open('Genel bakış');
  await expect(page.getByRole('heading', { name: 'Son tamamlanan seferler' })).toBeVisible();
  await expect(page.locator('.overview-trip-list').getByText('Deniz Test', { exact: false })).toBeVisible();
  await expect(page.locator('.operations-overview-metrics').getByText('Devam eden sefer')).toBeVisible();
  await capture(page, 'operations-overview');
  const metrics = await page.request.get('/api/v1/trips/overview', { headers });
  expect(await metrics.json()).toMatchObject({ activeFreight: 1, totalVehicles: 3, availableVehicles: 2,
    motorVehicles: 2, totalTrailers: 1, availableMotorVehicles: 1,
    runningVehicles: 0, availableDrivers: 1, plannedTrips: 0, runningTrips: 0, recentCompleted: [{ id }] });

  await open('Filo');
  await expect(page.getByRole('row').filter({ hasText: '34 AT 0520' })).toBeVisible();
  await org.selectOption(beta);
  await expect(page.getByText('Bu görünümde kayıt bulunamadı.')).toBeVisible();
  await expect(page.getByText('34 AT 0520', { exact: true })).toHaveCount(0);
  const denied = await page.request.get('/api/v1/trips/' + id, { headers: { 'X-Organization-Id': beta } });
  expect(denied.status()).toBe(404);
  await org.selectOption(alpha);
  await expect(page.getByRole('row').filter({ hasText: '34 AT 0520' })).toBeVisible();

  await page.getByRole('combobox', { name: 'Dil', exact: true }).selectOption('de');
  await expect(page.getByRole('heading', { name: 'Fuhrpark', exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Sprache', exact: true }).selectOption('en');
  await expect(page.getByRole('heading', { name: 'Fleet', exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Language', exact: true }).selectOption('tr');

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expect(page.locator('.operation-cards').getByText('34 AT 0520', { exact: false })).toBeVisible();
  await capture(page, 'fleet-mobile');
  const menu = page.getByRole('button', { name: 'Çalışma alanı menüsü', exact: true });
  await menu.press('Enter');
  await expect(nav.getByRole('button', { name: 'Seferler', exact: true })).toBeVisible();
  await open('Seferler');
  await expect(menu).toBeFocused();
  await expect(page.locator('.operation-cards').getByText(reference)).toBeVisible();
  await capture(page, 'trips-mobile');
  await page.locator('.operation-cards').getByRole('button', { name: 'Detaylar' }).press('Enter');
  await expect(tripDetail).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expect(tripDetail).toHaveCSS('opacity', '1');
  expect((await new AxeBuilder({ page }).include('[role="dialog"]').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
  await capture(page, 'trip-detail-mobile');
  await page.keyboard.press('Escape');
  await expect(page.locator('.operation-cards').getByRole('button', { name: 'Detaylar' })).toBeFocused();
});
