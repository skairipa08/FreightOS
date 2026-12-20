import { z } from 'zod';
import { code } from 'currency-codes';
import { liveDataSnapshotSchema } from './live-data';

const count = z.int().nonnegative().max(1e12);
const amount = count.max(1e10);
const percent = z.int().min(0).max(100);
const days = z.int().min(1).max(3650);
const lane = z.enum(['carrier', 'shipper']);
const name = z.string().trim().min(1).max(48);
const currency = z
  .string()
  .regex(/^[A-Z]{3}$/)
  .refine((c) => code(c)?.digits === 2);
export const resources = z.strictObject({
  api: count.nullable(),
  sms: count.nullable(),
  storage: count.nullable(),
  features: z.array(z.enum(['publish', 'fleet', 'matching'])).max(3),
});
export const billingPlan = resources.extend({
  lane,
  name,
  max: count.positive().nullable(),
  monthly: amount.nullable(),
});
export type BillingPlan = z.infer<typeof billingPlan>;
export const legalSchema = z.strictObject({
  marketplace: z.boolean(),
  rfq: z.boolean(),
  bindingBookings: z.boolean().default(false),
  paidSubscriptions: z.boolean().default(false),
  freightPayments: z.boolean(),
  regulated: z.boolean(),
});
export const publicPricing = z.object({
  version: z.int(),
  currency,
  annualDiscount: percent,
  launch: z.iso.datetime().nullable(),
  pilotDays: days,
  trialDays: days,
  soloDays: days,
  plans: z.array(billingPlan).min(5).max(32),
});
export const serviceCategory = z.enum(['routing', 'traffic', 'sms', 'storage', 'compute', 'support']);
export type ServiceCategory = z.infer<typeof serviceCategory>;
export const costBasis = z.enum(['measured', 'allocated', 'estimated']);
export type CostBasis = z.infer<typeof costBasis>;
export const soloScenario = z.strictObject({
  activeUsers: count.positive().max(1_000_000),
  monthlyCostPerUserMinor: amount,
  isExample: z.boolean().default(true),
  label: z.string().trim().min(1).max(80),
});
export type SoloScenario = z.infer<typeof soloScenario>;
export const defaultSoloScenarios: SoloScenario[] = [
  { activeUsers: 500, monthlyCostPerUserMinor: 2500, isExample: true, label: '500 aktif Solo · Örnek 25 TL/ay' },
  { activeUsers: 500, monthlyCostPerUserMinor: 7500, isExample: true, label: '500 aktif Solo · Örnek 75 TL/ay' },
  { activeUsers: 1000, monthlyCostPerUserMinor: 2500, isExample: true, label: '1.000 aktif Solo · Örnek 25 TL/ay' },
  { activeUsers: 1000, monthlyCostPerUserMinor: 7500, isExample: true, label: '1.000 aktif Solo · Örnek 75 TL/ay' },
  { activeUsers: 5000, monthlyCostPerUserMinor: 2500, isExample: true, label: '5.000 aktif Solo · Örnek 25 TL/ay' },
  { activeUsers: 5000, monthlyCostPerUserMinor: 7500, isExample: true, label: '5.000 aktif Solo · Örnek 75 TL/ay' },
];

export const billingPolicy = publicPricing
  .omit({ version: true })
  .extend({
    premium: resources,
    legal: legalSchema,
    soloEnrollmentPaused: z.boolean().default(false),
    soloBudgetAlertMinor: count.nullable().default(null),
    soloScenarios: z.array(soloScenario).max(12).default(defaultSoloScenarios),
    codes: z
      .array(
        z.strictObject({
          code: name,
          discount: percent,
          expires: z.iso.datetime(),
          referrer: z.uuid().nullable(),
          customer: z.uuid().nullable(),
        }),
      )
      .max(50),
  })
  .strict()
  .refine((p) => {
    if (new Set(p.codes.map((c) => c.code)).size !== p.codes.length) return false;
    return lane.options.every((l) => {
      const plans = p.plans.filter((x) => x.lane === l);
      return (
        plans.length >= 2 &&
        new Set(plans.map((x) => x.name)).size === plans.length &&
        plans.every((x, i) =>
          i === plans.length - 1
            ? x.max === null && x.monthly === null
            : x.max !== null && x.max > (plans[i - 1]?.max ?? 0) && x.monthly !== null,
        ) &&
        (l === 'carrier' ? plans[0].max === 1 : plans[0].monthly === 0)
      );
    });
  });
