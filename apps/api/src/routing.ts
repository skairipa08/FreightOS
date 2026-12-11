import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  catalogVariant,
  financeCurrency,
  geocodeRequestSchema,
  geocodeResponseSchema,
  idSchema,
  pageQuerySchema,
  profileInput,
  providerStatusResponseSchema,
  registeredTechnical,
  routeCalculateRequestSchema,
  routeCalculateResponseSchema,
  routeManualTollOverrideRequestSchema,
  routeReturnCompareRequestSchema,
  routeReturnCompareResponseSchema,
  routeSnapshotSummarySchema,
  tollChargeEventSchema,
  type CostInput,
  type Curve,
  type FinanceProfileInput,
  type GeocodeRequest,
  type RouteCalculateRequest,
  type RouteCalculateResponse,
  type RouteManualTollOverrideRequest,
  type RouteReturnCompareRequest,
  type RoutingProviderId,
  type Source,
} from '@freightos/contracts';
import type { Prisma } from '@prisma/client';
import {
  CustomRoutingAdapter,
  FixtureRoutingAdapter,
  HereRoutingAdapter,
  ProviderExecutor,
  PtvRoutingAdapter,
  QuotaTracker,
  TruckRoutingEngine,
  applyManualTollOverride,
  buildRouteCacheKey,
  buildTruckRouteProfile,
  evaluateAlternativeEconomics,
  type RoutingFinanceContext,
  type RoutingProviderAdapter,
  type VehicleProfileAssetInput,
} from '@freightos/routing';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AuditLogs } from './audit-logs';
import { AuthorizationModule, OrganizationAccess, permits } from './authorization';
import { CONFIG, ConfigModule, type Config } from './config';
import { decimal, validSource } from './cpie';
import { Database, DatabaseModule } from './database';
import { json } from './finance-estimates';
import { SchemaPipe, type ApiRequest } from './http';
import { Contract } from './openapi';
import { OperationsStore, OperationsStoreModule } from './operations-store';
import { TenantRouteCache } from './routing-cache';

const snapshotListSchema = z.object({
  page: z.number().int(),
  limit: z.number().int(),
  total: z.number().int(),
  items: z.array(routeSnapshotSummarySchema),
});

function parseProfile(row: {
  name: string;
  effectiveOn: Date;
  kind: string;
  vehicleId: string | null;
  driverId: string | null;
  configuration: unknown;
}): FinanceProfileInput | null {
  const parsed = profileInput.safeParse({
    name: row.name,
    effectiveOn: row.effectiveOn.toISOString().slice(0, 10),
    kind: row.kind,
    ...(row.vehicleId ? { vehicleId: row.vehicleId } : {}),
    ...(row.driverId ? { driverId: row.driverId } : {}),
    configuration: row.configuration,
  });
  return parsed.success ? parsed.data : null;
}

@Injectable()
export class RoutingService {
  private readonly engine: TruckRoutingEngine;
  private readonly cache: TenantRouteCache;
  private readonly quota: QuotaTracker;
  private readonly fixtureAdapter: FixtureRoutingAdapter | null;

  constructor(
    @Inject(CONFIG) private readonly config: Config,
    private readonly db: Database,
    private readonly store: OperationsStore,
    private readonly audit: AuditLogs,
  ) {
    this.cache = new TenantRouteCache(db);
    this.quota = new QuotaTracker(config.routing.tenantDailyBudget);
    const executor = new ProviderExecutor({
      timeoutMs: config.routing.timeoutMs,
      maxRetries: config.routing.maxRetries,
    });

    const adapters: RoutingProviderAdapter[] = [
      new HereRoutingAdapter({ apiKey: config.routing.hereApiKey }),
      new PtvRoutingAdapter({ apiKey: config.routing.ptvApiKey }),
      new CustomRoutingAdapter({
        baseUrl: config.routing.customBaseUrl,
        apiKey: config.routing.customApiKey,
      }),
    ];

    this.fixtureAdapter = config.routing.allowFixture ? new FixtureRoutingAdapter() : null;
    if (this.fixtureAdapter) {
      adapters.push(this.fixtureAdapter);
    }

    this.engine = new TruckRoutingEngine({
      adapters,
      primaryProvider: config.routing.primaryProvider,
      fallbackProvider: config.routing.fallbackProvider,
      executor,
      quota: this.quota,
      cache: this.cache,
    });
  }

  /** Allows integration tests to toggle or reset fixture/engine state safely in test mode only. */
  getEngineForTesting(): TruckRoutingEngine {
    return this.engine;
  }

  private assertProviderPermission(providerId: RoutingProviderId | undefined) {
    if (providerId === 'FIXTURE' && !this.config.routing.allowFixture) {
      throw new ForbiddenException({ code: 'FIXTURE_PROVIDER_DISABLED', message: 'Fixture provider is disabled in this environment.' });
    }
  }

  async getProviders(request: ApiRequest) {
    const organizationId = request.scope!.organizationId;
    const dayUtc = new Date().toISOString().slice(0, 10);
    const status = this.engine.getStatus();
    const dbUsage = await this.db.routingProviderUsage.aggregate({
      where: { organizationId, dayUtc },
      _sum: { requestCount: true },
    });
    const usedToday = Math.max(
      this.quota.getUsed(organizationId, dayUtc),
      dbUsage._sum.requestCount ?? 0,
    );
    const dailyBudget = this.config.routing.tenantDailyBudget;
    return {
      primaryProvider: status.primaryProvider,
      fallbackProvider: status.fallbackProvider,
      allowFixtureInEnv: this.config.routing.allowFixture,
      providers: status.providers,
      countryTollMatrix: status.countryTollMatrix,
      tenantQuota: {
        dailyBudget,
        usedToday,
        remainingToday: Math.max(0, dailyBudget - usedToday),
        dayUtc,
      },
    };
  }

