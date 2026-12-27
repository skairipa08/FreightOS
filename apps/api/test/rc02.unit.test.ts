import { randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EmbeddedRouteTrafficProvider,
  HereRoutingAdapter,
  buildTruckRouteProfile,
  normalizeCountryCodeToIso2,
} from '@freightos/routing';
import { readConfig } from '../src/config';
import {
  ResendEmailProvider,
  UnconfiguredEmailProvider,
  WebhookEmailProvider,
} from '../src/messaging/email-provider';
import {
  NetgsmSmsProvider,
  SandboxSmsProvider,
  TwilioSmsProvider,
  UnconfiguredSmsProvider,
} from '../src/messaging/sms-provider';
import { resolveConfiguredUnitCost } from '../src/unit-economics';

test('normalizeCountryCodeToIso2 maps ISO-3 codes without .slice(0,2) corruption', () => {
  assert.equal(normalizeCountryCodeToIso2('TUR'), 'TR');
  assert.equal(normalizeCountryCodeToIso2('AUT'), 'AT');
  assert.equal(normalizeCountryCodeToIso2('SVN'), 'SI');
  assert.equal(normalizeCountryCodeToIso2('SVK'), 'SK');
  assert.equal(normalizeCountryCodeToIso2('SRB'), 'RS');
  assert.equal(normalizeCountryCodeToIso2('DEU'), 'DE');
  assert.equal(normalizeCountryCodeToIso2('bgr'), 'BG');
  assert.equal(normalizeCountryCodeToIso2('tr'), 'TR');
  assert.equal(normalizeCountryCodeToIso2('ZZZ', 'TR'), 'TR');
});

