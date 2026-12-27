import { z } from 'zod';

export const trustKind = z.enum(['ACCESS', 'EXPORT', 'CLOSURE', 'VULNERABILITY', 'PILOT_FEEDBACK']);
export const trustState = z.enum(['OPEN', 'REVIEW', 'HOLD', 'REJECTED', 'COMPLETED']);
export const trustSubmission = z.strictObject({
  id: z.uuid(), kind: trustKind, summary: z.string().trim().min(5).max(800),
});
export const trustDecision = z.strictObject({
  id: z.uuid(), revision: z.number().int().positive(),
  status: trustState.exclude(['OPEN']), response: z.string().trim().min(5).max(500),
});
export const trustCase = trustSubmission.extend({
  // Only server-created cases can carry this kind.
  kind: trustKind.or(z.literal('MARKET_SIGNAL')),
  status: trustState, revision: z.number().int().positive(), response: z.string().nullable(),
  createdAt: z.iso.datetime(), updatedAt: z.iso.datetime(),
});
export const trustExport = z.object({
  organizationId: z.uuid(),
  profile: z.object({
    id: z.uuid(), email: z.string(), firstName: z.string().nullable(), lastName: z.string().nullable(),
    locale: z.string(), createdAt: z.iso.datetime(),
  }),
  requests: trustCase.array(),
  policies: z.array(z.object({
    document: z.string(), version: z.number(), hash: z.string(), action: z.string(), createdAt: z.iso.datetime(),
  })),
  verification: z.array(z.object({
    level: z.number(), status: z.string(), scope: z.string(), reviewedAt: z.iso.datetime(), expiresAt: z.iso.datetime().nullable(),
  })),
});
