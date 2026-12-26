import { statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { NextRequest } from 'next/server';
import {
  checkRateLimit,
  getClientKey,
  resolveContainedFile,
  SAFE_PMTILES_NAME_RE,
} from '../../_lib/map-security';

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

export async function GET(req: NextRequest): Promise<Response> {
  const rl = checkRateLimit(getClientKey(req, 'tiles-health'), 120, 60_000);
  if (!rl.allowed) {
    return Response.json(
      { status: 'rate_limited', pmtilesReady: false, error: 'RATE_LIMITED' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } },
    );
  }

  const dataRoot = resolve(/*turbopackIgnore: true*/ process.env.MAP_TILES_DATA_DIR || 'D:/FreightOS-map-data');
  const terrainUrl = process.env.NEXT_PUBLIC_TERRAIN_TILES_URL || null;

  try {
    const activeJsonPath = resolveContainedFile(dataRoot, 'active.json');
    if (!activeJsonPath) {
      throw new Error('ACTIVE_POINTER_MISSING');
    }
    const activeRaw = await readFile(/*turbopackIgnore: true*/ activeJsonPath, 'utf-8');
    const active = JSON.parse(activeRaw) as ActivePointer;
    if (!SAFE_PMTILES_NAME_RE.test(active.pmtilesFile)) {
      throw new Error('INVALID_ACTIVE_FILE');
    }
    const archivePath = resolveContainedFile(dataRoot, active.pmtilesRelPath);
    if (!archivePath) {
      throw new Error('ARCHIVE_OUT_OF_ROOT');
    }
    const st = statSync(/*turbopackIgnore: true*/ archivePath);
    if (!st.isFile() || st.size <= 0) {
      throw new Error('ARCHIVE_EMPTY');
    }

    const shaShort = active.pmtilesSha256.slice(0, 12);
    return Response.json(
      {
        status: 'ok',
        pmtilesReady: true,
        tilesUrl: `/api/map-tiles/${active.pmtilesFile}?v=${shaShort}`,
        activeAliasUrl: '/api/map-tiles/active.pmtiles',
        datasetVersion: shaShort,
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
        security: {
          activeAllowlistOnly: true,
          symlinkChecked: true,
          rangeChunkMaxBytes: 16 * 1024 * 1024,
          trustedProxyEnabled: process.env.MAP_TRUST_PROXY === 'true',
          rateLimitScope: 'PROCESS_LOCAL',
        },
        buildingHeightsNote: 'OSM height / building:levels used where mapped; unmapped footprints use clearly indicated fallback heights for 3D extrusion.',
      },
      { headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
    );
  } catch {
    // Return HTTP 200 with explicit unavailable payload so browser clients probe safely
    // without emitting spurious network error logs when optional local archives are absent.
    // Never expose local filesystem paths or raw exception messages.
    return Response.json(
      {
        status: 'unavailable',
        pmtilesReady: false,
        error: 'PMTILES_ARCHIVE_UNAVAILABLE',
        terrainConfigured: Boolean(terrainUrl),
        terrainUrl,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
    );
  }
}
