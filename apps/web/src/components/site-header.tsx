import Link from 'next/link';
import { ArrowUpRight, Menu } from 'lucide-react';
import type { ReactNode } from 'react';
import { BRAND_CONFIG } from '@freightos/contracts';
import { homeCopy, type HomeCopy } from '@/features/marketing/home-copy';

const links = [['platform', '/platform'], ['solutions', '/solutions'], ['marketplace', '/marketplace'], ['pricing','/pricing'], ['about', '/about']] as const;

export function SiteHeader({ copy = homeCopy.en, language }: { copy?: HomeCopy; language?: ReactNode }) {
  return <header className="s2-site-header">
    <Link className="s2-brand" href="/" aria-label={BRAND_CONFIG.name}>
      <span className="s2-brand-mark" aria-hidden="true">{BRAND_CONFIG.monogram}<span>{BRAND_CONFIG.monogramAccent}</span></span>
      <span>{BRAND_CONFIG.wordmark}<small>{BRAND_CONFIG.taglineEn}</small></span>
    </Link>
    <nav className="s2-site-links" aria-label={copy.siteNav}>
      {links.map(([label, href]) => <Link key={href} href={href}>{copy[label]}</Link>)}
    </nav>
    <div className="s2-site-actions">
      <Link href="/login">{copy.login}</Link>
      <Link className="s2-header-cta" href="/app">{copy.demo}<ArrowUpRight size={15} /></Link>
    </div>
    {language}
    <details className="s2-mobile-menu">
      <summary aria-label={copy.menu}><Menu size={22} /></summary>
      <nav className="s2-mobile-nav" aria-label={copy.mobileNav}>
        {links.map(([label, href]) => <Link key={href} href={href}>{copy[label]}</Link>)}
        <Link href="/login">{copy.login}</Link><Link href="/app">{copy.demo}</Link><Link href="/contact">{copy.contact}</Link>
      </nav>
    </details>
  </header>;
}
