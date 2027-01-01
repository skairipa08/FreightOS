import { createHash } from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  calculationAnalysisResultSchema,
  calculationResult,
  financeCurrency,
  storedTripSnapshotSchema,
  type AppliedCalibration,
  type CalculationAnalyzeInput,
  type CalculationInput,
  type CostInput,
  type Source,
} from '@freightos/contracts';
import { Prisma, type FinancialEstimate } from '@prisma/client';
import { AuditLogs } from './audit-logs';
import { permits } from './authorization';
import { resolveActiveCalibrations, type ResolvedVehicleCalibrations } from './calibration-resolver';
import {
  analyzeTripSensitivity,
  auditTripMetrics,
  calculateTrip,
  CalculationError,
  convert,
  decimal,
  engineVersion,
  evaluateDecisionIntelligence,
  evaluateRiskAdjustedProfitability,
  validSource,
  type EngineInput,
} from './cpie';
import { catalogProvenance, showCatalog } from './catalog';
import { catalogSelection, confirmed, findCatalogCurve, variantTechnical } from './catalog-selection';
import { allocateFixed, requiredCosts } from './finance-cost-policy';
import { resolveProfile, showProfile } from './finance-profiles';
import type { ApiRequest } from './http';
import { operationConflict, OperationsStore } from './operations-store';

export const manualSource = { label: 'MANUAL_INPUT', evidence: 'C' } satisfies Source;
const moneyLimit = decimal('99999999999999');
export function json(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

export function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value !== null && typeof value === 'object') {
    return '{' + Object.entries(value).filter(([, item]) => item !== undefined).sort(([a], [b]) => a.localeCompare(b, 'en'))
      .map(([key, item]) => JSON.stringify(key) + ':' + canonical(item)).join(',') + '}';
  }
  return JSON.stringify(value) ?? '';
}

export function showEstimate(record: FinancialEstimate, includeSnapshot = true) {
  const snapshot = record.snapshot as Record<string, unknown>;
  return {
    id: record.id, title: (record.input as { title: string }).title, freightId: record.freightId, tripId: record.tripId,
    createdAt: record.createdAt.toISOString(), result: calculationResult.parse(record.result),
    snapshot: includeSnapshot ? snapshot : { profiles: snapshot.profiles, input: record.input, revenueSource: snapshot.revenueSource },
  };
}

@Injectable()
export class FinanceEstimates {
  constructor(private readonly store: OperationsStore, private readonly audit: AuditLogs) {}

