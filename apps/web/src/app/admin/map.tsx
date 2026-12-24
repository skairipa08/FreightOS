import { useState, useRef, useEffect } from 'react';
import { Plus, Minus, Maximize, Home, Layers } from 'lucide-react';
import { TURKEY_PROVINCES_81 } from '@freightos/routing/dist/data/turkey-provinces-81';
import type { Flow } from './data';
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
}: {
  rows: Flow[];
  select: (city: string) => void;
  city: string;
}) {
  const [zoom, setZoom] = useState(1),
    [offset, move] = useState([0, 0]),
    [heat, toggle] = useState(false),
    [roads, setRoads] = useState('');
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
  const counts = new Map<string, number>(),
    links = new Map<string, number>();
  for (const r of rows) {
    if (r.oc === 'TR') counts.set(r.origin, (counts.get(r.origin) || 0) + r.n);
    if (r.dc === 'TR')
      counts.set(r.destination, (counts.get(r.destination) || 0) + r.n);
    if (r.oc === 'TR' && r.dc === 'TR') {
      const k = r.origin + '|' + r.destination;
      links.set(k, (links.get(k) || 0) + r.n);
    }
  }
  const max = Math.max(1, ...counts.values());
  return (
    <div ref={ref} className="atlas">
      <div className="tools">
        <button onClick={() => toggle(!heat)} aria-pressed={heat}>
          <Layers size={14} /> {heat ? 'Yoğunluk' : 'Akış'}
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
        aria-label="Türkiye yük akışları"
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
          <pattern
            id="grid"
            width="50"
            height="50"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M0 50V0H50"
              fill="none"
              stroke="#213442"
              strokeWidth=".6"
            />
          </pattern>
        </defs>
        <rect
          width="4000"
          height="4000"
          x="-1500"
          y="-1500"
          fill="url(#grid)"
        />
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
            <text x="450" y="28">
              KARADENİZ
            </text>
            <text x="240" y="504">
              AKDENİZ
            </text>
            <text x="680" y="449">
              SURİYE
            </text>
            <text x="853" y="91">
              GÜRCİSTAN
            </text>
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
                    ? 'rgba(25,230,162,' +
                      (0.12 + (0.7 * Number(counts.get(p.name))) / max) +
                      ')'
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
              .map(([key, n], i) => {
                const [a, b] = key
                  .split('|')
                  .map((s) => provinces.find((p) => p.name === s));
                if (!a || !b) return null;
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
                    stroke={i < 4 ? '#43f3b1' : '#39bded'}
                    strokeWidth={1 + (2 * n) / max}
                    strokeOpacity=".8"
                    fill="none"
                  >
                    <title>
                      {key.replace('|', ' → ')} · {n}
                    </title>
                  </path>
                );
              })}
          {provinces.map((p) => {
            const n = counts.get(p.name);
            if (!n && zoom < 1.8) return null;
            const r = 3 + 7 * Math.sqrt((n || 0) / max);
            return (
              <g
                key={p.name}
                transform={
                  'translate(' +
                  p.x +
                  ' ' +
                  p.y +
                  ') scale(' +
                  1 / Math.sqrt(zoom) +
                  ')'
                }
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
                  {p.name} · {n ?? '—'}
                </title>
              </g>
            );
          })}
        </g>
      </svg>
      <small>
        © OpenStreetMap katkıcıları · ODbL · Şematik akışlar, navigasyon için
        kullanılamaz
      </small>
    </div>
  );
}
