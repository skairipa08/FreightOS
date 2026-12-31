import Decimal from 'decimal.js';
import type {
  TurkishAuthorizedTariffSource,
  TurkishTariffValidityStatus,
  TurkishTollTaxBasis,
} from '@freightos/contracts';

/**
 * Authorized 2026 KGM / YİD (BOT) Turkish motorway & bridge tariff source registry.
 * Verified verbatim from `tolls.sqlite` (20 official kgm.gov.tr PDF documents, 12,396 tariff rows,
 * 377 matched toll gates, 10 bridges, 11 documented OSM coverage gaps).
 * All published rates are `KDV_INCLUSIVE` (20% standard TR VAT on highway tolls).
 */
export const TURKISH_TARIFF_VERIFIED_UNTIL = '2026-12-31' as const;
export const TURKISH_TOLL_DEFAULT_VAT_RATE = '0.20' as const;

export const TURKISH_AUTHORIZED_TARIFF_SOURCES_2026: readonly TurkishAuthorizedTariffSource[] = [
  { sourceId: 1, sourceDocument: '1-15Temmuz-FSM.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/1-15Temmuz-FSM.pdf', sourceSha256: '432c81143779b91cb293f5993ab4ca64ec7856fd019b0e94577a266a0528df92', operatorCode: 'KGM', tariffVersion: 'KGM_2026_01', validFrom: '2026-01-01', checkedUntil: '2026-12-31', taxBasis: 'KDV_INCLUSIVE', isBot: false },
  { sourceId: 2, sourceDocument: '2-Osmangazi.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/2-Osmangazi.pdf', sourceSha256: '48a76bc5e4139f6a3586f33a42fb79904b0fbfa3ba8ef8d9222ef2538da12cef', operatorCode: 'OTOYOL_AS', tariffVersion: 'BOT_2026_07', validFrom: '2026-07-01', checkedUntil: '2026-12-31', taxBasis: 'KDV_INCLUSIVE', isBot: true },
  { sourceId: 3, sourceDocument: '3-YSSKoprusu.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/3-YSSKoprusu.pdf', sourceSha256: '5e894b657a03c81a844c7a277abe3453f7d2d895bf14981eeba0f4b5a718b99a', operatorCode: 'ICA_YSS', tariffVersion: 'BOT_2026_07', validFrom: '2026-07-01', checkedUntil: '2026-12-31', taxBasis: 'KDV_INCLUSIVE', isBot: true },
  { sourceId: 4, sourceDocument: '4-1915Canakkale.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/4-1915Canakkale.pdf', sourceSha256: 'e9f623572c7b794fa121cd1b5f19143292c958ee0f2eb27aadc713abfa2758a0', operatorCode: 'CANAKKALE_OTOYOL', tariffVersion: 'BOT_2026_07', validFrom: '2026-07-01', checkedUntil: '2026-12-31', taxBasis: 'KDV_INCLUSIVE', isBot: true },
  { sourceId: 5, sourceDocument: '5-AnadoluOtoyoluCamlica-Akinci.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/5-AnadoluOtoyoluCamlica-Akinci.pdf', sourceSha256: 'ebf4e3d7d082fa4f78ec408ac403c9e44bffb75da0cf583f2f043f3f67bce436', operatorCode: 'KGM', tariffVersion: 'KGM_2026_01', validFrom: '2026-01-01', checkedUntil: '2026-12-31', taxBasis: 'KDV_INCLUSIVE', isBot: false },
  { sourceId: 6, sourceDocument: '6-Izmir-Cesme.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/6-Izmir-Cesme.pdf', sourceSha256: '7dbc4c7fd3e0050cc9d449041dc2855936823ca996fdd3fe87f79fa2e0f705a7', operatorCode: 'KGM', tariffVersion: 'KGM_2026_01', validFrom: '2026-01-01', checkedUntil: '2026-12-31', taxBasis: 'KDV_INCLUSIVE', isBot: false },
  { sourceId: 7, sourceDocument: '7-Izmir-Aydin.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/7-Izmir-Aydin.pdf', sourceSha256: 'd5de1b42eef443094081e6c66d4d12f643ce2fb3ef4b39646532b0fbcf7404f4', operatorCode: 'KGM', tariffVersion: 'KGM_2026_01', validFrom: '2026-01-01', checkedUntil: '2026-12-31', taxBasis: 'KDV_INCLUSIVE', isBot: false },
  { sourceId: 8, sourceDocument: '8-CukurovaOtoyoluAdana-Gaziantep.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/8-CukurovaOtoyoluAdana-Gaziantep.pdf', sourceSha256: '184330f8137a0bcaefa9520977cb2f0999932b4e00d7fe9ce512b436a83e98b4', operatorCode: 'KGM', tariffVersion: 'KGM_2026_01', validFrom: '2026-01-01', checkedUntil: '2026-12-31', taxBasis: 'KDV_INCLUSIVE', isBot: false },
  { sourceId: 9, sourceDocument: '9-CukurovaOtoyoluGaziantep-Sanliurfa.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/9-CukurovaOtoyoluGaziantep-Sanliurfa.pdf', sourceSha256: 'b4cdec4c8b1398c81e7ffa604cd897dbe226cd8b7dea45812d4d85cbeeef08e6', operatorCode: 'KGM', tariffVersion: 'KGM_2026_01', validFrom: '2026-01-01', checkedUntil: '2026-12-31', taxBasis: 'KDV_INCLUSIVE', isBot: false },
  { sourceId: 10, sourceDocument: '10-CukurovaOtoyoluNigde-Mersin-Adana.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/10-CukurovaOtoyoluNigde-Mersin-Adana.pdf', sourceSha256: '910102a03ca3b2df4bf4317f1a4cf10301c7b5548fc3372d0c1038b934d8d123', operatorCode: 'KGM', tariffVersion: 'KGM_2026_01', validFrom: '2026-01-01', checkedUntil: '2026-12-31', taxBasis: 'KDV_INCLUSIVE', isBot: false },
  { sourceId: 11, sourceDocument: '11-AvrupaOtoyoluMahmutbey-Edirne.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/11-AvrupaOtoyoluMahmutbey-Edirne.pdf', sourceSha256: '768a03b042cd8aca5be2669f7d633429c6907bc747421d0867ba5cadf6e631db', operatorCode: 'KGM', tariffVersion: 'KGM_2026_01', validFrom: '2026-01-01', checkedUntil: '2026-12-31', taxBasis: 'KDV_INCLUSIVE', isBot: false },
  { sourceId: 12, sourceDocument: '12-Gebze-Orhangazi-Izmir.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/12-Gebze-Orhangazi-Izmir.pdf', sourceSha256: '006eb48a97e90856f8545c86601bcf68b4e4d8ba0fec0311d80cc54c391af1ad', operatorCode: 'OTOYOL_AS', tariffVersion: 'BOT_2026_07', validFrom: '2026-07-01', checkedUntil: '2026-12-31', taxBasis: 'KDV_INCLUSIVE', isBot: true },
  { sourceId: 13, sourceDocument: '13-YSSKuzeyCevreYolu.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/13-YSSKuzeyCevreYolu.pdf', sourceSha256: '6ad8fa01fad3bf77e50f8da59ba6b637b30b1207772127ed3f031654be8f87a9', operatorCode: 'ICA_YSS', tariffVersion: 'BOT_2026_07', validFrom: '2026-07-01', checkedUntil: '2026-12-31', taxBasis: 'KDV_INCLUSIVE', isBot: true },
  { sourceId: 14, sourceDocument: '14-KMOAvrupaKinali-Odayeri.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/14-KMOAvrupaKinali-Odayeri.pdf', sourceSha256: 'b77f767a46564c9274b97bc7dc6cc593687fb0b3f5dc23b55f8430e08ee2061e', operatorCode: 'KMO_AVRUPA', tariffVersion: 'BOT_2026_07', validFrom: '2026-07-01', checkedUntil: '2026-12-31', taxBasis: 'KDV_INCLUSIVE', isBot: true },
  { sourceId: 15, sourceDocument: '15-KMOAnadoluKurtkoy-Akyazi.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/15-KMOAnadoluKurtkoy-Akyazi.pdf', sourceSha256: '4c6e5e6d3a69055c1809f3120ae3a4b63d9477f4a074366d739e0889a13a4ba9', operatorCode: 'KMO_ANADOLU', tariffVersion: 'BOT_2026_07', validFrom: '2026-07-01', checkedUntil: '2026-12-31', taxBasis: 'KDV_INCLUSIVE', isBot: true },
  { sourceId: 16, sourceDocument: '16-Menemen-Aliaga-Candarli.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/16-Menemen-Aliaga-Candarli.pdf', sourceSha256: '17dd4890bd34c98eb6aadb80bdae5ee962341aba29ee4bff43d45037ba27b8bb', operatorCode: 'IZMIR_OTOYOL_MAC', tariffVersion: 'BOT_2026_07', validFrom: '2026-07-01', checkedUntil: '2026-12-31', taxBasis: 'KDV_INCLUSIVE', isBot: true },
  { sourceId: 17, sourceDocument: '17-Ankara-Nigde.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/17-Ankara-Nigde.pdf', sourceSha256: 'c734645dca0060073df67f649272cdcda41c73611249a5a7f30c183e7b994725', operatorCode: 'ERG_ANKARA_NIGDE', tariffVersion: 'BOT_2026_07', validFrom: '2026-07-01', checkedUntil: '2026-12-31', taxBasis: 'KDV_INCLUSIVE', isBot: true },
  { sourceId: 18, sourceDocument: '18-Malkara-Canakkale.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/18-Malkara-Canakkale.pdf', sourceSha256: '5278bbd8ed2ba3f917dbf48c074495ae77ea751568c6297b3e380e1b9b1e6ab5', operatorCode: 'CANAKKALE_OTOYOL', tariffVersion: 'BOT_2026_07', validFrom: '2026-07-01', checkedUntil: '2026-12-31', taxBasis: 'KDV_INCLUSIVE', isBot: true },
  { sourceId: 19, sourceDocument: '19-Aydin-Denizli.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/19-Aydin-Denizli.pdf', sourceSha256: 'ddd3b41e586af58a7f44be574862d4ed2ee1046ac2236bf2e23287c26a866ad9', operatorCode: 'FERNAS_AYDIN_DENIZLI', tariffVersion: 'BOT_2026_07', validFrom: '2026-07-01', checkedUntil: '2026-12-31', taxBasis: 'KDV_INCLUSIVE', isBot: true },
  { sourceId: 20, sourceDocument: '20-Cesmeli-KizkalesiTR.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/20-Cesmeli-KizkalesiTR.pdf', sourceSha256: 'e188a67985325a05bd79687ba1624f21c4857cc9012c3719ae44630e191845d4', operatorCode: 'CESMELI_KIZKALESI', tariffVersion: 'BOT_2026_10', validFrom: '2026-10-19', checkedUntil: '2026-12-31', taxBasis: 'KDV_INCLUSIVE', isBot: true },
];

