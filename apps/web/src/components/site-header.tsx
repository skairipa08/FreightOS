'use client';

import Link from 'next/link';
import { Menu, ArrowUpRight } from 'lucide-react';
import { useI18n } from './i18n-provider';
import { LanguageSwitcher } from './language-switcher';

export function SiteHeader() {
  const { t } = useI18n();
  const links = [
    [t.site.nav.platform, '/platform'],
    [t.site.nav.solutions, '/solutions'],
    [t.site.nav.marketplace, '/marketplace'],
    [t.site.nav.about, '/about'],
  ] as const;

  return (
    <header className="s2-site-header">
      <Link className="s2-brand" href="/" aria-label={t.common.homeAria}>
        <span className="s2-brand-mark">F<span>.</span></span>
        <span>{t.common.brandName}<small>{t.common.brandSubtitle}</small></span>
      </Link>
      <nav className="s2-site-links" aria-label={t.site.navAria}>
        {links.map(([label, href]) => (
          <Link key={href} href={href}>{label}</Link>
        ))}
      </nav>
      <div className="s2-site-actions">
        <LanguageSwitcher className="s2-lang-select" />
        <Link href="/login">{t.site.signIn}</Link>
        <Link className="s2-header-cta" href="/app/overview">
          {t.site.exploreDemo} <ArrowUpRight size={15} />
        </Link>
      </div>
      <details className="s2-mobile-menu">
        <summary aria-label={t.site.openMobileMenuAria}>
          <Menu size={22} />
        </summary>
        <nav className="s2-mobile-nav" aria-label={t.site.mobileNavAria}>
          <div className="s2-mobile-lang">
            <LanguageSwitcher className="s2-lang-select" />
          </div>
          {links.map(([label, href]) => (
            <Link key={href} href={href}>{label}</Link>
          ))}
          <Link href="/login">{t.site.signIn}</Link>
          <Link href="/app/overview">{t.site.exploreDemo}</Link>
          <Link href="/contact">{t.site.earlyAccessInfo}</Link>
        </nav>
      </details>
    </header>
  );
}
