import { rankReviewed, sameDeliveryEnd } from '../src/manifest-ranking';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  manifestProgress,
  jointInsertions,
  drawbarPayload,
  combinations,
  occupancy,
  optimise,
  type Job,
  type Capacity,
} from '@freightos/matching';
import {
  remainingScenario,
  costManifest,
  allocateCommon,
  allocatePlanCost,
  allocatePostedCosts,
  energyForLeg,
  sharedEconomics,
  type EnergyTerms,
} from '@freightos/cpie';
import { commercialScope } from '@freightos/routing';

const van: Capacity = {
  payloadKg: 1000,
  volumeM3: 10,
  pallets: 4,
  tareKg: 2000,
  grossKg: 3200,
  space: {
    source: 'fixture',
    body: 'PANEL',
    lengthMm: 3000,
    widthMm: 1500,
    heightMm: 2000,
    doorHeightMm: 1700,
    equipment: [],
  },
};
function job(id: string, weightKg: number, volumeM3: number): Job {
  return {
    id,
    title: id,
    from: id,
    to: id + '!',
    weightKg,
    volumeM3,
    pallets: null,
    mode: 'LTL',
    adr: false,
    temperatureC: null,
    pickup: [0, 10000000],
    delivery: [0, 20000000],
    currency: 'EUR',
    taxBasis: 'NET',
    price: '80',
    shipment: {
      shared: true,
      lines: [
        { kg: weightKg, quantity: 1, unit: 'CRATE', sizeMm: [1000, 1000, 1000], rotate: false, stackable: false },
      ],
      pickupMinutes: 1,
      deliveryMinutes: 1,
      handling: [],
      segregation: 'GENERAL',
    },
  };
}
const a = job('A', 600, 4),
  b = job('B', 400, 5);
