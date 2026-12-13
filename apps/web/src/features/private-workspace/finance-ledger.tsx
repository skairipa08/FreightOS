import { useWorkspaceRequest } from './workspace-request';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { actualSummary, calibrationTargetScopeSchema, costCategory, cpieCalibrationProposalViewSchema, createCalibrationProposalInputSchema, entryInput, entryView, estimateView, finalizeInput, financeCurrency, financeOverview, reviewCalibrationProposalInputSchema, tripActualComparisonSchema, varianceView,
  type EntryInput, type TripItem } from '@freightos/contracts';
import type { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { StatusBadge } from '@/components/ui/feedback';
import { useFinanceCopy } from './finance-copy';
import { amountField, DecimalField, FinanceError, FinanceSelect, OptionalRecord, PrimarySubmit, today } from './finance-ui';
import { formText, OperationResult, OperationTable } from './operations-ui';

type Entry = z.infer<typeof entryView>;
type FinanceProps = { organizationId: string; queryKey: unknown[] };
type Kind = 'costs' | 'revenue';
const source = { label: 'MANUAL_INPUT', evidence: 'C' } as const;

export function FinanceOverviewPanel({ organizationId, queryKey }: FinanceProps) {
  const request = useWorkspaceRequest();
  const { label, money, rate } = useFinanceCopy();
  const metrics = useQuery({ queryKey: [...queryKey, 'overview'],
    queryFn: ({ signal }) => request('/finance/overview', financeOverview, { organizationId, signal }) });
  return <>
    <OperationResult pending={metrics.isPending} error={metrics.error} retry={() => void metrics.refetch()} />
    {metrics.data && <>
      <div className="finance-metrics finance-summary-metrics">
        <div><span>{label('completed')}</span><strong>{metrics.data.completeTrips}</strong></div>
        <div><span>{label('incomplete')}</span><strong data-sign={metrics.data.incompleteTrips ? 'unknown' : undefined}>{metrics.data.incompleteTrips}</strong></div>
      </div>
      {!metrics.data.totals.length && <p className="private-empty">{label('RECONCILIATION_REQUIRED')}</p>}
      {metrics.data.totals.map(row => <section className="private-panel finance-content" key={row.currency}>
        <h2>{row.currency} · {label('actual')}</h2>
        <div className="finance-metrics">
          <div><span>{label('revenue')}</span><strong>{money(row.revenue, row.currency)}</strong></div>
          <div><span>{label('totalCost')}</span><strong>{money(row.cost, row.currency)}</strong></div>
          <div><span>{label('profit')}</span><strong data-sign={row.profit.startsWith('-') ? 'loss' : 'gain'}>{money(row.profit, row.currency)}</strong></div>
          <div><span>{label('margin')}</span><strong>{rate(row.margin)}</strong></div>
        </div>
        <p>{label('profitable')} <b>{row.profitable}</b> · {label('loss')} <b>{row.loss}</b> · {label('costPerKm')} <b>{money(row.costPerKm, row.currency)}</b>
          {' · '}{label('distanceCoverage')} {row.withDistance}</p>
      </section>)}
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
      id: entryId, category: form.get('category'), currency: form.get('currency'), quantity: amountField(form, 'quantity'),
      taxBasis:formText(form,'taxBasis')||undefined,
      unitPrice: amountField(form, 'unitPrice'), tax: amountField(form, 'tax'), transactionOn: form.get('date'), unit: formText(form, 'unit'),
      description: formText(form, 'description'), externalRef: formText(form, 'invoice') || undefined,
      agreed: amountField(form, 'agreed'), collection: form.get('collection') ?? undefined,
      classification: form.get('classification') ?? 'ECONOMIC', vehicleId: formText(form, 'vehicleId') || undefined,
      source: { ...source, label: formText(form, 'source') || source.label },
    });
    setInvalid(!data.success);
    if (data.success) write.mutate({ body: data.data });
  }

  const title = open && open !== 'new' ? label('reverse') : label(revenue ? 'addRevenue' : 'addExpense');
  return <section className="private-panel">
    <div className="private-section-head">
      <h2>{label(revenue ? 'revenue' : 'expenses')}</h2>
      <Button disabled={trip.status !== 'COMPLETED'} onClick={() => {
        setEntryId(crypto.randomUUID()); setInvalid(false); write.reset(); setOpen('new');
      }}>{label(revenue ? 'addRevenue' : 'addExpense')}</Button>
    </div>
    <OperationResult pending={entries.isPending} error={entries.error} retry={() => void entries.refetch()} />
    {entries.data && <EntryList entries={entries.data} reverse={entry => { write.reset(); setInvalid(false); setOpen(entry); }} />}
    <Dialog open={!!open} title={title} drawer visibleTitle className="private-workspace private-dialog"
      closeLabel={t.close} onOpenChange={show => { if (!show && !write.isPending) setOpen(undefined); }}>
      {open && <form className="private-panel private-form finance-form" onSubmit={submit}>
        {open !== 'new' ? <FormField label={label('reason')}><textarea required minLength={3} maxLength={240} name="reason" /></FormField>
          : <div className="finance-fields">
            <FinanceSelect name="category" label={label('category')}>
              {(revenue ? ['FREIGHT','EXTRA_REVENUE'] : costCategory.options.filter(code => code !== 'RISK')).map(code => <option key={code} value={code}>{label(code)}</option>)}
            </FinanceSelect>
            <FinanceSelect name="currency" label={label('currency')}>{financeCurrency.options.map(value => <option key={value}>{value}</option>)}</FinanceSelect>
            <FormField label={label('description')}><input name="description" required maxLength={120} /></FormField>
            <FormField label={label('date')}><input type="date" name="date" required defaultValue={today()} /></FormField>
            <DecimalField name="quantity" caption={label('quantity')} required defaultValue="1" />
            <FormField label={label('unit')}><input name="unit" defaultValue="trip" required maxLength={32} /></FormField>
            <DecimalField name="unitPrice" caption={label('unitPrice')} required />
            <FinanceSelect name="taxBasis" label={label('taxBasis')}><option value="">—</option>
              <option value="NET">{label('NET')}</option><option value="GROSS">{label('GROSS')}</option>
            </FinanceSelect>
            <DecimalField name="tax"  caption={label('tax')} />
            <FormField label={label(revenue ? 'revenueRef' : 'invoice')}><input name="invoice" required={revenue} maxLength={120} /></FormField>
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
    { id: 'category', label: label('category'), render: row => <>{label(row.category)}<small>{row.details.description}</small></> },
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
  const { label, money, rate } = useFinanceCopy();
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
  const proposals = useQuery({
    queryKey: [...queryKey, 'calibration-proposals'],
    queryFn: ({ signal }) => request('/pilot/calibration/proposals', cpieCalibrationProposalViewSchema.array(), { organizationId, signal }),
  });
  const proposeCal = useMutation({
    mutationFn: (body: z.infer<typeof createCalibrationProposalInputSchema>) =>
      request('/pilot/calibration/proposals', cpieCalibrationProposalViewSchema, { organizationId, method: 'POST', body }),
    onSuccess: () => void client.invalidateQueries({ queryKey: [...queryKey, 'calibration-proposals'] }),
  });
  const reviewCal = useMutation({
    mutationFn: ({ id, decision, reviewNote }: { id: string; decision: 'APPROVED' | 'REJECTED'; reviewNote: string }) =>
      request('/pilot/calibration/proposals/' + id + '/review', cpieCalibrationProposalViewSchema, {
        organizationId,
        method: 'PATCH',
        body: reviewCalibrationProposalInputSchema.parse({ decision, reviewNote }),
      }),
    onSuccess: () => void client.invalidateQueries({ queryKey: [...queryKey, 'calibration-proposals'] }),
  });
  const data = variance.data;
  if (!data) return <OperationResult pending={variance.isPending} error={variance.error} retry={() => void variance.refetch()} />;
  const currency = data.actual.currency;
  const selected = estimates.data?.find(item => item.id === estimateId) ?? data.estimate;
  return <section className="private-panel finance-content">
    <h2>{label('variance')}</h2>
    <div className="finance-metrics">
      <div><span>{label('estimate')} · {label('profit')}</span><strong>{money(data.estimate?.result.profit ?? null, currency)}</strong></div>
      <div><span>{label('actual')} · {label('profit')}</span><strong data-sign={data.actual.profit?.startsWith('-') ? 'loss' : undefined}>{money(data.actual.profit, currency)}</strong></div>
      <div><span>{label('difference')}</span><strong>{money(data.delta, currency)}</strong></div>
      <div><span>{label('percent')}</span><strong>{rate(data.deltaRatio)}</strong></div>
    </div>
    <p>{label('knownCosts')} <b>{money(data.actual.knownCosts, currency)}</b> · {label('revenue')} <b>{money(data.actual.knownRevenue, currency)}</b></p>
    {data.delta !== null && <dl className="finance-compact">
      <div><dt>{label('revenueEffect')}</dt><dd>{money(data.revenueEffect, currency)}</dd></div>
      <div><dt>{label('costEffect')}</dt><dd>{money(data.costEffect, currency)}</dd></div>
    </dl>}
    {data.actual.missing.length > 0 && <ul className="finance-notice">{data.actual.missing.map(item => <li key={item}>{label(item)}</li>)}</ul>}
    {data.categories.length > 0 && <OperationTable title={label('variance')} items={data.categories.map(row => ({ ...row, id: row.category }))} fields={[
      { id: 'category', label: label('category'), render: row => label(row.category) },
      { id: 'estimate', label: label('estimate'), render: row => money(row.estimated, currency) },
      { id: 'actual', label: label('actual'), render: row => money(row.actual, currency) },
      { id: 'delta', label: label('difference'), render: row => money(row.difference, currency) },
      { id: 'ratio', label: label('percent'), render: row => rate(row.ratio) },
    ]} />}
    {trip.status === 'COMPLETED' && !!estimates.data?.length && <form className="private-form" onSubmit={(event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const fx = amountField(form, 'exchangeRate');
      const original = formText(form, 'exchangeFrom');
      const fxDate = formText(form, 'exchangeDay');
      const reason = formText(form, 'reason');
      const parsed = finalizeInput.safeParse({ currency: selected?.result.currency, estimateId: selected?.id, reason,
        exchange: fx ? [{ from: original, to: selected?.result.currency, rate: fx, date: fxDate, kind: 'MANUAL', source: { ...source, label: reason } }] : [] });
      setInvalid(!parsed.success);
      if (parsed.success) reconcile.mutate(parsed.data);
    }}>
      <div className="finance-fields">
        <FormField label={label('estimate')}><select required value={selected?.id ?? ''} onChange={e => setEstimateId(e.target.value)}>
          <OptionalRecord />{estimates.data.map(row => <option key={row.id} value={row.id}>{row.title}</option>)}</select></FormField>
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
            Hata kategorileri: {actuals.data.errorCategories.join(', ') || 'Yok'} · Eski snapshot değiştirilmez (snapshotMutated=false).
          </p>
          {actuals.data.hasRealData && (
            <form className="private-form" onSubmit={(e: FormEvent<HTMLFormElement>) => {
              e.preventDefault();
              const fd = new FormData(e.currentTarget);
              proposeCal.mutate(createCalibrationProposalInputSchema.parse({
                targetScope: calibrationTargetScopeSchema.parse(fd.get('targetScope')),
                tripIds: [trip.id],
                rationale: String(fd.get('rationale') ?? '').trim(),
              }));
            }}>
              <div className="finance-fields">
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
              <FinanceError error={proposeCal.error} />
              <Button type="submit" className="secondary" disabled={proposeCal.isPending}>Yeni Sürümlü Kalibrasyon Önerisi Üret</Button>
            </form>
          )}
          {proposals.data && proposals.data.length > 0 && (
            <ul className="account-records">
              {proposals.data.map(p => (
                <li key={p.id}>
                  <strong>v{p.versionNumber} · {p.targetScope} = {p.proposedValue} {p.unit}</strong> · <StatusBadge tone={p.status === 'APPROVED' ? 'success' : p.status === 'REJECTED' ? 'danger' : 'warning'}>{p.status}</StatusBadge>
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
