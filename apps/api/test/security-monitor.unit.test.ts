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
