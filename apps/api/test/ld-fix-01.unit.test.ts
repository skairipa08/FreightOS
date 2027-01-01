import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { manualFuelImportRowSchema } from '@freightos/contracts';
import {
  buildDynamicCpieComparison,
  computeFreshnessAtReadTime,
  deterministicMedianPrice,
  estimateRouteFuelAndRefueling,
  evaluateTurkishKgmTariffEvents,
  evaluateTurkishTrafficDelay,
  evaluateWeatherRoadRisk,
  inferTurkishProvincePlates,
  normalizeTurkishPlazaName,
  selectEpdkProvinceBatch,
  selectWeatherSnapshotForArrival,
  toTurkeyLocalDate,
  validateFuelPriceRecord,
  type KgmTariffMatrixRow,
} from '@freightos/routing';
import {
  parseRetryAfterMs,
  ResilientHttpClient,
  RetryAfterExceededError,
} from '../src/live-data/http-client';
import {
  parseEpdkLpgResponse,
  parseEpdkPetrolResponse,
} from '../src/live-data/providers';
import { LiveDataService } from '../src/live-data/service';

const FX = [
  {
    date: '2026-07-01',
    from: 'TRY' as const,
    to: 'EUR' as const,
    rate: (1 / 55.0).toFixed(8),
    kind: 'MANUAL' as const,
    source: { label: 'TCMB_FX:TEST', evidence: 'A' as const, validOn: '2026-07-01' },
  },
];

const MATRIX: KgmTariffMatrixRow[] = [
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
    sourceSha256: 'a'.repeat(64),
  },
  {
    corridorCode: 'TR_O5_GEBZE_IZMIR',
    corridorName: 'O-5 Gebze-İzmir',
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
    sourceSha256: 'b'.repeat(64),
  },
  {
    corridorCode: 'TR_O4_ANADOLU',
    corridorName: 'O-4 Anadolu',
    operatorCode: 'KGM',
    tariffVersion: 'KGM_2026_01',
    entryPlaza: 'GEBZE',
    exitPlaza: 'KÖRFEZ',
    direction: 'BIDIRECTIONAL',
    vehicleClass: 4,
    amountTry: 500,
    taxBasis: 'INCLUSIVE',
    effectiveFrom: '2026-01-01',
    effectiveTo: '2026-06-30',
    isBotConcession: false,
    bridgeIncludedMode: 'STANDALONE',
    sourceDocument: '1-Otoyol-v1.pdf',
    sourceSha256: 'c'.repeat(64),
  },
  {
    corridorCode: 'TR_O4_ANADOLU',
    corridorName: 'O-4 Anadolu',
    operatorCode: 'KGM',
    tariffVersion: 'KGM_2026_07',
    entryPlaza: 'GEBZE',
    exitPlaza: 'KÖRFEZ',
    direction: 'BIDIRECTIONAL',
    vehicleClass: 4,
    amountTry: 750,
    taxBasis: 'INCLUSIVE',
    effectiveFrom: '2026-07-01',
    isBotConcession: false,
    bridgeIncludedMode: 'STANDALONE',
    sourceDocument: '1-Otoyol-v2.pdf',
    sourceSha256: 'd'.repeat(64),
  },
];

test('AUD-01: repeated bridge crossings stay separate while INCLUDED window deduplicates only matching crossing', () => {
  const res = evaluateTurkishKgmTariffEvents({
    passages: [
      {
        passageId: 'outbound-bridge',
        corridorCode: 'TR_B_OSMANGAZI',
        entryPlaza: 'DİLOVASI',
        exitPlaza: 'ALTINOVA',
        isBridgeOnly: true,
        crossingAtIso: '2026-07-10T06:00:00Z',
      },
      {
        passageId: 'return-motorway',
        corridorCode: 'TR_O5_GEBZE_IZMIR',
        entryPlaza: 'BURSA KUZEY',
        exitPlaza: 'OSMANGAZİ KÖPRÜSÜ (İSTANBUL YÖNÜ)',
        direction: 'SOUTH_TO_NORTH',
        crossingAtIso: '2026-07-10T14:00:00Z',
      },
      {
        passageId: 'return-bridge-included',
        corridorCode: 'TR_B_OSMANGAZI',
        entryPlaza: 'DİLOVASI',
        exitPlaza: 'ALTINOVA',
        isBridgeOnly: true,
        crossingAtIso: '2026-07-10T14:25:00Z',
      },
    ],
    matrix: MATRIX,
    vehicleClass: 4,
    targetCurrency: 'TRY',
    day: '2026-07-01',
    exchange: FX,
  });

  // Outbound bridge (2950) + return motorway (3925, includes return bridge) = 6875.00
  assert.equal(res.coverageStatus, 'VERIFIED_PRICED');
  assert.equal(res.events.length, 2);
  assert.equal(res.deduplicatedBridgeCodes.length, 1);
  assert.equal(res.totalKnownTry, '6875.00');
});

