'use client';

import { useMemo } from 'react';
import {
  FreightOSMap,
  type FreightOSMapRoute,
  type FreightOSMapTrafficBadge,
  type FreightOSMapWaypoint,
  type FreightOSMapWeatherPoint,
} from '@/components/map/FreightOSMap';
import { isValidLngLat } from '@/components/map/map-config';
import { useMarketCopy } from './marketplace-copy';

export type PilotMapWeatherPoint = FreightOSMapWeatherPoint;
export type PilotMapTrafficBadge = FreightOSMapTrafficBadge;

/**
 * Unified MapLibre vector-basemap wrapper replacing the legacy `/turkey-roads.geojson` implementation.
 * All screens consume the same `FreightOSMap` component and canonical `[longitude, latitude]` coordinates.
 */
export function PilotMap({
  routes,
  selected,
  point,
  blocked,
  showTollAssets = true,
  weatherPoints,
  trafficBadge,
  statusBadge,
  height = 360,
}: {
  routes?: readonly { alternativeId: string; legs: readonly { geometry: [number, number][] }[] }[];
  selected?: string;
  blocked?: [number, number][][];
  point?: { lng: number; lat: number; recordedAt?: string };
  showTollAssets?: boolean;
  weatherPoints?: readonly PilotMapWeatherPoint[];
  trafficBadge?: PilotMapTrafficBadge | null;
  statusBadge?: { tone: 'info' | 'warning' | 'live' | 'error'; text: string };
  height?: number;
}) {
  const { tr, locale } = useMarketCopy();

  const mapRoutes = useMemo<FreightOSMapRoute[]>(
    () => (routes ?? []).map(route => ({
      alternativeId: route.alternativeId,
      legs: route.legs.map(leg => ({
        geometry: leg.geometry,
        isLoaded: true,
      })),
    })),
    [routes],
  );

  const waypoints = useMemo<FreightOSMapWaypoint[]>(() => {
    if (!point || !isValidLngLat([point.lng, point.lat])) return [];
    return [{
      id: 'active-point',
      label: tr('Araç / Seçili Konum', 'Vehicle / Selected Position', 'Fahrzeug / Position'),
      coord: [point.lng, point.lat],
      kind: 'vehicle',
      detail: `${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`,
    }];
  }, [point, tr]);

  return (
    <FreightOSMap
      routes={mapRoutes}
      selectedAlternativeId={selected ?? null}
      waypoints={waypoints}
      blocked={blocked}
      weatherPoints={weatherPoints}
      trafficBadge={trafficBadge}
      statusBadge={statusBadge}
      showTollAssets={showTollAssets}
      height={height}
      initialMode="2d"
      initialTheme="dark"
      locale={locale === 'en' ? 'en' : locale === 'de' ? 'de' : 'tr'}
      ariaLabel={tr(
        'Türkiye karayolu, geçiş, trafik ve hava vektör haritası',
        'Turkey road, toll, traffic and weather vector map',
        'Türkei Straßen-, Maut-, Verkehrs- und Wetter-Vektorkarte',
      )}
      testId="pilot-map"
    />
  );
}
