import type { PrismaClient } from '@prisma/client';
import { isIP } from 'node:net';
import { ipKeyGenerator } from 'express-rate-limit';
import { tokenDigest } from './account-tokens';

function address(value: string) {
  const candidate = value.startsWith('::ffff:') ? value.slice(7) : value;
  return isIP(candidate) && !candidate.includes('%') ? candidate : undefined;
}

// Only Caddy on the dedicated network overwrites this single-valued header.
// Neither X-Forwarded-For nor Forwarded is an authority.
export function clientBucket(peer: string, header: string | undefined, ingress?: string) {
  const socket = address(peer);
  if (!socket) return 'unknown';
  const origin = ingress === socket && header ? address(header) : undefined;
  return ipKeyGenerator(origin ?? socket);
}

export async function allowAttempt(db: PrismaClient, subject: string, limit: number) {
  const key = tokenDigest(subject);
  const prefix = key.slice(0, 2);
  const shard = parseInt(prefix, 16);
  // At most 256 * 512 rows. Serialize admission per shard across replicas.
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(20502, ${shard}::int)`;
    const lo = prefix.padEnd(64, '0');
    const hi = prefix.padEnd(64, 'f');
    const [row] = await tx.$queryRaw<{ attempts: number }[]>`
      UPDATE "IdentityLimit" SET attempts = LEAST(attempts + 1, ${limit + 1}::int)
      WHERE "key" = ${key} AND "expiresAt" > statement_timestamp()
      RETURNING attempts`;
    if (row) return row.attempts <= limit;
    await tx.$executeRaw`
      DELETE FROM "IdentityLimit" WHERE "key" IN (
        SELECT "key" FROM "IdentityLimit" WHERE "key" BETWEEN ${lo} AND ${hi}
          AND "expiresAt" <= statement_timestamp()
        ORDER BY "key" LIMIT 16 FOR UPDATE SKIP LOCKED
      )`;
    const admitted = await tx.$executeRaw`
      INSERT INTO "IdentityLimit" ("key", "expiresAt", attempts)
      SELECT ${key}, statement_timestamp() + INTERVAL '15 minutes', 1
      WHERE (SELECT count(*) FROM "IdentityLimit" WHERE "key" BETWEEN ${lo} AND ${hi}) < 512
      ON CONFLICT ("key") DO UPDATE SET attempts = 1, "expiresAt" = EXCLUDED."expiresAt"
      WHERE "IdentityLimit"."expiresAt" <= statement_timestamp()`;
    return admitted === 1;
  }, { maxWait: 1000, timeout: 2500 });
}
