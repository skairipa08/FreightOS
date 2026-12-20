import Link from 'next/link';
import { FileClock } from 'lucide-react';
import { SiteHeader } from '@/components/site-header';
import { homeCopy } from '@/features/marketing/home-copy';
import '../sprint-02.css';
import './legal.css';

export const metadata = { robots: { index: false, follow: false } };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <div className="s2-site legal" lang="tr">
    <a className="s2-skip" href="#legal-main">İçeriğe geç</a>
    <SiteHeader copy={homeCopy.tr} />
    <main id="legal-main">{children}</main>
    <footer><div className="law-wrap"><FileClock size={17}/> TR-0.2 · 16 Aralık 2026 <Link href="/legal">Tüm yasal belgeler</Link> <Link href="/trust">Güven Merkezi</Link></div></footer>
  </div>;
}
