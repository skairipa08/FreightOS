import { createReadStream, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Readable } from 'node:stream';
import type { NextRequest } from 'next/server';
import {
  checkRateLimit,
  getClientKey,
  resolveContainedFile,
  SAFE_PMTILES_NAME_RE,
} from '../../_lib/map-security';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Hard cap per Range response to prevent single-request memory/bandwidth exhaustion. */
const MAX_RANGE_CHUNK_BYTES = 16 * 1024 * 1024; // 16 MiB
/** Require HTTP Range Requests on archives larger than 64 MiB (e.g. Marmara/Turkey builds). */
const MAX_FULL_GET_BYTES = 64 * 1024 * 1024; // 64 MiB
const TILE_RATE_LIMIT_PER_MIN = 600;

function getDataRoot(): string {
  return resolve(/*turbopackIgnore: true*/ process.env.MAP_TILES_DATA_DIR || 'D:/FreightOS-map-data');
}

/**
 * Strictly serves ONLY the active PMTiles archive declared in `active.json`
 * (or the `active.pmtiles` alias), with symlink-safe realpath containment.
 */
async function resolveActiveArchivePath(fileParam: string): Promise<string | null> {
  if (!SAFE_PMTILES_NAME_RE.test(fileParam)) return null;
  const dataRoot = getDataRoot();
  const activeJsonPath = resolveContainedFile(dataRoot, 'active.json');
  if (!activeJsonPath) return null;

  try {
    const activeRaw = await readFile(/*turbopackIgnore: true*/ activeJsonPath, 'utf-8');
    const active = JSON.parse(activeRaw) as { pmtilesFile?: string; pmtilesRelPath?: string };
    if (
      typeof active.pmtilesRelPath !== 'string'
      || typeof active.pmtilesFile !== 'string'
      || !SAFE_PMTILES_NAME_RE.test(active.pmtilesFile)
    ) {
      return null;
    }
    if (fileParam !== 'active.pmtiles' && fileParam !== active.pmtilesFile) {
      return null;
    }
    return resolveContainedFile(dataRoot, active.pmtilesRelPath);
  } catch {
    return null;
  }
}

function parseSingleRangeHeader(
  header: string,
  totalSize: number,
): { start: number; end: number } | 'invalid' {
  // Reject multi-range headers cleanly to avoid multipart complexity and amplification
  if (header.includes(',')) return 'invalid';
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return 'invalid';
  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return 'invalid';

  if (!rawStart) {
    const suffixLength = Number(rawEnd);
    if (!Number.isInteger(suffixLength) || suffixLength <= 0) return 'invalid';
    const clampedSuffix = Math.min(suffixLength, MAX_RANGE_CHUNK_BYTES);
    return { start: Math.max(0, totalSize - clampedSuffix), end: totalSize - 1 };
  }

  const start = Number(rawStart);
  const requestedEnd = rawEnd ? Number(rawEnd) : totalSize - 1;
  if (
    !Number.isInteger(start)
    || !Number.isInteger(requestedEnd)
    || start < 0
    || start >= totalSize
    || requestedEnd < start
  ) {
    return 'invalid';
  }
  const end = Math.min(requestedEnd, totalSize - 1, start + MAX_RANGE_CHUNK_BYTES - 1);
  return { start, end };
}

async function handle(req: NextRequest, fileParam: string, headOnly: boolean): Promise<Response> {
  const rl = checkRateLimit(getClientKey(req, 'tiles'), TILE_RATE_LIMIT_PER_MIN, 60_000);
  if (!rl.allowed) {
    return new Response(JSON.stringify({ error: 'RATE_LIMITED' }), {
      status: 429,
      headers: {
        'Content-Type': 'application/json',
        'Retry-After': String(rl.retryAfterSec),
      },
    });
  }

  if (!SAFE_PMTILES_NAME_RE.test(fileParam)) {
    return new Response(JSON.stringify({ error: 'INVALID_TILE_ARCHIVE' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const archivePath = await resolveActiveArchivePath(fileParam);
  if (!archivePath) {
    return new Response(JSON.stringify({ error: 'TILE_ARCHIVE_NOT_FOUND' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  let size: number;
  let mtimeMs: number;
  try {
    const st = statSync(/*turbopackIgnore: true*/ archivePath);
    if (!st.isFile() || st.size <= 0) throw new Error('Invalid file');
    size = st.size;
    mtimeMs = st.mtimeMs;
  } catch {
    return new Response(JSON.stringify({ error: 'TILE_ARCHIVE_NOT_FOUND' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const etag = `"${size.toString(16)}-${Math.floor(mtimeMs).toString(16)}"`;
  const baseHeaders = new Headers({
    'Accept-Ranges': 'bytes',
    'Content-Type': 'application/vnd.pmtiles',
    'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
    ETag: etag,
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
  });

  if (req.headers.get('if-none-match') === etag) {
    return new Response(null, { status: 304, headers: baseHeaders });
  }

  const rangeHeader = req.headers.get('range');
  if (rangeHeader) {
    const parsed = parseSingleRangeHeader(rangeHeader, size);
    if (parsed === 'invalid') {
      baseHeaders.set('Content-Range', `bytes */${size}`);
      return new Response(null, { status: 416, headers: baseHeaders });
    }
    const { start, end } = parsed;
    const chunkSize = end - start + 1;
    baseHeaders.set('Content-Range', `bytes ${start}-${end}/${size}`);
    baseHeaders.set('Content-Length', String(chunkSize));
    if (headOnly) {
      return new Response(null, { status: 206, headers: baseHeaders });
    }
    const stream = Readable.toWeb(
      createReadStream(/*turbopackIgnore: true*/ archivePath, { start, end }),
    ) as ReadableStream<Uint8Array>;
    return new Response(stream, { status: 206, headers: baseHeaders });
  }

  if (!headOnly && size > MAX_FULL_GET_BYTES) {
    baseHeaders.set('Content-Range', `bytes */${size}`);
    return new Response(JSON.stringify({ error: 'RANGE_HEADER_REQUIRED' }), {
      status: 416,
      headers: {
        ...Object.fromEntries(baseHeaders.entries()),
        'Content-Type': 'application/json',
      },
    });
  }

  baseHeaders.set('Content-Length', String(size));
  if (headOnly) {
    return new Response(null, { status: 200, headers: baseHeaders });
  }
  const stream = Readable.toWeb(
    createReadStream(/*turbopackIgnore: true*/ archivePath),
  ) as ReadableStream<Uint8Array>;
  return new Response(stream, { status: 200, headers: baseHeaders });
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ file: string }> },
): Promise<Response> {
  const { file } = await context.params;
  return handle(req, file, false);
}

export async function HEAD(
  req: NextRequest,
  context: { params: Promise<{ file: string }> },
): Promise<Response> {
  const { file } = await context.params;
  return handle(req, file, true);
}
