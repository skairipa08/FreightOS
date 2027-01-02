import { matchesDeviceStart } from './gps-approach';
import { enforce } from './billing-policy';
import { Body, Controller, ForbiddenException, HttpCode, Inject, Injectable, Module, NotFoundException, Optional, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  matchingEvaluateInputSchema,
  matchingEvaluateResponseSchema,
  matchingSearchInputSchema,
  matchingSearchResponseSchema,
  returnLoadSearchInputSchema,
  returnLoadResponseSchema,
  storedTripSnapshotSchema,
  type CandidateRoadDistanceInput,
  type MatchingCandidate,
  type MatchingEvaluateInput,
  type MatchingSearchInput,
  type ReturnLoadCandidate,
  type ReturnLoadSearchInput,
} from '@freightos/contracts';
import {
  DEFAULT_MATCHING_WEIGHTS,
  MATCHING_POLICY_VERSION,
  evaluateCandidatePair,
  evaluateEligibility,
  evaluateReturnLoadCandidate,
  findAlternativeAssets,
  rankCandidates,
  rankReturnLoadCandidates,
  type MatchingListingInput,
  type MatchingVehicleInput,
} from '@freightos/matching';
import type { CostInput, RouteCalculateResponse } from '@freightos/contracts';
import type { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AuditLogs } from './audit-logs';
import { AuthorizationModule, OrganizationAccess, permits } from './authorization';
import { CONFIG, ConfigModule, type Config } from './config';
import { decimal, money } from './cpie';
import { json } from './finance-estimates';
import { SchemaPipe, type ApiRequest } from './http';
import { marketActor } from './marketplace-access';
import { CandidateFinder, type LoadedMatchingBatch } from './matching-candidates';
import { Contract } from './openapi';
import { OperationsStore, OperationsStoreModule } from './operations-store';
import { localGatewayEndpoint, unverifiedOsmWarning, canRecommendRoute, inferTurkishProvincePlates } from '@freightos/routing';
import { LiveDataModule } from './live-data/controller';
import { LiveDataService } from './live-data/service';
import { RoutingModule, RoutingService } from './routing';

function sharedScenario(input: MatchingSearchInput | ReturnLoadSearchInput) {
  if (input.syntheticScenarioDistance) return input.syntheticScenarioDistance;
  if (input.manualLoadedKm === undefined && input.manualEmptyKm === undefined) return undefined;
  return { loadedKm: input.manualLoadedKm, emptyKm: input.manualEmptyKm };
}

function normalizeCity(v: string | null | undefined): string {
  return (v ?? '').trim().toLocaleLowerCase('en-US');
}

function resolveCandidateDistance(
  entries: readonly CandidateRoadDistanceInput[],
  params: {
    departureCity: string | null | undefined;
    listing: MatchingListingInput;
    vehicle: MatchingVehicleInput;
    trailer: MatchingVehicleInput | null;
  },
): CandidateRoadDistanceInput | undefined {
  const { listing, vehicle, trailer } = params;
  return entries.find(entry => {
    if (entry.listingId !== listing.id || entry.listingVersion !== listing.version) return false;
    if (entry.vehicleId !== undefined && entry.vehicleId !== vehicle.id) return false;
    if (entry.trailerId !== undefined && (entry.trailerId ?? null) !== (trailer?.id ?? null)) return false;
    if (entry.originCity !== undefined && normalizeCity(entry.originCity) !== normalizeCity(params.departureCity)) return false;
    if (entry.pickupCity !== undefined && normalizeCity(entry.pickupCity) !== normalizeCity(listing.terms.originCity)) return false;
    if (entry.deliveryCity !== undefined && normalizeCity(entry.deliveryCity) !== normalizeCity(listing.terms.destinationCity)) return false;
    return true;
  });
}

/**
 * AUD-35: Derive effective working wait hours from a routed alternative without inventing
 * a 120-minute fallback on top of traffic delay or double-counting embedded delays.
 * - Explicit caller waitHours always wins.
 * - When trafficSummary.includedInProviderEta is true, traffic delay is already in drivingMinutes/ETA.
 * - When neither operational wait nor non-embedded traffic delay is reported, returns undefined
 *   so the documented baseline waiting policy (options.waitHours ?? '2') applies unchanged.
 */
export function resolveRouteWaitHours(
  alt: {
    trafficSummary?: { totalDelayMinutes?: number | null; includedInProviderEta?: boolean | null } | null;
    driverCompliance?: { totalWaitMinutes?: number | null } | null;
  } | null | undefined,
  explicitWaitHours?: string | null,
): string | undefined {
  if (explicitWaitHours !== undefined && explicitWaitHours !== null) return explicitWaitHours;
  if (!alt) return undefined;
  const embedded = Boolean(alt.trafficSummary?.includedInProviderEta);
  const trafficDelayMin = embedded ? 0 : Math.max(0, alt.trafficSummary?.totalDelayMinutes ?? 0);
  const complianceWaitMin = Math.max(0, alt.driverCompliance?.totalWaitMinutes ?? 0);
  if (trafficDelayMin === 0 && complianceWaitMin === 0) return undefined;
  return ((complianceWaitMin + trafficDelayMin) / 60).toFixed(2);
}

@Injectable()
export class MatchingService {
  constructor(
    private readonly store: OperationsStore,
    private readonly finder: CandidateFinder,
    private readonly audit: AuditLogs,
    @Optional() private readonly routing?: RoutingService,
    @Optional() @Inject(CONFIG) private readonly config?: Config,
    @Optional() private readonly liveData?: LiveDataService,
  ) {}

