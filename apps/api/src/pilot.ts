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
  minimumCalibrationTrips, finalizeInput,
  calibrationAccuracySummarySchema,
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
  type AppliedCalibration,
  type CostInput,
  type Curve,
  type Exchange,
  type PilotDecisionEvaluateInput,
  type PilotDecisionOutcomeInput,
} from '@freightos/contracts';
import { evaluatePilotDecision, type MatchingVehicleInput } from '@freightos/matching';
import { entrySignature, ledgerTotals } from './finance-ledger';
import { basisOf } from './finance-actuals';
import type { Prisma, CpieCalibrationProposal } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AuditLogs } from './audit-logs';
import { AuthorizationModule, OrganizationAccess, permits } from './authorization';
import {
  applyConsumptionCalibrationToCurve,
  normalizeBaselineForSample,
  resolveActiveCalibrations,
  summarizeCalibrationAccuracy,
} from './calibration-resolver';
import { catalogProvenance, showCatalog } from './catalog';
import { findCatalogCurve, variantTechnical } from './catalog-selection';
import { CONFIG, ConfigModule, type Config } from './config';
import { auditTripMetrics, decimal, money } from './cpie';
import { DocumentsModule } from './documents-controller';
import { allocateFixed } from './finance-cost-policy';
import { canonical, json, showEstimate } from './finance-estimates';
import { FinanceFxResolver } from './finance-fx';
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

      const [vehicle, trailer, companyProfile, curveProfile, activeCal] = await Promise.all([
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
        !restrictedByRole
          ? resolveActiveCalibrations(tx, organizationId, input.vehicleId)
          : Promise.resolve({ applied: [] as AppliedCalibration[], byScope: {} as Partial<Record<'CONSUMPTION_MULTIPLIER' | 'TOLL_FACTOR' | 'WAIT_BASELINE', AppliedCalibration>> }),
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
      const rawCurveData: Curve | undefined = curveProfile?.data.kind === 'CONSUMPTION'
        ? curveProfile.data.configuration
        : catalogCurveMatch?.curve;
      const appliedCalibrations: AppliedCalibration[] = [];
      const activeConsumptionCal = !restrictedByRole ? activeCal.byScope.CONSUMPTION_MULTIPLIER : undefined;
      const curveData =
        rawCurveData && activeConsumptionCal
          ? applyConsumptionCalibrationToCurve(rawCurveData, activeConsumptionCal.value)
          : rawCurveData;
      if (rawCurveData && activeConsumptionCal) {
        appliedCalibrations.push(activeConsumptionCal);
      }

      const candidateCurrencies = [
        input.outboundTrip.currency,
        input.returnOffer?.currency,
        input.alternativeOffer?.currency,
        input.conditionalWait?.expectedReturnCurrency,
        input.nextConfirmedJob?.currency,
        companyCfg?.currency,
      ].filter((c): c is 'EUR' | 'TRY' | 'USD' | 'GBP' => Boolean(c && c !== input.currency));

      const effectiveExchange: Exchange[] = [...(input.exchange ?? [])];
      if (!restrictedByRole && candidateCurrencies.length > 0) {
        const covered = new Set(effectiveExchange.map(e => `${e.from}/${e.to}/${e.date}`));
        const missingPairs = [...new Set(candidateCurrencies)]
          .filter(from => !covered.has(`${from}/${input.currency}/${day}`))
          .map(from => ({ from, to: input.currency, date: day }));
        if (missingPairs.length > 0) {
          const fxResolver = await FinanceFxResolver.load(tx, day, day);
          effectiveExchange.push(...fxResolver.toCpieExchanges(missingPairs));
        }
      }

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

      let result;
      try {
        result = evaluatePilotDecision(input, {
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
          commission: input.commission ?? companyCfg?.commission ?? '0',
          commissionSource: companyCfg?.source ?? { label: 'DIRECT_OFFER_ZERO_COMMISSION', evidence: 'C', validOn: day },
          companyFixedLines,
          exchange: effectiveExchange,
          appliedCalibrations,
          restrictedByRole,
          evaluatedAtIso,
          decisionId: input.persistRecord && !restrictedByRole ? decisionId : null,
        });
      } catch (err) {
        if (err instanceof Error && err.message === 'INVALID_RISK_WEIGHTS') {
          operationConflict('INVALID_RISK_WEIGHTS', 'Senaryo risk ağırlıklarının toplamı 1.000000 olmalıdır.');
        }
        throw err;
      }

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
    return this.store.db.$transaction(async tx => (await this.sample(tx,request,tripId)).view, { isolationLevel: 'RepeatableRead' });
  }

  private async sample(tx: Prisma.TransactionClient, request: ApiRequest, tripId: string) {
      const scope = this.store.scoped(request);
      const trip = await tx.trip.findFirst({ where: { ...scope, id: tripId } });
      if (!trip) throw new NotFoundException();

      const [entries, closure, fallbackEstimate, waitCases] = await Promise.all([
        tx.financeEntry.findMany({ where: { ...scope, tripId, reversedAt: null } }),
        tx.financeReconciliation.findFirst({
          where: { ...scope, tripId },
          orderBy: [{ createdAt: 'desc' }, {id:'desc'}],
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
      const fuelEntries = entries.filter(e => e.kind === 'COST' && e.category === 'FUEL' &&
        entryInput.parse(e.details).classification === 'ECONOMIC');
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
        } else if (det.unit.toUpperCase() === 'L' || det.unit.toUpperCase() === 'LITRE') {
          purchasedLitres = purchasedLitres.add(det.quantity);
          purchasedCost = purchasedCost.add(row.amount);
          hasPurchases = true;
        }
      }

      const estFuelLitres = estimateDto?.result.fuelLitres ? decimal(estimateDto.result.fuelLitres) : null;
      const estL100 = estFuelLitres && estKm && estKm.gt(0) ? estFuelLitres.div(estKm).mul(100) : null;
      const measL100 = hasMeasuredConsumption && actualKm && actualKm.gt(0) ? measuredLitres.div(actualKm).mul(100) : null;
      const avgFuelPrice = hasPurchases && fuelEntries.every(e=>e.currency===currency) && purchasedLitres.gt(0) ? purchasedCost.div(purchasedLitres) : null;

      // Toll comparison (TOLL + BRIDGE_TUNNEL + FERRY_RAIL)
      const tollCats = new Set(['TOLL', 'BRIDGE_TUNNEL', 'FERRY_RAIL']);
      const tollLines = estimateDto?.result.lines.filter(
        line => tollCats.has(line.category) && line.status !== 'NOT_APPLICABLE',
      ) ?? [];
      const estToll = tollLines.length && tollLines.every(l => l.amount !== null)
        ? tollLines.reduce((sum, line) => sum.add(line.amount!), decimal(0))
        : null;
      const details = closure?.details as {signature:string;input:z.infer<typeof finalizeInput>;cost:string;revenue:string}|undefined;
      const basis = (estimate?.snapshot as { taxBasis?:'NET'|'GROSS' }|undefined)?.taxBasis ?? 'NET';
      const totals = ledgerTotals(entries,currency,details?.input.exchange??[],basis);
      const actualCostDec = totals.knownCosts;
      const actualRevDec = totals.knownRevenue;
      const hasReconciledActuals = trip.status === 'COMPLETED' && !!details && details.signature === entrySignature(entries) &&
        totals.warnings.size === 0 && actualCostDec.eq(details.cost) && actualRevDec.eq(details.revenue);
      const tollAmounts = [...totals.costs].filter(([category])=>tollCats.has(category));
      const actualToll = tollAmounts.length && !totals.warnings.has('FX_MISSING') && !totals.warnings.has('TAX_MISSING')
        ? tollAmounts.reduce((sum,[,value])=>sum.add(value),decimal()) : null;

      const recordedWaitMinutes = waitCases.reduce((s, w) => s + w.totalRecordedWaitMinutes, 0);
      const recordedWaitHours = waitCases.length > 0 ? decimal(recordedWaitMinutes).div(60).toFixed(2) : null;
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

      const verified = (category:string) => totals.groups.get(category)?.every(e =>
        e.source.evidence==='A' && basisOf(e)==='MEASURED' && !!e.externalRef);
      const eligible = {
        TOLL_FACTOR: tollAmounts.length>0 && tollAmounts.every(([category])=>verified(category)),
        CONSUMPTION_MULTIPLIER: !!verified('FUEL') && hasMeasuredConsumption,
        WAIT_BASELINE: !!verified('WAIT') && waitCases.length===1 && recordedWaitHours!==null,
      };
      const rawBaseline = normalizeBaselineForSample({
        estimateResult: estimateDto?.result ?? null,
        estimateInput: (estimate?.input ?? null) as Record<string, unknown> | null,
        estimateSnapshot: (estimate?.snapshot ?? null) as Record<string, unknown> | null,
        estimatedTollAmount: estToll ? money(estToll) : null,
        estimatedWaitHours: estInput.waitHours ?? null,
      });
      return {vehicleId:trip.vehicleId, closureId:closure?.id, eligible, rawBaseline, view:tripActualComparisonSchema.parse({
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
      }) };
  }

  private async currentClosures(request:ApiRequest,ids?:string[]){
    const scope=this.store.scoped(request);
    const trips=await this.store.db.trip.findMany({where:{...scope,status:'COMPLETED',id:ids?{in:ids}:undefined},
      select:{id:true,financeEntries:{where:{reversedAt:null},select:{id:true,reversedAt:true}},
        financeReconciliations:{take:1,orderBy:[{createdAt:'desc'},{id:'desc'}],select:{id:true,details:true}}}});
    const result=new Map<string,string>();
    for(const trip of trips){
      const closure=trip.financeReconciliations[0];
      if(closure && (closure.details as {signature:string}).signature===entrySignature(trip.financeEntries))
        result.set(trip.id,closure.id);
    }
    return result;
  }

  async listCalibrationProposals(request: ApiRequest) {
    const rows = await this.store.db.cpieCalibrationProposal.findMany({
      where: this.store.scoped(request), orderBy: [{versionNumber:'desc'},{id:'asc'}],
    });
    const closures=await this.currentClosures(request,[...new Set(rows.filter(r=>r.status==='APPROVED').flatMap(r=>r.evidenceTripIds))]);
    const active = new Set<string>();
    return rows.map(row=>{
      const meta = calibrationMeta(row);
      const key = row.targetScope+'/'+(meta.vehicleId??'company');
      const current = row.status==='APPROVED' && !meta.rollback && !!meta.samples &&
        row.evidenceCount>=minimumCalibrationTrips && !active.has(key) &&
        row.evidenceTripIds.every((id,i)=>closures.has(id) && closures.get(id)===meta.samples?.[i]?.closureId);
      if(current)active.add(key);
      return proposalView(row,current);
    });
  }

  async createCalibrationProposal(request: ApiRequest, input: z.infer<typeof createCalibrationProposalInputSchema>) {
    return this.store.write(request, 'finance-correct', async (tx, organizationId) => {
    const samples = [];
    for (const tripId of [...new Set(input.tripIds)].sort()) {
      const item = await this.sample(tx,request,tripId);
      if (input.vehicleId && item.vehicleId!==input.vehicleId) operationConflict('VEHICLE_MISMATCH','Sefer aynı araca ait olmalı.');
      if (!item.view.hasReconciledActuals || !item.eligible[input.targetScope])
        operationConflict('UNVERIFIED_SAMPLE','Her sefer için güncel mutabakat ve belgeli ölçüm gerekli.');
      samples.push(item);
    }
    if (samples.length<minimumCalibrationTrips)
      operationConflict('INSUFFICIENT_SAMPLES','En az üç ayrı doğrulanmış sefer seçin.');
    let comparisons = samples;
    let proposedValue = '1.000000';
    let unit = 'RATIO';
    if (input.targetScope === 'CONSUMPTION_MULTIPLIER') {
      const measured = comparisons.filter(
        c =>
          c.view.consumption.measuredConsumptionLitres !== null
          && c.rawBaseline.estimatedLitres !== null
          && decimal(c.rawBaseline.estimatedLitres).gt(0)
          && decimal(c.view.consumption.measuredConsumptionLitres).gte(0),
      );
      if (measured.length === 0) {
        operationConflict(
          'MISSING_MEASURED_CONSUMPTION',
          'Yakıt satın alımı tüketim ölçümü değildir; ölçülen sefer tüketimi olmadan tüketim çarpanı kalibre edilemez.',
        );
      }
      comparisons = measured;
      proposedValue = meanRatio(
        measured.map(c => [c.view.consumption.measuredConsumptionLitres!, c.rawBaseline.estimatedLitres!]),
      );
      unit = 'MULTIPLIER';
    } else if (input.targetScope === 'TOLL_FACTOR') {
      const withToll = comparisons.filter(
        c =>
          c.view.toll.actualAmount !== null
          && c.rawBaseline.estimatedTollAmount !== null
          && decimal(c.rawBaseline.estimatedTollAmount).gt(0)
          && decimal(c.view.toll.actualAmount).gte(0),
      );
      if (withToll.length === 0) {
        operationConflict('NO_REAL_TOLL_ACTUALS', 'Karşılaştırılabilir gerçekleşen geçiş ücreti verisi bulunamadı.');
      }
      comparisons = withToll;
      proposedValue = meanRatio(
        withToll.map(c => [c.view.toll.actualAmount!, c.rawBaseline.estimatedTollAmount!]),
      );
      unit = 'MULTIPLIER';
    } else {
      const withWait = comparisons.filter(c => c.view.timing.recordedWaitHours !== null);
      if (withWait.length === 0) {
        operationConflict('NO_REAL_WAIT_ACTUALS', 'Kayıtlı gerçekleşen bekleme verisi bulunamadı.');
      }
      comparisons = withWait;
      proposedValue = withWait
        .reduce((acc, c) => acc.add(c.view.timing.recordedWaitHours!), decimal(0))
        .div(withWait.length)
        .toFixed(2);
      unit = 'HOURS';
    }

    if(comparisons.length!==samples.length) operationConflict('INCOMPLETE_SAMPLE','Her örnek karşılaştırılabilir olmalı.');
    const categories = [...new Set(comparisons.flatMap(c => c.view.errorCategories))];
    const targetScope=input.targetScope;
    const latest = await tx.cpieCalibrationProposal.findFirst({
      where:{organizationId,targetScope},orderBy:{versionNumber:'desc'},
    });
    const evidenceTripIds=comparisons.map(c=>c.view.tripId);
    const snapshotDetails=json({vehicleId:input.vehicleId??null,
      samples:samples.map(s=>({closureId:s.closureId,view:s.view,rawBaseline:s.rawBaseline}))});
    const previous=await tx.cpieCalibrationProposal.findFirst({
      where:{organizationId,targetScope,status:'PROPOSED',createdById:request.scope!.userId,
        rationale:input.rationale,snapshotDetails:{equals:snapshotDetails}},
    });
    if(previous)return proposalView(previous);
    const row=await tx.cpieCalibrationProposal.create({data:{
      id:randomUUID(),organizationId,versionNumber:(latest?.versionNumber??0)+1,status:'PROPOSED',
      targetScope,proposedValue,unit,evidenceTripIds,evidenceCount:comparisons.length,errorCategories:categories,
      rationale:input.rationale,snapshotDetails,createdById:request.scope!.userId,
    }});
    await this.audit.record(request,'CPIE_CALIBRATION_PROPOSED',{resourceId:row.id},tx);
    return proposalView(row);
    });
  }

  async reviewCalibrationProposal(request:ApiRequest,id:string,input:z.infer<typeof reviewCalibrationProposalInputSchema>){
    return this.store.write(request,'finance-profile',async(tx,organizationId)=>{
      const row=await tx.cpieCalibrationProposal.findFirst({where:{id,organizationId}});
      if(!row)throw new NotFoundException();
      const meta=calibrationMeta(row);
      const actorId=request.scope!.userId;
      const undo=input.decision==='ROLLBACK';
      if(undo ? row.status!=='APPROVED'||meta.rollback : row.status!=='PROPOSED')
        operationConflict('CALIBRATION_ALREADY_REVIEWED','Kalibrasyon durumunu yenileyin.');
      if(input.decision==='APPROVED'){
        const target=calibrationTargetScopeSchema.parse(row.targetScope);
        if(!meta.samples || new Set(row.evidenceTripIds).size<minimumCalibrationTrips)
          operationConflict('INSUFFICIENT_SAMPLES','Güncel doğrulanmış örnekler gerekli.');
        for(const [i,tripId] of row.evidenceTripIds.entries()){
          const sample=await this.sample(tx,request,tripId);
          const frozen=meta.samples?.[i];
          if(!sample.view.hasReconciledActuals || !sample.eligible[target] || frozen?.closureId!==sample.closureId ||
            canonical(sample.view)!==canonical(frozen?.view) ||
            (frozen?.rawBaseline !== undefined && canonical(sample.rawBaseline) !== canonical(frozen.rawBaseline)) ||
            (meta.vehicleId && meta.vehicleId!==sample.vehicleId))
            operationConflict('STALE_SAMPLE','Örnek değişti. Yeniden öneri oluşturun.');
        }
      }
      const updated=await tx.cpieCalibrationProposal.update({where:{id,organizationId},data:undo?
        {snapshotDetails:json({...meta,rollback:{actorId,at:new Date().toISOString(),reason:input.reviewNote}})}:
        {status:input.decision,reviewedById:actorId,reviewedAt:new Date(),reviewNote:input.reviewNote}});
      await this.audit.record(request,'CPIE_CALIBRATION_REVIEWED',{resourceId:id},tx);
      return proposalView(updated);
    });
  }

  async getCalibrationAccuracy(request: ApiRequest) {
    const organizationId = this.store.scoped(request).organizationId;
    const redactedByRole = !permits(request.scope!.role, 'finance-read');
    return this.store.db.$transaction(
      tx => summarizeCalibrationAccuracy(tx, organizationId, redactedByRole),
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async getPilotMetrics(request: ApiRequest) {
    const scope = this.store.scoped(request);
    const restrictFinance = !permits(request.scope!.role, 'finance-read');

    const [decisions, closures] = await Promise.all([
      this.store.db.pilotDecisionRecord.findMany({
        where: scope,
        orderBy: [{ createdAt: 'desc' }],
        take: 500,
      }),
      this.currentClosures(request),
    ]);
    const reconciledCount=closures.size;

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
    const approvedOrganizations = (process.env.PILOT_FIELD_EVIDENCE_APPROVED_ORGS ?? '').split(',')
      .map(value => value.trim().toLowerCase());
    const hasRealCustomerData = this.config?.nodeEnv === 'production'
      && approvedOrganizations.includes(scope.organizationId.toLowerCase())
      && (decisions.length > 0 || reconciledCount > 0);

    const targetStatus = (met: boolean, started: boolean) =>
      !hasRealCustomerData ? 'NOT_ACHIEVED_NO_REAL_DATA' : met ? 'MET' : started ? 'IN_PROGRESS' : 'NOT_ACHIEVED_NO_REAL_DATA';

    return pilotMetricsSummarySchema.parse({
      measured: {
        independentDecisionMakers,
        totalDecisions: decisions.length,
        comparableDecisions: restrictFinance ? 0 : comparableDecisions,
        verifiableActualExpenseTrips: restrictFinance ? 0 : reconciledCount,
        verifiableCostCoveragePct: restrictFinance ? 0 : avgCoveragePct,
        falsePositiveCount: restrictFinance ? 0 : falsePositiveCount,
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
          currentValue: restrictFinance ? 'VIEWER_REDACTED' : `${comparableDecisions} / 10`,
          status: targetStatus(!restrictFinance && comparableDecisions >= 10, !restrictFinance && comparableDecisions > 0),
        },
        {
          key: 'ACTUAL_EXPENSE_RECORDS',
          targetLabel: 'En az 5 doğrulanabilir gerçekleşen gider kaydı',
          currentValue: restrictFinance ? 'VIEWER_REDACTED' : `${reconciledCount} / 5`,
          status: targetStatus(!restrictFinance && reconciledCount >= 5, !restrictFinance && reconciledCount > 0),
        },
        {
          key: 'COST_COVERAGE',
          targetLabel: 'En az %70 doğrulanabilir maliyet kapsamı',
          currentValue: restrictFinance ? 'VIEWER_REDACTED' : `%${avgCoveragePct}`,
          status: targetStatus(!restrictFinance && decisions.length > 0 && avgCoveragePct >= 70, !restrictFinance && decisions.length > 0),
        },
        {
          key: 'ZERO_FALSE_POSITIVES',
          targetLabel: 'Doğrulanabilir örneklerde sıfır yanlış olumlu öneri',
          currentValue: restrictFinance ? 'VIEWER_REDACTED' : `${falsePositiveCount} bulgu`,
          status: !hasRealCustomerData || restrictFinance || reconciledCount === 0
            ? 'NOT_ACHIEVED_NO_REAL_DATA'
            : 'IN_PROGRESS',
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

    return pilotSecurityReadinessSchema.parse({
      economicPhaseReady: true,
      operationalDocumentsReady: false,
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
          status: scannerMode === 'CLAMAV_LOCAL' || scannerMode === 'CLAMAV_DAEMON' ? 'PARTIAL' : 'BLOCKED',
          detail:
            scannerMode === 'CLAMAV_DAEMON'
              ? 'Kalıcı ClamAV daemon (clamd) yapılandırıldı. Yayın öncesi imza güncelliği ve karantina tatbikatı doğrulanmalıdır.'
              : scannerMode === 'CLAMAV_LOCAL'
                ? 'Yerel ClamAV yapılandırıldı. Yayın öncesi motor, imza güncelliği ve karantina tatbikatı doğrulanmalıdır.'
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

  @Get('calibration/accuracy')
  @OrganizationAccess('finance-read')
  @Contract({ ...scoped, result: calibrationAccuracySummarySchema })
  calibrationAccuracy(@Req() request: ApiRequest) {
    return this.service.getCalibrationAccuracy(request);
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

function calibrationMeta(row:CpieCalibrationProposal){
  return row.snapshotDetails as {vehicleId?:string|null; samples?:{closureId:string;view:unknown;rawBaseline?:unknown}[];rollback?:{actorId:string;at:string;reason:string}};
}
function proposalView(row:CpieCalibrationProposal,active=false){
  const {vehicleId,rollback}=calibrationMeta(row);
  return cpieCalibrationProposalViewSchema.parse({...row,vehicleId:vehicleId??null,rollback,active,
    status:rollback?'ROLLED_BACK':row.status,proposedValue:row.proposedValue.toString(),
    createdAt:row.createdAt.toISOString(),reviewedAt:row.reviewedAt?.toISOString()??null});
}
