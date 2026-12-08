'use client';

import { useId, useMemo } from 'react';
import { organizationProfileInput } from '@freightos/contracts';
import { useAccountLocale } from './i18n';

type Region = 'country' | 'currency' | 'timeZone';
const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const countryCodes = Array.from(letters, first => Array.from(letters, second => first + second)).flat()
  .filter(code => organizationProfileInput.shape.country.safeParse(code).success);

export function RegionalField({ name, label, initial, optional = false, fieldName = name }: {
  name: Region; label: string; initial: string; optional?: boolean; fieldName?: string;
}) {
  const id = useId();
  const { locale } = useAccountLocale();
  const options = useMemo(() => {
    const values = name === 'country' ? countryCodes : Intl.supportedValuesOf(name);
    const display = name === 'timeZone' ? null : new Intl.DisplayNames(locale, { type: name === 'country' ? 'region' : 'currency' });
    const codes = new Set(name === 'timeZone' ? ['UTC', ...values] : values);
    if (initial) codes.add(initial);
    return [...codes].map(code => ({ code, text: display?.of(code) ?? code.replaceAll('_', ' ') }))
      .sort((a, b) => a.text.localeCompare(b.text, locale));
  }, [initial, locale, name]);

  function validate(input: HTMLInputElement) {
    const code = name === 'timeZone' ? input.value.trim() : input.value.trim().toUpperCase();
    const matching = options.find(option => option.text.toLocaleLowerCase(locale) === code.toLocaleLowerCase(locale));
    if (matching) input.value = matching.code;
  }

  return <div className="regional-field">
    <label htmlFor={id}>{label}</label>
    <input id={id} name={fieldName} list={id + '-values'} required={!optional} defaultValue={initial}
      maxLength={80} onBlur={event => validate(event.currentTarget)} spellCheck={false} />
    <datalist id={id + '-values'}>
      {options.map(({ code, text }) => <option value={code} key={code}>{text}</option>)}
    </datalist>
  </div>;
}
