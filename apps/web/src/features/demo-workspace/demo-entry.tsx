'use client';

import Link from 'next/link';
import { ArrowRight, Package, Truck } from 'lucide-react';
import { AccountLanguage, LanguageSelect } from '@/features/accounts/i18n';
import { WorkspaceBrand } from '@/components/shell/app-shell';
import { useMarketCopy } from '../private-workspace/marketplace-copy';

export function DemoEntry() {
  const { t, tr } = useMarketCopy();
  return <div className="workspace private-workspace s2-workspace demo-entry">
    <AccountLanguage />
    <header>
      <WorkspaceBrand />
      <div className="private-actions"><LanguageSelect /><Link href="/login">{t.login}</Link></div>
    </header>
    <main>
      <h1>{tr('FreightOS açık demo', 'FreightOS public demo', 'Öffentliche FreightOS-Demo')}</h1>
      <p>{tr('Bir rol seçerek kurgusal şirketlerle çalışmaya başlayın. Demo işlemleri bu tarayıcı oturumunda saklanır.',
        'Choose a role to work with fictional companies. Demo changes stay in this browser session.',
        'Wählen Sie eine Rolle und arbeiten Sie mit fiktiven Unternehmen. Demo-Änderungen bleiben in dieser Browsersitzung.')}</p>
      <div className="demo-entry-choices">
        <Link href="/app/overview?experience=carrier" className="private-panel">
          <Truck size={23} aria-hidden="true" />
          <h2>{tr('Taşıyıcı', 'Carrier', 'Frachtführer')}</h2>
          <p>{tr('Yük bulun, CPIE ile maliyeti hesaplayın, teklif verin ve sefer planlayın.',
            'Find a load, calculate costs with CPIE, place a bid and plan a trip.',
            'Fracht finden, Kosten mit CPIE kalkulieren, ein Angebot abgeben und eine Fahrt planen.')}</p>
          <span>{tr('Taşıyıcı demosunu aç', 'Open carrier demo', 'Frachtführer-Demo öffnen')} <ArrowRight size={16} aria-hidden="true" /></span>
        </Link>
        <Link href="/app/overview?experience=shipper" className="private-panel">
          <Package size={23} aria-hidden="true" />
          <h2>{tr('Gönderici', 'Shipper', 'Verlader')}</h2>
          <p>{tr('Yük yayımlayın, teklifleri karşılaştırın ve rezervasyonu izleyin.',
            'Publish a load, compare offers and follow the booking.',
            'Fracht veröffentlichen, Angebote vergleichen und die Buchung verfolgen.')}</p>
          <span>{tr('Gönderici demosunu aç', 'Open shipper demo', 'Verlader-Demo öffnen')} <ArrowRight size={16} aria-hidden="true" /></span>
        </Link>
      </div>
    </main>
  </div>;
}
