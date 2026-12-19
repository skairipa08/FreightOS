'use client';

import { useI18n } from './i18n-provider';
import { normalizeLocale } from '@/lib/i18n';

export function LanguageSwitcher({ className }: { className?: string }) {
  const { locale, setLocale, t } = useI18n();
  return (
    <select
      aria-label={t.common.languageLabel}
      className={className}
      value={locale}
      onChange={(event) => setLocale(normalizeLocale(event.target.value))}
    >
      <option value="tr">{t.common.languageTr}</option>
      <option value="en">{t.common.languageEn}</option>
    </select>
  );
}
