import { useWorkspaceRequest } from './workspace-request';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type FormEvent } from 'react';
import { calculationAnalyzeInputSchema, calculationInput, calculationResult, catalogItem, catalogMission, catalogPage, costCategory, estimateView, financeCurrency,
  marketQuote, marketQuoteInput, profileView, scenariosView, type CalculationAnalysisResult, type CalculationAnalyzeInput, type CalculationInput, type CalculationResult, type CostInput,
  type Driver, type Freight, type MarketQuoteInput, type MarketTerms, type TripItem, type Vehicle } from '@freightos/contracts';
import type { z } from 'zod';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { useFinanceCopy } from './finance-copy';
import { useMarketCopy } from './marketplace-copy';
import { FinanceResult } from './finance-estimate-view';
import { amountField, percentField, DecimalField, FinanceError, FinanceSelect, OptionalRecord, PrimarySubmit, today } from './finance-ui';
import { useOperationsApi } from './operations-api';
import { formText, OperationResult, queryPath } from './operations-ui';

type Profile = z.infer<typeof profileView>;
type DriverOption = Pick<Driver, 'id' | 'firstName' | 'lastName'>;
const distances = ['loadedKm', 'emptyKm', 'driveHours', 'waitHours', 'vehicleDays'] as const;
const extras = ['fuelPrice','electricityPrice','chargingEfficiency','auxiliaryKwh', 'commission', 'targetMargin', 'idleLitres', 'auxiliaryLitres', 'loadedGrossKg', 'emptyGrossKg', 'consumptionMultiplier'] as const;
const scenarioFields = ['fuelPrice', 'multiplier', 'loadedKm', 'emptyKm', 'waitCost', 'toll', 'price', 'commission', 'targetMargin'] as const;
const manualSource = { label: 'MANUAL_INPUT', evidence: 'C' as const };
const coreLines = ['ADBLUE', 'TOLL', 'MAINT', 'TYRE', 'DRIVER', 'OFFICE', 'INSURANCE', 'TRACTOR_DEPRECIATION',
  'ALLOWANCE', 'CUSTOMS', 'BRIDGE_TUNNEL', 'FERRY_RAIL', 'REEFER_PTO'] as const;
const percent = (field: string) => field === 'commission' || field === 'targetMargin';

export type QuotePrefill = {
  vehicleId?: string;
  trailerId?: string | null;
  driverId?: string | null;
  currency?: 'EUR' | 'TRY' | 'USD' | 'GBP';
  loadedKm?: string;
  emptyKm?: string;
  driveHours?: string;
  tollAmount?: string;
  routeLabel?: string;
};

