import { whereAlpha2 } from 'iso-3166-1';
import { z } from 'zod';

const mm = z.number().int().positive().max(30000);
const count = z.number().int().positive().max(10000);
const body = z.enum(['PANEL', 'BOX', 'REEFER', 'OPEN', 'CURTAIN']);
const temperature = z.tuple([z.number().min(-80), z.number().max(80)]).refine(([a, b]) => a <= b);
export const cargoSpace = z.strictObject({
  body,
  source: z.string().trim().min(2).max(120),
  lengthMm: mm.optional(),
  widthMm: mm.optional(),
  heightMm: mm.optional(),
  doorWidthMm: mm.optional(),
  doorHeightMm: mm.optional(),
  equipment: z.array(z.string().trim().min(1).max(40)).max(20),
  temperature: temperature.optional(),
  axleLimitsKg: z.array(z.number().int().positive()).min(2).max(12).optional(),
  wheelbaseMm: mm.optional(),
  couplingRef: z.string().trim().min(3).max(80).optional(),
  maxTowKg: z.number().int().positive().max(3500).optional(),
  operatingTareKg: z.number().int().positive().max(100000).optional(),
  externalMm: z.tuple([mm, mm, mm]).optional(),
  euroClass: z.string().max(20).optional(),
  co2Class: z.string().max(20).optional(),
  powertrain: z.enum(['PETROL', 'HYBRID', 'OTHER']).optional(),
});
export const piece = z.strictObject({
  quantity: count,
  unit: z.enum(['PIECE', 'CARTON', 'CRATE', 'PALLET']),
  kg: z.number().positive().max(100000),
  sizeMm: z.tuple([mm, mm, mm]).optional(),
  rotate: z.boolean(),
  stackable: z.boolean(),
  palletStandard: z.string().max(40).optional(),
});
const service = z.number().int().min(0).max(1440);
export const consignment = z.strictObject({
  lines: piece.array().min(1).max(40),
  shared: z.boolean(),
  body: body.optional(),
  handling: z.array(z.string().trim().min(1).max(40)).max(20),
  pickupMinutes: service,
  deliveryMinutes: service,
  temperature: temperature.optional(),
  segregation: z.enum(['GENERAL', 'FOOD', 'CHEMICAL']),
  fragile: z.boolean().optional(),
  highValue: z.boolean().optional(),
  loadingMetres: z.number().positive().max(50).optional(),
  quote: z
    .strictObject({
      basis: z.enum(['SHIPMENT', 'KG', 'PALLET', 'M3', 'LDM']),
      rate: z
        .string()
        .regex(/^\d{1,7}(?:\.\d{1,4})?$/)
        .refine((v) => Number(v) > 0),
      minimum: z
        .string()
        .regex(/^\d{1,8}(?:\.\d{1,2})?$/)
        .optional(),
    })
    .optional(),
});
export type Space = z.infer<typeof cargoSpace>;
export type Consignment = z.infer<typeof consignment>;
const id = z.uuid();
const price = z.string().regex(/^(?:0|[1-9]\d{0,6})(?:\.\d{1,6})?$/);
export const sharedRates = z.strictObject({
  currency: z.enum(['EUR', 'TRY', 'USD', 'GBP']),
  taxBasis: z.enum(['NET', 'GROSS']),
  unitPrice: price.refine((v) => Number(v) > 0),
  priceUnit: z.enum(['L', 'KWH']),
  efficiency: z.number().positive().max(1).optional(),
  auxiliaryPer100Km: price,
  otherPerKm: price,
  fixed: price,
  service: price,
  source: z.string().trim().min(3).max(100),
});
export type SharedRates = z.infer<typeof sharedRates>;
export const planOrigin = z.strictObject({
  country: z.string().regex(/^[A-Z]{2}$/),
  city: z.string().trim().min(1).max(120),
  addressLine: z.string().trim().min(1).max(240),
  departureAt: z.iso.datetime(),
});
export const deliveryRedirect = planOrigin.omit({ departureAt: true }).extend({
  country: planOrigin.shape.country.refine((value) => Boolean(whereAlpha2(value))),
  authorized: z.literal(true),
});
export const roadReviewRequest = z.union([
  z.strictObject({ version: count, origin: planOrigin }),
  z.strictObject({}),
]);
export type RoadReviewRequest = z.infer<typeof roadReviewRequest>;
const weight = z.number().int().min(0).max(100);
export const objectiveWeights = z
  .strictObject({ profit: weight, emptyKm: weight, distance: weight, profitPerDay: weight, utilisation: weight })
  .refine((w) => Object.values(w).filter((x) => x > 0).length >= 2);
