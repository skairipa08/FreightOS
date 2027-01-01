import { z } from 'zod';
import { country, idSchema } from './index';
import {
  appliedCalibrationSchema,
  breakEvenThresholdsSchema,
  costBehaviorSummarySchema,
  decimalInput,
  evidenceClass,
  exchangeInput,
  financeCurrency,
  sourceSchema,
} from './finance';
import { energySchema } from './finance';
import { vehicleTypeSchema } from './vehicles';

const instant = z.iso.datetime({ offset: true });
const text = (max: number) => z.string().trim().min(1).max(max);

export const routingProviderIdSchema = z.enum(['HERE', 'PTV_LOGISTICS', 'CUSTOM', 'FIXTURE']);
export const dataSourceKindSchema = z.enum(['LIVE_PROVIDER', 'FIXTURE_SYNTHETIC', 'USER_PROVIDED', 'UNAVAILABLE']);

export const routingBillingOperationSchema = z.enum([
  'GEOCODE',
  'REVERSE_GEOCODE',
  'ROUTE_LEG',
  'TOLL',
  'MATRIX',
  'WEATHER_BATCH',
  'TRAFFIC',
  'RETRY',
  'FALLBACK',
]);

export const routingBillingBreakdownSchema = z.object({
  geocodeUnits: z.number().int().nonnegative().default(0),
  reverseGeocodeUnits: z.number().int().nonnegative().default(0),
  routeLegUnits: z.number().int().nonnegative().default(0),
  tollUnits: z.number().int().nonnegative().default(0),
  matrixUnits: z.number().int().nonnegative().default(0),
  weatherBatchUnits: z.number().int().nonnegative().default(0),
  trafficUnits: z.number().int().nonnegative().default(0),
  retryUnits: z.number().int().nonnegative().default(0),
  fallbackUnits: z.number().int().nonnegative().default(0),
  totalUnits: z.number().int().nonnegative().default(0),
});

export const dataValueKindSchema = z.enum([
  'MEASURED',
  'VERIFIED_ZERO',
  'ESTIMATED',
  'SYNTHETIC_FIXTURE',
  'NOT_APPLICABLE',
  'MISSING',
]);

export const dataProvenanceSchema = z.object({
  source: z.string(),
  sourceVersion: z.string().nullable().default(null),
  retrievedAt: instant,
  validFrom: instant.nullable().default(null),
  validTo: instant.nullable().default(null),
  forecastIssuedAt: instant.nullable().default(null),
  forecastValidAt: instant.nullable().default(null),
  confidence: z.enum(['HIGH', 'MEDIUM', 'LOW', 'UNAVAILABLE']),
  coverage: z.enum(['FULL', 'PARTIAL', 'UNAVAILABLE']),
  valueKind: dataValueKindSchema,
  assumption: z.string().nullable().default(null),
  modelVersion: z.string().nullable().default(null),
});

export const countryTollSupportSchema = z.enum([
  'LIVE_VERIFIED',
  'PROVIDER_DOCUMENTED',
  'TRANSITION_REGIME',
  'PARTIAL_COVERAGE',
  'VIGNETTE_ONLY',
  'UNVERIFIED_EXTERNAL',
  'UNSUPPORTED',
]);

export const countryTollCoverageEntrySchema = z.object({
  countryCode: country,
  countryNameTr: z.string(),
  countryNameEn: z.string(),
  countryNameDe: z.string(),
  corridorPriority: z.enum(['TR_EU_PRIMARY', 'EU_CORE', 'NON_EU_CORRIDOR']),
  distanceTollSupported: z.boolean(),
  vignetteSupported: z.boolean(),
  bridgeTunnelSupported: z.boolean(),
  ferryRailSupported: z.boolean(),
  euroCo2ClassDifferentiated: z.boolean(),
  supportStatus: countryTollSupportSchema,
  liveVerified: z.boolean().default(false),
  regimeTransitionDate: z.string().nullable().default(null),
  regimeNote: z.string().nullable().default(null),
  notes: z.string(),
});

export const providerCapabilitySchema = z.object({
  providerId: routingProviderIdSchema,
  displayName: z.string(),
  isSyntheticTestOnly: z.boolean(),
  configured: z.boolean(),
  geocoding: z.boolean(),
  reverseGeocoding: z.boolean(),
  truckRouting: z.boolean(),
  alternativeRoutes: z.boolean(),
  geometry: z.boolean(),
  roadSegments: z.boolean(),
  countryBreakdown: z.boolean(),
  tollCalculation: z.boolean(),
  vignetteSupport: z.boolean(),
  ferryRailTolls: z.boolean(),
  vehicleRestrictions: z.boolean(),
  routeMatrix: z.boolean(),
  trafficCapabilities: z.enum(['NONE', 'HISTORICAL_SCHEDULED', 'LIVE_TRAFFIC']),
  cacheTtlSeconds: z.number().int().nonnegative(),
  cachePolicy: z.string(),
  supportedCountries: z.array(country),
  partialCountries: z.array(country),
  unverifiedCountries: z.array(country),
});

export const providerHealthStatusSchema = z.enum(['HEALTHY', 'DEGRADED', 'CIRCUIT_OPEN', 'UNCONFIGURED', 'BLOCKED_EXTERNAL_PROVIDER']);

export const providerHealthSchema = z.object({
  providerId: routingProviderIdSchema,
  status: providerHealthStatusSchema,
  configured: z.boolean(),
  isSyntheticTestOnly: z.boolean(),
  circuitState: z.enum(['CLOSED', 'OPEN', 'HALF_OPEN']),
  consecutiveFailures: z.number().int().nonnegative(),
  lastErrorCode: z.string().nullable(),
  lastCheckedAt: instant.nullable(),
});

export const locationKindSchema = z.enum([
  'FULL_ADDRESS',
  'POSTAL_CODE',
  'CITY_COUNTRY',
  'COORDINATES',
  'WAREHOUSE',
  'FACTORY',
  'LOGISTICS_TERMINAL',
  'PICKUP_POINT',
  'DELIVERY_POINT',
  'MAP_PIN',
  'VEHICLE_LAST_KNOWN',
  'LIVE_GPS',
]);

export const locationPrecisionSchema = z.enum([
  'GATE_EXACT',
  'BUILDING_ROOFTOP',
  'STREET_SEGMENT',
  'POSTAL_AREA',
  'CITY_APPROXIMATE',
  'REGION_APPROXIMATE',
  'UNVERIFIED',
]);

export const locationVerificationStatusSchema = z.enum([
  'VERIFIED',
  'USER_CONFIRMED',
  'AMBIGUOUS',
  'APPROXIMATE',
  'UNVERIFIED',
]);

export const routingLocationInputSchema = z.strictObject({
  id: idSchema.optional(),
  kind: locationKindSchema.default('CITY_COUNTRY'),
  addressLine: text(240).optional(),
  postalCode: text(24).optional(),
  city: text(120).optional(),
  country: country.optional(),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  gateLat: z.number().min(-90).max(90).nullable().optional(),
  gateLng: z.number().min(-180).max(180).nullable().optional(),
  gateLabel: text(120).optional(),
  timeZone: text(80).optional(),
  source: z.string().trim().min(1).max(64).optional(),
  userConfirmedPin: z.boolean().optional(),
  selectedAlternativeId: text(120).optional(),
  updatedAt: instant.optional(),
});

