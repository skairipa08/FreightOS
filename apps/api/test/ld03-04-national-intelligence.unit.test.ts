import assert from 'node:assert/strict';
import test from 'node:test';
import {
  estimateRouteFuelAndRefueling,
  evaluateTurkishKgmTariffEvents,
  mapTruckProfileToKgmClass,
  normalizeTurkishPlazaName,
  reconcileAndValidateTariffImportBatch,
  type KgmTariffMatrixRow,
} from '@freightos/routing';
import { parseEpdkPetrolResponse } from '../src/live-data/providers';

const TCMB_2026_12_18_FX = [
  {
    date: '2026-12-18',
    from: 'EUR' as const,
    to: 'TRY' as const,
    rate: '55.032200',
    kind: 'MANUAL' as const,
    source: { label: 'TCMB_FX:2026/239', evidence: 'A' as const, validOn: '2026-12-18' },
  },
  {
    date: '2026-12-18',
    from: 'TRY' as const,
    to: 'EUR' as const,
    rate: (1 / 55.0322).toFixed(8),
    kind: 'MANUAL' as const,
    source: { label: 'TCMB_FX:2026/239', evidence: 'A' as const, validOn: '2026-12-18' },
  },
  {
    date: '2026-12-18',
    from: 'USD' as const,
    to: 'TRY' as const,
    rate: '51.324100',
    kind: 'MANUAL' as const,
    source: { label: 'TCMB_FX:2026/239', evidence: 'A' as const, validOn: '2026-12-18' },
  },
  {
    date: '2026-12-18',
    from: 'TRY' as const,
    to: 'USD' as const,
    rate: (1 / 51.3241).toFixed(8),
    kind: 'MANUAL' as const,
    source: { label: 'TCMB_FX:2026/239', evidence: 'A' as const, validOn: '2026-12-18' },
  },
];

