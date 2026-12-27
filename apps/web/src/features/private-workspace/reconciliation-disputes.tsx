'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import {
  costCategory,
  financeCurrency,
  invoiceDirectionSchema,
  invoiceTaxBasisSchema,
  signerPartyRoleSchema,
  waitDisputeEventKindSchema,
  waitDisputeRateUnitSchema,
  waitEventKindSchema,
  type DocumentInvoicePaymentView,
  type DocumentInvoiceView,
  type InvoiceAllocationInput,
  type WaitDisputeCaseView,
  type WaitDisputeStatus,
} from '@freightos/contracts';
import {
  WAIT_DISPUTE_ALLOWED_TRANSITIONS,
  validateInvoiceAllocations,
  validateInvoiceTotals,
} from '@freightos/documents';
import { AlertTriangle, Clock, Plus, Receipt, Scale, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { StatusBadge, Toast } from '@/components/ui/feedback';
import { FormField } from '@/components/ui/form-field';
import { ApiError } from './api-client';
import { makeRequestKey, useDocumentsApi } from './documents-api';
import { useDocumentsCopy } from './documents-copy';
import { useOperationsApi } from './operations-api';
import { operationKey, OperationResult, type OperationContext } from './operations-ui';
import { useWorkspaceRequest } from './workspace-request';

export interface ExtractionInvoicePrefill {
  documentId: string;
  issuerName?: string;
  invoiceNumber?: string;
  invoiceDate?: string;
  currency?: 'EUR' | 'TRY' | 'USD';
  netAmount?: string;
  taxAmount?: string;
  grossAmount?: string;
  category?: string;
}

interface AllocationDraft {
  id: string;
  tripId: string;
  category: string;
  allocatedNetAmount: string;
  allocatedTaxAmount: string;
  allocatedGrossAmount: string;
  postToLedger: boolean;
  description: string;
}

const allocationCategories = [...costCategory.options, 'FREIGHT', 'EXTRA_REVENUE'] as const;

export function ReconciliationDisputesPanel({
  organization,
  userId,
  expire,
  mode = 'both',
  initialTripId,
  prefillInvoice,
}: OperationContext & {
  mode?: 'both' | 'invoices' | 'disputes';
  initialTripId?: string;
  prefillInvoice?: ExtractionInvoicePrefill | null;
}) {
  const request = useWorkspaceRequest();
  const docsApi = useDocumentsApi(request);
  const { operationApi } = useOperationsApi();
  const { t, d, tr, labelOrKey, errorText } = useDocumentsCopy();
  const client = useQueryClient();

  const isViewer = organization.role === 'VIEWER';
  const canFinanceRead = organization.role === 'OWNER' || organization.role === 'ADMIN' || organization.role === 'ACCOUNTANT';
  const canFinanceWrite = organization.role === 'OWNER' || organization.role === 'ADMIN';
  const canDispatch = !isViewer && organization.role !== 'ACCOUNTANT';

  const tripsQuery = useQuery({
    queryKey: [...operationKey(userId, organization.id), 'trips', 'reconcile-list'],
    queryFn: ({ signal }) => operationApi.trips(organization.id, { limit: 50, sort: 'newest' }, signal),
  });

  const docsQuery = useQuery({
    queryKey: [...operationKey(userId, organization.id), 'docs', 'for-reconcile'],
    enabled: !isViewer,
    queryFn: ({ signal }) => docsApi.listDocuments(organization.id, { limit: 50, sort: 'newest' }, signal),
  });

  const invoicesQuery = useQuery({
    queryKey: [...operationKey(userId, organization.id), 'invoices'],
    enabled: canFinanceRead && mode !== 'disputes',
    queryFn: ({ signal }) => docsApi.listInvoices(organization.id, signal),
  });

  const disputesQuery = useQuery({
    queryKey: [...operationKey(userId, organization.id), 'wait-disputes', initialTripId ?? ''],
    enabled: mode !== 'invoices',
    queryFn: ({ signal }) => docsApi.listWaitDisputes(organization.id, initialTripId, signal),
  });

  const trips = tripsQuery.data?.items ?? [];
  const documents = docsQuery.data?.items ?? [];
  const invoiceDocs = documents.filter(doc => ['INVOICE', 'FUEL_RECEIPT', 'TOLL_RECEIPT', 'OTHER'].includes(doc.category));

  const [comparisonTripId, setComparisonTripId] = useState(initialTripId ?? '');
  const activeComparisonTripId = comparisonTripId || trips[0]?.id || '';

  const comparisonQuery = useQuery({
    queryKey: [...operationKey(userId, organization.id), 'invoice-comparison', activeComparisonTripId],
    enabled: canFinanceRead && mode !== 'disputes' && Boolean(activeComparisonTripId),
    queryFn: ({ signal }) => docsApi.getTripComparison(organization.id, activeComparisonTripId, signal),
  });

  const [toast, setToast] = useState<string | null>(null);
  const [allocRows, setAllocRows] = useState<AllocationDraft[]>([
    {
      id: 'row-1',
      tripId: initialTripId ?? '',
      category: prefillInvoice?.category ?? 'FUEL',
      allocatedNetAmount: prefillInvoice?.netAmount ?? '100.00',
      allocatedTaxAmount: prefillInvoice?.taxAmount ?? '20.00',
      allocatedGrossAmount: prefillInvoice?.grossAmount ?? '120.00',
      postToLedger: false,
      description: '',
    },
  ]);
  const [invoiceFormError, setInvoiceFormError] = useState<string | null>(null);
  const [invoiceMode, setInvoiceMode] = useState<'STANDARD' | 'CREDIT_NOTE' | 'REPLACEMENT_INVOICE'>('STANDARD');
  const [selectedOrigInvoiceId, setSelectedOrigInvoiceId] = useState('');
  const [paymentDialogInvoice, setPaymentDialogInvoice] = useState<DocumentInvoiceView | null>(null);
  const [expandedPaymentsInvoiceId, setExpandedPaymentsInvoiceId] = useState<string | null>(null);
  const [reverseTarget, setReverseTarget] = useState<{ invoice: DocumentInvoiceView; payment: DocumentInvoicePaymentView } | null>(null);
  const [voidDialogInvoice, setVoidDialogInvoice] = useState<DocumentInvoiceView | null>(null);
  const [selectedDisputeId, setSelectedDisputeId] = useState<string | null>(null);

  const createInvoiceMut = useMutation({
    mutationFn: (form: FormData) => {
      setInvoiceFormError(null);
      const netAmount = String(form.get('netAmount') ?? '0').trim();
      const taxAmount = String(form.get('taxAmount') ?? '0').trim();
      const grossAmount = String(form.get('grossAmount') ?? '0').trim();

      const totalsCheck = validateInvoiceTotals({ netAmount, taxAmount, grossAmount });
      if (!totalsCheck.valid) {
        throw new Error(totalsCheck.errors.join(', '));
      }

      const normalizedAllocs: InvoiceAllocationInput[] = allocRows
        .filter(r => r.tripId)
        .map(r => ({
          tripId: r.tripId,
          category: r.category as InvoiceAllocationInput['category'],
          allocatedNetAmount: r.allocatedNetAmount,
          allocatedTaxAmount: r.allocatedTaxAmount,
          allocatedGrossAmount: r.allocatedGrossAmount,
          postToLedger: r.postToLedger,
          description: r.description.trim() || undefined,
        }));

      if (normalizedAllocs.length > 0) {
        const allocCheck = validateInvoiceAllocations({
          invoiceNet: netAmount,
          invoiceTax: taxAmount,
          invoiceGross: grossAmount,
          existingAllocations: [],
          newAllocations: normalizedAllocs,
        });
        if (!allocCheck.valid) {
          throw new Error(allocCheck.errors.join(', '));
        }
      }

      const isCreditNote = invoiceMode === 'CREDIT_NOTE';
      const origId = invoiceMode === 'STANDARD' ? null : (String(form.get('originalInvoiceId') ?? '').trim() || selectedOrigInvoiceId || null);
      const bookingId = String(form.get('bookingId') ?? '').trim() || null;

      return docsApi.createAndReconcileInvoice(organization.id, {
        requestKey: makeRequestKey(),
        documentId: String(form.get('documentId')),
        direction: invoiceDirectionSchema.parse(form.get('direction')),
        issuerName: String(form.get('issuerName') ?? '').trim(),
        invoiceNumber: String(form.get('invoiceNumber') ?? '').trim(),
        invoiceDate: String(form.get('invoiceDate') ?? '').trim(),
        dueDate: String(form.get('dueDate') ?? '').trim() || null,
        currency: financeCurrency.parse(form.get('currency')),
        taxBasis: invoiceTaxBasisSchema.parse(form.get('taxBasis')),
        netAmount,
        taxAmount,
        grossAmount,
        originalInvoiceId: origId,
        isCreditNote,
        bookingId,
        allocations: normalizedAllocs,
      });
    },
    onSuccess: async () => {
      setInvoiceMode('STANDARD');
      setSelectedOrigInvoiceId('');
      await client.invalidateQueries({ queryKey: [...operationKey(userId, organization.id), 'invoices'] });
      await client.invalidateQueries({ queryKey: [...operationKey(userId, organization.id), 'invoice-comparison'] });
      await client.invalidateQueries({ queryKey: ['private', userId, 'fc', organization.id] });
      setToast(tr('Fatura ve mutabakat kaydedildi.', 'Invoice & reconciliation saved.', 'Rechnung & Abgleich gespeichert.'));
    },
    onError: err => {
      if (err instanceof ApiError && err.status === 401) expire();
      else setInvoiceFormError(errorText(err));
    },
  });

  const recordPaymentMut = useMutation({
    mutationFn: (payload: { invoiceId: string; form: FormData }) =>
      docsApi.recordInvoicePayment(organization.id, payload.invoiceId, {
        requestKey: makeRequestKey(),
        paymentAmount: String(payload.form.get('paymentAmount') ?? '0').trim(),
        paidOn: String(payload.form.get('paidOn') ?? '').trim() || undefined,
        paymentProofDocumentId: String(payload.form.get('paymentProofDocumentId') ?? '').trim() || null,
        note: String(payload.form.get('note') ?? '').trim() || undefined,
      }),
    onSuccess: async (_data, vars) => {
      setPaymentDialogInvoice(null);
      setExpandedPaymentsInvoiceId(vars.invoiceId);
      await client.invalidateQueries({ queryKey: [...operationKey(userId, organization.id), 'invoices'] });
      await client.invalidateQueries({ queryKey: [...operationKey(userId, organization.id), 'invoice-payments', vars.invoiceId] });
      await client.invalidateQueries({ queryKey: ['private', userId, 'fc', organization.id] });
      setToast(tr('Ödeme kaydedildi.', 'Payment recorded.', 'Zahlung erfasst.'));
    },
    onError: err => { if (err instanceof ApiError && err.status === 401) expire(); },
  });

  const reversePaymentMut = useMutation({
    mutationFn: (payload: { invoiceId: string; paymentId: string; reason: string }) =>
      docsApi.reverseInvoicePayment(organization.id, payload.invoiceId, payload.paymentId, { reason: payload.reason }),
    onSuccess: async (_data, vars) => {
      setReverseTarget(null);
      await client.invalidateQueries({ queryKey: [...operationKey(userId, organization.id), 'invoices'] });
      await client.invalidateQueries({ queryKey: [...operationKey(userId, organization.id), 'invoice-payments', vars.invoiceId] });
      await client.invalidateQueries({ queryKey: ['private', userId, 'fc', organization.id] });
      setToast(tr('Ödeme terslendi ve fatura bakiyesi güncellendi.', 'Payment reversed and invoice balance updated.', 'Zahlung storniert und Rechnungssaldo aktualisiert.'));
    },
    onError: err => { if (err instanceof ApiError && err.status === 401) expire(); },
  });

  const voidInvoiceMut = useMutation({
    mutationFn: (payload: { invoiceId: string; reason: string }) =>
      docsApi.voidInvoice(organization.id, payload.invoiceId, { reason: payload.reason }),
    onSuccess: async () => {
      setVoidDialogInvoice(null);
      await client.invalidateQueries({ queryKey: [...operationKey(userId, organization.id), 'invoices'] });
      await client.invalidateQueries({ queryKey: [...operationKey(userId, organization.id), 'invoice-comparison'] });
      await client.invalidateQueries({ queryKey: ['private', userId, 'fc', organization.id] });
      setToast(tr('Fatura iptal edildi ve bağlı defter kayıtları terslendi.', 'Invoice voided and linked ledger entries reversed.', 'Rechnung storniert und Buchungen umgekehrt.'));
    },
    onError: err => { if (err instanceof ApiError && err.status === 401) expire(); },
  });

  const createDisputeMut = useMutation({
    mutationFn: (form: FormData) =>
      docsApi.createWaitDispute(organization.id, {
        tripId: String(form.get('tripId')),
        contractFreeWaitMinutes: Number(form.get('contractFreeWaitMinutes') || 120),
        rateAmount: String(form.get('rateAmount') ?? '45.00').trim(),
        rateUnit: waitDisputeRateUnitSchema.parse(form.get('rateUnit')),
        currency: financeCurrency.parse(form.get('currency')),
        initialNote: String(form.get('initialNote') ?? '').trim() || undefined,
      }),
    onSuccess: async created => {
      await client.invalidateQueries({ queryKey: [...operationKey(userId, organization.id), 'wait-disputes'] });
      setSelectedDisputeId(created.id);
      setToast(tr('Bekleme uyuşmazlık dosyası oluşturuldu.', 'Wait-time dispute dossier created.', 'Wartezeit-Streitakte erstellt.'));
    },
    onError: err => { if (err instanceof ApiError && err.status === 401) expire(); },
  });

  const disputes = disputesQuery.data ?? [];
  const activeDisputeId = selectedDisputeId ?? disputes[0]?.id ?? null;
  const disputeDetailQuery = useQuery({
    queryKey: [...operationKey(userId, organization.id), 'wait-dispute-detail', activeDisputeId],
    enabled: mode !== 'invoices' && Boolean(activeDisputeId),
    queryFn: ({ signal }) => docsApi.getWaitDispute(organization.id, activeDisputeId!, signal),
  });
  const activeDispute = disputeDetailQuery.data ?? disputes.find(item => item.id === activeDisputeId) ?? null;

  return (
    <section className="docs-workspace" data-testid="reconciliation-disputes">
      {toast && <Toast>{toast}</Toast>}

      {mode !== 'disputes' && (
        <div className="docs-workspace" data-testid="invoice-reconciliation-section">
          <div className="private-panel">
            <h2>{d('tabReconciliation')}</h2>
            {!canFinanceRead && (
              <p className="finance-notice">
                {isViewer
                  ? d('viewerRestrictedNotice')
                  : tr(
                      'Fatura mutabakatı ve CPIE finansal karşılaştırmaları yalnızca OWNER veya ADMIN yetkisiyle görüntülenebilir.',
                      'Invoice reconciliation and CPIE financial comparisons require OWNER or ADMIN role.',
                      'Rechnungsabgleich und CPIE-Finanzvergleiche erfordern die Rolle OWNER oder ADMIN.',
                    )}
              </p>
            )}
          </div>

          {canFinanceRead && (
            <>
              <div className="private-panel">
                <h3>{d('estimatedVsActual')}</h3>
                <div className="private-actions" style={{ marginBottom: 12 }}>
                  <FormField label={tr('Sefer', 'Trip', 'Fahrt')}>
                    <select value={activeComparisonTripId} onChange={e => setComparisonTripId(e.target.value)}>
                      {trips.map(trip => (
                        <option key={trip.id} value={trip.id}>
                          {trip.reference} · {trip.snapshot.originCity} → {trip.snapshot.destinationCity} ({labelOrKey(trip.status)})
                        </option>
                      ))}
                    </select>
                  </FormField>
                </div>
                <OperationResult
                  pending={comparisonQuery.isPending}
                  error={comparisonQuery.error}
                  retry={() => void comparisonQuery.refetch()}
                />
                {comparisonQuery.data && (
                  <div className="finance-metrics">
                    <div>
                      <span>{tr('Tahmini Toplam (CPIE)', 'Estimated Total (CPIE)', 'Geschätzt Gesamt (CPIE)')}</span>
                      <strong>{comparisonQuery.data.estimatedTotalCost ?? '—'} {comparisonQuery.data.currency}</strong>
                    </div>
                    <div>
                      <span>{tr('Tahmini Yakıt', 'Estimated Fuel', 'Geschätzter Kraftstoff')}</span>
                      <strong>{comparisonQuery.data.estimatedFuelCost ?? '—'} {comparisonQuery.data.currency}</strong>
                    </div>
                    <div>
                      <span>{tr('Gerçek Defter (Posted)', 'Actual Posted Cost', 'Gebuchte Ist-Kosten')}</span>
                      <strong>{comparisonQuery.data.actualPostedCost} {comparisonQuery.data.currency}</strong>
                    </div>
                    <div>
                      <span>{tr('Faturalanan / Fark', 'Invoiced / Variance', 'Fakturiert / Abweichung')}</span>
                      <strong>
                        {comparisonQuery.data.actualInvoicedCost} ({comparisonQuery.data.varianceAmount ?? '—'}) {comparisonQuery.data.currency}
                      </strong>
                      <small>{comparisonQuery.data.doubleCountGuardPassed ? d('doubleCountGuard') : '—'}</small>
                    </div>
                  </div>
                )}
              </div>

              {canFinanceWrite && (
                <form
                  className="private-panel private-form"
                  onSubmit={(e: FormEvent<HTMLFormElement>) => {
                    e.preventDefault();
                    createInvoiceMut.mutate(new FormData(e.currentTarget));
                  }}
                >
                  <h3><Receipt size={16} aria-hidden="true" /> {d('reconcileInvoice')}</h3>
                  <div className="operations-form-grid">
                    <FormField label={tr('Fatura Belgesi', 'Invoice Document', 'Rechnungsdokument')}>
                      <select name="documentId" defaultValue={prefillInvoice?.documentId ?? invoiceDocs[0]?.id ?? ''} required>
                        {invoiceDocs.map(doc => (
                          <option key={doc.id} value={doc.id}>{doc.title} ({d(doc.category)})</option>
                        ))}
                      </select>
                    </FormField>
                    <FormField label={tr('Fatura Tipi', 'Invoice Type', 'Rechnungsart')}>
                      <select
                        name="invoiceMode"
                        value={invoiceMode}
                        onChange={e => {
                          setInvoiceMode(e.target.value as typeof invoiceMode);
                          setSelectedOrigInvoiceId('');
                        }}
                      >
                        <option value="STANDARD">{tr('Standart Fatura', 'Standard Invoice', 'Standardrechnung')}</option>
                        <option value="CREDIT_NOTE">{tr('Alacak Dekontu (Credit Note)', 'Credit Note', 'Gutschrift')}</option>
                        <option value="REPLACEMENT_INVOICE">{tr('Yenileme Faturası (Replacement)', 'Replacement Invoice', 'Ersatzrechnung')}</option>
                      </select>
                    </FormField>
                    {invoiceMode !== 'STANDARD' && (
                      <FormField label={tr('Orijinal Fatura', 'Original Invoice', 'Originalrechnung')}>
                        <select
                          name="originalInvoiceId"
                          required
                          value={selectedOrigInvoiceId}
                          onChange={e => setSelectedOrigInvoiceId(e.target.value)}
                        >
                          <option value="">{tr('Seçiniz', 'Select', 'Auswählen')}</option>
                          {(invoicesQuery.data ?? [])
                            .filter(i =>
                              !i.isCreditNote &&
                              !i.originalInvoiceId &&
                              (invoiceMode === 'CREDIT_NOTE' ? i.status === 'ACTIVE' : i.status === 'VOIDED'),
                            )
                            .map(i => (
                              <option key={i.id} value={i.id}>
                                #{i.invoiceNumber} · {i.issuerName} · {i.grossAmount} {i.currency} ({i.taxBasis})
                              </option>
                            ))}
                        </select>
                      </FormField>
                    )}
                    <FormField label={tr('Rezervasyon ID (Opsiyonel)', 'Booking ID (Optional)', 'Buchungs-ID (Optional)')}>
                      <input name="bookingId" placeholder="UUID" />
                    </FormField>
                    <FormField label={d('direction')}>
                      <select name="direction" defaultValue="PAYABLE">
                        {invoiceDirectionSchema.options.map(dir => (
                          <option key={dir} value={dir}>{d(dir)}</option>
                        ))}
                      </select>
                    </FormField>
                    <FormField label={d('issuerName')}>
                      <input name="issuerName" required defaultValue={prefillInvoice?.issuerName ?? ''} maxLength={160} />
                    </FormField>
                    <FormField label={d('invoiceNumber')}>
                      <input name="invoiceNumber" required defaultValue={prefillInvoice?.invoiceNumber ?? ''} maxLength={80} />
                    </FormField>
                    <FormField label={d('invoiceDate')}>
                      <input name="invoiceDate" type="date" required defaultValue={prefillInvoice?.invoiceDate ?? new Date().toISOString().slice(0, 10)} />
                    </FormField>
                    <FormField label={d('dueDate')}>
                      <input name="dueDate" type="date" />
                    </FormField>
                    <FormField label={t.currency}>
                      <select name="currency" defaultValue={prefillInvoice?.currency ?? 'EUR'}>
                        {financeCurrency.options.map(cur => (
                          <option key={cur} value={cur}>{cur}</option>
                        ))}
                      </select>
                    </FormField>
                    <FormField label={d('taxBasis')}>
                      <select name="taxBasis" defaultValue="NET">
                        {invoiceTaxBasisSchema.options.map(tb => (
                          <option key={tb} value={tb}>{tb}</option>
                        ))}
                      </select>
                    </FormField>
                    <FormField label={d('netAmount')}>
                      <input name="netAmount" required defaultValue={prefillInvoice?.netAmount ?? '100.00'} />
                    </FormField>
                    <FormField label={d('taxAmount')}>
                      <input name="taxAmount" required defaultValue={prefillInvoice?.taxAmount ?? '20.00'} />
                    </FormField>
                    <FormField label={d('grossAmount')}>
                      <input name="grossAmount" required defaultValue={prefillInvoice?.grossAmount ?? '120.00'} />
                    </FormField>
                  </div>

                  <div className="docs-compliance-box">
                    <div className="private-section-head">
                      <h4>{d('allocations')}</h4>
                      <Button
                        className="secondary"
                        type="button"
                        onClick={() =>
                          setAllocRows(prev => [
                            ...prev,
                            {
                              id: `row-${Date.now()}-${prev.length}`,
                              tripId: trips[0]?.id ?? '',
                              category: 'FUEL',
                              allocatedNetAmount: '0.00',
                              allocatedTaxAmount: '0.00',
                              allocatedGrossAmount: '0.00',
                              postToLedger: false,
                              description: '',
                            },
                          ])
                        }
                      >
                        <Plus size={15} aria-hidden="true" /> {d('addAllocation')}
                      </Button>
                    </div>
                    {allocRows.map((row, idx) => (
                      <div className="docs-alloc-row" key={row.id}>
                        <FormField label={tr('Sefer', 'Trip', 'Fahrt')}>
                          <select
                            value={row.tripId}
                            onChange={e => setAllocRows(prev => prev.map((r, i) => (i === idx ? { ...r, tripId: e.target.value } : r)))}
                          >
                            <option value="">{tr('Seçiniz', 'Select', 'Auswählen')}</option>
                            {trips.map(trip => (
                              <option key={trip.id} value={trip.id}>
                                {trip.reference} ({labelOrKey(trip.status)})
                              </option>
                            ))}
                          </select>
                        </FormField>
                        <FormField label={d('category')}>
                          <select
                            value={row.category}
                            onChange={e => setAllocRows(prev => prev.map((r, i) => (i === idx ? { ...r, category: e.target.value } : r)))}
                          >
                            {allocationCategories.map(cat => (
                              <option key={cat} value={cat}>{labelOrKey(cat)}</option>
                            ))}
                          </select>
                        </FormField>
                        <FormField label={d('netAmount')}>
                          <input
                            value={row.allocatedNetAmount}
                            onChange={e => setAllocRows(prev => prev.map((r, i) => (i === idx ? { ...r, allocatedNetAmount: e.target.value } : r)))}
                          />
                        </FormField>
                        <FormField label={d('taxAmount')}>
                          <input
                            value={row.allocatedTaxAmount}
                            onChange={e => setAllocRows(prev => prev.map((r, i) => (i === idx ? { ...r, allocatedTaxAmount: e.target.value } : r)))}
                          />
                        </FormField>
                        <FormField label={d('grossAmount')}>
                          <input
                            value={row.allocatedGrossAmount}
                            onChange={e => setAllocRows(prev => prev.map((r, i) => (i === idx ? { ...r, allocatedGrossAmount: e.target.value } : r)))}
                          />
                        </FormField>
                        <label className="market-check">
                          <input
                            type="checkbox"
                            checked={row.postToLedger}
                            onChange={e => setAllocRows(prev => prev.map((r, i) => (i === idx ? { ...r, postToLedger: e.target.checked } : r)))}
                          />
                          <span>{d('postToLedger')}</span>
                        </label>
                        {allocRows.length > 1 && (
                          <Button
                            className="secondary"
                            type="button"
                            aria-label={tr('Satırı kaldır', 'Remove row', 'Zeile entfernen')}
                            onClick={() => setAllocRows(prev => prev.filter((_, i) => i !== idx))}
                          >
                            <Trash2 size={15} aria-hidden="true" />
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>

                  {invoiceFormError && <p role="alert">{invoiceFormError}</p>}
                  <div className="private-actions">
                    <Button type="submit" disabled={createInvoiceMut.isPending || invoiceDocs.length === 0}>
                      {createInvoiceMut.isPending ? t.loading : d('reconcileInvoice')}
                    </Button>
                  </div>
                </form>
              )}

              <div className="private-panel">
                <h3>{tr('Kayıtlı Faturalar', 'Recorded Invoices', 'Erfasste Rechnungen')}</h3>
                <OperationResult
                  pending={invoicesQuery.isPending}
                  error={invoicesQuery.error}
                  retry={() => void invoicesQuery.refetch()}
                  empty={(invoicesQuery.data?.length ?? 0) === 0}
                />
                {(invoicesQuery.data?.length ?? 0) > 0 && (
                  <ul className="account-records">
                    {invoicesQuery.data!.map(inv => (
                      <li key={inv.id} style={{ display: 'grid', gap: 8 }}>
                        <div className="private-section-head" style={{ marginBottom: 0 }}>
                          <div>
                            <strong>{inv.issuerName} · #{inv.invoiceNumber}</strong>
                            <p className="finance-meta">{inv.invoiceDate} · {d(inv.direction)} · {inv.taxBasis}</p>
                          </div>
                          <div className="docs-badge-row">
                            {inv.isCreditNote && <StatusBadge>{tr('ALACAK DEKONTU', 'CREDIT NOTE', 'GUTSCHRIFT')}</StatusBadge>}
                            {!inv.isCreditNote && inv.originalInvoiceId && <StatusBadge>{tr('YENİLEME', 'REPLACEMENT', 'ERSATZ')}</StatusBadge>}
                            <StatusBadge muted={inv.status !== 'ACTIVE'}>{labelOrKey(inv.status)}</StatusBadge>
                            {!inv.isCreditNote && (
                              <StatusBadge muted={inv.paymentStatus !== 'PAID'}>{labelOrKey(inv.paymentStatus)}</StatusBadge>
                            )}
                          </div>
                        </div>
                        <p>
                          {d('netAmount')}: {inv.netAmount} · {d('taxAmount')}: {inv.taxAmount} ·{' '}
                          <strong>{d('grossAmount')}: {inv.grossAmount} {inv.currency}</strong>
                          {inv.creditedAmount && Number(inv.creditedAmount) > 0 && (
                            <> · {tr('Alacak Dekontu:', 'Credited:', 'Gutschrift:')} −{inv.creditedAmount} {inv.currency}</>
                          )}
                          {!inv.isCreditNote && (
                            <>
                              {' '}· {tr('Ödenen:', 'Paid:', 'Bezahlt:')} {inv.paidAmount} {inv.currency}
                              {inv.outstandingAmount !== undefined && (
                                <> · {tr('Kalan:', 'Outstanding:', 'Offen:')} <strong>{inv.outstandingAmount} {inv.currency}</strong></>
                              )}
                            </>
                          )}
                        </p>
                        {inv.allocations && inv.allocations.length > 0 && (
                          <p className="finance-meta">
                            {d('allocations')}: {inv.allocations.map(a => `${labelOrKey(a.category)} ${a.allocatedGrossAmount} ${a.currency} (${a.postedToLedger ? tr('DEFTER', 'LEDGER', 'HAUPTBUCH') : d('DRAFT')})`).join(' · ')}
                          </p>
                        )}
                        <div className="private-actions">
                          <Button
                            className="secondary"
                            type="button"
                            onClick={() => setExpandedPaymentsInvoiceId(prev => prev === inv.id ? null : inv.id)}
                          >
                            {expandedPaymentsInvoiceId === inv.id
                              ? tr('Ödeme geçmişini gizle', 'Hide payment history', 'Zahlungshistorie ausblenden')
                              : tr('Ödeme geçmişi', 'Payment history', 'Zahlungshistorie')}
                          </Button>
                          {canFinanceWrite && inv.status === 'ACTIVE' && (
                            <>
                              {!inv.isCreditNote && (
                                <Button className="secondary" type="button" onClick={() => setPaymentDialogInvoice(inv)}>
                                  {d('recordPayment')}
                                </Button>
                              )}
                              <Button className="secondary button-danger" type="button" onClick={() => setVoidDialogInvoice(inv)}>
                                {d('voidInvoice')}
                              </Button>
                            </>
                          )}
                        </div>
                        {expandedPaymentsInvoiceId === inv.id && (
                          <InvoicePaymentsHistory
                            organizationId={organization.id}
                            userId={userId}
                            invoice={inv}
                            canFinanceWrite={canFinanceWrite}
                            onRequestReverse={payment => setReverseTarget({ invoice: inv, payment })}
                          />
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {mode !== 'invoices' && (
        <div className="docs-workspace" data-testid="wait-disputes-section">
          <div className="private-panel">
            <h2><Clock size={18} aria-hidden="true" /> {d('tabDisputes')}</h2>
            <p className="finance-notice" data-testid="wait-dispute-disclaimer">
              <Scale size={16} aria-hidden="true" />
              {d('waitDisputeDisclaimer')}
            </p>
          </div>

          {canDispatch && (
            <form
              className="private-panel private-form"
              onSubmit={e => {
                e.preventDefault();
                createDisputeMut.mutate(new FormData(e.currentTarget));
              }}
            >
              <h3>{d('createWaitDispute')}</h3>
              <div className="operations-form-grid">
                <FormField label={tr('Sefer', 'Trip', 'Fahrt')}>
                  <select name="tripId" defaultValue={initialTripId || trips[0]?.id || ''} required>
                    {trips.map(trip => (
                      <option key={trip.id} value={trip.id}>{trip.reference} · {trip.snapshot.originCity} → {trip.snapshot.destinationCity}</option>
                    ))}
                  </select>
                </FormField>
                <FormField label={d('contractFreeWaitMinutes')}>
                  <input name="contractFreeWaitMinutes" type="number" min={0} max={10080} defaultValue={120} required />
                </FormField>
                <FormField label={d('rateAmount')}>
                  <input name="rateAmount" defaultValue="45.00" required />
                </FormField>
                <FormField label={d('rateUnit')}>
                  <select name="rateUnit" defaultValue="HOURLY">
                    {waitDisputeRateUnitSchema.options.map(u => (
                      <option key={u} value={u}>{d(u)}</option>
                    ))}
                  </select>
                </FormField>
                <FormField label={t.currency}>
                  <select name="currency" defaultValue="EUR">
                    {financeCurrency.options.map(c => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </FormField>
              </div>
              <FormField label={tr('Başlangıç Notu', 'Initial Note', 'Anfangsnotiz')}>
                <input name="initialNote" maxLength={500} />
              </FormField>
              {createDisputeMut.error && <p role="alert">{errorText(createDisputeMut.error)}</p>}
              <div className="private-actions">
                <Button type="submit" disabled={createDisputeMut.isPending || trips.length === 0}>
                  {createDisputeMut.isPending ? t.loading : d('createWaitDispute')}
                </Button>
              </div>
            </form>
          )}

          <OperationResult
            pending={disputesQuery.isPending}
            error={disputesQuery.error}
            retry={() => void disputesQuery.refetch()}
            empty={disputes.length === 0}
          />

          {disputes.length > 0 && (
            <div className="docs-cmr-grid">
              <div className="private-panel">
                <h3>{tr('Uyuşmazlık Dosyaları', 'Dispute Dossiers', 'Streitakten')}</h3>
                <ul className="account-records">
                  {disputes.map(item => (
                    <li key={item.id}>
                      <div style={{ flex: '1 1 200px' }}>
                        <strong>{item.id.slice(0, 8)}… · {labelOrKey(item.status)}</strong>
                        <p className="finance-meta">
                          {d('billableWaitMinutes')}: {item.billableWaitMinutes}m / {item.totalRecordedWaitMinutes}m ·{' '}
                          {item.redactedByRole ? '[REDACTED]' : `${item.claimedAmount ?? '0.00'} ${item.currency}`}
                        </p>
                      </div>
                      <Button
                        className={activeDispute?.id === item.id ? '' : 'secondary'}
                        type="button"
                        onClick={() => setSelectedDisputeId(item.id)}
                      >
                        {tr('Aç', 'Open', 'Öffnen')}
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>

              {activeDispute && (
                <WaitDisputeDetailCard
                  dispute={activeDispute}
                  organizationId={organization.id}
                  documents={documents}
                  canDispatch={canDispatch}
                  canFinanceWrite={canFinanceWrite}
                  isViewer={isViewer}
                  onRefresh={async () => {
                    await client.invalidateQueries({ queryKey: [...operationKey(userId, organization.id), 'wait-disputes'] });
                    await disputeDetailQuery.refetch();
                  }}
                  onNotify={msg => setToast(msg)}
                  onExpire={expire}
                />
              )}
            </div>
          )}
        </div>
      )}

      {paymentDialogInvoice && (
        <Dialog open visibleTitle title={d('recordPayment')} onOpenChange={() => setPaymentDialogInvoice(null)} className="private-workspace private-dialog" closeLabel={t.close}>
          <form
            className="private-panel private-form"
            onSubmit={e => {
              e.preventDefault();
              recordPaymentMut.mutate({ invoiceId: paymentDialogInvoice.id, form: new FormData(e.currentTarget) });
            }}
          >
            <FormField label={d('paymentAmount')}>
              <input name="paymentAmount" required defaultValue={paymentDialogInvoice.grossAmount} />
            </FormField>
            <FormField label={tr('Ödeme Tarihi', 'Paid On', 'Zahlungsdatum')}>
              <input name="paidOn" type="date" defaultValue={new Date().toISOString().slice(0, 10)} />
            </FormField>
            <FormField label={d('paymentProofDoc')}>
              <select name="paymentProofDocumentId" defaultValue="">
                <option value="">{tr('Yok', 'None', 'Keine')}</option>
                {documents.map(doc => (
                  <option key={doc.id} value={doc.id}>{doc.title}</option>
                ))}
              </select>
            </FormField>
            <FormField label={tr('Not (opsiyonel)', 'Note (optional)', 'Notiz (optional)')}>
              <input name="note" maxLength={240} />
            </FormField>
            {recordPaymentMut.error && <p role="alert">{errorText(recordPaymentMut.error)}</p>}
            <div className="private-actions">
              <Button className="secondary" type="button" onClick={() => setPaymentDialogInvoice(null)}>{t.cancel}</Button>
              <Button type="submit" disabled={recordPaymentMut.isPending}>{d('recordPayment')}</Button>
            </div>
          </form>
        </Dialog>
      )}

      {reverseTarget && (
        <Dialog
          open
          visibleTitle
          title={tr('Ödeme ters kaydı', 'Reverse payment', 'Zahlung stornieren')}
          onOpenChange={() => setReverseTarget(null)}
          className="private-workspace private-dialog"
          closeLabel={t.close}
        >
          <form
            className="private-panel private-form"
            onSubmit={e => {
              e.preventDefault();
              const reason = String(new FormData(e.currentTarget).get('reason') ?? '').trim();
              if (reason.length >= 3) {
                reversePaymentMut.mutate({
                  invoiceId: reverseTarget.invoice.id,
                  paymentId: reverseTarget.payment.id,
                  reason,
                });
              }
            }}
          >
            <p>
              <strong>{reverseTarget.payment.amount} {reverseTarget.payment.currency}</strong> ({reverseTarget.payment.paidOn}) — {reverseTarget.invoice.invoiceNumber}
            </p>
            <FormField label={d('reason')}>
              <textarea name="reason" required minLength={3} maxLength={240} />
            </FormField>
            {reversePaymentMut.error && <p role="alert">{errorText(reversePaymentMut.error)}</p>}
            <div className="private-actions">
              <Button className="secondary" type="button" onClick={() => setReverseTarget(null)}>{t.cancel}</Button>
              <Button className="button-danger" type="submit" disabled={reversePaymentMut.isPending}>
                {tr('Ters kaydı onayla', 'Confirm reversal', 'Stornierung bestätigen')}
              </Button>
            </div>
          </form>
        </Dialog>
      )}

      {voidDialogInvoice && (
        <Dialog open visibleTitle title={d('voidInvoice')} onOpenChange={() => setVoidDialogInvoice(null)} className="private-workspace private-dialog" closeLabel={t.close}>
          <form
            className="private-panel private-form"
            onSubmit={e => {
              e.preventDefault();
              const reason = String(new FormData(e.currentTarget).get('reason') ?? '').trim();
              if (reason.length >= 3) voidInvoiceMut.mutate({ invoiceId: voidDialogInvoice.id, reason });
            }}
          >
            <FormField label={d('reason')}>
              <textarea name="reason" required minLength={3} maxLength={240} />
            </FormField>
            {voidInvoiceMut.error && <p role="alert">{errorText(voidInvoiceMut.error)}</p>}
            <div className="private-actions">
              <Button className="secondary" type="button" onClick={() => setVoidDialogInvoice(null)}>{t.cancel}</Button>
              <Button className="button-danger" type="submit" disabled={voidInvoiceMut.isPending}>{d('voidInvoice')}</Button>
            </div>
          </form>
        </Dialog>
      )}
    </section>
  );
}

function InvoicePaymentsHistory({
  organizationId,
  userId,
  invoice,
  canFinanceWrite,
  onRequestReverse,
}: {
  organizationId: string;
  userId: string;
  invoice: DocumentInvoiceView;
  canFinanceWrite: boolean;
  onRequestReverse: (payment: DocumentInvoicePaymentView) => void;
}) {
  const request = useWorkspaceRequest();
  const docsApi = useDocumentsApi(request);
  const { tr, errorText } = useDocumentsCopy();

  const paymentsQuery = useQuery({
    queryKey: [...operationKey(userId, organizationId), 'invoice-payments', invoice.id],
    queryFn: ({ signal }) => docsApi.listInvoicePayments(organizationId, invoice.id, signal),
  });

  if (paymentsQuery.isPending) {
    return <p className="finance-meta">{tr('Ödeme geçmişi yükleniyor…', 'Loading payment history…', 'Zahlungshistorie wird geladen…')}</p>;
  }
  if (paymentsQuery.error) {
    return <p role="alert">{errorText(paymentsQuery.error)}</p>;
  }
  const items = paymentsQuery.data ?? [];
  if (items.length === 0) {
    return (
      <p className="finance-meta" data-testid={`invoice-payments-empty-${invoice.id}`}>
        {tr('Bu fatura için tarihli ödeme kaydı yok.', 'No dated payment records for this invoice.', 'Keine datierten Zahlungen für diese Rechnung.')}
      </p>
    );
  }

  return (
    <div className="docs-compliance-box" data-testid={`invoice-payments-ledger-${invoice.id}`} style={{ display: 'grid', gap: 8 }}>
      <strong>{tr('Ödeme Defteri', 'Payment Ledger', 'Zahlungsbuch')}</strong>
      <table className="fc-table">
        <thead>
          <tr>
            <th>{tr('Ödeme Tarihi', 'Paid On', 'Zahlungsdatum')}</th>
            <th className="fc-num">{tr('Tutar', 'Amount', 'Betrag')}</th>
            <th>{tr('Kanıt', 'Proof', 'Beleg')}</th>
            <th>{tr('Durum', 'Status', 'Status')}</th>
            <th>{tr('Not / Gerekçe', 'Note / Reason', 'Notiz / Grund')}</th>
            {canFinanceWrite && <th>{tr('İşlem', 'Action', 'Aktion')}</th>}
          </tr>
        </thead>
        <tbody>
          {items.map(p => (
            <tr key={p.id} data-testid={`payment-row-${p.id}`}>
              <td>{p.paidOn}</td>
              <td className="fc-num"><strong>{p.amount} {p.currency}</strong></td>
              <td>{p.proofDocumentId ? p.proofDocumentId.slice(0, 8) + '…' : '—'}</td>
              <td>
                <StatusBadge muted={Boolean(p.reversedAt)}>
                  {p.reversedAt ? tr('TERSLENDİ', 'REVERSED', 'STORNIERT') : tr('AKTİF', 'ACTIVE', 'AKTIV')}
                </StatusBadge>
              </td>
              <td>{p.reversedAt ? p.reversalReason ?? '—' : p.note ?? '—'}</td>
              {canFinanceWrite && (
                <td>
                  {!p.reversedAt && invoice.status === 'ACTIVE' && (
                    <Button className="secondary button-danger" type="button" onClick={() => onRequestReverse(p)}>
                      {tr('Ters Kayıt', 'Reverse', 'Stornieren')}
                    </Button>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function WaitDisputeDetailCard({
  dispute,
  organizationId,
  documents,
  canDispatch,
  canFinanceWrite,
  isViewer,
  onRefresh,
  onNotify,
  onExpire,
}: {
  dispute: WaitDisputeCaseView;
  organizationId: string;
  documents: Array<{ id: string; title: string }>;
  canDispatch: boolean;
  canFinanceWrite: boolean;
  isViewer: boolean;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
  onExpire: () => void;
}) {
  const request = useWorkspaceRequest();
  const docsApi = useDocumentsApi(request);
  const { t, d, tr, labelOrKey, errorText } = useDocumentsCopy();

  const addEventMut = useMutation({
    mutationFn: (form: FormData) => {
      const occurredAtLocal = String(form.get('occurredAtUtc') ?? '').trim();
      const endAtLocal = String(form.get('endAtUtc') ?? '').trim();
      const occurredAtUtc = occurredAtLocal ? new Date(occurredAtLocal).toISOString() : new Date().toISOString();
      const endAtUtc = endAtLocal ? new Date(endAtLocal).toISOString() : null;
      const durRaw = String(form.get('durationMinutes') ?? '').trim();
      return docsApi.addWaitDisputeEvent(organizationId, dispute.id, {
        eventKind: waitDisputeEventKindSchema.parse(form.get('eventKind')),
        waitKind: waitEventKindSchema.parse(form.get('waitKind')),
        occurredAtUtc,
        endAtUtc,
        durationMinutes: durRaw === '' ? null : Number(durRaw),
        countsAsLegalRest: form.get('countsAsLegalRest') === 'on',
        partyRole: signerPartyRoleSchema.parse(form.get('partyRole')),
        note: String(form.get('note') ?? '').trim() || null,
        documentId: String(form.get('documentId') ?? '').trim() || null,
      });
    },
    onSuccess: async () => {
      await onRefresh();
      onNotify(tr('Bekleme olayı eklendi.', 'Wait-time event logged.', 'Wartezeitereignis erfasst.'));
    },
    onError: err => { if (err instanceof ApiError && err.status === 401) onExpire(); },
  });

  const statusMut = useMutation({
    mutationFn: (nextStatus: WaitDisputeStatus) =>
      docsApi.updateWaitDisputeStatus(organizationId, dispute.id, {
        status: nextStatus,
        version: dispute.version,
      }),
    onSuccess: async () => {
      await onRefresh();
      onNotify(tr('Uyuşmazlık durumu güncellendi.', 'Dispute status updated.', 'Streitstatus aktualisiert.'));
    },
    onError: err => { if (err instanceof ApiError && err.status === 401) onExpire(); },
  });

  const postFeeMut = useMutation({
    mutationFn: () => docsApi.postWaitDisputeFee(organizationId, dispute.id, { direction: 'RECEIVABLE' }),
    onSuccess: async () => {
      await onRefresh();
      onNotify(tr('Onaylı bekleme ücreti deftere işlendi.', 'Agreed wait fee posted to ledger.', 'Vereinbarte Gebühr ins Hauptbuch gebucht.'));
    },
    onError: err => { if (err instanceof ApiError && err.status === 401) onExpire(); },
  });

  const allowedNext = WAIT_DISPUTE_ALLOWED_TRANSITIONS[dispute.status] ?? [];
  const [defaultTimes] = useState(() => ({
    start: new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 16),
    end: new Date().toISOString().slice(0, 16),
  }));
  const defaultStart = defaultTimes.start;
  const defaultEnd = defaultTimes.end;

  return (
    <div className="private-panel operations-detail" data-testid="wait-dispute-detail">
      <div className="private-section-head">
        <div>
          <h3>{tr('Uyuşmazlık Dosyası', 'Dispute Dossier', 'Streitakte')} · {dispute.id.slice(0, 8)}</h3>
          <p className="finance-meta">{dispute.legalDisclaimer}</p>
        </div>
        <StatusBadge muted={dispute.status === 'CLOSED_UNRESOLVED'}>{labelOrKey(dispute.status)}</StatusBadge>
      </div>

      <div className="finance-metrics" style={{ marginBottom: 14 }}>
        <div><span>{d('contractFreeWaitMinutes')}</span><strong>{dispute.contractFreeWaitMinutes} {tr('dk', 'min', 'Min.')}</strong></div>
        <div><span>{d('totalRecordedWaitMinutes')}</span><strong>{dispute.totalRecordedWaitMinutes} {tr('dk', 'min', 'Min.')}</strong></div>
        <div><span>{d('billableWaitMinutes')}</span><strong>{dispute.billableWaitMinutes} {tr('dk', 'min', 'Min.')}</strong></div>
        <div>
          <span>{d('claimedAmount')}</span>
          <strong>
            {dispute.redactedByRole || isViewer ? '[REDACTED]' : `${dispute.claimedAmount ?? '0.00'} ${dispute.currency}`}
          </strong>
        </div>
      </div>

      {canDispatch && allowedNext.length > 0 && (
        <div className="private-actions" style={{ marginBottom: 12 }}>
          {allowedNext.map(next => (
            <Button
              key={next}
              className="secondary"
              type="button"
              disabled={statusMut.isPending}
              onClick={() => statusMut.mutate(next)}
            >
              → {labelOrKey(next)}
            </Button>
          ))}
        </div>
      )}

      {canFinanceWrite && dispute.status === 'RESOLVED_AGREED' && !dispute.linkedFinanceEntryId && (
        <div className="private-actions" style={{ marginBottom: 12 }}>
          <Button type="button" onClick={() => postFeeMut.mutate()} disabled={postFeeMut.isPending}>
            {d('postWaitFee')}
          </Button>
        </div>
      )}
      {statusMut.error && <p role="alert">{errorText(statusMut.error)}</p>}
      {postFeeMut.error && <p role="alert">{errorText(postFeeMut.error)}</p>}

      {canDispatch && dispute.status !== 'RESOLVED_AGREED' && dispute.status !== 'CLOSED_UNRESOLVED' && (
        <form
          className="private-form docs-compliance-box"
          style={{ marginBottom: 14 }}
          onSubmit={e => {
            e.preventDefault();
            addEventMut.mutate(new FormData(e.currentTarget));
          }}
        >
          <h4>{d('addWaitEvent')}</h4>
          <div className="operations-form-grid">
            <FormField label={tr('Olay Türü', 'Event Kind', 'Ereignisart')}>
              <select name="eventKind" defaultValue="DELAY_LOGGED">
                {waitDisputeEventKindSchema.options.map(k => (
                  <option key={k} value={k}>{labelOrKey(k)}</option>
                ))}
              </select>
            </FormField>
            <FormField label={tr('Bekleme Nedeni', 'Wait Reason', 'Wartegrund')}>
              <select name="waitKind" defaultValue="LOADING">
                {waitEventKindSchema.options.map(k => (
                  <option key={k} value={k}>{labelOrKey(k)}</option>
                ))}
              </select>
            </FormField>
            <FormField label={tr('Taraf', 'Party Role', 'Partei')}>
              <select name="partyRole" defaultValue="CARRIER">
                {signerPartyRoleSchema.options.map(r => (
                  <option key={r} value={r}>{d(r)}</option>
                ))}
              </select>
            </FormField>
            <FormField label={tr('Başlangıç (UTC)', 'Start Time', 'Beginn')}>
              <input name="occurredAtUtc" type="datetime-local" defaultValue={defaultStart} required />
            </FormField>
            <FormField label={tr('Bitiş (UTC, opsiyonel)', 'End Time (optional)', 'Ende (optional)')}>
              <input name="endAtUtc" type="datetime-local" defaultValue={defaultEnd} />
            </FormField>
            <FormField label={tr('Süre (dk, opsiyonel)', 'Duration (min)', 'Dauer (Min.)')}>
              <input name="durationMinutes" type="number" min={0} max={10080} />
            </FormField>
            <FormField label={tr('Kanıt Belgesi / Fotoğraf', 'Evidence Document / Photo', 'Beweisdokument / Foto')}>
              <select name="documentId" defaultValue="">
                <option value="">{tr('Yok', 'None', 'Keine')}</option>
                {documents.map(doc => (
                  <option key={doc.id} value={doc.id}>{doc.title}</option>
                ))}
              </select>
            </FormField>
            <label className="market-check">
              <input type="checkbox" name="countsAsLegalRest" />
              <span>{d('countsAsLegalRest')}</span>
            </label>
          </div>
          <FormField label={tr('Açıklama', 'Note', 'Notiz')}>
            <input name="note" maxLength={500} />
          </FormField>
          {addEventMut.error && (
            <p role="alert">
              <AlertTriangle size={15} aria-hidden="true" /> {errorText(addEventMut.error)}
            </p>
          )}
          <div className="private-actions">
            <Button type="submit" disabled={addEventMut.isPending}>
              {addEventMut.isPending ? t.loading : d('addWaitEvent')}
            </Button>
          </div>
        </form>
      )}

      <div className="operations-history">
        <h4>{tr('Kronolojik Kanıt Zaman Çizelgesi', 'Chronological Evidence Timeline', 'Chronologische Beweis-Zeitachse')}</h4>
        {(!dispute.events || dispute.events.length === 0) ? (
          <p className="finance-meta">{tr('Henüz olay eklenmedi.', 'No events recorded yet.', 'Noch keine Ereignisse erfasst.')}</p>
        ) : (
          <ol className="docs-timeline">
            {dispute.events.map(ev => (
              <li key={ev.id}>
                <strong>{labelOrKey(ev.eventKind)} · {labelOrKey(ev.waitKind)} · {d(ev.partyRole)}</strong>
                <time dateTime={ev.occurredAtUtc}>
                  {ev.occurredAtUtc}{ev.endAtUtc ? ` → ${ev.endAtUtc}` : ''}
                  {ev.durationMinutes !== null ? ` (${ev.durationMinutes} ${tr('dk', 'min', 'Min.')})` : ''}
                </time>
                {ev.countsAsLegalRest && <StatusBadge muted>{d('countsAsLegalRest')}</StatusBadge>}
                {ev.note && <p>{ev.note}</p>}
                {ev.documentId && <p className="finance-meta">{tr('Kanıt Belgesi:', 'Evidence Doc:', 'Beweisdokument:')} {ev.documentId}</p>}
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
