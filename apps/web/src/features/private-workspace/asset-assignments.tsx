import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useOperationsApi } from './operations-api';
import { useOperationsCopy } from './operations-copy';
import { formatOperationTime } from './operations-time';
import { operationKey, OperationPager, OperationResult, type OperationContext } from './operations-ui';

export function AssetAssignments({ context, filter }: {
  context: OperationContext; filter: { vehicleId: string } | { driverId: string };
}) {
  const { operationApi, tripContextOptions } = useOperationsApi();
  const { label, locale } = useOperationsCopy();
  const [page, setPage] = useState(1);
  const company = useQuery(tripContextOptions(context));
  const filters = { ...filter, page, limit: 6 };
  const query = useQuery({
    queryKey: [...operationKey(context.userId, context.organization.id), 'assignments', filters],
    queryFn: ({ signal }) => operationApi.trips(context.organization.id, filters, signal),
  });
  const error = company.error ?? query.error;
  return <section className="operations-history">
    <h2>{label('assignments')}</h2>
    <OperationResult pending={company.isPending || query.isPending} error={error} empty={query.data?.items.length === 0}
      retry={() => { void query.refetch(); void company.refetch(); }} />
    {company.data && query.data && <>
      <ul>{query.data.items.map(trip => <li key={trip.id}>
        <strong translate="no">{trip.reference}</strong><span> · {label(trip.status)} · {trip.vehiclePlate}</span>
        <time dateTime={trip.plannedPickup}>{formatOperationTime(trip.plannedPickup, locale, company.data.timeZone)}</time>
      </li>)}</ul>
      <OperationPager {...query.data} change={setPage} />
    </>}
  </section>;
}
