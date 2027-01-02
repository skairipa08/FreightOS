import { maintenanceState } from '@freightos/contracts';
import { useWorkspaceRequest } from './workspace-request';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { catalogPowertrain, energySchema, odometerCorrectionSchema, odometerInputSchema, odometerPageSchema, trailerKind, vehicleBaseStatusSchema,
  vehicleInputSchema, vehiclePageSchema, vehicleQuerySchema, vehicleSchema, vehicleStatusSchema, vehicleTypeSchema,
  type CatalogItem, type Vehicle, type VehicleInput, type VehicleQuery } from '@freightos/contracts';
import { Plus } from 'lucide-react';
import { PageHeader } from '@/components/shell/app-shell';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { StatusBadge, Toast } from '@/components/ui/feedback';
import { FilterBar } from '@/components/ui/filter-bar';
import { FormField } from '@/components/ui/form-field';
import { ApiError } from './api-client';
import { VehicleMark } from './vehicle-mark';
import { SpaceFields, readSpace } from './cargo-fields';
import { useCatalogCopy } from './catalog-copy';
import { useDocumentsApi } from './documents-api';
import { useDocumentsCopy } from './documents-copy';
import { useOperationsCopy } from './operations-copy';
import { formNumber, formText, operationKey, OperationPager, OperationResult, OperationTable, queryPath, type OperationContext } from './operations-ui';
import { CatalogBrowser, CatalogPicker, CatalogSummary, catalogVehicleDefaults, useCatalogItem } from './vehicle-catalog';
import { OperationsDataMap } from '@/components/map/OperationsDataMap';
import { FLEET_DEMO_PRESETS } from '../demo-workspace/fleet-marketplace-presets';

const defaults = vehicleQuerySchema.parse({});
const textFields = ['plate', 'plateCountry', 'make', 'model', 'equipment'] as const;
const numberFields = ['modelYear', 'payloadKg', 'volumeM3', 'pallets'] as const;
const confirmedNumbers = ['curbKg', 'maxGrossKg', 'maxCombinationKg', 'heightMm'] as const;

