import type { Prisma } from '@prisma/client';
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

export async function verifyAssignment(tx: Prisma.TransactionClient, organizationId: string, input: TripInput, excludingId?: string,
  snapshotWeight?: number) {
  const { vehicleId, trailerId, driverId, freightId, requiredEquipment } = input;
  const plannedPickup = new Date(input.plannedPickup);
  const plannedDelivery = new Date(input.plannedDelivery);
  const vehicleIds = trailerId ? [vehicleId, trailerId] : [vehicleId];
  const [freight, vehicles, driver, company] = await Promise.all([
    tx.freightListing.findUnique({ where: { organizationId_id: { organizationId, id: freightId } } }),
    tx.vehicle.findMany({ where: { organizationId, id: { in: vehicleIds } } }),
    tx.driver.findUnique({ where: { organizationId_id: { organizationId, id: driverId } } }),
    tx.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { timeZone: true } }),
  ]);
  const vehicle = vehicles.find(row => row.id === vehicleId);
  const trailer = vehicles.find(row => row.id === trailerId);
  if (!freight || !vehicle || !driver || (trailerId && !trailer)) throw new NotFoundException();
  if (freight.status !== 'ACTIVE') operationConflict('FREIGHT_ARCHIVED', 'Arşivlenmiş yük sefere atanamaz.');
  if (vehicle.type === 'TRAILER' || (trailer && (trailer.type !== 'TRAILER' || vehicle.type !== 'TRACTOR'))
    || (vehicle.type === 'TRACTOR' && !trailer)) {
    operationConflict('VEHICLE_COMBINATION', 'Çekici için treyler seçin. Rijit kamyon ve hafif ticari araç tek başına atanır.');
  }
  if (vehicles.some(row => row.archivedAt || row.status !== 'AVAILABLE')) {
    operationConflict('VEHICLE_UNAVAILABLE', 'Atanan araçlardan biri hizmete uygun durumda değil.');
  }
  if (driver.archivedAt || driver.status !== 'AVAILABLE') {
    operationConflict('DRIVER_UNAVAILABLE', 'Sürücü atama için müsait değil.');
  }
  const date = new Intl.DateTimeFormat('sv-SE', { timeZone: company.timeZone, dateStyle: 'short' }).format(plannedDelivery);
  if (driver.licenseExpires && driver.licenseExpires.toISOString().slice(0, 10) < date) {
    operationConflict('LICENSE_EXPIRED', 'Kayıtlı ehliyet geçerliliği planlanan teslimattan önce sona eriyor.');
  }

  const carryingUnit = trailer ?? vehicle;
  const payloadKg = carryingUnit.payloadKg === null ? null
    : trailer && vehicle.payloadKg !== null ? Math.min(carryingUnit.payloadKg, vehicle.payloadKg) : carryingUnit.payloadKg;
  if ((payloadKg !== null && payloadKg < (snapshotWeight ?? freight.weightKg))
    || (vehicle.payloadKg !== null && vehicle.payloadKg < (snapshotWeight ?? freight.weightKg))) {
    operationConflict('PAYLOAD_EXCEEDED', 'Yük ağırlığı kayıtlı taşıma kapasitesini aşıyor.');
  }
  const equipment = carryingUnit.equipment;
  if (requiredEquipment && equipment && requiredEquipment.toLowerCase() !== equipment.toLowerCase()) {
    operationConflict('EQUIPMENT_INCOMPATIBLE', 'Kayıtlı ekipman yük için belirtilen gereksinimle uyuşmuyor.');
  }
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
  if (payloadKg === null) warnings.push('PAYLOAD_UNKNOWN');
  if (!equipment || !requiredEquipment) warnings.push('EQUIPMENT_UNKNOWN');
  if (!driver.licenseExpires) warnings.push('LICENSE_EXPIRY_UNKNOWN');
  return { freight, vehicle, trailer, driver, warnings, payloadKg, plannedPickup, plannedDelivery };
}
