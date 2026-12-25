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
}: {
  alternatives: readonly RouteAlternative[];
  selectedAlternativeId: string | null;
  onSelectAlternative: (alternativeId: string) => void;
  dataSourceKind: DataSourceKind;
  demo?: boolean;
  providerUnconfigured?: boolean;
}) {
  const { tr, locale, enumText } = useRoutingCopy();

  const selectedAlt =
    alternatives.find(a => a.alternativeId === selectedAlternativeId) ?? alternatives[0] ?? null;

  const hasRealGeometry =
    selectedAlt !== null && selectedAlt.legs.some(leg => leg.geometry.length >= 2);
  const isSynthetic = demo || dataSourceKind !== 'LIVE_PROVIDER';

  const mapRoutes = useMemo<FreightOSMapRoute[]>(
    () => alternatives.map(alt => ({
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
    [alternatives, enumText],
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
    return pts;
  }, [selectedAlt]);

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
            <SourceTag kind={isSynthetic ? 'fixture' : 'estimate'}>{enumText(dataSourceKind)}</SourceTag>
            {selectedAlt ? <span>{selectedAlt.countrySequence.join(' → ') || '—'}</span> : null}
          </p>
        </div>
        <div className="route-map-zoom">
          <Link href="/map-demo" style={{ textDecoration: 'none' }}>
            <Button type="button" className="secondary">
              <ExternalLink size={14} aria-hidden="true" />
              {tr('Düzce–Sakarya 3D Demo', 'Düzce–Sakarya 3D Demo', 'Düzce–Sakarya 3D-Demo')}
            </Button>
          </Link>
        </div>
      </div>

      {isSynthetic && (
        <div className="route-synthetic-banner" role="status">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>
            {tr(
              'Demo / Fixture sentetik rota geometrisi gösteriliyor — gerçek sağlayıcı yol verisi ve canlı ticari navigasyon değildir.',
              'Demo / Fixture synthetic route geometry shown — not live provider road geometry or commercial truck navigation.',
              'Synthetische Demo-/Fixture-Routengeometrie — keine Live-Anbieterdaten und keine kommerzielle Lkw-Navigation.',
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
        <div className="route-map-unavailable" role="status">
          <strong>
            {providerUnconfigured
              ? tr('Rota sağlayıcısı yapılandırılmadı', 'Routing provider not configured', 'Routing-Anbieter nicht konfiguriert')
              : tr('Doğrulanmış rota geometrisi kullanılamıyor (UNAVAILABLE)', 'Verified route geometry unavailable (UNAVAILABLE)', 'Verifizierte Routengeometrie nicht verfügbar (UNAVAILABLE)')}
          </strong>
          <p>
            {tr(
              'Kuş uçuşu düz çizgi rota olarak gösterilmez. Gerçek sağlayıcı geometrisi için yapılandırılmış bir kamyon rota sağlayıcısı gerekir.',
              'Straight-line crow-flies paths are never rendered as truck routes. A configured routing provider is required for geometry.',
              'Luftlinien werden niemals als Lkw-Route dargestellt. Für Geometrie ist ein konfigurierter Anbieter erforderlich.',
            )}
          </p>
        </div>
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
              ? tr('Sentetik Rota / Demo Oynatımı', 'Synthetic Route / Demo Playback', 'Synthetische Route / Demo')
              : tr('Doğrulanmış Sağlayıcı Rotası', 'Verified Provider Route', 'Verifizierte Anbieter-Route'),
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
