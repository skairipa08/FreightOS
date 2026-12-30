export interface RoutingDemoPreset {
  id: string;
  code: string;
  labelTr: string;
  labelEn: string;
  labelDe: string;
  payloadKg: string;
  revenue: string;
  currency: 'EUR' | 'TRY' | 'USD' | 'GBP';
  departureDate: string;
  pickupCity: string;
  pickupCountry: string;
  pickupAddress: string;
  deliveryCity: string;
  deliveryCountry: string;
  deliveryAddress: string;
  avoidTolls: boolean;
  avoidFerry: boolean;
  avoidSwitzerland: boolean;
  hasRoVignette: boolean;
}

/**
 * Presets strictly aligned with verified active TR + BG coverage (PMTiles + Valhalla + FTS5 geocoding).
 * Unsupported countries (e.g. DE, FR) are intentionally excluded until their datasets are provisioned.
 */
export const ROUTING_DEMO_PRESETS: readonly RoutingDemoPreset[] = [
  {
    id: 'r1-tr-short',
    code: 'R1',
    labelTr: 'Kısa mesafe yurt içi (İstanbul → Bursa)',
    labelEn: 'Domestic short route (Istanbul → Bursa)',
    labelDe: 'Kurzstrecke Inland (Istanbul → Bursa)',
    payloadKg: '14500',
    revenue: '480.00',
    currency: 'EUR',
    departureDate: '2026-12-20T08:00',
    pickupCity: 'İstanbul',
    pickupCountry: 'TR',
    pickupAddress: 'Tuzla OSB Lojistik Merkezi',
    deliveryCity: 'Bursa',
    deliveryCountry: 'TR',
    deliveryAddress: 'DOSAB Depo 2',
    avoidTolls: false,
    avoidFerry: false,
    avoidSwitzerland: false,
    hasRoVignette: false,
  },
  {
    id: 'r2-tr-long',
    code: 'R2',
    labelTr: 'Uzun mesafe yurt içi (İstanbul → Ankara)',
    labelEn: 'Domestic long route (Istanbul → Ankara)',
    labelDe: 'Langstrecke Inland (Istanbul → Ankara)',
    payloadKg: '19000',
    revenue: '1120.00',
    currency: 'EUR',
    departureDate: '2026-12-21T07:00',
    pickupCity: 'İstanbul',
    pickupCountry: 'TR',
    pickupAddress: 'Hadımköy Terminali',
    deliveryCity: 'Ankara',
    deliveryCountry: 'TR',
    deliveryAddress: 'OSTİM Lojistik Üssü',
    avoidTolls: false,
    avoidFerry: false,
    avoidSwitzerland: false,
    hasRoVignette: false,
  },
  {
    id: 'r3-tr-corridor',
    code: 'R3',
    labelTr: 'Sanayi koridoru (Düzce → Sakarya)',
    labelEn: 'Industrial corridor (Düzce → Sakarya)',
    labelDe: 'Industriekorridor (Düzce → Sakarya)',
    payloadKg: '16000',
    revenue: '260.00',
    currency: 'EUR',
    departureDate: '2026-12-21T09:00',
    pickupCity: 'Düzce',
    pickupCountry: 'TR',
    pickupAddress: 'Düzce OSB',
    deliveryCity: 'Sakarya',
    deliveryCountry: 'TR',
    deliveryAddress: 'Adapazarı Lojistik Merkezi',
    avoidTolls: false,
    avoidFerry: true,
    avoidSwitzerland: false,
    hasRoVignette: false,
  },
  {
    id: 'r4-intl-tr-bg',
    code: 'R4',
    labelTr: 'Sınır ötesi TIR (İstanbul → Sofia)',
    labelEn: 'Cross-border truck (Istanbul → Sofia)',
    labelDe: 'Grenzüberschreitend LKW (Istanbul → Sofia)',
    payloadKg: '18800',
    revenue: '1650.00',
    currency: 'EUR',
    departureDate: '2026-12-22T06:00',
    pickupCity: 'İstanbul',
    pickupCountry: 'TR',
    pickupAddress: 'Erenköy Gümrük',
    deliveryCity: 'Sofia',
    deliveryCountry: 'BG',
    deliveryAddress: 'Sofia Industrial Zone',
    avoidTolls: false,
    avoidFerry: true,
    avoidSwitzerland: false,
    hasRoVignette: false,
  },
  {
    id: 'r5-eu-bg',
    code: 'R5',
    labelTr: 'AB koridoru (Sofia → Plovdiv)',
    labelEn: 'EU corridor (Sofia → Plovdiv)',
    labelDe: 'EU-Korridor (Sofia → Plovdiv)',
    payloadKg: '17500',
    revenue: '620.00',
    currency: 'EUR',
    departureDate: '2026-12-22T10:00',
    pickupCity: 'Sofia',
    pickupCountry: 'BG',
    pickupAddress: 'Sofia Center',
    deliveryCity: 'Plovdiv',
    deliveryCountry: 'BG',
    deliveryAddress: 'Plovdiv Trakia Economic Zone',
    avoidTolls: false,
    avoidFerry: true,
    avoidSwitzerland: false,
    hasRoVignette: false,
  },
  {
    id: 'r6-van',
    code: 'R6',
    labelTr: 'Küçük ticari araç (Ankara → Konya)',
    labelEn: 'Light commercial van (Ankara → Konya)',
    labelDe: 'Kleintransporter (Ankara → Konya)',
    payloadKg: '1200',
    revenue: '340.00',
    currency: 'EUR',
    departureDate: '2026-12-20T09:00',
    pickupCity: 'Ankara',
    pickupCountry: 'TR',
    pickupAddress: 'Kahramankazan Lojistik',
    deliveryCity: 'Konya',
    deliveryCountry: 'TR',
    deliveryAddress: 'Büsan OSB',
    avoidTolls: false,
    avoidFerry: false,
    avoidSwitzerland: false,
    hasRoVignette: false,
  },
];
