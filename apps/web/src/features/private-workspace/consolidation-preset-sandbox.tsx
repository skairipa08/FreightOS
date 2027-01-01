'use client';

import { useMemo, useState } from 'react';
import { occupancy } from '@freightos/matching';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { CONSOLIDATION_DEMO_PRESETS } from '../demo-workspace/consolidation-presets';
import { useMarketCopy } from './marketplace-copy';

export function ConsolidationPresetSandbox() {
  const { tr } = useMarketCopy();
  const [presetId, setPresetId] = useState<string>('c1-compatible-small');
  const [payloadOverride, setPayloadOverride] = useState<string>('');
  const [volumeOverride, setVolumeOverride] = useState<string>('');

  const active = CONSOLIDATION_DEMO_PRESETS.find(item => item.id === presetId) ?? CONSOLIDATION_DEMO_PRESETS[0]!;
  const effectivePayload = payloadOverride !== '' ? Number(payloadOverride) : active.unit.payloadKg ?? 0;
  const effectiveVolume = volumeOverride !== '' ? Number(volumeOverride) : active.unit.volumeM3 ?? 0;

  const result = useMemo(
    () =>
      occupancy(
        {
          ...active.unit,
          payloadKg: Number.isFinite(effectivePayload) && effectivePayload >= 0 ? effectivePayload : 0,
          volumeM3: Number.isFinite(effectiveVolume) && effectiveVolume >= 0 ? effectiveVolume : 0,
        },
        active.loads,
      ),
    [active, effectivePayload, effectiveVolume],
  );

  function selectPreset(id: string) {
    setPresetId(id);
    setPayloadOverride('');
    setVolumeOverride('');
  }

  const feasible = result.hard.length === 0;

  return (
    <section className="private-panel" aria-label={tr('Konsolidasyon demo senaryoları', 'Consolidation demo scenarios', 'Konsolidierungs-Demoszenarien')}>
      <details>
        <summary style={{ cursor: 'pointer', fontSize: '0.875rem', fontWeight: 600 }}>
          {tr('Konsolidasyon demo senaryoları (C1–C6 · ZARVEKT)', 'Consolidation demo scenarios (C1–C6 · ZARVEKT)', 'Konsolidierungs-Demoszenarien (C1–C6 · ZARVEKT)')}
        </summary>
        <div style={{ marginTop: 12 }}>
          <p className="finance-meta" style={{ marginBottom: 10 }}>
            {tr(
              'Sentetik demo verilerle gerçek doluluk ve kapasite kontrol motorunu çalıştırır. Araç kapasitesini değiştirerek anlık kabul/red etkisini görün.',
              'Runs the real capacity and occupancy engine with synthetic demo inputs. Adjust vehicle capacity to see live feasibility changes.',
              'Führt die echte Kapazitäts- und Auslastungs-Engine mit synthetischen Demodaten aus.'
            )}
          </p>
          <div className="private-actions" style={{ marginBottom: 10 }}>
            {CONSOLIDATION_DEMO_PRESETS.map(preset => (
              <Button
                key={preset.id}
                type="button"
                className="secondary"
                aria-pressed={preset.id === presetId}
                onClick={() => selectPreset(preset.id)}
              >
                {preset.code} · {tr(preset.labelTr, preset.labelEn, preset.labelDe)}
              </Button>
            ))}
          </div>
          <p style={{ marginBottom: 10 }}>
            <strong>{active.code}:</strong> {tr(active.summaryTr, active.summaryEn, active.summaryDe)}
          </p>
          <div className="finance-fields" style={{ marginBottom: 10 }}>
            <FormField label={tr('Araç kapasitesi (kg)', 'Vehicle payload (kg)', 'Nutzlast (kg)')}>
              <input
                type="number"
                min={0}
                step="100"
                value={payloadOverride !== '' ? payloadOverride : String(active.unit.payloadKg ?? 0)}
                onChange={event => setPayloadOverride(event.target.value)}
              />
            </FormField>
            <FormField label={tr('Araç hacmi (m³)', 'Vehicle volume (m³)', 'Ladevolumen (m³)')}>
              <input
                type="number"
                min={0}
                step="1"
                value={volumeOverride !== '' ? volumeOverride : String(active.unit.volumeM3 ?? 0)}
                onChange={event => setVolumeOverride(event.target.value)}
              />
            </FormField>
          </div>
          {(payloadOverride !== '' || volumeOverride !== '') && (
            <Button
              type="button"
              className="secondary"
              style={{ marginBottom: 10 }}
              onClick={() => {
                setPayloadOverride('');
                setVolumeOverride('');
              }}
            >
              {tr('Profile sıfırla', 'Reset preset', 'Profil zurücksetzen')}
            </Button>
          )}
          <dl className="finance-compact">
            <div><dt>{tr('Durum', 'Status', 'Status')}</dt><dd>{feasible ? tr('UYGUN', 'FEASIBLE', 'GEEIGNET') : tr('RED', 'REJECTED', 'ABGELEHNT')}</dd></div>
            <div><dt>{tr('Toplam ağırlık', 'Total weight', 'Gesamtgewicht')}</dt><dd>{result.kg} kg</dd></div>
            <div><dt>{tr('Kalan kapasite', 'Remaining payload', 'Restnutzlast')}</dt><dd>{result.remainingKg ?? '—'} kg</dd></div>
            <div><dt>{tr('Toplam hacim', 'Total volume', 'Gesamtvolumen')}</dt><dd>{result.volume ?? '—'} m³</dd></div>
            <div><dt>{tr('Kalan palet', 'Remaining pallets', 'Restpaletten')}</dt><dd>{result.remainingPallets ?? '—'}</dd></div>
            <div><dt>{tr('Sert red nedenleri', 'Hard constraints', 'Harte Ausschlüsse')}</dt><dd>{result.hard.length ? result.hard.join(', ') : tr('Yok', 'None', 'Keine')}</dd></div>
          </dl>
        </div>
      </details>
    </section>
  );
}
