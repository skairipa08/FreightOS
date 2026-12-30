import type { ProviderHealth, RoutingBillingBreakdown, RoutingBillingOperation, RoutingProviderId } from '@freightos/contracts';

export const SINGLEFLIGHT_SCOPE = 'PROCESS_LOCAL_SINGLEFLIGHT' as const;

export interface BillingAttemptRecord {
  providerId: RoutingProviderId;
  operation: RoutingBillingOperation;
  units: number;
  isRetry: boolean;
  isFallback: boolean;
  status: 'OK' | 'ERROR';
  latencyMs: number;
  httpStatus?: number;
  errorCode?: string | null;
}

export type BillingHook = (record: BillingAttemptRecord) => void | Promise<void>;

export type RoutingErrorCode =
  | 'AUTH_ERROR'
  | 'RATE_LIMITED'
  | 'TIMEOUT'
  | 'DATA_COVERAGE_UNAVAILABLE'
  | 'PROVIDER_UNCONFIGURED'
  | 'CIRCUIT_OPEN'
  | 'QUOTA_EXCEEDED'
  | 'UPSTREAM_ERROR';

export class RoutingProviderError extends Error {
  constructor(
    readonly code: RoutingErrorCode,
    readonly providerId: RoutingProviderId,
    message: string,
    readonly retryable: boolean,
    readonly httpStatus?: number,
  ) {
    super(message);
    this.name = 'RoutingProviderError';
  }
}

export interface ResilienceConfig {
  timeoutMs: number;
  maxRetries: number;
  baseBackoffMs: number;
  circuitFailureThreshold: number;
  circuitResetMs: number;
  nowMs?: () => number;
  sleepMs?: (ms: number) => Promise<void>;
}

const DEFAULT_RESILIENCE: ResilienceConfig = {
  timeoutMs: 8000,
  maxRetries: 2,
  baseBackoffMs: 120,
  circuitFailureThreshold: 3,
  circuitResetMs: 30_000,
};

interface CircuitState {
  state: 'CLOSED' | 'OPEN' | 'HALF_OPEN';
  consecutiveFailures: number;
  openedAtMs: number | null;
  lastErrorCode: string | null;
  lastCheckedAtIso: string | null;
}

export class ProviderExecutor {
  readonly singleflightScope = SINGLEFLIGHT_SCOPE;
  private readonly circuits = new Map<RoutingProviderId, CircuitState>();
  private readonly inFlight = new Map<string, Promise<unknown>>();
  private readonly config: ResilienceConfig;

  constructor(config: Partial<ResilienceConfig> = {}) {
    this.config = { ...DEFAULT_RESILIENCE, ...config };
  }

  private now(): number {
    return this.config.nowMs ? this.config.nowMs() : Date.now();
  }

  private sleep(ms: number): Promise<void> {
    if (this.config.sleepMs) return this.config.sleepMs(ms);
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  private getOrCreateCircuit(providerId: RoutingProviderId): CircuitState {
    let c = this.circuits.get(providerId);
    if (!c) {
      c = {
        state: 'CLOSED',
        consecutiveFailures: 0,
        openedAtMs: null,
        lastErrorCode: null,
        lastCheckedAtIso: null,
      };
      this.circuits.set(providerId, c);
    }
    if (c.state === 'OPEN' && c.openedAtMs !== null && this.now() - c.openedAtMs >= this.config.circuitResetMs) {
      c.state = 'HALF_OPEN';
    }
    return c;
  }

  getHealth(providerId: RoutingProviderId, configured: boolean, isSyntheticTestOnly: boolean): ProviderHealth {
    const c = this.getOrCreateCircuit(providerId);
    const status: ProviderHealth['status'] = !configured
      ? 'UNCONFIGURED'
      : c.state === 'OPEN'
        ? 'CIRCUIT_OPEN'
        : c.consecutiveFailures > 0
          ? 'DEGRADED'
          : 'HEALTHY';

    return {
      providerId,
      status,
      configured,
      isSyntheticTestOnly,
      circuitState: c.state,
      consecutiveFailures: c.consecutiveFailures,
      lastErrorCode: c.lastErrorCode,
      lastCheckedAt: c.lastCheckedAtIso,
    };
  }

  resetCircuit(providerId: RoutingProviderId): void {
    this.circuits.delete(providerId);
  }

  /**
   * Process-local singleflight request coalescing: concurrent identical requests in this process share one execution.
   * Multi-instance API deployments MUST rely on atomic PostgreSQL quota/cache persistence rather than this map alone.
   */
  coalesce<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const existing = this.inFlight.get(key) as Promise<T> | undefined;
    if (existing) return existing;
    const promise = fn().finally(() => {
      this.inFlight.delete(key);
    });
    this.inFlight.set(key, promise);
    return promise;
  }

