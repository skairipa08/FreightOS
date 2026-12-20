import { useMemo, type ReactNode } from 'react';
import { getCoreRowModel, useReactTable, type CellContext, type ColumnDef, type RowData } from '@tanstack/react-table';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { useOperationsCopy } from './operations-copy';

export type OperationContext = { organization: import('@freightos/contracts').Organization; userId: string; expire: () => void; demo?: boolean };
export const operationKey = (userId: string, organizationId: string) => ['private', userId, 'operations', organizationId];

export function queryPath(path: string, filters: Record<string, string | number | undefined>) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '') params.set(name, String(value));
  }
  return path + '?' + params;
}

type Field<T> = { id: string; label: string; render: (item: T) => ReactNode };

declare module '@tanstack/react-table' {
  // Match TanStack's column metadata signature without requiring an accessor value.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TData extends RowData, TValue> {
    renderOperationItem?: (item: TData) => ReactNode;
  }
}

function renderOperationCell<T extends { id: string }>({ column, row }: CellContext<T, unknown>) {
  return column.columnDef.meta?.renderOperationItem?.(row.original);
}

export function OperationTable<T extends { id: string }>({ items, fields, title }: {
  items: T[]; fields: Field<T>[]; title: string;
}) {
  const columns = useMemo<ColumnDef<T>[]>(() => fields.map(field => ({
    id: field.id, header: field.label, cell: renderOperationCell, meta: { renderOperationItem: field.render },
  })), [fields]);
  // TanStack Table v8 returns non-memoizable helper functions; React Compiler skips this component safely.
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({ data: items, columns, getCoreRowModel: getCoreRowModel(), getRowId: item => item.id,
    manualFiltering: true, manualPagination: true, manualSorting: true });
  return <>
    <DataTable table={table} className="private-freight-table desktop-freight operation-table" label={title} />
    <ul className="mobile-freight private-freight-cards operation-cards" aria-label={title}>
      {items.map(item => <li key={item.id}>{fields.map(field => <div key={field.id}>
        <span>{field.label}</span>{field.render(item)}
      </div>)}</li>)}
    </ul>
  </>;
}

export function OperationPager({ page, limit, total, change }: {
  page: number; limit: number; total: number; change: (page: number) => void;
}) {
  const { t, locale } = useOperationsCopy();
  if (page === 1 && total <= limit) return null;
  return <div className="private-actions private-pagination">
    <Button className="secondary" disabled={page === 1} onClick={() => change(page - 1)}>{t.previous}</Button>
    <span>{t.page} {page.toLocaleString(locale)} · {total.toLocaleString(locale)} {t.records}</span>
    <Button className="secondary" disabled={page * limit >= total} onClick={() => change(page + 1)}>{t.next}</Button>
  </div>;
}

export function OperationResult({ pending, error, retry, empty }: {
  pending?: boolean; error?: Error | null; retry: () => void; empty?: boolean;
}) {
  const { t, label, errorText } = useOperationsCopy();
  if (pending) return <div className="private-loading" role="status"><span className="sr-only">{t.loading}</span><span /><span /><span /></div>;
  if (error) return <div className="private-panel"><p role="alert">{errorText(error)}</p>
    <Button className="secondary" onClick={retry}>{t.again}</Button></div>;
  return empty ? <p className="private-empty" role="status">{label('noRecords')}</p> : null;
}

export function formText(data: FormData, key: string) {
  return String(data.get(key) ?? '').trim();
}

export function formNumber(data: FormData, key: string) {
  const value = formText(data, key);
  return value ? Number(value) : null;
}
