import assert from 'node:assert/strict';
import test from 'node:test';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { resolveLocalDateTimeToUtcIso } from '@freightos/matching';
import type { Database } from '../src/database.js';
import { RecurringLoadsService } from '../src/recurring.js';

function createFakeRecurringDb() {
  const templates = new Map<string, Record<string, unknown>>();
  const occurrences = new Map<string, Record<string, unknown>>();
  const freights = new Map<string, Record<string, unknown>>();

  const db = {
    recurringLoadTemplateRecord: {
      findMany: async ({ where }: { where: { organizationId: string } }) =>
        Array.from(templates.values()).filter(t => t.organizationId === where.organizationId),
      findFirst: async ({ where }: { where: { id: string; organizationId: string } }) => {
        const t = templates.get(where.id);
        return t && t.organizationId === where.organizationId ? t : null;
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row: Record<string, unknown> = { ...data, createdAt: new Date('2026-03-01T00:00:00Z'), updatedAt: new Date('2026-03-01T00:00:00Z') };
        templates.set(String(row.id), row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = { ...templates.get(where.id)!, ...data, updatedAt: new Date('2026-03-01T00:05:00Z') };
        templates.set(where.id, row);
        return row;
      },
      updateMany: async ({ where, data }: { where: { id: string; organizationId: string; status?: { not: string } }; data: Record<string, unknown> }) => {
        const row = templates.get(where.id);
        if (!row || row.organizationId !== where.organizationId) return { count: 0 };
        if (where.status?.not && row.status === where.status.not) return { count: 0 };
        templates.set(where.id, { ...row, ...data, updatedAt: new Date('2026-03-01T00:05:00Z') });
        return { count: 1 };
      },
      findUniqueOrThrow: async ({ where }: { where: { id: string } }) => templates.get(where.id)!,
    },
    recurringOccurrenceRecord: {
      findMany: async ({ where }: { where: { organizationId: string; templateId?: string; idempotencyKey?: { in: string[] } } }) =>
        Array.from(occurrences.values()).filter(o =>
          o.organizationId === where.organizationId
          && (!where.templateId || o.templateId === where.templateId)
          && (!where.idempotencyKey || where.idempotencyKey.in.includes(String(o.idempotencyKey))),
        ),
      findFirst: async ({ where }: { where: { id: string; organizationId: string } }) => {
        const o = occurrences.get(where.id);
        return o && o.organizationId === where.organizationId
          ? { ...o, template: templates.get(String(o.templateId)) ?? null }
          : null;
      },
      createMany: async ({ data, skipDuplicates }: { data: Array<Record<string, unknown>>; skipDuplicates?: boolean }) => {
        let count = 0;
        for (const d of data) {
          const k = String(d.idempotencyKey);
          const exists = Array.from(occurrences.values()).some(o => o.idempotencyKey === k);
          if (exists && skipDuplicates) continue;
          occurrences.set(String(d.id), { ...d, linkedFreightId: null, createdAt: new Date('2026-03-01T00:00:00Z') });
          count += 1;
        }
        return { count };
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = { ...occurrences.get(where.id)!, ...data };
        occurrences.set(where.id, row);
        return row;
      },
      updateMany: async ({ where, data }: { where: { id: string; organizationId: string; linkedFreightId?: null }; data: Record<string, unknown> }) => {
        const row = occurrences.get(where.id);
        if (!row || row.organizationId !== where.organizationId) return { count: 0 };
        if (where.linkedFreightId === null && row.linkedFreightId !== null) return { count: 0 };
        occurrences.set(where.id, { ...row, ...data });
        return { count: 1 };
      },
    },
    organization: {
      findUnique: async () => ({ currency: 'TRY' }),
    },
    freightListing: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const id = 'fr-' + String(freights.size + 1);
        const row = { id, ...data };
        freights.set(id, row);
        return row;
      },
    },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(db),
  };

  return { db: db as unknown as Database, occurrences, freights };
}

