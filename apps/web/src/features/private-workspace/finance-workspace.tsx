import { useWorkspaceRequest } from './workspace-request';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { freightSchema, idSchema, profileView, tripSchema } from '@freightos/contracts';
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
import { ReIntelligencePanel } from './re-intelligence-panel';
import { useDocumentsCopy } from './documents-copy';

const sections = ['summary', 'receivables', 'intelligence', 'profitability', 'revenue', 'expenses', 'reconciliation', 'profiles', 'scenarios'] as const;
type Section = (typeof sections)[number];

export default function FinanceWorkspace({ organization, userId, expire, demo, initialInputs }: OperationContext & { initialInputs?: QuotePrefill }) {
  const request = useWorkspaceRequest();
  const { operationApi } = useOperationsApi();
  const { label, t } = useFinanceCopy();
  const docsCopy = useDocumentsCopy();
  const params = useSearchParams();
  const linkedTrip = idSchema.safeParse(params.get('financeTrip')).data;
  const linkedFreight = idSchema.safeParse(params.get('financeFreight')).data;
  const managing = organization.role === 'OWNER' || organization.role === 'ADMIN';
  const accountant = organization.role === 'ACCOUNTANT';
  const organizationId = organization.id;
  const key = ['private', userId, 'finance', organizationId];
  const [section, setSection] = useState<Section>(linkedTrip || linkedFreight || initialInputs || !managing ? 'profitability' : params.get('financeSection') === 'profiles' ? 'profiles' : 'summary');
  const [chosen, setChosen] = useState(linkedTrip ? 'trip/' + linkedTrip : linkedFreight ? 'freight/' + linkedFreight : '');
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const showSelector = section !== 'summary' && section !== 'receivables' && section !== 'intelligence' && section !== 'profiles' && section !== 'reconciliation';
  const ledger = section === 'expenses' || section === 'revenue';
  const calculator = section === 'profitability' || section === 'scenarios';
  const needsProfiles = calculator || section === 'profiles';
  const needsFleet = needsProfiles && (!chosen.startsWith('trip/') || section === 'profiles');
  const profiles = useQuery({ queryKey: [...key, 'profiles'], enabled: needsProfiles,
    queryFn: ({ signal }) => request('/finance/cost-profiles', profileView.array(), { organizationId, signal }) });
  const vehicles = useQuery({ queryKey: [...key, 'vehicles'], enabled: needsFleet,
    queryFn: ({ signal }) => operationApi.vehicles(organizationId, { limit: 50 }, signal) });
  const drivers = useQuery({ queryKey: [...key, 'drivers'], enabled: needsFleet,
    queryFn: ({ signal }) => operationApi.drivers(organizationId, { limit: 50 }, signal) });
  const freightList = useQuery({ queryKey: [...key, 'freight', appliedSearch], enabled: showSelector && !ledger,
    queryFn: ({ signal }) => operationApi.freight(organizationId, { limit: 50, search: appliedSearch || undefined }, signal) });
  const tripList = useQuery({ queryKey: [...key, 'trips', appliedSearch, ledger], enabled: showSelector,
    queryFn: ({ signal }) => operationApi.trips(organizationId, { limit: 50, search: appliedSearch || undefined,
      status: ledger ? 'COMPLETED' : undefined }, signal) });
  const effectiveChosen = chosen || (initialInputs && freightList.data?.items[0] ? 'freight/' + freightList.data.items[0].id : '');
  const [kind, recordId] = effectiveChosen.split('/');
  const tripMode = kind === 'trip';
  const trip = useQuery({ queryKey: [...key, 'trip', recordId], enabled: !!recordId && tripMode && showSelector,
    queryFn: ({ signal }) => request('/trips/' + recordId, tripSchema, { organizationId, signal }) });
  const freight = useQuery({ queryKey: [...key, 'load', recordId], enabled: !!recordId && !tripMode && calculator,
    queryFn: ({ signal }) => request('/freight-listings/' + recordId, freightSchema, { organizationId, signal }) });

  const sectionList = managing ? sections : accountant ? (['summary', 'receivables', 'intelligence', 'profitability'] as const) : sections.filter(item => item === 'profitability' || item === 'scenarios');
  const choices = [
    ...(tripList.data?.items ?? []).map(row => ({ value: 'trip/' + row.id, text: row.reference + ' · ' + row.snapshot.cargo })),
    ...(!ledger ? (freightList.data?.items ?? []).map(row => ({ value: 'freight/' + row.id, text: row.cargo + ' · ' + row.originCity + ' → ' + row.destinationCity })) : []),
  ];
  const labelChosen = tripMode ? trip.data?.reference : freight.data?.cargo;
  const visibleChoice = ledger && !tripMode ? '' : effectiveChosen;
  const selectedFallback = visibleChoice && !choices.some(row => row.value === visibleChoice);
  const resources = [profiles, vehicles, drivers];

  return <div className="finance-workspace">
    <PageHeader title={label('finance')} description={organization.name} />
    <nav className="finance-tabs" aria-label={label('finance')}>
      {sectionList.map(item => <Button key={item} className={section === item ? '' : 'secondary'} aria-pressed={section === item}
        onClick={() => setSection(item)}>{item === 'reconciliation' ? docsCopy.d('tabReconciliation') : item === 'receivables' ? 'Tahsilat & Kârlılık' : item === 'intelligence' ? 'Akıllı Finans' : label(item)}</Button>)}
    </nav>
    {section === 'summary' && <FinanceOverviewPanel organizationId={organizationId} queryKey={key} />}
    {section === 'receivables' && (managing || accountant) && (
      <ReceivablesWorkspace organizationId={organizationId} userId={userId} role={organization.role} />
    )}
    {section === 'intelligence' && (managing || accountant) && (
      <ReIntelligencePanel organizationId={organizationId} queryKey={key} />
    )}
    {section === 'reconciliation' && managing && (
      <ReconciliationDisputesPanel organization={organization} userId={userId} expire={expire} demo={demo} mode="invoices" initialTripId={tripMode ? recordId : undefined} />
    )}
    {showSelector && <div className="private-panel finance-record-select">
      <form className="private-actions" onSubmit={event => { event.preventDefault(); setAppliedSearch(search.trim()); }}>
        <FormField label={t.search}><input type="search" maxLength={80} value={search} onChange={event => setSearch(event.target.value)} /></FormField>
        <Button className="secondary" type="submit">{t.search}</Button>
      </form>
      <FormField label={label(ledger ? 'trip' : 'reference')}><select value={visibleChoice} onChange={event => setChosen(event.target.value)}>
        <OptionalRecord />
        {selectedFallback && <option value={visibleChoice}>{labelChosen ?? visibleChoice.split('/')[1]}</option>}
        {choices.map(item => <option key={item.value} value={item.value}>{item.text}</option>)}
      </select></FormField>
      <OperationResult pending={tripList.isPending} error={tripList.error ?? freightList.error} retry={() => {
        void tripList.refetch();
        if (!ledger) void freightList.refetch();
      }} />
    </div>}
    {needsProfiles && resources.filter(query => query.error).map((query, index) =>
      <OperationResult key={index} error={query.error} retry={() => void query.refetch()} />)}
    {section === 'profiles' && <FinanceProfilesPanel organizationId={organizationId} queryKey={key}
      profiles={profiles.data ?? []} vehicles={vehicles.data?.items ?? []} drivers={drivers.data?.items ?? []} />}
    {calculator && <>
      {recordId && <OperationResult pending={tripMode ? trip.isPending : freight.isPending} error={tripMode ? trip.error : freight.error}
        retry={() => { if (tripMode) void trip.refetch(); else void freight.refetch(); }} />}
      <FinanceCalculator key={effectiveChosen + '/' + section + (initialInputs?.routeLabel ?? '')} organizationId={organizationId} queryKey={key}
        trip={tripMode ? trip.data : undefined} freight={tripMode ? undefined : freight.data}
        vehicles={vehicles.data?.items ?? []} drivers={drivers.data?.items ?? []} profiles={profiles.data ?? []} compare={section === 'scenarios'}
        initialInputs={initialInputs} />
      {managing && section === 'profitability' && trip.data?.status === 'COMPLETED' &&
        <FinanceVariance key={trip.data.id} trip={trip.data} organizationId={organizationId} queryKey={key} />}
    </>}
    {ledger && managing && (trip.data?.status === 'COMPLETED' ? <FinanceEntries key={trip.data.id + section}
      trip={trip.data} kind={section === 'expenses' ? 'costs' : 'revenue'} organizationId={organizationId} queryKey={key} />
      : <p className="private-empty">{label('none')}</p>)}
  </div>;
}
