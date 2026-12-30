import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PASSWORD_POLICY,
  changePasswordSchema,
  evaluatePasswordConfirmation,
  evaluatePasswordRules,
  registrationSchema,
  resetPasswordSchema,
} from '@freightos/contracts';
import { screenPassword } from '../src/password-policy';

const baseRegistration = {
  firstName: 'Kurgusal',
  lastName: 'Kullanıcı',
  email: 'kurgusal@freightos.test',
  locale: 'tr' as const,
};

test('PASSWORD_POLICY exposes exact SEC-02 backend-enforced policy constants', () => {
  assert.equal(PASSWORD_POLICY.minLength, 15);
  assert.equal(PASSWORD_POLICY.maxLength, 128);
  assert.equal(PASSWORD_POLICY.currentMaxLength, 256);
  assert.equal(PASSWORD_POLICY.trimsWhitespace, false);
  assert.equal(PASSWORD_POLICY.requiresCharacterClasses, false);
  assert.equal(PASSWORD_POLICY.countsUnicodeCodePoints, true);
  assert.equal(PASSWORD_POLICY.rejectsLoneSurrogates, true);
});

test('evaluatePasswordRules and registrationSchema agree on ASCII, Unicode emoji, and lone surrogate boundaries', () => {
  const cases: Array<{ label: string; value: string; expectedLength: number; expectedValid: boolean; expectedUnicode: boolean }> = [
    { label: 'empty', value: '', expectedLength: 0, expectedValid: false, expectedUnicode: true },
    { label: '14 ascii', value: 'a'.repeat(14), expectedLength: 14, expectedValid: false, expectedUnicode: true },
    { label: '15 ascii', value: 'a'.repeat(15), expectedLength: 15, expectedValid: true, expectedUnicode: true },
    { label: 'passphrase lowercase', value: 'pines over a stormy harbour', expectedLength: 27, expectedValid: true, expectedUnicode: true },
    { label: '128 ascii', value: 'a'.repeat(128), expectedLength: 128, expectedValid: true, expectedUnicode: true },
    { label: '129 ascii', value: 'a'.repeat(129), expectedLength: 129, expectedValid: false, expectedUnicode: true },
    { label: '14 emoji (28 utf-16 units)', value: '\u{1F69A}'.repeat(14), expectedLength: 14, expectedValid: false, expectedUnicode: true },
    { label: '15 emoji (30 utf-16 units)', value: '\u{1F69A}'.repeat(15), expectedLength: 15, expectedValid: true, expectedUnicode: true },
    { label: '128 emoji (256 utf-16 units)', value: '\u{1F69A}'.repeat(128), expectedLength: 128, expectedValid: true, expectedUnicode: true },
    { label: '129 emoji (258 utf-16 units)', value: '\u{1F69A}'.repeat(129), expectedLength: 129, expectedValid: false, expectedUnicode: true },
    { label: 'lone high surrogate', value: 'valid-prefix-' + '\uD800' + '-end', expectedLength: 18, expectedValid: false, expectedUnicode: false },
    { label: 'lone low surrogate', value: 'valid-prefix-' + '\uDC00' + '-end', expectedLength: 18, expectedValid: false, expectedUnicode: false },
    { label: 'untrimmed spaces counted', value: ' ' + 'a'.repeat(13) + ' ', expectedLength: 15, expectedValid: true, expectedUnicode: true },
  ];

  for (const item of cases) {
    const evalResult = evaluatePasswordRules(item.value);
    assert.equal(evalResult.length, item.expectedLength, `length for ${item.label}`);
    assert.equal(evalResult.validUnicode, item.expectedUnicode, `validUnicode for ${item.label}`);
    assert.equal(evalResult.valid, item.expectedValid, `valid for ${item.label}`);

    const parsed = registrationSchema.safeParse({
      ...baseRegistration,
      password: item.value,
      passwordConfirmation: item.value,
    });
    assert.equal(parsed.success, item.expectedValid, `registrationSchema for ${item.label}`);
  }
});

test('screenPassword rejects weak/contextual passwords and allows strong passphrases', () => {
  const email = 'deneme@freightos.test';
  for (const weak of [
    'aaaaaaaaaaaaaaa',
    'freightos-safe-passphrase',
    'password123456789',
    'my-deneme-passphrase-1',
    'kurgusal-passphrase-ok',
    'passwordpassword',
  ]) {
    assert.throws(() => screenPassword(weak, email, 'Kurgusal', 'Kullanıcı'), `expected rejection for ${weak}`);
  }
  assert.doesNotThrow(() => screenPassword('pines over a stormy harbour', email, 'Kurgusal', 'Kullanıcı'));
  assert.doesNotThrow(() => screenPassword('mavi daglarda ruzgar esiyor 94', email, 'Kurgusal', 'Kullanıcı'));
});

test('evaluatePasswordConfirmation and schemas enforce exact confirmation matching', () => {
  const validPassword = 'pines over a stormy harbour';
  assert.deepEqual(evaluatePasswordConfirmation(validPassword, ''), { hasConfirmation: false, matches: false });
  assert.deepEqual(evaluatePasswordConfirmation(validPassword, 'farkli parola cumlesi'), { hasConfirmation: true, matches: false });
  assert.deepEqual(evaluatePasswordConfirmation(validPassword, validPassword), { hasConfirmation: true, matches: true });

  const mismatch = registrationSchema.safeParse({
    ...baseRegistration,
    password: validPassword,
    passwordConfirmation: 'farkli parola cumlesi',
  });
  assert.equal(mismatch.success, false);
  assert.deepEqual(mismatch.error.issues.map(issue => issue.path[0]), ['passwordConfirmation']);

  const extraField = registrationSchema.safeParse({
    ...baseRegistration,
    password: validPassword,
    passwordConfirmation: validPassword,
    role: 'OWNER',
  });
  assert.equal(extraField.success, false);

  const resetToken = 'A'.repeat(43);
  assert.equal(
    resetPasswordSchema.safeParse({ token: resetToken, password: validPassword, passwordConfirmation: validPassword }).success,
    true,
  );
  assert.equal(
    resetPasswordSchema.safeParse({ token: resetToken, password: 'short', passwordConfirmation: 'short' }).success,
    false,
  );

  assert.equal(
    changePasswordSchema.safeParse({
      currentPassword: validPassword,
      password: validPassword,
      passwordConfirmation: validPassword,
    }).success,
    false,
  );
  assert.equal(
    changePasswordSchema.safeParse({
      currentPassword: 'old',
      password: validPassword,
      passwordConfirmation: validPassword,
    }).success,
    true,
  );
});