const baseTemplate = {
  title: 'IST-BER Weekly Pharma',
  originCity: 'Istanbul',
  originCountry: 'TR',
  destinationCity: 'Berlin',
  destinationCountry: 'DE',
  cargoLabel: 'Palletized',
  weightKg: 18000,
  routeCorridorCode: 'TR_BG_RO_HU_DE',
  publicationMode: 'DRAFT_ONLY' as const,
  schedule: {
    frequency: 'WEEKLY' as const,
    daysOfWeek: [1, 3],
    pickupTimeHm: '08:00',
    timeZone: 'Europe/Berlin',
    startDate: '2026-03-23',
    endDate: '2026-04-05',
    excludedDates: ['2026-03-25'],
  },
};

test('REC-01: DST-safe Europe/Berlin & Europe/Istanbul timezone conversion', () => {
  assert.equal(resolveLocalDateTimeToUtcIso('2026-03-23', '08:00', 'Europe/Berlin'), '2026-03-23T07:00:00.000Z');
  assert.equal(resolveLocalDateTimeToUtcIso('2026-03-30', '08:00', 'Europe/Berlin'), '2026-03-30T06:00:00.000Z');
  assert.equal(resolveLocalDateTimeToUtcIso('2026-03-23', '08:00', 'Europe/Istanbul'), '2026-03-23T05:00:00.000Z');
});

test('REC-01: transactional idempotent generation, concurrency safety, lifecycle and Freight link', async () => {
  const { db, occurrences, freights } = createFakeRecurringDb();
  const svc = new RecurringLoadsService(db);
  const tpl = await svc.createTemplate('org-1', 'u-1', 'DISPATCHER', baseTemplate);

  // Concurrent duplicate triggers must NOT create duplicate occurrences
  const [r1, r2] = await Promise.all([
    svc.generateOccurrences('org-1', 'DISPATCHER', tpl.id, { windowStartDate: '2026-03-23', windowEndDate: '2026-04-05' }),
    svc.generateOccurrences('org-1', 'DISPATCHER', tpl.id, { windowStartDate: '2026-03-23', windowEndDate: '2026-04-05' }),
  ]);
  assert.equal(occurrences.size, 3);
  assert.ok(r1.length === 3 || r2.length === 3);

  const firstOccId = Array.from(occurrences.keys())[0]!;
  // Reject missing/zero rateAmount (never fabricate 0.00!)
  await assert.rejects(() => svc.createDraftFreightFromOccurrence('org-1', 'DISPATCHER', firstOccId, { rateAmount: '0.00' }));

  const approved = await svc.createDraftFreightFromOccurrence('org-1', 'DISPATCHER', firstOccId, { rateAmount: '45000.00', currency: 'TRY' });
  assert.equal(freights.size, 1);
  // Repeating approval returns existing freightId without duplicating
  const approvedAgain = await svc.createDraftFreightFromOccurrence('org-1', 'DISPATCHER', firstOccId, { rateAmount: '45000.00', currency: 'TRY' });
  assert.equal(approvedAgain.freightId, approved.freightId);
  assert.equal(freights.size, 1);
  assert.equal(freights.get(approved.freightId)?.rateAmount, '45000.00');
  assert.equal(freights.get(approved.freightId)?.cargo, 'Palletized');

  await svc.setStatus('org-1', 'DISPATCHER', tpl.id, 'PAUSED');
  assert.equal((await svc.generateOccurrences('org-1', 'DISPATCHER', tpl.id, { windowStartDate: '2026-04-06', windowEndDate: '2026-04-30' })).length, 0);

  await svc.setStatus('org-1', 'ADMIN', tpl.id, 'CANCELLED');
  await assert.rejects(() => svc.setStatus('org-1', 'OWNER', tpl.id, 'ACTIVE'), ForbiddenException);
});

test('REC-01: enforces tenant isolation and RBAC on persisted operations', async () => {
  const { db } = createFakeRecurringDb();
  const svc = new RecurringLoadsService(db);
  await assert.rejects(() => svc.createTemplate('org-1', 'u-v', 'VIEWER', baseTemplate), ForbiddenException);
  await assert.rejects(() => svc.createTemplate('org-1', 'u-d', 'DRIVER', baseTemplate), ForbiddenException);

  const tpl = await svc.createTemplate('org-1', 'u-1', 'OWNER', baseTemplate);
  assert.equal((await svc.listTemplates('org-2')).length, 0);
  await assert.rejects(() => svc.setStatus('org-2', 'OWNER', tpl.id, 'PAUSED'), NotFoundException);
});
