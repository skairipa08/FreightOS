import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { useFinanceCopy } from './finance-copy';

export function FinanceSelect({ name, label, children, required, defaultValue }: {
  name: string; label: string; children: ReactNode; required?: boolean; defaultValue?: string;
}) {
  return <FormField label={label}><select name={name} required={required} defaultValue={defaultValue}>{children}</select></FormField>;
}

export function DecimalField({ name, caption, required, defaultValue }: { name: string; caption: string; required?: boolean; defaultValue?: string }) {
  return <FormField label={caption}><input name={name} inputMode="decimal" autoComplete="off" required={required} maxLength={15} defaultValue={defaultValue} /></FormField>;
}

export function OptionalRecord() {
  const { label } = useFinanceCopy();
  return <option value="">{label('none')}</option>;
}

export function FinanceError({ error }: { error?: unknown }) {
  const { errorText } = useFinanceCopy();
  return error ? <p role="alert" className="finance-notice">{errorText(error)}</p> : null;
}

export function PrimarySubmit({ text, busy }: { text: string; busy: boolean }) {
  const { t } = useFinanceCopy();
  return <Button type="submit" disabled={busy}>{busy ? t.loading : text}</Button>;
}

export function amountField(form: FormData, name: string) {
  const value = String(form.get(name) ?? '').trim().replace(',', '.');
  return value || undefined;
}

export function percentField(form: FormData, name: string) {
  const value = amountField(form, name);
  if (value === undefined || !/^\d{1,3}(?:\.\d{1,4})?$/.test(value)) return value === undefined ? undefined : 'invalid';
  const [whole, fraction = ''] = value.split('.');
  const left = whole.padStart(3, '0');
  return String(Number(left.slice(0, -2))) + '.' + left.slice(-2) + fraction;
}

export function today() {
  const parts = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  return ['year', 'month', 'day'].map(key => parts.find(part => part.type === key)?.value).join('-');
}

export function openFinance(kind: 'financeFreight' | 'financeTrip', id: string) {
  const params = new URLSearchParams(window.location.search);
  params.set('view', 'finance');
  params.delete('financeFreight');
  params.delete('financeTrip');
  params.set(kind, id);
  const pathname = window.location.pathname;
  window.history.pushState(null, '', (pathname.startsWith('/app/') ? '/app/finance' : pathname) + '?' + params.toString());
}
