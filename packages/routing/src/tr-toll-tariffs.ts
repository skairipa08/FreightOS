import Decimal from 'decimal.js';
import type {
  TurkishAuthorizedTariffSource,
  TurkishTariffValidityStatus,
  TurkishTollTaxBasis,
} from '@freightos/contracts';
import { toTurkeyLocalDate } from './tr-national-intelligence';

/**
 * Authorized KGM / YİD (BOT) Turkish motorway & bridge tariff source registry.
 *
 * Historical 2026 matrix (`TURKISH_AUTHORIZED_TARIFF_SOURCES_2026`):
 * - Verified verbatim from `tolls.sqlite` (20 official kgm.gov.tr PDF documents, 12,396 tariff rows,
 *   377 matched toll gates, 10 bridges, 11 documented OSM coverage gaps).
 * - Valid through `2026-12-31` (`Europe/Istanbul`); superseded at `2027-01-01T00:00:00+03:00`.
 *
 * Official 2027 publication (`TURKISH_AUTHORIZED_TARIFF_SOURCES_2027`):
 * - Verified live from `https://www.kgm.gov.tr/Sayfalar/KGM/SiteTr/Otoyollar/UcretlerYeni.aspx`
 *   on `2026-12-31T20:03:06Z` (`23:03:06 Europe/Istanbul`).
 * - NOTE: KGM updated all 20 PDFs in-place inside `2026Gecis_Ucret/` (`2027Gecis_Ucret/` returned HTTP 404).
 *   Historical 2026 SHA-256 hashes MUST therefore remain pinned separately above.
 * - Effective date on all 20 PDFs: `01/01/2027 Saat 00:00'dan itibaren geçerlidir.` (`Europe/Istanbul`).
 * - No statutory end date is published; `checkedUntil` is strictly pinned to `'2027-01-01'`
 *   without speculative extension.
 * - `matrixIngested` is tracked per source document (`1..20`); all 20 verified 2027 matrices
 *   are marked `matrixIngested: true` upon Wave 1 extraction + SQLite/DB ingestion support.
 *
 * All published rates are `KDV_INCLUSIVE` (20% standard TR VAT on highway tolls).
 */
export const TURKISH_TARIFF_VERIFIED_UNTIL = '2026-12-31' as const;
export const TURKISH_TARIFF_2027_VERIFIED_EFFECTIVE_FROM = '2027-01-01' as const;
export const TURKISH_TARIFF_2027_CHECKED_UNTIL = '2027-01-01' as const;
export const TURKISH_TARIFF_2027_VERIFIED_AT_UTC = '2026-12-31T20:03:06Z' as const;
export const TURKISH_TOLL_DEFAULT_VAT_RATE = '0.20' as const;

