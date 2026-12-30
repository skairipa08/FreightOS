import { randomUUID } from 'node:crypto';

import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { fixtureAccount } from './fixture-account';

const requireApi = createRequire(resolve('apps/api/package.json'));
const { PrismaClient } = requireApi(
  '@prisma/client',
) as typeof import('../../apps/api/node_modules/@prisma/client');

test.use({ locale: 'tr-TR', timezoneId: 'Europe/Istanbul', reducedMotion: 'reduce' });
test('private carrier books a rigid truck with two loads, reloads and executes the manifest', async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(125000);
  const origin = baseURL!;
  const buyer = await browser.newContext({ baseURL: origin, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' });
  const carrier = await buyer.newPage();
  const mobile = await browser.newContext({ baseURL: origin, locale: 'tr-TR', viewport: { width: 390, height: 844 } });
  const db = new PrismaClient();
  const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  async function company(session: Page, name: string, activity: string, enabled = true) {
    const result = await session.request.post('/api/v1/organization-management', {
      headers: { Origin: origin },
      data: {
        name,
        legalName: name,
        country: 'TR',
        city: 'Bursa',
        timeZone: 'Europe/Istanbul',
        locale: 'tr',
        currency: 'EUR',
        activities: [activity],
      },
    });
    expect(result.status()).toBe(201);
    const id = String((await result.json()).id);

    if (enabled) await db.organization.update({ where: { id }, data: { marketplacePilot: true, businessVerifiedAt: new Date() } });
    return id;
  }

  try {
    await fixtureAccount(page, origin, 'sprint115');
    await fixtureAccount(carrier, origin, 'sprint115');
    const shipperId = await company(page, 'Atlas Pilot Gönderici', 'SHIPPER');
    const carrierId = await company(carrier, 'Poyraz Pilot Taşıyıcı', 'CARRIER');

    const send = async (path: string, data: unknown, shipper = false, patch = false) => {
      const session = shipper ? page : carrier;
      const r = await session.request.fetch('/api/v1' + path, {
        method: patch ? 'PATCH' : 'POST',
        headers: { Origin: origin, 'X-Organization-Id': shipper ? shipperId : carrierId },
        data,
      });
      expect(r.status(), path).toBe(patch ? 200 : 201);
      return (await r.json()).id as string;
    };
    const vehicle = await send('/vehicles', {
      plate: 'TEST ' + randomUUID().slice(0, 8),
      plateCountry: 'TR',
      make: 'Test',
      model: 'Box',
      modelYear: null,
      type: 'RIGID',
      equipment: null,
      payloadKg: 1000,
      volumeM3: 10,
      pallets: null,
      odometerKm: null,
      status: 'AVAILABLE',
      registeredTechnical: {
        energy: 'DIESEL',
        maxGrossKg: 3500,
        space: { source: 'Test', body: 'BOX', equipment: [], operatingTareKg: 2000 },
      },
    });
    const driver = await mobile.newPage();
    const workEmail = await fixtureAccount(driver, origin, 'driver');
    await send('/drivers', {
      firstName: 'Kurgusal',
      lastName: 'Sürücü',
      licenseClass: 'B',
      licenseExpires: null,
      status: 'AVAILABLE',
      workEmail,
      workPhone: null,
    });
    const bookingIds: string[] = [];
    for (const i of [0, 1]) {
      const id = randomUUID(),
        kg = i ? 400 : 600;
      const terms = {
        title: 'Koli ' + i,
        originCountry: 'TR',
        originCity: 'Bursa',
        destinationCountry: 'TR',
        destinationCity: 'Gebze',
        pickup: { start: day(4) + 'T07:00:00Z', end: day(4) + 'T10:00:00Z' },
        delivery: { start: day(4) + 'T12:00:00Z', end: day(4) + 'T16:00:00Z' },
        weightKg: kg,
        category: 'Koli',
        description: 'Kurgusal test',
        mode: 'LTL',
        vehicleType: 'RIGID',
        volumeM3: i ? 5 : 4,
        adr: false,
        price: '120',
        currency: 'EUR',
        taxBasis: 'NET',
        deadline: day(3) + 'T12:00:00Z',
        shipment: {
          shared: true,
          lines: [{ quantity: 2, unit: 'CARTON', kg: kg / 2, rotate: false, stackable: false }],
          segregation: 'GENERAL',
          body: 'BOX',
          handling: [],
          pickupMinutes: 10,
          deliveryMinutes: 10,
        },
      };

      const url = '/marketplace/listings/' + id;
      await send('/marketplace/listings', { id, terms }, true);
      await send(url + '/status', { version: 1, status: 'PUBLISHED' }, true, true);
      const bid = await send(url + '/bids', {
        requestKey: randomUUID(),
        listingVersion: 1,
        terms: {
          price: '110',
          currency: 'EUR',
          taxBasis: 'NET',
          vehicleType: 'RIGID',
          pickupAt: day(4) + 'T0' + (8 + i) + ':00:00Z',
          deliveryAt: day(4) + 'T1' + (3 + i) + ':00:00Z',
          validUntil: day(2) + 'T19:00:00Z',
        },
      });
      const key = randomUUID();
      await send('/marketplace/bids/' + bid + '/select', { id: key, version: 1, listingVersion: 1 }, true);
      await send('/marketplace/bookings/' + key + '/confirm', { version: 1, confirm: true }, false, true);
      bookingIds.push(key);
    }
    // Exercise both pages against the real API without creating 51 synthetic bookings.
    const historyPath = '**/api/v1/marketplace/bookings/history?*';
    await page.route(historyPath, route => {
      const url = new URL(route.request().url());
      url.searchParams.set('limit', '1');
      // Move the selected job out of the returned page as the drawer opens.
      if (url.searchParams.get('reference') === bookingIds[1]) url.searchParams.set('page', '2');
      return route.continue({ url: url.href });
    });
    const jobsUrl = '/private-workspace?organization=' + shipperId + '&view=marketJobs';
    await page.goto(jobsUrl);
    const older = page.getByRole('button', { name: 'Daha eski', exact: true });
    await expect(page.getByRole('button', { name: 'Koli 1', exact: true })).toBeVisible();
    await older.click();
    await expect(page.getByRole('button', { name: 'Koli 0', exact: true })).toBeVisible();
    await expect(older).toBeDisabled();
    await page.getByRole('button', { name: 'Daha yeni', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Koli 1', exact: true })).toBeVisible();
    const shifted = page.waitForResponse(res => res.url().includes('reference=' + bookingIds[1]));
    await page.getByRole('button', { name: 'Koli 1', exact: true }).click();
    expect(await (await shifted).json()).toMatchObject({ items: [{ id: bookingIds[0] }], focus: { id: bookingIds[1] } });
    await expect(page.getByRole('dialog', { name: 'Koli 1', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.goto(jobsUrl + '&noticeRef=' + bookingIds[0]);
    await expect(page.getByRole('dialog', { name: 'Koli 0', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Koli 0', exact: true })).toHaveCount(0);
    await page.unroute(historyPath);
    await carrier.setViewportSize({ width: 1440, height: 1020 });
    await carrier.goto('/private-workspace?organization=' + carrierId + '&view=marketJobs');
    const panel = carrier.getByTestId('manifest');
    const click = async (name: string) => panel.getByRole('button', { name, exact: true }).click();
    await panel.getByLabel('Motorlu araç').selectOption(vehicle);
    for (const n of [0, 1]) await panel.getByRole('checkbox', { name: 'Koli ' + n }).check();
    await panel.getByLabel('CPIE · maliyet senaryosu').check();
    const objective = panel.getByLabel('Karşılaştırma hedefi');
    await expect(objective.locator('option')).toHaveText([
      'En yüksek net kâr',
      'Kâr / 24 saat',
      'Ton-km kullanımı',
      'En az boş km',
      'En kısa mesafe',
      'Ağırlıklı puan',
    ]);
    await objective.selectOption('WEIGHTED');
    await expect(panel.locator('[name=w-profit]')).toHaveValue('60');
    await expect(panel.locator('[name=w-emptyKm]')).toHaveValue('40');
    for (const [name, value] of Object.entries({
      unitPrice: '1.6',
      auxiliaryPer100Km: '0',
      otherPerKm: '0.1',
      fixed: '4',
      service: '20',
      source: 'fixture',
    })) {
      await panel.locator(`input[name="${name}"]`).fill(value);
    }
    await panel.getByLabel('Ortak gider dağıtımı').selectOption('PLANNED_TONNE_KM');
    await click('Planı hesapla');
    await expect(panel.locator('.ml-route')).toContainText('Planlanan ton-km');
    await expect(panel.locator('li')).toHaveCount(4);
    await click('Ek yük ara');
    await expect(panel).toContainText('Yol ve maliyet doğrulanmadı');
    await carrier.reload();
    await expect(panel).toContainText(/Son tarama .* · [0-9]+ ilan · [0-9]+ sıra/);
    await expect(panel).not.toContainText('Yol ve maliyet doğrulanmadı');
    await expect(panel.locator('li')).toHaveCount(4);
    await panel.getByText('İlk iş ile karşılaştır').click();
    await expect(panel).toContainText('sıralanır · Ağırlıklı puan');
    await click('Karayolu ve geçişleri kontrol et');
    await expect(panel).toContainText('Harita verisi yok');
    if (process.env.CAPTURE_115 === '1')
      await panel.screenshot({
        path: 'docs/screenshots/sprint-11.5/10-private-rigid.png',
        animations: 'disabled',
      });
    const axe = await new AxeBuilder({ page: carrier })
      .include('[data-testid="manifest"]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect.soft(axe.violations.map((v) => v.id)).toEqual([]);
    await click('Kapasite ayır');
    await panel.getByLabel('Rota, süre ve yükleme kontrol notu').fill('Kurgusal kontrol');
    await click('Planı onayla');
    await expect(panel.getByText('Sefere çıkar')).toBeVisible();
    await carrier.reload();
    await expect(panel.getByText('Gönderi belgeleri ve takip')).toBeVisible();
    await panel.getByText('Gönderi belgeleri ve takip').click();
    await panel.getByRole('button', { name: 'CMR taslağı oluştur' }).first().click();
    await expect(panel).toContainText('Geçersiz taslak');
    await panel
      .getByRole('button', { name: /Takip bağlantısı/ })
      .first()
      .click();
    await expect(panel.locator('code')).toContainText('/track#token=');
    await click('İptal et');
    await expect(panel.locator('code')).toHaveCount(0);
    await click('Sefere çıkar');
    await expect(panel.getByRole('button', { name: 'Alımı kaydet' })).toBeVisible();

    const user = await db.user.findUniqueOrThrow({ where: { email: workEmail } });
    await db.organizationMembership.create({ data: { userId: user.id, organizationId: carrierId, role: 'VIEWER' } });
    const binding = await carrier.request.patch('/api/v1/organization-management/team/' + user.id, {
      headers: { Origin: origin, 'X-Organization-Id': carrierId },
      data: { role: 'DRIVER' },
    });
    expect(binding.status()).toBe(200);
    await driver.goto('/private-workspace?organization=' + carrierId + '&view=finance');
    const stops = driver.locator('.ml-panel');
    await expect(stops.getByRole('heading', { name: 'Duraklarım' })).toBeVisible();
    await expect(stops.locator('.ml-route li')).toHaveCount(4);
    await expect(stops.getByRole('button', { name: 'Alımı onayla' })).toBeVisible();
    for (const width of [390, 1440]) {
      await driver.setViewportSize({ width, height: 844 });
      await expect(stops.locator('[aria-current="step"]')).toContainText('Bursa');
      expect(await driver.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
      await test.info().attach('driver-stops-' + width, { body: await driver.screenshot(), contentType: 'image/png' });
    }
    await click('Alımı kaydet');
    await expect(panel.locator('.ml-event')).toContainText('600 kg');
    await click('Alımı kaydet');
    await carrier.setViewportSize({ width: 390, height: 844 });
    // The second pickup replaces the route panel. Wait for the delivery state before opening it.
    await expect(panel.getByRole('button', { name: 'Teslimi kaydet', exact: true })).toBeVisible();
    const reorder = panel.locator('.ml-reorder');
    await expect(reorder.locator('select')).toBeEnabled();
    await reorder.locator('summary').click();
    await reorder.locator('select').selectOption({ index: 2 });
    await click('Yeni sırayı göster');
    await reorder.locator('input').fill('Test slot agreement');
    await click('Yeni sırayı onayla');
    await expect(panel.locator('.ml-event')).toContainText('Koli 1');
    const remaining = panel.locator('.ml-recheck');
    await remaining.locator('summary').click();
    for (const [name, value] of Object.entries({
      country: 'TR',
      city: 'Bursa',
      address: 'Test depot',
      departure: day(4) + 'T10:00',
    }))
      await remaining.locator('[name=' + name + ']').fill(value);
    await click('Yolu yeniden hesapla');
    await expect(remaining).toContainText('Harita verisi yok');
    await expect(remaining).toContainText('Veri yok');
    await carrier.reload();
    await expect(remaining).toContainText('Bursa');
    for (const i of [0, 1]) {
      await panel.locator('.ml-event summary').first().click();
      const pod = panel.getByTestId('epod-panel');
      await pod.locator('[name=recipientName]').fill('Test ' + i);
      await pod.locator('.epod-submit-bar button').click();
      await click('Teslimi kaydet');
      if (!i) {
        await expect(panel.locator('.ml-event')).toContainText('600 kg');
        const response = await page.request.get('/api/v1/marketplace/bookings?limit=2', {
          headers: { Origin: origin, 'X-Organization-Id': shipperId },
        });
        const progress = await response.json();
        expect(progress[1]).not.toHaveProperty('feedback');
        const performance = await carrier.request.get('/api/v1/marketplace/bookings/performance', {
          headers: { Origin: origin, 'X-Organization-Id': carrierId },
        });
        expect(await performance.json()).toMatchObject({ bookings: 2, onTime: 1, late: 0, cancelled: 0, score: null });
        expect(progress).toMatchObject([
          { id: bookingIds[1], transportStatus: 'DELIVERED', feedback: { sent: null, received: null } },
          { id: bookingIds[0], transportStatus: 'IN_TRANSIT' },
        ]);
      }
    }
    await click('Seferi bitir');
    await expect(panel.locator('.ml-route header')).toContainText('Tamamlandı');
  } finally {
    await db.$disconnect();
    await mobile.close();
    await buyer.close();
  }
});
