'use client';

import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import {
  agingCurrencySummarySchema,
  complianceAlertViewSchema,
  customerProfitabilityRowSchema,
  fleetMaintenanceSummarySchema,
  receivableViewSchema,
  type ReceivableView,
} from '@freightos/contracts';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { useWorkspaceRequest } from './workspace-request';

type Tab = 'receivables' | 'profitability' | 'compliance' | 'fx';

const STATUS_TR: Record<string, string> = {
  OPEN: 'Açık',
  PARTIAL: 'Kısmi ödendi',
  PAID: 'Tahsil edildi',
  OVERDUE: 'Vadesi geçti',
  CANCELLED: 'İptal',
};

const SEVERITY_TR: Record<string, string> = {
  EXPIRED: 'Süresi doldu',
  CRITICAL: 'Kritik (≤7 gün)',
  WARNING: 'Yaklaşıyor (≤30 gün)',
  INFO: 'Bilgi',
};

export function ReceivablesWorkspace({
  organizationId,
  userId,
  role,
}: {
  organizationId: string;
  userId: string;
  role: string;
}) {
  const request = useWorkspaceRequest();
  const canWrite = role === 'OWNER' || role === 'ADMIN';
  const [tab, setTab] = useState<Tab>('receivables');
  const [feedback, setFeedback] = useState<string | null>(null);

  // Create receivable form state
  const [invoiceRef, setInvoiceRef] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('TRY');
  const [issuedOn, setIssuedOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [dueOn, setDueOn] = useState(() => new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10));

  // Payment form state
  const [payTarget, setPayTarget] = useState<ReceivableView | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payCurrency, setPayCurrency] = useState('TRY');
  const [payDate, setPayDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [fxRate, setFxRate] = useState('');
  const [fxRateDate, setFxRateDate] = useState('');
  const [fxSource, setFxSource] = useState('');

  const baseKey = ['private', userId, 'receivables', organizationId];

  const list = useQuery({
    queryKey: [...baseKey, 'list'],
    queryFn: ({ signal }) => request('/receivables', receivableViewSchema.array(), { organizationId, signal }),
  });

  const aging = useQuery({
    queryKey: [...baseKey, 'aging'],
    queryFn: ({ signal }) => request('/receivables/aging', agingCurrencySummarySchema.array(), { organizationId, signal }),
  });

  const profitability = useQuery({
    queryKey: [...baseKey, 'profitability'],
    enabled: tab === 'profitability',
    queryFn: ({ signal }) => request('/receivables/customer-profitability', customerProfitabilityRowSchema.array(), { organizationId, signal }),
  });

  const maintenance = useQuery({
    queryKey: [...baseKey, 'maintenance'],
    enabled: tab === 'compliance',
    queryFn: ({ signal }) => request('/receivables/fleet-maintenance', fleetMaintenanceSummarySchema.array(), { organizationId, signal }),
  });

  const alerts = useQuery({
    queryKey: [...baseKey, 'alerts'],
    enabled: tab === 'compliance',
    queryFn: ({ signal }) => request('/receivables/compliance-alerts', complianceAlertViewSchema.array(), { organizationId, signal }),
  });

  const createMutation = useMutation({
    mutationFn: () => request('/receivables', receivableViewSchema, {
      organizationId,
      method: 'POST',
      body: { invoiceRef: invoiceRef.trim(), customerName: customerName.trim(), amount: amount.trim(), currency, issuedOn, dueOn },
    }),
    onSuccess: async () => {
      setInvoiceRef('');
      setCustomerName('');
      setAmount('');
      setFeedback('Alacak kaydı oluşturuldu (gelir ve faaliyet giderinden ayrı tutulur).');
      await Promise.all([list.refetch(), aging.refetch()]);
    },
  });

  const paymentMutation = useMutation({
    mutationFn: () => {
      if (!payTarget) throw new Error('Alacak seçilmedi.');
      return request(`/receivables/${payTarget.id}/payments`, receivableViewSchema, {
        organizationId,
        method: 'POST',
        body: {
          idempotencyKey: crypto.randomUUID(),
          amount: payAmount.trim(),
          currency: payCurrency,
          paidOn: payDate,
          method: 'BANK_TRANSFER',
          ...(payCurrency !== payTarget.currency && fxRate
            ? { fxRate: fxRate.trim(), fxRateDate: fxRateDate || payDate, fxSource: fxSource.trim() || 'TCMB' }
            : {}),
        },
      });
    },
    onSuccess: async () => {
      setPayTarget(null);
      setPayAmount('');
      setFxRate('');
      setFxSource('');
      setFeedback('Tahsilat kaydedildi.');
      await Promise.all([list.refetch(), aging.refetch()]);
    },
  });

  const generateAlertsMutation = useMutation({
    mutationFn: () => request('/receivables/compliance-alerts/generate', z.object({ generated: z.number(), checked: z.number() }), {
      organizationId,
      method: 'POST',
    }),
    onSuccess: async res => {
      setFeedback(`${res.checked} kayıt tarandı, ${res.generated} yeni tekilleştirilmiş uyarı üretildi.`);
      await alerts.refetch();
    },
  });

  return (
    <div lang="tr" style={{ display: 'grid', gap: 16 }}>
      <nav className="finance-tabs" aria-label="Tahsilat ve Uyum">
        <Button className={tab === 'receivables' ? '' : 'secondary'} onClick={() => setTab('receivables')}>
          Alacaklar & Tahsilat
        </Button>
        <Button className={tab === 'profitability' ? '' : 'secondary'} onClick={() => setTab('profitability')}>
          Müşteri Kârlılığı
        </Button>
        <Button className={tab === 'compliance' ? '' : 'secondary'} onClick={() => setTab('compliance')}>
          Bakım / Lastik & Uyarılar
        </Button>
        <Button className={tab === 'fx' ? '' : 'secondary'} onClick={() => setTab('fx')}>
          Döviz / Kur Özeti
        </Button>
      </nav>

      {role === 'ACCOUNTANT' && (
        <p className="private-panel" role="status">
          Muhasebeci salt okuma / dışa aktarma yetkisi aktif. Kayıt değiştirme veya ödeme yürütme kapalıdır.
        </p>
      )}
      {feedback && <p className="private-panel" role="status">{feedback}</p>}

      {tab === 'receivables' && (
        <div style={{ display: 'grid', gap: 16 }}>
          <section className="private-panel" style={{ display: 'grid', gap: 10 }}>
            <h2>Yaşlandırma ve Beklenen Nakit Akışı (Para Birimine Göre Ayrı)</h2>
            {!aging.data?.length && <p>Henüz açık alacak bulunmuyor.</p>}
            <div style={{ display: 'grid', gap: 8 }}>
              {aging.data?.map(g => (
                <div key={g.currency} style={{ display: 'flex', flexWrap: 'wrap', gap: 16, fontSize: 13 }}>
                  <strong>{g.currency}</strong>
                  <span>Açık: <strong>{g.totalOutstanding}</strong></span>
                  <span>Vadesi Geçmiş: <strong>{g.totalOverdue}</strong></span>
                  <span>30 Gün Beklenen: <strong>{g.expectedNext30Days}</strong></span>
                  <span>1–30g: {g.d1_30}</span>
                  <span>31–60g: {g.d31_60}</span>
                  <span>61–90g: {g.d61_90}</span>
                  <span>90+g: {g.d90Plus}</span>
                </div>
              ))}
            </div>
          </section>

          {canWrite && (
            <section className="private-panel" style={{ display: 'grid', gap: 10 }}>
              <h2>Yeni Alacak / Fatura Kaydı</h2>
              <form
                onSubmit={e => { e.preventDefault(); createMutation.mutate(); }}
                style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}
              >
                <FormField label="Fatura No"><input required value={invoiceRef} onChange={e => setInvoiceRef(e.target.value)} placeholder="FTR-2026-001" /></FormField>
                <FormField label="Müşteri"><input required value={customerName} onChange={e => setCustomerName(e.target.value)} placeholder="Marmara Lojistik" /></FormField>
                <FormField label="Tutar"><input required value={amount} onChange={e => setAmount(e.target.value)} placeholder="25000.00" /></FormField>
                <FormField label="Para Birimi">
                  <select value={currency} onChange={e => setCurrency(e.target.value)}>
                    <option value="TRY">TRY</option>
                    <option value="EUR">EUR</option>
                    <option value="USD">USD</option>
                  </select>
                </FormField>
                <FormField label="Düzenleme"><input type="date" required value={issuedOn} onChange={e => setIssuedOn(e.target.value)} /></FormField>
                <FormField label="Vade"><input type="date" required value={dueOn} onChange={e => setDueOn(e.target.value)} /></FormField>
                <div style={{ display: 'flex', alignItems: 'flex-end' }}>
                  <Button type="submit" disabled={createMutation.isPending}>Alacak Ekle</Button>
                </div>
              </form>
              {createMutation.error && <p role="alert">{createMutation.error.message}</p>}
            </section>
          )}

          <section className="private-panel" style={{ display: 'grid', gap: 10 }}>
            <h2>Alacak Listesi</h2>
            {!list.data?.length && <p>Kayıtlı alacak yok.</p>}
            {list.data?.map(row => (
              <article key={row.id} style={{ borderTop: '1px solid rgba(148,163,184,0.2)', paddingTop: 10, display: 'grid', gap: 6 }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 }}>
                  <strong>{row.invoiceRef} · {row.customerName}</strong>
                  <span>{STATUS_TR[row.status] ?? row.status}{row.daysOverdue > 0 ? ` (${row.daysOverdue} gün)` : ''}</span>
                </div>
                <small>
                  Toplam: {row.amount} {row.currency} · Ödenen: {row.paidTotal} · Kalan: <strong>{row.outstanding} {row.currency}</strong> · Vade: {row.dueOn}
                </small>
                {canWrite && row.status !== 'PAID' && row.status !== 'CANCELLED' && (
                  <div>
                    <Button className="secondary" onClick={() => { setPayTarget(row); setPayAmount(row.outstanding); setPayCurrency(row.currency); }}>
                      Tahsilat Kaydet
                    </Button>
                  </div>
                )}
              </article>
            ))}
          </section>

          {payTarget && canWrite && (
            <section className="private-panel" style={{ display: 'grid', gap: 10 }}>
              <h3>Tahsilat Kaydet · {payTarget.invoiceRef} (Kalan: {payTarget.outstanding} {payTarget.currency})</h3>
              <form
                onSubmit={e => { e.preventDefault(); paymentMutation.mutate(); }}
                style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10 }}
              >
                <FormField label="Tutar"><input required value={payAmount} onChange={e => setPayAmount(e.target.value)} /></FormField>
                <FormField label="Para Birimi">
                  <select value={payCurrency} onChange={e => setPayCurrency(e.target.value)}>
                    <option value="TRY">TRY</option>
                    <option value="EUR">EUR</option>
                    <option value="USD">USD</option>
                  </select>
                </FormField>
                <FormField label="Tarih"><input type="date" required value={payDate} onChange={e => setPayDate(e.target.value)} /></FormField>
                {payCurrency !== payTarget.currency && (
                  <>
                    <FormField label="Açık Kur (FX)"><input required value={fxRate} onChange={e => setFxRate(e.target.value)} placeholder="36.2500" /></FormField>
                    <FormField label="Kur Tarihi"><input type="date" required value={fxRateDate} onChange={e => setFxRateDate(e.target.value)} /></FormField>
                    <FormField label="Kur Kaynağı"><input required value={fxSource} onChange={e => setFxSource(e.target.value)} placeholder="TCMB" /></FormField>
                  </>
                )}
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8 }}>
                  <Button type="submit" disabled={paymentMutation.isPending}>Kaydet</Button>
                  <Button type="button" className="secondary" onClick={() => setPayTarget(null)}>Vazgeç</Button>
                </div>
              </form>
              {paymentMutation.error && <p role="alert">{paymentMutation.error.message}</p>}
            </section>
          )}
        </div>
      )}

      {tab === 'profitability' && (
        <section className="private-panel" style={{ display: 'grid', gap: 10 }}>
          <h2>Müşteri Kârlılığı (PR-04 Gerçekleşenler + Bekleme & Tahsilat)</h2>
          <p style={{ fontSize: 13 }}>Özel maliyetler karşı taraflara hiçbir ekranda gösterilmez.</p>
          {!profitability.data?.length && <p>Henüz müşteri kârlılığı verisi bulunmuyor.</p>}
          {profitability.data?.map(row => (
            <article key={`${row.customerKey}-${row.currency}`} style={{ borderTop: '1px solid rgba(148,163,184,0.2)', paddingTop: 10 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 }}>
                <strong>{row.customerName} ({row.currency})</strong>
                <span>{row.segmentLabelTr}</span>
              </div>
              <small>
                Gelir: {row.revenue} · Gerçek Gider: {row.actualCost} · Kâr: {row.operatingProfit ?? 'Eksik veri'} ·
                Sefer Kapsamı: {row.coveredTripCount}/{row.tripCount} · Bekleme: {row.waitingMinutes} dk ·
                Vadesi Geçmiş: {row.overdueAmount} · Ort. Tahsilat: {row.avgCollectionDays ?? '—'} gün
              </small>
            </article>
          ))}
        </section>
      )}

      {tab === 'compliance' && (
        <div style={{ display: 'grid', gap: 16 }}>
          <section className="private-panel" style={{ display: 'grid', gap: 10 }}>
            <h2>Bakım & Lastik Gider Özeti</h2>
            {!maintenance.data?.length && <p>Kayıtlı bakım veya lastik gideri bulunmuyor.</p>}
            {maintenance.data?.map(m => (
              <div key={m.currency} style={{ fontSize: 14 }}>
                <strong>{m.currency}</strong> · Bakım: {m.maintenanceTotal} · Lastik: {m.tireTotal} · ({m.entryCount} kayıt)
              </div>
            ))}
          </section>

          <section className="private-panel" style={{ display: 'grid', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <h2>Belge / Ehliyet ve Vade Uyarıları</h2>
              {canWrite && (
                <Button disabled={generateAlertsMutation.isPending} onClick={() => generateAlertsMutation.mutate()}>
                  Uyarıları Tara & Üret
                </Button>
              )}
            </div>
            {!alerts.data?.length && <p>Aktif süre veya vade uyarısı yok.</p>}
            {alerts.data?.map(a => (
              <article key={a.id} style={{ borderTop: '1px solid rgba(148,163,184,0.2)', paddingTop: 8 }}>
                <strong>{a.title}</strong> · {SEVERITY_TR[a.severity] ?? a.severity} ({a.dueDate})
                <br />
                <small>Bildirim durumu: {a.deliveryStatus}{a.deliveryError ? ` — ${a.deliveryError}` : ''}</small>
              </article>
            ))}
          </section>
        </div>
      )}

      {tab === 'fx' && (
        <section className="private-panel" style={{ display: 'grid', gap: 10 }}>
          <h2>Çoklu Para Birimi ve Gerçekleşen Kur Farkı (P2)</h2>
          <p style={{ fontSize: 13 }}>
            Tahmini kur dönüşümü yapılmaz. Farklı para birimleri ayrı toplam olarak gösterilir; kur farkı yalnızca açık tarihli kur ve kaynak girildiğinde hesaplanır.
          </p>
          {aging.data?.map(g => (
            <div key={g.currency} style={{ borderTop: '1px solid rgba(148,163,184,0.2)', paddingTop: 8, fontSize: 14 }}>
              <strong>{g.currency}</strong> · Açık Alacak: {g.totalOutstanding} · Gerçekleşen Kur Farkı: {g.realizedFxDifference ?? 'Bilinmiyor'}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
