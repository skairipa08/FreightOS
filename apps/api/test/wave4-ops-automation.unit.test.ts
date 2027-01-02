import assert from 'node:assert/strict';
import test from 'node:test';
import {
  operationalExceptionKindSchema,
  type OperationalExceptionItem,
} from '@freightos/contracts';
import { computeDaysBetweenCalendarDates, istanbulDate, istanbulDiffDays } from '../src/istanbul-time';
import { dedupeOperationalExceptions, OpsAssistantService } from '../src/ops-assistant';
import { computeReceivableStatus } from '../src/receivables-helpers';

test('W4-01: Europe/Istanbul midnight boundary catches 2026-12-31T21:30Z as 2027-01-01 overdue', () => {
  const trtMidnight = new Date('2026-12-31T21:30:00Z');
  assert.equal(istanbulDate(trtMidnight), '2027-01-01');
  assert.equal(computeDaysBetweenCalendarDates('2026-12-31', '2027-01-01'), 1);
  assert.equal(istanbulDiffDays(new Date('2026-12-31T10:00:00Z'), trtMidnight), 1);

  const dueOn = new Date('2026-12-31T00:00:00Z');
  const status = computeReceivableStatus('1000.00', '0.00', dueOn, null, trtMidnight);
  assert.equal(status.status, 'OVERDUE');
  assert.equal(status.daysOverdue, 1);
});

test('W4-02: dedupeOperationalExceptions initializes all 12 exception kinds and sorts by severity + priority', () => {
  const kinds = operationalExceptionKindSchema.options;
  assert.equal(kinds.length, 12);

  const base: Omit<OperationalExceptionItem, 'kind' | 'entityId' | 'severity' | 'priorityScore'> = {
    organizationId: 'org-1',
    titleTr: 'Test istisna',
    actionLabelTr: 'İncele',
    detectedAtIso: '2027-01-02T00:00:00Z',
    requiresHumanConfirmation: true,
  };
  const summary = dedupeOperationalExceptions('org-1', [
    { ...base, kind: 'STALE_ROUTE_ESTIMATE', entityId: 'e1', severity: 'MEDIUM', priorityScore: 48 },
    { ...base, kind: 'DELAYED_LOADING', entityId: 'e2', severity: 'HIGH', priorityScore: 85 },
    { ...base, kind: 'OVERDUE_TASK', entityId: 'e3', severity: 'HIGH', priorityScore: 90 },
    { ...base, kind: 'DELAYED_LOADING', entityId: 'e2', severity: 'HIGH', priorityScore: 85 },
  ]);

  assert.equal(summary.totalActiveCount, 3);
  assert.equal(summary.deduplicatedCount, 1);
  assert.equal(Object.keys(summary.byKind).length, 12);
  for (const k of kinds) {
    assert.equal(typeof summary.byKind[k], 'number');
  }
  assert.equal(summary.items[0].kind, 'OVERDUE_TASK');
  assert.equal(summary.items[1].kind, 'DELAYED_LOADING');
  assert.equal(summary.items[2].kind, 'STALE_ROUTE_ESTIMATE');
});

test('W4-03: RBAC strictly isolates OVERDUE_RECEIVABLE, UNPROFITABLE_LOAD, and WAITING_COST_EXPOSURE amounts', async () => {
  const now = new Date('2027-01-02T10:00:00Z');
  const fakeDb = {
    trip: {
      findMany: async () => [],
    },
    routeSnapshot: {
      findMany: async () => [],
    },
    documentLink: {
      findMany: async () => [],
    },
    document: {
      findMany: async () => [],
    },
    driver: {
      findMany: async () => [],
    },
    vehicle: {
      findMany: async () => [],
    },
    waitDisputeCase: {
      findMany: async () => [{
        id: 'wd-1',
        tripId: 'trip-12345678',
        status: 'OBJECTED',
        billableWaitMinutes: 180,
        claimedAmount: '2500.00',
        currency: 'TRY',
        createdAt: now,
      }],
    },
    receivableInvoice: {
      findMany: async () => [{
        id: 'rec-1',
        invoiceRef: 'INV-001',
        customerName: 'Test A.Ş.',
        dueOn: new Date('2026-12-20T00:00:00Z'),
        amount: { toString: () => '15000.00' },
        currency: 'TRY',
        payments: [],
      }],
    },
    financialEstimate: {
      findMany: async () => [{
        id: 'est-1',
        tripId: 'trip-99999999',
        freightId: 'fr-1',
        currency: 'TRY',
        totalCost: { toString: () => '12000.00' },
        profit: { toString: () => '-1500.00' },
        result: { warnings: [] },
        actorId: 'user-owner',
        createdAt: now,
      }],
    },
    opsExceptionAckRecord: {
      findMany: async () => [],
    },
  };

  const svc = new OpsAssistantService(fakeDb as unknown as ConstructorParameters<typeof OpsAssistantService>[0]);

  // OWNER sees all 3 with amounts
  const ownerRes = await svc.listRealExceptions('org-1', now, { role: 'OWNER', userId: 'user-owner' });
  assert.equal(ownerRes.byKind.OVERDUE_RECEIVABLE, 1);
  assert.equal(ownerRes.byKind.UNPROFITABLE_LOAD, 1);
  assert.equal(ownerRes.byKind.WAITING_COST_EXPOSURE, 1);
  const ownerWait = ownerRes.items.find(i => i.kind === 'WAITING_COST_EXPOSURE');
  assert.equal(ownerWait?.redactedByRole, false);
  assert.equal(ownerWait?.amountSummary?.amount, '2500.00');

  // VIEWER never sees OVERDUE_RECEIVABLE or UNPROFITABLE_LOAD, and WAITING_COST_EXPOSURE is redacted
  const viewerRes = await svc.listRealExceptions('org-1', now, { role: 'VIEWER', userId: 'user-viewer' });
  assert.equal(viewerRes.byKind.OVERDUE_RECEIVABLE, 0);
  assert.equal(viewerRes.byKind.UNPROFITABLE_LOAD, 0);
  assert.equal(viewerRes.byKind.WAITING_COST_EXPOSURE, 1);
  const viewerWait = viewerRes.items.find(i => i.kind === 'WAITING_COST_EXPOSURE');
  assert.equal(viewerWait?.redactedByRole, true);
  assert.equal(viewerWait?.amountSummary, null);

  // DISPATCHER never sees OVERDUE_RECEIVABLE
  const dispRes = await svc.listRealExceptions('org-1', now, { role: 'DISPATCHER', userId: 'user-disp' });
  assert.equal(dispRes.byKind.OVERDUE_RECEIVABLE, 0);
  const dispWait = dispRes.items.find(i => i.kind === 'WAITING_COST_EXPOSURE');
  assert.equal(dispWait?.redactedByRole, true);
  assert.equal(dispWait?.amountSummary, null);
});