export const TURKISH_AUTHORIZED_TARIFF_SOURCES_2026: readonly TurkishAuthorizedTariffSource[] = [
  { sourceId: 1, sourceDocument: '1-15Temmuz-FSM.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/1-15Temmuz-FSM.pdf', sourceSha256: '432c81143779b91cb293f5993ab4ca64ec7856fd019b0e94577a266a0528df92', operatorCode: 'KGM', tariffVersion: 'KGM_2026_01', validFrom: '2026-01-01', checkedUntil: '2026-12-31', effectiveTo: '2026-12-31', matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: false },
  { sourceId: 2, sourceDocument: '2-Osmangazi.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/2-Osmangazi.pdf', sourceSha256: '48a76bc5e4139f6a3586f33a42fb79904b0fbfa3ba8ef8d9222ef2538da12cef', operatorCode: 'OTOYOL_AS', tariffVersion: 'BOT_2026_07', validFrom: '2026-07-01', checkedUntil: '2026-12-31', effectiveTo: '2026-12-31', matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: true },
  { sourceId: 3, sourceDocument: '3-YSSKoprusu.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/3-YSSKoprusu.pdf', sourceSha256: '5e894b657a03c81a844c7a277abe3453f7d2d895bf14981eeba0f4b5a718b99a', operatorCode: 'ICA_YSS', tariffVersion: 'BOT_2026_07', validFrom: '2026-07-01', checkedUntil: '2026-12-31', effectiveTo: '2026-12-31', matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: true },
  { sourceId: 4, sourceDocument: '4-1915Canakkale.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/4-1915Canakkale.pdf', sourceSha256: 'e9f623572c7b794fa121cd1b5f19143292c958ee0f2eb27aadc713abfa2758a0', operatorCode: 'CANAKKALE_OTOYOL', tariffVersion: 'BOT_2026_07', validFrom: '2026-07-01', checkedUntil: '2026-12-31', effectiveTo: '2026-12-31', matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: true },
  { sourceId: 5, sourceDocument: '5-AnadoluOtoyoluCamlica-Akinci.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/5-AnadoluOtoyoluCamlica-Akinci.pdf', sourceSha256: 'ebf4e3d7d082fa4f78ec408ac403c9e44bffb75da0cf583f2f043f3f67bce436', operatorCode: 'KGM', tariffVersion: 'KGM_2026_01', validFrom: '2026-01-01', checkedUntil: '2026-12-31', effectiveTo: '2026-12-31', matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: false },
  { sourceId: 6, sourceDocument: '6-Izmir-Cesme.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/6-Izmir-Cesme.pdf', sourceSha256: '7dbc4c7fd3e0050cc9d449041dc2855936823ca996fdd3fe87f79fa2e0f705a7', operatorCode: 'KGM', tariffVersion: 'KGM_2026_01', validFrom: '2026-01-01', checkedUntil: '2026-12-31', effectiveTo: '2026-12-31', matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: false },
  { sourceId: 7, sourceDocument: '7-Izmir-Aydin.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/7-Izmir-Aydin.pdf', sourceSha256: 'd5de1b42eef443094081e6c66d4d12f643ce2fb3ef4b39646532b0fbcf7404f4', operatorCode: 'KGM', tariffVersion: 'KGM_2026_01', validFrom: '2026-01-01', checkedUntil: '2026-12-31', effectiveTo: '2026-12-31', matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: false },
  { sourceId: 8, sourceDocument: '8-CukurovaOtoyoluAdana-Gaziantep.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/8-CukurovaOtoyoluAdana-Gaziantep.pdf', sourceSha256: '184330f8137a0bcaefa9520977cb2f0999932b4e00d7fe9ce512b436a83e98b4', operatorCode: 'KGM', tariffVersion: 'KGM_2026_01', validFrom: '2026-01-01', checkedUntil: '2026-12-31', effectiveTo: '2026-12-31', matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: false },
  { sourceId: 9, sourceDocument: '9-CukurovaOtoyoluGaziantep-Sanliurfa.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/9-CukurovaOtoyoluGaziantep-Sanliurfa.pdf', sourceSha256: 'b4cdec4c8b1398c81e7ffa604cd897dbe226cd8b7dea45812d4d85cbeeef08e6', operatorCode: 'KGM', tariffVersion: 'KGM_2026_01', validFrom: '2026-01-01', checkedUntil: '2026-12-31', effectiveTo: '2026-12-31', matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: false },
  { sourceId: 10, sourceDocument: '10-CukurovaOtoyoluNigde-Mersin-Adana.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/10-CukurovaOtoyoluNigde-Mersin-Adana.pdf', sourceSha256: '910102a03ca3b2df4bf4317f1a4cf10301c7b5548fc3372d0c1038b934d8d123', operatorCode: 'KGM', tariffVersion: 'KGM_2026_01', validFrom: '2026-01-01', checkedUntil: '2026-12-31', effectiveTo: '2026-12-31', matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: false },
  { sourceId: 11, sourceDocument: '11-AvrupaOtoyoluMahmutbey-Edirne.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/11-AvrupaOtoyoluMahmutbey-Edirne.pdf', sourceSha256: '768a03b042cd8aca5be2669f7d633429c6907bc747421d0867ba5cadf6e631db', operatorCode: 'KGM', tariffVersion: 'KGM_2026_01', validFrom: '2026-01-01', checkedUntil: '2026-12-31', effectiveTo: '2026-12-31', matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: false },
  { sourceId: 12, sourceDocument: '12-Gebze-Orhangazi-Izmir.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/12-Gebze-Orhangazi-Izmir.pdf', sourceSha256: '006eb48a97e90856f8545c86601bcf68b4e4d8ba0fec0311d80cc54c391af1ad', operatorCode: 'OTOYOL_AS', tariffVersion: 'BOT_2026_07', validFrom: '2026-07-01', checkedUntil: '2026-12-31', effectiveTo: '2026-12-31', matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: true },
  { sourceId: 13, sourceDocument: '13-YSSKuzeyCevreYolu.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/13-YSSKuzeyCevreYolu.pdf', sourceSha256: '6ad8fa01fad3bf77e50f8da59ba6b637b30b1207772127ed3f031654be8f87a9', operatorCode: 'ICA_YSS', tariffVersion: 'BOT_2026_07', validFrom: '2026-07-01', checkedUntil: '2026-12-31', effectiveTo: '2026-12-31', matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: true },
  { sourceId: 14, sourceDocument: '14-KMOAvrupaKinali-Odayeri.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/14-KMOAvrupaKinali-Odayeri.pdf', sourceSha256: 'b77f767a46564c9274b97bc7dc6cc593687fb0b3f5dc23b55f8430e08ee2061e', operatorCode: 'KMO_AVRUPA', tariffVersion: 'BOT_2026_07', validFrom: '2026-07-01', checkedUntil: '2026-12-31', effectiveTo: '2026-12-31', matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: true },
  { sourceId: 15, sourceDocument: '15-KMOAnadoluKurtkoy-Akyazi.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/15-KMOAnadoluKurtkoy-Akyazi.pdf', sourceSha256: '4c6e5e6d3a69055c1809f3120ae3a4b63d9477f4a074366d739e0889a13a4ba9', operatorCode: 'KMO_ANADOLU', tariffVersion: 'BOT_2026_07', validFrom: '2026-07-01', checkedUntil: '2026-12-31', effectiveTo: '2026-12-31', matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: true },
  { sourceId: 16, sourceDocument: '16-Menemen-Aliaga-Candarli.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/16-Menemen-Aliaga-Candarli.pdf', sourceSha256: '17dd4890bd34c98eb6aadb80bdae5ee962341aba29ee4bff43d45037ba27b8bb', operatorCode: 'IZMIR_OTOYOL_MAC', tariffVersion: 'BOT_2026_07', validFrom: '2026-07-01', checkedUntil: '2026-12-31', effectiveTo: '2026-12-31', matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: true },
  { sourceId: 17, sourceDocument: '17-Ankara-Nigde.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/17-Ankara-Nigde.pdf', sourceSha256: 'c734645dca0060073df67f649272cdcda41c73611249a5a7f30c183e7b994725', operatorCode: 'ERG_ANKARA_NIGDE', tariffVersion: 'BOT_2026_07', validFrom: '2026-07-01', checkedUntil: '2026-12-31', effectiveTo: '2026-12-31', matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: true },
  { sourceId: 18, sourceDocument: '18-Malkara-Canakkale.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/18-Malkara-Canakkale.pdf', sourceSha256: '5278bbd8ed2ba3f917dbf48c074495ae77ea751568c6297b3e380e1b9b1e6ab5', operatorCode: 'CANAKKALE_OTOYOL', tariffVersion: 'BOT_2026_07', validFrom: '2026-07-01', checkedUntil: '2026-12-31', effectiveTo: '2026-12-31', matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: true },
  { sourceId: 19, sourceDocument: '19-Aydin-Denizli.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/19-Aydin-Denizli.pdf', sourceSha256: 'ddd3b41e586af58a7f44be574862d4ed2ee1046ac2236bf2e23287c26a866ad9', operatorCode: 'FERNAS_AYDIN_DENIZLI', tariffVersion: 'BOT_2026_07', validFrom: '2026-07-01', checkedUntil: '2026-12-31', effectiveTo: '2026-12-31', matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: true },
  { sourceId: 20, sourceDocument: '20-Cesmeli-KizkalesiTR.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/20-Cesmeli-KizkalesiTR.pdf', sourceSha256: 'e188a67985325a05bd79687ba1624f21c4857cc9012c3719ae44630e191845d4', operatorCode: 'CESMELI_KIZKALESI', tariffVersion: 'BOT_2026_10', validFrom: '2026-10-19', checkedUntil: '2026-12-31', effectiveTo: '2026-12-31', matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: true },
];

