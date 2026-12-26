import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import {
  financeContextSchema,
  freightSchema,
  idSchema,
  profileView,
  tripSchema,
} from '@freightos/contracts';
import { PageHeader } from '@/components/shell/app-shell';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { FinanceCalculator, type QuotePrefill } from './finance-calculator';
import { useFinanceCopy } from './finance-copy';
import { FinanceEntries, FinanceOverviewPanel, FinanceVariance } from './finance-ledger';
import { FinanceProfilesPanel } from './finance-profiles';
import { OptionalRecord } from './finance-ui';
import { useOperationsApi } from './operations-api';
import { OperationResult, type OperationContext } from './operations-ui';
import { ReconciliationDisputesPanel } from './reconciliation-disputes';
import { ReceivablesWorkspace } from './receivables-workspace';
import { useWorkspaceRequest } from './workspace-request';
import { type FinanceTab, useFinanceCenterCopy } from './finance-center/finance-center-copy';
import {
  FleetCashFlowSection,
  FleetFixedCostsSection,
  FleetOverviewSection,
  FleetProfitabilitySection,
  type FinanceFilterState,
} from './finance-center/finance-fleet-views';
import {
  ShipperBudgetsSection,
  ShipperCarriersSection,
  ShipperOverviewSection,
  ShipperShipmentsSection,
} from './finance-center/finance-shipper-views';
import { ValueLedgerView } from './finance-center/finance-value-ledger-view';
import './finance-center/finance-center.css';

function defaultRange(): { from: string; to: string } {
  const now = new Date();
  const to = now.toISOString().slice(0, 10);
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1));
  return { from: start.toISOString().slice(0, 10), to };
}