const SAMPLE_MATRIX: KgmTariffMatrixRow[] = [
  {
    corridorCode: 'TR_B_1915CANAKKALE',
    corridorName: '1915 Çanakkale Köprüsü',
    operatorCode: 'CANAKKALE_OTOYOL',
    tariffVersion: 'BOT_2026_07',
    entryPlaza: 'GELİBOLU',
    exitPlaza: 'LAPSEKİ',
    direction: 'BIDIRECTIONAL',
    vehicleClass: 4,
    amountTry: 2925,
    taxBasis: 'INCLUSIVE',
    effectiveFrom: '2026-07-01',
    isBotConcession: true,
    bridgeIncludedMode: 'STANDALONE',
    includedBridgeCode: 'TR_B_1915CANAKKALE',
    sourceDocument: '4-1915Canakkale.pdf',
    sourceSha256: 'e9f623572c7b'.padEnd(64, '0'),
  },
  {
    corridorCode: 'TR_O6_MALKARA_CANAKKALE',
    corridorName: 'Malkara - Çanakkale Otoyolu (1915 Köprüsü Dahil)',
    operatorCode: 'CANAKKALE_OTOYOL',
    tariffVersion: 'BOT_2026_07',
    entryPlaza: 'MALKARA G-1',
    exitPlaza: '1915 ÇANAKKALE KÖPRÜSÜ G-5',
    direction: 'BIDIRECTIONAL',
    vehicleClass: 4,
    amountTry: 3705,
    taxBasis: 'INCLUSIVE',
    effectiveFrom: '2026-07-01',
    isBotConcession: true,
    bridgeIncludedMode: 'INCLUDED',
    includedBridgeCode: 'TR_B_1915CANAKKALE',
    sourceDocument: '18-Malkara-Canakkale.pdf',
    sourceSha256: '5278bbd8ed2b'.padEnd(64, '0'),
  },
  {
    corridorCode: 'TR_O6_MALKARA_CANAKKALE',
    corridorName: 'Malkara - Çanakkale Otoyolu (1915 Köprüsü Dahil)',
    operatorCode: 'CANAKKALE_OTOYOL',
    tariffVersion: 'BOT_2026_07',
    entryPlaza: 'MALKARA G-1',
    exitPlaza: 'MALKARA G-1',
    direction: 'BIDIRECTIONAL',
    vehicleClass: 4,
    amountTry: 3705,
    taxBasis: 'INCLUSIVE',
    effectiveFrom: '2026-07-01',
    isBotConcession: true,
    bridgeIncludedMode: 'STANDALONE',
    isUTurnPenalty: true,
    sourceDocument: '18-Malkara-Canakkale.pdf',
    sourceSha256: '5278bbd8ed2b'.padEnd(64, '0'),
  },
  {
    corridorCode: 'TR_B_OSMANGAZI',
    corridorName: 'Osmangazi Köprüsü',
    operatorCode: 'OTOYOL_AS',
    tariffVersion: 'BOT_2026_07',
    entryPlaza: 'DİLOVASI',
    exitPlaza: 'ALTINOVA',
    direction: 'BIDIRECTIONAL',
    vehicleClass: 4,
    amountTry: 2950,
    taxBasis: 'INCLUSIVE',
    effectiveFrom: '2026-07-01',
    isBotConcession: true,
    bridgeIncludedMode: 'STANDALONE',
    includedBridgeCode: 'TR_B_OSMANGAZI',
    sourceDocument: '2-Osmangazi.pdf',
    sourceSha256: '48a76bc5e413'.padEnd(64, '0'),
  },
  {
    corridorCode: 'TR_O5_GEBZE_IZMIR',
    corridorName: 'Gebze - Orhangazi - İzmir (Gebze-Bursa Kesimi)',
    operatorCode: 'OTOYOL_AS',
    tariffVersion: 'BOT_2026_07',
    entryPlaza: 'OSMANGAZİ KÖPRÜSÜ (İZMİR YÖNÜ)',
    exitPlaza: 'BURSA KUZEY',
    direction: 'NORTH_TO_SOUTH',
    vehicleClass: 4,
    amountTry: 975,
    taxBasis: 'INCLUSIVE',
    effectiveFrom: '2026-07-01',
    isBotConcession: true,
    bridgeIncludedMode: 'EXTRA',
    includedBridgeCode: 'TR_B_OSMANGAZI',
    sourceDocument: '12-Gebze-Orhangazi-Izmir.pdf',
    sourceSha256: '006eb48a97e9'.padEnd(64, '0'),
  },
  {
    corridorCode: 'TR_O5_GEBZE_IZMIR',
    corridorName: 'Gebze - Orhangazi - İzmir (Gebze-Bursa Kesimi)',
    operatorCode: 'OTOYOL_AS',
    tariffVersion: 'BOT_2026_07',
    entryPlaza: 'BURSA KUZEY',
    exitPlaza: 'OSMANGAZİ KÖPRÜSÜ (İSTANBUL YÖNÜ)',
    direction: 'SOUTH_TO_NORTH',
    vehicleClass: 4,
    amountTry: 3925,
    taxBasis: 'INCLUSIVE',
    effectiveFrom: '2026-07-01',
    isBotConcession: true,
    bridgeIncludedMode: 'INCLUDED',
    includedBridgeCode: 'TR_B_OSMANGAZI',
    sourceDocument: '12-Gebze-Orhangazi-Izmir.pdf',
    sourceSha256: '006eb48a97e9'.padEnd(64, '0'),
  },
  {
    corridorCode: 'TR_O51_CESMELI_KIZKALESI',
    corridorName: 'Çeşmeli - Kızkalesi Otoyolu',
    operatorCode: 'CESMELI_KIZKALESI',
    tariffVersion: 'BOT_2026_10',
    entryPlaza: 'ÇEŞMELİ',
    exitPlaza: 'KIZKALESİ',
    direction: 'BIDIRECTIONAL',
    vehicleClass: 4,
    amountTry: 555,
    taxBasis: 'INCLUSIVE',
    effectiveFrom: '2026-10-19',
    isBotConcession: true,
    bridgeIncludedMode: 'STANDALONE',
    sourceDocument: '20-Cesmeli-KizkalesiTR.pdf',
    sourceSha256: 'e188a6798532'.padEnd(64, '0'),
  },
];

test('LD-03: mapTruckProfileToKgmClass maps official KGM 1..6 classes without guessing', () => {
  assert.equal(mapTruckProfileToKgmClass({ totalAxleCount: 2, wheelbaseMm: 3000 }), 1);
  assert.equal(mapTruckProfileToKgmClass({ totalAxleCount: 2, wheelbaseMm: 3200 }), 2);
  assert.equal(mapTruckProfileToKgmClass({ totalAxleCount: 2, wheelbaseMm: null }), null);
  assert.equal(mapTruckProfileToKgmClass({ totalAxleCount: 3 }), 3);
  assert.equal(mapTruckProfileToKgmClass({ totalAxleCount: 4 }), 4);
  assert.equal(mapTruckProfileToKgmClass({ totalAxleCount: 5 }), 4);
  assert.equal(mapTruckProfileToKgmClass({ totalAxleCount: 6 }), 5);
  assert.equal(mapTruckProfileToKgmClass({ totalAxleCount: 2, isMotorcycle: true }), 6);
  assert.equal(mapTruckProfileToKgmClass({ totalAxleCount: null }), null);
});

