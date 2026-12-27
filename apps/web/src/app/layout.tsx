import type { Metadata, Viewport } from 'next';
import { BRAND_CONFIG } from '@freightos/contracts';
import './globals.css';
const version = process.env.NODE_ENV === 'development' ? process.env.FREIGHTOS_VERSION : undefined;
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};
export const metadata: Metadata = {
  title: version
    ? { default: `${BRAND_CONFIG.name} ${version}`, template: `%s · ${version}` }
    : `${BRAND_CONFIG.name} — European freight intelligence`,
  description: 'A clearer operating picture for European road freight. Early access demo.',
};
export default function RootLayout({children}:{children:React.ReactNode}) { return <html lang="tr" data-scroll-behavior="smooth"><body>{children}</body></html>; }
