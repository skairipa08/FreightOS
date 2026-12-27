'use client';

import { useState } from 'react';
import { ArrowUpRight, Search } from 'lucide-react';
import { Dialog } from '@/components/ui/dialog';
import { useAccountLocale } from '@/features/accounts/i18n';

const emptyLabels = {
  tr: 'Eşleşen sayfa bulunamadı.',
  en: 'No matching pages.',
  de: 'Keine passenden Seiten.',
} as const;

export function CommandPalette({ title, closeLabel, pages, onClose }: {
  title: string; closeLabel: string; pages: { id: string; label: string; open: () => void }[]; onClose: () => void;
}) {
  const { locale } = useAccountLocale();
  const [search, setSearch] = useState('');
  const query = search.trim().toLocaleLowerCase(locale);
  const matches = pages.filter(page => page.label.toLocaleLowerCase(locale).includes(query)).slice(0, 7);
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }} title={title} closeLabel={closeLabel}
    className="private-workspace private-dialog workspace-palette">
    <div className="palette-search"><Search size={18} aria-hidden="true" />
      <input type="search" aria-label={title} placeholder={title} value={search} onChange={event => setSearch(event.target.value)} />
    </div>
    {matches.length > 0 ? matches.map(page => <button type="button" key={page.id} onClick={() => { onClose(); page.open(); }}>
      {page.label}<ArrowUpRight size={15} aria-hidden="true" />
    </button>) : <p className="palette-empty" role="status" style={{ padding: '12px 14px', fontSize: 13, color: 'var(--fos-text-muted)', margin: 0 }}>{emptyLabels[locale]}</p>}
  </Dialog>;
}
