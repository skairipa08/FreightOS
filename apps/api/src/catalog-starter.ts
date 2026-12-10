import { createHash } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { importCatalog } from './catalog-import';

const day = '2026-12-10';
const reference = {
  key: 'freightos-cpie', publisher: 'FreightOS', version: '0.2', license: 'Proje araştırması',
  permission: 'AUTHORIZED', retrievedOn: day, scope: 'Sayfa 3–6 ve 17. Avrupa ve Türkiye araştırma başlangıcı.',
  referenceHash: 'f39bad8dd76d79ad2434ba8d629932d22940f496b58e465b8540872a5fde768f',
};

const brands = [
  ['Mercedes-Benz', 'Actros|Actros L|Arocs|eActros', 'Axor|Actros MP1–MP4'],
  ['Volvo', 'FH|FH Aero|FH16|FM|FMX', 'FH12|FH13'],
  ['Scania', 'R|S|G|P', '4 Serisi'],
  ['MAN', 'TGX|TGS|TGM|eTGX', 'TGA|F2000'],
  ['DAF', 'XF|XG|XG+|XD|XB', 'XF95|XF105|CF|LF'],
  ['Renault Trucks', 'T|T High|C|K|D|E-Tech T', 'Premium|Magnum|Kerax'],
  ['Iveco', 'S-Way|X-Way|T-Way|Eurocargo', 'Stralis|EuroStar|Trakker'],
  ['Ford Trucks', 'F-MAX|F-Line', 'Cargo 1838|Cargo 1846|Cargo 1848'],
  ['BMC', 'Tuğra', 'Professional'],
  ['Tatra', 'Phoenix|Force', 'T815'],
  ['Sisu', 'Polar', 'E11|E12|E14|E18'],
  ['Fuso', 'Canter|eCanter', 'Eski Canter'],
  ['Isuzu', 'N|F', 'NPR|NQR|FSR'],
  ['Hyundai', 'XCIENT|XCIENT Fuel Cell', 'Trago'],
  ['BYD', 'ETM6|ETH8', ''],
  ['Foton', 'Auman', ''],
  ['Sitrak', 'C7H|C9H', ''],
  ['Shacman', 'X3000|X5000|X6000', 'F2000|F3000'],
  ['Kamaz', '5490|54901', '5460'],
  ['MAZ', '5440|6430', ''],
] as const;

const keyText = (value: string) => value.toLowerCase().replaceAll('+', '-plus').replaceAll('ı', 'i')
  .normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const candidates = brands.flatMap(([manufacturer, current, historic]) =>
  [current, historic].flatMap((list, group) => list.split('|').filter(Boolean).map(family => ({
    kind: 'CANDIDATE', key: 'candidate-' + keyText(manufacturer) + '-' + keyText(family),
    name: family, evidence: 'U', sourceRef: 'CPIE 0.2 · s. 3', manufacturer, family, historic: group === 1,
  }))));

export const researchCurves = [
  ['P01', '19', '21', '23', '25', '27', '29'],
  ['P02', '21', '23.4', '25.8', '28.2', '30.6', '33'],
  ['P03', '23', '25.6', '28.2', '30.8', '33.4', '36'],
  ['P04', '25', '28', '31', '34', '37', '40'],
  ['P05', '27', '30', '33', '36', '39', '42'],
].map(([name, ...points]) => ({
  kind: 'CURVE', key: name.toLowerCase(), name, evidence: 'C', sourceRef: 'CPIE 0.2 · s. 5 ve 17',
  mission: 'LONG_HAUL', trailerKind: 'CURTAINSIDER', axleConfiguration: '4x2', approximateCurbKg: 15000,
  maxGrossKg: 40000, review: 'RESEARCH',
  configuration: { energy: 'DIESEL', unit: 'L_100KM', configuration: 'TRACTOR_TRAILER', basis: 'PAYLOAD_KG',
    includesAdBlue: false, includesIdle: false, includesAuxiliary: false,
    points: points.map((consumption, index) => ({ kg: String(index * 5000), consumption })) },
}));

const ranges = ([
  ['rigid-075', '7.5 t', 'RIGID', '11', '15', '15', '20'],
  ['rigid-12', '12 t', 'RIGID', '14', '18', '19', '24'],
  ['rigid-18', '18 t', 'RIGID', '17', '22', '23', '30'],
  ['rigid-26', '26 t', 'RIGID', '20', '27', '28', '36'],
  ['solo', '4×2', 'TRACTOR_SOLO', '13', '19', null, null],
  ['combination-40', '40 t', 'TRACTOR_TRAILER', '19', '25', '29', '40'],
  ['combination-44', '44 t', 'TRACTOR_TRAILER', '20', '27', '32', '42'],
  ['combination-60', '60 t', 'TRACTOR_TRAILER', '24', '34', '39', '52'],
] as const).map(([code, name, configuration, emptyMin, emptyMax, loadedMin, loadedMax]) => ({
  kind: 'RANGE', key: 'range-' + code, name, evidence: 'C', sourceRef: 'CPIE 0.2 · s. 6',
  configuration, emptyMin, emptyMax, loadedMin, loadedMax,
}));

