import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculateTrip, syntheticP02 } from '../../packages/cpie/dist/index.js';
import type { CostInput } from '@freightos/contracts';

const source = { label: 'regression-test', evidence: 'C' as const };
const lines = (entries: readonly [CostInput['category'], string][]) =>
  entries.map(([category, unitPrice]) => ({
    category,
    unitPrice,
    currency: 'EUR' as const,
    quantity: '1',
    unit: 'trip',
    source,
    status: 'ESTIMATED' as const,
  }));

const p02Input = (revenue = '3000') => ({
  date: '2027-03-01',
  currency: 'EUR' as const,
  configuration: 'TRACTOR_TRAILER' as const,
  revenue,
  loadedKm: '1800',
  emptyKm: '400',
  payloadKg: '20000',
  driveHours: '28',
  waitHours: '4',
  vehicleDays: '4',
  curve: syntheticP02,
  fuelPrice: '1.50',
  fuelSource: source,
  commission: '0.05',
  commissionSource: source,
  targetMargin: '0.15',
  exchange: [],
  tollIncludesCrossings: false,
  adBlue: { ratio: '0.053', price: '0.59445', currency: 'EUR' as const, source },
  lines: lines([
    ['TOLL', '310'], ['BRIDGE_TUNNEL', '50'], ['DRIVER', '390'], ['ALLOWANCE', '160'],
    ['MAINT', '154'], ['TYRE', '66'], ['TRACTOR_DEPRECIATION', '190'], ['TRAILER_DEPRECIATION', '60'],
    ['INSURANCE', '90'], ['OFFICE', '100'], ['PARK', '25'], ['CUSTOMS', '35'],
  ]),
});

test('P2 · CPIE P02 referans senaryosu bilinen kesin toplamlarla birebir eşleşir', () => {
  const result = calculateTrip(p02Input('3000'));
  assert.equal(result.evidence, 'C');
  assert.equal(result.totalCost, '2752.20');
  assert.equal(result.profit, '247.80');
  assert.equal(result.explanations.includes('INCOMPLETE'), false);
});

test('P4 · CPIE eksik geçiş maliyeti (TOLL) durumunda net kâr üretmez ve INCOMPLETE işaretler', () => {
  const base = p02Input('3000');
  const result = calculateTrip({
    ...base,
    lines: base.lines.filter(row => row.category !== 'TOLL'),
  });
  assert.equal(result.totalCost, null);
  assert.equal(result.profit, null);
  assert.equal(result.explanations.includes('INCOMPLETE'), true);
});

test('P7 · CPIE zararlı navlun senaryosu (2350 EUR) negatif net kâr üretir', () => {
  const result = calculateTrip(p02Input('2350'));
  assert.notEqual(result.profit, null);
  assert.ok(Number(result.profit) < 0, `Zarar senaryosunda negatif kâr bekleniyordu: ${result.profit}`);
  assert.equal(result.explanations.includes('INCOMPLETE'), false);
});

test('P5 · CPIE panelvan (VAN) senaryosu pozitif ve sonlu decimal sonuç verir', () => {
  const result = calculateTrip({
    date: '2027-03-01',
    currency: 'EUR',
    configuration: 'VAN',
    revenue: '340',
    loadedKm: '260',
    emptyKm: '60',
    payloadKg: '1200',
    driveHours: '3.5',
    waitHours: '0.5',
    vehicleDays: '0.5',
    curve: {
      energy: 'DIESEL',
      unit: 'L_100KM',
      configuration: 'VAN',
      basis: 'PAYLOAD_KG',
      includesAdBlue: false,
      includesIdle: false,
      includesAuxiliary: false,
      source,
      points: [
        { kg: '0', consumption: '8.4' },
        { kg: '500', consumption: '9.4' },
        { kg: '1000', consumption: '10.6' },
        { kg: '1500', consumption: '11.9' },
      ],
    },
    fuelPrice: '1.50',
    fuelSource: source,
    commission: '0.02',
    commissionSource: source,
    targetMargin: '0.18',
    exchange: [],
    tollIncludesCrossings: false,
    adBlue: { ratio: '0.03', price: '0.60', currency: 'EUR', source },
    lines: lines([
      ['TOLL', '14'], ['DRIVER', '68'], ['ALLOWANCE', '12'], ['MAINT', '22'],
      ['TYRE', '8'], ['TRACTOR_DEPRECIATION', '24'], ['INSURANCE', '10'], ['OFFICE', '12'],
    ]),
  });

  assert.notEqual(result.totalCost, null);
  assert.notEqual(result.profit, null);
  assert.equal(Number.isFinite(Number(result.totalCost)), true);
  assert.equal(result.explanations.includes('INCOMPLETE'), false);
});

