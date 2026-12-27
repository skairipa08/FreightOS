'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { z } from 'zod';
import {
  budgetViewSchema,
  shipperCarrierComparisonRowSchema,
  shipperOverviewResponseSchema,
  shipperShipmentRowSchema,
  type FinanceContext,
} from '@freightos/contracts';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { StatusBadge } from '@/components/ui/feedback';
import { useWorkspaceRequest } from '../workspace-request';
import { DualBarChart, InsightsPanel, KpiMetricCard } from './finance-charts';
import { formatMoney, useFinanceCenterCopy } from './finance-center-copy';
import { downloadFinanceExport, type FinanceFilterState } from './finance-fleet-views';

function qs(f: FinanceFilterState, extra?: Record<string, string | undefined>) {
  const sp = new URLSearchParams();
  if (f.from) sp.set('from', f.from);
  if (f.to) sp.set('to', f.to);
  if (f.currency) sp.set('currency', f.currency);
  sp.set('taxBasis', f.taxBasis);
  for (const [k, v] of Object.entries(extra ?? {})) if (v) sp.set(k, v);
  return sp.toString();
}

const shipmentPageSchema = z.object({
  currency: z.string(),
  taxBasis: z.string(),
  total: z.number(),
  nextCursor: z.string().nullable(),
  warnings: z.array(z.string()),
  items: z.array(shipperShipmentRowSchema),
});

