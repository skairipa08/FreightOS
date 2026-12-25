import { useState, useRef, useEffect } from 'react';
import { Plus, Minus, Maximize, Home, Layers, Navigation } from 'lucide-react';
import { TURKEY_PROVINCES_81 } from '@freightos/routing/dist/data/turkey-provinces-81';
import { metricValue, type Flow, type GpsObservation, type MetricMode } from './data';

const project = ([x, y]: number[]) => [(x - 25) * 50, (43 - y) * 65];
const provinces = TURKEY_PROVINCES_81.map(({ name, bbox, polys: rings }) => {
  const d = rings
    .flat()
    .map(
      (r) =>
        'M' +
        r.map((p) => project(p).map(Math.round).join(',')).join(' ') +
        'Z',
    )
    .join('');
  const [x, y] = project([(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2]);
  return { name, d, x, y };
});

export function Atlas({
  rows,
  select,
  city,
  metricMode = 'count',
  gpsObservations = [],
  gpsStatus = 'UNAVAILABLE',
}: {
  rows: Flow[];
  select: (city: string) => void;
  city: string;
  metricMode?: MetricMode;
  gpsObservations?: GpsObservation[];
  gpsStatus?: 'CONSENTED_OBSERVED' | 'UNAVAILABLE';
}) {
  const [zoom, setZoom] = useState(1);
  const [offset, move] = useState([0, 0]);
  const [heat, toggle] = useState(false);
  const [showGps, toggleGps] = useState(false);
  const [roads, setRoads] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<number[]>([]);

  useEffect(() => {
    void fetch('/turkey-roads.geojson')
      .then((r) => r.json())
      .then((g: { features: { geometry: { coordinates: number[][] } }[] }) =>
        setRoads(
          g.features
            .map(
              (f) =>
                'M' +
                f.geometry.coordinates
                  .map((p) => project(p).map(Math.round).join(','))
                  .join(' '),
            )
            .join(''),
        ),
      )
      .catch(() => setRoads(''));
  }, []);

  const counts = new Map<string, number>();
  const links = new Map<string, number>();
  for (const r of rows) {
    const val = metricValue(r, metricMode);
    if (r.oc === 'TR') counts.set(r.origin, (counts.get(r.origin) || 0) + val);
    if (r.dc === 'TR') counts.set(r.destination, (counts.get(r.destination) || 0) + val);
    if (r.oc === 'TR' && r.dc === 'TR') {
      const k = r.origin + '|' + r.destination;
      links.set(k, (links.get(k) || 0) + val);
    }
  }
  const max = Math.max(1, ...counts.values());
  const maxLink = Math.max(1, ...links.values());
  const unitLabel = metricMode === 'tonnes' ? 't' : 'ilan';

  return (
    <div ref={ref} className="atlas">
      <div className="tools">
        <button onClick={() => toggle(!heat)} aria-pressed={heat}>
          <Layers size={14} /> {heat ? 'Yoğunluk' : 'Akış'}
        </button>
        <button
          onClick={() => toggleGps(!showGps)}
          aria-pressed={showGps}
          title="Yalnızca rızalı GPS gözlemlerini gösterir"
        >
          <Navigation size={13} /> GPS {gpsStatus === 'CONSENTED_OBSERVED' ? `(${gpsObservations.length})` : '· YOK'}
        </button>
        <button
          aria-label="Yakınlaştır"
          onClick={() => setZoom(Math.min(6, zoom * 1.35))}
        >
          <Plus />
        </button>
        <button
          aria-label="Uzaklaştır"
          onClick={() => setZoom(Math.max(1, zoom / 1.35))}
        >
          <Minus />
        </button>
        <button
          aria-label="Sıfırla"
          onClick={() => {
            move([0, 0]);
            setZoom(1);
            select('');
          }}
        >
          <Home />
        </button>
        <button
          aria-label="Tam ekran"
          onClick={() =>
            document.fullscreenElement
              ? document.exitFullscreen()
              : ref.current?.requestFullscreen()
          }
        >
          <Maximize />
        </button>
      </div>
      <svg
        viewBox="0 -35 1020 570"
        aria-label="Türkiye yönlü yük akışları"
        onPointerDown={(e) => {
          drag.current = [e.clientX, e.clientY, ...offset];
        }}
        onPointerMove={(e) => {
          if (!e.buttons || !drag.current.length) return;
          const [x, y, a, b] = drag.current;
          const k = 1020 / e.currentTarget.clientWidth;
          move([a + (e.clientX - x) * k, b + (e.clientY - y) * k]);
        }}
        onPointerUp={() => (drag.current = [])}
      >
        <defs>
          <pattern id="grid" width="50" height="50" patternUnits="userSpaceOnUse">
            <path d="M0 50V0H50" fill="none" stroke="#213442" strokeWidth=".6" />
          </pattern>
          <marker id="arrow-out" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
            <path d="M0 1L10 5L0 9z" fill="#43f3b1" />
          </marker>
          <marker id="arrow-in" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
            <path d="M0 1L10 5L0 9z" fill="#39bded" />
          </marker>
        </defs>
        <rect width="4000" height="4000" x="-1500" y="-1500" fill="url(#grid)" />
        <g
          transform={
            'translate(' +
            (offset[0] + 510) +
            ' ' +
            (offset[1] + 250) +
            ') scale(' +
            zoom +
            ') translate(-510 -250)'
          }
        >
          <g fill="#577283" fontSize="12" letterSpacing="5">
            <text x="450" y="28">KARADENİZ</text>
            <text x="240" y="504">AKDENİZ</text>
            <text x="680" y="449">SURİYE</text>
            <text x="853" y="91">GÜRCİSTAN</text>
          </g>
          {provinces.map((p) => (
            <path
              key={p.name}
              d={p.d}
              stroke="#364758"
              strokeWidth=".7"
              fill={
                city === p.name
                  ? '#117a68'
                  : heat && counts.has(p.name)
                    ? 'rgba(25,230,162,' + (0.14 + (0.72 * Number(counts.get(p.name))) / max) + ')'
                    : '#17232e'
              }
              onClick={() => select(p.name)}
            >
              <title>{p.name}</title>
            </path>
          ))}
          {roads && (
            <path
              d={roads}
              fill="none"
              stroke="#556576"
              strokeOpacity=".54"
              strokeWidth=".62"
              pointerEvents="none"
            />
          )}
          {!heat &&
            Array.from(links)
              .sort((a, b) => b[1] - a[1])
              .slice(0, 70)
              .map(([key, val], i) => {
                const [originName, destName] = key.split('|');
                const a = provinces.find((p) => p.name === originName);
                const b = provinces.find((p) => p.name === destName);
                if (!a || !b) return null;
                const isOut = city && originName === city;
                const isIn = city && destName === city;
                const stroke = isOut ? '#43f3b1' : isIn ? '#39bded' : i < 4 ? '#43f3b1' : '#39bded';
                const opacity = city && !isOut && !isIn ? 0.2 : 0.85;
                return (
                  <path
                    key={key}
                    d={
                      'M' +
                      a.x +
                      ' ' +
                      a.y +
                      ' Q' +
                      (a.x + b.x) / 2 +
                      ' ' +
                      (Math.min(a.y, b.y) - 56) +
                      ' ' +
                      b.x +
                      ' ' +
                      b.y
                    }
                    stroke={stroke}
                    strokeWidth={1 + (2.6 * val) / maxLink}
                    strokeOpacity={opacity}
                    fill="none"
                    markerEnd={isOut ? 'url(#arrow-out)' : isIn ? 'url(#arrow-in)' : undefined}
                  >
                    <title>
                      {originName} → {destName} · {Math.round(val).toLocaleString('tr-TR')} {unitLabel}
                    </title>
                  </path>
                );
              })}
          {showGps &&
            gpsStatus === 'CONSENTED_OBSERVED' &&
            gpsObservations.map((obs) => {
              const [gx, gy] = project([obs.lng, obs.lat]);
              return (
                <g key={obs.id} transform={`translate(${gx} ${gy})`}>
                  <circle
                    r={obs.freshness === 'FRESH' ? 5 : 4}
                    fill={obs.freshness === 'FRESH' ? '#ffbf55' : '#95a9b7'}
                    stroke="#05090d"
                    strokeWidth="1.5"
                  />
                  <title>
                    GPS · {obs.eventType} · {obs.freshness} ({obs.ageMinutes} dk)
                  </title>
                </g>
              );
            })}
          {provinces.map((p) => {
            const val = counts.get(p.name);
            if (!val && zoom < 1.8) return null;
            const r = 3 + 7 * Math.sqrt((val || 0) / max);
            return (
              <g
                key={p.name}
                transform={`translate(${p.x} ${p.y}) scale(${1 / Math.sqrt(zoom)})`}
                onClick={() => select(p.name)}
              >
                <circle r={r * 2} fill="#35eebb30" />
                <circle r={r} fill="#112e32" stroke="#43edbd" strokeWidth="2" />
                <circle r="2" fill="white" />
                <text
                  y={r + 14}
                  textAnchor="middle"
                  fontSize="12"
                  fill="white"
                  stroke="#08131e"
                  strokeWidth="3"
                  paintOrder="stroke"
                >
                  {p.name}
                </text>
                <title>
                  {p.name} · {val !== undefined ? `${Math.round(val).toLocaleString('tr-TR')} ${unitLabel}` : '—'}
                </title>
              </g>
            );
          })}
        </g>
      </svg>
      <div className="legend">
        <span><b className="mint">●</b> Giden akış</span>
        <span><b style={{ color: '#39bded' }}>●</b> Gelen akış</span>
        <span>Ölçüt: {metricMode === 'tonnes' ? 'Bilinen ton' : 'İlan adedi'}</span>
        {showGps && gpsStatus === 'UNAVAILABLE' && (
          <span className="amber">Rızalı GPS gözlemi yok · UNAVAILABLE</span>
        )}
      </div>
      <small>
        © OpenStreetMap katkıcıları · ODbL · Şematik yönlü akışlar; kamyon navigasyonu olarak kullanılamaz
      </small>
    </div>
  );
}
