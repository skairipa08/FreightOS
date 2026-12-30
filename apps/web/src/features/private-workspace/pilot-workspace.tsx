'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import {
  driverPageSchema,
  financeCurrency,
  pilotCorridorCodeSchema,
  pilotDecisionEvaluateInputSchema,
  pilotDecisionEvaluateResponseSchema,
  pilotDecisionOutcomeInputSchema,
  pilotDecisionOutcomeSchema,
  pilotDecisionRecordViewSchema,
  pilotMetricsSummarySchema,
  pilotSecurityReadinessSchema,
  pilotTaxBasisSchema,
  vehiclePageSchema,
  type PilotDecisionEvaluateInput,
  type PilotDecisionEvaluateResponse,
} from '@freightos/contracts';
import { evaluatePilotDecision } from '@freightos/matching';
import { syntheticP02 } from '@freightos/cpie';
import { AlertTriangle, CheckCircle2, Compass, ShieldAlert, ShieldCheck, Truck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SourceTag, StatusBadge, Toast } from '@/components/ui/feedback';
import { FormField } from '@/components/ui/form-field';
import Link from 'next/link';
import { useMarketCopy } from './marketplace-copy';
import { useFinanceCopy } from './finance-copy';
import { useRoutingCopy } from './routing-copy';
import { OperationResult, type OperationContext } from './operations-ui';
import { useWorkspaceRequest } from './workspace-request';

const CORRIDOR_PRESETS = {
  GEMLIK_GEBZE: {
    startCity: 'Gemlik',
    startCountry: 'TR',
    finalCity: 'Gebze',
    finalCountry: 'TR',
    outPickupCity: 'Gemlik',
    outDeliveryCity: 'Gebze',
    outLoadedKm: '108',
    outDriveH: '1.8',
    outToll: '14.50',
    outRevenue: '420.00',
    emptyKm: '112',
    emptyDriveH: '1.9',
    emptyToll: '14.50',
    retLabel: 'Dilovası → Orhangazi',
    retPickupCity: 'Gebze',
    retDeliveryCity: 'Orhangazi',
    retApproachKm: '12',
    retLoadedKm: '88',
    retPostEmptyKm: '16',
    retDriveH: '1.8',
    retToll: '14.50',
    retRevenue: '360.00',
    altLabel: 'Tuzla → Gemlik',
    altPickupCity: 'Tuzla',
    altDeliveryCity: 'Gemlik',
    altApproachKm: '26',
    altLoadedKm: '116',
    altPostEmptyKm: '10',
    altDriveH: '2.3',
    altToll: '14.50',
    altRevenue: '410.00',
  },
  DUZCE_SAKARYA: {
    startCity: 'Düzce',
    startCountry: 'TR',
    finalCity: 'Sakarya',
    finalCountry: 'TR',
    outPickupCity: 'Düzce',
    outDeliveryCity: 'Arifiye',
    outLoadedKm: '74',
    outDriveH: '1.2',
    outToll: '4.20',
    outRevenue: '290.00',
    emptyKm: '76',
    emptyDriveH: '1.2',
    emptyToll: '4.20',
    retLabel: 'Arifiye → Düzce',
    retPickupCity: 'Arifiye',
    retDeliveryCity: 'Düzce',
    retApproachKm: '8',
    retLoadedKm: '74',
    retPostEmptyKm: '6',
    retDriveH: '1.3',
    retToll: '4.20',
    retRevenue: '250.00',
    altLabel: 'Hendek → Bolu',
    altPickupCity: 'Hendek',
    altDeliveryCity: 'Düzce',
    altApproachKm: '22',
    altLoadedKm: '48',
    altPostEmptyKm: '12',
    altDriveH: '1.4',
    altToll: '3.10',
    altRevenue: '215.00',
  },
} as const;

