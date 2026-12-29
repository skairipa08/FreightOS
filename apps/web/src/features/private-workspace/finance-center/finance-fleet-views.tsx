'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import {
  cashFlowResponseSchema,
  costCategory,
  fleetMaintenanceSummarySchema,
  fleetOverviewResponseSchema,
  periodFixedCostViewSchema,
  profitabilityPageSchema,
  utilizationRowSchema,
  type FinanceContext,
  type ProfitabilityGroupRow,
} from '@freightos/contracts';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { StatusBadge } from '@/components/ui/feedback';
import { useWorkspaceRequest } from '../workspace-request';
import {
  AgingDistributionBar,
  DrilldownDrawer,
  DualBarChart,
  InsightsPanel,
  KpiMetricCard,
  ProfitabilityWaterfallChart,
} from './finance-charts';

function addDecimalStrings(a: string, b: string): string {
  const zero = BigInt(0);
  const hundred = BigInt(100);
  const toCents = (s: string) => {
    const neg = s.trim().startsWith('-');
    const clean = s.trim().replace(/^[-+]/, '');
    const [whole = '0', frac = ''] = clean.split('.');
    const cents = BigInt(whole || '0') * hundred + BigInt((frac + '00').slice(0, 2));
    return neg ? -cents : cents;
  };
  const sum = toCents(a) + toCents(b);
  const abs = sum < zero ? -sum : sum;
  const whole = abs / hundred;
  const frac = String(abs % hundred).padStart(2, '0');
  return `${sum < zero ? '-' : ''}${whole}.${frac}`;
}
import { formatMoney, useFinanceCenterCopy } from './finance-center-copy';

export interface FinanceFilterState {
  from: string;
  to: string;
  currency: string;
  taxBasis: 'NET' | 'GROSS';
}

function buildQs(f: FinanceFilterState, extra?: Record<string, string | undefined>) {
  const sp = new URLSearchParams();
  if (f.from) sp.set('from', f.from);
  if (f.to) sp.set('to', f.to);
  if (f.currency) sp.set('currency', f.currency);
  sp.set('taxBasis', f.taxBasis);
  for (const [k, v] of Object.entries(extra ?? {})) {
    if (v) sp.set(k, v);
  }
  return sp.toString();
}

