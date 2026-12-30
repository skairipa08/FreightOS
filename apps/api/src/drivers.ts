import { Body, Controller, Get, Injectable, Module, NotFoundException, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiParam, ApiTags } from '@nestjs/swagger';
import { driverInputSchema, driverPageSchema, driverPatchSchema, driverQuerySchema, driverSchema, idSchema,
  type Driver, type DriverInput, type DriverPatch, type DriverQuery } from '@freightos/contracts';
import type { Prisma } from '@prisma/client';
import { AuditLogs } from './audit-logs';
import { AuthorizationModule, OrganizationAccess } from './authorization';
import { SchemaPipe, type ApiRequest } from './http';
import { Contract } from './openapi';
import { operationConflict, OperationsStore, OperationsStoreModule } from './operations-store';

import { availabilityWindow, driverIdle, openTrip, runningTrip } from './trip-rules';

const assignment = { trips: { where: runningTrip, select: { id: true, reference: true, vehiclePlate: true }, take: 1 } } satisfies Prisma.DriverInclude;
type DriverWithAssignment = Prisma.DriverGetPayload<{ include: typeof assignment }>;

function serialize({ trips, ...row }: DriverWithAssignment): Driver {
  const trip = trips[0];
  return { ...row, baseStatus: row.status, status: trip ? 'ON_TRIP' : row.status,
    activeTrip: trip ? { id: trip.id, reference: trip.reference, plate: trip.vehiclePlate } : null,
    licenseExpires: row.licenseExpires?.toISOString().slice(0, 10) ?? null,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
}

@Injectable()
class Drivers {
  constructor(private readonly store: OperationsStore, private readonly audit: AuditLogs) {}

  async list(request: ApiRequest, query: DriverQuery) {
    const window = availabilityWindow(query);
    const words = query.search?.split(/\s+/);
    const where: Prisma.DriverWhereInput = {
      ...this.store.scoped(request),
      ...(window && { trips: { none: window } }),
      archivedAt: query.archived === 'true' ? { not: null } : null,
      status: query.status === 'ON_TRIP' ? undefined : query.status,
      AND: [
        ...(query.status === 'ON_TRIP' ? [{ NOT: driverIdle }] : []),
        ...(!window && query.status === 'AVAILABLE' ? [driverIdle] : []),
        ...(words ?? []).map(word => ({ OR: [
          { firstName: { contains: word, mode: 'insensitive' as const } },
          { lastName: { contains: word, mode: 'insensitive' as const } },
          { licenseClass: { contains: word, mode: 'insensitive' as const } },
        ] })),
      ],
    };
    const orderBy: Prisma.DriverOrderByWithRelationInput[] = query.sort === 'name'
      ? [{ lastName: 'asc' }, { firstName: 'asc' }, { id: 'asc' }] : [{ createdAt: 'desc' }, { id: 'desc' }];
    const [rows, total] = await this.store.db.$transaction([
      this.store.db.driver.findMany({ where, orderBy, include: assignment, skip: (query.page - 1) * query.limit, take: query.limit }),
      this.store.db.driver.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    const items = rows.map(row => {
      const { workPhone, workEmail, ...item } = serialize(row);
      void workPhone;
      void workEmail;
      return item;
    });
    return { items, total, page: query.page, limit: query.limit };
  }

  async get(request: ApiRequest, id: string) {
    const row = await this.store.db.driver.findFirst({ where: { ...this.store.scoped(request), id }, include: assignment });
    if (!row) throw new NotFoundException();
    return serialize(row);
  }

  create(request: ApiRequest, input: DriverInput) {
    return this.store.write(request, 'fleet-manage', async (tx, organizationId) => {
      const row = await tx.driver.create({ data: {
        ...input, organizationId, licenseExpires: input.licenseExpires ? new Date(input.licenseExpires) : null,
      }, include: assignment });
      await this.audit.record(request, 'DRIVER_CREATED', { resourceId: row.id }, tx);
      return serialize(row);
    });
  }

  update(request: ApiRequest, id: string, { archived, licenseExpires, ...changes }: DriverPatch) {
    return this.store.write(request, 'fleet-manage', async (tx, organizationId) => {
      const current = await tx.driver.findFirst({ where: { id, organizationId } });
      if (!current) throw new NotFoundException();
      if (current.archivedAt) operationConflict('ASSET_ARCHIVED', 'Arşivlenmiş kayıt değiştirilemez.');
      const affectsAssignment = archived || (changes.shiftWindow !== undefined && changes.shiftWindow.join() !== current.shiftWindow.join()) || changes.status !== undefined && changes.status !== current.status
        || changes.licenseClass !== undefined && changes.licenseClass !== current.licenseClass
        || licenseExpires !== undefined && licenseExpires !== (current.licenseExpires?.toISOString().slice(0, 10) ?? null);
      if (affectsAssignment && await tx.trip.findFirst({
        where: { organizationId, driverId: id, ...openTrip }, select: { id: true },
      })) operationConflict('ASSET_ASSIGNED', 'Açık sefere atanmış kaydın müsaitliği veya atama bilgileri değiştirilemez.');
      const row = await tx.driver.update({ where: { organizationId_id: { id, organizationId } }, data: {
        ...changes, licenseExpires: licenseExpires ? new Date(licenseExpires) : licenseExpires,
        archivedAt: archived ? new Date() : undefined,
      }, include: assignment });
      await this.audit.record(request, archived ? 'DRIVER_ARCHIVED' : 'DRIVER_UPDATED', { resourceId: id }, tx);
      return serialize(row);
    });
  }
}

const scoped = { auth: true, scoped: true };
const writes = { ...scoped, result: driverSchema, errors: [409, 413, 415] };
const idParam = { name: 'id', schema: { type: 'string', format: 'uuid' } };
const Id = () => Param('id', new SchemaPipe(idSchema));

@ApiTags('Sürücüler')
@Controller('drivers')
class DriverController {
  constructor(private readonly drivers: Drivers) {}

  @Get()
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: driverPageSchema, query: driverQuerySchema })
  list(@Req() request: ApiRequest, @Query(new SchemaPipe(driverQuerySchema)) query: DriverQuery) {
    return this.drivers.list(request, query);
  }

  @Get(':id')
  @ApiParam(idParam)
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: driverSchema })
  get(@Req() request: ApiRequest, @Id() id: string) {
    return this.drivers.get(request, id);
  }

  @Post()
  @OrganizationAccess('fleet-manage')
  @Contract({ ...writes, status: 201, body: driverInputSchema })
  create(@Req() request: ApiRequest, @Body(new SchemaPipe(driverInputSchema)) input: DriverInput) {
    return this.drivers.create(request, input);
  }

  @Patch(':id')
  @ApiParam(idParam)
  @OrganizationAccess('fleet-manage')
  @Contract({ ...writes, body: driverPatchSchema })
  update(@Req() request: ApiRequest, @Id() id: string, @Body(new SchemaPipe(driverPatchSchema)) input: DriverPatch) {
    return this.drivers.update(request, id, input);
  }
}

@Module({ imports: [OperationsStoreModule, AuthorizationModule], providers: [Drivers], controllers: [DriverController] })
export class DriversModule {}