export default function FinanceWorkspace({
  organization,
  userId,
  expire,
  demo,
  initialInputs,
}: OperationContext & { initialInputs?: QuotePrefill }) {
  const request = useWorkspaceRequest();
  const { operationApi } = useOperationsApi();
  const { label, t } = useFinanceCopy();
  const fc = useFinanceCenterCopy();
  const params = useSearchParams();
  const linkedTrip = idSchema.safeParse(params.get('financeTrip')).data;
  const linkedFreight = idSchema.safeParse(params.get('financeFreight')).data;
  const managing = organization.role === 'OWNER' || organization.role === 'ADMIN';
  const accountant = organization.role === 'ACCOUNTANT';
  const canReadCenter = managing || accountant;
  const organizationId = organization.id;
  const key = ['private', userId, 'finance', organizationId];

  const contextQuery = useQuery({
    queryKey: [...key, 'context'],
    queryFn: ({ signal }) => request('/finance/context', financeContextSchema, { organizationId, signal }),
  });

  const ctx = contextQuery.data;
  const isShipperOrg = ctx ? ctx.isShipper && !ctx.isCarrier : false;
  const isMixedOrg = ctx ? ctx.isShipper && ctx.isCarrier : false;
  const [selectedMode, setSelectedMode] = useState<'fleet' | 'shipper' | null>(null);
  const mode: 'fleet' | 'shipper' = selectedMode ?? (isShipperOrg ? 'shipper' : 'fleet');

  const initTab: FinanceTab = linkedTrip || linkedFreight || initialInputs || !canReadCenter
    ? 'cpie'
    : params.get('financeSection') === 'profiles'
      ? 'profiles'
      : 'overview';
  const [section, setSection] = useState<FinanceTab>(initTab);
  const [chosen, setChosen] = useState(linkedTrip ? 'trip/' + linkedTrip : linkedFreight ? 'freight/' + linkedFreight : '');
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const initRange = defaultRange();
  const [filters, setFilters] = useState<FinanceFilterState>({
    from: initRange.from,
    to: initRange.to,
    currency: 'TRY',
    taxBasis: 'NET',
  });
  const effectiveCurrency = filters.currency || ctx?.currency || 'EUR';
  const activeFilters: FinanceFilterState = { ...filters, currency: effectiveCurrency };

  const showLegacySelector = section === 'cpie' || section === 'scenarios';
  const needsProfiles = section === 'cpie' || section === 'scenarios' || section === 'profiles';
  const needsFleet = needsProfiles || section === 'expenses';

  const profiles = useQuery({
    queryKey: [...key, 'profiles'],
    enabled: needsProfiles,
    queryFn: ({ signal }) => request('/finance/cost-profiles', profileView.array(), { organizationId, signal }),
  });
  const vehicles = useQuery({
    queryKey: [...key, 'vehicles'],
    enabled: needsFleet,
    queryFn: ({ signal }) => operationApi.vehicles(organizationId, { limit: 50 }, signal),
  });
  const drivers = useQuery({
    queryKey: [...key, 'drivers'],
    enabled: needsProfiles,
    queryFn: ({ signal }) => operationApi.drivers(organizationId, { limit: 50 }, signal),
  });
  const freightList = useQuery({
    queryKey: [...key, 'freight', appliedSearch],
    enabled: showLegacySelector,
    queryFn: ({ signal }) => operationApi.freight(organizationId, { limit: 50, search: appliedSearch || undefined }, signal),
  });
  const tripList = useQuery({
    queryKey: [...key, 'trips', appliedSearch],
    enabled: showLegacySelector || (section === 'expenses' && managing && mode === 'fleet'),
    queryFn: ({ signal }) => operationApi.trips(organizationId, { limit: 50, search: appliedSearch || undefined, status: section === 'expenses' ? 'COMPLETED' : undefined }, signal),
  });

  const effectiveChosen = chosen || (initialInputs && freightList.data?.items[0] ? 'freight/' + freightList.data.items[0].id : '');
  const [kind, recordId] = effectiveChosen.split('/');
  const tripMode = kind === 'trip';
  const trip = useQuery({
    queryKey: [...key, 'trip', recordId],
    enabled: !!recordId && tripMode && showLegacySelector,
    queryFn: ({ signal }) => request('/trips/' + recordId, tripSchema, { organizationId, signal }),
  });
  const freight = useQuery({
    queryKey: [...key, 'load', recordId],
    enabled: !!recordId && !tripMode && showLegacySelector,
    queryFn: ({ signal }) => request('/freight-listings/' + recordId, freightSchema, { organizationId, signal }),
  });

  const baseTabs: FinanceTab[] = canReadCenter
    ? mode === 'shipper'
      ? ['overview', 'profitability', 'customersCarriers', 'routesShipments', 'budgets', 'invoices', 'valueLedger', ...(managing ? ['cpie', 'profiles', 'scenarios'] as FinanceTab[] : [])]
      : ['overview', 'profitability', 'vehiclesDrivers', 'customersCarriers', 'routesShipments', 'expenses', 'budgets', 'invoices', 'cashFlow', 'valueLedger', ...(managing ? ['cpie', 'profiles', 'scenarios'] as FinanceTab[] : [])]
    : ['cpie', 'scenarios'];

  const activeSection: FinanceTab = baseTabs.includes(section) ? section : baseTabs[0];

  const choices = [
    ...(tripList.data?.items ?? []).map(row => ({ value: 'trip/' + row.id, text: row.reference + ' · ' + row.snapshot.cargo })),
    ...(freightList.data?.items ?? []).map(row => ({ value: 'freight/' + row.id, text: row.cargo + ' · ' + row.originCity + ' → ' + row.destinationCity })),
  ];
  const selectedFallback = effectiveChosen && !choices.some(row => row.value === effectiveChosen);

  return (
    <div className="finance-workspace fc-root">
      <PageHeader title={fc.labels.title} description={`${organization.name} · ${fc.labels.subtitle}`} />

      {accountant && (
        <div className="fc-notice fc-notice-info" role="status">{fc.labels.readOnlyAccountant}</div>
      )}

      <div className="fc-filter-bar">
        {isMixedOrg && (
          <div className="fc-mode-switch" role="group" aria-label="Finans Modu">
            <Button type="button" className={mode === 'fleet' ? '' : 'secondary'} onClick={() => setSelectedMode('fleet')}>{fc.labels.fleetMode}</Button>
            <Button type="button" className={mode === 'shipper' ? '' : 'secondary'} onClick={() => setSelectedMode('shipper')}>{fc.labels.shipperMode}</Button>
          </div>
        )}
        <FormField label={fc.labels.from}>
          <input type="date" value={filters.from} onChange={e => setFilters(prev => ({ ...prev, from: e.target.value }))} />
        </FormField>
        <FormField label={fc.labels.to}>
          <input type="date" value={filters.to} onChange={e => setFilters(prev => ({ ...prev, to: e.target.value }))} />
        </FormField>
        <FormField label={fc.labels.currency}>
          <select value={activeFilters.currency} onChange={e => setFilters(prev => ({ ...prev, currency: e.target.value }))}>
            <option value="TRY">TRY</option>
            <option value="EUR">EUR</option>
            <option value="USD">USD</option>
            <option value="GBP">GBP</option>
          </select>
        </FormField>
        <FormField label={fc.labels.taxBasis}>
          <select value={filters.taxBasis} onChange={e => setFilters(prev => ({ ...prev, taxBasis: e.target.value as 'NET' | 'GROSS' }))}>
            <option value="NET">NET</option>
            <option value="GROSS">GROSS</option>
          </select>
        </FormField>
      </div>

      <nav className="finance-tabs" aria-label={fc.labels.title}>
        {baseTabs.map(item => (
          <Button
            key={item}
            className={activeSection === item ? '' : 'secondary'}
            aria-pressed={activeSection === item}
            onClick={() => setSection(item)}
          >
            {fc.tabs[item]}
          </Button>
        ))}
      </nav>

      {contextQuery.error && <OperationResult error={contextQuery.error} retry={() => void contextQuery.refetch()} />}

      {ctx && canReadCenter && (
        <>
          {activeSection === 'overview' && (
            mode === 'shipper'
              ? <ShipperOverviewSection ctx={ctx} userId={userId} filters={activeFilters} />
              : <>
                  <FleetOverviewSection ctx={ctx} userId={userId} filters={activeFilters} />
                  <FinanceOverviewPanel organizationId={organizationId} queryKey={key} />
                </>
          )}

          {activeSection === 'profitability' && (
            mode === 'shipper'
              ? <ShipperShipmentsSection ctx={ctx} userId={userId} filters={activeFilters} />
              : <FleetProfitabilitySection ctx={ctx} userId={userId} filters={activeFilters} defaultGroup="trip" allowedGroups={['trip', 'route', 'customer', 'vehicle', 'driver']} />
          )}

          {activeSection === 'vehiclesDrivers' && mode === 'fleet' && (
            <FleetProfitabilitySection ctx={ctx} userId={userId} filters={activeFilters} defaultGroup="vehicle" allowedGroups={['vehicle', 'driver']} />
          )}

          {activeSection === 'customersCarriers' && (
            mode === 'shipper'
              ? <ShipperCarriersSection ctx={ctx} userId={userId} filters={activeFilters} />
              : <FleetProfitabilitySection ctx={ctx} userId={userId} filters={activeFilters} defaultGroup="customer" allowedGroups={['customer']} />
          )}

          {activeSection === 'routesShipments' && (
            mode === 'shipper'
              ? <ShipperShipmentsSection ctx={ctx} userId={userId} filters={activeFilters} />
              : <FleetProfitabilitySection ctx={ctx} userId={userId} filters={activeFilters} defaultGroup="route" allowedGroups={['route', 'trip']} />
          )}

          {activeSection === 'expenses' && mode === 'fleet' && (
            <div className="fc-root">
              <FleetFixedCostsSection
                ctx={ctx}
                userId={userId}
                filters={activeFilters}
                vehicles={(vehicles.data?.items ?? []).map(v => ({ id: v.id, plate: v.plate }))}
              />
              {managing && (
                <section className="private-panel" style={{ display: 'grid', gap: 10 }}>
                  <h3>Sefer Bazlı Gerçek Gider Defteri</h3>
                  <FormField label={label('trip')}>
                    <select value={tripMode ? effectiveChosen : ''} onChange={e => setChosen(e.target.value)}>
                      <OptionalRecord />
                      {(tripList.data?.items ?? []).map(row => (
                        <option key={row.id} value={'trip/' + row.id}>{row.reference} · {row.snapshot.cargo}</option>
                      ))}
                    </select>
                  </FormField>
                  {trip.data?.status === 'COMPLETED' && (
                    <FinanceEntries key={trip.data.id} trip={trip.data} kind="costs" organizationId={organizationId} queryKey={key} />
                  )}
                </section>
              )}
            </div>
          )}

          {activeSection === 'budgets' && (
            <ShipperBudgetsSection ctx={ctx} userId={userId} filters={activeFilters} />
          )}

          {activeSection === 'invoices' && (
            <div className="fc-root">
              <ReconciliationDisputesPanel
                organization={organization}
                userId={userId}
                expire={expire}
                demo={demo}
                mode="invoices"
                initialTripId={tripMode ? recordId : undefined}
              />
              <ReceivablesWorkspace organizationId={organizationId} userId={userId} role={organization.role} />
            </div>
          )}

          {activeSection === 'cashFlow' && (
            <div className="fc-root">
              <FleetCashFlowSection ctx={ctx} userId={userId} filters={activeFilters} />
              <ReceivablesWorkspace organizationId={organizationId} userId={userId} role={organization.role} />
            </div>
          )}

          {activeSection === 'valueLedger' && (
            <ValueLedgerView ctx={ctx} userId={userId} filters={activeFilters} />
          )}
        </>
      )}

      {activeSection === 'profiles' && managing && (
        <FinanceProfilesPanel
          organizationId={organizationId}
          queryKey={key}
          profiles={profiles.data ?? []}
          vehicles={vehicles.data?.items ?? []}
          drivers={drivers.data?.items ?? []}
        />
      )}

      {showLegacySelector && (
        <>
          <div className="private-panel finance-record-select">
            <form className="private-actions" onSubmit={event => { event.preventDefault(); setAppliedSearch(search.trim()); }}>
              <FormField label={t.search}><input type="search" maxLength={80} value={search} onChange={event => setSearch(event.target.value)} /></FormField>
              <Button className="secondary" type="submit">{t.search}</Button>
            </form>
            <FormField label={label('reference')}>
              <select value={effectiveChosen} onChange={event => setChosen(event.target.value)}>
                <OptionalRecord />
                {selectedFallback && <option value={effectiveChosen}>{effectiveChosen.split('/')[1]}</option>}
                {choices.map(item => <option key={item.value} value={item.value}>{item.text}</option>)}
              </select>
            </FormField>
            <OperationResult pending={tripList.isPending} error={tripList.error ?? freightList.error} retry={() => {
              void tripList.refetch();
              void freightList.refetch();
            }} />
          </div>
          {recordId && (
            <OperationResult
              pending={tripMode ? trip.isPending : freight.isPending}
              error={tripMode ? trip.error : freight.error}
              retry={() => { if (tripMode) void trip.refetch(); else void freight.refetch(); }}
            />
          )}
          <FinanceCalculator
            key={effectiveChosen + '/' + activeSection + (initialInputs?.routeLabel ?? '')}
            organizationId={organizationId}
            queryKey={key}
            trip={tripMode ? trip.data : undefined}
            freight={tripMode ? undefined : freight.data}
            vehicles={vehicles.data?.items ?? []}
            drivers={drivers.data?.items ?? []}
            profiles={profiles.data ?? []}
            compare={activeSection === 'scenarios'}
            initialInputs={initialInputs}
          />
          {managing && activeSection === 'cpie' && trip.data?.status === 'COMPLETED' && (
            <FinanceVariance key={trip.data.id} trip={trip.data} organizationId={organizationId} queryKey={key} />
          )}
        </>
      )}
    </div>
  );
}