test('planned tonne-km uses onboard work and holds costs when evidence is incomplete', () => {
  const order = ['PA', 'PB', 'DA', 'DB'];
  const legs = order.map((stop, i) => ({
    stop,
    payloadKg: [0, 600, 1000, 400][i],
    km: [999, 10, 10, 30][i],
    minutes: 20,
    provider: 'test',
    toll: null,
    snapshotId: null,
    geometry: [],
    fuelCost: null,
    status: 'VERIFIED_TRUCK_ROUTE',
  }));
  const run = () =>
    allocatePlanCost('10.01', [a, b], 'PLANNED_TONNE_KM', order, {
      source: 'LIVE_PROVIDER',
      blocked: false,
      legs,
    });
  assert.deepEqual(run(), { shares: { A: '4.29', B: '5.72' }, unallocated: '0.00' });
  legs[1].payloadKg = 0;
  assert.equal(run().unallocated, '10.01');
  legs[1].payloadKg = 600;
  legs[0].status = 'UNAVAILABLE';
  assert.equal(run().unallocated, '10.01');
  legs[0].status = 'VERIFIED_TRUCK_ROUTE';
  legs.forEach((l) => (l.km = 0));
  assert.equal(run().unallocated, '10.01');
});
test('joint insertion checks simultaneous capacity and fixed stops, and reports bounded work', () => {
  const x = job('X', 200, 1),
    y = job('Y', 200, 1),
    z = job('Z', 300, 1);
  const narrow = (j: Job): Job => ({ ...j, pickup: [0, 300000], delivery: [600000, 900000] });
  const opts = { fixed: ['PA', 'DA'] };
  const unit = { ...van, space: undefined };
  const result = jointInsertions(unit, [narrow(a)], [narrow(x), narrow(y), narrow(z)], opts);
  assert.equal(result.groups.length, 1);
  assert.deepEqual(result.groups[0].ids, ['X', 'Y']);
  assert.equal(result.groups[0].peakKg, 1000);
  assert.deepEqual(
    result.groups[0].order.filter((k) => k.endsWith('A')),
    opts.fixed,
  );
  assert.ok(jointInsertions(unit, [a], [x, y], { ...opts, deadlineReached: () => true }).partial);
});
test('reordering unloads heavy freight earlier, protects slots and respects a forced next delivery', () => {
  const opts = { slots: [100000, 200000], onboard: ['A', 'B'] };
  assert.deepEqual(optimise(van, [b, a], opts).best?.order, ['DA', 'DB']);
  assert.deepEqual(optimise(van, [b, a], { ...opts, firstStop: 'DB' }).best?.order, ['DB', 'DA']);
  assert.equal(optimise(van, [{ ...a, delivery: [200000, 300000] }, b], { ...opts, firstStop: 'DA' }).best, null);
});
test('event capacity, footprint, aperture and segregation', () => {
  assert.equal(occupancy(van, [a, b]).remainingKg, 0);
  assert.deepEqual(occupancy(van, [a, b]).hard, []);
  assert.ok(occupancy(van, [a, b, job('C', 100, 1)]).hard.includes('PAYLOAD'));
  assert.ok(occupancy(van, [a, job('C', 100, 7)]).hard.includes('VOLUME'));
  const c = job('C', 100, 1);
  c.shipment!.lines[0].sizeMm = [1000, 1000, 1800];
  c.shipment!.lines[0].quantity = 5;
  c.shipment!.segregation = 'FOOD';
  c.mode = 'FTL';
  assert.deepEqual(occupancy({ ...van, volumeM3: 15 }, [a, c]).hard.sort(), [
    'APERTURE',
    'EXCLUSIVE',
    'FLOOR',
    'SEGREGATION',
  ]);
  assert.ok(
    occupancy(van, [
      { ...a, temperatureC: 2 },
      { ...b, temperatureC: 10 },
    ]).hard.includes('TEMPERATURE'),
  );
  assert.ok(occupancy(van, [{ ...a, adr: null }]).review.includes('ADR_UNKNOWN'));
});
test('reuse, fixed order, next obligation and bounded deterministic search', () => {
  const c = job('C', 700, 6);
  const run = (order: string[]) => optimise(van, [a, c], { order });
  assert.ok(run(['PA', 'DA', 'PC', 'DC']).best);
  assert.equal(run(['PA', 'PC', 'DA', 'DC']).best, null);
  assert.equal(run(['DA', 'PA', 'PC', 'DC']).best, null);
  assert.ok(optimise(van, [a, c], { onboard: ['A'] }).best);
  assert.ok(optimise(van, [a], { nextJobAt: 5000 }).rejected.includes('NEXT_JOB'));
  assert.equal(optimise(van, [a, b], { limit: 1 }).partial, true);
  const search = () =>
    optimise(van, [a, b], {
      origin: 'Depot',
      fixed: ['PA', 'PB'],
      road: (x, y) => ({
        km: ['DepotA', 'AB', 'BA!', 'A!B!'].includes(x + y) ? 1 : 9,
        minutes: 1,
        toll: '0',
        source: 'TEST',
      }),
    });
  assert.equal(search().best?.km, 4);
  assert.deepEqual(search().best?.order, ['PA', 'PB', 'DA', 'DB']);
  assert.deepEqual(search(), search());
  assert.equal(optimise(van, [a, b]).best?.economics.profit, null);
  assert.deepEqual(combinations(van, []), []);
  assert.equal(combinations(van, [a, b], { onboard: ['B'] }).length, 1);
  const fixedJobs = Array.from({ length: 5 }, (_, i) => ({
    ...job(String(5 - i), 100, 1),
    from: 'Depot',
    pickup: [i * 3600000, i * 3600000] as [number, number],
    delivery: [(i + 5) * 3600000, (i + 5) * 3600000] as [number, number],
  }));
  assert.ok(optimise(van, fixedJobs, { limit: 1 }).rejected.includes('FLOOR'));
  const longVan = { ...van, space: { ...van.space!, lengthMm: 5000 } };
  assert.equal(optimise(longVan, fixedJobs, { limit: 1 }).best?.stops.length, 10);
  assert.equal(combinations(van, fixedJobs).length, 16);
});
test('bounded energy, explicit units and monetary reconciliation', () => {
  const terms: EnergyTerms = {
    day: '2026-12-12',
    unitPrice: '2',
    priceUnit: 'L',
    configuration: 'VAN',
    auxiliary: '0',
    curve: {
      basis: 'PAYLOAD_KG',
      configuration: 'VAN',
      energy: 'DIESEL',
      unit: 'L_100KM',
      includesAdBlue: false,
      includesIdle: false,
      includesAuxiliary: false,
      source: { label: 'test', evidence: 'C' },
      points: [
        { kg: '0', consumption: '10' },
        { kg: '1000', consumption: '12' },
      ],
    },
  };
  assert.equal(energyForLeg(terms, 0, 100)?.cost, '20');
  assert.equal(energyForLeg(terms, 500, 100)?.traction, '11');
  assert.equal(energyForLeg(terms, 1001, 100), null);
  const rates = {
    currency: 'EUR',
    taxBasis: 'NET',
    priceUnit: 'L',
    unitPrice: '2',
    auxiliaryPer100Km: '0',
    otherPerKm: '0.10',
    fixed: '5',
    service: '3',
    source: 'fixture',
  } as const;
  const legs = [0, 1000].map((payloadKg) => ({ payloadKg, km: 100, toll: '2', day: terms.day }));
  const priced = costManifest([a, b], rates, terms.curve, legs)!;
  assert.equal(priced.cost, '76.00'); // 44 energy + 20 distance + 4 tolls + 8 once
  assert.equal(priced.profit, '84.00');
  assert.equal(priced.estimate.emptyKm, 100);
  assert.equal(priced.estimate.profitPerDay, null);
  assert.equal(priced.estimate.utilisation, null);
  const scoped = costManifest([a, b], rates, terms.curve, legs, {
    durationMinutes: 720,
    payloadKg: 1000,
  })!.estimate;
  const verified = legs.map((l) => ({ ...l, minutes: 90, status: 'VERIFIED_TRUCK_ROUTE' }));
  const state = { next: 1, actualKg: 1000, interrupted: false, scheduleChanged: false };
  const pricing = { energy: priced.estimate.legs, otherPerKm: rates.otherPerKm };
  assert.deepEqual(remainingScenario(verified, state, pricing), { km: 100, minutes: 90, variable: '36.00' });
  assert.equal(remainingScenario(verified, { ...state, actualKg: 700 }, pricing), null);
  assert.equal(remainingScenario(verified, { ...state, interrupted: true }, pricing), null);
  assert.equal(remainingScenario(verified, { ...state, scheduleChanged: true }, pricing), null);
  assert.equal(remainingScenario(verified, state)?.variable, null);
  assert.equal(scoped.breakEven, '76.00');
  assert.equal(scoped.costPerTonne, '76.00');
  assert.equal(scoped.profitPerDay, '168.00');
  assert.equal(scoped.utilisation, '50.00');
  assert.equal(priced.estimate.shares.A, '45.60');
  assert.equal(costManifest([a, b], rates, terms.curve, [{ ...legs[0], toll: null }]), null);
  assert.equal(costManifest([a, b], { ...rates, taxBasis: 'GROSS' }, terms.curve, legs), null);
  terms.curve.energy = 'ELECTRIC';
  terms.curve.unit = 'KWH_100KM';
  terms.curve.points[0].consumption = '22';
  assert.equal(energyForLeg(terms, 0, 100), null);
  assert.equal(energyForLeg({ ...terms, priceUnit: 'KWH', efficiency: 1 }, 0, 100)?.traction, '22');
  assert.deepEqual(allocateCommon('10', { B: 1, A: 1, C: 1 }).shares, { A: '3.34', B: '3.33', C: '3.33' });
  assert.equal(sharedEconomics([a, b], ['12', '35.51']).profit, '112.49');
  assert.equal(sharedEconomics([a, { ...b, currency: 'TRY' }], ['10']).profit, null);
});
test('light commercial applicability remains conditional at boundaries', () => {
  const x = {
    country: 'DE',
    day: '2026-07-01',
    operation: 'INTERNATIONAL' as const,
    motorKg: 3500,
    combinationKg: 3500,
  };
  const scope = (country: string, changes: Partial<Parameters<typeof commercialScope>[0]> = {}) =>
    commercialScope({ ...x, country, ...changes });
  assert.equal(scope('PL', { combinationKg: 3501 }).toll, 'PL_ETOLL_REVIEW');
  assert.equal(scope('PL', { combinationKg: null }).toll, 'UNAVAILABLE');
  assert.equal(scope('BE').toll, 'BE_N1_BC_REVIEW');
  assert.equal(scope('NL', { motorKg: 7500, day: '2026-06-30' }).toll, 'UNAVAILABLE');
  assert.equal(scope('NL', { motorKg: 7500 }).toll, 'NL_N2_N3_REVIEW');
  assert.equal(scope('FR', { heightMm: 2000 }).toll, 'FR_1_REVIEW');
  assert.equal(scope('FR', { heightMm: 2001 }).toll, 'FR_2_REVIEW');
  assert.equal(scope('FR', { heightMm: 3000 }).toll, 'UNAVAILABLE');
  assert.equal(scope('FR', { heightMm: 3000, axles: 2 }).toll, 'FR_3_REVIEW');
  assert.equal(scope('FR', { motorKg: 7500, axles: 3 }).toll, 'FR_4_REVIEW');
  assert.equal(scope('FR', { motorKg: 7500, axles: 3 }).tariff, null);
  assert.equal(commercialScope(x).hours, 'EU_561_REVIEW');
  assert.equal(commercialScope({ ...x, day: '2026-06-30' }).hours, 'UNVERIFIED');
  assert.equal(commercialScope({ ...x, country: 'TR', axles: 2, wheelbaseMm: 3200 }).toll, 'KGM_2_REVIEW');
});

