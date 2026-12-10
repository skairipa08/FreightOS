'use client';

import { useMemo } from 'react';
import { getCoreRowModel, useReactTable, type ColumnDef } from '@tanstack/react-table';
import type { Freight } from '@freightos/contracts';
import { DataTable } from '@/components/ui/data-table';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/feedback';
import { useFinanceCopy } from './finance-copy';
import { openFinance } from './finance-ui';
import { useAccountLocale } from '@/features/accounts/i18n';

export function PrivateFreightTable({ items, edit, archive, busy, finance }: {
  items: Freight[]; edit?: (item: Freight) => void; archive?: (item: Freight) => void; busy?: boolean; finance?: boolean;
}) {
  const { locale, t } = useAccountLocale();
  const columns = useMemo<ColumnDef<Freight>[]>(() => [
    { id: 'route', header: t.route, cell: ({ row }) => <strong>{lane(row.original)}</strong> },
    { accessorKey: 'cargo', header: t.cargoLabel, cell: ({ row }) => <>{row.original.cargo}<small>{row.original.weightKg.toLocaleString(locale)} kg</small></> },
    { accessorKey: 'pickupDate', header: t.pickup, cell: ({ row }) => <Pickup item={row.original} locale={locale} /> },
    { accessorKey: 'rateAmount', header: t.rate, cell: ({ row }) => rate(row.original, locale) },
    { accessorKey: 'status', header: t.status, cell: ({ row }) => <LoadStatus archived={row.original.status === 'ARCHIVED'} /> },
    ...(edit || archive || finance ? [{
      id: 'actions', header: t.actions, cell: ({ row }: { row: { original: Freight } }) => <LoadActions item={row.original} edit={edit} archive={archive} busy={busy} finance={finance} />,
    }] : []),
  ], [archive, busy, edit, finance, locale, t]);
  const table = useReactTable({ data: items, columns, getCoreRowModel: getCoreRowModel(), getRowId: item => item.id, manualSorting: true, manualPagination: true, manualFiltering: true });

  return <>
    <DataTable table={table} className="private-freight-table desktop-freight" label={t.myFreight} />
    <ul className="mobile-freight private-freight-cards">
      {items.map(item => <li key={item.id}>
        <div><strong>{lane(item)}</strong><LoadStatus archived={item.status === 'ARCHIVED'} /></div>
        <span>{item.cargo} · {item.weightKg.toLocaleString(locale)} kg</span>
        <div><strong>{rate(item, locale)}</strong><Pickup item={item} locale={locale} /></div>
        <LoadActions item={item} edit={edit} archive={archive} busy={busy} finance={finance} />
      </li>)}
    </ul>
  </>;
}

function lane(item: Freight) {
  return `${item.originCity} (${item.originCountry}) → ${item.destinationCity} (${item.destinationCountry})`;
}

function rate(item: Freight, locale: string) {
  return new Intl.NumberFormat(locale, { style: 'currency', currency: item.currency, minimumFractionDigits: 2, maximumFractionDigits: 2 })
    .format(Number(item.rateAmount));
}

function Pickup({ item, locale }: { item: Freight; locale: string }) {
  return <time dateTime={item.pickupDate}>{new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' })
    .format(new Date(item.pickupDate))}</time>;
}

function LoadStatus({ archived }: { archived: boolean }) {
  const { t } = useAccountLocale();
  return <StatusBadge muted={archived}>{archived ? t.archived : t.active}</StatusBadge>;
}

function LoadActions({ item, edit, archive, busy, finance }: {
  item: Freight; edit?: (item: Freight) => void; archive?: (item: Freight) => void; busy?: boolean; finance?: boolean;
}) {
  const { t } = useAccountLocale();
  const copy = useFinanceCopy();
  if (item.status !== 'ACTIVE' || (!edit && !archive && !finance)) return null;
  return <div className="private-actions row-actions">
    {edit && <Button disabled={busy} className="secondary" onClick={() => edit(item)}>{t.edit}</Button>}
    {finance && <Button disabled={busy} className="secondary" onClick={() => openFinance('financeFreight', item.id)}>{copy.label('analysis')}</Button>}
    {archive && <Button disabled={busy} className="secondary" onClick={() => archive(item)}>{t.archive}</Button>}
  </div>;
}
