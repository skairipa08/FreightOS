import { useWorkspaceRequest } from './workspace-request';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { tripCheckSchema, tripInputSchema, tripSchema, type Trip, type TripInput } from '@freightos/contracts';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { ApiError } from './api-client';
import { useOperationsApi } from './operations-api';
import { useOperationsCopy } from './operations-copy';
import { formatOperationTime, organizationInstant, organizationLocalTime } from './operations-time';
import { formText, operationKey, OperationPager, OperationResult, type OperationContext } from './operations-ui';

type Option = { id: string; text: string; type?: string; towing?:boolean };
type PickerKind = 'freightChoice' | 'vehicle' | 'TRAILER' | 'driver';
type Window = { from: string; to: string; excludeTripId?: string };
export type BookingTrip = { freightId: string; pickupAt: string; deliveryAt: string; title: string };

export function TripEditor({ context, timeZone, trip, close, saved, setBusy, booking }: {
  context: OperationContext; timeZone: string; trip?: Trip; booking?: BookingTrip;
  close: () => void; saved: (trip: Trip) => void; setBusy: (value: boolean) => void;
}) {
  const request = useWorkspaceRequest();
  const { t, label, locale, errorText } = useOperationsCopy();
  const [step, setStep] = useState(1);
  const [load, setLoad] = useState<Option | null>(trip ? { id: trip.freightId, text: trip.snapshot.cargo }
    : booking ? { id: booking.freightId, text: booking.title } : null);
  const [vehicle, setVehicle] = useState<Option | null>(trip ? { id: trip.vehicleId, text: trip.vehiclePlate, type: trip.trailerId ? 'TRACTOR' : undefined } : null);
  const [trailer, setTrailer] = useState<Option | null>(trip?.trailerId ? { id: trip.trailerId, text: trip.trailerPlate ?? '' } : null);
  const [driver, setDriver] = useState<Option | null>(trip ? { id: trip.driverId, text: trip.driverName } : null);
  const [timing, setTiming] = useState({
    pickup: trip || booking ? organizationLocalTime(trip?.plannedPickup ?? booking!.pickupAt, timeZone) : '',
    delivery: trip || booking ? organizationLocalTime(trip?.plannedDelivery ?? booking!.deliveryAt, timeZone) : '',
  });
  const [setup, setSetup] = useState<{ requiredEquipment: string | null; note: string | null; status: 'PLANNED' | 'DRAFT' }>({
    requiredEquipment: trip?.requiredEquipment ?? null, note: trip?.note ?? null, status: trip?.status === 'DRAFT' ? 'DRAFT' : 'PLANNED',
  });
  const [timeError, setTimeError] = useState(false);
  const [selectionError, setSelectionError] = useState(false);
  const [submission, setSubmission] = useState<TripInput | null>(null);
  const client = useQueryClient();
  const organizationId = context.organization.id;
  const key = operationKey(context.userId, organizationId);
  const path = '/trips' + (trip ? '/' + trip.id : '');
  const expire = (error: Error) => { if (error instanceof ApiError && error.status === 401) context.expire(); };
  const check = useMutation({
    mutationFn: (body: TripInput) => request(path + '/check', tripCheckSchema, { organizationId, method: 'POST', body }),
    onMutate: () => setBusy(true),
    onSuccess: (_, body) => { setSubmission(body); setStep(3); },
    onError: expire,
    onSettled: () => setBusy(false),
  });
  const save = useMutation({
    mutationFn: (body: TripInput) => request(path, tripSchema, {
      organizationId, method: trip ? 'PATCH' : 'POST', body: trip ? { ...body, version: trip.version } : body,
    }),
    onMutate: () => setBusy(true),
    onSuccess: row => {
      client.setQueryData([...key, 'trip', row.id], row);
      void client.invalidateQueries({ queryKey: key });
      saved(row);
    },
    onError: expire,
    onSettled: () => setBusy(false),
  });

  const pickup = booking?.pickupAt ?? organizationInstant(timing.pickup, timeZone);
  const delivery = booking?.deliveryAt ?? organizationInstant(timing.delivery, timeZone);
  const window = pickup && delivery ? { from: pickup, to: delivery, excludeTripId: trip?.id } : undefined;
  const busy = check.isPending || save.isPending;

  function advance(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTimeError(!pickup || !delivery || pickup >= delivery);
    setSelectionError(!load);
    if (load && pickup && delivery && pickup < delivery) setStep(2);
  }

  function validate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const options = {
      requiredEquipment: formText(form, 'requiredEquipment') || null,
      note: formText(form, 'note') || null,
      status: form.get('status') === 'DRAFT' ? 'DRAFT' as const : 'PLANNED' as const,
    };
    setSetup(options);
    const parsed = tripInputSchema.safeParse({
      freightId: load?.id, vehicleId: vehicle?.id, trailerId: trailer?.id ?? null, driverId: driver?.id,
      plannedPickup: pickup, plannedDelivery: delivery, ...options,
    });
    setSelectionError(!parsed.success);
    if (parsed.success) check.mutate(parsed.data);
  }

  return <div className="operations-wizard">
    <ol className="trip-steps">
      {(['loadStep', 'assignmentStep', 'reviewStep'] as const).map((name, index) =>
        <li key={name} aria-current={step === index + 1 ? 'step' : undefined}><span>{index + 1}</span>{label(name)}</li>)}
    </ol>
    {selectionError && <p role="alert">{label('selectRecord')}</p>}
    {timeError && step === 1 && <p role="alert">{label('timeInvalid')}</p>}
    {step === 2 && check.error && <p role="alert">{errorText(check.error)}</p>}
    {step === 1 && <form className="private-panel private-form" onSubmit={advance}>
      {booking ? <strong>{booking.title}</strong> : <AssignmentPicker context={context} kind="freightChoice" selected={load} select={setLoad} />}
      <p className="operations-timezone">{timeZone}</p>
      <div className="operations-form-grid">
        <FormField label={label('plannedPickup')}><input required readOnly={!!booking} type="datetime-local" name="pickup" value={timing.pickup}
          onChange={event => setTiming(value => ({ ...value, pickup: event.target.value }))} /></FormField>
        <FormField label={label('plannedDelivery')}><input required readOnly={!!booking} type="datetime-local" name="delivery" value={timing.delivery}
          onChange={event => setTiming(value => ({ ...value, delivery: event.target.value }))} /></FormField>
      </div>
      <div className="private-actions"><Button className="secondary" onClick={close}>{t.cancel}</Button><Button type="submit">{t.continue}</Button></div>
    </form>}
    {step === 2 && <form className="private-panel private-form" onSubmit={validate}>
      <fieldset disabled={busy} className="operation-assignment">
        <AssignmentPicker context={context} kind="vehicle" window={window} selected={vehicle} select={next => {
          setVehicle(next);
          if (next?.type !== 'TRACTOR') setTrailer(null);
        }} />
        {(vehicle?.type === 'TRACTOR'||vehicle?.towing) && <AssignmentPicker context={context} kind="TRAILER" window={window} selected={trailer} select={setTrailer} />}
        <AssignmentPicker context={context} kind="driver" window={window} selected={driver} select={setDriver} />
        <FormField label={label('requiredEquipment')}><input name="requiredEquipment" maxLength={80} defaultValue={setup.requiredEquipment ?? ''} /></FormField>
        <FormField label={label('tripNote')}><textarea name="note" maxLength={1000} defaultValue={setup.note ?? ''} /></FormField>
        <FormField label={t.status}><select name="status" defaultValue={setup.status}>
          {trip ? <option value={setup.status}>{label(setup.status)}</option> : <>
            <option value="PLANNED">{label('PLANNED')}</option><option value="DRAFT">{label('DRAFT')}</option>
          </>}
        </select></FormField>
      </fieldset>
      <div className="private-actions">
        <Button className="secondary" disabled={busy} onClick={() => { check.reset(); setSelectionError(false); setStep(1); }}>{t.previous}</Button>
        <Button type="submit" disabled={busy}>{busy ? t.loading : label('checkAssignment')}</Button>
      </div>
    </form>}
    {step === 3 && submission && check.data && <section className="private-panel operations-detail">
      <dl>{[
        [label('freightChoice'), load?.text], [label('vehicle'), vehicle?.text], [label('TRAILER'), trailer?.text ?? label('noTrailer')],
        [label('driver'), driver?.text], [label('plannedPickup'), formatOperationTime(submission.plannedPickup, locale, timeZone)],
        [label('plannedDelivery'), formatOperationTime(submission.plannedDelivery, locale, timeZone)],
        [label('payloadKg'), check.data.payloadKg?.toLocaleString(locale) ?? '—'],
      ].map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
      <TripWarnings warnings={check.data.warnings} />
      {!check.data.warnings.length && <p>{label('readyToAssign')}</p>}
      {save.error && <p role="alert">{errorText(save.error)}</p>}
      <div className="private-actions">
        <Button className="secondary" disabled={busy} onClick={() => { save.reset(); setStep(2); }}>{t.previous}</Button>
        <Button disabled={busy} onClick={() => save.mutate(submission)}>{busy ? t.loading : trip ? t.save : label('createTrip')}</Button>
      </div>
    </section>}
  </div>;
}

