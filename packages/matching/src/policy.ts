import { z } from 'zod';

export const MATCHING_POLICY_VERSION = '0.1.0-experimental';

export const matchingWeightsSchema = z.strictObject({
  vehicleCapacity: z.number().positive(),
  timingAvailability: z.number().positive(),
  locationCorridor: z.number().positive(),
  dataCompleteness: z.number().positive(),
}).refine(
  w => Math.abs(w.vehicleCapacity + w.timingAvailability + w.locationCorridor + w.dataCompleteness - 1) < 1e-9,
  { message: 'Matching weights must sum to 1.0' },
);

export type MatchingWeights = z.infer<typeof matchingWeightsSchema>;

/**
 * Engineering assumption weights for Sprint 08 deterministic scoring.
 * Marked experimental until field calibration in Sprint 11-12.
 */
export const DEFAULT_MATCHING_WEIGHTS: MatchingWeights = matchingWeightsSchema.parse({
  vehicleCapacity: 0.30,
  timingAvailability: 0.25,
  locationCorridor: 0.25,
  dataCompleteness: 0.20,
});
