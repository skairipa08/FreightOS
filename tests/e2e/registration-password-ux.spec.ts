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

  // Live screen-reader status uses honest local-format wording (server screening remains authoritative).
  await expect(requirements).toContainText('Uzunluk ve karakter biçimi uygun.');
  await expect(requirements).not.toContainText('Tüm parola gereksinimleri sağlandı.');

  await page.getByRole('combobox', { name: 'Dil' }).selectOption('en');
  await expect(requirements).toContainText('Password format requirements');
  await expect(requirements).toContainText('Server-side security screening runs on submit.');
  await expect(matchStatus).toContainText('Passwords match.');
  await page.getByRole('combobox', { name: 'Language' }).selectOption('de');
  await expect(requirements).toContainText('Passwort-Formatanforderungen');
  await expect(matchStatus).toContainText('Passwörter stimmen überein.');
});

test('autofill direct DOM values are submitted without stale React state', async ({ page }) => {
  await page.goto('/register');
  await page.getByLabel('Ad', { exact: true }).fill('Autofill');
  await page.getByLabel('Soyad', { exact: true }).fill('Tester');
  await page.getByLabel('E-posta', { exact: true }).fill('autofill@freightos.test');

  const autofilledPassword = 'mavi daglarda ruzgar esiyor 94';
  let submittedBody: Record<string, unknown> | undefined;
  await page.route('**/api/v1/account/register', async route => {
    submittedBody = route.request().postDataJSON() as Record<string, unknown>;
    await route.fulfill({
      status: 202,
      contentType: 'application/json',
      body: JSON.stringify({ status: 'accepted' }),
    });
  });

  // Simulate Safari/iCloud Keychain setting DOM value directly without firing React input/onChange.
  await page.evaluate(value => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    for (const name of ['password', 'passwordConfirmation']) {
      const el = document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
      setter.call(el, value);
    }
  }, autofilledPassword);

  await page.getByRole('button', { name: 'Hesap oluştur' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Uygunsa hesabınız için bir bağlantı gönderildi.' })).toBeVisible();
  expect(submittedBody?.password).toBe(autofilledPassword);
  expect(submittedBody?.passwordConfirmation).toBe(autofilledPassword);
});

test('MFA login and reset clear current-password and OTP on every attempt', async ({ page }) => {
  // Login MFA path: current-password and OTP must be cleared on MFA_REQUIRED and failed submit.
  await page.route('**/api/v1/auth/login', async route => {
    await route.fulfill({
      status: 403,
      contentType: 'application/json',
      body: JSON.stringify({
        statusCode: 403,
        code: 'MFA_REQUIRED',
        message: 'Güncel iki aşamalı doğrulama gerekli.',
        requestId: '00000000-0000-4000-8000-000000000002',
      }),
    });
  });

  await page.goto('/login');
  const loginForm = page.locator('form.private-login').first();
  const loginPassword = loginForm.getByLabel('Parola', { exact: true });
  await loginForm.getByLabel('E-posta', { exact: true }).fill('mfa@freightos.test');
  await loginPassword.fill('old-secret-password');
  await loginForm.getByRole('button', { name: 'Giriş yap', exact: true }).click();
  const loginOtp = loginForm.locator('input[autocomplete="one-time-code"]');
  await expect(loginOtp).toBeVisible();
  await expect(loginPassword).toHaveValue('');

  await loginPassword.fill('old-secret-password');
  await loginOtp.fill('123456');
  await loginForm.getByRole('button', { name: 'Giriş yap', exact: true }).click();
  await expect(loginPassword).toHaveValue('');
  await expect(loginOtp).toHaveValue('');

  // Reset MFA path: OTP cleared on MFA_REQUIRED while new password stays editable until 200 success.
  let resetCalls = 0;
  await page.route('**/api/v1/account/password/reset', async route => {
    resetCalls += 1;
    if (resetCalls === 1) {
      await route.fulfill({
        status: 403,
        contentType: 'application/json',
        body: JSON.stringify({
          statusCode: 403,
          code: 'MFA_REQUIRED',
          message: 'İki aşamalı doğrulama gerekli.',
          requestId: '00000000-0000-4000-8000-000000000003',
        }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ status: 'accepted' }),
    });
  });

  await page.goto('/reset-password#token=' + 'A'.repeat(43));
  // Wait for client hydration to consume the URL fragment token before filling controlled inputs.
  await expect(page).toHaveURL(/\/reset-password$/);
  const resetPassword = page.getByLabel('Parola', { exact: true });
  const resetConfirm = page.getByLabel('Parolayı doğrula', { exact: true });
  await resetPassword.fill(validPassword);
  await resetConfirm.fill(validPassword);
  await expect(resetPassword).toHaveValue(validPassword);
  await expect(resetConfirm).toHaveValue(validPassword);
  await page.getByRole('button', { name: 'Yeni parola belirle', exact: true }).click();

  const resetOtp = page.locator('input[autocomplete="one-time-code"]');
  await expect(resetOtp).toBeVisible();
  await expect(resetPassword).toHaveValue(validPassword);
  await resetOtp.fill('654321');
  await page.getByRole('button', { name: 'Yeni parola belirle', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Parola yenilendi. Tekrar giriş yapın.' })).toBeVisible();
  await expect(resetPassword).toHaveValue('');
  await expect(resetConfirm).toHaveValue('');
  await expect(resetOtp).toHaveValue('');
});

test('password-change UI enforces clearing, weak-password feedback and MFA challenge', async ({ page }) => {
  const userId = '00000000-0000-4000-8000-000000000010';
  const orgId = '00000000-0000-4000-8000-000000000020';

  await page.route('**/api/v1/auth/me', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ id: userId, email: 'security@freightos.test', expiresAt: '2030-01-01T00:00:00.000Z' }),
    });
  });
  await page.route('**/api/v1/organizations*', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ page: 1, limit: 50, total: 1, items: [{ id: orgId, name: 'Test Logistics', role: 'OWNER' }] }),
    });
  });
  await page.route('**/api/v1/account', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ id: userId, email: 'security@freightos.test', firstName: 'Deneme', lastName: 'Yönetici', locale: 'tr', emailVerified: true }),
    });
  });
  await page.route('**/api/v1/account/sessions', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([{ id: '00000000-0000-4000-8000-000000000030', createdAt: '2026-12-30T00:00:00.000Z', expiresAt: '2026-12-31T00:00:00.000Z', current: true }]),
    });
  });

  let changeCall = 0;
  await page.route('**/api/v1/account/password/change', async route => {
    changeCall += 1;
    if (changeCall === 1) {
      await route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({ statusCode: 400, code: 'INVALID_REQUEST', message: 'İstek geçersiz.', requestId: '00000000-0000-4000-8000-000000000040', fields: ['password'] }),
      });
      return;
    }
    if (changeCall === 2) {
      await route.fulfill({
        status: 403,
        contentType: 'application/json',
        body: JSON.stringify({ statusCode: 403, code: 'MFA_REQUIRED', message: 'Güncel iki aşamalı doğrulama gerekli.', requestId: '00000000-0000-4000-8000-000000000041' }),
      });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'accepted' }) });
  });

  await page.goto('/private-workspace?view=security');
  const changeForm = page.locator('form.private-login').filter({ has: page.getByRole('heading', { name: 'Parolayı değiştir' }) });
  const currentInput = changeForm.getByLabel('Mevcut parola', { exact: true });
  const newInput = changeForm.getByLabel('Parola', { exact: true });
  const confirmInput = changeForm.getByLabel('Parolayı doğrula', { exact: true });
  const submitBtn = changeForm.getByRole('button', { name: 'Parolayı değiştir' });

  await expect(changeForm.getByTestId('password-requirements')).toBeVisible();

  // 1) Local same-as-current error clears currentPassword immediately and preserves new password for editing.
  await currentInput.fill(validPassword);
  await newInput.fill(validPassword);
  await confirmInput.fill(validPassword);
  await submitBtn.click();
  await expect(currentInput).toHaveValue('');
  await expect(newInput).toHaveValue(validPassword);
  await expect(changeForm.locator('.field-error').first()).toContainText('farklı olmalıdır');

  // 2) Server 400 weak-password rejection clears currentPassword and displays localized actionable message.
  await currentInput.fill('old-current-secret');
  await newInput.fill('freightos-passphrase-123');
  await confirmInput.fill('freightos-passphrase-123');
  await submitBtn.click();
  await expect(currentInput).toHaveValue('');
  await expect(newInput).toHaveValue('freightos-passphrase-123');
  await expect(changeForm.locator('.field-error').first()).toContainText('çok yaygın');

  // 3) MFA_REQUIRED reveals OTP field and clears currentPassword.
  await currentInput.fill('old-current-secret');
  await newInput.fill(validPassword);
  await confirmInput.fill(validPassword);
  await submitBtn.click();
  const otpInput = changeForm.locator('input[autocomplete="one-time-code"]');
  await expect(otpInput).toBeVisible();
  await expect(currentInput).toHaveValue('');

  // 4) Completed submit clears currentPassword, newPassword, confirmation, and OTP.
  await currentInput.fill('old-current-secret');
  await otpInput.fill('123456');
  await submitBtn.click();
  await expect(page.getByRole('status').filter({ hasText: 'Değişiklik kaydedildi.' })).toBeVisible();
  await expect(currentInput).toHaveValue('');
  await expect(newInput).toHaveValue('');
  await expect(confirmInput).toHaveValue('');
  await expect(otpInput).toHaveCount(0);
});

