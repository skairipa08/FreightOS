import { useEffect, useRef, useState } from 'react';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { Map as GlMap } from 'maplibre-gl';
import { useMarketCopy } from './marketplace-copy';

interface TollOverlayAsset {
  t: 'bridge' | 'plaza';
  name: string;
  corridor: string;
  op: string;
  lng: number;
  lat: number;
}

interface TollOverlayPayload {
  datasetId: string;
  attribution: string;
  bridges: TollOverlayAsset[];
  plazas: TollOverlayAsset[];
}

export function PilotMap({ routes, selected, point, blocked, showTollAssets = true }: {
  routes?: readonly { alternativeId: string; legs: readonly { geometry: [number, number][] }[] }[];
  selected?: string;
  blocked?: [number, number][][];
  point?: { lng: number; lat: number };
  showTollAssets?: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const { tr } = useMarketCopy();
  const [failed, setFailed] = useState(false);
  const [overlayMeta, setOverlayMeta] = useState<{ bridges: number; plazas: number } | null>(null);
  const lng = point?.lng, lat = point?.lat;

  useEffect(() => {
    let map: GlMap | undefined;
    let closed = false;
    void import('maplibre-gl').then(async ({ Map, LngLatBounds, NavigationControl, Marker, Popup }) => {
      if (!host.current || closed) return;
      const bounds = new LngLatBounds();
      const lines = (routes ?? []).flatMap(route => route.legs.flatMap(leg => {
        if (leg.geometry.length < 2) return [];
        leg.geometry.forEach(p => bounds.extend(p));
        return [{
          type: 'Feature' as const,
          properties: { active: route.alternativeId === selected },
          geometry: { type: 'LineString' as const, coordinates: leg.geometry },
        }];
      })).sort((a, b) => Number(a.properties.active) - Number(b.properties.active));

      let tollFeatures: Array<{
        type: 'Feature';
        properties: { t: string; name: string; op: string };
        geometry: { type: 'Point'; coordinates: [number, number] };
      }> = [];

      if (showTollAssets) {
        try {
          const resp = await fetch('/turkey-toll-assets.json');
          if (resp.ok) {
            const payload = (await resp.json()) as TollOverlayPayload;
            const allAssets = [...payload.bridges, ...payload.plazas];
            tollFeatures = allAssets.map(a => ({
              type: 'Feature' as const,
              properties: { t: a.t, name: a.name, op: a.op },
              geometry: { type: 'Point' as const, coordinates: [a.lng, a.lat] },
            }));
            if (!closed) {
              setOverlayMeta({ bridges: payload.bridges.length, plazas: payload.plazas.length });
            }
          }
        } catch {
          // Optional overlay only; never block map rendering
        }
      }

      if (!host.current || closed) return;
      const defaultCenter: [number, number] = [lng ?? 34.8, lat ?? 39.2];
      const defaultZoom = lng !== undefined && lat !== undefined ? 11 : 5;

      map = new Map({
        container: host.current,
        center: defaultCenter,
        zoom: defaultZoom,
        style: {
          version: 8,
          sources: {
            roads: {
              type: 'geojson',
              data: '/turkey-roads.geojson',
              attribution: '© OpenStreetMap contributors · ODbL / KGM 2026',
            },
            tolls: {
              type: 'geojson',
              data: { type: 'FeatureCollection', features: tollFeatures },
            },
            blocked: {
              type: 'geojson',
              data: {
                type: 'FeatureCollection',
                features: (blocked ?? []).filter(coords => coords.length > 1).map(coords => ({
                  type: 'Feature' as const,
                  properties: {},
                  geometry: { type: 'LineString' as const, coordinates: coords },
                })),
              },
            },
            routes: {
              type: 'geojson',
              data: { type: 'FeatureCollection', features: lines },
            },
          },
          layers: [
            { id: 'base', type: 'background', paint: { 'background-color': '#eef2f5' } },
            {
              id: 'roads-trunk',
              type: 'line',
              source: 'roads',
              filter: ['==', ['get', 'c'], 't'],
              paint: { 'line-color': '#c7d2dc', 'line-width': 1.0 },
            },
            {
              id: 'roads-motorway',
              type: 'line',
              source: 'roads',
              filter: ['==', ['get', 'c'], 'm'],
              paint: { 'line-color': '#93a8ba', 'line-width': 1.7 },
            },
            {
              id: 'routes',
              type: 'line',
              source: 'routes',
              paint: {
                'line-color': ['case', ['get', 'active'], '#005ea8', '#64748b'],
                'line-width': ['case', ['get', 'active'], 5, 3],
              },
            },
            {
              id: 'blocked',
              type: 'line',
              source: 'blocked',
              paint: { 'line-color': '#b42318', 'line-width': 7 },
            },
            {
              id: 'toll-plazas',
              type: 'circle',
              source: 'tolls',
              filter: ['==', ['get', 't'], 'plaza'],
              minzoom: 6,
              paint: {
                'circle-radius': 3.5,
                'circle-color': '#475569',
                'circle-stroke-width': 1,
                'circle-stroke-color': '#ffffff',
              },
            },
            {
              id: 'toll-bridges',
              type: 'circle',
              source: 'tolls',
              filter: ['==', ['get', 't'], 'bridge'],
              paint: {
                'circle-radius': 5.5,
                'circle-color': '#b45309',
                'circle-stroke-width': 1.5,
                'circle-stroke-color': '#ffffff',
              },
            },
          ],
        },
      });

      const activeMap = map;
      activeMap.on('click', 'toll-bridges', e => {
        const feat = e.features?.[0];
        if (!feat || feat.geometry.type !== 'Point') return;
        const name = String(feat.properties?.name ?? '');
        const op = String(feat.properties?.op ?? '');
        new Popup({ closeButton: false })
          .setLngLat(feat.geometry.coordinates as [number, number])
          .setText(`${name} (${op})`)
          .addTo(activeMap);
      });
      activeMap.on('click', 'toll-plazas', e => {
        const feat = e.features?.[0];
        if (!feat || feat.geometry.type !== 'Point') return;
        const name = String(feat.properties?.name ?? '');
        const op = String(feat.properties?.op ?? '');
        new Popup({ closeButton: false })
          .setLngLat(feat.geometry.coordinates as [number, number])
          .setText(`${name} (${op})`)
          .addTo(activeMap);
      });

      for (const section of blocked ?? []) {
        if (section[0]) new Marker({ color: '#b42318', scale: 0.65 }).setLngLat(section[0]).addTo(activeMap);
      }
      activeMap.on('error', () => { if (!closed) setFailed(true); });
      activeMap.addControl(new NavigationControl({ showCompass: false }));
      if (lng !== undefined && lat !== undefined) new Marker().setLngLat([lng, lat]).addTo(activeMap);
      if (!bounds.isEmpty()) activeMap.fitBounds(bounds, { padding: 32, duration: 0 });
    }).catch(() => { if (!closed) setFailed(true); });
    return () => { closed = true; map?.remove(); };
  }, [routes, selected, lng, lat, blocked, showTollAssets]);

  return (
    <div>
      <div
        ref={host}
        style={{ height: 320, width: '100%' }}
        role="region"
        aria-label={tr('Türkiye ulusal karayolu ve geçiş haritası', 'Turkey national road and toll map', 'Türkei Fernstraßen- und Mautkarte')}
      />
      {failed && (
        <p role="status">
          {tr('Harita katmanı yüklenemedi.', 'Map layer unavailable.', 'Kartenebene nicht verfügbar.')}
        </p>
      )}
      <small>
        {tr(
          'Türkiye ana yolları',
          'Turkey main roads',
          'Türkei Hauptstraßen',
        )}
        {overlayMeta
          ? ` · ${overlayMeta.bridges} ${tr('köprü', 'bridges', 'Brücken')}, ${overlayMeta.plazas} ${tr('gişe', 'plazas', 'Mautstellen')}`
          : ''}
        {' · © OpenStreetMap contributors · ODbL / KGM 2026 · '}
        {tr(
          'Kamyon navigasyonu için kullanmayın.',
          'Do not use for truck navigation.',
          'Nicht zur Lkw-Navigation verwenden.',
        )}
      </small>
    </div>
  );
}