export const TURKISH_AUTHORIZED_TARIFF_SOURCES_2027: readonly TurkishAuthorizedTariffSource[] = [
  { sourceId: 1, sourceDocument: '1-15Temmuz-FSM.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/1-15Temmuz-FSM.pdf', sourceSha256: 'f494c51ecf460916c787ea92badc4c9041176710470c0fb3ff0511c85187ce24', operatorCode: 'KGM', tariffVersion: 'KGM_2027_01', validFrom: '2027-01-01', checkedUntil: '2027-01-01', effectiveTo: null, verifiedAtUtc: TURKISH_TARIFF_2027_VERIFIED_AT_UTC, matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: false },
  { sourceId: 2, sourceDocument: '2-Osmangazi.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/2-Osmangazi.pdf', sourceSha256: 'd9819e14586cad6c4bb7a2e33e8878fa5891963c81817266b5a9f36436b91cab', operatorCode: 'OTOYOL_AS', tariffVersion: 'BOT_2027_01', validFrom: '2027-01-01', checkedUntil: '2027-01-01', effectiveTo: null, verifiedAtUtc: TURKISH_TARIFF_2027_VERIFIED_AT_UTC, matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: true },
  { sourceId: 3, sourceDocument: '3-YSSKoprusu.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/3-YSSKoprusu.pdf', sourceSha256: '44812bedd8c547eef33079ffd1e0266a709c46e0b00c73a296ed9f1a2a2e11c4', operatorCode: 'ICA_YSS', tariffVersion: 'BOT_2027_01', validFrom: '2027-01-01', checkedUntil: '2027-01-01', effectiveTo: null, verifiedAtUtc: TURKISH_TARIFF_2027_VERIFIED_AT_UTC, matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: true },
  { sourceId: 4, sourceDocument: '4-1915Canakkale.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/4-1915Canakkale.pdf', sourceSha256: '2cfdfedd23aa095c686e9b4218722497d762c80a98c41331604956e22bcad919', operatorCode: 'CANAKKALE_OTOYOL', tariffVersion: 'BOT_2027_01', validFrom: '2027-01-01', checkedUntil: '2027-01-01', effectiveTo: null, verifiedAtUtc: TURKISH_TARIFF_2027_VERIFIED_AT_UTC, matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: true },
  { sourceId: 5, sourceDocument: '5-AnadoluOtoyoluCamlica-Akinci.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/5-AnadoluOtoyoluCamlica-Akinci.pdf', sourceSha256: 'd5d47c6d8d3b92cb2103644ab6a03b3f342e8fa567fb103a7643b56d5c0b6057', operatorCode: 'KGM', tariffVersion: 'KGM_2027_01', validFrom: '2027-01-01', checkedUntil: '2027-01-01', effectiveTo: null, verifiedAtUtc: TURKISH_TARIFF_2027_VERIFIED_AT_UTC, matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: false },
  { sourceId: 6, sourceDocument: '6-Izmir-Cesme.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/6-Izmir-Cesme.pdf', sourceSha256: '2145441b82a7058570b21d5304b8c1a683f232d6f3f574014d6852a9dc13afc9', operatorCode: 'KGM', tariffVersion: 'KGM_2027_01', validFrom: '2027-01-01', checkedUntil: '2027-01-01', effectiveTo: null, verifiedAtUtc: TURKISH_TARIFF_2027_VERIFIED_AT_UTC, matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: false },
  { sourceId: 7, sourceDocument: '7-Izmir-Aydin.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/7-Izmir-Aydin.pdf', sourceSha256: '366a009e91920a9ad498fb84d7f70611523f85ee96993b9bfe0a21cd3dfd6a89', operatorCode: 'KGM', tariffVersion: 'KGM_2027_01', validFrom: '2027-01-01', checkedUntil: '2027-01-01', effectiveTo: null, verifiedAtUtc: TURKISH_TARIFF_2027_VERIFIED_AT_UTC, matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: false },
  { sourceId: 8, sourceDocument: '8-CukurovaOtoyoluAdana-Gaziantep.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/8-CukurovaOtoyoluAdana-Gaziantep.pdf', sourceSha256: '4185e824a785263dab82d79a1359b82336b6ccde2974070793d545afe86a496d', operatorCode: 'KGM', tariffVersion: 'KGM_2027_01', validFrom: '2027-01-01', checkedUntil: '2027-01-01', effectiveTo: null, verifiedAtUtc: TURKISH_TARIFF_2027_VERIFIED_AT_UTC, matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: false },
  { sourceId: 9, sourceDocument: '9-CukurovaOtoyoluGaziantep-Sanliurfa.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/9-CukurovaOtoyoluGaziantep-Sanliurfa.pdf', sourceSha256: 'bdf8ba565de596d26890d1477595965694e4d8ae5bf91a146e1f5fe2a7180d26', operatorCode: 'KGM', tariffVersion: 'KGM_2027_01', validFrom: '2027-01-01', checkedUntil: '2027-01-01', effectiveTo: null, verifiedAtUtc: TURKISH_TARIFF_2027_VERIFIED_AT_UTC, matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: false },
  { sourceId: 10, sourceDocument: '10-CukurovaOtoyoluNigde-Mersin-Adana.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/10-CukurovaOtoyoluNigde-Mersin-Adana.pdf', sourceSha256: 'eda60784b871b0e4aa5730372777476710a2ec3f15abda6352b2c629013da957', operatorCode: 'KGM', tariffVersion: 'KGM_2027_01', validFrom: '2027-01-01', checkedUntil: '2027-01-01', effectiveTo: null, verifiedAtUtc: TURKISH_TARIFF_2027_VERIFIED_AT_UTC, matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: false },
  { sourceId: 11, sourceDocument: '11-AvrupaOtoyoluMahmutbey-Edirne.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/11-AvrupaOtoyoluMahmutbey-Edirne.pdf', sourceSha256: '8457eb5728ecb28ed6ec71c78c88fa9568b3fec21101f29e89569598412cff38', operatorCode: 'KGM', tariffVersion: 'KGM_2027_01', validFrom: '2027-01-01', checkedUntil: '2027-01-01', effectiveTo: null, verifiedAtUtc: TURKISH_TARIFF_2027_VERIFIED_AT_UTC, matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: false },
  { sourceId: 12, sourceDocument: '12-Gebze-Orhangazi-Izmir.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/12-Gebze-Orhangazi-Izmir.pdf', sourceSha256: 'e4e9447b8386972f0fed794882e046ff6043c69b5a7cda3a9f7bcc0de382cee0', operatorCode: 'OTOYOL_AS', tariffVersion: 'BOT_2027_01', validFrom: '2027-01-01', checkedUntil: '2027-01-01', effectiveTo: null, verifiedAtUtc: TURKISH_TARIFF_2027_VERIFIED_AT_UTC, matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: true },
  { sourceId: 13, sourceDocument: '13-YSSKuzeyCevreYolu.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/13-YSSKuzeyCevreYolu.pdf', sourceSha256: 'f61bc2fe1bf6d41e1af1fea2affd16b7686c7a7b94d337c3d870d9a522407615', operatorCode: 'ICA_YSS', tariffVersion: 'BOT_2027_01', validFrom: '2027-01-01', checkedUntil: '2027-01-01', effectiveTo: null, verifiedAtUtc: TURKISH_TARIFF_2027_VERIFIED_AT_UTC, matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: true },
  { sourceId: 14, sourceDocument: '14-KMOAvrupaKinali-Odayeri.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/14-KMOAvrupaKinali-Odayeri.pdf', sourceSha256: 'c55fe4624cc2c1f5d0d466b5a4ad624df1654c8a44824d64f0d2d751963d8756', operatorCode: 'KMO_AVRUPA', tariffVersion: 'BOT_2027_01', validFrom: '2027-01-01', checkedUntil: '2027-01-01', effectiveTo: null, verifiedAtUtc: TURKISH_TARIFF_2027_VERIFIED_AT_UTC, matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: true },
  { sourceId: 15, sourceDocument: '15-KMOAnadoluKurtkoy-Akyazi.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/15-KMOAnadoluKurtkoy-Akyazi.pdf', sourceSha256: 'f4812822c0f697ae76b78ca8eff6da613d1838c65b2453507cd85b5837dcfd84', operatorCode: 'KMO_ANADOLU', tariffVersion: 'BOT_2027_01', validFrom: '2027-01-01', checkedUntil: '2027-01-01', effectiveTo: null, verifiedAtUtc: TURKISH_TARIFF_2027_VERIFIED_AT_UTC, matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: true },
  { sourceId: 16, sourceDocument: '16-Menemen-Aliaga-Candarli.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/16-Menemen-Aliaga-Candarli.pdf', sourceSha256: '200f2eef05dba6eb0b48f14e1e7bb9cc5237ae62d5cdd26ed95b1eeae2654de0', operatorCode: 'IZMIR_OTOYOL_MAC', tariffVersion: 'BOT_2027_01', validFrom: '2027-01-01', checkedUntil: '2027-01-01', effectiveTo: null, verifiedAtUtc: TURKISH_TARIFF_2027_VERIFIED_AT_UTC, matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: true },
  { sourceId: 17, sourceDocument: '17-Ankara-Nigde.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/17-Ankara-Nigde.pdf', sourceSha256: '4a8893b104bccd71e5eb0cd8c9a3bb8cf481abe985bf8d57efbb0c0968e86283', operatorCode: 'ERG_ANKARA_NIGDE', tariffVersion: 'BOT_2027_01', validFrom: '2027-01-01', checkedUntil: '2027-01-01', effectiveTo: null, verifiedAtUtc: TURKISH_TARIFF_2027_VERIFIED_AT_UTC, matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: true },
  { sourceId: 18, sourceDocument: '18-Malkara-Canakkale.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/18-Malkara-Canakkale.pdf', sourceSha256: 'a7c617f6bbacb6356072e7de70f73e54867e9e56ddec1cccea5558deaaa0c673', operatorCode: 'CANAKKALE_OTOYOL', tariffVersion: 'BOT_2027_01', validFrom: '2027-01-01', checkedUntil: '2027-01-01', effectiveTo: null, verifiedAtUtc: TURKISH_TARIFF_2027_VERIFIED_AT_UTC, matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: true },
  { sourceId: 19, sourceDocument: '19-Aydin-Denizli.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/19-Aydin-Denizli.pdf', sourceSha256: '0981dade5ffb1ba0c55350e90f564e0a3c25fba6cc919cbbbe8a7228f99191e1', operatorCode: 'FERNAS_AYDIN_DENIZLI', tariffVersion: 'BOT_2027_01', validFrom: '2027-01-01', checkedUntil: '2027-01-01', effectiveTo: null, verifiedAtUtc: TURKISH_TARIFF_2027_VERIFIED_AT_UTC, matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: true },
  { sourceId: 20, sourceDocument: '20-Cesmeli-KizkalesiTR.pdf', sourceUrl: 'https://www.kgm.gov.tr/SiteCollectionDocuments/KGMdocuments/Otoyollar/OtoyolKopruUcret/2026Gecis_Ucret/20-Cesmeli-KizkalesiTR.pdf', sourceSha256: '511af7ab9fc2ff9a263d900c5e77d6046f63fd0bfe2d536a48c1c2dc7bcd99e8', operatorCode: 'CESMELI_KIZKALESI', tariffVersion: 'BOT_2027_01', validFrom: '2027-01-01', checkedUntil: '2027-01-01', effectiveTo: null, verifiedAtUtc: TURKISH_TARIFF_2027_VERIFIED_AT_UTC, matrixIngested: true, taxBasis: 'KDV_INCLUSIVE', isBot: true },
];

