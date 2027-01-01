import { decimal, isFixed, money as costText } from '@freightos/cpie';
import type { CalculationAnalysisResult, CalculationResult } from '@freightos/contracts';
import { AlertTriangle, Info, ShieldCheck } from 'lucide-react';
import { SourceTag, StatusBadge } from '@/components/ui/feedback';
import { OperationTable } from './operations-ui';
import { useFinanceCopy } from './finance-copy';

const reviewSignals = new Set(['FUEL_PRICE_REVIEW', 'CONSUMPTION_REVIEW', 'DISTANCE_REVIEW']);

export function FinanceResult({
  result,
  detail = true,
  analysis,
}: {
  result: CalculationResult;
  detail?: boolean;
  analysis?: CalculationAnalysisResult;
}) {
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

  const di = analysis?.decisionIntelligence ?? result.decisionIntelligence ?? null;
  const sensitivity = analysis?.sensitivity ?? null;
  const riskAdjusted = analysis?.riskAdjusted ?? null;
  const calibrations = (analysis?.appliedCalibrations?.length ? analysis.appliedCalibrations : result.appliedCalibrations) ?? [];
  const hasWave2 = Boolean(di || sensitivity || riskAdjusted || calibrations.length > 0);

  const bandTone = (band: string): 'success' | 'warning' | 'danger' | 'neutral' =>
    band === 'TARGET_ACHIEVED' || band === 'ABOVE_BREAK_EVEN'
      ? 'success'
      : band === 'CONDITIONAL_CONTRIBUTION_ONLY'
        ? 'warning'
        : band === 'BELOW_INCREMENTAL_FLOOR'
          ? 'danger'
          : 'neutral';

  const actionTone = (action: string): 'success' | 'warning' | 'danger' | 'neutral' =>
    action === 'ACCEPT'
      ? 'success'
      : action === 'COUNTER_OFFER' || action === 'WAIT_CONDITIONAL'
        ? 'warning'
        : action === 'REJECT_OR_RETURN_EMPTY'
          ? 'danger'
          : 'neutral';

  const beTone = (status: string): 'success' | 'warning' | 'danger' | 'neutral' =>
    status === 'COMPUTED' ? 'success' : status === 'ALREADY_UNPROFITABLE' ? 'danger' : 'warning';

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
      {calibrations.map(cal => (
        <StatusBadge key={`${cal.proposalId}-${cal.targetScope}`} tone="info">
          {label('appliedCalibrations')} v{cal.versionNumber} · {label(cal.targetScope)} = {cal.value}
        </StatusBadge>
      ))}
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

    {detail && hasWave2 && (
      <div className="finance-decision-intelligence" style={{ display: 'grid', gap: 12 }}>
        <p className="finance-notice" data-testid="finance-hypothetical-notice">
          <Info aria-hidden="true" size={16} />
          <span>{label('hypotheticalNotice')}</span>
        </p>

        {di && (
          <div className="finance-overview-ledgers">
            <section className="private-panel">
              <h2>{label('costBehaviorTitle')}</h2>
              <dl className="finance-compact">
                <div><dt>{label('fixedPeriodTotal')}</dt><dd>{value(di.costBehavior.fixedPeriodTotal)}</dd></div>
                <div><dt>{label('semiFixedTripTotal')}</dt><dd>{value(di.costBehavior.semiFixedTripTotal)}</dd></div>
                <div><dt>{label('incrementalVariableTotal')}</dt><dd>{value(di.costBehavior.incrementalVariableTotal)}</dd></div>
                <div><dt>{label('commissionAmount')}</dt><dd>{value(di.costBehavior.commissionTotal)}</dd></div>
                <div><dt>{label('driverClassification')}</dt><dd>{label(di.costBehavior.driverClassification)}</dd></div>
              </dl>
            </section>

            <section className="private-panel">
              <div className="private-section-head">
                <h2>{label('negotiationTitle')}</h2>
                <StatusBadge tone={bandTone(di.negotiationThresholds.band)}>{label(di.negotiationThresholds.band)}</StatusBadge>
              </div>
              <dl className="finance-compact">
                <div><dt>{label('incrementalFloorRate')}</dt><dd>{value(di.negotiationThresholds.incrementalFloorRate)}</dd></div>
                <div><dt>{label('fullCostBreakEvenRate')}</dt><dd>{value(di.negotiationThresholds.fullCostBreakEvenRate)}</dd></div>
                <div><dt>{label('targetMarginRate')}</dt><dd>{value(di.negotiationThresholds.targetMarginRate)}</dd></div>
                <div><dt>{label('offeredRate')}</dt><dd>{value(di.negotiationThresholds.offeredRate)}</dd></div>
                {di.negotiationThresholds.offerGapToIncrementalFloor !== undefined && (
                  <div><dt>{label('offerGapToIncrementalFloor')}</dt><dd>{value(di.negotiationThresholds.offerGapToIncrementalFloor)}</dd></div>
                )}
                <div><dt>{label('offerGapToBreakEven')}</dt><dd>{value(di.negotiationThresholds.offerGapToBreakEven)}</dd></div>
                <div><dt>{label('offerGapToTarget')}</dt><dd>{value(di.negotiationThresholds.offerGapToTarget)}</dd></div>
              </dl>
              {di.negotiationThresholds.reason && (
                <p className="finance-meta" style={{ marginTop: 8 }}>{label(di.negotiationThresholds.reason)}</p>
              )}
            </section>
          </div>
        )}

        {di && (
          <section className="private-panel">
            <h2>{label('breakEvenTitle')}</h2>
            <div className="finance-overview-ledgers">
              <dl className="finance-compact">
                <div>
                  <dt>{label('breakEven')}</dt>
                  <dd>
                    {value(di.breakEvenThresholds.revenue.value)}{' '}
                    <StatusBadge tone={beTone(di.breakEvenThresholds.revenue.status)}>{label(di.breakEvenThresholds.revenue.status)}</StatusBadge>
                    {di.breakEvenThresholds.revenue.reason && <small style={{ display: 'block' }}>{label(di.breakEvenThresholds.revenue.reason)}</small>}
                  </dd>
                </div>
                <div>
                  <dt>{label('breakEvenFuel')}</dt>
                  <dd>
                    {di.breakEvenThresholds.fuelPrice.maxUnitPrice !== null
                      ? `${money(di.breakEvenThresholds.fuelPrice.maxUnitPrice, di.breakEvenThresholds.fuelPrice.currency)} / ${di.breakEvenThresholds.fuelPrice.unit}`
                      : '—'}{' '}
                    <StatusBadge tone={beTone(di.breakEvenThresholds.fuelPrice.status)}>{label(di.breakEvenThresholds.fuelPrice.status)}</StatusBadge>
                    <small style={{ display: 'block' }}>
                      {label('currentUnitPrice')}: {money(di.breakEvenThresholds.fuelPrice.currentUnitPrice, di.breakEvenThresholds.fuelPrice.currency)}
                      {di.breakEvenThresholds.fuelPrice.headroomPct !== null ? ` · ${label('headroomPct')}: ${rate(di.breakEvenThresholds.fuelPrice.headroomPct)}` : ''}
                    </small>
                    {di.breakEvenThresholds.fuelPrice.reason && <small style={{ display: 'block' }}>{label(di.breakEvenThresholds.fuelPrice.reason)}</small>}
                  </dd>
                </div>
              </dl>
              <dl className="finance-compact">
                <div>
                  <dt>{label('breakEvenWait')}</dt>
                  <dd>
                    {di.breakEvenThresholds.waitingHours.maxAdditionalHours !== null
                      ? `+${Number(di.breakEvenThresholds.waitingHours.maxAdditionalHours).toLocaleString(locale, { maximumFractionDigits: 2 })} h`
                      : '—'}{' '}
                    <StatusBadge tone={beTone(di.breakEvenThresholds.waitingHours.status)}>{label(di.breakEvenThresholds.waitingHours.status)}</StatusBadge>
                    <small style={{ display: 'block' }}>
                      {label('hourlyCost')}: {value(di.breakEvenThresholds.waitingHours.hourlyCost)}
                      {di.breakEvenThresholds.waitingHours.maxTotalHours !== null ? ` · ${label('maxTotalHours')}: ${di.breakEvenThresholds.waitingHours.maxTotalHours} h` : ''}
                    </small>
                    {di.breakEvenThresholds.waitingHours.reason && <small style={{ display: 'block' }}>{label(di.breakEvenThresholds.waitingHours.reason)}</small>}
                  </dd>
                </div>
                <div>
                  <dt>{label('breakEvenDetour')}</dt>
                  <dd>
                    {di.breakEvenThresholds.detourKm.maxAdditionalKm !== null
                      ? `+${Number(di.breakEvenThresholds.detourKm.maxAdditionalKm).toLocaleString(locale, { maximumFractionDigits: 2 })} km`
                      : '—'}{' '}
                    <StatusBadge tone={beTone(di.breakEvenThresholds.detourKm.status)}>{label(di.breakEvenThresholds.detourKm.status)}</StatusBadge>
                    <small style={{ display: 'block' }}>
                      {label('marginalCostPerKm')}: {value(di.breakEvenThresholds.detourKm.marginalCostPerKm)}
                      {di.breakEvenThresholds.detourKm.maxTotalEmptyKm !== null ? ` · ${label('maxTotalEmptyKm')}: ${di.breakEvenThresholds.detourKm.maxTotalEmptyKm} km` : ''}
                    </small>
                    {di.breakEvenThresholds.detourKm.assumption && <small style={{ display: 'block' }}>{label(di.breakEvenThresholds.detourKm.assumption)}</small>}
                    {di.breakEvenThresholds.detourKm.reason && <small style={{ display: 'block' }}>{label(di.breakEvenThresholds.detourKm.reason)}</small>}
                  </dd>
                </div>
              </dl>
            </div>
            {di.breakEvenThresholds.requiredProfitRecovery && (
              <p className="finance-meta" style={{ marginTop: 8 }}>
                {label('requiredProfitRecovery')}: <strong>{value(di.breakEvenThresholds.requiredProfitRecovery)}</strong>
              </p>
            )}
          </section>
        )}

        {sensitivity && (
          <section className="private-panel">
            <div className="private-section-head">
              <h2>{label('sensitivityTitle')}</h2>
              <StatusBadge tone="info">{label('uncalibratedFlag')}</StatusBadge>
            </div>
            <div className="finance-scenario-results" style={{ marginBottom: 12 }}>
              {[sensitivity.bestCase, sensitivity.baseCase, sensitivity.worstCase].map(sc => (
                <article key={sc.label} className="private-panel">
                  <h3>{label(sc.label)}</h3>
                  <dl className="finance-compact">
                    <div><dt>{label('totalCost')}</dt><dd>{value(sc.totalCost)}</dd></div>
                    <div><dt>{label('profit')}</dt><dd>{value(sc.profit)}</dd></div>
                    <div><dt>{label('margin')}</dt><dd>{rate(sc.margin)}</dd></div>
                  </dl>
                  <p className="finance-meta" style={{ marginTop: 6 }}>{sc.assumptions.join(' · ')}</p>
                </article>
              ))}
            </div>
            <h3>{label('sensitivityDrivers')}</h3>
            <OperationTable
              title={label('sensitivityDrivers')}
              items={sensitivity.drivers.map(d => ({ ...d, id: d.parameter }))}
              fields={[
                { id: 'parameter', label: label('parameter'), render: d => <strong>{label(d.parameter)}</strong> },
                { id: 'low', label: label('lowCase'), render: d => <>{label(d.lowLabel)} · {value(d.profitLow)}</> },
                { id: 'high', label: label('highCase'), render: d => <>{label(d.highLabel)} · {value(d.profitHigh)}</> },
                { id: 'swing', label: label('swing'), render: d => <strong>{value(d.swing)}</strong> },
              ]}
            />
          </section>
        )}

        {riskAdjusted && (
          <section className="private-panel">
            <div className="private-section-head">
              <h2>{label('riskAdjustedTitle')}</h2>
              <StatusBadge tone="warning">{label(riskAdjusted.assumptionsSource)}</StatusBadge>
            </div>
            <div className="finance-metrics" style={{ marginBottom: 10 }}>
              <div><span>{label('expectedProfit')}</span><strong>{value(riskAdjusted.expectedProfit)}</strong></div>
              <div><span>{label('downsideSpread')}</span><strong>{value(riskAdjusted.downsideSpread)}</strong></div>
              <div><span>{label('worstCaseProfit')}</span><strong data-sign={riskAdjusted.worstCaseProfit?.startsWith('-') ? 'loss' : undefined}>{value(riskAdjusted.worstCaseProfit)}</strong></div>
            </div>
            <p className="finance-meta">
              {label('scenarioWeights')}: {rate(riskAdjusted.weights.best)} / {rate(riskAdjusted.weights.base)} / {rate(riskAdjusted.weights.worst)} · {label('uncalibratedFlag')}
            </p>
          </section>
        )}

        {di && (
          <section className="private-panel">
            <div className="private-section-head">
              <h2>{label('recommendationTitle')}</h2>
              <div className="private-actions">
                <StatusBadge tone={actionTone(di.recommendations.action)}>{label(di.recommendations.action)}</StatusBadge>
                <StatusBadge tone="neutral">{label(di.recommendations.confidence)} · {label('evidence')} {di.recommendations.evidenceClass}</StatusBadge>
              </div>
            </div>
            <p><strong>{label(di.recommendations.headlineCode)}</strong></p>
            <p className="finance-meta"><ShieldCheck size={14} aria-hidden="true" /> {label('humanApprovalNotice')}</p>
            <div className="finance-overview-ledgers" style={{ marginTop: 10 }}>
              <div>
                <h3>{label('supportingFactsTitle')}</h3>
                <dl className="finance-compact">
                  {di.recommendations.supportingFacts.map(fact => (
                    <div key={fact.code}>
                      <dt>{label(fact.code)} ({fact.evidence})</dt>
                      <dd>{fact.unit === result.currency ? value(fact.value) : `${fact.value}${fact.unit ? ' ' + fact.unit : ''}`}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              <div>
                <h3>{label('missingResolutionsTitle')}</h3>
                {di.recommendations.missingInputResolutions.length === 0 ? (
                  <p className="finance-meta">{label('none')}</p>
                ) : (
                  <ul className="account-records">
                    {di.recommendations.missingInputResolutions.map(res => (
                      <li key={`${res.category}:${res.field}`}>
                        <div className="private-section-head" style={{ marginBottom: 4 }}>
                          <strong>{label(res.category)} · {res.field}</strong>
                          <StatusBadge tone={res.blocking ? 'danger' : 'warning'}>
                            {label(res.blocking ? 'blockingLabel' : 'advisoryLabel')} · {label(res.ownerRole)}
                          </StatusBadge>
                        </div>
                        <small className="finance-meta">{label(res.impact)} — {label(res.resolutionPath)}</small>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </section>
        )}
      </div>
    )}
  </div>;
}
