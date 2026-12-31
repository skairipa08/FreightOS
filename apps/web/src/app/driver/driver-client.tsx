'use client';

import { apiFetch } from '@/lib/api-fetch';
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  DriverLinkEventType,
  DriverPortalSessionState,
  DriverPortalUploadCategory,
} from '@freightos/contracts';
import './driver-portal.css';

type QueueItem = {
  id: string;
  kind: 'EVENT' | 'UPLOAD' | 'PROOF';
  label: string;
  payload: Record<string, unknown>;
  status: 'PENDING' | 'FAILED';
  error?: string;
  createdAt: string;
};

const API_BASE = '/api/v1';

const STEP_ACTIONS: Array<{ type: DriverLinkEventType; label: string }> = [
  { type: 'ARRIVED_PICKUP', label: 'Yükleme noktasına vardım' },
  { type: 'LOADING_COMPLETE', label: 'Yükleme tamamlandı' },
  { type: 'DEPARTED_PICKUP', label: 'Yola çıktım' },
  { type: 'ARRIVED_DELIVERY', label: 'Teslimat noktasına vardım' },
  { type: 'WAITING_START', label: 'Bekleme başladı' },
  { type: 'WAITING_END', label: 'Bekleme bitti' },
];

const EVENT_LABELS: Record<string, string> = {
  ARRIVED_PICKUP: 'Yükleme noktasına varış',
  LOADING_COMPLETE: 'Yükleme tamamlandı',
  DEPARTED_PICKUP: 'Çıkış yapıldı',
  ARRIVED_DELIVERY: 'Teslimat noktasına varış',
  DELIVERY_COMPLETE: 'Teslimat tamamlandı',
  WAITING_START: 'Bekleme başladı',
  WAITING_END: 'Bekleme bitti',
  NOTE: 'Not',
};

function readQueue(key: string): QueueItem[] {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as QueueItem[]) : [];
  } catch {
    return [];
  }
}

function writeQueue(key: string, items: QueueItem[]) {
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Dosya okunamadı.'));
    reader.readAsDataURL(file);
  });
}

