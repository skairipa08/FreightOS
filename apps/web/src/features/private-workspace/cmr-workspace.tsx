'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import {
  cmrParticularsSchema,
  signatureMethodSchema,
  signerPartyRoleSchema,
  type CmrDocumentView,
  type CmrParticulars,
  type SignatureMethod,
} from '@freightos/contracts';
import { AlertTriangle, Download, FileCheck2, FilePlus2, PenTool, RefreshCw, ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { StatusBadge, Toast } from '@/components/ui/feedback';
import { FormField } from '@/components/ui/form-field';
import { ApiError } from './api-client';
import { downloadCmrPdf, makeRequestKey, useDocumentsApi } from './documents-api';
import { useDocumentsCopy } from './documents-copy';
import { useOperationsApi } from './operations-api';
import { operationKey, OperationResult, type OperationContext } from './operations-ui';
import { useWorkspaceRequest } from './workspace-request';

export function SignaturePadCanvas({
  value,
  onChange,
  clearLabel,
  ariaLabel,
}: {
  value: string;
  onChange: (svgRef: string) => void;
  clearLabel: string;
  ariaLabel: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const pointsRef = useRef<Array<[number, number]>>([]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (!value) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      pointsRef.current = [];
    }
  }, [value]);

  function getPoint(event: PointerEvent<HTMLCanvasElement>): [number, number] {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.round(((event.clientX - rect.left) / rect.width) * event.currentTarget.width);
    const y = Math.round(((event.clientY - rect.top) / rect.height) * event.currentTarget.height);
    return [Math.max(0, Math.min(360, x)), Math.max(0, Math.min(120, y))];
  }

  function handlePointerDown(event: PointerEvent<HTMLCanvasElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    drawingRef.current = true;
    const pt = getPoint(event);
    pointsRef.current.push(pt);
    const ctx = event.currentTarget.getContext('2d');
    if (ctx) {
      const computedAccent = getComputedStyle(event.currentTarget).getPropertyValue('--fos-accent').trim();
      ctx.strokeStyle = computedAccent || '#32d6a0';
      ctx.lineWidth = 2.25;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(pt[0], pt[1]);
    }
  }

  function handlePointerMove(event: PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current) return;
    const pt = getPoint(event);
    const last = pointsRef.current[pointsRef.current.length - 1];
    if (!last || Math.hypot(pt[0] - last[0], pt[1] - last[1]) >= 3) {
      pointsRef.current.push(pt);
      const ctx = event.currentTarget.getContext('2d');
      if (ctx) {
        ctx.lineTo(pt[0], pt[1]);
        ctx.stroke();
      }
    }
  }

  function finishStroke() {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    if (pointsRef.current.length > 0) {
      const pts = pointsRef.current.slice(0, 120).map(([x, y]) => `${x},${y}`).join(' ');
      onChange(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 120"><polyline fill="none" stroke="currentColor" stroke-width="2" points="${pts}"/></svg>`);
    }
  }

  function clear() {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    pointsRef.current = [];
    onChange('');
  }

  return (
    <div className="docs-signature-pad">
      <canvas
        ref={canvasRef}
        width={360}
        height={120}
        aria-label={ariaLabel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishStroke}
        onPointerCancel={finishStroke}
      />
      <div className="private-actions">
        <Button className="secondary" type="button" onClick={clear}>{clearLabel}</Button>
      </div>
    </div>
  );
}

function defaultManualParticulars(today: string): CmrParticulars {
  return cmrParticularsSchema.parse({
    placeOfIssue: 'İstanbul',
    dateOfIssue: today,
    consignor: {
      name: 'Bosphorus Assembly',
      address: 'Organize Sanayi Bölgesi 12',
      city: 'İstanbul',
      postalCode: '34956',
      country: 'TR',
      taxOrRegNo: '',
      contact: '',
    },
    carrier: {
      name: 'Marmara Atlas Transport',
      address: 'Lojistik Cad. 44',
      city: 'İstanbul',
      postalCode: '34885',
      country: 'TR',
      taxOrRegNo: '',
      contact: '',
    },
    placeOfTakingOver: 'İstanbul, TR',
    dateOfTakingOver: today,
    placeOfDelivery: 'München, DE',
    consignee: {
      name: 'Bavaria Receiving Hub',
      address: 'Industriestr. 8',
      city: 'München',
      postalCode: '80331',
      country: 'DE',
      taxOrRegNo: '',
      contact: '',
    },
    goodsNatureAndMethodOfPacking: 'Industrial pallets · Euro palletized',
    numberOfPackages: 24,
    marksAndNumbers: 'FR-PAL-001..024',
    grossWeightKg: 18500,
    volumeM3: 68,
    carrierChargesAndTerms: 'Prepaid / DAP München',
    customsAndFormalitiesInstructions: 'T1 transit at Kapıkule border',
    cmrConventionParamountStatement: true,
    dangerousGoods: { isDangerousGoods: false },
  });
}

