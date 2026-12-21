import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluateBorderWaitImpact,
  evaluateRouteRestAndParkingStops,
} from '@freightos/routing';
import type { TruckParkingFacility } from '@freightos/contracts';

const makeFac = (overrides: Partial<TruckParkingFacility> = {}): TruckParkingFacility => ({
  facilityId: 'pk-1',
  name: 'OSM HGV Rest Area',
  countryCode: 'TR',
  lat: 40.76,
  lng: 30.39,
  sourceKind: 'STATIC_OSM',
  availabilityStatus: 'AVAILABLE', // Should be downgraded to UNAVAILABLE for STATIC_OSM!
  availableSpaces: null,
  totalSpaces: 40,
  reservationSupported: false,
  hgvSuitable: true,
  amenities: ['TOILET', 'FUEL'],
  detourKm: 2.5,
  observedAtIso: '2026-12-20T12:00:00Z',
  sourceLabel: 'OpenStreetMap ODbL-1.0',
  ...overrides,
});

test('LD-07D: static OSM parking never claims live availability or guarantees parking/compliance', () => {
  const res = evaluateRouteRestAndParkingStops({
    facilities: [
      makeFac({ facilityId: 'pk-static', detourKm: 3 }),
      makeFac({ facilityId: 'pk-car-only', hgvSuitable: false, detourKm: 1 }),
      makeFac({ facilityId: 'pk-far', detourKm: 25 }),
      makeFac({ facilityId: 'pk-unknown-detour', detourKm: null }),
    ],
    maxDetourKm: 10,
    nowIso: '2026-12-21T12:00:00Z',
    hasVerifiedDriverHistory: false,
  });

  assert.equal(res.parkingGuaranteed, false);
  assert.equal(res.driverComplianceGuaranteed, false);
  assert.equal(res.recommendedStops.length, 1);
  assert.equal(res.recommendedStops[0]?.facilityId, 'pk-static');
  assert.equal(res.recommendedStops[0]?.availabilityStatus, 'UNAVAILABLE');
  assert.equal(res.recommendedStops[0]?.reservationSupported, false);
  assert.ok(res.warnings.includes('PARKING_AVAILABILITY_UNVERIFIED_STATIC_ONLY'));
  assert.ok(res.warnings.includes('DRIVER_HOURS_HISTORY_UNVERIFIED_COMPLIANCE_NOT_GUARANTEED'));
  assert.equal(res.rejectedStops.length, 3);
});

test('LD-07D: stale LIVE_NAP availability downgrades to UNAVAILABLE and FULL stops are rejected', () => {
  const res = evaluateRouteRestAndParkingStops({
    facilities: [
      makeFac({
        facilityId: 'pk-live-stale',
        sourceKind: 'LIVE_NAP',
        availabilityStatus: 'AVAILABLE',
        observedAtIso: '2026-12-21T08:00:00Z',
        detourKm: 1,
      }),
      makeFac({
        facilityId: 'pk-live-full',
        sourceKind: 'LIVE_NAP',
        availabilityStatus: 'FULL',
        observedAtIso: '2026-12-21T11:55:00Z',
        detourKm: 1,
      }),
    ],
    maxDetourKm: 10,
    nowIso: '2026-12-21T12:00:00Z',
    maxLiveAvailabilityAgeMinutes: 30,
  });

  assert.equal(res.recommendedStops.length, 1);
  assert.equal(res.recommendedStops[0]?.availabilityStatus, 'UNAVAILABLE');
  assert.ok(res.recommendedStops[0]?.reasons.includes('STALE_LIVE_AVAILABILITY'));
  assert.equal(res.rejectedStops.length, 1);
  assert.ok(res.rejectedStops[0]?.reasons.includes('FACILITY_FULL'));
});

test('LD-07D: border waits distinguish MEASURED, FORECAST, STALE, UNAVAILABLE (null != 0) and double-count', () => {
  const missing = evaluateBorderWaitImpact({
    observation: null,
    alreadyIncludedInRouteMinutes: false,
    nowIso: '2026-12-21T12:00:00Z',
  });
  assert.equal(missing.effectiveWaitKind, 'UNAVAILABLE');
  assert.equal(missing.additionalWaitMinutes, null);

  const stale = evaluateBorderWaitImpact({
    observation: {
      gateCode: 'KAPIKULE',
      gateName: 'Kapıkule',
      direction: 'EXIT_TR',
      waitKind: 'MEASURED',
      waitMinutes: 180,
      observedAtIso: '2026-12-21T02:00:00Z',
      sourceLabel: 'Authorized Feed',
    },
    alreadyIncludedInRouteMinutes: false,
    nowIso: '2026-12-21T12:00:00Z',
  });
  assert.equal(stale.effectiveWaitKind, 'UNAVAILABLE');
  assert.equal(stale.additionalWaitMinutes, null);
  assert.ok(stale.warnings.includes('BORDER_WAIT_STALE:KAPIKULE'));

  const forecast = evaluateBorderWaitImpact({
    observation: {
      gateCode: 'HAMZABEYLI',
      gateName: 'Hamzabeyli',
      direction: 'EXIT_TR',
      waitKind: 'FORECAST',
      waitMinutes: 90,
      observedAtIso: '2026-12-21T10:00:00Z',
      sourceLabel: 'Forecast Model',
    },
    alreadyIncludedInRouteMinutes: false,
    nowIso: '2026-12-21T12:00:00Z',
  });
  assert.equal(forecast.effectiveWaitKind, 'FORECAST');
  assert.equal(forecast.additionalWaitMinutes, 90);
  assert.ok(forecast.warnings.includes('BORDER_WAIT_FORECAST_ONLY:HAMZABEYLI'));

  const embedded = evaluateBorderWaitImpact({
    observation: {
      gateCode: 'KAPIKULE',
      gateName: 'Kapıkule',
      direction: 'EXIT_TR',
      waitKind: 'MEASURED',
      waitMinutes: 120,
      observedAtIso: '2026-12-21T11:30:00Z',
      sourceLabel: 'Authorized Feed',
    },
    alreadyIncludedInRouteMinutes: true,
    nowIso: '2026-12-21T12:00:00Z',
  });
  assert.equal(embedded.additionalWaitMinutes, 0);
  assert.equal(embedded.doubleCountPrevented, true);
});