test('HereRoutingAdapter normalizes TUR country code and attributes section traffic delay proportionally', async () => {
  const mockFetch = (async () =>
    new Response(
      JSON.stringify({
        routes: [
          {
            sections: [
              {
                summary: { length: 100000, duration: 4800, baseDuration: 3600 }, // 20 min total delay
                spans: [
                  { countryCode: 'TUR', length: 25000, duration: 1200, names: [{ value: 'O-4' }], tollSystems: [0] },
                  { countryCode: 'TUR', length: 75000, duration: 3600, names: [{ value: 'O-4' }], tollSystems: [0] },
                ],
                tolls: [
                  {
                    countryCode: 'TUR',
                    tollSystem: 'KGM_HGS',
                    fares: [{ id: 'f1', name: 'Osmangazi Bridge', price: { value: 1200, currency: 'TRY' } }],
                  },
                ],
              },
            ],
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )) as unknown as typeof fetch;

  const adapter = new HereRoutingAdapter({ apiKey: 'test-key', fetcher: mockFetch });
  const profile = buildTruckRouteProfile({
    vehicleId: 'v-1',
    vehicleType: 'TRACTOR',
    trailerId: null,
    tractorCurbKg: 7500,
    trailerCurbKg: 7000,
    tractorMaxGrossKg: 18000,
    technicalMaxCombinationKg: 40000,
    totalLengthMm: 16500,
    totalWidthMm: 2550,
    totalHeightMm: 4000,
    axleCount: 5,
    axleLoadsKg: [7500, 11500, 8000, 8000, 8000],
    euroClass: 'EURO_6',
    co2Class: '1',
    fuelEnergyType: 'DIESEL',
    payloadKg: 20000,
    adrClass: null,
    adrTunnelCode: 'NONE',
  });
  const result = await adapter.calculateTruckLeg(
    {
      origin: {
        id: null, kind: 'WAREHOUSE', source: 'TEST', precision: 'GATE_EXACT',
        geocodingProvider: 'HERE', verificationStatus: 'VERIFIED', updatedAt: null,
        countryCode: 'TR', city: 'İstanbul', postalCode: '34750', timeZone: 'Europe/Istanbul', confidence: 1,
        originalAddress: null, normalizedAddress: null, lat: 40.99, lng: 29.02,
        gateLat: null, gateLng: null, gateOperationalOffsetM: null,
        doorToDoorVerified: true, approximateWarning: false, alternatives: [],
      },
      destination: {
        id: null, kind: 'DELIVERY_POINT', source: 'TEST', precision: 'GATE_EXACT',
        geocodingProvider: 'HERE', verificationStatus: 'VERIFIED', updatedAt: null,
        countryCode: 'TR', city: 'Bursa', postalCode: '16010', timeZone: 'Europe/Istanbul', confidence: 1,
        originalAddress: null, normalizedAddress: null, lat: 40.18, lng: 29.06,
        gateLat: null, gateLng: null, gateOperationalOffsetM: null,
        doorToDoorVerified: true, approximateWarning: false, alternatives: [],
      },
      departureAtIso: '2026-12-21T08:00:00Z',
      currency: 'TRY',
      objectives: ['FASTEST'],
      avoidTolls: false,
      avoidFerry: false,
      avoidCountries: [],
      profile,
    },
    AbortSignal.timeout(5000),
  );

  const alt = result.alternatives[0]!;
  assert.equal(alt.tollEvents[0]?.country, 'TR');
  assert.equal(alt.segments[0]?.countryCode, 'TR');
  assert.equal(alt.segments[1]?.countryCode, 'TR');
  const summedDelay = alt.segments.reduce((sum, s) => sum + s.trafficDelayMinutesIncluded, 0);
  assert.equal(summedDelay, 20);
});

test('EmbeddedRouteTrafficProvider fails closed when absent and never double-counts when embedded', async () => {
  const provider = new EmbeddedRouteTrafficProvider();
  const baseSegment = {
    segmentId: 's1',
    countryCode: 'TR',
    roadClass: 'MOTORWAY' as const,
    distanceKm: 50,
    drivingMinutes: 40,
    entryAtUtc: '2026-12-21T08:00:00Z',
    localTimeZone: 'Europe/Istanbul',
    trafficDelayMinutesIncluded: 0,
  };

  const unavailable = await provider.getTrafficForSegments({
    nowUtc: '2026-12-21T08:00:00Z',
    segments: [{ ...baseSegment, trafficDelayIncludedInEta: false }],
  });
  assert.equal(unavailable.coverageStatus, 'UNAVAILABLE');
  assert.equal(unavailable.mode, 'UNAVAILABLE');
  assert.equal(unavailable.provenance.valueKind, 'MISSING');

  const full = await provider.getTrafficForSegments({
    nowUtc: '2026-12-21T08:00:00Z',
    segments: [{ ...baseSegment, trafficDelayIncludedInEta: true, trafficDelayMinutesIncluded: 8 }],
  });
  assert.equal(full.coverageStatus, 'FULL');
  assert.equal(full.mode, 'LIVE_AND_HISTORICAL');
  assert.equal(full.segmentResults[0]?.additionalDelayMinutes, 0);
});

test('Email providers support Resend/Webhook and fail closed when unconfigured', async () => {
  await assert.rejects(() => new UnconfiguredEmailProvider().send());

  const resend = new ResendEmailProvider({
    apiKey: 're_test',
    fromAddress: 'noreply@freightos.example',
    fetcher: (async () =>
      new Response(JSON.stringify({ id: 'msg_123' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as unknown as typeof fetch,
  });
  const res1 = await resend.send({
    to: 'ops@example.com',
    subject: 'Verify',
    text: 'link',
    kind: 'verify',
    idempotencyKey: 'k1',
  });
  assert.equal(res1.status, 'SENT');
  assert.equal(res1.messageId, 'msg_123');

  const webhook = new WebhookEmailProvider({
    webhookUrl: 'https://mail.example/send', signingKey: randomBytes(32).toString('hex'),
    fromAddress: 'noreply@freightos.example',
    fetcher: (async () =>
      new Response(JSON.stringify({ messageId: 'wh_456' }), {
        status: 202,
        headers: { 'Content-Type': 'application/json' },
      })) as unknown as typeof fetch,
  });
  const res2 = await webhook.send({ to: 'ops@example.com', subject: 'Reset', text: 'link', kind: 'reset' });
  assert.equal(res2.messageId, 'wh_456');
});

test('SMS providers support Netgsm/Twilio/Sandbox and fail closed when unconfigured', async () => {
  await assert.rejects(() => new UnconfiguredSmsProvider().send());

  const sandbox = await new SandboxSmsProvider().send({ to: '+905551112233', body: 'Test', idempotencyKey: 'id-1' });
  assert.equal(sandbox.status, 'SANDBOX_STORED');

  const netgsmOk = new NetgsmSmsProvider({
    usercode: 'u',
    password: 'p',
    msgheader: 'FREIGHTOS',
    fetcher: (async () =>
      new Response(JSON.stringify({ code: '00', jobid: 'ng_999' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as unknown as typeof fetch,
  });
  const res1 = await netgsmOk.send({ to: '+90 555 111 22 33', body: 'Yuk baglantisi' });
  assert.equal(res1.providerRef, 'ng_999');

  const netgsmRejected = new NetgsmSmsProvider({
    usercode: 'u',
    password: 'p',
    msgheader: 'FREIGHTOS',
    fetcher: (async () =>
      new Response(JSON.stringify({ code: '30' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as unknown as typeof fetch,
  });
  await assert.rejects(() => netgsmRejected.send({ to: '+905551112233', body: 'Test' }));

  const twilio = new TwilioSmsProvider({
    accountSid: 'AC123',
    authToken: 'tok',
    fromNumber: '+15005550006',
    fetcher: (async () =>
      new Response(JSON.stringify({ sid: 'SM123' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })) as unknown as typeof fetch,
  });
  const res2 = await twilio.send({ to: '+4915112345678', body: 'Link' });
  assert.equal(res2.providerRef, 'SM123');
});

test('readConfig blocks sandbox email/SMS in production and never turns missing unit costs into zero', () => {
  const baseProd = {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://user:pass@127.0.0.1:5432/db',
    WEB_ORIGINS: 'https://app.freightos.example',
  };
  assert.throws(() => readConfig({ ...baseProd, EMAIL_PROVIDER: 'LOCAL_MAILBOX' }));
  assert.throws(() => readConfig({ ...baseProd, SMS_PROVIDER: 'SANDBOX' }));

  const cfg = readConfig({
    ...baseProd,
    PROVIDER_UNIT_COST_CURRENCY: 'EUR',
    PROVIDER_UNIT_COST_ROUTING_MINOR: '5',
  });
  assert.deepEqual(resolveConfiguredUnitCost(cfg.providerUnitCosts, 'routing'), {
    rateMinor: 5,
    currency: 'EUR',
    configured: true,
  });
  assert.deepEqual(resolveConfiguredUnitCost(cfg.providerUnitCosts, 'sms'), {
    rateMinor: null,
    currency: null,
    configured: false,
  });
});
