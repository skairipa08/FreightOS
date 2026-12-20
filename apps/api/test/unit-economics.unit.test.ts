import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  BRAND_CONFIG,
  auditPricingBoundaries,
  billingPolicy,
  defaultSoloScenarios,
  planFor,
  termPrice,
} from '@freightos/contracts';
import {
  aggregateMeterEvents,
  calculateMeterCost,
  reconcileSupplierBill,
  recordMeterEvent,
} from '../src/unit-economics';
import { activate } from '../src/billing-policy';

const sql = readFileSync('prisma/migrations/202612160003_billing/migration.sql', 'utf8');
const rawSeed = JSON.parse(sql.split("VALUES ('")[1].split("');")[0]);

test('legacy BillingCatalog JSON parses safely with PR-03 defaults and preserves approved pricing', () => {
  const policy = billingPolicy.parse(rawSeed);
  assert.equal(policy.soloEnrollmentPaused, false);
  assert.equal(policy.soloBudgetAlertMinor, null);
  assert.equal(policy.soloScenarios.length, defaultSoloScenarios.length);
  assert.ok(policy.soloScenarios.every((s) => s.isExample));

  const users = new Set(policy.soloScenarios.map((s) => s.activeUsers));
  assert.deepEqual([...users].sort((a, b) => a - b), [500, 1000, 5000]);

  const rates = new Set(policy.soloScenarios.map((s) => s.monthlyCostPerUserMinor));
  assert.deepEqual([...rates].sort((a, b) => a - b), [2500, 7500]);

  // Approved pricing boundaries preserved
  assert.equal(planFor(policy.plans, 'carrier', 1)?.monthly, 49900);
  assert.equal(planFor(policy.plans, 'carrier', 5)?.monthly, 150000);
  assert.equal(planFor(policy.plans, 'carrier', 10)?.monthly, 300000);
  assert.equal(planFor(policy.plans, 'carrier', 30)?.monthly, 750000);
  assert.equal(planFor(policy.plans, 'carrier', 31)?.monthly, null);
  assert.equal(termPrice(49900, true, policy.annualDiscount), 479040);

  // Centralized brand config preserves commission-free marketplace
  assert.equal(BRAND_CONFIG.name, 'FreightOS');
  assert.equal(BRAND_CONFIG.status, 'provisional_codename');
  assert.equal(BRAND_CONFIG.customAssetsApproved, false);
  assert.equal(BRAND_CONFIG.commission.baseMarketplaceRate, 0);
});

test('pricing boundary audit reflects approved 120-day pilot and 2-listing shipper Free limit', () => {
  const legacyPolicy = billingPolicy.parse(rawSeed);
  const legacyCodes = new Set(auditPricingBoundaries(legacyPolicy).map((f) => f.code));
  assert.ok(!legacyCodes.has('PILOT_DAYS_CONFLICT')); // 120 is approved
  assert.ok(legacyCodes.has('SHIPPER_FREE_LIMIT_CONFLICT')); // legacy seed had 5, approved is 2

  const updatedPolicy = billingPolicy.parse({
    ...rawSeed,
    plans: rawSeed.plans.map((p: { lane: string; name: string }) =>
      p.lane === 'shipper' && p.name === 'Free' ? { ...p, max: 2 } : p,
    ),
  });
  const codes = new Set(auditPricingBoundaries(updatedPolicy).map((f) => f.code));
  assert.ok(!codes.has('PILOT_DAYS_CONFLICT'));
  assert.ok(!codes.has('SHIPPER_FREE_LIMIT_CONFLICT'));
  assert.ok(codes.has('LAUNCH_DATE_UNSET'));
  assert.ok(codes.has('SOLO_BUDGET_ALERT_UNSET'));
  assert.ok(codes.has('PAID_SUBSCRIPTIONS_CLOSED'));
});

test('unknown rates stay null and are never counted as zero in cost aggregation', () => {
  assert.deepEqual(calculateMeterCost(120, null, null), {
    rateMinor: null,
    costMinor: null,
    currency: null,
  });
  assert.deepEqual(calculateMeterCost(10, 50, 'TRY'), {
    rateMinor: 50,
    costMinor: 500n,
    currency: 'TRY',
  });
  assert.throws(() => calculateMeterCost(10, 50, null), /CURRENCY_REQUIRED_WITH_RATE/);

  const summary = aggregateMeterEvents(
    [
      {
        organizationId: 'org-a',
        category: 'routing',
        units: 100,
        costMinor: 500,
        currency: 'TRY',
        basis: 'measured',
        isSharedOverhead: false,
      },
      {
        organizationId: 'org-a',
        category: 'traffic',
        units: 50,
        costMinor: null,
        currency: null,
        basis: 'measured',
        isSharedOverhead: false,
      },
      {
        organizationId: 'org-b',
        category: 'sms',
        units: 20,
        costMinor: 300,
        currency: 'TRY',
        basis: 'allocated',
        isSharedOverhead: false,
      },
      {
        organizationId: null,
        category: 'compute',
        units: 1,
        costMinor: 1000,
        currency: 'TRY',
        basis: 'estimated',
        isSharedOverhead: true,
      },
      {
        organizationId: 'org-b',
        category: 'storage',
        units: 10,
        costMinor: 200,
        currency: 'EUR', // different currency -> treated as unknown for TRY summary
        basis: 'measured',
        isSharedOverhead: false,
      },
    ],
    'TRY',
  );

  assert.equal(summary.serviceCostMinor.measured, 500);
  assert.equal(summary.serviceCostMinor.allocated, 300);
  assert.equal(summary.serviceCostMinor.estimated, 1000);
  assert.equal(summary.serviceCostMinor.directTotal, 800);
  assert.equal(summary.serviceCostMinor.sharedOverhead, 1000);
  assert.equal(summary.serviceCostMinor.knownTotal, 1800);
  assert.equal(summary.unknownEventCount, 2);
  assert.equal(summary.unknownUnitsByCategory.traffic, 50);
  assert.equal(summary.unknownUnitsByCategory.storage, 10);
  assert.equal(summary.byTenant.length, 2);
  assert.equal(summary.byTenant[0].organizationId, 'org-a');
  assert.equal(summary.byTenant[0].knownCostMinor, 500);
  assert.equal(summary.byTenant[0].unknownEvents, 1);
});

