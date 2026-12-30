'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { changePasswordSchema, invitationInput, roleInput, type Organization } from '@freightos/contracts';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { StatusBadge, Toast } from '@/components/ui/feedback';
import { FormField } from '@/components/ui/form-field';
import { UserPlus } from 'lucide-react';
import { profileInput } from './account-page';
import { PasswordField, passwordConfirmationError, passwordFieldError } from './password-field';
import { accountApi } from './api';
import { localizedError, roleKey, stateKey, useAccountLocale } from './i18n';
import { OrganizationForm } from './organization-form';
import { ApiError } from '../private-workspace/api-client';
import { DualApproval } from './trust-security';
import { SettingsLayout } from './settings-layout';

export function SecuritySettings({ userId }: { userId: string }) {
  const client = useQueryClient();
  const { locale, t } = useAccountLocale();
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState('');
  const [pending, setPending] = useState(false);
  const profile = useQuery({ queryKey: ['private', userId, 'profile'], queryFn: ({ signal }) => accountApi.profile(signal) });
  const sessionsKey = ['private', userId, 'sessions'];
  const sessions = useQuery({ queryKey: sessionsKey, queryFn: ({ signal }) => accountApi.sessions(signal) });

  const [challenge, setChallenge] = useState<'change' | 'revoke'>();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [confirmationError, setConfirmationError] = useState('');
  const codeField = <FormField label={locale === 'tr' ? 'Doğrulama veya kurtarma kodu' :
    locale === 'de' ? 'Bestätigungs- oder Wiederherstellungscode' : 'Authenticator or recovery code'}>
    <input name="code" type="password" required autoComplete="one-time-code" maxLength={32} />
  </FormField>;

  async function action(task: () => Promise<unknown>, intent?: 'change' | 'revoke', submittedNewPassword?: string) {
    setFailure(''); setNotice(''); setPending(true);
    try {
      await task();
      if (intent) setChallenge(undefined);
      setNotice(t.updated);
      await client.invalidateQueries({ queryKey: ['private', userId] });
    } catch (cause) {
      if (intent && cause instanceof ApiError && cause.code === 'MFA_REQUIRED') {
        setChallenge(intent);
        if (challenge === intent) setFailure(t.bad);
      } else if (intent === 'change' && cause instanceof ApiError && cause.status === 400 && cause.fields?.includes('password')) {
        const localError = passwordFieldError(submittedNewPassword ?? newPassword, t);
        const message = localError || t.passwordErrorWeak;
        setPasswordError(message);
        setFailure(message);
      } else setFailure(cause instanceof Error && cause.name === 'ZodError' ? t.bad : localizedError(cause, t));
    }
    finally { setPending(false); }
  }

  function clearSensitiveInputs(element: HTMLFormElement) {
    setCurrentPassword('');
    for (const entry of element.querySelectorAll<HTMLInputElement>('input[autocomplete="one-time-code"],input[autocomplete="current-password"]')) {
      entry.value = '';
    }
  }

  function change(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const values = new FormData(element);
    const value = (key: string) => String(values.get(key) ?? '');
    // Read actual submitted DOM values to avoid stale React state on password-manager/autofill submits.
    const submittedCurrentPassword = value('currentPassword');
    const submittedPassword = value('password');
    const submittedConfirmation = value('passwordConfirmation');
    const code = value('code') || undefined;
    setPasswordError('');
    setConfirmationError('');
    setNewPassword(submittedPassword);
    setPasswordConfirmation(submittedConfirmation);
    const nextPasswordError = passwordFieldError(submittedPassword, t);
    const nextConfirmationError = passwordConfirmationError(submittedPassword, submittedConfirmation, t)
      || (submittedCurrentPassword && submittedPassword === submittedCurrentPassword ? t.passwordErrorSameAsCurrent : '');
    if (nextPasswordError || nextConfirmationError) {
      clearSensitiveInputs(element);
      setPasswordError(nextPasswordError);
      setConfirmationError(nextConfirmationError);
      setFailure(nextPasswordError || nextConfirmationError);
      return;
    }
    void action(async () => {
      try {
        await accountApi.change(changePasswordSchema.parse({
          code, currentPassword: submittedCurrentPassword, password: submittedPassword, passwordConfirmation: submittedConfirmation,
        }));
        setNewPassword('');
        setPasswordConfirmation('');
      } finally {
        clearSensitiveInputs(element);
      }
    }, 'change', submittedPassword);
  }

  return <SettingsLayout split>
    {notice && <Toast>{notice}</Toast>}
    {failure && <p role="alert">{failure}</p>}
    {(profile.error || sessions.error) && <p role="alert">{localizedError(profile.error ?? sessions.error, t)}</p>}
    {(profile.isPending || sessions.isPending) && <p role="status">{t.loading}</p>}
    {profile.data && <form className="private-panel private-login" onSubmit={event => {
      event.preventDefault();
      const element = event.currentTarget;
      void action(() => accountApi.update(profileInput(element, locale)));
    }}>
      <h2>{t.profile}</h2>
      <p>{profile.data.email}</p>
      <FormField label={t.first}><input name="firstName" defaultValue={profile.data.firstName ?? ''} required maxLength={80} autoComplete="given-name" /></FormField>
      <FormField label={t.last}><input name="lastName" defaultValue={profile.data.lastName ?? ''} required maxLength={80} autoComplete="family-name" /></FormField>
      <Button type="submit" disabled={pending}>{t.save}</Button>
    </form>}
    <form className="private-panel private-login" onSubmit={change} noValidate>
      <h2>{t.change}</h2>
      <PasswordField
        name="currentPassword"
        label={t.current}
        current
        value={currentPassword}
        onValueChange={setCurrentPassword}
        enterKeyHint="next"
      />
      <PasswordField
        name="password"
        label={t.password}
        value={newPassword}
        onValueChange={next => {
          setNewPassword(next);
          if (passwordError) setPasswordError('');
          if (confirmationError && next === passwordConfirmation) setConfirmationError('');
        }}
        error={passwordError}
        enterKeyHint="next"
      />
      <PasswordField
        name="passwordConfirmation"
        label={t.confirmation}
        value={passwordConfirmation}
        onValueChange={next => {
          setPasswordConfirmation(next);
          if (confirmationError) setConfirmationError('');
        }}
        compareTo={newPassword}
        error={confirmationError}
        enterKeyHint="done"
      />
      {challenge === 'change' && codeField}
      <Button type="submit" disabled={pending}>{t.change}</Button>
    </form>
    <section className="private-panel" aria-label={t.sessions}>
      <h2>{t.sessions}</h2>
      <ul className="account-records">{sessions.data?.map(session => <li key={session.id}>
        <strong>{session.current ? t.thisSession : t.otherSession}</strong>
        <time dateTime={session.createdAt}>{new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(session.createdAt))}</time>
      </li>)}</ul>
      <form onSubmit={event => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        const proof = challenge === 'revoke' ? {
          currentPassword: String(data.get('currentPassword')), code: String(data.get('code')),
        } : undefined;
        form.reset();
        void action(() => accountApi.revokeOthers(proof), 'revoke');
      }}>
        {challenge === 'revoke' && <>
          <PasswordField name="currentPassword" label={t.current} current />
          {codeField}
        </>}
        <Button type="submit" className="secondary" disabled={pending || !sessions.data?.some(row => !row.current)}>
          {t.revokeOthers}
        </Button>
      </form>
    </section>
  </SettingsLayout>;
}