export const geocodingCandidateSchema = z.object({
  candidateId: z.string(),
  label: z.string(),
  normalizedAddress: z.string(),
  city: z.string(),
  region: z.string().nullable(),
  postalCode: z.string().nullable(),
  countryCode: country,
  timeZone: z.string().nullable(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  precision: locationPrecisionSchema,
  confidence: z.number().min(0).max(1),
});

export const resolvedLocationSchema = z.object({
  id: idSchema.nullable(),
  kind: locationKindSchema,
  source: z.string(),
  precision: locationPrecisionSchema,
  geocodingProvider: routingProviderIdSchema.nullable(),
  verificationStatus: locationVerificationStatusSchema,
  updatedAt: instant.nullable(),
  countryCode: country.nullable(),
  city: z.string().nullable(),
  postalCode: z.string().nullable(),
  timeZone: z.string().nullable(),
  confidence: z.number().min(0).max(1).nullable(),
  originalAddress: z.string().nullable(),
  normalizedAddress: z.string().nullable(),
  lat: z.number().min(-90).max(90).nullable(),
  lng: z.number().min(-180).max(180).nullable(),
  gateLat: z.number().min(-90).max(90).nullable(),
  gateLng: z.number().min(-180).max(180).nullable(),
  gateOperationalOffsetM: z.number().nonnegative().nullable(),
  doorToDoorVerified: z.boolean(),
  approximateWarning: z.boolean(),
  alternatives: z.array(geocodingCandidateSchema),
});

export const geocodeRequestSchema = z.strictObject({
  location: routingLocationInputSchema,
  preferredProvider: routingProviderIdSchema.optional(),
  persistReference: z.boolean().default(false),
});

export const geocodeResponseSchema = z.object({
  status: z.enum(['RESOLVED', 'AMBIGUOUS', 'APPROXIMATE', 'UNAVAILABLE', 'PROVIDER_UNCONFIGURED']),
  providerId: routingProviderIdSchema.nullable(),
  dataSourceKind: dataSourceKindSchema,
  location: resolvedLocationSchema,
  referenceId: idSchema.nullable(),
  warnings: z.array(z.string()),
});

export const adrTunnelCodeSchema = z.enum(['NONE', 'B', 'C', 'D', 'E']);
export const euroEmissionClassSchema = z.enum(['EURO_6', 'EURO_5', 'EURO_4', 'EURO_3', 'EURO_2', 'EURO_1', 'ZERO_EMISSION', 'UNKNOWN']);
export const co2TollClassSchema = z.enum(['CLASS_1', 'CLASS_2', 'CLASS_3', 'CLASS_4', 'CLASS_5', 'UNKNOWN']);

export const truckRouteProfileSchema = z.object({
  vehicleId: idSchema.nullable(),
  trailerId: idSchema.nullable(),
  vehicleCategory: vehicleTypeSchema,
  combinationType: z.enum(['TRACTOR_TRAILER', 'TRACTOR_SOLO', 'RIGID', 'VAN']),
  totalLengthMm: z.number().int().positive().nullable(),
  totalWidthMm: z.number().int().positive().nullable(),
  totalHeightMm: z.number().int().positive().nullable(),
  tractorCurbKg: z.number().int().positive().nullable(),
  trailerCurbKg: z.number().int().positive().nullable(),
  payloadKg: z.number().int().nonnegative(),
  actualTotalCombinationKg: z.number().int().positive().nullable(),
  technicalMaxCombinationKg: z.number().int().positive().nullable(),
  wheelbaseMm: z.number().int().positive().nullable().optional(),
  totalAxleCount: z.number().int().min(2).max(20).nullable(),
  axleLoadsKg: z.array(z.number().int().positive()).nullable(),
  euroClass: euroEmissionClassSchema,
  co2Class: co2TollClassSchema,
  adrClass: z.string().nullable(),
  adrTunnelCode: adrTunnelCodeSchema,
  fuelEnergyType: energySchema.nullable(),
  specialPermits: z.array(z.string()),
  profileVersionHash: z.string(),
  missingFields: z.array(z.string()),
});

export const restrictionStatusSchema = z.enum([
  'CHECKED_CLEAR',
  'VIOLATION',
  'WARNING',
  'NOT_CHECKED_MISSING_PROFILE',
  'NOT_CHECKED_PROVIDER_UNSUPPORTED',
]);

export const restrictionIssueSchema = z.object({
  code: z.string(),
  dimension: z.enum([
    'HEIGHT',
    'WIDTH',
    'LENGTH',
    'WEIGHT',
    'AXLE_LOAD',
    'TRUCK_BAN',
    'ADR_TUNNEL',
    'LOW_EMISSION_ZONE',
    'TIME_BAN',
    'TEMPORARY_CLOSURE',
    'SEASONAL',
  ]),
  severity: z.enum(['VIOLATION', 'WARNING', 'UNKNOWN']),
  countryCode: country.nullable(),
  segmentId: z.string().nullable(),
  limitValue: z.string().nullable(),
  vehicleValue: z.string().nullable(),
  message: z.string(),
});

export const routeRestrictionsSchema = z.object({
  height: restrictionStatusSchema,
  width: restrictionStatusSchema,
  length: restrictionStatusSchema,
  totalWeight: restrictionStatusSchema,
  axleLoad: restrictionStatusSchema,
  truckBan: restrictionStatusSchema,
  adrTunnel: restrictionStatusSchema,
  lowEmissionZone: restrictionStatusSchema,
  timeDependentBan: restrictionStatusSchema,
  temporaryClosure: restrictionStatusSchema,
  seasonalRestriction: restrictionStatusSchema,
  vehicleRestrictionsChecked: z.boolean(),
  legalClearanceConfirmed: z.boolean(),
  checkedDimensions: z.array(z.string()),
  unknownDimensions: z.array(z.string()),
  violations: z.array(restrictionIssueSchema),
  warnings: z.array(restrictionIssueSchema),
  legalComplianceDisclaimer: z.literal('NOT_FULL_LEGAL_COMPLIANCE'),
});

export const tollChargeTypeSchema = z.enum([
  'DISTANCE_TOLL',
  'VIGNETTE',
  'BRIDGE',
  'TUNNEL',
  'SPECIAL_ROAD',
  'FERRY',
  'RAIL',
  'URBAN_LEZ',
]);

export const tollCoverageStatusSchema = z.enum([
  'VERIFIED_PRICED',
  'VERIFIED_FREE_ROAD',
  'PARTIAL',
  'UNAVAILABLE',
]);

export const vignetteOwnershipSchema = z.enum([
  'EXISTING_VALID',
  'NEW_PURCHASE_REQUIRED',
  'NOT_APPLICABLE',
]);

export const tollManualOverrideSchema = z.object({
  overriddenBy: idSchema,
  overriddenAt: instant,
  reason: z.string().min(3).max(240),
  sourceLabel: z.string().min(1).max(120),
  originalAmount: decimalInput.nullable(),
  originalCurrency: financeCurrency.nullable(),
  originalCoverageStatus: tollCoverageStatusSchema,
});

export const tollChargeEventSchema = z.object({
  chargeEventId: z.string(),
  chargeKey: z.string(),
  country: country,
  operator: z.string(),
  chargeType: tollChargeTypeSchema,
  segmentId: z.string().nullable(),
  crossingAt: instant.nullable(),
  vehicleClass: z.string(),
  amount: decimalInput.nullable(),
  currency: financeCurrency,
  normalizedAmount: decimalInput.nullable(),
  normalizedCurrency: financeCurrency,
  taxBasis: z.enum(['NET', 'GROSS', 'EXEMPT', 'UNKNOWN']),
  tariffVersion: z.string(),
  source: z.string(),
  calculatedAt: instant,
  coverageStatus: tollCoverageStatusSchema,
  vignetteOwnership: vignetteOwnershipSchema.default('NOT_APPLICABLE'),
  vignetteValidityWindow: z.object({ from: instant, to: instant }).nullable().default(null),
  additionalCashOutflow: decimalInput.nullable().default(null),
  accountingAllocatedAmount: decimalInput.nullable().default(null),
  isParentSummary: z.boolean().default(false),
  manualOverride: tollManualOverrideSchema.nullable().default(null),
});

export const tollCountryTotalSchema = z.object({
  countryCode: country,
  distanceKm: z.number().nonnegative(),
  tollRoadKm: z.number().nonnegative(),
  freeRoadKm: z.number().nonnegative(),
  unknownTollKm: z.number().nonnegative(),
  knownAmount: decimalInput,
  currency: financeCurrency,
  coverageStatus: tollCoverageStatusSchema,
});

export const tollSummarySchema = z.object({
  coverageStatus: tollCoverageStatusSchema,
  currency: financeCurrency,
  knownTotalAmount: decimalInput,
  completeTotalAmount: decimalInput.nullable(),
  cashOutflowAdditionalAmount: decimalInput,
  accountingAllocatedAmount: decimalInput,
  redactedByRole: z.boolean().optional(),
  verifiedFreeRoadKm: z.number().nonnegative(),
  unknownTollKm: z.number().nonnegative(),
  doubleCountCheckPassed: z.boolean(),
  vignetteDeduplicatedCount: z.number().int().nonnegative(),
  countryTotals: z.array(tollCountryTotalSchema),
  events: z.array(tollChargeEventSchema),
  missingCountries: z.array(country),
});

export const routeLegKindSchema = z.enum([
  'EMPTY_APPROACH',
  'LOADED_HAUL',
  'RETURN_EMPTY_APPROACH',
  'RETURN_LOADED_HAUL',
  'RETURN_POST_EMPTY',
  'BASELINE_EMPTY_RETURN',
  'WAYPOINT_SEGMENT',
]);

export const segmentDurationBreakdownSchema = z.object({
  drivingMinutes: z.number().nonnegative(),
  trafficDelayMinutes: z.number().nonnegative().default(0),
  waitMinutes: z.number().nonnegative().default(0),
  loadingMinutes: z.number().nonnegative().default(0),
  unloadingMinutes: z.number().nonnegative().default(0),
  workingMinutes: z.number().nonnegative().default(0),
  breakMinutes: z.number().nonnegative().default(0),
  restMinutes: z.number().nonnegative().default(0),
  ferryMinutes: z.number().nonnegative().default(0),
  calendarDurationMinutes: z.number().nonnegative(),
});

export const segmentRiskFlagSchema = z.enum([
  'HIGH_WIND',
  'HEAVY_PRECIP',
  'FREEZING_RISK',
  'SEVERE_TRAFFIC',
  'STEEP_GRADE',
  'BORDER_WAIT',
  'DRIVER_REST_REQUIRED',
  'NIGHT_TARIFF_TRANSITION',
  'HORIZON_EXCEEDED',
]);

export const icingRiskSchema = z.enum(['NONE', 'LOW', 'MODERATE', 'HIGH', 'UNKNOWN']);

export const segmentWeatherSampleSchema = z.object({
  sampleId: z.string(),
  segmentId: z.string(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  etaUtc: instant,
  temperatureC: z.number().nullable(),
  rainMmPerHr: z.number().nonnegative().nullable(),
  snowCmPerHr: z.number().nonnegative().nullable(),
  visibilityM: z.number().nonnegative().nullable(),
  windSpeedKmh: z.number().nonnegative().nullable(),
  windFromDeg: z.number().min(0).max(360).nullable(),
  windGustKmh: z.number().nonnegative().nullable(),
  icingRisk: icingRiskSchema,
  headwindKmh: z.number().nullable(),
  crosswindKmh: z.number().nonnegative().nullable(),
  forecastIssuedAt: instant.nullable(),
  forecastValidAt: instant.nullable(),
  horizonExceeded: z.boolean().default(false),
  provenance: dataProvenanceSchema,
});

export const routeSegmentSchema = z.object({
  segmentId: z.string(),
  sequence: z.number().int().nonnegative(),
  countryCode: country,
  roadName: z.string().nullable(),
  roadClass: z.enum(['MOTORWAY', 'TRUNK', 'PRIMARY', 'SECONDARY', 'URBAN', 'FERRY', 'RAIL', 'UNKNOWN']),
  isTollRoad: z.boolean().nullable(),
  distanceKm: z.number().nonnegative(),
  drivingMinutes: z.number().nonnegative(),
  estimatedArrivalAt: instant,
  entryAtUtc: instant.optional(),
  exitAtUtc: instant.optional(),
  localTimeZone: z.string().optional(),
  localEntryIso: z.string().optional(),
  localExitIso: z.string().optional(),
  bearingDeg: z.number().min(0).max(360).nullable().optional(),
  startCoord: z.tuple([z.number(), z.number()]).nullable().optional(),
  endCoord: z.tuple([z.number(), z.number()]).nullable().optional(),
  payloadKg: z.number().int().nonnegative().optional(),
  grossWeightKg: z.number().int().nonnegative().nullable().optional(),
  durationBreakdown: segmentDurationBreakdownSchema.optional(),
  trafficDelayIncludedInEta: z.boolean(),
  trafficDelayMinutesIncluded: z.number().nonnegative(),
  trafficDelaySource: z.enum(['PROVIDER_ETA_INCLUDED', 'EXTERNAL_TRAFFIC_OVERLAY', 'HISTORICAL_PROFILE', 'NONE']).optional(),
  trafficCoverageStatus: z.enum(['FULL', 'PARTIAL', 'UNAVAILABLE']).optional(),
  elevationGainM: z.number().nullable(),
  averageGradePct: z.number().nullable(),
  weatherSampleAtIso: instant,
  weatherCondition: z.string().nullable(),
  windSpeedKmh: z.number().nonnegative().nullable(),
  windDirectionDeg: z.number().min(0).max(360).nullable(),
  weatherSample: segmentWeatherSampleSchema.nullable().optional(),
  borderWaitMinutes: z.number().nonnegative().nullable(),
  tollCalculatedAtUtc: instant.optional(),
  riskFlags: z.array(segmentRiskFlagSchema).optional(),
});

export const trafficIncidentSchema = z.object({
  incidentId: z.string(),
  kind: z.enum(['ACCIDENT', 'ROADWORKS', 'CLOSURE', 'CONGESTION', 'SEASONAL_RESTRICTION']),
  severity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']),
  segmentId: z.string().nullable(),
  delayMinutes: z.number().nonnegative(),
  validFrom: instant.nullable(),
  validTo: instant.nullable(),
  description: z.string(),
  source: z.string(),
});

export const trafficSummarySchema = z.object({
  coverageStatus: z.enum(['FULL', 'PARTIAL', 'UNAVAILABLE']),
  mode: z.enum(['LIVE_AND_HISTORICAL', 'HISTORICAL_ONLY', 'LIVE_IGNORED_FUTURE_DEPARTURE', 'UNAVAILABLE']),
  totalDelayMinutes: z.number().nonnegative().nullable(),
  includedInProviderEta: z.boolean(),
  additionalDelayMinutes: z.number().nonnegative().nullable(),
  incidents: z.array(trafficIncidentSchema),
  provenance: dataProvenanceSchema,
});

export const weatherSummarySchema = z.object({
  coverageStatus: z.enum(['FULL', 'PARTIAL', 'HORIZON_EXCEEDED', 'UNAVAILABLE']),
  providerId: z.string().nullable(),
  sampleCount: z.number().int().nonnegative(),
  batchQueryCount: z.number().int().nonnegative(),
  horizonLimitHours: z.number().int().nonnegative(),
  maxHeadwindKmh: z.number().nullable(),
  minTemperatureC: z.number().nullable(),
  maxPrecipitationMmPerHr: z.number().nonnegative().nullable(),
  icingRiskDetected: z.boolean(),
  samples: z.array(segmentWeatherSampleSchema),
  provenance: dataProvenanceSchema,
});

export const environmentalFuelImpactSchema = z.object({
  modelVersion: z.string(),
  calibrationStatus: z.enum(['UNVERIFIED_ENGINEERING_ESTIMATE', 'TELEMETRY_CALIBRATED']),
  gradeLitres: z.string().nullable(),
  speedTrafficLitres: z.string().nullable(),
  idleLitres: z.string().nullable(),
  temperatureLitres: z.string().nullable(),
  precipitationLitres: z.string().nullable(),
  windLitres: z.string().nullable(),
  reeferAuxLitres: z.string().nullable(),
  totalDeltaLitres: z.string().nullable(),
  costDelta: z.string().nullable(),
  currency: financeCurrency,
  curveDoubleCountGuard: z.object({
    curveIncludesIdle: z.boolean(),
    curveIncludesAuxiliary: z.boolean(),
    skippedFactors: z.array(z.string()),
  }),
  perLegDeltas: z.array(z.object({
    legId: z.string(),
    payloadKg: z.number().int().nonnegative(),
    totalDeltaLitres: z.string(),
    headwindAvgKmh: z.number().nullable(),
    gradeDeltaLitres: z.string(),
    windDeltaLitres: z.string(),
  })),
  provenance: dataProvenanceSchema,
});

export const driverRuleRegimeSchema = z.enum(['TR_KTY_M98', 'EU_561_2006', 'AETR']);

export const driverInitialStateInputSchema = z.strictObject({
  regime: driverRuleRegimeSchema.optional(),
  regimeSelected: z.boolean().optional(),
  regimeEffectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  multiManning: z.boolean().optional(),
  multiManningKnown: z.boolean().optional(),
  historyKnown: z.boolean().default(false),
  drivingSinceLastBreakMinutes: z.number().int().min(0).max(270).default(0),
  dailyDrivingUsedMinutes: z.number().int().min(0).max(600).default(0),
  weeklyDrivingUsedMinutes: z.number().int().min(0).max(3360).default(0),
  fortnightlyDrivingUsedMinutes: z.number().int().min(0).max(5400).optional(),
  fortnightlyDrivingKnown: z.boolean().optional(),
  extendedDailyDrivingUsedThisWeek: z.number().int().min(0).max(2).default(0),
  reducedDailyRestsUsedSinceWeeklyRest: z.number().int().min(0).max(3).default(0),
  hoursSinceLastWeeklyRest: z.number().min(0).max(168).default(0),
  lastWeeklyRestWasReduced: z.boolean().optional(),
  weeklyRestCompensationKnown: z.boolean().optional(),
  weeklyRestCompensationOwedMinutes: z.number().int().min(0).max(2700).optional(),
  allowSplitBreak15Plus30: z.boolean().default(false),
});

export const scheduledRestEventSchema = z.object({
  eventId: z.string(),
  kind: z.enum([
    'MANDATORY_BREAK_45M',
    'SPLIT_BREAK_15M',
    'SPLIT_BREAK_30M',
    'DAILY_REST_11H',
    'DAILY_REST_REDUCED_9H',
    'WEEKLY_REST_45H',
    'WEEKLY_REST_REDUCED_24H',
    'MULTI_MANNING_REST_9H',
  ]),
  atSegmentId: z.string().nullable(),
  startAtUtc: instant,
  endAtUtc: instant,
  durationMinutes: z.number().int().nonnegative(),
  localTimeZone: z.string(),
  localStartIso: z.string(),
  reason: z.string(),
  legalReference: z.string(),
});

export const deliveryWindowComplianceSchema = z.object({
  promisedByUtc: instant.nullable(),
  estimatedArrivalUtc: instant,
  status: z.enum([
    'MEETS_WINDOW',
    'MISSES_WINDOW',
    'UNVERIFIED_MISSING_HISTORY',
    'NO_WINDOW_SPECIFIED',
  ]),
  slackMinutes: z.number().nullable(),
});

export const driverComplianceSummarySchema = z.object({
  regime: driverRuleRegimeSchema,
  ruleVersion: z.string(),
  complianceStatus: z.enum([
    'COMPLIANT_VERIFIED',
    'NON_COMPLIANT_WINDOW',
    'UNVERIFIED_MISSING_DRIVER_HISTORY',
    'UNVERIFIED_NOT_CALCULATED',
  ]),
  historyKnown: z.boolean(),
  multiManning: z.boolean(),
  totalDrivingMinutes: z.number().nonnegative(),
  totalBreakMinutes: z.number().nonnegative(),
  totalDailyRestMinutes: z.number().nonnegative(),
  totalWeeklyRestMinutes: z.number().nonnegative(),
  totalWaitMinutes: z.number().nonnegative(),
  totalCalendarMinutes: z.number().nonnegative(),
  scheduledEvents: z.array(scheduledRestEventSchema),
  warnings: z.array(z.string()),
  deliveryWindow: deliveryWindowComplianceSchema,
});

export const waitEventKindSchema = z.enum([
  'BORDER_CROSSING',
  'CUSTOMS',
  'LOADING',
  'UNLOADING',
  'PORT',
  'FERRY',
  'TERMINAL',
  'OPERATIONAL_WAIT',
]);

export const waitEventSourceKindSchema = z.enum([
  'USER_PROVIDED',
  'PROVIDER_ESTIMATE',
  'HISTORICAL',
  'ACTUAL',
  'UNAVAILABLE',
]);

export const operationalWaitEventInputSchema = z.strictObject({
  kind: waitEventKindSchema,
  locationLabel: text(120),
  countryCode: country.optional(),
  segmentId: z.string().max(120).optional(),
  afterLegSequence: z.number().int().nonnegative().optional(),
  estimatedMinutes: z.number().int().min(0).max(10_080).nullable(),
  actualMinutes: z.number().int().min(0).max(10_080).nullable().optional(),
  countsAsWorkingTime: z.boolean().default(true),
  idleFuelActive: z.boolean().default(false),
  ferryBunkRestQualified: z.boolean().default(false),
  sourceKind: waitEventSourceKindSchema.default('USER_PROVIDED'),
});

export const operationalWaitEventSchema = z.object({
  waitEventId: z.string(),
  kind: waitEventKindSchema,
  locationLabel: z.string(),
  countryCode: country.nullable(),
  segmentId: z.string().nullable(),
  startAtUtc: instant.nullable(),
  endAtUtc: instant.nullable(),
  estimatedMinutes: z.number().int().nonnegative().nullable(),
  actualMinutes: z.number().int().nonnegative().nullable(),
  countsAsLegalRest: z.boolean(),
  countsAsWorkingTime: z.boolean(),
  idleFuelActive: z.boolean(),
  sourceKind: waitEventSourceKindSchema,
  provenance: dataProvenanceSchema,
});

export const recalculationLoopReportSchema = z.object({
  iterationsRun: z.number().int().positive(),
  maxIterations: z.number().int().positive(),
  converged: z.boolean(),
  convergenceReason: z.string(),
  etaShiftMinutesLastIteration: z.number().nonnegative(),
  triggeredWeatherRefresh: z.boolean(),
  triggeredTollReevaluation: z.boolean(),
  uncertaintyNotes: z.array(z.string()),
});

export const economicScenarioSchema = z.object({
  scenarioKind: z.enum(['BASE', 'OPTIMISTIC', 'PESSIMISTIC']),
  label: z.string(),
  assumptions: z.array(z.string()),
  totalCalendarMinutes: z.number().nonnegative(),
  estimatedArrivalUtc: instant,
  fuelLitres: z.string().nullable(),
  tollCost: z.string().nullable(),
  totalCost: z.string().nullable(),
  profit: z.string().nullable(),
  margin: z.string().nullable(),
  breakEvenRevenue: z.string().nullable(),
  targetRevenue: z.string().nullable(),
  profitPerKm: z.string().nullable(),
  profitPerVehicleDay: z.string().nullable(),
  comparable: z.boolean(),
  economicScope: z.enum(['FULL', 'VARIABLE', 'UNAVAILABLE']),
  disclaimer: z.literal('SENSITIVITY_SCENARIO_NO_CALIBRATED_PROBABILITY'),
});

export const alternativeStatusMatrixSchema = z.object({
  routeAccuracy: z.enum(['VERIFIED_TRUCK_ROUTE', 'APPROXIMATE_CITY_LEVEL_ROUTE', 'USER_ROAD_DISTANCE', 'UNAVAILABLE']),
  economicScope: z.enum(['FULL', 'VARIABLE', 'UNAVAILABLE']),
  tollCoverage: tollCoverageStatusSchema,
  trafficCoverage: z.enum(['FULL', 'PARTIAL', 'UNAVAILABLE']),
  weatherCoverage: z.enum(['FULL', 'PARTIAL', 'HORIZON_EXCEEDED', 'UNAVAILABLE']),
  legalCompliance: z.enum(['COMPLIANT_VERIFIED', 'NON_COMPLIANT_WINDOW', 'UNVERIFIED_MISSING_DRIVER_HISTORY', 'UNVERIFIED_NOT_CALCULATED']),
});

export const routeLegCountryBreakdownSchema = z.object({
  countryCode: country,
  distanceKm: z.number().nonnegative(),
  drivingMinutes: z.number().nonnegative(),
  tollAmount: decimalInput.nullable(),
  currency: financeCurrency,
  coverageStatus: tollCoverageStatusSchema,
});

export const PERMITTED_CUSTOM_LICENSES_LIST = ['ODBL-1.0', 'ODBL', 'CC-BY-4.0', 'CC-BY-SA-4.0'] as const;

export const routeProvenanceEvidenceSchema = z.object({
  verified: z.boolean(),
  trustAnchorVerified: z.boolean().default(false),
  gatewayIdentity: z.string().nullable(),
  datasetId: z.string().nullable(),
  datasetVersion: z.string().nullable().optional(),
  datasetChecksum: z.string().nullable(),
  checksumAlgorithm: z.enum(['MD5', 'SHA256']).nullable(),
  checksumVerifiedByComparison: z.boolean(),
  license: z.string().nullable(),
  checkedAt: instant,
  reasons: z.array(z.string()),
}).refine(
  (e) =>
    !e.trustAnchorVerified ||
    (e.checksumAlgorithm === 'SHA256' &&
      typeof e.datasetChecksum === 'string' &&
      /^[a-f0-9]{64}$/i.test(e.datasetChecksum.trim())),
  { message: 'trustAnchorVerified requires a 64-character SHA-256 datasetChecksum' },
);

export type RouteProvenanceEvidence = z.infer<typeof routeProvenanceEvidenceSchema>;

export const routeLegSchema = z.object({
  legId: z.string(),
  legKind: routeLegKindSchema,
  sequence: z.number().int().nonnegative(),
  origin: resolvedLocationSchema,
  destination: resolvedLocationSchema,
  payloadKg: z.number().int().nonnegative(),
  isLoaded: z.boolean(),
  vehicleProfileHash: z.string(),
  distanceKm: z.number().nonnegative(),
  drivingMinutes: z.number().nonnegative(),
  calendarDurationMinutes: z.number().nonnegative(),
  departureAt: instant,
  arrivalAt: instant,
  localDepartureIso: z.string().optional(),
  localArrivalIso: z.string().optional(),
  departureTimeZone: z.string().optional(),
  arrivalTimeZone: z.string().optional(),
  durationBreakdown: segmentDurationBreakdownSchema.optional(),
  driverRestIncluded: z.boolean(),
  deliveryFeasibilityStatus: z.enum([
    'UNVERIFIED_DRIVER_REST_NOT_CALCULATED',
    'UNVERIFIED_MISSING_DRIVER_HISTORY',
    'MEETS_WINDOW_VERIFIED',
    'MISSES_WINDOW_VERIFIED',
    'NO_WINDOW_SPECIFIED_VERIFIED',
  ]),
  geometry: z.array(z.tuple([z.number(), z.number()])),
  geometryFingerprint: z.string(),
  countryBreakdown: z.array(routeLegCountryBreakdownSchema),
  segments: z.array(routeSegmentSchema),
  tollSummary: tollSummarySchema,
  restrictions: routeRestrictionsSchema,
  providerId: routingProviderIdSchema.nullable(),
  providerVersion: z.string().nullable(),
  dataSourceKind: dataSourceKindSchema,
  provenanceEvidence: routeProvenanceEvidenceSchema.optional(),
});

export const routeObjectiveSchema = z.enum([
  'FASTEST',
  'SHORTEST',
  'LOWEST_ECONOMIC_COST',
  'AVOID_TOLLS',
  'AVOID_FERRY',
  'AVOID_COUNTRIES',
  'CUSTOM_WAYPOINTS',
]);

export const routeEconomicLineSchema = z.object({
  category: z.string(),
  status: z.enum(['MEASURED', 'CERTIFIED', 'QUOTED', 'ESTIMATED', 'MISSING', 'NOT_APPLICABLE']),
  quantity: z.string().nullable(),
  unit: z.string().nullable(),
  unitPrice: z.string().nullable(),
  amount: z.string().nullable(),
  currency: financeCurrency,
  source: sourceSchema.nullable(),
  calculatedAt: instant,
  confidence: evidenceClass,
  assumption: z.string().nullable(),
  reason: z.string().nullable(),
});

export const countryCostAllocationSchema = z.object({
  countryCode: country,
  distanceKm: z.number().nonnegative(),
  distanceShareRatio: z.string(),
  directTollAmount: z.string().nullable(),
  allocatedFuelAmount: z.string().nullable(),
  allocatedFixedAndTimeAmount: z.string().nullable(),
  totalAllocatedAmount: z.string().nullable(),
  currency: financeCurrency,
  allocationMethod: z.literal('PROPORTIONAL_BY_ROAD_KM_AND_DIRECT_COUNTRY_TOLL'),
  allocatedOnlyNotAddedToTotal: z.literal(true),
});

export const routeEconomicSummarySchema = z.object({
  comparable: z.boolean(),
  economicScope: z.enum(['FULL', 'VARIABLE', 'UNAVAILABLE']),
  currency: financeCurrency,
  revenue: z.string().nullable(),
  fuelLitres: z.string().nullable(),
  fuelCost: z.string().nullable(),
  tollCost: z.string().nullable(),
  knownCost: z.string().nullable(),
  totalCost: z.string().nullable(),
  profit: z.string().nullable(),
  margin: z.string().nullable(),
  breakEven: z.string().nullable(),
  targetRevenue: z.string().nullable(),
  costPerKm: z.string().nullable(),
  profitPerKm: z.string().nullable(),
  profitPerDay: z.string().nullable(),
  vehicleDays: z.string().nullable(),
  coverage: z.enum(['FULL', 'PARTIAL', 'VARIABLE', 'UNAVAILABLE']),
  evidence: evidenceClass,
  missingCategories: z.array(z.string()),
  explanations: z.array(z.string()),
  lines: z.array(routeEconomicLineSchema),
  countryAllocation: z.array(countryCostAllocationSchema),
  redactedByRole: z.boolean(),
  // Sprint 09.5 dynamic time & environmental breakdown (optional for older snapshots)
  trafficDelayCost: z.string().nullable().optional(),
  weatherFuelDeltaLitres: z.string().nullable().optional(),
  weatherFuelDeltaCost: z.string().nullable().optional(),
  borderWaitCost: z.string().nullable().optional(),
  decisionIntelligenceVersion: z.literal('0.2.0').optional(),
  costBehavior: costBehaviorSummarySchema.nullable().optional(),
  breakEvenSummary: breakEvenThresholdsSchema.nullable().optional(),
  appliedCalibrations: z.array(appliedCalibrationSchema).optional(),
});

export const routeAlternativeSchema = z.object({
  alternativeId: z.string(),
  label: z.string(),
  objectivesMatched: z.array(routeObjectiveSchema),
  isRecommended: z.boolean(),
  optimalityDisclaimer: z.literal('BEST_AMONG_RETURNED_PROVIDER_ALTERNATIVES_NOT_GLOBAL_OPTIMUM'),
  totalDistanceKm: z.number().nonnegative(),
  emptyDistanceKm: z.number().nonnegative(),
  loadedDistanceKm: z.number().nonnegative(),
  totalDrivingMinutes: z.number().nonnegative(),
  totalCalendarMinutes: z.number().nonnegative(),
  geometryFingerprint: z.string(),
  countrySequence: z.array(country),
  legs: z.array(routeLegSchema),
  tollSummary: tollSummarySchema,
  restrictions: routeRestrictionsSchema,
  economicSummary: routeEconomicSummarySchema.nullable(),
  routeConfidence: z.enum(['VERIFIED_TRUCK_ROUTE', 'APPROXIMATE_CITY_LEVEL_ROUTE', 'USER_ROAD_DISTANCE', 'UNAVAILABLE']),
  doorToDoorVerified: z.boolean(),
  dataSourceKind: dataSourceKindSchema,
  providerId: routingProviderIdSchema.nullable(),
  providerVersion: z.string().nullable(),
  freshnessUpdatedAt: instant,
  warnings: z.array(z.string()),
  // Sprint 09.5 time-aware, environmental & driver compliance extensions
  durationBreakdown: segmentDurationBreakdownSchema.optional(),
  trafficSummary: trafficSummarySchema.optional(),
  weatherSummary: weatherSummarySchema.optional(),
  environmentalFuelImpact: environmentalFuelImpactSchema.optional(),
  driverCompliance: driverComplianceSummarySchema.optional(),
  waitEvents: z.array(operationalWaitEventSchema).optional(),
  timeDependentTollReevaluated: z.boolean().optional(),
  recalculationReport: recalculationLoopReportSchema.optional(),
  scenarios: z.array(economicScenarioSchema).nullable().optional(),
  statusMatrix: alternativeStatusMatrixSchema.optional(),
  /** LD-FIX-02: Route-scoped live proxy & ETA weather overlay (never duplicates CPIE engine). */
  dynamicContext: z.object({
    traversedProvincePlates: z.array(z.number().int().min(1).max(81)),
    istanbulScope: z.object({
      touchesIstanbul: z.boolean(),
      istanbulSampleRatio: z.number().min(0).max(1),
      istanbulEstimatedKm: z.number().nonnegative(),
      istanbulEstimatedMinutes: z.number().nonnegative(),
    }),
    trafficSpeedBasis: z.enum(['CITYWIDE_INDEX_PROXY', 'MEASURED_SEGMENT_SPEED', 'HISTORICAL_BASELINE', 'EMBEDDED_PROVIDER_ETA', 'UNAVAILABLE']),
    trafficAdditionalDelayMinutes: z.number().int().nonnegative(),
    weatherMatchedSamples: z.number().int().nonnegative(),
    weatherTotalSamples: z.number().int().nonnegative(),
    weatherRiskLevel: z.enum(['LOW', 'MODERATE', 'HIGH', 'SEVERE', 'UNAVAILABLE']),
    calibrationStatus: z.enum(['UNCALIBRATED_ENGINEERING_ESTIMATE', 'PROVIDER_EMBEDDED', 'NOT_APPLICABLE']),
    fxCurrencyValidated: z.boolean(),
    driverCostKnown: z.boolean(),
    fixedCostKnown: z.boolean(),
    consumptionCurveKnown: z.boolean(),
  }).optional(),
});

export const routeWaypointInputSchema = z.strictObject({
  location: routingLocationInputSchema,
  stopKind: z.enum(['LOAD', 'UNLOAD', 'BORDER', 'CUSTOMS', 'WAYPOINT']).default('WAYPOINT'),
  payloadDeltaKg: z.number().int().min(-100_000).max(100_000).default(0),
  dwellMinutes: z.number().int().min(0).max(10_080).default(0),
});

export const routeCalculateRequestSchema = z.strictObject({
  measuredTruck: z.strictObject({
    totalLengthMm: z.number().int().positive().optional(),
    totalWidthMm: z.number().int().positive().optional(),
    totalHeightMm: z.number().int().positive().optional(),
    axleCount: z.number().int().min(2).max(20).optional(),
    wheelbaseMm: z.number().int().positive().optional(),
  }).optional(),
  vehicleId: idSchema.optional(),
  trailerId: idSchema.nullable().optional(),
  driverId: idSchema.optional(),
  listingId: idSchema.optional(),
  tripId: idSchema.optional(),
  freightId: idSchema.optional(),
  vehicleStartLocation: routingLocationInputSchema.optional(),
  pickupLocation: routingLocationInputSchema,
  deliveryLocation: routingLocationInputSchema,
  waypoints: z.array(routeWaypointInputSchema).max(12).default([]),
  departureAt: instant.optional(),
  payloadKg: z.number().int().nonnegative().max(100_000).default(0),
  adrClass: z.string().trim().max(16).optional(),
  adrTunnelCode: adrTunnelCodeSchema.optional(),
  revenue: decimalInput.optional(),
  revenueCurrency: financeCurrency.optional(),
  currency: financeCurrency.default('EUR'),
  objectives: z.array(routeObjectiveSchema).min(1).max(7).default(['FASTEST', 'SHORTEST', 'LOWEST_ECONOMIC_COST']),
  avoidTolls: z.boolean().default(false),
  avoidFerry: z.boolean().default(false),
  avoidCountries: z.array(country).max(15).default([]),
  existingVignettes: z.array(z.strictObject({
    countryCode: country,
    validFrom: instant,
    validTo: instant,
  })).max(15).default([]),
  preferredProvider: routingProviderIdSchema.optional(),
  allowFallbackProvider: z.boolean().default(true),
  fuelPrice: decimalInput.optional(),
  fuelPriceCurrency: financeCurrency.optional(),
  exchange: z.array(exchangeInput).max(12).default([]),
  variableOnly: z.boolean().default(false),
  persistSnapshot: z.boolean().default(false),
  userProvidedDistance: z.strictObject({
    loadedKm: decimalInput,
    emptyKm: decimalInput,
  }).optional(),
  // Sprint 09.5 optional time, driver, wait & environmental controls
  promisedDeliveryAt: instant.optional(),
  driverState: driverInitialStateInputSchema.optional(),
  waitEvents: z.array(operationalWaitEventInputSchema).max(20).optional(),
  includeTraffic: z.boolean().optional(),
  includeWeather: z.boolean().optional(),
  enableEnvironmentalSensitivity: z.boolean().optional(),
  maxRecalculationIterations: z.number().int().min(1).max(5).optional(),
  quoteAsOfUtc: instant.optional(),
});

// Isolated evaluation. Deliberately not a RouteAlternative or a financial input.
const tomtomPin = z.object({ lat: z.number().gt(39).lt(42.2), lng: z.number().gt(25.5).lt(31.5) });
export const tomtomComparisonInput = z.strictObject({
  vehicleId: idSchema,
  trailerId: idSchema.nullable().optional(),
  measuredTruck: routeCalculateRequestSchema.shape.measuredTruck,
  originPin: tomtomPin.optional(),
  destinationPin: tomtomPin.optional(),
  origin: z.string().trim().min(1).max(100),
  destination: z.string().trim().min(1).max(100),
  payloadKg: z.number().int().min(0).max(100000),
  maxAxleKg: z.number().int().positive().max(100000).optional(),
  departureAt: instant,
  shortest: z.boolean(),
  avoidTolls: z.boolean(),
});

export const tomtomPairInput = z.strictObject({ emptyId: idSchema, loadedId: idSchema, matching: z.boolean() });
export type TomtomPairInput = z.infer<typeof tomtomPairInput>;
export const tomtomPairResult = z.object({ emptyKm: decimalInput, loadedKm: decimalInput, driveHours: decimalInput });
export const tomtomComparisonResult = z.union([
  z.object({ error: z.enum(['PROFILE', 'LOCATION', 'PAST', 'DISABLED', 'QUOTA', 'UNAVAILABLE']) }),
  z.object({
    axleChecked: z.boolean(),
    routes: z.array(z.object({
      evidenceId: idSchema.optional(), distanceMetres: z.number().int().positive(), seconds: z.number().int().positive(),
      geometry: z.array(z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)])).min(2).max(100000),
      truckStatus: z.enum(['TRUCK_MODE', 'BLOCKED', 'UNKNOWN']),
      blocked: z.array(z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative()])),
      ferry: z.boolean(), tollSections: z.number().int().nonnegative(), tollAvoidanceIncomplete: z.boolean(),
    })).min(1).max(3),
  }),
]);
export type TomtomComparisonInput = z.infer<typeof tomtomComparisonInput>;
export type TomtomComparisonResult = z.infer<typeof tomtomComparisonResult>;

