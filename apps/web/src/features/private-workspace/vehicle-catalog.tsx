import { useWorkspaceRequest } from './workspace-request';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { catalogItem, catalogPage, catalogQuality, catalogVariant, type CatalogItem, type VehicleInput } from '@freightos/contracts';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Dialog } from '@/components/ui/dialog';
import { useCatalogCopy } from './catalog-copy';
import { OperationPager, OperationResult, operationKey, queryPath, type OperationContext } from './operations-ui';

const tabs = ['VARIANT', 'CANDIDATE', 'CURVE', 'OBSERVATION', 'RANGE', 'quality'] as const;
type Tab = (typeof tabs)[number];
type Variant = CatalogItem & { data: Extract<CatalogItem['data'], { kind: 'VARIANT' }> };
const isVariant = (item: CatalogItem): item is Variant => item.data.kind === 'VARIANT';
const values = (items: string[]) => [...new Set(items)].sort((a, b) => a.localeCompare(b));

export function useCatalogItem(context: OperationContext, id?: string | null) {
  const request = useWorkspaceRequest();
  return useQuery({ queryKey: [...operationKey(context.userId, context.organization.id), 'catalog', 'revision', id], enabled: !!id,
    queryFn: ({ signal }) => request('/catalog/' + id, catalogItem, { organizationId: context.organization.id, signal }) });
}

export function CatalogSummary({ item }: { item: CatalogItem }) {
  const { label, locale } = useCatalogCopy();
  const number = (value: number) => value.toLocaleString(locale);
  const { data, source } = item;
  const technical = data.kind === 'VARIANT' ? data.technical : undefined;
  const rows: [string, string | number | null | undefined][] = data.kind === 'VARIANT' ? [
    ['make', data.manufacturer], ['family', data.family], ['period', [data.fromYear, data.toYear].filter(Boolean).join('–') || null],
    ['engine', data.engine?.family ?? data.powertrainLabel], ['energy', data.engine?.energy], ['power', data.engine?.powerKw ? number(data.engine.powerKw) + ' kW' : null],
    ['displacement', data.engine?.displacementL ? number(data.engine.displacementL) + ' L' : null],
    ...(data.trailerKind ? [['trailerKind', data.trailerKind] as const] : []),
    ...Object.entries(technical ?? {}).map(([key, value]): [string, string | number | null] => [key, value]),
  ].map(([key, value]) => [key as string, value]) : data.kind === 'OBSERVATION' ? [
    ['weightConsumption', number(Number(data.consumption)) + ' ' + label(data.unit)], ['grossKg', data.grossKg],
    ['distance', data.distanceKm], ['ADBLUE', data.includesAdBlue === true ? label('included') : null],
  ] : data.kind === 'RANGE' ? [
    ['configuration', label(data.configuration)], ['EMPTY', number(Number(data.emptyMin)) + '–' + number(Number(data.emptyMax)) + ' L/100 km'],
    ['LOADED', data.loadedMin === null ? null : number(Number(data.loadedMin)) + '–' + number(Number(data.loadedMax)) + ' L/100 km'],
  ] : data.kind === 'CURVE' ? [
    ['mission', label(data.mission)], ['trailerKind', data.trailerKind ? label(data.trailerKind) : null],
    ['curbKg', data.approximateCurbKg], ['maxGrossKg', data.maxGrossKg],
  ] : [['make', data.manufacturer], ['family', data.family], ['evidence', label(data.historic ? 'historic' : 'U')]];

  return <div className="catalog-summary">
    <h3>{data.name}</h3>
    {data.kind === 'VARIANT' && (!technical || Object.values(technical).some(value => value === null)) && <p className="finance-notice">{label('technicalMissing')}</p>}
    {data.kind === 'OBSERVATION' && <p>{data.conditions}</p>}
    <dl className="finance-compact">{rows.map(([key, value]) => <div key={key}>
      <dt>{label(key)}</dt><dd>{typeof value === 'number' ? number(value) : value ? label(value) : '—'}</dd>
    </div>)}</dl>
    <p className="catalog-evidence">{label('evidence')} {data.evidence} · {data.sourceRef} · {source.version}
      {' · '}{source.url ? <a href={source.url} target="_blank" rel="noreferrer">{source.publisher}</a> : source.publisher}</p>
  </div>;
}

