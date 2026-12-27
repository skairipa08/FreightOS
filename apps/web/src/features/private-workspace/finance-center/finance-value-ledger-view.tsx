'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, ShieldCheck } from 'lucide-react';
import {
  monthlyRoiResponseSchema,
  valueLedgerCandidateSchema,
  valueLedgerEventViewSchema,
  type FinanceContext,
  type ValueLedgerCandidate,
} from '@freightos/contracts';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { StatusBadge } from '@/components/ui/feedback';
import { useWorkspaceRequest } from '../workspace-request';
import { DualBarChart, KpiMetricCard } from './finance-charts';
import { formatMoney, useFinanceCenterCopy } from './finance-center-copy';
import { downloadFinanceExport, type FinanceFilterState } from './finance-fleet-views';

export function ValueLedgerView({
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

  const [period, setPeriod] = useState(() => new Date().toISOString().slice(0, 7));
  const [feedback, setFeedback] = useState<string | null>(null);
  const [reverseId, setReverseId] = useState<string | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  const roiQuery = useQuery({
    queryKey: ['private', userId, 'fc', ctx.organizationId, 'vl-roi', period, filters.currency],
    queryFn: ({ signal }) =>
      request(`/finance/value-ledger/monthly-roi?period=${period}&currency=${filters.currency}`, monthlyRoiResponseSchema, {
        organizationId: ctx.organizationId,
        signal,
      }),
  });

  const eventsQuery = useQuery({
    queryKey: ['private', userId, 'fc', ctx.organizationId, 'vl-events', period, filters.currency],
    queryFn: ({ signal }) =>
      request(`/finance/value-ledger/events?period=${period}&currency=${filters.currency}&includeReversed=true`, valueLedgerEventViewSchema.array(), {
        organizationId: ctx.organizationId,
        signal,
      }),
  });

  const candidatesQuery = useQuery({
    queryKey: ['private', userId, 'fc', ctx.organizationId, 'vl-candidates', period],
    queryFn: ({ signal }) =>
      request(`/finance/value-ledger/candidates?period=${period}`, valueLedgerCandidateSchema.array(), {
        organizationId: ctx.organizationId,
        signal,
      }),
  });

  const recordMutation = useMutation({
    mutationFn: (c: ValueLedgerCandidate) =>
      request('/finance/value-ledger/events', valueLedgerEventViewSchema, {
        organizationId: ctx.organizationId,
        method: 'POST',
        body: {
          requestKey: crypto.randomUUID(),
          eventKind: c.eventKind,
          category: c.category,
          sourceKind: c.sourceKind,
          sourceId: c.sourceId,
          dedupeKey: c.dedupeKey,
          currency: c.currency,
          ...(c.baselineAmount ? { baselineAmount: c.baselineAmount } : {}),
          ...(c.actualOrSelectedAmount ? { actualOrSelectedAmount: c.actualOrSelectedAmount } : {}),
          ...(c.impactAmount ? { impactAmount: c.impactAmount } : {}),
          confidence: c.confidence,
          baselineSource: c.baselineSource,
          period: c.period,
          occurredOn: c.occurredOn,
          note: c.summary,
        },
      }),
    onSuccess: async () => {
      setFeedback(tr('Aday değer kaydı Value Ledger defterine eklendi.', 'Candidate added to Value Ledger.', 'Kandidat im Wertbuch erfasst.'));
      await client.invalidateQueries({ queryKey: ['private', userId, 'fc', ctx.organizationId] });
    },
  });

  const verifyMutation = useMutation({
    mutationFn: (id: string) =>
      request(`/finance/value-ledger/events/${id}/verify`, valueLedgerEventViewSchema, {
        organizationId: ctx.organizationId,
        method: 'POST',
        body: { note: tr('Yetkili finans doğrulaması tamamlandı.', 'Authorized financial verification completed.', 'Autorisierte Finanzprüfung abgeschlossen.') },
      }),
    onSuccess: async () => {
      setFeedback(tr('Kayıt VERIFIED durumuna yükseltildi.', 'Record promoted to VERIFIED.', 'Eintrag auf VERIFIED gesetzt.'));
      await client.invalidateQueries({ queryKey: ['private', userId, 'fc', ctx.organizationId] });
    },
  });

  const reverseMutation = useMutation({
    mutationFn: () => {
      if (!reverseId) throw new Error(tr('Kayıt seçilmedi', 'No record selected', 'Kein Eintrag ausgewählt'));
      return request(`/finance/value-ledger/events/${reverseId}/reversal`, valueLedgerEventViewSchema, {
        organizationId: ctx.organizationId,
        method: 'PATCH',
        body: { reason: reverseReason.trim() },
      });
    },
    onSuccess: async () => {
      setReverseId(null);
      setReverseReason('');
      setFeedback(tr('Değer kaydı terslendi.', 'Value event reversed.', 'Werteintrag storniert.'));
      await client.invalidateQueries({ queryKey: ['private', userId, 'fc', ctx.organizationId] });
    },
  });

  const roi = roiQuery.data;

  return (
    <div className="fc-root">
      <div className="fc-chart-header">
        <div className="private-actions">
          <FormField label={labels.period}>
            <input type="month" value={period} onChange={e => setPeriod(e.target.value)} />
          </FormField>
        </div>
        {ctx.canExport && (
          <div className="private-actions">
            <Button className="secondary" onClick={() => void downloadFinanceExport(`/finance/value-ledger/export?period=${period}&currency=${filters.currency}&format=xlsx`, ctx.organizationId, `freightos-value-ledger-${period}.xlsx`)}>
              <Download size={14} aria-hidden="true" /> {labels.exportXlsx}
            </Button>
            <Button className="secondary" onClick={() => void downloadFinanceExport(`/finance/value-ledger/export?period=${period}&currency=${filters.currency}&format=pdf`, ctx.organizationId, `freightos-value-ledger-${period}.pdf`)}>
              <Download size={14} aria-hidden="true" /> {labels.exportPdf}
            </Button>
          </div>
        )}
      </div>

      <div className="fc-notice fc-notice-info">{labels.verifiedVsEstimated}</div>
      {roi && roi.unconvertedCurrencies && roi.unconvertedCurrencies.length > 0 && (
        <div className="fc-notice" role="status">
          {tr(`Kur bulunamadığı için ${roi.currency} toplamına eklenmeyen para birimleri:`, `Currencies excluded from ${roi.currency} total due to missing FX:`, `Wegen fehlender Kurse aus ${roi.currency}-Summe ausgeschlossene Währungen:`)} {roi.unconvertedCurrencies.join(', ')}
        </div>
      )}
      {roi && roi.warnings.length > 0 && (
        <div className="fc-notice" role="status">{roi.warnings.join(' · ')}</div>
      )}
      {feedback && <p className="fc-notice fc-notice-info" role="status">{feedback}</p>}

      {roi && (
        <>
          <div className="fc-kpi-grid">
            <KpiMetricCard label={labels.verifiedSavings} value={formatMoney(roi.verifiedSavings, roi.currency, locale)} tone="success" badge="VERIFIED" />
            <KpiMetricCard label={labels.avoidedCosts} value={formatMoney(roi.avoidedCosts, roi.currency, locale)} tone="info" />
            <KpiMetricCard label={labels.platformFees} value={formatMoney(roi.platformFees, roi.currency, locale)} sub={`${tr('Kaynak', 'Source', 'Quelle')}: ${roi.platformFeeSource}`} tone="neutral" />
            <KpiMetricCard label={labels.netBenefit} value={formatMoney(roi.verifiedNetBenefit, roi.currency, locale)} tone={Number(roi.verifiedNetBenefit) >= 0 ? 'success' : 'danger'} />
            <KpiMetricCard
              label={labels.monthlyRoi}
              value={roi.roiStatus === 'CALCULATED' && roi.verifiedRoiPct ? `%${roi.verifiedRoiPct}` : 'N/A'}
              sub={
                roi.roiStatus === 'FX_UNAVAILABLE'
                  ? labels.fxUnavailableNotice
                  : roi.roiStatus === 'NO_PLATFORM_FEE'
                    ? labels.noPlatformFee
                    : `${tr('Oran', 'Ratio', 'Faktor')}: ${roi.verifiedRoiRatio}x`
              }
              tone={roi.roiStatus === 'CALCULATED' ? 'success' : 'warning'}
            />
            <KpiMetricCard
              label={labels.estimatedImpact}
              value={formatMoney(roi.estimatedImpact, roi.currency, locale)}
              sub={tr("Doğrulanmış ROI'ye dahil edilmez", 'Excluded from verified ROI', 'Nicht im verifizierten ROI enthalten')}
              tone="warning"
              badge="ESTIMATED"
            />
          </div>

          <DualBarChart
            title={tr('Aylık Doğrulanmış Tasarruf vs Tahmini Potansiyel Etki', 'Monthly Verified Savings vs Estimated Potential', 'Monatlich verifizierte Einsparungen vs. Potenzial')}
            currency={roi.currency}
            locale={locale}
            seriesA={{
              label: labels.verifiedSavings,
              colorVar: 'var(--fos-success)',
              values: roi.monthlySeries.map(m => ({ key: m.period, value: Number(m.verifiedSavings) })),
            }}
            seriesB={{
              label: labels.estimatedImpact,
              colorVar: 'var(--fos-warning)',
              values: roi.monthlySeries.map(m => ({ key: m.period, value: Number(m.estimatedImpact) })),
            }}
          />
          {roi.monthlySeries.some(m => m.roiStatus === 'FX_UNAVAILABLE') && (
            <div className="fc-notice" role="status">
              {labels.fxUnavailableNotice}{' '}
              ({roi.monthlySeries.filter(m => m.roiStatus === 'FX_UNAVAILABLE').map(m => `${m.period}: ${(m.unconvertedCurrencies ?? []).join('/')}`).join(' · ')})
            </div>
          )}
        </>
      )}

      <section className="private-panel" style={{ display: 'grid', gap: 10 }}>
        <h3>{tr('Karşı-olgusal Aday Kayıtlar (Gerçek Anlık Görüntüler)', 'Counterfactual Candidates (Real Snapshots)', 'Kontrafaktische Kandidaten (Echte Snapshots)')}</h3>
        {candidatesQuery.isPending && <p>{labels.loading}</p>}
        {!candidatesQuery.isPending && !candidatesQuery.data?.length && <p className="fc-empty-inline">{labels.emptyRecords}</p>}
        {candidatesQuery.data && candidatesQuery.data.length > 0 && (
          <div className="fc-table-wrap">
            <table className="fc-table">
              <thead>
                <tr>
                  <th>{tr('Özet', 'Summary', 'Zusammenfassung')}</th>
                  <th>{tr('Kategori', 'Category', 'Kategorie')}</th>
                  <th>{tr('Kaynak', 'Source', 'Quelle')}</th>
                  <th>{tr('Güven', 'Confidence', 'Vertrauen')}</th>
                  <th className="fc-num">{tr('Etki', 'Impact', 'Effekt')}</th>
                  <th>{labels.actions}</th>
                </tr>
              </thead>
              <tbody>
                {candidatesQuery.data.map(c => (
                  <tr key={c.dedupeKey}>
                    <td><strong>{c.summary}</strong><div className="fc-muted">{c.occurredOn}</div></td>
                    <td>{c.category}</td>
                    <td>{c.sourceKind}</td>
                    <td><StatusBadge tone={c.confidence === 'VERIFIED' ? 'success' : 'warning'}>{c.confidence}</StatusBadge></td>
                    <td className="fc-num"><strong>{formatMoney(c.impactAmount, c.currency, locale)}</strong></td>
                    <td>
                      {c.alreadyRecorded ? (
                        <StatusBadge tone="neutral">{tr('KAYITLI', 'RECORDED', 'ERFASST')}</StatusBadge>
                      ) : ctx.canCorrect ? (
                        <Button className="secondary" type="button" disabled={recordMutation.isPending} onClick={() => recordMutation.mutate(c)}>
                          {labels.recordCandidate}
                        </Button>
                      ) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="private-panel" style={{ display: 'grid', gap: 10 }}>
        <h3>{tr('Value Ledger Kayıtları', 'Value Ledger Events', 'Wertbuch-Einträge')}</h3>
        {eventsQuery.isPending && <p>{labels.loading}</p>}
        {!eventsQuery.isPending && !eventsQuery.data?.length && <p className="fc-empty-inline">{labels.emptyRecords}</p>}
        {eventsQuery.data && eventsQuery.data.length > 0 && (
          <div className="fc-table-wrap">
            <table className="fc-table">
              <thead>
                <tr>
                  <th>{tr('Tarih', 'Date', 'Datum')}</th>
                  <th>{tr('Tür / Kategori', 'Type / Category', 'Typ / Kategorie')}</th>
                  <th>{tr('Güven', 'Confidence', 'Vertrauen')}</th>
                  <th className="fc-num">{tr('Baz', 'Baseline', 'Basis')}</th>
                  <th className="fc-num">{tr('Seçili', 'Actual', 'Ist')}</th>
                  <th className="fc-num">{tr('Etki', 'Impact', 'Effekt')}</th>
                  <th>{labels.status}</th>
                  <th>{labels.actions}</th>
                </tr>
              </thead>
              <tbody>
                {eventsQuery.data.map(ev => (
                  <tr key={ev.id}>
                    <td>{ev.occurredOn}</td>
                    <td><strong>{ev.category}</strong><div className="fc-muted">{ev.eventKind}</div></td>
                    <td><StatusBadge tone={ev.confidence === 'VERIFIED' ? 'success' : 'warning'}>{ev.confidence}</StatusBadge></td>
                    <td className="fc-num">{formatMoney(ev.baselineAmount, ev.currency, locale)}</td>
                    <td className="fc-num">{formatMoney(ev.actualOrSelectedAmount, ev.currency, locale)}</td>
                    <td className="fc-num"><strong>{formatMoney(ev.impactAmount, ev.currency, locale)}</strong></td>
                    <td><StatusBadge tone={ev.reversedAt ? 'neutral' : ev.verifiedAt ? 'success' : 'info'}>{ev.reversedAt ? tr('TERSLENDİ', 'REVERSED', 'STORNIERT') : ev.verifiedAt ? tr('DOĞRULANDI', 'VERIFIED', 'VERIFIZIERT') : tr('TASLAK', 'DRAFT', 'ENTWURF')}</StatusBadge></td>
                    <td className="private-actions">
                      {ctx.canCorrect && !ev.reversedAt && ev.confidence !== 'VERIFIED' && (
                        <Button className="secondary" type="button" onClick={() => verifyMutation.mutate(ev.id)}>
                          <ShieldCheck size={14} aria-hidden="true" /> {labels.verify}
                        </Button>
                      )}
                      {ctx.canCorrect && !ev.reversedAt && (
                        <Button className="secondary" type="button" onClick={() => setReverseId(ev.id)}>{labels.reverse}</Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {reverseId && ctx.canCorrect && (
          <form className="fc-form-grid" onSubmit={e => { e.preventDefault(); reverseMutation.mutate(); }}>
            <FormField label={labels.reason}><input required minLength={3} value={reverseReason} onChange={e => setReverseReason(e.target.value)} /></FormField>
            <Button type="submit" disabled={reverseMutation.isPending}>{labels.reverse}</Button>
            <Button type="button" className="secondary" onClick={() => setReverseId(null)}>{labels.cancel}</Button>
          </form>
        )}
      </section>
    </div>
  );
}