  private async loadVehicleAndFinanceContext(params: {
    organizationId: string;
    vehicleId?: string;
    trailerId?: string | null;
    driverId?: string;
    listingId?: string;
    tripId?: string;
    freightId?: string;
    payloadKg: number;
    adrClass?: string;
    adrTunnelCode?: 'NONE' | 'B' | 'C' | 'D' | 'E';
    currency: 'EUR' | 'TRY' | 'USD' | 'GBP';
    day: string;
    canViewFinance: boolean;
    fuelPrice?: string;
    fuelPriceCurrency?: 'EUR' | 'TRY' | 'USD' | 'GBP';
    exchange?: RouteCalculateRequest['exchange'];
    variableOnly?: boolean;
  }): Promise<{
    vehicleAsset: VehicleProfileAssetInput;
    finance: RoutingFinanceContext;
    listingMeta: { version: number; price: string | null; currency: 'EUR' | 'TRY' | 'USD' | 'GBP' } | null;
  }> {
    const { organizationId, vehicleId, trailerId, driverId, listingId, tripId, freightId } = params;

    const [vehicle, trailer, driver, listing, trip, freight, profiles] = await Promise.all([
      vehicleId
        ? this.db.vehicle.findFirst({
            where: { id: vehicleId, organizationId, archivedAt: null },
            include: { catalogVariant: { select: { payload: true } } },
          })
        : Promise.resolve(null),
      trailerId
        ? this.db.vehicle.findFirst({
            where: { id: trailerId, organizationId, archivedAt: null },
            include: { catalogVariant: { select: { payload: true } } },
          })
        : Promise.resolve(null),
      driverId
        ? this.db.driver.findFirst({ where: { id: driverId, organizationId, archivedAt: null } })
        : Promise.resolve(null),
      listingId
        ? this.db.marketplaceListing.findFirst({
            where: {
              id: listingId,
              OR: [
                { organizationId },
                { status: 'PUBLISHED', recipientId: null },
                { status: 'PUBLISHED', recipientId: organizationId },
              ],
            },
          })
        : Promise.resolve(null),
      tripId ? this.db.trip.findFirst({ where: { id: tripId, organizationId } }) : Promise.resolve(null),
      freightId ? this.db.freightListing.findFirst({ where: { id: freightId, organizationId } }) : Promise.resolve(null),
      params.canViewFinance
        ? this.db.financeProfile.findMany({
            where: { organizationId, effectiveOn: { lte: new Date(params.day) } },
            orderBy: [{ effectiveOn: 'desc' }, { version: 'desc' }],
          })
        : Promise.resolve([]),
    ]);

    if (vehicleId && !vehicle) throw new NotFoundException();
    if (trailerId && (!trailer || trailer.type !== 'TRAILER')) throw new NotFoundException();
    if (driverId && !driver) throw new NotFoundException();
    if (listingId && !listing) throw new NotFoundException();
    if (tripId && !trip) throw new NotFoundException();
    if (freightId && !freight) throw new NotFoundException();

    const motorTech = vehicle ? registeredTechnical.safeParse(vehicle.registeredTechnical).data : undefined;
    const motorCat = vehicle ? catalogVariant.safeParse(vehicle.catalogVariant?.payload).data : undefined;
    const trailerTech = trailer ? registeredTechnical.safeParse(trailer.registeredTechnical).data : undefined;
    const trailerCat = trailer ? catalogVariant.safeParse(trailer.catalogVariant?.payload).data : undefined;

    const axleCount = motorCat?.technical?.axleCount ?? (vehicle?.type === 'TRACTOR' ? (trailer ? 5 : 2) : 2);
    const vehicleAsset: VehicleProfileAssetInput = {
      vehicleId: vehicle?.id ?? null,
      vehicleType: vehicle?.type ?? 'TRACTOR',
      trailerId: trailer?.id ?? null,
      tractorCurbKg: motorTech?.curbKg ?? motorCat?.technical?.curbKg ?? (vehicle?.type === 'TRACTOR' ? 7800 : null),
      trailerCurbKg: trailer ? (trailerTech?.curbKg ?? trailerCat?.technical?.curbKg ?? 6700) : null,
      tractorMaxGrossKg: motorTech?.maxGrossKg ?? motorCat?.technical?.maxGrossKg ?? null,
      technicalMaxCombinationKg:
        motorTech?.maxCombinationKg ?? motorCat?.technical?.maxCombinationKg ?? (vehicle?.type === 'TRACTOR' ? 40000 : null),
      totalLengthMm: (motorCat?.technical?.lengthMm ?? 6100) + (trailer ? (trailerCat?.technical?.lengthMm ?? 13600) : 0),
      totalWidthMm: trailerCat?.technical?.widthMm ?? motorCat?.technical?.widthMm ?? 2550,
      totalHeightMm: trailerTech?.heightMm ?? trailerCat?.technical?.heightMm ?? motorTech?.heightMm ?? motorCat?.technical?.heightMm ?? 4000,
      axleCount,
      axleLoadsKg: axleCount === 5 ? [7500, 11500, 8000, 8000, 8000] : null,
      euroClass: motorCat?.technical?.euroClass ?? null,
      co2Class: motorCat?.technical?.co2Class ?? null,
      fuelEnergyType: motorTech?.energy ?? motorCat?.engine?.energy ?? 'DIESEL',
      payloadKg: params.payloadKg,
      adrClass: params.adrClass ?? null,
      adrTunnelCode: params.adrTunnelCode,
    };

    if (!params.canViewFinance) {
      return {
        vehicleAsset,
        finance: {
          currency: params.currency,
          date: params.day,
          configuration: vehicle?.type === 'TRACTOR' ? (trailer ? 'TRACTOR_TRAILER' : 'TRACTOR_SOLO') : vehicle?.type === 'RIGID' ? 'RIGID' : 'VAN',
          lines: [],
          exchange: [],
          restrictedByRole: true,
        },
        listingMeta: listing
          ? {
              version: listing.version,
              price: listing.price ? listing.price.toFixed(2) : null,
              currency: listing.currency as 'EUR' | 'TRY' | 'USD' | 'GBP',
            }
          : null,
      };
    }

    let companyCfg: Extract<FinanceProfileInput, { kind: 'COMPANY' }>['configuration'] | undefined;
    let vehicleCfg: Extract<FinanceProfileInput, { kind: 'VEHICLE' }>['configuration'] | undefined;
    let driverCfg: Extract<FinanceProfileInput, { kind: 'DRIVER' }>['configuration'] | undefined;
    let curve: Curve | undefined;

    for (const row of profiles) {
      const parsed = parseProfile(row);
      if (!parsed) continue;
      if (parsed.kind === 'COMPANY' && !companyCfg) companyCfg = parsed.configuration;
      else if (parsed.kind === 'VEHICLE' && row.vehicleId === vehicleId && !vehicleCfg) vehicleCfg = parsed.configuration;
      else if (parsed.kind === 'DRIVER' && row.driverId === driverId && !driverCfg) driverCfg = parsed.configuration;
      else if (parsed.kind === 'CONSUMPTION' && (!row.vehicleId || row.vehicleId === vehicleId) && !curve) {
        if (validSource(parsed.configuration.source, params.day)) curve = parsed.configuration;
      }
    }

    const lines: CostInput[] = [];
    const maint = vehicleCfg?.maintenancePerKm ?? companyCfg?.maintenancePerKm;
    if (maint !== undefined) {
      const pol = vehicleCfg?.maintenancePerKm !== undefined ? vehicleCfg : companyCfg!;
      lines.push({ category: 'MAINT', status: 'ESTIMATED', quantity: '1', unit: 'km', unitPrice: maint, currency: pol.currency, source: pol.source });
    }
    const tyres = vehicleCfg?.tyresPerKm ?? companyCfg?.tyresPerKm;
    if (tyres !== undefined) {
      const pol = vehicleCfg?.tyresPerKm !== undefined ? vehicleCfg : companyCfg!;
      lines.push({ category: 'TYRE', status: 'ESTIMATED', quantity: '1', unit: 'km', unitPrice: tyres, currency: pol.currency, source: pol.source });
    }
    if (driverCfg?.perDay !== undefined) {
      lines.push({ category: 'DRIVER', status: 'ESTIMATED', quantity: '1', unit: 'day', unitPrice: driverCfg.perDay, currency: driverCfg.currency, source: driverCfg.source });
    } else if (driverCfg?.perHour !== undefined || companyCfg?.driverPerHour !== undefined) {
      const pol = driverCfg?.perHour !== undefined ? driverCfg : companyCfg!;
      lines.push({
        category: 'DRIVER',
        status: 'ESTIMATED',
        quantity: '1',
        unit: 'h',
        unitPrice: (driverCfg?.perHour ?? companyCfg!.driverPerHour)!,
        currency: pol.currency,
        source: pol.source,
      });
    }
    const allowance = driverCfg?.allowancePerDay ?? companyCfg?.allowancePerDay;
    if (allowance !== undefined) {
      const pol = driverCfg?.allowancePerDay !== undefined ? driverCfg : companyCfg!;
      lines.push({ category: 'ALLOWANCE', status: 'ESTIMATED', quantity: '1', unit: 'day', unitPrice: allowance, currency: pol.currency, source: pol.source });
    }

    const pushAllocatedFixed = (
      category: CostInput['category'],
      annualAmount: Prisma.Decimal,
      policy: { currency: 'EUR' | 'TRY' | 'USD' | 'GBP'; source: Source },
      alloc: { basis: string; annualUnits: string; annualAssetKm?: string } | undefined,
    ) => {
      if (lines.some(l => l.category === category)) return;
      const units = alloc ? decimal(alloc.annualUnits) : decimal(0);
      if (!alloc || units.lte(0)) {
        lines.push({ category, status: 'MISSING', reason: 'ALLOCATION_MISSING' });
        return;
      }
      if (alloc.basis === 'ASSET_DAY') {
        lines.push({ category, status: 'ESTIMATED', quantity: '1', unit: 'day', unitPrice: annualAmount.div(units).toFixed(6), currency: policy.currency, source: policy.source });
      } else if (alloc.basis === 'PER_VEHICLE') {
        const assetKm = decimal(alloc.annualAssetKm ?? '0');
        if (assetKm.lte(0)) {
          lines.push({ category, status: 'MISSING', reason: 'ALLOCATION_MISSING' });
          return;
        }
        lines.push({ category, status: 'ESTIMATED', quantity: '1', unit: 'km', unitPrice: annualAmount.div(units).div(assetKm).toFixed(6), currency: policy.currency, source: policy.source });
      } else {
        const unitRate = alloc.basis === 'MANUAL_KM' ? units : annualAmount.div(units);
        lines.push({ category, status: 'ESTIMATED', quantity: '1', unit: 'km', unitPrice: unitRate.toFixed(6), currency: policy.currency, source: policy.source });
      }
    };

    const companyDefaultAlloc = companyCfg
      ? companyCfg.fixedAllocation === 'DAY'
        ? { basis: 'ASSET_DAY', annualUnits: companyCfg.annualDays ?? '0' }
        : { basis: 'COMPANY_KM', annualUnits: companyCfg.annualKm ?? '0' }
      : undefined;
    for (const fixed of companyCfg?.fixed ?? []) {
      const annual = decimal(fixed.amount).mul(fixed.period === 'MONTH' ? 12 : 1);
      pushAllocatedFixed(fixed.category, annual, companyCfg!, fixed.allocation ?? companyDefaultAlloc);
    }
    if (vehicleCfg) {
      if (vehicleCfg.leasePerMonth !== undefined) {
        pushAllocatedFixed('TRACTOR_LEASE', decimal(vehicleCfg.leasePerMonth).mul(12), vehicleCfg, vehicleCfg.allocation);
      }
      if (vehicleCfg.purchase !== undefined && vehicleCfg.lifeYears !== undefined && decimal(vehicleCfg.lifeYears).gt(0)) {
        const dep = decimal(vehicleCfg.purchase).sub(vehicleCfg.residual ?? '0').div(vehicleCfg.lifeYears);
        pushAllocatedFixed('TRACTOR_DEPRECIATION', dep, vehicleCfg, vehicleCfg.allocation);
      }
      if (vehicleCfg.insurancePerYear !== undefined) {
        pushAllocatedFixed('INSURANCE', decimal(vehicleCfg.insurancePerYear), vehicleCfg, vehicleCfg.allocation);
      }
    }

    const adBlueRatio = vehicleCfg?.adBlueRatio ?? companyCfg?.adBlueRatio;
    const adBlue = adBlueRatio !== undefined && companyCfg?.adBluePrice !== undefined
      ? { ratio: adBlueRatio, price: companyCfg.adBluePrice, currency: companyCfg.currency, source: companyCfg.source }
      : undefined;

    const configuration: Curve['configuration'] =
      vehicle?.type === 'TRACTOR'
        ? (trailer ? 'TRACTOR_TRAILER' : 'TRACTOR_SOLO')
        : vehicle?.type === 'RIGID'
          ? 'RIGID'
          : vehicle?.type === 'VAN'
            ? 'VAN'
            : 'TRACTOR_TRAILER';

    const validCurrency = financeCurrency.safeParse(companyCfg?.currency).data ?? params.currency;
    const effectiveFuelPrice = params.fuelPrice ?? companyCfg?.fuelPrice;

    return {
      vehicleAsset,
      finance: {
        currency: params.currency,
        date: params.day,
        configuration,
        curve,
        fuelPrice: effectiveFuelPrice,
        fuelPriceCurrency: params.fuelPrice !== undefined ? (params.fuelPriceCurrency ?? params.currency) : validCurrency,
        fuelSource: params.fuelPrice !== undefined ? { label: 'MANUAL_ROUTING_INPUT', evidence: 'C' } : companyCfg?.source,
        adBlue,
        commission: companyCfg?.commission,
        commissionSource: companyCfg?.source,
        targetMargin: companyCfg?.targetMargin,
        lines,
        exchange: params.exchange ?? [],
        variableOnly: params.variableOnly,
        restrictedByRole: false,
      },
      listingMeta: listing
        ? {
            version: listing.version,
            price: listing.price ? listing.price.toFixed(2) : null,
            currency: listing.currency as 'EUR' | 'TRY' | 'USD' | 'GBP',
          }
        : null,
    };
  }