export function CatalogPicker({ context, category, selected, select }: {
  context: OperationContext; category: VehicleInput['type']; selected?: CatalogItem; select: (item?: Variant) => void;
}) {
  const request = useWorkspaceRequest();
  const { label, t } = useCatalogCopy();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [make, setMake] = useState('');
  const [family, setFamily] = useState('');
  const [edition, setEdition] = useState('');
  const [id, setId] = useState('');
  const key = operationKey(context.userId, context.organization.id);
  const results = useQuery({ queryKey: [...key, 'catalog', category, search], enabled: open,
    queryFn: ({ signal }) => request(queryPath('/catalog', { kind: 'VARIANT', category, search, limit: 100 }),
      catalogPage, { organizationId: context.organization.id, signal }) });
  const variants = (results.data?.items ?? []).filter(isVariant);
  const matchesMake = variants.filter(item => !make || item.data.manufacturer === make);
  const matchesFamily = matchesMake.filter(item => !family || item.data.family === family);
  const options = matchesFamily.filter(item => !edition || item.source.version === edition);
  function clear() { setMake(''); setFamily(''); setEdition(''); setId(''); }
  return <details className="catalog-picker" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{label('catalog')}{selected ? ' · ' + selected.data.name : ''}</summary>
    <div className="finance-fields">
      <FormField label={label('catalogSearch')}><input type="search" value={text} maxLength={80}
        onChange={event => setText(event.target.value)} onKeyDown={event => {
          if (event.key === 'Enter') { event.preventDefault(); setSearch(text.trim()); clear(); }
        }} /></FormField>
      <Button type="button" className="secondary" onClick={() => { setSearch(text.trim()); clear(); }}>{t.search}</Button>
      <FormField label={label('make')}><select value={make} onChange={event => {
        setMake(event.target.value); setFamily(''); setEdition(''); setId('');
      }}><option value="">{label('none')}</option>{values(variants.map(item => item.data.manufacturer)).map(value =>
        <option key={value}>{value}</option>)}</select></FormField>
      <FormField label={label('family')}><select value={family} onChange={event => {
        setFamily(event.target.value); setEdition(''); setId('');
      }}><option value="">{label('none')}</option>{values(matchesMake.map(item => item.data.family)).map(value =>
        <option key={value}>{value}</option>)}</select></FormField>
      <FormField label={label('period')}><select value={edition} onChange={event => { setEdition(event.target.value); setId(''); }}>
        <option value="">{label('none')}</option>{values(matchesFamily.map(item => item.source.version)).map(value =>
          <option key={value}>{value}</option>)}</select></FormField>
      <FormField label={label('variant')}><select value={id} onChange={event => setId(event.target.value)}>
        <option value="">{label('none')}</option>{options.map(item => <option key={item.id} value={item.id}>
          {item.data.name} · {item.data.engine?.family ?? item.data.powertrainLabel ?? label(item.data.trailerKind ?? 'none')}</option>)}
      </select></FormField>
    </div>
    {open && <OperationResult pending={results.isPending} error={results.error} empty={results.data?.total === 0} retry={() => void results.refetch()} />}
    <div className="private-actions">
      <Button type="button" disabled={!id} onClick={() => select(options.find(item => item.id === id))}>{label('useVariant')}</Button>
      {selected && <Button type="button" className="secondary" onClick={() => select()}>{label('manualVehicle')}</Button>}
    </div>
    {selected && <CatalogSummary item={selected} />}
  </details>;
}

