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
  const { labels, locale, tr } = useFinanceCenterCopy();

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
        <KpiMetricCard label={labels.totalSpending} value={formatMoney(d.actualSpending, d.currency, locale)} sub={`${d.invoicedShipmentCount}/${d.shipmentCount} ${tr('faturalı gönderi', 'invoiced shipments', 'fakturierte Sendungen')} (${d.taxBasis})`} tone="info" />
        <KpiMetricCard label={labels.committedSpending} value={formatMoney(d.committedSpending, d.currency, locale)} sub={`${d.committedShipmentCount ?? 0} ${tr('onaylı / faturasız kayıt', 'confirmed / uninvoiced', 'bestätigt / unberechnet')}`} tone="warning" badge="COMMITTED" />
        <KpiMetricCard label={labels.totalExposure} value={formatMoney(d.totalExposure, d.currency, locale)} sub={d.projectedVariance ? `${tr('Bütçe farkı', 'Budget delta', 'Budgetdifferenz')}: ${formatMoney(d.projectedVariance, d.currency, locale)}` : undefined} tone="neutral" />
        {d.plannedOpportunityTotal !== undefined && Number(d.plannedOpportunityTotal) > 0 && (
          <KpiMetricCard label={labels.plannedOpportunity} value={formatMoney(d.plannedOpportunityTotal, d.currency, locale)} sub={`${d.plannedShipmentCount ?? 0} ${tr('rezervasyonsuz ilan (taahhüt değil)', 'unbooked listings (not committed)', 'ungebuchte Inserate (keine Verpflichtung)')}`} tone="neutral" badge="PLANNED" />
        )}
        <KpiMetricCard label={labels.monthlyBudget} value={d.monthlyBudgetTotal ? formatMoney(d.monthlyBudgetTotal, d.currency, locale) : labels.unavailable} sub={d.budgetUtilizationPct ? `${tr('Fiili kullanım', 'Actual utilization', 'Ist-Auslastung')}: %${d.budgetUtilizationPct}` : tr('Aktif bütçe yok', 'No active budget', 'Kein aktives Budget')} tone="neutral" />
        <KpiMetricCard label={labels.budgetVariance} value={d.budgetVariance ? formatMoney(d.budgetVariance, d.currency, locale) : '—'} tone={d.budgetVariance && Number(d.budgetVariance) > 0 ? 'danger' : 'success'} />
        <KpiMetricCard label={labels.costPerShipment} value={formatMoney(d.costPerShipment, d.currency, locale)} sub={`${tr('Ton', 'Tonne', 'Tonne')}: ${formatMoney(d.costPerTonne, d.currency, locale)} · ${tr('Palet', 'Pallet', 'Palette')}: ${formatMoney(d.costPerPallet, d.currency, locale)}`} />
        <KpiMetricCard label={labels.verifiedSavings} value={formatMoney(d.verifiedSavings, d.currency, locale)} sub={`${tr('Tahmini (ayrı)', 'Estimated (separate)', 'Geschätzt (getrennt)')}: ${formatMoney(d.estimatedSavings, d.currency, locale)}`} tone="success" />
        <KpiMetricCard label={labels.coverage} value={d.coverageRatio ? `${(Number(d.coverageRatio) * 100).toFixed(1)}%` : '0%'} sub={`${d.invoicedShipmentCount}/${d.shipmentCount} ${tr('faturalı gönderi', 'invoiced shipments', 'fakturierte Sendungen')}`} badge={d.coverageStatus} tone={d.coverageStatus === 'FULL' ? 'success' : 'warning'} />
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
  const { labels, locale, tr } = useFinanceCenterCopy();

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
      <h3>{tr('Taşıyıcı Harcama ve Fiyat Kıyaslaması', 'Carrier Spend & Price Comparison', 'Frachtführer-Ausgaben & Preisvergleich')}</h3>
      <div className="fc-notice fc-notice-info">{labels.shipperPrivacy}</div>
      {carriers.isPending && <p>{labels.loading}</p>}
      {carriers.error && <p role="alert">{carriers.error.message}</p>}
      {!carriers.isPending && !carriers.data?.length && <p className="fc-empty-inline">{labels.emptyRecords}</p>}
      {carriers.data && carriers.data.length > 0 && (
        <div className="fc-table-wrap">
          <table className="fc-table">
            <thead>
              <tr>
                <th>{tr('Taşıyıcı', 'Carrier', 'Frachtführer')}</th>
                <th className="fc-num">{tr('Gönderi', 'Shipments', 'Sendungen')}</th>
                <th className="fc-num">{tr('Anlaşılan', 'Agreed', 'Vereinbart')}</th>
                <th className="fc-num">{tr('Faturalanan', 'Invoiced', 'Fakturiert')}</th>
                <th className="fc-num">{tr('Fark', 'Variance', 'Abweichung')}</th>
                <th className="fc-num">{tr('Ort./Gönderi', 'Avg/Shipment', 'Ø/Sendung')}</th>
                <th className="fc-num">{tr('Ort./Ton', 'Avg/Tonne', 'Ø/Tonne')}</th>
                <th className="fc-num">{tr('Uyuşmazlık', 'Disputes', 'Streitfälle')}</th>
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
  const client = useQueryClient();
  const { labels, locale, tr } = useFinanceCenterCopy();
  const [carrierFilter, setCarrierFilter] = useState('');
  const [corridorFilter, setCorridorFilter] = useState('');
  const [cursor, setCursor] = useState<string | undefined>(undefined);
  const [linkingId, setLinkingId] = useState<string | null>(null);
  const [linkFreightId, setLinkFreightId] = useState('');
  const [linkInvoiceId, setLinkInvoiceId] = useState('');
  const [linkAgreed, setLinkAgreed] = useState('');
  const [linkCarrier, setLinkCarrier] = useState('');
  const [linkCorrType, setLinkCorrType] = useState<'' | 'CREDIT_NOTE' | 'REPLACEMENT_INVOICE'>('');
  const [linkCorrInvId, setLinkCorrInvId] = useState('');
  const [linkMsg, setLinkMsg] = useState<string | null>(null);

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

  const upsertMut = useMutation({
    mutationFn: () =>
      request('/finance/shipper/shipments', z.object({ id: z.string(), status: z.string() }), {
        organizationId: ctx.organizationId,
        method: 'POST',
        body: {
          requestKey: crypto.randomUUID(),
          freightId: linkFreightId,
          ...(linkInvoiceId.trim() ? { invoiceId: linkInvoiceId.trim() } : {}),
          ...(linkCarrier.trim() ? { carrierName: linkCarrier.trim() } : {}),
          ...(linkAgreed.trim() ? { agreedAmount: linkAgreed.trim() } : {}),
          currency: filters.currency,
          taxBasis: filters.taxBasis,
        },
      }),
    onSuccess: async () => {
      setLinkMsg(tr('Gönderi maliyeti ve fatura bağlantısı kaydedildi.', 'Shipment cost and invoice link saved.', 'Sendungskosten und Rechnungsverknüpfung gespeichert.'));
      setLinkingId(null);
      await client.invalidateQueries({ queryKey: ['private', userId, 'fc', ctx.organizationId] });
    },
  });

  const reconcileMut = useMutation({
    mutationFn: (id: string) =>
      request(`/finance/shipper/shipments/${id}/reconcile`, z.object({ id: z.string(), status: z.string() }), {
        organizationId: ctx.organizationId,
        method: 'POST',
        body: {
          invoiceId: linkInvoiceId.trim(),
          ...(linkCorrType && linkCorrInvId.trim()
            ? { correctionType: linkCorrType, correctionInvoiceId: linkCorrInvId.trim() }
            : {}),
        },
      }),
    onSuccess: async () => {
      setLinkMsg(tr('Gönderi maliyeti mutabakatla kapatıldı.', 'Shipment cost reconciled.', 'Sendungskosten abgestimmt.'));
      setLinkingId(null);
      await client.invalidateQueries({ queryKey: ['private', userId, 'fc', ctx.organizationId] });
    },
  });

  return (
    <section className="private-panel fc-root">
      <div className="fc-chart-header">
        <h3>{tr('Gönderi Maliyetleri & Fatura Farkları', 'Shipment Costs & Invoice Variances', 'Sendungskosten & Rechnungsabweichungen')}</h3>
        <div className="private-actions">
          <input placeholder={tr('Taşıyıcı…', 'Carrier…', 'Frachtführer…')} value={carrierFilter} onChange={e => { setCarrierFilter(e.target.value); setCursor(undefined); }} />
          <input placeholder={tr('Koridor…', 'Corridor…', 'Korridor…')} value={corridorFilter} onChange={e => { setCorridorFilter(e.target.value); setCursor(undefined); }} />
        </div>
      </div>
      <div className="fc-notice fc-notice-info">{labels.goodsValueNote}</div>
      {linkMsg && <p className="fc-notice fc-notice-info" role="status">{linkMsg}</p>}
      {(upsertMut.error || reconcileMut.error) && (
        <p role="alert">{(upsertMut.error ?? reconcileMut.error)?.message}</p>
      )}
      {shipments.isPending && <p>{labels.loading}</p>}
      {shipments.error && <p role="alert">{shipments.error.message}</p>}
      {!shipments.isPending && !shipments.data?.items.length && <p className="fc-empty-inline">{labels.emptyRecords}</p>}
      {shipments.data && shipments.data.items.length > 0 && (
        <div className="fc-table-wrap">
          <table className="fc-table">
            <thead>
              <tr>
                <th>{tr('Tarih', 'Date', 'Datum')}</th>
                <th>{tr('Koridor', 'Corridor', 'Korridor')}</th>
                <th>{tr('Taşıyıcı', 'Carrier', 'Frachtführer')}</th>
                <th className="fc-num">{tr('Anlaşılan', 'Agreed', 'Vereinbart')}</th>
                <th className="fc-num">{tr('Faturalanan', 'Invoiced', 'Fakturiert')}</th>
                <th className="fc-num">{tr('Fark', 'Variance', 'Abweichung')}</th>
                <th className="fc-num">{tr('Maliyet/Ton', 'Cost/Tonne', 'Kosten/Tonne')}</th>
                <th className="fc-num">{tr('Marj', 'Margin', 'Marge')}</th>
                <th>{labels.status}</th>
                {ctx.canWriteCost && <th>{labels.actions}</th>}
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
                  {ctx.canWriteCost && (
                    <td>
                      {s.status !== 'RECONCILED' && (
                        <Button
                          className="secondary"
                          type="button"
                          onClick={() => {
                            setLinkingId(linkingId === s.id ? null : s.id);
                            setLinkFreightId(s.freightId);
                            setLinkAgreed(s.agreedAmount);
                            setLinkCarrier(s.carrierName === 'Taşıyıcı atanmadı' ? '' : s.carrierName);
                            setLinkInvoiceId(s.invoiceId ?? '');
                            setLinkCorrType('');
                            setLinkCorrInvId('');
                          }}
                        >
                          {tr('Fatura Bağla', 'Link Invoice', 'Rechnung verknüpfen')}
                        </Button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {linkingId && ctx.canWriteCost && (
        <form
          className="private-panel fc-form-grid"
          style={{ marginTop: 10 }}
          onSubmit={e => { e.preventDefault(); upsertMut.mutate(); }}
        >
          <FormField label={tr('Taşıyıcı Adı', 'Carrier Name', 'Frachtführername')}>
            <input value={linkCarrier} onChange={e => setLinkCarrier(e.target.value)} />
          </FormField>
          <FormField label={tr('Anlaşılan Tutar', 'Agreed Amount', 'Vereinbarter Betrag')}>
            <input value={linkAgreed} onChange={e => setLinkAgreed(e.target.value)} />
          </FormField>
          <FormField label={tr('Fatura ID (DocumentInvoice)', 'Invoice ID', 'Rechnungs-ID')}>
            <input value={linkInvoiceId} onChange={e => setLinkInvoiceId(e.target.value)} placeholder="UUID" />
          </FormField>
          <FormField label={tr('Düzeltme Tipi', 'Correction Type', 'Korrekturart')}>
            <select value={linkCorrType} onChange={e => setLinkCorrType(e.target.value as typeof linkCorrType)}>
              <option value="">{tr('Yok', 'None', 'Keine')}</option>
              <option value="CREDIT_NOTE">CREDIT_NOTE</option>
              <option value="REPLACEMENT_INVOICE">REPLACEMENT_INVOICE</option>
            </select>
          </FormField>
          {linkCorrType && (
            <FormField label={tr('Düzeltme Faturası ID', 'Correction Invoice ID', 'Korrekturrechnungs-ID')}>
              <input value={linkCorrInvId} onChange={e => setLinkCorrInvId(e.target.value)} placeholder="UUID" />
            </FormField>
          )}
          <div className="private-actions">
            <Button type="submit" disabled={upsertMut.isPending}>{labels.save}</Button>
            {ctx.canCorrect && linkInvoiceId.trim() && (
              <Button className="secondary" type="button" disabled={reconcileMut.isPending} onClick={() => reconcileMut.mutate(linkingId)}>
                {tr('Mutabakatı Kapat', 'Reconcile', 'Abstimmen')}
              </Button>
            )}
            <Button className="secondary" type="button" onClick={() => setLinkingId(null)}>{labels.cancel}</Button>
          </div>
        </form>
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
  const { labels, locale, tr } = useFinanceCenterCopy();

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
      setFeedback(tr('Bütçe oluşturuldu.', 'Budget created.', 'Budget erstellt.'));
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
      setFeedback(tr('Bütçe güncellendi.', 'Budget updated.', 'Budget aktualisiert.'));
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
      setFeedback(tr('Bütçe arşivlendi.', 'Budget archived.', 'Budget archiviert.'));
      await client.invalidateQueries({ queryKey: ['private', userId, 'fc', ctx.organizationId] });
    },
  });

  return (
    <div className="fc-root">
      {feedback && <p className="fc-notice fc-notice-info" role="status">{feedback}</p>}
      {ctx.canWriteProfile && (
        <section className="private-panel" style={{ display: 'grid', gap: 10 }}>
          <h3>{tr('Yeni Bütçe Tanımı', 'New Budget', 'Neues Budget')}</h3>
          <form className="fc-form-grid" onSubmit={e => { e.preventDefault(); createMutation.mutate(); }}>
            <FormField label={tr('Kapsam', 'Scope', 'Bereich')}>
              <select value={scopeKind} onChange={e => setScopeKind(e.target.value as typeof scopeKind)}>
                <option value="SHIPPER_FREIGHT">{tr('Aylık Lojistik', 'Monthly Freight', 'Monatliche Fracht')}</option>
                <option value="CORRIDOR">{tr('Koridor Bazlı', 'Corridor', 'Korridor')}</option>
                <option value="CARRIER">{tr('Taşıyıcı Bazlı', 'Carrier', 'Frachtführer')}</option>
                <option value="CARRIER_OPEX">{tr('Filo Gider Bütçesi', 'Fleet OpEx', 'Flotten-OpEx')}</option>
              </select>
            </FormField>
            <FormField label={labels.period}><input type="month" required value={period} onChange={e => setPeriod(e.target.value)} /></FormField>
            {scopeKind === 'CORRIDOR' && (
              <FormField label={tr('Koridor', 'Corridor', 'Korridor')}><input required value={corridorKey} onChange={e => setCorridorKey(e.target.value)} placeholder="Istanbul → Berlin" /></FormField>
            )}
            {scopeKind === 'CARRIER' && (
              <FormField label={tr('Taşıyıcı Anahtarı', 'Carrier Key', 'Frachtführerschlüssel')}><input required value={carrierOrgKey} onChange={e => setCarrierOrgKey(e.target.value)} /></FormField>
            )}
            <FormField label={tr('Bütçe Tutarı', 'Budget Amount', 'Budgetbetrag')}><input required value={budgetAmount} onChange={e => setBudgetAmount(e.target.value)} placeholder="150000.00" /></FormField>
            <FormField label={tr('Uyarı Eşiği (%)', 'Alert Threshold (%)', 'Warnschwelle (%)')}><input type="number" min={1} max={200} value={threshold} onChange={e => setThreshold(e.target.value)} /></FormField>
            <Button type="submit" disabled={createMutation.isPending}>{labels.save}</Button>
          </form>
          {createMutation.error && <p role="alert">{createMutation.error.message}</p>}
        </section>
      )}

      <section className="private-panel" style={{ display: 'grid', gap: 10 }}>
        <h3>{tr('Aktif Bütçeler & Gerçekleşme', 'Active Budgets & Actuals', 'Aktive Budgets & Ist-Werte')}</h3>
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
                  Plan: <strong>{formatMoney(b.budgetAmount, b.currency, locale)}</strong> · {tr('Fiili', 'Actual', 'Ist')}: <strong>{formatMoney(b.actualAmount, b.currency, locale)}</strong>{b.committedAmount && Number(b.committedAmount) > 0 ? <> · {tr('Taahhüt', 'Committed', 'Gebunden')}: <strong>{formatMoney(b.committedAmount, b.currency, locale)}</strong></> : null} · {tr('Sapma', 'Variance', 'Abweichung')}: <strong>{formatMoney(b.varianceAmount, b.currency, locale)}</strong>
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
