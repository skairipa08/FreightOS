import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  Optional,
  Param,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import { ApiParam, ApiTags } from '@nestjs/swagger';
import {
  calibrationTargetScopeSchema,
  cpieCalibrationProposalViewSchema,
  createCalibrationProposalInputSchema,
  entryInput,
  idSchema,
  pilotCorridorCodeSchema,
  pilotDecisionEvaluateInputSchema,
  pilotDecisionEvaluateResponseSchema,
  pilotDecisionOutcomeInputSchema,
  pilotDecisionOutcomeSchema,
  pilotDecisionRecordViewSchema,
  pilotMetricsSummarySchema,
  pilotSecurityReadinessSchema,
  pilotTaxBasisSchema,
  reviewCalibrationProposalInputSchema,
  tripActualComparisonSchema,
  type CostInput,
  type Curve,
  type PilotDecisionEvaluateInput,
  type PilotDecisionOutcomeInput,
} from '@freightos/contracts';
import { evaluatePilotDecision, type MatchingVehicleInput } from '@freightos/matching';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AuditLogs } from './audit-logs';
import { AuthorizationModule, OrganizationAccess, permits } from './authorization';
import { catalogProvenance, showCatalog } from './catalog';
import { findCatalogCurve, variantTechnical } from './catalog-selection';
import { CONFIG, ConfigModule, type Config } from './config';
import { auditTripMetrics, decimal, money } from './cpie';
import { DocumentsModule } from './documents-controller';
import { allocateFixed } from './finance-cost-policy';
import { json, showEstimate } from './finance-estimates';
import { resolveProfile } from './finance-profiles';
import { SchemaPipe, type ApiRequest } from './http';
import { Contract } from './openapi';
import { operationConflict, OperationsStore, OperationsStoreModule } from './operations-store';
import { LocalPrivateStorageProvider, S3CompatibleStorageProvider } from './storage-provider';

const Id = () => Param('id', new SchemaPipe(idSchema));
const idParam = { name: 'id', schema: { type: 'string', format: 'uuid' } };
const scoped = { auth: true, scoped: true };

type ErrorCategory = z.infer<typeof tripActualComparisonSchema>['errorCategories'][number];

@Injectable()
export class PilotService {
  constructor(
    private readonly store: OperationsStore,
    private readonly audit: AuditLogs,
    private readonly localStorage: LocalPrivateStorageProvider,
    private readonly s3Storage: S3CompatibleStorageProvider,
    @Optional() @Inject(CONFIG) private readonly config?: Config,
  ) {}

