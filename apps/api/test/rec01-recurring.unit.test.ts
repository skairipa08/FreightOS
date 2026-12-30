import assert from 'node:assert/strict';
import test from 'node:test';
import { recurringScheduleRuleSchema } from '@freightos/contracts';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { resolveLocalDateTimeToUtcIso, resolveLocalDateTimeWithDstPolicy } from '@freightos/matching';
import type { Database } from '../src/database.js';
import { RecurringLoadsService } from '../src/recurring.js';

function createFakeRecurringDb() {
  const templates = new Map<string, Record<string, unknown>>();
  const occurrences = new Map<string, Record<string, unknown>>();
  const freights = new Map<string, Record<string, unknown>>();
  const snapshots = new Map<string, Record<string, unknown>>();

  const db = {
    $executeRaw: async () => 1,
    recurringLoadTemplateRecord: {
      findMany: async ({ where }: { where: { organizationId?: string; status?: string } }) =>
        Array.from(templates.values()).filter(t =>
          (!where.organizationId || t.organizationId === where.organizationId)
          && (!where.status || t.status === where.status)),
      findFirst: async ({ where }: { where: { id: string; organizationId: string } }) => {
        const t = templates.get(where.id);
        return t && t.organizationId === where.organizationId ? t : null;
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row: Record<string, unknown> = { ...data, version: 1, schedulerLastRunAt: null, schedulerLastWindowEnd: null, createdAt: new Date('2026-03-01T00:00:00Z'), updatedAt: new Date('2026-03-01T00:00:00Z') };
        templates.set(String(row.id), row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const prev = templates.get(where.id)!;
        const version = data.version && typeof data.version === 'object' ? Number(prev.version ?? 1) + 1 : prev.version;
        const row = { ...prev, ...data, version, updatedAt: new Date('2026-03-01T00:05:00Z') };
        templates.set(where.id, row);
        return row;
      },
      updateMany: async ({ where, data }: { where: { id: string; organizationId: string; version?: number; status?: { not: string } }; data: Record<string, unknown> }) => {
        const row = templates.get(where.id);
        if (!row || row.organizationId !== where.organizationId) return { count: 0 };
        if (where.version !== undefined && row.version !== where.version) return { count: 0 };
        if (where.status?.not && row.status === where.status.not) return { count: 0 };
        const version = data.version && typeof data.version === 'object' ? Number(row.version ?? 1) + 1 : row.version;
        templates.set(where.id, { ...row, ...data, version, updatedAt: new Date('2026-03-01T00:05:00Z') });
        return { count: 1 };
      },
      findUniqueOrThrow: async ({ where }: { where: { id: string } }) => templates.get(where.id)!,
    },
    recurringOccurrenceRecord: {
      findMany: async ({ where }: { where: { organizationId: string; templateId?: string; idempotencyKey?: { in: string[] } } }) =>
        Array.from(occurrences.values()).filter(o =>
          o.organizationId === where.organizationId
          && (!where.templateId || o.templateId === where.templateId)
          && (!where.idempotencyKey || where.idempotencyKey.in.includes(String(o.idempotencyKey)))),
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
      updateMany: async ({ where, data }: { where: { id?: string; templateId?: string; organizationId: string; linkedFreightId?: null; publicationState?: { in: string[] } }; data: Record<string, unknown> }) => {
        let count = 0;
        for (const [id, row] of occurrences.entries()) {
          if (row.organizationId !== where.organizationId) continue;
          if (where.id && id !== where.id) continue;
          if (where.templateId && row.templateId !== where.templateId) continue;
          if (where.linkedFreightId === null && row.linkedFreightId !== null) continue;
          if (where.publicationState?.in && !where.publicationState.in.includes(String(row.publicationState))) continue;
          occurrences.set(id, { ...row, ...data });
          count += 1;
        }
        return { count };
      },
    },
    organization: {
      findUnique: async () => ({ currency: 'TRY' }),
    },
    routeSnapshot: {
      findFirst: async ({ where }: { where: { id: string; organizationId: string } }) => {
        const s = snapshots.get(where.id);
        return s && s.organizationId === where.organizationId ? s : null;
      },
    },
    freightListing: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const id = 'fr-' + String(freights.size + 1);
        const row = { id, version: 1, ...data };
        freights.set(id, row);
        return row;
      },
      findFirst: async ({ where }: { where: { id: string; organizationId: string } }) => {
        const f = freights.get(where.id);
        return f && f.organizationId === where.organizationId ? f : null;
      },
      updateMany: async ({ where, data }: { where: { id: string; organizationId: string; status: string }; data: Record<string, unknown> }) => {
        const f = freights.get(where.id);
        if (!f || f.organizationId !== where.organizationId || f.status !== where.status) return { count: 0 };
        freights.set(where.id, { ...f, ...data, version: Number(f.version ?? 1) + 1 });
        return { count: 1 };
      },
    },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(db),
  };

  return { db: db as unknown as Database, occurrences, freights, snapshots };
}