export function Fleet({ organization, userId, expire, demo }: OperationContext) {
  const request = useWorkspaceRequest();
  const { t, label, locale } = useOperationsCopy();
  const { label: catalogLabel } = useCatalogCopy();
  const [filters, setFilters] = useState<VehicleQuery>(defaults);
  const [dialog, setDialog] = useState<string | 'new' | null>(null);
  const [notice, setNotice] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const key = operationKey(userId, organization.id);
  const canManage = organization.role === 'OWNER' || organization.role === 'ADMIN';
  const list = useQuery({ queryKey: [...key, 'vehicles', filters], queryFn: ({ signal }) =>
    request(queryPath('/vehicles', filters), vehiclePageSchema, { organizationId: organization.id, signal }) });
  const data = list.data;
  const metrics = data?.metrics;
  const number = (value: number | null, unit: string) => value === null ? '—' : value.toLocaleString(locale) + ' ' + unit;

  return <section>
    <PageHeader title={label('fleet')} actions={<div className="private-actions">
      {!demo && <Button className="secondary" onClick={() => setCatalogOpen(true)}>{catalogLabel('browse')}</Button>}
      {canManage && <Button onClick={() => { setNotice(false); setDialog('new'); }}>
        <Plus size={17} aria-hidden="true" />{label('newVehicle')}</Button>}
    </div>} />
    {metrics && <><div className="s2-dispatch-strip private-metrics">
      <div><span>{label('totalVehicles')}</span><strong>{metrics.total.toLocaleString(locale)}</strong></div>
      <div><span>{label('AVAILABLE')}</span><strong>{metrics.available.toLocaleString(locale)}</strong></div>
      <div><span>{label('ON_TRIP')}</span><strong>{metrics.onTrip.toLocaleString(locale)}</strong></div>
      <div><span>{label('MAINTENANCE')}</span><strong>{metrics.maintenance.toLocaleString(locale)}</strong></div>
    </div><p className="operations-capacity">{label('knownPayload')} <strong>{number(metrics.knownPayloadKg, 'kg')}</strong>
      {' · '}{label('unknownPayload')} <strong>{metrics.unknownPayloadCount.toLocaleString(locale)}</strong></p></>}
    <FilterBar className="private-filter-bar">
      <form className="private-actions private-filters operation-filters" onSubmit={event => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        setFilters(vehicleQuerySchema.parse({ search: formText(data, 'search') || undefined, archived: data.get('archived'),
          type: data.get('type') || undefined, status: data.get('status') || undefined, sort: data.get('sort') }));
      }}>
        <FormField label={label('fleetSearch')}><input name="search" type="search" maxLength={80} /></FormField>
        <FormField label={label('type')}><select name="type"><option value="">{label('all')}</option>
          {vehicleTypeSchema.options.map(value => <option key={value} value={value}>{label(value)}</option>)}</select></FormField>
        <FormField label={t.status}><select name="status"><option value="">{label('all')}</option>
          {vehicleStatusSchema.options.map(value => <option key={value} value={value}>{label(value)}</option>)}</select></FormField>
        <FormField label={label('archiveFilter')}><select name="archived"><option value="false">{t.active}</option><option value="true">{t.archived}</option></select></FormField>
        <FormField label={t.order}><select name="sort"><option value="plate">{label('plate')}</option><option value="newest">{t.newest}</option>
          <option value="odometer">{label('odometerKm')}</option></select></FormField>
        <Button className="secondary" type="submit">{t.search}</Button>
      </form>
    </FilterBar>
    {notice && <Toast>{label('saved')}</Toast>}
    <OperationResult pending={list.isPending} error={list.error} retry={() => list.error instanceof ApiError && list.error.status === 401 ? expire() : void list.refetch()}
      empty={data?.items.length === 0} />
    {data && <>
      {data.items.length > 0 && <OperationTable title={label('vehicles')} items={data.items} fields={[
        { id: 'plate', label: label('plate'), render: v => <strong translate="no">{v.plate} <small>{v.plateCountry}</small></strong> },
        { id: 'type', label: label('type'), render: v => <><VehicleMark type={v.type} body={v.registeredTechnical?.space?.body}/>{label(v.type)}</> },
        { id: 'model', label: label('model'), render: v => v.make + ' ' + v.model },
        { id: 'capacity', label: label('payloadKg'), render: v => number(v.payloadKg, 'kg') },
        { id: 'distance', label: label('odometerKm'), render: v => number(v.odometerKm, 'km') },
        { id: 'status', label: t.status, render: v => <StatusBadge muted={!!v.archivedAt || v.status === 'OUT_OF_SERVICE'}>{v.archivedAt ? t.archived : label(v.status)}</StatusBadge> },
        { id: 'trip', label: label('activeTrip'), render: v => v.activeTrip?.reference ?? '—' },
        { id: 'actions', label: t.actions, render: v => <Button className="secondary" onClick={() => { setNotice(false); setDialog(v.id); }}>{label('details')}</Button> },
      ]} />}
      <OperationPager {...data} change={page => setFilters(value => ({ ...value, page }))} />
    </>}
    {dialog && <VehicleDialog key={dialog} context={{ organization, userId, expire, demo }} id={dialog === 'new' ? undefined : dialog}
      close={() => setDialog(null)} saved={created => { setNotice(true); if (created) setDialog(created); }} />}
    {catalogOpen && <CatalogBrowser context={{ organization, userId, expire }} close={() => setCatalogOpen(false)} />}
    <OperationsDataMap
      title={locale === 'en' ? 'Fleet Position Map' : locale === 'de' ? 'Flottenpositionskarte' : 'Filo Konum Haritası'}
      vehicles={data?.items ?? []}
      demo={Boolean(demo)}
      locale={locale === 'en' ? 'en' : locale === 'de' ? 'de' : 'tr'}
      height={270}
      testId="fleet-positions-map"
    />
    {demo && <FleetDemoPresetsPanel />}
  </section>;
}