  async evaluateDecision(request: ApiRequest, input: PilotDecisionEvaluateInput) {
    const startPerf = performance.now();
    const role = request.scope!.role;
    const restrictedByRole = !permits(role, 'finance-estimate') && !permits(role, 'finance-read');
    const day = input.horizonStartAt.slice(0, 10);

    const response = await this.store.db.$transaction(async tx => {
      const organizationId = this.store.scoped(request).organizationId;
      const catalogLink = { catalogVariant: { include: catalogProvenance } } as const;

      const [vehicle, trailer, companyProfile, curveProfile] = await Promise.all([
        tx.vehicle.findFirst({
          where: { id: input.vehicleId, organizationId, archivedAt: null },
          include: catalogLink,
        }),
        input.trailerId
          ? tx.vehicle.findFirst({
              where: { id: input.trailerId, organizationId, archivedAt: null },
              include: catalogLink,
            })
          : null,
        resolveProfile(tx, { organizationId, day, kind: 'COMPANY' }),
        resolveProfile(tx, { organizationId, day, kind: 'CONSUMPTION', vehicleId: input.vehicleId }),
      ]);

      if (!vehicle || vehicle.type === 'TRAILER') {
        throw new NotFoundException();
      }
      if (input.trailerId && (!trailer || trailer.type !== 'TRAILER')) {
        throw new NotFoundException();
      }

      const profile = companyProfile?.data.kind === 'COMPANY' ? companyProfile.data.configuration : undefined;
      const companyCfg = profile?.currency === input.currency && profile.taxBasis === input.taxBasis ? profile : undefined;
      const estHorizonKm = decimal(input.outboundTrip.loadedRoadKm).add(input.outboundTrip.approachRoadKm).add(input.emptyReturnRoadKm);
      const estHorizonDays = decimal('1.00');
      const companyFixedLines: CostInput[] = [];
      if (companyCfg) {
        for (const item of companyCfg.fixed) {
          if (!item.allocation) continue;
          const annual = item.period === 'MONTH' ? decimal(item.amount).mul(12) : decimal(item.amount);
          const allocated = allocateFixed(annual, item.allocation, estHorizonKm, estHorizonDays);
          if (allocated) {
            companyFixedLines.push({
              category: item.category,
              status: 'ESTIMATED',
              quantity: '1',
              unit: allocated.unit,
              unitPrice: money(allocated.amount),
              currency: companyCfg.currency,
              source: companyCfg.source,
            });
          }
        }
      }

      const vehicleCatalog = vehicle.catalogVariant ? showCatalog(vehicle.catalogVariant) : null;
      const tech = variantTechnical(vehicleCatalog);
      const catalogCurveMatch = curveProfile?.data.kind === 'CONSUMPTION'
        ? null
        : await findCatalogCurve(tx, undefined, false, {
            day,
            mission: 'LONG_HAUL',
            configuration: input.trailerId ? 'TRACTOR_TRAILER' : 'TRACTOR_SOLO',
            energy: tech?.engine?.energy ?? 'DIESEL',
            variantKey: vehicle.catalogVariant?.key ?? undefined,
          });
      const curveData: Curve | undefined = curveProfile?.data.kind === 'CONSUMPTION'
        ? curveProfile.data.configuration
        : catalogCurveMatch?.curve;

      const decisionId = input.id ?? randomUUID();
      const evaluatedAtIso = new Date().toISOString();

      const mapVehicle = (row: typeof vehicle): MatchingVehicleInput => ({
        id: row.id,
        organizationId: row.organizationId,
        plate: row.plate,
        type: row.type,
        status: row.status,
        archivedAt: row.archivedAt?.toISOString() ?? null,
        payloadKg: row.payloadKg,
        volumeM3: row.volumeM3,
        pallets: row.pallets,
        equipment: row.equipment,
        lastKnownCity: row.lastKnownCity,
        lastKnownCountry: row.lastKnownCountry,
        lastKnownLat: row.lastKnownLat,
        lastKnownLng: row.lastKnownLng,
        locationRecordedAt: row.locationRecordedAt?.toISOString() ?? null,
        locationSource: row.locationSource === 'MANUAL' || row.locationSource === 'LAST_TRIP_DESTINATION'
          ? row.locationSource
          : null,
      });

      const result = evaluatePilotDecision(input, {
        vehicle: mapVehicle(vehicle),
        trailer: trailer ? mapVehicle(trailer) : null,
        vehiclePlate: vehicle.plate,
        trailerPlate: trailer?.plate ?? null,
        curve: curveData,
        fuelPrice: input.fuelPrice ?? companyCfg?.fuelPrice,
        fuelPriceCurrency: input.currency,
        fuelSource: input.fuelPriceSource ?? companyCfg?.source,
        driverHourlyCost: input.driverHourlyCost ?? companyCfg?.driverPerHour,
        driverCurrency: input.currency,
        driverSource: companyCfg?.source,
        adBlue:
          companyCfg?.adBluePrice !== undefined && companyCfg?.adBlueRatio !== undefined
            ? {
                ratio: companyCfg.adBlueRatio,
                price: companyCfg.adBluePrice,
                currency: companyCfg.currency,
                source: companyCfg.source,
              }
            : undefined,
        maintenancePerKm: companyCfg?.maintenancePerKm,
        tyresPerKm: companyCfg?.tyresPerKm,
        commission: companyCfg?.commission ?? '0',
        commissionSource: companyCfg?.source ?? { label: 'DIRECT_OFFER_ZERO_COMMISSION', evidence: 'C', validOn: day },
        companyFixedLines,
        restrictedByRole,
        evaluatedAtIso,
        decisionId: input.persistRecord && !restrictedByRole ? decisionId : null,
      });

      return result;
    }, { isolationLevel: 'RepeatableRead' });

    if (input.persistRecord && !restrictedByRole && response.decisionId) {
      const durationMs =
        input.evaluationStartedAtMs !== undefined && Date.now() >= input.evaluationStartedAtMs
          ? Math.min(3_600_000, Date.now() - input.evaluationStartedAtMs)
          : Math.max(1, Math.round(performance.now() - startPerf));
      const totalMissingCount = response.missingInformation.length;
      const comparableCount = response.scenarios.filter(s => s.comparable).length;
      const coveragePct = response.scenarios.length > 0
        ? Math.max(0, Math.min(100, Math.round(((comparableCount / response.scenarios.length) * 100) - totalMissingCount * 5)))
        : 0;

      await this.store.write(request, 'dispatch', async (tx, organizationId) => {
        const existing = await tx.pilotDecisionRecord.findFirst({
          where: { id: response.decisionId!, organizationId },
        });
        if (!existing) {
          await tx.pilotDecisionRecord.create({
            data: {
              id: response.decisionId!,
              organizationId,
              actorId: request.scope!.userId,
              corridorPreset: input.corridorPreset,
              currency: input.currency,
              taxBasis: input.taxBasis,
              vehicleId: input.vehicleId,
              trailerId: input.trailerId ?? null,
              driverId: input.driverId ?? null,
              recommendationStatus: response.recommendationStatus,
              recommendedScenarioKey: response.recommendedScenarioKey,
              economicCoveragePct: coveragePct.toFixed(2),
              evaluationDurationMs: durationMs,
              userCorrectedFields: input.userCorrectedFields,
              falsePositiveFlagged: false,
              requestPayload: json(input),
              responseSummary: json({
                recommendationStatus: response.recommendationStatus,
                recommendedScenarioKey: response.recommendedScenarioKey,
                missingInformation: response.missingInformation,
              }),
            },
          });
          await this.audit.record(request, 'PILOT_DECISION_RECORDED', { resourceId: response.decisionId! }, tx);
        }
      });
    }

    return response;
  }

