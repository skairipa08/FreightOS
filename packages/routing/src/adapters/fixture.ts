import type {
  GeocodingCandidate,
  ProviderCapability,
  ResolvedLocation,
  RoutingLocationInput,
  TollChargeEvent,
} from '@freightos/contracts';
import { DEFAULT_PROVIDER_CAPABILITIES, resolveCountryTollRegime } from '../capabilities';
import { normalizeText } from '../policy';
import { RoutingProviderError } from '../resilience';
import type {
  AdapterGeocodeResult,
  AdapterRawRouteAlternative,
  AdapterRouteLegInput,
  AdapterRouteLegResult,
  RoutingProviderAdapter,
} from './types';

interface FixturePlace {
  city: string;
  country: string;
  lat: number;
  lng: number;
  gateLat?: number;
  gateLng?: number;
  timeZone: string;
  postalCode: string;
  normalizedAddress: string;
}

const FIXTURE_PLACES: Record<string, FixturePlace> = {
  'istanbul|tr': {
    city: 'İstanbul',
    country: 'TR',
    lat: 41.0082,
    lng: 28.9784,
    gateLat: 41.0622,
    gateLng: 28.6451,
    timeZone: 'Europe/Istanbul',
    postalCode: '34555',
    normalizedAddress: 'Hadımköy Lojistik Kapısı, Arnavutköy, 34555 İstanbul, TR',
  },
  'hadimkoy|tr': {
    city: 'İstanbul',
    country: 'TR',
    lat: 41.0681,
    lng: 28.6224,
    gateLat: 41.0665,
    gateLng: 28.6251,
    timeZone: 'Europe/Istanbul',
    postalCode: '34555',
    normalizedAddress: 'Hadımköy Sanayi Bölgesi Giriş 2, 34555 İstanbul, TR',
  },
  'tuzla|tr': {
    city: 'İstanbul',
    country: 'TR',
    lat: 40.8169,
    lng: 29.3005,
    gateLat: 40.8211,
    gateLng: 29.3102,
    timeZone: 'Europe/Istanbul',
    postalCode: '34959',
    normalizedAddress: 'Tuzla Deri OSB Lojistik Kapısı, 34959 İstanbul, TR',
  },
  'gebze|tr': {
    city: 'Gebze',
    country: 'TR',
    lat: 40.8027,
    lng: 29.4307,
    timeZone: 'Europe/Istanbul',
    postalCode: '41400',
    normalizedAddress: 'GOSB Lojistik Terminal, 41400 Gebze/Kocaeli, TR',
  },
  'ankara|tr': {
    city: 'Ankara',
    country: 'TR',
    lat: 39.9334,
    lng: 32.8597,
    gateLat: 39.9612,
    gateLng: 32.7124,
    timeZone: 'Europe/Istanbul',
    postalCode: '06370',
    normalizedAddress: 'Kahramankazan Lojistik Üssü, 06370 Ankara, TR',
  },
  'bursa|tr': {
    city: 'Bursa',
    country: 'TR',
    lat: 40.1885,
    lng: 29.061,
    timeZone: 'Europe/Istanbul',
    postalCode: '16140',
    normalizedAddress: 'Nilüfer OSB Lojistik Merkezi, 16140 Bursa, TR',
  },
  'izmir|tr': {
    city: 'İzmir',
    country: 'TR',
    lat: 38.4237,
    lng: 27.1428,
    timeZone: 'Europe/Istanbul',
    postalCode: '35070',
    normalizedAddress: 'Kemalpaşa Lojistik Köyü, 35070 İzmir, TR',
  },
  'corlu|tr': {
    city: 'Çorlu',
    country: 'TR',
    lat: 41.1592,
    lng: 27.8001,
    timeZone: 'Europe/Istanbul',
    postalCode: '59850',
    normalizedAddress: 'Avrupa Serbest Bölgesi, 59850 Çorlu, TR',
  },
  'sakarya|tr': {
    city: 'Sakarya',
    country: 'TR',
    lat: 40.7569,
    lng: 30.3781,
    timeZone: 'Europe/Istanbul',
    postalCode: '54580',
    normalizedAddress: 'Arifiye Terminal, 54580 Sakarya, TR',
  },
  'edirne|tr': {
    city: 'Edirne',
    country: 'TR',
    lat: 41.6771,
    lng: 26.5557,
    timeZone: 'Europe/Istanbul',
    postalCode: '22030',
    normalizedAddress: 'Kapıkule Sınır Lojistik Alanı, 22030 Edirne, TR',
  },
  'konya|tr': {
    city: 'Konya',
    country: 'TR',
    lat: 37.8746,
    lng: 32.4932,
    timeZone: 'Europe/Istanbul',
    postalCode: '42250',
    normalizedAddress: 'Kayacık Lojistik Merkezi, 42250 Konya, TR',
  },
  'tekirdag|tr': {
    city: 'Tekirdağ',
    country: 'TR',
    lat: 40.978,
    lng: 27.5117,
    timeZone: 'Europe/Istanbul',
    postalCode: '59100',
    normalizedAddress: 'Asyaport Liman Kapısı, 59100 Tekirdağ, TR',
  },
  'munich|de': {
    city: 'München',
    country: 'DE',
    lat: 48.1351,
    lng: 11.582,
    gateLat: 48.1419,
    gateLng: 11.6894,
    timeZone: 'Europe/Berlin',
    postalCode: '81829',
    normalizedAddress: 'GVZ München-Riem Tor 4, 81829 München, DE',
  },
  'munchen|de': {
    city: 'München',
    country: 'DE',
    lat: 48.1351,
    lng: 11.582,
    gateLat: 48.1419,
    gateLng: 11.6894,
    timeZone: 'Europe/Berlin',
    postalCode: '81829',
    normalizedAddress: 'GVZ München-Riem Tor 4, 81829 München, DE',
  },
  'hamburg|de': {
    city: 'Hamburg',
    country: 'DE',
    lat: 53.5511,
    lng: 9.9937,
    timeZone: 'Europe/Berlin',
    postalCode: '21129',
    normalizedAddress: 'Altenwerder Container Terminal Gate, 21129 Hamburg, DE',
  },
  'bremen|de': {
    city: 'Bremen',
    country: 'DE',
    lat: 53.0793,
    lng: 8.8017,
    timeZone: 'Europe/Berlin',
    postalCode: '28197',
    normalizedAddress: 'GVZ Bremen Tor A, 28197 Bremen, DE',
  },
  'milan|it': {
    city: 'Milano',
    country: 'IT',
    lat: 45.4642,
    lng: 9.19,
    gateLat: 45.5123,
    gateLng: 9.0884,
    timeZone: 'Europe/Rome',
    postalCode: '20017',
    normalizedAddress: 'Polo Logistico Rho-Pero Gate 1, 20017 Milano, IT',
  },
  'milano|it': {
    city: 'Milano',
    country: 'IT',
    lat: 45.4642,
    lng: 9.19,
    gateLat: 45.5123,
    gateLng: 9.0884,
    timeZone: 'Europe/Rome',
    postalCode: '20017',
    normalizedAddress: 'Polo Logistico Rho-Pero Gate 1, 20017 Milano, IT',
  },
  'lyon|fr': {
    city: 'Lyon',
    country: 'FR',
    lat: 45.764,
    lng: 4.8357,
    timeZone: 'Europe/Paris',
    postalCode: '69800',
    normalizedAddress: 'Port Édouard-Herriot Terminal, 69800 Lyon, FR',
  },
  'paris|fr': {
    city: 'Paris',
    country: 'FR',
    lat: 48.8566,
    lng: 2.3522,
    timeZone: 'Europe/Paris',
    postalCode: '93400',
    normalizedAddress: 'Plateforme Logistique Garonor, 93600 Aulnay, FR',
  },
  'vienna|at': {
    city: 'Wien',
    country: 'AT',
    lat: 48.2082,
    lng: 16.3738,
    timeZone: 'Europe/Vienna',
    postalCode: '1230',
    normalizedAddress: 'WienCont Terminal Freudenau, 1020 Wien, AT',
  },
  'wien|at': {
    city: 'Wien',
    country: 'AT',
    lat: 48.2082,
    lng: 16.3738,
    timeZone: 'Europe/Vienna',
    postalCode: '1020',
    normalizedAddress: 'WienCont Terminal Freudenau, 1020 Wien, AT',
  },
  'innsbruck|at': {
    city: 'Innsbruck',
    country: 'AT',
    lat: 47.2692,
    lng: 11.4041,
    timeZone: 'Europe/Vienna',
    postalCode: '6020',
    normalizedAddress: 'Innsbruck Güterterminal Hall, 6020 Innsbruck, AT',
  },
  'brenner|at': {
    city: 'Brenner',
    country: 'AT',
    lat: 47.005,
    lng: 11.505,
    timeZone: 'Europe/Vienna',
    postalCode: '6156',
    normalizedAddress: 'Brennerpass Kontrollstelle A13, 6156 Gries am Brenner, AT',
  },
  'zurich|ch': {
    city: 'Zürich',
    country: 'CH',
    lat: 47.3769,
    lng: 8.5417,
    timeZone: 'Europe/Zurich',
    postalCode: '8005',
    normalizedAddress: 'Cargo Terminal Zürich-West, 8005 Zürich, CH',
  },
  'budapest|hu': {
    city: 'Budapest',
    country: 'HU',
    lat: 47.4979,
    lng: 19.0402,
    timeZone: 'Europe/Budapest',
    postalCode: '1239',
    normalizedAddress: 'BILK Logistics Terminal, 1239 Budapest, HU',
  },
  'sofia|bg': {
    city: 'Sofia',
    country: 'BG',
    lat: 42.6977,
    lng: 23.3219,
    timeZone: 'Europe/Sofia',
    postalCode: '1528',
    normalizedAddress: 'Sofia East Freight Gate, 1528 Sofia, BG',
  },
  'plovdiv|bg': {
    city: 'Plovdiv',
    country: 'BG',
    lat: 42.1354,
    lng: 24.7453,
    timeZone: 'Europe/Sofia',
    postalCode: '4004',
    normalizedAddress: 'Trakia Economic Zone Gate, 4004 Plovdiv, BG',
  },
  'bucharest|ro': {
    city: 'București',
    country: 'RO',
    lat: 44.4268,
    lng: 26.1025,
    timeZone: 'Europe/Bucharest',
    postalCode: '061401',
    normalizedAddress: 'București Vest Industrial Park, 061401 București, RO',
  },
  'bucuresti|ro': {
    city: 'București',
    country: 'RO',
    lat: 44.4268,
    lng: 26.1025,
    timeZone: 'Europe/Bucharest',
    postalCode: '061401',
    normalizedAddress: 'București Vest Industrial Park, 061401 București, RO',
  },
  'rotterdam|nl': {
    city: 'Rotterdam',
    country: 'NL',
    lat: 51.9225,
    lng: 4.4792,
    timeZone: 'Europe/Amsterdam',
    postalCode: '3199',
    normalizedAddress: 'Maasvlakte II Truck Gate, 3199 Rotterdam, NL',
  },
  'poznan|pl': {
    city: 'Poznań',
    country: 'PL',
    lat: 52.4064,
    lng: 16.9252,
    timeZone: 'Europe/Warsaw',
    postalCode: '62-023',
    normalizedAddress: 'CLIP Logistics Hub Swarzędz, 62-023 Poznań, PL',
  },
  'prague|cz': {
    city: 'Praha',
    country: 'CZ',
    lat: 50.0755,
    lng: 14.4378,
    timeZone: 'Europe/Prague',
    postalCode: '19300',
    normalizedAddress: 'P3 Prague Horní Počernice, 19300 Praha, CZ',
  },
  'praha|cz': {
    city: 'Praha',
    country: 'CZ',
    lat: 50.0755,
    lng: 14.4378,
    timeZone: 'Europe/Prague',
    postalCode: '19300',
    normalizedAddress: 'P3 Prague Horní Počernice, 19300 Praha, CZ',
  },
  'belgrade|rs': {
    city: 'Beograd',
    country: 'RS',
    lat: 44.7866,
    lng: 20.4489,
    timeZone: 'Europe/Belgrade',
    postalCode: '11070',
    normalizedAddress: 'Dobanovci Cargo Hub, 11070 Beograd, RS',
  },
  'ruse|bg': {
    city: 'Ruse',
    country: 'BG',
    lat: 43.8356,
    lng: 25.9657,
    timeZone: 'Europe/Sofia',
    postalCode: '7000',
    normalizedAddress: 'Danube Bridge Checkpoint, 7000 Ruse, BG',
  },
  'giurgiu|ro': {
    city: 'Giurgiu',
    country: 'RO',
    lat: 43.9037,
    lng: 25.9699,
    timeZone: 'Europe/Bucharest',
    postalCode: '080015',
    normalizedAddress: 'Vama Giurgiu Freight Gate, 080015 Giurgiu, RO',
  },
};

