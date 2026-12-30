import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const validPassword = 'pines over a stormy harbour';

test('registration password requirements, Unicode code-point counter, matching and toggles', async ({ page }) => {
  await page.goto('/register');
  await expect(page.getByRole('heading', { name: 'Hesap oluştur' })).toBeVisible();

  const passwordInput = page.getByLabel('Parola', { exact: true });
  const confirmInput = page.getByLabel('Parolayı doğrula', { exact: true });
  const requirements = page.getByTestId('password-requirements');
  const minRule = requirements.locator('[data-rule="min-length"]');
  const maxRule = requirements.locator('[data-rule="max-length"]');
  const charCount = page.getByTestId('password-char-count');
  const matchStatus = page.getByTestId('password-match-status');

  // Requirements panel is clearly visible below the password input.
  await expect(requirements).toBeVisible();
  const passwordBox = await passwordInput.boundingBox();
  const reqBox = await requirements.boundingBox();
  expect(passwordBox).not.toBeNull();
  expect(reqBox).not.toBeNull();
  expect(reqBox!.y).toBeGreaterThan(passwordBox!.y + passwordBox!.height - 1);

  // Initial state: neutral and aria-invalid="false".
  await expect(passwordInput).toHaveAttribute('aria-invalid', 'false');
  await expect(confirmInput).toHaveAttribute('aria-invalid', 'false');
  await expect(minRule).toHaveAttribute('data-state', 'neutral');
  await expect(charCount).toContainText('0 / 128');

  // Unicode code-point boundaries: 14 emoji (28 UTF-16 units) < 15 code points.
  await passwordInput.fill('\u{1F69A}'.repeat(14));
  await expect(charCount).toContainText('14 / 128');
  await expect(minRule).toHaveAttribute('data-state', 'neutral');
  await passwordInput.blur();
  await expect(minRule).toHaveAttribute('data-state', 'error');

  // 15 emoji: exact minimum boundary -> met.
  await passwordInput.fill('\u{1F69A}'.repeat(15));
  await expect(charCount).toContainText('15 / 128');
  await expect(minRule).toHaveAttribute('data-state', 'met');
  await expect(maxRule).toHaveAttribute('data-state', 'met');

  // 128 emoji (256 UTF-16 units): MUST NOT be truncated and MUST be valid.
  await passwordInput.fill('\u{1F69A}'.repeat(128));
  await expect(charCount).toContainText('128 / 128');
  await expect(minRule).toHaveAttribute('data-state', 'met');
  await expect(maxRule).toHaveAttribute('data-state', 'met');

  // 129 emoji: exceeds maximum boundary -> error.
  await passwordInput.fill('\u{1F69A}'.repeat(129));
  await expect(charCount).toContainText('129 / 128');
  await expect(maxRule).toHaveAttribute('data-state', 'error');

  // Live confirmation matching: mismatch -> match.
  await passwordInput.fill(validPassword);
  await confirmInput.fill('yanlis parola degeri');
  await expect(matchStatus).toHaveAttribute('data-match-state', 'mismatch');
  await expect(matchStatus).toContainText('Parolalar eşleşmiyor');

  await confirmInput.fill(validPassword);
  await expect(matchStatus).toHaveAttribute('data-match-state', 'match');
  await expect(matchStatus).toContainText('Parolalar eşleşiyor');

  // Independent accessible show/hide toggles via mouse and keyboard.
  const toggles = page.locator('.password-toggle');
  await expect(toggles).toHaveCount(2);
  const firstToggle = toggles.nth(0);
  const secondToggle = toggles.nth(1);
  await expect(firstToggle).toHaveAttribute('aria-pressed', 'false');
  await expect(firstToggle).toHaveAttribute('aria-controls', (await passwordInput.getAttribute('id'))!);
  await firstToggle.focus();
  await page.keyboard.press('Enter');
  await expect(firstToggle).toHaveAttribute('aria-pressed', 'true');
  await expect(passwordInput).toHaveAttribute('type', 'text');
  await expect(confirmInput).toHaveAttribute('type', 'password');
  await page.keyboard.press('Space');
  await expect(passwordInput).toHaveAttribute('type', 'password');

  await secondToggle.click();
  await expect(secondToggle).toHaveAttribute('aria-pressed', 'true');
  await expect(confirmInput).toHaveAttribute('type', 'text');
  await secondToggle.click();
  await expect(confirmInput).toHaveAttribute('type', 'password');

  // Accessibility scan in TR (and EN/DE localization smoke check).
  const axeTr = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(axeTr.violations).toEqual([]);

  await page.getByRole('combobox', { name: 'Dil' }).selectOption('en');
  await expect(requirements).toContainText('Password requirements');
  await expect(matchStatus).toContainText('Passwords match.');
  await page.getByRole('combobox', { name: 'Language' }).selectOption('de');
  await expect(requirements).toContainText('Passwortanforderungen');
  await expect(matchStatus).toContainText('Passwörter stimmen überein.');
});