test('P1/P3/P6/P8 · Kısa mesafe, uluslararası, çoklu durak ve tekrarlayan hat tam maliyet verir', () => {
  const scenarios = [
    {
      name: 'P1-domestic-short',
      revenue: '480', loadedKm: '155', emptyKm: '45', payloadKg: '14500', driveHours: '3', waitHours: '1.5', vehicleDays: '0.5',
      fuelPrice: '1.52', commission: '0.03', targetMargin: '0.15',
      costs: [['TOLL','42'],['BRIDGE_TUNNEL','18'],['DRIVER','75'],['ALLOWANCE','20'],['MAINT','18'],['TYRE','9'],['TRACTOR_DEPRECIATION','28'],['TRAILER_DEPRECIATION','10'],['INSURANCE','12'],['OFFICE','14']] as const,
    },
    {
      name: 'P3-international',
      revenue: '4650', loadedKm: '1920', emptyKm: '180', payloadKg: '18800', driveHours: '29', waitHours: '8', vehicleDays: '4.5',
      fuelPrice: '1.62', commission: '0.05', targetMargin: '0.16',
      costs: [['TOLL','540'],['BRIDGE_TUNNEL','80'],['DRIVER','620'],['ALLOWANCE','240'],['MAINT','175'],['TYRE','74'],['TRACTOR_DEPRECIATION','215'],['TRAILER_DEPRECIATION','70'],['INSURANCE','105'],['OFFICE','115'],['PARK','45'],['CUSTOMS','110']] as const,
    },
    {
      name: 'P6-multi-stop',
      revenue: '3180', loadedKm: '890', emptyKm: '95', payloadKg: '16400', driveHours: '14', waitHours: '6', vehicleDays: '2.5',
      fuelPrice: '1.72', commission: '0.04', targetMargin: '0.15',
      costs: [['TOLL','340'],['DRIVER','360'],['ALLOWANCE','140'],['MAINT','85'],['TYRE','38'],['TRACTOR_DEPRECIATION','115'],['TRAILER_DEPRECIATION','40'],['INSURANCE','58'],['OFFICE','65'],['PARK','30']] as const,
    },
    {
      name: 'P8-recurring-lane',
      revenue: '1120', loadedKm: '450', emptyKm: '45', payloadKg: '19000', driveHours: '6.5', waitHours: '1.5', vehicleDays: '1',
      fuelPrice: '1.54', commission: '0.02', targetMargin: '0.14',
      costs: [['TOLL','72'],['DRIVER','125'],['ALLOWANCE','40'],['MAINT','42'],['TYRE','18'],['TRACTOR_DEPRECIATION','52'],['TRAILER_DEPRECIATION','18'],['INSURANCE','24'],['OFFICE','26']] as const,
    },
  ];

  for (const s of scenarios) {
    const r = calculateTrip({
      date: '2027-03-01',
      currency: 'EUR',
      configuration: 'TRACTOR_TRAILER',
      revenue: s.revenue,
      loadedKm: s.loadedKm,
      emptyKm: s.emptyKm,
      payloadKg: s.payloadKg,
      driveHours: s.driveHours,
      waitHours: s.waitHours,
      vehicleDays: s.vehicleDays,
      curve: syntheticP02,
      fuelPrice: s.fuelPrice,
      fuelSource: source,
      commission: s.commission,
      commissionSource: source,
      targetMargin: s.targetMargin,
      exchange: [],
      tollIncludesCrossings: false,
      adBlue: { ratio: '0.053', price: '0.60', currency: 'EUR', source },
      lines: lines(s.costs),
    });
    assert.equal(r.explanations.includes('INCOMPLETE'), false, `${s.name} INCOMPLETE olmamalı`);
    assert.notEqual(r.totalCost, null, `${s.name} totalCost hesaplanmalı`);
    assert.notEqual(r.profit, null, `${s.name} profit hesaplanmalı`);
    assert.equal(Number.isFinite(Number(r.totalCost)), true, `${s.name} totalCost sonlu olmalı`);
    assert.equal(Number.isFinite(Number(r.profit)), true, `${s.name} profit sonlu olmalı`);
  }
});