  async listDecisions(request: ApiRequest) {
    const scope = this.store.scoped(request);
    const rows = await this.store.db.pilotDecisionRecord.findMany({
      where: scope,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 50,
    });
    const isViewer = request.scope?.role === 'VIEWER';
    return rows.map(row =>
      pilotDecisionRecordViewSchema.parse({
        id: row.id,
        corridorPreset: pilotCorridorCodeSchema.catch('CUSTOM').parse(row.corridorPreset),
        currency: row.currency,
        taxBasis: pilotTaxBasisSchema.catch('NET').parse(row.taxBasis),
        recommendationStatus: isViewer ? 'REDACTED_VIEWER' : row.recommendationStatus,
        recommendedScenarioKey: isViewer ? null : row.recommendedScenarioKey,
        outcome: row.outcome ? pilotDecisionOutcomeSchema.catch('DEFERRED').parse(row.outcome) : null,
        outcomeReason: row.outcomeReason,
        economicCoveragePct: isViewer ? 0 : Number(row.economicCoveragePct),
        evaluationDurationMs: row.evaluationDurationMs,
        userCorrectedFields: row.userCorrectedFields,
        falsePositiveFlagged: row.falsePositiveFlagged,
        createdAt: row.createdAt.toISOString(),
      }),
    );
  }

  async recordDecisionOutcome(request: ApiRequest, decisionId: string, input: PilotDecisionOutcomeInput) {
    return this.store.write(request, 'dispatch', async (tx, organizationId) => {
      const existing = await tx.pilotDecisionRecord.findFirst({
        where: { id: decisionId, organizationId },
      });
      if (!existing) throw new NotFoundException();

      if (input.linkedTripId) {
        const trip = await tx.trip.findFirst({
          where: { id: input.linkedTripId, organizationId },
          select: { id: true },
        });
        if (!trip) throw new NotFoundException();
      }

      const mergedCorrected = [
        ...new Set([...existing.userCorrectedFields, ...(input.userCorrectedFields ?? [])]),
      ];
      const updated = await tx.pilotDecisionRecord.update({
        where: { id: existing.id },
        data: {
          outcome: input.outcome,
          outcomeReason: input.reason,
          linkedTripId: input.linkedTripId ?? existing.linkedTripId,
          userCorrectedFields: mergedCorrected,
          falsePositiveFlagged: input.falsePositiveFlagged ?? existing.falsePositiveFlagged,
        },
      });
      await this.audit.record(request, 'PILOT_DECISION_OUTCOME_RECORDED', { resourceId: updated.id }, tx);

      return pilotDecisionRecordViewSchema.parse({
        id: updated.id,
        corridorPreset: pilotCorridorCodeSchema.catch('CUSTOM').parse(updated.corridorPreset),
        currency: updated.currency,
        taxBasis: pilotTaxBasisSchema.catch('NET').parse(updated.taxBasis),
        recommendationStatus: updated.recommendationStatus,
        recommendedScenarioKey: updated.recommendedScenarioKey,
        outcome: updated.outcome ? pilotDecisionOutcomeSchema.catch('DEFERRED').parse(updated.outcome) : null,
        outcomeReason: updated.outcomeReason,
        economicCoveragePct: Number(updated.economicCoveragePct),
        evaluationDurationMs: updated.evaluationDurationMs,
        userCorrectedFields: updated.userCorrectedFields,
        falsePositiveFlagged: updated.falsePositiveFlagged,
        createdAt: updated.createdAt.toISOString(),
      });
    });
  }

