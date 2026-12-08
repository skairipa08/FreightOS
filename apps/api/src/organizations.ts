import { Controller, Get, Injectable, Module, NotFoundException, Param, Query, Req, UseGuards } from '@nestjs/common';
import { ApiParam, ApiTags } from '@nestjs/swagger';
import { idSchema, organizationQuerySchema, organizationSchema, organizationsPageSchema, type Organization, type OrganizationQuery } from '@freightos/contracts';
import { Prisma } from '@prisma/client';
import { AuditLogs, AuditLogsModule } from './audit-logs';
import { AuthModule, SessionGuard } from './auth';
import { Database, DatabaseModule } from './database';
import { SchemaPipe, type ApiRequest } from './http';
import { Contract } from './openapi';

@Injectable()
class Organizations {
  constructor(private readonly db: Database, private readonly audit: AuditLogs) {}

  async list(userId: string, query: OrganizationQuery) {
    const { page, limit, search, role, sort } = query;
    const where: Prisma.OrganizationMembershipWhereInput = {
      userId, role,
      organization: search ? { name: { contains: search.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' } } : undefined,
    };
    const [memberships, total] = await this.db.$transaction([
      this.db.organizationMembership.findMany({
        where, skip: (page - 1) * limit, take: limit,
        orderBy: [sort === 'name' ? { organization: { name: 'asc' } } : { createdAt: 'desc' }, { organizationId: 'asc' }],
        select: { role: true, organization: { select: { id: true, name: true } } },
      }),
      this.db.organizationMembership.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return { items: memberships.map(({ organization, role }) => ({ ...organization, role })), page, limit, total };
  }

  async get(request: ApiRequest, id: string): Promise<Organization> {
    const membership = await this.db.organizationMembership.findUnique({
      where: { userId_organizationId: { userId: request.session!.userId, organizationId: id } },
      select: { role: true, organization: { select: { id: true, name: true } } },
    });
    if (!membership) {
      await this.audit.denied(request);
      throw new NotFoundException();
    }
    return { ...membership.organization, role: membership.role };
  }
}

@ApiTags('Organizasyonlar')
@UseGuards(SessionGuard)
@Controller('organizations')
class OrganizationsController {
  constructor(private readonly organizations: Organizations) {}

  @Get()
  @Contract({ result: organizationsPageSchema, query: organizationQuerySchema, auth: true })
  list(@Req() request: ApiRequest, @Query(new SchemaPipe(organizationQuerySchema)) query: OrganizationQuery) {
    return this.organizations.list(request.session!.userId, query);
  }

  @Get(':id')
  @ApiParam({ name: 'id', schema: { type: 'string', format: 'uuid' } })
  @Contract({ result: organizationSchema, auth: true, errors: [404] })
  get(@Req() request: ApiRequest, @Param('id', new SchemaPipe(idSchema)) id: string) {
    return this.organizations.get(request, id);
  }
}

@Module({ imports: [DatabaseModule, AuthModule, AuditLogsModule], controllers: [OrganizationsController], providers: [Organizations] })
export class OrganizationsModule {}
