'use client';

import { useState } from 'react';
import { calculateTrip } from '@freightos/cpie';
import { Button } from '@/components/ui/button';
import { FinanceResult } from '../private-workspace/finance-estimate-view';
import { useMarketCopy } from '../private-workspace/marketplace-copy';
import { p02 } from './finance';

export default function CpieExamples() {
  const { tr, money } = useMarketCopy();
  const [scenario, setScenario] = useState<'reference' | 'missing' | 'loss'>('reference');
  const reference = p02('2027-03-01');
  const result = calculateTrip(scenario === 'missing' ? { ...reference, lines: reference.lines.filter(row => row.category !== 'TOLL') }
    : scenario === 'loss' ? { ...reference, revenue: '2350' } : reference);
  return <section aria-label="CPIE">
    <div className="private-panel">
      <h2>{tr('P02 araştırma senaryosu', 'P02 research scenario', 'P02-Forschungsszenario')}</h2>
      <p>{tr('Kurgusal maliyetler ve C sınıfı sentetik tüketim profili. 1.800 km yüklü, 400 km boş ve %15 hedef marj.',
        'Fictional costs and a class C synthetic consumption profile. 1,800 km loaded, 400 km empty and a 15% target margin.',
        'Fiktive Kosten und ein synthetisches Verbrauchsprofil der Klasse C. 1.800 km beladen, 400 km leer und 15 % Zielmarge.')}</p>
      <div className="private-actions">
        <Button className="secondary" aria-pressed={scenario === 'reference'} onClick={() => setScenario('reference')}>
          {tr('Tam maliyet', 'Full costs', 'Vollkosten')}
        </Button>
        <Button className="secondary" aria-pressed={scenario === 'missing'} onClick={() => setScenario('missing')}>
          {tr('Eksik geçiş gideri', 'Missing toll cost', 'Fehlende Mautkosten')}
        </Button>
        <Button className="secondary" aria-pressed={scenario === 'loss'} onClick={() => setScenario('loss')}>
          {tr('Zararlı navlun', 'Loss scenario', 'Verlustszenario')}
        </Button>
      </div>
    </div>
    <FinanceResult result={result} />
    {scenario === 'reference' && <div className="private-panel">
      <h2>{tr('Tahmin ve gerçekleşen', 'Estimate and actuals', 'Schätzung und Ist-Werte')}</h2>
      <dl className="finance-compact">
        <div><dt>{tr('Tahmini gider', 'Estimated cost', 'Geschätzte Kosten')}</dt><dd>{money(result.totalCost, 'EUR')}</dd></div>
        <div><dt>{tr('Örnek gerçekleşen gider', 'Sample actual cost', 'Beispielhafte Ist-Kosten')}</dt><dd>{money('2780.00', 'EUR')}</dd></div>
        <div><dt>{tr('Gider farkı', 'Cost variance', 'Kostenabweichung')}</dt><dd>{money('27.80', 'EUR')}</dd></div>
      </dl>
    </div>}
  </section>;
}
