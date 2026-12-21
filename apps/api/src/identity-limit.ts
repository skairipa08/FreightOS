import type { PrismaClient } from '@prisma/client';
import { tokenDigest } from './account-tokens';

// Database time and one atomic increment across API replicas. No raw identifiers.
export async function allowAttempt(db: PrismaClient, subject: string, limit: number) {
  const key = tokenDigest(subject);
  const [row] = await db.$queryRaw<{ attempts: number }[]>`
    INSERT INTO "IdentityLimit" ("key", "expiresAt", attempts)
    VALUES (${key}, NOW() + INTERVAL '15 minutes', 1)
    ON CONFLICT ("key") DO UPDATE SET
      attempts = CASE WHEN "IdentityLimit"."expiresAt" <= NOW() THEN 1 ELSE "IdentityLimit".attempts + 1 END,
      "expiresAt" = CASE WHEN "IdentityLimit"."expiresAt" <= NOW() THEN EXCLUDED."expiresAt"
                         ELSE "IdentityLimit"."expiresAt" END
    RETURNING attempts`;
  if (row.attempts === 1) {
    await db.$executeRaw`DELETE FROM "IdentityLimit" WHERE "expiresAt" <= NOW()`;
  }
  return row.attempts <= limit;
}
