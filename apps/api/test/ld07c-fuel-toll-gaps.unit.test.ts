import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluateTurkishKgmTariffEvents,
  rankVerifiedRefuelStops,
  toTurkeyLocalDate,
  validateStationFuelObservation,
  type FuelStationPriceObservation,
} from '@freightos/routing';

const validStation = (overrides: Partial<FuelStationPriceObservation> = {}): FuelStationPriceObservation => ({
  stationId: 'st-001',
  brand: 'OPET',
  stationName: 'Gebze TEM Test',
  provincePlateCode: 41,
  lat: 40.80,
  lng: 29.43,
  fuelCategory: 'DIESEL',
  unit: 'LITRE',
  currency: 'TRY',
  pricePerUnit: '72.00',
  effectiveDate: '2026-12-20',
  granularity: 'STATION',
  isAuthorizedCommercial: true,
  provenanceNote: 'Authorized B2B test fixture',
  ...overrides,
});

test('LD-07C: rejects province averages, invalid coords, non-litre units, unauthorized and stale prices', () => {
  assert.equal(validateStationFuelObservation(validStation(), '2026-12-21').valid, true);

  const prov = validateStationFuelObservation(validStation({ granularity: 'PROVINCE' }), '2026-12-21');
  assert.equal(prov.valid, false);
  assert.ok(prov.reasons.includes('NOT_STATION_GRANULARITY_PROVINCE_OR_NATIONAL_REJECTED'));

  const badCoord = validateStationFuelObservation(validStation({ lat: 52.52, lng: 13.40 }), '2026-12-21');
  assert.equal(badCoord.valid, false);
  assert.ok(badCoord.reasons.includes('COORDINATES_OUTSIDE_TURKEY_BOUNDS'));

  const badUnit = validateStationFuelObservation(validStation({ unit: 'KG' }), '2026-12-21');
  assert.equal(badUnit.valid, false);
  assert.ok(badUnit.reasons.includes('INVALID_UNIT_EXPECTED_LITRE'));

  const unauth = validateStationFuelObservation(validStation({ isAuthorizedCommercial: false }), '2026-12-21');
  assert.equal(unauth.valid, false);
  assert.ok(unauth.reasons.includes('UNAUTHORIZED_COMMERCIAL_SOURCE'));

  const stale = validateStationFuelObservation(validStation({ effectiveDate: '2026-12-01' }), '2026-12-21');
  assert.equal(stale.valid, false);
  assert.ok(stale.reasons.includes('STALE_STATION_PRICE'));
});

test('LD-07C: ranks verified net savings vs range-exceeded vs missing detour toll (never zeroed)', () => {
  const ranked = rankVerifiedRefuelStops({
    candidates: [
      {
        station: validStation({ stationId: 'st-cheap', pricePerUnit: '70.00' }),
        distanceToStopKm: 80,
        detourKm: 4,
        detourTollCostTry: '0.00',
        detourTimeMinutes: 15,
      },
      {
        station: validStation({ stationId: 'st-missing-toll', pricePerUnit: '65.00' }),
        distanceToStopKm: 50,
        detourKm: 10,
        detourTollCostTry: null, // Unknown toll must NEVER be treated as zero!
        detourTimeMinutes: 20,
      },
      {
        station: validStation({ stationId: 'st-too-far', pricePerUnit: '60.00' }),
        distanceToStopKm: 500,
        detourKm: 10,
        detourTollCostTry: '0.00',
        detourTimeMinutes: 10,
      },
      {
        station: validStation({ stationId: 'st-prov', granularity: 'PROVINCE', pricePerUnit: '55.00' }),
        distanceToStopKm: 20,
        detourKm: 0,
        detourTollCostTry: '0.00',
        detourTimeMinutes: 0,
      },
    ],
    baselinePriceTryPerLitre: '80.00',
    litresPer100Km: 30,
    tankCapacityLitres: 400,
    remainingFuelLitres: 100, // 300L free tank, ~333.3 km reach
    driverCostPerHourTry: '400.00',
    nowDateIso: '2026-12-21',
  });

  assert.equal(ranked[0]?.stationId, 'st-cheap');
  assert.equal(ranked[0]?.status, 'NET_SAVINGS_VERIFIED');
  assert.ok(Number(ranked[0]?.netSavingsTry) > 2000);

  const missingToll = ranked.find(r => r.stationId === 'st-missing-toll');
  assert.equal(missingToll?.status, 'INFORMATIONAL_ONLY');
  assert.equal(missingToll?.netSavingsTry, null);

  const tooFar = ranked.find(r => r.stationId === 'st-too-far');
  assert.equal(tooFar?.status, 'RANGE_EXCEEDED');

  const prov = ranked.find(r => r.stationId === 'st-prov');
  assert.equal(prov?.status, 'REJECTED_INVALID');
});

test('LD-07C: duplicate bridge crossings preserved and tariff boundary uses Europe/Istanbul date', () => {
  assert.equal(toTurkeyLocalDate('2026-12-31T21:30:00Z'), '2027-01-01');
  const res = evaluateTurkishKgmTariffEvents({
    passages: [
      {
        passageId: 'cross-1',
        corridorCode: 'TR_B_OSMANGAZI',
        entryPlaza: 'DİLOVASI',
        exitPlaza: 'ALTINOVA',
        isBridgeOnly: true,
        crossingAtIso: '2026-12-31T21:30:00Z', // 2027-01-01 00:30 TRT!
      },
      {
        passageId: 'cross-2',
        corridorCode: 'TR_B_OSMANGAZI',
        entryPlaza: 'DİLOVASI',
        exitPlaza: 'ALTINOVA',
        isBridgeOnly: true,
        crossingAtIso: '2027-01-01T08:00:00Z',
      },
    ],
    matrix: [
      {
        corridorCode: 'TR_B_OSMANGAZI',
        corridorName: 'Osmangazi Köprüsü',
        operatorCode: 'OTOYOL_AS',
        tariffVersion: 'KGM_2026',
        entryPlaza: 'DİLOVASI',
        exitPlaza: 'ALTINOVA',
        direction: 'BIDIRECTIONAL',
        vehicleClass: 4,
        amountTry: 2950,
        taxBasis: 'INCLUSIVE',
        effectiveFrom: '2026-01-01',
        effectiveTo: '2026-12-31',
        isBotConcession: true,
        bridgeIncludedMode: 'STANDALONE',
        includedBridgeCode: 'TR_B_OSMANGAZI',
        sourceDocument: '2-Osmangazi.pdf',
        sourceSha256: 'a'.repeat(64),
      },
      {
        corridorCode: 'TR_B_OSMANGAZI',
        corridorName: 'Osmangazi Köprüsü',
        operatorCode: 'OTOYOL_AS',
        tariffVersion: 'KGM_2027',
        entryPlaza: 'DİLOVASI',
        exitPlaza: 'ALTINOVA',
        direction: 'BIDIRECTIONAL',
        vehicleClass: 4,
        amountTry: 3100,
        taxBasis: 'INCLUSIVE',
        effectiveFrom: '2027-01-01',
        isBotConcession: true,
        bridgeIncludedMode: 'STANDALONE',
        includedBridgeCode: 'TR_B_OSMANGAZI',
        sourceDocument: '2-Osmangazi-2027.pdf',
        sourceSha256: 'b'.repeat(64),
      },
    ],
    vehicleClass: 4,
    targetCurrency: 'TRY',
    day: '2027-01-01',
    exchange: [],
  });

  assert.equal(res.events.length, 2);
  assert.equal(res.coverageStatus, 'VERIFIED_PRICED');
  assert.equal(res.totalKnownTry, '6200.00');
});
