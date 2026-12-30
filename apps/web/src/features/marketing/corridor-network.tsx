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
        …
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
  hintTr: string;
  hintEn: string;
  hintDe: string;
}

const SHOWCASE_CORRIDORS: ShowcaseCorridor[] = [
  {
    id: 'ist-ank',
    label: 'İstanbul → Ankara',
    originKey: 'istanbul',
    destinationKey: 'ankara',
    originCoord: [28.975872, 41.006381],
    destinationCoord: [32.85411, 39.92077],
    hintTr: '40 t çekici · O-4 / D-100 koridoru',
    hintEn: '40 t articulated · O-4 / D-100 corridor',
    hintDe: '40 t Sattelzug · O-4 / D-100 Korridor',
  },
  {
    id: 'dzc-skr',
    label: 'Düzce → Sakarya',
    originKey: 'duzce',
    destinationKey: 'sakarya',
    originCoord: [31.159536, 40.839153],
    destinationCoord: [30.403858, 40.772629],
    hintTr: '40 t çekici · TEM koridoru',
    hintEn: '40 t articulated · TEM corridor',
    hintDe: '40 t Sattelzug · TEM-Korridor',
  },
  {
    id: 'brs-izm',
    label: 'Bursa → İzmir',
    originKey: 'bursa',
    destinationKey: 'izmir',
    originCoord: [29.060964, 40.188528],
    destinationCoord: [27.142826, 38.423734],
    hintTr: '40 t çekici · O-5 Ege koridoru',
    hintEn: '40 t articulated · O-5 Aegean corridor',
    hintDe: '40 t Sattelzug · O-5 Ägäis-Korridor',
  },
  {
    id: 'ank-smn',
    label: 'Ankara → Samsun',
    originKey: 'ankara',
    destinationKey: 'samsun',
    originCoord: [32.85411, 39.92077],
    destinationCoord: [36.33, 41.28667],
    hintTr: '40 t çekici · Karadeniz bağlantısı',
    hintEn: '40 t articulated · Black Sea link',
    hintDe: '40 t Sattelzug · Schwarzmeer-Verbindung',
  },
  {
    id: 'ant-kny',
    label: 'Antalya → Konya',
    originKey: 'antalya',
    destinationKey: 'konya',
    originCoord: [30.713323, 36.896891],
    destinationCoord: [32.493155, 37.874643],
    hintTr: '40 t çekici · Toros geçişi',
    hintEn: '40 t articulated · Taurus crossing',
    hintDe: '40 t Sattelzug · Taurus-Übergang',
  },
  {
    id: 'gzt-van',
    label: 'Gaziantep → Van',
    originKey: 'gaziantep',
    destinationKey: 'van',
    originCoord: [37.38332, 37.06622],
    destinationCoord: [43.372979, 38.501208],
    hintTr: '40 t çekici · Doğu Anadolu hattı',
    hintEn: '40 t articulated · Eastern Anatolia corridor',
    hintDe: '40 t Sattelzug · Ostanatolien-Korridor',
  },
  {
    id: 'adn-trb',
    label: 'Adana → Trabzon',
    originKey: 'adana',
    destinationKey: 'trabzon',
    originCoord: [35.321333, 37.0],
    destinationCoord: [39.716763, 41.002697],
    hintTr: '40 t çekici · Akdeniz – Karadeniz hattı',
    hintEn: '40 t articulated · Mediterranean – Black Sea link',
    hintDe: '40 t Sattelzug · Mittelmeer – Schwarzmeer-Achse',
  },
  {
    id: 'edi-hak',
    label: 'Edirne → Hakkâri',
    originKey: 'edirne',
    destinationKey: 'hakkari',
    originCoord: [26.555715, 41.677129],
    destinationCoord: [43.736835, 37.577428],
    hintTr: '40 t çekici · Uçtan uca Türkiye',
    hintEn: '40 t articulated · Coast-to-coast Türkiye',
    hintDe: '40 t Sattelzug · Quer durch die Türkei',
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
}

interface CachedRouteEntry {
  expiresAt: number;
  data: RouteApiResponse;
}
const SHOWCASE_CACHE_TTL_MS = 60_000;
const showcaseRouteCache = new Map<string, CachedRouteEntry>();
const showcaseInFlight = new Map<string, Promise<RouteApiResponse>>();

function fetchShowcaseRoute(originKey: string, destinationKey: string): Promise<RouteApiResponse> {
  const key = `${originKey}->${destinationKey}`;
  const cached = showcaseRouteCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return Promise.resolve(cached.data);
  }
  const existing = showcaseInFlight.get(key);
  if (existing) return existing;

  const promise = fetch('/api/map-routing/demo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      originKey,
      destinationKey,
      vehicleClass: 'ARTIC_40T',
      avoidTolls: false,
      avoidFerry: true,
    }),
  })
    .then(async (res) => {
      if (!res.ok) throw new Error(`HTTP_${res.status}`);
      const json = (await res.json()) as RouteApiResponse;
      if (json.alternatives.length > 0) {
        showcaseRouteCache.set(key, { expiresAt: Date.now() + SHOWCASE_CACHE_TTL_MS, data: json });
      }
      return json;
    })
    .finally(() => {
      showcaseInFlight.delete(key);
    });

  showcaseInFlight.set(key, promise);
  return promise;
}

/**
 * Real-world vector map preview powered strictly by shared FreightOSMap (MapLibre GL + PMTiles)
 * and live self-hosted road-network routing.
 */