export function PilotWorkspace({ organization, userId, demo }: OperationContext) {
  const request = useWorkspaceRequest();
  const { tr, money, locale, errorText } = useMarketCopy();
  const { label: costLabel } = useFinanceCopy();
  const { enumText: routeLabel } = useRoutingCopy();
  const missingLabel = (code: string) => {
    switch (code) {
      case 'DRIVER_TACHOGRAPH_HISTORY':
        return tr('Doğrulanmış sürüş geçmişi', 'Verified driving history', 'Verifizierte Fahrhistorie');
      case 'FUEL_CURVE':
        return tr('Araç tüketim profili', 'Vehicle consumption profile', 'Fahrzeug-Verbrauchsprofil');
      case 'FUEL_PRICE':
        return tr('Yakıt fiyatı', 'Fuel price', 'Kraftstoffpreis');
      case 'FX_MISSING':
        return tr('Kur bilgisi', 'Exchange rate', 'Wechselkurs');
      default:
        return costLabel(code);
    }
  };
  const scenarioName = (key: string) => {
    switch (key) {
      case 'RETURN_EMPTY': return tr('Boş dönüş', 'Empty return', 'Leerrückfahrt');
      case 'ACCEPT_RETURN_OFFER': return tr('Mevcut dönüş teklifi', 'Existing return offer', 'Aktuelles Rückladeangebot');
      case 'ALTERNATIVE_OFFER': return tr('Alternatif teklif', 'Alternative offer', 'Alternativangebot');
      default: return key;
    }
  };
  const distance = new Intl.NumberFormat(locale, { style: 'unit', unit: 'kilometer', maximumFractionDigits: 1 });
  const duration = new Intl.NumberFormat(locale, { style: 'unit', unit: 'minute' });
  const client = useQueryClient();
  const orgId = organization.id;
  const isViewer = organization.role === 'VIEWER';
  const key = ['private', userId, 'pilot', orgId];

  const vehiclesQuery = useQuery({
    queryKey: [...key, 'vehicles'],
    queryFn: ({ signal }) => request('/vehicles?limit=50', vehiclePageSchema, { organizationId: orgId, signal }),
  });
  const driversQuery = useQuery({
    queryKey: [...key, 'drivers'],
    queryFn: ({ signal }) => request('/drivers?limit=50', driverPageSchema, { organizationId: orgId, signal }),
  });
  const metricsQuery = useQuery({
    queryKey: [...key, 'metrics'],
    enabled: !demo,
    queryFn: ({ signal }) => request('/pilot/metrics', pilotMetricsSummarySchema, { organizationId: orgId, signal }),
  });
  const securityQuery = useQuery({
    queryKey: [...key, 'security'],
    enabled: !demo,
    queryFn: ({ signal }) => request('/pilot/security-readiness', pilotSecurityReadinessSchema, { organizationId: orgId, signal }),
  });
  const decisionsQuery = useQuery({
    queryKey: [...key, 'decisions'],
    enabled: !demo,
    queryFn: ({ signal }) => request('/pilot/decisions', pilotDecisionRecordViewSchema.array(), { organizationId: orgId, signal }),
  });

  const motorVehicles = (vehiclesQuery.data?.items ?? []).filter(v => v.type !== 'TRAILER' && !v.archivedAt);
  const trailers = (vehiclesQuery.data?.items ?? []).filter(v => v.type === 'TRAILER' && !v.archivedAt);
  const drivers = (driversQuery.data?.items ?? []).filter(d => !d.archivedAt);

  const [corridorPreset, setCorridorPreset] = useState<'GEMLIK_GEBZE' | 'DUZCE_SAKARYA' | 'CUSTOM'>('GEMLIK_GEBZE');
  const [vehicleId, setVehicleId] = useState('');
  const [trailerId, setTrailerId] = useState('');
  const [driverId, setDriverId] = useState('');
  const [currency, setCurrency] = useState<'EUR' | 'TRY' | 'USD' | 'GBP'>('EUR');
  const [taxBasis, setTaxBasis] = useState<'NET' | 'GROSS'>('NET');
  const [fuelPrice, setFuelPrice] = useState(demo ? '1.45' : '');
  const [driverHourlyCost, setDriverHourlyCost] = useState(demo ? '18.00' : '');
  const [driverHistoryDeclared, setDriverHistoryDeclared] = useState(false);

  const p0 = CORRIDOR_PRESETS.GEMLIK_GEBZE;
  const [startCity, setStartCity] = useState<string>(p0.startCity);
  const [finalCity, setFinalCity] = useState<string>(p0.finalCity);
  const [outRevenue, setOutRevenue] = useState<string>(p0.outRevenue);
  const [outLoadedKm, setOutLoadedKm] = useState<string>(p0.outLoadedKm);
  const [outDriveH, setOutDriveH] = useState<string>(p0.outDriveH);
  const [outToll, setOutToll] = useState<string>(p0.outToll);

  const [emptyKm, setEmptyKm] = useState<string>(p0.emptyKm);
  const [emptyDriveH, setEmptyDriveH] = useState<string>(p0.emptyDriveH);
  const [emptyToll, setEmptyToll] = useState<string>(p0.emptyToll);

  const [includeReturn, setIncludeReturn] = useState(true);
  const [retLabel, setRetLabel] = useState<string>(p0.retLabel);
  const [retPickupCity, setRetPickupCity] = useState<string>(p0.retPickupCity);
  const [retDeliveryCity, setRetDeliveryCity] = useState<string>(p0.retDeliveryCity);
  const [retApproachKm, setRetApproachKm] = useState<string>(p0.retApproachKm);
  const [retLoadedKm, setRetLoadedKm] = useState<string>(p0.retLoadedKm);
  const [retPostEmptyKm, setRetPostEmptyKm] = useState<string>(p0.retPostEmptyKm);
  const [retDriveH, setRetDriveH] = useState<string>(p0.retDriveH);
  const [retToll, setRetToll] = useState<string>(p0.retToll);
  const [retRevenue, setRetRevenue] = useState<string>(p0.retRevenue);

  const [includeAlt, setIncludeAlt] = useState(true);
  const [altLabel, setAltLabel] = useState<string>(p0.altLabel);
  const [altPickupCity, setAltPickupCity] = useState<string>(p0.altPickupCity);
  const [altDeliveryCity, setAltDeliveryCity] = useState<string>(p0.altDeliveryCity);
  const [altApproachKm, setAltApproachKm] = useState<string>(p0.altApproachKm);
  const [altLoadedKm, setAltLoadedKm] = useState<string>(p0.altLoadedKm);
  const [altPostEmptyKm, setAltPostEmptyKm] = useState<string>(p0.altPostEmptyKm);
  const [altDriveH, setAltDriveH] = useState<string>(p0.altDriveH);
  const [altToll, setAltToll] = useState<string>(p0.altToll);
  const [altRevenue, setAltRevenue] = useState<string>(p0.altRevenue);

  const [checkNextJob, setCheckNextJob] = useState(true);
  const [nextJobLabel, setNextJobLabel] = useState('Borusan Limanı · Gemlik');
  const [nextJobCity, setNextJobCity] = useState('Gemlik');
  const [nextJobLatest, setNextJobLatest] = useState('2026-12-15T16:30');
  const [nextJobApproachH, setNextJobApproachH] = useState('0.5');

  const [correctedFields, setCorrectedFields] = useState<string[]>([]);
  const [evalResult, setEvalResult] = useState<PilotDecisionEvaluateResponse | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [evalStartMs] = useState(() => Date.now());

  const activeVehicle = motorVehicles.find(v => v.id === vehicleId) ?? motorVehicles.find(v => v.type === 'TRACTOR') ?? motorVehicles[0];
  const activeTrailer = activeVehicle?.type === 'TRACTOR' ? (trailers.find(t => t.id === trailerId) ?? trailers[0] ?? null) : null;
  const activeDriver = drivers.find(d => d.id === driverId) ?? drivers[0] ?? null;

  function applyPreset(code: 'GEMLIK_GEBZE' | 'DUZCE_SAKARYA' | 'CUSTOM') {
    setCorridorPreset(code);
    if (code === 'CUSTOM') return;
    const p = CORRIDOR_PRESETS[code];
    setStartCity(p.startCity);
    setFinalCity(p.finalCity);
    setOutRevenue(p.outRevenue);
    setOutLoadedKm(p.outLoadedKm);
    setOutDriveH(p.outDriveH);
    setOutToll(p.outToll);
    setEmptyKm(p.emptyKm);
    setEmptyDriveH(p.emptyDriveH);
    setEmptyToll(p.emptyToll);
    setRetLabel(p.retLabel);
    setRetPickupCity(p.retPickupCity);
    setRetDeliveryCity(p.retDeliveryCity);
    setRetApproachKm(p.retApproachKm);
    setRetLoadedKm(p.retLoadedKm);
    setRetPostEmptyKm(p.retPostEmptyKm);
    setRetDriveH(p.retDriveH);
    setRetToll(p.retToll);
    setRetRevenue(p.retRevenue);
    setAltLabel(p.altLabel);
    setAltPickupCity(p.altPickupCity);
    setAltDeliveryCity(p.altDeliveryCity);
    setAltApproachKm(p.altApproachKm);
    setAltLoadedKm(p.altLoadedKm);
    setAltPostEmptyKm(p.altPostEmptyKm);
    setAltDriveH(p.altDriveH);
    setAltToll(p.altToll);
    setAltRevenue(p.altRevenue);
  }

  function trackCorrection(field: string) {
    setCorrectedFields(prev => (prev.includes(field) ? prev : [...prev, field]));
  }

  const evaluateMut = useMutation({
    mutationFn: async () => {
      if (!activeVehicle) throw new Error('Vehicle required');
      const day = '2026-12-15';
      const userSource = { label: 'USER_VERIFIED_PILOT_INPUT', evidence: 'C' as const, validOn: day };
      const payload: PilotDecisionEvaluateInput = pilotDecisionEvaluateInputSchema.parse({
        id: crypto.randomUUID(),
        corridorPreset,
        vehicleId: activeVehicle.id,
        trailerId: activeTrailer?.id ?? null,
        driverId: activeDriver?.id ?? null,
        startingCity: startCity,
        startingCountry: 'TR',
        finalDestinationCity: finalCity,
        finalDestinationCountry: 'TR',
        horizonStartAt: '2026-12-15T08:00:00Z',
        horizonEndAt: '2026-12-15T20:00:00Z',
        currency,
        taxBasis,
        fuelPrice: fuelPrice.trim() || undefined,
        fuelPriceSource: fuelPrice.trim() ? userSource : undefined,
        driverHourlyCost: driverHourlyCost.trim() || undefined,
        outboundTrip: {
          label: `${startCity} → ${finalCity} Gidiş`,
          pickupCity: startCity,
          pickupCountry: 'TR',
          deliveryCity: finalCity,
          deliveryCountry: 'TR',
          payloadKg: 18000,
          revenue: outRevenue.trim() || '0.00',
          currency,
          pickupWindowStart: '2026-12-15T08:00:00Z',
          deliveryWindowEnd: '2026-12-15T11:00:00Z',
          approachRoadKm: '0',
          loadedRoadKm: outLoadedKm.trim() || '0',
          postDeliveryEmptyRoadKm: '0',
          driveHours: outDriveH.trim() || '1',
          waitHours: '0.5',
          tollAmount: outToll.trim() || undefined,
          tollSource: outToll.trim() ? userSource : undefined,
          roadSource: userSource,
          isConfirmedContract: true,
          adr: false,
        },
        emptyReturnRoadKm: emptyKm.trim() || '0',
        emptyReturnDriveHours: emptyDriveH.trim() || '1',
        emptyReturnTollAmount: emptyToll.trim() || undefined,
        emptyReturnTollSource: emptyToll.trim() ? userSource : undefined,
        emptyReturnRoadSource: userSource,
        returnOffer: includeReturn
          ? {
              label: retLabel,
              pickupCity: retPickupCity,
              pickupCountry: 'TR',
              deliveryCity: retDeliveryCity,
              deliveryCountry: 'TR',
              payloadKg: 16000,
              revenue: retRevenue.trim() || '0.00',
              currency,
              pickupWindowStart: '2026-12-15T11:30:00Z',
              deliveryWindowEnd: '2026-12-15T15:00:00Z',
              approachRoadKm: retApproachKm.trim() || '0',
              loadedRoadKm: retLoadedKm.trim() || '0',
              postDeliveryEmptyRoadKm: retPostEmptyKm.trim() || '0',
              driveHours: retDriveH.trim() || '1',
              waitHours: '0.5',
              tollAmount: retToll.trim() || undefined,
              tollSource: retToll.trim() ? userSource : undefined,
              roadSource: userSource,
              isConfirmedContract: false,
              adr: false,
            }
          : undefined,
        alternativeOffer: includeAlt
          ? {
              label: altLabel,
              pickupCity: altPickupCity,
              pickupCountry: 'TR',
              deliveryCity: altDeliveryCity,
              deliveryCountry: 'TR',
              payloadKg: 17000,
              revenue: altRevenue.trim() || '0.00',
              currency,
              pickupWindowStart: '2026-12-15T11:30:00Z',
              deliveryWindowEnd: '2026-12-15T16:00:00Z',
              approachRoadKm: altApproachKm.trim() || '0',
              loadedRoadKm: altLoadedKm.trim() || '0',
              postDeliveryEmptyRoadKm: altPostEmptyKm.trim() || '0',
              driveHours: altDriveH.trim() || '1',
              waitHours: '0.5',
              tollAmount: altToll.trim() || undefined,
              tollSource: altToll.trim() ? userSource : undefined,
              roadSource: userSource,
              isConfirmedContract: false,
              adr: false,
            }
          : undefined,
        nextConfirmedJob: checkNextJob
          ? {
              label: nextJobLabel,
              originCity: nextJobCity,
              originCountry: 'TR',
              pickupEarliestAt: '2026-12-15T14:00:00Z',
              pickupLatestAt: `${nextJobLatest}:00Z`,
              approachFromFinalDestKm: '8',
              approachDriveHours: nextJobApproachH.trim() || undefined,
            }
          : undefined,
        driverHistoryKnown: false,
        driverRegime: 'EU_561_2006',
        driverDailyUsedMinutes: 0,
        evaluationStartedAtMs: evalStartMs,
        userCorrectedFields: correctedFields,
        persistRecord: !demo,
      });

      if (demo) {
        const toMatchingVehicle = (v: typeof activeVehicle) => ({
          ...v,
          status: v.baseStatus,
          locationSource: null,
        });
        return evaluatePilotDecision(payload, {
          vehicle: toMatchingVehicle(activeVehicle),
          trailer: activeTrailer ? toMatchingVehicle(activeTrailer) : null,
          vehiclePlate: activeVehicle.plate,
          trailerPlate: activeTrailer?.plate ?? null,
          curve: syntheticP02,
          fuelPrice: payload.fuelPrice,
          fuelPriceCurrency: currency,
          driverHourlyCost: payload.driverHourlyCost,
          driverCurrency: currency,
          commission: '0',
          restrictedByRole: isViewer,
          evaluatedAtIso: new Date().toISOString(),
          decisionId: null,
        });
      }

      return request('/pilot/decision-evaluate', pilotDecisionEvaluateResponseSchema, {
        method: 'POST',
        body: payload,
        organizationId: orgId,
      });
    },
    onSuccess: res => {
      setEvalResult(res);
      if (!demo) {
        void client.invalidateQueries({ queryKey: [...key, 'metrics'] });
        void client.invalidateQueries({ queryKey: [...key, 'decisions'] });
      }
    },
  });

  const outcomeMut = useMutation({
    mutationFn: (form: FormData) => {
      if (!evalResult?.decisionId) throw new Error('No persisted decision');
      const body = pilotDecisionOutcomeInputSchema.parse({
        outcome: form.get('outcome'),
        reason: String(form.get('reason') ?? '').trim(),
        userCorrectedFields: correctedFields,
      });
      return request(`/pilot/decisions/${evalResult.decisionId}/outcome`, pilotDecisionRecordViewSchema, {
        method: 'PATCH',
        body,
        organizationId: orgId,
      });
    },
    onSuccess: () => {
      setToast(tr('Pilot karar sonucu kaydedildi.', 'Pilot decision outcome recorded.', 'Pilot-Entscheidung gespeichert.'));
      void client.invalidateQueries({ queryKey: [...key, 'metrics'] });
      void client.invalidateQueries({ queryKey: [...key, 'decisions'] });
    },
  });

  return (
    <section className="pilot-workspace" data-testid="pilot-workspace">
      <div className="private-panel">
        <div className="private-section-head">
          <div className="private-actions">
            <Compass size={16} aria-hidden="true" />
            <strong>{tr('Pilot kapsamı: ADR dışı standart tenteli çekici-dorse FTL', 'Pilot scope: Non-ADR standard curtainsider tractor-trailer FTL', 'Pilotumfang: Nicht-ADR Standard-Planensattelzug FTL')}</strong>
          </div>
          <SourceTag kind={demo ? 'fixture' : 'estimate'}>
            {demo ? tr('Demo · Sentetik eğri', 'Demo · Synthetic curve', 'Demo · Synthetisch') : tr('Kullanıcı karayolu & CPIE', 'User road & CPIE', 'Manuelle Straße & CPIE')}
          </SourceTag>
        </div>
        <div className="private-actions market-toolbar" role="group" aria-label={tr('Pilot koridor seçimi', 'Pilot corridor preset', 'Pilotkorridor')}>
          {([
            ['GEMLIK_GEBZE', tr('1. Koridor: Gemlik–Orhangazi ↔ Gebze–Dilovası', 'Primary: Gemlik–Orhangazi ↔ Gebze–Dilovası', 'Primär: Gemlik–Orhangazi ↔ Gebze–Dilovası')],
            ['DUZCE_SAKARYA', tr('Yedek Koridor: Düzce ↔ Arifiye/Sakarya', 'Backup: Düzce ↔ Arifiye/Sakarya', 'Backup: Düzce ↔ Arifiye/Sakarya')],
            ['CUSTOM', tr('Özel Teklif Girişi', 'Custom Offer Input', 'Eigenes Angebot')],
          ] as const).map(([code, lbl]) => (
            <Button
              key={code}
              type="button"
              className={corridorPreset === code ? '' : 'secondary'}
              aria-pressed={corridorPreset === code}
              onClick={() => applyPreset(pilotCorridorCodeSchema.parse(code))}
            >
              {lbl}
            </Button>
          ))}
        </div>
      </div>

      {toast && <Toast>{toast}</Toast>}
      <OperationResult
        pending={vehiclesQuery.isPending || driversQuery.isPending}
        error={vehiclesQuery.error ?? driversQuery.error}
        retry={() => { void vehiclesQuery.refetch(); void driversQuery.refetch(); }}
      />

      {activeVehicle && (
        <form
          className="private-panel private-form"
          onSubmit={(e: FormEvent<HTMLFormElement>) => {
            e.preventDefault();
            evaluateMut.mutate();
          }}
        >
          <h2>{tr('1. Ortak Araç, Ufuk ve Maliyet Temeli', '1. Shared Asset, Horizon & Cost Basis', '1. Gemeinsame Fahrzeug-, Zeit- & Kostenbasis')}</h2>
          <div className="finance-fields">
            <FormField label={tr('Çekici / Araç', 'Vehicle', 'Fahrzeug')}>
              <select value={activeVehicle.id} onChange={e => setVehicleId(e.target.value)}>
                {motorVehicles.map(v => (
                  <option key={v.id} value={v.id}>{v.plate} · {v.type}</option>
                ))}
              </select>
            </FormField>
            {activeVehicle.type === 'TRACTOR' && (
              <FormField label={tr('Dorse (Tenteli)', 'Trailer (Curtainsider)', 'Auflieger')}>
                <select value={activeTrailer?.id ?? ''} onChange={e => setTrailerId(e.target.value)}>
                  <option value="">{tr('Dorse yok', 'No trailer', 'Kein Auflieger')}</option>
                  {trailers.map(t => (
                    <option key={t.id} value={t.id}>{t.plate} · {t.equipment ?? 'CURTAINSIDER'}</option>
                  ))}
                </select>
              </FormField>
            )}
            <FormField label={tr('Sürücü', 'Driver', 'Fahrer')}>
              <select value={activeDriver?.id ?? ''} onChange={e => setDriverId(e.target.value)}>
                <option value="">{tr('Seçilmedi', 'Unassigned', 'Nicht gewählt')}</option>
                {drivers.map(d => (
                  <option key={d.id} value={d.id}>{d.firstName} {d.lastName} · {d.licenseClass}</option>
                ))}
              </select>
            </FormField>
            <FormField label={tr('Başlangıç şehri', 'Starting city', 'Startstadt')}>
              <input value={startCity} onChange={e => { setStartCity(e.target.value); trackCorrection('startingCity'); }} required />
            </FormField>
            <FormField label={tr('Nihai hedef', 'Final destination', 'Endziel')}>
              <input value={finalCity} onChange={e => { setFinalCity(e.target.value); trackCorrection('finalDestination'); }} required />
            </FormField>
            <FormField label={tr('Para birimi', 'Currency', 'Währung')}>
              <select value={currency} onChange={e => setCurrency(financeCurrency.parse(e.target.value))}>
                {financeCurrency.options.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </FormField>
            <FormField label={tr('Vergi temeli', 'Tax basis', 'Steuerbasis')}>
              <select value={taxBasis} onChange={e => setTaxBasis(pilotTaxBasisSchema.parse(e.target.value))}>
                <option value="NET">{tr('KDV hariç', 'Excluding VAT', 'Ohne MwSt.')}</option>
                <option value="GROSS">{tr('KDV dâhil', 'Including VAT', 'Mit MwSt.')}</option>
              </select>
            </FormField>
          </div>
          {!isViewer && <details className="route-detail-accordion" id="pilot-cost-inputs">
            <summary>{tr('Yakıt ve sürücü maliyetleri', 'Fuel and driver costs', 'Kraftstoff- und Fahrerkosten')}</summary>
            {!demo && <p className="finance-meta">{tr('Boş alanlarda geçerli maliyet profili kullanılır.', 'Blank fields use the applicable cost profile.', 'Leere Felder verwenden das gültige Kostenprofil.')}</p>}
            <div className="finance-fields">
              <FormField label={tr('Yakıt fiyatı (/L)', 'Fuel price (/L)', 'Kraftstoffpreis (/L)')}>
                <input value={fuelPrice} onChange={e => { setFuelPrice(e.target.value); trackCorrection('fuelPrice'); }} />
              </FormField>
              <FormField label={tr('Sürücü saat ücreti', 'Driver hourly cost', 'Fahrer-Stundensatz')}>
                <input value={driverHourlyCost} onChange={e => { setDriverHourlyCost(e.target.value); trackCorrection('driverHourlyCost'); }} />
              </FormField>
            </div>
          </details>}

          <div className="pilot-scenarios-input-grid">
            <details className="route-detail-accordion" open onInvalid={event => { event.currentTarget.open = true; }}>
              <summary>{tr('Gidiş Seferi & Boş Dönüş (Senaryo 1)', 'Outbound & Empty Return (Scenario 1)', 'Hinweg & Leerrückfahrt (Szenario 1)')}</summary>
              <div className="finance-fields">
                <FormField label={tr('Gidiş yüklü km', 'Outbound km', 'Hinweg km')}>
                  <input value={outLoadedKm} onChange={e => setOutLoadedKm(e.target.value)} required />
                </FormField>
                {!isViewer && (
                  <FormField label={tr('Gidiş navlunu', 'Outbound revenue', 'Hinweg-Erlös')}>
                    <input value={outRevenue} onChange={e => setOutRevenue(e.target.value)} required />
                  </FormField>
                )}
                <FormField label={tr('Gidiş toll', 'Outbound toll', 'Hinweg-Maut')}>
                  <input value={outToll} onChange={e => { setOutToll(e.target.value); trackCorrection('outboundToll'); }} placeholder={tr('Girilmedi', 'Not entered', 'Nicht angegeben')} />
                </FormField>
                <FormField label={tr('Boş dönüş km', 'Empty return km', 'Leerrückfahrt km')}>
                  <input value={emptyKm} onChange={e => { setEmptyKm(e.target.value); trackCorrection('emptyReturnKm'); }} required />
                </FormField>
                <FormField label={tr('Boş dönüş süre (saat)', 'Empty drive (h)', 'Leerzeit (Std)')}>
                  <input value={emptyDriveH} onChange={e => setEmptyDriveH(e.target.value)} required />
                </FormField>
                <FormField label={tr('Boş dönüş toll', 'Empty return toll', 'Leerrückfahrt Maut')}>
                  <input value={emptyToll} onChange={e => { setEmptyToll(e.target.value); trackCorrection('emptyToll'); }} placeholder={tr('Girilmedi', 'Not entered', 'Nicht angegeben')} />
                </FormField>
              </div>
            </details>

            <details className="route-detail-accordion" onInvalid={event => { event.currentTarget.open = true; }}>
              <summary>{tr('Mevcut Dönüş Yükü Teklifi (Senaryo 2)', 'Existing Return Offer (Scenario 2)', 'Aktuelles Rücklade-Angebot (Szenario 2)')}</summary>
              <div className="private-actions pilot-scenario-toggle">
                  <label className="market-check">
                  <input type="checkbox" checked={includeReturn} onChange={e => setIncludeReturn(e.target.checked)} />
                  <span>{tr('Dahil et', 'Include', 'Einbeziehen')}</span>
                </label>
              </div>
              {includeReturn && (
                <div className="finance-fields">
                  <FormField label={tr('Teklif adı', 'Offer label', 'Angebot')}>
                    <input value={retLabel} onChange={e => setRetLabel(e.target.value)} required />
                  </FormField>
                  <FormField label={tr('Yaklaşma + Yüklü + Son boş km', 'Approach / Loaded / Post-empty km', 'Anfahrt / Last / Nach-Leer km')}>
                    <div className="private-actions">
                      <input aria-label="Approach km" value={retApproachKm} onChange={e => setRetApproachKm(e.target.value)} style={{ width: 64 }} />
                      <input aria-label="Loaded km" value={retLoadedKm} onChange={e => setRetLoadedKm(e.target.value)} style={{ width: 64 }} />
                      <input aria-label="Post-empty km" value={retPostEmptyKm} onChange={e => setRetPostEmptyKm(e.target.value)} style={{ width: 64 }} />
                    </div>
                  </FormField>
                  <FormField label={tr('Dönüş süre (saat)', 'Return drive (h)', 'Rückfahrzeit (Std)')}>
                    <input value={retDriveH} onChange={e => setRetDriveH(e.target.value)} required />
                  </FormField>
                  <FormField label={tr('Dönüş toll', 'Return toll', 'Rückweg-Maut')}>
                    <input value={retToll} onChange={e => { setRetToll(e.target.value); trackCorrection('returnToll'); }} placeholder={tr('Girilmedi', 'Not entered', 'Nicht angegeben')} />
                  </FormField>
                  {!isViewer && (
                    <FormField label={tr('Dönüş navlunu', 'Return revenue', 'Rückfracht')}>
                      <input value={retRevenue} onChange={e => { setRetRevenue(e.target.value); trackCorrection('returnRevenue'); }} required />
                    </FormField>
                  )}
                </div>
              )}
            </details>

            <details className="route-detail-accordion" onInvalid={event => { event.currentTarget.open = true; }}>
              <summary>{tr('Alternatif Teklif (Senaryo 3)', 'Alternative Offer (Scenario 3)', 'Alternativangebot (Szenario 3)')}</summary>
              <div className="private-actions pilot-scenario-toggle">
                  <label className="market-check">
                  <input type="checkbox" checked={includeAlt} onChange={e => setIncludeAlt(e.target.checked)} />
                  <span>{tr('Dahil et', 'Include', 'Einbeziehen')}</span>
                </label>
              </div>
              {includeAlt && (
                <div className="finance-fields">
                  <FormField label={tr('Alternatif adı', 'Alternative label', 'Alternativname')}>
                    <input value={altLabel} onChange={e => setAltLabel(e.target.value)} required />
                  </FormField>
                  <FormField label={tr('Yaklaşma + Yüklü + Son boş km', 'Approach / Loaded / Post-empty km', 'Anfahrt / Last / Nach-Leer km')}>
                    <div className="private-actions">
                      <input aria-label="Alt approach km" value={altApproachKm} onChange={e => setAltApproachKm(e.target.value)} style={{ width: 64 }} />
                      <input aria-label="Alt loaded km" value={altLoadedKm} onChange={e => setAltLoadedKm(e.target.value)} style={{ width: 64 }} />
                      <input aria-label="Alt post-empty km" value={altPostEmptyKm} onChange={e => setAltPostEmptyKm(e.target.value)} style={{ width: 64 }} />
                    </div>
                  </FormField>
                  <FormField label={tr('Alternatif süre (saat)', 'Alt drive (h)', 'Alt. Fahrzeit (Std)')}>
                    <input value={altDriveH} onChange={e => setAltDriveH(e.target.value)} required />
                  </FormField>
                  <FormField label={tr('Alternatif toll', 'Alt toll', 'Alt. Maut')}>
                    <input value={altToll} onChange={e => { setAltToll(e.target.value); trackCorrection('altToll'); }} placeholder={tr('Girilmedi', 'Not entered', 'Nicht angegeben')} />
                  </FormField>
                  {!isViewer && (
                    <FormField label={tr('Alternatif navlunu', 'Alt revenue', 'Alt. Erlös')}>
                      <input value={altRevenue} onChange={e => { setAltRevenue(e.target.value); trackCorrection('altRevenue'); }} required />
                    </FormField>
                  )}
                </div>
              )}
            </details>

            <details className="route-detail-accordion" onInvalid={event => { event.currentTarget.open = true; }}>
              <summary>{tr('Sonraki Kesin İşe Yetişme (Senaryo 4)', 'Next Confirmed Job Check (Scenario 4)', 'Nächster bestätigter Auftrag (Szenario 4)')}</summary>
              <div className="private-actions pilot-scenario-toggle">
                  <label className="market-check">
                  <input type="checkbox" checked={checkNextJob} onChange={e => setCheckNextJob(e.target.checked)} />
                  <span>{tr('Kontrol et', 'Check', 'Prüfen')}</span>
                </label>
              </div>
              {checkNextJob && (
                <div className="finance-fields">
                  <FormField label={tr('Sonraki kesin iş', 'Next confirmed job', 'Nächster Auftrag')}>
                    <input value={nextJobLabel} onChange={e => setNextJobLabel(e.target.value)} required />
                  </FormField>
                  <FormField label={tr('Yükleme şehri', 'Pickup city', 'Abholort')}>
                    <input value={nextJobCity} onChange={e => setNextJobCity(e.target.value)} required />
                  </FormField>
                  <FormField label={tr('Son yetişme zamanı (UTC)', 'Latest pickup (UTC)', 'Späteste Abholung (UTC)')}>
                    <input type="datetime-local" value={nextJobLatest} onChange={e => setNextJobLatest(e.target.value)} required />
                  </FormField>
                  <FormField label={tr('Yaklaşma sürüşü (saat)', 'Approach drive (h)', 'Anfahrtszeit (Std)')}>
                    <input value={nextJobApproachH} onChange={e => setNextJobApproachH(e.target.value)} />
                  </FormField>
                  <label className="market-check" style={{ alignSelf: 'end' }}>
                    <input type="checkbox" checked={driverHistoryDeclared} onChange={e => setDriverHistoryDeclared(e.target.checked)} />
                    <span>{tr('Sürüş geçmişini inceledim (sürücü beyanı)', 'I reviewed the driving history (self-declared)', 'Fahrhistorie eingesehen (Selbstauskunft)')}</span>
                  </label>
                  {driverHistoryDeclared && <p className="finance-meta">{tr('Takograf kaydı otomatik olarak doğrulanmadı.', 'Tachograph evidence remains unverified.', 'Der Fahrtenschreibernachweis bleibt ungeprüft.')}</p>}
                </div>
              )}
            </details>
          </div>

          {evaluateMut.error && <p role="alert">{errorText(evaluateMut.error)}</p>}
          <div className="private-actions">
            <Button type="submit" disabled={evaluateMut.isPending}>
              <Truck size={16} aria-hidden="true" />
              {evaluateMut.isPending
                ? tr('Senaryolar karşılaştırılıyor…', 'Comparing scenarios…', 'Szenarien werden verglichen…')
                : tr('4 Senaryoyu Karşılaştır', 'Compare 4 Scenarios', '4 Szenarien vergleichen')}
            </Button>
          </div>
        </form>
      )}

      {evalResult && (
        <section className="private-panel" aria-label={tr('Pilot karar karşılaştırması', 'Pilot decision comparison', 'Pilot-Entscheidungsvergleich')}>
          <div className="private-section-head">
            <div>
              <h2>{tr('2. Ekonomik & Operasyonel Karşılaştırma', '2. Economic & Operational Comparison', '2. Wirtschaftlicher & operativer Vergleich')}</h2>
            </div>
            <StatusBadge
              tone={
                evalResult.recommendationStatus === 'CLEAR_ECONOMIC_LEADER'
                  ? 'success'
                  : evalResult.recommendationStatus === 'VERIFICATION_REQUIRED'
                    ? 'warning'
                    : 'danger'
              }
            >
              {evalResult.recommendationStatus === 'CLEAR_ECONOMIC_LEADER'
                ? tr('Ekonomik açıdan önde', 'Leading economic estimate', 'Wirtschaftlich führende Schätzung')
                : evalResult.recommendationStatus === 'VERIFICATION_REQUIRED'
                  ? tr('Ek doğrulama gerekli', 'Further checks required', 'Weitere Prüfung erforderlich')
                  : tr('Eksik verilerle karar verilemedi', 'Decision withheld pending missing data', 'Entscheidung erst nach Datenergänzung')}
            </StatusBadge>
          </div>

          {evalResult.missingInformation.length > 0 && (
            <div className="matching-verification-box" role="status">
              <strong>
                <AlertTriangle size={14} aria-hidden="true" />{' '}
                {tr('Eksik veriler nedeniyle kesin olumlu öneri kısıtlandı:', 'Missing inputs prevent definitive recommendation:', 'Fehlende Daten verhindern eindeutige Empfehlung:')}
              </strong>{' '}
              {evalResult.missingInformation.map(missingLabel).join(', ')}
              {!evalResult.redactedByRole && <> · <a href="#pilot-cost-inputs">
                {tr('Maliyet girdilerine dön', 'Review cost inputs', 'Kosteneingaben prüfen')}
              </a></>}
              {!demo && ['OWNER', 'ADMIN'].includes(organization.role) && <> · <Link href={'/private-workspace?view=finance&financeSection=profiles'}>
                {tr('Maliyet profilleri', 'Cost profiles', 'Kostenprofile')}
              </Link></>}
            </div>
          )}

          <div className="route-table-scroll" role="region" tabIndex={0} aria-label={tr('Senaryo sonuçları', 'Scenario results', 'Szenarioergebnisse')} style={{ marginTop: 12 }}>
            <table className="route-data-table">
              <thead>
                <tr>
                  <th>{tr('Senaryo', 'Scenario', 'Szenario')}</th>
                  <th>{tr('Toplam / Boş km', 'Total / Empty km', 'Gesamt / Leer km')}</th>
                  <th>{tr('Sürüş ve bekleme', 'Driving and waiting', 'Fahrt und Wartezeit')}</th>
                  {!evalResult.redactedByRole && (
                    <>
                      <th>{tr('Toplam maliyet', 'Total cost', 'Gesamtkosten')}</th>
                      <th>{tr('Toplam Sefer Kârı', 'Total Trip Profit', 'Gesamtgewinn')}</th>
                      <th>{tr('Ek Katkı Kârı (vs Boş)', 'Incremental Contribution', 'Zusatz-Deckungsbeitrag')}</th>
                      <th>{tr('Kâr / Araç-Gün', 'Profit / Day', 'Gewinn / Tag')}</th>
                    </>
                  )}
                  <th>{tr('Sonraki Kesin İş', 'Next Confirmed Job', 'Nächster Auftrag')}</th>
                  <th>{tr('Eksik / Durum', 'Missing / Scope', 'Fehlend / Status')}</th>
                </tr>
              </thead>
              <tbody>
                {evalResult.scenarios.map(sc => (
                  <tr key={sc.scenarioKey} className={evalResult.recommendedScenarioKey === sc.scenarioKey ? 'is-selected' : undefined}>
                    <td>
                      <strong>{sc.scenarioKey === 'RETURN_EMPTY'
                        ? tr('Boş dönüş', 'Empty return', 'Leerrückfahrt') : sc.label}</strong>
                      <div className="finance-meta">{routeLabel(sc.dataSourceKind)}</div>
                    </td>
                    <td>{distance.format(Number(sc.totalDistanceKm))} ({distance.format(Number(sc.emptyDistanceKm))})</td>
                    <td>{sc.driveAndWaitMinutes === undefined ? '—' : duration.format(sc.driveAndWaitMinutes)}</td>
                    {!evalResult.redactedByRole && (
                      <>
                        <td>{money(sc.totalCost, evalResult.currency)}</td>
                        <td><strong>{sc.totalTripProfit !== null ? money(sc.totalTripProfit, evalResult.currency) : '—'}</strong></td>
                        <td><strong>{sc.incrementalContributionProfit !== null ? money(sc.incrementalContributionProfit, evalResult.currency) : '—'}</strong></td>
                        <td>{sc.profitPerVehicleDay !== null ? money(sc.profitPerVehicleDay, evalResult.currency) : '—'}</td>
                      </>
                    )}
                    <td>
                      <StatusBadge
                        tone={
                          sc.nextJobFeasibility.status === 'FEASIBLE_VERIFIED'
                            ? 'success'
                            : sc.nextJobFeasibility.status === 'INFEASIBLE'
                              ? 'danger'
                              : 'warning'
                        }
                      >
                        {sc.nextJobFeasibility.status === 'FEASIBLE_VERIFIED'
                          ? tr('Senaryoya göre zamanında', 'On time in this scenario', 'Im Szenario pünktlich')
                          : sc.nextJobFeasibility.status === 'INFEASIBLE'
                            ? tr('Senaryoya göre gecikiyor', 'Late in this scenario', 'Im Szenario verspätet')
                            : sc.nextJobFeasibility.status === 'AT_RISK'
                              ? tr('Zaman payı dar', 'Tight pickup window', 'Knapper Zeitpuffer')
                              : tr('Uygunluk doğrulanmadı', 'Feasibility unverified', 'Machbarkeit ungeprüft')}
                      </StatusBadge>
                      {sc.nextJobFeasibility.slackMinutes !== null && (
                        <div className="finance-meta">{duration.format(sc.nextJobFeasibility.slackMinutes)}</div>
                      )}
                    </td>
                    <td>
                      <div>{sc.economicScope === 'FULL'
                        ? tr('Tam maliyet kapsamı', 'Full cost scope', 'Vollkostenumfang')
                        : sc.economicScope === 'VARIABLE'
                          ? tr('Değişken maliyetler', 'Variable costs', 'Variable Kosten')
                          : tr('Maliyet kapsamı eksik', 'Cost scope incomplete', 'Kostenumfang unvollständig')}</div>
                      {sc.missingCosts.length > 0 && <small className="finance-meta">{sc.missingCosts.map(missingLabel).join(', ')}</small>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {!evalResult.redactedByRole && evalResult.decisionChangingCosts.length > 0 && (
            <div style={{ marginTop: 12 }}>
              <strong>{tr('Kararı değiştiren kritik maliyet farkları', 'Decision-changing cost deltas', 'Entscheidungsrelevante Kostendifferenzen')}:</strong>
              <ul className="account-records" style={{ marginTop: 6 }}>
                {evalResult.decisionChangingCosts.map((c, idx) => (
                  <li key={`${c.category}-${idx}`}>
                    <strong>{costLabel(c.category)}</strong>: {money(c.deltaAmount, evalResult.currency)} ({c.betweenScenarios.split(' -> ').map(scenarioName).join(' → ')})
                  </li>
                ))}
              </ul>
            </div>
          )}

          {!demo && evalResult.decisionId && !isViewer && (
            <form
              className="private-form"
              style={{ marginTop: 14 }}
              onSubmit={(e: FormEvent<HTMLFormElement>) => {
                e.preventDefault();
                outcomeMut.mutate(new FormData(e.currentTarget));
              }}
            >
              <strong>{tr('Karar sonucunu kaydet (Pilot ölçüm)', 'Record decision outcome (Pilot telemetry)', 'Entscheidungsergebnis erfassen')}</strong>
              <div className="finance-fields">
                <FormField label={tr('Seçilen karar', 'Decision outcome', 'Entscheidung')}>
                  <select name="outcome" defaultValue="ACCEPTED_RETURN">
                    {pilotDecisionOutcomeSchema.options.map(opt => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </FormField>
                <FormField label={tr('Kabul / ret gerekçesi', 'Accept / reject rationale', 'Begründung')}>
                  <input name="reason" required minLength={3} maxLength={300} placeholder={tr('Örn. Ek katkı kârı pozitif ve sonraki işe 90 dk pay var', 'e.g. Positive incremental profit with 90m buffer', 'z. B. Positiver Deckungsbeitrag')} />
                </FormField>
              </div>
              <Button type="submit" className="secondary" disabled={outcomeMut.isPending}>
                <CheckCircle2 size={15} aria-hidden="true" />
                {tr('Karar Sonucunu Kaydet', 'Save Outcome', 'Ergebnis speichern')}
              </Button>
            </form>
          )}
        </section>
      )}

      {!demo && (
        <div className="operations-overview-lists">
          <section className="private-panel">
            <div className="private-section-head">
              <h2>{tr('Pilot Ölçüm & Giriş Hedefleri', 'Pilot Telemetry & Entry Targets', 'Pilot-Telemetrie & Zielwerte')}</h2>
              <SourceTag kind="actual">{metricsQuery.data?.hasRealCustomerData ? tr('Kayıtlı veri', 'Recorded', 'Erfasst') : tr('Müşteri verisi yok', 'No real data yet', 'Noch keine Echtdaten')}</SourceTag>
            </div>
            {metricsQuery.data && (
              <>
                <p className="finance-meta">
                  {tr(
                    'Hedefler saha pilotu ölçütleridir; gerçek müşteri ve sefer verisi olmadan başarı olarak raporlanmaz.',
                    'Targets are pilot entry criteria and are never reported as achieved without real customer trip data.',
                    'Ziele sind Pilotkriterien und werden ohne echte Kundendaten nicht als erreicht gemeldet.',
                  )}
                </p>
                <ul className="account-records">
                  {metricsQuery.data.targets.map(tgt => (
                    <li key={tgt.key} className="private-section-head" style={{ marginBottom: 0 }}>
                      <div>
                        <strong>{tgt.targetLabel}</strong>
                        <div className="finance-meta">{tgt.currentValue}</div>
                      </div>
                      <StatusBadge tone={tgt.status === 'MET' ? 'success' : tgt.status === 'IN_PROGRESS' ? 'warning' : 'neutral'}>
                        {tgt.status}
                      </StatusBadge>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {decisionsQuery.data && decisionsQuery.data.length > 0 && (
              <p className="finance-meta" style={{ marginTop: 8 }}>
                {tr('Son karar kayıtları:', 'Recent logged decisions:', 'Letzte Entscheidungen:')} {decisionsQuery.data.length.toLocaleString(locale)}
              </p>
            )}
          </section>

          <section className="private-panel">
            <div className="private-section-head">
              <h2>{tr('Pilot Veri Güvenliği Kapısı', 'Pilot Data Security Readiness', 'Pilot-Datensicherheitsprüfung')}</h2>
              {securityQuery.data && (
                <StatusBadge tone={securityQuery.data.operationalDocumentsReady ? 'success' : 'warning'}>
                  {securityQuery.data.operationalDocumentsReady
                    ? tr('Tam Operasyonel Hazır', 'Operational Docs Ready', 'Operativ bereit')
                    : tr('Ekonomik Faz Hazır · Belge Yükleme Kapalı', 'Economic Phase Ready · Prod Docs Gated', 'Wirtschaftsphase bereit · Prod-Upload gesperrt')}
                </StatusBadge>
              )}
            </div>
            {securityQuery.data && (
              <ul className="account-records">
                {securityQuery.data.checks.map(chk => (
                  <li key={chk.key}>
                    <div className="private-section-head" style={{ marginBottom: 2 }}>
                      <strong>
                        {chk.status === 'READY' ? <ShieldCheck size={14} aria-hidden="true" /> : <ShieldAlert size={14} aria-hidden="true" />}{' '}
                        {chk.label}
                      </strong>
                      <StatusBadge tone={chk.status === 'READY' ? 'success' : chk.status === 'PARTIAL' ? 'warning' : 'danger'}>
                        {chk.status}
                      </StatusBadge>
                    </div>
                    <p className="finance-meta" style={{ margin: 0 }}>{chk.detail}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </section>
  );
}
