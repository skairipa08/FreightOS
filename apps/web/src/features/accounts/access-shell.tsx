'use client';

import Link from 'next/link';
import { type ReactNode } from 'react';
import { WorkspaceBrand } from '@/components/shell/app-shell';
import { AccountLanguage, LanguageSelect, useAccountLocale } from './i18n';

export function AccessShell({ title, children, wide = false }: { title: string; children: ReactNode; wide?: boolean }) {
  const { locale, t } = useAccountLocale();
  return <div className={`private-workspace freight-access${wide ? ' freight-access-wide' : ''}`} lang={locale}>
    <AccountLanguage />
    <div className="access-image">
      <div className="access-image-body"><p>{t.accessPitch}</p></div>
    </div>
    <div className="access-body">
      <header className="access-header">
        <WorkspaceBrand />
        <div className="private-actions"><LanguageSelect /><Link href="/app/overview">{t.demo}</Link></div>
      </header>
      <main className="account-main">
        <div className="private-heading"><h1>{title}</h1></div>
        {children}
      </main>
    </div>
  </div>;
}
