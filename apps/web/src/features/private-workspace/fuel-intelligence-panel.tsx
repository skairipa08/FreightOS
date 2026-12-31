'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  fuelPlanResponseSchema,
  fuelReconcileResponseSchema,
  type FuelPlanResponse,
  type FuelReconcileResponse,
  type RouteAlternative,
  type SmartRestPlanResponse,
  type SmartRestVehicleRestrictions,
} from '@freightos/contracts';
import { AlertTriangle, CheckCircle2, Fuel, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { FreightOSMapWaypoint } from '@/components/map/FreightOSMap';
import { useRoutingCopy } from './routing-copy';

export function FuelIntelligencePanel({
  alternative,
  departureAtUtc,
  smartRestPlan,
  vehicle,
  payloadKg,
  demo,
  isViewer,
  organizationId,
  avoidTolls,
  avoidFerry,
  onFuelStopsChange,
}: {
  alternative: RouteAlternative;
  departureAtUtc: string;
  smartRestPlan?: SmartRestPlanResponse | null;
  vehicle?: SmartRestVehicleRestrictions;
  payloadKg?: number;
  demo?: boolean;
  isViewer?: boolean;
  organizationId?: string;
  avoidTolls?: boolean;
  avoidFerry?: boolean;
  onFuelStopsChange?: (waypoints: FreightOSMapWaypoint[]) => void;
}) {
  const { tr } = useRoutingCopy();
  const [tankCap, setTankCap] = useState('1000');
  const [currentFuel, setCurrentFuel] = useState('220');
  const [reserveFuel, setReserveFuel] = useState('80');
  const [baseCons, setBaseCons] = useState('31.5');
  const [baselinePrice, setBaselinePrice] = useState('');
  const [manualPrice, setManualPrice] = useState('');
  const [driverCostHr, setDriverCostHr] = useState('');
  const [vehicleOpKm, setVehicleOpKm] = useState('');
  const [onlyVerifiedHgv, setOnlyVerifiedHgv] = useState(false);

  const [plan, setPlan] = useState<FuelPlanResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Reconciliation inputs
  const [actualLitres, setActualLitres] = useState('');
  const [actualAmountTry, setActualAmountTry] = useState('');
  const [receiptRef, setReceiptRef] = useState('');
  const [reconcileResult, setReconcileResult] = useState<FuelReconcileResponse | null>(null);
  const [reconciling, setReconciling] = useState(false);

  const validLegs = useMemo(
    () =>
      alternative.legs
        .map(leg => {
          const coords = (leg.geometry ?? []).filter(
            (c): c is [number, number] =>
              Array.isArray(c) && c.length >= 2 && Number.isFinite(c[0]) && Number.isFinite(c[1]),
          );
          if (coords.length < 2) return null;
          return {
            legId: leg.legId,
            countryCode: leg.origin.countryCode || 'TR',
            distanceKm: leg.distanceKm,
            drivingMinutes: leg.drivingMinutes,
            trafficDelayMinutes: leg.durationBreakdown?.trafficDelayMinutes ?? 0,
            waitMinutes: leg.durationBreakdown?.waitMinutes ?? 0,
            geometry: coords,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null),
    [alternative.legs],
  );

  const runFuelPlan = useCallback(async () => {
    if (validLegs.length === 0) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError(null);

    const restStops = (smartRestPlan?.scheduledStops ?? [])
      .map(s => {
        const fac = s.recommendedStop;
        if (!fac) return null;
        return {
          eventId: s.event.eventId,
          routeKmAtStop: s.routeKmAtStop,
          lat: fac.lat,
          lng: fac.lng,
          durationMinutes: s.event.durationMinutes,
          facilityId: fac.facilityId,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const observations = !isViewer && manualPrice.trim() && Number(manualPrice) > 0
      ? [
          {
            provincePlateCode: 34,
            priceTryPerLitre: Number(manualPrice).toFixed(2),
            sourceKind: 'MANUAL_USER' as const,
            sourceLabel: 'Manuel kullanıcı girişi',
            observedAtIso: departureAtUtc,
            taxBasis: 'KDV_INCLUSIVE' as const,
          },
        ]
      : [];

    const payload = {
      departureAtUtc,
      legs: validLegs,
      vehicle,
      consumption: {
        baseLPer100Km: Number(baseCons) > 0 ? Number(baseCons) : null,
        consumptionSource: 'VEHICLE_SPEC' as const,
        payloadKg: payloadKg ?? 0,
      },
      tank: {
        tankCapacityLitres: Math.max(100, Number(tankCap) || 1000),
        currentFuelLitres: Math.max(0, Number(currentFuel) || 0),
        reserveFuelLitres: Math.max(0, Number(reserveFuel) || 60),
      },
      priceObservations: observations,
      baselinePriceTryPerLitre: !isViewer && baselinePrice.trim() && Number(baselinePrice) > 0
        ? Number(baselinePrice).toFixed(2)
        : null,
      maxPriceAgeDays: 7,
      driverCostPerHourTry: !isViewer && driverCostHr.trim() && Number(driverCostHr) >= 0
        ? Number(driverCostHr)
        : null,
      vehicleOperatingCostPerKmTry: !isViewer && vehicleOpKm.trim() && Number(vehicleOpKm) >= 0
        ? Number(vehicleOpKm)
        : null,
      maxDetourKm: 15,
      onlyVerifiedHgvAccess: onlyVerifiedHgv,
      restStops,
      measureRoadDetours: true,
      maxStops: 5,
      avoidTolls: Boolean(avoidTolls),
      avoidFerry: Boolean(avoidFerry),
      routeObjectives: ['FASTEST'],
      redactFinancials: Boolean(isViewer),
    };

    try {
      const endpoint = demo ? '/api/fuel-intelligence' : '/api/v1/routing/fuel-plan';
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
      const parsed = fuelPlanResponseSchema.parse(await res.json());
      setPlan(parsed);
    } catch (e) {
      if ((e as { name?: string })?.name === 'AbortError') return;
      setError((e as Error).message || tr('Yakıt planı hesaplanamadı.', 'Fuel plan failed.', 'Kraftstoffplan fehlgeschlagen.'));
    } finally {
      setLoading(false);
    }
  }, [
    validLegs,
    departureAtUtc,
    smartRestPlan,
    vehicle,
    baseCons,
    payloadKg,
    tankCap,
    currentFuel,
    reserveFuel,
    manualPrice,
    baselinePrice,
    driverCostHr,
    vehicleOpKm,
    onlyVerifiedHgv,
    avoidTolls,
    avoidFerry,
    isViewer,
    demo,
    organizationId,
    tr,
  ]);

  useEffect(() => {
    if (!onFuelStopsChange) return;
    if (!plan) {
      onFuelStopsChange([]);
      return;
    }
    const markers: FreightOSMapWaypoint[] = plan.stops.map(s => ({
      id: `fuel-${s.stationId}-${s.sequence}`,
      label: `Yakıt Durağı #${s.sequence}: ${s.name}`,
      coord: [s.lng, s.lat],
      kind: 'fuel_recommended',
      detail: `${s.fillLitres} L · HGV: ${s.hgvAccess} · Fiyat: ${s.priceTryPerLitre ? `${s.priceTryPerLitre} TRY/L` : 'UNAVAILABLE'}${s.combinedWithRestEventId ? ' · Mola ile birleşik' : ''}`,
    }));
    onFuelStopsChange(markers);
  }, [plan, onFuelStopsChange]);

  const runReconcile = async () => {
    if (isViewer || !actualLitres.trim() || !actualAmountTry.trim()) return;
    setReconciling(true);
    setError(null);
    try {
      const endpoint = demo ? '/api/fuel-intelligence' : '/api/v1/routing/fuel-reconcile';
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (!demo && organizationId) headers['X-Organization-Id'] = organizationId;
      const body = {
        ...(demo ? { mode: 'reconcile' } : {}),
        plannedLitres: plan ? plan.totalPlannedFillLitres.toFixed(3) : null,
        plannedTotalTry: plan?.totalPlannedFuelSpendTry ?? null,
        actualEntries: [
          {
            litres: Number(actualLitres).toFixed(3),
            totalAmountTry: Number(actualAmountTry).toFixed(2),
            receiptRef: receiptRef.trim() || undefined,
            occurredAtIso: new Date().toISOString(),
          },
        ],
      };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        credentials: 'include',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const parsed = fuelReconcileResponseSchema.parse(await res.json());
      setReconcileResult(parsed);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setReconciling(false);
    }
  };

  return (
    <section
      className="private-panel"
      data-testid="fuel-intelligence-panel"
      style={{ marginTop: '16px' }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginBottom: '10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Fuel size={18} color="#0f766e" aria-hidden="true" />
          <h3 style={{ margin: 0, fontSize: '1rem' }}>
            {tr(
              'Türkiye Yakıt Zekâsı ve İkmal Planlayıcı (FUEL-INTELLIGENCE-01)',
              'Türkiye Fuel Intelligence & Refuel Planner',
              'Türkei-Kraftstoffintelligenz & Tankplan',
            )}
          </h3>
        </div>
        <Button type="button" onClick={() => void runFuelPlan()} disabled={loading || validLegs.length === 0}>
          <RefreshCw size={14} aria-hidden="true" />
          {loading
            ? tr('Hesaplanıyor…', 'Computing…', 'Berechnung…')
            : tr('Yakıt Planı Hesapla', 'Compute Fuel Plan', 'Tankplan berechnen')}
        </Button>
      </div>

      <p style={{ margin: '0 0 10px', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
        {tr(
          '1.200 gerçek OSM akaryakıt istasyonu (81 il, ODbL-1.0). Pompa fiyatları ve HGV erişimi doğrulanmış veri yoksa UNAVAILABLE/UNKNOWN olarak gösterilir; sahte tasarruf veya tüketim kesinliği üretilmez.',
          '1,200 real OSM fuel stations (81 provinces, ODbL-1.0). Pump prices and HGV access remain UNAVAILABLE/UNKNOWN without verified data.',
          '1.200 echte OSM-Tankstellen (81 Provinzen, ODbL-1.0). Keine erfundenen Preise oder Ersparnisse.',
        )}
      </p>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px', marginBottom: '12px' }}>
        <label style={{ fontSize: '0.78rem' }}>
          {tr('Depo Kapasitesi (L)', 'Tank (L)', 'Tank (L)')}
          <input type="number" min={50} max={2500} value={tankCap} onChange={e => setTankCap(e.target.value)} />
        </label>
        <label style={{ fontSize: '0.78rem' }}>
          {tr('Mevcut Yakıt (L)', 'Current (L)', 'Aktuell (L)')}
          <input type="number" min={0} max={2500} value={currentFuel} onChange={e => setCurrentFuel(e.target.value)} />
        </label>
        <label style={{ fontSize: '0.78rem' }}>
          {tr('Rezerv Eşiği (L)', 'Reserve (L)', 'Reserve (L)')}
          <input type="number" min={0} max={500} value={reserveFuel} onChange={e => setReserveFuel(e.target.value)} />
        </label>
        <label style={{ fontSize: '0.78rem' }}>
          {tr('Baz Tüketim (L/100km)', 'Base L/100km', 'Basis L/100km')}
          <input type="number" step="0.1" min={5} max={100} value={baseCons} onChange={e => setBaseCons(e.target.value)} />
        </label>
        {!isViewer && (
          <>
            <label style={{ fontSize: '0.78rem' }}>
              {tr('Referans Fiyat (TRY/L)', 'Baseline TRY/L', 'Referenz TRY/L')}
              <input type="number" step="0.01" placeholder="opsiyonel" value={baselinePrice} onChange={e => setBaselinePrice(e.target.value)} />
            </label>
            <label style={{ fontSize: '0.78rem' }}>
              {tr('Manuel İst./İl Fiyatı (TRY/L)', 'Manual TRY/L', 'Manuell TRY/L')}
              <input type="number" step="0.01" placeholder="opsiyonel" value={manualPrice} onChange={e => setManualPrice(e.target.value)} />
            </label>
            <label style={{ fontSize: '0.78rem' }}>
              {tr('Sürücü Maliyeti (TRY/s)', 'Driver TRY/h', 'Fahrer TRY/Std')}
              <input type="number" step="1" placeholder="opsiyonel" value={driverCostHr} onChange={e => setDriverCostHr(e.target.value)} />
            </label>
            <label style={{ fontSize: '0.78rem' }}>
              {tr('Araç İşletme (TRY/km)', 'Vehicle TRY/km', 'Fzg. TRY/km')}
              <input type="number" step="0.1" placeholder="opsiyonel" value={vehicleOpKm} onChange={e => setVehicleOpKm(e.target.value)} />
            </label>
          </>
        )}
      </div>

      <label style={{ fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '6px', marginBottom: '10px' }}>
        <input type="checkbox" checked={onlyVerifiedHgv} onChange={e => setOnlyVerifiedHgv(e.target.checked)} />
        {tr('Yalnızca OSM HGV erişimi doğrulanmış istasyonlar', 'Only verified HGV-access stations', 'Nur verifizierte HGV-Tankstellen')}
      </label>

      {error && (
        <div role="alert" style={{ color: '#b91c1c', fontSize: '0.82rem', marginBottom: '10px' }}>
          {error}
        </div>
      )}

      {plan && (
        <div data-testid="fuel-plan-results">
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', fontSize: '0.82rem', marginBottom: '10px', padding: '8px 10px', border: '1px solid var(--border)', borderRadius: '6px' }}>
            <span><strong>{tr('Efektif tüketim:', 'Effective:', 'Effektiv:')}</strong> {plan.consumption.effectiveLPer100Km ?? 'UNAVAILABLE'} L/100km <small>(doğruluk garanti değil)</small></span>
            <span><strong>{tr('Başlangıç menzili:', 'Initial range:', 'Reichweite:')}</strong> {plan.tankSummary.initialRangeKm ?? '—'} km</span>
            <span><strong>{tr('Tahmini sefer tüketimi:', 'Trip consumption:', 'Fahrtverbrauch:')}</strong> {plan.tankSummary.estimatedTripConsumptionLitres ?? '—'} L</span>
            <span><strong>{tr('Varış yakıtı:', 'Arrival fuel:', 'Restkraftstoff:')}</strong> {plan.tankSummary.finalFuelLitres ?? '—'} L</span>
            <span><strong>{tr('Tasarruf durumu:', 'Savings:', 'Ersparnis:')}</strong> {plan.savingsStatus}</span>
            <span><strong>{tr('Sapma ağ geçidi:', 'Detour GW:', 'Umweg-GW:')}</strong> {plan.detourGatewayStatus}</span>
          </div>

          {plan.stops.length === 0 ? (
            <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              {plan.tankSummary.reachesDestinationWithReserve
                ? tr('Mevcut depo rezervin üzerinde varışa ulaşıyor; zorunlu yakıt durağı gerekmiyor.', 'Current tank reaches destination above reserve; no mandatory fuel stop needed.', 'Kein Pflicht-Tankstopp erforderlich.')
                : tr('Uygun yakıt istasyonu bulunamadı veya tüketim verisi eksik.', 'No suitable station found or consumption unavailable.', 'Keine passende Tankstelle gefunden.')}
            </p>
          ) : (
            <div className="route-table-scroll">
              <table className="route-data-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>{tr('İstasyon / İl', 'Station / Province', 'Station / Provinz')}</th>
                    <th>{tr('HGV / Yakıt', 'HGV / Fuel', 'HGV / Kraftstoff')}</th>
                    <th>{tr('km / İkmal', 'km / Fill', 'km / Menge')}</th>
                    <th>{tr('Sapma', 'Detour', 'Umweg')}</th>
                    <th>{tr('Fiyat / Tazelik', 'Price / Freshness', 'Preis / Aktualität')}</th>
                    <th>{tr('Net Tasarruf', 'Net Saving', 'Nettoersparnis')}</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.stops.map(s => (
                    <tr key={`${s.stationId}-${s.sequence}`}>
                      <td>{s.sequence}</td>
                      <td>
                        <strong>{s.name}</strong>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                          {s.provinceName} {s.combinedWithRestEventId ? `· Mola birleşik (${s.combinedWithRestEventId})` : ''}
                        </div>
                      </td>
                      <td>
                        {s.hgvAccess}
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                          {s.verifiedFuelTypes.join(', ') || 'UNVERIFIED'}
                        </div>
                      </td>
                      <td>
                        km {s.routeKmAtStop} · <strong>{s.fillLitres} L</strong>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                          {s.fuelBeforeArrivalLitres} → {s.fuelAfterDepartureLitres} L
                        </div>
                      </td>
                      <td>
                        {s.detour.source === 'VALHALLA_ROAD' && s.detour.detourKm !== null
                          ? `+${s.detour.detourKm} km / +${s.detour.detourMinutes} dk`
                          : 'UNAVAILABLE'}
                      </td>
                      <td>
                        {isViewer ? '—' : s.priceTryPerLitre ? `${s.priceTryPerLitre} TRY/L` : 'UNAVAILABLE'}
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                          {s.priceFreshness} ({s.priceSourceKind})
                        </div>
                      </td>
                      <td>
                        {isViewer ? '—' : s.netSavingTry !== null ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                            {s.netSavingStatus === 'VERIFIED_SAVING'
                              ? <CheckCircle2 size={12} color="#0b7a58" aria-hidden="true" />
                              : <AlertTriangle size={12} color="#d97706" aria-hidden="true" />}
                            {s.netSavingTry} TRY
                          </span>
                        ) : (
                          s.netSavingStatus
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {plan.warnings.length > 0 && (
            <p style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginTop: '8px' }}>
              <strong>{tr('Uyarılar:', 'Warnings:', 'Hinweise:')}</strong> {plan.warnings.join(' · ')}
            </p>
          )}
        </div>
      )}

      {!isViewer && (
        <div style={{ marginTop: '12px', paddingTop: '10px', borderTop: '1px solid var(--border)' }}>
          <strong style={{ fontSize: '0.84rem', display: 'block', marginBottom: '6px' }}>
            {tr('Planlanan / Gerçekleşen Yakıt Gideri Mutabakatı', 'Planned vs Actual Fuel Reconciliation', 'Kraftstoff-Abgleich')}
          </strong>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'end' }}>
            <label style={{ fontSize: '0.78rem' }}>
              {tr('Gerçekleşen Litre', 'Actual L', 'Ist L')}
              <input type="number" step="0.01" value={actualLitres} onChange={e => setActualLitres(e.target.value)} style={{ width: '110px' }} />
            </label>
            <label style={{ fontSize: '0.78rem' }}>
              {tr('Fiş Tutarı (TRY)', 'Receipt TRY', 'Beleg TRY')}
              <input type="number" step="0.01" value={actualAmountTry} onChange={e => setActualAmountTry(e.target.value)} style={{ width: '130px' }} />
            </label>
            <label style={{ fontSize: '0.78rem' }}>
              {tr('Fiş No', 'Receipt Ref', 'Beleg-Nr.')}
              <input type="text" value={receiptRef} onChange={e => setReceiptRef(e.target.value)} style={{ width: '120px' }} />
            </label>
            <Button type="button" className="secondary" onClick={() => void runReconcile()} disabled={reconciling || !actualLitres || !actualAmountTry}>
              {tr('Mutabık Kıl', 'Reconcile', 'Abgleichen')}
            </Button>
          </div>
          {reconcileResult && (
            <p style={{ fontSize: '0.8rem', marginTop: '6px' }} data-testid="fuel-reconcile-result">
              <strong>{reconcileResult.reconciliationStatus}</strong> · {reconcileResult.actualLitres} L / {reconcileResult.actualTotalTry} TRY
              {reconcileResult.effectivePriceTryPerLitre ? ` (${reconcileResult.effectivePriceTryPerLitre} TRY/L)` : ''}
              {reconcileResult.varianceTry !== null ? ` · Fark: ${reconcileResult.varianceTry} TRY (${reconcileResult.variancePct ?? '—'}%)` : ''}
            </p>
          )}
        </div>
      )}

      {!isViewer && (
        <div className="private-actions" style={{ marginTop: '10px', flexWrap: 'wrap' }}>
          <Link
            href={demo ? '/app/cpie' : `/private-workspace?view=finance&organization=${encodeURIComponent(organizationId ?? '')}`}
            className="secondary button"
          >
            {tr('Finans ve Yakıt Mutabakatı', 'Finance & Fuel Ledger', 'Finanzen')}
          </Link>
          <Link
            href={demo ? '/app/fleet' : `/private-workspace?view=fleet&organization=${encodeURIComponent(organizationId ?? '')}`}
            className="secondary button"
          >
            {tr('Filo / Depo Kapasiteleri', 'Fleet / Tank Specs', 'Flotte')}
          </Link>
        </div>
      )}
    </section>
  );
}