export function TripWarnings({ warnings }: { warnings: Trip['warnings'] }) {
  const { label } = useOperationsCopy();
  return warnings.length > 0 && <ul className="trip-warnings">{warnings.map(warning => <li key={warning}>{label(warning)}</li>)}</ul>;
}

function AssignmentPicker({ context, kind, selected, select, window }: {
  context: OperationContext; kind: PickerKind; selected: Option | null; select: (value: Option | null) => void; window?: Window;
}) {
  const { operationApi } = useOperationsApi();
  const { t, label, locale } = useOperationsCopy();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const organizationId = context.organization.id;
  const query = useQuery({
    queryKey: [...operationKey(context.userId, organizationId), 'picker', kind, search.trim(), page, window, locale],
    queryFn: async ({ signal }) => {
      const input = { search: search.trim(), page, limit: 10, ...window };
      if (kind === 'freightChoice') {
        const rows = await operationApi.freight(organizationId, { search: input.search, page, limit: 10 }, signal);
        return { ...rows, options: rows.items.map(item => ({ id: item.id,
          text: item.cargo + ' · ' + item.originCity + ' → ' + item.destinationCity + ' · ' + item.weightKg.toLocaleString(locale) + ' kg' })) };
      }
      if (kind === 'driver') {
        const rows = await operationApi.drivers(organizationId, { ...input, status: 'AVAILABLE' }, signal);
        return { ...rows, options: rows.items.map(item => ({ id: item.id,
          text: item.firstName + ' ' + item.lastName + ' · ' + item.licenseClass + ' · ' + label(item.status) })) };
      }
      const rows = await operationApi.vehicles(organizationId,
        { ...input, status: 'AVAILABLE', ...(kind === 'TRAILER' ? { type: 'TRAILER' } : { motor: 'true' }) }, signal);
      return { ...rows, options: rows.items.map(item => ({ id: item.id, type: item.type, towing:Boolean(item.registeredTechnical?.space?.maxTowKg),
        text: item.plate + ' · ' + label(item.type) + ' · ' + (item.payloadKg === null ? '—' : item.payloadKg.toLocaleString(locale) + ' kg')
          + ' · ' + label(item.status) })) };
    },
  });
  const options: Option[] = query.data?.options ?? [];
  const choices = selected && !options.some(item => item.id === selected.id) ? [selected, ...options] : options;
  return <div className="operation-picker">
    <div className="operation-picker-fields">
      <FormField label={label(kind) + ' · ' + t.search}><input type="search" maxLength={80} value={search}
        onChange={event => { setSearch(event.target.value); setPage(1); }} /></FormField>
      <FormField label={label(kind)}><select value={selected?.id ?? ''} required onChange={event => select(choices.find(item => item.id === event.target.value) ?? null)}>
        <option value="">{label('selectRecord')}</option>
        {choices.map(item => <option key={item.id} value={item.id}>{item.text}</option>)}
      </select></FormField>
    </div>
    <OperationResult pending={query.isPending} error={query.error} retry={() => void query.refetch()} empty={options.length === 0} />
    {query.data && <OperationPager {...query.data} change={setPage} />}
  </div>;
}
