'use client';

import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { useWorkspaceRequest } from './workspace-request';

const statusSchema = z.object({
  organizationId: z.string(),
  tenantCounts: z.object({
    tripCount: z.number(),
    vehicleCount: z.number(),
    invoiceCount: z.number(),
  }),
  productionGate: z.boolean(),
  noteTr: z.string(),
});

const savingsSchema = z.object({
  evidenceSource: z.string(),
  completedTripsInspected: z.number(),
  tripsWithFrozenBaselineAndLedger: z.number(),
  realized: z.string(),
  verifiedPotential: z.string(),
  hypothetical: z.string(),
  noteTr: z.string(),
});

const profitabilitySchema = z.object({
  ledgerEntriesCount: z.number(),
  receivableInvoicesCount: z.number(),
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
    revenueDeltaVsLedger: z.string(),
    costDeltaVsLedger: z.string(),
  }),
});

const forecastResultSchema = z.object({
  currency: z.string(),
  label: z.string(),
  warnings: z.array(z.string()),
  scenarios: z.object({
    low: z.object({ utilizationPct: z.number(), annualRevenue: z.string(), annualVariableCost: z.string(), annualFixedCost: z.string(), annualOperatingProfit: z.string() }),
    base: z.object({ utilizationPct: z.number(), annualRevenue: z.string(), annualVariableCost: z.string(), annualFixedCost: z.string(), annualOperatingProfit: z.string() }),
    high: z.object({ utilizationPct: z.number(), annualRevenue: z.string(), annualVariableCost: z.string(), annualFixedCost: z.string(), annualOperatingProfit: z.string() }),
  }),
});

export function ReIntelligencePanel({ organizationId, queryKey }: { organizationId: string; queryKey: readonly unknown[] }) {
  const request = useWorkspaceRequest();
  const [activeVehicles, setActiveVehicles] = useState('2');
  const [utilizationPct, setUtilizationPct] = useState('80');
  const [monthlyRevenue, setMonthlyRevenue] = useState('120000');
  const [monthlyFuel, setMonthlyFuel] = useState('42000');
  const [monthlyTolls, setMonthlyTolls] = useState('6000');
  const [monthlyDriver, setMonthlyDriver] = useState('28000');
  const [monthlyMaint, setMonthlyMaint] = useState('8000');
  const [monthlyFixed, setMonthlyFixed] = useState('12000');

  const status = useQuery({
    queryKey: [...queryKey, 're-status'],
    queryFn: ({ signal }) => request('/re-intelligence/status', statusSchema, { organizationId, signal }),
  });
  const savings = useQuery({
    queryKey: [...queryKey, 're-savings'],
    queryFn: ({ signal }) => request('/re-intelligence/finance/savings-radar', savingsSchema, { organizationId, signal }),
  });
  const profitability = useQuery({
    queryKey: [...queryKey, 're-profitability'],
    queryFn: ({ signal }) => request('/re-intelligence/finance/customer-profitability', profitabilitySchema, { organizationId, signal }),
  });

  const forecast = useMutation({
    mutationFn: () =>
      request('/re-intelligence/finance/fleet-forecast', forecastResultSchema, {
        organizationId,
        method: 'POST',
        body: {
          currency: 'TRY',
          activeVehicles: Math.max(1, Number.parseInt(activeVehicles, 10) || 1),
          monthlyRevenuePerVehicle: monthlyRevenue,
          monthlyFuelPerVehicle: monthlyFuel,
          monthlyTollsPerVehicle: monthlyTolls,
          monthlyDriverPerVehicle: monthlyDriver,
          monthlyMaintenanceTyrePerVehicle: monthlyMaint,
          monthlyFixedPerVehicle: monthlyFixed,
          baseUtilizationPct: Math.min(100, Math.max(1, Number.parseFloat(utilizationPct) || 80)),
          hasVerifiedHistoricalBaseline: (status.data?.tenantCounts.tripCount ?? 0) >= 3,
        },
      }),
  });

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
            <p className="finance-meta">{savings.data.noteTr}</p>
            <dl className="finance-compact">
              <div><dt>Gerçekleşen</dt><dd>{savings.data.realized} TRY</dd></div>
              <div><dt>Doğrulanmış Potansiyel</dt><dd>{savings.data.verifiedPotential} TRY</dd></div>
              <div><dt>Varsayımsal</dt><dd>{savings.data.hypothetical} TRY</dd></div>
              <div><dt>Tamamlanan Sefer</dt><dd>{savings.data.completedTripsInspected}</dd></div>
            </dl>
          </>
        ) : null}
      </section>

      <section className="private-panel">
        <h2>Müşteri Kârlılığı ve Defter Mutabakatı</h2>
        {profitability.isPending ? (
          <p className="finance-meta">Hesaplanıyor…</p>
        ) : profitability.error ? (
          <p className="finance-meta">Müşteri kârlılığı yüklenemedi.</p>
        ) : profitability.data && profitability.data.customers.length === 0 ? (
          <p className="finance-meta">Henüz aktif defter veya tahsilat kaydı bulunmuyor.</p>
        ) : profitability.data ? (
          <>
            <p className="finance-meta">
              Defter Mutabakatı: <strong>{profitability.data.reconciliation.reconciled ? 'UYUMLU' : 'FARK VAR'}</strong> ·
              Toplam Kâr: <strong>{profitability.data.totals.operatingProfit}</strong> ·
              Açık Alacak: <strong>{profitability.data.totals.unpaidReceivables}</strong>
            </p>
            <div className="route-table-scroll">
              <table className="route-data-table">
                <thead>
                  <tr>
                    <th>Müşteri</th>
                    <th>Gelir</th>
                    <th>Gider</th>
                    <th>Faaliyet Kârı</th>
                    <th>Marj</th>
                    <th>Açık Alacak</th>
                    <th>Sefer</th>
                  </tr>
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
        <h2>12 Aylık Filo Projeksiyonu (Tahmin · Gerçek Kayıt Değildir)</h2>
        <div className="private-form-grid">
          <FormField label="Aktif Araç"><input type="number" min={1} value={activeVehicles} onChange={e => setActiveVehicles(e.target.value)} /></FormField>
          <FormField label="Baz Doluluk (%)"><input type="number" min={1} max={100} value={utilizationPct} onChange={e => setUtilizationPct(e.target.value)} /></FormField>
          <FormField label="Aylık Gelir / Araç"><input type="number" min={0} value={monthlyRevenue} onChange={e => setMonthlyRevenue(e.target.value)} /></FormField>
          <FormField label="Aylık Yakıt / Araç"><input type="number" min={0} value={monthlyFuel} onChange={e => setMonthlyFuel(e.target.value)} /></FormField>
          <FormField label="Aylık Geçiş / Araç"><input type="number" min={0} value={monthlyTolls} onChange={e => setMonthlyTolls(e.target.value)} /></FormField>
          <FormField label="Aylık Sürücü / Araç"><input type="number" min={0} value={monthlyDriver} onChange={e => setMonthlyDriver(e.target.value)} /></FormField>
          <FormField label="Aylık Bakım-Lastik"><input type="number" min={0} value={monthlyMaint} onChange={e => setMonthlyMaint(e.target.value)} /></FormField>
          <FormField label="Aylık Sabit / Araç"><input type="number" min={0} value={monthlyFixed} onChange={e => setMonthlyFixed(e.target.value)} /></FormField>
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
