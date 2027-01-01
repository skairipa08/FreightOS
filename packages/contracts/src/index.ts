import { z } from 'zod';
import { whereAlpha2 } from 'iso-3166-1';
import { code as findCurrency } from 'currency-codes';

export * from './accounts';

export const idSchema = z.uuid();
export const roleSchema = z.enum(['OWNER', 'ADMIN', 'DISPATCHER', 'ACCOUNTANT', 'DRIVER', 'VIEWER']);
export const statusSchema = z.enum(['ACTIVE', 'ARCHIVED']);
export const freightRecordStatusSchema = z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED']);
const label = z.string().trim().min(1).max(120);
export const country = z.string().regex(/^[A-Z]{2}$/).refine(value => Boolean(whereAlpha2(value)));
const currency = z.string().regex(/^[A-Z]{3}$/).refine(value => Boolean(findCurrency(value)));
const rate = z.string().regex(/^(?:0|[1-9][0-9]{0,8})(?:\.[0-9]{1,2})?$/);
const version = z.number().int().positive().max(2147483647);

export const loginSchema = z.strictObject({
  email: z.email().max(254).transform(value => value.toLowerCase()),
  password: z.string().min(1).max(256),
  code: z.string().regex(/^(?:[0-9]{6}|[a-f0-9]{32})$/).optional(),
});
export const freightInputSchema = z.strictObject({
  originCity: label,
  originCountry: country,
  destinationCity: label,
  destinationCountry: country,
  cargo: label,
  pickupDate: z.iso.date(),
  weightKg: z.number().int().positive().max(100000),
  distanceKm: z.number().int().positive().max(25000).optional(),
  rateAmount: rate,
  currency,
});
export const freightPatchSchema = freightInputSchema.partial().extend({
  distanceKm: freightInputSchema.shape.distanceKm.nullable(),
  version,
  status: statusSchema.optional(),
}).refine(({ version: _version, ...changes }) => Object.keys(changes).length > 0);
export const pageQuerySchema = z.strictObject({
  page: z.string().regex(/^[1-9][0-9]{0,3}$/).transform(Number).default(1),
  limit: z.string().regex(/^(?:[1-9]|[1-4][0-9]|50)$/).transform(Number).default(20),
  search: z.string().trim().min(1).max(80).optional(),
});
export const freightQuerySchema = pageQuerySchema.extend({
  status: statusSchema.default('ACTIVE'),
  originCountry: country.optional(),
  destinationCountry: country.optional(),
  sort: z.enum(['newest', 'oldest', 'pickup']).default('newest'),
});
export const organizationQuerySchema = pageQuerySchema.extend({
  role: roleSchema.optional(),
  sort: z.enum(['name', 'newest']).default('name'),
});

export const organizationSchema = z.object({ id: idSchema, name: label, role: roleSchema });
export const identitySchema = z.object({
  id: idSchema,
  email: z.email(),
  expiresAt: z.iso.datetime(),
});
export const freightSchema = freightInputSchema.extend({
  id: idSchema,
  organizationId: idSchema,
  distanceKm: z.number().int().nullable(),
  status: freightRecordStatusSchema,
  archivedAt: z.iso.datetime().nullable(),
  version,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
const pagingShape = {
  page: z.number().int(),
  limit: z.number().int(),
  total: z.number().int(),
};
export const organizationsPageSchema = z.object({ ...pagingShape, items: z.array(organizationSchema) });
export const freightPageSchema = z.object({ ...pagingShape, items: z.array(freightSchema) });
export const errorSchema = z.object({
  statusCode: z.number().int(),
  code: z.string(),
  message: z.string(),
  requestId: z.uuid(),
  fields: z.array(z.string()).optional(),
});
export const healthSchema = z.object({ status: z.literal('ok') });
export const readySchema = z.object({ status: z.literal('ready') });

export type Login = z.infer<typeof loginSchema>;
export type Role = z.infer<typeof roleSchema>;
export type Status = z.infer<typeof statusSchema>;
export type FreightInput = z.infer<typeof freightInputSchema>;
export type FreightPatch = z.infer<typeof freightPatchSchema>;
export type FreightQuery = z.infer<typeof freightQuerySchema>;
export type OrganizationQuery = z.infer<typeof organizationQuerySchema>;
export type Freight = z.infer<typeof freightSchema>;
export type Organization = z.infer<typeof organizationSchema>;
export type Identity = z.infer<typeof identitySchema>;

export * from './consolidation';
export * from './vehicles';
export * from './drivers';
export * from './trips';

export * from './finance';
export * from './finance-intelligence';
export * from './catalog';
export * from './marketplace';
export * from './matching';
export * from './routing';
export * from './smart-rest';
export * from './route-economics';
export * from './fuel-intelligence';
export * from './documents';
export * from './pilot';
export * from './billing';
export * from './brand';
export * from './trust-requests';
export * from './driver-portal';
export * from './data-portability';
export * from './receivables';
export * from './live-data';
export * from './recurring';
export * from './driver-marketplace';
export * from './ops-assistant';

export const bulkFreightArchiveSchema = z.strictObject({
  items: z.array(z.strictObject({
    id: idSchema,
    version: z.number().int().positive(),
  })).min(1).max(50),
  idempotencyKey: z.string().trim().min(8).max(160),
});
export type BulkFreightArchiveInput = z.infer<typeof bulkFreightArchiveSchema>;