test('LD-03: deduplicates included 1915 Canakkale bridge & converts to EUR using dated TCMB FX', () => {
  const res = evaluateTurkishKgmTariffEvents({
    passages: [
      {
        corridorCode: 'TR_O6_MALKARA_CANAKKALE',
        entryPlaza: 'MALKARA G-1',
        exitPlaza: '1915 ÇANAKKALE KÖPRÜSÜ G-5',
        crossingAtIso: '2026-12-20T09:00:00Z',
      },
      {
        corridorCode: 'TR_B_1915CANAKKALE',
        entryPlaza: 'GELİBOLU',
        exitPlaza: 'LAPSEKİ',
        isBridgeOnly: true,
        crossingAtIso: '2026-12-20T09:30:00Z',
      },
    ],
    matrix: SAMPLE_MATRIX,
    vehicleClass: 4,
    targetCurrency: 'EUR',
    day: '2026-12-18',
    exchange: TCMB_2026_12_18_FX,
  });

  assert.equal(res.coverageStatus, 'VERIFIED_PRICED');
  assert.equal(res.events.length, 1);
  assert.deepEqual(res.deduplicatedBridgeCodes, ['TR_B_1915CANAKKALE']);
  assert.equal(res.totalKnownTry, '3705.00');
  assert.equal(res.events[0]!.taxBasis, 'GROSS');
  // 3705 / 55.0322 = 67.32 EUR
  assert.equal(res.events[0]!.normalizedAmount, '67.32');
});

test('LD-03: handles direction-specific O-5 Osmangazi EXTRA vs INCLUDED billing accurately', () => {
  const southbound = evaluateTurkishKgmTariffEvents({
    passages: [
      {
        corridorCode: 'TR_O5_GEBZE_IZMIR',
        entryPlaza: 'OSMANGAZİ KÖPRÜSÜ (İZMİR YÖNÜ)',
        exitPlaza: 'BURSA KUZEY',
        direction: 'NORTH_TO_SOUTH',
        crossingAtIso: '2026-12-20T09:00:00Z',
      },
      {
        corridorCode: 'TR_B_OSMANGAZI',
        entryPlaza: 'DİLOVASI',
        exitPlaza: 'ALTINOVA',
        isBridgeOnly: true,
        crossingAtIso: '2026-12-20T08:40:00Z',
      },
    ],
    matrix: SAMPLE_MATRIX,
    vehicleClass: 4,
    targetCurrency: 'TRY',
    day: '2026-12-18',
    exchange: TCMB_2026_12_18_FX,
  });
  assert.equal(southbound.events.length, 2);
  assert.equal(southbound.totalKnownTry, '3925.00'); // 975 motorway + 2950 bridge = 3925
  assert.deepEqual(southbound.deduplicatedBridgeCodes, []);

  const northbound = evaluateTurkishKgmTariffEvents({
    passages: [
      {
        corridorCode: 'TR_O5_GEBZE_IZMIR',
        entryPlaza: 'BURSA KUZEY',
        exitPlaza: 'OSMANGAZİ KÖPRÜSÜ (İSTANBUL YÖNÜ)',
        direction: 'SOUTH_TO_NORTH',
        crossingAtIso: '2026-12-20T14:00:00Z',
      },
      {
        corridorCode: 'TR_B_OSMANGAZI',
        entryPlaza: 'DİLOVASI',
        exitPlaza: 'ALTINOVA',
        isBridgeOnly: true,
        crossingAtIso: '2026-12-20T14:30:00Z',
      },
    ],
    matrix: SAMPLE_MATRIX,
    vehicleClass: 4,
    targetCurrency: 'TRY',
    day: '2026-12-18',
    exchange: TCMB_2026_12_18_FX,
  });
  assert.equal(northbound.events.length, 1);
  assert.equal(northbound.totalKnownTry, '3925.00'); // Bridge already INCLUDED -> NEVER 3925+2950!
  assert.deepEqual(northbound.deduplicatedBridgeCodes, ['TR_B_OSMANGAZI']);
});

test('LD-03: enforces effective dates, excludes U-turn penalties, and avoids zero on partial trips', () => {
  const beforeOpening = evaluateTurkishKgmTariffEvents({
    passages: [
      {
        corridorCode: 'TR_O51_CESMELI_KIZKALESI',
        entryPlaza: 'ÇEŞMELİ',
        exitPlaza: 'KIZKALESİ',
        // 2026-10-18T20:00:00Z == 2026-10-18T23:00:00+03:00 (before 2026-10-19 TR opening date)
        crossingAtIso: '2026-10-18T20:00:00Z',
      },
    ],
    matrix: SAMPLE_MATRIX,
    vehicleClass: 4,
    targetCurrency: 'TRY',
    day: '2026-10-18',
    exchange: TCMB_2026_12_18_FX,
  });
  assert.equal(beforeOpening.coverageStatus, 'UNAVAILABLE');
  assert.equal(beforeOpening.unresolvedPassages.length, 1);

  const uturn = evaluateTurkishKgmTariffEvents({
    passages: [
      {
        corridorCode: 'TR_O6_MALKARA_CANAKKALE',
        entryPlaza: 'MALKARA G-1',
        exitPlaza: 'MALKARA G-1',
        crossingAtIso: '2026-12-20T09:00:00Z',
      },
    ],
    matrix: SAMPLE_MATRIX,
    vehicleClass: 4,
    targetCurrency: 'TRY',
    day: '2026-12-18',
    exchange: TCMB_2026_12_18_FX,
  });
  assert.equal(uturn.events.length, 0);
  assert.equal(uturn.coverageStatus, 'UNAVAILABLE');

  const missingClass = evaluateTurkishKgmTariffEvents({
    passages: [
      {
        corridorCode: 'TR_B_OSMANGAZI',
        entryPlaza: 'DİLOVASI',
        exitPlaza: 'ALTINOVA',
        isBridgeOnly: true,
        crossingAtIso: '2026-12-20T09:00:00Z',
      },
    ],
    matrix: SAMPLE_MATRIX,
    vehicleClass: null,
    targetCurrency: 'TRY',
    day: '2026-12-18',
    exchange: TCMB_2026_12_18_FX,
  });
  assert.equal(missingClass.coverageStatus, 'UNAVAILABLE');
});

