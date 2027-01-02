import type { z } from 'zod';
import type {
  AppliedCalibration,
  CostInput,
  Curve,
  DecisionIntelligenceSummary,
  Exchange,
  MarketTerms,
  MatchingAlternative,
  MatchingCandidate,
  MatchingReason,
  MatchingSortObjective,
  ReturnLoadCandidate,
  Source,
  TripStatus,
  driverBaseStatusSchema,
  evidenceClass,
  financeCurrency,
  marketListing,
  marketStatus,
  matchingDistanceKindSchema,
  matchingEconomicSchema,
  trailerKind,
  vehicleBaseStatusSchema,
  vehicleTypeSchema,
} from '@freightos/contracts';

export type FinanceCurrency = z.infer<typeof financeCurrency>;
export type EvidenceClass = z.infer<typeof evidenceClass>;
export type MarketListingDto = z.infer<typeof marketListing>;
export type MarketStatus = z.infer<typeof marketStatus>;
export type TrailerKind = z.infer<typeof trailerKind>;
export type VehicleType = z.infer<typeof vehicleTypeSchema>;
export type VehicleBaseStatus = z.infer<typeof vehicleBaseStatusSchema>;
export type DriverBaseStatus = z.infer<typeof driverBaseStatusSchema>;
export type MatchingDistanceKind = z.infer<typeof matchingDistanceKindSchema>;
export type MatchingEconomic = z.infer<typeof matchingEconomicSchema>;

export interface MatchingRecordedLocation {
  city: string;
  country: string;
  lat?: number | null;
  lng?: number | null;
  recordedAt?: string | null;
  source: 'MANUAL' | 'LAST_TRIP_DESTINATION';
}

export interface MatchingListingInput {
  id: string;
  organizationId: string;
  recipientId: string | null;
  owner: { id: string; name: string; verified: boolean };
  recipient?: { id: string; name: string; verified: boolean };
  status: MarketStatus;
  version: number;
  publishedAt: string | null;
  saved: boolean;
  myBidStatus?: MarketListingDto['myBidStatus'];
  terms: MarketTerms;
  originLat?: number | null;
  originLng?: number | null;
  destinationLat?: number | null;
  destinationLng?: number | null;
}

export interface MatchingVehicleInput {
  energy?: string | null;
  space?: import('@freightos/contracts').Space;
  id: string;
  organizationId: string;
  plate: string;
  type: VehicleType;
  status: VehicleBaseStatus;
  archivedAt: string | null;
  payloadKg: number | null;
  volumeM3: number | null;
  pallets: number | null;
  equipment: string | null;
  trailerKind?: TrailerKind | null;
  technicalMaxCombinationKg?: number | null;
  technicalMaxGrossKg?: number | null;
  adrCertified?: boolean | null;
  adrVerifiedCertificate?: boolean | null;
  adrCertificateExpired?: boolean | null;
  reeferMinTempC?: number | null;
  reeferMaxTempC?: number | null;
  lastKnownCity?: string | null;
  lastKnownCountry?: string | null;
  lastKnownLat?: number | null;
  lastKnownLng?: number | null;
  locationRecordedAt?: string | null;
  locationSource?: 'MANUAL' | 'LAST_TRIP_DESTINATION' | null;
}

export interface MatchingDriverInput {
  shiftWindow?: string[];
  id: string;
  organizationId: string;
  firstName: string;
  lastName: string;
  status: DriverBaseStatus;
  archivedAt: string | null;
  licenseClass: string;
  licenseExpires: string | null;
  adrCertified?: boolean | null;
  adrVerifiedCertificate?: boolean | null;
  adrCertificateExpired?: boolean | null;
  licenseDocumentExpired?: boolean | null;
}

export interface MatchingTripWindow {
  id: string;
  vehicleId: string;
  trailerId: string | null;
  driverId: string;
  status: TripStatus;
  plannedPickup: string;
  plannedDelivery: string;
  deliveredAt?: string | null;
  destinationCity?: string | null;
  destinationCountry?: string | null;
}

