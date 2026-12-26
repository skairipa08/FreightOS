'use client';
import { useId, useState } from 'react';
import type { CohortRow, WaterfallStep } from './types';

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

export function formatCompactMoney(val: number, currency: string): string {
  if (!Number.isFinite(val)) return '—';
  const sign = val < 0 ? '-' : '';
  const abs = Math.abs(val);
  const sym = currency === 'TRY' ? '₺' : currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : '$';
  if (abs >= 1_000_000) return `${sign}${sym}${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}${sym}${(abs / 1_000).toFixed(abs % 1_000 === 0 ? 0 : 1)}k`;
  return `${sign}${sym}${abs.toFixed(0)}`;
}

export function formatNum(val: number | string | null | undefined): string {
  if (val === null || val === undefined || val === '') return '—';
  const n = Number(val);
  if (!Number.isFinite(n)) return '—';
  return new Intl.NumberFormat('tr-TR').format(n);
}

/** Neutralizes CSV formula injection (=, +, -, @, tab, CR) before export. */
export function safeCsvCell(raw: string | number | null | undefined): string {
  const s = raw === null || raw === undefined ? '' : String(raw);
  const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${neutralized.replaceAll('"', '""')}"`;
}

export function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number | null | undefined>>) {
  const lines = [headers.map(safeCsvCell).join(','), ...rows.map((r) => r.map(safeCsvCell).join(','))];
  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function EmptyState({ message, kind = 'empty' }: { message: string; kind?: 'empty' | 'unavailable' | 'no_data' }) {
  return (
    <div className={`fa-empty fa-empty-${kind}`} role="status">
      <span className="fa-empty-tag">{kind === 'unavailable' ? 'UNAVAILABLE' : kind === 'no_data' ? 'NO_DATA' : 'VERİ YOK'}</span>
      <span>{message}</span>
    </div>
  );
}

export function Sparkline({ data, color = 'var(--fos-accent, #57e2b3)' }: { data: number[]; color?: string }) {
  const hasNonZero = data.some((v) => v !== 0);
  if (data.length < 2 || !hasNonZero) return null;
  const W = 76;
  const H = 26;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const span = max - min || 1;
  const points = data
    .map((v, i) => {
      const x = (i / (data.length - 1)) * (W - 4) + 2;
      const y = H - 3 - ((v - min) / span) * (H - 6);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true" className="fa-sparkline">
      <polyline points={points} fill="none" stroke={color} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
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

function SrDataTable({
  caption,
  points,
  series,
  fmtVal,
}: {
  caption: string;
  points: SeriesPoint[];
  series: Array<{ name: string }>;
  fmtVal: (v: number) => string;
}) {
  return (
    <div className="sr-only">
      <table>
        <caption>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Dönem</th>
            {series.map((s) => (
              <th key={s.name} scope="col">{s.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {points.map((p) => (
            <tr key={p.label}>
              <th scope="row">{p.label}</th>
              {series.map((s, si) => (
                <td key={s.name}>{fmtVal(p.values[si] ?? 0)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Accessible zero-dependency multi-series SVG line/area chart (21st.dev Layro rules adapted to FreightOS tokens). */
export function MultiLineChart({
  points,
  series,
  currency,
  ariaLabel,
  emptyMessage,
  emptyKind = 'no_data',
  height = 230,
}: {
  points: SeriesPoint[];
  series: LineSeriesDef[];
  currency?: string;
  ariaLabel: string;
  emptyMessage: string;
  emptyKind?: 'empty' | 'unavailable' | 'no_data';
  height?: number;
}) {
  const gradId = useId().replace(/:/g, '');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const hasAnyNonZero = points.some((p) => p.values.some((v) => v !== 0));
  if (points.length === 0 || !hasAnyNonZero) {
    return <EmptyState message={emptyMessage} kind={emptyKind} />;
  }

  const W = 720;
  const H = 220;
  const padL = 62;
  const padR = 26;
  const padT = 18;
  const padB = 30;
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
  const yTicks = [rawMin, rawMin + span * 0.5, rawMax];
  const labelStride = points.length <= 12 ? 1 : Math.ceil(points.length / 8);

  return (
    <div className="fa-chart-inner">
      {hoverIdx !== null && points[hoverIdx] && (
        <div
          className="fa-tooltip"
          style={{
            left: `${Math.min(72, Math.max(4, ((xFor(hoverIdx) - 20) / W) * 100))}%`,
          }}
        >
          <div className="fa-tooltip-title">{points[hoverIdx].label}</div>
          {series.map((s, si) => (
            <div key={s.name} className="fa-tooltip-row">
              <span><i style={{ background: s.color }} />{s.name}</span>
              <b>{fmtVal(points[hoverIdx].values[si] ?? 0)}</b>
            </div>
          ))}
        </div>
      )}
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={ariaLabel}
        style={{ width: '100%', maxHeight: height, height: 'auto', display: 'block' }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        <defs>
          {series.map((s, si) =>
            s.area ? (
              <linearGradient key={s.name} id={`${gradId}-${si}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={s.color} stopOpacity={0.18} />
                <stop offset="100%" stopColor={s.color} stopOpacity={0.01} />
              </linearGradient>
            ) : null,
          )}
        </defs>

        {yTicks.map((t, ti) => (
          <g key={ti}>
            <line
              x1={padL}
              x2={W - padR}
              y1={yFor(t)}
              y2={yFor(t)}
              stroke="var(--fos-border-subtle, #202e38)"
              strokeDasharray={t === 0 ? undefined : '3 3'}
            />
            <text
              x={padL - 8}
              y={yFor(t) + 3.5}
              textAnchor="end"
              fontSize="10"
              fill="var(--fos-text-muted, #93a8b4)"
              fontFamily="var(--fos-font-mono, monospace)"
            >
              {currency ? formatCompactMoney(t, currency) : formatNum(Math.round(t))}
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
              {s.area && <path d={areaD} fill={`url(#${gradId}-${si})`} />}
              <path
                d={d}
                fill="none"
                stroke={s.color}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray={s.dashed ? '5 4' : undefined}
              />
            </g>
          );
        })}

        {points.map((p, i) => {
          const x = xFor(i);
          const showLabel = i % labelStride === 0 || i === points.length - 1;
          const hitW = innerW / Math.max(points.length, 1);
          return (
            <g key={p.label} onMouseEnter={() => setHoverIdx(i)} style={{ cursor: 'crosshair' }}>
              <rect x={x - hitW / 2} y={padT} width={hitW} height={innerH + 14} fill="transparent" />
              {hoverIdx === i && (
                <line x1={x} x2={x} y1={padT} y2={padT + innerH} stroke="var(--fos-border-strong, #627f90)" strokeWidth={1} />
              )}
              {series.map((s, si) => (
                <circle
                  key={s.name}
                  cx={x}
                  cy={yFor(p.values[si] ?? 0)}
                  r={hoverIdx === i ? 4 : 2.25}
                  fill={s.color}
                  stroke={hoverIdx === i ? 'var(--fos-bg-surface, #121b22)' : 'none'}
                  strokeWidth={hoverIdx === i ? 1.5 : 0}
                />
              ))}
              {showLabel && (
                <text
                  x={x}
                  y={H - 8}
                  textAnchor="middle"
                  fontSize="9.5"
                  fill="var(--fos-text-muted, #93a8b4)"
                  fontFamily="var(--fos-font-mono, monospace)"
                >
                  {/^\d{4}-\d{2}$/.test(p.label) ? p.label.slice(2) : p.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <div className="fa-legend">
        {series.map((s) => (
          <span key={s.name}>
            <i style={{ background: s.color }} />
            {s.name}
          </span>
        ))}
      </div>
      <SrDataTable caption={ariaLabel} points={points} series={series} fmtVal={fmtVal} />
    </div>
  );
}

/** Grouped vertical bar chart with rounded top caps and sr-only table fallback. */
export function GroupedBarChart({
  points,
  series,
  currency,
  ariaLabel,
  emptyMessage,
  emptyKind = 'no_data',
  height = 220,
}: {
  points: SeriesPoint[];
  series: Array<{ name: string; color: string }>;
  currency?: string;
  ariaLabel: string;
  emptyMessage: string;
  emptyKind?: 'empty' | 'unavailable' | 'no_data';
  height?: number;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const hasAny = points.some((p) => p.values.some((v) => v !== 0));
  if (points.length === 0 || !hasAny) return <EmptyState message={emptyMessage} kind={emptyKind} />;

  const W = 640;
  const H = 210;
  const padL = 58;
  const padR = 16;
  const padT = 16;
  const padB = 30;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;

  const allVals = points.flatMap((p) => p.values);
  const minVal = Math.min(0, ...allVals);
  const maxVal = Math.max(1, ...allVals);
  const span = maxVal - minVal || 1;
  const yZero = padT + innerH - ((0 - minVal) / span) * innerH;
  const yFor = (v: number) => padT + innerH - ((v - minVal) / span) * innerH;
  const groupW = innerW / points.length;
  const barW = Math.max(3, Math.min(20, (groupW - 8) / Math.max(series.length, 1)));
  const fmtVal = (v: number) => (currency ? formatMoney(v, currency) : formatNum(v));
  const labelStride = points.length <= 12 ? 1 : Math.ceil(points.length / 8);

  return (
    <div className="fa-chart-inner">
      {hoverIdx !== null && points[hoverIdx] && (
        <div
          className="fa-tooltip"
          style={{
            left: `${Math.min(70, Math.max(4, ((padL + hoverIdx * groupW) / W) * 100))}%`,
          }}
        >
          <div className="fa-tooltip-title">{points[hoverIdx].label}</div>
          {series.map((s, si) => (
            <div key={s.name} className="fa-tooltip-row">
              <span><i style={{ background: s.color }} />{s.name}</span>
              <b>{fmtVal(points[hoverIdx].values[si] ?? 0)}</b>
            </div>
          ))}
        </div>
      )}
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={ariaLabel}
        style={{ width: '100%', maxHeight: height, height: 'auto', display: 'block' }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        <line x1={padL} x2={W - padR} y1={padT} y2={padT} stroke="var(--fos-border-subtle, #202e38)" strokeDasharray="3 3" />
        <line x1={padL} x2={W - padR} y1={yZero} y2={yZero} stroke="var(--fos-border-default, #293b47)" />
        <text x={padL - 8} y={padT + 4} textAnchor="end" fontSize="10" fill="var(--fos-text-muted, #93a8b4)" fontFamily="var(--fos-font-mono, monospace)">
          {currency ? formatCompactMoney(maxVal, currency) : formatNum(maxVal)}
        </text>
        {Math.abs(yFor(minVal) - yZero) > 16 || minVal === 0 ? (
          <text x={padL - 8} y={yZero + 3.5} textAnchor="end" fontSize="10" fill="var(--fos-text-muted, #93a8b4)" fontFamily="var(--fos-font-mono, monospace)">
            0
          </text>
        ) : null}
        {minVal < 0 && (
          <text x={padL - 8} y={padT + innerH + 2} textAnchor="end" fontSize="10" fill="var(--fos-text-muted, #93a8b4)" fontFamily="var(--fos-font-mono, monospace)">
            {currency ? formatCompactMoney(minVal, currency) : formatNum(minVal)}
          </text>
        )}
        {points.map((p, i) => {
          const gx = padL + i * groupW + (groupW - barW * series.length) / 2;
          const showLabel = i % labelStride === 0 || i === points.length - 1;
          return (
            <g key={p.label} onMouseEnter={() => setHoverIdx(i)} style={{ cursor: 'pointer' }}>
              <rect x={padL + i * groupW} y={padT} width={groupW} height={innerH + 14} fill="transparent" />
              {series.map((s, si) => {
                const v = p.values[si] ?? 0;
                const y = Math.min(yZero, yFor(v));
                const h = Math.max(v === 0 ? 0 : 2, Math.abs(yFor(v) - yZero));
                return (
                  <rect
                    key={s.name}
                    x={gx + si * barW}
                    y={y}
                    width={Math.max(2, barW - 1.5)}
                    height={h}
                    rx={2.5}
                    fill={s.color}
                    opacity={hoverIdx === null || hoverIdx === i ? 0.94 : 0.35}
                  />
                );
              })}
              {showLabel && (
                <text
                  x={padL + i * groupW + groupW / 2}
                  y={H - 8}
                  textAnchor="middle"
                  fontSize="9.5"
                  fill="var(--fos-text-muted, #93a8b4)"
                  fontFamily="var(--fos-font-mono, monospace)"
                >
                  {/^\d{4}-\d{2}$/.test(p.label) ? p.label.slice(2) : p.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <div className="fa-legend">
        {series.map((s) => (
          <span key={s.name}>
            <i style={{ background: s.color }} />
            {s.name}
          </span>
        ))}
      </div>
      <SrDataTable caption={ariaLabel} points={points} series={series} fmtVal={fmtVal} />
    </div>
  );
}

/** Accessible horizontal bar chart for categorical distributions, funnels, and expense breakdowns. */
export function HorizontalBarList({
  items,
  currency,
  ariaLabel,
  emptyMessage,
  emptyKind = 'no_data',
  onSelect,
}: {
  items: Array<{ key?: string; label: string; value: number | null; color: string; status?: string; note?: string }>;
  currency?: string;
  ariaLabel: string;
  emptyMessage: string;
  emptyKind?: 'empty' | 'unavailable' | 'no_data';
  onSelect?: (itemKey: string) => void;
}) {
  const valid = items.filter((it) => it.value !== null && Number.isFinite(it.value));
  const maxVal = Math.max(0, ...valid.map((it) => Math.abs(it.value ?? 0)));
  if (items.length === 0 || (maxVal === 0 && items.every((i) => i.status !== 'UNAVAILABLE'))) {
    return <EmptyState message={emptyMessage} kind={emptyKind} />;
  }

  return (
    <div role="list" aria-label={ariaLabel} className="fa-hbar-list">
      {items.map((it) => {
        const pct = maxVal > 0 && it.value !== null ? Math.max(it.value === 0 ? 0 : 2, (Math.abs(it.value) / maxVal) * 100) : 0;
        const isUnavail = it.status === 'UNAVAILABLE' || it.value === null;
        const display = isUnavail
          ? it.status === 'NO_DATA'
            ? 'NO_DATA'
            : 'UNAVAILABLE'
          : currency
            ? formatMoney(it.value, currency)
            : formatNum(it.value);
        const content = (
          <>
            <div className="fa-hbar-meta">
              <span className="fa-hbar-label">
                <i style={{ background: isUnavail ? 'var(--fos-danger-border, #5c272d)' : it.color }} />
                {it.label}
              </span>
              <span className={`fa-hbar-val${isUnavail ? ' unavail' : ''}`}>
                {display}
                {it.note ? <em>{it.note}</em> : null}
              </span>
            </div>
            <div className="fa-hbar-track">
              <div className="fa-hbar-fill" style={{ width: `${pct}%`, background: isUnavail ? 'transparent' : it.color }} />
            </div>
          </>
        );
        return onSelect && it.key ? (
          <button type="button" role="listitem" key={it.label} className="fa-hbar-item clickable" onClick={() => onSelect(it.key!)}>
            {content}
          </button>
        ) : (
          <div role="listitem" key={it.label} className="fa-hbar-item">
            {content}
          </div>
        );
      })}
    </div>
  );
}

/** Accessible SVG donut breakdown chart with interactive slice emphasis. */
export function DonutChart({
  slices,
  currency,
  centerLabel = 'TOPLAM',
  ariaLabel,
  emptyMessage,
  emptyKind = 'no_data',
}: {
  slices: Array<{ label: string; value: number; color: string }>;
  currency?: string;
  centerLabel?: string;
  ariaLabel: string;
  emptyMessage: string;
  emptyKind?: 'empty' | 'unavailable' | 'no_data';
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const pos = slices.filter((s) => s.value > 0);
  const total = pos.reduce((a, b) => a + b.value, 0);
  if (pos.length === 0 || total <= 0) return <EmptyState message={emptyMessage} kind={emptyKind} />;

  const R = 56;
  const C = 2 * Math.PI * R;
  const arcs = pos.reduce<Array<{ label: string; value: number; color: string; len: number; offset: number }>>((acc, s) => {
    const prevEnd = acc.length > 0 ? acc[acc.length - 1].offset + acc[acc.length - 1].len : 0;
    acc.push({ ...s, len: (s.value / total) * C, offset: prevEnd });
    return acc;
  }, []);

  return (
    <div className="fa-donut-wrap">
      <svg viewBox="0 0 152 152" width={152} height={152} role="img" aria-label={ariaLabel} onMouseLeave={() => setHoverIdx(null)}>
        <circle cx={76} cy={76} r={R} fill="none" stroke="var(--fos-chart-track, #1d2b35)" strokeWidth={18} />
        {arcs.map((s, idx) => (
          <circle
            key={s.label}
            cx={76}
            cy={76}
            r={R}
            fill="none"
            stroke={s.color}
            strokeWidth={hoverIdx === idx ? 22 : 18}
            strokeDasharray={`${Math.max(0, s.len - 1.5)} ${C - Math.max(0, s.len - 1.5)}`}
            strokeDashoffset={-s.offset}
            transform="rotate(-90 76 76)"
            opacity={hoverIdx === null || hoverIdx === idx ? 1 : 0.45}
            onMouseEnter={() => setHoverIdx(idx)}
            style={{ cursor: 'pointer', transition: 'stroke-width 140ms ease, opacity 140ms ease' }}
          />
        ))}
        <text x={76} y={71} textAnchor="middle" fontSize="9.5" fill="var(--fos-text-muted, #93a8b4)" fontFamily="var(--fos-font-mono, monospace)">
          {hoverIdx !== null ? pos[hoverIdx]?.label.slice(0, 12) : centerLabel}
        </text>
        <text x={76} y={88} textAnchor="middle" fontSize="13" fontWeight="700" fill="var(--fos-text-primary, #eff4f6)" fontFamily="var(--fos-font-mono, monospace)">
          {hoverIdx !== null
            ? `${((pos[hoverIdx].value / total) * 100).toFixed(1)}%`
            : currency
              ? formatCompactMoney(total, currency)
              : formatNum(total)}
        </text>
      </svg>
      <ul className="fa-donut-legend">
        {pos.map((s, idx) => (
          <li
            key={s.label}
            onMouseEnter={() => setHoverIdx(idx)}
            onMouseLeave={() => setHoverIdx(null)}
            className={hoverIdx === idx ? 'active' : undefined}
          >
            <span className="fa-donut-name">
              <i style={{ background: s.color }} />
              {s.label}
            </span>
            <span className="fa-donut-val">
              <b>{currency ? formatMoney(s.value, currency) : formatNum(s.value)}</b>
              <em>{((s.value / total) * 100).toFixed(1)}%</em>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Profitability Waterfall bridge chart. */
export function WaterfallChart({
  steps,
  currency,
  emptyMessage,
}: {
  steps: WaterfallStep[];
  currency: string;
  emptyMessage: string;
}) {
  const nums = steps.map((s) => Number(s.amount));
  if (steps.length === 0 || nums.every((v) => v === 0)) {
    return <EmptyState message={emptyMessage} kind="no_data" />;
  }
  const computed = steps.reduce<Array<WaterfallStep & { val: number; start: number; end: number; running: number }>>((acc, s) => {
    const prevRunning = acc.length > 0 ? acc[acc.length - 1].running : 0;
    const val = Number(s.amount);
    if (s.kind === 'TOTAL' || s.kind === 'SUBTOTAL') {
      acc.push({ ...s, val, start: Math.min(0, val), end: Math.max(0, val), running: val });
    } else {
      const next = prevRunning + val;
      acc.push({ ...s, val, start: Math.min(prevRunning, next), end: Math.max(prevRunning, next), running: next });
    }
    return acc;
  }, []);

  const minV = Math.min(0, ...computed.map((c) => c.start));
  const maxV = Math.max(1, ...computed.map((c) => c.end));
  const span = maxV - minV || 1;
  const W = 720;
  const H = 225;
  const padL = 62;
  const padR = 16;
  const padT = 18;
  const padB = 42;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;
  const yFor = (v: number) => padT + innerH - ((v - minV) / span) * innerH;
  const stepW = innerW / computed.length;
  const barW = Math.min(54, stepW * 0.62);

  return (
    <div className="fa-chart-inner">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Kârlılık şelale grafiği" style={{ width: '100%', maxHeight: 245, height: 'auto', display: 'block' }}>
        <line x1={padL} x2={W - padR} y1={yFor(0)} y2={yFor(0)} stroke="var(--fos-border-default, #293b47)" />
        <text x={padL - 8} y={padT + 4} textAnchor="end" fontSize="10" fill="var(--fos-text-muted, #93a8b4)" fontFamily="var(--fos-font-mono, monospace)">
          {formatCompactMoney(maxV, currency)}
        </text>
        <text x={padL - 8} y={yFor(0) + 3.5} textAnchor="end" fontSize="10" fill="var(--fos-text-muted, #93a8b4)" fontFamily="var(--fos-font-mono, monospace)">
          0
        </text>
        {computed.map((c, i) => {
          const x = padL + i * stepW + (stepW - barW) / 2;
          const y = yFor(c.end);
          const h = Math.max(2, yFor(c.start) - yFor(c.end));
          const fill =
            c.kind === 'SUBTRACT'
              ? 'var(--fos-danger, #ffa294)'
              : c.val < 0
                ? 'var(--fos-danger, #ffa294)'
                : c.kind === 'SUBTOTAL'
                  ? 'var(--fos-info, #7ac0fa)'
                  : 'var(--fos-accent-fill, #32d6a0)';
          return (
            <g key={c.key}>
              <rect x={x} y={y} width={barW} height={h} rx={3} fill={fill} opacity={0.9} />
              <text
                x={x + barW / 2}
                y={Math.max(12, y - 4)}
                textAnchor="middle"
                fontSize="9"
                fill="var(--fos-text-primary, #eff4f6)"
                fontFamily="var(--fos-font-mono, monospace)"
              >
                {formatCompactMoney(c.val, currency)}
              </text>
              <text
                x={x + barW / 2}
                y={H - 18}
                textAnchor="middle"
                fontSize="8.5"
                fill="var(--fos-text-muted, #93a8b4)"
                fontFamily="var(--fos-font-mono, monospace)"
              >
                {c.label.length > 13 ? `${c.label.slice(0, 12)}…` : c.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** Cohort retention matrix built strictly from real User + AuditLog.LOGIN_SUCCEEDED data. */
export function CohortHeatmap({ rows, emptyMessage }: { rows: CohortRow[]; emptyMessage: string }) {
  if (!rows || rows.length === 0) {
    return <EmptyState message={emptyMessage} kind="no_data" />;
  }
  const offsets = [0, 1, 2, 3, 4, 5];
  return (
    <div className="fa-table-wrap">
      <table className="fa-table fa-cohort-table">
        <thead>
          <tr>
            <th>Kohort</th>
            <th className="num">Boyut</th>
            {offsets.map((o) => (
              <th key={o} className="num">Ay +{o}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.cohortMonth}>
              <td>{r.cohortMonth}</td>
              <td className="num">{formatNum(r.cohortSize)}</td>
              {offsets.map((o) => {
                const cell = r.months.find((m) => m.offset === o);
                const pct = cell?.pct !== null && cell?.pct !== undefined ? Number(cell.pct) : null;
                const alpha = pct === null ? 0 : Math.min(0.65, 0.08 + (pct / 100) * 0.57);
                return (
                  <td
                    key={o}
                    className="num"
                    style={pct !== null ? { background: `rgba(50, 214, 160, ${alpha.toFixed(2)})`, color: '#eff4f6' } : { color: 'var(--fos-text-muted)' }}
                    title={cell?.retained !== null && cell?.retained !== undefined ? `${cell.retained} / ${r.cohortSize} kullanıcı` : 'Veri yok'}
                  >
                    {pct !== null ? `${pct.toFixed(0)}%` : '—'}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function SkeletonDashboard() {
  return (
    <div className="fa-skeleton-wrap" aria-busy="true" aria-label="Analitik verisi yükleniyor">
      <div className="fa-kpi-grid">
        {Array.from({ length: 12 }).map((_, i) => (
          <div key={i} className="fa-skel-card" />
        ))}
      </div>
      <div className="fa-chart-grid" style={{ marginTop: 14 }}>
        <div className="fa-skel-chart wide" />
        <div className="fa-skel-chart" />
      </div>
    </div>
  );
}