export function ShipperOverviewSection({
  ctx,
  userId,
  filters,
}: {
  ctx: FinanceContext;
  userId: string;
  filters: FinanceFilterState;
}) {
  const request = useWorkspaceRequest();
  const { labels, locale } = useFinanceCenterCopy();

  const overview = useQuery({
    queryKey: ['private', userId, 'fc', ctx.organizationId, 'shipper-overview', filters],
    queryFn: ({ signal }) =>
      request(`/finance/shipper/overview?${qs(filters)}`, shipperOverviewResponseSchema, {
        organizationId: ctx.organizationId,
        signal,
      }),
  });

  if (overview.isPending) return <p className="private-panel">{labels.loading}</p>;
  if (overview.error) return <p className="private-panel" role="alert">{overview.error.message}</p>;
  const d = overview.data;

  return (
    <div className="fc-root">
      <div className="fc-notice fc-notice-info">{labels.shipperPrivacy}</div>
      <div className="fc-notice" role="status">{labels.uninvSepNotice}</div>
      {d.excludedRowCount !== undefined && d.excludedRowCount > 0 && (
        <div className="fc-notice" role="status">
          {labels.excludedRowsNotice} <strong>{d.excludedRowCount}</strong>
        </div>
      )}
      {d.warnings.length > 0 && (
        <div className="fc-notice" role="status">{d.warnings.join(' · ')}</div>
      )}
      <div className="fc-kpi-grid">
        <KpiMetricCard label={labels.totalSpending} value={formatMoney(d.actualSpending, d.currency, locale)} sub={`${d.invoicedShipmentCount}/${d.shipmentCount} faturalı gönderi (${d.taxBasis})`} tone="info" />
        <KpiMetricCard label={labels.committedSpending} value={formatMoney(d.committedSpending, d.currency, locale)} sub={`${d.committedShipmentCount ?? 0} onaylı / faturasız kayıt`} tone="warning" badge="COMMITTED" />
        <KpiMetricCard label={labels.totalExposure} value={formatMoney(d.totalExposure, d.currency, locale)} sub={d.projectedVariance ? `Bütçe farkı: ${formatMoney(d.projectedVariance, d.currency, locale)}` : undefined} tone="neutral" />
        {d.plannedOpportunityTotal !== undefined && Number(d.plannedOpportunityTotal) > 0 && (
          <KpiMetricCard label={labels.plannedOpportunity} value={formatMoney(d.plannedOpportunityTotal, d.currency, locale)} sub={`${d.plannedShipmentCount ?? 0} rezervasyonsuz ilan (taahhüt değil)`} tone="neutral" badge="PLANNED" />
        )}
        <KpiMetricCard label={labels.monthlyBudget} value={d.monthlyBudgetTotal ? formatMoney(d.monthlyBudgetTotal, d.currency, locale) : labels.unavailable} sub={d.budgetUtilizationPct ? `Fiili kullanım: %${d.budgetUtilizationPct}` : 'Aktif bütçe yok'} tone="neutral" />
        <KpiMetricCard label={labels.budgetVariance} value={d.budgetVariance ? formatMoney(d.budgetVariance, d.currency, locale) : '—'} tone={d.budgetVariance && Number(d.budgetVariance) > 0 ? 'danger' : 'success'} />
        <KpiMetricCard label={labels.costPerShipment} value={formatMoney(d.costPerShipment, d.currency, locale)} sub={`Ton: ${formatMoney(d.costPerTonne, d.currency, locale)} · Palet: ${formatMoney(d.costPerPallet, d.currency, locale)}`} />
        <KpiMetricCard label={labels.verifiedSavings} value={formatMoney(d.verifiedSavings, d.currency, locale)} sub={`Tahmini (ayrı): ${formatMoney(d.estimatedSavings, d.currency, locale)}`} tone="success" />
        <KpiMetricCard label={labels.coverage} value={d.coverageRatio ? `${(Number(d.coverageRatio) * 100).toFixed(1)}%` : '0%'} sub={`${d.invoicedShipmentCount}/${d.shipmentCount} faturalı gönderi`} badge={d.coverageStatus} tone={d.coverageStatus === 'FULL' ? 'success' : 'warning'} />
      </div>

      <DualBarChart
        title={labels.actualVsBudgetChart}
        currency={d.currency}
        locale={locale}
        seriesA={{
          label: labels.totalSpending,
          colorVar: 'var(--fos-accent-fill)',
          values: d.monthlyTrend.map(m => ({ key: m.period, value: Number(m.spending) })),
        }}
        seriesB={{
          label: labels.monthlyBudget,
          colorVar: 'var(--fos-warning)',
          values: d.monthlyTrend.map(m => ({ key: m.period, value: Number(m.budget ?? 0) })),
        }}
      />

      {Number(d.committedSpending) > 0 && (
        <DualBarChart
          title={labels.exposureVsBudgetChart}
          currency={d.currency}
          locale={locale}
          seriesA={{
            label: labels.committedSpending,
            colorVar: 'var(--fos-warning)',
            values: d.monthlyTrend.map(m => ({ key: m.period, value: Number(m.committed ?? 0) })),
          }}
          seriesB={{
            label: labels.totalExposure,
            colorVar: 'var(--fos-accent-fill)',
            values: d.monthlyTrend.map(m => ({ key: m.period, value: Number(m.exposure ?? m.spending) })),
          }}
        />
      )}

      {ctx.canExport && (
        <div className="private-actions">
          <Button className="secondary" onClick={() => void downloadFinanceExport(`/finance/shipper/export?${qs(filters, { format: 'xlsx' })}`, ctx.organizationId, `freightos-shipper-${filters.from}.xlsx`)}>
            <Download size={14} aria-hidden="true" /> {labels.exportXlsx}
          </Button>
          <Button className="secondary" onClick={() => void downloadFinanceExport(`/finance/shipper/export?${qs(filters, { format: 'pdf' })}`, ctx.organizationId, `freightos-shipper-${filters.from}.pdf`)}>
            <Download size={14} aria-hidden="true" /> {labels.exportPdf}
          </Button>
        </div>
      )}

      <InsightsPanel title={labels.insights} insights={d.insights} locale={locale} />
    </div>
  );
}