  async list(request: ApiRequest, filter: { freightId?: string; tripId?: string }) {
    const includeSnapshot = permits(request.scope!.role, 'finance-read');
    const rows = await this.store.db.financialEstimate.findMany({
      where: { ...this.store.scoped(request), ...filter, ...(includeSnapshot ? {} : { actorId: request.scope!.userId }) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 50,
    });
    return rows.map(row => showEstimate(row, includeSnapshot));
  }

  async get(request: ApiRequest, id: string) {
    const includeSnapshot = permits(request.scope!.role, 'finance-read');
    const row = await this.store.db.financialEstimate.findFirst({
      where: { ...this.store.scoped(request), id, ...(includeSnapshot ? {} : { actorId: request.scope!.userId }) },
    });
    if (!row) throw new NotFoundException();
    return showEstimate(row, includeSnapshot);
  }

  preview(request: ApiRequest, input: CalculationInput) {
    return this.store.write(request, 'finance-estimate', async (tx, organizationId) =>
      (await this.compute(tx, organizationId, input)).result);
  }

  analyze(request: ApiRequest, input: CalculationAnalyzeInput) {
    const canViewFinance = permits(request.scope!.role, 'finance-estimate');
    const { sensitivityOptions, riskWeights, applyCalibration = true, ...calcInput } = input;
    return this.store.write(request, 'finance-estimate', async (tx, organizationId) => {
      const computed = await this.compute(tx, organizationId, calcInput, undefined, { applyCalibration });
      if (!canViewFinance) {
        return calculationAnalysisResultSchema.parse({
          result: computed.result,
          decisionIntelligence: null,
          sensitivity: null,
          riskAdjusted: null,
          appliedCalibrations: [],
          redactedByRole: true,
          isHypothetical: true,
          realizedSavingsAllowed: false,
        });
      }
      let sensitivity;
      let riskAdjusted;
      try {
        sensitivity = analyzeTripSensitivity(computed.engineInput, sensitivityOptions);
        riskAdjusted = evaluateRiskAdjustedProfitability({
          bestCase: sensitivity.bestCase,
          baseCase: sensitivity.baseCase,
          worstCase: sensitivity.worstCase,
          weights: riskWeights,
          evidence: computed.result.evidence,
        });
      } catch (error) {
        if (error instanceof CalculationError) {
          operationConflict(error.code, 'Hesap girdilerini ve olası çift giderleri kontrol edin.');
        }
        if (error instanceof Error && error.message === 'INVALID_RISK_WEIGHTS') {
          operationConflict('INVALID_RISK_WEIGHTS', 'Senaryo risk ağırlıklarının toplamı 1.000000 olmalıdır.');
        }
        throw error;
      }
      return calculationAnalysisResultSchema.parse({
        result: computed.result,
        decisionIntelligence: computed.result.decisionIntelligence ?? null,
        sensitivity,
        riskAdjusted,
        appliedCalibrations: computed.appliedCalibrations,
        redactedByRole: false,
        isHypothetical: true,
        realizedSavingsAllowed: false,
      });
    });
  }

  compare(request: ApiRequest, scenarios: CalculationInput[]) {
    const [first] = scenarios;
    if (!scenarios.every(item => item.tripId === first.tripId && item.freightId === first.freightId && item.currency === first.currency)) {
      operationConflict('SCENARIO_SCOPE', 'Senaryolar aynı sefer veya yük ve para birimini kullanmalı.');
    }
    return this.store.write(request, 'finance-estimate', async (tx, organizationId) => {
      const results = [];
      for (const scenario of scenarios) {
        const { result } = await this.compute(tx, organizationId, scenario);
        results.push({ title: scenario.title, result });
      }
      return results;
    });
  }

  async save(request: ApiRequest, input: CalculationInput) {
    const id = input.id;
    if (!id) throw new BadRequestException({ fields: ['id'] });
    const actorId = request.scope!.userId;
    const includeSnapshot = permits(request.scope!.role, 'finance-read');
    try {
      return await this.store.write(request, 'finance-estimate', async (tx, organizationId) => {
        const old = await tx.financialEstimate.findFirst({ where: { id, organizationId, actorId } });
        if (old) {
          if (canonical(old.input) !== canonical(input)) operationConflict('FINANCE_DUPLICATE', 'Kayıt anahtarı farklı bir işlemde kullanıldı.');
          return showEstimate(old, includeSnapshot);
        }
        const { result, snapshot, freightId, tripId } = await this.compute(tx, organizationId, input);
        if (!freightId) throw new NotFoundException();
        const row = await tx.financialEstimate.create({ data: {
          id, organizationId, actorId, freightId, tripId, engineVersion,
          currency: result.currency, revenue: result.revenue, knownCost: result.knownCost, totalCost: result.totalCost, profit: result.profit,
          input: json(input), snapshot: json(snapshot), result: json(result),
          lines: { create: result.lines.map((line, position) => ({ position, category: line.category, amount: line.amount, details: json(line) })) },
        } });
        await this.audit.record(request, 'FINANCE_ESTIMATE_CREATED', { resourceId: id }, tx);
        return showEstimate(row, includeSnapshot);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        operationConflict('FINANCE_DUPLICATE', 'Kayıt anahtarı farklı bir işlemde kullanıldı.');
      }
      throw error;
    }
  }

  calculateForListing(tx: Prisma.TransactionClient, organizationId: string, input: CalculationInput, listing: {
    weightKg: number; originCountry: string; destinationCountry: string; price: string | null; currency: string;
  }) {
    return this.compute(tx, organizationId, input, listing);
  }

  private async compute(
    tx: Prisma.TransactionClient,
    organizationId: string,
    input: CalculationInput,
    listing?: {
      weightKg: number; originCountry: string; destinationCountry: string; price: string | null; currency: string;
    },
    options?: { applyCalibration?: boolean },
  ) {
    const applyCalibration = options?.applyCalibration ?? true;
    const trip = input.tripId ? await tx.trip.findFirst({ where: { id: input.tripId, organizationId } }) : null;
    if (input.tripId && !trip) throw new NotFoundException();
    const freightId = trip?.freightId ?? input.freightId;
    if ((!listing && !freightId) || (trip && input.freightId && input.freightId !== trip.freightId)) throw new NotFoundException();
    const freight = freightId ? await tx.freightListing.findFirst({ where: { id: freightId, organizationId } }) : null;
    if (!listing && (!freight || (!trip && freight.archivedAt))) throw new NotFoundException();
    // A single aggregate payload cannot stand in for per-leg occupancy.
    if(trip && await tx.sharedPlan.findUnique({where:{tripId:trip.id}}))
      operationConflict('MANIFEST_COST_REQUIRED','Paylaşımlı seferi durak bazında değerlendirin.');
    const captured = trip ? storedTripSnapshotSchema.parse(trip.snapshot) : null;
    const vehicleId = trip?.vehicleId ?? input.vehicleId;
    const trailerId = trip ? (trip.trailerId ?? undefined) : input.trailerId;
    const driverId = trip?.driverId ?? input.driverId;
    if (!vehicleId || (trip && [input.vehicleId && input.vehicleId !== vehicleId, input.trailerId && input.trailerId !== trailerId,
      input.driverId && input.driverId !== driverId].some(Boolean))) throw new NotFoundException();
    const catalogLink = { catalogVariant: { include: catalogProvenance } } as const;
    const [vehicle, trailer, driver, companyProfile, vehicleProfile, trailerProfile, driverProfile, curveProfile, emptyProfile, activeCalibrations] = await Promise.all([
      tx.vehicle.findFirst({ where: { id: vehicleId, organizationId }, include: catalogLink }),
      trailerId ? tx.vehicle.findFirst({ where: { id: trailerId, organizationId }, include: catalogLink }) : null,
      driverId ? tx.driver.findFirst({ where: { id: driverId, organizationId } }) : null,
      resolveProfile(tx, { organizationId, day: input.date, kind: 'COMPANY', id: input.companyProfileId }),
      resolveProfile(tx, { organizationId, day: input.date, kind: 'VEHICLE', id: input.vehicleProfileId, vehicleId }),
      resolveProfile(tx, { organizationId, day: input.date, kind: 'VEHICLE', id: input.trailerProfileId, vehicleId: trailerId }),
      resolveProfile(tx, { organizationId, day: input.date, kind: 'DRIVER', id: input.driverProfileId, driverId }),
      resolveProfile(tx, { organizationId, day: input.date, kind: 'CONSUMPTION', id: input.curveProfileId, vehicleId }),
      input.emptyCurveProfileId ? resolveProfile(tx, { organizationId, day: input.date, kind: 'CONSUMPTION', id: input.emptyCurveProfileId, vehicleId }) : null,
      applyCalibration ? resolveActiveCalibrations(tx, organizationId, vehicleId) : Promise.resolve({ applied: [], byScope: {} } as ResolvedVehicleCalibrations),
    ]);
    if (!vehicle || (trailerId && !trailer) || (driverId && !driver) || (!trip && [vehicle, trailer, driver].some(item => item?.archivedAt))) throw new NotFoundException();
    if (vehicle.type === 'TRAILER' || (trailer && (trailer.type !== 'TRAILER' || vehicle.type !== 'TRACTOR'))) {
      operationConflict('VEHICLE_COMBINATION', 'Motorlu araç ve treyler seçimini kontrol edin.');
    }
    const configuration = vehicle.type === 'TRACTOR' ? (trailer ? 'TRACTOR_TRAILER' : 'TRACTOR_SOLO') : vehicle.type;
    const emptyConfiguration = input.emptyConfiguration === 'TRACTOR_SOLO' && configuration === 'TRACTOR_TRAILER'
      ? 'TRACTOR_SOLO' : configuration;
    const weightKg = captured?.weightKg ?? listing?.weightKg ?? freight!.weightKg;
    if ([vehicle.payloadKg, trailer?.payloadKg].some(capacity => capacity != null && capacity < weightKg)) {
      operationConflict('PAYLOAD_EXCEEDED', 'Kayıtlı taşıma kapasitesi yük ağırlığından düşük.');
    }
    const agreed = captured ? captured.agreedFreight : listing ? (listing.price === null ? undefined :
      { amount: listing.price, currency: listing.currency, distanceKm: null })
      : { amount: freight!.rateAmount.toFixed(2), currency: freight!.currency, distanceKm: freight!.distanceKm };
    const sourceCurrency = financeCurrency.safeParse(agreed?.currency);
    const convertedRevenue = agreed && sourceCurrency.success
      ? convert(decimal(agreed.amount), sourceCurrency.data, input.currency, input.date, input.exchange) : null;
    const revenue = input.revenue ?? convertedRevenue?.value.toFixed(2);
    if (revenue === undefined) operationConflict('REVENUE_MISSING', 'Navlun veya geçerli kur girin.');

    const company = companyProfile?.data.kind === 'COMPANY' ? companyProfile.data.configuration : undefined;
    const motor = vehicleProfile?.data.kind === 'VEHICLE' ? vehicleProfile.data.configuration : undefined;
    const attachment = trailerProfile?.data.kind === 'VEHICLE' ? trailerProfile.data.configuration : undefined;
    const operator = driverProfile?.data.kind === 'DRIVER' ? driverProfile.data.configuration : undefined;
    const motorCatalog = vehicle.catalogVariant ? showCatalog(vehicle.catalogVariant) : null;
    const trailerCatalog = trailer?.catalogVariant ? showCatalog(trailer.catalogVariant) : null;
    const motorSpec = variantTechnical(motorCatalog);
    const trailerSpec = variantTechnical(trailerCatalog);
    const motorConfirmed = confirmed(vehicle.registeredTechnical);
    const trailerConfirmed = confirmed(trailer?.registeredTechnical);
    const energy = motorConfirmed?.energy ?? motorSpec?.engine?.energy ?? motor?.energy;
    const combinationCurb = motorConfirmed?.curbKg && (!trailer || trailerConfirmed?.curbKg)
      ? decimal(motorConfirmed.curbKg).add(trailerConfirmed?.curbKg ?? 0) : null;
    const loadedGross = input.loadedGrossKg ?? combinationCurb?.add(weightKg).toString();
    const emptyGross = input.emptyGrossKg ?? (emptyConfiguration === 'TRACTOR_SOLO' ? motorConfirmed?.curbKg?.toString() : combinationCurb?.toString());
    const maxGross = trailer ? motorConfirmed?.maxCombinationKg ?? motorSpec?.technical?.maxCombinationKg
      : motorConfirmed?.maxGrossKg ?? motorSpec?.technical?.maxGrossKg;
    if ((loadedGross !== undefined && (decimal(loadedGross).lte(weightKg) || (maxGross && decimal(loadedGross).gt(maxGross))))
      || (loadedGross !== undefined && emptyGross !== undefined && emptyConfiguration === configuration && !decimal(emptyGross).add(weightKg).eq(loadedGross))) {
      operationConflict('GROSS_WEIGHT_CONFLICT', 'Boş ağırlık, yük ve teknik azami ağırlığı kontrol edin.');
    }
    const rawPrivate = curveProfile?.data.kind === 'CONSUMPTION' ? curveProfile.data.configuration : undefined;
    const privateCurve = !motorConfirmed?.space?.powertrain && rawPrivate && rawPrivate.configuration === configuration && (!energy || energy === rawPrivate.energy)
      && validSource(rawPrivate.source, input.date) ? rawPrivate : undefined;
    const catalogCurve = motorConfirmed?.space?.powertrain || privateCurve || input.curveProfileId ? null : await findCatalogCurve(tx, input.catalogCurveId, input.exampleP02, {
      day: input.date, mission: input.mission, energy, configuration, gross: loadedGross, emptyGross: combinationCurb?.toString()
        ?? (loadedGross ? decimal(loadedGross).sub(weightKg).toString() : emptyGross),
      variantKey: motorSpec?.key, axle: motorConfirmed?.axleConfiguration ?? motorSpec?.technical?.axleConfiguration,
      trailer: trailerConfirmed?.trailerKind ?? trailerSpec?.trailerKind,
    });
    const curve = privateCurve ?? catalogCurve?.curve;
    const soloCurve = emptyProfile?.data.kind === 'CONSUMPTION' && (!energy || energy === emptyProfile.data.configuration.energy)
      ? emptyProfile.data.configuration : undefined;
    const distance = decimal(input.loadedKm).add(input.emptyKm);
    const hours = decimal(input.driveHours).add(input.waitHours);
    const lines = [...input.lines];
    const derive = (category: CostInput['category'], quantity: string, unit: string, unitPrice: string | undefined,
      policy: { source: Source; currency: CalculationInput['currency'] } | undefined) => {
      if (unitPrice === undefined || !policy || lines.some(item => item.category === category)) return;
      lines.push({ category, quantity, unit, unitPrice, source: policy.source, currency: policy.currency, status: 'ESTIMATED' });
    };
    derive('MAINT', distance.toFixed(6), 'km', motor?.maintenancePerKm ?? company?.maintenancePerKm,
      motor?.maintenancePerKm !== undefined ? motor : company);
    derive('TYRE', distance.toFixed(6), 'km', motor?.tyresPerKm ?? company?.tyresPerKm, motor?.tyresPerKm !== undefined ? motor : company);
    if (operator?.perDay !== undefined) derive('DRIVER', input.vehicleDays, 'day', operator.perDay, operator);
    else derive('DRIVER', hours.toFixed(6), 'h', operator?.perHour ?? company?.driverPerHour, operator?.perHour !== undefined ? operator : company);
    derive('ALLOWANCE', input.vehicleDays, 'day', operator?.allowancePerDay ?? company?.allowancePerDay,
      operator?.allowancePerDay !== undefined ? operator : company);
    const companyAllocation = company?.fixedAllocation === 'DAY'
      ? { basis: 'ASSET_DAY' as const, annualUnits: company.annualDays ?? '0' }
      : { basis: 'COMPANY_KM' as const, annualUnits: company?.annualKm ?? '0' };
    const days = decimal(input.vehicleDays);
    const addFixed = (category: CostInput['category'], annual: Prisma.Decimal, policy: { source: Source; currency: CalculationInput['currency'] },
      allocation: Parameters<typeof allocateFixed>[1] | undefined) => {
      if (lines.some(item => item.category === category)) return;
      const applied = allocation && allocateFixed(annual, allocation, distance, days);
      if (!applied) lines.push({ category, status: 'MISSING', reason: 'ALLOCATION_MISSING' });
      else derive(category, '1', 'trip', applied.amount.toFixed(6), policy);
    };
    for (const fixed of company?.fixed ?? []) {
      addFixed(fixed.category, decimal(fixed.amount).mul(fixed.period === 'MONTH' ? 12 : 1), company!, fixed.allocation ?? companyAllocation);
    }
    for (const [profile, isTrailer] of [[motor, false], [attachment, true]] as const) {
      if (!profile) continue;
      if (profile.leasePerMonth !== undefined) addFixed(isTrailer ? 'TRAILER_LEASE' : 'TRACTOR_LEASE', decimal(profile.leasePerMonth).mul(12), profile, profile.allocation);
      if (profile.purchase !== undefined && profile.lifeYears !== undefined) addFixed(isTrailer ? 'TRAILER_DEPRECIATION' : 'TRACTOR_DEPRECIATION',
        decimal(profile.purchase).sub(profile.residual ?? '0').div(profile.lifeYears), profile, profile.allocation);
    }
    if (motor?.insurancePerYear !== undefined || attachment?.insurancePerYear !== undefined) {
      const insurance = [motor, attachment].flatMap(profile => {
        if (profile?.insurancePerYear === undefined) return [];
        const amount = profile.allocation && allocateFixed(decimal(profile.insurancePerYear), profile.allocation, distance, days);
        return [{ profile, amount }];
      });
      if (!input.lines.some(row => row.category === 'INSURANCE')) {
        const amounts = insurance.map(({ profile, amount }) => amount &&
          convert(amount.amount, profile.currency, input.currency, input.date, input.exchange));
        const existing = lines.findIndex(row => row.category === 'INSURANCE');
        if (existing >= 0) lines.splice(existing, 1, { category: 'INSURANCE', status: 'MISSING', reason: 'ASSET_INSURANCE_OVERLAP' });
        else if (amounts.some(amount => !amount)) lines.push({ category: 'INSURANCE', status: 'MISSING', reason: 'ALLOCATION_MISSING' });
        else derive('INSURANCE', '1', 'trip', amounts.reduce((sum, amount) => sum.add(amount!.value), decimal()).toFixed(6),
          { currency: input.currency, source: insurance.find(row => row.profile.source.evidence !== 'A')?.profile.source ?? insurance[0].profile.source });
      }
    }
    const adBlueRatio = motor?.adBlueRatio ?? company?.adBlueRatio;
    const adBlue = energy !== 'ELECTRIC' && adBlueRatio !== undefined && company?.adBluePrice !== undefined && !lines.some(item => item.category === 'ADBLUE')
      ? { ratio: adBlueRatio, price: company.adBluePrice, currency: company.currency, source: company.source } : undefined;
    const route = captured ?? listing ?? freight!;
    const usesReefer = motorConfirmed?.space?.body==='REEFER' || (trailerConfirmed?.trailerKind ?? trailerSpec?.trailerKind) === 'REEFER';
    requiredCosts(usesReefer ? { ...input, costContext: { scope: 'FULL', ...input.costContext, refrigerated: true } } : input,
      configuration, route.originCountry !== route.destinationCountry, lines);

    const appliedCalibrations: AppliedCalibration[] = [];
    const calibrationScaledTollCategories: string[] = [];
    const tollCats = new Set(['TOLL', 'BRIDGE_TUNNEL', 'FERRY_RAIL']);
    const manualTollCategories = new Set(
      input.lines
        .filter(l => tollCats.has(l.category) && l.status !== 'NOT_APPLICABLE' && l.status !== 'MISSING')
        .map(l => l.category),
    );
    const activeTollCal = activeCalibrations.byScope.TOLL_FACTOR;
    if (activeTollCal) {
      let tollApplied = false;
      for (let i = 0; i < lines.length; i += 1) {
        const l = lines[i];
        if (
          tollCats.has(l.category)
          && !manualTollCategories.has(l.category)
          && l.status === 'ESTIMATED'
          && l.unitPrice !== undefined
          && l.source?.evidence !== 'A'
        ) {
          lines[i] = { ...l, unitPrice: decimal(l.unitPrice).mul(activeTollCal.value).toFixed(6) };
          calibrationScaledTollCategories.push(l.category);
          tollApplied = true;
        }
      }
      if (tollApplied) {
        appliedCalibrations.push(activeTollCal);
      }
    }

    const activeConsumptionCal = activeCalibrations.byScope.CONSUMPTION_MULTIPLIER;
    const effectiveConsumptionMultiplier =
      input.consumptionMultiplier === undefined && curve && activeConsumptionCal
        ? activeConsumptionCal.value
        : input.consumptionMultiplier;
    if (input.consumptionMultiplier === undefined && curve && activeConsumptionCal) {
      appliedCalibrations.push(activeConsumptionCal);
    }

    const engineInput: EngineInput = {
      ...input,
      revenue,
      payloadKg: String(weightKg),
      configuration,
      loadedGrossKg: loadedGross,
      emptyGrossKg: emptyGross,
      curve,
      emptyCurve: soloCurve,
      emptyConfiguration,
      consumptionMultiplier: effectiveConsumptionMultiplier,
      fuelPrice: input.fuelPrice ?? company?.fuelPrice,
      fuelPriceCurrency: input.fuelPrice !== undefined ? input.currency : company?.currency,
      fuelSource: input.electricityPrice !== undefined && energy === 'ELECTRIC' || input.fuelPrice !== undefined ? manualSource : company?.source,
      commission: input.commission ?? company?.commission,
      commissionSource: input.commission !== undefined ? manualSource : company?.source,
      targetMargin: input.targetMargin ?? company?.targetMargin,
      adBlue,
      lines,
      variableOnly: input.costContext?.scope === 'VARIABLE',
    };

    let result;
    try {
      result = calculateTrip(engineInput);
    } catch (error) {
      if (error instanceof CalculationError) operationConflict(error.code, 'Hesap girdilerini ve olası çift giderleri kontrol edin.');
      throw error;
    }
    if ([result.knownCost, result.revenue, ...result.lines.map(row => row.amount ?? '0')].some(value => decimal(value).gt(moneyLimit))) {
      operationConflict('FINANCE_RANGE', 'Hesap izin verilen tutar sınırını aşıyor.');
    }
    const profiles = [companyProfile, vehicleProfile, trailerProfile, driverProfile, curveProfile, emptyProfile].flatMap(item => item ? [showProfile(item.row, false)] : []);
    const operations = trip ? auditTripMetrics(trip) : null;
    if (operations) result.explanations.push(...operations.warnings);
    const unavailable = motorConfirmed?.space?.powertrain || energy && energy !== 'DIESEL' && !(energy === 'ELECTRIC' && curve?.energy === 'ELECTRIC' && input.electricityPrice !== undefined) ? 'ENERGY_UNSUPPORTED'
      : input.catalogCurveId || input.exampleP02 || input.curveProfileId ? 'PROFILE_INCOMPATIBLE' : 'CURVE_MISSING';
    if (unavailable === 'ENERGY_UNSUPPORTED') result.explanations.push(unavailable);
    result.curveSelection = catalogCurve ? catalogSelection(catalogCurve, motorCatalog) : {
      name: privateCurve ? curveProfile!.row.name : null, revision: privateCurve ? String(curveProfile!.row.version) : null,
      sourceVersion: null, catalogVersion: motorCatalog?.source.version ?? null, catalogVariantName: motorSpec?.name ?? null,
      evidence: privateCurve?.source.evidence ?? null, reason: privateCurve ? 'PRIVATE_CURVE_MATCHED' : unavailable,
      assumptions: privateCurve ? [privateCurve.configuration, privateCurve.basis] : [],
    };
    if (agreed) result.inheritedRevenue = { amount: agreed.amount, currency: agreed.currency };
    result.decisionIntelligence = evaluateDecisionIntelligence({ input: engineInput, result });
    if (appliedCalibrations.length > 0) {
      result.appliedCalibrations = appliedCalibrations;
    }
    return { result, engineInput, appliedCalibrations, freightId, tripId: trip?.id ?? null, snapshot: {
      input, weightKg, vehicleId, trailerId, driverId, configuration, operations, profiles,
      appliedCalibrations,
      calibrationScaledTollCategories,
      route: { originCountry: route.originCountry, destinationCountry: route.destinationCountry,
        originCity: captured?.originCity ?? freight?.originCity, destinationCity: captured?.destinationCity ?? freight?.destinationCity,
        loadedKm: input.loadedKm, emptyKm: input.emptyKm, freightVersion: freight?.version,
        tripVersion: trip?.version, source: 'QUOTE_INPUT', label:input.routeLabel },
      versions: { engineVersion, rates: createHash('sha256').update(canonical(json({ profiles, lines:result.lines, exchange:input.exchange, commission:input.commission, convertedRevenue, fuelPrice:input.fuelPrice, electricityPrice:input.electricityPrice, appliedCalibrations }))).digest('hex') },
      policy: { company, motor, attachment, operator, curve, soloCurve, coverageVersion: '06.5' },
      catalog: { motor: motorCatalog, trailer: trailerCatalog, consumption: catalogCurve?.item, loadedGross, emptyGross, emptyConfiguration },
      lines, revenueSource: input.revenue !== undefined ? manualSource
        : { label: trip ? 'TRIP_SNAPSHOT' : listing ? 'MARKETPLACE_LISTING' : 'FREIGHT_RECORD', agreed, exchange: convertedRevenue?.exchange },
      taxBasis: company?.taxBasis ?? 'NET',
    } };
  }
}
