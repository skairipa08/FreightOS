import type { ProviderCapability, RoutingLocationInput } from '@freightos/contracts';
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

  async geocode(location: RoutingLocationInput, signal: AbortSignal): Promise<AdapterGeocodeResult> {
    const base = this.requireBaseUrl();
    const res = await this.fetcher(`${base}/geocode`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(this.options.apiKey ? { Authorization: `Bearer ${this.options.apiKey}` } : {}),
      },
      body: JSON.stringify(location),
      signal,
    });
    if (res.status === 401 || res.status === 403) {
      throw new RoutingProviderError('AUTH_ERROR', 'CUSTOM', 'Custom gateway authentication failed', false, res.status);
    }
    if (res.status === 429) {
      throw new RoutingProviderError('RATE_LIMITED', 'CUSTOM', 'Custom gateway rate limit exceeded', true, 429);
    }
    if (!res.ok) {
      throw new RoutingProviderError('UPSTREAM_ERROR', 'CUSTOM', `Custom gateway HTTP ${res.status}`, true, res.status);
    }
    return (await res.json()) as AdapterGeocodeResult;
  }

  async calculateTruckLeg(input: AdapterRouteLegInput, signal: AbortSignal): Promise<AdapterRouteLegResult> {
    const base = this.requireBaseUrl();
    const res = await this.fetcher(`${base}/truck-routes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(this.options.apiKey ? { Authorization: `Bearer ${this.options.apiKey}` } : {}),
      },
      body: JSON.stringify(input),
      signal,
    });
    if (res.status === 401 || res.status === 403) {
      throw new RoutingProviderError('AUTH_ERROR', 'CUSTOM', 'Custom gateway authentication failed', false, res.status);
    }
    if (res.status === 429) {
      throw new RoutingProviderError('RATE_LIMITED', 'CUSTOM', 'Custom gateway rate limit exceeded', true, 429);
    }
    if (!res.ok) {
      throw new RoutingProviderError('UPSTREAM_ERROR', 'CUSTOM', `Custom gateway HTTP ${res.status}`, true, res.status);
    }
    return (await res.json()) as AdapterRouteLegResult;
  }
}
