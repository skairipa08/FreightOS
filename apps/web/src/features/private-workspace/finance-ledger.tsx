import { FleetResults, ProfitDetail, evidenceLabels } from './finance-results';
import { useWorkspaceRequest } from './workspace-request';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState, type FormEvent } from 'react';
import { actualSummary, calibrationTargetScopeSchema, costCategory, cpieCalibrationProposalViewSchema, createCalibrationProposalInputSchema, entryInput, entryView, estimateView, finalizeInput, financeCurrency, financeOverview, reviewCalibrationProposalInputSchema, tripActualComparisonSchema, varianceView,
  type EntryInput, type TripItem } from '@freightos/contracts';
import type { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { StatusBadge } from '@/components/ui/feedback';
import { useFinanceCopy } from './finance-copy';
import { amountField, DecimalField, FinanceError, FinanceSelect, OptionalRecord, PrimarySubmit, today } from './finance-ui';
import { useOperationsApi } from './operations-api';
import { formText, OperationResult, OperationTable } from './operations-ui';

type Entry = z.infer<typeof entryView>;
type FinanceProps = { organizationId: string; queryKey: unknown[] };
type Kind = 'costs' | 'revenue';
const source = { label: 'MANUAL_INPUT', evidence: 'C' } as const;

export function FinanceOverviewPanel({ organizationId, queryKey }: FinanceProps) {
  const request = useWorkspaceRequest();
  const { t, locale, label, money, rate } = useFinanceCopy();
  const [fleetPageState, setFleetPageState] = useState({ organizationId, page: 1 });
  const fleetPage = fleetPageState.organizationId === organizationId ? fleetPageState.page : 1;
  const setFleetPage = (updater: (prev: number) => number) => {
    setFleetPageState(prev => {
      const current = prev.organizationId === organizationId ? prev.page : 1;
      return { organizationId, page: updater(current) };
    });
  };
  const fleetLimit = 100;
  const overviewPath = fleetPage === 1 && fleetLimit === 100
    ? '/finance/overview'
    : `/finance/overview?fleetPage=${fleetPage}&fleetLimit=${fleetLimit}`;
  const metrics = useQuery({ queryKey: [...queryKey, 'overview', fleetPage, fleetLimit],
    queryFn: ({ signal }) => request(overviewPath, financeOverview, { organizationId, signal }) });
  const pagination = metrics.data?.fleetPagination;
  const totalCount = pagination?.totalCount ?? metrics.data?.completeTrips ?? 0;
  const totalPages = pagination?.totalPages ?? Math.ceil(totalCount / fleetLimit);
  const hasMore = pagination?.hasMore ?? fleetPage * fleetLimit < totalCount;
  const rangeStart = totalCount === 0 ? 0 : (fleetPage - 1) * fleetLimit + 1;
  const rangeEnd = Math.min(totalCount, (fleetPage - 1) * fleetLimit + (metrics.data?.fleet?.length ?? 0));
  return <>
    <OperationResult pending={metrics.isPending} error={metrics.error} retry={() => void metrics.refetch()} />
    {metrics.data && <>
      <div className="finance-metrics finance-summary-metrics">
        <div><span>{label('completed')}</span><strong>{metrics.data.completeTrips}</strong></div>
        <div><span>{label('incomplete')}</span><strong data-sign={metrics.data.incompleteTrips ? 'unknown' : undefined}>{metrics.data.incompleteTrips}</strong></div>
      </div>
      {!metrics.data.totals.length && <p className="private-empty">{label('RECONCILIATION_REQUIRED')}</p>}
      {metrics.data.totals.map(row => <section className="private-panel finance-content" key={row.currency+row.basis}>
        <h2>{row.currency} · {label('actual')} {row.basis && label(row.basis)}</h2>
        <div className="finance-metrics">
          <div><span>{label('revenue')}</span><strong>{money(row.revenue, row.currency)}</strong></div>
          <div><span>{label('totalCost')}</span><strong>{money(row.cost, row.currency)}</strong></div>
          <div><span>{label('profit')}</span><strong data-sign={row.profit.startsWith('-') ? 'loss' : 'gain'}>{money(row.profit, row.currency)}</strong></div>
          <div><span>{label('margin')}</span><strong>{rate(row.margin)}</strong></div>
        </div>
        <p>{label('profitable')} <b>{row.profitable}</b> · {label('loss')} <b>{row.loss}</b> · {label('costPerKm')} <b>{money(row.costPerKm, row.currency)}</b>
          {' · '}{label('distanceCoverage')} {row.withDistance}</p>
      </section>)}
      {!!metrics.data.fleet?.length && <FleetResults rows={metrics.data.fleet}/>}
      {(totalCount > fleetLimit || fleetPage > 1) && (
        <div className="private-actions private-pagination">
          <Button
            type="button"
            className="secondary"
            disabled={fleetPage <= 1 || metrics.isFetching}
            onClick={() => setFleetPage(p => Math.max(1, p - 1))}
          >
            {t.previous}
          </Button>
          <span>
            {`${rangeStart.toLocaleString(locale)}–${rangeEnd.toLocaleString(locale)} / ${totalCount.toLocaleString(locale)} (${t.page} ${fleetPage.toLocaleString(locale)}/${Math.max(1, totalPages).toLocaleString(locale)})`}
          </span>
          <Button
            type="button"
            className="secondary"
            disabled={!hasMore || metrics.isFetching}
            onClick={() => setFleetPage(p => p + 1)}
          >
            {t.next}
          </Button>
        </div>
      )}
      <div className="finance-overview-ledgers">
        {([['revenue', metrics.data.revenue], ['expenses', metrics.data.costs]] as const).map(([name, rows]) =>
          <section key={name} className="private-panel"><h2>{label(name)}</h2>
            <EntryList entries={rows.slice(0, 5)} />
          </section>)}
      </div>
    </>}
  </>;
}

export function FinanceEntries({ organizationId, queryKey, trip, kind }: FinanceProps & { trip: TripItem; kind: Kind }) {
  const request = useWorkspaceRequest();
  const { label, t } = useFinanceCopy();
  const client = useQueryClient();
  const [open, setOpen] = useState<'new' | Entry>();
  const [invalid, setInvalid] = useState(false);
  const [origin,setOrigin]=useState('MANUAL');
  const [basis,setBasis]=useState('');
  const [category,setCategory]=useState('FUEL');
  const [entryId, setEntryId] = useState('');
  const path = '/finance/trips/' + trip.id;
  const entries = useQuery({ queryKey: [...queryKey, trip.id, kind], queryFn: ({ signal }) =>
    request(path + '/' + kind, entryView.array(), { organizationId, signal }) });
  const write = useMutation({
    mutationFn: ({ body, target }: { body: EntryInput | { reason: string }; target?: string }) =>
      request(target ? path + '/entries/' + target + '/reversal' : path + '/' + kind, entryView,
        { organizationId, method: target ? 'PATCH' : 'POST', body }),
    onSuccess: () => { setOpen(undefined); void client.invalidateQueries({ queryKey }); },
  });
  const revenue = kind === 'revenue';
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setInvalid(false);
    const form = new FormData(event.currentTarget);
    if (open && open !== 'new') {
      write.mutate({ target: open.id, body: { reason: formText(form, 'reason') } });
      return;
    }
    const data = entryInput.safeParse({
      origin, basis:basis||undefined, allocationRule:formText(form,'allocationRule')||undefined,
      waitingLocation:formText(form,'waitingLocation')||undefined,
      id: entryId, category: form.get('category'), currency: form.get('currency'), quantity: amountField(form, 'quantity'),
      taxBasis:formText(form,'taxBasis')||undefined,
      unitPrice: amountField(form, 'unitPrice'), tax: amountField(form, 'tax'), transactionOn: form.get('date'), unit: formText(form, 'unit'),
      description: formText(form, 'description'), externalRef: formText(form, 'invoice') || undefined,
      agreed: amountField(form, 'agreed'), collection: form.get('collection') ?? undefined,
      classification: form.get('classification') ?? 'ECONOMIC', vehicleId: formText(form, 'vehicleId') || undefined,
      source: { evidence:basis==='MEASURED'?'A':'C', label: formText(form, 'source') || origin },
    });
    setInvalid(!data.success);
    if (data.success) write.mutate({ body: data.data });
  }

  const title = open && open !== 'new' ? label('reverse') : label(revenue ? 'addRevenue' : 'addExpense');
  return <section className="private-panel">
    <div className="private-section-head">
      <h2>{label(revenue ? 'revenue' : 'expenses')}</h2>
      <Button disabled={trip.status !== 'COMPLETED'} onClick={() => {
        setBasis(''); setOrigin('MANUAL'); setCategory('FUEL'); setEntryId(crypto.randomUUID()); setInvalid(false); write.reset(); setOpen('new');
      }}>{label(revenue ? 'addRevenue' : 'addExpense')}</Button>
    </div>
    <OperationResult pending={entries.isPending} error={entries.error} retry={() => void entries.refetch()} />
    {entries.data && <EntryList entries={entries.data} reverse={entry => { write.reset(); setInvalid(false); setOpen(entry); }} />}
    <Dialog open={!!open} title={title} drawer visibleTitle className="private-workspace private-dialog"
      closeLabel={t.close} onOpenChange={show => { if (!show && !write.isPending) setOpen(undefined); }}>
      {open && <form className="private-panel private-form finance-form" onSubmit={submit}>
        {open !== 'new' ? <FormField label={label('reason')}><textarea required minLength={3} maxLength={240} name="reason" /></FormField>
          : <div className="finance-fields">
            <FormField label="Belge kaynağı"><select name="origin" value={origin} onChange={e=>{
              const value=e.target.value;setOrigin(value);
              if(value==='HGS'||value==='FUEL_RECEIPT')setCategory(value==='HGS'?'TOLL':'FUEL');
              setBasis(value==='MANUAL'?'':'MEASURED');
            }}>
              <option value="MANUAL">Elle kayıt</option><option value="INVOICE">Fatura</option>
              {!revenue && <><option value="FUEL_RECEIPT">Yakıt fişi</option><option value="HGS">HGS dökümü</option></>}
            </select></FormField>
            <FormField label="Tutar dayanağı"><select value={basis} onChange={e=>setBasis(e.target.value)}>
              <option value="">Beyan</option><option value="MEASURED">Belgeli ölçüm</option>
              {!revenue && <option value="ALLOCATED">Dağıtılan maliyet</option>}
              <option value="ESTIMATED">Tahmini · mutabakata kapalı</option>
            </select></FormField>
            {basis==='ALLOCATED' && <FormField label="Dağıtım yöntemi"><input name="allocationRule" required maxLength={120}/></FormField>}
            <FormField label={label('category')}><select name="category" value={revenue?undefined:category} onChange={e=>setCategory(e.target.value)}>
              {(revenue ? ['FREIGHT','EXTRA_REVENUE'] : costCategory.options.filter(code => code !== 'RISK')).map(code => <option key={code} value={code}>{label(code)}</option>)}
            </select></FormField>
            {!revenue && category==='WAIT' && <FormField label="Bekleme yeri"><input name="waitingLocation" maxLength={120}/></FormField>}
            <p className="finance-meta">Net birim tutarını ve vergiyi ayrı girin. Belge satırına özgü referans kullanın. Fatura mutabakatından aktarılan kayıtları yeniden girmeyin.</p>
            <FinanceSelect name="currency" label={label('currency')}>{financeCurrency.options.map(value => <option key={value}>{value}</option>)}</FinanceSelect>
            <FormField label={label('description')}><input name="description" required maxLength={120} /></FormField>
            <FormField label={label('date')}><input type="date" name="date" required defaultValue={today()} /></FormField>
            <DecimalField name="quantity" caption={label('quantity')} required defaultValue="1" />
            <FormField label={label('unit')}><input key={origin} name="unit" defaultValue={origin==='FUEL_RECEIPT'?'L':'trip'} required maxLength={32} /></FormField>
            {!revenue && category==='FUEL' && <small>Fiş için L, ölçülmüş sefer tüketimi için L_MEASURED kullanın. İkisini aynı gider olarak kaydetmeyin.</small>}
            <DecimalField name="unitPrice" caption={label('unitPrice')} required />
            <FormField label={label('taxBasis')}><select name="taxBasis" defaultValue="NET">
              <option value="NET">{label('NET')}</option><option value="GROSS">{label('GROSS')}</option>
            </select></FormField>
            <DecimalField name="tax"  caption={label('tax')} />
            <FormField label={label(revenue ? 'revenueRef' : 'invoice')}><input name="invoice" required={revenue||origin!=='MANUAL'||basis==='MEASURED'} maxLength={120} /></FormField>
            <FormField label={label('source')}><input name="source" maxLength={120} /></FormField>
            {revenue ? <>
              <DecimalField name="agreed" caption={label('agreed')} />
              <FinanceSelect name="collection" label={label('collection')}>{['UNPAID','PARTIAL','PAID'].map(value => <option key={value} value={value}>{label(value)}</option>)}</FinanceSelect>
            </> : <>
              <FinanceSelect name="classification" label={label('classification')}>{['ECONOMIC','ACCOUNTING','CASH_ONLY'].map(value => <option key={value} value={value}>{label(value)}</option>)}</FinanceSelect>
              <FinanceSelect name="vehicleId" label={label('vehicle')}><OptionalRecord />
                <option value={trip.vehicleId}>{trip.vehiclePlate}</option>{trip.trailerId && <option value={trip.trailerId}>{trip.trailerPlate}</option>}
              </FinanceSelect>
            </>}
          </div>}
        {invalid && <p role="alert">{label('invalid')}</p>}<FinanceError error={write.error} />
        <div className="private-actions"><PrimarySubmit busy={write.isPending} text={t.save} /></div>
      </form>}
    </Dialog>
  </section>;
}

