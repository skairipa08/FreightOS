'use client';
import { useMutation, useQuery } from '@tanstack/react-query';
import { billingDashboard, termPrice, termSchema, type BillingPlan } from '@freightos/contracts';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { z } from 'zod';
import { setAccountLocale } from '@/features/accounts/i18n';
import { request, ApiError } from '../private-workspace/api-client';
import Center from './center';
import './dashboard.css';

type Props = { organizationId: string; userId: string; tr: boolean };
export function useCommand(organizationId: string, refresh: () => void, admin = false) {
  return useMutation({
    mutationFn: (body: object) =>
      request('/billing' + (admin ? '/admin' : ''), z.object({ id: z.uuid() }), {
        organizationId,
        method: 'POST',
        body: { ...body, key: crypto.randomUUID() },
      }),
    onSuccess: refresh,
  });
}
export default function Dashboard({ organizationId, userId, tr: defaultTr }: Props) {
  const params = useSearchParams();
  const urlLang = params.get('lang');
  const tr = urlLang ? urlLang === 'tr' : defaultTr;
  useEffect(() => {
    if (urlLang === 'tr' || urlLang === 'en' || urlLang === 'de') {
      setAccountLocale(urlLang);
    }
  }, [urlLang]);
  const t = (a: string, b: string) => (tr ? a : b);
  const query = useQuery({
    queryKey: ['private', userId, organizationId, 'billing'],
    queryFn: ({ signal }) => request('/billing', billingDashboard, { organizationId, signal }),
    refetchInterval: 60000,
  });
  const action = useCommand(organizationId, () => void query.refetch());
  const [yearly, setYearly] = useState(params.get('year') === 'true');
  const [choice, setChoice] = useState((params.get('lane') ?? 'carrier') + '/' + (params.get('plan') ?? ''));
  const [admin, setAdmin] = useState(false);
  const [clock] = useState(() => Date.now());
  const d = query.data;
  if (!d) return <button onClick={() => query.refetch()}>{query.error ? t('Yeniden dene', 'Retry') : '…'}</button>;
  const p = d.pricing;
  const key = (x: BillingPlan) => x.lane + '/' + x.name;
  const plan = p.plans.find((x) => key(x) === choice) ?? p.plans[0];
  const locale = tr ? 'tr-TR' : 'en-GB';
  const money = (n: number, c = p.currency) =>
    new Intl.NumberFormat(locale, { style: 'currency', currency: c }).format(n / 100);
  const role = (x: string) => (x === 'carrier' ? t('Taşıyıcı', 'Carrier') : t('Gönderici', 'Shipper'));
  const capacity = plan.lane === 'carrier' ? d.usage.vehicles : d.usage.listings;
  const now = query.dataUpdatedAt || clock;
  const offers = d.history.filter(
    (x) =>
      x.kind === 'offer' &&
      x.version === p.version &&
      (!x.endsAt || Date.parse(x.endsAt) > now) &&
      !d.history.some((r) => r.kind === 'accepted' && r.payload.offer === x.id),
  );
  return (
    <section className="bill">
      <div className="bill-line">
        <h2>{t('Abonelik ve faturalama', 'Subscription & billing')}</h2>
        <button
          onClick={async () => {
            try {
              const result = await request('/billing/export', z.record(z.string(), z.array(z.unknown())), {
                organizationId,
              });
              const url = URL.createObjectURL(new Blob([JSON.stringify(result)], { type: 'application/json' }));
              const link = document.createElement('a');
              link.href = url;
              link.download = 'freightos-' + organizationId + '.json';
              link.click();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            } catch {
              alert(t('Dışa aktarım başarısız', 'Export failed'));
            }
          }}
        >
          {t('Şirket verilerini indir', 'Export organization data')}
        </button>
        <Link href="/pricing">{t('Fiyatları karşılaştır', 'Compare plans')}</Link>
        {d.admin && (
          <button onClick={() => setAdmin(!admin)}>
            {admin ? t('Aboneliğe dön', 'Back to subscription') : 'Monetization & Billing Admin Center'}
          </button>
        )}
      </div>
      {admin && d.admin ? (
        <Center organizationId={organizationId} userId={userId} tr={tr} />
      ) : (
        <>
          <p>
            {t(
              'Ödeme alınmaz. Süre sonunda otomatik yenileme veya ücretli geçiş yoktur.',
              'No payment is collected. Terms end without automatic renewal or conversion.',
            )}
          </p>
          <fieldset disabled={action.isPending}>
            <div className="bill-grid">
              {d.access.map(({ plan: x, endsAt, program }) => (
                <article key={x.lane}>
                  <h3>
                    {role(x.lane)} ·{' '}
                    {x.name === 'Inactive'
                      ? t('Etkin değil', 'Inactive')
                      : x.name === 'trial'
                        ? t('Deneme', 'Trial')
                        : x.name === 'pilot'
                          ? 'Pilot'
                          : x.name}
                  </h3>
                  <p>
                    {endsAt
                      ? Math.max(0, Math.ceil((Date.parse(endsAt) - now) / 86400000)) +
                        t(' gün kaldı · ', ' days left · ') +
                        new Date(endsAt).toLocaleString(locale)
                      : program === 'expired'
                        ? t('Önceki süre doldu', 'Previous term ended')
                        : t('Süre sınırı yok', 'No end date')}
                  </p>
                  {endsAt && (
                    <button
                      onClick={() => {
                        if (
                          confirm(
                            t('Bu erişimi hemen sonlandırmak istiyor musunuz?', 'End this access immediately?'),
                          )
                        )
                          action.mutate({ action: 'cancel', lane: x.lane });
                      }}
                    >
                      {t('Erişimi sonlandır', 'End access')}
                    </button>
                  )}
                </article>
              ))}
            </div>
            {!d.activated && (
              <button
                className="bill-primary"
                onClick={() => action.mutate({ action: 'activate', program: 'trial' })}
              >
                {p.trialDays}
                {t(' günlük denemeyi başlat', ' days · Start trial')}
              </button>
            )}
            {d.soloEligible && (
              <button onClick={() => action.mutate({ action: 'activate', program: 'solo' })}>
                Solo · {p.soloDays}
                {t(' günü başlat', ' days · Activate')}
              </button>
            )}
            <h3>
              {t('Kullanım', 'Usage')} · {d.usage.period} UTC
            </h3>
            <div className="bill-grid">
              {(['vehicles', 'listings', 'api', 'sms', 'storage'] as const).map((field, i) => {
                const paid = d.access.filter((x) => x.endsAt !== null);
                const values = (paid.length ? paid : d.access)
                  .filter((x) => x.plan.name !== 'Inactive')
                  .map((x) => (field === 'vehicles' || field === 'listings' ? x.plan.max : x.plan[field]));
                const limit =
                  field === 'vehicles' || field === 'listings'
                    ? d.access[i].plan.name === 'Inactive'
                      ? 0
                      : d.access[i].plan.max
                    : values.includes(null)
                      ? null
                      : Math.max(...values.map((x) => x ?? 0));
                return (
                  <article key={field}>
                    {
                      [
                        t('Araç', 'Vehicles'),
                        t('İlan', 'Listings'),
                        'API',
                        'SMS',
                        t('Depolama (bayt)', 'Storage (bytes)'),
                      ][i]
                    }
                    <strong>
                      {d.usage[field].toLocaleString(locale)} / {limit ?? '∞'}
                    </strong>
                    {!!limit && <progress aria-label={field} value={d.usage[field]} max={limit} />}
                  </article>
                );
              })}
            </div>
            <article>
              <h3>{t('Plan değişikliği ve özel teklif', 'Change plan or request a quote')}</h3>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  action.mutate({
                    action: 'request',
                    lane: plan.lane,
                    name: plan.name,
                    capacity: Number(f.get('capacity')),
                    yearly,
                    version: p.version,
                    code: f.get('code') || undefined,
                    note: f.get('note'),
                  });
                }}
              >
                <div className="bill-grid">
                  <label>
                    {t('Plan', 'Plan')}
                    <select value={key(plan)} onChange={(e) => setChoice(e.target.value)}>
                      {p.plans.map((x) => (
                        <option key={key(x)} value={key(x)}>
                          {role(x.lane)} · {x.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {plan.lane === 'carrier'
                      ? t('Araç sayısı', 'Vehicle count')
                      : t('Aylık ilan', 'Monthly listings')}
                    <input
                      key={choice}
                      name="capacity"
                      type="number"
                      min={1}
                      max={plan.max ?? 1e9}
                      required
                      defaultValue={
                        choice === params.get('lane') + '/' + params.get('plan')
                          ? Number(params.get('capacity')) || 1
                          : Math.max(1, capacity)
                      }
                    />
                  </label>
                  <label>
                    {t('Dönem', 'Period')}
                    <select value={String(yearly)} onChange={(e) => setYearly(e.target.value === 'true')}>
                      <option value="false">{t('Aylık', 'Monthly')}</option>
                      <option value="true">
                        {t('Yıllık', 'Yearly')} −{p.annualDiscount}%
                      </option>
                    </select>
                  </label>
                  <label>
                    {t('Kupon veya referans', 'Coupon or referral')}
                    <input name="code" maxLength={48} />
                  </label>
                </div>
                <label>
                  {t('Talep ayrıntıları', 'Request details')}
                  <textarea name="note" maxLength={500} />
                </label>
                <button className="bill-primary">
                  {plan.monthly === null
                    ? t('Kurumsal teklif iste', 'Request enterprise quote')
                    : t('Plan talebi gönder', 'Request plan') +
                      ' · ' +
                      money(termPrice(plan.monthly, yearly, p.annualDiscount))}
                </button>{' '}
                {t('KDV hariç', 'Excluding VAT')}
              </form>
            </article>
            {action.error && (
              <p role="alert">
                {action.error instanceof ApiError && action.error.code} ·{' '}
                {t(
                  'İşlem kaydedilemedi. Planı, kotayı ve kodu kontrol edin.',
                  'Unable to save. Check the plan, quota and code.',
                )}
              </p>
            )}
            {action.isSuccess && <p role="status">{t('Kaydedildi', 'Saved')}</p>}
            {offers.map((o) => {
              const { code, ...rest } = o.payload;
              const term = termSchema.parse(rest);
              return (
                <article key={o.id}>
                  <h3>
                    {role(term.plan.lane)} · {term.plan.name} · {money(term.total, term.currency)} /{' '}
                    {term.yearly ? t('yıl', 'year') : t('ay', 'month')}
                  </h3>
                  <p>
                    {String(code ?? '')} · {t('Kapasite', 'Capacity')} {term.plan.max ?? '∞'} ·{' '}
                    {term.plan.features.join(', ')}
                  </p>
                  <button
                    onClick={() => {
                      if (
                        confirm(
                          t(
                            'Mevcut planı şimdi değiştir? Tahsilat yapılmaz.',
                            'Replace current plan now? No payment will be taken.',
                          ),
                        )
                      )
                        action.mutate({ action: 'accept', offer: o.id });
                    }}
                  >
                    {t('Teklifi onayla', 'Confirm offer')}
                  </button>
                </article>
              );
            })}
          </fieldset>
          <div className="bill-line">
            <h3>{t('Faturalama geçmişi', 'Billing history')}</h3>
            <a
              download="billing.json"
              href={'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(d.history))}
            >
              {t('Geçmişi dışa aktar', 'Export history')}
            </a>
          </div>
          {d.history.map((row) => (
            <details key={row.id}>
              <summary>
                {new Date(row.createdAt).toLocaleString(locale)} ·{' '}
                {(
                  {
                    request: t('Talep', 'Plan request'),
                    accepted: t('Onay', 'Accepted'),
                    offer: t('Teklif', 'Offer'),
                    carrier: role('carrier'),
                    shipper: role('shipper'),
                    payment: t('Ödeme', 'Payment'),
                    invoice: t('Fatura', 'Invoice'),
                    redemption: t('Kupon', 'Coupon'),
                    optionalFee: t('Hizmet bedeli', 'Service fee'),
                    pilotDates: t('Pilot tarihleri', 'Pilot dates'),
                  } as Record<string, string>
                )[row.kind] ?? row.kind}{' '}
                {typeof row.payload.amount === 'number' && money(row.payload.amount, String(row.payload.currency))}
              </summary>
              <p>
                {typeof row.payload.name === 'string' && row.payload.name}{' '}
                {typeof row.payload.reference === 'string' && row.payload.reference}
                {typeof row.payload.total === 'number' && money(row.payload.total, String(row.payload.currency))} ·
                v{row.version}
                {row.endsAt && ' · ' + new Date(row.endsAt).toLocaleString(locale)}
              </p>
              {typeof row.payload.note === 'string' && <p>{row.payload.note}</p>}
            </details>
          ))}
        </>
      )}
    </section>
  );
}
