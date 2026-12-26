import { realpathSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import type { NextRequest } from 'next/server';

const MAX_BUCKETS = 2048;
const buckets = new Map<string, { count: number; resetAt: number }>();

export interface RateLimitConfig {
  /** Only honor proxy forwarding headers when explicitly deployed behind a trusted reverse proxy. */
  trustProxy?: boolean;
  /** Number of trusted proxy hops to peel from the right of X-Forwarded-For (default: 1). */
  trustedProxyHops?: number;
}

/**
 * Resolves whether proxy forwarding headers may be trusted.
 * Default is strictly `false` (fail-closed against client-spoofed X-Forwarded-* headers).
 *
 * SECURITY BOUNDARY: Setting `MAP_TRUST_PROXY=true` alone does NOT establish proxy trust.
 * Forwarded headers (`X-Forwarded-For`, `X-Forwarded-Proto`, `X-Forwarded-Host`, `X-Real-IP`)
 * may ONLY be trusted when this application runs behind a verified, network-isolated ingress
 * that strips/overwrites client-supplied forwarding headers and blocks direct origin access.
 *
 * NOTE: The in-memory limiter below is PROCESS_LOCAL (single Node instance).
 * Multi-instance production deployments MUST enforce shared ingress-level rate limiting
 * (e.g. Caddy, Nginx, Cloudflare, or API gateway) in front of this app.
 */
export function isTrustedProxyEnabled(cfg?: RateLimitConfig): boolean {
  if (typeof cfg?.trustProxy === 'boolean') return cfg.trustProxy;
  return process.env.MAP_TRUST_PROXY === 'true';
}

function getTrustedProxyHops(cfg?: RateLimitConfig): number {
  const raw = cfg?.trustedProxyHops ?? Number(process.env.MAP_TRUSTED_PROXY_HOPS ?? 1);
  if (!Number.isInteger(raw) || raw < 1 || raw > 10) return 1;
  return raw;
}

/**
 * Extracts a bounded client identifier with explicit trusted-proxy boundary enforcement.
 * - When `MAP_TRUST_PROXY !== 'true'`, client-controlled `X-Forwarded-For` and `X-Real-IP`
 *   headers are IGNORED so spoofed headers cannot rotate buckets or bypass limits.
 * - When `MAP_TRUST_PROXY === 'true'`, peels `trustedProxyHops` entries from the RIGHT of
 *   `X-Forwarded-For` (the hop appended by our trusted ingress, not attacker-prepended values).
 */
export function getClientKey(req: NextRequest, scope: string, cfg?: RateLimitConfig): string {
  if (!isTrustedProxyEnabled(cfg)) {
    return `${scope}:direct`;
  }

  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) {
    const hops = fwd
      .split(',')
      .map(s => s.trim())
      .filter(s => s.length > 0 && s.length <= 64);
    if (hops.length > 0) {
      const idx = Math.max(0, hops.length - getTrustedProxyHops(cfg));
      return `${scope}:${hops[idx]}`;
    }
  }

  const realIp = req.headers.get('x-real-ip')?.trim().slice(0, 64);
  if (realIp) {
    return `${scope}:${realIp}`;
  }

  return `${scope}:proxy-unknown`;
}

/**
 * Bounded process-local sliding-window rate limiter protecting local/demo map endpoints.
 */
export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number,
): { allowed: boolean; retryAfterSec: number; scope: 'PROCESS_LOCAL' } {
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
    return { allowed: true, retryAfterSec: 0, scope: 'PROCESS_LOCAL' };
  }

  if (existing.count >= limit) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
      scope: 'PROCESS_LOCAL',
    };
  }

  existing.count += 1;
  return { allowed: true, retryAfterSec: 0, scope: 'PROCESS_LOCAL' };
}

/** Test-only helper to clear process-local limiter buckets between isolated tests. */
export function resetRateLimitBucketsForTest(): void {
  buckets.clear();
}

/**
 * Rejects cross-origin browser requests while allowing same-origin and direct server/CLI calls.
 * Validates the FULL origin tuple: scheme (http/https), hostname, and normalized port.
 *
 * Ignores `X-Forwarded-Host` and `X-Forwarded-Proto` unless `MAP_TRUST_PROXY === 'true'`.
 * Note: `MAP_TRUST_PROXY=true` alone does NOT establish proxy trust — it requires a verified,
 * network-isolated ingress that overwrites client forwarding headers and blocks direct access.
 */
export function isAllowedOrigin(req: NextRequest, cfg?: RateLimitConfig): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true;
  try {
    const parsedOrigin = new URL(origin);
    if (parsedOrigin.protocol !== 'http:' && parsedOrigin.protocol !== 'https:') {
      return false;
    }

    const trustProxy = isTrustedProxyEnabled(cfg);
    const rawHost = trustProxy
      ? (req.headers.get('x-forwarded-host') ?? req.headers.get('host'))
      : req.headers.get('host');
    if (!rawHost) return false;
    const host = rawHost.trim();
    if (!host || host.includes(',') || /\s/.test(host)) return false;

    let expectedScheme: string | null = null;
    if (trustProxy) {
      const fwdProto = req.headers.get('x-forwarded-proto')?.trim().toLowerCase();
      if (fwdProto) {
        if (fwdProto.includes(',')) return false;
        if (fwdProto === 'http' || fwdProto === 'https') expectedScheme = `${fwdProto}:`;
        else return false;
      }
    }
    if (!expectedScheme && typeof req.url === 'string' && req.url.length > 0) {
      try {
        const reqUrl = new URL(req.url);
        if (reqUrl.protocol === 'http:' || reqUrl.protocol === 'https:') {
          expectedScheme = reqUrl.protocol;
        }
      } catch {
        // Fall through to fail-closed return false
      }
    }
    if (!expectedScheme) return false;

    const expectedOrigin = new URL(`${expectedScheme}//${host}`);
    if (expectedOrigin.username || expectedOrigin.password) return false;

    return (
      parsedOrigin.protocol === expectedOrigin.protocol
      && parsedOrigin.hostname.toLowerCase() === expectedOrigin.hostname.toLowerCase()
      && parsedOrigin.port === expectedOrigin.port
    );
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
