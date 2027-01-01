import { writeAudit } from './audit-logs';
import { createHash } from 'node:crypto';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import {
  billingPolicy,
  termSchema,
  type BillingPlan,
  type BillingPolicy,
  type BillingTerm,
} from '@freightos/contracts';
import type { Prisma } from '@prisma/client';
import type { ApiRequest } from './http';
import { istanbulMonthStartUtc, istanbulNextMonthStartUtc, istanbulPeriod } from './istanbul-time';

type Tx = Prisma.TransactionClient;
export const day = 86400000;
export function conflict(code: string): never {
  throw new ConflictException({ code, message: code });
}
export async function catalog(tx: Tx) {
  const row = await tx.billingCatalog.findFirstOrThrow({ orderBy: { version: 'desc' } });
  return { version: row.version, policy: billingPolicy.parse(row.policy) };
}
export function inLaunchYear(launch: string | null, now: Date) {
  if (!launch) return false;
  const start = new Date(launch),
    end = new Date(start);
  end.setUTCFullYear(start.getUTCFullYear() + 1);
  return start <= now && now < end;
}
export function contractEnd(start: Date, yearly: boolean) {
  const end = new Date(start);
  end.setUTCDate(1);
  end.setUTCMonth(end.getUTCMonth() + (yearly ? 12 : 1));
  const last = new Date(end);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  end.setUTCDate(Math.min(start.getUTCDate(), last.getUTCDate()));
  return end;
}
export async function usage(tx: Tx, organizationId: string, now = new Date()) {
  const period = istanbulPeriod(now);
  const from = istanbulMonthStartUtc(period);
  const to = istanbulNextMonthStartUtc(period);
  const [vehicles, listings, files, counters] = await Promise.all([
    tx.vehicle.count({ where: { organizationId, archivedAt: null, type: { not: 'TRAILER' } } }),
    tx.marketplaceListing.count({
      where: { organizationId, publishedAt: { gte: from, lt: to } },
    }),
    tx.documentVersion.aggregate({
      where: { organizationId, NOT: { storageKey: { startsWith: 'PURGED_ANONYMIZED:' } } },
      _sum: { sizeBytes: true },
    }),
    tx.billingUsage.findUnique({ where: { organizationId_period: { organizationId, period } } }),
  ]);
  return {
    period,
    vehicles,
    listings,
    storage: files._sum.sizeBytes ?? 0,
    api: counters?.api ?? 0,
    sms: counters?.sms ?? 0,
  };
}
export const lanes = ['carrier', 'shipper'] as const;
export async function access(tx: Tx, organizationId: string, p: BillingPolicy, now = new Date()) {
  return Promise.all(
    lanes.map(async (lane) => {
      const entry = await tx.billingEntry.findFirst({
        where: { organizationId, kind: lane },
        orderBy: { createdAt: 'desc' },
      });
      if (entry?.endsAt && entry.endsAt > now) {
        const term = termSchema.parse(entry.payload);
        return { program: term.program, plan: term.plan, endsAt: entry.endsAt };
      }
      const free = p.plans.find((x) => x.lane === lane && x.monthly === 0);
      const plan: BillingPlan = free ?? {
        lane,
        name: 'Inactive',
        max: 1,
        monthly: 0,
        features: [],
        api: 0,
        sms: 0,
        storage: 0,
      };
      return { program: entry ? 'expired' : 'available', plan, endsAt: null };
    }),
  );
}
export function resourceLimit(rows: { plan: BillingPlan; endsAt: Date | null }[], key: 'storage' | 'sms' | 'api') {
  const active = rows.filter((x) => x.endsAt !== null);
  const limits = (active.length ? active : rows).map((x) => x.plan[key]);
  return limits.includes(null) ? null : Math.max(0, ...limits.map((n) => n ?? 0));
}
export async function saveTerm(
  tx: Tx,
  organizationId: string,
  actorId: string,
  version: number,
  term: BillingTerm,
  endsAt: Date,
  key: string,
) {
  return tx.billingEntry.create({
    data: {
      organizationId,
      actorId,
      version,
      kind: term.plan.lane,
      key: key + '-' + term.plan.lane,
      payload: term,
      endsAt,
    },
  });
}
async function claim(tx: Tx, organizationId: string, identity: string) {
  const hash = createHash('sha256').update(identity).digest('hex');
  const row = await tx.billingClaim.upsert({
    where: { identity: hash },
    create: { identity: hash, organizationId },
    update: { identity: hash },
  });
  if (row.organizationId !== organizationId) conflict('BUSINESS_ALREADY_ENROLLED');
}
export async function activate(
  tx: Tx,
  organizationId: string,
  actorId: string,
  program: 'trial' | 'solo' | 'pilot',
  now = new Date(),
  overrideEnd?: Date,
  pilotOverride = false,
) {
  const { version, policy: p } = await catalog(tx);
  const previous = await tx.billingEntry.findMany({ where: { organizationId, kind: { in: [...lanes] } } });
  if (
    previous.length &&
    !pilotOverride &&
    program !== 'pilot' &&
    !(program === 'solo' && previous.every((x) => termSchema.parse(x.payload).program === 'trial'))
  )
    conflict('ALREADY_ACTIVATED');
  const org = await tx.organization.findUniqueOrThrow({
    where: { id: organizationId },
    include: { memberships: { where: { role: 'OWNER' } } },
  });
  const duration = p[program === 'pilot' ? 'pilotDays' : program === 'solo' ? 'soloDays' : 'trialDays'];
  const endsAt = overrideEnd ?? new Date(now.getTime() + duration * day);
  if (endsAt <= now && (program === 'pilot' || pilotOverride)) conflict('INVALID_DATES');
  if (program === 'solo') {
    if (!pilotOverride && p.soloEnrollmentPaused) conflict('SOLO_ENROLLMENT_PAUSED');
    const fleet = await tx.vehicle.findMany({
      where: { organizationId, type: { not: 'TRAILER' }, archivedAt: null },
    });
    if (
      (!pilotOverride && (!inLaunchYear(p.launch, now) || org.createdAt < new Date(p.launch!))) ||
      !org.activities.includes('CARRIER') ||
      fleet.length !== 1 ||
      !org.businessVerifiedAt ||
      !org.registrationNumber ||
      !org.country ||
      !org.memberships.length
    )
      conflict('SOLO_INELIGIBLE');
    if ((await tx.vehicle.count({ where: { organizationId, type: { not: 'TRAILER' } } })) !== 1)
      conflict('SOLO_FLEET_HISTORY');
    await claim(tx, organizationId, 'plate:' + fleet[0].plateCountry + fleet[0].plateKey);
  }
  if (program !== 'pilot') {
    for (const owner of org.memberships) await claim(tx, organizationId, 'owner:' + owner.userId);
    if (org.businessVerifiedAt && org.registrationNumber && org.country)
      await claim(
        tx,
        organizationId,
        'company:' + org.country + org.registrationNumber.toUpperCase().replace(/[^A-Z0-9]/g, ''),
      );
  }
  for (const lane of lanes) {
    if (program === 'solo' && lane === 'shipper') continue;
    const plan: BillingPlan =
      program === 'solo'
        ? p.plans.find((x) => x.lane === 'carrier')!
        : { ...p.premium, lane, name: program, max: null, monthly: 0 };
    await saveTerm(
      tx,
      organizationId,
      actorId,
      version,
      { program, plan, currency: p.currency, yearly: false, total: 0 },
      endsAt,
      program === 'pilot' || pilotOverride ? 'pilot-' + crypto.randomUUID() : 'activation-' + program,
    );
  }
}
export async function protectSolo(tx: Tx, organizationId: string, now = new Date()) {
  const last = await tx.billingEntry.findFirst({
    where: { organizationId, kind: 'carrier' },
    orderBy: { createdAt: 'desc' },
  });
  if (last?.endsAt && last.endsAt > now && termSchema.parse(last.payload).program === 'solo')
    conflict('SOLO_VEHICLE_LOCKED');
}
export function legalAllowed(policy: BillingPolicy, key: keyof BillingPolicy['legal']) {
  return policy.legal[key] && process.env['LEGAL_APPROVAL_' + key.toUpperCase()] === 'true';
}
export async function enforce(
  tx: Tx,
  request: ApiRequest,
  feature: 'fleet' | 'publish' | 'matching' | 'storage',
  increment = 1,
) {
  const { organizationId, userId } = request.scope!;
  const { policy } = await catalog(tx);
  const rows = await access(tx, organizationId, policy);
  const used = await usage(tx, organizationId);
  const apiLimit = resourceLimit(rows, 'api');
  if (apiLimit !== null && used.api > apiLimit) conflict('API_LIMIT');
  if (feature === 'storage') {
    const limit = resourceLimit(rows, 'storage');
    if (limit !== null && used.storage + increment > limit) conflict('STORAGE_LIMIT');
    return;
  }
  const lane = feature === 'publish' ? 'shipper' : 'carrier';
  const row = rows.find((x) => x.plan.lane === lane)!;
  if (lane === 'carrier' && row.program === 'available') {
    if (await tx.billingEntry.findFirst({ where: { organizationId, kind: 'shipper' } }))
      conflict('CARRIER_PLAN_REQUIRED');
    await activate(tx, organizationId, userId, 'trial');
    await writeAudit(tx, { requestId: request.requestId, actorId: userId, organizationId, action: 'BILLING_CHANGED' });
    if (!policy.premium.features.includes(feature)) throw new ForbiddenException();
    return;
  }
  if (row.program === 'solo') {
    const org = await tx.organization.findUniqueOrThrow({ where: { id: organizationId } });
    if (!org.businessVerifiedAt) conflict('SOLO_VERIFICATION_REQUIRED');
    if (feature === 'fleet' && increment > 0) conflict('SOLO_VEHICLE_LOCKED');
  }
  if (!row.plan.features.includes(feature))
    throw new ForbiddenException({ code: 'FEATURE_DISABLED', message: 'Feature disabled' });
  const current = lane === 'carrier' ? used.vehicles : used.listings;
  if (feature !== 'matching' && row.plan.max !== null && current + increment > row.plan.max)
    conflict('PLAN_LIMIT');
}

export function isolatedLegalTest(env: NodeJS.ProcessEnv = process.env) {
  if (env.NODE_ENV !== 'test' || !env.DATABASE_URL) return false;
  const db = URL.parse(env.DATABASE_URL);
  return !!db && ['postgres:', 'postgresql:'].includes(db.protocol)
    && ['localhost', '127.0.0.1', '[::1]'].includes(db.hostname)
    && db.pathname === '/freightos_test';
}

export function requireApproval(policy: BillingPolicy, key: keyof BillingPolicy['legal']) {
  if (!isolatedLegalTest() && !legalAllowed(policy, key)) throw new ForbiddenException();
}

export async function requireLegal(tx: Tx, rfq: boolean, binding = false) {
  const { policy } = await catalog(tx);
  requireApproval(policy, rfq ? 'rfq' : 'marketplace');
  if (binding) requireApproval(policy, 'bindingBookings');
}
