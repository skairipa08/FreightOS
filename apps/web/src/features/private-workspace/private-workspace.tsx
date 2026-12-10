'use client';

import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type FormEvent } from 'react';
import { freightQuerySchema, idSchema, marketProfile, type Freight, type FreightInput, type FreightQuery, type Identity, type Organization } from '@freightos/contracts';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { FilterBar } from '@/components/ui/filter-bar';
import { Toast } from '@/components/ui/feedback';
import { localizedError, useAccountLocale } from '@/features/accounts/i18n';
import { AccessShell } from '@/features/accounts/access-shell';
import { PasswordField } from '@/features/accounts/account-page';
import { OrganizationSettings, SecuritySettings, TeamManagement } from '@/features/accounts/management';
import { RegionalField } from '@/features/accounts/regional-field';
import { ApiError, privateApi, request } from './api-client';
import { OperationsOverview } from './overview';
import { Planning } from './planning';
import { Trips } from './trips';
import { Drivers } from './drivers';
import { Fleet } from './fleet';
import { FreightEditor } from './freight-editor';
import { CompanySwitcher, PrivateShell, type WorkspaceView } from './workspace-presentation';
import dynamic from 'next/dynamic';
import { isMarketView, marketViews } from './marketplace-copy';
import { PrivateFreightTable } from './private-freight-table';

const MarketplaceWorkspace = dynamic(() => import('./marketplace-workspace'), { loading: LoadingSkeleton });
const MarketplaceMetrics = dynamic(() => import('./marketplace-workspace').then(module => module.MarketplaceMetrics), { loading: LoadingSkeleton });
const FinanceWorkspace = dynamic(() => import('./finance-workspace'), { loading: LoadingSkeleton });

const unauthorized = (error: Error | null) => error instanceof ApiError && error.status === 401;
const defaultFilters = { page: 1, status: 'ACTIVE', sort: 'newest' } satisfies Partial<FreightQuery>;
type Filters = Parameters<typeof privateApi.freight>[1];

export function PrivateWorkspace() {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  return <QueryClientProvider client={queryClient}><SessionWorkspace /></QueryClientProvider>;
}

