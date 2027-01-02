'use client';
import { useDriverCommand } from './use-driver-command';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ChangeEvent, type FormEvent } from 'react';
import {
  epodDeliveryStatusSchema,
  type EpodDeliveryStatus,
  type EpodPhotoInput,
  type EpodRecordView,
} from '@freightos/contracts';
import { validateEpodSubmission } from '@freightos/documents';
import { Camera, CheckCircle2, MapPin, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { StatusBadge, Toast } from '@/components/ui/feedback';
import { FormField } from '@/components/ui/form-field';
import { ApiError } from './api-client';
import { SignaturePadCanvas } from './cmr-workspace';
import {
  inferAllowedMimeType,
  makeRequestKey,
  preflightUploadFile,
  uploadDocumentBytes,
  useDocumentsApi,
} from './documents-api';
import { useDocumentsCopy } from './documents-copy';
import { useOperationsApi } from './operations-api';
import { operationKey, OperationResult, type OperationContext } from './operations-ui';
import { useWorkspaceRequest } from './workspace-request';

export function EpodPanel({
  organization,
  userId,
  expire,
  demo,
  initialTripId, manifestStop,
}: OperationContext & { initialTripId?: string; manifestStop?: {sequence:number;expected:number; saved?:(id:string)=>void;driverStop?:{version:number;key:string};onProof?:(proof:EpodRecordView)=>void} }) {
  const request = useWorkspaceRequest();
  const docsApi = useDocumentsApi(request);
  const { operationApi } = useOperationsApi();
  const { t, d, tr, labelOrKey, errorText } = useDocumentsCopy();
  const client = useQueryClient();
  const isViewer = organization.role === 'VIEWER';
  const canWrite = !isViewer;
  const driver = organization.role === 'DRIVER';

  const tripsQuery = useQuery({
    enabled: !driver,
    queryKey: [...operationKey(userId, organization.id), 'trips', 'epod-list'],
    queryFn: ({ signal }) => operationApi.trips(organization.id, { limit: 50, sort: 'newest' }, signal),
  });

  const trips = tripsQuery.data?.items ?? [];
  const [chosenTripId, setChosenTripId] = useState(initialTripId ?? '');
  const activeTripId = chosenTripId || trips[0]?.id || '';

  const epodsQuery = useQuery({
    queryKey: [...operationKey(userId, organization.id), 'epod', activeTripId],
    enabled: !driver && Boolean(activeTripId),
    queryFn: ({ signal }) => docsApi.listTripEpods(organization.id, activeTripId, signal),
  });

  const [stopSequence, setStopSequence] = useState(manifestStop?.sequence??1);
  const [deliveryStatus, setDeliveryStatus] = useState<EpodDeliveryStatus>('DELIVERED_CLEAN');
  const [geoConsent, setGeoConsent] = useState(false);
  const [geoCoords, setGeoCoords] = useState<{ lat: number; lng: number; accuracyM: number | null } | null>(null);
  const [geoMessage, setGeoMessage] = useState<string | null>(null);
  const [drawnSvg, setDrawnSvg] = useState('');
  const [photos, setPhotos] = useState<EpodPhotoInput[]>([]);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [clientError, setClientError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  async function handlePhotoSelected(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !activeTripId) return;
    setPhotoError(null);

    const inferred = inferAllowedMimeType(file);
    if (!inferred || !inferred.startsWith('image/')) {
      setPhotoError(d('invalidFileType'));
      return;
    }

    setPhotoUploading(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const preflight = preflightUploadFile(bytes, inferred);
      if (!preflight.ok) {
        setPhotoError(preflight.code === 'SIZE' ? d('fileTooLarge') : d('invalidFileType'));
        return;
      }

      const created = await docsApi.createDocument(organization.id, {
        category: 'UNLOADING_PHOTO',
        title: `ePOD Photo Stop #${stopSequence} · ${file.name.slice(0, 80)}`,
        containsPersonalData: false,
        originalFileName: file.name,
        mimeType: preflight.mimeType,
        links: [{ entityKind: 'TRIP', entityId: activeTripId, stopSequence }],
      });

      await uploadDocumentBytes({
        demo,
        organizationId: organization.id,
        uploadPath: created.uploadPath,
        bytes,
        mimeType: preflight.mimeType,
        request,
      });

      setPhotos(prev => [
        ...prev,
        { documentId: created.document.id, caption: file.name.slice(0, 120), sortOrder: prev.length },
      ]);
      setToast(tr('Fotoğraf eklendi (karantinada güvenli depolandı).', 'Photo attached (stored in quarantine).', 'Foto angehängt (in Quarantäne gespeichert).'));
    } catch (err) {
      setPhotoError(errorText(err));
    } finally {
      setPhotoUploading(false);
    }
  }

  function handleCaptureGeo() {
    setGeoMessage(null);
    if (!geoConsent) {
      setGeoMessage(tr('Önce konum rızasını onaylayın.', 'Check geolocation consent first.', 'Bitte zuerst Standortfreigabe bestätigen.'));
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoMessage(tr('Tarayıcı konum servisi kullanılamıyor; koordinat kaydedilmedi.', 'Browser geolocation unavailable; no coordinates recorded.', 'Browser-Standortdienst nicht verfügbar; keine Koordinaten erfasst.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      pos => {
        setGeoCoords({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          accuracyM: Number.isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : null,
        });
        setGeoMessage(tr('Tarayıcı konumu alındı.', 'Browser location captured.', 'Browser-Standort erfasst.'));
      },
      () => {
        setGeoCoords(null);
        setGeoMessage(tr('Konum izni reddedildi veya alınamadı; koordinat uydurulmadı.', 'Location denied or unavailable; coordinates were not fabricated.', 'Standort abgelehnt/nicht verfügbar; Koordinaten nicht erfunden.'));
      },
      { enableHighAccuracy: false, timeout: 5000 },
    );
  }

  const proofQueue = useDriverCommand(userId, organization.id, activeTripId, 'proof', driver && !demo,
    (body: Parameters<typeof docsApi.recordEpod>[2]) => docsApi.recordEpod(organization.id, activeTripId, body),
    result => {
      manifestStop?.saved?.(result.id);
      manifestStop?.onProof?.(result);
      setClientError(null);
      void client.invalidateQueries({ queryKey: [...operationKey(userId, organization.id)] });
    });
  const recordEpodMut = useMutation({
    networkMode: 'always',
    mutationFn: (form: FormData) => {
      setClientError(null);
      const numOrNull = (name: string) => {
        const raw = String(form.get(name) ?? '').trim();
        return raw === '' ? null : Number(raw);
      };
      const showIssueFields = deliveryStatus !== 'DELIVERED_CLEAN';
      const payload = {
        driverStop:manifestStop?.driverStop,
        stopSequence,
        deliveryStatus,
        recipientName: String(form.get('recipientName') ?? '').trim(),
        recipientRole: String(form.get('recipientRole') ?? '').trim(),
        deliveredAtUtc: new Date().toISOString(),
        expectedQuantity: numOrNull('expectedQuantity'),
        deliveredQuantity: numOrNull('deliveredQuantity'),
        damagedQuantity: showIssueFields ? (numOrNull('damagedQuantity') ?? 0) : 0,
        missingQuantity: showIssueFields ? (numOrNull('missingQuantity') ?? 0) : 0,
        unitLabel: String(form.get('unitLabel') ?? '').trim() || null,
        reservations: showIssueFields ? (String(form.get('reservations') ?? '').trim() || null) : null,
        remarks: String(form.get('remarks') ?? '').trim() || null,
        geoConsentGiven: geoConsent,
        geoLat: geoConsent && geoCoords ? geoCoords.lat : null,
        geoLng: geoConsent && geoCoords ? geoCoords.lng : null,
        geoAccuracyM: geoConsent && geoCoords ? geoCoords.accuracyM : null,
        photos,
        signature: {
          requestKey: makeRequestKey(),
          signatureMethod: drawnSvg ? ('SIMPLE_DRAWN' as const) : ('USER_APPROVAL' as const),
          consentStatement: String(form.get('consentStatement') ?? '').trim()
            || tr('Teslimat bilgilerinin doğruluğunu onaylıyorum.', 'I confirm the delivery quantities and remarks.', 'Ich bestätige die Lieferangaben.'),
          drawnSvgOrDataRef: drawnSvg || null,
        },
      };
      const validation = validateEpodSubmission(payload);
      if (!validation.valid) {
        throw new Error(validation.errors.join(', '));
      }
      return proofQueue.submit(payload);
    },
    onSuccess: async result => {
      manifestStop?.saved?.(result.id);
      manifestStop?.onProof?.(result);
      setDrawnSvg('');
      setPhotos([]);
      setGeoCoords(null);
      setGeoConsent(false);
      await client.invalidateQueries({ queryKey: [...operationKey(userId, organization.id), 'epod', activeTripId] });
      setToast(tr('ePOD kaydedildi (doğrulama durumu: UNVERIFIED).', 'ePOD recorded (verification status: UNVERIFIED).', 'ePOD erfasst (Prüfstatus: UNVERIFIED).'));
    },
    onError: err => {
      if (err instanceof ApiError && err.status === 401) expire();
      else setClientError(errorText(err));
    },
  });

  const verifyEpodMut = useMutation({
    mutationFn: (payload: { epod: EpodRecordView; status: 'PENDING_REVIEW' | 'VERIFIED' | 'DISPUTED' }) =>
      docsApi.verifyEpod(organization.id, activeTripId, payload.epod.id, {
        verificationStatus: payload.status,
        version: payload.epod.version,
      }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: [...operationKey(userId, organization.id), 'epod', activeTripId] });
      setToast(tr('ePOD doğrulama durumu güncellendi.', 'ePOD verification status updated.', 'ePOD-Prüfstatus aktualisiert.'));
    },
    onError: err => { if (err instanceof ApiError && err.status === 401) expire(); },
  });

  const epods = epodsQuery.data ?? [];

  return (
    <section className="docs-workspace docs-epod-mobile" data-testid="epod-panel">
      <div className="private-panel">
        <h2>{d('tabEpod')}</h2>
        <p className="finance-notice" style={{ marginBottom: 12 }}>{d('epodStateMachineNote')}</p>

        {!initialTripId && (
          <FormField label={tr('Sefer Seçin', 'Select Trip', 'Fahrt wählen')}>
            <select value={activeTripId} onChange={e => setChosenTripId(e.target.value)}>
              {trips.map(trip => (
                <option key={trip.id} value={trip.id}>
                  {trip.reference} · {trip.snapshot.originCity} → {trip.snapshot.destinationCity} ({labelOrKey(trip.status)})
                </option>
              ))}
            </select>
          </FormField>
        )}
      </div>

      {toast && <Toast>{toast}</Toast>}

      {canWrite && activeTripId && (
        <form
          className="private-panel private-form"
          onSubmit={(e: FormEvent<HTMLFormElement>) => {
            e.preventDefault();
            recordEpodMut.mutate(new FormData(e.currentTarget));
          }}
        >
          <h3>{d('recordEpod')}</h3>
          <div className="operations-form-grid">
            <FormField label={d('stopSeqLabel')}>
              <select disabled={!!manifestStop} value={stopSequence} onChange={e => setStopSequence(Number(e.target.value))}>
                {(manifestStop?[manifestStop.sequence]:[1,2,3,4,5]).map(seq => (
                  <option key={seq} value={seq}>#{seq}</option>
                ))}
              </select>
            </FormField>
          </div>
          <div className="epod-status-field">
            <span className="epod-status-label" id="epod-delivery-status-heading">{d('deliveryStatusLabel')}</span>
            <div className="epod-quick-status" role="group" aria-labelledby="epod-delivery-status-heading">
              {epodDeliveryStatusSchema.options.map(st => (
                <Button
                  key={st}
                  type="button"
                  className="secondary"
                  aria-pressed={deliveryStatus === st}
                  onClick={() => setDeliveryStatus(st)}
                >
                  {d(st)}
                </Button>
              ))}
            </div>
          </div>
          <div className="operations-form-grid">
            <FormField label={d('expectedQty')}>
              <input name="expectedQuantity" readOnly={!!manifestStop} type="number" min={0} step="1" defaultValue={manifestStop?.expected??24} />
            </FormField>
            <FormField label={d('deliveredQty')}>
              <input
                key={deliveryStatus === 'REFUSED' ? 'refused-qty' : 'std-qty'}
                name="deliveredQuantity"
                type="number"
                min={0}
                step="1"
                defaultValue={deliveryStatus === 'REFUSED' ? 0 : manifestStop?.expected??24}
              />
            </FormField>
            {deliveryStatus !== 'DELIVERED_CLEAN' && (
              <>
                <FormField label={d('damagedQty')}>
                  <input name="damagedQuantity" type="number" min={0} step="1" defaultValue={0} />
                </FormField>
                <FormField label={d('missingQty')}>
                  <input name="missingQuantity" type="number" min={0} step="1" defaultValue={0} />
                </FormField>
              </>
            )}
            <FormField label={d('unitLabel')}>
              <input name="unitLabel" readOnly={!!manifestStop} maxLength={32} defaultValue={manifestStop?"piece":"pallet"} />
            </FormField>
          </div>

          {deliveryStatus !== 'DELIVERED_CLEAN' && (
            <FormField label={d('reservations')}>
              <textarea
                name="reservations"
                rows={2}
                maxLength={1000}
                required={deliveryStatus === 'DELIVERED_WITH_RESERVATIONS' || deliveryStatus === 'REFUSED'}
                placeholder={tr('Hasar, eksik kap veya ret gerekçesi...', 'Damage, shortfall, or refusal reason...', 'Schäden, Fehlmengen oder Ablehnungsgrund...')}
              />
            </FormField>
          )}
          <details className="route-detail-accordion">
            <summary>{tr('Notlar ve konum', 'Notes and location', 'Notizen und Standort')}</summary>
            <FormField label={d('remarks')}>
              <textarea name="remarks" rows={2} maxLength={1000} />
            </FormField>

          <div className="docs-compliance-box">
            <label className="market-check">
              <input
                type="checkbox"
                checked={geoConsent}
                onChange={e => {
                  const checked = e.target.checked;
                  setGeoConsent(checked);
                  if (!checked) setGeoCoords(null);
                }}
              />
              <span>{d('geoConsentLabel')}</span>
            </label>
            <div className="private-actions" style={{ marginTop: 8 }}>
              <Button className="secondary" type="button" onClick={handleCaptureGeo} disabled={!geoConsent}>
                <MapPin size={16} aria-hidden="true" />
                {d('captureLocation')}
              </Button>
              {geoCoords && (
                <span className="finance-meta">
                  {geoCoords.lat}, {geoCoords.lng} {geoCoords.accuracyM ? `(±${geoCoords.accuracyM}m)` : ''}
                </span>
              )}
            </div>
            {geoMessage && <p className="finance-meta" style={{ marginTop: 6 }}>{geoMessage}</p>}
          </div>

          </details>

          <div className="epod-photo-drop">
            <label className="epod-photo-trigger">
              <span><Camera size={16} aria-hidden="true" /> {photoUploading ? t.loading : d('attachPhoto')}</span>
              <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handlePhotoSelected} disabled={photoUploading} />
            </label>
            {photoError && <p role="alert">{photoError}</p>}
            {photos.length > 0 && (
              <ul className="account-records" style={{ marginTop: 4 }}>
                {photos.map((ph, idx) => (
                  <li key={ph.documentId + idx} className="private-section-head" style={{ marginBottom: 0 }}>
                    <span>#{idx + 1} · {ph.caption || ph.documentId}</span>
                    <Button
                      type="button"
                      className="secondary"
                      onClick={() => setPhotos(prev => prev.filter((_, pIdx) => pIdx !== idx))}
                    >
                      {tr('Kaldır', 'Remove', 'Entfernen')}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="operations-form-grid">
            <FormField label={d('recipientName')}>
              <input name="recipientName" required minLength={1} maxLength={120} />
            </FormField>
            <FormField label={d('recipientRole')}>
              <input name="recipientRole" required minLength={1} maxLength={80} defaultValue={tr('Depo Sorumlusu', 'Warehouse Receiver', 'Lagerleiter')} />
            </FormField>
          </div>
          <div>
            <p style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>{d('SIMPLE_DRAWN')}</p>
            <p className="finance-meta" style={{ marginBottom: 6 }}>
              {tr(
                'İmza çizilirse çizilmiş imza kaydedilir. İmza çizilmeden gönderilirse kullanıcı onayı kaydedilir.',
                'Draw to record a handwritten signature. Submitting without a drawing records user approval.',
                'Eine Zeichnung wird als handschriftliche Unterschrift gespeichert. Ohne Zeichnung wird die Benutzerbestätigung erfasst.',
              )}
            </p>
            <SignaturePadCanvas
              value={drawnSvg}
              onChange={setDrawnSvg}
              clearLabel={d('clearSignature')}
              ariaLabel={d('SIMPLE_DRAWN')}
            />
          </div>

          <FormField label={d('consentStatement')}>
            <textarea
              name="consentStatement"
              className="epod-consent-textarea"
              rows={3}
              required
              minLength={10}
              maxLength={500}
              defaultValue={tr(
                'Teslim alınan miktar ve şerhlerin doğruluğunu onaylıyorum.',
                'I confirm the delivered quantities and reservations recorded above.',
                'Ich bestätige die oben erfassten Liefermengen und Vorbehalte.',
              )}
            />
          </FormField>

          {proofQueue.feedback}
          {clientError && <p role="alert">{clientError}</p>}
          <div className="private-actions epod-submit-bar">
            <Button type="submit" disabled={recordEpodMut.isPending || photoUploading}>
              <CheckCircle2 size={18} aria-hidden="true" />
              {recordEpodMut.isPending ? t.loading : d('recordEpod')}
            </Button>
          </div>
        </form>
      )}

      {!driver && activeTripId && (
        <div className="private-panel">
          <h3>{tr('Kayıtlı ePOD Teslimatları', 'Recorded ePOD Deliveries', 'Erfasste ePOD-Nachweise')}</h3>
          <OperationResult
            pending={epodsQuery.isPending}
            error={epodsQuery.error}
            retry={() => void epodsQuery.refetch()}
            empty={epods.length === 0}
          />
          {epods.length > 0 && (
            <ul className="account-records">
              {epods.map(epod => (
                <li key={epod.id} style={{ display: 'grid', gap: 8 }}>
                  <div className="private-section-head" style={{ marginBottom: 0 }}>
                    <strong>
                      {d('stopSeqLabel')} #{epod.stopSequence} · Rev {epod.revisionNumber} ({epod.isCurrent ? d('ACTIVE') : d('SUPERSEDED')})
                    </strong>
                    <div className="docs-badge-row">
                      <StatusBadge tone={epod.deliveryStatus === 'DELIVERED_CLEAN' ? 'success' : epod.deliveryStatus === 'REFUSED' ? 'danger' : 'warning'}>
                        {d('deliveryStatusLabel')}: {d(epod.deliveryStatus)}
                      </StatusBadge>
                      <StatusBadge
                        tone={epod.verificationStatus === 'VERIFIED' ? 'success' : epod.verificationStatus === 'DISPUTED' ? 'danger' : 'neutral'}
                        muted={epod.verificationStatus !== 'VERIFIED'}
                      >
                        {d('podVerificationLabel')}: {labelOrKey(epod.verificationStatus)}
                      </StatusBadge>
                    </div>
                  </div>
                  <p>
                    <strong>{epod.recipientName}</strong> ({epod.recipientRole}) ·{' '}
                    <time dateTime={epod.deliveredAtUtc}>{epod.deliveredAtUtc}</time>
                  </p>
                  <p className="finance-meta">
                    {d('expectedQty')}: {epod.expectedQuantity ?? '—'} · {d('deliveredQty')}: {epod.deliveredQuantity ?? '—'} ·{' '}
                    {d('damagedQty')}: {epod.damagedQuantity ?? 0} · {d('missingQty')}: {epod.missingQuantity ?? 0} {epod.unitLabel ?? ''}
                  </p>
                  {epod.reservations && <p><strong>{d('reservations')}:</strong> {epod.reservations}</p>}
                  {epod.geoConsentGiven && epod.geoLat !== null && epod.geoLng !== null && (
                    <p className="finance-meta">{tr('GPS (rızalı):', 'GPS (consented):', 'GPS (mit Einwilligung):')} {epod.geoLat}, {epod.geoLng}</p>
                  )}
                  <p className="finance-meta">
                    {tr('Fotoğraf:', 'Photos:', 'Fotos:')} {epod.photos?.length ?? 0} ·{' '}
                    {tr('İmza:', 'Signatures:', 'Signaturen:')} {epod.signatures?.length ?? 0}
                  </p>
                  {canWrite && epod.isCurrent && (
                    <div className="private-actions">
                      <Button
                        className="secondary"
                        type="button"
                        disabled={verifyEpodMut.isPending}
                        onClick={() => verifyEpodMut.mutate({ epod, status: 'VERIFIED' })}
                      >
                        <ShieldCheck size={15} aria-hidden="true" />
                        {d('VERIFIED')}
                      </Button>
                      <Button
                        className="secondary"
                        type="button"
                        disabled={verifyEpodMut.isPending}
                        onClick={() => verifyEpodMut.mutate({ epod, status: 'DISPUTED' })}
                      >
                        {d('DISPUTED')}
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
