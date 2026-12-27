'use client';

import { useEffect, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import type { FinanceInsight } from '@freightos/contracts';
import { StatusBadge } from '@/components/ui/feedback';
import { Button } from '@/components/ui/button';
import { formatMoney } from './finance-center-copy';

export function KpiMetricCard({
  label,
  value,
  sub,
  tone = 'neutral',
  badge,
  sparkValues,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'info';
  badge?: string;
  sparkValues?: number[];
}) {
  const max = sparkValues?.length ? Math.max(...sparkValues.map(v => Math.abs(v)), 1) : 1;
  return (
    <article className={`fc-kpi-card fc-tone-${tone}`}>
      <div className="fc-kpi-head">
        <span className="fc-kpi-label">{label}</span>
        {badge && <StatusBadge tone={tone}>{badge}</StatusBadge>}
      </div>
      <div className="fc-kpi-value">{value}</div>
      {sparkValues && sparkValues.length > 1 && (
        <svg className="fc-sparkline" viewBox="0 0 120 28" preserveAspectRatio="none" aria-hidden="true">
          <polyline
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            points={sparkValues
              .map((v, i) => {
                const x = (i / (sparkValues.length - 1)) * 120;
                const y = 24 - (Math.max(0, v) / max) * 20;
                return `${x.toFixed(1)},${y.toFixed(1)}`;
              })
              .join(' ')}
          />
        </svg>
      )}
      {sub && <p className="fc-kpi-sub">{sub}</p>}
    </article>
  );
}

export function DualBarChart({
  title,
  seriesA,
  seriesB,
  currency,
  locale,
}: {
  title: string;
  seriesA: { label: string; colorVar: string; values: { key: string; value: number }[] };
  seriesB: { label: string; colorVar: string; values: { key: string; value: number }[] };
  currency: string;
  locale: string;
}) {
  const allVals = [...seriesA.values, ...seriesB.values].map(v => Math.abs(v.value));
  const maxVal = Math.max(...allVals, 1);

  return (
    <section className="private-panel fc-chart-panel" aria-label={title}>
      <div className="fc-chart-header">
        <h3>{title}</h3>
        <div className="fc-chart-legend">
          <span><i style={{ background: seriesA.colorVar }} />{seriesA.label}</span>
          <span><i style={{ background: seriesB.colorVar }} />{seriesB.label}</span>
        </div>
      </div>
      {seriesA.values.length === 0 ? (
        <p className="fc-empty-inline">—</p>
      ) : (
        <div className="fc-dual-bars" role="img" aria-label={title}>
          {seriesA.values.map((item, idx) => {
            const b = seriesB.values[idx]?.value ?? 0;
            const hA = Math.max(2, (Math.max(0, item.value) / maxVal) * 100);
            const hB = Math.max(2, (Math.max(0, b) / maxVal) * 100);
            return (
              <div className="fc-bar-group" key={item.key}>
                <div className="fc-bar-pair">
                  <div
                    className="fc-bar"
                    style={{ height: `${hA}%`, background: seriesA.colorVar }}
                    title={`${item.key} · ${seriesA.label}: ${formatMoney(String(item.value), currency, locale)}`}
                  />
                  <div
                    className="fc-bar"
                    style={{ height: `${hB}%`, background: seriesB.colorVar }}
                    title={`${item.key} · ${seriesB.label}: ${formatMoney(String(b), currency, locale)}`}
                  />
                </div>
                <span className="fc-bar-label">{item.key.slice(2)}</span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function AgingDistributionBar({
  title,
  aging,
  currency,
  locale,
}: {
  title: string;
  aging: {
    current: string;
    d1_30: string;
    d31_60: string;
    d61_90: string;
    d90Plus: string;
    totalOutstanding: string;
    totalOverdue: string;
  };
  currency: string;
  locale: string;
}) {
  const parts = [
    { key: 'current', label: '0g', val: Number(aging.current), color: 'var(--fos-success)' },
    { key: 'd1_30', label: '1–30g', val: Number(aging.d1_30), color: 'var(--fos-info)' },
    { key: 'd31_60', label: '31–60g', val: Number(aging.d31_60), color: 'var(--fos-warning)' },
    { key: 'd61_90', label: '61–90g', val: Number(aging.d61_90), color: '#f08c00' },
    { key: 'd90Plus', label: '90+g', val: Number(aging.d90Plus), color: 'var(--fos-danger)' },
  ];
  const total = Math.max(parts.reduce((s, p) => s + Math.max(0, p.val), 0), 1);

  return (
    <div className="private-panel fc-aging-card">
      <div className="fc-aging-head">
        <h4>{title}</h4>
        <strong>{formatMoney(aging.totalOutstanding, currency, locale)}</strong>
      </div>
      <div className="fc-aging-track" aria-hidden="true">
        {parts.map(p =>
          p.val > 0 ? (
            <span
              key={p.key}
              style={{ width: `${(p.val / total) * 100}%`, background: p.color }}
              title={`${p.label}: ${formatMoney(String(p.val), currency, locale)}`}
            />
          ) : null,
        )}
      </div>
      <div className="fc-aging-legend">
        {parts.map(p => (
          <div key={p.key}>
            <span className="fc-dot" style={{ background: p.color }} />
            <small>{p.label}</small>
            <b>{formatMoney(String(p.val), currency, locale)}</b>
          </div>
        ))}
      </div>
      <small className="fc-muted">
        Vadesi geçmiş: <strong>{formatMoney(aging.totalOverdue, currency, locale)}</strong>
      </small>
    </div>
  );
}

export function InsightsPanel({
  title,
  insights,
  locale,
}: {
  title: string;
  insights: FinanceInsight[];
  locale: string;
}) {
  if (insights.length === 0) {
    return (
      <section className="private-panel fc-insights">
        <div className="fc-section-title">
          <CheckCircle2 size={16} aria-hidden="true" />
          <h3>{title}</h3>
        </div>
        <p className="fc-muted">Kritik anomali veya eşik aşımı tespit edilmedi.</p>
      </section>
    );
  }
  return (
    <section className="private-panel fc-insights">
      <div className="fc-section-title">
        <AlertTriangle size={16} aria-hidden="true" />
        <h3>{title}</h3>
      </div>
      <div className="fc-insight-grid">
        {insights.map(item => {
          const tone = item.severity === 'CRITICAL' ? 'danger' : item.severity === 'WARNING' ? 'warning' : 'info';
          const Icon = item.severity === 'INFO' ? Info : AlertTriangle;
          return (
            <article key={item.id} className={`fc-insight-card fc-tone-${tone}`}>
              <div className="fc-insight-head">
                <span className="fc-insight-title"><Icon size={14} aria-hidden="true" />{item.title}</span>
                <StatusBadge tone={tone}>{item.confidence}</StatusBadge>
              </div>
              <p>{item.reason}</p>
              {item.financialImpact && item.currency && (
                <strong className="fc-insight-impact">{formatMoney(item.financialImpact, item.currency, locale)}</strong>
              )}
              <small className="fc-insight-action">{item.recommendedAction}</small>
            </article>
          );
        })}
      </div>
    </section>
  );
}

export function DrilldownDrawer({
  open,
  title,
  subtitle,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string | null;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fc-drawer-backdrop" role="presentation" onClick={onClose}>
      <aside className="fc-drawer" role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()}>
        <header className="fc-drawer-head">
          <div>
            <h3>{title}</h3>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <Button className="secondary" type="button" onClick={onClose} aria-label="Close">
            <X size={16} />
          </Button>
        </header>
        <div className="fc-drawer-body">{children}</div>
      </aside>
    </div>
  );
}

export function ProfitabilityWaterfallChart({
  title,
  currency,
  locale,
  revenue,
  variableCost,
  directFixedCost,
  periodFixedPool,
  operatingProfit,
  unavailableLabel,
}: {
  title: string;
  currency: string;
  locale: string;
  revenue: string;
  variableCost: string;
  directFixedCost: string;
  periodFixedPool: string;
  operatingProfit: string | null;
  unavailableLabel: string;
}) {
  const tr = (t: string, e: string, d: string) => (locale === 'tr' ? t : locale === 'de' ? d : e);
  const steps = [
    { key: 'rev', label: tr('Gelir', 'Revenue', 'Umsatz'), amount: Number(revenue), raw: revenue, color: 'var(--fos-accent-fill)', sign: '+' },
    { key: 'var', label: tr('Değişken Gider', 'Variable Cost', 'Variable Kosten'), amount: Number(variableCost), raw: variableCost, color: 'var(--fos-warning)', sign: '−' },
    { key: 'dfx', label: tr('Sefer İçi Sabit', 'Direct Fixed', 'Direkte Fixkosten'), amount: Number(directFixedCost), raw: directFixedCost, color: 'var(--fos-warning)', sign: '−' },
    { key: 'pfx', label: tr('Dönem Sabit Havuzu', 'Period Fixed Pool', 'Perioden-Fixkosten'), amount: Number(periodFixedPool), raw: periodFixedPool, color: 'var(--fos-danger)', sign: '−' },
  ];
  const maxVal = Math.max(1, ...steps.map(s => Math.abs(s.amount)), Math.abs(Number(operatingProfit ?? 0)));

  return (
    <section className="private-panel fc-chart-card" aria-label={title}>
      <div className="fc-chart-header">
        <h3>{title}</h3>
        <StatusBadge tone={operatingProfit === null ? 'warning' : Number(operatingProfit) >= 0 ? 'success' : 'danger'}>
          {operatingProfit === null ? unavailableLabel : formatMoney(operatingProfit, currency, locale)}
        </StatusBadge>
      </div>
      <div style={{ display: 'grid', gap: 10 }}>
        {steps.map(s => {
          const pct = Math.min(100, (Math.abs(s.amount) / maxVal) * 100);
          return (
            <div key={s.key} style={{ display: 'grid', gridTemplateColumns: 'minmax(120px, 160px) 1fr auto', gap: 10, alignItems: 'center' }}>
              <span className="fc-muted" style={{ fontSize: 12 }}>{s.label}</span>
              <div className="fc-progress-track" style={{ height: 12 }}>
                <div className="fc-progress-fill" style={{ width: `${pct}%`, background: s.color }} />
              </div>
              <strong className="fc-num" style={{ fontSize: 12, minWidth: 100, textAlign: 'right' }}>
                {s.sign} {formatMoney(s.raw, currency, locale)}
              </strong>
            </div>
          );
        })}
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(120px, 160px) 1fr auto', gap: 10, alignItems: 'center', borderTop: '1px solid var(--fos-border-soft)', paddingTop: 8 }}>
          <strong style={{ fontSize: 12 }}>{tr('Faaliyet Kârı', 'Operating Profit', 'Betriebsgewinn')}</strong>
          <div className="fc-progress-track" style={{ height: 14 }}>
            <div
              className="fc-progress-fill"
              style={{
                width: operatingProfit === null ? '0%' : `${Math.min(100, (Math.abs(Number(operatingProfit)) / maxVal) * 100)}%`,
                background: operatingProfit !== null && Number(operatingProfit) >= 0 ? 'var(--fos-success)' : 'var(--fos-danger)',
              }}
            />
          </div>
          <strong className="fc-num" style={{ fontSize: 13, minWidth: 100, textAlign: 'right' }}>
            {operatingProfit === null ? unavailableLabel : formatMoney(operatingProfit, currency, locale)}
          </strong>
        </div>
      </div>
    </section>
  );
}