test('LD-04: parseEpdkPetrolResponse handles bare array and rejects archaic 2016 archive rows', () => {
  const real2016Sample = [
    {
      YakitTipi: 'Motorin',
      Il: 'ANKARA',
      OrtalamaFiyat: 3.821483,
      GecerlilikTarihi: '2016-06-10T00:00:00Z',
      Marka: 'ALFOİL',
    },
  ];
  const parsedStale = parseEpdkPetrolResponse(real2016Sample, 6, {
    nowMs: Date.parse('2026-12-20T12:00:00Z'),
  });
  assert.equal(parsedStale.prices.length, 0);
  assert.equal(parsedStale.staleArchiveCount, 1);
  assert.equal(parsedStale.rejected, 1);

  const freshEnvelope = {
    statusCode: 200,
    data: [
      {
        YakitTipi: 'Motorin',
        Il: 'İSTANBUL',
        OrtalamaFiyat: 49.5,
        GecerlilikTarihi: '2026-12-19T00:00:00Z',
        Marka: 'TEST_AUTHORIZED',
      },
    ],
  };
  const parsedFresh = parseEpdkPetrolResponse(freshEnvelope, 34, {
    nowMs: Date.parse('2026-12-20T12:00:00Z'),
  });
  assert.equal(parsedFresh.prices.length, 1);
  assert.equal(parsedFresh.staleArchiveCount, 0);
  assert.equal(parsedFresh.prices[0]!.fuelCategory, 'DIESEL');
});

test('LD-04: estimateRouteFuelAndRefueling rejects stale/unauthorized fuel and picks cheapest verified corridor province', () => {
  const result = estimateRouteFuelAndRefueling({
    fuelCategory: 'DIESEL',
    corridorProvincePlates: [34, 41, 16],
    distanceKm: 250,
    litresPer100Km: 30,
    tankRefuelLitres: 400,
    targetCurrency: 'TRY',
    day: '2026-12-20',
    exchange: TCMB_2026_12_18_FX,
    prices: [
      {
        provider: 'EPDK_FUEL_PETROL',
        fuelCategory: 'DIESEL',
        granularity: 'PROVINCE',
        provincePlateCode: 16,
        provinceName: 'BURSA',
        priceTry: '3.820000',
        effectiveDate: '2016-06-10',
        freshness: 'STALE',
        isAuthorizedCommercial: true,
      },
      {
        provider: 'MANUAL_OFFICIAL_IMPORT',
        fuelCategory: 'DIESEL',
        granularity: 'PROVINCE',
        provincePlateCode: 34,
        provinceName: 'İSTANBUL',
        priceTry: '50.000000',
        effectiveDate: '2026-12-19',
        freshness: 'LIVE',
        isAuthorizedCommercial: true,
      },
      {
        provider: 'MANUAL_OFFICIAL_IMPORT',
        fuelCategory: 'DIESEL',
        granularity: 'PROVINCE',
        provincePlateCode: 41,
        provinceName: 'KOCAELİ',
        priceTry: '49.200000',
        effectiveDate: '2026-12-19',
        freshness: 'LIVE',
        isAuthorizedCommercial: true,
      },
    ],
  });

  // AUD-32: Bursa (16) has only a STALE 2016 row (rejected), so 2/3 corridor coverage MUST be PARTIAL (never VERIFIED_PROVINCE).
  assert.equal(result.coverageStatus, 'PARTIAL');
  assert.deepEqual(result.coveredProvincePlates, [34, 41]);
  assert.deepEqual(result.missingProvincePlates, [16]);
  assert.ok(result.missingComponents.includes('PARTIAL_PROVINCE_FUEL_COVERAGE'));
  assert.equal(result.totalLitres, '75.00');
  assert.equal(result.estimatedCostTry, '3750.00');
  assert.equal(result.recommendedRefuelStop?.provincePlateCode, 41);
  assert.equal(result.recommendedRefuelStop?.savingsVsStartTryPerLitre, '0.80');
  assert.equal(result.recommendedRefuelStop?.estimatedTankSavingsTry, '320.00');
  assert.equal(result.recommendedRefuelStop?.note, 'PROVINCE_DISTRICT_REFERENCE_ONLY_NO_STATION_FABRICATION');

  const missingResult = estimateRouteFuelAndRefueling({
    fuelCategory: 'DIESEL',
    corridorProvincePlates: [34, 6],
    distanceKm: 450,
    litresPer100Km: 31,
    targetCurrency: 'TRY',
    day: '2026-12-20',
    exchange: TCMB_2026_12_18_FX,
    prices: [
      {
        provider: 'EPDK_FUEL_PETROL',
        fuelCategory: 'DIESEL',
        granularity: 'PROVINCE',
        provincePlateCode: 6,
        provinceName: 'ANKARA',
        priceTry: '3.820000',
        effectiveDate: '2016-06-10',
        freshness: 'STALE',
        isAuthorizedCommercial: true,
      },
    ],
  });
  assert.equal(missingResult.coverageStatus, 'UNAVAILABLE');
  assert.equal(missingResult.estimatedCostTry, null);
  assert.ok(missingResult.missingComponents.includes('FUEL_PRICE_DIESEL_UNAVAILABLE'));
});

