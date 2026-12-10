import { Body, ConflictException, Controller, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiParam, ApiTags } from '@nestjs/swagger';
import { freightInputSchema, freightPageSchema, freightPatchSchema, freightQuerySchema, freightSchema, idSchema, type Freight, type FreightInput, type FreightPatch, type FreightQuery } from '@freightos/contracts';
import { Prisma, type FreightListing } from '@prisma/client';
import { AuditLogs, AuditLogsModule } from './audit-logs';
import { AuthorizationModule, OrganizationAccess, permits, type Permission } from './authorization';
import { Database, DatabaseModule } from './database';
import { FreightRepository } from './freight-repository';
import { SchemaPipe, type ApiRequest } from './http';
import { Memberships, MembershipsModule } from './memberships';
import { Contract } from './openapi';

import { operationConflict } from './operations-store';
import { openTrip } from './trip-rules';

function serialize(row: FreightListing): Freight {
  return {
    ...row,
    rateAmount: row.rateAmount.toFixed(2),
    pickupDate: row.pickupDate.toISOString().slice(0, 10),
    archivedAt: row.archivedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

@Injectable()
class FreightListings {
  constructor(private readonly db: Database, private readonly repository: FreightRepository,
    private readonly memberships: Memberships, private readonly audit: AuditLogs) {}

  async list(request: ApiRequest, query: FreightQuery) {
    const { organizationId, userId } = request.scope!;
    const [rows, total] = await this.repository.list(organizationId, userId, query);
    return { items: rows.map(serialize), total, page: query.page, limit: query.limit };
  }

  async get(request: ApiRequest, id: string) {
    const { organizationId, userId } = request.scope!;
    const row = await this.repository.get(organizationId, userId, id);
    if (!row) {
      await this.audit.denied(request);
      throw new NotFoundException();
    }
    return serialize(row);
  }

  private async mutate<T>(request: ApiRequest, permission: Permission, write: (db: Prisma.TransactionClient) => Promise<T>) {
    const { userId, organizationId } = request.scope!;
    try {
      return await this.db.$transaction(async tx => {
        const role = await this.memberships.role(userId, organizationId, tx);
        if (!role) throw new NotFoundException();
        if (!permits(role, permission)) throw new ForbiddenException();
        return write(tx);
      }, { isolationLevel: 'Serializable' });
    } catch (error) {
      if (error instanceof NotFoundException || error instanceof ForbiddenException) await this.audit.denied(request);
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') throw new ConflictException();
      throw error;
    }
  }

  create(request: ApiRequest, input: FreightInput) {
    return this.mutate(request, 'write', async tx => {
      const row = await this.repository.create(tx, request.scope!.organizationId, input);
      await this.audit.record(request, 'FREIGHT_CREATED', { resourceId: row.id }, tx);
      return serialize(row);
    });
  }

  update(request: ApiRequest, id: string, input: FreightPatch) {
    const permission = input.status === 'ARCHIVED' ? 'archive' : 'write';
    const { organizationId, userId } = request.scope!;
    return this.mutate(request, permission, async tx => {
      const current = await this.repository.get(organizationId, userId, id, tx);
      if (!current) throw new NotFoundException();
      if (current.status !== 'ACTIVE' || input.version !== current.version) throw new ConflictException();
      if (Object.keys(input).some(key => key !== 'version' && key !== 'distanceKm')
        && await tx.transportBooking.findFirst({ where: { carrierId: organizationId, freightId: id, status: 'CONFIRMED' }, select: { id: true } })) {
        operationConflict('MARKET_TERMS_LOCKED', 'Onaylanan taşıma şartları korunur. Özel yükte yalnızca planlanan mesafe düzenlenebilir.');
      }
      if (input.status === 'ARCHIVED' && await tx.trip.findFirst({
        where: { organizationId, freightId: id, ...openTrip }, select: { id: true },
      })) operationConflict('ASSET_ASSIGNED', 'Açık sefere atanmış yük arşivlenemez.');
      const [row] = await this.repository.update(tx, organizationId, userId, id, input);
      if (!row) throw new ConflictException();
      await this.audit.record(request, row.status === 'ARCHIVED' ? 'FREIGHT_ARCHIVED' : 'FREIGHT_UPDATED', { resourceId: id }, tx);
      return serialize(row);
    });
  }
}

@ApiTags('Özel yük kayıtları')
@Controller('freight-listings')
class FreightController {
  constructor(private readonly freight: FreightListings) {}

  @Get()
  @OrganizationAccess('read')
  @Contract({ result: freightPageSchema, query: freightQuerySchema, auth: true, scoped: true })
  list(@Req() request: ApiRequest, @Query(new SchemaPipe(freightQuerySchema)) query: FreightQuery) {
    return this.freight.list(request, query);
  }

  @Post()
  @OrganizationAccess('write')
  @Contract({ status: 201, result: freightSchema, body: freightInputSchema, auth: true, scoped: true, errors: [409, 413, 415] })
  create(@Req() request: ApiRequest, @Body(new SchemaPipe(freightInputSchema)) input: FreightInput) {
    return this.freight.create(request, input);
  }

  @Get(':id')
  @ApiParam({ name: 'id', schema: { type: 'string', format: 'uuid' } })
  @OrganizationAccess('read')
  @Contract({ result: freightSchema, auth: true, scoped: true })
  get(@Req() request: ApiRequest, @Param('id', new SchemaPipe(idSchema)) id: string) {
    return this.freight.get(request, id);
  }

  @Patch(':id')
  @ApiParam({ name: 'id', schema: { type: 'string', format: 'uuid' } })
  @OrganizationAccess('write')
  @Contract({ result: freightSchema, body: freightPatchSchema, auth: true, scoped: true, errors: [409, 413, 415] })
  update(@Req() request: ApiRequest, @Param('id', new SchemaPipe(idSchema)) id: string,
    @Body(new SchemaPipe(freightPatchSchema)) input: FreightPatch) {
    return this.freight.update(request, id, input);
  }
}

@Module({
  imports: [AuthorizationModule, DatabaseModule, AuditLogsModule, MembershipsModule],
  controllers: [FreightController],
  providers: [FreightListings, FreightRepository],
})
export class FreightListingsModule {}
