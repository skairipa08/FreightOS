import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CostInput } from '@freightos/contracts';
import { auditTripMetrics, calculateTrip, curveConsumption, syntheticP02, type EngineInput } from '../src/cpie';

const source = { label: 'Kurgusal test tablosu', evidence: 'C' as const };
const cost = (category: CostInput['category'], value: string): CostInput => ({
  category, status: 'ESTIMATED', source, unit: 'trip', currency: 'EUR', quantity: '1', unitPrice: value,
});
const input: EngineInput = {
  currency: 'EUR', date: '2027-03-01', revenue: '3000', loadedKm: '1800', emptyKm: '400', payloadKg: '20000',
  configuration: 'TRACTOR_TRAILER', driveHours: '28', waitHours: '4', vehicleDays: '4',
  curve: syntheticP02, fuelPrice: '1.50', fuelSource: source, commission: '0.05', targetMargin: '0.15',
  tollIncludesCrossings: false, exchange: [], lines: [
    cost('ADBLUE', '20'), cost('TOLL', '300'), cost('DRIVER', '360'), cost('MAINT', '220'),
    cost('TYRE', '110'), cost('TRACTOR_DEPRECIATION', '420'), cost('HANDLING', '130'), cost('PARK', '90'),
  ],
};

test('brief P02 toplamları bağımsız sentetik satırlarla hesaplanır', () => {
  const result = calculateTrip(input);
  assert.equal(result.distanceKm, '2200');
  assert.equal(result.fuelLitres, '634.800000');
  assert.equal(result.lines[0].amount, '952.20');
  assert.equal(result.commission, '150.00');
  assert.equal(Number(result.totalCost) - Number(result.commission), 2602.2);
  assert.equal(result.totalCost, '2752.20');
  assert.equal(result.profit, '247.80');
  assert.equal(result.margin, '0.082600');
  assert.equal(result.breakEven, '2739.16');
  assert.equal(result.targetRevenue, '3252.75');
  assert.equal(result.emptyRatio, '0.181818');
  assert.deepEqual(calculateTrip(input), result);
});

test('profil noktaları, ara değer, dış sınır ve negatif değer', () => {
  assert.deepEqual(['0','20000','25000','12500'].map(kg => curveConsumption(syntheticP02, kg)?.toString()), ['21','30.6','33','27']);
  assert.equal(curveConsumption(syntheticP02, '25001'), null);
  assert.throws(() => curveConsumption(syntheticP02, '-1'), /INVALID_NUMBER/);
  assert.throws(() => calculateTrip({ ...input, loadedKm: '-1' }), /INVALID_NUMBER/);
  assert.equal(calculateTrip({ ...input, payloadKg: '25001' }).profit, null);
  assert.equal(calculateTrip({ ...input, curve: { ...syntheticP02, energy: 'ELECTRIC', unit: 'KWH_100KM' } }).fuelLitres, null);
  assert.equal(calculateTrip({ ...input, curve: { ...syntheticP02, source: { ...source, evidence: 'U' } } }).totalCost, null);
});

test('sıfır gelir ve kilometre tanımsız oranlar, geçersiz payda', () => {
  const result = calculateTrip({ ...input, revenue: '0', loadedKm: '0', emptyKm: '0', vehicleDays: '0' });
  assert.equal(result.margin, null);
  assert.equal(result.emptyRatio, null);
  assert.equal(result.costPerKm, null);
  assert.equal(result.profitPerDay, null);
  assert.throws(() => calculateTrip({ ...input, commission: '0.9', targetMargin: '0.1' }), /INVALID_RATES/);
});

test('bekleyen ücret, uygulanmayan ücret, sıfır ve eksik kur ayrılır', () => {
  const noToll = input.lines.filter(row => row.category !== 'TOLL');
  assert.equal(calculateTrip({ ...input, lines: noToll }).profit, null);
  const missing = calculateTrip({ ...input, lines: [...noToll, { ...cost('TOLL', '10'), currency: 'TRY' }] });
  assert.equal(missing.lines.find(row => row.category === 'TOLL')?.reason, 'FX_MISSING');
  assert.equal(missing.totalCost, null);
  const known = calculateTrip({ ...input, lines: [...noToll, { ...cost('TOLL', '10'), currency: 'TRY' }],
    exchange: [{ from: 'TRY', to: 'EUR', rate: '0.025', date: input.date, source, kind: 'TEST' }] });
  assert.equal(known.lines.find(row => row.category === 'TOLL')?.amount, '0.25');
  assert.equal(calculateTrip({ ...input, lines: [...noToll, cost('TOLL', '0')] }).totalCost, '2452.20');
  const exempt = calculateTrip({ ...input, lines: [...noToll, { category: 'TOLL', status: 'NOT_APPLICABLE', reason: 'Kurgusal muafiyet' }] });
  assert.equal(exempt.totalCost, '2452.20');
  assert.equal(exempt.lines.find(row => row.category === 'TOLL')?.amount, null);
  assert.equal(calculateTrip({ ...input, lines: [...noToll, cost('TOLL', '0.005')] }).totalCost, '2452.21');
});

test('çifte AdBlue, rölanti, geçiş, kira ve komisyon reddedilir', () => {
  const variants: Partial<EngineInput>[] = [
    { adBlue: { ratio: '0.05', price: '1', currency: 'EUR', source } },
    { idleLitres: '3', curve: { ...syntheticP02, includesIdle: true } },
    { lines: [...input.lines, cost('TRACTOR_LEASE', '20')] },
    { lines: [...input.lines, cost('BRIDGE_TUNNEL', '20')], tollIncludesCrossings: true },
    { lines: [...input.lines, cost('BROKER', '20')] },
  ];
  for (const variant of variants) assert.throws(() => calculateTrip({ ...input, ...variant }), /DUPLICATE_COST/);
});

test('erken sefer gözlemi ayrı, olağan dışı hız hesap kapsamı dışında', () => {
  const report = auditTripMetrics({ plannedPickup: new Date('2027-03-02'), plannedDelivery: new Date('2027-03-03'),
    startedAt: new Date('2027-03-01T00:00:00Z'), deliveredAt: new Date('2027-03-01T00:02:00Z'), startKm: 0, endKm: 300 });
  assert.deepEqual(report.warnings, ['PLAUSIBILITY_REVIEW', 'EARLY_START', 'EARLY_DELIVERY']);
  assert.equal(report.km, null);
});