export function evaluateTurkishTariffValidity(
  dateIso: string,
  tariffVersion?: string | null,
): TurkishTariffValidityStatus {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) return 'UNKNOWN';
  const matches = tariffVersion
    ? TURKISH_AUTHORIZED_TARIFF_SOURCES_2026.filter(s => s.tariffVersion === tariffVersion)
    : TURKISH_AUTHORIZED_TARIFF_SOURCES_2026;
  if (matches.length === 0) return 'UNKNOWN';
  if (matches.some(s => dateIso >= s.validFrom && dateIso <= s.checkedUntil)) return 'VALID';
  if (matches.every(s => dateIso > s.checkedUntil)) return 'EXPIRED_AFTER_CHECKED_UNTIL';
  if (matches.every(s => dateIso < s.validFrom)) return 'NOT_YET_EFFECTIVE';
  return 'UNKNOWN';
}

export function splitTurkishTollVat(
  amountStr: string | null,
  taxBasis: TurkishTollTaxBasis,
  vatRateStr: string = TURKISH_TOLL_DEFAULT_VAT_RATE,
): { grossTry: string | null; netExVatTry: string | null; vatTry: string | null } {
  if (amountStr === null) return { grossTry: null, netExVatTry: null, vatTry: null };
  try {
    const amt = new Decimal(amountStr);
    const rate = new Decimal(vatRateStr);
    if (!amt.isFinite() || amt.isNegative()) return { grossTry: null, netExVatTry: null, vatTry: null };
    if (taxBasis === 'KDV_INCLUSIVE') {
      const net = amt.div(rate.plus(1)).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
      const vat = amt.minus(net).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
      return { grossTry: amt.toFixed(2), netExVatTry: net.toFixed(2), vatTry: vat.toFixed(2) };
    }
    if (taxBasis === 'KDV_EXCLUSIVE') {
      const vat = amt.mul(rate).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
      const gross = amt.plus(vat).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
      return { grossTry: gross.toFixed(2), netExVatTry: amt.toFixed(2), vatTry: vat.toFixed(2) };
    }
    return { grossTry: amt.toFixed(2), netExVatTry: null, vatTry: null };
  } catch {
    return { grossTry: null, netExVatTry: null, vatTry: null };
  }
}
