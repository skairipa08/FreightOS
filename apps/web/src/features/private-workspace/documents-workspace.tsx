'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent } from 'react';
import {
  allowedDocumentMimeTypeSchema,
  documentCategorySchema,
  documentEntityKindSchema,
  documentLinkInputSchema,
  documentLifecycleStatusSchema,
  documentVerificationSourceLevelSchema,
  documentVerificationStatusSchema,
  financeCurrency,
  requirementScopeKindSchema,
  type DocumentCategory,
  type DocumentEntityKind,
  type DocumentExtractionJobView,
  type DocumentView,
  type EvaluatedRequirementItem,
} from '@freightos/contracts';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSearch,
  LockOpen,
  Plus,
  Share2,
  ShieldAlert,
  ShieldCheck,
  UserX,
} from 'lucide-react';
import { PageHeader } from '@/components/shell/app-shell';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { StatusBadge, Toast } from '@/components/ui/feedback';
import { FilterBar } from '@/components/ui/filter-bar';
import { FormField } from '@/components/ui/form-field';
import { ApiError } from './api-client';
import { CmrWorkspace } from './cmr-workspace';
import {
  downloadDocumentByToken,
  inferAllowedMimeType,
  preflightUploadFile,
  uploadDocumentBytes,
  useDocumentsApi,
} from './documents-api';
import { useDocumentsCopy } from './documents-copy';
import { EpodPanel } from './epod-panel';
import { useOperationsApi } from './operations-api';
import {
  operationKey,
  OperationPager,
  OperationResult,
  OperationTable,
  type OperationContext,
} from './operations-ui';
import { ReconciliationDisputesPanel, type ExtractionInvoicePrefill } from './reconciliation-disputes';
import { useWorkspaceRequest } from './workspace-request';

export type DocumentsHubTab =
  | 'archive'
  | 'cmr'
  | 'epod'
  | 'compliance'
  | 'reconciliation'
  | 'disputes'
  | 'retention';

const hubTabs: DocumentsHubTab[] = [
  'archive',
  'cmr',
  'epod',
  'compliance',
  'reconciliation',
  'disputes',
  'retention',
];

