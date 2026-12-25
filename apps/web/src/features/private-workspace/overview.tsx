import { useWorkspaceRequest } from './workspace-request';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { financeOverview, operationsOverviewSchema, type TripItem } from '@freightos/contracts';
import { ArrowRight, CheckCircle2, ClipboardList, FileWarning, Scale } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SourceTag, StatusBadge } from '@/components/ui/feedback';
import { ApiError } from './api-client';
import { useOperationsApi } from './operations-api';
import { useOperationsCopy } from './operations-copy';
import { useMarketCopy } from './marketplace-copy';
import { useFinanceCopy } from './finance-copy';
import { formatOperationTime } from './operations-time';
import { operationKey, OperationResult, type OperationContext } from './operations-ui';
import { PrivateFreightTable } from './private-freight-table';
import { TripBadge, TripDialog } from './trips';
import { CorridorPreviewCard } from '@/components/map/CorridorPreviewCard';

export function OperationsOverview({ openPlanning, openFreight, openFinance, openDocuments, openPilot, openMarket, context }: {
  openPlanning: () => void; openFreight: () => void; openFinance?: () => void; openDocuments?: () => void; openPilot?: () => void; openMarket?: () => void; context: OperationContext;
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
  const isViewer = context.organization.role === 'VIEWER';
  const summary = data?.actionSummary;
  const docAlertCount = (summary?.quarantinedDocuments ?? 0) + (summary?.unverifiedDocuments ?? 0) + (summary?.expiringSoonDocuments ?? 0);
  const pendingMarketCount = (summary?.pendingMarketInboundBids ?? 0) + (summary?.pendingMarketBookings ?? 0);
  const unreconciledCount = isViewer ? 0 : (finance.data?.incompleteTrips ?? summary?.unreconciledCompletedTrips ?? 0);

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

      <section className="private-panel overview-action-panel" aria-label={tr('Öncelikli aksiyonlar', 'Action required', 'Handlungsbedarf')}>
        <div className="private-section-head">
          <div className="private-actions">
            <h2>{tr('Öncelikli işler', 'Action required', 'Prioritärer Handlungsbedarf')}</h2>
            <SourceTag kind={context.demo ? 'fixture' : 'actual'}>
              {context.demo ? tr('Demo kayıtları', 'Demo records', 'Demo-Daten') : tr('Şirket kayıtları', 'Company records', 'Unternehmensdaten')}
            </SourceTag>
          </div>
          {openPilot && (
            <Button className="secondary" onClick={openPilot}>
              {tr('Sefer Karar Merkezi', 'Trip Decision Center', 'Transport-Entscheidungszentrum')}
              <ArrowRight size={16} aria-hidden="true" />
            </Button>
          )}
        </div>
        <div className="overview-action-grid">
          <div className="overview-action-item">
            <div className="private-actions">
              <ClipboardList size={15} aria-hidden="true" />
              <strong>{tr('Yaklaşan yüklemeler', 'Upcoming pickups', 'Anstehende Abholungen')}</strong>
            </div>
            <p className="finance-meta">{data.upcoming.length.toLocaleString(locale)} {tr('planlı sefer', 'planned trips', 'geplante Fahrten')}</p>
            <Button className="secondary" onClick={openPlanning}>{label('planning')}</Button>
          </div>
          <div className="overview-action-item">
            <div className="private-actions">
              <CheckCircle2 size={15} aria-hidden="true" />
              <strong>{tr('Bekleyen teklif & onaylar', 'Pending bids & bookings', 'Offene Gebote & Buchungen')}</strong>
            </div>
            <p className="finance-meta">
              {pendingMarketCount > 0
                ? `${summary?.pendingMarketInboundBids ?? 0} ${tr('teklif', 'bids', 'Gebote')} · ${summary?.pendingMarketBookings ?? 0} ${tr('onay', 'bookings', 'Buchungen')}`
                : tr('Bekleyen pazaryeri işlemi yok', 'No pending marketplace items', 'Keine offenen Marktplatz-Vorgänge')}
            </p>
            {openMarket && <Button className="secondary" onClick={openMarket}>{tr('Pazaryeri', 'Marketplace', 'Marktplatz')}</Button>}
          </div>
          <div className="overview-action-item">
            <div className="private-actions">
              <FileWarning size={15} aria-hidden="true" />
              <strong>{tr('Belge uyarıları', 'Document alerts', 'Dokumentenwarnungen')}</strong>
              {docAlertCount > 0 && <StatusBadge tone="warning">{docAlertCount}</StatusBadge>}
            </div>
            <p className="finance-meta">
              {docAlertCount > 0
                ? `${summary?.quarantinedDocuments ?? 0} ${tr('karantina', 'quarantined', 'Quarantäne')} · ${summary?.unverifiedDocuments ?? 0} ${tr('onaysız', 'unverified', 'ungeprüft')} · ${summary?.expiringSoonDocuments ?? 0} ${tr('süresi yaklaşan', 'expiring', 'ablaufend')}`
                : tr('Açık belge uyarısı yok', 'No open document alerts', 'Keine offenen Dokumentenwarnungen')}
            </p>
            {openDocuments && <Button className="secondary" onClick={openDocuments}>{tr('Belgeler', 'Documents', 'Dokumente')}</Button>}
          </div>
          {!isViewer && openFinance && (
            <div className="overview-action-item">
              <div className="private-actions">
                <Scale size={15} aria-hidden="true" />
                <strong>{tr('Finansal mutabakatlar', 'Financial reconciliations', 'Finanzabgleich')}</strong>
                {unreconciledCount > 0 && <StatusBadge tone="warning">{unreconciledCount}</StatusBadge>}
              </div>
              <p className="finance-meta">
                {unreconciledCount > 0
                  ? `${unreconciledCount.toLocaleString(locale)} ${tr('mutabakat bekleyen tamamlanmış sefer', 'completed trips awaiting reconciliation', 'abgeschlossene Fahrten ohne Abgleich')}`
                  : tr('Mutabakat bekleyen sefer yok', 'All completed trips reconciled', 'Alle Fahrten abgeglichen')}
              </p>
              <Button className="secondary" onClick={openFinance}>{financeLabels.label('finance')}</Button>
            </div>
          )}
        </div>
      </section>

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
          <SourceTag kind={context.demo ? 'fixture' : 'actual'}>
            {context.demo ? tr('Demo defteri', 'Demo ledger', 'Demo-Buchhaltung') : tr('Defter', 'Ledger', 'Buchhaltung')}
          </SourceTag>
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
    <CorridorPreviewCard
      title={tr('Gerçek Dünya Harita Önizlemesi (Düzce–Sakarya)', 'Real-World Map Preview (Düzce–Sakarya)', 'Echtzeit-Kartenansicht (Düzce–Sakarya)')}
      description={tr(
        'Self-hosted OpenStreetMap PMTiles vektör haritası ve Valhalla 3.9.3 kamyon rotası. Canlı filo GPS verisi bağlı değildir; simüle edilmiş 3D kamyon oynatımını açmak için sağ üstteki bağlantıyı kullanın.',
        'Self-hosted OpenStreetMap PMTiles vector basemap with Valhalla 3.9.3 truck routing. No live fleet GPS is connected; open the 3D demo to play the simulated truck.',
        'Self-hosted OpenStreetMap-PMTiles-Vektorkarte mit Valhalla 3.9.3 Lkw-Routing. Kein Live-GPS verbunden.',
      )}
      locale={locale === 'en' ? 'en' : locale === 'de' ? 'de' : 'tr'}
    />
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
