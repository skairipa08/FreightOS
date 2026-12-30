'use client';

import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { useWorkspaceRequest } from './workspace-request';

const statusSchema = z.object({
  organizationId: z.string(),
  baseCurrency: z.string(),
  hasVerifiedHistoricalBaseline: z.boolean(),
  tenantCounts: z.object({
    reconciledTripsWithProof: z.number(),
    vehicleCount: z.number(),
    invoiceCount: z.number(),
  }),
  productionGate: z.boolean(),
  noteTr: z.string(),
});

const savingsSchema = z.object({
  evidenceSource: z.string(),
  coverageStatus: z.string(),
  completedTripsInspected: z.number(),
  qualifiedBaselinePairs: z.number(),
  realized: z.string().nullable(),
  verifiedPotential: z.string().nullable(),
  hypothetical: z.string().nullable(),
  noteTr: z.string(),
});

const profitabilitySchema = z.object({
  baseCurrency: z.string(),
  coverageStatus: z.string(),
  ledgerEntriesCount: z.number(),
  receivableInvoicesCount: z.number(),
  unconvertedEntriesCount: z.number(),
  unconvertedInvoicesCount: z.number(),
  unconvertedCurrencies: z.array(z.string()),
  fxSettlementVariance: z.string(),
  customers: z.array(z.object({
    customerId: z.string(),
    revenue: z.string(),
    operatingCost: z.string(),
    operatingProfit: z.string(),
    operatingMarginPct: z.string().nullable(),
    unpaidReceivables: z.string(),
    incidentDenominatorTrips: z.number(),
  })),
  totals: z.object({
    revenue: z.string(),
    operatingCost: z.string(),
    operatingProfit: z.string(),
    unpaidReceivables: z.string(),
  }),
  reconciliation: z.object({
    reconciled: z.boolean(),
    groupByMatched: z.boolean(),
    revenueDeltaVsLedger: z.string(),
    costDeltaVsLedger: z.string(),
  }),
});

const actionsSchema = z.object({
  evidenceSource: z.string(),
  baseCurrency: z.string(),
  requiresHumanApproval: z.boolean(),
  autonomousExecutionAllowed: z.boolean(),
  actions: z.array(z.object({
    rank: z.number(),
    id: z.string(),
    category: z.string(),
    reasonCode: z.string(),
    evidenceSummary: z.string(),
    estimatedMonthlyImpact: z.string(),
    currency: z.string(),
    confidence: z.string(),
  })),
});

const vehiclesListSchema = z.object({
  items: z.array(z.object({ id: z.string(), plate: z.string() })),
});

const calibrationResultSchema = z.object({
  evidenceMode: z.string(),
  plate: z.string(),
  status: z.string(),
  litresPer100Km: z.string().nullable(),
  acceptedLitres: z.string().nullable(),
  acceptedKm: z.string().nullable(),
  intervalsAccepted: z.number(),
  rejected: z.array(z.object({ id: z.string(), reason: z.string() })),
});

const forecastResultSchema = z.object({
  currency: z.string(),
  evidenceMode: z.string(),
  label: z.string(),
  warnings: z.array(z.string()),
  scenarios: z.object({
    low: z.object({ utilizationPct: z.number(), annualRevenue: z.string(), annualVariableCost: z.string(), annualFixedCost: z.string(), annualOperatingProfit: z.string() }),
    base: z.object({ utilizationPct: z.number(), annualRevenue: z.string(), annualVariableCost: z.string(), annualFixedCost: z.string(), annualOperatingProfit: z.string() }),
    high: z.object({ utilizationPct: z.number(), annualRevenue: z.string(), annualVariableCost: z.string(), annualFixedCost: z.string(), annualOperatingProfit: z.string() }),
  }),
});

