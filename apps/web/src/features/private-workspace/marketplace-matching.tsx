'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import {
  driverPageSchema,
  financeCurrency,
  matchingSearchInputSchema,
  matchingSearchResponseSchema,
  matchingSortObjectiveSchema,
  returnLoadResponseSchema,
  returnLoadSearchInputSchema,
  tripPageSchema,
  vehiclePageSchema,
  type MatchingCandidate,
  type MatchingSortObjective,
  type ReturnLoadCandidate,
} from '@freightos/contracts';
import { AlertTriangle, ArrowRightLeft, Calculator, CheckCircle2, Clock, Sparkles, Truck, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { RegionalField } from '@/features/accounts/regional-field';
import { useMarketCopy } from './marketplace-copy';
import { marketKey } from './marketplace-api';
import { formatOperationTime } from './operations-time';
import { OperationPager, OperationResult, type OperationContext } from './operations-ui';
import { useWorkspaceRequest } from './workspace-request';

export function SmartMatchingPanel({
  context,
  timeZone,
  openListing,
}: {
  context: OperationContext;
  timeZone: string;
  openListing: (listingId: string, panel: 'terms' | 'quote' | 'bids') => void;
}) {
  const request = useWorkspaceRequest();
  const { tr, money, term, locale, errorText } = useMarketCopy();
  const orgId = context.organization.id;
  const key = marketKey(context.userId, orgId);

  const vehiclesQ = useQuery({
    queryKey: [...key, 'matching-vehicles'],
    queryFn: ({ signal }) => request('/vehicles?limit=50', vehiclePageSchema, { signal, organizationId: orgId }),
  });
  const driversQ = useQuery({
    queryKey: [...key, 'matching-drivers'],
    queryFn: ({ signal }) => request('/drivers?limit=50', driverPageSchema, { signal, organizationId: orgId }),
  });

  const vehicles = vehiclesQ.data?.items ?? [];
  const motorVehicles = vehicles.filter(v => v.type !== 'TRAILER' && !v.archivedAt);
  const trailers = vehicles.filter(v => v.type === 'TRAILER' && !v.archivedAt);
  const drivers = (driversQ.data?.items ?? []).filter(d => !d.archivedAt);

  const [vehicleId, setVehicleId] = useState<string>('');
  const [trailerId, setTrailerId] = useState<string>('');
  const [driverId, setDriverId] = useState<string>('');
  const [sortBy, setSortBy] = useState<MatchingSortObjective>('operational_fit');
  const [currency, setCurrency] = useState<'EUR' | 'TRY' | 'USD' | 'GBP'>('EUR');
  const [originCountry, setOriginCountry] = useState('');
  const [destinationCountry, setDestinationCountry] = useState('');
  const [manualLoadedKm, setManualLoadedKm] = useState(context.demo ? '1650' : '');
  const [manualEmptyKm, setManualEmptyKm] = useState('');
  const [includeConditional, setIncludeConditional] = useState(true);
  const [includeIneligible, setIncludeIneligible] = useState(true);
  const [page, setPage] = useState(1);

  const activeVehicleId = vehicleId || motorVehicles[0]?.id || '';
  const activeVehicle = motorVehicles.find(v => v.id === activeVehicleId);
  const activeTrailerId = activeVehicle?.type === 'TRACTOR' ? (trailerId || trailers[0]?.id || '') : '';
  const activeDriverId = driverId || drivers.find(d => d.baseStatus === 'AVAILABLE')?.id || '';

  const searchMutation = useMutation({
    mutationFn: async (targetPage: number) => {
      const payload = matchingSearchInputSchema.parse({
        ...(activeVehicleId ? { vehicleId: activeVehicleId } : {}),
        ...(activeVehicle?.type === 'TRACTOR' ? { trailerId: activeTrailerId || null } : { trailerId: null }),
        ...(activeDriverId ? { driverId: activeDriverId } : {}),
        ...(originCountry ? { originCountry } : {}),
        ...(destinationCountry ? { destinationCountry } : {}),
        ...(manualLoadedKm.trim() ? { manualLoadedKm: manualLoadedKm.trim() } : {}),
        ...(manualEmptyKm.trim() ? { manualEmptyKm: manualEmptyKm.trim() } : {}),
        currency,
        sortBy,
        includeConditional,
        includeIneligible,
        includeAlternatives: true,
        page: targetPage,
        limit: 10,
      });
      return request('/matching/search', matchingSearchResponseSchema, {
        method: 'POST',
        body: payload,
        organizationId: orgId,
      });
    },
  });

  // Auto-run initial search once vehicles are loaded
  const canAutoRun = motorVehicles.length > 0 && !searchMutation.data && !searchMutation.isPending && !searchMutation.isError;
  const searchQuery = useQuery({
    queryKey: [
      ...key,
      'matching-initial',
      activeVehicleId,
      activeTrailerId,
      activeDriverId,
      sortBy,
      currency,
      originCountry,
      destinationCountry,
      manualLoadedKm,
      manualEmptyKm,
      includeConditional,
      includeIneligible,
      page,
    ],
    enabled: motorVehicles.length > 0,
    queryFn: async ({ signal }) => {
      const payload = matchingSearchInputSchema.parse({
        ...(activeVehicleId ? { vehicleId: activeVehicleId } : {}),
        ...(activeVehicle?.type === 'TRACTOR' ? { trailerId: activeTrailerId || null } : { trailerId: null }),
        ...(activeDriverId ? { driverId: activeDriverId } : {}),
        ...(originCountry ? { originCountry } : {}),
        ...(destinationCountry ? { destinationCountry } : {}),
        ...(manualLoadedKm.trim() ? { manualLoadedKm: manualLoadedKm.trim() } : {}),
        ...(manualEmptyKm.trim() ? { manualEmptyKm: manualEmptyKm.trim() } : {}),
        currency,
        sortBy,
        includeConditional,
        includeIneligible,
        includeAlternatives: true,
        page,
        limit: 10,
      });
      return request('/matching/search', matchingSearchResponseSchema, {
        method: 'POST',
        body: payload,
        signal,
        organizationId: orgId,
      });
    },
  });

  const data = searchMutation.data ?? searchQuery.data;
  void canAutoRun;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const nextOrigin = String(form.get('originCountry') ?? '').trim().toUpperCase();
    const nextDest = String(form.get('destinationCountry') ?? '').trim().toUpperCase();
    setOriginCountry(nextOrigin);
    setDestinationCountry(nextDest);
    setPage(1);
    searchMutation.mutate(1);
  }

  const sortLabels: Record<MatchingSortObjective, string> = {
    operational_fit: tr('Operasyonel uyum', 'Operational fit', 'Betriebliche Eignung'),
    total_profit: tr('Toplam tahmini kâr', 'Estimated total profit', 'Geschätzter Gesamtgewinn'),
    profit_per_day: tr('Araç-günü başına kâr', 'Profit per vehicle-day', 'Gewinn je Fahrzeugtag'),
    empty_km: tr('En az boş kilometre', 'Lowest empty km', 'Geringste Leerkilometer'),
    profit_margin: tr('Kâr marjı', 'Profit margin', 'Gewinnmarge'),
    upcoming_pickup: tr('Yaklaşan yükleme zamanı', 'Upcoming pickup', 'Bevorstehende Abholung'),
  };

  return (
    <div className="matching-workspace">
      <OperationResult
        pending={vehiclesQ.isPending || driversQ.isPending}
        error={vehiclesQ.error ?? driversQ.error}
        retry={() => {
          void vehiclesQ.refetch();
          void driversQ.refetch();
        }}
      />
      {motorVehicles.length > 0 && (
        <form className="private-panel private-form matching-controls" onSubmit={onSubmit}>
          <div className="finance-fields">
            <FormField label={tr('Araç seçimi', 'Vehicle', 'Fahrzeug')}>
              <select
                aria-label={tr('Araç seçimi', 'Vehicle', 'Fahrzeug')}
                value={activeVehicleId}
                onChange={e => {
                  setVehicleId(e.target.value);
                  setPage(1);
                }}
              >
                {motorVehicles.map(v => (
                  <option key={v.id} value={v.id}>
                    {v.plate} · {term(v.type)} ({v.status})
                    {v.lastKnownCity ? ` · ${v.lastKnownCity}` : ''}
                  </option>
                ))}
              </select>
            </FormField>

            {activeVehicle?.type === 'TRACTOR' && (
              <FormField label={tr('Dorse seçimi', 'Trailer', 'Auflieger')}>
                <select
                  aria-label={tr('Dorse seçimi', 'Trailer', 'Auflieger')}
                  value={activeTrailerId}
                  onChange={e => {
                    setTrailerId(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">{tr('Dorse seçilmedi', 'No trailer', 'Kein Auflieger')}</option>
                  {trailers.map(t => (
                    <option key={t.id} value={t.id}>
                      {t.plate} · {t.equipment ?? term('TRAILER')} ({t.payloadKg ? `${t.payloadKg} kg` : tr('Kapasite yok', 'No payload', 'Keine Nutzlast')})
                    </option>
                  ))}
                </select>
              </FormField>
            )}

            <FormField label={tr('Sürücü', 'Driver', 'Fahrer')}>
              <select
                aria-label={tr('Sürücü', 'Driver', 'Fahrer')}
                value={activeDriverId}
                onChange={e => {
                  setDriverId(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">{tr('Sürücü seçilmedi', 'No driver selected', 'Kein Fahrer gewählt')}</option>
                {drivers.map(d => (
                  <option key={d.id} value={d.id}>
                    {d.firstName} {d.lastName} ({d.licenseClass} · {d.status})
                  </option>
                ))}
              </select>
            </FormField>

            <FormField label={tr('Sıralama hedefi', 'Sort objective', 'Sortierziel')}>
              <select
                aria-label={tr('Sıralama hedefi', 'Sort objective', 'Sortierziel')}
                value={sortBy}
                onChange={e => {
                  setSortBy(matchingSortObjectiveSchema.parse(e.target.value));
                  setPage(1);
                }}
              >
                {matchingSortObjectiveSchema.options.map(opt => (
                  <option key={opt} value={opt}>{sortLabels[opt]}</option>
                ))}
              </select>
            </FormField>

            <FormField label={tr('Karşılaştırma para birimi', 'Comparison currency', 'Vergleichswährung')}>
              <select
                aria-label={tr('Karşılaştırma para birimi', 'Comparison currency', 'Vergleichswährung')}
                value={currency}
                onChange={e => {
                  setCurrency(financeCurrency.parse(e.target.value));
                  setPage(1);
                }}
              >
                {financeCurrency.options.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </FormField>
          </div>

          <details>
            <summary>{tr('Rota mesafesi ve filtreler (isteğe bağlı)', 'Route distance and filters (optional)', 'Streckenentfernung und Filter (optional)')}</summary>
            <div className="finance-fields">
              <RegionalField name="country" fieldName="originCountry" label={tr('Çıkış ülkesi', 'Origin country', 'Startland')} initial={originCountry} optional />
              <RegionalField name="country" fieldName="destinationCountry" label={tr('Varış ülkesi', 'Destination country', 'Zielland')} initial={destinationCountry} optional />
              <FormField label={tr('Kullanıcı yüklü mesafe (km)', 'User loaded distance (km)', 'Nutzer-Lastkilometer (km)')}>
                <input
                  type="number"
                  min={0}
                  max={25000}
                  value={manualLoadedKm}
                  onChange={e => setManualLoadedKm(e.target.value)}
                  placeholder={tr('Örn. 1450', 'e.g. 1450', 'z. B. 1450')}
                />
              </FormField>
              <FormField label={tr('Kullanıcı boş yaklaşma (km)', 'User empty approach (km)', 'Nutzer-Leeranfahrt (km)')}>
                <input
                  type="number"
                  min={0}
                  max={5000}
                  value={manualEmptyKm}
                  onChange={e => setManualEmptyKm(e.target.value)}
                  placeholder={tr('Örn. 120', 'e.g. 120', 'z. B. 120')}
                />
              </FormField>
            </div>
          </details>

          <div className="private-actions matching-toggles">
            <label className="market-check">
              <input type="checkbox" checked={includeConditional} onChange={e => setIncludeConditional(e.target.checked)} />
              <span>{tr('Koşullu adayları göster', 'Show conditional candidates', 'Bedingte Kandidaten anzeigen')}</span>
            </label>
            <label className="market-check">
              <input type="checkbox" checked={includeIneligible} onChange={e => setIncludeIneligible(e.target.checked)} />
              <span>{tr('Uygun olmayanları gerekçeleriyle göster', 'Show ineligible with reasons', 'Ungeeignete mit Begründung anzeigen')}</span>
            </label>
            <Button type="submit" disabled={searchMutation.isPending || searchQuery.isFetching}>
              <Sparkles size={16} aria-hidden="true" />
              {tr('Eşleştirmeyi çalıştır', 'Run matching', 'Abgleich starten')}
            </Button>
          </div>
          <p className="finance-meta">
            {tr(
              'Açıklama: 0–100 uyum endeksi deterministik kural skorudur; yapay zekâ olasılığı değildir. ELIGIBLE sonucu tam hukuki taşıma uygunluğu anlamına gelmez ve öneri otomatik teklif vermez.',
              'Note: The 0–100 fit index is a deterministic rule score, not an AI probability. ELIGIBLE does not imply full legal compliance, and recommendations never place bids automatically.',
              'Hinweis: Der 0–100-Eignungsindex ist ein deterministischer Regelwert, keine KI-Wahrscheinlichkeit. ELIGIBLE bedeutet keine vollständige Rechtskonformität; Empfehlungen geben keine Gebote automatisch ab.',
            )}
          </p>
        </form>
      )}

      {(searchMutation.error || searchQuery.error) && (
        <p role="alert">{errorText(searchMutation.error ?? searchQuery.error)}</p>
      )}
      <OperationResult
        pending={searchQuery.isPending || searchMutation.isPending}
        error={null}
        empty={data?.items.length === 0}
        retry={() => void searchQuery.refetch()}
      />

      {data && (
        <>
          <div className="private-panel matching-summary-bar" role="status">
            <span>
              <strong>{data.counts.eligible}</strong> {tr('Uygun (ELIGIBLE)', 'Eligible', 'Geeignet')}
            </span>
            <span>
              <strong>{data.counts.conditional}</strong> {tr('Koşullu (CONDITIONAL)', 'Conditional', 'Bedingt')}
            </span>
            <span>
              <strong>{data.counts.ineligible}</strong> {tr('Uygun değil (INELIGIBLE)', 'Ineligible', 'Ungeeignet')}
            </span>
            <span className="finance-meta">
              {tr('Politika', 'Policy', 'Richtlinie')}: {data.policyVersion}
            </span>
          </div>

          <ul className="matching-card-list">
            {data.items.map(item => (
              <MatchingCandidateCard
                key={`${item.listing.id}-${item.vehicleId}-${item.trailerId ?? 'solo'}`}
                item={item}
                locale={locale}
                timeZone={timeZone}
                money={money}
                term={term}
                tr={tr}
                onOpen={(panel) => openListing(item.listing.id, panel)}
              />
            ))}
          </ul>
          <OperationPager page={page} limit={10} total={data.total} change={nextPage => { setPage(nextPage); }} />
        </>
      )}
    </div>
  );
}

function MatchingCandidateCard({
  item,
  locale,
  timeZone,
  money,
  term,
  tr,
  onOpen,
}: {
  item: MatchingCandidate;
  locale: 'tr' | 'en' | 'de';
  timeZone: string;
  money: (amount: string | null, currency: string) => string;
  term: (code: string) => string;
  tr: (trText: string, enText: string, deText: string) => string;
  onOpen: (panel: 'terms' | 'quote' | 'bids') => void;
}) {
  const status = item.eligibility.status;
  const statusLabel =
    status === 'ELIGIBLE'
      ? tr('Uygun (ELIGIBLE)', 'Eligible', 'Geeignet')
      : status === 'CONDITIONAL'
        ? tr('Koşullu (CONDITIONAL)', 'Conditional', 'Bedingt')
        : tr('Uygun değil (INELIGIBLE)', 'Ineligible', 'Ungeeignet');

  const StatusIcon = status === 'ELIGIBLE' ? CheckCircle2 : status === 'CONDITIONAL' ? AlertTriangle : XCircle;
  const failAndMissingReasons = item.eligibility.reasons.filter(r => r.severity === 'HARD_FAIL' || r.severity === 'MISSING_DATA');
  const passReasons = item.eligibility.reasons.filter(r => r.severity === 'PASS');

  return (
    <li className={`private-panel matching-card matching-card-${status.toLowerCase()}`}>
      <div className="matching-card-head">
        <div>
          <div className="matching-badges">
            <span className={`matching-status-badge matching-status-${status.toLowerCase()}`}>
              <StatusIcon size={14} aria-hidden="true" />
              {statusLabel}
            </span>
            {item.urgency.urgent && (
              <span className="matching-urgent-badge">
                <Clock size={14} aria-hidden="true" />
                {item.urgency.reason === 'DEADLINE_SOON'
                  ? tr('Acil · Teklif sonu yaklaşıyor', 'Urgent · Deadline soon', 'Dringend · Frist läuft ab')
                  : tr('Acil · Yükleme yaklaşıyor', 'Urgent · Pickup soon', 'Dringend · Abholung bald')}
              </span>
            )}
            <span className="matching-evidence-badge">
              {tr('Kanıt', 'Evidence', 'Evidenz')}: {item.dataConfidence.evidence}
            </span>
          </div>
          <h2>{item.listing.terms.title}</h2>
          <p className="matching-lane">
            {item.listing.terms.originCity} ({item.listing.terms.originCountry}) → {item.listing.terms.destinationCity} ({item.listing.terms.destinationCountry})
            {' · '}
            {item.listing.terms.weightKg.toLocaleString(locale)} kg
            {item.listing.terms.trailerKind ? ` · ${term(item.listing.terms.trailerKind)}` : ''}
            {item.listing.terms.adr ? ' · ADR' : ''}
            {item.listing.terms.temperatureC !== null ? ` · ${item.listing.terms.temperatureC} °C` : ''}
          </p>
          <p className="finance-meta">
            {tr('Yükleme', 'Pickup', 'Abholung')}: {formatOperationTime(item.listing.terms.pickup.start, locale, timeZone)}
            {' · '}
            {tr('Araç', 'Vehicle', 'Fahrzeug')}: {item.vehiclePlate}
            {item.trailerPlate ? ` / ${item.trailerPlate}` : ''}
            {item.driverName ? ` · ${item.driverName}` : ''}
          </p>
        </div>

        <div className="matching-score-box">
          <span>{tr('Uyum endeksi (kural)', 'Fit index (rule)', 'Eignungsindex (Regel)')}</span>
          <strong>{item.operationalFit.score0To100.toFixed(1)} / 100</strong>
          <small>{tr('Deneysel ağırlıklar', 'Experimental weights', 'Experimentelle Gewichte')}</small>
        </div>
      </div>

      <div className="matching-dimensions">
        <div>
          <h3>{tr('Ekonomik karar (CPIE)', 'Economic decision (CPIE)', 'Wirtschaftlichkeit (CPIE)')}</h3>
          <dl className="finance-compact">
            <div>
              <dt>{tr('İlan navlunu', 'Listing price', 'Inseratspreis')}</dt>
              <dd>{money(item.listing.terms.price, item.listing.terms.currency)}</dd>
            </div>
            <div>
              <dt>{tr('Tahmini toplam kâr', 'Estimated profit', 'Geschätzter Gewinn')}</dt>
              <dd>{item.economic.comparable ? money(item.economic.profit, item.economic.currency) : tr('Karşılaştırılamaz', 'Not comparable', 'Nicht vergleichbar')}</dd>
            </div>
            <div>
              <dt>{tr('Kâr / araç-günü', 'Profit / vehicle-day', 'Gewinn / Fahrzeugtag')}</dt>
              <dd>{item.economic.comparable && item.economic.profitPerDay ? money(item.economic.profitPerDay, item.economic.currency) : '—'}</dd>
            </div>
            <div>
              <dt>{tr('Kâr marjı', 'Profit margin', 'Gewinnmarge')}</dt>
              <dd>{item.economic.margin !== null ? `${(Number(item.economic.margin) * 100).toFixed(1)}%` : '—'}</dd>
            </div>
            <div>
              <dt>{tr('Kapsam / eksik kalem', 'Coverage / missing', 'Abdeckung / fehlend')}</dt>
              <dd>{item.economic.coverage}{item.economic.missingCategories.length ? ` (${item.economic.missingCategories.join(', ')})` : ''}</dd>
            </div>
          </dl>
        </div>

        <div>
          <h3>{tr('Konum ve boş kilometre', 'Location and empty km', 'Standort und Leerkilometer')}</h3>
          <dl className="finance-compact">
            <div>
              <dt>{tr('Araç konumu', 'Vehicle location', 'Fahrzeugstandort')}</dt>
              <dd>
                {item.location.vehicleCity ? `${item.location.vehicleCity}, ${item.location.vehicleCountry}` : tr('Kayıtlı değil', 'Not recorded', 'Nicht erfasst')}
                {item.location.source !== 'UNAVAILABLE' ? ` (${item.location.source})` : ''}
              </dd>
            </div>
            <div>
              <dt>{tr('Boş yaklaşma', 'Empty approach', 'Leeranfahrt')}</dt>
              <dd>
                {item.location.emptyKm !== null ? `${item.location.emptyKm} km` : '—'}
                {' · '}
                {item.location.distanceKind === 'STRAIGHT_LINE_APPROXIMATE'
                  ? tr('Coğrafi yaklaşık (düz çizgi)', 'Approx. straight-line', 'Ca. Luftlinie')
                  : item.location.distanceKind === 'USER_PROVIDED'
                    ? tr('Kullanıcı girişi', 'User provided', 'Nutzereingabe')
                    : tr('Mesafe verisi yok', 'Distance unavailable', 'Keine Distanz')}
              </dd>
            </div>
            <div>
              <dt>{tr('Koridor uyumu', 'Corridor match', 'Korridorübereinstimmung')}</dt>
              <dd>{item.location.corridorMatch}</dd>
            </div>
            <div>
              <dt>{tr('Kamyon rotası / zaman doğrulama', 'Truck route / timing verified', 'Lkw-Route / Zeit geprüft')}</dt>
              <dd>{tr('Doğrulanmadı (Sprint 09)', 'Not verified (Sprint 09)', 'Nicht verifiziert (Sprint 09)')}</dd>
            </div>
          </dl>
        </div>
      </div>

      {failAndMissingReasons.length > 0 && (
        <div className="matching-reasons">
          <strong>{tr('Uygunluk gerekçeleri ve eksik veriler', 'Eligibility reasons & missing data', 'Eignungsgründe & fehlende Daten')}:</strong>
          <ul>
            {failAndMissingReasons.map((reason, idx) => (
              <li key={`${reason.code}-${idx}`} data-severity={reason.severity}>
                <code>{reason.code}</code> — {reason.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      {passReasons.length > 0 && (
        <details className="matching-pass-details">
          <summary>{tr(`Doğrulanan kriterler (${passReasons.length})`, `Passed criteria (${passReasons.length})`, `Erfüllte Kriterien (${passReasons.length})`)}</summary>
          <ul>
            {passReasons.map((reason, idx) => (
              <li key={`${reason.code}-${idx}`}><code>{reason.code}</code> — {reason.message}</li>
            ))}
          </ul>
        </details>
      )}

      {item.alternatives.length > 0 && (
        <div className="matching-alternatives">
          <strong><Truck size={14} aria-hidden="true" /> {tr('Alternatif filo seçenekleri', 'Alternative fleet options', 'Alternative Flottenoptionen')}:</strong>
          <ul>
            {item.alternatives.map(alt => (
              <li key={`${alt.vehicleId}-${alt.trailerId ?? 'solo'}`}>
                {alt.vehiclePlate}{alt.trailerPlate ? ` / ${alt.trailerPlate}` : ''} · {alt.eligibilityStatus} · {alt.operationalFitScore.toFixed(1)} / 100
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="private-actions">
        <Button className="secondary" onClick={() => onOpen('quote')}>
          <Calculator size={16} aria-hidden="true" />
          {tr('CPIE detayına geç', 'Open CPIE details', 'CPIE-Details öffnen')}
        </Button>
        <Button onClick={() => onOpen('bids')} disabled={status === 'INELIGIBLE'}>
          {tr('Teklif hazırla', 'Prepare bid', 'Angebot vorbereiten')}
        </Button>
      </div>
    </li>
  );
}

export function ReturnLoadsPanel({
  context,
  timeZone,
  openListing,
}: {
  context: OperationContext;
  timeZone: string;
  openListing: (listingId: string, panel: 'terms' | 'quote' | 'bids') => void;
}) {
  const request = useWorkspaceRequest();
  const { tr, money, locale, errorText } = useMarketCopy();
  const orgId = context.organization.id;
  const key = marketKey(context.userId, orgId);

  const tripsQ = useQuery({
    queryKey: [...key, 'return-trips'],
    queryFn: ({ signal }) => request('/trips?limit=50', tripPageSchema, { signal, organizationId: orgId }),
  });
  const vehiclesQ = useQuery({
    queryKey: [...key, 'return-vehicles'],
    queryFn: ({ signal }) => request('/vehicles?limit=50', vehiclePageSchema, { signal, organizationId: orgId }),
  });

  const trips = tripsQ.data?.items ?? [];
  const vehicles = (vehiclesQ.data?.items ?? []).filter(v => v.type !== 'TRAILER' && !v.archivedAt);

  const [tripId, setTripId] = useState('');
  const [returnTargetCity, setReturnTargetCity] = useState('');
  const [returnTargetCountry, setReturnTargetCountry] = useState('');
  const [maxDetourKm, setMaxDetourKm] = useState('250');
  const [baselineLoadedKm, setBaselineLoadedKm] = useState(context.demo ? '1800' : '');
  const [baselineEmptyKm, setBaselineEmptyKm] = useState(context.demo ? '200' : '');
  const [manualLoadedKm, setManualLoadedKm] = useState(context.demo ? '1750' : '');
  const [manualEmptyKm, setManualEmptyKm] = useState(context.demo ? '80' : '');
  const [currency, setCurrency] = useState<'EUR' | 'TRY' | 'USD' | 'GBP'>('EUR');

  const activeTripId = tripId || trips[0]?.id || '';
  const selectedTrip = trips.find(t => t.id === activeTripId);

  const query = useQuery({
    queryKey: [
      ...key,
      'return-loads',
      activeTripId,
      returnTargetCity,
      returnTargetCountry,
      maxDetourKm,
      baselineLoadedKm,
      baselineEmptyKm,
      manualLoadedKm,
      manualEmptyKm,
      currency,
    ],
    enabled: trips.length > 0 || vehicles.length > 0,
    queryFn: async ({ signal }) => {
      const payload = returnLoadSearchInputSchema.parse({
        ...(activeTripId ? { tripId: activeTripId } : { vehicleId: vehicles[0]?.id }),
        ...(returnTargetCity.trim() ? { returnTargetCity: returnTargetCity.trim() } : {}),
        ...(returnTargetCountry.trim() ? { returnTargetCountry: returnTargetCountry.trim().toUpperCase() } : {}),
        ...(maxDetourKm ? { maxDetourKm: Number(maxDetourKm) } : {}),
        ...(baselineLoadedKm.trim() ? { baselineLoadedKm: baselineLoadedKm.trim() } : {}),
        ...(baselineEmptyKm.trim() ? { baselineEmptyKm: baselineEmptyKm.trim() } : {}),
        ...(manualLoadedKm.trim() ? { manualLoadedKm: manualLoadedKm.trim() } : {}),
        ...(manualEmptyKm.trim() ? { manualEmptyKm: manualEmptyKm.trim() } : {}),
        currency,
      });
      return request('/matching/return-loads', returnLoadResponseSchema, {
        method: 'POST',
        body: payload,
        signal,
        organizationId: orgId,
      });
    },
  });

  return (
    <div className="matching-workspace">
      <OperationResult
        pending={tripsQ.isPending || vehiclesQ.isPending}
        error={tripsQ.error ?? vehiclesQ.error}
        retry={() => { void tripsQ.refetch(); void vehiclesQ.refetch(); }}
      />

      <form
        className="private-panel private-form matching-controls"
        onSubmit={e => {
          e.preventDefault();
          void query.refetch();
        }}
      >
        <div className="finance-fields">
          <FormField label={tr('Referans sefer', 'Reference trip', 'Referenzfahrt')}>
            <select
              aria-label={tr('Referans sefer', 'Reference trip', 'Referenzfahrt')}
              value={activeTripId}
              onChange={e => setTripId(e.target.value)}
            >
              {trips.map(t => (
                <option key={t.id} value={t.id}>
                  {t.reference} · {t.snapshot.originCity} → {t.snapshot.destinationCity} ({t.vehiclePlate})
                </option>
              ))}
              {trips.length === 0 && <option value="">{tr('Sefer yok', 'No trips', 'Keine Fahrten')}</option>}
            </select>
          </FormField>

          <FormField label={tr('Dönüş hedef şehri', 'Return target city', 'Rückkehr-Zielstadt')}>
            <input
              value={returnTargetCity}
              onChange={e => setReturnTargetCity(e.target.value)}
              placeholder={selectedTrip?.snapshot.originCity ?? 'İstanbul'}
            />
          </FormField>

          <FormField label={tr('Dönüş hedef ülkesi (ISO)', 'Return target country', 'Rückkehr-Zielland')}>
            <input
              maxLength={2}
              value={returnTargetCountry}
              onChange={e => setReturnTargetCountry(e.target.value.toUpperCase())}
              placeholder={selectedTrip?.snapshot.originCountry ?? 'TR'}
            />
          </FormField>

          <FormField label={tr('Kabul edilebilir sapma (km)', 'Max detour (km)', 'Max. Umweg (km)')}>
            <input type="number" min={0} max={5000} value={maxDetourKm} onChange={e => setMaxDetourKm(e.target.value)} />
          </FormField>

          <FormField label={tr('Para birimi', 'Currency', 'Währung')}>
            <select value={currency} onChange={e => setCurrency(financeCurrency.parse(e.target.value))}>
              {financeCurrency.options.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </FormField>
        </div>

        <details>
          <summary>{tr('Ekonomik katkı senaryo mesafeleri (CPIE)', 'Incremental economic scenario distances (CPIE)', 'Distanzangaben für Wirtschaftlichkeitsvergleich (CPIE)')}</summary>
          <div className="finance-fields">
            <FormField label={tr('Gidiş yüklü km', 'Outbound loaded km', 'Hinweg Last-km')}>
              <input type="number" min={0} max={25000} value={baselineLoadedKm} onChange={e => setBaselineLoadedKm(e.target.value)} />
            </FormField>
            <FormField label={tr('Gidiş boş km', 'Outbound empty km', 'Hinweg Leer-km')}>
              <input type="number" min={0} max={25000} value={baselineEmptyKm} onChange={e => setBaselineEmptyKm(e.target.value)} />
            </FormField>
            <FormField label={tr('Dönüş yüklü km', 'Return loaded km', 'Rückweg Last-km')}>
              <input type="number" min={0} max={25000} value={manualLoadedKm} onChange={e => setManualLoadedKm(e.target.value)} />
            </FormField>
            <FormField label={tr('Dönüş yaklaşma boş km', 'Return approach empty km', 'Rückweg Anfahrt Leer-km')}>
              <input type="number" min={0} max={25000} value={manualEmptyKm} onChange={e => setManualEmptyKm(e.target.value)} />
            </FormField>
          </div>
        </details>

        <Button type="submit" disabled={query.isFetching}>
          <ArrowRightLeft size={16} aria-hidden="true" />
          {tr('Dönüş yüklerini hesapla', 'Evaluate return loads', 'Rückladungen bewerten')}
        </Button>
      </form>

      {query.error && <p role="alert">{errorText(query.error)}</p>}
      <OperationResult
        pending={query.isPending}
        error={null}
        empty={query.data?.items.length === 0}
        retry={() => void query.refetch()}
      />

      {query.data && (
        <>
          <div className="private-panel matching-summary-bar">
            <span>
              {tr('Varış çıkış noktası', 'Departure hub', 'Startpunkt nach Entladung')}:{' '}
              <strong>{query.data.baselineOriginCity ?? '—'}</strong> ({query.data.baselineOriginCountry ?? '—'})
            </span>
            <span>
              {tr('Dönüş hedefi', 'Return target', 'Rückkehrziel')}:{' '}
              <strong>{query.data.returnTargetCity ?? '—'}</strong> ({query.data.returnTargetCountry ?? '—'})
            </span>
            <span>
              {tr('Müsaitlik başlangıcı', 'Available from', 'Verfügbar ab')}:{' '}
              <time dateTime={query.data.availableFrom}>{formatOperationTime(query.data.availableFrom, locale, timeZone)}</time>
            </span>
          </div>

          <ul className="matching-card-list">
            {query.data.items.map(item => (
              <ReturnLoadCard
                key={item.listing.id}
                item={item}
                money={money}
                tr={tr}
                onOpen={(panel) => openListing(item.listing.id, panel)}
              />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function ReturnLoadCard({
  item,
  money,
  tr,
  onOpen,
}: {
  item: ReturnLoadCandidate;
  money: (amount: string | null, currency: string) => string;
  tr: (trText: string, enText: string, deText: string) => string;
  onOpen: (panel: 'terms' | 'quote' | 'bids') => void;
}) {
  const econ = item.returnEconomics;
  return (
    <li className="private-panel matching-card">
      <div className="matching-card-head">
        <div>
          <div className="matching-badges">
            <span className="matching-status-badge matching-status-eligible">{item.returnMatch.corridorAlignment}</span>
            <span className="matching-evidence-badge">
              {item.returnMatch.detourKmApproximate !== null
                ? `${item.returnMatch.detourKmApproximate} km (${item.returnMatch.distanceKind === 'STRAIGHT_LINE_APPROXIMATE' ? tr('yaklaşık', 'approx.', 'ca.') : tr('giriş', 'user', 'Eingabe')})`
                : tr('Sapma hesaplanamadı', 'Detour unknown', 'Umweg unbekannt')}
            </span>
          </div>
          <h2>{item.listing.terms.title}</h2>
          <p className="matching-lane">
            {item.listing.terms.originCity} ({item.listing.terms.originCountry}) → {item.listing.terms.destinationCity} ({item.listing.terms.destinationCountry})
          </p>
        </div>
        <div className="matching-score-box">
          <span>{tr('Ek katkı kârı', 'Incremental profit', 'Zusätzlicher Deckungsbeitrag')}</span>
          <strong>
            {econ.comparable && econ.incrementalProfit !== null
              ? money(econ.incrementalProfit, econ.currency)
              : tr('Eksik veri', 'Incomplete cost', 'Unvollständige Kosten')}
          </strong>
          <small>{tr('Çifte gider sayımı yok', 'No double counting', 'Keine Doppelzählung')}</small>
        </div>
      </div>

      <div className="matching-dimensions">
        <div>
          <h3>{tr('Dönüş yükü olmadan vs ile', 'Without vs With return load', 'Ohne vs. Mit Rückladung')}</h3>
          <dl className="finance-compact">
            <div>
              <dt>{tr('Dönüşsüz gelir / maliyet', 'Without return rev / cost', 'Ohne Rückladung Erlös / Kosten')}</dt>
              <dd>{money(econ.revenueWithoutReturn, econ.currency)} / {money(econ.costWithoutReturn, econ.currency)}</dd>
            </div>
            <div>
              <dt>{tr('Dönüşlü gelir / maliyet', 'With return rev / cost', 'Mit Rückladung Erlös / Kosten')}</dt>
              <dd>{money(econ.revenueWithReturn, econ.currency)} / {money(econ.costWithReturn, econ.currency)}</dd>
            </div>
            <div>
              <dt>{tr('Tam sefer kârı', 'Full round-trip profit', 'Gesamtfahrt-Gewinn')}</dt>
              <dd>{money(econ.fullTripProfit, econ.currency)}</dd>
            </div>
          </dl>
        </div>
        <div>
          <h3>{tr('Ek kaynak ve gider değişimi', 'Incremental cost & distance delta', 'Zusätzliche Kosten & Distanz')}</h3>
          <dl className="finance-compact">
            <div>
              <dt>{tr('Ek gelir / ek maliyet', 'Incremental rev / cost', 'Zusatzerlös / Zusatzkosten')}</dt>
              <dd>{money(econ.incrementalRevenue, econ.currency)} / {money(econ.incrementalCost, econ.currency)}</dd>
            </div>
            <div>
              <dt>{tr('Ek km / ek araç-günü', 'Incremental km / vehicle-days', 'Zusatz-km / Fahrzeugtage')}</dt>
              <dd>{econ.incrementalKm ?? '—'} km / {econ.incrementalVehicleDays ?? '—'}</dd>
            </div>
            <div>
              <dt>{tr('Ek yakıt / komisyon', 'Incremental fuel / commission', 'Zusatzkraftstoff / Provision')}</dt>
              <dd>{econ.incrementalFuelLitres ? `${Number(econ.incrementalFuelLitres).toFixed(1)} L` : '—'} / {money(econ.incrementalCommission, econ.currency)}</dd>
            </div>
          </dl>
        </div>
      </div>

      {econ.missingReasons.length > 0 && (
        <p className="finance-meta">
          {tr('Eksik maliyet kalemi nedeniyle kesin katkı kârı üretilmedi', 'Exact contribution profit withheld due to missing cost inputs', 'Genauer Zusatzgewinn wegen fehlender Kostendaten nicht berechnet')}:{' '}
          <code>{econ.missingReasons.join(', ')}</code>
        </p>
      )}

      <div className="private-actions">
        <Button className="secondary" onClick={() => onOpen('quote')}>
          <Calculator size={16} aria-hidden="true" />
          {tr('CPIE detayına geç', 'Open CPIE details', 'CPIE-Details öffnen')}
        </Button>
        <Button onClick={() => onOpen('bids')}>
          {tr('Teklif hazırla', 'Prepare bid', 'Angebot vorbereiten')}
        </Button>
      </div>
    </li>
  );
}