export const TURKISH_AUTHORIZED_TARIFF_SOURCES_ALL: readonly TurkishAuthorizedTariffSource[] = [
  ...TURKISH_AUTHORIZED_TARIFF_SOURCES_2026,
  ...TURKISH_AUTHORIZED_TARIFF_SOURCES_2027,
];

/**
 * Verbatim standalone bridge fares extracted from the 4 official 2027 KGM/BOT PDFs
 * (KDV inclusive, effective `2027-01-01T00:00:00+03:00`).
 * Full motorway plaza matrices are also extracted & validated in Wave 1.
 */
export const TURKISH_BRIDGE_TARIFFS_2027_VERIFIED = [
  {
    sourceId: 1,
    bridgeCode: '15_TEMMUZ_FSM',
    operatorCode: 'KGM',
    tariffVersion: 'KGM_2027_01',
    validFrom: '2027-01-01',
    taxBasis: 'KDV_INCLUSIVE' as const,
    sourceSha256: 'f494c51ecf460916c787ea92badc4c9041176710470c0fb3ff0511c85187ce24',
    faresByClassTry: { 1: '75.00', 2: '96.00', 3: '215.00', 4: '426.00', 5: '562.00', 6: '32.00' },
  },
  {
    sourceId: 2,
    bridgeCode: 'OSMANGAZI',
    operatorCode: 'OTOYOL_AS',
    tariffVersion: 'BOT_2027_01',
    validFrom: '2027-01-01',
    taxBasis: 'KDV_INCLUSIVE' as const,
    sourceSha256: 'd9819e14586cad6c4bb7a2e33e8878fa5891963c81817266b5a9f36436b91cab',
    faresByClassTry: { 1: '1290.00', 2: '2065.00', 3: '2450.00', 4: '3250.00', 5: '4100.00', 6: '905.00' },
  },
  {
    sourceId: 3,
    bridgeCode: 'YSS',
    operatorCode: 'ICA_YSS',
    tariffVersion: 'BOT_2027_01',
    validFrom: '2027-01-01',
    taxBasis: 'KDV_INCLUSIVE' as const,
    sourceSha256: '44812bedd8c547eef33079ffd1e0266a709c46e0b00c73a296ed9f1a2a2e11c4',
    faresByClassTry: { 1: '125.00', 2: '165.00', 3: '310.00', 4: '785.00', 5: '975.00', 6: '90.00' },
  },
  {
    sourceId: 4,
    bridgeCode: '1915_CANAKKALE',
    operatorCode: 'CANAKKALE_OTOYOL',
    tariffVersion: 'BOT_2027_01',
    validFrom: '2027-01-01',
    taxBasis: 'KDV_INCLUSIVE' as const,
    sourceSha256: '2cfdfedd23aa095c686e9b4218722497d762c80a98c41331604956e22bcad919',
    faresByClassTry: { 1: '1290.00', 2: '1615.00', 3: '2905.00', 4: '3225.00', 5: '6130.00', 6: '325.00' },
  },
] as const;

