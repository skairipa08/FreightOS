import type { ProviderCapability, RoutingLocationInput, TollChargeEvent } from '@freightos/contracts';

function normalizeTollTaxBasis(raw: unknown): TollChargeEvent['taxBasis'] {
  const value = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  if (value === 'INCLUSIVE' || value === 'GROSS') return 'GROSS';
  if (value === 'EXCLUSIVE' || value === 'NET') return 'NET';
  if (value === 'EXEMPT') return 'EXEMPT';
  return 'UNKNOWN';
}
import { DEFAULT_PROVIDER_CAPABILITIES } from '../capabilities';
import { RoutingProviderError } from '../resilience';
import type {
  AdapterGeocodeResult,
  AdapterRouteLegInput,
  AdapterRouteLegResult,
  RoutingProviderAdapter,
} from './types';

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
    return this.options.baseUrl.replace(/\/$/, '');
  }

  private authHeaders(): Record<string, string> {
    return this.options.apiKey ? { Authorization: `Bearer ${this.options.apiKey}` } : {};
  }

  private async throwForErrorStatus(res: Response): Promise<never> {
    let detail = '';
    try {
      const body = (await res.json()) as { error?: string };
      if (typeof body?.error === 'string' && body.error.length > 0 && body.error.length <= 120) {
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
    return (await res.json()) as CustomGatewayHealth;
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
    return (await res.json()) as CustomGatewayProvenance;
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
    return (await res.json()) as AdapterGeocodeResult;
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
    const payload = (await res.json()) as AdapterRouteLegResult;
    if (!Array.isArray(payload.alternatives) || payload.alternatives.length === 0) {
      throw new RoutingProviderError(
        'DATA_COVERAGE_UNAVAILABLE',
        'CUSTOM',
        'Custom gateway returned no valid truck route alternatives',
        false,
        200,
      );
    }
    for (const alt of payload.alternatives) {
      if (!Array.isArray(alt.geometry) || alt.geometry.length < 2 || !(alt.distanceKm > 0)) {
        throw new RoutingProviderError(
          'UPSTREAM_ERROR',
          'CUSTOM',
          'Custom gateway returned malformed road geometry or non-positive distance',
          false,
          200,
        );
      }
      if (Array.isArray(alt.tollEvents)) {
        alt.tollEvents = alt.tollEvents.map((event) => ({
          ...event,
          taxBasis: normalizeTollTaxBasis(event.taxBasis),
        }));
      }
    }
    return payload;
  }
}
