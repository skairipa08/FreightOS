'use client';
import { useDriverCommand } from './use-driver-command';
import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { acknowledgementSchema, driverTask, driverStop } from '@freightos/contracts';
import type { z } from 'zod';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { useWorkspaceRequest } from './workspace-request';
import { useMarketCopy } from './marketplace-copy';
import { operationKey, OperationResult, type OperationContext } from './operations-ui';
import { EpodPanel } from './epod-panel';
import './manifest.css';

type Task = z.infer<typeof driverTask>;
type Stop = z.infer<typeof driverStop>;
export function DriverWorkspace(context: OperationContext) {
  const request = useWorkspaceRequest();
  const { tr } = useMarketCopy();
  const organizationId = context.organization.id;
  const tasks = useQuery({
    queryKey: [...operationKey(context.userId, organizationId), 'driver-tasks'],
    queryFn: ({ signal }) => request('/manifests/driver/tasks', driverTask.array(), { organizationId, signal }),
    retry: false,
    refetchInterval: 60000,
  });
  const refresh = () => tasks.refetch();
  return (
    <div className="ml-panel">
      <header>
        <h1>{tr('Duraklarım', 'My stops', 'Meine Stopps')}</h1>
        <Button className="secondary" disabled={tasks.isFetching} onClick={() => void refresh()}>
          {tr('Yenile', 'Refresh', 'Aktualisieren')}
        </Button>
      </header>
      <OperationResult pending={tasks.isPending} error={tasks.error} retry={() => void refresh()} />
      {!tasks.error && tasks.data?.length === 0 && (
        <p className="private-empty" role="status">
          {tr(
            'Atanmış aktif ortak seferiniz yok.',
            'No active consolidated trip assigned.',
            'Keine aktive Sammelfahrt zugewiesen.',
          )}
        </p>
      )}
      {!tasks.error &&
        tasks.data?.map((task) => (
          <DriverRun key={task.id + task.version} task={task} context={context} refresh={refresh} />
        ))}
    </div>
  );
}

