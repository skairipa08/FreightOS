'use client';

import Link from 'next/link';
import { useI18n } from '@/components/i18n-provider';
import { LanguageSwitcher } from '@/components/language-switcher';
import { PrivateWorkspace } from './private-workspace';

export function PrivateWorkspaceShell() {
  const { locale, t } = useI18n();
  return (
    <div className="private-workspace" lang={locale}>
      <header className="private-header">
        <Link href="/" className="private-wordmark">FreightOS</Link>
        <div className="private-header-actions">
          <LanguageSwitcher />
          <Link href="/app/overview">{t.private.openDemo}</Link>
        </div>
      </header>
      <main className="private-main">
        <div className="private-heading">
          <h1>{t.private.headingTitle}</h1>
          <p>{t.private.headingSubtitle}</p>
        </div>
        <PrivateWorkspace />
      </main>
    </div>
  );
}
