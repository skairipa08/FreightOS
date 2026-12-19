import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculateTrip, syntheticP02 } from '../../packages/cpie/dist/index.js';
import type { CostInput } from '@freightos/contracts';
import { createCpieDemoPresets } from '../../apps/web/src/features/demo-workspace/cpie-presets-data.ts';

const source = { label: 'P02 · Demo', evidence: 'C' as const };
const p02Costs: readonly [CostInput['category'], string][] = [
  ['TOLL', '310'], ['BRIDGE_TUNNEL', '50'], ['DRIVER', '390'], ['ALLOWANCE', '160'],
  ['MAINT', '154'], ['TYRE', '66'], ['TRACTOR_DEPRECIATION', '190'], ['TRAILER_DEPRECIATION', '60'],
  ['INSURANCE', '90'], ['OFFICE', '100'], ['PARK', '25'], ['CUSTOMS', '35'],
];

const p02Reference = (date: string) => ({
  date,
  currency: 'EUR' as const,
  configuration: 'TRACTOR_TRAILER' as const,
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
  adBlue: { ratio: '0.053', price: '0.59445', currency: 'EUR' as const, source },
  lines: p02Costs.map(([category, unitPrice]) => ({
    category,
    unitPrice,
    currency: 'EUR' as const,
    quantity: '1',
    unit: 'trip',
    source,
    status: 'ESTIMATED' as const,
  })),
});

const presets = createCpieDemoPresets(p02Reference, syntheticP02);
const byId = (id: string) => {
  const preset = presets.find(item => item.id === id);
  assert.ok(preset, `Preset bulunamadı: ${id}`);
  return preset;
};

test('gerçek merkezi createCpieDemoPresets tam 8 benzersiz preset üretir', () => {
  assert.equal(presets.length, 8);
  assert.equal(new Set(presets.map(item => item.id)).size, 8);
  assert.equal(new Set(presets.map(item => item.code)).size, 8);
});

test('tüm 8 gerçek preset @freightos/cpie ile istisnasız hesaplanır', () => {
  for (const preset of presets) {
    const result = calculateTrip(preset.build('2027-03-01'));
    assert.ok(result.evidence === 'A' || result.evidence === 'B' || result.evidence === 'C' || result.evidence === 'U');
    if (preset.id === 'p4-missing-toll') {
      assert.equal(result.totalCost, null, 'P4 eksik geçişte totalCost null olmalı');
      assert.equal(result.profit, null, 'P4 eksik geçişte profit null olmalı');
      assert.equal(result.explanations.includes('INCOMPLETE'), true, 'P4 INCOMPLETE içermeli');
    } else {
      assert.equal(result.explanations.includes('INCOMPLETE'), false, `${preset.code} INCOMPLETE olmamalı`);
      assert.notEqual(result.totalCost, null, `${preset.code} totalCost hesaplanmalı`);
      assert.notEqual(result.profit, null, `${preset.code} profit hesaplanmalı`);
      assert.equal(Number.isFinite(Number(result.totalCost)), true, `${preset.code} totalCost sonlu olmalı`);
      assert.equal(Number.isFinite(Number(result.profit)), true, `${preset.code} profit sonlu olmalı`);
    }
  }
});

test('P2 referans ve P7 zararlı navlun gerçek preset çıktıları doğrulanır', () => {
  const p2 = calculateTrip(byId('p2-long-haul-full').build('2027-03-01'));
  assert.equal(p2.totalCost, '2752.20');
  assert.equal(p2.profit, '247.80');

  const p7 = calculateTrip(byId('p7-loss-scenario').build('2027-03-01'));
  assert.notEqual(p7.profit, null);
  assert.ok(Number(p7.profit) < 0, `P7 negatif kâr vermeli, alınan: ${p7.profit}`);
});
