'use client';

import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import type { Freight, FreightInput, Organization, Status } from '@freightos/contracts';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/components/i18n-provider';
import { ApiError, privateApi } from './api-client';
import { FreightEditor } from './freight-editor';

const unauthorized = (error: Error | null) => error instanceof ApiError && error.status === 401;

export function PrivateWorkspace() {
  const [queryClient] = useState(() => new QueryClient({
    defaultOptions: { queries: { retry: false } },
  }));
  return <QueryClientProvider client={queryClient}><SessionWorkspace /></QueryClientProvider>;
}

function SessionWorkspace() {
  const { t } = useI18n();
  const client = useQueryClient();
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
      setLoginError(error instanceof Error ? error.message : t.private.loginError);
    } finally {
      const password = element.elements.namedItem('password');
      if (password instanceof HTMLInputElement) password.value = '';
      setSigningIn(false);
    }
  }

  if (identity.isPending) return <p role="status">{t.private.checkingSession}</p>;
  if (unauthorized(identity.error)) {
    return (
      <form className="private-panel private-login" onSubmit={login}>
        <h2>{t.private.loginTitle}</h2>
        {identity.data && <p role="alert">{t.private.sessionExpired}</p>}
        <label>{t.private.email}<input type="email" name="email" autoComplete="username" required maxLength={254} /></label>
        <label>{t.private.password}<input type="password" name="password" autoComplete="current-password" required maxLength={256} /></label>
        {loginError && <p role="alert">{loginError}</p>}
        <Button type="submit" disabled={signingIn}>{signingIn ? t.private.signingIn : t.private.signIn}</Button>
      </form>
    );
  }
  if (identity.error || !identity.data) {
    return <Failure error={identity.error} retry={() => void identity.refetch()} />;
  }

  return (
    <>
      <div className="private-account">
        <span>{identity.data.email}</span>
        <Button className="secondary" onClick={() => signOut.mutate()} disabled={signOut.isPending}>{t.private.signOut}</Button>
      </div>
      {signOut.error && <p role="alert">{signOut.error.message}</p>}
      <Organizations key={identity.data.id} userId={identity.data.id} expire={() => void identity.refetch()} />
    </>
  );
}

function Failure({ error, retry }: { error: Error | null; retry: () => void }) {
  const { t } = useI18n();
  return (
    <div className="private-panel">
      <p role="alert">{error?.message ?? t.common.genericError}</p>
      <Button className="secondary" onClick={retry}>{t.common.retry}</Button>
    </div>
  );
}

function Organizations({ userId, expire }: { userId: string; expire: () => void }) {
  const { t } = useI18n();
  const [selected, setSelected] = useState('');
  const [page, setPage] = useState(1);
  const organizations = useQuery({
    queryKey: ['private', userId, 'organizations', page],
    queryFn: ({ signal }) => privateApi.organizations(page, signal),
  });
  if (organizations.isPending) return <p role="status">{t.private.loadingOrgs}</p>;
  if (organizations.error) return <Failure error={organizations.error} retry={unauthorized(organizations.error) ? expire : () => void organizations.refetch()} />;
  const { items, total, limit } = organizations.data;
  const active = items.find((item) => item.id === selected) ?? items[0];
  if (!active) return <p role="status">{t.private.noOrgs}</p>;
  return (
    <>
      <div className="private-bar">
        <label>{t.private.organization}
          <select value={active.id} onChange={(event) => setSelected(event.target.value)}>
            {items.map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}
          </select>
        </label>
        <p>{t.private.roles[active.role]}</p>
        {total > limit && <Pagination page={page} limit={limit} total={total} change={setPage} />}
      </div>
      <Listings key={active.id} organization={active} userId={userId} expire={expire} />
    </>
  );
}

function Pagination({ page, limit, total, change }: { page: number; limit: number; total: number; change: (page: number) => void }) {
  const { t, interpolate } = useI18n();
  return (
    <div className="private-actions">
      <Button className="secondary" disabled={page === 1} onClick={() => change(page - 1)}>{t.private.previous}</Button>
      <span>{interpolate(t.private.pageSummary, { page, total })}</span>
      <Button className="secondary" disabled={page * limit >= total} onClick={() => change(page + 1)}>{t.private.next}</Button>
    </div>
  );
}

