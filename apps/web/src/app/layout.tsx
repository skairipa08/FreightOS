import type { Metadata, Viewport } from 'next';
import { BRAND_CONFIG } from '@freightos/contracts';
import './globals.css';
// Each document must be rendered with the nonce from this request.
export const dynamic = 'force-dynamic';
const version = process.env.NODE_ENV === 'development' ? process.env.FREIGHTOS_VERSION : undefined;
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};
export const metadata: Metadata = {
  title: version
    ? { default: `${BRAND_CONFIG.name} ${version}`, template: `%s · ${version}` }
    : { default: `${BRAND_CONFIG.name} — Türkiye karayolu taşımacılığı`, template: `%s · ${BRAND_CONFIG.name}` },
  description: 'Türkiye karayolu taşımacılığı operasyon ve rota zekâsı. Erken erişim demosu.',
  openGraph: {
    title: `${BRAND_CONFIG.name} — Türkiye karayolu taşımacılığı`,
    description: 'Türkiye karayolu taşımacılığı operasyon ve rota zekâsı. Erken erişim demosu.',
    siteName: BRAND_CONFIG.name,
  },
};
export default function RootLayout({children}:{children:React.ReactNode}) { return <html lang="tr" data-scroll-behavior="smooth"><body>{children}</body></html>; }
