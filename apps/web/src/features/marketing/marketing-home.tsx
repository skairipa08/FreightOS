'use client';

import Link from 'next/link';
import { ArrowDown, ArrowUpRight } from 'lucide-react';
import { SiteHeader } from '@/components/site-header';
import { AccountLanguage, LanguageSelect, useAccountLocale } from '@/features/accounts/i18n';
import { CorridorNetwork } from './corridor-network';
import { homeCopy } from './home-copy';
import { ProductStory } from './product-story';

const vision = ['/app/fleet', '/app/trips', '/app/marketplace', '/app/cpie'] as const;

export function MarketingHome() {
  const { locale } = useAccountLocale('en');
  const t = homeCopy[locale];
  return <div className="s2-site cinema-home" lang={locale}>
    <AccountLanguage fallback="en" />
    <a className="s2-skip" href="#main">{t.skip}</a>
    <SiteHeader copy={t} language={<div className="cinema-language"><LanguageSelect fallback="en" /></div>} />
    <main id="main">
      <section className="cinema-hero">
        <picture>
          <img src="/visuals/freight-highway-1024.webp" srcSet="/visuals/freight-highway-640.webp 640w, /visuals/freight-highway-1024.webp 1024w, /visuals/freight-highway-1536.webp 1536w"
            sizes="100vw" width={1536} height={1024} fetchPriority="high" alt="" />
        </picture>
        <div>
          <h1>{t.home}</h1>
          <p>{t.intro}</p>
          <div className="cinema-actions">
            <Link className="s2-primary-link" href="/app">{t.demo}<ArrowUpRight size={18} /></Link>
            <Link className="cinema-secondary" href="/login">{t.login}<ArrowUpRight size={17} /></Link>
            <a className="cinema-secondary" href="#network">{t.networkLink}<ArrowDown size={17} /></a>
          </div>
        </div>
      </section>
      <section className="cinema-section cinema-network" id="network">
        <div className="cinema-section-heading"><h2>{t.network}</h2><p>{t.mapIntro}</p></div>
        <CorridorNetwork copy={t} />
      </section>
      <ProductStory copy={t} />
      <section className="cinema-section cinema-vision">
        <div>
          <h2>{t.vision}</h2><p>{t.visionIntro}</p>
          <picture><img src="/visuals/freight-terminal.webp" width={1000} height={667} loading="lazy" alt="" /></picture>
        </div>
        <ul>{vision.map((href, index) => <li key={href}><Link href={href}>
          <div><strong>{t.visionNames[index]}</strong><p>{t.visionDetails[index]}</p><span>{t.demoLabel}</span></div>
          <ArrowUpRight size={18} />
        </Link></li>)}</ul>
      </section>
      <section className="s2-ecosystem">
        <div><h2>{t.ecosystem}</h2><p>{t.ecosystemIntro}</p></div>
        <div className="s2-platforms">
          <span>{t.web}<em>{t.available}</em></span>
          <span>{t.mobile}<em>{t.planned}</em></span>
          <span>{t.desktop}<em>{t.planned}</em></span>
        </div>
      </section>
      <section className="cinema-section cinema-close">
        <div><h2>{t.closing}</h2><p>{t.closingIntro}</p></div>
        <Link className="s2-primary-link" href="/register">{t.register}<ArrowUpRight size={18} /></Link>
      </section>
    </main>
    <footer className="s2-footer">
      <div><Link className="s2-brand" href="/">FREIGHTOS</Link><small>{t.siteNote}</small></div>
      <nav aria-label={t.footerNav}>
        <Link href="/platform">{t.platform}</Link><Link href="/solutions">{t.solutions}</Link><Link href="/marketplace">{t.marketplace}</Link>
        <Link href="/about">{t.about}</Link><Link href="/contact">{t.contact}</Link>
        <Link href="/trust">{locale === 'tr' ? 'Güven Merkezi' : locale === 'de' ? 'Vertrauenszentrum (TR)' : 'Trust Center (TR)'}</Link>
        <Link href="/legal">{locale === 'tr' ? 'Yasal belgeler' : locale === 'de' ? 'Rechtliches (TR)' : 'Legal (TR)'}</Link>
      </nav>
      <p>© 2026 FreightOS</p>
    </footer>
  </div>;
}
