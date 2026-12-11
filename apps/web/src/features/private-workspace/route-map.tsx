'use client';

import { useState } from 'react';
import type { DataSourceKind, RouteAlternative } from '@freightos/contracts';
import { AlertTriangle, Minus, Plus, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useRoutingCopy } from './routing-copy';

const LON_MIN = -10;
const LON_MAX = 40;
const LAT_MIN = 35;
const LAT_MAX = 58;
const W = 840;
const H = 440;

function projectPoint([lon, lat]: readonly [number, number]): [number, number] {
  const x = ((lon - LON_MIN) / (LON_MAX - LON_MIN)) * W;
  const y = ((LAT_MAX - lat) / (LAT_MAX - LAT_MIN)) * H;
  return [
    Math.max(12, Math.min(W - 12, Number(x.toFixed(1)))),
    Math.max(12, Math.min(H - 12, Number(y.toFixed(1)))),
  ];
}

function toPolylinePath(points: ReadonlyArray<readonly [number, number]>): string {
  if (points.length === 0) return '';
  return points
    .map((pt, idx) => {
      const [x, y] = projectPoint(pt);
      return `${idx === 0 ? 'M' : 'L'} ${x} ${y}`;
    })
    .join(' ');
}

const REFERENCE_HUBS: Array<{ name: string; coord: [number, number] }> = [
  { name: 'Rotterdam', coord: [4.4792, 51.9225] },
  { name: 'Hamburg', coord: [9.9937, 53.5511] },
  { name: 'Paris', coord: [2.3522, 48.8566] },
  { name: 'Lyon', coord: [4.8357, 45.764] },
  { name: 'Milano', coord: [9.19, 45.4642] },
  { name: 'München', coord: [11.582, 48.1351] },
  { name: 'Wien', coord: [16.3738, 48.2082] },
  { name: 'Budapest', coord: [19.0402, 47.4979] },
  { name: 'București', coord: [26.1025, 44.4268] },
  { name: 'Sofia', coord: [23.3219, 42.6977] },
  { name: 'İstanbul', coord: [28.9784, 41.0082] },
  { name: 'Ankara', coord: [32.8597, 39.9334] },
];

