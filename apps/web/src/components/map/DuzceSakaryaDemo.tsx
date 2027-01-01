'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  MapPin,
  Plus,
  Route,
  ShieldAlert,
  Trash2,
  Truck,
} from 'lucide-react';
import { FreightOSMap, type FreightOSMapRoute, type FreightOSMapWaypoint } from './FreightOSMap';
import { DUZCE_SAKARYA_PRESETS, TURKEY_CITY_PRESETS, type LngLat } from './map-config';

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
  demoIsolated?: boolean;
  tenantDataIncluded?: boolean;
  isSimulatedPlayback: boolean;
  notLiveNavigation: boolean;
  providerId: string;
  providerVersion: string;
  origin: { city: string; country: string; lat: number; lng: number };
  destination: { city: string; country: string; lat: number; lng: number };
  waypoints?: Array<{ city: string; country: string; lat: number; lng: number }>;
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
  { key: 'istanbul', label: 'İstanbul' },
  { key: 'ankara', label: 'Ankara' },
  { key: 'izmir', label: 'İzmir' },
  { key: 'bursa', label: 'Bursa' },
  { key: 'kocaeli', label: 'Kocaeli' },
  { key: 'eskisehir', label: 'Eskişehir' },
  { key: 'antalya', label: 'Antalya' },
  { key: 'konya', label: 'Konya' },
  { key: 'adana', label: 'Adana' },
  { key: 'mersin', label: 'Mersin' },
  { key: 'kayseri', label: 'Kayseri' },
  { key: 'samsun', label: 'Samsun' },
  { key: 'trabzon', label: 'Trabzon' },
  { key: 'erzurum', label: 'Erzurum' },
  { key: 'van', label: 'Van' },
  { key: 'gaziantep', label: 'Gaziantep' },
  { key: 'diyarbakir', label: 'Diyarbakır' },
  { key: 'mardin', label: 'Mardin' },
  { key: 'edirne', label: 'Edirne' },
  { key: 'hakkari', label: 'Hakkâri' },
] as const;

type PlaceKey = (typeof PLACES)[number]['key'];

interface GeocodingSuggestion {
  id: string;
  name: string;
  label: string;
  countryCode: string;
  kind?: 'settlement' | 'street' | 'address' | 'poi';
  precision?: string;
  lat: number;
  lng: number;
}

const KIND_LABEL: Record<NonNullable<GeocodingSuggestion['kind']>, string> = {
  settlement: 'Yerleşim',
  street: 'Cadde/Sokak',
  address: 'Adres',
  poi: 'POI',
};

function parseLatLng(raw: string): { lat: number; lng: number } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parts = trimmed.split(',').map(p => Number(p.trim()));
  if (parts.length !== 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) return null;
  const [lat, lng] = parts;
  if (lat < 35.8 || lat > 44.3 || lng < 22.3 || lng > 44.9) return null;
  return { lat, lng };
}