  private async enrichFinanceWithLiveData(
    finance: ReturnType<CandidateFinder['buildFinanceContext']>,
    params: {
      day: string;
      currency: 'EUR' | 'TRY' | 'USD' | 'GBP';
      originCountry?: string | null;
      originCity?: string | null;
      destCountry?: string | null;
      destCity?: string | null;
      energy?: string | null;
      canViewFinance: boolean;
    },
  ): Promise<void> {
    if (!this.liveData || !params.canViewFinance) return;
    if (finance.exchange && finance.exchange.length > 0 && finance.fuelPrice !== undefined) return;
    const prevFuelPrice = finance.fuelPrice;
    const prevFuelPriceCurrency = finance.fuelPriceCurrency;
    try {
      const plates = inferTurkishProvincePlates([
        { country: params.originCountry, city: params.originCity },
        { country: params.destCountry, city: params.destCity },
      ]);
      const bundle = await this.liveData.getReferenceBundle({
        date: params.day,
        targetCurrency: params.currency,
        provincePlateCodes: plates,
      });
      if ((!finance.exchange || finance.exchange.length === 0) && bundle.fx.freshness === 'LIVE' && bundle.fx.exchange.length > 0) {
        finance.exchange = bundle.fx.exchange.map((fx) => ({
          date: fx.date,
          from: fx.from as 'EUR' | 'TRY' | 'USD' | 'GBP',
          to: fx.to as 'EUR' | 'TRY' | 'USD' | 'GBP',
          rate: fx.rate,
          kind: 'MANUAL' as const,
          source: { ...fx.source, validOn: fx.date },
        }));
      }
      const dieselAllowed = !params.energy || params.energy === 'DIESEL';
      if (
        dieselAllowed
        && finance.fuelPrice === undefined
        && bundle.fuel.diesel?.isAuthorizedCommercial
        && (bundle.fuel.diesel.freshness === 'LIVE' || bundle.fuel.diesel.freshness === 'FRESH')
      ) {
        finance.fuelPrice = bundle.fuel.diesel.priceTry;
        finance.fuelPriceCurrency = 'TRY';
        const isPartialCorridorFuel =
          plates.length > 1
          && bundle.fuel.diesel.granularity !== 'NATIONAL'
          && bundle.fuel.diesel.provincePlateCode !== null;
        finance.fuelSource = {
          label: isPartialCorridorFuel
            ? `${bundle.fuel.diesel.provider}:${bundle.fuel.diesel.effectiveDate}:${bundle.fuel.diesel.granularity}:PARTIAL_CORRIDOR(${bundle.fuel.diesel.provincePlateCode}/${plates.join(',')})`
            : `${bundle.fuel.diesel.provider}:${bundle.fuel.diesel.effectiveDate}:${bundle.fuel.diesel.granularity}`,
          evidence: !isPartialCorridorFuel && bundle.fuel.diesel.provider.startsWith('EPDK') ? 'A' : 'B',
        };
      }
      // Only fuel price changes unconditionally invalidate cached estimates; FX snapshot compatibility
      // (including unused third-party FX pairs vs required cross-currency rates) is checked by @freightos/matching.
      if (
        finance.fuelPrice !== prevFuelPrice
        || finance.fuelPriceCurrency !== prevFuelPriceCurrency
      ) {
        finance.existingEstimate = null;
      }
    } catch {
      // Keep missing FX/fuel unset — NEVER substitute zero or synthetic values.
    }
  }

