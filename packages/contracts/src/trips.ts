import { z } from 'zod';
import { idSchema, pageQuerySchema } from './index';
import { pageShape } from './vehicles';

export const tripStatusSchema = z.enum(['DRAFT', 'PLANNED', 'LOADING', 'IN_TRANSIT', 'DELIVERED', 'COMPLETED', 'CANCELLED']);
export const tripWarningSchema = z.enum(['PAYLOAD_UNKNOWN', 'EQUIPMENT_UNKNOWN', 'LICENSE_EXPIRY_UNKNOWN']);
const instant = z.iso.datetime({ offset: true });
const gpsFix = z.strictObject({
  lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180),
  accuracy: z.number().nonnegative(), recordedAt: instant,
});
/** Server output includes authoritative `receivedAt` timestamp (never accepted from client input). */
export const tripGpsFix = gpsFix.extend({ receivedAt: instant.optional() });
export const locationUpdate = z.strictObject({ session: z.uuid(), fix: gpsFix.nullable() });
export const tripProgress = z.object({ onRoute: z.boolean(), trafficDelay: z.number().int().nonnegative().optional(), remainingMinutes: z.number().int().nonnegative().optional() });
export const tripLocation = z.object({ canShare: z.boolean(), fix: tripGpsFix.nullable(), progress: tripProgress.nullable() });
export type LocationUpdate = z.infer<typeof locationUpdate>;

export const tripZone = z.strictObject({
  north: z.number().min(-90).max(90), south: z.number().min(-90).max(90),
  west: z.number().min(-180).max(180), east: z.number().min(-180).max(180),
}).refine(z => z.south < z.north && z.west < z.east);

/** Pilot screen only. Not a navigation result or a driver-hours forecast. */
export function tripSignals(view: z.infer<typeof tripLocation>, deadline: string, now: number, zone?: z.infer<typeof tripZone>) {
  const { fix, progress } = view;
  if (!fix) return null;
  const at = Date.parse(fix.recordedAt);
  if (!Number.isFinite(now - at) || now < at || now - at >= 90000) return null;
  const inside = zone ? fix.lat >= zone.south && fix.lat <= zone.north && fix.lng >= zone.west && fix.lng <= zone.east : null;
  const minutes = progress?.remainingMinutes;
  const arrival = minutes === undefined ? null : at + minutes * 60000;
  const eta = arrival !== null && Number.isFinite(new Date(arrival).getTime()) ? arrival : null;
  return { inside, eta, offRoute: progress?.onRoute === false,
    approaching: eta !== null && eta > now && eta - now <= 30 * 60000,
    late: eta !== null && eta > Date.parse(deadline) };
}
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
export const storedTripSnapshotSchema = tripSnapshotSchema.extend({
  agreedFreight: z.object({ amount: z.string(), currency: z.string().length(3), distanceKm: z.number().int().nullable() }).optional(),
});
export const tripItemSchema = assignment.strip().extend({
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
export const tripCheckSchema = z.object({
  warnings: z.array(tripWarningSchema),
  payloadKg: z.number().nullable(),
  documentWarnings: z.array(z.string()).optional(),
  documentComplianceStatus: z.enum(['COMPLIANT_VERIFIED', 'ACTION_REQUIRED', 'UNVERIFIED']).optional(),
});
export const tripContextSchema = z.object({ timeZone: z.string() });

export type TripInput = z.infer<typeof tripInputSchema>;
export type TripPatch = z.infer<typeof tripPatchSchema>;
export type Trip = z.infer<typeof tripSchema>;
export type TripItem = z.infer<typeof tripItemSchema>;
export type TripQuery = z.infer<typeof tripQuerySchema>;
export type TripStatus = z.infer<typeof tripStatusSchema>;
export type TripWarning = z.infer<typeof tripWarningSchema>;

export const tripTransitions: Record<TripStatus, readonly TripStatus[]> = {
  DRAFT: ['PLANNED', 'CANCELLED'],
  PLANNED: ['LOADING', 'CANCELLED'],
  LOADING: ['IN_TRANSIT', 'CANCELLED'],
  IN_TRANSIT: ['DELIVERED', 'CANCELLED'],
  DELIVERED: ['COMPLETED'],
  COMPLETED: [],
  CANCELLED: [],
};

export const tripTransitionSchema = z.strictObject({
  status: tripStatusSchema, version: z.number().int().positive(),
  km: km.optional(), reason: z.string().trim().min(3).max(240).optional(),
}).superRefine((input, context) => {
  if (input.status === 'CANCELLED' && !input.reason) context.addIssue({ code: 'custom', path: ['reason'], message: 'Required' });
  if (input.km !== undefined && input.status !== 'LOADING' && input.status !== 'DELIVERED') {
    context.addIssue({ code: 'custom', path: ['km'], message: 'Invalid status' });
  }
});
export type TripTransition = z.infer<typeof tripTransitionSchema>;

export const operationsActionSummarySchema = z.object({
  unreconciledCompletedTrips: z.number().int().nonnegative(),
  quarantinedDocuments: z.number().int().nonnegative(),
  unverifiedDocuments: z.number().int().nonnegative(),
  expiringSoonDocuments: z.number().int().nonnegative(),
  pendingMarketInboundBids: z.number().int().nonnegative(),
  pendingMarketBookings: z.number().int().nonnegative(),
});

export const fleetReportSchema = z.object({
  organizationId: z.uuid(),
  from: z.iso.datetime(),
  until: z.iso.datetime(),
  lanes: z.array(z.object({
    originCity: z.string(), originCountry: z.string(), destinationCity: z.string(), destinationCountry: z.string(),
    currency: z.string(), bookings: z.int(), nextWeek: z.number().nullable(), suggestedRate: z.string().nullable(),
    maxWeightKg: z.int(), availablePayloadKg: z.int().nullable(),
  })),
  drivers: z.array(z.object({ driverId: z.uuid(), driverName: z.string(), completed: z.int(), onTime: z.int() })),
});

export const operationsOverviewSchema = z.object({
  timeZone: z.string(),
  activeFreight: z.number(), totalVehicles: z.number(), availableVehicles: z.number(), runningVehicles: z.number(),
  totalTrailers: z.number().optional(),
  motorVehicles: z.number().optional(), availableMotorVehicles: z.number().optional(), runningMotorVehicles: z.number().optional(),
  availableDrivers: z.number(), plannedTrips: z.number(), runningTrips: z.number(),
  recentCompleted: z.array(tripItemSchema), upcoming: z.array(tripItemSchema),
  actionSummary: operationsActionSummarySchema.optional(),
});