  async geocode(request: ApiRequest, input: GeocodeRequest) {
    this.assertProviderPermission(input.preferredProvider);
    const organizationId = request.scope!.organizationId;
    const t0 = performance.now();
    // Execute provider HTTP call strictly OUTSIDE database transactions
    const res = await this.engine.geocodeLocation(input, {
      tenantId: organizationId,
      dailyBudget: this.config.routing.tenantDailyBudget,
    });
    const latencyMs = Math.round(performance.now() - t0);

    let referenceId: string | null = null;
    if (input.persistReference && res.location.lat !== null && res.location.lng !== null) {
      const ref = await this.db.locationReference.create({
        data: {
          id: randomUUID(),
          organizationId,
          kind: res.location.kind,
          source: res.location.source,
          precision: res.location.precision,
          geocodingProvider: res.providerId,
          verificationStatus: res.location.verificationStatus,
          countryCode: res.location.countryCode,
          city: res.location.city,
          postalCode: res.location.postalCode,
          timeZone: res.location.timeZone,
          confidence: res.location.confidence !== null ? res.location.confidence.toFixed(4) : null,
          originalAddress: res.location.originalAddress,
          normalizedAddress: res.location.normalizedAddress,
          lat: res.location.lat,
          lng: res.location.lng,
          gateLat: res.location.gateLat,
          gateLng: res.location.gateLng,
          doorToDoorVerified: res.location.doorToDoorVerified,
          metadata: json({ alternatives: res.location.alternatives }),
          recordedAt: new Date(res.location.updatedAt ?? new Date().toISOString()),
        },
      });
      referenceId = ref.id;
    }

    if (res.providerId) {
      await this.recordProviderLog(organizationId, res.providerId, 'GEOCODE', res.status, latencyMs, false, null);
    }

    return { ...res, referenceId };
  }