test('AUD-09 & AUD-10: reverse lookup rejects non-bidirectional rows and midnight uses Europe/Istanbul date', () => {
  assert.equal(toTurkeyLocalDate('2026-06-30T21:05:00Z'), '2026-07-01');
  assert.equal(toTurkeyLocalDate('2026-06-30T20:55:00Z'), '2026-06-30');

  const res = evaluateTurkishKgmTariffEvents({
    passages: [
      {
        corridorCode: 'TR_O5_GEBZE_IZMIR',
        entryPlaza: 'OSMANGAZİ KÖPRÜSÜ (İSTANBUL YÖNÜ)',
        exitPlaza: 'BURSA KUZEY', // reverse of SOUTH_TO_NORTH row — MUST be rejected!
        crossingAtIso: '2026-07-10T09:00:00Z',
      },
      {
        corridorCode: 'TR_O4_ANADOLU',
        entryPlaza: 'GEBZE',
        exitPlaza: 'KÖRFEZ',
        crossingAtIso: '2026-06-30T21:05:00Z', // 2026-07-01 00:05 TR -> new KGM_2026_07 tariff!
      },
    ],
    matrix: MATRIX,
    vehicleClass: 4,
    targetCurrency: 'TRY',
    day: '2026-07-01',
    exchange: FX,
  });
  assert.equal(res.coverageStatus, 'PARTIAL');
  assert.equal(res.unresolvedPassages.length, 1);
  assert.equal(res.events.length, 1);
  assert.equal(res.events[0]!.tariffVersion, 'KGM_2026_07');
  assert.equal(res.events[0]!.amount, '750.00');
});

test('AUD-12: inverted or malformed tariff effective date window is rejected', () => {
  const res = evaluateTurkishKgmTariffEvents({
    passages: [
      {
        corridorCode: 'TR_BAD',
        entryPlaza: 'A',
        exitPlaza: 'B',
        crossingAtIso: '2026-07-10T09:00:00Z',
      },
    ],
    matrix: [
      {
        corridorCode: 'TR_BAD',
        corridorName: 'Bad',
        operatorCode: 'KGM',
        tariffVersion: 'BAD',
        entryPlaza: 'A',
        exitPlaza: 'B',
        direction: 'BIDIRECTIONAL',
        vehicleClass: 4,
        amountTry: 100,
        taxBasis: 'INCLUSIVE',
        effectiveFrom: '2026-08-01',
        effectiveTo: '2026-07-01', // inverted!
        isBotConcession: false,
        bridgeIncludedMode: 'STANDALONE',
        sourceDocument: 'bad.pdf',
        sourceSha256: 'e'.repeat(64),
      },
    ],
    vehicleClass: 4,
    targetCurrency: 'TRY',
    day: '2026-07-01',
    exchange: FX,
  });
  assert.equal(res.coverageStatus, 'UNAVAILABLE');
  assert.equal(res.events.length, 0);
});