export function OrganizationSettings({ userId, organization }: { userId: string; organization: Organization }) {
  const { t } = useAccountLocale();
  const client = useQueryClient();
  const profile = useQuery({
    queryKey: ['private', userId, 'organization-profile', organization.id],
    queryFn: ({ signal }) => accountApi.organization(organization.id, signal),
  });
  if (profile.isPending) return <p role="status">{t.loading}</p>;
  if (profile.error) return <p role="alert">{localizedError(profile.error, t)}</p>;
  return <SettingsLayout><OrganizationForm organization={profile.data} onSave={() => void client.invalidateQueries({ queryKey: ['private', userId, 'organizations'] })} /></SettingsLayout>;
}

export function TeamManagement({ organization, userId }: { organization: Organization; userId: string }) {
  const client = useQueryClient();
  const { locale, t } = useAccountLocale();
  const [feedback, setFeedback] = useState('');
  const [failure, setFailure] = useState('');
  const [pending, setPending] = useState(false);
  const driverHint = locale==='tr'?'Sürücü için doğrulanmış hesap e-postası tek bir aktif sürücü kartındaki iş e-postasıyla eşleşmelidir.':locale==='de'?'Die bestätigte E-Mail muss genau einem aktiven Fahrerprofil entsprechen.':'The verified email must match the work email on exactly one active driver profile.';
  const [approval,setApproval]=useState<{kind:string;payload:object}>();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [removeUser, setRemoveUser] = useState<{ id: string; email: string } | null>(null);
  const key = ['private', userId, 'team', organization.id];
  const members = useQuery({ queryKey: [...key, 'members'], queryFn: ({ signal }) => accountApi.members(organization.id, signal) });
  const invitations = useQuery({ queryKey: [...key, 'invitations'], queryFn: ({ signal }) => accountApi.invitations(organization.id, signal) });
  const roles = organization.role === 'OWNER' ? ['ADMIN', 'ACCOUNTANT', 'DISPATCHER', 'DRIVER', 'VIEWER'] as const : ['ACCOUNTANT', 'DISPATCHER', 'DRIVER', 'VIEWER'] as const;
  const canManage = (role: Organization['role']) => role !== 'OWNER' && (organization.role === 'OWNER' || role !== 'ADMIN');

  async function submit(work: () => Promise<unknown>, ticket?: {kind:string;payload:object}) {
    setApproval(undefined);
    setPending(true); setFeedback(''); setFailure('');
    try {
      await work();
      setFeedback(t.updated);
      await client.invalidateQueries({ queryKey: key });
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === 'DUAL_REQUIRED') setApproval(ticket);
      if (cause instanceof ApiError && (cause.code === 'MFA_REQUIRED' || cause.code === 'DUAL_REQUIRED')) {
        setFailure(cause.message);
        return;
      }
      setFailure(cause instanceof Error && cause.name === 'ZodError' ? t.bad : localizedError(cause, t));
    }
    finally { setPending(false); }
  }

  return <SettingsLayout>
    {feedback && <Toast>{feedback}</Toast>}
    {approval && !inviteOpen && <DualApproval organizationId={organization.id} {...approval}/>}
    {failure && !inviteOpen && !removeUser && <p role="alert">{failure}</p>}
    <p className="finance-notice">{driverHint}</p>
    {(members.error || invitations.error) && <p role="alert">{localizedError(members.error ?? invitations.error, t)}</p>}
    {(members.isPending || invitations.isPending) && <p role="status">{t.loading}</p>}
    <Dialog open={inviteOpen} title={t.inviteTitle} closeLabel={t.close} className="private-workspace private-dialog confirm-dialog"
      onOpenChange={open => { if (!pending) { setInviteOpen(open); setFailure(''); } }}>
    <form className="private-panel" onSubmit={event => {
      event.preventDefault();
      const element = event.currentTarget;
      const values = new FormData(element);
      void submit(async () => {
        await accountApi.invite(organization.id, invitationInput.parse({ email: values.get('email'), role: values.get('role'), locale }));
        element.reset();
        setInviteOpen(false);
      },{kind:'admin-invite',payload:{email:String(values.get('email')).trim().toLowerCase()}});
    }}>
      <h2>{t.inviteTitle}</h2>
      {approval && <DualApproval organizationId={organization.id} {...approval}/>}
      <p className="finance-notice">{driverHint}</p>
      <div className="private-fields">
        <label>{t.email}<input name="email" type="email" required maxLength={254} /></label>
        <label>{t.role}<select name="role" defaultValue="VIEWER">{roles.map(role => <option key={role} value={role}>{t[roleKey[role]]}</option>)}</select></label>
      </div>
      {failure && <p role="alert">{failure}</p>}
      <Button type="submit" disabled={pending}>{pending ? t.loading : t.sendInvite}</Button>
    </form>
    </Dialog>
    <Dialog open={Boolean(removeUser)} title={t.remove} closeLabel={t.close} className="private-workspace private-dialog confirm-dialog"
      onOpenChange={open => { if (!open && !pending) { setRemoveUser(null); setFailure(''); } }}>
      {removeUser && <section className="private-panel">
        <h2>{t.confirmRemove}</h2><p>{removeUser.email}</p>
        {failure && <p role="alert">{failure}</p>}
        <div className="private-actions">
          <Button className="secondary" disabled={pending} onClick={() => { setRemoveUser(null); setFailure(''); }}>{t.cancel}</Button>
          <Button disabled={pending} onClick={() => void submit(async () => {
            await accountApi.remove(organization.id, removeUser.id);
            setRemoveUser(null);
          })}>{t.remove}</Button>
        </div>
      </section>}
    </Dialog>
    <section className="private-panel">
      <div className="private-section-head">
        <h2>{t.members}</h2>
        <Button onClick={() => { setFailure(''); setInviteOpen(true); }} disabled={pending}><UserPlus size={17} />{t.inviteTitle}</Button>
      </div>
      <table className="member-table" aria-label={t.members}>
        <thead><tr><th scope="col">{t.profile}</th><th scope="col">{t.role}</th><th scope="col">{t.actions}</th></tr></thead>
        <tbody>{members.data?.map(member => <tr key={member.userId}>
          <th scope="row"><div className="member-identity">
            <span className="avatar" aria-hidden="true">{[member.firstName?.[0] ?? member.email[0], member.lastName?.[0]].filter(Boolean).join('').toLocaleUpperCase(locale)}</span>
            <div><strong>{[member.firstName, member.lastName].filter(Boolean).join(' ') || member.email}</strong>
              {(member.firstName || member.lastName) && <small>{member.email}</small>}</div>
          </div></th>
          <td>{canManage(member.role) ?
            <select aria-label={t.role + ' · ' + member.email} disabled={pending} value={member.role} onChange={event => {
            const body = roleInput.parse({ role: event.target.value });
            void submit(() => accountApi.role(organization.id, member.userId, body),{kind:'admin-role',payload:{userId:member.userId}});
          }}>{roles.map(role => <option key={role} value={role}>{t[roleKey[role]]}</option>)}</select> :
            <StatusBadge>{t[roleKey[member.role]]}</StatusBadge>}</td>
          <td>{canManage(member.role) && <Button className="secondary" disabled={pending} onClick={() => {
            setFailure('');
            setRemoveUser({ id: member.userId, email: member.email });
          }}>{t.remove}</Button>}</td>
        </tr>)}</tbody>
      </table>
    </section>
    <section className="private-panel">
      <h2>{t.invitations}</h2>
      {invitations.data?.length === 0 && <p>{t.noInvites}</p>}
      <ul className="account-records">{invitations.data?.map(item => <li key={item.id}>
        <div><strong>{item.email}</strong><p>{t[roleKey[item.role]]}</p></div>
        <StatusBadge muted={item.state !== 'PENDING'}>{t[stateKey[item.state]]}</StatusBadge>
        {(item.state === 'PENDING' || item.state === 'EXPIRED') && canManage(item.role) && <div className="private-actions">
          <Button className="secondary" disabled={pending} onClick={() => void submit(() => accountApi.resend(organization.id, item.id),{kind:'admin-invite',payload:{email:item.email}})}>{t.resend}</Button>
          <Button className="secondary" disabled={pending} onClick={() => void submit(() => accountApi.revoke(organization.id, item.id))}>{t.cancelInvite}</Button>
        </div>}
      </li>)}</ul>
    </section>
  </SettingsLayout>;
}
