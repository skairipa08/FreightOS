import { PrismaClient } from '@prisma/client';
import assert from 'node:assert/strict';

export async function elevateForTest(db: PrismaClient, userId: string) {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/freightos_test');
  const sessions = await db.session.findMany({ where: { userId, revokedAt: null } });
  assert.ok(sessions.length);
  for (const { id } of sessions) {
    const expiresAt = new Date(Date.now() + 600000);
    await db.securityElevation.upsert({
      where: { sessionId: id },
      create: { sessionId: id, expiresAt },
      update: { expiresAt },
    });
  }
}
