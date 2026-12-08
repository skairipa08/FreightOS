import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { tripQuerySchema, tripSchema, tripStatusSchema, type Trip, type TripItem, type TripQuery } from '@freightos/contracts';
import { Plus } from 'lucide-react';
import { PageHeader } from '@/components/shell/app-shell';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { StatusBadge, Toast } from '@/components/ui/feedback';
import { FilterBar } from '@/components/ui/filter-bar';
import { FormField } from '@/components/ui/form-field';
import { ApiError, request } from './api-client';
import { operationApi, tripContextOptions } from './operations-api';
import { useOperationsCopy } from './operations-copy';
import { formatOperationTime } from './operations-time';
import { formText, operationKey, OperationPager, OperationResult, OperationTable, type OperationContext } from './operations-ui';
import { TripEditor, TripWarnings } from './trip-editor';

const defaults = tripQuerySchema.parse({});
const lane = (trip: TripItem) => trip.snapshot.originCity + ' → ' + trip.snapshot.destinationCity;

export function Trips(context: OperationContext) {
  const { organization, userId, expire } = context;
  const { t, label } = useOperationsCopy();
  const [filters, setFilters] = useState<TripQuery>(defaults);
  const [dialog, setDialog] = useState<string | null>(null);
  const [notice, setNotice] = useState(false);
  const key = operationKey(userId, organization.id);
  const canDispatch = organization.role !== 'VIEWER';
  const company = useQuery(tripContextOptions(context));
  const list = useQuery({ queryKey: [...key, 'trips', filters], queryFn: ({ signal }) =>
    operationApi.trips(organization.id, filters, signal) });
  const error = list.error ?? company.error;
  const timeZone = company.data?.timeZone;
  return <section>
    <PageHeader title={label('trips')} actions={canDispatch && <Button disabled={!timeZone} onClick={() => { setNotice(false); setDialog('new'); }}>
      <Plus size={17} aria-hidden="true" />{label('newTrip')}</Button>} />
    <FilterBar className="private-filter-bar"><form className="private-actions private-filters" onSubmit={event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      setFilters(tripQuerySchema.parse({ search: formText(form, 'search') || undefined, status: form.get('status') || undefined, sort: form.get('sort') }));
    }}>
      <FormField label={t.search}><input name="search" type="search" maxLength={80} /></FormField>
      <FormField label={t.status}><select name="status"><option value="">{label('all')}</option>
        {tripStatusSchema.options.map(value => <option key={value} value={value}>{label(value)}</option>)}</select></FormField>
      <FormField label={t.order}><select name="sort"><option value="newest">{t.newest}</option>
        <option value="pickup">{label('plannedPickup')}</option><option value="delivery">{label('plannedDelivery')}</option></select></FormField>
      <Button className="secondary" type="submit">{t.search}</Button>
    </form></FilterBar>
    {notice && <Toast>{label('saved')}</Toast>}
    <OperationResult pending={list.isPending || company.isPending} error={error}
      retry={() => { if (error instanceof ApiError && error.status === 401) expire(); else { void list.refetch(); void company.refetch(); } }}
      empty={list.data?.items.length === 0} />
    {timeZone && list.data && <>
      {list.data.items.length > 0 && <TripTable items={list.data.items} timeZone={timeZone} open={id => { setNotice(false); setDialog(id); }} />}
      <OperationPager {...list.data} change={page => setFilters(value => ({ ...value, page }))} />
    </>}
    {dialog && timeZone && <TripDialog key={dialog} context={context} id={dialog === 'new' ? undefined : dialog} timeZone={timeZone}
      close={() => setDialog(null)} saved={created => { setNotice(true); setDialog(created.id); }} />}
  </section>;
}

