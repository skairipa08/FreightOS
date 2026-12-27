import { createHash } from 'node:crypto';
import http from 'node:http';
import https from 'node:https';

export interface ResilientHttpRequest {
  url: string;
  method?: 'GET' | 'HEAD' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  totalDeadlineMs?: number;
  maxResponseBytes?: number;
  allowedRedirectHosts?: readonly string[];
  maxRetries?: number;
  baseBackoffMs?: number;
  minIntervalMs?: number;
  maxRetryAfterMs?: number;
}

export interface ResilientHttpResponse {
  status: number;
  headers: Record<string, string>;
  body: Buffer;
  sha256: string;
  durationMs: number;
  attempts: number;
}

export class RetryAfterExceededError extends Error {
  constructor(public readonly retryAfterMs: number) {
    super(`RATE_LIMITED_RETRY_AFTER_EXCEEDED:${retryAfterMs}ms`);
    this.name = 'RetryAfterExceededError';
  }
}

const DEFAULT_USER_AGENT = 'FreightOS-LiveData/1.0 (+https://github.com/skairipa08/FreightOS)';
const DEFAULT_MAX_RESPONSE_BYTES = 10 * 1024 * 1024; // 10 MiB hard cap
const PUBLIC_HEADERS = new Set(['accept', 'accept-language', 'user-agent']);

export function sha256Hex(input: Buffer | string): string {
  return createHash('sha256').update(input).digest('hex');
}

export function sanitizeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return raw
    .replace(/([?&](?:api_?key|apikey|token|key|secret|password)=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]')
    .slice(0, 480);
}

/**
 * Parses full RFC 9110 Retry-After delay (delta-seconds or HTTP-date) without silent clamping.
 */
export function parseRetryAfterMs(headerVal: string | undefined, nowMs: number = Date.now()): number | null {
  if (!headerVal) return null;
  const trimmed = headerVal.trim();
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return seconds * 1000;
    }
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    return Math.max(0, dateMs - nowMs);
  }
  return null;
}

function stripSensitiveHeaders(headers: Record<string, string>): Record<string, string> {
  const cleaned: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    if (PUBLIC_HEADERS.has(k.toLowerCase())) {
      cleaned[k] = v;
    }
  }
  return cleaned;
}

function isRedirectHostAllowed(originHost: string, nextHost: string, allowList?: readonly string[]): boolean {
  const normNext = nextHost.toLowerCase();
  if (normNext === originHost.toLowerCase()) return true;
  if (!allowList || allowList.length === 0) return false;
  return allowList.some((allowed) => {
    const a = allowed.toLowerCase();
    return normNext === a || (a.startsWith('.') && normNext.endsWith(a));
  });
}

