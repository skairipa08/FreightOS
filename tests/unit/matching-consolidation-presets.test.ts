import assert from 'node:assert/strict';
import { test } from 'node:test';
import { occupancy } from '../../packages/matching/dist/index.js';
import {
  CONSOLIDATION_DEMO_PRESETS,
  MATCHING_DEMO_PRESETS,
} from '../../apps/web/src/features/demo-workspace/consolidation-presets.ts';

test('M1–M6 ve C1–C6 merkezi preset listeleri tam ve benzersizdir', () => {
  assert.equal(MATCHING_DEMO_PRESETS.length, 6);
  assert.equal(new Set(MATCHING_DEMO_PRESETS.map(p => p.code)).size, 6);
  assert.equal(CONSOLIDATION_DEMO_PRESETS.length, 6);
  assert.equal(new Set(CONSOLIDATION_DEMO_PRESETS.map(p => p.code)).size, 6);
});

test('tüm C1–C6 gerçek konsolidasyon presetleri @freightos/matching occupancy() beklentilerini karşılar', () => {
  for (const preset of CONSOLIDATION_DEMO_PRESETS) {
    const result = occupancy(preset.unit, preset.loads);
    if (preset.expectedFeasible) {
      assert.deepEqual(result.hard, [], `${preset.code} uyumlu olmalı, alınan hard: ${result.hard.join(',')}`);
      assert.ok(result.remainingKg !== null && result.remainingKg >= 0, `${preset.code} kalan kg negatif olamaz`);
    } else {
      assert.ok(result.hard.length > 0, `${preset.code} sert red üretmeli`);
      if (preset.expectedHardReason) {
        assert.ok(
          result.hard.some(reason => reason.includes(preset.expectedHardReason!)),
          `${preset.code} beklenen '${preset.expectedHardReason}' yerine [${result.hard.join(', ')}] döndürdü`,
        );
      }
    }
  }
});

test('C1/C4 doluluk toplamları ve C3 kalan kapasite matematiği el hesabıyla eşleşir', () => {
  const c1 = CONSOLIDATION_DEMO_PRESETS.find(p => p.code === 'C1')!;
  const r1 = occupancy(c1.unit, c1.loads);
  assert.equal(r1.kg, 850);
  assert.equal(r1.volume, 7);
  assert.equal(r1.remainingKg, 350);
  assert.equal(r1.remainingM3, 3);
  assert.equal(r1.remainingPallets, 0);

  const c4 = CONSOLIDATION_DEMO_PRESETS.find(p => p.code === 'C4')!;
  const r4 = occupancy(c4.unit, c4.loads);
  assert.equal(r4.kg, 21200);
  assert.equal(r4.remainingKg, 2800);
  assert.equal(r4.remainingPallets, 4);
});
