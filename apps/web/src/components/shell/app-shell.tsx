import type { ReactNode } from 'react';
import Link from 'next/link';
import { BRAND_CONFIG } from '@freightos/contracts';

export function AppShell({ theme, sidebar, header, children, className = '', ready, navigationOpen }: {
  theme: string; sidebar: ReactNode; header: ReactNode; children: ReactNode; className?: string; ready?: boolean; navigationOpen?: boolean;
}) {
  return <div className={`workspace ${theme} s2-workspace ${className}`} data-theme={theme} data-ready={ready}>
    {sidebar}
    <div className="main-area" inert={navigationOpen}>{header}{children}</div>
  </div>;
}

export function Sidebar({ label, brandAction, context, children, footer, collapsed = false, mobile = false }: {
  label: string; brandAction?: ReactNode; context?: ReactNode; children: ReactNode; footer?: ReactNode;
  collapsed?: boolean; mobile?: boolean;
}) {
  return <aside className={`sidebar ${collapsed ? 'collapsed' : ''} ${mobile ? 'mobile-open' : ''}`} aria-label={label}>
    <div className="side-head"><WorkspaceBrand compact={collapsed} />{brandAction}</div>
    {context}
    <nav className="side-nav" aria-label={label}>{children}</nav>
    <div className="side-bottom">{footer}</div>
  </aside>;
}

export function HeaderBar({ leading, children, actions }: { leading?: ReactNode; children: ReactNode; actions: ReactNode }) {
  return <header className="app-header">{leading}{children}<div className="app-tools">{actions}</div></header>;
}

export function WorkspaceBrand({ compact = false }: { compact?: boolean }) {
  return <Link className="side-brand" href="/" aria-label={BRAND_CONFIG.name}>
    <span aria-hidden="true">{BRAND_CONFIG.monogram}<span>{BRAND_CONFIG.monogramAccent}</span></span>{!compact && <b>{BRAND_CONFIG.wordmark}</b>}
  </Link>;
}

export function PageHeader({ title, description, actions, context }: {
  title: string; description?: string; actions?: ReactNode; context?: string;
}) {
  return <div className="content-heading">
    <div>{context && <div className="section-index">{context}</div>}<h1>{title}</h1>{description && <p>{description}</p>}</div>
    {actions}
  </div>;
}

export function Breadcrumbs({ workspace, page }: { workspace: string; page: string }) {
  return <div className="breadcrumbs"><span className="breadcrumb-root">{workspace}</span><span aria-hidden="true">/</span><b>{page}</b></div>;
}