const pending = [
  ['Scania Super 460 R', '23.61'], ['Scania Super 500 S', '25.34'], ['Scania S770 V8', '31.64'],
  ['Actros 1845', '25.10'], ['Actros 1853', '28.73'], ['MAN TGX 18.510', '22.68'], ['MAN TGX 18.680', '34.13'],
  ['DAF XG+ 480', '23.25'], ['DAF XF105.460', '30.29'], ['Renault T480 TC', '23.51'], ['Renault T520 High', '26.53'],
  ['Renault Magnum 520', '33.35'], ['Iveco S-Way 530', '26.50'], ['Iveco S-Way 480', '24.61'],
  ['Iveco Stralis 560', '33.38'], ['Ford F-MAX 500', '37.00'],
].map(([name, consumption]) => ({
  kind: 'OBSERVATION', key: 'unverified-' + keyText(name), name, evidence: 'U', sourceRef: 'CPIE 0.2 · s. 4',
  context: 'ROAD_TEST', energy: 'DIESEL', unit: 'L_100KM', consumption, conditions: 'Ölçüm koşulları doğrulanmadı.',
}));

const ford = {
  key: 'ford-trucks-gen2', publisher: 'Ford Trucks', version: '2025-02',
  url: 'https://media.fordtrucks.com.tr/Uploads/11nisanteknikfoylertr/f-maxserisi-tr.pdf',
  license: 'Yalnızca teknik olgular', permission: 'FACTS_ONLY', retrievedOn: day, scope: 'Türkiye teknik föyü, seçili F-MAX varyantları.',
};
const fordModels = [
  ['ford-f-max-gen2-510', 'F-MAX 510', 600, 78],
  ['ford-f-max-gen2-max-range', 'F-MAX Max Range 510', 1350, 78],
  ['ford-f-max-gen2-midilli', 'F-MAX Midilli 510', 920, 55],
].map(([key, name, dieselTankL, adBlueTankL]) => ({
  kind: 'VARIANT', key, name, manufacturer: 'Ford Trucks', family: 'F-MAX', evidence: 'A', sourceRef: 'Teknik föy · s. 2',
  category: 'TRACTOR', market: 'TR',
  engine: { family: 'Ecotorq GEN2', energy: 'DIESEL', displacementL: 12.74, powerKw: 375, powerPs: 510 },
  technical: { axleConfiguration: '4x2', axleCount: 2, euroClass: 'Euro 6', dieselTankL, adBlueTankL },
}));
const legacyFord = {
  ...ford, key: 'ford-trucks-gen15', version: '2024-09', scope: 'İngilizce teknik föy, Ecotorq GEN1.5.',
  url: 'https://media.fordtrucks.com.tr/Uploads/aracteknikfoyleri_131124/en/f-maxseries-en.pdf',
};
const legacyModel = {
  ...fordModels[0], key: 'ford-f-max-gen15-500', name: 'F-MAX 500', market: null,
  engine: { family: 'Ecotorq GEN1.5', energy: 'DIESEL', displacementL: 12.74, powerKw: 368, powerPs: 500 },
  technical: { axleConfiguration: '4x2', axleCount: 2, euroClass: 'Euro 6', transmission: 'Ecotorq 16S 2600 DD AMT' },
};