  async executeWithResilience<T>(
    providerId: RoutingProviderId,
    fn: (signal: AbortSignal) => Promise<T>,
    options?: {
      operation?: RoutingBillingOperation;
      units?: number;
      isFallback?: boolean;
      beforeAttempt?: (meta: {
        providerId: RoutingProviderId;
        operation: RoutingBillingOperation;
        units: number;
        isRetry: boolean;
        isFallback: boolean;
      }) => boolean | void | Promise<boolean | void>;
      onAttempt?: BillingHook;
    },
  ): Promise<T> {
    const circuit = this.getOrCreateCircuit(providerId);
    if (circuit.state === 'OPEN') {
      throw new RoutingProviderError('CIRCUIT_OPEN', providerId, `Circuit breaker OPEN for ${providerId}`, false);
    }

    let attempt = 0;
    let lastError: RoutingProviderError | null = null;
    const operation = options?.operation ?? 'ROUTE_LEG';
    const units = options?.units ?? 1;
    const isFallback = options?.isFallback ?? false;

    while (attempt <= this.config.maxRetries) {
      const attemptOperation: RoutingBillingOperation = attempt > 0 ? 'RETRY' : isFallback ? 'FALLBACK' : operation;
      if (options?.beforeAttempt) {
        const admitted = await options.beforeAttempt({
          providerId,
          operation: attemptOperation,
          units,
          isRetry: attempt > 0,
          isFallback,
        });
        if (admitted === false) {
          throw new RoutingProviderError(
            'QUOTA_EXCEEDED',
            providerId,
            `Routing quota exhausted before ${attemptOperation} attempt on ${providerId}`,
            false,
            429,
          );
        }
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.config.timeoutMs);
      const t0 = this.now();

      try {
        const result = await fn(controller.signal);
        clearTimeout(timer);
        if (options?.onAttempt) {
          await options.onAttempt({
            providerId,
            operation: attemptOperation,
            units,
            isRetry: attempt > 0,
            isFallback,
            status: 'OK',
            latencyMs: Math.max(0, this.now() - t0),
          });
        }
        circuit.state = 'CLOSED';
        circuit.consecutiveFailures = 0;
        circuit.openedAtMs = null;
        circuit.lastErrorCode = null;
        circuit.lastCheckedAtIso = new Date(this.now()).toISOString();
        return result;
      } catch (err) {
        clearTimeout(timer);
        const mapped = normalizeProviderError(err, providerId, controller.signal.aborted);
        if (options?.onAttempt) {
          await options.onAttempt({
            providerId,
            operation: attemptOperation,
            units,
            isRetry: attempt > 0,
            isFallback,
            status: 'ERROR',
            latencyMs: Math.max(0, this.now() - t0),
            httpStatus: mapped.httpStatus,
            errorCode: mapped.code,
          });
        }
        lastError = mapped;
        circuit.lastErrorCode = mapped.code;
        circuit.lastCheckedAtIso = new Date(this.now()).toISOString();

        // Auth errors and missing coverage NEVER trigger blind retries or open-circuit recovery confusion
        if (!mapped.retryable || mapped.code === 'AUTH_ERROR' || mapped.code === 'DATA_COVERAGE_UNAVAILABLE') {
          if (mapped.code === 'AUTH_ERROR') {
            circuit.consecutiveFailures += 1;
            if (circuit.consecutiveFailures >= this.config.circuitFailureThreshold) {
              circuit.state = 'OPEN';
              circuit.openedAtMs = this.now();
            }
          }
          throw mapped;
        }

        attempt += 1;
        if (attempt > this.config.maxRetries) {
          circuit.consecutiveFailures += 1;
          if (circuit.consecutiveFailures >= this.config.circuitFailureThreshold) {
            circuit.state = 'OPEN';
            circuit.openedAtMs = this.now();
          }
          throw mapped;
        }

        const backoff = this.config.baseBackoffMs * Math.pow(2, attempt - 1);
        await this.sleep(backoff);
      }
    }

    throw lastError ?? new RoutingProviderError('UPSTREAM_ERROR', providerId, 'Provider call failed', false);
  }
}

