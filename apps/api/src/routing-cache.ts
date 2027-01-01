import { routeCalculateResponseSchema, type RouteCalculateResponse } from '@freightos/contracts';
import type { RouteCacheStore } from '@freightos/routing';
import { Database } from './database';
import { json } from './finance-estimates';

/**
 * Two-tier (L1 in-memory + L2 PostgreSQL) route cache respecting provider TTL,
 * vehicle profile hash, and strict tenant isolation.
 */
export class TenantRouteCache implements RouteCacheStore {
  private readonly l1 = new Map<string, { value: RouteCalculateResponse; expiresAtMs: number }>();
  private readonly maxEntries: number;

  constructor(private readonly db: Database, maxEntries = 500) {
    this.maxEntries = Math.max(1, maxEntries);
  }

  private setL1(key: string, value: RouteCalculateResponse, expiresAtMs: number): void {
    // Refresh insertion order for FIFO/LRU eviction and cap memory usage strictly.
    this.l1.delete(key);
    while (this.l1.size >= this.maxEntries) {
      const oldest = this.l1.keys().next().value;
      if (oldest === undefined) break;
      this.l1.delete(oldest);
    }
    this.l1.set(key, { value: structuredClone(value), expiresAtMs });
  }

  private scopeKey(organizationId: string, cacheKey: string): string {
    return `${organizationId}:${cacheKey}`;
  }

  async get(cacheKey: string, nowMs: number): Promise<RouteCalculateResponse | null> {
    const mem = this.l1.get(cacheKey);
    if (mem) {
      if (nowMs < mem.expiresAtMs) {
        this.l1.delete(cacheKey);
        this.l1.set(cacheKey, mem);
        return structuredClone(mem.value);
      }
      this.l1.delete(cacheKey);
    }
    return null;
  }

  async set(cacheKey: string, value: RouteCalculateResponse, ttlSeconds: number, nowMs: number): Promise<void> {
    if (ttlSeconds <= 0) return;
    this.setL1(cacheKey, value, nowMs + ttlSeconds * 1000);
  }

  async getForTenant(organizationId: string, cacheKey: string, nowMs: number): Promise<RouteCalculateResponse | null> {
    const scoped = this.scopeKey(organizationId, cacheKey);
    const mem = this.l1.get(scoped);
    if (mem) {
      if (nowMs < mem.expiresAtMs) {
        this.l1.delete(scoped);
        this.l1.set(scoped, mem);
        return structuredClone(mem.value);
      }
      this.l1.delete(scoped);
    }
    const row = await this.db.routeCacheEntry.findFirst({
      where: {
        cacheKey: scoped,
        organizationId,
        expiresAt: { gt: new Date(nowMs) },
      },
    });
    if (!row) return null;
    const parsed = routeCalculateResponseSchema.safeParse(row.payload);
    if (!parsed.success) return null;
    const payload = parsed.data;
    if (payload.providerUsed !== row.providerId || payload.vehicleProfile.profileVersionHash !== row.vehicleProfileHash ||
        (payload.alternatives[0]?.providerVersion ?? 'unknown') !== row.providerVersion ||
        payload.status === 'UNAVAILABLE' || payload.status === 'PROVIDER_UNCONFIGURED') return null;
    this.setL1(scoped, payload, row.expiresAt.getTime());
    return structuredClone(payload);
  }

  async setForTenant(
    organizationId: string,
    cacheKey: string,
    value: RouteCalculateResponse,
    ttlSeconds: number,
    nowMs: number,
  ): Promise<void> {
    if (ttlSeconds <= 0 || value.status === 'UNAVAILABLE' || value.status === 'PROVIDER_UNCONFIGURED') return;
    const scoped = this.scopeKey(organizationId, cacheKey);
    const expiresAt = new Date(nowMs + ttlSeconds * 1000);

    await this.db.routeCacheEntry.upsert({
      where: { cacheKey: scoped },
      create: {
        cacheKey: scoped,
        organizationId,
        providerId: value.providerUsed ?? 'UNAVAILABLE',
        providerVersion: value.alternatives[0]?.providerVersion ?? 'unknown',
        vehicleProfileHash: value.vehicleProfile.profileVersionHash,
        payload: json(value),
        expiresAt,
      },
      update: {
        providerId: value.providerUsed ?? 'UNAVAILABLE',
        providerVersion: value.alternatives[0]?.providerVersion ?? 'unknown',
        vehicleProfileHash: value.vehicleProfile.profileVersionHash,
        payload: json(value),
        expiresAt,
      },
    });
    this.setL1(scoped, value, expiresAt.getTime());
  }

  clear(): void {
    this.l1.clear();
  }
}