test('actionable validation errors preserve entered passwords and explain weak-password rejection', async ({ page }) => {
  await page.goto('/register');
  await page.getByLabel('Ad', { exact: true }).fill('Deneme');
  await page.getByLabel('Soyad', { exact: true }).fill('Kullanıcı');
  await page.getByLabel('E-posta', { exact: true }).fill('deneme@freightos.test');
  const passwordInput = page.getByLabel('Parola', { exact: true });
  const confirmInput = page.getByLabel('Parolayı doğrula', { exact: true });

  // Client validation: short password focuses password and preserves value.
  await passwordInput.fill('kisa parola');
  await confirmInput.fill('kisa parola');
  await page.getByRole('button', { name: 'Hesap oluştur' }).click();
  await expect(passwordInput).toHaveAttribute('aria-invalid', 'true');
  await expect(passwordInput).toBeFocused();
  await expect(passwordInput).toHaveValue('kisa parola');
  await expect(page.locator('.field-error').first()).toContainText('en az 15 karakter');

  // Client validation: mismatch focuses confirmation and preserves values.
  await passwordInput.fill(validPassword);
  await confirmInput.fill('baska bir parola degeri');
  await page.getByRole('button', { name: 'Hesap oluştur' }).click();
  await expect(confirmInput).toHaveAttribute('aria-invalid', 'true');
  await expect(confirmInput).toBeFocused();
  await expect(confirmInput).toHaveValue('baska bir parola degeri');
  await expect(page.locator('.field-error').first()).toContainText('eşleşmiyor');

  // Backend 400 weak-password rejection (fields: ['password'] when local length/Unicode check passed).
  await page.route('**/api/v1/account/register', async route => {
    await route.fulfill({
      status: 400,
      contentType: 'application/json',
      body: JSON.stringify({
        statusCode: 400,
        code: 'INVALID_REQUEST',
        message: 'İstek geçersiz.',
        requestId: '00000000-0000-4000-8000-000000000001',
        fields: ['password'],
      }),
    });
  });
  await passwordInput.fill('freightos-passphrase-123');
  await confirmInput.fill('freightos-passphrase-123');
  await page.getByRole('button', { name: 'Hesap oluştur' }).click();
  await expect(passwordInput).toHaveAttribute('aria-invalid', 'true');
  await expect(passwordInput).toHaveValue('freightos-passphrase-123');
  await expect(page.locator('.field-error').first()).toContainText('çok yaygın');

  // Successful 202 response clears passwords and shows neutral accepted status.
  await page.unroute('**/api/v1/account/register');
  await page.route('**/api/v1/account/register', async route => {
    await route.fulfill({
      status: 202,
      contentType: 'application/json',
      body: JSON.stringify({ status: 'accepted' }),
    });
  });
  await passwordInput.fill(validPassword);
  await confirmInput.fill(validPassword);
  await page.getByRole('button', { name: 'Hesap oluştur' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Uygunsa hesabınız için bir bağlantı gönderildi.' })).toBeVisible();
  await expect(passwordInput).toHaveValue('');
  await expect(confirmInput).toHaveValue('');
});

test('phone and iPad responsive layout has no overflow and proper touch targets', async ({ page }) => {
  const viewports = [
    { name: 'small-phone', width: 360, height: 740 },
    { name: 'iphone', width: 390, height: 844 },
    { name: 'large-phone', width: 430, height: 932 },
    { name: 'ipad-portrait', width: 768, height: 1024 },
    { name: 'ipad-air', width: 820, height: 1180 },
    { name: 'ipad-landscape', width: 1024, height: 768 },
    { name: 'desktop', width: 1280, height: 900 },
  ];

  for (const vp of viewports) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto('/register');
    await expect(page.getByTestId('password-requirements')).toBeVisible();

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `${vp.name} horizontal overflow`).toBeLessThanOrEqual(1);

    const metrics = await page.evaluate(() => {
      const input = document.querySelector<HTMLInputElement>('input[name="password"]')!;
      const toggle = document.querySelector<HTMLButtonElement>('.password-toggle')!;
      const inputRect = input.getBoundingClientRect();
      const toggleRect = toggle.getBoundingClientRect();
      return {
        inputHeight: inputRect.height,
        toggleWidth: toggleRect.width,
        toggleHeight: toggleRect.height,
        inputFontSize: parseFloat(getComputedStyle(input).fontSize),
      };
    });

    expect(metrics.inputHeight, `${vp.name} password input height`).toBeGreaterThanOrEqual(44);
    expect(metrics.toggleWidth, `${vp.name} toggle width`).toBeGreaterThanOrEqual(44);
    expect(metrics.toggleHeight, `${vp.name} toggle height`).toBeGreaterThanOrEqual(42);
    if (vp.width <= 800) {
      expect(metrics.inputFontSize, `${vp.name} input font size`).toBeGreaterThanOrEqual(16);
    }
  }
});