export interface MatchingFinanceContext {
  currency: FinanceCurrency;
  date: string;
  curve?: Curve;
  emptyCurve?: Curve;
  fuelPrice?: string;
  fuelPriceCurrency?: FinanceCurrency;
  fuelSource?: Source;
  commission?: string;
  commissionSource?: Source;
  targetMargin?: string;
  lines?: readonly CostInput[];
  exchange?: readonly Exchange[];
  tollIncludesCrossings?: boolean;
  variableOnly?: boolean;
  restrictedByRole?: boolean;
  appliedCalibrations?: readonly AppliedCalibration[];
  existingEstimate?: {
    id: string;
    listingVersion: number;
    vehicleId: string | null;
    trailerId: string | null;
    currency?: FinanceCurrency;
    fxSnapshot?: readonly Exchange[];
    fuelLitres?: string | null;
    profit: string | null;
    totalCost: string | null;
    margin: string | null;
    breakEven?: string | null;
    targetRevenue?: string | null;
    costPerKm?: string | null;
    profitPerKm?: string | null;
    profitPerDay: string | null;
    coverage: 'FULL' | 'PARTIAL' | 'VARIABLE';
    evidence: EvidenceClass;
    fresh: boolean;
    appliedCalibrations?: readonly AppliedCalibration[];
    decisionIntelligence?: DecisionIntelligenceSummary | null;
  } | null;
}

export interface MatchingEvaluationOptions {
  nowIso: string;
  organizationId: string;
  organizationTimeZone?: string;
  manualLocation?: MatchingRecordedLocation | null;
  manualEmptyKm?: string;
  manualLoadedKm?: string;
  distanceSource?: 'USER_PROVIDED' | 'PROVIDER_TRUCK_ROUTE';
  syntheticDistanceUsed?: boolean;
  driveHours?: string;
  waitHours?: string;
  vehicleDays?: string;
  finance?: MatchingFinanceContext;
  availableAfterIso?: string | null;
  lastTripDestination?: {
    city: string;
    country: string;
    recordedAt: string;
  } | null;
}

export interface ReturnLoadEvaluationOptions extends MatchingEvaluationOptions {
  baselineTrip?: {
    id: string;
    originCity: string;
    originCountry: string;
    destinationCity: string;
    destinationCountry: string;
    plannedPickup: string;
    plannedDelivery: string;
    revenue: string;
    currency: FinanceCurrency;
    payloadKg?: number | null;
    loadedKm: string;
    emptyKm?: string | null;
    emptyReturnKm?: string | null;
    driveHours: string;
    waitHours: string;
    vehicleDays: string;
  } | null;
  returnTargetCity?: string;
  returnTargetCountry?: string;
  returnTargetLat?: number | null;
  returnTargetLng?: number | null;
  maxDetourKm?: number;
  baselineEmptyKm?: string;
  baselineLoadedKm?: string;
  baselineEmptyReturnKm?: string;
  baselineTollAmount?: string;
  returnPostEmptyKm?: string;
  returnTollAmount?: string;
  baselinePayloadKg?: number;
}

export interface EligibilityEvaluationResult {
  status: 'ELIGIBLE' | 'CONDITIONAL' | 'INELIGIBLE';
  reasons: MatchingReason[];
  effectivePayloadKg: number | null;
  tractorPayloadKg: number | null;
  trailerPayloadKg: number | null;
  technicalMaxCombinationKg: number | null;
  effectiveVolumeM3: number | null;
  effectivePallets: number | null;
  missingFields: string[];
  capacityUtilization: number | null;
}

export interface LocationEvaluationResult {
  vehicleCity: string | null;
  vehicleCountry: string | null;
  recordedAt: string | null;
  source: 'MANUAL' | 'LAST_TRIP_DESTINATION' | 'UNAVAILABLE';
  distanceKind: MatchingDistanceKind;
  emptyKm: number | null;
  emptyKmExplicitZero: boolean;
  loadedKm: number | null;
  corridorMatch: 'SAME_CITY' | 'SAME_COUNTRY' | 'ROAD_DISTANCE_KNOWN' | 'UNKNOWN';
  timingVerified: false;
  score0To1: number;
}

export interface RankedSearchOutput {
  items: MatchingCandidate[];
  counts: {
    eligible: number;
    conditional: number;
    ineligible: number;
  };
}

export type { MatchingAlternative, MatchingCandidate, MatchingReason, MatchingSortObjective, ReturnLoadCandidate };
