'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowLeft, CheckCircle2, Route, ShieldAlert, Truck } from 'lucide-react';
import { FreightOSMap, type FreightOSMapRoute, type FreightOSMapWaypoint } from './FreightOSMap';
import { DUZCE_SAKARYA_PRESETS, type LngLat } from './map-config';

interface DemoSegment {
  segmentId: string;
  sequence: number;
  countryCode: string;
  roadName: string | null;
  roadClass: string;
  isTollRoad: boolean | null;
  distanceKm: number;
  drivingMinutes: number;
}

interface DemoAlternative {
  providerRouteId: string;
  label: string;
  distanceKm: number;
  drivingMinutes: number;
  geometry: LngLat[];
  segments: DemoSegment[];
}

interface DemoRouteResponse {
  status: string;
  sourceKind: string;
  isSimulatedPlayback: boolean;
  notLiveNavigation: boolean;
  providerId: string;
  providerVersion: string;
  origin: { city: string; country: string; lat: number; lng: number };
  destination: { city: string; country: string; lat: number; lng: number };
  vehicleClass: string;
  vehicleLabel: string;
  avoidTolls: boolean;
  provenance: {
    datasetId?: string;
    engineVersion?: string;
    osmMd5?: string;
    osmMd5Verified?: boolean;
    tollArchiveAttached?: boolean;
    license?: string;
    attribution?: string;
  };
  alternatives: DemoAlternative[];
  warnings: string[];
}

const PLACES = [
  { key: 'duzce', label: 'Düzce' },
  { key: 'sakarya', label: 'Sakarya (Merkez)' },
  { key: 'arifiye', label: 'Arifiye' },
  { key: 'adapazari', label: 'Adapazarı' },
  { key: 'hendek', label: 'Hendek' },
  { key: 'akyazi', label: 'Akyazı' },
  { key: 'golyaka', label: 'Gölyaka' },
  { key: 'kaynasli', label: 'Kaynaşlı' },
  { key: 'gumusova', label: 'Gümüşova' },
] as const;

