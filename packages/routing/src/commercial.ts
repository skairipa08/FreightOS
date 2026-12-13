// Screening only. Exemptions, local restrictions and current tariffs require separate evidence.
export function commercialScope(x: {
  country: string;
  day: string;
  motorKg: number | null;
  combinationKg: number | null;
  axles?: number;
  wheelbaseMm?: number;
  heightMm?: number;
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
  // Scope snapshots, not price tables. In particular a light Belgian tractor
  // may still be subject to the charge by its N1/BC registration.
  if (x.day.startsWith('2026')) {
    if (x.country === 'PL' && x.day >= '2026-02-01' && x.combinationKg)
      toll = x.combinationKg > 3500 ? 'PL_ETOLL_REVIEW' : 'PL_LIGHT_REVIEW';
    if (x.country === 'BE' && x.motorKg) toll = x.motorKg > 3500 ? 'BE_VIAPASS_REVIEW' : 'BE_N1_BC_REVIEW';
    if (x.country === 'NL' && x.day >= '2026-07-01' && x.motorKg && x.motorKg > 3500) toll = 'NL_N2_N3_REVIEW';
    if (x.country === 'FR' && x.motorKg) {
      if (x.motorKg > 3500 || (x.heightMm && x.heightMm >= 3000)) {
        if (x.axles && x.axles >= 2) toll = x.axles === 2 ? 'FR_3_REVIEW' : 'FR_4_REVIEW';
      } else if (x.heightMm && x.heightMm > 0) toll = x.heightMm <= 2000 ? 'FR_1_REVIEW' : 'FR_2_REVIEW';
    }
  }
  if (x.operation === 'AETR') hours = 'AETR_REVIEW';
  else if (x.country === 'TR') hours = 'TR_REVIEW';
  else if (['DE', 'AT', 'FR', 'NL', 'BE', 'IT', 'ES', 'PL'].includes(x.country) && x.combinationKg) {
    if (x.combinationKg > 3500 || (x.day >= '2026-07-01' && x.combinationKg > 2500 && x.operation !== 'DOMESTIC'))
      hours = 'EU_561_REVIEW';
  }
  return { toll, hours, tariff: null, compliance: 'UNVERIFIED' as const };
}
