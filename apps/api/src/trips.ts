import { Body, Controller, Get, HttpCode, Injectable, Module, NotFoundException, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiParam, ApiTags } from '@nestjs/swagger';
import { idSchema, tripCheckSchema, tripContextSchema, tripInputSchema, tripItemSchema, tripPageSchema, tripPatchSchema,
  tripQuerySchema, tripSchema, type TripInput, type TripPatch, type TripQuery } from '@freightos/contracts';
import { Prisma, type Trip as TripRow, type TripStatusEvent } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AuditLogs } from './audit-logs';
import { AuthorizationModule, OrganizationAccess } from './authorization';
import { SchemaPipe, type ApiRequest } from './http';
import { Contract } from './openapi';
import { operationConflict, OperationsStore, OperationsStoreModule } from './operations-store';
import { usesVehicle, verifyAssignment } from './trip-rules';

export function tripItem(row: TripRow) {
  return tripItemSchema.parse({ ...row, plannedPickup: row.plannedPickup.toISOString(), plannedDelivery: row.plannedDelivery.toISOString(),
    startedAt: row.startedAt?.toISOString() ?? null, deliveredAt: row.deliveredAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() });
}

const eventOrder = [{ recordedAt: 'asc' }, { id: 'asc' }] satisfies Prisma.TripStatusEventOrderByWithRelationInput[];
function detail({ events, ...row }: TripRow & { events: TripStatusEvent[] }) {
  return { ...tripItem(row), events: events.map(event => ({ ...event, recordedAt: event.recordedAt.toISOString() })) };
}

const orders = {
  newest: { createdAt: 'desc' }, pickup: { plannedPickup: 'asc' }, delivery: { plannedDelivery: 'asc' },
} satisfies Record<TripQuery['sort'], Prisma.TripOrderByWithRelationInput>;

@Injectable()
class Trips {
  constructor(private readonly store: OperationsStore, private readonly audit: AuditLogs) {}

  async context(request: ApiRequest) {
    const scope = this.store.scoped(request);
    const company = await this.store.db.organization.findFirst({
      where: { id: scope.organizationId, memberships: scope.organization.memberships }, select: { timeZone: true },
    });
    if (!company) throw new NotFoundException();
    return company;
  }