export function ShipperCarriersSection({
  ctx,
  userId,
  filters,
}: {
  ctx: FinanceContext;
  userId: string;
  filters: FinanceFilterState;
}) {
  const request = useWorkspaceRequest();
  const { labels, locale } = useFinanceCenterCopy();

  const carriers = useQuery({
    queryKey: ['private', userId, 'fc', ctx.organizationId, 'shipper-carriers', filters],
    queryFn: ({ signal }) =>
      request(`/finance/shipper/carriers?${qs(filters)}`, shipperCarrierComparisonRowSchema.array(), {
        organizationId: ctx.organizationId,
        signal,
      }),
  });

  return (
    <section className="private-panel fc-root">
      <h3>Taşıyıcı Harcama ve Fiyat Kıyaslaması</h3>
      <div className="fc-notice fc-notice-info">{labels.shipperPrivacy}</div>
      {carriers.isPending && <p>{labels.loading}</p>}
      {carriers.error && <p role="alert">{carriers.error.message}</p>}
      {!carriers.isPending && !carriers.data?.length && <p className="fc-empty-inline">{labels.emptyRecords}</p>}
      {carriers.data && carriers.data.length > 0 && (
        <div className="fc-table-wrap">
          <table className="fc-table">
            <thead>
              <tr>
                <th>Taşıyıcı</th>
                <th className="fc-num">Gönderi</th>
                <th className="fc-num">Anlaşılan</th>
                <th className="fc-num">Faturalanan</th>
                <th className="fc-num">Fark</th>
                <th className="fc-num">Ort./Gönderi</th>
                <th className="fc-num">Ort./Ton</th>
                <th className="fc-num">Uyuşmazlık</th>
              </tr>
            </thead>
            <tbody>
              {carriers.data.map(c => (
                <tr key={c.carrierKey}>
                  <td>
                    <strong>{c.carrierName}</strong>
                    <div className="fc-muted">{c.corridors.slice(0, 3).join(', ')}</div>
                  </td>
                  <td className="fc-num">{c.shipmentCount}</td>
                  <td className="fc-num">{formatMoney(c.agreedTotal, c.currency, locale)}</td>
                  <td className="fc-num">{formatMoney(c.invoicedTotal, c.currency, locale)}</td>
                  <td className="fc-num">{formatMoney(c.discrepancyTotal, c.currency, locale)}</td>
                  <td className="fc-num">{formatMoney(c.avgCostPerShipment, c.currency, locale)}</td>
                  <td className="fc-num">{formatMoney(c.avgCostPerTonne, c.currency, locale)}</td>
                  <td className="fc-num"><StatusBadge tone={c.disputedCount > 0 ? 'danger' : 'success'}>{c.disputedCount}</StatusBadge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function ShipperShipmentsSection({
  ctx,
  userId,
  filters,
}: {
  ctx: FinanceContext;
  userId: string;
  filters: FinanceFilterState;
}) {
  const request = useWorkspaceRequest();
  const { labels, locale } = useFinanceCenterCopy();
  const [carrierFilter, setCarrierFilter] = useState('');
  const [corridorFilter, setCorridorFilter] = useState('');
  const [cursor, setCursor] = useState<string | undefined>(undefined);

  const shipments = useQuery({
    queryKey: ['private', userId, 'fc', ctx.organizationId, 'shipper-shipments', filters, carrierFilter, corridorFilter, cursor],
    queryFn: ({ signal }) =>
      request(
        `/finance/shipper/shipments?${qs(filters, {
          carrierName: carrierFilter.trim() || undefined,
          corridorKey: corridorFilter.trim() || undefined,
          cursor,
          limit: '50',
        })}`,
        shipmentPageSchema,
        { organizationId: ctx.organizationId, signal },
      ),
  });

  return (
    <section className="private-panel fc-root">
      <div className="fc-chart-header">
        <h3>Gönderi Maliyetleri & Fatura Farkları</h3>
        <div className="private-actions">
          <input placeholder="Taşıyıcı…" value={carrierFilter} onChange={e => { setCarrierFilter(e.target.value); setCursor(undefined); }} />
          <input placeholder="Koridor…" value={corridorFilter} onChange={e => { setCorridorFilter(e.target.value); setCursor(undefined); }} />
        </div>
      </div>
      <div className="fc-notice fc-notice-info">{labels.goodsValueNote}</div>
      {shipments.isPending && <p>{labels.loading}</p>}
      {shipments.error && <p role="alert">{shipments.error.message}</p>}
      {!shipments.isPending && !shipments.data?.items.length && <p className="fc-empty-inline">{labels.emptyRecords}</p>}
      {shipments.data && shipments.data.items.length > 0 && (
        <div className="fc-table-wrap">
          <table className="fc-table">
            <thead>
              <tr>
                <th>Tarih</th>
                <th>Koridor</th>
                <th>Taşıyıcı</th>
                <th className="fc-num">Anlaşılan</th>
                <th className="fc-num">Faturalanan</th>
                <th className="fc-num">Fark</th>
                <th className="fc-num">Maliyet/Ton</th>
                <th className="fc-num">Marj</th>
                <th>{labels.status}</th>
              </tr>
            </thead>
            <tbody>
              {shipments.data.items.map(s => (
                <tr key={s.id}>
                  <td>{s.pickupDate}</td>
                  <td><strong>{s.corridorKey}</strong></td>
                  <td>{s.carrierName}</td>
                  <td className="fc-num">{s.fxMissing ? <StatusBadge tone="warning">FX_MISSING</StatusBadge> : formatMoney(s.agreedAmount, s.currency, locale)}</td>
                  <td className="fc-num">{s.fxMissing ? <StatusBadge tone="warning">FX_MISSING</StatusBadge> : formatMoney(s.invoicedAmount, s.currency, locale)}</td>
                  <td className="fc-num">{s.fxMissing ? '—' : formatMoney(s.discrepancyAmount, s.currency, locale)}</td>
                  <td className="fc-num">{s.fxMissing ? '—' : formatMoney(s.costPerTonne, s.currency, locale)}</td>
                  <td className="fc-num">
                    {s.shipmentMarginStatus === 'AVAILABLE'
                      ? formatMoney(s.shipmentMargin, s.currency, locale)
                      : <StatusBadge tone="neutral">UNAVAILABLE</StatusBadge>}
                  </td>
                  <td><StatusBadge tone={s.status === 'DISPUTED' || s.costStatus === 'AMBIGUOUS_BOOKING' || s.costStatus === 'TAX_BASIS_MISMATCH' ? 'danger' : s.status === 'RECONCILED' ? 'success' : 'info'}>{s.costStatus && s.costStatus !== 'FULL' ? `${s.status} · ${s.costStatus}` : s.status}</StatusBadge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {shipments.data?.nextCursor && (
        <Button className="secondary" onClick={() => setCursor(shipments.data!.nextCursor!)}>{labels.loadMore}</Button>
      )}
    </section>
  );
}

export function ShipperBudgetsSection({
  ctx,
  userId,
  filters,
}: {
  ctx: FinanceContext;
  userId: string;
  filters: FinanceFilterState;
}) {
  const request = useWorkspaceRequest();
  const client = useQueryClient();
  const { labels, locale } = useFinanceCenterCopy();

  const [scopeKind, setScopeKind] = useState<'SHIPPER_FREIGHT' | 'CARRIER_OPEX' | 'CORRIDOR' | 'CARRIER'>('SHIPPER_FREIGHT');
  const [period, setPeriod] = useState(() => new Date().toISOString().slice(0, 7));
  const [corridorKey, setCorridorKey] = useState('');
  const [carrierOrgKey, setCarrierOrgKey] = useState('');
  const [budgetAmount, setBudgetAmount] = useState('');
  const [threshold, setThreshold] = useState('90');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editAmount, setEditAmount] = useState('');
  const [editThreshold, setEditThreshold] = useState('90');
  const [feedback, setFeedback] = useState<string | null>(null);

  const budgets = useQuery({
    queryKey: ['private', userId, 'fc', ctx.organizationId, 'budgets'],
    queryFn: ({ signal }) =>
      request('/finance/shipper/budgets', budgetViewSchema.array(), {
        organizationId: ctx.organizationId,
        signal,
      }),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      request('/finance/shipper/budgets', budgetViewSchema, {
        organizationId: ctx.organizationId,
        method: 'POST',
        body: {
          requestKey: crypto.randomUUID(),
          scopeKind,
          period,
          corridorKey: scopeKind === 'CORRIDOR' ? corridorKey.trim() : '',
          carrierOrgKey: scopeKind === 'CARRIER' ? carrierOrgKey.trim() : '',
          currency: filters.currency,
          taxBasis: filters.taxBasis,
          budgetAmount: budgetAmount.trim(),
          alertThresholdPct: Number(threshold) || 90,
        },
      }),
    onSuccess: async () => {
      setBudgetAmount('');
      setCorridorKey('');
      setCarrierOrgKey('');
      setFeedback('Bütçe oluşturuldu.');
      await client.invalidateQueries({ queryKey: ['private', userId, 'fc', ctx.organizationId] });
    },
  });

  const updateMutation = useMutation({
    mutationFn: (payload: { id: string; budgetAmount: string; alertThresholdPct: number }) =>
      request(`/finance/shipper/budgets/${payload.id}`, budgetViewSchema, {
        organizationId: ctx.organizationId,
        method: 'PATCH',
        body: { budgetAmount: payload.budgetAmount, alertThresholdPct: payload.alertThresholdPct },
      }),
    onSuccess: async () => {
      setEditingId(null);
      setFeedback('Bütçe güncellendi.');
      await client.invalidateQueries({ queryKey: ['private', userId, 'fc', ctx.organizationId] });
    },
  });

  const archiveMutation = useMutation({
    mutationFn: (id: string) =>
      request(`/finance/shipper/budgets/${id}`, budgetViewSchema, {
        organizationId: ctx.organizationId,
        method: 'PATCH',
        body: { archive: true },
      }),
    onSuccess: async () => {
      setFeedback('Bütçe arşivlendi.');
      await client.invalidateQueries({ queryKey: ['private', userId, 'fc', ctx.organizationId] });
    },
  });

  return (
    <div className="fc-root">
      {feedback && <p className="fc-notice fc-notice-info" role="status">{feedback}</p>}
      {ctx.canWriteProfile && (
        <section className="private-panel" style={{ display: 'grid', gap: 10 }}>
          <h3>Yeni Bütçe Tanımı</h3>
          <form className="fc-form-grid" onSubmit={e => { e.preventDefault(); createMutation.mutate(); }}>
            <FormField label="Kapsam">
              <select value={scopeKind} onChange={e => setScopeKind(e.target.value as typeof scopeKind)}>
                <option value="SHIPPER_FREIGHT">Aylık Lojistik</option>
                <option value="CORRIDOR">Koridor Bazlı</option>
                <option value="CARRIER">Taşıyıcı Bazlı</option>
                <option value="CARRIER_OPEX">Filo Gider Bütçesi</option>
              </select>
            </FormField>
            <FormField label={labels.period}><input type="month" required value={period} onChange={e => setPeriod(e.target.value)} /></FormField>
            {scopeKind === 'CORRIDOR' && (
              <FormField label="Koridor"><input required value={corridorKey} onChange={e => setCorridorKey(e.target.value)} placeholder="Istanbul → Berlin" /></FormField>
            )}
            {scopeKind === 'CARRIER' && (
              <FormField label="Taşıyıcı Anahtarı"><input required value={carrierOrgKey} onChange={e => setCarrierOrgKey(e.target.value)} /></FormField>
            )}
            <FormField label="Bütçe Tutarı"><input required value={budgetAmount} onChange={e => setBudgetAmount(e.target.value)} placeholder="150000.00" /></FormField>
            <FormField label="Uyarı Eşiği (%)"><input type="number" min={1} max={200} value={threshold} onChange={e => setThreshold(e.target.value)} /></FormField>
            <Button type="submit" disabled={createMutation.isPending}>{labels.save}</Button>
          </form>
          {createMutation.error && <p role="alert">{createMutation.error.message}</p>}
        </section>
      )}

      <section className="private-panel" style={{ display: 'grid', gap: 10 }}>
        <h3>Aktif Bütçeler & Gerçekleşme</h3>
        {budgets.isPending && <p>{labels.loading}</p>}
        {!budgets.isPending && !budgets.data?.length && <p className="fc-empty-inline">{labels.emptyRecords}</p>}
        {budgets.data?.map(b => {
          const pct = Math.min(100, Math.max(0, Number(b.utilizationPct ?? 0)));
          const tone = b.status === 'OVER_BUDGET' ? 'danger' : b.status === 'NEAR_LIMIT' ? 'warning' : b.status === 'UNDER_BUDGET' ? 'success' : 'neutral';
          return (
            <article key={b.id} className="fc-mobile-card" style={{ display: 'grid', gap: 6 }}>
              <div className="fc-aging-head">
                <strong>{b.period} · {b.scopeKind}{b.corridorKey ? ` (${b.corridorKey})` : ''}{b.carrierOrgKey ? ` (${b.carrierOrgKey})` : ''}</strong>
                <StatusBadge tone={tone}>{b.status}</StatusBadge>
              </div>
              <div className="fc-progress-track">
                <div className="fc-progress-fill" style={{ width: `${pct}%`, background: tone === 'danger' ? 'var(--fos-danger)' : tone === 'warning' ? 'var(--fos-warning)' : 'var(--fos-success)' }} />
              </div>
              <div className="fc-aging-head">
                <small>
                  Plan: <strong>{formatMoney(b.budgetAmount, b.currency, locale)}</strong> · Fiili: <strong>{formatMoney(b.actualAmount, b.currency, locale)}</strong>{b.committedAmount && Number(b.committedAmount) > 0 ? <> · Taahhüt: <strong>{formatMoney(b.committedAmount, b.currency, locale)}</strong></> : null} · Sapma: <strong>{formatMoney(b.varianceAmount, b.currency, locale)}</strong>
                </small>
                {ctx.canWriteProfile && (
                  <div className="private-actions">
                    <Button
                      className="secondary"
                      type="button"
                      onClick={() => {
                        setEditingId(editingId === b.id ? null : b.id);
                        setEditAmount(b.budgetAmount);
                        setEditThreshold(String(b.alertThresholdPct));
                      }}
                    >
                      {labels.editBudget}
                    </Button>
                    <Button className="secondary" type="button" onClick={() => archiveMutation.mutate(b.id)}>{labels.archive}</Button>
                  </div>
                )}
              </div>
              {editingId === b.id && ctx.canWriteProfile && (
                <form
                  className="fc-form-grid"
                  onSubmit={e => {
                    e.preventDefault();
                    updateMutation.mutate({
                      id: b.id,
                      budgetAmount: editAmount.trim(),
                      alertThresholdPct: Number(editThreshold) || 90,
                    });
                  }}
                >
                  <FormField label={labels.amount}><input required value={editAmount} onChange={e => setEditAmount(e.target.value)} /></FormField>
                  <FormField label="%"><input type="number" min={1} max={200} value={editThreshold} onChange={e => setEditThreshold(e.target.value)} /></FormField>
                  <Button type="submit" disabled={updateMutation.isPending}>{labels.save}</Button>
                  <Button className="secondary" type="button" onClick={() => setEditingId(null)}>{labels.cancel}</Button>
                </form>
              )}
            </article>
          );
        })}
      </section>
    </div>
  );
}
