import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calibrateFullToFullFuelConsumption,
  evaluateFuelPriceChangeNotice,
  selectDeterministicFuelObservation,
  validateAndDeduplicateEeaBatch,
  type ScopedFuelObservation,
} from '@freightos/routing';

const SHA = 'a'.repeat(64);
const NOW = Date.parse('2026-12-24T12:00:00Z');
const MAX_AGE = 24 * 3_600_000;

function makeObs(overrides: Partial<ScopedFuelObservation> = {}): ScopedFuelObservation {
  return {
    id: 'obs-1',
    provider: 'PETROL_OFISI',
    fuelGrade: 'DIESEL',
    scope: 'PROVINCE',
    countryCode: 'TR',
    provinceCode: '34',
    price: '48.50',
    currency: 'TRY',
    unit: 'L',
    taxBasis: 'INCLUSIVE',
    effectiveAtIso: '2026-12-24T08:00:00Z',
    retrievedAtIso: '2026-12-24T09:00:00Z',
    sourceUrl: 'https://example.invalid/fuel',
    sourceSha256: SHA,
    license: 'PERMITTED_PUBLIC',
    confidence: 'HIGH',
    isAuthorizedCommercial: true,
    ...overrides,
  };
}

test('RE-04 scoped fuel selector matches real location identity and rejects mismatched tax basis/units', () => {
  const wrongProvince = selectDeterministicFuelObservation({
    observations: [makeObs({ id: 'ank', provinceCode: '06', price: '47.00' })],
    fuelGrade: 'DIESEL',
    targetScope: 'PROVINCE',
    targetCountryCode: 'TR',
    targetProvinceCode: '34',
    targetCurrency: 'TRY',
    day: '2026-12-24',
    exchange: [],
    nowMs: NOW,
    maxAgeMs: MAX_AGE,
  });
  assert.equal(wrongProvince.status, 'UNAVAILABLE');
  assert.ok(wrongProvince.rejected.some(r => r.reason === 'LOCATION_MISMATCH'));

  const countryOnly = selectDeterministicFuelObservation({
    observations: [makeObs({ id: 'c1', scope: 'COUNTRY', countryCode: 'TR', price: '47.00' })],
    fuelGrade: 'DIESEL',
    targetScope: 'STATION',
    targetCountryCode: 'TR',
    targetStationId: 'ST-99',
    targetCurrency: 'TRY',
    day: '2026-12-24',
    exchange: [],
    nowMs: NOW,
    maxAgeMs: MAX_AGE,
  });
  assert.equal(countryOnly.status, 'PARTIAL_FALLBACK');
  assert.equal(countryOnly.exactScopeMatched, false);
  assert.equal(countryOnly.scopeFallbackApplied, true);

  const strict = selectDeterministicFuelObservation({
    observations: [
      makeObs({ id: 'bad-unit', unit: 'KWH' }),
      makeObs({ id: 'bad-tax', taxBasis: 'EXCLUSIVE' }),
      makeObs({ id: 'stale', effectiveAtIso: '2026-12-20T00:00:00Z' }),
      makeObs({ id: 'unauth', isAuthorizedCommercial: false }),
      makeObs({ id: 'ok1', provider: 'EPDK', price: '48.00' }),
      makeObs({ id: 'ok2', provider: 'TPPD', price: '48.50' }),
      makeObs({ id: 'ok3', provider: 'AYTEMIZ', price: '49.00' }),
      makeObs({ id: 'outlier', provider: 'OPENVAN', price: '200.00' }),
    ],
    fuelGrade: 'DIESEL',
    targetScope: 'PROVINCE',
    targetCountryCode: 'TR',
    targetProvinceCode: '34',
    targetTaxBasis: 'INCLUSIVE',
    targetUnit: 'L',
    targetCurrency: 'TRY',
    day: '2026-12-24',
    exchange: [],
    nowMs: NOW,
    maxAgeMs: MAX_AGE,
  });
  assert.equal(strict.status, 'VERIFIED');
  assert.ok(strict.rejected.some(r => r.reason === 'INVALID_UNIT'));
  assert.ok(strict.rejected.some(r => r.reason === 'TAX_BASIS_MISMATCH'));
  assert.ok(strict.rejected.some(r => r.reason === 'STALE_OBSERVATION'));
  assert.ok(strict.rejected.some(r => r.reason === 'UNAUTHORIZED_SOURCE'));
  assert.ok(strict.rejected.some(r => r.reason === 'OUTLIER_PRICE'));
});

