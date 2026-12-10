import { Body, Controller, Get, Module, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { idSchema, marketChange, marketCreate, marketEdit, marketListing, marketPage, marketProfile, marketQuery, marketSave } from '@freightos/contracts';
import type { z } from 'zod';
import { AuditLogsModule } from './audit-logs';
import { AuthorizationModule, OrganizationAccess } from './authorization';
import { SchemaPipe, type ApiRequest } from './http';
import { MarketplaceListings } from './marketplace-listings';
import { Contract } from './openapi';
import { OperationsStoreModule } from './operations-store';

const scoped = { auth: true, scoped: true };
const Id = () => Param('id', new SchemaPipe(idSchema));

@ApiTags('Pilot pazaryeri')
@Controller('marketplace')
class MarketplaceController {
  constructor(private readonly listings: MarketplaceListings) {}

  @Get('access')
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: marketProfile })
  profile(@Req() request: ApiRequest) { return this.listings.profile(request); }

  @Get('listings')
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: marketPage, query: marketQuery })
  list(@Req() request: ApiRequest, @Query(new SchemaPipe(marketQuery)) query: z.infer<typeof marketQuery>) {
    return this.listings.list(request, query);
  }

  @Get('listings/:id')
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: marketListing })
  listing(@Req() request: ApiRequest, @Id() id: string) { return this.listings.get(request, id); }

  @Post('listings')
  @OrganizationAccess('marketplace-write')
  @Contract({ ...scoped, result: marketListing, body: marketCreate, status: 201 })
  create(@Req() request: ApiRequest, @Body(new SchemaPipe(marketCreate)) input: z.infer<typeof marketCreate>) {
    return this.listings.create(request, input);
  }

  @Patch('listings/:id')
  @OrganizationAccess('marketplace-write')
  @Contract({ ...scoped, result: marketListing, body: marketEdit })
  edit(@Req() request: ApiRequest, @Id() id: string, @Body(new SchemaPipe(marketEdit)) input: z.infer<typeof marketEdit>) {
    return this.listings.edit(request, id, input);
  }

  @Patch('listings/:id/status')
  @OrganizationAccess('marketplace-write')
  @Contract({ ...scoped, result: marketListing, body: marketChange })
  change(@Req() request: ApiRequest, @Id() id: string, @Body(new SchemaPipe(marketChange)) input: z.infer<typeof marketChange>) {
    return this.listings.change(request, id, input.version, input.status);
  }

  @Patch('listings/:id/saved')
  @OrganizationAccess('marketplace-write')
  @Contract({ ...scoped, result: marketSave, body: marketSave })
  save(@Req() request: ApiRequest, @Id() id: string, @Body(new SchemaPipe(marketSave)) input: z.infer<typeof marketSave>) {
    return this.listings.save(request, id, input.saved);
  }
}

@Module({ imports: [AuthorizationModule, AuditLogsModule, OperationsStoreModule],
  controllers: [MarketplaceController], providers: [MarketplaceListings] })
export class MarketplaceModule {}
