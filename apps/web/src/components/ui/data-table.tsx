'use client';

import { flexRender, type Table } from '@tanstack/react-table';

export function DataTable<T>({ table, className = '', label }: { table: Table<T>; className?: string; label?: string }) {
  return <div className={`table-wrap ${className}`} tabIndex={label ? 0 : undefined}
    role={label ? 'region' : undefined} aria-label={label}>
    <table aria-label={label}>
      <thead>{table.getHeaderGroups().map(group => <tr key={group.id}>
        {group.headers.map(header => <th key={header.id} scope="col">
          {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
        </th>)}
      </tr>)}</thead>
      <tbody>{table.getRowModel().rows.map(row => <tr key={row.id}>
        {row.getVisibleCells().map(cell => <td key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>)}
      </tr>)}</tbody>
    </table>
  </div>;
}
