'use client';
import { useState } from 'react';

export function formatMoney(val: string | number | null | undefined, currency: string): string {
  if (val === null || val === undefined || val === '') return 'UNAVAILABLE';
  const n = Number(val);
  if (!Number.isFinite(n)) return 'UNAVAILABLE';
  return new Intl.NumberFormat('tr-TR', {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
  }).format(n);
}

export function formatNum(val: number | string | null | undefined): string {
  if (val === null || val === undefined || val === '') return '—';
  const n = Number(val);
  if (!Number.isFinite(n)) return '—';
  return new Intl.NumberFormat('tr-TR').format(n);
}

export function EmptyState({ message }: { message: string }) {
  return (
    <div className="fa-empty" role="status">
      {message}
    </div>
  );
}

export interface SeriesPoint {
  label: string;
  values: number[];
}

export interface LineSeriesDef {
  name: string;
  color: string;
  dashed?: boolean;
  area?: boolean;
}

/** Accessible zero-dependency multi-series SVG line/area chart with hover tooltips. */
export function MultiLineChart({
  points,
  series,
  currency,
  ariaLabel,
  emptyMessage,
}: {
  points: SeriesPoint[];
  series: LineSeriesDef[];
  currency?: string;
  ariaLabel: string;
  emptyMessage: string;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const hasAnyNonZero = points.some((p) => p.values.some((v) => v !== 0));
  if (points.length === 0 || !hasAnyNonZero) {
    return <EmptyState message={emptyMessage} />;
  }

  const W = 680;
  const H = 200;
  const padL = 58;
  const padR = 24;
  const padT = 16;
  const padB = 26;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;

  const allVals = points.flatMap((p) => p.values);
  const rawMin = Math.min(0, ...allVals);
  const rawMax = Math.max(1, ...allVals);
  const span = rawMax - rawMin || 1;
  const xFor = (i: number) => (points.length === 1 ? padL + innerW / 2 : padL + (i / (points.length - 1)) * innerW);
  const yFor = (v: number) => padT + innerH - ((v - rawMin) / span) * innerH;
  const yZero = yFor(0);

  const fmtVal = (v: number) => (currency ? formatMoney(v, currency) : formatNum(v));
  const yTicks = [rawMin, rawMin + span / 2, rawMax];

  return (
    <div style={{ position: 'relative' }}>
      {hoverIdx !== null && points[hoverIdx] && (
        <div className="fa-tooltip">
          <div style={{ color: '#47edb0', fontWeight: 600 }}>{points[hoverIdx].label}</div>
          {series.map((s, si) => (
            <div key={s.name}>
              <span style={{ color: s.color }}>●</span> {s.name}: {fmtVal(points[hoverIdx].values[si] ?? 0)}
            </div>
          ))}
        </div>
      )}
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={ariaLabel}
        style={{ width: '100%', maxHeight: 230, height: 'auto', display: 'block' }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {yTicks.map((t, ti) => (
          <g key={ti}>
            <line x1={padL} x2={W - padR} y1={yFor(t)} y2={yFor(t)} stroke="#1d2b35" strokeDasharray={t === 0 ? '' : '3 3'} />
            <text x={padL - 6} y={yFor(t) + 3} textAnchor="end" fontSize="9.5" fill="#8ea3b1" fontFamily="monospace">
              {currency ? (Math.abs(t) >= 1000 ? `${(t / 1000).toFixed(0)}k` : t.toFixed(0)) : formatNum(Math.round(t))}
            </text>
          </g>
        ))}

        {series.map((s, si) => {
          const d = points
            .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yFor(p.values[si] ?? 0).toFixed(1)}`)
            .join(' ');
          const areaD = `${d} L ${xFor(points.length - 1).toFixed(1)} ${yZero.toFixed(1)} L ${xFor(0).toFixed(1)} ${yZero.toFixed(1)} Z`;
          return (
            <g key={s.name}>
              {s.area && <path d={areaD} fill={s.color} fillOpacity={0.11} />}
              <path d={d} fill="none" stroke={s.color} strokeWidth={2} strokeDasharray={s.dashed ? '5 3' : undefined} />
            </g>
          );
        })}

        {points.map((p, i) => {
          const x = xFor(i);
          const showLabel = points.length <= 8 || i % Math.ceil(points.length / 6) === 0 || i === points.length - 1;
          return (
            <g key={p.label} onMouseEnter={() => setHoverIdx(i)} style={{ cursor: 'crosshair' }}>
              <rect x={x - innerW / Math.max(points.length * 2, 2)} y={padT} width={innerW / Math.max(points.length, 1)} height={innerH} fill="transparent" />
              {hoverIdx === i && <line x1={x} x2={x} y1={padT} y2={padT + innerH} stroke="#385b4e" />}
              {series.map((s, si) => (
                <circle key={s.name} cx={x} cy={yFor(p.values[si] ?? 0)} r={hoverIdx === i ? 3.5 : 2} fill={s.color} />
              ))}
              {showLabel && (
                <text x={x} y={H - 8} textAnchor="middle" fontSize="9.5" fill="#8ea3b1" fontFamily="monospace">
                  {/^\d{4}-\d{2}$/.test(p.label) ? p.label.slice(2) : p.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <div className="fa-legend" style={{ marginTop: 6 }}>
        {series.map((s) => (
          <span key={s.name}>
            <i style={{ background: s.color }} />
            {s.name}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Grouped vertical bar chart (e.g. cash inflow/outflow, registrations/MAU). */
export function GroupedBarChart({
  points,
  series,
  currency,
  ariaLabel,
  emptyMessage,
}: {
  points: SeriesPoint[];
  series: Array<{ name: string; color: string }>;
  currency?: string;
  ariaLabel: string;
  emptyMessage: string;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const hasAny = points.some((p) => p.values.some((v) => v !== 0));
  if (points.length === 0 || !hasAny) return <EmptyState message={emptyMessage} />;

  const W = 520;
  const H = 195;
  const padL = 50;
  const padR = 12;
  const padT = 14;
  const padB = 26;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;

  const allVals = points.flatMap((p) => p.values);
  const minVal = Math.min(0, ...allVals);
  const maxVal = Math.max(1, ...allVals);
  const span = maxVal - minVal || 1;
  const yZero = padT + innerH - ((0 - minVal) / span) * innerH;
  const yFor = (v: number) => padT + innerH - ((v - minVal) / span) * innerH;
  const groupW = innerW / points.length;
  const barW = Math.max(3, Math.min(18, (groupW - 6) / Math.max(series.length, 1)));
  const fmtVal = (v: number) => (currency ? formatMoney(v, currency) : formatNum(v));

  return (
    <div style={{ position: 'relative' }}>
      {hoverIdx !== null && points[hoverIdx] && (
        <div className="fa-tooltip">
          <div style={{ color: '#47edb0', fontWeight: 600 }}>{points[hoverIdx].label}</div>
          {series.map((s, si) => (
            <div key={s.name}>
              <span style={{ color: s.color }}>■</span> {s.name}: {fmtVal(points[hoverIdx].values[si] ?? 0)}
            </div>
          ))}
        </div>
      )}
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={ariaLabel}
        style={{ width: '100%', maxHeight: 230, height: 'auto', display: 'block' }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        <line x1={padL} x2={W - padR} y1={yZero} y2={yZero} stroke="#314552" />
        <text x={padL - 5} y={padT + 8} textAnchor="end" fontSize="9.5" fill="#8ea3b1" fontFamily="monospace">
          {currency ? (maxVal >= 1000 ? `${(maxVal / 1000).toFixed(0)}k` : maxVal.toFixed(0)) : formatNum(maxVal)}
        </text>
        <text x={padL - 5} y={yZero + 3} textAnchor="end" fontSize="9.5" fill="#8ea3b1" fontFamily="monospace">
          0
        </text>
        {points.map((p, i) => {
          const gx = padL + i * groupW + (groupW - barW * series.length) / 2;
          const showLabel = points.length <= 7 || i % Math.ceil(points.length / 6) === 0 || i === points.length - 1;
          return (
            <g key={p.label} onMouseEnter={() => setHoverIdx(i)} style={{ cursor: 'pointer' }}>
              {series.map((s, si) => {
                const v = p.values[si] ?? 0;
                const y = Math.min(yZero, yFor(v));
                const h = Math.max(1, Math.abs(yFor(v) - yZero));
                return <rect key={s.name} x={gx + si * barW} y={y} width={barW - 1} height={h} rx={1} fill={s.color} opacity={hoverIdx === null || hoverIdx === i ? 0.92 : 0.45} />;
              })}
              {showLabel && (
                <text x={padL + i * groupW + groupW / 2} y={H - 8} textAnchor="middle" fontSize="9" fill="#8ea3b1" fontFamily="monospace">
                  {/^\d{4}-\d{2}$/.test(p.label) ? p.label.slice(2) : p.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <div className="fa-legend" style={{ marginTop: 6 }}>
        {series.map((s) => (
          <span key={s.name}>
            <i style={{ background: s.color }} />
            {s.name}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Accessible horizontal bar chart for categorical distributions, funnels, and expense breakdowns. */
export function HorizontalBarList({
  items,
  currency,
  ariaLabel,
  emptyMessage,
}: {
  items: Array<{ label: string; value: number | null; color: string; status?: string; note?: string }>;
  currency?: string;
  ariaLabel: string;
  emptyMessage: string;
}) {
  const valid = items.filter((it) => it.value !== null && Number.isFinite(it.value));
  const maxVal = Math.max(0, ...valid.map((it) => Math.abs(it.value ?? 0)));
  if (items.length === 0 || (maxVal === 0 && items.every((i) => i.status !== 'UNAVAILABLE'))) {
    return <EmptyState message={emptyMessage} />;
  }

  return (
    <div role="list" aria-label={ariaLabel} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {items.map((it) => {
        const pct = maxVal > 0 && it.value !== null ? Math.max(2, (Math.abs(it.value) / maxVal) * 100) : 0;
        const display =
          it.status === 'UNAVAILABLE' || it.value === null
            ? 'UNAVAILABLE'
            : currency
              ? formatMoney(it.value, currency)
              : formatNum(it.value);
        return (
          <div role="listitem" key={it.label} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', font: '11px var(--fos-font-mono, monospace)', gap: 8 }}>
              <span style={{ color: '#d7e3ea', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.label}</span>
              <span style={{ color: it.value === null ? '#ff757f' : '#f4f9fb', fontWeight: 600 }}>
                {display}
                {it.note ? <em style={{ color: '#8ea3b1', fontStyle: 'normal', marginLeft: 6 }}>({it.note})</em> : null}
              </span>
            </div>
            <div style={{ height: 7, background: '#142029', borderRadius: 2, overflow: 'hidden' }}>
              <div style={{ width: `${pct}%`, height: '100%', background: it.value === null ? '#5c272d' : it.color, borderRadius: 2 }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Accessible SVG donut breakdown chart for composition metrics. */
export function DonutChart({
  slices,
  currency,
  ariaLabel,
  emptyMessage,
}: {
  slices: Array<{ label: string; value: number; color: string }>;
  currency?: string;
  ariaLabel: string;
  emptyMessage: string;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const pos = slices.filter((s) => s.value > 0);
  const total = pos.reduce((a, b) => a + b.value, 0);
  if (pos.length === 0 || total <= 0) return <EmptyState message={emptyMessage} />;

  const R = 52;
  const C = 2 * Math.PI * R;
  const arcs = pos.reduce<Array<{ label: string; value: number; color: string; len: number; offset: number }>>((acc, s) => {
    const prevEnd = acc.length > 0 ? acc[acc.length - 1].offset + acc[acc.length - 1].len : 0;
    acc.push({ ...s, len: (s.value / total) * C, offset: prevEnd });
    return acc;
  }, []);

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
      <svg viewBox="0 0 140 140" width={140} height={140} role="img" aria-label={ariaLabel} onMouseLeave={() => setHoverIdx(null)}>
        <circle cx={70} cy={70} r={R} fill="none" stroke="#18242c" strokeWidth={18} />
        {arcs.map((s, idx) => (
          <circle
            key={s.label}
            cx={70}
            cy={70}
            r={R}
            fill="none"
            stroke={s.color}
            strokeWidth={hoverIdx === idx ? 21 : 18}
            strokeDasharray={`${s.len} ${C - s.len}`}
            strokeDashoffset={-s.offset}
            transform="rotate(-90 70 70)"
            onMouseEnter={() => setHoverIdx(idx)}
            style={{ cursor: 'pointer' }}
          />
        ))}
        <text x={70} y={67} textAnchor="middle" fontSize="10" fill="#8ea3b1" fontFamily="monospace">
          {hoverIdx !== null ? pos[hoverIdx]?.label.slice(0, 10) : 'TOPLAM'}
        </text>
        <text x={70} y={82} textAnchor="middle" fontSize="11" fontWeight="700" fill="#f4f9fb" fontFamily="monospace">
          {hoverIdx !== null
            ? currency
              ? `${((pos[hoverIdx].value / total) * 100).toFixed(1)}%`
              : formatNum(pos[hoverIdx].value)
            : currency
              ? (total >= 1000 ? `${(total / 1000).toFixed(1)}k` : total.toFixed(0))
              : formatNum(total)}
        </text>
      </svg>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 5, font: '11px var(--fos-font-mono, monospace)', flex: 1, minWidth: 140 }}>
        {pos.map((s) => (
          <div key={s.label} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            <span>
              <i style={{ display: 'inline-block', width: 8, height: 8, background: s.color, borderRadius: 2, marginRight: 6 }} />
              {s.label}
            </span>
            <b style={{ color: '#f4f9fb' }}>
              {currency ? formatMoney(s.value, currency) : formatNum(s.value)} ({((s.value / total) * 100).toFixed(0)}%)
            </b>
          </div>
        ))}
      </div>
    </div>
  );
}
