'use client';

import Link from 'next/link';
import Image from 'next/image';
import { ArrowUpRight, ArrowRight, Truck, MapPinned, Wallet, FileText, Radio, PackagePlus } from 'lucide-react';
import { SiteHeader } from '@/components/site-header';
import { CorridorSchematic } from '@/components/corridor-schematic';
import { useI18n } from '@/components/i18n-provider';

const stageIcons = [PackagePlus, Truck, MapPinned, Radio, FileText, Wallet] as const;

export function HomePageContent() {
  const { t, formatCurrency } = useI18n();
  const asideLines = t.home.problemAsideStrong.split('\n');

  return (
    <div className="s2-site">
      <a className="s2-skip" href="#main">{t.common.skipToContent}</a>
      <SiteHeader />
      <main id="main">
        <section className="s2-hero">
          <div className="s2-hero-copy">
            <p className="s2-context">{t.home.context}</p>
            <h1>{t.home.heroTitle}</h1>
            <p className="s2-hero-lede">{t.home.heroLede}</p>
            <div className="s2-hero-actions">
              <Link className="s2-primary-link" href="/app/overview">
                {t.home.heroPrimaryCta} <ArrowUpRight size={18} />
              </Link>
              <Link className="s2-subtle-link" href="/platform">
                {t.home.heroSecondaryCta} <ArrowRight size={17} />
              </Link>
            </div>
            <p className="s2-hero-footnote">{t.home.heroFootnote}</p>
          </div>
          <CorridorSchematic />
        </section>

        <section className="s2-problem">
          <div className="s2-problem-lead">
            <h2>{t.home.problemTitle}</h2>
            <p>{t.home.problemBody}</p>
          </div>
          <div className="s2-problem-aside">
            <span>{t.home.problemAsideLabel}</span>
            <strong>
              {asideLines.map((line, index) => (
                <span key={index}>
                  {line}
                  {index < asideLines.length - 1 && <br />}
                </span>
              ))}
            </strong>
            <Link href="/app/marketplace">
              {t.home.problemAsideLink} <ArrowUpRight size={16} />
            </Link>
          </div>
        </section>

        <section className="s2-story" id="product">
          <div className="s2-section-heading">
            <h2>{t.home.storyTitle}</h2>
            <p>{t.home.storySubtitle}</p>
          </div>
          <div className="s2-stage-list">
            {t.home.stages.map((stage, index) => {
              const Icon = stageIcons[index] ?? PackagePlus;
              return (
                <article className="s2-stage" key={stage.step}>
                  <span className="s2-stage-number">{stage.step}</span>
                  <Icon size={23} aria-hidden="true" />
                  <div>
                    <h3>{stage.name}</h3>
                    <p>{stage.detail}</p>
                  </div>
                  <span className={stage.isDemo ? 's2-stage-status is-demo' : 's2-stage-status'}>
                    {stage.status}
                  </span>
                </article>
              );
            })}
          </div>
        </section>

        <section className="s2-product-preview">
          <div className="s2-preview-copy">
            <h2>{t.home.previewTitle}</h2>
            <p>{t.home.previewBody}</p>
            <div className="s2-preview-links">
              <Link href="/app/overview">{t.home.previewOpenDashboard} <ArrowUpRight size={16} /></Link>
              <Link href="/app/marketplace">{t.home.previewOpenMarketplace} <ArrowUpRight size={16} /></Link>
            </div>
          </div>
          <div className="s2-preview-images">
            <figure>
              <Image
                src="/previews/dashboard.png"
                alt={t.home.previewDashboardAlt}
                width={1440}
                height={900}
                sizes="(max-width: 760px) 90vw, 55vw"
              />
              <figcaption>{t.home.previewDashboardCaption}</figcaption>
            </figure>
            <figure>
              <Image
                src="/previews/marketplace.png"
                alt={t.home.previewMarketplaceAlt}
                width={1440}
                height={900}
                sizes="(max-width: 760px) 90vw, 40vw"
              />
              <figcaption>{t.home.previewMarketplaceCaption}</figcaption>
            </figure>
          </div>
        </section>

        <section className="s2-finance">
          <div>
            <h2>{t.home.financeTitle}</h2>
            <p>{t.home.financeBody}</p>
            <Link href="/financial-intelligence">{t.home.financeLink} <ArrowUpRight size={16} /></Link>
          </div>
          <div className="s2-cost-sheet" aria-label={t.home.financeAria}>
            <div><span>{t.home.financeSampleRate}</span><strong>{formatCurrency(2450)}</strong></div>
            <div><span>{t.home.financeSampleFuel}</span><strong>− {formatCurrency(680)}</strong></div>
            <div><span>{t.home.financeSampleToll}</span><strong>− {formatCurrency(210)}</strong></div>
            <div className="s2-cost-total"><span>{t.home.financeRemainder}</span><strong>{formatCurrency(1560)}</strong></div>
            <small>{t.home.financeDisclaimer}</small>
          </div>
        </section>

        <section className="s2-ecosystem">
          <div>
            <h2>{t.home.ecosystemTitle}</h2>
            <p>{t.home.ecosystemBody}</p>
          </div>
          <div className="s2-platforms">
            <span><strong>01</strong> {t.home.platform01Name} <em>{t.home.platform01Status}</em></span>
            <span><strong>02</strong> {t.home.platform02Name} <em>{t.home.platform02Status}</em></span>
            <span><strong>03</strong> {t.home.platform03Name} <em>{t.home.platform03Status}</em></span>
          </div>
        </section>

        <section className="s2-close">
          <h2>{t.home.closeTitle}</h2>
          <p>{t.home.closeBody}</p>
          <Link className="s2-primary-link" href="/app/marketplace">
            {t.home.closeCta} <ArrowUpRight size={18} />
          </Link>
        </section>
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
