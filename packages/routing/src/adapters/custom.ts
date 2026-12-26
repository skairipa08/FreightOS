import type { ProviderCapability, RouteProvenanceEvidence, RoutingLocationInput } from '@freightos/contracts';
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
  expectedGatewayIdentity?: string;
  expectedDatasetId?: string;
  expectedDatasetChecksum?: string;
  allowedLicenses?: readonly string[];
  fetcher?: typeof fetch;
}

// F20: Only concrete, independently identifiable open licenses — generic 'COMMERCIAL_LICENSED' / 'ENTERPRISE_LICENSED' rejected!
export const PERMITTED_CUSTOM_LICENSES = new Set([
  'ODBL-1.0',
  'ODBL',
  'CC-BY-4.0',
  'CC-BY-SA-4.0',
]);

const MD5_HEX_RE = /^[a-f0-9]{32}$/i;
const SHA256_HEX_RE = /^[a-f0-9]{64}$/i;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function normalizeChecksum(val: unknown): { value: string; algorithm: 'MD5' | 'SHA256' } | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim().toLowerCase();
  if (SHA256_HEX_RE.test(trimmed)) return { value: trimmed, algorithm: 'SHA256' };
  if (MD5_HEX_RE.test(trimmed)) return { value: trimmed, algorithm: 'MD5' };
  return null;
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

export interface CustomProvenanceVerificationResult {
  verified: boolean;
  trustAnchorVerified: boolean;
  reasons: string[];
  gatewayIdentity: string | null;
  datasetId: string | null;
  datasetChecksum: string | null;
  checksumAlgorithm: 'MD5' | 'SHA256' | null;
  checksumVerifiedByComparison: boolean;
  license: string | null;
  checkedAt: string;
}

/**
 * F12/F16/F17/F20: Independently validate a custom gateway's identity, dataset ID, active pointer,
 * manifest, ACTUAL dataset checksum comparison against SERVER-CONTROLLED OUT-OF-BAND trust anchors,
 * and concrete permitted license allowlist.
 * Self-reported matching health/manifest/pointer checksums are NEVER sufficient without a trust anchor!
 */
