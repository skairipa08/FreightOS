import type { Metadata } from 'next';
import { canonicalFor } from '@/lib/seo';

export const metadata: Metadata = {
  title: 'Fiyatlandırma',
  description: 'ZARVEKT Türkiye karayolu taşımacılığı plan ve fiyatlandırma önizlemesi. Canlı ödeme aktif değildir.',
  alternates: { canonical: canonicalFor('/pricing') },
};

export default function PricingLayout({ children }: { children: React.ReactNode }) {
  return children;
}
