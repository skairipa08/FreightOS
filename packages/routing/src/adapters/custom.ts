import { providerJson } from '../provider-json';
import { z } from 'zod';
import { resolvedLocationSchema, geocodingCandidateSchema, tollChargeEventSchema } from '@freightos/contracts';
import type { ProviderCapability, RouteProvenanceEvidence, RoutingLocationInput, TollChargeEvent } from '@freightos/contracts';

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

const geocode = z.object({
  status: z.enum(['RESOLVED', 'AMBIGUOUS', 'APPROXIMATE', 'UNAVAILABLE']),
  location: resolvedLocationSchema, alternatives: z.array(geocodingCandidateSchema).max(100),
  warnings: z.array(z.string()).max(100),
});

export interface CustomAdapterOptions {
  baseUrl?: string;
  apiKey?: string;
  expectedGatewayIdentity?: string;
  expectedDatasetId?: string;
  expectedDatasetChecksum?: string;
  allowedLicenses?: readonly string[];
  allowInsecureLoopback?: boolean;
  fetcher?: typeof fetch;
}

// F20/F23: Authoritative hardcoded license registry; caller config may only narrow, NEVER expand!
export const PERMITTED_CUSTOM_LICENSES = new Set([
  'ODBL-1.0',
  'ODBL',
  'CC-BY-4.0',
  'CC-BY-SA-4.0',
]);

const SHA256_HEX_RE = /^[a-f0-9]{64}$/i;
const MD5_HEX_RE = /^[a-f0-9]{32}$/i;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]', 'valhalla-gateway']);

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

/**
 * F26: SHA-256 ONLY for trust anchors and verified dataset evidence.
 * MD5 may be logged as informational only and NEVER establishes trustAnchorVerified.
 */
function normalizeSha256(val: unknown): { value: string; algorithm: 'SHA256' } | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim().toLowerCase();
  if (SHA256_HEX_RE.test(trimmed)) return { value: trimmed, algorithm: 'SHA256' };
  return null;
}

/**
 * F27: Require HTTPS for non-loopback CUSTOM gateways; HTTP loopback permitted only in dev/test.
 */
export function validateCustomGatewayUrl(rawUrl: string, allowInsecureLoopback: boolean): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol === 'https:') return parsed;
  if (parsed.protocol === 'http:') {
    const isLoopback = LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase());
    if (isLoopback && allowInsecureLoopback) return parsed;
    throw new RoutingProviderError(
      'AUTH_ERROR',
      'CUSTOM',
      isLoopback
        ? 'HTTP loopback CUSTOM gateway is disallowed in production; use HTTPS'
        : 'Non-loopback CUSTOM gateway MUST use HTTPS',
      false,
    );
  }
  throw new RoutingProviderError('UPSTREAM_ERROR', 'CUSTOM', 'CUSTOM gateway URL must use http or https', false);
}

export interface CustomGatewayHealth {
  status: string;
  localTilesReady: boolean;
  engine?: string;
  engineVersion?: string;
  datasetId?: string;
  datasetVersion?: string;
  region?: string;
  regionLabel?: string;
  tileCount?: number;
  /** Informational only — never used for trustAnchorVerified (F26/F29). */
  osmMd5?: string;
  /** Authoritative canonical SHA-256 over generated Valhalla routing artifacts (F32). */
  artifactSha256?: string;
  /** Informational source PBF SHA-256 — never satisfies artifactSha256 (F32). */
  osmSha256?: string;
  /** Informational only — self-reported flag never establishes trust (F16/F29). */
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
  datasetVersion: string | null;
  datasetChecksum: string | null;
  checksumAlgorithm: 'MD5' | 'SHA256' | null;
  checksumVerifiedByComparison: boolean;
  license: string | null;
  checkedAt: string;
}

export interface RouteProvenanceBinding {
  datasetId?: unknown;
  datasetVersion?: unknown;
  artifactSha256?: unknown;
  datasetSha256?: unknown;
  datasetChecksum?: unknown;
}

