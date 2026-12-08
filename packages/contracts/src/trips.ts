import { z } from 'zod';
import { idSchema, pageQuerySchema } from './index';
import { pageShape } from './vehicles';

export const tripStatusSchema = z.enum(['DRAFT', 'PLANNED', 'LOADING', 'IN_TRANSIT', 'DELIVERED', 'COMPLETED', 'CANCELLED']);
export const tripWarningSchema = z.enum(['PAYLOAD_UNKNOWN', 'EQUIPMENT_UNKNOWN', 'LICENSE_EXPIRY_UNKNOWN']);
const instant = z.iso.datetime({ offset: true });
const km = z.number().int().min(0).max(20_000_000);
const assignment = z.strictObject({
  freightId: idSchema,
  vehicleId: idSchema,
  trailerId: idSchema.nullable(),
  driverId: idSchema,
  plannedPickup: instant,
  plannedDelivery: instant,
  requiredEquipment: z.string().trim().min(1).max(80).nullable(),
  note: z.string().trim().min(1).max(1000).nullable(),
  status: z.enum(['DRAFT', 'PLANNED']).default('PLANNED'),
});
export const tripInputSchema = assignment.refine(input => Date.parse(input.plannedPickup) < Date.parse(input.plannedDelivery),
  { path: ['plannedDelivery'] });
export const tripPatchSchema = tripInputSchema.safeExtend({ version: z.number().int().positive() });
export const tripSnapshotSchema = z.object({
  cargo: z.string(), originCity: z.string(), originCountry: z.string(), destinationCity: z.string(),
  destinationCountry: z.string(), weightKg: z.number().int().positive(), pickupDate: z.iso.date(),
});
export const tripItemSchema = assignment.extend({
  id: idSchema, organizationId: idSchema, reference: z.string(), status: tripStatusSchema,
  snapshot: tripSnapshotSchema,
  vehiclePlate: z.string(), trailerPlate: z.string().nullable(), driverName: z.string(),
  warnings: z.array(tripWarningSchema),
  startedAt: instant.nullable(), deliveredAt: instant.nullable(), startKm: km.nullable(), endKm: km.nullable(),
  version: z.number().int().positive(), createdAt: instant, updatedAt: instant,
});
export const tripEventSchema = z.object({
  id: idSchema, actorId: idSchema, previous: tripStatusSchema.nullable(), next: tripStatusSchema,
  reason: z.string().nullable(), recordedAt: instant,
});
export const tripSchema = tripItemSchema.extend({ events: z.array(tripEventSchema) });
export const tripQuerySchema = pageQuerySchema.extend({
  status: tripStatusSchema.optional(),
  schedule: z.enum(['active']).optional(),
  before: instant.optional(), after: instant.optional(),
  vehicleId: idSchema.optional(), driverId: idSchema.optional(),
  sort: z.enum(['pickup', 'newest', 'delivery']).default('newest'),
});
export const tripPageSchema = z.object({ ...pageShape, items: z.array(tripItemSchema) });
export const tripCheckSchema = z.object({ warnings: z.array(tripWarningSchema), payloadKg: z.number().nullable() });
export const tripContextSchema = z.object({ timeZone: z.string() });

export type TripInput = z.infer<typeof tripInputSchema>;
export type TripPatch = z.infer<typeof tripPatchSchema>;
export type Trip = z.infer<typeof tripSchema>;
export type TripItem = z.infer<typeof tripItemSchema>;
export type TripQuery = z.infer<typeof tripQuerySchema>;
export type TripStatus = z.infer<typeof tripStatusSchema>;
export type TripWarning = z.infer<typeof tripWarningSchema>;