export function RouteMap({
  alternatives,
  selectedAlternativeId,
  onSelectAlternative,
  dataSourceKind,
  demo,
  providerUnconfigured,
}: {
  alternatives: readonly RouteAlternative[];
  selectedAlternativeId: string | null;
  onSelectAlternative: (alternativeId: string) => void;
  dataSourceKind: DataSourceKind;
  demo?: boolean;
  providerUnconfigured?: boolean;
}) {
  const { tr, enumText } = useRoutingCopy();
  const [zoom, setZoom] = useState(1);

  const selectedAlt =
    alternatives.find(a => a.alternativeId === selectedAlternativeId) ?? alternatives[0] ?? null;
  const hasRealGeometry =
    selectedAlt !== null && selectedAlt.legs.some(leg => leg.geometry.length >= 2);
  const isSynthetic = demo || dataSourceKind === 'FIXTURE_SYNTHETIC';

  return (
    <section
      className="private-panel route-map-panel"
      aria-label={tr('Kamyon rota haritası', 'Truck route map', 'Lkw-Routenkarte')}
    >
      <div className="route-map-header">
        <div>
          <h3>{tr('Avrupa ve Türkiye Karayolu Ağı', 'European & Turkey Road Network', 'Europa- & Türkei-Straßennetz')}</h3>
          <p className="finance-meta">
            {enumText(dataSourceKind)}
            {selectedAlt ? ` · ${selectedAlt.countrySequence.join(' → ') || '—'}` : ''}
          </p>
        </div>
        <div className="route-map-zoom">
          <Button
            type="button"
            className="secondary"
            aria-label={tr('Haritayı yakınlaştır', 'Zoom in map', 'Karte vergrößern')}
            onClick={() => setZoom(z => Math.min(2, Number((z + 0.25).toFixed(2))))}
          >
            <Plus size={15} aria-hidden="true" />
          </Button>
          <Button
            type="button"
            className="secondary"
            aria-label={tr('Haritayı uzaklaştır', 'Zoom out map', 'Karte verkleinern')}
            onClick={() => setZoom(z => Math.max(1, Number((z - 0.25).toFixed(2))))}
          >
            <Minus size={15} aria-hidden="true" />
          </Button>
          <Button
            type="button"
            className="secondary"
            aria-label={tr('Yakınlaştırmayı sıfırla', 'Reset zoom', 'Zoom zurücksetzen')}
            onClick={() => setZoom(1)}
          >
            <RotateCcw size={15} aria-hidden="true" />
          </Button>
        </div>
      </div>

      {isSynthetic && (
        <div className="route-synthetic-banner" role="status">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>
            {tr(
              'Demo / Fixture sentetik rota verisi gösteriliyor — canlı ticari sağlayıcı navigasyonu değildir.',
              'Demo / Fixture synthetic route data shown — not live commercial truck navigation.',
              'Synthetische Demo-/Fixture-Routendaten — keine kommerzielle Live-Lkw-Navigation.',
            )}
          </span>
        </div>
      )}

      <div className="route-map-viewport">
        {!hasRealGeometry ? (
          <div className="route-map-unavailable" role="status">
            <strong>
              {providerUnconfigured
                ? tr('Rota sağlayıcısı yapılandırılmadı', 'Routing provider not configured', 'Routing-Anbieter nicht konfiguriert')
                : tr('Doğrulanmış rota geometrisi kullanılamıyor (UNAVAILABLE)', 'Verified route geometry unavailable (UNAVAILABLE)', 'Verifizierte Routengeometrie nicht verfügbar (UNAVAILABLE)')}
            </strong>
            <p>
              {tr(
                'Kuş uçuşu düz çizgi rota olarak gösterilmez. Gerçek sağlayıcı geometrisi için yapılandırılmış bir kamyon rota sağlayıcısı gerekir.',
                'Straight-line crow-flies paths are never rendered as truck routes. A configured routing provider is required for geometry.',
                'Luftlinien werden niemals als Lkw-Route dargestellt. Für Geometrie ist ein konfigurierter Anbieter erforderlich.',
              )}
            </p>
          </div>
        ) : (
          <svg
            className="route-map-svg"
            viewBox={`0 0 ${W} ${H}`}
            style={{ transform: `scale(${zoom})`, transformOrigin: 'center center' }}
            role="img"
            aria-label={tr(
              'Kamyon rota geometrisi ve alternatif güzergâhlar',
              'Truck route geometry and alternative corridors',
              'Lkw-Routengeometrie und alternative Korridore',
            )}
          >
            <defs>
              <pattern id="routeGridPattern" width="32" height="32" patternUnits="userSpaceOnUse">
                <path d="M 32 0 L 0 0 0 32" fill="none" stroke="currentColor" strokeOpacity="0.08" strokeWidth="1" />
              </pattern>
            </defs>
            <rect width={W} height={H} fill="url(#routeGridPattern)" />

            {/* Background reference hubs */}
            {REFERENCE_HUBS.map(hub => {
              const [hx, hy] = projectPoint(hub.coord);
              return (
                <g key={hub.name} className="route-map-hub">
                  <circle cx={hx} cy={hy} r={2.5} />
                  <text x={hx + 5} y={hy - 4}>{hub.name}</text>
                </g>
              );
            })}

            {/* Unselected alternatives rendered dimmed behind selected */}
            {alternatives
              .filter(alt => alt.alternativeId !== selectedAlt?.alternativeId)
              .map(alt => (
                <g
                  key={alt.alternativeId}
                  className="route-map-alt-dim"
                  onClick={() => onSelectAlternative(alt.alternativeId)}
                >
                  {alt.legs.map(leg => (
                    <path
                      key={leg.legId}
                      d={toPolylinePath(leg.geometry)}
                      fill="none"
                      strokeDasharray={leg.isLoaded ? undefined : '6 5'}
                    />
                  ))}
                </g>
              ))}

            {/* Selected alternative legs: dashed empty vs solid loaded */}
            {selectedAlt?.legs.map(leg => (
              <path
                key={leg.legId}
                d={toPolylinePath(leg.geometry)}
                fill="none"
                className={leg.isLoaded ? 'route-leg-loaded' : 'route-leg-empty'}
                strokeDasharray={leg.isLoaded ? undefined : '8 6'}
              >
                <title>{`${enumText(leg.legKind)} · ${leg.distanceKm} km`}</title>
              </path>
            ))}

            {/* Endpoint pins for selected alternative */}
            {selectedAlt?.legs.map((leg, idx) => {
              const startPt = leg.geometry[0];
              const endPt = leg.geometry[leg.geometry.length - 1];
              const [sx, sy] = startPt ? projectPoint(startPt) : [0, 0];
              const [ex, ey] = endPt ? projectPoint(endPt) : [0, 0];
              const isLast = idx === selectedAlt.legs.length - 1;
              return (
                <g key={`pins-${leg.legId}`}>
                  {startPt && (
                    <g className={idx === 0 && !leg.isLoaded ? 'route-pin-start' : 'route-pin-pickup'}>
                      <circle cx={sx} cy={sy} r={6} />
                      <text x={sx + 9} y={sy + 4}>
                        {leg.origin.city ?? (idx === 0 ? 'Start' : 'Stop')}
                      </text>
                    </g>
                  )}
                  {isLast && endPt && (
                    <g className="route-pin-delivery">
                      <circle cx={ex} cy={ey} r={6.5} />
                      <text x={ex + 9} y={ey + 4}>
                        {leg.destination.city ?? 'Delivery'}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}

            {/* Toll / Bridge / Tunnel badges near segment midpoints */}
            {selectedAlt?.tollSummary.events.slice(0, 6).map((ev, eIdx) => {
              const firstLeg = selectedAlt.legs[0];
              if (!firstLeg || firstLeg.geometry.length === 0) return null;
              const geomIdx = Math.min(
                firstLeg.geometry.length - 1,
                Math.floor(((eIdx + 1) / (Math.min(6, selectedAlt.tollSummary.events.length) + 1)) * firstLeg.geometry.length),
              );
              const [tx, ty] = projectPoint(firstLeg.geometry[geomIdx]);
              return (
                <g key={ev.chargeEventId} className="route-toll-marker">
                  <rect x={tx - 11} y={ty - 16} width={22} height={14} rx={3} />
                  <text x={tx} y={ty - 6} textAnchor="middle">{ev.country}</text>
                  <title>{`${ev.country} · ${ev.operator} · ${ev.amount ?? '—'} ${ev.currency}`}</title>
                </g>
              );
            })}
          </svg>
        )}
      </div>

      <div className="route-map-legend">
        <span><i className="legend-loaded" />{tr('Yüklü bacak', 'Loaded leg', 'Lastfahrt')}</span>
        <span><i className="legend-empty" />{tr('Boş bacak', 'Empty leg', 'Leerfahrt')}</span>
        <span><i className="legend-alt" />{tr('Alternatif rota', 'Alternative route', 'Alternativroute')}</span>
        <span><i className="legend-toll" />{tr('Ücretli geçiş / ülke', 'Toll / country node', 'Maut / Länderpunkt')}</span>
      </div>
    </section>
  );
}
