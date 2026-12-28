export interface FleetDemoVehicle {
  plate: string;
  plateCountry: string;
  type: 'TRACTOR' | 'RIGID' | 'VAN' | 'TRAILER';
  make: string;
  model: string;
  payloadKg: number;
  status: 'AVAILABLE' | 'ON_TRIP' | 'MAINTENANCE' | 'OUT_OF_SERVICE';
}

export interface FleetDemoProfile {
  id: string;
  code: string;
  labelTr: string;
  labelEn: string;
  summaryTr: string;
  summaryEn: string;
  vehicleCount: number;
  driverCount: number;
  availableCount: number;
  onTripCount: number;
  maintenanceCount: number;
  vehicles: FleetDemoVehicle[];
}

function buildFleetVehicles(
  prefix: string,
  specs: Array<{
    type: FleetDemoVehicle['type'];
    make: string;
    model: string;
    payloadKg: number;
    status: FleetDemoVehicle['status'];
    country?: string;
  }>,
): FleetDemoVehicle[] {
  return specs.map((spec, idx) => ({
    plate: `${prefix}-${String(idx + 1).padStart(2, '0')}`,
    plateCountry: spec.country ?? 'TR',
    type: spec.type,
    make: spec.make,
    model: spec.model,
    payloadKg: spec.payloadKg,
    status: spec.status,
  }));
}

function makeProfile(
  id: string,
  code: string,
  labelTr: string,
  labelEn: string,
  summaryTr: string,
  summaryEn: string,
  driverCount: number,
  vehicles: FleetDemoVehicle[],
): FleetDemoProfile {
  return {
    id,
    code,
    labelTr,
    labelEn,
    summaryTr,
    summaryEn,
    vehicleCount: vehicles.length,
    driverCount,
    availableCount: vehicles.filter(v => v.status === 'AVAILABLE').length,
    onTripCount: vehicles.filter(v => v.status === 'ON_TRIP').length,
    maintenanceCount: vehicles.filter(v => v.status === 'MAINTENANCE' || v.status === 'OUT_OF_SERVICE').length,
    vehicles,
  };
}

