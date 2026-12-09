import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { calculationResult, financeCurrency, storedTripSnapshotSchema, type CalculationInput, type CostInput, type Source } from '@freightos/contracts';
import { Prisma, type FinancialEstimate } from '@prisma/client';
import { AuditLogs } from './audit-logs';
import { permits } from './authorization';
import { auditTripMetrics, calculateTrip, CalculationError, convert, decimal, engineVersion, syntheticP02 } from './cpie';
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

  private async compute(tx: Prisma.TransactionClient, organizationId: string, input: CalculationInput) {
    const trip = input.tripId ? await tx.trip.findFirst({ where: { id: input.tripId, organizationId } }) : null;
    if (input.tripId && !trip) throw new NotFoundException();
    const freightId = trip?.freightId ?? input.freightId;
    if (!freightId || (trip && input.freightId && input.freightId !== trip.freightId)) throw new NotFoundException();
    const freight = await tx.freightListing.findFirst({ where: { id: freightId, organizationId } });
    if (!freight || (!trip && freight.archivedAt)) throw new NotFoundException();
    const captured = trip ? storedTripSnapshotSchema.parse(trip.snapshot) : null;
    const vehicleId = trip?.vehicleId ?? input.vehicleId;
    const trailerId = trip ? (trip.trailerId ?? undefined) : input.trailerId;
    const driverId = trip?.driverId ?? input.driverId;
    if (!vehicleId || (trip && [input.vehicleId && input.vehicleId !== vehicleId, input.trailerId && input.trailerId !== trailerId,
      input.driverId && input.driverId !== driverId].some(Boolean))) throw new NotFoundException();
    const [vehicle, trailer, driver, companyProfile, vehicleProfile, trailerProfile, driverProfile, curveProfile] = await Promise.all([
      tx.vehicle.findFirst({ where: { id: vehicleId, organizationId } }),
      trailerId ? tx.vehicle.findFirst({ where: { id: trailerId, organizationId } }) : null,
      driverId ? tx.driver.findFirst({ where: { id: driverId, organizationId } }) : null,
      resolveProfile(tx, { organizationId, day: input.date, kind: 'COMPANY', id: input.companyProfileId }),
      resolveProfile(tx, { organizationId, day: input.date, kind: 'VEHICLE', id: input.vehicleProfileId, vehicleId }),
      resolveProfile(tx, { organizationId, day: input.date, kind: 'VEHICLE', id: input.trailerProfileId, vehicleId: trailerId }),
      resolveProfile(tx, { organizationId, day: input.date, kind: 'DRIVER', id: input.driverProfileId, driverId }),
      input.exampleP02 ? null : resolveProfile(tx, { organizationId, day: input.date, kind: 'CONSUMPTION', id: input.curveProfileId, vehicleId }),
    ]);
    if (!vehicle || (trailerId && !trailer) || (driverId && !driver) || (!trip && [vehicle, trailer, driver].some(item => item?.archivedAt))) throw new NotFoundException();
    if (vehicle.type === 'TRAILER' || (trailer && (trailer.type !== 'TRAILER' || vehicle.type !== 'TRACTOR'))) {
      operationConflict('VEHICLE_COMBINATION', 'Motorlu araç ve treyler seçimini kontrol edin.');
    }
    const configuration = vehicle.type === 'TRACTOR' ? (trailer ? 'TRACTOR_TRAILER' : 'TRACTOR_SOLO') : vehicle.type;
    const weightKg = captured?.weightKg ?? freight.weightKg;
    if ([vehicle.payloadKg, trailer?.payloadKg].some(capacity => capacity != null && capacity < weightKg)) {
      operationConflict('PAYLOAD_EXCEEDED', 'Kayıtlı taşıma kapasitesi yük ağırlığından düşük.');
    }
    const agreed = captured ? captured.agreedFreight : { amount: freight.rateAmount.toFixed(2), currency: freight.currency, distanceKm: freight.distanceKm };
    const sourceCurrency = financeCurrency.safeParse(agreed?.currency);
    const convertedRevenue = agreed && sourceCurrency.success
      ? convert(decimal(agreed.amount), sourceCurrency.data, input.currency, input.date, input.exchange) : null;
    const revenue = input.revenue ?? convertedRevenue?.value.toFixed(2);
    if (revenue === undefined) operationConflict('REVENUE_MISSING', 'Navlun veya geçerli kur girin.');

    const company = companyProfile?.data.kind === 'COMPANY' ? companyProfile.data.configuration : undefined;
    const motor = vehicleProfile?.data.kind === 'VEHICLE' ? vehicleProfile.data.configuration : undefined;
    const attachment = trailerProfile?.data.kind === 'VEHICLE' ? trailerProfile.data.configuration : undefined;
    const operator = driverProfile?.data.kind === 'DRIVER' ? driverProfile.data.configuration : undefined;
    const curve = input.exampleP02 ? syntheticP02 : curveProfile?.data.kind === 'CONSUMPTION' ? curveProfile.data.configuration : undefined;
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
    const fixedBasis = company?.fixedAllocation === 'DAY' ? decimal(company?.annualDays) : decimal(company?.annualKm);
    const fixedQuantity = company?.fixedAllocation === 'DAY' ? decimal(input.vehicleDays) : distance;
    const addFixed = (category: CostInput['category'], annual: Prisma.Decimal, policy: { source: Source; currency: CalculationInput['currency'] }) => {
      if (lines.some(item => item.category === category)) return;
      if (fixedBasis.lte(0)) lines.push({ category, status: 'MISSING', reason: 'ALLOCATION_MISSING' });
      else derive(category, fixedQuantity.toFixed(6), company?.fixedAllocation === 'DAY' ? 'day' : 'km', annual.div(fixedBasis).toFixed(6), policy);
    };
    for (const fixed of company?.fixed ?? []) addFixed(fixed.category, decimal(fixed.amount).mul(fixed.period === 'MONTH' ? 12 : 1), company!);
    for (const [profile, isTrailer] of [[motor, false], [attachment, true]] as const) {
      if (!profile) continue;
      if (profile.leasePerMonth !== undefined) addFixed(isTrailer ? 'TRAILER_LEASE' : 'TRACTOR_LEASE', decimal(profile.leasePerMonth).mul(12), profile);
      if (profile.purchase !== undefined && profile.lifeYears !== undefined) addFixed(isTrailer ? 'TRAILER_DEPRECIATION' : 'TRACTOR_DEPRECIATION',
        decimal(profile.purchase).sub(profile.residual ?? '0').div(profile.lifeYears), profile);
    }
    if (motor?.insurancePerYear !== undefined || attachment?.insurancePerYear !== undefined) {
      const insurance = [motor, attachment].filter(profile => profile?.insurancePerYear !== undefined);
      const currencies = new Set(insurance.map(item => item!.currency));
      if (currencies.size > 1 && !lines.some(row => row.category === 'INSURANCE')) lines.push({ category: 'INSURANCE', status: 'MISSING', reason: 'ASSET_FX_REQUIRED' });
      else if (insurance[0]) addFixed('INSURANCE', insurance.reduce((sum, item) => sum.add(item!.insurancePerYear!), decimal()), insurance[0]);
    }
    const adBlueRatio = motor?.adBlueRatio ?? company?.adBlueRatio;
    const adBlue = adBlueRatio !== undefined && company?.adBluePrice !== undefined && !lines.some(item => item.category === 'ADBLUE')
      ? { ratio: adBlueRatio, price: company.adBluePrice, currency: company.currency, source: company.source } : undefined;
    let result;
    try {
      result = calculateTrip({ ...input, revenue, payloadKg: String(weightKg), configuration,
        curve: motor?.energy && motor.energy !== 'DIESEL' && curve ? { ...curve, energy: motor.energy } : curve,
        fuelPrice: input.fuelPrice ?? company?.fuelPrice, fuelPriceCurrency: input.fuelPrice !== undefined ? input.currency : company?.currency,
        fuelSource: input.fuelPrice !== undefined ? manualSource : company?.source,
        commission: input.commission ?? company?.commission, commissionSource: input.commission !== undefined ? manualSource : company?.source,
        targetMargin: input.targetMargin ?? company?.targetMargin, adBlue, lines,
      });
    } catch (error) {
      if (error instanceof CalculationError) operationConflict(error.code, 'Hesap girdilerini ve olası çift giderleri kontrol edin.');
      throw error;
    }
    if ([result.knownCost, result.revenue, ...result.lines.map(row => row.amount ?? '0')].some(value => decimal(value).gt(moneyLimit))) {
      operationConflict('FINANCE_RANGE', 'Hesap izin verilen tutar sınırını aşıyor.');
    }
    const profiles = [companyProfile, vehicleProfile, trailerProfile, driverProfile, curveProfile].flatMap(item => item ? [showProfile(item.row, false)] : []);
    const operations = trip ? auditTripMetrics(trip) : null;
    if (operations) result.explanations.push(...operations.warnings);
    return { result, freightId, tripId: trip?.id ?? null, snapshot: {
      input, weightKg, vehicleId, trailerId, driverId, configuration, operations, profiles,
      policy: { company, motor, attachment, operator, curve }, lines, revenueSource: input.revenue !== undefined ? manualSource
        : { label: trip ? 'TRIP_SNAPSHOT' : 'FREIGHT_RECORD', agreed, exchange: convertedRevenue?.exchange },
      taxBasis: company?.taxBasis ?? 'NET',
    } };
  }
}
