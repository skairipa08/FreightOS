import { z } from 'zod';
import { code } from 'currency-codes';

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
export const billingPolicy = publicPricing
  .omit({ version: true })
  .extend({
    premium: resources,
    legal: legalSchema,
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
export const adminCommand = z.discriminatedUnion('action', [
  command.extend({ action: z.literal('catalog'), version: z.int(), policy: billingPolicy }),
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
export const billingCenter = z.object({
  version: z.int(),
  policy: billingPolicy,
  requests: z.array(billingHistory.extend({ organizationId: z.uuid() })),
  metrics: z.record(z.string(), z.record(z.string(), z.number().nullable())),
  costs: z.array(z.object({ organizationId: z.uuid(), currency, amount: count })),
});