export const FLEET_DEMO_PRESETS: readonly FleetDemoProfile[] = [
  makeProfile(
    'f1-independent-carrier',
    'F1',
    'Bağımsız taşıyıcı (1 çekici)',
    'Independent carrier (1 truck)',
    'Tek çekicili bireysel taşıyıcı ve tek sürücü',
    'Single-truck independent carrier with one driver',
    1,
    buildFleetVehicles('34 IND', [
      { type: 'TRACTOR', make: 'Ford Trucks', model: 'F-MAX', payloadKg: 24000, status: 'AVAILABLE' },
    ]),
  ),
  makeProfile(
    'f2-small-fleet',
    'F2',
    'Küçük filo (5 araç)',
    'Small fleet (5 vehicles)',
    '4 çekici ve 1 rijit kamyon · 5 sürücü',
    '4 tractors and 1 rigid truck · 5 drivers',
    5,
    buildFleetVehicles('34 SML', [
      { type: 'TRACTOR', make: 'Ford Trucks', model: 'F-MAX', payloadKg: 24000, status: 'AVAILABLE' },
      { type: 'TRACTOR', make: 'Volvo', model: 'FH 500', payloadKg: 24000, status: 'ON_TRIP' },
      { type: 'TRACTOR', make: 'Mercedes-Benz', model: 'Actros 1848', payloadKg: 24000, status: 'AVAILABLE' },
      { type: 'TRACTOR', make: 'Scania', model: 'R 450', payloadKg: 24000, status: 'MAINTENANCE' },
      { type: 'RIGID', make: 'Isuzu', model: 'NPR 8', payloadKg: 5200, status: 'AVAILABLE' },
    ]),
  ),
  makeProfile(
    'f3-medium-fleet',
    'F3',
    'Orta filo (10 araç)',
    'Medium fleet (10 vehicles)',
    '7 çekici, 2 rijit kamyon, 1 panelvan · 9 sürücü',
    '7 tractors, 2 rigid trucks, 1 van · 9 drivers',
    9,
    buildFleetVehicles(
      '06 MED',
      Array.from({ length: 10 }, (_, idx) => ({
        type: idx < 7 ? 'TRACTOR' : idx < 9 ? 'RIGID' : 'VAN',
        make: idx < 7 ? 'Ford Trucks' : idx < 9 ? 'Fuso' : 'Ford',
        model: idx < 7 ? 'F-MAX' : idx < 9 ? 'Canter' : 'Transit',
        payloadKg: idx < 7 ? 24000 : idx < 9 ? 4800 : 1200,
        status: idx % 5 === 0 ? 'MAINTENANCE' : idx % 3 === 0 ? 'ON_TRIP' : 'AVAILABLE',
      })),
    ),
  ),
  makeProfile(
    'f4-mixed-fleet',
    'F4',
    'Karma filo (çekici + rijit + dorse)',
    'Mixed fleet (tractors, rigids, trailers)',
    'Çekici, rijit kamyon ve tenteli/frigo dorseler',
    'Tractors, rigid trucks and curtainsider/reefer trailers',
    6,
    buildFleetVehicles('34 MIX', [
      { type: 'TRACTOR', make: 'Ford Trucks', model: 'F-MAX', payloadKg: 24000, status: 'AVAILABLE' },
      { type: 'TRACTOR', make: 'Volvo', model: 'FH 460', payloadKg: 24000, status: 'ON_TRIP' },
      { type: 'RIGID', make: 'Mercedes-Benz', model: 'Atego 1218', payloadKg: 7200, status: 'AVAILABLE' },
      { type: 'RIGID', make: 'Isuzu', model: 'NLR', payloadKg: 3500, status: 'AVAILABLE' },
      { type: 'TRAILER', make: 'Schmitz', model: 'S.CS Universal', payloadKg: 27000, status: 'AVAILABLE', country: 'DE' },
      { type: 'TRAILER', make: 'Krone', model: 'Cool Liner', payloadKg: 26000, status: 'MAINTENANCE', country: 'DE' },
    ]),
  ),
  makeProfile(
    'f5-light-commercial',
    'F5',
    'Hafif ticari araç filosu (panelvan)',
    'Light commercial fleet (vans)',
    'Şehir içi ve ekspres dağıtım için 6 panelvan',
    '6 vans for urban and express distribution',
    6,
    buildFleetVehicles('34 VAN', [
      { type: 'VAN', make: 'Ford', model: 'E-Transit', payloadKg: 1100, status: 'AVAILABLE' },
      { type: 'VAN', make: 'Ford', model: 'Transit 350', payloadKg: 1400, status: 'AVAILABLE' },
      { type: 'VAN', make: 'Renault', model: 'Kangoo Van', payloadKg: 800, status: 'ON_TRIP' },
      { type: 'VAN', make: 'Ford', model: 'Courier', payloadKg: 650, status: 'AVAILABLE' },
      { type: 'VAN', make: 'Mercedes-Benz', model: 'Sprinter', payloadKg: 1350, status: 'ON_TRIP' },
      { type: 'VAN', make: 'Ford', model: 'Transit 350', payloadKg: 1400, status: 'MAINTENANCE' },
    ]),
  ),
  makeProfile(
    'f6-large-fleet',
    'F6',
    'Büyük filo (30 araç, karma müsaitlik)',
    'Large fleet (30 vehicles, mixed availability)',
    'Bölgesel ve uluslararası 30 araçlık operasyon',
    '30-vehicle regional and international operation',
    26,
    buildFleetVehicles(
      '34 BIG',
      Array.from({ length: 30 }, (_, idx) => ({
        type: idx < 18 ? 'TRACTOR' : idx < 24 ? 'TRAILER' : idx < 27 ? 'RIGID' : 'VAN',
        make: idx < 18 ? 'Ford Trucks' : idx < 24 ? 'Schmitz' : idx < 27 ? 'Fuso' : 'Ford',
        model: idx < 18 ? 'F-MAX' : idx < 24 ? 'S.CS' : idx < 27 ? 'Canter' : 'Transit',
        payloadKg: idx < 18 ? 24000 : idx < 24 ? 27000 : idx < 27 ? 4800 : 1200,
        status:
          idx % 10 === 0
            ? 'OUT_OF_SERVICE'
            : idx % 7 === 0
              ? 'MAINTENANCE'
              : idx % 3 === 0
                ? 'ON_TRIP'
                : 'AVAILABLE',
      })),
    ),
  ),
];

export interface MarketplaceDemoListingPreset {
  id: string;
  code: string;
  labelTr: string;
  labelEn: string;
  title: string;
  originCountry: string;
  originCity: string;
  destinationCountry: string;
  destinationCity: string;
  category: string;
  description: string;
  weightKg: number;
  volumeM3: number;
  pallets: number;
  mode: 'FTL' | 'LTL';
  vehicleType: 'TRACTOR' | 'RIGID' | 'VAN' | '';
  currency: 'EUR' | 'TRY' | 'USD' | 'GBP';
  price: string;
}

