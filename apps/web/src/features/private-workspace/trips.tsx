import { TripGps } from './trip-gps';
import { useWorkspaceRequest } from './workspace-request';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { tripQuerySchema, tripSchema, tripStatusSchema, tripTransitionSchema, tripTransitions, type Trip, type TripItem, type TripQuery, type TripTransition } from '@freightos/contracts';
import { Plus } from 'lucide-react';
import { PageHeader } from '@/components/shell/app-shell';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { StatusBadge, Toast } from '@/components/ui/feedback';
import { FilterBar } from '@/components/ui/filter-bar';
import { FormField } from '@/components/ui/form-field';
import { ApiError } from './api-client';
import { useDocumentsApi } from './documents-api';
import { useDocumentsCopy } from './documents-copy';
import { useOperationsApi } from './operations-api';
import { useFinanceCopy } from './finance-copy';
import { openFinance } from './finance-ui';
import { useOperationsCopy } from './operations-copy';
import { formatOperationTime } from './operations-time';
import { formNumber, formText, operationKey, OperationPager, OperationResult, OperationTable, type OperationContext } from './operations-ui';
import { TripEditor, TripWarnings, type BookingTrip } from './trip-editor';
import { AlertTriangle } from 'lucide-react';
import Link from 'next/link';

const defaults = tripQuerySchema.parse({});
const lane = (trip: TripItem) => trip.snapshot.originCity + ' → ' + trip.snapshot.destinationCity;

export function Trips({ booking, clearBooking, ...context }: OperationContext & { booking?: BookingTrip; clearBooking?: () => void }) {
  const { operationApi, tripContextOptions } = useOperationsApi();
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
    <FilterBar className="private-filter-bar"><form className="private-actions private-filters operation-filters" onSubmit={event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      setFilters(tripQuerySchema.parse({ search: formText(form, 'search') || undefined, status: form.get('status') || undefined, sort: form.get('sort') }));
    }}>
      <FormField label={label('tripSearch')}><input name="search" type="search" maxLength={80} /></FormField>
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
    {(dialog || booking) && timeZone && <TripDialog key={dialog ?? booking?.freightId} context={context}
      id={dialog && dialog !== 'new' ? dialog : undefined} booking={booking} timeZone={timeZone}
      close={() => { setDialog(null); if (booking) clearBooking?.(); }}
      saved={created => { if (booking) clearBooking?.(); setNotice(true); setDialog(created.id); }} />}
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
  const tone =
    trip.status === 'COMPLETED' || trip.status === 'DELIVERED'
      ? 'success'
      : trip.status === 'IN_TRANSIT' || trip.status === 'LOADING'
        ? 'info'
        : trip.status === 'PLANNED'
          ? 'warning'
          : trip.status === 'CANCELLED'
            ? 'danger'
            : 'neutral';
  return <StatusBadge tone={tone} muted={trip.status === 'DRAFT' || trip.status === 'CANCELLED'}>{label(trip.status)}</StatusBadge>;
}

export function TripDialog({ context, id, timeZone, close, saved, booking }: {
  context: OperationContext; id?: string; timeZone: string; close: () => void; saved: (trip: Trip) => void; booking?: BookingTrip;
}) {
  const request = useWorkspaceRequest();
  const { t, label } = useOperationsCopy();
  const [mode, setMode] = useState<'detail' | 'editor'>(id ? 'detail' : 'editor');
  const [busy, setBusy] = useState(false);
  const key = operationKey(context.userId, context.organization.id);
  const detail = useQuery({ queryKey: [...key, 'trip', id], enabled: !!id, queryFn: ({ signal }) =>
    request('/trips/' + id, tripSchema, { organizationId: context.organization.id, signal }) });
  const trip = detail.data;
  const canDispatch = context.organization.role !== 'VIEWER';
  return <Dialog open drawer visibleTitle onOpenChange={open => { if (!open && !busy) close(); }}
    title={mode === 'editor' ? label(id ? 'editTrip' : 'newTrip') : trip?.reference ?? label('details')}
    className="private-workspace private-dialog" closeLabel={t.close}>
    {id && <OperationResult pending={detail.isPending} error={detail.error}
      retry={() => detail.error instanceof ApiError && detail.error.status === 401 ? context.expire() : void detail.refetch()} />}
    {mode === 'editor' && (!id || trip) && <TripEditor context={context} timeZone={timeZone} trip={trip} booking={booking} setBusy={setBusy}
      close={id ? () => setMode('detail') : close} saved={row => { setMode('detail'); saved(row); }} />}
    {mode === 'detail' && trip && <TripDetail trip={trip} timeZone={timeZone} context={context} setBusy={setBusy}
      saved={saved} edit={canDispatch && (trip.status === 'DRAFT' || trip.status === 'PLANNED') ? () => setMode('editor') : undefined} />}
  </Dialog>;
}

