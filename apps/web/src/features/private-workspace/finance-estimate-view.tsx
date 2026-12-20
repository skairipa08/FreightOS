import { decimal, isFixed, money as costText } from '@freightos/cpie';
import type { CalculationResult } from '@freightos/contracts';
import { AlertTriangle } from 'lucide-react';
import { SourceTag, StatusBadge } from '@/components/ui/feedback';
import { OperationTable } from './operations-ui';
import { useFinanceCopy } from './finance-copy';

const reviewSignals = new Set(['FUEL_PRICE_REVIEW', 'CONSUMPTION_REVIEW', 'DISTANCE_REVIEW']);

export function FinanceResult({ result, detail = true }: { result: CalculationResult; detail?: boolean }) {
  const { t, label, money, rate, locale } = useFinanceCopy();
  const value = (amount: string | null) => money(amount, result.currency);
  const subtotal = (fixed: boolean) => {
    const lines = result.lines.filter(line => isFixed(line.category) === fixed);
    if (!lines.length || lines.some(l => l.amount === null && l.status !== 'NOT_APPLICABLE')) return null;
    return costText(lines.reduce((sum, l) => sum.add(l.amount ?? '0'), decimal()));
  };
  const known = result.lines.filter(line => line.amount !== null && Number(line.amount) > 0);
  const largestLine = known.reduce<(typeof known)[number] | null>(
    (best, line) => (!best || Number(line.amount) > Number(best.amount) ? line : best),
    null,
  );
  const largest = largestLine ? Number(largestLine.amount) : 0;
  const knownSum = known.reduce((sum, line) => sum + Number(line.amount), 0);
  const topDriverSharePct = largestLine && knownSum > 0 ? Math.round((Number(largestLine.amount) / knownSum) * 100) : null;
  const explanations = result.explanations.filter(signal => signal !== 'INCOMPLETE' && !reviewSignals.has(signal));
  const reviews = result.explanations.filter(signal => reviewSignals.has(signal));
  const profitSign = result.profit === null ? 'unknown' : result.profit.startsWith('-') ? 'loss' : 'gain';
  const profitPrefix = profitSign === 'gain' ? '+' : '';
  return <div className="finance-result">
    <div className="finance-decision-provenance">
      <SourceTag kind="estimate">CPIE {result.engineVersion}</SourceTag>
      {result.coverage && (
        <StatusBadge tone={result.coverage === 'FULL' ? 'success' : 'warning'}>{label(result.coverage)}</StatusBadge>
      )}
      <span>{label('evidence')}: <strong>{result.evidence}</strong></span>
      {largestLine && topDriverSharePct !== null && (
        <span>
          {label(largestLine.category)}: <strong>{value(largestLine.amount)} ({topDriverSharePct}%)</strong>
        </span>
      )}
    </div>
    <div className="finance-metrics">
      <div><span>{label('price')}</span><strong>{value(result.revenue)}</strong></div>
      <div><span>{label('totalCost')}</span><strong>{value(result.totalCost)}</strong></div>
      <div><span>{label('profit')}</span><strong data-sign={profitSign}>{result.profit !== null ? `${profitPrefix}${value(result.profit)}` : value(result.profit)}</strong></div>
      <div><span>{label('margin')}</span><strong>{rate(result.margin)}</strong></div>
      <div><span>{label('breakEven')}</span><strong>{value(result.breakEven)}</strong></div>
      <div><span>{label('profitPerKm')}</span><strong>{value(result.profitPerKm)}</strong></div>
      <div><span>{label('profitPerDay')}</span><strong>{value(result.profitPerDay)}</strong></div>
      <div><span>{label('targetRevenue')}</span><strong>{value(result.targetRevenue)}</strong></div>
    </div>
    {detail && result.totalCost !== null && result.profit !== null && <dl className="finance-value-bridge">
      {([
        ['price', result.revenue, 'revenue'],
        ['totalCost', result.totalCost, 'cost'],
        ['profit', result.profit, profitSign],
      ] as const).map(([key, amount, kind]) => {
        if (amount === null) return null;
        const scale = Math.max(Math.abs(Number(result.revenue)), Math.abs(Number(result.totalCost)), Math.abs(Number(result.profit)), 1);
        return <div key={key} data-kind={kind}>
          <dt>{label(key)}</dt>
          <dd><meter aria-hidden="true" min={0} max={scale} value={Math.abs(Number(amount))} /><strong>{value(amount)}</strong></dd>
        </div>;
      })}
    </dl>}
    <p className="finance-meta">{label('knownCosts')} <b>{value(result.knownCost)}</b>
      {result.fuelLitres !== null && <> · {label('FUEL')} <b>{Number(result.fuelLitres).toLocaleString(locale, { maximumFractionDigits: 2 })} L</b></>}
      {' · CPIE '}{result.engineVersion}{' · '}{label('evidence')} {result.evidence}</p>
    {result.curveSelection && <p className="finance-meta">{label('curveProfile')}{' · '}
      {result.curveSelection.name && <strong>{result.curveSelection.name} · {result.curveSelection.sourceVersion ?? result.curveSelection.revision}</strong>}
      {' · '}{label(result.curveSelection.reason)}
      {result.curveSelection.assumptions.length > 0 && ' · ' + result.curveSelection.assumptions.map(label).join(' · ')}
      {result.curveSelection.catalogVariantName && ' · ' + result.curveSelection.catalogVariantName + ' / ' + result.curveSelection.catalogVersion}</p>}
    {result.totalCost === null && <p className="finance-notice"><AlertTriangle aria-hidden="true" size={17} />{label(result.coverage === 'VARIABLE' ? 'variableOnly' : 'INCOMPLETE')}</p>}
    {reviews.length > 0 && <ul className="finance-notice">{reviews.map(signal => <li key={signal}>{label(signal)}</li>)}</ul>}
    {detail && <div className="finance-result-grid">
      <section className="private-panel finance-breakdown">
        <h2>{label('lines')}</h2>
        <dl className="finance-compact">
          {([false,true] as const).map(fixed => <div key={String(fixed)}>
            <dt>{label(fixed ? 'fixedCost' : 'variableCost')}</dt>
            <dd>{value(subtotal(fixed))}</dd>
          </div>)}
        </dl>
        {largest > 0 && <div className="finance-bars" aria-hidden="true">{known.slice().sort((a,b) => Number(b.amount) - Number(a.amount)).map(line =>
          <div key={line.category}><span>{label(line.category)}</span><meter min={0} max={largest} value={Number(line.amount)} />
            <strong>{value(line.amount)}</strong></div>)}</div>}
        <OperationTable title={label('lines')} items={result.lines.map(line => ({ ...line, id: line.category }))} fields={[
          { id: 'category', label: label('category'), render: row => <><strong>{label(row.category)}</strong><small>{label(isFixed(row.category) ? 'fixedCost' : 'variableCost')}</small></> },
          { id: 'status', label: t.status, render: row => <StatusBadge muted={row.status === 'NOT_APPLICABLE'}>{label(row.status)}</StatusBadge> },
          { id: 'amount', label: label('amount'), render: row => value(row.amount) },
          { id: 'source', label: label('source'), render: row => <>{row.source ? label(row.source.label) + ' · ' + row.source.evidence : '—'}
            {row.source?.validOn && <small>{new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(row.source.validOn))}</small>}
            {row.reason && <small>{label(row.reason)}</small>}</> },
          { id: 'quantity', label: label('quantity'), render: row => row.quantity ? <>
            {Number(row.quantity).toLocaleString(locale, { maximumFractionDigits: 4 })} {row.unit && label(row.unit)}
            {row.unitPrice !== null && <small>{label('unitPrice')} {row.category === 'BROKER' ? rate(row.unitPrice) : money(row.unitPrice, row.currency)}</small>}
            <small>{label(row.category === 'FUEL' ? 'calcCurve' : row.category === 'BROKER' ? 'calcCommission' : 'calcQuantity')}</small>
          </> : '—' },
        ]} />
      </section>
      <section className="private-panel">
        <h2>{label('explanations')}</h2>
        {explanations.length ? <ul className="finance-explanations">{explanations.map(signal => <li key={signal}>{label(signal)}</li>)}</ul>
          : <p className="private-empty">{label('none')}</p>}
        <dl className="finance-compact">
          <div><dt>{label('price')}</dt><dd>{value(result.revenue)}</dd></div>
          <div><dt>{label('costPerKm')}</dt><dd>{value(result.costPerKm)}</dd></div>
          {result.inheritedRevenue && <div><dt>{label('inheritedRevenue')}</dt><dd>{money(result.inheritedRevenue.amount, result.inheritedRevenue.currency)}</dd></div>}
          <div><dt>{label('commissionAmount')}</dt><dd>{value(result.commission)}</dd></div>
          {result.fuelLegs?.map(leg => <div key={leg.stage}><dt>{label(leg.stage)}</dt>
            <dd>{Number(leg.litres).toLocaleString(locale, { maximumFractionDigits: 2 })} L · {value(leg.cost)}</dd></div>)}
        </dl>
      </section>
    </div>}
  </div>;
}
