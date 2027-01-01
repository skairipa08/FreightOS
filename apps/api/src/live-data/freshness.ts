import type { LiveDataFreshness, LiveDataProviderId } from '@freightos/contracts';

export interface ProviderPolicyMeta {
  providerId: LiveDataProviderId;
  labelTr: string;
  labelEn: string;
  category: 'fx' | 'fuel' | 'tolls' | 'osm_routing' | 'traffic' | 'weather';
  sourceUrl: string;
  licenseTag: string;
  freshWindowHours: number;
  staleWindowHours: number;
}

export const LIVE_DATA_PROVIDER_POLICIES: Record<LiveDataProviderId, ProviderPolicyMeta> = {
  TCMB_FX: {
    providerId: 'TCMB_FX',
    labelTr: 'TCMB Resmî Döviz Kurları',
    labelEn: 'TCMB Official FX Rates',
    category: 'fx',
    sourceUrl: 'https://www.tcmb.gov.tr/kurlar/today.xml',
    licenseTag: 'TCMB Official Public Data (attribution)',
    freshWindowHours: 72, // Covers Friday bulletin through Monday morning
    staleWindowHours: 168,
  },
  EPDK_FUEL_LPG: {
    providerId: 'EPDK_FUEL_LPG',
    labelTr: 'EPDK Günlük LPG Fiyat Bülteni',
    labelEn: 'EPDK Daily LPG Price Bulletin',
    category: 'fuel',
    sourceUrl: 'https://apigateway.epdk.gov.tr/lpgBayiSatisFiyatBultenGunluk',
    licenseTag: 'EPDK Official Public Web Service',
    freshWindowHours: 72,
    staleWindowHours: 168,
  },
  EPDK_FUEL_PETROL: {
    providerId: 'EPDK_FUEL_PETROL',
    labelTr: 'EPDK İllere Göre Akaryakıt (Motorin/Benzin)',
    labelEn: 'EPDK Provincial Fuel Prices (Diesel/Petrol)',
    category: 'fuel',
    sourceUrl: 'https://apigateway.epdk.gov.tr/petrolPiyasasiIllereGoreAkaryakitFiyatlari',
    licenseTag: 'EPDK Official Public Web Service (rate-limited, archive date guard)',
    freshWindowHours: 72,
    staleWindowHours: 168,
  },
  MANUAL_OFFICIAL_IMPORT: {
    providerId: 'MANUAL_OFFICIAL_IMPORT',
    labelTr: 'Resmî/Yetkili Manuel Yakıt İçe Aktarımı',
    labelEn: 'Official/Authorized Manual Fuel Import',
    category: 'fuel',
    sourceUrl: 'https://www.epdk.gov.tr/',
    licenseTag: 'Organization-Provided Official/Invoice Source (provenance required)',
    freshWindowHours: 72,
    staleWindowHours: 168,
  },
  FUEL_OPERATOR_AUTHORIZED: {
    providerId: 'FUEL_OPERATOR_AUTHORIZED',
    labelTr: 'Yetkili Dağıtıcı/Filo Kart Yakıt Akışı',
    labelEn: 'Authorized Distributor/Fleet Card Fuel Feed',
    category: 'fuel',
    sourceUrl: 'https://www.epdk.gov.tr/',
    licenseTag: 'Authorized B2B Distributor Contract (API agreement required)',
    freshWindowHours: 48,
    staleWindowHours: 168,
  },
  KGM_TOLLS: {
    providerId: 'KGM_TOLLS',
    labelTr: 'KGM ve YİD Otoyol/Köprü Geçiş Tarifeleri (2026 + 2027 — 20 PDF Tam Matris)',
    labelEn: 'KGM & BOT Highway/Bridge Toll Tariffs (2026 + 2027 — 20 PDF Full Matrix)',
    category: 'tolls',
    sourceUrl: 'https://www.kgm.gov.tr/Sayfalar/KGM/SiteTr/Otoyollar/UcretlerYeni.aspx',
    licenseTag: 'KGM Official Public Tariff PDFs (20 docs, 2026+2027, KDV inclusive)',
    freshWindowHours: 24 * 30,
    staleWindowHours: 24 * 90,
  },
  GEOFABRIK_OSM: {
    providerId: 'GEOFABRIK_OSM',
    labelTr: 'Geofabrik Türkiye OSM Veri Kümesi',
    labelEn: 'Geofabrik Turkey OSM Extract',
    category: 'osm_routing',
    sourceUrl: 'https://download.geofabrik.de/europe/turkey/',
    licenseTag: 'ODbL (attribution + share-alike review required)',
    freshWindowHours: 48,
    staleWindowHours: 24 * 14,
  },
  VALHALLA_ROUTING: {
    providerId: 'VALHALLA_ROUTING',
    labelTr: 'Valhalla Kendi Barındırılan Kamyon Yönlendirme',
    labelEn: 'Valhalla Self-Hosted Truck Routing',
    category: 'osm_routing',
    sourceUrl: 'https://github.com/valhalla/valhalla',
    licenseTag: 'MIT (Valhalla engine) + ODbL (OSM map data)',
    freshWindowHours: 24 * 7,
    staleWindowHours: 24 * 30,
  },
  IBB_OPEN_DATA: {
    providerId: 'IBB_OPEN_DATA',
    labelTr: 'İBB Açık Veri Canlı Trafik İndeksi (TI)',
    labelEn: 'IBB Open Data Live Traffic Index (TI)',
    category: 'traffic',
    sourceUrl: 'https://data.ibb.gov.tr/dataset/trafik-indeks-degeri-web-servisi',
    licenseTag: 'Istanbul Metropolitan Municipality Open Data License',
    freshWindowHours: 1,
    staleWindowHours: 6,
  },
  KGM_ROAD_CLOSURES: {
    providerId: 'KGM_ROAD_CLOSURES',
    labelTr: 'KGM Trafiğe Kapalı Yollar ve Çalışmalar',
    labelEn: 'KGM Official Road Closures & Roadworks',
    category: 'traffic',
    sourceUrl: 'https://www.kgm.gov.tr/Sayfalar/KGM/SiteTr/YolDanisma/TrafigeKapaliYollar.aspx',
    licenseTag: 'KGM Official Public Road Status Bulletin',
    freshWindowHours: 6,
    staleWindowHours: 24,
  },
  TOMTOM_TRAFFIC: {
    providerId: 'TOMTOM_TRAFFIC',
    labelTr: 'TomTom Canlı Trafik Akışı (Opsiyonel)',
    labelEn: 'TomTom Live Traffic Flow (Optional)',
    category: 'traffic',
    sourceUrl: 'https://developer.tomtom.com/pricing',
    licenseTag: 'Commercial API Contract (TOMTOM_API_KEY required)',
    freshWindowHours: 1,
    staleWindowHours: 6,
  },
  OPEN_METEO: {
    providerId: 'OPEN_METEO',
    labelTr: 'Open-Meteo Koridor Hava Tahmini',
    labelEn: 'Open-Meteo Corridor Weather Forecast',
    category: 'weather',
    sourceUrl: 'https://github.com/open-meteo/open-meteo',
    licenseTag: 'AGPLv3/CC BY 4.0 (commercial API key or self-host required for prod)',
    freshWindowHours: 6,
    staleWindowHours: 24,
  },
  MET_NORWAY: {
    providerId: 'MET_NORWAY',
    labelTr: 'MET Norway Locationforecast 2.0',
    labelEn: 'MET Norway Locationforecast 2.0',
    category: 'weather',
    sourceUrl: 'https://api.met.no/weatherapi/locationforecast/2.0/documentation',
    licenseTag: 'CC BY 4.0 (real User-Agent contact required)',
    freshWindowHours: 6,
    staleWindowHours: 24,
  },
  HERE_ROUTING: {
    providerId: 'HERE_ROUTING',
    labelTr: 'HERE Kamyon Yönlendirme v8',
    labelEn: 'HERE Truck Routing v8',
    category: 'osm_routing',
    sourceUrl: 'https://www.here.com/get-started/pricing',
    licenseTag: 'Commercial API Contract (HERE_API_KEY required)',
    freshWindowHours: 24,
    staleWindowHours: 72,
  },
  PTV_ROUTING: {
    providerId: 'PTV_ROUTING',
    labelTr: 'PTV Logistics Kamyon Yönlendirme',
    labelEn: 'PTV Logistics Truck Routing',
    category: 'osm_routing',
    sourceUrl: 'https://developer.myptv.com/',
    licenseTag: 'Commercial API Contract (PTV_API_KEY required)',
    freshWindowHours: 24,
    staleWindowHours: 72,
  },
};

