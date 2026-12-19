'use client';

import { useState } from 'react';
import type { Freight } from '@/lib/demo';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/components/i18n-provider';

const FIELD_KEYS = ['origin', 'destination', 'cargo', 'weight', 'date', 'price'] as const;

export function ListingForm({
  initial,
  close,
  save,
}: {
  initial: Freight | null;
  close: () => void;
  save: (item: Freight) => void;
}) {
  const { t, locale } = useI18n();
  const [error, setError] = useState('');

  return (
    <Dialog open onOpenChange={(open) => { if (!open) close(); }} title={t.form.dialogTitle} drawer>
      <span className="section-index">{t.form.sectionIndex}</span>
      <h2>{initial ? t.form.editTitle : t.form.newTitle}</h2>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const origin = String(data.get('origin')).trim();
          const destination = String(data.get('destination')).trim();
          const cargo = String(data.get('cargo')).trim();
          const price = Number(data.get('price'));
          if (!origin || !destination || !cargo || !Number.isFinite(price) || price <= 0) {
            setError(t.form.validationError);
            return;
          }
          save({
            id: initial?.id || `FR-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
            origin,
            destination,
            cargo,
            weight: String(data.get('weight')).trim() || '—',
            date: String(data.get('date')).trim() || 'TBD',
            price,
            status: initial?.status || 'Open',
          });
        }}
      >
        {FIELD_KEYS.map((name) => {
          const label = t.form.fields[name];
          return (
            <label className="field-label" key={name}>
              {label.toLocaleUpperCase(locale === 'tr' ? 'tr-TR' : 'en-GB')}
              <input
                name={name}
                type={name === 'price' ? 'number' : 'text'}
                min={name === 'price' ? 1 : undefined}
                defaultValue={initial?.[name] || ''}
                placeholder={label}
                required={['origin', 'destination', 'cargo', 'price'].includes(name)}
              />
            </label>
          );
        })}
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <Button type="submit">{initial ? t.form.saveChanges : t.form.createDemo}</Button>
      </form>
    </Dialog>
  );
}
