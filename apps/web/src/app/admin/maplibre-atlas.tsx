'use client';
import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Plus, Minus, Maximize, Home, Layers, Navigation, Box } from 'lucide-react';
import { TURKEY_PROVINCES_81 } from '@freightos/routing/dist/data/turkey-provinces-81';
import { metricValue, type Flow, type GpsObservation, type MetricMode } from './data';

const PROVINCE_CENTROIDS = new Map<string, [number, number]>(
  TURKEY_PROVINCES_81.map((p) => [p.name, [(p.bbox[0] + p.bbox[2]) / 2, (p.bbox[1] + p.bbox[3]) / 2]]),
);

const PROVINCE_GEOJSON = {
  type: 'FeatureCollection' as const,
  features: TURKEY_PROVINCES_81.map((p) => ({
    type: 'Feature' as const,
    properties: { name: p.name },
    geometry: {
      type: 'MultiPolygon' as const,
      coordinates: p.polys as unknown as number[][][][],
    },
  })),
};

type RealRouteFeature = {
  type: 'Feature';
  properties: {
    segmentId: string;
    providerId: string | null;
    dataSourceKind: string;
    passageKind: string;
    routeCount: number;
    totalDistanceKm: string;
  };
  geometry: { type: 'LineString'; coordinates: Array<[number, number]> };
};