const AMBIGUOUS_CITIES: Record<string, GeocodingCandidate[]> = {
  frankfurt: [
    {
      candidateId: 'fix-ffm-main',
      label: 'Frankfurt am Main (Hessen, DE)',
      normalizedAddress: 'CargoCity Süd Tor 26, 60549 Frankfurt am Main, DE',
      city: 'Frankfurt am Main',
      region: 'Hessen',
      postalCode: '60549',
      countryCode: 'DE',
      timeZone: 'Europe/Berlin',
      lat: 50.0379,
      lng: 8.5622,
      precision: 'GATE_EXACT',
      confidence: 0.78,
    },
    {
      candidateId: 'fix-ffo-oder',
      label: 'Frankfurt (Oder) (Brandenburg, DE)',
      normalizedAddress: 'GVZ Frankfurt (Oder), 15236 Frankfurt (Oder), DE',
      city: 'Frankfurt (Oder)',
      region: 'Brandenburg',
      postalCode: '15236',
      countryCode: 'DE',
      timeZone: 'Europe/Berlin',
      lat: 52.3471,
      lng: 14.5506,
      precision: 'GATE_EXACT',
      confidence: 0.76,
    },
  ],
  neustadt: [
    {
      candidateId: 'fix-neu-weinstrasse',
      label: 'Neustadt an der Weinstraße (RP, DE)',
      normalizedAddress: '67433 Neustadt an der Weinstraße, DE',
      city: 'Neustadt an der Weinstraße',
      region: 'Rheinland-Pfalz',
      postalCode: '67433',
      countryCode: 'DE',
      timeZone: 'Europe/Berlin',
      lat: 49.3501,
      lng: 8.1388,
      precision: 'CITY_APPROXIMATE',
      confidence: 0.65,
    },
    {
      candidateId: 'fix-neu-donau',
      label: 'Neustadt an der Donau (BY, DE)',
      normalizedAddress: '93333 Neustadt an der Donau, DE',
      city: 'Neustadt an der Donau',
      region: 'Bayern',
      postalCode: '93333',
      countryCode: 'DE',
      timeZone: 'Europe/Berlin',
      lat: 48.8047,
      lng: 11.7689,
      precision: 'CITY_APPROXIMATE',
      confidence: 0.64,
    },
  ],
};