test('RE-FIX-01 rejects invalid geometry before assigning HGS classes', () => {
  for (const totalAxleCount of [0, 1, -1, 2.5, NaN, Infinity, 21]) {
    assert.equal(mapTruckProfileToKgmClass({ totalAxleCount }), null);
    assert.equal(mapTruckProfileToKgmClass({ totalAxleCount, isMotorcycle: true }), null);
  }
  for (const wheelbaseMm of [0, -1, NaN, Infinity, 3199.5]) {
    assert.equal(mapTruckProfileToKgmClass({ totalAxleCount: 2, wheelbaseMm }), null);
  }
  assert.equal(mapTruckProfileToKgmClass({ totalAxleCount: 2, wheelbaseMm: 3199 }), 1);
  assert.equal(mapTruckProfileToKgmClass({ totalAxleCount: 2, wheelbaseMm: 3200 }), 2);
  assert.equal(mapTruckProfileToKgmClass({ totalAxleCount: 3, isMotorcycle: true }), null);
  assert.equal(mapTruckProfileToKgmClass({ totalAxleCount: 2, isMotorcycle: true }), 6);
});

test('RE-FIX-01 local inclusive tariff dates, replay and separate crossings', () => {
  const row = { ...SAMPLE_MATRIX[0]!, effectiveTo: '2026-07-01' };
  const passage = { ...row, isBridgeOnly: true, passageId: 'a', crossingAtIso: '2026-06-30T21:00:00Z' };
  const run = (...passages: typeof passage[]) => evaluateTurkishKgmTariffEvents({
    passages, matrix: [row], vehicleClass: 4, targetCurrency: 'TRY', day: '2026-07-01', exchange: [],
  });
  assert.equal(run(passage, passage).totalKnownTry, '2925.00');
  assert.equal(run(passage, { ...passage, passageId: 'b', crossingAtIso: '2026-07-01T20:59:59Z' }).totalKnownTry, '5850.00');
  for (const crossingAtIso of ['2026-06-30T20:59:59Z', '2026-07-01T21:00:00Z', '2026-07-01bad']) {
    const result = run({ ...passage, crossingAtIso });
    assert.equal(result.events.length, 0);
    assert.equal(result.unresolvedPassages.length, 1);
    assert.equal(run(passage, { ...passage, passageId: 'missing', crossingAtIso }).coverageStatus, 'PARTIAL');
  }
});

