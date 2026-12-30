import { CargoFields,readCargo } from './cargo-fields';
import { useState, type FormEvent, type ReactNode } from 'react';
import { financeCurrency, marketTerms, trailerKind, vehicleTypeSchema, type Freight, type MarketTerms } from '@freightos/contracts';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { RegionalField } from '@/features/accounts/regional-field';
import { useMarketCopy } from './marketplace-copy';
import { organizationInstant, organizationLocalTime } from './operations-time';
import { formNumber, formText } from './operations-ui';
import { MARKETPLACE_DEMO_PRESETS, type MarketplaceDemoListingPreset } from '../demo-workspace/fleet-marketplace-presets';

export function MarketListingEditor({ initial, freight, timeZone, recipients, title, busy, error, save, demo }: {
  initial?: Partial<MarketTerms>; freight?: Freight; timeZone: string; recipients?: { id: string; name: string }[];
  title: string; busy: boolean; error: Error | null; save: (terms: MarketTerms, recipientId?: string) => void; demo?: boolean;
}) {
  const { t, tr, term, errorText } = useMarketCopy();
  const [step, setStep] = useState(0);
  const [invalid, setInvalid] = useState(false);
  const [preset, setPreset] = useState<MarketplaceDemoListingPreset | null>(null);
  const start = preset ? { ...initial, ...preset } : (initial ?? {});
  const selectedCurrency = financeCurrency.safeParse(start.currency ?? freight?.currency);
  const groups = [
    tr('Güzergâh ve zaman', 'Route and schedule', 'Strecke und Zeitfenster'),
    tr('Yük ve araç', 'Cargo and vehicle', 'Fracht und Fahrzeug'),
    tr('Ticari şartlar ve paylaşım', 'Commercial terms and sharing', 'Konditionen und Freigabe'),
  ];

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = (field: string) => formText(form, field);
    const number = (field: string) => formNumber(form, field);
    const instant = (field: string) => organizationInstant(value(field), timeZone);
    if (step === 0) {
      const fields = marketTerms.shape;
      const pickup = fields.pickup.safeParse({ start: instant('pickupStart'), end: instant('pickupEnd') });
      const delivery = fields.delivery.safeParse({ start: instant('deliveryStart'), end: instant('deliveryEnd') });
      const deadline = fields.deadline.safeParse(instant('deadline'));
      const valid = fields.title.safeParse(value('title')).success &&
        fields.originCity.safeParse(value('originCity')).success && fields.destinationCity.safeParse(value('destinationCity')).success &&
        fields.originCountry.safeParse(value('originCountry').toUpperCase()).success &&
        fields.destinationCountry.safeParse(value('destinationCountry').toUpperCase()).success &&
        pickup.success && delivery.success && deadline.success &&
        Date.parse(deadline.data) <= Date.parse(pickup.data.start) && Date.parse(pickup.data.end) < Date.parse(delivery.data.start);
      setInvalid(!valid);
      if (valid) setStep(1);
      return;
    }
    if (step === 1) {
      const fields = marketTerms.shape;
      const valid = fields.category.safeParse(value('category')).success && fields.description.safeParse(value('description')).success &&
        fields.weightKg.safeParse(number('weightKg')).success;
      setInvalid(!valid);
      if (valid) setStep(2);
      return;
    }
    const parsed = marketTerms.safeParse({
      title: value('title'), originCountry: value('originCountry').toUpperCase(), originCity: value('originCity'),
      destinationCountry: value('destinationCountry').toUpperCase(), destinationCity: value('destinationCity'),
      ...(value('borderCrossing').trim() && { borderCrossing: value('borderCrossing') }),
      pickup: { start: instant('pickupStart'), end: instant('pickupEnd') }, delivery: { start: instant('deliveryStart'), end: instant('deliveryEnd') },
      shipment:readCargo(form,start.shipment),
      weightKg: number('weightKg'), volumeM3: number('volumeM3'), pallets: number('pallets'), temperatureC: number('temperatureC'),
      category: value('category'), description: value('description'), mode: value('mode'), vehicleType: value('vehicleType') || null,
      trailerKind: value('trailerKind') || null, adr: value('adr') ? value('adr') === 'yes' : null, equipment: value('equipment') || null,
      price: value('price').replace(',', '.') || null, currency: value('currency'), taxBasis: value('taxBasis'),
      paymentDays: number('paymentDays'), conditions: value('conditions') || null, deadline: instant('deadline'),
      originAddress: value('originAddress') || null, destinationAddress: value('destinationAddress') || null,
      contact: value('contact') || null, privateNote: value('privateNote') || null,
    });
    setInvalid(!parsed.success);
    if (parsed.success) save(parsed.data, value('recipient') || undefined);
  }

  const date = (name: string, label: string, value?: string) => <FormField label={label}>
    <input required={step === 0} name={name} type="datetime-local" defaultValue={value ? organizationLocalTime(value, timeZone) : ''} />
  </FormField>;
  const field = (name: string, label: string, value?: string | number | null, props: React.ComponentProps<'input'> = {}) =>
    <FormField label={label}><input name={name} defaultValue={value ?? ''} {...props} /></FormField>;
  const select = (name: string, label: string, value: string | null | undefined, options: ReactNode) =>
    <FormField label={label}><select name={name} defaultValue={value ?? ''}>{options}</select></FormField>;

  return <form key={preset?.id ?? 'default'} className="private-form market-editor" onSubmit={submit}>
    <h3>{title}</h3>
    {demo && !initial && (
      <details style={{ marginBottom: 10 }}>
        <summary style={{ cursor: 'pointer', fontSize: '0.85rem', fontWeight: 600 }}>
          {tr('Hazır ilan şablonları (L1–L8 · sentetik demo)', 'Quick listing presets (L1–L8 · synthetic demo)', 'Inserat-Vorlagen (L1–L8 · synthetisch)')}
        </summary>
        <div className="private-actions" style={{ marginTop: 8 }}>
          {MARKETPLACE_DEMO_PRESETS.map(item => (
            <Button
              key={item.id}
              type="button"
              className="secondary"
              aria-pressed={preset?.id === item.id}
              onClick={() => {
                setPreset(item);
                setInvalid(false);
                setStep(0);
              }}
            >
              {item.code} · {tr(item.labelTr, item.labelEn, item.labelEn)}
            </Button>
          ))}
        </div>
      </details>
    )}
    <ol className="market-steps">{groups.map((label, index) => <li key={label} aria-current={step === index ? 'step' : undefined}>{label}</li>)}</ol>
    <fieldset hidden={step !== 0} className="finance-fields">
      <legend>{groups[0]} · {timeZone}</legend>
      {field('title', tr('İlan başlığı', 'Listing title', 'Titel des Inserats'), start.title ?? freight?.cargo, { required: step === 0, maxLength: 120 })}
      <RegionalField name="country" fieldName="originCountry" label={tr('Çıkış ülkesi', 'Origin country', 'Startland')}
        initial={start.originCountry ?? freight?.originCountry ?? ''} optional={step !== 0} />
      {field('originCity', tr('Çıkış şehri', 'Origin city', 'Startort'), start.originCity ?? freight?.originCity, { required: step === 0, maxLength: 120 })}
      <RegionalField name="country" fieldName="destinationCountry" label={tr('Varış ülkesi', 'Destination country', 'Zielland')}
        initial={start.destinationCountry ?? freight?.destinationCountry ?? ''} optional={step !== 0} />
      {field('destinationCity', tr('Varış şehri', 'Destination city', 'Zielort'), start.destinationCity ?? freight?.destinationCity, { required: step === 0, maxLength: 120 })}
      {field('borderCrossing', tr('Planlanan sınır geçişi (ilanda görünür)', 'Planned border crossing (visible in listing)', 'Geplanter Grenzübergang (im Inserat sichtbar)'), start.borderCrossing, { maxLength: 120 })}
      {date('pickupStart', tr('Yükleme başlangıcı', 'Pickup from', 'Abholung ab'), start.pickup?.start)}
      {date('pickupEnd', tr('Yükleme bitişi', 'Pickup until', 'Abholung bis'), start.pickup?.end)}
      {date('deliveryStart', tr('Teslim başlangıcı', 'Delivery from', 'Zustellung ab'), start.delivery?.start)}
      {date('deliveryEnd', tr('Teslim bitişi', 'Delivery until', 'Zustellung bis'), start.delivery?.end)}
      {date('deadline', tr('Son teklif zamanı', 'Bid deadline', 'Angebotsfrist'), start.deadline)}
    </fieldset>
    <fieldset hidden={step !== 1} className="finance-fields">
      <legend>{groups[1]}</legend>
      {field('category', tr('Yük kategorisi', 'Cargo category', 'Frachtkategorie'), start.category, { required: step === 1, maxLength: 80 })}
      {field('description', tr('Açıklama', 'Description', 'Beschreibung'), start.description, { required: step === 1, maxLength: 600 })}
      {field('weightKg', tr('Ağırlık (kg)', 'Weight (kg)', 'Gewicht (kg)'), start.weightKg ?? freight?.weightKg, { required: step === 1, type: 'number', min: 1, max: 100000 })}
      {field('volumeM3', tr('Hacim (m³)', 'Volume (m³)', 'Volumen (m³)'), start.volumeM3, { type: 'number', min: 0.01, max: 500, step: 'any' })}
      {field('pallets', tr('Palet', 'Pallets', 'Paletten'), start.pallets, { type: 'number', min: 1, max: 150 })}
      {select('mode', tr('Yük tipi', 'Load type', 'Ladungsart'), start.mode ?? 'FTL', <><option>FTL</option><option>LTL</option></>)}
      {select('vehicleType', tr('Araç tipi', 'Vehicle type', 'Fahrzeugtyp'), start.vehicleType, <><option value="">—</option>
        {vehicleTypeSchema.options.filter(code => code !== 'TRAILER').map(code => <option key={code} value={code}>{term(code)}</option>)}</>)}
      {select('trailerKind', tr('Dorse tipi', 'Trailer type', 'Aufliegertyp'), start.trailerKind, <><option value="">—</option>
        {trailerKind.options.map(code => <option key={code} value={code}>{term(code)}</option>)}</>)}
      {field('temperatureC', tr('Sıcaklık (°C)', 'Temperature (°C)', 'Temperatur (°C)'), start.temperatureC, { type: 'number', min: -100, max: 100, step: 'any' })}
      {select('adr', 'ADR', start.adr == null ? '' : start.adr ? 'yes' : 'no', <><option value="">—</option>
        <option value="yes">{tr('Evet', 'Yes', 'Ja')}</option><option value="no">{tr('Hayır', 'No', 'Nein')}</option></>)}
      <CargoFields value={start.shipment}/>
      {field('equipment', tr('Ekipman', 'Equipment', 'Ausrüstung'), start.equipment, { maxLength: 80 })}
    </fieldset>
    <fieldset hidden={step !== 2} className="finance-fields">
      <legend>{groups[2]}</legend>
      {field('price', tr('Yayımlanan fiyat', 'Published price', 'Veröffentlichter Preis'), start.price ?? freight?.rateAmount, { inputMode: 'decimal' })}
      {select('currency', tr('Para birimi', 'Currency', 'Währung'), selectedCurrency.data ?? 'EUR',
        financeCurrency.options.map(code => <option key={code}>{code}</option>))}
      {select('taxBasis', tr('Vergi matrahı', 'Tax basis', 'Steuerbasis'), start.taxBasis ?? 'NET',
        ['NET', 'GROSS'].map(code => <option key={code} value={code}>{term(code)}</option>))}
      {field('paymentDays', tr('Vade (gün)', 'Payment terms (days)', 'Zahlungsziel (Tage)'), start.paymentDays, { type: 'number', min: 0, max: 365 })}
      {field('conditions', tr('Ticari şartlar', 'Commercial terms', 'Geschäftsbedingungen'), start.conditions, { maxLength: 800 })}
      {recipients && select('recipient', tr('Paylaşım', 'Visibility', 'Sichtbarkeit'), '', <><option value="">{demo
        ? tr('Demo pazaryeri', 'Demo marketplace', 'Demo-Marktplatz') : tr('Pilot pazaryeri', 'Pilot marketplace', 'Pilotmarktplatz')}</option>
        {recipients.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</>)}
      {field('originAddress', tr('Özel yükleme adresi', 'Private pickup address', 'Private Abholadresse'), start.originAddress, { maxLength: 240 })}
      {field('destinationAddress', tr('Özel teslim adresi', 'Private delivery address', 'Private Zustelladresse'), start.destinationAddress, { maxLength: 240 })}
      {field('contact', tr('Özel irtibat', 'Private contact', 'Privater Kontakt'), start.contact, { maxLength: 240 })}
      {field('privateNote', tr('Şirket içi not', 'Internal note', 'Interne Notiz'), start.privateNote, { maxLength: 600 })}
    </fieldset>
    {invalid && <p role="alert">{tr('Zorunlu alanları, tarih sırasını ve fiyatı kontrol edin.', 'Check required fields, date order and price.', 'Prüfen Sie Pflichtfelder, Datumsreihenfolge und Preis.')}</p>}
    {error && <p role="alert">{errorText(error)}</p>}
    <div className="private-actions">
      {step > 0 && <Button className="secondary" disabled={busy} onClick={() => { setInvalid(false); setStep(step - 1); }}>{t.previous}</Button>}
      <Button type="submit" disabled={busy}>{step < groups.length - 1 ? t.next : t.save}</Button>
    </div>
  </form>;
}