  async calculate(request: ApiRequest, input: RouteCalculateRequest): Promise<RouteCalculateResponse> {
    this.assertProviderPermission(input.preferredProvider);
    const organizationId = request.scope!.organizationId;
    const userId = request.scope!.userId;
    const canViewFinance = permits(request.scope!.role, 'finance-estimate') || permits(request.scope!.role, 'finance-read');
    if (input.persistSnapshot && !permits(request.scope!.role, 'finance-estimate') && request.scope!.role === 'VIEWER') {
      // VIEWER cannot persist financial snapshots
      throw new ForbiddenException();
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const day = nowIso.slice(0, 10);

    const { vehicleAsset, finance, listingMeta } = await this.loadVehicleAndFinanceContext({
      organizationId,
      vehicleId: input.vehicleId,
      trailerId: input.trailerId,
      driverId: input.driverId,
      listingId: input.listingId,
      tripId: input.tripId,
      freightId: input.freightId,
      payloadKg: input.payloadKg,
      adrClass: input.adrClass,
      adrTunnelCode: input.adrTunnelCode,
      currency: input.currency,
      day,
      canViewFinance,
      fuelPrice: input.fuelPrice,
      fuelPriceCurrency: input.fuelPriceCurrency,
      exchange: input.exchange,
      variableOnly: input.variableOnly,
    });

    const vehicleProfile = buildTruckRouteProfile(vehicleAsset);
    const originInput = input.vehicleStartLocation ?? input.pickupLocation;
    const effectiveAdapter =
      (input.preferredProvider ? this.engine.getAdapter(input.preferredProvider) : undefined)
      ?? (this.config.routing.primaryProvider ? this.engine.getAdapter(this.config.routing.primaryProvider) : undefined);

    if (effectiveAdapter && effectiveAdapter.getCapability().configured && !finance.restrictedByRole) {
      const ck = buildRouteCacheKey({
        origin: originInput,
        pickup: input.pickupLocation,
        delivery: input.deliveryLocation,
        waypoints: input.waypoints,
        vehicleProfileHash: vehicleProfile.profileVersionHash,
        payloadKg: input.payloadKg,
        departureBucketIso: input.departureAt ?? nowIso,
        objectives: input.objectives,
        avoidTolls: input.avoidTolls,
        avoidFerry: input.avoidFerry,
        avoidCountries: input.avoidCountries,
        providerId: effectiveAdapter.providerId,
        providerVersion: effectiveAdapter.providerVersion,
      });
      const dbHit = await this.cache.getForTenant(organizationId, ck, now.getTime());
      if (dbHit && !input.persistSnapshot) {
        return { ...dbHit, cacheHit: true };
      }
    }

    const t0 = performance.now();
    // Provider calls stay OUTSIDE database transactions
    const response = await this.engine.calculateRoutes(
      {
        ...input,
        revenue: input.revenue ?? listingMeta?.price ?? undefined,
        revenueCurrency: input.revenueCurrency ?? listingMeta?.currency ?? input.currency,
      },
      {
        tenantId: organizationId,
        nowIso,
        vehicleAsset,
        finance,
        dailyBudget: this.config.routing.tenantDailyBudget,
      },
    );
    const latencyMs = Math.round(performance.now() - t0);

    if (!response.cacheHit && effectiveAdapter && !finance.restrictedByRole && response.status !== 'UNAVAILABLE' && response.status !== 'PROVIDER_UNCONFIGURED') {
      const ck = buildRouteCacheKey({
        origin: originInput,
        pickup: input.pickupLocation,
        delivery: input.deliveryLocation,
        waypoints: input.waypoints,
        vehicleProfileHash: vehicleProfile.profileVersionHash,
        payloadKg: input.payloadKg,
        departureBucketIso: input.departureAt ?? nowIso,
        objectives: input.objectives,
        avoidTolls: input.avoidTolls,
        avoidFerry: input.avoidFerry,
        avoidCountries: input.avoidCountries,
        providerId: response.providerUsed ?? effectiveAdapter.providerId,
        providerVersion: response.alternatives[0]?.providerVersion ?? effectiveAdapter.providerVersion,
      });
      await this.cache.setForTenant(organizationId, ck, response, effectiveAdapter.getCapability().cacheTtlSeconds, now.getTime());
    }

    if (response.providerUsed) {
      await this.recordProviderLog(
        organizationId,
        response.providerUsed,
        'CALCULATE',
        response.status,
        latencyMs,
        response.fallbackUsed,
        response.errorCode,
        response.cacheHit,
      );
    }

    if (!input.persistSnapshot || response.alternatives.length === 0) {
      return response;
    }

    const persisted = await this.store.write(request, 'read', async tx => {
      const reqId = randomUUID();
      await tx.routeRequest.create({
        data: {
          id: reqId,
          organizationId,
          actorId: userId,
          requestKind: 'CALCULATE',
          providerUsed: response.providerUsed,
          dataSourceKind: response.dataSourceKind,
          cacheHit: response.cacheHit,
          status: response.status,
          criteria: json({
            vehicleId: input.vehicleId ?? null,
            trailerId: input.trailerId ?? null,
            listingId: input.listingId ?? null,
            tripId: input.tripId ?? null,
            payloadKg: input.payloadKg,
            objectives: input.objectives,
          }),
        },
      });

      const selectedAlt = response.alternatives.find(a => a.alternativeId === response.selectedAlternativeId) ?? response.alternatives[0];
      const snapshotId = randomUUID();
      await tx.routeSnapshot.create({
        data: {
          id: snapshotId,
          requestId: reqId,
          organizationId,
          vehicleId: input.vehicleId ?? null,
          trailerId: input.trailerId ?? null,
          driverId: input.driverId ?? null,
          listingId: input.listingId ?? null,
          listingVersion: listingMeta?.version ?? null,
          freightId: input.freightId ?? null,
          tripId: input.tripId ?? null,
          providerId: response.providerUsed,
          providerVersion: selectedAlt?.providerVersion ?? null,
          dataSourceKind: response.dataSourceKind,
          routeStatus: response.status,
          vehicleProfileHash: response.vehicleProfile.profileVersionHash,
          vehicleProfile: json(response.vehicleProfile),
          cpieEngineVersion: response.cpieEngineVersion,
          currency: input.currency,
          totalDistanceKm: selectedAlt ? selectedAlt.totalDistanceKm.toFixed(3) : null,
          tollAmount: selectedAlt?.tollSummary.completeTotalAmount ?? null,
          selectedAlternativeId: selectedAlt?.alternativeId ?? null,
          responseSnapshot: json(response),
        },
      });

      for (const alt of response.alternatives) {
        const altDbId = randomUUID();
        await tx.routeAlternative.create({
          data: {
            id: altDbId,
            snapshotId,
            alternativeKey: alt.alternativeId,
            label: alt.label,
            isRecommended: alt.isRecommended,
            objectivesMatched: alt.objectivesMatched,
            totalDistanceKm: alt.totalDistanceKm.toFixed(3),
            emptyDistanceKm: alt.emptyDistanceKm.toFixed(3),
            loadedDistanceKm: alt.loadedDistanceKm.toFixed(3),
            totalDrivingMinutes: alt.totalDrivingMinutes,
            totalCalendarMinutes: alt.totalCalendarMinutes,
            geometryFingerprint: alt.geometryFingerprint,
            countrySequence: alt.countrySequence,
            routeConfidence: alt.routeConfidence,
            tollCoverageStatus: alt.tollSummary.coverageStatus,
            restrictionsChecked: alt.restrictions.vehicleRestrictionsChecked,
            restrictions: json(alt.restrictions),
          },
        });

        for (const leg of alt.legs) {
          const legDbId = randomUUID();
          await tx.routeLeg.create({
            data: {
              id: legDbId,
              alternativeId: altDbId,
              sequence: leg.sequence,
              legKind: leg.legKind,
              payloadKg: leg.payloadKg,
              isLoaded: leg.isLoaded,
              distanceKm: leg.distanceKm.toFixed(3),
              drivingMinutes: leg.drivingMinutes,
              calendarDurationMinutes: leg.calendarDurationMinutes,
              departureAt: new Date(leg.departureAt),
              arrivalAt: new Date(leg.arrivalAt),
              geometryFingerprint: leg.geometryFingerprint,
              geometry: json(leg.geometry),
              countryBreakdown: json(leg.countryBreakdown),
            },
          });

          if (leg.segments.length > 0) {
            await tx.routeSegment.createMany({
              data: leg.segments.map(seg => ({
                id: randomUUID(),
                legId: legDbId,
                sequence: seg.sequence,
                countryCode: seg.countryCode,
                roadName: seg.roadName,
                roadClass: seg.roadClass,
                isTollRoad: seg.isTollRoad,
                distanceKm: seg.distanceKm.toFixed(3),
                drivingMinutes: seg.drivingMinutes,
                estimatedArrivalAt: new Date(seg.estimatedArrivalAt),
                trafficDelayIncluded: seg.trafficDelayIncludedInEta,
                elevationGainM: seg.elevationGainM,
                averageGradePct: seg.averageGradePct,
                weatherSampleAtIso: new Date(seg.weatherSampleAtIso),
                borderWaitMinutes: seg.borderWaitMinutes,
              })),
            });
          }
        }

        if (alt.tollSummary.events.length > 0) {
          await tx.tollChargeEvent.createMany({
            data: alt.tollSummary.events.map(ev => ({
              id: randomUUID(),
              alternativeId: altDbId,
              chargeEventId: ev.chargeEventId,
              chargeKey: ev.chargeKey,
              country: ev.country,
              operator: ev.operator,
              chargeType: ev.chargeType,
              segmentId: ev.segmentId,
              crossingAt: ev.crossingAt ? new Date(ev.crossingAt) : null,
              vehicleClass: ev.vehicleClass,
              amount: ev.amount,
              currency: ev.currency,
              normalizedAmount: ev.normalizedAmount,
              normalizedCurrency: ev.normalizedCurrency,
              taxBasis: ev.taxBasis,
              tariffVersion: ev.tariffVersion,
              source: ev.source,
              calculatedAt: new Date(ev.calculatedAt),
              coverageStatus: ev.coverageStatus,
              vignetteOwnership: ev.vignetteOwnership,
              manualOverride: json(ev.manualOverride),
              originalAutoSnapshot: json(ev),
            })),
          });
        }

        if (alt.economicSummary && !alt.economicSummary.redactedByRole) {
          await tx.routeEconomicEstimate.create({
            data: {
              id: randomUUID(),
              snapshotId,
              alternativeId: altDbId,
              comparable: alt.economicSummary.comparable,
              economicScope: alt.economicSummary.economicScope,
              currency: alt.economicSummary.currency,
              revenue: alt.economicSummary.revenue,
              fuelLitres: alt.economicSummary.fuelLitres,
              fuelCost: alt.economicSummary.fuelCost,
              tollCost: alt.economicSummary.tollCost,
              knownCost: alt.economicSummary.knownCost,
              totalCost: alt.economicSummary.totalCost,
              profit: alt.economicSummary.profit,
              evidence: alt.economicSummary.evidence,
              coverage: alt.economicSummary.coverage,
              cpieEngineVersion: response.cpieEngineVersion,
              lines: json(alt.economicSummary.lines),
              countryAllocation: json(alt.economicSummary.countryAllocation),
            },
          });
        }
      }

      await this.audit.record(request, 'ROUTE_CALCULATED', { resourceId: snapshotId }, tx);
      return { snapshotId, requestId: reqId };
    });

    return {
      ...response,
      snapshotId: persisted.snapshotId,
      requestId: persisted.requestId,
    };
  }

  async returnCompare(request: ApiRequest, input: RouteReturnCompareRequest) {
    this.assertProviderPermission(input.preferredProvider);
    const organizationId = request.scope!.organizationId;
    const canViewFinance = permits(request.scope!.role, 'finance-estimate') || permits(request.scope!.role, 'finance-read');
    const nowIso = new Date().toISOString();
    const day = nowIso.slice(0, 10);

    const { vehicleAsset, finance } = await this.loadVehicleAndFinanceContext({
      organizationId,
      vehicleId: input.vehicleId,
      trailerId: input.trailerId,
      driverId: input.driverId,
      listingId: input.listingId,
      tripId: input.tripId,
      payloadKg: input.outboundPayloadKg,
      currency: input.currency,
      day,
      canViewFinance,
      fuelPrice: input.fuelPrice,
      fuelPriceCurrency: input.fuelPriceCurrency,
      exchange: input.exchange,
    });

    return this.engine.compareReturnLoads(input, {
      tenantId: organizationId,
      nowIso,
      vehicleAsset,
      finance,
      dailyBudget: this.config.routing.tenantDailyBudget,
    });
  }

  async listSnapshots(request: ApiRequest, query: { page: number; limit: number }) {
    const organizationId = request.scope!.organizationId;
    const canViewFinance = permits(request.scope!.role, 'finance-estimate') || permits(request.scope!.role, 'finance-read');
    const [total, rows] = await Promise.all([
      this.db.routeSnapshot.count({ where: { organizationId } }),
      this.db.routeSnapshot.findMany({
        where: { organizationId },
        orderBy: [{ createdAt: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);
    return {
      page: query.page,
      limit: query.limit,
      total,
      items: rows.map(r => ({
        id: r.id,
        requestId: r.requestId,
        vehicleId: r.vehicleId,
        trailerId: r.trailerId,
        listingId: r.listingId,
        tripId: r.tripId,
        providerId: (r.providerId as RoutingProviderId | null) ?? null,
        dataSourceKind: r.dataSourceKind as RouteCalculateResponse['dataSourceKind'],
        routeStatus: r.routeStatus,
        totalDistanceKm: r.totalDistanceKm ? r.totalDistanceKm.toFixed(2) : null,
        tollAmount: canViewFinance && r.tollAmount ? r.tollAmount.toFixed(2) : null,
        currency: r.currency as 'EUR' | 'TRY' | 'USD' | 'GBP',
        cpieEngineVersion: r.cpieEngineVersion,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  }

  async getSnapshot(request: ApiRequest, snapshotId: string) {
    const parsedId = idSchema.safeParse(snapshotId);
    if (!parsedId.success) throw new BadRequestException({ fields: ['id'] });
    const organizationId = request.scope!.organizationId;
    const canViewFinance = permits(request.scope!.role, 'finance-estimate') || permits(request.scope!.role, 'finance-read');

    const snap = await this.db.routeSnapshot.findFirst({
      where: { id: parsedId.data, organizationId },
    });
    if (!snap) throw new NotFoundException();

    const parsed = routeCalculateResponseSchema.parse(snap.responseSnapshot);
    if (!canViewFinance) {
      return {
        ...parsed,
        snapshotId: snap.id,
        alternatives: parsed.alternatives.map(alt => ({
          ...alt,
          objectivesMatched: alt.objectivesMatched.filter(o => o !== 'LOWEST_ECONOMIC_COST'),
          economicSummary: null,
        })),
      };
    }
    return { ...parsed, snapshotId: snap.id };
  }

  async overrideTollEvent(
    request: ApiRequest,
    snapshotId: string,
    chargeEventId: string,
    input: RouteManualTollOverrideRequest,
  ) {
    const parsedSnap = idSchema.safeParse(snapshotId);
    if (!parsedSnap.success) throw new BadRequestException({ fields: ['snapshotId'] });
    const actorId = request.scope!.userId;
    const nowIso = new Date().toISOString();
    const day = nowIso.slice(0, 10);

    return this.store.write(request, 'finance-cost', async (tx, organizationId) => {
      const snap = await tx.routeSnapshot.findFirst({
        where: { id: parsedSnap.data, organizationId },
        include: { alternatives: { include: { tollEvents: true } } },
      });
      if (!snap) throw new NotFoundException();

      const targetEventRow = snap.alternatives
        .flatMap(a => a.tollEvents)
        .find(e => e.chargeEventId === chargeEventId || e.id === chargeEventId);
      if (!targetEventRow) throw new NotFoundException();

      const currentParsed = tollChargeEventSchema.parse(targetEventRow.originalAutoSnapshot ?? {
        chargeEventId: targetEventRow.chargeEventId,
        chargeKey: targetEventRow.chargeKey,
        country: targetEventRow.country,
        operator: targetEventRow.operator,
        chargeType: targetEventRow.chargeType,
        segmentId: targetEventRow.segmentId,
        crossingAt: targetEventRow.crossingAt?.toISOString() ?? null,
        vehicleClass: targetEventRow.vehicleClass,
        amount: targetEventRow.amount?.toFixed(2) ?? null,
        currency: targetEventRow.currency,
        normalizedAmount: targetEventRow.normalizedAmount?.toFixed(2) ?? null,
        normalizedCurrency: targetEventRow.normalizedCurrency,
        taxBasis: targetEventRow.taxBasis,
        tariffVersion: targetEventRow.tariffVersion,
        source: targetEventRow.source,
        calculatedAt: targetEventRow.calculatedAt.toISOString(),
        coverageStatus: targetEventRow.coverageStatus,
        vignetteOwnership: targetEventRow.vignetteOwnership,
      });

      const updated = applyManualTollOverride({
        event: currentParsed,
        amount: input.amount,
        currency: input.currency,
        targetCurrency: snap.currency as 'EUR' | 'TRY' | 'USD' | 'GBP',
        day,
        exchange: [],
        actorId,
        nowIso,
        reason: input.reason,
        sourceLabel: input.sourceLabel,
      });
      if (!updated) {
        throw new BadRequestException({ code: 'FX_MISSING', message: 'Exchange rate missing for toll override currency.' });
      }

      await tx.tollChargeEvent.update({
        where: { id: targetEventRow.id },
        data: {
          amount: updated.amount,
          currency: updated.currency,
          normalizedAmount: updated.normalizedAmount,
          source: updated.source,
          coverageStatus: updated.coverageStatus,
          calculatedAt: new Date(nowIso),
          manualOverride: json(updated.manualOverride),
        },
      });

      // Keep original snapshot response untouched on automatic snapshot or recompute toll totals in response
      const resp = routeCalculateResponseSchema.parse(snap.responseSnapshot);
      const updatedAlts = resp.alternatives.map(alt => {
        if (!alt.tollSummary.events.some(e => e.chargeEventId === targetEventRow.chargeEventId)) return alt;
        const nextEvents = alt.tollSummary.events.map(e =>
          e.chargeEventId === targetEventRow.chargeEventId ? updated : e,
        );
        const allPriced = nextEvents.every(e => e.normalizedAmount !== null && e.coverageStatus !== 'UNAVAILABLE');
        const sumKnown = nextEvents.reduce(
          (acc, e) => (e.normalizedAmount !== null ? acc.add(e.normalizedAmount) : acc),
          decimal(0),
        );
        return {
          ...alt,
          tollSummary: {
            ...alt.tollSummary,
            coverageStatus: allPriced ? ('VERIFIED_PRICED' as const) : ('PARTIAL' as const),
            knownTotalAmount: sumKnown.toFixed(2),
            completeTotalAmount: allPriced ? sumKnown.toFixed(2) : null,
            events: nextEvents,
          },
        };
      });
      const updatedResp: RouteCalculateResponse = { ...resp, alternatives: updatedAlts };
      await tx.routeSnapshot.update({
        where: { id: snap.id },
        data: {
          responseSnapshot: json(updatedResp),
          tollAmount: updatedAlts[0]?.tollSummary.completeTotalAmount ?? null,
        },
      });

      await this.audit.record(request, 'ROUTE_TOLL_OVERRIDDEN', { resourceId: targetEventRow.id }, tx);
      return updated;
    });
  }

  private async recordProviderLog(
    organizationId: string,
    providerId: RoutingProviderId,
    operation: string,
    status: string,
    latencyMs: number,
    fallbackUsed: boolean,
    errorCode: string | null,
    cacheHit = false,
  ) {
    const dayUtc = new Date().toISOString().slice(0, 10);
    await Promise.all([
      this.db.routingProviderLog.create({
        data: {
          id: randomUUID(),
          organizationId,
          providerId,
          operation,
          status,
          latencyMs,
          fallbackUsed,
          errorCode,
        },
      }),
      this.db.routingProviderUsage.upsert({
        where: { organizationId_dayUtc_providerId: { organizationId, dayUtc, providerId } },
        create: {
          organizationId,
          dayUtc,
          providerId,
          requestCount: cacheHit ? 0 : 1,
          cacheHits: cacheHit ? 1 : 0,
          errors: errorCode ? 1 : 0,
        },
        update: {
          requestCount: { increment: cacheHit ? 0 : 1 },
          cacheHits: { increment: cacheHit ? 1 : 0 },
          errors: { increment: errorCode ? 1 : 0 },
        },
      }),
    ]);
  }
}

@ApiTags('Rota ve Geçiş Ücretleri')
@Controller('routing')
class RoutingController {
  constructor(private readonly service: RoutingService) {}

  @Get('providers')
  @OrganizationAccess('read')
  @Contract({ result: providerStatusResponseSchema, errors: [401, 403] })
  providers(@Req() request: ApiRequest) {
    return this.service.getProviders(request);
  }

  @Post('geocode')
  @HttpCode(200)
  @OrganizationAccess('read')
  @Contract({ body: geocodeRequestSchema, result: geocodeResponseSchema, errors: [400, 401, 403] })
  geocode(@Req() request: ApiRequest, @Body(new SchemaPipe(geocodeRequestSchema)) body: GeocodeRequest) {
    return this.service.geocode(request, body);
  }

  @Post('calculate')
  @HttpCode(200)
  @OrganizationAccess('read')
  @Contract({ body: routeCalculateRequestSchema, result: routeCalculateResponseSchema, errors: [400, 401, 403, 404] })
  calculate(@Req() request: ApiRequest, @Body(new SchemaPipe(routeCalculateRequestSchema)) body: RouteCalculateRequest) {
    return this.service.calculate(request, body);
  }

  @Post('return-compare')
  @HttpCode(200)
  @OrganizationAccess('read')
  @Contract({ body: routeReturnCompareRequestSchema, result: routeReturnCompareResponseSchema, errors: [400, 401, 403, 404] })
  returnCompare(@Req() request: ApiRequest, @Body(new SchemaPipe(routeReturnCompareRequestSchema)) body: RouteReturnCompareRequest) {
    return this.service.returnCompare(request, body);
  }

  @Get('snapshots')
  @OrganizationAccess('read')
  @Contract({ query: pageQuerySchema, result: snapshotListSchema, errors: [400, 401, 403] })
  snapshots(@Req() request: ApiRequest, @Query(new SchemaPipe(pageQuerySchema)) query: { page: number; limit: number }) {
    return this.service.listSnapshots(request, query);
  }

  @Get('snapshots/:id')
  @OrganizationAccess('read')
  @Contract({ result: routeCalculateResponseSchema, errors: [400, 401, 403, 404] })
  snapshot(@Req() request: ApiRequest, @Param('id') id: string) {
    return this.service.getSnapshot(request, id);
  }

  @Patch('snapshots/:snapshotId/tolls/:chargeEventId')
  @OrganizationAccess('finance-cost')
  @Contract({ body: routeManualTollOverrideRequestSchema, result: tollChargeEventSchema, errors: [400, 401, 403, 404] })
  overrideToll(
    @Req() request: ApiRequest,
    @Param('snapshotId') snapshotId: string,
    @Param('chargeEventId') chargeEventId: string,
    @Body(new SchemaPipe(routeManualTollOverrideRequestSchema)) body: RouteManualTollOverrideRequest,
  ) {
    return this.service.overrideTollEvent(request, snapshotId, chargeEventId, body);
  }
}

// Keep evaluateAlternativeEconomics reachable for direct matching/routing tests if needed
export { evaluateAlternativeEconomics };

@Module({
  imports: [ConfigModule, DatabaseModule, AuthorizationModule, OperationsStoreModule],
  controllers: [RoutingController],
  providers: [RoutingService],
  exports: [RoutingService],
})
export class RoutingModule {}