function Listings({ organization, userId, expire }: { organization: Organization; userId: string; expire: () => void }) {
  const { t, formatNumber, formatRateAmount, formatDate } = useI18n();
  const client = useQueryClient();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<Status>('ACTIVE');
  const [editor, setEditor] = useState<Freight | 'new' | null>(null);
  const [notice, setNotice] = useState('');
  const key = ['private', userId, 'freight', organization.id];
  const canEdit = organization.role !== 'VIEWER';
  const canArchive = organization.role === 'OWNER' || organization.role === 'ADMIN';
  const listings = useQuery({
    queryKey: [...key, page, search, status],
    queryFn: ({ signal }) => privateApi.freight(organization.id, page, search, status, signal),
  });
  const save = useMutation({
    mutationFn: (input: FreightInput) => editor && editor !== 'new'
      ? privateApi.update(organization.id, editor.id, { ...input, distanceKm: input.distanceKm ?? null, version: editor.version })
      : privateApi.create(organization.id, input),
    onSuccess: async () => {
      if (editor === 'new') { setPage(1); setStatus('ACTIVE'); setSearch(''); }
      setEditor(null);
      setNotice(t.private.savedNotice);
      await client.invalidateQueries({ queryKey: key });
    },
    onError: (error) => { if (unauthorized(error)) expire(); },
  });
  const archive = useMutation({
    mutationFn: (item: Freight) => privateApi.update(organization.id, item.id, { version: item.version, status: 'ARCHIVED' }),
    onSuccess: async () => {
      setPage(1);
      setEditor(null);
      setNotice(t.private.archivedNotice);
      await client.invalidateQueries({ queryKey: key });
    },
    onError: (error) => { if (unauthorized(error)) expire(); },
  });

  function openEditor(item: Freight | 'new' | null) {
    save.reset();
    archive.reset();
    setNotice('');
    setEditor(item);
  }

  return (
    <section aria-label={t.private.sectionAria}>
      <div className="private-bar">
        <form className="private-actions" onSubmit={(event) => {
          event.preventDefault();
          setPage(1);
          setSearch(String(new FormData(event.currentTarget).get('search')).trim());
        }}>
          <label>{t.private.searchLabel}<input key={search} name="search" maxLength={80} type="search" defaultValue={search} /></label>
          <Button type="submit" className="secondary">{t.private.searchButton}</Button>
        </form>
        <label>{t.private.statusLabel}
          <select value={status} onChange={(event) => { setPage(1); setStatus(event.target.value === 'ARCHIVED' ? 'ARCHIVED' : 'ACTIVE'); }}>
            <option value="ACTIVE">{t.private.statusActive}</option>
            <option value="ARCHIVED">{t.private.statusArchived}</option>
          </select>
        </label>
        {canEdit && <Button disabled={save.isPending || archive.isPending} onClick={() => openEditor('new')}>{t.private.newListing}</Button>}
      </div>
      {notice && <p role="status">{notice}</p>}
      {archive.error && <p role="alert">{archive.error.message}</p>}
      {editor && canEdit && <FreightEditor key={editor === 'new' ? editor : editor.id} listing={editor === 'new' ? undefined : editor}
        save={save.mutate} error={save.error} pending={save.isPending} cancel={() => openEditor(null)} />}
      {listings.isPending && <p role="status">{t.private.loadingListings}</p>}
      {listings.error && <Failure error={listings.error} retry={unauthorized(listings.error) ? expire : () => void listings.refetch()} />}
      {!listings.error && listings.data && (
        <>
          {listings.data.items.length === 0 && <p role="status">{t.private.emptyListings}</p>}
          <ul className="private-freight">
            {listings.data.items.map((item) => (
              <li key={item.id}>
                <div>
                  <h2>{item.originCity} ({item.originCountry}) → {item.destinationCity} ({item.destinationCountry})</h2>
                  <p>{item.cargo} · {formatNumber(item.weightKg)} kg</p>
                </div>
                <div>
                  <strong>{formatRateAmount(item.rateAmount, item.currency)}</strong>
                  <p>{t.private.pickupLabel} <time dateTime={item.pickupDate}>{formatDate(item.pickupDate)}</time></p>
                </div>
                {item.status === 'ACTIVE' && canEdit && (
                  <div className="private-actions">
                    <Button className="secondary" disabled={save.isPending || archive.isPending} onClick={() => openEditor(item)}>{t.private.editButton}</Button>
                    {canArchive && <Button className="secondary" disabled={save.isPending || archive.isPending}
                      onClick={() => {
                        if (window.confirm(t.private.archiveConfirm)) archive.mutate(item);
                      }}>{t.private.archiveButton}</Button>}
                  </div>
                )}
              </li>
            ))}
          </ul>
          {listings.data.total > listings.data.limit && <Pagination page={page} limit={listings.data.limit} total={listings.data.total} change={setPage} />}
        </>
      )}
    </section>
  );
}
