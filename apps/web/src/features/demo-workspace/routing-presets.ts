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
    id: 'r3-intl-tr-de',
    code: 'R3',
    labelTr: 'Uluslararası TIR (İstanbul → Münih)',
    labelEn: 'International truck (Istanbul → Munich)',
    labelDe: 'Internationaler LKW (Istanbul → München)',
    payloadKg: '18800',
    revenue: '4650.00',
    currency: 'EUR',
    departureDate: '2026-12-22T06:00',
    pickupCity: 'İstanbul',
    pickupCountry: 'TR',
    pickupAddress: 'Erenköy Gümrük',
    deliveryCity: 'München',
    deliveryCountry: 'DE',
    deliveryAddress: 'GVZ München-Riem Tor 4',
    avoidTolls: false,
    avoidFerry: false,
    avoidSwitzerland: false,
    hasRoVignette: true,
  },
  {
    id: 'r4-eu-corridor',
    code: 'R4',
    labelTr: 'AB koridoru (Münih → Lyon)',
    labelEn: 'EU corridor (Munich → Lyon)',
    labelDe: 'EU-Korridor (München → Lyon)',
    payloadKg: '18000',
    revenue: '2400.00',
    currency: 'EUR',
    departureDate: '2026-12-15T08:00',
    pickupCity: 'München',
    pickupCountry: 'DE',
    pickupAddress: 'GVZ München-Riem Tor 4',
    deliveryCity: 'Lyon',
    deliveryCountry: 'FR',
    deliveryAddress: 'Port Édouard-Herriot Terminal',
    avoidTolls: false,
    avoidFerry: false,
    avoidSwitzerland: false,
    hasRoVignette: false,
  },
  {
    id: 'r5-van',
    code: 'R5',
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
