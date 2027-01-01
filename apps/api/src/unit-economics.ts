import {
  auditPricingBoundaries,
  termSchema,
  type BillingPolicy,
  type CostBasis,
  type ServiceCategory,
  type meterEventInput,
  type supplierBillInput,
} from '@freightos/contracts';
import type { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { day } from './billing-policy';
import { istanbulMonthStartUtc, istanbulPeriod } from './istanbul-time';

type Tx = Prisma.TransactionClient;
export type MeterEventPayload = z.infer<typeof meterEventInput>;
export type SupplierBillPayload = z.infer<typeof supplierBillInput>;

export interface CalculatedMeterCost {
  rateMinor: number | null;
  costMinor: bigint | null;
  currency: string | null;
}

/**
 * Computes exact minor-unit cost for a meter event.
 * Never treats missing/unknown rate as zero — returns null for unknown rates.
 */
export function calculateMeterCost(
  units: number,
  rateMinor: number | null | undefined,
  currency: string | null | undefined,
): CalculatedMeterCost {
  if (rateMinor === null || rateMinor === undefined) {
    return { rateMinor: null, costMinor: null, currency: currency ?? null };
  }
  if (!currency) {
    throw new Error('CURRENCY_REQUIRED_WITH_RATE');
  }
  const cost = Math.round(units * rateMinor);
  return {
    rateMinor,
    costMinor: BigInt(cost),
    currency,
  };
}

export interface ProviderUnitCostConfig {
  currency: string | null;
  routingMinor: number | null;
  trafficMinor: number | null;
  weatherMinor: number | null;
  smsMinor: number | null;
  emailMinor: number | null;
  storageMinor: number | null;
}

export type ConfiguredUnitCostCategory =
  | 'routing'
  | 'traffic'
  | 'weather'
  | 'sms'
  | 'email'
  | 'storage';

/**
 * Resolves a configured provider unit cost without ever turning missing cost into zero.
 */
export function resolveConfiguredUnitCost(
  cfg: ProviderUnitCostConfig,
  category: ConfiguredUnitCostCategory,
): { rateMinor: number | null; currency: string | null; configured: boolean } {
  const map: Record<ConfiguredUnitCostCategory, number | null> = {
    routing: cfg.routingMinor,
    traffic: cfg.trafficMinor,
    weather: cfg.weatherMinor,
    sms: cfg.smsMinor,
    email: cfg.emailMinor,
    storage: cfg.storageMinor,
  };
  const rateMinor = map[category];
  if (rateMinor === null || !cfg.currency) {
    return { rateMinor: null, currency: null, configured: false };
  }
  return { rateMinor, currency: cfg.currency, configured: true };
}

/**
 * Idempotently records a service meter event.
 * Retries with the same idempotencyKey return the existing row without double counting.
 */
export async function recordMeterEvent(tx: Tx, input: MeterEventPayload) {
  const existing = await tx.serviceMeterEvent.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
  });
  if (existing) {
    return { id: existing.id, deduplicated: true };
  }
  const sourceDate = new Date(input.sourceDate);
  const period = istanbulPeriod(sourceDate);
  const cost = calculateMeterCost(input.units, input.rateMinor, input.currency);
  const organizationId = input.isSharedOverhead ? null : (input.organizationId ?? null);

  const created = await tx.serviceMeterEvent.create({
    data: {
      organizationId,
      userId: input.userId ?? null,
      idempotencyKey: input.idempotencyKey,
      category: input.category,
      units: input.units,
      unitLabel: input.unitLabel,
      rateMinor: cost.rateMinor,
      costMinor: cost.costMinor,
      currency: cost.currency,
      basis: input.basis,
      source: input.source,
      sourceDate,
      period,
      isSharedOverhead: input.isSharedOverhead,
      billReference: input.billReference ?? null,
      metadata: {},
    },
  });
  return { id: created.id, deduplicated: false };
}

/**
 * Records or updates a supplier bill and reconciles it against linked meter events.
 */