export async function downloadFinanceExport(
  path: string,
  organizationId: string,
  fileName: string,
) {
  const res = await fetch(`/api/v1${path}`, {
    credentials: 'include',
    headers: { 'X-Organization-Id': organizationId },
  });
  if (!res.ok) throw new Error(`Export failed (${res.status})`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

export function FleetOverviewSection({
  ctx,
  userId,
  filters,
}: {
  ctx: FinanceContext;
  userId: string;
  filters: FinanceFilterState;
}) {
  const request = useWorkspaceRequest();
  const { labels, locale, tr } = useFinanceCenterCopy();
  const [exportError, setExportError] = useState<string | null>(null);

  const overview = useQuery({
    queryKey: ['private', userId, 'fc', ctx.organizationId, 'fleet-overview', filters],
    queryFn: ({ signal }) =>
      request(`/finance/fleet/overview?${buildQs(filters)}`, fleetOverviewResponseSchema, {
        organizationId: ctx.organizationId,
        signal,
      }),
  });

  if (overview.isPending) return <p className="private-panel">{labels.loading}</p>;
  if (overview.error) return <p className="private-panel" role="alert">{overview.error.message}</p>;
  const d = overview.data;

  const coverageTone = d.coverageStatus === 'FULL' ? 'success' : d.coverageStatus === 'PARTIAL' ? 'warning' : 'danger';
  const coveragePct = d.coverageRatio ? `${(Number(d.coverageRatio) * 100).toFixed(1)}%` : '0%';

  return (
    <div className="fc-root">
      {d.warnings.length > 0 && (
        <div className="fc-notice" role="status">
          {d.warnings.join(' · ')}
          {d.unconvertedCurrencies.length > 0 ? ` (${d.unconvertedCurrencies.join(', ')})` : ''}
        </div>
      )}

      <div className="fc-kpi-grid">
        <KpiMetricCard
          label={labels.revenue}
          value={formatMoney(d.revenue, d.currency, locale)}
          sub={`${d.tripCount} sefer (${d.taxBasis})`}
          tone="info"
          sparkValues={d.monthlyTrend.map(m => Number(m.revenue))}
        />
        <KpiMetricCard
          label={labels.operatingProfit}
          value={d.operatingProfit === null ? labels.unavailable : formatMoney(d.operatingProfit, d.currency, locale)}
          sub={d.marginPct ? `Marj: %${d.marginPct}` : `${d.missingTripCount} eksik/mutabık olmayan sefer`}
          tone={d.operatingProfit === null ? 'warning' : Number(d.operatingProfit) >= 0 ? 'success' : 'danger'}
        />
        <KpiMetricCard
          label={labels.contribution}
          value={d.contributionMargin === null ? labels.unavailable : formatMoney(d.contributionMargin, d.currency, locale)}
          sub={`${labels.variableCost}: ${formatMoney(d.variableCost, d.currency, locale)}`}
          tone="neutral"
        />
        <KpiMetricCard
          label={labels.fixedCost}
          value={formatMoney(addDecimalStrings(d.directFixedCost, d.periodFixedCostPool), d.currency, locale)}
          sub={`${tr('Sefer içi', 'In-trip', 'Pro Fahrt')}: ${formatMoney(d.directFixedCost, d.currency, locale)} · ${tr('Dönem havuzu', 'Period pool', 'Periodenpool')}: ${formatMoney(d.periodFixedCostPool, d.currency, locale)}${d.unallocatedPeriodFixedCost && Number(d.unallocatedPeriodFixedCost) > 0 ? ` (${tr('dağıtılmayan', 'unallocated', 'nicht zugeordnet')}: ${formatMoney(d.unallocatedPeriodFixedCost, d.currency, locale)})` : ''}${d.skippedDuplicatePeriodFixedCost && Number(d.skippedDuplicatePeriodFixedCost) > 0 ? ` · ${tr('çift sayım önlenen', 'deduped', 'dedupliziert')}: ${formatMoney(d.skippedDuplicatePeriodFixedCost, d.currency, locale)}` : ''}`}
          tone="neutral"
        />
        <KpiMetricCard
          label={labels.cashIn}
          value={formatMoney(d.cashCollected, d.currency, locale)}
          sub={`${labels.cashOut}: ${formatMoney(d.cashPaid, d.currency, locale)}${(d.undatedHistoricalCashCollected && Number(d.undatedHistoricalCashCollected) > 0) || (d.undatedHistoricalCashPaid && Number(d.undatedHistoricalCashPaid) > 0) ? ` · ${tr('tarihsiz geçmiş ödeme hariç', 'undated historical excluded', 'undatierte Altzahlungen ausgeschlossen')}` : ''}`}
          tone="success"
        />
        <KpiMetricCard
          label={labels.receivables}
          value={formatMoney(d.outstandingReceivables, d.currency, locale)}
          sub={`${labels.payables}: ${formatMoney(d.outstandingPayables, d.currency, locale)}`}
          tone="warning"
        />
        <KpiMetricCard
          label={labels.coverage}
          value={coveragePct}
          sub={`${d.coveredTripCount}/${d.tripCount} ${tr('mutabık sefer', 'reconciled trips', 'abgestimmte Fahrten')}`}
          tone={coverageTone}
          badge={d.coverageStatus}
        />
        <KpiMetricCard
          label={labels.lossIndicators}
          value={`${d.lossTripCount} ${tr('sefer', 'trips', 'Fahrten')} · ${d.lossVehicleCount} ${tr('araç', 'vehicles', 'Fahrzeuge')}`}
          sub={d.fxFallbackCount > 0 ? `${d.fxFallbackCount} ${tr('yakınsak tarihli kur', 'fallback dated FX', 'Ersatzkurs')}` : tr('Kesin tarihli kur / tek para birimi', 'Exact dated FX / single currency', 'Stichtagskurs / Einzelwährung')}
          tone={d.lossTripCount > 0 || d.lossVehicleCount > 0 ? 'danger' : 'success'}
        />
      </div>

      <p className="fc-notice fc-notice-info">{labels.cashDisclaimer}</p>

      <ProfitabilityWaterfallChart
        title={labels.waterfallTitle}
        currency={d.currency}
        locale={locale}
        revenue={d.revenue}
        variableCost={d.variableCost}
        directFixedCost={d.directFixedCost}
        periodFixedPool={d.periodFixedCostPool}
        operatingProfit={d.operatingProfit}
        unavailableLabel={labels.unavailable}
      />

      <div className="fc-grid-2">
        <DualBarChart
          title={tr('Aylık Gelir vs Bilinen Gider', 'Monthly Revenue vs Known Cost', 'Monatlicher Umsatz vs. bekannte Kosten')}
          currency={d.currency}
          locale={locale}
          seriesA={{
            label: labels.revenue,
            colorVar: 'var(--fos-accent-fill)',
            values: d.monthlyTrend.map(m => ({ key: m.period, value: Number(m.revenue) })),
          }}
          seriesB={{
            label: labels.knownCost,
            colorVar: 'var(--fos-warning)',
            values: d.monthlyTrend.map(m => ({ key: m.period, value: Number(m.knownCost) })),
          }}
        />
        <DualBarChart
          title={tr('Aylık Nakit Giriş vs Çıkış', 'Monthly Cash In vs Out', 'Monatliche Ein- vs. Auszahlungen')}
          currency={d.currency}
          locale={locale}
          seriesA={{
            label: labels.cashIn,
            colorVar: 'var(--fos-success)',
            values: d.monthlyTrend.map(m => ({ key: m.period, value: Number(m.cashIn) })),
          }}
          seriesB={{
            label: labels.cashOut,
            colorVar: 'var(--fos-danger)',
            values: d.monthlyTrend.map(m => ({ key: m.period, value: Number(m.cashOut) })),
          }}
        />
      </div>

      {ctx.canExport && (
        <div className="private-actions">
          <Button
            className="secondary"
            onClick={() =>
              void downloadFinanceExport(`/finance/fleet/export?${buildQs(filters, { format: 'xlsx', groupBy: 'vehicle' })}`, ctx.organizationId, `freightos-fleet-${filters.from}.xlsx`).catch(e => setExportError(e.message))
            }
          >
            <Download size={14} aria-hidden="true" /> {labels.exportXlsx}
          </Button>
          <Button
            className="secondary"
            onClick={() =>
              void downloadFinanceExport(`/finance/fleet/export?${buildQs(filters, { format: 'pdf', groupBy: 'vehicle' })}`, ctx.organizationId, `freightos-fleet-${filters.from}.pdf`).catch(e => setExportError(e.message))
            }
          >
            <Download size={14} aria-hidden="true" /> {labels.exportPdf}
          </Button>
          {exportError && <small role="alert">{exportError}</small>}
        </div>
      )}

      <InsightsPanel title={labels.insights} insights={d.insights} locale={locale} />
    </div>
  );
}

export function FleetProfitabilitySection({
  ctx,
  userId,
  filters,
  defaultGroup,
  allowedGroups,
}: {
  ctx: FinanceContext;
  userId: string;
  filters: FinanceFilterState;
  defaultGroup: 'vehicle' | 'driver' | 'customer' | 'route' | 'trip';
  allowedGroups: readonly ('vehicle' | 'driver' | 'customer' | 'route' | 'trip')[];
}) {
  const request = useWorkspaceRequest();
  const { labels, locale, tr } = useFinanceCenterCopy();
  const [groupBy, setGroupBy] = useState(defaultGroup);
  const [cursor, setCursor] = useState<string | undefined>(undefined);
  const [selected, setSelected] = useState<ProfitabilityGroupRow | null>(null);
  const scope = JSON.stringify([userId, ctx.organizationId, groupBy, buildQs(filters)]);
  const [previousScope, setPreviousScope] = useState(scope);
  if (scope !== previousScope) {
    setPreviousScope(scope);
    setCursor(undefined);
    setSelected(null);
  }
  const [sortBy, setSortBy] = useState<'revenue' | 'profit' | 'empty'>('revenue');

  const query = useQuery({
    queryKey: ['private', userId, 'fc', ctx.organizationId, 'fleet-prof', filters, groupBy, cursor],
    queryFn: ({ signal }) =>
      request(`/finance/fleet/profitability?${buildQs(filters, { groupBy, cursor, limit: '50' })}`, profitabilityPageSchema, {
        organizationId: ctx.organizationId,
        signal,
      }),
  });

  const utilQuery = useQuery({
    queryKey: ['private', userId, 'fc', ctx.organizationId, 'fleet-util', filters],
    enabled: groupBy === 'vehicle',
    queryFn: ({ signal }) =>
      request(`/finance/fleet/utilization?${buildQs(filters)}`, utilizationRowSchema.array(), {
        organizationId: ctx.organizationId,
        signal,
      }),
  });

  const groupLabels: Record<typeof groupBy, string> = {
    vehicle: tr('Araç', 'Vehicle', 'Fahrzeug'),
    driver: tr('Sürücü', 'Driver', 'Fahrer'),
    customer: tr('Müşteri', 'Customer', 'Kunde'),
    route: tr('Koridor / Rota', 'Corridor / Route', 'Korridor / Route'),
    trip: tr('Sefer', 'Trip', 'Fahrt'),
  };

  const rows = [...(query.data?.items ?? [])].sort((a, b) => {
    if (sortBy === 'profit') return Number(b.operatingProfit ?? -9e15) - Number(a.operatingProfit ?? -9e15);
    if (sortBy === 'empty') return Number(b.emptySharePct ?? -1) - Number(a.emptySharePct ?? -1);
    return Number(b.revenue) - Number(a.revenue);
  });

  return (
    <div className="fc-root">
      <div className="private-panel" style={{ display: 'grid', gap: 10 }}>
        <div className="fc-chart-header">
          <div className="fc-mode-switch" role="tablist">
            {allowedGroups.map(g => (
              <Button
                key={g}
                className={groupBy === g ? '' : 'secondary'}
                type="button"
                role="tab"
                aria-selected={groupBy === g}
                onClick={() => { setGroupBy(g); setCursor(undefined); }}
              >
                {groupLabels[g]}
              </Button>
            ))}
          </div>
          <div className="private-actions">
            <select aria-label={tr('Sıralama', 'Sort', 'Sortierung')} value={sortBy} onChange={e => setSortBy(e.target.value as typeof sortBy)}>
              <option value="revenue">{tr('Gelire göre', 'By revenue', 'Nach Umsatz')}</option>
              <option value="profit">{tr('Kâra göre', 'By profit', 'Nach Gewinn')}</option>
              <option value="empty">{tr('Boş km oranına göre', 'By empty km %', 'Nach Leer-km %')}</option>
            </select>
            {ctx.canExport && (
              <Button
                className="secondary"
                onClick={() => void downloadFinanceExport(`/finance/fleet/export?${buildQs(filters, { format: 'xlsx', groupBy })}`, ctx.organizationId, `freightos-${groupBy}.xlsx`)}
              >
                <Download size={14} aria-hidden="true" /> Excel
              </Button>
            )}
          </div>
        </div>

        {groupBy === 'driver' && <div className="fc-notice">{labels.driverCaveat}</div>}
        {query.isPending && <p>{labels.loading}</p>}
        {query.error && <p role="alert">{query.error.message}</p>}
        {!query.isPending && rows.length === 0 && <p className="fc-empty-inline">{labels.emptyRecords}</p>}

        {rows.length > 0 && (
          <>
            <div className="fc-table-wrap fc-desktop-table">
              <table className="fc-table">
                <thead>
                  <tr>
                    <th>{groupLabels[groupBy]}</th>
                    <th className="fc-num">{tr('Sefer', 'Trips', 'Fahrten')}</th>
                    <th className="fc-num">{tr('Kapsam', 'Coverage', 'Abdeckung')}</th>
                    <th className="fc-num">{labels.revenue}</th>
                    <th className="fc-num">{labels.variableCost}</th>
                    <th className="fc-num">{labels.fixedCost}</th>
                    <th className="fc-num">{labels.operatingProfit}</th>
                    <th className="fc-num">{tr('Marj %', 'Margin %', 'Marge %')}</th>
                    <th className="fc-num">{tr('Boş Km %', 'Empty km %', 'Leer-km %')}</th>
                    <th>{labels.actions}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(r => (
                    <tr key={r.key}>
                      <td>
                        <strong>{r.label}</strong>
                        {r.subLabel && <div className="fc-muted">{r.subLabel}</div>}
                      </td>
                      <td className="fc-num">{r.tripCount}</td>
                      <td className="fc-num">
                        <StatusBadge tone={r.coverageStatus === 'FULL' ? 'success' : r.coverageStatus === 'PARTIAL' ? 'warning' : 'danger'}>
                          {r.coveredTripCount}/{r.tripCount}
                        </StatusBadge>
                      </td>
                      <td className="fc-num">{formatMoney(r.revenue, r.currency, locale)}</td>
                      <td className="fc-num">{formatMoney(r.variableCost, r.currency, locale)}</td>
                      <td className="fc-num">{formatMoney(String(Number(r.directFixedCost) + Number(r.allocatedPeriodFixedCost)), r.currency, locale)}</td>
                      <td className="fc-num"><strong>{formatMoney(r.operatingProfit, r.currency, locale, labels.unavailable)}</strong></td>
                      <td className="fc-num">{r.marginPct ? `%${r.marginPct}` : '—'}</td>
                      <td className="fc-num">{r.emptySharePct ? `%${r.emptySharePct}` : '—'}</td>
                      <td>
                        <Button className="secondary" type="button" onClick={() => setSelected(r)}>{labels.details}</Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="fc-mobile-cards">
              {rows.map(r => (
                <article key={r.key} className="fc-mobile-card">
                  <div className="fc-aging-head">
                    <strong>{r.label}</strong>
                    <StatusBadge tone={r.coverageStatus === 'FULL' ? 'success' : 'warning'}>{r.coveredTripCount}/{r.tripCount}</StatusBadge>
                  </div>
                  <small>{labels.revenue}: {formatMoney(r.revenue, r.currency, locale)} · {labels.operatingProfit}: <strong>{formatMoney(r.operatingProfit, r.currency, locale, labels.unavailable)}</strong></small>
                  <Button className="secondary" type="button" onClick={() => setSelected(r)}>{labels.details}</Button>
                </article>
              ))}
            </div>
          </>
        )}

        {query.data?.nextCursor && (
          <div>
            <Button className="secondary" onClick={() => setCursor(query.data!.nextCursor!)}>{labels.loadMore}</Button>
          </div>
        )}
      </div>

      {groupBy === 'vehicle' && utilQuery.data && utilQuery.data.length > 0 && (
        <section className="private-panel" style={{ display: 'grid', gap: 10 }}>
          <h3>Araç Kullanım & Boş Kapasite</h3>
          <div className="fc-table-wrap">
            <table className="fc-table">
              <thead>
                <tr>
                  <th>Plaka</th>
                  <th>Tip</th>
                  <th className="fc-num">Sefer</th>
                  <th className="fc-num">Aktif Saat</th>
                  <th className="fc-num">Boşta Saat</th>
                  <th>Zaman Kullanımı</th>
                  <th className="fc-num">Yüklü/Toplam Km</th>
                </tr>
              </thead>
              <tbody>
                {utilQuery.data.map(u => (
                  <tr key={u.vehicleId}>
                    <td><strong>{u.plate}</strong></td>
                    <td>{u.type}</td>
                    <td className="fc-num">{u.tripCount}</td>
                    <td className="fc-num">{u.activeHours}</td>
                    <td className="fc-num">{u.idleHours}</td>
                    <td style={{ minWidth: 140 }}>
                      <div className="fc-progress-track">
                        <div className="fc-progress-fill" style={{ width: `${Math.min(100, Number(u.timeUtilizationPct ?? 0))}%`, background: Number(u.timeUtilizationPct ?? 0) < 40 ? 'var(--fos-warning)' : 'var(--fos-success)' }} />
                      </div>
                      <small className="fc-muted">{u.timeUtilizationPct ? `%${u.timeUtilizationPct}` : '—'}</small>
                    </td>
                    <td className="fc-num">{u.loadedKm && u.totalKm ? `${u.loadedKm} / ${u.totalKm} km` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <DrilldownDrawer
        open={Boolean(selected)}
        title={selected?.label ?? ''}
        subtitle={selected ? `${groupLabels[groupBy]} · ${selected.coveredTripCount}/${selected.tripCount} mutabık sefer` : null}
        onClose={() => setSelected(null)}
      >
        {selected && (
          <>
            {selected.comparisonCaveat && <div className="fc-notice">{selected.comparisonCaveat}</div>}
            <div className="fc-kv-grid">
              <div className="fc-kv"><small>{labels.revenue}</small><strong>{formatMoney(selected.revenue, selected.currency, locale)}</strong></div>
              <div className="fc-kv"><small>{labels.operatingProfit}</small><strong>{formatMoney(selected.operatingProfit, selected.currency, locale, labels.unavailable)}</strong></div>
              <div className="fc-kv"><small>{labels.contribution}</small><strong>{formatMoney(selected.contributionMargin, selected.currency, locale, labels.unavailable)}</strong></div>
              <div className="fc-kv"><small>{labels.variableCost}</small><strong>{formatMoney(selected.variableCost, selected.currency, locale)}</strong></div>
              <div className="fc-kv"><small>Doğrudan Sabit Gider</small><strong>{formatMoney(selected.directFixedCost, selected.currency, locale)}</strong></div>
              <div className="fc-kv"><small>Dağıtılan Dönem Sabiti</small><strong>{formatMoney(selected.allocatedPeriodFixedCost, selected.currency, locale)}</strong></div>
              <div className="fc-kv"><small>Maliyet / km</small><strong>{formatMoney(selected.costPerKm, selected.currency, locale)}</strong></div>
              <div className="fc-kv"><small>Gelir / km</small><strong>{formatMoney(selected.revenuePerKm, selected.currency, locale)}</strong></div>
              <div className="fc-kv"><small>Kâr / km</small><strong>{formatMoney(selected.profitPerKm, selected.currency, locale)}</strong></div>
              <div className="fc-kv"><small>Bekleme Süresi</small><strong>{selected.waitingMinutes} dk</strong></div>
              {groupBy === 'customer' && (
                <>
                  <div className="fc-kv"><small>Ciro Payı</small><strong>{selected.revenueSharePct ? `%${selected.revenueSharePct}` : '—'}</strong></div>
                  <div className="fc-kv"><small>Ort. Tahsilat Günü</small><strong>{selected.avgCollectionDays ?? '—'}</strong></div>
                </>
              )}
            </div>
            <div>
              <h4>Kategori Dağılımı</h4>
              {Object.keys(selected.categoryBreakdown).length === 0 ? (
                <p className="fc-muted">{labels.emptyRecords}</p>
              ) : (
                <table className="fc-table">
                  <tbody>
                    {Object.entries(selected.categoryBreakdown).map(([cat, amt]) => (
                      <tr key={cat}>
                        <td>{cat}</td>
                        <td className="fc-num"><strong>{formatMoney(amt, selected.currency, locale)}</strong></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </>
        )}
      </DrilldownDrawer>
    </div>
  );
}

export function FleetFixedCostsSection({
  ctx,
  userId,
  filters,
  vehicles,
}: {
  ctx: FinanceContext;
  userId: string;
  filters: FinanceFilterState;
  vehicles: { id: string; plate: string }[];
}) {
  const request = useWorkspaceRequest();
  const client = useQueryClient();
  const { labels, locale } = useFinanceCenterCopy();

  const [category, setCategory] = useState('INSURANCE');
  const [period, setPeriod] = useState(() => new Date().toISOString().slice(0, 7));
  const [amount, setAmount] = useState('');
  const [allocationBasis, setAllocationBasis] = useState<'VEHICLE_DIRECT' | 'FLEET_KM' | 'FLEET_DAY'>('FLEET_KM');
  const [vehicleId, setVehicleId] = useState('');
  const [sourceLabel, setSourceLabel] = useState('');
  const [externalRef, setExternalRef] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [reverseTarget, setReverseTarget] = useState<string | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  const listQuery = useQuery({
    queryKey: ['private', userId, 'fc', ctx.organizationId, 'fixed-costs'],
    queryFn: ({ signal }) =>
      request('/finance/fleet/fixed-costs?includeReversed=true', periodFixedCostViewSchema.array(), {
        organizationId: ctx.organizationId,
        signal,
      }),
  });

  const maintQuery = useQuery({
    queryKey: ['private', userId, 'fc', ctx.organizationId, 'fleet-maint'],
    queryFn: ({ signal }) =>
      request('/receivables/fleet-maintenance', fleetMaintenanceSummarySchema.array(), {
        organizationId: ctx.organizationId,
        signal,
      }),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      request('/finance/fleet/fixed-costs', periodFixedCostViewSchema, {
        organizationId: ctx.organizationId,
        method: 'POST',
        body: {
          requestKey: crypto.randomUUID(),
          category,
          period,
          currency: filters.currency,
          taxBasis: filters.taxBasis,
          amount: amount.trim(),
          allocationBasis,
          ...(allocationBasis === 'VEHICLE_DIRECT' && vehicleId ? { vehicleId } : {}),
          sourceLabel: sourceLabel.trim(),
          ...(externalRef.trim() ? { externalRef: externalRef.trim() } : {}),
        },
      }),
    onSuccess: async () => {
      setAmount('');
      setSourceLabel('');
      setExternalRef('');
      setFeedback('Dönemlik sabit gider kaydedildi (sefer içi aynı kategoriye çift sayılmaz).');
      await client.invalidateQueries({ queryKey: ['private', userId, 'fc', ctx.organizationId] });
    },
  });

  const reverseMutation = useMutation({
    mutationFn: () => {
      if (!reverseTarget) throw new Error('Kayıt seçilmedi');
      return request(`/finance/fleet/fixed-costs/${reverseTarget}/reversal`, periodFixedCostViewSchema, {
        organizationId: ctx.organizationId,
        method: 'PATCH',
        body: { reason: reverseReason.trim() },
      });
    },
    onSuccess: async () => {
      setReverseTarget(null);
      setReverseReason('');
      setFeedback('Sabit gider terslendi.');
      await client.invalidateQueries({ queryKey: ['private', userId, 'fc', ctx.organizationId] });
    },
  });

  return (
    <div className="fc-root">
      {feedback && <p className="fc-notice fc-notice-info" role="status">{feedback}</p>}

      {ctx.canWriteCost && (
        <section className="private-panel" style={{ display: 'grid', gap: 10 }}>
          <h3>Yeni Dönemlik Sabit Gider (Filo / Araç)</h3>
          <form className="fc-form-grid" onSubmit={e => { e.preventDefault(); createMutation.mutate(); }}>
            <FormField label="Kategori">
              <select value={category} onChange={e => setCategory(e.target.value)}>
                {costCategory.options.filter(c => ['INSURANCE', 'CASCO', 'TAX', 'TRACTOR_LEASE', 'TRAILER_LEASE', 'TRACTOR_DEPRECIATION', 'TRAILER_DEPRECIATION', 'INTEREST', 'INSPECTION', 'PERMITS', 'SOFTWARE', 'OFFICE', 'IDLE_CAPACITY'].includes(c)).map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </FormField>
            <FormField label={labels.period}><input type="month" required value={period} onChange={e => setPeriod(e.target.value)} /></FormField>
            <FormField label={labels.amount}><input required value={amount} onChange={e => setAmount(e.target.value)} placeholder="12500.00" /></FormField>
            <FormField label="Dağıtım">
              <select value={allocationBasis} onChange={e => setAllocationBasis(e.target.value as typeof allocationBasis)}>
                <option value="FLEET_KM">Filo KM</option>
                <option value="FLEET_DAY">Filo Gün</option>
                <option value="VEHICLE_DIRECT">Doğrudan Araç</option>
              </select>
            </FormField>
            {allocationBasis === 'VEHICLE_DIRECT' && (
              <FormField label="Araç">
                <select required value={vehicleId} onChange={e => setVehicleId(e.target.value)}>
                  <option value="">Seçiniz</option>
                  {vehicles.map(v => <option key={v.id} value={v.id}>{v.plate}</option>)}
                </select>
              </FormField>
            )}
            <FormField label="Kaynak"><input required value={sourceLabel} onChange={e => setSourceLabel(e.target.value)} placeholder="Kasko Poliçesi 2026" /></FormField>
            <FormField label="Dış Ref"><input value={externalRef} onChange={e => setExternalRef(e.target.value)} placeholder="POL-2026-01" /></FormField>
            <Button type="submit" disabled={createMutation.isPending}>{labels.save}</Button>
          </form>
          {createMutation.error && <p role="alert">{createMutation.error.message}</p>}
        </section>
      )}

      <section className="private-panel" style={{ display: 'grid', gap: 10 }}>
        <h3>Dönemlik Sabit Gider Kayıtları</h3>
        {listQuery.isPending && <p>{labels.loading}</p>}
        {!listQuery.isPending && !listQuery.data?.length && <p className="fc-empty-inline">{labels.emptyRecords}</p>}
        {listQuery.data && listQuery.data.length > 0 && (
          <div className="fc-table-wrap">
            <table className="fc-table">
              <thead>
                <tr>
                  <th>Dönem</th>
                  <th>Kategori</th>
                  <th>Dağıtım / Araç</th>
                  <th>Kaynak</th>
                  <th className="fc-num">{labels.amount}</th>
                  <th>{labels.status}</th>
                  <th>{labels.actions}</th>
                </tr>
              </thead>
              <tbody>
                {listQuery.data.map(fc => (
                  <tr key={fc.id}>
                    <td>{fc.period}</td>
                    <td><strong>{fc.category}</strong></td>
                    <td>{fc.vehiclePlate ?? fc.allocationBasis}</td>
                    <td>{fc.sourceLabel}{fc.externalRef ? ` (${fc.externalRef})` : ''}</td>
                    <td className="fc-num">{formatMoney(fc.amount, fc.currency, locale)}</td>
                    <td><StatusBadge tone={fc.reversedAt ? 'neutral' : 'success'}>{fc.reversedAt ? 'TERSLENDİ' : `v${fc.version}`}</StatusBadge></td>
                    <td>
                      {ctx.canCorrect && !fc.reversedAt && (
                        <Button className="secondary" type="button" onClick={() => setReverseTarget(fc.id)}>{labels.reverse}</Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {reverseTarget && ctx.canCorrect && (
          <form className="fc-form-grid" onSubmit={e => { e.preventDefault(); reverseMutation.mutate(); }}>
            <FormField label={labels.reason}><input required minLength={3} value={reverseReason} onChange={e => setReverseReason(e.target.value)} /></FormField>
            <Button type="submit" disabled={reverseMutation.isPending}>{labels.reverse}</Button>
            <Button type="button" className="secondary" onClick={() => setReverseTarget(null)}>{labels.cancel}</Button>
          </form>
        )}
      </section>

      <section className="private-panel" style={{ display: 'grid', gap: 8 }}>
        <h3>Normalize Bakım & Lastik Özeti (MAINT/MAINTENANCE + TYRE/TIRE)</h3>
        {!maintQuery.data?.length && <p className="fc-empty-inline">{labels.emptyRecords}</p>}
        {maintQuery.data?.map(m => (
          <div key={m.currency} style={{ display: 'flex', flexWrap: 'wrap', gap: 16, fontSize: 13 }}>
            <strong>{m.currency}</strong>
            <span>Bakım: <strong>{formatMoney(m.maintenanceTotal, m.currency, locale)}</strong></span>
            <span>Lastik: <strong>{formatMoney(m.tireTotal, m.currency, locale)}</strong></span>
            <span className="fc-muted">({m.entryCount} kayıt)</span>
          </div>
        ))}
      </section>
    </div>
  );
}

export function FleetCashFlowSection({
  ctx,
  userId,
  filters,
}: {
  ctx: FinanceContext;
  userId: string;
  filters: FinanceFilterState;
}) {
  const request = useWorkspaceRequest();
  const { labels, locale, tr } = useFinanceCenterCopy();

  const cf = useQuery({
    queryKey: ['private', userId, 'fc', ctx.organizationId, 'cash-flow', filters],
    queryFn: ({ signal }) =>
      request(`/finance/fleet/cash-flow?${buildQs(filters)}`, cashFlowResponseSchema, {
        organizationId: ctx.organizationId,
        signal,
      }),
  });

  if (cf.isPending) return <p className="private-panel">{labels.loading}</p>;
  if (cf.error) return <p className="private-panel" role="alert">{cf.error.message}</p>;
  const d = cf.data;

  return (
    <div className="fc-root">
      <p className="fc-notice fc-notice-info">{labels.cashDisclaimer}</p>
      {((d.undatedHistoricalCashCollected && Number(d.undatedHistoricalCashCollected) > 0) ||
        (d.undatedHistoricalCashPaid && Number(d.undatedHistoricalCashPaid) > 0) ||
        (d.undatedHistoricalByCurrency && d.undatedHistoricalByCurrency.length > 0)) && (
        <div className="fc-notice" role="status">
          Ödeme tarihi bilinmeyen geçmiş fatura ödemeleri uydurulmadı ve bugünün kuruyla çevrilmedi:
          {d.undatedHistoricalCashCollected && Number(d.undatedHistoricalCashCollected) > 0 ? ` Tahsilat ${formatMoney(d.undatedHistoricalCashCollected, d.currency, locale)}` : ''}
          {d.undatedHistoricalCashPaid && Number(d.undatedHistoricalCashPaid) > 0 ? ` · Ödeme ${formatMoney(d.undatedHistoricalCashPaid, d.currency, locale)}` : ''}
          {d.undatedHistoricalByCurrency && d.undatedHistoricalByCurrency.length > 0
            ? ` · Kaynak para birimi: ${d.undatedHistoricalByCurrency.map(b => `${b.direction} ${formatMoney(b.amount, b.currency, locale)}`).join(', ')}`
            : ''}
          {d.unresolvedHistoricalCount && d.unresolvedHistoricalCount > 0 ? ` (${d.unresolvedHistoricalCount} kayıt)` : ''}
        </div>
      )}
      {d.missingDueDateCount !== undefined && d.missingDueDateCount > 0 && (
        <div className="fc-notice" role="status">
          {labels.missingDueDateNotice} <strong>{d.missingDueDateCount}</strong>
        </div>
      )}
      <div className="fc-kpi-grid">
        <KpiMetricCard label={labels.cashIn} value={formatMoney(d.totalCollected, d.currency, locale)} tone="success" />
        <KpiMetricCard label={labels.cashOut} value={formatMoney(d.totalPaid, d.currency, locale)} tone="danger" />
        <KpiMetricCard label={tr('Net Nakit Akışı', 'Net Cash Flow', 'Netto-Cashflow')} value={formatMoney(d.netCashFlow, d.currency, locale)} tone={Number(d.netCashFlow) >= 0 ? 'success' : 'danger'} />
        <KpiMetricCard
          label={tr('30 Gün Projeksiyon', '30-Day Projection', '30-Tage-Prognose')}
          value={formatMoney(d.projected30DayNet, d.currency, locale)}
          sub={`${tr('Beklenen', 'Expected', 'Erwartet')}: ${formatMoney(d.expectedInflowNext30Days, d.currency, locale)} · ${tr('Planlı Ödeme', 'Scheduled', 'Geplant')}: ${formatMoney(d.scheduledOutflowNext30Days, d.currency, locale)}`}
          tone={Number(d.projected30DayNet) >= 0 ? 'info' : 'danger'}
        />
      </div>

      <div className="fc-grid-2">
        <AgingDistributionBar title={tr('Alacak Yaşlandırması (Receivable Aging)', 'Receivable Aging', 'Forderungsalterung')} aging={d.receivableAging} currency={d.currency} locale={locale} />
        <AgingDistributionBar title={tr('Borç Yaşlandırması (Payable Aging)', 'Payable Aging', 'Verbindlichkeitsalterung')} aging={d.payableAging} currency={d.currency} locale={locale} />
      </div>

      <DualBarChart
        title={tr('Aylık Nakit Giriş / Çıkış', 'Monthly Cash In / Out', 'Monatliche Ein- / Auszahlungen')}
        currency={d.currency}
        locale={locale}
        seriesA={{
          label: labels.cashIn,
          colorVar: 'var(--fos-success)',
          values: d.monthlySeries.map(m => ({ key: m.period, value: Number(m.cashIn) })),
        }}
        seriesB={{
          label: labels.cashOut,
          colorVar: 'var(--fos-danger)',
          values: d.monthlySeries.map(m => ({ key: m.period, value: Number(m.cashOut) })),
        }}
      />

      <section className="private-panel" style={{ display: 'grid', gap: 8 }}>
        <h3>{tr('Vadesi Geçmiş Alacak & Borç Uyarıları', 'Overdue Receivables & Payables', 'Überfällige Forderungen & Verbindlichkeiten')}</h3>
        {d.overdueItems.length === 0 ? (
          <p className="fc-empty-inline">{tr('Vadesi geçmiş kayıt yok.', 'No overdue items.', 'Keine überfälligen Einträge.')}</p>
        ) : (
          <div className="fc-table-wrap">
            <table className="fc-table">
              <thead>
                <tr>
                  <th>{tr('Yön', 'Direction', 'Richtung')}</th>
                  <th>{tr('Referans', 'Reference', 'Referenz')}</th>
                  <th>{tr('Karşı Taraf', 'Counterparty', 'Gegenpartei')}</th>
                  <th>{tr('Vade', 'Due', 'Fällig')}</th>
                  <th className="fc-num">{tr('Gecikme', 'Overdue', 'Verzug')}</th>
                  <th className="fc-num">{tr('Kalan', 'Outstanding', 'Offen')}</th>
                </tr>
              </thead>
              <tbody>
                {d.overdueItems.map(o => (
                  <tr key={o.id}>
                    <td><StatusBadge tone={o.direction === 'RECEIVABLE' ? 'warning' : 'danger'}>{o.direction}</StatusBadge></td>
                    <td><strong>{o.reference}</strong></td>
                    <td>{o.counterparty}</td>
                    <td>{o.dueOn}</td>
                    <td className="fc-num">{o.daysOverdue} gün</td>
                    <td className="fc-num"><strong>{formatMoney(o.outstanding, o.currency, locale)}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
