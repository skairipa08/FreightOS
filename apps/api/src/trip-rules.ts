import type { DocumentCategory, DocumentEntityKind, Prisma } from '@prisma/client';
import { marketTerms, registeredTechnical } from '@freightos/contracts';
import { drawbarPayload, occupancy } from '@freightos/matching';
import type { TripInput, TripWarning } from '@freightos/contracts';
import { NotFoundException } from '@nestjs/common';
import { operationConflict } from './operations-store';

export const openTrip = { status: { notIn: ['COMPLETED', 'CANCELLED'] } } satisfies Prisma.TripWhereInput;
export const runningTrip = { status: { in: ['LOADING', 'IN_TRANSIT', 'DELIVERED'] } } satisfies Prisma.TripWhereInput;
export const vehicleIdle = {
  motorTrips: { none: runningTrip }, trailerTrips: { none: runningTrip },
} satisfies Prisma.VehicleWhereInput;
export const vehicleBusy = {
  OR: [{ motorTrips: { some: runningTrip } }, { trailerTrips: { some: runningTrip } }],
} satisfies Prisma.VehicleWhereInput;
export const driverIdle = { trips: { none: runningTrip } } satisfies Prisma.DriverWhereInput;
export const usesVehicle = (ids: string[]): Prisma.TripWhereInput => ({
  OR: [{ vehicleId: { in: ids } }, { trailerId: { in: ids } }],
});

export function availabilityWindow({ from, to, excludeTripId }: { from?: string; to?: string; excludeTripId?: string }) {
  if (!from || !to) return undefined;
  return { ...openTrip, id: excludeTripId ? { not: excludeTripId } : undefined,
    plannedPickup: { lt: new Date(to) }, plannedDelivery: { gt: new Date(from) } } satisfies Prisma.TripWhereInput;
}

