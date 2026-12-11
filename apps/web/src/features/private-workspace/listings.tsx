import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type FormEvent } from 'react';
import { freightQuerySchema, type Freight, type FreightInput, type FreightQuery, type Organization } from '@freightos/contracts';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { FilterBar } from '@/components/ui/filter-bar';
import { Toast } from '@/components/ui/feedback';
import { localizedError, useAccountLocale } from '@/features/accounts/i18n';
import { RegionalField } from '@/features/accounts/regional-field';
import { ApiError, freightApi } from './api-client';
import { FreightEditor } from './freight-editor';
import { PrivateFreightTable } from './private-freight-table';
import { useWorkspaceRequest } from './workspace-request';

const unauthorized = (error: Error | null) => error instanceof ApiError && error.status === 401;
const defaultFilters = { page: 1, status: 'ACTIVE', sort: 'newest' } satisfies Partial<FreightQuery>;
type Filters = Parameters<ReturnType<typeof freightApi>["freight"]>[1];

function ErrorState({ error, retry }: { error: Error | null; retry: () => void }) {
  const { t } = useAccountLocale();
  return <div className="private-panel"><p role="alert">{localizedError(error, t)}</p><Button className="secondary" onClick={retry}>{t.again}</Button></div>;
}

function LoadingSkeleton() {
  const { t } = useAccountLocale();
  return <div className="private-loading" role="status"><span className="sr-only">{t.loading}</span><span /><span /><span /></div>;
}

function EmptyState({ text }: { text: string }) {
  return <p className="private-empty" role="status">{text}</p>;
}

function Pagination({ page, limit, total, change }: { page: number; limit: number; total: number; change: (page: number) => void }) {
  const { t, locale } = useAccountLocale();
  return <div className="private-actions private-pagination">
    <Button className="secondary" disabled={page === 1} onClick={() => change(page - 1)}>{t.previous}</Button>
    <span>{t.page} {page} · {total.toLocaleString(locale)} {t.records}</span>
    <Button className="secondary" disabled={page * limit >= total} onClick={() => change(page + 1)}>{t.next}</Button>
  </div>;
}

