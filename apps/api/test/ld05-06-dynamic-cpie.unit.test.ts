import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDynamicCpieComparison,
  evaluateTurkishTrafficDelay,
  evaluateWeatherRoadRisk,
  selectEpdkProvinceBatch,
  validateFuelPriceRecord,
} from '@freightos/routing';
import {
  parseIbbTrafficHistory,
  parseKgmClosedRoadsHtml,
} from '../src/live-data/traffic-weather-providers';

test('LD-05: selectEpdkProvinceBatch rotates across all 81 provinces without duplicates', () => {
  const seen = new Set<number>();
  for (let day = 0; day < 10; day++) {
    const batch = selectEpdkProvinceBatch({ batchSize: 9, dayOfYear: day });
    assert.equal(batch.length, 9);
    assert.equal(new Set(batch).size, 9);
    for (const p of batch) {
      assert.ok(p >= 1 && p <= 81);
      seen.add(p);
    }
  }
  assert.equal(seen.size, 81);
});

test('LD-05: validateFuelPriceRecord flags outliers and rejects archaic/invalid rows', () => {
  const nowMs = Date.parse('2026-12-20T12:00:00Z');
  const ok = validateFuelPriceRecord({
    fuelCategory: 'DIESEL',
    priceTry: 87.1,
    effectiveDate: '2026-12-18',
    provincePlateCode: 6,
    unit: 'Litre',
    nowMs,
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.isOutlier, false);

  const outlier = validateFuelPriceRecord({
    fuelCategory: 'DIESEL',
    priceTry: 199.5,
    effectiveDate: '2026-12-18',
    provincePlateCode: 34,
    unit: 'Litre',
    nowMs,
  });
  assert.equal(outlier.isOutlier, true);
  assert.ok(outlier.flags.includes('DIESEL_PRICE_OUTLIER'));

  const archaic = validateFuelPriceRecord({
    fuelCategory: 'DIESEL',
    priceTry: 3.82,
    effectiveDate: '2016-06-10',
    provincePlateCode: 6,
    unit: 'Litre',
    nowMs,
  });
  assert.equal(archaic.valid, false);
  assert.ok(archaic.flags.includes('ARCHAIC_ARCHIVE_OVER_365D'));
});

test('LD-05: parseIbbTrafficHistory parses official XML DataContract and JSON', () => {
  const xml = `
    <ArrayOfResponseTrafficIndexHistory>
      <ResponseTrafficIndexHistory>
        <TrafficIndex>51</TrafficIndex>
        <TrafficIndexDate>2026-12-20T19:28:00</TrafficIndexDate>
      </ResponseTrafficIndexHistory>
      <ResponseTrafficIndexHistory>
        <TrafficIndex>67</TrafficIndex>
        <TrafficIndexDate>2026-12-20T19:23:00</TrafficIndexDate>
      </ResponseTrafficIndexHistory>
    </ArrayOfResponseTrafficIndexHistory>
  `;
  const rows = parseIbbTrafficHistory(xml);
  assert.equal(rows.length, 2);
  assert.equal(rows[0]!.trafficIndex, 51);
  assert.equal(rows[0]!.severity, 'MEDIUM');
  assert.equal(rows[1]!.severity, 'HIGH');

  const jsonRows = parseIbbTrafficHistory(JSON.stringify([{ TrafficIndex: 38, TrafficIndexDate: '2026-12-20T19:30:00' }]));
  assert.equal(jsonRows.length, 1);
  assert.equal(jsonRows[0]!.trafficIndex, 38);
  assert.equal(jsonRows[0]!.severity, 'LOW');
});

test('LD-05: parseKgmClosedRoadsHtml parses official road closures and roadworks', () => {
  const html = `
    <table>
      <tr>
        <td>1</td><td>1</td><td>SAKARYA (17. Şube)</td><td>54-52</td><td>D</td>
        <td>(KOCAELİ-SAKARYA) İL SN.</td><td>Sel Tahribatı</td><td>0</td><td>1</td>
        <td>15.10.2026</td><td>08:30:00</td><td>20.12.2026 19:04:00</td>
        <td>Yanık Köprüsü sel nedeniyle kapalı.</td>
      </tr>
      <tr>
        <td>2</td><td>2</td><td>DENİZLİ (27. Şube)</td><td>20-26</td><td>D</td>
        <td>ACIPAYAM - GÖLHİSAR</td><td>Yol Çalışması</td><td>4</td><td>9</td>
        <td>10.06.2026</td><td>08:00:00</td><td>20.12.2026 19:04:00</td>
        <td>Yapım çalışması nedeniyle kapalı.</td>
      </tr>
    </table>
  `;
  const { observations, rejected } = parseKgmClosedRoadsHtml(html);
  assert.equal(rejected, 0);
  assert.equal(observations.length, 2);
  assert.equal(observations[0]!.observationKind, 'CLOSURE');
  assert.equal(observations[0]!.severity, 'HIGH');
  assert.equal(observations[0]!.corridorRef, '54-52');
  assert.equal(observations[1]!.observationKind, 'ROADWORK');
  assert.equal(observations[1]!.severity, 'MEDIUM');
});

test('LD-05: evaluateTurkishTrafficDelay prevents double counting and separates live vs historical', () => {
  const embedded = evaluateTurkishTrafficDelay({
    baseDrivingMinutes: 120,
    alreadyEmbeddedInEta: true,
    liveTrafficIndex: 65,
    localHour: 18,
    isWeekend: false,
    departureHoursAhead: 0.5,
  });
  assert.equal(embedded.mode, 'EMBEDDED_NO_ADD');
  assert.equal(embedded.additionalDelayMinutes, 0);
  assert.equal(embedded.doubleCountPrevented, true);

  const live = evaluateTurkishTrafficDelay({
    baseDrivingMinutes: 100,
    alreadyEmbeddedInEta: false,
    liveTrafficIndex: 60,
    liveIndexAgeMinutes: 5,
    localHour: 18,
    isWeekend: false,
    departureHoursAhead: 0.5,
  });
  assert.equal(live.mode, 'LIVE_OBSERVATION');
  assert.ok(live.additionalDelayMinutes > 20);

  const future = evaluateTurkishTrafficDelay({
    baseDrivingMinutes: 100,
    alreadyEmbeddedInEta: false,
    liveTrafficIndex: 85,
    localHour: 8,
    isWeekend: false,
    departureHoursAhead: 12,
  });
  assert.equal(future.mode, 'HISTORICAL_ESTIMATE');
});

test('LD-05: evaluateWeatherRoadRisk scores icing/wind honestly and reports unsupported sensors', () => {
  const icy = evaluateWeatherRoadRisk({
    temperatureC: -2,
    rainMmPerHr: 1.5,
    snowCmPerHr: null,
    windSpeedKmh: 60,
    visibilityM: null,
  });
  assert.equal(icy.icingRisk, 'HIGH');
  assert.equal(icy.overallRiskLevel, 'SEVERE');
  assert.ok(icy.consumptionMultiplier > 1.1);
  assert.ok(icy.travelTimeMultiplier > 1.2);
  assert.ok(icy.unsupportedEffects.includes('VISIBILITY_UNAVAILABLE'));
  assert.ok(icy.unsupportedEffects.includes('SNOW_DEPTH_UNAVAILABLE'));

  const missing = evaluateWeatherRoadRisk({
    temperatureC: null,
    rainMmPerHr: null,
    windSpeedKmh: null,
  });
  assert.equal(missing.overallRiskLevel, 'UNAVAILABLE');
});

test('LD-06: buildDynamicCpieComparison audits 161.60 x 87.10 rounding and excludes incomplete routes', () => {
  const neutralWx = evaluateWeatherRoadRisk({ temperatureC: 15, rainMmPerHr: 0, windSpeedKmh: 10, visibilityM: 10000, snowCmPerHr: 0 });
  const neutralTr = evaluateTurkishTrafficDelay({ baseDrivingMinutes: 315, alreadyEmbeddedInEta: true, liveTrafficIndex: null, localHour: 12, isWeekend: false, departureHoursAhead: 1 });

  const comparison = buildDynamicCpieComparison([
    {
      alternativeId: 'ALT_COMPLETE_TOLL',
      label: 'Istanbul -> Ankara (Tam Doğrulanmış)',
      emptyApproachKm: 0,
      loadedKm: 521.28,
      baseDrivingMinutes: 315,
      waitingMinutes: 30,
      driverRestMinutes: 45,
      litresPer100KmLoaded: 31,
      litresPer100KmEmpty: 22,
      fuelPriceTryPerLitre: '87.10',
      verifiedTollTry: '3127.00',
      tollComplete: true,
      driverHourlyCostTry: '350.00',
      fixedAllocatedTry: '1800.00',
      revenueTry: '28000.00',
      trafficEval: neutralTr,
      weatherEval: neutralWx,
      sources: ['TCMB_FX:2026/239', 'EPDK_FUEL_PETROL:2026-12-18', 'KGM_2026_PDF'],
    },
    {
      alternativeId: 'ALT_INCOMPLETE_TOLL',
      label: 'Eksik Ücretli Alternatif',
      emptyApproachKm: 0,
      loadedKm: 495,
      baseDrivingMinutes: 300,
      waitingMinutes: 30,
      driverRestMinutes: 45,
      litresPer100KmLoaded: 31,
      litresPer100KmEmpty: 22,
      fuelPriceTryPerLitre: '87.10',
      verifiedTollTry: '0.00',
      tollComplete: false,
      driverHourlyCostTry: '350.00',
      fixedAllocatedTry: '1800.00',
      revenueTry: '28000.00',
      trafficEval: neutralTr,
      weatherEval: neutralWx,
      sources: ['VALHALLA_OSM'],
    },
  ]);

  const complete = comparison.find(c => c.alternativeId === 'ALT_COMPLETE_TOLL')!;
  const incomplete = comparison.find(c => c.alternativeId === 'ALT_INCOMPLETE_TOLL')!;

  // Exact rounding audit: 521.28 * 31 / 100 = 161.596800 L -> * 87.10 = 14075.08128 -> 14075.08 TRY (NOT 14075.36!)
  assert.equal(complete.exactLitres, '161.596800');
  assert.equal(complete.displayLitres, '161.60');
  assert.equal(complete.fuelCostTry, '14075.08');
  assert.equal(complete.comparable, true);
  assert.ok(complete.tags.includes('CHEAPEST'));
  assert.ok(complete.tags.includes('MOST_PROFITABLE'));

  // Incomplete route may be FASTEST, NEVER CHEAPEST or MOST_PROFITABLE!
  assert.equal(incomplete.comparable, false);
  assert.equal(incomplete.totalCostTry, null);
  assert.ok(incomplete.tags.includes('FASTEST'));
  assert.ok(!incomplete.tags.includes('CHEAPEST'));
  assert.ok(!incomplete.tags.includes('MOST_PROFITABLE'));
});
