'use client';

import 'maplibre-gl/dist/maplibre-gl.css';
import './FreightOSMap.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Map as GlMap, Marker as GlMarker, GeoJSONSource } from 'maplibre-gl';
import {
  AlertTriangle,
  Box,
  Compass,
  Crosshair,
  Layers,
  Maximize2,
  Minimize2,
  Moon,
  Mountain,
  Pause,
  Play,
  RotateCcw,
  Sun,
  Truck,
} from 'lucide-react';
import {
  apply3DBuildingsInPlace,
  applyMapThemeInPlace,
  buildFreightOSMapStyle,
} from './freightos-map-style';
import {
  isValidLngLat,
  MAP_CONFIG,
  validateContinuousLineCoords,
  type LngLat,
  type MapCameraMode,
  type MapHealthInfo,
  type MapTheme,
  type MapViewportPreset,
} from './map-config';
import {
  createPlaybackIndex,
  joinContinuousLegs,
  samplePlayback,
  type PlaybackSample,
} from './truck-playback';
import type { Truck3DLayerController } from './truck-3d-layer';

export interface FreightOSMapLeg {
  geometry: ReadonlyArray<readonly [number, number]>;
  isLoaded?: boolean;
  label?: string;
}

export interface FreightOSMapRoute {
  alternativeId: string;
  label?: string;
  distanceKm?: number;
  drivingMinutes?: number;
  legs: readonly FreightOSMapLeg[];
}

export interface FreightOSMapWaypoint {
  id: string;
  label: string;
  coord: LngLat;
  kind?: 'origin' | 'destination' | 'waypoint' | 'vehicle' | 'rest_recommended' | 'rest_alternative' | 'fuel_recommended' | 'fuel_alternative';
  detail?: string;
}

export interface FreightOSMapWeatherPoint {
  lat: number;
  lng: number;
  label?: string;
  temperatureC: string | null;
  windSpeedKmh: string | null;
  roadRiskLevel: string | null;
  provider: string;
}

export interface FreightOSMapTrafficBadge {
  trafficIndex: number | null;
  trafficIndexAnadolu: number | null;
  trafficIndexAvrupa: number | null;
  activeClosureCount: number;
  sourceLabel?: string;
}

interface TollOverlayAsset {
  t: 'bridge' | 'plaza';
  name: string;
  corridor: string;
  op: string;
  lng: number;
  lat: number;
}

interface TollOverlayPayload {
  datasetId: string;
  attribution: string;
  bridges: TollOverlayAsset[];
  plazas: TollOverlayAsset[];
}

const RISK_COLORS: Record<string, string> = {
  SEVERE: '#b42318',
  HIGH: '#c2410c',
  MODERATE: '#b45309',
  LOW: '#15803d',
  UNAVAILABLE: '#64748b',
};

const SPEED_OPTIONS = [0.5, 1, 2, 5, 10, 20] as const;

let pmtilesProtocolRegistered = false;
async function ensurePmtilesProtocol(maplibre: typeof import('maplibre-gl')) {
  if (pmtilesProtocolRegistered) return;
  const { Protocol } = await import('pmtiles');
  const protocol = new Protocol();
  maplibre.addProtocol('pmtiles', protocol.tile);
  pmtilesProtocolRegistered = true;
}

export interface FreightOSMapProps {
  /** Routes using canonical `[lng, lat]` coordinate arrays. */
  routes?: readonly FreightOSMapRoute[];
  /** Currently active alternative ID. */
  selectedAlternativeId?: string | null;
  /** Callback when a user clicks an alternative route line on the map. */
  onSelectAlternative?: (alternativeId: string) => void;
  /** Waypoints, origin/destination pins, or real active vehicle positions. */
  waypoints?: readonly FreightOSMapWaypoint[];
  /** Blocked road segments `[lng, lat][]`. */
  blocked?: ReadonlyArray<ReadonlyArray<readonly [number, number]>>;
  /** Optional weather sample points. */
  weatherPoints?: readonly FreightOSMapWeatherPoint[];
  /** Optional verified traffic index badge. */
  trafficBadge?: FreightOSMapTrafficBadge | null;
  /** Initial camera theme. Syncs with user toggle. */
  initialTheme?: MapTheme;
  /** Initial 2D/3D camera mode. */
  initialMode?: MapCameraMode;
  /** Optional initial viewport override. */
  initialPreset?: MapViewportPreset;
  /** Optional quick camera presets shown in toolbar. */
  presets?: ReadonlyArray<{ id: string; label: string; viewport: MapViewportPreset }>;
  /** Fixed CSS height (ignored in fullscreen). */
  height?: number | string;
  /** Show toll bridges & plazas overlay from `/turkey-toll-assets.json`. */
  showTollAssets?: boolean;
  /** Show compact toolbar (disable for tiny preview cards). */
  compact?: boolean;
  /** Show explicit demo / simulated / recorded provenance badge on map. Reserve `'live'` strictly for fresh live telemetry. */
  statusBadge?: { tone: 'info' | 'warning' | 'live' | 'error'; text: string };
  /** Enable playable truck simulation along the selected route geometry. */
  playback?: {
    enabled: boolean;
    totalDistanceKm: number;
    drivingMinutes?: number;
    autoPlay?: boolean;
    label?: string;
    onProgressChange?: (sample: PlaybackSample) => void;
  };
  /** Accessible label for the map region. */
  ariaLabel?: string;
  /** Locale code (`tr` | `en` | `de`). */
  locale?: 'tr' | 'en' | 'de';
  /** Test ID hook for Playwright. */
  testId?: string;
}