export const routeCalculateResponseSchema = z.object({
  status: z.enum(['OK', 'PARTIAL', 'UNAVAILABLE', 'PROVIDER_UNCONFIGURED', 'AMBIGUOUS_LOCATION', 'BUDGET_EXHAUSTED']),
  snapshotId: idSchema.nullable(),
  parentSnapshotId: idSchema.nullable().optional(),
  revisionNumber: z.number().int().positive().optional(),
  requestId: idSchema.nullable(),
  evaluatedAt: instant,
  cpieEngineVersion: z.string(),
  providerUsed: routingProviderIdSchema.nullable(),
  fallbackUsed: z.boolean(),
  dataSourceKind: dataSourceKindSchema,
  provenanceEvidence: routeProvenanceEvidenceSchema.optional(),
  cacheHit: z.boolean(),
  vehicleProfile: truckRouteProfileSchema,
  alternatives: z.array(routeAlternativeSchema),
  selectedAlternativeId: z.string().nullable(),
  ambiguousLocations: z.array(z.object({
    role: z.enum(['VEHICLE_START', 'PICKUP', 'DELIVERY', 'WAYPOINT']),
    location: resolvedLocationSchema,
  })),
  quotaRemaining: z.number().int().nonnegative().nullable(),
  billingBreakdown: routingBillingBreakdownSchema.optional(),
  warnings: z.array(z.string()),
  errorCode: z.string().nullable(),
});

