'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Building2, CalendarDays, LayoutDashboard, Wallet, LogOut, Menu, Moon, Package, ShieldCheck, Sun, Truck, ContactRound, Route, Users, X, Store, ClipboardList, Handshake, MessagesSquare, Bell, Send } from 'lucide-react';
import type { Identity, Organization } from '@freightos/contracts';
import { AppShell, Breadcrumbs, HeaderBar, PageHeader, Sidebar } from '@/components/shell/app-shell';
import { Button } from '@/components/ui/button';
import { AccountLanguage, LanguageSelect, roleKey, useAccountLocale } from '@/features/accounts/i18n';

import { useFinanceCopy } from './finance-copy';
import { useOperationsCopy } from './operations-copy';

import { useMarketCopy, type MarketView } from './marketplace-copy';

export type WorkspaceView = MarketView | 'overview' | 'freight' | 'fleet' | 'drivers' | 'trips' | 'planning' | 'finance' | 'company' | 'team' | 'security';

export function CompanySwitcher({ companies, active, select }: {
  companies: Organization[]; active: Organization; select: (id: string) => void;
}) {
  const { t } = useAccountLocale();
  return <label className="company-switcher">{t.choose}
    <select value={active.id} onChange={event => select(event.target.value)}>
      {companies.map(company => <option key={company.id} value={company.id}>{company.name}</option>)}
    </select>
  </label>;
}

export function PrivateShell({ user, signOut, signingOut, active, markets, switcher, view, changeView, children, error }: {
  user: Identity; signOut: () => void; signingOut: boolean; active?: Organization; switcher?: ReactNode;
  markets: MarketView[]; view: WorkspaceView; changeView: (view: WorkspaceView) => void; children: ReactNode; error?: string;
}) {
  const { t, locale, label } = useOperationsCopy();
  const finance = useFinanceCopy();
  const market = useMarketCopy();
  const marketIcons = { market: Store, marketListings: ClipboardList, marketBids: Send, marketJobs: Handshake, marketMessages: MessagesSquare, marketNotices: Bell };
  const [theme, setTheme] = useState('dark');
  const [mobile, setMobile] = useState(false);
  const mobileToggle = useRef<HTMLButtonElement>(null);
  const mobileClose = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      try { if (localStorage.getItem('freightos-theme') === 'light') setTheme('light'); } catch {}
    }, 0);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (!mobile) return;
    const frame = requestAnimationFrame(() => mobileClose.current?.focus({ preventScroll: true }));
    function onEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      setMobile(false);
      mobileToggle.current?.focus();
    }
    window.addEventListener('keydown', onEscape);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onEscape);
    };
  }, [mobile]);

  const pages = [
    { id: 'overview', label: t.overview, icon: LayoutDashboard, available: Boolean(active) },
    { id: 'freight', label: t.myFreight, icon: Package, available: Boolean(active) },
    { id: 'fleet', label: label('fleet'), icon: Truck, available: Boolean(active) },
    { id: 'drivers', label: label('drivers'), icon: ContactRound, available: Boolean(active) },
    { id: 'trips', label: label('trips'), icon: Route, available: Boolean(active) },
    { id: 'planning', label: label('planning'), icon: CalendarDays, available: Boolean(active) },
    { id: 'finance', label: finance.label('finance'), icon: Wallet, available: !!active && active.role !== 'VIEWER' },
    ...markets.map(id => ({ id, label: market.titles[id], icon: marketIcons[id], available: true })),
    { id: 'company', label: t.companySettings, icon: Building2, available: active?.role === 'OWNER' },
    { id: 'team', label: t.team, icon: Users, available: active?.role === 'OWNER' || active?.role === 'ADMIN' },
    { id: 'security', label: t.security, icon: ShieldCheck, available: true },
  ] as const;
  const title = pages.find(page => page.id === view)?.label ?? t.workspace;
  const description = view === 'overview' && active ? active.name + ' · ' + t[roleKey[active.role]] : undefined;

  function changeTheme() {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    try { localStorage.setItem('freightos-theme', next); } catch {}
  }

  function closeMobile() {
    setMobile(false);
    mobileToggle.current?.focus();
  }

  return <AppShell theme={theme} className="private-workspace private-app"
    sidebar={<>
      <AccountLanguage />
      {mobile && <button type="button" className="mobile-scrim" tabIndex={-1} aria-hidden="true" onClick={closeMobile} />}
      <Sidebar label={t.navigation} mobile={mobile}
        brandAction={mobile && <button ref={mobileClose} type="button" className="private-nav-close" aria-label={t.close} onClick={closeMobile}><X size={18} /></button>}
        context={active && <div className="workspace-switch">
          <span className="avatar" aria-hidden="true">{active.name.slice(0, 1).toLocaleUpperCase(locale)}</span>
          <div><b>{active.name}</b><small>{t[roleKey[active.role]]}</small></div>
        </div>}
        footer={<>
          <Link className="private-demo-link" href="/app/overview">{t.demo}</Link>
          <button type="button" onClick={changeTheme} aria-label={theme === 'dark' ? t.light : t.dark}>
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            <span>{theme === 'dark' ? t.light : t.dark}</span>
          </button>
        </>}>
        {pages.filter(page => page.available).map(({ id, label, icon: Icon }) =>
          <button key={id} type="button" className={view === id ? 'active' : undefined} aria-current={view === id ? 'page' : undefined} title={label}
            onClick={() => { changeView(id); if (mobile) closeMobile(); }}><Icon size={17} aria-hidden="true" /><span>{label}</span></button>)}
        {switcher && <div className="company-switcher-mobile">{switcher}</div>}
      </Sidebar>
    </>}
    header={<HeaderBar
      leading={<button ref={mobileToggle} type="button" className="mobile-menu" aria-label={t.navigation} aria-expanded={mobile} onClick={() => setMobile(!mobile)}><Menu size={20} /></button>}
      actions={<>
        <div className="company-switcher-desktop">{switcher}</div>
        <LanguageSelect />
        <UserMenu email={user.email} signOut={signOut} signingOut={signingOut} />
      </>}>
      <Breadcrumbs workspace={t.workspace} page={title} />
    </HeaderBar>}>
    <main className="app-content">
      {view !== 'fleet' && view !== 'drivers' && view !== 'trips' && view !== 'planning' && view !== 'finance' && <PageHeader title={title} description={description} />}
      {error && <p role="alert">{error}</p>}
      {children}
    </main>
  </AppShell>;
}

function UserMenu({ email, signOut, signingOut }: { email: string; signOut: () => void; signingOut: boolean }) {
  const { t } = useAccountLocale();
  return <details className="private-user-menu" onKeyDown={event => {
    const menu = event.currentTarget;
    if (event.key !== 'Escape' || !menu.open) return;
    event.preventDefault();
    menu.open = false;
    menu.querySelector('summary')?.focus();
  }}>
    <summary className="user-avatar" aria-label={t.profile}>{email.slice(0, 2).toUpperCase()}</summary>
    <div><p>{email}</p><Button className="secondary" onClick={signOut} disabled={signingOut}><LogOut size={16} />{t.logout}</Button></div>
  </details>;
}