export const MARKETPLACE_DEMO_PRESETS: readonly MarketplaceDemoListingPreset[] = [
  {
    id: 'l1-domestic-ftl',
    code: 'L1',
    labelTr: 'Yurt içi tam kamyon (FTL)',
    labelEn: 'Domestic full truckload (FTL)',
    title: 'İstanbul–Ankara sanayi paleti (Demo)',
    originCountry: 'TR',
    originCity: 'İstanbul',
    destinationCountry: 'TR',
    destinationCity: 'Ankara',
    category: 'Sanayi ürünleri',
    description: '33 palet tam kamyon standart kuru yük (sentetik demo)',
    weightKg: 21000,
    volumeM3: 82,
    pallets: 33,
    mode: 'FTL',
    vehicleType: 'TRACTOR',
    currency: 'EUR',
    price: '1120.00',
  },
  {
    id: 'l2-intl-tr-eu',
    code: 'L2',
    labelTr: 'Uluslararası TR–Avrupa taşıma',
    labelEn: 'International Turkey–Europe',
    title: 'İstanbul–Münih otomotiv parçaları (Demo)',
    originCountry: 'TR',
    originCity: 'İstanbul',
    destinationCountry: 'DE',
    destinationCity: 'München',
    category: 'Otomotiv',
    description: 'Sınır geçişli FTL otomotiv tedarik yükü (sentetik demo)',
    weightKg: 18800,
    volumeM3: 74,
    pallets: 28,
    mode: 'FTL',
    vehicleType: 'TRACTOR',
    currency: 'EUR',
    price: '4650.00',
  },
  {
    id: 'l3-small-van',
    code: 'L3',
    labelTr: 'Küçük ticari araç yükü',
    labelEn: 'Small commercial vehicle load',
    title: 'Ankara–Konya ekspres yedek parça (Demo)',
    originCountry: 'TR',
    originCity: 'Ankara',
    destinationCountry: 'TR',
    destinationCity: 'Konya',
    category: 'Ekspres parça',
    description: 'Panelvan uyumlu hafif acil parça sevkiyatı (sentetik demo)',
    weightKg: 1100,
    volumeM3: 8,
    pallets: 3,
    mode: 'LTL',
    vehicleType: 'VAN',
    currency: 'EUR',
    price: '340.00',
  },
  {
    id: 'l4-partial-ltl',
    code: 'L4',
    labelTr: 'Parsiyel / konsolide yük',
    labelEn: 'Partial / consolidated cargo',
    title: 'Bursa–İzmir parsiyel tekstil (Demo)',
    originCountry: 'TR',
    originCity: 'Bursa',
    destinationCountry: 'TR',
    destinationCity: 'İzmir',
    category: 'Tekstil',
    description: 'Paylaşımlı araca uygun 6 palet tekstil (sentetik demo)',
    weightKg: 3200,
    volumeM3: 18,
    pallets: 6,
    mode: 'LTL',
    vehicleType: 'RIGID',
    currency: 'EUR',
    price: '490.00',
  },
  {
    id: 'l5-return-load',
    code: 'L5',
    labelTr: 'Dönüş yükü fırsatı',
    labelEn: 'Return-load opportunity',
    title: 'Münih–Rotterdam dönüş ambalaj yükü (Demo)',
    originCountry: 'DE',
    originCity: 'München',
    destinationCountry: 'NL',
    destinationCity: 'Rotterdam',
    category: 'Ambalaj',
    description: 'Boş dönüşü azaltan geri yük fırsatı (sentetik demo)',
    weightKg: 16000,
    volumeM3: 64,
    pallets: 24,
    mode: 'FTL',
    vehicleType: 'TRACTOR',
    currency: 'EUR',
    price: '1620.00',
  },
  {
    id: 'l6-recurring',
    code: 'L6',
    labelTr: 'Tekrarlayan taşıma talebi',
    labelEn: 'Recurring transport request',
    title: 'Haftalık Kocaeli–Bursa hat yükü (Demo)',
    originCountry: 'TR',
    originCity: 'Kocaeli',
    destinationCountry: 'TR',
    destinationCity: 'Bursa',
    category: 'Üretim malzemesi',
    description: 'Düzenli haftalık fabrika besleme yükü (sentetik demo)',
    weightKg: 14500,
    volumeM3: 52,
    pallets: 20,
    mode: 'FTL',
    vehicleType: 'TRACTOR',
    currency: 'EUR',
    price: '480.00',
  },
  {
    id: 'l7-urgent',
    code: 'L7',
    labelTr: 'Acil sevkiyat',
    labelEn: 'Urgent shipment',
    title: 'İstanbul–Eskişehir acil makine parçası (Demo)',
    originCountry: 'TR',
    originCity: 'İstanbul',
    destinationCountry: 'TR',
    destinationCity: 'Eskişehir',
    category: 'Makine',
    description: 'Üretim duruşunu önleyen öncelikli teslimat (sentetik demo)',
    weightKg: 950,
    volumeM3: 6,
    pallets: 2,
    mode: 'LTL',
    vehicleType: 'VAN',
    currency: 'EUR',
    price: '560.00',
  },
  {
    id: 'l8-competing',
    code: 'L8',
    labelTr: 'Rakip fiyatlı karşılaştırma ilanı',
    labelEn: 'Competing corridor listing',
    title: 'Rotterdam–Münih alternatif FTL yükü (Demo)',
    originCountry: 'NL',
    originCity: 'Rotterdam',
    destinationCountry: 'DE',
    destinationCity: 'München',
    category: 'Endüstriyel bileşen',
    description: 'Aynı koridorda karşılaştırmalı rakip ilan (sentetik demo)',
    weightKg: 20000,
    volumeM3: 76,
    pallets: 30,
    mode: 'FTL',
    vehicleType: 'TRACTOR',
    currency: 'EUR',
    price: '2450.00',
  },
];
