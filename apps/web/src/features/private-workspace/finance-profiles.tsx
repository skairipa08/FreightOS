import { useWorkspaceRequest } from './workspace-request';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { allocationBasis, costCategory, energySchema, evidenceClass, financeCurrency, profileInput, profileKind, profileView,
  type Driver, type FinanceProfileInput, type Vehicle } from '@freightos/contracts';
import type { z } from 'zod';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { useFinanceCopy } from './finance-copy';
import { amountField, percentField, DecimalField, FinanceError, FinanceSelect, OptionalRecord, PrimarySubmit, today } from './finance-ui';
import { formText, OperationTable } from './operations-ui';

type Profile = z.infer<typeof profileView>;
type Kind = Profile['kind'];
const captions = { COMPANY: 'companyProfile', VEHICLE: 'vehicleProfile', DRIVER: 'driverProfile', CONSUMPTION: 'curveProfile' } as const;
const rates = [['fuelPrice','fuelPrice'], ['adBluePrice','adBluePrice'], ['adBlueRatio','adBlueRatio'], ['maintenancePerKm','maintenance'],
  ['tyresPerKm','tyres'], ['driverPerHour','driverHour'], ['allowancePerDay','allowance'], ['commission','commission'],
  ['targetMargin','targetMargin'], ['annualKm','annualKm'], ['annualDays','annualDays']] as const;
const vehicleRates = [['maintenancePerKm','maintenance'], ['tyresPerKm','tyres'], ['adBlueRatio','adBlueRatio'], ['purchase','purchase'],
  ['residual','residual'], ['lifeYears','lifeYears'], ['leasePerMonth','lease'], ['insurancePerYear','insurance']] as const;
const driverRates = [['perHour','driverHour'], ['perDay','driverDay'], ['allowancePerDay','allowance']] as const;
const percentKeys = ['commission', 'targetMargin', 'adBlueRatio'];

function AllocationFields({ prefix, asset = false }: { prefix: string; asset?: boolean }) {
  const { label } = useFinanceCopy();
  return <>
    <FinanceSelect name={prefix + 'Basis'} label={label('fixedAllocation')}><OptionalRecord />
      {allocationBasis.options.filter(value => !asset || value !== 'COMPANY_KM').map(value =>
        <option value={value} key={value}>{label(value)}</option>)}</FinanceSelect>
    <DecimalField name={prefix + 'Units'} caption={label('allocationUnits')} />
    <DecimalField name={prefix + 'Km'} caption={label('assetAnnualKm')} />
    <FormField label={label('reason')}><input name={prefix + 'Reason'} maxLength={200} /></FormField>
  </>;
}

function ProfileTerms({ row }: { row: Profile }) {
  const { label, locale, money, rate } = useFinanceCopy();
  const profile = profileInput.safeParse({
    kind: row.kind, name: row.name, effectiveOn: row.effectiveOn, configuration: row.configuration,
    ...(row.vehicleId && { vehicleId: row.vehicleId }), ...(row.driverId && { driverId: row.driverId }),
  });
  if (!profile.success) return <p>{label('none')}</p>;
  const { data } = profile;
  const source = data.configuration.source;
  const formatDate = (day: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(day));
  const number = (value: string) => Number(value).toLocaleString(locale, { maximumFractionDigits: 6 });
  return <dl className="finance-compact">
    <div><dt>{label('source')}</dt><dd>{source.label}</dd></div>
    <div><dt>{label('evidence')}</dt><dd>{label(source.evidence)}</dd></div>
    <div><dt>{label('validity')}</dt><dd>{formatDate(row.effectiveOn)}{source.expiresOn && ' – ' + formatDate(source.expiresOn)}</dd></div>
    {data.kind === 'CONSUMPTION' ? <>
      <div><dt>{label('configuration')}</dt><dd>{label(data.configuration.configuration)}</dd></div>
      <div><dt>{label('energy')}</dt><dd>{label(data.configuration.energy)}</dd></div>
      {data.configuration.points.map(point => <div key={point.kg}><dt>{number(point.kg)} kg</dt>
        <dd>{number(point.consumption)} {label(data.configuration.unit)}</dd></div>)}
    </> : <>
      <div><dt>{label('currency')}</dt><dd>{data.configuration.currency}</dd></div>
      {(data.kind === 'COMPANY' ? rates : data.kind === 'VEHICLE' ? vehicleRates : driverRates).map(([key, caption]) => {
        const value = (data.configuration as Record<string, unknown>)[key];
        return typeof value === 'string' && <div key={key}><dt>{label(caption)}</dt>
          <dd>{percentKeys.includes(key) ? rate(value) : number(value)}</dd></div>;
      })}
      {data.kind === 'COMPANY' && data.configuration.fixed.map(fixed => <div key={fixed.category}>
        <dt>{label(fixed.category)} · {label(fixed.allocation?.basis ?? data.configuration.fixedAllocation)}</dt>
        <dd>{money(fixed.amount, data.configuration.currency)} / {label(fixed.period)}</dd></div>)}
    </>}
  </dl>;
}

