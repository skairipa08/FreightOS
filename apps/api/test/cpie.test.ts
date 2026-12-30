import { difference, economics, validEntryEvidence } from '../src/finance-actuals';
import { ledgerTotals } from '../src/finance-ledger';
import { entryInput } from '@freightos/contracts';
import { Prisma, type FinanceEntry } from '@prisma/client';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CostInput } from '@freightos/contracts';
import { importMoney } from '../src/data-portability';
import { convert, auditTripMetrics, calculateTrip, curveConsumption, decimal, syntheticP02, type EngineInput } from '../src/cpie';
import { allocateFixed } from '../src/finance-cost-policy';

const source = { label: 'Kurgusal test tablosu', evidence: 'C' as const };
test('SEC-05 decimal imports and FX evidence fail closed', () => {
  assert.equal(importMoney('1,005'), '1.01');
  assert.equal(importMoney(1.005), '1.01');
  assert.equal(importMoney('1.250,50'), '1250.50');
  for (const bad of ['0.005', '1e3', '1,2,3', '0.00001', '10000000', 'NaN', 'Infinity']) assert.equal(importMoney(bad), null);
  for (const bad of [NaN, Infinity, -Infinity]) assert.throws(() => decimal(bad), /INVALID_NUMBER/);
  const date = '2026-12-01';
  const fx = (rate: string, label: string) => convert(decimal('10'), 'EUR', 'TRY', date,
    [{ from: 'EUR', to: 'TRY', rate, date, source: { ...source, label }, kind: 'TEST' }]);
  assert.equal(fx('0', 'test'), null);
  assert.equal(fx('-1', 'test'), null);
  assert.equal(fx('2', ' '), null);
  assert.equal(fx('2', 'test')?.value.toString(), '20');
});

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

test('CPIE v0.2 sayfa 12 ve 13 P02 kalem ve teklif mutabakatı', () => {
  const references = [
    ['TOLL', '310.00'], ['BRIDGE_TUNNEL', '50.00'], ['DRIVER', '390.00'], ['ALLOWANCE', '160.00'],
    ['MAINT', '154.00'], ['TYRE', '66.00'], ['TRACTOR_DEPRECIATION', '190.00'], ['TRAILER_DEPRECIATION', '60.00'],
    ['INSURANCE', '90.00'], ['OFFICE', '100.00'], ['PARK', '25.00'], ['CUSTOMS', '35.00'],
  ] as const;
  const lines = references.map(([category, expected]) => {
    if (category === 'MAINT') return { ...cost(category, '0.07'), quantity: '2200', unit: 'km' };
    if (category === 'TYRE') return { ...cost(category, '0.03'), quantity: '2200', unit: 'km' };
    if (category === 'ALLOWANCE') return { ...cost(category, '40'), quantity: '4', unit: 'day' };
    return cost(category, expected);
  });
  const result = calculateTrip({ ...input, lines, adBlue: { ratio: '0.053', price: '0.59445', currency: 'EUR', source } });
  assert.equal(result.distanceKm, '2200');
  assert.equal(result.fuelLitres, '634.800000');
  assert.equal(result.lines[0].amount, '952.20');
  assert.deepEqual(result.fuelLegs, [
    { stage: 'LOADED', litres: '550.800000', cost: '826.20' },
    { stage: 'EMPTY', litres: '84.000000', cost: '126.00' },
  ]);
  for (const [category, expected] of [...references, ['ADBLUE', '20.00'], ['BROKER', '150.00']]) {
    assert.equal(result.lines.find(row => row.category === category)?.amount, expected, category);
  }
  assert.equal(result.commission, '150.00');
  assert.equal(Number(result.totalCost) - Number(result.commission), 2602.2);
  assert.equal(result.totalCost, '2752.20');
  assert.equal(result.profit, '247.80');
  assert.equal(result.margin, '0.082600');
  assert.equal(result.breakEven, '2739.16');
  assert.equal(result.targetRevenue, '3252.75');
  assert.equal(result.emptyRatio, '0.181818');
});