  async list(request: ApiRequest, query: TripQuery) {
    const search = query.search;
    const filters: Prisma.TripWhereInput[] = [];
    if (query.schedule) filters.push({ status: { in: ['PLANNED', 'LOADING', 'IN_TRANSIT', 'DELIVERED'] } });
    if (query.vehicleId) filters.push(usesVehicle([query.vehicleId]));
    if (search) filters.push({ OR: [
      { reference: { contains: search, mode: 'insensitive' } },
      { vehiclePlate: { contains: search, mode: 'insensitive' } },
      { trailerPlate: { contains: search, mode: 'insensitive' } },
      { driverName: { contains: search, mode: 'insensitive' } },
      ...(['cargo', 'originCity', 'destinationCity'].map(field => ({
        snapshot: { path: [field], string_contains: search, mode: 'insensitive' as const },
      }))),
    ] });
    const where: Prisma.TripWhereInput = { ...this.store.scoped(request), status: query.status, driverId: query.driverId,
      plannedPickup: query.before ? { lt: new Date(query.before) } : undefined,
      plannedDelivery: query.after ? { gt: new Date(query.after) } : undefined, AND: filters };
    const [rows, total] = await this.store.db.$transaction([
      this.store.db.trip.findMany({ where, orderBy: [orders[query.sort], { id: 'asc' }],
        skip: (query.page - 1) * query.limit, take: query.limit }),
      this.store.db.trip.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return { items: rows.map(tripItem), total, page: query.page, limit: query.limit };
  }

  async get(request: ApiRequest, id: string) {
    const row = await this.store.db.trip.findFirst({ where: { ...this.store.scoped(request), id },
      include: { events: { orderBy: eventOrder } } });
    if (!row) throw new NotFoundException();
    return detail(row);
  }

  check(request: ApiRequest, input: TripInput, id?: string) {
    return this.store.write(request, 'dispatch', async (tx, organizationId) => {
      const current = id ? await tx.trip.findFirst({ where: { organizationId, id } }) : null;
      if (id && !current) throw new NotFoundException();
      const weight = current?.freightId === input.freightId ? tripItem(current).snapshot.weightKg : undefined;
      const { warnings, payloadKg } = await verifyAssignment(tx, organizationId, input, id, weight);
      return { warnings, payloadKg };
    });
  }

  async save(request: ApiRequest, input: TripInput | TripPatch, id?: string) {
    try {
      return await this.store.write(request, 'dispatch', async (tx, organizationId) => {
        const current = id ? await tx.trip.findFirst({ where: { id, organizationId } }) : null;
        if (id && !current) throw new NotFoundException();
        if (current && (current.status !== 'DRAFT' && current.status !== 'PLANNED'
          || !('version' in input) || input.version !== current.version || input.status !== current.status)) {
          operationConflict('TRIP_EDIT_CONFLICT', 'Yalnızca güncel taslak ve planlanmış sefer düzenlenebilir. Durumu sefer işlemlerinden değiştirin.');
        }
        const { freight, vehicle, trailer, driver, warnings, plannedPickup, plannedDelivery } = await verifyAssignment(tx, organizationId, input, id,
          current?.freightId === input.freightId ? tripItem(current).snapshot.weightKg : undefined);
        const snapshot = current?.freightId === input.freightId ? tripItem(current).snapshot : {
          cargo: freight.cargo, originCity: freight.originCity, originCountry: freight.originCountry,
          destinationCity: freight.destinationCity, destinationCountry: freight.destinationCountry,
          weightKg: freight.weightKg, pickupDate: freight.pickupDate.toISOString().slice(0, 10),
        };
        const data = { freightId: freight.id, vehicleId: vehicle.id, trailerId: trailer?.id ?? null, driverId: driver.id,
          vehiclePlate: vehicle.plate, trailerPlate: trailer?.plate ?? null, driverName: driver.firstName + ' ' + driver.lastName,
          snapshot, warnings, plannedPickup, plannedDelivery, requiredEquipment: input.requiredEquipment, note: input.note };
        const include = { events: { orderBy: eventOrder } };
        const row = current
          ? await tx.trip.update({ where: { id: current.id, organizationId }, data: { ...data, version: { increment: 1 } }, include })
          : await tx.trip.create({ data: { ...data, organizationId, reference: 'FR-' + randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase(),
            status: input.status, events: { create: { actorId: request.scope!.userId, next: input.status } } }, include });
        await this.audit.record(request, current ? 'TRIP_UPDATED' : 'TRIP_CREATED', { resourceId: row.id }, tx);
        return detail(row);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        operationConflict('OPERATIONS_CONCURRENT', 'Sefer kaydedilirken çakışma oluştu. Yenileyip tekrar deneyin.');
      }
      throw error;
    }
  }

}

const scoped = { auth: true, scoped: true };
const writes = { ...scoped, result: tripSchema, errors: [409, 413, 415] };
const idParam = { name: 'id', schema: { type: 'string', format: 'uuid' } };
const Id = () => Param('id', new SchemaPipe(idSchema));

@ApiTags('Seferler')
@Controller('trips')
class TripController {
  constructor(private readonly trips: Trips) {}

  @Get()
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: tripPageSchema, query: tripQuerySchema })
  list(@Req() request: ApiRequest, @Query(new SchemaPipe(tripQuerySchema)) query: TripQuery) {
    return this.trips.list(request, query);
  }

  @Get('context')
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: tripContextSchema })
  context(@Req() request: ApiRequest) { return this.trips.context(request); }

  @Post('check')
  @HttpCode(200)
  @OrganizationAccess('dispatch')
  @Contract({ ...writes, result: tripCheckSchema, body: tripInputSchema })
  check(@Req() request: ApiRequest, @Body(new SchemaPipe(tripInputSchema)) input: TripInput) {
    return this.trips.check(request, input);
  }

  @Post(':id/check')
  @ApiParam(idParam)
  @HttpCode(200)
  @OrganizationAccess('dispatch')
  @Contract({ ...writes, result: tripCheckSchema, body: tripInputSchema })
  checkEdit(@Req() request: ApiRequest, @Id() id: string, @Body(new SchemaPipe(tripInputSchema)) input: TripInput) {
    return this.trips.check(request, input, id);
  }

  @Get(':id')
  @ApiParam(idParam)
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: tripSchema })
  get(@Req() request: ApiRequest, @Id() id: string) { return this.trips.get(request, id); }

  @Post()
  @OrganizationAccess('dispatch')
  @Contract({ ...writes, status: 201, body: tripInputSchema })
  create(@Req() request: ApiRequest, @Body(new SchemaPipe(tripInputSchema)) input: TripInput) {
    return this.trips.save(request, input);
  }

  @Patch(':id')
  @ApiParam(idParam)
  @OrganizationAccess('dispatch')
  @Contract({ ...writes, body: tripPatchSchema })
  update(@Req() request: ApiRequest, @Id() id: string, @Body(new SchemaPipe(tripPatchSchema)) input: TripPatch) {
    return this.trips.save(request, input, id);
  }
}

@Module({ imports: [OperationsStoreModule, AuthorizationModule], controllers: [TripController], providers: [Trips] })
export class TripsModule {}