function TripDetail({ trip, timeZone, edit, context, setBusy, saved }: {
  trip: Trip; timeZone: string; edit?: () => void; context: OperationContext;
  setBusy: (value: boolean) => void; saved: (trip: Trip) => void;
}) {
  const { t, label, locale } = useOperationsCopy();
  const finance = useFinanceCopy();
  return <section className="private-panel operations-detail">
    <p><TripBadge trip={trip} /></p>
    {!context.demo && trip.status === 'IN_TRANSIT' && <TripGps key={trip.id} trip={trip} dispatch={context.organization.role !== 'VIEWER'} organizationId={context.organization.id} />}
    {(context.demo || trip.status !== 'IN_TRANSIT') && (
      <div
        className="route-synthetic-banner"
        role="status"
        data-testid="trip-route-unavailable"
        style={{ margin: '8px 0' }}
      >
        <AlertTriangle size={15} aria-hidden="true" />
        <span>
          {context.demo
            ? `${trip.snapshot.originCity} → ${trip.snapshot.destinationCity}: ${locale === 'en' ? 'Demo trip has no live GPS or saved road geometry. Straight lines are not drawn.' : locale === 'de' ? 'Demo-Fahrt ohne Live-GPS oder gespeicherte Routengeometrie.' : 'Demo seferde canlı GPS veya kayıtlı rota geometrisi yok; düz çizgi çizilmez.'}`
            : `${trip.snapshot.originCity} → ${trip.snapshot.destinationCity}: ${locale === 'en' ? 'Live GPS is available only while IN_TRANSIT with driver consent. No route geometry attached.' : locale === 'de' ? 'Live-GPS nur während IN_TRANSIT mit Fahrerzustimmung.' : 'Canlı GPS yalnızca Yolda (IN_TRANSIT) ve sürücü onayıyla aktiftir. Kayıtlı rota geometrisi bağlı değil.'}`}
          {' · '}
          <Link href="/map-demo" style={{ color: 'inherit', textDecoration: 'underline' }}>
            {locale === 'en' ? 'Isolated 3D demo' : locale === 'de' ? 'Separates 3D-Demo' : 'Ayrı 3D demo'}
          </Link>
        </span>
      </div>
    )}
    <dl>{[
      [t.route, lane(trip)], [label('freightChoice'), trip.snapshot.cargo + ' · ' + trip.snapshot.weightKg.toLocaleString(locale) + ' kg'],
      [label('vehicle'), trip.vehiclePlate], [label('TRAILER'), trip.trailerPlate ?? '—'], [label('driver'), trip.driverName],
      [label('plannedPickup'), formatOperationTime(trip.plannedPickup, locale, timeZone)],
      [label('plannedDelivery'), formatOperationTime(trip.plannedDelivery, locale, timeZone)],
      [label('startedAt'), trip.startedAt ? formatOperationTime(trip.startedAt, locale, timeZone) : '—'],
      [label('deliveredAt'), trip.deliveredAt ? formatOperationTime(trip.deliveredAt, locale, timeZone) : '—'],
      [label('startKm'), trip.startKm?.toLocaleString(locale) ?? '—'], [label('endKm'), trip.endKm?.toLocaleString(locale) ?? '—'],
      [label('requiredEquipment'), trip.requiredEquipment ?? '—'], [label('tripNote'), trip.note ?? '—'],
    ].map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
    <TripWarnings warnings={trip.warnings} />
    <div className="private-actions">
      {edit && <Button className="secondary" onClick={edit}>{t.edit}</Button>}
      {context.organization.role !== 'VIEWER' && <Button className="secondary" onClick={() => openFinance('financeTrip', trip.id)}>{finance.label('analysis')}</Button>}
    </div>
    <TripDocumentsTrustPanel trip={trip} context={context} />
    {context.organization.role !== 'VIEWER' && tripTransitions[trip.status].length > 0 &&
      <TripStatusForm key={trip.version} trip={trip} context={context} setBusy={setBusy} saved={saved} />}
    <section className="operations-history">
      <h2>{label('statusHistory')}</h2>
      <ol>{trip.events.map(event => <li key={event.id}>
        <strong>{event.previous ? label(event.previous) + ' → ' : ''}{label(event.next)}</strong>
        <time dateTime={event.recordedAt}>{formatOperationTime(event.recordedAt, locale, timeZone)}</time>
        {event.reason && <p>{event.reason}</p>}
      </li>)}</ol>
    </section>
  </section>;
}

function TripStatusForm({ trip, context, setBusy, saved }: {
  trip: Trip; context: OperationContext; setBusy: (value: boolean) => void; saved: (trip: Trip) => void;
}) {
  const request = useWorkspaceRequest();
  const { t, label, errorText } = useOperationsCopy();
  const options = tripTransitions[trip.status];
  const [status, setStatus] = useState(options[0]);
  const [invalid, setInvalid] = useState(false);
  const client = useQueryClient();
  const organizationId = context.organization.id;
  const key = operationKey(context.userId, organizationId);
  const change = useMutation({
    mutationFn: (body: TripTransition) => request('/trips/' + trip.id + '/status', tripSchema, { organizationId, method: 'PATCH', body }),
    onMutate: () => setBusy(true),
    onSuccess: row => {
      client.setQueryData([...key, 'trip', row.id], row);
      void client.invalidateQueries({ queryKey: key });
      saved(row);
    },
    onError: error => { if (error instanceof ApiError && error.status === 401) context.expire(); },
    onSettled: () => setBusy(false),
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const parsed = tripTransitionSchema.safeParse({ status, version: trip.version, km: formNumber(data, 'km') ?? undefined,
      reason: formText(data, 'reason') || undefined });
    setInvalid(!parsed.success);
    if (parsed.success) change.mutate(parsed.data);
  }
  return <form className="private-form trip-status-form" onSubmit={submit}>
    <h2>{label('changeTripStatus')}</h2>
    <FormField label={t.status}><select name="status" value={status} disabled={change.isPending}
      onChange={event => { setStatus(tripStatusSchema.parse(event.target.value)); setInvalid(false); change.reset(); }}>
      {options.map(option => <option key={option} value={option}>{label(option)}</option>)}
    </select></FormField>
    {(status === 'LOADING' || status === 'DELIVERED') &&
      <FormField label={label(status === 'LOADING' ? 'startKm' : 'endKm')}><input name="km" type="number" min={trip.startKm ?? 0} max={20000000} /></FormField>}
    <FormField label={label('reason')}><textarea name="reason" required={status === 'CANCELLED'} minLength={3} maxLength={240} /></FormField>
    {invalid && <p role="alert">{t.bad}</p>}
    {change.error && <p role="alert">{errorText(change.error)}</p>}
    <div className="private-actions"><Button type="submit" disabled={change.isPending}>{change.isPending ? t.loading : label('confirmStatus')}</Button></div>
  </form>;
}

function TripDocumentsTrustPanel({ trip, context }: { trip: Trip; context: OperationContext }) {
  const request = useWorkspaceRequest();
  const docsApi = useDocumentsApi(request);
  const { d, tr, locale, labelOrKey, errorText } = useDocumentsCopy();
  const router = useRouter();
  const orgId = context.organization.id;
  const canDispatch = context.organization.role !== 'VIEWER';
  const [createdTokenUrl, setCreatedTokenUrl] = useState<string | null>(null);

  const docsQuery = useQuery({
    queryKey: [...operationKey(context.userId, orgId), 'trip-docs', trip.id],
    queryFn: ({ signal }) => docsApi.listDocuments(orgId, { entityKind: 'TRIP', entityId: trip.id, limit: 20 }, signal),
  });
  const cmrQuery = useQuery({
    queryKey: [...operationKey(context.userId, orgId), 'trip-cmr', trip.id],
    queryFn: ({ signal }) => docsApi.listCmrs(orgId, trip.id, signal),
  });
  const epodQuery = useQuery({
    queryKey: [...operationKey(context.userId, orgId), 'trip-epod', trip.id],
    queryFn: ({ signal }) => docsApi.listTripEpods(orgId, trip.id, signal),
  });
  const disputesQuery = useQuery({
    queryKey: [...operationKey(context.userId, orgId), 'trip-disputes', trip.id],
    queryFn: ({ signal }) => docsApi.listWaitDisputes(orgId, trip.id, signal),
  });
  const trackingQuery = useQuery({
    queryKey: [...operationKey(context.userId, orgId), 'trip-tracking', trip.id],
    queryFn: ({ signal }) => docsApi.listTrackingLinks(orgId, trip.id, signal),
  });

  const createTrackingMut = useMutation({
    mutationFn: () =>
      docsApi.createTrackingLink(orgId, {
        tripId: trip.id,
        allowEpodSummary: true,
        allowCmrStatus: true,
        redactFinancials: true,
        redactDriverIdentity: true,
        expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
      }),
    onSuccess: res => {
      setCreatedTokenUrl(`/track#token=${res.token}`);
      void trackingQuery.refetch();
    },
  });

  const revokeTrackingMut = useMutation({
    mutationFn: (id: string) => docsApi.revokeTrackingLink(orgId, id),
    onSuccess: () => void trackingQuery.refetch(),
  });

  function jumpToDocuments(docTab: string) {
    const qs = new URLSearchParams({ docTab, docTripId: trip.id });
    if (context.demo) {
      router.push(`/app/documents?${qs.toString()}`);
    } else {
      qs.set('view', 'documents');
      qs.set('organization', orgId);
      router.push(`/private-workspace?${qs.toString()}`);
    }
  }

  return (
    <section className="operations-history" data-testid="trip-documents-panel">
      <h2>{d('documentsHub')}</h2>
      <div className="private-actions" style={{ marginBottom: 10 }}>
        <Button className="secondary" type="button" onClick={() => jumpToDocuments('cmr')}>
          {d('tabCmr')} ({cmrQuery.data?.length ?? 0})
        </Button>
        <Button className="secondary" type="button" onClick={() => jumpToDocuments('epod')}>
          {d('tabEpod')} ({epodQuery.data?.length ?? 0})
        </Button>
        <Button className="secondary" type="button" onClick={() => jumpToDocuments('disputes')}>
          {d('tabDisputes')} ({disputesQuery.data?.length ?? 0})
        </Button>
        <Button className="secondary" type="button" onClick={() => jumpToDocuments('archive')}>
          {d('tabArchive')} ({docsQuery.data?.items.length ?? 0})
        </Button>
        <Button
          className="secondary"
          type="button"
          data-testid="trip-open-smart-rest"
          onClick={() =>
            router.push(
              context.demo
                ? '/app/routes'
                : `/private-workspace?view=routes&organization=${encodeURIComponent(orgId)}`,
            )
          }
        >
          Akıllı Mola (TR KTY Md. 98)
        </Button>
      </div>

      {cmrQuery.data && cmrQuery.data.length > 0 && (
        <p className="finance-meta">
          CMR: {cmrQuery.data.map(c => `${c.cmrNumber} (${labelOrKey(c.status)} / ${labelOrKey(c.legalValidityStatus)})`).join(', ')}
        </p>
      )}
      {epodQuery.data && epodQuery.data.length > 0 && (
        <p className="finance-meta">
          ePOD: {epodQuery.data.filter(e => e.isCurrent).map(e => `#${e.stopSequence} ${d(e.deliveryStatus)} (${labelOrKey(e.verificationStatus)})`).join(', ')}
        </p>
      )}

      <div className="docs-compliance-box" style={{ marginTop: 10 }}>
        <div className="private-section-head">
          <h3>{d('trackingLinks')}</h3>
          {canDispatch && !context.demo && (
            <Button className="secondary" type="button" disabled={createTrackingMut.isPending} onClick={() => createTrackingMut.mutate()}>
              {d('createTrackingLink')}
            </Button>
          )}
        </div>
        {createdTokenUrl && (
          <p className="private-toast" role="status">
            {tr('Takip Bağlantısı:', 'Tracking URL:', 'Tracking-URL:')} <code>{createdTokenUrl}</code> ({locale.toUpperCase()})
          </p>
        )}
        {createTrackingMut.error && <p role="alert">{errorText(createTrackingMut.error)}</p>}
        {trackingQuery.data && trackingQuery.data.length > 0 && (
          <ul className="account-records">
            {trackingQuery.data.map(link => (
              <li key={link.id}>
                <div style={{ flex: '1 1 200px' }}>
                  <span>{link.id.slice(0, 8)}… · {link.revokedAt ? d('revokedAt') : d('ACTIVE')}</span>
                  <small style={{ display: 'block' }}>{tr('Bitiş:', 'Expires:', 'Ablauf:')} {link.expiresAt.slice(0, 10)}</small>
                </div>
                {canDispatch && !link.revokedAt && (
                  <Button className="secondary button-danger" type="button" onClick={() => revokeTrackingMut.mutate(link.id)}>
                    {d('revokeTrackingLink')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
