import { writeAudit } from '../src/audit-logs';
import assert from 'node:assert/strict';
import test from 'node:test';
import pino from 'pino';
import { createMonitor } from '../src/security-monitor';

test('isolated incident channel receives bounded alerts without payloads', () => {
  let time = 0;
  const lines: string[] = [];
  const emit = createMonitor(pino({ base: undefined }, { write(line) { lines.push(line); } }), () => time);
  const id = '422133d7-b522-4336-96cc-657a3190fc82';
  const alerts = () => lines.filter(line => JSON.parse(line).event === 'security.alert');
  emit('__proto__', id);
  emit('unknown-sensitive-value', id);
  assert.equal(lines.length, 0);
  for (const [action, limit] of Object.entries({
    LOGIN_FAILED: 5, ACCESS_DENIED: 5, MEMBERSHIP_ROLE_CHANGED: 1,
    DATA_EXPORT_DOWNLOADED: 10, INVOICE_PAYMENT_RECORDED: 20,
    MALWARE_DETECTED: 1, SMS_DISPATCH_FAILED: 3, AUDIT_WRITE_FAILED: 1,
  })) {
    const before = alerts().length;
    for (let n = 1; n < limit; n++) emit(action, id);
    assert.equal(alerts().length, before);
    emit(action, id);
    assert.equal(JSON.parse(alerts().at(-1)!).requestId, id);
    emit(action, 'sensitive-value\n');
    assert.equal(alerts().length, before + 1);
  }
  assert.doesNotMatch(lines.join(''), /sensitive-value/);
  time = 59999;
  emit('MALWARE_DETECTED', id);
  assert.equal(alerts().length, 8);
  time++;
  emit('MALWARE_DETECTED', id);
  assert.equal(alerts().length, 9);
  assert.equal(JSON.parse(alerts().at(-1)!).severity, 'page');
  emit('MFA_FAILED', id);
  assert.equal(alerts().length, 9);
});

test('audit write rejection alerts without disclosing the error and propagates for rollback', async () => {
  const lines: string[] = [];
  const emit = createMonitor(pino({ base: undefined }, { write(line) { lines.push(line); } }));
  const failure = new Error('private-database-detail');
  const db = { auditLog: { create: async () => { throw failure; } } } as unknown as Parameters<typeof writeAudit>[0];
  const requestId = '422133d7-b522-4336-96cc-657a3190fc82';
  for (const action of ['DRIVER_EVENT_RECORDED', 'DATA_EXPORT_READY', 'BILLING_CHANGED'] as const) {
    await assert.rejects(writeAudit(db, { action, requestId }, emit), error => error === failure);
  }
  const warnings = lines.map(line => JSON.parse(line)).filter(row => row.event === 'security.alert');
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].action, 'AUDIT_WRITE_FAILED');
  assert.equal(warnings[0].requestId, requestId);
  assert.doesNotMatch(lines.join(''), /private-database-detail/);
});

test('risk tickets isolate the actor and company and do not expose either identifier', () => {
  const lines: string[] = [];
  let time = 0;
  const emit = createMonitor(pino({ base: undefined }, { write(line) { lines.push(line); } }), () => time);
  const signals = () => lines.map(line => JSON.parse(line).signal).filter(Boolean);
  const payment = (actor = 'private-actor', org = 'private-org') =>
    emit('INVOICE_PAYMENT_REFUNDED', 'invalid', actor, org);
  payment(); payment(); payment('other-actor'); payment('private-actor', 'other-org');
  assert.deepEqual(signals(), []);
  emit('INVOICE_PAYMENT_REVERSED', 'invalid', 'private-actor', 'private-org');
  payment();
  for (let i = 0; i < 5; i++) emit('ACCESS_DENIED', 'invalid', 'private-actor', 'private-org');
  assert.deepEqual(signals(), ['PAYMENT_ADJUSTMENTS', 'REPEATED_DENIAL']);
  time = 60000;
  payment(); payment();
  assert.equal(signals().length, 2);
  payment();
  assert.equal(signals().length, 3);
  // Denied before membership resolution. Never trust an unverified organization header.
  for (let i = 0; i < 4; i++) emit('ACCESS_DENIED', 'invalid', 'private-actor');
  emit('ACCESS_DENIED', 'invalid', 'other-actor');
  assert.equal(signals().length, 3);
  emit('ACCESS_DENIED', 'invalid', 'private-actor');
  assert.equal(signals().length, 4);
  assert.equal(signals().at(-1), 'REPEATED_DENIAL');
  assert.doesNotMatch(lines.join(''), /private-|other-|invalid/);
});

test('integrated finance audit events use the redacted finance channel', () => {
  const lines: string[] = [];
  const emit = createMonitor(pino({ base: undefined }, { write(line) { lines.push(line); } }));
  const actions = ['INVOICE_PAYMENT_REFUNDED', 'INVOICE_PAYMENT_REVERSED', 'INVOICE_LEGACY_PAYMENT_RESOLVED',
    'BUDGET_CREATED', 'BUDGET_UPDATED', 'BUDGET_ARCHIVED', 'FIXED_COST_CREATED', 'FIXED_COST_REVISED',
    'FIXED_COST_REVERSED', 'SHIPMENT_COST_UPSERTED', 'VALUE_EVENT_RECORDED', 'VALUE_EVENT_VERIFIED', 'VALUE_EVENT_REVERSED'];
  for (const action of actions) emit(action, 'invalid');
  assert.equal(lines.length, actions.length);
  assert.ok(lines.every(line => JSON.parse(line).category === 'finance' && !line.includes('invalid')));
});
