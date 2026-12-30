'use client';

import { FactorReplacement } from '@/features/accounts/factor-replacement';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  accountProfileInput, emailSchema, mailRequestSchema, registrationSchema, resetPasswordSchema,
  loginSchema, tokenSchema, type Locale,
} from '@freightos/contracts';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Toast } from '@/components/ui/feedback';
import { ApiError, privateApi } from '@/features/private-workspace/api-client';
import { accountRequestLocale, errorKey, localizedError, setAccountLocale, useAccountLocale } from './i18n';
import { AccessShell } from './access-shell';
import { accountApi } from './api';
import { OnboardingProgress, OrganizationForm } from './organization-form';
import { PasswordField, passwordConfirmationError, passwordFieldError } from './password-field';

export { PasswordField };

type Screen = 'login' | 'register' | 'verify' | 'forgot' | 'reset' | 'onboarding' | 'invite';
const inviteStorageKey = 'freightos-invitation-this-tab';
function inviteStored() {
  try { return sessionStorage.getItem(inviteStorageKey); }
  catch { return null; }
}
const formValue = (data: FormData, key: string) => String(data.get(key) ?? '');
function linkToken() {
  return new URLSearchParams(location.hash.slice(1)).get('token') ?? '';
}

export function AccountPage({ screen }: { screen: Screen }) {
  const router = useRouter();
  const { locale, t } = useAccountLocale();
  const formRef = useRef<HTMLFormElement>(null);
  const [mfaRequired, requireMfa] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<'sent' | 'verified' | 'resetDone' | ''>('');
  const [error, setError] = useState<{ message: string } | keyof typeof t | ''>('');
  const [invalidFields, setInvalidFields] = useState<string[]>([]);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [passwordValue, setPasswordValue] = useState('');
  const [confirmationValue, setConfirmationValue] = useState('');
  const emailLinkToken = useRef('');
  const [companyStep, setCompanyStep] = useState(false);
  const [profile, setProfile] = useState<Awaited<ReturnType<typeof accountApi.profile>>>();
  const [profileFailure, setProfileFailure] = useState<unknown>();
  useEffect(() => {
    if (screen !== 'verify' && screen !== 'reset' && screen !== 'invite') return;
    const token = linkToken();
    if (token) {
      emailLinkToken.current = token;
      history.replaceState(history.state, '', location.pathname + location.search);
    }
  }, [screen]);
  useEffect(() => {
    if (screen !== 'onboarding') return;
    const controller = new AbortController();
    void accountApi.profile(controller.signal, accountRequestLocale()).then(data => {
      if (!data.emailVerified) router.replace('/verify-email');
      else setProfile(data);
    }).catch((cause: unknown) => {
      if (controller.signal.aborted) return;
      if (cause instanceof ApiError && cause.status === 401) router.replace('/login');
      else setProfileFailure(cause);
    });
    return () => controller.abort();
  }, [router, screen]);

  function clearFieldError(field: string) {
    setFieldErrors(current => {
      if (!(field in current)) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
    setInvalidFields(current => current.filter(item => item !== field));
  }

  function focusFirstInvalid(form: HTMLFormElement, fields: string[]) {
    for (const field of fields) {
      if (!field) continue;
      const element = form.elements.namedItem(field);
      if (element instanceof HTMLElement) {
        element.focus();
        return;
      }
    }
    const fallback = form.querySelector<HTMLElement>('[aria-invalid="true"]');
    fallback?.focus();
  }

  function mapValidationErrors(
    fields: string[],
    values: { firstName: string; lastName: string; email: string; password: string; passwordConfirmation: string },
    fromServer: boolean,
  ) {
    const mapped: Record<string, string> = {};
    for (const field of fields) {
      if (field === 'firstName' || field === 'lastName') {
        mapped[field] = t.nameErrorRequired;
      } else if (field === 'email') {
        mapped.email = t.emailErrorInvalid;
      } else if (field === 'password') {
        const localError = passwordFieldError(values.password, t);
        mapped.password = localError || (fromServer ? t.passwordErrorWeak : t.passwordErrorRequired);
      } else if (field === 'passwordConfirmation') {
        mapped.passwordConfirmation = passwordConfirmationError(values.password, values.passwordConfirmation, t)
          || t.passwordConfirmationErrorMismatch;
      } else if (field === 'token') {
        mapped.token = t.tokenErrorInvalid;
      }
    }
    if (fields.includes('email') && !emailSchema.safeParse(values.email).success) {
      mapped.email = t.emailErrorInvalid;
    }
    return mapped;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const email = formValue(data, 'email');
    // Read actual submitted DOM values so password-manager/Safari/iCloud autofill is never overridden by stale React state.
    const password = formValue(data, 'password');
    const passwordConfirmation = formValue(data, 'passwordConfirmation');
    const firstName = formValue(data, 'firstName');
    const lastName = formValue(data, 'lastName');
    const action = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('data-action');
    setPending(true);
    setError('');
    setInvalidFields([]);
    setFieldErrors({});
    setMessage('');
    let succeeded = false;
    let mfaChallenge = false;
    try {
      if (screen === 'login') {
        const input = loginSchema.parse({ email, password, code: formValue(data, 'code') || undefined });
        await privateApi.login(input);
        succeeded = true;
        const [profile, orgs] = await Promise.all([accountApi.profile(), privateApi.organizations(1)]);
        setAccountLocale(profile.locale);
        router.replace(!profile.emailVerified ? '/verify-email' : inviteStored() ? '/accept-invitation' :
          orgs.total === 0 ? '/onboarding' : '/private-workspace');
      } else if (screen === 'register') {
        await accountApi.register(registrationSchema.parse({ firstName, lastName, email, password, passwordConfirmation, locale }));
        succeeded = true;
        setMessage('sent');
        setPasswordValue('');
        setConfirmationValue('');
        form.reset();
      } else if (screen === 'forgot' || action === 'resend') {
        const input = mailRequestSchema.parse({ email, locale });
        if (screen === 'forgot') await accountApi.forgot(input);
        else await accountApi.requestVerification(input);
        succeeded = true;
        setMessage('sent');
      } else if (screen === 'verify') {
        const { token } = tokenSchema.parse({ token: formValue(data, 'token') || emailLinkToken.current });
        await accountApi.verify(token);
        succeeded = true;
        emailLinkToken.current = '';
        setMessage('verified');
      } else if (screen === 'reset') {
        await accountApi.reset(resetPasswordSchema.parse({ token: formValue(data, 'token') || emailLinkToken.current, code: formValue(data, 'code') || undefined, password, passwordConfirmation }));
        succeeded = true;
        emailLinkToken.current = '';
        setMessage('resetDone');
        setPasswordValue('');
        setConfirmationValue('');
        form.reset();
      } else if (screen === 'invite') {
        const { token } = tokenSchema.parse({ token: formValue(data, 'token') || emailLinkToken.current || inviteStored() });
        if (action === 'signin') {
          sessionStorage.setItem(inviteStorageKey, token);
          succeeded = true;
          router.push('/login');
        } else {
          await accountApi.accept(token);
          succeeded = true;
          sessionStorage.removeItem(inviteStorageKey);
          emailLinkToken.current = '';
          router.replace('/private-workspace');
        }
      } else {
        setProfile(await accountApi.update(accountProfileInput.parse({ firstName, lastName, locale })));
        succeeded = true;
        setCompanyStep(true);
      }
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === 'MFA_REQUIRED') {
        mfaChallenge = true;
        if (screen === 'reset') {
          setPasswordValue(password);
          setConfirmationValue(passwordConfirmation);
        }
        if (mfaRequired) setError('bad');
        requireMfa(true);
      } else {
        const fromServer = cause instanceof ApiError && cause.status === 400 && Boolean(cause.fields?.length);
        const issueFields = cause && typeof cause === 'object' && 'issues' in cause && Array.isArray(cause.issues)
          ? cause.issues.map(issue => String(issue.path?.[0] ?? '')).filter(Boolean)
          : fromServer
            ? (cause as ApiError).fields ?? []
            : [];
        const mapped = (screen === 'register' || screen === 'reset') && issueFields.length
          ? mapValidationErrors(issueFields, { firstName, lastName, email, password, passwordConfirmation }, fromServer)
          : {};
        if (issueFields.length) setInvalidFields(issueFields);
        if (Object.keys(mapped).length) setFieldErrors(mapped);
        const firstMappedError = issueFields.map(field => mapped[field]).find(Boolean);
        if (cause instanceof Error && cause.name === 'ZodError') {
          setError(firstMappedError ? { message: firstMappedError } : 'bad');
        } else if (fromServer && firstMappedError) {
          setError({ message: firstMappedError });
        } else {
          setError(errorKey(cause));
        }
        if (issueFields.length) {
          requestAnimationFrame(() => focusFirstInvalid(form, issueFields));
        }
      }
    } finally {
      // Always clear one-time codes and current-password fields on failed or completed attempts (including MFA challenges).
      for (const entry of form.querySelectorAll<HTMLInputElement>('input[autocomplete="one-time-code"],input[autocomplete="current-password"]')) {
        entry.value = '';
      }
      // Preserve SEC-02 clearing on registration submits and non-MFA reset completions/failures;
      // keep new password editable during an MFA step-up challenge on reset while clearing OTP immediately.
      if (screen === 'register' || (screen === 'reset' && (succeeded || !mfaChallenge))) {
        for (const entry of form.querySelectorAll<HTMLInputElement>('input[autocomplete="new-password"]')) {
          entry.value = '';
        }
        setPasswordValue('');
        setConfirmationValue('');
      }
      setPending(false);
    }
  }

  return (
    <AccessShell title={t[screen]} wide={screen === 'onboarding'}>
        {screen === 'onboarding' && !companyStep && <OnboardingProgress stage={0} />}
        {screen === 'onboarding' && !profile ? (
          profileFailure ? <p role="alert">{localizedError(profileFailure, t)}</p> : <p role="status">{t.loading}</p>
        ) : screen === 'onboarding' && companyStep ? (
          <OrganizationForm create onBack={() => setCompanyStep(false)} />
        ) : (
          <>
            <form
              ref={formRef}
              className="private-panel private-login"
              onSubmit={submit}
              noValidate={screen === 'register' || screen === 'reset'}
              key={screen}
            >
              {(screen === 'register' || screen === 'onboarding') && <>
                <FormField label={t.first}>
                  <input
                    name="firstName"
                    required
                    maxLength={80}
                    autoComplete="given-name"
                    enterKeyHint="next"
                    defaultValue={profile?.firstName ?? ''}
                    aria-invalid={invalidFields.includes('firstName') ? 'true' : 'false'}
                    onChange={() => clearFieldError('firstName')}
                  />
                </FormField>
                {fieldErrors.firstName && <p className="field-error" role="alert">{fieldErrors.firstName}</p>}
                <FormField label={t.last}>
                  <input
                    name="lastName"
                    required
                    maxLength={80}
                    autoComplete="family-name"
                    enterKeyHint="next"
                    defaultValue={profile?.lastName ?? ''}
                    aria-invalid={invalidFields.includes('lastName') ? 'true' : 'false'}
                    onChange={() => clearFieldError('lastName')}
                  />
                </FormField>
                {fieldErrors.lastName && <p className="field-error" role="alert">{fieldErrors.lastName}</p>}
              </>}
              {(screen === 'login' || screen === 'register' || screen === 'forgot') && <>
                <FormField label={t.email}>
                  <input
                    name="email"
                    required
                    type="email"
                    maxLength={254}
                    spellCheck={false}
                    autoCapitalize="none"
                    autoCorrect="off"
                    enterKeyHint="next"
                    aria-invalid={invalidFields.includes('email') ? 'true' : 'false'}
                    autoComplete={screen === 'login' ? 'username' : 'email'}
                    onChange={() => clearFieldError('email')}
                  />
                </FormField>
                {fieldErrors.email && <p className="field-error" role="alert">{fieldErrors.email}</p>}
              </>}
              {(screen === 'login' || screen === 'register' || screen === 'reset') && (
                <PasswordField
                  name="password"
                  label={t.password}
                  current={screen === 'login'}
                  invalid={invalidFields.includes('password')}
                  value={screen === 'register' || screen === 'reset' ? passwordValue : undefined}
                  onValueChange={screen === 'register' || screen === 'reset' ? next => {
                    setPasswordValue(next);
                    clearFieldError('password');
                    if (fieldErrors.passwordConfirmation && next === confirmationValue) {
                      clearFieldError('passwordConfirmation');
                    }
                  } : undefined}
                  error={fieldErrors.password}
                  enterKeyHint={screen === 'login' ? 'done' : 'next'}
                />
              )}
              {(screen === 'login' || screen === 'reset') && mfaRequired && <label>{locale === 'tr' ? 'Doğrulama veya kurtarma kodu' : locale === 'de' ? 'Bestätigungs- oder Wiederherstellungscode' : 'Authenticator or recovery code'}
        <input name="code" type="password" required autoComplete="one-time-code" maxLength={32} />
      </label>}
              {(screen === 'register' || screen === 'reset') && (
                <PasswordField
                  name="passwordConfirmation"
                  label={t.confirmation}
                  invalid={invalidFields.includes('passwordConfirmation')}
                  value={confirmationValue}
                  onValueChange={next => {
                    setConfirmationValue(next);
                    clearFieldError('passwordConfirmation');
                  }}
                  compareTo={passwordValue}
                  error={fieldErrors.passwordConfirmation}
                  enterKeyHint="done"
                />
              )}
              {(screen === 'verify' || screen === 'reset' || screen === 'invite') && <>
                <p>{t.instructions}</p>
                <FormField label={t.code}><input name="token" maxLength={43} autoComplete="off" spellCheck={false} aria-invalid={invalidFields.includes('token') ? 'true' : 'false'} onChange={() => clearFieldError('token')} /></FormField>
                {fieldErrors.token && <p className="field-error" role="alert">{fieldErrors.token}</p>}
              </>}
              {message && <Toast>{t[message]}</Toast>}
              {error && <p role="alert">{typeof error === 'string' ? t[error] : error.message}</p>}
              <Button type="submit" disabled={pending}>{pending ? t.loading : screen === 'forgot' ? t.send :
                screen === 'onboarding' ? t.continue : t[screen]}</Button>
              {screen === 'invite' && <Button type="submit" className="secondary" data-action="signin" disabled={pending}>{t.login}</Button>}
            </form>
            {screen === 'login' && mfaRequired && <FactorReplacement />}
            {screen === 'verify' && (
              <form className="private-panel private-login" onSubmit={submit}>
                <FormField label={t.email}><input name="email" required type="email" autoComplete="email" /></FormField>
                <Button type="submit" data-action="resend" disabled={pending}>{t.resend}</Button>
              </form>
            )}
          </>
        )}
        <nav className="account-links private-actions" aria-label={t.profile}>
          {screen !== 'login' && <Link href="/login">{t.login}</Link>}
          {screen !== 'register' && screen !== 'onboarding' && <Link href="/register">{t.register}</Link>}
          {(screen === 'login' || screen === 'reset') && <Link href="/forgot-password">{t.forgot}</Link>}
          {screen === 'onboarding' && <Link href="/private-workspace?view=security">{t.security}</Link>}
          {screen === 'onboarding' && <Link href="/accept-invitation">{t.invite}</Link>}
          {(screen === 'onboarding' || screen === 'login') && <Link href="/pilot-baslangic">
            {locale === 'tr' ? 'Pilot başlangıcı' : locale === 'de' ? 'Pilot-Einstieg' : 'Pilot quick start'}
          </Link>}
          {screen === 'register' && <Link href="/verify-email">{t.verify}</Link>}
          {screen === 'register' && <>
            <Link href="/legal/terms" target="_blank" rel="noopener">{locale === 'tr' ? 'Hizmet koşulları' : locale === 'de' ? 'Bedingungen (TR)' : 'Terms (TR)'}</Link>
            <Link href="/legal/privacy" target="_blank" rel="noopener">{locale === 'tr' ? 'Gizlilik ve KVKK' : locale === 'de' ? 'Datenschutz (TR)' : 'Privacy (TR)'}</Link>
          </>}
        </nav>
    </AccessShell>
  );
}

export function profileInput(form: HTMLFormElement, locale: Locale) {
  const values = new FormData(form);
  return accountProfileInput.parse({ firstName: formValue(values, 'firstName'), lastName: formValue(values, 'lastName'), locale });
}
