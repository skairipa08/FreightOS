import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { routeCalculateResponseSchema, vehiclePageSchema } from '@freightos/contracts';
import { useWorkspaceRequest } from './workspace-request';
import { marketKey, type Listing } from './marketplace-api';
import { useMarketCopy } from './marketplace-copy';
import type { OperationContext } from './operations-ui';

export function MarketRoute({ context, row, apply, vehicleId, trailerId }: {
  vehicleId?: string;
  trailerId?: string;
  context: OperationContext;
  row: Listing;
  apply?: (km: string, hours: string, form: HTMLFormElement | null) => void;
}) {
  const request = useWorkspaceRequest();
  const { tr, locale } = useMarketCopy();
  const { terms } = row;
  const organizationId = context.organization.id;
  const [choice, setChoice] = useState('');
  const fleet = useQuery({
    queryKey: [...marketKey(context.userId, organizationId), 'quote-vehicles'],
    enabled: !context.demo && !apply,
    queryFn: ({ signal }) => request('/vehicles?limit=50', vehiclePageSchema, { signal, organizationId }),
  });
  const motor = apply ? vehicleId : choice;
  const route = useQuery({
    queryKey: [...marketKey(context.userId, organizationId), 'lane', row.id, row.version, motor, trailerId],
    enabled: false,
    retry: false,
    queryFn: async ({ signal }) => {
      const result = await request('/routing/calculate', routeCalculateResponseSchema, {
        method: 'POST', signal, organizationId,
        body: {
          vehicleId: motor, trailerId: trailerId || null, listingId: row.id, departureAt: terms.pickup.start, payloadKg: terms.weightKg,
          adrClass: terms.adr ? 'OTHER' : undefined, currency: terms.currency,
          pickupLocation: { kind: 'CITY_COUNTRY', city: terms.originCity, country: terms.originCountry },
          deliveryLocation: { kind: 'CITY_COUNTRY', city: terms.destinationCity, country: terms.destinationCountry },
          objectives: ['FASTEST'], persistSnapshot: false,
        },
      });
      const lane = result.alternatives.find(item => item.alternativeId === result.selectedAlternativeId);
      if (!lane || !['OK', 'PARTIAL'].includes(result.status) || result.dataSourceKind !== 'LIVE_PROVIDER'
        || lane.dataSourceKind !== 'LIVE_PROVIDER' || lane.restrictions.violations.length
        || !['VERIFIED_TRUCK_ROUTE', 'APPROXIMATE_CITY_LEVEL_ROUTE'].includes(lane.routeConfidence)
        || lane.emptyDistanceKm !== 0 || lane.loadedDistanceKm <= 0 || lane.totalDrivingMinutes <= 0) return null;
      return { km: lane.loadedDistanceKm, minutes: lane.totalDrivingMinutes };
    },
  });
  const data = route.isError ? null : route.data;
  const unavailable = tr('Rota tahmini yok', 'Route estimate unavailable', 'Keine Routenschätzung');
  if (context.demo) return null;
  const minutes = Math.ceil(data?.minutes ?? 0);
  return <div className="finance-meta">
    {!apply && <select aria-label={tr('Araç', 'Vehicle', 'Fahrzeug')} value={choice} onChange={e => setChoice(e.target.value)}>
      <option value="">{tr('Araç seç', 'Select vehicle', 'Fahrzeug wählen')}</option>
      {fleet.data?.items.filter(v => !v.archivedAt && v.type !== 'TRAILER').map(v =>
        <option key={v.id} value={v.id}>{v.plate}</option>)}
    </select>}
    <span role="status">{data
      ? <>{tr('Tahmini sürüş', 'Est. drive', 'Fahrzeit ca.')} · {data.km.toLocaleString(locale, { maximumFractionDigits: 2 })} km · {Math.floor(minutes / 60)} {tr('sa', 'h', 'Std.')} {minutes % 60} {tr('dk', 'min', 'Min.')}</>
      : data === null && unavailable}</span>
    {data ? apply && <button type="button" className="market-row-button"
      onClick={event => apply(data.km.toFixed(2), (data.minutes / 60).toFixed(2), event.currentTarget.form)}>
      {tr('Yüklü km ve sürüşü aktar', 'Apply loaded km and driving time', 'Last-km und Fahrzeit übernehmen')}
    </button> : <button type="button" className="market-row-button" disabled={!motor || route.isFetching}
      onClick={() => void route.refetch()}>
      {route.isFetching ? '…' : tr('Km ve süre hesapla', 'Estimate km and time', 'Km und Fahrzeit schätzen')}
    </button>}
  </div>;
}
