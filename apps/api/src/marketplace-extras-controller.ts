import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { idSchema, marketAck, marketCompany, marketConversation, marketListing, marketMessage, marketMessageInput,
  marketMetrics, marketNotice, marketQuote, marketQuoteInput, marketTemplate, marketTemplateInput, marketTemplateUse, pageQuerySchema } from '@freightos/contracts';
import type { z } from 'zod';
import { OrganizationAccess } from './authorization';
import { SchemaPipe, type ApiRequest } from './http';
import { MarketplaceExtras } from './marketplace-extras';
import { Contract } from './openapi';

const scoped = { auth: true, scoped: true };
const Id = () => Param('id', new SchemaPipe(idSchema));
const Paging = () => Query(new SchemaPipe(pageQuerySchema));
type PagingValues = z.infer<typeof pageQuerySchema>;

@ApiTags('Pazaryeri iş araçları')
@Controller('marketplace')
export class MarketplaceExtrasController {
  constructor(private readonly service: MarketplaceExtras) {}

  @Post('listings/:id/estimates')
  @OrganizationAccess('finance-estimate')
  @Contract({ ...scoped, result: marketQuote, body: marketQuoteInput, status: 201 })
  quote(@Req() request: ApiRequest, @Id() id: string, @Body(new SchemaPipe(marketQuoteInput)) input: z.infer<typeof marketQuoteInput>) {
    return this.service.quote(request, id, input);
  }

  @Get('estimates/:id')
  @OrganizationAccess('finance-estimate')
  @Contract({ ...scoped, result: marketQuote })
  getQuote(@Req() request: ApiRequest, @Id() id: string) { return this.service.getQuote(request, id); }

  @Get('carriers')
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: marketCompany.array(), query: pageQuerySchema })
  carriers(@Req() request: ApiRequest, @Paging() query: PagingValues) {
    return this.service.carriers(request, query.search, query.page, query.limit);
  }

  @Get('templates')
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: marketTemplate.array(), query: pageQuerySchema })
  templates(@Req() request: ApiRequest, @Paging() query: PagingValues) {
    return this.service.templates(request, query.page, query.limit);
  }

  @Post('templates')
  @OrganizationAccess('marketplace-write')
  @Contract({ ...scoped, result: marketTemplate, body: marketTemplateInput, status: 201 })
  saveTemplate(@Req() request: ApiRequest, @Body(new SchemaPipe(marketTemplateInput)) input: z.infer<typeof marketTemplateInput>) {
    return this.service.template(request, input.id, input.listingId, input.name);
  }

  @Post('templates/:id/drafts')
  @OrganizationAccess('marketplace-write')
  @Contract({ ...scoped, result: marketListing, body: marketTemplateUse, status: 201 })
  instantiate(@Req() request: ApiRequest, @Id() id: string, @Body(new SchemaPipe(marketTemplateUse)) input: z.infer<typeof marketTemplateUse>) {
    return this.service.useTemplate(request, id, input);
  }

  @Get('conversations')
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: marketConversation.array(), query: pageQuerySchema })
  conversations(@Req() request: ApiRequest, @Paging() query: PagingValues) {
    return this.service.conversations(request, query.page, query.limit);
  }

  @Get('conversations/:id/messages')
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: marketMessage.array(), query: pageQuerySchema })
  messages(@Req() request: ApiRequest, @Id() id: string, @Paging() query: PagingValues) {
    return this.service.messages(request, id, query.page, query.limit);
  }

  @Post('conversations/:id/messages')
  @OrganizationAccess('marketplace-write')
  @Contract({ ...scoped, result: marketMessage, body: marketMessageInput, status: 201 })
  send(@Req() request: ApiRequest, @Id() id: string, @Body(new SchemaPipe(marketMessageInput)) input: z.infer<typeof marketMessageInput>) {
    return this.service.send(request, id, input.id, input.body);
  }

  @Patch('conversations/:id/read')
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: marketAck, body: marketAck })
  read(@Req() request: ApiRequest, @Id() id: string, @Body(new SchemaPipe(marketAck)) input: z.infer<typeof marketAck>) {
    void input;
    return this.service.markConversation(request, id);
  }

  @Get('notifications')
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: marketNotice.array(), query: pageQuerySchema })
  notices(@Req() request: ApiRequest, @Paging() query: PagingValues) {
    return this.service.notices(request, query.page, query.limit);
  }

  @Patch('notifications/:id/read')
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: marketAck, body: marketAck })
  mark(@Req() request: ApiRequest, @Id() id: string, @Body(new SchemaPipe(marketAck)) input: z.infer<typeof marketAck>) {
    void input;
    return this.service.markNotice(request, id);
  }

  @Get('metrics')
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: marketMetrics })
  metrics(@Req() request: ApiRequest) { return this.service.metrics(request); }
}
