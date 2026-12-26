import { mkdir, readdir, readFile } from 'node:fs/promises';
import { randomBytes, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const directory = 'docs/screenshots/sprint-04.5';
const screenshots = process.env.SPRINT045_SCREENSHOTS === 'true';
async function capture(page: Page, file: string) {
  if (!screenshots) return;
  await mkdir(directory, { recursive: true });
  await page.screenshot({ path: join(directory, file + '.png'), fullPage: true });
}

async function mailLink(email: string, kind: string) {
  const mailbox = process.env.LOCAL_MAILBOX!;
  for (const file of await readdir(mailbox)) {
    const message = JSON.parse(await readFile(join(mailbox, file), 'utf8')) as { to: string; kind: string; text: string };
    if (message.to === email && message.kind === kind) return message.text.trim().split('\n').at(-1)!;
  }
  throw new Error('Yerel posta teslim edilmedi.');
}

test('mobil kayıt ve kurulum, şirket değişimi, ekip ve hesap ekranları', async ({ page, baseURL, browser }) => {
  test.setTimeout(60_000);
  const suffix = randomUUID().slice(0, 8);
  const email = 'fixture-' + suffix + '@sprint04.test';
  const password = randomBytes(27).toString('base64url') + '\u{1F69A}'.repeat(92);
  const resetPassword = randomBytes(27).toString('base64url');
  await page.goto('/register');
  await expect(page.getByRole('heading', { name: 'Hesap oluştur' })).toBeVisible();
  await capture(page, 'register');
  await page.getByRole('combobox', { name: 'Dil' }).selectOption('de');
  await expect(page.getByRole('heading', { name: 'Konto erstellen' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Sprache' }).selectOption('en');
  await expect(page.getByRole('heading', { name: 'Create account' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Language' }).selectOption('tr');
  const access = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(access.violations).toEqual([]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByLabel('Ad', { exact: true }).fill('Kurgusal');
  await page.getByLabel('Soyad', { exact: true }).fill('Test');
  await page.getByLabel('E-posta', { exact: true }).fill(email);
  for (const count of [14, 129]) {
    const invalid = '\u{1F69A}'.repeat(count);
    const field = page.getByLabel('Parola', { exact: true });
    await field.fill(invalid);
    await expect(field).toHaveValue(invalid);
    await page.getByLabel('Parolayı doğrula', { exact: true }).fill(invalid);
    await page.getByRole('button', { name: 'Hesap oluştur' }).click();
    await expect(field).toHaveValue('');
    await expect(field).toHaveAttribute('aria-invalid', 'true');
  }
  await page.getByLabel('Parola', { exact: true }).fill(password);
  await expect(page.getByLabel('Parola', { exact: true })).toHaveValue(password);
  await page.getByLabel('Parolayı doğrula', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Hesap oluştur' }).click();
  await expect(page.getByRole('status')).toHaveText('Uygunsa hesabınız için bir bağlantı gönderildi.');
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(await mailLink(email, 'verify'));
  await capture(page, 'verify-email');
  await page.getByRole('button', { name: 'E-postayı doğrula' }).click();
  await expect(page.getByRole('status')).toHaveText('E-posta doğrulandı. Giriş yapabilirsiniz.');
  await page.goto('/forgot-password');
  await capture(page, 'forgot-password');
  await page.getByLabel('E-posta', { exact: true }).fill(email);
  await page.getByRole('button', { name: 'Bağlantı gönder' }).click();
  await expect(page.getByRole('status')).toHaveText('Uygunsa hesabınız için bir bağlantı gönderildi.');
  await page.goto(await mailLink(email, 'reset'));
  await expect.poll(() => page.evaluate(() => location.hash.length)).toBe(0);
  await capture(page, 'reset-password');
  await page.getByLabel('Parola', { exact: true }).fill(resetPassword);
  await page.getByLabel('Parolayı doğrula', { exact: true }).fill(resetPassword);
  await page.getByRole('button', { name: 'Yeni parola belirle', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Parola yenilendi. Tekrar giriş yapın.');
  await page.goto('/login');
  await capture(page, 'login');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByLabel('E-posta', { exact: true }).fill(email);
  await page.getByLabel('Parola', { exact: true }).fill(resetPassword);
  await page.getByRole('button', { name: 'Giriş yap', exact: true }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(page.getByLabel('Ad', { exact: true })).toHaveValue('Kurgusal');
  await page.getByRole('button', { name: 'Devam et' }).click();
  await expect(page.getByRole('heading', { name: 'Şirket bilgileri ve tercihler' })).toBeVisible();
  await capture(page, 'onboarding-mobile');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.setViewportSize({ width: 1280, height: 900 });
  await capture(page, 'onboarding');
  const alphaName = 'Kurgusal Kuzey ' + suffix;
  for (const [label, value] of Object.entries({
    'Yasal şirket adı': alphaName, 'Görünen şirket adı': alphaName, 'Şehir': 'Bursa',
  })) await page.getByLabel(label, { exact: true }).fill(value);
  await page.getByRole('button', { name: 'Devam et' }).click();
  await page.getByRole('checkbox', { name: /Taşıyıcı/ }).check();
  await page.getByRole('button', { name: 'Devam et' }).click();
  await page.getByLabel('Ülke kodu', { exact: true }).fill('Türkiye');
  await page.getByLabel('Saat dilimi', { exact: true }).fill('Europe/Istanbul');
  await expect(page.getByLabel('Ülke kodu', { exact: true })).toHaveValue('TR');
  await page.getByRole('button', { name: 'Çalışma alanını hazırla' }).click();
  await expect(page).toHaveURL(/private-workspace\?organization=/);
  const selector = page.getByRole('combobox', { name: 'Organizasyon', exact: true });
  await expect(selector).toBeVisible();
  const alpha = await selector.inputValue();

  const betaName = 'Kurgusal Güney ' + suffix;
  const result = await page.request.post('/api/v1/organization-management', {
    headers: { Origin: baseURL! },
    data: { name: betaName, legalName: betaName, country: 'FR', city: 'Lyon', timeZone: 'Europe/Paris', locale: 'tr', currency: 'EUR', activities: ['SHIPPER'] },
  });
  expect(result.status()).toBe(201);
  const beta = (await result.json()).id;
  const cargo = 'Kuzey test paleti ' + suffix;
  const record = await page.request.post('/api/v1/freight-listings', {
    headers: { Origin: baseURL!, 'X-Organization-Id': alpha },
    data: { originCity: 'Bursa', originCountry: 'TR', destinationCity: 'Lyon', destinationCountry: 'FR',
      pickupDate: '2027-03-10', cargo, weightKg: 9000, rateAmount: '1400.20', currency: 'EUR' },
  });
  expect(record.status()).toBe(201);
  await page.reload();
  await expect(page.getByRole('row').filter({ hasText: cargo })).toBeVisible();
  await capture(page, 'dashboard');
  await page.getByRole('button', { name: 'Yük kayıtları', exact: true }).first().click();
  await capture(page, 'private-workspace');
  await page.getByRole('button', { name: 'Açık tema' }).click();
  await capture(page, 'workspace-light');
  const lightAccessibility = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(lightAccessibility.violations).toEqual([]);
  await page.getByRole('button', { name: 'Koyu tema' }).click();
  await capture(page, 'workspace-dark');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('listitem').filter({ hasText: cargo })).toBeVisible();
  await capture(page, 'private-freight-mobile');
  const menu = page.getByRole('button', { name: 'Çalışma alanı menüsü', exact: true });
  await menu.click();
  await expect(page.getByRole('combobox', { name: 'Organizasyon', exact: true })).toBeVisible();
  await expect(page.locator('.private-nav-close')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
  const userMenu = page.getByLabel('Profil', { exact: true });
  await userMenu.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Oturumu kapat' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(userMenu).toBeFocused();
  await expect(page.getByRole('button', { name: 'Oturumu kapat' })).not.toBeVisible();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('button', { name: 'Yeni yük kaydı' }).click();
  await expect(page.getByRole('dialog', { name: 'Yeni yük kaydı' })).toBeVisible();
  await page.keyboard.press('Escape');
  await selector.selectOption(beta);
  await expect(page.getByText('Bu görünümde yük kaydı yok.')).toBeVisible();
  await expect(page.getByRole('form', { name: 'Yeni yük kaydı' })).toHaveCount(0);
  await expect(page.getByText(cargo, { exact: false })).toHaveCount(0);
  await capture(page, 'organization-selector');
  await selector.selectOption(alpha);
  await expect(page.getByRole('row').filter({ hasText: cargo })).toBeVisible();
  await page.getByRole('button', { name: 'Şirket ayarları' }).click();
  await expect(page.getByText('Ticari doğrulama bekleniyor')).toBeVisible();
  await capture(page, 'organization-settings');
  await page.getByRole('button', { name: 'Ekip yönetimi' }).click();
  await expect(page.getByRole('heading', { name: 'Üyeler' })).toBeVisible();
  const invitee = 'dispatch@north.example.test';
  await page.getByRole('button', { name: 'Üye davet et' }).click();
  await page.getByLabel('E-posta', { exact: true }).fill(invitee);
  await page.getByRole('button', { name: 'Davet gönder', exact: true }).click();
  await expect(page.getByText(invitee)).toBeVisible();
  await capture(page, 'invitation');
  const second = await browser.newContext({ baseURL });
  try {
    const invited = await second.newPage();
    await invited.goto(await mailLink(invitee, 'invite'));
    await capture(invited, 'accept-invitation');
    await invited.getByRole('button', { name: 'Giriş yap', exact: true }).click();
    await expect(invited).toHaveURL(/\/login$/);
    await invited.getByLabel('E-posta', { exact: true }).fill(invitee);
    await invited.getByLabel('Parola', { exact: true }).fill(process.env.DEV_SEED_PASSWORD!);
    await invited.getByRole('button', { name: 'Giriş yap', exact: true }).click();
    await expect(invited).toHaveURL(/\/accept-invitation$/);
    await invited.getByRole('button', { name: 'Davet kabulü', exact: true }).click();
    await expect(invited).toHaveURL(/\/private-workspace$/);
  } finally { await second.close(); }
  await page.getByRole('button', { name: 'Yük kayıtları' }).click();
  await page.getByRole('button', { name: 'Ekip yönetimi' }).click();
  const role = page.getByRole('combobox', { name: 'Rol · ' + invitee });
  await expect(role).toHaveValue('VIEWER');
  await role.selectOption('DISPATCHER');
  await expect(role).toHaveValue('DISPATCHER');
  await capture(page, 'team');
  await page.getByRole('button', { name: 'Hesap güvenliği' }).click();
  await expect(page.getByRole('heading', { name: 'Aktif oturumlar' })).toBeVisible();
  await capture(page, 'account-security');
  const workspaceLanguage = page.locator('.private-app .app-tools select').last();
  for (const width of [360, 390, 430, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    for (const language of ['de', 'tr']) {
      await workspaceLanguage.selectOption(language);
      await expect(page.locator('html')).toHaveAttribute('lang', language);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${language} at ${width}px`).toBeLessThanOrEqual(1);
    }
  }
  await page.getByLabel('Profil', { exact: true }).click();
  await page.getByRole('button', { name: 'Oturumu kapat' }).click();
  await expect(page.getByRole('button', { name: 'Giriş yap', exact: true })).toBeVisible();
});