export function Listings({ organization, userId, expire, publish }: {
  organization: Organization; userId: string; expire: () => void; publish?: (item: Freight) => void;
}) {
  const request = useWorkspaceRequest();
  const api = freightApi(request);
  const client = useQueryClient();
  const { t } = useAccountLocale();
  const [filters, setFilters] = useState<Filters>(defaultFilters);
  const [editor, setEditor] = useState<Freight | 'new' | null>(null);
  const [archiveItem, setArchiveItem] = useState<Freight | null>(null);
  const [notice, setNotice] = useState('');
  const key = ['private', userId, 'freight', organization.id];
  const canEdit = organization.role !== 'VIEWER';
  const canArchive = organization.role === 'OWNER' || organization.role === 'ADMIN';
  const listings = useQuery({
    queryKey: [...key, filters],
    queryFn: ({ signal }) => api.freight(organization.id, filters, signal),
  });
  const save = useMutation({
    mutationFn: (input: FreightInput) => editor && editor !== 'new'
      ? api.update(organization.id, editor.id, { ...input, distanceKm: input.distanceKm ?? null, version: editor.version })
      : api.create(organization.id, input),
    onSuccess: async () => {
      if (editor === 'new') {
        setFilters(defaultFilters);
        filterForm.current?.reset();
      }
      setEditor(null);
      setNotice(t.loadSaved);
      await Promise.all([
        client.invalidateQueries({ queryKey: key }),
        client.invalidateQueries({ queryKey: ['private', userId, 'operations', organization.id] }),
      ]);
    },
    onError: error => { if (unauthorized(error)) expire(); },
  });
  const archive = useMutation({
    mutationFn: (item: Freight) => api.update(organization.id, item.id, { version: item.version, status: 'ARCHIVED' }),
    onSuccess: async () => {
      setFilters(value => ({ ...value, page: 1 }));
      setArchiveItem(null);
      setNotice(t.loadArchived);
      await Promise.all([
        client.invalidateQueries({ queryKey: key }),
        client.invalidateQueries({ queryKey: ['private', userId, 'operations', organization.id] }),
      ]);
    },
    onError: error => { if (unauthorized(error)) expire(); },
  });
  const filterForm = useRef<HTMLFormElement>(null);
  const [filterError, setFilterError] = useState('');
  function openEditor(item: Freight | 'new' | null) {
    save.reset();
    setNotice('');
    setEditor(item);
  }
  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const read = (field: string) => String(data.get(field) ?? '').trim();
    const parse = freightQuerySchema.safeParse({
      search: read('search') || undefined, originCountry: read('country').toUpperCase() || undefined,
      destinationCountry: read('destinationCountry').toUpperCase() || undefined,
      status: filters.status, sort: filters.sort,
    });
    if (!parse.success) { setFilterError(t.bad); return; }
    setFilterError('');
    setFilters(parse.data);
  }
  const editorTitle = editor === 'new' ? t.newLoad : t.editLoad;
  const busy = save.isPending || archive.isPending;

  return <section aria-label={t.myFreight}>
    <FilterBar className="private-filter-bar">
      <form ref={filterForm} className="private-actions private-filters" onSubmit={search}>
        <label>{t.loadSearch}<input name="search" type="search" maxLength={80} /></label>
        <RegionalField name="country" label={t.origin} initial="" optional />
        <RegionalField name="country" fieldName="destinationCountry" label={t.destination} initial="" optional />
        <Button type="submit" className="secondary">{t.search}</Button>
      </form>
      <div className="private-actions">
        <label>{t.status}<select value={filters.status} onChange={event => setFilters(value => ({
          ...value, page: 1, status: event.target.value === 'ARCHIVED' ? 'ARCHIVED' : 'ACTIVE',
        }))}><option value="ACTIVE">{t.active}</option><option value="ARCHIVED">{t.archived}</option></select></label>
        <label>{t.order}<select value={filters.sort} onChange={event => {
          const sort = freightQuerySchema.shape.sort.parse(event.target.value);
          setFilters(value => ({ ...value, page: 1, sort }));
        }}>
          <option value="newest">{t.newest}</option><option value="oldest">{t.oldest}</option><option value="pickup">{t.pickupOrder}</option>
        </select></label>
        {canEdit && <Button disabled={busy} onClick={() => openEditor('new')}><Plus size={17} />{t.newLoad}</Button>}
      </div>
    </FilterBar>
    {filterError && <p role="alert">{filterError}</p>}
    {notice && <Toast>{notice}</Toast>}
    <Dialog open={Boolean(editor && canEdit)} onOpenChange={open => { if (!open && !busy) openEditor(null); }}
      title={editorTitle} drawer className="private-workspace private-dialog" closeLabel={t.close}>
      {editor && <FreightEditor key={editor === 'new' ? editor : editor.id} listing={editor === 'new' ? undefined : editor}
        save={save.mutate} error={save.error} pending={save.isPending} cancel={() => openEditor(null)} />}
    </Dialog>
    <Dialog open={Boolean(archiveItem && canArchive)} onOpenChange={open => { if (!open && !busy) setArchiveItem(null); }}
      title={t.archive} className="private-workspace private-dialog confirm-dialog" closeLabel={t.close}>
      {archiveItem && <section className="private-panel">
        <h2>{t.archiveConfirm}</h2>
        <p>{archiveItem.originCity} → {archiveItem.destinationCity} · {archiveItem.cargo}</p>
        {archive.error && <p role="alert">{localizedError(archive.error, t)}</p>}
        <div className="private-actions">
          <Button className="secondary" disabled={busy} onClick={() => setArchiveItem(null)}>{t.cancel}</Button>
          <Button disabled={busy} onClick={() => archive.mutate(archiveItem)}>{t.archive}</Button>
        </div>
      </section>}
    </Dialog>
    {listings.isPending && <LoadingSkeleton />}
    {listings.error && <ErrorState error={listings.error} retry={unauthorized(listings.error) ? expire : () => void listings.refetch()} />}
    {listings.data && <>
      {listings.data.items.length ? <PrivateFreightTable items={listings.data.items} busy={busy} finance={organization.role !== 'VIEWER'} publish={publish}
        edit={canEdit ? openEditor : undefined} archive={canArchive ? item => { archive.reset(); setArchiveItem(item); } : undefined} /> :
        <EmptyState text={t.noLoads} />}
      {listings.data.total > listings.data.limit && <Pagination page={filters.page} limit={listings.data.limit} total={listings.data.total}
        change={page => setFilters(value => ({ ...value, page }))} />}
    </>}
  </section>;
}