  async compareTripActuals(request: ApiRequest, tripId: string) {
    return this.store.db.$transaction(async tx => {
      const scope = this.store.scoped(request);
      const trip = await tx.trip.findFirst({ where: { ...scope, id: tripId } });
      if (!trip) throw new NotFoundException();

      const [entries, closure, fallbackEstimate, waitCases] = await Promise.all([
        tx.financeEntry.findMany({ where: { ...scope, tripId, reversedAt: null } }),
        tx.financeReconciliation.findFirst({
          where: { ...scope, tripId },
          orderBy: [{ createdAt: 'desc' }],
          include: { estimate: true },
        }),
        tx.financialEstimate.findFirst({
          where: { ...scope, tripId },
          orderBy: [{ createdAt: 'desc' }],
        }),
        tx.waitDisputeCase.findMany({
          where: { ...scope, tripId },
          select: { totalRecordedWaitMinutes: true },
        }),
      ]);

      const estimate = closure?.estimate ?? fallbackEstimate;
      const estimateDto = estimate ? showEstimate(estimate, true) : null;
      const estInput = (estimate?.input ?? {}) as {
        loadedKm?: string;
        emptyKm?: string;
        driveHours?: string;
        waitHours?: string;
      };
      const company = await tx.organization.findUniqueOrThrow({
        where: { id: scope.organizationId },
        select: { currency: true },
      });
      const currency = (estimateDto?.result.currency ?? company.currency) as 'EUR' | 'TRY' | 'USD' | 'GBP';

      const estKm =
        estInput.loadedKm !== undefined && estInput.emptyKm !== undefined
          ? decimal(estInput.loadedKm).add(estInput.emptyKm)
          : null;
      const opMetrics = auditTripMetrics(trip);
      const actualKm = opMetrics.km !== null ? decimal(opMetrics.km) : null;
      const distanceVar = estKm && actualKm ? actualKm.sub(estKm) : null;

      // Separate fuel PURCHASED vs MEASURED consumption explicitly
      const fuelEntries = entries.filter(e => e.kind === 'COST' && e.category === 'FUEL');
      let purchasedLitres = decimal(0);
      let purchasedCost = decimal(0);
      let hasPurchases = false;
      let measuredLitres = decimal(0);
      let hasMeasuredConsumption = false;

      for (const row of fuelEntries) {
        const det = entryInput.parse(row.details);
        if (det.unit === 'L_MEASURED') {
          measuredLitres = measuredLitres.add(det.quantity);
          hasMeasuredConsumption = true;
        } else if (det.unit === 'L' || det.unit.toUpperCase() === 'LITRE') {
          purchasedLitres = purchasedLitres.add(det.quantity);
          purchasedCost = purchasedCost.add(row.amount);
          hasPurchases = true;
        }
      }

      const estFuelLitres = estimateDto?.result.fuelLitres ? decimal(estimateDto.result.fuelLitres) : null;
      const estL100 = estFuelLitres && estKm && estKm.gt(0) ? estFuelLitres.div(estKm).mul(100) : null;
      const measL100 = hasMeasuredConsumption && actualKm && actualKm.gt(0) ? measuredLitres.div(actualKm).mul(100) : null;
      const avgFuelPrice = hasPurchases && purchasedLitres.gt(0) ? purchasedCost.div(purchasedLitres) : null;

      // Toll comparison (TOLL + BRIDGE_TUNNEL + FERRY_RAIL)
      const tollCats = new Set(['TOLL', 'BRIDGE_TUNNEL', 'FERRY_RAIL']);
      const tollLines = estimateDto?.result.lines.filter(
        line => tollCats.has(line.category) && line.status !== 'NOT_APPLICABLE',
      ) ?? [];
      const estToll = tollLines.length && tollLines.every(l => l.amount !== null)
        ? tollLines.reduce((sum, line) => sum.add(line.amount!), decimal(0))
        : null;
      const actualTollEntries = entries.filter(e => e.kind === 'COST' && tollCats.has(e.category));
      const actualToll = actualTollEntries.length > 0
        ? actualTollEntries.reduce((s, e) => s.add(e.amount), decimal(0))
        : null;

      // Wait & timing comparison
      const recordedWaitMinutes = waitCases.reduce((s, w) => s + w.totalRecordedWaitMinutes, 0);
      const recordedWaitHours = waitCases.length > 0 ? decimal(recordedWaitMinutes).div(60).toFixed(2) : null;

      // Total costs & profit strictly from reconciled/completed ledger (never unselected return estimates)
      const actualCostDec = entries
        .filter(e => e.kind === 'COST')
        .reduce((s, e) => s.add(e.amount), decimal(0));
      const actualRevDec = entries
        .filter(e => e.kind === 'REVENUE')
        .reduce((s, e) => s.add(e.amount), decimal(0));
      const hasReconciledActuals = trip.status === 'COMPLETED' && Boolean(closure);
      const actualProfitDec = hasReconciledActuals ? actualRevDec.sub(actualCostDec) : null;
      const estCostDec = estimateDto?.result.totalCost ? decimal(estimateDto.result.totalCost) : null;
      const estProfitDec = estimateDto?.result.profit ? decimal(estimateDto.result.profit) : null;

      const errorCategories: ErrorCategory[] = [];
      if (!hasReconciledActuals) errorCategories.push('UNRECONCILED_TRIP');
      if (!hasMeasuredConsumption) errorCategories.push('MISSING_MEASURED_CONSUMPTION');
      if (distanceVar && distanceVar.abs().gt(10)) errorCategories.push('DISTANCE_VARIANCE');
      if (estToll && actualToll && actualToll.sub(estToll).abs().gt(5)) errorCategories.push('TOLL_VARIANCE');
      if (estL100 && measL100 && measL100.sub(estL100).abs().gt(1.5)) errorCategories.push('FUEL_CONSUMPTION_VARIANCE');
      if (recordedWaitHours && estInput.waitHours && Math.abs(Number(recordedWaitHours) - Number(estInput.waitHours)) > 0.5) {
        errorCategories.push('WAIT_DELAY_VARIANCE');
      }
      if (hasReconciledActuals && estCostDec && actualCostDec.sub(estCostDec).abs().gt(20) && errorCategories.length === 0) {
        errorCategories.push('OTHER_EXPENSE_VARIANCE');
      }
      if (hasReconciledActuals && estimateDto && actualRevDec.sub(estimateDto.result.revenue).abs().gt(1)) {
        errorCategories.push('REVENUE_VARIANCE');
      }

      return tripActualComparisonSchema.parse({
        tripId: trip.id,
        tripReference: trip.reference,
        tripStatus: trip.status,
        currency,
        hasReconciledActuals,
        hasRealData: hasReconciledActuals && entries.length > 0,
        distance: {
          estimatedKm: estKm ? estKm.toFixed(1) : null,
          actualKm: actualKm ? actualKm.toFixed(1) : null,
          varianceKm: distanceVar ? distanceVar.toFixed(1) : null,
          source: actualKm ? 'TRIP_ODOMETER' : 'UNAVAILABLE',
        },
        consumption: {
          estimatedLitres: estFuelLitres ? estFuelLitres.toFixed(2) : null,
          estimatedL100Km: estL100 ? estL100.toFixed(2) : null,
          measuredConsumptionLitres: hasMeasuredConsumption ? measuredLitres.toFixed(2) : null,
          measuredL100Km: measL100 ? measL100.toFixed(2) : null,
          fuelPurchasedLitres: hasPurchases ? purchasedLitres.toFixed(2) : null,
          fuelAverageUnitPrice: avgFuelPrice ? avgFuelPrice.toFixed(3) : null,
          fuelPurchaseIsNotConsumption: true,
        },
        toll: {
          estimatedAmount: estToll ? money(estToll) : null,
          actualAmount: actualToll ? money(actualToll) : null,
          varianceAmount: estToll && actualToll ? money(actualToll.sub(estToll)) : null,
        },
        timing: {
          estimatedDriveHours: estInput.driveHours ?? null,
          estimatedWaitHours: estInput.waitHours ?? null,
          actualTripHours: opMetrics.hours !== null ? opMetrics.hours.toFixed(2) : null,
          recordedWaitHours,
        },
        totals: {
          estimatedCost: estCostDec ? money(estCostDec) : null,
          actualCost: hasReconciledActuals ? money(actualCostDec) : null,
          costVariance: hasReconciledActuals && estCostDec ? money(actualCostDec.sub(estCostDec)) : null,
          estimatedProfit: estProfitDec ? money(estProfitDec) : null,
          actualProfit: actualProfitDec ? money(actualProfitDec) : null,
          profitVariance: actualProfitDec && estProfitDec ? money(actualProfitDec.sub(estProfitDec)) : null,
        },
        unselectedReturnProfitExcluded: true,
        snapshotMutated: false,
        errorCategories,
        redactedByRole: false,
      });
    }, { isolationLevel: 'RepeatableRead' });
  }

