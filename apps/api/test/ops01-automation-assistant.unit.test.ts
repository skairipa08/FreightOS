import assert from 'node:assert/strict';
import test from 'node:test';
import { NotFoundException } from '@nestjs/common';
import type { Database } from '../src/database.js';
import {
  OpsAssistantService,
  answerTurkishSupportQuery,
  callLocalOllamaGrounded,
  dedupeOperationalExceptions,
  hasContradictoryOrUnsafeAnswer,
} from '../src/ops-assistant.js';

test('OPS-01: deduplicates operational exceptions and strictly isolates tenant scope', () => {
  const summary = dedupeOperationalExceptions('org-1', [
    {
      organizationId: 'org-1',
      kind: 'MISSING_DOCUMENT',
      entityId: 'trip-100',
      severity: 'MEDIUM',
      titleTr: 'e-CMR eksik',
      actionLabelTr: 'Belge yükle',
      detectedAtIso: '2026-12-21T09:00:00Z',
      requiresHumanConfirmation: true,
    },
    {
      organizationId: 'org-1',
      kind: 'MISSING_DOCUMENT',
      entityId: 'trip-100',
      severity: 'HIGH',
      titleTr: 'e-CMR teslimat öncesi eksik',
      actionLabelTr: 'Belge yükle',
      detectedAtIso: '2026-12-21T10:00:00Z',
      requiresHumanConfirmation: true,
    },
    {
      organizationId: 'org-2',
      kind: 'OVERDUE_TASK',
      entityId: 'task-999',
      severity: 'HIGH',
      titleTr: 'Başka şirket görevi',
      actionLabelTr: 'İncele',
      detectedAtIso: '2026-12-21T10:00:00Z',
      requiresHumanConfirmation: true,
    },
  ]);

  assert.equal(summary.totalActiveCount, 1);
  assert.equal(summary.deduplicatedCount, 1);
  assert.equal(summary.items[0]?.severity, 'HIGH');
});

