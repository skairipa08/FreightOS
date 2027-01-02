import { z } from 'zod';
import { country, idSchema, pageQuerySchema } from './index';
import { registeredTechnical } from './catalog';

export const vehicleTypeSchema = z.enum(['TRACTOR', 'RIGID', 'VAN', 'TRAILER']);
export const vehicleBaseStatusSchema = z.enum(['AVAILABLE', 'MAINTENANCE', 'OUT_OF_SERVICE']);
export const vehicleStatusSchema = z.enum([...vehicleBaseStatusSchema.options, 'ON_TRIP']);
export const locationSourceSchema = z.enum(['MANUAL', 'LAST_TRIP_DESTINATION']);
const text = z.string().trim().min(1).max(80);
const km = z.number().int().min(0).max(20_000_000);
const vehicleFields = z.strictObject({
  plate: z.string().trim().max(24).regex(/^[A-Za-z0-9][A-Za-z0-9 -]*$/).transform(value => value.toUpperCase()),
  plateCountry: country,
  make: text,
  model: text,
  modelYear: z.number().int().min(1900).max(2100).nullable(),
  type: vehicleTypeSchema,
  equipment: text.nullable(),
  payloadKg: z.number().int().positive().max(100_000).nullable(),
  volumeM3: z.number().positive().max(500).nullable(),
  pallets: z.number().int().positive().max(150).nullable(),
  status: vehicleBaseStatusSchema,
  catalogVariantId: idSchema.nullable().optional(),
  registeredTechnical: registeredTechnical.nullable().optional(),
  lastKnownCity: z.string().trim().min(1).max(120).nullable().optional(),
  lastKnownCountry: country.nullable().optional(),
  lastKnownLat: z.number().min(-90).max(90).nullable().optional(),
  lastKnownLng: z.number().min(-180).max(180).nullable().optional(),
  locationRecordedAt: z.iso.datetime({ offset: true }).nullable().optional(),
  locationSource: locationSourceSchema.nullable().optional(),
});
export const vehicleInputSchema = vehicleFields.extend({ odometerKm: km.nullable() });
export const serviceEntrySchema = z.strictObject({
  maintenanceExpenseId: z.uuid().optional(),
  orderId: z.uuid().optional(),
  completes: z.uuid().optional(),
  dueKm: km.optional(),
  date: z.iso.date(),
  work: z.string().trim().min(1).max(180),
  parts: z.string().trim().max(120),
  intervalDays: z.int().min(1).max(3650).nullable(),
}).refine(v => !(v.orderId && v.completes) && (v.dueKm === undefined || !!v.orderId));

type Entry = z.infer<typeof serviceEntrySchema>;
export function maintenanceState(log: Entry[], entry: Entry, reading: number | null, today: string) {
  if (!entry.orderId) return 'SERVICE';
  if (log.some(item => item.completes === entry.orderId)) return 'CLOSED';
  return entry.date <= today || (entry.dueKm !== undefined && reading !== null && reading >= entry.dueKm)
    ? 'DUE' : 'PLANNED';
}
export const vehiclePatchSchema = vehicleFields.partial().extend({ serviceEntry: serviceEntrySchema.optional(), archived: z.literal(true).optional() })
  .refine(input => Object.keys(input).length > 0 && (!input.archived || Object.keys(input).length === 1));
export const vehicleSchema = vehicleInputSchema.extend({
  serviceLog: z.array(serviceEntrySchema).optional(),
  id: idSchema,
  organizationId: idSchema,
  status: vehicleStatusSchema,
  baseStatus: vehicleBaseStatusSchema,
  activeTrip: z.object({ id: idSchema, reference: z.string() }).nullable(),
  archivedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export const availabilityFields = {
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  excludeTripId: idSchema.optional(),
};

export const vehicleQuerySchema = pageQuerySchema.extend({
  ...availabilityFields,
  archived: z.enum(['true', 'false']).default('false'),
  status: vehicleStatusSchema.optional(),
  type: vehicleTypeSchema.optional(),
  motor: z.literal('true').optional(),
  sort: z.enum(['plate', 'newest', 'odometer']).default('plate'),
});
export const odometerInputSchema = z.strictObject({ km });
export const odometerCorrectionSchema = odometerInputSchema.extend({ reason: z.string().trim().min(3).max(240) });
export const odometerRecordSchema = z.object({
  id: idSchema, actorId: idSchema, km, previousKm: km.nullable(),
  reason: z.string().nullable(), createdAt: z.iso.datetime(),
});
export const pageShape = { page: z.number().int(), limit: z.number().int(), total: z.number().int() };
export const odometerPageSchema = z.object({ ...pageShape, items: z.array(odometerRecordSchema) });
export const fleetMetricsSchema = z.object({
  total: z.number(), available: z.number(), onTrip: z.number(), maintenance: z.number(),
  knownPayloadKg: z.number().nullable(), unknownPayloadCount: z.number(),
});
export const vehiclePageSchema = z.object({ ...pageShape, items: z.array(vehicleSchema), metrics: fleetMetricsSchema });
export type Vehicle = z.infer<typeof vehicleSchema>;
export type VehicleInput = z.infer<typeof vehicleInputSchema>;
export type VehiclePatch = z.infer<typeof vehiclePatchSchema>;
export type VehicleQuery = z.infer<typeof vehicleQuerySchema>;