test('actionable validation errors clear registration passwords per SEC-02 and explain weak-password rejection', async ({ page }) => {
  await page.goto('/register');
  await page.getByLabel('Ad', { exact: true }).fill('Deneme');
  await page.getByLabel('Soyad', { exact: true }).fill('Kullanıcı');
  await page.getByLabel('E-posta', { exact: true }).fill('deneme@freightos.test');
  const passwordInput = page.getByLabel('Parola', { exact: true });
  const confirmInput = page.getByLabel('Parolayı doğrula', { exact: true });

  // Client validation: short password focuses password, clears sensitive inputs per SEC-02, and keeps actionable feedback.
  await passwordInput.fill('kisa parola');
  await confirmInput.fill('kisa parola');
  await page.getByRole('button', { name: 'Hesap oluştur' }).click();
  await expect(passwordInput).toHaveAttribute('aria-invalid', 'true');
  await expect(passwordInput).toBeFocused();
  await expect(passwordInput).toHaveValue('');
  await expect(confirmInput).toHaveValue('');
  await expect(page.locator('.field-error').first()).toContainText('en az 15 karakter');

  // Client validation: mismatch focuses confirmation, clears sensitive inputs per SEC-02, and keeps actionable feedback.
  await passwordInput.fill(validPassword);
  await confirmInput.fill('baska bir parola degeri');
  await page.getByRole('button', { name: 'Hesap oluştur' }).click();
  await expect(confirmInput).toHaveAttribute('aria-invalid', 'true');
  await expect(confirmInput).toBeFocused();
  await expect(passwordInput).toHaveValue('');
  await expect(confirmInput).toHaveValue('');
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
  await expect(passwordInput).toHaveValue('');
  await expect(confirmInput).toHaveValue('');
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
