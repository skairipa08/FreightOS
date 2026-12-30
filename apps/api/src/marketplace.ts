import { Body, Controller, Get, Module, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { RoutingModule } from './routing';
import { ManifestController } from './manifest';
import { ApiTags } from '@nestjs/swagger';
import { carrierPerformance, idSchema, marketBid, marketBidChange, marketBidRevise, marketBidWrite, marketBooking, marketBookingPage, marketChange, marketConfirmation, marketFeedback,
  marketCreate, marketEdit, marketListing, marketPage, marketProfile, marketQuery, marketSave, marketSelection, pageQuerySchema } from '@freightos/contracts';
import type { z } from 'zod';
import { AuditLogsModule } from './audit-logs';
import { AuthorizationModule, OrganizationAccess } from './authorization';
import { FinanceModule } from './finance';
import { SchemaPipe, type ApiRequest } from './http';
import { MarketplaceListings } from './marketplace-listings';
import { MarketplaceBids } from './marketplace-bids';
import { MarketplaceBookings } from './marketplace-bookings';
import { MarketplaceExtras } from './marketplace-extras';
import { MarketplaceExtrasController } from './marketplace-extras-controller';
import { Contract } from './openapi';
import { OperationsStoreModule } from './operations-store';

const historyQuery = pageQuerySchema.omit({ search: true }).extend({ reference: idSchema.optional() });
const scoped = { auth: true, scoped: true };
const Id = () => Param('id', new SchemaPipe(idSchema));

@ApiTags('Pilot pazaryeri')
@Controller('marketplace')
class MarketplaceController {
  constructor(private readonly listings: MarketplaceListings, private readonly bids: MarketplaceBids, private readonly bookings: MarketplaceBookings) {}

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

  @Get('bids')
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: marketBid.array(), query: pageQuerySchema })
  myBids(@Req() request: ApiRequest, @Query(new SchemaPipe(pageQuerySchema)) query: z.infer<typeof pageQuerySchema>) {
    return this.bids.list(request, undefined, query.page, query.limit);
  }

  @Get('listings/:id/bids')
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: marketBid.array(), query: pageQuerySchema })
  listingBids(@Req() request: ApiRequest, @Id() id: string, @Query(new SchemaPipe(pageQuerySchema)) query: z.infer<typeof pageQuerySchema>) {
    return this.bids.list(request, id, query.page, query.limit);
  }

  @Post('listings/:id/bids')
  @OrganizationAccess('marketplace-write')
  @Contract({ ...scoped, result: marketBid, body: marketBidWrite, status: 201 })
  bid(@Req() request: ApiRequest, @Id() id: string, @Body(new SchemaPipe(marketBidWrite)) input: z.infer<typeof marketBidWrite>) {
    return this.bids.write(request, id, input);
  }

  @Get('bids/:id')
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: marketBid })
  bidDetail(@Req() request: ApiRequest, @Id() id: string) { return this.bids.get(request, id); }

  @Post('bids/:id/revisions')
  @OrganizationAccess('marketplace-write')
  @Contract({ ...scoped, result: marketBid, body: marketBidRevise, status: 201 })
  revise(@Req() request: ApiRequest, @Id() id: string, @Body(new SchemaPipe(marketBidRevise)) input: z.infer<typeof marketBidRevise>) {
    return this.bids.write(request, undefined, input, id);
  }

  @Patch('bids/:id/status')
  @OrganizationAccess('marketplace-write')
  @Contract({ ...scoped, result: marketBid, body: marketBidChange })
  changeBid(@Req() request: ApiRequest, @Id() id: string, @Body(new SchemaPipe(marketBidChange)) input: z.infer<typeof marketBidChange>) {
    return this.bids.change(request, id, input.version, input.status);
  }

  @Post('bids/:id/select')
  @OrganizationAccess('marketplace-book')
  @Contract({ ...scoped, result: marketBooking, body: marketSelection, status: 201 })
  select(@Req() request: ApiRequest, @Id() id: string, @Body(new SchemaPipe(marketSelection)) input: z.infer<typeof marketSelection>) {
    return this.bookings.select(request, id, input);
  }

  @Get('bookings')
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: marketBooking.array(), query: pageQuerySchema })
  jobs(@Req() request: ApiRequest, @Query(new SchemaPipe(pageQuerySchema)) query: z.infer<typeof pageQuerySchema>) {
    return this.bookings.list(request, query.page, query.limit);
  }

  @Get('bookings/performance')
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: carrierPerformance })
  performance(@Req() request: ApiRequest) {
    return this.bookings.performance(request);
  }

  @Get('bookings/history')
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: marketBookingPage, query: historyQuery })
  history(@Req() request: ApiRequest, @Query(new SchemaPipe(historyQuery)) query: z.infer<typeof historyQuery>) {
    return this.bookings.history(request, query.page, query.limit, query.reference);
  }

  @Post('bookings/:id/feedback')
  @OrganizationAccess('marketplace-book')
  @Contract({ ...scoped, result: marketBooking, body: marketFeedback, status: 201 })
  rate(@Req() request: ApiRequest, @Id() id: string, @Body(new SchemaPipe(marketFeedback)) input: z.infer<typeof marketFeedback>) {
    return this.bookings.rate(request, id, input);
  }

  @Patch('bookings/:id/confirm')
  @OrganizationAccess('marketplace-book')
  @Contract({ ...scoped, result: marketBooking, body: marketConfirmation })
  confirm(@Req() request: ApiRequest, @Id() id: string, @Body(new SchemaPipe(marketConfirmation)) input: z.infer<typeof marketConfirmation>) {
    return this.bookings.confirm(request, id, input.version, input.confirm);
  }
}

@Module({ imports: [AuthorizationModule, AuditLogsModule, OperationsStoreModule, FinanceModule, RoutingModule],
  controllers: [ManifestController, MarketplaceController, MarketplaceExtrasController], providers: [MarketplaceListings, MarketplaceBids, MarketplaceBookings, MarketplaceExtras] })
export class MarketplaceModule {}
