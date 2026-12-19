import { syntheticP02 } from '@freightos/cpie';
import { p02 } from './finance';
import { createCpieDemoPresets, type CpieDemoPreset } from './cpie-presets-data';

export type { CpieDemoPreset };
export const CPIE_DEMO_PRESETS: readonly CpieDemoPreset[] = createCpieDemoPresets(p02, syntheticP02);
