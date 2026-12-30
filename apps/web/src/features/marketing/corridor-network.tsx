'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowUpRight, Navigation, Route } from 'lucide-react';
import type { FreightOSMapRoute, FreightOSMapWaypoint } from '@/components/map/FreightOSMap';
import type { LngLat } from '@/components/map/map-config';
import type { HomeCopy } from './home-copy';

const DynamicFreightOSMap = dynamic(
  () => import('@/components/map/FreightOSMap').then((m) => m.FreightOSMap),
  {
    ssr: false,
    loading: () => (
      <div className="fi-map-loading" aria-live="polite">
        Gerçek OSM vektör haritası yükleniyor…
      </div>
    ),
  },
);

interface ShowcaseCorridor {
  id: string;
  label: string;
  originKey: string;
  destinationKey: string;
  originCoord: LngLat;
  destinationCoord: LngLat;
  estFuelHint: string;
}

const SHOWCASE_CORRIDORS: ShowcaseCorridor[] = [
  {
    id: 'ist-ank',
    label: 'İstanbul → Ankara',
    originKey: 'istanbul',
    destinationKey: 'ankara',
    originCoord: [28.975872, 41.006381],
    destinationCoord: [32.85411, 39.92077],
    estFuelHint: '40t çekici · O-4 / D-100 koridoru',
  },
  {
    id: 'dzc-skr',
    label: 'Düzce → Sakarya',
    originKey: 'duzce',
    destinationKey: 'sakarya',
    originCoord: [31.159536, 40.839153],
    destinationCoord: [30.403858, 40.772629],
    estFuelHint: '40t çekici · TEM koridoru',
  },
  {
    id: 'brs-izm',
    label: 'Bursa → İzmir',
    originKey: 'bursa',
    destinationKey: 'izmir',
    originCoord: [29.060964, 40.188528],
    destinationCoord: [27.142826, 38.423734],
    estFuelHint: '40t çekici · O-5 Ege koridoru',
  },
  {
    id: 'ank-smn',
    label: 'Ankara → Samsun',
    originKey: 'ankara',
    destinationKey: 'samsun',
    originCoord: [32.85411, 39.92077],
    destinationCoord: [36.33, 41.28667],
    estFuelHint: '40t çekici · Karadeniz bağlantısı',
  },
  {
    id: 'ant-kny',
    label: 'Antalya → Konya',
    originKey: 'antalya',
    destinationKey: 'konya',
    originCoord: [30.713323, 36.896891],
    destinationCoord: [32.493155, 37.874643],
    estFuelHint: '40t çekici · Toros geçişi',
  },
  {
    id: 'gzt-van',
    label: 'Gaziantep → Van',
    originKey: 'gaziantep',
    destinationKey: 'van',
    originCoord: [37.38332, 37.06622],
    destinationCoord: [43.372979, 38.501208],
    estFuelHint: '40t çekici · Doğu Anadolu hattı',
  },
  {
    id: 'edi-hak',
    label: 'Edirne → Hakkâri',
    originKey: 'edirne',
    destinationKey: 'hakkari',
    originCoord: [26.555715, 41.677129],
    destinationCoord: [43.736835, 37.577428],
    estFuelHint: '40t çekici · Uçtan uca Türkiye',
  },
];

interface RouteApiResponse {
  status: string;
  alternatives: Array<{
    providerRouteId: string;
    label: string;
    distanceKm: number;
    drivingMinutes: number;
    geometry: LngLat[];
  }>;
  provenance?: {
    datasetId?: string;
    engineVersion?: string;
  };
}

/**
 * Real-world vector map preview powered strictly by shared FreightOSMap (MapLibre GL + PMTiles)
 * and live self-hosted Valhalla 3.9.3 road-network routing.
 * Permanently replaces the legacy SVG + Three.js Bezier CorridorNetwork component.
 */