test('şirket toplam kilometresi ve varlık tahsisi doğru paydaları kullanır', () => {
  const company = allocateFixed(decimal('24000'), { basis: 'COMPANY_KM', annualUnits: '1000000' }, decimal(1), decimal(0));
  assert.equal(company?.amount.toString(), '0.024');
  const asset = allocateFixed(decimal('24000'), { basis: 'PER_VEHICLE', annualUnits: '10', annualAssetKm: '100000' }, decimal(1), decimal(0));
  assert.equal(asset?.amount.toString(), '0.024');
  assert.equal(allocateFixed(decimal(100), { basis: 'ASSET_KM', annualUnits: '0' }, decimal(1), decimal(0)), null);
  assert.equal(calculateTrip({ ...input, variableOnly: true }).targetRevenue, null);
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

test('dorsesiz boş etap ayrı brüt ağırlık eğrisi gerektirir', () => {
  const wrong = calculateTrip({ ...input, emptyConfiguration: 'TRACTOR_SOLO' });
  assert.equal(wrong.lines[0].reason, 'EMPTY_PROFILE_MISSING');
  const result = calculateTrip({
    ...input, emptyConfiguration: 'TRACTOR_SOLO', emptyGrossKg: '8000',
    emptyCurve: { ...syntheticP02, configuration: 'TRACTOR_SOLO', basis: 'GROSS_KG',
      points: [{ kg: '7500', consumption: '12' }, { kg: '8500', consumption: '14' }] },
  });
  assert.equal(result.fuelLegs?.[1].litres, '52.000000');
  const outside = calculateTrip({ ...input, curve: { ...syntheticP02, basis: 'GROSS_KG' }, emptyGrossKg: '15000', loadedGrossKg: '35000' });
  assert.equal(outside.fuelLitres, null);
});

test('electric CPIE requires an explicit kWh price, efficiency and auxiliaries',()=>{
 const ev:EngineInput={...input,configuration:'VAN',loadedKm:'100',emptyKm:'0',payloadKg:'500',
   curve:{...syntheticP02,energy:'ELECTRIC',configuration:'VAN',unit:'KWH_100KM',
    points:[{kg:'0',consumption:'20'},{kg:'1000',consumption:'24'}]},
   lines:input.lines.filter(l=>l.category!=='ADBLUE')};
 assert.equal(calculateTrip(ev).totalCost,null);
 const result=calculateTrip({...ev,electricityPrice:'0.5',chargingEfficiency:'0.8',auxiliaryKwh:'2'});
 assert.equal(result.purchasedKwh,'30.000000');
 assert.equal(result.fuelLitres,null);
 assert.equal(result.lines.find(l=>l.category==='FUEL')?.amount,'15.00');
});

test('PR-04 · 20.000 TRY teklif ve gerçekleşen gider, dört taşıma konfigürasyonu',()=>{
  for(const configuration of ['TRACTOR_SOLO','TRACTOR_TRAILER','VAN','RIGID'] as const) {
    const quote=calculateTrip({...input,configuration,currency:'TRY',revenue:'20000',commission:'0',
      loadedKm:'80',emptyKm:'20',payloadKg:'500',fuelPrice:'50',
      curve:{...syntheticP02,configuration,points:[{kg:'0',consumption:'20'},{kg:'1000',consumption:'20'}]},
      lines:[cost('ADBLUE','100'),cost('TOLL','2000'),cost('DRIVER','4000'),cost('WAIT','300'),cost('MAINT','1000'),
        cost('TYRE','500'),cost('OFFICE','4500')].map(row=>({...row,currency:'TRY'})),
    });
    assert.equal(quote.totalCost,'13400.00');
    assert.equal(quote.profit,'6600.00');
  }
  const rows:FinanceEntry[]=[];
  function line(category:string,amount:string,extras:object={}){
    const details=entryInput.parse({id:'4b533611-48e2-4677-9efd-69b71c5fd167',category,unit:'trip',quantity:'1',
      unitPrice:amount,currency:'TRY',source,transactionOn:'2026-12-15',description:'Sentetik',...extras});
    rows.push({category,amount:new Prisma.Decimal(amount),currency:'TRY',kind:category==='FREIGHT'?'REVENUE':'COST',
      transactionOn:new Date(details.transactionOn),details,actorId:details.id,tripId:details.id,id:details.id,
      organizationId:details.id,createdAt:new Date(details.transactionOn),externalRef:null,
      reversedAt:null,reversalReason:null,reversedBy:null});
    return details;
  }
  line('FREIGHT','20000');line('FUEL','1510');line('ADBLUE','100');line('TOLL','2300');
  line('DRIVER','4000');line('WAIT','700',{waitingLocation:'Bursa'});line('MAINT','1000');line('TYRE','500');
  const fixed=line('OFFICE','4500',{basis:'ALLOCATED',allocationRule:'Araç gün payı'});
  assert.ok(validEntryEvidence(fixed));
  assert.equal(validEntryEvidence({...fixed,allocationRule:undefined}),false);
  line('INTEREST','600',{classification:'CASH_ONLY'});
  const totals=ledgerTotals(rows,'TRY',[],'NET');
  assert.equal(totals.knownCosts.toFixed(2),'14610.00');
  assert.deepEqual(totals.waiting,[{location:'Bursa',cost:'700.00'}]);
  const actual=totals.knownRevenue.sub(totals.knownCosts).toFixed(2);
  assert.equal(actual,'5390.00');
  const change=difference('6600',actual);
  assert.equal(change.difference,'-1210.00');
  assert.equal(decimal(change.ratio!).mul(100).toFixed(1),'-18.3');
  assert.deepEqual(economics('20000','14610',100,20),{margin:'0.269500',profitPerKm:'53.90',
    emptyKm:'20',emptyShare:'0.200000',allocatedEmptyCost:'2922.00'});
  const taxed = rows.map(row => ({
    ...row,
    details: { ...entryInput.parse(row.details), tax: row.category === 'FREIGHT' ? '4000' : row.category === 'FUEL' ? '302' : '0' },
  }));
  const net = ledgerTotals(taxed,'TRY',[],'NET');
  const gross = ledgerTotals(taxed,'TRY',[],'GROSS');
  assert.equal(net.knownRevenue.toFixed(2),'20000.00');
  assert.equal(net.knownCosts.toFixed(2),'14610.00');
  assert.equal(gross.knownRevenue.toFixed(2),'24000.00');
  assert.equal(gross.knownCosts.toFixed(2),'14912.00');
  assert.equal(gross.warnings.has('TAX_MISSING'),false);
  const missingTax = ledgerTotals(rows,'TRY',[],'GROSS');
  assert.ok(missingTax.warnings.has('TAX_MISSING'));
  assert.equal(missingTax.costs.has('FUEL'),false);
  assert.ok(missingTax.warnings.has('FREIGHT_REVENUE_MISSING'));
  line('OFFICE','4500');
  assert.ok(ledgerTotals(rows,'TRY',[],'NET').warnings.has('DUPLICATE_COST'));
  line('WAIT','50',{basis:'ESTIMATED'});
  assert.ok(ledgerTotals(rows,'TRY',[],'NET').warnings.has('ESTIMATED_WAIT'));
});

test('PR-04 · zararda işaret, başa baş, eksik mesafe ve eksik maliyet',()=>{
  assert.equal(difference('-100','-150').ratio,'-0.500000');
  assert.equal(difference('0','0').ratio,null);
  assert.equal(difference('100',null).difference,null);
  assert.equal(economics('0','100',0,null).margin,null);
  assert.equal(economics('100','100',10,0).profitPerKm,'0.00');
  assert.equal(economics('100',null,10,0).allocatedEmptyCost,null);
  assert.equal(economics('100','50',null,0).emptyShare,null);
  assert.equal(economics('100','50',10,null).emptyShare,null);
});
