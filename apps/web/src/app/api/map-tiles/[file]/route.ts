import { createReadStream, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import type { NextRequest } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SAFE_FILE_RE = /^[a-zA-Z0-9._-]+\.pmtiles$/;

function getDataRoot(): string {
  return resolve(/*turbopackIgnore: true*/ process.env.MAP_TILES_DATA_DIR || 'D:/FreightOS-map-data');
}

async function resolveSafeArchivePath(fileParam: string): Promise<string | null> {
  if (!SAFE_FILE_RE.test(fileParam)) return null;
  const dataRoot = getDataRoot();

  // First try resolving via active.json when requesting the active alias or matching filename
  try {
    const activeRaw = await readFile(resolve(dataRoot, 'active.json'), 'utf-8');
    const active = JSON.parse(activeRaw) as { pmtilesFile?: string; pmtilesRelPath?: string };
    if (
      active.pmtilesRelPath
      && (fileParam === 'active.pmtiles' || fileParam === active.pmtilesFile)
    ) {
      const candidate = resolve(dataRoot, active.pmtilesRelPath);
      if (candidate.startsWith(dataRoot + sep)) {
        return candidate;
      }
    }
  } catch {
    // Fall through to direct datasets lookup only if active.json is missing
  }

  // Direct lookup inside data root (strictly contained)
  const direct = resolve(dataRoot, fileParam);
  if (!direct.startsWith(dataRoot + sep)) return null;
  return direct;
}

function parseRangeHeader(header: string, totalSize: number): { start: number; end: number } | 'invalid' {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return 'invalid';
  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return 'invalid';

  if (!rawStart) {
    const suffixLength = Number(rawEnd);
    if (!Number.isInteger(suffixLength) || suffixLength <= 0) return 'invalid';
    return { start: Math.max(0, totalSize - suffixLength), end: totalSize - 1 };
  }

  const start = Number(rawStart);
  const end = rawEnd ? Number(rawEnd) : totalSize - 1;
  if (
    !Number.isInteger(start)
    || !Number.isInteger(end)
    || start < 0
    || start >= totalSize
    || end < start
  ) {
    return 'invalid';
  }
  return { start, end: Math.min(end, totalSize - 1) };
}

async function handle(req: NextRequest, fileParam: string, headOnly: boolean): Promise<Response> {
  const archivePath = await resolveSafeArchivePath(fileParam);
  if (!archivePath) {
    return new Response(JSON.stringify({ error: 'INVALID_TILE_ARCHIVE' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  let size: number;
  let mtimeMs: number;
  try {
    const st = statSync(/*turbopackIgnore: true*/ archivePath);
    if (!st.isFile()) throw new Error('Not a file');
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
  });

  if (req.headers.get('if-none-match') === etag) {
    return new Response(null, { status: 304, headers: baseHeaders });
  }

  const rangeHeader = req.headers.get('range');
  if (rangeHeader) {
    const parsed = parseRangeHeader(rangeHeader, size);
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
    const stream = Readable.toWeb(createReadStream(/*turbopackIgnore: true*/ archivePath, { start, end })) as ReadableStream<Uint8Array>;
    return new Response(stream, { status: 206, headers: baseHeaders });
  }

  baseHeaders.set('Content-Length', String(size));
  if (headOnly) {
    return new Response(null, { status: 200, headers: baseHeaders });
  }
  const stream = Readable.toWeb(createReadStream(/*turbopackIgnore: true*/ archivePath)) as ReadableStream<Uint8Array>;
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
