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

export interface PilotMapWeatherPoint {
  lat: number;
  lng: number;
  label?: string;
  temperatureC: string | null;
  windSpeedKmh: string | null;
  roadRiskLevel: string | null;
  provider: string;
}

export interface PilotMapTrafficBadge {
  trafficIndex: number | null;
  trafficIndexAnadolu: number | null;
  trafficIndexAvrupa: number | null;
  activeClosureCount: number;
  sourceLabel?: string;
}

const RISK_COLORS: Record<string, string> = {
  SEVERE: '#b42318',
  HIGH: '#c2410c',
  MODERATE: '#b45309',
  LOW: '#15803d',
  UNAVAILABLE: '#64748b',
};

export function PilotMap({
  routes,
  selected,
  point,
  blocked,
  showTollAssets = true,
  weatherPoints,
  trafficBadge,
}: {
  routes?: readonly { alternativeId: string; legs: readonly { geometry: [number, number][] }[] }[];
  selected?: string;
  blocked?: [number, number][][];
  point?: { lng: number; lat: number };
  showTollAssets?: boolean;
  weatherPoints?: readonly PilotMapWeatherPoint[];
  trafficBadge?: PilotMapTrafficBadge | null;
}) {
  const host = useRef<HTMLDivElement>(null);
  const { tr } = useMarketCopy();
  const [failed, setFailed] = useState(false);
  const [tollsVisible, setTollsVisible] = useState(showTollAssets);
  const [weatherVisible, setWeatherVisible] = useState(Boolean(weatherPoints?.length));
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

      if (tollsVisible) {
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

      const wxFeatures = weatherVisible
        ? (weatherPoints ?? []).map(w => ({
            type: 'Feature' as const,
            properties: {
              label: w.label ?? `${w.lat.toFixed(2)}, ${w.lng.toFixed(2)}`,
              temp: w.temperatureC ?? '—',
              wind: w.windSpeedKmh ?? '—',
              risk: w.roadRiskLevel ?? 'UNAVAILABLE',
              color: RISK_COLORS[w.roadRiskLevel ?? 'UNAVAILABLE'] ?? '#64748b',
              provider: w.provider,
            },
            geometry: { type: 'Point' as const, coordinates: [w.lng, w.lat] as [number, number] },
          }))
        : [];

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
            weather: {
              type: 'geojson',
              data: { type: 'FeatureCollection', features: wxFeatures },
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
            {
              id: 'weather-risk',
              type: 'circle',
              source: 'weather',
              paint: {
                'circle-radius': 7,
                'circle-color': ['get', 'color'],
                'circle-opacity': 0.85,
                'circle-stroke-width': 2,
                'circle-stroke-color': '#ffffff',
              },
            },
          ],
        },
      });

      const activeMap = map;
      for (const layerId of ['toll-bridges', 'toll-plazas']) {
        activeMap.on('click', layerId, e => {
          const feat = e.features?.[0];
          if (!feat || feat.geometry.type !== 'Point') return;
          new Popup({ closeButton: false })
            .setLngLat(feat.geometry.coordinates as [number, number])
            .setText(`${String(feat.properties?.name ?? '')} (${String(feat.properties?.op ?? '')})`)
            .addTo(activeMap);
        });
      }
      activeMap.on('click', 'weather-risk', e => {
        const feat = e.features?.[0];
        if (!feat || feat.geometry.type !== 'Point') return;
        const p = feat.properties ?? {};
        new Popup({ closeButton: false })
          .setLngLat(feat.geometry.coordinates as [number, number])
          .setText(`${String(p.label)} · ${String(p.temp)}°C · ${String(p.wind)} km/h · Risk: ${String(p.risk)} (${String(p.provider)})`)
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
  }, [routes, selected, lng, lat, blocked, tollsVisible, weatherVisible, weatherPoints]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontSize: 12 }}>
        <button
          type="button"
          onClick={() => setTollsVisible(v => !v)}
          aria-pressed={tollsVisible}
          style={{
            padding: '4px 10px',
            borderRadius: 6,
            border: '1px solid var(--border, #cbd5e1)',
            background: tollsVisible ? '#005ea8' : 'transparent',
            color: tollsVisible ? '#ffffff' : 'inherit',
            cursor: 'pointer',
          }}
        >
          {tr('Köprü & Gişeler', 'Bridges & Plazas', 'Brücken & Maut')}
        </button>
        {Boolean(weatherPoints?.length) && (
          <button
            type="button"
            onClick={() => setWeatherVisible(v => !v)}
            aria-pressed={weatherVisible}
            style={{
              padding: '4px 10px',
              borderRadius: 6,
              border: '1px solid var(--border, #cbd5e1)',
              background: weatherVisible ? '#b45309' : 'transparent',
              color: weatherVisible ? '#ffffff' : 'inherit',
              cursor: 'pointer',
            }}
          >
            {tr('Hava & Yol Riski', 'Weather & Road Risk', 'Wetter & Risiko')}
          </button>
        )}
        {trafficBadge && (
          <span
            role="status"
            style={{
              marginLeft: 'auto',
              padding: '3px 8px',
              borderRadius: 6,
              background: '#eef2f5',
              color: '#0f172a',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {trafficBadge.trafficIndex !== null
              ? `${tr('İBB Trafik', 'IBB Traffic', 'IBB Verkehr')}: %${trafficBadge.trafficIndex}`
              : tr('Trafik: Yok', 'Traffic: N/A', 'Verkehr: k.A.')}
            {trafficBadge.trafficIndexAnadolu !== null ? ` (An %${trafficBadge.trafficIndexAnadolu}` : ''}
            {trafficBadge.trafficIndexAvrupa !== null ? ` / Av %${trafficBadge.trafficIndexAvrupa})` : trafficBadge.trafficIndexAnadolu !== null ? ')' : ''}
            {` · ${tr('KGM Kapalı', 'KGM Closures', 'KGM Sperren')}: ${trafficBadge.activeClosureCount}`}
          </span>
        )}
      </div>
      <div
        ref={host}
        style={{ height: 320, width: '100%' }}
        role="region"
        aria-label={tr('Türkiye ulusal karayolu, geçiş, trafik ve hava haritası', 'Turkey national road, toll, traffic and weather map', 'Türkei Fernstraßen-, Maut-, Verkehrs- und Wetterkarte')}
      />
      {failed && (
        <p role="status">
          {tr('Harita katmanı yüklenemedi.', 'Map layer unavailable.', 'Kartenebene nicht verfügbar.')}
        </p>
      )}
      <small>
        {tr('Türkiye ana yolları', 'Turkey main roads', 'Türkei Hauptstraßen')}
        {overlayMeta && tollsVisible
          ? ` · ${overlayMeta.bridges} ${tr('köprü', 'bridges', 'Brücken')}, ${overlayMeta.plazas} ${tr('gişe', 'plazas', 'Mautstellen')}`
          : ''}
        {' · © OpenStreetMap contributors · ODbL / KGM 2026 / İBB Açık Veri / MET Norway CC BY 4.0 · '}
        {tr('Kamyon navigasyonu için kullanmayın.', 'Do not use for truck navigation.', 'Nicht zur Lkw-Navigation verwenden.')}
      </small>
    </div>
  );
}
