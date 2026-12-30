import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { fixtureAccount } from './fixture-account';

test('private driver search respects consent, credentials and availability', async ({ page, baseURL }) => {
  const database = new URL(process.env.DATABASE_URL!);
  expect(database.pathname).toBe('/freightos_test');
  expect(['localhost', '127.0.0.1', '[::1]']).toContain(database.hostname);
  const requireApi = createRequire(resolve('apps/api/package.json'));
  const { PrismaClient } = requireApi('@prisma/client') as typeof import('../../apps/api/node_modules/@prisma/client');
  await fixtureAccount(page, baseURL!, 'driver-search');
  const org = await page.request.post('/api/v1/organization-management', {
    headers: { Origin: baseURL! },
    data: { name: 'Pilot Fleet', legalName: 'Pilot Fleet', country: 'TR', city: 'Bursa',
      currency: 'EUR', locale: 'tr', timeZone: 'Europe/Istanbul', activities: ['CARRIER'] },
  });
  expect(org.status()).toBe(201);
  const { id } = await org.json();
  const db = new PrismaClient();
  const endpoint = '/api/v1/driver-marketplace/profiles';
  const headers = { 'X-Organization-Id': id };
  try {
    expect((await page.request.get(endpoint, { headers })).status()).toBe(403);
    await db.organization.update({ where: { id }, data: { marketplacePilot: true } });
    await page.goto('/private-workspace/operasyon');
    await expect(page.locator('#org-select')).toHaveValue(id);
    await page.getByRole('tab', { name: 'Sürücü & Araç Pazaryeri' }).click();
    const form = page.getByRole('form', { name: 'Sürücü profili' });
    const consent = form.getByLabel('Açık rıza onaylı');
    await expect(consent).not.toBeChecked();
    await expect(form.getByLabel('Görünürlük')).toHaveValue('TENANT_ONLY');
    const available = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const until = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
    await page.getByLabel('Müsaitlik bitişi (isteğe bağlı)').fill(until);
    for (const [key, value] of Object.entries({ alias: 'Pilot 94', city: 'Istanbul', country: 'TR', years: '8', available })) {
      await form.locator('input[name=' + key + ']').fill(value);
    }
    await form.getByLabel('C', { exact: true }).check();
    await form.getByLabel('ADR_DRY').check();
    await consent.check();
    const saved = page.waitForResponse(res => res.url().endsWith(endpoint) && res.request().method() === 'POST');
    await form.getByRole('button', { name: 'Profil Ekle' }).click();
    const response = await saved;
    expect(response.status()).toBe(201);
    expect(await response.json()).toMatchObject({ yearsExperience: 8, licenseClasses: ['C', 'ADR_DRY'],
      availableFromDate: available, visibility: 'TENANT_ONLY' });
    await expect(consent).not.toBeChecked();
    const reload = page.waitForResponse(res => res.url().endsWith(endpoint) && res.request().method() === 'GET');
    const refresh = page.getByRole('button', { name: 'Verileri Yenile' });
    await refresh.click();
    expect(await (await reload).json()).toMatchObject([{ displayAlias: 'Pilot 94', yearsExperience: 8, availableFromDate: available }]);
    await expect(refresh).toBeEnabled();
    const list = page.getByRole('list', { name: 'Sürücü profilleri' });
    await expect(list).toContainText('Pilot 94');
    const license = page.getByLabel('Ehliyet sınıfı');
    await license.selectOption('CE');
    await expect(list).not.toContainText('Pilot 94');
    await license.selectOption('ADR_DRY');
    await expect(list).toContainText('Pilot 94');
    for (const [label, miss, hit] of [
      ['Şehir ara', 'Bursa', 'İstanbul'],
      ['En az deneyim (yıl)', '9', '8'],
      ['En geç başlangıç', new Date().toISOString().slice(0, 10), available],
      ['Geçici işin son günü', new Date(Date.now() + 4 * 86400000).toISOString().slice(0, 10), until],
    ]) {
      await page.getByLabel(label).fill(miss);
      await expect(list).not.toContainText('Pilot 94');
      await page.getByLabel(label).fill(hit);
      await expect(list).toContainText('Pilot 94');
    }
    for (const [title, requiredLicenses] of [['Pilot ADR', ['C', 'ADR_DRY']], ['Pilot CE', ['CE']]] as const) {
      const job = await page.request.post('/api/v1/driver-marketplace/jobs', {
        headers: { ...headers, Origin: baseURL! },
        data: { title, requiredLicenses, corridorLabel: 'TR-BG', visibility: 'TENANT_ONLY', expiresAtDate: available },
      });
      expect(job.status()).toBe(201);
    }
    await refresh.click();
    const match = page.getByLabel('Pilot ADR için sürücü');
    await expect(match).toHaveValue('');
    await expect(page.getByLabel('Pilot CE için sürücü').locator('option')).toHaveCount(1);
    await match.selectOption((await response.json()).id);
    const submitted = page.waitForResponse(res => res.url().endsWith('/driver-marketplace/applications') && res.request().method() === 'POST');
    await page.locator('form').filter({ has: match }).getByRole('button', { name: 'Başvur' }).click();
    expect((await submitted).status()).toBe(201);
    await expect(page.getByText('SUBMITTED', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Kısa Liste', exact: true }).click();
    await page.getByRole('button', { name: 'İş teklifi gönder', exact: true }).click();
    await expect(page.getByText('OFFERED', { exact: true })).toBeVisible();
    await list.getByRole('button', { name: 'Rızayı Geri Çek' }).click();
    await expect(list).not.toContainText('Pilot 94');
    expect(await (await page.request.get(endpoint, { headers })).json()).toEqual([]);
  } finally {
    await db.organization.update({ where: { id }, data: { marketplacePilot: false } });
    await db.$disconnect();
  }
});
