import type { Metadata, Viewport } from 'next';
import { BRAND_CONFIG } from '@freightos/contracts';
import { isNoIndex, resolveSiteUrl } from '@/lib/seo';
import './globals.css';
// Each document must be rendered with the nonce from this request.
export const dynamic = 'force-dynamic';
const version = process.env.NODE_ENV === 'development' ? process.env.FREIGHTOS_VERSION : undefined;
const siteUrl = resolveSiteUrl();
const noIndex = isNoIndex();
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};
export const metadata: Metadata = {
  metadataBase: siteUrl,
  title: version
    ? { default: `${BRAND_CONFIG.name} ${version}`, template: `%s · ${version}` }
    : { default: `${BRAND_CONFIG.name} — Türkiye karayolu taşımacılığı`, template: `%s · ${BRAND_CONFIG.name}` },
  description: 'Türkiye karayolu taşımacılığı operasyon ve rota zekâsı. Erken erişim önizlemesi.',
  robots: noIndex ? { index: false, follow: false } : { index: true, follow: true },
  icons: {
    icon: [
      { url: '/icon.svg', type: 'image/svg+xml' },
      { url: '/favicon.ico', sizes: 'any' },
    ],
  },
  openGraph: {
    type: 'website',
    locale: 'tr_TR',
    alternateLocale: ['en_US', 'de_DE'],
    title: `${BRAND_CONFIG.name} — Türkiye karayolu taşımacılığı`,
    description: 'Türkiye karayolu taşımacılığı operasyon ve rota zekâsı. Erken erişim önizlemesi.',
    siteName: BRAND_CONFIG.name,
  },
  twitter: {
    card: 'summary_large_image',
    title: `${BRAND_CONFIG.name} — Türkiye karayolu taşımacılığı`,
    description: 'Türkiye karayolu taşımacılığı operasyon ve rota zekâsı. Erken erişim önizlemesi.',
  },
};
export default function RootLayout({children}:{children:React.ReactNode}) { return <html lang="tr" data-scroll-behavior="smooth"><body>{children}</body></html>; }
