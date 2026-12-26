import type {
  DataSourceKind,
  GeocodingCandidate,
  ProviderCapability,
  ResolvedLocation,
  RouteObjective,
  RouteProvenanceEvidence,
  RoutingLocationInput,
  RoutingProviderId,
  TollChargeEvent,
  TruckRouteProfile,
} from '@freightos/contracts';
import type { z } from 'zod';
import type { financeCurrency } from '@freightos/contracts';
import type { ProviderRestrictionSignal, RawCountrySegmentTollStats } from '../toll-engine-types';

type Currency = z.infer<typeof financeCurrency>;

export interface AdapterGeocodeResult {
  status: 'RESOLVED' | 'AMBIGUOUS' | 'APPROXIMATE' | 'UNAVAILABLE';
  location: ResolvedLocation;
  alternatives: GeocodingCandidate[];
  warnings: string[];
}

export interface AdapterRawSegment {
  segmentId: string;
  sequence: number;
  countryCode: string;
  roadName: string | null;
  roadClass: 'MOTORWAY' | 'TRUNK' | 'PRIMARY' | 'SECONDARY' | 'URBAN' | 'FERRY' | 'RAIL' | 'UNKNOWN';
  isTollRoad: boolean | null;
  distanceKm: number;
  drivingMinutes: number;
  trafficDelayIncludedInEta: boolean;
  trafficDelayMinutesIncluded: number;
  elevationGainM: number | null;
  averageGradePct: number | null;
  borderWaitMinutes: number | null;
}

export interface AdapterRawRouteAlternative {
  providerRouteId: string;
  label: string;
  distanceKm: number;
  drivingMinutes: number;
  geometry: Array<[number, number]>;
  segments: AdapterRawSegment[];
  countryStats: RawCountrySegmentTollStats[];
  tollEvents: TollChargeEvent[];
  restrictionSignals: ProviderRestrictionSignal[];
  checkedDimensions: string[];
  objectiveHint?: RouteObjective;
  warnings: string[];
}

export interface AdapterRouteLegInput {
  origin: ResolvedLocation;
  destination: ResolvedLocation;
  profile: TruckRouteProfile;
  departureAtIso: string;
  objectives: readonly RouteObjective[];
  includeTraffic?: boolean;
  avoidTolls: boolean;
  avoidFerry: boolean;
  avoidCountries: readonly string[];
  currency: Currency;
  alternativeIndex?: number;
}

export interface AdapterRouteLegResult {
  providerId: RoutingProviderId;
  providerVersion: string;
  dataSourceKind: DataSourceKind;
  datasetId?: string;
  datasetVersion?: string;
  /** Authoritative canonical SHA-256 over generated Valhalla routing artifacts (F32). */
  artifactSha256?: string;
  /** Informational source PBF SHA-256 (never establishes artifact trust anchor). */
  osmSha256?: string;
  datasetSha256?: string;
  datasetChecksum?: string;
  provenanceEvidence?: RouteProvenanceEvidence;
  alternatives: AdapterRawRouteAlternative[];
}

export interface AdapterMatrixEntry {
  originIndex: number;
  destinationIndex: number;
  distanceKm: number | null;
  drivingMinutes: number | null;
}

export interface RoutingProviderAdapter {
  readonly providerId: RoutingProviderId;
  readonly providerVersion: string;
  getCapability(): ProviderCapability;
  geocode(location: RoutingLocationInput, signal: AbortSignal): Promise<AdapterGeocodeResult>;
  reverseGeocode?(lat: number, lng: number, signal: AbortSignal): Promise<AdapterGeocodeResult>;
  calculateTruckLeg(input: AdapterRouteLegInput, signal: AbortSignal): Promise<AdapterRouteLegResult>;
  calculateMatrix?(
    origins: ReadonlyArray<{ lat: number; lng: number }>,
    destinations: ReadonlyArray<{ lat: number; lng: number }>,
    profile: TruckRouteProfile,
    signal: AbortSignal,
  ): Promise<AdapterMatrixEntry[]>;
}
