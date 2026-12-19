import type { EngineInput } from '@freightos/cpie';
import type { CostInput } from '@freightos/contracts';

export interface CpieDemoPreset {
  id: string;
  code: string;
  labelTr: string;
  labelEn: string;
  labelDe: string;
  summaryTr: string;
  summaryEn: string;
  summaryDe: string;
  build: (date: string) => EngineInput;
}

const demoSource = (code: string) => ({
  label: `${code} · sentetik demo`,
  evidence: 'C' as const,
});

function makeLines(code: string, entries: readonly [CostInput['category'], string][]) {
  const source = demoSource(code);
  return entries.map(([category, unitPrice]) => ({
    category,
    unitPrice,
    currency: 'EUR' as const,
    quantity: '1',
    unit: 'trip',
    source,
    status: 'ESTIMATED' as const,
  }));
}

const vanCurve = {
  energy: 'DIESEL' as const,
  unit: 'L_100KM' as const,
  configuration: 'VAN' as const,
  basis: 'PAYLOAD_KG' as const,
  includesAdBlue: false,
  includesIdle: false,
  includesAuxiliary: false,
  source: demoSource('P5'),
  points: [
    { kg: '0', consumption: '8.4' },
    { kg: '500', consumption: '9.4' },
    { kg: '1000', consumption: '10.6' },
    { kg: '1500', consumption: '11.9' },
  ],
};

