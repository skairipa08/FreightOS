'use client';

import dynamic from 'next/dynamic';
import { useEffect, useMemo, useState } from 'react';
import { TURKEY_PROVINCES_81 } from '@freightos/routing/dist/data/turkey-provinces-81';
import type { FreightOSMapRoute, FreightOSMapWaypoint } from '@/components/map/FreightOSMap';
import { isValidLngLat } from '@/components/map/map-config';
import { metricValue, type Flow, type GpsObservation, type MetricMode } from './data';

const DynamicFreightOSMap = dynamic(
  () => import('@/components/map/FreightOSMap').then((m) => m.FreightOSMap),
  {
    ssr: false,
    loading: () => (
      <div
        style={{
          height: 440,
          borderRadius: 6,
          background: '#0C1013',
          border: '1px solid rgba(255,255,255,0.08)',
          color: '#A3AEAA',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 13,
        }}
      >
        Gerçek vektör harita yükleniyor…
      </div>
    ),
  },
);

const PROVINCE_CENTROIDS = new Map<string, [number, number]>(
  TURKEY_PROVINCES_81.map((p) => [p.name, [(p.bbox[0] + p.bbox[2]) / 2, (p.bbox[1] + p.bbox[3]) / 2]]),
);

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

/**
 * Unified Admin geospatial view powered by shared FreightOSMap (MapLibre GL + PMTiles).
 * Permanently replaces the legacy SVG schematic Atlas and blank-background /turkey-roads.geojson layer.
 */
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
  const [realRoutes, setRealRoutes] = useState<RealRouteFeature[]>([]);
  const [excludedNonRoad, setExcludedNonRoad] = useState(0);
  const [routeStatus, setRouteStatus] = useState<'LOADING' | 'VERIFIED' | 'UNAVAILABLE'>('UNAVAILABLE');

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

  const mapRoutes = useMemo<FreightOSMapRoute[]>(
    () =>
      realRoutes
        .filter((f) => Array.isArray(f.geometry?.coordinates) && f.geometry.coordinates.length >= 2)
        .map((f) => ({
          alternativeId: f.properties.segmentId,
          label: `${f.properties.providerId ?? 'PROVIDER'} · ${f.properties.totalDistanceKm} km`,
          distanceKm: Number(f.properties.totalDistanceKm) || undefined,
          legs: [
            {
              geometry: f.geometry.coordinates,
              isLoaded: true,
              label: f.properties.passageKind,
            },
          ],
        })),
    [realRoutes],
  );

  const waypoints = useMemo<FreightOSMapWaypoint[]>(() => {
    const counts = new Map<string, number>();
    for (const r of rows) {
      const val = metricValue(r, metricMode);
      if (r.oc === 'TR') counts.set(r.origin, (counts.get(r.origin) || 0) + val);
      if (r.dc === 'TR') counts.set(r.destination, (counts.get(r.destination) || 0) + val);
    }

    const pts: FreightOSMapWaypoint[] = [];
    for (const [name, val] of counts.entries()) {
      const coord = PROVINCE_CENTROIDS.get(name);
      if (!coord || !isValidLngLat(coord)) continue;
      if (city && name !== city && pts.length > 24) continue;
      pts.push({
        id: `hub-${name}`,
        label: name,
        coord,
        kind: name === city ? 'origin' : 'waypoint',
        detail: `${Math.round(val).toLocaleString('tr-TR')} ${metricMode === 'tonnes' ? 't' : 'ilan'}`,
      });
    }

    if (gpsStatus === 'CONSENTED_OBSERVED') {
      for (const obs of gpsObservations) {
        const coord: [number, number] = [obs.lng, obs.lat];
        if (!isValidLngLat(coord)) continue;
        pts.push({
          id: `gps-${obs.id}`,
          label: `GPS · ${obs.eventType}`,
          coord,
          kind: 'vehicle',
          detail: `${obs.freshness} (${obs.ageMinutes} dk)`,
        });
      }
    }

    return pts.slice(0, 60);
  }, [rows, metricMode, city, gpsStatus, gpsObservations]);

  const statusTone = routeStatus === 'VERIFIED' ? 'live' : routeStatus === 'LOADING' ? 'info' : 'warning';
  const statusText =
    routeStatus === 'VERIFIED'
      ? `Doğrulanmış Gerçek Yol: ${mapRoutes.length} segment`
      : routeStatus === 'LOADING'
        ? 'Rota geometrileri yükleniyor…'
        : 'Rota geometrisi UNAVAILABLE — düz çizgi/yay üretilmez';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <DynamicFreightOSMap
        routes={mapRoutes}
        waypoints={waypoints}
        showTollAssets
        height={440}
        initialMode="2d"
        initialTheme="dark"
        locale="tr"
        statusBadge={{ tone: statusTone, text: statusText }}
        ariaLabel="Türkiye gerçek vektör harita ve doğrulanmış yük akışları"
        testId="admin-unified-map"
      />
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          gap: 8,
          fontSize: 12,
          color: '#A3AEAA',
        }}
      >
        <span>
          Ölçüt: {metricMode === 'tonnes' ? 'Bilinen ton' : 'İlan adedi'} · Kayıtlı il merkezi:{' '}
          {waypoints.filter((w) => w.id.startsWith('hub-')).length} · GPS:{' '}
          {gpsStatus === 'CONSENTED_OBSERVED' ? `${gpsObservations.length} gözlem` : 'UNAVAILABLE'}
          {excludedNonRoad > 0 ? ` · ${excludedNonRoad} yol-dışı segment gizlendi` : ''}
        </span>
        <span>© OpenMapTiles © OpenStreetMap contributors · ODbL-1.0</span>
      </div>
    </div>
  );
}