export function isValidTurkishCalendarDay(day: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const ms = Date.parse(`${day}T00:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === day;
}

/**
 * Strictly resolves a calendar day (`YYYY-MM-DD`) OR ISO-8601 instant WITH explicit offset
 * (`Z` or `±HH:MM`) into a `Europe/Istanbul` local tariff date (`YYYY-MM-DD`).
 * Returns `null` for malformed dates, impossible calendar days, or bare timestamps without offset.
 */
export function resolveTurkishTariffDateIstanbul(dateOrInstant: string): string | null {
  const trimmed = dateOrInstant.trim();
  if (isValidTurkishCalendarDay(trimmed)) return trimmed;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(trimmed)) {
    return null;
  }
  const dayPart = trimmed.slice(0, 10);
  if (!isValidTurkishCalendarDay(dayPart)) return null;
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return null;
  const localDay = toTurkeyLocalDate(trimmed);
  return isValidTurkishCalendarDay(localDay) ? localDay : null;
}

export function isTurkishTariffVersionMatrixIngested(tariffVersion: string | null | undefined): boolean {
  if (!tariffVersion || tariffVersion.trim() === '') return false;
  const trimmed = tariffVersion.trim();
  const matches = TURKISH_AUTHORIZED_TARIFF_SOURCES_ALL.filter(s => s.tariffVersion === trimmed);
  return matches.length > 0 && matches.every(s => s.matrixIngested === true);
}

export function isTurkishTariffSourceMatrixIngested(
  sourceDocument: string | null | undefined,
  tariffVersion?: string | null,
): boolean {
  if (!sourceDocument || sourceDocument.trim() === '') return false;
  const doc = sourceDocument.trim();
  const trimmedVersion = tariffVersion?.trim();
  const matches = TURKISH_AUTHORIZED_TARIFF_SOURCES_ALL.filter(
    s => s.sourceDocument === doc && (!trimmedVersion || s.tariffVersion === trimmedVersion),
  );
  return matches.length > 0 && matches.every(s => s.matrixIngested === true);
}

export interface TurkishTariffPublishingSummary {
  published2027Status: 'INGESTED' | 'SOURCES_VERIFIED_MATRIX_PENDING' | 'UNAVAILABLE';
  ingestedCount: number;
  totalCount: number;
}

export function getTurkishTariffPublishingSummary(): TurkishTariffPublishingSummary {
  const totalCount = TURKISH_AUTHORIZED_TARIFF_SOURCES_2027.length;
  if (totalCount === 0) {
    return { published2027Status: 'UNAVAILABLE', ingestedCount: 0, totalCount: 0 };
  }
  const ingestedCount = TURKISH_AUTHORIZED_TARIFF_SOURCES_2027.filter(s => s.matrixIngested === true).length;
  const published2027Status =
    ingestedCount === totalCount
      ? 'INGESTED'
      : 'SOURCES_VERIFIED_MATRIX_PENDING';
  return { published2027Status, ingestedCount, totalCount };
}

export function getTurkishTariffCheckedUntil(tariffVersion: string | null | undefined): string | null {
  if (!tariffVersion || tariffVersion.trim() === '') return TURKISH_TARIFF_VERIFIED_UNTIL;
  const matches = TURKISH_AUTHORIZED_TARIFF_SOURCES_ALL.filter(s => s.tariffVersion === tariffVersion);
  if (matches.length === 0) return null;
  return matches.reduce((min, s) => (s.checkedUntil < min ? s.checkedUntil : min), matches[0].checkedUntil);
}

const VALIDITY_SEVERITY: Record<TurkishTariffValidityStatus, number> = {
  VALID: 0,
  NOT_YET_EFFECTIVE: 1,
  EXPIRED_AFTER_CHECKED_UNTIL: 2,
  UNKNOWN: 3,
};

export function evaluateTurkishTariffValidity(
  dateOrInstant: string,
  tariffVersion?: string | null,
): TurkishTariffValidityStatus {
  const localDate = resolveTurkishTariffDateIstanbul(dateOrInstant);
  if (!localDate) return 'UNKNOWN';
  // Without an explicit tariffVersion, evaluate strictly against the ingested 2026 matrix registry (fail-closed in 2027+).
  const matches = tariffVersion
    ? TURKISH_AUTHORIZED_TARIFF_SOURCES_ALL.filter(s => s.tariffVersion === tariffVersion)
    : TURKISH_AUTHORIZED_TARIFF_SOURCES_2026;
  if (matches.length === 0) return 'UNKNOWN';
  if (matches.some(s => localDate >= s.validFrom && localDate <= s.checkedUntil)) return 'VALID';
  if (matches.every(s => localDate > s.checkedUntil)) return 'EXPIRED_AFTER_CHECKED_UNTIL';
  if (matches.every(s => localDate < s.validFrom)) return 'NOT_YET_EFFECTIVE';
  return 'UNKNOWN';
}

export interface TurkishTariffCrossingEventInput {
  crossingAtIso: string;
  tariffVersion: string | null;
  sourceDocument?: string | null;
}

export interface TurkishTariffValidityEvaluation {
  status: TurkishTariffValidityStatus;
  checkedDates: string[];
  transitionDetected: boolean;
  checkedUntil: string | null;
  matrixIngested: boolean;
}

function evaluateMatchesOnDate(
  matches: readonly TurkishAuthorizedTariffSource[],
  localDate: string,
): TurkishTariffValidityStatus {
  if (matches.length === 0) return 'UNKNOWN';
  if (
    matches.some(
      s =>
        localDate >= s.validFrom
        && localDate <= s.checkedUntil
        && (s.effectiveTo == null || localDate <= s.effectiveTo),
    )
  ) {
    return 'VALID';
  }
  if (
    matches.every(
      s => localDate > s.checkedUntil || (s.effectiveTo != null && localDate > s.effectiveTo),
    )
  ) {
    return 'EXPIRED_AFTER_CHECKED_UNTIL';
  }
  if (matches.every(s => localDate < s.validFrom)) return 'NOT_YET_EFFECTIVE';
  return 'UNKNOWN';
}

export function evaluateTurkishTariffValidityForDates(
  datesOrInstants: readonly string[],
  tariffVersion: string | null | undefined,
): TurkishTariffValidityEvaluation {
  if (!tariffVersion || tariffVersion.trim() === '') {
    const checkedDates: string[] = [];
    for (const raw of datesOrInstants) {
      const d = resolveTurkishTariffDateIstanbul(raw);
      if (d && !checkedDates.includes(d)) checkedDates.push(d);
    }
    return {
      status: 'UNKNOWN',
      checkedDates: checkedDates.sort(),
      transitionDetected: checkedDates.length > 1,
      checkedUntil: null,
      matrixIngested: false,
    };
  }
  const checkedDates: string[] = [];
  let worst: TurkishTariffValidityStatus = 'VALID';
  for (const raw of datesOrInstants) {
    const d = resolveTurkishTariffDateIstanbul(raw);
    if (!d) {
      worst = 'UNKNOWN';
      continue;
    }
    if (!checkedDates.includes(d)) checkedDates.push(d);
    const s = evaluateTurkishTariffValidity(d, tariffVersion);
    if (VALIDITY_SEVERITY[s] > VALIDITY_SEVERITY[worst]) worst = s;
  }
  if (datesOrInstants.length === 0) worst = 'UNKNOWN';
  return {
    status: worst,
    checkedDates: checkedDates.sort(),
    transitionDetected: checkedDates.length > 1,
    checkedUntil: getTurkishTariffCheckedUntil(tariffVersion),
    matrixIngested: isTurkishTariffVersionMatrixIngested(tariffVersion),
  };
}

export function evaluateTurkishTariffValidityForEvents(
  events: readonly TurkishTariffCrossingEventInput[],
): TurkishTariffValidityEvaluation {
  if (events.length === 0) {
    return {
      status: 'UNKNOWN',
      checkedDates: [],
      transitionDetected: false,
      checkedUntil: null,
      matrixIngested: false,
    };
  }

  const checkedDates: string[] = [];
  let worst: TurkishTariffValidityStatus = 'VALID';
  let allMatrixIngested = true;
  let minCheckedUntil: string | null = null;
  let expiredCheckedUntil: string | null = null;

  for (const ev of events) {
    const localDate = resolveTurkishTariffDateIstanbul(ev.crossingAtIso);
    if (!localDate) {
      worst = 'UNKNOWN';
      allMatrixIngested = false;
      continue;
    }
    if (!checkedDates.includes(localDate)) checkedDates.push(localDate);

    const version = ev.tariffVersion?.trim();
    if (!version) {
      worst = 'UNKNOWN';
      allMatrixIngested = false;
      continue;
    }

    let matches = TURKISH_AUTHORIZED_TARIFF_SOURCES_ALL.filter(s => s.tariffVersion === version);
    if (ev.sourceDocument !== undefined && ev.sourceDocument !== null) {
      const doc = ev.sourceDocument.trim();
      if (!doc) {
        matches = [];
      } else {
        matches = matches.filter(s => s.sourceDocument === doc);
      }
    }

    if (matches.length === 0) {
      worst = 'UNKNOWN';
      allMatrixIngested = false;
      continue;
    }

    const eventIngested = matches.every(s => s.matrixIngested === true);
    if (!eventIngested) allMatrixIngested = false;

    const eventCheckedUntil = matches.reduce(
      (min, s) => (s.checkedUntil < min ? s.checkedUntil : min),
      matches[0].checkedUntil,
    );
    if (minCheckedUntil === null || eventCheckedUntil < minCheckedUntil) {
      minCheckedUntil = eventCheckedUntil;
    }

    const eventStatus = evaluateMatchesOnDate(matches, localDate);
    if (eventStatus === 'EXPIRED_AFTER_CHECKED_UNTIL') {
      if (expiredCheckedUntil === null || eventCheckedUntil < expiredCheckedUntil) {
        expiredCheckedUntil = eventCheckedUntil;
      }
    }
    if (VALIDITY_SEVERITY[eventStatus] > VALIDITY_SEVERITY[worst]) {
      worst = eventStatus;
    }
  }

  return {
    status: worst,
    checkedDates: checkedDates.sort(),
    transitionDetected: checkedDates.length > 1,
    checkedUntil: expiredCheckedUntil ?? minCheckedUntil,
    matrixIngested: allMatrixIngested,
  };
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
