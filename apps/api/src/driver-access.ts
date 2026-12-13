import { NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { ApiRequest } from './http';
import { progress } from './manifest-execution';
import { marketActor } from './marketplace-access';

export async function assignedDriver(tx: Prisma.TransactionClient, request: ApiRequest) {
  const { organizationId, userId } = await marketActor(tx, request, 'carrier');
  const account = await tx.organizationMembership.findFirst({
    where: {
      organizationId,
      userId,
      role: 'DRIVER',
      user: { disabledAt: null, emailVerifiedAt: { not: null } },
      driver: { archivedAt: null, status: 'AVAILABLE' },
    },
    select: { driverId: true, driver: { select: { workEmail: true } }, user: { select: { email: true } } },
  });
  if (!account?.driverId || account.driver?.workEmail?.toLowerCase() !== account.user.email.toLowerCase())
    throw new NotFoundException();
  return account.driverId;
}

export async function requireDelivery(
  tx: Prisma.TransactionClient,
  request: ApiRequest,
  tripId: string,
  sequence?: number | null,
) {
  const driverId = await assignedDriver(tx, request);
  const plan = await tx.sharedPlan.findFirst({
    where: {
      organizationId: request.scope!.organizationId,
      driverId,
      tripId,
      trip: { driverId, status: { in: ['LOADING', 'IN_TRANSIT'] } },
      state: 'RUNNING',
    },
    select: { version: true, snapshot: true, events: { select: { detail: true }, orderBy: { version: 'asc' } } },
  });
  if (!plan) throw new NotFoundException();
  const { next } = progress(plan);
  const saved = plan.snapshot as { itinerary?: { key: string }[]; search: { best: { order: string[] } } };
  const key = saved.itinerary?.[next]?.key ?? saved.search.best.order[next];
  if (sequence !== next + 1 || !key?.startsWith('D')) throw new NotFoundException();
  return { key, version: plan.version };
}
