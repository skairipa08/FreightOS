'use client';

import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import type { Freight, FreightInput, Organization, Status } from '@freightos/contracts';
import { Button } from '@/components/ui/button';
import { ApiError, privateApi } from './api-client';
import { FreightEditor } from './freight-editor';
import Link from 'next/link';
import { AccountLanguage, LanguageSelect, roleKey, useAccountLocale } from '@/features/accounts/i18n';
import { OrganizationSettings, SecuritySettings, TeamManagement } from '@/features/accounts/management';

const unauthorized = (error: Error | null) => error instanceof ApiError && error.status === 401;

export function PrivateWorkspace() {
  const [queryClient] = useState(() => new QueryClient({
    defaultOptions: { queries: { retry: false } },
  }));
  return <QueryClientProvider client={queryClient}><AccountLanguage /><SessionWorkspace /></QueryClientProvider>;
}

function SessionWorkspace() {
  const client = useQueryClient();
  const { t } = useAccountLocale();
  const [security, setSecurity] = useState(false);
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
      setLoginError(error instanceof Error ? error.message : 'Oturum açılamadı.');
    } finally {
      const password = element.elements.namedItem('password');
      if (password instanceof HTMLInputElement) password.value = '';
      setSigningIn(false);
    }
  }

  if (identity.isPending) return <p role="status">Oturum kontrol ediliyor…</p>;
  if (unauthorized(identity.error)) {
    return (
      <form className="private-panel private-login" onSubmit={login}>
        <h2>Geliştirme hesabıyla giriş</h2>
        {identity.data && <p role="alert">Oturumunuz sona erdi. Tekrar giriş yapın.</p>}
        <label>E-posta<input type="email" name="email" autoComplete="username" required maxLength={254} /></label>
        <label>Parola<input type="password" name="password" autoComplete="current-password" required maxLength={256} /></label>
        {loginError && <p role="alert">{loginError}</p>}
        <Button type="submit" disabled={signingIn}>{signingIn ? 'Giriş yapılıyor…' : 'Giriş yap'}</Button>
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
        <div className="private-actions">
          <LanguageSelect />
          <Button className="secondary" onClick={() => setSecurity(value => !value)} aria-pressed={security}>{t.security}</Button>
          <Button className="secondary" onClick={() => signOut.mutate()} disabled={signOut.isPending}>{t.logout}</Button>
        </div>
      </div>
      {signOut.error && <p role="alert">{signOut.error.message}</p>}
      {security ? <SecuritySettings userId={identity.data.id} /> :
        <Organizations key={identity.data.id} userId={identity.data.id} expire={() => void identity.refetch()} />}
    </>
  );
}

function Failure({ error, retry }: { error: Error | null; retry: () => void }) {
  return <div className="private-panel"><p role="alert">{error?.message ?? 'İşlem tamamlanamadı.'}</p><Button className="secondary" onClick={retry}>Tekrar dene</Button></div>;
}

function Organizations({ userId, expire }: { userId: string; expire: () => void }) {
  const { t } = useAccountLocale();
  const [selected, setSelected] = useState(() => typeof window === 'undefined' ? '' :
    new URLSearchParams(window.location.search).get('organization') ?? '');
  const [page, setPage] = useState(1);
  const organizations = useQuery({
    queryKey: ['private', userId, 'organizations', page],
    queryFn: ({ signal }) => privateApi.organizations(page, signal),
  });
  if (organizations.isPending) return <p role="status">Organizasyonlar yükleniyor…</p>;
  if (organizations.error) return <Failure error={organizations.error} retry={unauthorized(organizations.error) ? expire : () => void organizations.refetch()} />;
  const { items, total, limit } = organizations.data;
  const active = items.find(item => item.id === selected) ?? items[0];
  if (!active) return <div className="private-panel"><p role="status">{t.noOrg}</p>
    <div className="private-actions"><Link href="/onboarding">{t.newOrg}</Link><Link href="/accept-invitation">{t.invite}</Link></div></div>;
  return (
    <>
      <div className="private-bar">
        <label>{t.choose}
          <select value={active.id} onChange={event => setSelected(event.target.value)}>
            {items.map(org => <option key={org.id} value={org.id}>{org.name}</option>)}
          </select>
        </label>
        <p>{t[roleKey[active.role]]}</p>
        <Link href="/onboarding">{t.newOrg}</Link>
        {total > limit && <Pagination page={page} limit={limit} total={total} change={setPage} />}
      </div>
      <OrganizationWorkspace key={active.id} organization={active} userId={userId} expire={expire} />
    </>
  );
}