test('light trailer respects separate permitted tow mass, trailer payload and combined gross', () => {
  const base = {
    ...van.space!,
    couplingRef: 'PAIR',
    externalMm: [4000, 2000, 2000] as [number, number, number],
    axleLimitsKg: [1500, 1500],
  };
  const m = {
    maxGrossKg: 3500,
    maxCombinationKg: 3900,
    space: { ...base, operatingTareKg: 2300, maxTowKg: 1800 },
  };
  const t = { maxGrossKg: 1800, payloadKg: 1250, space: { ...base, operatingTareKg: 600 } };
  assert.equal(drawbarPayload(m, t), 1000);
  assert.equal(drawbarPayload(m, { ...t, maxGrossKg: 1801 }), null);
  assert.equal(drawbarPayload(m, { ...t, space: { ...t.space, couplingRef: 'OTHER' } }), null);
  assert.equal(drawbarPayload({ ...m, maxCombinationKg: null }, t), null);
});

test('direct expenses are removed before common allocation', () => {
  const costs = [
    { id: '1', amount: '12.00', bookingId: 'B' },
    { id: '2', amount: '50.00' },
  ];
  const result = allocatePostedCosts('62', costs, [a, b]);
  assert.deepEqual(result.shares, { A: '30.00', B: '32.00' });
  assert.equal(result.common, '50.00');
  assert.throws(() => allocatePostedCosts('74', [...costs, costs[0]], [a, b]));
  assert.throws(() => allocatePostedCosts('62', costs, [a]));
});
test('weighted rank normalizes direction and excludes missing weighted evidence', () => {
  const base = {
    profit: '100',
    distance: 60,
    emptyKm: 4,
    rejected: [],
    score: undefined as number | undefined,
    rank: undefined as number | undefined,
  };
  const rows = [
    { ...base, utilisation: '50' },
    { ...base, profit: '80', emptyKm: 0, utilisation: '80' },
    { ...base, profit: '200', utilisation: null },
  ];
  rankReviewed(rows, 'WEIGHTED', { profit: 2, emptyKm: 6, utilisation: 2, distance: 0, profitPerDay: 0 });
  assert.deepEqual(
    rows.map((r) => r.score),
    [80, 20, undefined],
  );
  assert.equal(rows[0].profit, '80');
  assert.equal(rows[2].rank, undefined);
});
test('comparison requires the same final booking and known objective values', () => {
  const first = ['PA', 'DA'];
  assert.equal(sameDeliveryEnd(first, ['PA', 'PB', 'DB', 'DA']), true);
  assert.equal(sameDeliveryEnd(first, ['PA', 'PB', 'DA', 'DB']), false);
  assert.equal(sameDeliveryEnd([], []), false);
  const base = { profit: '10', distance: 70, emptyKm: 10, rejected: [], rank: 9 as number | undefined };
  const rows = [
    { ...base, profitPerDay: '60', utilisation: '23' },
    { ...base, profitPerDay: '45', utilisation: '80' },
    { ...base, profitPerDay: null, utilisation: null },
    { ...base, differentEnd: true, profitPerDay: '90', utilisation: '99' },
  ];
  rankReviewed(rows, 'PROFIT_DAY');
  assert.deepEqual(
    rows.map((r) => r.rank),
    [1, 2, undefined, undefined],
  );
  assert.equal(rows[0].profitPerDay, '60');
  rankReviewed(rows, 'UTILISATION');
  assert.equal(rows[0].utilisation, '80');
});
test('reviewed scenarios rank by profit, deadhead or total road distance without rewarding missing costs', () => {
  for (const [objective, expected] of [
    ['PROFIT', '19.01'],
    ['EMPTY_KM', '11'],
    ['DISTANCE', '19.00'],
  ] as const) {
    const rows = [
      { profit: null, emptyKm: 0, distance: 2, rejected: [] },
      { profit: '30', emptyKm: 0, distance: 1, rejected: ['TIME'] },
      { profit: '19.00', emptyKm: 4, distance: 10, rejected: [] },
      { profit: '19.01', emptyKm: 5, distance: 20, rejected: [] },
      { profit: '11', emptyKm: 1, distance: 32, rejected: [] },
    ];
    rankReviewed(rows, objective);
    assert.equal(rows[0].profit, expected);
    assert.equal(rows[3].profit, null);
    assert.equal(rows[4].profit, '30');
  }
});