export function DocumentsHub(context: OperationContext) {
  const params = useSearchParams();
  const { d } = useDocumentsCopy();
  const canFinanceRead = context.organization.role === 'OWNER' || context.organization.role === 'ADMIN';

  const paramTab = params.get('docTab') as DocumentsHubTab | null;
  const paramTripId = params.get('docTripId') ?? undefined;
  const paramCategory = params.get('docCategory') as DocumentCategory | null;
  const paramEntityKind = params.get('docEntityKind') as DocumentEntityKind | null;
  const paramEntityId = params.get('docEntityId') ?? undefined;

  const availableTabs = hubTabs.filter(tab => !(tab === 'reconciliation' && !canFinanceRead));
  const initialTab = paramTab && availableTabs.includes(paramTab) ? paramTab : 'archive';

  const [activeTab, setActiveTab] = useState<DocumentsHubTab>(initialTab);
  const tabRefs = useRef<Partial<Record<DocumentsHubTab, HTMLButtonElement | null>>>({});
  const [invoicePrefill, setInvoicePrefill] = useState<ExtractionInvoicePrefill | null>(null);
  const [uploadPrefill, setUploadPrefill] = useState<{
    category?: DocumentCategory;
    entityKind?: DocumentEntityKind;
    entityId?: string;
  } | null>(
    paramCategory || paramEntityKind || paramEntityId
      ? {
          category: paramCategory ?? undefined,
          entityKind: paramEntityKind ?? undefined,
          entityId: paramEntityId,
        }
      : null,
  );

  const tabLabels: Record<DocumentsHubTab, string> = {
    archive: d('tabArchive'),
    cmr: d('tabCmr'),
    epod: d('tabEpod'),
    compliance: d('tabCompliance'),
    reconciliation: d('tabReconciliation'),
    disputes: d('tabDisputes'),
    retention: d('tabRetention'),
  };

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % availableTabs.length;
    else if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + availableTabs.length) % availableTabs.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = availableTabs.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const nextTab = availableTabs[nextIndex]!;
    setActiveTab(nextTab);
    tabRefs.current[nextTab]?.focus();
  }

  return (
    <section className="docs-workspace" data-testid="documents-hub">
      <PageHeader title={d('documentsHub')} description={d('documentsHubDesc')} />
      <div className="finance-tabs docs-tabs" role="tablist" aria-label={d('documentsHub')} aria-orientation="horizontal">
        {availableTabs.map((tab, index) => {
          const selected = activeTab === tab;
          return (
            <Button
              key={tab}
              ref={el => { tabRefs.current[tab] = el; }}
              id={`docs-tab-${tab}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`docs-panel-${tab}`}
              tabIndex={selected ? 0 : -1}
              className={selected ? '' : 'secondary'}
              data-testid={`docs-tab-${tab}`}
              onClick={() => setActiveTab(tab)}
              onKeyDown={event => handleTabKeyDown(event, index)}
            >
              {tabLabels[tab]}
            </Button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        id={`docs-panel-${activeTab}`}
        aria-labelledby={`docs-tab-${activeTab}`}
        tabIndex={0}
      >
        {activeTab === 'archive' && (
          <DocumentsArchivePanel
            {...context}
            initialUploadPrefill={uploadPrefill}
            clearUploadPrefill={() => setUploadPrefill(null)}
            onCreateInvoiceFromExtraction={prefill => {
              setInvoicePrefill(prefill);
              setActiveTab('reconciliation');
            }}
          />
        )}
        {activeTab === 'cmr' && <CmrWorkspace {...context} initialTripId={paramTripId} />}
        {activeTab === 'epod' && <EpodPanel {...context} initialTripId={paramTripId} />}
        {activeTab === 'compliance' && (
          <ComplianceRulesPanel
            {...context}
            onQuickUpload={item => {
              const entityKind: DocumentEntityKind =
                item.scopeKind === 'VEHICLE' ? 'VEHICLE'
                  : item.scopeKind === 'TRAILER' ? 'TRAILER'
                    : item.scopeKind === 'DRIVER' ? 'DRIVER'
                      : item.scopeKind === 'FREIGHT' ? 'FREIGHT'
                        : 'ORGANIZATION';
              setUploadPrefill({
                category: item.requiredCategory,
                entityKind,
                entityId: item.targetEntityId ?? undefined,
              });
              setActiveTab('archive');
            }}
          />
        )}
        {activeTab === 'reconciliation' && canFinanceRead && (
          <ReconciliationDisputesPanel
            {...context}
            mode="invoices"
            initialTripId={paramTripId}
            prefillInvoice={invoicePrefill}
          />
        )}
        {activeTab === 'disputes' && (
          <ReconciliationDisputesPanel
            {...context}
            mode="disputes"
            initialTripId={paramTripId}
          />
        )}
        {activeTab === 'retention' && <RetentionPoliciesPanel {...context} />}
      </div>
    </section>
  );
}

function DocumentsArchivePanel({
  organization,
  userId,
  expire,
  demo,
  initialUploadPrefill,
  clearUploadPrefill,
  onCreateInvoiceFromExtraction,
}: OperationContext & {
  initialUploadPrefill: { category?: DocumentCategory; entityKind?: DocumentEntityKind; entityId?: string } | null;
  clearUploadPrefill: () => void;
  onCreateInvoiceFromExtraction: (prefill: ExtractionInvoicePrefill) => void;
}) {
  const request = useWorkspaceRequest();
  const docsApi = useDocumentsApi(request);
  const { t, d, tr, labelOrKey, errorText } = useDocumentsCopy();
  const client = useQueryClient();
  const key = [...operationKey(userId, organization.id), 'documents'];
  const isViewer = organization.role === 'VIEWER';
  const canWrite = !isViewer;
  const isAdmin = organization.role === 'OWNER' || organization.role === 'ADMIN';

  const [filters, setFilters] = useState<{
    page: number;
    category?: string;
    status?: string;
    verificationStatus?: string;
    expiringWithinDays?: number;
    search?: string;
  }>({ page: 1 });
  const [uploadOpen, setUploadOpen] = useState(Boolean(initialUploadPrefill));
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const listQuery = useQuery({
    queryKey: [...key, filters],
    queryFn: ({ signal }) => docsApi.listDocuments(organization.id, filters, signal),
  });

  const detailQuery = useQuery({
    queryKey: [...key, 'detail', selectedDocId],
    enabled: Boolean(selectedDocId),
    queryFn: ({ signal }) => docsApi.getDocument(organization.id, selectedDocId!, signal),
  });

  const items = listQuery.data?.items ?? [];

  return (
    <section className="docs-workspace" data-testid="documents-archive-panel">
      <div className="private-panel">
        <div className="private-section-head">
          <h2>{d('tabArchive')}</h2>
          {canWrite && (
            <Button type="button" onClick={() => setUploadOpen(true)} data-testid="open-upload-btn">
              <Plus size={16} aria-hidden="true" /> {d('uploadDocument')}
            </Button>
          )}
        </div>
        {isViewer && <p className="finance-notice">{d('viewerRestrictedNotice')}</p>}
      </div>

      {toast && <Toast>{toast}</Toast>}

      <FilterBar className="private-filter-bar">
        <form
          className="private-actions private-filters operation-filters"
          onSubmit={e => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            const expRaw = String(fd.get('expiringWithinDays') ?? '').trim();
            setFilters({
              page: 1,
              search: String(fd.get('search') ?? '').trim() || undefined,
              category: String(fd.get('category') ?? '') || undefined,
              status: String(fd.get('status') ?? '') || undefined,
              verificationStatus: String(fd.get('verificationStatus') ?? '') || undefined,
              expiringWithinDays: expRaw ? Number(expRaw) : undefined,
            });
          }}
        >
          <FormField label={t.search}>
            <input name="search" type="search" maxLength={80} />
          </FormField>
          <FormField label={d('category')}>
            <select name="category" defaultValue="">
              <option value="">{tr('Tümü', 'All', 'Alle')}</option>
              {documentCategorySchema.options.map(cat => (
                <option key={cat} value={cat}>{d(cat)}</option>
              ))}
            </select>
          </FormField>
          <FormField label={t.status}>
            <select name="status" defaultValue="">
              <option value="">{tr('Tümü', 'All', 'Alle')}</option>
              {documentLifecycleStatusSchema.options.map(st => (
                <option key={st} value={st}>{d(st)}</option>
              ))}
            </select>
          </FormField>
          <FormField label={tr('Doğrulama', 'Verification', 'Prüfung')}>
            <select name="verificationStatus" defaultValue="">
              <option value="">{tr('Tümü', 'All', 'Alle')}</option>
              {documentVerificationStatusSchema.options.map(vs => (
                <option key={vs} value={vs}>{d(vs)}</option>
              ))}
            </select>
          </FormField>
          <FormField label={tr('Süre (gün)', 'Expiring (days)', 'Ablauf (Tage)')}>
            <input name="expiringWithinDays" type="number" min={1} max={365} />
          </FormField>
          <Button className="secondary" type="submit">{t.search}</Button>
        </form>
      </FilterBar>

      <OperationResult
        pending={listQuery.isPending}
        error={listQuery.error}
        retry={() => {
          if (listQuery.error instanceof ApiError && listQuery.error.status === 401) expire();
          else void listQuery.refetch();
        }}
        empty={items.length === 0}
      />

      {listQuery.data && items.length > 0 && (
        <>
          <OperationTable
            title={d('tabArchive')}
            items={items}
            fields={[
              {
                id: 'title',
                label: d('documentTitle'),
                render: doc => (
                  <>
                    <strong>{doc.title}</strong>
                    <small>{d(doc.category)}{doc.documentNumber ? ` · #${doc.documentNumber}` : ''}</small>
                  </>
                ),
              },
              {
                id: 'lifecycle',
                label: t.status,
                render: doc => (
                  <div className="docs-badge-row">
                    <StatusBadge muted={doc.status !== 'ACTIVE'}>{labelOrKey(doc.status)}</StatusBadge>
                    {doc.versions?.[0] && (
                      <StatusBadge muted={doc.versions[0].quarantined || doc.versions[0].scanStatus !== 'CLEAN'}>
                        {doc.versions[0].quarantined
                          ? d('QUARANTINED')
                          : doc.versions[0].scanStatus === 'CLEAN'
                            ? d('CLEAN')
                            : d('QUARANTINE_RELEASED_UNSCANNED')}
                      </StatusBadge>
                    )}
                  </div>
                ),
              },
              {
                id: 'verification',
                label: tr('Doğrulama', 'Verification', 'Prüfung'),
                render: doc => (
                  <>
                    <StatusBadge muted={doc.verificationStatus !== 'VERIFIED'}>
                      {labelOrKey(doc.verificationStatus)}
                    </StatusBadge>
                    <small>{labelOrKey(doc.verificationSourceLevel)}</small>
                  </>
                ),
              },
              {
                id: 'validUntil',
                label: d('validUntil'),
                render: doc => doc.validUntil ?? '—',
              },
              {
                id: 'actions',
                label: t.actions,
                render: doc => (
                  <Button className="secondary" type="button" onClick={() => setSelectedDocId(doc.id)}>
                    {tr('Detaylar', 'Details', 'Details')}
                  </Button>
                ),
              },
            ]}
          />
          <OperationPager {...listQuery.data} change={page => setFilters(f => ({ ...f, page }))} />
        </>
      )}

      {uploadOpen && (
        <UploadDocumentDialog
          organizationId={organization.id}
          demo={demo}
          prefill={initialUploadPrefill}
          close={() => {
            setUploadOpen(false);
            clearUploadPrefill();
          }}
          onUploaded={async doc => {
            setUploadOpen(false);
            clearUploadPrefill();
            await client.invalidateQueries({ queryKey: key });
            setSelectedDocId(doc.id);
            setToast(tr('Belge yüklendi (karantinada güvenli depolandı).', 'Document uploaded (stored in quarantine).', 'Dokument hochgeladen (in Quarantäne).'));
          }}
          onExpire={expire}
        />
      )}

      {selectedDocId && detailQuery.data && (
        <DocumentDetailDialog
          doc={detailQuery.data}
          organizationId={organization.id}
          isAdmin={isAdmin}
          canWrite={canWrite}
          isViewer={isViewer}
          demo={demo}
          close={() => setSelectedDocId(null)}
          onChanged={async msg => {
            await client.invalidateQueries({ queryKey: key });
            await detailQuery.refetch();
            if (msg) setToast(msg);
          }}
          onCreateInvoiceFromExtraction={prefill => {
            setSelectedDocId(null);
            onCreateInvoiceFromExtraction(prefill);
          }}
          onExpire={expire}
        />
      )}

      {selectedDocId && detailQuery.error && (
        <Dialog open visibleTitle title={tr('Hata', 'Error', 'Fehler')} onOpenChange={() => setSelectedDocId(null)} className="private-workspace private-dialog" closeLabel={t.close}>
          <div className="private-panel">
            <p role="alert">{errorText(detailQuery.error)}</p>
          </div>
        </Dialog>
      )}
    </section>
  );
}

