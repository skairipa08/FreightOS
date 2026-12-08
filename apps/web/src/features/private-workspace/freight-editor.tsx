import { freightInputSchema, type Freight, type FreightInput } from '@freightos/contracts';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { ApiError } from './api-client';

const fields = {
  originCity: 'Yükleme şehri', originCountry: 'Yükleme ülkesi', destinationCity: 'Teslimat şehri',
  destinationCountry: 'Teslimat ülkesi', cargo: 'Yük açıklaması', pickupDate: 'Yükleme tarihi',
  weightKg: 'Ağırlık (kg)', distanceKm: 'Mesafe (km)', rateAmount: 'Navlun tutarı', currency: 'Para birimi',
} satisfies Record<keyof FreightInput, string>;

export function FreightEditor({ listing, save, cancel, pending, error }: {
  listing?: Freight; save: (input: FreightInput) => void; cancel: () => void; pending: boolean; error: Error | null;
}) {
  const [validation, setValidation] = useState('');
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const value = (name: keyof FreightInput) => String(data.get(name) ?? '').trim();
    const distance = value('distanceKm');
    const parsed = freightInputSchema.safeParse({
      originCity: value('originCity'), originCountry: value('originCountry').toUpperCase(),
      destinationCity: value('destinationCity'), destinationCountry: value('destinationCountry').toUpperCase(),
      cargo: value('cargo'), pickupDate: value('pickupDate'), weightKg: Number(value('weightKg')),
      distanceKm: distance ? Number(distance) : undefined, rateAmount: value('rateAmount').replace(',', '.'),
      currency: value('currency').toUpperCase(),
    });
    if (!parsed.success) {
      const invalid = parsed.error.issues.map(issue => fields[issue.path[0] as keyof FreightInput]).filter(Boolean);
      setValidation('Bu alanları kontrol edin: ' + [...new Set(invalid)].join(', '));
      return;
    }
    setValidation('');
    save(parsed.data);
  }
  const apiDetails = error instanceof ApiError && error.fields?.filter(field => field in fields)
    .map(field => fields[field as keyof FreightInput]).join(', ');
  return (
    <form className="private-panel" aria-label={listing ? 'Yük kaydını düzenle' : 'Yeni yük kaydı'} onSubmit={submit}>
      <h2>{listing ? 'Yük kaydını düzenle' : 'Yeni yük kaydı'}</h2>
      <div className="private-fields">
        <label>{fields.originCity}<input name="originCity" required maxLength={120} defaultValue={listing?.originCity} /></label>
        <label>{fields.originCountry}<input name="originCountry" required minLength={2} maxLength={2} placeholder="DE" defaultValue={listing?.originCountry} /></label>
        <label>{fields.destinationCity}<input name="destinationCity" required maxLength={120} defaultValue={listing?.destinationCity} /></label>
        <label>{fields.destinationCountry}<input name="destinationCountry" required minLength={2} maxLength={2} placeholder="NL" defaultValue={listing?.destinationCountry} /></label>
        <label>{fields.cargo}<input name="cargo" required maxLength={120} defaultValue={listing?.cargo} /></label>
        <label>{fields.pickupDate}<input name="pickupDate" required type="date" defaultValue={listing?.pickupDate} /></label>
        <label>{fields.weightKg}<input name="weightKg" required type="number" min={1} max={100000} defaultValue={listing?.weightKg} /></label>
        <label>{fields.distanceKm}<input name="distanceKm" type="number" min={1} max={25000} defaultValue={listing?.distanceKm ?? ''} /></label>
        <label>{fields.rateAmount}<input name="rateAmount" required inputMode="decimal" placeholder="1250,00" maxLength={12} defaultValue={listing?.rateAmount} /></label>
        <label>{fields.currency}<input name="currency" required minLength={3} maxLength={3} defaultValue={listing?.currency ?? 'EUR'} /></label>
      </div>
      {validation && <p role="alert">{validation}</p>}
      {error && <p role="alert">{error.message}{apiDetails ? ' ' + apiDetails : ''}</p>}
      <div className="private-actions">
        <Button type="submit" disabled={pending}>{pending ? 'Kaydediliyor…' : 'Kaydet'}</Button>
        <Button type="button" className="secondary" onClick={cancel} disabled={pending}>Vazgeç</Button>
      </div>
    </form>
  );
}
