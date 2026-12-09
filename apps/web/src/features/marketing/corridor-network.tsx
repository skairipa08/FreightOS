'use client';

import dynamic from 'next/dynamic';
import { ArrowDownRight, Minus, Plus } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { cities, corridors, project } from './network-data';
import type { HomeCopy } from './home-copy';

const Network3d = dynamic(() => import('./network-3d'), { ssr: false });
type MapMode = 'static' | 'interactive' | 'unavailable';

export function CorridorNetwork({ copy }: { copy: HomeCopy }) {
  const [cityIndex, setCityIndex] = useState(7);
  const [mode, setMode] = useState<MapMode>('static');
  const [eligible, setEligible] = useState(false);
  const [zoom, setZoom] = useState(1);
  const routes = useRef<SVGSVGElement>(null);
  const fallback = useCallback(() => setMode('unavailable'), []);
  const city = cities[cityIndex];
  const center = project(city);
  const connected = corridors.flatMap(([from, to]) => from === cityIndex ? [to] : to === cityIndex ? [from] : []);

  useEffect(() => {
    const media = matchMedia('(min-width: 900px) and (prefers-reduced-motion: no-preference)');
    const sync = () => {
      setEligible(media.matches);
      if (!media.matches) setMode('static');
    };
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    const map = routes.current;
    if (mode !== 'interactive' || !map) return;
    let cleanup: (() => void) | undefined;
    let closed = false;
    void import('gsap').then(({ gsap }) => {
      if (closed || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const context = gsap.context(() => {
        gsap.fromTo('.is-current', { strokeDasharray: '1 1', strokeDashoffset: 1 }, {
          strokeDashoffset: 0, duration: 0.65, ease: 'power2.out',
        });
      }, map);
      cleanup = () => context.revert();
    }).catch(() => { /* Static route emphasis remains available. */ });
    return () => { closed = true; cleanup?.(); };
  }, [cityIndex, mode]);

  return <div className="corridor-network">
    <div className="corridor-map">
      <div className="corridor-plane" style={{ transform: `scale(${zoom})`, transformOrigin: `${center.x}% ${center.y}%` }}>
        <svg className="corridor-lines" viewBox="0 0 100 60" aria-hidden="true" ref={routes}>
          {corridors.map(([from, to]) => {
            const a = project(cities[from]);
            const b = project(cities[to]);
            const active = from === cityIndex || to === cityIndex;
            return <path key={`${from}-${to}`} pathLength={active && mode === 'interactive' ? 1 : undefined} className={active ? 'is-current' : undefined}
              d={`M ${a.x} ${a.y * .6} Q ${(a.x + b.x) / 2} ${(a.y + b.y) * .3 - 4} ${b.x} ${b.y * .6}`} />;
          })}
        </svg>
        {mode === 'interactive' && <Network3d onFallback={fallback} />}
        {cities.map((point, index) => {
          const position = project(point);
          return <button key={point.name} type="button" className="corridor-marker" style={{ left: position.x + '%', top: position.y + '%' }}
            tabIndex={-1} aria-label={point.name} aria-pressed={cityIndex === index} title={point.name} onClick={() => setCityIndex(index)}><i /></button>;
        })}
      </div>
      <div className="corridor-zoom">
        <button type="button" aria-label={copy.zoomIn} disabled={zoom === 1.35} onClick={() => setZoom(1.35)}><Plus size={18} /></button>
        <button type="button" aria-label={copy.zoomReset} disabled={zoom === 1} onClick={() => setZoom(1)}><Minus size={18} /></button>
      </div>
      <span className="corridor-credit">Natural Earth · 1:110m</span>
    </div>
    <div className="corridor-inspector">
      <label htmlFor="corridor-city">{copy.city}</label>
      <select id="corridor-city" value={cityIndex} onChange={event => setCityIndex(Number(event.target.value))}>
        {cities.map((point, index) => <option key={point.name} value={index}>{point.name}</option>)}
      </select>
      <div className="corridor-links" aria-live="polite">
        <p>{city.lat.toFixed(2)}° N / {city.lon.toFixed(2)}° E</p>
        <span>{copy.connections}</span>
        <ul>{connected.map(index => <li key={index}><ArrowDownRight size={15} aria-hidden="true" />{cities[index].name}</li>)}</ul>
      </div>
      {eligible && mode !== 'unavailable' && <button type="button" className="corridor-mode" onClick={() => setMode(mode === 'static' ? 'interactive' : 'static')}>
        {mode === 'static' ? copy.enable : copy.pause}
      </button>}
      {mode === 'unavailable' && <p role="status">{copy.unavailable}</p>}
    </div>
  </div>;
}