export function CorridorNetwork({
  copy,
  locale = 'tr',
  height = 460,
  compact = false,
}: {
  copy?: HomeCopy;
  locale?: 'tr' | 'en' | 'de';
  height?: number;
  compact?: boolean;
}) {
  const tr = (t: string, e: string, d: string) => (locale === 'en' ? e : locale === 'de' ? d : t);
  const [corridorId, setCorridorId] = useState<string>('ist-ank');
  const [routeData, setRouteData] = useState<RouteApiResponse | null>(null);
  const [selectedAltId, setSelectedAltId] = useState<string | null>(null);
  const [status, setStatus] = useState<'loading' | 'ok' | 'unavailable'>('loading');

  const corridor = useMemo(
    () => SHOWCASE_CORRIDORS.find((c) => c.id === corridorId) ?? SHOWCASE_CORRIDORS[0],
    [corridorId],
  );

  useEffect(() => {
    let active = true;

    fetchShowcaseRoute(corridor.originKey, corridor.destinationKey)
      .then((json) => {
        if (!active) return;
        setRouteData(json);
        setSelectedAltId(json.alternatives[0]?.providerRouteId ?? null);
        setStatus(json.alternatives.length > 0 ? 'ok' : 'unavailable');
      })
      .catch(() => {
        if (!active) return;
        setRouteData(null);
        setSelectedAltId(null);
        setStatus('unavailable');
      });

    return () => {
      active = false;
    };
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
    ? locale === 'en'
      ? `${Math.floor(activeAlt.drivingMinutes / 60)} h ${activeAlt.drivingMinutes % 60} min`
      : locale === 'de'
        ? `${Math.floor(activeAlt.drivingMinutes / 60)} Std. ${activeAlt.drivingMinutes % 60} Min.`
        : `${Math.floor(activeAlt.drivingMinutes / 60)} sa ${activeAlt.drivingMinutes % 60} dk`
    : tr('Kullanılamıyor', 'Unavailable', 'Nicht verfügbar');

  const vehicleHint = locale === 'en' ? corridor.hintEn : locale === 'de' ? corridor.hintDe : corridor.hintTr;
  const numLocale = locale === 'en' ? 'en-GB' : locale === 'de' ? 'de-DE' : 'tr-TR';

  return (
    <div className={compact ? 'fi-map-showcase fi-map-showcase--compact' : 'fi-map-showcase'}>
      <div className="fi-map-toolbar" role="tablist" aria-label={copy?.city ?? tr('Örnek Türkiye koridorları', 'Sample Türkiye corridors', 'Beispielkorridore Türkei')}>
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

      <div className="fi-map-frame" style={{ minHeight: height + 128, contain: 'layout' }}>
        <DynamicFreightOSMap
          routes={mapRoutes}
          selectedAlternativeId={selectedAltId}
          onSelectAlternative={setSelectedAltId}
          waypoints={waypoints}
          showTollAssets
          height={height}
          initialMode="2d"
          initialTheme="dark"
          locale={locale}
          statusBadge={{
            tone: status === 'ok' ? 'live' : status === 'loading' ? 'info' : 'warning',
            text:
              status === 'ok'
                ? tr(
                    `${routeData?.alternatives.length ?? 0} Gerçek Yol Rotası`,
                    `${routeData?.alternatives.length ?? 0} Road Routes`,
                    `${routeData?.alternatives.length ?? 0} Straßenrouten`,
                  )
                : status === 'loading'
                  ? tr('Yol rotası hesaplanıyor…', 'Calculating road route…', 'Straßenroute wird berechnet…')
                  : tr('Rota servisi çevrimdışı · Harita açık', 'Routing offline · Basemap active', 'Routing offline · Karte aktiv'),
          }}
          ariaLabel={tr(
            `${corridor.label} gerçek OpenStreetMap vektör haritası ve kamyon rotası`,
            `${corridor.label} real OpenStreetMap vector map and truck route`,
            `${corridor.label} echte OpenStreetMap-Vektorkarte und Lkw-Route`,
          )}
          testId={compact ? 'marketing-hero-map' : 'marketing-real-map'}
        />
      </div>

      <div className="fi-map-telemetry">
        <div className="fi-telemetry-item">
          <span>
            <Route size={13} aria-hidden="true" /> {tr('Karayolu Mesafesi', 'Road Distance', 'Straßenstrecke')}
          </span>
          <strong className="fi-mono">
            {activeAlt ? `${activeAlt.distanceKm.toLocaleString(numLocale, { maximumFractionDigits: 1 })} km` : tr('Kullanılamıyor', 'Unavailable', 'Nicht verfügbar')}
          </strong>
        </div>
        <div className="fi-telemetry-item">
          <span>
            <Navigation size={13} aria-hidden="true" /> {tr('Tahmini Sürüş', 'Estimated Driving', 'Geschätzte Fahrzeit')}
          </span>
          <strong className="fi-mono">{durationText}</strong>
        </div>
        <div className="fi-telemetry-item">
          <span>{tr('Araç / Profil', 'Vehicle / Profile', 'Fahrzeug / Profil')}</span>
          <strong>{vehicleHint}</strong>
        </div>
        <div className="fi-telemetry-actions">
          {status === 'unavailable' && (
            <span className="fi-warn-inline">
              <AlertTriangle size={13} aria-hidden="true" /> {tr('Düz çizgi üretilmez', 'No straight-line fallback', 'Keine Luftlinie')}
            </span>
          )}
          <Link href="/map-demo" className="fi-telemetry-link">
            {tr('81 İl Harita Demosu', '81-Province Map Demo', '81-Provinzen-Kartendemo')} <ArrowUpRight size={14} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </div>
  );
}