export function DuzceSakaryaDemo() {
  const [originKey, setOriginKey] = useState('duzce');
  const [destinationKey, setDestinationKey] = useState('sakarya');
  const [vehicleClass, setVehicleClass] = useState<'ARTIC_40T' | 'RIGID_18T' | 'VAN_3_5T'>('ARTIC_40T');
  const [avoidTolls, setAvoidTolls] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<DemoRouteResponse | null>(null);
  const [selectedAltId, setSelectedAltId] = useState<string | null>(null);

  const fetchRoute = useCallback(async (params: {
    originKey: string;
    destinationKey: string;
    vehicleClass: 'ARTIC_40T' | 'RIGID_18T' | 'VAN_3_5T';
    avoidTolls: boolean;
  }, signal?: AbortSignal) => {
    const res = await fetch('/api/map-routing/demo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...params, avoidFerry: true }),
      signal,
    });
    const json = (await res.json()) as DemoRouteResponse & { error?: string; message?: string };
    if (!res.ok) {
      throw new Error(json.message || json.error || `HTTP ${res.status}`);
    }
    return json;
  }, []);

  const loadRoute = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const json = await fetchRoute({ originKey, destinationKey, vehicleClass, avoidTolls });
      setData(json);
      setSelectedAltId(json.alternatives[0]?.providerRouteId ?? null);
    } catch (err) {
      setData(null);
      setError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setLoading(false);
    }
  }, [fetchRoute, originKey, destinationKey, vehicleClass, avoidTolls]);

  useEffect(() => {
    const ac = new AbortController();
    fetchRoute({ originKey, destinationKey, vehicleClass, avoidTolls }, ac.signal)
      .then(json => {
        if (ac.signal.aborted) return;
        setData(json);
        setSelectedAltId(json.alternatives[0]?.providerRouteId ?? null);
        setError(null);
        setLoading(false);
      })
      .catch(err => {
        if (ac.signal.aborted) return;
        setData(null);
        setError(err instanceof Error ? err.message : 'Network error');
        setLoading(false);
      });
    return () => ac.abort();
  }, [fetchRoute, originKey, destinationKey, vehicleClass, avoidTolls]);

  const mapRoutes = useMemo<FreightOSMapRoute[]>(
    () => (data?.alternatives ?? []).map(alt => ({
      alternativeId: alt.providerRouteId,
      label: alt.label,
      distanceKm: alt.distanceKm,
      drivingMinutes: alt.drivingMinutes,
      legs: [{ geometry: alt.geometry, isLoaded: true, label: alt.label }],
    })),
    [data],
  );

  const selectedAlt = useMemo(
    () => data?.alternatives.find(a => a.providerRouteId === selectedAltId) ?? data?.alternatives[0] ?? null,
    [data, selectedAltId],
  );

  const waypoints = useMemo<FreightOSMapWaypoint[]>(() => {
    if (!data) return [];
    return [
      {
        id: 'origin',
        label: data.origin.city,
        coord: [data.origin.lng, data.origin.lat],
        kind: 'origin',
        detail: `${data.origin.lat.toFixed(4)}, ${data.origin.lng.toFixed(4)}`,
      },
      {
        id: 'destination',
        label: data.destination.city,
        coord: [data.destination.lng, data.destination.lat],
        kind: 'destination',
        detail: `${data.destination.lat.toFixed(4)}, ${data.destination.lng.toFixed(4)}`,
      },
    ];
  }, [data]);

  const presets = useMemo(() => [
    { id: 'corridor', label: 'Koridor', viewport: DUZCE_SAKARYA_PRESETS.corridor },
    { id: 'duzce3d', label: 'Düzce 3D', viewport: DUZCE_SAKARYA_PRESETS.duzce3d },
    { id: 'hendek', label: 'Hendek Kavşağı', viewport: DUZCE_SAKARYA_PRESETS.hendekJunction },
    { id: 'sakarya3d', label: 'Sakarya 3D', viewport: DUZCE_SAKARYA_PRESETS.sakarya3d },
  ], []);

  return (
    <main style={{ minHeight: '100vh', background: '#0b1115', color: '#e6edf2', padding: '18px clamp(12px, 3vw, 28px)' }}>
      <div style={{ maxWidth: 1380, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <header style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12, opacity: 0.8 }}>
              <Link href="/app/routes" style={{ color: '#34d399', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <ArrowLeft size={14} aria-hidden="true" />
                FreightOS Çalışma Alanı
              </Link>
              <span>·</span>
              <span>MAP-01 Gerçek Dünya 3D Harita</span>
            </div>
            <h1 style={{ margin: 0, fontSize: 'clamp(1.25rem, 2.2vw, 1.7rem)', fontWeight: 700 }}>
              Düzce → Sakarya · Gerçek OSM Vektör Harita &amp; 3D Kamyon Simülasyonu
            </h1>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <span className="fos-map-pill is-live">
              <CheckCircle2 size={13} aria-hidden="true" />
              Self-hosted PMTiles + Valhalla 3.9.3
            </span>
            <span className="fos-map-pill is-warning">
              <ShieldAlert size={13} aria-hidden="true" />
              Simülasyon · Canlı GPS / Navigasyon Değildir
            </span>
          </div>
        </header>

        {/* Controls */}
        <section
          aria-label="Rota parametreleri"
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 10,
            alignItems: 'flex-end',
            padding: 12,
            borderRadius: 8,
            background: '#111a20',
            border: '1px solid rgba(148,163,184,0.22)',
          }}
        >
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
            <span style={{ opacity: 0.78 }}>Başlangıç</span>
            <select
              value={originKey}
              onChange={e => setOriginKey(e.target.value)}
              style={{ padding: '6px 10px', borderRadius: 6, background: '#0b1115', color: '#e6edf2', border: '1px solid rgba(148,163,184,0.35)' }}
            >
              {PLACES.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
            </select>
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
            <span style={{ opacity: 0.78 }}>Varış</span>
            <select
              value={destinationKey}
              onChange={e => setDestinationKey(e.target.value)}
              style={{ padding: '6px 10px', borderRadius: 6, background: '#0b1115', color: '#e6edf2', border: '1px solid rgba(148,163,184,0.35)' }}
            >
              {PLACES.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
            </select>
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
            <span style={{ opacity: 0.78 }}>Araç sınıfı</span>
            <select
              value={vehicleClass}
              onChange={e => setVehicleClass(e.target.value as 'ARTIC_40T' | 'RIGID_18T' | 'VAN_3_5T')}
              style={{ padding: '6px 10px', borderRadius: 6, background: '#0b1115', color: '#e6edf2', border: '1px solid rgba(148,163,184,0.35)' }}
            >
              <option value="ARTIC_40T">40 t TIR (Çekici + Dorse)</option>
              <option value="RIGID_18T">18 t Kamyon</option>
              <option value="VAN_3_5T">3.5 t Hafif Ticari</option>
            </select>
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, paddingBottom: 7, cursor: 'pointer' }}>
            <input type="checkbox" checked={avoidTolls} onChange={e => setAvoidTolls(e.target.checked)} />
            <span>Ücretli yollardan kaçın</span>
          </label>
          <button
            type="button"
            onClick={() => void loadRoute()}
            disabled={loading || originKey === destinationKey}
            className="fos-map-chip is-active"
            style={{ padding: '7px 14px' }}
          >
            <Route size={14} aria-hidden="true" />
            {loading ? 'Valhalla hesaplıyor…' : 'Rotayı yeniden hesapla'}
          </button>
        </section>

        {error && (
          <div
            role="alert"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '10px 14px',
              borderRadius: 8,
              background: 'rgba(153, 27, 27, 0.25)',
              border: '1px solid rgba(248, 113, 113, 0.4)',
              color: '#fecaca',
              fontSize: 13,
            }}
          >
            <AlertTriangle size={16} aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {/* Main Interactive Map */}
        <FreightOSMap
          routes={mapRoutes}
          selectedAlternativeId={selectedAlt?.providerRouteId ?? null}
          onSelectAlternative={id => setSelectedAltId(id)}
          waypoints={waypoints}
          initialTheme="light"
          initialMode="3d"
          initialPreset={DUZCE_SAKARYA_PRESETS.corridor}
          presets={presets}
          height={540}
          showTollAssets
          statusBadge={data ? {
            tone: 'live',
            text: `Valhalla ${data.provenance.engineVersion ?? '3.9.3'} · ${data.provenance.datasetId ?? 'osm'} · MD5 ${data.provenance.osmMd5Verified ? 'DOĞRULANDI' : '—'}`,
          } : undefined}
          playback={{
            enabled: Boolean(selectedAlt),
            totalDistanceKm: selectedAlt?.distanceKm ?? 0,
            drivingMinutes: selectedAlt?.drivingMinutes,
            label: selectedAlt?.label,
          }}
          locale="tr"
          testId="map-demo-main"
          ariaLabel="Düzce Sakarya gerçek dünya 3D harita ve simüle edilmiş kamyon oynatma ekranı"
        />

        {/* Route Alternatives & Road Segments */}
        {data && selectedAlt && (
          <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 14 }}>
            <div style={{ background: '#111a20', border: '1px solid rgba(148,163,184,0.22)', borderRadius: 8, padding: 14 }}>
              <h2 style={{ margin: '0 0 10px', fontSize: 15, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Truck size={15} aria-hidden="true" />
                Valhalla Alternatif Rotaları ({data.alternatives.length})
              </h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {data.alternatives.map(alt => {
                  const active = alt.providerRouteId === selectedAlt.providerRouteId;
                  return (
                    <button
                      key={alt.providerRouteId}
                      type="button"
                      onClick={() => setSelectedAltId(alt.providerRouteId)}
                      aria-pressed={active}
                      style={{
                        textAlign: 'left',
                        padding: 10,
                        borderRadius: 6,
                        cursor: 'pointer',
                        border: active ? '1px solid #10b981' : '1px solid rgba(148,163,184,0.22)',
                        background: active ? 'rgba(11, 122, 88, 0.22)' : 'rgba(255,255,255,0.02)',
                        color: 'inherit',
                      }}
                    >
                      <div style={{ fontWeight: 650, fontSize: 13 }}>{alt.label}</div>
                      <div style={{ fontSize: 12, opacity: 0.85, marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>
                        <strong>{alt.distanceKm.toFixed(2)} km</strong> · {alt.drivingMinutes} dk · {alt.geometry.length} nokta · {alt.segments.length} segment
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ background: '#111a20', border: '1px solid rgba(148,163,184,0.22)', borderRadius: 8, padding: 14 }}>
              <h2 style={{ margin: '0 0 10px', fontSize: 15 }}>
                Gerçek Yol Segmentleri ({selectedAlt.segments.length})
              </h2>
              <ol style={{ margin: 0, paddingLeft: 18, maxHeight: 230, overflowY: 'auto', fontSize: 12, lineHeight: 1.7 }}>
                {selectedAlt.segments.slice(0, 20).map(seg => (
                  <li key={seg.segmentId}>
                    <strong>{seg.roadName || seg.roadClass}</strong>{' '}
                    <span style={{ opacity: 0.72 }}>
                      ({seg.roadClass} · {seg.distanceKm.toFixed(2)} km · {seg.drivingMinutes.toFixed(1)} dk)
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
