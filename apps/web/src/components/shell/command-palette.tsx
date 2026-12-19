'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Search, ArrowUpRight } from 'lucide-react';
import { appNav } from '@/lib/demo';
import { Dialog } from '@/components/ui/dialog';
import { useI18n } from '@/components/i18n-provider';

export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
}) {
  const router = useRouter();
  const { t, locale } = useI18n();
  const [query, setQuery] = useState('');
  const navLabels = t.nav as Record<string, string>;
  const lowered = query.toLocaleLowerCase(locale === 'tr' ? 'tr-TR' : 'en-GB');

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t.workspace.searchPagesAria}>
      <div className="palette-search">
        <Search size={19} />
        <input
          autoFocus
          aria-label={t.workspace.searchPagesAria}
          placeholder={t.workspace.searchPagesPlaceholder}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      {appNav
        .filter(([key, fallbackLabel]) => {
          const localized = navLabels[key] || fallbackLabel;
          return `${key} ${fallbackLabel} ${localized}`
            .toLocaleLowerCase(locale === 'tr' ? 'tr-TR' : 'en-GB')
            .includes(lowered);
        })
        .slice(0, 7)
        .map(([key, fallbackLabel]) => (
          <button
            className="palette-result"
            key={key}
            onClick={() => {
              router.push(`/app/${key}`);
              onOpenChange(false);
              setQuery('');
            }}
          >
            {navLabels[key] || fallbackLabel}
            <ArrowUpRight size={15} />
          </button>
        ))}
    </Dialog>
  );
}