export function createCpieDemoPresets(
  p02Factory: (date: string) => EngineInput,
  heavyCurve: EngineInput['curve'],
): readonly CpieDemoPreset[] {
  return [
    {
      id: 'p1-domestic-short',
      code: 'P1',
      labelTr: 'Kısa mesafe yurt içi',
      labelEn: 'Short-distance domestic',
      labelDe: 'Kurzstrecke Inland',
      summaryTr: 'İstanbul → Bursa · 155 km yüklü, 45 km boş · 40 t çekici+dorse',
      summaryEn: 'Istanbul → Bursa · 155 km loaded, 45 km empty · 40 t tractor-trailer',
      summaryDe: 'Istanbul → Bursa · 155 km beladen, 45 km leer · 40 t Sattelzug',
      build: date => ({
        date,
        currency: 'EUR',
        configuration: 'TRACTOR_TRAILER',
        revenue: '480',
        loadedKm: '155',
        emptyKm: '45',
        payloadKg: '14500',
        driveHours: '3',
        waitHours: '1.5',
        vehicleDays: '0.5',
        curve: heavyCurve,
        fuelPrice: '1.52',
        fuelSource: demoSource('P1'),
        commission: '0.03',
        commissionSource: demoSource('P1'),
        targetMargin: '0.15',
        exchange: [],
        tollIncludesCrossings: false,
        adBlue: { ratio: '0.053', price: '0.60', currency: 'EUR', source: demoSource('P1') },
        lines: makeLines('P1', [
          ['TOLL', '42'], ['BRIDGE_TUNNEL', '18'], ['DRIVER', '75'], ['ALLOWANCE', '20'],
          ['MAINT', '18'], ['TYRE', '9'], ['TRACTOR_DEPRECIATION', '28'], ['TRAILER_DEPRECIATION', '10'],
          ['INSURANCE', '12'], ['OFFICE', '14'],
        ]),
      }),
    },
    {
      id: 'p2-long-haul-full',
      code: 'P2',
      labelTr: 'Tam yüklü uzun mesafe (P02)',
      labelEn: 'Full-load long-haul (P02)',
      labelDe: 'Langstrecke Komplettladung (P02)',
      summaryTr: 'P02 referans · 1.800 km yüklü, 400 km boş · %15 hedef marj',
      summaryEn: 'P02 reference · 1,800 km loaded, 400 km empty · 15% target margin',
      summaryDe: 'P02-Referenz · 1.800 km beladen, 400 km leer · 15 % Zielmarge',
      build: date => p02Factory(date),
    },
    {
      id: 'p3-international',
      code: 'P3',
      labelTr: 'Türkiye–Avrupa uluslararası',
      labelEn: 'Turkey–Europe international',
      labelDe: 'Türkei–Europa international',
      summaryTr: 'İstanbul → Münih · 1.920 km yüklü, 180 km boş · gümrük ve köprü dahil',
      summaryEn: 'Istanbul → Munich · 1,920 km loaded, 180 km empty · customs & bridges',
      summaryDe: 'Istanbul → München · 1.920 km beladen, 180 km leer · Zoll & Brücken',
      build: date => ({
        date,
        currency: 'EUR',
        configuration: 'TRACTOR_TRAILER',
        revenue: '4650',
        loadedKm: '1920',
        emptyKm: '180',
        payloadKg: '18800',
        driveHours: '29',
        waitHours: '8',
        vehicleDays: '4.5',
        curve: heavyCurve,
        fuelPrice: '1.62',
        fuelSource: demoSource('P3'),
        commission: '0.05',
        commissionSource: demoSource('P3'),
        targetMargin: '0.16',
        exchange: [],
        tollIncludesCrossings: false,
        adBlue: { ratio: '0.053', price: '0.62', currency: 'EUR', source: demoSource('P3') },
        lines: makeLines('P3', [
          ['TOLL', '540'], ['BRIDGE_TUNNEL', '80'], ['DRIVER', '620'], ['ALLOWANCE', '240'],
          ['MAINT', '175'], ['TYRE', '74'], ['TRACTOR_DEPRECIATION', '215'], ['TRAILER_DEPRECIATION', '70'],
          ['INSURANCE', '105'], ['OFFICE', '115'], ['PARK', '45'], ['CUSTOMS', '110'],
        ]),
      }),
    },
    {
      id: 'p4-missing-toll',
      code: 'P4',
      labelTr: 'Eksik geçiş maliyeti koruması',
      labelEn: 'Missing toll cost guard',
      labelDe: 'Schutz bei fehlender Maut',
      summaryTr: 'P02 senaryosunda TOLL kalemi eksik olduğunda CPIE net kârı gizler',
      summaryEn: 'Omits TOLL from P02 to demonstrate CPIE incomplete-cost protection',
      summaryDe: 'Ohne MAUT im P02-Szenario zeigt CPIE den Schutz vor unvollständigen Kosten',
      build: date => {
        const ref = p02Factory(date);
        return { ...ref, lines: ref.lines.filter(row => row.category !== 'TOLL') };
      },
    },
    {
      id: 'p5-light-van',
      code: 'P5',
      labelTr: 'Küçük ticari araç (panelvan)',
      labelEn: 'Light commercial van',
      labelDe: 'Leichtes Nutzfahrzeug (Transporter)',
      summaryTr: 'Ankara → Konya · 260 km yüklü, 60 km boş · 1,2 t ekspres parça',
      summaryEn: 'Ankara → Konya · 260 km loaded, 60 km empty · 1.2 t express parts',
      summaryDe: 'Ankara → Konya · 260 km beladen, 60 km leer · 1,2 t Expressteile',
      build: date => ({
        date,
        currency: 'EUR',
        configuration: 'VAN',
        revenue: '340',
        loadedKm: '260',
        emptyKm: '60',
        payloadKg: '1200',
        driveHours: '3.5',
        waitHours: '0.5',
        vehicleDays: '0.5',
        curve: vanCurve,
        fuelPrice: '1.50',
        fuelSource: demoSource('P5'),
        commission: '0.02',
        commissionSource: demoSource('P5'),
        targetMargin: '0.18',
        exchange: [],
        tollIncludesCrossings: false,
        adBlue: { ratio: '0.03', price: '0.60', currency: 'EUR', source: demoSource('P5') },
        lines: makeLines('P5', [
          ['TOLL', '14'], ['DRIVER', '68'], ['ALLOWANCE', '12'], ['MAINT', '22'],
          ['TYRE', '8'], ['TRACTOR_DEPRECIATION', '24'], ['INSURANCE', '10'], ['OFFICE', '12'],
        ]),
      }),
    },
    {
      id: 'p6-multi-stop',
      code: 'P6',
      labelTr: 'Çoklu durak / konsolidasyon',
      labelEn: 'Multi-stop consolidation',
      labelDe: 'Mehrfachstopp / Konsolidierung',
      summaryTr: 'Hamburg → Frankfurt → Stuttgart → Zürih · 890 km · 16,4 t',
      summaryEn: 'Hamburg → Frankfurt → Stuttgart → Zurich · 890 km · 16.4 t',
      summaryDe: 'Hamburg → Frankfurt → Stuttgart → Zürich · 890 km · 16,4 t',
      build: date => ({
        date,
        currency: 'EUR',
        configuration: 'TRACTOR_TRAILER',
        revenue: '3180',
        loadedKm: '890',
        emptyKm: '95',
        payloadKg: '16400',
        driveHours: '14',
        waitHours: '6',
        vehicleDays: '2.5',
        curve: heavyCurve,
        fuelPrice: '1.72',
        fuelSource: demoSource('P6'),
        commission: '0.04',
        commissionSource: demoSource('P6'),
        targetMargin: '0.15',
        exchange: [],
        tollIncludesCrossings: false,
        adBlue: { ratio: '0.053', price: '0.65', currency: 'EUR', source: demoSource('P6') },
        lines: makeLines('P6', [
          ['TOLL', '340'], ['DRIVER', '360'], ['ALLOWANCE', '140'], ['MAINT', '85'],
          ['TYRE', '38'], ['TRACTOR_DEPRECIATION', '115'], ['TRAILER_DEPRECIATION', '40'],
          ['INSURANCE', '58'], ['OFFICE', '65'], ['PARK', '30'],
        ]),
      }),
    },
    {
      id: 'p7-loss-scenario',
      code: 'P7',
      labelTr: 'Zararlı navlun uyarısı',
      labelEn: 'Loss scenario',
      labelDe: 'Verlustszenario',
      summaryTr: 'P02 maliyet yapısında 2.350 € navlun ile zarar eşiği analizi',
      summaryEn: 'P02 cost structure with €2,350 freight rate showing loss alert',
      summaryDe: 'P02-Kostenstruktur mit 2.350 € Frachtrate zur Verlustprüfung',
      build: date => ({ ...p02Factory(date), revenue: '2350' }),
    },
    {
      id: 'p8-recurring-lane',
      code: 'P8',
      labelTr: 'Tekrarlayan hat (düşük boş km)',
      labelEn: 'Recurring lane (low empty km)',
      labelDe: 'Wiederkehrende Route (wenig Leerkm)',
      summaryTr: 'İstanbul → Ankara haftalık düzenli sefer · 450 km yüklü, 45 km boş',
      summaryEn: 'Istanbul → Ankara weekly lane · 450 km loaded, 45 km empty',
      summaryDe: 'Istanbul → Ankara wöchentlich · 450 km beladen, 45 km leer',
      build: date => ({
        date,
        currency: 'EUR',
        configuration: 'TRACTOR_TRAILER',
        revenue: '1120',
        loadedKm: '450',
        emptyKm: '45',
        payloadKg: '19000',
        driveHours: '6.5',
        waitHours: '1.5',
        vehicleDays: '1',
        curve: heavyCurve,
        fuelPrice: '1.54',
        fuelSource: demoSource('P8'),
        commission: '0.02',
        commissionSource: demoSource('P8'),
        targetMargin: '0.14',
        exchange: [],
        tollIncludesCrossings: false,
        adBlue: { ratio: '0.053', price: '0.60', currency: 'EUR', source: demoSource('P8') },
        lines: makeLines('P8', [
          ['TOLL', '72'], ['DRIVER', '125'], ['ALLOWANCE', '40'], ['MAINT', '42'],
          ['TYRE', '18'], ['TRACTOR_DEPRECIATION', '52'], ['TRAILER_DEPRECIATION', '18'],
          ['INSURANCE', '24'], ['OFFICE', '26'],
        ]),
      }),
    },
  ];
}
