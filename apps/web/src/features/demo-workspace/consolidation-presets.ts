import type { Capacity, Load } from '@freightos/matching';

export interface MatchingDemoPreset {
  id: string;
  code: string;
  labelTr: string;
  labelEn: string;
  labelDe: string;
  summaryTr: string;
  summaryEn: string;
  summaryDe: string;
  sortBy: 'operational_fit' | 'total_profit' | 'profit_per_day' | 'empty_km' | 'profit_margin' | 'upcoming_pickup';
  originCountry: string;
  destinationCountry: string;
  syntheticLoadedKm: string;
  syntheticEmptyKm: string;
  expectedOutcomeTr: string;
  expectedOutcomeEn: string;
}

export const MATCHING_DEMO_PRESETS: readonly MatchingDemoPreset[] = [
  {
    id: 'm1-compatible-ftl',
    code: 'M1',
    labelTr: 'Uyumlu tam yüklü TIR',
    labelEn: 'Compatible full-load truck',
    labelDe: 'Kompatibler Komplettladungs-LKW',
    summaryTr: 'Almanya–Fransa hattında operasyonel uyumu yüksek FTL adayları',
    summaryEn: 'High operational-fit FTL candidates on DE→FR corridor',
    summaryDe: 'Kompatible FTL-Kandidaten auf der Strecke DE→FR',
    sortBy: 'operational_fit',
    originCountry: 'DE',
    destinationCountry: 'FR',
    syntheticLoadedKm: '720',
    syntheticEmptyKm: '45',
    expectedOutcomeTr: 'Uygunluk skoru yüksek, boş km düşük',
    expectedOutcomeEn: 'High eligibility score, low empty km',
  },
  {
    id: 'm2-return-load',
    code: 'M2',
    labelTr: 'Kârlı dönüş yükü fırsatı',
    labelEn: 'Profitable return load',
    labelDe: 'Rentable Rückladung',
    summaryTr: 'Toplam tahmini kâr sıralamasıyla dönüş yükü önceliği',
    summaryEn: 'Ranked by total estimated profit for return leg selection',
    summaryDe: 'Nach geschätztem Gesamtgewinn für die Rückfahrt sortiert',
    sortBy: 'total_profit',
    originCountry: '',
    destinationCountry: '',
    syntheticLoadedKm: '830',
    syntheticEmptyKm: '60',
    expectedOutcomeTr: 'Dönüş boş km azalır, net katkı pozitif',
    expectedOutcomeEn: 'Reduces empty return km with positive incremental margin',
  },
  {
    id: 'm3-empty-vs-return',
    code: 'M3',
    labelTr: 'Boş dönüş vs. dönüş yükü',
    labelEn: 'Empty return vs. return load',
    labelDe: 'Leerfahrt vs. Rückladung',
    summaryTr: 'En düşük boş km hedefiyle boş dönüş maliyetini karşılaştır',
    summaryEn: 'Compares empty return against return loads sorted by lowest empty km',
    summaryDe: 'Vergleicht Leerfahrt mit Rückladungen nach Leerkilometern',
    sortBy: 'empty_km',
    originCountry: '',
    destinationCountry: '',
    syntheticLoadedKm: '830',
    syntheticEmptyKm: '400',
    expectedOutcomeTr: 'Yüksek boş km senaryosunda dönüş yükü katkısı görünür',
    expectedOutcomeEn: 'Highlights return-load delta against high empty return km',
  },
  {
    id: 'm4-light-van',
    code: 'M4',
    labelTr: 'Küçük ticari araç / küçük yük',
    labelEn: 'Light commercial van & small load',
    labelDe: 'Kleintransporter & Kleinladung',
    summaryTr: 'Yurt içi kısa mesafe, araç-günü başına yüksek kâr',
    summaryEn: 'Short domestic haul prioritized by profit per vehicle-day',
    summaryDe: 'Kurze Inlandsfahrt sortiert nach Gewinn je Fahrzeugtag',
    sortBy: 'profit_per_day',
    originCountry: 'TR',
    destinationCountry: 'TR',
    syntheticLoadedKm: '260',
    syntheticEmptyKm: '40',
    expectedOutcomeTr: 'Panelvan için uygun küçük tonajlı yükler öne çıkar',
    expectedOutcomeEn: 'Surfaces light loads suitable for commercial vans',
  },
  {
    id: 'm5-incompatible-check',
    code: 'M5',
    labelTr: 'Uyumsuz araç / fazla tonaj denetimi',
    labelEn: 'Incompatible vehicle / overweight check',
    labelDe: 'Unverträglichkeit / Übergewicht prüfen',
    summaryTr: 'Kâr marjı hedefinde tüm uygunsuz ilanların red nedenlerini incele',
    summaryEn: 'Inspects rejection reasons across all incompatible candidates',
    summaryDe: 'Zeigt Ablehnungsgründe aller ungeeigneten Inserate',
    sortBy: 'profit_margin',
    originCountry: '',
    destinationCountry: '',
    syntheticLoadedKm: '950',
    syntheticEmptyKm: '120',
    expectedOutcomeTr: 'Kapasite/ekipman uyumsuzlukları asla üst sıraya alınmaz',
    expectedOutcomeEn: 'Capacity or equipment mismatches are never ranked eligible',
  },
  {
    id: 'm6-competing-candidates',
    code: 'M6',
    labelTr: 'Çoklu aday sıralama karşılaştırması',
    labelEn: 'Multiple competing candidates',
    labelDe: 'Vergleich mehrerer Kandidaten',
    summaryTr: 'Yaklaşan yükleme zamanına göre çoklu ilan karşılaştırması',
    summaryEn: 'Compares multiple candidates sorted by upcoming pickup window',
    summaryDe: 'Vergleicht mehrere Kandidaten nach Abholzeitfenster',
    sortBy: 'upcoming_pickup',
    originCountry: '',
    destinationCountry: '',
    syntheticLoadedKm: '640',
    syntheticEmptyKm: '90',
    expectedOutcomeTr: 'Zaman penceresi öncelikli deterministik sıralama',
    expectedOutcomeEn: 'Deterministic ranking ordered by pickup time window',
  },
];

