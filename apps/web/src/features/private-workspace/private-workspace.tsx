'use client';

import { FactorReplacement } from '@/features/accounts/factor-replacement';

import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { idSchema, marketProfile, type Identity } from '@freightos/contracts';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { accountRequestLocale, errorKey, localizedError, useAccountLocale } from '@/features/accounts/i18n';
import { AccessShell } from '@/features/accounts/access-shell';
import { PasswordField } from '@/features/accounts/account-page';
import { OrganizationSettings, SecuritySettings, TeamManagement } from '@/features/accounts/management';
import { ApiError, privateApi, request } from './api-client';
import type { QuotePrefill } from './finance-calculator';
import { OperationsOverview } from './overview';
import { PilotWorkspace } from './pilot-workspace';
import { Planning } from './planning';
import { RoutingWorkspace } from './routing-workspace';
import { Trips } from './trips';
import { Drivers } from './drivers';
import { Fleet } from './fleet';
import { DriverWorkspace } from './driver-workspace';
import { CompanySwitcher, PrivateShell, type WorkspaceView } from './workspace-presentation';
import dynamic from 'next/dynamic';
import { Listings } from './listings';
import { WorkspaceRequestProvider } from './workspace-request';
import { isMarketView, marketViews } from './marketplace-copy';

const Trust = dynamic(()=>import('../trust/center'),{loading:LoadingSkeleton});
const Billing = dynamic(()=>import('../billing/dashboard'),{loading:LoadingSkeleton});
const MarketplaceWorkspace = dynamic(() => import('./marketplace-workspace'), { loading: LoadingSkeleton });
const MarketplaceMetrics = dynamic(() => import('./marketplace-workspace').then(module => module.MarketplaceMetrics), { loading: LoadingSkeleton });
const FinanceWorkspace = dynamic(() => import('./finance-workspace'), { loading: LoadingSkeleton });
const DocumentsHub = dynamic(() => import('./documents-workspace').then(module => module.DocumentsHub), { loading: LoadingSkeleton });

const unauthorized = (error: Error | null) => error instanceof ApiError && error.status === 401;

export function PrivateWorkspace() {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  return <QueryClientProvider client={queryClient}>
    <WorkspaceRequestProvider value={request}><SessionWorkspace /></WorkspaceRequestProvider>
  </QueryClientProvider>;
}

function SessionWorkspace() {
  const client = useQueryClient();
  const { t, locale } = useAccountLocale();
  const [mfaRequired, requireMfa] = useState(false);
  const identity = useQuery({
    queryKey: ['identity'], queryFn: ({ signal }) => privateApi.me(signal, accountRequestLocale()), refetchInterval: 60_000,
  });
  const [signingIn, setSigningIn] = useState(false);
  const identityId = identity.data?.id;
  useEffect(() => {
    if (!identityId) return;
    let last = 0;
    function active(event: Event) {
      if (!event.isTrusted || document.hidden || Date.now() - last < 60_000) return;
      last = Date.now();
      void request('/auth/activity', null, { method: 'POST', body: {} }).catch(() =>
        client.invalidateQueries({ queryKey: ['identity'] }));
    }
    document.addEventListener('pointerdown', active);
    document.addEventListener('keydown', active);
    return () => {
      document.removeEventListener('pointerdown', active);
      document.removeEventListener('keydown', active);
    };
  }, [identityId, client]);
  const [loginError, setLoginError] = useState<keyof typeof t | ''>('');
  const signOut = useMutation({
    mutationFn: async () => {
      try { await privateApi.logout(); }
      catch (error) { if (!(error instanceof Error) || !unauthorized(error)) throw error; }
    },
    onSuccess: async () => {
      await client.cancelQueries();
      client.removeQueries({ queryKey: ['private'] });
      client.removeQueries({ queryKey: ['identity'] });
      await identity.refetch();
    },
  });

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    setSigningIn(true);
    setLoginError('');
    try {
      const user = await privateApi.login({ email: String(form.get('email')), password: String(form.get('password')), code: String(form.get('code') ?? '') || undefined });
      await client.cancelQueries({ queryKey: ['identity'] });
      client.removeQueries({ queryKey: ['private'] });
      client.setQueryData(['identity'], user);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'MFA_REQUIRED') {
        if (mfaRequired) setLoginError('bad');
        requireMfa(true);
      }
      else setLoginError(errorKey(error));
    } finally {
      const password = element.elements.namedItem('password');
      const code = element.elements.namedItem('code');
      if (code instanceof HTMLInputElement) code.value = '';
      if (password instanceof HTMLInputElement) password.value = '';
      setSigningIn(false);
    }
  }

  if (identity.isPending) return <AccessShell title={t.workspace}><LoadingSkeleton /></AccessShell>;
  if (unauthorized(identity.error)) return <AccessShell title={t.login}>
    <form className="private-panel private-login" onSubmit={login}>
      {identity.data && <p role="alert">{t.sessionExpired}</p>}
      <label>{t.email}<input type="email" name="email" autoComplete="username" required maxLength={254} /></label>
      <PasswordField name="password" label={t.password} current />
      {mfaRequired && <label>{locale === 'tr' ? 'Doğrulama veya kurtarma kodu' : locale === 'de' ? 'Bestätigungs- oder Wiederherstellungscode' : 'Authenticator or recovery code'}
        <input name="code" type="password" required autoComplete="one-time-code" maxLength={32} />
      </label>}
      {loginError && <p role="alert">{t[loginError]}</p>}
      <Button type="submit" disabled={signingIn}>{signingIn ? t.loading : t.login}</Button>
    </form>
    {mfaRequired && <FactorReplacement />}
    <div className="private-actions account-links"><Link href="/register">{t.register}</Link><Link href="/forgot-password">{t.forgot}</Link></div>
  </AccessShell>;
  if (identity.error || !identity.data) return <AccessShell title={t.workspace}>
    <ErrorState error={identity.error} retry={() => void identity.refetch()} />
  </AccessShell>;

  return <Organizations key={identity.data.id} user={identity.data} expire={() => void identity.refetch()}
    signOut={() => signOut.mutate()} signingOut={signOut.isPending} signOutError={signOut.error ? localizedError(signOut.error, t) : undefined} />;
}

