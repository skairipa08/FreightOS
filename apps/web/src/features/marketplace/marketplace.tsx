'use client';

import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { FreightTable } from './components/freight-table';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/components/i18n-provider';
import type { Freight } from '@/lib/demo';

const STATUS_VALUES = ['All', 'Open', 'Matched', 'In transit'] as const;

export function Marketplace({
  freight,
  select,
}: {
  freight: Freight[];
  select: (item: Freight) => void;
}) {
  const { t, locale, interpolate } = useI18n();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<string>('All');
  const [sort, setSort] = useState<'date' | 'price'>('date');
  const [page, setPage] = useState(0);

  const lowered = query.toLocaleLowerCase(locale === 'tr' ? 'tr-TR' : 'en-GB');
  const filtered = useMemo(
    () =>
      freight
        .filter(
          (item) =>
            (status === 'All' || item.status === status) &&
            `${item.id} ${item.origin} ${item.destination} ${item.cargo}`
              .toLocaleLowerCase(locale === 'tr' ? 'tr-TR' : 'en-GB')
              .includes(lowered),
        )
        .sort((a, b) => (sort === 'price' ? b.price - a.price : a.id.localeCompare(b.id))),
    [freight, lowered, locale, status, sort],
  );
  const current = Math.min(page, Math.max(0, Math.ceil(filtered.length / 5) - 1));

  return (
    <>
      <div className="filter-bar">
        <div className="filter-search">
          <Search size={17} />
          <Input
            aria-label={t.marketplace.searchFreightAria}
            placeholder={t.marketplace.searchPlaceholder}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(0);
            }}
          />
        </div>
        <select
          aria-label={t.marketplace.filterStatusAria}
          value={status}
          onChange={(event) => {
            setStatus(event.target.value);
            setPage(0);
          }}
        >
          {STATUS_VALUES.map((value) => (
            <option key={value} value={value}>
              {t.status[value]}
            </option>
          ))}
        </select>
        <select
          aria-label={t.marketplace.sortFreightAria}
          value={sort}
          onChange={(event) => setSort(event.target.value as 'date' | 'price')}
        >
          <option value="date">{t.marketplace.sortReference}</option>
          <option value="price">{t.marketplace.sortPrice}</option>
        </select>
      </div>
      <div className="panel table-panel">
        <div className="panel-heading">
          <div>
            <span className="section-index">{t.marketplace.sampleListingsTag}</span>
            <h2>{interpolate(t.marketplace.recordCount, { count: filtered.length })}</h2>
          </div>
          <small>{t.marketplace.localDemoTag}</small>
        </div>
        <FreightTable items={filtered.slice(current * 5, current * 5 + 5)} select={select} />
        <div className="pagination">
          <span>
            {interpolate(t.marketplace.showingRange, {
              start: filtered.length ? current * 5 + 1 : 0,
              end: Math.min((current + 1) * 5, filtered.length),
              total: filtered.length,
            })}
          </span>
          <div>
            <button disabled={current === 0} onClick={() => setPage(current - 1)}>
              {t.marketplace.previous}
            </button>
            <button
              disabled={(current + 1) * 5 >= filtered.length}
              onClick={() => setPage(current + 1)}
            >
              {t.marketplace.next}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