export function ReIntelligencePanel({ organizationId, queryKey, canDispatch }: { canDispatch: boolean; organizationId: string; queryKey: readonly unknown[] }) {
  const request = useWorkspaceRequest();
  const [activeVehicles, setActiveVehicles] = useState('1');
  const [utilizationPct, setUtilizationPct] = useState('80');
  const [monthlyRevenue, setMonthlyRevenue] = useState('0');
  const [monthlyFuel, setMonthlyFuel] = useState('0');
  const [monthlyTolls, setMonthlyTolls] = useState('0');
  const [monthlyDriver, setMonthlyDriver] = useState('0');
  const [monthlyMaint, setMonthlyMaint] = useState('0');
  const [monthlyFixed, setMonthlyFixed] = useState('0');

  const [selectedVehicleId, setSelectedVehicleId] = useState('');
  const [periodFrom, setPeriodFrom] = useState('');
  const [periodTo, setPeriodTo] = useState('');
  const [scenarioFuelPrice, setScenarioFuelPrice] = useState('');
  const [scenarioDriverRate, setScenarioDriverRate] = useState('');
  const [csvErrors, setCsvErrors] = useState<string[]>([]);
  const [csvPreviewCount, setCsvPreviewCount] = useState(0);
  const [csvPayload, setCsvPayload] = useState<{
    orders: Array<{ orderId: string; customerId: string; weightKg: number; pallets: number; requiredEquipment: string; requiresColdChain: boolean; pickupWindowStartIso: string; pickupWindowEndIso: string; deliveryWindowEndIso: string; revenue: string }>;
    originalAssignments: Array<{ orderId: string; vehicleId: string; emptyApproachKm: number; loadedKm: number; estimatedMinutes: number; fuelLitres: string; tollAmount: string; tollComplete: boolean; routeVerified: boolean; pickupAtIso: string; arrivalAtIso: string }>;
    proposedAssignments: Array<{ orderId: string; vehicleId: string; emptyApproachKm: number; loadedKm: number; estimatedMinutes: number; fuelLitres: string; tollAmount: string; tollComplete: boolean; routeVerified: boolean; pickupAtIso: string; arrivalAtIso: string }>;
  } | null>(null);
  const [startOdo, setStartOdo] = useState('10000');
  const [partialOdo, setPartialOdo] = useState('10400');
  const [partialLitres, setPartialLitres] = useState('100');
  const [endOdo, setEndOdo] = useState('11000');
  const [endLitres, setEndLitres] = useState('300');

  const status = useQuery({
    queryKey: [...queryKey, 're-status'],
    queryFn: ({ signal }) => request('/re-intelligence/status', statusSchema, { organizationId, signal }),
  });
  const savings = useQuery({
    queryKey: [...queryKey, 're-savings'],
    queryFn: ({ signal }) => request('/re-intelligence/finance/savings-radar', savingsSchema, { organizationId, signal }),
  });
  const profitability = useQuery({
    queryKey: [...queryKey, 're-profitability', periodFrom, periodTo],
    queryFn: ({ signal }) => {
      const qs = new URLSearchParams();
      if (periodFrom) qs.set('from', periodFrom);
      if (periodTo) qs.set('to', periodTo);
      const q = qs.toString();
      return request(`/re-intelligence/finance/customer-profitability${q ? `?${q}` : ''}`, profitabilitySchema, { organizationId, signal });
    },
  });
  const actions = useQuery({
    queryKey: [...queryKey, 're-actions'],
    queryFn: ({ signal }) => request('/re-intelligence/finance/actions', actionsSchema, { organizationId, signal }),
  });
  const vehicles = useQuery({
    queryKey: [...queryKey, 're-vehicles'],
    queryFn: ({ signal }) => request('/vehicles?limit=50', vehiclesListSchema, { organizationId, signal }),
  });

  const baseCur = status.data?.baseCurrency ?? 'TRY';
  const effectiveVehicleId = selectedVehicleId || vehicles.data?.items[0]?.id || '';

  const forecast = useMutation({
    mutationFn: () =>
      request('/re-intelligence/finance/fleet-forecast', forecastResultSchema, {
        organizationId,
        method: 'POST',
        body: {
          currency: baseCur,
          activeVehicles: Math.max(1, Number.parseInt(activeVehicles, 10) || 1),
          monthlyRevenuePerVehicle: monthlyRevenue,
          monthlyFuelPerVehicle: monthlyFuel,
          monthlyTollsPerVehicle: monthlyTolls,
          monthlyDriverPerVehicle: monthlyDriver,
          monthlyMaintenanceTyrePerVehicle: monthlyMaint,
          monthlyFixedPerVehicle: monthlyFixed,
          baseUtilizationPct: Math.min(100, Math.max(1, Number.parseFloat(utilizationPct) || 80)),
          hasVerifiedHistoricalBaseline: status.data?.hasVerifiedHistoricalBaseline ?? false,
        },
      }),
  });

  const calibrate = useMutation({
    mutationFn: () =>
      request('/re-intelligence/fuel/calibrate', calibrationResultSchema, {
        organizationId,
        method: 'POST',
        body: {
          vehicleId: effectiveVehicleId,
          fills: [
            { id: 'ui-f1', odometerKm: Number(startOdo), litres: 1, isFullTank: true, fuelGrade: 'DIESEL', filledAtIso: '2026-12-01T08:00:00Z' },
            ...(Number(partialLitres) > 0
              ? [{ id: 'ui-f2', odometerKm: Number(partialOdo), litres: Number(partialLitres), isFullTank: false, fuelGrade: 'DIESEL', filledAtIso: '2026-12-02T08:00:00Z' }]
              : []),
            { id: 'ui-f3', odometerKm: Number(endOdo), litres: Number(endLitres), isFullTank: true, fuelGrade: 'DIESEL', filledAtIso: '2026-12-03T08:00:00Z' },
          ],
        },
      }),
  });

  const dispatchCompareResultSchema = z.object({
    evidenceMode: z.string(),
    comparable: z.boolean(),
    requiresOperatorApproval: z.boolean(),
    deltas: z.object({
      costDelta: z.string().nullable(),
      marginDelta: z.string().nullable(),
      emptyKmDelta: z.number().nullable(),
    }),
    original: z.object({ totals: z.object({ cost: z.string(), revenue: z.string(), margin: z.string(), emptyKm: z.number() }), unassigned: z.array(z.object({ orderId: z.string(), reason: z.string() })) }),
    proposed: z.object({ totals: z.object({ cost: z.string(), revenue: z.string(), margin: z.string(), emptyKm: z.number() }), unassigned: z.array(z.object({ orderId: z.string(), reason: z.string() })) }),
  });

  const dispatchCompare = useMutation({
    mutationFn: (snapshotId: string) => {
      if (!csvPayload || !effectiveVehicleId) throw new Error('MISSING_CSV_OR_VEHICLE');
      return request('/re-intelligence/dispatch/compare', dispatchCompareResultSchema, {
        organizationId,
        method: 'POST',
        body: {
          assumptions: {
            snapshotId,
            frozenDateIso: new Date().toISOString().slice(0, 10),
            currency: baseCur,
            fuelPricePerLitre: scenarioFuelPrice,
            driverCostPerHour: scenarioDriverRate,
            fxDigest: 'ui-manual-scenario',
            tollTariffVersion: 'UNVERIFIED_MANUAL_SCENARIO',
          },
          vehicles: [{
            vehicleId: effectiveVehicleId,
            plate: vehicles.data?.items.find(v => v.id === effectiveVehicleId)?.plate ?? 'ARAC',
            maxPayloadKg: 24000,
            maxPallets: 33,
            equipmentTypes: ['CURTAINSIDER', 'REEFER'],
            supportsColdChain: true,
            availableShiftMinutes: 540,
          }],
          orders: csvPayload.orders,
          originalAssignments: csvPayload.originalAssignments.map(a => ({ ...a, vehicleId: effectiveVehicleId })),
          proposedAssignments: csvPayload.proposedAssignments.map(a => ({ ...a, vehicleId: effectiveVehicleId })),
        },
      });
    },
  });

  const handleDownloadTemplate = () => {
    const csv = [
      'orderId,customerId,weightKg,pallets,equipment,coldChain,revenue,origEmptyKm,propEmptyKm,loadedKm,minutes,fuelLitres,tollAmount',
      'ORD-1,CUST-A,12000,18,CURTAINSIDER,false,25000,80,25,350,240,120,1200',
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'freightos-dispatch-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const savedComparisonsSchema = z.object({
    items: z.array(z.object({
      id: z.string(),
      snapshotId: z.string(),
      fileHash: z.string(),
      totalOrders: z.number(),
      assignedOrders: z.number(),
      unassignedOrders: z.number(),
      costDelta: z.string().nullable(),
      emptyKmDelta: z.number().nullable(),
      createdAt: z.string(),
    })),
  });

  const savedComparisons = useQuery({
    enabled: canDispatch,
    queryKey: [...queryKey, 're-saved-comparisons'],
    queryFn: ({ signal }) => request('/re-intelligence/dispatch/comparisons', savedComparisonsSchema, { organizationId, signal }),
  });

  const dispatchSaveSchema = z.object({
    id: z.string(),
    snapshotId: z.string(),
    evidenceMode: z.string(),
    comparison: dispatchCompareResultSchema.omit({ evidenceMode: true }),
  });

  const dispatchSave = useMutation({
    mutationFn: (snapshotId: string) => {
      if (!csvPayload || !effectiveVehicleId) throw new Error('MISSING_CSV_OR_VEHICLE');
      return request('/re-intelligence/dispatch/comparisons', dispatchSaveSchema, {
        organizationId,
        method: 'POST',
        body: {
          assumptions: {
            snapshotId,
            frozenDateIso: new Date().toISOString().slice(0, 10),
            currency: baseCur,
            fuelPricePerLitre: scenarioFuelPrice,
            driverCostPerHour: scenarioDriverRate,
            fxDigest: 'ui-manual-scenario',
            tollTariffVersion: 'UNVERIFIED_MANUAL_SCENARIO',
          },
          vehicles: [{
            vehicleId: effectiveVehicleId,
            plate: vehicles.data?.items.find(v => v.id === effectiveVehicleId)?.plate ?? 'ARAC',
            maxPayloadKg: 24000,
            maxPallets: 33,
            equipmentTypes: ['CURTAINSIDER', 'REEFER'],
            supportsColdChain: true,
            availableShiftMinutes: 540,
          }],
          orders: csvPayload.orders,
          originalAssignments: csvPayload.originalAssignments.map(a => ({ ...a, vehicleId: effectiveVehicleId })),
          proposedAssignments: csvPayload.proposedAssignments.map(a => ({ ...a, vehicleId: effectiveVehicleId })),
        },
      });
    },
    onSuccess: () => {
      void savedComparisons.refetch();
    },
  });

  const serverImportSchema = z.object({
    fileName: z.string(),
    fileHash: z.string(),
    snapshotId: z.string().optional(),
    evidenceMode: z.string().optional(),
    warnings: z.array(z.string()).optional(),
    totalRows: z.number(),
    validRows: z.number(),
    errors: z.array(z.string()),
    canOptimize: z.boolean(),
    savedId: z.string().nullable(),
    comparison: dispatchCompareResultSchema.omit({ evidenceMode: true }).nullable(),
  });

  const serverImport = useMutation({
    mutationFn: (input: { fileName: string; base64Content: string; persist: boolean; snapshotId?: string; fuelPricePerLitre?: string; driverCostPerHour?: string }) =>
      request('/re-intelligence/dispatch/import-optimize', serverImportSchema, {
        organizationId,
        method: 'POST',
        body: input,
      }),
    onSuccess: (res) => {
      setCsvErrors(res.errors);
      setCsvPreviewCount(res.validRows);
      if (res.savedId) void savedComparisons.refetch();
    },
  });

  const [uploadedFileB64, setUploadedFileB64] = useState<{ fileName: string; base64Content: string } | null>(null);

  const handleCsvUpload = async (file: File | undefined) => {
    // Always clear stale import state on every upload attempt (RE-AUD-79)
    setCsvErrors([]);
    setCsvPreviewCount(0);
    setCsvPayload(null);
    setUploadedFileB64(null);
    dispatchCompare.reset();
    dispatchSave.reset();
    serverImport.reset();
    if (!file) return;
    if (file.size > 1_048_576) {
      setCsvErrors(['Dosya boyutu 1 MB sınırını aşıyor.']);
      return;
    }
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.xlsx')) {
      const buf = new Uint8Array(await file.arrayBuffer());
      let bin = '';
      for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]!);
      const base64Content = btoa(bin);
      setUploadedFileB64({ fileName: file.name, base64Content });
      serverImport.mutate({ fileName: file.name, base64Content, persist: false });
      return;
    }
    if (file.size > 1_048_576) {
      setCsvErrors(['Dosya boyutu 1 MB sınırını aşıyor.']);
      return;
    }
    const text = await file.text();
    const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (lines.length < 2 || lines.length > 201) {
      setCsvErrors(['CSV dosyası 1 başlık ve 1–200 veri satırı içermelidir.']);
      return;
    }
    const errs: string[] = [];
    const orders: NonNullable<typeof csvPayload>['orders'] = [];
    const orig: NonNullable<typeof csvPayload>['originalAssignments'] = [];
    const prop: NonNullable<typeof csvPayload>['proposedAssignments'] = [];
    const seen = new Set<string>();
    const day = new Date().toISOString().slice(0, 10);

    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i]!.split(',').map(c => c.trim());
      if (cols.length < 13) { errs.push(`Satır ${i + 1}: eksik sütun (${cols.length}/13).`); continue; }
      const [orderId, customerId, wStr, pStr, equip, coldStr, revStr, oeStr, peStr, lStr, mStr, fStr, tStr] = cols;
      if (!orderId || seen.has(orderId)) { errs.push(`Satır ${i + 1}: geçersiz veya mükerrer orderId.`); continue; }
      seen.add(orderId);
      const w = Number(wStr); const p = Number(pStr); const oe = Number(oeStr); const pe = Number(peStr);
      const l = Number(lStr); const m = Number(mStr);
      if (!Number.isFinite(w) || w <= 0 || !Number.isFinite(l) || l < 0 || !Number.isFinite(m) || m < 0) {
        errs.push(`Satır ${i + 1}: geçersiz sayısal değer.`); continue;
      }
      orders.push({
        orderId, customerId: customerId || 'UNKNOWN', weightKg: w, pallets: Math.max(0, Math.round(p)),
        requiredEquipment: equip || 'CURTAINSIDER', requiresColdChain: coldStr === 'true',
        pickupWindowStartIso: `${day}T06:00:00Z`, pickupWindowEndIso: `${day}T10:00:00Z`,
        deliveryWindowEndIso: `${day}T20:00:00Z`, revenue: revStr || '0',
      });
      orig.push({
        orderId, vehicleId: '', emptyApproachKm: oe, loadedKm: l, estimatedMinutes: Math.round(m),
        fuelLitres: fStr || '0', tollAmount: tStr || '0', tollComplete: false, routeVerified: false,
        pickupAtIso: `${day}T07:00:00Z`, arrivalAtIso: `${day}T14:00:00Z`,
      });
      prop.push({
        orderId, vehicleId: '', emptyApproachKm: pe, loadedKm: l, estimatedMinutes: Math.round(m),
        fuelLitres: fStr || '0', tollAmount: tStr || '0', tollComplete: false, routeVerified: false,
        pickupAtIso: `${day}T07:00:00Z`, arrivalAtIso: `${day}T13:00:00Z`,
      });
    }
    setCsvErrors(errs);
    setCsvPreviewCount(orders.length);
    setCsvPayload(orders.length > 0 ? { orders, originalAssignments: orig, proposedAssignments: prop } : null);
  };

  return (
    <div className="private-stack">
      <section className="private-panel">
        <h2>Tasarruf Radarı (Sunucu Doğrulamalı)</h2>
        {status.isPending || savings.isPending ? (
          <p className="finance-meta">Yükleniyor…</p>
        ) : savings.error ? (
          <p className="finance-meta">Tasarruf radarı yüklenemedi.</p>
        ) : savings.data ? (
          <>
            <p className="finance-meta">Kapsam: <strong>{savings.data.coverageStatus}</strong> · {savings.data.noteTr}</p>
            <dl className="finance-compact">
              <div><dt>Gerçekleşen</dt><dd>{savings.data.realized !== null ? `${savings.data.realized} ${baseCur}` : 'UNAVAILABLE'}</dd></div>
              <div><dt>Doğrulanmış Potansiyel</dt><dd>{savings.data.verifiedPotential !== null ? `${savings.data.verifiedPotential} ${baseCur}` : 'UNAVAILABLE'}</dd></div>
              <div><dt>Varsayımsal</dt><dd>{savings.data.hypothetical !== null ? `${savings.data.hypothetical} ${baseCur}` : 'UNAVAILABLE'}</dd></div>
              <div><dt>Eşleşen Çift</dt><dd>{savings.data.qualifiedBaselinePairs}</dd></div>
            </dl>
          </>
        ) : null}
      </section>

      <section className="private-panel">
        <h2>Müşteri Kârlılığı ve Defter Mutabakatı</h2>
        <div className="private-form-grid">
          <FormField label="Başlangıç Tarihi"><input type="date" value={periodFrom} onChange={e => setPeriodFrom(e.target.value)} /></FormField>
          <FormField label="Bitiş Tarihi"><input type="date" value={periodTo} onChange={e => setPeriodTo(e.target.value)} /></FormField>
        </div>
        {profitability.isPending ? (
          <p className="finance-meta">Hesaplanıyor…</p>
        ) : profitability.error ? (
          <p className="finance-meta">Müşteri kârlılığı yüklenemedi.</p>
        ) : profitability.data && profitability.data.customers.length === 0 && profitability.data.unconvertedEntriesCount === 0 && profitability.data.unconvertedInvoicesCount === 0 ? (
          <p className="finance-meta">Henüz aktif defter veya tahsilat kaydı bulunmuyor.</p>
        ) : profitability.data ? (
          <>
            <p className="finance-meta">
              Kapsam: <strong>{profitability.data.coverageStatus}</strong> ·
              Defter Mutabakatı: <strong>{profitability.data.reconciliation.reconciled ? 'UYUMLU' : 'FARK/KUR EKSİK'}</strong> ·
              GroupBy Kontrolü: <strong>{profitability.data.reconciliation.groupByMatched ? 'OK' : 'FARK'}</strong> ·
              Kur Farkı (Tahsilat): <strong>{profitability.data.fxSettlementVariance} {profitability.data.baseCurrency}</strong>
            </p>
            {(profitability.data.unconvertedEntriesCount > 0 || profitability.data.unconvertedInvoicesCount > 0) ? (
              <p className="finance-meta">
                Kur dönüşümü eksik kayıtlar ({profitability.data.unconvertedCurrencies.join(', ')}):{' '}
                {profitability.data.unconvertedEntriesCount} defter, {profitability.data.unconvertedInvoicesCount} fatura.
              </p>
            ) : null}
            <div className="route-table-scroll">
              <table className="route-data-table">
                <thead>
                  <tr><th>Müşteri</th><th>Gelir</th><th>Gider</th><th>Faaliyet Kârı</th><th>Marj</th><th>Açık Alacak</th><th>Sefer</th></tr>
                </thead>
                <tbody>
                  {profitability.data.customers.map(c => (
                    <tr key={c.customerId}>
                      <td>{c.customerId}</td>
                      <td>{c.revenue}</td>
                      <td>{c.operatingCost}</td>
                      <td>{c.operatingProfit}</td>
                      <td>{c.operatingMarginPct ? `${c.operatingMarginPct}%` : '—'}</td>
                      <td>{c.unpaidReceivables}</td>
                      <td>{c.incidentDenominatorTrips}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : null}
      </section>

      <section className="private-panel">
        <h2>Kanıtlı Operasyonel Aksiyon Asistanı</h2>
        <p className="finance-meta">Yalnızca insan onaylı öneriler üretir; otomatik sefer veya ödeme işlemi başlatmaz.</p>
        {actions.isPending ? (
          <p className="finance-meta">Yükleniyor…</p>
        ) : actions.error ? (
          <p className="finance-meta">Aksiyon listesi yüklenemedi.</p>
        ) : actions.data && actions.data.actions.length === 0 ? (
          <p className="finance-meta">Açık vadesi geçmiş fatura veya mutabakatsız tamamlanan sefer bulunmuyor.</p>
        ) : actions.data ? (
          <div className="route-table-scroll">
            <table className="route-data-table">
              <thead>
                <tr><th>#</th><th>Kod</th><th>Kanıt</th><th>Tahmini Etki</th><th>Güven</th></tr>
              </thead>
              <tbody>
                {actions.data.actions.map(a => (
                  <tr key={a.id}>
                    <td>{a.rank}</td>
                    <td>{a.reasonCode}</td>
                    <td>{a.evidenceSummary}</td>
                    <td>{a.estimatedMonthlyImpact} {a.currency}</td>
                    <td>{a.confidence}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      <section className="private-panel">
        <h2>Yakıt Tüketim Kalibrasyonu (Araç Seçimli · Manuel Senaryo)</h2>
        <p className="finance-meta">Ara dolumlar dahil tam-dolu→tam-dolu hesabı. Manuel girişler HYPOTHETICAL olarak etiketlenir.</p>
        {vehicles.data && vehicles.data.items.length === 0 ? (
          <p className="finance-meta">Kalibrasyon için önce filo kaydı ekleyin.</p>
        ) : (
          <>
            <div className="private-form-grid">
              <FormField label="Araç">
                <select value={effectiveVehicleId} onChange={e => setSelectedVehicleId(e.target.value)}>
                  {(vehicles.data?.items ?? []).map(v => (
                    <option key={v.id} value={v.id}>{v.plate}</option>
                  ))}
                </select>
              </FormField>
              <FormField label="Başlangıç KM (Dolu)"><input type="number" min={0} value={startOdo} onChange={e => setStartOdo(e.target.value)} /></FormField>
              <FormField label="Ara Dolum KM (Kısmi)"><input type="number" min={0} value={partialOdo} onChange={e => setPartialOdo(e.target.value)} /></FormField>
              <FormField label="Ara Dolum (L)"><input type="number" min={0} value={partialLitres} onChange={e => setPartialLitres(e.target.value)} /></FormField>
              <FormField label="Bitiş KM (Dolu)"><input type="number" min={0} value={endOdo} onChange={e => setEndOdo(e.target.value)} /></FormField>
              <FormField label="Bitiş Dolum (L)"><input type="number" min={1} value={endLitres} onChange={e => setEndLitres(e.target.value)} /></FormField>
            </div>
            <div className="private-actions">
              <Button type="button" onClick={() => calibrate.mutate()} disabled={!effectiveVehicleId || calibrate.isPending}>
                {calibrate.isPending ? 'Hesaplanıyor…' : 'Kalibre Et'}
              </Button>
            </div>
            {calibrate.error ? <p className="finance-meta">Kalibrasyon hesaplanamadı.</p> : null}
            {calibrate.data ? (
              <p className="finance-meta">
                Plaka: <strong>{calibrate.data.plate}</strong> · Durum: <strong>{calibrate.data.status}</strong> ·
                Tüketim: <strong>{calibrate.data.litresPer100Km ?? '—'} L/100km</strong> ·
                Ölçülen miktar ve mesafe <strong>{calibrate.data.acceptedLitres ?? '—'} L · {calibrate.data.acceptedKm ?? '—'} km</strong> ·
                Kabul edilen aralık: {calibrate.data.intervalsAccepted} · Reddedilen: {calibrate.data.rejected.length} ·
                Kanıt: <code>{calibrate.data.evidenceMode}</code>
              </p>
            ) : null}
          </>
        )}
      </section>

      {canDispatch && <section className="private-panel">
        <h2>Sefer Planı CSV/XLSX İçe Aktarma ve Karşılaştırma (Senaryo · İnsan Onayı Zorunlu)</h2>
        <p className="finance-meta">CSV/XLSX yükle → doğrula → önizle → maliyet karşılaştır. Sunucu rota kanıtı olmadan sonuçlar doğrulanmamış senaryodur; otomatik sefer ataması yapılmaz.</p>
        <div className="private-form-grid">
          <FormField label={`Yakıt Fiyatı (${baseCur}/L)`}>
            <input type="number" min="0.01" step="0.01" placeholder="ör. 48.00" value={scenarioFuelPrice} onChange={e => setScenarioFuelPrice(e.target.value)} />
          </FormField>
          <FormField label={`Sürücü Maliyeti (${baseCur}/saat)`}>
            <input type="number" min="0.01" step="0.01" placeholder="ör. 300.00" value={scenarioDriverRate} onChange={e => setScenarioDriverRate(e.target.value)} />
          </FormField>
        </div>
        <div className="private-actions">
          <Button type="button" className="secondary" onClick={handleDownloadTemplate}>Şablon CSV İndir</Button>
          <input type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" aria-label="CSV sefer planı dosyası" onChange={e => void handleCsvUpload(e.target.files?.[0])} />
          <Button
            type="button"
            onClick={() => uploadedFileB64
              ? serverImport.mutate({ ...uploadedFileB64, persist: false, fuelPricePerLitre: scenarioFuelPrice, driverCostPerHour: scenarioDriverRate })
              : dispatchCompare.mutate(`ui-${Date.now()}`)}
            disabled={(!csvPayload && !uploadedFileB64) || csvErrors.length > 0 || !effectiveVehicleId || !scenarioFuelPrice.trim() || !scenarioDriverRate.trim() || dispatchCompare.isPending || serverImport.isPending}
          >
            {dispatchCompare.isPending || serverImport.isPending ? 'Karşılaştırılıyor…' : 'Planları Karşılaştır'}
          </Button>
          <Button
            type="button"
            className="secondary"
            onClick={() => uploadedFileB64
              ? serverImport.mutate({ ...uploadedFileB64, persist: true, snapshotId: `xlsx-${Date.now()}`, fuelPricePerLitre: scenarioFuelPrice, driverCostPerHour: scenarioDriverRate })
              : dispatchSave.mutate(`ui-${Date.now()}`)}
            disabled={(!csvPayload && !uploadedFileB64) || csvErrors.length > 0 || !effectiveVehicleId || !scenarioFuelPrice.trim() || !scenarioDriverRate.trim() || dispatchSave.isPending || serverImport.isPending}
          >
            {dispatchSave.isPending ? 'Kaydediliyor…' : 'Karşılaştırmayı Kaydet'}
          </Button>
        </div>
        {serverImport.data?.warnings && serverImport.data.warnings.length > 0 ? (
          <p className="finance-meta">Uyarılar: <code>{serverImport.data.warnings.join(', ')}</code></p>
        ) : null}
        {csvPreviewCount > 0 ? <p className="finance-meta">Doğrulanan önizleme satırı: <strong>{csvPreviewCount}</strong></p> : null}
        {csvErrors.length > 0 ? (
          <ul className="finance-meta">{csvErrors.map(err => <li key={err}>{err}</li>)}</ul>
        ) : null}
        {dispatchCompare.error || dispatchSave.error || serverImport.error ? <p className="finance-meta">Karşılaştırma başarısız oldu.</p> : null}
        {dispatchSave.data ? <p className="finance-meta">Kayıtlı karşılaştırma kimliği: <code>{dispatchSave.data.snapshotId}</code></p> : null}
        {serverImport.data?.savedId && serverImport.data.snapshotId ? <p className="finance-meta">Kayıtlı karşılaştırma kimliği: <code>{serverImport.data.snapshotId}</code></p> : null}
        {(dispatchCompare.data ?? serverImport.data?.comparison) ? (() => {
          const cmp = dispatchCompare.data ?? serverImport.data!.comparison!;
          return (
            <dl className="finance-compact">
              <div><dt>Orijinal Boş KM</dt><dd>{cmp.original.totals.emptyKm} km</dd></div>
              <div><dt>Önerilen Boş KM</dt><dd>{cmp.proposed.totals.emptyKm} km</dd></div>
              <div><dt>Boş KM Farkı</dt><dd>{cmp.deltas.emptyKmDelta ?? '—'} km</dd></div>
              <div><dt>Maliyet Farkı</dt><dd>{cmp.deltas.costDelta ?? '—'} {baseCur}</dd></div>
              <div><dt>Atanamayan</dt><dd>{cmp.proposed.unassigned.length}</dd></div>
            </dl>
          );
        })() : null}
        {savedComparisons.data && savedComparisons.data.items.length > 0 ? (
          <div className="route-table-scroll">
            <h3>Kayıtlı Karşılaştırmalar ({savedComparisons.data.items.length})</h3>
            <table className="route-data-table">
              <thead><tr><th>Snapshot</th><th>SHA-256</th><th>Sipariş</th><th>Boş KM Farkı</th><th>Maliyet Farkı</th><th>Tarih</th></tr></thead>
              <tbody>
                {savedComparisons.data.items.map(item => (
                  <tr key={item.id}>
                    <td><code>{item.snapshotId}</code></td>
                    <td><code>{item.fileHash.slice(0, 12)}</code></td>
                    <td>{item.assignedOrders}/{item.totalOrders}</td>
                    <td>{item.emptyKmDelta ?? '—'} km</td>
                    <td>{item.costDelta ?? '—'}</td>
                    <td>{item.createdAt.slice(0, 16).replace('T', ' ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>}

      <section className="private-panel">
        <h2>12 Aylık Filo Projeksiyonu (Düzenlenebilir Varsayım · Gerçek Kayıt Değildir)</h2>
        <p className="finance-meta">
          Doğrulanmış geçmiş baz: <strong>{status.data?.hasVerifiedHistoricalBaseline ? 'VAR' : 'YOK'}</strong> ·
          Varsayılan değerler örnek sıfırdır; kendi filo varsayımlarınızı giriniz.
        </p>
        <div className="private-form-grid">
          <FormField label="Aktif Araç"><input type="number" min={1} value={activeVehicles} onChange={e => setActiveVehicles(e.target.value)} /></FormField>
          <FormField label="Baz Doluluk (%)"><input type="number" min={1} max={100} value={utilizationPct} onChange={e => setUtilizationPct(e.target.value)} /></FormField>
          <FormField label={`Aylık Gelir / Araç (${baseCur})`}><input type="number" min={0} value={monthlyRevenue} onChange={e => setMonthlyRevenue(e.target.value)} /></FormField>
          <FormField label={`Aylık Yakıt / Araç (${baseCur})`}><input type="number" min={0} value={monthlyFuel} onChange={e => setMonthlyFuel(e.target.value)} /></FormField>
          <FormField label={`Aylık Geçiş / Araç (${baseCur})`}><input type="number" min={0} value={monthlyTolls} onChange={e => setMonthlyTolls(e.target.value)} /></FormField>
          <FormField label={`Aylık Sürücü / Araç (${baseCur})`}><input type="number" min={0} value={monthlyDriver} onChange={e => setMonthlyDriver(e.target.value)} /></FormField>
          <FormField label={`Aylık Bakım-Lastik (${baseCur})`}><input type="number" min={0} value={monthlyMaint} onChange={e => setMonthlyMaint(e.target.value)} /></FormField>
          <FormField label={`Aylık Sabit / Araç (${baseCur})`}><input type="number" min={0} value={monthlyFixed} onChange={e => setMonthlyFixed(e.target.value)} /></FormField>
        </div>
        <div className="private-actions">
          <Button type="button" onClick={() => forecast.mutate()} disabled={forecast.isPending}>
            {forecast.isPending ? 'Hesaplanıyor…' : 'Senaryoları Hesapla'}
          </Button>
        </div>
        {forecast.error ? <p className="finance-meta">Geçersiz projeksiyon girdisi.</p> : null}
        {forecast.data ? (
          <div className="route-table-scroll">
            <table className="route-data-table">
              <thead>
                <tr><th>Senaryo</th><th>Doluluk</th><th>Yıllık Gelir</th><th>Değişken Gider</th><th>Sabit Gider</th><th>Yıllık Kâr</th></tr>
              </thead>
              <tbody>
                {([['Düşük', forecast.data.scenarios.low], ['Baz', forecast.data.scenarios.base], ['Yüksek', forecast.data.scenarios.high]] as const).map(([lbl, s]) => (
                  <tr key={lbl}>
                    <td>{lbl}</td>
                    <td>%{s.utilizationPct}</td>
                    <td>{s.annualRevenue} {forecast.data.currency}</td>
                    <td>{s.annualVariableCost}</td>
                    <td>{s.annualFixedCost}</td>
                    <td><strong>{s.annualOperatingProfit}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>
    </div>
  );
}
