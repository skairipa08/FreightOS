import type { Metadata } from 'next';
import './globals.css';
const version = process.env.NODE_ENV === 'development' ? process.env.FREIGHTOS_VERSION : undefined;
export const metadata: Metadata = {
  title: version
    ? { default: 'FreightOS ' + version, template: '%s · ' + version }
    : 'FreightOS — European freight intelligence',
  description: 'A clearer operating picture for European road freight. Early access demo.',
};
export default function RootLayout({children}:{children:React.ReactNode}) { return <html lang="en" data-scroll-behavior="smooth"><body>{children}</body></html>; }
