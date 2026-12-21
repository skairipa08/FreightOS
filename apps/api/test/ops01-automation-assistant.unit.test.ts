import assert from 'node:assert/strict';
import test from 'node:test';
import type { Database } from '../src/database.js';
import {
  OpsAssistantService,
  answerTurkishSupportQuery,
  callLocalOllamaGrounded,
  dedupeOperationalExceptions,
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

test('OPS-01: listRealExceptions queries tenant DB trips and filters acknowledged items', async () => {
  const fakeDb = {
    trip: {
      findMany: async ({ where }: { where: { status?: unknown } }) => {
        if (typeof where.status === 'string' && where.status === 'PLANNED') {
          return [{ id: 't-2', reference: 'TR-200', plannedPickup: new Date('2026-12-22T06:00:00Z') }];
        }
        return [
          { id: 't-1', reference: 'TR-100', plannedDelivery: new Date('2026-12-20T10:00:00Z') },
          { id: 't-ack', reference: 'TR-ACK', plannedDelivery: new Date('2026-12-20T09:00:00Z') },
        ];
      },
    },
    routeSnapshot: {
      findMany: async () => [{ id: 'snap-1', createdAt: new Date('2026-12-21T08:00:00Z'), routeStatus: 'PARTIAL' }],
    },
    documentLink: {
      findMany: async () => [{ entityId: 't-ack' }],
    },
    opsExceptionAckRecord: {
      findMany: async () => [{ exceptionKey: 'org-1:OVERDUE_TASK:TR-ACK' }],
    },
  } as unknown as Database;

  const svc = new OpsAssistantService(fakeDb);
  const res = await svc.listRealExceptions('org-1', new Date('2026-12-21T12:00:00Z'));
  assert.equal(res.totalActiveCount, 4);
  assert.equal(res.byKind.OVERDUE_TASK, 1);
  assert.equal(res.byKind.MISSING_DOCUMENT, 1);
  assert.equal(res.byKind.DISPATCH_REMINDER, 1);
  assert.equal(res.byKind.TOLL_OR_FUEL_DATA_GAP, 1);
  assert.ok(!res.items.some(i => i.entityId === 'TR-ACK'));
});

test('OPS-01: local Ollama client blocks non-loopback endpoints and falls back honestly to RULE_BASED_LOCAL', async () => {
  const cloudBlocked = await callLocalOllamaGrounded({
    question: 'CPIE nasıl çalışır?',
    groundedFacts: ['CPIE Decimal kullanır.'],
    baseUrl: 'https://api.openai.com/v1',
  });
  assert.equal(cloudBlocked.inferenceMode, 'RULE_BASED_LOCAL');
  assert.equal(cloudBlocked.matchedTopic, 'cpie');
  assert.equal(cloudBlocked.autonomousActionExecuted, false);

  const fallback = answerTurkishSupportQuery({ question: 'Yarın mars hava durumu?' });
  assert.equal(fallback.inferenceMode, 'RULE_BASED_LOCAL');
  assert.equal(fallback.matchedTopic, null);
  assert.equal(fallback.requiresHumanConfirmation, true);
});
