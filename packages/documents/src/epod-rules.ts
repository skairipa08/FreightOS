import type {
  CreateEpodInput,
  EpodDeliveryStatus,
  EpodVerificationStatus,
} from '@freightos/contracts';

export interface EpodSanitizedGeo {
  geoConsentGiven: boolean;
  geoLat: number | null;
  geoLng: number | null;
  geoAccuracyM: number | null;
}

export interface EpodValidationResult {
  valid: boolean;
  errors: string[];
  sanitizedGeo: EpodSanitizedGeo;
  initialVerificationStatus: EpodVerificationStatus;
}

export const EPOD_ALLOWED_VERIFICATION_TRANSITIONS: Record<
  EpodVerificationStatus,
  readonly EpodVerificationStatus[]
> = {
  UNVERIFIED: ['PENDING_REVIEW', 'VERIFIED', 'DISPUTED'],
  PENDING_REVIEW: ['VERIFIED', 'DISPUTED'],
  VERIFIED: ['DISPUTED'],
  DISPUTED: ['PENDING_REVIEW', 'VERIFIED'],
};

export function canTransitionEpodVerification(
  from: EpodVerificationStatus,
  to: EpodVerificationStatus,
): boolean {
  return EPOD_ALLOWED_VERIFICATION_TRANSITIONS[from].includes(to);
}

/**
 * Guards GPS coordinates strictly behind explicit user consent (`geoConsentGiven === true`).
 * Never fabricates or preserves unconsented coordinates.
 */
export function sanitizeEpodGeo(input: {
  geoConsentGiven?: boolean;
  geoLat?: number | null;
  geoLng?: number | null;
  geoAccuracyM?: number | null;
}): EpodSanitizedGeo {
  if (input.geoConsentGiven !== true) {
    return {
      geoConsentGiven: false,
      geoLat: null,
      geoLng: null,
      geoAccuracyM: null,
    };
  }
  const hasBoth =
    typeof input.geoLat === 'number'
    && Number.isFinite(input.geoLat)
    && typeof input.geoLng === 'number'
    && Number.isFinite(input.geoLng);
  if (!hasBoth) {
    return {
      geoConsentGiven: true,
      geoLat: null,
      geoLng: null,
      geoAccuracyM: null,
    };
  }
  return {
    geoConsentGiven: true,
    geoLat: input.geoLat!,
    geoLng: input.geoLng!,
    geoAccuracyM:
      typeof input.geoAccuracyM === 'number' && Number.isFinite(input.geoAccuracyM)
        ? input.geoAccuracyM
        : null,
  };
}

/**
 * Validates ePOD delivery quantities, reservations, refusal reasons, and geo consent.
 * Keeps `deliveryStatus` strictly separate from `verificationStatus` (new ePOD always starts `UNVERIFIED`).
 */
export function validateEpodSubmission(input: CreateEpodInput): EpodValidationResult {
  const errors: string[] = [];
  const expected = input.expectedQuantity ?? null;
  const delivered = input.deliveredQuantity ?? null;
  const damaged = input.damagedQuantity ?? 0;
  const missing = input.missingQuantity ?? 0;

  if (expected !== null && delivered !== null && delivered + missing > expected + 0.0001) {
    errors.push('EPOD_DELIVERED_PLUS_MISSING_EXCEEDS_EXPECTED');
  }
  if (delivered !== null && damaged > delivered + 0.0001) {
    errors.push('EPOD_DAMAGED_EXCEEDS_DELIVERED');
  }

  const status: EpodDeliveryStatus = input.deliveryStatus;
  if (status === 'PARTIAL_DELIVERY') {
    const hasQtyDelta =
      missing > 0
      || (expected !== null && delivered !== null && delivered < expected);
    if (!hasQtyDelta) {
      errors.push('EPOD_PARTIAL_DELIVERY_REQUIRES_QUANTITY_SHORTFALL');
    }
  }
  if (status === 'DELIVERED_WITH_RESERVATIONS') {
    const hasReservationNote = Boolean(input.reservations?.trim()) || damaged > 0;
    if (!hasReservationNote) {
      errors.push('EPOD_RESERVATIONS_REQUIRED_FOR_RESERVATION_STATUS');
    }
  }
  if (status === 'REFUSED') {
    const hasReason = Boolean(input.reservations?.trim() || input.remarks?.trim());
    if (!hasReason) {
      errors.push('EPOD_REFUSAL_REASON_REQUIRED');
    }
    if (delivered !== null && delivered > 0) {
      errors.push('EPOD_REFUSED_MUST_NOT_HAVE_POSITIVE_DELIVERED_QTY');
    }
  }

  if (input.geoConsentGiven !== true && (input.geoLat != null || input.geoLng != null)) {
    errors.push('EPOD_GEO_COORDINATES_REQUIRE_CONSENT');
  }

  return {
    valid: errors.length === 0,
    errors,
    sanitizedGeo: sanitizeEpodGeo(input),
    initialVerificationStatus: 'UNVERIFIED',
  };
}
