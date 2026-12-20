import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { readConfig } from '../src/config';
import { createSmsProvider } from '../src/messaging/sms-provider';
import { resolveConfiguredUnitCost } from '../src/unit-economics';

test('createSmsProvider selects fail-closed Unconfigured, Sandbox, Netgsm, and Twilio safely', () => {
  assert.equal(createSmsProvider(undefined).providerId, 'UNCONFIGURED');
  assert.equal(createSmsProvider({ provider: 'UNCONFIGURED' }).configured, false);
  assert.equal(createSmsProvider({ provider: 'SANDBOX' }).isSandbox, true);
  assert.equal(
    createSmsProvider({ provider: 'NETGSM', netgsmUsercode: 'u', netgsmPassword: 'p', netgsmMsgheader: 'FOS' }).configured,
    true,
  );
  assert.equal(
    createSmsProvider({ provider: 'NETGSM', netgsmUsercode: 'u' }).configured,
    false,
  );
  assert.equal(
    createSmsProvider({ provider: 'TWILIO', twilioAccountSid: 'AC1', twilioAuthToken: 't', twilioFromNumber: '+15005550006' }).configured,
    true,
  );
});

test('RC-04 compose enforces controlled egress for api/clamav while keeping database strictly internal', () => {
  const composePath = resolve(__dirname, '../../../../infrastructure/deploy/compose.production.yaml');
  const yaml = readFileSync(composePath, 'utf8');
  assert.match(yaml, /egress:/);
  assert.match(yaml, /migrate:/);
  assert.match(yaml, /condition:\s*service_completed_successfully/);
  const dbSection = yaml.slice(yaml.indexOf('  database:'), yaml.indexOf('  clamav:'));
  assert.doesNotMatch(dbSection, /-\s*egress/);
  assert.match(dbSection, /-\s*internal/);
});

test('resolveConfiguredUnitCost keeps missing SMS/routing/traffic/storage rates null', () => {
  const cfg = readConfig({
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://user:pass@127.0.0.1:5432/db',
    WEB_ORIGINS: 'https://app.freightos.example',
    PROVIDER_UNIT_COST_CURRENCY: 'TRY',
    PROVIDER_UNIT_COST_SMS_MINOR: '42',
  });
  assert.deepEqual(resolveConfiguredUnitCost(cfg.providerUnitCosts, 'sms'), {
    rateMinor: 42,
    currency: 'TRY',
    configured: true,
  });
  assert.equal(resolveConfiguredUnitCost(cfg.providerUnitCosts, 'routing').rateMinor, null);
  assert.equal(resolveConfiguredUnitCost(cfg.providerUnitCosts, 'traffic').rateMinor, null);
  assert.equal(resolveConfiguredUnitCost(cfg.providerUnitCosts, 'storage').rateMinor, null);
});