export const routeReturnCompareRequestSchema = z.strictObject({
  vehicleId: idSchema.optional(),
  trailerId: idSchema.nullable().optional(),
  driverId: idSchema.optional(),
  tripId: idSchema.optional(),
  listingId: idSchema.optional(),
  outboundStartLocation: routingLocationInputSchema,
  outboundPickupLocation: routingLocationInputSchema,
  outboundDeliveryLocation: routingLocationInputSchema,
  returnPickupLocation: routingLocationInputSchema,
  returnDeliveryLocation: routingLocationInputSchema,
  finalTargetLocation: routingLocationInputSchema,
  outboundDepartureAt: instant.optional(),
  returnDepartureAt: instant.optional(),
  outboundPayloadKg: z.number().int().nonnegative().max(100_000),
  returnPayloadKg: z.number().int().nonnegative().max(100_000),
  outboundRevenue: decimalInput,
  outboundCurrency: financeCurrency.default('EUR'),
  returnRevenue: decimalInput,
  returnCurrency: financeCurrency.default('EUR'),
  currency: financeCurrency.default('EUR'),
  existingVignettes: z.array(z.strictObject({
    countryCode: country,
    validFrom: instant,
    validTo: instant,
  })).max(15).default([]),
  preferredProvider: routingProviderIdSchema.optional(),
  fuelPrice: decimalInput.optional(),
  fuelPriceCurrency: financeCurrency.optional(),
  exchange: z.array(exchangeInput).max(12).default([]),
});