test('AUD-05, 06, 07, 11, 18: route province inference, read-time freshness, median aggregation, detour net savings, unit check', () => {
  const plates = inferTurkishProvincePlates([
    { country: 'TR', city: 'İstanbul', label: 'Tuzla' },
    { country: 'TR', city: 'Kocaeli', label: 'Gebze' },
    { country: 'TR', city: 'Ankara', label: 'Ostim' },
  ]);
  assert.deepEqual(plates, [34, 41, 6]);

  assert.equal(computeFreshnessAtReadTime('2026-12-25', '2026-12-20'), 'UNAVAILABLE'); // future
  assert.equal(computeFreshnessAtReadTime('2026-11-01', '2026-12-20'), 'STALE'); // stale
  assert.equal(computeFreshnessAtReadTime('2026-12-18', '2026-12-20'), 'LIVE');
  assert.equal(deterministicMedianPrice(['90.00', '80.00', '86.00']), '86.000000');

  const res = estimateRouteFuelAndRefueling({
    fuelCategory: 'DIESEL',
    corridorProvincePlates: [34, 41],
    distanceKm: 200,
    litresPer100Km: 30,
    tankRefuelLitres: 500,
    tankCapacityLitres: 400, // cap!
    remainingFuelLitres: 0,
    remainingRangeKm: 150,
    distanceToStopKmByProvince: { 41: 50 },
    detourKmByProvince: { 41: 10 },
    detourTollTryByProvince: { 41: 0 },
    detourMinutesByProvince: { 41: 0 },
    driverHourlyCostTry: 300,
    day: '2026-12-20',
    targetCurrency: 'TRY',
    exchange: FX,
    prices: [
      // Spoofed 'LIVE' future price -> MUST be ignored
      { provider: 'EPDK_FUEL_PETROL', fuelCategory: 'DIESEL', granularity: 'PROVINCE', provincePlateCode: 34, provinceName: 'İSTANBUL', priceTry: '10.00', effectiveDate: '2026-12-25', freshness: 'LIVE', isAuthorizedCommercial: true, unit: 'Litre' },
      // Spoofed 'LIVE' stale price -> MUST be ignored
      { provider: 'EPDK_FUEL_PETROL', fuelCategory: 'DIESEL', granularity: 'PROVINCE', provincePlateCode: 34, provinceName: 'İSTANBUL', priceTry: '20.00', effectiveDate: '2026-11-01', freshness: 'LIVE', isAuthorizedCommercial: true, unit: 'Litre' },
      // Wrong unit (kg) -> MUST be ignored
      { provider: 'EPDK_FUEL_PETROL', fuelCategory: 'DIESEL', granularity: 'PROVINCE', provincePlateCode: 34, provinceName: 'İSTANBUL', priceTry: '30.00', effectiveDate: '2026-12-19', freshness: 'LIVE', isAuthorizedCommercial: true, unit: 'Kilogram' },
      // Valid 3 brands in Istanbul -> median 86.00
      { provider: 'EPDK_FUEL_PETROL', fuelCategory: 'DIESEL', granularity: 'PROVINCE', provincePlateCode: 34, provinceName: 'İSTANBUL', brand: 'A', priceTry: '84.00', effectiveDate: '2026-12-19', freshness: 'LIVE', isAuthorizedCommercial: true, unit: 'Litre' },
      { provider: 'EPDK_FUEL_PETROL', fuelCategory: 'DIESEL', granularity: 'PROVINCE', provincePlateCode: 34, provinceName: 'İSTANBUL', brand: 'B', priceTry: '86.00', effectiveDate: '2026-12-19', freshness: 'LIVE', isAuthorizedCommercial: true, unit: 'Litre' },
      { provider: 'EPDK_FUEL_PETROL', fuelCategory: 'DIESEL', granularity: 'PROVINCE', provincePlateCode: 34, provinceName: 'İSTANBUL', brand: 'C', priceTry: '92.00', effectiveDate: '2026-12-19', freshness: 'LIVE', isAuthorizedCommercial: true, unit: 'Litre' },
      // Cheaper Kocaeli 82.00 (4 TRY/L savings × 400 L cap = 1600 gross - 10km×0.3×82=246 detour = 1354 net)
      { provider: 'EPDK_FUEL_PETROL', fuelCategory: 'DIESEL', granularity: 'PROVINCE', provincePlateCode: 41, provinceName: 'KOCAELİ', brand: 'D', priceTry: '82.00', effectiveDate: '2026-12-19', freshness: 'LIVE', isAuthorizedCommercial: true, unit: 'Litre' },
    ],
  });

  assert.equal(res.selectedPriceTryPerLitre, '86.00');
  assert.equal(res.aggregationMethod, 'PROVINCE_MEDIAN_LATEST_DATE');
  assert.equal(res.selectedSource?.sampleCount, 3);
  assert.equal(res.recommendedRefuelStop?.recommendationKind, 'NET_SAVINGS_VERIFIED');
  assert.equal(res.recommendedRefuelStop?.estimatedTankSavingsTry, '1600.00');
  assert.equal(res.recommendedRefuelStop?.detourFuelCostTry, '246.00');
  assert.equal(res.recommendedRefuelStop?.netSavingsTry, '1354.00');

  // Without detour/range metadata -> INFORMATIONAL_ONLY
  const infoOnly = estimateRouteFuelAndRefueling({
    fuelCategory: 'DIESEL',
    corridorProvincePlates: [34, 41],
    distanceKm: 200,
    litresPer100Km: 30,
    day: '2026-12-20',
    targetCurrency: 'TRY',
    exchange: FX,
    prices: [
      { provider: 'EPDK_FUEL_PETROL', fuelCategory: 'DIESEL', granularity: 'PROVINCE', provincePlateCode: 34, provinceName: 'İSTANBUL', priceTry: '86.00', effectiveDate: '2026-12-19', freshness: 'LIVE', isAuthorizedCommercial: true, unit: 'Litre' },
      { provider: 'EPDK_FUEL_PETROL', fuelCategory: 'DIESEL', granularity: 'PROVINCE', provincePlateCode: 41, provinceName: 'KOCAELİ', priceTry: '82.00', effectiveDate: '2026-12-19', freshness: 'LIVE', isAuthorizedCommercial: true, unit: 'Litre' },
    ],
  });
  assert.equal(infoOnly.recommendedRefuelStop?.recommendationKind, 'INFORMATIONAL_ONLY');
});

