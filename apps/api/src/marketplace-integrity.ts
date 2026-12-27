import { ForbiddenException, HttpException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import type { ApiRequest } from './http';
import type { AuditLogs } from './audit-logs';

type Tx = Prisma.TransactionClient;

const reasons = {
  IDENTITY_CHANGED: 'Şirket kimliği veya faaliyetleri değişti. Önceki doğrulama geçersiz. Belgeleri yeniden inceleyin.',
  BID_RATE: 'Hesap on dakikada 30 teklif revizyonuna ulaştı. İşlem geçmişini inceleyin.',
  LISTING_RATE: 'Hesap on dakikada 15 ilan revizyonuna ulaştı. İlanların ayrı işlere ait olduğunu inceleyin.',
};

// A signal requests human review. It never changes account standing or moves money.
export async function signal(tx: Tx, request: ApiRequest, audit: AuditLogs, reason: keyof typeof reasons) {
  const { organizationId, userId } = request.scope!;
  const summary = reasons[reason];
  const pending = await tx.trustRequest.findFirst({ where: {
    organizationId, userId, kind: 'MARKET_SIGNAL', summary, status: { in: ['OPEN', 'HOLD', 'REVIEW'] },
  }, select: { id: true } });
  const id = pending?.id ?? randomUUID();
  if (!pending) {
    await tx.trustRequest.create({ data: { id, organizationId, userId, kind: 'MARKET_SIGNAL', summary } });
    await audit.record(request, 'TRUST_REQUESTED', { resourceId: id }, tx);
  }
  await tx.securityEvent.create({ data: { actorId: userId, userId, organizationId, kind: reason, reference: id } });
}

// Count committed, append-only revisions inside the existing serializable write.
// Shared accounts cannot reset the window by switching tenants or API replicas.
export async function revisionBudget(tx: Tx, request: ApiRequest, audit: AuditLogs, type: 'BID' | 'LISTING') {
  const where = { actorId: request.scope!.userId, createdAt: { gt: new Date(Date.now() - 600_000) } };
  const count = type === 'BID' ? await tx.marketBidRevision.count({ where }) : await tx.marketListingRevision.count({ where });
  const threshold = type === 'BID' ? 30 : 15;
  if (count >= threshold * 2) throw new HttpException('İşlem sınırı aşıldı. Daha sonra tekrar deneyin.', 429);
  if (count + 1 === threshold) await signal(tx, request, audit, type === 'BID' ? 'BID_RATE' : 'LISTING_RATE');
}

export async function requireTradingPair(tx: Tx, shipper: string, carrier: string, userId: string, actingOrg: string) {
  const now = new Date();
  if (shipper === carrier || ![shipper, carrier].includes(actingOrg)) throw new ForbiddenException();
  const count = await tx.organization.count({ where: {
    marketplacePilot: true, businessVerifiedAt: { lte: now },
    OR: [
      { id: shipper, activities: { hasSome: ['SHIPPER', 'FORWARDER'] } },
      { id: carrier, activities: { hasSome: ['CARRIER', 'FORWARDER'] } },
    ],
  } });
  const other = actingOrg === carrier ? shipper : carrier;
  if (count !== 2 || await tx.organizationMembership.findUnique({
    where: { userId_organizationId: { userId, organizationId: other } }, select: { userId: true },
  })) throw new ForbiddenException();
}