export const routeReturnCompareResponseSchema = z.object({
  status: z.enum(['OK', 'PARTIAL', 'UNAVAILABLE', 'PROVIDER_UNCONFIGURED']),
  comparable: z.boolean(),
  economicScope: z.enum(['FULL', 'VARIABLE', 'UNAVAILABLE']),
  currency: financeCurrency,
  providerUsed: routingProviderIdSchema.nullable(),
  dataSourceKind: dataSourceKindSchema,
  scenarioA: z.object({
    label: z.literal('OUTBOUND_PLUS_EMPTY_RETURN'),
    totalKm: z.number().nonnegative().nullable(),
    emptyKm: z.number().nonnegative().nullable(),
    loadedKm: z.number().nonnegative().nullable(),
    drivingMinutes: z.number().nonnegative().nullable(),
    tollAmount: z.string().nullable(),
    totalCost: z.string().nullable(),
    profit: z.string().nullable(),
    outboundLegCost: z.string().nullable(),
    emptyReturnLegCost: z.string().nullable(),
    legs: z.array(routeLegSchema),
  }),
  scenarioB: z.object({
    label: z.literal('OUTBOUND_PLUS_RETURN_LOAD'),
    totalKm: z.number().nonnegative().nullable(),
    emptyKm: z.number().nonnegative().nullable(),
    loadedKm: z.number().nonnegative().nullable(),
    drivingMinutes: z.number().nonnegative().nullable(),
    tollAmount: z.string().nullable(),
    totalCost: z.string().nullable(),
    profit: z.string().nullable(),
    outboundLegCost: z.string().nullable(),
    returnApproachLegCost: z.string().nullable(),
    returnLoadedLegCost: z.string().nullable(),
    returnPostEmptyLegCost: z.string().nullable(),
    legs: z.array(routeLegSchema),
  }),
  comparison: z.object({
    incrementalReturnRevenue: z.string().nullable(),
    fuelDeltaCost: z.string().nullable(),
    tollDeltaCost: z.string().nullable(),
    driverDeltaCost: z.string().nullable(),
    totalKmDelta: z.string().nullable(),
    avoidedEmptyKm: z.string().nullable(),
    extraDrivingMinutes: z.number().nullable(),
    totalTripProfitWithReturn: z.string().nullable(),
    returnContributionProfit: z.string().nullable(),
    profitPerKm: z.string().nullable(),
    profitPerVehicleDay: z.string().nullable(),
    sharedVignetteSavings: z.string().nullable(),
    redactedByRole: z.boolean(),
  }),
  warnings: z.array(z.string()),
});

