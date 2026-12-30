import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { fixtureAccount } from './fixture-account';

const requireApi = createRequire(resolve('apps/api/package.json'));
const { PrismaClient } = requireApi('@prisma/client') as typeof import('../../apps/api/node_modules/@prisma/client');
const directory = 'docs/screenshots/sprint-07';
test.use({ locale: 'tr-TR', timezoneId: 'Europe/Istanbul', reducedMotion: 'reduce' });

async function capture(page: Page, name: string) {
  if (process.env.SPRINT07_SCREENSHOTS !== 'true') return;
  await mkdir(directory, { recursive: true });
  await page.screenshot({ path: join(directory, name + '.png'), animations: 'disabled', fullPage: name === 'pazaryeri-mobil' });
}

test('pilot yükü iki gerçek hesapta açar ve özel bilgiler şirket değişiminden sonra görünmez', async ({ page, browser, baseURL }) => {
  test.setTimeout(140_000);
  const origin = baseURL!;
  const buyer = await browser.newContext({ baseURL: origin, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', reducedMotion: 'reduce' });
  const carrier = await buyer.newPage();
  carrier.setDefaultTimeout(12_000);
  const db = new PrismaClient();
  const orgs: string[] = [];

  async function company(session: Page, name: string, activity: string, enabled = true) {
    const result = await session.request.post('/api/v1/organization-management', {
      headers: { Origin: origin },
      data: { name, legalName: name, country: 'TR', city: 'Bursa', timeZone: 'Europe/Istanbul',
        locale: 'tr', currency: 'EUR', activities: [activity] },
    });
    expect(result.status()).toBe(201);
    const id = String((await result.json()).id);
    orgs.push(id);
    if (enabled) await db.organization.update({ where: { id }, data: { marketplacePilot: true, businessVerifiedAt: new Date() } });
    return id;
  }

  try {
    await fixtureAccount(page, origin, 'sprint07');
    await fixtureAccount(carrier, origin, 'sprint07');
    const shipperId = await company(page, 'Atlas Pilot Gönderici', 'SHIPPER');
    const carrierId = await company(carrier, 'Poyraz Pilot Taşıyıcı', 'CARRIER');
    const blockedId = await company(carrier, 'Pilot Dışı Şirket', 'CARRIER', false);
    const headers = (id: string) => ({ Origin: origin, 'X-Organization-Id': id });
    const endpoint = '/api/v1/marketplace/listings';
    const id = randomUUID();
    const at = (days: number) => new Date(Math.floor(Date.now() / 60000) * 60000 + days * 86400000).toISOString();
    const terms = {
      title: 'Bursa–Lyon test sevkiyatı',
      borderCrossing: 'Kapıkule',
      originCountry: 'TR', originCity: 'Bursa', destinationCountry: 'FR', destinationCity: 'Lyon',
      category: 'Endüstriyel yük', description: 'Kurgusal palet sevkiyatı', weightKg: 12000, mode: 'FTL', vehicleType: 'RIGID',
      currency: 'EUR', taxBasis: 'NET', price: '1750.00', pickup: { start: at(4), end: at(5) },
      delivery: { start: at(6), end: at(7) }, deadline: at(3), originAddress: 'Yalnızca iş ortaklarına açık kurgusal adres',
    };
    expect((await page.request.post(endpoint, { headers: headers(shipperId), data: { id, terms } })).status()).toBe(201);
    expect((await carrier.request.get(endpoint + '/' + id, { headers: headers(carrierId) })).status()).toBe(404);
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto('/private-workspace?organization=' + shipperId + '&view=marketListings');
    await page.getByRole('button', { name: 'Yeni ilan', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await capture(page, 'ilan-olusturma');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: terms.title, exact: true }).click();
    const shipperDetail = page.getByRole('dialog', { name: terms.title });
    await shipperDetail.getByRole('button', { name: 'Yayımla', exact: true }).click();
    await expect(shipperDetail.getByRole('button', { name: 'Duraklat', exact: true })).toBeVisible();

    await carrier.setViewportSize({ width: 1440, height: 960 });
    await carrier.goto('/private-workspace?organization=' + carrierId + '&view=market');
    const listing = carrier.getByRole('button', { name: terms.title, exact: true });
    await expect(listing).toBeVisible();
    const filters = carrier.getByText('Diğer filtreler', { exact: true });
    await filters.click();
    const fields = {
      originCity: terms.originCity, destinationCity: terms.destinationCity, pickupOn: terms.pickup.start.slice(0, 10),
      category: terms.category, currency: terms.currency, maxWeight: String(terms.weightKg), minPrice: '1750',
    };
    for (const [name, value] of Object.entries(fields)) await carrier.locator('input[name="' + name + '"]').fill(value);
    const vehicleFilter = carrier.locator('select[name="vehicleType"]');
    for (const type of ['TRACTOR', 'RIGID']) {
      await vehicleFilter.selectOption(type);
      const response = carrier.waitForResponse(res => res.url().includes(endpoint + '?')
        && new URL(res.url()).searchParams.get('vehicleType') === type);
      await carrier.locator('input[name="originCity"]').press('Enter');
      const result = await response;
      expect(result.status()).toBe(200);
      const query = new URL(result.url()).searchParams;
      for (const [name, value] of Object.entries(fields)) expect(query.get(name)).toBe(value);
      if (type === 'TRACTOR') await expect(listing).toHaveCount(0);
      else await expect(listing).toBeVisible();
    }
    await filters.click();
    await capture(carrier, 'pazaryeri-masaustu');
    await capture(carrier, 'koyu-tema');
    await listing.click();
    const detail = carrier.getByRole('dialog', { name: terms.title });
    await expect(detail.getByText(terms.originAddress)).toHaveCount(0);
    await expect(detail.getByText(/Uluslararası.*TR → FR.*Kapıkule/)).toBeVisible();
    await expect(detail.getByText('Kurgusal palet sevkiyatı')).toBeVisible();
    await capture(carrier, 'ilan-detayi');
    await carrier.keyboard.press('Escape');

    const accessibility = await new AxeBuilder({ page: carrier }).include('main').withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
    expect(accessibility.violations).toEqual([]);
    await carrier.getByRole('button', { name: 'Açık tema' }).click();
    await expect(carrier.locator('.private-app')).toHaveClass(/\blight\b/);
    await capture(carrier, 'acik-tema');
    await carrier.setViewportSize({ width: 390, height: 844 });
    await expect(listing).toBeVisible();
    expect(await carrier.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await capture(carrier, 'pazaryeri-mobil');
    await carrier.getByRole('combobox', { name: 'Dil', exact: true }).selectOption('en');
    await expect(carrier.getByRole('heading', { name: 'Marketplace', exact: true })).toBeVisible();
    await carrier.getByRole('combobox', { name: 'Language', exact: true }).selectOption('de');
    await expect(carrier.getByRole('heading', { name: 'Marktplatz', exact: true })).toBeVisible();
    await carrier.getByRole('combobox', { name: 'Sprache', exact: true }).selectOption('tr');


    await carrier.setViewportSize({ width: 1440, height: 960 });
    const organization = carrier.getByRole('combobox', { name: 'Organizasyon', exact: true });
    await organization.selectOption(blockedId);
    await expect(listing).toHaveCount(0);
    await expect(carrier.getByRole('heading', { name: 'Genel bakış', exact: true })).toBeVisible();
    expect((await carrier.request.get(endpoint, { headers: headers(blockedId) })).status()).toBe(403);
    await organization.selectOption(carrierId);
    await expect(listing).toBeVisible();

    const vehicle = await carrier.request.post('/api/v1/vehicles', { headers: headers(carrierId), data: {
      plate: '34 PILOT ' + randomUUID().slice(0, 5).toUpperCase(), plateCountry: 'TR', make: 'Kurgusal', model: 'Rijit',
      modelYear: null, type: 'RIGID', equipment: null, payloadKg: 15000, volumeM3: 45, pallets: 16, odometerKm: null,
      status: 'AVAILABLE',
    } });
    expect(vehicle.status()).toBe(201);
    const vehicleId = String((await vehicle.json()).id);
    await listing.click();
    await detail.getByRole('button', { name: 'Özel CPIE hesabı', exact: true }).click();
    await expect(detail.locator('input[name=loadedKm]')).toBeVisible();
    const motor = detail.locator('select').filter({ has: carrier.locator('option[value="' + vehicleId + '"]') });
    await motor.selectOption(vehicleId);
    await capture(carrier, 'cpie-teklif-oncesi');
    for (const [name, value] of Object.entries({ loadedKm: '2200', emptyKm: '50', driveHours: '30', waitHours: '2', vehicleDays: '3' })) {
      await detail.locator('input[name="' + name + '"]').fill(value);
    }
    const quoteResponse = carrier.waitForResponse(response => response.url().endsWith('/estimates') && response.request().method() === 'POST');
    await detail.getByRole('button', { name: 'Hesapla', exact: true }).click();
    const quote = await quoteResponse;
    expect(quote.status()).toBe(201);
    expect((await quote.json()).result.totalCost).toBeNull();
    const missingCost = detail.getByRole('cell', { name: 'Eksik veri', exact: true }).first();
    await expect(missingCost).toBeVisible();
    await missingCost.scrollIntoViewIfNeeded();
    await capture(carrier, 'eksik-maliyet');
    await detail.getByRole('button', { name: 'Teklifler', exact: true }).click();
    await detail.getByRole('button', { name: 'Teklif ver', exact: true }).click();
    await detail.getByRole('checkbox', { name: 'Özel CPIE tahminini bağla' }).check();
    await capture(carrier, 'teklif-verme');
    const bidResponse = carrier.waitForResponse(response => response.url().endsWith('/bids') && response.request().method() === 'POST');
    await detail.getByRole('button', { name: 'Teklifi gönder', exact: true }).click();
    expect((await bidResponse).status()).toBe(201);

    const competitorId = await company(carrier, 'Kurgusal Rakip Taşıyıcı', 'CARRIER');
    const competitor = await carrier.request.post(endpoint + '/' + id + '/bids', { headers: headers(competitorId), data: {
      requestKey: randomUUID(), listingVersion: 1, terms: { vehicleType: terms.vehicleType, price: '1730', currency: 'EUR', taxBasis: 'NET',
        pickupAt: terms.pickup.start, deliveryAt: terms.delivery.start, validUntil: terms.deadline },
    } });
    expect(competitor.status()).toBe(201);
    await shipperDetail.getByRole('button', { name: 'Teklifler', exact: true }).click();
    const compare = shipperDetail.getByRole('button', { name: 'Teklifleri karşılaştır', exact: true });
    await expect(compare).toBeEnabled();
    await capture(page, 'gelen-teklifler');
    await compare.click();
    await expect(shipperDetail.getByText('Puan yok', { exact: true })).toHaveCount(2);
    await expect(shipperDetail.getByText('Uyumlu', { exact: true })).toHaveCount(2);
    await capture(page, 'teklif-karsilastirma');
    await shipperDetail.getByRole('button', { name: 'Poyraz Pilot Taşıyıcı', exact: true }).click();
    const revision = shipperDetail.getByRole('button', { name: 'Karşı teklif ver', exact: true });
    await revision.click();
    await shipperDetail.locator('input[name=price]').fill('1720');
    await capture(page, 'karsi-teklif');
    const counterResponse = page.waitForResponse(response => response.url().endsWith('/revisions') && response.request().method() === 'POST');
    await shipperDetail.getByRole('button', { name: 'Karşı teklif gönder', exact: true }).click();
    expect((await counterResponse).status()).toBe(201);

    await carrier.goto('/private-workspace?organization=' + carrierId + '&view=marketBids');
    await carrier.getByRole('button', { name: terms.title, exact: true }).click();
    const acceptBid = carrier.getByRole('button', { name: 'Karşı teklifi kabul et', exact: true });
    const accepted = carrier.waitForResponse(response => /\/marketplace\/bids\/.*\/status$/.test(response.url()) && response.request().method() === 'PATCH');
    await acceptBid.click();
    expect((await accepted).status()).toBe(200);

    await page.reload();
    await page.getByRole('button', { name: terms.title, exact: true }).click();
    await shipperDetail.getByRole('button', { name: 'Teklifler', exact: true }).click();
    await shipperDetail.getByRole('button', { name: 'Poyraz Pilot Taşıyıcı', exact: true }).click();
    const history = shipperDetail.locator('.market-history');
    await history.locator('summary').click();
    await expect(history.locator('li')).toHaveCount(2);
    await expect(history.locator('li').first()).toContainText(/v1.*1[.]?750.*Taşıyıcı/);
    await expect(history.locator('li').last()).toContainText(/v2.*1[.]?720.*Onaylanan revizyon.*Gönderici/);
    await shipperDetail.getByRole('button', { name: 'Teklifi seç', exact: true }).click();
    const reservation = page.waitForResponse(response => response.url().endsWith('/select') && response.request().method() === 'POST');
    await shipperDetail.getByRole('button', { name: 'Onaya gönder', exact: true }).click();
    expect((await reservation).status()).toBe(201);

    await carrier.goto('/private-workspace?organization=' + carrierId + '&view=marketJobs');
    await carrier.getByRole('button', { name: terms.title, exact: true }).click();
    await expect(detail.getByRole('button', { name: 'Şartları onayla', exact: true })).toBeVisible();
    await capture(carrier, 'rezervasyon-onayi');
    const confirmation = carrier.waitForResponse(res => res.url().endsWith('/confirm') && res.request().method() === 'PATCH');
    await detail.getByRole('button', { name: 'Şartları onayla', exact: true }).click();
    const job = await (await confirmation).json();
    expect(job).toMatchObject({ status: 'CONFIRMED', listingId: id });
    await expect(detail.getByText(terms.originAddress)).toBeVisible();
    await capture(carrier, 'kesinlesen-is');
    await detail.getByRole('button', { name: 'Sefer planla', exact: true }).click();
    const planner = carrier.getByRole('dialog', { name: 'Yeni sefer', exact: true });
    await expect(planner.getByText(terms.title, { exact: true })).toBeVisible();
    await expect(planner.locator('input[name=pickup]')).toHaveAttribute('readonly', '');
    await capture(carrier, 'sefer-entegrasyonu');

    await carrier.goto('/private-workspace?organization=' + carrierId + '&view=marketMessages');
    await carrier.getByRole('button', { name: new RegExp(terms.title) }).click();
    await carrier.getByRole('textbox', { name: 'Mesaj', exact: true }).fill('Kurgusal yükleme için hazırız.');
    await carrier.getByRole('button', { name: 'Gönder', exact: true }).click();
    await expect(carrier.getByText('Kurgusal yükleme için hazırız.')).toBeVisible();
    await capture(carrier, 'mesajlasma');
    await page.goto('/private-workspace?organization=' + shipperId + '&view=marketNotices');
    await expect(page.getByText(/Yeni mesaj/i).first()).toBeVisible();
    await capture(page, 'bildirim-merkezi');

    const prefix = randomUUID().slice(0, 8);
    // Each synthetic shipper stays within the two-listing starter plan.
    const regular = await company(page, 'Eşleşme Pilot A', 'SHIPPER');
    const constraints = await company(page, 'Eşleşme Pilot B', 'SHIPPER');
    for (const [label, changes] of [
      ['Normal', {}],
      ['Acil', { deadline: at(0.5) }],
      ['Kapasite', { weightKg: 15001, volumeM3: 46, pallets: 17 }],
      ['Tip', { vehicleType: 'TRACTOR' }],
    ] as const) {
      const listingId = randomUUID();
      const data = { id: listingId, terms: { ...terms, title: prefix + ' ' + label,
        originCountry: 'EE', originCity: 'Tartu', destinationCountry: 'LV', destinationCity: 'Riga',
        weightKg: 15000, volumeM3: 45, pallets: 16, ...changes } };
      const publisher = headers(label === 'Normal' || label === 'Acil' ? regular : constraints);
      const created = await page.request.post(endpoint, { headers: publisher, data });
      expect(created.status()).toBe(201);
      const published = await page.request.patch(endpoint + '/' + listingId + '/status', {
        headers: publisher, data: { version: 1, status: 'PUBLISHED' },
      });
      expect(published.status(), label + ' ' + (await published.json()).code).toBe(200);
    }
    await carrier.goto('/private-workspace?organization=' + carrierId + '&view=market');
    const search = carrier.waitForResponse(res => res.url().endsWith('/matching/search'));
    await carrier.getByText('Bana uygun yükler', { exact: true }).click();
    expect((await search).status()).toBe(200);
    await carrier.getByText(/Ülke filtreleri ve sentetik/).click();
    await carrier.locator('.matching-workspace input[name=originCountry]').fill('EE');
    await carrier.locator('.matching-workspace input[name=destinationCountry]').fill('LV');
    await carrier.getByRole('button', { name: 'Eşleştirmeyi çalıştır' }).click();
    const cards = carrier.locator('.matching-card').filter({ hasText: prefix });
    await expect(cards).toHaveCount(4);
    await expect(cards.nth(0).locator('h2')).toHaveText(prefix + ' Acil');
    await expect(cards.nth(0).locator('.matching-urgent-badge')).toContainText('Teklif sonu');
    await expect(cards.nth(1).locator('h2')).toHaveText(prefix + ' Normal');
    await expect(cards.nth(1).locator('[data-severity="HARD_FAIL"]')).toHaveCount(0);
    const score = await cards.first().locator('.matching-score-box strong').innerText();
    expect(parseFloat(score)).toBeGreaterThan(0);
    await expect(cards.nth(1).locator('.matching-score-box strong')).toHaveText(score);
    const overloaded = cards.filter({ hasText: prefix + ' Kapasite' });
    for (const reason of ['Yük ağırlığı', 'Yük hacmi', 'Yük palet sayısı']) {
      await expect(overloaded.locator('[data-severity="HARD_FAIL"]').filter({ hasText: reason })).toBeVisible();
    }
    await expect(cards.filter({ hasText: prefix + ' Tip' })).toContainText('Araç kategorisi ilanın');
    for (const index of [2, 3]) await expect(cards.nth(index).locator('.matching-score-box strong')).toHaveText('0.0 / 100');
    await carrier.getByText('Dönüş yükleri', { exact: true }).click();
    await carrier.getByLabel('Dönüş hedef ülkesi (ISO)').fill('LV');
    await carrier.getByLabel('Dönüş hedef şehri').fill('Riga');
    const backhaul = carrier.locator('.return-compact').filter({ hasText: prefix + ' Normal' });
    await expect(backhaul).toContainText('Hedef şehirle tam uyumlu');
    await expect(backhaul).toContainText('Sapma karayolu mesafesi yok');

    await page.goto('/private-workspace?organization=' + shipperId + '&view=marketListings');
    await page.getByRole('button', { name: 'Yeni ilan', exact: true }).click();
    const editor = page.getByRole('dialog', { name: 'İlan oluştur' });
    const submit = editor.locator('button[type=submit]');
    const directTitle = prefix + ' Bursa Ankara';
    const local = (day: number) => new Date(Date.parse(at(day)) + 3 * 3600000).toISOString().slice(0, 16);
    for (const [name, value] of Object.entries({
      title: directTitle, originCountry: 'TR', originCity: 'Bursa', destinationCountry: 'TR', destinationCity: 'Ankara',
      pickupStart: local(4), pickupEnd: local(5), deliveryStart: local(6), deliveryEnd: local(7), deadline: local(3),
    })) await editor.locator('input[name=' + name + ']').fill(value);
    await submit.click();
    for (const [name, value] of Object.entries({
      category: terms.category, description: terms.description, weightKg: '12000', equipment: 'Lift',
    })) await editor.locator('input[name=' + name + ']').fill(value);
    await editor.locator('select[name=vehicleType]').selectOption('RIGID');
    await submit.click();
    await editor.locator('input[name=price]').fill('530');
    await editor.locator('select[name=recipient]').selectOption(carrierId);
    const creation = page.waitForResponse(res => res.url().endsWith(endpoint) && res.request().method() === 'POST');
    await submit.click();
    const draft = await creation;
    expect(draft.status()).toBe(201);
    const direct = await draft.json();
    expect(direct).toMatchObject({ direct: true, recipient: { id: carrierId }, terms: {
      title: directTitle, originCountry: 'TR', destinationCountry: 'TR', destinationCity: 'Ankara',
      equipment: 'Lift', vehicleType: 'RIGID', weightKg: 12000, category: terms.category,
    } });
    const panel = page.getByRole('dialog', { name: directTitle });
    await panel.getByRole('button', { name: 'Yayımla', exact: true }).click();
    await expect(panel.getByRole('button', { name: 'Duraklat', exact: true })).toBeVisible();
    await carrier.goto('/private-workspace?organization=' + carrierId + '&view=market');
    await carrier.getByRole('button', { name: 'Doğrudan talepler', exact: true }).click();
    await expect(carrier.getByRole('button', { name: directTitle, exact: true })).toBeVisible();
    expect((await page.request.get(endpoint + '/' + direct.id, { headers: headers(regular) })).status()).toBe(404);

    const driver = await carrier.request.post('/api/v1/drivers', {
      headers: headers(carrierId), data: { firstName: 'Pilot', lastName: 'Dispatcher', licenseClass: 'CE',
        licenseExpires: null, status: 'AVAILABLE', workEmail: null, workPhone: null },
    });
    expect(driver.status()).toBe(201);
    const planned = await carrier.request.post('/api/v1/trips', {
      headers: headers(carrierId), data: { freightId: job.freightId, vehicleId, trailerId: null,
        driverId: (await driver.json()).id, plannedPickup: job.terms.pickupAt, plannedDelivery: job.terms.deliveryAt,
        requiredEquipment: null, note: null },
    });
    expect(planned.status()).toBe(201);
    let trip = await planned.json();
    const jobs = '/api/v1/marketplace/bookings/history?limit=50&page=1';
    const feedback = '/api/v1/marketplace/bookings/' + job.id + '/feedback';
    const shipperRating = { score: 4, comment: 'Zamanında teslim' };
    const rate = (organization: string, data: object) =>
      (organization === shipperId ? page : carrier).request.post(feedback, { headers: headers(organization), data });
    for (const [state, label] of [['LOADING', 'Yükleniyor'], ['IN_TRANSIT', 'Taşımada'],
      ['DELIVERED', 'Teslim edildi'], ['COMPLETED', 'Tamamlandı']]) {
      const changed = await carrier.request.patch('/api/v1/trips/' + trip.id + '/status', {
        headers: headers(carrierId), data: { version: trip.version, status: state },
      });
      expect(changed.status()).toBe(200);
      trip = await changed.json();
      const shipment = page.waitForResponse(res => res.url().endsWith(jobs));
      await page.goto('/private-workspace?organization=' + shipperId + '&view=marketJobs');
      const { items: records, hasMore } = await (await shipment).json();
      expect(hasMore).toBe(false);
      expect(records).toMatchObject([{ id: job.id, freightId: null, transportStatus: state }]);
      expect(records[0]).not.toHaveProperty('driverName');
      if (state === 'DELIVERED') {
        expect(records[0]).not.toHaveProperty('feedback');
        expect((await rate(shipperId, shipperRating)).status()).toBe(409);
      }
      await expect(page.getByRole('row').filter({ hasText: terms.title })).toContainText(label);
    }
    await page.getByRole('button', { name: terms.title, exact: true }).click();
    const summary = page.getByRole('dialog', { name: terms.title });
    await expect(summary.getByText('Seçim zamanı', { exact: true })).toBeVisible();
    await expect(summary.getByText('Onay zamanı', { exact: true })).toBeVisible();
    expect((await rate(competitorId, shipperRating)).status()).toBe(404);
    expect((await rate(shipperId, { ...shipperRating, score: 6 })).status()).toBe(400);
    expect((await rate(shipperId, { ...shipperRating, fromCarrier: true })).status()).toBe(400);
    await summary.locator('select[name=score]').selectOption('4');
    await summary.locator('textarea[name=comment]').fill(shipperRating.comment);
    await summary.getByRole('button', { name: 'Değerlendirmeyi gönder' }).click();
    await expect(summary.getByText('Verdiğiniz puan · 4/5 · Zamanında teslim')).toBeVisible();
    expect((await rate(shipperId, { score: 1, comment: null })).status()).toBe(409);
    const carrierRating = { score: 5, comment: null };
    const reciprocal = await rate(carrierId, carrierRating);
    expect(reciprocal.status()).toBe(201);
    expect((await reciprocal.json()).feedback).toEqual({ sent: carrierRating, received: shipperRating });
    const bidsUrl = endpoint + '/' + id + '/bids?limit=20&page=1';
    const reviewed = await page.request.get(bidsUrl, { headers: headers(shipperId) });
    expect(await reviewed.json()).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: job.bidId, priorRating: { average: 4, count: 1 } }),
    ]));
    const rival = await carrier.request.get(bidsUrl, { headers: headers(competitorId) });
    expect(rival.status()).toBe(200);
    expect(await rival.text()).not.toMatch(/priorRating|Zamanında teslim/);
    const performancePath = '/api/v1/marketplace/bookings/performance';
    const outside = await carrier.request.get(performancePath, { headers: headers(competitorId) });
    expect(await outside.json()).toMatchObject({ bookings: 0, ratings: 0, score: null });
    await carrier.goto('/private-workspace?organization=' + carrierId + '&view=marketJobs');
    await carrier.getByText('Taşıyıcı performansımız', { exact: true }).click();
    await expect(carrier.getByText('90/100', { exact: true })).toBeVisible();
    const reference = '&reference=' + job.id;
    const hidden = await carrier.request.get(jobs + reference, { headers: headers(competitorId) });
    expect(await hidden.json()).toEqual({ items: [], hasMore: false, focus: null });
    const older = await page.request.get(jobs.replace('page=1', 'page=2') + reference, { headers: headers(shipperId) });
    expect(await older.json()).toMatchObject({ items: [], hasMore: false, focus: { id: job.id, freightId: null,
      transportStatus: 'COMPLETED', feedback: { sent: shipperRating, received: carrierRating } } });

  } finally {
    if (orgs.length) await db.organization.updateMany({ where: { id: { in: orgs } }, data: { marketplacePilot: false } });
    await db.$disconnect();
    await buyer.close();
  }
});
