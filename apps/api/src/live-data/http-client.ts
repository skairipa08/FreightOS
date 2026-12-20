import { createHash } from 'node:crypto';
import http from 'node:http';
import https from 'node:https';

export interface ResilientHttpRequest {
  url: string;
  method?: 'GET' | 'HEAD' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  maxRetries?: number;
  baseBackoffMs?: number;
  minIntervalMs?: number;
}

export interface ResilientHttpResponse {
  status: number;
  headers: Record<string, string>;
  body: Buffer;
  sha256: string;
  durationMs: number;
  attempts: number;
}

const DEFAULT_USER_AGENT = 'FreightOS-LiveData/1.0 (+https://github.com/skairipa08/FreightOS)';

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

function parseRetryAfterMs(headerVal: string | undefined): number | null {
  if (!headerVal) return null;
  const seconds = Number(headerVal.trim());
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(30_000, Math.round(seconds * 1000));
  }
  const dateMs = Date.parse(headerVal);
  if (Number.isFinite(dateMs)) {
    return Math.min(30_000, Math.max(0, dateMs - Date.now()));
  }
  return null;
}

function performSingleRequest(req: ResilientHttpRequest, redirectsLeft = 3): Promise<{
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
    const transport = target.protocol === 'https:' ? https : http;
    const method = req.method ?? 'GET';
    const bodyBuf = req.body !== undefined ? Buffer.from(req.body, 'utf-8') : undefined;
    const headers: Record<string, string> = {
      'User-Agent': DEFAULT_USER_AGENT,
      ...(req.headers ?? {}),
    };
    if (bodyBuf) {
      headers['Content-Length'] = String(bodyBuf.byteLength);
    }

    const clientReq = transport.request(
      {
        protocol: target.protocol,
        hostname: target.hostname,
        port: target.port || undefined,
        path: `${target.pathname}${target.search}`,
        method,
        headers,
        timeout: req.timeoutMs ?? 15_000,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const locationHeader = res.headers.location;
        if (
          redirectsLeft > 0
          && (status === 301 || status === 302 || status === 303 || status === 307 || status === 308)
          && typeof locationHeader === 'string'
        ) {
          res.resume();
          const nextUrl = new URL(locationHeader, target);
          if (target.protocol === 'https:' && nextUrl.protocol !== 'https:') {
            reject(new Error('INSECURE_REDIRECT_BLOCKED'));
            return;
          }
          performSingleRequest({ ...req, url: nextUrl.toString() }, redirectsLeft - 1)
            .then(resolve, reject);
          return;
        }
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer | string) => {
          chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
        });
        res.on('end', () => {
          const flatHeaders: Record<string, string> = {};
          for (const [k, v] of Object.entries(res.headers)) {
            if (typeof v === 'string') flatHeaders[k.toLowerCase()] = v;
            else if (Array.isArray(v)) flatHeaders[k.toLowerCase()] = v.join(', ');
          }
          resolve({
            status,
            headers: flatHeaders,
            body: method === 'HEAD' ? Buffer.alloc(0) : Buffer.concat(chunks),
          });
        });
      },
    );

    clientReq.on('timeout', () => {
      clientReq.destroy(new Error('HTTP_TIMEOUT'));
    });
    clientReq.on('error', reject);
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

  constructor(
    private readonly sleep: (ms: number) => Promise<void> = defaultSleep,
    private readonly executor: typeof performSingleRequest = performSingleRequest,
  ) {}

  async request(req: ResilientHttpRequest): Promise<ResilientHttpResponse> {
    const started = Date.now();
    const maxRetries = req.maxRetries ?? 2;
    const baseBackoffMs = req.baseBackoffMs ?? 400;
    const host = new URL(req.url).hostname;
    let lastError: unknown = null;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (req.minIntervalMs && req.minIntervalMs > 0) {
        const prev = this.lastCallByHost.get(host) ?? 0;
        const wait = prev + req.minIntervalMs - Date.now();
        if (wait > 0) await this.sleep(wait);
      }
      this.lastCallByHost.set(host, Date.now());

      try {
        const res = await this.executor(req);
        const retryableStatus = res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504;
        if (retryableStatus && attempt < maxRetries) {
          const retryAfter = parseRetryAfterMs(res.headers['retry-after']);
          const backoff = retryAfter ?? Math.round(baseBackoffMs * Math.pow(2, attempt) + Math.random() * 150);
          await this.sleep(backoff);
          continue;
        }
        return {
          status: res.status,
          headers: res.headers,
          body: res.body,
          sha256: sha256Hex(res.body),
          durationMs: Date.now() - started,
          attempts: attempt + 1,
        };
      } catch (err) {
        lastError = err;
        if (attempt < maxRetries) {
          const backoff = Math.round(baseBackoffMs * Math.pow(2, attempt) + Math.random() * 150);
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