export type BillingPolicy = z.infer<typeof billingPolicy>;
export const termSchema = z.strictObject({
  plan: billingPlan,
  currency,
  yearly: z.boolean(),
  total: amount.max(12e10),
  program: z.enum(['pilot', 'solo', 'trial', 'contract', 'cancelled']),
});
export type BillingTerm = z.infer<typeof termSchema>;
const command = z.strictObject({ key: z.uuid() });
export const customerCommand = z.discriminatedUnion('action', [
  command.extend({ action: z.literal('activate'), program: z.enum(['trial', 'solo']) }),
  command.extend({ action: z.literal('cancel'), lane }),
  command.extend({
    action: z.literal('request'),
    lane,
    name,
    capacity: count.positive(),
    yearly: z.boolean(),
    version: z.int(),
    code: name.optional(),
    note: z.string().trim().max(500),
  }),
  command.extend({ action: z.literal('accept'), offer: z.uuid() }),
]);
const target = command.extend({ organizationId: z.uuid() });
export const meterEventInput = z.strictObject({
  idempotencyKey: z.string().trim().min(1).max(160),
  organizationId: z.uuid().nullable().optional(),
  userId: z.uuid().nullable().optional(),
  category: serviceCategory,
  units: z.number().finite().nonnegative().max(1e12),
  unitLabel: z.string().trim().min(1).max(24),
  rateMinor: amount.nullable().optional(),
  currency: currency.nullable().optional(),
  basis: costBasis,
  source: z.string().trim().min(1).max(80),
  sourceDate: z.iso.datetime(),
  isSharedOverhead: z.boolean().default(false),
  billReference: z.string().trim().min(1).max(64).nullable().optional(),
});
export const supplierBillInput = z.strictObject({
  reference: z.string().trim().min(1).max(64),
  provider: z.string().trim().min(1).max(80),
  category: z.enum(['routing', 'traffic', 'sms', 'storage', 'compute', 'support', 'other']),
  period: z.string().regex(/^\d{4}-\d{2}$/),
  currency,
  billedMinor: amount.max(1e12),
  billDate: z.iso.datetime(),
  notes: z.string().trim().max(500).default(''),
});

export const adminCommand = z.discriminatedUnion('action', [
  command.extend({ action: z.literal('catalog'), version: z.int(), policy: billingPolicy }),
  command.extend({
    action: z.literal('soloEnrollment'),
    paused: z.boolean(),
    reason: z.string().trim().min(3).max(300),
  }),
  command.extend({ action: z.literal('meter'), event: meterEventInput }),
  command.extend({ action: z.literal('reconcileBill'), bill: supplierBillInput }),
  target.extend({
    action: z.literal('approve'),
    request: z.uuid(),
  }),
  target.extend({
    action: z.literal('pilot'),
    solo: z.boolean().optional(),
    start: z.iso.datetime().optional(),
    end: z.iso.datetime().optional(),
  }),
  target.extend({
    action: z.literal('offer'),
    plan: billingPlan,
    currency,
    yearly: z.boolean(),
    validUntil: z.iso.datetime(),
  }),
  target.extend({
    action: z.literal('record'),
    category: z.enum(['infrastructure', 'acquisition', 'partner', 'optionalFee', 'invoice', 'payment', 'sms']),
    amount,
    currency,
    reference: name,
  }),
]);
export function termPrice(monthly: number, yearly: boolean, annualDiscount: number, discount = 0) {
  return Math.round(
    (monthly * (yearly ? 12 : 1) * (yearly ? 100 - annualDiscount : 100) * (100 - discount)) / 10000,
  );
}
export function planFor(plans: BillingPlan[], side: BillingPlan['lane'], capacity: number) {
  return plans.find((p) => p.lane === side && (p.max === null || capacity <= p.max));
}
export const billingHistory = z.object({
  version: z.int(),
  id: z.uuid(),
  kind: z.string(),
  payload: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
  endsAt: z.string().nullable(),
});
export const billingDashboard = z.object({
  admin: z.boolean(),
  activated: z.boolean(),
  soloEligible: z.boolean(),
  pricing: publicPricing,
  usage: z.object({
    vehicles: count,
    listings: count,
    api: count,
    sms: count,
    storage: count,
    period: z.string(),
  }),
  access: z.array(z.object({ plan: billingPlan, endsAt: z.string().nullable(), program: z.string() })),
  history: z.array(billingHistory),
});
export interface PricingBoundaryFinding {
  code: string;
  severity: 'info' | 'warning';
  messageTr: string;
  messageEn: string;
}