  async listCalibrationProposals(request: ApiRequest) {
    const rows = await this.store.db.cpieCalibrationProposal.findMany({
      where: this.store.scoped(request),
      orderBy: [{ createdAt: 'desc' }, { versionNumber: 'desc' }],
      take: 50,
    });
    return rows.map(row =>
      cpieCalibrationProposalViewSchema.parse({
        id: row.id,
        versionNumber: row.versionNumber,
        status: row.status,
        targetScope: calibrationTargetScopeSchema.parse(row.targetScope),
        proposedValue: row.proposedValue.toString(),
        unit: row.unit,
        evidenceTripIds: row.evidenceTripIds,
        evidenceCount: row.evidenceCount,
        errorCategories: row.errorCategories,
        rationale: row.rationale,
        createdById: row.createdById,
        createdAt: row.createdAt.toISOString(),
        reviewedById: row.reviewedById,
        reviewedAt: row.reviewedAt?.toISOString() ?? null,
        reviewNote: row.reviewNote,
      }),
    );
  }

  async createCalibrationProposal(
    request: ApiRequest,
    input: z.infer<typeof createCalibrationProposalInputSchema>,
  ) {
    let comparisons: Array<Awaited<ReturnType<PilotService['compareTripActuals']>>> = [];
    for (const tripId of [...new Set(input.tripIds)].sort()) {
      const cmp = await this.compareTripActuals(request, tripId);
      if (cmp.hasReconciledActuals && cmp.hasRealData) {
        comparisons.push(cmp);
      }
    }

    if (comparisons.length === 0) {
      operationConflict(
        'NO_REAL_CALIBRATION_DATA',
        'Gerçek mutabakatı tamamlanmış sefer verisi olmadan CPIE kalibrasyon önerisi üretilemez.',
      );
    }

    let proposedValue = '1.000000';
    let unit = 'RATIO';
    if (input.targetScope === 'CONSUMPTION_MULTIPLIER') {
      const measured = comparisons.filter(
        c => c.consumption.measuredConsumptionLitres !== null && c.consumption.estimatedLitres !== null && decimal(c.consumption.estimatedLitres).gt(0) && decimal(c.consumption.measuredConsumptionLitres).gte(0),
      );
      if (measured.length === 0) {
        operationConflict(
          'MISSING_MEASURED_CONSUMPTION',
          'Yakıt satın alımı tüketim ölçümü değildir; ölçülen sefer tüketimi olmadan tüketim çarpanı kalibre edilemez.',
        );
      }
      comparisons = measured;
      proposedValue = meanRatio(measured.map(c => [c.consumption.measuredConsumptionLitres!, c.consumption.estimatedLitres!]));
      unit = 'MULTIPLIER';
    } else if (input.targetScope === 'TOLL_FACTOR') {
      const withToll = comparisons.filter(
        c => c.toll.actualAmount !== null && c.toll.estimatedAmount !== null && decimal(c.toll.estimatedAmount).gt(0) && decimal(c.toll.actualAmount).gte(0),
      );
      if (withToll.length === 0) {
        operationConflict('NO_REAL_TOLL_ACTUALS', 'Karşılaştırılabilir gerçekleşen geçiş ücreti verisi bulunamadı.');
      }
      comparisons = withToll;
      proposedValue = meanRatio(withToll.map(c => [c.toll.actualAmount!, c.toll.estimatedAmount!]));
      unit = 'MULTIPLIER';
    } else {
      const withWait = comparisons.filter(c => c.timing.recordedWaitHours !== null);
      if (withWait.length === 0) {
        operationConflict('NO_REAL_WAIT_ACTUALS', 'Kayıtlı gerçekleşen bekleme verisi bulunamadı.');
      }
      comparisons = withWait;
      proposedValue = withWait.reduce((acc, c) => acc.add(c.timing.recordedWaitHours!), decimal(0))
        .div(withWait.length).toFixed(2);
      unit = 'HOURS';
    }

    const categories = [...new Set(comparisons.flatMap(c => c.errorCategories))];

    return this.store.write(request, 'finance-correct', async (tx, organizationId) => {
      const latest = await tx.cpieCalibrationProposal.findFirst({
        where: { organizationId, targetScope: input.targetScope },
        orderBy: { versionNumber: 'desc' },
        select: { versionNumber: true },
      });
      const row = await tx.cpieCalibrationProposal.create({
        data: {
          id: randomUUID(),
          organizationId,
          versionNumber: (latest?.versionNumber ?? 0) + 1,
          status: 'PROPOSED',
          targetScope: input.targetScope,
          proposedValue,
          unit,
          evidenceTripIds: comparisons.map(c => c.tripId),
          evidenceCount: comparisons.length,
          errorCategories: categories,
          rationale: input.rationale,
          snapshotDetails: json({
            immutableSnapshotsPreserved: true,
            fuelPurchaseExcludedFromConsumption: true,
            evidenceTrips: comparisons.map(c => ({ tripId: c.tripId, ref: c.tripReference })),
          }),
          createdById: request.scope!.userId,
        },
      });
      await this.audit.record(request, 'CPIE_CALIBRATION_PROPOSED', { resourceId: row.id }, tx);
      return cpieCalibrationProposalViewSchema.parse({
        id: row.id,
        versionNumber: row.versionNumber,
        status: row.status,
        targetScope: calibrationTargetScopeSchema.parse(row.targetScope),
        proposedValue: row.proposedValue.toString(),
        unit: row.unit,
        evidenceTripIds: row.evidenceTripIds,
        evidenceCount: row.evidenceCount,
        errorCategories: row.errorCategories,
        rationale: row.rationale,
        createdById: row.createdById,
        createdAt: row.createdAt.toISOString(),
        reviewedById: row.reviewedById,
        reviewedAt: row.reviewedAt?.toISOString() ?? null,
        reviewNote: row.reviewNote,
      });
    });
  }