test('AUD-13 & AUD-18: manual fuel import defaults authorization to false and validates unit/category/future dates', () => {
  const defaultRow = manualFuelImportRowSchema.parse({
    effectiveDate: '2026-12-18',
    provincePlateCode: 34,
    fuelTypeRaw: 'Motorin',
    fuelCategory: 'DIESEL',
    priceTry: 85.5,
    sourceUrl: 'https://www.epdk.gov.tr/',
  });
  assert.equal(defaultRow.isAuthorizedCommercial, false);
  assert.equal(defaultRow.taxBasis, 'UNKNOWN');

  // Commercial auth without provenanceNote must fail
  assert.equal(
    manualFuelImportRowSchema.safeParse({
      effectiveDate: '2026-12-18',
      provincePlateCode: 34,
      fuelTypeRaw: 'Motorin',
      fuelCategory: 'DIESEL',
      priceTry: 85.5,
      sourceUrl: 'https://www.epdk.gov.tr/',
      isAuthorizedCommercial: true,
    }).success,
    false,
  );

  // EPDK LPG rejects kg autogas & future dates
  const lpg = parseEpdkLpgResponse(
    {
      statusCode: 200,
      data: [
        { Tarih: '2026-12-18', Yakıt: 'Otogaz', 'Ölçü Birimi': 'Kilogram', Fiyat: 99 },
        { Tarih: '2026-12-29', Yakıt: 'Otogaz', 'Ölçü Birimi': 'Litre', Fiyat: 47 },
        { Tarih: '2026-12-18', Yakıt: 'Otogaz', 'Ölçü Birimi': 'Litre', Fiyat: 47.5 },
      ],
    },
    { nowMs: Date.parse('2026-12-20T12:00:00Z') },
  );
  assert.equal(lpg.prices.length, 1);
  assert.equal(lpg.rejected, 2);

  // EPDK Petrol rejects future dates and LPG bulk
  const petrol = parseEpdkPetrolResponse(
    [
      { GecerlilikTarihi: '2026-12-25T00:00:00Z', YakitTipi: 'Motorin', Il: 'ANKARA', Marka: 'X', OrtalamaFiyat: 85 },
      { GecerlilikTarihi: '2026-12-18T00:00:00Z', YakitTipi: 'Dökme LPG', Il: 'ANKARA', Marka: 'X', OrtalamaFiyat: 100 },
    ],
    6,
    { nowMs: Date.parse('2026-12-20T12:00:00Z') },
  );
  assert.equal(petrol.prices.length, 0);
  assert.equal(petrol.rejected, 2);

  const v = validateFuelPriceRecord({
    fuelCategory: 'LPG_AUTOGAS',
    priceTry: 47.5,
    effectiveDate: '2026-12-25',
    provincePlateCode: 6,
    unit: 'Kilogram',
    nowMs: Date.parse('2026-12-20T12:00:00Z'),
  });
  assert.equal(v.valid, false);
  assert.ok(v.flags.includes('FUTURE_EFFECTIVE_DATE'));
  assert.ok(v.flags.includes('INVALID_UNIT_FOR_ROAD_FUEL'));
});