export function auditPricingBoundaries(policy: BillingPolicy): PricingBoundaryFinding[] {
  const findings: PricingBoundaryFinding[] = [];
  if (policy.pilotDays !== 120) {
    findings.push({
      code: 'PILOT_DAYS_CONFLICT',
      severity: 'warning',
      messageTr: `Mevcut katalog pilotDays=${policy.pilotDays} gün. Onaylanan pilot süresi 120 gündür.`,
      messageEn: `Catalog defines pilotDays=${policy.pilotDays}. Approved pilot duration is 120 days.`,
    });
  }
  const shipperFree = policy.plans.find((x) => x.lane === 'shipper' && x.monthly === 0);
  if (shipperFree && shipperFree.max !== 2) {
    findings.push({
      code: 'SHIPPER_FREE_LIMIT_CONFLICT',
      severity: 'warning',
      messageTr: `Mevcut katalog gönderici ücretsiz limiti=${shipperFree.max}. Onaylanan gönderici başlangıç limiti 2 ilandır.`,
      messageEn: `Catalog defines shipper Free max=${shipperFree.max}. Approved shipper starter limit is 2 listings.`,
    });
  }
  if (!policy.launch) {
    findings.push({
      code: 'LAUNCH_DATE_UNSET',
      severity: 'warning',
      messageTr: 'Lansman tarihi belirlenmedi; Solo 365 gün ilk yıl penceresi insan onayı bekliyor.',
      messageEn: 'Launch date is unset; Solo 365-day launch-year window awaits human approval.',
    });
  }
  if (policy.soloBudgetAlertMinor === null) {
    findings.push({
      code: 'SOLO_BUDGET_ALERT_UNSET',
      severity: 'info',
      messageTr: 'Solo aylık sübvansiyon uyarı eşiği tanımlı değil. Kesin bütçe tavanı kurucu onayı gerektirir.',
      messageEn: 'Solo monthly subsidy alert threshold is unset. Budget cap requires founder approval.',
    });
  }
  if (!policy.legal.paidSubscriptions) {
    findings.push({
      code: 'PAID_SUBSCRIPTIONS_CLOSED',
      severity: 'info',
      messageTr: 'Ücretli abonelik ve tahsilat kapısı kapalı.',
      messageEn: 'Paid subscriptions and payment collection gate remain closed.',
    });
  }
  return findings;
}

