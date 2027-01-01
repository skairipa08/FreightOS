import { requireAccepted } from './trust-policies';
import { requireTrustAdmin, requireDualApproval } from './trust-security';
import { Body, Controller, ForbiddenException, Get, Inject, Module, Post, Req } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  adminCommand,
  customerCommand,
  publicPricing,
  termSchema,
  termPrice,
  type BillingTerm,
} from '@freightos/contracts';
import type { z } from 'zod';
import { AuditLogs } from './audit-logs';
import { AuthorizationModule, OrganizationAccess } from './authorization';
import { istanbulPeriod } from './istanbul-time';
import {
  access,
  activate,
  catalog,
  conflict,
  contractEnd,
  inLaunchYear,
  lanes,
  isolatedLegalTest,
  requireApproval,
  resourceLimit,
  saveTerm,
  usage,
} from './billing-policy';
import { analytics } from './billing-report';
import { computeUnitEconomics, reconcileSupplierBill, recordMeterEvent } from './unit-economics';
import { CONFIG, ConfigModule, type Config } from './config';
import { buildOperationsReadinessSnapshot } from './operations-readiness';
import { LiveDataModule } from './live-data/controller';
import { LiveDataService } from './live-data/service';
import { Database, DatabaseModule } from './database';
import { canonical, json } from './finance-estimates';
import { SchemaPipe, type ApiRequest } from './http';
import { OperationsStore, OperationsStoreModule } from './operations-store';

type Admin = z.infer<typeof adminCommand>;
type Customer = z.infer<typeof customerCommand>;
type Tx = Prisma.TransactionClient;
const internal = ['infrastructure', 'acquisition', 'partner', 'catalog', 'command', 'sms'];
const isAdmin = (id: string) =>
  !!process.env.BILLING_ADMIN_USER_IDS?.split(',')
    .map((x) => x.trim())
    .includes(id);

@Controller('billing')
class BillingController {
  constructor(
    @Inject(CONFIG) private readonly config: Config,
    private db: Database,
    private store: OperationsStore,
    private audit: AuditLogs,
    private liveData: LiveDataService,
  ) {}
  @Get('pricing')
  async pricing() {
    const { version, policy } = await catalog(this.db);
    return publicPricing.parse({ ...policy, version });
  }

