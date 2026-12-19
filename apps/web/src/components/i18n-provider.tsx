'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE_NAME,
  LOCALE_STORAGE_KEY,
  formatCurrency as formatCurrencyImpl,
  formatDate as formatDateImpl,
  formatNumber as formatNumberImpl,
  formatRateAmount as formatRateAmountImpl,
  formatTemplate,
  getIntlLocale,
  getMessages,
  normalizeLocale,
  type Locale,
  type Messages,
} from '@/lib/i18n';

interface I18nContextValue {
  locale: Locale;
  intlLocale: string;
  t: Messages;
  setLocale: (next: Locale) => void;
  formatCurrency: (amount: number, currency?: string, maximumFractionDigits?: number) => string;
  formatNumber: (value: number) => string;
  formatRateAmount: (amount: string, currency: string) => string;
  formatDate: (value: string) => string;
  interpolate: (template: string, values: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);
const localeListeners = new Set<() => void>();

function readClientLocale(): Locale {
  if (typeof window === 'undefined') return DEFAULT_LOCALE;
  try {
    const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (stored) return normalizeLocale(stored);
  } catch {
    // ignore storage access errors
  }
  try {
    const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${LOCALE_COOKIE_NAME}=([^;]+)`));
    if (match?.[1]) return normalizeLocale(decodeURIComponent(match[1]));
  } catch {
    // ignore cookie access errors
  }
  return DEFAULT_LOCALE;
}

function subscribeLocale(callback: () => void): () => void {
  localeListeners.add(callback);
  const handleStorage = (event: StorageEvent) => {
    if (event.key === LOCALE_STORAGE_KEY) callback();
  };
  window.addEventListener('storage', handleStorage);
  return () => {
    localeListeners.delete(callback);
    window.removeEventListener('storage', handleStorage);
  };
}

function persistClientLocale(locale: Locale): void {
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // ignore storage access errors
  }
  try {
    document.cookie = `${LOCALE_COOKIE_NAME}=${locale}; path=/; max-age=31536000; SameSite=Lax`;
  } catch {
    // ignore cookie access errors
  }
  localeListeners.forEach((listener) => listener());
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const locale = useSyncExternalStore(
    subscribeLocale,
    readClientLocale,
    () => DEFAULT_LOCALE,
  );

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    const normalized = normalizeLocale(next);
    persistClientLocale(normalized);
    document.documentElement.lang = normalized;
  }, []);

  const value = useMemo<I18nContextValue>(() => {
    const t = getMessages(locale);
    return {
      locale,
      intlLocale: getIntlLocale(locale),
      t,
      setLocale,
      formatCurrency: (amount, currency = 'EUR', maximumFractionDigits = 0) =>
        formatCurrencyImpl(amount, locale, currency, maximumFractionDigits),
      formatNumber: (num) => formatNumberImpl(num, locale),
      formatRateAmount: (amount, currency) => formatRateAmountImpl(amount, currency, locale),
      formatDate: (dateValue) => formatDateImpl(dateValue, locale),
      interpolate: formatTemplate,
    };
  }, [locale, setLocale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const context = useContext(I18nContext);
  if (!context) {
    throw new Error('useI18n must be used within I18nProvider');
  }
  return context;
}