  async search(request: ApiRequest, input: MatchingSearchInput) {
    const gps = input.gps;
    if (gps) {
      const age = Date.now() - Date.parse(gps.recordedAt);
      if (!permits(request.scope!.role, 'dispatch') || !input.vehicleId || age < 0 || age >= 90000 ||
        !this.config || this.config.routing.primaryProvider !== 'CUSTOM' ||
        !localGatewayEndpoint(this.config.routing.customBaseUrl, '/progress', this.config.nodeEnv === 'production')) {
        throw new ForbiddenException();
      }
      input = { ...input, sortBy: 'empty_km', useTruckRouting: true, includeIneligible: false,
        includeAlternatives: false, manualLocation: undefined, candidateDistances: [],
        syntheticScenarioDistance: undefined, manualEmptyKm: undefined, manualLoadedKm: undefined };
    }
    const startTotal = performance.now();
    const canViewFinance = permits(request.scope!.role, 'finance-estimate') || permits(request.scope!.role, 'finance-read');
    const now = new Date();
    const nowIso = now.toISOString();
    const day = nowIso.slice(0, 10);

    const tQueryStart = performance.now();
    const { organizationId, batch } = await this.store.db.$transaction(async tx => {
      const actor = await marketActor(tx, request, 'carrier');
      await enforce(tx,request,'matching');
      const loadedBatch: LoadedMatchingBatch = await this.finder.loadSearchBatch(tx, {
        organizationId: actor.organizationId,
        now,
        day,
        originCountry: input.originCountry,
        destinationCountry: input.destinationCountry,
        originCity: input.originCity,
        destinationCity: input.destinationCity,
        pickupFrom: input.pickupFrom,
        pickupTo: input.pickupTo,
        canViewFinance,
      });
      return { organizationId: actor.organizationId, batch: loadedBatch };
    }, { isolationLevel: 'RepeatableRead' });
    const candidateQueryMs = Number((performance.now() - tQueryStart).toFixed(2));

    const motorVehicles = batch.vehicles.filter(v => v.type !== 'TRAILER');
    const trailers = batch.vehicles.filter(v => v.type === 'TRAILER');
    const selectedVehicle = input.vehicleId
      ? batch.vehicles.find(v => v.id === input.vehicleId) ?? null
      : motorVehicles[0] ?? null;

    if (input.vehicleId && !selectedVehicle) throw new NotFoundException();
    if (input.trailerId && !batch.vehicles.some(v => v.id === input.trailerId && v.type === 'TRAILER')) {
      throw new NotFoundException();
    }
    if (input.driverId && !batch.drivers.some(d => d.id === input.driverId)) {
      throw new NotFoundException();
    }

    const selectedTrailer = input.trailerId !== undefined
      ? (input.trailerId ? trailers.find(t => t.id === input.trailerId) ?? null : null)
      : selectedVehicle?.type === 'TRACTOR'
        ? trailers.find(t => t.status === 'AVAILABLE') ?? trailers[0] ?? null
        : null;

    const selectedDriver = input.driverId
      ? batch.drivers.find(d => d.id === input.driverId) ?? null
      : batch.drivers.find(d => d.status === 'AVAILABLE') ?? null;

    if (!selectedVehicle) {
      return {
        policyVersion: MATCHING_POLICY_VERSION,
        evaluatedAt: nowIso,
        sortBy: input.sortBy,
        currency: input.currency,
        totalCandidatesEvaluated: 0,
        scanScope: {
          totalMatchingListings: batch.totalMatchingListings,
          scannedListings: batch.scannedListings,
          economicallyEvaluatedListings: 0,
          partialScan: batch.partialScan,
          budgetExhausted: batch.budgetExhausted,
          eligibleCandidates: 0,
          routedCandidates: 0,
          routeCacheHits: 0,
          routeCacheMisses: 0,
          providerCalls: 0,
          routeBudget: 0,
          remainingQuota: 0,
          routeBudgetExhausted: false,
          providerErrorCount: 0,
        },
        counts: { eligible: 0, conditional: 0, ineligible: 0 },
        items: [],
        page: input.page,
        limit: input.limit,
        total: 0,
        timingsMs: {
          candidateQueryMs,
          eligibilityMs: 0,
          cpieMs: 0,
          alternativesMs: 0,
          rankingMs: 0,
          totalMs: Number((performance.now() - startTotal).toFixed(2)),
        },
      };
    }

    // Multi-stage truck routing (strictly OUTSIDE DB transaction, budget-capped, operational pre-filter first)
    const routeByListing = new Map<string, RouteCalculateResponse>();
    let eligibleCandidatesCount = 0;
    let routedCandidates = 0;
    let routeCacheHits = 0;
    let routeCacheMisses = 0;
    let providerCalls = 0;
    let providerErrorCount = 0;
    const configuredSearchBudget = this.config?.routing.searchRouteBudget ?? 15;
    const requestedRouteBudget = input.useTruckRouting ? Math.min(input.routeBudget ?? configuredSearchBudget, configuredSearchBudget) : 0;
    let remainingQuota = requestedRouteBudget;
    let routeBudgetExhausted = false;

    if (input.useTruckRouting && this.routing) {
      const status = await this.routing.getProviders(request);
      remainingQuota = status.tenantQuota.remainingToday;
      const startCity = input.manualLocation?.city ?? selectedVehicle.lastKnownCity ?? batch.lastTripByVehicle.get(selectedVehicle.id)?.city;
      const startCountry = input.manualLocation?.country ?? selectedVehicle.lastKnownCountry ?? batch.lastTripByVehicle.get(selectedVehicle.id)?.country;

      for (const listing of batch.listings) {
        const preElig = evaluateEligibility({
          listing,
          vehicle: selectedVehicle,
          trailer: selectedTrailer,
          driver: selectedDriver,
          openTrips: batch.openTrips,
          options: {
            nowIso,
            organizationId,
            organizationTimeZone: batch.organizationTimeZone,
            manualLocation: input.manualLocation,
            lastTripDestination: batch.lastTripByVehicle.get(selectedVehicle.id) ?? null,
          },
        });
        if (preElig.status === 'INELIGIBLE') continue;
        eligibleCandidatesCount += 1;

        const scopedDist = resolveCandidateDistance(input.candidateDistances, {
          departureCity: startCity,
          listing,
          vehicle: selectedVehicle,
          trailer: selectedTrailer,
        });
        if (scopedDist) continue;

        if (providerCalls >= requestedRouteBudget || remainingQuota <= 0) {
          routeBudgetExhausted = true;
          continue;
        }

        try {
          const rRes = await this.routing.calculate(request, {
            vehicleId: selectedVehicle.id,
            trailerId: selectedTrailer?.id ?? null,
            driverId: selectedDriver?.id,
            listingId: listing.id,
            vehicleStartLocation: gps ? { kind: 'LIVE_GPS', lat: Number(gps.lat.toFixed(3)), lng: Number(gps.lng.toFixed(3)) }
              : startCity && startCountry
              ? { kind: 'VEHICLE_LAST_KNOWN', city: startCity, country: startCountry }
              : undefined,
            pickupLocation: { kind: 'CITY_COUNTRY', city: listing.terms.originCity, country: listing.terms.originCountry },
            deliveryLocation: { kind: 'CITY_COUNTRY', city: listing.terms.destinationCity, country: listing.terms.destinationCountry },
            waypoints: [],
            departureAt: listing.terms.pickup.start,
            promisedDeliveryAt: listing.terms.delivery.end,
            payloadKg: listing.terms.weightKg,
            adrClass: listing.terms.adr ? 'OTHER' : undefined,
            revenue: listing.terms.price ?? undefined,
            revenueCurrency: listing.terms.currency,
            currency: input.currency,
            objectives: ['FASTEST', 'SHORTEST', 'LOWEST_ECONOMIC_COST'],
            avoidTolls: false,
            avoidFerry: false,
            avoidCountries: [],
            existingVignettes: [],
            ...(gps ? { preferredProvider: 'CUSTOM' as const } : {}),
            allowFallbackProvider: !gps,
            fuelPrice: input.fuelPrice,
            fuelPriceCurrency: input.fuelPriceCurrency,
            exchange: input.exchange,
            variableOnly: input.variableOnly,
            persistSnapshot: false,
          });
          if (rRes.quotaRemaining !== null) remainingQuota = rRes.quotaRemaining;
          if (rRes.cacheHit) {
            routeCacheHits += 1;
          } else if (rRes.providerUsed) {
            routeCacheMisses += 1;
            providerCalls += 1;
          }
          if (gps && !matchesDeviceStart(gps, rRes)) continue;
          if (rRes.alternatives.some(a => (gps || unverifiedOsmWarning(a.warnings))
            && ((!gps && (!startCity || !startCountry)) || !a.legs.some(l => l.legKind === 'EMPTY_APPROACH')))) continue;
          if (rRes.alternatives.length > 0) {
            routedCandidates += 1;
            routeByListing.set(listing.id, rRes);
          } else if (rRes.errorCode) {
            providerErrorCount += 1;
          }
        } catch {
          providerErrorCount += 1;
        }
      }
    }

    const candidates: MatchingCandidate[] = [];
    const approaches = new Map<string, CandidateRoadDistanceInput[]>();
    if (input.includeAlternatives) {
      for (const distance of input.candidateDistances) {
        if (!distance.vehicleId || !distance.originCity) continue;
        const key = distance.listingId + ':' + distance.vehicleId;
        const entries = approaches.get(key) ?? [];
        entries.push(distance);
        approaches.set(key, entries);
      }
    }
    let eligibilityMs = 0;
    let cpieMs = 0;
    let alternativesMs = 0;

    // Single shared manual distance MUST NOT be broadcast across different routes as real comparable economics
    const sharedSynthetic = sharedScenario(input);

    const departureLocation = input.manualLocation ?? (selectedVehicle.lastKnownCity ? {
      city: selectedVehicle.lastKnownCity, country: selectedVehicle.lastKnownCountry,
    } : batch.lastTripByVehicle.get(selectedVehicle.id));
    const lookupTomtom = !gps && canViewFinance && !sharedSynthetic && departureLocation?.country === 'TR'
      ? this.routing?.tomtomEconomics?.lookup(organizationId + '/' + request.scope!.userId,
        selectedVehicle.id, selectedTrailer?.id ?? null, departureLocation.city ?? undefined)
      : undefined;

    for (const listing of batch.listings) {
      const scopedDist = resolveCandidateDistance(input.candidateDistances, {
        departureCity: departureLocation?.city,
        listing,
        vehicle: selectedVehicle,
        trailer: selectedTrailer,
      });
      const tomtom = scopedDist ? undefined : lookupTomtom?.(listing.terms);
      const routed = tomtom ? undefined : routeByListing.get(listing.id);
      const selectedRouteAlt = routed
        ? (routed.alternatives.find(a => a.alternativeId === routed.selectedAlternativeId) ?? routed.alternatives[0])
        : undefined;

      if (gps && !selectedRouteAlt) continue;
      const useSynthetic = !scopedDist && !selectedRouteAlt && sharedSynthetic !== undefined;
      const effectiveLoadedKm =
        tomtom?.loadedKm ?? scopedDist?.loadedKm
        ?? (selectedRouteAlt ? selectedRouteAlt.loadedDistanceKm.toFixed(2) : undefined)
        ?? sharedSynthetic?.loadedKm;
      const effectiveEmptyKm =
        tomtom?.emptyKm ?? scopedDist?.emptyKm
        ?? (selectedRouteAlt ? selectedRouteAlt.emptyDistanceKm.toFixed(2) : undefined)
        ?? sharedSynthetic?.emptyKm;
      const effectiveDriveHours = tomtom?.driveHours ?? (selectedRouteAlt ? (selectedRouteAlt.totalDrivingMinutes / 60).toFixed(2) : undefined);
      // AUD-35: Use actual reported compliance wait + non-embedded traffic delay without inventing a 120-min fallback.
      const effectiveWaitHours = resolveRouteWaitHours(selectedRouteAlt);
      const distanceSource =
        scopedDist?.source
        ?? (selectedRouteAlt || tomtom ? 'PROVIDER_TRUCK_ROUTE' : undefined);

      let tollCostInputs: CostInput[] | undefined;
      if (tomtom) {
        tollCostInputs = [{ category: 'TOLL', status: 'MISSING', reason: 'TOLL_DATA_UNAVAILABLE' }];
      } else if (selectedRouteAlt) {
        const ts = selectedRouteAlt.tollSummary;
        if (ts.completeTotalAmount !== null && (ts.coverageStatus === 'VERIFIED_PRICED' || ts.coverageStatus === 'VERIFIED_FREE_ROAD')) {
          tollCostInputs = [{
            category: 'TOLL',
            status: 'ESTIMATED',
            quantity: '1',
            unit: 'trip',
            unitPrice: ts.completeTotalAmount,
            currency: ts.currency,
            source: { label: `ROUTING_${routed?.providerUsed ?? 'PROVIDER'}`, evidence: routed?.dataSourceKind === 'FIXTURE_SYNTHETIC' ? 'C' : 'A' },
          }];
        } else {
          tollCostInputs = [{
            category: 'TOLL',
            status: 'MISSING',
            reason: 'TOLL_DATA_UNAVAILABLE',
          }];
        }
      }

      const tEvalStart = performance.now();
      const finance = this.finder.buildFinanceContext(batch, {
        listing,
        vehicle: selectedVehicle,
        trailer: selectedTrailer,
        driver: selectedDriver,
        currency: input.currency,
        day,
        canViewFinance,
        loadedKm: effectiveLoadedKm,
        emptyKm: effectiveEmptyKm,
        driveHours: effectiveDriveHours,
        waitHours: effectiveWaitHours,
        fuelPrice: input.fuelPrice,
        fuelPriceCurrency: input.fuelPriceCurrency,
        exchange: input.exchange,
        variableOnly: input.variableOnly,
        syntheticDistanceUsed: useSynthetic,
        tollCostInputs,
      });
      await this.enrichFinanceWithLiveData(finance, {
        day,
        currency: input.currency,
        originCountry: listing.terms.originCountry,
        originCity: listing.terms.originCity,
        destCountry: listing.terms.destinationCountry,
        destCity: listing.terms.destinationCity,
        energy: finance.curve?.energy ?? null,
        canViewFinance,
      });
      const effectiveCalibratedWaitHours =
        effectiveWaitHours ?? finance.appliedCalibrations?.find(c => c.targetScope === 'WAIT_BASELINE')?.value;
      const tCpieStart = performance.now();
      const candidate = evaluateCandidatePair({
        listing,
        vehicle: gps ? { ...selectedVehicle, lastKnownCity: null, lastKnownCountry: null, locationSource: null } : selectedVehicle,
        trailer: selectedTrailer,
        driver: selectedDriver,
        openTrips: batch.openTrips,
        options: {
          nowIso,
          organizationId,
          organizationTimeZone: batch.organizationTimeZone,
          manualLocation: input.manualLocation,
          manualEmptyKm: effectiveEmptyKm,
          manualLoadedKm: effectiveLoadedKm,
          distanceSource,
          driveHours: effectiveDriveHours,
          waitHours: effectiveCalibratedWaitHours,
          syntheticDistanceUsed: useSynthetic,
          lastTripDestination: gps ? null : batch.lastTripByVehicle.get(selectedVehicle.id) ?? null,
          finance: (tomtom || gps) && finance ? { ...finance, existingEstimate: undefined } : finance,
        },
        alternatives: [],
      });
      if (!canViewFinance) {
        candidate.economic.decisionIntelligenceVersion = undefined;
        candidate.economic.costBehavior = null;
        candidate.economic.negotiationThresholds = null;
        candidate.economic.breakEvenThresholds = null;
        candidate.economic.recommendations = null;
        candidate.economic.appliedCalibrations = undefined;
      }
      if (!scopedDist && routed && (!selectedRouteAlt || !canRecommendRoute(selectedRouteAlt))) {
        candidate.economic.comparable = false;
        candidate.economic.explanations.push('ROUTE_EVIDENCE_INCOMPLETE');
      }
      if (tomtom) {
        candidate.economic.comparable = false;
        candidate.economic.explanations.push('TOMTOM_PILOT_TOLL_UNKNOWN');
      }
      const warning = selectedRouteAlt && unverifiedOsmWarning(selectedRouteAlt.warnings);
      if (!scopedDist && warning) {
        candidate.economic.routeConfidence = 'UNAVAILABLE';
        candidate.economic.comparable = false;
        candidate.economic.explanations.push(warning);
      }
      const afterEval = performance.now();
      cpieMs += afterEval - tCpieStart;
      eligibilityMs += tCpieStart - tEvalStart;

      if (input.includeAlternatives && candidate.eligibility.status !== 'ELIGIBLE') {
        const tAltStart = performance.now();
        candidate.alternatives = findAlternativeAssets({
          listing,
          vehicles: batch.vehicles,
          drivers: batch.drivers,
          openTrips: batch.openTrips,
          options: {
            nowIso,
            organizationId,
            organizationTimeZone: batch.organizationTimeZone,
          },
          approachFor: (motor, trailer) => {
            const lastTripDestination = batch.lastTripByVehicle.get(motor.id);
            const departureCity = motor.lastKnownCity ?? lastTripDestination?.city;
            const distances = approaches.get(listing.id + ':' + motor.id) ?? [];
            const road = departureCity && resolveCandidateDistance(distances, { departureCity, listing, vehicle: motor, trailer });
            return { lastTripDestination, manualEmptyKm: road ? road.emptyKm : undefined };
          },
          excludeVehicleId: selectedVehicle.id,
          limit: 3,
        });
        alternativesMs += performance.now() - tAltStart;
      }
      candidates.push(candidate);
    }

    const tRankStart = performance.now();
    const ranked = rankCandidates({
      candidates,
      sortBy: input.sortBy,
      includeConditional: input.includeConditional,
      includeIneligible: input.includeIneligible,
    });
    const rankingMs = Number((performance.now() - tRankStart).toFixed(2));

    const economicallyEvaluatedListings = candidates.filter(c => c.economic.comparable).length;
    const start = (input.page - 1) * input.limit;
    const paged = ranked.items.slice(start, start + input.limit);

    return {
      policyVersion: MATCHING_POLICY_VERSION,
      evaluatedAt: nowIso,
      sortBy: input.sortBy,
      currency: input.currency,
      totalCandidatesEvaluated: candidates.length,
      scanScope: {
        totalMatchingListings: batch.totalMatchingListings,
        scannedListings: batch.scannedListings,
        economicallyEvaluatedListings,
        partialScan: batch.partialScan,
        budgetExhausted: batch.budgetExhausted,
        ...(input.useTruckRouting
          ? {
              eligibleCandidates: eligibleCandidatesCount,
              routedCandidates,
              routeCacheHits,
              routeCacheMisses,
              providerCalls,
              routeBudget: requestedRouteBudget,
              remainingQuota,
              routeBudgetExhausted,
              providerErrorCount,
            }
          : {}),
      },
      counts: ranked.counts,
      items: paged,
      page: input.page,
      limit: input.limit,
      total: ranked.items.length,
      timingsMs: {
        candidateQueryMs,
        eligibilityMs: Number(eligibilityMs.toFixed(2)),
        cpieMs: Number(cpieMs.toFixed(2)),
        alternativesMs: Number(alternativesMs.toFixed(2)),
        rankingMs,
        totalMs: Number((performance.now() - startTotal).toFixed(2)),
      },
    };
  }

