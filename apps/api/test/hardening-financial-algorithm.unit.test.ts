import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  allocateCommon,
  calculateTrip,
  CalculationError,
  decimal,
  evaluateSavingsRadar,
  money,
  rankDeterministicActions,
  reconcileCustomerProfitability,
  syntheticP02,
} from '@freightos/cpie';
import { evaluateEconomics, evaluateReturnLoadEconomics } from '@freightos/matching';
import { compareRouteEconomics, splitTurkishTollVat } from '@freightos/routing';
import {
  computeInvoicePaymentStatus,
  validateInvoiceAllocations,
  validateInvoiceTotals,
} from '@freightos/documents';
import type { CostInput, Exchange } from '@freightos/contracts';
import { computeRealizedFxDifference, FinanceFxResolver } from '../src/finance-fx';
import { computeCorrectedInvoiceBalance } from '../src/finance-evidence-rules';

const d = (v: string | number) => decimal(v);
const m = (v: ReturnType<typeof decimal>) => money(v);

const SRC_A = { label: 'Verified fixture', evidence: 'A' as const, validOn: '2026-01-01', expiresOn: '2027-12-31' };
const SRC_EXPIRED = { label: 'Expired 2026 source', evidence: 'A' as const, validOn: '2026-01-01', expiresOn: '2026-12-31' };
const SRC_U = { label: 'Unknown source', evidence: 'U' as const };

function makeBaseVehicle(overrides: Record<string, unknown> = {}) {
  return {
    id: '50000000-0000-4000-8000-000000000001',
    organizationId: '10000000-0000-4000-8000-000000000001',
    plate: '34ZVK001',
    plateCountry: 'TR',
    type: 'TRACTOR' as const,
    bodyType: 'CURTAINSIDER' as const,
    payloadKg: 24000,
    status: 'AVAILABLE' as const,
    archivedAt: null,
    adrCertified: false,
    temperatureControlled: false,
    lastKnownCity: 'Istanbul',
    lastKnownCountry: 'TR',
    ...overrides,
  };
}

function makeBaseTrailer() {
  return {
    ...makeBaseVehicle({
      id: '50000000-0000-4000-8000-000000000002',
      plate: '34ZVK002',
      type: 'TRAILER' as const,
      payloadKg: 24000,
    }),
  };
}

function makeBaseListing(overrides: Record<string, unknown> = {}) {
  return {
    id: '40000000-0000-4000-8000-000000000001',
    organizationId: '20000000-0000-4000-8000-000000000001',
    recipientId: null,
    owner: 'Test Shipper',
    version: 1,
    status: 'OPEN' as const,
    publishedAt: '2026-12-20T08:00:00.000Z',
    saved: false,
    terms: {
      title: 'Istanbul -> Ankara FTL',
      originCity: 'Istanbul',
      originCountry: 'TR',
      destinationCity: 'Ankara',
      destinationCountry: 'TR',
      pickup: { start: '2027-01-02T08:00:00.000Z', end: '2027-01-02T12:00:00.000Z' },
      delivery: { start: '2027-01-02T18:00:00.000Z', end: '2027-01-03T12:00:00.000Z' },
      deadline: '2027-01-02T06:00:00.000Z',
      weightKg: 15000,
      currency: 'EUR' as const,
      price: '1000.00',
      taxBasis: 'NET' as const,
      adr: false,
      temperatureControlled: false,
      vehicleType: 'TRACTOR' as const,
    },
    ...overrides,
  };
}