test('RE-05 EEA validator separates group averages, deduplicates, and quarantines missing license', () => {
  const res = validateAndDeduplicateEeaBatch([
    {
      recordId: 'eea-1', releaseVersion: '2025-r1', license: 'CC-BY-4.0', vehicleCategory: 'HDV',
      vehicleGroup: '5-LH', make: 'Ford', model: 'F-MAX', variant: '500', cycle: 'LH',
      loadCondition: 'REFERENCE', energyValue: 28.4, energyUnit: 'L/100KM',
      evidenceGrade: 'MEASURED_MODEL', sourceSha256: SHA,
    },
    {
      recordId: 'eea-1', releaseVersion: '2025-r1', license: 'CC-BY-4.0', vehicleCategory: 'HDV',
      vehicleGroup: '5-LH', make: 'Ford', model: 'F-MAX', variant: '500', cycle: 'LH',
      loadCondition: 'REFERENCE', energyValue: 28.4, energyUnit: 'L/100KM',
      evidenceGrade: 'MEASURED_MODEL', sourceSha256: SHA,
    },
    {
      recordId: 'eea-2', releaseVersion: '2025-r1', license: '', vehicleCategory: 'LDV',
      vehicleGroup: 'N1', make: 'Ford', model: 'Transit', variant: 'L3', cycle: 'WLTP',
      loadCondition: 'REFERENCE', energyValue: 7.9, energyUnit: 'L/100KM',
      evidenceGrade: 'GROUP_AVERAGE', sourceSha256: SHA,
    },
    {
      recordId: 'eea-3', releaseVersion: '2025-r1', license: 'CC-BY-4.0', vehicleCategory: 'HDV',
      vehicleGroup: '5-LH', make: '', model: '', variant: '', cycle: 'LH',
      loadCondition: 'REFERENCE', energyValue: 30.0, energyUnit: 'L/100KM',
      evidenceGrade: 'MEASURED_MODEL', sourceSha256: SHA,
    },
  ]);
  assert.equal(res.accepted.length, 1);
  assert.equal(res.duplicatesSkipped, 1);
  assert.deepEqual(res.quarantined.map(q => q.reason), ['MISSING_LICENSE', 'GROUP_AVERAGE_CANNOT_BE_MEASURED_MODEL']);
});

test('RE-04 full-to-full calibration includes intermediate partial fills (40.00 L/100km) and validates vehicle/continuity', () => {
  const cal = calibrateFullToFullFuelConsumption([
    { id: 'f1', vehicleId: 'veh-1', odometerKm: 10000, litres: 300, isFullTank: true, fuelGrade: 'DIESEL', filledAtIso: '2026-12-01T08:00:00Z' },
    { id: 'f2', vehicleId: 'veh-1', odometerKm: 10400, litres: 100, isFullTank: false, fuelGrade: 'DIESEL', filledAtIso: '2026-12-02T08:00:00Z' },
    { id: 'f3', vehicleId: 'veh-1', odometerKm: 11000, litres: 300, isFullTank: true, fuelGrade: 'DIESEL', filledAtIso: '2026-12-03T08:00:00Z' },
    { id: 'f4', vehicleId: 'veh-1', odometerKm: 10900, litres: 50, isFullTank: true, fuelGrade: 'DIESEL', filledAtIso: '2026-12-04T08:00:00Z' },
    { id: 'f5', vehicleId: 'veh-2', odometerKm: 12000, litres: 50, isFullTank: true, fuelGrade: 'DIESEL', filledAtIso: '2026-12-05T08:00:00Z' },
    { id: 'f3', vehicleId: 'veh-1', odometerKm: 11000, litres: 350, isFullTank: true, fuelGrade: 'DIESEL', filledAtIso: '2026-12-03T08:00:00Z' },
  ]);
  assert.equal(cal.status, 'CALIBRATED');
  // 100L partial + 300L full over 11000 - 10000 = 1000km => 40.00 L/100km
  assert.equal(cal.litresPer100Km, '40.00');
  assert.equal(cal.acceptedLitres, '400');
  assert.equal(cal.acceptedKm, '1000');
  const unknown = calibrateFullToFullFuelConsumption([]);
  assert.equal(unknown.acceptedKm, null);
  assert.equal(unknown.acceptedLitres, null);
  assert.equal(cal.intervalsAccepted, 1);
  assert.ok(cal.rejected.some(r => r.reason === 'ODOMETER_RESET_OR_NON_POSITIVE'));
  assert.ok(cal.rejected.some(r => r.reason === 'VEHICLE_ID_MISMATCH'));
  assert.ok(cal.rejected.some(r => r.reason === 'DUPLICATE_FILL_CONFLICT'));
});

test('RE-04 optional fuel-change notice requires 3 genuinely independent publishers', () => {
  const insufficient = evaluateFuelPriceChangeNotice([
    { publisher: 'PubA', headline: 'Fuel rise', contentFingerprint: 'fp-1', publishedAtIso: '2026-12-24T08:00:00Z' },
    { publisher: 'PubB', headline: 'Fuel rise syndicated', contentFingerprint: 'fp-1', publishedAtIso: '2026-12-24T09:00:00Z' },
    { publisher: 'PubC', headline: 'Diesel update', contentFingerprint: 'fp-2', publishedAtIso: '2026-12-24T10:00:00Z' },
  ]);
  assert.equal(insufficient.status, 'INSUFFICIENT_CORROBORATION');
  assert.equal(insufficient.independentPublisherCount, 2);

  const corroborated = evaluateFuelPriceChangeNotice([
    { publisher: 'PubA', headline: 'Fuel rise', contentFingerprint: 'fp-1', publishedAtIso: '2026-12-24T08:00:00Z' },
    { publisher: 'PubB', headline: 'Diesel hike', contentFingerprint: 'fp-2', publishedAtIso: '2026-12-24T09:00:00Z' },
    { publisher: 'PubC', headline: 'Pump adjustment', contentFingerprint: 'fp-3', publishedAtIso: '2026-12-24T10:00:00Z' },
  ]);
  assert.equal(corroborated.status, 'UNCONFIRMED_NOTICE');
  assert.equal(corroborated.independentPublisherCount, 3);
  assert.equal(corroborated.disclaimer, 'UNCONFIRMED_UNTIL_OBSERVED_TARIFF_CHANGE');
});
