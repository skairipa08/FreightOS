'use client';

import { useMemo } from 'react';
import { getCoreRowModel, useReactTable, flexRender, type ColumnDef } from '@tanstack/react-table';
import { ArrowUpRight } from 'lucide-react';
import { useI18n } from '@/components/i18n-provider';
import type { Freight } from '@/lib/demo';

export function FreightTable({
  items,
  select,
}: {
  items: Freight[];
  select: (item: Freight) => void;
}) {
  const { t, formatCurrency, interpolate } = useI18n();

  const columns = useMemo<ColumnDef<Freight>[]>(
    () => [
      {
        header: t.marketplace.table.reference,
        accessorKey: 'id',
        cell: ({ row }) => (
          <button className="row-open" onClick={() => select(row.original)}>
            {row.original.id}
          </button>
        ),
      },
      {
        header: t.marketplace.table.route,
        id: 'route',
        cell: ({ row }) => (
          <>
            <strong>{row.original.origin}</strong>
            <span className="route-arrow">→</span>
            <strong>{row.original.destination}</strong>
          </>
        ),
      },
      { header: t.marketplace.table.cargo, accessorKey: 'cargo' },
      { header: t.marketplace.table.weight, accessorKey: 'weight' },
      { header: t.marketplace.table.pickup, accessorKey: 'date' },
      {
        header: t.marketplace.table.rate,
        accessorKey: 'price',
        cell: ({ row }) => formatCurrency(row.original.price),
      },
      {
        header: t.marketplace.table.status,
        accessorKey: 'status',
        cell: ({ row }) => (
          <span className={`status ${row.original.status.toLowerCase().replace(' ', '-')}`}>
            {t.status[row.original.status]}
          </span>
        ),
      },
      {
        header: '',
        id: 'actions',
        cell: ({ row }) => (
          <button
            className="row-open-icon"
            aria-label={interpolate(t.marketplace.table.openAria, { id: row.original.id })}
            onClick={() => select(row.original)}
          >
            <ArrowUpRight size={16} />
          </button>
        ),
      },
    ],
    [select, t, formatCurrency, interpolate],
  );

  const table = useReactTable({ data: items, columns, getCoreRowModel: getCoreRowModel() });

  return (
    <>
      <div className="table-wrap desktop-freight">
        <table>
          <thead>
            {table.getHeaderGroups().map((group) => (
              <tr key={group.id}>
                {group.headers.map((header) => (
                  <th key={header.id} scope="col">
                    {flexRender(header.column.columnDef.header, header.getContext())}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((row) => (
              <tr key={row.id}>
                {row.getVisibleCells().map((cell) => (
                  <td key={cell.id}>
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mobile-freight">
        {items.map((item) => (
          <button className="freight-card" key={item.id} onClick={() => select(item)}>
            <span>
              <b>{item.id}</b>
              <span className={`status ${item.status.toLowerCase().replace(' ', '-')}`}>
                {t.status[item.status]}
              </span>
            </span>
            <strong>
              {item.origin} → {item.destination}
            </strong>
            <span>
              {item.cargo} · {item.weight}
            </span>
            <span>
              <b>{formatCurrency(item.price)}</b>
              <span>{interpolate(t.marketplace.table.pickupPrefix, { date: item.date })}</span>
            </span>
          </button>
        ))}
      </div>
      {!items.length && <div className="empty">{t.marketplace.empty}</div>}
    </>
  );
}
