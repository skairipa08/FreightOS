import { Body, Controller, ForbiddenException, HttpCode, Injectable, Module, NotFoundException, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  matchingEvaluateInputSchema,
  matchingEvaluateResponseSchema,
  matchingSearchInputSchema,
  matchingSearchResponseSchema,
  returnLoadSearchInputSchema,
  returnLoadResponseSchema,
  storedTripSnapshotSchema,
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
  evaluateReturnLoadCandidate,
  findAlternativeAssets,
  rankCandidates,
  rankReturnLoadCandidates,
  type MatchingVehicleInput,
} from '@freightos/matching';
import type { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AuditLogs } from './audit-logs';
import { AuthorizationModule, OrganizationAccess, permits } from './authorization';
import { json } from './finance-estimates';
import { SchemaPipe, type ApiRequest } from './http';
import { marketActor } from './marketplace-access';
import { CandidateFinder } from './matching-candidates';
import { Contract } from './openapi';
import { OperationsStore, OperationsStoreModule } from './operations-store';

@Injectable()
export class MatchingService {
  constructor(
    private readonly store: OperationsStore,
    private readonly finder: CandidateFinder,
    private readonly audit: AuditLogs,
  ) {}

  async search(request: ApiRequest, input: MatchingSearchInput) {
    const startTotal = performance.now();
    return this.store.db.$transaction(async tx => {
      const { organizationId } = await marketActor(tx, request, 'carrier');
      const now = new Date();
      const nowIso = now.toISOString();
      const day = nowIso.slice(0, 10);

      const tQueryStart = performance.now();
      const batch = await this.finder.loadSearchBatch(tx, {
        organizationId,
        now,
        day,
        originCountry: input.originCountry,
        destinationCountry: input.destinationCountry,
        originCity: input.originCity,
        destinationCity: input.destinationCity,
        pickupFrom: input.pickupFrom,
        pickupTo: input.pickupTo,
      });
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
          counts: { eligible: 0, conditional: 0, ineligible: 0 },
          items: [],
          page: input.page,
          limit: input.limit,
          total: 0,
          timingsMs: {
            candidateQueryMs,
            eligibilityMs: 0,
            cpieMs: 0,
            totalMs: Number((performance.now() - startTotal).toFixed(2)),
          },
        };
      }

      const candidates: MatchingCandidate[] = [];
      let eligibilityMs = 0;
      let cpieMs = 0;

      for (const listing of batch.listings) {
        const tEvalStart = performance.now();
        const finance = this.finder.buildFinanceContext(batch, {
          listing,
          vehicle: selectedVehicle,
          trailer: selectedTrailer,
          driver: selectedDriver,
          currency: input.currency,
          day,
          loadedKm: input.manualLoadedKm,
          emptyKm: input.manualEmptyKm,
          fuelPrice: input.fuelPrice,
          fuelPriceCurrency: input.fuelPriceCurrency,
          exchange: input.exchange,
        });
        const tCpieStart = performance.now();
        const candidate = evaluateCandidatePair({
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
            manualEmptyKm: input.manualEmptyKm,
            manualLoadedKm: input.manualLoadedKm,
            lastTripDestination: batch.lastTripByVehicle.get(selectedVehicle.id) ?? null,
            finance,
          },
          alternatives: [],
        });
        const afterEval = performance.now();
        cpieMs += afterEval - tCpieStart;
        eligibilityMs += tCpieStart - tEvalStart;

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
              manualLocation: input.manualLocation,
            },
            excludeVehicleId: selectedVehicle.id,
            limit: 3,
          });
        }
        candidates.push(candidate);
      }

      const ranked = rankCandidates({
        candidates,
        sortBy: input.sortBy,
        includeConditional: input.includeConditional,
        includeIneligible: input.includeIneligible,
      });

      const start = (input.page - 1) * input.limit;
      const paged = ranked.items.slice(start, start + input.limit);

      return {
        policyVersion: MATCHING_POLICY_VERSION,
        evaluatedAt: nowIso,
        sortBy: input.sortBy,
        currency: input.currency,
        totalCandidatesEvaluated: candidates.length,
        counts: ranked.counts,
        items: paged,
        page: input.page,
        limit: input.limit,
        total: ranked.items.length,
        timingsMs: {
          candidateQueryMs,
          eligibilityMs: Number(eligibilityMs.toFixed(2)),
          cpieMs: Number(cpieMs.toFixed(2)),
          totalMs: Number((performance.now() - startTotal).toFixed(2)),
        },
      };
    }, { isolationLevel: 'RepeatableRead' });
  }

  async evaluate(request: ApiRequest, input: MatchingEvaluateInput) {
    if (input.persistSnapshot && !permits(request.scope!.role, 'finance-estimate')) {
      throw new ForbiddenException();
    }

    const evaluateCore = async (tx: Prisma.TransactionClient) => {
      const { organizationId, userId } = await marketActor(tx, request, 'carrier');
      const now = new Date();
      const nowIso = now.toISOString();
      const day = nowIso.slice(0, 10);

      const batch = await this.finder.loadSearchBatch(tx, {
        organizationId,
        now,
        day,
        listingId: input.listingId,
        limitCandidates: 1,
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
        loadedKm: input.manualLoadedKm,
        emptyKm: input.manualEmptyKm,
        driveHours: input.driveHours,
        waitHours: input.waitHours,
        vehicleDays: input.vehicleDays,
        fuelPrice: input.fuelPrice,
        fuelPriceCurrency: input.fuelPriceCurrency,
        exchange: input.exchange,
      });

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
          driveHours: input.driveHours,
          waitHours: input.waitHours,
          vehicleDays: input.vehicleDays,
          lastTripDestination: batch.lastTripByVehicle.get(vehicle.id) ?? null,
          finance,
        },
        alternatives: [],
      });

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
            manualLocation: input.manualLocation,
          },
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
    return this.store.db.$transaction(async tx => {
      const { organizationId } = await marketActor(tx, request, 'carrier');
      const now = new Date();
      const nowIso = now.toISOString();
      const day = nowIso.slice(0, 10);

      const baselineTripRow = input.tripId
        ? await tx.trip.findFirst({
            where: { id: input.tripId, organizationId },
            include: { freight: true },
          })
        : null;
      if (input.tripId && !baselineTripRow) throw new NotFoundException();

      const tripSnapshot = baselineTripRow ? storedTripSnapshotSchema.parse(baselineTripRow.snapshot) : null;
      const effectiveVehicleId = input.vehicleId ?? baselineTripRow?.vehicleId;
      const effectiveTrailerId = input.trailerId !== undefined ? input.trailerId : (baselineTripRow?.trailerId ?? null);
      const effectiveDriverId = input.driverId ?? baselineTripRow?.driverId;

      const batch = await this.finder.loadSearchBatch(tx, {
        organizationId,
        now,
        day,
        originCountry: input.originCountry,
        originCity: input.originCity,
        pickupFrom: input.pickupFrom,
        pickupTo: input.pickupTo,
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
          items: [],
          page: input.page,
          limit: input.limit,
          total: 0,
        };
      }

      const baselineDays = baselineTripRow
        ? Math.max(0.5, (baselineTripRow.plannedDelivery.getTime() - baselineTripRow.plannedPickup.getTime()) / 86_400_000).toFixed(2)
        : '1.00';
      const baselineLoadedKm = input.baselineLoadedKm ?? String(baselineTripRow?.freight.distanceKm ?? 0);
      const baselineEmptyKm = input.baselineEmptyKm ?? '0';

      const baselineTrip = baselineTripRow && tripSnapshot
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
            loadedKm: baselineLoadedKm,
            emptyKm: baselineEmptyKm,
            driveHours: Math.max(1, Number(baselineLoadedKm) / 72).toFixed(2),
            waitHours: '2',
            vehicleDays: baselineDays,
          }
        : null;

      const manualLocation = baselineOriginCity && baselineOriginCountry
        ? {
            city: baselineOriginCity,
            country: baselineOriginCountry,
            lat: input.originLat ?? vehicle.lastKnownLat ?? null,
            lng: input.originLng ?? vehicle.lastKnownLng ?? null,
            recordedAt: availableFromIso,
            source: 'LAST_TRIP_DESTINATION' as const,
          }
        : null;

      const results: ReturnLoadCandidate[] = [];
      for (const listing of batch.listings) {
        const finance = this.finder.buildFinanceContext(batch, {
          listing,
          vehicle,
          trailer,
          driver,
          currency: input.currency,
          day,
          loadedKm: input.manualLoadedKm,
          emptyKm: input.manualEmptyKm,
          fuelPrice: input.fuelPrice,
          fuelPriceCurrency: input.fuelPriceCurrency,
          exchange: input.exchange,
        });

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
            manualLoadedKm: input.manualLoadedKm,
            manualEmptyKm: input.manualEmptyKm,
            returnTargetCity: returnTargetCity ?? undefined,
            returnTargetCountry: returnTargetCountry ?? undefined,
            returnTargetLat: input.returnTargetLat,
            returnTargetLng: input.returnTargetLng,
            maxDetourKm: input.maxDetourKm,
            baselineTrip,
            baselineEmptyKm,
            baselineLoadedKm,
            finance,
          },
        });
        if (candidate.eligibility.status !== 'INELIGIBLE') {
          results.push(candidate);
        }
      }

      const ranked = rankReturnLoadCandidates(results);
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
        items: ranked.slice(start, start + input.limit),
        page: input.page,
        limit: input.limit,
        total: ranked.length,
      };
    }, { isolationLevel: 'RepeatableRead' });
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
  imports: [AuthorizationModule, OperationsStoreModule],
  controllers: [MatchingController],
  providers: [CandidateFinder, MatchingService],
  exports: [MatchingService, CandidateFinder],
})
export class MatchingModule {}
