import { useEffect, useRef, useState } from 'react';
import { routeCalculateResponseSchema, tripLocation, type Trip, type LocationUpdate } from '@freightos/contracts';
import { Button } from '@/components/ui/button';
import { useWorkspaceRequest } from './workspace-request';
import { useMarketCopy } from './marketplace-copy';
import { PilotMap } from './pilot-map';

export function TripGps({ trip, dispatch, organizationId }: { trip: Trip; dispatch: boolean; organizationId: string }) {
  const { id, snapshot } = trip;
  const [route, setRoute] = useState<'idle' | 'busy' | 'saved' | 'missing'>('idle');
  const request = useWorkspaceRequest();
  const { tr } = useMarketCopy();
  const path = '/trips/' + id + '/location';
  const [view, setView] = useState<typeof tripLocation._output>();
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState(false);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    const refresh = async () => {
      try {
        const result = await request(path, tripLocation, { organizationId, signal: abort.signal });
        if (!abort.signal.aborted) setView(result);
      } catch {
        if (!abort.signal.aborted) { setView(undefined); stop.current?.(); }
      }
    };
    void refresh();
    const timer = setInterval(refresh, 15000);
    const cleanup = () => stop.current?.();
    window.addEventListener('pagehide', cleanup);
    return () => { abort.abort(); clearInterval(timer); window.removeEventListener('pagehide', cleanup); cleanup(); };
  }, [path, organizationId, request]);
  async function plan() {
    setRoute('busy');
    try {
      const res = await request('/routing/calculate', routeCalculateResponseSchema, {
        method: 'POST', organizationId, body: {
          tripId: id, vehicleId: trip.vehicleId, trailerId: trip.trailerId, driverId: trip.driverId,
          pickupLocation: { city: snapshot.originCity, country: snapshot.originCountry },
          deliveryLocation: { city: snapshot.destinationCity, country: snapshot.destinationCountry },
          payloadKg: snapshot.weightKg, currency: 'TRY', persistSnapshot: true,
          preferredProvider: 'CUSTOM', allowFallbackProvider: false, avoidFerry: true,
        },
      });
      setRoute(res.snapshotId && res.alternatives.some(a => a.warnings.includes('MARMARA_OSM_UNVERIFIED')) ? 'saved' : 'missing');
    } catch { setRoute('missing'); }
  }
  function start() {
    if (!navigator.geolocation || !window.isSecureContext) { setError(true); return; }
    const session = crypto.randomUUID();
    let closed = false, busy = false;
    const send = (fix: LocationUpdate['fix']) => request(path, tripLocation,
      { organizationId, method: 'POST', body: { session, fix } });
    function fail() {
      if (!closed) { stop.current?.(); setError(true); }
    }
    function sample() {
      if (busy || closed) return;
      busy = true;
      navigator.geolocation.getCurrentPosition(async ({coords, timestamp}) => {
        if (closed) return;
        try {
          const result = await send({ lat: coords.latitude, lng: coords.longitude,
            accuracy: coords.accuracy, recordedAt: new Date(timestamp).toISOString() });
          if (!closed) setView(result);
        } catch { fail(); } finally { busy = false; }
      }, fail, { timeout: 12000, maximumAge: 0, enableHighAccuracy: true });
    }
    const timer = setInterval(sample, 20000);
    stop.current = () => {
      closed = true;
      clearInterval(timer);
      stop.current = null;
      setSharing(false);
      setView(v => v && { ...v, fix: null });
      void send(null).catch(() => setError(true));
    };
    setError(false); setSharing(true); sample();
  }
  if (!view) return null;
  return <section>
    <h3>{tr('Araç konumu', 'Vehicle position', 'Fahrzeugposition')}</h3>
    {dispatch && snapshot.originCountry === 'TR' && snapshot.destinationCountry === 'TR' && <>
      <Button type="button" className="secondary" disabled={route === 'busy'} onClick={() => void plan()}>
        {tr('Marmara takip rotasını kaydet','Save Marmara tracking route','Marmara-Route speichern')}
      </Button>
      {route === 'saved' && <p role="status">{tr('Yaklaşık rota kaydedildi.','Approximate route saved.','Ungefähre Route gespeichert.')}</p>}
      {route === 'missing' && <p role="status">{tr('Yerel rota veya araç ölçüleri eksik.', 'Local route or vehicle details unavailable.', 'Lokale Route oder Fahrzeugdaten fehlen.')}</p>}
    </>}
    {view.canShare && <>
      <p>{tr('Bu ekran açıkken konumunuzu filo yetkilileriyle paylaşın. Son konum 90 saniyede silinir.',
        'Share with fleet dispatch while this screen is open. The last fix expires in 90 seconds.',
        'Standort bei geöffnetem Fenster mit der Disposition teilen. Löschung nach 90 Sekunden.')}</p>
      <Button type="button" onClick={() => sharing ? stop.current?.() : start()}>{sharing
        ? tr('Paylaşımı durdur','Stop sharing','Freigabe beenden') : tr('Konumumu paylaş','Share my location','Standort teilen')}</Button>
    </>}
    {error && <p role="alert">{tr('Konum iznini ve bağlantıyı kontrol edin.', 'Check permission and connection.', 'Berechtigung und Verbindung prüfen.')}</p>}
    {view.fix ? <><p>{new Date(view.fix.recordedAt).toLocaleString()} · ±{Math.round(view.fix.accuracy)} m</p>
      {view.progress && !view.progress.onRoute && <p role="status">{tr('Olası rota sapması','Possible route deviation','Mögliche Routenabweichung')}</p>}
      {view.progress?.remainingMinutes != null && <p>{tr('Tahmini kalan sürüş','Estimated remaining drive','Geschätzte Restfahrzeit')} · {view.progress.remainingMinutes} min
        {Date.parse(view.fix.recordedAt) + view.progress.remainingMinutes * 60000 > Date.parse(trip.plannedDelivery)
          && <strong> · {tr('Gecikme riski','Delay risk','Verspätungsrisiko')}</strong>}</p>}
      {view.progress?.trafficDelay != null && <small>© TomTom · {tr('Örnek yol kesimi','Sampled segment','Straßenabschnitt')} +{view.progress.trafficDelay} min</small>}
      <PilotMap point={view.fix} /></> : <p role="status">{tr('Güncel konum yok','No recent position','Kein aktueller Standort')}</p>}
  </section>;
}