export function MapLibreAtlas({
  rows,
  select,
  city,
  org = '',
  demo = false,
  metricMode = 'count',
  gpsObservations = [],
  gpsStatus = 'UNAVAILABLE',
}: {
  rows: Flow[];
  select: (city: string) => void;
  city: string;
  org?: string;
  demo?: boolean;
  metricMode?: MetricMode;
  gpsObservations?: GpsObservation[];
  gpsStatus?: 'CONSENTED_OBSERVED' | 'UNAVAILABLE';
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [heat, setHeat] = useState(false);
  const [is3d, setIs3d] = useState(false);
  const [showTolls, setShowTolls] = useState(true);
  const [showGps, setShowGps] = useState(false);
  const [showSchematicOd, setShowSchematicOd] = useState(demo);
  const [opacity, setOpacity] = useState(0.85);
  const [ready, setReady] = useState(false);
  const [realRoutes, setRealRoutes] = useState<RealRouteFeature[]>([]);
  const [excludedNonRoad, setExcludedNonRoad] = useState(0);
  const [routeStatus, setRouteStatus] = useState<'LOADING' | 'VERIFIED' | 'UNAVAILABLE'>(
    demo ? 'UNAVAILABLE' : 'LOADING',
  );
  const [selectedSeg, setSelectedSeg] = useState<RealRouteFeature['properties'] | null>(null);

  // Dual-monitor synchronized selection broadcast
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel('freightos-admin-sync');
    ch.onmessage = (e) => {
      if (e.data?.type === 'SELECT_CITY' && typeof e.data.city === 'string') {
        select(e.data.city);
      }
    };
    return () => ch.close();
  }, [select]);

  const broadcastCity = (name: string) => {
    select(name);
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel('freightos-admin-sync');
      ch.postMessage({ type: 'SELECT_CITY', city: name });
      ch.close();
    }
  };

  useEffect(() => {
    let active = true;
    async function loadSegments() {
      if (demo || !org) {
        if (active) {
          setRealRoutes([]);
          setExcludedNonRoad(0);
          setRouteStatus('UNAVAILABLE');
        }
        return;
      }
      if (active) setRouteStatus('LOADING');
      try {
        const res = await fetch('/api/v1/admin/geospatial/segments', {
          headers: { 'X-Organization-Id': org },
          cache: 'no-store',
        });
        if (!res.ok) throw new Error(String(res.status));
        const payload = (await res.json()) as {
          geojsonFeatures?: RealRouteFeature[];
          excludedNonRoadCount?: number;
          excludedUntrustedCount?: number;
        };
        if (!active) return;
        const features = Array.isArray(payload.geojsonFeatures) ? payload.geojsonFeatures : [];
        setRealRoutes(features);
        setExcludedNonRoad(
          Number(payload.excludedNonRoadCount ?? 0) + Number(payload.excludedUntrustedCount ?? 0),
        );
        setRouteStatus(features.length > 0 ? 'VERIFIED' : 'UNAVAILABLE');
      } catch {
        if (!active) return;
        setRealRoutes([]);
        setRouteStatus('UNAVAILABLE');
      }
    }
    void Promise.resolve().then(loadSegments);
    return () => {
      active = false;
    };
  }, [org, demo]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      center: [35.0, 39.0],
      zoom: 5.1,
      minZoom: 3,
      maxZoom: 13,
      attributionControl: false,
      style: {
        version: 8,
        sources: {
          provinces: { type: 'geojson', data: PROVINCE_GEOJSON },
          roads: { type: 'geojson', data: '/turkey-roads.geojson' },
          flows: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
          realRoutes: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
          hubs: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
          tolls: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
          gps: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
        },
        layers: [
          {
            id: 'bg',
            type: 'background',
            paint: { 'background-color': '#07111a' },
          },
          {
            id: 'provinces-fill',
            type: 'fill',
            source: 'provinces',
            paint: {
              'fill-color': '#14222f',
              'fill-opacity': 0.9,
            },
          },
          {
            id: 'provinces-3d',
            type: 'fill-extrusion',
            source: 'provinces',
            layout: { visibility: 'none' },
            paint: {
              'fill-extrusion-color': '#18bd92',
              'fill-extrusion-height': ['coalesce', ['get', 'height'], 0],
              'fill-extrusion-opacity': 0.55,
            },
          },
          {
            id: 'provinces-line',
            type: 'line',
            source: 'provinces',
            paint: { 'line-color': '#34495a', 'line-width': 0.7 },
          },
          {
            id: 'roads-line',
            type: 'line',
            source: 'roads',
            paint: { 'line-color': '#556576', 'line-opacity': 0.45, 'line-width': 0.8 },
          },
          {
            id: 'flows-line',
            type: 'line',
            source: 'flows',
            layout: { visibility: 'none' },
            paint: {
              'line-color': ['coalesce', ['get', 'color'], '#39bded'],
              'line-width': ['coalesce', ['get', 'width'], 1.5],
              'line-dasharray': [3, 2],
              'line-opacity': 0.7,
            },
          },
          {
            id: 'real-routes-line',
            type: 'line',
            source: 'realRoutes',
            paint: {
              'line-color': '#43f3b1',
              'line-width': 3,
              'line-opacity': 0.92,
            },
          },
          {
            id: 'hubs-circle',
            type: 'circle',
            source: 'hubs',
            paint: {
              'circle-radius': ['coalesce', ['get', 'radius'], 5],
              'circle-color': '#112e32',
              'circle-stroke-color': '#43edbd',
              'circle-stroke-width': 2,
            },
          },
          {
            id: 'tolls-circle',
            type: 'circle',
            source: 'tolls',
            paint: {
              'circle-radius': 3,
              'circle-color': '#ffbf55',
              'circle-opacity': 0.85,
            },
          },
          {
            id: 'gps-circle',
            type: 'circle',
            source: 'gps',
            layout: { visibility: 'none' },
            paint: {
              'circle-radius': 5,
              'circle-color': ['case', ['==', ['get', 'freshness'], 'FRESH'], '#ffbf55', '#95a9b7'],
              'circle-stroke-color': '#05090d',
              'circle-stroke-width': 1.5,
            },
          },
        ],
      },
    });

    map.on('load', () => {
      setReady(true);
      void fetch('/turkey-toll-assets.json')
        .then((r) => r.json())
        .then((data: { bridges?: Array<{ lng: number; lat: number; name: string }> }) => {
          const src = map.getSource('tolls') as maplibregl.GeoJSONSource | undefined;
          if (!src || !data.bridges) return;
          src.setData({
            type: 'FeatureCollection',
            features: data.bridges.map((b) => ({
              type: 'Feature',
              properties: { name: b.name },
              geometry: { type: 'Point', coordinates: [b.lng, b.lat] },
            })),
          });
        })
        .catch(() => {});
    });

    map.on('click', 'real-routes-line', (e) => {
      const p = e.features?.[0]?.properties;
      if (p && typeof p.segmentId === 'string') {
        setSelectedSeg({
          segmentId: p.segmentId,
          providerId: typeof p.providerId === 'string' ? p.providerId : null,
          dataSourceKind: String(p.dataSourceKind ?? ''),
          passageKind: String(p.passageKind ?? 'PLANNED_ROUTE_GEOMETRY'),
          routeCount: Number(p.routeCount ?? 0),
          totalDistanceKm: String(p.totalDistanceKm ?? ''),
        });
      }
    });

    map.on('click', 'provinces-fill', (e) => {
      const name = e.features?.[0]?.properties?.name;
      if (typeof name === 'string') broadcastCity(name);
    });

    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Update dynamic GeoJSON sources & paint properties WITHOUT recreating MapLibre instance!
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;

    const counts = new Map<string, number>();
    const links = new Map<string, number>();
    for (const r of rows) {
      const val = metricValue(r, metricMode);
      if (r.oc === 'TR') counts.set(r.origin, (counts.get(r.origin) || 0) + val);
      if (r.dc === 'TR') counts.set(r.destination, (counts.get(r.destination) || 0) + val);
      if (r.oc === 'TR' && r.dc === 'TR') {
        const k = `${r.origin}|${r.destination}`;
        links.set(k, (links.get(k) || 0) + val);
      }
    }
    const maxCount = Math.max(1, ...counts.values());
    const maxLink = Math.max(1, ...links.values());

    const provSrc = map.getSource('provinces') as maplibregl.GeoJSONSource | undefined;
    if (provSrc) {
      provSrc.setData({
        type: 'FeatureCollection',
        features: TURKEY_PROVINCES_81.map((p) => ({
          type: 'Feature',
          properties: {
            name: p.name,
            score: (counts.get(p.name) || 0) / maxCount,
            height: Math.round(((counts.get(p.name) || 0) / maxCount) * 80000),
            selected: city === p.name ? 1 : 0,
          },
          geometry: { type: 'MultiPolygon' as const, coordinates: p.polys as unknown as number[][][][] },
        })),
      });
    }

    const flowSrc = map.getSource('flows') as maplibregl.GeoJSONSource | undefined;
    if (flowSrc) {
      flowSrc.setData({
        type: 'FeatureCollection',
        features:
          heat || !showSchematicOd
            ? []
            : Array.from(links)
                .sort((a, b) => b[1] - a[1])
                .slice(0, 70)
                .map(([k, val], i) => {
                  const [orig, dest] = k.split('|');
                  const a = PROVINCE_CENTROIDS.get(orig);
                  const b = PROVINCE_CENTROIDS.get(dest);
                  if (!a || !b) return null;
                  const isOut = city && orig === city;
                  const isIn = city && dest === city;
                  return {
                    type: 'Feature' as const,
                    properties: {
                      width: 1 + (3 * val) / maxLink,
                      color: isOut ? '#43f3b1' : isIn ? '#39bded' : i < 4 ? '#43f3b1' : '#39bded',
                    },
                    geometry: {
                      type: 'LineString' as const,
                      coordinates: [a, b],
                    },
                  };
                })
                .filter((f): f is NonNullable<typeof f> => f !== null),
      });
    }

    const realSrc = map.getSource('realRoutes') as maplibregl.GeoJSONSource | undefined;
    if (realSrc) {
      realSrc.setData({
        type: 'FeatureCollection',
        features: realRoutes.map((f) => ({
          type: 'Feature' as const,
          properties: { ...f.properties },
          geometry: { type: 'LineString' as const, coordinates: f.geometry.coordinates },
        })),
      });
    }

    const hubSrc = map.getSource('hubs') as maplibregl.GeoJSONSource | undefined;
    if (hubSrc) {
      hubSrc.setData({
        type: 'FeatureCollection',
        features: Array.from(counts.entries())
          .map(([name, val]) => {
            const coord = PROVINCE_CENTROIDS.get(name);
            if (!coord) return null;
            return {
              type: 'Feature' as const,
              properties: { name, radius: 4 + 7 * Math.sqrt(val / maxCount) },
              geometry: { type: 'Point' as const, coordinates: coord },
            };
          })
          .filter((f): f is NonNullable<typeof f> => f !== null),
      });
    }

    const gpsSrc = map.getSource('gps') as maplibregl.GeoJSONSource | undefined;
    if (gpsSrc) {
      gpsSrc.setData({
        type: 'FeatureCollection',
        features:
          gpsStatus === 'CONSENTED_OBSERVED'
            ? gpsObservations.map((g) => ({
                type: 'Feature',
                properties: { freshness: g.freshness },
                geometry: { type: 'Point', coordinates: [g.lng, g.lat] },
              }))
            : [],
      });
    }

    map.setPaintProperty('provinces-fill', 'fill-color', [
      'case',
      ['==', ['get', 'selected'], 1], '#117a68',
      heat ? ['interpolate', ['linear'], ['get', 'score'], 0, '#14222f', 0.5, '#136b5b', 1, '#26e8a6'] : '#14222f',
    ]);
    map.setPaintProperty('flows-line', 'line-opacity', opacity * 0.75);
    map.setPaintProperty('real-routes-line', 'line-opacity', opacity);
    map.setLayoutProperty('flows-line', 'visibility', showSchematicOd && !heat ? 'visible' : 'none');
    map.setLayoutProperty('provinces-3d', 'visibility', is3d ? 'visible' : 'none');
    map.setLayoutProperty('tolls-circle', 'visibility', showTolls ? 'visible' : 'none');
    map.setLayoutProperty('gps-circle', 'visibility', showGps ? 'visible' : 'none');
    map.easeTo({ pitch: is3d ? 45 : 0, duration: 400 });
  }, [ready, rows, city, metricMode, heat, is3d, showTolls, showGps, showSchematicOd, realRoutes, opacity, gpsObservations, gpsStatus]);

  return (
    <div className="atlas maplibre-wrap">
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
      <div className="tools">
        <button onClick={() => mapRef.current?.flyTo({ center: [29.5, 40.6], zoom: 7.4 })}>Marmara</button>
        <button onClick={() => mapRef.current?.flyTo({ center: [35.0, 39.0], zoom: 5.1 })}>TR</button>
        <button onClick={() => mapRef.current?.flyTo({ center: [14.0, 48.0], zoom: 3.4 })}>AB</button>
        <button onClick={() => setHeat(!heat)} aria-pressed={heat}><Layers size={14} /> {heat ? 'Yoğunluk' : 'Akış'}</button>
        <button onClick={() => setShowSchematicOd(!showSchematicOd)} aria-pressed={showSchematicOd}>Şematik OD</button>
        <button onClick={() => setIs3d(!is3d)} aria-pressed={is3d}><Box size={14} /> 3D</button>
        <button onClick={() => setShowTolls(!showTolls)} aria-pressed={showTolls}>Köprü</button>
        <button onClick={() => setShowGps(!showGps)} aria-pressed={showGps}><Navigation size={13} /> GPS</button>
        <input type="range" min="0.2" max="1" step="0.1" value={opacity} aria-label="Katman opaklığı" onChange={(e) => setOpacity(Number(e.target.value))} style={{ width: 64 }} />
        <button aria-label="Yakınlaştır" onClick={() => mapRef.current?.zoomIn()}><Plus /></button>
        <button aria-label="Uzaklaştır" onClick={() => mapRef.current?.zoomOut()}><Minus /></button>
        <button aria-label="Sıfırla" onClick={() => { broadcastCity(''); setSelectedSeg(null); mapRef.current?.flyTo({ center: [35.0, 39.0], zoom: 5.1, pitch: 0 }); }}><Home /></button>
        <button aria-label="Tam ekran" onClick={() => (document.fullscreenElement ? document.exitFullscreen() : containerRef.current?.parentElement?.requestFullscreen())}><Maximize /></button>
      </div>
      {selectedSeg && (
        <aside className="seg-detail">
          <button onClick={() => setSelectedSeg(null)}>×</button>
          <b>{selectedSeg.segmentId}</b>
          <p>{selectedSeg.passageKind} · {selectedSeg.dataSourceKind}</p>
          <p>Sağlayıcı: {selectedSeg.providerId ?? 'UNAVAILABLE'} · {selectedSeg.routeCount} rota · {selectedSeg.totalDistanceKm} km</p>
        </aside>
      )}
      <div className="legend">
        <span><b className="mint">━</b> Gerçek Rota ({routeStatus === 'VERIFIED' ? `${realRoutes.length} segment` : routeStatus})</span>
        {showSchematicOd && <span><b style={{ color: '#39bded' }}>┄</b> Şematik OD (karayolu değildir)</span>}
        <span><b className="amber">●</b> Köprü/Gişe (KGM 2026)</span>
        {routeStatus === 'UNAVAILABLE' && excludedNonRoad > 0 && (
          <span className="amber">Hariç: {excludedNonRoad} güvenilmez/düz</span>
        )}
        {showGps && gpsStatus === 'UNAVAILABLE' && <span className="amber">GPS · UNAVAILABLE</span>}
      </div>
      <small>© OpenStreetMap katkıcıları · ODbL / KGM 2026 · Şematik OD katmanı karayolu rotası veya navigasyon değildir; canlı trafik ve ticari kamyon navigasyonu UNAVAILABLE</small>
    </div>
  );
}