  async evaluate(request: ApiRequest, input: MatchingEvaluateInput) {
    const canViewFinance = permits(request.scope!.role, 'finance-estimate') || permits(request.scope!.role, 'finance-read');
    if (input.persistSnapshot && !permits(request.scope!.role, 'finance-estimate')) {
      throw new ForbiddenException();
    }

    const evaluateCore = async (tx: Prisma.TransactionClient) => {
      const { organizationId, userId } = await marketActor(tx, request, 'carrier');
      await enforce(tx,request,'matching');
      const now = new Date();
      const nowIso = now.toISOString();
      const day = nowIso.slice(0, 10);

      const batch = await this.finder.loadSearchBatch(tx, {
        organizationId,
        now,
        day,
        listingId: input.listingId,
        canViewFinance,
      });

      const listing = batch.listings[0];
      const vehicle = batch.vehicles.find(v => v.id === input.vehicleId);
      const trailer = input.trailerId ? batch.vehicles.find(v => v.id === input.trailerId) ?? null : null;
      const driver = input.driverId ? batch.drivers.find(d => d.id === input.driverId) ?? null : null;

      if (!listing || !vehicle || (input.trailerId && !trailer) || (input.driverId && !driver)) {
        throw new NotFoundException();
      }

      const staleListingWarning = input.listingVersion !== undefined && input.listingVersion !== listing.version;
      const finance = this.finder.buildFinanceContext(batch, {
        listing,
        vehicle,
        trailer,
        driver,
        currency: input.currency,
        day,
        canViewFinance,
        loadedKm: input.manualLoadedKm,
        emptyKm: input.manualEmptyKm,
        driveHours: input.driveHours,
        waitHours: input.waitHours,
        vehicleDays: input.vehicleDays,
        fuelPrice: input.fuelPrice,
        fuelPriceCurrency: input.fuelPriceCurrency,
        exchange: input.exchange,
        variableOnly: input.variableOnly,
      });

      const effectiveCalibratedWaitHours =
        input.waitHours ?? finance.appliedCalibrations?.find(c => c.targetScope === 'WAIT_BASELINE')?.value;
      const candidate = evaluateCandidatePair({
        listing,
        vehicle,
        trailer,
        driver,
        openTrips: batch.openTrips,
        options: {
          nowIso,
          organizationId,
          organizationTimeZone: batch.organizationTimeZone,
          manualLocation: input.manualLocation,
          manualEmptyKm: input.manualEmptyKm,
          manualLoadedKm: input.manualLoadedKm,
          distanceSource: input.distanceSource,
          driveHours: input.driveHours,
          waitHours: effectiveCalibratedWaitHours,
          vehicleDays: input.vehicleDays,
          lastTripDestination: batch.lastTripByVehicle.get(vehicle.id) ?? null,
          finance,
        },
        alternatives: [],
      });
      if (!canViewFinance) {
        candidate.economic.decisionIntelligenceVersion = undefined;
        candidate.economic.costBehavior = null;
        candidate.economic.negotiationThresholds = null;
        candidate.economic.breakEvenThresholds = null;
        candidate.economic.recommendations = null;
        candidate.economic.appliedCalibrations = undefined;
      }

      if (input.includeAlternatives && candidate.eligibility.status !== 'ELIGIBLE') {
        candidate.alternatives = findAlternativeAssets({
          listing,
          vehicles: batch.vehicles,
          drivers: batch.drivers,
          openTrips: batch.openTrips,
          options: {
            nowIso,
            organizationId,
            organizationTimeZone: batch.organizationTimeZone,
          },
          approachFor: motor => ({ lastTripDestination: batch.lastTripByVehicle.get(motor.id) }),
          excludeVehicleId: vehicle.id,
          limit: 3,
        });
      }

      let snapshotId: string | null = null;
      if (input.persistSnapshot) {
        await tx.matchingPolicyVersion.upsert({
          where: { version: MATCHING_POLICY_VERSION },
          create: {
            id: randomUUID(),
            version: MATCHING_POLICY_VERSION,
            weights: json(DEFAULT_MATCHING_WEIGHTS),
            experimental: true,
          },
          update: {},
        });
        const reqRow = await tx.matchingRequest.create({
          data: {
            id: randomUUID(),
            organizationId,
            actorId: userId,
            kind: 'EVALUATE',
            policyVersion: MATCHING_POLICY_VERSION,
            criteria: json({
              listingId: listing.id,
              vehicleId: vehicle.id,
              trailerId: trailer?.id ?? null,
              driverId: driver?.id ?? null,
              currency: input.currency,
            }),
            candidateCount: 1,
          },
        });
        snapshotId = randomUUID();
        await tx.matchingSnapshot.create({
          data: {
            id: snapshotId,
            requestId: reqRow.id,
            organizationId,
            listingId: listing.id,
            listingVersion: listing.version,
            vehicleId: vehicle.id,
            trailerId: trailer?.id ?? null,
            driverId: driver?.id ?? null,
            policyVersion: MATCHING_POLICY_VERSION,
            eligibilityStatus: candidate.eligibility.status,
            operationalScore: candidate.operationalFit.score0To100,
            estimateId: candidate.economic.estimateId,
            evidence: candidate.dataConfidence.evidence,
            sourceCoverage: candidate.economic.coverage,
            reasons: json(candidate.eligibility.reasons),
            result: json(candidate),
          },
        });
        await this.audit.record(request, 'MATCHING_EVALUATED', { resourceId: snapshotId }, tx);
      }

      return {
        policyVersion: MATCHING_POLICY_VERSION,
        evaluatedAt: nowIso,
        snapshotId,
        staleListingWarning,
        candidate,
      };
    };

    if (input.persistSnapshot) {
      return this.store.write(request, 'finance-estimate', evaluateCore);
    }
    return this.store.db.$transaction(evaluateCore, { isolationLevel: 'RepeatableRead' });
  }