export function CmrWorkspace({
  organization,
  userId,
  expire,
  demo,
  initialTripId,
}: OperationContext & { initialTripId?: string }) {
  const request = useWorkspaceRequest();
  const docsApi = useDocumentsApi(request);
  const { operationApi } = useOperationsApi();
  const { t, d, tr, locale, labelOrKey, errorText } = useDocumentsCopy();
  const client = useQueryClient();
  const key = [...operationKey(userId, organization.id), 'cmr'];
  const isViewer = organization.role === 'VIEWER';
  const canDispatch = !isViewer;

  const [selectedTripFilter, setSelectedTripFilter] = useState(initialTripId ?? '');
  const [selectedCmrId, setSelectedCmrId] = useState<string | null>(null);
  const [createMode, setCreateMode] = useState<'none' | 'fromTrip' | 'manual'>('none');
  const [toast, setToast] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const tripsQuery = useQuery({
    queryKey: [...operationKey(userId, organization.id), 'trips', 'cmr-list'],
    queryFn: ({ signal }) => operationApi.trips(organization.id, { limit: 50, sort: 'newest' }, signal),
  });

  const cmrListQuery = useQuery({
    queryKey: [...key, selectedTripFilter],
    queryFn: ({ signal }) => docsApi.listCmrs(organization.id, selectedTripFilter || undefined, signal),
  });

  const activeCmrId = selectedCmrId ?? cmrListQuery.data?.[0]?.id ?? null;

  const cmrDetailQuery = useQuery({
    queryKey: [...key, 'detail', activeCmrId],
    enabled: Boolean(activeCmrId),
    queryFn: ({ signal }) => docsApi.getCmr(organization.id, activeCmrId!, signal),
  });

  const createFromTrip = useMutation({
    mutationFn: (payload: { tripId: string; art5ProcedureAgreed: boolean }) =>
      docsApi.createCmrFromTrip(organization.id, payload.tripId, {
        locale,
        art5ProcedureAgreed: payload.art5ProcedureAgreed,
      }),
    onSuccess: async row => {
      await client.invalidateQueries({ queryKey: key });
      setSelectedCmrId(row.id);
      setCreateMode('none');
      setToast(tr('CMR sefer verilerinden oluşturuldu.', 'CMR auto-populated from trip.', 'CMR aus Fahrtdaten erstellt.'));
    },
    onError: error => { if (error instanceof ApiError && error.status === 401) expire(); },
  });

  const createManual = useMutation({
    mutationFn: (form: FormData) => {
      const today = new Date().toISOString().slice(0, 10);
      const base = defaultManualParticulars(today);
      const originCountry = String(form.get('originCountry') ?? 'TR').trim().toUpperCase();
      const destinationCountry = String(form.get('destinationCountry') ?? 'DE').trim().toUpperCase();
      return docsApi.createCmr(organization.id, {
        tripId: String(form.get('tripId')),
        locale,
        isInternational: originCountry !== destinationCountry,
        originCountry,
        destinationCountry,
        art5ProcedureAgreed: form.get('art5ProcedureAgreed') === 'on',
        particulars: {
          ...base,
          placeOfIssue: String(form.get('placeOfIssue') ?? base.placeOfIssue),
          placeOfTakingOver: String(form.get('placeOfTakingOver') ?? base.placeOfTakingOver),
          placeOfDelivery: String(form.get('placeOfDelivery') ?? base.placeOfDelivery),
          goodsNatureAndMethodOfPacking: String(form.get('goodsNature') ?? base.goodsNatureAndMethodOfPacking),
          grossWeightKg: Number(form.get('grossWeightKg') || base.grossWeightKg || 1000),
          numberOfPackages: Number(form.get('numberOfPackages') || base.numberOfPackages || 1),
          consignor: { ...base.consignor, name: String(form.get('consignorName') ?? base.consignor.name), country: originCountry },
          consignee: { ...base.consignee, name: String(form.get('consigneeName') ?? base.consignee.name), country: destinationCountry },
          carrier: { ...base.carrier, name: organization.name },
        },
      });
    },
    onSuccess: async row => {
      await client.invalidateQueries({ queryKey: key });
      setSelectedCmrId(row.id);
      setCreateMode('none');
      setToast(tr('CMR kaydı oluşturuldu.', 'CMR created.', 'CMR erstellt.'));
    },
    onError: error => { if (error instanceof ApiError && error.status === 401) expire(); },
  });

  const trips = tripsQuery.data?.items ?? [];
  const cmrs = cmrListQuery.data ?? [];
  const activeCmr = cmrDetailQuery.data ?? cmrs.find(c => c.id === activeCmrId) ?? null;

  return (
    <section className="docs-workspace" data-testid="cmr-workspace">
      <div className="private-panel">
        <div className="private-section-head">
          <h2>{d('tabCmr')}</h2>
          {canDispatch && (
            <div className="private-actions">
              <Button type="button" onClick={() => setCreateMode('fromTrip')} disabled={trips.length === 0}>
                <FilePlus2 size={16} aria-hidden="true" />
                {d('createCmrFromTrip')}
              </Button>
              <Button className="secondary" type="button" onClick={() => setCreateMode('manual')} disabled={trips.length === 0}>
                {d('createCmrManual')}
              </Button>
            </div>
          )}
        </div>

        <p className="finance-meta">{d('tspBlockedNotice')}</p>

        <div className="private-actions" style={{ marginTop: 10 }}>
          <FormField label={tr('Sefer Filtresi', 'Trip Filter', 'Fahrtfilter')}>
            <select value={selectedTripFilter} onChange={e => setSelectedTripFilter(e.target.value)}>
              <option value="">{tr('Tüm seferler', 'All trips', 'Alle Fahrten')}</option>
              {trips.map(trip => (
                <option key={trip.id} value={trip.id}>
                  {trip.reference} · {trip.snapshot.originCity} → {trip.snapshot.destinationCity}
                </option>
              ))}
            </select>
          </FormField>
        </div>
      </div>

      {toast && <Toast>{toast}</Toast>}

      {createMode === 'fromTrip' && (
        <form
          className="private-panel private-form"
          onSubmit={event => {
            event.preventDefault();
            const fd = new FormData(event.currentTarget);
            const tripId = String(fd.get('tripId') ?? '');
            if (!tripId) return;
            createFromTrip.mutate({
              tripId,
              art5ProcedureAgreed: fd.get('art5ProcedureAgreed') === 'on',
            });
          }}
        >
          <h3>{d('createCmrFromTrip')}</h3>
          <div className="operations-form-grid">
            <FormField label={tr('Sefer', 'Trip', 'Fahrt')}>
              <select name="tripId" defaultValue={selectedTripFilter || trips[0]?.id || ''} required>
                {trips.map(trip => (
                  <option key={trip.id} value={trip.id}>
                    {trip.reference} · {trip.snapshot.originCity} ({trip.snapshot.originCountry}) → {trip.snapshot.destinationCity} ({trip.snapshot.destinationCountry})
                  </option>
                ))}
              </select>
            </FormField>
            <label className="market-check">
              <input type="checkbox" name="art5ProcedureAgreed" />
              <span>{d('art5Agreed')}</span>
            </label>
          </div>
          {createFromTrip.error && <p role="alert">{errorText(createFromTrip.error)}</p>}
          <div className="private-actions">
            <Button className="secondary" type="button" onClick={() => setCreateMode('none')}>{t.cancel}</Button>
            <Button type="submit" disabled={createFromTrip.isPending}>
              {createFromTrip.isPending ? t.loading : d('createCmrFromTrip')}
            </Button>
          </div>
        </form>
      )}

      {createMode === 'manual' && (
        <form
          className="private-panel private-form"
          onSubmit={event => {
            event.preventDefault();
            createManual.mutate(new FormData(event.currentTarget));
          }}
        >
          <h3>{d('createCmrManual')}</h3>
          <div className="operations-form-grid">
            <FormField label={tr('Sefer', 'Trip', 'Fahrt')}>
              <select name="tripId" defaultValue={selectedTripFilter || trips[0]?.id || ''} required>
                {trips.map(trip => (
                  <option key={trip.id} value={trip.id}>{trip.reference}</option>
                ))}
              </select>
            </FormField>
            <FormField label={tr('Düzenleme Yeri', 'Place of Issue', 'Ausstellungsort')}>
              <input name="placeOfIssue" defaultValue="İstanbul" required maxLength={120} />
            </FormField>
            <FormField label={tr('Çıkış Ülkesi (ISO2)', 'Origin Country', 'Abgangsland')}>
              <input name="originCountry" defaultValue="TR" required minLength={2} maxLength={2} />
            </FormField>
            <FormField label={tr('Varış Ülkesi (ISO2)', 'Destination Country', 'Bestimmungsland')}>
              <input name="destinationCountry" defaultValue="DE" required minLength={2} maxLength={2} />
            </FormField>
            <FormField label={d('consignor')}>
              <input name="consignorName" defaultValue="Bosphorus Assembly" required maxLength={160} />
            </FormField>
            <FormField label={d('consignee')}>
              <input name="consigneeName" defaultValue="Bavaria Hub GmbH" required maxLength={160} />
            </FormField>
            <FormField label={tr('Yükleme Yeri', 'Place of Taking Over', 'Übernahmeort')}>
              <input name="placeOfTakingOver" defaultValue="İstanbul, TR" required maxLength={160} />
            </FormField>
            <FormField label={tr('Teslimat Yeri', 'Place of Delivery', 'Ablieferungsort')}>
              <input name="placeOfDelivery" defaultValue="München, DE" required maxLength={160} />
            </FormField>
            <FormField label={tr('Eşya Cinsi & Ambalaj', 'Goods Nature & Packing', 'Art des Gutes & Verpackung')}>
              <input name="goodsNature" defaultValue="Industrial components · Pallets" required maxLength={400} />
            </FormField>
            <FormField label={tr('Brüt Ağırlık (kg)', 'Gross Weight (kg)', 'Bruttogewicht (kg)')}>
              <input name="grossWeightKg" type="number" min={1} step="1" defaultValue={18500} required />
            </FormField>
            <FormField label={tr('Kap Adedi', 'Number of Packages', 'Anzahl Packstücke')}>
              <input name="numberOfPackages" type="number" min={1} step="1" defaultValue={24} required />
            </FormField>
            <label className="market-check">
              <input type="checkbox" name="art5ProcedureAgreed" />
              <span>{d('art5Agreed')}</span>
            </label>
          </div>
          {createManual.error && <p role="alert">{errorText(createManual.error)}</p>}
          <div className="private-actions">
            <Button className="secondary" type="button" onClick={() => setCreateMode('none')}>{t.cancel}</Button>
            <Button type="submit" disabled={createManual.isPending}>
              {createManual.isPending ? t.loading : d('createCmrManual')}
            </Button>
          </div>
        </form>
      )}

      <OperationResult
        pending={cmrListQuery.isPending}
        error={cmrListQuery.error}
        retry={() => void cmrListQuery.refetch()}
        empty={cmrs.length === 0}
      />

      {cmrs.length > 0 && (
        <div className="docs-cmr-grid">
          <div className="private-panel">
            <h3>{tr('CMR Kayıtları', 'CMR Records', 'CMR-Einträge')}</h3>
            <ul className="account-records">
              {cmrs.map(item => (
                <li key={item.id}>
                  <div style={{ flex: '1 1 200px' }}>
                    <strong translate="no">{item.cmrNumber}</strong>
                    <p>{item.originCountry} → {item.destinationCountry} · Rev {item.currentRevision}</p>
                    <div className="docs-badge-row" style={{ marginTop: 6 }}>
                      <StatusBadge muted={item.status === 'DRAFT' || item.status === 'CANCELLED'}>
                        {labelOrKey(item.status)}
                      </StatusBadge>
                      <StatusBadge muted={item.legalValidityStatus !== 'LEGALLY_VALID_ECMR'}>
                        {labelOrKey(item.legalValidityStatus)}
                      </StatusBadge>
                    </div>
                  </div>
                  <Button
                    className={activeCmr?.id === item.id ? '' : 'secondary'}
                    type="button"
                    aria-pressed={activeCmr?.id === item.id}
                    onClick={() => setSelectedCmrId(item.id)}
                  >
                    {tr('İncele', 'Inspect', 'Prüfen')}
                  </Button>
                </li>
              ))}
            </ul>
          </div>

          {activeCmr && (
            <CmrDetailCard
              key={activeCmr.id}
              cmr={activeCmr}
              organizationId={organization.id}
              canDispatch={canDispatch}
              isViewer={isViewer}
              demo={demo}
              onRefresh={async () => {
                await client.invalidateQueries({ queryKey: key });
                await cmrDetailQuery.refetch();
              }}
              onNotify={msg => setToast(msg)}
              onExpire={expire}
              pdfError={pdfError}
              setPdfError={setPdfError}
            />
          )}
        </div>
      )}
    </section>
  );
}