function UploadDocumentDialog({
  organizationId,
  demo,
  prefill,
  close,
  onUploaded,
  onExpire,
}: {
  organizationId: string;
  demo?: boolean;
  prefill: { category?: DocumentCategory; entityKind?: DocumentEntityKind; entityId?: string } | null;
  close: () => void;
  onUploaded: (doc: DocumentView) => Promise<void>;
  onExpire: () => void;
}) {
  const request = useWorkspaceRequest();
  const docsApi = useDocumentsApi(request);
  const { t, d, tr, errorText } = useDocumentsCopy();
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    setFileError(null);
    const f = e.target.files?.[0] ?? null;
    if (!f) {
      setSelectedFile(null);
      return;
    }
    const inferred = inferAllowedMimeType(f);
    if (!inferred) {
      setFileError(d('invalidFileType'));
      setSelectedFile(null);
      return;
    }
    if (f.size > 10 * 1024 * 1024 || f.size === 0) {
      setFileError(d('fileTooLarge'));
      setSelectedFile(null);
      return;
    }
    setSelectedFile(f);
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    setSubmitError(null);
    const entityKind = String(fd.get('entityKind') ?? '').trim();
    const entityId = String(fd.get('entityId') ?? '').trim();
    const links = [];
    if (entityKind || entityId) {
      const link = documentLinkInputSchema.safeParse({ entityKind, entityId });
      if (!link.success) {
        setSubmitError(d('invalidDocumentLink'));
        return;
      }
      links.push(link.data);
    }
    if (!selectedFile) {
      setSubmitError(d('missingFile'));
      return;
    }
    const mimeType = inferAllowedMimeType(selectedFile);
    if (!mimeType) {
      setSubmitError(d('invalidFileType'));
      return;
    }

    const bytes = new Uint8Array(await selectedFile.arrayBuffer());
    const preflight = preflightUploadFile(bytes, mimeType);
    if (!preflight.ok) {
      setSubmitError(preflight.code === 'SIZE' ? d('fileTooLarge') : d('invalidFileType'));
      return;
    }

    setBusy(true);
    try {
      const created = await docsApi.createDocument(organizationId, {
        category: documentCategorySchema.parse(fd.get('category')),
        title: String(fd.get('title') ?? '').trim(),
        documentNumber: String(fd.get('documentNumber') ?? '').trim() || null,
        issuingAuthority: String(fd.get('issuingAuthority') ?? '').trim() || null,
        issueDate: String(fd.get('issueDate') ?? '').trim() || null,
        validFrom: String(fd.get('validFrom') ?? '').trim() || null,
        validUntil: String(fd.get('validUntil') ?? '').trim() || null,
        containsPersonalData: fd.get('containsPersonalData') === 'on',
        originalFileName: selectedFile.name,
        mimeType: preflight.mimeType,
        links,
      });

      const uploaded = await uploadDocumentBytes({
        demo,
        organizationId,
        uploadPath: created.uploadPath,
        bytes,
        mimeType: preflight.mimeType,
        request,
      });

      await onUploaded(uploaded.document);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onExpire();
      else setSubmitError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open drawer visibleTitle title={d('uploadDocument')} onOpenChange={open => { if (!open && !busy) close(); }} className="private-workspace private-dialog" closeLabel={t.close}>
      <form className="private-panel private-form" onSubmit={handleSubmit}>
        <p className="finance-meta">{d('uploadStepInfo')}</p>
        <FormField label={d('category')}>
          <select name="category" defaultValue={prefill?.category ?? 'CMR'}>
            {documentCategorySchema.options.map(cat => (
              <option key={cat} value={cat}>{d(cat)}</option>
            ))}
          </select>
        </FormField>
        <FormField label={d('documentTitle')}>
          <input name="title" required maxLength={160} />
        </FormField>
        <div className="operations-form-grid">
          <FormField label={d('documentNumber')}>
            <input name="documentNumber" maxLength={80} />
          </FormField>
          <FormField label={d('issuingAuthority')}>
            <input name="issuingAuthority" maxLength={120} />
          </FormField>
          <FormField label={d('issueDate')}>
            <input name="issueDate" type="date" />
          </FormField>
          <FormField label={d('validFrom')}>
            <input name="validFrom" type="date" />
          </FormField>
          <FormField label={d('validUntil')}>
            <input name="validUntil" type="date" />
          </FormField>
          <FormField label={d('linkEntity')}>
            <select name="entityKind" defaultValue={prefill?.entityKind ?? ''}>
              <option value="">{tr('Yok', 'None', 'Keine')}</option>
              {documentEntityKindSchema.options.map(ek => (
                <option key={ek} value={ek}>{d(ek)}</option>
              ))}
            </select>
          </FormField>
        </div>
        <FormField label={d('entityId')}>
          <input name="entityId" defaultValue={prefill?.entityId ?? ''} placeholder="UUID" />
        </FormField>
        <label className="market-check">
          <input type="checkbox" name="containsPersonalData" />
          <span>{d('containsPersonalData')}</span>
        </label>
        <FormField label={d('selectFile')}>
          <input
            type="file"
            accept={allowedDocumentMimeTypeSchema.options.join(',')}
            onChange={handleFileChange}
            required
          />
        </FormField>
        {fileError && <p role="alert">{fileError}</p>}
        {submitError && <p role="alert">{submitError}</p>}
        <div className="private-actions">
          <Button className="secondary" type="button" onClick={close} disabled={busy}>{t.cancel}</Button>
          <Button type="submit" disabled={busy}>{busy ? t.loading : d('uploadDocument')}</Button>
        </div>
      </form>
    </Dialog>
  );
}