test('AUD-08: importOfficialFuelPrices runs inside atomic $transaction and rolls back on failure', async () => {
  let rolledBack = false;
  const committedRows: string[] = [];
  const fakeDb = {
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      const staged: string[] = [];
      const tx = {
        liveDataSyncRun: { create: async () => ({ id: 'run-1' }) },
        fuelPriceRecord: {
          upsert: async (args: { create: { brand: string } }) => {
            if (args.create.brand === 'FAIL_ME') {
              throw new Error('DB_WRITE_FAILED');
            }
            staged.push(args.create.brand);
          },
        },
      };
      try {
        const res = await fn(tx);
        committedRows.push(...staged);
        return res;
      } catch (err) {
        rolledBack = true;
        throw err;
      }
    },
  };
  const svc = new LiveDataService(fakeDb as never, { liveData: {}, routing: {}, providerUnitCosts: {} } as never);
  await assert.rejects(
    () =>
      svc.importOfficialFuelPrices({
        provider: 'MANUAL_OFFICIAL_IMPORT',
        rows: [
          {
            effectiveDate: '2026-12-18',
            provincePlateCode: 34,
            districtName: '',
            granularity: 'PROVINCE',
            brand: 'GOOD_ROW',
            fuelTypeRaw: 'Motorin',
            fuelCategory: 'DIESEL',
            unit: 'Litre',
            taxBasis: 'INCLUSIVE',
            priceTry: 85.0,
            sourceUrl: 'https://www.epdk.gov.tr/',
            isAuthorizedCommercial: false,
          },
          {
            effectiveDate: '2026-12-18',
            provincePlateCode: 34,
            districtName: '',
            granularity: 'PROVINCE',
            brand: 'FAIL_ME',
            fuelTypeRaw: 'Motorin',
            fuelCategory: 'DIESEL',
            unit: 'Litre',
            taxBasis: 'INCLUSIVE',
            priceTry: 86.0,
            sourceUrl: 'https://www.epdk.gov.tr/',
            isAuthorizedCommercial: false,
          },
        ],
      }),
    /DB_WRITE_FAILED/,
  );
  assert.equal(rolledBack, true);
  assert.equal(committedRows.length, 0);
});