function OrganizationWorkspace({ organization, userId, expire }: { organization: Organization; userId: string; expire: () => void }) {
  const { t } = useAccountLocale();
  const [view, setView] = useState<'freight' | 'company' | 'team'>('freight');
  const owner = organization.role === 'OWNER';
  const canManageTeam = owner || organization.role === 'ADMIN';
  return <div className="private-work-area">
    <nav className="private-work-nav" aria-label={t.workspace}>
      <Button className="secondary" aria-pressed={view === 'freight'} onClick={() => setView('freight')}>{t.myFreight}</Button>
      {owner && <Button className="secondary" aria-pressed={view === 'company'} onClick={() => setView('company')}>{t.companySettings}</Button>}
      {canManageTeam && <Button className="secondary" aria-pressed={view === 'team'} onClick={() => setView('team')}>{t.team}</Button>}
    </nav>
    <div className="private-work-content">
      {view === 'team' && canManageTeam ? <TeamManagement organization={organization} userId={userId} /> :
        view === 'company' && owner ? <OrganizationSettings organization={organization} userId={userId} /> :
          <Listings organization={organization} userId={userId} expire={expire} />}
    </div>
  </div>;
}

function Pagination({ page, limit, total, change }: { page: number; limit: number; total: number; change: (page: number) => void }) {
  return (
    <div className="private-actions">
      <Button className="secondary" disabled={page === 1} onClick={() => change(page - 1)}>Önceki</Button>
      <span>Sayfa {page} · {total} kayıt</span>
      <Button className="secondary" disabled={page * limit >= total} onClick={() => change(page + 1)}>Sonraki</Button>
    </div>
  );
}

function Listings({ organization, userId, expire }: { organization: Organization; userId: string; expire: () => void }) {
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
      setNotice('Yük kaydı kaydedildi.');
      await client.invalidateQueries({ queryKey: key });
    },
    onError: error => { if (unauthorized(error)) expire(); },
  });
  const archive = useMutation({
    mutationFn: (item: Freight) => privateApi.update(organization.id, item.id, { version: item.version, status: 'ARCHIVED' }),
    onSuccess: async () => {
      setPage(1);
      setEditor(null);
      setNotice('Yük kaydı arşivlendi.');
      await client.invalidateQueries({ queryKey: key });
    },
    onError: error => { if (unauthorized(error)) expire(); },
  });
  function openEditor(item: Freight | 'new' | null) {
    save.reset();
    archive.reset();
    setNotice('');
    setEditor(item);
  }
  return (
    <section aria-label="Organizasyon yük kayıtları">
      <div className="private-bar">
        <form className="private-actions" onSubmit={event => {
          event.preventDefault();
          setPage(1);
          setSearch(String(new FormData(event.currentTarget).get('search')).trim());
        }}>
          <label>Şehir veya yük ara<input key={search} name="search" maxLength={80} type="search" defaultValue={search} /></label>
          <Button type="submit" className="secondary">Ara</Button>
        </form>
        <label>Durum
          <select value={status} onChange={event => { setPage(1); setStatus(event.target.value === 'ARCHIVED' ? 'ARCHIVED' : 'ACTIVE'); }}>
            <option value="ACTIVE">Aktif</option>
            <option value="ARCHIVED">Arşiv</option>
          </select>
        </label>
        {canEdit && <Button disabled={save.isPending || archive.isPending} onClick={() => openEditor('new')}>Yeni yük kaydı</Button>}
      </div>
      {notice && <p role="status">{notice}</p>}
      {archive.error && <p role="alert">{archive.error.message}</p>}
      {editor && canEdit && <FreightEditor key={editor === 'new' ? editor : editor.id} listing={editor === 'new' ? undefined : editor}
        save={save.mutate} error={save.error} pending={save.isPending} cancel={() => openEditor(null)} />}
      {listings.isPending && <p role="status">Yük kayıtları yükleniyor…</p>}
      {listings.error && <Failure error={listings.error} retry={unauthorized(listings.error) ? expire : () => void listings.refetch()} />}
      {!listings.error && listings.data && (
        <>
          {listings.data.items.length === 0 && <p role="status">Bu görünümde yük kaydı yok.</p>}
          <ul className="private-freight">
            {listings.data.items.map(item => (
              <li key={item.id}>
                <div><h2>{item.originCity} ({item.originCountry}) → {item.destinationCity} ({item.destinationCountry})</h2>
                  <p>{item.cargo} · {item.weightKg.toLocaleString('tr-TR')} kg</p></div>
                <div><strong>{item.rateAmount.replace('.', ',')} {item.currency}</strong>
                  <p>Yükleme <time dateTime={item.pickupDate}>{item.pickupDate}</time></p></div>
                {item.status === 'ACTIVE' && canEdit && (
                  <div className="private-actions">
                    <Button className="secondary" disabled={save.isPending || archive.isPending} onClick={() => openEditor(item)}>Düzenle</Button>
                    {canArchive && <Button className="secondary" disabled={save.isPending || archive.isPending}
                      onClick={() => {
                        if (window.confirm('Bu yük kaydı arşivlensin mi?')) archive.mutate(item);
                      }}>Arşivle</Button>}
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
