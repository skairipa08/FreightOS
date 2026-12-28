'use client';

import { useMemo, useState } from 'react';
import { calculateTrip, type EngineInput } from '@freightos/cpie';
import { Button } from '@/components/ui/button';
import { FinanceResult } from '../private-workspace/finance-estimate-view';
import { useMarketCopy } from '../private-workspace/marketplace-copy';
import { CPIE_DEMO_PRESETS } from './demo-presets';

const DEMO_DATE = '2027-03-01';

export default function CpieExamples() {
  const { tr, money } = useMarketCopy();
  const [presetId, setPresetId] = useState<string>('p2-long-haul-full');
  const [overrides, setOverrides] = useState<Partial<Pick<EngineInput, 'revenue' | 'loadedKm' | 'emptyKm' | 'fuelPrice' | 'targetMargin'>>>({});

  const activePreset = CPIE_DEMO_PRESETS.find(item => item.id === presetId) ?? CPIE_DEMO_PRESETS[1]!;
  const baseInput = useMemo(() => activePreset.build(DEMO_DATE), [activePreset]);
  const effectiveInput = useMemo<EngineInput>(() => ({ ...baseInput, ...overrides }), [baseInput, overrides]);

  const calculation = useMemo(() => {
    try {
      return { result: calculateTrip(effectiveInput), error: null as string | null };
    } catch (error) {
      return { result: null, error: error instanceof Error ? error.message : 'CALCULATION_ERROR' };
    }
  }, [effectiveInput]);

  function selectPreset(id: string) {
    setPresetId(id);
    setOverrides({});
  }

  return (
    <section aria-label="CPIE">
      <div className="private-panel">
        <h2>{tr('P02 araştırma senaryosu', 'P02 research scenario', 'P02-Forschungsszenario')}</h2>
        <p>
          {tr(
            'Kurgusal maliyetler ve C sınıfı sentetik tüketim profili. 1.800 km yüklü, 400 km boş ve %15 hedef marj.',
            'Fictional costs and a class C synthetic consumption profile. 1,800 km loaded, 400 km empty and a 15% target margin.',
            'Fiktive Kosten und ein synthetisches Verbrauchsprofil der Klasse C. 1.800 km beladen, 400 km leer und 15 % Zielmarge.'
          )}
        </p>
        <div className="private-actions">
          <Button className="secondary" aria-pressed={presetId === 'p2-long-haul-full' && Object.keys(overrides).length === 0} onClick={() => selectPreset('p2-long-haul-full')}>
            {tr('Tam maliyet', 'Full costs', 'Vollkosten')}
          </Button>
          <Button className="secondary" aria-pressed={presetId === 'p4-missing-toll' && Object.keys(overrides).length === 0} onClick={() => selectPreset('p4-missing-toll')}>
            {tr('Eksik geçiş gideri', 'Missing toll cost', 'Fehlende Mautkosten')}
          </Button>
          <Button className="secondary" aria-pressed={presetId === 'p7-loss-scenario' && Object.keys(overrides).length === 0} onClick={() => selectPreset('p7-loss-scenario')}>
            {tr('Zararlı navlun', 'Loss scenario', 'Verlustszenario')}
          </Button>
        </div>
      </div>

      {calculation.error && (
        <div role="alert" className="private-panel">
          <p>{tr('Hesaplama hatası: ', 'Calculation error: ', 'Berechnungsfehler: ')}{calculation.error}</p>
        </div>
      )}

      {calculation.result && <FinanceResult result={calculation.result} />}

      {presetId === 'p2-long-haul-full' && Object.keys(overrides).length === 0 && calculation.result && (
        <div className="private-panel">
          <h2>{tr('Tahmin ve gerçekleşen', 'Estimate and actuals', 'Schätzung und Ist-Werte')}</h2>
          <dl className="finance-compact">
            <div><dt>{tr('Tahmini gider', 'Estimated cost', 'Geschätzte Kosten')}</dt><dd>{money(calculation.result.totalCost, 'EUR')}</dd></div>
            <div><dt>{tr('Örnek gerçekleşen gider', 'Sample actual cost', 'Beispielhafte Ist-Kosten')}</dt><dd>{money('2780.00', 'EUR')}</dd></div>
            <div><dt>{tr('Gider farkı', 'Cost variance', 'Kostenabweichung')}</dt><dd>{money('27.80', 'EUR')}</dd></div>
          </dl>
        </div>
      )}

      <div className="private-panel">
        <details>
          <summary style={{ cursor: 'pointer', fontSize: '0.875rem', fontWeight: 600 }}>
            {tr(
              'Hazır demo profilleri ve parametre düzenleme (P1–P8)',
              'Demo presets and parameter editor (P1–P8)',
              'Demoprofile und Parameterbearbeitung (P1–P8)'
            )}
          </summary>
          <div style={{ marginTop: 12 }}>
            <p style={{ marginBottom: 8 }}>
              <strong>{activePreset.code}:</strong>{' '}
              {tr(activePreset.summaryTr, activePreset.summaryEn, activePreset.summaryDe)}
            </p>
            <div className="private-actions" style={{ marginBottom: 12 }}>
              {CPIE_DEMO_PRESETS.map(preset => (
                <Button
                  key={preset.id}
                  className="secondary"
                  aria-pressed={presetId === preset.id}
                  onClick={() => selectPreset(preset.id)}
                >
                  {preset.code} · {tr(preset.labelTr, preset.labelEn, preset.labelDe)}
                </Button>
              ))}
            </div>
            <div className="private-fields">
              <label>
                {tr('Navlun geliri (EUR)', 'Freight revenue (EUR)', 'Frachterlös (EUR)')}
                <input
                  type="number"
                  min={0}
                  step="10"
                  value={effectiveInput.revenue ?? ''}
                  onChange={event => setOverrides(prev => ({ ...prev, revenue: event.target.value || '0' }))}
                />
              </label>
              <label>
                {tr('Yüklü mesafe (km)', 'Loaded distance (km)', 'Beladene Strecke (km)')}
                <input
                  type="number"
                  min={0}
                  step="5"
                  value={effectiveInput.loadedKm ?? ''}
                  onChange={event => setOverrides(prev => ({ ...prev, loadedKm: event.target.value || '0' }))}
                />
              </label>
              <label>
                {tr('Boş mesafe (km)', 'Empty distance (km)', 'Leerkilometer (km)')}
                <input
                  type="number"
                  min={0}
                  step="5"
                  value={effectiveInput.emptyKm ?? ''}
                  onChange={event => setOverrides(prev => ({ ...prev, emptyKm: event.target.value || '0' }))}
                />
              </label>
              <label>
                {tr('Yakıt fiyatı (EUR/L)', 'Fuel price (EUR/L)', 'Kraftstoffpreis (EUR/L)')}
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={effectiveInput.fuelPrice ?? ''}
                  onChange={event => setOverrides(prev => ({ ...prev, fuelPrice: event.target.value || '0' }))}
                />
              </label>
              <label>
                {tr('Hedef marj (0–0.95)', 'Target margin (0–0.95)', 'Zielmarge (0–0.95)')}
                <input
                  type="number"
                  min={0}
                  max={0.95}
                  step="0.01"
                  value={effectiveInput.targetMargin ?? ''}
                  onChange={event => setOverrides(prev => ({ ...prev, targetMargin: event.target.value || '0' }))}
                />
              </label>
            </div>
            {Object.keys(overrides).length > 0 && (
              <Button className="secondary" onClick={() => setOverrides({})}>
                {tr('Profile sıfırla', 'Reset preset', 'Profil zurücksetzen')}
              </Button>
            )}
          </div>
        </details>
      </div>
    </section>
  );
}