  async reviewCalibrationProposal(
    request: ApiRequest,
    id: string,
    input: z.infer<typeof reviewCalibrationProposalInputSchema>,
  ) {
    return this.store.write(request, 'finance-profile', async (tx, organizationId) => {
      const row = await tx.cpieCalibrationProposal.findFirst({
        where: { id, organizationId },
      });
      if (!row) throw new NotFoundException();
      if (row.status !== 'PROPOSED') {
        operationConflict('CALIBRATION_ALREADY_REVIEWED', 'Bu kalibrasyon önerisi zaten incelenmiş.');
      }

      const updated = await tx.cpieCalibrationProposal.update({
        where: { id: row.id },
        data: {
          status: input.decision,
          reviewedById: request.scope!.userId,
          reviewedAt: new Date(),
          reviewNote: input.reviewNote,
        },
      });
      await this.audit.record(request, 'CPIE_CALIBRATION_REVIEWED', { resourceId: updated.id }, tx);

      return cpieCalibrationProposalViewSchema.parse({
        id: updated.id,
        versionNumber: updated.versionNumber,
        status: updated.status,
        targetScope: calibrationTargetScopeSchema.parse(updated.targetScope),
        proposedValue: updated.proposedValue.toString(),
        unit: updated.unit,
        evidenceTripIds: updated.evidenceTripIds,
        evidenceCount: updated.evidenceCount,
        errorCategories: updated.errorCategories,
        rationale: updated.rationale,
        createdById: updated.createdById,
        createdAt: updated.createdAt.toISOString(),
        reviewedById: updated.reviewedById,
        reviewedAt: updated.reviewedAt?.toISOString() ?? null,
        reviewNote: updated.reviewNote,
      });
    });
  }

