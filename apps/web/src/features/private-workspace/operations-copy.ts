import { localizedError, useAccountLocale } from '@/features/accounts/i18n';
import { ApiError } from './api-client';

const copy = {
  drivers: ["Sürücüler", "Drivers", "Fahrer"],
  newDriver: ["Yeni sürücü", "New driver", "Neuer Fahrer"],
  editDriver: ["Sürücüyü düzenle", "Edit driver", "Fahrer bearbeiten"],
  firstName: ["Ad", "First name", "Vorname"],
  lastName: ["Soyad", "Last name", "Nachname"],
  fullName: ["Ad ve soyad", "Full name", "Vollständiger Name"],
  licenseClass: ["Ehliyet sınıfı", "Licence category", "Führerscheinklasse"],
  licenseExpires: ["Ehliyet geçerlilik tarihi", "Licence expiry date", "Ablaufdatum des Führerscheins"],
  workEmail: ["İş e-postası", "Work email", "Geschäftliche E-Mail"],
  workPhone: ["İş telefonu", "Work phone", "Geschäftliche Telefonnummer"],
  ON_LEAVE: ["İzinli", "On leave", "Abwesend"],
  assignments: ["Sefer atamaları", "Trip assignments", "Fahrtzuweisungen"],
  fleet: ["Filo","Fleet","Fuhrpark"],
  vehicles: ["Araçlar","Vehicles","Fahrzeuge"],
  newVehicle: ["Yeni araç","New vehicle","Neues Fahrzeug"],
  editVehicle: ["Aracı düzenle","Edit vehicle","Fahrzeug bearbeiten"],
  plate: ["Plaka","Plate","Kennzeichen"],
  plateCountry: ["Plaka ülkesi","Registration country","Zulassungsland"],
  make: ["Marka","Make","Hersteller"],
  model: ["Model","Model","Modell"],
  modelYear: ["Model yılı","Model year","Baujahr"],
  type: ["Araç tipi","Vehicle type","Fahrzeugtyp"],
  equipment: ["Kasa / ekipman","Body / equipment","Aufbau / Ausrüstung"],
  payloadKg: ["Yük kapasitesi (kg)","Payload (kg)","Nutzlast (kg)"],
  volumeM3: ["Hacim (m³)","Volume (m³)","Volumen (m³)"],
  pallets: ["Palet kapasitesi","Pallet capacity","Palettenkapazität"],
  odometerKm: ["Kilometre (km)","Odometer (km)","Kilometerstand (km)"],
  odometerHistory: ["Kilometre geçmişi","Odometer history","Kilometerhistorie"],
  recordKm: ["Kilometre kaydet","Record mileage","Kilometerstand erfassen"],
  correctKm: ["Kilometreyi düzelt","Correct mileage","Kilometerstand korrigieren"],
  reason: ["Gerekçe","Reason","Begründung"],
  knownPayload: ["Müsait kamyon ve hafif ticari araçların bilinen yük kapasitesi","Known available rigid truck and van payload","Bekannte Nutzlast verfügbarer Lkw und Transporter"],
  unknownPayload: ["Kapasitesi girilmemiş araç","Vehicles with unknown payload","Fahrzeuge ohne Nutzlastangabe"],
  totalVehicles: ["Aktif araç","Active vehicles","Aktive Fahrzeuge"],
  AVAILABLE: ["Müsait","Available","Verfügbar"],
  ON_TRIP: ["Seferde","On trip","Im Einsatz"],
  MAINTENANCE: ["Bakımda","In maintenance","In Wartung"],
  OUT_OF_SERVICE: ["Hizmet dışı","Out of service","Außer Betrieb"],
  TRACTOR: ["Çekici","Tractor unit","Zugmaschine"],
  RIGID: ["Rijit kamyon","Rigid truck","Solofahrzeug"],
  VAN: ["Hafif ticari","Light commercial","Transporter"],
  TRAILER: ["Treyler","Trailer","Auflieger"],
  details: ["Detaylar","Details","Details"],
  all: ["Tümü","All","Alle"],
  noRecords: ["Bu görünümde kayıt bulunamadı.","No records in this view.","Keine Einträge in dieser Ansicht."],
  saved: ["Kayıt kaydedildi.","Record saved.","Eintrag gespeichert."],
  activeTrip: ["Aktif sefer","Active trip","Aktive Fahrt"],
  OPERATIONS_CONCURRENT: ["Kayıt aynı anda değiştirildi. Yenileyip tekrar deneyin.","The record changed concurrently. Refresh and retry.","Der Eintrag wurde gleichzeitig geändert. Aktualisieren Sie die Ansicht."],
  ASSET_ARCHIVED: ["Arşivlenmiş kayıt değiştirilemez.","Archived records cannot be changed.","Archivierte Einträge können nicht geändert werden."],
  PLATE_EXISTS: ["Bu ülke ve plaka şirket içinde zaten kayıtlı.","This plate and country are already registered in the company.","Dieses Kennzeichen ist für das Land im Unternehmen bereits erfasst."],
  TRAILER_ODOMETER: ["Treyler için motorlu araç kilometresi kullanılamaz.","Motor vehicle mileage does not apply to trailers.","Motorfahrzeug-Kilometerstände gelten nicht für Auflieger."],
  ODOMETER_DECREASE: ["Daha düşük kilometre için gerekçeli düzeltme kaydedin.","Record a correction with a reason to lower the mileage.","Begründen Sie eine Korrektur auf einen niedrigeren Kilometerstand."],
} as const;
type Key = keyof typeof copy;
const languageIndex = { tr: 0, en: 1, de: 2 } as const;

export function useOperationsCopy() {
  const { t, locale } = useAccountLocale();
  const label = (key: Key) => copy[key][languageIndex[locale]];
  return {
    t, locale, label,
    errorText: (error: unknown) => error instanceof ApiError && error.code && Object.hasOwn(copy, error.code)
      ? label(error.code as Key) : localizedError(error, t),
  };
}
