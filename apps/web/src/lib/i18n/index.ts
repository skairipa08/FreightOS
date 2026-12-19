import { trMessages, type Messages } from './tr';
import { enMessages } from './en';
import type { DeepPartial, Locale } from './types';

export type { Locale, Messages };

export const DEFAULT_LOCALE: Locale = 'tr';
export const LOCALE_STORAGE_KEY = 'freightos-language';
export const LOCALE_COOKIE_NAME = 'freightos-language';

export function normalizeLocale(value: unknown): Locale {
  if (typeof value === 'string' && value.toLowerCase().startsWith('en')) {
    return 'en';
  }
  return DEFAULT_LOCALE;
}

export function getIntlLocale(locale: Locale): string {
  return locale === 'en' ? 'en-DE' : 'tr-TR';
}

function mergeWithFallback<T>(base: T, override: DeepPartial<T> | undefined): T {
  if (!override || typeof override !== 'object' || Array.isArray(override)) {
    return base;
  }
  if (!base || typeof base !== 'object' || Array.isArray(base)) {
    return (override as T) ?? base;
  }
  const result = { ...base } as Record<string, unknown>;
  const baseObj = base as Record<string, unknown>;
  const overrideObj = override as Record<string, unknown>;
  for (const key of Object.keys(overrideObj)) {
    const nextValue = overrideObj[key];
    if (nextValue === undefined || nextValue === null || nextValue === '') {
      continue;
    }
    const baseValue = baseObj[key];
    if (Array.isArray(baseValue) && Array.isArray(nextValue)) {
      result[key] = nextValue;
    } else if (baseValue && typeof baseValue === 'object' && typeof nextValue === 'object') {
      result[key] = mergeWithFallback(baseValue, nextValue as DeepPartial<typeof baseValue>);
    } else {
      result[key] = nextValue;
    }
  }
  return result as T;
}

const enMerged: Messages = mergeWithFallback(trMessages, enMessages);

export function getMessages(locale: Locale): Messages {
  return locale === 'en' ? enMerged : trMessages;
}

export function formatTemplate(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_match, key: string) =>
    key in values ? String(values[key]) : `{${key}}`,
  );
}

export function formatCurrency(
  amount: number,
  locale: Locale,
  currency = 'EUR',
  maximumFractionDigits = 0,
): string {
  return new Intl.NumberFormat(getIntlLocale(locale), {
    style: 'currency',
    currency,
    maximumFractionDigits,
  }).format(amount);
}

export function formatNumber(value: number, locale: Locale): string {
  return new Intl.NumberFormat(getIntlLocale(locale)).format(value);
}

export function formatRateAmount(amount: string, currency: string, locale: Locale): string {
  const numeric = Number(amount);
  if (Number.isFinite(numeric)) {
    try {
      return new Intl.NumberFormat(getIntlLocale(locale), {
        style: 'currency',
        currency,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(numeric);
    } catch {
      return `${numeric.toLocaleString(getIntlLocale(locale), { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
    }
  }
  return `${locale === 'tr' ? amount.replace('.', ',') : amount} ${currency}`;
}

export function formatDate(value: string, locale: Locale): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const parsed = new Date(`${value}T00:00:00Z`);
    if (!Number.isNaN(parsed.getTime())) {
      return new Intl.DateTimeFormat(getIntlLocale(locale), {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      }).format(parsed);
    }
  }
  return value;
}