export function verifyCustomGatewayProvenance(
  health: CustomGatewayHealth | null | undefined,
  provenance: CustomGatewayProvenance | null | undefined,
  options?: {
    expectedGatewayIdentity?: string;
    expectedDatasetId?: string;
    expectedDatasetChecksum?: string;
    allowedLicenses?: readonly string[];
    nowIso?: string;
  },
): CustomProvenanceVerificationResult {
  const checkedAt = options?.nowIso ?? new Date().toISOString();
  const reasons: string[] = [];
  const allowedLic = new Set(
    (options?.allowedLicenses ?? Array.from(PERMITTED_CUSTOM_LICENSES)).map((l) => l.trim().toUpperCase()),
  );

  if (!isPlainObject(health)) {
    return {
      verified: false,
      trustAnchorVerified: false,
      reasons: ['MISSING_HEALTH'],
      gatewayIdentity: null,
      datasetId: null,
      datasetChecksum: null,
      checksumAlgorithm: null,
      checksumVerifiedByComparison: false,
      license: null,
      checkedAt,
    };
  }
  if (!isPlainObject(provenance)) {
    return {
      verified: false,
      trustAnchorVerified: false,
      reasons: ['MISSING_PROVENANCE'],
      gatewayIdentity: null,
      datasetId: null,
      datasetChecksum: null,
      checksumAlgorithm: null,
      checksumVerifiedByComparison: false,
      license: null,
      checkedAt,
    };
  }

  if (typeof health.status !== 'string' || health.status.trim().toLowerCase() !== 'ok') {
    reasons.push('GATEWAY_NOT_HEALTHY');
  }
  if (health.localTilesReady !== true) reasons.push('LOCAL_TILES_NOT_READY');

  const gatewayIdentity =
    [health.engine, health.engineVersion]
      .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      .map((s) => s.trim())
      .join(':') || null;
  if (!gatewayIdentity) reasons.push('MISSING_GATEWAY_IDENTITY');

  const expectedGateway = options?.expectedGatewayIdentity?.trim() || null;
  if (!expectedGateway) {
    reasons.push('MISSING_TRUST_ANCHOR_GATEWAY_IDENTITY');
  } else if (gatewayIdentity !== expectedGateway) {
    reasons.push('GATEWAY_IDENTITY_MISMATCH');
  }

  const activePointer = isPlainObject(provenance.activePointer) ? provenance.activePointer : null;
  const manifest = isPlainObject(provenance.manifest) ? provenance.manifest : null;
  if (!activePointer || Object.keys(activePointer).length === 0) reasons.push('MALFORMED_ACTIVE_POINTER');
  if (!manifest || Object.keys(manifest).length === 0) reasons.push('MALFORMED_MANIFEST');

  const datasetId = typeof health.datasetId === 'string' && health.datasetId.trim() ? health.datasetId.trim() : null;
  const pointerDataset =
    activePointer && typeof activePointer.datasetId === 'string' && activePointer.datasetId.trim()
      ? activePointer.datasetId.trim()
      : null;
  const manifestDataset =
    manifest && typeof manifest.datasetId === 'string' && manifest.datasetId.trim()
      ? manifest.datasetId.trim()
      : null;

  if (!datasetId) reasons.push('MISSING_DATASET_ID');
  if (!pointerDataset) reasons.push('MISSING_POINTER_DATASET_ID');
  if (!manifestDataset) reasons.push('MISSING_MANIFEST_DATASET_ID');
  if (datasetId && pointerDataset && pointerDataset !== datasetId) reasons.push('DATASET_POINTER_MISMATCH');
  if (datasetId && manifestDataset && manifestDataset !== datasetId) reasons.push('DATASET_MANIFEST_MISMATCH');

  const expectedDatasetId = options?.expectedDatasetId?.trim() || null;
  if (expectedDatasetId && datasetId !== expectedDatasetId) {
    reasons.push('EXPECTED_DATASET_ID_MISMATCH');
  }

  const healthLicense = typeof health.license === 'string' && health.license.trim() ? health.license.trim() : null;
  const manifestLicense =
    manifest && typeof manifest.license === 'string' && manifest.license.trim() ? manifest.license.trim() : null;
  const effectiveLicense = healthLicense ?? manifestLicense;
  if (!healthLicense || !manifestLicense) {
    reasons.push('MISSING_LICENSE');
  } else if (healthLicense.toUpperCase() !== manifestLicense.toUpperCase()) {
    reasons.push('LICENSE_MANIFEST_MISMATCH');
  } else if (!allowedLic.has(healthLicense.toUpperCase())) {
    reasons.push('UNSUPPORTED_LICENSE');
  }

  if (typeof health.odblAttribution !== 'string' || !health.odblAttribution.trim()) {
    reasons.push('MISSING_ATTRIBUTION');
  }

  // Out-of-band trust anchor checksum is MANDATORY (self-reported matching checksums are NOT independent proof!)
  const healthChecksum = normalizeChecksum(health.osmMd5);
  const manifestChecksum = normalizeChecksum(manifest?.sha256 ?? manifest?.osmMd5 ?? manifest?.checksum);
  const pointerChecksum = normalizeChecksum(activePointer?.sha256 ?? activePointer?.osmMd5 ?? activePointer?.checksum);
  const expectedChecksum = options?.expectedDatasetChecksum
    ? normalizeChecksum(options.expectedDatasetChecksum)
    : null;

  let checksumVerifiedByComparison = false;
  let trustAnchorVerified = false;
  if (!options?.expectedDatasetChecksum) {
    reasons.push('MISSING_TRUST_ANCHOR_CHECKSUM');
  } else if (!expectedChecksum) {
    reasons.push('INVALID_EXPECTED_CHECKSUM');
  }
  if (!healthChecksum || !manifestChecksum || !pointerChecksum) {
    reasons.push('MISSING_OR_MALFORMED_DATASET_CHECKSUM');
  } else if (
    healthChecksum.algorithm !== manifestChecksum.algorithm ||
    healthChecksum.algorithm !== pointerChecksum.algorithm ||
    healthChecksum.value !== manifestChecksum.value ||
    healthChecksum.value !== pointerChecksum.value
  ) {
    reasons.push('DATASET_CHECKSUM_MISMATCH');
  } else if (!expectedChecksum) {
    // Self-reported match only — NOT independently verified!
  } else if (
    expectedChecksum.algorithm !== manifestChecksum.algorithm ||
    expectedChecksum.value !== manifestChecksum.value
  ) {
    reasons.push('EXPECTED_CHECKSUM_MISMATCH');
  } else {
    checksumVerifiedByComparison = true;
    trustAnchorVerified = Boolean(expectedGateway && gatewayIdentity === expectedGateway);
  }

  return {
    verified: reasons.length === 0 && trustAnchorVerified,
    trustAnchorVerified,
    reasons,
    gatewayIdentity,
    datasetId,
    datasetChecksum: manifestChecksum?.value ?? null,
    checksumAlgorithm: manifestChecksum?.algorithm ?? null,
    checksumVerifiedByComparison,
    license: effectiveLicense,
    checkedAt,
  };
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
    }

    // F16/F17: Runtime provenance verification bound directly into calculateTruckLeg() execution path.
    // Fails CLOSED to dataSourceKind='UNAVAILABLE' + CUSTOM_PROVENANCE_UNVERIFIED warning whenever
    // gateway identity, dataset ID, pointer, manifest, checksum comparison, or license fails!
    let evidence: RouteProvenanceEvidence;
    try {
      const [h, p] = await Promise.all([this.health(signal), this.provenance(signal)]);
      const check = verifyCustomGatewayProvenance(h, p, {
        expectedGatewayIdentity: this.options.expectedGatewayIdentity,
        expectedDatasetId: this.options.expectedDatasetId,
        expectedDatasetChecksum: this.options.expectedDatasetChecksum,
        allowedLicenses: this.options.allowedLicenses,
      });
      evidence = {
        verified: check.verified,
        trustAnchorVerified: check.trustAnchorVerified,
        gatewayIdentity: check.gatewayIdentity,
        datasetId: check.datasetId,
        datasetChecksum: check.datasetChecksum,
        checksumAlgorithm: check.checksumAlgorithm,
        checksumVerifiedByComparison: check.checksumVerifiedByComparison,
        license: check.license,
        checkedAt: check.checkedAt,
        reasons: check.reasons,
      };
    } catch {
      evidence = {
        verified: false,
        trustAnchorVerified: false,
        gatewayIdentity: null,
        datasetId: null,
        datasetChecksum: null,
        checksumAlgorithm: null,
        checksumVerifiedByComparison: false,
        license: null,
        checkedAt: new Date().toISOString(),
        reasons: ['PROVENANCE_FETCH_FAILED'],
      };
    }

    const extraWarnings = evidence.verified
      ? []
      : ['CUSTOM_PROVENANCE_UNVERIFIED', ...evidence.reasons.map((r) => `CUSTOM_PROVENANCE:${r}`)];

    return {
      ...payload,
      providerId: 'CUSTOM',
      dataSourceKind: evidence.verified ? 'LIVE_PROVIDER' : 'UNAVAILABLE',
      provenanceEvidence: evidence,
      alternatives: payload.alternatives.map((alt) => ({
        ...alt,
        warnings: Array.from(new Set([...(alt.warnings ?? []), ...extraWarnings])),
      })),
    };
  }
}
