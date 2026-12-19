import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  FLEET_DEMO_PRESETS,
  MARKETPLACE_DEMO_PRESETS,
} from '../../apps/web/src/features/demo-workspace/fleet-marketplace-presets.ts';
import { CONSOLIDATION_DEMO_PRESETS } from '../../apps/web/src/features/demo-workspace/consolidation-presets.ts';

test('F1–F6 filo demo profilleri beklenen araç ve müsaitlik sayılarını üretir', () => {
  assert.equal(FLEET_DEMO_PRESETS.length, 6);
  const byCode = new Map(FLEET_DEMO_PRESETS.map(p => [p.code, p]));
  assert.equal(byCode.get('F1')?.vehicleCount, 1);
  assert.equal(byCode.get('F2')?.vehicleCount, 5);
  assert.equal(byCode.get('F3')?.vehicleCount, 10);
  assert.equal(byCode.get('F5')?.vehicles.every(v => v.type === 'VAN'), true);
  assert.equal(byCode.get('F6')?.vehicleCount, 30);

  for (const preset of FLEET_DEMO_PRESETS) {
    assert.equal(
      preset.availableCount + preset.onTripCount + preset.maintenanceCount,
      preset.vehicleCount,
      `${preset.code} durum toplamı araç sayısına eşit olmalı`,
    );
    assert.equal(
      new Set(preset.vehicles.map(v => v.plate)).size,
      preset.vehicleCount,
      `${preset.code} plakaları benzersiz olmalı`,
    );
  }
});

test('L1–L8 pazaryeri demo profilleri geçerli alan ve benzersiz kodlara sahiptir', () => {
  assert.equal(MARKETPLACE_DEMO_PRESETS.length, 8);
  assert.equal(new Set(MARKETPLACE_DEMO_PRESETS.map(p => p.code)).size, 8);
  for (const preset of MARKETPLACE_DEMO_PRESETS) {
    assert.match(preset.originCountry, /^[A-Z]{2}$/);
    assert.match(preset.destinationCountry, /^[A-Z]{2}$/);
    assert.ok(preset.weightKg > 0 && preset.volumeM3 > 0 && preset.pallets > 0);
    assert.ok(Number(preset.price) > 0);
  }
});

test('C4 konsolidasyon etiketi kanıtsız kârlılık iddiası içermez', () => {
  const c4 = CONSOLIDATION_DEMO_PRESETS.find(p => p.code === 'C4')!;
  assert.equal(c4.id, 'c4-high-utilization');
  assert.doesNotMatch(c4.labelTr, /Kârlı/i);
  assert.doesNotMatch(c4.labelEn, /Profitable/i);
});