export const routeManualTollOverrideRequestSchema = z.strictObject({
  amount: decimalInput,
  currency: financeCurrency,
  reason: z.string().trim().min(3).max(240),
  sourceLabel: z.string().trim().min(2).max(120),
});

export const routeSnapshotSummarySchema = z.object({
  id: idSchema,
  parentSnapshotId: idSchema.nullable().optional(),
  revisionNumber: z.number().int().positive().optional(),
  revisionReason: z.string().nullable().optional(),
  requestId: idSchema.nullable(),
  vehicleId: idSchema.nullable(),
  trailerId: idSchema.nullable(),
  listingId: idSchema.nullable(),
  tripId: idSchema.nullable(),
  providerId: routingProviderIdSchema.nullable(),
  dataSourceKind: dataSourceKindSchema,
  routeStatus: z.string(),
  totalDistanceKm: z.string().nullable(),
  tollAmount: z.string().nullable(),
  currency: financeCurrency,
  cpieEngineVersion: z.string(),
  createdAt: instant,
});

export const providerStatusResponseSchema = z.object({
  primaryProvider: routingProviderIdSchema.nullable(),
  fallbackProvider: routingProviderIdSchema.nullable(),
  allowFixtureInEnv: z.boolean(),
  singleflightScope: z.literal('PROCESS_LOCAL_SINGLEFLIGHT').optional(),
  trafficProviderConfigured: z.boolean().optional(),
  weatherProviderConfigured: z.boolean().optional(),
  providers: z.array(z.object({
    capability: providerCapabilitySchema,
    health: providerHealthSchema,
  })),
  countryTollMatrix: z.array(countryTollCoverageEntrySchema),
  tenantQuota: z.object({
    dailyBudget: z.number().int().nonnegative(),
    usedToday: z.number().int().nonnegative(),
    remainingToday: z.number().int().nonnegative(),
    dayUtc: z.string(),
    billingBreakdown: routingBillingBreakdownSchema.optional(),
  }),
});

