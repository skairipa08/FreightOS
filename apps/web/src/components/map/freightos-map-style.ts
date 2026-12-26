import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';
import { buildPmtilesProtocolUrl, MAP_CONFIG, type MapTheme } from './map-config';

export interface FreightOSStyleOptions {
  pmtilesUrl?: string;
  theme: MapTheme;
  show3DBuildings: boolean;
  showLabels?: boolean;
  terrainUrl?: string | null;
}

const PALETTES = {
  light: {
    bg: '#eef1ea',
    landuseResidential: '#e6e8e1',
    landuseIndustrial: '#e3e2dc',
    landuseCommercial: '#ebe5e1',
    landcoverWood: '#cfe0c4',
    landcoverGrass: '#dae8c9',
    park: '#cde2be',
    water: '#9ec8e8',
    waterway: '#8bbde3',
    boundary: '#8d99a6',
    buildingFill: '#d9dde0',
    buildingMapped: '#c6d1db',
    buildingEstimated: '#dadfe3',
    buildingStroke: '#b9c2ca',
    motorwayFill: '#f5b041',
    motorwayCasing: '#c87e12',
    trunkFill: '#fad06e',
    trunkCasing: '#cc9b34',
    primaryFill: '#ffffff',
    primaryCasing: '#c8cdd3',
    secondaryFill: '#ffffff',
    secondaryCasing: '#d2d7dd',
    minorFill: '#fbfcfc',
    minorCasing: '#dadfe5',
    serviceFill: '#f4f6f7',
    rail: '#9ea8b2',
    textPrimary: '#1f2933',
    textSecondary: '#475569',
    textMuted: '#64748b',
    textHalo: '#ffffff',
    shieldMotorway: '#166534',
    shieldTrunk: '#1d4ed8',
    shieldText: '#ffffff',
  },
  dark: {
    bg: '#0f161b',
    landuseResidential: '#141d23',
    landuseIndustrial: '#181f24',
    landuseCommercial: '#171d26',
    landcoverWood: '#12221c',
    landcoverGrass: '#14241e',
    park: '#152b22',
    water: '#0c273b',
    waterway: '#11344d',
    boundary: '#42525f',
    buildingFill: '#1e2932',
    buildingMapped: '#23404b',
    buildingEstimated: '#1d2730',
    buildingStroke: '#2b3944',
    motorwayFill: '#c77d24',
    motorwayCasing: '#5f3708',
    trunkFill: '#9e8331',
    trunkCasing: '#4a3d10',
    primaryFill: '#33424f',
    primaryCasing: '#11181e',
    secondaryFill: '#293742',
    secondaryCasing: '#10171c',
    minorFill: '#202c35',
    minorCasing: '#10161b',
    serviceFill: '#19232b',
    rail: '#374754',
    textPrimary: '#e4ecf1',
    textSecondary: '#b2c0cb',
    textMuted: '#7f93a3',
    textHalo: '#0d1419',
    shieldMotorway: '#0b6e4f',
    shieldTrunk: '#1e40af',
    shieldText: '#f8fafc',
  },
} as const;

/**
 * Resolves Turkish name first, falling back to OSM `name` and `name:en`.
 */
const TURKISH_NAME_EXPR = [
  'coalesce',
  ['get', 'name:tr'],
  ['get', 'name'],
  ['get', 'name:en'],
  '',
] as const;