const COPY = {
  tr: {
    mode2d: '2D',
    mode3d: '3D',
    buildings: '3D Binalar',
    terrain: 'Arazi DEM',
    terrainUnavailable: 'Yerel DEM arazi verisi yapılandırılmadı (ücretsiz dış sunuculara sessiz çağrı yapılmaz).',
    tolls: 'Köprü & Gişe',
    weather: 'Hava & Risk',
    fitRoute: 'Rotaya odakla',
    fullscreen: 'Tam ekran',
    exitFullscreen: 'Tam ekrandan çık',
    dark: 'Koyu',
    light: 'Açık',
    resetNorth: 'Kuzeyi hizala',
    play: 'Oynat',
    pause: 'Duraklat',
    reset: 'Sıfırla',
    follow: 'Kamerayı takip et',
    speed: 'Hız',
    simBadge: 'SİMÜLE EDİLMİŞ OYNATMA · Canlı GPS değildir',
    heightNote: 'Bina yükseklikleri OSM height/levels etiketlerinden alınır; etiketsiz binalar tahmini yükseklikle gösterilir.',
    tilesUnavailable: 'Vektör harita arşivi yüklenemedi',
    tilesUnavailableDesc: 'Yerel PMTiles arşivi bulunamadı veya Range servisi yanıt vermedi. Sentetik harita ikamesi yapılmamaktadır.',
    noRouteGeom: 'Doğrulanmış rota geometrisi yok (UNAVAILABLE)',
    noRouteGeomDesc: 'Düz çizgi / kuş uçuşu rota asla çizilmez.',
    completed: 'Kat edilen',
    remaining: 'Kalan',
    heading: 'Yön',
    position: 'Konum [Boylam, Enlem]',
    progress: 'İlerleme',
    zoom: 'Zoom',
    pitch: 'Eğim',
  },
  en: {
    mode2d: '2D',
    mode3d: '3D',
    buildings: '3D Buildings',
    terrain: 'Terrain DEM',
    terrainUnavailable: 'Local DEM terrain dataset is not configured (no silent calls to public servers).',
    tolls: 'Bridges & Tolls',
    weather: 'Weather & Risk',
    fitRoute: 'Frame route',
    fullscreen: 'Fullscreen',
    exitFullscreen: 'Exit fullscreen',
    dark: 'Dark',
    light: 'Light',
    resetNorth: 'Reset north',
    play: 'Play',
    pause: 'Pause',
    reset: 'Reset',
    follow: 'Follow camera',
    speed: 'Speed',
    simBadge: 'SIMULATED PLAYBACK · Not live GPS',
    heightNote: 'Building heights use OSM height/levels where mapped; unmapped footprints show estimated default extrusion.',
    tilesUnavailable: 'Vector tile archive unavailable',
    tilesUnavailableDesc: 'Local PMTiles archive missing or Range server unreachable. No synthetic basemap substitution is used.',
    noRouteGeom: 'Verified route geometry unavailable',
    noRouteGeomDesc: 'Straight-line paths are never rendered as road routes.',
    completed: 'Completed',
    remaining: 'Remaining',
    heading: 'Heading',
    position: 'Position [Lng, Lat]',
    progress: 'Progress',
    zoom: 'Zoom',
    pitch: 'Pitch',
  },
  de: {
    mode2d: '2D',
    mode3d: '3D',
    buildings: '3D-Gebäude',
    terrain: 'Gelände DEM',
    terrainUnavailable: 'Lokales DEM-Geländemodell nicht konfiguriert.',
    tolls: 'Brücken & Maut',
    weather: 'Wetter & Risiko',
    fitRoute: 'Route einpassen',
    fullscreen: 'Vollbild',
    exitFullscreen: 'Vollbild beenden',
    dark: 'Dunkel',
    light: 'Hell',
    resetNorth: 'Norden ausrichten',
    play: 'Abspielen',
    pause: 'Pause',
    reset: 'Zurücksetzen',
    follow: 'Kamera folgen',
    speed: 'Tempo',
    simBadge: 'SIMULIERTE WIEDERGABE · Kein Live-GPS',
    heightNote: 'Gebäudehöhen aus OSM height/levels; fehlende Werte als geschätzte Standardhöhe.',
    tilesUnavailable: 'Vektor-Kachelarchiv nicht verfügbar',
    tilesUnavailableDesc: 'Lokales PMTiles-Archiv nicht erreichbar. Keine synthetische Ersatzkarte.',
    noRouteGeom: 'Keine verifizierte Routengeometrie',
    noRouteGeomDesc: 'Luftlinien werden niemals als Straßenroute gezeichnet.',
    completed: 'Gefahren',
    remaining: 'Verbleibend',
    heading: 'Kurs',
    position: 'Position [Länge, Breite]',
    progress: 'Fortschritt',
    zoom: 'Zoom',
    pitch: 'Neigung',
  },
} as const;