  async returnLoads(request: ApiRequest, input: ReturnLoadSearchInput) {
    const canViewFinance = permits(request.scope!.role, 'finance-estimate') || permits(request.scope!.role, 'finance-read');
    const now = new Date();
    const nowIso = now.toISOString();
    const day = nowIso.slice(0, 10);

    const { organizationId, baselineTripRow, tripSnapshot, batch, vehicle, trailer, driver } = await this.store.db.$transaction(async tx => {
      const actor = await marketActor(tx, request, 'carrier');
      await enforce(tx, request, 'matching');

      const baselineTripRow = input.tripId
        ? await tx.trip.findFirst({
            where: { id: input.tripId, organizationId: actor.organizationId },
            include: { freight: true },
          })
        : null;
      if (input.tripId && !baselineTripRow) throw new NotFoundException();

      const tripSnapshot = baselineTripRow ? storedTripSnapshotSchema.parse(baselineTripRow.snapshot) : null;
      const effectiveVehicleId = input.vehicleId ?? baselineTripRow?.vehicleId;
      const effectiveTrailerId = input.trailerId !== undefined ? input.trailerId : (baselineTripRow?.trailerId ?? null);
      const effectiveDriverId = input.driverId ?? baselineTripRow?.driverId;

      const batch = await this.finder.loadSearchBatch(tx, {
        organizationId: actor.organizationId,
        now,
        day,
        originCountry: input.originCountry,
        originCity: input.originCity,
        pickupFrom: input.pickupFrom,
        pickupTo: input.pickupTo,
        canViewFinance,
      });

      const motorVehicles = batch.vehicles.filter(v => v.type !== 'TRAILER');
      const trailers = batch.vehicles.filter(v => v.type === 'TRAILER');
      const vehicle: MatchingVehicleInput | null = effectiveVehicleId
        ? batch.vehicles.find(v => v.id === effectiveVehicleId) ?? null
        : motorVehicles[0] ?? null;

      if (effectiveVehicleId && !vehicle) throw new NotFoundException();

      const trailer = effectiveTrailerId
        ? trailers.find(t => t.id === effectiveTrailerId) ?? null
        : vehicle?.type === 'TRACTOR'
          ? trailers.find(t => t.status === 'AVAILABLE') ?? trailers[0] ?? null
          : null;

      const driver = effectiveDriverId
        ? batch.drivers.find(d => d.id === effectiveDriverId) ?? null
        : batch.drivers.find(d => d.status === 'AVAILABLE') ?? null;

      return { organizationId: actor.organizationId, baselineTripRow, tripSnapshot, batch, vehicle, trailer, driver };
    }, { isolationLevel: 'RepeatableRead' });

    const baselineOriginCity = input.originCity ?? tripSnapshot?.destinationCity ?? vehicle?.lastKnownCity ?? null;
    const baselineOriginCountry = input.originCountry ?? tripSnapshot?.destinationCountry ?? vehicle?.lastKnownCountry ?? null;
    const returnTargetCity = input.returnTargetCity ?? tripSnapshot?.originCity ?? null;
    const returnTargetCountry = input.returnTargetCountry ?? tripSnapshot?.originCountry ?? null;
    const availableFromIso = input.availableFrom
      ?? baselineTripRow?.deliveredAt?.toISOString()
      ?? baselineTripRow?.plannedDelivery.toISOString()
      ?? nowIso;

    if (!vehicle) {
      return {
        policyVersion: MATCHING_POLICY_VERSION,
        evaluatedAt: nowIso,
        tripId: baselineTripRow?.id ?? null,
        baselineOriginCity,
        baselineOriginCountry,
        returnTargetCity,
        returnTargetCountry,
        availableFrom: availableFromIso,
        currency: input.currency,
        scanScope: {
          totalMatchingListings: batch.totalMatchingListings,
          scannedListings: batch.scannedListings,
          economicallyEvaluatedListings: 0,
          partialScan: batch.partialScan,
          budgetExhausted: batch.budgetExhausted,
        },
        items: [],
        page: input.page,
        limit: input.limit,
        total: 0,
      };
    }

    const baselineDays = baselineTripRow
      ? Math.max(0.5, (baselineTripRow.plannedDelivery.getTime() - baselineTripRow.plannedPickup.getTime()) / 86_400_000).toFixed(2)
      : '1.00';
    const baselineLoadedKm = input.baselineLoadedKm ?? (baselineTripRow?.freight.distanceKm != null ? String(baselineTripRow.freight.distanceKm) : undefined);
    const baselineEmptyKm = input.baselineEmptyKm;
    const baselinePayloadKg = input.baselinePayloadKg ?? baselineTripRow?.freight.weightKg ?? null;

    const baselineTrip = baselineTripRow && tripSnapshot && baselineLoadedKm !== undefined
      ? {
          id: baselineTripRow.id,
          originCity: tripSnapshot.originCity,
          originCountry: tripSnapshot.originCountry,
          destinationCity: tripSnapshot.destinationCity,
          destinationCountry: tripSnapshot.destinationCountry,
          plannedPickup: baselineTripRow.plannedPickup.toISOString(),
          plannedDelivery: baselineTripRow.plannedDelivery.toISOString(),
          revenue: baselineTripRow.freight.rateAmount.toFixed(2),
          currency: baselineTripRow.freight.currency as 'EUR' | 'TRY' | 'USD' | 'GBP',
          payloadKg: baselinePayloadKg,
          loadedKm: baselineLoadedKm,
          emptyKm: baselineEmptyKm,
          emptyReturnKm: input.baselineEmptyReturnKm ?? null,
          driveHours: Math.max(1, Number(baselineLoadedKm) / 72).toFixed(2),
          waitHours: '2',
          vehicleDays: baselineDays,
        }
      : null;

    const manualLocation = baselineOriginCity && baselineOriginCountry
      ? {
          city: baselineOriginCity,
          country: baselineOriginCountry,
          lat: null,
          lng: null,
          recordedAt: availableFromIso,
          source: 'LAST_TRIP_DESTINATION' as const,
        }
      : null;

    // AUD-36: Route return-load candidates through the exact same TruckRoutingEngine + liveDynamicContext pipeline
    // outside the DB transaction when useTruckRouting is enabled.
    const routeByListing = new Map<string, RouteCalculateResponse>();
    if (input.useTruckRouting && this.routing && baselineOriginCity && baselineOriginCountry) {
      const configuredSearchBudget = this.config?.routing.searchRouteBudget ?? 15;
      const requestedRouteBudget = Math.min(input.routeBudget ?? configuredSearchBudget, configuredSearchBudget);
      const status = await this.routing.getProviders(request);
      let remainingQuota = status.tenantQuota.remainingToday;
      let providerCalls = 0;

      for (const listing of batch.listings) {
        const scopedDist = resolveCandidateDistance(input.candidateDistances, {
          departureCity: baselineOriginCity,
          listing,
          vehicle,
          trailer,
        });
        if (scopedDist) continue;
        if (providerCalls >= requestedRouteBudget || remainingQuota <= 0) break;

        try {
          const rRes = await this.routing.calculate(request, {
            vehicleId: vehicle.id,
            trailerId: trailer?.id ?? null,
            driverId: driver?.id,
            listingId: listing.id,
            vehicleStartLocation: { kind: 'VEHICLE_LAST_KNOWN', city: baselineOriginCity, country: baselineOriginCountry },
            pickupLocation: { kind: 'CITY_COUNTRY', city: listing.terms.originCity, country: listing.terms.originCountry },
            deliveryLocation: { kind: 'CITY_COUNTRY', city: listing.terms.destinationCity, country: listing.terms.destinationCountry },
            waypoints: [],
            departureAt: listing.terms.pickup.start,
            promisedDeliveryAt: listing.terms.delivery.end,
            payloadKg: listing.terms.weightKg,
            adrClass: listing.terms.adr ? 'OTHER' : undefined,
            revenue: listing.terms.price ?? undefined,
            revenueCurrency: listing.terms.currency,
            currency: input.currency,
            objectives: ['FASTEST', 'SHORTEST', 'LOWEST_ECONOMIC_COST'],
            avoidTolls: false,
            avoidFerry: false,
            avoidCountries: [],
            existingVignettes: [],
            allowFallbackProvider: true,
            fuelPrice: input.fuelPrice,
            fuelPriceCurrency: input.fuelPriceCurrency,
            exchange: input.exchange,
            variableOnly: false,
            persistSnapshot: false,
          });
          if (rRes.quotaRemaining !== null) remainingQuota = rRes.quotaRemaining;
          if (!rRes.cacheHit && rRes.providerUsed) providerCalls += 1;
          if (rRes.alternatives.length > 0) {
            routeByListing.set(listing.id, rRes);
          }
        } catch {
          // Leave listing unrouted — never fabricate distance or cost on provider failure.
        }
      }
    }

    const sharedSynthetic = sharedScenario(input);

    const results: ReturnLoadCandidate[] = [];
    for (const listing of batch.listings) {
      const scopedDist = resolveCandidateDistance(input.candidateDistances, {
        departureCity: baselineOriginCity,
        listing,
        vehicle,
        trailer,
      });
      const routed = scopedDist ? undefined : routeByListing.get(listing.id);
      const selectedRouteAlt = routed
        ? (routed.alternatives.find(a => a.alternativeId === routed.selectedAlternativeId) ?? routed.alternatives[0])
        : undefined;
      const useSynthetic = !scopedDist && !selectedRouteAlt && sharedSynthetic !== undefined;
      const effectiveLoadedKm = scopedDist?.loadedKm
        ?? (selectedRouteAlt ? selectedRouteAlt.loadedDistanceKm.toFixed(2) : undefined)
        ?? sharedSynthetic?.loadedKm;
      const effectiveEmptyKm = scopedDist?.emptyKm
        ?? (selectedRouteAlt ? selectedRouteAlt.emptyDistanceKm.toFixed(2) : undefined)
        ?? sharedSynthetic?.emptyKm;
      const effectivePostEmptyKm = scopedDist?.postEmptyKm ?? input.returnPostEmptyKm;
      const effectiveDriveHours = selectedRouteAlt ? (selectedRouteAlt.totalDrivingMinutes / 60).toFixed(2) : undefined;
      const effectiveWaitHours = resolveRouteWaitHours(selectedRouteAlt);
      const effectiveVehicleDays = selectedRouteAlt && selectedRouteAlt.totalCalendarMinutes > 0
        ? Math.max(0.5, selectedRouteAlt.totalCalendarMinutes / 1440).toFixed(2)
        : undefined;
      const effectiveDistanceSource = scopedDist?.source
        ?? (selectedRouteAlt ? 'PROVIDER_TRUCK_ROUTE' : undefined);

      let tollCostInputs: CostInput[] | undefined;
      let effectiveReturnTollAmount = input.returnTollAmount;
      if (selectedRouteAlt && input.returnTollAmount === undefined) {
        const ts = selectedRouteAlt.tollSummary;
        if (ts.completeTotalAmount !== null && (ts.coverageStatus === 'VERIFIED_PRICED' || ts.coverageStatus === 'VERIFIED_FREE_ROAD')) {
          effectiveReturnTollAmount = ts.completeTotalAmount;
          tollCostInputs = [{
            category: 'TOLL',
            status: 'ESTIMATED',
            quantity: '1',
            unit: 'trip',
            unitPrice: effectiveReturnTollAmount,
            currency: ts.currency,
            source: { label: `ROUTING_${routed?.providerUsed ?? 'PROVIDER'}`, evidence: routed?.dataSourceKind === 'FIXTURE_SYNTHETIC' ? 'C' : 'A' },
          }];
        } else {
          tollCostInputs = [{ category: 'TOLL', status: 'MISSING', reason: 'TOLL_DATA_UNAVAILABLE' }];
        }
      }

      const finance = this.finder.buildFinanceContext(batch, {
        listing,
        vehicle,
        trailer,
        driver,
        currency: input.currency,
        day,
        canViewFinance,
        loadedKm: effectiveLoadedKm,
        emptyKm: effectiveEmptyKm,
        driveHours: effectiveDriveHours,
        waitHours: effectiveWaitHours,
        vehicleDays: effectiveVehicleDays,
        fuelPrice: input.fuelPrice,
        fuelPriceCurrency: input.fuelPriceCurrency,
        exchange: input.exchange,
        syntheticDistanceUsed: useSynthetic,
        tollCostInputs,
      });
      await this.enrichFinanceWithLiveData(finance, {
        day,
        currency: input.currency,
        originCountry: listing.terms.originCountry,
        originCity: listing.terms.originCity,
        destCountry: listing.terms.destinationCountry,
        destCity: listing.terms.destinationCity,
        energy: finance.curve?.energy ?? null,
        canViewFinance,
      });

      const effectiveCalibratedWaitHours =
        effectiveWaitHours ?? finance.appliedCalibrations?.find(c => c.targetScope === 'WAIT_BASELINE')?.value;
      const activeTollFactor = finance.appliedCalibrations?.find(c => c.targetScope === 'TOLL_FACTOR')?.value;
      const calibratedReturnTollAmount =
        input.returnTollAmount === undefined
        && effectiveReturnTollAmount !== undefined
        && routed?.dataSourceKind === 'FIXTURE_SYNTHETIC'
        && activeTollFactor
          ? money(decimal(effectiveReturnTollAmount).mul(activeTollFactor))
          : effectiveReturnTollAmount;

      const candidate = evaluateReturnLoadCandidate({
        listing,
        vehicle,
        trailer,
        driver,
        openTrips: batch.openTrips,
        options: {
          nowIso,
          organizationId,
          organizationTimeZone: batch.organizationTimeZone,
          availableAfterIso: availableFromIso,
          manualLocation,
          manualLoadedKm: effectiveLoadedKm,
          manualEmptyKm: effectiveEmptyKm,
          distanceSource: effectiveDistanceSource,
          driveHours: effectiveDriveHours,
          waitHours: effectiveCalibratedWaitHours,
          vehicleDays: effectiveVehicleDays,
          syntheticDistanceUsed: useSynthetic,
          returnTargetCity: returnTargetCity ?? undefined,
          returnTargetCountry: returnTargetCountry ?? undefined,
          maxDetourKm: input.maxDetourKm,
          baselineTrip,
          baselineEmptyKm,
          baselineLoadedKm,
          baselineEmptyReturnKm: input.baselineEmptyReturnKm,
          baselineTollAmount: input.baselineTollAmount,
          returnPostEmptyKm: effectivePostEmptyKm,
          returnTollAmount: calibratedReturnTollAmount,
          baselinePayloadKg: baselinePayloadKg ?? undefined,
          finance,
        },
      });
      if (!canViewFinance) {
        candidate.economic.decisionIntelligenceVersion = undefined;
        candidate.economic.costBehavior = null;
        candidate.economic.negotiationThresholds = null;
        candidate.economic.breakEvenThresholds = null;
        candidate.economic.recommendations = null;
        candidate.economic.appliedCalibrations = undefined;
        candidate.returnEconomics.costBehavior = null;
        candidate.returnEconomics.negotiationThresholds = null;
        candidate.returnEconomics.breakEvenThresholds = null;
      }
      if (routed && (!selectedRouteAlt || !canRecommendRoute(selectedRouteAlt))) {
        candidate.economic.comparable = false;
        candidate.returnEconomics.comparable = false;
        candidate.returnEconomics.missingReasons.push('ROUTE_EVIDENCE_INCOMPLETE');
      }
      if (candidate.eligibility.status !== 'INELIGIBLE') {
        results.push(candidate);
      }
    }

    const ranked = rankReturnLoadCandidates(results);
    const economicallyEvaluatedListings = ranked.filter(r => r.returnEconomics.comparable).length;
    const start = (input.page - 1) * input.limit;
    return {
      policyVersion: MATCHING_POLICY_VERSION,
      evaluatedAt: nowIso,
      tripId: baselineTripRow?.id ?? null,
      baselineOriginCity,
      baselineOriginCountry,
      returnTargetCity,
      returnTargetCountry,
      availableFrom: availableFromIso,
      currency: input.currency,
      scanScope: {
        totalMatchingListings: batch.totalMatchingListings,
        scannedListings: batch.scannedListings,
        economicallyEvaluatedListings,
        partialScan: batch.partialScan,
        budgetExhausted: batch.budgetExhausted,
      },
      items: ranked.slice(start, start + input.limit),
      page: input.page,
      limit: input.limit,
      total: ranked.length,
    };
  }
}