function EntryList({ entries, reverse }: { entries: Entry[]; reverse?: (entry: Entry) => void }) {
  const { label, money, t, locale } = useFinanceCopy();
  if (!entries.length) return <p className="private-empty">{label('none')}</p>;
  return <OperationTable title={label('actual')} items={entries} fields={[
    { id: 'date', label: label('date'), render: row => new Intl.DateTimeFormat(locale, { timeZone: 'UTC', dateStyle: 'medium' }).format(new Date(row.transactionOn)) },
    { id: 'category', label: label('category'), render: row => <>{label(row.category)}<small>{row.details.description}</small><small>{row.details.basis?evidenceLabels[row.details.basis]:'Beyan'} · {row.details.source.label} {row.details.externalRef} {row.details.taxBasis} {row.details.allocationRule} {row.details.waitingLocation}</small></> },
    { id: 'amount', label: label('amount'), render: row => money(row.amount, row.currency) },
    { id: 'status', label: t.status, render: row => row.reversedAt
      ? <><StatusBadge muted>{label('reversed')}</StatusBadge><small>{row.reversalReason}</small></>
      : <StatusBadge>{label(row.details.collection ?? row.details.classification)}</StatusBadge> },
    ...(reverse ? [{ id: 'actions', label: t.actions, render: (row: Entry) => !row.reversedAt &&
      <Button className="secondary" onClick={() => reverse(row)}>{label('reverse')}</Button> }] : []),
  ]} />;
}

