'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  financeCurrency,
  geocodeResponseSchema,
  providerStatusResponseSchema,
  routeCalculateResponseSchema,
  routeReturnCompareResponseSchema,
  type GeocodeResponse,
  type RouteCalculateRequest,
  type RouteCalculateResponse,
  type RouteReturnCompareResponse,
  type RoutingLocationInput,
} from '@freightos/contracts';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Calculator,
  CheckCircle2,
  MapPin,
  Plus,
  Route,
  Save,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { PageHeader } from '@/components/shell/app-shell';
import type { QuotePrefill } from './finance-calculator';
import { useOperationsApi } from './operations-api';
import { OperationResult, type OperationContext } from './operations-ui';
import type { DriverRuleRegime, SmartRestPlanResponse } from '@freightos/contracts';
import type { FreightOSMapWaypoint } from '@/components/map/FreightOSMap';
import { TomtomComparison } from './tomtom-comparison';
import { SmartRestPanel } from './smart-rest-panel';
import { RouteEconomicsPanel } from './route-economics-panel';
import { FuelIntelligencePanel } from './fuel-intelligence-panel';
import { RouteMap } from './route-map';
import { useRoutingCopy } from './routing-copy';
import { useWorkspaceRequest } from './workspace-request';
import { ROUTING_DEMO_PRESETS } from '../demo-workspace/routing-presets';

interface WaypointDraft {
  id: string;
  city: string;
  country: string;
  stopKind: 'LOAD' | 'UNLOAD' | 'BORDER' | 'CUSTOMS' | 'WAYPOINT';
  payloadDeltaKg: string;
  dwellMinutes: string;
}