  async getPilotMetrics(request: ApiRequest) {
    const scope = this.store.scoped(request);
    const isViewer = request.scope?.role === 'VIEWER';

    const [decisions, reconciledCount] = await this.store.db.$transaction([
      this.store.db.pilotDecisionRecord.findMany({
        where: scope,
        orderBy: [{ createdAt: 'desc' }],
        take: 500,
      }),
      this.store.db.financeReconciliation.count({ where: scope }),
    ]);

    const actorCounts = new Map<string, number>();
    const durations: number[] = [];
    const outcomeCounts = new Map<string, number>();
    const correctedCounts = new Map<string, number>();
    let comparableDecisions = 0;
    let coverageSum = 0;
    let falsePositiveCount = 0;

    for (const d of decisions) {
      actorCounts.set(d.actorId, (actorCounts.get(d.actorId) ?? 0) + 1);
      if (d.evaluationDurationMs !== null) durations.push(d.evaluationDurationMs);
      if (d.recommendationStatus !== 'INCOMPLETE_DATA_WITHHELD') comparableDecisions += 1;
      coverageSum += Number(d.economicCoveragePct);
      if (d.falsePositiveFlagged) falsePositiveCount += 1;
      if (d.outcome) outcomeCounts.set(d.outcome, (outcomeCounts.get(d.outcome) ?? 0) + 1);
      for (const f of d.userCorrectedFields) {
        correctedCounts.set(f, (correctedCounts.get(f) ?? 0) + 1);
      }
    }

    durations.sort((a, b) => a - b);
    const medianDuration =
      durations.length === 0
        ? null
        : durations.length % 2 === 1
          ? durations[(durations.length - 1) / 2]
          : Math.round((durations[durations.length / 2 - 1] + durations[durations.length / 2]) / 2);

    const independentDecisionMakers = actorCounts.size;
    const repeatUsersCount = [...actorCounts.values()].filter(c => c >= 2).length;
    const avgCoveragePct = decisions.length > 0 ? Number((coverageSum / decisions.length).toFixed(1)) : 0;
    const hasRealCustomerData = decisions.length > 0 || reconciledCount > 0;

    const targetStatus = (met: boolean, started: boolean) =>
      !hasRealCustomerData ? 'NOT_ACHIEVED_NO_REAL_DATA' : met ? 'MET' : started ? 'IN_PROGRESS' : 'NOT_ACHIEVED_NO_REAL_DATA';

    return pilotMetricsSummarySchema.parse({
      measured: {
        independentDecisionMakers,
        totalDecisions: decisions.length,
        comparableDecisions: isViewer ? 0 : comparableDecisions,
        verifiableActualExpenseTrips: isViewer ? 0 : reconciledCount,
        verifiableCostCoveragePct: isViewer ? 0 : avgCoveragePct,
        falsePositiveCount: isViewer ? 0 : falsePositiveCount,
        medianEvaluationDurationMs: medianDuration,
        repeatUsersCount,
        topOutcomes: [...outcomeCounts.entries()]
          .map(([outcome, count]) => ({ outcome, count }))
          .sort((a, b) => b.count - a.count)
          .slice(0, 6),
        topCorrectedFields: [...correctedCounts.entries()]
          .map(([field, count]) => ({ field, count }))
          .sort((a, b) => b.count - a.count)
          .slice(0, 6),
      },
      targets: [
        {
          key: 'DECISION_MAKERS',
          targetLabel: 'En az 2 bağımsız taşıyıcı karar vericisi',
          currentValue: `${independentDecisionMakers} / 2`,
          status: targetStatus(independentDecisionMakers >= 2, independentDecisionMakers > 0),
        },
        {
          key: 'COMPARABLE_DECISIONS',
          targetLabel: 'En az 10 karşılaştırılabilir yük kararı',
          currentValue: isViewer ? 'VIEWER_REDACTED' : `${comparableDecisions} / 10`,
          status: targetStatus(comparableDecisions >= 10, comparableDecisions > 0),
        },
        {
          key: 'ACTUAL_EXPENSE_RECORDS',
          targetLabel: 'En az 5 doğrulanabilir gerçekleşen gider kaydı',
          currentValue: isViewer ? 'VIEWER_REDACTED' : `${reconciledCount} / 5`,
          status: targetStatus(reconciledCount >= 5, reconciledCount > 0),
        },
        {
          key: 'COST_COVERAGE',
          targetLabel: 'En az %70 doğrulanabilir maliyet kapsamı',
          currentValue: isViewer ? 'VIEWER_REDACTED' : `%${avgCoveragePct}`,
          status: targetStatus(decisions.length > 0 && avgCoveragePct >= 70, decisions.length > 0),
        },
        {
          key: 'ZERO_FALSE_POSITIVES',
          targetLabel: 'Doğrulanabilir örneklerde sıfır yanlış olumlu öneri',
          currentValue: isViewer ? 'VIEWER_REDACTED' : `${falsePositiveCount} bulgu`,
          status: !hasRealCustomerData || reconciledCount === 0
            ? 'NOT_ACHIEVED_NO_REAL_DATA'
            : falsePositiveCount === 0 ? 'MET' : 'IN_PROGRESS',
        },
        {
          key: 'MEDIAN_TIME_REDUCTION',
          targetLabel: 'Mevcut karar yöntemine göre medyan sürede en az %30 azalma (saha ölçümü bekler)',
          currentValue: medianDuration !== null ? `${medianDuration} ms (baz süre ölçümü yok)` : 'Veri yok',
          status: 'NOT_ACHIEVED_NO_REAL_DATA',
        },
      ],
      hasRealCustomerData,
    });
  }

  async getSecurityReadiness(request: ApiRequest) {
    const scope = this.store.scoped(request);
    const [localHealth, s3Health, retentionPolicies] = await Promise.all([
      this.localStorage.healthStatus(),
      this.s3Storage.healthStatus(),
      this.store.db.documentRetentionPolicy.count({ where: scope }),
    ]);
    const scannerMode = this.config?.documents.malwareScannerMode ?? 'UNCONFIGURED';
    const operationalReady = Boolean(this.config?.documents.operationalDocumentsEnabled) && scannerMode !== 'UNCONFIGURED';

    return pilotSecurityReadinessSchema.parse({
      economicPhaseReady: true,
      operationalDocumentsReady: operationalReady,
      malwareScannerMode: scannerMode,
      storageProvider: s3Health.available ? s3Health.providerId : localHealth.providerId,
      checks: [
        {
          key: 'PRIVATE_STORAGE',
          label: 'Özel depolama yapılandırması (web public dışı)',
          status: localHealth.available ? (s3Health.available ? 'READY' : 'PARTIAL') : 'BLOCKED',
          detail: s3Health.available
            ? 'S3 uyumlu özel depolama hazır.'
            : `${localHealth.detail} Harici S3: ${s3Health.status}.`,
        },
        {
          key: 'MALWARE_SCANNING',
          label: 'Zararlı yazılım taraması (üretim fail-closed)',
          status: scannerMode === 'CLAMAV_LOCAL' ? 'READY' : 'BLOCKED',
          detail:
            scannerMode === 'CLAMAV_LOCAL'
              ? 'Yerel ClamAV tarayıcısı yapılandırıldı.'
              : 'MALWARE_SCANNER_MODE=UNCONFIGURED; üretimde taranmamış dosyalar karantinadan çıkarılamaz ve operasyonel belge yüklemesi kapalıdır.',
        },
        {
          key: 'TENANT_ISOLATION',
          label: 'Tenant izolasyonu (organizationId kapsamı)',
          status: 'READY',
          detail: 'Tüm belge, filo, finans ve pilot kayıtları sunucu tarafında organizationId ile sınırlandırılmıştır.',
        },
        {
          key: 'AUTHORIZATION',
          label: 'Yetkilendirme ve VIEWER gizliliği',
          status: 'READY',
          detail: 'RBAC izinleri ve VIEWER rol redaksiyonu tüm uç noktalarda etkin.',
        },
        {
          key: 'FILE_RESOURCE_LIMITS',
          label: 'Dosya boyut, sihirli bayt ve PDF ayrıştırıcı sınırları',
          status: 'READY',
          detail: '10 MB yükleme sınırı, magic-byte doğrulama ve FlateDecode DoS korumaları etkin.',
        },
        {
          key: 'BACKUP_RESTORE',
          label: 'Yedekleme ve geri yükleme politikası',
          status: 'PARTIAL',
          detail: 'PostgreSQL yedekleme prosedürü mevcut; harici S3 obje sürümleme/yedekleme dış hizmet bekliyor.',
        },
        {
          key: 'RETENTION_DELETION',
          label: 'KVKK/GDPR saklama ve anonimleştirme prosedürleri',
          status: retentionPolicies > 0 ? 'READY' : 'PARTIAL',
          detail:
            retentionPolicies > 0
              ? `${retentionPolicies} kategori saklama politikası ve ikili/PII anonimleştirme aktif.`
              : 'Anonimleştirme aktif; organizasyon bazlı saklama politikası eklenmesi önerilir.',
        },
      ],
    });
  }
}

