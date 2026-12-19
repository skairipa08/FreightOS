'use client';

import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/components/i18n-provider';
import type { Freight } from '@/lib/demo';

const STATUS_OPTIONS = ['Open', 'Matched', 'In transit'] as const;

export function DetailPanel({
  item,
  close,
  changeStatus,
  edit,
  canEdit,
}: {
  item: Freight;
  close: () => void;
  changeStatus: (status: Freight['status']) => void;
  edit: () => void;
  canEdit: boolean;
}) {
  const { t, formatCurrency, interpolate } = useI18n();

  return (
    <Dialog open onOpenChange={(open) => { if (!open) close(); }} title={t.detail.dialogTitle} drawer>
      <span className="section-index">{interpolate(t.detail.sectionIndex, { id: item.id })}</span>
      <h2>
        {item.origin}
        <br />
        <span>→ {item.destination}</span>
      </h2>
      {[
        [t.detail.cargo, item.cargo],
        [t.detail.weight, item.weight],
        [t.detail.rate, formatCurrency(item.price)],
        [t.detail.pickup, item.date],
      ].map(([label, value]) => (
        <div className="detail-row" key={label}>
          <span>{label}</span>
          <b>{value}</b>
        </div>
      ))}
      <label className="field-label">
        {t.detail.statusLabel}
        <select
          value={item.status}
          onChange={(event) => changeStatus(event.target.value as Freight['status'])}
        >
          {STATUS_OPTIONS.map((value) => (
            <option key={value} value={value}>
              {t.status[value]}
            </option>
          ))}
        </select>
      </label>
      <p className="drawer-note">{t.detail.note}</p>
      {canEdit && (
        <Button className="secondary" onClick={edit}>
          {t.detail.editListing}
        </Button>
      )}
    </Dialog>
  );
}
