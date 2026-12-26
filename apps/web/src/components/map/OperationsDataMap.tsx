'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useMemo } from 'react';
import { AlertTriangle, ExternalLink, MapPin } from 'lucide-react';
import type { TripItem, Vehicle } from '@freightos/contracts';
import { Button } from '@/components/ui/button';
import { SourceTag } from '@/components/ui/feedback';
import { isValidLngLat } from './map-config';
import type { FreightOSMapRoute, FreightOSMapWaypoint } from './FreightOSMap';

const DynamicFreightOSMap = dynamic(
  () => import('./FreightOSMap').then(m => m.FreightOSMap),
  {
    ssr: false,
    loading: () => (
      <div
        style={{
          height: 260,
          borderRadius: 6,
          background: '#0f171b',
          color: '#f1f5f9',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 12,
        }}
      >
        Vektör harita yükleniyor…
      </div>
    ),
  },
);

export interface OperationsDataMapProps {
  title: string;
  /** Authorized vehicles returned by the current workspace query. Only records with real coordinates are plotted. */
  vehicles?: readonly Vehicle[];
  /** Authorized trips returned by the current workspace query. */
  trips?: readonly TripItem[];
  /** Optional canonical verified route geometries. */
  routes?: readonly FreightOSMapRoute[];
  /** Explicitly separates fictional browser demo data from private company records. */
  demo?: boolean;
  locale?: 'tr' | 'en' | 'de';
  height?: number;
  testId?: string;
  /** Optional action callback to navigate to the Routing workspace. */
  onOpenRoutes?: () => void;
}

/**
 * Authorized operational map panel for Dashboard, Fleet, and Trip/Dispatch views.
 * Strictly renders ONLY real coordinates/routes from the caller's authorized records —
 * never substitutes hardcoded corridor pins or fabricated live GPS positions.
 */