export interface ConsolidationDemoPreset {
  id: string;
  code: string;
  labelTr: string;
  labelEn: string;
  labelDe: string;
  summaryTr: string;
  summaryEn: string;
  summaryDe: string;
  unit: Capacity;
  loads: Load[];
  expectedFeasible: boolean;
  expectedHardReason?: string;
}

const makeSharedLoad = (
  weightKg: number,
  volumeM3: number,
  pallets: number,
  overrides: Partial<Load> = {},
): Load => ({
  weightKg,
  volumeM3,
  pallets,
  mode: 'LTL',
  adr: false,
  temperatureC: null,
  shipment: {
    shared: true,
    segregation: 'GENERAL',
    handling: [],
    lines: [],
    highValue: false,
    fragile: false,
    stackable: true,
  } as unknown as Load['shipment'],
  ...overrides,
});

export const CONSOLIDATION_DEMO_PRESETS: readonly ConsolidationDemoPreset[] = [
  {
    id: 'c1-compatible-small',
    code: 'C1',
    labelTr: 'Uyumlu küçük yükler (panelvan)',
    labelEn: 'Compatible small loads (van)',
    labelDe: 'Kompatible Kleinladungen (Transporter)',
    summaryTr: '1.200 kg / 10 m³ / 4 palet araçta 2 paylaşılabilir parça yük',
    summaryEn: '2 shareable LTL loads fitting a 1,200 kg / 10 m³ / 4-pallet van',
    summaryDe: '2 teilbare LTL-Ladungen im 1.200-kg-/10-m³-Transporter',
    unit: { payloadKg: 1200, volumeM3: 10, pallets: 4 },
    loads: [
      makeSharedLoad(400, 3, 2),
      makeSharedLoad(450, 4, 2),
    ],
    expectedFeasible: true,
  },
  {
    id: 'c2-multi-stop',
    code: 'C2',
    labelTr: 'Çoklu durak (3 müşteri yükü)',
    labelEn: 'Multi-stop (3 customer loads)',
    labelDe: 'Mehrfachstopp (3 Kundenladungen)',
    summaryTr: 'Orta kamyonda 3 farklı paletli LTL durak yükü',
    summaryEn: '3 palletized LTL stop loads in a rigid truck',
    summaryDe: '3 palettierte LTL-Stoppladungen im Sololastwagen',
    unit: { payloadKg: 8000, volumeM3: 40, pallets: 16 },
    loads: [
      makeSharedLoad(2100, 9, 4),
      makeSharedLoad(1850, 8, 4),
      makeSharedLoad(2400, 11, 5),
    ],
    expectedFeasible: true,
  },
  {
    id: 'c3-capacity-exceeded',
    code: 'C3',
    labelTr: 'Kapasite aşımı (red testi)',
    labelEn: 'Capacity exceeded (rejection)',
    labelDe: 'Kapazitätsüberschreitung (Ablehnung)',
    summaryTr: '1.200 kg araçta 1.500 kg toplam yük -> sert red',
    summaryEn: '1,500 kg combined cargo in a 1,200 kg van -> hard reject',
    summaryDe: '1.500 kg Gesamtlast im 1.200-kg-Transporter -> Ablehnung',
    unit: { payloadKg: 1200, volumeM3: 10, pallets: 4 },
    loads: [
      makeSharedLoad(800, 4, 2),
      makeSharedLoad(700, 4, 2),
    ],
    expectedFeasible: false,
    expectedHardReason: 'PAYLOAD',
  },
  {
    id: 'c4-high-utilization',
    code: 'C4',
    labelTr: 'Yüksek doluluklu konsolidasyon (3 LTL yük)',
    labelEn: 'High-utilization consolidation (3 LTL loads)',
    labelDe: 'Konsolidierung mit hoher Auslastung',
    summaryTr: '40 t çekici+dorsede %88 ağırlık doluluğuyla 3 parsiyel yük (yalnız doluluk kontrolü, CPIE kârlılık hesabı içermez)',
    summaryEn: '3 LTL loads reaching 88% weight utilization on a 40 t trailer (occupancy check only, not CPIE profitability)',
    summaryDe: '3 LTL-Ladungen mit 88 % Gewichtsauslastung (nur Auslastungsprüfung)',
    unit: { payloadKg: 24000, volumeM3: 90, pallets: 33 },
    loads: [
      makeSharedLoad(8200, 26, 11),
      makeSharedLoad(7400, 24, 10),
      makeSharedLoad(5600, 20, 8),
    ],
    expectedFeasible: true,
  },
  {
    id: 'c5-exclusive-conflict',
    code: 'C5',
    labelTr: 'Özel yük / ADR / ayrım çakışması',
    labelEn: 'Exclusive / ADR / segregation conflict',
    labelDe: 'Exklusiv- / ADR- / Trennungskonflikt',
    summaryTr: 'FTL (paylaşılamaz) yük ile ikinci LTL yük aynı araçta reddedilir',
    summaryEn: 'Combining exclusive FTL with a second LTL load triggers hard reject',
    summaryDe: 'Exklusiv-FTL mit zweiter LTL-Ladung löst eine Ablehnung aus',
    unit: { payloadKg: 24000, volumeM3: 90, pallets: 33 },
    loads: [
      makeSharedLoad(10000, 35, 14, { mode: 'FTL' }),
      makeSharedLoad(3000, 12, 4),
    ],
    expectedFeasible: false,
    expectedHardReason: 'EXCLUSIVE',
  },
  {
    id: 'c6-mixed-adr',
    code: 'C6',
    labelTr: 'Karma araç / ADR kısıt denetimi',
    labelEn: 'Mixed vehicle / ADR restriction',
    labelDe: 'Gemischte Fahrzeuge / ADR-Prüfung',
    summaryTr: 'ADR tehlikeli madde yükü uzmanlık gerektirdiği için sert reddedilir',
    summaryEn: 'ADR cargo triggers specialist hard constraint in standard manifest',
    summaryDe: 'ADR-Gefahrgut löst harte Spezialisten-Prüfung aus',
    unit: { payloadKg: 18000, volumeM3: 60, pallets: 22 },
    loads: [
      makeSharedLoad(4000, 14, 6, { adr: true }),
      makeSharedLoad(2500, 9, 4, { adr: false }),
    ],
    expectedFeasible: false,
    expectedHardReason: 'ADR_SPECIALIST',
  },
];
