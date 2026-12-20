'use client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { billingCenter, billingPolicy, type BillingPolicy, type BillingPlan } from '@freightos/contracts';
import { DualApproval } from '../accounts/trust-security';
import { request, ApiError } from '../private-workspace/api-client';
import { useCommand } from './dashboard';
import { UnitEconomicsPanel } from './unit-economics-panel';

const labels: Record<string, [string, string]> = {
  annualDiscount: ['Yıllık indirim (%)', 'Annual discount (%)'],
  pilotDays: ['Pilot (gün)', 'Pilot days'],
  trialDays: ['Deneme (gün)', 'Trial days'],
  soloDays: ['Solo (gün)', 'Solo days'],
  carrier: ['Taşıyıcı', 'Carrier'],
  shipper: ['Gönderici', 'Shipper'],
  max: ['Kapasite', 'Capacity'],
  monthly: ['Aylık tutar', 'Monthly price'],
  storage: ['Depolama', 'Storage'],
  api: ['API', 'API'],
  sms: ['SMS', 'SMS'],
  matching: ['Eşleştirme', 'Matching'],
  fleet: ['Filo', 'Fleet'],
  publish: ['Yayın', 'Publishing'],
  marketplace: ['Pazaryeri', 'Marketplace'],
  rfq: ['Teklif talebi', 'RFQ'],
  bindingBookings: ['Bağlayıcı rezervasyon', 'Binding bookings'],
  paidSubscriptions: ['Ücretli abonelikler', 'Paid subscriptions'],
  freightPayments: ['Navlun ödemeleri', 'Freight payments'],
  regulated: ['Düzenlemeye tabi hizmetler', 'Regulated services'],
  acquisition: ['Müşteri edinme', 'Acquisition'],
  infrastructure: ['Altyapı', 'Infrastructure'],
  partner: ['İş ortağı geliri', 'Partner revenue'],
  fees: ['Hizmet bedelleri', 'Service fees'],
  optionalFee: ['İsteğe bağlı hizmet', 'Optional fee'],
  cash: ['Tahsilat', 'Cash received'],
  payment: ['Ödeme', 'Payment'],
  invoice: ['Fatura', 'Invoice'],
  churn: ['Müşteri kaybı', 'Churn'],
  conversion: ['Dönüşüm', 'Conversion'],
  costToServe: ['Hizmet maliyeti', 'Cost to serve'],
  referrer: ['Yönlendiren', 'Referrer'],
  customer: ['Müşteri', 'Customer'],
};
const label = (key: string, tr: boolean) => labels[key]?.[tr ? 0 : 1] ?? key;
const date = (s: FormDataEntryValue | null) => (s ? new Date(String(s) + 'Z').toISOString() : undefined);
function Limits({
  tr,
  plan,
  update,
}: {
  tr: boolean;
  plan: BillingPolicy['premium'];
  update: (p: BillingPolicy['premium']) => void;
}) {
  return (
    <div className="bill-grid">
      {(['api', 'sms', 'storage'] as const).map((k) => (
        <label key={k}>
          {label(k, tr)}
          <input
            type="number"
            placeholder="∞"
            min={0}
            value={plan[k] ?? ''}
            onChange={(e) => update({ ...plan, [k]: e.target.value === '' ? null : +e.target.value })}
          />
        </label>
      ))}
      {(['fleet', 'matching', 'publish'] as const).map((k) => (
        <label key={k}>
          <input
            type="checkbox"
            checked={plan.features.includes(k)}
            onChange={(e) =>
              update({
                ...plan,
                features: e.target.checked ? [...plan.features, k] : plan.features.filter((x) => x !== k),
              })
            }
          />
          {label(k, tr)}
        </label>
      ))}
    </div>
  );
}
function Editor({ tr, plan, update }: { tr: boolean; plan: BillingPlan; update: (x: BillingPlan) => void }) {
  return (
    <>
      <div className="bill-grid">
        <label>
          Plan
          <input
            required
            maxLength={48}
            value={plan.name}
            onChange={(e) => update({ ...plan, name: e.target.value })}
          />
        </label>
        {(['max', 'monthly'] as const).map((k) => (
          <label key={k}>
            {label(k, tr)}
            <input
              type="number"
              min={k === 'max' ? 1 : 0}
              placeholder="—"
              value={plan[k] ?? ''}
              onChange={(e) => update({ ...plan, [k]: e.target.value === '' ? null : +e.target.value })}
            />
          </label>
        ))}
      </div>
      <Limits tr={tr} plan={plan} update={(x) => update({ ...plan, ...x })} />
    </>
  );
}
function Catalog({
  initial,
  save,
  tr,
}: {
  initial: BillingPolicy;
  save: (x: BillingPolicy) => void;
  tr: boolean;
}) {
  const [p, set] = useState(initial);
  const t = (a: string, b: string) => (tr ? a : b);
  const valid = billingPolicy.safeParse(p);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (valid.success) save(valid.data);
      }}
    >
      <div className="bill-grid">
        <label>
          {t('Para birimi', 'Currency')}
          <input
            required
            maxLength={3}
            value={p.currency}
            onChange={(e) => set({ ...p, currency: e.target.value.toUpperCase() })}
          />
        </label>
        <label>
          {t('Lansman', 'Launch')} UTC
          <input
            type="datetime-local"
            value={p.launch?.slice(0, 16) ?? ''}
            onChange={(e) => set({ ...p, launch: date(e.target.value) ?? null })}
          />
        </label>
        {(['annualDiscount', 'pilotDays', 'trialDays', 'soloDays'] as const).map((k) => (
          <label key={k}>
            {label(k, tr)}
            <input
              required
              type="number"
              min={0}
              value={p[k]}
              onChange={(e) => set({ ...p, [k]: +e.target.value })}
            />
          </label>
        ))}
      </div>
      {p.plans.map((x, i) => (
        <details key={i}>
          <summary>
            {label(x.lane, tr)} · {x.name} · {x.monthly === null ? '—' : x.monthly / 100 + ' ' + p.currency}
          </summary>
          <Editor
            tr={tr}
            plan={x}
            update={(v) => set({ ...p, plans: p.plans.map((y, j) => (i === j ? v : y)) })}
          />
        </details>
      ))}
      <details>
        <summary>Premium</summary>
        <Limits tr={tr} plan={p.premium} update={(premium) => set({ ...p, premium })} />
      </details>
      <details>
        <summary>{t('Kupon ve referanslar', 'Coupons and referrals')}</summary>
        {p.codes.map((c, i) => {
          const patch = (value: Partial<typeof c>) =>
            set({ ...p, codes: p.codes.map((x, j) => (j === i ? { ...x, ...value } : x)) });
          return (
            <div className="bill-grid" key={i}>
              <label>
                {t('Kod', 'Code')}
                <input value={c.code} onChange={(e) => patch({ code: e.target.value })} />
              </label>
              <label>
                %
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={c.discount}
                  onChange={(e) => patch({ discount: +e.target.value })}
                />
              </label>
              <label>
                UTC
                <input
                  type="datetime-local"
                  value={c.expires.slice(0, 16)}
                  onChange={(e) => patch({ expires: date(e.target.value) ?? '' })}
                />
              </label>
              {(['referrer', 'customer'] as const).map((k) => (
                <label key={k}>
                  {label(k, tr)} ID
                  <input value={c[k] ?? ''} onChange={(e) => patch({ [k]: e.target.value || null })} />
                </label>
              ))}
              <button type="button" onClick={() => set({ ...p, codes: p.codes.filter((_, j) => j !== i) })}>
                {t('Sil', 'Remove')}
              </button>
            </div>
          );
        })}
        <button
          type="button"
          onClick={() =>
            set({
              ...p,
              codes: [...p.codes, { code: '', discount: 0, expires: '', referrer: null, customer: null }],
            })
          }
        >
          {t('Kod ekle', 'Add code')}
        </button>
      </details>
      <details>
        <summary>{t('Yasal izinler', 'Legal permissions')}</summary>
        <p>{t('Ayrıca bağımsız sunucu onayı gerekir.', 'Separate server approval is also required.')}</p>
        {Object.entries(p.legal).map(([k, v]) => (
          <label key={k}>
            <input
              type="checkbox"
              checked={v}
              onChange={(e) => set({ ...p, legal: { ...p.legal, [k]: e.target.checked } })}
            />
            {label(k, tr)}
          </label>
        ))}
      </details>
      {!valid.success && (
        <p role="alert">
          {t('Alanları ve kapasite sırasını kontrol edin', 'Check fields and capacity order')} ·{' '}
          {valid.error.issues.map((x) => x.path.join('.')).join(', ')}
        </p>
      )}
      <button className="bill-primary" disabled={!valid.success}>
        {t('Yeni sürümü yayımla', 'Publish new version')}
      </button>
    </form>
  );
}
export default function Center({
  organizationId,
  userId,
  tr,
}: {
  organizationId: string;
  userId: string;
  tr: boolean;
}) {
  const t = (a: string, b: string) => (tr ? a : b);
  const query = useQuery({
    queryKey: ['private', userId, organizationId, 'billing-admin'],
    queryFn: ({ signal }) => request('/billing/admin', billingCenter, { organizationId, signal }),
  });
  const action = useCommand(organizationId, () => void query.refetch(), true);
  const [target, setTarget] = useState('');
  const [custom, setCustom] = useState<BillingPlan>();
  const data = query.data;
  if (!data)
    return <><p>Yönetim işlemleri için Güven Merkezi üzerinden iki aşamalı doğrulamayı tamamlayın.</p><button onClick={() => query.refetch()}>{query.error ? t('Yeniden dene', 'Retry') : '…'}</button></>;
  const plan = custom ?? data.policy.plans[0];
  return (
    <fieldset disabled={action.isPending}>
      <h3>Monetization & Billing Admin Center</h3>
      <p>
        {t(
          'Tutar girişleri kuruş, depolama bayt, tarihler UTC. Boş kota sınırsızdır.',
          'Enter money in minor units, storage in bytes and dates in UTC. Blank quotas are uncapped.',
        )}
      </p>
      {Object.entries(data.metrics).map(([unit, values]) => (
        <div className="bill-grid" key={unit}>
          {Object.entries(values).map(([name, n]) => {
            const pct = ['churn', 'conversion'].includes(name);
            return (
              <article key={name}>
                {label(name, tr)}
                <strong>{n === null ? '—' : pct ? n.toFixed(2) + '%' : n / 100 + ' ' + unit}</strong>
              </article>
            );
          })}
        </div>
      ))}
      {data.costs.map((c) => (
        <p key={c.organizationId + c.currency}>
          {c.organizationId} · {c.amount / 100} {c.currency}
        </p>
      ))}
      {data.unitEconomics && (
        <UnitEconomicsPanel
          data={data.unitEconomics}
          operationsStatus={data.operationsStatus}
          policy={data.policy}
          version={data.version}
          tr={tr}
          onAction={(payload) => action.mutate(payload)}
        />
      )}
      <article>
        <h3>
          {t('Ticari kurallar', 'Commercial policy')} · v{data.version}
        </h3>
        <Catalog
          key={data.version}
          tr={tr}
          initial={data.policy}
          save={(policy) => action.mutate({ action: 'catalog', policy, version: data.version })}
        />
      </article>
      <article>
        <h3>{t('Talepler', 'Requests')}</h3>
        {data.requests.map((x) => (
          <details key={x.id}>
            <summary>
              {String(x.payload.name)} · {String(x.payload.capacity)} · {x.organizationId}
            </summary>
            <p>{String(x.payload.note)}</p>
            {x.version === data.version && typeof x.payload.total === 'number' && x.payload.total > 0 && (
              <button
                onClick={() =>
                  action.mutate({ action: 'approve', organizationId: x.organizationId, request: x.id })
                }
              >
                {t('Teklifi onayla', 'Approve offer')} · {x.payload.total / 100} {String(x.payload.currency)} /{' '}
                {x.payload.yearly ? t('yıl', 'year') : t('ay', 'month')}
              </button>
            )}
            <button
              onClick={() => {
                setTarget(x.organizationId);
                setCustom(data.policy.plans.find((y) => y.name === x.payload.name && y.lane === x.payload.lane));
              }}
            >
              {t('Şirketi seç', 'Select company')}
            </button>
          </details>
        ))}
        <label>
          {t('Hedef şirket kimliği', 'Target organization ID')}
          <input value={target} onChange={(e) => setTarget(e.target.value)} />
        </label>
        <fieldset disabled={!target}>
          <details>
            <summary>{t('Pilot erişimi', 'Pilot access')}</summary>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                action.mutate({
                  action: 'pilot',
                  solo: f.has('solo'),
                  organizationId: target,
                  start: date(f.get('start')),
                  end: date(f.get('end')),
                });
              }}
            >
              <label>
                <input name="solo" type="checkbox" />{' '}
                {t('Solo pilotu · lansman tarihinden bağımsız', 'Solo pilot · override launch window')}
              </label>
              <label>
                {t('Başlangıç', 'Start')} UTC
                <input type="datetime-local" name="start" />
              </label>
              <label>
                {t('Bitiş', 'End')} UTC
                <input type="datetime-local" name="end" />
              </label>
              <button>{t('Pilot erişimini uygula', 'Grant pilot access')}</button>
            </form>
          </details>
          <details>
            <summary>{t('Özel teklif', 'Custom offer')}</summary>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                action.mutate({
                  action: 'offer',
                  organizationId: target,
                  currency: f.get('currency'),
                  plan,
                  yearly: f.has('yearly'),
                  validUntil: date(f.get('until')),
                });
              }}
            >
              <label>
                {t('Faaliyet', 'Activity')}
                <select
                  value={plan.lane}
                  onChange={(e) => setCustom({ ...plan, lane: e.target.value as BillingPlan['lane'] })}
                >
                  <option value="carrier">{label('carrier', tr)}</option>
                  <option value="shipper">{label('shipper', tr)}</option>
                </select>
              </label>
              <Editor tr={tr} plan={plan} update={setCustom} />
              <label>
                {t('Para birimi', 'Currency')}
                <input name="currency" defaultValue={data.policy.currency} />
              </label>
              <label>
                <input name="yearly" type="checkbox" />
                {t('Yıllık', 'Annual')}
              </label>
              <label>
                {t('Geçerlilik', 'Valid until')} UTC
                <input name="until" type="datetime-local" required />
              </label>
              <button disabled={plan.monthly === null}>{t('Teklif sun', 'Issue offer')}</button>
            </form>
          </details>
          <details>
            <summary>{t('Maliyet ve gelir kaydı', 'Cost and revenue entry')}</summary>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                action.mutate({
                  action: 'record',
                  organizationId: target,
                  ...Object.fromEntries(f),
                  amount: Number(f.get('amount')),
                });
              }}
            >
              <label>
                {t('Tür', 'Type')}
                <select name="category">
                  {['infrastructure', 'acquisition', 'partner', 'optionalFee', 'invoice', 'payment', 'sms'].map(
                    (x) => (
                      <option key={x} value={x}>
                        {label(x, tr)}
                      </option>
                    ),
                  )}
                </select>
              </label>
              <label>
                {t('Tutar veya SMS adedi', 'Amount or SMS count')}
                <input name="amount" type="number" required min={0} />
              </label>
              <label>
                {t('Para birimi', 'Currency')}
                <input name="currency" defaultValue={data.policy.currency} />
              </label>
              <label>
                {t('Benzersiz referans', 'Unique reference')}
                <input name="reference" required maxLength={48} />
              </label>
              <button>{t('Kaydet', 'Record entry')}</button>
            </form>
          </details>
        </fieldset>
      </article>
      {action.error instanceof ApiError && action.error.code==='DUAL_REQUIRED' && action.variables && <>
        <DualApproval organizationId={organizationId} kind="billing" payload={action.variables}/>
        <button type="button" onClick={()=>action.mutate(action.variables!)}>Onaylanan işlemi uygula</button>
      </>}
      {action.error && <p role="alert">{action.error.message}</p>}
      {action.isSuccess && <p role="status">{t('Kaydedildi', 'Saved')}</p>}
    </fieldset>
  );
}