function FleetDemoPresetsPanel() {
  const { locale } = useOperationsCopy();
  const isTr = locale === 'tr';
  const [activeId, setActiveId] = useState(FLEET_DEMO_PRESETS[0]!.id);
  const active = FLEET_DEMO_PRESETS.find(item => item.id === activeId) ?? FLEET_DEMO_PRESETS[0]!;
  return (
    <div className="private-panel" style={{ marginTop: 12 }}>
      <details>
        <summary style={{ cursor: 'pointer', fontSize: '0.875rem', fontWeight: 600 }}>
          {isTr ? 'Hazır filo profilleri (F1–F6 · sentetik demo)' : 'Fleet demo profiles (F1–F6 · synthetic demo)'}
        </summary>
        <div style={{ marginTop: 10 }}>
          <div className="private-actions" style={{ marginBottom: 10 }}>
            {FLEET_DEMO_PRESETS.map(preset => (
              <Button
                key={preset.id}
                type="button"
                className="secondary"
                aria-pressed={preset.id === activeId}
                onClick={() => setActiveId(preset.id)}
              >
                {preset.code} · {isTr ? preset.labelTr : preset.labelEn}
              </Button>
            ))}
          </div>
          <p style={{ marginBottom: 8 }}><strong>{active.code}:</strong> {isTr ? active.summaryTr : active.summaryEn}</p>
          <dl className="finance-compact">
            <div><dt>{isTr ? 'Araç' : 'Vehicles'}</dt><dd>{active.vehicleCount}</dd></div>
            <div><dt>{isTr ? 'Sürücü' : 'Drivers'}</dt><dd>{active.driverCount}</dd></div>
            <div><dt>{isTr ? 'Müsait' : 'Available'}</dt><dd>{active.availableCount}</dd></div>
            <div><dt>{isTr ? 'Seferde' : 'On trip'}</dt><dd>{active.onTripCount}</dd></div>
            <div><dt>{isTr ? 'Bakım / servis dışı' : 'Maintenance / out of service'}</dt><dd>{active.maintenanceCount}</dd></div>
          </dl>
        </div>
      </details>
    </div>
  );
}

