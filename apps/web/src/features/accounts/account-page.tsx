'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import {
  accountProfileInput, mailRequestSchema, registrationSchema, resetPasswordSchema,
  loginSchema, tokenSchema, type Locale,
} from '@freightos/contracts';
import { Button } from '@/components/ui/button';
import { ApiError, privateApi } from '@/features/private-workspace/api-client';
import { AccountLanguage, LanguageSelect, localizedError, setAccountLocale, useAccountLocale } from './i18n';
import { accountApi } from './api';
import { OrganizationForm } from './organization-form';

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

export function PasswordField({ name, label, current = false }: { name: string; label: string; current?: boolean }) {
  const { t } = useAccountLocale();
  const [show, setShow] = useState(false);
  return <div className="account-password">
    <label>{label}<input name={name} type={show ? 'text' : 'password'} required
      minLength={current ? 1 : 15} maxLength={current ? 256 : 128}
      autoComplete={current ? 'current-password' : 'new-password'} /></label>
    <Button type="button" className="secondary" onClick={() => setShow(value => !value)}>{show ? t.hide : t.show}</Button>
  </div>;
}

export function AccountPage({ screen }: { screen: Screen }) {
  const router = useRouter();
  const { locale, t } = useAccountLocale();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [companyStep, setCompanyStep] = useState(false);
  const [profile, setProfile] = useState<Awaited<ReturnType<typeof accountApi.profile>>>();
  const [profileFailure, setProfileFailure] = useState<unknown>();
  useEffect(() => {
    if (screen !== 'onboarding') return;
    const controller = new AbortController();
    void accountApi.profile(controller.signal).then(data => {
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
    setMessage('');
    try {
      if (screen === 'login') {
        const input = loginSchema.parse({ email, password });
        await privateApi.login(input);
        const [profile, orgs] = await Promise.all([accountApi.profile(), privateApi.organizations(1)]);
        setAccountLocale(profile.locale);
        router.replace(!profile.emailVerified ? '/verify-email' : inviteStored() ? '/accept-invitation' :
          orgs.total === 0 ? '/onboarding' : '/private-workspace');
      } else if (screen === 'register') {
        await accountApi.register(registrationSchema.parse({ firstName, lastName, email, password, passwordConfirmation, locale }));
        setMessage(t.sent);
        form.reset();
      } else if (screen === 'forgot' || action === 'resend') {
        const input = mailRequestSchema.parse({ email, locale });
        if (screen === 'forgot') await accountApi.forgot(input);
        else await accountApi.requestVerification(input);
        setMessage(t.sent);
      } else if (screen === 'verify') {
        const { token } = tokenSchema.parse({ token: formValue(data, 'token') || linkToken() });
        await accountApi.verify(token);
        history.replaceState(history.state, '', location.pathname);
        setMessage(t.verified);
      } else if (screen === 'reset') {
        await accountApi.reset(resetPasswordSchema.parse({ token: formValue(data, 'token') || linkToken(), password, passwordConfirmation }));
        history.replaceState(history.state, '', location.pathname);
        setMessage(t.resetDone);
        form.reset();
      } else if (screen === 'invite') {
        const { token } = tokenSchema.parse({ token: formValue(data, 'token') || linkToken() || inviteStored() });
        if (action === 'signin') {
          sessionStorage.setItem(inviteStorageKey, token);
          router.push('/login');
        } else {
          await accountApi.accept(token);
          sessionStorage.removeItem(inviteStorageKey);
          history.replaceState(history.state, '', location.pathname);
          router.replace('/private-workspace');
        }
      } else {
        await accountApi.update(accountProfileInput.parse({ firstName, lastName, locale }));
        setCompanyStep(true);
      }
    } catch (cause) {
      setError(cause instanceof Error && cause.name === 'ZodError' ? t.bad : localizedError(cause, t));
    } finally {
      for (const entry of form.querySelectorAll<HTMLInputElement>('input[autocomplete$="-password"]')) entry.value = '';
      setPending(false);
    }
  }

  return (
    <div className="private-workspace" lang={locale}>
      <AccountLanguage />
      <header className="private-header">
        <Link href="/" className="private-wordmark">FreightOS</Link>
        <div className="private-actions"><LanguageSelect /><Link href="/app/overview">{t.demo}</Link></div>
      </header>
      <main className="private-main account-main">
        <div className="private-heading"><h1>{t[screen]}</h1></div>
        {screen === 'onboarding' && <nav className="private-actions" aria-label={t.onboarding}>
          <span aria-current={companyStep ? undefined : 'step'}>1. {t.profile}</span>
          <span aria-current={companyStep ? 'step' : undefined}>2. {t.stepCompany}</span>
        </nav>}
        {screen === 'onboarding' && !profile ? (
          profileFailure ? <p role="alert">{localizedError(profileFailure, t)}</p> : <p role="status">{t.loading}</p>
        ) : screen === 'onboarding' && companyStep ? (
          <OrganizationForm create />
        ) : (
          <>
            <form className="private-panel private-login" onSubmit={submit} key={screen}>
              {(screen === 'register' || screen === 'onboarding') && <>
                <label>{t.first}<input name="firstName" required maxLength={80} autoComplete="given-name" defaultValue={profile?.firstName ?? ''} /></label>
                <label>{t.last}<input name="lastName" required maxLength={80} autoComplete="family-name" defaultValue={profile?.lastName ?? ''} /></label>
              </>}
              {(screen === 'login' || screen === 'register' || screen === 'forgot') &&
                <label>{t.email}<input name="email" required type="email" maxLength={254} autoComplete={screen === 'login' ? 'username' : 'email'} /></label>}
              {(screen === 'login' || screen === 'register' || screen === 'reset') &&
                <PasswordField name="password" label={t.password} current={screen === 'login'} />}
              {(screen === 'register' || screen === 'reset') &&
                <PasswordField name="passwordConfirmation" label={t.confirmation} />}
              {(screen === 'verify' || screen === 'reset' || screen === 'invite') && <>
                <p>{t.instructions}</p>
                <label>{t.code}<input name="token" maxLength={43} autoComplete="off" spellCheck={false} /></label>
              </>}
              {message && <p role="status">{message}</p>}
              {error && <p role="alert">{error}</p>}
              <Button type="submit" disabled={pending}>{pending ? t.loading : screen === 'forgot' ? t.send :
                screen === 'onboarding' ? t.continue : t[screen]}</Button>
              {screen === 'invite' && <Button type="submit" className="secondary" data-action="signin" disabled={pending}>{t.login}</Button>}
            </form>
            {screen === 'verify' && (
              <form className="private-panel private-login" onSubmit={submit}>
                <label>{t.email}<input name="email" required type="email" autoComplete="email" /></label>
                <Button type="submit" data-action="resend" disabled={pending}>{t.resend}</Button>
              </form>
            )}
          </>
        )}
        <nav className="account-links private-actions" aria-label={t.profile}>
          {screen !== 'login' && <Link href="/login">{t.login}</Link>}
          {screen !== 'register' && screen !== 'onboarding' && <Link href="/register">{t.register}</Link>}
          {(screen === 'login' || screen === 'reset') && <Link href="/forgot-password">{t.forgot}</Link>}
          {screen === 'onboarding' && <Link href="/accept-invitation">{t.invite}</Link>}
          {screen === 'register' && <Link href="/verify-email">{t.verify}</Link>}
        </nav>
      </main>
    </div>
  );
}

export function profileInput(form: HTMLFormElement, locale: Locale) {
  const values = new FormData(form);
  return accountProfileInput.parse({ firstName: formValue(values, 'firstName'), lastName: formValue(values, 'lastName'), locale });
}