function stripDiacritics(val: string): string {
  return val
    .replace(/İ/g, 'I')
    .replace(/ı/g, 'i')
    .replace(/Ş/g, 'S')
    .replace(/ş/g, 's')
    .replace(/Ğ/g, 'G')
    .replace(/ğ/g, 'g')
    .replace(/Ü/g, 'U')
    .replace(/ü/g, 'u')
    .replace(/Ö/g, 'O')
    .replace(/ö/g, 'o')
    .replace(/Ç/g, 'C')
    .replace(/ç/g, 'c')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function lookupPlace(loc: RoutingLocationInput): FixturePlace | null {
  const addrNorm = normalizeText(stripDiacritics(loc.addressLine ?? ''));
  if (addrNorm.includes('hadimkoy') || addrNorm.includes('hadımköy')) return FIXTURE_PLACES['hadimkoy|tr'];
  if (addrNorm.includes('tuzla')) return FIXTURE_PLACES['tuzla|tr'];
  const cityKey = normalizeText(stripDiacritics(loc.city ?? ''));
  const countryKey = normalizeText(loc.country ?? '');
  if (cityKey && countryKey && FIXTURE_PLACES[`${cityKey}|${countryKey}`]) {
    return FIXTURE_PLACES[`${cityKey}|${countryKey}`];
  }
  if (cityKey) {
    const match = Object.entries(FIXTURE_PLACES).find(([k]) => k.startsWith(`${cityKey}|`));
    if (match) return match[1];
  }
  return null;
}

export interface FixtureFaultOptions {
  simulatedDelayMs?: number;
  failWithCode?: 'TIMEOUT' | 'RATE_LIMITED' | 'AUTH_ERROR' | 'UPSTREAM_ERROR';
  failAttemptsRemaining?: number;
}

/**
 * Deterministic test & demo routing adapter (`FIXTURE`).
 * NEVER uses Haversine or straight-line fallback.
 * Returns multi-vertex corridor geometries, country breakdowns, and structured toll events for fixture corridors;
 * unknown corridors explicitly return DATA_COVERAGE_UNAVAILABLE -> UNAVAILABLE.
 */
export class FixtureRoutingAdapter implements RoutingProviderAdapter {
  readonly providerId = 'FIXTURE' as const;
  readonly providerVersion = 'fixture-test-demo-v0.9';
  private fault: FixtureFaultOptions;

  constructor(fault: FixtureFaultOptions = {}) {
    this.fault = { ...fault };
  }

  setFault(fault: FixtureFaultOptions): void {
    this.fault = { ...fault };
  }

  getCapability(): ProviderCapability {
    return {
      ...DEFAULT_PROVIDER_CAPABILITIES.FIXTURE,
      configured: true,
    };
  }

  private async maybeInjectFault(signal: AbortSignal): Promise<void> {
    if (this.fault.simulatedDelayMs && this.fault.simulatedDelayMs > 0) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, this.fault.simulatedDelayMs);
        signal.addEventListener('abort', () => {
          clearTimeout(timer);
          reject(new RoutingProviderError('TIMEOUT', 'FIXTURE', 'Fixture simulated timeout', true, 504));
        }, { once: true });
      });
    }
    if (this.fault.failWithCode && (this.fault.failAttemptsRemaining === undefined || this.fault.failAttemptsRemaining > 0)) {
      if (this.fault.failAttemptsRemaining !== undefined) {
        this.fault.failAttemptsRemaining -= 1;
      }
      const c = this.fault.failWithCode;
      throw new RoutingProviderError(
        c,
        'FIXTURE',
        `Fixture simulated ${c}`,
        c === 'TIMEOUT' || c === 'RATE_LIMITED' || c === 'UPSTREAM_ERROR',
        c === 'AUTH_ERROR' ? 401 : c === 'RATE_LIMITED' ? 429 : c === 'TIMEOUT' ? 504 : 502,
      );
    }
  }

  async geocode(location: RoutingLocationInput, signal: AbortSignal): Promise<AdapterGeocodeResult> {
    await this.maybeInjectFault(signal);
    const nowIso = location.updatedAt ?? '2026-12-11T12:00:00Z';
    const cityNorm = normalizeText(stripDiacritics(location.city ?? location.addressLine ?? ''));

    // Ambiguous city handling (R04)
    for (const [ambKey, candidates] of Object.entries(AMBIGUOUS_CITIES)) {
      if (cityNorm === ambKey && !location.selectedAlternativeId) {
        const resolved: ResolvedLocation = {
          id: location.id ?? null,
          kind: location.kind,
          source: 'FIXTURE_GEOCODER',
          precision: 'UNVERIFIED',
          geocodingProvider: 'FIXTURE',
          verificationStatus: 'AMBIGUOUS',
          updatedAt: nowIso,
          countryCode: location.country ?? null,
          city: location.city ?? null,
          postalCode: location.postalCode ?? null,
          timeZone: null,
          confidence: 0.65,
          originalAddress: [location.addressLine, location.city, location.country].filter(Boolean).join(', ') || null,
          normalizedAddress: null,
          lat: null,
          lng: null,
          gateLat: null,
          gateLng: null,
          gateOperationalOffsetM: null,
          doorToDoorVerified: false,
          approximateWarning: true,
          alternatives: candidates,
        };
        return { status: 'AMBIGUOUS', location: resolved, alternatives: candidates, warnings: ['AMBIGUOUS_LOCATION_SELECTION_REQUIRED'] };
      }
      if (location.selectedAlternativeId) {
        const picked = candidates.find(c => c.candidateId === location.selectedAlternativeId);
        if (picked) {
          const resolved: ResolvedLocation = {
            id: location.id ?? null,
            kind: location.kind,
            source: 'FIXTURE_GEOCODER',
            precision: picked.precision,
            geocodingProvider: 'FIXTURE',
            verificationStatus: 'USER_CONFIRMED',
            updatedAt: nowIso,
            countryCode: picked.countryCode,
            city: picked.city,
            postalCode: picked.postalCode,
            timeZone: picked.timeZone,
            confidence: picked.confidence,
            originalAddress: [location.addressLine, location.city, location.country].filter(Boolean).join(', ') || null,
            normalizedAddress: picked.normalizedAddress,
            lat: picked.lat,
            lng: picked.lng,
            gateLat: picked.lat,
            gateLng: picked.lng,
            gateOperationalOffsetM: 0,
            doorToDoorVerified: picked.precision !== 'CITY_APPROXIMATE',
            approximateWarning: picked.precision === 'CITY_APPROXIMATE',
            alternatives: candidates,
          };
          return {
            status: picked.precision === 'CITY_APPROXIMATE' ? 'APPROXIMATE' : 'RESOLVED',
            location: resolved,
            alternatives: candidates,
            warnings: picked.precision === 'CITY_APPROXIMATE' ? ['CITY_LEVEL_APPROXIMATE_LOCATION'] : [],
          };
        }
      }
    }

    // Direct coordinates / map pin
    if (location.lat != null && location.lng != null) {
      const resolved: ResolvedLocation = {
        id: location.id ?? null,
        kind: location.kind,
        source: location.source ?? 'USER_MAP_PIN',
        precision: location.gateLat != null ? 'GATE_EXACT' : location.userConfirmedPin ? 'BUILDING_ROOFTOP' : 'STREET_SEGMENT',
        geocodingProvider: 'FIXTURE',
        verificationStatus: location.userConfirmedPin ? 'USER_CONFIRMED' : 'VERIFIED',
        updatedAt: nowIso,
        countryCode: location.country ?? null,
        city: location.city ?? null,
        postalCode: location.postalCode ?? null,
        timeZone: location.timeZone ?? null,
        confidence: 0.99,
        originalAddress: location.addressLine ?? null,
        normalizedAddress: location.addressLine ?? `${location.lat.toFixed(4)}, ${location.lng.toFixed(4)}`,
        lat: location.lat,
        lng: location.lng,
        gateLat: location.gateLat ?? null,
        gateLng: location.gateLng ?? null,
        gateOperationalOffsetM: location.gateLat != null ? 180 : null,
        doorToDoorVerified: true,
        approximateWarning: false,
        alternatives: [],
      };
      return { status: 'RESOLVED', location: resolved, alternatives: [], warnings: [] };
    }

    const place = lookupPlace(location);
    if (!place) {
      const unavail: ResolvedLocation = {
        id: location.id ?? null,
        kind: location.kind,
        source: 'FIXTURE_GEOCODER',
        precision: 'UNVERIFIED',
        geocodingProvider: 'FIXTURE',
        verificationStatus: 'UNVERIFIED',
        updatedAt: nowIso,
        countryCode: location.country ?? null,
        city: location.city ?? null,
        postalCode: location.postalCode ?? null,
        timeZone: null,
        confidence: null,
        originalAddress: [location.addressLine, location.city, location.country].filter(Boolean).join(', ') || null,
        normalizedAddress: null,
        lat: null,
        lng: null,
        gateLat: null,
        gateLng: null,
        gateOperationalOffsetM: null,
        doorToDoorVerified: false,
        approximateWarning: true,
        alternatives: [],
      };
      return { status: 'UNAVAILABLE', location: unavail, alternatives: [], warnings: ['GEOCODING_CORRIDOR_NOT_IN_FIXTURE'] };
    }

    const isCityOnly = !location.addressLine && !location.postalCode && location.kind === 'CITY_COUNTRY';
    const hasGate = place.gateLat !== undefined && place.gateLng !== undefined;
    const gateOffset = hasGate ? 420 : null;

    const resolved: ResolvedLocation = {
      id: location.id ?? null,
      kind: location.kind,
      source: 'FIXTURE_GEOCODER',
      precision: isCityOnly ? 'CITY_APPROXIMATE' : hasGate ? 'GATE_EXACT' : 'BUILDING_ROOFTOP',
      geocodingProvider: 'FIXTURE',
      verificationStatus: isCityOnly ? 'APPROXIMATE' : 'VERIFIED',
      updatedAt: nowIso,
      countryCode: place.country,
      city: place.city,
      postalCode: place.postalCode,
      timeZone: place.timeZone,
      confidence: isCityOnly ? 0.72 : 0.96,
      originalAddress: [location.addressLine, location.city, location.country].filter(Boolean).join(', ') || place.city,
      normalizedAddress: place.normalizedAddress,
      lat: place.lat,
      lng: place.lng,
      gateLat: place.gateLat ?? null,
      gateLng: place.gateLng ?? null,
      gateOperationalOffsetM: gateOffset,
      doorToDoorVerified: !isCityOnly,
      approximateWarning: isCityOnly,
      alternatives: [{
        candidateId: `fix-${normalizeText(stripDiacritics(place.city))}`,
        label: place.normalizedAddress,
        normalizedAddress: place.normalizedAddress,
        city: place.city,
        region: null,
        postalCode: place.postalCode,
        countryCode: place.country,
        timeZone: place.timeZone,
        lat: place.lat,
        lng: place.lng,
        precision: isCityOnly ? 'CITY_APPROXIMATE' : 'GATE_EXACT',
        confidence: isCityOnly ? 0.72 : 0.96,
      }],
    };

    return {
      status: isCityOnly ? 'APPROXIMATE' : 'RESOLVED',
      location: resolved,
      alternatives: resolved.alternatives,
      warnings: isCityOnly ? ['CITY_LEVEL_APPROXIMATE_LOCATION'] : [],
    };
  }

  async calculateTruckLeg(input: AdapterRouteLegInput, signal: AbortSignal): Promise<AdapterRouteLegResult> {
    await this.maybeInjectFault(signal);

    const oCity = normalizeText(stripDiacritics(input.origin.city ?? ''));
    const dCity = normalizeText(stripDiacritics(input.destination.city ?? ''));
    const oAddr = normalizeText(stripDiacritics(input.origin.originalAddress ?? input.origin.normalizedAddress ?? ''));
    const dAddr = normalizeText(stripDiacritics(input.destination.originalAddress ?? input.destination.normalizedAddress ?? ''));
    const key = `${oCity}->${dCity}`;
    const nowIso = '2026-12-11T12:00:00Z';
    const vClass = `${input.profile.combinationType}:${input.profile.euroClass}:${input.profile.co2Class}`;
    const isLoaded = input.profile.payloadKg > 0;

    // Helper for toll events
    const mkToll = (
      id: string,
      country: string,
      operator: string,
      chargeType: TollChargeEvent['chargeType'],
      amount: string | null,
      currency: 'EUR' | 'TRY' | 'USD' | 'GBP',
      coverageStatus: TollChargeEvent['coverageStatus'],
      chargeKey?: string,
      crossingAt?: string,
    ): TollChargeEvent => ({
      chargeEventId: id,
      chargeKey: chargeKey ?? `${country}-${operator}`,
      country,
      operator,
      chargeType,
      segmentId: null,
      crossingAt: crossingAt ?? input.departureAtIso,
      vehicleClass: vClass,
      amount,
      currency,
      normalizedAmount: null,
      normalizedCurrency: input.currency,
      taxBasis: 'NET',
      tariffVersion: 'fixture-2026.12',
      source: 'FIXTURE_SYNTHETIC_TARIFF',
      calculatedAt: nowIso,
      coverageStatus,
      vignetteOwnership: chargeType === 'VIGNETTE' ? 'NEW_PURCHASE_REQUIRED' : 'NOT_APPLICABLE',
      vignetteValidityWindow:
        chargeType === 'VIGNETTE'
          ? { from: '2026-12-01T00:00:00Z', to: '2026-12-31T23:59:59Z' }
          : null,
      additionalCashOutflow: null,
      accountingAllocatedAmount: null,
      isParentSummary: false,
      manualOverride: null,
    });

    // Check height/weight violation helper for Alpine/Brenner/tunnel corridors
    const restrictionSignals: AdapterRawRouteAlternative['restrictionSignals'] = [];
    if (input.profile.totalHeightMm !== null && input.profile.totalHeightMm > 4000) {
      restrictionSignals.push({
        dimension: 'HEIGHT',
        severity: 'VIOLATION',
        code: 'MAX_HEIGHT_4000MM_EXCEEDED',
        countryCode: input.destination.countryCode ?? 'AT',
        segmentId: 'seg-height-limit',
        limitValue: '4000 mm',
        vehicleValue: `${input.profile.totalHeightMm} mm`,
        message: 'Vehicle height exceeds 4.00 m corridor bridge/tunnel clearance.',
      });
    }
    if (
      input.profile.actualTotalCombinationKg !== null
      && input.profile.technicalMaxCombinationKg !== null
      && input.profile.actualTotalCombinationKg > input.profile.technicalMaxCombinationKg
    ) {
      restrictionSignals.push({
        dimension: 'WEIGHT',
        severity: 'VIOLATION',
        code: 'MAX_COMBINATION_WEIGHT_EXCEEDED',
        countryCode: input.destination.countryCode ?? 'DE',
        segmentId: 'seg-weight-limit',
        limitValue: `${input.profile.technicalMaxCombinationKg} kg`,
        vehicleValue: `${input.profile.actualTotalCombinationKg} kg`,
        message: 'Combination gross weight exceeds legal corridor limit.',
      });
    }

    // 1) Same-city distinct addresses (R02): Istanbul Hadimkoy <-> Tuzla (52 km, NOT 0 km!)
    if (oCity === 'istanbul' && dCity === 'istanbul') {
      if (oAddr !== dAddr || oAddr.includes('hadimkoy') || dAddr.includes('tuzla')) {
        const isGateDiff = (oAddr.includes('hadimkoy') && dAddr.includes('tuzla')) || (oAddr.includes('tuzla') && dAddr.includes('hadimkoy'));
        const km = isGateDiff ? 64 : 18;
        const mins = isGateDiff ? 78 : 28;
        const alt: AdapterRawRouteAlternative = {
          providerRouteId: 'fix-ist-intra',
          label: 'İstanbul Kuzey Marmara / D-100 Bağlantısı',
          distanceKm: km,
          drivingMinutes: mins,
          geometry: [
            [28.6251, 41.0665],
            [28.89, 41.15],
            [29.15, 41.09],
            [29.3102, 40.8211],
          ],
          segments: [{
            segmentId: 'seg-ist-1',
            sequence: 0,
            countryCode: 'TR',
            roadName: 'O-7 Kuzey Marmara Otoyolu',
            roadClass: 'MOTORWAY',
            isTollRoad: true,
            distanceKm: km,
            drivingMinutes: mins,
            trafficDelayIncludedInEta: false,
            trafficDelayMinutesIncluded: 0,
            elevationGainM: 210,
            averageGradePct: 1.4,
            borderWaitMinutes: null,
          }],
          countryStats: [{ countryCode: 'TR', distanceKm: km, tollRoadKm: km, freeRoadKm: 0, unknownTollKm: km }],
          tollEvents: [mkToll('tr-yss-unknown', 'TR', 'ICA / KGM', 'BRIDGE', null, 'TRY', 'UNAVAILABLE', 'TR-YSS-UNKNOWN')],
          restrictionSignals,
          checkedDimensions: ['HEIGHT', 'WIDTH', 'LENGTH', 'WEIGHT'],
          warnings: ['SAME_CITY_DIFFERENT_ADDRESS_NON_ZERO_KM'],
        };
        return { providerId: 'FIXTURE', providerVersion: this.providerVersion, dataSourceKind: 'FIXTURE_SYNTHETIC', alternatives: [alt] };
      }
    }

    // 2) Verified free-road German corridor (R14): Hamburg <-> Bremen
    if (key === 'hamburg->bremen' || key === 'bremen->hamburg') {
      const alt: AdapterRawRouteAlternative = {
        providerRouteId: 'fix-hh-hb-free',
        label: 'A1 / B75 Toll-Exempt Regional Corridor',
        distanceKm: 124,
        drivingMinutes: 108,
        geometry: key === 'hamburg->bremen'
          ? [[9.9937, 53.5511], [9.45, 53.32], [8.8017, 53.0793]]
          : [[8.8017, 53.0793], [9.45, 53.32], [9.9937, 53.5511]],
        segments: [{
          segmentId: 'seg-de-free-1',
          sequence: 0,
          countryCode: 'DE',
          roadName: 'B75 Bundesstraße (Mautfrei)',
          roadClass: 'TRUNK',
          isTollRoad: false,
          distanceKm: 124,
          drivingMinutes: 108,
          trafficDelayIncludedInEta: false,
          trafficDelayMinutesIncluded: 0,
          elevationGainM: 45,
          averageGradePct: 0.3,
          borderWaitMinutes: null,
        }],
        countryStats: [{ countryCode: 'DE', distanceKm: 124, tollRoadKm: 0, freeRoadKm: 124, unknownTollKm: 0, explicitlyVerifiedFree: true }],
        tollEvents: [],
        restrictionSignals,
        checkedDimensions: ['HEIGHT', 'WIDTH', 'LENGTH', 'WEIGHT', 'AXLE_LOAD', 'TRUCK_BAN'],
        warnings: [],
      };
      return { providerId: 'FIXTURE', providerVersion: this.providerVersion, dataSourceKind: 'FIXTURE_SYNTHETIC', alternatives: [alt] };
    }

    // 3) Double bridge crossing corridor (R16): Ruse <-> Giurgiu loop / Danube Bridge twice
    if (key === 'ruse->giurgiu' || key === 'giurgiu->ruse') {
      const alt: AdapterRawRouteAlternative = {
        providerRouteId: 'fix-danube-double',
        label: 'Danube Bridge Dual-Crossing Corridor',
        distanceKm: 42,
        drivingMinutes: 58,
        geometry: [[25.9657, 43.8356], [25.971, 43.882], [25.9699, 43.9037]],
        segments: [
          {
            segmentId: 'seg-bg-bridge',
            sequence: 0,
            countryCode: 'BG',
            roadName: 'Danube Bridge Outbound',
            roadClass: 'TRUNK',
            isTollRoad: true,
            distanceKm: 21,
            drivingMinutes: 29,
            trafficDelayIncludedInEta: false,
            trafficDelayMinutesIncluded: 0,
            elevationGainM: 20,
            averageGradePct: 0.5,
            borderWaitMinutes: 25,
          },
          {
            segmentId: 'seg-ro-bridge',
            sequence: 1,
            countryCode: 'RO',
            roadName: 'Podul Prieteniei Return',
            roadClass: 'TRUNK',
            isTollRoad: true,
            distanceKm: 21,
            drivingMinutes: 29,
            trafficDelayIncludedInEta: false,
            trafficDelayMinutesIncluded: 0,
            elevationGainM: 20,
            averageGradePct: 0.5,
            borderWaitMinutes: 25,
          },
        ],
        countryStats: [
          { countryCode: 'BG', distanceKm: 21, tollRoadKm: 21, freeRoadKm: 0, unknownTollKm: 0 },
          { countryCode: 'RO', distanceKm: 21, tollRoadKm: 21, freeRoadKm: 0, unknownTollKm: 0 },
        ],
        tollEvents: [
          mkToll('bridge-crossing-1', 'BG', 'Danube Bridge Authority', 'BRIDGE', '37.00', 'EUR', 'VERIFIED_PRICED', 'DANUBE_BRIDGE_CROSSING', '2026-12-11T08:00:00Z'),
          mkToll('bridge-crossing-2', 'RO', 'CNAIR Danube Bridge', 'BRIDGE', '37.00', 'EUR', 'VERIFIED_PRICED', 'DANUBE_BRIDGE_CROSSING', '2026-12-11T14:00:00Z'),
        ],
        restrictionSignals,
        checkedDimensions: ['HEIGHT', 'WIDTH', 'LENGTH', 'WEIGHT'],
        warnings: [],
      };
      return { providerId: 'FIXTURE', providerVersion: this.providerVersion, dataSourceKind: 'FIXTURE_SYNTHETIC', alternatives: [alt] };
    }

    // 4) Single-alternative corridor (R11): Sofia -> Plovdiv (must return strictly 1 alternative!)
    if (key === 'sofia->plovdiv' || key === 'plovdiv->sofia') {
      const alt: AdapterRawRouteAlternative = {
        providerRouteId: 'fix-sof-pdv-single',
        label: 'A1 Trakia Motorway (Single Verified Corridor)',
        distanceKm: 146,
        drivingMinutes: 112,
        geometry: key === 'sofia->plovdiv'
          ? [[23.3219, 42.6977], [24.05, 42.42], [24.7453, 42.1354]]
          : [[24.7453, 42.1354], [24.05, 42.42], [23.3219, 42.6977]],
        segments: [{
          segmentId: 'seg-bg-a1',
          sequence: 0,
          countryCode: 'BG',
          roadName: 'A1 Trakia',
          roadClass: 'MOTORWAY',
          isTollRoad: true,
          distanceKm: 146,
          drivingMinutes: 112,
          trafficDelayIncludedInEta: false,
          trafficDelayMinutesIncluded: 0,
          elevationGainM: 420,
          averageGradePct: 1.1,
          borderWaitMinutes: null,
        }],
        countryStats: [{ countryCode: 'BG', distanceKm: 146, tollRoadKm: 146, freeRoadKm: 0, unknownTollKm: 0 }],
        tollEvents: [mkToll('bg-toll-a1', 'BG', 'BGTOLL', 'DISTANCE_TOLL', isLoaded ? '29.20' : '21.90', 'EUR', 'VERIFIED_PRICED')],
        restrictionSignals,
        checkedDimensions: ['HEIGHT', 'WIDTH', 'LENGTH', 'WEIGHT', 'AXLE_LOAD'],
        warnings: [],
      };
      return { providerId: 'FIXTURE', providerVersion: this.providerVersion, dataSourceKind: 'FIXTURE_SYNTHETIC', alternatives: [alt] };
    }

    // 5) Istanbul <-> Ankara (Domestic TR corridor; TR tolls unavailable/unverified unless provided)
    if (key === 'istanbul->ankara' || key === 'ankara->istanbul') {
      const pts: Array<[number, number]> = key === 'istanbul->ankara'
        ? [[28.9784, 41.0082], [29.92, 40.76], [31.16, 40.73], [32.8597, 39.9334]]
        : [[32.8597, 39.9334], [31.16, 40.73], [29.92, 40.76], [28.9784, 41.0082]];
      const altFast: AdapterRawRouteAlternative = {
        providerRouteId: 'fix-ist-ank-o4',
        label: 'O-4 Anadolu Otoyolu (Kamyon Ağı)',
        distanceKm: 452,
        drivingMinutes: 365,
        geometry: pts,
        segments: [{
          segmentId: 'seg-tr-o4',
          sequence: 0,
          countryCode: 'TR',
          roadName: 'O-4 Anadolu Otoyolu',
          roadClass: 'MOTORWAY',
          isTollRoad: true,
          distanceKm: 452,
          drivingMinutes: 365,
          trafficDelayIncludedInEta: false,
          trafficDelayMinutesIncluded: 0,
          elevationGainM: 1240,
          averageGradePct: 2.1,
          borderWaitMinutes: null,
        }],
        countryStats: [{ countryCode: 'TR', distanceKm: 452, tollRoadKm: 452, freeRoadKm: 0, unknownTollKm: 452 }],
        tollEvents: [mkToll('tr-o4-unavail', 'TR', 'KGM / Otoyol A.Ş.', 'DISTANCE_TOLL', null, 'TRY', 'UNAVAILABLE')],
        restrictionSignals,
        checkedDimensions: ['HEIGHT', 'WIDTH', 'LENGTH', 'WEIGHT'],
        warnings: ['TOLL_COVERAGE_UNVERIFIED_FOR_TR'],
      };
      return { providerId: 'FIXTURE', providerVersion: this.providerVersion, dataSourceKind: 'FIXTURE_SYNTHETIC', alternatives: [altFast] };
    }

    // 6) Munich <-> Lyon (3 distinct EU alternatives: R10 + R12 + R18 multi-currency CHF/EUR)
    if (key === 'munchen->lyon' || key === 'munich->lyon' || key === 'lyon->munchen' || key === 'lyon->munich') {
      const fwd = oCity === 'munchen' || oCity === 'munich';
      const loadedFactor = isLoaded ? 1.12 : 0.92;
      const euroDiscount = input.profile.euroClass === 'EURO_6' ? 1.0 : 1.22;
      const calcToll = (base: number) => (base * loadedFactor * euroDiscount).toFixed(2);

      // Alt 1: Fastest via Stuttgart - Karlsruhe - Mulhouse (DE + FR) -> 762 km, 520 min, higher FR toll
      const alt1: AdapterRawRouteAlternative = {
        providerRouteId: 'fix-muc-lys-fast',
        label: 'A8 / A5 / A36 (Karlsruhe–Mulhouse)',
        distanceKm: 762,
        drivingMinutes: 520,
        geometry: fwd
          ? [[11.582, 48.1351], [9.1829, 48.7758], [8.4037, 49.0069], [7.3359, 47.7508], [4.8357, 45.764]]
          : [[4.8357, 45.764], [7.3359, 47.7508], [8.4037, 49.0069], [9.1829, 48.7758], [11.582, 48.1351]],
        segments: [
          {
            segmentId: 'seg-de-a8',
            sequence: 0,
            countryCode: 'DE',
            roadName: 'A8 / A5',
            roadClass: 'MOTORWAY',
            isTollRoad: true,
            distanceKm: 365,
            drivingMinutes: 255,
            trafficDelayIncludedInEta: false,
            trafficDelayMinutesIncluded: 0,
            elevationGainM: 610,
            averageGradePct: 1.3,
            borderWaitMinutes: null,
          },
          {
            segmentId: 'seg-fr-a36',
            sequence: 1,
            countryCode: 'FR',
            roadName: 'A36 / A39 / A42',
            roadClass: 'MOTORWAY',
            isTollRoad: true,
            distanceKm: 397,
            drivingMinutes: 265,
            trafficDelayIncludedInEta: false,
            trafficDelayMinutesIncluded: 0,
            elevationGainM: 540,
            averageGradePct: 1.1,
            borderWaitMinutes: null,
          },
        ],
        countryStats: [
          { countryCode: 'DE', distanceKm: 365, tollRoadKm: 365, freeRoadKm: 0, unknownTollKm: 0 },
          { countryCode: 'FR', distanceKm: 397, tollRoadKm: 397, freeRoadKm: 0, unknownTollKm: 0 },
        ],
        tollEvents: [
          mkToll('de-tc-1', 'DE', 'Toll Collect', 'DISTANCE_TOLL', calcToll(127.75), 'EUR', 'VERIFIED_PRICED'),
          mkToll('fr-aprr-1', 'FR', 'APRR', 'DISTANCE_TOLL', calcToll(168.40), 'EUR', 'VERIFIED_PRICED'),
        ],
        restrictionSignals,
        checkedDimensions: ['HEIGHT', 'WIDTH', 'LENGTH', 'WEIGHT', 'AXLE_LOAD', 'TRUCK_BAN', 'ADR_TUNNEL', 'LOW_EMISSION_ZONE'],
        warnings: [],
      };

      // Alt 2: Shortest via Zurich - Geneva (DE + CH + FR) -> 718 km (shortest!), 555 min, expensive LSVA Swiss toll
      const alt2: AdapterRawRouteAlternative = {
        providerRouteId: 'fix-muc-lys-short',
        label: 'A96 / A1 CH / A40 (Zürich–Genf)',
        distanceKm: 718,
        drivingMinutes: 555,
        geometry: fwd
          ? [[11.582, 48.1351], [9.68, 47.55], [8.5417, 47.3769], [6.1432, 46.2044], [4.8357, 45.764]]
          : [[4.8357, 45.764], [6.1432, 46.2044], [8.5417, 47.3769], [9.68, 47.55], [11.582, 48.1351]],
        segments: [
          {
            segmentId: 'seg-de-a96',
            sequence: 0,
            countryCode: 'DE',
            roadName: 'A96',
            roadClass: 'MOTORWAY',
            isTollRoad: true,
            distanceKm: 192,
            drivingMinutes: 140,
            trafficDelayIncludedInEta: false,
            trafficDelayMinutesIncluded: 0,
            elevationGainM: 320,
            averageGradePct: 1.2,
            borderWaitMinutes: null,
          },
          {
            segmentId: 'seg-ch-a1',
            sequence: 1,
            countryCode: 'CH',
            roadName: 'A1 / LSVA',
            roadClass: 'MOTORWAY',
            isTollRoad: true,
            distanceKm: 356,
            drivingMinutes: 280,
            trafficDelayIncludedInEta: false,
            trafficDelayMinutesIncluded: 0,
            elevationGainM: 880,
            averageGradePct: 2.2,
            borderWaitMinutes: 25,
          },
          {
            segmentId: 'seg-fr-a40',
            sequence: 2,
            countryCode: 'FR',
            roadName: 'A40 / A42',
            roadClass: 'MOTORWAY',
            isTollRoad: true,
            distanceKm: 170,
            drivingMinutes: 135,
            trafficDelayIncludedInEta: false,
            trafficDelayMinutesIncluded: 0,
            elevationGainM: 410,
            averageGradePct: 1.7,
            borderWaitMinutes: null,
          },
        ],
        countryStats: [
          { countryCode: 'DE', distanceKm: 192, tollRoadKm: 192, freeRoadKm: 0, unknownTollKm: 0 },
          { countryCode: 'CH', distanceKm: 356, tollRoadKm: 356, freeRoadKm: 0, unknownTollKm: 0 },
          { countryCode: 'FR', distanceKm: 170, tollRoadKm: 170, freeRoadKm: 0, unknownTollKm: 0 },
        ],
        tollEvents: [
          mkToll('de-tc-2', 'DE', 'Toll Collect', 'DISTANCE_TOLL', calcToll(67.20), 'EUR', 'VERIFIED_PRICED'),
          mkToll('ch-lsva-2', 'CH', 'BAZG LSVA', 'DISTANCE_TOLL', calcToll(312.50), 'EUR', 'VERIFIED_PRICED'),
          mkToll('fr-aprr-2', 'FR', 'AREA', 'DISTANCE_TOLL', calcToll(74.80), 'EUR', 'VERIFIED_PRICED'),
        ],
        restrictionSignals,
        checkedDimensions: ['HEIGHT', 'WIDTH', 'LENGTH', 'WEIGHT', 'AXLE_LOAD', 'TRUCK_BAN', 'ADR_TUNNEL'],
        warnings: ['NON_EU_CUSTOMS_BORDER_CH'],
      };

      // Alt 3: Lowest Economic Cost (DE + FR toll-light trunk corridor) -> 788 km, 585 min, much lower toll!
      const alt3: AdapterRawRouteAlternative = {
        providerRouteId: 'fix-muc-lys-econ',
        label: 'A8 / B31 / N83 / A39 (Ekonomik Geçiş)',
        distanceKm: 788,
        drivingMinutes: 585,
        geometry: fwd
          ? [[11.582, 48.1351], [10.0, 48.4], [7.84, 48.0], [5.98, 47.24], [4.8357, 45.764]]
          : [[4.8357, 45.764], [5.98, 47.24], [7.84, 48.0], [10.0, 48.4], [11.582, 48.1351]],
        segments: [
          {
            segmentId: 'seg-de-b31',
            sequence: 0,
            countryCode: 'DE',
            roadName: 'A8 / B31',
            roadClass: 'TRUNK',
            isTollRoad: true,
            distanceKm: 382,
            drivingMinutes: 285,
            trafficDelayIncludedInEta: false,
            trafficDelayMinutesIncluded: 0,
            elevationGainM: 690,
            averageGradePct: 1.5,
            borderWaitMinutes: null,
          },
          {
            segmentId: 'seg-fr-n83',
            sequence: 1,
            countryCode: 'FR',
            roadName: 'N83 / D1083',
            roadClass: 'TRUNK',
            isTollRoad: false,
            distanceKm: 406,
            drivingMinutes: 300,
            trafficDelayIncludedInEta: false,
            trafficDelayMinutesIncluded: 0,
            elevationGainM: 480,
            averageGradePct: 1.1,
            borderWaitMinutes: null,
          },
        ],
        countryStats: [
          { countryCode: 'DE', distanceKm: 382, tollRoadKm: 240, freeRoadKm: 142, unknownTollKm: 0 },
          { countryCode: 'FR', distanceKm: 406, tollRoadKm: 0, freeRoadKm: 406, unknownTollKm: 0, explicitlyVerifiedFree: true },
        ],
        tollEvents: [
          mkToll('de-tc-3', 'DE', 'Toll Collect', 'DISTANCE_TOLL', calcToll(84.00), 'EUR', 'VERIFIED_PRICED'),
        ],
        restrictionSignals,
        checkedDimensions: ['HEIGHT', 'WIDTH', 'LENGTH', 'WEIGHT', 'AXLE_LOAD', 'TRUCK_BAN'],
        warnings: [],
      };

      const alts = input.avoidCountries.includes('CH') ? [alt1, alt3] : [alt1, alt2, alt3];
      return { providerId: 'FIXTURE', providerVersion: this.providerVersion, dataSourceKind: 'FIXTURE_SYNTHETIC', alternatives: alts };
    }

    // 7) Austria / Brenner / Innsbruck (vignette deduplication + tunnel + Go-Maut)
    if (key.includes('innsbruck') || key.includes('brenner') || key.includes('wien')) {
      const km = oCity === 'wien' || dCity === 'wien' ? 435 : 185;
      const mins = oCity === 'wien' || dCity === 'wien' ? 320 : 145;
      const alt: AdapterRawRouteAlternative = {
        providerRouteId: 'fix-at-alpine',
        label: 'ASFINAG A12 / A13 Brenner Corridor',
        distanceKm: km,
        drivingMinutes: mins,
        geometry: [[11.582, 48.1351], [11.4041, 47.2692], [11.505, 47.005]],
        segments: [{
          segmentId: 'seg-at-a13',
          sequence: 0,
          countryCode: 'AT',
          roadName: 'A12 Inntal / A13 Brenner',
          roadClass: 'MOTORWAY',
          isTollRoad: true,
          distanceKm: km,
          drivingMinutes: mins,
          trafficDelayIncludedInEta: false,
          trafficDelayMinutesIncluded: 0,
          elevationGainM: 1370,
          averageGradePct: 3.1,
          borderWaitMinutes: null,
        }],
        countryStats: [{ countryCode: 'AT', distanceKm: km, tollRoadKm: km, freeRoadKm: 0, unknownTollKm: 0 }],
        tollEvents: [
          mkToll('at-gomaut', 'AT', 'ASFINAG GO-Maut', 'DISTANCE_TOLL', (km * 0.44).toFixed(2), 'EUR', 'VERIFIED_PRICED'),
          mkToll('at-brenner', 'AT', 'ASFINAG Brenner', 'TUNNEL', '42.00', 'EUR', 'VERIFIED_PRICED'),
          // Duplicate vignette rows inside same window to test deduplication invariant R15
          mkToll('at-ro-vig-1', 'RO', 'CNAIR Rovinieta', 'VIGNETTE', '11.00', 'EUR', 'VERIFIED_PRICED', 'ROVINIETA_30D'),
          mkToll('at-ro-vig-2', 'RO', 'CNAIR Rovinieta', 'VIGNETTE', '11.00', 'EUR', 'VERIFIED_PRICED', 'ROVINIETA_30D'),
        ],
        restrictionSignals,
        checkedDimensions: ['HEIGHT', 'WIDTH', 'LENGTH', 'WEIGHT', 'AXLE_LOAD', 'ADR_TUNNEL'],
        warnings: [],
      };
      return { providerId: 'FIXTURE', providerVersion: this.providerVersion, dataSourceKind: 'FIXTURE_SYNTHETIC', alternatives: [alt] };
    }

    // 8) Istanbul <-> Munich (TR-EU flagship corridor with 3 alternatives: BG-RO-HU-AT-DE, BG-RS-HU-AT-DE, and Bucharest return leg)
    if (
      (oCity === 'istanbul' && (dCity === 'munich' || dCity === 'munchen'))
      || ((oCity === 'munich' || oCity === 'munchen') && dCity === 'istanbul')
    ) {
      const fwd = oCity === 'istanbul';
      const roRegimeEu = resolveCountryTollRegime('RO', input.departureAtIso, input.profile.actualTotalCombinationKg);
      const roEventEu = roRegimeEu.regime === 'DISTANCE_TOLL'
        ? mkToll('ro-tollro', 'RO', 'CNAIR TollRo (Fixture)', 'DISTANCE_TOLL', (520 * 0.21).toFixed(2), 'EUR', 'VERIFIED_PRICED', roRegimeEu.tariffVersion)
        : mkToll('ro-rov', 'RO', 'CNAIR Rovinieta', 'VIGNETTE', '11.00', 'EUR', 'VERIFIED_PRICED', 'ROVINIETA_7D');

      const altEu: AdapterRawRouteAlternative = {
        providerRouteId: 'fix-ist-muc-eu',
        label: 'BG–RO–HU–AT–DE (AB Koridoru)',
        distanceKm: 1965,
        drivingMinutes: 1580,
        geometry: fwd
          ? [[28.9784, 41.0082], [26.5557, 41.6771], [23.3219, 42.6977], [26.1025, 44.4268], [19.0402, 47.4979], [16.3738, 48.2082], [11.582, 48.1351]]
          : [[11.582, 48.1351], [16.3738, 48.2082], [19.0402, 47.4979], [26.1025, 44.4268], [23.3219, 42.6977], [26.5557, 41.6771], [28.9784, 41.0082]],
        segments: [
          { segmentId: 'seg-1', sequence: 0, countryCode: 'TR', roadName: 'O-3 Avrupa Otoyolu', roadClass: 'MOTORWAY', isTollRoad: true, distanceKm: 235, drivingMinutes: 190, trafficDelayIncludedInEta: false, trafficDelayMinutesIncluded: 0, elevationGainM: 420, averageGradePct: 1.0, borderWaitMinutes: 120 },
          { segmentId: 'seg-2', sequence: 1, countryCode: 'BG', roadName: 'A1 / A4 Maritsa', roadClass: 'MOTORWAY', isTollRoad: true, distanceKm: 360, drivingMinutes: 290, trafficDelayIncludedInEta: false, trafficDelayMinutesIncluded: 0, elevationGainM: 640, averageGradePct: 1.4, borderWaitMinutes: 60 },
          { segmentId: 'seg-3', sequence: 2, countryCode: 'RO', roadName: 'DN6 / A1', roadClass: 'TRUNK', isTollRoad: true, distanceKm: 520, drivingMinutes: 460, trafficDelayIncludedInEta: false, trafficDelayMinutesIncluded: 0, elevationGainM: 920, averageGradePct: 1.7, borderWaitMinutes: 45 },
          { segmentId: 'seg-4', sequence: 3, countryCode: 'HU', roadName: 'M43 / M5 / M1', roadClass: 'MOTORWAY', isTollRoad: true, distanceKm: 370, drivingMinutes: 270, trafficDelayIncludedInEta: false, trafficDelayMinutesIncluded: 0, elevationGainM: 180, averageGradePct: 0.4, borderWaitMinutes: null },
          { segmentId: 'seg-5', sequence: 4, countryCode: 'AT', roadName: 'A4 / A1 Westautobahn', roadClass: 'MOTORWAY', isTollRoad: true, distanceKm: 325, drivingMinutes: 240, trafficDelayIncludedInEta: false, trafficDelayMinutesIncluded: 0, elevationGainM: 550, averageGradePct: 1.2, borderWaitMinutes: null },
          { segmentId: 'seg-6', sequence: 5, countryCode: 'DE', roadName: 'A8', roadClass: 'MOTORWAY', isTollRoad: true, distanceKm: 155, drivingMinutes: 130, trafficDelayIncludedInEta: false, trafficDelayMinutesIncluded: 0, elevationGainM: 290, averageGradePct: 1.1, borderWaitMinutes: null },
        ],
        countryStats: [
          { countryCode: 'TR', distanceKm: 235, tollRoadKm: 235, freeRoadKm: 0, unknownTollKm: 0 },
          { countryCode: 'BG', distanceKm: 360, tollRoadKm: 360, freeRoadKm: 0, unknownTollKm: 0 },
          { countryCode: 'RO', distanceKm: 520, tollRoadKm: 520, freeRoadKm: 0, unknownTollKm: 0 },
          { countryCode: 'HU', distanceKm: 370, tollRoadKm: 370, freeRoadKm: 0, unknownTollKm: 0 },
          { countryCode: 'AT', distanceKm: 325, tollRoadKm: 325, freeRoadKm: 0, unknownTollKm: 0 },
          { countryCode: 'DE', distanceKm: 155, tollRoadKm: 155, freeRoadKm: 0, unknownTollKm: 0 },
        ],
        tollEvents: [
          mkToll('tr-o3', 'TR', 'KGM (Fixture)', 'DISTANCE_TOLL', '18.50', 'EUR', 'VERIFIED_PRICED'),
          mkToll('bg-bgtoll', 'BG', 'BGTOLL', 'DISTANCE_TOLL', '64.80', 'EUR', 'VERIFIED_PRICED'),
          roEventEu,
          mkToll('ro-bridge', 'BG', 'Danube Bridge', 'BRIDGE', '37.00', 'EUR', 'VERIFIED_PRICED'),
          mkToll('hu-hugo', 'HU', 'HU-GO', 'DISTANCE_TOLL', '118.40', 'EUR', 'VERIFIED_PRICED'),
          mkToll('at-gomaut', 'AT', 'ASFINAG', 'DISTANCE_TOLL', '143.00', 'EUR', 'VERIFIED_PRICED'),
          mkToll('de-tc', 'DE', 'Toll Collect', 'DISTANCE_TOLL', '54.25', 'EUR', 'VERIFIED_PRICED'),
        ],
        restrictionSignals,
        checkedDimensions: ['HEIGHT', 'WIDTH', 'LENGTH', 'WEIGHT', 'AXLE_LOAD', 'TRUCK_BAN', 'ADR_TUNNEL'],
        warnings: [],
      };

      const altSerbia: AdapterRawRouteAlternative = {
        providerRouteId: 'fix-ist-muc-rs',
        label: 'BG–RS–HU–AT–DE (Sırbistan Transit)',
        distanceKm: 1860,
        drivingMinutes: 1465,
        geometry: fwd
          ? [[28.9784, 41.0082], [26.5557, 41.6771], [23.3219, 42.6977], [20.4489, 44.7866], [19.0402, 47.4979], [16.3738, 48.2082], [11.582, 48.1351]]
          : [[11.582, 48.1351], [16.3738, 48.2082], [19.0402, 47.4979], [20.4489, 44.7866], [23.3219, 42.6977], [26.5557, 41.6771], [28.9784, 41.0082]],
        segments: [
          { segmentId: 'seg-rs-tr', sequence: 0, countryCode: 'TR', roadName: 'O-3', roadClass: 'MOTORWAY', isTollRoad: true, distanceKm: 235, drivingMinutes: 190, trafficDelayIncludedInEta: false, trafficDelayMinutesIncluded: 0, elevationGainM: 420, averageGradePct: 1.0, borderWaitMinutes: 120 },
          { segmentId: 'seg-rs-bg', sequence: 1, countryCode: 'BG', roadName: 'A1 / A6', roadClass: 'MOTORWAY', isTollRoad: true, distanceKm: 390, drivingMinutes: 300, trafficDelayIncludedInEta: false, trafficDelayMinutesIncluded: 0, elevationGainM: 680, averageGradePct: 1.5, borderWaitMinutes: 90 },
          { segmentId: 'seg-rs-rs', sequence: 2, countryCode: 'RS', roadName: 'A4 / A1', roadClass: 'MOTORWAY', isTollRoad: true, distanceKm: 495, drivingMinutes: 390, trafficDelayIncludedInEta: false, trafficDelayMinutesIncluded: 0, elevationGainM: 540, averageGradePct: 1.1, borderWaitMinutes: 95 },
          { segmentId: 'seg-rs-hu', sequence: 3, countryCode: 'HU', roadName: 'M5 / M1', roadClass: 'MOTORWAY', isTollRoad: true, distanceKm: 260, drivingMinutes: 195, trafficDelayIncludedInEta: false, trafficDelayMinutesIncluded: 0, elevationGainM: 120, averageGradePct: 0.3, borderWaitMinutes: null },
          { segmentId: 'seg-rs-at', sequence: 4, countryCode: 'AT', roadName: 'A4 / A1', roadClass: 'MOTORWAY', isTollRoad: true, distanceKm: 325, drivingMinutes: 240, trafficDelayIncludedInEta: false, trafficDelayMinutesIncluded: 0, elevationGainM: 550, averageGradePct: 1.2, borderWaitMinutes: null },
          { segmentId: 'seg-rs-de', sequence: 5, countryCode: 'DE', roadName: 'A8', roadClass: 'MOTORWAY', isTollRoad: true, distanceKm: 155, drivingMinutes: 150, trafficDelayIncludedInEta: false, trafficDelayMinutesIncluded: 0, elevationGainM: 290, averageGradePct: 1.1, borderWaitMinutes: null },
        ],
        countryStats: [
          { countryCode: 'TR', distanceKm: 235, tollRoadKm: 235, freeRoadKm: 0, unknownTollKm: 0 },
          { countryCode: 'BG', distanceKm: 390, tollRoadKm: 390, freeRoadKm: 0, unknownTollKm: 0 },
          { countryCode: 'RS', distanceKm: 495, tollRoadKm: 495, freeRoadKm: 0, unknownTollKm: 495 },
          { countryCode: 'HU', distanceKm: 260, tollRoadKm: 260, freeRoadKm: 0, unknownTollKm: 0 },
          { countryCode: 'AT', distanceKm: 325, tollRoadKm: 325, freeRoadKm: 0, unknownTollKm: 0 },
          { countryCode: 'DE', distanceKm: 155, tollRoadKm: 155, freeRoadKm: 0, unknownTollKm: 0 },
        ],
        tollEvents: [
          mkToll('rs-tr-o3', 'TR', 'KGM (Fixture)', 'DISTANCE_TOLL', '18.50', 'EUR', 'VERIFIED_PRICED'),
          mkToll('rs-bg', 'BG', 'BGTOLL', 'DISTANCE_TOLL', '70.20', 'EUR', 'VERIFIED_PRICED'),
          // RS tariff unknown -> UNAVAILABLE (tests R13 & R35: cannot falsely beat EU corridor!)
          mkToll('rs-putevi-unavail', 'RS', 'Putevi Srbije', 'DISTANCE_TOLL', null, 'EUR', 'UNAVAILABLE'),
          mkToll('rs-hu', 'HU', 'HU-GO', 'DISTANCE_TOLL', '83.20', 'EUR', 'VERIFIED_PRICED'),
          mkToll('rs-at', 'AT', 'ASFINAG', 'DISTANCE_TOLL', '143.00', 'EUR', 'VERIFIED_PRICED'),
          mkToll('rs-de', 'DE', 'Toll Collect', 'DISTANCE_TOLL', '54.25', 'EUR', 'VERIFIED_PRICED'),
        ],
        restrictionSignals,
        checkedDimensions: ['HEIGHT', 'WIDTH', 'LENGTH', 'WEIGHT', 'AXLE_LOAD'],
        warnings: ['NON_EU_RS_TOLL_UNVERIFIED_PARTIAL'],
      };

      const alts = input.avoidCountries.includes('RS') ? [altEu] : [altSerbia, altEu];
      return { providerId: 'FIXTURE', providerVersion: this.providerVersion, dataSourceKind: 'FIXTURE_SYNTHETIC', alternatives: alts };
    }

    // 9) Generic European/TR-EU fixture corridor lookup for demo/matching/return-load scenarios
    const CORRIDOR_TABLE: Record<string, { km: number; mins: number; countries: Array<{ code: string; km: number; tollPerKm: number; ferry?: number }> }> = {
      'istanbul->milano': { km: 1880, mins: 1640, countries: [{ code: 'TR', km: 235, tollPerKm: 0.08 }, { code: 'BG', km: 390, tollPerKm: 0.18 }, { code: 'RS', km: 495, tollPerKm: 0.14 }, { code: 'HR', km: 290, tollPerKm: 0.22 }, { code: 'SI', km: 110, tollPerKm: 0.28 }, { code: 'IT', km: 360, tollPerKm: 0.21 }] },
      'milano->istanbul': { km: 1880, mins: 1640, countries: [{ code: 'IT', km: 360, tollPerKm: 0.21 }, { code: 'SI', km: 110, tollPerKm: 0.28 }, { code: 'HR', km: 290, tollPerKm: 0.22 }, { code: 'RS', km: 495, tollPerKm: 0.14 }, { code: 'BG', km: 390, tollPerKm: 0.18 }, { code: 'TR', km: 235, tollPerKm: 0.08 }] },
      'bursa->milano': { km: 1790, mins: 1580, countries: [{ code: 'TR', km: 320, tollPerKm: 0.09 }, { code: 'BG', km: 390, tollPerKm: 0.18 }, { code: 'RS', km: 495, tollPerKm: 0.14 }, { code: 'HR', km: 245, tollPerKm: 0.22 }, { code: 'IT', km: 340, tollPerKm: 0.21 }] },
      'izmir->lyon': { km: 2240, mins: 1890, countries: [{ code: 'TR', km: 560, tollPerKm: 0.08 }, { code: 'BG', km: 390, tollPerKm: 0.18 }, { code: 'RS', km: 495, tollPerKm: 0.14 }, { code: 'HU', km: 260, tollPerKm: 0.32 }, { code: 'AT', km: 280, tollPerKm: 0.44 }, { code: 'FR', km: 255, tollPerKm: 0.36 }] },
      'tekirdag->wien': { km: 1340, mins: 1120, countries: [{ code: 'TR', km: 140, tollPerKm: 0.08 }, { code: 'BG', km: 390, tollPerKm: 0.18 }, { code: 'RO', km: 420, tollPerKm: 0.04 }, { code: 'HU', km: 280, tollPerKm: 0.32 }, { code: 'AT', km: 110, tollPerKm: 0.44 }] },
      'sakarya->poznan': { km: 1980, mins: 1620, countries: [{ code: 'TR', km: 360, tollPerKm: 0.08 }, { code: 'BG', km: 360, tollPerKm: 0.18 }, { code: 'RO', km: 480, tollPerKm: 0.04 }, { code: 'HU', km: 310, tollPerKm: 0.32 }, { code: 'PL', km: 470, tollPerKm: 0.19 }] },
      'gebze->rotterdam': { km: 2540, mins: 1960, countries: [{ code: 'TR', km: 280, tollPerKm: 0.08 }, { code: 'BG', km: 360, tollPerKm: 0.18 }, { code: 'RO', km: 520, tollPerKm: 0.04 }, { code: 'HU', km: 370, tollPerKm: 0.32 }, { code: 'AT', km: 325, tollPerKm: 0.44 }, { code: 'DE', km: 560, tollPerKm: 0.35 }, { code: 'NL', km: 125, tollPerKm: 0.09 }] },
      'konya->praha': { km: 2160, mins: 1740, countries: [{ code: 'TR', km: 680, tollPerKm: 0.08 }, { code: 'BG', km: 360, tollPerKm: 0.18 }, { code: 'RO', km: 480, tollPerKm: 0.04 }, { code: 'HU', km: 310, tollPerKm: 0.32 }, { code: 'CZ', km: 330, tollPerKm: 0.25 }] },
      'corlu->sofia': { km: 410, mins: 345, countries: [{ code: 'TR', km: 125, tollPerKm: 0.08 }, { code: 'BG', km: 285, tollPerKm: 0.18 }] },
      'edirne->budapest': { km: 980, mins: 810, countries: [{ code: 'BG', km: 360, tollPerKm: 0.18 }, { code: 'RO', km: 380, tollPerKm: 0.04 }, { code: 'HU', km: 240, tollPerKm: 0.32 }] },
      'istanbul->wien': { km: 1490, mins: 1220, countries: [{ code: 'TR', km: 235, tollPerKm: 0.08 }, { code: 'BG', km: 360, tollPerKm: 0.18 }, { code: 'RO', km: 450, tollPerKm: 0.04 }, { code: 'HU', km: 335, tollPerKm: 0.32 }, { code: 'AT', km: 110, tollPerKm: 0.44 }] },
      'wien->istanbul': { km: 1490, mins: 1220, countries: [{ code: 'AT', km: 110, tollPerKm: 0.44 }, { code: 'HU', km: 335, tollPerKm: 0.32 }, { code: 'RO', km: 450, tollPerKm: 0.04 }, { code: 'BG', km: 360, tollPerKm: 0.18 }, { code: 'TR', km: 235, tollPerKm: 0.08 }] },
      'istanbul->gebze': { km: 52, mins: 65, countries: [{ code: 'TR', km: 52, tollPerKm: 0.11 }] },
      'istanbul->corlu': { km: 118, mins: 105, countries: [{ code: 'TR', km: 118, tollPerKm: 0.08 }] },
      'istanbul->tekirdag': { km: 142, mins: 125, countries: [{ code: 'TR', km: 142, tollPerKm: 0.08 }] },
      'istanbul->bursa': { km: 158, mins: 135, countries: [{ code: 'TR', km: 158, tollPerKm: 0.24 }] },
      'istanbul->sakarya': { km: 154, mins: 130, countries: [{ code: 'TR', km: 154, tollPerKm: 0.09 }] },
      'istanbul->edirne': { km: 238, mins: 185, countries: [{ code: 'TR', km: 238, tollPerKm: 0.08 }] },
      'istanbul->izmir': { km: 482, mins: 375, countries: [{ code: 'TR', km: 482, tollPerKm: 0.18 }] },
      'istanbul->konya': { km: 664, mins: 515, countries: [{ code: 'TR', km: 664, tollPerKm: 0.07 }] },
      'munchen->milano': { km: 498, mins: 410, countries: [{ code: 'DE', km: 95, tollPerKm: 0.35 }, { code: 'AT', km: 115, tollPerKm: 0.44 }, { code: 'IT', km: 288, tollPerKm: 0.21 }] },
      'milano->munchen': { km: 498, mins: 410, countries: [{ code: 'IT', km: 288, tollPerKm: 0.21 }, { code: 'AT', km: 115, tollPerKm: 0.44 }, { code: 'DE', km: 95, tollPerKm: 0.35 }] },
      'munchen->bucuresti': { km: 1470, mins: 1160, countries: [{ code: 'DE', km: 155, tollPerKm: 0.35 }, { code: 'AT', km: 325, tollPerKm: 0.44 }, { code: 'HU', km: 370, tollPerKm: 0.32 }, { code: 'RO', km: 620, tollPerKm: 0.04 }] },
      'bucuresti->istanbul': { km: 640, mins: 560, countries: [{ code: 'RO', km: 70, tollPerKm: 0.04 }, { code: 'BG', km: 335, tollPerKm: 0.18 }, { code: 'TR', km: 235, tollPerKm: 0.08 }] },
      'wien->budapest': { km: 244, mins: 185, countries: [{ code: 'AT', km: 72, tollPerKm: 0.44 }, { code: 'HU', km: 172, tollPerKm: 0.32 }] },
      'budapest->munchen': { km: 652, mins: 480, countries: [{ code: 'HU', km: 172, tollPerKm: 0.32 }, { code: 'AT', km: 325, tollPerKm: 0.44 }, { code: 'DE', km: 155, tollPerKm: 0.35 }] },
    };

    const row = CORRIDOR_TABLE[key];
    if (!row) {
      throw new RoutingProviderError(
        'DATA_COVERAGE_UNAVAILABLE',
        'FIXTURE',
        `No verified road network corridor in FIXTURE for ${input.origin.city ?? '?'} -> ${input.destination.city ?? '?'}`,
        false,
      );
    }

    const oLng = input.origin.gateLng ?? input.origin.lng ?? 0;
    const oLat = input.origin.gateLat ?? input.origin.lat ?? 0;
    const dLng = input.destination.gateLng ?? input.destination.lng ?? 0;
    const dLat = input.destination.gateLat ?? input.destination.lat ?? 0;
    const midLng = Number(((oLng + dLng) / 2 + 0.35).toFixed(4));
    const midLat = Number(((oLat + dLat) / 2 + 0.22).toFixed(4));

    const segments: AdapterRawRouteAlternative['segments'] = [];
    const countryStats: AdapterRawRouteAlternative['countryStats'] = [];
    const tollEvents: TollChargeEvent[] = [];

    let idx = 0;
    for (const c of row.countries) {
      const segMins = Math.max(10, Math.round((c.km / row.km) * row.mins));
      segments.push({
        segmentId: `fix-seg-${idx}`,
        sequence: idx,
        countryCode: c.code,
        roadName: `${c.code} Freight Corridor`,
        roadClass: 'MOTORWAY',
        isTollRoad: c.tollPerKm > 0,
        distanceKm: c.km,
        drivingMinutes: segMins,
        trafficDelayIncludedInEta: false,
        trafficDelayMinutesIncluded: 0,
        elevationGainM: Math.round(c.km * 1.1),
        averageGradePct: 1.0,
        borderWaitMinutes: idx < row.countries.length - 1 ? 30 : null,
      });
      countryStats.push({
        countryCode: c.code,
        distanceKm: c.km,
        tollRoadKm: c.km,
        freeRoadKm: 0,
        unknownTollKm: 0,
      });
      const countryRegime = resolveCountryTollRegime(c.code, input.departureAtIso, input.profile.actualTotalCombinationKg);
      const isRoVignette = c.code === 'RO' && countryRegime.regime === 'VIGNETTE';
      const isNlVignette = c.code === 'NL' && countryRegime.regime === 'VIGNETTE';
      const effectiveRate = c.code === 'RO' && countryRegime.regime === 'DISTANCE_TOLL'
        ? 0.21
        : c.code === 'NL' && countryRegime.regime === 'DISTANCE_TOLL'
          ? 0.20
          : c.tollPerKm;
      const tollAmt = (c.km * effectiveRate).toFixed(2);
      tollEvents.push(
        mkToll(
          `fix-${key}-${c.code}-${idx}`,
          c.code,
          countryRegime.operator !== c.code && countryRegime.operator !== 'UNKNOWN' ? `${countryRegime.operator} (Fixture)` : `${c.code} Operator (Fixture)`,
          isRoVignette || isNlVignette ? 'VIGNETTE' : 'DISTANCE_TOLL',
          isRoVignette ? '11.00' : isNlVignette ? '12.00' : tollAmt,
          'EUR',
          'VERIFIED_PRICED',
          isRoVignette ? 'ROVINIETA_7D' : countryRegime.tariffVersion,
        ),
      );
      idx += 1;
    }

    const alternatives: AdapterRawRouteAlternative[] = [{
      providerRouteId: `fix-${key}-1`,
      label: `${input.origin.city ?? 'Start'} → ${input.destination.city ?? 'End'} (Fixture Truck Network)`,
      distanceKm: row.km,
      drivingMinutes: row.mins,
      geometry: [[oLng, oLat], [midLng, midLat], [dLng, dLat]],
      segments,
      countryStats,
      tollEvents,
      restrictionSignals,
      checkedDimensions: ['HEIGHT', 'WIDTH', 'LENGTH', 'WEIGHT', 'AXLE_LOAD'],
      warnings: [],
    }];

    // If Istanbul <-> Milano and ferry not avoided, offer Trieste Ro-Ro ferry alternative
    if ((key === 'istanbul->milano' || key === 'milano->istanbul') && !input.avoidFerry) {
      alternatives.push({
        providerRouteId: `fix-${key}-ferry`,
        label: 'Pendik–Trieste Ro-Ro Feribot + A4 Otoyolu',
        distanceKm: 620,
        drivingMinutes: 1980,
        geometry: key === 'istanbul->milano'
          ? [[29.24, 40.87], [13.78, 45.65], [9.19, 45.4642]]
          : [[9.19, 45.4642], [13.78, 45.65], [29.24, 40.87]],
        segments: [
          {
            segmentId: 'seg-roro-1',
            sequence: 0,
            countryCode: 'IT',
            roadName: 'Ro-Ro Pendik–Trieste Maritime Line',
            roadClass: 'FERRY',
            isTollRoad: true,
            distanceKm: 205,
            drivingMinutes: 1680,
            trafficDelayIncludedInEta: false,
            trafficDelayMinutesIncluded: 0,
            elevationGainM: 0,
            averageGradePct: 0,
            borderWaitMinutes: 90,
          },
          {
            segmentId: 'seg-it-a4',
            sequence: 1,
            countryCode: 'IT',
            roadName: 'A4 Serenissima',
            roadClass: 'MOTORWAY',
            isTollRoad: true,
            distanceKm: 415,
            drivingMinutes: 300,
            trafficDelayIncludedInEta: false,
            trafficDelayMinutesIncluded: 0,
            elevationGainM: 180,
            averageGradePct: 0.4,
            borderWaitMinutes: null,
          },
        ],
        countryStats: [{ countryCode: 'IT', distanceKm: 620, tollRoadKm: 620, freeRoadKm: 0, unknownTollKm: 0 }],
        tollEvents: [
          mkToll('roro-pendik-trieste', 'IT', 'DFDS / Ulusoy Ro-Ro (Fixture)', 'FERRY', '690.00', 'EUR', 'VERIFIED_PRICED'),
          mkToll('it-a4-toll', 'IT', 'Autostrade A4', 'DISTANCE_TOLL', '87.15', 'EUR', 'VERIFIED_PRICED'),
        ],
        restrictionSignals,
        checkedDimensions: ['HEIGHT', 'WIDTH', 'LENGTH', 'WEIGHT'],
        warnings: ['FERRY_SCHEDULE_DEPENDENT'],
      });
    }

    return {
      providerId: 'FIXTURE',
      providerVersion: this.providerVersion,
      dataSourceKind: 'FIXTURE_SYNTHETIC',
      alternatives,
    };
  }
}
