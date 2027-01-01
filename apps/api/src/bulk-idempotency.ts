import { createHash } from 'node:crypto';
import { ConflictException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

export function hashBulkPayload(payload: unknown): string {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

export async function runWithBulkIdempotency<T>(
  tx: Prisma.TransactionClient,
  params: {
    organizationId: string;
    scope: string;
    idempotencyKey: string;
    payload: unknown;
    actorId: string;
    conflictCode?: string;
  },
  fn: () => Promise<T>,
): Promise<T> {
  const payloadHash = hashBulkPayload(params.payload);
  const existing = await tx.bulkOperationIdempotency.findUnique({
    where: {
      organizationId_scope_idempotencyKey: {
        organizationId: params.organizationId,
        scope: params.scope,
        idempotencyKey: params.idempotencyKey,
      },
    },
  });
  if (existing) {
    if (existing.payloadHash !== payloadHash) {
      throw new ConflictException(params.conflictCode ?? 'BULK_IDEMPOTENCY_KEY_CONFLICT');
    }
    return existing.responseJson as T;
  }
  const result = await fn();
  await tx.bulkOperationIdempotency.create({
    data: {
      organizationId: params.organizationId,
      scope: params.scope,
      idempotencyKey: params.idempotencyKey,
      payloadHash,
      responseJson: result as Prisma.InputJsonValue,
      actorId: params.actorId,
    },
  });
  return result;
}
