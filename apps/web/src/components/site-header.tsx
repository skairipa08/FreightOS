'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowUpRight,
  ChevronDown,
  FileText,
  Layers,
  Map as MapIcon,
  Menu,
  Route,
  ShieldCheck,
  Store,
  Truck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { BRAND_CONFIG } from '@freightos/contracts';
import { cn } from '@/lib/utils';
import { homeCopy, type HomeCopy } from '@/features/marketing/home-copy';
import './site-header.css';

/**
 * Adapted from 21st.dev Efferd "Header 3" (id: 8971)
 * Source: https://21st.dev/@shaban/components/header-3
 * Adaptations: Built with FreightOS Industrial Intelligence tokens (#0C1013 graphite, #141B1F surface, #72E4B1 accent),
 * accessible dropdown mega-menus (click + Escape), portal mobile drawer, scroll blur, and TR/EN/DE copy.
 */
interface NavItem {
  title: string;
  description: string;
  href: string;
  icon: typeof Layers;
}

export function SiteHeader({
  copy = homeCopy.tr,
  language,
  locale = 'tr',
}: {
  copy?: HomeCopy;
  language?: ReactNode;
  locale?: 'tr' | 'en' | 'de';
}) {
  const [scrolled, setScrolled] = useState(false);
  const [openMenu, setOpenMenu] = useState<'platform' | 'company' | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);

  const t = (tr: string, en: string, de: string) =>
    locale === 'en' ? en : locale === 'de' ? de : tr;

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [mobileOpen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
        setMobileOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const platformItems: NavItem[] = [
    {
      title: t('Platform Genel Bakış', 'Platform Overview', 'Plattform-Übersicht'),
      description: t('Filo, sefer ve finans tek çalışma alanında.', 'Fleet, trips and finance in one workspace.', 'Fuhrpark, Touren und Finanzen vereint.'),
      href: '/platform',
      icon: Layers,
    },
    {
      title: t('Gerçek Vektör Harita', 'Real Vector Map', 'Echte Vektorkarte'),
      description: t('81 il OSM PMTiles ve Valhalla kamyon rotası.', '81-province OSM PMTiles & Valhalla truck routing.', 'OSM-PMTiles & Valhalla Lkw-Routing.'),
      href: '/map-demo',
      icon: MapIcon,
    },
    {
      title: t('Yük Pazaryeri', 'Load Marketplace', 'Frachtbörse'),
      description: t('Pilot ilan, teklif ve eşleştirme akışı.', 'Pilot listings, offers and matching flow.', 'Pilot-Ausschreibungen und Matching.'),
      href: '/marketplace',
      icon: Store,
    },
    {
      title: t('Rota & Geçiş Ücretleri', 'Routing & Tolls', 'Routing & Maut'),
      description: t('Araç profili ve dönüş yükü karşılaştırması.', 'Vehicle-aware & return-load comparison.', 'Fahrzeugprofil und Rückladungsvergleich.'),
      href: '/platform#routing',
      icon: Route,
    },
    {
      title: t('CPIE & Finans Zekâsı', 'CPIE & Finance Center', 'CPIE & Finanzzentrum'),
      description: t('Sefer başabaş, marj ve nakit mutabakatı.', 'Break-even, margin and cash reconciliation.', 'Break-even, Marge und Abstimmung.'),
      href: '/platform#finance',
      icon: Wallet,
    },
    {
      title: t('Rol Bazlı Çözümler', 'Role Solutions', 'Rollenlösungen'),
      description: t('Filo, bireysel taşıyıcı, gönderici ve sürücü.', 'Fleet, solo carrier, shipper and driver.', 'Flotte, Einzelunternehmer, Verlader, Fahrer.'),
      href: '/solutions',
      icon: Truck,
    },
  ];

  const companyItems: NavItem[] = [
    {
      title: t('Hakkında & İletişim', 'About & Contact', 'Über uns & Kontakt'),
      description: t('Avrupa karayolu taşımacılığı vizyonu.', 'European road freight product vision.', 'Vision für den europäischen Güterverkehr.'),
      href: '/about',
      icon: Users,
    },
    {
      title: t('Güven Merkezi', 'Trust Center', 'Vertrauenszentrum'),
      description: t('Güvenlik kapıları, RBAC ve veri sınırları.', 'Security gates, RBAC and data boundaries.', 'Sicherheitsgates, RBAC und Datengrenzen.'),
      href: '/trust',
      icon: ShieldCheck,
    },
    {
      title: t('Yasal Belgeler & KVKK', 'Legal & Privacy', 'Rechtliches & DSGVO'),
      description: t('Hizmet koşulları, gizlilik ve çerez politikası.', 'Terms, privacy and cookie policies.', 'AGB, Datenschutz und Cookies.'),
      href: '/legal',
      icon: FileText,
    },
  ];

  return (
    <header
      className={cn('fi-header', scrolled && 'fi-header--scrolled')}
      onMouseLeave={() => setOpenMenu(null)}
    >
      <div className="fi-header-inner">
        <div className="fi-header-left">
          <Link className="fi-brand" href="/" aria-label={BRAND_CONFIG.name}>
            <span className="fi-brand-mark" aria-hidden="true">
              {BRAND_CONFIG.monogram}
              <span>{BRAND_CONFIG.monogramAccent}</span>
            </span>
            <span className="fi-brand-name">{BRAND_CONFIG.wordmark}</span>
          </Link>

          <nav className="fi-desktop-nav" aria-label={copy.siteNav}>
            <div className="fi-dropdown-wrap">
              <button
                type="button"
                className="fi-nav-trigger"
                aria-expanded={openMenu === 'platform'}
                onClick={() => setOpenMenu(openMenu === 'platform' ? null : 'platform')}
                onMouseEnter={() => setOpenMenu('platform')}
              >
                {copy.platform}
                <ChevronDown size={14} className={cn(openMenu === 'platform' && 'fi-rot')} aria-hidden="true" />
              </button>
              {openMenu === 'platform' && (
                <div className="fi-mega-panel" role="menu">
                  <div className="fi-mega-grid">
                    {platformItems.map((item) => {
                      const Icon = item.icon;
                      return (
                        <Link
                          key={item.href + item.title}
                          href={item.href}
                          role="menuitem"
                          className="fi-mega-item"
                          onClick={() => setOpenMenu(null)}
                        >
                          <span className="fi-mega-icon" aria-hidden="true">
                            <Icon size={16} />
                          </span>
                          <span>
                            <strong>{item.title}</strong>
                            <small>{item.description}</small>
                          </span>
                        </Link>
                      );
                    })}
                  </div>
                  <div className="fi-mega-foot">
                    <span>{t('81 il gerçek vektör haritayı test edin.', 'Test the 81-province real vector map.', 'Testen Sie die echte Vektorkarte.')}</span>
                    <Link href="/map-demo" onClick={() => setOpenMenu(null)}>
                      {t('Harita Demosunu Aç', 'Open Map Demo', 'Kartendemo öffnen')} <ArrowUpRight size={14} />
                    </Link>
                  </div>
                </div>
              )}
            </div>

            <Link className="fi-nav-link" href="/solutions">{copy.solutions}</Link>
            <Link className="fi-nav-link" href="/pricing">{copy.pricing}</Link>

            <div className="fi-dropdown-wrap">
              <button
                type="button"
                className="fi-nav-trigger"
                aria-expanded={openMenu === 'company'}
                onClick={() => setOpenMenu(openMenu === 'company' ? null : 'company')}
                onMouseEnter={() => setOpenMenu('company')}
              >
                {t('Kurumsal', 'Company', 'Unternehmen')}
                <ChevronDown size={14} className={cn(openMenu === 'company' && 'fi-rot')} aria-hidden="true" />
              </button>
              {openMenu === 'company' && (
                <div className="fi-mega-panel fi-mega-panel--compact" role="menu">
                  <div className="fi-mega-stack">
                    {companyItems.map((item) => {
                      const Icon = item.icon;
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          role="menuitem"
                          className="fi-mega-item"
                          onClick={() => setOpenMenu(null)}
                        >
                          <span className="fi-mega-icon" aria-hidden="true">
                            <Icon size={16} />
                          </span>
                          <span>
                            <strong>{item.title}</strong>
                            <small>{item.description}</small>
                          </span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </nav>
        </div>

        <div className="fi-header-right">
          {language}
          <Link className="fi-btn-ghost fi-hide-mobile" href="/login">
            {copy.login}
          </Link>
          <Link className="fi-btn-accent fi-hide-mobile" href="/app">
            {copy.demo}
            <ArrowUpRight size={14} aria-hidden="true" />
          </Link>
          <button
            type="button"
            className="fi-mobile-toggle"
            aria-expanded={mobileOpen}
            aria-controls="fi-mobile-drawer"
            aria-label={copy.menu}
            onClick={() => setMobileOpen(!mobileOpen)}
          >
            {mobileOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </div>

      {mobileOpen &&
        typeof window !== 'undefined' &&
        createPortal(
          <div id="fi-mobile-drawer" className="fi-mobile-drawer" role="dialog" aria-label={copy.mobileNav}>
            <div className="fi-mobile-drawer-inner">
              <div className="fi-mobile-group">
                <span>{copy.platform}</span>
                {platformItems.map((item) => (
                  <Link key={item.href + item.title} href={item.href} onClick={() => setMobileOpen(false)}>
                    {item.title}
                  </Link>
                ))}
              </div>
              <div className="fi-mobile-group">
                <span>{t('Kurumsal', 'Company', 'Unternehmen')}</span>
                <Link href="/pricing" onClick={() => setMobileOpen(false)}>{copy.pricing}</Link>
                {companyItems.map((item) => (
                  <Link key={item.href} href={item.href} onClick={() => setMobileOpen(false)}>
                    {item.title}
                  </Link>
                ))}
                <Link href="/contact" onClick={() => setMobileOpen(false)}>{copy.contact}</Link>
              </div>
              <div className="fi-mobile-cta-row">
                <Link className="fi-btn-ghost" href="/login" onClick={() => setMobileOpen(false)}>
                  {copy.login}
                </Link>
                <Link className="fi-btn-accent" href="/app" onClick={() => setMobileOpen(false)}>
                  {copy.demo}
                  <ArrowUpRight size={14} />
                </Link>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </header>
  );
}