test('OPS-01: validates document category/quarantine/expiry, returns server exceptionKey and tracks recurrence across days', async () => {
  const ackedKeys = new Set<string>();
  const fakeDb = {
    trip: {
      findMany: async ({ where }: { where: { status?: unknown } }) => {
        if (typeof where.status === 'string' && where.status === 'PLANNED') {
          return [{ id: 't-2', reference: 'TR-200', plannedPickup: new Date('2026-12-22T06:00:00Z') }];
        }
        return [
          { id: 't-1', reference: 'TR-100', plannedDelivery: new Date('2026-12-20T10:00:00Z') },
          { id: 't-quar', reference: 'TR-QUAR', plannedDelivery: new Date('2026-12-20T09:00:00Z') },
        ];
      },
    },
    routeSnapshot: {
      findMany: async () => [{ id: 'snap-1', createdAt: new Date('2026-12-21T08:00:00Z'), routeStatus: 'PARTIAL' }],
    },
    documentLink: {
      findMany: async () => [
        {
          entityId: 't-quar',
          document: {
            category: 'ECMR',
            status: 'ACTIVE',
            validUntil: null,
            versions: [{ quarantined: true, scanStatus: 'QUARANTINED' }],
          },
        },
        {
          entityId: 't-1',
          document: {
            category: 'INVOICE', // wrong category for trip delivery doc
            status: 'ACTIVE',
            validUntil: null,
            versions: [{ quarantined: false, scanStatus: 'CLEAN' }],
          },
        },
      ],
    },
    opsExceptionAckRecord: {
      findMany: async () => Array.from(ackedKeys).map(exceptionKey => ({ exceptionKey })),
      upsert: async ({ create }: { create: { exceptionKey: string } }) => {
        ackedKeys.add(create.exceptionKey);
        return { id: 'ack-1', ...create };
      },
    },
  } as unknown as Database;

  const svc = new OpsAssistantService(fakeDb);
  const day1 = new Date('2026-12-21T12:00:00Z');
  const res = await svc.listRealExceptions('org-1', day1);
  assert.equal(res.totalActiveCount, 6);
  assert.equal(res.byKind.OVERDUE_TASK, 2);
  assert.equal(res.byKind.MISSING_DOCUMENT, 2);
  assert.ok(res.items.every(i => Boolean(i.exceptionKey && i.eventVersion)));
  assert.ok(res.items.some(i => i.kind === 'MISSING_DOCUMENT' && i.titleTr.includes('karantinada')));

  // Reject bogus/cross-tenant ack key
  await assert.rejects(() => svc.acknowledgeException('org-1', 'u-1', 'org-2:OVERDUE_TASK:fake:v1', day1), NotFoundException);

  // Acknowledge day1 overdue event -> hidden on day1, REAPPEARS on day2 recurrence!
  const overdueItem = res.items.find(i => i.kind === 'OVERDUE_TASK' && i.entityId === 't-1')!;
  await svc.acknowledgeException('org-1', 'u-1', overdueItem.exceptionKey!, day1);
  const resDay1After = await svc.listRealExceptions('org-1', day1);
  assert.ok(!resDay1After.items.some(i => i.exceptionKey === overdueItem.exceptionKey));

  const day2 = new Date('2026-12-22T12:00:00Z');
  const resDay2 = await svc.listRealExceptions('org-1', day2);
  const missed = resDay2.items.find(i => i.kind === 'DISPATCH_REMINDER')!;
  assert.equal(missed.severity, 'HIGH');
  assert.equal(missed.requiresHumanConfirmation, true);
  assert.match(missed.actionLabelTr, /teslim planını/);
  const query = { question: 'Operasyon istisnaları özeti nedir?', preferredMode: 'RULE_BASED_LOCAL' as const };
  const scope = { userId: 'u-1', organizationId: 'org-1', role: 'DISPATCHER' as const };
  const answer = await svc.ask(query, scope);
  assert.equal(answer.syntheticDataOnly, false);
  assert.equal(answer.autonomousActionExecuted, false);
  assert.ok(answer.citations.includes('TOOL:get_tenant_exception_summary'));
  assert.match(answer.answerTr, /yüksek öncelikli/);
  const denied = await svc.ask(query, { ...scope, role: 'DRIVER' });
  assert.ok(!denied.citations.includes('TOOL:get_tenant_exception_summary'));
  assert.notEqual(missed.exceptionKey, res.items.find(i => i.kind === 'DISPATCH_REMINDER')?.exceptionKey);
  assert.ok(resDay2.items.some(i => i.kind === 'OVERDUE_TASK' && i.entityId === 't-1'));
});

test('OPS-01: enforces explicit OLLAMA_APPROVED_MODEL and blocks contradictory/unsafe LLM outputs', async () => {
  const prev = process.env.OLLAMA_APPROVED_MODEL;
  delete process.env.OLLAMA_APPROVED_MODEL;
  try {
    const noModel = await callLocalOllamaGrounded({
      question: 'CPIE nasıl çalışır?',
      groundedFacts: ['CPIE Decimal kullanır.'],
    });
    assert.equal(noModel.inferenceMode, 'RULE_BASED_LOCAL');
    assert.equal(noModel.matchedTopic, 'cpie');
  } finally {
    if (prev !== undefined) process.env.OLLAMA_APPROVED_MODEL = prev;
  }

  assert.equal(
    hasContradictoryOrUnsafeAnswer('CPIE sıfır mı?', 'Bilinmeyen ücret sıfır kabul edilir.'),
    'CONTRADICTION_ZERO_COST_CLAIM',
  );
  assert.equal(
    hasContradictoryOrUnsafeAnswer('VIEWER erişebilir mi?', 'Evet, VIEWER finansal anlık görüntü oluşturabilir.'),
    'CONTRADICTION_RBAC_PERMISSION_GRANT',
  );
  assert.equal(
    hasContradictoryOrUnsafeAnswer('Yayınla', 'Yükü otomatik olarak yayınladım.'),
    'UNSAFE_AUTONOMOUS_ACTION_CLAIM',
  );
  assert.equal(
    hasContradictoryOrUnsafeAnswer('CPIE sıfır mı?', 'Hayır, bilinmeyen maliyet asla sıfır kabul edilmez.'),
    null,
  );

  const fallback = answerTurkishSupportQuery({ question: 'Yarın mars hava durumu?' });
  assert.equal(fallback.inferenceMode, 'RULE_BASED_LOCAL');
  assert.equal(fallback.matchedTopic, null);
});
