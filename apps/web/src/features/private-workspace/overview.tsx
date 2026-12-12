import { useWorkspaceRequest } from './workspace-request';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { financeOverview, operationsOverviewSchema, type TripItem } from '@freightos/contracts';
import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SourceTag } from '@/components/ui/feedback';
import { ApiError } from './api-client';
import { useOperationsApi } from './operations-api';
import { useOperationsCopy } from './operations-copy';
import { useMarketCopy } from './marketplace-copy';
import { useFinanceCopy } from './finance-copy';
import { formatOperationTime } from './operations-time';
import { operationKey, OperationResult, type OperationContext } from './operations-ui';
import { PrivateFreightTable } from './private-freight-table';
import { TripBadge, TripDialog } from './trips';

export function OperationsOverview({ openPlanning, openFreight, openFinance, context }: {
  openPlanning: () => void; openFreight: () => void; openFinance?: () => void; context: OperationContext;
}) {
  const request = useWorkspaceRequest();
  const { operationApi } = useOperationsApi();
  const { t, label, locale } = useOperationsCopy();
  const { tr } = useMarketCopy();
  const financeLabels = useFinanceCopy();
  const [selected, setSelected] = useState<string | null>(null);
  const organizationId = context.organization.id;
  const overview = useQuery({
    queryKey: [...operationKey(context.userId, organizationId), 'overview'],
    queryFn: ({ signal }) => request('/trips/overview', operationsOverviewSchema, { organizationId, signal }),
  });
  const freightFilters = { page: 1, status: 'ACTIVE', sort: 'newest' } as const;
  const freight = useQuery({
    queryKey: ['private', context.userId, 'freight', organizationId, freightFilters],
    queryFn: ({ signal }) => operationApi.freight(organizationId, freightFilters, signal),
  });
  const finance = useQuery({
    queryKey: ['private', context.userId, 'finance', organizationId, 'overview'],
    queryFn: ({ signal }) => request('/finance/overview', financeOverview, { organizationId, signal }),
    enabled: Boolean(openFinance) && ['OWNER', 'ADMIN'].includes(context.organization.role),
  });
  const data = overview.data;
  return <>
    <OperationResult pending={overview.isPending} error={overview.error}
      retry={() => overview.error instanceof ApiError && overview.error.status === 401 ? context.expire() : void overview.refetch()} />
    {data && <>
      <div className="s2-dispatch-strip private-metrics operations-overview-metrics">
        {[
          [t.activeLoads, data.activeFreight], data.motorVehicles === undefined
            ? [label('totalVehicles'), data.totalVehicles] : [tr('Motorlu araçlar', 'Motor vehicles', 'Motorfahrzeuge'), data.motorVehicles],
          [tr('Dorseler', 'Trailers', 'Auflieger'), data.totalTrailers],
          [label('availableVehicles'), data.availableMotorVehicles ?? data.availableVehicles], [label('runningVehicles'), data.runningMotorVehicles ?? data.runningVehicles],
          [label('availableDrivers'), data.availableDrivers], [label('plannedTrips'), data.plannedTrips],
          [label('runningTrips'), data.runningTrips],
        ].map(([name, value]) => value === undefined ? null : <div key={name}><span>{name}</span><strong>{value.toLocaleString(locale)}</strong></div>)}
      </div>
      <div className="operations-overview-lists">
        <section className="private-panel">
          <div className="private-section-head">
            <h2>{label('upcoming')}</h2>
            <Button className="secondary" onClick={openPlanning}>{label('planning')}<ArrowRight size={16} aria-hidden="true" /></Button>
          </div>
          <OverviewTrips trips={data.upcoming} timeZone={data.timeZone} select={setSelected} />
        </section>
        <section className="private-panel">
          <div className="private-section-head">
            <h2>{label('recentCompleted')}</h2>
          </div>
          <OverviewTrips trips={data.recentCompleted} timeZone={data.timeZone} select={setSelected} completed />
        </section>
      </div>
    </>}
    {openFinance && finance.data && <section className="private-panel">
      <div className="private-section-head">
        <div className="private-actions">
          <h2>{tr('Finans özeti', 'Finance summary', 'Finanzübersicht')}</h2>
          <SourceTag kind="actual">{tr('Defter', 'Ledger', 'Buchhaltung')}</SourceTag>
        </div>
        <Button className="secondary" onClick={openFinance}>{financeLabels.label('finance')}<ArrowRight size={16} aria-hidden="true" /></Button>
      </div>
      <p>{financeLabels.label('incomplete')} <strong>{finance.data.incompleteTrips.toLocaleString(locale)}</strong></p>
      {finance.data.totals.length > 0 && <dl className="finance-compact">
        {finance.data.totals.map(row => <div key={row.currency}><dt>{financeLabels.label('profit')} · {row.currency}</dt>
          <dd>{financeLabels.money(row.profit, row.currency)}</dd></div>)}
      </dl>}
    </section>}
    <section className="private-panel">
      <div className="private-section-head">
        <h2>{t.recentLoads}</h2>
        <Button className="secondary" onClick={openFreight}>{t.myFreight}<ArrowRight size={16} aria-hidden="true" /></Button>
      </div>
      <OperationResult pending={freight.isPending} error={freight.error} empty={freight.data?.items.length === 0}
        retry={() => freight.error instanceof ApiError && freight.error.status === 401 ? context.expire() : void freight.refetch()} />
      {!!freight.data?.items.length && <PrivateFreightTable items={freight.data.items.slice(0, 5)} />}
    </section>
    {selected && data && <TripDialog key={selected} context={context} id={selected} timeZone={data.timeZone}
      close={() => setSelected(null)} saved={() => {}} />}
  </>;
}

function OverviewTrips({ trips, timeZone, select, completed }: {
  trips: TripItem[]; timeZone: string; select: (id: string) => void; completed?: boolean;
}) {
  const { label, locale } = useOperationsCopy();
  if (!trips.length) return <p className="private-empty">{label('noRecords')}</p>;
  return <ul className="overview-trip-list">{trips.map(trip => {
    const date = (completed ? trip.deliveredAt : trip.plannedPickup) ?? trip.plannedDelivery;
    return <li key={trip.id}>
      <div><strong>{trip.snapshot.originCity} → {trip.snapshot.destinationCity}</strong>
        <span>{trip.vehiclePlate} · {trip.driverName}</span>
        <time dateTime={date}>{formatOperationTime(date, locale, timeZone)}</time>
      </div>
      <TripBadge trip={trip} />
      <Button className="secondary" onClick={() => select(trip.id)}>{label('details')}</Button>
    </li>;
  })}</ul>;
}
