'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  smartRestPlanResponseSchema,
  type DriverRuleRegime,
  type RouteAlternative,
  type SmartRestManualOverride,
  type SmartRestPlanResponse,
  type SmartRestStopCandidate,
  type SmartRestVehicleRestrictions,
} from '@freightos/contracts';
import { AlertTriangle, BedDouble, CheckCircle2, Clock, RefreshCw, ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import type { FreightOSMapWaypoint } from '@/components/map/FreightOSMap';
import { useRoutingCopy } from './routing-copy';

const AMENITY_LABELS: Record<string, string> = {
  TOILET: 'Tuvalet',
  SHOWER: 'Duş',
  FUEL: 'Yakıt',
  FOOD: 'Yemek',
  SECURITY_FENCE: 'Çit / Güvenlik',
  CCTV: 'Kamera / Gözetim',
  LIGHTING: 'Aydınlatma',
  WIFI: 'Wi-Fi',
};

const SUITABILITY_LABELS: Record<string, string> = {
  VERIFIED_OSM_HGV: 'Doğrulanmış HGV (OSM)',
  HIGHWAY_SERVICES_UNVERIFIED: 'Karayolu Tesisi (HGV doğrulaması yok)',
  REST_AREA_UNVERIFIED: 'Dinlenme Alanı (HGV doğrulaması yok)',
  UNVERIFIED_NAME_MATCH: 'İsim Eşleşmesi (HGV doğrulaması yok)',
};

export function SmartRestPanel({
  alternative,
  departureAtUtc,
  promisedDeliveryAtUtc,
  regime,
  historyKnown,
  dailyUsedMinutes,
  vehicle,
  fuelPriceTryPerLitre,
  driverCostPerHourTry,
  demo,
  isViewer,
  organizationId,
  avoidTolls = false,
  avoidFerry = false,
  onRestStopsChange,
  onPlanChange,
  onRegimeChange,
  onHistoryKnownChange,
  onDailyUsedChange,
  onDepartureChange,
}: {
  alternative: RouteAlternative;
  departureAtUtc: string;
  promisedDeliveryAtUtc?: string | null;
  regime: DriverRuleRegime;
  historyKnown: boolean;
  dailyUsedMinutes: number;
  vehicle?: SmartRestVehicleRestrictions;
  fuelPriceTryPerLitre?: number | null;
  driverCostPerHourTry?: number | null;
  demo?: boolean;
  isViewer?: boolean;
  organizationId?: string;
  avoidTolls?: boolean;
  avoidFerry?: boolean;
  onRestStopsChange?: (waypoints: FreightOSMapWaypoint[]) => void;
  onPlanChange?: (plan: SmartRestPlanResponse | null) => void;
  onRegimeChange?: (regime: DriverRuleRegime) => void;
  onHistoryKnownChange?: (known: boolean) => void;
  onDailyUsedChange?: (minutes: number) => void;
  onDepartureChange?: (iso: string) => void;
}) {
  const { tr } = useRoutingCopy();
  const [sinceBreakMin, setSinceBreakMin] = useState('0');
  const [weeklyUsedMin, setWeeklyUsedMin] = useState('0');
  const [fortnightlyUsedMin, setFortnightlyUsedMin] = useState('0');
  const [fortnightlyKnown, setFortnightlyKnown] = useState(false);
  const [reducedRestsUsed, setReducedRestsUsed] = useState('0');
  const [hoursSinceWeeklyRest, setHoursSinceWeeklyRest] = useState('0');
  const [multiManning, setMultiManning] = useState(false);
  const [allowSplitBreak, setAllowSplitBreak] = useState(false);
  const [onlyVerifiedHgv, setOnlyVerifiedHgv] = useState(false);
  const [maxDetourKm, setMaxDetourKm] = useState('25');
  const [manualOverrides, setManualOverrides] = useState<SmartRestManualOverride[]>([]);

  const [plan, setPlan] = useState<SmartRestPlanResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const validLegs = useMemo(
    () =>
      alternative.legs
        .filter(leg => leg.geometry.length >= 2)
        .map(leg => ({
          legId: leg.legId,
          countryCode: leg.origin.countryCode || 'TR',
          distanceKm: leg.distanceKm,
          drivingMinutes: leg.drivingMinutes,
          trafficDelayMinutes: leg.durationBreakdown?.trafficDelayMinutes ?? 0,
          waitMinutes: leg.durationBreakdown?.waitMinutes ?? 0,
          geometry: leg.geometry.map(([lng, lat]) => [lng, lat] as [number, number]),
        })),
    [alternative.legs],
  );

  const baseDrivingCpieTry = useMemo(() => {
    if (isViewer) return null;
    const raw = alternative.economicSummary?.totalCost ?? alternative.economicSummary?.knownCost;
    const num = raw ? Number(raw) : NaN;
    return Number.isFinite(num) && num >= 0 && alternative.economicSummary?.currency === 'TRY' ? num : null;
  }, [alternative.economicSummary, isViewer]);

  const runPlan = useCallback(async () => {
    if (validLegs.length === 0) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError(null);

    const payload = {
      departureAtUtc,
      promisedDeliveryAtUtc: promisedDeliveryAtUtc || null,
      legs: validLegs,
      driverState: {
        regime,
        regimeSelected: true,
        multiManning,
        multiManningKnown: true,
        historyKnown,
        drivingSinceLastBreakMinutes: historyKnown ? Math.max(0, Math.min(270, Number(sinceBreakMin) || 0)) : 0,
        dailyDrivingUsedMinutes: historyKnown ? Math.max(0, Math.min(600, dailyUsedMinutes || 0)) : 0,
        weeklyDrivingUsedMinutes: historyKnown ? Math.max(0, Math.min(3360, Number(weeklyUsedMin) || 0)) : 0,
        fortnightlyDrivingUsedMinutes: historyKnown && fortnightlyKnown ? Math.max(0, Math.min(5400, Number(fortnightlyUsedMin) || 0)) : undefined,
        fortnightlyDrivingKnown: historyKnown && fortnightlyKnown,
        reducedDailyRestsUsedSinceWeeklyRest: historyKnown ? Math.max(0, Math.min(3, Number(reducedRestsUsed) || 0)) : 0,
        hoursSinceLastWeeklyRest: historyKnown ? Math.max(0, Math.min(168, Number(hoursSinceWeeklyRest) || 0)) : 0,
        lastWeeklyRestWasReduced: regime === 'TR_KTY_M98' ? undefined : false,
        weeklyRestCompensationKnown: regime === 'TR_KTY_M98' ? undefined : false,
        allowSplitBreak15Plus30: allowSplitBreak,
      },
      vehicle,
      maxDetourKm: Math.max(1, Math.min(80, Number(maxDetourKm) || 25)),
      onlyVerifiedHgv,
      requiredAmenities: [],
      fuelPriceTryPerLitre: isViewer ? null : (fuelPriceTryPerLitre ?? null),
      driverCostPerHourTry: isViewer ? null : (driverCostPerHourTry ?? null),
      baseDrivingCpieTry,
      baseCpieScope: alternative.economicSummary?.economicScope ?? 'UNAVAILABLE',
      baseCpieIncludesRestTime: Boolean(alternative.economicSummary?.lines?.some(l => l.category.toUpperCase().includes('DRIVER'))),
      baseCpieIncludesDriverCost: Boolean(alternative.economicSummary?.lines?.some(l => l.category.toUpperCase().includes('DRIVER'))),
      routeObjectives: (() => {
        const mapped = alternative.objectivesMatched.flatMap<
          'FASTEST' | 'SHORTEST' | 'CHEAPEST' | 'LOWEST_ECONOMIC_COST' | 'NO_TOLL'
        >(o => {
          if (o === 'FASTEST' || o === 'SHORTEST' || o === 'LOWEST_ECONOMIC_COST') return [o];
          if (o === 'AVOID_TOLLS') return ['NO_TOLL'];
          return [];
        });
        return mapped.length > 0 ? mapped : ['FASTEST'];
      })(),
      avoidTolls,
      avoidFerry,
      manualOverrides,
      measureRoadDetours: true,
      facilityLimitPerStop: 4,
    };

    try {
      const endpoint = demo ? '/api/rest-plan' : '/api/v1/routing/rest-plan';
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (!demo && organizationId) headers['X-Organization-Id'] = organizationId;

      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        credentials: 'include',
        signal: controller.signal,
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(errBody.message || `HTTP ${res.status}`);
      }
      const parsed = smartRestPlanResponseSchema.parse(await res.json());
      setPlan(parsed);
    } catch (e) {
      if ((e as { name?: string })?.name === 'AbortError') return;
      setError((e as Error).message || tr('Akıllı mola planı hesaplanamadı.', 'Failed to compute rest plan.', 'Ruhezeitplan fehlgeschlagen.'));
    } finally {
      setLoading(false);
    }
  }, [
    validLegs,
    departureAtUtc,
    promisedDeliveryAtUtc,
    regime,
    multiManning,
    historyKnown,
    sinceBreakMin,
    dailyUsedMinutes,
    weeklyUsedMin,
    fortnightlyKnown,
    fortnightlyUsedMin,
    reducedRestsUsed,
    hoursSinceWeeklyRest,
    allowSplitBreak,
    vehicle,
    maxDetourKm,
    onlyVerifiedHgv,
    isViewer,
    fuelPriceTryPerLitre,
    driverCostPerHourTry,
    baseDrivingCpieTry,
    alternative.economicSummary,
    alternative.objectivesMatched,
    avoidTolls,
    avoidFerry,
    manualOverrides,
    demo,
    organizationId,
    tr,
  ]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void runPlan();
    }, 250);
    return () => {
      clearTimeout(timer);
      abortRef.current?.abort();
    };
  }, [runPlan]);

  useEffect(() => {
    if (onPlanChange) onPlanChange(plan);
  }, [plan, onPlanChange]);

  useEffect(() => {
    if (!onRestStopsChange) return;
    if (!plan) {
      onRestStopsChange([]);
      return;
    }
    const markers: FreightOSMapWaypoint[] = [];
    for (const stop of plan.scheduledStops) {
      const rec = stop.recommendedStop;
      if (rec) {
        const detourLabel = rec.detour.source === 'VALHALLA_ROAD' && rec.detour.detourKm !== null
          ? `Sapma +${rec.detour.detourKm} km / +${rec.detour.detourMinutes} dk`
          : 'Sapma: UNAVAILABLE';
        const capLabel = rec.totalSpaces !== null ? `Kapasite: ${rec.totalSpaces}` : 'Kapasite: Bilinmiyor';
        markers.push({
          id: `rest-rec-${stop.event.eventId}-${rec.facilityId}`,
          label: `Önerilen Mola: ${rec.name}`,
          coord: [rec.lng, rec.lat],
          kind: 'rest_recommended',
          detail: `${stop.event.durationMinutes} dk · ${rec.hgvSuitable ? 'Doğrulanmış HGV' : 'HGV doğrulanmadı'} · ${capLabel} · Doluluk: UNAVAILABLE · ${detourLabel}`,
        });
      }
      for (const alt of stop.alternativeStops.slice(0, 3)) {
        markers.push({
          id: `rest-alt-${stop.event.eventId}-${alt.facilityId}`,
          label: `Alternatif: ${alt.name}`,
          coord: [alt.lng, alt.lat],
          kind: 'rest_alternative',
          detail: `${alt.hgvSuitable ? 'Doğrulanmış HGV' : 'HGV doğrulanmadı'} · Doluluk: UNAVAILABLE · ${alt.provinceName}`,
        });
      }
    }
    onRestStopsChange(markers);
  }, [plan, onRestStopsChange]);

  const applyManualOverride = (eventId: string, patch: Partial<SmartRestManualOverride>) => {
    setManualOverrides(prev => {
      const existing = prev.find(o => o.eventId === eventId);
      const next: SmartRestManualOverride = {
        eventId,
        ...existing,
        ...patch,
      };
      return [...prev.filter(o => o.eventId !== eventId), next];
    });
  };

  const clearOverride = (eventId: string) => {
    setManualOverrides(prev => prev.filter(o => o.eventId !== eventId));
  };

  const renderFacilityMeta = (fac: SmartRestStopCandidate) => (
    <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: '4px' }}>
      <div>
        <strong>{fac.name}</strong> ({fac.provinceName} · <code>{fac.osmId}</code>)
      </div>
      <div>
        {SUITABILITY_LABELS[fac.hgvSuitability] ?? fac.hgvSuitability} ·{' '}
        {fac.totalSpaces !== null
          ? `Kapasite: ${fac.totalSpaces} (${fac.capacityScope})`
          : tr('Kapasite: Bilinmiyor', 'Capacity: Unknown', 'Kapazität: Unbekannt')} ·{' '}
        {tr('Canlı doluluk: UNAVAILABLE (Statik OSM)', 'Live availability: UNAVAILABLE (Static OSM)', 'Live-Belegung: UNAVAILABLE (Statik OSM)')} ·{' '}
        {fac.fee === 'YES'
          ? tr('Ücret: Var (tutar bilinmiyor)', 'Fee: Yes (amount unknown)', 'Gebühr: Ja (Betrag unbekannt)')
          : fac.fee === 'NO'
            ? tr('Ücret: Ücretsiz (OSM)', 'Fee: Free (OSM)', 'Gebühr: Kostenlos (OSM)')
            : tr('Ücret: Bilinmiyor', 'Fee: Unknown', 'Gebühr: Unbekannt')}
      </div>
      <div>
        {fac.detour.source === 'VALHALLA_ROAD' && fac.detour.detourKm !== null
          ? tr(
              `Gerçek yol sapması (Valhalla): +${fac.detour.detourKm} km / +${fac.detour.detourMinutes} dk`,
              `Actual road detour (Valhalla): +${fac.detour.detourKm} km / +${fac.detour.detourMinutes} min`,
              `Echte Straßenumweg (Valhalla): +${fac.detour.detourKm} km / +${fac.detour.detourMinutes} Min`,
            )
          : tr(
              'Gerçek yol sapması: UNAVAILABLE (düz çizgi kullanılmaz)',
              'Road detour: UNAVAILABLE (straight-line never used)',
              'Umweg: UNAVAILABLE (Luftlinie verboten)',
            )}
      </div>
      <div>
        {tr('Doğrulanmış olanaklar:', 'Verified amenities:', 'Verifizierte Ausstattung:')}{' '}
        {fac.verifiedAmenities.length > 0
          ? fac.verifiedAmenities.map(a => AMENITY_LABELS[a] ?? a).join(', ')
          : tr('Yok (OSM’de etiketlenmemiş)', 'None tagged in OSM', 'Keine in OSM markiert')}
        {' · '}
        {tr('Bilinmeyen:', 'Unknown:', 'Unbekannt:')}{' '}
        {fac.unknownAmenities.map(a => AMENITY_LABELS[a] ?? a).join(', ')}
      </div>
    </div>
  );

  return (
    <section
      className="private-panel route-rest-schedule-card"
      data-testid="smart-rest-panel"
      style={{ marginTop: '16px', borderLeft: '4px solid var(--brand, #6d28d9)' }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <BedDouble size={18} aria-hidden="true" />
          <h3 style={{ margin: 0, fontSize: '1rem' }}>
            {tr(
              'Türkiye Akıllı Mola ve Dinlenme Planlayıcı (SMART-REST-01)',
              'Türkiye Intelligent Rest Planner (SMART-REST-01)',
              'Türkei Intelligenter Ruhezeitplaner (SMART-REST-01)',
            )}
          </h3>
        </div>
        <Button type="button" className="secondary" disabled={loading} onClick={() => void runPlan()}>
          <RefreshCw size={14} aria-hidden="true" />
          {loading
            ? tr('Yeniden hesaplanıyor…', 'Recalculating…', 'Berechne neu…')
            : tr('Yeniden hesapla', 'Recalculate', 'Neu berechnen')}
        </Button>
      </div>

      <p style={{ margin: '8px 0 12px', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
        {tr(
          'Gerçek OSM Türkiye tır parkı/dinlenme tesisi kataloğu (895 tesis, 71 il, ODbL-1.0) kullanılır. Canlı park doluluğu Türkiye genelinde UNAVAILABLE’dır. Öneriler hukuki tavsiye veya yer garantisi değildir.',
          'Uses real OSM Türkiye truck parking & rest catalog (895 facilities, 71 provinces, ODbL-1.0). Live occupancy is UNAVAILABLE nationwide. Recommendations are not legal advice or parking guarantees.',
          'Nutzt den echten OSM-Türkei-Katalog (895 Anlagen, 71 Provinzen, ODbL-1.0). Live-Belegung ist landesweit UNAVAILABLE. Keine Rechtsberatung oder Parkgarantie.',
        )}
      </p>

      <div className="finance-fields" style={{ marginBottom: '12px' }}>
        <FormField label={tr('Uygulanabilir kural seti', 'Applicable ruleset', 'Regelwerk')}>
          <select
            aria-label={tr('Uygulanabilir kural seti', 'Applicable ruleset', 'Regelwerk')}
            value={regime}
            onChange={e => onRegimeChange?.(e.target.value as DriverRuleRegime)}
          >
            <option value="TR_KTY_M98">TR KTY Md. 98 (Yurt içi · 9s/gün tavan)</option>
            <option value="AETR">UNECE AETR (Uluslararası)</option>
            <option value="EU_561_2006">AB (EC) 561/2006 (Referans)</option>
          </select>
        </FormField>
        {onDepartureChange && (
          <FormField label={tr('Kalkış zamanı (UTC)', 'Departure (UTC)', 'Abfahrt (UTC)')}>
            <input
              type="datetime-local"
              value={departureAtUtc.slice(0, 16)}
              onChange={e => e.target.value && onDepartureChange(`${e.target.value}:00Z`)}
            />
          </FormField>
        )}
        <FormField label={tr('Maks. yol sapması (km)', 'Max road detour (km)', 'Max. Umweg (km)')}>
          <input
            type="number"
            min={1}
            max={80}
            value={maxDetourKm}
            onChange={e => setMaxDetourKm(e.target.value)}
          />
        </FormField>
        <label className="route-checkbox" style={{ alignSelf: 'end', paddingBottom: '6px' }}>
          <input
            type="checkbox"
            checked={historyKnown}
            onChange={e => onHistoryKnownChange?.(e.target.checked)}
          />
          <span>{tr('Takograf geçmişi doğrulandı', 'Tachograph history verified', 'Tachografenhistorie verifiziert')}</span>
        </label>
        <label className="route-checkbox" style={{ alignSelf: 'end', paddingBottom: '6px' }}>
          <input
            type="checkbox"
            checked={onlyVerifiedHgv}
            onChange={e => setOnlyVerifiedHgv(e.target.checked)}
          />
          <span>{tr('Yalnızca HGV doğrulanmış OSM', 'Only HGV-verified OSM', 'Nur HGV-verifiziert (OSM)')}</span>
        </label>
      </div>

      {historyKnown && (
        <div className="finance-fields" style={{ marginBottom: '12px' }}>
          <FormField label={tr('Son moladan sürüş (dk)', 'Since last break (min)', 'Seit Pause (Min)')}>
            <input type="number" min={0} max={270} value={sinceBreakMin} onChange={e => setSinceBreakMin(e.target.value)} />
          </FormField>
          <FormField label={tr('Günlük kullanılan (dk)', 'Daily used (min)', 'Tageslenkzeit (Min)')}>
            <input
              type="number"
              min={0}
              max={600}
              value={dailyUsedMinutes}
              onChange={e => onDailyUsedChange?.(Math.max(0, Math.min(600, Number(e.target.value) || 0)))}
            />
          </FormField>
          <FormField label={tr('Haftalık kullanılan (dk)', 'Weekly used (min)', 'Wochenlenkzeit (Min)')}>
            <input type="number" min={0} max={3360} value={weeklyUsedMin} onChange={e => setWeeklyUsedMin(e.target.value)} />
          </FormField>
          <FormField label={tr('Azaltılmış günlük dinlenme', 'Reduced daily rests used', 'Verkürzte Tagesruhe')}>
            <input type="number" min={0} max={3} value={reducedRestsUsed} onChange={e => setReducedRestsUsed(e.target.value)} />
          </FormField>
          <FormField label={tr('Son haftalık dinlenmeden saat', 'Hours since weekly rest', 'Std. seit Wochenruhe')}>
            <input type="number" min={0} max={168} value={hoursSinceWeeklyRest} onChange={e => setHoursSinceWeeklyRest(e.target.value)} />
          </FormField>
          <label className="route-checkbox" style={{ alignSelf: 'end', paddingBottom: '6px' }}>
            <input type="checkbox" checked={fortnightlyKnown} onChange={e => setFortnightlyKnown(e.target.checked)} />
            <span>{tr('2 haftalık geçmiş biliniyor', 'Fortnightly known', '14-Tage bekannt')}</span>
          </label>
          {fortnightlyKnown && (
            <FormField label={tr('2 haftalık sürüş (dk)', 'Fortnightly used (min)', '14-Tage-Lenkzeit (Min)')}>
              <input type="number" min={0} max={5400} value={fortnightlyUsedMin} onChange={e => setFortnightlyUsedMin(e.target.value)} />
            </FormField>
          )}
          <label className="route-checkbox" style={{ alignSelf: 'end', paddingBottom: '6px' }}>
            <input type="checkbox" checked={allowSplitBreak} onChange={e => setAllowSplitBreak(e.target.checked)} />
            <span>{tr('Bölünmüş mola (15+30 dk)', 'Split break (15+30m)', 'Geteilte Pause (15+30m)')}</span>
          </label>
          <label className="route-checkbox" style={{ alignSelf: 'end', paddingBottom: '6px' }}>
            <input type="checkbox" checked={multiManning} onChange={e => setMultiManning(e.target.checked)} />
            <span>{tr('Çift sürücü', 'Multi-manning', 'Zweifahrerbetrieb')}</span>
          </label>
        </div>
      )}

      {error && (
        <div role="alert" style={{ padding: '8px 12px', borderRadius: '6px', background: 'rgba(220,38,38,0.1)', color: '#991b1b', fontSize: '0.85rem' }}>
          {error}
        </div>
      )}

      {plan && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '8px' }}>
            <div style={{ padding: '8px 10px', border: '1px solid var(--border)', borderRadius: '6px' }}>
              <small style={{ color: 'var(--text-secondary)' }}>{tr('Durum', 'Status', 'Status')}</small>
              <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: '4px', marginTop: '2px', fontSize: '0.85rem' }}>
                {plan.planStatus === 'NON_COMPLIANT_MANUAL_OVERRIDE' || plan.planStatus === 'NON_COMPLIANT_WINDOW' ? (
                  <ShieldAlert size={14} color="#dc2626" aria-hidden="true" />
                ) : plan.planStatus === 'UNVERIFIED_MISSING_DRIVER_HISTORY' ? (
                  <AlertTriangle size={14} color="#d97706" aria-hidden="true" />
                ) : (
                  <CheckCircle2 size={14} color="#0b7a58" aria-hidden="true" />
                )}
                {plan.planStatus}
              </div>
            </div>
            <div style={{ padding: '8px 10px', border: '1px solid var(--border)', borderRadius: '6px' }}>
              <small style={{ color: 'var(--text-secondary)' }}>{tr('Toplam yolculuk & ETA', 'Total journey & ETA', 'Gesamtdauer & ETA')}</small>
              <div style={{ fontWeight: 600, marginTop: '2px', fontSize: '0.85rem' }}>
                <Clock size={12} style={{ verticalAlign: 'middle', marginRight: '4px' }} aria-hidden="true" />
                {Math.floor(plan.economics.totalJourneyMinutes / 60)}s {plan.economics.totalJourneyMinutes % 60}dk
                {' · '}
                {new Date(plan.estimatedArrivalUtc).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' })} TSİ
              </div>
            </div>
            <div style={{ padding: '8px 10px', border: '1px solid var(--border)', borderRadius: '6px' }}>
              <small style={{ color: 'var(--text-secondary)' }}>{tr('Kalan sürüş (Mola / Gün)', 'Remaining drive (Break / Day)', 'Restlenkzeit (Pause / Tag)')}</small>
              <div style={{ fontWeight: 600, marginTop: '2px', fontSize: '0.85rem' }}>
                {plan.remainingDriving.beforeNextBreakMinutes} dk / {plan.remainingDriving.dailyMinutes} dk
              </div>
            </div>
            <div style={{ padding: '8px 10px', border: '1px solid var(--border)', borderRadius: '6px' }}>
              <small style={{ color: 'var(--text-secondary)' }}>{tr('CPIE mola & sapma etkisi', 'CPIE rest & detour impact', 'CPIE-Ruhe/Umweg')}</small>
              <div style={{ fontWeight: 600, marginTop: '2px', fontSize: '0.85rem' }}>
                {isViewer
                  ? tr('Gizli (VIEWER)', 'Restricted (VIEWER)', 'Eingeschränkt')
                  : plan.economics.adjustedCpieScope === 'FULL' && plan.economics.adjustedCpieTotalTry !== null
                    ? `${plan.economics.adjustedCpieTotalTry.toFixed(2)} TRY (FULL)`
                    : plan.economics.knownSubtotalTry !== null
                      ? `${plan.economics.knownSubtotalTry.toFixed(2)} TRY (${plan.economics.adjustedCpieScope})`
                      : tr('Bilinmiyor (UNAVAILABLE)', 'Unknown (UNAVAILABLE)', 'Unbekannt')}
                <span style={{ display: 'block', fontSize: '0.72rem', fontWeight: 400, color: 'var(--text-secondary)' }}>
                  {plan.economics.duplicateRestTimePrevented
                    ? tr('Çift dinlenme sayımı önlendi · Park ücreti: Bilinmiyor', 'Duplicate rest prevented · Parking fee: Unknown', 'Doppelzählung verhindert')
                    : tr('Park ücreti: Bilinmiyor (0 sayılmaz)', 'Parking fee: Unknown', 'Parkgebühr: Unbekannt')}
                </span>
              </div>
            </div>
          </div>

          {plan.scheduledStops.length === 0 ? (
            <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', padding: '6px 0' }}>
              {tr(
                'Seçilen sürücü geçmişi ve rota süresi kapsamında ek zorunlu mola gerekmiyor. (Geçmiş doğrulanmadıysa uyum garantisi verilmez.)',
                'No mandatory break required for the current inputs. (No compliance guarantee without verified history.)',
                'Keine Pflichtpause für die aktuellen Eingaben erforderlich.',
              )}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {plan.scheduledStops.map((stop, idx) => (
                <div
                  key={stop.event.eventId}
                  style={{
                    border: stop.complianceWarnings.length > 0 ? '1px solid #d97706' : '1px solid var(--border)',
                    borderRadius: '8px',
                    padding: '10px 12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                    <strong>
                      #{idx + 1} · {stop.event.kind} ({stop.event.durationMinutes} dk) · km {stop.routeKmAtStop}
                      {stop.triggeredByDetourReplan && (
                        <span style={{ marginLeft: '6px', fontSize: '0.72rem', color: '#b45309' }}>[Sapma yeniden planı]</span>
                      )}
                    </strong>
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                      {stop.reachabilityStatus} · {stop.event.localStartIso} ({stop.event.localTimeZone}) · {stop.event.legalReference}
                    </span>
                  </div>

                  {stop.recommendedStop ? (
                    renderFacilityMeta(stop.recommendedStop)
                  ) : (
                    <div style={{ fontSize: '0.82rem', color: '#b45309' }}>
                      {tr(
                        'Bu koridor ve filtreler içinde uygun OSM tesisi bulunamadı.',
                        'No matching OSM facility found in this corridor.',
                        'Keine passende OSM-Anlage im Korridor gefunden.',
                      )}
                    </div>
                  )}

                  {stop.complianceWarnings.length > 0 && (
                    <div style={{ fontSize: '0.78rem', color: '#b45309' }}>
                      <strong>{tr('Uyarılar:', 'Warnings:', 'Warnungen:')}</strong> {stop.complianceWarnings.join(', ')}
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginTop: '4px' }}>
                    <label style={{ fontSize: '0.78rem' }}>
                      {tr('Manuel süre (dk): ', 'Manual min: ', 'Manuell (Min): ')}
                      <input
                        type="number"
                        min={0}
                        max={2880}
                        style={{ width: '74px' }}
                        defaultValue={stop.event.durationMinutes}
                        onBlur={e => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v) && v !== stop.event.durationMinutes) {
                            applyManualOverride(stop.event.eventId, { overrideDurationMin: Math.round(v) });
                          }
                        }}
                      />
                    </label>
                    <label style={{ fontSize: '0.78rem' }}>
                      {tr('Kaydırma (dk): ', 'Shift (min): ', 'Verschieben (Min): ')}
                      <input
                        type="number"
                        min={-180}
                        max={360}
                        style={{ width: '74px' }}
                        defaultValue={0}
                        onBlur={e => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v) && v !== 0) {
                            applyManualOverride(stop.event.eventId, { overrideStartOffsetMin: Math.round(v) });
                          }
                        }}
                      />
                    </label>
                    {stop.manualOverrideApplied && (
                      <Button type="button" className="secondary" onClick={() => clearOverride(stop.event.eventId)}>
                        {tr('Manuel değişikliği sıfırla', 'Reset override', 'Zurücksetzen')}
                      </Button>
                    )}
                  </div>

                  {stop.alternativeStops.length > 0 && (
                    <details style={{ fontSize: '0.8rem' }}>
                      <summary style={{ cursor: 'pointer' }}>
                        {tr(`Alternatif tesisler (${stop.alternativeStops.length})`, `Alternative stops (${stop.alternativeStops.length})`, `Alternativen (${stop.alternativeStops.length})`)}
                      </summary>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '6px' }}>
                        {stop.alternativeStops.map(alt => (
                          <div
                            key={alt.facilityId}
                            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', paddingTop: '4px', borderTop: '1px dashed var(--border)' }}
                          >
                            {renderFacilityMeta(alt)}
                            <Button
                              type="button"
                              className="secondary"
                              onClick={() => applyManualOverride(stop.event.eventId, { facilityId: alt.facilityId })}
                            >
                              {tr('Bu tesisi seç', 'Select stop', 'Wählen')}
                            </Button>
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                </div>
              ))}
            </div>
          )}

          {plan.warnings.length > 0 && (
            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
              <strong>{tr('Sistem uyarıları:', 'System notices:', 'Hinweise:')}</strong> {plan.warnings.join(' · ')}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