export function FinanceProfilesPanel({ organizationId, queryKey, profiles, vehicles, drivers }: {
  organizationId: string; queryKey: unknown[]; profiles: Profile[]; vehicles: Vehicle[];
  drivers: Pick<Driver, 'id' | 'firstName' | 'lastName'>[];
}) {
  const request = useWorkspaceRequest();
  const { label, t, locale } = useFinanceCopy();
  const client = useQueryClient();
  const [kind, setKind] = useState<Kind>('COMPANY');
  const [selection, setSelection] = useState<Profile>();
  const [fixedRows, setFixedRows] = useState(1);
  const [invalid, setInvalid] = useState(false);
  const save = useMutation({ mutationFn: (body: FinanceProfileInput) => request('/finance/cost-profiles', profileView,
    { organizationId, method: 'POST', body }), onSuccess: row => { setSelection(row); void client.invalidateQueries({ queryKey }); } });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const read = (field: string) => formText(form, field);
    const fields = (list: readonly (readonly [string, string])[]) => Object.fromEntries(list.map(([key]) =>
      [key, percentKeys.includes(key) ? percentField(form, key) : amountField(form, key)]));
    const allocation = (prefix: string) => read(prefix + 'Basis') ? {
      basis: read(prefix + 'Basis'), annualUnits: amountField(form, prefix + 'Units'), annualAssetKm: amountField(form, prefix + 'Km'),
      reason: read(prefix + 'Reason') || undefined,
    } : undefined;
    const source = { label: read('source'), evidence: read('evidence'), validOn: read('effectiveOn'), expiresOn: read('expiresOn') || undefined };
    const fixed = Array.from({ length: fixedRows }, (_, index) => ({
      category: read('fixedCategory' + index), period: read('fixedPeriod' + index), amount: amountField(form, 'fixedAmount' + index),
      allocation: allocation('fixed' + index),
    })).filter(item => item.amount !== undefined);
    const currency = read('currency');
    const points = read('points').split(/\r?\n/).filter(Boolean).map(value => {
      const [kg, consumption] = value.split(':').map(part => part.trim().replace(',', '.'));
      return { kg, consumption };
    });
    const data = profileInput.safeParse({
      kind, name: read('name'), effectiveOn: read('effectiveOn'),
      ...((kind === 'VEHICLE' || (kind === 'CONSUMPTION' && read('vehicleId'))) && { vehicleId: read('vehicleId') }),
      ...(kind === 'DRIVER' && { driverId: read('driverId') }),
      configuration: kind === 'COMPANY' ? { ...fields(rates), currency, source, fixed, fixedAllocation: read('fixedAllocation'), taxBasis: read('taxBasis') }
        : kind === 'VEHICLE' ? { ...fields(vehicleRates), currency, source, energy: read('energy'), allocation: allocation('asset') }
        : kind === 'DRIVER' ? { ...fields(driverRates), currency, source }
        : { points, source, basis: read('basis'), energy: read('energy'), unit: read('fuelUnit'), configuration: read('configuration'),
          includesIdle: form.has('includesIdle'), includesAdBlue: form.has('includesAdBlue'), includesAuxiliary: form.has('includesAuxiliary') },
    });
    setInvalid(!data.success);
    if (data.success) save.mutate(data.data);
  }

  return <div className="finance-content" lang={locale}>
    <section className="private-panel">
      <h2>{label('profiles')}</h2>
      {profiles.length ? <OperationTable title={label('profiles')} items={profiles} fields={[
        { id: 'name', label: label('title'), render: row => <strong>{row.name} · v{row.version}</strong> },
        { id: 'kind', label: label('category'), render: row => label(captions[row.kind]) },
        { id: 'date', label: label('validity'), render: row => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(row.effectiveOn)) },
        { id: 'detail', label: t.actions, render: row => <Button className="secondary" onClick={() => setSelection(row)}>{label('allSources')}</Button> },
      ]} /> : <p className="private-empty">{label('none')}</p>}
      {selection && <details open className="finance-source"><summary>{selection.name} · v{selection.version}</summary>
        <ProfileTerms row={selection} />
      </details>}
    </section>
    <section className="private-panel">
      <h2>{label('freshVersion')}</h2>
      <div className="finance-tabs" role="group" aria-label={label('profiles')}>
        {profileKind.options.map(value => <Button key={value} className={kind === value ? '' : 'secondary'} aria-pressed={kind === value}
          onClick={() => { setKind(value); save.reset(); setInvalid(false); }}>{label(captions[value])}</Button>)}
      </div>
      <form key={kind} className="private-form finance-form" onSubmit={submit}>
        <div className="finance-fields">
          <FormField label={label(captions[kind])}><input name="name" required maxLength={120} /></FormField>
          <FormField label={label('validity')}><input name="effectiveOn" type="date" defaultValue={today()} required /></FormField>
          <FormField label={label('expires')}><input name="expiresOn" type="date" /></FormField>
          <FormField label={label('source')}><input name="source" required maxLength={120} /></FormField>
          <FinanceSelect name="evidence" label={label('evidence')} defaultValue="C">{evidenceClass.options.map(value => <option key={value} value={value}>{label(value)}</option>)}</FinanceSelect>
          {kind !== 'CONSUMPTION' && <FinanceSelect name="currency" label={label('currency')}>
            {financeCurrency.options.map(value => <option key={value} value={value}>{label(value)}</option>)}</FinanceSelect>}
          {(kind === 'VEHICLE' || kind === 'CONSUMPTION') && <FinanceSelect name="vehicleId" label={label('vehicleProfile')} required={kind === 'VEHICLE'}>
            <OptionalRecord />{vehicles.map(row => <option key={row.id} value={row.id}>{row.plate}</option>)}</FinanceSelect>}
          {kind === 'DRIVER' && <FinanceSelect name="driverId" label={label('driver')} required><OptionalRecord />
            {drivers.map(row => <option key={row.id} value={row.id}>{row.firstName} {row.lastName}</option>)}</FinanceSelect>}
          {(kind === 'VEHICLE' || kind === 'CONSUMPTION') && <FinanceSelect name="energy" label={label('energy')}>
            {energySchema.options.map(value => <option key={value} value={value}>{label(value)}</option>)}</FinanceSelect>}
          {(kind === 'COMPANY' ? rates : kind === 'VEHICLE' ? vehicleRates : kind === 'DRIVER' ? driverRates : []).map(([key, caption]) =>
            <DecimalField key={key} name={key} caption={label(caption) + (percentKeys.includes(key) ? ' (%)' : '')} />)}
          {kind === 'VEHICLE' && <AllocationFields prefix="asset" asset />}
          {kind === 'COMPANY' && <>
            <FinanceSelect name="fixedAllocation" label={label('fixedAllocation')}><option value="KM">km</option><option value="DAY">{label('vehicleDays')}</option></FinanceSelect>
            <FinanceSelect name="taxBasis" label={label('taxBasis')}><option value="NET">{label('NET')}</option><option value="GROSS">{label('GROSS')}</option></FinanceSelect>
          </>}
          {kind === 'CONSUMPTION' && <>
            <FinanceSelect name="configuration" label={label('configuration')}>{['RIGID','TRACTOR_TRAILER','TRACTOR_SOLO','VAN'].map(value => <option key={value} value={value}>{label(value)}</option>)}</FinanceSelect>
            <FinanceSelect name="basis" label={label('curveBasis')}><option value="PAYLOAD_KG">{label('PAYLOAD_KG')}</option><option value="GROSS_KG">{label('GROSS_KG')}</option></FinanceSelect>
            <FinanceSelect name="fuelUnit" label={label('unit')}>{['L_100KM','KG_100KM','KWH_100KM'].map(value => <option key={value} value={value}>{label(value)}</option>)}</FinanceSelect>
            <FormField label={label('ADBLUE')}><input type="checkbox" name="includesAdBlue" /></FormField>
            <FormField label={label('idleLitres')}><input type="checkbox" name="includesIdle" /></FormField>
            <FormField label={label('auxiliaryLitres')}><input type="checkbox" name="includesAuxiliary" /></FormField>
            <FormField label={label('curvePoints')}><textarea name="points" required maxLength={1200} /></FormField>
          </>}
        </div>
        {kind === 'COMPANY' && <details><summary>{label('fixedAllocation')}</summary>
          {Array.from({ length: fixedRows }, (_, index) => <div className="finance-fields" key={index}>
            <FinanceSelect name={'fixedCategory' + index} label={label('fixedCategory')}>
              {costCategory.options.slice(17).map(category => <option key={category} value={category}>{label(category)}</option>)}</FinanceSelect>
            <DecimalField name={'fixedAmount' + index} caption={label('amount')} />
            <FinanceSelect name={'fixedPeriod' + index} label={label('fixedAnnual')}><option value="YEAR">{label('YEAR')}</option><option value="MONTH">{label('MONTH')}</option></FinanceSelect>
            <AllocationFields prefix={'fixed' + index} />
          </div>)}
          <Button className="secondary" disabled={fixedRows >= 18} onClick={() => setFixedRows(count => count + 1)}>{label('addLine')}</Button>
        </details>}
        {invalid && <p role="alert">{label('invalid')}</p>}<FinanceError error={save.error} />
        {save.isSuccess && <p role="status">{save.data.name} · v{save.data.version}</p>}
        <div className="private-actions"><PrimarySubmit text={t.save} busy={save.isPending} /></div>
      </form>
    </section>
  </div>;
}
