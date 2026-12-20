import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { tomtomPairResult, tomtomComparisonResult, type TomtomComparisonInput } from '@freightos/contracts';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { PilotMap } from './pilot-map';
import { useRoutingCopy } from './routing-copy';
import { useWorkspaceRequest } from './workspace-request';

type Leg = Omit<TomtomComparisonInput, 'shortest' | 'maxAxleKg'>;

function parsePin(raw: string) {
  if (!raw.trim()) return undefined;
  const parts = raw.split(',').map(Number);
  const [lat, lng] = parts;
  return parts.length === 2 && lat > 39 && lat < 42.2 && lng > 25.5 && lng < 31.5 ? { lat, lng } : null;
}

export function TomtomComparison({ organizationId, leg, start, transfer }: {
  transfer?: (values: { loadedKm: string; emptyKm: string; driveHours: string }) => void;
  organizationId: string; leg: Leg; start?: string;
}) {
  const request = useWorkspaceRequest();
  const { tr, locale } = useRoutingCopy();
  const [approach, setApproach] = useState<{ id: string; seconds: number; pinned: boolean }>();
  const pair = useMutation({
    retry: false,
    mutationFn: (body: { emptyId: string; loadedId: string; matching: boolean }) =>
      request('/routing/tomtom-pair', tomtomPairResult, { organizationId, method: 'POST', body }),
    onSuccess: (data, body) => { if (!body.matching) transfer?.(data); },
  });
  const [empty, setEmpty] = useState(false);
  const [axle, setAxle] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const originPin = parsePin(from);
  const destinationPin = parsePin(to);
  const invalid = originPin === null || destinationPin === null ||
    (!!axle && (!Number.isInteger(Number(axle)) || Number(axle) < 1 || Number(axle) > 100000));
  const [selected, setSelected] = useState(0);
  const check = useMutation({
    retry: false,
    mutationFn: (body: TomtomComparisonInput) => request('/routing/tomtom-compare', tomtomComparisonResult,
      { organizationId, method: 'POST', body }),
  });
  const errors = {
    PROFILE: tr('Ölçü, ağırlık ve aks bilgilerini kontrol edin.', 'Check dimensions, weight and axles.', 'Maße, Gewicht und Achsen prüfen.'),
    LOCATION: tr('İki farklı Marmara şehri seçin.', 'Choose two distinct Marmara cities.', 'Zwei verschiedene Marmara-Städte wählen.'),
    PAST: tr('İleri bir kalkış saati seçin.', 'Select a future departure.', 'Zukünftige Abfahrt wählen.'),
    DISABLED: tr('Yerel TomTom pilotu kapalı.', 'Local TomTom pilot disabled.', 'Lokaler TomTom-Pilot deaktiviert.'),
    QUOTA: tr('Aylık deneme sınırına ulaşıldı.', 'Monthly pilot limit reached.', 'Monatslimit erreicht.'),
    UNAVAILABLE: tr('TomTom rotası alınamadı.', 'TomTom route unavailable.', 'TomTom-Route nicht verfügbar.'),
  };
  const result = check.data && 'routes' in check.data ? check.data : null;
  const route = result?.routes[selected];
  const origin = empty && start ? start : leg.origin;
  const destination = empty ? leg.origin : leg.destination;
  function run(shortest: boolean) {
    if (invalid) return;
    pair.reset();
    setSelected(0);
    check.mutate({ ...leg,
      departureAt: !empty && approach ? new Date(Date.parse(leg.departureAt) + approach.seconds * 1000).toISOString() : leg.departureAt,
      origin, destination, originPin, destinationPin, payloadKg: empty ? 0 : leg.payloadKg,
      shortest, maxAxleKg: axle ? Number(axle) : undefined });
  }
  return <section className="private-panel private-form" aria-label="TomTom">
    <h2>TomTom · {tr('Kamyon rota kontrolü', 'Truck route check', 'Lkw-Routenprüfung')}</h2>
    <p>{tr('Deneme · TomTom’a şehir merkezleri, kalkış ve araç ölçüleri gönderilir. Ücret bilinmiyor. Aktarım için önce boş yaklaşmayı seçin. İki bölümde de aks yükünü girin.',
      'Evaluation · City centres, departure and truck specifications go to TomTom. Prices unknown. Select the empty approach first and enter axle weights on both legs.',
      'Test · Stadtzentren, Abfahrt und Fahrzeugdaten gehen an TomTom. Preise unbekannt. Zuerst Leerfahrt wählen und beide Achslasten angeben.')}</p>
    <div className="finance-fields route-setup">
      {start && <FormField label={tr('Bölüm', 'Leg', 'Abschnitt')}>
        <select disabled={check.isPending} value={empty ? 'empty' : 'haul'} onChange={e => {
          setApproach(undefined); pair.reset(); setEmpty(e.target.value === 'empty'); setAxle(''); setFrom(''); setTo(''); check.reset();
        }}>
          <option value="haul">{tr('Yüklü', 'Loaded', 'Beladen')}</option>
          <option value="empty">{tr('Boş yaklaşma', 'Empty approach', 'Leerfahrt')}</option>
        </select>
      </FormField>}
      <FormField label={tr('En ağır aks (kg, isteğe bağlı)', 'Heaviest axle (kg, optional)', 'Schwerste Achse (kg, optional)')}>
        <input type="number" min={1} step={1} max={100000} disabled={check.isPending} value={axle}
          onChange={e => { setAxle(e.target.value); check.reset(); }} />
      </FormField>
    </div>
    {approach && <p>{tr('Boş yaklaşma seçildi. Yüklü kalkış', 'Empty leg selected. Loaded departure', 'Leerfahrt gewählt. Abfahrt beladen')} · {new Date(Date.parse(leg.departureAt) + approach.seconds * 1000).toLocaleString(locale)}</p>}
    <details>
      <summary>{tr('Şehir merkezi yerine giriş noktası kullan', 'Use a gate instead of the city centre', 'Tor statt Stadtzentrum verwenden')}</summary>
      <p>{tr('Girdiğiniz koordinatlar TomTom’a gönderilir. Boş alanlarda şehir merkezi kullanılır.',
        'Entered coordinates go to TomTom. Blank fields use city centres.',
        'Koordinaten werden an TomTom gesendet. Leere Felder verwenden Stadtzentren.')}</p>
      <div className="finance-fields route-setup">
        <FormField label={tr('Başlangıç · enlem, boylam', 'Origin · latitude, longitude', 'Start · Breite, Länge')}>
          <input value={from} disabled={check.isPending || !!approach} onChange={e => { setFrom(e.target.value); check.reset(); }} />
        </FormField>
        <FormField label={tr('Varış · enlem, boylam', 'Destination · latitude, longitude', 'Ziel · Breite, Länge')}>
          <input value={to} disabled={check.isPending} onChange={e => { setTo(e.target.value); check.reset(); }} />
        </FormField>
      </div>
    </details>
    {invalid && <p role="alert">{tr('Aks yükünü ve Marmara koordinatlarını kontrol edin.', 'Check axle weight and Marmara coordinates.', 'Achslast und Marmara-Koordinaten prüfen.')}</p>}
    <strong>{originPin ? from : origin} → {destinationPin ? to : destination} · {empty ? 0 : leg.payloadKg} kg</strong>
    <div className="finance-meta">
      <Button disabled={check.isPending || invalid} onClick={() => run(false)}>{tr('En hızlı ve alternatifler', 'Fastest and alternatives', 'Schnellste und Alternativen')}</Button>
      <Button className="secondary" disabled={check.isPending || invalid} onClick={() => run(true)}>{tr('En kısa', 'Shortest', 'Kürzeste')}</Button>
    </div>
    <div role="status">
      {check.isPending && tr('Hesaplanıyor…', 'Calculating…', 'Berechnung…')}
      {check.isError && errors.UNAVAILABLE}
      {check.data && 'error' in check.data && errors[check.data.error]}
    </div>
    {result && route && <>
      <p>{check.variables?.shortest ? tr('En kısa', 'Shortest', 'Kürzeste') : tr('En hızlı ve alternatifler', 'Fastest and alternatives', 'Schnellste und Alternativen')}</p>
      <div className="finance-meta">
        {result.routes.map((item, i) => <Button key={i} className={selected === i ? '' : 'secondary'}
          aria-pressed={selected === i} onClick={() => { pair.reset(); setSelected(i); }}>
          {i+1} · {(item.distanceMetres/1000).toLocaleString(locale)} km · {Math.ceil(item.seconds/60)} min
          {item.truckStatus === 'BLOCKED' && ' ⚠'}
        </Button>)}
      </div>
      <strong role="status">{route.truckStatus === 'BLOCKED'
        ? tr('Uygun değil', 'Not suitable', 'Nicht geeignet')
        : route.truckStatus === 'UNKNOWN' ? tr('Kamyon uygunluğu bilinmiyor', 'Truck suitability unknown', 'Lkw-Eignung unbekannt')
        : tr('Kamyon modu tüm rotayı kapsıyor. Kısıtları ayrıca doğrulayın.', 'Truck mode throughout. Verify restrictions separately.', 'Durchgehend Lkw-Modus. Einschränkungen separat prüfen.')}</strong>
      {!!route.blocked.length && <p>{tr('Kamyon geçişine uygun olmayan kesimler (kırmızı)', 'Sections unsuitable for trucks (red)', 'Für Lkw ungeeignete Abschnitte (rot)')} · {route.blocked.length}</p>}
      {route.ferry && <p>{tr('Feribot gerekiyor', 'Ferry required', 'Fähre erforderlich')}</p>}
      {!result.axleChecked && <p>{tr('Aks yükü kontrol edilmedi.', 'Axle weight unchecked.', 'Achslast ungeprüft.')}</p>}
      <p>{tr('Ücretli kesimler', 'Toll sections', 'Mautabschnitte')} · {route.tollSections}
        {route.tollAvoidanceIncomplete && tr(' · Ücretli yollar tamamen önlenemedi.', ' · Toll avoidance incomplete.', ' · Maut nicht vollständig vermieden.')}</p>
      {empty && route.evidenceId && <Button onClick={() => {
        setApproach({ id: route.evidenceId!, seconds: route.seconds, pinned: !!(originPin || destinationPin) });
        setEmpty(false); setFrom(to); setTo(''); setAxle(''); check.reset();
      }}>{tr('Boş yaklaşmayı seç', 'Select empty approach', 'Leerfahrt auswählen')}</Button>}
      {approach && route.evidenceId && <div className="finance-meta">
        {transfer && <Button disabled={pair.isPending} onClick={() =>
          pair.mutate({ emptyId: approach.id, loadedId: route.evidenceId!, matching: false })}>
          {tr('Finansa aktar', 'Use in finance', 'In Finanzen übernehmen')}</Button>}
        {(approach.pinned || destinationPin) && <span>{tr('Kapı koordinatları şehir bazlı ilanlarla eşleştirilmez.', 'Gate pins cannot match city-only listings.', 'Torpositionen passen nicht zu reinen Stadtangaben.')}</span>}
        {!approach.pinned && !destinationPin && <Button disabled={pair.isPending} onClick={() =>
          pair.mutate({ emptyId: approach.id, loadedId: route.evidenceId!, matching: true })}>
          {tr('Eşleştirmede kullan', 'Use in matching', 'Für Matching verwenden')}</Button>}
        {pair.isSuccess && pair.variables.matching && <span role="status">{tr('Aynı hat ve yük için etkin · en fazla 15 dk', 'Active for this lane and load · up to 15 min', 'Für Strecke und Ladung aktiv · bis 15 Min.')}</span>}
        {pair.isError && <span role="alert">{tr('İki bölümü yeniden hesaplayın.', 'Recalculate both legs.', 'Beide Abschnitte neu berechnen.')}</span>}
      </div>}
      <PilotMap routes={result.routes.map((r, i) => ({ alternativeId: String(i), legs: [{ geometry: r.geometry }] }))}
        selected={String(selected)} blocked={route.blocked.map(([a,b]) => route.geometry.slice(a,b+1))} />
      <small>© TomTom · {tr('Pilot rota tahmini', 'Pilot route estimate', 'Pilot-Routenschätzung')}</small>
    </>}
  </section>;
}
