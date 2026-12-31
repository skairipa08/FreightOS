import { mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const artifacts = 'docs/screenshots/sprint-03';
const password = process.env.DEV_SEED_PASSWORD!;

async function signIn(page: Page, email: string) {
  await page.goto('/private-workspace');
  await page.getByLabel('E-posta').fill(email);
  await page.getByLabel('Parola', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Giriş yap', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Organizasyon', exact: true })).toBeVisible();
  await page.getByRole('navigation').getByRole('button', { name: 'Yük kayıtları', exact: true }).click();
}

test('özel çalışma alanı PostgreSQL kaydını oluşturur, düzenler ve şirketler arasında ayırır', async ({ page, browser, baseURL }) => {
  await signIn(page, 'owner@north.example.test');
  const org = await page.getByRole('combobox', { name: 'Organizasyon', exact: true }).inputValue();
  const suffix = randomUUID().slice(0, 8);
  const cargo = 'Test paleti <Box> & A ' + suffix;
  const updated = 'Düzenlenen palet ' + suffix;
  await page.getByRole('button', { name: 'Yeni yük kaydı' }).click();
  const editor = page.getByRole('dialog', { name: 'Yeni yük kaydı' });
  for (const [label, value] of Object.entries({
    'Yükleme şehri': 'Leipzig', 'Yükleme ülkesi': 'DE',
    'Teslimat şehri': 'Lyon', 'Teslimat ülkesi': 'FR',
    'Yük açıklaması': cargo, 'Yükleme tarihi': '2027-03-10',
    'Ağırlık (kg)': '12000', 'Mesafe (km)': '1080', 'Navlun tutarı': '1280,50',
  })) await editor.getByLabel(label, { exact: true }).fill(value);

  const created = page.waitForResponse(response => response.url().endsWith('/api/v1/freight-listings') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Kaydet' }).click();
  const creation = await created;
  expect(creation.status()).toBe(201);
  const { id } = await creation.json();
  const row = page.getByRole('row').filter({ hasText: cargo });
  await expect(row).toBeVisible();
  await expect(row.locator('box')).toHaveCount(0);
  await row.getByRole('button', { name: 'Düzenle' }).click();
  await page.getByLabel('Yük açıklaması', { exact: true }).fill(updated);
  await page.getByLabel('Mesafe (km)', { exact: true }).clear();
  await page.getByRole('button', { name: 'Kaydet' }).click();
  await expect(page.getByRole('row').filter({ hasText: updated })).toBeVisible();
  await page.reload();
  await page.getByRole('navigation').getByRole('button', { name: 'Yük kayıtları', exact: true }).click();
  await expect(page.getByRole('row').filter({ hasText: updated })).toBeVisible();
  const stored = await page.request.get('/api/v1/freight-listings/' + id, { headers: { 'X-Organization-Id': org } });
  expect(stored.ok()).toBeTruthy();
  expect((await stored.json()).distanceKm).toBeNull();
  const a11y = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(a11y.violations).toEqual([]);
  if (process.env.SPRINT03_SCREENSHOTS === 'true') {
    await mkdir(artifacts, { recursive: true });
    await page.screenshot({ path: artifacts + '/private-freight.png' });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.screenshot({ path: artifacts + '/private-freight-mobile.png' });
    const swagger = await page.context().newPage();
    await swagger.goto('http://127.0.0.1:' + (process.env.FREIGHTOS_E2E_API_PORT ?? '3001') + '/docs');
    await expect(swagger.getByRole('heading', { name: /ZARVEKT Özel Operasyon API/ })).toBeVisible();
    await swagger.screenshot({ path: artifacts + '/swagger.png' });
    await swagger.close();
  }

  const other = await browser.newContext({ baseURL });
  try {
    const second = await other.newPage();
    await signIn(second, 'owner@south.example.test');
    const secondOrg = await second.getByRole('combobox', { name: 'Organizasyon', exact: true }).inputValue();
    expect(secondOrg).not.toBe(org);
    await expect(second.getByText('Bu görünümde yük kaydı yok.')).toBeVisible();
    const denied = await second.request.get('/api/v1/freight-listings/' + id, { headers: { 'X-Organization-Id': secondOrg } });
    expect(denied.status()).toBe(404);
  } finally {
    await other.close();
  }

  await page.getByRole('row').filter({ hasText: updated }).getByRole('button', { name: 'Arşivle' }).click();
  const confirmation = page.getByRole('dialog', { name: 'Arşivle' });
  await expect(confirmation.getByText('Bu yük kaydı arşivlensin mi?')).toBeVisible();
  await confirmation.getByRole('button', { name: 'Arşivle' }).click();
  await expect(page.getByText('Yük kaydı arşivlendi.')).toBeVisible();
  await page.getByRole('combobox', { name: 'Durum', exact: true }).selectOption('ARCHIVED');
  await expect(page.getByRole('row').filter({ hasText: updated })).toBeVisible();

  const demoRequests: string[] = [];
  const collectDemoRequest = (request: import('@playwright/test').Request) => {
    if (new URL(request.url()).pathname.startsWith('/api/v1/')) demoRequests.push(request.url());
  };
  page.on('request', collectDemoRequest);
  await page.goto('/app/marketplace');
  await expect(page.getByRole('heading', { name: 'Pazaryeri', exact: true })).toBeVisible();
  await expect(page.getByText(updated, { exact: false })).toHaveCount(0);
  await page.getByRole('button', { name: 'Demoyu sıfırla' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Demoyu sıfırla' }).click();
  await expect(page.getByText('Demo başlangıç verileri geri yüklendi.')).toBeVisible();
  expect(demoRequests).toEqual([]);
  page.off('request', collectDemoRequest);
  const retained = await page.request.get('/api/v1/freight-listings/' + id, { headers: { 'X-Organization-Id': org } });
  expect(retained.status()).toBe(200);
  expect(await retained.json()).toMatchObject({ cargo: updated, status: 'ARCHIVED' });
  const demoOnly = await browser.newContext({ baseURL });
  try {
    const publicPage = await demoOnly.newPage();
    await publicPage.goto('/app/fleet');
    await expect(publicPage.locator('.workspace')).toHaveAttribute('data-ready', 'true');
    expect((await publicPage.request.get('/api/v1/vehicles', { headers: { 'X-Organization-Id': org } })).status()).toBe(401);
  } finally { await demoOnly.close(); }

  await page.goto('/private-workspace');
  if (process.env.SPRINT075_SCREENSHOTS === 'true') {
    const evidence = 'docs/screenshots/sprint-07.5';
    await mkdir(evidence, { recursive: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.getByRole('table', { name: 'Yük kayıtları' }).or(page.getByText('Bu görünümde kayıt bulunamadı.')).first()).toBeVisible();
    await page.screenshot({ path: evidence + '/ozel-genel-bakis.png', animations: 'disabled' });
    await page.getByRole('navigation').getByRole('button', { name: 'Finans', exact: true }).click();
    await expect(page.locator('.finance-summary-metrics')).toBeVisible();
    await page.screenshot({ path: evidence + '/ozel-finans.png', animations: 'disabled' });
  }
  await page.getByLabel('Profil', { exact: true }).click();
  await page.getByRole('button', { name: 'Oturumu kapat' }).click();
  await expect(page.getByRole('button', { name: 'Giriş yap', exact: true })).toBeVisible();
  expect((await page.request.get('/api/v1/auth/me')).status()).toBe(401);
});

test('SEC-04 private documents use a per-response CSP and keep an anonymous browser signed out', async ({ page }) => {
  const open = async () => {
    const response = await page.goto('/private-workspace');
    expect(response?.status()).toBe(200);
    const headers = response!.headers();
    const scripts = headers['content-security-policy'].split(';').find(value => value.trim().startsWith('script-src '));
    expect(scripts).toContain("'strict-dynamic'");
    expect(scripts).not.toMatch(/unsafe-(inline|eval)/);
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(headers['cache-control']).toContain('no-store');
    const nonce = scripts?.match(/'nonce-([^']+)'/)?.[1];
    expect(nonce).toBeTruthy();
    expect(await page.locator('script[nonce]').first().evaluate(node => (node as HTMLScriptElement).nonce)).toBe(nonce);
    await expect(page.getByLabel('E-posta')).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Organizasyon', exact: true })).toHaveCount(0);
    return nonce;
  };
  const first = await open();
  expect(await open()).not.toBe(first);
  expect(await page.evaluate(async () => (await fetch('/api/v1/organizations')).status)).toBe(401);
});

test('SEC-04 browser API requests stop on a same-origin redirect', async ({ page }) => {
  let followed = false;
  await page.route('**/api/public-status', route => route.fulfill({
    status: 302, headers: { Location: '/api/v1/fixture-destination' },
  }));
  await page.route('**/api/v1/fixture-destination', route => {
    followed = true;
    return route.fulfill({ status: 200, json: { status: 'preview', productionStatus: 'NO-GO' } });
  });
  await page.goto('/trust');
  await expect(page.getByText(/Hizmet durumu doğrulanamadı/)).toBeVisible();
  expect(followed).toBe(false);
});