function VehicleDialog({ context, id, close, saved }: { context: OperationContext; id?: string; close: () => void; saved: (id?: string) => void }) {
  const request = useWorkspaceRequest();
  const { t, label, locale, errorText } = useOperationsCopy();
  const { label: catalogLabel } = useCatalogCopy();
  const [mode, setMode] = useState<'detail' | 'edit' | 'archive' | 'km' | 'correction'>(id ? 'detail' : 'edit');
  const [invalid, setInvalid] = useState(false);
  const [historyPage, setHistoryPage] = useState(1);
  const client = useQueryClient();
  const organizationId = context.organization.id;
  const key = operationKey(context.userId, organizationId);
  const path = '/vehicles' + (id ? '/' + id : '');
  const detail = useQuery({ queryKey: [...key, 'vehicles', id], enabled: !!id, queryFn: ({ signal }) =>
    request(path, vehicleSchema, { organizationId, signal }) });
  const vehicle = detail.data;
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Istanbul' }).format(new Date());
  const catalog = useCatalogItem(context, vehicle?.catalogVariantId);
  const history = useQuery({ queryKey: [...key, 'vehicles', id, 'history', historyPage], enabled: !!id && mode === 'detail' && vehicle?.type !== 'TRAILER',
    queryFn: ({ signal }) => request(queryPath(path + '/odometer', { page: historyPage }), odometerPageSchema, { organizationId, signal }) });
  const save = useMutation({ mutationFn: (options: { method: 'POST' | 'PATCH'; body: unknown; suffix?: string }) =>
    request(path + (options.suffix ?? ''), vehicleSchema, { organizationId, ...options }),
    onSuccess: async row => {
      client.setQueryData([...key, 'vehicles', row.id], row);
      await client.invalidateQueries({ queryKey: key });
      setMode('detail');
      setHistoryPage(1);
      saved(id ? undefined : row.id);
    },
    onError: error => { if (error instanceof ApiError && error.status === 401) context.expire(); },
  });
  const canManage = (context.organization.role === 'OWNER' || context.organization.role === 'ADMIN') && !vehicle?.archivedAt;
  const readNumber = (value: number | null | undefined) => value?.toLocaleString(locale) ?? '—';

  function change(next: typeof mode) { save.reset(); setInvalid(false); setMode(next); }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setInvalid(false);
    const form = new FormData(event.currentTarget);
    if (mode === 'km' || mode === 'correction') {
      const schema = mode === 'correction' ? odometerCorrectionSchema : odometerInputSchema;
      const input = schema.safeParse({ km: formNumber(form, 'km'), ...(mode === 'correction' ? { reason: formText(form, 'reason') } : {}) });
      if (!input.success) { setInvalid(true); return; }
      save.mutate({ method: 'POST', body: input.data, suffix: mode === 'km' ? '/odometer' : '/odometer/correction' });
      return;
    }
    const input = vehicleInputSchema.safeParse({
      ...Object.fromEntries(textFields.map(field => [field, formText(form, field) || null])),
      ...Object.fromEntries(numberFields.map(field => [field, formNumber(form, field)])),
      plateCountry: formText(form, 'plateCountry').toUpperCase(), type: form.get('type'), status: form.get('status'),
      odometerKm: form.get('type') === 'TRAILER' ? null : formNumber(form, 'odometerKm'),
      catalogVariantId: formText(form, 'catalogVariantId') || null,
      registeredTechnical: {space:readSpace(form,vehicle?.registeredTechnical?.space),...Object.fromEntries([
        ...confirmedNumbers.map(field => [field, formNumber(form, field)]),
        ...['energy', 'axleConfiguration', 'trailerKind'].map(field => [field, formText(form, field) || null]),
      ])},
    });
    if (!input.success) { setInvalid(true); return; }
    if (id) {
      const { odometerKm, ...patch } = input.data;
      void odometerKm;
      save.mutate({ method: 'PATCH', body: patch });
    } else save.mutate({ method: 'POST', body: input.data });
  }

  const title = mode === 'edit' ? label(id ? 'editVehicle' : 'newVehicle') : vehicle?.plate ?? label('details');
  return <Dialog open drawer visibleTitle onOpenChange={open => { if (!open && !save.isPending) close(); }}
    title={title} className="private-workspace private-dialog" closeLabel={t.close}>
    {id && <OperationResult pending={detail.isPending} error={detail.error} retry={() => void detail.refetch()} />}
    {invalid && <p role="alert">{t.bad}</p>}
    {save.error && <p role="alert">{errorText(save.error)}</p>}
    {mode === 'edit' && <VehicleForm context={context} vehicle={vehicle} linked={catalog.data} pending={save.isPending} submit={submit}
      cancel={id ? () => change('detail') : close} />}
    {mode === 'detail' && vehicle && <section className="private-panel operations-detail">
      <p><StatusBadge muted={!!vehicle.archivedAt}>{vehicle.archivedAt ? t.archived : label(vehicle.status)}</StatusBadge></p>
      <dl>{[
        [label('type'), label(vehicle.type)], [label('plateCountry'), vehicle.plateCountry],
        [label('model'), vehicle.make + ' ' + vehicle.model], [label('modelYear'), vehicle.modelYear ?? '—'],
        [label('equipment'), vehicle.equipment ?? '—'], [label('payloadKg'), readNumber(vehicle.payloadKg)],
        [label('volumeM3'), readNumber(vehicle.volumeM3)], [label('pallets'), readNumber(vehicle.pallets)],
        [label('odometerKm'), readNumber(vehicle.odometerKm)], [label('activeTrip'), vehicle.activeTrip?.reference ?? '—'],
      ].map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
      {vehicle.registeredTechnical && Object.values(vehicle.registeredTechnical).some(value => value !== null) &&
        <details><summary>{catalogLabel('documents')}</summary><dl>{Object.entries(vehicle.registeredTechnical)
          .filter(([, value]) => value !== null).map(([key, value]) => <div key={key}>
            <dt>{catalogLabel(key)}</dt><dd>{typeof value === 'string' ? catalogLabel(value) : typeof value==='object' ? value?.body : readNumber(value)}</dd></div>)}</dl></details>}
      {catalog.data && <details><summary>{catalogLabel('catalogDetails')}</summary><CatalogSummary item={catalog.data} /></details>}
      {canManage && <div className="private-actions">
        <Button className="secondary" onClick={() => change('edit')}>{t.edit}</Button>
        <Button className="secondary" onClick={() => change('archive')}>{t.archive}</Button>
        {vehicle.type !== 'TRAILER' && <>
          <Button className="secondary" onClick={() => change('km')}>{label('recordKm')}</Button>
          <Button className="secondary" onClick={() => change('correction')}>{label('correctKm')}</Button>
        </>}
        <Button
          type="button"
          className="secondary"
          data-testid="fleet-open-smart-rest"
          onClick={() => {
            const href = context.demo
              ? '/app/routes'
              : `/private-workspace?view=routes&organization=${encodeURIComponent(organizationId)}`;
            window.location.assign(href);
          }}
        >
          Araç Kısıtlarıyla Mola &amp; Yakıt Planla
        </Button>
      </div>}
      {!context.demo && <details className="operations-history">
        <summary>Bakım planı ve servis geçmişi
          {vehicle.serviceLog?.some(e => maintenanceState(vehicle.serviceLog ?? [], e, vehicle.odometerKm, today) === 'DUE')
            && <strong> · Bakım zamanı geldi</strong>}
        </summary>
        <ul>{vehicle.serviceLog?.slice().reverse().map((entry, i) => <li key={i}>
          {entry.orderId && <strong>{({DUE:'Bakım zamanı', CLOSED:'Kapalı', PLANNED:'Planlandı', SERVICE:'Servis'})[
            maintenanceState(vehicle.serviceLog ?? [], entry, vehicle.odometerKm, today)]} · </strong>}
          {entry.dueKm !== undefined && <span>{entry.dueKm} km · </span>}
          {entry.date} · {entry.work} {canManage && entry.maintenanceExpenseId && ' · Gider bağlantısı ' + entry.maintenanceExpenseId} {entry.parts && ' · ' + entry.parts}
          {entry.intervalDays && <> · Sonraki bakım {new Date(Date.parse(entry.date) + entry.intervalDays * 86400000).toISOString().slice(0, 10)} ({entry.intervalDays} gün)</>}
        </li>)}</ul>
        {canManage && <form onSubmit={event => {
          event.preventDefault();
          const form = event.currentTarget;
          const fields = new FormData(form);
          save.mutate({ method: 'PATCH', body: { serviceEntry: {
            ...(fields.get('action') === 'plan' ? { orderId: crypto.randomUUID(),
              ...(fields.get('dueKm') ? { dueKm: Number(fields.get('dueKm')) } : {}) }
              : fields.get('action') ? { completes: fields.get('action') } : {}),
            ...(fields.get('expense') ? { maintenanceExpenseId: fields.get('expense') } : {}),
            date: fields.get('date'), work: fields.get('work'), parts: fields.get('parts'),
            intervalDays: fields.get('intervalDays') ? Number(fields.get('intervalDays')) : null,
          } } }, { onSuccess: () => form.reset() });
        }}>
          <FormField label="İşlem"><select name="action">
            <option value="">Servis kaydı</option>
            <option value="plan">Bakım emri aç</option>
            {vehicle.serviceLog?.filter(e => e.orderId && !vehicle.serviceLog?.some(s => s.completes === e.orderId))
              .map(e => <option key={e.orderId} value={e.orderId}>Kapat · {e.date} · {e.work}</option>)}
          </select></FormField>
          {vehicle.type !== 'TRAILER' && <FormField label="Bakım emri için sayaç eşiği (km)">
            <input name="dueKm" type="number" min={0} max={20000000} />
          </FormField>}
          <FormField label="Plan veya servis tarihi"><input name="date" type="date" required /></FormField>
          <FormField label="Arıza, bakım veya onarım"><input name="work" required maxLength={180} /></FormField>
          <FormField label="Servis kaydı için mevcut bakım gideri kimliği (isteğe bağlı)">
            <input name="expense" maxLength={36} />
          </FormField>
          <FormField label="Değişen parçalar"><input name="parts" maxLength={120} /></FormField>
          <FormField label="Bakım aralığı (gün)"><input name="intervalDays" type="number" min={1} max={3650} /></FormField>
          <Button type="submit" disabled={save.isPending}>Kaydet</Button>
        </form>}
      </details>}
      {vehicle.type !== 'TRAILER' && <section className="operations-history">
        <h2>{label('odometerHistory')}</h2>
        <OperationResult pending={history.isPending} error={history.error} retry={() => void history.refetch()} empty={history.data?.items.length === 0} />
        {history.data && <><ul>{history.data.items.map(row => <li key={row.id}>
          <strong>{readNumber(row.km)} km</strong>{row.previousKm !== null && <span> ({readNumber(row.previousKm)} → {readNumber(row.km)})</span>}
          <time dateTime={row.createdAt}>{new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(row.createdAt))}</time>
          {row.reason && <p>{row.reason}</p>}
        </li>)}</ul><OperationPager {...history.data} change={setHistoryPage} /></>}
      </section>}
      <VehicleDocumentCompliance context={context} vehicle={vehicle} />
    </section>}
    {mode === 'archive' && <section className="private-panel"><p>{label('archiveVehicleConfirm')}</p>
      <div className="private-actions"><Button className="secondary" disabled={save.isPending} onClick={() => change('detail')}>{t.cancel}</Button>
        <Button disabled={save.isPending} onClick={() => save.mutate({ method: 'PATCH', body: { archived: true } })}>{t.archive}</Button></div>
    </section>}
    {(mode === 'km' || mode === 'correction') && <form className="private-panel private-form" onSubmit={submit}>
      <FormField label={label('odometerKm')}><input name="km" type="number" min={0} max={20000000} defaultValue={vehicle?.odometerKm ?? undefined} required /></FormField>
      {mode === 'correction' && <FormField label={label('reason')}><textarea name="reason" required minLength={3} maxLength={240} /></FormField>}
      <div className="private-actions"><Button className="secondary" disabled={save.isPending} onClick={() => change('detail')}>{t.cancel}</Button>
        <Button type="submit" disabled={save.isPending}>{save.isPending ? t.loading : t.save}</Button></div>
    </form>}
  </Dialog>;
}

