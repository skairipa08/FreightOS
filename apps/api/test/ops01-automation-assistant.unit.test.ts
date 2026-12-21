import assert from 'node:assert/strict';
import test from 'node:test';
import {
  OpsAssistantService,
  answerTurkishSupportQuery,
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
      organizationId: 'org-2', // Different tenant — must be excluded!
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
  assert.equal(summary.byKind.MISSING_DOCUMENT, 1);
  assert.equal(summary.byKind.OVERDUE_TASK, 0);
  assert.equal(summary.items[0]?.severity, 'HIGH');
  assert.equal(summary.items[0]?.requiresHumanConfirmation, true);
});

test('OPS-01: rule-based Turkish support assistant answers known topics and falls back honestly', () => {
  const cpieAns = answerTurkishSupportQuery({ question: 'CPIE maliyet ve yuvarlama nasıl hesaplanır?' });
  assert.equal(cpieAns.inferenceMode, 'RULE_BASED_LOCAL');
  assert.equal(cpieAns.autonomousActionExecuted, false);
  assert.equal(cpieAns.requiresHumanConfirmation, true);
  assert.equal(cpieAns.matchedTopic, 'cpie');
  assert.ok(cpieAns.answerTr.includes('Decimal.js'));

  const unknownAns = new OpsAssistantService().ask({ question: 'Yarın hava mars üzerinde nasıl olacak?' });
  assert.equal(unknownAns.inferenceMode, 'RULE_BASED_LOCAL');
  assert.equal(unknownAns.matchedTopic, null);
  assert.equal(unknownAns.requiresHumanConfirmation, true);
  assert.ok(unknownAns.answerTr.includes('bulunamadı'));
});