export const unitEconomicsReport = z.object({
  period: z.string(),
  currency,
  revenueMinor: z.number(),
  serviceCostMinor: z.object({
    measured: z.number(),
    allocated: z.number(),
    estimated: z.number(),
    directTotal: z.number(),
    sharedOverhead: z.number(),
    knownTotal: z.number(),
  }),
  unknownEventCount: z.number().int().nonnegative(),
  unknownUnitsByCategory: z.record(z.string(), z.number()),
  contributionMinor: z.number(),
  freeRights: z.object({
    activeSoloOrgs: z.number().int().nonnegative(),
    activePilotOrgs: z.number().int().nonnegative(),
    activeTrialOrgs: z.number().int().nonnegative(),
    totalFreeDaysGranted: z.number().int().nonnegative(),
    totalFreeDaysRemaining: z.number().int().nonnegative(),
    forecastRemainingSubsidyMinor: z.number().nullable(),
    forecastBasis: z.enum(['measured_monthly', 'unknown_no_rates', 'no_active_free_orgs']),
  }),
  soloEnrollmentPaused: z.boolean(),
  soloBudgetAlertMinor: z.number().nullable(),
  soloScenarios: z.array(
    soloScenario.extend({
      monthlyTotalMinor: z.number(),
      annualTotalMinor: z.number(),
      exceedsAlert: z.boolean(),
    }),
  ),
  alerts: z.array(
    z.object({
      code: z.string(),
      severity: z.enum(['info', 'warning', 'critical']),
      messageTr: z.string(),
    }),
  ),
  supplierBills: z.array(
    z.object({
      id: z.uuid(),
      reference: z.string(),
      provider: z.string(),
      category: z.string(),
      period: z.string(),
      currency: z.string(),
      billedMinor: z.number(),
      matchedMinor: z.number(),
      varianceMinor: z.number(),
      status: z.string(),
      billDate: z.string(),
    }),
  ),
  boundaryFindings: z.array(
    z.object({
      code: z.string(),
      severity: z.enum(['info', 'warning']),
      messageTr: z.string(),
      messageEn: z.string(),
    }),
  ),
  byTenant: z.array(
    z.object({
      organizationId: z.uuid(),
      knownCostMinor: z.number(),
      unknownEvents: z.number().int().nonnegative(),
      categories: z.record(z.string(), z.number()),
    }),
  ),
});

export const operationsProviderStatusSchema = z.object({
  id: z.string(),
  category: z.enum(['routing', 'weather', 'email', 'sms', 'storage', 'malware']),
  configured: z.boolean(),
  mode: z.string(),
  missingKeys: z.array(z.string()),
  liveVerified: z.boolean(),
});

export const operationsReleaseGateSchema = z.object({
  id: z.string(),
  labelTr: z.string(),
  labelEn: z.string(),
  status: z.enum(['OPEN', 'CLOSED', 'BLOCKED']),
  detailTr: z.string(),
  detailEn: z.string(),
});

export const operationsReadinessSchema = z.object({
  checkedAtUtc: z.iso.datetime(),
  databaseReady: z.boolean(),
  storageConfigured: z.boolean(),
  storageMode: z.enum(['LOCAL_PRIVATE', 'S3_COMPATIBLE']),
  malwareScannerMode: z.enum(['CLAMAV_DAEMON', 'CLAMAV_LOCAL', 'UNCONFIGURED']),
  operationalDocumentsEnabled: z.boolean(),
  backupStatus: z.enum(['VERIFIED_DRILL_REQUIRED', 'CONFIGURED_SCRIPT_ONLY']),
  unitCostsConfigured: z.record(z.string(), z.boolean()),
  providers: z.array(operationsProviderStatusSchema),
  releaseGates: z.array(operationsReleaseGateSchema),
  liveData: liveDataSnapshotSchema.optional(),
});

export const billingCenter = z.object({
  version: z.int(),
  policy: billingPolicy,
  requests: z.array(billingHistory.extend({ organizationId: z.uuid() })),
  metrics: z.record(z.string(), z.record(z.string(), z.number().nullable())),
  costs: z.array(z.object({ organizationId: z.uuid(), currency, amount: count })),
  unitEconomics: unitEconomicsReport.optional(),
  operationsStatus: operationsReadinessSchema.optional(),
});
