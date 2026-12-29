'use client';

import { FactorReplacement } from '@/features/accounts/factor-replacement';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import {
  accountProfileInput, mailRequestSchema, registrationSchema, resetPasswordSchema,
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

export function PasswordField({ name, label, current = false, invalid = false }: {
  name: string; label: string; current?: boolean; invalid?: boolean;
}) {
  const { t } = useAccountLocale();
  const id = useId();
  const [show, setShow] = useState(false);
  const hint = !current && name === 'password';
  return <div className="account-password">
    <label htmlFor={id}>{label}</label>
    <div className="password-control">
      <input id={id} name={name} type={show ? 'text' : 'password'} required aria-invalid={invalid || undefined}
        aria-describedby={hint ? id + '-hint' : undefined} maxLength={current ? 256 : undefined}
        autoComplete={current ? 'current-password' : 'new-password'} />
      <button type="button" aria-label={show ? t.hide : t.show} aria-pressed={show} onClick={() => setShow(value => !value)}>
        {show ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
      </button>
    </div>
    {hint && <small id={id + '-hint'}>{t.passwordHint}</small>}
  </div>;
}

export function AccountPage({ screen }: { screen: Screen }) {
  const router = useRouter();
  const { locale, t } = useAccountLocale();
  const [mfaRequired, requireMfa] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<'sent' | 'verified' | 'resetDone' | ''>('');
  const [error, setError] = useState<keyof typeof t | ''>('');
  const [invalidFields, setInvalidFields] = useState<string[]>([]);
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

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const email = formValue(data, 'email');
    const password = formValue(data, 'password');
    const passwordConfirmation = formValue(data, 'passwordConfirmation');
    const firstName = formValue(data, 'firstName');
    const lastName = formValue(data, 'lastName');
    const action = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('data-action');
    setPending(true);
    setError('');
    setInvalidFields([]);
    setMessage('');
    try {
      if (screen === 'login') {
        const input = loginSchema.parse({ email, password, code: formValue(data, 'code') || undefined });
        await privateApi.login(input);
        const [profile, orgs] = await Promise.all([accountApi.profile(), privateApi.organizations(1)]);
        setAccountLocale(profile.locale);
        router.replace(!profile.emailVerified ? '/verify-email' : inviteStored() ? '/accept-invitation' :
          orgs.total === 0 ? '/onboarding' : '/private-workspace');
      } else if (screen === 'register') {
        await accountApi.register(registrationSchema.parse({ firstName, lastName, email, password, passwordConfirmation, locale }));
        setMessage('sent');
        form.reset();
      } else if (screen === 'forgot' || action === 'resend') {
        const input = mailRequestSchema.parse({ email, locale });
        if (screen === 'forgot') await accountApi.forgot(input);
        else await accountApi.requestVerification(input);
        setMessage('sent');
      } else if (screen === 'verify') {
        const { token } = tokenSchema.parse({ token: formValue(data, 'token') || emailLinkToken.current });
        await accountApi.verify(token);
        emailLinkToken.current = '';
        setMessage('verified');
      } else if (screen === 'reset') {
        await accountApi.reset(resetPasswordSchema.parse({ token: formValue(data, 'token') || emailLinkToken.current, code: formValue(data, 'code') || undefined, password, passwordConfirmation }));
        emailLinkToken.current = '';
        setMessage('resetDone');
        form.reset();
      } else if (screen === 'invite') {
        const { token } = tokenSchema.parse({ token: formValue(data, 'token') || emailLinkToken.current || inviteStored() });
        if (action === 'signin') {
          sessionStorage.setItem(inviteStorageKey, token);
          router.push('/login');
        } else {
          await accountApi.accept(token);
          sessionStorage.removeItem(inviteStorageKey);
          emailLinkToken.current = '';
          router.replace('/private-workspace');
        }
      } else {
        setProfile(await accountApi.update(accountProfileInput.parse({ firstName, lastName, locale })));
        setCompanyStep(true);
      }
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === 'MFA_REQUIRED') {
        if (mfaRequired) setError('bad');
        requireMfa(true);
      }
      else setError(cause instanceof Error && cause.name === 'ZodError' ? 'bad' : errorKey(cause));
      if (cause && typeof cause === 'object' && 'issues' in cause && Array.isArray(cause.issues)) {
        setInvalidFields(cause.issues.map(issue => String(issue.path?.[0] ?? '')));
      }
    } finally {
      for (const entry of form.querySelectorAll<HTMLInputElement>('input[autocomplete$="-password"],input[autocomplete="one-time-code"]')) entry.value = '';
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
            <form className="private-panel private-login" onSubmit={submit} key={screen}>
              {(screen === 'register' || screen === 'onboarding') && <>
                <FormField label={t.first}><input name="firstName" required maxLength={80} autoComplete="given-name" defaultValue={profile?.firstName ?? ''} /></FormField>
                <FormField label={t.last}><input name="lastName" required maxLength={80} autoComplete="family-name" defaultValue={profile?.lastName ?? ''} /></FormField>
              </>}
              {(screen === 'login' || screen === 'register' || screen === 'forgot') &&
                <FormField label={t.email}><input name="email" required type="email" maxLength={254} aria-invalid={invalidFields.includes('email') || undefined} autoComplete={screen === 'login' ? 'username' : 'email'} /></FormField>}
              {(screen === 'login' || screen === 'register' || screen === 'reset') &&
                <PasswordField name="password" label={t.password} current={screen === 'login'} invalid={invalidFields.includes('password')} />}
              {(screen === 'login' || screen === 'reset') && mfaRequired && <label>{locale === 'tr' ? 'Doğrulama veya kurtarma kodu' : locale === 'de' ? 'Bestätigungs- oder Wiederherstellungscode' : 'Authenticator or recovery code'}
        <input name="code" type="password" required autoComplete="one-time-code" maxLength={32} />
      </label>}
              {(screen === 'register' || screen === 'reset') &&
                <PasswordField name="passwordConfirmation" label={t.confirmation} invalid={invalidFields.includes('passwordConfirmation')} />}
              {(screen === 'verify' || screen === 'reset' || screen === 'invite') && <>
                <p>{t.instructions}</p>
                <FormField label={t.code}><input name="token" maxLength={43} autoComplete="off" spellCheck={false} /></FormField>
              </>}
              {message && <Toast>{t[message]}</Toast>}
              {error && <p role="alert">{t[error]}</p>}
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
