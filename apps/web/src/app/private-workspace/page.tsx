import type { Metadata } from 'next';
import Link from 'next/link';
import { PrivateWorkspace } from '@/features/private-workspace/private-workspace';
import './private-workspace.css';

export const metadata: Metadata = {
  title: 'Özel yük çalışma alanı | FreightOS',
  robots: { index: false, follow: false },
};

export default function PrivateWorkspacePage() {
  return (
    <div className="private-workspace" lang="tr">
      <header className="private-header">
        <Link href="/" className="private-wordmark">FreightOS</Link>
        <Link href="/app/overview">Açık demo</Link>
      </header>
      <main className="private-main">
        <div className="private-heading">
          <h1>Özel yük kayıtları</h1>
          <p>Geliştirme ortamı · Organizasyonunuza ait yük kayıtları</p>
        </div>
        <PrivateWorkspace />
      </main>
    </div>
  );
}