export function OperationsDataMap({
  title,
  vehicles = [],
  trips = [],
  routes = [],
  demo = false,
  locale = 'tr',
  height = 290,
  testId = 'operations-data-map',
  onOpenRoutes,
}: OperationsDataMapProps) {
  const tr = (t: string, e: string, d: string) =>
    locale === 'en' ? e : locale === 'de' ? d : t;

  const locatedVehicles = useMemo(
    () =>
      vehicles.filter(
        v =>
          v.type !== 'TRAILER'
          && !v.archivedAt
          && typeof v.lastKnownLng === 'number'
          && typeof v.lastKnownLat === 'number'
          && isValidLngLat([v.lastKnownLng, v.lastKnownLat]),
      ),
    [vehicles],
  );

  const motorVehicleCount = useMemo(
    () => vehicles.filter(v => v.type !== 'TRAILER' && !v.archivedAt).length,
    [vehicles],
  );

  const unlocatedCount = Math.max(0, motorVehicleCount - locatedVehicles.length);

  const waypoints = useMemo<FreightOSMapWaypoint[]>(
    () =>
      locatedVehicles.map(v => {
        const sourceLabel = v.locationSource === 'LAST_TRIP_DESTINATION'
          ? tr('Son sefer varışı', 'Last trip destination', 'Letztes Fahrtziel')
          : v.locationSource === 'MANUAL'
            ? tr('Manuel kayıt', 'Manual record', 'Manuell')
            : tr('Kayıtlı konum', 'Recorded location', 'Gespeicherter Ort');
        return {
          id: v.id,
          label: `${v.plate}${v.lastKnownCity ? ` · ${v.lastKnownCity}` : ''}`,
          coord: [v.lastKnownLng as number, v.lastKnownLat as number],
          kind: 'vehicle' as const,
          detail: `${demo ? '[DEMO] ' : ''}${sourceLabel}${v.activeTrip ? ` · ${v.activeTrip.reference}` : ''}`,
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [locatedVehicles, demo, locale],
  );

  const hasMapData = waypoints.length > 0 || routes.length > 0;
  const activeTripLanes = trips.slice(0, 6);
  const validRouteCount = useMemo(
    () =>
      routes.filter(r =>
        r.legs.some(leg => leg.geometry.length >= 2),
      ).length,
    [routes],
  );
  const routeDistanceSumKm = useMemo(
    () =>
      routes.reduce(
        (sum, r) => sum + (typeof r.distanceKm === 'number' && Number.isFinite(r.distanceKm) ? r.distanceKm : 0),
        0,
      ),
    [routes],
  );

  return (
    <section className="private-panel" aria-label={title} data-testid={`${testId}-panel`}>
      <div className="private-section-head">
        <div className="private-actions">
          <MapPin size={16} aria-hidden="true" />
          <h2>{title}</h2>
          <SourceTag kind={demo ? 'fixture' : hasMapData ? 'estimate' : 'actual'}>
            {demo
              ? tr('Demo · Kurgusal kayıtlar', 'Demo · Fictional records', 'Demo · Fiktive Daten')
              : tr('Şirket kayıtları', 'Company records', 'Unternehmensdaten')}
          </SourceTag>
        </div>
        <div className="private-actions">
          {onOpenRoutes && (
            <Button type="button" className="secondary" onClick={onOpenRoutes}>
              {tr('Rota Planlayıcı', 'Routing Workspace', 'Routenplanung')}
            </Button>
          )}
          <Link href="/map-demo" style={{ textDecoration: 'none' }}>
            <Button type="button" className="secondary">
              <ExternalLink size={14} aria-hidden="true" />
              {tr('3D Simülasyon Demosu (Ayrı)', '3D Simulation Demo (Isolated)', '3D-Simulationsdemo (Separat)')}
            </Button>
          </Link>
        </div>
      </div>

      <p className="finance-meta" style={{ margin: '0 0 10px' }}>
        {tr(
          `Konumu kayıtlı araç: ${locatedVehicles.length} / ${motorVehicleCount} · Canlı GPS bağlı değildir (UNAVAILABLE). Yalnız yetkili kayıtlardaki son bilinen konumlar gösterilir.`,
          `Vehicles with recorded position: ${locatedVehicles.length} / ${motorVehicleCount} · Live GPS is not connected (UNAVAILABLE). Only last-known coordinates from authorized records are shown.`,
          `Fahrzeuge mit Position: ${locatedVehicles.length} / ${motorVehicleCount} · Live-GPS nicht verbunden (UNAVAILABLE).`,
        )}
      </p>

      {!hasMapData ? (
        <div
          role="status"
          data-testid={`${testId}-empty`}
          style={{
            padding: 16,
            borderRadius: 6,
            border: '1px dashed var(--fos-border, rgba(148,163,184,0.4))',
            background: 'var(--fos-bg-subtle, transparent)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            fontSize: 13,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
            <AlertTriangle size={15} aria-hidden="true" />
            <span>
              {tr(
                'Doğrulanmış araç koordinatı veya rota geometrisi yok (UNAVAILABLE)',
                'No verified vehicle coordinates or route geometry available (UNAVAILABLE)',
                'Keine verifizierten Fahrzeugkoordinaten oder Routengeometrien (UNAVAILABLE)',
              )}
            </span>
          </div>
          <p className="finance-meta" style={{ margin: 0 }}>
            {tr(
              'Kayıtsız araçlar veya seferler için sahte konum/düz çizgi üretilmez. Gerçek sokak seviyesinde vektör harita ve Düzce–Sakarya kamyon simülasyonunu görmek için ayrı demo bağlantısını açın.',
              'No synthetic positions or straight-line paths are fabricated. Use the isolated demo link to inspect the real Düzce–Sakarya vector map simulation.',
              'Es werden keine synthetischen Positionen erzeugt.',
            )}
          </p>
          {activeTripLanes.length > 0 && (
            <ul style={{ margin: '4px 0 0', paddingLeft: 18, fontSize: 12 }}>
              {activeTripLanes.map(trip => (
                <li key={trip.id}>
                  <strong>{trip.snapshot.originCity} → {trip.snapshot.destinationCity}</strong>{' '}
                  <span className="finance-meta">({trip.vehiclePlate} · {trip.status})</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <>
          <DynamicFreightOSMap
            routes={routes}
            waypoints={waypoints}
            compact
            height={height}
            initialMode="2d"
            initialTheme="dark"
            statusBadge={{
              tone: demo ? 'warning' : 'info',
              text: demo
                ? tr(
                    `DEMO Kayıtları · ${waypoints.length} araç${validRouteCount > 0 ? ` · ${validRouteCount} kayıtlı rota` : ''} (Canlı GPS değil)`,
                    `DEMO Records · ${waypoints.length} vehicles${validRouteCount > 0 ? ` · ${validRouteCount} saved route(s)` : ''} (Not live GPS)`,
                    `DEMO-Daten · ${waypoints.length} Fahrzeuge${validRouteCount > 0 ? ` · ${validRouteCount} Route(n)` : ''}`,
                  )
                : tr(
                    `Kayıtlı Konum · ${waypoints.length} araç${validRouteCount > 0 ? ` · ${validRouteCount} kayıtlı rota` : ''} · Canlı GPS: UNAVAILABLE`,
                    `Recorded Location · ${waypoints.length} vehicles${validRouteCount > 0 ? ` · ${validRouteCount} saved route(s)` : ''} · Live GPS: UNAVAILABLE`,
                    `Gespeicherter Ort · ${waypoints.length} Fahrzeuge${validRouteCount > 0 ? ` · ${validRouteCount} Route(n)` : ''} · Live-GPS: UNAVAILABLE`,
                  ),
            }}
            locale={locale}
            testId={testId}
          />
          <p className="finance-meta" data-testid={`${testId}-route-status`} style={{ margin: '6px 0 0' }}>
            {validRouteCount > 0
              ? tr(
                  `Kayıtlı rota geometrisi: ${validRouteCount} adet${routeDistanceSumKm > 0 ? ` · toplam ${routeDistanceSumKm.toFixed(1)} km` : ''} (canlı trafik/navigasyon değildir).`,
                  `Saved route geometry: ${validRouteCount}${routeDistanceSumKm > 0 ? ` · total ${routeDistanceSumKm.toFixed(1)} km` : ''} (not live traffic/navigation).`,
                  `Gespeicherte Routengeometrie: ${validRouteCount}${routeDistanceSumKm > 0 ? ` · gesamt ${routeDistanceSumKm.toFixed(1)} km` : ''}.`,
                )
              : trips.length > 0
                ? tr(
                    `Rota geometrisi: UNAVAILABLE (${trips.length} sefer için kayıtlı rota anlık görüntüsü yok; düz çizgi üretilmez).`,
                    `Route geometry: UNAVAILABLE (no saved route snapshot for ${trips.length} trip(s); no straight-line fallback).`,
                    `Routengeometrie: UNAVAILABLE (kein gespeicherter Snapshot für ${trips.length} Fahrt(en)).`,
                  )
                : tr(
                    'Rota geometrisi: UNAVAILABLE (kayıtlı rota anlık görüntüsü yok).',
                    'Route geometry: UNAVAILABLE (no saved route snapshot).',
                    'Routengeometrie: UNAVAILABLE (kein gespeicherter Snapshot).',
                  )}
          </p>
          {unlocatedCount > 0 && (
            <p className="finance-meta" style={{ margin: '6px 0 0' }}>
              {tr(
                `${unlocatedCount} motorlu aracın kayıtlı koordinatı yok; haritada gösterilmedi.`,
                `${unlocatedCount} motor vehicle(s) have no recorded coordinates and are omitted.`,
                `${unlocatedCount} Motorfahrzeug(e) ohne Koordinaten werden ausgeblendet.`,
              )}
            </p>
          )}
        </>
      )}
    </section>
  );
}