function DocumentDetailDialog({
  doc,
  organizationId,
  isAdmin,
  canWrite,
  isViewer,
  demo,
  close,
  onChanged,
  onCreateInvoiceFromExtraction,
  onExpire,
}: {
  doc: DocumentView;
  organizationId: string;
  isAdmin: boolean;
  canWrite: boolean;
  isViewer: boolean;
  demo?: boolean;
  close: () => void;
  onChanged: (msg?: string) => Promise<void>;
  onCreateInvoiceFromExtraction: (prefill: ExtractionInvoicePrefill) => void;
  onExpire: () => void;
}) {
  const request = useWorkspaceRequest();
  const docsApi = useDocumentsApi(request);
  const { t, d, tr, labelOrKey, errorText } = useDocumentsCopy();
  const [actionError, setActionError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [newVerBusy, setNewVerBusy] = useState(false);

  const extractionsQuery = useQuery({
    queryKey: ['doc-extractions', organizationId, doc.id],
    queryFn: ({ signal }) => docsApi.getExtractions(organizationId, doc.id, signal),
  });

  const latestVersion = doc.versions?.[0];

  const verifyMut = useMutation({
    mutationFn: (form: FormData) => {
      const nextStatus = documentVerificationStatusSchema.exclude(['UNVERIFIED']).parse(form.get('verificationStatus'));
      const rawAmt = String(form.get('verifiedAmount') ?? '').trim();
      const rawCur = String(form.get('verifiedCurrency') ?? '').trim();
      const rawTax = String(form.get('verifiedTaxBasis') ?? '').trim();
      const hasFinMeta = nextStatus === 'VERIFIED' && Boolean(rawAmt);
      return docsApi.verifyDocument(organizationId, doc.id, {
        verificationStatus: nextStatus,
        verificationSourceLevel: documentVerificationSourceLevelSchema.parse(form.get('verificationSourceLevel')),
        verificationNote: String(form.get('verificationNote') ?? '').trim() || null,
        ...(hasFinMeta
          ? {
              verifiedAmount: rawAmt,
              verifiedCurrency: financeCurrency.parse(rawCur || 'EUR'),
              verifiedTaxBasis: (rawTax === 'GROSS' ? 'GROSS' : 'NET') as 'NET' | 'GROSS',
            }
          : {}),
        version: doc.version,
      });
    },
    onSuccess: async () => {
      setActionError(null);
      await onChanged(tr('Doğrulama durumu güncellendi.', 'Verification updated.', 'Prüfstatus aktualisiert.'));
    },
    onError: err => {
      if (err instanceof ApiError && err.status === 401) onExpire();
      else setActionError(errorText(err));
    },
  });

  const releaseQuarantineMut = useMutation({
    mutationFn: (payload: { versionId: string; reason: string }) =>
      docsApi.releaseQuarantine(organizationId, doc.id, payload.versionId, {
        acknowledgeUnscannedRisk: true,
        reason: payload.reason,
      }),
    onSuccess: async () => {
      setActionError(null);
      await onChanged(tr('Temiz tarama sonucu alındı ve karantina kaldırıldı.', 'Clean scan completed. Quarantine released.', 'Virenscan ohne Befund. Quarantäne aufgehoben.'));
    },
    onError: err => {
      if (err instanceof ApiError && err.status === 401) onExpire();
      else setActionError(errorText(err));
    },
  });

  const shareMut = useMutation({
    mutationFn: (form: FormData) =>
      docsApi.createShare(organizationId, doc.id, {
        targetOrgId: String(form.get('targetOrgId') ?? '').trim() || null,
        bookingId: String(form.get('bookingId') ?? '').trim() || null,
        allowDownload: form.get('allowDownload') === 'on',
      }),
    onSuccess: async () => {
      setActionError(null);
      await onChanged(tr('Paylaşım oluşturuldu.', 'Share created.', 'Freigabe erstellt.'));
    },
    onError: err => {
      if (err instanceof ApiError && err.status === 401) onExpire();
      else setActionError(errorText(err));
    },
  });

  const revokeShareMut = useMutation({
    mutationFn: (shareId: string) => docsApi.revokeShare(organizationId, doc.id, shareId),
    onSuccess: async () => {
      setActionError(null);
      await onChanged(tr('Paylaşım hemen iptal edildi.', 'Share revoked immediately.', 'Freigabe sofort widerrufen.'));
    },
    onError: err => {
      if (err instanceof ApiError && err.status === 401) onExpire();
      else setActionError(errorText(err));
    },
  });

  const anonymizeMut = useMutation({
    mutationFn: (reason: string) =>
      docsApi.anonymizeDocument(organizationId, doc.id, { reason, version: doc.version }),
    onSuccess: async () => {
      setActionError(null);
      await onChanged(tr('Kişisel veriler anonimleştirildi (KVKK).', 'Personal data anonymized (GDPR).', 'Personenbezogene Daten anonymisiert.'));
    },
    onError: err => {
      if (err instanceof ApiError && err.status === 401) onExpire();
      else setActionError(errorText(err));
    },
  });

  const extractMut = useMutation({
    mutationFn: (opts: { preferFixture: boolean; fixtureScenario?: 'FUEL_INVOICE' | 'CMR_STANDARD' | 'DRIVER_LICENSE' | 'ADR_CERT' }) =>
      docsApi.startExtraction(organizationId, doc.id, {
        versionId: latestVersion?.id,
        preferFixture: opts.preferFixture,
        fixtureScenario: opts.fixtureScenario,
      }),
    onSuccess: async () => {
      await extractionsQuery.refetch();
      await onChanged(tr('Metin çıkarımı tamamlandı.', 'Extraction completed.', 'Extraktion abgeschlossen.'));
    },
    onError: err => {
      if (err instanceof ApiError && err.status === 401) onExpire();
      else setActionError(errorText(err));
    },
  });

  async function handleDownload(versionId?: string, fileName?: string) {
    setActionError(null);
    setDownloading(true);
    try {
      const tokenRes = await docsApi.issueDownloadToken(organizationId, doc.id, versionId);
      await downloadDocumentByToken({
        demo,
        downloadUrl: tokenRes.downloadUrl,
        fileName: fileName ?? latestVersion?.originalFileName ?? `${doc.title}.bin`,
        demoContent: `Demo Document: ${doc.title}\nCategory: ${doc.category}\nHash: ${latestVersion?.contentHash ?? '—'}`,
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onExpire();
      else setActionError(errorText(err));
    } finally {
      setDownloading(false);
    }
  }

  async function handleNewVersion(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setActionError(null);
    const mimeType = inferAllowedMimeType(file);
    if (!mimeType) {
      setActionError(d('invalidFileType'));
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const preflight = preflightUploadFile(bytes, mimeType);
    if (!preflight.ok) {
      setActionError(preflight.code === 'SIZE' ? d('fileTooLarge') : d('invalidFileType'));
      return;
    }
    setNewVerBusy(true);
    try {
      const created = await docsApi.createVersion(organizationId, doc.id, {
        originalFileName: file.name,
        mimeType: preflight.mimeType,
      });
      await uploadDocumentBytes({
        demo,
        organizationId,
        uploadPath: created.uploadPath,
        bytes,
        mimeType: preflight.mimeType,
        request,
      });
      await onChanged(tr('Yeni immutable sürüm yüklendi.', 'New immutable version uploaded.', 'Neue unveränderliche Version hochgeladen.'));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onExpire();
      else setActionError(errorText(err));
    } finally {
      setNewVerBusy(false);
    }
  }

  return (
    <Dialog open drawer visibleTitle title={doc.title} onOpenChange={open => { if (!open) close(); }} className="private-workspace private-dialog catalog-drawer" closeLabel={t.close}>
      <section className="private-panel operations-detail" data-testid="document-detail-dialog">
        <div className="docs-badge-row" style={{ marginBottom: 12 }}>
          <StatusBadge muted={doc.status !== 'ACTIVE'}>{labelOrKey(doc.status)}</StatusBadge>
          <StatusBadge muted={doc.verificationStatus !== 'VERIFIED'}>{labelOrKey(doc.verificationStatus)}</StatusBadge>
          <StatusBadge muted>{labelOrKey(doc.verificationSourceLevel)}</StatusBadge>
        </div>

        <dl>
          <div><dt>{d('category')}</dt><dd>{d(doc.category)}</dd></div>
          <div><dt>{d('documentNumber')}</dt><dd>{doc.documentNumber ?? '—'}</dd></div>
          <div><dt>{d('issuingAuthority')}</dt><dd>{doc.issuingAuthority ?? '—'}</dd></div>
          <div><dt>{d('validUntil')}</dt><dd>{doc.validUntil ?? '—'}</dd></div>
          <div><dt>{d('containsPersonalData')}</dt><dd>{doc.containsPersonalData ? tr('Evet', 'Yes', 'Ja') : tr('Hayır', 'No', 'Nein')}</dd></div>
          <div><dt>{tr('Saklama Kilidi', 'Retention Until', 'Aufbewahrung bis')}</dt><dd>{doc.retentionUntil?.slice(0, 10) ?? '—'}</dd></div>
          {doc.verifiedAmount && (
            <div>
              <dt>{tr('Doğrulanmış Tutar', 'Verified Amount', 'Verifizierter Betrag')}</dt>
              <dd data-testid="doc-verified-financial-badge">
                <strong>{doc.verifiedAmount} {doc.verifiedCurrency} ({doc.verifiedTaxBasis})</strong>
              </dd>
            </div>
          )}
        </dl>

        {actionError && <p role="alert" style={{ marginTop: 10 }}>{actionError}</p>}

        {latestVersion && (
          <div className="private-actions" style={{ marginTop: 12 }}>
            <Button
              type="button"
              disabled={downloading}
              onClick={() => void handleDownload(latestVersion.id, latestVersion.originalFileName)}
            >
              <Download size={16} aria-hidden="true" />
              {downloading ? t.loading : d('downloadTokenBtn')}
            </Button>
            {canWrite && doc.status !== 'CANCELLED' && doc.status !== 'ANONYMIZED' && (
              <label className="button secondary" style={{ cursor: 'pointer' }}>
                {newVerBusy ? t.loading : d('uploadNewVersion')}
                <input
                  type="file"
                  hidden
                  accept={allowedDocumentMimeTypeSchema.options.join(',')}
                  onChange={handleNewVersion}
                  disabled={newVerBusy}
                />
              </label>
            )}
          </div>
        )}

        {doc.versions && doc.versions.length > 0 && (
          <div className="operations-history" style={{ marginTop: 14 }}>
            <h3>{d('versions')}</h3>
            <ul>
              {doc.versions.map(ver => (
                <li key={ver.id}>
                  <strong>v{ver.versionNumber} · {ver.originalFileName}</strong> ({ver.sizeBytes} bytes)
                  <div className="docs-badge-row" style={{ marginTop: 4 }}>
                    <StatusBadge muted={ver.quarantined || ver.scanStatus !== 'CLEAN'}>
                      {ver.quarantined
                        ? d('QUARANTINED')
                        : ver.scanStatus === 'CLEAN'
                          ? d('CLEAN')
                          : d('QUARANTINE_RELEASED_UNSCANNED')}
                    </StatusBadge>
                    <StatusBadge muted>{labelOrKey(ver.scanStatus)}</StatusBadge>
                  </div>
                  <p className="finance-meta">{d('contentHash')}: <code>{ver.contentHash}</code></p>
                  {ver.quarantined && isAdmin && ver.scanStatus !== 'INFECTED' && (
                    <form
                      className="docs-compliance-box"
                      style={{ marginTop: 8 }}
                      onSubmit={e => {
                        e.preventDefault();
                        const fd = new FormData(e.currentTarget);
                        releaseQuarantineMut.mutate({
                          versionId: ver.id,
                          reason: String(fd.get('reason') ?? '').trim(),
                        });
                      }}
                    >
                      <p className="finance-meta">{d('quarantineBlockedNote')}</p>
                      <label className="market-check">
                        <input type="checkbox" name="acknowledgeUnscannedRisk" required />
                        <span>{d('acknowledgeRisk')}</span>
                      </label>
                      <FormField label={d('reason')}>
                        <input name="reason" required minLength={3} maxLength={240} />
                      </FormField>
                      <Button type="submit" className="secondary" disabled={releaseQuarantineMut.isPending} style={{ marginTop: 6 }}>
                        <LockOpen size={15} aria-hidden="true" /> {d('releaseQuarantine')}
                      </Button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {isAdmin && doc.status !== 'ANONYMIZED' && doc.status !== 'CANCELLED' && (
          <form
            className="private-form docs-compliance-box"
            style={{ marginTop: 14 }}
            onSubmit={e => {
              e.preventDefault();
              verifyMut.mutate(new FormData(e.currentTarget));
            }}
          >
            <h3><ShieldCheck size={16} aria-hidden="true" /> {d('verifyDocument')}</h3>
            <p className="finance-meta">{d('verificationLevelNote')}</p>
            <div className="operations-form-grid">
              <FormField label={tr('Doğrulama Durumu', 'Verification Status', 'Prüfstatus')}>
                <select name="verificationStatus" defaultValue={doc.verificationStatus === 'UNVERIFIED' ? 'VERIFIED' : doc.verificationStatus}>
                  {(['PENDING_REVIEW', 'VERIFIED', 'REJECTED', 'EXPIRED', 'VERIFICATION_UNAVAILABLE'] as const).map(st => (
                    <option key={st} value={st}>{d(st)}</option>
                  ))}
                </select>
              </FormField>
              <FormField label={tr('Doğrulama Kaynağı', 'Source Level', 'Prüfquelle')}>
                <select name="verificationSourceLevel" defaultValue="MANUAL_INTERNAL_REVIEW">
                  {documentVerificationSourceLevelSchema.options.map(lvl => (
                    <option key={lvl} value={lvl}>{d(lvl)}</option>
                  ))}
                </select>
              </FormField>
            </div>
            <FormField label={d('verificationNote')}>
              <input name="verificationNote" maxLength={500} defaultValue={doc.verificationNote ?? ''} />
            </FormField>
            {['INVOICE', 'TRANSPORT_CONTRACT', 'WAYBILL', 'FUEL_RECEIPT', 'TOLL_RECEIPT', 'OTHER'].includes(doc.category) && (
              <div className="operations-form-grid" data-testid="doc-financial-verify-fields">
                <FormField label={tr('Doğrulanmış Tutar (Opsiyonel)', 'Verified Amount (Optional)', 'Verifizierter Betrag (Optional)')}>
                  <input name="verifiedAmount" inputMode="decimal" defaultValue={doc.verifiedAmount ?? ''} placeholder="1500.00" />
                </FormField>
                <FormField label={tr('Para Birimi', 'Currency', 'Währung')}>
                  <select name="verifiedCurrency" defaultValue={doc.verifiedCurrency ?? 'EUR'}>
                    {financeCurrency.options.map(c => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </FormField>
                <FormField label={tr('Vergi Bazı', 'Tax Basis', 'Steuerbasis')}>
                  <select name="verifiedTaxBasis" defaultValue={doc.verifiedTaxBasis ?? 'NET'}>
                    <option value="NET">NET</option>
                    <option value="GROSS">GROSS</option>
                  </select>
                </FormField>
              </div>
            )}
            <Button type="submit" disabled={verifyMut.isPending}>{d('verifyDocument')}</Button>
          </form>
        )}

        {canWrite && !isViewer && doc.status !== 'ANONYMIZED' && doc.status !== 'CANCELLED' && (
          <div className="docs-compliance-box" style={{ marginTop: 14 }}>
            <h3><Share2 size={16} aria-hidden="true" /> {d('shareDocument')}</h3>
            <form
              className="private-form"
              onSubmit={e => {
                e.preventDefault();
                shareMut.mutate(new FormData(e.currentTarget));
              }}
            >
              <div className="operations-form-grid">
                <FormField label={d('targetOrgId')}>
                  <input name="targetOrgId" placeholder="UUID" />
                </FormField>
                <FormField label={d('bookingId')}>
                  <input name="bookingId" placeholder="UUID" />
                </FormField>
              </div>
              <label className="market-check">
                <input type="checkbox" name="allowDownload" defaultChecked />
                <span>{d('allowDownload')}</span>
              </label>
              <Button className="secondary" type="submit" disabled={shareMut.isPending}>{d('shareDocument')}</Button>
            </form>
            {doc.shares && doc.shares.length > 0 && (
              <ul className="account-records" style={{ marginTop: 10 }}>
                {doc.shares.map(sh => (
                  <li key={sh.id}>
                    <div style={{ flex: '1 1 200px' }}>
                      <span>{tr('Hedef:', 'Target:', 'Ziel:')} {sh.targetOrgId ?? sh.bookingId ?? sh.tripId ?? '—'}</span>
                      <small style={{ display: 'block' }}>{sh.revokedAt ? `${d('revokedAt')}: ${sh.revokedAt}` : d('ACTIVE')}</small>
                    </div>
                    {!sh.revokedAt && (
                      <Button className="secondary button-danger" type="button" onClick={() => revokeShareMut.mutate(sh.id)}>
                        {d('revokeShare')}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {!isViewer && (
          <OcrExtractionSection
            doc={doc}
            organizationId={organizationId}
            canWrite={canWrite}
            canCreateInvoice={isAdmin}
            demo={demo}
            jobs={extractionsQuery.data ?? []}
            onRunExtract={(preferFixture, fixtureScenario) => extractMut.mutate({ preferFixture, fixtureScenario })}
            extracting={extractMut.isPending}
            onApproved={async () => {
              await extractionsQuery.refetch();
              await onChanged(tr('Çıkarım alanları onaylandı.', 'Extraction fields approved.', 'Extraktionsfelder freigegeben.'));
            }}
            onCreateInvoiceFromExtraction={onCreateInvoiceFromExtraction}
            onExpire={onExpire}
          />
        )}

        {isAdmin && doc.status !== 'ANONYMIZED' && (
          <form
            className="private-form docs-compliance-box"
            style={{ marginTop: 14 }}
            onSubmit={e => {
              e.preventDefault();
              const reason = String(new FormData(e.currentTarget).get('reason') ?? '').trim();
              if (reason.length >= 3) anonymizeMut.mutate(reason);
            }}
          >
            <h3><UserX size={16} aria-hidden="true" /> {d('anonymizeBtn')}</h3>
            <FormField label={d('reason')}>
              <input name="reason" required minLength={3} maxLength={240} />
            </FormField>
            <Button className="secondary button-danger" type="submit" disabled={anonymizeMut.isPending}>
              {d('anonymizeBtn')}
            </Button>
          </form>
        )}
      </section>
    </Dialog>
  );
}

function OcrExtractionSection({
  doc,
  organizationId,
  canWrite,
  canCreateInvoice,
  demo,
  jobs,
  onRunExtract,
  extracting,
  onApproved,
  onCreateInvoiceFromExtraction,
  onExpire,
}: {
  doc: DocumentView;
  organizationId: string;
  canWrite: boolean;
  canCreateInvoice: boolean;
  demo?: boolean;
  jobs: DocumentExtractionJobView[];
  onRunExtract: (preferFixture: boolean, fixtureScenario?: 'FUEL_INVOICE' | 'CMR_STANDARD' | 'DRIVER_LICENSE' | 'ADR_CERT') => void;
  extracting: boolean;
  onApproved: () => Promise<void>;
  onCreateInvoiceFromExtraction: (prefill: ExtractionInvoicePrefill) => void;
  onExpire: () => void;
}) {
  const request = useWorkspaceRequest();
  const docsApi = useDocumentsApi(request);
  const { d, tr, labelOrKey, errorText } = useDocumentsCopy();
  const [fieldEdits, setFieldEdits] = useState<Record<string, { status: 'APPROVED' | 'CORRECTED' | 'REJECTED'; correctedValue: string }>>({});
  const [approveErr, setApproveErr] = useState<string | null>(null);

  const latestJob = jobs[0];

  const approveMut = useMutation({
    mutationFn: (job: DocumentExtractionJobView) => {
      const fields = (job.fields ?? []).map(f => {
        const edit = fieldEdits[f.id];
        const status = edit?.status ?? 'APPROVED';
        return {
          fieldId: f.id,
          approvalStatus: status,
          correctedValue: status === 'CORRECTED' ? (edit?.correctedValue || f.normalizedValue || f.rawText) : null,
        };
      });
      return docsApi.approveExtraction(organizationId, job.id, { fields });
    },
    onSuccess: async () => {
      setApproveErr(null);
      await onApproved();
    },
    onError: err => {
      if (err instanceof ApiError && err.status === 401) onExpire();
      else setApproveErr(errorText(err));
    },
  });

  function buildInvoicePrefill(job: DocumentExtractionJobView): ExtractionInvoicePrefill {
    const getVal = (key: string) => {
      const field = job.fields?.find(f => f.fieldKey === key);
      if (!field) return undefined;
      return field.correctedValue ?? field.normalizedValue ?? field.rawText;
    };
    return {
      documentId: doc.id,
      issuerName: getVal('issuerName'),
      invoiceNumber: getVal('invoiceNumber'),
      invoiceDate: getVal('invoiceDate'),
      netAmount: getVal('netAmount'),
      taxAmount: getVal('taxAmount'),
      grossAmount: getVal('grossAmount'),
      category: doc.category === 'FUEL_RECEIPT' ? 'FUEL' : doc.category === 'TOLL_RECEIPT' ? 'TOLL' : 'OTHER',
    };
  }

  return (
    <div className="docs-compliance-box" style={{ marginTop: 14 }} data-testid="ocr-extraction-panel">
      <h3><FileSearch size={16} aria-hidden="true" /> {d('ocrTitle')}</h3>
      <p className="finance-meta">{d('ocrHumanGate')}</p>

      {canWrite && (
        <div className="private-actions" style={{ marginBlock: 8 }}>
          <Button className="secondary" type="button" disabled={extracting} onClick={() => onRunExtract(false)}>
            {d('runExtraction')}
          </Button>
          {demo && (
            <Button className="secondary" type="button" disabled={extracting} onClick={() => onRunExtract(true, 'FUEL_INVOICE')}>
              {d('runDemoFixture')}
            </Button>
          )}
        </div>
      )}

      {latestJob && (
        <div style={{ marginTop: 10 }}>
          <div className="docs-badge-row" style={{ marginBottom: 8 }}>
            <StatusBadge muted={latestJob.status !== 'APPROVED'}>{labelOrKey(latestJob.status)}</StatusBadge>
            <span>{latestJob.providerId} ({latestJob.modelVersion})</span>
            <span>{tr('Sayfa:', 'Pages:', 'Seiten:')} {latestJob.pageCount}</span>
          </div>

          {latestJob.status === 'BLOCKED_ENGINE_UNAVAILABLE' && (
            <p className="finance-notice">
              <ShieldAlert size={16} aria-hidden="true" /> {d('ocrEngineBlocked')}
            </p>
          )}

          {latestJob.fields && latestJob.fields.length > 0 && (
            <>
              <div className="docs-extraction-grid">
                {latestJob.fields.map(field => {
                  const current = fieldEdits[field.id] ?? {
                    status: field.approvalStatus === 'CORRECTED' || field.approvalStatus === 'REJECTED' ? field.approvalStatus : 'APPROVED',
                    correctedValue: field.correctedValue ?? field.normalizedValue ?? field.rawText,
                  };
                  return (
                    <div className="private-panel" key={field.id} style={{ padding: 10, margin: 0 }}>
                      <div className="private-section-head" style={{ marginBottom: 4 }}>
                        <strong>{field.fieldKey}</strong>
                        <StatusBadge muted={field.approvalStatus === 'PENDING'}>{labelOrKey(field.approvalStatus)}</StatusBadge>
                      </div>
                      <p className="finance-meta">
                        {tr('Ham Metin:', 'Raw:', 'Rohtext:')} {field.rawText} · p.{field.pageNumber} ({field.extractionMethod})
                      </p>
                      <p className="finance-meta">
                        {tr('Güven:', 'Confidence:', 'Konfidenz:')}{' '}
                        {field.engineConfidence !== null ? `${Math.round(field.engineConfidence * 100)}%` : d('ocrConfidenceUnavailable')}
                      </p>
                      {canWrite && latestJob.status !== 'APPROVED' && (
                        <div className="operations-form-grid" style={{ marginTop: 6 }}>
                          <FormField label={tr('Karar', 'Decision', 'Entscheidung')}>
                            <select
                              value={current.status}
                              onChange={e =>
                                setFieldEdits(prev => ({
                                  ...prev,
                                  [field.id]: { ...current, status: e.target.value as 'APPROVED' | 'CORRECTED' | 'REJECTED' },
                                }))
                              }
                            >
                              <option value="APPROVED">{d('APPROVED')}</option>
                              <option value="CORRECTED">{d('CORRECTED')}</option>
                              <option value="REJECTED">{d('REJECTED')}</option>
                            </select>
                          </FormField>
                          {current.status === 'CORRECTED' && (
                            <FormField label={tr('Düzeltilen Değer', 'Corrected Value', 'Korrigierter Wert')}>
                              <input
                                value={current.correctedValue}
                                onChange={e =>
                                  setFieldEdits(prev => ({
                                    ...prev,
                                    [field.id]: { ...current, correctedValue: e.target.value },
                                  }))
                                }
                              />
                            </FormField>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {approveErr && <p role="alert">{approveErr}</p>}
              <div className="private-actions" style={{ marginTop: 10 }}>
                {canWrite && latestJob.status !== 'APPROVED' && (
                  <Button type="button" onClick={() => approveMut.mutate(latestJob)} disabled={approveMut.isPending}>
                    <CheckCircle2 size={16} aria-hidden="true" /> {d('approveExtractionBtn')}
                  </Button>
                )}
                {canCreateInvoice && latestJob.status === 'APPROVED' && ['INVOICE', 'FUEL_RECEIPT', 'TOLL_RECEIPT'].includes(doc.category) && (
                  <Button type="button" onClick={() => onCreateInvoiceFromExtraction(buildInvoicePrefill(latestJob))}>
                    {d('createInvoiceFromOcr')}
                  </Button>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function ComplianceRulesPanel({
  organization,
  userId,
  expire,
  onQuickUpload,
}: OperationContext & { onQuickUpload: (item: EvaluatedRequirementItem) => void }) {
  const request = useWorkspaceRequest();
  const docsApi = useDocumentsApi(request);
  const { operationApi } = useOperationsApi();
  const { t, d, tr, labelOrKey, errorText } = useDocumentsCopy();
  const isAdmin = organization.role === 'OWNER' || organization.role === 'ADMIN';
  const isViewer = organization.role === 'VIEWER';

  const today = new Date().toISOString().slice(0, 10);
  const [plannedDate, setPlannedDate] = useState(today);
  const [vehicleId, setVehicleId] = useState('');
  const [driverId, setDriverId] = useState('');
  const [routeCountriesText, setRouteCountriesText] = useState('TR,BG,DE');
  const [adrRequired, setAdrRequired] = useState(false);
  const [isInternational, setIsInternational] = useState(true);

  const vehiclesQuery = useQuery({
    queryKey: [...operationKey(userId, organization.id), 'vehicles', 'compliance'],
    queryFn: ({ signal }) => operationApi.vehicles(organization.id, { limit: 50 }, signal),
  });
  const driversQuery = useQuery({
    queryKey: [...operationKey(userId, organization.id), 'drivers', 'compliance'],
    queryFn: ({ signal }) => operationApi.drivers(organization.id, { limit: 50 }, signal),
  });
  const rulesQuery = useQuery({
    queryKey: [...operationKey(userId, organization.id), 'requirement-rules'],
    queryFn: ({ signal }) => docsApi.listRequirementRules(organization.id, signal),
  });

  const evalMut = useMutation({
    mutationFn: () => {
      const routeCountries = routeCountriesText
        .split(',')
        .map(s => s.trim().toUpperCase())
        .filter(s => s.length === 2);
      return docsApi.evaluateRequirements(organization.id, {
        todayUtc: today,
        plannedTransportDate: plannedDate,
        vehicleId: vehicleId || undefined,
        driverId: driverId || undefined,
        routeCountries,
        adrRequired,
        isInternational,
      });
    },
    onError: err => { if (err instanceof ApiError && err.status === 401) expire(); },
  });

  const createRuleMut = useMutation({
    mutationFn: (form: FormData) =>
      docsApi.createRequirementRule(organization.id, {
        ruleKey: String(form.get('ruleKey') ?? '').trim(),
        ruleVersion: 1,
        scopeKind: requirementScopeKindSchema.parse(form.get('scopeKind')),
        countryCode: String(form.get('countryCode') ?? '').trim().toUpperCase() || null,
        requiredCategory: documentCategorySchema.parse(form.get('requiredCategory')),
        conditionExpr: { adrRequired: form.get('adrRequired') === 'on' },
        expiringWarningDays: Number(form.get('expiringWarningDays') || 30),
        legalSource: String(form.get('legalSource') ?? '').trim(),
        effectiveFrom: String(form.get('effectiveFrom') ?? today).trim(),
        isActive: true,
      }),
    onSuccess: () => {
      evalMut.reset();
      void rulesQuery.refetch();
    },
    onError: err => { if (err instanceof ApiError && err.status === 401) expire(); },
  });

  const evaluation = evalMut.data;

  return (
    <section className="docs-workspace" data-testid="compliance-rules-panel">
      <div className="private-panel" onChangeCapture={() => evalMut.reset()}>
        <h2>{d('tabCompliance')}</h2>
        <div className="operations-form-grid">
          <FormField label={d('todayUtc')}>
            <input value={today} readOnly />
          </FormField>
          <FormField label={d('plannedTransportDate')}>
            <input type="date" value={plannedDate} onChange={e => setPlannedDate(e.target.value)} />
          </FormField>
          <FormField label={d('VEHICLE')}>
            <select value={vehicleId} onChange={e => setVehicleId(e.target.value)}>
              <option value="">{tr('Seçili değil', 'None', 'Keine')}</option>
              {(vehiclesQuery.data?.items ?? []).map(v => (
                <option key={v.id} value={v.id}>{v.plate} ({v.type})</option>
              ))}
            </select>
          </FormField>
          <FormField label={d('DRIVER')}>
            <select value={driverId} onChange={e => setDriverId(e.target.value)}>
              <option value="">{tr('Seçili değil', 'None', 'Keine')}</option>
              {(driversQuery.data?.items ?? []).map(dr => (
                <option key={dr.id} value={dr.id}>{dr.firstName} {dr.lastName}</option>
              ))}
            </select>
          </FormField>
          <FormField label={d('routeCountries')}>
            <input value={routeCountriesText} onChange={e => setRouteCountriesText(e.target.value)} />
          </FormField>
        </div>
        <div className="private-actions" style={{ marginBlock: 12 }}>
          <label className="market-check">
            <input type="checkbox" checked={adrRequired} onChange={e => setAdrRequired(e.target.checked)} />
            <span>{d('adrRequired')}</span>
          </label>
          <label className="market-check">
            <input type="checkbox" checked={isInternational} onChange={e => setIsInternational(e.target.checked)} />
            <span>{d('isInternational')}</span>
          </label>
        </div>
        {evalMut.error && <p role="alert">{errorText(evalMut.error)}</p>}
        <Button type="button" onClick={() => evalMut.mutate()} disabled={evalMut.isPending}>
          {evalMut.isPending ? t.loading : d('evaluateCompliance')}
        </Button>
      </div>

      {evaluation && (
        <div className="private-panel">
          <div className="private-section-head">
            <h3>{tr('Değerlendirme Sonucu', 'Compliance Evaluation', 'Prüfergebnis')}</h3>
            <StatusBadge muted={evaluation.overallStatus !== 'COMPLIANT_VERIFIED'}>
              {labelOrKey(evaluation.overallStatus)}
            </StatusBadge>
          </div>
          <div className="finance-metrics" style={{ marginBottom: 14 }}>
            <div><span>{d('MISSING')}</span><strong>{evaluation.missingCount}</strong></div>
            <div><span>{d('EXPIRED')}</span><strong>{evaluation.expiredCount}</strong></div>
            <div><span>{d('EXPIRING_SOON')}</span><strong>{evaluation.expiringSoonCount}</strong></div>
            <div><span>{d('PENDING_REVIEW')}</span><strong>{evaluation.pendingVerificationCount}</strong></div>
          </div>

          <ul className="account-records">
            {evaluation.items.map((item, idx) => (
              <li key={item.ruleKey + idx}>
                <div style={{ flex: '1 1 260px' }}>
                  <strong>{d(item.requiredCategory)}</strong> · {d(item.scopeKind)} {item.countryCode ? `(${item.countryCode})` : ''}
                  <div className="docs-badge-row" style={{ marginTop: 4 }}>
                    <StatusBadge muted={item.complianceStatus !== 'VERIFIED'}>
                      {labelOrKey(item.complianceStatus)}
                    </StatusBadge>
                    <StatusBadge muted>{labelOrKey(item.verificationSourceLevel)}</StatusBadge>
                  </div>
                  <p className="finance-meta">
                    {d('daysToday')}: {item.daysRemainingFromToday ?? '—'} · {d('daysAtTransport')}: {item.daysRemainingAtTransport ?? '—'}
                  </p>
                  <p className="finance-meta">
                    {d('legalSource')}: {item.legalSource} · {d('effectiveFrom')}: {item.effectiveFrom}
                  </p>
                </div>
                {!isViewer && (item.complianceStatus === 'MISSING' || item.complianceStatus === 'EXPIRED' || item.complianceStatus === 'EXPIRING_SOON') && (
                  <Button className="secondary" type="button" onClick={() => onQuickUpload(item)}>
                    {d('uploadDocument')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {isAdmin && (
        <form
          className="private-panel private-form"
          onSubmit={e => {
            e.preventDefault();
            createRuleMut.mutate(new FormData(e.currentTarget));
          }}
        >
          <h3>{d('addRule')}</h3>
          <div className="operations-form-grid">
            <FormField label={tr('Kural Anahtarı', 'Rule Key', 'Regelschlüssel')}><input name="ruleKey" required maxLength={80} /></FormField>
            <FormField label={tr('Kapsam', 'Scope', 'Geltungsbereich')}>
              <select name="scopeKind" defaultValue="VEHICLE">
                {requirementScopeKindSchema.options.map(sk => <option key={sk} value={sk}>{d(sk)}</option>)}
              </select>
            </FormField>
            <FormField label={d('category')}>
              <select name="requiredCategory" defaultValue="INSURANCE_CERTIFICATE">
                {documentCategorySchema.options.map(cat => <option key={cat} value={cat}>{d(cat)}</option>)}
              </select>
            </FormField>
            <FormField label={t.country}><input name="countryCode" maxLength={2} /></FormField>
            <FormField label={d('legalSource')}><input name="legalSource" required maxLength={200} /></FormField>
            <FormField label={d('effectiveFrom')}><input name="effectiveFrom" type="date" defaultValue={today} required /></FormField>
          </div>
          {createRuleMut.error && <p role="alert">{errorText(createRuleMut.error)}</p>}
          <Button className="secondary" type="submit" disabled={createRuleMut.isPending}>{d('addRule')}</Button>
        </form>
      )}
    </section>
  );
}

function RetentionPoliciesPanel({ organization, userId, expire }: OperationContext) {
  const request = useWorkspaceRequest();
  const docsApi = useDocumentsApi(request);
  const { d, tr, errorText } = useDocumentsCopy();
  const isAdmin = organization.role === 'OWNER' || organization.role === 'ADMIN';

  const policiesQuery = useQuery({
    queryKey: [...operationKey(userId, organization.id), 'retention-policies'],
    queryFn: ({ signal }) => docsApi.listRetentionPolicies(organization.id, signal),
  });

  const upsertMut = useMutation({
    mutationFn: (form: FormData) => {
      const anonRaw = String(form.get('anonymizePersonalDataAfterDays') ?? '').trim();
      return docsApi.upsertRetentionPolicy(organization.id, {
        category: documentCategorySchema.parse(form.get('category')),
        retentionDays: Number(form.get('retentionDays') || 3650),
        anonymizePersonalDataAfterDays: anonRaw ? Number(anonRaw) : null,
        legalBasisNote: String(form.get('legalBasisNote') ?? '').trim(),
      });
    },
    onSuccess: () => void policiesQuery.refetch(),
    onError: err => { if (err instanceof ApiError && err.status === 401) expire(); },
  });

  return (
    <section className="docs-workspace" data-testid="retention-policies-panel">
      <div className="private-panel">
        <h2>{d('tabRetention')}</h2>
        <p className="finance-meta">
          {tr(
            'Yasal saklama süresi (retentionUntil) ile kişisel veri anonimleştirme süresi ayrı yönetilir; hash ve audit log referansları kişisel veri tutmadan korunur.',
            'Legal retention locks and personal data anonymization periods are separated so hashes and audit logs remain intact without indefinite PII retention.',
            'Gesetzliche Aufbewahrung und Anonymisierung personenbezogener Daten werden getrennt verwaltet.',
          )}
        </p>
      </div>

      {isAdmin && (
        <form
          className="private-panel private-form"
          onSubmit={e => {
            e.preventDefault();
            upsertMut.mutate(new FormData(e.currentTarget));
          }}
        >
          <div className="operations-form-grid">
            <FormField label={d('category')}>
              <select name="category" defaultValue="DRIVER_LICENSE">
                {documentCategorySchema.options.map(cat => <option key={cat} value={cat}>{d(cat)}</option>)}
              </select>
            </FormField>
            <FormField label={tr('Yasal Saklama (gün)', 'Retention Days', 'Aufbewahrung (Tage)')}>
              <input name="retentionDays" type="number" min={1} max={7300} defaultValue={1825} required />
            </FormField>
            <FormField label={tr('Anonimleştirme (gün)', 'Anonymize PII After Days', 'DSGVO-Anonymisierung (Tage)')}>
              <input name="anonymizePersonalDataAfterDays" type="number" min={1} max={7300} defaultValue={365} />
            </FormField>
            <FormField label={d('legalSource')}>
              <input name="legalBasisNote" required minLength={3} maxLength={300} defaultValue="KVKK / GDPR Art. 5 & 17" />
            </FormField>
          </div>
          {upsertMut.error && <p role="alert">{errorText(upsertMut.error)}</p>}
          <Button type="submit" disabled={upsertMut.isPending}>
            <AlertTriangle size={15} aria-hidden="true" /> {tr('Politikayı Kaydet', 'Save Retention Policy', 'Richtlinie speichern')}
          </Button>
        </form>
      )}

      <div className="private-panel">
        <OperationResult
          pending={policiesQuery.isPending}
          error={policiesQuery.error}
          retry={() => void policiesQuery.refetch()}
          empty={(policiesQuery.data?.length ?? 0) === 0}
        />
        {(policiesQuery.data?.length ?? 0) > 0 && (
          <ul className="account-records">
            {policiesQuery.data!.map(pol => (
              <li key={pol.id}>
                <div>
                  <strong>{d(pol.category)}</strong>
                  <p className="finance-meta">
                    {pol.retentionDays} {tr('gün', 'days', 'Tage')} · {tr('Anonimleştirme:', 'Anonymize:', 'Anonymisierung:')}{' '}
                    {pol.anonymizePersonalDataAfterDays ?? '—'} {tr('gün', 'days', 'Tage')} · {pol.legalBasisNote}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
