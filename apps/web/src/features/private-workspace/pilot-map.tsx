import { useEffect, useRef, useState } from 'react';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { Map as GlMap } from 'maplibre-gl';
import { useMarketCopy } from './marketplace-copy';

export function PilotMap({ routes, selected, point, blocked }: {
  routes?: readonly { alternativeId: string; legs: readonly { geometry: [number, number][] }[] }[];
  selected?: string;
  blocked?: [number, number][][];
  point?: { lng: number; lat: number };
}) {
  const host = useRef<HTMLDivElement>(null);
  const { tr } = useMarketCopy();
  const [failed, setFailed] = useState(false);
  const lng = point?.lng, lat = point?.lat;
  useEffect(() => {
    let map: GlMap | undefined;
    let closed = false;
    void import('maplibre-gl').then(({ Map, LngLatBounds, NavigationControl, Marker }) => {
      if (!host.current || closed) return;
      const bounds = new LngLatBounds();
      const lines = (routes ?? []).flatMap(route => route.legs.flatMap(leg => {
        if (leg.geometry.length < 2) return [];
        leg.geometry.forEach(p => bounds.extend(p));
        return [{ type: 'Feature' as const, properties: { active: route.alternativeId === selected },
          geometry: { type: 'LineString' as const, coordinates: leg.geometry } }];
      })).sort((a,b) => Number(a.properties.active) - Number(b.properties.active));
      map = new Map({ container: host.current, center: [lng ?? 29, lat ?? 41], zoom: 11,
        style: { version: 8, sources: {
          roads: { type: 'geojson', data: '/marmara-roads.geojson', attribution: '© OpenStreetMap contributors · ODbL' },
          blocked: { type: 'geojson', data: { type: 'FeatureCollection', features: (blocked ?? []).filter(coords => coords.length > 1).map(coords => ({
            type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: coords },
          })) } },
          routes: { type: 'geojson', data: { type: 'FeatureCollection', features: lines } },
        }, layers: [
          { id: 'base', type: 'background', paint: { 'background-color': '#eef2f5' } },
          { id: 'roads', type: 'line', source: 'roads', paint: { 'line-color': '#b3c0cb', 'line-width': 1.4 } },
          { id: 'routes', type: 'line', source: 'routes', paint: {
            'line-color': ['case', ['get','active'], '#005ea8', '#64748b'],
            'line-width': ['case', ['get','active'], 5, 3] } },
          { id: 'blocked', type: 'line', source: 'blocked', paint: { 'line-color': '#b42318', 'line-width': 7 } },
        ] } });
      for (const section of blocked ?? []) {
        if (section[0]) new Marker({ color: '#b42318', scale: 0.65 }).setLngLat(section[0]).addTo(map);
      }
      map.on('error', () => { if (!closed) setFailed(true); });
      map.addControl(new NavigationControl({ showCompass: false }));
      if (lng !== undefined && lat !== undefined) new Marker().setLngLat([lng,lat]).addTo(map);
      if (!bounds.isEmpty()) map.fitBounds(bounds, { padding: 32, duration: 0 });
    }).catch(() => { if (!closed) setFailed(true); });
    return () => { closed = true; map?.remove(); };
  }, [routes, selected, lng, lat, blocked]);
  return <div>
    <div ref={host} style={{ height: 320, width: '100%' }} />
    {failed && <p role="status">{tr('Harita katmanı yüklenemedi.', 'Map layer unavailable.', 'Kartenebene nicht verfügbar.')}</p>}
    <small>{tr('Marmara ana yolları · Navigasyon için kullanmayın.', 'Marmara main roads · Do not use for navigation.', 'Marmara Hauptstraßen · Nicht zur Navigation verwenden.')}</small>
  </div>;
}
