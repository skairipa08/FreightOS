'use client';

import { useState } from 'react';
import { ArrowUpRight, Search } from 'lucide-react';
import { Dialog } from '@/components/ui/dialog';

export function CommandPalette({ title, closeLabel, pages, onClose }: {
  title: string; closeLabel: string; pages: { id: string; label: string; open: () => void }[]; onClose: () => void;
}) {
  const [search, setSearch] = useState('');
  const query = search.trim().toLocaleLowerCase();
  const matches = pages.filter(page => page.label.toLocaleLowerCase().includes(query)).slice(0, 7);
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }} title={title} closeLabel={closeLabel}
    className="private-workspace private-dialog workspace-palette">
    <div className="palette-search"><Search size={18} aria-hidden="true" />
      <input type="search" aria-label={title} placeholder={title} value={search} onChange={event => setSearch(event.target.value)} />
    </div>
    {matches.map(page => <button type="button" key={page.id} onClick={() => { onClose(); page.open(); }}>
      {page.label}<ArrowUpRight size={15} aria-hidden="true" />
    </button>)}
  </Dialog>;
}
