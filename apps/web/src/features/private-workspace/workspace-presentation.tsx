'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Building2, CalendarDays, Compass, FileText, LayoutDashboard, Wallet, LogOut, FlaskConical, Menu, Moon, Package, ShieldCheck, Sun, Truck, ContactRound, Route, Users, X, Store, ClipboardList, Handshake, MessagesSquare, Bell, Send, PanelLeft, Search, Scale } from 'lucide-react';
import type { Identity, Organization } from '@freightos/contracts';
import { AppShell, HeaderBar, Sidebar } from '@/components/shell/app-shell';
import { Button } from '@/components/ui/button';
import { CommandPalette } from '@/components/shell/command-palette';
import { AccountLanguage, LanguageSelect, roleKey, useAccountLocale } from '@/features/accounts/i18n';

import { useFinanceCopy } from './finance-copy';
import { useOperationsCopy } from './operations-copy';

import { useMarketCopy, type MarketView } from './marketplace-copy';

export type WorkspaceView = MarketView | 'overview' | 'pilot' | 'freight' | 'fleet' | 'drivers' | 'trips' | 'planning' | 'routes' | 'documents' | 'finance' | 'cpie' | 'company' | 'team' | 'security' | 'trust';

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

export function PrivateShell({ user, signOut, signingOut, active, markets, switcher, view, changeView, children, error, demo }: {
  user?: Identity; signOut?: () => void; signingOut?: boolean; active?: Organization; switcher?: ReactNode;
  markets: MarketView[]; view: WorkspaceView; changeView: (view: WorkspaceView) => void; children: ReactNode; error?: string;
  demo?: { label: string; description: string; href: (view: WorkspaceView) => string; actions: ReactNode; ready: boolean; operations: boolean };
}) {
  const { t, locale, label } = useOperationsCopy();
  const finance = useFinanceCopy();
  const market = useMarketCopy();
  const marketIcons = { market: Store, marketListings: ClipboardList, marketBids: Send, marketJobs: Handshake, marketMessages: MessagesSquare, marketNotices: Bell };
  const [theme, setTheme] = useState('dark');
  const [mobile, setMobile] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [search, setSearch] = useState(false);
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
    const breakpoint = window.matchMedia('(max-width: 680px)');
    const closeOnResize = () => { if (!breakpoint.matches) setMobile(false); };
    const frame = requestAnimationFrame(() => mobileClose.current?.focus({ preventScroll: true }));
    function onEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      setMobile(false);
      requestAnimationFrame(() => mobileToggle.current?.focus());
    }
    breakpoint.addEventListener('change', closeOnResize);
    window.addEventListener('keydown', onEscape);
    return () => {
      cancelAnimationFrame(frame);
      breakpoint.removeEventListener('change', closeOnResize);
      window.removeEventListener('keydown', onEscape);
    };
  }, [mobile]);
  useEffect(() => {
    function openSearch(event: KeyboardEvent) {
      if (mobile || event.defaultPrevented || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k') return;
      event.preventDefault();
      setSearch(value => !value);
    }
    window.addEventListener('keydown', openSearch);
    return () => window.removeEventListener('keydown', openSearch);
  }, [mobile]);

  const driver=active?.role==='DRIVER';
  const operations = !driver && Boolean(active) && (!demo || demo.operations);
  const pages = [
    { id: 'overview', label: driver ? market.tr('Duraklarım','My stops','Meine Stopps') : t.overview, icon: LayoutDashboard, available: Boolean(active) },
    { id: 'pilot', label: market.tr('Sefer Karar Merkezi', 'Trip Decision Center', 'Transport-Entscheidungszentrum'), icon: Scale, available: operations },
    { id: 'freight', label: t.myFreight, icon: Package, available: !driver && Boolean(active) },
    { id: 'fleet', label: label('fleet'), icon: Truck, available: operations },
    { id: 'drivers', label: label('drivers'), icon: ContactRound, available: operations },
    { id: 'trips', label: label('trips'), icon: Route, available: operations },
    { id: 'planning', label: label('planning'), icon: CalendarDays, available: operations },
    { id: 'routes', label: market.tr('Rota ve Toll', 'Routes & Tolls', 'Routen & Maut'), icon: Compass, available: operations },
    { id: 'documents', label: market.tr('Belgeler & CMR', 'Documents & CMR', 'Dokumente & CMR'), icon: FileText, available: !driver && Boolean(active) },
    { id: 'finance', label: finance.label('finance'), icon: Wallet, available: operations && active?.role !== 'VIEWER' },
    { id: 'cpie', label: 'CPIE', icon: Wallet, available: operations && Boolean(demo) },
    ...markets.map(id => ({ id, label: market.titles[id], icon: marketIcons[id], available: true })),
    { id: 'company', label: t.companySettings, icon: Building2, available: !demo && active?.role === 'OWNER' },
    { id: 'team', label: t.team, icon: Users, available: !demo && (active?.role === 'OWNER' || active?.role === 'ADMIN') },
    { id: 'trust', label: market.tr('Güven Merkezi','Trust Center','Vertrauenszentrum'), icon: FileText, available: !demo && Boolean(active) },
    { id: 'security', label: t.security, icon: ShieldCheck, available: !demo },
  ] as const;
  const groups: { label: string; ids: WorkspaceView[] }[] = [
    { label: market.tr('Genel', 'General', 'Allgemein'), ids: ['overview', 'pilot'] },
    { label: market.tr('Ticaret', 'Trade', 'Handel'), ids: ['market', 'marketListings', 'marketBids', 'marketJobs'] },
    { label: market.tr('Operasyon', 'Operations', 'Disposition'), ids: ['freight', 'fleet', 'drivers', 'trips', 'planning', 'routes', 'documents'] },
    { label: finance.label('finance'), ids: ['finance', 'cpie'] },
    { label: market.tr('İletişim', 'Communication', 'Kommunikation'), ids: ['marketMessages', 'marketNotices'] },
    { label: market.tr('Yönetim', 'Administration', 'Verwaltung'), ids: ['company', 'team', 'security', 'trust'] },
  ];
  const title = pages.find(page => page.id === view)?.label ?? t.workspace;
  const pageHasHeading = ['fleet', 'drivers', 'trips', 'planning', 'routes', 'documents', 'finance'].includes(view);
  const desktopCollapse = market.tr('Menüyü daralt veya genişlet', 'Collapse or expand navigation', 'Navigation ein- oder ausklappen');
  const searchTitle = market.tr('Sayfa ara', 'Search pages', 'Seiten suchen');

  function changeTheme() {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    try { localStorage.setItem('freightos-theme', next); } catch {}
  }

  function closeMobile() {
    setMobile(false);
    requestAnimationFrame(() => mobileToggle.current?.focus());
  }

  return <AppShell theme={theme} ready={demo?.ready} navigationOpen={mobile} className={`private-workspace private-app desk-${view}`}
    sidebar={<>
      <AccountLanguage />
      {mobile && <button type="button" className="mobile-scrim" tabIndex={-1} aria-hidden="true" onClick={closeMobile} />}
      <Sidebar label={t.navigation} mobile={mobile} collapsed={collapsed && !mobile}
        brandAction={mobile && <button ref={mobileClose} type="button" className="private-nav-close" aria-label={t.close} onClick={closeMobile}><X size={18} /></button>}
        context={active && <div className="workspace-switch">
          <span className="avatar" aria-hidden="true">{active.name.slice(0, 1).toLocaleUpperCase(locale)}</span>
          <div><b>{active.name}</b><small>{demo?.label ?? (active.role === 'ACCOUNTANT' ? 'Muhasebeci' : t[roleKey[active.role]])}</small></div>
        </div>}
        footer={<>
          <Link className="private-demo-link" href={demo ? '/login' : '/app/overview'}>{demo ? t.login : t.demo}</Link>
        </>}>
        {groups.map(group => {
          const children = pages.filter(page => page.available && group.ids.includes(page.id));
          if (!children.length) return null;
          return <div className="workspace-nav-group" key={group.label}>
            <p className="workspace-nav-caption">{group.label}</p>
            {children.map(({ id, label, icon: Icon }) => {
              const state = { className: view === id ? 'active' : undefined, 'aria-current': view === id ? 'page' as const : undefined, 'aria-label': label, title: label };
              const content = <><Icon size={17} aria-hidden="true" /><span>{label}</span></>;
              return demo
                ? <Link key={id} href={demo.href(id)} {...state} onClick={() => { if (mobile) closeMobile(); }}>{content}</Link>
                : <button key={id} type="button" {...state} onClick={() => { changeView(id); if (mobile) closeMobile(); }}>{content}</button>;
            })}
          </div>;
        })}
        {switcher && <div className="company-switcher-mobile">{switcher}</div>}
      </Sidebar>
    </>}
    header={<HeaderBar
      leading={<><button type="button" className="workspace-collapse" onClick={() => setCollapsed(value => !value)} aria-pressed={collapsed} aria-label={desktopCollapse}>
        <PanelLeft size={18} />
      </button><button ref={mobileToggle} type="button" className="mobile-menu" aria-label={t.navigation} aria-expanded={mobile} onClick={() => setMobile(!mobile)}><Menu size={20} /></button></>}
      actions={<>
        {active && <span className="workspace-context-meta" title={active.name}>
          <Building2 aria-hidden="true" size={14} />
          <span>{active.name}</span>
        </span>}
        <div className="company-switcher-desktop">{switcher}</div>
        <button type="button" className="workspace-search" aria-label={searchTitle} aria-keyshortcuts="Control+K Meta+K" onClick={() => setSearch(true)}>
          <Search size={16} aria-hidden="true" />
          <kbd aria-hidden="true">⌘K</kbd>
        </button>
        <LanguageSelect />
        <button type="button" className="desk-theme" onClick={changeTheme} aria-label={theme === 'dark' ? t.light : t.dark}>
          {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
        </button>
        {user && signOut && <UserMenu email={user.email} signOut={signOut} signingOut={Boolean(signingOut)} />}
      </>}>
      <div className="desk-title">
        {pageHasHeading ? <b>{view === 'finance' ? t.workspace : groups.find(group => group.ids.includes(view))?.label ?? t.workspace}</b> : <h1>{title}</h1>}
      </div>
    </HeaderBar>}>
    <main className="app-content">
      {demo && <aside className="workspace-demo-banner" aria-label={demo.label}>
        <details><summary><strong><FlaskConical size={14} />{demo.label}</strong></summary><p>{demo.description}</p></details>
        {demo.actions}
      </aside>}
      {error && <p role="alert">{error}</p>}
      {children}
    </main>
    {search && <CommandPalette title={searchTitle} closeLabel={t.close} onClose={() => setSearch(false)}
      pages={pages.filter(page => page.available).map(page => ({ id: page.id, label: page.label, open: () => changeView(page.id) }))} />}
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