function CmrDetailCard({
  cmr,
  organizationId,
  canDispatch,
  isViewer,
  demo,
  onRefresh,
  onNotify,
  onExpire,
  pdfError,
  setPdfError,
}: {
  cmr: CmrDocumentView;
  organizationId: string;
  canDispatch: boolean;
  isViewer: boolean;
  demo?: boolean;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
  onExpire: () => void;
  pdfError: string | null;
  setPdfError: (msg: string | null) => void;
}) {
  const request = useWorkspaceRequest();
  const docsApi = useDocumentsApi(request);
  const { t, d, tr, labelOrKey, errorText } = useDocumentsCopy();
  const [selectedRevNum, setSelectedRevNum] = useState<number>(cmr.currentRevision);
  const [signOpen, setSignOpen] = useState(false);
  const [amendOpen, setAmendOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [drawnSvg, setDrawnSvg] = useState('');
  const [sigMethod, setSigMethod] = useState<SignatureMethod>('SIMPLE_DRAWN');
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const revisions = cmr.revisions ?? [];
  const activeRevision = revisions.find(r => r.revisionNumber === selectedRevNum)
    ?? revisions.find(r => r.revisionNumber === cmr.currentRevision)
    ?? revisions[0];

  const issueMut = useMutation({
    mutationFn: () => docsApi.issueCmr(organizationId, cmr.id, {
      version: cmr.version,
      art5ProcedureAgreed: cmr.art5ProcedureAgreed,
    }),
    onSuccess: async () => {
      await onRefresh();
      onNotify(tr('CMR yayınlandı.', 'CMR issued.', 'CMR ausgestellt.'));
    },
    onError: err => { if (err instanceof ApiError && err.status === 401) onExpire(); },
  });

  const signMut = useMutation({
    mutationFn: (form: FormData) => docsApi.signCmr(organizationId, cmr.id, {
      requestKey: makeRequestKey(),
      version: cmr.version,
      signerPartyRole: signerPartyRoleSchema.parse(form.get('signerPartyRole')),
      signerName: String(form.get('signerName') ?? '').trim(),
      signerAuthority: String(form.get('signerAuthority') ?? '').trim(),
      signatureMethod: sigMethod,
      consentStatement: String(form.get('consentStatement') ?? '').trim(),
      drawnSvgOrDataRef: sigMethod === 'SIMPLE_DRAWN' && drawnSvg ? drawnSvg : null,
    }),
    onSuccess: async () => {
      setSignOpen(false);
      setDrawnSvg('');
      await onRefresh();
      onNotify(tr('İmza kaydı eklendi.', 'Signature recorded.', 'Signatur erfasst.'));
    },
    onError: err => { if (err instanceof ApiError && err.status === 401) onExpire(); },
  });

  const amendMut = useMutation({
    mutationFn: (form: FormData) => {
      const base = activeRevision?.particulars ?? cmrParticularsSchema.parse({ consignor: {}, carrier: {}, consignee: {} });
      return docsApi.amendCmr(organizationId, cmr.id, {
        requestKey: makeRequestKey(),
        version: cmr.version,
        amendmentReason: String(form.get('amendmentReason') ?? '').trim(),
        art5ProcedureAgreed: form.get('art5ProcedureAgreed') === 'on',
        particulars: {
          ...base,
          goodsNatureAndMethodOfPacking: String(form.get('goodsNature') ?? base.goodsNatureAndMethodOfPacking),
          grossWeightKg: Number(form.get('grossWeightKg') || base.grossWeightKg || 1),
          reservationsAndObservations: String(form.get('reservationsAndObservations') ?? base.reservationsAndObservations),
        },
      });
    },
    onSuccess: async updated => {
      setAmendOpen(false);
      setSelectedRevNum(updated.currentRevision);
      await onRefresh();
      onNotify(tr('Yeni CMR revizyonu oluşturuldu; önceki imzalar aktarılmadı.', 'New CMR revision created; prior signatures were NOT carried forward.', 'Neue CMR-Revision erstellt; frühere Signaturen nicht übertragen.'));
    },
    onError: err => { if (err instanceof ApiError && err.status === 401) onExpire(); },
  });

  const cancelMut = useMutation({
    mutationFn: (reason: string) => docsApi.cancelCmr(organizationId, cmr.id, { version: cmr.version, reason }),
    onSuccess: async () => {
      setCancelOpen(false);
      await onRefresh();
      onNotify(tr('CMR iptal edildi.', 'CMR cancelled.', 'CMR storniert.'));
    },
    onError: err => { if (err instanceof ApiError && err.status === 401) onExpire(); },
  });

  async function handlePdf() {
    setPdfError(null);
    setDownloadingPdf(true);
    try {
      const p = activeRevision?.particulars;
      await downloadCmrPdf({
        demo,
        organizationId,
        cmrId: cmr.id,
        cmrNumber: cmr.cmrNumber,
        demoSummary: p ? `${p.consignor.name} -> ${p.consignee.name} | ${p.goodsNatureAndMethodOfPacking} (${p.grossWeightKg ?? '—'} kg)` : undefined,
      });
    } catch (err) {
      setPdfError(errorText(err));
    } finally {
      setDownloadingPdf(false);
    }
  }

  const legal = cmr.legalEvaluation;
  const p = activeRevision?.particulars;

  return (
    <div className="private-panel operations-detail" data-testid="cmr-detail-card">
      <div className="private-section-head">
        <div>
          <h3 translate="no">{cmr.cmrNumber} · Rev {cmr.currentRevision}</h3>
          <p className="finance-meta">{cmr.originCountry} → {cmr.destinationCountry} · {cmr.isInternational ? d('isInternational') : tr('Yurtiçi', 'Domestic', 'Inland')}</p>
        </div>
        <div className="docs-badge-row">
          <StatusBadge
            tone={cmr.status === 'SIGNED' ? 'success' : cmr.status === 'CANCELLED' ? 'danger' : cmr.status === 'DRAFT' ? 'neutral' : 'info'}
            muted={cmr.status === 'DRAFT' || cmr.status === 'CANCELLED'}
          >
            {d('cmrLifecycle')}: {labelOrKey(cmr.status)}
          </StatusBadge>
          <StatusBadge
            tone={cmr.legalValidityStatus === 'LEGALLY_VALID_ECMR' ? 'success' : 'warning'}
            muted={cmr.legalValidityStatus !== 'LEGALLY_VALID_ECMR'}
            className="private-status"
          >
            {d('ecmrLegalStatus')}: {labelOrKey(cmr.legalValidityStatus)}
          </StatusBadge>
        </div>
      </div>

      {p && <section className="cmr-summary" aria-label={tr('Taşıma özeti','Consignment summary','Sendungsübersicht')}>
        <div><small>{d('consignor')}</small><strong>{p.consignor.name}</strong>{p.placeOfTakingOver} · {p.dateOfTakingOver}</div>
        <div><small>{d('consignee')}</small><strong>{p.consignee.name}</strong>{p.placeOfDelivery}</div>
        <div><small>{tr('Paket ve brüt ağırlık','Packages and gross weight','Packstücke und Bruttogewicht')}</small>
          <strong>{p.numberOfPackages ?? '—'} · {p.grossWeightKg ?? '—'} kg</strong>{p.goodsNatureAndMethodOfPacking}</div>
      </section>}
      {isViewer && <p className="finance-notice">{d('viewerRestrictedNotice')}</p>}

      {legal && (
        <div className="docs-compliance-box">
          <div className="docs-badge-row">
            <span><strong>{tr('Anlaşma', 'Treaty', 'Vertrag')}:</strong> {legal.treatyRef} ({legal.treatySnapshotDate})</span>
            <span><strong>{cmr.originCountry}:</strong> {legal.originIsContractingParty ? tr('e-CMR Tarafı', 'e-CMR Party', 'e-CMR-Vertragsstaat') : tr('Taraf Değil', 'Non-Party', 'Kein Vertragsstaat')}</span>
            <span><strong>{cmr.destinationCountry}:</strong> {legal.destinationIsContractingParty ? tr('e-CMR Tarafı', 'e-CMR Party', 'e-CMR-Vertragsstaat') : tr('Taraf Değil', 'Non-Party', 'Kein Vertragsstaat')}</span>
            <span><strong>{d('signatureReliability')}:</strong> {labelOrKey(legal.art3AuthenticationClass ?? legal.art3SignatureReliability)}</span>
            <span><strong>{tr('Madde 5 Usul', 'Art. 5 Procedure', 'Art. 5 Verfahren')}:</strong> {cmr.art5ProcedureAgreed ? tr('Onaylı', 'Agreed', 'Vereinbart') : tr('Eksik', 'Missing', 'Fehlt')}</span>
            {legal.eftiClassification && (
              <span>
                <strong>eFTI (EU 2020/1056):</strong>{' '}
                {legal.eftiClassification.applicableForEuAuthorityInspection
                  ? tr('AB otorite denetimi (B2G, e-CMR sözleşme ön koşulu değil)', 'EU authority inspection (B2G, not unconditional e-CMR prerequisite)', 'EU-Behördenprüfung (B2G, keine unbedingte e-CMR-Pflicht)')
                  : tr('AB dışı koridor (uygulanmaz)', 'Non-EU corridor (not applicable)', 'Nicht-EU-Korridor (nicht anwendbar)')}
              </span>
            )}
          </div>
          {!legal.art6Validation.valid && (
            <p className="finance-notice" style={{ marginTop: 8 }}>
              <AlertTriangle size={16} aria-hidden="true" />
              {tr('Eksik Madde 6 alanları:', 'Missing Art. 6 particulars:', 'Fehlende Art.-6-Angaben:')} {legal.art6Validation.missingMandatory.concat(legal.art6Validation.missingConditional).map(labelOrKey).join(', ')}
            </p>
          )}
        </div>
      )}

      <div className="private-actions" style={{ marginBlock: 12 }}>
        <Button className="secondary" type="button" onClick={handlePdf} disabled={downloadingPdf}>
          <Download size={16} aria-hidden="true" />
          {downloadingPdf ? t.loading : d('downloadCmrPdf')}
        </Button>
        {canDispatch && (cmr.status === 'DRAFT' || cmr.status === 'AMENDED') && (
          <Button type="button" onClick={() => issueMut.mutate()} disabled={issueMut.isPending}>
            <FileCheck2 size={16} aria-hidden="true" />
            {d('issueCmr')}
          </Button>
        )}
        {canDispatch && cmr.status !== 'DRAFT' && cmr.status !== 'CANCELLED' && (
          <>
            <Button type="button" onClick={() => setSignOpen(true)}>
              <PenTool size={16} aria-hidden="true" />
              {d('signCmr')}
            </Button>
            <Button className="secondary" type="button" onClick={() => setAmendOpen(true)}>
              <RefreshCw size={16} aria-hidden="true" />
              {d('amendCmr')}
            </Button>
            <Button className="secondary button-danger" type="button" onClick={() => setCancelOpen(true)}>
              {d('cancelCmr')}
            </Button>
          </>
        )}
      </div>

      {pdfError && <p role="alert">{pdfError}</p>}
      {issueMut.error && <p role="alert">{errorText(issueMut.error)}</p>}

      {revisions.length > 1 && (
        <div className="private-actions" style={{ marginBottom: 12 }}>
          <FormField label={tr('Revizyon Seç', 'Inspect Revision', 'Revision wählen')}>
            <select value={activeRevision?.revisionNumber ?? cmr.currentRevision} onChange={e => setSelectedRevNum(Number(e.target.value))}>
              {revisions.map(rev => (
                <option key={rev.id} value={rev.revisionNumber}>
                  Rev {rev.revisionNumber} · {rev.contentHash.slice(0, 12)}…
                </option>
              ))}
            </select>
          </FormField>
        </div>
      )}

      {activeRevision && p && (
        <>
          <h4>{d('art6Particulars')} (Rev {activeRevision.revisionNumber})</h4>
          <details className="cmr-hash"><summary>{d('contentHash')}</summary>
            <code>{activeRevision.contentHash}</code></details>
          <p className="finance-meta" style={{ marginBottom: 8 }}>
            {activeRevision.amendmentReason ? ` · ${activeRevision.amendmentReason}` : ''}
          </p>
          <dl className="cmr-particulars">
            <div><dt>{d('consignor')}</dt><dd>{p.consignor.name} · {p.consignor.city}, {p.consignor.country}</dd></div>
            <div><dt>{d('carrier')}</dt><dd>{p.carrier.name} · {p.carrier.city}, {p.carrier.country}</dd></div>
            <div><dt>{d('consignee')}</dt><dd>{p.consignee.name} · {p.consignee.city}, {p.consignee.country}</dd></div>
            <div><dt>{tr('Yükleme / Teslimat', 'Pickup / Delivery', 'Übernahme / Ablieferung')}</dt><dd>{p.placeOfTakingOver} ({p.dateOfTakingOver}) → {p.placeOfDelivery}</dd></div>
            <div><dt>{tr('Eşya & Kap', 'Goods & Packages', 'Gut & Packstücke')}</dt><dd>{p.goodsNatureAndMethodOfPacking} · {p.numberOfPackages ?? '—'} · {p.marksAndNumbers}</dd></div>
            <div><dt>{tr('Brüt Ağırlık / Hacim', 'Gross Weight / Volume', 'Bruttogewicht / Volumen')}</dt><dd>{p.grossWeightKg ?? '—'} kg / {p.volumeM3 ?? '—'} m³</dd></div>
            <div><dt>{tr('Taşıma Ücreti & Şartlar', 'Charges & Terms', 'Frachtkosten & Bedingungen')}</dt><dd>{p.carrierChargesAndTerms}</dd></div>
            <div><dt>{tr('Gümrük & Şerhler', 'Customs & Reservations', 'Zoll & Vorbehalte')}</dt><dd>{p.customsAndFormalitiesInstructions} {p.reservationsAndObservations ? `· ${p.reservationsAndObservations}` : ''}</dd></div>
          </dl>

          <div className="operations-history" style={{ marginTop: 14 }}>
            <h4>{tr('Bu Revizyondaki İmza Kayıtları', 'Signatures on This Revision', 'Signaturen dieser Revision')}</h4>
            {(!activeRevision.signatures || activeRevision.signatures.length === 0) ? (
              <p className="finance-meta">{tr('Bu revizyon henüz imzalanmamış.', 'No signatures on this revision yet.', 'Diese Revision wurde noch nicht signiert.')}</p>
            ) : (
              <ul>
                {activeRevision.signatures.map(sig => (
                  <li key={sig.id}>
                    <strong>{labelOrKey(sig.signerPartyRole)} · {sig.signerName}</strong> ({sig.signerAuthority})
                    <div className="docs-badge-row" style={{ marginTop: 4 }}>
                      <StatusBadge>{labelOrKey(sig.signatureMethod)}</StatusBadge>
                      <StatusBadge muted={sig.providerVerificationStatus !== 'VERIFIED'}>{sig.providerId}: {sig.providerVerificationStatus}</StatusBadge>
                    </div>
                    <time dateTime={sig.signedAtUtc}>{sig.signedAtUtc}</time>
                    <p className="finance-meta">{sig.consentStatement}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}

      {signOpen && (
        <Dialog open drawer visibleTitle title={d('signCmr')} onOpenChange={setSignOpen} className="private-workspace private-dialog" closeLabel={t.close}>
          <form
            className="private-panel private-form"
            onSubmit={e => {
              e.preventDefault();
              signMut.mutate(new FormData(e.currentTarget));
            }}
          >
            <p className="finance-notice">
              <ShieldAlert size={16} aria-hidden="true" />
              {d('tspBlockedNotice')}
            </p>
            <FormField label={tr('İmza Tarafı', 'Signer Party Role', 'Unterzeichnerrolle')}>
              <select name="signerPartyRole" defaultValue="CARRIER">
                {signerPartyRoleSchema.options.map(role => (
                  <option key={role} value={role}>{labelOrKey(role)}</option>
                ))}
              </select>
            </FormField>
            <FormField label={d('signerName')}>
              <input name="signerName" required minLength={1} maxLength={120} />
            </FormField>
            <FormField label={d('signerAuthority')}>
              <input name="signerAuthority" required minLength={1} maxLength={120} defaultValue={tr('Operasyon Yetkilisi', 'Authorized Representative', 'Bevollmächtigter')} />
            </FormField>
            <FormField label={tr('İmza Yöntemi', 'Signature Method', 'Signaturmethode')}>
              <select value={sigMethod} onChange={e => setSigMethod(signatureMethodSchema.parse(e.target.value))}>
                <option value="SIMPLE_DRAWN">{d('SIMPLE_DRAWN')}</option>
                <option value="USER_APPROVAL">{d('USER_APPROVAL')}</option>
                <option value="QUALIFIED_ESIGNATURE" disabled>{d('QUALIFIED_ESIGNATURE')}</option>
              </select>
            </FormField>
            {sigMethod === 'SIMPLE_DRAWN' && (
              <SignaturePadCanvas
                value={drawnSvg}
                onChange={setDrawnSvg}
                clearLabel={d('clearSignature')}
                ariaLabel={d('SIMPLE_DRAWN')}
              />
            )}
            <FormField label={d('consentStatement')}>
              <textarea
                name="consentStatement"
                required
                minLength={10}
                maxLength={500}
                defaultValue={tr(
                  'Bu revizyondaki CMR taşıma senedi bilgilerini incelediğimi ve onayladığımı beyan ederim.',
                  'I confirm that I have reviewed and approve the CMR consignment note particulars on this revision.',
                  'Ich bestätige, dass ich die Angaben dieses CMR-Frachtbriefs geprüft habe und genehmige.',
                )}
              />
            </FormField>
            {signMut.error && <p role="alert">{errorText(signMut.error)}</p>}
            <div className="private-actions">
              <Button className="secondary" type="button" onClick={() => setSignOpen(false)}>{t.cancel}</Button>
              <Button type="submit" disabled={signMut.isPending}>{signMut.isPending ? t.loading : d('signCmr')}</Button>
            </div>
          </form>
        </Dialog>
      )}

      {amendOpen && activeRevision && (
        <Dialog open drawer visibleTitle title={d('amendCmr')} onOpenChange={setAmendOpen} className="private-workspace private-dialog" closeLabel={t.close}>
          <form
            className="private-panel private-form"
            onSubmit={e => {
              e.preventDefault();
              amendMut.mutate(new FormData(e.currentTarget));
            }}
          >
            <p className="finance-notice">{d('amendNotice')}</p>
            <FormField label={d('reason')}>
              <input name="amendmentReason" required minLength={3} maxLength={240} />
            </FormField>
            <FormField label={tr('Eşya Cinsi & Ambalaj', 'Goods Nature & Packing', 'Art des Gutes & Verpackung')}>
              <input name="goodsNature" defaultValue={activeRevision.particulars.goodsNatureAndMethodOfPacking} required maxLength={400} />
            </FormField>
            <FormField label={tr('Brüt Ağırlık (kg)', 'Gross Weight (kg)', 'Bruttogewicht (kg)')}>
              <input name="grossWeightKg" type="number" min={1} step="1" defaultValue={activeRevision.particulars.grossWeightKg ?? 1000} required />
            </FormField>
            <FormField label={d('reservations')}>
              <textarea name="reservationsAndObservations" defaultValue={activeRevision.particulars.reservationsAndObservations} maxLength={500} />
            </FormField>
            <label className="market-check">
              <input type="checkbox" name="art5ProcedureAgreed" defaultChecked={cmr.art5ProcedureAgreed} />
              <span>{d('art5Agreed')}</span>
            </label>
            {amendMut.error && <p role="alert">{errorText(amendMut.error)}</p>}
            <div className="private-actions">
              <Button className="secondary" type="button" onClick={() => setAmendOpen(false)}>{t.cancel}</Button>
              <Button type="submit" disabled={amendMut.isPending}>{amendMut.isPending ? t.loading : d('amendCmr')}</Button>
            </div>
          </form>
        </Dialog>
      )}

      {cancelOpen && (
        <Dialog open visibleTitle title={d('cancelCmr')} onOpenChange={setCancelOpen} className="private-workspace private-dialog" closeLabel={t.close}>
          <form
            className="private-panel private-form"
            onSubmit={e => {
              e.preventDefault();
              const reason = String(new FormData(e.currentTarget).get('reason') ?? '').trim();
              if (reason.length >= 3) cancelMut.mutate(reason);
            }}
          >
            <FormField label={d('reason')}>
              <textarea name="reason" required minLength={3} maxLength={240} />
            </FormField>
            {cancelMut.error && <p role="alert">{errorText(cancelMut.error)}</p>}
            <div className="private-actions">
              <Button className="secondary" type="button" onClick={() => setCancelOpen(false)}>{t.cancel}</Button>
              <Button className="button-danger" type="submit" disabled={cancelMut.isPending}>{d('cancelCmr')}</Button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}