export async function reconcileSupplierBill(tx: Tx, actorId: string, input: SupplierBillPayload) {
  const linked = await tx.serviceMeterEvent.findMany({
    where: {
      billReference: input.reference,
      currency: input.currency,
      costMinor: { not: null },
    },
    select: { costMinor: true },
  });

  const matchedMinor = linked.reduce((sum, row) => sum + (row.costMinor ?? 0n), 0n);
  const billedMinor = BigInt(input.billedMinor);
  const varianceMinor = billedMinor - matchedMinor;
  const status =
    linked.length === 0 ? 'PENDING' : varianceMinor === 0n ? 'RECONCILED' : 'DISCREPANCY';

  const bill = await tx.supplierBill.upsert({
    where: { reference: input.reference },
    create: {
      reference: input.reference,
      provider: input.provider,
      category: input.category,
      period: input.period,
      currency: input.currency,
      billedMinor,
      matchedMinor,
      varianceMinor,
      status,
      billDate: new Date(input.billDate),
      recordedBy: actorId,
      notes: input.notes,
    },
    update: {
      provider: input.provider,
      category: input.category,
      period: input.period,
      currency: input.currency,
      billedMinor,
      matchedMinor,
      varianceMinor,
      status,
      billDate: new Date(input.billDate),
      notes: input.notes,
    },
  });

  return {
    id: bill.id,
    status: bill.status,
    matchedMinor: Number(matchedMinor),
    varianceMinor: Number(varianceMinor),
  };
}

/**
 * Safe helper to summarize meter events in-memory (also directly unit-testable).
 */
export interface MeterEventSummaryInput {
  organizationId: string | null;
  category: ServiceCategory | string;
  units: number;
  costMinor: number | null;
  currency: string | null;
  basis: CostBasis | string;
  isSharedOverhead: boolean;
}

export function aggregateMeterEvents(events: MeterEventSummaryInput[], targetCurrency: string) {
  let measured = 0;
  let allocated = 0;
  let estimated = 0;
  let directTotal = 0;
  let sharedOverhead = 0;
  let unknownEventCount = 0;
  const unknownUnitsByCategory: Record<string, number> = {};
  const tenantMap = new Map<
    string,
    { organizationId: string; knownCostMinor: number; unknownEvents: number; categories: Record<string, number> }
  >();

  for (const ev of events) {
    const isUnknown = ev.costMinor === null || ev.currency !== targetCurrency;
    if (isUnknown) {
      unknownEventCount += 1;
      unknownUnitsByCategory[ev.category] = (unknownUnitsByCategory[ev.category] ?? 0) + ev.units;
      if (ev.organizationId && !ev.isSharedOverhead) {
        const entry = tenantMap.get(ev.organizationId) ?? {
          organizationId: ev.organizationId,
          knownCostMinor: 0,
          unknownEvents: 0,
          categories: {},
        };
        entry.unknownEvents += 1;
        tenantMap.set(ev.organizationId, entry);
      }
      continue;
    }

    const cost = ev.costMinor!;
    if (ev.basis === 'measured') measured += cost;
    else if (ev.basis === 'allocated') allocated += cost;
    else estimated += cost;

    if (ev.isSharedOverhead) {
      sharedOverhead += cost;
    } else {
      directTotal += cost;
      if (ev.organizationId) {
        const entry = tenantMap.get(ev.organizationId) ?? {
          organizationId: ev.organizationId,
          knownCostMinor: 0,
          unknownEvents: 0,
          categories: {},
        };
        entry.knownCostMinor += cost;
        entry.categories[ev.category] = (entry.categories[ev.category] ?? 0) + cost;
        tenantMap.set(ev.organizationId, entry);
      }
    }
  }

  return {
    serviceCostMinor: {
      measured,
      allocated,
      estimated,
      directTotal,
      sharedOverhead,
      knownTotal: directTotal + sharedOverhead,
    },
    unknownEventCount,
    unknownUnitsByCategory,
    byTenant: [...tenantMap.values()].sort((a, b) => b.knownCostMinor - a.knownCostMinor),
  };
}