export function FreightOSMap({
  routes = [],
  selectedAlternativeId = null,
  onSelectAlternative,
  waypoints = [],
  blocked = [],
  weatherPoints,
  trafficBadge,
  initialTheme = 'dark',
  initialMode = '2d',
  initialPreset,
  presets,
  height = 460,
  showTollAssets = false,
  compact = false,
  statusBadge,
  playback,
  ariaLabel,
  locale = 'tr',
  testId = 'freightos-map',
}: FreightOSMapProps) {
  const t = COPY[locale];
  const containerRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<GlMap | null>(null);
  const maplibreRef = useRef<typeof import('maplibre-gl') | null>(null);
  const markersRef = useRef<GlMarker[]>([]);
  const truckMarkerRef = useRef<GlMarker | null>(null);
  const truck3DRef = useRef<Truck3DLayerController | null>(null);
  const onSelectRef = useRef(onSelectAlternative);
  useEffect(() => { onSelectRef.current = onSelectAlternative; }, [onSelectAlternative]);
  const followRef = useRef(true);

  const [theme, setTheme] = useState<MapTheme>(initialTheme);
  const [mode, setMode] = useState<MapCameraMode>(initialMode);
  const [show3DBuildings, setShow3DBuildings] = useState(true);
  const [tollsVisible, setTollsVisible] = useState(showTollAssets);
  const [weatherVisible, setWeatherVisible] = useState(Boolean(weatherPoints?.length));
  const [terrainNotice, setTerrainNotice] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [tileError, setTileError] = useState(false);
  const [webglError, setWebglError] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const [health, setHealth] = useState<MapHealthInfo | null>(null);
  const [tollData, setTollData] = useState<TollOverlayPayload | null>(null);
  const [mapInitCount, setMapInitCount] = useState(0);
  const [camHud, setCamHud] = useState<{ zoom: number; pitch: number; bearing: number }>({
    zoom: initialPreset?.zoom ?? MAP_CONFIG.defaultZoom,
    pitch: initialPreset?.pitch ?? (initialMode === '3d' ? MAP_CONFIG.pitch3D : 0),
    bearing: initialPreset?.bearing ?? 0,
  });

  // Playback state keyed by selected route so switching routes resets cleanly without cascading effects
  const [isPlaying, setIsPlaying] = useState(Boolean(playback?.autoPlay));
  const [speed, setSpeed] = useState<number>(5);
  const [followCamera, setFollowCamera] = useState(true);
  const [playbackState, setPlaybackState] = useState<{ routeKey: string; value: number }>({ routeKey: '', value: 0 });
  const progressRef = useRef(0);
  const cameraLockUntilRef = useRef(0);

  const selectedRoute = useMemo(() => {
    if (!routes.length) return null;
    return routes.find(r => r.alternativeId === selectedAlternativeId) ?? routes[0] ?? null;
  }, [routes, selectedAlternativeId]);

  const selectedRouteKey = selectedRoute?.alternativeId ?? '';
  const progress = playbackState.routeKey === selectedRouteKey ? playbackState.value : 0;
  const setProgress = useCallback((value: number) => {
    setPlaybackState({ routeKey: selectedRouteKey, value });
  }, [selectedRouteKey]);

  useEffect(() => {
    progressRef.current = progress;
  }, [progress]);

  useEffect(() => {
    followRef.current = followCamera;
  }, [followCamera]);

  const activeRouteCoords = useMemo<LngLat[]>(() => {
    // Strict continuity: reject malformed legs or disconnected legs instead of fabricating straight jumps.
    return joinContinuousLegs(selectedRoute?.legs) ?? [];
  }, [selectedRoute]);

  const playbackEnabled = Boolean(playback?.enabled);
  const playbackTotalDistanceKm = playback?.totalDistanceKm ?? 0;
  const selectedDistanceKm = selectedRoute?.distanceKm ?? 0;
  const playbackIndex = useMemo(() => {
    if (!playbackEnabled || activeRouteCoords.length < 2) return null;
    const distKm = playbackTotalDistanceKm > 0 ? playbackTotalDistanceKm : selectedDistanceKm;
    if (distKm <= 0) return null;
    return createPlaybackIndex(activeRouteCoords, distKm);
  }, [playbackEnabled, playbackTotalDistanceKm, activeRouteCoords, selectedDistanceKm]);

  const playbackSample = useMemo<PlaybackSample | null>(() => {
    if (!playbackIndex) return null;
    return samplePlayback(playbackIndex, progress);
  }, [playbackIndex, progress]);

  // Keep a ref for live playback progress callback
  const onProgressCallback = playback?.onProgressChange;
  const onProgressRef = useRef(onProgressCallback);
  useEffect(() => {
    onProgressRef.current = onProgressCallback;
  }, [onProgressCallback]);
  useEffect(() => {
    if (playbackSample) onProgressRef.current?.(playbackSample);
  }, [playbackSample]);

  // Probe PMTiles health endpoint (and re-probe on explicit user retry)
  useEffect(() => {
    const ac = new AbortController();
    fetch(MAP_CONFIG.healthUrl, { cache: 'no-store', signal: ac.signal })
      .then(async res => {
        const json = (await res.json()) as MapHealthInfo;
        if (!ac.signal.aborted) {
          setHealth(json);
          setTileError(!json.pmtilesReady);
        }
      })
      .catch(() => {
        if (!ac.signal.aborted) {
          setHealth({ status: 'unavailable', pmtilesReady: false });
          setTileError(true);
        }
      });
    return () => ac.abort();
  }, [retryNonce]);

  // Optional toll overlay fetch
  useEffect(() => {
    if (!tollsVisible || tollData) return;
    const ac = new AbortController();
    fetch('/turkey-toll-assets.json', { signal: ac.signal })
      .then(async res => {
        if (!res.ok) return;
        const payload = (await res.json()) as TollOverlayPayload;
        if (!ac.signal.aborted) setTollData(payload);
      })
      .catch(() => {
        // Optional overlay only
      });
    return () => ac.abort();
  }, [tollsVisible, tollData]);

  // Helper: add/refresh dynamic overlay sources & layers on top of the vector basemap
  const installOverlayLayers = useCallback((map: GlMap) => {
    if (!map.getSource('fos-alt-routes')) {
      map.addSource('fos-alt-routes', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({
        id: 'fos-alt-routes-line',
        type: 'line',
        source: 'fos-alt-routes',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#64748b',
          'line-width': ['interpolate', ['linear'], ['zoom'], 6, 3, 14, 5.5],
          'line-opacity': 0.72,
          'line-dasharray': [2, 1.5],
        },
      });
    }

    if (!map.getSource('fos-active-route')) {
      map.addSource('fos-active-route', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({
        id: 'fos-active-route-casing',
        type: 'line',
        source: 'fos-active-route',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#063d2d',
          'line-width': ['interpolate', ['linear'], ['zoom'], 6, 6.5, 14, 11],
          'line-opacity': 0.9,
        },
      });
      map.addLayer({
        id: 'fos-active-route-loaded',
        type: 'line',
        source: 'fos-active-route',
        filter: ['!=', ['get', 'empty'], true],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#0b7a58',
          'line-width': ['interpolate', ['linear'], ['zoom'], 6, 4.2, 14, 7.5],
        },
      });
      map.addLayer({
        id: 'fos-active-route-empty',
        type: 'line',
        source: 'fos-active-route',
        filter: ['==', ['get', 'empty'], true],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#38bdf8',
          'line-width': ['interpolate', ['linear'], ['zoom'], 6, 4, 14, 7],
          'line-dasharray': [2.2, 1.6],
        },
      });
    }

    if (!map.getSource('fos-playback-completed')) {
      map.addSource('fos-playback-completed', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({
        id: 'fos-playback-completed-line',
        type: 'line',
        source: 'fos-playback-completed',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#10b981',
          'line-width': ['interpolate', ['linear'], ['zoom'], 6, 5, 14, 8.5],
        },
      });
    }

    if (!map.getSource('fos-playback-remaining')) {
      map.addSource('fos-playback-remaining', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({
        id: 'fos-playback-remaining-line',
        type: 'line',
        source: 'fos-playback-remaining',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#2563eb',
          'line-width': ['interpolate', ['linear'], ['zoom'], 6, 4.2, 14, 7.2],
          'line-opacity': 0.9,
        },
      });
    }

    if (!map.getSource('fos-blocked')) {
      map.addSource('fos-blocked', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({
        id: 'fos-blocked-line',
        type: 'line',
        source: 'fos-blocked',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#dc2626', 'line-width': 7 },
      });
    }

    if (!map.getSource('fos-tolls')) {
      map.addSource('fos-tolls', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({
        id: 'fos-toll-plazas',
        type: 'circle',
        source: 'fos-tolls',
        filter: ['==', ['get', 't'], 'plaza'],
        minzoom: 6,
        paint: {
          'circle-radius': 4,
          'circle-color': '#475569',
          'circle-stroke-width': 1.2,
          'circle-stroke-color': '#ffffff',
        },
      });
      map.addLayer({
        id: 'fos-toll-bridges',
        type: 'circle',
        source: 'fos-tolls',
        filter: ['==', ['get', 't'], 'bridge'],
        paint: {
          'circle-radius': 6,
          'circle-color': '#d97706',
          'circle-stroke-width': 1.5,
          'circle-stroke-color': '#ffffff',
        },
      });
    }

    if (!map.getSource('fos-weather')) {
      map.addSource('fos-weather', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({
        id: 'fos-weather-circles',
        type: 'circle',
        source: 'fos-weather',
        paint: {
          'circle-radius': 7,
          'circle-color': ['get', 'color'],
          'circle-opacity': 0.88,
          'circle-stroke-width': 2,
          'circle-stroke-color': '#ffffff',
        },
      });
    }
  }, []);

  // Push GeoJSON data into overlay layers
  const syncOverlayData = useCallback((map: GlMap) => {
    const altSource = map.getSource('fos-alt-routes') as GeoJSONSource | undefined;
    const activeSource = map.getSource('fos-active-route') as GeoJSONSource | undefined;
    const completedSource = map.getSource('fos-playback-completed') as GeoJSONSource | undefined;
    const remainingSource = map.getSource('fos-playback-remaining') as GeoJSONSource | undefined;
    const blockedSource = map.getSource('fos-blocked') as GeoJSONSource | undefined;
    const tollsSource = map.getSource('fos-tolls') as GeoJSONSource | undefined;
    const wxSource = map.getSource('fos-weather') as GeoJSONSource | undefined;

    if (altSource) {
      const altFeatures = routes
        .filter(r => r.alternativeId !== selectedRoute?.alternativeId)
        .flatMap(r =>
          r.legs.flatMap(leg => {
            const coords = validateContinuousLineCoords(leg.geometry);
            if (!coords) return [];
            return [{
              type: 'Feature' as const,
              properties: { alternativeId: r.alternativeId, label: r.label ?? r.alternativeId },
              geometry: { type: 'LineString' as const, coordinates: coords },
            }];
          }),
        );
      altSource.setData({ type: 'FeatureCollection', features: altFeatures });
    }

    if (activeSource) {
      const activeFeatures = (selectedRoute && !playbackSample)
        ? selectedRoute.legs.flatMap(leg => {
            const coords = validateContinuousLineCoords(leg.geometry);
            if (!coords) return [];
            return [{
              type: 'Feature' as const,
              properties: { empty: leg.isLoaded === false, label: leg.label ?? '' },
              geometry: { type: 'LineString' as const, coordinates: coords },
            }];
          })
        : [];
      activeSource.setData({ type: 'FeatureCollection', features: activeFeatures });
    }

    if (completedSource && remainingSource) {
      if (playbackSample) {
        completedSource.setData({
          type: 'FeatureCollection',
          features: playbackSample.completedCoords.length >= 2
            ? [{
                type: 'Feature',
                properties: {},
                geometry: { type: 'LineString', coordinates: playbackSample.completedCoords },
              }]
            : [],
        });
        remainingSource.setData({
          type: 'FeatureCollection',
          features: playbackSample.remainingCoords.length >= 2
            ? [{
                type: 'Feature',
                properties: {},
                geometry: { type: 'LineString', coordinates: playbackSample.remainingCoords },
              }]
            : [],
        });
      } else {
        completedSource.setData({ type: 'FeatureCollection', features: [] });
        remainingSource.setData({ type: 'FeatureCollection', features: [] });
      }
    }

    if (blockedSource) {
      blockedSource.setData({
        type: 'FeatureCollection',
        features: blocked
          .map(seg => validateContinuousLineCoords(seg))
          .filter((c): c is LngLat[] => c !== null)
          .map(coordinates => ({
            type: 'Feature' as const,
            properties: {},
            geometry: { type: 'LineString' as const, coordinates },
          })),
      });
    }

    if (tollsSource) {
      const features = (tollsVisible && tollData)
        ? [...tollData.bridges, ...tollData.plazas]
            .filter(a => isValidLngLat([a.lng, a.lat]))
            .map(a => ({
              type: 'Feature' as const,
              properties: { t: a.t, name: a.name, op: a.op, corridor: a.corridor },
              geometry: { type: 'Point' as const, coordinates: [a.lng, a.lat] as LngLat },
            }))
        : [];
      tollsSource.setData({ type: 'FeatureCollection', features });
    }

    if (wxSource) {
      const features = (weatherVisible && weatherPoints)
        ? weatherPoints
            .filter(w => isValidLngLat([w.lng, w.lat]))
            .map(w => ({
              type: 'Feature' as const,
              properties: {
                label: w.label ?? `${w.lat.toFixed(2)}, ${w.lng.toFixed(2)}`,
                temp: w.temperatureC ?? '—',
                wind: w.windSpeedKmh ?? '—',
                risk: w.roadRiskLevel ?? 'UNAVAILABLE',
                color: RISK_COLORS[w.roadRiskLevel ?? 'UNAVAILABLE'] ?? '#64748b',
                provider: w.provider,
              },
              geometry: { type: 'Point' as const, coordinates: [w.lng, w.lat] as LngLat },
            }))
        : [];
      wxSource.setData({ type: 'FeatureCollection', features });
    }
  }, [routes, selectedRoute, playbackSample, blocked, tollsVisible, tollData, weatherVisible, weatherPoints]);

  const fitToData = useCallback((duration = 650) => {
    const map = mapRef.current;
    const maplibre = maplibreRef.current;
    if (!map || !maplibre) return;

    const bounds = new maplibre.LngLatBounds();
    let hasPoint = false;

    for (const r of routes) {
      for (const leg of r.legs) {
        const coords = validateContinuousLineCoords(leg.geometry);
        if (!coords) continue;
        for (const pt of coords) {
          bounds.extend(pt);
          hasPoint = true;
        }
      }
    }
    for (const wp of waypoints) {
      if (isValidLngLat(wp.coord)) {
        bounds.extend(wp.coord);
        hasPoint = true;
      }
    }

    if (hasPoint && !bounds.isEmpty()) {
      map.fitBounds(bounds, { padding: compact ? 28 : 54, maxZoom: 14.5, duration });
    }
  }, [routes, waypoints, compact]);

  // Initialize MapLibre instance ONLY after health check confirms PMTiles archive is ready
  // (avoids spurious 404 console errors on environments without local vector archives).
  const canInitMap = health?.pmtilesReady === true;
  useEffect(() => {
    if (!canInitMap) return;
    let closed = false;
    let resizeObserver: ResizeObserver | null = null;
    const host = hostRef.current;
    if (!host) return;

    // Preflight WebGL availability so missing WebGL never renders blank route overlays or uncaught exceptions.
    try {
      const probeCanvas = document.createElement('canvas');
      const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
      if (!gl) {
        queueMicrotask(() => {
          if (!closed) {
            setWebglError(true);
            setTileError(true);
          }
        });
        return;
      }
    } catch {
      queueMicrotask(() => {
        if (!closed) {
          setWebglError(true);
          setTileError(true);
        }
      });
      return;
    }

    void import('maplibre-gl').then(async maplibre => {
      if (closed || !host) return;
      maplibreRef.current = maplibre;
      await ensurePmtilesProtocol(maplibre);
      if (closed || !host) return;

      const style = buildFreightOSMapStyle({
        pmtilesUrl: health?.tilesUrl ?? MAP_CONFIG.defaultPmtilesUrl,
        theme: initialTheme,
        show3DBuildings: true,
        terrainUrl: MAP_CONFIG.terrainTilesUrl,
      });

      const startCenter = initialPreset?.center ?? MAP_CONFIG.defaultCenter;
      const startZoom = initialPreset?.zoom ?? MAP_CONFIG.defaultZoom;
      const startPitch = initialPreset?.pitch ?? (initialMode === '3d' ? MAP_CONFIG.pitch3D : MAP_CONFIG.pitch2D);
      const startBearing = initialPreset?.bearing ?? 0;

      const map = new maplibre.Map({
        container: host,
        style,
        center: startCenter,
        zoom: startZoom,
        pitch: startPitch,
        bearing: startBearing,
        minZoom: MAP_CONFIG.minZoom,
        maxZoom: MAP_CONFIG.maxZoom,
        attributionControl: { compact: compact },
        pitchWithRotate: true,
        dragRotate: true,
      });

      mapRef.current = map;
      setMapInitCount(c => c + 1);
      map.addControl(
        new maplibre.NavigationControl({ showCompass: true, showZoom: true, visualizePitch: true }),
        'top-right',
      );
      map.addControl(new maplibre.ScaleControl({ maxWidth: 110, unit: 'metric' }), 'bottom-left');

      map.on('move', () => {
        if (closed) return;
        setCamHud({
          zoom: Number(map.getZoom().toFixed(1)),
          pitch: Math.round(map.getPitch()),
          bearing: Math.round(map.getBearing()),
        });
      });

      map.on('click', 'fos-alt-routes-line', e => {
        const altId = e.features?.[0]?.properties?.alternativeId;
        if (typeof altId === 'string') {
          onSelectRef.current?.(altId);
        }
      });

      for (const layerId of ['fos-toll-bridges', 'fos-toll-plazas']) {
        map.on('click', layerId, e => {
          const feat = e.features?.[0];
          if (!feat || feat.geometry.type !== 'Point') return;
          new maplibre.Popup({ closeButton: false })
            .setLngLat(feat.geometry.coordinates as LngLat)
            .setText(`${String(feat.properties?.name ?? '')} (${String(feat.properties?.op ?? '')})`)
            .addTo(map);
        });
      }

      map.on('click', 'fos-weather-circles', e => {
        const feat = e.features?.[0];
        if (!feat || feat.geometry.type !== 'Point') return;
        const p = feat.properties ?? {};
        new maplibre.Popup({ closeButton: false })
          .setLngLat(feat.geometry.coordinates as LngLat)
          .setText(`${String(p.label)} · ${String(p.temp)}°C · ${String(p.wind)} km/h · Risk: ${String(p.risk)}`)
          .addTo(map);
      });

      map.on('mouseenter', 'fos-alt-routes-line', () => { map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', 'fos-alt-routes-line', () => { map.getCanvas().style.cursor = ''; });

      map.on('load', () => {
        if (closed) return;
        installOverlayLayers(map);
        syncOverlayData(map);
        setMapReady(true);
      });

      map.on('error', e => {
        if (closed) return;
        const msg = String((e as { error?: { message?: string; status?: number } }).error?.message ?? '');
        const status = (e as { error?: { status?: number } }).error?.status;
        if (
          status === 404
          || status === 429
          || (typeof status === 'number' && status >= 500)
          || /pmtiles|404|429|500|502|503|Failed to fetch|NetworkError|Unexpected status/i.test(msg)
        ) {
          setTileError(true);
        }
      });

      resizeObserver = new ResizeObserver(() => {
        map.resize();
      });
      resizeObserver.observe(host);
    }).catch(() => {
      if (!closed) setTileError(true);
    });

    return () => {
      closed = true;
      resizeObserver?.disconnect();
      markersRef.current.forEach(m => m.remove());
      markersRef.current = [];
      truckMarkerRef.current?.remove();
      truckMarkerRef.current = null;
      if (truck3DRef.current) {
        truck3DRef.current.dispose();
        truck3DRef.current = null;
      }
      mapRef.current?.remove();
      mapRef.current = null;
      setMapReady(false);
    };
    // Intentionally initialize MapLibre ONCE once the archive is confirmed ready; retryNonce enables recovery.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canInitMap, retryNonce]);

  // Actively hide all route overlays & markers whenever tile/WebGL failure occurs
  // so route lines are NEVER left visible over a blank or failed basemap.
  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map) return;
    const vis = tileError ? 'none' : 'visible';
    for (const layerId of [
      'fos-alt-routes-line',
      'fos-active-route-casing',
      'fos-active-route-loaded',
      'fos-active-route-empty',
      'fos-playback-completed-line',
      'fos-playback-remaining-line',
      'fos-blocked-line',
    ]) {
      if (map.getLayer(layerId)) {
        map.setLayoutProperty(layerId, 'visibility', vis);
      }
    }
    if (tileError) {
      markersRef.current.forEach(m => m.remove());
      markersRef.current = [];
      truckMarkerRef.current?.remove();
      truckMarkerRef.current = null;
    }
  }, [mapReady, tileError]);

  // In-place theme switching (zero MapLibre instance recreation)
  useEffect(() => {
    if (!mapReady || !mapRef.current) return;
    applyMapThemeInPlace(mapRef.current, theme, show3DBuildings);
  }, [mapReady, theme, show3DBuildings]);

  // In-place 3D buildings toggle (zero MapLibre instance recreation)
  useEffect(() => {
    if (!mapReady || !mapRef.current) return;
    apply3DBuildingsInPlace(mapRef.current, show3DBuildings);
  }, [mapReady, show3DBuildings]);

  // Keep overlay data synchronized with props & playback
  useEffect(() => {
    if (!mapReady || !mapRef.current) return;
    syncOverlayData(mapRef.current);
  }, [mapReady, syncOverlayData]);

  // Auto-frame when route list or standalone waypoint coordinates change (only if not following a playing truck)
  const routeSignature = useMemo(
    () => routes.map(r => `${r.alternativeId}:${r.legs.reduce((s, l) => s + l.geometry.length, 0)}`).join('|'),
    [routes],
  );
  const waypointSignature = useMemo(
    () => (routes.length === 0 ? waypoints.map(w => `${w.id}:${w.coord[0].toFixed(3)},${w.coord[1].toFixed(3)}`).join('|') : ''),
    [routes.length, waypoints],
  );
  useEffect(() => {
    if (!mapReady || (!routeSignature && !waypointSignature) || isPlaying) return;
    fitToData(0);
  }, [mapReady, routeSignature, waypointSignature, fitToData, isPlaying]);

  // Sync static waypoint / vehicle markers
  useEffect(() => {
    const map = mapRef.current;
    const maplibre = maplibreRef.current;
    if (!map || !maplibre || !mapReady) return;

    markersRef.current.forEach(m => m.remove());
    markersRef.current = [];

    for (const wp of waypoints) {
      if (!isValidLngLat(wp.coord)) continue;
      const color =
        wp.kind === 'origin'
          ? '#0b7a58'
          : wp.kind === 'destination'
            ? '#dc2626'
            : wp.kind === 'vehicle'
              ? '#0284c7'
              : wp.kind === 'rest_recommended'
                ? '#6d28d9'
                : wp.kind === 'rest_alternative'
                  ? '#64748b'
                  : wp.kind === 'fuel_recommended'
                    ? '#0f766e'
                    : wp.kind === 'fuel_alternative'
                      ? '#475569'
                      : '#d97706';
      const scale =
        wp.kind === 'waypoint' || wp.kind === 'rest_alternative' || wp.kind === 'fuel_alternative'
          ? 0.72
          : 0.88;
      const marker = new maplibre.Marker({ color, scale })
        .setLngLat(wp.coord)
        .setPopup(new maplibre.Popup({ closeButton: false }).setText(wp.detail ? `${wp.label} — ${wp.detail}` : wp.label))
        .addTo(map);
      markersRef.current.push(marker);
    }
  }, [waypoints, mapReady]);

  // Lazy-load 3D Three.js truck layer when playback is enabled and map is ready
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !playback?.enabled || !playbackSample) return;

    let cancelled = false;
    void (async () => {
      if (!truck3DRef.current) {
        try {
          const { createTruck3DLayer } = await import('./truck-3d-layer');
          if (cancelled || !mapRef.current) return;
          const ctrl = await createTruck3DLayer({
            initialPosition: playbackSample.position,
            initialBearingDeg: playbackSample.bearing,
            visible: mode === '3d',
          });
          if (cancelled || !mapRef.current) {
            ctrl.dispose();
            return;
          }
          truck3DRef.current = ctrl;
          if (!mapRef.current.getLayer(ctrl.layer.id)) {
            mapRef.current.addLayer(ctrl.layer);
          }
        } catch {
          // Graceful fallback to 2D marker below
        }
      } else {
        truck3DRef.current.updatePose(playbackSample.position, playbackSample.bearing);
        truck3DRef.current.setVisible(mode === '3d');
      }
    })();

    return () => { cancelled = true; };
  }, [mapReady, playback?.enabled, playbackSample, mode]);

  // Keep crisp 2D directional truck marker synced (shown in 2D mode, at corridor zoom < 12.5, or as fallback)
  const use3DTruckNow = mode === '3d' && camHud.zoom >= 12.5;
  useEffect(() => {
    const map = mapRef.current;
    const maplibre = maplibreRef.current;
    if (!map || !maplibre || !mapReady || !playback?.enabled || !playbackSample) {
      truckMarkerRef.current?.remove();
      truckMarkerRef.current = null;
      return;
    }

    if (use3DTruckNow && truck3DRef.current) {
      truckMarkerRef.current?.remove();
      truckMarkerRef.current = null;
      return;
    }

    if (!truckMarkerRef.current) {
      const el = document.createElement('div');
      el.className = 'fos-truck-marker-2d';
      el.setAttribute('aria-label', 'Simulated truck marker');
      el.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2L4.5 20.29l.71.71L12 18l6.79 3 .71-.71z"/></svg>';
      truckMarkerRef.current = new maplibre.Marker({ element: el, rotationAlignment: 'map', pitchAlignment: 'map' })
        .setLngLat(playbackSample.position)
        .setRotation(playbackSample.bearing)
        .addTo(map);
    } else {
      truckMarkerRef.current.setLngLat(playbackSample.position).setRotation(playbackSample.bearing);
    }
  }, [mapReady, playback?.enabled, playbackSample, use3DTruckNow]);

  // Smooth animation loop (requestAnimationFrame)
  useEffect(() => {
    if (!isPlaying || !playbackIndex) return;
    let rafId = 0;
    let lastTs = performance.now();
    // Base trip playback duration: 120 seconds at 1x speed (adjusted smoothly by speed multiplier)
    const baseDurationSec = 120;

    const tick = (now: number) => {
      const dtSec = Math.min(0.1, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      const next = progressRef.current + (dtSec * speed) / baseDurationSec;
      if (next >= 1) {
        progressRef.current = 1;
        setProgress(1);
        setIsPlaying(false);
        return;
      }
      progressRef.current = next;
      setProgress(next);

      // Update camera-follow smoothly (never cancel an active zoom/preset flyTo transition)
      if (followRef.current && mapRef.current && performance.now() > cameraLockUntilRef.current) {
        const sample = samplePlayback(playbackIndex, next);
        mapRef.current.setCenter(sample.position);
        if (mode === '3d' && mapRef.current.getZoom() >= 13.5) {
          mapRef.current.setBearing(sample.bearing);
        }
      }

      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, playbackIndex, speed, mode, setProgress]);

  // Camera 2D / 3D transition
  const switchMode = useCallback((nextMode: MapCameraMode) => {
    setMode(nextMode);
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({
      pitch: nextMode === '3d' ? MAP_CONFIG.pitch3D : MAP_CONFIG.pitch2D,
      duration: 650,
    });
  }, []);

  const applyPreset = useCallback((vp: MapViewportPreset) => {
    const map = mapRef.current;
    if (!map) return;
    setFollowCamera(false);
    setMode(vp.pitch >= 20 ? '3d' : '2d');
    map.flyTo({
      center: vp.center,
      zoom: vp.zoom,
      pitch: vp.pitch,
      bearing: vp.bearing,
      duration: 900,
    });
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const el = containerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      await el.requestFullscreen?.().catch(() => {});
      setIsFullscreen(true);
    } else {
      await document.exitFullscreen?.().catch(() => {});
      setIsFullscreen(false);
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const hasRouteGeometry = activeRouteCoords.length >= 2;

  return (
    <div
      ref={containerRef}
      className={`fos-map-card${theme === 'light' ? ' is-light' : ''}`}
      data-testid={testId}
      data-map-init-count={mapInitCount}
      style={isFullscreen ? { height: '100vh', width: '100vw', borderRadius: 0 } : undefined}
    >
      {/* Toolbar */}
      <div className="fos-map-toolbar">
        <div className="fos-map-toolbar-group" role="group" aria-label="2D/3D camera">
          <button
            type="button"
            className="fos-map-chip"
            aria-pressed={mode === '2d'}
            onClick={() => switchMode('2d')}
            data-testid={`${testId}-mode-2d`}
          >
            {t.mode2d}
          </button>
          <button
            type="button"
            className="fos-map-chip"
            aria-pressed={mode === '3d'}
            onClick={() => switchMode('3d')}
            data-testid={`${testId}-mode-3d`}
          >
            <Box size={13} aria-hidden="true" />
            {t.mode3d}
          </button>
          {!compact && (
            <>
              <button
                type="button"
                className="fos-map-chip"
                aria-pressed={show3DBuildings}
                onClick={() => setShow3DBuildings(v => !v)}
              >
                <Layers size={13} aria-hidden="true" />
                {t.buildings}
              </button>
              <button
                type="button"
                className="fos-map-chip"
                aria-pressed={Boolean(health?.terrainConfigured)}
                onClick={() => setTerrainNotice(v => !v)}
                title={t.terrainUnavailable}
              >
                <Mountain size={13} aria-hidden="true" />
                {t.terrain}
              </button>
            </>
          )}
        </div>

        {presets && presets.length > 0 && !compact && (
          <div className="fos-map-toolbar-group" role="group" aria-label="Camera presets">
            {presets.map(preset => (
              <button
                key={preset.id}
                type="button"
                className="fos-map-chip"
                onClick={() => applyPreset(preset.viewport)}
              >
                {preset.label}
              </button>
            ))}
          </div>
        )}

        <div className="fos-map-toolbar-group">
          {!compact && (
            <>
              <button
                type="button"
                className="fos-map-chip"
                aria-pressed={tollsVisible}
                onClick={() => setTollsVisible(v => !v)}
              >
                {t.tolls}
              </button>
              {Boolean(weatherPoints?.length) && (
                <button
                  type="button"
                  className="fos-map-chip"
                  aria-pressed={weatherVisible}
                  onClick={() => setWeatherVisible(v => !v)}
                >
                  {t.weather}
                </button>
              )}
              {hasRouteGeometry && (
                <button
                  type="button"
                  className="fos-map-chip"
                  onClick={() => { setFollowCamera(false); fitToData(650); }}
                >
                  <Crosshair size={13} aria-hidden="true" />
                  {t.fitRoute}
                </button>
              )}
              <button
                type="button"
                className="fos-map-chip"
                onClick={() => mapRef.current?.easeTo({ bearing: 0, pitch: mode === '3d' ? MAP_CONFIG.pitch3D : 0, duration: 450 })}
                aria-label={t.resetNorth}
                title={t.resetNorth}
              >
                <Compass size={13} aria-hidden="true" />
              </button>
            </>
          )}
          <button
            type="button"
            className="fos-map-chip"
            onClick={() => setTheme(prev => (prev === 'dark' ? 'light' : 'dark'))}
            aria-label={theme === 'dark' ? t.light : t.dark}
          >
            {theme === 'dark' ? <Sun size={13} aria-hidden="true" /> : <Moon size={13} aria-hidden="true" />}
          </button>
          <button
            type="button"
            className="fos-map-chip"
            onClick={() => void toggleFullscreen()}
            aria-label={isFullscreen ? t.exitFullscreen : t.fullscreen}
          >
            {isFullscreen ? <Minimize2 size={13} aria-hidden="true" /> : <Maximize2 size={13} aria-hidden="true" />}
          </button>
        </div>
      </div>

      {terrainNotice && (
        <div className="fos-map-pill is-warning" role="status" style={{ pointerEvents: 'auto' }}>
          <AlertTriangle size={13} aria-hidden="true" />
          <span>{t.terrainUnavailable}</span>
        </div>
      )}

      {trafficBadge && (
        <div className="fos-map-pill" role="status" style={{ pointerEvents: 'auto', alignSelf: 'flex-start' }}>
          <span>
            {trafficBadge.trafficIndex !== null
              ? `İBB Trafik: %${trafficBadge.trafficIndex}`
              : 'Trafik: UNAVAILABLE'}
            {` · KGM Kapalı: ${trafficBadge.activeClosureCount}`}
          </span>
        </div>
      )}

      {/* Map Viewport */}
      <div
        className="fos-map-viewport"
        style={{ height: isFullscreen ? 'calc(100vh - 180px)' : height }}
        role="region"
        aria-label={ariaLabel ?? 'ZARVEKT interactive vector map'}
      >
        <div
          ref={hostRef}
          className="fos-map-canvas"
          data-route-overlays-hidden={tileError ? 'true' : 'false'}
          style={{ visibility: tileError ? 'hidden' : 'visible' }}
        />

        <div className="fos-map-badge-stack">
          {statusBadge && (
            <span className={`fos-map-pill is-${statusBadge.tone}`}>{statusBadge.text}</span>
          )}
          {playback?.enabled && playbackIndex && (
            <span className="fos-map-pill is-warning" data-testid={`${testId}-sim-badge`}>
              <Truck size={12} aria-hidden="true" />
              {t.simBadge}
            </span>
          )}
          {!compact && (
            <span className="fos-map-pill" style={{ opacity: 0.9 }}>
              {t.zoom} {camHud.zoom} · {t.pitch} {camHud.pitch}° · {t.heading} {camHud.bearing}°
            </span>
          )}
        </div>

        {tileError && (
          <div className="fos-map-empty-overlay" role="alert" data-testid={`${testId}-error`}>
            <AlertTriangle size={24} aria-hidden="true" />
            <strong>
              {webglError
                ? (locale === 'en' ? 'Interactive vector map is unavailable (WebGL disabled).' : locale === 'de' ? 'Interaktive Vektorkarte nicht verfügbar (WebGL deaktiviert).' : 'Etkileşimli vektör harita kullanılamıyor (WebGL devre dışı).')
                : t.tilesUnavailable}
            </strong>
            <span style={{ maxWidth: 420, fontSize: 12.5 }}>
              {webglError
                ? (locale === 'en' ? 'No route lines are rendered on an empty canvas. Enable WebGL to inspect the real map.' : locale === 'de' ? 'Auf einer leeren Zeichenfläche werden keine Routen gerendert.' : 'Boş tuval üzerine rota çizgisi çizilmez. Gerçek haritayı görüntülemek için WebGL desteğini etkinleştirin.')
                : t.tilesUnavailableDesc}
            </span>
            <button
              type="button"
              className="fos-map-chip is-active"
              onClick={() => {
                setTileError(false);
                setWebglError(false);
                setRetryNonce(n => n + 1);
              }}
            >
              {locale === 'en' ? 'Retry map' : locale === 'de' ? 'Erneut laden' : 'Haritayı yeniden dene'}
            </button>
          </div>
        )}

        {!tileError && playback?.enabled && !hasRouteGeometry && (
          <div className="fos-map-empty-overlay" role="status">
            <AlertTriangle size={20} aria-hidden="true" />
            <strong>{t.noRouteGeom}</strong>
            <span style={{ maxWidth: 380, fontSize: 12 }}>{t.noRouteGeomDesc}</span>
          </div>
        )}
      </div>

      {/* Moving Truck Playback Panel */}
      {playback?.enabled && !playbackIndex && (
        <div
          className="fos-map-playback"
          role="status"
          data-testid={`${testId}-playback-unavailable`}
          style={{ fontSize: 12, opacity: 0.9 }}
        >
          {locale === 'en'
            ? 'Truck playback disabled: continuous verified route geometry is UNAVAILABLE.'
            : locale === 'de'
              ? 'Lkw-Wiedergabe deaktiviert: durchgehende verifizierte Routengeometrie ist UNAVAILABLE.'
              : 'Kamyon oynatma devre dışı: sürekli ve doğrulanmış rota geometrisi yok (UNAVAILABLE).'}
        </div>
      )}
      {playback?.enabled && playbackIndex && playbackSample && (
        <div className="fos-map-playback" data-testid={`${testId}-playback`}>
          <div className="fos-map-playback-row">
            <button
              type="button"
              className="fos-map-chip is-active"
              onClick={() => {
                if (progress >= 1) {
                  progressRef.current = 0;
                  setProgress(0);
                }
                setIsPlaying(p => !p);
              }}
              data-testid={`${testId}-play-toggle`}
            >
              {isPlaying ? <Pause size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
              {isPlaying ? t.pause : t.play}
            </button>
            <button
              type="button"
              className="fos-map-chip"
              onClick={() => {
                setIsPlaying(false);
                progressRef.current = 0;
                setProgress(0);
                fitToData(500);
              }}
              data-testid={`${testId}-reset`}
            >
              <RotateCcw size={13} aria-hidden="true" />
              {t.reset}
            </button>
            <input
              type="range"
              className="fos-map-scrubber"
              aria-label="Route playback progress"
              min={0}
              max={1000}
              step={1}
              value={Math.round(progress * 1000)}
              onChange={e => {
                const next = Number(e.target.value) / 1000;
                progressRef.current = next;
                setProgress(next);
                if (followCamera && mapRef.current) {
                  const s = samplePlayback(playbackIndex, next);
                  mapRef.current.jumpTo({ center: s.position });
                }
              }}
              data-testid={`${testId}-scrubber`}
            />
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12 }}>
              <span>{t.speed}</span>
              <select
                className="fos-map-speed-select"
                value={speed}
                onChange={e => setSpeed(Number(e.target.value))}
                data-testid={`${testId}-speed`}
              >
                {SPEED_OPTIONS.map(opt => (
                  <option key={opt} value={opt}>{opt}×</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="fos-map-chip"
              aria-pressed={followCamera}
              onClick={() => {
                setFollowCamera(v => {
                  const next = !v;
                  if (next && mapRef.current && playbackSample) {
                    setMode('3d');
                    cameraLockUntilRef.current = performance.now() + 950;
                    mapRef.current.flyTo({
                      center: playbackSample.position,
                      zoom: Math.max(mapRef.current.getZoom(), 15.2),
                      pitch: MAP_CONFIG.pitch3D,
                      bearing: playbackSample.bearing,
                      duration: 850,
                    });
                  }
                  return next;
                });
              }}
              data-testid={`${testId}-follow`}
            >
              <Crosshair size={13} aria-hidden="true" />
              {t.follow}
            </button>
            <button
              type="button"
              className="fos-map-chip"
              onClick={() => {
                if (!mapRef.current || !playbackSample) return;
                setFollowCamera(true);
                setMode('3d');
                cameraLockUntilRef.current = performance.now() + 950;
                mapRef.current.flyTo({
                  center: playbackSample.position,
                  zoom: 16.0,
                  pitch: 62,
                  bearing: playbackSample.bearing,
                  duration: 850,
                });
              }}
              data-testid={`${testId}-focus-truck`}
            >
              <Truck size={13} aria-hidden="true" />
              {locale === 'en' ? '3D Truck View' : locale === 'de' ? '3D-Lkw-Ansicht' : '3D Kamyon'}
            </button>
          </div>

          <div className="fos-map-telemetry">
            <div>
              <span>{t.progress}</span>
              <strong data-testid={`${testId}-progress-text`}>{(playbackSample.progress * 100).toFixed(1)}%</strong>
            </div>
            <div>
              <span>{t.completed}</span>
              <strong>{playbackSample.completedKm.toFixed(2)} km</strong>
            </div>
            <div>
              <span>{t.remaining}</span>
              <strong>{playbackSample.remainingKm.toFixed(2)} km</strong>
            </div>
            <div>
              <span>{t.heading}</span>
              <strong>{Math.round(playbackSample.bearing)}°</strong>
            </div>
            <div>
              <span>{t.position}</span>
              <strong>{playbackSample.position[0].toFixed(5)}, {playbackSample.position[1].toFixed(5)}</strong>
            </div>
          </div>
        </div>
      )}

      {/* Provenance Footer */}
      <div className="fos-map-footer">
        <span>
          {MAP_CONFIG.osmAttribution}
          {health?.datasetId ? ` · ${health.datasetId} (z${health.minzoom}–${health.maxzoom})` : ''}
        </span>
        {!compact && <span>{t.heightNote}</span>}
      </div>
    </div>
  );
}