export async function verifyAssignment(
  tx: Prisma.TransactionClient,
  organizationId: string,
  input: TripInput,
  excludingId?: string,
  snapshotWeight?: number,
  options?: { enforceMandatoryDocuments?: boolean; sharedPlanId?: string },
) {
  const { vehicleId, trailerId, driverId, freightId, requiredEquipment } = input;
  const plannedPickup = new Date(input.plannedPickup);
  const plannedDelivery = new Date(input.plannedDelivery);
  const vehicleIds = trailerId ? [vehicleId, trailerId] : [vehicleId];
  const [freight, vehicles, driver, company, booking, complianceDocs] = await Promise.all([
    tx.freightListing.findUnique({ where: { organizationId_id: { organizationId, id: freightId } } }),
    tx.vehicle.findMany({ where: { organizationId, id: { in: vehicleIds } } }),
    tx.driver.findUnique({ where: { organizationId_id: { organizationId, id: driverId } } }),
    tx.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { timeZone: true } }),
    tx.transportBooking.findFirst({
      where: { carrierId: organizationId, freightId, status: 'CONFIRMED' },
      select: { listing: { select: { terms: true } } },
    }),
    tx.document.findMany({
      where: {
        organizationId,
        status: 'ACTIVE',
        category: {
          in: [
            'DRIVER_LICENSE',
            'ADR_CERTIFICATE',
            'VEHICLE_REGISTRATION',
            'TRAILER_REGISTRATION',
            'INSURANCE_CERTIFICATE',
            'INSPECTION_CERTIFICATE',
          ],
        },
        links: {
          some: {
            organizationId,
            entityId: { in: [driverId, ...vehicleIds, freightId] },
          },
        },
      },
      select: {
        id: true,
        category: true,
        verificationStatus: true,
        validUntil: true,
        links: {
          select: { entityKind: true, entityId: true },
        },
      },
    }),
  ]);
  const vehicle = vehicles.find(row => row.id === vehicleId);
  const trailer = vehicles.find(row => row.id === trailerId);
  if (!freight || !vehicle || !driver || (trailerId && !trailer)) throw new NotFoundException();
  if (freight.status !== 'ACTIVE') operationConflict('FREIGHT_ARCHIVED', 'Arşivlenmiş yük sefere atanamaz.');
  const drawbar=!!trailer && vehicle.type!=='TRACTOR';
  const attachment=trailer?registeredTechnical.parse(trailer.registeredTechnical??{}):null;
  const towing=trailer&&drawbar?drawbarPayload(registeredTechnical.parse(vehicle.registeredTechnical??{}),{
    ...attachment,payloadKg:trailer.payloadKg}):null;
  if ((drawbar&&(!towing||!['BE','CE','C1E'].includes(driver.licenseClass.toUpperCase())))||
    (trailer&&!drawbar&&attachment?.space?.couplingRef)||
    vehicle.type === 'TRAILER' || (trailer && trailer.type !== 'TRAILER')
    || (vehicle.type === 'TRACTOR' && !trailer)) {
    operationConflict('VEHICLE_COMBINATION', 'Çekici için treyler seçin. Hafif römork için bağlantı, ruhsat sınırları ve sürücü sınıfını kontrol edin.');
  }
  if (vehicles.some(row => row.archivedAt || row.status !== 'AVAILABLE')) {
    operationConflict('VEHICLE_UNAVAILABLE', 'Atanan araçlardan biri hizmete uygun durumda değil.');
  }
  if (driver.shiftWindow?.length && !(Date.parse(driver.shiftWindow[0]) <= plannedPickup.getTime() &&
    Date.parse(driver.shiftWindow[1]) >= plannedDelivery.getTime())) {
    operationConflict('DRIVER_UNAVAILABLE', 'Sefer sürücünün vardiya aralığına sığmıyor.');
  }
  if (driver.archivedAt || driver.status !== 'AVAILABLE') {
    operationConflict('DRIVER_UNAVAILABLE', 'Sürücü atama için müsait değil.');
  }
  const date = new Intl.DateTimeFormat('sv-SE', { timeZone: company.timeZone, dateStyle: 'short' }).format(plannedDelivery);
  if (driver.licenseExpires && driver.licenseExpires.toISOString().slice(0, 10) < date) {
    operationConflict('LICENSE_EXPIRED', 'Kayıtlı ehliyet geçerliliği planlanan teslimattan önce sona eriyor.');
  }

  const carryingUnit = trailer ?? vehicle;
  const payloadKg = drawbar?towing:carryingUnit.payloadKg === null ? null
    : trailer && vehicle.payloadKg !== null ? Math.min(carryingUnit.payloadKg, vehicle.payloadKg) : carryingUnit.payloadKg;
  if ((payloadKg !== null && payloadKg < (snapshotWeight ?? freight.weightKg))
    || (!drawbar && vehicle.payloadKg !== null && vehicle.payloadKg < (snapshotWeight ?? freight.weightKg))) {
    operationConflict('PAYLOAD_EXCEEDED', 'Yük ağırlığı kayıtlı taşıma kapasitesini aşıyor.');
  }
  if (booking) {
    const terms=marketTerms.parse(booking.listing.terms);
    if (terms.shipment) {
      const motor=registeredTechnical.parse(vehicle.registeredTechnical??{});
      const space=registeredTechnical.parse(carryingUnit.registeredTechnical??{}).space;
      const check=occupancy({payloadKg,volumeM3:carryingUnit.volumeM3,pallets:carryingUnit.pallets,
        space,tareKg:trailer?null:space?.operatingTareKg,grossKg:trailer?motor.maxCombinationKg:motor.maxGrossKg},[terms]);
      if(check.hard.length)operationConflict('CARGO_CONFLICT',check.hard.join(', '));
      if(!options?.sharedPlanId&&terms.shipment.shared)
        operationConflict('MANIFEST_REQUIRED','Paylaşımlı gönderiyi durak ve miktar takibiyle planlayın.');
    }
  }
  const equipment = carryingUnit.equipment;
  if (requiredEquipment && equipment && requiredEquipment.toLowerCase() !== equipment.toLowerCase()) {
    operationConflict('EQUIPMENT_INCOMPATIBLE', 'Kayıtlı ekipman yük için belirtilen gereksinimle uyuşmuyor.');
  }
  const hold = await tx.sharedPlan.findFirst({where:{
    organizationId, id:options?.sharedPlanId?{not:options.sharedPlanId}:undefined,
    OR:[
      {state:'RESERVED',expires:{gt:new Date()},starts:{lt:plannedDelivery},ends:{gt:plannedPickup},
        OR:[{driverId},{vehicleId:{in:vehicleIds}},{trailerId:{in:vehicleIds}}]},
      {bookings:{some:{booking:{freightId}}},OR:[{state:'RESERVED',expires:{gt:new Date()}},
        {state:{in:['CONFIRMED','RUNNING','DELIVERED','COMPLETED']}}]},
    ],
  }});
  if (hold) operationConflict('PLAN_HELD','Bu araç, sürücü veya yük başka plana bağlı.');
  const conflicts = await tx.trip.findMany({
    where: { organizationId, ...openTrip, id: excludingId ? { not: excludingId } : undefined, OR: [
      { freightId },
      { plannedPickup: { lt: plannedDelivery }, plannedDelivery: { gt: plannedPickup },
        OR: [{ driverId }, usesVehicle(vehicleIds)] },
    ] },
    select: { freightId: true, driverId: true, vehicleId: true, trailerId: true },
  });
  if (conflicts.some(row => row.freightId === freightId)) operationConflict('FREIGHT_ASSIGNED', 'Yük zaten açık bir sefere atanmış.');
  if (conflicts.some(row => vehicleIds.includes(row.vehicleId) || (row.trailerId && vehicleIds.includes(row.trailerId)))) {
    operationConflict('VEHICLE_OVERLAP', 'Bu zaman aralığında araç veya treyler başka bir sefere atanmış.');
  }
  if (conflicts.some(row => row.driverId === driverId)) operationConflict('DRIVER_OVERLAP', 'Bu zaman aralığında sürücü başka bir sefere atanmış.');

  const warnings: TripWarning[] = [];
  const documentWarnings: string[] = [];
  if (payloadKg === null) warnings.push('PAYLOAD_UNKNOWN');
  if (!equipment || !requiredEquipment) warnings.push('EQUIPMENT_UNKNOWN');
  if (!driver.licenseExpires) warnings.push('LICENSE_EXPIRY_UNKNOWN');

  const checkDocStatus = (entityKind: DocumentEntityKind, entityId: string, category: DocumentCategory) => {
    const docs = complianceDocs.filter(
      d => d.category === category && d.links.some(l => l.entityKind === entityKind && l.entityId === entityId),
    );
    if (docs.length === 0) return 'MISSING' as const;
    const validDocs = docs.filter(
      d =>
        d.verificationStatus !== 'REJECTED'
        && d.verificationStatus !== 'EXPIRED'
        && (!d.validUntil || d.validUntil.toISOString().slice(0, 10) >= date),
    );
    if (validDocs.length === 0) return 'EXPIRED_OR_REJECTED' as const;
    return validDocs.some(d => d.verificationStatus === 'VERIFIED') ? 'VERIFIED' as const : 'UNVERIFIED' as const;
  };

  const missingMandatoryDocuments: string[] = [];
  let hasUnverifiedMandatoryDocument = false;

  const driverLicenseState = checkDocStatus('DRIVER', driver.id, 'DRIVER_LICENSE');
  if (driverLicenseState === 'EXPIRED_OR_REJECTED') {
    operationConflict('LICENSE_EXPIRED', 'Sürücünün yüklenen ehliyet belgesi süresi dolmuş veya reddedilmiş.');
  }
  if (driverLicenseState === 'MISSING') {
    documentWarnings.push('DOCUMENT_MISSING_DRIVER_LICENSE');
    missingMandatoryDocuments.push('DRIVER_LICENSE');
  } else if (driverLicenseState !== 'VERIFIED') {
    hasUnverifiedMandatoryDocument = true;
  }

  const bookingTerms = booking?.listing.terms as { adr?: boolean } | null | undefined;
  const adrRequired = Boolean(
    bookingTerms?.adr === true
    || /\badr\b/i.test(freight.cargo)
    || (requiredEquipment && /\badr\b/i.test(requiredEquipment)),
  );
  if (adrRequired) {
    const driverAdr = checkDocStatus('DRIVER', driver.id, 'ADR_CERTIFICATE');
    const vehicleAdr = checkDocStatus('VEHICLE', vehicle.id, 'ADR_CERTIFICATE');
    if (driverAdr === 'EXPIRED_OR_REJECTED' || vehicleAdr === 'EXPIRED_OR_REJECTED') {
      operationConflict('DOCUMENT_EXPIRED_OR_REJECTED', 'ADR taşıma için gerekli sürücü veya araç ADR belgesi süresi dolmuş veya reddedilmiş.');
    }
    if (driverAdr === 'MISSING') {
      missingMandatoryDocuments.push('DRIVER_ADR_CERTIFICATE');
    }
    if (vehicleAdr === 'MISSING') {
      missingMandatoryDocuments.push('VEHICLE_ADR_CERTIFICATE');
    }
    if (driverAdr !== 'VERIFIED' || vehicleAdr !== 'VERIFIED') {
      documentWarnings.push('ADR_DOC_UNVERIFIED');
      hasUnverifiedMandatoryDocument = true;
    }
  }

  for (const cat of ['VEHICLE_REGISTRATION', 'INSURANCE_CERTIFICATE', 'INSPECTION_CERTIFICATE'] as const) {
    const st = checkDocStatus('VEHICLE', vehicle.id, cat);
    if (st === 'EXPIRED_OR_REJECTED') {
      operationConflict('DOCUMENT_EXPIRED_OR_REJECTED', `Atanan aracın zorunlu belgesi (${cat}) süresi dolmuş veya reddedilmiş.`);
    }
    if (st === 'MISSING') {
      const label = cat === 'INSPECTION_CERTIFICATE' ? 'TRAILER_INSPECTION_CERTIFICATE' : cat;
      documentWarnings.push(`DOCUMENT_MISSING_${label}`);
      missingMandatoryDocuments.push(label);
    } else if (st !== 'VERIFIED') {
      hasUnverifiedMandatoryDocument = true;
    }
  }

  if (trailer) {
    for (const cat of ['TRAILER_REGISTRATION', 'INSPECTION_CERTIFICATE'] as const) {
      const st = checkDocStatus('TRAILER', trailer.id, cat);
      if (st === 'EXPIRED_OR_REJECTED') {
        operationConflict('DOCUMENT_EXPIRED_OR_REJECTED', `Atanan treylerin zorunlu belgesi (${cat}) süresi dolmuş veya reddedilmiş.`);
      }
      if (st === 'MISSING') {
        documentWarnings.push(`DOCUMENT_MISSING_${cat}`);
        missingMandatoryDocuments.push(cat);
      } else if (st !== 'VERIFIED') {
        hasUnverifiedMandatoryDocument = true;
      }
    }
  }

  if (options?.enforceMandatoryDocuments && missingMandatoryDocuments.length > 0) {
    operationConflict(
      'MANDATORY_DOCUMENT_MISSING',
      `Sefer ataması için zorunlu belgeler eksik: ${missingMandatoryDocuments.join(', ')}.`,
    );
  }

  // Missing mandatory documents NEVER produce COMPLIANT_VERIFIED.
  const documentComplianceStatus: 'COMPLIANT_VERIFIED' | 'ACTION_REQUIRED' | 'UNVERIFIED' =
    missingMandatoryDocuments.length > 0
      ? 'ACTION_REQUIRED'
      : hasUnverifiedMandatoryDocument
        ? 'UNVERIFIED'
        : 'COMPLIANT_VERIFIED';

  return {
    freight,
    vehicle,
    trailer,
    driver,
    warnings,
    documentWarnings,
    documentComplianceStatus,
    payloadKg,
    plannedPickup,
    plannedDelivery,
  };
}