@ApiTags('Pilot')
@Controller('pilot')
class PilotController {
  constructor(private readonly service: PilotService) {}

  @Post('decision-evaluate')
  @HttpCode(200)
  @OrganizationAccess('read')
  @Contract({ ...scoped, body: pilotDecisionEvaluateInputSchema, result: pilotDecisionEvaluateResponseSchema, errors: [404] })
  evaluateDecision(
    @Req() request: ApiRequest,
    @Body(new SchemaPipe(pilotDecisionEvaluateInputSchema)) body: PilotDecisionEvaluateInput,
  ) {
    return this.service.evaluateDecision(request, body);
  }

  @Get('decisions')
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: z.array(pilotDecisionRecordViewSchema) })
  listDecisions(@Req() request: ApiRequest) {
    return this.service.listDecisions(request);
  }

  @Patch('decisions/:id/outcome')
  @ApiParam(idParam)
  @OrganizationAccess('dispatch')
  @Contract({ ...scoped, body: pilotDecisionOutcomeInputSchema, result: pilotDecisionRecordViewSchema, errors: [404] })
  recordOutcome(
    @Req() request: ApiRequest,
    @Id() id: string,
    @Body(new SchemaPipe(pilotDecisionOutcomeInputSchema)) body: PilotDecisionOutcomeInput,
  ) {
    return this.service.recordDecisionOutcome(request, id, body);
  }

  @Get('trips/:id/actuals')
  @ApiParam(idParam)
  @OrganizationAccess('finance-read')
  @Contract({ ...scoped, result: tripActualComparisonSchema, errors: [404] })
  tripActuals(@Req() request: ApiRequest, @Id() id: string) {
    return this.service.compareTripActuals(request, id);
  }

  @Get('calibration/proposals')
  @OrganizationAccess('finance-read')
  @Contract({ ...scoped, result: z.array(cpieCalibrationProposalViewSchema) })
  listCalibration(@Req() request: ApiRequest) {
    return this.service.listCalibrationProposals(request);
  }

  @Post('calibration/proposals')
  @OrganizationAccess('finance-correct')
  @Contract({
    ...scoped,
    status: 201,
    body: createCalibrationProposalInputSchema,
    result: cpieCalibrationProposalViewSchema,
    errors: [404, 409],
  })
  createCalibration(
    @Req() request: ApiRequest,
    @Body(new SchemaPipe(createCalibrationProposalInputSchema)) body: z.infer<typeof createCalibrationProposalInputSchema>,
  ) {
    return this.service.createCalibrationProposal(request, body);
  }

  @Patch('calibration/proposals/:id/review')
  @ApiParam(idParam)
  @OrganizationAccess('finance-profile')
  @Contract({
    ...scoped,
    body: reviewCalibrationProposalInputSchema,
    result: cpieCalibrationProposalViewSchema,
    errors: [404, 409],
  })
  reviewCalibration(
    @Req() request: ApiRequest,
    @Id() id: string,
    @Body(new SchemaPipe(reviewCalibrationProposalInputSchema)) body: z.infer<typeof reviewCalibrationProposalInputSchema>,
  ) {
    return this.service.reviewCalibrationProposal(request, id, body);
  }

  @Get('metrics')
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: pilotMetricsSummarySchema })
  metrics(@Req() request: ApiRequest) {
    return this.service.getPilotMetrics(request);
  }

  @Get('security-readiness')
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: pilotSecurityReadinessSchema })
  securityReadiness(@Req() request: ApiRequest) {
    return this.service.getSecurityReadiness(request);
  }
}

@Module({
  imports: [ConfigModule, AuthorizationModule, OperationsStoreModule, DocumentsModule],
  controllers: [PilotController],
  providers: [PilotService],
  exports: [PilotService],
})
export class PilotModule {}

export function meanRatio(values: [string, string][]) {
  if (!values.length) throw new RangeError('Missing evidence');
  return values.reduce((sum, [actual, estimate]) => {
    if (!decimal(estimate).gt(0) || decimal(actual).lt(0)) throw new RangeError('Invalid evidence');
    return sum.add(decimal(actual).div(estimate));
  }, decimal(0)).div(values.length).toFixed(6);
}