export function RoutingWorkspace({
  organization,
  userId,
  demo,
  onTransferToFinance,
}: OperationContext & {
  onTransferToFinance?: (prefill: QuotePrefill) => void;
}) {
  const request = useWorkspaceRequest();
  const { operationApi } = useOperationsApi();
  const { tr, locale, enumText } = useRoutingCopy();
  const orgId = organization.id;
  const isViewer = organization.role === 'VIEWER';
  const key = ['private', userId, 'routing', orgId];

  const providersQuery = useQuery({
    queryKey: [...key, 'providers'],
    queryFn: ({ signal }) => request('/routing/providers', providerStatusResponseSchema, { organizationId: orgId, signal }),
  });
  const vehiclesQuery = useQuery({
    queryKey: [...key, 'vehicles'],
    queryFn: ({ signal }) => operationApi.vehicles(orgId, { limit: 50 }, signal),
  });
  const driversQuery = useQuery({
    queryKey: [...key, 'drivers'],
    queryFn: ({ signal }) => operationApi.drivers(orgId, { limit: 50 }, signal),
  });

  const motorVehicles = useMemo(
    () => (vehiclesQuery.data?.items ?? []).filter(v => v.type !== 'TRAILER' && !v.archivedAt),
    [vehiclesQuery.data],
  );
  const trailers = useMemo(
    () => (vehiclesQuery.data?.items ?? []).filter(v => v.type === 'TRAILER' && !v.archivedAt),
    [vehiclesQuery.data],
  );
  const drivers = useMemo(
    () => (driversQuery.data?.items ?? []).filter(d => !d.archivedAt),
    [driversQuery.data],
  );

  const [selectedVehicleId, setSelectedVehicleId] = useState('');
  const [selectedTrailerId, setSelectedTrailerId] = useState<string>();
  const [selectedDriverId, setSelectedDriverId] = useState('');
  const [payloadKg, setPayloadKg] = useState(demo ? '18000' : '');
  const [departureDate, setDepartureDate] = useState(demo ? '2026-12-15T08:00' : '');
  const [currency, setCurrency] = useState<'EUR' | 'TRY' | 'USD' | 'GBP'>('EUR');
  const [revenue, setRevenue] = useState(demo ? '2400.00' : '');

  const [startCity, setStartCity] = useState('');
  const [startCountry, setStartCountry] = useState('');
  const [pickupCity, setPickupCity] = useState(demo ? 'İstanbul' : '');
  const [pickupCountry, setPickupCountry] = useState(demo ? 'TR' : '');
  const [pickupAddress, setPickupAddress] = useState(demo ? 'Tuzla OSB Lojistik Merkezi' : '');
  const [deliveryCity, setDeliveryCity] = useState(demo ? 'Bursa' : '');
  const [deliveryCountry, setDeliveryCountry] = useState(demo ? 'TR' : '');
  const [deliveryAddress, setDeliveryAddress] = useState(demo ? 'DOSAB Depo 2' : '');

  const [selectedPickupCandidateId, setSelectedPickupCandidateId] = useState<string | undefined>();
  const [selectedDeliveryCandidateId, setSelectedDeliveryCandidateId] = useState<string | undefined>();
  const [avoidTolls, setAvoidTolls] = useState(false);
  const [avoidFerry, setAvoidFerry] = useState(false);
  const [avoidSwitzerland, setAvoidSwitzerland] = useState(false);
  const [hasRoVignette, setHasRoVignette] = useState(false);

  // Sprint 09.5 Time, Driver & Environment controls
  const [promisedDeliveryAt, setPromisedDeliveryAt] = useState('');
  const [driverRegime, setDriverRegime] = useState<DriverRuleRegime>('TR_KTY_M98');
  const [driverHistoryKnown, setDriverHistoryKnown] = useState(false);
  const [driverDailyUsedMin, setDriverDailyUsedMin] = useState('0');
  const [restWaypoints, setRestWaypoints] = useState<FreightOSMapWaypoint[]>([]);
  const [fuelWaypoints, setFuelWaypoints] = useState<FreightOSMapWaypoint[]>([]);
  const [smartRestPlanByAlt, setSmartRestPlanByAlt] = useState<Record<string, SmartRestPlanResponse | null>>({});
  const [userBorderWaitMin, setUserBorderWaitMin] = useState('');
  const [enableEnvSensitivity, setEnableEnvSensitivity] = useState(true);

  const [waypoints, setWaypoints] = useState<WaypointDraft[]>([]);
  const [altViewMode, setAltViewMode] = useState<'cards' | 'table'>('cards');
  const [detailTab, setDetailTab] = useState<'cpie' | 'tolls' | 'legs' | 'return' | 'coverage'>('cpie');
  const [selectedAltId, setSelectedAltId] = useState<string | null>(null);
  const [routeResult, setRouteResult] = useState<RouteCalculateResponse | null>(null);
  const handleSmartRestPlanChange = useCallback(
    (plan: SmartRestPlanResponse | null) => {
      const altId = selectedAltId ?? routeResult?.alternatives[0]?.alternativeId;
      if (!altId) return;
      setSmartRestPlanByAlt(prev => (prev[altId] === plan ? prev : { ...prev, [altId]: plan }));
    },
    [selectedAltId, routeResult?.alternatives],
  );
  const [geocodePreview, setGeocodePreview] = useState<GeocodeResponse | null>(null);
  const [returnResult, setReturnResult] = useState<RouteReturnCompareResponse | null>(null);
  const [snapshotNotice, setSnapshotNotice] = useState('');

  // Return comparison inputs (aligned with verified TR + BG coverage)
  const [retPickupCity, setRetPickupCity] = useState(demo ? 'Bursa' : '');
  const [retPickupCountry, setRetPickupCountry] = useState(demo ? 'TR' : '');
  const [retDeliveryCity, setRetDeliveryCity] = useState(demo ? 'İstanbul' : '');
  const [retDeliveryCountry, setRetDeliveryCountry] = useState(demo ? 'TR' : '');
  const [retPayloadKg, setRetPayloadKg] = useState(demo ? '12000' : '');
  const [retRevenue, setRetRevenue] = useState(demo ? '1450.00' : '');

  const hasCalculatedOnce = useRef(false);

  const activeVehicle =
    motorVehicles.find(v => v.id === selectedVehicleId) ?? motorVehicles[0] ?? null;
  const activeTrailer =
    activeVehicle?.type === 'TRACTOR'
      ? (selectedTrailerId === undefined ? trailers[0] ?? null : trailers.find(t => t.id === selectedTrailerId) ?? null)
      : null;
  const activeDriver =
    drivers.find(d => d.id === selectedDriverId) ?? drivers[0] ?? null;

  const [measurements, setMeasurements] = useState<Record<string, NonNullable<RouteCalculateRequest['measuredTruck']>>>({});
  const unitKey = [activeVehicle?.id, activeTrailer?.id].join('/');
  const localTruck = !demo && pickupCountry.trim().toUpperCase() === 'TR';

  const buildCalculateBody = (overrides?: Partial<RouteCalculateRequest> & {
    vehicleIdOverride?: string;
    trailerIdOverride?: string | null;
    payloadOverride?: string;
    departureOverride?: string;
    waypointsOverride?: WaypointDraft[];
    pickupAltOverride?: string;
    deliveryAltOverride?: string;
  }): RouteCalculateRequest => {
    const vid = overrides?.vehicleIdOverride ?? activeVehicle?.id;
    const tid = overrides?.trailerIdOverride !== undefined ? overrides.trailerIdOverride : (activeTrailer?.id ?? null);
    const pKg = Number(overrides?.payloadOverride ?? payloadKg) || 0;
    const depRaw = overrides?.departureOverride ?? departureDate;
    const depIso = depRaw ? (demo ? `${depRaw}:00Z` : new Date(depRaw).toISOString()) : '';
    const wps = overrides?.waypointsOverride ?? waypoints;
    const avoidCountries = avoidSwitzerland ? ['CH'] : [];

    const toLoc = (
      kind: RoutingLocationInput['kind'],
      city: string,
      country: string,
      addressLine?: string,
      selectedAlternativeId?: string,
    ): RoutingLocationInput => ({
      kind,
      city: city.trim() || undefined,
      country: country.trim().toUpperCase() || undefined,
      addressLine: addressLine?.trim() || undefined,
      selectedAlternativeId,
    });

    return {
      vehicleId: vid,
      measuredTruck: localTruck ? measurements[[vid, tid].join('/')] : undefined,
      trailerId: tid,
      driverId: activeDriver?.id,
      vehicleStartLocation: startCity.trim() && startCountry.trim()
        ? toLoc('VEHICLE_LAST_KNOWN', startCity, startCountry)
        : undefined,
      pickupLocation: toLoc(
        'PICKUP_POINT',
        pickupCity,
        pickupCountry,
        pickupAddress,
        overrides?.pickupAltOverride ?? selectedPickupCandidateId,
      ),
      deliveryLocation: toLoc(
        'DELIVERY_POINT',
        deliveryCity,
        deliveryCountry,
        deliveryAddress,
        overrides?.deliveryAltOverride ?? selectedDeliveryCandidateId,
      ),
      waypoints: wps
        .filter(w => w.city.trim() && w.country.trim())
        .map(w => ({
          location: { kind: 'CITY_COUNTRY' as const, city: w.city.trim(), country: w.country.trim().toUpperCase() },
          stopKind: w.stopKind,
          payloadDeltaKg: Number(w.payloadDeltaKg) || 0,
          dwellMinutes: Number(w.dwellMinutes) || 0,
        })),
      departureAt: depIso,
      payloadKg: Math.max(0, Math.round(pKg)),
      revenue: !isViewer && revenue.trim() ? revenue.trim() : undefined,
      revenueCurrency: currency,
      currency,
      objectives: ['FASTEST', 'SHORTEST', 'AVOID_TOLLS', 'LOWEST_ECONOMIC_COST'],
      avoidTolls,
      avoidFerry,
      avoidCountries,
      existingVignettes: hasRoVignette
        ? [{ countryCode: 'RO', validFrom: '2026-12-01T00:00:00Z', validTo: '2026-12-31T23:59:59Z' }]
        : [],
      allowFallbackProvider: true,
      exchange: [],
      variableOnly: false,
      persistSnapshot: overrides?.persistSnapshot ?? false,
      promisedDeliveryAt: promisedDeliveryAt ? `${promisedDeliveryAt}:00Z` : undefined,
      driverState: {
        regime: driverRegime,
        multiManning: false,
        historyKnown: driverHistoryKnown,
        drivingSinceLastBreakMinutes: 0,
        dailyDrivingUsedMinutes: driverHistoryKnown ? Math.max(0, Math.min(600, Number(driverDailyUsedMin) || 0)) : 0,
        weeklyDrivingUsedMinutes: 0,
        fortnightlyDrivingUsedMinutes: 0,
        extendedDailyDrivingUsedThisWeek: 0,
        reducedDailyRestsUsedSinceWeeklyRest: 0,
        hoursSinceLastWeeklyRest: 0,
        lastWeeklyRestWasReduced: false,
        allowSplitBreak15Plus30: false,
      },
      waitEvents:
        userBorderWaitMin.trim() && Number(userBorderWaitMin) >= 0
          ? [{
              kind: 'BORDER_CROSSING' as const,
              locationLabel: tr('Kullanıcı Sınır / Terminal Beklemesi', 'User Border / Terminal Wait', 'Benutzer-Grenz-/Terminalwartezeit'),
              estimatedMinutes: Math.round(Number(userBorderWaitMin)),
              countsAsWorkingTime: true,
              idleFuelActive: true,
              ferryBunkRestQualified: false,
              sourceKind: 'USER_PROVIDED' as const,
            }]
          : [],
      includeTraffic: true,
      includeWeather: true,
      enableEnvironmentalSensitivity: enableEnvSensitivity,
      maxRecalculationIterations: 3,
    };
  };

  const calculateMutation = useMutation({
    mutationFn: (body: RouteCalculateRequest) =>
      request('/routing/calculate', routeCalculateResponseSchema, {
        organizationId: orgId,
        method: 'POST',
        body,
      }),
    onSuccess: data => {
      hasCalculatedOnce.current = true;
      setRouteResult(data);
      setSelectedAltId(data.selectedAlternativeId ?? data.alternatives[0]?.alternativeId ?? null);
      if (data.snapshotId) {
        setSnapshotNotice(data.snapshotId);
      }
    },
  });

  const geocodeMutation = useMutation({
    mutationFn: (loc: RoutingLocationInput) =>
      request('/routing/geocode', geocodeResponseSchema, {
        organizationId: orgId,
        method: 'POST',
        body: { location: loc, persistReference: false },
      }),
    onSuccess: data => setGeocodePreview(data),
  });

  const returnCompareMutation = useMutation({
    mutationFn: () =>
      request('/routing/return-compare', routeReturnCompareResponseSchema, {
        organizationId: orgId,
        method: 'POST',
        body: {
          vehicleId: activeVehicle?.id,
          trailerId: activeTrailer?.id ?? null,
          driverId: activeDriver?.id,
          outboundStartLocation: { kind: 'VEHICLE_LAST_KNOWN', city: startCity || pickupCity, country: startCountry || pickupCountry },
          outboundPickupLocation: { kind: 'PICKUP_POINT', city: pickupCity, country: pickupCountry, addressLine: pickupAddress || undefined },
          outboundDeliveryLocation: { kind: 'DELIVERY_POINT', city: deliveryCity, country: deliveryCountry, addressLine: deliveryAddress || undefined },
          returnPickupLocation: { kind: 'PICKUP_POINT', city: retPickupCity, country: retPickupCountry },
          returnDeliveryLocation: { kind: 'DELIVERY_POINT', city: retDeliveryCity, country: retDeliveryCountry },
          finalTargetLocation: { kind: 'WAREHOUSE', city: pickupCity, country: pickupCountry },
          outboundDepartureAt: demo ? `${departureDate}:00Z` : new Date(departureDate).toISOString(),
          outboundPayloadKg: Number(payloadKg) || 0,
          returnPayloadKg: Number(retPayloadKg) || 0,
          outboundRevenue: revenue || '0.00',
          outboundCurrency: currency,
          returnRevenue: retRevenue || '0.00',
          returnCurrency: currency,
          currency,
          existingVignettes: hasRoVignette
            ? [{ countryCode: 'RO', validFrom: '2026-12-01T00:00:00Z', validTo: '2026-12-31T23:59:59Z' }]
            : [],
          exchange: [],
        },
      }),
    onSuccess: data => setReturnResult(data),
  });

  const triggerRecalcIfActive = (overrides?: Parameters<typeof buildCalculateBody>[0]) => {
    if (!hasCalculatedOnce.current) return;
    if (!(overrides?.departureOverride ?? departureDate) || !(overrides?.payloadOverride ?? payloadKg)) {
      setRouteResult(null);
      return;
    }
    calculateMutation.mutate(buildCalculateBody(overrides));
  };

  const selectedAlt =
    routeResult?.alternatives.find(a => a.alternativeId === selectedAltId)
    ?? routeResult?.alternatives[0]
    ?? null;

  const providersData = providersQuery.data;
  const anyConfiguredProvider = Boolean(
    providersData?.providers.some(p => p.capability.configured),
  );

  const moneyFmt = (amount: string | null | undefined, cur: string) => {
    if (amount === null || amount === undefined) return '—';
    const num = Number(amount);
    if (!Number.isFinite(num)) return `${amount} ${cur}`;
    return new Intl.NumberFormat(locale, { style: 'currency', currency: cur }).format(num);
  };

  const formatDuration = (mins: number) => {
    const rounded = Math.max(0, Math.round(mins));
    const h = Math.floor(rounded / 60);
    const m = rounded % 60;
    return `${h} ${tr('sa', 'h', 'Std')} ${m} ${tr('dk', 'min', 'Min')}`;
  };

  return (
    <div className="routing-workspace" lang={locale}>
      <PageHeader
        title={tr('Kamyon Rota ve Geçiş Ücreti Motoru', 'Truck Routing & Toll Engine', 'Lkw-Routing & Maut-Engine')}
        description={
          demo
            ? `${organization.name} · ${tr('Demo · Gerçek Harita ve Rota', 'Demo · Real Map & Routing', 'Demo · Echte Karte & Routing')}`
            : organization.name
        }
      />

      <OperationResult
        pending={providersQuery.isPending || vehiclesQuery.isPending}
        error={providersQuery.error ?? vehiclesQuery.error}
        retry={() => {
          void providersQuery.refetch();
          void vehiclesQuery.refetch();
        }}
      />

      {providersData && !anyConfiguredProvider && !routeResult && (
        <div className="private-panel route-provider-unconfigured" role="status">
          <AlertTriangle size={18} aria-hidden="true" />
          <div>
            <strong>
              {tr('Harici kamyon rota sağlayıcısı yapılandırılmadı', 'External truck routing provider not configured', 'Externer Lkw-Routing-Anbieter nicht konfiguriert')}
            </strong>
            <p className="finance-meta">
              {tr(
                'HERE, PTV Logistics veya özel ağ geçidi anahtarı tanımlı değil. Sahte mesafe üretilmez; gerçek rota yoksa sonuç UNAVAILABLE olarak işaretlenir.',
                'No HERE, PTV Logistics, or custom gateway key is configured. No fake distances are generated; missing road data stays UNAVAILABLE.',
                'Kein HERE-, PTV- oder Gateway-Schlüssel konfiguriert. Es werden keine Scheindistanzen erzeugt; fehlende Daten bleiben UNAVAILABLE.',
              )}
            </p>
          </div>
        </div>
      )}

      {/* Controls Form */}
      <form
        className="private-panel private-form routing-controls"
        onSubmit={e => {
          e.preventDefault();
          setSnapshotNotice('');
          calculateMutation.mutate(buildCalculateBody({ persistSnapshot: false }));
        }}
      >
        <div className="finance-fields route-setup">
          <FormField label={tr('Araç', 'Vehicle', 'Fahrzeug')}>
            <select
              aria-label={tr('Araç', 'Vehicle', 'Fahrzeug')}
              value={activeVehicle?.id ?? ''}
              onChange={e => {
                const vId = e.target.value;
                setSelectedVehicleId(vId);
                const nextVeh = motorVehicles.find(v => v.id === vId);
                const nextTid = nextVeh?.type === 'TRACTOR' ? (selectedTrailerId === undefined ? trailers[0]?.id ?? null : selectedTrailerId || null) : null;
                triggerRecalcIfActive({ vehicleIdOverride: vId, trailerIdOverride: nextTid });
              }}
            >
              {motorVehicles.map(v => (
                <option key={v.id} value={v.id}>{v.plate} · {v.make} {v.model}</option>
              ))}
            </select>
          </FormField>

          {localTruck && activeVehicle && <details>
            <summary>{tr('Eksik araç bilgileri (bu rota)', 'Missing vehicle data (this route)', 'Fehlende Fahrzeugdaten (diese Route)')}</summary>
            {([
              ['totalLengthMm', tr('Boy', 'Length', 'Länge')],
              ['totalWidthMm', tr('En', 'Width', 'Breite')],
              ['totalHeightMm', tr('Yükseklik', 'Height', 'Höhe')],
              ['wheelbaseMm', tr('Dingil mesafesi', 'Wheelbase', 'Radstand')],
              ['axleCount', tr('Aks sayısı', 'Axles', 'Achsen')],
            ] as const).map(([field, caption]) => (
              <label key={field}>{caption}{field !== 'axleCount' && ' (mm)'}
                <input type="number" min="1" step="1" disabled={calculateMutation.isPending}
                  value={measurements[unitKey]?.[field] ?? ''}
                  onChange={event => {
                    const value = event.target.value;
                    setMeasurements(prev => ({ ...prev, [unitKey]: { ...prev[unitKey], [field]: value ? Number(value) : undefined } }));
                    setRouteResult(null);
                  }} />
              </label>
            ))}
          </details>}

          {activeVehicle?.type === 'TRACTOR' && (
            <FormField label={tr('Dorse', 'Trailer', 'Auflieger')}>
              <select
                aria-label={tr('Dorse', 'Trailer', 'Auflieger')}
                value={activeTrailer?.id ?? ''}
                onChange={e => {
                  const tId = e.target.value || null;
                  setSelectedTrailerId(e.target.value);
                  triggerRecalcIfActive({ trailerIdOverride: tId });
                }}
              >
                <option value="">{tr('Dorsesiz (Solo)', 'Solo tractor', 'Ohne Auflieger')}</option>
                {trailers.map(tl => (
                  <option key={tl.id} value={tl.id}>{tl.plate} · {tl.equipment ?? tl.model}</option>
                ))}
              </select>
            </FormField>
          )}

          <FormField label={tr('Sürücü', 'Driver', 'Fahrer')}>
            <select
              aria-label={tr('Sürücü', 'Driver', 'Fahrer')}
              value={activeDriver?.id ?? ''}
              onChange={e => setSelectedDriverId(e.target.value)}
            >
              <option value="">{tr('Sürücü seçilmedi', 'Unassigned', 'Nicht zugewiesen')}</option>
              {drivers.map(d => (
                <option key={d.id} value={d.id}>{d.firstName} {d.lastName} ({d.licenseClass})</option>
              ))}
            </select>
          </FormField>

          <FormField label={tr('Yük ağırlığı (kg)', 'Payload (kg)', 'Nutzlast (kg)')}>
            <input
              name="payloadKg" required
              type="number"
              min={0}
              max={100000}
              value={payloadKg}
              onChange={e => {
                setPayloadKg(e.target.value);
                triggerRecalcIfActive({ payloadOverride: e.target.value });
              }}
            />
          </FormField>

          <FormField label={tr('Kalkış zamanı', 'Departure time', 'Abfahrtszeit')}>
            <input
              name="departureAt" required
              type="datetime-local"
              value={departureDate}
              onChange={e => {
                setDepartureDate(e.target.value);
                triggerRecalcIfActive({ departureOverride: e.target.value });
              }}
            />
          </FormField>

          {!isViewer && (
            <>
              <FormField label={tr('Para birimi', 'Currency', 'Währung')}>
                <select
                  value={currency}
                  onChange={e => setCurrency(e.target.value as 'EUR' | 'TRY' | 'USD' | 'GBP')}
                >
                  {financeCurrency.options.map(c => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </FormField>
              <FormField label={tr('Tahmini navlun', 'Estimated revenue', 'Geschätzter Erlös')}>
                <input
                  name="revenue"
                  type="text"
                  value={revenue}
                  onChange={e => setRevenue(e.target.value)}
                />
              </FormField>
            </>
          )}
        </div>

        {/* Location endpoints */}
        <div className="route-locations">
          <fieldset><legend>{tr('Araç konumu', 'Vehicle location', 'Fahrzeugstandort')}</legend>
            <FormField label={tr('Araç başlangıç şehri', 'Vehicle start city', 'Fahrzeug-Startort')}>
              <input name="startCity" value={startCity} onChange={e => setStartCity(e.target.value)} />
            </FormField>
            <FormField label={tr('Başlangıç ülkesi', 'Start country', 'Startland')}>
              <input name="startCountry" maxLength={2} value={startCountry} onChange={e => setStartCountry(e.target.value.toUpperCase())} />
            </FormField>
          </fieldset>
          <fieldset><legend>{tr('Yükleme', 'Pickup', 'Abholung')}</legend>
            <FormField label={tr('Yükleme şehri', 'Pickup city', 'Abholort')}>
              <input
                name="pickupCity"
                value={pickupCity}
                onChange={e => {
                  setPickupCity(e.target.value);
                  setSelectedPickupCandidateId(undefined);
                }}
              />
            </FormField>
            <FormField label={tr('Yükleme ülkesi', 'Pickup country', 'Abholland')}>
              <input name="pickupCountry" maxLength={2} value={pickupCountry} onChange={e => setPickupCountry(e.target.value.toUpperCase())} />
            </FormField>
            <FormField label={tr('Yükleme adresi / kapı', 'Pickup address / gate', 'Abholadresse / Tor')}>
              <input name="pickupAddress" value={pickupAddress} onChange={e => setPickupAddress(e.target.value)} />
            </FormField>
          </fieldset>
          <fieldset><legend>{tr('Teslimat', 'Delivery', 'Zustellung')}</legend>
            <FormField label={tr('Teslimat şehri', 'Delivery city', 'Zielort')}>
              <input
                name="deliveryCity"
                value={deliveryCity}
                onChange={e => {
                  setDeliveryCity(e.target.value);
                  setSelectedDeliveryCandidateId(undefined);
                }}
              />
            </FormField>
            <FormField label={tr('Teslimat ülkesi', 'Delivery country', 'Zielland')}>
              <input name="deliveryCountry" maxLength={2} value={deliveryCountry} onChange={e => setDeliveryCountry(e.target.value.toUpperCase())} />
            </FormField>
            <FormField label={tr('Teslimat adresi / kapı', 'Delivery address / gate', 'Zieladresse / Tor')}>
              <input name="deliveryAddress" value={deliveryAddress} onChange={e => setDeliveryAddress(e.target.value)} />
            </FormField>
          </fieldset>
        </div>

        {/* Preferences & Vignettes */}
        <div className="route-options-row">
          <label className="route-checkbox">
            <input type="checkbox" checked={avoidTolls} onChange={e => setAvoidTolls(e.target.checked)} />
            <span>{enumText('AVOID_TOLLS')}</span>
          </label>
          <label className="route-checkbox">
            <input type="checkbox" checked={avoidFerry} onChange={e => setAvoidFerry(e.target.checked)} />
            <span>{enumText('AVOID_FERRY')}</span>
          </label>
          <label className="route-checkbox">
            <input type="checkbox" checked={avoidSwitzerland} onChange={e => setAvoidSwitzerland(e.target.checked)} />
            <span>{tr('İsviçre (CH) hariç', 'Avoid Switzerland (CH)', 'Schweiz (CH) vermeiden')}</span>
          </label>
          <label className="route-checkbox">
            <input type="checkbox" checked={hasRoVignette} onChange={e => setHasRoVignette(e.target.checked)} />
            <span>{tr('Mevcut geçerli RO vinyeti var', 'Existing valid RO vignette', 'Vorhandene RO-Vignette')}</span>
          </label>
          <label className="route-checkbox">
            <input type="checkbox" checked={enableEnvSensitivity} onChange={e => setEnableEnvSensitivity(e.target.checked)} />
            <span>{tr('Çevresel yakıt / senaryo analizi', 'Environmental sensitivity scenarios', 'Umwelt-Sensitivitätsanalyse')}</span>
          </label>
        </div>

        <details className="route-time-env-panel route-detail-accordion" onInvalid={event => { event.currentTarget.open = true; }}>
          <summary>{tr('Zaman Penceresi, Sürücü Çalışma Rejimi ve Bekleme', 'Delivery Window, Driver Hours & Wait Controls', 'Zeitfenster, Lenkzeiten & Wartezeit')}</summary>
          <div className="finance-fields">
            <FormField label={tr('Hedef teslim zamanı (UTC)', 'Promised delivery (UTC)', 'Lieferzeitfenster (UTC)')}>
              <input
                type="datetime-local"
                aria-label={tr('Hedef teslim zamanı (UTC)', 'Promised delivery (UTC)', 'Lieferzeitfenster (UTC)')}
                value={promisedDeliveryAt}
                onChange={e => setPromisedDeliveryAt(e.target.value)}
              />
            </FormField>
            <FormField label={tr('Sürücü hukuki rejimi', 'Driver rule regime', 'Lenkzeit-Regime')}>
              <select
                aria-label={tr('Sürücü hukuki rejimi', 'Driver rule regime', 'Lenkzeit-Regime')}
                value={driverRegime}
                onChange={e => setDriverRegime(e.target.value as DriverRuleRegime)}
              >
                <option value="TR_KTY_M98">TR KTY Md. 98 (Yurt içi · 9s/gün)</option>
                <option value="AETR">UNECE AETR (Uluslararası)</option>
                <option value="EU_561_2006">EU (EC) 561/2006 + 2020/1054</option>
              </select>
            </FormField>
            <FormField label={tr('Sınır / terminal bekleme (dk)', 'Border / wait (min)', 'Grenzwartezeit (Min)')}>
              <input
                type="number"
                min={0}
                max={2880}
                placeholder={tr('Boş = bilinmiyor', 'Blank = unknown', 'Leer = unbekannt')}
                value={userBorderWaitMin}
                onChange={e => setUserBorderWaitMin(e.target.value)}
              />
            </FormField>
            <label className="route-checkbox" style={{ alignSelf: 'end', paddingBottom: '6px' }}>
              <input
                type="checkbox"
                checked={driverHistoryKnown}
                onChange={e => setDriverHistoryKnown(e.target.checked)}
              />
              <span>{tr('Sürücü takograf geçmişi doğrulanmış', 'Driver tachograph history verified', 'Tachographenhistorie verifiziert')}</span>
            </label>
            {driverHistoryKnown && (
              <FormField label={tr('Önceki günlük sürüş (dk)', 'Prior daily drive (min)', 'Bisherige Tageslenkzeit (Min)')}>
                <input
                  type="number"
                  min={0}
                  max={600}
                  value={driverDailyUsedMin}
                  onChange={e => setDriverDailyUsedMin(e.target.value)}
                />
              </FormField>
            )}
          </div>
        </details>

        {/* Waypoints Editor */}
        <div className="route-waypoints-box">
          <div className="route-waypoints-head">
            <strong>{tr('Ara duraklar ve yük değişimleri', 'Intermediate waypoints & payload changes', 'Zwischenstopps & Ladungsänderungen')}</strong>
            <Button
              type="button"
              className="secondary"
              onClick={() => {
                const next: WaypointDraft[] = [
                  ...waypoints,
                  {
                    id: crypto.randomUUID(),
                    city: 'Wien',
                    country: 'AT',
                    stopKind: 'LOAD',
                    payloadDeltaKg: '2000',
                    dwellMinutes: '45',
                  },
                ];
                setWaypoints(next);
                triggerRecalcIfActive({ waypointsOverride: next });
              }}
            >
              <Plus size={14} aria-hidden="true" />
              {tr('Ara durak ekle', 'Add waypoint', 'Zwischenstopp hinzufügen')}
            </Button>
          </div>
          {waypoints.map((wp, idx) => (
            <div key={wp.id} className="route-waypoint-row">
              <FormField label={tr('Şehir', 'City', 'Stadt')}>
                <input
                  value={wp.city}
                  onChange={e => {
                    const next = waypoints.map((item, i) => (i === idx ? { ...item, city: e.target.value } : item));
                    setWaypoints(next);
                  }}
                />
              </FormField>
              <FormField label={tr('Ülke', 'Country', 'Land')}>
                <input
                  maxLength={2}
                  value={wp.country}
                  onChange={e => {
                    const next = waypoints.map((item, i) => (i === idx ? { ...item, country: e.target.value.toUpperCase() } : item));
                    setWaypoints(next);
                  }}
                />
              </FormField>
              <FormField label={tr('Durak tipi', 'Stop type', 'Stopp-Art')}>
                <select
                  value={wp.stopKind}
                  onChange={e => {
                    const next = waypoints.map((item, i) =>
                      i === idx ? { ...item, stopKind: e.target.value as WaypointDraft['stopKind'] } : item,
                    );
                    setWaypoints(next);
                  }}
                >
                  <option value="LOAD">{tr('Ek yükleme', 'Load', 'Zuladung')}</option>
                  <option value="UNLOAD">{tr('Kısmi boşaltma', 'Unload', 'Teilentladung')}</option>
                  <option value="BORDER">{tr('Sınır / Gümrük', 'Border', 'Grenze')}</option>
                  <option value="WAYPOINT">{tr('Ara geçiş', 'Waypoint', 'Wegpunkt')}</option>
                </select>
              </FormField>
              <FormField label={tr('Yük değişimi (kg)', 'Payload delta (kg)', 'Gewichtsänderung (kg)')}>
                <input
                  type="number"
                  value={wp.payloadDeltaKg}
                  onChange={e => {
                    const next = waypoints.map((item, i) =>
                      i === idx ? { ...item, payloadDeltaKg: e.target.value } : item,
                    );
                    setWaypoints(next);
                  }}
                />
              </FormField>
              <div className="route-waypoint-actions">
                <Button
                  type="button"
                  className="secondary"
                  disabled={idx === 0}
                  aria-label={tr('Yukarı taşı', 'Move up', 'Nach oben')}
                  onClick={() => {
                    const copy = [...waypoints];
                    [copy[idx - 1], copy[idx]] = [copy[idx], copy[idx - 1]];
                    setWaypoints(copy);
                    triggerRecalcIfActive({ waypointsOverride: copy });
                  }}
                >
                  <ArrowUp size={14} aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  className="secondary"
                  disabled={idx === waypoints.length - 1}
                  aria-label={tr('Aşağı taşı', 'Move down', 'Nach unten')}
                  onClick={() => {
                    const copy = [...waypoints];
                    [copy[idx], copy[idx + 1]] = [copy[idx + 1], copy[idx]];
                    setWaypoints(copy);
                    triggerRecalcIfActive({ waypointsOverride: copy });
                  }}
                >
                  <ArrowDown size={14} aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  className="secondary"
                  aria-label={tr('Durağı sil', 'Remove waypoint', 'Zwischenstopp entfernen')}
                  onClick={() => {
                    const next = waypoints.filter((_, i) => i !== idx);
                    setWaypoints(next);
                    triggerRecalcIfActive({ waypointsOverride: next });
                  }}
                >
                  <Trash2 size={14} aria-hidden="true" />
                </Button>
              </div>
            </div>
          ))}
        </div>

        <div className="private-actions">
          <Button type="submit" disabled={calculateMutation.isPending}>
            <Route size={16} aria-hidden="true" />
            {calculateMutation.isPending
              ? tr('Rota hesaplanıyor…', 'Calculating truck route…', 'Route wird berechnet…')
              : tr('Kamyon rotası hesapla', 'Calculate truck route', 'Lkw-Route berechnen')}
          </Button>
          <Button
            type="button"
            className="secondary"
            disabled={geocodeMutation.isPending}
            onClick={() =>
              geocodeMutation.mutate({
                kind: 'PICKUP_POINT',
                city: pickupCity,
                country: pickupCountry,
                addressLine: pickupAddress || undefined,
              })
            }
          >
            <MapPin size={16} aria-hidden="true" />
            {tr('Yükleme adresini doğrula', 'Verify pickup geocode', 'Abholadresse prüfen')}
          </Button>
          {!isViewer && routeResult && routeResult.alternatives.length > 0 && (
            <Button
              type="button"
              className="secondary"
              disabled={calculateMutation.isPending || !departureDate || !payloadKg}
              onClick={() => calculateMutation.mutate(buildCalculateBody({ persistSnapshot: true }))}
            >
              <Save size={16} aria-hidden="true" />
              {tr('Rota snapshot kaydet', 'Save route snapshot', 'Routen-Snapshot speichern')}
            </Button>
          )}
        </div>
        {snapshotNotice && (
          <p className="finance-meta" role="status">
            {tr('Rota anlık görüntüsü kaydedildi:', 'Route snapshot saved:', 'Routen-Snapshot gespeichert:')} {snapshotNotice}
          </p>
        )}
      </form>

      {localTruck && !isViewer && activeVehicle && deliveryCountry === 'TR'
        && providersData?.providers.some(p => p.capability.providerId === 'CUSTOM' && p.capability.configured)
        && (pickupAddress.trim() || deliveryAddress.trim() || waypoints.length || !pickupCity.trim() || !deliveryCity.trim()
          || !departureDate || !payloadKg || !Number.isInteger(Number(payloadKg)) || Number(payloadKg) < 0
          ? <p className="private-panel">{tr('TomTom için iki şehir, yük ve kalkış saati girin. Adres ve ara durak desteklenmiyor.',
            'For TomTom enter two cities, payload and departure. Addresses and waypoints are unsupported.',
            'Für TomTom zwei Städte, Ladung und Abfahrt eingeben. Keine Adressen oder Zwischenziele.')}</p>
          : <TomtomComparison
              key={JSON.stringify([orgId, unitKey, pickupCity, deliveryCity, startCity, startCountry, departureDate,
                payloadKg, avoidTolls, measurements[unitKey]])}
              transfer={onTransferToFinance ? values => onTransferToFinance({
                ...values, vehicleId: activeVehicle.id, trailerId: activeTrailer?.id ?? null,
                driverId: activeDriver?.id, currency, routeLabel: 'TomTom ' + values.loadedKm + '/' + values.emptyKm,
              }) : undefined}
              organizationId={orgId} start={startCountry === 'TR' ? startCity.trim() : undefined}
              leg={{ vehicleId: activeVehicle.id, trailerId: activeTrailer?.id ?? null, measuredTruck: measurements[unitKey],
                origin: pickupCity.trim(), destination: deliveryCity.trim(), payloadKg: Number(payloadKg),
                departureAt: new Date(departureDate).toISOString(), avoidTolls }} />)}

      {calculateMutation.error && (
        <p className="private-panel" role="alert">{String(calculateMutation.error)}</p>
      )}

      {/* Ambiguous Geocoding Disambiguation */}
      {routeResult?.status === 'AMBIGUOUS_LOCATION' && routeResult.ambiguousLocations.length > 0 && (
        <section className="private-panel route-ambiguous-panel" role="alert">
          <h2>{tr('Belirsiz konum seçimi gerekli', 'Ambiguous location selection required', 'Mehrdeutige Ortsauswahl erforderlich')}</h2>
          <p>
            {tr(
              'Aynı isimde birden fazla şehir/nokta bulundu. Sistem sessizce tahmin yapmaz; lütfen doğru hedefi seçin:',
              'Multiple matching places found. The engine never guesses silently; please select the intended destination:',
              'Mehrere passende Orte gefunden. Bitte wählen Sie den gewünschten Ort aus:',
            )}
          </p>
          {routeResult.ambiguousLocations.map(amb => (
            <div key={amb.role} className="route-ambiguous-choices">
              <strong>{amb.location.originalAddress ?? amb.role}</strong>
              <div className="private-actions">
                {amb.location.alternatives.map(cand => (
                  <Button
                    key={cand.candidateId}
                    type="button"
                    className="secondary"
                    onClick={() => {
                      if (amb.role === 'PICKUP') {
                        setSelectedPickupCandidateId(cand.candidateId);
                        setPickupCity(cand.city);
                        calculateMutation.mutate(buildCalculateBody({ pickupAltOverride: cand.candidateId }));
                      } else if (amb.role === 'DELIVERY') {
                        setSelectedDeliveryCandidateId(cand.candidateId);
                        setDeliveryCity(cand.city);
                        calculateMutation.mutate(buildCalculateBody({ deliveryAltOverride: cand.candidateId }));
                      }
                    }}
                  >
                    {cand.label} ({cand.lat.toFixed(2)}, {cand.lng.toFixed(2)})
                  </Button>
                ))}
              </div>
            </div>
          ))}
        </section>
      )}

      {geocodePreview && (
        <section className="private-panel route-geocode-preview" aria-label={tr('Konum doğrulama sonucu', 'Geocode result', 'Geokodierungsergebnis')}>
          <strong>{tr('Konum doğrulama', 'Location verification', 'Standortprüfung')}:</strong>{' '}
          {geocodePreview.location.normalizedAddress ?? geocodePreview.location.originalAddress ?? '—'} ·{' '}
          {enumText(geocodePreview.dataSourceKind)} ·{' '}
          {geocodePreview.location.doorToDoorVerified
            ? tr('Kapıdan kapıya doğrulandı', 'Door-to-door verified', 'Tür-zu-Tür verifiziert')
            : tr('Yaklaşık şehir düzeyi konum', 'Approximate city-level location', 'Ungefährer Stadtstandort')}
        </section>
      )}

      {/* Vehicle Profile Summary */}
      {routeResult && (
        <section className="private-panel route-profile-bar" aria-label={tr('Araç rota profili', 'Truck route profile', 'Lkw-Routenprofil')}>
          <strong>{tr('Ağır Vasıta Profili', 'Heavy Truck Profile', 'Schwerlast-Profil')}:</strong>{' '}
          <span>{routeResult.vehicleProfile.combinationType}</span> ·{' '}
          <span>
            {tr('Boyutlar', 'Dimensions', 'Maße')}:{' '}
            {routeResult.vehicleProfile.totalHeightMm ? `${(routeResult.vehicleProfile.totalHeightMm / 1000).toFixed(2)}m H` : 'H ?'} /{' '}
            {routeResult.vehicleProfile.totalWidthMm ? `${(routeResult.vehicleProfile.totalWidthMm / 1000).toFixed(2)}m W` : 'W ?'} /{' '}
            {routeResult.vehicleProfile.totalLengthMm ? `${(routeResult.vehicleProfile.totalLengthMm / 1000).toFixed(2)}m L` : 'L ?'}
          </span> ·{' '}
          <span>
            {tr('Fiilî / Azami Ağırlık', 'Actual / Max Gross', 'Ist- / Max-Gesamtgewicht')}:{' '}
            {routeResult.vehicleProfile.actualTotalCombinationKg?.toLocaleString(locale) ?? '—'} kg /{' '}
            {routeResult.vehicleProfile.technicalMaxCombinationKg?.toLocaleString(locale) ?? '—'} kg
          </span> ·{' '}
          <span>{routeResult.vehicleProfile.euroClass} · {routeResult.vehicleProfile.co2Class}</span>
          {routeResult.vehicleProfile.missingFields.length > 0 && (
            <small className="finance-meta">
              {' '}· {tr('Eksik alanlar', 'Missing fields', 'Fehlende Felder')}: {routeResult.vehicleProfile.missingFields.join(', ')}
            </small>
          )}
        </section>
      )}

      {/* Empty state before first calculation */}
      {!routeResult && !calculateMutation.isPending && (
        <p className="private-panel private-empty" role="status">
          {tr(
            'Rota, alternatif güzergâhlar, geçiş ücretleri ve CPIE kârlılığını hesaplamak için yukarıdan bir araç ve koridor seçin.',
            'Select a vehicle and corridor above to compute truck routes, alternatives, tolls, and CPIE profitability.',
            'Wählen Sie oben ein Fahrzeug und einen Korridor aus, um Lkw-Routen, Alternativen, Maut und CPIE-Rentabilität zu berechnen.',
          )}
        </p>
      )}

      {/* Main Map + Alternatives Grid */}
      {routeResult && routeResult.status !== 'AMBIGUOUS_LOCATION' && (
        <>
          <div className="route-main-grid">
            <RouteMap
              alternatives={routeResult.alternatives}
              selectedAlternativeId={selectedAlt?.alternativeId ?? null}
              onSelectAlternative={id => setSelectedAltId(id)}
              dataSourceKind={routeResult.dataSourceKind}
              demo={demo}
              providerUnconfigured={routeResult.status === 'PROVIDER_UNCONFIGURED'}
              extraWaypoints={[...restWaypoints, ...fuelWaypoints]}
            />

            <section className="route-alternatives-list" aria-label={tr('Alternatif kamyon rotaları', 'Alternative truck routes', 'Alternative Lkw-Routen')}>
              {routeResult.alternatives.length > 0 && (
                <div className="private-section-head route-alt-toolbar">
                  <strong>{tr('Alternatif karşılaştırma', 'Route comparison', 'Routenvergleich')} ({routeResult.alternatives.length})</strong>
                  <div className="private-actions">
                    <Button
                      type="button"
                      className={altViewMode === 'cards' ? '' : 'secondary'}
                      aria-pressed={altViewMode === 'cards'}
                      onClick={() => setAltViewMode('cards')}
                    >
                      {tr('Kartlar', 'Cards', 'Karten')}
                    </Button>
                    <Button
                      type="button"
                      className={altViewMode === 'table' ? '' : 'secondary'}
                      aria-pressed={altViewMode === 'table'}
                      onClick={() => setAltViewMode('table')}
                    >
                      {tr('Tablo', 'Table', 'Tabelle')}
                    </Button>
                  </div>
                </div>
              )}
              {routeResult.alternatives.length === 0 ? (
                <div className="private-panel">
                  <strong>{enumText(routeResult.status)}</strong>
                  <p className="finance-meta">
                    {routeResult.warnings.map(enumText).join(' · ') || tr('Geçerli rota bulunamadı.', 'No valid truck route found.', 'Keine gültige Lkw-Route gefunden.')}
                  </p>
                </div>
              ) : altViewMode === 'table' ? (
                <div className="private-panel route-table-scroll" tabIndex={0} role="region"
                  aria-label={tr('Rota karşılaştırma tablosu', 'Route comparison table', 'Routenvergleichstabelle')}>
                  <table className="route-data-table route-compare-table">
                    <thead>
                      <tr>
                        <th>{tr('Rota', 'Route', 'Route')}</th>
                        <th>{tr('Mesafe (Boş)', 'Dist (Empty)', 'Dist (Leer)')}</th>
                        <th>{tr('Sürüş / Toplam', 'Drive / Total', 'Fahr / Gesamt')}</th>
                        <th>{tr('Toll', 'Toll', 'Maut')}</th>
                        {!isViewer && <th>{tr('Tahmini Kâr', 'Est. Profit', 'Gesch. Gewinn')}</th>}
                        <th>{tr('Seçim', 'Action', 'Aktion')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {routeResult.alternatives.map(alt => {
                        const isSel = alt.alternativeId === selectedAlt?.alternativeId;
                        const econ = alt.economicSummary;
                        return (
                          <tr key={alt.alternativeId} className={isSel ? 'is-selected' : undefined}>
                            <td>
                              <strong>{alt.label}</strong>
                              <div className="finance-meta">{alt.countrySequence.join(' → ')}</div>
                            </td>
                            <td>{alt.totalDistanceKm} km ({alt.emptyDistanceKm} km)</td>
                            <td>{formatDuration(alt.totalDrivingMinutes)} / {formatDuration(alt.totalCalendarMinutes)}</td>
                            <td>
                              {!isViewer && !alt.tollSummary.redactedByRole
                                ? alt.tollSummary.completeTotalAmount != null
                                ? moneyFmt(alt.tollSummary.completeTotalAmount, alt.tollSummary.currency)
                                : alt.tollSummary.coverageStatus === 'PARTIAL' && Number(alt.tollSummary.knownTotalAmount) > 0
                                  ? tr('Kısmi', 'Partial', 'Teilbetrag') + ' · ' + moneyFmt(alt.tollSummary.knownTotalAmount, alt.tollSummary.currency)
                                  : '—'
                                : tr('Gizli', 'Redacted', 'Geschützt')}
                            </td>
                            {!isViewer && (
                              <td>
                                <strong>{econ && !econ.redactedByRole ? moneyFmt(econ.profit, econ.currency) : '—'}</strong>
                              </td>
                            )}
                            <td>
                              <Button
                                type="button"
                                className={isSel ? '' : 'secondary'}
                                aria-pressed={isSel}
                                onClick={() => setSelectedAltId(alt.alternativeId)}
                              >
                                {isSel ? tr('Seçili', 'Selected', 'Aktiv') : tr('Seç', 'Select', 'Wählen')}
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                routeResult.alternatives.map(alt => {
                  const isSel = alt.alternativeId === selectedAlt?.alternativeId;
                  const econ = alt.economicSummary;
                  return (
                    <article
                      key={alt.alternativeId}
                      className={`private-panel route-alt-card${isSel ? ' is-selected' : ''}`}
                      data-alt-id={alt.alternativeId}
                    >
                      <div className="route-alt-head">
                        <div>
                          <h2>{alt.label}</h2>
                          <p className="finance-meta">
                            {alt.countrySequence.join(' → ')} · {alt.providerId ? enumText(alt.providerId) : enumText(alt.dataSourceKind)}
                          </p>
                        </div>
                        <div className="matching-badges">
                          {alt.objectivesMatched.map(obj => (
                            <span key={obj} className="matching-status-badge matching-status-eligible">
                              {enumText(obj)}
                            </span>
                          ))}
                          <span
                            className={`matching-status-badge ${
                              alt.restrictions.vehicleRestrictionsChecked
                                ? 'matching-status-eligible'
                                : alt.restrictions.violations.length > 0
                                  ? 'matching-status-ineligible'
                                  : 'matching-status-conditional'
                            }`}
                          >
                            {alt.restrictions.violations.length > 0
                              ? <XIconOrWarn />
                              : <CheckCircle2 size={13} aria-hidden="true" />}
                            {alt.restrictions.violations.length > 0
                              ? tr('Kısıt ihlali', 'Restriction violation', 'Verstoß')
                              : alt.restrictions.vehicleRestrictionsChecked
                                ? tr('Kısıtlar kontrol edildi', 'Restrictions checked', 'Beschränkungen geprüft')
                                : tr('Kısmi kısıt kontrolü', 'Partial restriction check', 'Teilweise geprüft')}
                          </span>
                        </div>
                      </div>

                      <dl className="finance-compact route-alt-metrics">
                        <div>
                          <dt>{tr('Toplam mesafe', 'Total distance', 'Gesamtdistanz')}</dt>
                          <dd>{alt.totalDistanceKm.toLocaleString(locale)} km</dd>
                        </div>
                        <div>
                          <dt>{tr('Boş / Yüklü', 'Empty / Loaded', 'Leer / Beladen')}</dt>
                          <dd>{alt.emptyDistanceKm} / {alt.loadedDistanceKm} km</dd>
                        </div>
                        <div>
                          <dt>{tr('Sürüş / Takvimsel süre', 'Driving / Calendar duration', 'Fahrzeit / Gesamtdauer')}</dt>
                          <dd>
                            {formatDuration(alt.totalDrivingMinutes)} /{' '}
                            <strong>{formatDuration(alt.totalCalendarMinutes)}</strong>
                          </dd>
                        </div>
                        {alt.driverCompliance && (
                          <div>
                            <dt>{tr('Teslimat penceresi & hukuk', 'Delivery & legal status', 'Lieferfenster & Recht')}</dt>
                            <dd>
                              {enumText(alt.driverCompliance.deliveryWindow.status)} ·{' '}
                              <small>{enumText(alt.driverCompliance.complianceStatus)}</small>
                              {alt.driverCompliance.deliveryWindow.promisedByUtc && (
                                <small className="block">
                                  ETA {new Date(alt.driverCompliance.deliveryWindow.estimatedArrivalUtc).toLocaleString(locale, { timeZone: 'UTC' })} UTC
                                  {' · '}{tr('Son teslim', 'Deadline', 'Lieferfrist')}{' '}
                                  {new Date(alt.driverCompliance.deliveryWindow.promisedByUtc).toLocaleString(locale, { timeZone: 'UTC' })} UTC
                                </small>
                              )}
                            </dd>
                          </div>
                        )}
                        <div>
                          <dt>{tr('Trafik & Hava kapsamı', 'Traffic & Weather', 'Verkehr & Wetter')}</dt>
                          <dd>
                            {alt.trafficSummary ? enumText(alt.trafficSummary.coverageStatus) : 'UNAVAILABLE'}
                            {alt.trafficSummary?.totalDelayMinutes ? ` (+${alt.trafficSummary.totalDelayMinutes}m)` : ''} ·{' '}
                            {alt.weatherSummary ? enumText(alt.weatherSummary.coverageStatus) : 'UNAVAILABLE'}
                            {alt.weatherSummary?.providerId === 'MET_NORWAY' && <small> · <a href="https://www.met.no/">MET Norway</a> · <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a></small>}
                            {alt.weatherSummary?.maxHeadwindKmh != null ? ` (${alt.weatherSummary.maxHeadwindKmh} km/h)` : ''}
                          </dd>
                        </div>
                        <div>
                          <dt>{tr('Geçiş ücreti', 'Toll total', 'Maut gesamt')}</dt>
                          <dd>
                            {!isViewer
                              ? alt.tollSummary.completeTotalAmount != null
                                ? moneyFmt(alt.tollSummary.completeTotalAmount, alt.tollSummary.currency)
                                : alt.tollSummary.coverageStatus === 'PARTIAL' && Number(alt.tollSummary.knownTotalAmount) > 0
                                  ? tr('Kısmi', 'Partial', 'Teilbetrag') + ' · ' + moneyFmt(alt.tollSummary.knownTotalAmount, alt.tollSummary.currency)
                                  : '—'
                              : tr('Gizli (VIEWER)', 'Redacted (VIEWER)', 'Geschützt (VIEWER)')}
                            {' · '}
                            <small>{enumText(alt.tollSummary.coverageStatus)}</small>
                          </dd>
                        </div>
                        {!isViewer && econ && !econ.redactedByRole && (
                          <>
                            <div>
                              <dt>{tr('Yakıt (Çevre farkı)', 'Fuel (Env delta)', 'Kraftstoff (Umwelt-Delta)')}</dt>
                              <dd>
                                {econ.fuelLitres ? `${Number(econ.fuelLitres).toFixed(1)} L · ` : ''}
                                {moneyFmt(econ.fuelCost, econ.currency)}
                                {alt.environmentalFuelImpact?.totalDeltaLitres ? ` (${Number(alt.environmentalFuelImpact.totalDeltaLitres) >= 0 ? '+' : ''}${alt.environmentalFuelImpact.totalDeltaLitres} L est.)` : ''}
                              </dd>
                            </div>
                            <div>
                              <dt>{tr('Toplam maliyet', 'Total cost', 'Gesamtkosten')}</dt>
                              <dd>{moneyFmt(econ.totalCost, econ.currency)}</dd>
                            </div>
                            <div>
                              <dt>{tr('Tahmini kâr', 'Estimated profit', 'Geschätzter Gewinn')}</dt>
                              <dd>
                                <strong>{moneyFmt(econ.profit, econ.currency)}</strong>
                                {econ.margin ? ` (${(Number(econ.margin) * 100).toFixed(1)}%)` : ''}
                              </dd>
                            </div>
                            <div>
                              <dt>{tr('Kâr / km · Kâr / gün', 'Profit / km · day', 'Gewinn / km · Tag')}</dt>
                              <dd>{moneyFmt(econ.profitPerKm, econ.currency)} · {moneyFmt(econ.profitPerDay, econ.currency)}</dd>
                            </div>
                          </>
                        )}
                      </dl>

                      {alt.statusMatrix && (
                        <div className="route-status-matrix" aria-label={tr('Kapsam matrisi', 'Coverage status matrix', 'Statusmatrix')}>
                          <small className="matching-status-badge">{tr('Rota:', 'Route:', 'Route:')} {enumText(demo || alt.dataSourceKind !== 'LIVE_PROVIDER' ? alt.dataSourceKind : alt.statusMatrix.routeAccuracy)}</small>
                          <small className="matching-status-badge">{tr('Toll:', 'Toll:', 'Maut:')} {enumText(alt.statusMatrix.tollCoverage)}</small>
                          <small className="matching-status-badge">{tr('Trafik:', 'Traffic:', 'Verkehr:')} {enumText(alt.statusMatrix.trafficCoverage)}</small>
                          <small className="matching-status-badge">{tr('Hava:', 'Weather:', 'Wetter:')} {enumText(alt.statusMatrix.weatherCoverage)}</small>
                          <small className="matching-status-badge">{tr('Sürücü:', 'Driver:', 'Fahrer:')} {enumText(alt.statusMatrix.legalCompliance)}</small>
                        </div>
                      )}

                      {alt.warnings.length > 0 && (
                        <p className="finance-meta route-alt-warnings">
                          <AlertTriangle size={14} aria-hidden="true" />
                          {alt.warnings.map(enumText).join(' · ')}
                        </p>
                      )}

                      <div className="private-actions">
                        <Button
                          type="button"
                          className={isSel ? '' : 'secondary'}
                          aria-pressed={isSel}
                          onClick={() => setSelectedAltId(alt.alternativeId)}
                        >
                          {isSel
                            ? tr('Haritada seçili', 'Selected on map', 'Auf Karte ausgewählt')
                            : tr('Bu rotayı seç', 'Select route', 'Route auswählen')}
                        </Button>
                        {!isViewer && onTransferToFinance &&
                          (!alt.warnings.includes('MARMARA_OSM_UNVERIFIED') || alt.legs.some(l => l.legKind === 'EMPTY_APPROACH')) && (
                          <Button
                            type="button"
                            className="secondary"
                            onClick={() =>
                              onTransferToFinance({
                                vehicleId: activeVehicle?.id,
                                trailerId: activeTrailer?.id ?? null,
                                driverId: activeDriver?.id ?? null,
                                currency,
                                loadedKm: alt.loadedDistanceKm.toFixed(0),
                                emptyKm: alt.emptyDistanceKm.toFixed(0),
                                driveHours: (alt.totalDrivingMinutes / 60).toFixed(2),
                                tollAmount: alt.tollSummary.completeTotalAmount ?? undefined,
                                routeLabel: alt.label,
                              })
                            }
                          >
                            <Calculator size={15} aria-hidden="true" />
                            {tr('CPIE detayına aktar', 'Transfer to CPIE', 'In CPIE übernehmen')}
                          </Button>
                        )}
                      </div>
                    </article>
                  );
                })
              )}
            </section>
          </div>

          {routeResult.alternatives.length > 0 && (
            <RouteEconomicsPanel
              alternatives={routeResult.alternatives}
              selectedAlternativeId={selectedAlt?.alternativeId ?? null}
              onSelectAlternative={id => setSelectedAltId(id)}
              departureAtIso={departureDate ? (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(departureDate) ? new Date(`${departureDate}:00+03:00`).toISOString() : new Date(departureDate).toISOString()) : undefined}
              smartRestPlanByAlt={smartRestPlanByAlt}
              revenueTry={!isViewer && revenue.trim() ? revenue.trim() : null}
              isViewer={isViewer}
              demo={demo}
              organizationId={orgId}
              parentDataSourceKind={routeResult.dataSourceKind}
              provenanceVerified={routeResult.provenanceEvidence?.verified === true}
            />
          )}

          {/* Detail Tabs */}
          {selectedAlt && (
            <section className="private-panel route-details-panel">
              <div className="private-actions market-toolbar" role="tablist">
                {([
                  ['cpie', tr('CPIE Maliyet Dökümü', 'CPIE Cost Breakdown', 'CPIE-Kostenaufschlüsselung')],
                  ['tolls', tr('Geçiş Ücretleri ve Kısıtlar', 'Tolls & Restrictions', 'Maut & Beschränkungen')],
                  ['legs', tr('Bacaklar ve Segmentler', 'Legs & Segments', 'Etappen & Segmente')],
                  ['return', tr('Dönüş Yükü Senaryosu', 'Return Load Analysis', 'Rückladungs-Analyse')],
                  ['coverage', tr('Sağlayıcı ve Ülke Matrisi', 'Provider & Coverage Matrix', 'Anbieter- & Länder-Matrix')],
                ] as const).map(([tabId, label]) => (
                  <Button
                    key={tabId}
                    type="button"
                    role="tab"
                    aria-selected={detailTab === tabId}
                    className={detailTab === tabId ? '' : 'secondary'}
                    onClick={() => setDetailTab(tabId)}
                  >
                    {label}
                  </Button>
                ))}
              </div>

              {detailTab === 'cpie' && (
                isViewer ? (
                  <p className="finance-meta" role="status">
                    {tr(
                      'VIEWER rolü şirket özel maliyet ve kâr verilerine erişemez.',
                      'VIEWER role cannot access private company cost and profit figures.',
                      'Die Rolle VIEWER hat keinen Zugriff auf unternehmensinterne Kosten- und Gewinndaten.',
                    )}
                  </p>
                ) : selectedAlt.economicSummary ? (
                  <div className="route-tab-content">
                    <p className="finance-meta">
                      {tr('Kapsam', 'Scope', 'Umfang')}: <strong>{selectedAlt.economicSummary.economicScope}</strong> ·{' '}
                      {tr('Kanıt', 'Evidence', 'Evidenz')}: <strong>{selectedAlt.economicSummary.evidence}</strong> ·{' '}
                      {tr(
                        'Bu rota yalnızca sağlayıcının döndürdüğü alternatifler arasında karşılaştırılmıştır (küresel ağ optimumu iddiası değildir).',
                        'Compared strictly among provider-returned alternatives (not a proven global road-network optimum).',
                        'Nur zwischen den vom Anbieter gelieferten Alternativen verglichen (kein globales Optimum).',
                      )}
                    </p>
                    <details className="route-detail-accordion" open>
                      <summary>{tr('CPIE maliyet kalemleri', 'CPIE cost line items', 'CPIE-Kostenpositionen')}</summary>
                      <div className="route-table-scroll">
                        <table className="route-data-table">
                          <thead>
                            <tr>
                              <th>{tr('Kalem', 'Category', 'Position')}</th>
                              <th>{tr('Durum', 'Status', 'Status')}</th>
                              <th>{tr('Miktar', 'Quantity', 'Menge')}</th>
                              <th>{tr('Birim Fiyat', 'Unit Price', 'Einzelpreis')}</th>
                              <th>{tr('Tutar', 'Amount', 'Betrag')}</th>
                              <th>{tr('Kaynak / Güven', 'Source / Confidence', 'Quelle / Konfidenz')}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {selectedAlt.economicSummary.lines.map(line => (
                              <tr key={line.category}>
                                <td>{line.category}</td>
                                <td>{line.status}</td>
                                <td>{line.quantity ?? '—'} {line.unit ?? ''}</td>
                                <td>{line.unitPrice ?? '—'}</td>
                                <td>{moneyFmt(line.amount, line.currency)}</td>
                                <td>{line.source?.label ?? '—'} ({line.confidence})</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </details>

                    {selectedAlt.scenarios && selectedAlt.scenarios.length > 0 && (
                      <>
                        <h2>
                          {tr(
                            'Duyarlılık Senaryoları (Kalibreli Olasılık / P10-P50-P90 Değildir)',
                            'Sensitivity Scenarios (Not Calibrated Probability / No P10-P50-P90)',
                            'Sensitivitätsszenarien (Keine kalibrierte Wahrscheinlichkeit / Kein P10-P50-P90)',
                          )}
                        </h2>
                        <div className="route-scenarios-grid">
                          {selectedAlt.scenarios.map(sc => (
                            <div key={sc.scenarioKind} className="private-panel" style={{ padding: '10px' }}>
                              <strong>{sc.label}</strong>
                              <dl className="finance-compact">
                                <div><dt>{tr('Takvimsel süre', 'Calendar time', 'Gesamtdauer')}</dt><dd>{formatDuration(sc.totalCalendarMinutes)}</dd></div>
                                <div><dt>{tr('Yakıt', 'Fuel', 'Kraftstoff')}</dt><dd>{sc.fuelLitres ?? '—'} L</dd></div>
                                <div><dt>{tr('Toplam maliyet', 'Total cost', 'Gesamtkosten')}</dt><dd>{moneyFmt(sc.totalCost, selectedAlt.economicSummary!.currency)}</dd></div>
                                <div><dt>{tr('Tahmini kâr', 'Est. profit', 'Gesch. Gewinn')}</dt><dd><strong>{moneyFmt(sc.profit, selectedAlt.economicSummary!.currency)}</strong></dd></div>
                              </dl>
                              <p className="finance-meta" style={{ margin: '4px 0 0' }}>{sc.assumptions.join(' · ')}</p>
                            </div>
                          ))}
                        </div>
                      </>
                    )}

                    {selectedAlt.economicSummary.countryAllocation.length > 0 && (
                      <details className="route-detail-accordion">
                        <summary>{tr('Ülke bazlı maliyet dağılımı (muhasebe dağıtımı — toplama eklenmez)', 'Country cost allocation (accounting breakdown)', 'Länderkostenverteilung (Aufschlüsselung)')}</summary>
                        <div className="route-table-scroll">
                          <table className="route-data-table">
                            <thead>
                              <tr>
                                <th>{tr('Ülke', 'Country', 'Land')}</th>
                                <th>{tr('Mesafe', 'Distance', 'Distanz')}</th>
                                <th>{tr('Doğrudan Toll', 'Direct Toll', 'Direkte Maut')}</th>
                                <th>{tr('Yakıt Payı', 'Allocated Fuel', 'Kraftstoffanteil')}</th>
                                <th>{tr('Sabit/Süre Payı', 'Fixed/Time Share', 'Fix-/Zeitanteil')}</th>
                                <th>{tr('Toplam Pay', 'Total Share', 'Gesamtanteil')}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {selectedAlt.economicSummary.countryAllocation.map(ca => (
                                <tr key={ca.countryCode}>
                                  <td>{ca.countryCode}</td>
                                  <td>{ca.distanceKm} km ({(Number(ca.distanceShareRatio) * 100).toFixed(1)}%)</td>
                                  <td>{moneyFmt(ca.directTollAmount, ca.currency)}</td>
                                  <td>{moneyFmt(ca.allocatedFuelAmount, ca.currency)}</td>
                                  <td>{moneyFmt(ca.allocatedFixedAndTimeAmount, ca.currency)}</td>
                                  <td>{moneyFmt(ca.totalAllocatedAmount, ca.currency)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </details>
                    )}
                  </div>
                ) : null
              )}

              {detailTab === 'tolls' && (
                <div className="route-tab-content">
                  <p className="finance-meta">
                    {tr('Toll Kapsamı', 'Toll Coverage', 'Mautabdeckung')}: <strong>{enumText(selectedAlt.tollSummary.coverageStatus)}</strong> ·{' '}
                    {tr('Ücretsiz Doğrulanmış Yol', 'Verified Free Road', 'Verifiziert mautfrei')}: {selectedAlt.tollSummary.verifiedFreeRoadKm} km ·{' '}
                    {tr('Bilinmeyen Toll Yolu', 'Unknown Toll Road', 'Unbekannte Mautstrecke')}: {selectedAlt.tollSummary.unknownTollKm} km
                    {selectedAlt.tollSummary.coverageStatus === 'PARTIAL' && selectedAlt.tollSummary.completeTotalAmount === null ? (
                      <> · <strong>{tr('Kısmi bilinen tutar', 'Known partial total', 'Bekannter Teilbetrag')}</strong> ({tr('eksiksiz toplam bilinmiyor', 'complete total unknown', 'Gesamtbetrag unbekannt')})</>
                    ) : null}
                  </p>
                  <details className="route-detail-accordion" open>
                    <summary>{tr('Geçiş ücreti olayları', 'Toll charge events', 'Mautereignisse')} ({selectedAlt.tollSummary.events.length})</summary>
                    <div className="route-table-scroll">
                      <table className="route-data-table">
                        <thead>
                          <tr>
                            <th>{tr('Ülke', 'Country', 'Land')}</th>
                            <th>{tr('İşletmeci', 'Operator', 'Betreiber')}</th>
                            <th>{tr('Tür', 'Type', 'Typ')}</th>
                            <th>{tr('Tutar', 'Amount', 'Betrag')}</th>
                            <th>{tr('Vinyet Sahipliği', 'Vignette Ownership', 'Vignettenstatus')}</th>
                            <th>{tr('Tarife / Geçiş', 'Tariff / Crossing', 'Tarif / Durchfahrt')}</th>
                            <th>{tr('Kaynak', 'Source', 'Quelle')}</th>
                            <th>{tr('Kapsam', 'Coverage', 'Abdeckung')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selectedAlt.tollSummary.events.length === 0 ? (
                            <tr><td colSpan={8}>{tr('Geçiş ücreti olayı yok.', 'No toll charge events.', 'Keine Mautereignisse.')}</td></tr>
                          ) : (
                            selectedAlt.tollSummary.events.map(ev => (
                              <tr key={ev.chargeEventId}>
                                <td>{ev.country}</td>
                                <td>{ev.operator}</td>
                                <td>{enumText(ev.chargeType)}</td>
                                <td>{ev.normalizedAmount !== null ? moneyFmt(ev.normalizedAmount, ev.normalizedCurrency) : 'UNAVAILABLE'}</td>
                                <td>{enumText(ev.vignetteOwnership)}</td>
                                <td>
                                  <span>{ev.tariffVersion ?? '—'}</span>
                                  {ev.crossingAt ? <><br /><small>{ev.crossingAt.slice(0, 16).replace('T', ' ')}</small></> : null}
                                </td>
                                <td>
                                  <small>{ev.source}</small>
                                  {ev.taxBasis ? <><br /><small>{ev.taxBasis}</small></> : null}
                                </td>
                                <td>{enumText(ev.coverageStatus)}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </details>

                  <h2>{tr('Araç ve Yük Kısıt Kontrolleri (Yasal İzin Yerine Geçmez)', 'Vehicle & Cargo Restriction Checks (Not Full Legal Compliance)', 'Fahrzeug- & Ladungsbeschränkungen')}</h2>
                  <dl className="finance-compact">
                    {([
                      ['HEIGHT', selectedAlt.restrictions.height],
                      ['WIDTH', selectedAlt.restrictions.width],
                      ['LENGTH', selectedAlt.restrictions.length],
                      ['WEIGHT', selectedAlt.restrictions.totalWeight],
                      ['AXLE_LOAD', selectedAlt.restrictions.axleLoad],
                      ['TRUCK_BAN', selectedAlt.restrictions.truckBan],
                      ['ADR_TUNNEL', selectedAlt.restrictions.adrTunnel],
                      ['LOW_EMISSION_ZONE', selectedAlt.restrictions.lowEmissionZone],
                    ] as const).map(([dim, status]) => (
                      <div key={dim}>
                        <dt>{enumText(dim)}</dt>
                        <dd>{enumText(status)}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}

              {detailTab === 'legs' && (
                <div className="route-tab-content">
                  {selectedAlt.legs.map(leg => (
                    <div key={leg.legId} className="private-panel route-leg-card">
                      <strong>{enumText(leg.legKind)}</strong> · {leg.origin.city ?? '—'} → {leg.destination.city ?? '—'} ·{' '}
                      {leg.distanceKm} km · {formatDuration(leg.drivingMinutes)} · {leg.payloadKg.toLocaleString(locale)} kg
                      <p className="finance-meta">
                        {tr('Kalkış', 'Departure', 'Abfahrt')}: {leg.departureAt} ·{' '}
                        {tr('Tahmini Varış (Sürücü molası hariç)', 'ETA (Driver rest excluded)', 'Ankunft (ohne Lenkzeitpausen)')}: {leg.arrivalAt}
                      </p>
                      {leg.segments.length > 0 && (
                        <details className="route-detail-accordion">
                          <summary>{tr('Yol segmentleri ve ETA detayı', 'Road segments & ETA details', 'Straßensegmente & ETA-Details')} ({leg.segments.length})</summary>
                          <div className="route-table-scroll">
                            <table className="route-data-table">
                              <thead>
                                <tr>
                                  <th>#</th>
                                  <th>{tr('Ülke', 'Country', 'Land')}</th>
                                  <th>{tr('Yol', 'Road', 'Straße')}</th>
                                  <th>{tr('Mesafe', 'Distance', 'Distanz')}</th>
                                  <th>{tr('Segment ETA / Hava Örnekleme', 'Segment ETA / Weather Hook', 'Segment-ETA / Wetterzeit')}</th>
                                </tr>
                              </thead>
                              <tbody>
                                {leg.segments.map(seg => (
                                  <tr key={seg.segmentId}>
                                    <td>{seg.sequence + 1}</td>
                                    <td>{seg.countryCode}</td>
                                    <td>{seg.roadName ?? seg.roadClass}</td>
                                    <td>{seg.distanceKm} km</td>
                                    <td>
                                      {seg.localEntryIso ?? seg.weatherSampleAtIso} ({seg.localTimeZone ?? 'UTC'})
                                      {seg.weatherSample?.temperatureC != null ? ` · ${seg.weatherSample.temperatureC}°C` : ''}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </details>
                      )}
                    </div>
                  ))}
                  {selectedAlt.driverCompliance && selectedAlt.driverCompliance.scheduledEvents.length > 0 && (
                    <div className="private-panel route-rest-schedule-card">
                      <strong>
                        {tr('Sürücü Mola ve Dinlenme Planı', 'Driver Break & Rest Schedule', 'Lenk- & Ruhezeitenplan')} ({selectedAlt.driverCompliance.ruleVersion})
                      </strong>
                      <div className="route-table-scroll">
                        <table className="route-data-table">
                          <thead>
                            <tr>
                              <th>{tr('Tür', 'Event', 'Ereignis')}</th>
                              <th>{tr('Yerel Başlangıç', 'Local Start', 'Lokaler Start')}</th>
                              <th>{tr('Süre', 'Duration', 'Dauer')}</th>
                              <th>{tr('Dayanak', 'Reference', 'Rechtsgrundlage')}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {selectedAlt.driverCompliance.scheduledEvents.map(ev => (
                              <tr key={ev.eventId}>
                                <td>{ev.kind}</td>
                                <td>{ev.localStartIso} ({ev.localTimeZone})</td>
                                <td>{ev.durationMinutes} min</td>
                                <td>{ev.legalReference}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                  <SmartRestPanel
                    alternative={selectedAlt}
                    departureAtUtc={departureDate ? (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(departureDate) ? new Date(`${departureDate}:00+03:00`).toISOString() : new Date(departureDate).toISOString()) : '2026-12-15T05:00:00.000Z'}
                    promisedDeliveryAtUtc={promisedDeliveryAt ? `${promisedDeliveryAt}:00Z` : null}
                    regime={driverRegime}
                    historyKnown={driverHistoryKnown}
                    dailyUsedMinutes={Number(driverDailyUsedMin) || 0}
                    vehicle={
                      activeVehicle
                        ? {
                            vehicleType: activeVehicle.type,
                            heightMm: activeVehicle.registeredTechnical?.heightMm ?? null,
                            grossKg: activeVehicle.registeredTechnical?.maxCombinationKg ?? activeVehicle.registeredTechnical?.maxGrossKg ?? null,
                          }
                        : undefined
                    }
                    demo={demo}
                    isViewer={isViewer}
                    organizationId={orgId}
                    avoidTolls={avoidTolls}
                    avoidFerry={avoidFerry}
                    onRestStopsChange={setRestWaypoints}
                    onPlanChange={handleSmartRestPlanChange}
                    onRegimeChange={setDriverRegime}
                    onHistoryKnownChange={setDriverHistoryKnown}
                    onDailyUsedChange={m => setDriverDailyUsedMin(String(m))}
                    onDepartureChange={iso => setDepartureDate(iso.slice(0, 16))}
                  />
                  <FuelIntelligencePanel
                    alternative={selectedAlt}
                    departureAtUtc={departureDate ? (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(departureDate) ? new Date(`${departureDate}:00+03:00`).toISOString() : new Date(departureDate).toISOString()) : '2026-12-15T05:00:00.000Z'}
                    smartRestPlan={smartRestPlanByAlt[selectedAlt.alternativeId] ?? null}
                    vehicle={
                      activeVehicle
                        ? {
                            vehicleType: activeVehicle.type,
                            heightMm: activeVehicle.registeredTechnical?.heightMm ?? null,
                            grossKg: activeVehicle.registeredTechnical?.maxCombinationKg ?? activeVehicle.registeredTechnical?.maxGrossKg ?? null,
                          }
                        : undefined
                    }
                    payloadKg={Number(payloadKg) > 0 ? Number(payloadKg) : 0}
                    demo={demo}
                    isViewer={isViewer}
                    organizationId={orgId}
                    avoidTolls={avoidTolls}
                    avoidFerry={avoidFerry}
                    onFuelStopsChange={setFuelWaypoints}
                  />
                </div>
              )}

              {detailTab === 'return' && (
                <div className="route-tab-content">
                  <div className="finance-fields">
                    <FormField label={tr('Dönüş yükleme şehri', 'Return pickup city', 'Rückladung Abholort')}>
                      <input value={retPickupCity} onChange={e => setRetPickupCity(e.target.value)} />
                    </FormField>
                    <FormField label={tr('Dönüş yükleme ülkesi', 'Return pickup country', 'Rückladung Abholland')}>
                      <input maxLength={2} value={retPickupCountry} onChange={e => setRetPickupCountry(e.target.value.toUpperCase())} />
                    </FormField>
                    <FormField label={tr('Dönüş teslim şehri', 'Return delivery city', 'Rückladung Zielort')}>
                      <input value={retDeliveryCity} onChange={e => setRetDeliveryCity(e.target.value)} />
                    </FormField>
                    <FormField label={tr('Dönüş teslim ülkesi', 'Return delivery country', 'Rückladung Zielland')}>
                      <input maxLength={2} value={retDeliveryCountry} onChange={e => setRetDeliveryCountry(e.target.value.toUpperCase())} />
                    </FormField>
                    <FormField label={tr('Dönüş yükü (kg)', 'Return payload (kg)', 'Rückladung Gewicht (kg)')}>
                      <input type="number" value={retPayloadKg} onChange={e => setRetPayloadKg(e.target.value)} />
                    </FormField>
                    {!isViewer && (
                      <FormField label={tr('Dönüş navlunu', 'Return revenue', 'Rückladung Erlös')}>
                        <input value={retRevenue} onChange={e => setRetRevenue(e.target.value)} />
                      </FormField>
                    )}
                  </div>
                  <Button
                    type="button"
                    disabled={returnCompareMutation.isPending || !departureDate || !payloadKg || !retPayloadKg
                      || !retPickupCity.trim() || !retDeliveryCity.trim() || !retPickupCountry || !retDeliveryCountry}
                    onClick={() => returnCompareMutation.mutate()}
                  >
                    {tr('Senaryo A vs B Karşılaştır', 'Compare Scenario A vs B', 'Szenario A vs B vergleichen')}
                  </Button>
                  {returnResult && (
                    <div className="route-return-grid">
                      {returnResult.warnings.length > 0 && (
                        <p className="finance-meta" style={{ gridColumn: '1 / -1' }} role="status">
                          {returnResult.warnings.map(enumText).join(' · ')}
                        </p>
                      )}
                      <div className="private-panel">
                        <h2>{tr('Senaryo A · Gidiş + Boş Dönüş', 'Scenario A · Outbound + Empty Return', 'Szenario A · Hinfahrt + Leerrückfahrt')}</h2>
                        <dl className="finance-compact">
                          <div><dt>{tr('Toplam / Boş km', 'Total / Empty km', 'Gesamt / Leer km')}</dt><dd>{returnResult.scenarioA.totalKm ?? '—'} / {returnResult.scenarioA.emptyKm ?? '—'} km</dd></div>
                          {!isViewer && (
                            <>
                              <div><dt>{tr('Gidiş bacağı maliyeti', 'Outbound leg cost', 'Hinfahrtkosten')}</dt><dd>{moneyFmt(returnResult.scenarioA.outboundLegCost, returnResult.currency)}</dd></div>
                              <div><dt>{tr('Toplam kâr', 'Total profit', 'Gesamtgewinn')}</dt><dd>{moneyFmt(returnResult.scenarioA.profit, returnResult.currency)}</dd></div>
                            </>
                          )}
                        </dl>
                      </div>
                      <div className="private-panel">
                        <h2>{tr('Senaryo B · Gidiş + Dönüş Yükü', 'Scenario B · Outbound + Return Load', 'Szenario B · Hinfahrt + Rückladung')}</h2>
                        <dl className="finance-compact">
                          <div><dt>{tr('Toplam / Boş km', 'Total / Empty km', 'Gesamt / Leer km')}</dt><dd>{returnResult.scenarioB.totalKm ?? '—'} / {returnResult.scenarioB.emptyKm ?? '—'} km</dd></div>
                          <div><dt>{tr('Önlenen boş km', 'Avoided empty km', 'Vermiedene Leerkm')}</dt><dd>{returnResult.comparison.avoidedEmptyKm ?? '—'} km</dd></div>
                          {!isViewer && (
                            <>
                              <div><dt>{tr('Gidiş bacağı (korundu)', 'Outbound leg (preserved)', 'Hinfahrt (unverändert)')}</dt><dd>{moneyFmt(returnResult.scenarioB.outboundLegCost, returnResult.currency)}</dd></div>
                              <div><dt>{tr('Dönüşlü toplam sefer kârı', 'Total trip profit (with return)', 'Gesamtgewinn inkl. Rückladung')}</dt><dd>{moneyFmt(returnResult.comparison.totalTripProfitWithReturn, returnResult.currency)}</dd></div>
                              <div><dt>{tr('Dönüş yükü katkı kârı (artımlı)', 'Return contribution profit (incremental)', 'Rückladungs-Deckungsbeitrag (inkrementell)')}</dt><dd><strong>{moneyFmt(returnResult.comparison.returnContributionProfit, returnResult.currency)}</strong></dd></div>
                            </>
                          )}
                        </dl>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {detailTab === 'coverage' && providersData && (
                <div className="route-tab-content">
                  <h2>{tr('Sağlayıcı Yetenekleri ve Sağlık Durumu', 'Provider Capabilities & Health', 'Anbieter-Fähigkeiten & Status')}</h2>
                  <div className="route-table-scroll">
                    <table className="route-data-table">
                      <thead>
                        <tr>
                          <th>{tr('Sağlayıcı', 'Provider', 'Anbieter')}</th>
                          <th>{tr('Durum', 'Status', 'Status')}</th>
                          <th>{tr('Kamyon / Alternatif / Toll', 'Truck / Alt / Toll', 'Lkw / Alt / Maut')}</th>
                          <th>{tr('Trafik', 'Traffic', 'Verkehr')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {providersData.providers.map(({ capability, health }) => (
                          <tr key={capability.providerId}>
                            <td>{capability.displayName}</td>
                            <td>{health.status}</td>
                            <td>{capability.truckRouting ? '✓' : '—'} / {capability.alternativeRoutes ? '✓' : '—'} / {capability.tollCalculation ? '✓' : '—'}</td>
                            <td>{capability.trafficCapabilities}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <h2>{tr('Türkiye ve Avrupa Geçiş Ücreti Kapsam Matrisi', 'Turkey & Europe Toll Coverage Matrix', 'Türkei- & Europa-Mautabdeckungsmatrix')}</h2>
                  <div className="route-table-scroll">
                    <table className="route-data-table">
                      <thead>
                        <tr>
                          <th>{tr('Ülke', 'Country', 'Land')}</th>
                          <th>{tr('Kapsam Durumu', 'Coverage Status', 'Abdeckungsstatus')}</th>
                          <th>{tr('Mesafe / Vinyet / Köprü-Tünel', 'Distance / Vignette / Bridge-Tunnel', 'Strecke / Vignette / Brücke-Tunnel')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {providersData.countryTollMatrix.map(row => (
                          <tr key={row.countryCode}>
                            <td>{row.countryCode} · {locale === 'tr' ? row.countryNameTr : locale === 'de' ? row.countryNameDe : row.countryNameEn}</td>
                            <td>{enumText(row.supportStatus)}</td>
                            <td>{row.distanceTollSupported ? '✓' : '—'} / {row.vignetteSupported ? '✓' : '—'} / {row.bridgeTunnelSupported ? '✓' : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </section>
          )}
        </>
      )}
      {demo && (
        <section className="private-panel" aria-label={tr('Hazır rota senaryoları', 'Routing demo presets', 'Routen-Demoprofile')}>
          <details>
            <summary style={{ cursor: 'pointer', fontSize: '0.875rem', fontWeight: 600 }}>
              {tr('Hazır rota senaryoları (R1–R6 · gerçek Türkiye yol ağı)', 'Quick routing presets (R1–R6 · real Türkiye road network)', 'Routen-Profile (R1–R6 · echtes Türkei-Straßennetz)')}
            </summary>
            <p className="finance-meta" style={{ marginTop: 8 }}>
              {tr(
                'Bir senaryo seçerek kalkış, varış, ağırlık, tarih ve kısıtları tek tıkla doldurun; ardından mevcut rota motoruyla hesaplayın.',
                'Select a scenario to populate pickup, delivery, payload, date and restrictions in one click, then calculate using the existing routing engine.',
                'Wählen Sie ein Szenario aus, um alle Felder mit einem Klick auszufüllen und über die bestehende Routen-Engine zu berechnen.'
              )}
            </p>
            <div className="private-actions" style={{ marginTop: 10 }}>
              {ROUTING_DEMO_PRESETS.map(preset => (
                <Button
                  key={preset.id}
                  type="button"
                  className="secondary"
                  onClick={() => {
                    setPayloadKg(preset.payloadKg);
                    setRevenue(preset.revenue);
                    setCurrency(preset.currency);
                    setDepartureDate(preset.departureDate);
                    setPickupCity(preset.pickupCity);
                    setPickupCountry(preset.pickupCountry);
                    setPickupAddress(preset.pickupAddress);
                    setDeliveryCity(preset.deliveryCity);
                    setDeliveryCountry(preset.deliveryCountry);
                    setDeliveryAddress(preset.deliveryAddress);
                    setSelectedPickupCandidateId(undefined);
                    setSelectedDeliveryCandidateId(undefined);
                    setAvoidTolls(preset.avoidTolls);
                    setAvoidFerry(preset.avoidFerry);
                    setAvoidSwitzerland(preset.avoidSwitzerland);
                    setHasRoVignette(preset.hasRoVignette);
                  }}
                >
                  {preset.code} · {tr(preset.labelTr, preset.labelEn, preset.labelDe)}
                </Button>
              ))}
            </div>
          </details>
        </section>
      )}
    </div>
  );
}

function XIconOrWarn() {
  return <AlertTriangle size={13} aria-hidden="true" />;
}