function SessionWorkspace() {
  const client = useQueryClient();
  const { t } = useAccountLocale();
  const identity = useQuery({
    queryKey: ['identity'], queryFn: ({ signal }) => privateApi.me(signal), refetchInterval: 60_000,
  });
  const [signingIn, setSigningIn] = useState(false);
  const [loginError, setLoginError] = useState('');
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
      const user = await privateApi.login({ email: String(form.get('email')), password: String(form.get('password')) });
      await client.cancelQueries({ queryKey: ['identity'] });
      client.removeQueries({ queryKey: ['private'] });
      client.setQueryData(['identity'], user);
    } catch (error) {
      setLoginError(localizedError(error, t));
    } finally {
      const password = element.elements.namedItem('password');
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
      {loginError && <p role="alert">{loginError}</p>}
      <Button type="submit" disabled={signingIn}>{signingIn ? t.loading : t.login}</Button>
    </form>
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
  const { t } = useAccountLocale();
  const params = useSearchParams();
  const selected = params.get('organization');
  const requested = params.get('view');
  const views: WorkspaceView[] = ['freight', 'fleet', 'drivers', 'trips', 'planning', 'finance', 'company', 'team', 'security', ...marketViews];
  const view = views.find(item => item === requested) ?? 'overview';
  const [page, setPage] = useState(1);
  const [booking, setBooking] = useState<{ organizationId: string; freightId: string; pickupAt: string; deliveryAt: string; title: string }>();

  function navigate(field: 'organization' | 'view', value: string, record?: Record<string, string>) {
    const next = new URLSearchParams(window.location.search);
    next.delete('financeFreight');
    next.delete('financeTrip');
    next.delete('marketFreight');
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
    enabled: !!active,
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

  return <PrivateShell user={user} signOut={signOut} signingOut={signingOut} error={signOutError}
    active={active} markets={allowedMarkets} switcher={selector} view={currentView} changeView={setView}>
    {currentView === 'security' ? <SecuritySettings userId={user.id} /> : <>
      {organizations.isPending && <LoadingSkeleton />}
      {organizations.error && <ErrorState error={organizations.error} retry={unauthorized(organizations.error) ? expire : () => void organizations.refetch()} />}
      {organizations.data && !active && <div className="private-panel">
        <EmptyState text={t.noOrg} />
        <div className="private-actions"><Link href="/onboarding">{t.newOrg}</Link><Link href="/accept-invitation">{t.invite}</Link></div>
      </div>}
      {active && organizations.data && <>
        <div className="organization-links private-actions">
          <Link href="/onboarding">{t.newOrg}</Link>
          {organizations.data.total > organizations.data.limit && <Pagination page={page} limit={organizations.data.limit} total={organizations.data.total} change={setPage} />}
        </div>
        <div key={active.id}>
          {currentView === 'company' && owner && <OrganizationSettings userId={user.id} organization={active} />}
          {currentView === 'team' && team && <TeamManagement userId={user.id} organization={active} />}
          {currentView === 'fleet' && <Fleet organization={active} userId={user.id} expire={expire} />}
          {currentView === 'drivers' && <Drivers organization={active} userId={user.id} expire={expire} />}
          {currentView === 'trips' && <Trips organization={active} userId={user.id} expire={expire}
            booking={pilot && booking?.organizationId === active.id ? booking : undefined}
            clearBooking={() => setView('trips')} />}
          {currentView === 'freight' && <Listings organization={active} userId={user.id} expire={expire}
            publish={pilot?.shipper && active.role !== 'VIEWER' ? item => navigate('view', 'marketListings', { marketFreight: item.id }) : undefined} />}
          {currentView === 'finance' && <FinanceWorkspace organization={active} userId={user.id} expire={expire} />}
          {currentView === 'planning' && <Planning organization={active} userId={user.id} expire={expire} />}
          {marketView && pilot && <MarketplaceWorkspace key={marketView} view={marketView}
            context={{ organization: active, userId: user.id, expire }} canQuote={pilot.carrier && active.role !== 'VIEWER'}
            freightId={marketFreight} planTrip={record => {
              navigate('view', 'trips');
              setBooking({ ...record, organizationId: active.id });
            }} />}
          {currentView === 'overview' && <>
            {pilot && <MarketplaceMetrics context={{ organization: active, userId: user.id, expire }} open={setView} views={allowedMarkets} />}
            <OperationsOverview context={{ organization: active, userId: user.id, expire }}
              openFreight={() => setView('freight')} openPlanning={() => setView('planning')} />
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

function Listings({ organization, userId, expire, publish }: {
  organization: Organization; userId: string; expire: () => void; publish?: (item: Freight) => void;
}) {
  const client = useQueryClient();
  const { t } = useAccountLocale();
  const [filters, setFilters] = useState<Filters>(defaultFilters);
  const [editor, setEditor] = useState<Freight | 'new' | null>(null);
  const [archiveItem, setArchiveItem] = useState<Freight | null>(null);
  const [notice, setNotice] = useState('');
  const key = ['private', userId, 'freight', organization.id];
  const canEdit = organization.role !== 'VIEWER';
  const canArchive = organization.role === 'OWNER' || organization.role === 'ADMIN';
  const listings = useQuery({
    queryKey: [...key, filters],
    queryFn: ({ signal }) => privateApi.freight(organization.id, filters, signal),
  });
  const save = useMutation({
    mutationFn: (input: FreightInput) => editor && editor !== 'new'
      ? privateApi.update(organization.id, editor.id, { ...input, distanceKm: input.distanceKm ?? null, version: editor.version })
      : privateApi.create(organization.id, input),
    onSuccess: async () => {
      if (editor === 'new') {
        setFilters(defaultFilters);
        filterForm.current?.reset();
      }
      setEditor(null);
      setNotice(t.loadSaved);
      await Promise.all([
        client.invalidateQueries({ queryKey: key }),
        client.invalidateQueries({ queryKey: ['private', userId, 'operations', organization.id] }),
      ]);
    },
    onError: error => { if (unauthorized(error)) expire(); },
  });
  const archive = useMutation({
    mutationFn: (item: Freight) => privateApi.update(organization.id, item.id, { version: item.version, status: 'ARCHIVED' }),
    onSuccess: async () => {
      setFilters(value => ({ ...value, page: 1 }));
      setArchiveItem(null);
      setNotice(t.loadArchived);
      await Promise.all([
        client.invalidateQueries({ queryKey: key }),
        client.invalidateQueries({ queryKey: ['private', userId, 'operations', organization.id] }),
      ]);
    },
    onError: error => { if (unauthorized(error)) expire(); },
  });
  const filterForm = useRef<HTMLFormElement>(null);
  const [filterError, setFilterError] = useState('');
  function openEditor(item: Freight | 'new' | null) {
    save.reset();
    setNotice('');
    setEditor(item);
  }
  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const read = (field: string) => String(data.get(field) ?? '').trim();
    const parse = freightQuerySchema.safeParse({
      search: read('search') || undefined, originCountry: read('country').toUpperCase() || undefined,
      destinationCountry: read('destinationCountry').toUpperCase() || undefined,
      status: filters.status, sort: filters.sort,
    });
    if (!parse.success) { setFilterError(t.bad); return; }
    setFilterError('');
    setFilters(parse.data);
  }
  const editorTitle = editor === 'new' ? t.newLoad : t.editLoad;
  const busy = save.isPending || archive.isPending;

  return <section aria-label={t.myFreight}>
    <FilterBar className="private-filter-bar">
      <form ref={filterForm} className="private-actions private-filters" onSubmit={search}>
        <label>{t.loadSearch}<input name="search" type="search" maxLength={80} /></label>
        <RegionalField name="country" label={t.origin} initial="" optional />
        <RegionalField name="country" fieldName="destinationCountry" label={t.destination} initial="" optional />
        <Button type="submit" className="secondary">{t.search}</Button>
      </form>
      <div className="private-actions">
        <label>{t.status}<select value={filters.status} onChange={event => setFilters(value => ({
          ...value, page: 1, status: event.target.value === 'ARCHIVED' ? 'ARCHIVED' : 'ACTIVE',
        }))}><option value="ACTIVE">{t.active}</option><option value="ARCHIVED">{t.archived}</option></select></label>
        <label>{t.order}<select value={filters.sort} onChange={event => {
          const sort = freightQuerySchema.shape.sort.parse(event.target.value);
          setFilters(value => ({ ...value, page: 1, sort }));
        }}>
          <option value="newest">{t.newest}</option><option value="oldest">{t.oldest}</option><option value="pickup">{t.pickupOrder}</option>
        </select></label>
        {canEdit && <Button disabled={busy} onClick={() => openEditor('new')}><Plus size={17} />{t.newLoad}</Button>}
      </div>
    </FilterBar>
    {filterError && <p role="alert">{filterError}</p>}
    {notice && <Toast>{notice}</Toast>}
    <Dialog open={Boolean(editor && canEdit)} onOpenChange={open => { if (!open && !busy) openEditor(null); }}
      title={editorTitle} drawer className="private-workspace private-dialog" closeLabel={t.close}>
      {editor && <FreightEditor key={editor === 'new' ? editor : editor.id} listing={editor === 'new' ? undefined : editor}
        save={save.mutate} error={save.error} pending={save.isPending} cancel={() => openEditor(null)} />}
    </Dialog>
    <Dialog open={Boolean(archiveItem && canArchive)} onOpenChange={open => { if (!open && !busy) setArchiveItem(null); }}
      title={t.archive} className="private-workspace private-dialog confirm-dialog" closeLabel={t.close}>
      {archiveItem && <section className="private-panel">
        <h2>{t.archiveConfirm}</h2>
        <p>{archiveItem.originCity} → {archiveItem.destinationCity} · {archiveItem.cargo}</p>
        {archive.error && <p role="alert">{localizedError(archive.error, t)}</p>}
        <div className="private-actions">
          <Button className="secondary" disabled={busy} onClick={() => setArchiveItem(null)}>{t.cancel}</Button>
          <Button disabled={busy} onClick={() => archive.mutate(archiveItem)}>{t.archive}</Button>
        </div>
      </section>}
    </Dialog>
    {listings.isPending && <LoadingSkeleton />}
    {listings.error && <ErrorState error={listings.error} retry={unauthorized(listings.error) ? expire : () => void listings.refetch()} />}
    {listings.data && <>
      {listings.data.items.length ? <PrivateFreightTable items={listings.data.items} busy={busy} finance={organization.role !== 'VIEWER'} publish={publish}
        edit={canEdit ? openEditor : undefined} archive={canArchive ? item => { archive.reset(); setArchiveItem(item); } : undefined} /> :
        <EmptyState text={t.noLoads} />}
      {listings.data.total > listings.data.limit && <Pagination page={filters.page} limit={listings.data.limit} total={listings.data.total}
        change={page => setFilters(value => ({ ...value, page }))} />}
    </>}
  </section>;
}