const baseTemplate = {
  templateKind: 'ROUTE' as const,
  title: 'IST-BER Weekly Pharma',
  originCity: 'Istanbul',
  originCountry: 'TR',
  destinationCity: 'Berlin',
  destinationCountry: 'DE',
  waypoints: [{ city: 'Sofia', country: 'BG', stopKind: 'STOP' as const, dwellMinutes: 60 }],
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

test('REC-01: reject an unknown zone before it can interrupt scheduled work', () => {
  assert.equal(recurringScheduleRuleSchema.safeParse({ ...baseTemplate.schedule, timeZone: 'Europe/Unknown' }).success, false);
});

test('REC-01: DST-safe Europe/Berlin conversion including gap and overlap policies', () => {
  assert.equal(resolveLocalDateTimeToUtcIso('2026-03-23', '08:00', 'Europe/Berlin'), '2026-03-23T07:00:00.000Z');
  assert.equal(resolveLocalDateTimeToUtcIso('2026-03-30', '08:00', 'Europe/Berlin'), '2026-03-30T06:00:00.000Z');
  assert.equal(resolveLocalDateTimeToUtcIso('2026-03-23', '08:00', 'Europe/Istanbul'), '2026-03-23T05:00:00.000Z');

  // Spring-forward gap: 2026-03-29 02:30 does not exist in Europe/Berlin -> shifts forward
  const gap = resolveLocalDateTimeWithDstPolicy('2026-03-29', '02:30', 'Europe/Berlin');
  assert.equal(gap.dstAdjustment, 'SHIFTED_FORWARD_GAP');
  assert.equal(gap.utcIso, '2026-03-29T01:30:00.000Z');

  // Fall-back overlap: 2026-10-25 02:30 happens twice -> picks first occurrence (CEST +02:00)
  const overlap = resolveLocalDateTimeWithDstPolicy('2026-10-25', '02:30', 'Europe/Berlin');
  assert.equal(overlap.dstAdjustment, 'FIRST_OVERLAP_OCCURRENCE');
  assert.equal(overlap.utcIso, '2026-10-25T00:30:00.000Z');
});

test('REC-01: DRAFT approval -> explicit CPIE-gated publication, scheduler tick and lifecycle', async () => {
  const { db, occurrences, freights, snapshots } = createFakeRecurringDb();
  const svc = new RecurringLoadsService(db);
  const tpl = await svc.createTemplate('org-1', 'u-1', 'DISPATCHER', baseTemplate);
  assert.equal(tpl.templateKind, 'ROUTE');
  assert.equal(tpl.waypoints.length, 1);

  const edited = await svc.editTemplate('org-1', 'DISPATCHER', tpl.id, { version: 1, title: 'IST-BER Pharma v2' });
  assert.equal(edited.version, 2);

  const [r1, r2] = await Promise.all([
    svc.generateOccurrences('org-1', 'DISPATCHER', tpl.id, { windowStartDate: '2026-03-23', windowEndDate: '2026-04-05' }),
    svc.generateOccurrences('org-1', 'DISPATCHER', tpl.id, { windowStartDate: '2026-03-23', windowEndDate: '2026-04-05' }),
  ]);
  assert.equal(occurrences.size, 3);
  assert.ok(r1.length === 3 || r2.length === 3);

  const firstOccId = Array.from(occurrences.keys())[0]!;
  await assert.rejects(() => svc.createDraftFreightFromOccurrence('org-1', 'DISPATCHER', firstOccId, { rateAmount: '0.00' }));

  const approved = await svc.createDraftFreightFromOccurrence('org-1', 'DISPATCHER', firstOccId, { rateAmount: '45000.00', currency: 'TRY' }, 'u-1');
  assert.equal(approved.freightStatus, 'DRAFT');
  assert.equal(freights.get(approved.freightId)?.status, 'DRAFT');

  // Cannot publish without valid fresh CPIE snapshot
  const badSnapId = '11111111-1111-4111-8111-111111111111';
  await assert.rejects(() => svc.publishOccurrenceFreight('org-1', 'DISPATCHER', firstOccId, {
    cpieSnapshotId: badSnapId,
    confirmExplicitPublication: true,
  }), BadRequestException);

  // Add valid fresh comparable snapshot bound strictly to the exact occurrence & freight inputs
  const validSnapId = '22222222-2222-4222-8222-222222222222';
  const occRow = occurrences.get(firstOccId)!;
  const now = new Date('2026-03-23T06:00:00Z');
  snapshots.set(validSnapId, {
    id: validSnapId,
    organizationId: 'org-1',
    freightId: approved.freightId,
    routeStatus: 'OK',
    currency: 'TRY',
    vehicleProfileHash: 'vp-hash-1',
    vehicleProfile: { vehicleType: 'TRACTOR', actualTotalCombinationKg: 33000 },
    selectedAlternativeId: 'alt-1',
    request: { criteria: { payloadKg: occRow.weightKg, freightVersion: 1 } },
    alternatives: [{ id: 'alt-db-1', alternativeKey: 'alt-1' }],
    createdAt: new Date('2026-03-23T05:30:00Z'),
    responseSnapshot: {
      warnings: [],
      alternatives: [{
        alternativeId: 'alt-1',
        warnings: [],
        legs: [
          {
            isLoaded: true,
            payloadKg: occRow.weightKg,
            departureAt: (occRow.pickupAtUtc as Date).toISOString(),
            origin: { city: 'Istanbul', countryCode: 'TR' },
            destination: { city: 'Sofia', countryCode: 'BG' },
          },
          {
            isLoaded: true,
            payloadKg: occRow.weightKg,
            departureAt: (occRow.pickupAtUtc as Date).toISOString(),
            origin: { city: 'Sofia', countryCode: 'BG' },
            destination: { city: 'Berlin', countryCode: 'DE' },
          },
        ],
      }],
    },
    economicEstimates: [{ alternativeId: 'alt-db-1', comparable: true, economicScope: 'FULL', coverage: 'FULL', currency: 'TRY', revenue: '45000.00', totalCost: '32000.00', lines: [{ category: 'FUEL', status: 'ESTIMATED', amount: '12000.00' }] }],
  });

  // Missing freightId MUST fail closed
  const noFreightSnapId = '44444444-4444-4444-8444-444444444444';
  snapshots.set(noFreightSnapId, { ...snapshots.get(validSnapId)!, id: noFreightSnapId, freightId: null });
  await assert.rejects(() => svc.publishOccurrenceFreight('org-1', 'DISPATCHER', firstOccId, {
    cpieSnapshotId: noFreightSnapId,
    confirmExplicitPublication: true,
  }, now), /CPIE_SNAPSHOT_FREIGHT_ID_REQUIRED_OR_MISMATCH/);

  // Empty vehicleProfile MUST fail closed
  const emptyVpSnapId = '55555555-5555-4555-8555-555555555555';
  snapshots.set(emptyVpSnapId, { ...snapshots.get(validSnapId)!, id: emptyVpSnapId, vehicleProfile: {} });
  await assert.rejects(() => svc.publishOccurrenceFreight('org-1', 'DISPATCHER', firstOccId, {
    cpieSnapshotId: emptyVpSnapId,
    confirmExplicitPublication: true,
  }, now), /CPIE_SNAPSHOT_EMPTY_VEHICLE_PROFILE/);

  // Missing freightVersion MUST fail closed
  const noVersionSnapId = '66666666-6666-4666-8666-666666666666';
  snapshots.set(noVersionSnapId, {
    ...snapshots.get(validSnapId)!,
    id: noVersionSnapId,
    request: { criteria: { payloadKg: occRow.weightKg } },
  });
  await assert.rejects(() => svc.publishOccurrenceFreight('org-1', 'DISPATCHER', firstOccId, {
    cpieSnapshotId: noVersionSnapId,
    confirmExplicitPublication: true,
  }, now), /CPIE_SNAPSHOT_FREIGHT_VERSION_REQUIRED_OR_MISMATCH/);

  // Mismatched freightVersion MUST fail closed
  const wrongVersionSnapId = '77777777-7777-4777-8777-777777777777';
  snapshots.set(wrongVersionSnapId, {
    ...snapshots.get(validSnapId)!,
    id: wrongVersionSnapId,
    request: { criteria: { payloadKg: occRow.weightKg, freightVersion: 99 } },
  });
  await assert.rejects(() => svc.publishOccurrenceFreight('org-1', 'DISPATCHER', firstOccId, {
    cpieSnapshotId: wrongVersionSnapId,
    confirmExplicitPublication: true,
  }, now), /CPIE_SNAPSHOT_FREIGHT_VERSION_REQUIRED_OR_MISMATCH/);

  // Unrelated / mismatched rate snapshot MUST be rejected
  const mismatchSnapId = '33333333-3333-4333-8333-333333333333';
  snapshots.set(mismatchSnapId, {
    ...snapshots.get(validSnapId)!,
    id: mismatchSnapId,
    economicEstimates: [{ alternativeId: 'alt-db-1', comparable: true, economicScope: 'FULL', coverage: 'FULL', currency: 'TRY', revenue: '99999.00', totalCost: '32000.00', lines: [{ category: 'FUEL', status: 'ESTIMATED', amount: '12000.00' }] }],
  });
  await assert.rejects(() => svc.publishOccurrenceFreight('org-1', 'DISPATCHER', firstOccId, {
    cpieSnapshotId: mismatchSnapId,
    confirmExplicitPublication: true,
  }, now), BadRequestException);

  const pub = await svc.publishOccurrenceFreight('org-1', 'DISPATCHER', firstOccId, {
    cpieSnapshotId: validSnapId,
    confirmExplicitPublication: true,
  }, now);
  assert.equal(pub.freightStatus, 'ACTIVE');
  assert.equal(freights.get(approved.freightId)?.status, 'ACTIVE');

  const tick = await svc.runDueScheduleTick('org-1', 'DISPATCHER', { nowIso: '2026-03-24T08:00:00Z', lookaheadDays: 7, maxCatchUpDays: 1 });
  assert.equal(tick.templatesProcessed, 1);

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

test('REC-01: rejects unexpected extra waypoints even when template has empty waypoints list', async () => {
  const { db, occurrences, snapshots } = createFakeRecurringDb();
  const svc = new RecurringLoadsService(db);
  const directTpl = await svc.createTemplate('org-1', 'u-1', 'DISPATCHER', {
    ...baseTemplate,
    templateKind: 'LOAD',
    waypoints: [],
  });
  await svc.generateOccurrences('org-1', 'DISPATCHER', directTpl.id, { windowStartDate: '2026-03-23', windowEndDate: '2026-03-23' });
  const occId = Array.from(occurrences.keys())[0]!;
  const occRow = occurrences.get(occId)!;
  const approved = await svc.createDraftFreightFromOccurrence('org-1', 'DISPATCHER', occId, { rateAmount: '45000.00', currency: 'TRY' }, 'u-1');
  const now = new Date('2026-03-23T06:00:00Z');
  const extraWpSnapId = '88888888-8888-4888-8888-888888888888';
  snapshots.set(extraWpSnapId, {
    id: extraWpSnapId,
    organizationId: 'org-1',
    freightId: approved.freightId,
    routeStatus: 'OK',
    currency: 'TRY',
    vehicleProfileHash: 'vp-hash-extra',
    vehicleProfile: { vehicleType: 'TRACTOR', actualTotalCombinationKg: 33000 },
    selectedAlternativeId: 'alt-extra',
    request: { criteria: { payloadKg: occRow.weightKg, freightVersion: 1 } },
    alternatives: [{ id: 'alt-db-extra', alternativeKey: 'alt-extra' }],
    createdAt: new Date('2026-03-23T05:30:00Z'),
    responseSnapshot: {
      warnings: [],
      alternatives: [{
        alternativeId: 'alt-extra',
        warnings: [],
        legs: [
          {
            isLoaded: true,
            payloadKg: occRow.weightKg,
            departureAt: (occRow.pickupAtUtc as Date).toISOString(),
            origin: { city: 'Istanbul', countryCode: 'TR' },
            destination: { city: 'Sofia', countryCode: 'BG' },
          },
          {
            isLoaded: true,
            payloadKg: occRow.weightKg,
            departureAt: (occRow.pickupAtUtc as Date).toISOString(),
            origin: { city: 'Sofia', countryCode: 'BG' },
            destination: { city: 'Berlin', countryCode: 'DE' },
          },
        ],
      }],
    },
    economicEstimates: [{ alternativeId: 'alt-db-extra', comparable: true, economicScope: 'FULL', coverage: 'FULL', currency: 'TRY', revenue: '45000.00', totalCost: '32000.00', lines: [{ category: 'FUEL', status: 'ESTIMATED', amount: '12000.00' }] }],
  });
  await assert.rejects(() => svc.publishOccurrenceFreight('org-1', 'DISPATCHER', occId, {
    cpieSnapshotId: extraWpSnapId,
    confirmExplicitPublication: true,
  }, now), /CPIE_SNAPSHOT_WAYPOINT_COUNT_MISMATCH/);
});
