'use client';
import { useState, useSyncExternalStore } from 'react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Boxes, Truck, Sun, Moon, ArrowUpRight, Check } from 'lucide-react';
import { BRAND_CONFIG, planFor, publicPricing, termPrice, type BillingPlan } from '@freightos/contracts';
import { SiteHeader } from '@/components/site-header';
import { AccountLanguage, setAccountLocale, useAccountLocale } from '@/features/accounts/i18n';
import { homeCopy } from '@/features/marketing/home-copy';
import { request } from '@/features/private-workspace/api-client';
import '../sprint-02.css';
import './pricing.css';

export default function Page() {
  const [client] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={client}>
      <Pricing />
    </QueryClientProvider>
  );
}
const subscribeHydration = () => () => {};
function Pricing() {
  const hydrated = useSyncExternalStore(subscribeHydration, () => true, () => false);
  const { locale: accountLocale } = useAccountLocale('tr');
  const tr = accountLocale !== 'en';
  const [light, setLight] = useState(false),
    [year, setYear] = useState(false);
  const toggleLocale = () => setAccountLocale(tr ? 'en' : 'tr');
  const [lane, setLane] = useState<BillingPlan['lane']>('carrier');
  const [quantity, setQuantity] = useState({ carrier: 1, shipper: 1 });
  const t = (a: string, b: string) => (tr ? a : b);
  const locale = tr ? 'tr' : 'en';
  const data = useQuery({
    enabled: hydrated,
    queryKey: ['pricing', locale],
    queryFn: ({ signal }) => request('/billing/pricing', publicPricing, { signal, locale }),
    retry: 1,
  });
  const p = data.data;
  const carrier = lane === 'carrier';
  const plans = p?.plans.filter((x) => x.lane === lane) ?? [];
  const count = quantity[lane];
  const selected = planFor(plans, lane, count);
  const unit = carrier ? t('Motorlu araç', 'Powered vehicles') : t('Aylık ilan', 'Monthly listings');
  const price = (x: BillingPlan) =>
    x.monthly === null
      ? t('Özel teklif', 'Custom quote')
      : new Intl.NumberFormat(tr ? 'tr-TR' : 'en-GB', {
          style: 'currency',
          currency: p!.currency,
          minimumFractionDigits: 0,
        }).format(termPrice(x.monthly, year, p!.annualDiscount) / 100);
  const period = year ? t('yıl', 'year') : t('ay', 'month');
  const range = (i: number) => {
    const first = (plans[i - 1]?.max ?? 0) + 1;
    return plans[i].max === null ? first + '+' : plans[i].max === first ? first : first + '–' + plans[i].max;
  };
  const href = (plan: BillingPlan) =>
    '/private-workspace?' +
    new URLSearchParams({
      view: 'company',
      billing: '1',
      plan: plan.name,
      lane,
      year: String(year),
      capacity: String(plan === selected ? count : (plan.max ?? (plans.at(-2)?.max ?? 0) + 1)),
      lang: tr ? 'tr' : 'en',
    });
  const set = (n: number) => {
    if (!Number.isFinite(n)) return;
    setQuantity({ ...quantity, [lane]: Math.min(1e9, Math.max(1, Math.trunc(n))) });
  };
  return (
    <div
      data-theme={light ? 'light' : 'dark'}
      lang={tr ? 'tr' : 'en'}
      className={'s2-site price-site' + (light ? ' price-light' : '')}
    >
      <AccountLanguage override={locale} />
      <SiteHeader copy={tr ? homeCopy.tr : homeCopy.en} />
      <main>
        <div className="price-tools">
          <button onClick={toggleLocale}>{tr ? 'English' : 'Türkçe'}</button>
          <button aria-label={t('Temayı değiştir', 'Switch theme')} onClick={() => setLight(!light)}>
            {light ? <Moon size={18} /> : <Sun size={18} />}
          </button>
        </div>
        <h1>{t('Operasyonunuza uygun planı bulun.', 'Find a plan for your freight operation.')}</h1>
        <p>
          {t(
            'Standart kurulum, veri aktarımı ve sürücü erişimi ücretsiz. Zorunlu komisyon yok.',
            'Standard onboarding, data import and driver access are free. No mandatory commission.',
          )}
        </p>
        {data.isPending && <p role="status">{t('Planlar yükleniyor…', 'Loading plans…')}</p>}
        {data.error && (
          <button onClick={() => data.refetch()}>
            {t('Fiyatlar alınamadı. Yeniden dene', 'Pricing unavailable. Retry')}
          </button>
        )}
        {p && selected && (
          <>
            <div className="price-controls">
              <div>
                {(['carrier', 'shipper'] as const).map((x) => (
                  <button key={x} aria-pressed={x === lane} onClick={() => setLane(x)}>
                    {x === 'carrier' ? (
                      <>
                        <Truck size={18} />
                        {t('Taşıyıcı', 'Carrier')}
                      </>
                    ) : (
                      <>
                        <Boxes size={18} />
                        {t('Gönderici', 'Shipper')}
                      </>
                    )}
                  </button>
                ))}
              </div>
              <div>
                <button aria-pressed={!year} onClick={() => setYear(false)}>
                  {t('Aylık', 'Monthly')}
                </button>
                <button aria-pressed={year} onClick={() => setYear(true)}>
                  {t('Yıllık', 'Yearly')} {p.annualDiscount > 0 && '−' + p.annualDiscount + '%'}
                </button>
              </div>
            </div>
            <section className="price-meter">
              <div>
                <label>
                  {unit}
                  <input type="number" min={1} max={1e9} value={count} onChange={(e) => set(+e.target.value)} />
                </label>
                <input
                  type="range"
                  aria-label={unit}
                  min={1}
                  max={(plans.at(-2)?.max ?? 0) + 1}
                  value={count}
                  onChange={(e) => set(+e.target.value)}
                />
                <div className="price-ticks">
                  <span>1</span>
                  <span>{(plans.at(-2)?.max ?? 0) + 1}+</span>
                </div>
              </div>
              <div aria-live="polite">
                <b>{selected.name}</b>
                <strong>
                  {price(selected)} {selected.monthly !== null && <small>/ {period}</small>}
                </strong>
                <span>
                  {t(BRAND_CONFIG.tax.labelTr, BRAND_CONFIG.tax.labelEn)} · {p.currency}
                </span>
              </div>
              <Link href={href(selected)}>
                {selected.monthly === null ? t('Teklif iste', 'Request quote') : t('Planı incele', 'Review plan')}{' '}
                <ArrowUpRight size={18} />
              </Link>
            </section>
            <div className="price-programs">
              <p>
                <b>
                  {p.pilotDays} {t('gün ücretsiz', 'days free')}
                </b>{' '}
                {t('Kurucu pilot müşteriler için standart premium.', 'Standard premium for founding pilots.')}
              </p>
              <p>
                <b>
                  {p.soloDays} {t('gün ücretsiz', 'days free')}
                </b>{' '}
                {t(
                  'İlk yıl katılan doğrulanmış tek araçlı taşıyıcılar.',
                  'Verified Solo carriers joining in the launch year.',
                )}{' '}
                {p.launch
                  ? new Date(p.launch).toLocaleDateString(tr ? 'tr' : 'en')
                  : t('Lansman tarihi bekleniyor.', 'Launch date pending.')}
              </p>
            </div>
            <div className="price-cards">
              {plans.map((plan, i) => (
                <button
                  key={plan.name}
                  aria-pressed={plan === selected}
                  onClick={() => set((plans[i - 1]?.max ?? 0) + 1)}
                >
                  <b>
                    {plan.name} {plan === selected && <Check size={16} />}
                  </b>
                  <strong>{price(plan)}</strong>
                  <span>
                    {unit} · {range(i)}
                  </span>
                </button>
              ))}
            </div>
            <h2>{t('Plan karşılaştırması', 'Compare plans')}</h2>
            <div
              className="price-scroll"
              tabIndex={0}
              role="region"
              aria-label={t('Plan karşılaştırması tablosu', 'Plan comparison table')}
            >
              <table>
                <thead>
                  <tr>
                    <th>{unit}</th>
                    {plans.map((x, i) => (
                      <th key={x.name} aria-current={x === selected}>
                        {x.name}
                        <br />
                        {range(i)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(['fleet', 'matching', 'publish', 'api', 'sms', 'storage'] as const).map((f, i) => (
                    <tr key={f}>
                      <th>
                        {
                          [
                            t('Filo yönetimi', 'Fleet management'),
                            t('Eşleştirme', 'Matching'),
                            t('İlan yayını', 'Publishing'),
                            'API',
                            'SMS',
                            t('Depolama (bayt)', 'Storage (bytes)'),
                          ][i]
                        }
                      </th>
                      {plans.map((x) => (
                        <td key={x.name} aria-current={x === selected}>
                          {f === 'api' || f === 'sms' || f === 'storage'
                            ? (x[f] ?? t('Kota yok', 'Uncapped'))
                            : x.features.includes(f)
                              ? t('Dahil', 'Included')
                              : '—'}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>
              {t(
                `${BRAND_CONFIG.commission.labelTr}. Pazaryeri erişimi ayrıca onay gerektirir.`,
                `${BRAND_CONFIG.commission.labelEn}. Marketplace access requires separate approval.`,
              )}
            </p>
            <h2>{t('Sık sorulan sorular', 'Frequently asked questions')}</h2>
            {[
              [
                t('Deneme sonunda ne olur?', 'What happens after a trial?'),
                p.trialDays +
                  t(
                    ' günlük işletme denemesi otomatik olarak ücretli plana geçmez. Geçmiş kayıtları görüntüleyebilir ve dışa aktarabilirsiniz.',
                    ' days of business trial access end without automatic conversion. You can still view and export historical records.',
                  ),
              ],
              [
                t('Hangi ilanlar sayılır?', 'Which listings count?'),
                t(
                  'Her bağımsız yayın bir kez sayılır. Taslaklar ve düzenlemeler sayılmaz. Kota dolduğunda ek ücret veya otomatik yükseltme yoktur.',
                  'Each independent publication counts once. Drafts and edits are excluded. There are no overage charges or automatic upgrades.',
                ),
              ],
              [
                t('Kart veya yıllık taahhüt gerekiyor mu?', 'Do I need a card or annual commitment?'),
                t(
                  'Hayır. Aylık plan seçebilirsiniz. Ödeme tahsilatı kapalıdır.',
                  'No. Monthly plans are available. Payment collection is disabled.',
                ),
              ],
              [
                t('Nasıl teklif alırım?', 'How do I request a quote?'),
                t(
                  'Enterprise seçin ve şirket sahibi olarak oturum açın. Kapasiteyi ve ihtiyacınızı onaylayıp talebi gönderin.',
                  'Choose Enterprise and sign in as an organization owner to confirm your capacity and send your request.',
                ),
              ],
            ].map(([q, a]) => (
              <details key={q}>
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </>
        )}
        <Link href="/legal/subscription" className="price-legal">{t('Abonelik ve kampanya koşulları (taslak)', 'Subscription terms (Turkish draft)')} <ArrowUpRight size={16}/></Link>
      </main>
    </div>
  );
}
