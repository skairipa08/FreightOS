// Screening only. Exemptions, local restrictions and current tariffs require separate evidence.
export function commercialScope(x: {
  country: string;
  day: string;
  motorKg: number | null;
  combinationKg: number | null;
  axles?: number;
  wheelbaseMm?: number;
  operation: 'DOMESTIC' | 'INTERNATIONAL' | 'CABOTAGE' | 'AETR';
}) {
  let toll = 'UNAVAILABLE',
    hours = 'UNVERIFIED';
  if (x.country === 'TR' && x.day.startsWith('2026') && x.axles === 2 && x.wheelbaseMm)
    toll = x.wheelbaseMm < 3200 ? 'KGM_1_REVIEW' : 'KGM_2_REVIEW';
  if (x.country === 'DE' && x.motorKg && x.day >= '2024-07-01')
    toll = x.motorKg > 3500 ? 'DE_DISTANCE_REVIEW' : 'DE_OUTSIDE_WEIGHT_SCOPE';
  if (x.country === 'AT' && x.motorKg && x.day >= '2023-12-01')
    toll = x.motorKg > 3500 ? 'AT_GO_REVIEW' : 'AT_VIGNETTE_REVIEW';
  if (x.operation === 'AETR') hours = 'AETR_REVIEW';
  else if (x.country === 'TR') hours = 'TR_REVIEW';
  else if (['DE', 'AT', 'FR', 'NL', 'BE', 'IT', 'ES', 'PL'].includes(x.country) && x.combinationKg) {
    if (x.combinationKg > 3500 || (x.day >= '2026-07-01' && x.combinationKg > 2500 && x.operation !== 'DOMESTIC'))
      hours = 'EU_561_REVIEW';
  }
  return { toll, hours, tariff: null, compliance: 'UNVERIFIED' as const };
}