function performSingleRequest(
  req: ResilientHttpRequest,
  redirectsLeft = 3,
  initialOrigin?: string,
  deadlineAtMs?: number,
): Promise<{
  status: number;
  headers: Record<string, string>;
  body: Buffer;
}> {
  return new Promise((resolve, reject) => {
    const target = new URL(req.url);
    if (target.protocol !== 'https:' && target.protocol !== 'http:') {
      reject(new Error(`UNSUPPORTED_PROTOCOL:${target.protocol}`));
      return;
    }
    const originHost = initialOrigin ?? target.hostname;
    const effectiveDeadline = deadlineAtMs ?? (Date.now() + (req.totalDeadlineMs ?? Math.max((req.timeoutMs ?? 15_000) * 2, 20_000)));
    const remainingMs = effectiveDeadline - Date.now();
    if (remainingMs <= 0) {
      reject(new Error('HTTP_TOTAL_DEADLINE_EXCEEDED'));
      return;
    }

    const transport = target.protocol === 'https:' ? https : http;
    const method = req.method ?? 'GET';
    const bodyBuf = req.body !== undefined ? Buffer.from(req.body, 'utf-8') : undefined;
    const maxBytes = Math.min(req.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES, DEFAULT_MAX_RESPONSE_BYTES);
    const headers: Record<string, string> = {
      'User-Agent': DEFAULT_USER_AGENT,
      ...(req.headers ?? {}),
    };
    if (bodyBuf) {
      headers['Content-Length'] = String(bodyBuf.byteLength);
    }

    let settled = false;
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadlineTimer);
      fn();
    };

    const clientReq = transport.request(
      {
        protocol: target.protocol,
        hostname: target.hostname,
        port: target.port || undefined,
        path: `${target.pathname}${target.search}`,
        method,
        headers,
        timeout: Math.min(req.timeoutMs ?? 15_000, remainingMs),
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const locationHeader = res.headers.location;
        if (
          redirectsLeft > 0
          && (status === 301 || status === 302 || status === 303 || status === 307 || status === 308)
          && typeof locationHeader === 'string'
        ) {
          res.destroy();
          let nextUrl: URL;
          try {
            nextUrl = new URL(locationHeader, target);
          } catch {
            done(() => reject(new Error('INVALID_REDIRECT_URL')));
            return;
          }
          if (method === 'POST' || bodyBuf || nextUrl.username || nextUrl.password ||
              (target.protocol === 'https:' && nextUrl.protocol !== 'https:') ||
              (nextUrl.port !== target.port && !['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname))) {
            done(() => reject(new Error('INSECURE_REDIRECT_BLOCKED')));
            return;
          }
          if (!isRedirectHostAllowed(originHost, nextUrl.hostname, req.allowedRedirectHosts)) {
            done(() => reject(new Error(`REDIRECT_HOST_BLOCKED:${nextUrl.hostname}`)));
            return;
          }
          const crossOrigin = nextUrl.origin !== target.origin;
          const nextHeaders = crossOrigin ? stripSensitiveHeaders(req.headers ?? {}) : req.headers;
          clearTimeout(deadlineTimer);
          performSingleRequest(
            { ...req, url: nextUrl.toString(), headers: nextHeaders },
            redirectsLeft - 1,
            originHost,
            effectiveDeadline,
          ).then(
            (val) => done(() => resolve(val)),
            (err) => done(() => reject(err)),
          );
          return;
        }

        const chunks: Buffer[] = [];
        let receivedBytes = 0;
        res.on('data', (chunk: Buffer | string) => {
          const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
          receivedBytes += buf.byteLength;
          if (receivedBytes > maxBytes) {
            const tooLargeErr = new Error(`RESPONSE_TOO_LARGE:${maxBytes}`);
            done(() => reject(tooLargeErr));
            res.destroy();
            clientReq.destroy();
            return;
          }
          chunks.push(buf);
        });
        res.on('end', () => {
          const flatHeaders: Record<string, string> = {};
          for (const [k, v] of Object.entries(res.headers)) {
            if (typeof v === 'string') flatHeaders[k.toLowerCase()] = v;
            else if (Array.isArray(v)) flatHeaders[k.toLowerCase()] = v.join(', ');
          }
          done(() =>
            resolve({
              status,
              headers: flatHeaders,
              body: method === 'HEAD' ? Buffer.alloc(0) : Buffer.concat(chunks),
            }),
          );
        });
        res.on('error', (err) => done(() => reject(err)));
      },
    );

    const deadlineTimer = setTimeout(() => {
      clientReq.destroy(new Error('HTTP_TOTAL_DEADLINE_EXCEEDED'));
    }, remainingMs);
    deadlineTimer.unref?.();

    clientReq.on('timeout', () => {
      clientReq.destroy(new Error('HTTP_TIMEOUT'));
    });
    clientReq.on('error', (err) => done(() => reject(err)));
    if (bodyBuf) {
      clientReq.write(bodyBuf);
    }
    clientReq.end();
  });
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class ResilientHttpClient {
  private readonly lastCallByHost = new Map<string, number>();
  private readonly hostQueue = new Map<string, Promise<void>>();

  constructor(
    private readonly sleep: (ms: number) => Promise<void> = defaultSleep,
    private readonly executor: typeof performSingleRequest = performSingleRequest,
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * Serializes rate-limit slot acquisition per host so concurrent callers
   * strictly respect `minIntervalMs` and cannot burst past provider limits.
   */
  private async acquireRateLimitSlot(host: string, minIntervalMs: number, deadline: number): Promise<void> {
    const prevChain = this.hostQueue.get(host) ?? Promise.resolve();
    let release!: () => void;
    const myTurn = new Promise<void>((resolve) => {
      release = resolve;
    });
    const nextChain = prevChain.then(() => myTurn);
    this.hostQueue.set(host, nextChain);
    await prevChain;
    try {
      const prevAt = this.lastCallByHost.get(host) ?? 0;
      const waitMs = prevAt + minIntervalMs - this.now();
      if (this.now() + Math.max(0, waitMs) >= deadline) throw new Error('HTTP_TOTAL_DEADLINE_EXCEEDED');
      if (waitMs > 0) {
        await this.sleep(waitMs);
      }
      this.lastCallByHost.set(host, this.now());
    } finally {
      release();
      if (this.hostQueue.get(host) === nextChain) {
        this.hostQueue.delete(host);
      }
    }
  }

  async request(req: ResilientHttpRequest): Promise<ResilientHttpResponse> {
    const started = this.now();
    const url = new URL(req.url);
    if (url.username || url.password || url.hash || (url.protocol !== 'https:' &&
        !(url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]', 'valhalla-gateway'].includes(url.hostname) && url.port)))
      throw new Error('INVALID_PROVIDER_DESTINATION');
    if (!Number.isInteger(req.maxRetries ?? 2) || (req.maxRetries ?? 2) < 0 || (req.maxRetries ?? 2) > 5)
      throw new Error('INVALID_PROVIDER_RETRIES');
    const maxRetries = req.method === 'POST' || req.body !== undefined ? 0 : req.maxRetries ?? 2;
    const baseBackoffMs = req.baseBackoffMs ?? 400;
    const maxRetryAfterMs = req.maxRetryAfterMs ?? 60_000;
    const totalDeadlineMs = req.totalDeadlineMs ?? Math.max((req.timeoutMs ?? 15_000) * 2, 20_000);
    const deadlineAt = started + totalDeadlineMs;
    const host = new URL(req.url).hostname.toLowerCase();
    let lastError: unknown = null;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (this.now() >= deadlineAt) {
        throw new Error('HTTP_TOTAL_DEADLINE_EXCEEDED');
      }
      if (req.minIntervalMs && req.minIntervalMs > 0) {
        await this.acquireRateLimitSlot(host, req.minIntervalMs, deadlineAt);
      } else {
        this.lastCallByHost.set(host, this.now());
      }

      try {
        const res = await this.executor(req, 3, host, deadlineAt);
        const retryableStatus = res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504;
        if (retryableStatus) {
          const retryAfter = parseRetryAfterMs(res.headers['retry-after'], this.now());
          if (retryAfter !== null) {
            const remaining = deadlineAt - this.now();
            // Honor full Retry-After: never retry prematurely before server-requested wait expires.
            if (retryAfter > maxRetryAfterMs || retryAfter > remaining) {
              throw new RetryAfterExceededError(retryAfter);
            }
          }
          if (attempt < maxRetries) {
            const backoff = retryAfter ?? Math.round(baseBackoffMs * Math.pow(2, attempt) + Math.random() * 150);
            if (this.now() + backoff >= deadlineAt) {
              throw new Error('HTTP_TOTAL_DEADLINE_EXCEEDED');
            }
            await this.sleep(backoff);
            continue;
          }
        }
        return {
          status: res.status,
          headers: res.headers,
          body: res.body,
          sha256: sha256Hex(res.body),
          durationMs: this.now() - started,
          attempts: attempt + 1,
        };
      } catch (err) {
        if (err instanceof RetryAfterExceededError) {
          throw err;
        }
        lastError = err;
        const msg = err instanceof Error ? err.message : '';
        // Non-retryable safety rejections fail closed immediately.
        if (
          msg.startsWith('REDIRECT_HOST_BLOCKED')
          || msg.startsWith('INSECURE_REDIRECT_BLOCKED')
          || msg.startsWith('RESPONSE_TOO_LARGE')
          || msg === 'HTTP_TOTAL_DEADLINE_EXCEEDED'
          || msg.startsWith('UNSUPPORTED_PROTOCOL')
        ) {
          throw new Error(sanitizeErrorMessage(err));
        }
        if (attempt < maxRetries) {
          const backoff = Math.round(baseBackoffMs * Math.pow(2, attempt) + Math.random() * 150);
          if (this.now() + backoff >= deadlineAt) {
            break;
          }
          await this.sleep(backoff);
          continue;
        }
      }
    }

    throw lastError instanceof Error
      ? new Error(sanitizeErrorMessage(lastError))
      : new Error('HTTP_REQUEST_FAILED');
  }
}