function DriverRun({
  task,
  context,
  refresh,
}: {
  task: Task;
  context: OperationContext;
  refresh: () => Promise<unknown>;
}) {
  const { tr, locale } = useMarketCopy();
  const request = useWorkspaceRequest();
  const current = task.stops[task.next];
  const delivery = current.key.startsWith('D');
  const [proof, setProof] = useState<Task['proof']>(task.proof);
  const [pickup, setPickup] = useState<Stop['event']['outcome']>('OK');
  const [invalid, setInvalid] = useState(false);
  const outcome = !delivery
    ? pickup
    : proof?.deliveryStatus === 'REFUSED'
      ? 'REFUSED'
      : proof?.damagedQuantity
        ? 'DAMAGED'
        : proof?.deliveryStatus === 'PARTIAL_DELIVERY'
          ? 'PARTIAL'
          : proof?.deliveryStatus === 'DELIVERED_WITH_RESERVATIONS'
            ? 'MISSING'
            : 'OK';
  const stopQueue = useDriverCommand(context.userId, context.organization.id, task.tripId,
    'stop', !context.demo, (body: Stop) =>
      request('/manifests/' + task.id + '/driver-stop', acknowledgementSchema, {
        method: 'POST',
        organizationId: context.organization.id,
        body,
      }), () => { void refresh(); });
  const save = useMutation({
    networkMode: 'always',
    mutationFn: stopQueue.submit,
    onSuccess: async () => {
      await refresh();
    },
  });
  const expected = task.remaining.reduce((a, b) => a + b, 0);
  const time = (value: number) =>
    new Date(value).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short', timeZone: 'UTC' }) + ' UTC';
  const labels = {
    OK: tr('Tam', 'Complete', 'Vollständig'),
    PARTIAL: tr('Kısmi', 'Partial', 'Teilweise'),
    DAMAGED: tr('Hasarlı', 'Damaged', 'Beschädigt'),
    MISSING: tr('Eksik', 'Missing', 'Fehlmenge'),
    REFUSED: tr('Reddedildi', 'Refused', 'Abgelehnt'),
  };
  return (
    <section className="private-panel ml-panel">
      {stopQueue.feedback}
      <header>
        <h2>
          {tr('Sefer', 'Trip', 'Fahrt')} · {task.tripId.slice(0, 8)}
        </h2>
        <span>
          {task.next + 1} / {task.stops.length} · {task.actualKg} kg
        </span>
      </header>
      <div className="ml-route">
        <ol>
          {task.stops.map((s, i) => (
            <li key={s.key} aria-current={i === task.next ? 'step' : undefined}>
              <b>{i < task.next ? '✓' : i + 1}</b>
              <span>
                <strong>
                  {s.key.startsWith('P')
                    ? tr('Alım', 'Pickup', 'Abholung')
                    : tr('Teslim', 'Delivery', 'Zustellung')}{' '}
                  · {s.city}, {s.country}
                </strong>
                <br />
                {s.title} · {s.key.slice(1, 9)}
                <br />
                {s.address}
              </span>
              <span>{time(i === task.next && task.retryAt ? Date.parse(task.retryAt) : s.arrival)}</span>
            </li>
          ))}
        </ol>
      </div>
      <div className="ml-event">
        <h3>
          {current.title} · {current.city}
        </h3>
        {task.interrupted && (
          <p role="status">
            {tr('Kalan miktar', 'Remaining quantity', 'Restmenge')} · {expected}
          </p>
        )}
        {delivery && !proof && (
          <EpodPanel
            {...context}
            initialTripId={task.tripId}
            manifestStop={{
              sequence: task.next + 1,
              expected,
              driverStop: { version: task.version, key: current.key },
              onProof: setProof,
            }}
          />
        )}
        {proof && (
          <div className="ml-actions">
            <strong>
              ePOD · {labels[outcome]} · {proof.deliveredQuantity}/{expected}
            </strong>
            <Button className="secondary" disabled={save.isPending} onClick={() => setProof(undefined)}>
              {tr('Kanıtı düzelt', 'Revise proof', 'Nachweis korrigieren')}
            </Button>
          </div>
        )}
        {(!delivery || proof) && (
          <form
            className="private-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (save.isPending || save.isSuccess) return;
              const data = new FormData(e.currentTarget);
              const quantities = data.getAll('qty').map(Number);
              const damaged = outcome === 'DAMAGED' ? data.getAll('damage').map(Number) : undefined;
              if (
                proof &&
                (quantities.reduce((a, b) => a + b, 0) !== proof.deliveredQuantity ||
                  (damaged?.reduce((a, b) => a + b, 0) ?? 0) !== (proof.damagedQuantity ?? 0))
              ) {
                setInvalid(true);
                return;
              }
              setInvalid(false);
              save.mutate({
                version: task.version,
                event: {
                  stop: current.key,
                  outcome,
                  quantities,
                  damaged,
                  evidenceId: proof?.id,
                  note: String(data.get('note') ?? '').trim() || undefined,
                  acknowledged: true,
                },
              });
            }}
          >
            {!delivery && (
              <FormField label={tr('Sonuç', 'Outcome', 'Ergebnis')}>
                <select value={pickup} onChange={(e) => setPickup(e.target.value as typeof pickup)}>
                  {Object.entries(labels)
                    .filter(([k]) => k !== 'REFUSED')
                    .map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                </select>
              </FormField>
            )}
            {task.remaining.map((n, i) => (
              <div key={i} className="operations-form-grid">
                <FormField label={'#' + (i + 1) + ' · ' + current.lines[i] + ' / ' + n}>
                  <input
                    name="qty"
                    required
                    type="number"
                    min={0}
                    max={n}
                    defaultValue={
                      outcome === 'REFUSED' ? 0 : task.remaining.length === 1 ? (proof?.deliveredQuantity ?? n) : n
                    }
                  />
                </FormField>
                {outcome === 'DAMAGED' && (
                  <FormField label={labels.DAMAGED}>
                    <input
                      name="damage"
                      required
                      type="number"
                      min={0}
                      max={n}
                      defaultValue={task.remaining.length === 1 ? (proof?.damagedQuantity ?? 0) : 0}
                    />
                  </FormField>
                )}
              </div>
            ))}
            {outcome !== 'OK' && (
              <FormField label={tr('Açıklama', 'Reason', 'Begründung')}>
                <input
                  required
                  name="note"
                  minLength={3}
                  maxLength={300}
                  defaultValue={proof?.reservations?.slice(0, 300)}
                />
              </FormField>
            )}
            {invalid && (
              <p role="alert">
                {tr(
                  'Adetler ePOD ile eşleşmelidir.',
                  'Quantities must match the ePOD.',
                  'Mengen müssen dem ePOD entsprechen.',
                )}
              </p>
            )}
            {save.error && <OperationResult error={save.error} retry={() => void refresh()} />}
            <Button type="submit" disabled={save.isPending || save.isSuccess}>
              {delivery
                ? tr('Teslimat sonucunu onayla', 'Confirm delivery outcome', 'Zustellung bestätigen')
                : tr('Alımı onayla', 'Confirm pickup', 'Abholung bestätigen')}
            </Button>
          </form>
        )}
      </div>
    </section>
  );
}
