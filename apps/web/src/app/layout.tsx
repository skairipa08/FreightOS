import type { Metadata } from 'next';
import './globals.css';
const version = process.env.NODE_ENV === 'development' ? process.env.FREIGHTOS_VERSION : undefined;
export const metadata: Metadata = {
  title: version
    ? { default: 'FreightOS ' + version, template: '%s · ' + version }
    : 'FreightOS — Avrupa karayolu taşımacılığı zekâsı',
  description: 'Avrupa karayolu taşımacılığı için daha net operasyon resmi. Erken erişim demosu.',
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="tr" data-scroll-behavior="smooth">
      <body>{children}</body>
    </html>
  );
}
