'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import {
  driverPageSchema,
  financeCurrency,
  matchingSearchInputSchema,
  matchingSearchResponseSchema,
  matchingSortObjectiveSchema,
  returnLoadResponseSchema,
  returnLoadSearchInputSchema,
  tripPageSchema,
  vehiclePageSchema,
  type MatchingCandidate,
  type MatchingReason,
  type MatchingSortObjective,
  type ReturnLoadCandidate,
} from '@freightos/contracts';
import { AlertTriangle, ArrowRightLeft, Calculator, CheckCircle2, Clock, Sparkles, Truck, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { RegionalField } from '@/features/accounts/regional-field';
import type { QuotePrefill } from './finance-calculator';
import { marketKey } from './marketplace-api';
import { useMarketCopy } from './marketplace-copy';
import { formatOperationTime } from './operations-time';
import { OperationPager, OperationResult, type OperationContext } from './operations-ui';
import { useWorkspaceRequest } from './workspace-request';
import { MATCHING_DEMO_PRESETS } from '../demo-workspace/consolidation-presets';

type Translator = (trText: string, enText: string, deText: string) => string;

const REASON_MESSAGES: Record<string, [string, string, string]> = {
  OWN_LISTING: [
    'Şirketin kendi ilanı taşıyıcı önerisi olarak eşleştirilemez.',
    'Own organization listings cannot be matched as carrier opportunities.',
    'Eigene Inserate können nicht als Frachtführer-Angebot zugeordnet werden.',
  ],
  APERTURE:['Paket kapıdan veya kasadan geçmiyor','Package exceeds door or bay','Paket passt nicht durch Tür oder in Aufbau'],
  BODY:['Kasa uygun değil','Incompatible body','Aufbau ungeeignet'],
  FLOOR:['Taban alanı yetersiz','Insufficient floor space','Bodenfläche zu klein'],
  PLACEMENT:['Yerleşim kontrolü gerekli','Review placement','Platzierung prüfen'],
  AXLE_DISTRIBUTION:['Dingil dağılımını kontrol edin','Check axle distribution','Achslast prüfen'],
  GROSS_UNKNOWN:['Brüt ağırlık bilinmiyor','Gross mass unknown','Gesamtgewicht unbekannt'],
  GEOMETRY:['Ölçüler eksik','Dimensions incomplete','Maße unvollständig'],
  UNAUTHORIZED_DIRECT_REQUEST: [
    'Doğrudan talep başka bir taşıyıcı kuruluşa yönlendirilmiştir.',
    'Direct request is addressed to another carrier organization.',
    'Diese Direktanfrage richtet sich an ein anderes Unternehmen.',
  ],
  ACCESS_ALLOWED: [
    'İlan erişim yetkisi doğrulandı.',
    'Listing access scope verified.',
    'Zugriffsberechtigung für das Inserat bestätigt.',
  ],
  LISTING_NOT_PUBLISHED: [
    'İlan yayında değil.',
    'Listing is not currently published.',
    'Das Inserat ist nicht veröffentlicht.',
  ],
  LISTING_EXPIRED: [
    'İlanın teklif son tarihi geçmiş.',
    'Listing bidding deadline has passed.',
    'Die Angebotsfrist des Inserats ist abgelaufen.',
  ],
  LISTING_OPEN: [
    'İlan aktif ve teklif verilebilir durumda.',
    'Listing is active and open for bidding.',
    'Das Inserat ist aktiv und für Gebote geöffnet.',
  ],
  MOTOR_VEHICLE_REQUIRED: [
    'Ana araç olarak çekici, rijit kamyon veya hafif ticari araç seçilmelidir.',
    'Primary unit must be a motor vehicle (tractor, rigid truck, or van).',
    'Als Hauptfahrzeug muss ein Motorfahrzeug (Sattelzugmaschine, Sololastwagen oder Transporter) gewählt werden.',
  ],
  TRAILER_REQUIRED_FOR_TRACTOR: [
    'Çekici için uyumlu bir dorse seçilmelidir.',
    'A compatible trailer must be selected for a tractor.',
    'Für eine Sattelzugmaschine muss ein passender Auflieger gewählt werden.',
  ],
  TRAILER_NOT_ALLOWED_FOR_UNIT: [
    'Römork bağlantısını, belge eşleşmesini ve ağırlık sınırlarını kontrol edin.',
    'Check the trailer coupling, matching approval and weight limits.',
    'Kupplung, gemeinsame Freigabe und Gewichtsgrenzen prüfen.',
  ],
  INVALID_TRAILER_ASSET: [
    'Seçilen ek birim dorse tipinde değil.',
    'Selected coupled asset is not a trailer.',
    'Die gewählte angehängte Einheit ist kein Auflieger.',
  ],
  VEHICLE_TYPE_MISMATCH: [
    'Araç kategorisi ilanın talep ettiği araç tipiyle uyuşmuyor.',
    'Vehicle category does not match the listing requirement.',
    'Die Fahrzeugkategorie entspricht nicht der Inseratsanforderung.',
  ],
  VEHICLE_TYPE_MATCHED: [
    'Araç kategorisi ilan gereksinimiyle uyumlu.',
    'Vehicle category matches listing requirement.',
    'Die Fahrzeugkategorie entspricht der Anforderung.',
  ],
  TRAILER_KIND_MISSING_UNIT: [
    'İlan belirli bir dorse tipi gerektiriyor ancak dorse atanmadı.',
    'Listing requires a specific trailer type, but no trailer is assigned.',
    'Das Inserat erfordert einen bestimmten Aufliegertyp, es ist jedoch kein Auflieger zugewiesen.',
  ],
  TRAILER_KIND_UNKNOWN: [
    'Dorse tipi kayıtlı değil; sevkiyat öncesi doğrulama gerekir.',
    'Trailer type is unrecorded; verification required before dispatch.',
    'Aufliegertyp nicht erfasst; Prüfung vor Disposition erforderlich.',
  ],
  TRAILER_KIND_MISMATCH: [
    'Dorse tipi ilan gereksinimiyle uyuşmuyor.',
    'Trailer type does not match listing requirement.',
    'Der Aufliegertyp entspricht nicht der Inseratsanforderung.',
  ],
  TRAILER_KIND_MATCHED: [
    'Dorse tipi ilanla uyumlu.',
    'Trailer type matches listing requirement.',
    'Der Aufliegertyp stimmt überein.',
  ],
  TRAILER_KIND_NOT_TRACTOR: [
    'İlan dorse tipi gerektiriyor; seçilen motorlu araç dorse çekmiyor.',
    'Listing requires a trailer type; the selected motor vehicle cannot couple a trailer.',
    'Das Inserat erfordert einen Auflieger; das gewählte Fahrzeug kann keinen Auflieger ziehen.',
  ],
  PAYLOAD_CAPACITY_EXCEEDED: [
    'Yük ağırlığı kayıtlı çekici veya dorse taşıma kapasitesini aşıyor.',
    'Cargo weight exceeds registered tractor or trailer payload capacity.',
    'Das Ladungsgewicht überschreitet die erfasste Nutzlast von Zugmaschine oder Auflieger.',
  ],
  PAYLOAD_UNKNOWN: [
    'Kritik çekici veya dorse taşıma kapasitesi (kg) eksik; bilinmeyen kapasite sınırsız sayılmaz.',
    'Critical tractor or trailer payload capacity (kg) is missing; unknown capacity is not treated as unlimited.',
    'Kritische Nutzlastangabe (kg) fehlt; unbekannte Kapazität gilt nicht als unbegrenzt.',
  ],
  PAYLOAD_CAPACITY_OK: [
    'Kayıtlı taşıma kapasitesi yük ağırlığı için yeterli.',
    'Registered payload capacity covers cargo weight.',
    'Die erfasste Nutzlast deckt das Ladungsgewicht ab.',
  ],
  VOLUME_UNKNOWN: [
    'İlan hacim gerektiriyor ancak araç/dorse hacim (m³) verisi eksik.',
    'Listing specifies cargo volume (m³), but asset volume capacity is missing.',
    'Das Inserat erfordert Volumenangaben (m³), aber die Fahrzeugdaten fehlen.',
  ],
  VOLUME_CAPACITY_EXCEEDED: [
    'Yük hacmi kayıtlı m³ kapasitesini aşıyor.',
    'Cargo volume exceeds registered m³ capacity.',
    'Das Ladungsvolumen überschreitet das erfasste Volumen (m³).',
  ],
  VOLUME_CAPACITY_OK: [
    'Hacim kapasitesi yeterli.',
    'Volume capacity is sufficient.',
    'Die Volumenkapazität reicht aus.',
  ],
  PALLETS_UNKNOWN: [
    'İlan palet kapasitesi gerektiriyor ancak palet verisi eksik.',
    'Listing specifies pallet capacity, but asset pallet count is unrecorded.',
    'Das Inserat erfordert Palettenstellplätze, aber die Angabe am Fahrzeug fehlt.',
  ],
  PALLET_CAPACITY_EXCEEDED: [
    'Yük palet sayısı kayıtlı palet kapasitesini aşıyor.',
    'Cargo pallet count exceeds registered pallet capacity.',
    'Die Palettenanzahl überschreitet die erfasste Stellplatzkapazität.',
  ],
  PALLET_CAPACITY_OK: [
    'Palet kapasitesi yeterli.',
    'Pallet capacity is sufficient.',
    'Die Palettenkapazität reicht aus.',
  ],
  EQUIPMENT_UNKNOWN: [
    'İlan ekipman gerektiriyor ancak araç/dorse ekipman bilgisi eksik.',
    'Listing specifies equipment requirements, but asset equipment data is missing.',
    'Das Inserat erfordert spezielle Ausrüstung, aber die Fahrzeugausstattung ist nicht erfasst.',
  ],
  EQUIPMENT_MISMATCH: [
    'Kayıtlı ekipman ilanın ekipman gereksinimiyle uyuşmuyor.',
    'Registered equipment does not match listing requirement.',
    'Die erfasste Ausrüstung entspricht nicht der Anforderung.',
  ],
  EQUIPMENT_MATCHED: [
    'Ekipman gereksinimi karşılandı.',
    'Equipment requirement matched.',
    'Die Ausrüstungsanforderung ist erfüllt.',
  ],
  TEMPERATURE_RANGE_VERIFIED: [
    'Doğrulanmış frigorifik sıcaklık aralığı yük sıcaklığını karşılıyor.',
    'Verified reefer operating range covers cargo temperature.',
    'Der geprüfte Kühlbereich deckt die geforderte Ladungstemperatur ab.',
  ],
  TEMPERATURE_OUT_OF_RANGE: [
    'İstenen yük sıcaklığı frigorifik ünitenin çalışma aralığı dışında.',
    'Required cargo temperature falls outside verified reefer operating range.',
    'Die geforderte Temperatur liegt außerhalb des geprüften Kühlbereichs.',
  ],
  TEMPERATURE_RANGE_UNVERIFIED: [
    'Frigorifik donanım mevcut ancak doğrulanmış alt/üst sıcaklık aralığı kayıtlı değil; doğrulama gerekir.',
    'Reefer unit is present, but verified min/max operating temperature range is unrecorded.',
    'Kühlfahrzeug vorhanden, aber geprüfter Temperaturbereich (Min/Max) ist nicht hinterlegt.',
  ],
  TEMPERATURE_INCOMPATIBLE: [
    'Sıcaklık kontrollü yük için frigorifik donanım bulunmuyor.',
    'Temperature-controlled cargo requires reefer equipment.',
    'Temperaturgeführte Fracht erfordert ein Kühlfahrzeug.',
  ],
  TEMPERATURE_CONTROL_UNKNOWN: [
    'Sıcaklık kontrollü yük için araç/dorse soğutma bilgisi eksik.',
    'Asset refrigeration capability is unrecorded for temperature-controlled cargo.',
    'Kühlangaben am Fahrzeug fehlen für temperaturgeführte Fracht.',
  ],
  ADR_INCOMPATIBLE: [
    'ADR tehlikeli madde yetkisi araç veya sürücüde mevcut değil.',
    'ADR dangerous goods authorization is missing on vehicle or driver.',
    'ADR-Gefahrgutberechtigung fehlt bei Fahrzeug oder Fahrer.',
  ],
  ADR_VERIFIED: [
    'ADR araç ve sürücü sertifikaları kayıtlı (ulusal/sevkiyat kontrolleri ayrıca doğrulanmalıdır).',
    'ADR vehicle and driver certificates recorded (final dispatch compliance check still applies).',
    'ADR-Nachweise für Fahrzeug und Fahrer hinterlegt (Abschlussprüfung vor Abfahrt erforderlich).',
  ],
  ADR_CERTIFICATE_UNVERIFIED: [
    'ADR beyanı kayıtlı ancak resmi ADR belge/ruhsat doğrulaması eksik.',
    'ADR capability is declared, but official ADR certificate verification is missing.',
    'ADR-Angabe vorhanden, aber amtliche Zertifikatsprüfung fehlt noch.',
  ],
  ADR_CERTIFICATION_UNVERIFIED: [
    'ADR yükü için araç/sürücü ADR yetki ve belge doğrulaması eksik.',
    'Vehicle/driver ADR authorization and certificate verification are missing.',
    'ADR-Berechtigung und Zertifikatsnachweis für Fahrzeug/Fahrer fehlen.',
  ],
  VEHICLE_UNAVAILABLE: [
    'Araç bakımda, hizmet dışı veya arşivlenmiş durumda.',
    'Vehicle is in maintenance, out of service, or archived.',
    'Das Fahrzeug ist in Wartung, außer Betrieb oder archiviert.',
  ],
  TRAILER_UNAVAILABLE: [
    'Dorse bakımda, hizmet dışı veya arşivlenmiş durumda.',
    'Trailer is in maintenance, out of service, or archived.',
    'Der Auflieger ist in Wartung, außer Betrieb oder archiviert.',
  ],
  VEHICLE_AVAILABLE: [
    'Araç ve dorse bakım/operasyon durumu aktif.',
    'Vehicle and trailer operational status is active.',
    'Fahrzeug- und Aufliegerstatus sind aktiv.',
  ],
  DRIVER_UNASSIGNED: [
    'Sürücü seçilmedi; müsaitlik ve ehliyet geçerliliği doğrulanamadı.',
    'No driver selected; availability and license compliance cannot be verified.',
    'Kein Fahrer gewählt; Verfügbarkeit und Führerscheinprüfung stehen aus.',
  ],
  DRIVER_UNAVAILABLE: [
    'Sürücü izinli, hizmet dışı veya arşivlenmiş durumda.',
    'Driver is on leave, out of service, or archived.',
    'Der Fahrer ist abwesend, außer Betrieb oder archiviert.',
  ],
  DRIVER_LICENSE_EXPIRY_UNKNOWN: [
    'Sürücü ehliyet bitiş tarihi kayıtlı değil.',
    'Driver license expiry date is missing.',
    'Ablaufdatum des Führerscheins fehlt.',
  ],
  DRIVER_LICENSE_EXPIRED: [
    'Sürücü ehliyet geçerliliği planlanan teslimattan önce sona eriyor.',
    'Driver license expires before planned delivery.',
    'Der Führerschein läuft vor der geplanten Zustellung ab.',
  ],
  DRIVER_AVAILABLE: [
    'Sürücü aktif ve ehliyet geçerlilik tarihi teslimatı kapsıyor.',
    'Driver is active and license validity covers delivery.',
    'Fahrer ist verfügbar und Führerschein deckt die Zustellung ab.',
  ],
  DRIVER_LICENSE_CLASS_INCOMPATIBLE: [
    'Sürücünün ehliyet sınıfı seçilen araç kombinasyonuyla uyumlu değil.',
    'Driver license class does not permit operating this vehicle combination.',
    'Die Führerscheinklasse berechtigt nicht zum Führen dieser Fahrzeugkombination.',
  ],
  DRIVER_LICENSE_CLASS_UNVERIFIED: [
    'Ülke ve araç sınıfına göre ehliyet kuralı tam doğrulanamadı; sevk öncesi kontrol gerekir.',
    'Country/category license rule could not be fully verified; manual dispatch check required.',
    'Länder-/Klassenregel für den Führerschein nicht vollständig prüfbar; manuelle Prüfung nötig.',
  ],
  DRIVER_LICENSE_CLASS_COMPATIBLE: [
    'Sürücü ehliyet sınıfı araç kombinasyonuyla uyumlu (sevkiyat hukuk kontrolü ayrıca yapılır).',
    'Driver license class matches vehicle combination (subject to final regulatory dispatch check).',
    'Führerscheinklasse passt zur Fahrzeugkombination (abschließende Rechtsprüfung vor Abfahrt vorbehalten).',
  ],
  INVALID_LISTING_WINDOW: [
    'İlan yükleme ve teslimat zaman aralığı tutarsız.',
    'Listing pickup and delivery time windows are inconsistent.',
    'Abhol- und Zustellzeitfenster des Inserats sind inkonsistent.',
  ],
  BEFORE_AVAILABLE_TIME: [
    'İlan yükleme penceresi aracın beklenen müsaitlik zamanından önce kapanıyor.',
    'Listing pickup window closes before asset expected availability.',
    'Das Abholfenster schließt vor der erwarteten Verfügbarkeit.',
  ],
  TRIP_DELAYED_AVAILABILITY_UNVERIFIED: [
    'Devam eden sefer planlanan teslimat saatini aştığı için gelecekteki müsaitlik doğrulanamadı.',
    'Active trip is overdue past planned delivery; future availability cannot be verified.',
    'Laufende Fahrt hat die geplante Zustellzeit überschritten; künftige Verfügbarkeit nicht gesichert.',
  ],
  TRIP_VEHICLE_OVERLAP: [
    'Araç veya dorse bu zaman aralığında başka bir açık sefere atanmış.',
    'Vehicle or trailer is assigned to an overlapping open trip.',
    'Fahrzeug oder Auflieger ist in diesem Zeitraum bereits einer offenen Fahrt zugewiesen.',
  ],
  TRIP_DRIVER_OVERLAP: [
    'Sürücü bu zaman aralığında başka bir açık sefere atanmış.',
    'Driver is assigned to an overlapping open trip.',
    'Der Fahrer ist in diesem Zeitraum bereits einer offenen Fahrt zugewiesen.',
  ],
  ACTIVE_TRIP_ETA_UNVERIFIED: [
    'Varlık şu an aktif seferde; gelecekteki müsaitlik canlı rota/ETA olmadan planlanan varışa dayanır.',
    'Asset is currently on an active trip; future availability relies on planned delivery without live truck ETA.',
    'Einheit ist auf einer aktiven Fahrt; künftige Verfügbarkeit basiert auf der Planung ohne Live-Lkw-ETA.',
  ],
  TIMING_NO_CONFLICT: [
    'Planlanan seferlerle zaman çakışması yok.',
    'No overlap with scheduled trips (half-open window check).',
    'Keine Überschneidung mit geplanten Fahrten.',
  ],
};

function localizeReason(reason: MatchingReason, tr: Translator): string {
  const entry = REASON_MESSAGES[reason.code];
  if (entry) return tr(entry[0], entry[1], entry[2]);
  return tr('Koşul detayı incelenmelidir.', 'Condition detail requires review.', 'Bedingungsdetail erfordert Prüfung.');
}

function localizeAssetStatus(status: string, tr: Translator): string {
  const map: Record<string, [string, string, string]> = {
    AVAILABLE: ['Müsait', 'Available', 'Verfügbar'],
    ON_TRIP: ['Seferde', 'On trip', 'Auf Fahrt'],
    MAINTENANCE: ['Bakımda', 'Maintenance', 'Wartung'],
    OUT_OF_SERVICE: ['Hizmet dışı', 'Out of service', 'Außer Betrieb'],
    ON_LEAVE: ['İzinli', 'On leave', 'Abwesend'],
  };
  return map[status] ? tr(...map[status]) : tr('Bilinmiyor', 'Unknown', 'Unbekannt');
}

function localizeCorridorMatch(code: string, tr: Translator): string {
  const map: Record<string, [string, string, string]> = {
    SAME_CITY: ['Aynı şehir', 'Same city', 'Gleiche Stadt'],
    SAME_COUNTRY: ['Aynı ülke', 'Same country', 'Gleiches Land'],
    ROAD_DISTANCE_KNOWN: ['Karayolu mesafesi girildi', 'Road distance provided', 'Straßendistanz hinterlegt'],
    UNKNOWN: ['Konum/koridor belirsiz', 'Location/corridor unknown', 'Standort/Korridor unbekannt'],
  };
  return map[code] ? tr(...map[code]) : tr('Bilinmiyor', 'Unknown', 'Unbekannt');
}

function localizeCorridorAlignment(code: string, tr: Translator): string {
  const map: Record<string, [string, string, string]> = {
    EXACT_TARGET_CITY: ['Hedef şehirle tam uyumlu', 'Exact target city', 'Exakte Zielstadt'],
    TARGET_COUNTRY: ['Hedef ülke içinde', 'Target country', 'Im Zielland'],
    ROAD_CORRIDOR: ['Karayolu koridoru içinde', 'Within road corridor', 'Im Straßenkorridor'],
    OPEN_DIRECTION: ['Açık yön', 'Open direction', 'Offene Richtung'],
  };
  return map[code] ? tr(...map[code]) : tr('Açık yön', 'Open direction', 'Offene Richtung');
}

function localizeLocationSource(code: string, tr: Translator): string {
  const map: Record<string, [string, string, string]> = {
    MANUAL: ['Manuel konum', 'Manual record', 'Manuelle Angabe'],
    LAST_TRIP_DESTINATION: ['Son sefer varışı', 'Last trip arrival', 'Letzte Ankunft'],
    UNAVAILABLE: ['Kayıtlı değil', 'Not recorded', 'Nicht erfasst'],
  };
  return map[code] ? tr(...map[code]) : tr('Kayıtlı değil', 'Not recorded', 'Nicht erfasst');
}

function localizeMissingCode(code: string, tr: Translator): string {
  const map: Record<string, [string, string, string]> = {
    FUEL: ['Yakıt eğrisi/fiyatı', 'Fuel curve/price', 'Kraftstoffprofil/-preis'],
    ADBLUE: ['AdBlue', 'AdBlue', 'AdBlue'],
    TOLL: ['Geçiş ücreti', 'Tolls', 'Maut'],
    DRIVER: ['Sürücü gideri', 'Driver cost', 'Fahrerkosten'],
    MAINT: ['Bakım', 'Maintenance', 'Wartung'],
    TYRE: ['Lastik', 'Tyres', 'Reifen'],
    OFFICE: ['Genel gider', 'Fixed overhead', 'Fixkosten'],
    PRICE_MISSING: ['Navlun tutarı', 'Freight rate', 'Frachtpreis'],
    FX_MISSING: ['Döviz kuru', 'FX rate', 'Wechselkurs'],
    ROAD_DISTANCE_MISSING: ['Yüklü yol km', 'Loaded road km', 'Last-Straßen-km'],
    EMPTY_ROAD_DISTANCE_MISSING: ['Boş yaklaşma km', 'Empty approach km', 'Leeranfahrt-km'],
    FINANCE_CONTEXT_MISSING: ['Maliyet profili', 'Cost profile', 'Kostenprofil'],
    FINANCE_ACCESS_RESTRICTED: ['Finans yetkisi kısıtlı', 'Finance access restricted', 'Finanzzugriff eingeschränkt'],
    SHARED_SYNTHETIC_DISTANCE_NOT_COMPARABLE: ['Sentetik mesafe (kıyaslanamaz)', 'Synthetic distance (not comparable)', 'Synthetische Distanz (nicht vergleichbar)'],
    BASELINE_TRIP_MISSING: ['Referans gidiş seferi', 'Baseline trip', 'Referenz-Hinfahrt'],
    BASELINE_PAYLOAD_MISSING: ['Gidiş yük ağırlığı', 'Outbound payload weight', 'Nutzlast der Hinfahrt'],
    BASELINE_EMPTY_RETURN_DISTANCE_MISSING: ['Boş dönüş mesafesi', 'Empty return distance', 'Leerrückfahrt-Distanz'],
    RETURN_APPROACH_DISTANCE_MISSING: ['Dönüş yaklaşma km', 'Return approach km', 'Rückweg-Anfahrt-km'],
    RETURN_POST_EMPTY_DISTANCE_MISSING: ['Dönüş sonrası boş km', 'Post-return empty km', 'Leer-km nach Rückladung'],
    RETURN_ROAD_DISTANCE_MISSING: ['Dönüş yüklü km', 'Return loaded km', 'Rückladung Last-km'],
    RETURN_PRICE_MISSING: ['Dönüş navlunu', 'Return freight rate', 'Rückfrachtpreis'],
  };
  const stripped = code.replace(/^(OUTBOUND|EMPTY_RETURN|RETURN):/, '');
  return map[stripped] ? tr(...map[stripped]) : tr('Eksik veri', 'Missing data', 'Fehlende Daten');
}

export function SmartMatchingPanel({
  context,
  timeZone,
  openListing,
}: {
  context: OperationContext;
  timeZone: string;
  openListing: (listingId: string, panel: 'terms' | 'quote' | 'bids', prefill?: QuotePrefill) => void;
}) {
  const request = useWorkspaceRequest();
  const { tr, money, term, locale, errorText } = useMarketCopy();
  const orgId = context.organization.id;
  const key = marketKey(context.userId, orgId);

  const vehiclesQ = useQuery({
    queryKey: [...key, 'matching-vehicles'],
    queryFn: ({ signal }) => request('/vehicles?limit=50', vehiclePageSchema, { signal, organizationId: orgId }),
  });
  const driversQ = useQuery({
    queryKey: [...key, 'matching-drivers'],
    queryFn: ({ signal }) => request('/drivers?limit=50', driverPageSchema, { signal, organizationId: orgId }),
  });

  const vehicles = vehiclesQ.data?.items ?? [];
  const motorVehicles = vehicles.filter(v => v.type !== 'TRAILER' && !v.archivedAt);
  const trailers = vehicles.filter(v => v.type === 'TRAILER' && !v.archivedAt);
  const drivers = (driversQ.data?.items ?? []).filter(d => !d.archivedAt);

  const [vehicleId, setVehicleId] = useState<string>('');
  const [trailerId, setTrailerId] = useState<string>('');
  const [driverId, setDriverId] = useState<string>('');
  const [sortBy, setSortBy] = useState<MatchingSortObjective>('operational_fit');
  const [currency, setCurrency] = useState<'EUR' | 'TRY' | 'USD' | 'GBP'>('EUR');
  const [originCountry, setOriginCountry] = useState('');
  const [destinationCountry, setDestinationCountry] = useState('');
  const [syntheticLoadedKm, setSyntheticLoadedKm] = useState('');
  const [syntheticEmptyKm, setSyntheticEmptyKm] = useState('');
  const [includeConditional, setIncludeConditional] = useState(true);
  const [includeIneligible, setIncludeIneligible] = useState(true);
  const [page, setPage] = useState(1);

  const activeVehicleId = vehicleId || motorVehicles[0]?.id || '';
  const activeVehicle = motorVehicles.find(v => v.id === activeVehicleId);
  const activeTrailerId = activeVehicle?.type === 'TRACTOR' ? (trailerId || trailers[0]?.id || '') : activeVehicle?.registeredTechnical?.space?.maxTowKg?trailerId:'';
  const activeDriverId = driverId || drivers.find(d => d.baseStatus === 'AVAILABLE')?.id || '';

  const buildPayload = (
    targetPage: number,
    overrides: {
      sortBy?: MatchingSortObjective;
      originCountry?: string;
      destinationCountry?: string;
      syntheticLoadedKm?: string;
      syntheticEmptyKm?: string;
    } = {},
  ) => {
    const effOrigin = overrides.originCountry !== undefined ? overrides.originCountry : originCountry;
    const effDest = overrides.destinationCountry !== undefined ? overrides.destinationCountry : destinationCountry;
    const effLoaded = overrides.syntheticLoadedKm !== undefined ? overrides.syntheticLoadedKm : syntheticLoadedKm;
    const effEmpty = overrides.syntheticEmptyKm !== undefined ? overrides.syntheticEmptyKm : syntheticEmptyKm;
    const effSort = overrides.sortBy ?? sortBy;
    return matchingSearchInputSchema.parse({
      ...(activeVehicleId ? { vehicleId: activeVehicleId } : {}),
      trailerId: activeTrailerId || null,
      ...(activeDriverId ? { driverId: activeDriverId } : {}),
      ...(effOrigin ? { originCountry: effOrigin } : {}),
      ...(effDest ? { destinationCountry: effDest } : {}),
      ...(effLoaded.trim() && effEmpty.trim()
        ? {
            syntheticScenarioDistance: {
              loadedKm: effLoaded.trim(),
              emptyKm: effEmpty.trim(),
              label: 'UI_SYNTHETIC_PREVIEW',
            },
          }
        : {}),
      currency,
      sortBy: effSort,
      includeConditional,
      includeIneligible,
      includeAlternatives: true,
      page: targetPage,
      limit: 10,
    });
  };

  const searchMutation = useMutation({
    mutationFn: async (args: number | {
      page: number;
      sortBy?: MatchingSortObjective;
      originCountry?: string;
      destinationCountry?: string;
      syntheticLoadedKm?: string;
      syntheticEmptyKm?: string;
      gps?: boolean;
    }) => {
      const targetPage = typeof args === 'number' ? args : args.page;
      const overrides = typeof args === 'number' ? {} : args;
      const body = buildPayload(targetPage, overrides);
      if (typeof args !== 'number' && args.gps) {
        const { coords, timestamp } = await new Promise<GeolocationPosition>((resolve, reject) =>
          navigator.geolocation.getCurrentPosition(resolve, reject, { maximumAge: 0, timeout: 10000, enableHighAccuracy: true }));
        body.gps = { lat: Number(coords.latitude.toFixed(3)), lng: Number(coords.longitude.toFixed(3)),
          accuracy: coords.accuracy, recordedAt: new Date(timestamp).toISOString() };
        body.sortBy = 'empty_km';
        body.useTruckRouting = true;
        body.limit = 20;
      }
      return request('/matching/search', matchingSearchResponseSchema, {
        method: 'POST',
        body,
        organizationId: orgId,
      });
    },
  });

  const searchQuery = useQuery({
    queryKey: [
      ...key,
      'matching-initial',
      activeVehicleId,
      activeTrailerId,
      activeDriverId,
      sortBy,
      currency,
      originCountry,
      destinationCountry,
      syntheticLoadedKm,
      syntheticEmptyKm,
      includeConditional,
      includeIneligible,
      page,
    ],
    enabled: motorVehicles.length > 0,
    queryFn: async ({ signal }) =>
      request('/matching/search', matchingSearchResponseSchema, {
        method: 'POST',
        body: buildPayload(page),
        signal,
        organizationId: orgId,
      }),
  });

  const gpsMode = typeof searchMutation.variables === 'object' && searchMutation.variables.gps;
  const data = searchMutation.data ?? (gpsMode ? undefined : searchQuery.data);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const nextOrigin = String(form.get('originCountry') ?? '').trim().toUpperCase();
    const nextDest = String(form.get('destinationCountry') ?? '').trim().toUpperCase();
    setOriginCountry(nextOrigin);
    setDestinationCountry(nextDest);
    setPage(1);
    searchMutation.mutate({ page: 1, originCountry: nextOrigin, destinationCountry: nextDest });
  }

  const sortLabels: Record<MatchingSortObjective, string> = {
    operational_fit: tr('Operasyonel uyum', 'Operational fit', 'Betriebliche Eignung'),
    total_profit: tr('Toplam tahmini kâr', 'Estimated total profit', 'Geschätzter Gesamtgewinn'),
    profit_per_day: tr('Araç-günü başına kâr', 'Profit per vehicle-day', 'Gewinn je Fahrzeugtag'),
    empty_km: tr('En az boş kilometre', 'Lowest empty km', 'Geringste Leerkilometer'),
    profit_margin: tr('Kâr marjı', 'Profit margin', 'Gewinnmarge'),
    upcoming_pickup: tr('Yaklaşan yükleme zamanı', 'Upcoming pickup', 'Bevorstehende Abholung'),
  };

  return (
    <div className="matching-workspace">
      <OperationResult
        pending={vehiclesQ.isPending || driversQ.isPending}
        error={vehiclesQ.error ?? driversQ.error}
        retry={() => {
          void vehiclesQ.refetch();
          void driversQ.refetch();
        }}
      />
      {motorVehicles.length > 0 && (
        <form className="private-panel private-form matching-controls" onSubmit={onSubmit}>
          <div className="finance-fields matching-select-grid">
            <FormField label={tr('Araç seçimi', 'Vehicle', 'Fahrzeug')}>
              <select
                aria-label={tr('Araç seçimi', 'Vehicle', 'Fahrzeug')}
                value={activeVehicleId}
                onChange={e => {
                  setVehicleId(e.target.value);
                  setPage(1);
                }}
              >
                {motorVehicles.map(v => (
                  <option key={v.id} value={v.id}>
                    {v.plate} · {term(v.type)} · {localizeAssetStatus(v.status, tr)}
                    {v.lastKnownCity ? ` (${v.lastKnownCity})` : ''}
                  </option>
                ))}
              </select>
            </FormField>

            {(activeVehicle?.type === 'TRACTOR'||activeVehicle?.registeredTechnical?.space?.maxTowKg) && (
              <FormField label={tr('Dorse seçimi', 'Trailer', 'Auflieger')}>
                <select
                  aria-label={tr('Dorse seçimi', 'Trailer', 'Auflieger')}
                  value={activeTrailerId}
                  onChange={e => {
                    setTrailerId(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">{tr('Dorse seçilmedi', 'No trailer', 'Kein Auflieger')}</option>
                  {trailers.map(t => (
                    <option key={t.id} value={t.id}>
                      {t.plate} · {t.equipment ?? term('TRAILER')} ({t.payloadKg ? `${t.payloadKg.toLocaleString(locale)} kg` : tr('Kapasite yok', 'No payload', 'Keine Nutzlast')})
                    </option>
                  ))}
                </select>
              </FormField>
            )}

            <FormField label={tr('Sürücü', 'Driver', 'Fahrer')}>
              <select
                aria-label={tr('Sürücü', 'Driver', 'Fahrer')}
                value={activeDriverId}
                onChange={e => {
                  setDriverId(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">{tr('Sürücü seçilmedi', 'No driver selected', 'Kein Fahrer gewählt')}</option>
                {drivers.map(d => (
                  <option key={d.id} value={d.id}>
                    {d.firstName} {d.lastName} · {d.licenseClass} · {localizeAssetStatus(d.status, tr)}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField label={tr('Sıralama hedefi', 'Sort objective', 'Sortierziel')}>
              <select
                aria-label={tr('Sıralama hedefi', 'Sort objective', 'Sortierziel')}
                value={sortBy}
                onChange={e => {
                  setSortBy(matchingSortObjectiveSchema.parse(e.target.value));
                  setPage(1);
                }}
              >
                {matchingSortObjectiveSchema.options.map(opt => (
                  <option key={opt} value={opt}>{sortLabels[opt]}</option>
                ))}
              </select>
            </FormField>

            <FormField label={tr('Karşılaştırma para birimi', 'Comparison currency', 'Vergleichswährung')}>
              <select
                aria-label={tr('Karşılaştırma para birimi', 'Comparison currency', 'Vergleichswährung')}
                value={currency}
                onChange={e => {
                  setCurrency(financeCurrency.parse(e.target.value));
                  setPage(1);
                }}
              >
                {financeCurrency.options.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </FormField>
          </div>

          <details>
            <summary>{tr('Ülke filtreleri ve sentetik senaryo önizlemesi (isteğe bağlı)', 'Country filters & synthetic scenario preview (optional)', 'Länderfilter & synthetische Szenario-Vorschau (optional)')}</summary>
            <div className="finance-fields">
              <RegionalField name="country" fieldName="originCountry" label={tr('Çıkış ülkesi', 'Origin country', 'Startland')} initial={originCountry} optional />
              <RegionalField name="country" fieldName="destinationCountry" label={tr('Varış ülkesi', 'Destination country', 'Zielland')} initial={destinationCountry} optional />
              <FormField label={tr('Sentetik yüklü km (sıralama dışı)', 'Synthetic loaded km (preview only)', 'Synthetische Last-km (nur Vorschau)')}>
                <input
                  type="number"
                  min={0}
                  max={25000}
                  value={syntheticLoadedKm}
                  onChange={e => setSyntheticLoadedKm(e.target.value)}
                  placeholder={tr('Örn. 1450', 'e.g. 1450', 'z. B. 1450')}
                />
              </FormField>
              <FormField label={tr('Sentetik boş yaklaşma km', 'Synthetic empty km', 'Synthetische Leer-km')}>
                <input
                  type="number"
                  min={0}
                  max={5000}
                  value={syntheticEmptyKm}
                  onChange={e => setSyntheticEmptyKm(e.target.value)}
                  placeholder={tr('Örn. 120', 'e.g. 120', 'z. B. 120')}
                />
              </FormField>
            </div>
            <div className="private-actions" style={{ marginTop: 10 }}>
              {MATCHING_DEMO_PRESETS.map(preset => (
                <Button
                  key={preset.id}
                  type="button"
                  className="secondary"
                  onClick={() => {
                    setSortBy(preset.sortBy);
                    setOriginCountry(preset.originCountry);
                    setDestinationCountry(preset.destinationCountry);
                    setSyntheticLoadedKm(preset.syntheticLoadedKm);
                    setSyntheticEmptyKm(preset.syntheticEmptyKm);
                    setPage(1);
                    searchMutation.mutate({
                      page: 1,
                      sortBy: preset.sortBy,
                      originCountry: preset.originCountry,
                      destinationCountry: preset.destinationCountry,
                      syntheticLoadedKm: preset.syntheticLoadedKm,
                      syntheticEmptyKm: preset.syntheticEmptyKm,
                    });
                  }}
                >
                  {preset.code} · {tr(preset.labelTr, preset.labelEn, preset.labelDe)}
                </Button>
              ))}
            </div>
          </details>

          <div className="private-actions matching-toggles">
            <label className="market-check">
              <input type="checkbox" checked={includeConditional} onChange={e => setIncludeConditional(e.target.checked)} />
              <span>{tr('Koşullu adayları göster', 'Show conditional candidates', 'Bedingte Kandidaten anzeigen')}</span>
            </label>
            <label className="market-check">
              <input type="checkbox" checked={includeIneligible} onChange={e => setIncludeIneligible(e.target.checked)} />
              <span>{tr('Uygun olmayanları gerekçeleriyle göster', 'Show ineligible with reasons', 'Ungeeignete mit Begründung anzeigen')}</span>
            </label>
            <Button type="button" disabled={!activeVehicleId || searchMutation.isPending || searchQuery.isFetching}
              onClick={() => { setPage(1); searchMutation.mutate({ page: 1, gps: true, syntheticEmptyKm: '', syntheticLoadedKm: '' }); }}>
              {tr('Cihaz konumumu bir kez paylaş ve yakın yük ara', 'Share device location once and find nearby loads', 'Gerätestandort einmal teilen und Ladungen suchen')}
            </Button>
            <Button type="submit" disabled={searchMutation.isPending || searchQuery.isFetching}>
              <Sparkles size={16} aria-hidden="true" />
              {tr('Eşleştirmeyi çalıştır', 'Run matching', 'Abgleich starten')}
            </Button>
          </div>
          <p className="finance-meta">
            {tr(
              'Açıklama: 0–100 uyum endeksi deterministik kural skorudur; yapay zekâ olasılığı değildir. Uygunluk sonucu tam hukuki taşıma uygunluğu anlamına gelmez ve öneri otomatik teklif vermez.',
              'Note: The 0–100 fit index is a deterministic rule score, not an AI probability. Eligibility does not imply full legal compliance, and recommendations never place bids automatically.',
              'Hinweis: Der 0–100-Eignungsindex ist ein deterministischer Regelwert, keine KI-Wahrscheinlichkeit. Eignung bedeutet keine vollständige Rechtskonformität; Empfehlungen geben keine Gebote automatisch ab.',
            )}
          </p>
        </form>
      )}

      {gpsMode && <p role="status">{tr('Yerel pilot · Yalnızca yol mesafesi bulunan adaylar, cihazdan yaklaşım sırasıyla.', 'Local pilot · Only routed loads, by road distance from this device.', 'Lokaler Pilot · Nur berechnete Anfahrten nach Straßenentfernung vom Gerät.')}</p>}
      {(searchMutation.error || searchQuery.error) && (
        <p role="alert">{errorText(searchMutation.error ?? searchQuery.error)}</p>
      )}
      <OperationResult
        pending={searchQuery.isPending || searchMutation.isPending}
        error={null}
        empty={data?.items.length === 0}
        retry={() => void searchQuery.refetch()}
      />

      {data && (
        <>
          <div className="private-panel matching-summary-bar" role="status">
            <span>
              <strong>{data.counts.eligible}</strong> {tr('Uygun', 'Eligible', 'Geeignet')}
            </span>
            <span>
              <strong>{data.counts.conditional}</strong> {tr('Koşullu', 'Conditional', 'Bedingt')}
            </span>
            <span>
              <strong>{data.counts.ineligible}</strong> {tr('Uygun değil', 'Ineligible', 'Ungeeignet')}
            </span>
            <span className="finance-meta">
              {tr('Taranan ilan', 'Scanned', 'Geprüft')}: {data.scanScope.scannedListings} / {data.scanScope.totalMatchingListings}
              {' · '}
              {tr('Ekonomik kıyas', 'Comparable', 'Vergleichbar')}: {data.scanScope.economicallyEvaluatedListings}
              {data.scanScope.partialScan
                ? ` · ${tr('Kısmi bütçe taraması', 'Partial scan scope', 'Teilbereich geprüft')}`
                : ''}
            </span>
          </div>

          <ul className="matching-card-list">
            {data.items.map(item => (
              <MatchingCandidateCard
                key={`${item.listing.id}-${item.vehicleId}-${item.trailerId ?? 'solo'}`}
                item={item}
                locale={locale}
                timeZone={timeZone}
                money={money}
                term={term}
                tr={tr}
                onOpen={(panel, prefill) => openListing(item.listing.id, panel, prefill)}
              />
            ))}
          </ul>
          <OperationPager page={page} limit={10} total={data.total} change={nextPage => { setPage(nextPage); }} />
        </>
      )}
    </div>
  );
}

function MatchingCandidateCard({
  item,
  locale,
  timeZone,
  money,
  term,
  tr,
  onOpen,
}: {
  item: MatchingCandidate;
  locale: 'tr' | 'en' | 'de';
  timeZone: string;
  money: (amount: string | null, currency: string) => string;
  term: (code: string) => string;
  tr: Translator;
  onOpen: (panel: 'terms' | 'quote' | 'bids', prefill?: QuotePrefill) => void;
}) {
  const status = item.eligibility.status;
  const statusLabel =
    status === 'ELIGIBLE'
      ? tr('Uygun', 'Eligible', 'Geeignet')
      : status === 'CONDITIONAL'
        ? tr('Koşullu', 'Conditional', 'Bedingt')
        : tr('Uygun değil', 'Ineligible', 'Ungeeignet');

  const StatusIcon = status === 'ELIGIBLE' ? CheckCircle2 : status === 'CONDITIONAL' ? AlertTriangle : XCircle;
  const failReasons = item.eligibility.reasons.filter(r => r.severity === 'HARD_FAIL');
  const missingReasons = item.eligibility.reasons.filter(r => r.severity === 'MISSING_DATA');
  const passReasons = item.eligibility.reasons.filter(r => r.severity === 'PASS');

  const coverageLabel =
    item.economic.economicScope === 'FULL'
      ? tr('Tam maliyet kapsamı', 'Full cost scope', 'Vollkostenumfang')
      : item.economic.economicScope === 'VARIABLE'
        ? tr('Yalnızca değişken gider', 'Variable cost only', 'Nur variable Kosten')
        : tr('Ekonomik kapsam yok', 'Economics unavailable', 'Keine Wirtschaftsdaten');

  const routeConfidenceLabel = item.economic.explanations.includes('TOMTOM_PILOT_TOLL_UNKNOWN')
    ? tr('TomTom · Geçiş ücreti bilinmiyor', 'TomTom · Toll unknown', 'TomTom · Maut unbekannt')
    : item.economic.routeConfidence === 'VERIFIED_TRUCK_ROUTE'
      ? tr('Doğrulanmış kamyon rotası', 'Verified truck route', 'Geprüfte Lkw-Route')
      : item.economic.routeConfidence === 'USER_ROAD_DISTANCE'
        ? tr('Kullanıcı karayolu mesafesi', 'User road distance', 'Manuelle Straßendistanz')
        : tr('Rota doğrulanmadı', 'Route not verified', 'Route nicht geprüft');

  const prefill: QuotePrefill = {
    vehicleId: item.vehicleId,
    trailerId: item.trailerId,
    driverId: item.driverId,
    currency: item.economic.currency,
    loadedKm: item.location.loadedKm !== null ? String(item.location.loadedKm) : undefined,
    emptyKm: item.location.emptyKm !== null ? String(item.location.emptyKm) : undefined,
  };

  const estimateLabel = item.economic.comparable
    ? tr('Ekonomik tahmin mevcut', 'Economic estimate available', 'Wirtschaftliche Schätzung verfügbar')
    : tr('Ekonomik tahmin eksik', 'Economic estimate incomplete', 'Wirtschaftliche Schätzung unvollständig');
  const timingLabel = tr('Teslimat uygunluğu doğrulanmadı', 'Delivery feasibility unverified', 'Zustellbarkeit nicht verifiziert');

  return (
    <li className={`private-panel matching-card matching-card-${status.toLowerCase()}`}>
      <div className="matching-card-head">
        <div>
          <div className="matching-badges">
            <span className={`matching-status-badge matching-status-${status.toLowerCase()}`}>
              <StatusIcon size={14} aria-hidden="true" />
              {statusLabel}
            </span>
            <span className="matching-evidence-badge">{estimateLabel}</span>
            {item.urgency.urgent && (
              <span className="matching-urgent-badge">
                <Clock size={14} aria-hidden="true" />
                {item.urgency.reason === 'DEADLINE_SOON'
                  ? tr('Acil · Teklif sonu yaklaşıyor', 'Urgent · Deadline soon', 'Dringend · Frist läuft ab')
                  : tr('Acil · Yükleme yaklaşıyor', 'Urgent · Pickup soon', 'Dringend · Abholung bald')}
              </span>
            )}
            <span className="matching-evidence-badge">
              {tr('Veri güveni', 'Confidence', 'Datenklasse')}: {item.dataConfidence.evidence}
            </span>
          </div>
          <h2>{item.listing.terms.title}</h2>
          <p className="matching-lane">
            {item.listing.terms.originCity} ({item.listing.terms.originCountry}) → {item.listing.terms.destinationCity} ({item.listing.terms.destinationCountry})
            {' · '}
            {item.listing.terms.weightKg.toLocaleString(locale)} kg
            {item.listing.terms.trailerKind ? ` · ${term(item.listing.terms.trailerKind)}` : ''}
            {item.listing.terms.adr ? ' · ADR' : ''}
            {item.listing.terms.temperatureC !== null ? ` · ${item.listing.terms.temperatureC} °C` : ''}
          </p>
          <p className="finance-meta">
            {tr('Yükleme', 'Pickup', 'Abholung')}: {formatOperationTime(item.listing.terms.pickup.start, locale, timeZone)}
            {' · '}
            {item.vehiclePlate}{item.trailerPlate ? ` / ${item.trailerPlate}` : ''}
            {item.driverName ? ` · ${item.driverName}` : ''}
          </p>
        </div>

        <div className="matching-score-box">
          <span>{tr('Kural uyum endeksi', 'Rule fit index', 'Regel-Eignungsindex')}</span>
          <strong>{item.operationalFit.score0To100.toFixed(1)} / 100</strong>
          <small>{tr('Hukuki/ekonomik onay değildir', 'Not legal/economic clearance', 'Keine Rechts-/Wirtschaftsfreigabe')}</small>
        </div>
      </div>

      <div className="matching-priority-strip">
        <div>
          <span>{tr('Kâr marjı', 'Profit margin', 'Gewinnmarge')}</span>
          <strong>{item.economic.comparable && item.economic.margin !== null
            ? new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(Number(item.economic.margin))
            : '—'}</strong>
        </div>
        <div>
          <span>{tr('Veri kapsamı', 'Data coverage', 'Datenabdeckung')}</span>
          <strong>{coverageLabel}</strong>
        </div>
        <div>
          <span>{tr('Tahmini kâr', 'Est. profit', 'Gesch. Gewinn')}</span>
          <strong>{item.economic.comparable ? money(item.economic.profit, item.economic.currency) : tr('Kıyaslanamaz', 'N/A', 'N/V')}</strong>
        </div>
        <div>
          <span>{tr('Boş km', 'Empty km', 'Leer-km')}</span>
          <strong>{item.location.emptyKm !== null ? `${item.location.emptyKm} km` : tr('Bilinmiyor', 'Unknown', 'Unbekannt')}</strong>
        </div>
        <div>
          <span>{tr('Kâr / km', 'Profit / km', 'Gewinn / km')}</span>
          <strong>{item.economic.comparable ? money(item.economic.profitPerKm, item.economic.currency) : '—'}</strong>
        </div>
        <div>
          <span>{tr('Kâr / araç-gün', 'Profit / day', 'Gewinn / Tag')}</span>
          <strong>{item.economic.comparable && item.economic.profitPerDay ? money(item.economic.profitPerDay, item.economic.currency) : '—'}</strong>
        </div>
        <div>
          <span>{tr('Teslimat uyumu', 'Delivery fit', 'Zustellfenster')}</span>
          <strong>{timingLabel}</strong>
        </div>
        <div>
          <span>{tr('Eksik veri', 'Missing data', 'Fehlende Daten')}</span>
          <strong>
            {item.economic.missingCategories.length > 0
              ? item.economic.missingCategories.map(c => localizeMissingCode(c, tr)).join(', ')
              : tr('Yok', 'None', 'Keine')}
          </strong>
        </div>
      </div>

      <div className="matching-dimensions matching-dimensions-compact">
        <div>
          <h3>{tr('Ekonomik karar (CPIE)', 'Economic decision (CPIE)', 'Wirtschaftlichkeit (CPIE)')}</h3>
          <dl className="finance-compact">
            <div>
              <dt>{tr('İlan navlunu / Tahmini kâr', 'Freight rate / Est. profit', 'Frachtpreis / Gesch. Gewinn')}</dt>
              <dd>
                {money(item.listing.terms.price, item.listing.terms.currency)} /{' '}
                {item.economic.comparable ? money(item.economic.profit, item.economic.currency) : tr('Karşılaştırılamaz', 'Not comparable', 'Nicht vergleichbar')}
              </dd>
            </div>
            <div>
              <dt>{tr('Kâr/gün · Marj', 'Profit/day · Margin', 'Gewinn/Tag · Marge')}</dt>
              <dd>
                {item.economic.comparable && item.economic.profitPerDay ? money(item.economic.profitPerDay, item.economic.currency) : '—'}
                {' · '}
                {item.economic.comparable && item.economic.margin !== null ? `${(Number(item.economic.margin) * 100).toFixed(1)}%` : '—'}
              </dd>
            </div>
            <div>
              <dt>{tr('Maliyet kapsamı · Rota güveni', 'Cost scope · Route trust', 'Kostenumfang · Routenstatus')}</dt>
              <dd>
                {coverageLabel} · {routeConfidenceLabel}
                {item.economic.missingCategories.length > 0 && (
                  <small className="matching-inline-note">
                    {' '}({item.economic.missingCategories.map(c => localizeMissingCode(c, tr)).join(', ')})
                  </small>
                )}
              </dd>
            </div>
          </dl>
        </div>

        <div>
          <h3>{tr('Konum ve karayolu mesafesi', 'Location and road distance', 'Standort und Straßendistanz')}</h3>
          <dl className="finance-compact">
            <div>
              <dt>{tr('Araç konumu', 'Vehicle location', 'Fahrzeugstandort')}</dt>
              <dd>
                {item.location.vehicleCity ? `${item.location.vehicleCity}, ${item.location.vehicleCountry}` : tr('Kayıtlı değil', 'Not recorded', 'Nicht erfasst')}
                {item.location.source !== 'UNAVAILABLE' ? ` (${localizeLocationSource(item.location.source, tr)})` : ''}
              </dd>
            </div>
            <div>
              <dt>{tr('Yüklü / Boş yaklaşma', 'Loaded / Empty approach', 'Last / Leeranfahrt')}</dt>
              <dd>
                {item.location.loadedKm !== null ? `${item.location.loadedKm} km` : '—'} /{' '}
                {item.location.emptyKm !== null ? `${item.location.emptyKm} km` : tr('Bilinmiyor', 'Unknown', 'Unbekannt')}
                {' · '}
                {item.location.distanceKind === 'PROVIDER_TRUCK_ROUTE'
                  ? tr('Kamyon rotası', 'Truck route', 'Lkw-Route')
                  : item.location.distanceKind === 'USER_PROVIDED'
                    ? tr('Kullanıcı karayolu km', 'User road km', 'Manuelle Straßen-km')
                    : tr('Karayolu mesafesi yok', 'Road distance unavailable', 'Keine Straßendistanz')}
              </dd>
            </div>
            <div>
              <dt>{tr('Koridor · Zaman doğrulama', 'Corridor · Timing verification', 'Korridor · Zeitprüfung')}</dt>
              <dd>
                {localizeCorridorMatch(item.location.corridorMatch, tr)} · {tr('Rota zamanı doğrulanmadı (Sprint 09)', 'Route ETA not verified (Sprint 09)', 'ETA nicht verifiziert (Sprint 09)')}
              </dd>
            </div>
          </dl>
        </div>
      </div>

      {failReasons.length > 0 && (
        <div className="matching-reasons">
          <strong>{tr('Uygun olmama gerekçeleri', 'Ineligibility reasons', 'Ausschlussgründe')}:</strong>
          <ul>
            {failReasons.map((reason, idx) => (
              <li key={`${reason.code}-${idx}`} data-severity={reason.severity}>
                {localizeReason(reason, tr)}
              </li>
            ))}
          </ul>
        </div>
      )}

      {missingReasons.length > 0 && (
        <div className="matching-reasons matching-verification-box">
          <strong>{tr('Sevkiyat/teklif öncesi doğrulama gerekli', 'Verification required before dispatch or bid', 'Prüfung vor Disposition/Gebot erforderlich')}:</strong>
          <ul>
            {missingReasons.map((reason, idx) => (
              <li key={`${reason.code}-${idx}`} data-severity={reason.severity}>
                {localizeReason(reason, tr)}
              </li>
            ))}
          </ul>
        </div>
      )}

      {passReasons.length > 0 && (
        <details className="matching-pass-details">
          <summary>{tr(`Doğrulanan kriterler (${passReasons.length})`, `Passed criteria (${passReasons.length})`, `Erfüllte Kriterien (${passReasons.length})`)}</summary>
          <ul>
            {passReasons.map((reason, idx) => (
              <li key={`${reason.code}-${idx}`}>{localizeReason(reason, tr)}</li>
            ))}
          </ul>
        </details>
      )}

      {item.alternatives.length > 0 && (
        <div className="matching-alternatives">
          <strong><Truck size={14} aria-hidden="true" /> {tr('Alternatif filo seçenekleri', 'Alternative fleet options', 'Alternative Flottenoptionen')}:</strong>
          <ul>
            {item.alternatives.map(alt => (
              <li key={`${alt.vehicleId}-${alt.trailerId ?? 'solo'}`}>
                {alt.vehiclePlate}{alt.trailerPlate ? ` / ${alt.trailerPlate}` : ''} ·{' '}
                {alt.eligibilityStatus === 'ELIGIBLE' ? tr('Uygun', 'Eligible', 'Geeignet') : tr('Koşullu', 'Conditional', 'Bedingt')} ·{' '}
                {alt.operationalFitScore.toFixed(1)} / 100
                {alt.approachCity && <> · {alt.approachCity} · {alt.approachKm == null
                  ? tr('Yol mesafesi bilinmiyor', 'Road distance unknown', 'Straßendistanz unbekannt')
                  : alt.approachKm + ' km'}</>}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="private-actions">
        <Button className="secondary" onClick={() => onOpen('quote', prefill)}>
          <Calculator size={16} aria-hidden="true" />
          {tr('CPIE detayına geç', 'Open CPIE details', 'CPIE-Details öffnen')}
        </Button>
        <Button onClick={() => onOpen('bids', prefill)} disabled={status === 'INELIGIBLE'}>
          {tr('Teklif hazırla', 'Prepare bid', 'Angebot vorbereiten')}
        </Button>
      </div>
    </li>
  );
}

export function ReturnLoadsPanel({
  context,
  timeZone,
  openListing,
}: {
  context: OperationContext;
  timeZone: string;
  openListing: (listingId: string, panel: 'terms' | 'quote' | 'bids', prefill?: QuotePrefill) => void;
}) {
  const request = useWorkspaceRequest();
  const { tr, money, locale, errorText } = useMarketCopy();
  const orgId = context.organization.id;
  const key = marketKey(context.userId, orgId);

  const tripsQ = useQuery({
    queryKey: [...key, 'return-trips'],
    queryFn: ({ signal }) => request('/trips?limit=50', tripPageSchema, { signal, organizationId: orgId }),
  });
  const vehiclesQ = useQuery({
    queryKey: [...key, 'return-vehicles'],
    queryFn: ({ signal }) => request('/vehicles?limit=50', vehiclePageSchema, { signal, organizationId: orgId }),
  });

  const trips = tripsQ.data?.items ?? [];
  const vehicles = (vehiclesQ.data?.items ?? []).filter(v => v.type !== 'TRAILER' && !v.archivedAt);

  const [tripId, setTripId] = useState('');
  const [returnTargetCity, setReturnTargetCity] = useState('');
  const [returnTargetCountry, setReturnTargetCountry] = useState('');
  const [maxDetourKm, setMaxDetourKm] = useState('250');
  const [baselinePayloadKg, setBaselinePayloadKg] = useState(context.demo ? '20000' : '');
  const [baselineLoadedKm, setBaselineLoadedKm] = useState(context.demo ? '1860' : '');
  const [baselineEmptyKm, setBaselineEmptyKm] = useState(context.demo ? '18' : '');
  const [baselineEmptyReturnKm, setBaselineEmptyReturnKm] = useState(context.demo ? '1860' : '');
  const [manualLoadedKm, setManualLoadedKm] = useState(context.demo ? '1790' : '');
  const [manualEmptyKm, setManualEmptyKm] = useState(context.demo ? '24' : '');
  const [returnPostEmptyKm, setReturnPostEmptyKm] = useState(context.demo ? '0' : '');
  const [currency, setCurrency] = useState<'EUR' | 'TRY' | 'USD' | 'GBP'>('EUR');

  const activeTripId = tripId || trips[0]?.id || '';
  const selectedTrip = trips.find(t => t.id === activeTripId);

  const query = useQuery({
    queryKey: [
      ...key,
      'return-loads',
      activeTripId,
      returnTargetCity,
      returnTargetCountry,
      maxDetourKm,
      baselinePayloadKg,
      baselineLoadedKm,
      baselineEmptyKm,
      baselineEmptyReturnKm,
      manualLoadedKm,
      manualEmptyKm,
      returnPostEmptyKm,
      currency,
    ],
    enabled: trips.length > 0 || vehicles.length > 0,
    queryFn: async ({ signal }) => {
      const payload = returnLoadSearchInputSchema.parse({
        ...(activeTripId ? { tripId: activeTripId } : { vehicleId: vehicles[0]?.id }),
        ...(returnTargetCity.trim() ? { returnTargetCity: returnTargetCity.trim() } : {}),
        ...(returnTargetCountry.trim() ? { returnTargetCountry: returnTargetCountry.trim().toUpperCase() } : {}),
        ...(maxDetourKm ? { maxDetourKm: Number(maxDetourKm) } : {}),
        ...(baselinePayloadKg.trim() && Number(baselinePayloadKg) > 0 ? { baselinePayloadKg: Number(baselinePayloadKg) } : {}),
        ...(baselineLoadedKm.trim() ? { baselineLoadedKm: baselineLoadedKm.trim() } : {}),
        ...(baselineEmptyKm.trim() ? { baselineEmptyKm: baselineEmptyKm.trim() } : {}),
        ...(baselineEmptyReturnKm.trim() ? { baselineEmptyReturnKm: baselineEmptyReturnKm.trim() } : {}),
        ...(manualLoadedKm.trim() ? { manualLoadedKm: manualLoadedKm.trim() } : {}),
        ...(manualEmptyKm.trim() ? { manualEmptyKm: manualEmptyKm.trim() } : {}),
        ...(returnPostEmptyKm.trim() ? { returnPostEmptyKm: returnPostEmptyKm.trim() } : {}),
        currency,
      });
      return request('/matching/return-loads', returnLoadResponseSchema, {
        method: 'POST',
        body: payload,
        signal,
        organizationId: orgId,
      });
    },
  });

  return (
    <div className="matching-workspace">
      <OperationResult
        pending={tripsQ.isPending || vehiclesQ.isPending}
        error={tripsQ.error ?? vehiclesQ.error}
        retry={() => { void tripsQ.refetch(); void vehiclesQ.refetch(); }}
      />

      <form
        className="private-panel private-form matching-controls"
        onSubmit={e => {
          e.preventDefault();
          void query.refetch();
        }}
      >
        <div className="finance-fields matching-select-grid">
          <FormField label={tr('Referans sefer', 'Reference trip', 'Referenzfahrt')}>
            <select
              aria-label={tr('Referans sefer', 'Reference trip', 'Referenzfahrt')}
              value={activeTripId}
              onChange={e => setTripId(e.target.value)}
            >
              {trips.map(t => (
                <option key={t.id} value={t.id}>
                  {t.reference} · {t.snapshot.originCity} → {t.snapshot.destinationCity} ({t.vehiclePlate})
                </option>
              ))}
              {trips.length === 0 && <option value="">{tr('Sefer yok', 'No trips', 'Keine Fahrten')}</option>}
            </select>
          </FormField>

          <FormField label={tr('Dönüş hedef şehri', 'Return target city', 'Rückkehr-Zielstadt')}>
            <input
              value={returnTargetCity}
              onChange={e => setReturnTargetCity(e.target.value)}
              placeholder={selectedTrip?.snapshot.originCity ?? 'İstanbul'}
            />
          </FormField>

          <FormField label={tr('Dönüş hedef ülkesi (ISO)', 'Return target country', 'Rückkehr-Zielland')}>
            <input
              maxLength={2}
              value={returnTargetCountry}
              onChange={e => setReturnTargetCountry(e.target.value.toUpperCase())}
              placeholder={selectedTrip?.snapshot.originCountry ?? 'TR'}
            />
          </FormField>

          <FormField label={tr('Kabul edilebilir sapma (km)', 'Max detour (km)', 'Max. Umweg (km)')}>
            <input type="number" min={0} max={5000} value={maxDetourKm} onChange={e => setMaxDetourKm(e.target.value)} />
          </FormField>

          <FormField label={tr('Para birimi', 'Currency', 'Währung')}>
            <select value={currency} onChange={e => setCurrency(financeCurrency.parse(e.target.value))}>
              {financeCurrency.options.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </FormField>
        </div>

        <details>
          <summary>{tr('Ekonomik katkı senaryo mesafeleri (CPIE)', 'Incremental economic scenario distances (CPIE)', 'Distanzangaben für Wirtschaftlichkeitsvergleich (CPIE)')}</summary>
          <div className="finance-fields">
            <FormField label={tr('Gidiş yükü (kg)', 'Outbound payload (kg)', 'Hinweg-Nutzlast (kg)')}>
              <input type="number" min={1} max={100000} value={baselinePayloadKg} onChange={e => setBaselinePayloadKg(e.target.value)} />
            </FormField>
            <FormField label={tr('Gidiş yüklü km', 'Outbound loaded km', 'Hinweg Last-km')}>
              <input type="number" min={0} max={25000} value={baselineLoadedKm} onChange={e => setBaselineLoadedKm(e.target.value)} />
            </FormField>
            <FormField label={tr('Gidiş boş km', 'Outbound empty km', 'Hinweg Leer-km')}>
              <input type="number" min={0} max={25000} value={baselineEmptyKm} onChange={e => setBaselineEmptyKm(e.target.value)} />
            </FormField>
            <FormField label={tr('Boş dönüş km (Senaryo A)', 'Empty return km (Scenario A)', 'Leerrückfahrt-km (Szenario A)')}>
              <input type="number" min={0} max={25000} value={baselineEmptyReturnKm} onChange={e => setBaselineEmptyReturnKm(e.target.value)} />
            </FormField>
            <FormField label={tr('Dönüş yüklü km', 'Return loaded km', 'Rückweg Last-km')}>
              <input type="number" min={0} max={25000} value={manualLoadedKm} onChange={e => setManualLoadedKm(e.target.value)} />
            </FormField>
            <FormField label={tr('Dönüş yaklaşma boş km', 'Return approach empty km', 'Rückweg Anfahrt Leer-km')}>
              <input type="number" min={0} max={25000} value={manualEmptyKm} onChange={e => setManualEmptyKm(e.target.value)} />
            </FormField>
            <FormField label={tr('Dönüş sonrası boş km', 'Post-return empty km', 'Leer-km nach Entladung')}>
              <input type="number" min={0} max={25000} value={returnPostEmptyKm} onChange={e => setReturnPostEmptyKm(e.target.value)} />
            </FormField>
          </div>
        </details>

        <Button type="submit" disabled={query.isFetching}>
          <ArrowRightLeft size={16} aria-hidden="true" />
          {tr('Dönüş yüklerini hesapla', 'Evaluate return loads', 'Rückladungen bewerten')}
        </Button>
      </form>

      {query.error && <p role="alert">{errorText(query.error)}</p>}
      <OperationResult
        pending={query.isPending}
        error={null}
        empty={query.data?.items.length === 0}
        retry={() => void query.refetch()}
      />

      {query.data && (
        <>
          <div className="private-panel matching-summary-bar">
            <span>
              {tr('Varış çıkış noktası', 'Departure hub', 'Startpunkt nach Entladung')}:{' '}
              <strong>{query.data.baselineOriginCity ?? '—'}</strong> ({query.data.baselineOriginCountry ?? '—'})
            </span>
            <span>
              {tr('Dönüş hedefi', 'Return target', 'Rückkehrziel')}:{' '}
              <strong>{query.data.returnTargetCity ?? '—'}</strong> ({query.data.returnTargetCountry ?? '—'})
            </span>
            <span>
              {tr('Müsaitlik başlangıcı', 'Available from', 'Verfügbar ab')}:{' '}
              <time dateTime={query.data.availableFrom}>{formatOperationTime(query.data.availableFrom, locale, timeZone)}</time>
            </span>
          </div>

          <ul className="matching-card-list">
            {query.data.items.map(item => (
              <ReturnLoadCard
                key={item.listing.id}
                item={item}
                money={money}
                tr={tr}
                locale={locale}
                onOpen={(panel, prefill) => openListing(item.listing.id, panel, prefill)}
              />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function ReturnLoadCard({
  item,
  money,
  tr,
  locale,
  onOpen,
}: {
  item: ReturnLoadCandidate;
  money: (amount: string | null, currency: string) => string;
  tr: Translator;
  locale: string;
  onOpen: (panel: 'terms' | 'quote' | 'bids', prefill?: QuotePrefill) => void;
}) {
  const econ = item.returnEconomics;
  const prefill: QuotePrefill = {
    vehicleId: item.vehicleId,
    trailerId: item.trailerId,
    driverId: item.driverId,
    currency: econ.currency,
    loadedKm: item.location.loadedKm !== null ? String(item.location.loadedKm) : undefined,
    emptyKm: item.location.emptyKm !== null ? String(item.location.emptyKm) : undefined,
  };

  return (
    <li className="private-panel matching-card return-compact">
      <div className="matching-card-head">
        <div>
          <div className="matching-badges">
            <span className="matching-status-badge matching-status-eligible">
              {localizeCorridorAlignment(item.returnMatch.corridorAlignment, tr)}
            </span>
            <span className="matching-evidence-badge">
              {item.returnMatch.detourKmRoad !== null
                ? `${item.returnMatch.detourKmRoad} km (${item.returnMatch.distanceKind === 'PROVIDER_TRUCK_ROUTE'
                    ? tr('kamyon rotası', 'truck route', 'Lkw-Route')
                    : tr('kullanıcı karayolu', 'user road km', 'manuelle Straßen-km')})`
                : tr('Sapma karayolu mesafesi yok', 'Road detour unavailable', 'Straßenumweg unbekannt')}
            </span>
          </div>
          <h2>{item.listing.terms.title}</h2>
          <p className="matching-lane">
            {item.listing.terms.originCity} ({item.listing.terms.originCountry}) → {item.listing.terms.destinationCity} ({item.listing.terms.destinationCountry})
          </p>
        </div>
        <div className="matching-score-box">
          <span>{tr('Ek katkı kârı', 'Incremental profit', 'Zusätzlicher Deckungsbeitrag')}</span>
          <strong>
            {econ.comparable && econ.incrementalProfit !== null
              ? money(econ.incrementalProfit, econ.currency)
              : tr('Eksik veri', 'Incomplete cost', 'Unvollständige Kosten')}
          </strong>
          <small>
            {econ.doubleCountingChecked
              ? tr('Çifte gider sayımı doğrulandı', 'No double counting verified', 'Keine Doppelzählung geprüft')
              : tr('Tam senaryo doğrulaması eksik', 'Full leg check incomplete', 'Vollständige Etappenprüfung offen')}
          </small>
        </div>
      </div>

      <details className="return-breakdown">
        <summary>{tr('Gider karşılaştırması', 'Cost comparison', 'Kostenvergleich')}
          {econ.missingReasons.length > 0 && <> · {econ.missingReasons.length} {tr('eksik girdi','missing inputs','fehlende Angaben')}</>}
        </summary>
      <div className="matching-dimensions matching-dimensions-compact">
        <div>
          <h3>{tr('Dönüş yükü olmadan vs ile', 'Without vs With return load', 'Ohne vs. Mit Rückladung')}</h3>
          <dl className="finance-compact">
            <div>
              <dt>{tr('Boş dönüş maliyeti', 'Empty return cost', 'Kosten der Leerrückfahrt')}</dt>
              <dd>{money(econ.emptyReturnLegCost, econ.currency)}</dd>
            </div>
            <div>
              <dt>{tr('Yüklü dönüş maliyeti', 'Loaded return cost', 'Kosten der Rückladung')}</dt>
              <dd>{money(econ.returnLoadedLegCost, econ.currency)}</dd>
            </div>
            <div>
              <dt>{tr('Dönüşsüz gelir / maliyet', 'Without return rev / cost', 'Ohne Rückladung Erlös / Kosten')}</dt>
              <dd>{money(econ.revenueWithoutReturn, econ.currency)} / {money(econ.costWithoutReturn, econ.currency)}</dd>
            </div>
            <div>
              <dt>{tr('Dönüşlü gelir / maliyet', 'With return rev / cost', 'Mit Rückladung Erlös / Kosten')}</dt>
              <dd>{money(econ.revenueWithReturn, econ.currency)} / {money(econ.costWithReturn, econ.currency)}</dd>
            </div>
            <div>
              <dt>{tr('Tam sefer kârı', 'Full round-trip profit', 'Gesamtfahrt-Gewinn')}</dt>
              <dd>{money(econ.fullTripProfit, econ.currency)}</dd>
            </div>
          </dl>
        </div>
        <div>
          <h3>{tr('Ek kaynak ve gider değişimi', 'Incremental cost & distance delta', 'Zusätzliche Kosten & Distanz')}</h3>
          <dl className="finance-compact">
            <div>
              <dt>{tr('Ek gelir / ek maliyet', 'Incremental rev / cost', 'Zusatzerlös / Zusatzkosten')}</dt>
              <dd>{money(econ.incrementalRevenue, econ.currency)} / {money(econ.incrementalCost, econ.currency)}</dd>
            </div>
            <div>
              <dt>{tr('Ek km / boş km tasarrufu', 'Incremental km / empty km saved', 'Zusatz-km / gesparte Leer-km')}</dt>
              <dd>{econ.incrementalKm ?? '—'} km / {econ.savedEmptyKm ?? '—'} km</dd>
            </div>
            <div>
              <dt>{tr('Ek araç-gün', 'Additional vehicle-days', 'Zusätzliche Fahrzeugtage')}</dt>
              <dd>{econ.incrementalVehicleDays === null ? '—' : Number(econ.incrementalVehicleDays).toLocaleString(locale)}</dd>
            </div>
            <div>
              <dt>{tr('Ek yakıt / komisyon', 'Incremental fuel / commission', 'Zusatzkraftstoff / Provision')}</dt>
              <dd>{econ.incrementalFuelLitres ? `${Number(econ.incrementalFuelLitres).toFixed(1)} L` : '—'} / {money(econ.incrementalCommission, econ.currency)}</dd>
            </div>
          </dl>
        </div>
      </div>

      {!econ.comparable && <p className="finance-meta">
        {tr('Kâr farkı için senaryoların hedefi ve maliyet kapsamı eşleşmelidir.',
          'Profit differences require a common destination and comparable cost coverage.',
          'Gewinnunterschiede erfordern dasselbe Ziel und einen vergleichbaren Kostenumfang.')}
      </p>}
      {econ.missingReasons.length > 0 && (
        <p className="finance-meta">
          {tr('Eksik maliyet kalemi nedeniyle kesin katkı kârı üretilmedi', 'Exact contribution profit withheld due to missing inputs', 'Genauer Zusatzgewinn wegen fehlender Angaben nicht berechnet')}:{' '}
          {econ.missingReasons.map(r => localizeMissingCode(r, tr)).join(', ')}
        </p>
      )}

      </details>
      <div className="private-actions">
        <Button className="secondary" onClick={() => onOpen('quote', prefill)}>
          <Calculator size={16} aria-hidden="true" />
          {tr('CPIE detayına geç', 'Open CPIE details', 'CPIE-Details öffnen')}
        </Button>
        <Button onClick={() => onOpen('bids', prefill)}>
          {tr('Teklif hazırla', 'Prepare bid', 'Angebot vorbereiten')}
        </Button>
      </div>
    </li>
  );
}
