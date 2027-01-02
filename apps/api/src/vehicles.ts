import { enforce,protectSolo } from './billing-policy';
import { categoryQueryVariants, catalogPowertrain, serviceEntrySchema } from '@freightos/contracts';
import { ForbiddenException, Body, Controller, Get, Injectable, Module, NotFoundException, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiParam, ApiTags } from '@nestjs/swagger';
import { catalogVariant, idSchema, odometerCorrectionSchema, odometerInputSchema, odometerPageSchema, pageQuerySchema, registeredTechnical,
  vehicleInputSchema, vehiclePageSchema, vehiclePatchSchema, vehicleQuerySchema, vehicleSchema,
  type Vehicle, type VehicleInput, type VehiclePatch, type VehicleQuery } from '@freightos/contracts';
import { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { AuditLogs, AuditLogsModule } from './audit-logs';
import { AuthorizationModule, OrganizationAccess, permits } from './authorization';
import { SchemaPipe, type ApiRequest } from './http';
import { Contract } from './openapi';
import { operationConflict, OperationsStore, OperationsStoreModule } from './operations-store';

import { availabilityWindow, openTrip, runningTrip, usesVehicle, vehicleBusy, vehicleIdle } from './trip-rules';

const maintenanceCosts = {
  kind: 'COST', reversedAt: null,
  category: { in: [...categoryQueryVariants('MAINT'), ...categoryQueryVariants('TYRE')] },
} satisfies Prisma.FinanceEntryWhereInput;

const activeAssignment = { where: runningTrip, select: { id: true, reference: true }, take: 1 } satisfies Prisma.Vehicle$motorTripsArgs;
const assignments = { motorTrips: activeAssignment, trailerTrips: activeAssignment };
type VehicleWithAssignment = Prisma.VehicleGetPayload<{ include: typeof assignments }>;

function serialize({ plateKey, motorTrips, trailerTrips, catalogVariantId, registeredTechnical, locationRecordedAt, locationSource, ...row }: VehicleWithAssignment, activeExpenses?: ReadonlySet<string>): Vehicle {
  void plateKey;
  const activeTrip = motorTrips[0] ?? trailerTrips[0] ?? null;
  return { ...row, serviceLog: row.serviceLog.map(entry => {
    const parsed = serviceEntrySchema.parse(entry);
    if (!parsed.maintenanceExpenseId || !activeExpenses?.has(parsed.maintenanceExpenseId)) delete parsed.maintenanceExpenseId;
    return parsed;
  }), catalogVariantId, registeredTechnical: technicalDto(registeredTechnical),
    locationRecordedAt: locationRecordedAt?.toISOString() ?? null,
    locationSource: locationSource === 'MANUAL' || locationSource === 'LAST_TRIP_DESTINATION' ? locationSource : null,
    baseStatus: row.status, status: activeTrip ? 'ON_TRIP' : row.status, activeTrip, archivedAt: row.archivedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
}

const technicalDto = (data: Prisma.JsonValue) => data ? registeredTechnical.parse(data) : null;
const storedTechnical = (data: VehicleInput['registeredTechnical']) => data === undefined ? undefined : data ?? Prisma.DbNull;

async function checkCatalog(tx: Prisma.TransactionClient, vehicle: Pick<VehicleInput, 'catalogVariantId' | 'type' | 'modelYear' | 'registeredTechnical'>) {
  if (vehicle.type === 'TRAILER' && (vehicle.registeredTechnical?.energy || vehicle.registeredTechnical?.space?.powertrain)) {
    operationConflict('CATALOG_SCOPE', 'Dorse için motor enerji türü seçilemez.');
  }
  if (!vehicle.catalogVariantId) return;
  const selected = await tx.catalogRecord.findUnique({ where: { id: vehicle.catalogVariantId } });
  const variant = catalogVariant.safeParse(selected?.payload);
  const propulsion = catalogPowertrain(variant.data);
  if (propulsion && (vehicle.registeredTechnical?.energy ||
    (vehicle.registeredTechnical?.space?.powertrain && vehicle.registeredTechnical.space.powertrain !== propulsion))) {
    operationConflict('CATALOG_SCOPE', 'Katalogdaki motor türüyle kayıt uyuşmuyor.');
  }
  if (!variant.success || selected?.evidence === 'U' || variant.data.category !== vehicle.type
    || (vehicle.modelYear !== null && ((variant.data.fromYear !== null && vehicle.modelYear < variant.data.fromYear)
      || (variant.data.toYear !== null && vehicle.modelYear > variant.data.toYear)))) {
    operationConflict('CATALOG_SCOPE', 'Katalog varyantı, araç sınıfı ve üretim yılını kontrol edin.');
  }
}

const normalizedPlate = (plate: string) => plate.replace(/[^A-Z0-9]/g, '');
const orders = {
  plate: { plate: 'asc' }, newest: { createdAt: 'desc' }, odometer: { odometerKm: { sort: 'desc', nulls: 'last' } },
} satisfies Record<VehicleQuery['sort'], Prisma.VehicleOrderByWithRelationInput>;

@Injectable()
class Vehicles {
  constructor(private readonly store: OperationsStore, private readonly audit: AuditLogs) {}

  async list(request: ApiRequest, query: VehicleQuery) {
    const scope = this.store.scoped(request);
    const search = query.search;
    const window = availabilityWindow(query);
    const where: Prisma.VehicleWhereInput = {
      ...scope,
      archivedAt: query.archived === 'true' ? { not: null } : null,
      type: query.type ?? (query.motor ? { not: 'TRAILER' } : undefined),
      ...(window && { motorTrips: { none: window }, trailerTrips: { none: window } }),

      status: query.status === 'ON_TRIP' ? undefined : query.status,
      AND: [
        ...(query.status === 'ON_TRIP' ? [vehicleBusy] : []),
        ...(!window && query.status === 'AVAILABLE' ? [vehicleIdle] : []),
      ],
      OR: search ? [
        { plate: { contains: search, mode: 'insensitive' } },
        { make: { contains: search, mode: 'insensitive' } },
        { model: { contains: search, mode: 'insensitive' } },
        ...(normalizedPlate(search.toUpperCase()) ? [{ plateKey: { contains: normalizedPlate(search.toUpperCase()) } }] : []),
      ] : undefined,
    };
    const active = { ...scope, archivedAt: null };
    const available = { ...active, ...vehicleIdle, status: 'AVAILABLE' } satisfies Prisma.VehicleWhereInput;
    const carryingUnits = { ...available, type: { in: ['VAN', 'RIGID'] } } satisfies Prisma.VehicleWhereInput;
    const [rows, total, activeCount, availableCount, onTrip, maintenance, capacity, unknownPayloadCount] = await this.store.db.$transaction([
      this.store.db.vehicle.findMany({ where, orderBy: [orders[query.sort], { id: 'asc' }], include: assignments,
        skip: (query.page - 1) * query.limit, take: query.limit }),
      this.store.db.vehicle.count({ where }),
      this.store.db.vehicle.count({ where: active }),
      this.store.db.vehicle.count({ where: available }),
      this.store.db.vehicle.count({ where: { ...active, ...vehicleBusy } }),
      this.store.db.vehicle.count({ where: { ...active, status: 'MAINTENANCE' } }),
      this.store.db.vehicle.aggregate({ where: carryingUnits, _sum: { payloadKg: true } }),
      this.store.db.vehicle.count({ where: { ...carryingUnits, payloadKg: null } }),
    ], { isolationLevel: 'RepeatableRead' });
    return { items: rows.map(row => serialize(row)), total, page: query.page, limit: query.limit, metrics: {
      total: activeCount, available: availableCount, onTrip, maintenance,
      knownPayloadKg: capacity._sum.payloadKg, unknownPayloadCount,
    } };
  }

  async get(request: ApiRequest, id: string) {
    const row = await this.store.db.vehicle.findFirst({ where: { ...this.store.scoped(request), id }, include: assignments });
    if (!row) throw new NotFoundException();
    // Only the detail view needs expense identifiers. Reconcile against
    // current ledger state without rewriting immutable service history.
    if (!permits(request.scope!.role, 'finance-read')) return serialize(row);
    const ids = row.serviceLog.map(entry => serviceEntrySchema.parse(entry).maintenanceExpenseId)
      .filter((value): value is string => !!value);
    if (!ids.length) return serialize(row);
    const active = await this.store.db.financeEntry.findMany({
      where: { ...this.store.scoped(request), id: { in: ids }, ...maintenanceCosts,
        trip: { organizationId: row.organizationId, OR: [{ vehicleId: id }, { trailerId: id }] } },
      select: { id: true },
    });
    return serialize(row, new Set(active.map(entry => entry.id)));
  }

  async save(request: ApiRequest, input: VehicleInput | VehiclePatch, id?: string) {
    try {
      return await this.store.write(request, 'fleet-manage', async (tx, organizationId) => {
        if (!id) {
          const data = input as VehicleInput;
          await checkCatalog(tx, data);
          if(data.type!=='TRAILER') await enforce(tx,request,'fleet');
          if (data.type === 'TRAILER' && data.odometerKm !== null) operationConflict('TRAILER_ODOMETER', 'Treyler için motorlu araç kilometresi kaydedilemez.');
          const row = await tx.vehicle.create({ data: { ...data,
            locationRecordedAt: data.locationRecordedAt ? new Date(data.locationRecordedAt) : data.locationRecordedAt,
            registeredTechnical: storedTechnical(data.registeredTechnical), organizationId, plateKey: normalizedPlate(data.plate),
            readings: data.odometerKm === null ? undefined : { create: { km: data.odometerKm, actorId: request.scope!.userId } } }, include: assignments });
          await this.audit.record(request, 'VEHICLE_CREATED', { resourceId: row.id }, tx);
          return serialize(row);
        }
        const current = await tx.vehicle.findFirst({ where: { id, organizationId } });
        if (!current) throw new NotFoundException();
        if (current.archivedAt) operationConflict('ASSET_ARCHIVED', 'Arşivlenmiş kayıt değiştirilemez.');
        const { archived, serviceEntry, ...changes } = input as VehiclePatch;
        if (!archived) await checkCatalog(tx, { ...current, registeredTechnical: technicalDto(current.registeredTechnical), ...changes });
        if (changes.type === 'TRAILER' && current.odometerKm !== null) operationConflict('TRAILER_ODOMETER', 'Kilometre geçmişi olan araç treylere dönüştürülemez.');
        if(!archived && current.type==='TRAILER' && changes.type && changes.type!=='TRAILER') await enforce(tx,request,'fleet');
        if(!archived && current.type!=='TRAILER' && (changes.type==='TRAILER'||(changes.plate && normalizedPlate(changes.plate)!==current.plateKey)||(changes.plateCountry && changes.plateCountry!==current.plateCountry))) await protectSolo(tx, organizationId);
        if (serviceEntry) {
          const history = current.serviceLog.map(item => serviceEntrySchema.parse(item));
          const { orderId, completes, date, work, maintenanceExpenseId } = serviceEntry;
          if (maintenanceExpenseId && (!permits(request.scope!.role, 'finance-read') ||
              !permits(request.scope!.role, 'finance-cost'))) throw new ForbiddenException();
          if (maintenanceExpenseId && (orderId || history.some(e => e.maintenanceExpenseId === maintenanceExpenseId) ||
              !await tx.financeEntry.findFirst({
                where: { id: maintenanceExpenseId, organizationId, ...maintenanceCosts,
                  trip: { organizationId, OR: [{ vehicleId: id }, { trailerId: id }] } },
                select: { id: true },
              }))) {
            operationConflict('SERVICE_EXPENSE', 'Geçerli bakım gideri seçin.');
          }
          if (orderId && history.some(e => e.orderId === orderId ||
            (e.orderId && e.date === date && e.work === work))) {
            operationConflict('ORDER_EXISTS', 'Bakım emri zaten kayıtlı.');
          }
          if (completes && (!history.some(e => e.orderId === completes) || history.some(e => e.completes === completes))) {
            operationConflict('ORDER_NOT_OPEN', 'Açık bakım emri bulunamadı.');
          }
          if (serviceEntry.dueKm !== undefined && (changes.type ?? current.type) === 'TRAILER') {
            operationConflict('TRAILER_ODOMETER', 'Dorse için sayaç planlanamaz.');
          }
        }
        const affectsAssignment = archived || changes.type !== undefined && changes.type !== current.type
          || changes.status !== undefined && changes.status !== current.status
          || changes.payloadKg !== undefined && changes.payloadKg !== current.payloadKg
          || changes.equipment !== undefined && changes.equipment !== current.equipment;
        if (affectsAssignment && await tx.trip.findFirst({
          where: { organizationId, ...openTrip, ...usesVehicle([id]) }, select: { id: true },
        })) operationConflict('ASSET_ASSIGNED', 'Açık sefere atanmış kaydın müsaitliği veya atama bilgileri değiştirilemez.');
        const row = await tx.vehicle.update({ where: { organizationId_id: { id, organizationId } }, data: {
          ...changes,
          ...(serviceEntry ? { serviceLog: { push: serviceEntry } } : {}),
          locationRecordedAt: changes.locationRecordedAt ? new Date(changes.locationRecordedAt) : changes.locationRecordedAt,
          registeredTechnical: storedTechnical(changes.registeredTechnical),
          plateKey: changes.plate ? normalizedPlate(changes.plate) : undefined, archivedAt: archived ? new Date() : undefined,
        }, include: assignments });
        await this.audit.record(request, archived ? 'VEHICLE_ARCHIVED' : 'VEHICLE_UPDATED', { resourceId: id }, tx);
        return serialize(row);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        operationConflict('PLATE_EXISTS', 'Bu ülke ve plaka şirket içinde zaten kayıtlı.');
      }
      throw error;
    }
  }

  async history(request: ApiRequest, id: string, query: z.infer<typeof pageQuerySchema>) {
    const scope = this.store.scoped(request);
    const where = { vehicleId: id, vehicle: scope };
    const [vehicle, items, total] = await this.store.db.$transaction([
      this.store.db.vehicle.findFirst({ where: { ...scope, id }, select: { id: true } }),
      this.store.db.vehicleOdometerRecord.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.limit, take: query.limit }),
      this.store.db.vehicleOdometerRecord.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    if (!vehicle) throw new NotFoundException();
    return { items: items.map(row => ({ ...row, createdAt: row.createdAt.toISOString() })), total, page: query.page, limit: query.limit };
  }

  record(request: ApiRequest, id: string, input: { km: number; reason?: string }) {
    return this.store.write(request, 'fleet-manage', async (tx, organizationId) => {
      const current = await tx.vehicle.findFirst({ where: { id, organizationId } });
      if (!current) throw new NotFoundException();
      if (current.archivedAt) operationConflict('ASSET_ARCHIVED', 'Arşivlenmiş kayıt değiştirilemez.');
      if (current.type === 'TRAILER') operationConflict('TRAILER_ODOMETER', 'Treyler için motorlu araç kilometresi kaydedilemez.');
      if (current.odometerKm !== null && input.km < current.odometerKm && !input.reason) {
        operationConflict('ODOMETER_DECREASE', 'Daha düşük kilometre için gerekçeli düzeltme kaydedin.');
      }
      const row = await tx.vehicle.update({ where: { organizationId_id: { id, organizationId } }, data: {
        odometerKm: input.km, readings: { create: { ...input, previousKm: current.odometerKm, actorId: request.scope!.userId } },
      }, include: assignments });
      await this.audit.record(request, 'VEHICLE_ODOMETER_RECORDED', { resourceId: id }, tx);
      return serialize(row);
    });
  }
}

const scoped = { auth: true, scoped: true };
const writes = { ...scoped, result: vehicleSchema, errors: [409, 413, 415] };
const idParam = { name: 'id', schema: { type: 'string', format: 'uuid' } };
const Id = () => Param('id', new SchemaPipe(idSchema));

@ApiTags('Filo')
@Controller('vehicles')
class VehicleController {
  constructor(private readonly vehicles: Vehicles) {}

  @Get()
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: vehiclePageSchema, query: vehicleQuerySchema })
  list(@Req() request: ApiRequest, @Query(new SchemaPipe(vehicleQuerySchema)) query: VehicleQuery) {
    return this.vehicles.list(request, query);
  }

  @Get(':id')
  @ApiParam(idParam)
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: vehicleSchema })
  get(@Req() request: ApiRequest, @Id() id: string) {
    return this.vehicles.get(request, id);
  }

  @Post()
  @OrganizationAccess('fleet-manage')
  @Contract({ ...writes, status: 201, body: vehicleInputSchema })
  create(@Req() request: ApiRequest, @Body(new SchemaPipe(vehicleInputSchema)) input: VehicleInput) {
    return this.vehicles.save(request, input);
  }

  @Patch(':id')
  @ApiParam(idParam)
  @OrganizationAccess('fleet-manage')
  @Contract({ ...writes, body: vehiclePatchSchema })
  update(@Req() request: ApiRequest, @Id() id: string, @Body(new SchemaPipe(vehiclePatchSchema)) input: VehiclePatch) {
    return this.vehicles.save(request, input, id);
  }

  @Get(':id/odometer')
  @ApiParam(idParam)
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: odometerPageSchema, query: pageQuerySchema })
  history(@Req() request: ApiRequest, @Id() id: string, @Query(new SchemaPipe(pageQuerySchema)) query: z.infer<typeof pageQuerySchema>) {
    return this.vehicles.history(request, id, query);
  }

  @Post(':id/odometer')
  @ApiParam(idParam)
  @OrganizationAccess('fleet-manage')
  @Contract({ ...writes, status: 201, body: odometerInputSchema })
  record(@Req() request: ApiRequest, @Id() id: string, @Body(new SchemaPipe(odometerInputSchema)) input: z.infer<typeof odometerInputSchema>) {
    return this.vehicles.record(request, id, input);
  }

  @Post(':id/odometer/correction')
  @ApiParam(idParam)
  @OrganizationAccess('fleet-manage')
  @Contract({ ...writes, status: 201, body: odometerCorrectionSchema })
  correct(@Req() request: ApiRequest, @Id() id: string, @Body(new SchemaPipe(odometerCorrectionSchema)) input: z.infer<typeof odometerCorrectionSchema>) {
    return this.vehicles.record(request, id, input);
  }
}

@Module({ imports: [OperationsStoreModule, AuthorizationModule, AuditLogsModule], providers: [Vehicles], controllers: [VehicleController] })
export class VehiclesModule {}