export function DriverPortalClient({ token }: { token: string }) {
  const queueKey = `fos_driver_queue_${token.slice(0, 12)}`;
  const [session, setSession] = useState<DriverPortalSessionState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [gpsEnabled, setGpsEnabled] = useState(false);
  const [note, setNote] = useState('');
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [uploadCategory, setUploadCategory] = useState<DriverPortalUploadCategory>('UNLOADING_PHOTO');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const [recipientName, setRecipientName] = useState('');
  const [deliveryStatus, setDeliveryStatus] = useState<'DELIVERED_CLEAN' | 'DELIVERED_WITH_RESERVATIONS' | 'PARTIAL_DELIVERY' | 'REFUSED'>('DELIVERED_CLEAN');
  const [reservations, setReservations] = useState('');

  const updateQueue = useCallback((next: QueueItem[]) => {
    setQueue(next);
    writeQueue(queueKey, next);
  }, [queueKey]);

  const exchangeAndLoad = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch(`${API_BASE}/driver-portal/exchange`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ token }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({})) as { message?: string };
        throw new Error(body.message ?? 'Bağlantı geçersiz, iptal edilmiş veya süresi dolmuş.');
      }
      const data = await res.json() as DriverPortalSessionState;
      setSession(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Oturum açılamadı.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  const refreshSession = useCallback(async () => {
    const res = await apiFetch(`${API_BASE}/driver-portal/session`, { credentials: 'include' });
    if (res.ok) {
      setSession(await res.json() as DriverPortalSessionState);
    }
  }, []);

  useEffect(() => {
    setQueue(readQueue(queueKey));
    void exchangeAndLoad();
  }, [exchangeAndLoad, queueKey]);

  async function readOptionalGps(): Promise<{ geoConsentGiven: boolean; geoLat?: number; geoLng?: number; geoAccuracyM?: number }> {
    if (!gpsEnabled || typeof navigator === 'undefined' || !navigator.geolocation) {
      return { geoConsentGiven: false };
    }
    return new Promise(resolve => {
      navigator.geolocation.getCurrentPosition(
        pos => resolve({
          geoConsentGiven: true,
          geoLat: pos.coords.latitude,
          geoLng: pos.coords.longitude,
          geoAccuracyM: pos.coords.accuracy,
        }),
        () => resolve({ geoConsentGiven: false }),
        { enableHighAccuracy: false, timeout: 4000, maximumAge: 60000 },
      );
    });
  }

  async function sendQueuedItem(item: QueueItem): Promise<boolean> {
    const endpoint = item.kind === 'EVENT'
      ? '/driver-portal/events'
      : item.kind === 'UPLOAD'
        ? '/driver-portal/documents'
        : '/driver-portal/delivery-proof';
    const res = await apiFetch(`${API_BASE}${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(item.payload),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({})) as { message?: string };
      throw new Error(body.message ?? `Sunucu hatası (${res.status})`);
    }
    return true;
  }

  async function enqueueAndSend(item: QueueItem): Promise<boolean> {
    setBusy(true);
    setStatusMessage(null);
    const withNew = [item, ...queue.filter(q => q.id !== item.id)];
    updateQueue(withNew);
    try {
      await sendQueuedItem(item);
      updateQueue(withNew.filter(q => q.id !== item.id));
      setStatusMessage(`${item.label} kaydedildi.`);
      await refreshSession();
      return true;
    } catch (err) {
      const failed = withNew.map(q => q.id === item.id
        ? { ...q, status: 'FAILED' as const, error: err instanceof Error ? err.message : 'Gönderim başarısız' }
        : q);
      updateQueue(failed);
      setStatusMessage(`Gönderim başarısız — yeniden deneme kuyruğunda saklandı: ${item.label}`);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function retryItem(item: QueueItem) {
    setBusy(true);
    try {
      await sendQueuedItem(item);
      updateQueue(queue.filter(q => q.id !== item.id));
      setStatusMessage(`${item.label} tekrar denendi ve kaydedildi.`);
      await refreshSession();
    } catch (err) {
      updateQueue(queue.map(q => q.id === item.id
        ? { ...q, status: 'FAILED', error: err instanceof Error ? err.message : 'Tekrar deneme başarısız' }
        : q));
    } finally {
      setBusy(false);
    }
  }

  async function handleEvent(eventType: DriverLinkEventType, label: string) {
    const geo = await readOptionalGps();
    const idempotencyKey = crypto.randomUUID();
    await enqueueAndSend({
      id: idempotencyKey,
      kind: 'EVENT',
      label,
      status: 'PENDING',
      createdAt: new Date().toISOString(),
      payload: {
        idempotencyKey,
        eventType,
        occurredAtUtc: new Date().toISOString(),
        note: note.trim() || undefined,
        ...geo,
      },
    });
    setNote('');
  }

  async function handleFileUpload(file: File | undefined) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setStatusMessage('Dosya 5 MB sınırını aşıyor. Lütfen daha küçük bir fotoğraf seçin.');
      return;
    }
    const base64Content = await fileToBase64(file);
    const idempotencyKey = crypto.randomUUID();
    const mimeType = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'].includes(file.type)
      ? file.type
      : 'image/jpeg';
    await enqueueAndSend({
      id: idempotencyKey,
      kind: 'UPLOAD',
      label: `Belge: ${file.name}`,
      status: 'PENDING',
      createdAt: new Date().toISOString(),
      payload: {
        idempotencyKey,
        category: uploadCategory,
        originalFileName: file.name,
        mimeType,
        base64Content,
      },
    });
  }

  async function handleDeliveryProof(event: React.FormEvent) {
    event.preventDefault();
    if (!recipientName.trim()) return;
    const geo = await readOptionalGps();
    const idempotencyKey = crypto.randomUUID();
    const ok = await enqueueAndSend({
      id: idempotencyKey,
      kind: 'PROOF',
      label: `Teslimat kanıtı (${recipientName.trim()})`,
      status: 'PENDING',
      createdAt: new Date().toISOString(),
      payload: {
        idempotencyKey,
        recipientName: recipientName.trim(),
        recipientRole: 'Teslim Alan',
        deliveredAtUtc: new Date().toISOString(),
        deliveryStatus,
        reservations: reservations.trim() || undefined,
        photoDocumentIds: session?.documents.slice(0, 6).map(d => d.id) ?? [],
        ...geo,
      },
    });
    if (ok) {
      setRecipientName('');
      setReservations('');
    }
  }

  const completedTypes = new Set(session?.events.map(e => e.eventType) ?? []);

  return (
    <main className="dp-shell" lang="tr">
      <div className="dp-container">
        <header className="dp-header">
          <div className="dp-brand">ZARVEKT · Sürücü Portalı</div>
          <span className={`dp-badge ${queue.length > 0 ? 'warn' : 'ok'}`}>
            {queue.length > 0 ? `${queue.length} bekleyen / hatalı` : 'Bağlantı hazır'}
          </span>
        </header>

        {loading && (
          <section className="dp-card" role="status">
            <p>Güvenli sürücü bağlantısı doğrulanıyor…</p>
          </section>
        )}

        {!loading && error && (
          <section className="dp-card" role="alert">
            <h2>Bağlantı açılamadı</h2>
            <p>{error}</p>
            <button type="button" className="dp-action-btn secondary" onClick={() => void exchangeAndLoad()}>
              Tekrar dene
            </button>
          </section>
        )}

        {!loading && session && (
          <>
            <section className="dp-card">
              <h2>Sefer Özeti · {session.trip.reference}</h2>
              <dl className="dp-meta-grid">
                <div><dt>Güzergâh</dt><dd>{session.trip.originCity} → {session.trip.destinationCity}</dd></div>
                <div><dt>Araç</dt><dd>{session.trip.vehiclePlate}</dd></div>
                <div><dt>Yük</dt><dd>{session.trip.cargo} ({session.trip.weightKg} kg)</dd></div>
                <div><dt>Toplam Bekleme</dt><dd>{session.totalWaitingMinutes} dk</dd></div>
              </dl>
              <label className="dp-toggle">
                <input
                  type="checkbox"
                  checked={gpsEnabled}
                  onChange={e => setGpsEnabled(e.target.checked)}
                />
                Konum paylaşımını aç (isteğe bağlı, kapalıyken gönderilmez)
              </label>
            </section>

            <section className="dp-card" data-testid="driver-rest-compliance-card">
              <h2>Mola, Dinlenme ve Yakıt Bilgisi (TR)</h2>
              <p style={{ margin: '6px 0', fontSize: 13 }}>
                Bu sefer için sunucuda doğrulanmış bir mola veya yakıt ikmal planı atanmamıştır. Sürücü takograf geçmişi doğrulanmadan yasal uyum garantisi verilmez.
              </p>
              <p style={{ margin: 0, fontSize: 12, opacity: 0.85 }}>
                Canlı tır parkı doluluğu ve canlı pompa fiyatları Türkiye genelinde <strong>UNAVAILABLE</strong> (yalnızca statik OSM envanteri mevcuttur).
              </p>
            </section>

            {statusMessage && (
              <div className="dp-card" role="status">{statusMessage}</div>
            )}

            {queue.length > 0 && (
              <section className="dp-card" aria-label="Gönderim kuyruğu">
                <h2>Yeniden Deneme Kuyruğu ({queue.length})</h2>
                <ul className="dp-queue-list">
                  {queue.map(item => (
                    <li key={item.id} className="dp-queue-item">
                      <div>
                        <strong>{item.label}</strong>
                        {item.error && <div style={{ color: '#f87171', fontSize: 12 }}>{item.error}</div>}
                      </div>
                      <button
                        type="button"
                        className="dp-action-btn secondary"
                        disabled={busy}
                        onClick={() => void retryItem(item)}
                      >
                        Yeniden Dene
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className="dp-card">
              <h2>1. Sefer Durum Bildirimi</h2>
              <label className="dp-field">
                <span>Opsiyonel not</span>
                <input
                  type="text"
                  maxLength={500}
                  value={note}
                  onChange={e => setNote(e.target.value)}
                  placeholder="Örn. Rampa 4 bekleniyor"
                />
              </label>
              <div className="dp-steps">
                {STEP_ACTIONS.map(action => {
                  const done = completedTypes.has(action.type);
                  return (
                    <button
                      key={action.type}
                      type="button"
                      disabled={busy}
                      className={`dp-action-btn ${done ? 'done' : ''}`}
                      onClick={() => void handleEvent(action.type, action.label)}
                    >
                      {done ? `✓ ${action.label}` : action.label}
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="dp-card">
              <h2>2. Belge / Fotoğraf Yükle</h2>
              <label className="dp-field">
                <span>Belge türü</span>
                <select
                  value={uploadCategory}
                  onChange={e => setUploadCategory(e.target.value as DriverPortalUploadCategory)}
                >
                  <option value="LOADING_PHOTO">Yükleme fotoğrafı</option>
                  <option value="UNLOADING_PHOTO">Teslimat fotoğrafı</option>
                  <option value="POD">Teslim fişi (POD)</option>
                  <option value="CMR">CMR taraması</option>
                  <option value="OTHER">Diğer operasyon belgesi</option>
                </select>
              </label>
              <div className="dp-field">
                <span>Belge veya fotoğraf yükle (PDF, JPG, PNG, WEBP — en fazla 5 MB)</span>
                <div className="dp-upload-actions">
                  <button
                    type="button"
                    disabled={busy}
                    className="dp-action-btn secondary"
                    data-testid="driver-pick-file"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    Dosya / galeri seç
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    className="dp-action-btn"
                    data-testid="driver-capture-camera"
                    onClick={() => cameraInputRef.current?.click()}
                  >
                    Kamerayla çek
                  </button>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  disabled={busy}
                  className="dp-hidden-file"
                  aria-label="Dosya veya galeri seç (PDF, JPG, PNG, WEBP)"
                  data-testid="driver-file-input"
                  onChange={e => {
                    const file = e.target.files?.[0];
                    e.currentTarget.value = '';
                    void handleFileUpload(file);
                  }}
                />
                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  disabled={busy}
                  className="dp-hidden-file"
                  aria-label="Kamerayla fotoğraf çek"
                  data-testid="driver-camera-input"
                  onChange={e => {
                    const file = e.target.files?.[0];
                    e.currentTarget.value = '';
                    void handleFileUpload(file);
                  }}
                />
              </div>
              {session.documents.length > 0 && (
                <ul className="dp-timeline">
                  {session.documents.map(doc => (
                    <li key={doc.id} className="dp-timeline-item">
                      <span>{doc.originalFileName} · {Math.round(doc.sizeBytes / 1024)} KB</span>
                      <span className={`dp-badge ${doc.quarantined ? 'warn' : 'ok'}`}>
                        {doc.quarantined ? 'Tarama / Karantina' : 'Temiz'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="dp-card">
              <h2>3. Teslimat Kanıtı (ePOD)</h2>
              <form onSubmit={e => void handleDeliveryProof(e)} style={{ display: 'grid', gap: 10 }}>
                <label className="dp-field">
                  <span>Teslim alan ad soyad</span>
                  <input
                    required
                    minLength={2}
                    maxLength={120}
                    value={recipientName}
                    onChange={e => setRecipientName(e.target.value)}
                    placeholder="Örn. Mehmet Kaya"
                  />
                </label>
                <label className="dp-field">
                  <span>Teslimat durumu</span>
                  <select
                    value={deliveryStatus}
                    onChange={e => setDeliveryStatus(e.target.value as typeof deliveryStatus)}
                  >
                    <option value="DELIVERED_CLEAN">Sorunsuz teslim edildi</option>
                    <option value="DELIVERED_WITH_RESERVATIONS">Çekinceli teslim</option>
                    <option value="PARTIAL_DELIVERY">Kısmi teslimat</option>
                    <option value="REFUSED">Reddedildi</option>
                  </select>
                </label>
                <label className="dp-field">
                  <span>Çekince / açıklama (isteğe bağlı)</span>
                  <textarea
                    rows={2}
                    maxLength={600}
                    value={reservations}
                    onChange={e => setReservations(e.target.value)}
                  />
                </label>
                <button type="submit" className="dp-action-btn" disabled={busy || recipientName.trim().length < 2}>
                  Teslimatı Tamamla ve Kanıtı Kaydet
                </button>
              </form>
            </section>

            {session.events.length > 0 && (
              <section className="dp-card">
                <h2>Kayıtlı Hareketler ({session.events.length})</h2>
                <ul className="dp-timeline">
                  {session.events.map(ev => (
                    <li key={ev.id} className="dp-timeline-item">
                      <strong>{EVENT_LABELS[ev.eventType] ?? ev.eventType}</strong>
                      <span>
                        {new Date(ev.occurredAtUtc).toLocaleString('tr-TR')}
                        {ev.waitingMinutes !== null ? ` · ${ev.waitingMinutes} dk bekleme` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <p className="dp-notice">{session.legalNotice}</p>
          </>
        )}
      </div>
    </main>
  );
}