test('AUD-14/15/16/17: HTTP client blocks unapproved redirects, strips sensitive headers, caps body size, honors full Retry-After, and serializes rate limits', async () => {
  // Full Retry-After parsing (no silent 30s clamp!)
  assert.equal(parseRetryAfterMs('120'), 120_000);
  const futureHttpDate = new Date(Date.now() + 90_000).toUTCString();
  const parsedDateWait = parseRetryAfterMs(futureHttpDate);
  assert.ok(parsedDateWait !== null && parsedDateWait > 60_000);

  // Oversized response cap + redirect block via local HTTP server
  const server = http.createServer((req, res) => {
    if (req.url === '/big') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('A'.repeat(2048));
      return;
    }
    if (req.url === '/redir-evil') {
      res.writeHead(302, { Location: 'http://evil.example.invalid/steal' });
      res.end();
      return;
    }
    if (req.url === '/redir-same') {
      res.writeHead(302, { Location: '/echo' });
      res.end();
      return;
    }
    if (req.url === '/echo') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ auth: req.headers['authorization'] ?? null }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  const server2 = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ auth: req.headers['authorization'] ?? null }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  await new Promise<void>((resolve) => server2.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const addr2 = server2.address() as { port: number };
  const base = `http://127.0.0.1:${addr.port}`;

  // Add cross-origin (different port!) redirect route
  server.on('request', (req, res) => {
    if (req.url === '/redir-cross') {
      res.writeHead(302, { Location: `http://127.0.0.1:${addr2.port}/echo` });
      res.end();
    }
  });
  // Handle /redir-cross before 404 by replacing listener cleanly
  const prevListeners = server.listeners('request');
  server.removeAllListeners('request');
  server.on('request', (req, res) => {
    if (req.url === '/redir-cross') {
      res.writeHead(302, { Location: `http://127.0.0.1:${addr2.port}/echo` });
      res.end();
      return;
    }
    (prevListeners[0] as (req: http.IncomingMessage, res: http.ServerResponse) => void)(req, res);
  });

  try {
    const client = new ResilientHttpClient();
    await assert.rejects(
      () => client.request({ url: `${base}/redir-evil`, maxRetries: 0 }),
      /REDIRECT_HOST_BLOCKED/,
    );
    await assert.rejects(
      () => client.request({ url: `${base}/big`, maxResponseBytes: 512, maxRetries: 0 }),
      /RESPONSE_TOO_LARGE/,
    );
    const crossRes = await client.request({
      url: `${base}/redir-cross`,
      headers: { Authorization: 'Bearer super-secret-token', 'X-Api-Key': 'k123' },
      allowedRedirectHosts: ['127.0.0.1'],
      maxRetries: 0,
    });
    assert.equal(crossRes.status, 200);
    assert.equal(JSON.parse(crossRes.body.toString('utf-8')).auth, null);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await new Promise<void>((resolve) => server2.close(() => resolve()));
  }

  // Retry-After > maxRetryAfterMs fails closed with RetryAfterExceededError
  const retryClient = new ResilientHttpClient(
    async () => undefined,
    async () => ({ status: 429, headers: { 'retry-after': '180' }, body: Buffer.alloc(0) }),
  );
  await assert.rejects(
    () => retryClient.request({ url: 'https://example.test/api', maxRetryAfterMs: 30_000, maxRetries: 2 }),
    (err: unknown) => err instanceof RetryAfterExceededError && err.retryAfterMs === 180_000,
  );

  // Concurrent rate-limit serialization per host
  let clock = 1000;
  const timestamps: number[] = [];
  const serialClient = new ResilientHttpClient(
    async (ms) => {
      clock += ms;
    },
    async () => {
      timestamps.push(clock);
      return { status: 200, headers: {}, body: Buffer.from('ok') };
    },
    () => clock,
  );
  await Promise.all([
    serialClient.request({ url: 'https://api.test/a', minIntervalMs: 500, maxRetries: 0 }),
    serialClient.request({ url: 'https://api.test/b', minIntervalMs: 500, maxRetries: 0 }),
    serialClient.request({ url: 'https://api.test/c', minIntervalMs: 500, maxRetries: 0 }),
  ]);
  assert.equal(timestamps.length, 3);
  assert.ok(timestamps[1]! - timestamps[0]! >= 500);
  assert.ok(timestamps[2]! - timestamps[1]! >= 500);
});

test('AUD-20/21/22/23: traffic proxy labeling, uncalibrated estimate status, weather ETA selection, and 81-province cursor rotation', () => {
  const traffic = evaluateTurkishTrafficDelay({
    baseDrivingMinutes: 100,
    alreadyEmbeddedInEta: false,
    liveTrafficIndex: 55,
    liveIndexAgeMinutes: 5,
    localHour: 18,
    isWeekend: false,
    departureHoursAhead: 0.5,
  });
  assert.equal(traffic.speedBasis, 'CITYWIDE_INDEX_PROXY');
  assert.equal(traffic.calibrationStatus, 'UNCALIBRATED_ENGINEERING_ESTIMATE');

  const wx = evaluateWeatherRoadRisk({ temperatureC: 10, rainMmPerHr: 6, windSpeedKmh: 40 });
  assert.equal(wx.calibrationStatus, 'UNCALIBRATED_ENGINEERING_ESTIMATE');

  const snap = selectWeatherSnapshotForArrival(
    [
      { gridLat: '39.93', gridLon: '32.86', validAt: '2026-12-20T10:00:00Z' },
      { gridLat: '39.93', gridLon: '32.86', validAt: '2026-12-20T16:00:00Z' },
      { gridLat: '41.01', gridLon: '28.98', validAt: '2026-12-20T16:00:00Z' },
    ],
    39.93,
    32.86,
    '2026-12-20T15:30:00Z',
  );
  assert.equal(snap?.validAt, '2026-12-20T16:00:00Z');
  assert.equal(snap?.gridLat, '39.93');

  const cmp = buildDynamicCpieComparison([
    {
      alternativeId: 'a1',
      label: 'Test',
      emptyApproachKm: 0,
      loadedKm: 200,
      baseDrivingMinutes: 100,
      waitingMinutes: 0,
      driverRestMinutes: 0,
      litresPer100KmLoaded: 30,
      litresPer100KmEmpty: 22,
      fuelPriceTryPerLitre: '85.00',
      verifiedTollTry: '500.00',
      tollComplete: true,
      driverHourlyCostTry: '300.00',
      fixedAllocatedTry: '1000.00',
      revenueTry: '10000.00',
      trafficEval: traffic,
      weatherEval: wx,
      sources: ['IBB_OPEN_DATA', 'MET_NORWAY'],
    },
  ]);
  assert.equal(cmp[0]!.trafficSpeedBasis, 'CITYWIDE_INDEX_PROXY');
  assert.equal(cmp[0]!.calibrationStatus, 'UNCALIBRATED_ENGINEERING_ESTIMATE');

  // Verify 81-province cursor rotation across 9 batches covers all 81 plates
  const seen = new Set<number>();
  for (let slot = 0; slot < 9; slot++) {
    for (const p of selectEpdkProvinceBatch({ batchSize: 9, dayOfYear: 354, slotIndex: slot })) {
      seen.add(p);
    }
  }
  assert.equal(seen.size, 81);
});

