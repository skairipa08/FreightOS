import assert from 'node:assert/strict';
import { test } from 'node:test';
import { freightInputSchema, freightPatchSchema, freightQuerySchema } from '@freightos/contracts';
import { permits } from '../src/authorization';
import { readConfig } from '../src/config';

test('rol matrisi arşivi yalnızca sahip ve yöneticiye verir', () => {
  assert.equal(permits('OWNER', 'archive'), true);
  assert.equal(permits('ADMIN', 'archive'), true);
  assert.equal(permits('DISPATCHER', 'archive'), false);
  assert.equal(permits('DISPATCHER', 'write'), true);
  assert.equal(permits('VIEWER', 'write'), false);
  assert.equal(permits('VIEWER', 'read'), true);
});

test('sözleşme hatalı ISO kodlarını, finansal sayı tipini ve bilinmeyen filtreleri reddeder', () => {
  const freight = {
    originCity: 'Berlin', originCountry: 'DE', destinationCity: 'Rotterdam', destinationCountry: 'NL',
    cargo: 'Palet', pickupDate: '2027-02-14', weightKg: 1000, rateAmount: '1200.12', currency: 'EUR',
  };
  assert.equal(freightInputSchema.safeParse(freight).success, true);
  for (const patch of [{ originCountry: 'ZZ' }, { currency: 'ZZZ' }, { rateAmount: 1.01 }, { rateAmount: '1.001' },
    { pickupDate: '2027-02-31' }, { organizationId: 'unchecked' }]) {
    assert.equal(freightInputSchema.safeParse({ ...freight, ...patch }).success, false);
  }
  assert.equal(freightPatchSchema.safeParse({ version: 1 }).success, false);
  assert.equal(freightPatchSchema.safeParse({ version: 1, distanceKm: null }).success, true);
  for (const values of [{ limit: '51' }, { sort: 'currency' }, { price: '22' }, { page: ['1', '2'] }]) {
    assert.equal(freightQuerySchema.safeParse(values).success, false);
  }
});

test('üretim HTTPS ve güvenli çerez kullanır, Swagger kapalıdır', () => {
  const env = { NODE_ENV: 'production', DATABASE_URL: 'postgresql://localhost/freightos', SWAGGER_ENABLED: 'true' };
  assert.throws(() => readConfig(env), /HTTPS/);
  const production = readConfig({ ...env, WEB_ORIGINS: 'https://ops.example.test' });
  assert.equal(production.secureCookies, true);
  assert.equal(production.swagger, false);
  assert.throws(() => readConfig({ DATABASE_URL: 'file:///test.db' }));
  assert.throws(() => readConfig({ DATABASE_URL: env.DATABASE_URL, API_PORT: '0' }));
});
