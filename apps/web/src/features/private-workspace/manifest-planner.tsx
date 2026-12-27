import { allocatePostedCosts, decimal, money as amountText } from '@freightos/cpie';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  manifestView,
  insertionScan,
  reorderResult,
  reorderRequest,
  sharedRates,
  planOrigin,
  planObjective,
  objectiveWeights,
  marketBooking,
  vehiclePageSchema,
  driverPageSchema,
  type ManifestView,
  type PlanAction,
  type PlanRequest,
} from '@freightos/contracts';
import type { z } from 'zod';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { useWorkspaceRequest } from './workspace-request';
import { useMarketCopy } from './marketplace-copy';
import { OperationResult, operationKey, type OperationContext } from './operations-ui';
import { formatOperationTime } from './operations-time';
import { useDocumentsApi } from './documents-api';
import { VehicleMark } from './vehicle-mark';
import { EpodPanel } from './epod-panel';
import { ConsolidationPresetSandbox } from './consolidation-preset-sandbox';
import './manifest.css';

type Booking = z.infer<typeof marketBooking>;
export function ManifestPlanner({
  context,
  bookings,
  timeZone,
}: {
  context: OperationContext;
  bookings: Booking[];
  timeZone: string;
}) {
  const { tr, money, locale, term } = useMarketCopy();
  const request = useWorkspaceRequest();
  const client = useQueryClient();
  const organizationId = context.organization.id;
  const key = [...operationKey(context.userId, organizationId), 'manifests'];
  const plans = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => request('/manifests?limit=50', manifestView.array(), { organizationId, signal }),
  });
  const fleet = useQuery({
    queryKey: [...key, 'fleet'],
    queryFn: ({ signal }) => request('/vehicles?limit=50', vehiclePageSchema, { organizationId, signal }),
  });
  const drivers = useQuery({
    queryKey: [...key, 'drivers'],
    queryFn: ({ signal }) => request('/drivers?limit=50', driverPageSchema, { organizationId, signal }),
  });
  const [selected, setSelected] = useState('');
  const [vehicle, setVehicle] = useState('');
  const [rateError, setRateError] = useState(false);
  const [weighted, setWeighted] = useState(false);
  const [weightError, setWeightError] = useState(false);
  const weightLabels = {
    profit: tr('Kâr', 'Profit', 'Gewinn'),
    profitPerDay: tr('Kâr / 24 saat', 'Profit / 24 h', 'Gewinn / 24 Std.'),
    emptyKm: tr('Boş km', 'Empty km', 'Leerkilometer'),
    distance: tr('Mesafe', 'Distance', 'Strecke'),
    utilisation: tr('Ton-km kullanımı', 'Tonne-km utilisation', 'Tonnenkilometer-Auslastung'),
  };
  const weightedLabel = tr('Ağırlıklı puan', 'Weighted score', 'Gewichtete Punktzahl');
  const [scenario, setScenario] = useState(false);
  const [review, setReview] = useState('');
  const [ids, setIds] = useState<string[]>([]);
  const [redirectStop, setRedirectStop] = useState('');
  const [damageStop, setDamageStop] = useState('');
  const [evidence, setEvidence] = useState<string>();
  const plan = plans.data?.find((p) => p.id === selected) ?? plans.data?.[0];
  const scan = useMutation({
    mutationFn: (target: ManifestView) =>
      request('/manifests/' + target.id + '/candidates', insertionScan, {
        organizationId,
        method: 'POST',
        body: { version: target.version },
      }),
    onSuccess: async (result) => {
      client.setQueryData<ManifestView[]>(key, (old) =>
        old?.map((row) =>
          row.id === result.planId && row.version === result.version - 1
            ? { ...row, version: result.version }
            : row,
        ),
      );
      await client.invalidateQueries({ queryKey: key, exact: true });
    },
  });
  const scanned =
    scan.data && scan.data.planId === plan?.id && scan.data.version === plan.version ? scan.data : undefined;
  const motor = fleet.data?.items.find((v) => v.id === vehicle);
  const submit = useMutation({
    mutationFn: (
      body: PlanRequest | PlanAction | 'roads' | { origin: z.infer<typeof planOrigin>; version: number },
    ) =>
      request(
        '/manifests' +
          (body === 'roads' || ('version' in body && 'origin' in body)
            ? '/' + plan!.id + '/roads'
            : 'action' in body
              ? '/' + plan!.id
              : ''),
        manifestView,
        { method: 'POST', body: body === 'roads' ? {} : body, organizationId },
      ),
    onSuccess: async (row) => {
      client.setQueryData<ManifestView[]>(key, (old) => [row, ...(old ?? []).filter((p) => p.id !== row.id)]);
      setSelected(row.id);
      setEvidence(undefined);
      setReview('');
      await client.invalidateQueries({ queryKey: operationKey(context.userId, organizationId) });
    },
  });
  const act = (action: PlanAction['action']) =>
    submit.mutate({
      action,
      version: plan!.version,
      ...(action === 'CONFIRM' || action === 'UNASSIGN' || action === 'RECONCILE' ? { review } : {}),
    });
  const current = plan?.stops[plan.next];
  const delivery = current?.key.startsWith('D');
  const refused = delivery && plan?.attempts?.at(-1)?.outcome === 'REFUSED';
  const redirecting = refused && plan && redirectStop === plan.id + plan.version;
  const jobs = bookings.filter(
    (b) =>
      b.carrier.id === organizationId &&
      b.status === 'CONFIRMED' &&
      !b.transportStatus &&
      b.listing.mode === 'LTL',
  );
  const busy = submit.isPending || scan.isPending;
  const num = (n: number | null) => (n === null ? '—' : n.toLocaleString(locale, { maximumFractionDigits: 3 }));
  const title = (id: string) => plan?.jobs.find((j) => j.id === id)?.title;
  const states = {
    DRAFT: tr('Taslak', 'Draft', 'Entwurf'),
    RESERVED: tr('Ayrıldı', 'Reserved', 'Reserviert'),
    CONFIRMED: tr('Onaylı', 'Confirmed', 'Bestätigt'),
    RUNNING: tr('Yolda', 'In progress', 'Unterwegs'),
    DELIVERED: tr('Teslim edildi', 'Delivered', 'Zugestellt'),
    COMPLETED: tr('Tamamlandı', 'Complete', 'Abgeschlossen'),
    RELEASED: tr('Serbest', 'Released', 'Freigegeben'),
  };
  const labels: Record<string, string> = {
    NEXT_JOB: tr('Sonraki iş saati', 'Next job time', 'Folgetermin'),
    UNAVAILABLE: tr('Geçiş sınıfı bilinmiyor', 'Toll class unavailable', 'Mautklasse unbekannt'),
    UNVERIFIED: tr('Sürüş rejimi doğrulanmadı', 'Driving rules unverified', 'Lenkzeitregeln ungeprüft'),
    TR_REVIEW: tr('Türkiye sürüş süreleri', 'Turkish driving hours', 'Lenkzeiten Türkei'),
    EU_561_REVIEW: tr('AB 561/2006 süreleri', 'EU 561/2006 hours', 'Lenkzeiten EU 561/2006'),
    AETR_REVIEW: tr('AETR kontrolü', 'Review AETR', 'AETR prüfen'),
    DE_DISTANCE_REVIEW: tr('Mesafeye bağlı geçiş', 'Distance toll', 'Streckenmaut'),
    DE_OUTSIDE_WEIGHT_SCOPE: tr(
      'Tonaj eşiği aşılmıyor',
      'Within weight threshold',
      'Gewichtsgrenze nicht überschritten',
    ),
    AT_VIGNETTE_REVIEW: tr('Vinyet ve özel kesimler', 'Vignette and special sections', 'Vignette und Sondermaut'),
    AT_GO_REVIEW: 'GO-Maut',
    BE_N1_BC_REVIEW: tr('N1/BC ruhsat kontrolü', 'Check N1/BC registration', 'N1/BC-Zulassung prüfen'),
    BE_VIAPASS_REVIEW: 'Viapass',
    NL_N2_N3_REVIEW: tr(
      'N2/N3 ruhsat ve muafiyet',
      'N2/N3 registration and exemption',
      'N2/N3-Zulassung und Ausnahme',
    ),
    PL_LIGHT_REVIEW: tr('Hafif araç geçişleri', 'Light vehicle tolls', 'Maut für leichte Fahrzeuge'),
    PL_ETOLL_REVIEW: 'e-TOLL',
    ...Object.fromEntries(
      [1, 2, 3, 4].map((i) => [
        'FR_' + i + '_REVIEW',
        tr('Otoyol sınıfı', 'Motorway class', 'Mautklasse') + ' ' + i,
      ]),
    ),
    ...Object.fromEntries(
      [1, 2].map((i) => ['KGM_' + i + '_REVIEW', 'KGM · ' + tr('Sınıf', 'Class', 'Klasse') + ' ' + i]),
    ),
    PAYLOAD: tr('Ağırlık aşıldı', 'Payload exceeded', 'Nutzlast überschritten'),
    VOLUME: tr('Hacim aşıldı', 'Volume exceeded', 'Volumen überschritten'),
    WINDOW: tr('Saatler çakışıyor', 'Time conflict', 'Zeitkonflikt'),
    ORDER: tr('Durak sırası', 'Stop order', 'Reihenfolge'),
    LAYOUT_UNRESOLVED: tr('Taban yerleşimi belirsiz', 'Floor layout unresolved', 'Bodenbelegung ungeklärt'),
    PLACEMENT: tr('Yerleşim', 'Placement', 'Platzierung'),
    AXLE_DISTRIBUTION: tr('Dingil yükü', 'Axle loads', 'Achslast'),
    OK: tr('Tamamlandı', 'Complete', 'Erledigt'),
    MISSING: tr('Eksik', 'Missing', 'Fehlmenge'),
    PARTIAL: tr('Kısmi', 'Partial', 'Teilweise'),
    DAMAGED: tr('Hasar', 'Damage', 'Schaden'),
    REFUSED: tr('Reddedildi', 'Refused', 'Verweigert'),
    DRIVER_HISTORY: tr('Sürüş geçmişi', 'Driver history', 'Lenkzeiten'),
    LEGAL_REVIEW: tr('İzinler', 'Permits', 'Genehmigungen'),
    ROAD_UNAVAILABLE: tr('Yol verisi yok', 'No road data', 'Keine Straßendaten'),
    COST_UNKNOWN: tr('Maliyet eksik', 'Costs incomplete', 'Kosten unvollständig'),
    GEOMETRY: tr('Ölçüler', 'Dimensions', 'Maße'),
    SPECIAL_CARE: tr('Özel taşıma', 'Special care', 'Besondere Vorsicht'),
    ADR_SPECIALIST: tr('ADR kontrolü', 'ADR check', 'ADR-Prüfung'),
    ADR_UNKNOWN: tr('ADR belirsiz', 'Unknown ADR', 'ADR unklar'),
    APERTURE: tr('Kapı veya iç ölçü', 'Door or bay', 'Tür oder Laderaum'),
    EXCLUSIVE: tr('Özel kullanım', 'Exclusive use', 'Alleinnutzung'),
    FLOOR: tr('Taban alanı', 'Floor area', 'Bodenfläche'),
    LENGTH: tr('Yükleme metresi', 'Loading metres', 'Lademeter'),
    BODY: tr('Kasa uyuşmuyor', 'Wrong body', 'Falscher Aufbau'),
    HANDLING: tr('Ekipman', 'Equipment', 'Ausstattung'),
    SEGREGATION: tr('Yük ayrımı', 'Segregation', 'Trennung'),
    TEMPERATURE: tr('Sıcaklık', 'Temperature', 'Temperatur'),
    AXLES: tr('Dingil sınırı', 'Axle limit', 'Achslastgrenze'),
    GROSS: tr('Brüt sınır', 'Gross limit', 'Gesamtgewicht überschritten'),
    PAYLOAD_UNKNOWN: tr('Taşıma sınırı belirsiz', 'Unknown payload', 'Nutzlast unbekannt'),
    VOLUME_UNKNOWN: tr('Hacim belirsiz', 'Unknown volume', 'Volumen unbekannt'),
    PALLET_UNKNOWN: tr('Palet sayısı belirsiz', 'Unknown pallet count', 'Palettenzahl unklar'),
    PALLETS: tr('Palet sınırı', 'Pallet limit', 'Palettengrenze'),
    COOLING_UNKNOWN: tr('Soğutma belirsiz', 'Unknown cooling', 'Kühlung unklar'),
    SERVICE_UNKNOWN: tr('Hizmet süresi belirsiz', 'Unknown service time', 'Servicezeit unklar'),
    GROSS_UNKNOWN: tr('Brüt ağırlık', 'Gross mass', 'Gesamtgewicht'),
  };
  const explain = (code: string) =>
    labels[code] ?? tr('Ek kontrol gerekiyor', 'Further review required', 'Weitere Prüfung nötig');
  const route = plan?.stops ?? [];
  const routeChanged = plan?.reordered || Object.keys(plan?.redirects ?? {}).length > 0;
  const canReviewRoads = !plan?.interrupted || !!(current && plan.retryAt && plan.redirects?.[current.key]);
  const currency = plan?.currency ?? 'EUR';
  return (
    <section className="private-panel ml-panel" data-testid="manifest">
      <header>
        <h3>{tr('Çoklu yük planı', 'Multi-load planner', 'Sammelladung')}</h3>
        {context.demo && (
          <small>
            {tr(
              'Demo · Kurgusal rota ve maliyet',
              'Demo · Synthetic route and costs',
              'Demo · Fiktive Strecke und Kosten',
            )}
          </small>
        )}
        {!!plans.data?.length && (
          <select
            aria-label={tr('Plan', 'Plan', 'Plan')}
            value={plan?.id}
            onChange={(e) => {
              setSelected(e.target.value);
              setEvidence(undefined);
              setReview('');
            }}
          >
            {plans.data.map((p) => (
              <option value={p.id} key={p.id}>
                {states[p.state]} · {p.id.slice(0, 6)}
              </option>
            ))}
          </select>
        )}
      </header>
      <OperationResult
        pending={plans.isPending || fleet.isPending || drivers.isPending}
        error={plans.error ?? fleet.error ?? drivers.error}
        retry={() => void client.invalidateQueries({ queryKey: key })}
      />
      <div className="ml-layout">
        <form
          className="private-form"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const weights =
              f.get('objective') === 'WEIGHTED'
                ? objectiveWeights.safeParse(
                    Object.fromEntries(Object.keys(weightLabels).map((k) => [k, Number(f.get('w-' + k))])),
                  )
                : null;
            setWeightError(!!weights && !weights.success);
            if (weights && !weights.success) return;
            const rates = scenario
              ? sharedRates.safeParse({
                  currency: f.get('currency'),
                  taxBasis: f.get('taxBasis'),
                  unitPrice: f.get('unitPrice'),
                  priceUnit: f.get('priceUnit'),
                  efficiency: f.get('efficiency') ? Number(f.get('efficiency')) : undefined,
                  auxiliaryPer100Km: f.get('auxiliaryPer100Km'),
                  otherPerKm: f.get('otherPerKm'),
                  fixed: f.get('fixed'),
                  service: f.get('service'),
                  source: f.get('source'),
                })
              : null;
            const origin =
              f.get('startCity') || f.get('startAddress') || f.get('startCountry') || f.get('startTime')
                ? planOrigin.safeParse({
                    city: f.get('startCity'),
                    country: String(f.get('startCountry')).toUpperCase(),
                    addressLine: f.get('startAddress'),
                    departureAt: f.get('startTime') ? String(f.get('startTime')) + ':00.000Z' : undefined,
                  })
                : null;
            setRateError((!!rates && !rates.success) || (!!origin && !origin.success));
            if (origin && !origin.success) return;
            if (rates && !rates.success) return;
            submit.mutate({
              id: crypto.randomUUID(),
              vehicleId: vehicle,
              driverId: String(f.get('driver')),
              trailerId: String(f.get('trailer') ?? '') || null,
              bookingIds: ids,
              allocationBasis: context.demo
                ? undefined
                : f.get('allocationBasis') === 'PLANNED_TONNE_KM'
                  ? 'PLANNED_TONNE_KM'
                  : 'WEIGHT',
              origin: origin?.data,
              weights: weights?.data,
              objective: rates ? planObjective.parse(f.get('objective')) : undefined,
              rates: rates?.data,
            });
          }}
        >
          <FormField label={tr('Motorlu araç', 'Motor vehicle', 'Motorfahrzeug')}>
            <select required value={vehicle} onChange={(e) => setVehicle(e.target.value)}>
              <option value="">—</option>
              {fleet.data?.items
                .filter(
                  (v) =>
                    v.type !== 'TRAILER' && v.status === 'AVAILABLE' && (!context.demo || v.type !== 'TRACTOR'),
                )
                .map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.plate} · {term(v.type)} · {num(v.payloadKg)} kg
                  </option>
                ))}
            </select>
          </FormField>
          {motor && (
            <div>
              <VehicleMark type={motor.type} body={motor.registeredTechnical?.space?.body} />
              {term(motor.type)} · {num(motor.volumeM3)} m³
              <small>{motor.registeredTechnical?.space?.source}</small>
            </div>
          )}
          {(motor?.type === 'TRACTOR' || (!context.demo && motor?.registeredTechnical?.space?.maxTowKg)) && (
            <FormField label={tr('Dorse', 'Trailer', 'Auflieger')}>
              <select key={vehicle} name="trailer" required={motor?.type === 'TRACTOR'}>
                {motor?.type !== 'TRACTOR' && <option value="">—</option>}
                {fleet.data?.items
                  .filter((v) => v.type === 'TRAILER' && v.status === 'AVAILABLE')
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.plate}
                    </option>
                  ))}
              </select>
              {motor?.type !== 'TRACTOR' && (
                <small>
                  {tr(
                    'Bağlantıda yük yalnız römorka atanır. Rota ve maliyet desteklenmez.',
                    'If coupled, cargo uses the trailer only. Routing and costs unavailable.',
                    'Bei Kopplung nur Anhänger beladen. Route und Kosten nicht verfügbar.',
                  )}
                </small>
              )}
            </FormField>
          )}
          <FormField label={tr('Sürücü', 'Driver', 'Fahrer')}>
            <select name="driver" required>
              {drivers.data?.items
                .filter((d) => d.status === 'AVAILABLE')
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.firstName} {d.lastName}
                  </option>
                ))}
            </select>
          </FormField>
          <strong>{tr('Onaylı parsiyel yükler', 'Confirmed partial loads', 'Bestätigte Teilladungen')}</strong>
          {!jobs.length && <p>{tr('Uygun iş yok', 'No available jobs', 'Keine Aufträge verfügbar')}</p>}
          {jobs.map((j) => (
            <label className="ml-choice" key={j.id}>
              <input
                type="checkbox"
                checked={ids.includes(j.id)}
                onChange={(e) => setIds(e.target.checked ? [...ids, j.id] : ids.filter((x) => x !== j.id))}
              />
              <span>
                {j.listing.title}
                <small>
                  {j.listing.originCity} → {j.listing.destinationCity}
                </small>
              </span>
              <b>{num(j.listing.weightKg)} kg</b>
            </label>
          ))}
          {!context.demo && (
            <>
              <FormField label={tr('Ortak gider dağıtımı', 'Common cost allocation', 'Gemeinkostenverteilung')}>
                <select name="allocationBasis">
                  <option value="WEIGHT">{tr('Yük ağırlığı', 'Shipment weight', 'Sendungsgewicht')}</option>
                  <option value="PLANNED_TONNE_KM">
                    {tr(
                      'Planlanan ton-km • doğrulanmış yol gerekir',
                      'Planned tonne-km • verified route required',
                      'Geplante Tonnenkilometer • geprüfte Route erforderlich',
                    )}
                  </option>
                </select>
              </FormField>
              <details>
                <summary>{tr('Araç çıkış noktası', 'Vehicle departure', 'Fahrzeugstart')}</summary>
                <small>
                  {tr(
                    'İsteğe bağlı. Boş yaklaşımı zaman aralığına katmak için tüm alanları doldurun.',
                    'Optional. Complete all fields to reserve time for empty approach.',
                    'Optional. Für die Leeranfahrt alle Felder ausfüllen.',
                  )}
                </small>
                <FormField label={tr('Ülke kodu', 'Country code', 'Ländercode')}>
                  <input name="startCountry" maxLength={2} placeholder="TR" />
                </FormField>
                <FormField label={tr('Şehir', 'City', 'Stadt')}>
                  <input name="startCity" maxLength={120} />
                </FormField>
                <FormField label={tr('Çıkış adresi', 'Start address', 'Startadresse')}>
                  <input name="startAddress" maxLength={240} />
                </FormField>
                <FormField label={tr('Çıkış (UTC)', 'Departure (UTC)', 'Abfahrt (UTC)')}>
                  <input name="startTime" type="datetime-local" />
                </FormField>
              </details>
              <label className="ml-choice">
                <input type="checkbox" checked={scenario} onChange={(e) => setScenario(e.target.checked)} />
                {tr('CPIE · maliyet senaryosu', 'CPIE · cost scenario', 'CPIE · Kostenszenario')}
              </label>
              {scenario && (
                <>
                  <FormField label={tr('Karşılaştırma hedefi', 'Ranking objective', 'Vergleichsziel')}>
                    <select
                      name="objective"
                      onChange={(e) => {
                        setWeighted(e.target.value === 'WEIGHTED');
                        setWeightError(false);
                      }}
                      defaultValue={weighted ? 'WEIGHTED' : 'PROFIT'}
                    >
                      <option value="PROFIT">
                        {tr('En yüksek net kâr', 'Highest net profit', 'Höchster Nettogewinn')}
                      </option>
                      <option value="PROFIT_DAY">
                        {tr('Kâr / 24 saat', 'Profit / 24 h', 'Gewinn / 24 Std.')}
                      </option>
                      <option value="UTILISATION">
                        {tr('Ton-km kullanımı', 'Tonne-km utilisation', 'Tonnenkilometer-Auslastung')}
                      </option>
                      <option value="EMPTY_KM">
                        {tr('En az boş km', 'Least empty km', 'Wenigste Leerkilometer')}
                      </option>
                      <option value="DISTANCE">
                        {tr('En kısa mesafe', 'Shortest distance', 'Kürzeste Strecke')}
                      </option>
                      <option value="WEIGHTED">{weightedLabel}</option>
                    </select>
                  </FormField>
                  {weighted && (
                    <fieldset className="ml-weights">
                      <legend>{weightedLabel}</legend>
                      <small>
                        {tr(
                          'En az iki hedefe 1–100 arası ağırlık verin. 0 hedefi dışlar. Puanlar bu listedeki uygun planlara göredir.',
                          'Weight at least two goals from 1–100. Zero excludes a goal. Scores are relative to eligible plans here.',
                          'Mindestens zwei Ziele mit 1–100 gewichten. Null schließt ein Ziel aus. Punkte gelten für vergleichbare Pläne dieser Liste.',
                        )}
                      </small>
                      {Object.entries(weightLabels).map(([k, label]) => (
                        <FormField key={k} label={label}>
                          <input
                            name={'w-' + k}
                            type="number"
                            min={0}
                            max={100}
                            required
                            defaultValue={k === 'profit' ? 60 : k === 'emptyKm' ? 40 : 0}
                          />
                        </FormField>
                      ))}
                      {weightError && (
                        <p role="alert">
                          {tr(
                            'En az iki pozitif ağırlık gerekli.',
                            'Use two or more positive weights.',
                            'Mindestens zwei positive Gewichte erforderlich.',
                          )}
                        </p>
                      )}
                    </fieldset>
                  )}
                  <RateInputs />
                </>
              )}
            </>
          )}
          {rateError && (
            <p role="alert">
              {tr(
                'Çıkış ve fiyat alanlarını kontrol edin.',
                'Check departure and prices.',
                'Abfahrt und Preise prüfen.',
              )}
            </p>
          )}
          <Button type="submit" disabled={!ids.length || ids.length > 5 || busy}>
            {tr('Planı hesapla', 'Calculate plan', 'Plan berechnen')}
          </Button>
        </form>
        <div className="ml-route" aria-live="polite">
          {!plan ? (
            <p>
              {tr(
                'En fazla beş iş seçin. Hesaplama araç ayırmaz.',
                'Select up to five jobs. Calculation does not reserve capacity.',
                'Bis zu fünf Aufträge wählen. Berechnen reserviert keinen Platz.',
              )}
            </p>
          ) : (
            <>
              <header>
                <strong>
                  {states[plan.state]} · {plan.checked} {tr('sıra', 'orders checked', 'Reihenfolgen')}
                </strong>
                {plan.partial && <span>{tr('Kısmi arama', 'Partial search', 'Teilsuche')}</span>}
                {plan.expires && <small>{formatOperationTime(plan.expires, locale, timeZone)}</small>}
              </header>
              {!context.demo && (
                <small>
                  {tr('Ortak gider dağıtımı', 'Common cost allocation', 'Gemeinkostenverteilung')} ·{' '}
                  {plan.allocationBasis === 'PLANNED_TONNE_KM'
                    ? tr('Planlanan ton-km', 'Planned tonne-km', 'Geplante Tonnenkilometer')
                    : 'kg'}
                </small>
              )}
              {!!plan.rejected.length && (
                <p role="alert" className="ml-risk">
                  {plan.rejected.map((x) => explain(x)).join(' · ')}
                </p>
              )}
              {!context.demo && plan.state === 'DRAFT' && plan.stops.length > 0 && plan.jobs.length < 5 && (
                <div>
                  <Button className="secondary" disabled={busy} onClick={() => scan.mutate(plan)}>
                    {tr('Ek yük ara', 'Find additional freight', 'Beiladung suchen')}
                  </Button>
                  <OperationResult pending={scan.isPending} error={scan.error} retry={() => scan.mutate(plan)} />
                  {!scanned && plan.lastScan && (
                    <small>
                      {tr('Son tarama', 'Last scan', 'Letzte Suche')} ·{' '}
                      {formatOperationTime(plan.lastScan.checkedAt, locale, timeZone)} · {plan.lastScan.checked}{' '}
                      {tr('ilan', 'listings', 'Inserate')} · {plan.lastScan.orders}{' '}
                      {tr('sıra', 'orders', 'Reihenfolgen')}{' '}
                      {plan.lastScan.partial && tr('· Kısmi', '· Partial', '· Teilweise')}
                    </small>
                  )}
                  {scanned && (
                    <div aria-live="polite">
                      <p>
                        {scanned.checked} {tr('ilan', 'listings', 'Inserate')} · {scanned.orders}{' '}
                        {tr('sıra', 'orders', 'Reihenfolgen')}{' '}
                        {scanned.partial && tr('· Kısmi tarama', '· Partial scan', '· Teilsuche')}
                      </p>
                      <small>
                        {tr(
                          'Ön kontrol. Yol ve maliyet doğrulanmadı. İlanlar gelir veya rezervasyona dahil değildir.',
                          'Preliminary check. Road and cost are unverified. Listings are excluded from revenue and reservations.',
                          'Vorprüfung. Strecke und Kosten ungeprüft. Keine Erlöse oder Reservierungen aus Inseraten.',
                        )}
                      </small>
                      {scanned.groups.length > 0 && (
                        <section className="ml-combos">
                          <strong>
                            {tr(
                              'Birlikte alınabilecek yükler',
                              'Combined pickup options',
                              'Kombinierbare Ladungen',
                            )}
                          </strong>
                          <small>
                            {tr(
                              'Önce en çok ek iş, sonra erken bitiş ve düşük tepe yükü. Her ilan için ayrı anlaşma gerekir.',
                              'More jobs first, then earlier finish and lower peak load. Each listing requires a separate agreement.',
                              'Mehr Aufträge zuerst, dann früheres Ende und geringere Spitzenlast. Jeder Auftrag ist separat zu vereinbaren.',
                            )}
                          </small>
                          {scanned.groups.map((group, i) => (
                            <details key={group.ids.join()} open={i === 0}>
                              <summary>
                                +{group.ids.length} {tr('yük', 'loads', 'Ladungen')} ·{' '}
                                {tr('En yüksek yük', 'Peak load', 'Spitzenlast')} {num(group.peakKg)} kg ·{' '}
                                {formatOperationTime(new Date(group.end).toISOString(), locale, timeZone)}
                              </summary>
                              {group.order.map((stop, index) => {
                                const id = stop.slice(1),
                                  extra = scanned.items.find((item) => item.id === id);
                                const site = extra
                                  ? stop[0] === 'P'
                                    ? extra.from
                                    : extra.to
                                  : route.find((x) => x.key === stop)?.site;
                                return (
                                  <div key={stop}>
                                    {index + 1}.{' '}
                                    {stop[0] === 'P'
                                      ? tr('Alım', 'Pickup', 'Abholung')
                                      : tr('Teslim', 'Delivery', 'Zustellung')}{' '}
                                    · {site} ·{' '}
                                    {extra ? (
                                      <a
                                        href={
                                          '/private-workspace?organization=' +
                                          organizationId +
                                          '&view=market&noticeRef=' +
                                          id
                                        }
                                      >
                                        {extra.title}
                                      </a>
                                    ) : (
                                      title(id)
                                    )}
                                  </div>
                                );
                              })}
                              <small>{group.review.map(explain).join(' · ')}</small>
                            </details>
                          ))}
                        </section>
                      )}
                      {scanned.items.map((r) => (
                        <div key={r.id}>
                          <a
                            href={
                              '/private-workspace?organization=' +
                              organizationId +
                              '&view=market&noticeRef=' +
                              r.id
                            }
                          >
                            {r.title} · {r.from} → {r.to}
                          </a>
                          <small>
                            {r.pickupPosition
                              ? tr(
                                  'Olası alım ve teslim',
                                  'Possible pickup and delivery',
                                  'Mögliche Abholung und Zustellung',
                                ) +
                                ' #' +
                                r.pickupPosition +
                                ' → #' +
                                r.deliveryPosition +
                                ' · ' +
                                num(r.peakKg) +
                                ' kg'
                              : tr(
                                  'Uygun sıra bulunamadı',
                                  'No feasible order found',
                                  'Keine passende Reihenfolge',
                                )}{' '}
                            · {r.reasons.map((code) => explain(code)).join(' · ')}
                          </small>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {plan.state === 'DRAFT' && !!plan.comparisons?.length && (
                <details>
                  <summary>
                    {tr('İlk iş ile karşılaştır', 'Compare with first job', 'Mit erstem Auftrag vergleichen')}
                  </summary>
                  <small>
                    {tr(
                      'Seçim yeni taslak açar. Diğer işler iptal edilmez.',
                      'Selection creates a draft. Other jobs remain booked.',
                      'Auswahl erzeugt Entwurf. Andere Buchungen bleiben bestehen.',
                    )}
                  </small>
                  <small>
                    {tr(
                      'Yalnız karşılaştırılabilir yol ve maliyet kayıtları sıralanır',
                      'Only comparable road and cost records are ranked',
                      'Nur vergleichbare Strecken und Kosten werden gewertet',
                    )}{' '}
                    ·{' '}
                    {plan.weights
                      ? weightedLabel +
                        ' · ' +
                        Object.entries(weightLabels)
                          .filter(([k]) => plan.weights![k as keyof typeof weightLabels] > 0)
                          .map(([k, label]) => label + ' ' + plan.weights![k as keyof typeof weightLabels])
                          .join(' / ')
                      : plan.objective === 'PROFIT_DAY'
                        ? tr('Kâr / 24 saat', 'Profit / 24 h', 'Gewinn / 24 Std.')
                        : plan.objective === 'UTILISATION'
                          ? tr('Ton-km kullanımı', 'Tonne-km utilisation', 'Tonnenkilometer-Auslastung')
                          : plan.objective === 'EMPTY_KM'
                            ? tr('Boş km', 'Empty km', 'Leerkilometer')
                            : plan.objective === 'DISTANCE'
                              ? tr('Mesafe', 'Distance', 'Strecke')
                              : tr('Kâr', 'Profit', 'Gewinn')}
                  </small>
                  {plan.comparisons.map((r) => (
                    <div key={r.ids.join()} className="ml-actions">
                      <Button
                        className="secondary"
                        disabled={busy || !r.order.length || !r.currency}
                        onClick={() =>
                          submit.mutate({
                            id: crypto.randomUUID(),
                            vehicleId: plan.vehicleId,
                            driverId: plan.driverId,
                            trailerId: plan.trailerId,
                            bookingIds: r.ids,
                            origin: plan.origin,
                            rates: plan.rates,
                            objective: plan.objective,
                            weights: plan.weights,
                            allocationBasis: plan.allocationBasis,
                            order: r.order,
                          })
                        }
                      >
                        {r.ids.map(title).join(' + ')}
                      </Button>
                      <small>
                        {r.rejected.length ? (
                          r.rejected.map((x) => explain(x)).join(' · ')
                        ) : (
                          <>
                            {r.differentEnd && (
                              <span>
                                {tr(
                                  'Son teslimat farklı, sıralama dışı',
                                  'Different final delivery, unranked',
                                  'Abweichende letzte Lieferung, ohne Rang',
                                )}{' '}
                                ·{' '}
                              </span>
                            )}
                            {plan.objective === 'PROFIT_DAY' && (
                              <span>{money(r.profitPerDay ?? null, r.currency ?? currency)} / 24 h · </span>
                            )}
                            {plan.objective === 'UTILISATION' && <span>{r.utilisation ?? '—'} % · </span>}
                            {r.score != null && <strong>{num(r.score)} / 100 · </strong>}
                            {r.rank && (
                              <b>
                                #{r.rank} · {num(r.distance ?? null)} km · {tr('Boş', 'Empty', 'Leer')}{' '}
                                {num(r.emptyKm ?? null)} km ·{' '}
                              </b>
                            )}
                            {num(r.peakKg)} kg · {tr('Kâr', 'Profit', 'Gewinn')}{' '}
                            {money(r.profit, r.currency ?? currency)} · Δ {money(r.delta, r.currency ?? currency)}
                          </>
                        )}
                        {r.partial && tr(' · Kısmi', ' · Partial', ' · Teilweise')}
                      </small>
                    </div>
                  ))}
                </details>
              )}
              {!!route.length && (
                <>
                  <div className="ml-totals">
                    {[
                      tr('Gelir', 'Revenue', 'Erlös'),
                      tr('Gider', 'Costs', 'Kosten'),
                      tr('Kâr', 'Profit', 'Gewinn'),
                    ].map((l, i) => (
                      <span key={l}>
                        {l}
                        <b>{money([plan.revenue, plan.cost, plan.profit][i], currency)}</b>
                      </span>
                    ))}
                  </div>
                  {plan.rates && (
                    <details>
                      <summary>
                        {tr('Senaryo', 'Scenario', 'Szenario')} · {plan.rates.source} ·{' '}
                        {plan.rates.taxBasis === 'NET' ? tr('Net', 'Net', 'Netto') : tr('Brüt', 'Gross', 'Brutto')}
                      </summary>
                      <p>
                        {money(plan.rates.unitPrice, currency)}/{plan.rates.priceUnit} ·{' '}
                        {money(plan.rates.otherPerKm, currency)}/km
                      </p>
                      {plan.estimate ? (
                        <>
                          <p>
                            {plan.estimate.curve} ({plan.estimate.evidence}) · {num(plan.estimate.km)} km ·{' '}
                            {tr('Boş', 'Empty', 'Leer')} {num(plan.estimate.emptyKm)} km
                          </p>
                          <dl className="finance-compact">
                            <div>
                              <dt>{tr('Sabit gider', 'Fixed cost', 'Fixkosten')}</dt>
                              <dd>{money(plan.rates.fixed, currency)}</dd>
                            </div>
                            <div>
                              <dt>{tr('Değişken gider', 'Variable cost', 'Variable Kosten')}</dt>
                              <dd>
                                {money(
                                  amountText(
                                    decimal(plan.estimate.fuel).add(plan.estimate.toll).add(plan.estimate.other),
                                  ),
                                  currency,
                                )}
                              </dd>
                            </div>
                            <div>
                              <dt>
                                {tr(
                                  'Enerji / Geçiş / Diğer',
                                  'Energy / Tolls / Other',
                                  'Energie / Maut / Sonstige',
                                )}
                              </dt>
                              <dd>
                                {[plan.estimate.fuel, plan.estimate.toll, plan.estimate.other]
                                  .map((v) => money(v, currency))
                                  .join(' / ')}
                              </dd>
                            </div>
                            <div>
                              <dt>{tr('Sürücü ve hizmet', 'Driver and service', 'Fahrer und Dienst')}</dt>
                              <dd>{money(plan.rates.service, currency)}</dd>
                            </div>
                          </dl>
                          <p>
                            {tr('Kâr', 'Profit', 'Gewinn')} {money(plan.estimate.perKm, currency)}/km ·{' '}
                            {plan.estimate.margin ?? '—'}%
                          </p>
                          <p>
                            {tr('Başabaş geliri', 'Break-even revenue', 'Kostendeckender Erlös')}{' '}
                            {money(plan.estimate.breakEven ?? null, currency)} · {tr('Maliyet', 'Cost', 'Kosten')}{' '}
                            {money(plan.estimate.costPerTonne ?? null, currency)}/t
                          </p>
                          <p>
                            {tr('Kâr / 24 saat', 'Profit / 24 h', 'Gewinn / 24 Std.')}{' '}
                            {money(plan.estimate.profitPerDay ?? null, currency)} ·{' '}
                            {tr('Ton-km kullanımı', 'Tonne-km utilisation', 'Tonnenkilometer-Auslastung')}{' '}
                            {plan.estimate.utilisation ?? '—'}%
                          </p>
                          {plan.estimate.unallocated && plan.estimate.unallocated !== '0.00' && (
                            <p>
                              {tr('Dağıtılmamış', 'Unallocated', 'Nicht verteilt')} ·{' '}
                              {money(plan.estimate.unallocated, currency)}
                            </p>
                          )}
                          {Object.entries(plan.estimate.shares).map(([id, v]) => (
                            <p key={id}>
                              {title(id)} · {money(v, currency)}
                            </p>
                          ))}
                        </>
                      ) : (
                        <p>
                          {tr(
                            'Araç eğrisi, birimler, geçişler veya yol bilgisi eksik.',
                            'Check vehicle curve, units, tolls and road coverage.',
                            'Fahrzeugkurve, Einheiten, Maut und Strecke prüfen.',
                          )}
                        </p>
                      )}
                    </details>
                  )}
                  <p className="ml-risk">
                    {tr('Kontrol gerekli', 'Review required', 'Prüfung erforderlich')} ·{' '}
                    {plan.review.map((x) => explain(x)).join(' · ')}
                  </p>
                  <small>
                    {tr(
                      'Planlanan duraklar · kalan kapasite',
                      'Planned stops · remaining capacity',
                      'Geplante Stopps · Restkapazität',
                    )}{' '}
                    · {timeZone}
                  </small>
                  {!context.demo && ['DRAFT', 'CONFIRMED'].includes(plan.state) && (
                    <Button disabled={busy} className="secondary" onClick={() => submit.mutate('roads')}>
                      {tr(
                        'Karayolu ve geçişleri kontrol et',
                        'Check road legs and tolls',
                        'Strecken und Maut prüfen',
                      )}
                    </Button>
                  )}
                  {plan.nextTrip && (
                    <div>
                      <strong>
                        {tr('Sonraki sefer', 'Next trip', 'Nächste Fahrt')} · {plan.nextTrip.city},{' '}
                        {plan.nextTrip.country}
                      </strong>
                      <div>
                        {formatOperationTime(plan.nextTrip.dueAt, locale, timeZone)} ·{' '}
                        {num(plan.nextTrip.gapMinutes)} {tr('dk aralık', 'min gap', 'Min. Zeitfenster')}
                      </div>
                      <small>
                        {tr(
                          'Boş yaklaşım (bu seferin gideri dışında)',
                          'Repositioning (excluded from this trip cost)',
                          'Leerfahrt (separat von diesen Fahrtkosten)',
                        )}{' '}
                        · {num(plan.roads?.positioning?.km ?? null)} km ·{' '}
                        {num(plan.roads?.positioning?.minutes ?? null)} min
                      </small>
                      {plan.roads?.positioning?.status !== 'VERIFIED_TRUCK_ROUTE' && (
                        <strong>
                          {plan.roads?.blocked
                            ? tr('Rota veya süre engeli', 'Road or timing conflict', 'Strecken- oder Zeitkonflikt')
                            : tr('Yetişme doğrulanmadı', 'Arrival not verified', 'Ankunft ungeprüft')}
                        </strong>
                      )}
                    </div>
                  )}
                  {!!plan.regimes?.length && (
                    <details>
                      <summary>
                        {tr(
                          'Ülke kontrolleri · doğrulanmadı',
                          'Country checks · unverified',
                          'Länderprüfung · ungeprüft',
                        )}
                      </summary>
                      <small>
                        {tr(
                          'Yalnız çıkış ve varış ülkeleri. Transit, muafiyet ve sürücü geçmişini ayrıca inceleyin.',
                          'Endpoint countries only. Check transit, exemptions and driver history separately.',
                          'Nur Start- und Zielländer. Transit, Ausnahmen und Lenkzeiten separat prüfen.',
                        )}
                      </small>
                      {plan.regimes.map((r) => (
                        <p key={r.country}>
                          {r.country} · {explain(r.toll)} · {explain(r.hours)}
                        </p>
                      ))}
                    </details>
                  )}
                  {routeChanged && (
                    <p className="ml-risk">
                      {tr(
                        'Durak sırası değişti. İlk planın maliyeti ve yol verileri korunuyor. Güncel yol için kalan kesimi denetleyin.',
                        'Stops changed. Original costs and road data are retained. Review the remaining route for current figures.',
                        'Stopps geändert. Ursprüngliche Kosten und Strecke bleiben erhalten. Reststrecke erneut prüfen.',
                      )}
                    </p>
                  )}
                  {plan.roads && !routeChanged && <RoadEvidence plan={plan} />}
                  <ol>
                    {route.map((s, i) => (
                      <li
                        key={s.key}
                        aria-current={plan.state === 'RUNNING' && i === plan.next ? 'step' : undefined}
                      >
                        <b>{i + 1}</b>
                        <span>
                          <strong>
                            {s.key.startsWith('P')
                              ? tr('Al', 'Pickup', 'Abholung')
                              : tr('Teslim', 'Delivery', 'Zustellung')}{' '}
                            · {s.site}
                            {plan.redirects?.[s.key] && (
                              <small>
                                {tr('Yeni adres', 'New address', 'Neue Adresse')} ·{' '}
                                {plan.redirects[s.key].addressLine}, {plan.redirects[s.key].country}
                              </small>
                            )}
                          </strong>
                          <small>
                            {title(s.key.slice(1))} ·{' '}
                            {formatOperationTime(new Date(s.arrival).toISOString(), locale, timeZone)}
                          </small>
                        </span>
                        <span>
                          {num(s.after.remainingKg)} kg · {num(s.after.remainingM3)} m³
                          {s.after.remainingPallets !== null && (
                            <small>
                              {num(s.after.remainingPallets)} {tr('palet', 'pallets', 'Paletten')}
                            </small>
                          )}
                          {s.after.remainingMetres != null && <small>{num(s.after.remainingMetres)} LDM</small>}
                          {s.after.gross != null && (
                            <small>
                              {tr('Brüt', 'Gross', 'Brutto')} {num(s.after.gross)} kg
                            </small>
                          )}
                          {s.after.layout?.rows != null && (
                            <small>
                              {tr('İstifsiz örnek', 'Unstacked example', 'Beispiel ohne Stapeln')} ·{' '}
                              {s.after.layout.rows} {tr('sıra', 'rows', 'Reihen')} ·{' '}
                              {num(s.after.layout.freeLengthMm)} mm{' '}
                              {tr('boş uzunluk', 'free length', 'freie Länge')}
                            </small>
                          )}
                          {s.after.remainingKg !== null && (
                            <progress
                              aria-label={s.site + ' kg'}
                              value={s.after.kg}
                              max={s.after.kg + s.after.remainingKg}
                            />
                          )}
                        </span>
                      </li>
                    ))}
                  </ol>
                  {plan.state === 'DRAFT' && (
                    <div className="ml-actions">
                      <Button disabled={busy || plan.roads?.blocked} onClick={() => act('RESERVE')}>
                        {tr('Kapasite ayır', 'Reserve capacity', 'Kapazität reservieren')}
                      </Button>
                      {route.map(
                        (s, i) =>
                          i > 0 && (
                            <Button
                              key={s.key}
                              disabled={busy}
                              className="secondary"
                              onClick={() => {
                                const order = route.map((x) => x.key);
                                [order[i - 1], order[i]] = [order[i], order[i - 1]];
                                submit.mutate({
                                  id: crypto.randomUUID(),
                                  vehicleId: plan.vehicleId,
                                  driverId: plan.driverId,
                                  trailerId: plan.trailerId,
                                  bookingIds: plan.jobs.map((j) => j.id),
                                  origin: plan.origin,
                                  rates: plan.rates,
                                  objective: plan.objective,
                                  weights: plan.weights,
                                  allocationBasis: plan.allocationBasis,
                                  order,
                                });
                              }}
                            >
                              ↑ {i + 1}
                            </Button>
                          ),
                      )}
                    </div>
                  )}
                  {plan.state === 'RESERVED' && (
                    <>
                      <FormField
                        label={tr(
                          'Rota, süre ve yükleme kontrol notu',
                          'Route, duty and loading review',
                          'Prüfung von Route, Zeit und Beladung',
                        )}
                      >
                        <input value={review} maxLength={500} onChange={(e) => setReview(e.target.value)} />
                      </FormField>
                      <div className="ml-actions">
                        <Button disabled={busy || review.trim().length < 8} onClick={() => act('CONFIRM')}>
                          {tr('Planı onayla', 'Confirm plan', 'Plan bestätigen')}
                        </Button>
                        <Button className="secondary" disabled={busy} onClick={() => act('RELEASE')}>
                          {tr('Serbest bırak', 'Release', 'Freigeben')}
                        </Button>
                      </div>
                    </>
                  )}
                  {plan.state === 'CONFIRMED' && (
                    <Button disabled={busy || plan.roads?.blocked} onClick={() => act('DISPATCH')}>
                      {tr('Sefere çıkar', 'Dispatch', 'Disponieren')}
                    </Button>
                  )}
                  {!context.demo && plan.state === 'CONFIRMED' && (
                    <details>
                      <summary>{tr('Atamayı değiştir', 'Reassign trip', 'Fahrt neu zuweisen')}</summary>
                      <p>
                        {tr(
                          'İşler korunur. Sefer iptal edilir, takip bağlantıları kapanır.',
                          'Bookings stay confirmed. The trip is cancelled and links revoked.',
                          'Buchungen bleiben bestehen. Fahrt und Links werden aufgehoben.',
                        )}
                      </p>
                      <FormField label={tr('Gerekçe', 'Reason', 'Grund')}>
                        <input value={review} maxLength={500} onChange={(e) => setReview(e.target.value)} />
                      </FormField>
                      <Button
                        className="secondary"
                        disabled={busy || review.trim().length < 8}
                        onClick={() => act('UNASSIGN')}
                      >
                        {tr(
                          'Araç ve sürücü atamasını kaldır',
                          'Unassign vehicle and driver',
                          'Fahrzeug und Fahrer lösen',
                        )}
                      </Button>
                    </details>
                  )}
                  {!context.demo && plan.state === 'RUNNING' && canReviewRoads && (
                    <>
                      {!plan.interrupted && route.length - plan.next >= 2 && (
                        <ReorderStops
                          key={plan.id + plan.version}
                          plan={plan}
                          organizationId={organizationId}
                          timeZone={timeZone}
                          busy={busy}
                          applied={async (updated) => {
                            setEvidence(undefined);
                            client.setQueryData<ManifestView[]>(key, (old) =>
                              old?.map((p) => (p.id === updated.id ? updated : p)),
                            );
                            await client.invalidateQueries({
                              queryKey: operationKey(context.userId, organizationId),
                            });
                          }}
                        />
                      )}
                      <details className="ml-recheck">
                        <summary>
                          {tr('Kalan yolu denetle', 'Review remaining route', 'Reststrecke prüfen')}
                        </summary>
                        <small>
                          {tr(
                            'Güncel çıkış noktasını girin. İlk plan ve durak sırası korunur. GPS kullanılmaz.',
                            'Enter the current departure point. The original plan and stop order are preserved. No GPS.',
                            'Aktuellen Startpunkt eingeben. Plan und Reihenfolge bleiben unverändert. Kein GPS.',
                          )}
                        </small>
                        <form
                          className="private-form"
                          onSubmit={(e) => {
                            e.preventDefault();
                            const fields = new FormData(e.currentTarget);
                            const origin = planOrigin.safeParse({
                              country: String(fields.get('country')).toUpperCase(),
                              city: fields.get('city'),
                              addressLine: fields.get('address'),
                              departureAt: new Date(String(fields.get('departure')) + 'Z').toISOString(),
                            });
                            if (origin.success) submit.mutate({ version: plan.version, origin: origin.data });
                          }}
                        >
                          <FormField label={tr('Ülke kodu', 'Country code', 'Ländercode')}>
                            <input name="country" pattern="[a-zA-Z]{2}" required maxLength={2} />
                          </FormField>
                          <FormField label={tr('Şehir', 'City', 'Stadt')}>
                            <input name="city" required pattern=".*[^ ].*" maxLength={120} />
                          </FormField>
                          <FormField label={tr('Güncel adres', 'Current address', 'Aktuelle Adresse')}>
                            <input name="address" required pattern=".*[^ ].*" maxLength={240} />
                          </FormField>
                          <FormField label={tr('Çıkış (UTC)', 'Departure (UTC)', 'Abfahrt (UTC)')}>
                            <input name="departure" required type="datetime-local" />
                          </FormField>
                          <Button type="submit" disabled={busy}>
                            {tr('Yolu yeniden hesapla', 'Recalculate route', 'Route neu berechnen')}
                          </Button>
                        </form>
                        {plan.activeReview && (
                          <>
                            <strong>
                              {plan.activeReview.origin.city} ·{' '}
                              {formatOperationTime(plan.activeReview.origin.departureAt, locale, timeZone)}
                            </strong>
                            <small>
                              {tr('Denetim', 'Reviewed', 'Geprüft')} ·{' '}
                              {formatOperationTime(plan.activeReview.roads.checkedAt, locale, timeZone)}
                            </small>
                            {plan.activeReview.expired && (
                              <p className="ml-risk">
                                {tr('Denetim süresi doldu', 'Review expired', 'Prüfung abgelaufen')}
                              </p>
                            )}
                            {plan.activeReview.roads.blocked && (
                              <p className="ml-risk">
                                {tr(
                                  'Rota veya süre uyuşmazlığı',
                                  'Route or timing conflict',
                                  'Strecken- oder Zeitkonflikt',
                                )}
                              </p>
                            )}
                            <RoadEvidence plan={plan} active />
                          </>
                        )}
                      </details>
                    </>
                  )}
                  {plan.scheduleChanged && !plan.activeReview && (
                    <p className="ml-risk">
                      {tr(
                        'Süre değişti. Yol ve maliyet ilk plana aittir. Sürüş ve beklemeyi tekrar kontrol edin.',
                        'Schedule changed. Road and cost figures refer to the original plan. Review driving and waiting time.',
                        'Termin geändert. Strecke und Kosten gelten für den Ursprungsplan. Fahr- und Wartezeit erneut prüfen.',
                      )}
                    </p>
                  )}
                  {plan.inventory && ['RUNNING', 'DELIVERED', 'COMPLETED'].includes(plan.state) && (
                    <details open={plan.state === 'RUNNING'}>
                      <summary>
                        {tr('Gönderi miktarları', 'Consignment quantities', 'Sendungsmengen')} ·{' '}
                        {tr('Kalan taşıma kapasitesi', 'Available payload', 'Freie Nutzlast')}{' '}
                        {num(plan.availableKg ?? null)} kg
                      </summary>
                      {!context.demo && plan.state === 'RUNNING' && (
                        <p>
                          {plan.activeReview
                            ? tr(
                                'Güncel çıkıştan kalan yol',
                                'Route from updated departure',
                                'Strecke ab neuem Startpunkt',
                              )
                            : tr(
                                'Son tamamlanan duraktan kalan plan',
                                'Plan remaining from last completed stop',
                                'Restplan ab letztem erledigten Stopp',
                              )}{' '}
                          · {num(plan.remainingScenario?.km ?? null)} km ·{' '}
                          {num(plan.remainingScenario?.minutes ?? null)} min
                          <small>
                            {tr(
                              'Yalnız enerji, geçiş ve km gideri. Canlı konum değildir.',
                              'Energy, tolls and distance costs only. No live position.',
                              'Nur Energie, Maut und Streckenkosten. Keine Live-Position.',
                            )}{' '}
                            {money(plan.remainingScenario?.variable ?? null, currency)}
                          </small>
                        </p>
                      )}
                      {plan.inventory.map((j) => (
                        <div key={j.id}>
                          <strong>{title(j.id)}</strong>
                          {j.lines.map((line, i) => (
                            <div key={i}>
                              #{i + 1} · {tr('Beklenen', 'Expected', 'Erwartet')} {line.expected} ·{' '}
                              {tr('Yüklendi', 'Loaded', 'Geladen')} {line.loaded} ·{' '}
                              {tr('Teslim', 'Delivered', 'Zugestellt')} {line.delivered} ·{' '}
                              {tr('Araçta', 'On board', 'An Bord')} {line.onboard} ({num(line.onboard * line.kg)}{' '}
                              kg)
                              {(line.pickupDamage !== 0 || line.deliveryDamage !== 0) && (
                                <small>
                                  {tr(
                                    'Hasar (alım / teslim)',
                                    'Damage (pickup / delivery)',
                                    'Schaden (Abholung / Zustellung)',
                                  )}{' '}
                                  {num(line.pickupDamage)} / {num(line.deliveryDamage)}
                                </small>
                              )}
                            </div>
                          ))}
                        </div>
                      ))}
                    </details>
                  )}
                  {!!plan.attempts?.length && (
                    <details>
                      <summary>
                        {tr('Durak işlem geçmişi', 'Stop history', 'Stoppverlauf')} · {plan.attempts.length}
                      </summary>
                      {plan.attempts.map((a, index) => (
                        <div key={index}>
                          <strong>
                            #{index + 1} · {title(a.stop.slice(1))} ·{' '}
                            {a.stop.startsWith('P')
                              ? tr('Alım', 'Pickup', 'Abholung')
                              : tr('Teslim', 'Delivery', 'Zustellung')}{' '}
                            · {labels[a.outcome]}
                          </strong>
                          <small>
                            {a.source === 'DEMO'
                              ? 'Demo'
                              : tr('Manuel kayıt', 'Manual entry', 'Manueller Eintrag')}{' '}
                            {a.recordedAt && formatOperationTime(a.recordedAt, locale, timeZone)}{' '}
                            {a.proof && ' · ePOD'}
                          </small>
                          {a.lines.map((l, i) => (
                            <small key={i}>
                              #{i + 1} ·{' '}
                              {tr('İşlenen / beklenen', 'Processed / expected', 'Bearbeitet / erwartet')}{' '}
                              {l.processed}/{l.expected} · {tr('Kalan', 'Remaining', 'Offen')} {l.remaining}
                              {l.damaged !== 0 && (
                                <>
                                  {' '}
                                  · {labels.DAMAGED} {num(l.damaged)}
                                </>
                              )}
                              {l.missing > 0 && (
                                <>
                                  {' '}
                                  · {labels.MISSING} {l.missing}
                                </>
                              )}
                            </small>
                          ))}
                          {a.note && <small>{a.note}</small>}
                        </div>
                      ))}
                    </details>
                  )}
                  {plan.state === 'RUNNING' && current && (
                    <div key={plan.id + plan.version} className="ml-event">
                      <strong>
                        {current.site} · {title(current.key.slice(1))} · {num(plan.actualKg)} kg{' '}
                        {tr('araçta', 'on board', 'an Bord')}
                      </strong>
                      {!context.demo && plan.interrupted && (
                        <details>
                          <summary>
                            {refused
                              ? tr(
                                  'Yeniden planla veya başka adrese yönlendir',
                                  'Reschedule or redirect',
                                  'Neu planen oder umleiten',
                                )
                              : tr(
                                  'Aynı durakta yeniden planla',
                                  'Reschedule at this stop',
                                  'Am selben Stopp neu planen',
                                )}{' '}
                            {plan.retryAt && formatOperationTime(plan.retryAt, locale, timeZone)}
                          </summary>
                          <form
                            className="private-form"
                            onSubmit={(e) => {
                              e.preventDefault();
                              const data = new FormData(e.currentTarget);
                              submit.mutate({
                                action: 'RESCHEDULE',
                                ...(redirecting
                                  ? {
                                      redirect: {
                                        country: String(data.get('country')).trim().toUpperCase(),
                                        city: String(data.get('city')),
                                        addressLine: String(data.get('addressLine')),
                                        authorized: true as const,
                                      },
                                    }
                                  : {}),
                                version: plan.version,
                                retryAt: new Date(String(data.get('retry')) + 'Z').toISOString(),
                                review: String(data.get('reason')),
                              });
                            }}
                          >
                            {refused && (
                              <label>
                                <input
                                  type="checkbox"
                                  checked={!!redirecting}
                                  onChange={(e) => setRedirectStop(e.target.checked ? plan.id + plan.version : '')}
                                />
                                {tr('Başka adrese yönlendir', 'Redirect delivery', 'Lieferung umleiten')}
                              </label>
                            )}
                            {redirecting && (
                              <>
                                <FormField label={tr('Ülke kodu', 'Country code', 'Ländercode')}>
                                  <input
                                    name="country"
                                    required
                                    pattern="[a-zA-Z]{2}"
                                    placeholder="TR"
                                    maxLength={2}
                                  />
                                </FormField>
                                <FormField label={tr('Şehir', 'City', 'Stadt')}>
                                  <input name="city" required maxLength={120} />
                                </FormField>
                                <FormField
                                  label={tr('Yeni teslimat adresi', 'New delivery address', 'Neue Lieferadresse')}
                                >
                                  <input name="addressLine" required maxLength={240} />
                                </FormField>
                                <p>
                                  {tr(
                                    'Eski takip bağlantıları iptal edilir. CMR otomatik değişmez. Yeni güzergâhı kontrol edin.',
                                    'Old tracking links will expire. The CMR stays unchanged. Check the new route.',
                                    'Bisherige Trackinglinks verfallen. Der CMR bleibt unverändert. Neue Route prüfen.',
                                  )}
                                </p>
                                <label>
                                  <input type="checkbox" required />
                                  {tr(
                                    'Adres değişikliği için yetkili tarafın onayını aldım.',
                                    'I obtained approval from the authorized party.',
                                    'Die Zustimmung der berechtigten Partei liegt vor.',
                                  )}
                                </label>
                              </>
                            )}
                            <FormField
                              label={tr('Yeni deneme (UTC)', 'Next attempt (UTC)', 'Neuer Versuch (UTC)')}
                            >
                              <input name="retry" type="datetime-local" required />
                            </FormField>
                            <FormField
                              label={tr(
                                'Taraf onayı, yol ve süre kontrolü',
                                'Party approval, route and time review',
                                'Zustimmung, Strecken- und Zeitprüfung',
                              )}
                            >
                              <input name="reason" required minLength={8} maxLength={500} />
                            </FormField>
                            <Button type="submit" disabled={busy}>
                              {redirecting
                                ? tr('Yönlendirmeyi kaydet', 'Save redirect', 'Umleitung speichern')
                                : tr('Yeni zamanı kaydet', 'Save new time', 'Termin speichern')}
                            </Button>
                          </form>
                        </details>
                      )}
                      {delivery && plan.tripId && (
                        <details>
                          <summary>ePOD · {tr('Teslim kanıtı', 'Proof of delivery', 'Zustellnachweis')}</summary>
                          <EpodPanel
                            {...context}
                            initialTripId={plan.tripId}
                            manifestStop={{
                              sequence: plan.next + 1,
                              expected: plan.remaining.reduce((a, b) => a + b, 0),
                              saved: setEvidence,
                            }}
                          />
                        </details>
                      )}
                      <form
                        className="private-form"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const f = new FormData(e.currentTarget);
                          submit.mutate({
                            action: 'STOP',
                            version: plan.version,
                            event: {
                              stop: current.key,
                              quantities: f.getAll('qty').map(Number),
                              damaged: f.get('outcome') === 'DAMAGED' ? f.getAll('damage').map(Number) : undefined,
                              outcome: f.get('outcome') as NonNullable<PlanAction['event']>['outcome'],
                              note: String(f.get('note')) || undefined,
                              evidenceId: evidence,
                              acknowledged: true,
                            },
                          });
                        }}
                      >
                        {plan.remaining.map((n, i) => (
                          <FormField key={i} label={tr('Adet', 'Quantity', 'Anzahl') + ' #' + (i + 1)}>
                            <input required name="qty" type="number" min="0" max={n} defaultValue={n} />
                          </FormField>
                        ))}
                        <FormField label={tr('Sonuç', 'Outcome', 'Ergebnis')}>
                          <select
                            name="outcome"
                            onChange={(e) =>
                              setDamageStop(e.target.value === 'DAMAGED' ? plan.id + plan.version : '')
                            }
                          >
                            <option value="OK">{labels.OK}</option>
                            <option value="PARTIAL">{tr('Kısmi', 'Partial', 'Teilweise')}</option>
                            <option value="DAMAGED">{tr('Hasar', 'Damage', 'Schaden')}</option>
                            <option value="MISSING">{tr('Eksik', 'Missing', 'Fehlmenge')}</option>
                            {delivery && (
                              <option value="REFUSED">{tr('Reddedildi', 'Refused', 'Verweigert')}</option>
                            )}
                          </select>
                        </FormField>
                        {damageStop === plan.id + plan.version &&
                          plan.remaining.map((n, i) => (
                            <FormField
                              key={i}
                              label={tr('Hasarlı adet', 'Damaged units', 'Beschädigte Stückzahl') + ' #' + (i + 1)}
                            >
                              <input type="number" min="0" max={n} defaultValue={0} name="damage" required />
                            </FormField>
                          ))}
                        <FormField label={tr('İstisna açıklaması', 'Exception note', 'Abweichung')}>
                          <input name="note" />
                        </FormField>
                        <Button type="submit" disabled={busy || (delivery && !evidence)}>
                          {delivery
                            ? tr('Teslimi kaydet', 'Record delivery', 'Zustellung erfassen')
                            : tr('Alımı kaydet', 'Record pickup', 'Abholung erfassen')}
                        </Button>
                      </form>
                    </div>
                  )}
                  {!context.demo && plan.tripId && plan.state !== 'RELEASED' && (
                    <details>
                      <summary>
                        {tr(
                          'Gönderi belgeleri ve takip',
                          'Consignment documents and tracking',
                          'Sendungsdokumente und Verfolgung',
                        )}
                      </summary>
                      {plan.jobs.map((j) => (
                        <BookingDocuments
                          key={plan.id + j.id + (plan.redirects?.['D' + j.id]?.recordedAt ?? '')}
                          tripId={plan.tripId!}
                          bookingId={j.id}
                          title={j.title}
                          organizationId={organizationId}
                        />
                      ))}
                    </details>
                  )}
                  {plan.state === 'DELIVERED' && (
                    <Button disabled={busy} onClick={() => act('CLOSE')}>
                      {tr('Seferi bitir', 'Close trip', 'Fahrt abschließen')}
                    </Button>
                  )}
                  {plan.ledger && (
                    <div>
                      <strong>
                        {tr('Kayıtlı gider', 'Recorded cost', 'Erfasste Kosten')} ·{' '}
                        {money(plan.ledger.total, currency)}
                      </strong>
                      {plan.ledger.actualRevenue && (
                        <p>
                          {tr('Gerçekleşen gelir', 'Actual revenue', 'Ist-Erlös')} ·{' '}
                          {money(plan.ledger.actualRevenue, currency)}· Δ {money(plan.ledger.difference, currency)}
                        </p>
                      )}
                      {plan.ledger.recordedProfit != null && <p>
                        {tr('Mutabakatlı kayıtların kârı', 'Reconciled profit', 'Abgestimmter Gewinn')} · {money(plan.ledger.recordedProfit,currency)}
                        {' · Δ '}{money(plan.ledger.profitDifference??null,currency)}
                        {plan.ledger.profitDifference==null && tr(' · Tahmin kapsamı eksik',' · Incomplete estimate',' · Unvollständige Schätzung')}
                      </p>}
                      {plan.ledger.costDifference && (
                        <p>
                          Δ {tr('Gider', 'Costs', 'Kosten')} {money(plan.ledger.costDifference, currency)}
                        </p>
                      )}
                      <CostAssignments
                        key={plan.id + plan.version + plan.ledger.costs?.map((c) => c.id).join()}
                        plan={plan}
                        busy={busy}
                        save={(review, directCosts) =>
                          submit.mutate({ action: 'RECONCILE', version: plan.version, review, directCosts })
                        }
                      />
                    </div>
                  )}
                </>
              )}
            </>
          )}
          {submit.error && (
            <p role="alert">
              {tr(
                'Seçimi ve kayıtların güncelliğini kontrol edin.',
                'Check selection and refresh records.',
                'Auswahl prüfen und aktualisieren.',
              )}
            </p>
          )}
        </div>
      </div>
      {context.demo && <ConsolidationPresetSandbox />}
    </section>
  );
}

function RoadEvidence({ plan, active = false }: { plan: ManifestView; active?: boolean }) {
  const { tr, money, locale } = useMarketCopy();
  const statuses: Record<string, string> = {
    VERIFIED_TRUCK_ROUTE: tr('Kamyon rotası doğrulandı', 'Verified truck route', 'Lkw-Route geprüft'),
    UNAVAILABLE: tr('Veri yok', 'Unavailable', 'Nicht verfügbar'),
    LATE: tr('Geç varış', 'Late arrival', 'Verspätung'),
    RESTRICTED: tr('Güzergâh kısıtlı', 'Restricted route', 'Streckenbeschränkung'),
    NO_TRAVEL_WINDOW: tr('Yol için süre yok', 'No travel time available', 'Keine Fahrzeit verfügbar'),
    BUDGET: tr('Sorgu sınırına ulaşıldı', 'Request limit reached', 'Anfragelimit erreicht'),
    UNSUPPORTED_COMBINATION: tr(
      'Araç birleşimi desteklenmiyor',
      'Unsupported vehicle combination',
      'Fahrzeugkombination nicht unterstützt',
    ),
    CITY_REVIEW: tr('Şehir düzeyinde kontrol', 'City-level check', 'Prüfung auf Stadtebene'),
  };
  const review = active ? plan.activeReview : undefined;
  const legs = (review?.roads ?? plan.roads!).legs;
  const points = legs.flatMap((l) => l.geometry.flat());
  const bounds = (values: number[]) =>
    values.reduce(([lo, hi], n) => [Math.min(lo, n), Math.max(hi, n)], [Infinity, -Infinity]);
  const [west, east] = bounds(points.map((p) => p[0]));
  const [south, north] = bounds(points.map((p) => p[1]));
  const factor = 580 / Math.max(east - west, (north - south) * 3, 0.001);
  const caption = tr(
    'Sağlayıcı geometrisi · navigasyon değildir',
    'Provider geometry · not for navigation',
    'Anbietergeometrie · keine Navigation',
  );
  return (
    <div>
      {points.length > 1 && (
        <svg viewBox="0 0 610 225" role="img" aria-label={caption}>
          {legs.map((l, i) =>
            l.geometry.map((path, j) => (
              <polyline
                key={l.stop + j}
                fill="none"
                stroke={i % 2 ? '#478df2' : '#d38b24'}
                strokeWidth="3"
                points={path
                  .map(([x, y]) => [15 + (x - west) * factor, 15 + (north - y) * factor].join(','))
                  .join(' ')}
              />
            )),
          )}
        </svg>
      )}
      <small>{points.length ? caption : tr('Harita verisi yok', 'Map unavailable', 'Keine Kartendaten')}</small>
      {legs.map((l, i) => (
        <small key={l.stop}>
          {i + 1 + (review?.offset ?? 0)} · {l.payloadKg.toLocaleString(locale)} kg · {l.provider ?? '—'} ·{' '}
          {l.km?.toLocaleString(locale) ?? '—'} km · {l.minutes ?? '—'} min ·
          {!active && plan.estimate && (
            <>
              {numEnergy(plan.estimate.legs[i].purchased, locale)} {plan.rates?.priceUnit} ·{' '}
              {money(plan.estimate.legs[i].cost, plan.currency ?? 'EUR')} ·{' '}
            </>
          )}
          {tr('Geçiş', 'Toll', 'Maut')} {money(l.toll, plan.currency ?? 'EUR')} ·{' '}
          {statuses[l.status] ?? tr('Rota doğrulanmadı', 'Unverified route', 'Route ungeprüft')}
        </small>
      ))}
    </div>
  );
}

function numEnergy(v: string, locale: string) {
  return Number(v).toLocaleString(locale, { maximumFractionDigits: 3 });
}
function RateInputs() {
  const { tr } = useMarketCopy();
  const [electric, setElectric] = useState(false);
  return (
    <>
      <small>
        {tr(
          'Araç tüketim profilini ve yol denetimini kullanır. Tüm ek giderleri yalnız bir kez girin.',
          'Uses the vehicle consumption profile and road review. Include all additional expenses once.',
          'Verwendet Fahrzeugprofil und Straßenprüfung. Alle Zusatzkosten einmal erfassen.',
        )}
      </small>
      <FormField label={tr('Para birimi', 'Currency', 'Währung')}>
        <select name="currency">
          {['EUR', 'TRY', 'USD', 'GBP'].map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </FormField>
      <FormField label={tr('Vergi esası', 'Tax basis', 'Steuerbasis')}>
        <select name="taxBasis">
          <option value="NET">{tr('Net', 'Net', 'Netto')}</option>
          <option value="GROSS">{tr('Brüt', 'Gross', 'Brutto')}</option>
        </select>
      </FormField>
      <FormField label={tr('Enerji birimi', 'Energy unit', 'Energieeinheit')}>
        <select name="priceUnit" onChange={(e) => setElectric(e.target.value === 'KWH')}>
          <option>L</option>
          <option value="KWH">kWh</option>
        </select>
      </FormField>
      {electric && (
        <FormField label={tr('Şarj verimi', 'Charging efficiency', 'Ladewirkungsgrad')}>
          <input name="efficiency" type="number" required min="0.001" max="1" step="0.001" />
        </FormField>
      )}
      {Object.entries({
        unitPrice: tr('Enerji fiyatı', 'Energy price', 'Energiepreis'),
        auxiliaryPer100Km: tr('Ek enerji / 100 km', 'Auxiliary energy / 100 km', 'Zusatzenergie / 100 km'),
        otherPerKm: tr(
          'Bakım, lastik ve diğer / km',
          'Maintenance, tyres and other / km',
          'Wartung, Reifen und weitere / km',
        ),
        fixed: tr('Sabit giderler', 'Fixed expenses', 'Fixkosten'),
        service: tr('Sürücü, hizmet ve bekleme', 'Driver, service and waiting', 'Fahrer, Dienst und Wartezeit'),
      }).map(([name, label]) => (
        <FormField key={name} label={label}>
          <input
            name={name}
            required
            type="number"
            step="0.000001"
            min={name === 'unitPrice' ? '0.000001' : '0'}
            max="9999999"
          />
        </FormField>
      ))}
      <FormField label={tr('Fiyat kaynağı', 'Price source', 'Preisquelle')}>
        <input name="source" required minLength={3} maxLength={100} />
      </FormField>
    </>
  );
}

function BookingDocuments({
  tripId,
  bookingId,
  title,
  organizationId,
}: {
  tripId: string;
  bookingId: string;
  title: string;
  organizationId: string;
}) {
  const api = useDocumentsApi(useWorkspaceRequest());
  const { tr, locale, errorText } = useMarketCopy();
  const [link, setLink] = useState<{ id: string; url: string }>();
  const [cmr, setCmr] = useState('');
  const create = useMutation({
    mutationFn: async (action: 'CMR' | 'LINK' | 'REVOKE') => {
      if (action === 'CMR') {
        const draft = await api.createCmrFromTrip(organizationId, tripId, {
          bookingId,
          locale,
          art5ProcedureAgreed: false,
        });
        setCmr(draft.cmrNumber);
      } else if (action === 'LINK') {
        const res = await api.createTrackingLink(organizationId, {
          tripId,
          bookingId,
          expiresAt: new Date(Date.now() + 86400000).toISOString(),
          allowCmrStatus: true,
          allowEpodSummary: true,
          redactDriverIdentity: true,
          redactFinancials: true,
        });
        setLink({ id: res.link.id, url: location.origin + '/track#token=' + res.token });
      } else if (link) {
        await api.revokeTrackingLink(organizationId, link.id);
        setLink(undefined);
      }
    },
  });
  return (
    <section>
      <strong>{title}</strong>
      <div className="ml-actions">
        {cmr ? (
          <span>
            {tr('Geçersiz taslak', 'Draft · not valid', 'Entwurf · ungültig')} · {cmr}
          </span>
        ) : (
          <Button className="secondary" disabled={create.isPending} onClick={() => create.mutate('CMR')}>
            {tr('CMR taslağı oluştur', 'Create CMR draft', 'CMR-Entwurf erstellen')}
          </Button>
        )}
        <Button
          className="secondary"
          disabled={create.isPending}
          onClick={() => create.mutate(link ? 'REVOKE' : 'LINK')}
        >
          {link
            ? tr('İptal et', 'Revoke', 'Widerrufen')
            : tr('Takip bağlantısı · 24 sa', 'Tracking link · 24 h', 'Tracking-Link · 24 Std.')}
        </Button>
      </div>
      {link && (
        <p style={{ overflowWrap: 'anywhere' }}>
          {tr('Sadece alıcıyla paylaşın', 'Share only with the recipient', 'Nur dem Empfänger mitteilen')} ·{' '}
          <code>{link.url}</code>
        </p>
      )}
      {create.error && <p role="alert">{errorText(create.error)}</p>}
    </section>
  );
}

function CostAssignments({
  plan,
  busy,
  save,
}: {
  plan: ManifestView;
  busy: boolean;
  save: (review: string, directCosts: Record<string, string>) => void;
}) {
  const { tr, money } = useMarketCopy();
  const ledger = plan.ledger!;
  const currency = plan.currency!;
  const [review, setReview] = useState('');
  const [linked, setLinked] = useState<Record<string, string>>(() =>
    Object.fromEntries((ledger.costs ?? []).flatMap((c) => (c.bookingId ? [[c.id, c.bookingId]] : []))),
  );
  const rows = (ledger.costs ?? []).map((c) => ({ ...c, bookingId: linked[c.id] || undefined }));
  const preview =
    ledger.settled || !rows.length
      ? ledger
      : allocatePostedCosts(
          ledger.total,
          rows,
          plan.jobs,
          plan.allocationBasis,
          plan.approvedOrder ?? plan.stops.map((s) => s.key),
          plan.roads,
        );
  const common = tr('Ortak gider', 'Shared cost', 'Gemeinkosten');
  return (
    <div className="private-form">
      {rows.map((c, i) => (
        <FormField key={c.id} label={'#' + (i + 1) + ' · ' + c.description + ' · ' + money(c.amount, currency)}>
          <select
            disabled={ledger.settled || busy}
            value={c.bookingId ?? ''}
            onChange={(e) => setLinked({ ...linked, [c.id]: e.target.value })}
          >
            <option value="">{common}</option>
            {plan.jobs.map((j, index) => (
              <option value={j.id} key={j.id}>
                {index + 1} · {j.title}
              </option>
            ))}
          </select>
        </FormField>
      ))}
      <strong>
        {common} · {money(preview.common ?? null, currency)}
      </strong>
      {plan.jobs.map((j, i) => (
        <small key={j.id}>
          {i + 1} · {j.title} · {money(preview.shares[j.id] ?? null, currency)}
        </small>
      ))}
      {preview.unallocated && preview.unallocated !== '0.00' ? (
        <p className="ml-risk">
          {tr('Dağıtılmamış', 'Unallocated', 'Nicht verteilt')} · {money(preview.unallocated, currency)}
        </p>
      ) : ledger.settled ? (
        <p>{tr('Dağıtım kayıtlı', 'Allocation recorded', 'Verteilung erfasst')}</p>
      ) : (
        ledger.actualRevenue &&
        plan.state === 'COMPLETED' && (
          <>
            <FormField label={tr('Gider dağıtım notu', 'Allocation review', 'Prüfung der Verteilung')}>
              <input value={review} maxLength={500} onChange={(e) => setReview(e.target.value)} />
            </FormField>
            <Button
              disabled={busy || review.trim().length < 8}
              onClick={() =>
                save(review, Object.fromEntries(rows.flatMap((c) => (c.bookingId ? [[c.id, c.bookingId]] : []))))
              }
            >
              {tr('Dağıtımı kaydet', 'Record allocation', 'Verteilung speichern')}
            </Button>
          </>
        )
      )}
    </div>
  );
}

function ReorderStops({
  plan,
  organizationId,
  timeZone,
  busy,
  applied,
}: {
  plan: ManifestView;
  organizationId: string;
  timeZone: string;
  busy: boolean;
  applied: (row: ManifestView) => Promise<void>;
}) {
  const { tr, locale } = useMarketCopy();
  const request = useWorkspaceRequest();
  const [first, setFirst] = useState('');
  const [note, setNote] = useState('');
  const pending = plan.stops.slice(plan.next);
  const replan = useMutation({
    mutationFn: (confirm?: z.infer<typeof reorderRequest>['confirm']) =>
      request('/manifests/' + plan.id + '/reorder', reorderResult, {
        organizationId,
        method: 'POST',
        body: { version: plan.version, firstStop: first || undefined, confirm },
      }),
    onSuccess: async (result) => {
      if (result.plan) await applied(result.plan);
    },
  });
  const description = (s: ManifestView['stops'][number]) =>
    [
      s.key[0] === 'P' ? tr('Alım', 'Pickup', 'Abholung') : tr('Teslim', 'Delivery', 'Zustellung'),
      s.site,
      plan.jobs.find((j) => j.id === s.key.slice(1))?.title,
    ].join(' · ');
  const preview = replan.data;
  const locked = busy || replan.isPending;
  return (
    <details className="ml-reorder">
      <summary>
        {tr('Kalan durakları optimize et', 'Optimise remaining stops', 'Restliche Stopps optimieren')}
      </summary>
      <div className="private-form">
        <small>
          {tr(
            'Geçmiş duraklar ve saatler sabit kalır. Otomatik sıra ağır yükü daha erken indirmeyi hedefler. Yol süreleri ve ücretler doğrulanmadı.',
            'Completed stops and time slots stay fixed. Automatic ordering prioritises unloading heavier cargo earlier. Travel times and charges are unverified.',
            'Erledigte Stopps und Termine bleiben fest. Schwere Ladungen werden möglichst früh entladen. Fahrzeiten und Kosten sind ungeprüft.',
          )}
        </small>
        <FormField label={tr('Sonraki durak', 'Next stop', 'Nächster Stopp')}>
          <select
            value={first}
            disabled={locked}
            onChange={(e) => {
              setFirst(e.target.value);
              replan.reset();
              setNote('');
            }}
          >
            <option value="">{tr('Otomatik', 'Automatic', 'Automatisch')}</option>
            {pending
              .filter((s) => s.key[0] === 'P' || !pending.some((x) => x.key === 'P' + s.key.slice(1)))
              .map((s) => (
                <option key={s.key} value={s.key}>
                  {description(s)}
                </option>
              ))}
          </select>
        </FormField>
        <Button disabled={locked} className="secondary" onClick={() => replan.mutate(undefined)}>
          {tr('Yeni sırayı göster', 'Preview order', 'Reihenfolge anzeigen')}
        </Button>
        <OperationResult pending={replan.isPending} error={replan.error} retry={() => replan.mutate(undefined)} />
        {preview && (
          <div aria-live="polite">
            <small>
              {preview.checked} {tr('sıra incelendi', 'orders checked', 'Reihenfolgen geprüft')}{' '}
              {preview.partial && tr('· Kısmi arama', '· Partial search', '· Teilsuche')}
            </small>
            {!preview.stops.length ? (
              <p>
                {tr(
                  'Saat ve yük sınırlarına uyan sıra bulunamadı.',
                  'No order found within time and load limits.',
                  'Keine Reihenfolge erfüllt Zeit- und Lastgrenzen.',
                )}
              </p>
            ) : !preview.stops.some((s, i) => s.key !== pending[i].key) ? (
              <p>
                {tr('Mevcut sıra korunuyor.', 'Current order retained.', 'Aktuelle Reihenfolge bleibt bestehen.')}
              </p>
            ) : (
              <>
                {preview.stops.map((s, i) => (
                  <p key={s.key}>
                    <strong>{formatOperationTime(new Date(s.arrival).toISOString(), locale, timeZone)}</strong>
                    <small>
                      {description(pending[i])} → {description(s)} · {s.after.kg} kg
                    </small>
                  </p>
                ))}
                <FormField
                  label={tr(
                    'Tarafların yeni saat onayı ve yol kontrol notu',
                    'Appointment agreement and route review note',
                    'Terminfreigabe und Streckenprüfung',
                  )}
                >
                  <input maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
                </FormField>
                <Button
                  disabled={locked || note.trim().length < 8}
                  onClick={() => replan.mutate({ review: note, order: preview.stops.map((s) => s.key) })}
                >
                  {tr('Yeni sırayı onayla', 'Confirm new order', 'Neue Reihenfolge bestätigen')}
                </Button>
              </>
            )}
          </div>
        )}
      </div>
    </details>
  );
}
