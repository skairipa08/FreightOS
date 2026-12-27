import { providerJson } from '../provider-json';
import { z } from 'zod';
import { resolvedLocationSchema, geocodingCandidateSchema, tollChargeEventSchema } from '@freightos/contracts';
import type { ProviderCapability, RoutingLocationInput } from '@freightos/contracts';
import { DEFAULT_PROVIDER_CAPABILITIES } from '../capabilities';
import { RoutingProviderError } from '../resilience';
import type {
  AdapterGeocodeResult,
  AdapterRouteLegInput,
  AdapterRouteLegResult,
  RoutingProviderAdapter,
} from './types';

const geocode = z.object({
  status: z.enum(['RESOLVED', 'AMBIGUOUS', 'APPROXIMATE', 'UNAVAILABLE']),
  location: resolvedLocationSchema, alternatives: z.array(geocodingCandidateSchema).max(100),
  warnings: z.array(z.string()).max(100),
});

export interface CustomAdapterOptions {
  baseUrl?: string;
  apiKey?: string;
  fetcher?: typeof fetch;
}

export interface CustomGatewayHealth {
  status: string;
  localTilesReady: boolean;
  engine?: string;
  engineVersion?: string;
  datasetId?: string;
  region?: string;
  regionLabel?: string;
  tileCount?: number;
  osmMd5?: string;
  osmMd5Verified?: boolean;
  tollArchiveAttached?: boolean;
  restrictionCsvAttached?: boolean;
  license?: string;
  odblAttribution?: string;
  uptimeSec?: number;
}

export interface CustomGatewayProvenance {
  activePointer: Record<string, unknown>;
  previousPointer: Record<string, unknown> | null;
  rollbackAvailable: boolean;
  manifest: Record<string, unknown>;
  tollArchiveAttached: boolean;
  restrictionCsvAttached: boolean;
}

export class CustomRoutingAdapter implements RoutingProviderAdapter {
  readonly providerId = 'CUSTOM' as const;
  readonly providerVersion = 'custom-gateway-v1';
  private readonly fetcher: typeof fetch;

  constructor(private readonly options: CustomAdapterOptions = {}) {
    this.fetcher = options.fetcher ?? fetch;
  }

  getCapability(): ProviderCapability {
    return {
      ...DEFAULT_PROVIDER_CAPABILITIES.CUSTOM,
      configured: Boolean(this.options.baseUrl),
    };
  }

  private requireBaseUrl(): string {
    if (!this.options.baseUrl) {
      throw new RoutingProviderError('PROVIDER_UNCONFIGURED', 'CUSTOM', 'CUSTOM_ROUTING_BASE_URL is not configured', false);
    }
    const target = new URL(this.options.baseUrl);
    const local = ['localhost', '127.0.0.1', '[::1]', 'valhalla-gateway'].includes(target.hostname);
    if (target.username || target.password || target.search || target.hash ||
        (target.protocol !== 'https:' && !(local && target.protocol === 'http:' && target.port))) {
      throw new RoutingProviderError('PROVIDER_UNCONFIGURED', 'CUSTOM', 'Invalid gateway origin', false);
    }
    return this.options.baseUrl.replace(/\/$/, '');
  }

  private authHeaders(): Record<string, string> {
    return this.options.apiKey ? { Authorization: `Bearer ${this.options.apiKey}` } : {};
  }

  private async throwForErrorStatus(res: Response): Promise<never> {
    let detail = '';
    try {
      const body = (await providerJson(res)) as { error?: string };
      if (typeof body?.error === 'string' && /^[A-Z][A-Z0-9_]{1,63}$/.test(body.error)) {
        detail = `: ${body.error}`;
      }
    } catch {
      // ignore non-JSON error body
    }
    if (res.status === 401 || res.status === 403) {
      throw new RoutingProviderError('AUTH_ERROR', 'CUSTOM', `Custom gateway authentication failed${detail}`, false, res.status);
    }
    if (res.status === 429) {
      throw new RoutingProviderError('RATE_LIMITED', 'CUSTOM', `Custom gateway rate limit exceeded${detail}`, true, 429);
    }
    if (res.status === 422) {
      throw new RoutingProviderError(
        'DATA_COVERAGE_UNAVAILABLE',
        'CUSTOM',
        `Custom gateway rejected route/coverage request${detail}`,
        false,
        422,
      );
    }
    throw new RoutingProviderError('UPSTREAM_ERROR', 'CUSTOM', `Custom gateway HTTP ${res.status}${detail}`, true, res.status);
  }