/**
 * F12/F16/F17/F20/F23/F24/F25/F26:
 * - Hardcoded license registry (caller allowlist can only narrow, NEVER expand!)
 * - ALL 3 out-of-band trust anchors mandatory: expectedGatewayIdentity, expectedDatasetId, SHA-256 expectedDatasetChecksum
 * - SHA-256 ONLY for verification (MD5 informational only, never establishes trustAnchorVerified)
 * - Route-level binding (datasetId, datasetSha256, immutable datasetVersion) prevents /truck-routes <-> /health|/provenance TOCTOU!
 */
export function verifyCustomGatewayProvenance(
  health: CustomGatewayHealth | null | undefined,
  provenance: CustomGatewayProvenance | null | undefined,
  options?: {
    expectedGatewayIdentity?: string;
    expectedDatasetId?: string;
    expectedDatasetChecksum?: string;
    allowedLicenses?: readonly string[];
    routeBinding?: RouteProvenanceBinding;
    nowIso?: string;
  },
): CustomProvenanceVerificationResult {
  const checkedAt = options?.nowIso ?? new Date().toISOString();
  const reasons: string[] = [];

  // F23: Intersect caller allowlist strictly with PERMITTED_CUSTOM_LICENSES (never expand!)
  const requestedLic = options?.allowedLicenses;
  const effectiveAllowedLic = new Set<string>();
  if (requestedLic && requestedLic.length > 0) {
    for (const raw of requestedLic) {
      const upper = raw.trim().toUpperCase();
      if (PERMITTED_CUSTOM_LICENSES.has(upper)) {
        effectiveAllowedLic.add(upper);
      } else {
        reasons.push('CONFIGURED_LICENSE_NOT_PERMITTED');
      }
    }
  } else {
    for (const lic of PERMITTED_CUSTOM_LICENSES) effectiveAllowedLic.add(lic);
  }

  const fail = (extraReasons: string[]): CustomProvenanceVerificationResult => ({
    verified: false,
    trustAnchorVerified: false,
    reasons: Array.from(new Set([...reasons, ...extraReasons])),
    gatewayIdentity: null,
    datasetId: null,
    datasetVersion: null,
    datasetChecksum: null,
    checksumAlgorithm: null,
    checksumVerifiedByComparison: false,
    license: null,
    checkedAt,
  });

  if (!isPlainObject(health)) return fail(['MISSING_HEALTH']);
  if (!isPlainObject(provenance)) return fail(['MISSING_PROVENANCE']);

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

  // F24: expectedDatasetId trust anchor is MANDATORY
  const expectedDatasetId = options?.expectedDatasetId?.trim() || null;
  if (!expectedDatasetId) {
    reasons.push('MISSING_TRUST_ANCHOR_DATASET_ID');
  } else if (datasetId !== expectedDatasetId) {
    reasons.push('EXPECTED_DATASET_ID_MISMATCH');
  }

  // F30/F33: Require non-empty string datasetVersion in health, manifest, AND activePointer,
  // and exact equality across all three (plus routeBinding). Never accept missing/null/blank/malformed
  // versions or route-supplied versions without independent provenance confirmation.
  const parseStrictVersion = (raw: unknown): string | null =>
    typeof raw === 'string' && raw.trim().length > 0 && raw.trim() === raw ? raw.trim() : null;
  const manifestVersion = manifest ? parseStrictVersion(manifest.datasetVersion) : null;
  const pointerVersion = activePointer ? parseStrictVersion(activePointer.datasetVersion) : null;
  const healthVersion = parseStrictVersion(health.datasetVersion);

  if (!healthVersion) reasons.push('MISSING_HEALTH_DATASET_VERSION');
  if (!manifestVersion) reasons.push('MISSING_MANIFEST_DATASET_VERSION');
  if (!pointerVersion) reasons.push('MISSING_POINTER_DATASET_VERSION');
  if (manifestVersion && pointerVersion && manifestVersion !== pointerVersion) {
    reasons.push('DATASET_VERSION_POINTER_MISMATCH');
  }
  if (healthVersion && manifestVersion && healthVersion !== manifestVersion) {
    reasons.push('DATASET_VERSION_HEALTH_MISMATCH');
  }
  if (healthVersion && pointerVersion && healthVersion !== pointerVersion) {
    reasons.push('DATASET_VERSION_HEALTH_MISMATCH');
  }
  const confirmedDatasetVersion =
    healthVersion && manifestVersion && pointerVersion && healthVersion === manifestVersion && manifestVersion === pointerVersion
      ? manifestVersion
      : null;

  // F25/F30/F32/F33: Route-level binding check prevents TOCTOU between /truck-routes and /health|/provenance
  const rb = options?.routeBinding;
  const routeDatasetId = rb && typeof rb.datasetId === 'string' && rb.datasetId.trim() ? rb.datasetId.trim() : null;
  const routeDatasetVersion = rb ? parseStrictVersion(rb.datasetVersion) : null;
  const routeArtifactSha256 = rb ? normalizeSha256(rb.artifactSha256) : null;
  if (rb !== undefined) {
    if (!routeDatasetId || !routeDatasetVersion || !routeArtifactSha256) {
      reasons.push('MISSING_ROUTE_PROVENANCE_BINDING');
    } else {
      if (datasetId && routeDatasetId !== datasetId) reasons.push('ROUTE_PROVENANCE_TOCTOU_MISMATCH');
      if (pointerDataset && routeDatasetId !== pointerDataset) reasons.push('ROUTE_PROVENANCE_TOCTOU_MISMATCH');
      if (manifestDataset && routeDatasetId !== manifestDataset) reasons.push('ROUTE_PROVENANCE_TOCTOU_MISMATCH');
      if (!confirmedDatasetVersion || routeDatasetVersion !== confirmedDatasetVersion) {
        reasons.push('ROUTE_VERSION_TOCTOU_MISMATCH');
      }
    }
  }

  const healthLicense = typeof health.license === 'string' && health.license.trim() ? health.license.trim() : null;
  const manifestLicense =
    manifest && typeof manifest.license === 'string' && manifest.license.trim() ? manifest.license.trim() : null;
  const effectiveLicense = healthLicense ?? manifestLicense;
  if (!healthLicense || !manifestLicense) {
    reasons.push('MISSING_LICENSE');
  } else if (healthLicense.toUpperCase() !== manifestLicense.toUpperCase()) {
    reasons.push('LICENSE_MANIFEST_MISMATCH');
  } else if (!effectiveAllowedLic.has(healthLicense.toUpperCase())) {
    reasons.push('UNSUPPORTED_LICENSE');
  }

  if (typeof health.odblAttribution !== 'string' || !health.odblAttribution.trim()) {
    reasons.push('MISSING_ATTRIBUTION');
  }

  // F32: Require non-empty manifest.artifactFiles integrity map alongside canonical artifactSha256.
  const artifactFiles = manifest && isPlainObject(manifest.artifactFiles) ? manifest.artifactFiles : null;
  if (!artifactFiles || Object.keys(artifactFiles).length === 0) {
    reasons.push('MISSING_ARTIFACT_FILES_MANIFEST');
  }

  // F26/F29/F32: Bind trust anchor strictly to canonical routing artifactSha256
  // (health.artifactSha256, manifest.artifactSha256, activePointer.artifactSha256, routeBinding.artifactSha256).
  // Source PBF osmSha256 and osmMd5 are informational provenance ONLY and never establish trustAnchorVerified!
  const rawHealthHash = health.artifactSha256;
  const rawManifestHash = manifest?.artifactSha256;
  const rawPointerHash = activePointer?.artifactSha256;
  const rawExpected = options?.expectedDatasetChecksum;

  const healthSha = normalizeSha256(rawHealthHash);
  const manifestSha = normalizeSha256(rawManifestHash);
  const pointerSha = normalizeSha256(rawPointerHash);
  const expectedSha = rawExpected ? normalizeSha256(rawExpected) : null;

  const sawMd5Only =
    (typeof rawExpected === 'string' && MD5_HEX_RE.test(rawExpected.trim())) ||
    (typeof rawHealthHash === 'string' && MD5_HEX_RE.test(rawHealthHash.trim())) ||
    (typeof rawManifestHash === 'string' && MD5_HEX_RE.test(rawManifestHash.trim())) ||
    (typeof rawPointerHash === 'string' && MD5_HEX_RE.test(rawPointerHash.trim()));
  if (sawMd5Only) {
    reasons.push('WEAK_CHECKSUM_ALGORITHM_MD5');
  }

  let checksumVerifiedByComparison = false;
  let trustAnchorVerified = false;
  if (!rawExpected) {
    reasons.push('MISSING_TRUST_ANCHOR_CHECKSUM');
  } else if (!expectedSha) {
    reasons.push('INVALID_EXPECTED_CHECKSUM');
  }
  if (!healthSha || !manifestSha || !pointerSha) {
    reasons.push('MISSING_OR_MALFORMED_ARTIFACT_SHA256');
  } else if (healthSha.value !== manifestSha.value || healthSha.value !== pointerSha.value) {
    reasons.push('DATASET_CHECKSUM_MISMATCH');
  } else if (routeArtifactSha256 && routeArtifactSha256.value !== manifestSha.value) {
    reasons.push('ROUTE_PROVENANCE_TOCTOU_MISMATCH');
  } else if (expectedSha && expectedSha.value !== manifestSha.value) {
    reasons.push('EXPECTED_CHECKSUM_MISMATCH');
  } else if (expectedSha) {
    checksumVerifiedByComparison = true;
    trustAnchorVerified = Boolean(
      reasons.length === 0 &&
      expectedGateway &&
      gatewayIdentity === expectedGateway &&
      expectedDatasetId &&
      datasetId === expectedDatasetId &&
      !sawMd5Only,
    );
  }

  return {
    verified: reasons.length === 0 && trustAnchorVerified,
    trustAnchorVerified,
    reasons: Array.from(new Set(reasons)),
    gatewayIdentity,
    datasetId,
    datasetVersion: confirmedDatasetVersion,
    datasetChecksum: manifestSha?.value ?? null,
    checksumAlgorithm: manifestSha ? 'SHA256' : sawMd5Only ? 'MD5' : null,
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

  private allowInsecureLoopback(): boolean {
    // Fail-closed default: HTTP loopback requires explicit caller opt-in (apps/api sets config.nodeEnv !== 'production').
    return this.options.allowInsecureLoopback === true;
  }

  private requireBaseUrl(): string {
    if (!this.options.baseUrl) {
      throw new RoutingProviderError('PROVIDER_UNCONFIGURED', 'CUSTOM', 'CUSTOM_ROUTING_BASE_URL is not configured', false);
    }
    const target = validateCustomGatewayUrl(this.options.baseUrl, this.allowInsecureLoopback());
    const local = ['localhost', '127.0.0.1', '[::1]', 'valhalla-gateway'].includes(target.hostname);
    if (target.username || target.password || target.search || target.hash ||
        (target.protocol !== 'https:' && !(local && target.protocol === 'http:' && target.port))) {
      throw new RoutingProviderError('PROVIDER_UNCONFIGURED', 'CUSTOM', 'Invalid gateway origin', false);
    }
    return this.options.baseUrl.replace(/\/$/, '');
  }

  private authHeaders(baseUrl?: string): Record<string, string> {
    if (!this.options.apiKey) return {};
    if (baseUrl) {
      const u = validateCustomGatewayUrl(baseUrl, this.allowInsecureLoopback());
      // F27: Never transmit bearer credentials over remote HTTP (or plain HTTP in production)
      if (u.protocol !== 'https:' && !this.allowInsecureLoopback()) {
        throw new RoutingProviderError('AUTH_ERROR', 'CUSTOM', 'Refusing to send bearer credentials over insecure HTTP', false);
      }
    }
    return { Authorization: `Bearer ${this.options.apiKey}` };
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
      headers: { Accept: 'application/json', ...this.authHeaders(base) },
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
        ...this.authHeaders(base),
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
        ...this.authHeaders(base),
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
      if (Array.isArray(alt.tollEvents)) {
        alt.tollEvents = alt.tollEvents.map((event) => ({
          ...event,
          taxBasis: typeof event?.taxBasis === 'string' ? normalizeTollTaxBasis(event.taxBasis) : event?.taxBasis,
        }));
      }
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
        routeBinding: {
          datasetId: payload.datasetId,
          datasetVersion: payload.datasetVersion,
          artifactSha256: payload.artifactSha256,
        },
      });
      evidence = {
        verified: check.verified,
        trustAnchorVerified: check.trustAnchorVerified,
        gatewayIdentity: check.gatewayIdentity,
        datasetId: check.datasetId,
        datasetVersion: check.datasetVersion,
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
        datasetVersion: null,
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
