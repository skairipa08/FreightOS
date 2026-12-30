import { z } from 'zod';
import { idSchema, pageQuerySchema } from './index';
import { availabilityFields, pageShape } from './vehicles';

export const driverBaseStatusSchema = z.enum(['AVAILABLE', 'ON_LEAVE', 'OUT_OF_SERVICE']);
export const driverStatusSchema = z.enum([...driverBaseStatusSchema.options, 'ON_TRIP']);
const name = z.string().trim().min(1).max(80);
export const driverInputSchema = z.strictObject({
  shiftWindow: z.array(z.iso.datetime()).max(2).refine(v => !v.length ||
    (v.length === 2 && Date.parse(v[0]) < Date.parse(v[1]))).optional(),
  firstName: name,
  lastName: name,
  workEmail: z.email().max(254).nullable(),
  workPhone: z.string().trim().regex(/^[+0-9][0-9 ()-]{4,31}$/).nullable(),
  licenseClass: z.string().trim().max(24).regex(/^[A-Za-z0-9][A-Za-z0-9+, /-]*$/).transform(value => value.toUpperCase()),
  licenseExpires: z.iso.date().nullable(),
  status: driverBaseStatusSchema,
});
export const driverPatchSchema = driverInputSchema.partial().extend({ archived: z.literal(true).optional() })
  .refine(input => Object.keys(input).length > 0 && (!input.archived || Object.keys(input).length === 1));
export const driverListItemSchema = driverInputSchema.omit({ workEmail: true, workPhone: true }).extend({
  id: idSchema, organizationId: idSchema, status: driverStatusSchema, baseStatus: driverBaseStatusSchema,
  activeTrip: z.object({ id: idSchema, reference: z.string(), plate: z.string() }).nullable(),
  archivedAt: z.iso.datetime().nullable(), createdAt: z.iso.datetime(), updatedAt: z.iso.datetime(),
});
export const driverSchema = driverListItemSchema.extend({
  workEmail: driverInputSchema.shape.workEmail, workPhone: driverInputSchema.shape.workPhone,
});
export const driverQuerySchema = pageQuerySchema.extend({
  ...availabilityFields,
  archived: z.enum(['true', 'false']).default('false'),
  status: driverStatusSchema.optional(),
  sort: z.enum(['name', 'newest']).default('name'),
});
export const driverPageSchema = z.object({ ...pageShape, items: z.array(driverListItemSchema) });
export type Driver = z.infer<typeof driverSchema>;
export type DriverInput = z.infer<typeof driverInputSchema>;
export type DriverPatch = z.infer<typeof driverPatchSchema>;
export type DriverQuery = z.infer<typeof driverQuerySchema>;
