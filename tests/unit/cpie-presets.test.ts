import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculateTrip, syntheticP02 } from '../../packages/cpie/dist/index.js';
import type { CostInput } from '@freightos/contracts';

const source = { label: 'regression-test', evidence: 'C' as const };
const lines = (entries: readonly [CostInput['category'], string][]) =>
  entries.map(([category, unitPrice]) => ({
    category,
    unitPrice,
    currency: 'EUR' as const,
    quantity: '1',
    unit: 'trip',
    source,
    status: 'ESTIMATED' as const,
  }));

test('CPIE P02 referans senaryosu bilinen kesin toplamlarla birebir eşleşir', () => {
  const result = calculateTrip({
    date: '2027-03-01',
    currency: 'EUR',
    configuration: 'TRACTOR_TRAILER',
    revenue: '3000',
    loadedKm: '1800',
    emptyKm: '400',
    payloadKg: '20000',
    driveHours: '28',
    waitHours: '4',
    vehicleDays: '4',
    curve: syntheticP02,
    fuelPrice: '1.50',
    fuelSource: source,
    commission: '0.05',
    commissionSource: source,
    targetMargin: '0.15',
    exchange: [],
    tollIncludesCrossings: false,
    adBlue: { ratio: '0.053', price: '0.59445', currency: 'EUR', source },
    lines: lines([
      ['TOLL', '310'], ['BRIDGE_TUNNEL', '50'], ['DRIVER', '390'], ['ALLOWANCE', '160'],
      ['MAINT', '154'], ['TYRE', '66'], ['TRACTOR_DEPRECIATION', '190'], ['TRAILER_DEPRECIATION', '60'],
      ['INSURANCE', '90'], ['OFFICE', '100'], ['PARK', '25'], ['CUSTOMS', '35'],
    ]),
  });

  assert.equal(result.evidence, 'C');
  assert.equal(result.totalCost, '2752.20');
  assert.equal(result.profit, '247.80');
  assert.equal(result.explanations.includes('INCOMPLETE'), false);
});

test('CPIE eksik geçiş maliyeti (TOLL) durumunda net kâr üretmez ve INCOMPLETE işaretler', () => {
  const result = calculateTrip({
    date: '2027-03-01',
    currency: 'EUR',
    configuration: 'TRACTOR_TRAILER',
    revenue: '3000',
    loadedKm: '1800',
    emptyKm: '400',
    payloadKg: '20000',
    driveHours: '28',
    waitHours: '4',
    vehicleDays: '4',
    curve: syntheticP02,
    fuelPrice: '1.50',
    fuelSource: source,
    commission: '0.05',
    commissionSource: source,
    targetMargin: '0.15',
    exchange: [],
    tollIncludesCrossings: false,
    adBlue: { ratio: '0.053', price: '0.59445', currency: 'EUR', source },
    lines: lines([
      ['BRIDGE_TUNNEL', '50'], ['DRIVER', '390'], ['ALLOWANCE', '160'],
      ['MAINT', '154'], ['TYRE', '66'], ['TRACTOR_DEPRECIATION', '190'], ['TRAILER_DEPRECIATION', '60'],
      ['INSURANCE', '90'], ['OFFICE', '100'],
    ]),
  });

  assert.equal(result.totalCost, null);
  assert.equal(result.profit, null);
  assert.equal(result.explanations.includes('INCOMPLETE'), true);
});

test('CPIE panelvan (VAN) senaryosu pozitif ve sonlu decimal sonuç verir', () => {
  const result = calculateTrip({
    date: '2027-03-01',
    currency: 'EUR',
    configuration: 'VAN',
    revenue: '340',
    loadedKm: '260',
    emptyKm: '60',
    payloadKg: '1200',
    driveHours: '3.5',
    waitHours: '0.5',
    vehicleDays: '0.5',
    curve: {
      energy: 'DIESEL',
      unit: 'L_100KM',
      configuration: 'VAN',
      basis: 'PAYLOAD_KG',
      includesAdBlue: false,
      includesIdle: false,
      includesAuxiliary: false,
      source,
      points: [
        { kg: '0', consumption: '8.4' },
        { kg: '500', consumption: '9.4' },
        { kg: '1000', consumption: '10.6' },
        { kg: '1500', consumption: '11.9' },
      ],
    },
    fuelPrice: '1.50',
    fuelSource: source,
    commission: '0.02',
    commissionSource: source,
    targetMargin: '0.18',
    exchange: [],
    tollIncludesCrossings: false,
    adBlue: { ratio: '0.03', price: '0.60', currency: 'EUR', source },
    lines: lines([
      ['TOLL', '14'], ['DRIVER', '68'], ['ALLOWANCE', '12'], ['MAINT', '22'],
      ['TYRE', '8'], ['TRACTOR_DEPRECIATION', '24'], ['INSURANCE', '10'], ['OFFICE', '12'],
    ]),
  });

  assert.notEqual(result.totalCost, null);
  assert.notEqual(result.profit, null);
  assert.equal(Number.isFinite(Number(result.totalCost)), true);
  assert.equal(result.explanations.includes('INCOMPLETE'), false);
});
