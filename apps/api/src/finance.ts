import { Body, Controller, Get, HttpCode, Module, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiParam, ApiTags } from '@nestjs/swagger';
import { actualSummary, calculationAnalysisResultSchema, calculationAnalyzeInputSchema, calculationInput, calculationResult, entryInput, entryView, estimateView, finalizeInput, financeOverview,
  financeOverviewQuerySchema, idSchema, profileInput, profileView, reversalInput, scenariosInput, scenariosView, varianceView,
  type CalculationAnalyzeInput, type CalculationInput, type EntryInput, type FinanceOverviewQuery, type FinanceProfileInput } from '@freightos/contracts';
import { z } from 'zod';
import { AuthorizationModule, OrganizationAccess } from './authorization';
import { FinanceEstimates } from './finance-estimates';
import { FinanceFleetController, FinanceFleetService } from './finance-fleet';
import { FinanceLedger } from './finance-ledger';
import { FinanceProfiles } from './finance-profiles';
import { FinanceShipperController, FinanceShipperService } from './finance-shipper';
import { FinanceValueLedgerController, FinanceValueLedgerService } from './finance-value-ledger';
import { SchemaPipe, type ApiRequest } from './http';
import { Contract } from './openapi';
import { OperationsStoreModule } from './operations-store';

const Id = () => Param('id', new SchemaPipe(idSchema));
const EntryId = () => Param('entryId', new SchemaPipe(idSchema));
const documentedId = { name: 'id', schema: { type: 'string', format: 'uuid' } };
const scoped = { auth: true, scoped: true, errors: [409] };
const create = { ...scoped, status: 201 };
const filter = z.strictObject({ freightId: idSchema.optional(), tripId: idSchema.optional() });

@ApiTags('CPIE · Finans')
@Controller('finance')
class FinanceController {
  constructor(private readonly profiles: FinanceProfiles, private readonly estimates: FinanceEstimates,
    private readonly ledger: FinanceLedger) {}

  @Get('overview')
  @OrganizationAccess('finance-read')
  @Contract({ ...scoped, result: financeOverview, query: financeOverviewQuerySchema })
  overview(
    @Req() request: ApiRequest,
    @Query(new SchemaPipe(financeOverviewQuerySchema)) query: FinanceOverviewQuery,
  ) { return this.ledger.overview(request, query); }

  @Get('cost-profiles')
  @OrganizationAccess('finance-estimate')
  @Contract({ ...scoped, result: z.array(profileView) })
  listProfiles(@Req() request: ApiRequest) { return this.profiles.list(request); }

  @Post('cost-profiles')
  @OrganizationAccess('finance-profile')
  @Contract({ ...create, body: profileInput, result: profileView })
  createProfile(@Req() request: ApiRequest, @Body(new SchemaPipe(profileInput)) profile: FinanceProfileInput) {
    return this.profiles.create(request, profile);
  }

  @Get('estimates')
  @OrganizationAccess('finance-estimate')
  @Contract({ ...scoped, result: z.array(estimateView), query: filter })
  listEstimates(@Req() request: ApiRequest, @Query(new SchemaPipe(filter)) query: z.infer<typeof filter>) {
    return this.estimates.list(request, query);
  }

  @Get('estimates/:id')
  @ApiParam(documentedId)
  @OrganizationAccess('finance-estimate')
  @Contract({ ...scoped, result: estimateView })
  estimate(@Req() request: ApiRequest, @Id() id: string) { return this.estimates.get(request, id); }

  @Post('estimates/calculate')
  @HttpCode(200)
  @OrganizationAccess('finance-estimate')
  @Contract({ ...scoped, body: calculationInput, result: calculationResult })
  calculate(@Req() request: ApiRequest, @Body(new SchemaPipe(calculationInput)) input: CalculationInput) {
    return this.estimates.preview(request, input);
  }

