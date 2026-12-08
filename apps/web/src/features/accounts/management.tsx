'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { changePasswordSchema, invitationInput, roleInput, type Organization } from '@freightos/contracts';
import { Button } from '@/components/ui/button';
import { PasswordField, profileInput } from './account-page';
import { accountApi } from './api';
import { localizedError, roleKey, stateKey, useAccountLocale } from './i18n';
import { OrganizationForm } from './organization-form';

export function SecuritySettings({ userId }: { userId: string }) {
  const client = useQueryClient();
  const { locale, t } = useAccountLocale();
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState('');
  const [pending, setPending] = useState(false);
  const profile = useQuery({ queryKey: ['private', userId, 'profile'], queryFn: ({ signal }) => accountApi.profile(signal) });
  const sessionsKey = ['private', userId, 'sessions'];
  const sessions = useQuery({ queryKey: sessionsKey, queryFn: ({ signal }) => accountApi.sessions(signal) });

  async function action(task: () => Promise<unknown>) {
    setFailure(''); setNotice(''); setPending(true);
    try {
      await task();
      setNotice(t.updated);
      await client.invalidateQueries({ queryKey: ['private', userId] });
    } catch (cause) { setFailure(cause instanceof Error && cause.name === 'ZodError' ? t.bad : localizedError(cause, t)); }
    finally { setPending(false); }
  }

  function change(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const values = new FormData(element);
    const value = (key: string) => String(values.get(key) ?? '');
    void action(async () => {
      try {
        await accountApi.change(changePasswordSchema.parse({
          currentPassword: value('currentPassword'), password: value('password'), passwordConfirmation: value('passwordConfirmation'),
        }));
      } finally { element.reset(); }
    });
  }

  return <>
    {notice && <p role="status">{notice}</p>}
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
      <label>{t.first}<input name="firstName" defaultValue={profile.data.firstName ?? ''} required maxLength={80} /></label>
      <label>{t.last}<input name="lastName" defaultValue={profile.data.lastName ?? ''} required maxLength={80} /></label>
      <Button type="submit" disabled={pending}>{t.save}</Button>
    </form>}
    <form className="private-panel private-login" onSubmit={change}>
      <h2>{t.change}</h2>
      <PasswordField name="currentPassword" label={t.current} current />
      <PasswordField name="password" label={t.password} />
      <PasswordField name="passwordConfirmation" label={t.confirmation} />
      <Button type="submit" disabled={pending}>{t.change}</Button>
    </form>
    <section className="private-panel" aria-label={t.sessions}>
      <h2>{t.sessions}</h2>
      <ul className="account-records">{sessions.data?.map(session => <li key={session.id}>
        <strong>{session.current ? t.thisSession : t.otherSession}</strong>
        <time dateTime={session.createdAt}>{new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(session.createdAt))}</time>
      </li>)}</ul>
      <Button className="secondary" disabled={pending || !sessions.data?.some(row => !row.current)}
        onClick={() => void action(accountApi.revokeOthers)}>{t.revokeOthers}</Button>
    </section>
  </>;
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
  return <OrganizationForm organization={profile.data} onSave={() => void client.invalidateQueries({ queryKey: ['private', userId, 'organizations'] })} />;
}

export function TeamManagement({ organization, userId }: { organization: Organization; userId: string }) {
  const client = useQueryClient();
  const { locale, t } = useAccountLocale();
  const [feedback, setFeedback] = useState('');
  const [failure, setFailure] = useState('');
  const [pending, setPending] = useState(false);
  const key = ['private', userId, 'team', organization.id];
  const members = useQuery({ queryKey: [...key, 'members'], queryFn: ({ signal }) => accountApi.members(organization.id, signal) });
  const invitations = useQuery({ queryKey: [...key, 'invitations'], queryFn: ({ signal }) => accountApi.invitations(organization.id, signal) });
  const roles = organization.role === 'OWNER' ? ['ADMIN', 'DISPATCHER', 'VIEWER'] as const : ['DISPATCHER', 'VIEWER'] as const;
  const canManage = (role: Organization['role']) => role !== 'OWNER' && (organization.role === 'OWNER' || role !== 'ADMIN');

  async function submit(work: () => Promise<unknown>) {
    setPending(true); setFeedback(''); setFailure('');
    try {
      await work();
      setFeedback(t.updated);
      await client.invalidateQueries({ queryKey: key });
    } catch (cause) { setFailure(cause instanceof Error && cause.name === 'ZodError' ? t.bad : localizedError(cause, t)); }
    finally { setPending(false); }
  }

  return <>
    {feedback && <p role="status">{feedback}</p>}
    {failure && <p role="alert">{failure}</p>}
    {(members.error || invitations.error) && <p role="alert">{localizedError(members.error ?? invitations.error, t)}</p>}
    {(members.isPending || invitations.isPending) && <p role="status">{t.loading}</p>}
    <form className="private-panel" onSubmit={event => {
      event.preventDefault();
      const element = event.currentTarget;
      const values = new FormData(element);
      void submit(async () => {
        await accountApi.invite(organization.id, invitationInput.parse({ email: values.get('email'), role: values.get('role'), locale }));
        element.reset();
      });
    }}>
      <h2>{t.sendInvite}</h2>
      <div className="private-fields">
        <label>{t.email}<input name="email" type="email" required maxLength={254} /></label>
        <label>{t.role}<select name="role" defaultValue="VIEWER">{roles.map(role => <option key={role} value={role}>{t[roleKey[role]]}</option>)}</select></label>
      </div>
      <Button type="submit" disabled={pending}>{t.sendInvite}</Button>
    </form>
    <section className="private-panel">
      <h2>{t.members}</h2>
      <ul className="account-records">{members.data?.map(member => <li key={member.userId}>
        <div><strong>{[member.firstName, member.lastName].filter(Boolean).join(' ') || member.email}</strong><p>{member.email}</p></div>
        {canManage(member.role) ? <>
          <label>{t.role}<select aria-label={t.role + ' · ' + member.email} disabled={pending} value={member.role} onChange={event => {
            const body = roleInput.parse({ role: event.target.value });
            void submit(() => accountApi.role(organization.id, member.userId, body));
          }}>{roles.map(role => <option key={role} value={role}>{t[roleKey[role]]}</option>)}</select></label>
          <Button className="secondary" disabled={pending} onClick={() => {
            if (window.confirm(t.confirmRemove)) void submit(() => accountApi.remove(organization.id, member.userId));
          }}>{t.remove}</Button>
        </> : <span>{t[roleKey[member.role]]}</span>}
      </li>)}</ul>
    </section>
    <section className="private-panel">
      <h2>{t.invitations}</h2>
      <ul className="account-records">{invitations.data?.map(item => <li key={item.id}>
        <div><strong>{item.email}</strong><p>{t[roleKey[item.role]]} · {t[stateKey[item.state]]}</p></div>
        {(item.state === 'PENDING' || item.state === 'EXPIRED') && canManage(item.role) && <div className="private-actions">
          <Button className="secondary" disabled={pending} onClick={() => void submit(() => accountApi.resend(organization.id, item.id))}>{t.resend}</Button>
          <Button className="secondary" disabled={pending} onClick={() => void submit(() => accountApi.revoke(organization.id, item.id))}>{t.cancelInvite}</Button>
        </div>}
      </li>)}</ul>
    </section>
  </>;
}
