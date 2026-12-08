'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { organizationProfileInput, type organizationProfileSchema } from '@freightos/contracts';
import type { z } from 'zod';
import { Button } from '@/components/ui/button';
import { accountApi } from './api';
import { activityKey, localizedError, useAccountLocale } from './i18n';

type Organization = z.infer<typeof organizationProfileSchema>;

export function OrganizationForm({ create = false, organization, onSave }: {
  create?: boolean; organization?: Organization; onSave?: () => void;
}) {
  const { locale, t } = useAccountLocale();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = (key: string) => String(form.get(key) ?? '').trim();
    setPending(true); setError(''); setSuccess(false);
    try {
      const input = organizationProfileInput.parse({
        legalName: value('legalName'), name: value('name'), country: value('country').toUpperCase(),
        city: value('city'), currency: value('currency').toUpperCase(), timeZone: value('timeZone'),
        locale: value('locale'), activities: form.getAll('activities'), registrationNumber: value('registrationNumber') || null,
      });
      if (create) {
        const created = await accountApi.createOrganization(input);
        router.replace('/private-workspace?organization=' + created.id);
      } else if (organization) {
        await accountApi.updateOrganization(organization.id, input);
        setSuccess(true);
        onSave?.();
      }
    } catch (cause) {
      setError(cause instanceof Error && cause.name === 'ZodError' ? t.bad : localizedError(cause, t));
    } finally { setPending(false); }
  }

  return <form className="private-panel" onSubmit={submit}>
    <h2>{create ? t.stepCompany : t.companySettings}</h2>
    {organization && <p>{organization.businessVerified ? t.verifiedBusiness : t.unverifiedBusiness}</p>}
    <div className="private-fields">
      <label>{t.legal}<input name="legalName" required maxLength={120} defaultValue={organization?.legalName ?? ''} /></label>
      <label>{t.display}<input name="name" required maxLength={120} defaultValue={organization?.name} /></label>
      <label>{t.country}<input name="country" required minLength={2} maxLength={2} placeholder="TR" defaultValue={organization?.country ?? ''} /></label>
      <label>{t.city}<input name="city" required maxLength={120} defaultValue={organization?.city ?? ''} /></label>
      <label>{t.currency}<input name="currency" required minLength={3} maxLength={3} defaultValue={organization?.currency ?? 'EUR'} /></label>
      <label>{t.zone}<input name="timeZone" required maxLength={80} placeholder="Europe/Istanbul" defaultValue={organization?.timeZone ?? 'UTC'} /></label>
      <label>{t.language}<select name="locale" defaultValue={organization?.locale ?? locale}><option value="tr">Türkçe</option><option value="en">English</option><option value="de">Deutsch</option></select></label>
      <label>{t.registration}<input name="registrationNumber" maxLength={80} defaultValue={organization?.registrationNumber ?? ''} /></label>
    </div>
    <fieldset className="account-checkboxes"><legend>{t.activities}</legend>
      {Object.entries(activityKey).map(([activity, key]) => <label key={activity}>
        <input name="activities" type="checkbox" value={activity} defaultChecked={organization?.activities.some(item => item === activity)} />{t[key]}
      </label>)}
    </fieldset>
    {error && <p role="alert">{error}</p>}
    {success && <p role="status">{t.updated}</p>}
    <Button type="submit" disabled={pending}>{pending ? t.loading : create ? t.prepare : t.save}</Button>
  </form>;
}
