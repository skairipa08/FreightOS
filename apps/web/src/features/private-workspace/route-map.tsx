'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import type { DataSourceKind, RouteAlternative } from '@freightos/contracts';
import { AlertTriangle, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SourceTag } from '@/components/ui/feedback';
import {
  FreightOSMap,
  type FreightOSMapRoute,
  type FreightOSMapWaypoint,
  type FreightOSMapWeatherPoint,
} from '@/components/map/FreightOSMap';
import { isValidLngLat } from '@/components/map/map-config';
import { useRoutingCopy } from './routing-copy';

/**
 * Unified RouteMap powered by the self-hosted MapLibre GL JS + PMTiles vector basemap.
 * Replaces the legacy SVG equirectangular geographic projection.
 */
export function RouteMap({
  alternatives,
  selectedAlternativeId,
  onSelectAlternative,
  dataSourceKind,
  demo,
  providerUnconfigured,
  extraWaypoints = [],
}: {
  alternatives: readonly RouteAlternative[];
  selectedAlternativeId: string | null;
  onSelectAlternative: (alternativeId: string) => void;
  dataSourceKind: DataSourceKind;
  demo?: boolean;
  providerUnconfigured?: boolean;
  extraWaypoints?: readonly FreightOSMapWaypoint[];
}) {
  const { tr, locale, enumText } = useRoutingCopy();

  // Strict provenance + geometry gate: never render fixture, unverified, or malformed geometry.
  const isVerifiedAlternative = (alt: RouteAlternative): boolean => {
    if (dataSourceKind !== 'LIVE_PROVIDER' || alt.dataSourceKind !== 'LIVE_PROVIDER') return false;
    if (alt.legs.length === 0) return false;
    return alt.legs.every(leg => {
      if (leg.dataSourceKind !== 'LIVE_PROVIDER') return false;
      if (leg.providerId === 'CUSTOM' || leg.provenanceEvidence !== undefined) {
        if (!leg.provenanceEvidence?.verified || !leg.provenanceEvidence?.trustAnchorVerified) {
          return false;
        }
      }
      return (
        leg.geometry.length >= 2
        && leg.geometry.every(pt => isValidLngLat(pt))
      );
    });
  };

  const verifiedAlternatives = useMemo(
    () => alternatives.filter(isVerifiedAlternative),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [alternatives, dataSourceKind],
  );

  const selectedAlt =
    verifiedAlternatives.find(a => a.alternativeId === selectedAlternativeId)
    ?? verifiedAlternatives[0]
    ?? null;

  const hasRealGeometry = selectedAlt !== null;
  const isSynthetic = dataSourceKind === 'FIXTURE_SYNTHETIC';

  const mapRoutes = useMemo<FreightOSMapRoute[]>(
    () => verifiedAlternatives.map(alt => ({
      alternativeId: alt.alternativeId,
      label: alt.label,
      distanceKm: alt.totalDistanceKm,
      drivingMinutes: alt.totalDrivingMinutes,
      legs: alt.legs.map(leg => ({
        geometry: leg.geometry,
        isLoaded: leg.isLoaded,
        label: `${enumText(leg.legKind)} · ${leg.distanceKm} km`,
      })),
    })),
    [verifiedAlternatives, enumText],
  );

  const waypoints = useMemo<FreightOSMapWaypoint[]>(() => {
    if (!selectedAlt) return [];
    const pts: FreightOSMapWaypoint[] = [];
    selectedAlt.legs.forEach((leg, idx) => {
      const startPt = leg.geometry[0];
      const endPt = leg.geometry[leg.geometry.length - 1];
      if (startPt && isValidLngLat(startPt)) {
        pts.push({
          id: `start-${leg.legId}`,
          label: leg.origin.city ?? (idx === 0 ? 'Start' : 'Stop'),
          coord: [startPt[0], startPt[1]],
          kind: idx === 0 ? 'origin' : 'waypoint',
          detail: `${leg.distanceKm} km`,
        });
      }
      if (idx === selectedAlt.legs.length - 1 && endPt && isValidLngLat(endPt)) {
        pts.push({
          id: `end-${leg.legId}`,
          label: leg.destination.city ?? 'Delivery',
          coord: [endPt[0], endPt[1]],
          kind: 'destination',
        });
      }
    });
    for (const wp of extraWaypoints) {
      if (isValidLngLat(wp.coord)) pts.push(wp);
    }
    return pts;
  }, [selectedAlt, extraWaypoints]);

  const weatherPoints = useMemo<FreightOSMapWeatherPoint[]>(() => {
    if (!selectedAlt?.weatherSummary?.samples) return [];
    return selectedAlt.weatherSummary.samples
      .filter(wx => !wx.horizonExceeded && wx.temperatureC !== null)
      .slice(0, 12)
      .map(wx => ({
        lat: wx.lat,
        lng: wx.lng,
        label: `ETA ${wx.etaUtc.slice(11, 16)} UTC`,
        temperatureC: wx.temperatureC !== null ? String(Math.round(wx.temperatureC)) : null,
        windSpeedKmh: wx.headwindKmh !== null ? String(Math.round(wx.headwindKmh)) : null,
        roadRiskLevel: null,
        provider: wx.provenance?.source ?? 'Weather',
      }));
  }, [selectedAlt]);

  const mapLocale = locale === 'en' ? 'en' : locale === 'de' ? 'de' : 'tr';

  return (
    <section
      className="private-panel route-map-panel"
      aria-label={tr('Kamyon rota haritası', 'Truck route map', 'Lkw-Routenkarte')}
    >
      <div className="route-map-header">
        <div>
          <h2>{tr('Gerçek Dünya Vektör Karayolu Ağı', 'Real-World Vector Road Network', 'Vektor-Straßennetz')}</h2>
          <p className="finance-meta" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, margin: '4px 0 0' }}>
            <SourceTag kind={isSynthetic ? 'fixture' : dataSourceKind === 'LIVE_PROVIDER' ? 'actual' : 'estimate'}>
              {dataSourceKind === 'LIVE_PROVIDER'
                ? tr('Gerçek Yol Ağı · OSM', 'Real Road Network · OSM', 'Echtes Straßennetz · OSM')
                : enumText(dataSourceKind)}
            </SourceTag>
            {demo ? <span>{tr('Demo iş verisi', 'Demo business data', 'Demo-Geschäftsdaten')}</span> : null}
            {selectedAlt ? <span>{selectedAlt.countrySequence.join(' → ') || '—'}</span> : null}
          </p>
        </div>
        <div className="route-map-zoom">
          <Link href="/map-demo" style={{ textDecoration: 'none' }}>
            <Button type="button" className="secondary">
              <ExternalLink size={14} aria-hidden="true" />
              {tr('3D Harita Görünümü', '3D Map View', '3D-Kartenansicht')}
            </Button>
          </Link>
        </div>
      </div>

      {isSynthetic && (
        <div className="route-synthetic-banner" role="status">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>
            {tr(
              'Doğrulanmamış / sentetik test rota verisi reddedildi — yalnızca gerçek sağlayıcı yol geometrisi çizilir.',
              'Unverified / synthetic test route data rejected — only verified real provider road geometry is rendered.',
              'Nicht verifizierte / synthetische Routendaten abgelehnt — nur echte Anbieter-Straßengeometrie wird gerendert.',
            )}
          </span>
        </div>
      )}

      {selectedAlt?.warnings.includes('MARMARA_OSM_UNVERIFIED') && (
        <div className="route-synthetic-banner" role="status">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>
            {tr(
              'Araç kısıtlamaları ve geçiş ücretleri kısmen doğrulandı. Tutar eksik olabilir.',
              'Vehicle restrictions and toll coverage are incomplete. Charges may be missing.',
              'Fahrzeugbeschränkungen und Mautdaten sind unvollständig.',
            )}
          </span>
        </div>
      )}

      {!hasRealGeometry ? (
        <>
          <div className="route-map-unavailable" role="status" style={{ marginBottom: 10 }}>
            <strong>
              {providerUnconfigured
                ? tr('Rota motoru yapılandırılmadı', 'Routing engine not configured', 'Routing-Engine nicht konfiguriert')
                : tr('Bu güzergâh için doğrulanmış yol geometrisi şu an kullanılamıyor', 'Verified road geometry is currently unavailable for this corridor', 'Verifizierte Straßengeometrie ist für diesen Korridor derzeit nicht verfügbar')}
            </strong>
            <p>
              {tr(
                'Altlık harita görüntülenmeye devam eder; düz çizgi tahmin rota olarak gösterilmez.',
                'The real basemap remains available; straight-line estimates are never drawn as truck routes.',
                'Die reale Basiskarte bleibt sichtbar; Luftlinien werden niemals als Lkw-Route gezeichnet.',
              )}
            </p>
          </div>
          <FreightOSMap
            routes={[]}
            selectedAlternativeId={null}
            waypoints={[]}
            height={360}
            initialMode="2d"
            initialTheme="dark"
            locale={mapLocale}
            statusBadge={{
              tone: 'warning',
              text: tr('Rota Bekleniyor', 'Awaiting Route', 'Route ausstehend'),
            }}
            ariaLabel={tr('Gerçek vektör altlık harita', 'Real vector basemap', 'Echte Vektor-Basiskarte')}
            testId="routing-workspace-map"
          />
        </>
      ) : (
        <FreightOSMap
          routes={mapRoutes}
          selectedAlternativeId={selectedAlt?.alternativeId ?? null}
          onSelectAlternative={onSelectAlternative}
          waypoints={waypoints}
          weatherPoints={weatherPoints}
          showTollAssets
          height={440}
          initialMode="2d"
          initialTheme="dark"
          locale={mapLocale}
          statusBadge={{
            tone: isSynthetic ? 'warning' : 'live',
            text: isSynthetic
              ? tr('Sentetik Rota / Test Verisi', 'Synthetic Route / Test Data', 'Synthetische Route / Testdaten')
              : tr('Gerçek Yol Ağı · Doğrulanmış Rota', 'Real Road Network · Verified Route', 'Echtes Straßennetz · Verifizierte Route'),
          }}
          playback={selectedAlt ? {
            enabled: true,
            totalDistanceKm: selectedAlt.totalDistanceKm,
            drivingMinutes: selectedAlt.totalDrivingMinutes,
            label: selectedAlt.label,
          } : undefined}
          ariaLabel={tr('Kamyon rota geometrisi ve alternatif güzergâhlar', 'Truck route geometry and alternative corridors', 'Lkw-Routengeometrie und alternative Korridore')}
          testId="routing-workspace-map"
        />
      )}

      {selectedAlt && (
        <div className="route-map-summary-strip" aria-label={tr('Seçili rota özeti', 'Selected route summary', 'Zusammenfassung der gewählten Route')}>
          <div>
            <span>{tr('Toplam mesafe', 'Total distance', 'Gesamtstrecke')}</span>
            <strong>{selectedAlt.totalDistanceKm.toLocaleString()} km</strong>
          </div>
          <div>
            <span>{tr('Yüklü / Boş bacak', 'Loaded / Empty', 'Last / Leer')}</span>
            <strong>{selectedAlt.loadedDistanceKm.toLocaleString()} / {selectedAlt.emptyDistanceKm.toLocaleString()} km</strong>
          </div>
          <div>
            <span>{tr('Sürüş süresi', 'Driving time', 'Fahrzeit')}</span>
            <strong>
              {Math.floor(selectedAlt.totalDrivingMinutes / 60)}h {selectedAlt.totalDrivingMinutes % 60}m
            </strong>
          </div>
          <div>
            <span>{tr('Geçiş ücreti', 'Toll total', 'Maut gesamt')}</span>
            <strong>
              {selectedAlt.tollSummary.completeTotalAmount !== null
                ? `${selectedAlt.tollSummary.completeTotalAmount} ${selectedAlt.tollSummary.currency}`
                : enumText(selectedAlt.tollSummary.coverageStatus)}
            </strong>
          </div>
        </div>
      )}

      <div className="route-map-legend">
        <span><i className="legend-loaded" />{tr('Yüklü bacak', 'Loaded leg', 'Lastfahrt')}</span>
        <span><i className="legend-empty" />{tr('Boş bacak', 'Empty leg', 'Leerfahrt')}</span>
        <span><i className="legend-alt" />{tr('Alternatif rota', 'Alternative route', 'Alternativroute')}</span>
        <span><i className="legend-toll" />{tr('Köprü / Gişe', 'Bridge / Toll plaza', 'Brücke / Mautstelle')}</span>
      </div>
    </section>
  );
}