  async health(signal?: AbortSignal): Promise<CustomGatewayHealth> {
    const base = this.requireBaseUrl();
    const res = await this.fetcher(`${base}/health`, {
      method: 'GET',
      redirect: 'error',
      headers: { Accept: 'application/json' },
      signal,
    });
    if (!res.ok) {
      await this.throwForErrorStatus(res);
    }
    return (await providerJson(res)) as CustomGatewayHealth;
  }

  async provenance(signal?: AbortSignal): Promise<CustomGatewayProvenance> {
    const base = this.requireBaseUrl();
    const res = await this.fetcher(`${base}/provenance`, {
      method: 'GET',
      redirect: 'error',
      headers: { Accept: 'application/json', ...this.authHeaders() },
      signal,
    });
    if (!res.ok) {
      await this.throwForErrorStatus(res);
    }
    return (await providerJson(res)) as CustomGatewayProvenance;
  }

  async geocode(location: RoutingLocationInput, signal: AbortSignal): Promise<AdapterGeocodeResult> {
    const base = this.requireBaseUrl();
    const res = await this.fetcher(`${base}/geocode`, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        ...this.authHeaders(),
      },
      body: JSON.stringify(location),
      signal,
    });
    if (!res.ok) {
      await this.throwForErrorStatus(res);
    }
    const parsed = geocode.safeParse(await providerJson(res));
    if (!parsed.success || parsed.data.location.geocodingProvider !== 'CUSTOM')
      throw new RoutingProviderError('UPSTREAM_ERROR', 'CUSTOM', 'Invalid geocoding response', false);
    return parsed.data;
  }

  async calculateTruckLeg(input: AdapterRouteLegInput, signal: AbortSignal): Promise<AdapterRouteLegResult> {
    const base = this.requireBaseUrl();
    const res = await this.fetcher(`${base}/truck-routes`, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        ...this.authHeaders(),
      },
      body: JSON.stringify(input),
      signal,
    });
    if (!res.ok) {
      await this.throwForErrorStatus(res);
    }
    const payload = (await providerJson(res)) as AdapterRouteLegResult;
    if (!Array.isArray(payload.alternatives) || payload.alternatives.length === 0) {
      throw new RoutingProviderError(
        'DATA_COVERAGE_UNAVAILABLE',
        'CUSTOM',
        'Custom gateway returned no valid truck route alternatives',
        false,
        200,
      );
    }
    if (payload.providerId !== 'CUSTOM' || payload.dataSourceKind !== 'LIVE_PROVIDER' ||
        typeof payload.providerVersion !== 'string' || !payload.providerVersion.trim() || payload.alternatives.length > 32)
      throw new RoutingProviderError('UPSTREAM_ERROR', 'CUSTOM', 'Invalid route provenance', false);
    for (const alt of payload.alternatives) {
      if (!Array.isArray(alt.geometry) || alt.geometry.length < 2 ||
          !alt.geometry.every(p => Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Math.abs(p[0]) <= 180 &&
            Number.isFinite(p[1]) && Math.abs(p[1]) <= 90) ||
          !Number.isFinite(alt.distanceKm) || alt.distanceKm <= 0 || !Number.isFinite(alt.drivingMinutes) || alt.drivingMinutes < 0 ||
          !Array.isArray(alt.segments) || alt.segments.some(s => !Number.isFinite(s.distanceKm) || s.distanceKm < 0 ||
            !Number.isFinite(s.drivingMinutes) || s.drivingMinutes < 0) ||
          !Array.isArray(alt.tollEvents) || alt.tollEvents.some(event => !tollChargeEventSchema.safeParse(event).success)) {
        throw new RoutingProviderError(
          'UPSTREAM_ERROR',
          'CUSTOM',
          'Custom gateway returned malformed road geometry or non-positive distance',
          false,
          200,
        );
      }
    }
    return payload;
  }
}