test('RE-02 tariff import validates, retains superseded versions, and quarantines conflicts', () => {
  const sha = 'a'.repeat(64);
  const sha2 = 'b'.repeat(64);
  const existing = [{
    id: 'ex-osm-1',
    corridorCode: 'TR_B_OSMANGAZI',
    corridorName: 'Osmangazi Köprüsü',
    operatorCode: 'OTOYOL_AS',
    tariffVersion: 'KGM_2026_01',
    entryPlaza: 'DİLOVASI',
    exitPlaza: 'ALTINOVA',
    direction: 'BIDIRECTIONAL',
    vehicleClass: 1,
    amountTry: 995,
    taxBasis: 'INCLUSIVE',
    effectiveFrom: '2026-01-01',
    effectiveTo: null,
    sourceDocument: '2-Osmangazi.pdf',
    sourceSha256: sha,
  }];

  // Cross-source delta (Osmangazi TRY 995 vs TRY 1,170) is quarantined and logged
  const deltaResult = reconcileAndValidateTariffImportBatch({
    existing,
    incoming: [{
      corridorCode: 'TR_B_OSMANGAZI',
      corridorName: 'Osmangazi Köprüsü',
      operatorCode: 'EXTERNAL_COMPARE',
      tariffVersion: 'EXT_2026_12',
      entryPlaza: 'DİLOVASI',
      exitPlaza: 'ALTINOVA',
      direction: 'BIDIRECTIONAL',
      vehicleClass: 1,
      amountTry: 1170,
      taxBasis: 'INCLUSIVE',
      effectiveFrom: '2026-12-01',
      effectiveTo: null,
      sourceDocument: 'external-site.html',
      sourceSha256: sha2,
    }],
  });
  assert.equal(deltaResult.toPublish.length, 0);
  assert.equal(deltaResult.reconciliationConflicts.length, 1);
  assert.equal(deltaResult.reconciliationConflicts[0]!.deltaTry, '175.00');
  assert.equal(deltaResult.quarantined[0]!.reason, 'UNRESOLVED_SOURCE_PRICE_DELTA');

  // Same-operator newer version supersedes open prior effectiveTo (retains prior row)
  const supResult = reconcileAndValidateTariffImportBatch({
    existing,
    incoming: [{
      corridorCode: 'TR_B_OSMANGAZI',
      corridorName: 'Osmangazi Köprüsü',
      operatorCode: 'OTOYOL_AS',
      tariffVersion: 'KGM_2026_07',
      entryPlaza: 'DİLOVASI',
      exitPlaza: 'ALTINOVA',
      direction: 'BIDIRECTIONAL',
      vehicleClass: 1,
      amountTry: 1170,
      taxBasis: 'INCLUSIVE',
      effectiveFrom: '2026-07-01',
      effectiveTo: null,
      sourceDocument: '2-Osmangazi.pdf',
      sourceSha256: sha2,
    }],
  });
  assert.equal(supResult.toPublish.length, 1);
  assert.equal(supResult.toSupersede.length, 1);
  assert.equal(supResult.toSupersede[0]!.newEffectiveTo, '2026-06-30');
  assert.equal(supResult.quarantined.length, 0);

  // Invalid date interval, bad digest, and intra-batch conflicts are quarantined
  const badBatch = reconcileAndValidateTariffImportBatch({
    existing: [],
    incoming: [
      { ...existing[0]!, sourceSha256: 'not-a-sha' },
      { ...existing[0]!, effectiveFrom: '2026-08-01', effectiveTo: '2026-07-01' },
      { ...existing[0]!, corridorCode: 'TR_B_YSS', amountTry: 500 },
      { ...existing[0]!, corridorCode: 'TR_B_YSS', amountTry: 550 },
    ],
  });
  assert.equal(badBatch.toPublish.length, 0);
  assert.equal(badBatch.quarantined.length, 4);
  assert.deepEqual(
    badBatch.quarantined.map(q => q.reason),
    ['INVALID_SOURCE_DIGEST', 'INVALID_EFFECTIVE_INTERVAL', 'INTRA_BATCH_CONFLICT', 'INTRA_BATCH_CONFLICT'],
  );

  // RE-AUD-01: Overlapping DIFFERENT versions within incoming batch are deterministic & order-independent
  const vA = {
    ...existing[0]!,
    operatorCode: 'OTOYOL_AS',
    tariffVersion: 'KGM_2026_01',
    amountTry: 995,
    effectiveFrom: '2026-01-01',
    effectiveTo: null,
    sourceDocument: '2-Osmangazi.pdf',
    sourceSha256: sha,
  };
  const vB = {
    ...vA,
    tariffVersion: 'KGM_2026_07',
    amountTry: 1170,
    effectiveFrom: '2026-07-01',
    sourceSha256: sha2,
  };
  const order1 = reconcileAndValidateTariffImportBatch({ existing: [], incoming: [vA, vB] });
  const order2 = reconcileAndValidateTariffImportBatch({ existing: [], incoming: [vB, vA] });
  assert.deepEqual(order1.toPublish, order2.toPublish);
  assert.equal(order1.toPublish.length, 2);
  assert.equal(order1.toPublish[0]!.effectiveTo, '2026-06-30');
  assert.equal(order1.toPublish[1]!.effectiveTo, null);

  // Cross-source overlapping different versions inside the same batch quarantine BOTH deterministically
  const xSource = { ...vB, operatorCode: 'EXTERNAL_COMPARE', sourceDocument: 'ext.html', tariffVersion: 'EXT_2026_07' };
  const x1 = reconcileAndValidateTariffImportBatch({ existing: [], incoming: [vA, xSource] });
  const x2 = reconcileAndValidateTariffImportBatch({ existing: [], incoming: [xSource, vA] });
  assert.equal(x1.toPublish.length, 0);
  assert.equal(x1.quarantined.length, 2);
  assert.equal(x1.reconciliationConflicts.length, 1);
  assert.deepEqual(x1.reconciliationConflicts, x2.reconciliationConflicts);

  // RE-AUD-12: 3-way overlapping conflict permutation regression (all 6 permutations identical, no invalid supersession)
  const vC = {
    ...vB,
    operatorCode: 'THIRD_SOURCE',
    sourceDocument: 'third.pdf',
    tariffVersion: 'THIRD_2026_08',
    amountTry: 1210,
    effectiveFrom: '2026-08-01',
    sourceSha256: 'e'.repeat(64),
  };
  const perms = [
    [vA, vB, vC], [vA, vC, vB], [vB, vA, vC],
    [vB, vC, vA], [vC, vA, vB], [vC, vB, vA],
  ];
  const ref = reconcileAndValidateTariffImportBatch({ existing: [], incoming: perms[0]! });
  assert.equal(ref.toPublish.length, 0);
  assert.equal(ref.quarantined.length, 3);
  for (const p of perms.slice(1)) {
    const r = reconcileAndValidateTariffImportBatch({ existing: [], incoming: p });
    assert.deepEqual(r.toPublish, ref.toPublish);
    assert.deepEqual(r.quarantined.map(q => q.row.tariffVersion).sort(), ref.quarantined.map(q => q.row.tariffVersion).sort());
    assert.deepEqual(r.reconciliationConflicts, ref.reconciliationConflicts);
  }

  // RE-AUD-11: Same price & version with differing taxBasis or inclusion rules MUST NOT skip as duplicate
  const samePriceDiffTax = reconcileAndValidateTariffImportBatch({
    existing,
    incoming: [{
      ...existing[0]!,
      taxBasis: 'EXCLUSIVE',
    }],
  });
  assert.equal(samePriceDiffTax.duplicatesSkipped, 0);
  assert.equal(samePriceDiffTax.quarantined.length, 1);
  assert.equal(samePriceDiffTax.quarantined[0]!.reason, 'SAME_VERSION_CONFLICT');

  // RE-AUD-16: Equal-price cross-version conflict, directional overlap, and corridor alias normalization
  const crossSemantic = reconcileAndValidateTariffImportBatch({
    existing,
    incoming: [{
      ...existing[0]!,
      corridorCode: 'TR-B-OSMANGAZI', // alias with hyphens
      tariffVersion: 'ALT_2026_01',
      direction: 'FORWARD', // overlaps existing BIDIRECTIONAL
      taxBasis: 'EXCLUSIVE', // same price (995), different tax basis
      sourceDocument: 'alt-operator.pdf',
      sourceSha256: sha2,
    }],
  });
  assert.equal(crossSemantic.toPublish.length, 0);
  assert.equal(crossSemantic.quarantined.length, 1);
  assert.equal(crossSemantic.quarantined[0]!.reason, 'UNRESOLVED_SOURCE_PRICE_DELTA');
});