function VehicleForm({ context, vehicle, linked, submit, cancel, pending }: {
  context: OperationContext; vehicle?: Vehicle; linked?: CatalogItem; submit: (event: FormEvent<HTMLFormElement>) => void;
  cancel: () => void; pending: boolean;
}) {
  const { t, label } = useOperationsCopy();
  const { label: catalogLabel } = useCatalogCopy();
  const [type, setType] = useState<VehicleInput['type']>(vehicle?.type ?? 'RIGID');
  const [picked, setPicked] = useState<CatalogItem | null>();
  const active = picked === undefined ? linked : picked ?? undefined;
  const defaults = catalogVehicleDefaults(picked ?? undefined);
  return <form className="private-panel private-form" autoComplete="off" onSubmit={submit}>
    <FormField label={label('type')}><select name="type" value={type} onChange={event => {
      setType(vehicleTypeSchema.parse(event.target.value)); setPicked(null);
    }}>{vehicleTypeSchema.options.map(value => <option key={value} value={value}>{label(value)}</option>)}</select></FormField>
    <CatalogPicker key={type} context={context} category={type} selected={active} select={item => setPicked(item ?? null)} />
    <input type="hidden" name="catalogVariantId" value={picked === undefined ? vehicle?.catalogVariantId ?? '' : picked?.id ?? ''} />
    <div className="operations-form-grid">
      {textFields.map(field => {
        const inherited = field === 'make' ? defaults?.manufacturer : field === 'model' ? defaults?.name : undefined;
        return <FormField key={field + (field === 'make' || field === 'model' ? picked?.id ?? '' : '')} label={label(field)}><input name={field}
          defaultValue={inherited ?? vehicle?.[field] ?? ''} required={field !== 'equipment'}
          maxLength={field === 'plateCountry' ? 2 : field === 'plate' ? 24 : 80} /></FormField>;
      })}
      {numberFields.map(field => {
        const schema = vehicleInputSchema.shape[field].unwrap();
        const inherited = field === 'modelYear' ? undefined : defaults?.technical?.[field];
        return <FormField key={field + (field !== 'modelYear' ? picked?.id ?? '' : '')} label={label(field)}><input name={field} type="number" min={field === 'modelYear' ? 1900 : field === 'volumeM3' ? 0.01 : 1}
          max={schema.maxValue ?? undefined} step={field === 'volumeM3' ? '0.01' : 1} defaultValue={inherited ?? vehicle?.[field] ?? undefined} /></FormField>;
      })}
      {!vehicle && type !== 'TRAILER' && <FormField label={label('odometerKm')}><input name="odometerKm" type="number" min={0} max={20000000} /></FormField>}
      <FormField label={t.status}><select name="status" defaultValue={vehicle?.baseStatus ?? 'AVAILABLE'}>
        {vehicleBaseStatusSchema.options.map(value => <option key={value} value={value}>{label(value)}</option>)}</select></FormField>
    </div>
    <SpaceFields key={'space-'+(picked?.id??'manual')} value={vehicle?.registeredTechnical?.space ?? (defaults?.technical?.bodyKind ? {
      body:defaults.technical.bodyKind==='PICKUP'?'OPEN':'PANEL',source:defaults.sourceRef.slice(0,120),
      equipment:[], powertrain:catalogPowertrain(defaults),lengthMm:defaults.technical.bayLengthMm??undefined,
      widthMm:defaults.technical.bayWidthMm??undefined,heightMm:defaults.technical.bayHeightMm??undefined,
      externalMm:defaults.technical.lengthMm && defaults.technical.widthMm && defaults.technical.heightMm ?
        [defaults.technical.lengthMm,defaults.technical.widthMm,defaults.technical.heightMm] : undefined
    }:undefined)}/>
    <details className="catalog-picker"><summary>{catalogLabel('documents')}</summary>
      <div className="finance-fields" key={type}>
        {confirmedNumbers.filter(field => field !== 'maxCombinationKg' || type !== 'TRAILER').map(field =>
          <FormField key={field} label={catalogLabel(field)}><input name={field} type="number" min={1}
            max={field === 'heightMm' ? 50000 : 150000} defaultValue={vehicle?.registeredTechnical?.[field] ?? undefined} /></FormField>)}
        <FormField label={catalogLabel('axleConfiguration')}><input name="axleConfiguration"
          defaultValue={vehicle?.registeredTechnical?.axleConfiguration ?? undefined} maxLength={80} /></FormField>
        {type === 'TRAILER' ? <FormField label={catalogLabel('trailerKind')}><select name="trailerKind"
          defaultValue={vehicle?.registeredTechnical?.trailerKind ?? ''}><option value="">{catalogLabel('none')}</option>
          {trailerKind.options.map(value => <option key={value} value={value}>{catalogLabel(value)}</option>)}</select></FormField>
          : <FormField label={catalogLabel('energy')}><select name="energy" disabled={!!catalogPowertrain(defaults)} defaultValue={vehicle?.registeredTechnical?.energy ?? ''}>
            <option value="">{catalogLabel('none')}</option>
            {energySchema.options.map(value => <option key={value} value={value}>{catalogLabel(value)}</option>)}</select></FormField>}
      </div>
    </details>
    {picked && <FormField key={picked.id} label={catalogLabel('verified')}><input type="checkbox" required /></FormField>}
    <div className="private-actions"><Button className="secondary" disabled={pending} onClick={cancel}>{t.cancel}</Button>
      <Button type="submit" disabled={pending}>{pending ? t.loading : t.save}</Button></div>
  </form>;
}