export type RoutingBillingOperation = z.infer<typeof routingBillingOperationSchema>;
export type RoutingBillingBreakdown = z.infer<typeof routingBillingBreakdownSchema>;
export type DataProvenance = z.infer<typeof dataProvenanceSchema>;
export type SegmentDurationBreakdown = z.infer<typeof segmentDurationBreakdownSchema>;
export type SegmentRiskFlag = z.infer<typeof segmentRiskFlagSchema>;
export type SegmentWeatherSample = z.infer<typeof segmentWeatherSampleSchema>;
export type TrafficIncident = z.infer<typeof trafficIncidentSchema>;
export type TrafficSummary = z.infer<typeof trafficSummarySchema>;
export type WeatherSummary = z.infer<typeof weatherSummarySchema>;
export type EnvironmentalFuelImpact = z.infer<typeof environmentalFuelImpactSchema>;
export type DriverRuleRegime = z.infer<typeof driverRuleRegimeSchema>;
export type DriverInitialStateInput = z.infer<typeof driverInitialStateInputSchema>;
export type ScheduledRestEvent = z.infer<typeof scheduledRestEventSchema>;
export type DriverComplianceSummary = z.infer<typeof driverComplianceSummarySchema>;
export type WaitEventKind = z.infer<typeof waitEventKindSchema>;
export type WaitEventSourceKind = z.infer<typeof waitEventSourceKindSchema>;
export type OperationalWaitEventInput = z.infer<typeof operationalWaitEventInputSchema>;
export type OperationalWaitEvent = z.infer<typeof operationalWaitEventSchema>;
export type RecalculationLoopReport = z.infer<typeof recalculationLoopReportSchema>;
export type EconomicScenario = z.infer<typeof economicScenarioSchema>;
export type AlternativeStatusMatrix = z.infer<typeof alternativeStatusMatrixSchema>;
export type RoutingProviderId = z.infer<typeof routingProviderIdSchema>;
export type DataSourceKind = z.infer<typeof dataSourceKindSchema>;
export type CountryTollCoverageEntry = z.infer<typeof countryTollCoverageEntrySchema>;
export type ProviderCapability = z.infer<typeof providerCapabilitySchema>;
export type ProviderHealth = z.infer<typeof providerHealthSchema>;
export type LocationKind = z.infer<typeof locationKindSchema>;
export type LocationPrecision = z.infer<typeof locationPrecisionSchema>;
export type LocationVerificationStatus = z.infer<typeof locationVerificationStatusSchema>;
export type RoutingLocationInput = z.infer<typeof routingLocationInputSchema>;
export type GeocodingCandidate = z.infer<typeof geocodingCandidateSchema>;
export type ResolvedLocation = z.infer<typeof resolvedLocationSchema>;
export type GeocodeRequest = z.infer<typeof geocodeRequestSchema>;
export type GeocodeResponse = z.infer<typeof geocodeResponseSchema>;
export type TruckRouteProfile = z.infer<typeof truckRouteProfileSchema>;
export type RouteRestrictions = z.infer<typeof routeRestrictionsSchema>;
export type TollChargeEvent = z.infer<typeof tollChargeEventSchema>;
export type TollSummary = z.infer<typeof tollSummarySchema>;
export type RouteLeg = z.infer<typeof routeLegSchema>;
export type RouteSegment = z.infer<typeof routeSegmentSchema>;
export type RouteObjective = z.infer<typeof routeObjectiveSchema>;
export type RouteEconomicSummary = z.infer<typeof routeEconomicSummarySchema>;
export type RouteAlternative = z.infer<typeof routeAlternativeSchema>;
export type RouteCalculateRequest = z.infer<typeof routeCalculateRequestSchema>;
export type RouteCalculateResponse = z.infer<typeof routeCalculateResponseSchema>;
export type RouteReturnCompareRequest = z.infer<typeof routeReturnCompareRequestSchema>;
export type RouteReturnCompareResponse = z.infer<typeof routeReturnCompareResponseSchema>;
export type RouteManualTollOverrideRequest = z.infer<typeof routeManualTollOverrideRequestSchema>;
export type ProviderStatusResponse = z.infer<typeof providerStatusResponseSchema>;
