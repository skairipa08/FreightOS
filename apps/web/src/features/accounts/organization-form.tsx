'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent } from 'react';
import { Building2, Check, Globe2 } from 'lucide-react';
import { organizationProfileInput, type organizationProfileSchema } from '@freightos/contracts';
import type { z } from 'zod';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/features/private-workspace/api-client';
import { accountApi } from './api';
import { activityKey, localizedError, useAccountLocale } from './i18n';
import { RegionalField } from './regional-field';

type Organization = z.infer<typeof organizationProfileSchema>;
const descriptions = { CARRIER: 'carrierInfo', SHIPPER: 'shipperInfo', FORWARDER: 'forwarderInfo' } as const;

export function OnboardingProgress({ stage }: { stage: number }) {
  const { t } = useAccountLocale();
  const labels = [t.profile, t.companyProfile, t.activities, t.region, t.prepare];
  return <ol className="onboarding-progress" aria-label={t.onboarding}>
    {labels.map((label, index) => <li key={label} aria-current={stage === index ? 'step' : undefined}>
      <span aria-hidden="true">{index < stage ? <Check size={13} /> : index + 1}</span>{label}
    </li>)}
  </ol>;
}

export function OrganizationForm({ create = false, organization, onSave, onBack }: {
  create?: boolean; organization?: Organization; onSave?: () => void; onBack?: () => void;
}) {
  const { locale, t } = useAccountLocale();
  const router = useRouter();
  const heading = useRef<HTMLHeadingElement>(null);
  const [stage, setStage] = useState(1);
  const [pending, setPending] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState('');

  function go(next: number) {
    setStage(next);
    setError('');
    requestAnimationFrame(() => heading.current?.focus());
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (create && stage < 3) {
      if (stage === 2 && form.getAll('activities').length === 0) {
        setError(t.activityRequired);
        return;
      }
      go(stage + 1);
      return;
    }
    const value = (key: string) => String(form.get(key) ?? '').trim();
    const result = organizationProfileInput.safeParse({
      legalName: value('legalName'), name: value('name'), country: value('country').toUpperCase(),
      city: value('city'), currency: value('currency').toUpperCase(), timeZone: value('timeZone'),
      locale: value('locale'), activities: form.getAll('activities'), registrationNumber: value('registrationNumber') || null,
    });
    if (!result.success) {
      setError(t.bad);
      return;
    }
    setPending(true);
    setError('');
    setSuccess(false);
    let navigating = false;
    try {
      if (create) {
        const created = await accountApi.createOrganization(result.data);
        navigating = true;
        router.replace('/private-workspace?organization=' + created.id);
      } else if (organization) {
        await accountApi.updateOrganization(organization.id, result.data);
        setSuccess(true);
        onSave?.();
      }
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === 'PILOT_INVITATION_REQUIRED') {
        setError(locale === 'tr' ? 'Şirket kurmak için pilot ekibinden davet alın.' : locale === 'de'
          ? 'Zur Einrichtung eines Unternehmens ist eine Pilot-Einladung erforderlich.'
          : 'Ask the pilot team for an invitation to set up a company.');
      } else setError(localizedError(cause, t));
    }
    finally { if (!navigating) setPending(false); }
  }

  return <>
    {create && <OnboardingProgress stage={pending ? 4 : stage} />}
    <form className="private-panel organization-form" onSubmit={submit}>
      <h2 ref={heading} tabIndex={-1}>{create ? (stage === 1 ? t.stepCompany : stage === 2 ? t.activities : t.region) : t.companySettings}</h2>
      {organization && <p className="private-status">{organization.businessVerified ? t.verifiedBusiness : t.unverifiedBusiness}</p>}
      <fieldset className="organization-group" hidden={create && stage !== 1}>
        {!create && <legend><Building2 size={17} />{t.companyProfile}</legend>}
        <div className="private-fields">
          <label>{t.legal}<input name="legalName" required maxLength={120} defaultValue={organization?.legalName ?? ''} autoComplete="organization" /></label>
          <label>{t.display}<input name="name" required maxLength={120} defaultValue={organization?.name} /></label>
          <label>{t.city}<input name="city" required maxLength={120} defaultValue={organization?.city ?? ''} autoComplete="address-level2" /></label>
          <label>{t.registration}<input name="registrationNumber" maxLength={80} defaultValue={organization?.registrationNumber ?? ''} /></label>
        </div>
      </fieldset>
      <fieldset className="account-checkboxes" hidden={create && stage !== 2} disabled={create && stage < 2}>
        {!create && <legend>{t.activities}</legend>}
        {Object.entries(activityKey).map(([activity, key]) => <label key={activity}>
          <input name="activities" type="checkbox" value={activity} defaultChecked={organization?.activities.some(item => item === activity)} />
          <span><strong>{t[key]}</strong><small>{t[descriptions[activity as keyof typeof descriptions]]}</small></span>
        </label>)}
      </fieldset>
      <fieldset className="organization-group" hidden={create && stage !== 3} disabled={create && stage < 3}>
        {!create && <legend><Globe2 size={17} />{t.region}</legend>}
        <div className="private-fields">
          <RegionalField name="country" label={t.country} initial={organization?.country ?? ''} />
          <RegionalField name="currency" label={t.currency} initial={organization?.currency ?? 'EUR'} />
          <RegionalField name="timeZone" label={t.zone} initial={organization?.timeZone ?? 'UTC'} />
          <label>{t.language}<select name="locale" defaultValue={organization?.locale ?? locale}><option value="tr">Türkçe</option><option value="en">English</option><option value="de">Deutsch</option></select></label>
        </div>
      </fieldset>
      {error && <p role="alert">{error}</p>}
      {success && <p role="status">{t.updated}</p>}
      <div className="private-actions">
        {create && <Button type="button" className="secondary" disabled={pending} onClick={stage === 1 ? onBack : () => go(stage - 1)}>{t.back}</Button>}
        <Button type="submit" disabled={pending}>{pending ? (create ? t.organizationReady : t.loading) : create ? (stage === 3 ? t.prepare : t.continue) : t.save}</Button>
      </div>
    </form>
  </>;
}