export async function computeUnitEconomics(tx: Tx, policy: BillingPolicy, now = new Date()) {
  const period = istanbulPeriod(now);
  const periodStart = istanbulMonthStartUtc(period);

  const [meterRows, bills, ledgerRows] = await Promise.all([
    tx.serviceMeterEvent.findMany({
      where: { period },
      orderBy: { createdAt: 'desc' },
      take: 2000,
    }),
    tx.supplierBill.findMany({
      orderBy: { billDate: 'desc' },
      take: 50,
    }),
    tx.billingEntry.findMany({
      where: { kind: { in: ['carrier', 'shipper', 'payment', 'optionalFee', 'partner'] } },
      orderBy: { createdAt: 'asc' },
    }),
  ]);

  const agg = aggregateMeterEvents(
    meterRows.map((r) => ({
      organizationId: r.organizationId,
      category: r.category,
      units: Number(r.units),
      costMinor: r.costMinor === null ? null : Number(r.costMinor),
      currency: r.currency,
      basis: r.basis,
      isSharedOverhead: r.isSharedOverhead,
    })),
    policy.currency,
  );

  // Period revenue (cash + fees + partner revenue in policy currency)
  let revenueMinor = 0;
  for (const row of ledgerRows) {
    if (!['payment', 'optionalFee', 'partner'].includes(row.kind)) continue;
    if (row.createdAt < periodStart) continue;
    const payload = row.payload as Prisma.JsonObject;
    if (payload.currency === policy.currency) {
      revenueMinor += Number(payload.amount ?? 0);
    }
  }

  // Active free rights (Solo / Pilot / Trial) — latest term per org+lane
  const latestTerms = new Map<string, { orgId: string; createdAt: Date; endsAt: Date | null; program: string }>();
  for (const row of ledgerRows) {
    if (row.kind !== 'carrier' && row.kind !== 'shipper') continue;
    const parsed = termSchema.safeParse(row.payload);
    if (!parsed.success) continue;
    latestTerms.set(row.organizationId + ':' + row.kind, {
      orgId: row.organizationId,
      createdAt: row.createdAt,
      endsAt: row.endsAt,
      program: parsed.data.program,
    });
  }

  const soloOrgs = new Set<string>();
  const pilotOrgs = new Set<string>();
  const trialOrgs = new Set<string>();
  let totalFreeDaysGranted = 0;
  let totalFreeDaysRemaining = 0;

  for (const term of latestTerms.values()) {
    if (!term.endsAt || term.endsAt <= now) continue;
    if (term.program !== 'solo' && term.program !== 'pilot' && term.program !== 'trial') continue;
    if (term.program === 'solo') soloOrgs.add(term.orgId);
    if (term.program === 'pilot') pilotOrgs.add(term.orgId);
    if (term.program === 'trial') trialOrgs.add(term.orgId);
    const granted = Math.max(0, Math.round((term.endsAt.getTime() - term.createdAt.getTime()) / day));
    const remaining = Math.max(0, Math.ceil((term.endsAt.getTime() - now.getTime()) / day));
    totalFreeDaysGranted += granted;
    totalFreeDaysRemaining += remaining;
  }

  const activeFreeOrgCount = new Set([...soloOrgs, ...pilotOrgs, ...trialOrgs]).size;
  let forecastRemainingSubsidyMinor: number | null = null;
  let forecastBasis: 'measured_monthly' | 'unknown_no_rates' | 'no_active_free_orgs' = 'no_active_free_orgs';

  if (activeFreeOrgCount > 0) {
    if (agg.serviceCostMinor.knownTotal > 0 && agg.byTenant.length > 0) {
      const avgMonthlyPerOrg = agg.serviceCostMinor.directTotal / Math.max(1, agg.byTenant.length);
      const avgRemainingMonths = totalFreeDaysRemaining / Math.max(1, activeFreeOrgCount) / 30;
      forecastRemainingSubsidyMinor = Math.round(avgMonthlyPerOrg * activeFreeOrgCount * avgRemainingMonths);
      forecastBasis = 'measured_monthly';
    } else {
      forecastRemainingSubsidyMinor = null;
      forecastBasis = 'unknown_no_rates';
    }
  }

  const soloScenarios = policy.soloScenarios.map((s) => {
    const monthlyTotalMinor = s.activeUsers * s.monthlyCostPerUserMinor;
    return {
      ...s,
      monthlyTotalMinor,
      annualTotalMinor: monthlyTotalMinor * 12,
      exceedsAlert: policy.soloBudgetAlertMinor !== null && monthlyTotalMinor > policy.soloBudgetAlertMinor,
    };
  });

  const alerts: { code: string; severity: 'info' | 'warning' | 'critical'; messageTr: string }[] = [];
  if (policy.soloEnrollmentPaused) {
    alerts.push({
      code: 'SOLO_ENROLLMENT_PAUSED',
      severity: 'warning',
      messageTr: 'Yeni Solo kayıtları duraklatıldı. Mevcut 365 günlük kazanılmış haklar korunuyor.',
    });
  }
  if (agg.unknownEventCount > 0) {
    alerts.push({
      code: 'UNKNOWN_COST_RATES',
      severity: 'warning',
      messageTr: `${agg.unknownEventCount} adet kullanım kaydının birim maliyeti bilinmiyor; sıfır olarak sayılmadı.`,
    });
  }
  if (policy.soloBudgetAlertMinor !== null) {
    const breached = soloScenarios.filter((s) => s.exceedsAlert);
    if (breached.length > 0) {
      alerts.push({
        code: 'SCENARIO_BUDGET_ALERT',
        severity: 'critical',
        messageTr: `${breached.length} Solo senaryosu aylık bütçe uyarı eşiğini aşıyor.`,
      });
    }
    if (agg.serviceCostMinor.knownTotal > policy.soloBudgetAlertMinor) {
      alerts.push({
        code: 'ACTUAL_BUDGET_ALERT',
        severity: 'critical',
        messageTr: 'Dönem bilinen hizmet maliyeti aylık bütçe uyarı eşiğini aştı.',
      });
    }
  }
  const discrepancies = bills.filter((b) => b.status === 'DISCREPANCY');
  if (discrepancies.length > 0) {
    alerts.push({
      code: 'SUPPLIER_BILL_DISCREPANCY',
      severity: 'warning',
      messageTr: `${discrepancies.length} tedarikçi faturasında ölçüm farkı (mutabakat uyarısı) var.`,
    });
  }

  return {
    period,
    currency: policy.currency,
    revenueMinor,
    serviceCostMinor: agg.serviceCostMinor,
    unknownEventCount: agg.unknownEventCount,
    unknownUnitsByCategory: agg.unknownUnitsByCategory,
    contributionMinor: revenueMinor - agg.serviceCostMinor.knownTotal,
    freeRights: {
      activeSoloOrgs: soloOrgs.size,
      activePilotOrgs: pilotOrgs.size,
      activeTrialOrgs: trialOrgs.size,
      totalFreeDaysGranted,
      totalFreeDaysRemaining,
      forecastRemainingSubsidyMinor,
      forecastBasis,
    },
    soloEnrollmentPaused: policy.soloEnrollmentPaused,
    soloBudgetAlertMinor: policy.soloBudgetAlertMinor,
    soloScenarios,
    alerts,
    supplierBills: bills.map((b) => ({
      id: b.id,
      reference: b.reference,
      provider: b.provider,
      category: b.category,
      period: b.period,
      currency: b.currency,
      billedMinor: Number(b.billedMinor),
      matchedMinor: Number(b.matchedMinor),
      varianceMinor: Number(b.varianceMinor),
      status: b.status,
      billDate: b.billDate.toISOString(),
    })),
    boundaryFindings: auditPricingBoundaries(policy),
    byTenant: agg.byTenant,
  };
}