export function DuzceSakaryaDemo() {
  const [originKey, setOriginKey] = useState<PlaceKey>('duzce');
  const [destinationKey, setDestinationKey] = useState<PlaceKey>('sakarya');
  const [vehicleClass, setVehicleClass] = useState<'ARTIC_40T' | 'RIGID_18T' | 'VAN_3_5T'>('ARTIC_40T');
  const [avoidTolls, setAvoidTolls] = useState(false);
  const [waypointKeys, setWaypointKeys] = useState<PlaceKey[]>([]);
  const [useExactCoords, setUseExactCoords] = useState(false);
  const [originCoordRaw, setOriginCoordRaw] = useState('40.8438, 31.1565'); // Düzce center street
  const [destCoordRaw, setDestCoordRaw] = useState('40.7731, 30.3948'); // Sakarya/Adapazarı street

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<DemoRouteResponse | null>(null);
  const [selectedAltId, setSelectedAltId] = useState<string | null>(null);
  const [tilesReady, setTilesReady] = useState<boolean | null>(null);
  const [valhallaReady, setValhallaReady] = useState<boolean | null>(null);
  const [engineReady, setEngineReady] = useState<boolean | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<GeocodingSuggestion[]>([]);
  const [searchAmbiguous, setSearchAmbiguous] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const suppressSearchRef = useRef(false);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) return;
    if (suppressSearchRef.current) {
      suppressSearchRef.current = false;
      return;
    }
    const ac = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/map-geocoding?q=${encodeURIComponent(q)}&limit=10`, { signal: ac.signal })
        .then(async r => {
          const json = (await r.json()) as { results?: GeocodingSuggestion[]; ambiguous?: boolean; error?: string; message?: string };
          if (!r.ok) {
            throw new Error(json.message || json.error || `HTTP ${r.status}`);
          }
          return json;
        })
        .then(json => {
          if (ac.signal.aborted) return;
          setSearchResults(json.results ?? []);
          setSearchAmbiguous(Boolean(json.ambiguous));
          setSearchError(null);
          setSearchOpen(true);
        })
        .catch(err => {
          if (!ac.signal.aborted) {
            setSearchResults([]);
            setSearchAmbiguous(false);
            setSearchError(err instanceof Error ? err.message : 'Arama servisi kullanılamıyor');
            setSearchOpen(true);
          }
        });
    }, 180);
    return () => {
      clearTimeout(timer);
      ac.abort();
    };
  }, [searchQuery]);

  useEffect(() => {
    const ac = new AbortController();
    const probeTiles = fetch('/api/map-tiles/health', { cache: 'no-store', signal: ac.signal })
      .then(res => res.json() as Promise<{ pmtilesReady?: boolean }>)
      .then(json => Boolean(json.pmtilesReady))
      .catch(() => false);
    const probeValhalla = fetch('/api/map-routing/demo?probe=1', { cache: 'no-store', signal: ac.signal })
      .then(res => res.json() as Promise<{ valhallaReady?: boolean; engineReady?: boolean; coverageReady?: boolean }>)
      .then(json => ({
        valOk: Boolean(json.valhallaReady),
        engOk: Boolean(json.engineReady) && Boolean(json.coverageReady ?? json.engineReady),
      }))
      .catch(() => ({ valOk: false, engOk: false }));

    void Promise.all([probeTiles, probeValhalla]).then(([pmOk, { valOk, engOk }]) => {
      if (ac.signal.aborted) return;
      setTilesReady(pmOk);
      setValhallaReady(valOk);
      setEngineReady(engOk);
      if (!valOk && !pmOk) {
        setData(null);
        setError('PMTiles vektör harita arşivi ve Valhalla yönlendirme servisi bu ortamda kurulu değil (UNAVAILABLE). Sahte veya düz çizgi rota üretilmez.');
        setLoading(false);
      } else if (!valOk) {
        setData(null);
        setError('Valhalla yönlendirme servisi erişilemiyor (UNAVAILABLE). Harita katmanı görüntülenebilir; sahte veya düz çizgi rota üretilmez.');
        setLoading(false);
      } else if (!pmOk) {
        setData(null);
        setError('PMTiles vektör harita arşivi erişilemiyor (UNAVAILABLE). Altlık harita gösterilmez; Valhalla servisi ayrı olarak hazırdır.');
        setLoading(false);
      } else if (!engOk) {
        setData(null);
        setError('Rota motoru veya kapsama meta verisi doğrulanamadı (UNAVAILABLE). Sahte veya düz çizgi rota üretilmez.');
        setLoading(false);
      }
    });
    return () => ac.abort();
  }, []);

  const buildPayload = useCallback(() => {
    const originCoord = useExactCoords ? parseLatLng(originCoordRaw) : null;
    const destCoord = useExactCoords ? parseLatLng(destCoordRaw) : null;
    return {
      originKey,
      destinationKey,
      ...(originCoord ? { originCoord: { ...originCoord, label: 'Başlangıç Noktası' } } : {}),
      ...(destCoord ? { destinationCoord: { ...destCoord, label: 'Varış Noktası' } } : {}),
      waypoints: waypointKeys.map(placeKey => ({ placeKey })),
      vehicleClass,
      avoidTolls,
      avoidFerry: true,
    };
  }, [originKey, destinationKey, useExactCoords, originCoordRaw, destCoordRaw, waypointKeys, vehicleClass, avoidTolls]);

  const fetchRoute = useCallback(async (payload: ReturnType<typeof buildPayload>, signal?: AbortSignal) => {
    const res = await fetch('/api/map-routing/demo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
    const json = (await res.json()) as DemoRouteResponse & { error?: string; message?: string };
    if (!res.ok) {
      throw new Error(json.message || json.error || `HTTP ${res.status}`);
    }
    return json;
  }, []);

  const loadRoute = useCallback(async () => {
    if (valhallaReady !== true || tilesReady !== true || engineReady !== true) {
      setData(null);
      setLoading(false);
      setError(
        tilesReady !== true
          ? 'PMTiles vektör harita arşivi erişilemiyor (UNAVAILABLE). Rota isteği gönderilmedi.'
          : 'Valhalla yönlendirme motoru veya kapsama doğrulaması hazır değil (UNAVAILABLE). Rota isteği gönderilmedi.',
      );
      return;
    }
    setLoading(true);
    setError(null);
    if (useExactCoords && (!parseLatLng(originCoordRaw) || !parseLatLng(destCoordRaw))) {
      setError('Geçerli Türkiye koordinatları girin (enlem, boylam). Örnek: 40.8438, 31.1565');
      setLoading(false);
      return;
    }
    try {
      const json = await fetchRoute(buildPayload());
      setData(json);
      setSelectedAltId(json.alternatives[0]?.providerRouteId ?? null);
    } catch (err) {
      setData(null);
      setError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setLoading(false);
    }
  }, [valhallaReady, tilesReady, engineReady, buildPayload, fetchRoute, useExactCoords, originCoordRaw, destCoordRaw]);

  useEffect(() => {
    // Only request routes when Valhalla, PMTiles basemap, and verified routing engine/coverage are all ready.
    if (valhallaReady !== true || tilesReady !== true || engineReady !== true) return;
    const ac = new AbortController();
    fetchRoute(buildPayload(), ac.signal)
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
    // Initial load & when preset/vehicle/waypoint toggles change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valhallaReady, tilesReady, engineReady, originKey, destinationKey, vehicleClass, avoidTolls, waypointKeys.join(',')]);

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
    const list: FreightOSMapWaypoint[] = [
      {
        id: 'origin',
        label: data.origin.city,
        coord: [data.origin.lng, data.origin.lat],
        kind: 'origin',
        detail: `${data.origin.lat.toFixed(5)}, ${data.origin.lng.toFixed(5)}`,
      },
    ];
    (data.waypoints ?? []).forEach((wp, i) => {
      list.push({
        id: `wp-${i}`,
        label: `${i + 1}. ${wp.city}`,
        coord: [wp.lng, wp.lat],
        kind: 'waypoint',
        detail: `${wp.lat.toFixed(5)}, ${wp.lng.toFixed(5)}`,
      });
    });
    list.push({
      id: 'destination',
      label: data.destination.city,
      coord: [data.destination.lng, data.destination.lat],
      kind: 'destination',
      detail: `${data.destination.lat.toFixed(5)}, ${data.destination.lng.toFixed(5)}`,
    });
    return list;
  }, [data]);

  const presets = useMemo(() => [
    { id: 'corridor', label: 'Koridor', viewport: DUZCE_SAKARYA_PRESETS.corridor },
    { id: 'turkey', label: 'Türkiye (81 İl)', viewport: TURKEY_CITY_PRESETS.turkey },
    { id: 'istanbul', label: 'İstanbul', viewport: TURKEY_CITY_PRESETS.istanbul },
    { id: 'ankara', label: 'Ankara', viewport: TURKEY_CITY_PRESETS.ankara },
    { id: 'izmir', label: 'İzmir', viewport: TURKEY_CITY_PRESETS.izmir },
    { id: 'bursa', label: 'Bursa', viewport: TURKEY_CITY_PRESETS.bursa },
    { id: 'antalya', label: 'Antalya', viewport: TURKEY_CITY_PRESETS.antalya },
    { id: 'duzce3d', label: 'Düzce 3D', viewport: DUZCE_SAKARYA_PRESETS.duzce3d },
    { id: 'sakarya3d', label: 'Sakarya 3D', viewport: DUZCE_SAKARYA_PRESETS.sakarya3d },
  ], []);

  return (
    <main style={{ minHeight: '100vh', background: '#0b1115', color: '#e6edf2', padding: '18px clamp(12px, 3vw, 28px)' }}>
      <div style={{ maxWidth: 1380, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <header style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 64 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12, opacity: 0.8 }}>
              <Link href="/app/routes" style={{ color: '#34d399', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <ArrowLeft size={14} aria-hidden="true" />
                ZARVEKT Çalışma Alanı
              </Link>
              <span>·</span>
              <span>Gerçek Harita &amp; Kamyon Rota Simülasyonu</span>
            </div>
            <h1 style={{ margin: 0, fontSize: 'clamp(1.25rem, 2.2vw, 1.7rem)', fontWeight: 700 }}>
              Türkiye Geneli (81 İl) · Gerçek OSM Vektör Harita &amp; Valhalla 3.9.3
            </h1>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <span className={`fos-map-pill ${tilesReady ? 'is-live' : tilesReady === false ? 'is-warning' : 'is-info'}`}>
              {tilesReady ? <CheckCircle2 size={13} aria-hidden="true" /> : <AlertTriangle size={13} aria-hidden="true" />}
              PMTiles: {tilesReady ? 'HAZIR' : tilesReady === false ? 'UNAVAILABLE' : '…'}
            </span>
            <span className={`fos-map-pill ${valhallaReady ? 'is-live' : valhallaReady === false ? 'is-warning' : 'is-info'}`}>
              {valhallaReady ? <CheckCircle2 size={13} aria-hidden="true" /> : <AlertTriangle size={13} aria-hidden="true" />}
              Valhalla 3.9.3: {valhallaReady ? 'HAZIR' : valhallaReady === false ? 'UNAVAILABLE' : '…'}
            </span>
            <span className="fos-map-pill is-warning">
              <ShieldAlert size={13} aria-hidden="true" />
              İzole Demo · Canlı GPS / Şirket Verisi Değildir
            </span>
          </div>
        </header>

        {/* Route Controls */}
        <section
          aria-label="Rota parametreleri"
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            padding: 12,
            minHeight: 128,
            borderRadius: 8,
            background: '#111a20',
            border: '1px solid rgba(148,163,184,0.22)',
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
            <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              <span style={{ opacity: 0.78 }}>Adres / Sokak / POI / İl Arama (OSM FTS5)</span>
              <input
                type="search"
                value={searchQuery}
                onChange={e => {
                  const val = e.target.value;
                  setSearchQuery(val);
                  if (!val.trim()) {
                    setSearchResults([]);
                    setSearchAmbiguous(false);
                    setSearchError(null);
                    setSearchOpen(false);
                  }
                }}
                onFocus={() => (searchResults.length > 0 || searchError) && setSearchOpen(true)}
                onKeyDown={e => {
                  if (e.key === 'Escape') {
                    setSearchOpen(false);
                  }
                }}
                placeholder="Örn: İstiklal, OSB, Diyarbakır, Bursa..."
                aria-label="Adres, sokak, POI veya il ara"
                data-testid="map-place-search"
                style={{ padding: '6px 10px', borderRadius: 6, background: '#0b1115', color: '#e6edf2', border: '1px solid rgba(114,228,177,0.35)', width: 210 }}
              />
              {searchOpen && (searchResults.length > 0 || searchError) && (
                <div
                  role="listbox"
                  data-testid="map-search-results"
                  style={{
                    position: 'absolute',
                    top: '100%',
                    left: 0,
                    zIndex: 40,
                    width: 320,
                    marginTop: 4,
                    background: '#141b1f',
                    border: '1px solid rgba(240,242,241,0.18)',
                    borderRadius: 6,
                    maxHeight: 260,
                    overflowY: 'auto',
                  }}
                >
                  {searchError && (
                    <div role="alert" style={{ padding: '8px 10px', fontSize: 12, color: '#fca5a5' }}>
                      {searchError}
                    </div>
                  )}
                  {searchAmbiguous && (
                    <div style={{ padding: '6px 10px', fontSize: 11, color: '#fcd34d', borderBottom: '1px solid rgba(240,242,241,0.08)' }}>
                      Birden fazla eşleşen konum bulundu — il/ilçe bilgisini doğrulayın.
                    </div>
                  )}
                  {searchResults.map(item => (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={false}
                      title={item.precision ? `Hassasiyet: ${item.precision}` : undefined}
                      onClick={() => {
                        suppressSearchRef.current = true;
                        setUseExactCoords(true);
                        setDestCoordRaw(`${item.lat.toFixed(5)}, ${item.lng.toFixed(5)}`);
                        setSearchQuery(item.label);
                        setSearchResults([]);
                        setSearchOpen(false);
                      }}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: 8,
                        width: '100%',
                        padding: '8px 10px',
                        background: 'transparent',
                        color: '#f0f2f1',
                        border: 0,
                        borderBottom: '1px solid rgba(240,242,241,0.06)',
                        cursor: 'pointer',
                        fontSize: 12,
                        textAlign: 'left',
                      }}
                    >
                      <span>{item.label}</span>
                      <span style={{ opacity: 0.65, whiteSpace: 'nowrap' }}>
                        {item.kind ? KIND_LABEL[item.kind] : 'Konum'} · {item.countryCode}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              <span style={{ opacity: 0.78 }}>Başlangıç</span>
              <select
                value={originKey}
                disabled={useExactCoords}
                onChange={e => setOriginKey(e.target.value as PlaceKey)}
                style={{ padding: '6px 10px', borderRadius: 6, background: '#0b1115', color: '#e6edf2', border: '1px solid rgba(148,163,184,0.35)' }}
              >
                {PLACES.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
              </select>
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              <span style={{ opacity: 0.78 }}>Varış</span>
              <select
                value={destinationKey}
                disabled={useExactCoords}
                onChange={e => setDestinationKey(e.target.value as PlaceKey)}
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
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, paddingBottom: 7, cursor: 'pointer' }}>
              <input type="checkbox" checked={useExactCoords} onChange={e => setUseExactCoords(e.target.checked)} data-testid="toggle-exact-coords" />
              <span>Tam koordinat (lat, lng)</span>
            </label>
            <button
              type="button"
              disabled={waypointKeys.length >= 3}
              onClick={() => setWaypointKeys(prev => [...prev, prev.includes('hendek') ? 'golyaka' : 'hendek'])}
              className="fos-map-chip"
              data-testid="add-waypoint-btn"
            >
              <Plus size={13} aria-hidden="true" />
              Ara durak ekle ({waypointKeys.length}/3)
            </button>
            <button
              type="button"
              onClick={() => void loadRoute()}
              disabled={loading || valhallaReady !== true || tilesReady !== true || engineReady !== true || (!useExactCoords && originKey === destinationKey && waypointKeys.length === 0)}
              className="fos-map-chip is-active"
              style={{ padding: '7px 14px', minWidth: 168, justifyContent: 'center', whiteSpace: 'nowrap' }}
              data-testid="recalculate-route-btn"
            >
              <Route size={14} aria-hidden="true" />
              {valhallaReady === false ? 'Valhalla: UNAVAILABLE' : tilesReady === false || engineReady === false ? 'Harita/Kapsama: UNAVAILABLE' : loading ? 'Valhalla hesaplıyor…' : 'Rotayı hesapla'}
            </button>
          </div>

          {useExactCoords && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, fontSize: 12 }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ opacity: 0.78 }}><MapPin size={12} aria-hidden="true" /> Başlangıç (enlem, boylam)</span>
                <input
                  value={originCoordRaw}
                  onChange={e => setOriginCoordRaw(e.target.value)}
                  placeholder="40.8438, 31.1565"
                  style={{ padding: '6px 10px', borderRadius: 6, background: '#0b1115', color: '#e6edf2', border: '1px solid rgba(148,163,184,0.35)', width: 200 }}
                  data-testid="origin-coord-input"
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ opacity: 0.78 }}><MapPin size={12} aria-hidden="true" /> Varış (enlem, boylam)</span>
                <input
                  value={destCoordRaw}
                  onChange={e => setDestCoordRaw(e.target.value)}
                  placeholder="40.7731, 30.3948"
                  style={{ padding: '6px 10px', borderRadius: 6, background: '#0b1115', color: '#e6edf2', border: '1px solid rgba(148,163,184,0.35)', width: 200 }}
                  data-testid="dest-coord-input"
                />
              </label>
            </div>
          )}

          {waypointKeys.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontSize: 12 }}>
              <span style={{ opacity: 0.75 }}>Ara duraklar:</span>
              {waypointKeys.map((wk, idx) => (
                <div key={`${wk}-${idx}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <select
                    aria-label={`Ara durak ${idx + 1}`}
                    value={wk}
                    onChange={e => {
                      const next = [...waypointKeys];
                      next[idx] = e.target.value as PlaceKey;
                      setWaypointKeys(next);
                    }}
                    style={{ padding: '4px 8px', borderRadius: 6, background: '#0b1115', color: '#e6edf2', border: '1px solid rgba(148,163,184,0.35)' }}
                  >
                    {PLACES.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
                  </select>
                  <button
                    type="button"
                    className="fos-map-chip"
                    aria-label={`Ara durak ${idx + 1} kaldır`}
                    onClick={() => setWaypointKeys(prev => prev.filter((_, i) => i !== idx))}
                  >
                    <Trash2 size={12} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}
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

        {/* Main Interactive Map (reserved stable dimensions for CLS <= 0.02) */}
        <div style={{ minHeight: 756, width: '100%', contain: 'layout' }}>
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
          ariaLabel="Türkiye gerçek dünya 3D harita ve simüle edilmiş kamyon oynatma ekranı"
        />
        </div>

        {/* Reserved container for route alternatives & segments to prevent layout shift */}
        <div style={{ minHeight: 240 }} aria-busy={loading}>
        {/* Synchronized Route Alternatives & Road Segments */}
        {!data && loading && !error && (
          <div style={{ minHeight: 220, background: '#111a20', border: '1px solid rgba(148,163,184,0.16)', borderRadius: 8, padding: 14, color: '#94a3b8', fontSize: 13 }}>
            Rota alternatifleri ve yol segmentleri hazırlanıyor…
          </div>
        )}
        {data && selectedAlt && (
          <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 14 }}>
            <div style={{ background: '#111a20', border: '1px solid rgba(148,163,184,0.22)', borderRadius: 8, padding: 14 }}>
              <h2 style={{ margin: '0 0 10px', fontSize: 15, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Truck size={15} aria-hidden="true" />
                Valhalla Alternatif Rotaları ({data.alternatives.length})
              </h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {data.alternatives.map((alt, idx) => {
                  const active = alt.providerRouteId === selectedAlt.providerRouteId;
                  return (
                    <button
                      key={alt.providerRouteId}
                      type="button"
                      onClick={() => setSelectedAltId(alt.providerRouteId)}
                      aria-pressed={active}
                      data-testid={`alt-option-${idx}`}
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
                {selectedAlt.segments.slice(0, 25).map(seg => (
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
      </div>
    </main>
  );
}