function VehicleDocumentCompliance({ context, vehicle }: { context: OperationContext; vehicle: Vehicle }) {
  const request = useWorkspaceRequest();
  const docsApi = useDocumentsApi(request);
  const { d, tr, labelOrKey } = useDocumentsCopy();
  const router = useRouter();
  const orgId = context.organization.id;
  const entityKind = vehicle.type === 'TRAILER' ? 'TRAILER' : 'VEHICLE';
  const today = new Date().toISOString().slice(0, 10);

  const docsQuery = useQuery({
    queryKey: [...operationKey(context.userId, orgId), 'vehicle-docs', vehicle.id],
    queryFn: ({ signal }) => docsApi.listDocuments(orgId, { entityKind, entityId: vehicle.id, limit: 20 }, signal),
  });

  const evalQuery = useQuery({
    queryKey: [...operationKey(context.userId, orgId), 'vehicle-compliance', vehicle.id],
    queryFn: () =>
      docsApi.evaluateRequirements(orgId, {
        todayUtc: today,
        plannedTransportDate: today,
        ...(vehicle.type === 'TRAILER' ? { trailerId: vehicle.id } : { vehicleId: vehicle.id }),
      }),
  });

  function openArchiveUpload() {
    const qs = new URLSearchParams({ docTab: 'archive', docEntityKind: entityKind, docEntityId: vehicle.id });
    if (context.demo) router.push(`/app/documents?${qs.toString()}`);
    else {
      qs.set('view', 'documents');
      qs.set('organization', orgId);
      router.push(`/private-workspace?${qs.toString()}`);
    }
  }

  return (
    <section className="operations-history" data-testid="vehicle-documents-panel">
      <div className="private-section-head">
        <h2>{d('tabCompliance')}</h2>
        {context.organization.role !== 'VIEWER' && (
          <Button className="secondary" type="button" onClick={openArchiveUpload}>{d('uploadDocument')}</Button>
        )}
      </div>
      {evalQuery.data && (
        <div className="docs-compliance-box">
          <p>
            <StatusBadge muted={evalQuery.data.overallStatus !== 'COMPLIANT_VERIFIED'}>
              {labelOrKey(evalQuery.data.overallStatus)}
            </StatusBadge>
          </p>
          <ul className="account-records">
            {evalQuery.data.items.filter(i => i.complianceStatus !== 'NOT_APPLICABLE').map((item, idx) => (
              <li key={item.ruleKey + idx}>
                <div>
                  <strong>{d(item.requiredCategory)}</strong> · {labelOrKey(item.complianceStatus)}
                  <p className="finance-meta">{tr('Geçerlilik:', 'Valid until:', 'Gültig bis:')} {item.validUntil ?? '—'}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {docsQuery.data && docsQuery.data.items.length > 0 && (
        <ul className="account-records" style={{ marginTop: 8 }}>
          {docsQuery.data.items.map(doc => (
            <li key={doc.id}>
              <div>
                <strong>{doc.title}</strong> ({d(doc.category)}) · {labelOrKey(doc.verificationStatus)}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
