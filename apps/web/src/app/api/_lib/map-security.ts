import { realpathSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import type { NextRequest } from 'next/server';

const MAX_BUCKETS = 2048;
const buckets = new Map<string, { count: number; resetAt: number }>();

/**
 * Extracts a bounded client identifier strictly for local rate-limit bucketing.
 */
export function getClientKey(req: NextRequest, scope: string): string {
  const fwd = req.headers.get('x-forwarded-for');
  const firstHop = fwd ? fwd.split(',')[0]?.trim().slice(0, 64) : '';
  const realIp = req.headers.get('x-real-ip')?.trim().slice(0, 64) ?? '';
  const ip = firstHop || realIp || 'loopback';
  return `${scope}:${ip}`;
}

/**
 * Bounded in-memory sliding-window rate limiter protecting local/self-hosted map endpoints.
 */
export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number,
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  if (buckets.size > MAX_BUCKETS) {
    for (const [k, v] of buckets) {
      if (v.resetAt <= now) buckets.delete(k);
    }
    if (buckets.size > MAX_BUCKETS) {
      const firstKey = buckets.keys().next().value;
      if (typeof firstKey === 'string') buckets.delete(firstKey);
    }
  }

  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }

  if (existing.count >= limit) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }

  existing.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

/**
 * Rejects cross-origin browser requests while allowing same-origin and direct server/CLI calls.
 */
export function isAllowedOrigin(req: NextRequest): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true;
  try {
    const parsedOrigin = new URL(origin);
    const reqHost = req.headers.get('x-forwarded-host') || req.headers.get('host');
    if (!reqHost) return false;
    return parsedOrigin.host.toLowerCase() === reqHost.toLowerCase();
  } catch {
    return false;
  }
}

/**
 * Safely reads a request body as JSON enforcing a hard byte ceiling before parsing.
 */
export async function readJsonWithLimit(
  req: NextRequest,
  maxBytes: number,
): Promise<{ ok: true; data: unknown } | { ok: false; status: 400 | 413; error: string }> {
  const contentLength = req.headers.get('content-length');
  if (contentLength) {
    const parsedLen = Number(contentLength);
    if (Number.isFinite(parsedLen) && parsedLen > maxBytes) {
      return { ok: false, status: 413, error: 'PAYLOAD_TOO_LARGE' };
    }
  }

  const reader = req.body?.getReader();
  if (!reader) {
    return { ok: false, status: 400, error: 'INVALID_JSON' };
  }

  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return { ok: false, status: 413, error: 'PAYLOAD_TOO_LARGE' };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, status: 400, error: 'INVALID_JSON' };
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(merged);
    return { ok: true, data: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, status: 400, error: 'INVALID_JSON' };
  }
}

/**
 * Resolves `relPath` strictly inside `dataRoot` and verifies realpath containment against symlink escapes.
 */
export function resolveContainedFile(dataRoot: string, relPath: string): string | null {
  const normalizedRoot = resolve(/*turbopackIgnore: true*/ dataRoot);
  const candidate = resolve(/*turbopackIgnore: true*/ normalizedRoot, relPath);
  const rootPrefix = normalizedRoot.endsWith(sep) ? normalizedRoot : normalizedRoot + sep;
  if (!candidate.startsWith(rootPrefix)) return null;
  try {
    const realRoot = realpathSync(/*turbopackIgnore: true*/ normalizedRoot);
    const realCandidate = realpathSync(/*turbopackIgnore: true*/ candidate);
    const realPrefix = realRoot.endsWith(sep) ? realRoot : realRoot + sep;
    if (!realCandidate.startsWith(realPrefix)) return null;
    return realCandidate;
  } catch {
    return null;
  }
}

export const SAFE_PMTILES_NAME_RE = /^(?!.*\.\.)[a-zA-Z0-9][a-zA-Z0-9._-]{0,80}\.pmtiles$/;
