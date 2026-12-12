import { useState } from 'react';
import { cargoSpace, piece, type Consignment, type Space } from '@freightos/contracts';
import { FormField } from '@/components/ui/form-field';
import { Button } from '@/components/ui/button';
import { useMarketCopy } from './marketplace-copy';

export function BodyOptions() {
  const { tr } = useMarketCopy();
  const labels = [
    tr('Panelvan', 'Panel van', 'Kastenwagen'),
    tr('Kapalı kasa', 'Box', 'Koffer'),
    tr('Soğutuculu', 'Refrigerated', 'Kühlaufbau'),
    tr('Açık kasa', 'Open bed', 'Pritsche'),
    tr('Tenteli', 'Curtain', 'Plane'),
  ];
  return (
    <>
      <option value="">—</option>
      {cargoSpace.shape.body.options.map((v, i) => (
        <option key={v} value={v}>
          {labels[i]}
        </option>
      ))}
    </>
  );
}
const codes = [
  'lengthMm',
  'widthMm',
  'heightMm',
  'doorWidthMm',
  'doorHeightMm',
  'operatingTareKg',
  'wheelbaseMm',
] as const;
const list = (v: FormDataEntryValue | null) =>
  String(v ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
function pair(f: FormData) {
  const a = f.get('coolMin'),
    b = f.get('coolMax');
  return a || b ? [a ? Number(a) : NaN, b ? Number(b) : NaN] : undefined;
}
function Thermal({ range }: { range?: number[] }) {
  const { tr } = useMarketCopy();
  return (
    <>
      {['coolMin', 'coolMax'].map((k, i) => (
        <FormField key={k} label={tr('Sıcaklık', 'Temperature', 'Temperatur') + (i ? ' max °C' : ' min °C')}>
          <input type="number" name={k} min="-80" max="80" step="any" defaultValue={range?.[i]} />
        </FormField>
      ))}
    </>
  );
}
export function readSpace(f: FormData, prior?: Space) {
  if (!f.get('body')) return undefined;
  return {
    ...prior,
    body: f.get('body'),
    source: f.get('spaceSource'),
    equipment: list(f.get('tools')),
    temperature: pair(f),
    couplingRef: f.get('couplingRef') || undefined,
    maxTowKg: f.get('maxTowKg') ? Number(f.get('maxTowKg')) : undefined,
    powertrain: f.get('powertrain') || undefined,
    axleLimitsKg: f.get('axles') ? list(f.get('axles')).map(Number) : undefined,
    externalMm: f.get('exterior') ? list(f.get('exterior')).map(Number) : undefined,
    euroClass: f.get('euro') || undefined,
    co2Class: f.get('co2') || undefined,
    ...Object.fromEntries(codes.map((k) => [k, f.get(k + 'Space') ? Number(f.get(k + 'Space')) : undefined])),
  };
}
export function SpaceFields({ value }: { value?: Space }) {
  const { tr } = useMarketCopy();
  const labels = [
    tr('İç uzunluk', 'Inner length', 'Innenlänge'),
    tr('İç genişlik', 'Inner width', 'Innenbreite'),
    tr('İç yükseklik', 'Inner height', 'Innenhöhe'),
    tr('Kapı genişliği', 'Door width', 'Türbreite'),
    tr('Kapı yüksekliği', 'Door height', 'Türhöhe'),
    tr('İşletme darası', 'Operating tare', 'Betriebsleergewicht'),
    tr('Dingil mesafesi', 'Wheelbase', 'Radstand'),
  ];
  return (
    <details className="catalog-picker" open={!!value}>
      <summary>{tr('Yük alanı ve donanım', 'Cargo space and equipment', 'Laderaum und Ausrüstung')}</summary>
      <div className="operations-form-grid">
        <FormField label={tr('Kasa', 'Body', 'Aufbau')}>
          <select name="body" defaultValue={value?.body}>
            <BodyOptions />
          </select>
        </FormField>
        <FormField label={tr('Ölçü kaynağı', 'Measurement source', 'Messquelle')}>
          <input name="spaceSource" defaultValue={value?.source} />
        </FormField>
        {codes.map((k, i) => (
          <FormField key={k} label={labels[i] + (i === 5 ? ' (kg)' : ' (mm)')}>
            <input type="number" min="1" name={k + 'Space'} defaultValue={value?.[k]} />
          </FormField>
        ))}
        <Thermal range={value?.temperature} />
        <FormField label={tr('Dış boy, en, yükseklik (mm)', 'External L, W, H (mm)', 'Außenmaße L, B, H (mm)')}>
          <input name="exterior" placeholder="5200, 2000, 2300" defaultValue={value?.externalMm?.join(', ')} />
        </FormField>
        <FormField label={tr('Dingil sınırları (kg)', 'Axle limits (kg)', 'Achslasten (kg)')}>
          <input name="axles" placeholder="1700, 1900" defaultValue={value?.axleLimitsKg?.join(', ')} />
        </FormField>
        <FormField
          label={tr(
            'Hafif römork · ortak bağlantı belgesi',
            'Light trailer · shared coupling reference',
            'Leichtanhänger · gemeinsame Freigabe',
          )}
        >
          <input name="couplingRef" minLength={3} maxLength={80} defaultValue={value?.couplingRef} />
        </FormField>
        <FormField
          label={tr(
            'Çekme sınırı (motorlu araç, kg)',
            'Towing limit (motor vehicle, kg)',
            'Anhängelast (Zugfahrzeug, kg)',
          )}
        >
          <input name="maxTowKg" type="number" min="1" max="3500" defaultValue={value?.maxTowKg} />
        </FormField>
        <FormField label="Euro">
          <input name="euro" defaultValue={value?.euroClass} />
        </FormField>
        <FormField label="CO₂">
          <input name="co2" defaultValue={value?.co2Class} />
        </FormField>
        <FormField
          label={tr(
            'Diğer motor (maliyet hesaplanmaz)',
            'Other powertrain (unpriced)',
            'Sonstiger Antrieb (ohne Kalkulation)',
          )}
        >
          <select name="powertrain" defaultValue={value?.powertrain}>
            <option value="">—</option>
            <option value="PETROL">{tr('Benzin', 'Petrol', 'Benzin')}</option>
            <option value="HYBRID">{tr('Hibrit', 'Hybrid', 'Hybrid')}</option>
            <option value="OTHER">{tr('Diğer', 'Other', 'Sonstige')}</option>
          </select>
        </FormField>
        <FormField label={tr('Ekipman listesi', 'Equipment list', 'Ausstattungsliste')}>
          <input name="tools" defaultValue={value?.equipment.join(', ')} />
        </FormField>
      </div>
    </details>
  );
}
export function readCargo(f: FormData, prior?: Consignment) {
  const nums = (k: string) => (f.get(k) === '' ? NaN : Number(f.get(k)));
  const lines = f.getAll('line').map((v, i) => {
    const dim = ['x', 'y', 'z'].map((k) => Number(f.get(k + v)));
    return {
      ...prior?.lines[i],
      unit: f.get('unit' + v),
      palletStandard: f.get('standard' + v) || undefined,
      quantity: nums('q' + v),
      kg: nums('kg' + v),
      sizeMm: dim.some(Boolean) ? dim : undefined,
      rotate: f.has('rotate' + v),
      stackable: f.has('stack' + v),
    };
  });
  return lines.length
    ? {
        ...prior,
        lines,
        temperature: pair(f),
        loadingMetres: f.get('ldm') ? nums('ldm') : undefined,
        fragile: f.has('fragile'),
        highValue: f.has('highValue'),
        shared: f.has('shared'),
        body: f.get('body') || undefined,
        handling: list(f.get('handling')),
        segregation: f.get('segregation'),
        pickupMinutes: nums('loadTime'),
        deliveryMinutes: nums('dropTime'),
        quote: f.get('rate')
          ? { basis: f.get('basis'), rate: f.get('rate'), minimum: f.get('minimum') || undefined }
          : undefined,
      }
    : undefined;
}
export function CargoFields({ value }: { value?: Consignment }) {
  const { tr } = useMarketCopy();
  const [count, setCount] = useState(value?.lines.length ?? 0);
  return (
    <div className="ml-packages">
      <Button type="button" className="secondary" disabled={count >= 40} onClick={() => setCount(count + 1)}>
        + {tr('Paket satırı', 'Package line', 'Packstückzeile')}
      </Button>
      {!!count && (
        <>
          <Button type="button" className="secondary" onClick={() => setCount(count - 1)}>
            {tr('Son satırı sil', 'Remove last line', 'Letzte Zeile entfernen')}
          </Button>
          <p>
            {tr(
              'Satırların toplamı yük ağırlığıyla eşleşmeli. Paylaşım için LTL seçin.',
              'Match the declared weight. Select LTL to share space.',
              'Gesamtgewicht prüfen. Für geteilten Platz LTL wählen.',
            )}
          </p>
          {Array.from({ length: count }, (_, i) => {
            const l = value?.lines[i];
            return (
              <fieldset key={i} className="operations-form-grid">
                <legend>#{i + 1}</legend>
                <input type="hidden" name="line" value={i} />
                <FormField label={tr('Birim', 'Unit', 'Einheit')}>
                  <select name={'unit' + i} defaultValue={l?.unit}>
                    {piece.shape.unit.options.map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </FormField>
                <FormField label={tr('Adet', 'Quantity', 'Anzahl')}>
                  <input name={'q' + i} min="1" type="number" defaultValue={l?.quantity ?? 1} />
                </FormField>
                <FormField label={tr('Birim kg', 'kg per unit', 'kg je Einheit')}>
                  <input name={'kg' + i} type="number" step="any" defaultValue={l?.kg} />
                </FormField>
                {['x', 'y', 'z'].map((v, n) => (
                  <FormField
                    key={v}
                    label={
                      [
                        tr('Boy', 'Length', 'Länge'),
                        tr('En', 'Width', 'Breite'),
                        tr('Yükseklik', 'Height', 'Höhe'),
                      ][n] + ' (mm)'
                    }
                  >
                    <input name={v + i} type="number" min="1" defaultValue={l?.sizeMm?.[n]} />
                  </FormField>
                ))}
                <FormField label={tr('Palet standardı', 'Pallet standard', 'Palettenstandard')}>
                  <input name={'standard' + i} defaultValue={l?.palletStandard} />
                </FormField>
                <label>
                  <input type="checkbox" name={'rotate' + i} defaultChecked={l?.rotate} />{' '}
                  {tr('Döndürülebilir', 'Rotation allowed', 'Drehbar')}
                </label>
                <label>
                  <input type="checkbox" name={'stack' + i} defaultChecked={l?.stackable} />{' '}
                  {tr('İstiflenebilir', 'Stackable', 'Stapelbar')}
                </label>
              </fieldset>
            );
          })}
          <div className="operations-form-grid">
            <FormField label={tr('Kasa', 'Body', 'Aufbau')}>
              <select name="body" defaultValue={value?.body}>
                <BodyOptions />
              </select>
            </FormField>
            <FormField label={tr('Ayırma', 'Segregation', 'Trennung')}>
              <select name="segregation" defaultValue={value?.segregation}>
                <option>GENERAL</option>
                <option>FOOD</option>
                <option>CHEMICAL</option>
              </select>
            </FormField>
            <FormField label={tr('Donanım', 'Handling equipment', 'Ladehilfen')}>
              <input name="handling" defaultValue={value?.handling.join(', ')} />
            </FormField>
            <FormField label={tr('Yükleme (dk)', 'Pickup (min)', 'Beladen (min)')}>
              <input name="loadTime" type="number" min="0" defaultValue={value?.pickupMinutes} />
            </FormField>
            <FormField label={tr('İndirme (dk)', 'Delivery (min)', 'Entladen (min)')}>
              <input name="dropTime" type="number" min="0" defaultValue={value?.deliveryMinutes} />
            </FormField>
            <FormField label={tr('Fiyat temeli', 'Quote basis', 'Preisgrundlage')}>
              <select name="basis" defaultValue={value?.quote?.basis}>
                <option>SHIPMENT</option>
                <option>KG</option>
                <option>PALLET</option>
                <option>M3</option>
                <option>LDM</option>
              </select>
            </FormField>
            <FormField label={tr('Birim fiyat', 'Unit price', 'Einzelpreis')}>
              <input name="rate" type="number" step="any" defaultValue={value?.quote?.rate} />
            </FormField>
            <FormField label={tr('Minimum', 'Minimum', 'Mindestpreis')}>
              <input name="minimum" type="number" step="any" defaultValue={value?.quote?.minimum} />
            </FormField>
          </div>
          <details>
            <summary>{tr('Ek gereksinimler', 'Additional requirements', 'Weitere Anforderungen')}</summary>
            <div className="operations-form-grid">
              <Thermal range={value?.temperature} />
              <FormField label={tr('Yükleme metresi', 'Loading metres', 'Lademeter')}>
                <input
                  name="ldm"
                  type="number"
                  step="any"
                  min="0.001"
                  max="50"
                  defaultValue={value?.loadingMetres}
                />
              </FormField>
              <label>
                <input type="checkbox" name="fragile" defaultChecked={value?.fragile} />
                {tr('Kırılabilir', 'Fragile', 'Zerbrechlich')}
              </label>
              <label>
                <input type="checkbox" name="highValue" defaultChecked={value?.highValue} />
                {tr('Değerli', 'High value', 'Wertgut')}
              </label>
            </div>
          </details>
          <label>
            <input type="checkbox" name="shared" defaultChecked={value?.shared} />{' '}
            {tr('Alan paylaşımına izin ver', 'Allow shared capacity', 'Geteilte Kapazität erlauben')}
          </label>
        </>
      )}
    </div>
  );
}
