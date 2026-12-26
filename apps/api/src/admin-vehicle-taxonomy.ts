import { z } from 'zod';

export const HANDLING_CONSTRAINTS = [
  { code: 'COLD_CHAIN', label: 'Soğuk zincir (+2 / +8 °C)' },
  { code: 'FROZEN', label: 'Donuk taşıma (-18 °C ve altı)' },
  { code: 'TEMP_CONTROL', label: 'Isı kontrollü taşıma' },
  { code: 'ADR_REQUIRED', label: 'Tehlikeli madde (ADR zorunlu)' },
  { code: 'ADR_CHECK', label: 'ADR sınıf doğrulaması gerekli' },
  { code: 'FOOD_TANK', label: 'Gıda sertifikalı tanker' },
  { code: 'FRAGILE', label: 'Kırılabilir / hassas yük' },
  { code: 'HEAVY_HAUL', label: 'Ağır / gabari dışı yük' },
  { code: 'OVERSIZED', label: 'Standart ölçü dışı yük' },
  { code: 'HUMIDITY_SENSITIVE', label: 'Nem hassasiyeti' },
  { code: 'HIGH_VALUE', label: 'Yüksek değerli yük' },
  { code: 'LIVE_ANIMAL', label: 'Canlı hayvan taşıma' },
  { code: 'DRY_BULK', label: 'Dökme kuru yük' },
] as const;

export const VEHICLE_TRAILER_TAXONOMY = [
  { code: 'TRACTOR', kind: 'MOTOR', label: 'Çekici (4x2 / 6x2)' },
  { code: 'RIGID', kind: 'MOTOR', label: 'Kamyon (10 teker / kırkayak)' },
  { code: 'VAN', kind: 'MOTOR', label: 'Panelvan / kamyonet' },
  { code: 'CURTAINSIDER', kind: 'TRAILER', label: 'Tenteli dorse' },
  { code: 'BOX', kind: 'TRAILER', label: 'Kapalı kasa (frigo olmayan)' },
  { code: 'REEFER', kind: 'TRAILER', label: 'Frigorifik (soğutuculu) dorse' },
  { code: 'TANKER', kind: 'TRAILER', label: 'Tanker dorse (sıvı / gıda / kimya)' },
  { code: 'SILO', kind: 'TRAILER', label: 'Silobas (dökme toz / granül)' },
  { code: 'TIPPER', kind: 'TRAILER', label: 'Damperli dorse' },
  { code: 'FLATBED', kind: 'TRAILER', label: 'Açık platform / sal dorse' },
  { code: 'LOWBED', kind: 'TRAILER', label: 'Lowbed (ağır / makine)' },
  { code: 'CONTAINER_CHASSIS', kind: 'TRAILER', label: 'Konteyner şasi (20/40/45 ft)' },
  { code: 'CAR_CARRIER', kind: 'TRAILER', label: 'Oto taşıyıcı dorse' },
  { code: 'MEGA', kind: 'TRAILER', label: 'Mega tenteli (yüksek hacim)' },
] as const;

export const mixedCargoComponentSchema = z.strictObject({
  productCode: z.string().trim().min(2).max(48),
  handlingCodes: z.array(z.string().trim().max(32)).max(10).default([]),
  weightKg: z.number().int().positive().nullable(),
  weightBasis: z.enum(['MEASURED_EVIDENCE', 'DECLARED_LISTING', 'UNKNOWN']),
});

export function validateMixedCargoComponents(
  totalDeclaredKg: number | null,
  components: Array<z.infer<typeof mixedCargoComponentSchema>>,
): {
  valid: boolean;
  knownSumKg: number;
  hasUnknownWeight: boolean;
  exceedsDeclared: boolean;
} {
  let knownSumKg = 0;
  let hasUnknownWeight = false;
  for (const c of components) {
    if (c.weightKg === null || c.weightBasis === 'UNKNOWN') {
      hasUnknownWeight = true;
    } else {
      knownSumKg += c.weightKg;
    }
  }
  const exceedsDeclared = totalDeclaredKg !== null && knownSumKg > totalDeclaredKg;
  return {
    valid: !exceedsDeclared,
    knownSumKg,
    hasUnknownWeight,
    exceedsDeclared,
  };
}