export type ObjectiveWeights = z.infer<typeof objectiveWeights>;
const allocationBasis = z.enum(['WEIGHT', 'VOLUME_M3', 'PALLETS', 'LDM', 'PLANNED_TONNE_KM', 'PLANNED_LDM_KM']);
export const consolidationAllocationBasis = allocationBasis;
export const partialLoadProfitabilitySchema = z.object({
  jobId: z.string(),
  revenue: z.string(),
  directCost: z.string(),
  allocatedCommonCost: z.string().nullable(),
  totalAllocatedCost: z.string().nullable(),
  allocatedProfit: z.string().nullable(),
  allocatedMargin: z.string().nullable(),
  marginalAcceptanceFloor: z.string(),
  fullAllocatedBreakEvenRate: z.string().nullable(),
});
export type PartialLoadProfitability = z.infer<typeof partialLoadProfitabilitySchema>;
export const planObjective = z.enum(['PROFIT', 'EMPTY_KM', 'DISTANCE', 'PROFIT_DAY', 'UTILISATION', 'WEIGHTED']);
export const planRequest = z
  .strictObject({
    id,
    vehicleId: id,
    driverId: id,
    trailerId: id.nullable(),
    origin: planOrigin.optional(),
    weights: objectiveWeights.optional(),
    objective: planObjective.optional(),
    allocationBasis: allocationBasis.optional(),
    rates: sharedRates.optional(),
    bookingIds: id
      .array()
      .min(1)
      .max(5)
      .refine((a) => new Set(a).size === a.length),
    order: z.array(z.string().max(40)).max(10).optional(),
  })
  .refine((p) => (p.objective === 'WEIGHTED') === !!p.weights);
export const planAction = z.strictObject({
  version: count,
  action: z.enum([
    'RESERVE',
    'RELEASE',
    'CONFIRM',
    'DISPATCH',
    'UNASSIGN',
    'STOP',
    'RESCHEDULE',
    'CLOSE',
    'RECONCILE',
  ]),
  directCosts: z.record(id, id).optional(),
  redirect: deliveryRedirect.optional(),
  retryAt: z.iso.datetime().optional(),
  review: z.string().trim().min(8).max(500).optional(),
  event: z
    .strictObject({
      stop: z.string().max(40),
      quantities: z.array(z.number().int().min(0).max(10000)).min(1).max(40),
      damaged: z.array(z.number().int().min(0).max(10000)).min(1).max(40).optional(),
      outcome: z.enum(['OK', 'PARTIAL', 'REFUSED', 'DAMAGED', 'MISSING']),
      note: z.string().trim().min(3).max(300).optional(),
      evidenceId: id.optional(),
      acknowledged: z.literal(true),
    })
    .optional(),
});
export type PlanRequest = z.infer<typeof planRequest>;
export type PlanAction = z.infer<typeof planAction>;

