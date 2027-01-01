import { createServer } from 'node:http';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  kgmTariffEntryImportSchema,
  liveDataProviderHealthSchema,
  liveDataSnapshotSchema,
} from '@freightos/contracts';
import { parseIbbTrafficHistory } from '../src/live-data/traffic-weather-providers';
import { CustomRoutingAdapter, providerJson, MetNorwayAdapter, OpenMeteoWeatherAdapter } from '@freightos/routing';
import { classifyEpdkFuelCategory, evaluateProviderFreshness } from '../src/live-data/freshness';
import { ResilientHttpClient, sanitizeErrorMessage } from '../src/live-data/http-client';
import {
  fetchKgmTariffCatalog,
  parseEpdkLpgResponse,
  parseEpdkPetrolResponse,
  parseTcmbXml,
} from '../src/live-data/providers';

test('LD-01 TCMB XML parser extracts exact bulletin, dates, currencies and rejects invalid rows', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Tarih_Date Tarih="18.12.2026" Date="12/18/2026" Bulten_No="2026/239">
  <Currency CrossOrder="0" Kod="USD" CurrencyCode="USD">
    <Unit>1</Unit>
    <ForexBuying>51.2318</ForexBuying>
    <ForexSelling>51.3241</ForexSelling>
    <BanknoteBuying>51.1960</BanknoteBuying>
    <BanknoteSelling>51.4011</BanknoteSelling>
  </Currency>
  <Currency CrossOrder="9" Kod="EUR" CurrencyCode="EUR">
    <Unit>1</Unit>
    <ForexBuying>54.9333</ForexBuying>
    <ForexSelling>55.0322</ForexSelling>
  </Currency>
  <Currency CrossOrder="99" Kod="BAD1" CurrencyCode="BAD1">
    <Unit>1</Unit>
    <ForexBuying>0</ForexBuying>
  </Currency>
</Tarih_Date>`;

  const parsed = parseTcmbXml(xml);
  assert.equal(parsed.bulletinNo, '2026/239');
  assert.equal(parsed.rateDate, '2026-12-18');
  assert.equal(parsed.rates.length, 2);
  assert.equal(parsed.rejected, 1);
  assert.equal(parsed.rates[0].currencyCode, 'USD');
  assert.equal(parsed.rates[0].forexSelling, '51.324100');
  assert.equal(parsed.rates[1].currencyCode, 'EUR');
  assert.equal(parsed.rates[1].forexSelling, '55.032200');
});

test('LD-01 TCMB XML parser fails closed on missing root or empty set', () => {
  assert.throws(() => parseTcmbXml('<html/>'), /TCMB_INVALID_XML_MISSING_ROOT/);
  assert.throws(() => parseTcmbXml('<Tarih_Date Tarih="18.12.2026"></Tarih_Date>'), /TCMB_EMPTY_RATE_SET/);
});

test('LD-01 EPDK LPG and Petrol parsers classify fuel categories and reject non-positive prices', () => {
  const lpg = parseEpdkLpgResponse({
    statusCode: 200,
    data: [
      { Tarih: '2026-12-18', Yakıt: 'Otogaz', 'Ölçü Birimi': 'Litre', Fiyat: 47.55875 },
      { Tarih: '2026-12-18', Yakıt: 'Dökme LPG (Mix)', 'Ölçü Birimi': 'Kilogram', Fiyat: 102.55701 },
      { Tarih: '2026-12-18', Yakıt: 'Invalid Zero', 'Ölçü Birimi': 'Litre', Fiyat: 0 },
    ],
  });
  assert.equal(lpg.prices.length, 2);
  assert.equal(lpg.rejected, 1);
  assert.equal(lpg.prices[0].fuelCategory, 'LPG_AUTOGAS');
  assert.equal(lpg.prices[1].fuelCategory, 'LPG_BULK');

  const petrol = parseEpdkPetrolResponse(
    {
      statusCode: 200,
      data: [
        {
          GecerlilikTarihi: '2026-12-18T00:00:00Z',
          YakitTipi: 'Motorin',
          Il: 'İSTANBUL',
          Marka: 'OPET',
          OrtalamaFiyat: 49.1234,
        },
        {
          GecerlilikTarihi: '2026-12-18T00:00:00Z',
          YakitTipi: 'Kurşunsuz Benzin 95 Oktan',
          Il: 'İSTANBUL',
          Marka: 'SHELL',
          OrtalamaFiyat: 48.55,
        },
        {
          GecerlilikTarihi: 'bad-date',
          YakitTipi: 'Motorin',
          Il: 'İSTANBUL',
          Marka: 'BAD',
          OrtalamaFiyat: 50,
        },
      ],
    },
    34,
  );
  assert.equal(petrol.prices.length, 2);
  assert.equal(petrol.rejected, 1);
  assert.equal(petrol.prices[0].fuelCategory, 'DIESEL');
  assert.equal(petrol.prices[1].fuelCategory, 'GASOLINE_95');
  assert.equal(classifyEpdkFuelCategory('Tüplü LPG 12 KG'), 'LPG_CYLINDER');
});

test('LD-01 Freshness rules never label non-commercial dev, stale, or missing data as LIVE', () => {
  const nowMs = Date.parse('2026-12-20T15:00:00Z');
  // Non-commercial dev must be DEMO_ONLY, never LIVE
  assert.equal(
    evaluateProviderFreshness({
      providerId: 'OPEN_METEO',
      nowMs,
      lastSuccessfulSyncAt: new Date(nowMs),
      latestSourcePublishedAt: new Date(nowMs),
      lastRunStatus: 'SUCCEEDED',
      lastRunFreshness: 'DEMO_ONLY',
      recordCount: 28,
      isNonCommercialDev: true,
      commercialAllowed: false,
      configured: true,
    }),
    'DEMO_ONLY',
  );

  // Stale FX bulletin (> 72h old) must be STALE, never LIVE
  assert.equal(
    evaluateProviderFreshness({
      providerId: 'TCMB_FX',
      nowMs,
      lastSuccessfulSyncAt: new Date(nowMs),
      latestSourcePublishedAt: new Date(nowMs - 100 * 3_600_000),
      lastRunStatus: 'SUCCEEDED',
      lastRunFreshness: 'LIVE',
      recordCount: 22,
      isNonCommercialDev: false,
      commercialAllowed: true,
      configured: true,
    }),
    'STALE',
  );

  // Fresh official TCMB bulletin within 72h is LIVE
  assert.equal(
    evaluateProviderFreshness({
      providerId: 'TCMB_FX',
      nowMs,
      lastSuccessfulSyncAt: new Date(nowMs),
      latestSourcePublishedAt: new Date('2026-12-18T12:30:00Z'),
      lastRunStatus: 'SUCCEEDED',
      lastRunFreshness: 'LIVE',
      recordCount: 22,
      isNonCommercialDev: false,
      commercialAllowed: true,
      configured: true,
    }),
    'LIVE',
  );

  // Unconfigured commercial providers remain BLOCKED_CREDENTIALS
  assert.equal(
    evaluateProviderFreshness({
      providerId: 'HERE_ROUTING',
      nowMs,
      lastSuccessfulSyncAt: null,
      latestSourcePublishedAt: null,
      lastRunStatus: null,
      lastRunFreshness: null,
      recordCount: 0,
      isNonCommercialDev: false,
      commercialAllowed: false,
      configured: false,
    }),
    'BLOCKED_CREDENTIALS',
  );

  // Unlicensed Open-Meteo remains BLOCKED_LICENSE
  assert.equal(
    evaluateProviderFreshness({
      providerId: 'OPEN_METEO',
      nowMs,
      lastSuccessfulSyncAt: null,
      latestSourcePublishedAt: null,
      lastRunStatus: null,
      lastRunFreshness: null,
      recordCount: 0,
      isNonCommercialDev: false,
      commercialAllowed: false,
      configured: false,
    }),
    'BLOCKED_LICENSE',
  );
});

test('LD-01 KGM tariff import schema rejects zero or negative toll amounts', () => {
  const base = {
    sourceDocument: '2-Osmangazi.pdf',
    sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/2-Osmangazi.pdf',
    sourceSha256: 'a'.repeat(64),
    corridorName: 'Osmangazi Köprüsü',
    entryPlaza: 'Dilovası',
    exitPlaza: 'Altınova',
    vehicleClass: 4,
    vehicleClassLabel: '4. Sınıf',
    effectiveYear: 2026,
    isBotConcession: true,
  };
  assert.equal(kgmTariffEntryImportSchema.safeParse({ ...base, amountTry: 0 }).success, false);
  assert.equal(kgmTariffEntryImportSchema.safeParse({ ...base, amountTry: -100 }).success, false);
  assert.equal(kgmTariffEntryImportSchema.safeParse({ ...base, amountTry: 2950 }).success, true);
});

test('LD-01 OpenMeteoWeatherAdapter keeps commercial gate closed and tags non-commercial dev honestly', async () => {
  let called = 0;
  const mockFetch = (async () => {
    called++;
    return new Response(
      JSON.stringify({
        latitude: 41.01,
        longitude: 28.98,
        elevation: 36,
        hourly: {
          time: ['2026-12-20T15:00'],
          temperature_2m: [9.4],
          precipitation: [0.2],
          wind_speed_10m: [18.5],
          wind_direction_10m: [210],
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;

  // Closed gate makes zero outbound requests
  const gated = new OpenMeteoWeatherAdapter({ fetcher: mockFetch });
  const gatedRes = await gated.getBatchForecast(
    [{ sampleId: 's1', legId: 'l1', segmentId: 'seg1', lat: 41.01, lng: 28.98, etaUtc: '2026-12-20T15:00:00Z', reason: 'PERIODIC_STEP' }],
    { nowUtc: '2026-12-20T15:00:00Z' },
  );
  assert.equal(called, 0);
  assert.equal(gatedRes.coverageStatus, 'UNAVAILABLE');

  // Non-commercial dev fetches cleanly and tags assumption honestly
  const dev = new OpenMeteoWeatherAdapter({ allowNonCommercialDev: true, fetcher: mockFetch });
  const devRes = await dev.getBatchForecast(
    [{ sampleId: 's1', legId: 'l1', segmentId: 'seg1', lat: 41.01, lng: 28.98, etaUtc: '2026-12-20T15:00:00Z', reason: 'PERIODIC_STEP' }],
    { nowUtc: '2026-12-20T15:00:00Z' },
  );
  assert.equal(called, 1);
  assert.equal(devRes.coverageStatus, 'FULL');
  assert.equal(devRes.samples[0].temperatureC, 9.4);
  assert.match(devRes.samples[0].provenance.assumption ?? '', /NON_COMMERCIAL_DEV/);
});

test('LD-01 ResilientHttpClient retries 429 and sanitizes secrets in error messages', async () => {
  let calls = 0;
  const sleeps: number[] = [];
  const client = new ResilientHttpClient(
    async (ms) => {
      sleeps.push(ms);
    },
    async () => {
      calls++;
      if (calls === 1) {
        return { status: 429, headers: { 'retry-after': '1' } as Record<string, string>, body: Buffer.from('rate limited') };
      }
      return { status: 200, headers: {} as Record<string, string>, body: Buffer.from('ok') };
    },
  );
  const res = await client.request({ url: 'https://example.test/data', maxRetries: 2 });
  assert.equal(res.status, 200);
  assert.equal(res.attempts, 2);
  assert.equal(sleeps[0], 1000);

  const redacted = sanitizeErrorMessage(new Error('failed GET https://x.test?apiKey=SECRET123&foo=1 Authorization: Bearer tok_abc'));
  assert.equal(redacted.includes('SECRET123'), false);
  assert.equal(redacted.includes('tok_abc'), false);
  assert.equal(redacted.includes('[REDACTED]'), true);
});

test('LD-01 LiveData snapshot contract validates honestly with null unknown cost', () => {
  const provider = liveDataProviderHealthSchema.parse({
    providerId: 'TCMB_FX',
    labelTr: 'TCMB Resmî Döviz Kurları',
    labelEn: 'TCMB Official FX Rates',
    category: 'fx',
    sourceUrl: 'https://www.tcmb.gov.tr/kurlar/today.xml',
    licenseTag: 'TCMB Official Public Data',
    isNonCommercialDev: false,
    configured: true,
    commercialAllowed: true,
    freshness: 'LIVE',
    coverageSummaryTr: '22 resmî döviz kuru',
    coverageSummaryEn: '22 official FX rates',
    recordCount: 22,
    lastAttemptAt: '2026-12-20T15:00:00Z',
    lastSuccessfulSyncAt: '2026-12-20T15:00:00Z',
    latestSourcePublishedAt: '2026-12-18T12:30:00Z',
    validUntil: '2026-12-21T12:30:00Z',
    latestDurationMs: 210,
    latestErrorCode: null,
    estimatedCostMinor: null,
    costCurrency: null,
    blockersTr: [],
    blockersEn: [],
  });
  const snap = liveDataSnapshotSchema.parse({
    checkedAtUtc: '2026-12-20T15:00:00Z',
    productionGateOpen: false,
    schedulerEnabled: false,
    liveProviderCount: 1,
    degradedOrBlockedCount: 0,
    totalPersistedRecords: 22,
    providers: [provider],
  });
  assert.equal(snap.productionGateOpen, false);
  assert.equal(snap.providers[0].estimatedCostMinor, null);
});

test('SEC-08 transport rejects unapproved cleartext, credentials and excessive retries before sending', async () => {
  let calls = 0;
  const client = new ResilientHttpClient(async () => {}, async () => {
    calls++;
    return { status: 503, headers: {}, body: Buffer.alloc(0) };
  });
  const url = 'https://provider.test/sample';
  for (const target of ['http://provider.test/sample','https://demo@provider.test/sample','file:///sample']) {
    await assert.rejects(client.request({url:target}),/INVALID_PROVIDER_DESTINATION/);
  }
  await assert.rejects(client.request({url,maxRetries:Infinity}),/INVALID_PROVIDER_RETRIES/);
  assert.equal(calls,0);
  assert.equal((await client.request({url,maxRetries:2})).attempts,3);
  assert.equal((await client.request({url,method:'POST',body:'{}'})).attempts,1);
  assert.equal(calls,4);
});

test('SEC-08 reject oversized, malformed or wrongly attributed provider data', async () => {
  await assert.rejects(providerJson(new Response('123456'),5),/TOO_LARGE/);
  await assert.rejects(providerJson(new Response('private fixture')),/^Error: INVALID_PROVIDER_RESPONSE$/);
  const leg = { distanceKm: 50, drivingMinutes: 40, geometry: [[29,41],[30,42]], segments: [], tollEvents: [] };
  const valid = {providerId:'CUSTOM',providerVersion:'fixture',dataSourceKind:'LIVE_PROVIDER', alternatives:[leg]};
  for (const payload of [{...valid,providerId:'HERE'}, {...valid,dataSourceKind:'FIXTURE_SYNTHETIC'},
    {...valid,alternatives:[{...leg,geometry:[[29,99],[30,42]]}]}, {...valid,alternatives:[{...leg,tollEvents:[{}]}]}]) {
    const adapter = new CustomRoutingAdapter({baseUrl:'http://127.0.0.1:8077',fetcher:async () => Response.json(payload)});
    await assert.rejects(adapter.calculateTruckLeg({} as Parameters<typeof adapter.calculateTruckLeg>[0],new AbortController().signal));
  }
});

test('SEC-08 traffic preserves UTC, rejects impossible index values and ignores stale forecasts', async () => {
  const stamp = '2026-12-01T10:00:00Z';
  const rows = parseIbbTrafficHistory(JSON.stringify([0,-1,101,'25'].map(TrafficIndex => ({TrafficIndex,TrafficIndexDate:stamp}))));
  assert.equal(rows.length,1);
  assert.equal(rows[0].observedAt.getTime(),Date.parse(stamp));
  const nowUtc = new Date().toISOString();
  const adapter = new MetNorwayAdapter('synthetic@example.test',async () => Response.json({properties:{
    meta:{updated_at:new Date(Date.now()-7*3600000).toISOString()},
    timeseries:[{time:nowUtc,data:{instant:{details:{air_temperature:8,wind_speed:4,wind_from_direction:90}}}}],
  }}));
  const result = await adapter.getBatchForecast([{sampleId:'s',segmentId:'a',legId:'b',lat:41,lng:29,
    etaUtc:nowUtc,reason:'PERIODIC_STEP'}],{nowUtc});
  assert.equal(result.samples.length,0);
});

test('SEC-08 redirect stream closes before the original deadline and POST never follows', async () => {
  let closed = 0;
  let received = 0;
  const server = createServer((req,res) => {
    if (req.url === '/next') { received++; res.end('ok'); return; }
    res.writeHead(302,{Location:'/next'});
    res.write('unfinished');
    res.on('close',() => {closed++;});
  });
  await new Promise<void>(resolve => server.listen(0,'127.0.0.1',resolve));
  try {
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const url = 'http://127.0.0.1:' + addr.port;
    const client = new ResilientHttpClient();
    assert.equal((await client.request({url})).status,200);
    await assert.rejects(client.request({url,method:'POST',body:'{}'}),/INSECURE_REDIRECT/);
    assert.equal(received,1);
    assert.ok(closed >= 1);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

test('Wave 1 · fetchKgmTariffCatalog loads semicolon-separated 2026+2027 JSON files and rejects invalid rows', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'freightos-kgm-multi-'));
  try {
    const f2026 = join(dir, 'kgm-2026.json');
    const f2027 = join(dir, 'kgm-2027.json');
    const baseEntry = {
      sourceDocument: '1-15Temmuz-FSM.pdf',
      sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/1-15Temmuz-FSM.pdf',
      corridorCode: 'TR_B_15TEMMUZ_FSM',
      corridorName: '15 Temmuz Şehitler ve FSM Köprüleri',
      operatorCode: 'KGM',
      entryPlaza: 'AVRUPA/ANADOLU',
      exitPlaza: 'ANADOLU/AVRUPA',
      direction: 'BIDIRECTIONAL',
      vehicleClass: 1,
      vehicleClassLabel: '1. Sınıf',
      taxBasis: 'INCLUSIVE',
      isBotConcession: false,
      bridgeIncludedMode: 'STANDALONE',
      isFullCorridor: true,
      isUTurnPenalty: false,
      verificationLevel: 'OFFICIAL_PDF_PARSED',
    };
    writeFileSync(
      f2026,
      JSON.stringify([
        {
          ...baseEntry,
          sourceSha256: '432c81143779b91cb293f5993ab4ca64ec7856fd019b0e94577a266a0528df92',
          tariffVersion: 'KGM_2026_01',
          amountTry: 59,
          effectiveYear: 2026,
          effectiveFrom: '2026-01-01',
          effectiveTo: '2026-12-31',
        },
      ]),
      'utf8',
    );
    writeFileSync(
      f2027,
      JSON.stringify([
        {
          ...baseEntry,
          sourceSha256: 'f494c51ecf460916c787ea92badc4c9041176710470c0fb3ff0511c85187ce24',
          tariffVersion: 'KGM_2027_01',
          amountTry: 75,
          effectiveYear: 2027,
          effectiveFrom: '2027-01-01',
          effectiveTo: null,
        },
        {
          ...baseEntry,
          sourceSha256: 'f494c51ecf460916c787ea92badc4c9041176710470c0fb3ff0511c85187ce24',
          tariffVersion: 'KGM_2027_01',
          amountTry: 0, // MUST be rejected
          effectiveYear: 2027,
          effectiveFrom: '2027-01-01',
          effectiveTo: null,
        },
      ]),
      'utf8',
    );

    const html = '<a href="/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/1-15Temmuz-FSM.pdf">FSM</a>';
    const fakeHttp = new ResilientHttpClient(
      async () => undefined,
      async () => ({
        status: 200,
        headers: { 'last-modified': 'Thu, 31 Dec 2026 20:03:06 GMT' },
        body: Buffer.from(html, 'utf8'),
      }),
    );

    const catalog = await fetchKgmTariffCatalog(fakeHttp, 5000, 0, `${f2026}; ${f2027}`);
    assert.equal(catalog.entries.length, 2);
    assert.equal(catalog.rejected, 1);
    assert.equal(catalog.rejectedSamples.length, 1);
    assert.equal(catalog.entries[0]!.tariffVersion, 'KGM_2026_01');
    assert.equal(catalog.entries[0]!.amountTry, 59);
    assert.equal(catalog.entries[1]!.tariffVersion, 'KGM_2027_01');
    assert.equal(catalog.entries[1]!.amountTry, 75);
    assert.equal(catalog.entries[1]!.effectiveYear, 2027);
    assert.match(catalog.sha256, /^[a-f0-9]{64}$/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
