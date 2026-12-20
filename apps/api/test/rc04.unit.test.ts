import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { readConfig } from '../src/config';
import { createSmsProvider } from '../src/messaging/sms-provider';
import { resolveConfiguredUnitCost } from '../src/unit-economics';
import { buildOperationsReadinessSnapshot } from '../src/operations-readiness';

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

test('buildOperationsReadinessSnapshot never leaks secret values and keeps commercial gate closed', () => {
  const cfg = readConfig({
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://user:super-secret-db@127.0.0.1:5432/db',
    WEB_ORIGINS: 'https://app.freightos.example',
    HERE_API_KEY: 'here-top-secret-key-xyz',
    RESEND_API_KEY: 're_top_secret_abc',
    NETGSM_PASSWORD: 'netgsm-password-999',
  });
  const snap = buildOperationsReadinessSnapshot(cfg, true, {});
  const json = JSON.stringify(snap);
  assert.doesNotMatch(json, /here-top-secret-key-xyz|re_top_secret_abc|netgsm-password-999|super-secret-db/);
  assert.equal(snap.databaseReady, true);
  assert.equal(snap.releaseGates.find(g => g.id === 'COMMERCIAL_RELEASE')?.status, 'CLOSED');
});
