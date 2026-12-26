import { createReadStream, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Readable } from 'node:stream';
import type { NextRequest } from 'next/server';
import {
  checkRateLimit,
  getClientKey,
  isTrustedProxyEnabled,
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

interface ResolvedActiveArchive {
  path: string;
  datasetId: string;
  shaShort: string;
  isMutableAlias: boolean;
}

/**
 * Strictly serves ONLY the active PMTiles archive declared in `active.json`
 * (or the `active.pmtiles` mutable alias), with symlink-safe realpath containment.
 */
async function resolveActiveArchivePath(fileParam: string): Promise<ResolvedActiveArchive | null> {
  if (!SAFE_PMTILES_NAME_RE.test(fileParam)) return null;
  const dataRoot = getDataRoot();
  const activeJsonPath = resolveContainedFile(dataRoot, 'active.json');
  if (!activeJsonPath) return null;

  try {
    const activeRaw = await readFile(/*turbopackIgnore: true*/ activeJsonPath, 'utf-8');
    const active = JSON.parse(activeRaw) as {
      datasetId?: string;
      pmtilesFile?: string;
      pmtilesRelPath?: string;
      pmtilesSha256?: string;
    };
    if (
      typeof active.pmtilesRelPath !== 'string'
      || typeof active.pmtilesFile !== 'string'
      || typeof active.pmtilesSha256 !== 'string'
      || !SAFE_PMTILES_NAME_RE.test(active.pmtilesFile)
    ) {
      return null;
    }
    const isMutableAlias = fileParam === 'active.pmtiles';
    if (!isMutableAlias && fileParam !== active.pmtilesFile) {
      return null;
    }
    const realPath = resolveContainedFile(dataRoot, active.pmtilesRelPath);
    if (!realPath) return null;
    return {
      path: realPath,
      datasetId: typeof active.datasetId === 'string' ? active.datasetId : 'active',
      shaShort: active.pmtilesSha256.slice(0, 12),
      isMutableAlias,
    };
  } catch {
    return null;
  }
}

function parseSingleRangeHeader(
  header: string,
  totalSize: number,
): { start: number; end: number } | 'invalid' {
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
        'X-RateLimit-Scope': rl.scope,
      },
    });
  }

  if (!SAFE_PMTILES_NAME_RE.test(fileParam)) {
    return new Response(JSON.stringify({ error: 'INVALID_TILE_ARCHIVE' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const resolved = await resolveActiveArchivePath(fileParam);
  if (!resolved) {
    return new Response(JSON.stringify({ error: 'TILE_ARCHIVE_NOT_FOUND' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // Reject mismatched immutable version query parameter so clients never mix byte ranges across datasets
  const requestedVersion = req.nextUrl.searchParams.get('v');
  if (requestedVersion && requestedVersion !== resolved.shaShort) {
    return new Response(JSON.stringify({ error: 'DATASET_VERSION_MISMATCH' }), {
      status: 409,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'X-FreightOS-Dataset-Version': resolved.shaShort,
      },
    });
  }

  let size: number;
  let mtimeMs: number;
  try {
    const st = statSync(/*turbopackIgnore: true*/ resolved.path);
    if (!st.isFile() || st.size <= 0) throw new Error('Invalid file');
    size = st.size;
    mtimeMs = st.mtimeMs;
  } catch {
    return new Response(JSON.stringify({ error: 'TILE_ARCHIVE_NOT_FOUND' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // Strong content-tied ETag incorporating the archive SHA-256 prefix so swaps always invalidate ranges
  const etag = `"${resolved.shaShort}-${size.toString(16)}-${Math.floor(mtimeMs).toString(16)}"`;
  // Mutable alias MUST revalidate on every request; version-pinned URLs are safely immutable.
  const isImmutable = !resolved.isMutableAlias && requestedVersion === resolved.shaShort;
  const cacheControl = isImmutable
    ? 'public, max-age=31536000, immutable'
    : 'public, no-cache, must-revalidate';

  const baseHeaders = new Headers({
    'Accept-Ranges': 'bytes',
    'Content-Type': 'application/vnd.pmtiles',
    'Cache-Control': cacheControl,
    ETag: etag,
    'X-FreightOS-Dataset-Id': resolved.datasetId,
    'X-FreightOS-Dataset-Version': resolved.shaShort,
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'X-RateLimit-Scope': isTrustedProxyEnabled() ? 'PROCESS_LOCAL_TRUSTED_PROXY' : 'PROCESS_LOCAL_DIRECT',
  });

  if (req.headers.get('if-none-match') === etag) {
    return new Response(null, { status: 304, headers: baseHeaders });
  }

  const rangeHeader = req.headers.get('range');
  const ifRange = req.headers.get('if-range');
  // Per RFC 9110: if If-Range does not match the current strong ETag, never return stale 206 partial bytes
  const staleIfRange = Boolean(rangeHeader && ifRange && ifRange.trim() !== etag);

  if (rangeHeader && !staleIfRange) {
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
      createReadStream(/*turbopackIgnore: true*/ resolved.path, { start, end }),
    ) as ReadableStream<Uint8Array>;
    return new Response(stream, { status: 206, headers: baseHeaders });
  }

  if (staleIfRange && size > MAX_FULL_GET_BYTES) {
    return new Response(JSON.stringify({ error: 'STALE_RANGE_VERSION' }), {
      status: 412,
      headers: {
        ...Object.fromEntries(baseHeaders.entries()),
        'Content-Type': 'application/json',
      },
    });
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
    createReadStream(/*turbopackIgnore: true*/ resolved.path),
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
