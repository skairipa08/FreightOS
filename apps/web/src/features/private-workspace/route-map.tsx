'use client';

import { PilotMap } from './pilot-map';
import { useState } from 'react';
import type { DataSourceKind, RouteAlternative } from '@freightos/contracts';
import { AlertTriangle, Minus, Plus, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SourceTag } from '@/components/ui/feedback';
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
  const [camera, setCamera] = useState({ route: selectedAlternativeId, zoom: 1 });
  const zoom = camera.route === selectedAlternativeId ? camera.zoom : 1;
  const setZoom = (value: number) => setCamera({ route: selectedAlternativeId, zoom: value });
  const [layers, setLayers] = useState<{
    traffic: boolean;
    weather: boolean;
    risks: boolean;
    rest: boolean;
    borders: boolean;
    eta: boolean;
  }>({
    traffic: true,
    weather: true,
    risks: true,
    rest: true,
    borders: true,
    eta: false,
  });

  const toggleLayer = (key: keyof typeof layers) =>
    setLayers(prev => ({ ...prev, [key]: !prev[key] }));

  const selectedAlt =
    alternatives.find(a => a.alternativeId === selectedAlternativeId) ?? alternatives[0] ?? null;
  const hasRealGeometry =
    selectedAlt !== null && selectedAlt.legs.some(leg => leg.geometry.length >= 2);
  const points = selectedAlt?.legs.filter(leg => leg.geometry.length >= 2).flatMap(leg => leg.geometry.map(projectPoint)) ?? [];
  const bounds = points.reduce((box, [x, y]) => ({
    left: Math.min(box.left, x), right: Math.max(box.right, x),
    top: Math.min(box.top, y), bottom: Math.max(box.bottom, y),
  }), { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity });
  const width = Math.max(180, bounds.right - bounds.left + 84, (bounds.bottom - bounds.top + 84) * W / H) / zoom;
  const height = width * H / W;
  const viewBox = points.length
    ? `${(bounds.left + bounds.right - width) / 2} ${(bounds.top + bounds.bottom - height) / 2} ${width} ${height}`
    : `0 0 ${W} ${H}`;
  const isSynthetic = demo || dataSourceKind !== 'LIVE_PROVIDER';

  const flatSegments = selectedAlt ? selectedAlt.legs.flatMap(l => l.segments) : [];
  const segById = new Map(flatSegments.map(s => [s.segmentId, s]));
  const coordForSegmentId = (segId: string | null, fallbackRatio: number): [number, number] | null => {
    const seg = segId ? segById.get(segId) : undefined;
    if (seg?.endCoord) return seg.endCoord;
    if (seg?.startCoord) return seg.startCoord;
    const firstLeg = selectedAlt?.legs[0];
    if (!firstLeg || firstLeg.geometry.length === 0) return null;
    const idx = Math.min(firstLeg.geometry.length - 1, Math.floor(fallbackRatio * firstLeg.geometry.length));
    return firstLeg.geometry[idx];
  };

  if (selectedAlt?.warnings.includes('MARMARA_OSM_UNVERIFIED')) {
    return <section className="private-panel route-map-panel">
      <h2>{tr('Marmara yol ağı', 'Marmara road network', 'Straßennetz Marmara')}</h2>
      <p role="status">{tr('Araç kısıtlamaları ve geçiş ücretleri kısmen doğrulandı. Tutar eksik olabilir.',
        'Vehicle restrictions and toll coverage are incomplete. Charges may be missing.',
        'Fahrzeugbeschränkungen und Mautdaten sind unvollständig.')}</p>
      <div className="route-layer-toggles">{alternatives.map(a =>
        <Button key={a.alternativeId} type="button" className="secondary" aria-pressed={a === selectedAlt}
          onClick={() => onSelectAlternative(a.alternativeId)}>{a.label} · {a.totalDistanceKm} km</Button>)}</div>
      <PilotMap routes={alternatives} selected={selectedAlt.alternativeId} />
    </section>;
  }
  const trafficUnavailable = layers.traffic && selectedAlt?.trafficSummary?.coverageStatus === 'UNAVAILABLE';
  const weatherUnavailable = layers.weather && selectedAlt?.weatherSummary?.coverageStatus === 'UNAVAILABLE';

  return (
    <section
      className="private-panel route-map-panel"
      aria-label={tr('Kamyon rota haritası', 'Truck route map', 'Lkw-Routenkarte')}
    >
      <div className="route-map-header">
        <div>
          <h2>{tr('Avrupa ve Türkiye Karayolu Ağı', 'European & Turkey Road Network', 'Europa- & Türkei-Straßennetz')}</h2>
          <p className="finance-meta" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, margin: '4px 0 0' }}>
            <SourceTag kind={isSynthetic ? 'fixture' : 'estimate'}>{enumText(dataSourceKind)}</SourceTag>
            {selectedAlt ? <span>{selectedAlt.countrySequence.join(' → ') || '—'}</span> : null}
          </p>
        </div>
        <div className="route-map-zoom">
          <Button
            type="button"
            className="secondary"
            aria-label={tr('Haritayı yakınlaştır', 'Zoom in map', 'Karte vergrößern')}
            onClick={() => setZoom(Math.min(2, zoom + 0.25))}
          >
            <Plus size={15} aria-hidden="true" />
          </Button>
          <Button
            type="button"
            className="secondary"
            aria-label={tr('Haritayı uzaklaştır', 'Zoom out map', 'Karte verkleinern')}
            onClick={() => setZoom(Math.max(0.5, zoom - 0.25))}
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
              'Demo / Fixture sentetik rota geometrisi gösteriliyor — gerçek sağlayıcı yol verisi ve canlı ticari navigasyon değildir.',
              'Demo / Fixture synthetic route geometry shown — not live provider road geometry or commercial truck navigation.',
              'Synthetische Demo-/Fixture-Routengeometrie — keine Live-Anbieterdaten und keine kommerzielle Lkw-Navigation.',
            )}
          </span>
        </div>
      )}

      {selectedAlt && (
        <div className="route-layer-toggles" role="group" aria-label={tr('Harita katmanları', 'Map layers', 'Kartenebenen')}>
          {([
            ['traffic', tr('Trafik', 'Traffic delays', 'Verkehr')],
            ['weather', tr('Hava & Rüzgâr', 'Weather & wind', 'Wetter & Wind')],
            ['risks', tr('Riskli kesimler', 'Risky segments', 'Risikosegmente')],
            ['rest', tr('Mola / Dinlenme', 'Breaks & rests', 'Pausen & Ruhezeiten')],
            ['borders', tr('Sınır geçişleri', 'Border crossings', 'Grenzübergänge')],
            ['eta', tr('Segment ETA', 'Segment ETAs', 'Segment-ETA')],
          ] as const).map(([key, label]) => (
            <Button
              key={key}
              type="button"
              className={layers[key] ? '' : 'secondary'}
              aria-pressed={layers[key]}
              onClick={() => toggleLayer(key)}
            >
              {label}
            </Button>
          ))}
        </div>
      )}

      {(trafficUnavailable || weatherUnavailable) && (
        <p className="finance-meta" role="status" style={{ margin: 0 }}>
          {trafficUnavailable ? `${tr('Trafik katmanı:', 'Traffic layer:', 'Verkehrsebene:')} UNAVAILABLE. ` : ''}
          {weatherUnavailable ? `${tr('Hava katmanı:', 'Weather layer:', 'Wetterebene:')} UNAVAILABLE.` : ''}
        </p>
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
            viewBox={viewBox}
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

            {/* Selected alternative legs: dashed empty vs solid loaded with subtle halo emphasis */}
            {selectedAlt?.legs.map(leg => {
              const dPath = toPolylinePath(leg.geometry);
              return (
                <g key={leg.legId}>
                  {leg.isLoaded && <path d={dPath} fill="none" className="route-leg-loaded-halo" />}
                  <path
                    d={dPath}
                    fill="none"
                    className={leg.isLoaded ? 'route-leg-loaded' : 'route-leg-empty'}
                    strokeDasharray={leg.isLoaded ? undefined : '8 6'}
                  >
                    <title>{`${enumText(leg.legKind)} · ${leg.distanceKm} km`}</title>
                  </path>
                </g>
              );
            })}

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
              const pt = coordForSegmentId(
                ev.segmentId,
                (eIdx + 1) / (Math.min(6, selectedAlt.tollSummary.events.length) + 1),
              );
              if (!pt) return null;
              const [tx, ty] = projectPoint(pt);
              return (
                <g key={ev.chargeEventId} className="route-toll-marker">
                  <rect x={tx - 11} y={ty - 16} width={22} height={14} rx={3} />
                  <text x={tx} y={ty - 6} textAnchor="middle">{ev.country}</text>
                  <title>{`${ev.country} · ${ev.operator} · ${ev.amount ?? '—'} ${ev.currency}`}</title>
                </g>
              );
            })}

            {/* Layer: Risky segments & Traffic delays */}
            {(layers.risks || layers.traffic) && flatSegments.map((seg, sIdx) => {
              const hasRisk = layers.risks && (seg.riskFlags?.length ?? 0) > 0;
              const hasTraffic = layers.traffic && (seg.durationBreakdown?.trafficDelayMinutes ?? 0) > 0;
              if (!hasRisk && !hasTraffic) return null;
              const pt = coordForSegmentId(seg.segmentId, (sIdx + 1) / (flatSegments.length + 1));
              if (!pt) return null;
              const [rx, ry] = projectPoint(pt);
              return (
                <g key={`risk-${seg.segmentId}`} className="route-marker-risk">
                  <circle cx={rx} cy={ry + 10} r={4.5} />
                  <title>
                    {`${seg.roadName ?? seg.countryCode} · Risk: ${(seg.riskFlags ?? []).join(', ') || 'TRAFFIC'} · +${seg.durationBreakdown?.trafficDelayMinutes ?? 0}m`}
                  </title>
                </g>
              );
            })}

            {/* Layer: Weather & wind samples */}
            {layers.weather && selectedAlt?.weatherSummary?.samples.slice(0, 8).map((wx, wIdx) => {
              if (wx.horizonExceeded || wx.temperatureC === null) return null;
              const [wxX, wxY] = projectPoint([wx.lng, wx.lat]);
              return (
                <g key={`wx-${wIdx}-${wx.sampleId}`} className="route-marker-weather">
                  <circle cx={wxX - 10} cy={wxY - 10} r={4} />
                  <text x={wxX - 10} y={wxY - 18} textAnchor="middle">
                    {`${Math.round(wx.temperatureC)}°`}
                  </text>
                  <title>
                    {`ETA ${wx.etaUtc.slice(11, 16)} UTC · ${wx.temperatureC}°C · Headwind ${wx.headwindKmh ?? '—'} km/h`}
                  </title>
                </g>
              );
            })}

            {/* Layer: Border crossings */}
            {layers.borders && selectedAlt?.waitEvents?.filter(w => w.kind === 'BORDER_CROSSING' || w.kind === 'CUSTOMS').map((w, bIdx) => {
              const pt = coordForSegmentId(w.segmentId, (bIdx + 1) / 4);
              if (!pt) return null;
              const [bx, by] = projectPoint(pt);
              return (
                <g key={w.waitEventId} className="route-marker-border">
                  <polygon points={`${bx},${by - 7} ${bx + 6},${by} ${bx},${by + 7} ${bx - 6},${by}`} />
                  <title>{`${w.locationLabel} · ${w.estimatedMinutes !== null ? `${w.estimatedMinutes} min` : 'UNAVAILABLE'}`}</title>
                </g>
              );
            })}

            {/* Layer: Driver breaks & rest stops */}
            {layers.rest && selectedAlt?.driverCompliance?.scheduledEvents.slice(0, 8).map((ev, rIdx) => {
              const pt = coordForSegmentId(ev.atSegmentId, (rIdx + 1) / 5);
              if (!pt) return null;
              const [rx, ry] = projectPoint(pt);
              return (
                <g key={ev.eventId} className="route-marker-rest">
                  <rect x={rx + 6} y={ry + 4} width={16} height={11} rx={2} />
                  <text x={rx + 14} y={ry + 12} textAnchor="middle">
                    {ev.kind.includes('WEEKLY') ? 'W' : ev.kind.includes('DAILY') ? 'R' : 'B'}
                  </text>
                  <title>{`${ev.kind} · ${ev.localStartIso} (${ev.durationMinutes} min)`}</title>
                </g>
              );
            })}

            {/* Layer: Segment ETAs */}
            {layers.eta && flatSegments.slice(0, 8).map((seg, eIdx) => {
              const pt = coordForSegmentId(seg.segmentId, (eIdx + 1) / (flatSegments.length + 1));
              if (!pt || !seg.localExitIso) return null;
              const [ex, ey] = projectPoint(pt);
              return (
                <g key={`eta-${seg.segmentId}`} className="route-marker-eta">
                  <text x={ex} y={ey + 20} textAnchor="middle">
                    {`${seg.countryCode} ${seg.localExitIso.slice(11, 16)}`}
                  </text>
                </g>
              );
            })}
          </svg>
        )}
      </div>

      {selectedAlt && (
        <div className="route-map-summary-strip" aria-label={tr('Seçili rota özeti', 'Selected route summary', 'Zusammenfassung der gewählten Route')}>
          <div>
            <span>{tr('Toplam mesafe', 'Total distance', 'Gesamtstrecke')}</span>
            <strong>{selectedAlt.totalDistanceKm.toLocaleString()} km</strong>
          </div>
          <div>
            <span>{tr('Yüklü / Boş bacak', 'Loaded / Empty', 'Last / Leer')}</span>
            <strong>{selectedAlt.loadedDistanceKm.toLocaleString()} / {selectedAlt.emptyDistanceKm.toLocaleString()} km</strong>
          </div>
          <div>
            <span>{tr('Sürüş süresi', 'Driving time', 'Fahrzeit')}</span>
            <strong>
              {Math.floor(selectedAlt.totalDrivingMinutes / 60)}h {selectedAlt.totalDrivingMinutes % 60}m
            </strong>
          </div>
          <div>
            <span>{tr('Geçiş ücreti', 'Toll total', 'Maut gesamt')}</span>
            <strong>
              {selectedAlt.tollSummary.completeTotalAmount !== null
                ? `${selectedAlt.tollSummary.completeTotalAmount} ${selectedAlt.tollSummary.currency}`
                : enumText(selectedAlt.tollSummary.coverageStatus)}
            </strong>
          </div>
        </div>
      )}

      <div className="route-map-legend">
        <span><i className="legend-loaded" />{tr('Yüklü bacak', 'Loaded leg', 'Lastfahrt')}</span>
        <span><i className="legend-empty" />{tr('Boş bacak', 'Empty leg', 'Leerfahrt')}</span>
        <span><i className="legend-alt" />{tr('Alternatif rota', 'Alternative route', 'Alternativroute')}</span>
        <span><i className="legend-toll" />{tr('Ücretli geçiş / ülke', 'Toll / country node', 'Maut / Länderpunkt')}</span>
        {layers.weather && <span>● {tr('Hava (°C)', 'Weather (°C)', 'Wetter (°C)')}</span>}
        {layers.borders && <span>◆ {tr('Sınır kapısı', 'Border', 'Grenze')}</span>}
        {layers.rest && <span>[B/R] {tr('Mola / Dinlenme', 'Break / Rest', 'Pause / Ruhe')}</span>}
      </div>
    </section>
  );
}