test('partial pickup, refusal and damaged delivery preserve per-line custody and mass', () => {
  const j = job('A', 600, 4);
  j.shipment!.lines = [
    { ...j.shipment!.lines[0], kg: 200, quantity: 2 },
    { ...j.shipment!.lines[0], kg: 100, quantity: 2 },
  ];
  const pickup = {
    stop: 'PA',
    quantities: [1, 2],
    outcome: 'PARTIAL',
    acknowledged: true,
    note: 'first pallet',
  } as const;
  const first = { ...pickup, quantities: [1, 2] };
  const replay = (events: Parameters<typeof manifestProgress>[2]) =>
    manifestProgress([j], ['PA', 'DA'], events, 1000);
  assert.equal(replay([first]).availableKg, 600);
  const loaded = [first, { ...first, quantities: [1, 0], outcome: 'OK' as const }];
  const refused = { ...first, stop: 'DA', quantities: [0, 0], outcome: 'REFUSED' as const };
  assert.equal(replay([...loaded, refused]).actualKg, 600);
  const damage = { ...refused, quantities: [1, 1], outcome: 'DAMAGED' as const, damaged: [0, 1] };
  assert.throws(() => replay([...loaded, { ...damage, damaged: [2, 0] }]));
  const current = replay([...loaded, refused, damage]);
  assert.equal(current.next, 1);
  assert.equal(current.availableKg, 700);
  assert.deepEqual(
    current.inventory[0].lines.map((l) => [l.onboard, l.delivered, l.deliveryDamage]),
    [
      [1, 1, 0],
      [1, 1, 1],
    ],
  );
  const done = replay([...loaded, refused, damage, { ...refused, quantities: [1, 1], outcome: 'OK' }]);
  assert.equal(done.actualKg, 0);
  assert.equal(done.next, 2);
  const missing = { ...refused, outcome: 'MISSING' as const, quantities: [1, 0] };
  const reported = replay([...loaded, missing]);
  assert.equal(reported.actualKg, 400);
  assert.deepEqual(
    reported.attempts.at(-1)?.lines.map((l) => l.missing),
    [1, 2],
  );
  const recovered = replay([...loaded, missing, { ...refused, quantities: [1, 2], outcome: 'OK' }]);
  assert.equal(recovered.actualKg, 0);
  assert.deepEqual(recovered.attempts.at(-2), reported.attempts.at(-1));
  assert.equal(done.attempts.at(-2)?.lines[1].damaged, 1);
  assert.equal(done.attempts[2].lines[1].missing, 0);
});

test('floor bounds distinguish pair impossibility, rotation, and inconclusive shelf searches', () => {
  const load = job('R', 200, 2);
  const line = load.shipment!.lines[0];
  line.quantity = 2;
  line.kg = 100;
  line.sizeMm = [1600, 800, 500];
  assert.equal(occupancy(van, [load]).nonStackableM2, 2.56);
  assert.ok(occupancy(van, [load]).hard.includes('FLOOR'));
  line.sizeMm = [1450, 900, 500];
  line.quantity = 3;
  assert.ok(occupancy(van, [load]).review.includes('LAYOUT_UNRESOLVED'));
  assert.deepEqual(occupancy(van, [load]).hard, []);
  line.rotate = true;
  const placed = occupancy(van, [load]);
  assert.deepEqual(placed.layout, { conflict: false, rows: 3, freeLengthMm: 300 });
  assert.ok(placed.review.includes('PLACEMENT'));
  line.quantity = 49;
  line.sizeMm = [50, 50, 50];
  assert.equal(occupancy(van, [load]).layout, null);
});
