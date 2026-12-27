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
    : `${BRAND_CONFIG.name} — Avrupa karayolu taşımacılığı zekâsı`,
  description: 'Avrupa karayolu taşımacılığı için daha net operasyon resmi. Erken erişim demosu.',
};
export default function RootLayout({children}:{children:React.ReactNode}) { return <html lang="tr" data-scroll-behavior="smooth"><body>{children}</body></html>; }
