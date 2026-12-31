import type { Metadata } from 'next';
import { MarketingHome } from '@/features/marketing/marketing-home';
import { canonicalFor } from '@/lib/seo';
import './sprint-02.css';
import './sprint-045.css';

export const metadata: Metadata = {
  alternates: { canonical: canonicalFor('/') },
};

export default function Home() {
  return <MarketingHome />;
}