export function CorridorNetwork({
  copy,
  height = 460,
  compact = false,
}: {
  copy?: HomeCopy;
  height?: number;
  compact?: boolean;
}) {
  const [corridorId, setCorridorId] = useState<string>('ist-ank');
  const [routeData, setRouteData] = useState<RouteApiResponse | null>(null);
  const [selectedAltId, setSelectedAltId] = useState<string | null>(null);
  const [status, setStatus] = useState<'loading' | 'ok' | 'unavailable'>('loading');

  const corridor = useMemo(
    () => SHOWCASE_CORRIDORS.find((c) => c.id === corridorId) ?? SHOWCASE_CORRIDORS[0],
    [corridorId],
  );

  useEffect(() => {
    const ac = new AbortController();

    fetch('/api/map-routing/demo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        originKey: corridor.originKey,
        destinationKey: corridor.destinationKey,
        vehicleClass: 'ARTIC_40T',
        avoidTolls: false,
        avoidFerry: true,
      }),
      signal: ac.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP_${res.status}`);
        return (await res.json()) as RouteApiResponse;
      })
      .then((json) => {
        if (ac.signal.aborted) return;
        setRouteData(json);
        setSelectedAltId(json.alternatives[0]?.providerRouteId ?? null);
        setStatus(json.alternatives.length > 0 ? 'ok' : 'unavailable');
      })
      .catch(() => {
        if (ac.signal.aborted) return;
        setRouteData(null);
        setSelectedAltId(null);
        setStatus('unavailable');
      });

    return () => ac.abort();
  }, [corridor.originKey, corridor.destinationKey]);

  const mapRoutes = useMemo<FreightOSMapRoute[]>(() => {
    if (!routeData) return [];
    return routeData.alternatives.map((alt) => ({
      alternativeId: alt.providerRouteId,
      label: alt.label,
      distanceKm: alt.distanceKm,
      drivingMinutes: alt.drivingMinutes,
      legs: [{ geometry: alt.geometry, isLoaded: true, label: corridor.label }],
    }));
  }, [routeData, corridor.label]);

  const activeAlt = useMemo(
    () =>
      routeData?.alternatives.find((a) => a.providerRouteId === selectedAltId) ??
      routeData?.alternatives[0] ??
      null,
    [routeData, selectedAltId],
  );

  const waypoints = useMemo<FreightOSMapWaypoint[]>(
    () => [
      {
        id: `origin-${corridor.id}`,
        label: corridor.label.split(' → ')[0],
        coord: corridor.originCoord,
        kind: 'origin',
      },
      {
        id: `dest-${corridor.id}`,
        label: corridor.label.split(' → ')[1],
        coord: corridor.destinationCoord,
        kind: 'destination',
      },
    ],
    [corridor],
  );

  const durationText = activeAlt
    ? `${Math.floor(activeAlt.drivingMinutes / 60)} sa ${activeAlt.drivingMinutes % 60} dk`
    : 'UNAVAILABLE';

  return (
    <div className={compact ? 'fi-map-showcase fi-map-showcase--compact' : 'fi-map-showcase'}>
      <div className="fi-map-toolbar" role="tablist" aria-label={copy?.city ?? 'Örnek Türkiye koridorları'}>
        {SHOWCASE_CORRIDORS.slice(0, compact ? 4 : SHOWCASE_CORRIDORS.length).map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={item.id === corridorId}
            className={item.id === corridorId ? 'fi-corridor-tab is-active' : 'fi-corridor-tab'}
            onClick={() => {
              if (item.id !== corridorId) {
                setStatus('loading');
                setCorridorId(item.id);
              }
            }}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="fi-map-frame">
        <DynamicFreightOSMap
          routes={mapRoutes}
          selectedAlternativeId={selectedAltId}
          onSelectAlternative={setSelectedAltId}
          waypoints={waypoints}
          showTollAssets
          height={height}
          initialMode="2d"
          initialTheme="dark"
          locale="tr"
          statusBadge={{
            tone: status === 'ok' ? 'live' : status === 'loading' ? 'info' : 'warning',
            text:
              status === 'ok'
                ? `Valhalla 3.9.3 · ${routeData?.alternatives.length ?? 0} Gerçek Rota`
                : status === 'loading'
                  ? 'Gerçek yol rotası hesaplanıyor…'
                  : 'Valhalla erişilemiyor · Altlık Harita Aktif',
          }}
          ariaLabel={`${corridor.label} gerçek OpenStreetMap vektör haritası ve Valhalla kamyon rotası`}
          testId="marketing-real-map"
        />
      </div>

      <div className="fi-map-telemetry">
        <div className="fi-telemetry-item">
          <span>
            <Route size={13} aria-hidden="true" /> Karayolu Mesafesi
          </span>
          <strong className="fi-mono">
            {activeAlt ? `${activeAlt.distanceKm.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} km` : 'UNAVAILABLE'}
          </strong>
        </div>
        <div className="fi-telemetry-item">
          <span>
            <Navigation size={13} aria-hidden="true" /> Tahmini Sürüş (Statik OSM)
          </span>
          <strong className="fi-mono">{durationText}</strong>
        </div>
        <div className="fi-telemetry-item">
          <span>Araç / Profil</span>
          <strong>{corridor.estFuelHint}</strong>
        </div>
        <div className="fi-telemetry-actions">
          {status === 'unavailable' && (
            <span className="fi-warn-inline">
              <AlertTriangle size={13} aria-hidden="true" /> Düz çizgi üretilmez
            </span>
          )}
          <Link href="/map-demo" className="fi-telemetry-link">
            81 İl Harita Demosu <ArrowUpRight size={14} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </div>
  );
}
