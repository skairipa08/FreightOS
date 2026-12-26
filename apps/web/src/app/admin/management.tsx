'use client';
import { useState, useEffect } from 'react';

type WorkspaceMode = 'ceo' | 'profiles' | 'finance' | 'growth' | 'simulator' | 'decisions' | 'features' | 'reports';

export function ManagementPanel({
  mode,
  org,
  demo,
}: {
  mode: WorkspaceMode;
  org: string;
  demo: boolean;
}) {
  const [items, setItems] = useState<Array<Record<string, unknown>>>([]);
  const [summary, setSummary] = useState<Record<string, unknown> | null>(null);
  const [msg, setMsg] = useState('');
  const [simResult, setSimResult] = useState<Record<string, unknown> | null>(null);
  const [sim, setSim] = useState({
    name: 'Temel senaryo',
    activeOrgs: 25,
    monthlyArpa: 3500,
    monthlyFixedCost: 45000,
    variableCostPerOrg: 400,
    monthlyChurnPct: 5,
  });

  useEffect(() => {
    if (demo) return;
    let active = true;
    const headers = { 'X-Organization-Id': org };
    async function load() {
      setItems([]);
      setSummary(null);
      setMsg('');
      try {
        if (mode === 'ceo') {
          const r = await fetch('/api/v1/admin/management/goals', { headers });
          if (r.ok && active) setItems(((await r.json()).rows ?? []) as Array<Record<string, unknown>>);
        } else if (mode === 'profiles') {
          const r = await fetch('/api/v1/admin/management/profiles-360', { headers });
          if (r.ok && active) setSummary(await r.json());
        } else if (mode === 'finance') {
          const r = await fetch('/api/v1/admin/corporate-finance/summary?currency=TRY', { headers });
          if (r.ok && active) setSummary(await r.json());
          else if (r.status === 403 && active) setMsg('FINANCE_READ yetkisi ve güncel MFA gerekli.');
        } else if (mode === 'growth') {
          const r = await fetch('/api/v1/admin/management/recommendations', { headers });
          if (r.ok && active) setItems(((await r.json()).rows ?? []) as Array<Record<string, unknown>>);
        } else if (mode === 'decisions') {
          const r = await fetch('/api/v1/admin/management/decisions', { headers });
          if (r.ok && active) setItems(((await r.json()).rows ?? []) as Array<Record<string, unknown>>);
        } else if (mode === 'features') {
          const r = await fetch('/api/v1/admin/management/feature-requests', { headers });
          if (r.ok && active) setItems(((await r.json()).rows ?? []) as Array<Record<string, unknown>>);
        } else if (mode === 'reports') {
          const r = await fetch('/api/v1/admin/management/reports', { headers });
          if (r.ok && active) setItems(((await r.json()).rows ?? []) as Array<Record<string, unknown>>);
        } else if (mode === 'simulator') {
          const r = await fetch('/api/v1/admin/management/scenarios', { headers });
          if (r.ok && active) setItems(((await r.json()).rows ?? []) as Array<Record<string, unknown>>);
        }
      } catch {
        if (active) setMsg('Yönetim verisi şu an alınamıyor.');
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [mode, org, demo]);

  const runSimulation = () => {
    const mrr = sim.activeOrgs * sim.monthlyArpa;
    const varCost = sim.activeOrgs * sim.variableCostPerOrg;
    const net = mrr - varCost - sim.monthlyFixedCost;
    const contrib = sim.monthlyArpa - sim.variableCostPerOrg;
    const breakEvenOrgs = contrib > 0 ? Math.ceil(sim.monthlyFixedCost / contrib) : null;
    setSimResult({
      projectedMrr: mrr.toLocaleString('tr-TR', { minimumFractionDigits: 2 }),
      projectedArr: (mrr * 12).toLocaleString('tr-TR', { minimumFractionDigits: 2 }),
      projectedNet: net.toLocaleString('tr-TR', { minimumFractionDigits: 2 }),
      breakEvenOrgs,
    });
  };

  if (mode === 'simulator') {
    return (
      <div className="mgmt-box">
        <p className="subhead">İzole Finansal Senaryo Simülatörü (gerçek defteri değiştirmez)</p>
        <div className="mgmt-grid">
          <label>Aktif kurum<input type="number" min={0} value={sim.activeOrgs} onChange={(e) => setSim({ ...sim, activeOrgs: Number(e.target.value) })} /></label>
          <label>Aylık ARPA (TRY)<input type="number" min={0} value={sim.monthlyArpa} onChange={(e) => setSim({ ...sim, monthlyArpa: Number(e.target.value) })} /></label>
          <label>Sabit gider (TRY)<input type="number" min={0} value={sim.monthlyFixedCost} onChange={(e) => setSim({ ...sim, monthlyFixedCost: Number(e.target.value) })} /></label>
          <label>Değişken / kurum<input type="number" min={0} value={sim.variableCostPerOrg} onChange={(e) => setSim({ ...sim, variableCostPerOrg: Number(e.target.value) })} /></label>
        </div>
        <div className="mgmt-actions">
          <button onClick={runSimulation}>Simülasyonu hesapla</button>
          {!demo && (
            <button
              onClick={async () => {
                runSimulation();
                const res = await fetch('/api/v1/admin/management/scenarios', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', 'X-Organization-Id': org },
                  body: JSON.stringify({ ...sim, currency: 'TRY' }),
                });
                setMsg(res.ok ? 'Senaryo kaydedildi (gerçek finans etkilenmedi).' : 'Kaydedilemedi.');
              }}
            >
              Senaryoyu kaydet
            </button>
          )}
        </div>
        {simResult && (
          <>
            <p>Tahmini MRR <b>{String(simResult.projectedMrr)} TRY</b></p>
            <p>Tahmini ARR <b>{String(simResult.projectedArr)} TRY</b></p>
            <p>Net aylık sonuç <b className={String(simResult.projectedNet).startsWith('-') ? 'red' : 'mint'}>{String(simResult.projectedNet)} TRY</b></p>
            <p>Başabaş kurum sayısı <b>{simResult.breakEvenOrgs === null ? 'UNAVAILABLE' : String(simResult.breakEvenOrgs)}</b></p>
          </>
        )}
        {msg && <p role="status" className="amber">{msg}</p>}
      </div>
    );
  }

  if (mode === 'profiles' && summary) {
    return (
      <>
        <p>Tekil kullanıcı sayısı <b>{String(summary.uniqueUsers ?? 0)}</b></p>
        <p>Toplam rol ataması <b>{String(summary.totalRoleAssignments ?? 0)}</b></p>
        <p>Sürücü / Araç <b>{String(summary.drivers ?? 0)} / {String(summary.vehicles ?? 0)}</b></p>
        <p>Açık destek / Bekleyen doğrulama <b>{String(summary.openSupport ?? 0)} / {String(summary.pendingVerifications ?? 0)}</b></p>
        <p>Abonelik durumu <b className="amber">{String(summary.subscriptionStatus ?? 'UNAVAILABLE')}</b></p>
      </>
    );
  }

  if (mode === 'finance' && summary) {
    const opening = summary.openingBalances as Record<string, string> | undefined;
    const period = summary.periodMovements as Record<string, string> | undefined;
    const closing = summary.closingBalances as Record<string, string> | undefined;
    return (
      <>
        <p className="subhead">FreightOS Kurumsal Defter (Kiracı GMV&apos;den ayrı · TRY)</p>
        <p>Açılış nakit / Ertelenmiş gelir <b>{opening?.cashBalance ?? '0.00'} / {opening?.deferredAnnualPrepayments ?? '0.00'}</b></p>
        <p>Dönem gelir / gider (tahakkuk) <b>{period?.revenue ?? '0.00'} / {period?.expenses ?? '0.00'}</b></p>
        <p>Dönem net nakit hareketi <b>{period?.netCashFlow ?? '0.00'}</b></p>
        <p>Kapanış nakit / Kurucu avansı <b>{closing?.cashBalance ?? '0.00'} / {closing?.founderFundedLiabilities ?? '0.00'}</b></p>
      </>
    );
  }

  return (
    <div className="mgmt-box">
      {msg && <p role="status" className="amber">{msg}</p>}
      {demo ? (
        <p>
          Yönetim kaydı (demo modda gerçek iş API&apos;sine çağrı yapılmaz)
          <b className="amber">DEMO</b>
        </p>
      ) : items.length === 0 ? (
        <p>Kayıt bulunmuyor · <b className="amber">UNAVAILABLE</b></p>
      ) : (
        items.slice(0, 8).map((item, i) => (
          <p key={String(item.id ?? i)}>
            <span>{String(item.title ?? item.name ?? item.ruleKey ?? 'Kayıt')}</span>
            <b>{String(item.status ?? item.confidence ?? item.format ?? '')}</b>
          </p>
        ))
      )}
    </div>
  );
}