function ErrorState({ error, retry }: { error: Error | null; retry: () => void }) {
  const { t } = useAccountLocale();
  return <div className="private-panel"><p role="alert">{localizedError(error, t)}</p><Button className="secondary" onClick={retry}>{t.again}</Button></div>;
}

function LoadingSkeleton() {
  const { t } = useAccountLocale();
  return <div className="private-loading" role="status"><span className="sr-only">{t.loading}</span><span /><span /><span /></div>;
}

function EmptyState({ text }: { text: string }) {
  return <p className="private-empty" role="status">{text}</p>;
}

function Organizations({ user, expire, signOut, signingOut, signOutError }: {
  user: Identity; expire: () => void; signOut: () => void; signingOut: boolean; signOutError?: string;
}) {
  const { t,locale } = useAccountLocale();
  const params = useSearchParams();
  const selected = params.get('organization');
  const requested = params.get('view');
  const views: WorkspaceView[] = ['pilot', 'freight', 'fleet', 'drivers', 'trips', 'planning', 'routes', 'documents', 'finance', 'company', 'team', 'security', 'trust', ...marketViews];
  const view = views.find(item => item === requested) ?? 'overview';
  const [page, setPage] = useState(1);
  const [booking, setBooking] = useState<{ organizationId: string; freightId: string; pickupAt: string; deliveryAt: string; title: string }>();
  const [financePrefill, setFinancePrefill] = useState<QuotePrefill | undefined>();

  function navigate(field: 'organization' | 'view', value: string, record?: Record<string, string>) {
    const next = new URLSearchParams(window.location.search);
    next.delete('financeFreight');
    next.delete('financeTrip');
    next.delete('marketFreight');
    next.delete('noticeRef');
    next.delete('docTab');
    next.delete('docTripId');
    next.delete('docCategory');
    next.delete('docEntityKind');
    next.delete('docEntityId');
    setBooking(undefined);
    if (field === 'view' && value === 'overview') next.delete(field);
    else next.set(field, value);
    for (const [key, item] of Object.entries(record ?? {})) next.set(key, item);
    const query = next.toString();
    window.history.pushState(null, '', window.location.pathname + (query ? '?' + query : ''));
  }

  const setView = (value: WorkspaceView) => navigate('view', value);
  const organizations = useQuery({
    queryKey: ['private', user.id, 'organizations', page],
    queryFn: ({ signal }) => privateApi.organizations(page, signal),
  });
  const active = organizations.data?.items.find(item => item.id === selected) ?? organizations.data?.items[0];
  const access = useQuery({
    queryKey: ['private', user.id, 'marketplace', active?.id, 'access'],
    enabled: !!active && active.role !== 'DRIVER',
    queryFn: ({ signal }) => request('/marketplace/access', marketProfile, { organizationId: active?.id, signal }),
  });
  const pilot = access.data?.enabled ? access.data : undefined;
  const allowedMarkets = pilot ? marketViews.filter(item => {
    if (item === 'marketListings') return pilot.shipper;
    if (item === 'market' || item === 'marketBids') return pilot.carrier;
    return true;
  }) : [];
  const marketView = allowedMarkets.find(item => item === view);
  const owner = active?.role === 'OWNER';
  const team = owner || active?.role === 'ADMIN';
  const marketFreight = idSchema.safeParse(params.get('marketFreight')).data;
  const currentView = (isMarketView(view) && !marketView) || (view === 'company' && !owner) || (view === 'team' && !team) || (view === 'finance' && active?.role === 'VIEWER') ? 'overview' : view;
  const selector = active && organizations.data &&
    <CompanySwitcher active={active} companies={organizations.data.items} select={id => navigate('organization', id)} />;

  const trust = active && view==='trust' && <Trust key={user.id+active.id} organizationId={active.id} userId={user.id}/>;
  if(active?.role==='DRIVER')return <PrivateShell user={user} signOut={signOut} signingOut={signingOut} error={signOutError}
    active={active} markets={[]} switcher={selector} view={view==='security'||view==='trust'?view:'overview'} changeView={setView}>
    {organizations.data && organizations.data.total>organizations.data.limit && <Pagination page={page} limit={organizations.data.limit} total={organizations.data.total} change={setPage}/>}
    {trust || (view==='security'?<SecuritySettings userId={user.id}/>:<DriverWorkspace key={active.id} organization={active} userId={user.id} expire={expire}/>)}
  </PrivateShell>;
  return <PrivateShell user={user} signOut={signOut} signingOut={signingOut} error={signOutError}
    active={active} markets={allowedMarkets} switcher={selector} view={currentView} changeView={setView}>
    {trust ? trust : currentView === 'security' ? <SecuritySettings userId={user.id} /> : <>
      {organizations.isPending && <LoadingSkeleton />}
      {organizations.error && <ErrorState error={organizations.error} retry={unauthorized(organizations.error) ? expire : () => void organizations.refetch()} />}
      {organizations.data && !active && <div className="private-panel">
        <EmptyState text={t.noOrg} />
        <div className="private-actions"><Link href="/onboarding">{t.newOrg}</Link><Link href="/accept-invitation">{t.invite}</Link></div>
      </div>}
      {active && organizations.data && <>
        <div className="organization-links private-actions">
          {owner&&<Link href={'/private-workspace?view=company&billing=1&organization='+active.id}>{locale==='tr'?'Abonelik ve faturalama':'Subscription & billing'}</Link>}
          <Link href="/onboarding">{t.newOrg}</Link>
          {organizations.data.total > organizations.data.limit && <Pagination page={page} limit={organizations.data.limit} total={organizations.data.total} change={setPage} />}
        </div>
        <div key={active.id}>
          {currentView === 'pilot' && <PilotWorkspace organization={active} userId={user.id} expire={expire} />}
          {currentView==='company'&&owner&&params.get('billing')==='1'&&<Billing organizationId={active.id} userId={user.id} tr={locale==='tr'}/>}
          {currentView === 'company' && owner && params.get('billing')!=='1' && <OrganizationSettings userId={user.id} organization={active} />}
          {currentView === 'team' && team && <TeamManagement userId={user.id} organization={active} />}
          {currentView === 'fleet' && <Fleet organization={active} userId={user.id} expire={expire} />}
          {currentView === 'drivers' && <Drivers organization={active} userId={user.id} expire={expire} />}
          {currentView === 'trips' && <Trips organization={active} userId={user.id} expire={expire}
            booking={pilot && booking?.organizationId === active.id ? booking : undefined}
            clearBooking={() => setView('trips')} />}
          {currentView === 'freight' && <Listings organization={active} userId={user.id} expire={expire}
            publish={pilot?.shipper && active.role !== 'VIEWER' ? item => navigate('view', 'marketListings', { marketFreight: item.id }) : undefined} />}
          {currentView === 'finance' && <FinanceWorkspace organization={active} userId={user.id} expire={expire} initialInputs={financePrefill} />}
          {currentView === 'planning' && <Planning organization={active} userId={user.id} expire={expire} />}
          {currentView === 'routes' && <RoutingWorkspace organization={active} userId={user.id} expire={expire}
            onTransferToFinance={prefill => {
              setFinancePrefill(prefill);
              navigate('view', 'finance');
            }} />}
          {currentView === 'documents' && <DocumentsHub organization={active} userId={user.id} expire={expire} />}
          {marketView && pilot && <MarketplaceWorkspace key={marketView} view={marketView}
            context={{ organization: active, userId: user.id, expire }} canQuote={pilot.carrier && active.role !== 'VIEWER'}
            freightId={marketFreight} planTrip={record => {
              navigate('view', 'trips');
              setBooking({ ...record, organizationId: active.id });
            }} />}
          {currentView === 'overview' && <>
            <OperationsOverview context={{ organization: active, userId: user.id, expire }}
              openFreight={() => setView('freight')} openPlanning={() => setView('planning')} openFinance={() => setView('finance')}
              openDocuments={() => setView('documents')} openPilot={() => setView('pilot')}
              openMarket={allowedMarkets.length ? () => setView(allowedMarkets[0]) : undefined} />
            {pilot && <MarketplaceMetrics context={{ organization: active, userId: user.id, expire }} open={setView} views={allowedMarkets} />}
          </>}
        </div>
      </>}
    </>}
  </PrivateShell>;
}

function Pagination({ page, limit, total, change }: { page: number; limit: number; total: number; change: (page: number) => void }) {
  const { t, locale } = useAccountLocale();
  return <div className="private-actions private-pagination">
    <Button className="secondary" disabled={page === 1} onClick={() => change(page - 1)}>{t.previous}</Button>
    <span>{t.page} {page} · {total.toLocaleString(locale)} {t.records}</span>
    <Button className="secondary" disabled={page * limit >= total} onClick={() => change(page + 1)}>{t.next}</Button>
  </div>;
}
