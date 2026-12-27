import { z } from 'zod';
import { whereAlpha2 } from 'iso-3166-1';
import { code as findCurrency } from 'currency-codes';

export const localeSchema = z.enum(['tr', 'en', 'de']);
export const assignableRoleSchema = z.enum(['ADMIN', 'ACCOUNTANT', 'DISPATCHER', 'DRIVER', 'VIEWER']);
export const memberRoleSchema = z.enum(['OWNER', 'ADMIN', 'DISPATCHER', 'DRIVER', 'VIEWER']);
export const activitySchema = z.enum(['CARRIER', 'SHIPPER', 'FORWARDER']);
export const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));
const name = z.string().trim().min(1).max(80);
const companyName = z.string().trim().min(1).max(120);
// Count Unicode code points without normalizing the password passed to Argon2.
const newPassword = z.string().refine(value => {
  const length = Array.from(value).length;
  return length >= 15 && length <= 128 && !/[\uD800-\uDFFF]/u.test(value);
}).meta({ minLength: 15, maxLength: 128 });
const factorCode = z.string().regex(/^(?:[0-9]{6}|[a-f0-9]{32})$/);
const currentPassword = z.string().min(1).max(256);
const locale = localeSchema.default('tr');
const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export const registrationSchema = z.strictObject({
  firstName: name, lastName: name, email: emailSchema, password: newPassword,
  passwordConfirmation: newPassword, locale,
}).refine(input => input.password === input.passwordConfirmation, { path: ['passwordConfirmation'] });
export const accountProfileInput = z.strictObject({ firstName: name, lastName: name, locale: localeSchema });
export const accountProfileSchema = z.object({
  id: z.uuid(), email: emailSchema, firstName: name.nullable(), lastName: name.nullable(),
  locale: localeSchema, emailVerified: z.boolean(),
});
export const mailRequestSchema = z.strictObject({ email: emailSchema, locale });
export const tokenSchema = z.strictObject({ token });
export const resetPasswordSchema = tokenSchema.extend({
  code: factorCode.optional(),
  password: newPassword, passwordConfirmation: newPassword,
}).refine(input => input.password === input.passwordConfirmation, { path: ['passwordConfirmation'] });
export const revokeOthersSchema = z.union([
  z.strictObject({ currentPassword, code: factorCode }),
  z.strictObject({}),
]).default({});
export const changePasswordSchema = z.strictObject({
  code: factorCode.optional(),
  currentPassword, password: newPassword, passwordConfirmation: newPassword,
}).refine(input => input.password === input.passwordConfirmation && input.password !== input.currentPassword,
  { path: ['passwordConfirmation'] });
export const sessionsSchema = z.array(z.object({
  id: z.uuid(), createdAt: z.iso.datetime(), expiresAt: z.iso.datetime(), current: z.boolean(),
}));

const country = z.string().regex(/^[A-Z]{2}$/).refine(value => Boolean(whereAlpha2(value)));
const currency = z.string().regex(/^[A-Z]{3}$/).refine(value => Boolean(findCurrency(value)));
const timeZone = z.string().max(80).refine(value => {
  if (value === 'UTC') return true;
  if (!value.includes('/')) return false;
  try { new Intl.DateTimeFormat('en', { timeZone: value }); return true; }
  catch { return false; }
});
export const organizationProfileInput = z.strictObject({
  legalName: companyName, name: companyName, country, city: companyName, currency, timeZone,
  locale: localeSchema, activities: z.array(activitySchema).min(1).max(3).refine(items => new Set(items).size === items.length),
  registrationNumber: z.string().trim().min(1).max(80).nullable().optional(),
});
export const organizationProfileSchema = z.object({
  id: z.uuid(), name: companyName, legalName: companyName.nullable(), country: country.nullable(),
  city: companyName.nullable(), currency, timeZone, locale: localeSchema,
  activities: z.array(activitySchema), registrationNumber: z.string().nullable(), businessVerified: z.boolean(),
});
export const invitationInput = z.strictObject({ email: emailSchema, role: assignableRoleSchema, locale });
export const roleInput = z.strictObject({ role: assignableRoleSchema });
export const membersSchema = z.array(z.object({
  userId: z.uuid(), email: emailSchema, firstName: name.nullable(), lastName: name.nullable(), role: memberRoleSchema,
}));
export const invitationsSchema = z.array(z.object({
  id: z.uuid(), email: emailSchema, role: assignableRoleSchema,
  expiresAt: z.iso.datetime(), state: z.enum(['PENDING', 'REVOKED', 'ACCEPTED', 'EXPIRED']),
}));
export const acknowledgementSchema = z.object({ status: z.literal('accepted') });

export type Locale = z.infer<typeof localeSchema>;
export type Registration = z.infer<typeof registrationSchema>;
export type AccountProfileInput = z.infer<typeof accountProfileInput>;
export type MailRequest = z.infer<typeof mailRequestSchema>;
export type TokenInput = z.infer<typeof tokenSchema>;
export type ResetPassword = z.infer<typeof resetPasswordSchema>;
export type ChangePassword = z.infer<typeof changePasswordSchema>;
export type OrganizationProfileInput = z.infer<typeof organizationProfileInput>;
export type InvitationInput = z.infer<typeof invitationInput>;
export type RoleInput = z.infer<typeof roleInput>;