export function TripTable({ items, timeZone, open }: { items: TripItem[]; timeZone: string; open: (id: string) => void }) {
  const { t, label, locale } = useOperationsCopy();
  return <OperationTable title={label('trips')} items={items} fields={[
    { id: 'reference', label: label('reference'), render: trip => <strong translate="no">{trip.reference}</strong> },
    { id: 'lane', label: t.route, render: trip => <>{lane(trip)}<small>{trip.snapshot.cargo}</small></> },
    { id: 'pickup', label: label('plannedPickup'), render: trip => <time dateTime={trip.plannedPickup}>{formatOperationTime(trip.plannedPickup, locale, timeZone)}</time> },
    { id: 'assignment', label: label('assignments'), render: trip => <>{trip.vehiclePlate}{trip.trailerPlate && ' / ' + trip.trailerPlate}<small>{trip.driverName}</small></> },
    { id: 'status', label: t.status, render: trip => <TripBadge trip={trip} /> },
    { id: 'actions', label: t.actions, render: trip => <Button className="secondary" onClick={() => open(trip.id)}>{label('details')}</Button> },
  ]} />;
}

export function TripBadge({ trip }: { trip: TripItem }) {
  const { label } = useOperationsCopy();
  return <StatusBadge muted={trip.status === 'DRAFT' || trip.status === 'CANCELLED'}>{label(trip.status)}</StatusBadge>;
}

export function TripDialog({ context, id, timeZone, close, saved }: {
  context: OperationContext; id?: string; timeZone: string; close: () => void; saved: (trip: Trip) => void;
}) {
  const { t, label } = useOperationsCopy();
  const [mode, setMode] = useState<'detail' | 'editor'>(id ? 'detail' : 'editor');
  const [busy, setBusy] = useState(false);
  const key = operationKey(context.userId, context.organization.id);
  const detail = useQuery({ queryKey: [...key, 'trip', id], enabled: !!id, queryFn: ({ signal }) =>
    request('/trips/' + id, tripSchema, { organizationId: context.organization.id, signal }) });
  const trip = detail.data;
  const canDispatch = context.organization.role !== 'VIEWER';
  return <Dialog open drawer onOpenChange={open => { if (!open && !busy) close(); }}
    title={mode === 'editor' ? label(id ? 'editTrip' : 'newTrip') : trip?.reference ?? label('details')}
    className="private-workspace private-dialog" closeLabel={t.close}>
    {id && <OperationResult pending={detail.isPending} error={detail.error}
      retry={() => detail.error instanceof ApiError && detail.error.status === 401 ? context.expire() : void detail.refetch()} />}
    {mode === 'editor' && (!id || trip) && <TripEditor context={context} timeZone={timeZone} trip={trip} setBusy={setBusy}
      close={id ? () => setMode('detail') : close} saved={row => { setMode('detail'); saved(row); }} />}
    {mode === 'detail' && trip && <TripDetail trip={trip} timeZone={timeZone} edit={
      canDispatch && (trip.status === 'DRAFT' || trip.status === 'PLANNED') ? () => setMode('editor') : undefined} />}
  </Dialog>;
}

function TripDetail({ trip, timeZone, edit }: { trip: Trip; timeZone: string; edit?: () => void }) {
  const { t, label, locale } = useOperationsCopy();
  return <section className="private-panel operations-detail">
    <p><TripBadge trip={trip} /></p>
    <dl>{[
      [t.route, lane(trip)], [label('freightChoice'), trip.snapshot.cargo + ' · ' + trip.snapshot.weightKg.toLocaleString(locale) + ' kg'],
      [label('vehicle'), trip.vehiclePlate], [label('TRAILER'), trip.trailerPlate ?? '—'], [label('driver'), trip.driverName],
      [label('plannedPickup'), formatOperationTime(trip.plannedPickup, locale, timeZone)],
      [label('plannedDelivery'), formatOperationTime(trip.plannedDelivery, locale, timeZone)],
      [label('requiredEquipment'), trip.requiredEquipment ?? '—'], [label('tripNote'), trip.note ?? '—'],
    ].map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
    <TripWarnings warnings={trip.warnings} />
    {edit && <div className="private-actions"><Button className="secondary" onClick={edit}>{t.edit}</Button></div>}
  </section>;
}