test('Wave 1 · LD-FIX-01: 2026->2027 tariff rollover boundary, MERMECİLER normalization, and missing pair UNAVAILABLE', () => {
  assert.equal(normalizeTurkishPlazaName('MERMECİLER'), 'MERMERCİLER');
  const rows: KgmTariffMatrixRow[] = [
    {
      corridorCode: 'TR_O7_KMO_ANADOLU',
      corridorName: 'Kuzey Marmara Otoyolu (Anadolu)',
      operatorCode: 'KMO_ANADOLU',
      tariffVersion: 'BOT_2026_07',
      entryPlaza: 'MERMERCİLER',
      exitPlaza: 'TEM AKYAZI',
      direction: 'BIDIRECTIONAL',
      vehicleClass: 4,
      amountTry: 650,
      taxBasis: 'INCLUSIVE',
      effectiveFrom: '2026-07-01',
      effectiveTo: '2026-12-31',
      isBotConcession: true,
      bridgeIncludedMode: 'STANDALONE',
      sourceDocument: '15-KMOAnadoluKurtkoy-Akyazi.pdf',
      sourceSha256: '4c6e5e6d'.padEnd(64, '0'),
    },
    {
      corridorCode: 'TR_O7_KMO_ANADOLU',
      corridorName: 'Kuzey Marmara Otoyolu (Anadolu)',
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

  const pre = evaluateTurkishKgmTariffEvents({
    passages: [{
      corridorCode: 'TR_O7_KMO_ANADOLU',
      entryPlaza: 'MERMECİLER',
      exitPlaza: 'TEM AKYAZI',
      crossingAtIso: '2026-12-31T20:59:59Z',
    }],
    matrix: rows,
    vehicleClass: 4,
    targetCurrency: 'TRY',
    day: '2026-12-31',
    exchange: FX,
  });
  assert.equal(pre.events[0]!.tariffVersion, 'BOT_2026_07');
  assert.equal(pre.events[0]!.amount, '650.00');

  const post = evaluateTurkishKgmTariffEvents({
    passages: [{
      corridorCode: 'TR_O7_KMO_ANADOLU',
      entryPlaza: 'MERMECİLER',
      exitPlaza: 'TEM AKYAZI',
      crossingAtIso: '2026-12-31T21:00:00Z',
    }],
    matrix: rows,
    vehicleClass: 4,
    targetCurrency: 'TRY',
    day: '2027-01-01',
    exchange: FX,
  });
  assert.equal(post.events[0]!.tariffVersion, 'BOT_2027_01');
  assert.equal(post.events[0]!.amount, '980.00');

  const miss = evaluateTurkishKgmTariffEvents({
    passages: [{
      corridorCode: 'TR_O7_KMO_ANADOLU',
      entryPlaza: 'BİLİNMEYEN',
      exitPlaza: 'TEM AKYAZI',
      crossingAtIso: '2027-01-01T08:00:00+03:00',
    }],
    matrix: rows,
    vehicleClass: 4,
    targetCurrency: 'TRY',
    day: '2027-01-01',
    exchange: FX,
  });
  assert.equal(miss.coverageStatus, 'UNAVAILABLE');
  assert.equal(miss.unresolvedPassages.length, 1);
});