export function buildFreightOSMapStyle(options: FreightOSStyleOptions): StyleSpecification {
  const { theme, show3DBuildings, showLabels = true } = options;
  const p = PALETTES[theme];
  const pmtilesProtocolUrl = buildPmtilesProtocolUrl(options.pmtilesUrl || MAP_CONFIG.defaultPmtilesUrl);

  const layers: LayerSpecification[] = [
    {
      id: 'background',
      type: 'background',
      paint: { 'background-color': p.bg },
    },
    {
      id: 'landcover-wood',
      type: 'fill',
      source: 'osm',
      'source-layer': 'landcover',
      filter: ['in', 'class', 'wood', 'forest'],
      paint: { 'fill-color': p.landcoverWood, 'fill-opacity': 0.72 },
    },
    {
      id: 'landcover-grass',
      type: 'fill',
      source: 'osm',
      'source-layer': 'landcover',
      filter: ['in', 'class', 'grass', 'farmland', 'meadow'],
      paint: { 'fill-color': p.landcoverGrass, 'fill-opacity': 0.5 },
    },
    {
      id: 'landuse-residential',
      type: 'fill',
      source: 'osm',
      'source-layer': 'landuse',
      filter: ['in', 'class', 'residential', 'suburb', 'neighbourhood'],
      paint: { 'fill-color': p.landuseResidential, 'fill-opacity': 0.85 },
    },
    {
      id: 'landuse-industrial',
      type: 'fill',
      source: 'osm',
      'source-layer': 'landuse',
      filter: ['in', 'class', 'industrial', 'railway', 'quarry'],
      paint: { 'fill-color': p.landuseIndustrial, 'fill-opacity': 0.85 },
    },
    {
      id: 'landuse-commercial',
      type: 'fill',
      source: 'osm',
      'source-layer': 'landuse',
      filter: ['in', 'class', 'commercial', 'retail', 'hospital', 'school', 'university'],
      paint: { 'fill-color': p.landuseCommercial, 'fill-opacity': 0.8 },
    },
    {
      id: 'park',
      type: 'fill',
      source: 'osm',
      'source-layer': 'park',
      paint: { 'fill-color': p.park, 'fill-opacity': 0.85 },
    },
    {
      id: 'waterway',
      type: 'line',
      source: 'osm',
      'source-layer': 'waterway',
      paint: {
        'line-color': p.waterway,
        'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.8, 14, 3.2, 16, 6],
      },
    },
    {
      id: 'water',
      type: 'fill',
      source: 'osm',
      'source-layer': 'water',
      paint: { 'fill-color': p.water },
    },
    {
      id: 'boundary-admin',
      type: 'line',
      source: 'osm',
      'source-layer': 'boundary',
      filter: ['<=', ['get', 'admin_level'], 6],
      paint: {
        'line-color': p.boundary,
        'line-dasharray': [3, 2],
        'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.8, 12, 1.4],
        'line-opacity': 0.7,
      },
    },
    // --- Flat 2D building footprints (visible from zoom 12.5+) ---
    {
      id: 'building-2d',
      type: 'fill',
      source: 'osm',
      'source-layer': 'building',
      minzoom: 12.5,
      paint: {
        'fill-color': p.buildingFill,
        'fill-outline-color': p.buildingStroke,
        'fill-opacity': show3DBuildings
          ? ['interpolate', ['linear'], ['zoom'], 12.5, 0.7, 13.5, 0.25]
          : 0.9,
      },
    },
    // --- Road network (casing then fill) ---
    {
      id: 'road-rail',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      filter: ['==', 'class', 'rail'],
      minzoom: 10,
      paint: {
        'line-color': p.rail,
        'line-dasharray': [4, 3],
        'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.8, 15, 2],
      },
    },
    {
      id: 'road-service',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      filter: ['==', 'class', 'service'],
      minzoom: 14,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': p.serviceFill,
        'line-width': ['interpolate', ['linear'], ['zoom'], 14, 1.2, 17, 6],
      },
    },
    {
      id: 'road-minor-casing',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      filter: ['in', 'class', 'minor', 'street'],
      minzoom: 12,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': p.minorCasing,
        'line-width': ['interpolate', ['linear'], ['zoom'], 12, 1.4, 15, 6.2, 18, 16],
      },
    },
    {
      id: 'road-minor',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      filter: ['in', 'class', 'minor', 'street'],
      minzoom: 12,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': p.minorFill,
        'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.8, 15, 4.6, 18, 13],
      },
    },
    {
      id: 'road-secondary-casing',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      filter: ['in', 'class', 'secondary', 'tertiary'],
      minzoom: 9,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': p.secondaryCasing,
        'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.2, 13, 5.2, 17, 17],
      },
    },
    {
      id: 'road-secondary',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      filter: ['in', 'class', 'secondary', 'tertiary'],
      minzoom: 9,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': p.secondaryFill,
        'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.8, 13, 3.8, 17, 14],
      },
    },
    {
      id: 'road-primary-casing',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      filter: ['==', 'class', 'primary'],
      minzoom: 7,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': p.primaryCasing,
        'line-width': ['interpolate', ['linear'], ['zoom'], 7, 1.5, 13, 7, 17, 20],
      },
    },
    {
      id: 'road-primary',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      filter: ['==', 'class', 'primary'],
      minzoom: 7,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': p.primaryFill,
        'line-width': ['interpolate', ['linear'], ['zoom'], 7, 1, 13, 5.2, 17, 16.5],
      },
    },
    {
      id: 'road-link-casing',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      filter: ['all', ['in', 'class', 'motorway', 'trunk', 'primary'], ['==', 'ramp', 1]],
      minzoom: 10,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': p.motorwayCasing,
        'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.8, 15, 7],
      },
    },
    {
      id: 'road-link',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      filter: ['all', ['in', 'class', 'motorway', 'trunk', 'primary'], ['==', 'ramp', 1]],
      minzoom: 10,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': p.motorwayFill,
        'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.1, 15, 4.8],
      },
    },
    {
      id: 'road-trunk-casing',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      filter: ['all', ['==', 'class', 'trunk'], ['!=', 'ramp', 1]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': p.trunkCasing,
        'line-width': ['interpolate', ['linear'], ['zoom'], 6, 2.2, 11, 5.2, 15, 13, 18, 28],
      },
    },
    {
      id: 'road-trunk',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      filter: ['all', ['==', 'class', 'trunk'], ['!=', 'ramp', 1]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': p.trunkFill,
        'line-width': ['interpolate', ['linear'], ['zoom'], 6, 1.2, 11, 3.6, 15, 10, 18, 23],
      },
    },
    {
      id: 'road-motorway-casing',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      filter: ['all', ['==', 'class', 'motorway'], ['!=', 'ramp', 1]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': p.motorwayCasing,
        'line-width': ['interpolate', ['linear'], ['zoom'], 5, 2.6, 11, 6.4, 15, 15, 18, 32],
      },
    },
    {
      id: 'road-motorway',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      filter: ['all', ['==', 'class', 'motorway'], ['!=', 'ramp', 1]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': p.motorwayFill,
        'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1.5, 11, 4.6, 15, 11.8, 18, 26],
      },
    },
  ];

  // --- 3D Building Extrusions (real OSM footprints; distinguishes mapped height vs fallback) ---
  if (show3DBuildings) {
    layers.push({
      id: 'building-3d',
      type: 'fill-extrusion',
      source: 'osm',
      'source-layer': 'building',
      minzoom: 13.0,
      paint: {
        'fill-extrusion-color': [
          'case',
          ['has', 'render_height'],
          [
            'case',
            ['>', ['coalesce', ['get', 'render_height'], 0], 10],
            p.buildingMapped,
            p.buildingEstimated,
          ],
          p.buildingEstimated,
        ],
        'fill-extrusion-height': [
          'interpolate',
          ['linear'],
          ['zoom'],
          13.0,
          0,
          13.8,
          ['coalesce', ['get', 'render_height'], MAP_CONFIG.fallbackBuildingHeightM],
        ],
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        'fill-extrusion-opacity': 0.86,
        'fill-extrusion-vertical-gradient': true,
      },
    });
  }

  // --- Turkish road labels, highway shields, POIs, and settlements ---
  if (showLabels) {
    layers.push(
      {
        id: 'road-label-minor',
        type: 'symbol',
        source: 'osm',
        'source-layer': 'transportation_name',
        minzoom: 13.5,
        filter: ['in', 'class', 'minor', 'service', 'secondary', 'tertiary'],
        layout: {
          'symbol-placement': 'line',
          'text-field': TURKISH_NAME_EXPR as never,
          'text-font': ['Noto Sans Regular'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 13.5, 10, 17, 13],
          'text-max-angle': 35,
          'symbol-spacing': 260,
        },
        paint: {
          'text-color': p.textSecondary,
          'text-halo-color': p.textHalo,
          'text-halo-width': 1.4,
        },
      },
      {
        id: 'road-label-major',
        type: 'symbol',
        source: 'osm',
        'source-layer': 'transportation_name',
        minzoom: 9.5,
        filter: ['in', 'class', 'motorway', 'trunk', 'primary'],
        layout: {
          'symbol-placement': 'line',
          'text-field': ['coalesce', ['get', 'ref'], ['get', 'name:tr'], ['get', 'name'], ''] as never,
          'text-font': ['Noto Sans Medium'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 9.5, 10.5, 15, 13],
          'text-max-angle': 30,
          'symbol-spacing': 320,
        },
        paint: {
          'text-color': p.textPrimary,
          'text-halo-color': p.textHalo,
          'text-halo-width': 1.8,
        },
      },
      {
        id: 'poi-labels',
        type: 'symbol',
        source: 'osm',
        'source-layer': 'poi',
        minzoom: 14.2,
        filter: ['in', 'class', 'fuel', 'hospital', 'parking', 'railway', 'bus', 'college', 'stadium', 'town_hall', 'industrial'],
        layout: {
          'text-field': TURKISH_NAME_EXPR as never,
          'text-font': ['Noto Sans Regular'],
          'text-size': 10.5,
          'text-max-width': 8,
          'text-offset': [0, 0.7],
        },
        paint: {
          'text-color': p.textMuted,
          'text-halo-color': p.textHalo,
          'text-halo-width': 1.3,
        },
      },
      {
        id: 'place-neighbourhood',
        type: 'symbol',
        source: 'osm',
        'source-layer': 'place',
        minzoom: 12.2,
        filter: ['in', 'class', 'suburb', 'neighbourhood', 'quarter', 'village'],
        layout: {
          'text-field': TURKISH_NAME_EXPR as never,
          'text-font': ['Noto Sans Regular'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 12.2, 10.5, 16, 13],
          'text-transform': 'none',
          'text-max-width': 8,
        },
        paint: {
          'text-color': p.textMuted,
          'text-halo-color': p.textHalo,
          'text-halo-width': 1.5,
        },
      },
      {
        id: 'place-town',
        type: 'symbol',
        source: 'osm',
        'source-layer': 'place',
        minzoom: 8,
        filter: ['==', 'class', 'town'],
        layout: {
          'text-field': TURKISH_NAME_EXPR as never,
          'text-font': ['Noto Sans Medium'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 8, 11, 13, 15],
          'text-max-width': 8,
        },
        paint: {
          'text-color': p.textPrimary,
          'text-halo-color': p.textHalo,
          'text-halo-width': 1.8,
        },
      },
      {
        id: 'place-city',
        type: 'symbol',
        source: 'osm',
        'source-layer': 'place',
        minzoom: 5,
        filter: ['==', 'class', 'city'],
        layout: {
          'text-field': TURKISH_NAME_EXPR as never,
          'text-font': ['Noto Sans Medium'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 5, 12, 10, 16, 15, 20],
          'text-max-width': 8,
        },
        paint: {
          'text-color': p.textPrimary,
          'text-halo-color': p.textHalo,
          'text-halo-width': 2.0,
        },
      },
    );
  }

  const sources: StyleSpecification['sources'] = {
    osm: {
      type: 'vector',
      url: pmtilesProtocolUrl,
      attribution: MAP_CONFIG.osmAttribution,
    },
  };

  if (options.terrainUrl) {
    sources.terrain = {
      type: 'raster-dem',
      tiles: [options.terrainUrl],
      tileSize: 256,
      encoding: 'terrarium',
    };
  }

  return {
    version: 8,
    name: `FreightOS ${theme === 'dark' ? 'Dark' : 'Daylight'} Vector`,
    glyphs: MAP_CONFIG.glyphsUrl,
    sources,
    layers,
  };
}