@ApiTags('Eşleştirme')
@Controller('matching')
class MatchingController {
  constructor(private readonly service: MatchingService) {}

  @Post('search')
  @HttpCode(200)
  @OrganizationAccess('read')
  @Contract({ body: matchingSearchInputSchema, result: matchingSearchResponseSchema, errors: [400, 401, 403, 404] })
  search(@Req() request: ApiRequest, @Body(new SchemaPipe(matchingSearchInputSchema)) body: MatchingSearchInput) {
    return this.service.search(request, body);
  }

  @Post('evaluate')
  @HttpCode(200)
  @OrganizationAccess('read')
  @Contract({ body: matchingEvaluateInputSchema, result: matchingEvaluateResponseSchema, errors: [400, 401, 403, 404] })
  evaluate(@Req() request: ApiRequest, @Body(new SchemaPipe(matchingEvaluateInputSchema)) body: MatchingEvaluateInput) {
    return this.service.evaluate(request, body);
  }

  @Post('return-loads')
  @HttpCode(200)
  @OrganizationAccess('read')
  @Contract({ body: returnLoadSearchInputSchema, result: returnLoadResponseSchema, errors: [400, 401, 403, 404] })
  returnLoads(@Req() request: ApiRequest, @Body(new SchemaPipe(returnLoadSearchInputSchema)) body: ReturnLoadSearchInput) {
    return this.service.returnLoads(request, body);
  }
}

@Module({
  imports: [ConfigModule, AuthorizationModule, OperationsStoreModule, RoutingModule, LiveDataModule],
  controllers: [MatchingController],
  providers: [CandidateFinder, MatchingService],
  exports: [MatchingService, CandidateFinder],
})
export class MatchingModule {}