const cnr = {
  key: 'cnr-longue-distance', publisher: 'CNR', version: '2025',
  url: 'https://www.cnr.fr/espaces/2/indicateurs/5?noContext=1', license: 'Yalnızca kaynaklı tekil gözlem',
  permission: 'FACTS_ONLY', retrievedOn: day, scope: 'Fransa uzun mesafe dizel ağır taşıt işletmeciliği örneklemi.',
};
const cnrObservation = {
  kind: 'OBSERVATION', key: 'cnr-2025-long-haul', name: 'CNR 2025', evidence: 'B', sourceRef: 'Enquête longue distance 2025',
  context: 'FLEET_STUDY', mission: 'LONG_HAUL', energy: 'DIESEL', unit: 'L_100KM', consumption: '29.6',
  conditions: 'Fransa uzun mesafe dizel filosu. 44 t çalışma sınıfı; ölçülen brüt ağırlık belirtilmedi.',
};
const trucker = {
  key: 'trucker-volvo-2025', publisher: 'Trucker', version: '01/2025',
  url: 'https://www.volvotrucks.com/content/dam/volvo-trucks/markets/global/news-stories/fh-aero-test-results/final_SD_eng_TR_01_2025_Volvo_mAnz_WZ.pdf',
  license: 'Yalnızca kaynaklı tekil gözlem', permission: 'FACTS_ONLY', retrievedOn: day,
  scope: 'Volvo tarafından yeniden yayımlanan Trucker yol testi.',
};
const truckerObservation = {
  kind: 'OBSERVATION', key: 'trucker-volvo-fh-aero-500', name: 'Volvo FH Aero 500 I-Save', evidence: 'B',
  sourceRef: 'Trucker 01/2025 · tüketim ve hız tablosu', context: 'ROAD_TEST', mission: 'MIXED', energy: 'DIESEL', unit: 'L_100KM',
  consumption: '23.49', distanceKm: 342.8, grossKg: 32000, speedKmh: 79.88, includesAdBlue: true,
  conditions: 'Karma güzergâh. Yayımlanan toplama AdBlue oransal olarak dahil.',
};
const truckerPanel = {
  ...trucker, key: 'trucker-comparison-2025', scope: 'Volvo yeniden yayımındaki üç karşılaştırma gözlemi.',
};
const panelComparisons = [
  ['trucker-fh-500-tc', 'Volvo FH 500 TC', '24.6', 80.4],
  ['trucker-scania-460-r', 'Scania 460 R', '24.7', 79.7],
  ['trucker-daf-xf-480', 'DAF XF 480', '24.6', 79.4],
].map(([key, name, consumption, speedKmh]) => ({
  kind: 'OBSERVATION', key, name, evidence: 'B', sourceRef: 'Trucker 01/2025 · karşılaştırma paneli',
  context: 'ROAD_TEST', energy: 'DIESEL', unit: 'L_100KM', consumption, speedKmh, includesAdBlue: true,
  conditions: 'Karşılaştırma panelinde yayımlanan, AdBlue dahil ölçüm. Tam test mesafesi ve ağırlığı bu kayda aktarılmadı.',
}));
const icct2017 = {
  key: 'icct-hdv-2017', publisher: 'ICCT', version: '2017-07',
  url: 'https://theicct.org/publication/fuel-efficiency-technology-in-european-heavy-duty-vehicles-baseline-and-potential-for-the-2020-2030-timeframe/',
  license: 'Yalnızca kaynaklı tekil gözlem', permission: 'FACTS_ONLY', retrievedOn: day,
  scope: '2015 referanslı 4×2 ağır vasıtanın uzun yol simülasyonu.',
};
const icct2018 = {
  ...icct2017, key: 'icct-hdv-2018', version: '2018-04',
  url: 'https://theicct.org/publication/comparison-of-fuel-consumption-and-emissions-for-representative-heavy-duty-vehicles-in-europe/',
  scope: 'TU Graz ve ICCT kontrollü çekici-dorse test karşılaştırması.',
};
const icctBaseline = {
  kind: 'OBSERVATION', key: 'icct-long-haul-2017', name: 'ICCT 2015 referansı', evidence: 'B',
  sourceRef: 'ICCT 2017 · 2015 baseline', context: 'SIMULATION', mission: 'LONG_HAUL', energy: 'DIESEL', unit: 'L_100KM',
  consumption: '33.1', payloadKg: 19300, conditions: '4×2, 40 t teknik sınıfı, uzun yol simülasyonu.',
};
const icctMeasured = {
  ...icctBaseline, key: 'icct-long-haul-2018', name: 'ICCT kontrollü test', sourceRef: 'ICCT 2018 · Long Haul',
  context: 'CONTROLLED_TEST', consumption: '29.9', payloadKg: null, conditions: 'Temsili çekici-dorse, laboratuvar ve standart uzun yol çevrimi.',
};
const trailer = {
  key: 'schmitz-s-cs-paper', publisher: 'Schmitz Cargobull', version: 'S.CS PAPER',
  url: 'https://www.cargobull.com/en/products/curtainsider/curtainsider-semi-trailer/s-cs-paper',
  license: 'Yalnızca teknik olgular', permission: 'FACTS_ONLY', retrievedOn: day, scope: 'S.CS PAPER ürün sayfası, palet kapasitesi.',
};
const trailerModel = {
  kind: 'VARIANT', key: 'schmitz-s-cs-paper', name: 'S.CS PAPER', manufacturer: 'Schmitz Cargobull',
  family: 'S.CS', evidence: 'A', sourceRef: 'Üretici · Technical data', category: 'TRAILER',
  trailerKind: 'CURTAINSIDER', technical: { pallets: 34 },
};

export async function seedCatalog(db: PrismaClient) {
  const results = [];
  for (const [manifest, data] of [
    [reference, [...candidates, ...researchCurves, ...ranges, ...pending]],
    [ford, fordModels], [legacyFord, [legacyModel]], [trailer, [trailerModel]], [cnr, [cnrObservation]], [trucker, [truckerObservation]],
    [truckerPanel, panelComparisons], [icct2017, [icctBaseline]], [icct2018, [icctMeasured]],
  ] as const) {
    const rows = data.map(row => JSON.stringify(row));
    const fileHash = createHash('sha256').update(rows.join('\n')).digest('hex');
    async function* stream() { yield* rows; }
    results.push({ source: manifest.key, ...await importCatalog(db, manifest, fileHash, stream()) });
  }
  return results;
}