/**
 * Evaluates honest freshness state.
 * Rules:
 * - Non-commercial dev data can NEVER be labeled `LIVE`.
 * - Missing records, expired windows, or incomplete runs are downgraded honestly.
 * - Blocked license or missing credentials remain explicitly marked.
 */
export function evaluateProviderFreshness(params: {
  providerId: LiveDataProviderId;
  nowMs: number;
  lastSuccessfulSyncAt: Date | null;
  latestSourcePublishedAt: Date | null;
  lastRunStatus: 'SUCCEEDED' | 'PARTIAL' | 'FAILED' | 'SKIPPED' | null;
  lastRunFreshness: LiveDataFreshness | null;
  recordCount: number;
  isNonCommercialDev: boolean;
  commercialAllowed: boolean;
  configured: boolean;
}): LiveDataFreshness {
  if (!params.configured) {
    if (params.providerId === 'HERE_ROUTING' || params.providerId === 'PTV_ROUTING' || params.providerId === 'MET_NORWAY' || params.providerId === 'FUEL_OPERATOR_AUTHORIZED' || params.providerId === 'TOMTOM_TRAFFIC') {
      return 'BLOCKED_CREDENTIALS';
    }
    if (params.providerId === 'OPEN_METEO' && !params.commercialAllowed && !params.isNonCommercialDev) {
      return 'BLOCKED_LICENSE';
    }
    return 'UNAVAILABLE';
  }

  if (params.lastRunFreshness === 'BLOCKED_LICENSE' || params.lastRunFreshness === 'BLOCKED_CREDENTIALS') {
    return params.lastRunFreshness;
  }

  if (!params.lastSuccessfulSyncAt || params.recordCount === 0) {
    return params.lastRunStatus === 'PARTIAL' ? 'PARTIAL' : 'UNAVAILABLE';
  }

  const policy = LIVE_DATA_PROVIDER_POLICIES[params.providerId];
  const referenceMs = params.latestSourcePublishedAt?.getTime() ?? params.lastSuccessfulSyncAt.getTime();
  const ageHours = (params.nowMs - referenceMs) / 3_600_000;

  if (params.isNonCommercialDev) {
    return ageHours <= policy.staleWindowHours ? 'DEMO_ONLY' : 'STALE';
  }

  if (params.lastRunStatus === 'PARTIAL') {
    return ageHours <= policy.staleWindowHours ? 'PARTIAL' : 'STALE';
  }

  if (ageHours <= policy.freshWindowHours) {
    if (params.lastRunStatus === 'FAILED') {
      return 'DEGRADED';
    }
    // Official API / XML / live endpoint with confirmed commercial allowance
    if (params.commercialAllowed && params.providerId !== 'GEOFABRIK_OSM' && params.providerId !== 'VALHALLA_ROUTING') {
      return 'LIVE';
    }
    return 'FRESH';
  }

  if (ageHours <= policy.staleWindowHours) {
    return 'STALE';
  }

  return 'STALE';
}

export function classifyEpdkFuelCategory(
  rawType: string,
): 'DIESEL' | 'GASOLINE_95' | 'LPG_AUTOGAS' | 'LPG_BULK' | 'LPG_CYLINDER' | 'OTHER' {
  const n = rawType.toLocaleLowerCase('tr-TR');
  if (n.includes('motorin') || n.includes('diesel')) return 'DIESEL';
  if (n.includes('kurşunsuz') || n.includes('benzin') || n.includes('95 oktan')) return 'GASOLINE_95';
  if (n.includes('otogaz')) return 'LPG_AUTOGAS';
  if (n.includes('dökme lpg')) return 'LPG_BULK';
  if (n.includes('tüplü')) return 'LPG_CYLINDER';
  return 'OTHER';
}
