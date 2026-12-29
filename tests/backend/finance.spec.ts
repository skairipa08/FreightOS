import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { fixtureAccount } from './fixture-account';

test.use({ actionTimeout: 12_000, locale: 'tr-TR', reducedMotion: 'reduce' });
const date = '2027-09-15';
const source = { label: 'Kurgusal test kaynağı', evidence: 'C' };
async function capture(page: Page, name: string, region?: Locator) {
  const revisit = process.env.SPRINT065_SCREENSHOTS === 'true' && ['estimate-actual', 'scenario-analysis', 'missing-data'].includes(name);
  if (!revisit && process.env.SPRINT06_SCREENSHOTS !== 'true') return;
  const directory = revisit ? 'docs/screenshots/sprint-06.5' : 'docs/screenshots/sprint-06';
  await mkdir(directory, { recursive: true });
  const options = { path: join(directory, name + '.png'), animations: 'disabled' as const };
  if (region) await region.screenshot(options);
  else await page.screenshot({ ...options, fullPage: true });
}
async function fill(section: Locator, fields: Record<string, string>) {
  for (const [key, value] of Object.entries(fields)) await section.locator('input[name="' + key + '"]').fill(value);
}

test('yük teklifinden mutabakata, mobil ve TR/EN/DE finans', async ({ page, baseURL }) => {
  test.setTimeout(110_000);
  const origin = baseURL!;
  await page.setViewportSize({ width: 1440, height: 960 });
  await fixtureAccount(page, origin, 'sprint06');
  async function company(name: string) {
    const result = await page.request.post('/api/v1/organization-management', { headers: { Origin: origin }, data: {
      name, legalName: name, country: 'TR', city: 'Bursa', currency: 'EUR', locale: 'tr',
      timeZone: 'Europe/Istanbul', activities: ['CARRIER'],
    } });
    expect(result.status()).toBe(201);
    return String((await result.json()).id);
  }
  const organizationId = await company('Atlas CPIE Test Lojistik');
  const other = await company('Poyraz CPIE Test Dağıtım');
  const headers = { Origin: origin, 'X-Organization-Id': organizationId };
  async function post(path: string, body: object) {
    const response = await page.request.post('/api/v1' + path, { headers, data: body });
    expect(response.status(), path).toBe(201);
    return response.json();
  }
  const freight = await post('/freight-listings', { originCity: 'Bursa', originCountry: 'TR', destinationCity: 'Lyon',
    destinationCountry: 'FR', cargo: 'Kurgusal CPIE paletleri', pickupDate: date, weightKg: 8000,
    distanceKm: 100, rateAmount: '950', currency: 'EUR' });
  const vehicle = await post('/vehicles', { plate: '34 CPIE 06', plateCountry: 'TR', make: 'Atlas Test', model: 'Rijit 18',
    modelYear: null, type: 'RIGID', equipment: 'Kutu', payloadKg: 12000, volumeM3: null, pallets: null, odometerKm: null, status: 'AVAILABLE' });
  const driver = await post('/drivers', { firstName: 'Deniz', lastName: 'Test', workEmail: null, workPhone: null,
    licenseClass: 'CE', licenseExpires: null, status: 'AVAILABLE' });
  await post('/finance/cost-profiles', { kind: 'CONSUMPTION', name: 'Kurgusal Rijit Dizel', effectiveOn: date, vehicleId: vehicle.id,
    configuration: { energy: 'DIESEL', unit: 'L_100KM', configuration: 'RIGID', basis: 'PAYLOAD_KG',
      includesAdBlue: false, includesIdle: false, includesAuxiliary: false, source,
      points: [{ kg: '0', consumption: '20' }, { kg: '10000', consumption: '25' }] } });

  await page.goto('/private-workspace?organization=' + organizationId + '&view=finance');
  const main = page.getByRole('main');
  const tab = (name: string) => main.getByRole('navigation', { name: 'Finans' }).getByRole('button', { name, exact: true }).click();
  const sidebar = (name: string) => page.getByRole('navigation', { name: 'Çalışma alanı menüsü' }).getByRole('button', { name, exact: true }).click();
  const postResponse = (end: string) => page.waitForResponse(r => r.url().endsWith(end) && r.request().method() === 'POST');
  await expect(main.getByRole('heading', { name: 'Finans', exact: true })).toBeVisible();
  await tab('Maliyet Profilleri');
  const form = main.locator('form.finance-form');
  await fill(form, { name: 'Atlas test şirket bütçesi', effectiveOn: date, source: 'Kurgusal şirket bütçesi',
    fuelPrice: '1.50', adBluePrice: '0.75', adBlueRatio: '4', maintenancePerKm: '0.10', tyresPerKm: '0.02',
    driverPerHour: '12', commission: '5', targetMargin: '15', annualKm: '100000' });
  await form.locator('summary').click();
  await form.locator('select[name="fixedCategory0"]').selectOption('OFFICE');
  await fill(form, { fixedAmount0: '24000' });
  await capture(page, 'company-profile');
  let saved = postResponse('/finance/cost-profiles');
  await form.getByRole('button', { name: 'Kaydet', exact: true }).click();
  expect((await saved).status()).toBe(201);
  await main.getByRole('button', { name: 'Araç maliyet profili', exact: true }).click();
  await form.locator('select[name="vehicleId"]').selectOption(vehicle.id);
  await fill(form, { name: 'Atlas test araç politikası', effectiveOn: date, source: 'Kurgusal araç kaydı', maintenancePerKm: '0.11' });
  await capture(page, 'vehicle-profile');
  saved = postResponse('/finance/cost-profiles');
  await form.getByRole('button', { name: 'Kaydet', exact: true }).click();
  expect((await saved).status()).toBe(201);

  await sidebar('Yük kayıtları');
  await page.getByRole('row').filter({ hasText: freight.cargo }).getByRole('button', { name: 'Finans analizi' }).click();
  await expect(page).toHaveURL(/financeFreight=/);
  const calculate = form.getByRole('button', { name: 'Hesapla', exact: true });
  const result = main.locator('.finance-result');
  const incomplete = 'Eksik giderler kâr ve teklif tutarını belirsiz bırakıyor.';
  async function quote(selectVehicle = true) {
    if (selectVehicle) await form.getByRole('combobox', { name: 'Motorlu araç', exact: true }).selectOption(vehicle.id);
    await fill(form, { loadedKm: '100', emptyKm: '10', driveHours: '2', waitHours: '1', vehicleDays: '1' });
  }
  async function addToll() {
    await form.getByText('Gider dökümü', { exact: true }).click();
    await fill(form, { lineAmount1: '20' });
    for (let index = 6; index < 13; index++) {
      await form.locator('select[name="lineStatus' + index + '"]').selectOption('NOT_APPLICABLE');
      await fill(form, { ['lineReason' + index]: 'Kurgusal muafiyet' });
    }
  }
  await quote();
  await capture(page, 'quote-calculator');
  await calculate.click();
  await expect(result.getByText(incomplete)).toBeVisible();
  await capture(page, 'missing-data');
  await addToll();
  await calculate.click();
  await expect(result.getByText(incomplete)).toHaveCount(0);
  await capture(page, 'cost-breakdown');
  saved = postResponse('/finance/estimates');
  await form.getByRole('button', { name: 'Tahmini kaydet', exact: true }).click();
  expect((await saved).status()).toBe(201);
  await tab('Senaryolar');
  await quote();
  await addToll();
  await fill(form, { optimisticfuelPrice: '1.20', adversefuelPrice: '40' });
  await form.getByRole('button', { name: 'Üç senaryoyu karşılaştır' }).click();
  await expect(main.locator('.finance-scenario-results > section')).toHaveCount(3);
  await expect(main.locator('.finance-scenario-results [data-sign="loss"]')).toHaveCount(1);
  await expect(main.locator('.finance-scenario-results').getByText(/Yakıt fiyatı olağan aralığın üzerinde/)).toBeVisible();
  await capture(page, 'scenario-analysis');

  let trip = await post('/trips', { freightId: freight.id, vehicleId: vehicle.id, driverId: driver.id, trailerId: null,
    plannedPickup: date + 'T08:00:00Z', plannedDelivery: date + 'T17:00:00Z', requiredEquipment: null, note: null });
  for (const status of ['LOADING','IN_TRANSIT','DELIVERED','COMPLETED']) {
    const km = status === 'LOADING' ? 12000 : status === 'DELIVERED' ? 12100 : undefined;
    const response = await page.request.patch('/api/v1/trips/' + trip.id + '/status', { headers, data: { status, version: trip.version, km } });
    expect(response.status()).toBe(200);
    trip = await response.json();
  }
  await sidebar('Seferler');
  // The browser records both odometers seconds apart. Model two hours on this synthetic trip only.
  const database = new URL(process.env.DATABASE_URL!);
  expect(database.pathname).toBe('/freightos_test');
  expect(['localhost', '127.0.0.1', '[::1]']).toContain(database.hostname);
  const requireApi = createRequire(resolve('apps/api/package.json'));
  const { PrismaClient } = requireApi('@prisma/client') as typeof import('../../apps/api/node_modules/@prisma/client');
  const db = new PrismaClient();
  try {
    await db.trip.update({ where: { id: trip.id, organizationId }, data: {
      startedAt: new Date(Date.parse(trip.deliveredAt) - 2 * 3600000),
    } });
  } finally {
    await db.$disconnect();
  }
  await page.getByRole('row').filter({ hasText: trip.reference }).getByRole('button', { name: 'Detaylar' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Finans analizi' }).click();
  await expect(page).toHaveURL(/financeTrip=/);
  await quote(false);
  await addToll();
  await calculate.click();
  const costMetric = result.locator('.finance-metrics > div').filter({ hasText: 'Toplam gider' });
  await expect(costMetric.getByText('Toplam gider', { exact: true })).toBeVisible();
  const costBar = result.locator('.finance-value-bridge [data-kind="cost"]');
  await expect(costBar.getByRole('term')).toHaveText('Toplam gider');
  await expect(costBar.locator('strong')).toHaveText(await costMetric.locator('strong').innerText());
  saved = postResponse('/finance/estimates');
  await form.getByRole('button', { name: 'Tahmini kaydet', exact: true }).click();
  const estimateResponse = await saved;
  expect(estimateResponse.status()).toBe(201);
  const estimate = await estimateResponse.json();
  await capture(page, 'trip-profitability');

  await tab('Giderler & Sabit Maliyet');
  await main.locator('section').filter({ hasText: 'Sefer Bazlı Gerçek Gider & Gelir Defteri' }).getByRole('combobox', { name: 'Sefer', exact: true }).selectOption('trip/' + trip.id);
  const dialog = page.getByRole('dialog');
  await main.getByRole('button', { name: 'Gerçek gider ekle' }).click();
  await fill(dialog, { description: 'Kurgusal dizel gideri', date, unitPrice: '42' });
  await dialog.locator('select[name=origin]').selectOption('FUEL_RECEIPT');
  await fill(dialog,{invoice:'TEST-FUEL-'+randomUUID()});
  await capture(page, 'actual-expense');
  const costsPath = '/finance/trips/' + trip.id + '/costs';
  saved = postResponse(costsPath);
  await dialog.getByRole('button', { name: 'Kaydet' }).click();
  expect(await (await saved).json()).toMatchObject({ tripId: trip.id, category: 'FUEL', amount: '42.00' });
  await expect(dialog).toHaveCount(0);
  await expect(main.getByText('Kurgusal dizel gideri', { exact: true }).filter({ visible: true })).toBeVisible();
  for (const [category, unitPrice] of Object.entries({ TOLL: '18', DRIVER: '30', ALLOWANCE: '5' })) {
    await main.getByRole('button', { name: 'Gerçek gider ekle' }).click();
    await dialog.locator('select[name=category]').selectOption(category);
    const description = 'Kurgusal ' + category;
    await fill(dialog, { description, date, unitPrice });
    saved = postResponse(costsPath);
    await dialog.getByRole('button', { name: 'Kaydet' }).click();
    const expense = await saved;
    expect(expense.status()).toBe(201);
    expect(await expense.json()).toMatchObject({ tripId: trip.id, category, amount: unitPrice + '.00', details: { description } });
    await expect(dialog).toHaveCount(0);
    await expect(main.getByText(description, { exact: true }).filter({ visible: true })).toBeVisible();
  }
  for (const [category, unitPrice] of Object.entries({ ADBLUE:'1', MAINT:'12', TYRE:'3', OFFICE:'25', BROKER:'2' })) {
    await post('/finance/trips/' + trip.id + '/costs', { id: randomUUID(), category, currency: 'EUR', quantity: '1',
      unitPrice, unit: 'sefer', description: 'Kurgusal ' + category, transactionOn: date, source });
  }
  await main.getByRole('button', { name: 'Gelir kaydı ekle' }).click();
  await fill(dialog, { description: 'Kurgusal gerçekleşen navlun', date, agreed: '950', unitPrice: '40', invoice: 'CPIE-TEST-06-GELIR' });
  await capture(page, 'revenue-record');
  saved = postResponse('/finance/trips/' + trip.id + '/revenue');
  await dialog.getByRole('button', { name: 'Kaydet' }).click();
  const revenueResponse = await saved;
  expect(revenueResponse.status()).toBe(201);
  expect((await revenueResponse.json()).details.collection).toBe('UNPAID');
  await expect(dialog).toHaveCount(0);
  await expect(main.getByText('Tahsil edilmedi', { exact: true }).filter({ visible: true })).toBeVisible();

  await tab('CPIE Hesap');
  const reconcileButton = main.getByRole('button', { name: 'Gerçekleşenleri kesinleştir' });
  const reconcile = main.locator('form').filter({ has: page.getByRole('button', { name: 'Gerçekleşenleri kesinleştir' }) });
  await reconcile.getByRole('combobox', { name: 'Tahmin', exact: true }).selectOption(estimate.id);
  await fill(reconcile, { reason: 'Kurgusal test belgeleri ile mutabakat',customer:'Kurgusal müşteri 04' });
  saved = postResponse('/finance/trips/' + trip.id + '/reconcile');
  await reconcileButton.click();
  expect(await (await saved).json()).toMatchObject({ knownRevenue: '40.00', cost: '138.00', profit: '-98.00' });
  await expect(main.locator('[data-sign="loss"]')).toHaveCount(1);
  await expect(main.getByText('Gelir etkisi', { exact: true }).locator('..')).toContainText('-€910,00');
  await expect(main.getByText('Maliyet etkisi', { exact: true }).locator('..')).toContainText('€45,98');
  await expect(main.getByText('Boş etaba dağıtılan',{exact:true})).toBeVisible();
  await expect(main.getByText('Mutabakat geçmişi (1)')).toBeVisible();
  await capture(page, 'estimate-actual');
  await capture(page, 'loss-making-trip', reconcile.locator('..'));
  const overview = page.waitForResponse(r => r.url().endsWith('/finance/overview') && r.request().method() === 'GET');
  await tab('Genel Bakış');
  expect(await (await overview).json()).toMatchObject({
    totals: [{ costPerKm: '1.38', withDistance: 1 }],
    fleet: [{ tripId: trip.id, vehicleId: vehicle.id, revenue: '40.00', cost: '138.00', profit: '-98.00' }],
  });
  await expect(main.getByText(/Maliyet \/ km.*1,38/)).toBeVisible();
  await main.getByLabel('İnceleme ölçütü').selectOption('vehicle');
  await main.getByRole('combobox', { name: 'Araç', exact: true }).selectOption(vehicle.plate);
  const vehicleTrip = main.getByRole('row').filter({ hasText: trip.reference });
  await expect(vehicleTrip).toContainText(vehicle.plate);
  await expect(vehicleTrip).toContainText('-€0,98');
  const report = async (path: string, from: string, to: string) => {
    const res = await page.request.get('/api/v1/finance/fleet/' + path, {
      headers, params: { from, to, currency: 'EUR', taxBasis: 'NET', ...(path === 'profitability' ? { groupBy: 'vehicle' } : {}) },
    });
    expect(res.status()).toBe(200);
    return res.json();
  };
  const september = await report('profitability', '2027-09-01', '2027-09-30');
  expect(september).toMatchObject({ totalGroups: 1, items: [{ label: vehicle.plate, tripCount: 1,
    totalKm: '100', costPerKm: '1.38', revenue: '40.00', knownTotalCost: '138.00', operatingProfit: '-98.00' }] });
  expect((await report('profitability', '2027-08-01', '2027-08-31')).items).toEqual([]);
  const usage = await report('utilization', '2027-09-01', '2027-09-30');
  expect(usage).toMatchObject([{ vehicleId: vehicle.id, tripCount: 1, activeHours: '2.0', calendarHours: '720.0', idleHours: '718.0', timeUtilizationPct: '0.28', totalKm: '100' }]);
  const annual = await report('overview', '2027-01-01', '2027-12-31');
  expect(annual.monthlyTrend).toHaveLength(12);
  expect(annual.monthlyTrend[8]).toMatchObject({ period: '2027-09', tripCount: 1, revenue: '40.00', operatingProfit: '-98.00' });
  expect(annual.operatingProfit).toBe('-98.00');
  expect(annual.insights).toContainEqual(expect.objectContaining({ code: 'VEHICLE_OPERATING_LOSS', financialImpact: '-98.00', evidenceIds: [vehicle.id] }));
  await expect(main.getByText('Zararlı sefer', { exact: false })).toBeVisible();
  await main.getByLabel('İnceleme ölçütü').selectOption('customer');
  await main.getByRole('combobox',{name:'Müşteri',exact:true}).selectOption('Kurgusal müşteri 04');
  await expect(main.getByText('Kurgusal müşteri 04',{exact:true}).filter({visible:true}).first()).toBeVisible();
  await capture(page, 'finance-overview');
  await capture(page, 'dark-theme');
  await page.getByRole('button', { name: 'Açık tema', exact: true }).click();
  await capture(page, 'light-theme');
  expect((await new AxeBuilder({ page }).include('.finance-workspace').withTags(['wcag2a','wcag2aa']).analyze()).violations).toEqual([]);
  const from = main.getByLabel('Başlangıç', { exact: true });
  const to = main.getByLabel('Bitiş', { exact: true });
  await to.fill('2027-12-31');
  await from.fill('2027-01-01');
  const loss = main.locator('.fc-insight-card').filter({ hasText: vehicle.plate });
  await expect(loss.filter({ hasText: 'Zararda çalışan araç' })).toContainText('98,00');
  const trend = main.getByRole('img', { name: 'Aylık Gelir vs Bilinen Gider' });
  await expect(trend.locator('.fc-bar-group')).toHaveCount(12);
  const septemberBars = trend.locator('[title^="2027-09"]');
  await expect(septemberBars).toHaveCount(2);
  await expect(septemberBars.first()).toHaveAttribute('title', /40,00/);
  await expect(septemberBars.last()).toHaveAttribute('title', /138,00/);
  await tab('Araçlar / Sürücüler');
  const vehicleMonth = (month: string) => page.waitForResponse(res => {
    const url = new URL(res.url());
    return url.pathname.endsWith('/fleet/profitability') && url.searchParams.get('groupBy') === 'vehicle'
      && url.searchParams.get('from') === month + '-01' && url.searchParams.get('to')?.startsWith(month) === true;
  });
  const filtered = vehicleMonth('2027-09');
  await from.fill('2027-09-01');
  await to.fill('2027-09-30');
  expect((await filtered).ok()).toBe(true);
  const septemberRow = main.getByRole('row').filter({ hasText: vehicle.plate }).filter({ hasText: '98,00' });
  await expect(septemberRow).toHaveCount(1);
  const previous = vehicleMonth('2027-08');
  await from.fill('2027-08-01');
  await to.fill('2027-08-31');
  expect(await (await previous).json()).toMatchObject({ items: [] });
  await expect(septemberRow).toHaveCount(0);
  await tab('Genel Bakış');
  const organization = page.getByRole('combobox', { name: 'Organizasyon', exact: true });
  await organization.selectOption(other);
  await expect(main.getByText('Kurgusal gerçekleşen navlun', { exact: true }).filter({ visible: true })).toHaveCount(0);
  const denied = await page.request.get('/api/v1/finance/estimates/' + estimate.id, { headers: { 'X-Organization-Id': other } });
  expect(denied.status()).toBe(404);
  await organization.selectOption(organizationId);
  await expect(main.getByText('Kurgusal gerçekleşen navlun', { exact: true }).filter({ visible: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Dil', exact: true }).selectOption('en');
  await expect(main.getByRole('heading', { name: 'Finance', exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Language', exact: true }).selectOption('de');
  await expect(main.getByRole('heading', { name: 'Finanzen', exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Sprache', exact: true }).selectOption('tr');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expect(main.getByRole('heading', { name: 'Finans', exact: true })).toBeVisible();
  await capture(page, 'finance-mobile');
});