function CurveChart({ items }: { items: CatalogItem[] }) {
  const { label, locale } = useCatalogCopy();
  const curves = items.flatMap(item => item.data.kind === 'CURVE' ? [item.data] : []);
  const [chosen, setChosen] = useState<string[]>([]);
  const plotted = curves.filter(row => !chosen.length || chosen.includes(row.key));
  return <figure className="catalog-chart">
    <figcaption>{label('weightConsumption')}</figcaption>
    <div className="finance-tabs">{curves.map(curve => <Button className={chosen.includes(curve.key) ? '' : 'secondary'}
      key={curve.key} aria-pressed={chosen.includes(curve.key)} onClick={() => setChosen(current => current.includes(curve.key)
        ? current.filter(key => key !== curve.key) : [...current, curve.key])}>{curve.name}</Button>)}</div>
    <div className="catalog-chart-grid">{plotted.map(curve => <section key={curve.key}>
      <h3>{curve.name} · {label(curve.configuration.unit)}</h3>
      {curve.configuration.points.map(point => <div key={point.kg}>
        <span>{Number(point.kg).toLocaleString(locale)} kg</span>
        <meter aria-label={curve.name + ' · ' + point.kg + ' kg'} min={0} value={Number(point.consumption)}
          max={Math.max(...plotted.filter(item => item.configuration.unit === curve.configuration.unit)
            .flatMap(item => item.configuration.points.map(candidate => Number(candidate.consumption))), 1)} />
        <strong>{Number(point.consumption).toLocaleString(locale)}</strong>
      </div>)}
    </section>)}</div>
  </figure>;
}

export function CatalogBrowser({ context, close }: { context: OperationContext; close: () => void }) {
  const request = useWorkspaceRequest();
  const { label, t, locale, rate } = useCatalogCopy();
  const [tab, setTab] = useState<Tab>('VARIANT');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const canManage = ['OWNER', 'ADMIN'].includes(context.organization.role);
  const key = operationKey(context.userId, context.organization.id);
  const query = useQuery({ queryKey: [...key, 'catalog-browser', tab, search, page], enabled: tab !== 'quality',
    queryFn: ({ signal }) => request(queryPath('/catalog', { kind: tab, search, page, limit: 12 }), catalogPage,
      { signal, organizationId: context.organization.id }) });
  const quality = useQuery({ queryKey: [...key, 'catalog-quality'], enabled: canManage && tab === 'quality',
    queryFn: ({ signal }) => request('/catalog/quality', catalogQuality, { signal, organizationId: context.organization.id }) });
  return <Dialog title={label('catalog')} open visibleTitle drawer closeLabel={t.close}
    onOpenChange={value => { if (!value) close(); }} className="private-workspace private-dialog catalog-drawer">
    <div className="finance-tabs">{tabs.filter(value => value !== 'quality' || canManage).map(value => <Button key={value}
      className={tab === value ? '' : 'secondary'} aria-pressed={tab === value}
      onClick={() => { setTab(value); setSearch(''); setPage(1); }}>{label(value)}</Button>)}</div>
    {tab === 'quality' ? <>
      <OperationResult pending={quality.isPending} error={quality.error} retry={() => void quality.refetch()} />
      {quality.data && <dl className="finance-compact">{Object.entries(quality.data).flatMap(([key, value]) => key === 'evidence'
        ? Object.entries(value as Record<string, number>).map(([tier, count]) =>
          <div key={tier}><dt>{label('evidence')} {tier}</dt><dd>{count}</dd></div>)
        : [<div key={key}><dt>{label(key)}</dt><dd>{key === 'coverage' && typeof value === 'number' ? rate(String(value))
          : key === 'lastImportedAt' && typeof value === 'string' ? new Date(value).toLocaleString(locale)
          : value == null ? '—' : String(value)}</dd></div>])}</dl>}
    </> : <>
      <form key={tab} className="catalog-search" onSubmit={event => {
        event.preventDefault(); setSearch(String(new FormData(event.currentTarget).get('search') ?? '').trim()); setPage(1);
      }}><FormField label={label('catalogSearch')}><input name="search" type="search" maxLength={80} /></FormField>
        <Button type="submit" className="secondary">{t.search}</Button></form>
      {tab === 'CANDIDATE' && <p>{label('candidates')}</p>}
      <OperationResult pending={query.isPending} error={query.error} empty={query.data?.total === 0} retry={() => void query.refetch()} />
      {query.data && <>
        {tab === 'CURVE' && query.data.items.length > 0 && <CurveChart items={query.data.items} />}
        <div className="catalog-results">{query.data.items.map(item => <details key={item.id}><summary>{item.data.name} · {item.data.evidence}</summary>
          <CatalogSummary item={item} /></details>)}</div>
        <OperationPager page={page} limit={12} total={query.data.total} change={setPage} />
      </>}
    </>}
  </Dialog>;
}

export function catalogVehicleDefaults(item: CatalogItem | undefined) {
  return catalogVariant.safeParse(item?.data).data;
}