  @Post('estimates/analyze')
  @HttpCode(200)
  @OrganizationAccess('finance-estimate')
  @Contract({ ...scoped, body: calculationAnalyzeInputSchema, result: calculationAnalysisResultSchema })
  analyze(@Req() request: ApiRequest, @Body(new SchemaPipe(calculationAnalyzeInputSchema)) input: CalculationAnalyzeInput) {
    return this.estimates.analyze(request, input);
  }

  @Post('estimates')
  @OrganizationAccess('finance-estimate')
  @Contract({ ...create, body: calculationInput, result: estimateView })
  save(@Req() request: ApiRequest, @Body(new SchemaPipe(calculationInput)) input: CalculationInput) {
    return this.estimates.save(request, input);
  }

  @Post('scenarios/compare')
  @HttpCode(200)
  @OrganizationAccess('finance-estimate')
  @Contract({ ...scoped, body: scenariosInput, result: scenariosView })
  scenarios(@Req() request: ApiRequest, @Body(new SchemaPipe(scenariosInput)) input: z.infer<typeof scenariosInput>) {
    return this.estimates.compare(request, input.scenarios);
  }

  @Get('trips/:id/costs')
  @ApiParam(documentedId)
  @OrganizationAccess('finance-read')
  @Contract({ ...scoped, result: z.array(entryView) })
  costs(@Req() request: ApiRequest, @Id() id: string) { return this.ledger.entries(request, id, 'COST'); }

  @Post('trips/:id/costs')
  @ApiParam(documentedId)
  @OrganizationAccess('finance-cost')
  @Contract({ ...create, result: entryView, body: entryInput })
  addCost(@Req() request: ApiRequest, @Id() id: string, @Body(new SchemaPipe(entryInput)) input: EntryInput) {
    return this.ledger.add(request, id, 'COST', input);
  }

  @Get('trips/:id/revenue')
  @ApiParam(documentedId)
  @OrganizationAccess('finance-read')
  @Contract({ ...scoped, result: z.array(entryView) })
  revenue(@Req() request: ApiRequest, @Id() id: string) { return this.ledger.entries(request, id, 'REVENUE'); }

  @Post('trips/:id/revenue')
  @ApiParam(documentedId)
  @OrganizationAccess('finance-revenue')
  @Contract({ ...create, result: entryView, body: entryInput })
  addRevenue(@Req() request: ApiRequest, @Id() id: string, @Body(new SchemaPipe(entryInput)) input: EntryInput) {
    return this.ledger.add(request, id, 'REVENUE', input);
  }

  @Patch('trips/:id/entries/:entryId/reversal')
  @ApiParam(documentedId)
  @ApiParam({ ...documentedId, name: 'entryId' })
  @OrganizationAccess('finance-correct')
  @Contract({ ...scoped, result: entryView, body: reversalInput })
  reverse(@Req() request: ApiRequest, @Id() id: string, @EntryId() entryId: string,
    @Body(new SchemaPipe(reversalInput)) input: z.infer<typeof reversalInput>) {
    return this.ledger.reverse(request, id, entryId, input.reason);
  }

  @Get('trips/:id/variance')
  @ApiParam(documentedId)
  @OrganizationAccess('finance-read')
  @Contract({ ...scoped, result: varianceView })
  variance(@Req() request: ApiRequest, @Id() id: string) { return this.ledger.variance(request, id); }

  @Post('trips/:id/reconcile')
  @ApiParam(documentedId)
  @OrganizationAccess('finance-correct')
  @Contract({ ...create, result: actualSummary, body: finalizeInput })
  reconcile(@Req() request: ApiRequest, @Id() id: string, @Body(new SchemaPipe(finalizeInput)) input: z.infer<typeof finalizeInput>) {
    return this.ledger.reconcile(request, id, input);
  }
}

@Module({ imports: [AuthorizationModule, OperationsStoreModule],
  controllers: [FinanceController, FinanceFleetController, FinanceShipperController, FinanceValueLedgerController],
  providers: [FinanceProfiles, FinanceEstimates, FinanceLedger, FinanceFleetService, FinanceShipperService, FinanceValueLedgerService],
  exports: [FinanceEstimates] })
export class FinanceModule {}