export function FinanceCalculator({ organizationId, queryKey, trip, freight, vehicles, drivers, profiles, compare, market, demo, initialInputs, routeControl }: {
  organizationId: string; queryKey: unknown[]; trip?: TripItem; freight?: Freight; vehicles: Vehicle[]; drivers: DriverOption[];
  profiles: Profile[]; compare: boolean;
  demo?: boolean;
  market?: { id: string; version: number; terms: Pick<MarketTerms, 'price' | 'currency' | 'pickup'>; estimated: (id?: string) => void };
  initialInputs?: QuotePrefill;
  routeControl?: (apply: (km: string, hours: string, form: HTMLFormElement | null) => void, vehicle: string, trailer: string) => React.ReactNode;
}) {
  const request = useWorkspaceRequest();
  const { operationApi } = useOperationsApi();
  const { t, label, money, locale } = useFinanceCopy();
  const { tr } = useMarketCopy();
  const client = useQueryClient();
  const formRef = useRef<HTMLFormElement>(null);
  const [vehicleId, setVehicleId] = useState(trip?.vehicleId ?? initialInputs?.vehicleId ?? '');
  const [driverId, setDriverId] = useState(trip?.driverId ?? initialInputs?.driverId ?? '');
  const [trailerId, setTrailerId] = useState(trip?.trailerId ?? initialInputs?.trailerId ?? '');
  const [lines, setLines] = useState<{ id: number; category: string }[]>(coreLines.map((category, id) => ({ id, category })));
  const [sequence, setSequence] = useState<number>(coreLines.length);
  const [notice, setNotice] = useState('');
  const [sample, setSample] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [preview, setPreview] = useState<{ input: CalculationInput; result: CalculationResult }>();
  const [analysis, setAnalysis] = useState<CalculationAnalysisResult>();
  const [selected, setSelected] = useState<z.infer<typeof estimateView>>();
  const endpoint = '/finance/estimates';
  const selectFilter = trip ? { tripId: trip.id, freightId: undefined } : { freightId: freight?.id, tripId: undefined };
  const history = useQuery({ queryKey: [...queryKey, 'estimates', selectFilter], enabled: !!(trip || freight),
    queryFn: ({ signal }) => request(queryPath(endpoint, selectFilter), estimateView.array(), { organizationId, signal }) });
  const compute = useMutation({ mutationFn: (body: CalculationInput) => request(endpoint + '/calculate', calculationResult,
    { organizationId, method: 'POST', body }), onSuccess: (result, input) => { setPreview({ result, input }); setAnalysis(undefined); setSelected(undefined); } });
  const analyze = useMutation({
    mutationFn: (body: CalculationAnalyzeInput) => operationApi.analyzeFinanceEstimate(organizationId, body),
    onSuccess: (res, body) => {
      const { sensitivityOptions: _s, riskWeights: _r, applyCalibration: _a, ...baseInput } = body;
      void _s; void _r; void _a;
      const parsedBase = calculationInput.safeParse(baseInput);
      if (parsedBase.success) setPreview({ result: res.result, input: parsedBase.data });
      setAnalysis(res);
      setSelected(undefined);
    },
  });
  const save = useMutation({ mutationFn: (body: CalculationInput) => request(endpoint, estimateView, { organizationId, method: 'POST', body }),
    onSuccess: row => { setNotice(row.title); setSelected(row); setAnalysis(undefined); void client.invalidateQueries({ queryKey }); } });
  const comparison = useMutation({ mutationFn: (scenarios: CalculationInput[]) => request('/finance/scenarios/compare', scenariosView,
    { organizationId, method: 'POST', body: { scenarios } }) });
  const quote = useMutation({ mutationFn: ({ listingId, body }: { listingId: string; body: MarketQuoteInput }) =>
    request('/marketplace/listings/' + listingId + '/estimates', marketQuote, { organizationId, method: 'POST', body }) });
  function invalidateQuote() {
    if (!market) return;
    if (!quote.isIdle) quote.reset();
    market.estimated();
  }
  const busy = compute.isPending || analyze.isPending || save.isPending || comparison.isPending || quote.isPending;
  const vehicle = vehicles.find(row => row.id === vehicleId);
  const catalog = useQuery({ queryKey: [...queryKey, 'catalog-curves'], enabled: !!(vehicleId || trip),
    queryFn: ({ signal }) => request('/catalog?kind=CURVE&limit=100', catalogPage, { signal, organizationId }) });
  const defaultCurrency = financeCurrency.safeParse(freight?.currency);
  const currency = initialInputs?.currency ?? market?.terms.currency ?? (defaultCurrency.success ? defaultCurrency.data : 'EUR');
  const output = market ? quote.data?.result : selected?.result ?? analysis?.result ?? preview?.result;

  function buildRawInput(formElement: HTMLFormElement) {
    const form = new FormData(formElement);
    const raw = (name: string) => formText(form, name);
    const decimal = (name: string) => amountField(form, name);
    const unit = raw('currency');
    const from = raw('exchangeFrom');
    const day = raw('date');
    const rate = decimal('exchangeRate');
    const applicability = (name: string) => raw(name) ? raw(name) === 'yes' : undefined;
    const costLines = lines.flatMap<Record<string, unknown>>(({ id }) => {
      const category = raw('lineCategory' + id);
      const state = raw('lineStatus' + id);
      const amount = decimal('lineAmount' + id);
      if (!category || (!amount && state === 'AUTO')) return [];
      if (state === 'NOT_APPLICABLE' || state === 'MISSING') return [{ category, status: state, reason: raw('lineReason' + id) }];
      return [{ category, status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: amount, currency: unit, source: manualSource }];
    });
    if (initialInputs?.routeLabel?.startsWith('TomTom ') && !costLines.some(line => line.category === 'TOLL')) {
      costLines.push({ category: 'TOLL', status: 'MISSING', reason: 'TOLL_DATA_UNAVAILABLE' });
    }
    return {
      form,
      raw,
      decimal,
      input: {
        routeLabel: initialInputs?.loadedKm === decimal('loadedKm') && initialInputs?.emptyKm === decimal('emptyKm')
          ? initialInputs?.routeLabel : undefined,
        id: crypto.randomUUID(), title: raw('title'), date: day, currency: unit, exampleP02: demo && sample,
        vehicleId: vehicleId || undefined, driverId: driverId || undefined, trailerId: trailerId || undefined,
        ...Object.fromEntries(['companyProfileId', 'vehicleProfileId', 'trailerProfileId', 'driverProfileId', 'curveProfileId'].map(key => [key, raw(key) || undefined])),
        ...Object.fromEntries(['catalogCurveId', 'mission', 'emptyCurveProfileId', 'emptyConfiguration'].map(key => [key, raw(key) || undefined])),
        ...Object.fromEntries([...distances, ...extras].map(key => [key, percent(key) ? percentField(form, key) : decimal(key)])), revenue: decimal('price'),
        costContext: { scope: raw('scope'), motorOwnership: raw('motorOwnership') || undefined,
          trailerOwnership: raw('trailerOwnership') || undefined, ferry: applicability('ferry'), refrigerated: applicability('refrigerated') },
        tollIncludesCrossings: form.has('tollIncludesCrossings'), lines: costLines,
        exchange: rate ? [{ from, to: unit, rate, date: day, kind: 'MANUAL',
          source: { ...manualSource, label: raw('exchangeReason') } }] : [],
      },
    };
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { form, decimal, input } = buildRawInput(event.currentTarget);
    if (market) {
      const validated = marketQuoteInput.safeParse({ ...input, listingVersion: market.version });
      setInvalid(!validated.success);
      market.estimated();
      if (validated.success) quote.mutate({ listingId: market.id, body: validated.data }, {
        onSuccess: row => market.estimated(row.id),
      });
      return;
    }
    const formInput = calculationInput.safeParse({ ...input, freightId: freight?.id, tripId: trip?.id });
    setInvalid(!formInput.success);
    setNotice('');
    if (!formInput.success) return;
    if (!compare) { compute.mutate(formInput.data); return; }
    const baseline = formInput.data;
    const variants = (['optimistic', 'adverse'] as const).map(title => {
      const values = Object.fromEntries(scenarioFields.map(key => [key, percent(key) ? percentField(form, title + key) : decimal(title + key)]));
      const variantLines = [...baseline.lines];
      for (const [key, category] of [['toll', 'TOLL'], ['waitCost', 'WAIT']] as const) {
        const amount = values[key];
        if (amount === undefined) continue;
        const cost: CostInput = { category, status: 'ESTIMATED', source: manualSource, quantity: '1',
          unitPrice: amount, unit: 'trip', currency: baseline.currency };
        const index = variantLines.findIndex(line => line.category === category);
        if (index === -1) variantLines.push(cost);
        else variantLines[index] = cost;
      }
      return calculationInput.safeParse({ ...baseline, id: crypto.randomUUID(), title: label(title), lines: variantLines,
        fuelPrice: values.fuelPrice ?? baseline.fuelPrice, consumptionMultiplier: values.multiplier ?? baseline.consumptionMultiplier,
        loadedKm: values.loadedKm ?? baseline.loadedKm, emptyKm: values.emptyKm ?? baseline.emptyKm, revenue: values.price ?? baseline.revenue,
        commission: values.commission ?? baseline.commission, targetMargin: values.targetMargin ?? baseline.targetMargin });
    });
    const validated = variants.flatMap(result => result.success ? [result.data] : []);
    if (validated.length !== 2) { setInvalid(true); return; }
    comparison.mutate([{ ...baseline, title: label('base') }, ...validated]);
  }

  function runAnalyze() {
    const formElement = formRef.current;
    if (!formElement || !formElement.reportValidity()) return;
    const { input } = buildRawInput(formElement);
    const parsed = calculationAnalyzeInputSchema.safeParse({
      ...input,
      freightId: freight?.id,
      tripId: trip?.id,
      applyCalibration: true,
    });
    setInvalid(!parsed.success);
    setNotice('');
    if (parsed.success) analyze.mutate(parsed.data);
  }

  if (!trip && !freight && !market) return <p className="private-empty">{label('none')}</p>;
  const pick = (name: string, caption: string, kind: Profile['kind'], resourceId?: string) => <FinanceSelect name={name} label={caption}>
    <option value="">{label('automatic')}</option>{profiles.filter(row => row.kind === kind &&
      (kind === 'COMPANY' || (kind === 'CONSUMPTION' && (!row.vehicleId || row.vehicleId === resourceId))
        || (kind === 'VEHICLE' && row.vehicleId === resourceId) || (kind === 'DRIVER' && row.driverId === resourceId)))
      .map(row => <option key={row.id} value={row.id}>{row.name} · v{row.version} · {row.effectiveOn}</option>)}
  </FinanceSelect>;

  return <div className="finance-content" lang={locale}>
    {output && !compare && <FinanceResult result={output} analysis={selected ? undefined : analysis} />}
    <form ref={formRef} className="private-panel private-form finance-form" onSubmit={submit} onChange={invalidateQuote}>
      <h2>{label(compare ? 'scenarios' : 'quote')}</h2>
      {demo && <div className="private-actions">
        <Button className="secondary" aria-pressed={sample} onClick={event => {
          const form = event.currentTarget.form;
          const examples = { loadedKm: '1800', emptyKm: '400', driveHours: '28', waitHours: '4', vehicleDays: '4' };
          for (const [name, value] of Object.entries(examples)) {
            const input = form?.elements.namedItem(name);
            if (input instanceof HTMLInputElement && !input.value) input.value = value;
          }
          invalidateQuote();
          setSample(true);
        }}>{tr('P02 örnek girişlerini kullan', 'Use P02 sample inputs', 'P02-Beispiele verwenden')}</Button>
        {sample && <span role="status">{tr('Senaryoya ait sentetik mesafe, süre, tüketim ve giderler.',
          'Synthetic scenario distance, times, consumption and costs.', 'Synthetische Distanz, Zeiten, Verbrauch und Kosten des Szenarios.')}</span>}
      </div>}
      <div className="finance-fields">
        <FormField label={label('title')}><input name="title" required maxLength={120} defaultValue={label('base')} /></FormField>
        <FormField label={label('date')}><input name="date" type="date" required defaultValue={trip?.plannedPickup.slice(0,10) ?? freight?.pickupDate ?? market?.terms.pickup.start.slice(0,10) ?? today()} /></FormField>
        <FinanceSelect name="currency" label={label('currency')} defaultValue={currency}>
          {financeCurrency.options.map(value => <option key={value}>{value}</option>)}</FinanceSelect>
        {trip ? <p className="finance-meta">{trip.vehiclePlate} · {trip.driverName}</p> : <>
          <FormField label={label('vehicle')}><select value={vehicleId} onChange={event => { setVehicleId(event.target.value); setTrailerId(''); }} required>
            <OptionalRecord />{vehicles.filter(row => row.type !== 'TRAILER').map(row => <option key={row.id} value={row.id}>{row.plate} · {row.make} {row.model}</option>)}
          </select></FormField>
          {vehicle?.type === 'TRACTOR' && <FormField label={label('trailer')}><select value={trailerId} onChange={event => setTrailerId(event.target.value)}>
            <OptionalRecord />{vehicles.filter(row => row.type === 'TRAILER').map(row => <option key={row.id} value={row.id}>{row.plate}</option>)}
          </select></FormField>}
          <FormField label={label('driver')}><select value={driverId} onChange={event => setDriverId(event.target.value)}>
            <OptionalRecord />{drivers.map(row => <option key={row.id} value={row.id}>{row.firstName} {row.lastName}</option>)}
          </select></FormField>
        </>}
        {pick('companyProfileId', label('companyProfile'), 'COMPANY')}
        {pick('vehicleProfileId', label('vehicleProfile'), 'VEHICLE', vehicleId)}
        {trailerId && pick('trailerProfileId', label('trailer') + ' · ' + label('vehicleProfile'), 'VEHICLE', trailerId)}
        {driverId && pick('driverProfileId', label('driverProfile'), 'DRIVER', driverId)}
        {pick('curveProfileId', label('curveProfile'), 'CONSUMPTION', vehicleId)}
        <FinanceSelect name="mission" label={label('mission')}><OptionalRecord />
          {catalogMission.options.map(value => <option key={value} value={value}>{label(value)}</option>)}</FinanceSelect>
        <FinanceSelect name="catalogCurveId" label={label('catalogCurve')}><OptionalRecord />
          {catalog.data?.items.map(item => <option key={item.id} value={item.id}>
            {item.data.name} · {item.source.publisher} · {item.source.version} · {label(item.data.evidence)}</option>)}</FinanceSelect>
        {catalog.error && <FinanceError error={catalog.error} />}
        {routeControl?.((km, hours, form) => {
          for (const [name, value] of Object.entries({ loadedKm: km, driveHours: hours })) {
            const field = form?.elements.namedItem(name);
            if (field instanceof HTMLInputElement) field.value = value;
          }
          invalidateQuote();
        }, vehicleId, trailerId)}
        {distances.map(field => <DecimalField key={field} name={field} caption={label(field)} required
          defaultValue={
            field === 'loadedKm'
              ? (initialInputs?.loadedKm ?? freight?.distanceKm?.toString())
              : field === 'emptyKm'
                ? initialInputs?.emptyKm
                : field === 'driveHours'
                  ? initialInputs?.driveHours
                  : undefined
          } />)}
        <DecimalField name="price" caption={label('price')} />
        {freight && <p className="finance-meta">{label('inheritedRevenue')} <strong>{money(freight.rateAmount, freight.currency)}</strong></p>}
        {market?.terms.price && <p className="finance-meta">{label('inheritedRevenue')} <strong>{money(market.terms.price, market.terms.currency)}</strong></p>}
        <FinanceSelect name="scope" label={label('costScope')}><option value="FULL">{label('fullCost')}</option>
          <option value="VARIABLE">{label('variableCost')}</option></FinanceSelect>
      </div>
      <details><summary>{label('allSources')}</summary>
        <div className="finance-fields">
          {extras.map(field => <DecimalField key={field} name={field}
            caption={label(field === 'consumptionMultiplier' ? 'multiplier' : field) + (percent(field) ? ' (%)' : '')} />)}
          {(trailerId ? ['motorOwnership', 'trailerOwnership'] : ['motorOwnership']).map(name =>
            <FinanceSelect key={name} name={name} label={label(name)}><OptionalRecord />
              <option value="OWNED">{label('owned')}</option><option value="LEASED">{label('leased')}</option></FinanceSelect>)}
          {(['ferry', 'refrigerated'] as const).map(name =>
            <FinanceSelect key={name} name={name} label={label(name)}><OptionalRecord />
              <option value="no">{label('notApplicable')}</option><option value="yes">{label('requiredCost')}</option></FinanceSelect>)}
          {trailerId && <>
            <FinanceSelect name="emptyConfiguration" label={label('emptyConfiguration')}>
              <option value="MATCH_LOADED">{label('matchLoaded')}</option><option value="TRACTOR_SOLO">{label('TRACTOR_SOLO')}</option>
            </FinanceSelect>
            {pick('emptyCurveProfileId', label('emptyCurve'), 'CONSUMPTION', vehicleId)}
          </>}
          <FormField label={label('TOLL') + ' · ' + label('BRIDGE_TUNNEL') + ' / ' + label('FERRY_RAIL')}><input type="checkbox" name="tollIncludesCrossings" /></FormField>
          <FinanceSelect name="exchangeFrom" label={label('exchangeFrom')}><OptionalRecord />
            {financeCurrency.options.map(value => <option key={value}>{value}</option>)}</FinanceSelect>
          <DecimalField name="exchangeRate" caption={label('exchangeRate')} />
          <FormField label={label('exchange') + ' · ' + label('reason')}><input name="exchangeReason" maxLength={120} /></FormField>
        </div>
      </details>
      <details><summary>{label('lines')}</summary>
        {lines.map(({ id, category }) => <div className="finance-line-editor" key={id}>
          <FinanceSelect name={'lineCategory' + id} label={label('category')} defaultValue={category}>
            <OptionalRecord />{costCategory.options.filter(code => code !== 'FUEL' && code !== 'BROKER').map(code => <option key={code} value={code}>{label(code)}</option>)}
          </FinanceSelect>
          <FinanceSelect name={'lineStatus' + id} label={t.status}>
            <option value="AUTO">{label('automatic')}</option><option value="MISSING">{label('missing')}</option>
            <option value="NOT_APPLICABLE">{label('notApplicable')}</option>
          </FinanceSelect>
          <DecimalField name={'lineAmount' + id} caption={label('amount')}
            defaultValue={category === 'TOLL' ? initialInputs?.tollAmount : undefined} />
          <FormField label={label('reason')}><input name={'lineReason' + id} maxLength={200} /></FormField>
          <Button className="secondary" onClick={() => { invalidateQuote(); setLines(items => items.filter(item => item.id !== id)); }}>{label('remove')}</Button>
        </div>)}
        <Button className="secondary" disabled={lines.length >= 30} onClick={() => {
          setLines(items => [...items, { id: sequence, category: '' }]); setSequence(sequence + 1);
        }}>{label('addLine')}</Button>
      </details>
      {compare && <div className="finance-scenarios">{(['optimistic','adverse'] as const).map(title =>
        <fieldset key={title} className="finance-fields"><legend>{label(title)}</legend>{scenarioFields.map(field =>
          <DecimalField key={field} name={title + field} caption={label(field) + (percent(field) ? ' (%)' : '')} />)}</fieldset>)}</div>}
      {invalid && <p role="alert">{label('invalid')}</p>}
      <FinanceError error={compute.error ?? analyze.error ?? save.error ?? comparison.error ?? quote.error} />
      {notice && <p role="status">{notice} · {t.save}</p>}
      <div className="private-actions">
        <PrimarySubmit busy={busy} text={label(compare ? 'compare' : 'calculate')} />
        {!compare && !market && !demo && (
          <Button type="button" className="secondary" disabled={busy} onClick={runAnalyze}>
            {label('analyzeSensitivity')}
          </Button>
        )}
        {!compare && preview && <Button disabled={busy} className="secondary" onClick={() => save.mutate(preview.input)}>{label('saveEstimate')}</Button>}
      </div>
    </form>
    {comparison.data && <div className="finance-scenario-results">{comparison.data.map(({ result, title }, index) => <section key={title} className="private-panel">
      <h2>{title}</h2><FinanceResult result={result} detail={false} />
      {comparison.variables?.[index] && <Button className="secondary" disabled={busy} onClick={() => {
        const input = comparison.variables?.[index];
        if (input) save.mutate(input);
      }}>{label('saveEstimate')}</Button>}
    </section>)}</div>}
    {!market && !compare && <section className="private-panel">
      <h2>{label('history')}</h2>
      <OperationResult pending={history.isPending} error={history.error} empty={history.data?.length === 0} retry={() => void history.refetch()} />
      {history.data && <ul className="finance-history">{history.data.map(row => <li key={row.id}>
        <Button className="secondary" onClick={() => { setSelected(row); setAnalysis(undefined); }}>{row.title}</Button>
        <span>{money(row.result.profit, row.result.currency)} · CPIE {row.result.engineVersion}</span>
      </li>)}</ul>}
    </section>}
    {selected && <EstimateSources snapshot={selected.snapshot} />}
  </div>;
}

function EstimateSources({ snapshot }: { snapshot: unknown }) {
  const { label, locale } = useFinanceCopy();
  if (!snapshot || typeof snapshot !== 'object') return null;
  const record = snapshot as { profiles?: unknown; catalog?: Record<string, unknown> };
  const profiles = profileView.array().safeParse(record.profiles).data ?? [];
  const catalog = ['motor', 'trailer', 'consumption'].flatMap(key => {
    const item = catalogItem.safeParse(record.catalog?.[key]);
    return item.success ? [item.data] : [];
  });
  if (!profiles.length && !catalog.length) return null;
  return <details className="private-panel"><summary>{label('allSources')}</summary>
    <dl className="finance-compact">
      {profiles.map(profile => <div key={profile.id}><dt>{profile.name} · v{profile.version}</dt>
        <dd>{new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(profile.effectiveOn))}</dd></div>)}
      {catalog.map(item => <div key={item.id}><dt>{item.data.name} · {item.source.version}</dt>
        <dd>{item.source.url ? <a href={item.source.url} rel="noreferrer" target="_blank">{item.source.publisher}</a> : item.source.publisher}
          {' · '}{item.data.evidence}</dd></div>)}
    </dl>
  </details>;
}