export function FinanceVariance({ organizationId, queryKey, trip }: FinanceProps & { trip: TripItem }) {
  const request = useWorkspaceRequest();
  const { operationApi } = useOperationsApi();
  const { locale, label, money, rate } = useFinanceCopy();
  const client = useQueryClient();
  const [estimateId, setEstimateId] = useState('');
  const [invalid, setInvalid] = useState(false);
  const path = '/finance/trips/' + trip.id;
  const variance = useQuery({ queryKey: [...queryKey, trip.id, 'variance'],
    queryFn: ({ signal }) => request(path + '/variance', varianceView, { organizationId, signal }) });
  const estimates = useQuery({ queryKey: [...queryKey, trip.id, 'reconcile-estimates'],
    queryFn: ({ signal }) => request('/finance/estimates?tripId=' + trip.id, estimateView.array(), { organizationId, signal }) });
  const reconcile = useMutation({
    mutationFn: (body: z.infer<typeof finalizeInput>) => request(path + '/reconcile', actualSummary, { organizationId, method: 'POST', body }),
    onSuccess: () => void client.invalidateQueries({ queryKey }),
  });
  const actuals = useQuery({
    queryKey: [...queryKey, trip.id, 'pilot-actuals'],
    queryFn: ({ signal }) => request('/pilot/trips/' + trip.id + '/actuals', tripActualComparisonSchema, { organizationId, signal }),
  });
  const fleet = useQuery({queryKey:[...queryKey,'overview'],
    queryFn:({signal})=>request('/finance/overview',financeOverview,{organizationId,signal})});
  const [maxFleetPages, setMaxFleetPages] = useState(10);
  const totalFleetPages = fleet.data?.fleetPagination?.totalPages ?? 1;
  const totalFleetCount = fleet.data?.fleetPagination?.totalCount ?? fleet.data?.fleet?.length ?? 0;
  const targetFleetPages = Math.min(totalFleetPages, maxFleetPages);
  const extraFleet = useQuery({
    queryKey: [...queryKey, 'overview-extra', targetFleetPages, totalFleetCount],
    enabled: Boolean(fleet.data?.fleetPagination?.hasMore && targetFleetPages > 1),
    queryFn: async ({ signal }) => {
      const extraRows: NonNullable<z.infer<typeof financeOverview>['fleet']> = [];
      for (let page = 2; page <= targetFleetPages; page += 1) {
        const res = await request(`/finance/overview?fleetPage=${page}&fleetLimit=100`, financeOverview, { organizationId, signal });
        if (res.fleet?.length) extraRows.push(...res.fleet);
      }
      return extraRows;
    },
  });
  const allFleetRows = useMemo(() => {
    const merged = [...(fleet.data?.fleet ?? []), ...(extraFleet.data ?? [])];
    const seen = new Set<string>();
    return merged.filter(row => {
      if (seen.has(row.tripId)) return false;
      seen.add(row.tripId);
      return true;
    });
  }, [fleet.data?.fleet, extraFleet.data]);
  const [sampleError,setSampleError]=useState(false);
  const [vehicleOnly,setVehicleOnly]=useState(true);
  const proposals = useQuery({
    queryKey: [...queryKey, 'calibration-proposals'],
    queryFn: ({ signal }) => request('/pilot/calibration/proposals', cpieCalibrationProposalViewSchema.array(), { organizationId, signal }),
  });
  const calibrationAccuracy = useQuery({
    queryKey: [...queryKey, 'calibration-accuracy'],
    retry: false,
    queryFn: ({ signal }) => operationApi.getPilotCalibrationAccuracy(organizationId, signal),
  });
  const proposeCal = useMutation({
    mutationFn: (body: z.infer<typeof createCalibrationProposalInputSchema>) =>
      request('/pilot/calibration/proposals', cpieCalibrationProposalViewSchema, { organizationId, method: 'POST', body }),
    onSuccess: () => void client.invalidateQueries({ queryKey: [...queryKey, 'calibration-proposals'] }),
  });
  const reviewCal = useMutation({
    mutationFn: ({ id, decision, reviewNote }: { id: string; decision: 'APPROVED' | 'REJECTED' | 'ROLLBACK'; reviewNote: string }) =>
      request('/pilot/calibration/proposals/' + id + '/review', cpieCalibrationProposalViewSchema, {
        organizationId,
        method: 'PATCH',
        body: reviewCalibrationProposalInputSchema.parse({ decision, reviewNote }),
      }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: [...queryKey, 'calibration-proposals'] });
      void client.invalidateQueries({ queryKey: [...queryKey, 'calibration-accuracy'] });
    },
  });
  const data = variance.data;
  const candidates=allFleetRows.filter(r=>r.tripId!==trip.id && (!vehicleOnly||r.vehicleId===trip.vehicleId));
  if (!data) return <OperationResult pending={variance.isPending} error={variance.error} retry={() => void variance.refetch()} />;
  const currency = data.actual.currency;
  const selected = estimates.data?.find(item => item.id === estimateId) ?? data.estimate;
  return <section className="private-panel finance-content">
    <h2>{label('variance')}</h2>
    <div className="finance-metrics">
      <div><span>{label('estimate')} · {label('profit')}</span><strong>{money(data.estimate?.result.profit ?? null, currency)}</strong></div>
      <div><span>{label('actual')} · {label('profit')}</span><strong data-sign={data.actual.profit?.startsWith('-') ? 'loss' : undefined}>{money(data.actual.profit, currency)}</strong></div>
      <div><span>{label('difference')}</span><strong>{money(data.delta, currency)}</strong></div>
      <div><span>{label('percent')}</span><strong>{data.deltaRatio===null?'—':new Intl.NumberFormat('tr-TR',{style:'percent',maximumFractionDigits:1}).format(Number(data.deltaRatio))}</strong></div>
    </div>
    <ProfitDetail data={data}/>
    <p>{label('knownCosts')} <b>{data.actual.entries.some(e=>!e.reversedAt&&e.kind==='COST'&&e.details.classification==='ECONOMIC'&&e.details.basis!=='ESTIMATED')?money(data.actual.knownCosts, currency):'—'}</b> · {label('revenue')} <b>{data.actual.missing.includes('FREIGHT_REVENUE_MISSING')?'—':money(data.actual.knownRevenue, currency)}</b></p>
    {data.delta !== null && <dl className="finance-compact">
      <div><dt>{label('revenueEffect')}</dt><dd>{money(data.revenueEffect, currency)}</dd></div>
      <div><dt>{label('costEffect')}</dt><dd>{money(data.costEffect, currency)}</dd></div>
    </dl>}
    {data.actual.missing.length > 0 && <ul className="finance-notice">{data.actual.missing.map(item => <li key={item}>{item.startsWith('ESTIMATED_')?'Tahmini kayıt · '+label(item.slice(10)):label(item)}</li>)}</ul>}
    {data.categories.length > 0 && <OperationTable title={label('variance')} items={data.categories.map(row => ({ ...row, id: row.category }))} fields={[
      { id: 'category', label: label('category'), render: row => <>{label(row.category)}<small>{row.bases?.map(b=>evidenceLabels[b]).join(' + ') || (row.actual===null?'—':'Beyan')}</small></> },
      { id: 'estimate', label: label('estimate'), render: row => money(row.estimated, currency) },
      { id: 'actual', label: label('actual'), render: row => money(row.actual, currency) },
      { id: 'delta', label: label('difference'), render: row => money(row.difference, currency) },
      { id: 'ratio', label: label('percent'), render: row => rate(row.ratio) },
      { id:'reason',label:'Sapma ve kayıt açıklaması',render:row=><>{row.actual===null ?
        (row.estimated===null?'Uygulanmıyor veya kapsam dışı':'Gerçekleşen kayıt eksik') :
        row.estimated===null?'Tahminde yok':row.difference==='0.00'?'Eşleşti':row.difference?.startsWith('-')?'Tahmin altında':'Tahmin üzerinde'}
        <small>{row.reasons?.join(' · ')}</small></> },
    ]} />}
    {trip.status === 'COMPLETED' && !!estimates.data?.length && <form className="private-form" onSubmit={(event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const fx = amountField(form, 'exchangeRate');
      const original = formText(form, 'exchangeFrom');
      const fxDate = formText(form, 'exchangeDay');
      const reason = formText(form, 'reason');
      const parsed = finalizeInput.safeParse({ currency: selected?.result.currency, estimateId: selected?.id, reason,
        customer: formText(form,'customer')||undefined,
        pickupOdometer: formText(form,'pickupOdometer')?Number(form.get('pickupOdometer')):undefined,
        exchange: fx ? [{ from: original, to: selected?.result.currency, rate: fx, date: fxDate, kind: 'MANUAL', source: { ...source, label: reason } }] : [] });
      setInvalid(!parsed.success);
      if (parsed.success) reconcile.mutate(parsed.data);
    }}>
      <div className="finance-fields">
        <FormField label={label('estimate')}><select required value={selected?.id ?? ''} onChange={e => setEstimateId(e.target.value)}>
          <OptionalRecord />{estimates.data.map(row => <option key={row.id} value={row.id}>{row.title}</option>)}</select></FormField>
        <FormField label="Müşteri kodu"><input name="customer" defaultValue={data.approval?.customer??''} maxLength={120}/></FormField>
        <FormField label="Yüklemedeki sayaç (isteğe bağlı)"><input name="pickupOdometer" type="number" min={trip.startKm??0} max={trip.endKm??undefined} disabled={data.operations.km===null}/></FormField>
        <FormField label={label('reason')}><input name="reason" required maxLength={120} /></FormField>
      </div>
      <details><summary>{label('exchange')}</summary><div className="finance-fields">
        <FinanceSelect name="exchangeFrom" label={label('exchangeFrom')}><OptionalRecord />{financeCurrency.options.map(value => <option key={value}>{value}</option>)}</FinanceSelect>
        <DecimalField name="exchangeRate" caption={label('exchangeRate')} />
        <FormField label={label('date')}><input name="exchangeDay" type="date" /></FormField>
      </div></details>
      {invalid && <p role="alert">{label('invalid')}</p>}<FinanceError error={reconcile.error} />
      <div className="private-actions"><PrimarySubmit busy={reconcile.isPending} text={label('reconcile')} /></div>
    </form>}

    {actuals.data && (
      <details className="route-detail-accordion" style={{ marginTop: 14 }}>
        <summary>CPIE Gerçekleşen Karşılaştırma ve Kalibrasyon Önerisi ({actuals.data.errorCategories.length} bulgu)</summary>
        <div style={{ display: 'grid', gap: 10, paddingTop: 10 }}>
          <dl className="finance-compact">
            <div><dt>Tahmini / Gerçekleşen Karayolu Km</dt><dd>{actuals.data.distance.estimatedKm ?? '—'} / {actuals.data.distance.actualKm ?? '—'} km ({actuals.data.distance.source})</dd></div>
            <div><dt>Yakıt Satın Alımı (Tüketim Değildir!)</dt><dd>{actuals.data.consumption.fuelPurchasedLitres ?? '—'} L · Ort. Fiyat: {actuals.data.consumption.fuelAverageUnitPrice ?? '—'}</dd></div>
            <div><dt>Ölçülen Gerçek Tüketim</dt><dd>{actuals.data.consumption.measuredConsumptionLitres ?? 'Yok (MISSING_MEASURED_CONSUMPTION)'} {actuals.data.consumption.measuredL100Km ? `(${actuals.data.consumption.measuredL100Km} L/100km)` : ''}</dd></div>
            <div><dt>Tahmini / Gerçekleşen Toll</dt><dd>{money(actuals.data.toll.estimatedAmount, currency)} / {money(actuals.data.toll.actualAmount, currency)}</dd></div>
            <div><dt>Sürüş / Bekleme Süreleri</dt><dd>{actuals.data.timing.estimatedDriveHours ?? '—'}h est · {actuals.data.timing.actualTripHours ?? '—'}h gerçek · {actuals.data.timing.recordedWaitHours ?? '—'}h bekleme</dd></div>
          </dl>
          <p className="finance-meta" style={{ margin: 0 }}>
            {label('calibrationActiveNotice')}
          </p>
          {calibrationAccuracy.data && !calibrationAccuracy.data.redactedByRole && (
            <section className="private-panel" aria-label={label('calibrationAccuracyTitle')}>
              <h3>{label('calibrationAccuracyTitle')}</h3>
              <div className="finance-metrics" style={{ marginBottom: 10 }}>
                <div>
                  <span>{locale === 'en' ? 'Sample trips' : locale === 'de' ? 'Stichprobe (Fahrten)' : 'Örneklem (sefer)'}</span>
                  <strong>{calibrationAccuracy.data.sampleCount}</strong>
                </div>
                <div>
                  <span>{locale === 'en' ? 'Overall MAE' : locale === 'de' ? 'Gesamt-MAE' : 'Genel MAE'}</span>
                  <strong>{calibrationAccuracy.data.overallMaePct !== null ? `%${calibrationAccuracy.data.overallMaePct}` : '—'}</strong>
                </div>
                <div>
                  <span>{locale === 'en' ? 'Overall Bias' : locale === 'de' ? 'Gesamt-Bias' : 'Genel Sapma (Bias)'}</span>
                  <strong>{calibrationAccuracy.data.overallBiasPct != null ? `%${calibrationAccuracy.data.overallBiasPct}` : '—'}</strong>
                </div>
              </div>
              <dl className="finance-compact">
                {calibrationAccuracy.data.activeByScope.map((scopeRow, idx) => (
                  <div key={`${scopeRow.targetScope}-${scopeRow.vehicleId ?? 'company'}-${idx}`}>
                    <dt>
                      {label(scopeRow.targetScope)}
                      {' · '}
                      {scopeRow.vehicleId
                        ? (allFleetRows.find(r => r.vehicleId === scopeRow.vehicleId)?.vehicle ?? (scopeRow.vehicleId === trip.vehicleId ? trip.vehiclePlate : scopeRow.vehicleId))
                        : (locale === 'en' ? 'Company' : locale === 'de' ? 'Unternehmen' : 'Şirket')}
                    </dt>
                    <dd>
                      {scopeRow.isBaselineDefault
                        ? `${scopeRow.activeValue} (${locale === 'en' ? 'Baseline default' : locale === 'de' ? 'Basisstandard' : 'Baz değer'})`
                        : `v${scopeRow.versionNumber ?? '?'} = ${scopeRow.activeValue} (${scopeRow.evidenceCount} ${locale === 'en' ? 'trips' : locale === 'de' ? 'Fahrten' : 'sefer'})`}
                    </dd>
                  </div>
                ))}
              </dl>
              {calibrationAccuracy.data.beforeVsAfter.some(b => b.sampleCount > 0) && (
                <dl className="finance-compact" style={{ marginTop: 8 }}>
                  {calibrationAccuracy.data.beforeVsAfter.filter(b => b.sampleCount > 0).map(b => (
                    <div key={b.targetScope}>
                      <dt>{label(b.targetScope)} ({b.sampleCount})</dt>
                      <dd>
                        {locale === 'en' ? 'Before MAE' : locale === 'de' ? 'Vorher MAE' : 'Önce MAE'}: {b.maeBeforePct !== null ? `%${b.maeBeforePct}` : '—'}
                        {' → '}
                        {locale === 'en' ? 'After MAE' : locale === 'de' ? 'Nachher MAE' : 'Sonra MAE'}: {b.maeAfterPct !== null ? `%${b.maeAfterPct}` : '—'}
                        {b.biasPct !== null ? ` · Bias: %${b.biasPct}` : ''}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </section>
          )}
          {actuals.data.hasRealData && (
            <form className="private-form" onSubmit={(e: FormEvent<HTMLFormElement>) => {
              e.preventDefault();
              const fd = new FormData(e.currentTarget);
              const sample=createCalibrationProposalInputSchema.safeParse({
                targetScope: calibrationTargetScopeSchema.parse(fd.get('targetScope')),
                vehicleId:vehicleOnly?trip.vehicleId:undefined,
                tripIds:[trip.id,...fd.getAll('evidence').map(String)],
                rationale: String(fd.get('rationale') ?? '').trim(),
              });
              setSampleError(!sample.success);
              if(sample.success)proposeCal.mutate(sample.data);
            }}>
              <div className="finance-fields">
                <FormField label="Kapsam"><select value={vehicleOnly?'vehicle':'company'} onChange={e=>setVehicleOnly(e.target.value==='vehicle')}>
                  <option value="vehicle">{trip.vehiclePlate}</option><option value="company">Şirket</option></select></FormField>
                <FormField label="Diğer kanıt seferleri"><select key={String(vehicleOnly)} name="evidence" multiple required>
                  {candidates.map(r=><option key={r.tripId} value={r.tripId}>{r.reference} · {r.vehicle}</option>)}
                </select></FormField>
                <FormField label="Kalibrasyon Hedefi">
                  <select name="targetScope" defaultValue="TOLL_FACTOR">
                    <option value="CONSUMPTION_MULTIPLIER">Tüketim Çarpanı (Ölçülen tüketim gerektirir)</option>
                    <option value="TOLL_FACTOR">Toll Çarpanı</option>
                    <option value="WAIT_BASELINE">Bekleme Süresi Bazı</option>
                  </select>
                </FormField>
                <FormField label="Gerekçe">
                  <input name="rationale" required minLength={5} maxLength={500} placeholder="Mutabakatlı gerçek sefer sapmasına dayalı kalibrasyon" />
                </FormField>
              </div>
              {sampleError && <p role="alert">En fazla 49 ek sefer seçin ve en az beş karakter gerekçe girin.</p>}
              {proposeCal.error && <p role="alert">{proposeCal.error.message}</p>}
              {proposeCal.isSuccess && <p role="status">Öneri incelemeye kaydedildi.</p>}
              {candidates.length<2 && <p role="status">Bu kapsamda en az iki ek mutabakatlı sefer gerekiyor.</p>}
              {totalFleetPages > maxFleetPages && (
                <Button type="button" className="secondary" disabled={extraFleet.isFetching}
                  onClick={() => setMaxFleetPages(p => p + 10)}>
                  {locale === 'en'
                    ? `Load more reconciled trips (${allFleetRows.length} / ${totalFleetCount})`
                    : locale === 'de'
                      ? `Weitere abgestimmte Fahrten laden (${allFleetRows.length} / ${totalFleetCount})`
                      : `Daha fazla mutabakatlı sefer yükle (${allFleetRows.length} / ${totalFleetCount})`}
                </Button>
              )}
              <Button type="submit" className="secondary" disabled={proposeCal.isPending || candidates.length<2}>Yeni Sürümlü Kalibrasyon Önerisi Üret</Button>
            </form>
          )}
          {reviewCal.error && <p role="alert">{reviewCal.error.message}</p>}
          {proposals.data && proposals.data.length > 0 && (
            <ul className="account-records">
              {proposals.data.map(p => (
                <li key={p.id}>
                  <strong>v{p.versionNumber} · {p.targetScope} = {p.proposedValue} {p.unit}</strong> · <StatusBadge tone={p.status === 'APPROVED' ? 'success' : p.status === 'REJECTED' ? 'danger' : 'warning'}>{{APPROVED:'Onaylandı',REJECTED:'Reddedildi',PROPOSED:'İncelemede',ROLLED_BACK:'Geri alındı'}[p.status]}</StatusBadge>
                  <p>{p.vehicleId?allFleetRows.find(r=>r.vehicleId===p.vehicleId)?.vehicle??(p.vehicleId===trip.vehicleId?trip.vehiclePlate:p.vehicleId):'Şirket'} {p.active?'· Geçerli öneri':''} {p.rollback?.reason}</p>
                  {p.active && <form onSubmit={e=>{e.preventDefault();reviewCal.mutate({id:p.id,decision:'ROLLBACK',reviewNote:String(new FormData(e.currentTarget).get('note')).trim()});}}>
                    <p className="finance-meta" style={{ margin: '4px 0' }}>{label('calibrationActiveNotice')}</p>
                    <FormField label="Geri alma gerekçesi"><input name="note" required pattern=".*\S.*\S.*\S.*" maxLength={400}/></FormField>
                    <Button type="submit" disabled={reviewCal.isPending}>Onayı geri al</Button></form>}
                  <div className="finance-meta">{p.rationale} (Kanıt: {p.evidenceCount} sefer)</div>
                  {p.status === 'PROPOSED' && (
                    <div className="private-actions" style={{ marginTop: 6 }}>
                      <Button type="button" className="secondary" disabled={reviewCal.isPending}
                        onClick={() => reviewCal.mutate({ id: p.id, decision: 'APPROVED', reviewNote: 'Yetkili insan onayı verildi' })}>
                        Onayla
                      </Button>
                      <Button type="button" className="secondary" disabled={reviewCal.isPending}
                        onClick={() => reviewCal.mutate({ id: p.id, decision: 'REJECTED', reviewNote: 'Yetersiz saha örneği' })}>
                        Reddet
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </details>
    )}
  </section>;
}
