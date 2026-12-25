import { statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface ActivePointer {
  datasetId: string;
  region: string;
  regionLabel: string;
  pmtilesFile: string;
  pmtilesRelPath: string;
  pmtilesSizeBytes: number;
  pmtilesSha256: string;
  coverageBbox: [number, number, number, number];
  minzoom: number;
  maxzoom: number;
  osmMd5: string;
  osmMd5Verified: boolean;
  schema: string;
  attribution: string;
  license: string;
  activatedAt: string;
}

export async function GET(): Promise<Response> {
  const dataRoot = resolve(/*turbopackIgnore: true*/ process.env.MAP_TILES_DATA_DIR || 'D:/FreightOS-map-data');
  const terrainUrl = process.env.NEXT_PUBLIC_TERRAIN_TILES_URL || null;

  try {
    const activeRaw = await readFile(resolve(dataRoot, 'active.json'), 'utf-8');
    const active = JSON.parse(activeRaw) as ActivePointer;
    const archivePath = resolve(dataRoot, active.pmtilesRelPath);
    if (!archivePath.startsWith(dataRoot + sep)) {
      throw new Error('Archive pointer escaped data root');
    }
    const st = statSync(/*turbopackIgnore: true*/ archivePath);
    if (!st.isFile() || st.size <= 0) {
      throw new Error('PMTiles archive missing or empty');
    }

    return Response.json(
      {
        status: 'ok',
        pmtilesReady: true,
        tilesUrl: `/api/map-tiles/${active.pmtilesFile}`,
        activeAliasUrl: '/api/map-tiles/active.pmtiles',
        datasetId: active.datasetId,
        region: active.region,
        regionLabel: active.regionLabel,
        schema: active.schema,
        coverageBbox: active.coverageBbox,
        minzoom: active.minzoom,
        maxzoom: active.maxzoom,
        sizeBytes: st.size,
        sha256: active.pmtilesSha256,
        osmMd5: active.osmMd5,
        osmMd5Verified: active.osmMd5Verified,
        attribution: active.attribution,
        license: active.license,
        activatedAt: active.activatedAt,
        terrainConfigured: Boolean(terrainUrl),
        terrainUrl,
        buildingHeightsNote: 'OSM height / building:levels used where mapped; unmapped footprints use clearly indicated fallback heights for 3D extrusion.',
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err) {
    return Response.json(
      {
        status: 'unavailable',
        pmtilesReady: false,
        error: 'PMTILES_ARCHIVE_UNAVAILABLE',
        detail: err instanceof Error ? err.message : 'Active PMTiles archive not found',
        terrainConfigured: Boolean(terrainUrl),
        terrainUrl,
      },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