/**
 * Updates basemap layer colors in-place when switching between dark and light themes,
 * avoiding costly MapLibre instance recreation and preserving camera/playback/3D truck state.
 */
export function applyMapThemeInPlace(
  map: import('maplibre-gl').Map,
  theme: MapTheme,
  show3DBuildings: boolean,
): void {
  const p = PALETTES[theme];
  const setPaint = (layerId: string, prop: string, value: unknown) => {
    if (map.getLayer(layerId)) {
      map.setPaintProperty(layerId, prop, value as never);
    }
  };

  setPaint('background', 'background-color', p.bg);
  setPaint('landcover-wood', 'fill-color', p.landcoverWood);
  setPaint('landcover-grass', 'fill-color', p.landcoverGrass);
  setPaint('landuse-residential', 'fill-color', p.landuseResidential);
  setPaint('landuse-industrial', 'fill-color', p.landuseIndustrial);
  setPaint('landuse-commercial', 'fill-color', p.landuseCommercial);
  setPaint('park', 'fill-color', p.park);
  setPaint('waterway', 'line-color', p.waterway);
  setPaint('water', 'fill-color', p.water);
  setPaint('boundary-admin', 'line-color', p.boundary);
  setPaint('building-2d', 'fill-color', p.buildingFill);
  setPaint('building-2d', 'fill-outline-color', p.buildingStroke);
  setPaint(
    'building-2d',
    'fill-opacity',
    show3DBuildings ? ['interpolate', ['linear'], ['zoom'], 12.5, 0.7, 13.5, 0.25] : 0.9,
  );
  setPaint('road-rail', 'line-color', p.rail);
  setPaint('road-service', 'line-color', p.serviceFill);
  setPaint('road-minor-casing', 'line-color', p.minorCasing);
  setPaint('road-minor', 'line-color', p.minorFill);
  setPaint('road-secondary-casing', 'line-color', p.secondaryCasing);
  setPaint('road-secondary', 'line-color', p.secondaryFill);
  setPaint('road-primary-casing', 'line-color', p.primaryCasing);
  setPaint('road-primary', 'line-color', p.primaryFill);
  setPaint('road-link-casing', 'line-color', p.motorwayCasing);
  setPaint('road-link', 'line-color', p.motorwayFill);
  setPaint('road-trunk-casing', 'line-color', p.trunkCasing);
  setPaint('road-trunk', 'line-color', p.trunkFill);
  setPaint('road-motorway-casing', 'line-color', p.motorwayCasing);
  setPaint('road-motorway', 'line-color', p.motorwayFill);
  setPaint('building-3d', 'fill-extrusion-color', [
    'case',
    ['has', 'render_height'],
    [
      'case',
      ['>', ['coalesce', ['get', 'render_height'], 0], 10],
      p.buildingMapped,
      p.buildingEstimated,
    ],
    p.buildingEstimated,
  ]);
  setPaint('road-label-minor', 'text-color', p.textSecondary);
  setPaint('road-label-minor', 'text-halo-color', p.textHalo);
  setPaint('road-label-major', 'text-color', p.textPrimary);
  setPaint('road-label-major', 'text-halo-color', p.textHalo);
  setPaint('poi-labels', 'text-color', p.textMuted);
  setPaint('poi-labels', 'text-halo-color', p.textHalo);
  setPaint('place-neighbourhood', 'text-color', p.textMuted);
  setPaint('place-neighbourhood', 'text-halo-color', p.textHalo);
  setPaint('place-town', 'text-color', p.textPrimary);
  setPaint('place-town', 'text-halo-color', p.textHalo);
  setPaint('place-city', 'text-color', p.textPrimary);
  setPaint('place-city', 'text-halo-color', p.textHalo);
}

/**
 * Toggles 3D building extrusions in-place without recreating the MapLibre instance.
 */
export function apply3DBuildingsInPlace(
  map: import('maplibre-gl').Map,
  show3DBuildings: boolean,
): void {
  if (map.getLayer('building-3d')) {
    map.setLayoutProperty('building-3d', 'visibility', show3DBuildings ? 'visible' : 'none');
  }
  if (map.getLayer('building-2d')) {
    map.setPaintProperty(
      'building-2d',
      'fill-opacity',
      show3DBuildings ? ['interpolate', ['linear'], ['zoom'], 12.5, 0.7, 13.5, 0.25] : 0.9,
    );
  }
}