test('idempotent metering prevents duplicate records on retry', async () => {
  const rows = new Map<string, { id: string }>();
  const tx = {
    serviceMeterEvent: {
      findUnique: async ({ where }: { where: { idempotencyKey: string } }) =>
        rows.get(where.idempotencyKey) ?? null,
      create: async ({ data }: { data: { idempotencyKey: string } }) => {
        const row = { id: 'ev-' + (rows.size + 1) };
        rows.set(data.idempotencyKey, row);
        return row;
      },
    },
  } as unknown as Parameters<typeof recordMeterEvent>[0];

  const payload = {
    idempotencyKey: 'routing:2026-12:req-1',
    organizationId: '00000000-0000-4000-8000-000000000001',
    category: 'routing' as const,
    units: 1,
    unitLabel: 'request',
    rateMinor: null,
    currency: null,
    basis: 'measured' as const,
    source: 'routing-engine:fixture',
    sourceDate: '2026-12-20T00:00:00.000Z',
    isSharedOverhead: false,
  };

  const first = await recordMeterEvent(tx, payload);
  const retry = await recordMeterEvent(tx, payload);
  assert.equal(first.deduplicated, false);
  assert.equal(retry.deduplicated, true);
  assert.equal(retry.id, first.id);
  assert.equal(rows.size, 1);
});

test('supplier bill reconciliation marks PENDING, RECONCILED, and DISCREPANCY accurately', async () => {
  let events: { costMinor: bigint | null }[] = [];
  const tx = {
    serviceMeterEvent: {
      findMany: async () => events,
    },
    supplierBill: {
      upsert: async ({ create }: { create: Record<string, unknown> }) => ({
        id: 'bill-1',
        status: create.status as string,
      }),
    },
  } as unknown as Parameters<typeof reconcileSupplierBill>[0];

  const base = {
    reference: 'INV-2026-12-001',
    provider: 'RoutingProvider',
    category: 'routing' as const,
    period: '2026-12',
    currency: 'TRY',
    billedMinor: 1000,
    billDate: '2026-12-20T00:00:00.000Z',
    notes: '',
  };

  const pending = await reconcileSupplierBill(tx, 'actor-1', base);
  assert.equal(pending.status, 'PENDING');
  assert.equal(pending.varianceMinor, 1000);

  events = [{ costMinor: 600n }, { costMinor: 400n }];
  const reconciled = await reconcileSupplierBill(tx, 'actor-1', base);
  assert.equal(reconciled.status, 'RECONCILED');
  assert.equal(reconciled.varianceMinor, 0);

  events = [{ costMinor: 750n }];
  const discrepancy = await reconcileSupplierBill(tx, 'actor-1', base);
  assert.equal(discrepancy.status, 'DISCREPANCY');
  assert.equal(discrepancy.varianceMinor, 250);
});

test('pausing Solo enrollment blocks new Solo activations without affecting existing rights', async () => {
  const pausedPolicy = billingPolicy.parse({ ...rawSeed, soloEnrollmentPaused: true });
  const tx = {
    billingCatalog: {
      findFirstOrThrow: async () => ({ version: 2, policy: pausedPolicy }),
    },
    billingEntry: {
      findMany: async () => [],
    },
    organization: {
      findUniqueOrThrow: async () => ({
        id: '00000000-0000-4000-8000-000000000001',
        activities: ['CARRIER'],
        createdAt: new Date(),
        businessVerifiedAt: new Date(),
        registrationNumber: '123456',
        country: 'TR',
        memberships: [{ userId: '00000000-0000-4000-8000-000000000002' }],
      }),
    },
  } as unknown as Parameters<typeof activate>[0];

  await assert.rejects(
    activate(tx, '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', 'solo'),
    (err: unknown) => (err as { response?: { code?: string } })?.response?.code === 'SOLO_ENROLLMENT_PAUSED',
  );
});