export function normalizeProviderError(
  err: unknown,
  providerId: RoutingProviderId,
  aborted: boolean,
): RoutingProviderError {
  if (err instanceof RoutingProviderError) return err;
  if (aborted || (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError'))) {
    return new RoutingProviderError('TIMEOUT', providerId, `${providerId} request timed out`, true, 504);
  }
  const msg = err instanceof Error ? err.message : String(err);
  if (/401|403|unauthorized|forbidden|invalid api key/i.test(msg)) {
    return new RoutingProviderError('AUTH_ERROR', providerId, `${providerId} authentication error`, false, 401);
  }
  if (/429|rate limit|too many requests/i.test(msg)) {
    return new RoutingProviderError('RATE_LIMITED', providerId, `${providerId} rate limited`, true, 429);
  }
  return new RoutingProviderError('UPSTREAM_ERROR', providerId, msg || `${providerId} upstream failure`, true, 502);
}

export function emptyBillingBreakdown(): RoutingBillingBreakdown {
  return {
    geocodeUnits: 0,
    reverseGeocodeUnits: 0,
    routeLegUnits: 0,
    tollUnits: 0,
    matrixUnits: 0,
    weatherBatchUnits: 0,
    trafficUnits: 0,
    retryUnits: 0,
    fallbackUnits: 0,
    totalUnits: 0,
  };
}

export function addOperationToBreakdown(
  breakdown: RoutingBillingBreakdown,
  operation: RoutingBillingOperation,
  units: number,
  options?: { isRetry?: boolean; isFallback?: boolean },
): void {
  const safeUnits = Math.max(0, Math.trunc(units));
  switch (operation) {
    case 'GEOCODE':
      breakdown.geocodeUnits += safeUnits;
      break;
    case 'REVERSE_GEOCODE':
      breakdown.reverseGeocodeUnits += safeUnits;
      break;
    case 'ROUTE_LEG':
      breakdown.routeLegUnits += safeUnits;
      break;
    case 'TOLL':
      breakdown.tollUnits += safeUnits;
      break;
    case 'MATRIX':
      breakdown.matrixUnits += safeUnits;
      break;
    case 'WEATHER_BATCH':
      breakdown.weatherBatchUnits += safeUnits;
      break;
    case 'TRAFFIC':
      breakdown.trafficUnits += safeUnits;
      break;
    case 'RETRY':
      breakdown.retryUnits += safeUnits;
      break;
    case 'FALLBACK':
      breakdown.fallbackUnits += safeUnits;
      break;
  }
  if (options?.isRetry && operation !== 'RETRY') breakdown.retryUnits += safeUnits;
  if (options?.isFallback && operation !== 'FALLBACK') breakdown.fallbackUnits += safeUnits;
  breakdown.totalUnits += safeUnits;
}

export class QuotaTracker {
  private readonly usage = new Map<string, number>();
  private readonly breakdowns = new Map<string, RoutingBillingBreakdown>();

  constructor(private readonly defaultDailyBudget = 500) {}

  private key(tenantId: string, dayUtc: string): string {
    return `${tenantId}:${dayUtc}`;
  }

  getUsed(tenantId: string, dayUtc: string): number {
    return this.usage.get(this.key(tenantId, dayUtc)) ?? 0;
  }

  getBreakdown(tenantId: string, dayUtc: string): RoutingBillingBreakdown {
    return { ...(this.breakdowns.get(this.key(tenantId, dayUtc)) ?? emptyBillingBreakdown()) };
  }

  getRemaining(tenantId: string, dayUtc: string, budgetOverride?: number): number {
    const budget = budgetOverride ?? this.defaultDailyBudget;
    return Math.max(0, budget - this.getUsed(tenantId, dayUtc));
  }

  consume(
    tenantId: string,
    dayUtc: string,
    count = 1,
    budgetOverride?: number,
    operation: RoutingBillingOperation = 'ROUTE_LEG',
    options?: { isRetry?: boolean; isFallback?: boolean },
  ): boolean {
    const budget = budgetOverride ?? this.defaultDailyBudget;
    const k = this.key(tenantId, dayUtc);
    const current = this.usage.get(k) ?? 0;
    if (current + count > budget) return false;
    this.usage.set(k, current + count);
    const b = this.breakdowns.get(k) ?? emptyBillingBreakdown();
    addOperationToBreakdown(b, operation, count, options);
    this.breakdowns.set(k, b);
    return true;
  }

  seedUsage(tenantId: string, dayUtc: string, count: number): void {
    this.usage.set(this.key(tenantId, dayUtc), count);
  }
}