export const driverTask = z.strictObject({
  proof: z
    .strictObject({
      id,
      deliveryStatus: z.enum(['DELIVERED_CLEAN', 'DELIVERED_WITH_RESERVATIONS', 'PARTIAL_DELIVERY', 'REFUSED']),
      deliveredQuantity: z.number().nullable(),
      damagedQuantity: z.number().nullable(),
      reservations: z.string().nullable(),
    })
    .optional(),
  id,
  tripId: id,
  version: count,
  next: z.number().int().nonnegative(),
  actualKg: z.number(),
  remaining: z.array(z.number()),
  retryAt: z.iso.datetime().optional(),
  interrupted: z.boolean(),
  stops: z.array(
    z.strictObject({
      key: z.string(),
      title: z.string(),
      city: z.string(),
      country: z.string(),
      address: z.string().nullish(),
      arrival: z.number(),
      lines: z.array(z.string()),
    }),
  ),
});
export const driverStop = planAction.pick({ version: true, event: true }).required();
export const manifestStop = z.object({
  key: z.string(),
  site: z.string(),
  arrival: z.number(),
  departure: z.number(),
  onboard: z.string().array(),
  after: z.object({
    kg: z.number(),
    gross: z.number().nullable().optional(),
    volume: z.number().nullable().optional(),
    nonStackableM2: z.number().optional(),
    layout: z
      .object({ conflict: z.boolean(), rows: z.number().nullable(), freeLengthMm: z.number().nullable() })
      .nullable()
      .optional(),
    remainingKg: z.number().nullable(),
    remainingM3: z.number().nullable(),
    remainingPallets: z.number().nullable(),
    remainingMetres: z.number().nullable().optional(),
  }),
});
const roadLeg = z.object({
  stop: z.string(),
  payloadKg: z.number(),
  km: z.number().nullable(),
  minutes: z.number().nullable(),
  provider: z.string().nullable(),
  snapshotId: id.nullable(),
  toll: z.string().nullable(),
  fuelCost: z.string().nullable(),
  geometry: z.array(z.array(z.tuple([z.number(), z.number()]))),
  status: z.string(),
});
export const roadReview = z.object({
  checkedAt: z.string(),
  source: z.enum(['LIVE_PROVIDER', 'UNAVAILABLE']),
  blocked: z.boolean(),
  legs: z.array(roadLeg),
  positioning: roadLeg.optional(),
});
export type RoadReview = z.infer<typeof roadReview>;
export const scanRequest = z.strictObject({ version: count });
export const manifestView = z.object({
  redirects: z
    .record(z.string(), deliveryRedirect.extend({ retryAt: z.iso.datetime(), recordedAt: z.iso.datetime() }))
    .optional(),
  reordered: z.boolean().optional(),
  approvedOrder: z.string().array().optional(),
  weights: objectiveWeights.optional(),
  lastScan: z
    .object({ checkedAt: z.iso.datetime(), checked: z.number(), orders: z.number(), partial: z.boolean() })
    .optional(),
  allocationBasis: allocationBasis.optional(),
  objective: planObjective.optional(),
  id,
  vehicleId: id,
  driverId: id,
  trailerId: id.nullable(),
  tripId: id.nullable(),
  version: z.number(),
  expires: z.string().nullable(),
  state: z.enum(['DRAFT', 'RESERVED', 'CONFIRMED', 'RUNNING', 'DELIVERED', 'COMPLETED', 'RELEASED']),
  origin: planOrigin.optional(),
  nextTrip: z
    .object({ city: z.string(), country: z.string(), dueAt: z.iso.datetime(), gapMinutes: z.number() })
    .optional(),
  regimes: z
    .array(
      z.object({ country: z.string(), toll: z.string(), hours: z.string(), compliance: z.literal('UNVERIFIED') }),
    )
    .optional(),
  roads: roadReview.optional(),
  activeReview: z
    .object({
      origin: planOrigin,
      offset: z.number().int().nonnegative(),
      roads: roadReview,
      expired: z.boolean(),
    })
    .optional(),
  rates: sharedRates.optional(),
  estimate: z
    .object({
      curve: z.string(),
      evidence: z.string(),
      km: z.number(),
      emptyKm: z.number(),
      breakEven: z.string().nullable().optional(),
      profitPerDay: z.string().nullable().optional(),
      costPerTonne: z.string().nullable().optional(),
      utilisation: z.string().nullable().optional(),
      perKm: z.string().nullable(),
      margin: z.string().nullable(),
      fuel: z.string(),
      other: z.string(),
      toll: z.string(),
      shares: z.record(z.string(), z.string()),
      unallocated: z.string().optional(),
      allocationFailureReason: z.string().nullable().optional(),
      partialLoadEconomics: z.array(partialLoadProfitabilitySchema).optional(),
      legs: z.array(z.object({ purchased: z.string(), cost: z.string() })),
    })
    .optional(),
  jobs: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      shipment: consignment.optional(),
      weightKg: z.number(),
      volumeM3: z.number().nullable().optional(),
      pallets: z.number().nullable().optional(),
    }),
  ),
  stops: manifestStop.array(),
  review: z.string().array(),
  rejected: z.string().array(),
  comparisons: z
    .array(
      z.object({
        ids: z.string().array(),
        order: z.string().array(),
        checked: z.number(),
        partial: z.boolean(),
        rejected: z.string().array(),
        profit: z.string().nullable(),
        revenue: z.string().nullable(),
        currency: z.string().nullable(),
        peakKg: z.number().nullable(),
        delta: z.string().nullable(),
        distance: z.number().optional(),
        emptyKm: z.number().optional(),
        profitPerDay: z.string().nullable().optional(),
        utilisation: z.string().nullable().optional(),
        differentEnd: z.boolean().optional(),
        score: z.number().optional(),
        rank: z.number().optional(),
      }),
    )
    .optional(),
  alternatives: z.array(z.string().array()),
  checked: z.number(),
  partial: z.boolean(),
  next: z.number(),
  remaining: z.number().array(),
  retryAt: z.iso.datetime().optional(),
  interrupted: z.boolean().optional(),
  scheduleChanged: z.boolean().optional(),
  remainingScenario: z
    .object({ km: z.number(), minutes: z.number(), variable: z.string().nullable() })
    .nullable()
    .optional(),
  actualKg: z.number(),
  availableKg: z.number().nullable().optional(),
  attempts: z
    .array(
      z.object({
        stop: z.string(),
        outcome: planAction.shape.event.unwrap().shape.outcome,
        recordedAt: z.iso.datetime().optional(),
        source: z.enum(['MANUAL', 'DEMO']).optional(),
        note: z.string().optional(),
        proof: z.boolean(),
        lines: z.array(
          z.object({
            expected: z.number(),
            processed: z.number(),
            damaged: z.number().nullable(),
            missing: z.number(),
            remaining: z.number(),
          }),
        ),
      }),
    )
    .optional(),
  inventory: z
    .array(
      z.object({
        id,
        lines: z.array(
          z.object({
            expected: z.number(),
            loaded: z.number(),
            delivered: z.number(),
            onboard: z.number(),
            pickupDamage: z.number().nullable(),
            deliveryDamage: z.number().nullable(),
            outstanding: z.number(),
            kg: z.number(),
          }),
        ),
      }),
    )
    .optional(),
  currency: z.string().nullable(),
  revenue: z.string().nullable(),
  profit: z.string().nullable(),
  cost: z.string().nullable(),
  ledger: z
    .object({
      common: z.string().optional(),
      costs: z
        .array(z.object({ id, amount: z.string(), description: z.string(), bookingId: id.optional() }))
        .optional(),
      unallocated: z.string().optional(),
      total: z.string(),
      actualRevenue: z.string().nullable(),
      recordedProfit: z.string().nullable().optional(),
      profitDifference: z.string().nullable().optional(),
      costDifference: z.string().nullable().optional(),
      difference: z.string().nullable(),
      settled: z.boolean(),
      shares: z.record(z.string(), z.string()),
      allocationFailureReason: z.string().nullable().optional(),
      partialLoadEconomics: z.array(partialLoadProfitabilitySchema).optional(),
    })
    .nullable(),
});
export type ManifestView = z.infer<typeof manifestView>;

export const reorderRequest = z.strictObject({
  version: count,
  firstStop: z.string().max(40).optional(),
  confirm: z
    .strictObject({ order: z.string().max(40).array().min(2).max(10), review: z.string().trim().min(8).max(500) })
    .optional(),
});
export const reorderResult = z.object({
  plan: manifestView.optional(),
  stops: manifestStop.array(),
  checked: z.number(),
  partial: z.boolean(),
  review: z.string().array(),
});
export const insertionScan = z.object({
  groups: z.array(
    z.object({
      ids: id.array(),
      order: z.string().array(),
      peakKg: z.number(),
      review: z.string().array(),
      end: z.number(),
    }),
  ),
  planId: id,
  version: count,
  checkedAt: z.iso.datetime(),
  checked: z.number(),
  partial: z.boolean(),
  orders: z.number(),
  items: z.array(
    z.object({
      id,
      version: z.number(),
      title: z.string(),
      from: z.string(),
      to: z.string(),
      pickupPosition: z.number().nullable(),
      deliveryPosition: z.number().nullable(),
      peakKg: z.number().nullable(),
      reasons: z.string().array(),
    }),
  ),
});
