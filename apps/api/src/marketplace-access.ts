import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { Organization, Prisma } from '@prisma/client';
import type { ApiRequest } from './http';
import { isolatedLegalTest, requireLegal } from './billing-policy';
import { requireAccepted } from './trust-policies';
import { requireVerified } from './trust-verification';
import { operationConflict } from './operations-store';

export const companyFields = { id: true, name: true, businessVerifiedAt: true } as const;
export const company = (row: Pick<Organization, 'id' | 'name' | 'businessVerifiedAt'>) =>
  ({ id: row.id, name: row.name, verified: !!row.businessVerifiedAt });

export function marketplaceProfile(row: Pick<Organization, 'marketplacePilot' | 'activities' | 'businessVerifiedAt'>) {
  return { enabled: row.marketplacePilot, shipper: row.activities.includes('SHIPPER') || row.activities.includes('FORWARDER'),
    carrier: row.activities.includes('CARRIER') || row.activities.includes('FORWARDER'), verified: !!row.businessVerifiedAt };
}

export async function pilotActor(tx: Prisma.TransactionClient, request: ApiRequest, as?: 'shipper' | 'carrier') {
  const scope = request.scope!;
  const row = await tx.organization.findFirst({
    where: { id: scope.organizationId, memberships: { some: { userId: scope.userId } } },
    select: { marketplacePilot: true, activities: true, businessVerifiedAt: true },
  });
  if (!row) throw new NotFoundException();
  const profile = marketplaceProfile(row);
  if (!profile.enabled || (!profile.shipper && !profile.carrier) || (as && !profile[as])) throw new ForbiddenException();
  return { ...profile, organizationId: scope.organizationId, userId: scope.userId };
}

export async function marketActor(tx: Prisma.TransactionClient, request: ApiRequest, as?: 'shipper' | 'carrier') {
  const actor = await pilotActor(tx, request, as);
  if (!isolatedLegalTest()) {
    await requireLegal(tx, false);
    await requireAccepted(tx, request);
  }
  await requireVerified(tx, request, actor.carrier);
  return actor;
}

export const availableListing = (organizationId: string, now: Date): Prisma.MarketplaceListingWhereInput => ({
  status: 'PUBLISHED', organizationId: { not: organizationId }, organization: { marketplacePilot: true },
  deadline: { gt: now }, OR: [{ recipientId: null }, { recipientId: organizationId }],
});

export function listingOpen(row: { status: string; deadline: Date }, now = new Date()) {
  if (row.status !== 'PUBLISHED' || row.deadline <= now) operationConflict('MARKET_LISTING_CLOSED', 'İlan şu anda teklif almıyor.');
}

export function notice(tx: Prisma.TransactionClient, organizationId: string, kind: string, resourceId: string) {
  return tx.marketNotice.create({ data: { organizationId, kind, resourceId } });
}
