'use client';

import Link from 'next/link';
import Image from 'next/image';
import { ArrowUpRight, ArrowLeft, Truck, Route, Wallet } from 'lucide-react';
import { SiteHeader } from '@/components/site-header';
import { useI18n } from '@/components/i18n-provider';
import type { InteriorPageMessage } from '@/lib/i18n/types';

export function InteriorPageContent({ slug }: { slug: string }) {
  const { t } = useI18n();
  const page = (t.interior.pages as Record<string, InteriorPageMessage>)[slug];
  if (!page) return null;

  return (
    <div className="s2-site s2-interior">
      <a className="s2-skip" href="#main">{t.common.skipToContent}</a>
      <SiteHeader />
      <main id="main">
        <section className="s2-interior-hero">
          <Link className="s2-back" href="/"><ArrowLeft size={16} /> {t.common.backToHome}</Link>
          <div className="s2-interior-intro">
            <h1>{page.title}</h1>
            <p>{page.intro}</p>
            <Link className="s2-primary-link" href={slug === 'marketplace' ? '/app/marketplace' : '/app/overview'}>
              {slug === 'marketplace' ? t.interior.openSampleListings : t.interior.exploreWebDemo} <ArrowUpRight size={18} />
            </Link>
          </div>
          <aside className="s2-interior-status">
            <span>{t.interior.productStatusLabel}</span>
            <p>{page.status}</p>
          </aside>
        </section>

        {page.kind === 'platform' && (
          <section className="s2-interior-body s2-platform-page">
            <h2>{t.interior.platformSectionTitle}</h2>
            <div>
              <p><strong>{t.interior.platformStep1Label}</strong> {t.interior.platformStep1Body}</p>
              <p><strong>{t.interior.platformStep2Label}</strong> {t.interior.platformStep2Body}</p>
              <p><strong>{t.interior.platformStep3Label}</strong> {t.interior.platformStep3Body}</p>
            </div>
          </section>
        )}

        {page.kind === 'solutions' && (
          <section className="s2-interior-body s2-solutions-page">
            <h2>{t.interior.solutionsSectionTitle}</h2>
            <div>
              <article><Truck /><h3>{t.interior.solutionsCard1Title}</h3><p>{t.interior.solutionsCard1Body}</p></article>
              <article><Route /><h3>{t.interior.solutionsCard2Title}</h3><p>{t.interior.solutionsCard2Body}</p></article>
              <article><Wallet /><h3>{t.interior.solutionsCard3Title}</h3><p>{t.interior.solutionsCard3Body}</p></article>
            </div>
          </section>
        )}

        {page.kind === 'marketplace' && (
          <section className="s2-interior-body s2-market-page">
            <div>
              <h2>{t.interior.marketSectionTitle}</h2>
              <p>{t.interior.marketSectionBody}</p>
            </div>
            <Image
              src="/previews/marketplace.png"
              alt={t.interior.marketPreviewAlt}
              width={1440}
              height={900}
              sizes="(max-width: 760px) 90vw, 55vw"
            />
          </section>
        )}

        {page.kind === 'fleet' && (
          <section className="s2-interior-body s2-planned-page">
            <Truck size={38} />
            <h2>{t.interior.fleetSectionTitle}</h2>
            <p>{t.interior.fleetSectionBody}</p>
          </section>
        )}

        {page.kind === 'routes' && (
          <section className="s2-interior-body s2-planned-page">
            <Route size={38} />
            <h2>{t.interior.routesSectionTitle}</h2>
            <p>{t.interior.routesSectionBody}</p>
          </section>
        )}

        {page.kind === 'finance' && (
          <section className="s2-interior-body s2-finance-page">
            <div>
              <h2>{t.interior.financeSectionTitle}</h2>
              <p>{t.interior.financeSectionBody}</p>
            </div>
            <div className="s2-finance-formula">
              <span>{t.interior.financeFormulaTop}</span>
              <strong>{t.interior.financeFormulaMid}</strong>
              <em>{t.interior.financeFormulaResult}</em>
              <small>{t.interior.financeFormulaNote}</small>
            </div>
          </section>
        )}

        {!page.kind && (
          <section className="s2-interior-body s2-planned-page">
            <h2>{t.interior.currentStateTitle}</h2>
            <p>{page.status}</p>
            <Link href="/app/overview">{t.interior.returnToOpenDemo} <ArrowUpRight size={16} /></Link>
          </section>
        )}
      </main>
      <footer className="s2-footer">
        <div>
          <Link className="s2-brand" href="/">{t.common.brandName}</Link>
          <small>{t.site.footerTagline}</small>
        </div>
        <nav aria-label={t.site.footerNavAria}>
          <Link href="/platform">{t.site.nav.platform}</Link>
          <Link href="/solutions">{t.site.nav.solutions}</Link>
          <Link href="/marketplace">{t.site.nav.marketplace}</Link>
          <Link href="/about">{t.site.nav.about}</Link>
          <Link href="/contact">{t.site.nav.contact}</Link>
        </nav>
        <p>{t.site.footerDisclaimer}</p>
      </footer>
    </div>
  );
}
