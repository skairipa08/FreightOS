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
 * Binding founder decision (TR-ONLY-01): Presets cover nationwide Türkiye (TR) exclusively.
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
    id: 'r4-tr-south',
    code: 'R4',
    labelTr: 'Akdeniz–İç Anadolu (Antalya → Konya)',
    labelEn: 'Mediterranean–Central Anatolia (Antalya → Konya)',
    labelDe: 'Mittelmeer–Zentralanatolien (Antalya → Konya)',
    payloadKg: '18800',
    revenue: '780.00',
    currency: 'EUR',
    departureDate: '2026-12-22T06:00',
    pickupCity: 'Antalya',
    pickupCountry: 'TR',
    pickupAddress: 'Antalya OSB',
    deliveryCity: 'Konya',
    deliveryCountry: 'TR',
    deliveryAddress: 'Konya Organize Sanayi',
    avoidTolls: false,
    avoidFerry: true,
    avoidSwitzerland: false,
    hasRoVignette: false,
  },
  {
    id: 'r5-tr-east',
    code: 'R5',
    labelTr: 'Doğu Anadolu hattı (Gaziantep → Van)',
    labelEn: 'Eastern Anatolia corridor (Gaziantep → Van)',
    labelDe: 'Ostanatolien-Korridor (Gaziantep → Van)',
    payloadKg: '17500',
    revenue: '1250.00',
    currency: 'EUR',
    departureDate: '2026-12-22T10:00',
    pickupCity: 'Gaziantep',
    pickupCountry: 'TR',
    pickupAddress: 'Başpınar OSB',
    deliveryCity: 'Van',
    deliveryCountry: 'TR',
    deliveryAddress: 'Van OSB',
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