  @Get()
  @OrganizationAccess('settings')
  dashboard(@Req() req: ApiRequest) {
    const { organizationId, userId } = req.scope!;
    return this.db.$transaction(
      async (tx) => {
        const { policy, version } = await catalog(tx);
        const [history, rows, used, org] = await Promise.all([
          tx.billingEntry.findMany({
            where: { organizationId, kind: { notIn: internal } },
            orderBy: { createdAt: 'desc' },
          }),
          access(tx, organizationId, policy),
          usage(tx, organizationId),
          tx.organization.findUniqueOrThrow({ where: { id: organizationId } }),
        ]);
        return {
          admin: isAdmin(userId),
          pricing: publicPricing.parse({ ...policy, version }),
          history: history.map(({ id, kind, payload, createdAt, endsAt, version }) => ({
            id,
            kind,
            payload,
            createdAt,
            endsAt,
            version,
          })),
          access: rows,
          usage: used,
          activated: history.some((e) => lanes.some((l) => e.kind === l)),
          soloEligible:
            !policy.soloEnrollmentPaused &&
            inLaunchYear(policy.launch, new Date()) &&
            org.createdAt >= new Date(policy.launch!) &&
            org.activities.includes('CARRIER') &&
            !!org.businessVerifiedAt &&
            !!org.registrationNumber &&
            !!org.country &&
            used.vehicles === 1 &&
            (await tx.vehicle.count({ where: { organizationId, type: { not: 'TRAILER' } } })) === 1 &&
            history
              .filter((e) => lanes.some((l) => e.kind === l))
              .every((e) => termSchema.parse(e.payload).program === 'trial'),
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  @Get('export')
  @OrganizationAccess('settings')
  exportData(@Req() req: ApiRequest) {
    const { organizationId } = req.scope!;
    const where = { organizationId };
    return this.db.$transaction(
      async (tx) => {
        const freight = await tx.freightListing.findMany({ where });
        const trips = await tx.trip.findMany({ where });
        const vehicles = await tx.vehicle.findMany({ where });
        const listings = await tx.marketplaceListing.findMany({ where });
        const finance = await tx.financeEntry.findMany({ where });
        const billing = await tx.billingEntry.findMany({
          where: { organizationId, kind: { notIn: internal } },
          select: { kind: true, payload: true, createdAt: true, endsAt: true },
        });
        await this.audit.record(req, 'BILLING_CHANGED', { organizationId }, tx);
        return { freight, trips, vehicles, listings, finance, billing };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  @Get('admin')
  @OrganizationAccess('settings')
  async center(@Req() req: ApiRequest) {
    if (!isAdmin(req.scope!.userId)) {
      await this.audit.denied(req);
      throw new ForbiddenException();
    }
    await requireTrustAdmin(this.db,req);
    const { policy, version } = await catalog(this.db);
    const requests = await this.db.billingEntry.findMany({
      where: { kind: 'request' },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    let dbReady = false;
    try {
      await this.db.checkReadiness();
      dbReady = true;
    } catch {
      dbReady = false;
    }
    let liveDataSnapshot;
    if (dbReady) {
      try {
        liveDataSnapshot = await this.liveData.getSnapshot();
      } catch {
        liveDataSnapshot = undefined;
      }
    }
    return {
      policy,
      version,
      requests,
      ...(await analytics(this.db, policy.currency)),
      unitEconomics: await computeUnitEconomics(this.db, policy),
      operationsStatus: buildOperationsReadinessSnapshot(this.config, dbReady, process.env, liveDataSnapshot),
    };
  }

  @Post()
  @OrganizationAccess('settings')
  customer(@Req() req: ApiRequest, @Body(new SchemaPipe(customerCommand)) input: Customer) {
    return this.execute(req, input, false);
  }

  @Post('admin')
  @OrganizationAccess('settings')
  async admin(@Req() req: ApiRequest, @Body(new SchemaPipe(adminCommand)) input: Admin) {
    if (!isAdmin(req.scope!.userId)) {
      await this.audit.denied(req);
      throw new ForbiddenException();
    }
    return this.execute(req, input, true);
  }

  private async execute(req: ApiRequest, c: Admin | Customer, admin: boolean) {
    try {
      return await this.store.write(req, 'settings', async (tx, scope) => {
        if (admin) await requireTrustAdmin(tx,req);
        const organizationId = 'organizationId' in c ? c.organizationId : scope;
        const actorId = req.scope!.userId;
        const key = (admin ? 'admin:' : 'owner:') + c.key;
        const prior = await tx.billingEntry.findUnique({ where: { organizationId_key: { organizationId, key } } });
        if (prior) {
          if (prior.actorId !== actorId || canonical(prior.payload) !== canonical(c)) conflict('KEY_REUSED');
          return { id: prior.id };
        }
        if (admin) {
          const payload = Object.fromEntries(Object.entries(c).filter(([field]) => field !== 'key'));
          await requireDualApproval(tx, req, 'billing', payload);
        }
        if (!(await tx.organization.findUnique({ where: { id: organizationId } })))
          conflict('UNKNOWN_ORGANIZATION');
        const { policy, version } = await catalog(tx);
        const now = new Date();
        const event = await tx.billingEntry.create({
          data: { organizationId, actorId, version, key, kind: 'command', payload: json(c) },
        });
        const record = (kind: string, payload: unknown, endsAt?: Date, unique = event.id) =>
          tx.billingEntry.create({
            data: {
              organizationId,
              actorId,
              version,
              key: kind + ':' + unique,
              kind,
              payload: json(payload),
              endsAt,
            },
          });
        switch (c.action) {
          case 'catalog':
            if (version !== c.version) conflict('STALE_CATALOG');
            await tx.billingCatalog.create({ data: { policy: json(c.policy) } });
            break;
          case 'soloEnrollment': {
            const next = { ...policy, soloEnrollmentPaused: c.paused };
            await tx.billingCatalog.create({ data: { policy: json(next) } });
            await record('soloEnrollment', { paused: c.paused, reason: c.reason, previousPaused: policy.soloEnrollmentPaused });
            break;
          }
          case 'meter': {
            await recordMeterEvent(tx, {
              ...c.event,
              organizationId: c.event.isSharedOverhead ? null : (c.event.organizationId ?? null),
            });
            break;
          }
          case 'reconcileBill': {
            await reconcileSupplierBill(tx, actorId, c.bill);
            break;
          }
          case 'pilot': {
            const start = c.start ? new Date(c.start) : now;
            const end = c.end ? new Date(c.end) : undefined;
            if (start > now || (end && end <= now)) conflict('INVALID_DATES');
            await activate(tx, organizationId, actorId, c.solo ? 'solo' : 'pilot', start, end, true);
            await record('pilotDates', { start, end, solo: c.solo });
            break;
          }
          case 'activate':
            await activate(tx, organizationId, actorId, c.program);
            break;
          case 'cancel': {
            const active = (await access(tx, organizationId, policy)).find((x) => x.plan.lane === c.lane);
            if (!active?.endsAt) conflict('NO_ACTIVE_TERM');
            await saveTerm(
              tx,
              organizationId,
              actorId,
              version,
              { plan: active.plan, currency: policy.currency, total: 0, program: 'cancelled', yearly: false },
              now,
              event.id,
            );
            break;
          }
          case 'request': {
            const plan = policy.plans.find((x) => x.lane === c.lane && x.name === c.name);
            if (!plan || version !== c.version) conflict('STALE_CATALOG');
            if (plan.max !== null && plan.max < c.capacity) conflict('PLAN_LIMIT');
            const coupon = policy.codes.find((x) => x.code === c.code);
            if (
              c.code &&
              (!coupon ||
                new Date(coupon.expires) <= now ||
                (coupon.customer && coupon.customer !== organizationId) ||
                coupon.referrer === organizationId)
            )
              conflict('INVALID_CODE');
            const total =
              plan.monthly === null
                ? null
                : termPrice(plan.monthly, c.yearly, policy.annualDiscount, coupon?.discount);
            await record('request', { ...c, total, currency: policy.currency });
            if (total === 0)
              await record(
                'offer',
                { plan, total, currency: policy.currency, yearly: c.yearly, program: 'contract', code: c.code },
                coupon ? new Date(coupon.expires) : undefined,
              );
            break;
          }
          case 'approve': {
            const pending = await tx.billingEntry.findFirst({
              where: { organizationId, kind: 'request', id: c.request },
            });
            if (!pending || pending.version !== version) conflict('STALE_REQUEST');
            const input = pending.payload as Prisma.JsonObject;
            const plan = policy.plans.find((p) => p.name === input.name && p.lane === input.lane);
            if (!plan || typeof input.total !== 'number' || input.total <= 0) conflict('CUSTOM_OFFER_REQUIRED');
            const coupon = policy.codes.find((x) => x.code === input.code);
            if (coupon && new Date(coupon.expires) <= now) conflict('INVALID_CODE');
            await record(
              'offer',
              {
                plan,
                currency: policy.currency,
                yearly: input.yearly,
                total: input.total,
                program: 'contract',
                code: input.code,
              },
              coupon ? new Date(coupon.expires) : undefined,
              pending.id,
            );
            break;
          }
          case 'offer':
            if (c.plan.monthly === null || new Date(c.validUntil) <= now) conflict('INVALID_OFFER');
            await record(
              'offer',
              {
                plan: c.plan,
                currency: c.currency,
                yearly: c.yearly,
                total: termPrice(c.plan.monthly, c.yearly, policy.annualDiscount),
                program: 'contract',
              },
              new Date(c.validUntil),
            );
            break;
          case 'accept': {
            const entry = await tx.billingEntry.findFirst({
              where: { organizationId, id: c.offer, kind: 'offer' },
            });
            if (!entry || (entry.endsAt && entry.endsAt <= now) || entry.version !== version)
              conflict('STALE_OFFER');
            const { code, ...terms } = entry.payload as Prisma.JsonObject;
            const term: BillingTerm = termSchema.parse(terms);
            if (term.total > 0) requireApproval(policy, 'paidSubscriptions');
            if ((term.total > 0 || term.plan.lane === 'shipper') && !isolatedLegalTest()) await requireAccepted(tx, req);
            if (term.plan.lane === 'shipper') requireApproval(policy, 'marketplace');
            const used = await usage(tx, organizationId);
            const count = term.plan.lane === 'carrier' ? used.vehicles : used.listings;
            if (term.plan.max !== null && count > term.plan.max) conflict('DOWNGRADE_LIMIT');
            if (typeof code === 'string') {
              const coupon = policy.codes.find((x) => x.code === code);
              if (!coupon || new Date(coupon.expires) <= now) conflict('INVALID_CODE');
              await record('redemption', { code, referrer: coupon.referrer }, undefined, code);
            }
            await saveTerm(tx, organizationId, actorId, version, term, contractEnd(now, term.yearly), entry.id);
            await record('accepted', { offer: entry.id }, undefined, entry.id);
            break;
          }
          case 'record':
            await postLedger(tx, organizationId, c, now, record);
            break;
        }
        await this.audit.record(req, 'BILLING_CHANGED', { organizationId, resourceId: event.id }, tx);
        return { id: event.id };
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') conflict('ALREADY_RECORDED');
      throw e;
    }
  }
}

async function postLedger(
  tx: Tx,
  organizationId: string,
  c: Extract<Admin, { action: 'record' }>,
  now: Date,
  record: (kind: string, payload: unknown, end?: Date, unique?: string) => Promise<unknown>,
) {
  if (c.category === 'sms') {
    const period = istanbulPeriod(now);
    const key = { organizationId, period };
    const limit = resourceLimit(await access(tx, organizationId, (await catalog(tx)).policy), 'sms');
    if (c.amount > 2147483647) conflict('SMS_LIMIT');
    const row = await tx.billingUsage.upsert({
      where: { organizationId_period: key },
      create: { ...key, sms: c.amount },
      update: { sms: { increment: c.amount } },
    });
    if (limit !== null && row.sms > limit) conflict('SMS_LIMIT');
    await recordMeterEvent(tx, {
      idempotencyKey: `sms:${organizationId}:${c.reference}`,
      organizationId,
      category: 'sms',
      units: c.amount,
      unitLabel: 'message',
      rateMinor: null,
      currency: null,
      basis: 'measured',
      source: 'billing-ledger:sms',
      sourceDate: now.toISOString(),
      isSharedOverhead: false,
    });
  }
  await record(
    c.category,
    { amount: c.amount, currency: c.currency, reference: c.reference },
    undefined,
    c.reference,
  );
}
@Module({
  imports: [ConfigModule, AuthorizationModule, DatabaseModule, OperationsStoreModule, LiveDataModule],
  controllers: [BillingController],
})
export class BillingModule {}