test('Wave 1 · LD-03: 2026 vs 2027 date filtering, MERMECİLER -> MERMERCİLER normalization, and missing pair UNAVAILABLE', () => {
  assert.equal(normalizeTurkishPlazaName('Mermeciler'), 'MERMERCİLER');
  assert.equal(normalizeTurkishPlazaName('MERMECILER'), 'MERMERCİLER');

  const wave1Matrix: KgmTariffMatrixRow[] = [
    {
      corridorCode: 'TR_O4_ANADOLU',
      corridorName: 'Anadolu Otoyolu (Çamlıca - Akıncı)',
      operatorCode: 'KGM',
      tariffVersion: 'KGM_2026_01',
      entryPlaza: 'AKINCI',
      exitPlaza: 'ANADOLU (ÇAMLICA)',
      direction: 'BIDIRECTIONAL',
      vehicleClass: 4,
      amountTry: 550,
      taxBasis: 'INCLUSIVE',
      effectiveFrom: '2026-01-01',
      effectiveTo: '2026-12-31',
      isBotConcession: false,
      bridgeIncludedMode: 'STANDALONE',
      sourceDocument: '5-AnadoluOtoyoluCamlica-Akinci.pdf',
      sourceSha256: 'ebf4e3d7'.padEnd(64, '0'),
    },
    {
      corridorCode: 'TR_O4_ANADOLU',
      corridorName: 'Anadolu Otoyolu (Çamlıca - Akıncı)',
      operatorCode: 'KGM',
      tariffVersion: 'KGM_2027_01',
      entryPlaza: 'AKINCI',
      exitPlaza: 'ANADOLU (ÇAMLICA)',
      direction: 'BIDIRECTIONAL',
      vehicleClass: 4,
      amountTry: 863,
      taxBasis: 'INCLUSIVE',
      effectiveFrom: '2027-01-01',
      effectiveTo: null,
      isBotConcession: false,
      bridgeIncludedMode: 'STANDALONE',
      sourceDocument: '5-AnadoluOtoyoluCamlica-Akinci.pdf',
      sourceSha256: 'd5d47c6d'.padEnd(64, '0'),
    },
    {
      corridorCode: 'TR_O7_KMO_ANADOLU',
      corridorName: 'Kuzey Marmara Otoyolu (Anadolu: Kurtköy - Akyazı)',
      operatorCode: 'KMO_ANADOLU',
      tariffVersion: 'BOT_2027_01',
      entryPlaza: 'MERMERCİLER',
      exitPlaza: 'TEM AKYAZI',
      direction: 'BIDIRECTIONAL',
      vehicleClass: 4,
      amountTry: 980,
      taxBasis: 'INCLUSIVE',
      effectiveFrom: '2027-01-01',
      effectiveTo: null,
      isBotConcession: true,
      bridgeIncludedMode: 'STANDALONE',
      sourceDocument: '15-KMOAnadoluKurtkoy-Akyazi.pdf',
      sourceSha256: 'f4812822'.padEnd(64, '0'),
    },
  ];

  // 2026-12-31T20:59:59Z == 2026-12-31T23:59:59+03:00 (2026 tariff) vs 2026-12-31T21:00:00Z == 2027-01-01T00:00:00+03:00 (2027 tariff)
  const rollover = evaluateTurkishKgmTariffEvents({
    passages: [
      {
        passageId: 'p-2026',
        corridorCode: 'TR_O4_ANADOLU',
        entryPlaza: 'AKINCI',
        exitPlaza: 'ANADOLU (ÇAMLICA)',
        crossingAtIso: '2026-12-31T20:59:59Z',
      },
      {
        passageId: 'p-2027',
        corridorCode: 'TR_O4_ANADOLU',
        entryPlaza: 'AKINCI',
        exitPlaza: 'ANADOLU (ÇAMLICA)',
        crossingAtIso: '2026-12-31T21:00:00Z',
      },
    ],
    matrix: wave1Matrix,
    vehicleClass: 4,
    targetCurrency: 'TRY',
    day: '2027-01-01',
    exchange: [],
  });
  assert.equal(rollover.coverageStatus, 'VERIFIED_PRICED');
  assert.equal(rollover.events.length, 2);
  assert.equal(rollover.events[0]!.tariffVersion, 'KGM_2026_01');
  assert.equal(rollover.events[0]!.amount, '550.00');
  assert.equal(rollover.events[1]!.tariffVersion, 'KGM_2027_01');
  assert.equal(rollover.events[1]!.amount, '863.00');
  assert.equal(rollover.totalKnownTry, '1413.00');

  // MERMECİLER typo in passage resolves to canonical MERMERCİLER row
  const aliasRes = evaluateTurkishKgmTariffEvents({
    passages: [
      {
        corridorCode: 'TR_O7_KMO_ANADOLU',
        entryPlaza: 'MERMECİLER',
        exitPlaza: 'TEM AKYAZI',
        crossingAtIso: '2027-01-01T08:00:00+03:00',
      },
    ],
    matrix: wave1Matrix,
    vehicleClass: 4,
    targetCurrency: 'TRY',
    day: '2027-01-01',
    exchange: [],
  });
  assert.equal(aliasRes.coverageStatus, 'VERIFIED_PRICED');
  assert.equal(aliasRes.totalKnownTry, '980.00');

  // Missing O-D pair or unsupported Avrasya tunnel MUST remain UNAVAILABLE (never 0.00)
  const missingPair = evaluateTurkishKgmTariffEvents({
    passages: [
      {
        corridorCode: 'TR_T_AVRASYA',
        entryPlaza: 'KAZLIÇEŞME',
        exitPlaza: 'GÖZTEPE',
        crossingAtIso: '2027-01-01T09:00:00+03:00',
      },
    ],
    matrix: wave1Matrix,
    vehicleClass: 1,
    targetCurrency: 'TRY',
    day: '2027-01-01',
    exchange: [],
  });
  assert.equal(missingPair.coverageStatus, 'UNAVAILABLE');
  assert.equal(missingPair.events.length, 0);
  assert.equal(missingPair.unresolvedPassages.length, 1);

  // Challenger P2 regression: space-separated ISO instant MUST be rejected as INVALID_CROSSING_TIME
  const spaceIsoRes = evaluateTurkishKgmTariffEvents({
    passages: [
      {
        corridorCode: 'TR_O4_ANADOLU',
        entryPlaza: 'GEBZE',
        exitPlaza: 'AKINCI',
        crossingAtIso: '2026-12-31 20:59:59Z',
      },
    ],
    matrix: wave1Matrix,
    vehicleClass: 1,
    targetCurrency: 'TRY',
    day: '2026-12-31',
    exchange: [],
  });
  assert.equal(spaceIsoRes.coverageStatus, 'UNAVAILABLE');
  assert.ok(spaceIsoRes.unresolvedPassages.includes('TR_O4_ANADOLU:INVALID_CROSSING_TIME'));
});