function fullLines(dayKm = '500'): CostInput[] {
  return [
    { category: 'ADBLUE', status: 'ESTIMATED', quantity: '10', unit: 'L', unitPrice: '0.60', currency: 'EUR', source: SRC_A },
    { category: 'TOLL', status: 'ESTIMATED', quantity: dayKm, unit: 'km', unitPrice: '0.15', currency: 'EUR', source: SRC_A },
    { category: 'DRIVER', status: 'ESTIMATED', quantity: '1', unit: 'day', unitPrice: '120.00', currency: 'EUR', source: SRC_A },
    { category: 'MAINT', status: 'ESTIMATED', quantity: dayKm, unit: 'km', unitPrice: '0.08', currency: 'EUR', source: SRC_A },
    { category: 'TYRE', status: 'ESTIMATED', quantity: dayKm, unit: 'km', unitPrice: '0.04', currency: 'EUR', source: SRC_A },
    { category: 'OFFICE', status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: '50.00', currency: 'EUR', source: SRC_A },
  ];
}

describe('WP2 · Financial & Algorithmic Integrity (Golden Cases & Properties)', () => {
  it('golden case: independent Decimal calculation matches calculateTrip exactly', () => {
    const result = calculateTrip({
      currency: 'EUR',
      date: '2027-01-01',
      revenue: '1250.00',
      loadedKm: '400',
      emptyKm: '100',
      payloadKg: '15000',
      driveHours: '7',
      waitHours: '1',
      vehicleDays: '1',
      configuration: 'TRACTOR_TRAILER',
      curve: syntheticP02,
      fuelPrice: '1.60',
      fuelPriceCurrency: 'EUR',
      fuelSource: SRC_A,
      commission: '0.05',
      commissionSource: SRC_A,
      targetMargin: '0.20',
      lines: fullLines('500'),
      exchange: [],
      tollIncludesCrossings: false,
    });

    // syntheticP02: 0kg=21, 15000kg=28.2 L/100km
    const fuelL = d(400).mul('28.2').div(100).add(d(100).mul('21').div(100));
    const fuelCost = fuelL.mul('1.60').toDecimalPlaces(2);
    const adBlue = d(10).mul('0.60').toDecimalPlaces(2);
    const toll = d(500).mul('0.15').toDecimalPlaces(2);
    const driver = d(120);
    const maint = d(500).mul('0.08').toDecimalPlaces(2);
    const tyre = d(500).mul('0.04').toDecimalPlaces(2);
    const office = d(50);
    const commission = d('1250.00').mul('0.05').toDecimalPlaces(2);
    const nonComm = fuelCost.add(adBlue).add(toll).add(driver).add(maint).add(tyre).add(office);
    const total = nonComm.add(commission);
    const profit = d('1250.00').sub(total);
    const expectedBreakEven = nonComm.div(d(1).sub('0.05'));
    const expectedTargetRev = nonComm.div(d(1).sub('0.05').sub('0.20'));

    assert.equal(result.coverage, 'FULL');
    assert.equal(result.fuelLitres, fuelL.toFixed(6));
    assert.equal(result.totalCost, m(total));
    assert.equal(result.profit, m(profit));
    assert.equal(result.commission, m(commission));
    assert.equal(result.breakEven, m(expectedBreakEven));
    assert.equal(result.targetRevenue, m(expectedTargetRev));
    assert.equal(result.contribution, m(profit.add(office)));
  });

  it('negative margin is preserved honestly and flagged BELOW_TARGET / QUOTE_BELOW_TARGET', () => {
    const result = calculateTrip({
      currency: 'EUR',
      date: '2027-01-01',
      revenue: '200.00',
      loadedKm: '400',
      emptyKm: '100',
      payloadKg: '20000',
      driveHours: '7',
      waitHours: '1',
      vehicleDays: '1',
      configuration: 'TRACTOR_TRAILER',
      curve: syntheticP02,
      fuelPrice: '1.80',
      fuelPriceCurrency: 'EUR',
      fuelSource: SRC_A,
      commission: '0.05',
      commissionSource: SRC_A,
      targetMargin: '0.15',
      lines: fullLines('500'),
      exchange: [],
      tollIncludesCrossings: false,
    });
    assert.ok(d(result.profit!).lt(0), 'profit must be negative');
    assert.ok(d(result.margin!).lt(0), 'margin must be negative');
    assert.ok(result.explanations.includes('BELOW_TARGET'));
    assert.ok(result.explanations.includes('QUOTE_BELOW_TARGET'));
  });

  it('blocks double-counting combinations in CPIE', () => {
    const baseInput = {
      currency: 'EUR' as const,
      date: '2027-01-01',
      revenue: '1500.00',
      loadedKm: '400',
      emptyKm: '50',
      payloadKg: '10000',
      driveHours: '6',
      waitHours: '1',
      vehicleDays: '1',
      configuration: 'TRACTOR_TRAILER' as const,
      exchange: [] as Exchange[],
      tollIncludesCrossings: true,
    };

    assert.throws(
      () =>
        calculateTrip({
          ...baseInput,
          lines: [
            { category: 'TRACTOR_DEPRECIATION', status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: '100', currency: 'EUR', source: SRC_A },
            { category: 'TRACTOR_LEASE', status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: '100', currency: 'EUR', source: SRC_A },
          ],
        }),
      (err: unknown) => err instanceof CalculationError && err.code === 'DUPLICATE_COST',
    );

    assert.throws(
      () =>
        calculateTrip({
          ...baseInput,
          lines: [
            { category: 'TOLL', status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: '100', currency: 'EUR', source: SRC_A },
            { category: 'BRIDGE_TUNNEL', status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: '50', currency: 'EUR', source: SRC_A },
          ],
        }),
      (err: unknown) => err instanceof CalculationError && err.code === 'DUPLICATE_COST',
    );
  });

  it('H-01: refuses to reuse existingEstimate across mismatched currencies', () => {
    const res = evaluateEconomics({
      listing: makeBaseListing() as never,
      vehicle: makeBaseVehicle() as never,
      trailer: makeBaseTrailer() as never,
      location: {
        source: 'USER_PROVIDED',
        distanceKind: 'USER_PROVIDED',
        emptyKm: 50,
        emptyKmExplicitZero: false,
        vehicleCity: 'Istanbul',
        vehicleCountry: 'TR',
        listingOriginCity: 'Istanbul',
        listingOriginCountry: 'TR',
        score0To1: 0.9,
        warning: null,
      } as never,
      options: {
        nowIso: '2027-01-01T08:00:00.000Z',
        organizationId: '10000000-0000-4000-8000-000000000001',
        manualLoadedKm: '450',
        manualEmptyKm: '50',
        finance: {
          currency: 'TRY',
          date: '2027-01-01',
          exchange: [],
          existingEstimate: {
            id: '90000000-0000-4000-8000-000000000001',
            listingVersion: 1,
            vehicleId: '50000000-0000-4000-8000-000000000001',
            trailerId: '50000000-0000-4000-8000-000000000002',
            currency: 'EUR',
            profit: '300.00',
            totalCost: '700.00',
            margin: '0.300000',
            profitPerDay: '300.00',
            coverage: 'FULL',
            evidence: 'A',
            fresh: true,
          },
        },
      },
    });
    assert.equal(res.comparable, false);
    assert.equal(res.estimateId, null);
    assert.ok(res.missingCategories.includes('FX_MISSING'));
  });

  it('H-02 & H-03: return load rejects missing baseline emptyKm and scales AdBlue strictly from declared baseline intensity', () => {
    const baseOpts = {
      nowIso: '2027-01-01T08:00:00.000Z',
      organizationId: '10000000-0000-4000-8000-000000000001',
      manualLoadedKm: '450',
      manualEmptyKm: '20',
      returnPostEmptyKm: '10',
      baselineLoadedKm: '450',
      baselineEmptyReturnKm: '450',
      baselinePayloadKg: 15000,
      baselineTrip: {
        id: '70000000-0000-4000-8000-000000000001',
        originCity: 'Istanbul',
        originCountry: 'TR',
        destinationCity: 'Ankara',
        destinationCountry: 'TR',
        plannedPickup: '2027-01-01T08:00:00.000Z',
        plannedDelivery: '2027-01-01T18:00:00.000Z',
        revenue: '1200.00',
        currency: 'EUR' as const,
        payloadKg: 15000,
        loadedKm: '450',
        // emptyKm intentionally omitted!
        emptyReturnKm: '450',
        driveHours: '7',
        waitHours: '1',
        vehicleDays: '1',
      },
      finance: {
        currency: 'EUR' as const,
        date: '2027-01-01',
        curve: syntheticP02,
        fuelPrice: '1.50',
        fuelPriceCurrency: 'EUR' as const,
        fuelSource: SRC_A,
        commission: '0.05',
        commissionSource: SRC_A,
        targetMargin: '0.15',
        lines: fullLines('450'),
        exchange: [],
      },
    };
    const missingEmpty = evaluateReturnLoadEconomics({
      listing: makeBaseListing() as never,
      vehicle: makeBaseVehicle() as never,
      trailer: makeBaseTrailer() as never,
      location: { source: 'USER_PROVIDED', distanceKind: 'USER_PROVIDED', emptyKm: 20, emptyKmExplicitZero: false, vehicleCity: 'Ankara', vehicleCountry: 'TR', listingOriginCity: 'Ankara', listingOriginCountry: 'TR', score0To1: 0.9, warning: null } as never,
      options: baseOpts as never,
    });
    assert.equal(missingEmpty.comparable, false);
    assert.ok(missingEmpty.missingReasons.includes('BASELINE_EMPTY_DISTANCE_MISSING'));

    // With explicit baselineEmptyKm = 0 and declared AdBlue = 9 L on 450 km (0.02 L/km),
    // return leg of 900 km scales to exactly 18.00 L (NOT 900 * 0.015 = 13.50 L!).
    const explicitZero = evaluateReturnLoadEconomics({
      listing: makeBaseListing() as never,
      vehicle: makeBaseVehicle() as never,
      trailer: makeBaseTrailer() as never,
      location: { source: 'USER_PROVIDED', distanceKind: 'USER_PROVIDED', emptyKm: 0, emptyKmExplicitZero: true, vehicleCity: 'Ankara', vehicleCountry: 'TR', listingOriginCity: 'Ankara', listingOriginCountry: 'TR', score0To1: 1, warning: null } as never,
      options: {
        ...baseOpts,
        baselineEmptyKm: '0',
        manualLoadedKm: '900',
        manualEmptyKm: '0',
        returnPostEmptyKm: '0',
        baselineEmptyReturnKm: '450',
        finance: {
          ...baseOpts.finance,
          lines: [
            { category: 'ADBLUE', status: 'ESTIMATED', quantity: '9', unit: 'L', unitPrice: '1.00', currency: 'EUR', source: SRC_A },
            ...fullLines('450').slice(1),
          ],
        },
      } as never,
    });
    assert.equal(explicitZero.comparable, true);
    assert.equal(explicitZero.doubleCountingChecked, true);
    // Outbound AdBlue=9.00, emptyReturn(450km)=9.00, returnLoaded(900km)=18.00 => AdBlue delta = +9.00 EUR
    const retWithZeroAdBlue = evaluateReturnLoadEconomics({
      listing: makeBaseListing() as never,
      vehicle: makeBaseVehicle() as never,
      trailer: makeBaseTrailer() as never,
      location: { source: 'USER_PROVIDED', distanceKind: 'USER_PROVIDED', emptyKm: 0, emptyKmExplicitZero: true, vehicleCity: 'Ankara', vehicleCountry: 'TR', listingOriginCity: 'Ankara', listingOriginCountry: 'TR', score0To1: 1, warning: null } as never,
      options: {
        ...baseOpts,
        baselineEmptyKm: '0',
        manualLoadedKm: '900',
        manualEmptyKm: '0',
        returnPostEmptyKm: '0',
        baselineEmptyReturnKm: '450',
        finance: {
          ...baseOpts.finance,
          lines: [
            { category: 'ADBLUE', status: 'ESTIMATED', quantity: '0', unit: 'L', unitPrice: '1.00', currency: 'EUR', source: SRC_A },
            ...fullLines('450').slice(1),
          ],
        },
      } as never,
    });
    const adBlueDelta = d(explicitZero.incrementalCost!).sub(d(retWithZeroAdBlue.incrementalCost!));
    assert.equal(m(adBlueDelta), '9.00', 'AdBlue must scale strictly from caller baseline intensity (0.02 L/km), not 0.015 L/km');
  });

  it('H-04 & H-05: expired, U-evidence, and non-positive FX rates are rejected in both ranking and FinanceFxResolver', () => {
    const expiredRate: Exchange = { from: 'EUR', to: 'TRY', rate: '40.0', date: '2027-01-01', source: SRC_EXPIRED, kind: 'MANUAL' };
    const zeroRate: Exchange = { from: 'USD', to: 'TRY', rate: '0', date: '2027-01-01', source: SRC_A, kind: 'MANUAL' };
    const uRate: Exchange = { from: 'GBP', to: 'TRY', rate: '50', date: '2027-01-01', source: SRC_U, kind: 'MANUAL' };

    const ranked = rankDeterministicActions(
      [
        { id: 'a1', category: 'RETURN_LOAD_OPPORTUNITY', reasonCode: 'R1', evidenceSummary: 'e1', estimatedMonthlyImpact: '100', currency: 'EUR', confidence: 'HIGH' },
        { id: 'a2', category: 'EXPENSIVE_ROUTE', reasonCode: 'R2', evidenceSummary: 'e2', estimatedMonthlyImpact: '200', currency: 'USD', confidence: 'HIGH' },
        { id: 'a3', category: 'EXCESSIVE_EMPTY_KM', reasonCode: 'R3', evidenceSummary: 'e3', estimatedMonthlyImpact: '50', currency: 'TRY', confidence: 'HIGH' },
      ],
      { targetCurrency: 'TRY', day: '2027-01-01', exchange: [expiredRate, zeroRate, uRate] },
    );
    assert.ok(!Array.isArray(ranked));
    assert.equal(ranked.ranked.length, 1);
    assert.equal(ranked.ranked[0].id, 'a3');
    assert.equal(ranked.unrankedMissingFx.length, 2);

    const resolver = new FinanceFxResolver([]);
    assert.equal(resolver.convert('100', 'EUR', 'TRY', '2027-01-01', [expiredRate]), null);
    assert.equal(resolver.convert('100', 'USD', 'TRY', '2027-01-01', [zeroRate]), null);
    assert.equal(resolver.convert('100', 'GBP', 'TRY', '2027-01-01', [uRate]), null);
    assert.equal(computeRealizedFxDifference({
      invoiceCurrency: 'TRY',
      bookedCurrency: 'EUR',
      bookedFxRate: '38.00',
      paymentCurrency: 'EUR',
      paymentAmount: '100.00',
      paymentFxRate: '39.50',
    }), '150.00');
  });

  it('H-06: route economics refuses to promote UNKNOWN tollTaxBasis to FULL verified cost', () => {
    const res = compareRouteEconomics({
      rankingMode: 'COST',
      effectiveDateIso: '2026-12-15',
      redactFinancials: false,
      alternatives: [
        {
          alternativeId: 'alt-unknown-tax',
          label: 'Unknown tax basis toll',
          isTollFree: false,
          tollFreeEvidence: 'HAS_TOLL_EVENTS',
          hasFerry: false,
          objectivesMatched: [],
          actualDistanceKm: 450,
          emptyKm: 0,
          loadedKm: 450,
          drivingMinutes: 300,
          trafficDelayMinutes: 0,
          waitMinutes: 0,
          restAndBreakMinutes: 0,
          detourMinutes: 0,
          fuelCostTry: '5000.00',
          tollCostTry: '1200.00',
          tollTaxBasis: 'UNKNOWN',
          vatRate: '0.20',
          tollTariffValidity: 'VALID',
          tollOsmGapCount: 0,
          ferryCostTry: null,
          driverCostTry: '2000.00',
          vehicleOperatingCostTry: '1500.00',
          restIncrementalCostTry: '0.00',
          baseIncludesRestTime: true,
          fuelDetourMinutes: 0,
          fuelDetourCostTry: null,
          baseIncludesFuelDetour: false,
          parkingFeeStatus: 'KNOWN',
          revenueTry: '12000.00',
          tariffVersion: 'KGM_2026_01',
          dataSourceKind: 'LIVE_PROVIDER',
          multiStop: false,
          legCount: 1,
        },
      ],
    }, { trustedProvenanceByAltId: new Set(['alt-unknown-tax']) });
    assert.equal(res.rows[0].costs.economicScope, 'PARTIAL');
    assert.equal(res.rows[0].costs.verifiedTotalCostTry, null);
    assert.ok(res.rows[0].costs.unknownComponents.includes('TOLL_TAX_BASIS_UNKNOWN'));
  });

  it('VAT split preserves net + vat === gross across inclusive and exclusive bases', () => {
    for (const raw of ['0.00', '100.00', '123.45', '999.99', '1450.33', '12345.67']) {
      const inc = splitTurkishTollVat(raw, 'KDV_INCLUSIVE', '0.20');
      assert.equal(m(d(inc.netExVatTry!).add(inc.vatTry!)), inc.grossTry);
      const exc = splitTurkishTollVat(raw, 'KDV_EXCLUSIVE', '0.20');
      assert.equal(m(d(exc.netExVatTry!).add(exc.vatTry!)), exc.grossTry);
    }
    const unk = splitTurkishTollVat('100.00', 'UNKNOWN', '0.20');
    assert.equal(unk.netExVatTry, null);
    assert.equal(unk.vatTry, null);
  });

  it('property test: allocateCommon preserves exact cent totals across 100 seeded scenarios', () => {
    let seed = 42;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x1_0000_0000;
    };
    for (let i = 0; i < 100; i++) {
      const count = 1 + Math.floor(rand() * 8);
      const weights: Record<string, number> = {};
      for (let j = 0; j < count; j++) {
        weights[`j${j}`] = Math.floor(rand() * 25000) + 1;
      }
      const total = (Math.floor(rand() * 500000) / 100).toFixed(2);
      const res = allocateCommon(total, weights);
      const sum = Object.values(res.shares).reduce((acc, v) => acc.add(v), d(0)).add(res.unallocated);
      assert.equal(m(sum), total, `iteration ${i}: cent conservation violated`);
    }
  });

  it('property test: calculateTrip identities hold across 50 seeded scenarios', () => {
    let seed = 1337;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x1_0000_0000;
    };
    for (let i = 0; i < 50; i++) {
      const revenue = (200 + Math.floor(rand() * 500000) / 100).toFixed(2);
      const loadedKm = String(10 + Math.floor(rand() * 2500));
      const emptyKm = String(Math.floor(rand() * 400));
      const payloadKg = String(Math.floor(rand() * 24000));
      const fuelPrice = (1 + rand() * 1.5).toFixed(2);
      const comm = (rand() * 0.15).toFixed(4);
      const target = (rand() * 0.25).toFixed(4);
      const res = calculateTrip({
        currency: 'EUR',
        date: '2027-01-01',
        revenue,
        loadedKm,
        emptyKm,
        payloadKg,
        driveHours: '10',
        waitHours: '2',
        vehicleDays: '2',
        configuration: 'TRACTOR_TRAILER',
        curve: syntheticP02,
        fuelPrice,
        fuelPriceCurrency: 'EUR',
        fuelSource: SRC_A,
        commission: comm,
        commissionSource: SRC_A,
        targetMargin: target,
        lines: fullLines(String(Number(loadedKm) + Number(emptyKm))),
        exchange: [],
        tollIncludesCrossings: false,
      });
      assert.equal(res.coverage, 'FULL');
      assert.equal(res.knownCost, res.totalCost);
      assert.equal(res.profit, m(d(revenue).sub(res.totalCost!)));
      assert.equal(res.contribution, m(d(res.profit!).add('50.00')));
      assert.equal(res.margin, d(res.profit!).div(revenue).toFixed(6));
    }
  });

  it('invoice totals, allocations, refunds/credit notes, savings radar, and customer reconciliation hold invariants', () => {
    assert.equal(validateInvoiceTotals({ netAmount: '1000.00', taxAmount: '200.00', grossAmount: '1200.00' }).valid, true);
    assert.equal(validateInvoiceTotals({ netAmount: '1000.00', taxAmount: '200.00', grossAmount: '1199.99' }).valid, false);
    assert.equal(validateInvoiceAllocations({
      invoiceNet: '1000.00',
      invoiceTax: '200.00',
      invoiceGross: '1200.00',
      existingAllocations: [{ tripId: 't1', category: 'FREIGHT', allocatedNetAmount: '600.00', allocatedTaxAmount: '120.00', allocatedGrossAmount: '720.00' }],
      newAllocations: [{ tripId: 't2', category: 'FREIGHT', allocatedNetAmount: '400.01', allocatedTaxAmount: '80.00', allocatedGrossAmount: '480.01' }],
    }).valid, false);

    assert.equal(computeInvoicePaymentStatus({ grossAmount: '1200.00', paidAmount: '450.00', dueDate: '2026-12-31', todayUtc: '2027-01-01' }), 'OVERDUE');
    assert.equal(computeInvoicePaymentStatus({ grossAmount: '1200.00', paidAmount: '1200.00', dueDate: '2026-12-31', todayUtc: '2027-01-01' }), 'PAID');

    const bal = computeCorrectedInvoiceBalance(
      { id: 'inv-1', status: 'ACTIVE', direction: 'PAYABLE', currency: 'TRY', grossAmount: '1200.00', paidAmount: '450.00', isCreditNote: false },
      [{ originalInvoiceId: 'inv-1', status: 'ACTIVE', direction: 'PAYABLE', currency: 'TRY', grossAmount: '200.00', isCreditNote: true }],
    );
    assert.equal(m(bal.effectiveGross), '1000.00');
    assert.equal(m(bal.outstanding), '550.00');

    const radar = evaluateSavingsRadar([
      { savingsEventKey: 'k1', kind: 'REALIZED', amount: '500.00' }, // missing server evidence -> downgraded
      { savingsEventKey: 'k2', kind: 'REALIZED', amount: '300.00', serverBaselineSnapshotId: 's1', completedTripActualId: 'a1', ledgerReconciled: true },
      { savingsEventKey: 'k2', kind: 'REALIZED', amount: '300.00', serverBaselineSnapshotId: 's1', completedTripActualId: 'a1', ledgerReconciled: true }, // duplicate
      { savingsEventKey: 'k2', kind: 'REALIZED', amount: '999.00', serverBaselineSnapshotId: 's1', completedTripActualId: 'a1', ledgerReconciled: true }, // conflict
    ]);
    assert.equal(radar.realized, '300.00');
    assert.equal(radar.hypothetical, '500.00');
    assert.equal(radar.duplicatesSkipped, 1);
    assert.equal(radar.downgradedToHypothetical, 1);
    assert.equal(radar.conflicts.length, 1);

    const rec = reconcileCustomerProfitability({
      rows: [
        { customerId: 'c1', revenue: '1000', unpaidReceivables: '200', fuelCost: '300', tollCost: '100', driverCost: '150', maintenanceCost: '50', waitingCost: '20', fixedAllocatedCost: '80', emptyKm: 40, incidentExposure: '0', incidentDenominatorTrips: 1 },
      ],
      canonicalLedgerTotalRevenue: '1000.00',
      canonicalLedgerTotalCost: '700.00',
    });
    assert.equal(rec.reconciliation.reconciled, true);
    assert.equal(rec.totals.operatingProfit, '300.00');
  });
});
